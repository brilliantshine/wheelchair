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
