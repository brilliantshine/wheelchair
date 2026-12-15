'use strict';

const path = require('node:path');
const crypto = require('node:crypto');
const { appError } = require('./state.js');
const settings = require('./settings.js');
const projectLead = require('./project-lead.js');
const { special } = require('./assistant.js');
const { containsCredential } = require('../pages/credential-guard.js');

const categories = new Set(['goal', 'decision', 'preference', 'working convention']);
const actions = new Set(['memory', 'memory-save', 'memory-correct']);
const isMemoryAction = action => actions.has(action);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const normalizedText = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const limit = (value, name, max) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw appError(400, `invalid ${name}`);
  return value.trim();
};
const field = (value, name, max) => {
  const text = limit(value, name, max);
  if (/[\r\n\t]/.test(text) || containsCredential(text)) throw appError(400, `invalid ${name}`);
  return text;
};

function memoryData(thread) {
  return thread._project_lead_memory || { entries: [], receipts: {} };
}

function assertEligible(hub, thread, value, canonical) {
  const refusal = projectLead.eligibility(thread, value, canonical, hub.removingProjects);
  if (refusal) throw appError(refusal.status, refusal.error);
}

async function admission(hub, thread) {
  if (!thread?.project_lead || thread.assistant || thread.archived || thread.handed_off) throw appError(404, 'project lead not found');
  if (projectLead.checkCurrent) return projectLead.checkCurrent(hub, thread);
  assertEligible(hub, thread, await settings.load(hub), await settings.canonicalMachine(hub, thread.machine));
}

async function sourceThread(hub, owner, id, registry, generation) {
  const source = await hub.state.thread(id);
  if (source.archived || source.handed_off || (special(source) && source.id !== owner.id)) throw appError(400, 'source is unavailable');
  const sourceKey = await projectLead.identity(hub, registry, source.machine, source.project);
  if (!sourceKey || sourceKey !== await projectLead.identity(hub, registry, owner.machine, owner.project)) throw appError(400, 'source is outside this project');
  if (source.id !== owner.id && generation.started_at) {
    const admitted = source.sourceGeneration === undefined
      ? isAfter(source.created_at, generation.started_at)
      : source.sourceGeneration === generation.generation;
    if (!admitted) throw appError(400, 'source predates this project');
  }
  return source;
}

const isAfter = (value, boundary) => Date.parse(value) > Date.parse(boundary);

function normalizeSource(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw appError(400, 'invalid source');
  if (value.type === 'conversation') {
    const thread_id = field(value.thread_id, 'source thread', 200);
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(thread_id)) throw appError(400, 'invalid source thread');
    return { type: 'conversation', thread_id, ...(value.message_id == null ? {} : { message_id: field(value.message_id, 'source message', 300) }) };
  }
  if (value.type === 'repo') {
    const rel = field(value.path, 'source path', 1024);
    if (path.posix.isAbsolute(rel) || path.win32.isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.includes('\\') || rel.split('/').some(part => !part || part === '.' || part === '..')) throw appError(400, 'invalid source path');
    return { type: 'repo', path: rel, ...(value.member == null ? {} : { member: field(value.member, 'source member', 100) }), ...(value.revision == null ? {} : { revision: field(value.revision, 'source revision', 200) }) };
  }
  throw appError(400, 'invalid source type');
}

function evidenceReader(hub, owner) {
  let context, policy;
  const threads = new Map();
  const messages = new Map();
  function clean(text) {
    policy ||= require('./project-lead-actions.js').projectPolicy(hub, owner);
    return policy.then(scope => scope.clean(text));
  }
  async function thread(id) {
    context ||= Promise.all([hub.machines(), projectLead.currentGeneration?.(hub, owner) ?? { generation: 0, started_at: null }]);
    const [registry, generation] = await context;
    if (!threads.has(id)) threads.set(id, sourceThread(hub, owner, id, registry, generation));
    return { source: await threads.get(id), generation };
  }
  async function visibleMessage(reference, { source, generation }, session) {
    if (!reference.message_id && !session) return null;
    if (!messages.has(source.id)) messages.set(source.id, require('./chat.js').visibleConversationItems(hub, source));
    const items = await messages.get(source.id);
    const { deliveredAt } = require('./chat-sent.js');
    const current = item => source.id !== owner.id || !generation.started_at || isAfter(deliveredAt(item), generation.started_at);
    const item = reference.message_id
      ? items.find(item => item.id === reference.message_id && ['human', 'assistant'].includes(item.type))
      : items.findLast(item => item.type === 'human' && item.id && (item.to || item.session) === session.name && current(item));
    if (typeof item?.text !== 'string' || !current(item)) return null;
    const fingerprint = hash(item.text);
    if (reference._message_fingerprint && reference._message_fingerprint !== fingerprint) return null;
    const text = await clean(item.text);
    if (!text || containsCredential(text)) return null;
    const excerpt = require('../pages/md.js').text(text).replace(/\s+/g, ' ').trim().slice(0, 300);
    return excerpt ? { excerpt, id: item.id, fingerprint, at: deliveredAt(item) || item.at } : null;
  }
  return { thread, visibleMessage, clean };
}

