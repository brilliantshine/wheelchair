#!/usr/bin/env node
'use strict';

// Read only. A missing socket or failed listing never proves an agent exited.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { NativeOwners } = require('./lib/native/owners');
const { recover } = require('./lib/native/journal');

function terminals() {
  const result = spawnSync('tmux', ['list-sessions', '-F', '#{session_name}'], { encoding: 'utf8', timeout: 3000 });
  return result.status === 0 ? result.stdout.trim().split('\n') : null;
}

// A positive process drain is separate from delivery reconciliation. Never
// infer acceptance from an absent pane or replay anything during inspection.
function legacyWork(sessions) {
  let pending = 0, unknown = 0, awaitingCompletion = 0, candidateSessions = 0, transferred = 0;
  for (const s of Object.values(sessions)) {
    if (s.transport === 'native' || !s.lead_input || s.name?.startsWith('wc-login-')) continue;
    if (Object.keys(s.lead_input.pending_candidates || {}).length) candidateSessions++;
    for (const row of Object.values(s.lead_input.receipts || {})) {
      if (!row) continue;
      if (row.terminal_transferred) { transferred++; continue; }
      if (['pending', 'buffered', 'queued'].includes(row.disposition)) pending++;
      if (row.disposition === 'unknown') unknown++;
      if (row.disposition === 'accepted' && !row.no_completion_due
          && (row.turn_state !== 'ended' || !row.completion_applied)) awaitingCompletion++;
    }
  }
  return { pending, unknown, awaitingCompletion, candidateSessions, transferred };
}

