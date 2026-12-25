'use strict';
const crypto = require('node:crypto');
const path = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { appError } = require('./state.js');
const { primaryRepo, isMultiRepoThread } = require('./multi-repo.js');
const { validSlug } = require('./documents.js');
const { resolveCard } = require('./mockup-files.js');
const rounds = require('./rounds.js');
const { frozen } = require('./handoff.js');

const digest = content => crypto.createHash('sha256').update(content).digest('hex');
const safeName = name => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) && !name.includes('..');
const dimension = n => Number.isInteger(n) && n >= 200 && n <= 2560;
const REF_FIELDS = new Set(['id', 'artifact', 'graph', 'plan', 'directory', 'name', 'file', 'width', 'height', 'unavailable']);
const missing = () => appError(404, 'comparison mockup unavailable');
const retry = () => appError(503, 'comparison mockup temporarily unavailable');
const unavailable = () => ({ availability: 'unavailable', reason: 'Mockup unavailable' });
const refuse = () => appError(422, 'invalid comparison mockup reference');
const fileFor = card => `docs/plans/${card.plan}/${card.kind === 'artifact' ? `artifacts/${card.artifact}` : `graphs/${card.graph}`}.html`;

function cardIdentity(card) {
  const nameKey = card.kind === 'artifact' ? 'artifact' : 'graph';
  return { id: card.id, kind: card.kind, format: card.format, plan: card.plan, [nameKey]: card[nameKey], width: card.width, height: card.height };
}

function validCard(card) {
  return ['artifact', 'diagram'].includes(card.kind) && card.format === 'mockup'
    && validSlug(card.plan) && safeName(card.kind === 'artifact' ? card.artifact : card.graph)
    && dimension(card.width) && dimension(card.height);
}

function hasAssertedConflict(ref, card) {
  const artifact = card.kind === 'artifact';
  const expected = { plan: card.plan, directory: artifact ? 'artifacts' : 'graphs', name: artifact ? card.artifact : card.graph,
    artifact: card.artifact, graph: card.graph, width: card.width, height: card.height, file: fileFor(card) };
  return Object.entries(expected).some(([key, value]) => Object.hasOwn(ref, key) && ref[key] !== value);
}

function legacyCard(ref, plan) {
  if (!validSlug(plan) || Object.hasOwn(ref, 'artifact') === Object.hasOwn(ref, 'graph')) throw refuse();
  const artifact = Object.hasOwn(ref, 'artifact');
  const key = artifact ? 'artifact' : 'graph';
  const dir = artifact ? 'artifacts' : 'graphs';
  const input = ref[key];
  if (typeof input !== 'string') throw refuse();
  const explicit = input.match(/^(?:docs\/plans\/([^/]+)\/)?(artifacts|graphs)\/([^/]+)\.html$/);
  if (explicit && ((explicit[1] && explicit[1] !== plan) || explicit[2] !== dir)) throw refuse();
  const name = explicit ? explicit[3] : input.replace(/\.html$/, '');
  const card = { kind: artifact ? 'artifact' : 'diagram', format: 'mockup', plan, [key]: name, width: ref.width, height: ref.height };
  if (!validCard(card) || hasAssertedConflict({ ...ref, [key]: name }, card)) throw refuse();
  return { card, fallback: !artifact && !explicit && !['plan', 'directory', 'name', 'file'].some(key => Object.hasOwn(ref, key)) };
}

function checkBinding(thread, binding) {
  if (!binding?.card || !binding.context || binding.context.id !== thread.id || !validCard(binding.card)) return false;
  if (!binding.card.id) return true;
  const member = (thread.cards || []).find(card => card.id === binding.card.id);
  return Boolean(member && !member.retracted_at && !member.replaced && isDeepStrictEqual(cardIdentity(member), binding.card));
}