async function validateSource(hub, owner, value, evidence, session) {
  if (value.type === 'conversation') {
    const scoped = await evidence.thread(value.thread_id);
    const needsDeliveredMessage = scoped.source.id === owner.id && scoped.generation.started_at;
    if (!value.message_id && !needsDeliveredMessage) return value;
    const message = await evidence.visibleMessage(value, scoped, needsDeliveredMessage ? session : null);
    if (!message) throw appError(400, 'source message is unavailable');
    return { ...value, message_id: message.id, _message_fingerprint: message.fingerprint };
  }
  const multi = require('./multi-repo.js');
  if (multi.isMultiRepoKey(owner.project)) {
    const project = await settings.getMultiRepoProject(hub, multi.multiRepoId(owner.project));
    if (!value.member || !project?.repos.some(repo => repo.alias === value.member)) throw appError(400, 'invalid source member');
  } else if (value.member) throw appError(400, 'invalid source member');
  return value;
}

async function publicSource(source, evidence) {
  if (source.type === 'repo') return { label: `${source.member ? source.member + ': ' : ''}${source.path}${source.revision ? ' @ ' + source.revision : ''}` };
  const result = { label: 'Conversation', excerpt: null };
  try {
    const scoped = await evidence.thread(source.thread_id);
    result.href = `/wheelchair/app/thread?id=${encodeURIComponent(source.thread_id)}`;
    const title = await evidence.clean(scoped.source.title);
    if (scoped.source.project_lead) result.label = 'Project Lead conversation';
    else if (typeof title === 'string' && title.trim() && !containsCredential(title)) result.label = title.trim().slice(0, 160);
    const message = await evidence.visibleMessage(source, scoped);
    result.excerpt = message?.excerpt ?? null;
    if (message?.at && Number.isFinite(Date.parse(message.at))) result.at = message.at;
  } catch { /* Unavailable evidence has a label and a null excerpt. */ }
  return result;
}

async function projectEntry(entry, evidence) {
  const { id, category, text, revision, updated_at, correction } = entry;
  return { id, category, text, revision, updated_at, source: await publicSource(entry.source, evidence), ...(correction ? { correction } : {}) };
}

async function listing(hub, thread, query, cursor) {
  const terms = query == null || query === '' ? [] : normalizedText(limit(query, 'query', 500)).match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  const queryKey = [...new Set(terms)].sort().join(' ');
  let after = null;
  if (cursor != null) {
    if (typeof cursor !== 'string' || cursor.length > 2000 || !/^[a-zA-Z0-9_-]+$/.test(cursor)) throw appError(400, 'invalid cursor');
    try {
      const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString());
      if (typeof decoded.after !== 'string' || decoded.query !== queryKey) throw new Error();
      after = decoded.after;
    } catch { throw appError(400, 'invalid cursor'); }
  }
  const data = memoryData(thread);
  const index = after === null ? -1 : data.entries.findIndex(entry => entry.id === after);
  if (after !== null && index < 0) throw appError(400, 'invalid cursor');
  const matches = data.entries.slice(index + 1).filter(entry => {
    const content = normalizedText(`${entry.category} ${entry.text}`);
    return terms.every(term => content.includes(term));
  });
  const page = matches.slice(0, 50);
  const evidence = evidenceReader(hub, thread);
  const entries = await Promise.all(page.map(entry => projectEntry(entry, evidence)));
  const next_cursor = matches.length > page.length ? Buffer.from(JSON.stringify({ after: page.at(-1).id, query: queryKey })).toString('base64url') : null;
  return { ok: true, entries, next_cursor };
}

