'use strict';
// Durable machine side of a confirmed Archive: one fence, two steps ("stop" observes and
// stops, "preserve" removes once the hub released custody), a cumulative receipt, and the
// registry that lets the fence wait for legacy `POST /v1/archive` handlers admitted earlier.
// Everything the fence needs survives a restart in `archive-confirmed.json`.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const PROTOCOL = 1;
const OPERATION = /^[A-Za-z0-9._:-]{1,128}$/;
const THREAD = /^[A-Za-z0-9._-]+$/;
const SUDO_ID = /^[0-9a-f]{32}$/;
const ASIDE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEPT_NAME = /^[0-9]+-[A-Za-z0-9._-]+$/;
const RETIRED_LIMIT = 20;
const sleep = ms => new Promise(resolve => { const timer = setTimeout(resolve, ms); timer.unref?.(); });
const refuse = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const item = (code, message, location) => ({ code, message, ...(location ? { location } : {}) });
const hash = async file => {
  const sum = crypto.createHash('sha256');
  const handle = await fsp.open(file, 'r');
  try { for await (const chunk of handle.createReadStream({ autoClose: false })) sum.update(chunk); } finally { await handle.close(); }
  return sum.digest('hex');
};

class ArchiveConfirmed {
  constructor(service, { atomicWrite, readJson, drainWaitMs } = {}) {
    this.service = service;
    this.atomicWrite = atomicWrite;
    this.readJson = readJson;
    this.file = path.join(service.stateDir, 'archive-confirmed.json');
    this.drainWaitMs = drainWaitMs ?? Number(process.env.WHEELCHAIR_ARCHIVE_DRAIN_MS || 2000);
    this.records = new Map();
    this.retired = new Map();
    this.legacy = new Map();
    this.admissions = new Map();
    this.durable = new Map();
    this.running = new Map();
    this.again = new Set();
    this.writes = Promise.resolve();
  }

  async load() {
    const data = await this.readJson(this.file, { records: {}, retired: {} });
    this.records = new Map(Object.entries(data.records || {}).filter(([id, record]) => THREAD.test(id) && record?.operation_id));
    this.retired = new Map(Object.entries(data.retired || {}).map(([id, list]) => [id, Array.isArray(list) ? list : []]));
    for (const [id, record] of this.records) {
      delete record.closing;
      // Stopped and drained evidence belongs to the run that gathered it. After a restart it is
      // gathered again before anything is released or removed; a finished operation keeps its receipt.
      if (!record.complete) Object.assign(record, { legacy_drained: false, stopped: false, stop_scope: null, holds: [] });
      this.applyFence(id);
    }
  }
  // The snapshot (and what it proves is durable) is taken now, in call order, so a later
  // change is never reported as written by an earlier call.
  persist() {
    const data = `${JSON.stringify({ records: Object.fromEntries(this.records), retired: Object.fromEntries(this.retired) })}\n`;
    const marks = new Map([...this.records].map(([id, record]) => [id, { stopped: record.stopped, legacy_drained: record.legacy_drained, scope: record.stop_scope || null, revision: record.revision }]));
    const write = () => this.atomicWrite(this.file, data, 0o600);
    const pending = this.writes.then(write, write).then(() => { this.durable = marks; });
    this.writes = pending.catch(() => {});
    return pending;
  }
  // The fence reuses the service's existing archive gates so every admission check
  // (uploads, commands, submits, keys, starts) refuses the thread without a second list.
  applyFence(id) {
    const service = this.service;
    const record = this.records.get(id);
    service.archivingThreads.add(id);
    if (!record.closing) { service.closingThreads.set(id, (service.closingThreads.get(id) || 0) + 1); record.closing = true; }
  }
  fenced(id) { return this.records.has(id); }
  record(id) { return this.records.get(id) || null; }

  // Legacy handlers register synchronously at admission, before any async guard, and stay
  // registered through the final result or refusal. The fence's install and this check are
  // both synchronous, so a handler is either refused or visible to the drain.
  enterLegacy(id) { return this.enter(this.legacy, id, 'archive already confirmed for this thread'); }
  // The same registration for any other admitted work the fence must outwait (aside starts).
  enterAdmission(id) { return this.enter(this.admissions, id, 'thread is archiving'); }
  enter(registry, id, message) {
    if (this.records.has(id)) throw refuse(409, message, { archive_confirmed: true });
    let done; const promise = new Promise(resolve => { done = resolve; });
    const set = registry.get(id) || new Set();
    set.add(promise); registry.set(id, set);
    return () => { set.delete(promise); if (!set.size && registry.get(id) === set) registry.delete(id); done(); };
  }

