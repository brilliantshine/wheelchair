'use strict';

const { resolveThreadStatus } = require('./status.js');
const { fields: cardFields, legacyKinds } = require('./card.js');
const { PROVIDERS } = require('./providers.js');
const { isIP } = require('node:net');
const { FAULT_REASONS } = require('../../machine/lib/native/runner');
const signals = Object.keys(require('node:os').constants.signals);
const causes = ['missing', 'not_enabled', 'too_old', 'unsupported', 'signed_out'];
const refusalCodes = ['native_program', 'native_settings', 'native_model', 'native_exit'];
const integer = (v, min, max) => Number.isInteger(v) && v >= min && v <= max ? v : 'unknown';

const word = (v, choices) => choices.includes(v) ? v : 'unknown';
const text = (v) => typeof v === 'string' ? v : 'unknown';
const bool = (v) => v === undefined ? 'false' : typeof v === 'boolean' ? String(v) : 'unknown';
const date = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v) && Number.isFinite(Date.parse(v)) ? v : 'unknown';

// This projection intentionally names each field; no record is serialized.
function threadDetails(thread, planStatus, deliveries = new Map(), nativeEnds = new Map()) {
  const lines = ['Thread details', `id: ${text(thread.id)}`, `stub: ${bool(thread.stub)}`, `archived: ${bool(thread.archived)}`, `repository: ${thread.multi_repo ? 'multi' : 'single'}`, `created: ${date(thread.created_at)}`, `updated: ${date(thread.updated_at)}`, `verification: ${word(thread.verification, ['full', 'quick', 'skip'])}`, `status: ${text(resolveThreadStatus(thread, planStatus).key)}`];
  for (const session of Array.isArray(thread.sessions) ? thread.sessions : []) {
    lines.push('Session', `name: ${text(session.name)}`, `role: ${word(session.role, ['lead', 'sub-lead', 'worker', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher'])}`, `provider: ${word(session.provider, Object.keys(PROVIDERS))}`, `model: ${text(session.model)}`, `effort: ${word(session.effort, ['low', 'medium', 'high', 'xhigh', 'max'])}`, `transport: ${word(session.transport === undefined ? 'tmux' : session.transport, ['native', 'tmux'])}`, `status: ${word(session.status, ['pending', 'starting', 'ready', 'waiting', 'running', 'stopped', 'failed', 'ended'])}`, `live: ${bool(session.live)}`, `ready: ${bool(session.ready)}`, `turn_ended: ${bool(session.turn_ended)}`, `created: ${date(session.created_at)}`, `ended: ${date(session.ended_at)}`, `queue length: ${Array.isArray(session.queue) ? session.queue.length : Array.isArray(thread.queues?.[session.name]) ? thread.queues[session.name].length : 0}`, `delivery state: ${word(deliveries.get(session.name) ?? 'none', ['none', 'starting', 'working', 'delayed', 'typing_paused', 'typing_draft'])}`);
    const end = nativeEnds.get(session.name);
    if (end) lines.push(`stopped because: ${word(end.reason, [...FAULT_REASONS, 'launch not admitted'])}`, `exit code: ${integer(end.code, 0, 255)}`, `signal: ${word(end.signal, signals)}`);
    if (session.start_failure) lines.push(`start refused: ${word(session.start_failure.code, refusalCodes)}`, `HTTP status: ${integer(session.start_failure.status, 400, 599)}`);
    for (const row of Array.isArray(session.waiting_problems) ? session.waiting_problems : []) lines.push(`waiting provider: ${word(row?.provider, Object.keys(PROVIDERS))}`, `cause: ${word(row?.cause, causes)}`);
  }
  for (const row of Array.isArray(thread._gated_restart?.waiting_problems) ? thread._gated_restart.waiting_problems : []) lines.push(`waiting provider: ${word(row?.provider, Object.keys(PROVIDERS))}`, `cause: ${word(row?.cause, causes)}`);
  const sessionNames = (Array.isArray(thread.sessions) ? thread.sessions : []).map(session => session.name).filter(name => typeof name === 'string');
  for (const entry of (Array.isArray(thread._stall_log) ? thread._stall_log : []).slice(-50)) {
    if (!entry || typeof entry !== 'object') continue;
    lines.push('Stall', `time: ${date(entry.at)}`, `session: ${text(word(entry.session, sessionNames))}`,
      `reason: ${word(entry.reason, ['queue', 'draft', 'progress', 'prompt', 'startup', 'ended', 'turn_failed', 'quiet', 'limit', 'recovery', 'recovery_failed'])}`,
      `step: ${word(entry.step, [0, 1, 2])}`,
      `outcome: ${word(entry.outcome, ['reported', 'told', 'reminded', 'cleared', 'pending', 'stopped', 'refused', 'card'])}`);
    if (entry.cause !== undefined) lines.push(`cause: ${word(entry.cause, ['ended', 'progress', 'message', 'turn', 'queue', 'result', 'report', 'screen', 'ready', 'replaced', 'dismissed', 'recovery'])}`);
  }
  for (const card of (Array.isArray(thread.cards) ? thread.cards : []).slice(-40)) {
    lines.push('Card', `kind: ${word(card.kind, [...Object.keys(cardFields), ...legacyKinds])}`, `time: ${date(card.created_at || card.at)}`, `answered: ${bool(Boolean(card.answered))}`);
    if (card.reason === 'start_problem') for (const row of Array.isArray(card.lines) ? card.lines : []) lines.push(`provider: ${word(row?.provider, Object.keys(PROVIDERS))}`, `cause: ${word(row?.cause, causes)}`);
  }
  return lines.join('\n');
}