function matchingMockup(thread, mockup) {
  const binding = mockup?.privateBinding;
  return checkBinding(thread, binding) && mockup.member === binding.card.id && mockup.file === fileFor(binding.card)
    && mockup.width === binding.card.width && mockup.height === binding.card.height
    && (mockup.availability === 'available' ? /^[0-9a-f]{64}$/.test(binding.digest) : mockup.availability === 'retryable' && !binding.digest);
}

// Prepare outside the publication lock. The caller supplies the already trusted
// primary plan, alias and commit, and normalizes member_id to id. A 422 refuses
// the pair only. verifyPrepared is the synchronous check at publication.
async function prepare(hub, thread, ref, { primaryCommit, primaryPlan = thread.slug, primaryAlias } = {}) {
  if (!ref || typeof ref !== 'object' || Array.isArray(ref) || Object.keys(ref).some(key => !REF_FIELDS.has(key))) throw refuse();
  if (Object.hasOwn(ref, 'unavailable')) {
    if (Object.keys(ref).length !== 1 || typeof ref.unavailable !== 'string' || !ref.unavailable.trim()) throw refuse();
    if (ref.unavailable === 'invalid mockup reference') throw refuse();
    return unavailable();
  }
  let card;
  let fallback = false;
  if (Object.hasOwn(ref, 'id')) {
    if (typeof ref.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(ref.id)) throw refuse();
    const member = (thread.cards || []).find(card => card.id === ref.id);
    if (!member) {
      if (hub.allThreads && (await hub.allThreads()).some(t => t.id !== thread.id && t.cards?.some(card => card.id === ref.id))) throw refuse();
      return unavailable();
    }
    if (!validCard(member) || (thread.round && member.plan !== primaryPlan) || hasAssertedConflict(ref, member)) throw refuse();
    if (member.retracted_at || member.replaced) return unavailable();
    card = cardIdentity(member);
  } else {
    ({ card, fallback } = legacyCard(ref, primaryPlan));
  }
  const repo = primaryRepo(thread);
  if ((isMultiRepoThread(thread) && repo.alias !== thread.multi_repo.primary)
    || (primaryAlias !== undefined && primaryAlias !== repo.alias)) throw refuse();
  const commit = primaryCommit ?? (!isMultiRepoThread(thread) ? thread.checkout_sha : null);
  if (commit != null && !/^[0-9a-f]{40}$/.test(commit)) throw refuse();
  if (typeof repo.path !== 'string' || !path.isAbsolute(repo.path) || (!commit && (typeof repo.worktree !== 'string' || !path.isAbsolute(repo.worktree)))) return unavailable();
  const context = { id: thread.id, machine: thread.machine, project: repo.path, worktree: commit ? null : repo.worktree,
    default_branch: repo.default_branch ?? null, checkout_sha: commit ?? null };
  const binding = { card, context, alias: repo.alias };
  let readResult;
  try {
    readResult = await resolveCard(hub, context, card, { exact: true });
  } catch (error) {
    if (error.unsafe) throw refuse();
    if (error.absent && !fallback) return unavailable();
    if (error.absent) {
      const artifact = { kind: 'artifact', format: 'mockup', plan: card.plan, artifact: card.graph, width: card.width, height: card.height };
      try {
        readResult = await resolveCard(hub, context, artifact, { exact: true });
        binding.card = card = artifact;
      } catch (fallbackError) {
        if (fallbackError.status !== 502) return unavailable();
      }
    } else if (error.status !== 502) return unavailable();
  }
  if (readResult) binding.digest = digest(readResult.content);
  return {
    ...(card.id ? { member: card.id } : {}), file: fileFor(card), width: card.width, height: card.height,
    ...(readResult ? { availability: 'available' } : { availability: 'retryable', reason: 'Mockup temporarily unavailable' }),
    privateBinding: binding,
  };
}