  receipt(record) {
    return {
      protocol: PROTOCOL, thread_id: record.thread_id, operation_id: record.operation_id, incarnation: record.incarnation,
      revision: record.revision, legacy_drained: record.legacy_drained, stopped: record.stopped, complete: record.complete,
      pending: record.pending, attention: record.attention, stopped_sessions: record.stopped_sessions,
      kept_files: record.kept_files, worktrees: record.worktrees,
      ...(record.copies ? { copies: record.copies } : {}),
    };
  }
  validate(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw refuse(400, 'invalid request');
    const { thread_id: id, operation_id: operation, incarnation, step } = input;
    if (typeof id !== 'string' || !THREAD.test(id) || id.includes('..')) throw refuse(400, 'invalid thread_id');
    if (typeof operation !== 'string' || !OPERATION.test(operation)) throw refuse(400, 'invalid operation_id');
    if (typeof incarnation !== 'string' || !OPERATION.test(incarnation)) throw refuse(400, 'invalid incarnation');
    if (!['stop', 'preserve'].includes(step)) throw refuse(400, 'invalid step');
    const list = (value, ok, label) => {
      if (value === undefined) return [];
      if (!Array.isArray(value) || value.some(entry => !ok(entry))) throw refuse(400, `invalid ${label}`);
      return value;
    };
    const keep = [...new Set(list(input.keep, name => KEPT_NAME.test(name), 'keep'))];
    const asides = [...new Set(list(input.aside_turn_ids, entry => typeof entry === 'string' && entry.length > 0 && entry.length <= 128, 'aside_turn_ids'))];
    const attempts = list(input.cancel_attempts, entry => entry && typeof entry.name === 'string' && typeof entry.restart_attempt === 'string'
      && entry.name.startsWith(`wc-${id}-`) && /^[A-Za-z0-9._-]{1,128}$/.test(entry.restart_attempt), 'cancel_attempts');
    const sudo = list(input.sudo_requests, entry => entry && typeof entry.request_id === 'string' && SUDO_ID.test(entry.request_id)
      && (entry.card_id === undefined || typeof entry.card_id === 'string') && (entry.session === undefined || typeof entry.session === 'string'), 'sudo_requests');
    const settledSudo = [...new Set(list(input.settled_sudo_requests, entry => typeof entry === 'string' && SUDO_ID.test(entry), 'settled_sudo_requests'))];
    return { id, operation, incarnation, step, keep, asides, attempts, sudo, settledSudo };
  }

  // What a stop has to account for. The preserve step may add custody (kept files) but never
  // protective scope: anything here that a stop has not seen means the stop evidence is stale.
  scopeOf(record) {
    const key = list => JSON.stringify([...list].sort());
    return JSON.stringify([key(record.cancel_attempts.map(entry => `${entry.name}\0${entry.restart_attempt}`)), key(record.aside_turn_ids), key(record.sudo_requests.map(entry => entry.request_id))]);
  }

  // Admission: install the fence, record the request, and answer with the cumulative receipt.
  // The thread is fenced (and the fence is on disk) before this returns, so a legacy
  // call, a start, an upload or a submit admitted afterwards is refused. A preserve request
  // never creates the operation, and it releases only a fence whose stop evidence is durable.
  async request(input) {
    const req = this.validate(input);
    const { id } = req;
    const tomb = (this.retired.get(id) || []).some(entry => entry.operation_id === req.operation || entry.incarnation === req.incarnation);
    if (tomb) throw refuse(409, 'this archive confirmation was retired by a reopen');
    let record = this.records.get(id);
    let created = false;
    if (record && (record.operation_id !== req.operation || record.incarnation !== req.incarnation)) throw refuse(409, 'another archive operation owns this thread');
    if (!record) {
      if (req.step === 'preserve') throw refuse(409, 'no archive fence exists for this thread; send the stop step first', { code: 'archive_not_fenced' });
      created = true;
      record = {
        thread_id: id, operation_id: req.operation, incarnation: req.incarnation, revision: 0, fenced_at: new Date().toISOString(),
        legacy_drained: false, stopped: false, complete: false, released: false, pending: [item('fence_installed', 'Stopping sessions')], attention: [],
        stopped_sessions: [], kept_files: [], worktrees: [], keep: [], aside_turn_ids: [], cancel_attempts: [], sudo_requests: [], settled_sudo: [], stop_scope: null, holds: [],
        manifest: { uploads: {}, worktrees: {}, transcripts: {}, sudo: {}, asides: {}, commands: {}, legacy: [] },
      };
      this.records.set(id, record);
      this.applyFence(id);
    }
    // A finished operation answers with its terminal receipt, whatever a replay adds.
    if (record.complete && !created) { await this.persist(); return this.receipt(record); }
    const before = JSON.stringify([record.keep, record.aside_turn_ids, record.cancel_attempts, record.sudo_requests, record.settled_sudo || [], record.released]);
    const scope = this.scopeOf(record);
    record.keep = [...new Set([...record.keep, ...req.keep])];
    record.aside_turn_ids = [...new Set([...record.aside_turn_ids, ...req.asides])];
    for (const attempt of req.attempts) if (!record.cancel_attempts.some(old => old.name === attempt.name && old.restart_attempt === attempt.restart_attempt)) record.cancel_attempts.push(attempt);
    for (const entry of req.sudo) if (!record.sudo_requests.some(old => old.request_id === entry.request_id)) record.sudo_requests.push(entry);
    record.settled_sudo = [...new Set([...(record.settled_sudo || []), ...req.settledSudo])];
    const widened = this.scopeOf(record) !== scope;
    // New protective scope means the stop has not seen everything yet: its evidence is stale.
    if (widened) Object.assign(record, { stopped: false, stop_scope: null });
    let refused = null;
    if (req.step === 'preserve' && !record.released) {
      if (widened) refused = 'the stop step has not seen this request\'s helper, aside or restart scope; send the stop step and wait for it';
      else {
        // The stop and the legacy drain must already be on disk for this exact scope.
        await this.persist();
        const durable = this.durable.get(id);
        if (!durable?.stopped || !durable.legacy_drained || durable.scope !== this.scopeOf(record)) refused = 'the stop step has not durably confirmed stopped sessions and a drained legacy archive';
        else record.released = true;
      }
    }
    if (created || widened || before !== JSON.stringify([record.keep, record.aside_turn_ids, record.cancel_attempts, record.sudo_requests, record.settled_sudo || [], record.released])) record.revision += 1;
    await this.persist();
    for (const upload of this.service.uploadRequests.get(id) || []) upload.destroy();
    if (refused) { this.advance(id).catch(error => this.service.log(error)); throw refuse(409, refused, { stale: true }); }
    return this.advance(id);
  }