// Report counts only. A queued stop may also have a staged candidate or
// pending receipt. These are separate checks, never a count of lost turns.
function outstanding(stateDir, sessions, stops) {
  const spool = { events: 0, turnEnds: 0, cards: 0, stagedClears: 0, structuredHooks: 0 };
  const files = directory => {
    const dir = path.join(stateDir, directory);
    try { return fs.readdirSync(dir).filter(file => file.endsWith('.json')).map(file => path.join(dir, file)); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  };
  for (const [directory, key] of [['events', 'events'], ['cards', 'cards'],
    ['staged-clears', 'stagedClears'], ['structured-hooks', 'structuredHooks']]) {
    const pending = files(path.join('spool', directory));
    spool[key] = pending.length;
    if (key === 'events') {
      for (const file of pending) {
        const event = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (event.type === 'turn-ended') { spool.turnEnds++; stops?.push(event); }
      }
    }
  }
  const custody = { submissions: 0, follows: 0, retainedSubmissions: 0, retainedFollows: 0 };
  const followDue = row => row.state !== 'no_effect' && row.turn_ended !== true;
  const attemptDue = row => row.state !== 'terminal_transferred';
  for (const s of Object.values(sessions)) {
    if (s.transport === 'native' || s.name?.startsWith('wc-login-')) continue;
    const attempts = s.legacy_submit_attempts || [];
    const finished = row => ['done', 'aborted'].includes(row?.state);
    custody.submissions += attempts.filter(row => attemptDue(row) && !finished(s.accepted_submits?.[row.id])).length;
    // Some releases wrote a protected receipt before adding attempt records.
    const bound = new Set(attempts.map(row => row.id));
    custody.submissions += Object.entries(s.accepted_submits || {}).filter(([id, row]) =>
      !bound.has(id) && !finished(row) && (row?.accepted === false || row?.state === 'running')).length;
    custody.follows += Object.values(s.follow_updates || {}).filter(followDue).length;
  }
  for (const [directory, key, due] of [['legacy-submit-custody', 'retainedSubmissions', attemptDue],
    ['follow-update-custody', 'retainedFollows', followDue]]) {
    for (const file of files(directory)) {
      const records = JSON.parse(fs.readFileSync(file, 'utf8'));
      custody[key] += records.filter(due).length;
    }
  }
  return { spool, custody };
}

// No text, account names, session identifiers, or transcript paths in the
// report. Even a unique match is evidence for review, never a disposition.
function audit(sessions, stops) {
  const counts = { noMatch: 0, ambiguous: 0, complete: 0, shortened: 0, unverified: 0 };
  for (const s of Object.values(sessions)) {
    if (!s.lead_input || s.transport === 'native' || s.name?.startsWith('wc-login-')) continue;
    const receipts = Object.values(s.lead_input.receipts || {}).filter(Boolean);
    const sameLaunch = row => row?.session_instance === s.session_instance
      && row.pane_generation === s.pane_generation && row.account === s.account;
    for (const r of receipts) {
      if (r.terminal_transferred || !['pending', 'buffered', 'queued', 'unknown'].includes(r.disposition)) continue;
      const matches = stops.filter(e => {
        const src = e.source_evidence;
        return s.name && s.session_instance && s.account && Number.isInteger(s.pane_generation)
          && sameLaunch(r) && e.session === s.name && e.session_instance === s.session_instance
          && src?.session === s.name && src.provider === s.cli && sameLaunch(src)
          && typeof r.text === 'string' && r.text.length && e.last_user_input === r.text;
      });
      if (!matches.length) { counts.noMatch++; continue; }
      if (matches.length !== 1 || receipts.some(other => other !== r && sameLaunch(other) && other.text === r.text)) {
        counts.ambiguous++;
        continue;
      }
      const adapter = require('../connectors').machine(s.cli);
      const evidence = adapter?.auditStoppedInput?.(s, r, matches[0]);
      counts[evidence || 'unverified']++;
    }
  }
  return counts;
}

// A machine acknowledgment can mean the hub has durably deferred an
// event. Process exit and an empty spool alone cannot clear that work.
function hubWork(stateDir) {
  const input = require('../viewer/app/lead-input');
  const dir = path.join(stateDir, 'threads');
  const result = { legacyLive: 0, gatedLeads: 0, receiptHolds: 0, pendingPeerMessages: 0, deferred: 0, archivedDeferred: 0 };
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    const thread = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!Array.isArray(thread?.sessions) || !Array.isArray(thread._deferred_completions ?? [])
        || !Array.isArray(thread._peer_outbox ?? []))
      throw Error('Invalid hub thread inventory');
    result.pendingPeerMessages += thread._peer_outbox?.length || 0;
    const deferred = thread._deferred_completions?.length || 0;
    // Archived histories are retained for readers. Hub startup deliberately
    // skips them. Still report any live legacy owner regardless of archive.
    if (thread.archived) result.archivedDeferred += deferred;
    else result.deferred += deferred;
    for (const session of thread.sessions) {
      if (session.transport === 'native' || session.name?.startsWith('wc-login-')) continue;
      if (session.live) result.legacyLive++;
      if (thread.archived || session.role !== 'lead') continue;
      if (session.live && session.init_gate && session.init_gate.state !== 'open') result.gatedLeads++;
      if (input.hasUnresolvedSessionReceipt(thread, session) || input.hasUnsettledCompletionHold(thread, session))
        result.receiptHolds++;
    }
  }
  return result;
}

function registry(stateDir, machines = JSON.parse(fs.readFileSync(path.join(stateDir, 'machines.json'), 'utf8'))) {
  const local = JSON.parse(fs.readFileSync(path.join(stateDir, 'machine.json'), 'utf8'));
  const entries = Object.values(machines);
  const matches = entries.filter(m => local.host && (m.address || m.host) === local.host
    && (m.port || 7374) === (local.port || 7374));
  // Do not trust cached last_seen or infer a remote machine's compatibility.
  return { registered: entries.length, localMatches: matches.length,
    unverified: entries.length - Number(matches.length === 1) };
}

