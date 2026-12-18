'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseAttachment, parseReport, parseMockup } = require('./comparison-report');

const JOURNAL_VERSION = 2;
const LIMIT = 25 * 1024 * 1024;
const HOLD = 24 * 60 * 60 * 1000;
const ATTEMPT_FIELDS = ['thread_id', 'local_run_id', 'reporter', 'attempt'];
const attemptKey = scope => stable(ATTEMPT_FIELDS.map(field => scope[field]));
const fullSha = value => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(value);
const validRevision = value => fullSha(value) || (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length > 0 && Object.values(value).every(fullSha));
const clone = x => x === undefined ? undefined : structuredClone(x);
const id = () => crypto.randomBytes(16).toString('hex');
const stable = value => JSON.stringify(value, (_key, v) => {
  if (v && typeof v === 'object' && !Array.isArray(v)) return Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]]));
  return v;
});
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const same = (a, b) => stable(a) === stable(b);
const sameRun = (a, b) => a.thread_id === b.thread_id && a.local_run_id === b.local_run_id;
const required = (v, name) => { if (typeof v !== 'string' || !v || v.length > 4096) throw new Error(`invalid ${name}`); return v; };
function scopeKey(scope) {
  if (!scope || typeof scope !== 'object') throw new Error('missing trusted scope');
  for (const k of ATTEMPT_FIELDS) required(scope[k], k);
  return scope;
}
function imageInfo(b) {
  if (b.length >= 24 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return { extension: 'png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.length >= 10 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString('ascii'))) return { extension: 'gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.length >= 30 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const t = b.toString('ascii', 12, 16);
    if (t === 'VP8X') return { extension: 'webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (t === 'VP8L' && b[20] === 0x2f) { const n = b.readUInt32LE(21); return { extension: 'webp', width: (n & 0x3fff) + 1, height: ((n >>> 14) & 0x3fff) + 1 }; }
    if (t === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { extension: 'webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 4 <= b.length) {
      if (b[i++] !== 0xff) break;
      while (b[i] === 0xff) i++;
      const marker = b[i++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (i + 2 > b.length) break;
      const len = b.readUInt16BE(i);
      if (len < 2 || i + len > b.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && len >= 7) return { extension: 'jpg', height: b.readUInt16BE(i + 3), width: b.readUInt16BE(i + 5) };
      i += len;
    }
  }
  throw new Error('unsupported image');
}

// openSource receives (scope, sourcePath) and returns an already authorized open FileHandle.
// withUpload runs finalization under the machine's upload lock and archive checks.
// relay receives the sealed JSON string over the authenticated machine transport.
// cleanup supplies check(job, target) and remove(job, target).
function createComparisonJournal({ journalPath, uploadsDir, openSource, relay, cleanup, withUpload = (_threadId, finalize) => finalize(), now = Date.now, publicText = defaultPublicText, fault = () => {} }) {
  required(journalPath, 'journalPath'); required(uploadsDir, 'uploadsDir');
  let state;
  let loading;
  let reconciling;
  let queue = Promise.resolve();
  let mutationQueue = Promise.resolve();
  const stageDir = path.join(path.dirname(journalPath), 'comparison-staging');
  async function load() {
    if (state) return;
    if (!loading) loading = (async () => {
      let loaded;
      try { loaded = JSON.parse(await fs.readFile(journalPath, 'utf8')); }
      catch (e) { if (e.code !== 'ENOENT') throw e; loaded = { version: JOURNAL_VERSION, reports: [], checkpoints: [], cleanups: [], abandoned_attempts: [], omissions: [] }; }
      if (loaded.version !== JOURNAL_VERSION || !Array.isArray(loaded.reports) || !Array.isArray(loaded.checkpoints) || !Array.isArray(loaded.cleanups) || !Array.isArray(loaded.abandoned_attempts) || (loaded.omissions !== undefined && !Array.isArray(loaded.omissions))) throw new Error('invalid comparison journal');
      loaded.omissions ||= [];
      state = loaded;
    })().catch(error => { loading = null; throw error; });
    await loading;
  }
  async function save(next) {
    await fs.mkdir(path.dirname(journalPath), { recursive: true, mode: 0o700 });
    const temp = `${journalPath}.${id()}.tmp`;
    try {
      await fs.writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
      await fs.rename(temp, journalPath);
      state = next;
    } catch (error) {
      await fs.rm(temp, { force: true }).catch(() => {});
      throw error;
    }
  }
  function serial(fn) {
    const run = queue.then(async () => {
      await load();
      return clone(await fn());
    });
    queue = run.catch(() => {});
    return run;
  }
  function mutate(fn) {
    const run = mutationQueue.then(async () => {
      const next = clone(state);
      fn(next);
      await save(next);
    });
    mutationQueue = run.catch(() => {});
    return run;
  }
  function makeEntries(attachment) {
    return attachment.entries.map(entry => ({ entry, public_id: id(), reservation: id(), state: entry.screenshot.path ? 'pending' : 'unavailable', reason: entry.screenshot.unavailable || null }));
  }
  async function intake(kind, input) {
    const scope = clone(scopeKey(input.scope));
    if (!validRevision(scope.revision)) throw new Error('invalid checked revision');
    const binding = kind === 'verifier' ? required(input.hiddenResultId, 'hidden result') : null;
    const identity = { kind, attempt: attemptKey(scope) };
    if (kind === 'worker') {
      identity.task = required(scope.task, 'task');
      identity.report_path = required(scope.report_path, 'report path');
      identity.report_alias = scope.report_alias;
      identity.revision = scope.revision;
    }
    const key = hash(stable(identity));
    let attachment = input.attachment == null ? null : parseAttachment(input.attachment);
    let malformed = false;
    if (kind === 'verifier' && input.reportText != null) {
      try { attachment = parseReport(input.reportText); }
      catch { attachment = null; malformed = true; }
    }
    const canonical = stable({ scope, binding, payload: input.payload ?? null, attachment: input.attachment ?? null, reportText: kind === 'verifier' ? input.reportText ?? null : null });
    const existing = state.reports.find(r => r.key === key);
    if (existing) {
      if (existing.canonical !== canonical) throw new Error('comparison intake conflict');
      if (input.historyOnly && !existing.history_only && !existing.checkpoint_id) {
        await mutate(next => { findRecord(next, key).history_only = true; });
      }
      return receipt(existing);
    }
    if (binding && state.reports.some(r => r.result_id === binding)) throw new Error('result identity conflict');
    const omittedSlot = kind === 'verifier' && (state.omissions || []).some(o => o.thread_id === scope.thread_id && o.local_run_id === scope.local_run_id && o.round_id === scope.round_id && o.slot === scope.slot);
    const abandoned = omittedSlot || (!input.historyOnly && state.abandoned_attempts.includes(attemptKey(scope)));
    const createdAt = now();
    const entries = attachment && !abandoned ? makeEntries(attachment) : [];
    const report = {
      key, canonical, kind, scope, result_id: binding, delivery_id: kind === 'worker' ? id() : null,
      payload: input.payload ?? null, created_at: createdAt, entries, malformed, abandoned,
      legacy_hold_until: !abandoned && !attachment ? createdAt + HOLD : null,
      disposition: abandoned ? 'abandoned' : entries.length ? 'evidence' : attachment ? 'no_evidence' : 'undetermined',
      checkpoint_id: null, ...(input.historyOnly ? { history_only: true } : {})
    };
    await mutate(next => { next.reports.push(report); });
    return receipt(report);
  }
  function receipt(r) {
    return {
      ...(r.kind === 'worker' ? { worker_key: r.key, delivery_id: r.delivery_id, payload: clone(r.payload) } : {}),
      result_id: r.result_id, disposition: r.disposition
    };
  }
  function findReport(s, resultId) {
    required(resultId, 'accepted result');
    const report = s.reports.find(x => x.result_id === resultId);
    if (!report) throw new Error('unknown comparison result');
    return report;
  }
  function findRecord(s, key) { return s.reports.find(r => r.key === key); }
  function safeThread(thread) { if (!/^[A-Za-z0-9_-]{1,128}$/.test(thread)) throw new Error('invalid thread'); return thread; }
  function textPublic(value, max = 512) { if (value == null) return undefined; if (typeof value !== 'string' || value.length > max || !publicText(value)) throw new Error('invalid public text'); return value.trim() || undefined; }
  async function checkpoint(input) {
    const { scope, roster, reports, checkpoint_id: checkpointId } = input;
    if (!scope || !Array.isArray(roster) || !Array.isArray(reports) || !roster.length) throw new Error('missing trusted roster');
    for (const k of ['thread_id', 'local_run_id', 'sharing_session']) required(scope[k], k);
    required(checkpointId, 'checkpoint'); required(scope.cohort_id, 'cohort'); safeThread(scope.thread_id);
    const existing = state.checkpoints.find(c => c.checkpoint_id === checkpointId && sameRun(c.scope, scope));
    const canonical = stable(input);
    if (existing) { if (existing.canonical !== canonical) throw new Error('checkpoint conflict'); return { checkpoint_id: checkpointId, report_ids: existing.report_ids }; }
    if (state.checkpoints.some(c => sameRun(c.scope, scope) && c.scope.cohort_id === scope.cohort_id)) throw new Error('cohort already checkpointed');
    if (new Set(roster.map(x => x.result_id)).size !== roster.length || roster.length !== reports.length || new Set(reports.map(x => x.result_id)).size !== reports.length) throw new Error('incomplete roster');
    const prepared = roster.map((member, order) => {
      const choice = reports.find(x => x.result_id === member.result_id);
      const report = findReport(state, member.result_id);
      if (!choice || !same(member.scope, report.scope) || !sameRun(report.scope, scope) || report.checkpoint_id || report.abandoned || report.history_only) throw new Error('roster mismatch');
      if (!['publish', 'no_evidence', 'withdraw'].includes(choice.disposition)) throw new Error('invalid disposition');
      if (choice.disposition === 'publish' && !report.entries.length) throw new Error('no evidence to publish');
      if (choice.disposition === 'no_evidence' && report.entries.length) throw new Error('evidence exists');
      const summary = textPublic(choice.summary, 2000);
      const notes = choice.notes ?? {};
      if (!notes || typeof notes !== 'object' || Array.isArray(notes) || Object.keys(notes).some(k => !report.entries.some(e => e.entry.id === k))) throw new Error('invalid notes');
      const normalizedNotes = Object.fromEntries(Object.entries(notes).map(([key, note]) => [key, textPublic(note, 1000)]).filter(([, note]) => note !== undefined));
      const mockups = choice.mockups ?? {};
      if (typeof mockups !== 'object' || Array.isArray(mockups) || Object.keys(mockups).some(k => !report.entries.some(e => e.entry.id === k))) throw new Error('invalid mockup choices');
      const selections = Object.fromEntries(Object.entries(mockups).map(([key, value]) => [key, parseMockup(value) || { unavailable: value === null ? 'mockup unavailable' : 'invalid mockup reference' }]));
      return { result_id: report.result_id, disposition: choice.disposition, order, summary, notes: normalizedNotes, mockups: selections };
    });
    const sharedAt = input.shared_at ?? now();
    const lastSequence = state.checkpoints.reduce((max, item) =>
      sameRun(item.scope, scope) ? Math.max(max, item.sequence) : max, -1);
    const sequence = input.sequence ?? lastSequence + 1;
    if (![sharedAt, sequence].every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error('invalid checkpoint order');
    const cp = { checkpoint_id: checkpointId, scope: clone(scope), canonical, shared_at: sharedAt, sequence, report_ids: prepared.map(p => p.result_id) };
    await mutate(next => {
      next.checkpoints.push(cp);
      for (const p of prepared) {
        const report = findReport(next, p.result_id);
        report.checkpoint_id = checkpointId;
        report.choice = p;
        report.legacy_hold_until = null;
        if (p.disposition !== 'publish') {
          report.disposition = p.disposition;
          stopPendingEntries(report, 'withdrawn');
        }
      }
    });
    return { checkpoint_id: checkpointId, report_ids: cp.report_ids };
  }
  async function disposeLegacy(input) {
    const r = findReport(state, input.result_id);
    if (r.checkpoint_id) throw new Error('already checkpointed');
    if (r.abandoned) throw new Error('legacy hold ended');
    const entries = input.entries;
    if (!Array.isArray(entries) || entries.length > 100) throw new Error('invalid legacy list');
    const attachment = parseAttachment({ version: 1, entries: entries.map((item, i) => ({
      id: item.id ?? `legacy-${i + 1}`, screen: item.screen ?? `Screen ${i + 1}`,
      screenshot: item.screenshot ?? (item.path ? { path: item.path } : { unavailable: item.unavailable }),
      device: item.device, state: item.state, ...(item.mockup !== undefined ? { mockup: item.mockup } : {}), observations: item.observations
    })) });
    const canonical = stable({ entries: attachment.entries, disposition: input.disposition || 'supplied' });
    if (r.legacy_canonical) { if (r.legacy_canonical !== canonical) throw new Error('legacy disposition conflict'); return receipt(r); }
    if (r.disposition !== 'undetermined' || r.legacy_hold_until == null || now() >= r.legacy_hold_until) throw new Error('legacy hold ended');
    await mutate(next => {
      const report = findReport(next, input.result_id);
      report.entries = makeEntries(attachment);
      report.disposition = report.entries.length ? 'evidence' : 'no_evidence';
      report.legacy_hold_until = null;
      report.legacy_canonical = canonical;
    });
    return receipt(findReport(state, input.result_id));
  }
  async function prepare({ result_id: resultId, entries }, repairs, openRepair) {
    const report = findReport(state, resultId);
    if (report.checkpoint_id || report.abandoned) throw new Error('comparison preparation is closed');
    if (!Array.isArray(entries) || entries.length > 100) throw new Error('invalid comparison preparation');
    const prepared = new Map((report.preparation?.entries || []).map(entry => [entry.id, entry]));
    for (const entry of entries) {
      if (!entry || !report.entries.some(item => item.entry.id === entry.id)) throw new Error('unknown comparison entry');
      const next = { ...prepared.get(entry.id), id: entry.id };
      if (Object.hasOwn(entry, 'note')) next.note = textPublic(entry.note, 1000);
      if (Object.hasOwn(entry, 'mockup')) {
        next.mockup = entry.mockup === null ? null : parseMockup(entry.mockup);
        if (next.mockup === undefined) throw new Error('invalid comparison mockup');
      }
      prepared.set(entry.id, next);
    }
    // Store coordinator-supplied bytes before acknowledging. Keep the original
    // report immutable and use a fresh reservation so prior cleanup cannot race it.
    const staged = new Map();
    try {
      for (const [entryId, filename] of repairs || []) {
        const item = report.entries.find(e => e.entry.id === entryId);
        const invalid = () => Object.assign(Error('Supply a valid missing screenshot from your own worktree or session TMPDIR.'), { status: 422 });
        if (!item || (item.state !== 'unavailable' && !item.repaired) || report.history_only) throw invalid();
        let bytes, info;
        try {
          const handle = await openRepair(filename);
          try { bytes = await readCapture(handle); } finally { await handle.close(); }
          info = imageInfo(bytes);
          if (!info.width || !info.height || info.width > 32768 || info.height > 32768) throw invalid();
        } catch { throw invalid(); }
        const digest = hash(bytes);
        if (item.repaired && item.state !== 'unavailable') {
          if (item.digest !== digest) throw invalid();
          continue;
        }
        const reservation = id();
        await fs.mkdir(stageDir, { recursive: true, mode: 0o700 });
        staged.set(entryId, { reservation, repaired: true, state: 'pending', reason: null, digest,
          basename: `0-wc-comparison-${reservation}.${info.extension}`, width: info.width, height: info.height });
        await fs.writeFile(path.join(stageDir, reservation), bytes, { flag: 'wx', mode: 0o600 });
      }
      await mutate(next => {
        const target = findReport(next, resultId);
        target.preparation = { entries: [...prepared.values()] };
        for (const item of target.entries) {
          const repair = staged.get(item.entry.id);
          if (repair) Object.assign(item, repair);
        }
      });
    } catch (error) {
      await Promise.all([...staged.values()].map(e => fs.rm(path.join(stageDir, e.reservation), { force: true })));
      throw error;
    }
    return { result_id: resultId, prepared: true };
  }
  function markAbandoned(report) {
    report.abandoned = true;
    report.disposition = 'abandoned';
    report.legacy_hold_until = null;
    stopPendingEntries(report, 'abandoned');
  }
  async function abandon(input) {
    const r = findReport(state, input.result_id);
    if (r.checkpoint_id) throw new Error('already checkpointed');
    if (!r.abandoned) await mutate(next => { markAbandoned(findReport(next, input.result_id)); });
    return { result_id: r.result_id, abandoned: true };
  }
  async function abandonAttempt({ scope }) {
    const attempt = attemptKey(scopeKey(scope));
    if (!state.abandoned_attempts.includes(attempt)) await mutate(next => {
      next.abandoned_attempts.push(attempt);
      for (const report of next.reports) {
        if (!report.checkpoint_id && attemptKey(report.scope) === attempt) markAbandoned(report);
      }
    });
    return { abandoned: true };
  }
  async function omitSlot(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid comparison omission');
    for (const k of ['thread_id', 'local_run_id', 'round_id', 'session', 'attempt_id', 'starter', 'starter_attempt']) required(input[k], k);
    if (input.slot !== 2 || input.slot_count !== 2) throw new Error('invalid omission slot');
    const build = input.build;
    if (!build || typeof build !== 'object' || Array.isArray(build) || build.mode !== 'comparison' || build.run_id !== input.local_run_id || typeof build.approval_id !== 'string' || !build.approval_id) {
      throw new Error('invalid omission build');
    }
    const abandoned = Array.isArray(input.abandoned_attempts)
      ? input.abandoned_attempts.map(a => ({ reporter: required(a?.reporter, 'abandoned reporter'), attempt: required(a?.attempt, 'abandoned attempt') }))
          .sort((a, b) => a.reporter.localeCompare(b.reporter) || a.attempt.localeCompare(b.attempt))
      : [];
    const normalizedBuild = { run_id: build.run_id, approval_id: build.approval_id, mode: build.mode };
    const canonical = stable({
      thread_id: input.thread_id, local_run_id: input.local_run_id, round_id: input.round_id,
      slot: 2, slot_count: 2, session: input.session, attempt_id: input.attempt_id,
      starter: input.starter, starter_attempt: input.starter_attempt, build: normalizedBuild, abandoned_attempts: abandoned,
    });
    const reply = item => ({ omitted: true, thread_id: item.thread_id, local_run_id: item.local_run_id, round_id: item.round_id, slot: item.slot, session: item.session, attempt_id: item.attempt_id });
    const existing = (state.omissions || []).find(o => o.thread_id === input.thread_id && o.local_run_id === input.local_run_id && o.round_id === input.round_id && o.slot === 2);
    if (existing) {
      if (existing.canonical !== canonical) throw new Error('comparison omission conflict');
      return reply(existing);
    }
    if (state.checkpoints.some(c => sameRun(c.scope, input) && c.scope.cohort_id === input.round_id)
      || state.reports.some(r => r.kind === 'verifier' && sameRun(r.scope, input) && r.scope.round_id === input.round_id && r.checkpoint_id)) {
      throw new Error('round already checkpointed');
    }
    if (state.reports.some(r => r.kind === 'verifier' && sameRun(r.scope, input) && r.scope.round_id === input.round_id && r.scope.slot === 2 && !r.abandoned)) {
      throw new Error('slot 2 report not abandoned');
    }
    for (const item of abandoned) {
      const key = attemptKey({ thread_id: input.thread_id, local_run_id: input.local_run_id, reporter: item.reporter, attempt: item.attempt });
      if (!state.abandoned_attempts.includes(key)) throw new Error('slot 2 attempt not abandoned');
    }
    const record = {
      thread_id: input.thread_id, local_run_id: input.local_run_id, round_id: input.round_id,
      slot: 2, slot_count: 2, session: input.session, attempt_id: input.attempt_id,
      starter: input.starter, starter_attempt: input.starter_attempt,
      build: clone(normalizedBuild), abandoned_attempts: clone(abandoned), canonical,
    };
    await mutate(next => { next.omissions ||= []; next.omissions.push(record); });
    return reply(record);
  }
  async function bindResult({ worker_key: key, hiddenResultId }) {
    required(hiddenResultId, 'hidden result');
    const r = findRecord(state, key);
    if (!r || r.kind !== 'worker') throw new Error('unknown worker comparison result');
    if (state.reports.some(other => other !== r && other.result_id === hiddenResultId)) throw new Error('result identity conflict');
    if (r.result_id && r.result_id !== hiddenResultId) throw new Error('result binding conflict');
    if (!r.result_id) await mutate(next => { findRecord(next, key).result_id = hiddenResultId; });
    return receipt(findRecord(state, key));
  }
  async function rejectWorkerResult(key) {
    const report = findRecord(state, key);
    if (report?.kind === 'worker' && !report.result_id && !report.abandoned) {
      await mutate(next => markAbandoned(findRecord(next, key)));
    }
  }
  function stopPendingEntries(report, reason) {
    for (const entry of report.entries) if (entry.state === 'pending') {
      entry.state = 'unavailable';
      entry.reason = reason;
    }
  }
  function entryRecord(s, key, entryId) {
    return findRecord(s, key).entries.find(e => e.public_id === entryId);
  }
  async function settleEntry(key, entryId, state, reason) {
    await mutate(next => {
      const entry = entryRecord(next, key, entryId);
      if (entry.state !== 'pending') return;
      entry.state = state;
      if (reason) entry.reason = reason;
    });
  }
  async function copyEntry(key, entryId) {
    let r = findRecord(state, key);
    let e = entryRecord(state, key, entryId);
    if (!e || e.state !== 'pending') return;
    const stage = path.join(stageDir, e.reservation);
    const threadId = safeThread(r.scope.thread_id);
    const dir = path.join(uploadsDir, threadId);
    let bytes;
    if (e.digest) {
      const recovered = await withUpload(threadId, async () => {
        if (!await matchesFinal(path.join(dir, e.basename), e.digest)) return false;
        await settleEntry(key, entryId, 'ready');
        return true;
      });
      if (recovered) { await fs.rm(stage, { force: true }); return; }
      bytes = await fs.readFile(stage).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (bytes && hash(bytes) !== e.digest) bytes = null;
    }
    if (!bytes && e.repaired) {
      await settleEntry(key, entryId, 'unavailable', 'replacement capture unavailable');
      return;
    }
    if (!bytes) {
      try {
        if (typeof openSource !== 'function') throw new Error('source adapter unavailable');
        const handle = await openSource(clone(r.scope), e.entry.screenshot.path);
        try { bytes = await readCapture(handle); }
        finally { await handle.close(); }
      } catch (error) {
        r = findRecord(state, key);
        if (error.permanent || error.status === 422 || (r.legacy_canonical && r.checkpoint_id)) {
          await settleEntry(key, entryId, 'unavailable', 'capture unavailable');
        }
        return;
      }
      let info;
      try {
        info = imageInfo(bytes);
        if (!info.width || !info.height || info.width > 32768 || info.height > 32768) throw new Error('invalid dimensions');
      } catch {
        await settleEntry(key, entryId, 'unavailable', 'unsupported image');
        return;
      }
      const digest = hash(bytes);
      if (e.digest && digest !== e.digest) {
        await settleEntry(key, entryId, 'unavailable', 'capture changed');
        return;
      }
      await fs.mkdir(stageDir, { recursive: true, mode: 0o700 });
      const tmp = `${stage}.${id()}.tmp`;
      try { await fs.writeFile(tmp, bytes, { flag: 'wx', mode: 0o600 }); await fs.rename(tmp, stage); }
      finally { await fs.rm(tmp, { force: true }); }
      await mutate(next => {
        const item = entryRecord(next, key, entryId);
        if (item.state !== 'pending') return;
        item.digest = digest;
        item.basename = `0-wc-comparison-${item.reservation}.${info.extension}`;
        item.width = info.width;
        item.height = info.height;
      });
      await fault('after_stage', { result_id: r.result_id, entry_id: entryId });
    }
    try {
      await withUpload(threadId, async () => {
        e = entryRecord(state, key, entryId);
        if (e.state !== 'pending' || !e.digest) return;
        const privateDir = path.join(dir, '.comparison-staging');
        await fs.mkdir(privateDir, { recursive: true, mode: 0o700 });
        const tmp = path.join(privateDir, e.reservation);
        const final = path.join(dir, e.basename);
        // A killed process can leave this reservation behind. The private
        // directory and basename are outside the flat upload read route.
        await fs.rm(tmp, { force: true });
        try {
          await fs.writeFile(tmp, bytes, { mode: 0o600, flag: 'wx' });
          await fault('before_rename', { result_id: r.result_id, entry_id: entryId });
          if (entryRecord(state, key, entryId).state !== 'pending') return;
          if (!await matchesFinal(final, e.digest)) await fs.rename(tmp, final);
          await fault('after_rename', { result_id: r.result_id, entry_id: entryId });
          await settleEntry(key, entryId, 'ready');
        } finally {
          await fs.rm(tmp, { force: true });
        }
      });
    } finally {
      if (entryRecord(state, key, entryId).state !== 'pending') await fs.rm(stage, { force: true });
    }
  }
  function buildBatch(r, cp) {
    const entries = r.entries.map(e => {
      const screen = e.entry.screen.trim();
      const item = { id: e.public_id, screen: screen && publicText(screen) ? screen : 'Screen', screenshot: e.state === 'ready' ? { file: e.basename, width: e.width, height: e.height } : { unavailable: 'capture unavailable' } };
      for (const field of ['device', 'state']) {
        const value = e.entry[field]?.trim();
        if (value && publicText(value)) item[field] = value;
      }
      const mockup = Object.hasOwn(r.choice.mockups, e.entry.id) ? r.choice.mockups[e.entry.id] : e.entry.mockup;
      if (mockup) item.mockup = clone(mockup);
      if (e.entry.observations) item.observations = clone(e.entry.observations);
      const note = Object.hasOwn(r.choice.notes, e.entry.id) ? textPublic(r.choice.notes[e.entry.id], 1000) : undefined;
      if (note) item.note = note;
      return item;
    });
    const summary = textPublic(r.choice.summary, 2000);
    return { version: 1, thread_id: cp.scope.thread_id, local_run_id: cp.scope.local_run_id, sharing_session: cp.scope.sharing_session, checkpoint_id: cp.checkpoint_id, result_id: r.result_id, shared_at: cp.shared_at, sequence: cp.sequence, order: r.choice.order, entries, ...(summary ? { summary } : {}) };
  }
  function reportCheckpoint(report) {
    return state.checkpoints.find(c => c.checkpoint_id === report.checkpoint_id && sameRun(c.scope, report.scope));
  }
  async function reconcile() {
    const errors = [];
    const ordered = state.reports.map(report => ({ report, checkpoint: reportCheckpoint(report) }));
    ordered.sort((a, b) => {
      if (!a.checkpoint || !b.checkpoint) return Number(Boolean(b.checkpoint)) - Number(Boolean(a.checkpoint));
      return a.checkpoint.shared_at - b.checkpoint.shared_at || a.checkpoint.sequence - b.checkpoint.sequence
        || a.report.choice.order - b.report.choice.order;
    });
    await Promise.all(ordered.map(async ({ report: r0 }) => {
      if (r0.legacy_hold_until != null && now() >= r0.legacy_hold_until) await mutate(next => {
        const report = findRecord(next, r0.key);
        if (report.legacy_hold_until != null && now() >= report.legacy_hold_until) {
          report.legacy_hold_until = null;
          report.disposition = 'no_evidence';
        }
      });
      for (const entry of r0.entries) {
        try {
          if (entry.state === 'pending') await copyEntry(r0.key, entry.public_id);
          else if (entry.state === 'unavailable' && (entry.digest || entry.entry.screenshot.path)) await fs.rm(path.join(stageDir, entry.reservation), { force: true });
        } catch { errors.push({ result_id: r0.result_id, phase: 'copy' }); }
      }
      let report = findRecord(state, r0.key);
      if (!report.checkpoint_id || report.choice.disposition !== 'publish' || report.terminal || report.entries.some(e => e.state === 'pending')) return;
      if (!report.sealed) {
        try {
          const cp = reportCheckpoint(report);
          const sealed = JSON.stringify(buildBatch(report, cp));
          await mutate(next => { findRecord(next, r0.key).sealed = sealed; });
        } catch { errors.push({ result_id: report.result_id, phase: 'seal' }); return; }
      }
      report = findRecord(state, r0.key);
      try {
        if (typeof relay !== 'function') throw new Error('transport unavailable');
        const response = terminalResponse(await relay(report.sealed), report.entries);
        await mutate(next => { findRecord(next, r0.key).terminal = response; });
      } catch { errors.push({ result_id: report.result_id, phase: 'relay' }); }
    }));
    for (const original of state.cleanups) {
      let job = state.cleanups.find(j => j.id === original.id);
      if (job.done) continue;
      if (holdsAttempt(job.scope)) continue;
      for (const target of job.targets) {
        if (target.removed) continue;
        try {
          if (!cleanup || typeof cleanup.check !== 'function' || typeof cleanup.remove !== 'function') throw new Error('cleanup adapter unavailable');
          const check = await cleanup.check(clone(job), clone(target.target));
          if (!check || !same(check.target, target.target)) throw new Error('cleanup identity mismatch');
          if (check.state !== 'ready' && check.state !== 'removed') throw new Error('cleanup safeguard');
          if (check.state === 'ready') await cleanup.remove(clone(job), clone(target.target));
          await mutate(next => { const j = next.cleanups.find(x => x.id === job.id); j.targets.find(x => same(x.target, target.target)).removed = true; j.done = j.targets.every(x => x.removed); });
          job = state.cleanups.find(j => j.id === original.id);
        } catch { errors.push({ cleanup_id: job.id, phase: 'cleanup' }); break; }
      }
    }
    return { errors };
  }
  function holdsAttempt(scope) {
    const key = attemptKey(scopeKey(scope));
    return state.reports.some(report => attemptKey(report.scope) === key
      && (report.legacy_hold_until != null || report.entries.some(entry => entry.state === 'pending')));
  }
  function sourceDisposition(scope) {
    const key = attemptKey(scopeKey(scope));
    if (holdsAttempt(scope)) return 'held';
    if (state.abandoned_attempts.includes(key) || state.reports.some(report => attemptKey(report.scope) === key)) return 'settled';
    return 'unregistered';
  }
  async function deferCleanup(input) {
    scopeKey(input.scope); required(input.id, 'cleanup id');
    if (!Array.isArray(input.targets) || !input.targets.length || new Set(input.targets.map(stable)).size !== input.targets.length) throw new Error('invalid cleanup targets');
    const old = state.cleanups.find(x => x.id === input.id);
    const canonical = stable(input);
    if (old) { if (old.canonical !== canonical) throw new Error('cleanup conflict'); return { id: old.id, done: old.done }; }
    await mutate(next => { next.cleanups.push({ id: input.id, scope: clone(input.scope), canonical, targets: input.targets.map(target => ({ target: clone(target), removed: false })), done: false }); });
    return { id: input.id, done: false };
  }
  return {
    intakeWorker: input => serial(() => intake('worker', input)),
    intakeVerifier: input => serial(() => intake('verifier', input)),
    intakeLegacy: input => serial(() => intake(input.kind === 'worker' ? 'worker' : 'verifier', { ...input, attachment: null, reportText: null })),
    disposeLegacy: input => serial(() => disposeLegacy(input)),
    prepare: (input, repairs, openRepair) => serial(() => prepare(input, repairs, openRepair)),
    bindResult: input => serial(() => bindResult(input)),
    rejectWorkerResult: key => serial(() => rejectWorkerResult(key)),
    abandon: input => serial(() => abandon(input)),
    abandonAttempt: input => serial(() => abandonAttempt(input)),
    omitSlot: input => serial(() => omitSlot(input)),
    checkpoint: input => serial(() => checkpoint(input)),
    reconcile: async () => {
      await load();
      if (!reconciling) reconciling = reconcile().finally(() => { reconciling = null; });
      return clone(await reconciling);
    },
    deferCleanup: input => serial(() => deferCleanup(input)),
    holdsAttempt: scope => serial(() => holdsAttempt(scope)),
    sourceDisposition: scope => serial(() => sourceDisposition(scope)),
    status: () => serial(() => state)
  };
}
async function readCapture(handle) {
  const stat = await handle.stat();
  const invalid = () => Object.assign(new Error('invalid source'), { permanent: true });
  if (!stat.isFile() || stat.size > LIMIT || stat.size < 1) throw invalid();
  const bytes = Buffer.allocUnsafe(stat.size + 1);
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
    if (!bytesRead) break;
    offset += bytesRead;
  }
  if (offset !== stat.size) throw invalid();
  return bytes.subarray(0, offset);
}

async function matchesFinal(file, digest) {
  const existing = await fs.readFile(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (!existing) return false;
  if (hash(existing) !== digest) throw new Error('final comparison conflict');
  return true;
}

function terminalResponse(response, entries) {
  const nonempty = value => typeof value === 'string' && value.length > 0;
  if (response?.ok === false && response.permanent === true && nonempty(response.error)) {
    return { ok: false, permanent: true, error: response.error };
  }
  const receipt = response?.receipt;
  if (response?.ok !== true || !nonempty(receipt?.id) || !nonempty(receipt.group_id)
    || !Array.isArray(receipt.entries) || receipt.entries.length !== entries.length) throw new Error('transport pending');
  const settled = receipt.entries.map((entry, order) => {
    if (entry?.id !== entries[order].public_id || !(entry.screenshot_card_id === null || nonempty(entry.screenshot_card_id))
      || !nonempty(entry.built_status) || !nonempty(entry.mockup_status)) throw new Error('invalid publication receipt');
    return { id: entry.id, screenshot_card_id: entry.screenshot_card_id, built_status: entry.built_status, mockup_status: entry.mockup_status };
  });
  return { ok: true, receipt: { id: receipt.id, group_id: receipt.group_id, entries: settled } };
}

function defaultPublicText(s) {
  return !/[\u0000-\u001f\u007f]/.test(s) && !/(?:\b(?:bearer|token|secret|password|api[_ -]?key)\b|(?:^|\s)(?:\/|~\/|[A-Za-z]:\\))/i.test(s);
}
module.exports = { createComparisonJournal, imageInfo, defaultPublicText };