function verifyPrepared(thread, prepared) {
  if (prepared?.availability === 'unavailable' && !prepared.privateBinding) return unavailable();
  if (!matchingMockup(thread, prepared)) return null;
  const { context, alias } = prepared.privateBinding;
  const repo = primaryRepo(thread);
  if (context.machine !== thread.machine || context.project !== repo.path || alias !== repo.alias
    || (context.worktree && context.worktree !== repo.worktree)) return null;
  return prepared;
}

const sinceImport = (thread, at) => !Number.isFinite(Date.parse(thread.imported?.at)) || Date.parse(at) >= Date.parse(thread.imported.at);
function activeGroup(thread, group) {
  const run = group.local_run_id ?? thread.comparison_receipts?.find(row => row.receipt?.group_id === group.id)?.local_run_id;
  return !group.retracted_at && !group.replaced && sinceImport(thread, group.shared_at)
    && (run === undefined || run === thread.local_run_id || rounds.earlier(thread).some(r => r.local_run_id === run));
}

function bindingFor(thread, groupId, entryId) {
  const group = thread.comparison_groups?.find(g => g.id === groupId);
  const entry = group && activeGroup(thread, group) && group.entries?.find(e => e.id === entryId);
  const mockup = entry && !entry.retracted_at && !entry.replaced && entry.mockup;
  if (!matchingMockup(thread, mockup)) throw missing();
  return mockup;
}

async function read(hub, id, groupId, entryId) {
  const thread = await hub.threadSnapshot(id);
  const mockup = bindingFor(thread, groupId, entryId);
  const binding = mockup.privateBinding;
  const pending = mockup.availability === 'retryable';
  if (pending && (thread.archived || frozen(hub, thread))) throw missing();
  let member;
  try { member = await resolveCard(hub, binding.context, binding.card, { exact: true }); }
  catch (error) { throw error.status === 502 ? retry() : missing(); }
  const observed = digest(member.content);
  if (!pending) {
    const current = bindingFor(await hub.threadSnapshot(id), groupId, entryId);
    if (!isDeepStrictEqual(current.privateBinding, binding) || observed !== binding.digest) throw missing();
    return member;
  }
  // An in-flight read cannot pin bytes for an entry that was closed, advanced,
  // withdrawn or already pinned to a different source while I/O was pending.
  await hub.withThread(id, async () => {
    const current = await hub.thread(id);
    const saved = bindingFor(current, groupId, entryId);
    const { digest: pinned, ...savedSource } = saved.privateBinding;
    if (current.archived || frozen(hub, current) || !isDeepStrictEqual(savedSource, binding)) throw missing();
    if (pinned) {
      if (pinned !== observed) throw missing();
      return;
    }
    const next = structuredClone(current);
    const entry = next.comparison_groups.find(g => g.id === groupId).entries.find(e => e.id === entryId);
    entry.mockup = { ...saved, availability: 'available', privateBinding: { ...binding, digest: observed } };
    delete entry.mockup.reason;
    await hub.save(next);
  });
  return member;
}

const reservedUpload = file => /^(?:0-)?(?:\.?wc-comparison-|\.?comparison-staging(?:[.-]|$))/i.test(file);
function canReadUpload(thread, file) {
  if (!/^0-wc-comparison-[A-Za-z0-9_-]+\.(?:png|jpe?g|gif|webp)$/i.test(file)) return false;
  return (thread.cards || []).some(card => {
    if (card.kind !== 'image' || typeof card.id !== 'string' || card.file !== file || !card._comparison_group || card.retracted_at || card.replaced || !sinceImport(thread, card.created_at || card.at)) return false;
    if (thread.archived) return thread.kept_files?.includes(file) === true;
    const group = thread.comparison_groups?.find(g => g.id === card._comparison_group);
    return Boolean(group && activeGroup(thread, group) && group.entries?.some(e =>
      !e.retracted_at && !e.replaced && e.built?.availability === 'available' && e.built.card === card.id));
  });
}

module.exports = { prepare, verifyPrepared, read, reservedUpload, canReadUpload };