// Older native runners did not journal a confirmed 409 launch refusal.
// On a co-located hub we can prove it from the durable attempt and exact
// request hash. Never infer a disposition from elapsed time or an absent child.
async function refusedStarts(stateDir, owner, sessions) {
  const hashes = new Set();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(owner.thread)) return hashes;
  let thread;
  try { thread = JSON.parse(await fs.promises.readFile(path.join(stateDir, 'threads', owner.thread + '.json'), 'utf8')); }
  catch { return hashes; }
  if (thread.id !== owner.thread || !Array.isArray(thread.sessions)) return hashes;
  for (const child of thread.sessions) {
    if (child?.status !== 'failed' || child.live || child.launch_confirmed || child.unanswered_start
        || child.role !== 'sub-lead' || !child.attempt_id || sessions[child.name]
        || child.started_by !== owner.launch.name || child._launch_binding?.caller_instance !== owner.launch.instance
        || child._launch_failure?.status !== 409 || child._launch_failure.message !== 'lead must create the plan first') continue;
    const brief = child.brief ?? (child.brief_ref && await require('../viewer/app/session-briefs')
      .readBrief(stateDir, thread.id, child.brief_ref).catch(() => null));
    if (typeof brief !== 'string') continue;
    hashes.add(require('./lib/native/journal').digest({ action: 'start', role: child.role, title: child.title,
      brief, tier: 'top', attempt_id: child.attempt_id }));
  }
  return hashes;
}