  advance(id) {
    if (this.running.has(id)) { this.again.add(id); return this.running.get(id); }
    const promise = (async () => {
      const record = this.records.get(id);
      do {
        this.again.delete(id);
        try { await this.pass(record); }
        catch (error) { this.service.log(error); this.setState(record, { pending: [...record.pending.filter(entry => entry.code !== 'machine_error'), item('machine_error', 'The machine could not finish a cleanup step; it will retry')] }); }
      } while (this.again.has(id));
      await this.persist();
      return this.receipt(record);
    })().finally(() => { if (this.running.get(id) === promise) this.running.delete(id); });
    this.running.set(id, promise);
    return promise;
  }
  setState(record, next) {
    const prior = JSON.stringify([record.legacy_drained, record.stopped, record.complete, record.pending, record.attention, record.stopped_sessions, record.kept_files, record.worktrees]);
    Object.assign(record, next);
    if (JSON.stringify([record.legacy_drained, record.stopped, record.complete, record.pending, record.attention, record.stopped_sessions, record.kept_files, record.worktrees]) !== prior) record.revision += 1;
  }
  async tick() {
    for (const [id, record] of this.records) {
      if (record.complete || this.running.has(id)) continue;
      // A released receipt with only attention items waits for an explicit retry.
      // load() invalidates stop evidence, so restart still runs a fresh pass.
      if (record.released && record.stopped && record.legacy_drained
          && !record.pending.length && record.attention.length && !record.holds?.length
          && this.durable.get(id)?.revision === record.revision) continue;
      this.advance(id).catch(error => this.service.log(error));
    }
  }

  async pass(record) {
    const service = this.service;
    const id = record.thread_id;
    const pending = []; const attention = [];
    const scope = this.scopeOf(record);
    // 1. Earlier legacy handlers, admitted work (aside starts) and the git children they wait on
    //    must finish first.
    const waiting = [...(this.legacy.get(id) || []), ...(this.admissions.get(id) || [])];
    if (waiting.length) await Promise.race([Promise.allSettled(waiting), sleep(this.drainWaitMs)]);
    if (this.legacy.get(id)?.size || this.admissions.get(id)?.size) {
      const legacy = Boolean(this.legacy.get(id)?.size);
      this.setState(record, { legacy_drained: false, stopped: false, complete: false, pending: [legacy ? item('legacy_archive_running', 'An earlier archive request is still running on the machine') : item('admission_in_flight', 'A request admitted before the fence is still running')], attention: [] });
      return;
    }
    // 2. A cleanup admitted by a previous run of the machine may have left a Git child behind.
    //    It counts as drained only when the process table shows no writer under its paths.
    const drained = await this.settleOrphans(record, pending, attention);
    // 3. Stop and observe. Nothing here removes custody, so it proceeds even while a survivor
    //    is unresolved; only the release below waits for it.
    const holds = [];
    if (service.nativeOwners && !await service.nativeOwners.stopThread(id)) {
      pending.push(item('native_stop_pending', 'Waiting for native session exit evidence'));
    }
    await this.stopStep(record, pending, attention, holds);
    const stopped = pending.filter(entry => entry.code !== 'legacy_writer_active').length === 0;
    record.holds = holds;
    if (stopped) record.stop_scope = scope;
    if (!drained || !stopped || !record.released || holds.length) {
      this.setState(record, { legacy_drained: drained, stopped, complete: false, pending, attention });
      return;
    }
    // 4. Preserve and remove, serialized with every handoff action on the thread.
    await service.withThreadLock(id, () => this.preserveStep(record, pending, attention));
    const complete = pending.length === 0 && attention.length === 0;
    this.setState(record, { legacy_drained: true, stopped, complete, pending, attention });
  }

  // Previous-run cleanups: positive evidence only. Survivors are pending (they will end), an
  // unreadable process table is attention (custody stays), and a cleared entry seeds the custody
  // manifest with the heads it was admitted at so a commit it made before dying is recorded.
  async settleOrphans(record, pending, attention) {
    const id = record.thread_id;
    const ledger = this.service.writers;
    const outcome = await ledger.settle(id, 'archive', this.scopePaths(record));
    for (const writer of outcome.survivors) pending.push(item('legacy_writer_active', `A ${writer.comm || 'process'} from an earlier archive request may still be writing`, `pid ${writer.pid}`));
    if (outcome.unknown) attention.push(item('legacy_drain_unverified', 'The machine could not check whether an earlier archive request still has a writer, so custody is kept'));
    for (const entry of outcome.cleared) {
      record.manifest.legacy.push({ id: entry.id, admitted_at: entry.admitted_at, cleared_at: new Date().toISOString() });
      for (const [worktree, head] of Object.entries(entry.heads || {})) record.manifest.worktrees[worktree] ??= { state: 'planned', head_before: head };
    }
    if (outcome.cleared.length) await this.persist();
    return outcome.clear;
  }
  scopePaths(record) {
    const paths = Object.keys(record.manifest.worktrees);
    for (const session of this.threadSessions(record.thread_id)) paths.push(...(session.repos ? Object.values(session.repos).map(member => member.worktree) : [session.worktree]).filter(Boolean));
    paths.push(path.join(this.service.stateDir, 'uploads', record.thread_id));
    return paths;
  }

