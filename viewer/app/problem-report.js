'use strict';

const { resolveThreadStatus } = require('./status.js');

const word = (v, choices) => choices.includes(v) ? v : 'unknown';
const text = (v) => typeof v === 'string' ? v : 'unknown';
const bool = (v) => typeof v === 'boolean' ? String(v) : 'unknown';
const date = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v) && Number.isFinite(Date.parse(v)) ? v : 'unknown';

// This projection intentionally names each field; no record is serialized.
function threadDetails(thread) {
  const lines = ['Thread details', `id: ${text(thread.id)}`, `stub: ${bool(thread.stub)}`, `archived: ${bool(thread.archived)}`, `repository: ${thread.multi_repo ? 'multi' : 'single'}`, `created: ${date(thread.created_at)}`, `updated: ${date(thread.updated_at)}`, `verification: ${word(thread.verification, ['full', 'quick', 'skip'])}`, `status: ${text(resolveThreadStatus(thread).key)}`];
  for (const session of Array.isArray(thread.sessions) ? thread.sessions : []) {
    lines.push('Session', `name: ${text(session.name)}`, `role: ${word(session.role, ['lead', 'sub-lead', 'worker', 'reviewer', 'verifier', 'mapper', 'designer', 'researcher'])}`, `provider: ${text(session.provider)}`, `model: ${text(session.model)}`, `effort: ${word(session.effort, ['low', 'medium', 'high', 'xhigh'])}`, `transport: ${word(session.transport, ['native', 'tmux'])}`, `status: ${word(session.status, ['pending', 'starting', 'ready', 'waiting', 'running', 'stopped', 'failed', 'ended'])}`, `live: ${bool(session.live)}`, `ready: ${bool(session.ready)}`, `turn_ended: ${bool(session.turn_ended)}`, `created: ${date(session.created_at)}`, `ended: ${date(session.ended_at)}`, `queue length: ${Array.isArray(session.queue) ? session.queue.length : Array.isArray(thread.queues?.[session.name]) ? thread.queues[session.name].length : 0}`, `delivery state: ${word(session.delivery?.state, ['starting', 'working', 'delayed'])}`);
  }
  for (const card of (Array.isArray(thread.cards) ? thread.cards : []).slice(-40)) {
    lines.push('Card', `kind: ${word(card.kind, ['question', 'needs', 'approval', 'reach', 'permit', 'command', 'sudo', 'progress', 'done', 'result', 'message', 'check', 'graph', 'picture', 'plan', 'review', 'post_verify', 'lesson'])}`, `time: ${date(card.created_at || card.at)}`, `answered: ${bool(Boolean(card.answered))}`);
  }
  return lines.join('\n');
}

function appDetails(threads, machines, commit) {
  const counts = new Map();
  for (const thread of threads) {
    const key = thread.status?.key;
    if (typeof key === 'string') counts.set(key, (counts.get(key) || 0) + 1);
  }
  const lines = ['App details'];
  for (const [key, count] of counts) lines.push(`${key}: ${count}`);
  for (const machine of machines) {
    const status = machine.status;
    lines.push(`machine ${machine.number}${machine.number === 1 ? ' (hub)' : ''}`, `reachable: ${Boolean(status)}`);
    if (!status) continue;
    lines.push(`commit: ${text(status.version)}`, `matches app: ${Boolean(commit && status.version === commit)}`);
    for (const name of ['claude', 'codex', 'agy', 'kimi', 'openrouter']) {
      if (status[name]) lines.push(`${name}: ${text(status[name].version)}`);
    }
  }
  return lines.join('\n');
}

module.exports = { threadDetails, appDetails };

const fs = require('node:fs/promises');
const path = require('node:path');
const { requestJson } = require('./machine-client.js');
const { filterText } = require('./report-filter.js');
const { canonicalMachine } = require('./settings.js');
const MAX_TEXT = 256 * 1024;
const MAX_BATCH = 2 * 1024 * 1024;
const tick = () => new Promise(resolve => setImmediate(resolve));