async function inventory(stateDir, live = terminals(), fleet = false, evidence = false) {
  const sessions = JSON.parse(fs.readFileSync(path.join(stateDir, 'sessions.json'), 'utf8'));
  if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)
      || Object.values(sessions).some(s => !s || typeof s !== 'object' || Array.isArray(s)))
    throw Error('Invalid machine session inventory');
  const agents = (live || []).filter(name => name.startsWith('wc-') && !name.startsWith('wc-login-'));
  const tally = {};
  for (const name of agents) {
    const session = sessions[name];
    const group = session?.cli && session?.role ? session.cli + '/' + session.role : 'unregistered';
    tally[group] = (tally[group] || 0) + 1;
  }
  const owners = new NativeOwners({ stateDir, sessions, log() {} });
  owners.load();
  const retirementFile = path.join(stateDir, 'retired-restarts.json');
  const retirements = fs.existsSync(retirementFile) ? JSON.parse(fs.readFileSync(retirementFile, 'utf8')) : [];
  if (!Array.isArray(retirements)) throw Error('Invalid restart retirement inventory');
  let unrelayedCompletions = 0, retiredContexts = 0;
  let pendingRoles = 0, uncertain = 0, unresolvedTools = 0, unknown = owners.invalid.size, running = 0, stopped = 0, missingContext = 0;
  for (const session of Object.values(sessions)) {
    if (session.transport !== 'native') continue;
    if (!owners.matches(owners.owners.get(session.name), session)) unknown++;
    // A crash before the first submit can leave no receipt in the journal.
    if (session.native_initial_pending || session.comparison_launch === 'starting') pendingRoles++;
  }
  for (const handle of owners.owners.values()) {
    try {
      const state = await owners.inspect(handle.launch);
      const { events, receipts, truncated } = recover(handle.directory, handle.launch);
      if (truncated || !['running', 'stopped'].includes(state.process)) unknown++;
      else if (state.process === 'stopped') stopped++;
      else {
        running++;
        if (!owners.matches(handle, sessions[handle.launch.name])) unknown++;
      }
      uncertain += [...receipts.values()].filter(row => row.outcome === 'uncertain').length;
      // A completion can exist only in the runner journal until the
      // machine persists the event and advances its replay cursor.
      const cursor = path.join(handle.directory, 'cursor');
      const seq = fs.existsSync(cursor) ? Number(fs.readFileSync(cursor, 'utf8')) : 0;
      if (!Number.isSafeInteger(seq) || seq < 0 || seq > events.length) unknown++;
      const tools = new Map(), contexts = new Set();
      for (const event of events) {
        if (event.type === 'settled' && event.seq > seq) unrelayedCompletions++;
        if (event.type === 'tool_reserved') tools.set(event.key, event.hash);
        if (event.type === 'tool_confirmed') tools.delete(event.key);
        if (event.type === 'handoff') contexts.add(event.id);
        if (event.type === 'handoff_confirmed') contexts.delete(event.id);
      }
      if (tools.size) {
        const refused = await refusedStarts(stateDir, handle, sessions);
        for (const [key, hash] of tools) if (refused.has(hash)) tools.delete(key);
      }
      unresolvedTools += tools.size;
      // Recovery deliberately stops an incomplete initialization. Retain
      // the evidence separately only for an exact, durably retired owner.
      // A stopped process, a new lead or a missing socket alone is insufficient.
      const session = sessions[handle.launch.name];
      if (contexts.size && state.process === 'stopped' && !truncated && events.at(-1)?.type === 'stopped'
          && handle.role === 'lead' && handle.restartAttempt && owners.matches(handle, session)
          && session.role === 'lead' && session.retired === true && session.status === 'stopped'
          && session.restart_attempt === handle.restartAttempt
          && retirements.some(r => r.name === session.name && r.thread_id === session.thread_id
            && r.restart_attempt === handle.restartAttempt && Number.isFinite(Date.parse(r.retired_at)))) {
        retiredContexts += contexts.size;
      } else missingContext += contexts.size;
    } catch { unknown++; }
  }
  const legacyReceipts = legacyWork(sessions);
  const stops = evidence ? [] : null;
  const { spool, custody } = outstanding(stateDir, sessions, stops);
  const localDrainBlocked = !live || Boolean(agents.length || unknown || pendingRoles || uncertain || unresolvedTools || missingContext);
  const hub = fleet ? hubWork(stateDir) : undefined;
  const machines = fleet ? registry(stateDir) : undefined;
  const deliveryBlocked = Boolean(unrelayedCompletions || legacyReceipts.pending || legacyReceipts.unknown || legacyReceipts.awaitingCompletion
    || legacyReceipts.candidateSessions || Object.values(spool).some(Boolean) || Object.values(custody).some(Boolean));
  return { localOnly: true, legacy: live ? agents.length : null, legacyByProviderAndRole: tally,
    native: { running, stopped, unknown, pendingRoles, uncertain, unresolvedTools, missingContext, retiredContexts, unrelayedCompletions },
    legacyReceipts, spool, custody, deliveryBlocked, localDrainBlocked,
    ...(evidence ? { stopEvidence: audit(sessions, stops) } : {}),
    ...(fleet ? { machines, hub, inventoryBlocked: localDrainBlocked || deliveryBlocked
      || hub.legacyLive > 0 || hub.gatedLeads > 0 || hub.receiptHolds > 0 || hub.pendingPeerMessages > 0 || hub.deferred > 0
      || machines.localMatches !== 1 || machines.unverified !== 0 } : {}) };
}

// Use a separate process for synchronous transcript, journal and pane
// reads. The machine's delivery loop must not wait on a fleet inspection.
async function machineReport(service) {
  if (service.nativeInspection) return service.nativeInspection;
  const inspect = require('node:util').promisify(require('node:child_process').execFile);
  const busy = () => service.startingNames.size > 0;
  const starting = busy();
  service.nativeInspection = (async () => {
    const { stdout } = await inspect(process.execPath, [__filename, '--counts', service.stateDir],
      { timeout: 15000, maxBuffer: 65536 });
    const report = JSON.parse(stdout);
    return { protocol: 1, enrolled: !!service.options.nativePilotProject, starting: starting || busy(), ...report };
  })();
  try { return await service.nativeInspection; }
  finally { delete service.nativeInspection; }
}

