'use strict';
const { branchField } = require('./branch-name.js');
const { primaryRepo } = require('./multi-repo.js');
const { appError } = require('./state.js');
const documents = require('./documents.js');
const rounds = require('./rounds.js');
const caches = new WeakMap();
function state(hub) { if (!caches.has(hub)) caches.set(hub, { files: new Map(), attempts: new Map(), flight: new Set() }); return caches.get(hub); }
async function isRemote(hub, thread) {
  if (!thread.machine || thread.machine === 'hub' || !hub?.state?.machines) return false;
  const registry = await hub.state.machines();
  const remote = await hub.state.resolveMachine(registry, thread.machine);
  const local = await hub.state.resolveMachine(registry, 'hub');
  return !(remote && local && remote === local);
}
function fileKey(thread) { return JSON.stringify([thread.id, rounds.number(thread), thread.branch, thread.slug]); }
function cached(hub, thread) { return state(hub).files.get(fileKey(thread)) || []; }
async function call(hub, thread, action, extra = {}) {
  const input = { thread_id: thread.id, ...branchField(thread), project: primaryRepo(thread).path, default_branch: primaryRepo(thread).default_branch || 'main', action, ...extra };
  let timer;
  try { return await Promise.race([hub.client.call(thread.machine, '/v1/plan-files', 'POST', input, 10000), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('machine timeout')), 10000); })]); }
  finally { clearTimeout(timer); }
}
// The current round's plan among those the machine found; an older machine names one at most.
async function discover(hub, thread) {
  const found = await call(hub, thread, 'discover');
  const slug = rounds.ownSlug(thread, Array.isArray(found?.slugs) ? found.slugs : [found?.slug]);
  return documents.validSlug(slug) ? slug : null;
}
async function read(hub, thread, file) {
  try { return (await call(hub, thread, 'read', { slug: thread.slug, file })).content; }
  catch (error) { if (error.status === 400 || error.status === 404) throw appError(404, 'document not found'); throw appError(502, `Couldn't reach ${thread.machine}`); }
}
function refresh(hub, snapshot) {
  if (snapshot.target_pr) return;
  const roundNumber = rounds.number(snapshot);
  snapshot = { id: snapshot.id, rounds: snapshot.rounds, branch: snapshot.branch, machine: snapshot.machine, project: snapshot.project, slug: snapshot.slug, default_branch: snapshot.default_branch, target_pr: snapshot.target_pr, multi_repo: snapshot.multi_repo };
  const repo = primaryRepo(snapshot);
  const expectedPath = repo.path, expectedBranch = repo.default_branch || 'main';
  const s = state(hub), now = Date.now(), key = JSON.stringify([snapshot.id, roundNumber, snapshot.branch]);
  if (s.flight.has(key) || (s.attempts.has(key) && now - s.attempts.get(key) < 30000)) return;
  s.flight.add(key); s.attempts.set(key, now);
  const promise = (async () => {
    if (!await isRemote(hub, snapshot)) return;
    let slug = snapshot.slug;
    if (!slug) slug = await discover(hub, snapshot);
    if (!documents.validSlug(slug)) return;
    const result = await call(hub, snapshot, 'list', { slug });
    await hub.withThread(snapshot.id, async () => {
      const matches = current => rounds.number(current) === roundNumber && Boolean(rounds.ownSlug(current, [slug])) && !current.target_pr && current.branch === snapshot.branch && current.machine === snapshot.machine && current.project === snapshot.project && current.slug === snapshot.slug && current.default_branch === snapshot.default_branch && primaryRepo(current).path === expectedPath && (primaryRepo(current).default_branch || 'main') === expectedBranch;
      const current = await hub.pollingThread(snapshot.id);
      if (!matches(current)) return;
      const changed = !current.slug || (result.status != null && current.last_status !== result.status);
      if (changed) {
        const saved = await hub.state.withListUpdate(async () => {
          const thread = await hub.thread(snapshot.id);
          if (!matches(thread)) return false;
          if (!thread.slug) thread.slug = slug;
          if (result.status != null) thread.last_status = result.status;
          await hub.save(thread);
          return true;
        });
        if (!saved) return;
      }
      state(hub).files.set(fileKey({ ...current, slug }), Array.isArray(result.files) ? documents.FILES.filter((f) => result.files.includes(f)) : []);
    });
  })().catch(() => {}).finally(() => { s.flight.delete(key); hub.remotePlanPromises?.delete(promise); });
  hub.remotePlanPromises?.add(promise);
}
module.exports = { isRemote, cached, call, discover, read, refresh };