  // Everything admitted that could still write, looked at synchronously so it can be asked
  // again after any await and just before each destructive step.
  blockers(record) {
    const service = this.service;
    const id = record.thread_id;
    const prefix = `wc-${id}-`;
    const out = [];
    if (service.comparison?.pendingRecovery(id)) out.push(item('verifier_recovery_custody', 'Verifier recovery evidence is still being preserved'));
    if (this.legacy.get(id)?.size) out.push(item('legacy_archive_running', 'An earlier archive request is still running on the machine'));
    if (this.admissions.get(id)?.size) out.push(item('admission_in_flight', 'A request admitted before the fence is still running'));
    if (service.uploadRequests.get(id)?.size) out.push(item('upload_in_flight', 'An upload admitted before the fence is still finishing'));
    for (const session of this.threadSessions(id)) if (service.toolRuns.get(session.name)?.size) out.push(item('tool_running', 'A keyed tool run is still finishing', session.name));
    const live = service.liveTmux();
    if (!live) out.push(item('tmux_unknown', 'The machine could not list its sessions'));
    else for (const name of live) if (name.startsWith(prefix)) out.push(item('session_stop', 'A session pane is still present', name));
    for (const name of service.startingNames.keys()) if (name.startsWith(prefix)) out.push(item('start_in_progress', 'A session start is still unwinding', name));
    for (const [commandId, entry] of Object.entries(service.commands.entries)) if (entry.thread_id === id && entry.state === 'running') out.push(item('command_running', 'A command is still finishing', commandId));
    for (const turnId of service.asideTurns.forThread(id)) out.push(item('aside_running', 'An aside turn is still running', turnId));
    for (const name of service.win.archiveCheck(id).pending) out.push(item('windows_sync', 'A Windows copy is still syncing', name));
    return out;
  }

  threadSessions(id) { return Object.values(this.service.sessions).filter(session => !session.name.startsWith('wc-login-') && session.thread_id === id); }

  async stopStep(record, pending, attention, holds) {
    const service = this.service;
    const id = record.thread_id;
    // Restart attempts retire before anything launches or is removed.
    for (const attempt of record.cancel_attempts) {
      let state;
      try { state = (await service.restartSession(attempt.name, { action: 'retire', thread_id: id, restart_attempt: attempt.restart_attempt })).state; }
      catch (error) { state = `error: ${error.message}`; }
      if (state !== 'retired') pending.push(item('restart_attempt', 'A replacement start has not been retired yet', attempt.name));
    }
    // Commands: serialize behind admitted starts, then cancel and await the ledger.
    await this.cancelCommands(record, pending);
    // Planning drafts are disposable; reuse the legacy retirement.
    const planning = require('./planning');
    const drafts = new Map((await planning.listRecords(service.stateDir)).filter(entry => entry.thread_id === id).map(entry => [entry.name, entry.attempt_id]));
    for (const meta of [...(service.startingMeta?.values() || []), ...Object.values(service.sessions)]) if (planning.isPlanning(meta) && meta.thread_id === id) drafts.set(meta.name, meta.attempt_id);
    for (const [name, attemptId] of drafts) {
      let result;
      try { result = await service.cancelPlanning(name, id, attemptId); } catch (error) { result = { pending: true, error: error.message }; }
      if (result.pending) pending.push(item('planning_draft', 'A planning draft has not stopped yet', name));
    }
    await service.screens.stopArchivedThread(id);
    // Asides: the hub's named turns and every turn this machine admitted for the thread. Only
    // positive evidence settles one: a recorded stop whose process is gone, or an id that can
    // never have been started. Any other answer, an old 409 or an unfamiliar error proves nothing.
    for (const turnId of new Set([...record.aside_turn_ids, ...service.asideTurns.forThread(id)])) {
      const verdict = await this.stopAside(turnId);
      if (verdict.pending) pending.push(item('aside_stop', verdict.pending, turnId));
      else record.manifest.asides[turnId] = verdict.settled;
    }
    await this.cancelSudo(record, pending, attention, holds);
    await this.stopSessions(record, pending, attention);
    // Windows copies: held syncs are pending; a failed reconciliation is attention.
    const bridge = service.win.archiveCheck(id);
    for (const name of bridge.pending) pending.push(item('windows_sync', 'A Windows copy is still syncing', name));
    return pending.length === 0;
  }

  async cancelCommands(record, pending) {
    const commands = this.service.commands;
    const id = record.thread_id;
    await commands.change(() => {}).catch(() => {});
    for (const [commandId, entry] of Object.entries(commands.entries)) {
      if (entry.thread_id !== id) continue;
      if (entry.state === 'running') {
        try { await commands.cancel({ id: commandId, thread_id: id }); } catch (error) { if (error.status !== 409) throw error; }
        pending.push(item('command_running', 'A command is still finishing', commandId));
        record.manifest.commands[commandId] = 'cancelling';
      } else record.manifest.commands[commandId] = entry.state;
    }
  }

  async stopAside(turnId) {
    const asides = this.service.asideTurns;
    try { await asides.stop(turnId); }
    catch (error) {
      // The machine validates a turn id before it ever starts one, so only the exact refusal of
      // a malformed id proves nothing was started under it.
      if (error.status === 400 && error.message === 'invalid turn_id' && !ASIDE_ID.test(turnId)) return { settled: 'never_started' };
      return { pending: `An aside turn did not confirm its stop (${error.status || 'error'})` };
    }
    const turn = Object.hasOwn(asides.turns, turnId) ? asides.turns[turnId] : null;
    if (!turn || turn.state === 'running') return { pending: 'An aside turn is not recorded as stopped' };
    if (asides.proc.marked(turnId).some(pid => asides.proc.exists(pid))) return { pending: 'An aside turn still has a running process' };
    return { settled: 'stopped' };
  }