// Only these counts cross the machine boundary. Never forward a remote
// error body or an arbitrary object into the operator report.
const groups = {
  native: ['running', 'unknown', 'pendingRoles', 'uncertain', 'unresolvedTools', 'missingContext', 'unrelayedCompletions'],
  legacyReceipts: ['pending', 'unknown', 'awaitingCompletion', 'candidateSessions'],
  custody: ['submissions', 'follows', 'retainedSubmissions', 'retainedFollows'],
  spool: ['events', 'turnEnds', 'cards', 'stagedClears', 'structuredHooks'],
};
function counts(report) {
  const values = { legacy: report.legacy };
  for (const [group, fields] of Object.entries(groups))
    for (const field of fields) {
      const key = group === 'legacyReceipts' && field === 'unknown' ? 'unknownReceipts' : field;
      if (Object.hasOwn(values, key)) throw Error('duplicate inventory count');
      values[key] = report[group]?.[field];
    }
  return values;
}
const countKeys = Object.keys(counts({}));

async function fleetInventory(stateDir) {
  const { MachineClient, requestJson } = require('../viewer/app/machine-client');
  const client = new MachineClient();
  const machines = JSON.parse(fs.readFileSync(path.join(stateDir, 'machines.json'), 'utf8'));
  const entries = Object.entries(machines);
  const results = await Promise.all(entries.map(async ([key, machine]) => {
    const name = Array.isArray(machines) ? machine.name : key;
    const pinned = machine.required_native_protocol === 1;
    try {
      const secret = await client.secret(machine);
      if (!secret) throw Error('missing secret');
      const { status, body } = await requestJson(client.url(machine, '/v1/native/inventory'), 'GET',
        { 'x-wheelchair-machine-secret': secret }, undefined, 18000, true);
      if (status === 404 || (status === 200 && body?.protocol !== 1)) return { name, state: 'incompatible', pinned };
      if (status !== 200 || typeof body.enrolled !== 'boolean' || typeof body.starting !== 'boolean'
          || !countKeys.every(k => Number.isSafeInteger(body[k]) && body[k] >= 0)) throw Error('invalid counts');
      const values = Object.fromEntries(countKeys.map(k => [k, body[k]]));
      const blocked = !pinned || !body.enrolled || body.starting || countKeys.some(k => k !== 'running' && values[k]);
      return { name, state: blocked ? 'blocked' : 'ready', pinned, enrolled: body.enrolled, starting: body.starting, counts: values };
    } catch { return { name, state: 'unverified', pinned }; }
  }));
  const hub = hubWork(stateDir);
  const local = registry(stateDir, machines);
  const current = JSON.parse(fs.readFileSync(path.join(stateDir, 'machines.json'), 'utf8'));
  if (!require('node:util').isDeepStrictEqual(current, machines)) throw Error('machine registry changed during inspection');
  return { machines: results, hub, inventoryBlocked: local.localMatches !== 1
    || results.some(m => m.state !== 'ready') || Object.entries(hub).some(([k, n]) => k !== 'archivedDeferred' && n > 0) };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.some(arg => arg.startsWith('--') && !['--counts', '--registry', '--evidence', '--fleet'].includes(arg))
      || args.filter(arg => !arg.startsWith('--')).length > 1
      || (args.some(arg => ['--fleet', '--counts'].includes(arg)) && args.filter(arg => arg.startsWith('--')).length !== 1)) {
    console.error('Usage: native-inventory.js [STATE_DIR] [--fleet | --registry [--evidence]]');
    process.exit(1);
  }
  const state = args.find(arg => !arg.startsWith('--')) || path.join(require('node:os').homedir(), '.local/state/wheelchair');
  const scan = args.includes('--fleet') ? fleetInventory(state)
    : inventory(state, terminals(), args.includes('--registry'), args.includes('--evidence'));
  scan.then(report => {
    if (args.includes('--counts')) return console.log(JSON.stringify(counts(report)));
    console.log(JSON.stringify(report, null, 2));
    if (report.localDrainBlocked || report.deliveryBlocked || report.inventoryBlocked) process.exitCode = 2;
  }).catch(() => { console.error('Unable to verify local session inventory'); process.exitCode = 1; });
}
module.exports = { inventory, machineReport, fleetInventory, refusedStarts };
