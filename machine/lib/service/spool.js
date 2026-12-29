'use strict';
const path = require('node:path');
const fsp = require('node:fs/promises');
const { readJson, atomicWrite, mkdir } = require('./files');
const { adapters } = require('./adapters');
const crypto = require('node:crypto');
const { writeReportFile } = require('../verifier-report-lookup');
const { json } = require('./values');
const { workerRelay, bindWorkerResult } = require('../comparison-worker-results');
const { requestJson } = require('./http');
const { HUB_HEADER } = require('./constants');
const { nowIso } = require('../hook-timing');
const leadInput = require('../lead-input');
const { acknowledgeStructuredCompletion } = require('../structured-turns');

class SpoolMethods {

  async hasSpooledEvent(deliveryId) {
    if (!deliveryId) return false;
    const dir = path.join(this.stateDir, 'spool', 'events');
    const files = await fsp.readdir(dir).catch(() => []);
    if (files.some(f => f.endsWith(`-${deliveryId}.json`))) return true;
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const item = await readJson(path.join(dir, file), null);
      if (item && item.delivery_id === deliveryId) return true;
    }
    return false;
  }

  async emitEvent(event, { defer = false } = {}) {
    const spool = await this.spool('events', event, { durable: defer });
    // The hub can still hold the thread lock while waiting for the launch.
    // Commit readiness locally before replying, then let the spool deliver it.
    if (defer) setImmediate(() => this.drainSpool('events').catch(error => this.log(error)));
    else await this.drainSpool('events');
    return spool;
  }
  async spoolWaiting(session) { return adapters[session.cli].spoolWaiting.call(this, session); }
  async spool(kind, payload, { durable = false } = {}) {
    const dir = path.join(this.stateDir, 'spool', kind);
    const deliveryId = payload.delivery_id || crypto.randomUUID();
    let timestamp = Date.now(), order = '';
    if (kind === 'cards') timestamp = this.orderTime();
    if (kind === 'events') {
      // The ID is random. Use a separate sort key for locally prepared events in the same millisecond.
      timestamp = Math.max(timestamp, this.eventSpoolTime ?? 0);
      this.eventSpoolOrder = timestamp === this.eventSpoolTime ? this.eventSpoolOrder + 1 : 0;
      this.eventSpoolTime = timestamp;
      order = `${String(this.eventSpoolOrder).padStart(8, '0')}-`;
    }
    const name = `${String(timestamp).padStart(15, '0')}-${order}${deliveryId}.json`;
    const file = path.join(dir, name);
    const stored = { ...payload, delivery_id: deliveryId };
    await (durable ? writeReportFile : atomicWrite)(file, `${json(stored)}\n`);
    return { file, payload: stored };
  }
  // One strictly increasing clock stamps ordinary card files and journaled worker results, so a
  // same-thread card and result compare by their stored times.
  orderTime() {
    this.cardSpoolTime = Math.max(Date.now(), (this.cardSpoolTime ?? 0) + 1);
    return this.cardSpoolTime;
  }
  deliveryId(file) {
    const match = /-([0-9a-f-]{36})\.json$/i.exec(file);
    return match ? match[1] : crypto.randomUUID();
  }
  async rejectSpool(kind, file, reason) {
    const from = path.join(this.stateDir, 'spool', kind, file);
    const toDir = path.join(this.stateDir, 'spool', 'rejected', kind);
    await mkdir(toDir);
    try { await fsp.rename(from, path.join(toDir, file)); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    this.log(`rejected ${kind} spool ${file}: ${reason}`);
  }
  spoolOwner(kind, payload) {
    // Raw hook files have not yet been authenticated; resolve their session.
    return (kind === 'events' && payload.prepared !== true
      ? this.sessions[payload.session]?.thread_id
      : payload.thread_id || this.sessions[payload.session]?.thread_id) || null;
  }
  spoolActive(kind) {
    this.activeSpoolThreads ||= new Map();
    if (!this.activeSpoolThreads.has(kind)) this.activeSpoolThreads.set(kind, new Set());
    return this.activeSpoolThreads.get(kind);
  }
  async drainSpool(kind) {
    this.spoolPasses ||= new Map();
    if (!this.spoolPasses.has(kind)) this.spoolPasses.set(kind, new Set());
    const passes = this.spoolPasses.get(kind), earlier = [...passes];
    const pass = this.runSpoolPass(kind, earlier);
    passes.add(pass);
    try { return await pass; } finally { passes.delete(pass); }
  }
  // Journaled worker results already in the private journal and not yet bound to a hub receipt.
  async pendingWorkerReports() {
    if (!this.comparison?.journal) return [];
    const { reports } = await this.comparison.journal.status();
    return reports.filter(report => report.kind === 'worker' && !report.result_id && !report.abandoned);
  }
  // The earliest unsent item for each thread across the ordinary card files and the journal. Order
  // is the stored time (file name or journal created_at), then journal before card, then identity.
  async spoolHeads(kind, dir, skipped = new Set(), index = new Map()) {
    const files = (await fsp.readdir(dir).catch(() => [])).filter(f => f.endsWith('.json')).sort();
    const heads = new Map();
    for (const file of files) {
      if (skipped.has(file)) continue;
      // Share tiny routing records between workers for this pass only. The
      // directory is listed again for new arrivals and dispatch reads the
      // current payload. Never retain prompts, transcripts or card bodies.
      if (!index.has(file)) index.set(file, readJson(path.join(dir, file), null).then(payload => {
        if (!payload) { index.delete(file); return null; }
        const { session, thread_id, prepared } = payload;
        return { session, thread_id, prepared };
      }));
      const route = await index.get(file);
      if (!route) continue;
      const owner = this.spoolOwner(kind, route);
      if (!heads.has(owner)) heads.set(owner, { file, key: [Number(/^(\d{1,15})-/.exec(file)?.[1] ?? 0), 1, this.deliveryId(file)] });
    }
    if (kind === 'cards') {
      const seen = new Set();
      for (const report of await this.pendingWorkerReports()) {
        const owner = report.scope?.thread_id || null;
        if (seen.has(owner)) continue;
        seen.add(owner);
        const key = [Number(report.created_at) || 0, 0, String(report.delivery_id)];
        const current = heads.get(owner);
        const earlier = !current || key[0] < current.key[0] || (key[0] === current.key[0] && key[1] < current.key[1]);
        if (earlier) heads.set(owner, { report, key });
      }
    }
    return heads;
  }
  async runSpoolPass(kind, earlier) {
    if (this.startingUp || !this.config.hub_url) return;
    const dir = path.join(this.stateDir, 'spool', kind);
    if (kind === 'events') {
      if (!this.legacySpoolRecovery) {
        this.legacySpoolRecovery = (async () => {
          const existing = [...await fsp.readdir(dir).catch(() => []), ...await fsp.readdir(path.join(this.stateDir, 'spool', 'staged-clears')).catch(() => [])];
          for (const session of Object.values(this.sessions)) {
            for (const event of [...(session.lead_input?.legacy_clears || [])]) {
              if (event?.delivery_id && !existing.some(file => file.endsWith(`-${event.delivery_id}.json`))) await this.spool('events', event);
            }
          }
        })().finally(() => { this.legacySpoolRecovery = null; });
      }
      await this.legacySpoolRecovery;
    }
    const active = this.spoolActive(kind), paused = new Set(), skipped = new Set(), index = new Map();
    let starts = 0;
    const worker = async () => {
      while (starts < 32) {
        const heads = await this.spoolHeads(kind, dir, skipped, index);
        // Rotate through eligible threads by name so a thread with a long queue cannot keep the slot.
        const eligible = [...heads].filter(([owner]) => !paused.has(owner) && !active.has(owner)).sort(([a], [b]) => String(a ?? '').localeCompare(String(b ?? '')));
        if (!eligible.length || starts >= 32 || active.size >= 2) return;
        this.spoolCursor ||= new Map();
        const cursor = this.spoolCursor.get(kind);
        const [owner, head] = (cursor === undefined ? eligible[0] : eligible.find(([name]) => String(name ?? '').localeCompare(String(cursor ?? '')) > 0)) || eligible[0];
        this.spoolCursor.set(kind, owner);
        active.add(owner);
        starts++;
        try {
          if (head.report) {
            const result = await this.relayComparisonWorkerResult(workerRelay(head.report), { reserved: true });
            // A refusal abandons the report, so the next one for the thread may go. Anything else waits.
            if (result.body?.spooled || result.status < 200 || (result.status >= 300 && ![400, 403, 409, 422].includes(result.status))) paused.add(owner);
          } else if (await fsp.stat(path.join(dir, head.file)).then(() => true, () => false)) {
            // Another pass may have removed its snapshot before this reservation.
            const outcome = await this.drainSpoolNow(kind, head.file, owner);
            if (outcome === 'reroute') continue;
            if (outcome === 'skip') skipped.add(head.file);
            else if (await fsp.stat(path.join(dir, head.file)).then(() => true, () => false)) paused.add(owner);
          }
        } finally {
          if (head.file) index.delete(head.file);
          active.delete(owner);
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (!starts && earlier.length) {
      await Promise.allSettled(earlier);
      await Promise.all([worker(), worker()]);
    }
  }
  // Retry every journaled worker result: the shared card pass sends them with the ordinary cards.
  async retryComparisonWorkerResults() { return this.drainSpool('cards'); }
  relayComparisonWorkerResult(payload, { reserved = false } = {}) {
    const inflight = this.comparisonWorkerRelays ||= new Map();
    const id = payload.delivery_id;
    const existing = inflight.get(id);
    if (existing) return existing;
    const relay = (async () => {
      const pending = { status: 202, body: { ok: true, spooled: true, id } };
      if (!this.config.hub_url) return pending;
      const active = this.spoolActive('cards');
      const owner = payload.thread_id || null;
      if (!reserved) {
        if (active.has(owner)) return pending;
        active.add(owner);
      }
      try {
        // Only the thread's earliest durable item goes: an older card or result sends first.
        const head = (await this.spoolHeads('cards', path.join(this.stateDir, 'spool', 'cards'))).get(owner);
        if (!head?.report || head.report.delivery_id !== id) return pending;
        const response = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/cards`, 'POST', { [HUB_HEADER]: await this.secret() }, payload, this.cardTimeoutMs, false, true);
        const body = JSON.parse(response.body || '{}');
        if (response.status >= 200 && response.status < 300) {
          const receipt = { delivery_id: id, worker_key: payload.comparison_result.key };
          await bindWorkerResult(this.comparison.journal, { receipt }, { status: response.status, body });
          return { status: response.status, body };
        }
        if ([400, 403, 409, 422].includes(response.status)) {
          await this.comparison.journal.rejectWorkerResult(payload.comparison_result.key);
          return { status: response.status, body: { error: 'comparison worker result refused' } };
        }
      } catch { /* The exact report and relay identity are already durable. */ }
      finally {
        if (!reserved) {
          active.delete(owner);
          this.drainSpool('cards').catch(error => this.log(error));
        }
      }
      return pending;
    })().finally(() => inflight.delete(id));
    inflight.set(id, relay);
    return relay;
  }
  async drainSpoolNow(kind, onlyFile = null, reservedOwner = undefined) {
    if (!this.config.hub_url) return;
    const dir = path.join(this.stateDir, 'spool', kind);
    const files = (await fsp.readdir(dir).catch(() => [])).filter(f => f.endsWith('.json') && (!onlyFile || f === onlyFile)).sort();
    const pausedThreads = new Set();
    for (const file of files) {
      const receivedAt = nowIso();
      let payload = await readJson(path.join(dir, file), null); if (!payload) continue;
      const threadId = this.spoolOwner(kind, payload);
      // A raw hook may have been prepared or its session replaced since
      // scheduling. Reacquire the correct thread before doing any work.
      if (reservedOwner !== undefined && threadId !== reservedOwner) return 'reroute';
      if (pausedThreads.has(threadId)) continue;
      if (!payload.delivery_id) {
        payload.delivery_id = this.deliveryId(file);
        if (kind !== 'events' || payload.prepared === true) await atomicWrite(path.join(dir, file), `${json(payload)}\n`);
      }
      if (kind === 'events' && payload.prepared !== true) {
        const spooledMatch = /^(\d{13,15})-/.exec(file);
        const spooledAt = spooledMatch ? Number(spooledMatch[1]) : null;
        try {
          const prepared = await this.hook(payload.session, payload, { spooled: true, receivedAt, receiptSource: 'raw-spool', deliveryId: payload.delivery_id, spooledAt, rawFile: file });
          if (prepared.deferred) return 'skip';
          if (prepared.consumed) { await fsp.rm(path.join(dir, file), { force: true }); continue; }
          if (prepared.ignored) { await this.rejectSpool(kind, file, 'event ignored by the live hook handler'); continue; }
          // An earlier preparation for the same source already owns its ID.
          payload = { ...prepared.event, delivery_id: prepared.event.delivery_id || payload.delivery_id };
        } catch (error) {
          if (error.retryVerifierReport) return 'skip';
          await this.rejectSpool(kind, file, error.message || String(error));
          continue;
        }
        await atomicWrite(path.join(dir, file), `${json(payload)}\n`);
      }
      try {
        const { prepared: ignoredPrepared, ...eventBody } = payload;
        const response = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/${kind === 'staged-clears' ? 'events' : kind}`, 'POST', { [HUB_HEADER]: await this.secret() }, (kind === 'events' || kind === 'staged-clears') ? eventBody : payload, this.cardTimeoutMs, false, true);
        const trackedClear = (kind === 'events' || kind === 'staged-clears') && payload.type === 'prompt-cleared' && Boolean(payload.legacy_prompt_id);
        if (response.status >= 200 && response.status < 300) {
          if (trackedClear) {
            let answer = null;
            try { answer = JSON.parse(response.body || 'null'); } catch { answer = null; }
            const idMatches = Boolean(
              answer && typeof answer === 'object' && !Array.isArray(answer) &&
              (answer.legacy_prompt_id === undefined || answer.legacy_prompt_id === payload.legacy_prompt_id) &&
              (answer.delivery_id === undefined || answer.delivery_id === payload.delivery_id)
            );
            if (idMatches && answer.delivery_id === payload.delivery_id && answer.staged === true && kind === 'events') {
              const stagedDir = path.join(this.stateDir, 'spool', 'staged-clears');
              await mkdir(stagedDir);
              await fsp.rename(path.join(dir, file), path.join(stagedDir, file));
              continue;
            }
            if (!idMatches || answer.staged === true || (answer.applied !== true && answer.superseded !== true)) return 'skip';
            await this.withSessionLock(payload.session, () => this.withHookLock(payload.session, async () => {
              const sess = this.sessions[payload.session];
              const li = sess?.lead_input;
              if (!li?.legacy_clears?.some(e => e.delivery_id === payload.delivery_id && e.legacy_prompt_id === payload.legacy_prompt_id)) return;
              li.legacy_clears = li.legacy_clears.filter(e => !(e.delivery_id === payload.delivery_id && e.legacy_prompt_id === payload.legacy_prompt_id));
              if (!li.legacy_clears.length && !sess.prompt_open && !li.legacy_prompt_pending && !li.legacy_prompt_id) {
                leadInput.markLegacyClearAcknowledged(sess);
              }
              await this.persistSessions();
            }));
          }
          if (kind === 'cards') await this.sudo.accepted(payload);
          if (kind === 'events' && payload.type === 'verifier-report-unresolved') await this.verifierReports.acknowledge(payload);
          if (kind === 'events' && payload.structured_stop === true) await acknowledgeStructuredCompletion(this, payload);
          await fsp.unlink(path.join(dir, file));
          if (kind === 'events' && payload.type === 'prompt-cleared' && !payload.legacy_prompt_id) {
            await this.settleUntrackedPromptClear(payload.session);
          }
          continue;
        }
        if (response.status >= 400 && response.status < 500) {
          if (trackedClear) return 'skip';
          let reason = `hub refused (${response.status})`;
          try { reason = JSON.parse(response.body || '{}').error || reason; } catch { /* keep status */ }
          if (kind === 'cards') await this.sudo.dropped(payload);
          await this.rejectSpool(kind, file, reason);
          continue;
        }
      } catch {
        // The original file and delivery id are retained for the next drain.
      }
      // A slow hub operation for one thread must not hold up another thread's ready event.
      pausedThreads.add(threadId);
    }
  }
  async forwardSession(agent, input, { deadline, signal, route = 'session' } = {}) {
    if (!this.config.hub_url) throw Object.assign(new Error('hub unavailable'), { status: 503 });
    const launch = input?.action === 'start';
    const started = Date.now();
    const until = launch ? Math.min(started + this.retryWindow, Number.isSafeInteger(deadline) ? deadline : Infinity) : started + this.retryWindow;
    const headers = { [HUB_HEADER]: await this.secret(), ...(launch ? { 'x-wheelchair-launch-deadline': String(until) } : {}) };
    if (launch && agent.transport === 'native') {
      if (!agent.session_instance || !this.nativeOwners.matches(this.nativeOwners.owners.get(agent.name), agent)) {
        throw Object.assign(new Error('unverified native caller'), { status: 403 });
      }
      headers['x-wheelchair-native-caller'] = agent.session_instance;
    }
    let diagnostics = 0;
    const problem = (time, outcome) => { if (diagnostics++ < 8) this.launchDiagnostic('machine-forward', 'start', input.attempt_id, time, outcome, true); };
    while (true) {
      const attemptStarted = Date.now();
      if (launch && (signal?.aborted || attemptStarted >= until)) {
        this.launchDiagnostic('machine-forward', 'start', input.attempt_id, started, signal?.aborted ? 'disconnected' : 'deadline', true);
        throw Object.assign(new Error('hub unavailable'), { status: 503 });
      }
      const attemptTimeout = launch ? Math.min(5000, until - attemptStarted) : 5000;
      try {
        const response = await requestJson(`${this.config.hub_url.replace(/\/$/, '')}/api/machine/${route}`, 'POST', headers, { ...input, calling_session: agent.name }, attemptTimeout, false, launch, launch ? signal : undefined);
        if (response.status >= 200 && response.status < 300) {
          if (launch) this.launchDiagnostic('machine-forward', 'start', input.attempt_id, attemptStarted, 'success');
          return JSON.parse(response.body || '{}');
        }
        if (response.status < 502 || response.status > 504) {
          if (launch) this.launchDiagnostic('machine-forward', 'start', input.attempt_id, attemptStarted, 'terminal-refusal', true);
          let reason = 'hub refused the request', marked = false;
          try { const body = JSON.parse(response.body || '{}'); reason = (typeof body.detail === 'string' && body.detail ? body.detail : body.error) || reason; marked = response.status < 500 && body.agent_reason === true; } catch { /* keep the generic reason */ }
          throw Object.assign(new Error(reason), { status: response.status, refused: true, ...(marked ? { agent_reason: true } : {}) });
        }
        if (launch) problem(attemptStarted, 'retryable-response');
      } catch (error) {
        if (error.refused) throw error;
        if (launch) problem(attemptStarted, signal?.aborted ? 'disconnected' : error.message === 'response timeout' ? 'dribble-timeout' : error.message === 'timeout' ? 'timeout' : 'transport-failure');
      }
      if (Date.now() >= until || (launch && signal?.aborted)) throw Object.assign(new Error('hub unavailable'), { status: 503 });
      if (launch) {
        await new Promise(resolve => {
          const timer = setTimeout(done, Math.min(this.retryDelay, Math.max(0, until - Date.now())));
          function done() { clearTimeout(timer); signal?.removeEventListener('abort', done); resolve(); }
          signal?.addEventListener('abort', done, { once: true });
          if (signal?.aborted) done();
        });
      } else await new Promise(resolve => setTimeout(resolve, this.retryDelay));
    }
  }
}
module.exports = { SpoolMethods };