  // Sudo ownership. A ledger entry carries its thread from registration. An older entry is
  // cancelled only when the hub's index or this machine's own unsent card spool names it for this
  // thread; any other is never guessed at. Work that known requests may still depend on stays in
  // custody (a hold) until the helper confirms, and shows as attention.
  async spoolSudoLinks(id) {
    const dir = path.join(this.service.stateDir, 'spool', 'cards');
    const links = new Map();
    for (const name of await fsp.readdir(dir).catch(() => [])) {
      if (!name.endsWith('.json')) continue;
      let payload;
      try { payload = JSON.parse(await fsp.readFile(path.join(dir, name), 'utf8')); } catch { continue; }
      if (payload?.kind === 'sudo' && SUDO_ID.test(payload.request_id || '') && payload.thread_id) links.set(payload.request_id, { thread_id: payload.thread_id, session: payload.session, card_id: payload.delivery_id });
    }
    return links;
  }
  async cancelSudo(record, pending, attention, holds) {
    const service = this.service;
    const id = record.thread_id;
    const sudo = service.sudo;
    await sudo.lock;
    const hub = new Map(record.sudo_requests.map(entry => [entry.request_id, entry]));
    const spooled = await this.spoolSudoLinks(id);
    const known = new Set([...hub.keys(), ...[...spooled].filter(([, link]) => link.thread_id === id).map(([requestId]) => requestId)]);
    const ids = new Set([...Object.entries(sudo.entries).filter(([, entry]) => entry.thread_id === id).map(([requestId]) => requestId), ...known]);
    const settled = new Set(record.settled_sudo || []);
    const hold = (code, message, requestId, list = attention) => { list.push(item(code, message, requestId)); holds.push(requestId); };
    for (const requestId of ids) {
      const entry = sudo.entries[requestId];
      const named = hub.get(requestId);
      const link = spooled.get(requestId);
      if (link && link.thread_id !== id) { hold('sudo_request_occupied', 'A helper request is linked to another thread by its saved card, so it was left alone', requestId); continue; }
      if (!entry) {
        if (settled.has(requestId)) { record.manifest.sudo[requestId] = 'settled'; continue; }
        record.manifest.sudo[requestId] = 'unknown';
        hold('sudo_request_unknown', 'A helper request could not be matched to this machine, so cleanup stays in custody', requestId);
        continue;
      }
      if (entry.thread_id && entry.thread_id !== id) { hold('sudo_request_occupied', 'A helper request belongs to another thread, so it was left alone', requestId); continue; }
      if (!entry.thread_id) {
        const owner = Boolean(link) || (named?.session ? named.session.startsWith(`wc-${id}-`) : Boolean(named));
        if (!owner) { attention.push(item('sudo_request_unknown', 'A helper request could not be attributed to this thread, so it was left alone', requestId)); continue; }
        await sudo.change(entries => { if (entries[requestId] && !entries[requestId].thread_id) entries[requestId].thread_id = id; });
      }
      let result;
      try { result = await sudo.cancel(requestId); }
      catch (error) {
        if (error.status === 404 || error.status === 409) hold('sudo_request_unknown', `The helper refused to cancel this request (${error.status}), so cleanup stays in custody`, requestId);
        else pending.push(item('sudo_helper_unreachable', 'The sudo helper could not be reached to cancel a request', requestId));
        continue;
      }
      record.manifest.sudo[requestId] = result.state;
      if (!['ran', 'declined', 'expired', 'failed'].includes(result.state)) pending.push(item('sudo_running', 'A helper request is still running', requestId));
      else if (entry.rejected) await sudo.change(entries => { delete entries[requestId]; });
    }
  }

  async stopSessions(record, pending, attention) {
    const service = this.service;
    const id = record.thread_id;
    const sessions = this.threadSessions(id);
    const stopped = new Set(record.stopped_sessions);
    // Fatal stops first so a retry sees the same order as legacy Archive.
    const order = [...sessions.filter(session => session.end_reason), ...sessions.filter(session => !session.end_reason)];
    const planning = require('./planning');
    for (const session of order) {
      if (session.archived_pending && session.status === 'stopped') { stopped.add(session.name); continue; }
      if (stopped.has(session.name) && session.status === 'stopped' && !session.end_reason && !planning.isPlanning(session)) continue;
      let result;
      try { result = await service.stop(session.name); } catch (error) { result = { pending: true, error: error.message }; }
      if (result?.pending) pending.push(item('session_stop', 'A session has not confirmed its stop', session.name));
      else stopped.add(session.name);
    }
    // Starts in flight and panes nobody recorded: retire and look at tmux itself.
    const prefix = `wc-${id}-`;
    for (const name of [...service.startingNames.keys()].filter(name => name.startsWith(prefix))) {
      service.cancelledStarts.add(name);
      try { service.tmux(['kill-session', '-t', `=${name}`]); } catch { /* the check below decides */ }
      pending.push(item('start_in_progress', 'A session start is still unwinding', name));
    }
    const live = service.liveTmux();
    if (!live) pending.push(item('tmux_unknown', 'The machine could not list its sessions'));
    else for (const name of [...live].filter(name => name.startsWith(prefix))) {
      if (!service.startingNames.has(name)) service.tmux(['kill-session', '-t', `=${name}`]);
      if ((service.liveTmux() || new Set([name])).has(name)) {
        // The pane itself is the evidence: a stop call that returned does not prove it is gone.
        stopped.delete(name);
        if (!pending.some(entry => entry.code === 'session_stop' && entry.location === name)) pending.push(item('session_stop', 'A session pane is still present', name));
      }
    }
    for (const session of sessions) {
      const current = service.sessions[session.name];
      if (current && require('./lead-input').hasUnsettledLeadInput(current)) attention.push(item('input_unsettled', 'Input or a turn completion was left unconfirmed; its record is kept for late evidence', session.name));
    }
    record.stopped_sessions = [...stopped];
  }