async function mutate(hub, thread, mode, payload, session, turn) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw appError(400, 'invalid memory input');
  const data = memoryData(thread);
  const text = limit(payload.text, 'text', 2000);
  if (containsCredential(text)) throw appError(400, 'memory text contains a credential');
  const key = mode === 'browser' ? null : hash(field(payload.request_id, 'request id', 200));
  let normalized;
  if (mode === 'save') {
    if (!categories.has(payload.category)) throw appError(400, 'invalid category');
    normalized = { category: payload.category, text, source: normalizeSource(payload.source) };
  } else {
    normalized = { id: field(payload.id, 'id', 200), revision: field(payload.revision, 'revision', 200), text };
  }
  const fingerprint = key && hash(JSON.stringify([mode, normalized]));
  if (key && Object.hasOwn(data.receipts, key)) {
    const receipt = data.receipts[key];
    if (receipt.fingerprint !== fingerprint) throw appError(409, 'request id already used');
    return { ok: true, id: receipt.id, revision: receipt.revision, replay: true, ...(receipt.duplicate ? { duplicate: true } : {}) };
  }
  const evidence = evidenceReader(hub, thread);
  let entry, duplicate = false;
  if (mode === 'save') {
    const source = await validateSource(hub, thread, normalized.source, evidence, session);
    const content = normalizedText(text);
    entry = data.entries.find(existing => normalizedText(existing.text) === content);
    duplicate = Boolean(entry);
    if (!entry) {
      const textHash = hash(content);
      if (data.entries.some(existing => existing._corrected_text_hashes?.includes(textHash))) throw appError(409, 'previously corrected memory cannot be restored by an agent save');
      entry = { id: crypto.randomUUID(), ...normalized, source, revision: crypto.randomUUID(), updated_at: new Date().toISOString() };
      data.entries.push(entry);
    }
  } else {
    entry = data.entries.find(existing => existing.id === normalized.id);
    if (!entry) throw appError(404, 'memory entry not found');
    if (entry.revision !== normalized.revision) throw appError(409, 'memory entry changed');
    if (mode === 'correct') await require('./project-memory-proof.js').correctionProof(hub, thread, session, normalized.text, turn);
    if (normalizedText(entry.text) !== normalizedText(text)) {
      const oldHash = hash(normalizedText(entry.text));
      entry._corrected_text_hashes = [...new Set([...(entry._corrected_text_hashes || []), oldHash])];
    }
    entry.text = text;
    entry.revision = crypto.randomUUID();
    entry.updated_at = new Date().toISOString();
    entry.correction = { by: 'you', at: entry.updated_at };
  }
  if (key) data.receipts[key] = { fingerprint, id: entry.id, revision: entry.revision, ...(duplicate ? { duplicate: true } : {}) };
  await admission(hub, thread);
  const canonical = await settings.canonicalMachine(hub, thread.machine);
  thread._project_lead_memory = data;
  await hub.save(thread, { shouldCommit: (value, previous) => {
    assertEligible(hub, thread, value, canonical);
    if (session) requireLiveCopy(previous, session.name);
    return true;
  } });
  return { ok: true, entry: await projectEntry(entry, evidence), ...(duplicate ? { duplicate: true } : {}) };
}

function withMemoryLock(hub, thread, operation) {
  return hub.withThread(thread.id, () => settings.withProjectDispatch(hub, thread.machine, thread.project, operation));
}

async function browser(hub, id, { query, input, method }) {
  const owner = await hub.state.thread(id);
  return withMemoryLock(hub, owner, async () => {
    const thread = await hub.state.thread(id);
    await admission(hub, thread);
    if (method === 'GET') return listing(hub, thread, query?.get('query'), query?.get('cursor'));
    if (method === 'PATCH') return mutate(hub, thread, 'browser', input);
    throw appError(405, 'method not allowed');
  });
}

function requireLiveCopy(thread, name) {
  const lead = (thread?.sessions || []).find(session => session.name === name && session.role === 'lead' && session.live === true);
  const active = thread?.active_lead || thread?.sessions?.filter(session => session.role === 'lead' && session.live && !session.succession_candidate && !session.superseded_at).at(-1)?.name;
  const copy = lead?.worktree || ((lead?.status === 'ready' || lead?.ready || lead?.launch_confirmed) ? thread?.worktree : null);
  const basename = typeof copy === 'string' ? copy.replace(/\\/g, '/').replace(/\/+$/, '').split('/').at(-1) : '';
  if (!lead || active !== name || thread.stop_pending || lead.retired_unadmitted || require('./succession.js').blocksDelivery(thread, lead)
    || lead.ready === false || (lead.status != null && lead.status !== 'ready') || basename !== `project-lead-${thread.id}`) {
    throw appError(403, 'only the current ready project lead with its project copy may do that');
  }
  return lead;
}

async function admittedAgent(hub, id, name, machine) {
  const thread = await hub.state.thread(id);
  await admission(hub, thread);
  const lead = requireLiveCopy(thread, name);
  const registry = await hub.machines();
  const canonical = await settings.canonicalMachine(hub, thread.machine, registry);
  if ((machine !== undefined && (typeof machine !== 'string' || !machine.trim() || await settings.canonicalMachine(hub, machine, registry) !== canonical))
      || (lead.machine && await settings.canonicalMachine(hub, lead.machine, registry) !== canonical)) {
    throw appError(403, 'session machine does not match');
  }
  return { thread, lead };
}

async function agent(hub, id, input, machine) {
  const owner = await hub.state.thread(id);
  return withMemoryLock(hub, owner, async () => {
    const { thread, lead } = await admittedAgent(hub, id, input.calling_session, machine ?? null);
    if (input.action === 'memory') return listing(hub, thread, input.query, input.cursor);
    const delivery = require('./project-follow-delivery.js');
    const fenced = typeof delivery?.followTurnScope === 'function'
      ? delivery.followTurnScope(thread, input.calling_session, input.follow_update_submit_id).fenced
      : require('./project-follow.js').isBoundUpdateSession(thread, input.calling_session);
    if (fenced) {
      throw appError(403, 'follow update turns are read-only');
    }
    if (!isMemoryAction(input.action)) throw appError(400, 'unsupported memory action');
    return mutate(hub, thread, input.action === 'memory-save' ? 'save' : 'correct', input.payload, lead, input._memory_turn);
  });
}

module.exports = { browser, agent, isMemoryAction, admittedAgent, requireLiveCopy };