async function context(hub, origin, options = {}) {
  try {
    const registry = await hub.state.machines();
    const local = await hub.state.resolveMachine(registry, 'hub');
    const entries = [], seen = new Set();
    const add = (name, machine) => {
      if (!machine) return;
      const identity = `${machine.address || machine.host || '127.0.0.1'}:${machine.port || 7374}`;
      if (seen.has(identity)) return;
      seen.add(identity); entries.push({ name, machine, identity, number: entries.length + 1 });
    };
    add('hub', local);
    for (const [name, machine] of Object.entries(registry)) add(await canonicalMachine(hub, name, registry), machine);
    const settings = await hub.state.settings({});
    const projects = await hub.state.projects();
    const token = options.token !== undefined ? options.token : (await fs.readFile(path.join(hub.graphCacheRoot, '.token'), 'utf8')).trim();
    if (typeof token !== 'string' || !token) throw Error('missing token');
    const secrets = await Promise.all(entries.map(({ machine }) => hub.client.secret(machine)));
    const known = { secrets: [token, ...secrets], commits: [hub.codeVersion], origins: [origin], installs: [], homes: [], projects: [...projects], person: settings.user_name, usernames: [], names: [] };
    for (const [name, machine] of Object.entries(registry)) known.names.push(name, machine.name, machine.address, machine.host);
    for (const account of settings.accounts || []) known.names.push(account.name, account.id);
    for (const entry of settings.saved_dirs || []) { known.projects.push(entry.path); known.names.push(path.basename(entry.path || '')); }
    for (const project of settings.multi_repo_projects || []) { known.names.push(project.name); for (const repo of project.repos || []) { known.projects.push(repo.path, repo.worktree); known.names.push(repo.name, repo.owner); } }
    for (const project of projects) if (typeof project === 'string') known.names.push(path.basename(project));
    return { entries, known };
  } catch { throw new Error('Could not read report filter values'); }
}

function memory(hub) { return hub.problemReportState ||= { known: new Map(), failures: new Map() }; }
function remember(known, extra) {
  if (!extra || typeof extra !== 'object') return;
  for (const [field, key] of [['homes', 'home'], ['usernames', 'username'], ['names', 'hostname'], ['installs', 'root']]) if (typeof extra[key] === 'string') known[field].push(extra[key]);
}
function validMatches(matches, texts) {
  return Array.isArray(matches) && matches.length === texts.length && matches.every((ranges, i) => Array.isArray(ranges) && ranges.every(range => Array.isArray(range) && range.length === 2 && Number.isInteger(range[0]) && Number.isInteger(range[1]) && range[0] >= 0 && range[0] < range[1] && range[1] <= Buffer.byteLength(texts[i])));
}
function replaceRanges(value, ranges) {
  const input = Buffer.from(value), sorted = ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const pieces = []; let end = 0;
  for (let i = 0; i < sorted.length; i++) {
    let [start, stop] = sorted[i];
    while (i + 1 < sorted.length && sorted[i + 1][0] <= stop) stop = Math.max(stop, sorted[++i][1]);
    pieces.push(input.subarray(end, start), Buffer.from('[filtered secret]')); end = stop;
  }
  pieces.push(input.subarray(end)); return Buffer.concat(pieces).toString('utf8');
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
async function requestMachine(hub, entry, payload, timeout, options) {
  if (options.requestMachine) return options.requestMachine(entry.name, payload, timeout);
  const secret = await hub.client.secret(entry.machine);
  return requestJson(hub.client.url(entry.machine, '/v1/report-logs'), 'POST', { 'x-wheelchair-machine-secret': secret }, payload, timeout, true);
}
async function filterWithContext(hub, texts, ctx, opts = {}, config = {}) {
  const clean = texts.map(t => Buffer.byteLength(t) > MAX_TEXT ? '[too long, left out]' : t);
  const groups = batches(clean), ranges = clean.map(() => []), state = memory(hub), unchecked = [];
  await Promise.all(ctx.entries.map(async entry => {
    let failed = false;
    const now = opts.now || Date.now, started = now(), limit = opts.timeout ?? 3000;
    const skipped = config.skipRecentFailures && now() - (state.failures.get(entry.identity) ?? -Infinity) < 60000;
    if (skipped) failed = true;
    if (config.excluded?.has(entry.identity)) failed = true;
    for (const group of groups) {
      if (failed) break;
      const remaining = limit - (now() - started);
      if (remaining <= 0) { failed = true; break; }
      try {
        const result = await requestMachine(hub, entry, { texts: group.map(i => clean[i]) }, remaining, opts);
        if (result.status !== 200 || !validMatches(result.body?.matches, group.map(i => clean[i]))) { failed = true; break; }
        state.known.set(entry.identity, result.body.known);
        group.forEach((index, n) => ranges[index].push(...result.body.matches[n]));
      } catch { failed = true; }
    }
    if (failed) { unchecked.push(entry.number); if (!skipped) state.failures.set(entry.identity, now()); }
    else state.failures.delete(entry.identity);
    remember(ctx.known, state.known.get(entry.identity));
  }));
  const result = [];
  for (let i = 0; i < clean.length; i++) { result.push(filterText(replaceRanges(clean[i], ranges[i]), ctx.known)); await tick(); }
  return { texts: result, unchecked: unchecked.sort((a, b) => a - b) };
}
async function filterTexts(hub, texts, { origin, skipRecentFailures = false } = {}, options = {}) {
  const ctx = await context(hub, origin, options);
  return filterWithContext(hub, texts, ctx, options, { skipRecentFailures });
}
async function noteReport(hub, { note, retry, origin }, options = {}) {
  const result = await filterTexts(hub, [note], { origin, skipRecentFailures: !retry }, options);
  return { text: result.texts[0], unchecked: result.unchecked };
}
Object.assign(module.exports, { filterTexts, noteReport });