  // Preserve: transcripts, kept files, worktrees, then forgetting what is settled.
  async preserveStep(record, pending, attention) {
    const service = this.service;
    const id = record.thread_id;
    const sessions = this.threadSessions(id);
    const manifest = record.manifest;
    // Late readiness: anything admitted that could still write holds the whole step, and the
    // same question is asked again before each checkout and before the uploads are touched.
    const early = this.blockers(record);
    if (early.length) { pending.push(...early); return; }
    // Manifest first, so a kill during removal leaves the plan on disk.
    const worktreePlan = this.worktreeCandidates(sessions);
    for (const entry of worktreePlan) manifest.worktrees[entry.worktree] ??= { state: 'planned', session: entry.session.name };
    const uploads = path.join(service.stateDir, 'uploads', id);
    for (const name of record.keep) manifest.uploads[name] ??= { state: 'planned' };
    await this.persist();

    // Final transcript copy for every session before any of them is forgotten.
    const unverified = new Set();
    for (const session of sessions) {
      const proof = await this.finalTranscript(session);
      manifest.transcripts[session.name] = proof;
      if (proof.state !== 'verified' && proof.state !== 'none') {
        unverified.add(session.name);
        pending.push(item('transcript_copy', proof.reason || 'The final transcript copy is not verified yet', session.name));
      }
    }

    const outcome = await service.teardownWorktrees(sessions, {
      candidates: worktreePlan,
      before: async (worktree, detail) => {
        const prior = manifest.worktrees[worktree];
        // The first recorded head is the pre-mutation truth; a retry never overwrites it.
        manifest.worktrees[worktree] = { ...prior, head_before: prior?.head_before ?? detail.head_before, state: 'working' };
        await this.persist();
        return prior;
      },
      after: async (worktree, detail) => { manifest.worktrees[worktree] = { ...manifest.worktrees[worktree], ...detail }; await this.persist(); },
      protect: async worktree => {
        const late = this.blockers(record);
        if (late.length) return { code: 'preserve_not_ready', reason: late[0].message, pending: late };
        return this.protectWorktree(record, worktree, sessions);
      },
      inspectFirst: async (worktree) => this.inspectInterrupted(manifest.worktrees[worktree], worktree),
    });
    // Its own field, since an attention or pending item would keep the Archive from completing.
    const copies = require('./base-switch').archiveCopies(service, id);
    if (copies.length) record.copies = copies;
    // The manifest is the cumulative truth: a commit made before an interrupted removal stays recorded.
    record.worktrees = Object.entries(manifest.worktrees).filter(([, detail]) => ['removed', 'kept'].includes(detail.state)).map(([worktree, detail]) => ({
      worktree, removed: detail.state === 'removed', ...(detail.commit ? { commit: detail.commit } : {}), ...(detail.reason ? { reason: detail.reason } : {}),
    }));
    for (const entry of outcome.kept) {
      if (entry.code === 'preserve_not_ready') { if (!pending.some(old => old.code === 'preserve_not_ready')) pending.push(item('preserve_not_ready', entry.reason, entry.worktree)); }
      else attention.push(item(entry.code || 'worktree_kept', entry.reason, entry.worktree));
    }
    await service.win.archiveFinish(id, outcome.kept).catch(error => service.log(error));
    for (const failed of service.win.archiveFailed(id)) attention.push(item(failed.retire ? (failed.engine === 'godot' ? 'godot_open' : 'unity_open') : 'windows_reconcile_failed', failed.reason || 'A Windows copy could not be reconciled; both the copy and the checkout are kept', failed.copy));

    // Forget only what is settled: verified transcript, no kept checkout, no unconfirmed input.
    const keptWorktrees = new Set(outcome.kept.map(entry => path.resolve(entry.worktree)));
    for (const session of sessions) {
      const worktrees = session.repos ? Object.values(session.repos).map(member => member.worktree) : session.worktree ? [session.worktree] : [];
      const holds = worktrees.some(worktree => keptWorktrees.has(path.resolve(worktree)));
      service.abortToolRuns(session.name);
      if (holds) {
        if (session.repos) session.repos = Object.fromEntries(Object.entries(session.repos).filter(([, member]) => keptWorktrees.has(path.resolve(member.worktree))));
        session.archived_pending = true; session.status = 'stopped'; session.running = false;
      } else if (unverified.has(session.name) || require('./lead-input').hasUnsettledLeadInput(session)) {
        session.archived_pending = true; session.status = 'stopped'; session.running = false;
      } else delete service.sessions[session.name];
    }
    await this.persist();
    await service.persistSessions();

    // Uploads: keep requested files first, remove the directory only when custody allows.
    if (outcome.kept.some(entry => entry.reason === 'rebase in progress')) return;
    const late = this.blockers(record);
    if (late.length) { for (const entry of late) if (!pending.some(old => old.code === entry.code && old.location === entry.location)) pending.push(entry); return; }
    await this.preserveUploads(record, uploads, pending, attention);
  }