function appDetails(threads, machines, commit) {
  const counts = new Map();
  for (const thread of threads) {
    if (thread.archived || thread.assistant || thread.project_lead || (thread.show_in_threads === false && !thread.status?.needs_you)) continue;
    const key = thread.status?.key;
    if (['idea', 'planning', 'review', 'ready', 'building', 'verifying', 'verified', 'done', 'merged'].includes(key)) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const lines = ['App details'];
  for (const [key, count] of counts) lines.push(`${key}: ${count}`);
  for (const machine of machines) {
    const status = machine.status;
    lines.push(`machine ${machine.number}${machine.number === 1 ? ' (hub)' : ''}`, `reachable: ${Boolean(status)}`);
    if (!status) continue;
    lines.push(`commit: ${text(status.version)}`, `matches app: ${Boolean(commit && status.version === commit)}`);
    for (const { cli: name } of connectors.list()) {
      if (status[name]) lines.push(`${name}: ${text(status[name].version)}`);
    }
  }
  return lines.join('\n');
}


const path = require('node:path');
const connectors = require('../../connectors');
const { requestJson } = require('./machine-client.js');
const { filterText } = require('./report-filter.js');
const { canonicalMachine } = require('./settings.js');
const MAX_TEXT = 256 * 1024;
const MAX_BATCH = 2 * 1024 * 1024;
const tick = () => new Promise(resolve => setImmediate(resolve));

async function context(hub, origin, options = {}) {
  const linearAtStart = linearSecrets(hub);
  try {
    const registry = await hub.state.machines();
    const local = await hub.state.resolveMachine(registry, 'hub');
    if (!local) throw Error('missing hub machine');
    const entries = [], seen = new Set(), state = memory(hub);
    state.numbers ||= new Map();
    state.nextNumber ||= 2;
    const hubIdentity = machineIdentity(local);
    for (const [identity, number] of state.numbers) if (number === 1 && identity !== hubIdentity) state.numbers.delete(identity);
    state.numbers.set(hubIdentity, 1);
    const add = (name, machine) => {
      if (!machine) return;
      const identity = machineIdentity(machine);
      if (seen.has(identity)) return;
      seen.add(identity);
      if (!state.numbers.has(identity)) state.numbers.set(identity, name === 'hub' ? 1 : state.nextNumber++);
      entries.push({ name, machine, identity, number: state.numbers.get(identity) });
    };
    add('hub', local);
    for (const [name, machine] of Object.entries(registry)) add(await canonicalMachine(hub, name, registry), machine);
    const settings = await hub.state.settings({});
    const projects = await hub.state.projects();
    const tokens = options.hubTokens;
    if (!Array.isArray(tokens) || !tokens.length || tokens.some(token => typeof token !== 'string' || !token)) throw Error('missing token');
    const secretByMachine = new Map();
    const secrets = await Promise.all(Object.values(registry).map(async machine => {
      const secret = await hub.client.secret(machine);
      if (typeof secret !== 'string' || !secret) throw Error('missing machine secret');
      secretByMachine.set(machine, secret);
      return secret;
    }));
    for (const entry of entries) entry.secret = secretByMachine.get(entry.machine);
    if (entries.some(entry => !entry.secret)) throw Error('missing machine secret');
    const projectPaths = [...projects];
    const known = { secrets: [...tokens, ...secrets, ...linearAtStart], commits: [hub.codeVersion], origins: [origin], installs: [], homes: [], projects: [...projects], person: settings.user_name, usernames: [], names: [] };
    for (const [name, machine] of Object.entries(registry)) known.names.push(...[name, machine.name, machine.address, machine.host].flatMap(hostNames));
    for (const account of settings.accounts || []) known.names.push(account.name, account.id);
    for (const id of settings.retired_accounts || []) known.names.push(id);
    for (const entry of settings.saved_dirs || []) { known.projects.push(entry.path); projectPaths.push(entry.path); known.names.push(path.basename(entry.path || '')); }
    for (const project of settings.multi_repo_projects || []) { known.names.push(project.name); for (const repo of project.repos || []) { known.projects.push(repo.path, repo.worktree); projectPaths.push(repo.path); known.names.push(repo.alias, repo.origin_slug?.split('/')[0]); } }
    if (typeof settings.shared_tools_repo === 'string') known.names.push(settings.shared_tools_repo.split('/')[0]);
    if (typeof hub.allThreads === 'function') {
      for (const thread of await hub.allThreads()) {
        known.projects.push(thread.project, thread.worktree); projectPaths.push(thread.project);
        if (typeof thread.origin_slug === 'string') known.names.push(thread.origin_slug.split('/')[0]);
        for (const repo of thread.multi_repo?.repos || []) { known.projects.push(repo.path, repo.worktree); projectPaths.push(repo.path); known.names.push(repo.alias, repo.origin_slug?.split('/')[0]); }
      }
    }
    for (const project of projectPaths) if (typeof project === 'string' && !project.startsWith('multi:')) known.names.push(path.basename(project));
    return { entries, known, linearAtStart };
  } catch { throw new Error('Could not read report filter values'); }
}

// Prompts and logs print a host name without its domain.
function hostNames(host) {
  return typeof host === 'string' && !isIP(host.replace(/^\[|\]$/g, '')) ? [host, host.split('.')[0]] : [host];
}

function memory(hub) { return hub.problemReportState ||= { known: new Map(), failures: new Map() }; }
function remember(known, extra) {
  if (!extra || typeof extra !== 'object') return;
  for (const [field, key] of [['homes', 'home'], ['usernames', 'username'], ['names', 'hostname'], ['installs', 'root']]) if (typeof extra[key] === 'string') known[field].push(...(key === 'hostname' ? hostNames(extra[key]) : [extra[key]]));
}
function rememberReply(hub, entry, known) {
  if (!known || typeof known !== 'object') return;
  const store = memory(hub).known;
  const previous = store.get(entry.identity) || {};
  const next = {};
  for (const key of ['home', 'username', 'hostname', 'root']) {
    const value = typeof known[key] === 'string' && known[key] ? known[key] : previous[key];
    if (typeof value === 'string' && value) next[key] = value;
  }
  if (Object.keys(next).length) store.set(entry.identity, next);
}
function validMatches(matches, texts) {
  return Array.isArray(matches) && matches.length === texts.length && matches.every((ranges, i) => {
    const bytes = Buffer.from(texts[i]);
    const boundary = n => n === bytes.length || (bytes[n] & 0xc0) !== 0x80;
    return Array.isArray(ranges) && ranges.every(range => Array.isArray(range) && range.length === 2 && Number.isInteger(range[0]) && Number.isInteger(range[1]) && range[0] >= 0 && range[0] < range[1] && range[1] <= bytes.length && boundary(range[0]) && boundary(range[1]));
  });
}
function batches(texts) {
  const out = []; let group = [], size = 0;
  for (let i = 0; i < texts.length; i++) {
    const n = Buffer.byteLength(texts[i]);
    if (group.length && size + n > MAX_BATCH) { out.push(group); group = []; size = 0; }
    group.push(i); size += n;
  }
  if (group.length) out.push(group);
  return out;
}
async function bounded(work, timeout) {
  let timer;
  try { return await Promise.race([Promise.resolve().then(work), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('machine timeout')), Math.max(1, timeout)); })]); }
  finally { clearTimeout(timer); }
}
async function requestMachine(hub, entry, payload, timeout, options) {
  return bounded(() => options.requestMachine ? options.requestMachine(entry.name, payload, timeout)
    : requestJson(hub.client.url(entry.machine, '/v1/report-logs'), 'POST', { 'x-wheelchair-machine-secret': entry.secret }, payload, timeout, true), timeout);
}
function linearSecrets(hub) { return hub.linear?.secretsToRedact?.() || []; }
function removeLinearSecrets(hub, ctx, value, preserveBytes = false) {
  for (const secret of new Set([...ctx.linearAtStart, ...linearSecrets(hub)])) if (typeof secret === 'string' && secret) value = value.split(secret).join(preserveBytes ? '*'.repeat(Buffer.byteLength(secret)) : '[credential removed]');
  return value;
}
async function filterWithContext(hub, texts, ctx, opts = {}, config = {}) {
  const clean = texts.map(t => removeLinearSecrets(hub, ctx, t)).map(t => Buffer.byteLength(t) > MAX_TEXT ? '[too long, left out]' : t);
  const groups = batches(clean), ranges = clean.map(() => []), state = memory(hub), unchecked = [];
  await Promise.all(ctx.entries.map(async entry => {
    let failed = false;
    const now = opts.now || Date.now, monotonic = opts.monotonic || (() => performance.now()), started = monotonic(), limit = config.budgets?.get(entry.identity) ?? opts.timeout ?? 3000;
    const skipped = config.skipRecentFailures && now() - (state.failures.get(entry.identity) ?? -Infinity) < 60000;
    if (skipped) failed = true;
    if (config.excluded?.has(entry.identity)) failed = true;
    for (const group of groups) {
      if (failed) break;
      const remaining = limit - (monotonic() - started);
      if (remaining <= 0) { failed = true; break; }
      try {
        // Keep byte offsets stable for ranges already returned by other machines.
        for (let i = 0; i < clean.length; i++) clean[i] = removeLinearSecrets(hub, ctx, clean[i], true);
        const result = await requestMachine(hub, entry, { texts: group.map(i => clean[i]) }, remaining, opts);
        if (result.status !== 200 || !validMatches(result.body?.matches, group.map(i => clean[i]))) { failed = true; break; }
        rememberReply(hub, entry, result.body.known);
        group.forEach((index, n) => ranges[index].push(...result.body.matches[n]));
      } catch { failed = true; }
    }
    if (failed) { unchecked.push(entry.number); if (!skipped) state.failures.set(entry.identity, now()); }
    else state.failures.delete(entry.identity);
    remember(ctx.known, state.known.get(entry.identity));
  }));
  if (config.beforeFilter) await config.beforeFilter;
  for (let i = 0; i < clean.length; i++) clean[i] = removeLinearSecrets(hub, ctx, clean[i], true);
  ctx.known.secrets.push(...linearSecrets(hub));
  for (const key of Object.keys(ctx.known)) if (Array.isArray(ctx.known[key])) ctx.known[key] = [...new Set(ctx.known[key])];
  const result = [];
  const groupsToFilter = config.textGroups || clean.map((_, i) => [i]);
  for (const group of groupsToFilter) {
    const savedRanges = [];
    let offset = 0;
    for (const index of group) {
      for (const [start, end] of ranges[index]) savedRanges.push([offset + start, offset + end]);
      offset += Buffer.byteLength(clean[index]) + 1; // Separator added by join below.
    }
    result.push(filterText(group.map(index => removeLinearSecrets(hub, ctx, clean[index], true)).join('\n'), ctx.known, savedRanges));
    await tick();
  }
  return { texts: result, unchecked: unchecked.sort((a, b) => a - b) };
}
async function filterTexts(hub, texts, { origin, skipRecentFailures = false } = {}, options = {}, existingContext = null) {
  const ctx = existingContext || await context(hub, origin, options);
  const timeout = options.timeout ?? 3000;
  const now = options.now || Date.now;
  const beforeFilter = Promise.all(ctx.entries.map(async entry => {
    if (skipRecentFailures && now() - (memory(hub).failures.get(entry.identity) ?? -Infinity) < 60000) return;
    const status = await machineStatus(hub, entry, timeout, options);
    if (typeof status?.version === 'string') ctx.known.commits.push(status.version);
  }));
  return filterWithContext(hub, texts, ctx, options, { skipRecentFailures, beforeFilter });
}
async function noteReport(hub, { note, retry, origin }, options = {}) {
  const result = await filterTexts(hub, [note], { origin, skipRecentFailures: !retry }, options);
  return { text: result.texts[0], unchecked: result.unchecked };
}