  worktreeCandidates(sessions) {
    const planning = require('./planning');
    return sessions.filter(session => !planning.isPlanning(session)).flatMap(session => session.repos
      ? Object.values(session.repos).map(member => ({ session, worktree: member.worktree, detached: session.role === 'verifier' }))
      // Unlike legacy Archive, a verifier's own checkout is custody here: the stop no longer force-removes it.
      : session.created_worktree ? [{ session, worktree: session.worktree, detached: session.role === 'verifier' }] : []);
  }
  async protectWorktree(record, worktree, sessions) {
    const service = this.service;
    const resolved = path.resolve(worktree);
    const failed = service.win.archiveFailed(record.thread_id).find(entry => path.resolve(entry.worktree) === resolved);
    if (failed && !failed.retire) return { code: 'windows_reconcile_failed', reason: 'Windows reconciliation failed; checkout kept with its Windows copy' };
    const lock = ['index.lock', 'HEAD.lock'].map(name => service.gitPath(worktree, name)).find(file => file && fs.existsSync(file));
    if (lock) return { code: 'git_writer_active', reason: `a Git writer left ${path.basename(lock)} in the checkout` };
    const owner = sessions.find(session => (session.repos ? Object.values(session.repos).some(member => path.resolve(member.worktree) === resolved) : session.worktree && path.resolve(session.worktree) === resolved));
    if (owner?.role === 'verifier' && owner.comparison_build?.mode === 'comparison') {
      // Record the evidence disposition before any safe removal; a held capture keeps the checkout.
      if (!owner.comparison_source_exit_ms) { owner.comparison_source_exit_ms = Date.parse(owner.stopped_at) || Date.now(); await service.persistSessions(); }
      const held = await service.comparisonSourceHeld(owner);
      record.manifest.worktrees[worktree] = { ...record.manifest.worktrees[worktree], comparison: held ? 'held' : 'released' };
      if (held) return { code: 'comparison_held', reason: 'comparison evidence for this verifier checkout is still held' };
    }
    return null;
  }
  // A kill between "commit" and "remove" left evidence: a recorded head that moved, or a
  // path that is already gone. Inspect that before repeating a mutation.
  async inspectInterrupted(detail, worktree) {
    if (!detail || detail.state !== 'working') return null;
    try { await fsp.lstat(worktree); } catch (error) { if (error.code === 'ENOENT') return { removed: true, commit: detail.commit }; }
    return null;
  }

  async preserveUploads(record, uploads, pending, attention) {
    const service = this.service;
    const id = record.thread_id;
    const keptDir = path.join(service.stateDir, 'kept', id);
    const manifest = record.manifest.uploads;
    const kept = new Set(record.kept_files);
    let failed = false;
    for (const name of record.keep) {
      const source = path.join(uploads, name); const target = path.join(keptDir, name);
      try {
        let sourceStat = null; let targetStat = null;
        try { sourceStat = await fsp.lstat(source); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        try { targetStat = await fsp.lstat(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (sourceStat && !sourceStat.isFile()) { manifest[name] = { state: 'skipped' }; continue; }
        if (targetStat && !targetStat.isFile()) { attention.push(item('kept_file_conflict', 'A kept path is not a regular file; the upload was left in place', target)); failed = true; continue; }
        if (!sourceStat && !targetStat) { manifest[name] = { state: 'absent' }; continue; }
        if (sourceStat && targetStat) {
          if (await hash(source) === await hash(target)) { await fsp.unlink(source); manifest[name] = { state: 'kept' }; kept.add(name); continue; }
          attention.push(item('kept_file_conflict', 'A kept file with this name already holds different bytes; the upload was left in place', target)); failed = true; continue;
        }
        if (targetStat) { manifest[name] = { state: 'kept' }; kept.add(name); continue; }
        await fsp.mkdir(keptDir, { recursive: true, mode: 0o700 });
        const part = path.join(keptDir, `.${name}.part`);
        await fsp.copyFile(source, part);
        const digest = await hash(source);
        if (await hash(part) !== digest) { await fsp.rm(part, { force: true }); throw new Error('kept copy did not verify'); }
        await fsp.rename(part, target);
        await fsp.unlink(source);
        manifest[name] = { state: 'kept', sha256: digest }; kept.add(name);
      } catch (error) {
        manifest[name] = { state: 'failed', reason: error.message };
        pending.push(item('upload_preserve', `Could not preserve an upload (${error.message}); it stays in place`, name)); failed = true;
      }
    }
    record.kept_files = [...kept];
    await this.persist();
    if (failed) return;
    try {
      if (service.comparison?.pendingRecovery(id)) { pending.push(item('verifier_recovery_custody', 'Verifier recovery evidence is still being preserved')); return; }
      await fsp.rm(uploads, { recursive: true, force: true });
      service.archivedThreads.add(id);
      await service.persistArchiveMarkers();
      if (service.comparison?.pendingRecovery(id)) { pending.push(item('verifier_recovery_custody', 'Verifier recovery evidence is still being preserved')); return; }
      await service.screens.removeThreadDir(id);
    } catch (error) { pending.push(item('uploads_removal', `Uploads could not be removed (${error.message}); the machine will retry`)); }
  }

  // A final copy of each session's provider transcript. A fatally ended session's copy was
  // skipped by the live copier, so the final copy runs here, and the kept file must hold
  // every complete source record before the session record is dropped.
  async finalTranscript(session) {
    const service = this.service;
    const adapter = service.adapterFor(session.cli);
    try {
      let source = session.source_transcript;
      if (!source && !session.transcript_path) {
        if (adapter?.findArchiveTranscript) source = await adapter.findArchiveTranscript(session, session.account_dir);
        else if (adapter?.bindTranscript) await service.bindTranscript(session);
        else source = await adapter?.findTranscript?.(session, session.account_dir);
        source ||= session.source_transcript;
        if (!source) return { state: 'none', evidence: 'provider reported no transcript' };
      }
      if (!source) return { state: 'retained', reason: 'the transcript source is unknown', source: null, copy: session.transcript_path || null };
      await service.copyTranscript(session, source, null, { final: true });
      const stat = await fsp.stat(source).catch(() => null);
      if (!stat) return { state: 'retained', reason: 'the provider transcript could not be read', source, copy: session.transcript_path || null, offset: session.transcript_source?.offset ?? null };
      const handle = await fsp.open(source, 'r');
      let boundary;
      try {
        const buffer = Buffer.alloc(stat.size); await handle.read(buffer, 0, stat.size, 0);
        boundary = buffer.lastIndexOf(10) + 1;
      } finally { await handle.close(); }
      const copied = session.transcript_source;
      if (!copied || copied.path !== source || copied.ino !== stat.ino || copied.offset < boundary) {
        return { state: 'retained', reason: 'the final transcript record is not in the kept copy yet', source, copy: session.transcript_path || null, offset: copied?.offset ?? 0, source_size: boundary };
      }
      if (boundary > 0 && !(await fsp.stat(session.transcript_path || '').catch(() => null))) return { state: 'retained', reason: 'the kept transcript is missing', source, copy: session.transcript_path || null, offset: copied.offset };
      return { state: 'verified', source, copy: session.transcript_path || null, offset: copied.offset };
    } catch (error) {
      return { state: 'retained', reason: `the transcript copy failed (${error.code || error.message})`, source: session.source_transcript || null, copy: session.transcript_path || null, offset: session.transcript_source?.offset ?? null };
    }
  }

  // Reopen. A reopened thread starts new Git, session and upload work, so every custody the
  // archive still holds that such work could touch must be settled first. Retained data that no
  // new work can reach (kept files, transcripts, the custody manifest) stays where it is.
  // Everything here is synchronous so the check and the retirement see the same state.
  reopenConflicts(record) {
    const service = this.service;
    const id = record.thread_id;
    const out = [];
    const add = (code, message, location) => out.push(item(code, message, location));
    if (this.running.has(id)) add('cleanup_running', 'archive cleanup is still running');
    if (!record.stopped) add('not_stopped', 'the archived thread has not finished stopping');
    for (const entry of this.blockers(record)) out.push(entry);
    if (service.writers.orphansOf(id).length || service.writers.activeCount(id, 'push')) add('writer_unsettled', 'an earlier archive or handoff push has not been proven finished');
    for (const requestId of record.holds || []) add('custody_hold', 'a helper request or aside the archive must still account for is unconfirmed', requestId);
    for (const session of this.threadSessions(id)) add('session_retained', 'a retained session record still holds this thread\'s checkout, transcript or input', session.name);
    for (const [worktree, detail] of Object.entries(record.manifest.worktrees)) if (detail.state !== 'removed' && fs.existsSync(worktree)) add('worktree_retained', 'a retained checkout is still in custody', worktree);
    const uploads = path.join(service.stateDir, 'uploads', id);
    if (fs.existsSync(uploads)) add('uploads_retained', 'the thread\'s upload folder is still in custody', uploads);
    for (const failed of service.win.archiveFailed(id)) add('windows_reconcile_failed', 'a Windows copy has not been reconciled with its checkout', failed.worktree || failed.copy);
    return out;
  }
  // The exact fence, the exact next incarnation, and nothing left that the reopened thread could collide with.
  assertReopen(id, { operation_id: operation, incarnation, next_incarnation: next }) {
    const record = this.records.get(id);
    if (!record) {
      if ((this.retired.get(id) || []).some(entry => entry.operation_id === operation && entry.incarnation === incarnation && entry.next_incarnation === next)) return { replay: true };
      throw refuse(409, 'no archive fence matches this reopen');
    }
    if (record.operation_id !== operation || record.incarnation !== incarnation) throw refuse(409, 'archive fence identity does not match');
    if (typeof next !== 'string' || !OPERATION.test(next) || next === incarnation) throw refuse(422, 'invalid next_incarnation');
    const conflicts = this.reopenConflicts(record);
    if (conflicts.length) throw refuse(409, `archived work is not settled: ${conflicts.map(entry => entry.message).join('; ')}`, { conflicts });
    return { record };
  }
  checkReopen(id, identity) { this.assertReopen(id, identity); return { ok: true }; }
  async retire(id, identity) {
    const { operation_id: operation, incarnation, next_incarnation: next } = identity;
    const state = this.assertReopen(id, identity);
    if (state.replay) return { retired: true, replay: true };
    const { record } = state;
    this.records.delete(id);
    const list = [...(this.retired.get(id) || []), { operation_id: operation, incarnation, next_incarnation: next }].slice(-RETIRED_LIMIT);
    this.retired.set(id, list);
    const service = this.service;
    service.archivingThreads.delete(id);
    service.archivedThreads.delete(id);
    if (record.closing) { const remaining = (service.closingThreads.get(id) || 1) - 1; if (remaining > 0) service.closingThreads.set(id, remaining); else service.closingThreads.delete(id); }
    await this.persist();
    await service.persistArchiveMarkers();
    return { retired: true };
  }
}

module.exports = { ArchiveConfirmed, PROTOCOL };