// A fence is three or more backticks anywhere, or three or more tildes that start
// a line or follow a sign. A quote mark or a list marker can come before it.
const linePrefix = /^((?:[ \t]*>)*)([ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)/;
const fenceStart = /\x60{3,}|(?=~{3})(?<!~)(?<=^(?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*|[:=：＝][*_]{0,3}[ \t]*)~{3,}/g;
const fenceEnd = /^((?:[ \t]*>)*)([ \t]*)(\x60{3,}|~{3,})[ \t]*\r?$/;
const codeLeftOut = '[code block left out]';
const quotes = prefix => prefix.split('>').length;
const columns = indent => indent.replace(/\t/g, '    ').length;

// A block that never closes, or closes in a way Markdown does not accept, takes
// the rest of the message with it: leaving out too much is the safe side.
function leaveOutCode(message) {
  const kept = [];
  let open = null;
  for (const line of message.split('\n')) {
    if (open) {
      const end = fenceEnd.exec(line);
      if (end && end[3].startsWith(open.run) && quotes(end[1]) === open.quotes && columns(end[2]) <= open.indent + 3) open = null;
      continue;
    }
    let output = '', position = 0;
    fenceStart.lastIndex = 0;
    for (let start; (start = fenceStart.exec(line));) {
      const run = start[0], from = start.index + run.length;
      output += line.slice(position, start.index) + codeLeftOut;
      // Only backticks can close on their own line.
      let end = null;
      if (run[0] === '\x60') {
        const backticks = /\x60+/g;
        backticks.lastIndex = from;
        do end = backticks.exec(line); while (end && end[0].length !== run.length);
      }
      if (!end) {
        const [, quote, indent] = linePrefix.exec(line);
        open = { run, quotes: quotes(quote), indent: columns(indent) };
        break;
      }
      position = fenceStart.lastIndex = end.index + run.length;
    }
    kept.push(open ? output : output + line.slice(position));
  }
  return kept.join('\n');
}

async function chatReport(hub, { thread, origin }, options = {}) {
  const ctx = await context(hub, origin, options);
  const registry = await hub.state.machines();
  const machine = await hub.state.resolveMachine(registry, thread.machine || 'hub');
  if (!machine) throw Object.assign(new Error('Could not read chat'), { status: 502 });
  const history = await (options.recentMessages || require('./history.js').recentMessages)(hub, thread, { limit: 20 });
  const messages = history.messages;
  const filtered = await filterTexts(hub, messages.length ? messages.map(message => leaveOutCode(message.text)) : [''], { origin }, options, ctx);
  const number = memory(hub).numbers.get(machineIdentity(machine));
  if (!number || filtered.unchecked.includes(number)) throw Object.assign(new Error('Could not read chat'), { status: 502 });
  if (!messages.length) return { text: '', unchecked: filtered.unchecked };
  const lines = messages.map((message, i) => {
    let value = filtered.texts[i].slice(0, 4000);
    if (value.length === 4000 && /[\uD800-\uDBFF]/.test(value.at(-1))) value = value.slice(0, -1);
    return `${date(message.at)} ${message.who === 'user' ? 'You' : 'Lead'}\n${value}`;
  });
  if (history.incomplete) lines.unshift("Some messages couldn't be read and are missing.");
  return { text: lines.join('\n'), unchecked: filtered.unchecked };
}

function machineIdentity(machine) {
  return machine ? `${machine.address || machine.host || '127.0.0.1'}:${machine.port || 7374}` : null;
}
function validSources(value, sources) {
  return value && typeof value === 'object' && sources.every(name => {
    const source = value[name];
    return source && ['ok', 'unavailable'].includes(source.status) && typeof source.timed === 'boolean'
      && Array.isArray(source.lines) && source.lines.every(line => typeof line === 'string')
      && Number.isSafeInteger(source.dropped) && source.dropped >= 0;
  });
}
async function machineStatus(hub, entry, timeout, options) {
  try {
    const response = await bounded(() => options.machineStatus ? options.machineStatus(entry.name, timeout)
      : requestJson(hub.client.url(entry.machine, '/v1/status'), 'GET', { 'x-wheelchair-machine-secret': entry.secret }, undefined, timeout, true), timeout);
    if (response?.status !== 200 || !response.body || typeof response.body !== 'object') return null;
    return response.body;
  } catch { return null; }
}
async function baseReport(hub, { thread, browserErrors = [], browserErrorsDropped = 0, client = {}, origin }, options = {}) {
  const ctx = await context(hub, origin, options);
  const now = options.now || Date.now, monotonic = options.monotonic || (() => performance.now());
  const timeout = options.timeout ?? 8000;
  const registry = await hub.state.machines();
  const threadEntry = thread ? await hub.state.resolveMachine(registry, thread.machine || 'hub') : null;
  const threadKey = machineIdentity(threadEntry);
  const wanted = ctx.entries.filter(entry => !thread || entry.name === 'hub' || entry.identity === threadKey);
  const budgets = new Map(), excluded = new Set(), records = [], missing = [];
  const statuses = Promise.all(wanted.map(async entry => ({ number: entry.number, status: await machineStatus(hub, entry, timeout, options) })));
  await Promise.all(wanted.map(async entry => {
    const sources = [];
    if (entry.name === 'hub') sources.push('viewer');
    if (!thread || entry.name === 'hub' || entry.identity === threadKey) sources.push('machine');
    if (!thread && entry.name === 'hub') sources.push('update');
    const started = monotonic();
    let data = null, reason = null;
    try {
      const response = await requestMachine(hub, entry, { sources }, timeout, options);
      if (response.status === 404) reason = 'outdated';
      else if (response.status !== 200 || !validSources(response.body?.sources, sources)) reason = 'unreachable';
      else { data = response.body.sources; rememberReply(hub, entry, response.body.known); }
    } catch { reason = 'unreachable'; }
    budgets.set(entry.identity, Math.max(0, timeout - (monotonic() - started)));
    if (reason) { excluded.add(entry.identity); missing.push({ reason }); }
    records.push({ entry, sources, data, reason });
  }));
  if (thread && !threadEntry) {
    missing.push({ reason: 'unreachable' });
    records.push({ entry: { number: null }, sources: ['machine'], reason: 'unreachable' });
  }
  const statusRows = await statuses;
  for (const row of statusRows) if (typeof row.status?.version === 'string') ctx.known.commits.push(row.status.version);
  const shown = thread ? [] : await (options.listThreads ? options.listThreads(hub) : require('./routes.js').listThreads(hub));
  const generated = new Date(now()).toISOString();
  const header = ['Problem report', `Generated: ${generated}`, `Scope: ${thread ? 'thread' : 'app'}`, `App commit: ${text(hub.codeVersion)}`, `User agent: ${text(client.user_agent)}`, `Window: ${Number.isFinite(client.width) ? client.width : 'unknown'} x ${Number.isFinite(client.height) ? client.height : 'unknown'}`].join('\n');
  const deliveries = new Map();
  if (thread) for (const session of thread.sessions || []) {
    const state = require('./delivery-status.js').project(hub, thread, session)?.state;
    if (state) deliveries.set(session.name, state);
  }
  const nativeEnds = new Map();
  if (thread && threadEntry && typeof hub.call === 'function') {
    try {
      const listed = await bounded(() => hub.call(thread.machine || 'hub', '/v1/sessions', 'GET', undefined, timeout), timeout);
      if (Array.isArray(listed)) for (const session of listed) if (session?.native_end) nativeEnds.set(session.name, session.native_end);
    } catch { /* An unavailable machine has no stop evidence to include. */ }
  }
  const planStatus = thread && thread.slug ? await require('./views.js').currentStatus(hub, thread, { list: true }) : null;
  const detail = thread ? `${threadDetails(thread, planStatus, deliveries, nativeEnds)}\n${appDetails([], statusRows, hub.codeVersion).split('\n').slice(1).join('\n')}` : appDetails(shown, statusRows, hub.codeVersion);
  const errorText = ['Browser errors', ...browserErrors.flatMap(error => [text(error.at), text(error.page), text(error.message), text(error.stack)]), ...(browserErrorsDropped > 0 ? [`${browserErrorsDropped} browser ${browserErrorsDropped === 1 ? 'error was' : 'errors were'} left out`] : [])].join('\n');
  const texts = [header, detail, errorText], logGroups = [], textGroups = [[0], [1], [2]];
  records.sort((a, b) => a.entry.number - b.entry.number);
  for (const record of records) for (const source of record.sources) {
    const item = record.data?.[source];
    const label = source === 'viewer' ? 'App log' : source === 'machine' ? 'Machine log' : 'Update log';
    const heading = `${label}${record.entry.number === null ? '' : ` — machine ${record.entry.number}${record.entry.number === 1 ? ' (hub)' : ''}`}${item?.timed === false ? ' (lines have no times and may be older than 24 hours)' : ''}`;
    const lines = [heading];
    if (record.reason === 'outdated') lines.push('One machine needs a wheelchair update before its logs can be included.');
    else if (record.reason) lines.push("One machine couldn't be reached. Its logs aren't in this report. You can still save it.");
    else if (item.status === 'unavailable') lines.push('Not available on this machine');
    else lines.push(...item.lines);
    const notice = item?.dropped ? `At least ${item.dropped} ${item.dropped === 1 ? 'line was' : 'lines were'} left out` : null;
    const headingIndex = texts.push(lines.shift()) - 1;
    const indices = [textGroups.push([headingIndex]) - 1];
    if (lines.length) { const content = lines.map(line => texts.push(line) - 1); indices.push(textGroups.push(content) - 1); }
    if (notice) indices.push(textGroups.push([texts.push(notice) - 1]) - 1);
    logGroups.push({ indices, dropped: item?.dropped || 0, canCut: !record.reason && item?.status === 'ok' });
  }
  const filtered = await filterWithContext(hub, texts, ctx, { ...options, timeout }, { budgets, excluded, textGroups });
  const logs = logGroups.map(({ indices, dropped, canCut }) => ({
    heading: filtered.texts[indices[0]],
    lines: indices.length > (dropped ? 2 : 1) ? filtered.texts[indices[1]].split('\n') : [],
    dropped, canCut,
  }));
  const notice = count => `At least ${count} ${count === 1 ? 'line was' : 'lines were'} left out`;
  const render = () => logs.map(log => [log.heading, ...log.lines, ...(log.dropped ? [notice(log.dropped)] : [])].join('\n')).join('\n\n');
  const fixed = Buffer.byteLength(filtered.texts[0]) + Buffer.byteLength(filtered.texts[1]) + Buffer.byteLength(filtered.texts[2]);
  const limit = 1024 * 1024 - (thread ? 320 : 64) * 1024;
  let rendered = render(), size = fixed + Buffer.byteLength(rendered);
  // Sources return their lines oldest first. Remove from their fronts, preserving notices.
  while (size > limit) {
    const candidates = logs.filter(log => log.canCut && log.lines.length);
    if (!candidates.length) break;
    candidates.sort ( (a, b) => a.lines[0].localeCompare(b.lines[0]) );
    const log = candidates[0], removed = log.lines.shift();
    const oldNotice = log.dropped ? Buffer.byteLength(notice(log.dropped)) + 1 : 0;
    log.dropped++;
    size -= Buffer.byteLength(removed) + 1 + oldNotice - (Buffer.byteLength(notice(log.dropped)) + 1);
    if (log.dropped % 128 === 0) await tick();
  }
  rendered = render();
  return { generated_at: generated, parts: { header: filtered.texts[0], details: filtered.texts[1], browser_errors: filtered.texts[2], logs: rendered }, missing, unchecked: filtered.unchecked };
}
// Do not let errors from state, status or a machine expose private paths or report text.
module.exports = {
  filterTexts: async (...args) => { try { return await filterTexts(...args); } catch { throw new Error('Could not prepare report'); } },
  chatReport: async (...args) => { try { return await chatReport(...args); } catch (error) { if (error.status === 502) throw Object.assign(new Error('Could not read chat'), { status: 502 }); throw new Error('Could not prepare report'); } },
  noteReport: async (...args) => { try { return await noteReport(...args); } catch { throw new Error('Could not prepare report'); } },
  baseReport: async (...args) => { try { return await baseReport(...args); } catch { throw new Error('Could not prepare report'); } },
};
