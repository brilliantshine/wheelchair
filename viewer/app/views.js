'use strict';
const { primaryRepo } = require('./multi-repo.js');

// Spec "Feature status" and "Views": Features and Sessions response data.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { special, visible } = require('./assistant.js');
const { collectNeeds, resolveThreadStatus } = require('./status.js');
const remotePlan = require('./remote-plan.js');

const execFileAsync = promisify(execFile);

const STATUS_GROUP = {
  planning: 'planning',
  'ready-for-review': 'review',
  approved: 'ready',
  implementing: 'building',
  verifying: 'verifying',
  done: 'done',
};

async function features(hub) {
  const output = {
    idea: [],
    planning: [],
    review: [],
    ready: [],
    building: [],
    verifying: [],
    done: [],
    verified: [],
    merged: [],
    needs: [],
  };
  // Read-only snapshot: no thread lock, so a thread busy starting a session (up to a minute)
  // does not hold up every page that asks for this list. A thread is locked only to record a
  // slug or status that changed, and then re-read under the lock so no concurrent write is lost.
  let threads = (await visible(hub, await hub.pollingThreads())).filter(thread => !thread.archived);
  if (threads.some(thread => thread._proposal)) {
    const children = require('./follow-up-children.js');
    const publication = await children.snapshot(hub);
    threads = threads.filter(thread => children.visible(publication, thread));
  }
  const rows = await Promise.all(threads.map(async (listed) => {
    let thread = listed;
    const needs = collectNeeds(thread);
    if (await remotePlan.isRemote(hub, thread)) remotePlan.refresh(hub, thread);
    thread = await noticePlan(hub, thread);
    if (special(thread)) return { needs };
    if (thread.stub && !thread.sessions.length) return { needs };
    if (!thread.slug && !thread.round) return { needs };
    const planStatus = await currentStatus(hub, thread, { list: true });
    const resolved = resolveThreadStatus(thread, planStatus);
    const group = resolved.group || 'idea';
    return { needs, group, row: { id: thread.id, project: thread.project, slug: thread.slug, status: resolved.key || 'idea', label: resolved.label || 'Idea', plan_status: planStatus || null, ...require('./rounds.js').labels(thread) } };
  }));
  for (const { needs, group, row } of rows) {
    output.needs.push(...needs);
    if (row) output[group].push(row);
  }
  return output;
}

async function noticePlan(hub, thread) {
  if (!special(thread) && !thread.target_pr && !thread.slug && primaryRepo(thread).worktree && !await remotePlan.isRemote(hub, thread)) {
    const names = await newPlanDirectories(primaryRepo(thread).worktree, primaryRepo(thread).default_branch || 'main');
    const slug = require('./rounds.js').ownSlug(thread, names);
    if (slug) { thread = { ...thread }; await recordSlug(hub, thread, slug, { list: true }); }
  }
  return thread;
}

async function recordSlug(hub, snapshot, slug, { returnRecord = false, lean = true, list = returnRecord } = {}) {
  const expectedWorktree = primaryRepo(snapshot).worktree;
  const rounds = require('./rounds.js');
  const expectedRound = rounds.number(snapshot);
  const expectedBranch = snapshot.branch;
  const id = snapshot.id;
  const persist = async (capture) => {
    const thread = await hub.thread(id);
    const matches = !thread.target_pr && expectedWorktree && primaryRepo(thread).worktree === expectedWorktree && rounds.number(thread) === expectedRound && thread.branch === expectedBranch && Boolean(rounds.ownSlug(thread, [slug]));
    if (matches && !thread.slug) {
      thread.slug = slug;
      await hub.save(thread);
      if (hub.registerPlan) await hub.registerPlan(path.join(primaryRepo(thread).worktree, 'docs', 'plans', slug));
    }
    if (!capture) return null;
    return { slug: matches ? thread.slug || null : null, record: returnRecord ? (lean ? require('./polling.js').projectThread(thread) : thread) : null };
  };
  const update = capture => list ? hub.state.withListUpdate(() => persist(capture)) : persist(capture);
  const publishSlug = saved => {
    if (saved.slug) snapshot.slug = saved.slug;
    else delete snapshot.slug;
  };
  snapshot.slug = slug;
  if (hub.isThreadLocked?.(id)) {
    const deferred = list ? () => update(false) : () => update(true).then(publishSlug);
    if (hub.scheduleBackground) hub.scheduleBackground(`slug:${id}`, id, deferred);
    else hub.withThread(id, deferred).catch(() => {});
    return returnRecord ? { persisted: false, record: null } : false;
  }
  const saved = await hub.withThread(id, () => update(true));
  publishSlug(saved);
  return returnRecord ? { persisted: true, record: saved.record } : true;
}

// A thread's worktree is a full checkout, so docs/plans/ already holds every earlier plan. The
// thread's own plan is the one directory under docs/plans/ that this branch created: files added
// since the merge base, or new files in the worktree, under a directory the merge base does not
// have (Spec "Branches and checkouts": the plan is written on the thread's branch). Editing or
// adding a file in an earlier plan's directory never claims that plan.
async function newPlanDirectories(worktree, defaultBranch = 'main') {
  const names = new Set();
  const take = (output) => {
    for (const line of output.split('\n')) {
      const match = line.match(/docs\/plans\/([^/]+)\//);
      if (match) names.add(match[1]);
    }
  };
  const base = await execFileAsync('git', ['-C', worktree, 'merge-base', 'HEAD', `origin/${defaultBranch}`])
    .then((result) => result.stdout.trim())
    .catch(() => execFileAsync('git', ['-C', worktree, 'rev-parse', 'HEAD']).then((result) => result.stdout.trim()))
    .catch(() => null);
  if (base) {
    await execFileAsync('git', ['-C', worktree, 'diff', '--name-only', '--diff-filter=A', base, '--', 'docs/plans'])
      .then((result) => take(result.stdout)).catch(() => {});
  }
  await execFileAsync('git', ['-C', worktree, 'status', '--porcelain', '--untracked-files=all', '--', 'docs/plans'])
    .then((result) => take(result.stdout)).catch(() => {});
  if (!base || !names.size) return [...names];
  const existing = await execFileAsync('git', ['-C', worktree, 'ls-tree', '--name-only', base, 'docs/plans/'])
    .then((result) => new Set(result.stdout.split('\n').map((line) => line.trim().split('/').pop()).filter(Boolean)))
    .catch(() => null);
  if (!existing) return [];
  return [...names].filter((name) => !existing.has(name));
}

// Archiving usually removes the worktree, and then git checks only fail; skipping them keeps
// the thread list, which every page polls, from spawning git for each one on every poll. A
// worktree the archive failed to remove is still searched.
async function discoverSlug(thread, hub) {
  if (special(thread) || thread.target_pr || thread.slug || !primaryRepo(thread).worktree) return null;
  if (hub && await require('./remote-plan.js').isRemote(hub, thread)) return null;
  if (thread.archived && await fs.stat(primaryRepo(thread).worktree).then(() => false, (error) => error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null;
  const names = await newPlanDirectories(primaryRepo(thread).worktree, primaryRepo(thread).default_branch || 'main');
  return require('./rounds.js').ownSlug(thread, names);
}

async function findSlug(hub, thread) {
  const slug = await discoverSlug(thread, hub);
  if (!slug) return;
  thread.slug = slug;
  await hub.save(thread);
  if (hub.registerPlan) await hub.registerPlan(path.join(primaryRepo(thread).worktree, 'docs', 'plans', thread.slug));
}

async function readStatus(thread, { isRemote = false } = {}) {
  if (isRemote) return thread.last_status || null;
  const repo = primaryRepo(thread);
  if (thread.archived && thread.slug && thread.last_status === undefined && thread.branch) {
    const repoPath = repo.path || thread.repo || thread.project;
    if (!repoPath) return '';
    const contents = await execFileAsync('git', ['-C', repoPath, 'show', `${thread.branch}:docs/plans/${thread.slug}/PLAN.md`])
      .then(result => result.stdout).catch(() => '');
    return contents.match(/^status:\s*([^\s#]+)/m)?.[1] || '';
  }
  if (!repo.worktree || !thread.slug) return thread.last_status;
  const file = path.join(repo.worktree, 'docs', 'plans', thread.slug, 'PLAN.md');
  const contents = await fs.readFile(file, 'utf8').catch(() => '');
  return contents.match(/^status:\s*([^\s#]+)/m)?.[1] || thread.last_status;
}

// Caller already holds the thread lock; frozen snapshots must never be mutated.
async function readStatusLocked(hub, thread, { mutable = false } = {}) {
  const remote = await remotePlan.isRemote(hub, thread);
  if (!remote && !mutable && thread.archived && thread.slug && thread.last_status === undefined && thread.branch) {
    const record = await hub.thread(thread.id);
    if (!record.slug) return record.last_status || null;
    const fresh = await readStatus({ ...record, slug: record.slug || thread.slug });
    if (fresh !== record.last_status) { record.last_status = fresh; await hub.save(record); }
    return fresh || null;
  }
  const status = await readStatus(thread, { isRemote: remote });
  if (remote || status === thread.last_status) return status || null;
  if (mutable) { thread.last_status = status; return status || null; }
  const record = await hub.thread(thread.id);
  if (!record.slug) return record.last_status || null;
  const fresh = await readStatus({ ...record, slug: record.slug || thread.slug }, { isRemote: false });
  if (fresh !== record.last_status) { record.last_status = fresh; await hub.save(record); }
  return fresh || null;
}

function persistListStatus(hub, id) {
  return hub.state.withListUpdate(async () => {
    const record = await hub.thread(id);
    if (!record.slug) return record.last_status || null;
    const previous = record.last_status;
    const fresh = await readStatusLocked(hub, record, { mutable: true });
    if (record.last_status !== previous) await hub.save(record);
    return fresh;
  });
}

async function currentStatus(hub, snapshot, { list = false } = {}) {
  const remote = await remotePlan.isRemote(hub, snapshot);
  const status = await readStatus(snapshot, { isRemote: remote });
  if (remote || status === snapshot.last_status) return status || null;
  const id = snapshot.id;
  // A deferred list update keeps only the ID and loads current data after locking.
  const persist = list ? persistListStatus.bind(null, hub, id) : readStatusLocked.bind(null, hub, snapshot);
  if (hub.isThreadLocked?.(id)) {
    if (hub.scheduleBackground) hub.scheduleBackground(`status:${id}`, id, persist);
    else hub.withThread(id, persist).catch(() => {});
    return status || null;
  }
  return hub.withThread(id, persist);
}

function addNeeds(needs, thread) {
  needs.push(...collectNeeds(thread));
}

async function sessions(hub) {
  const groups = [];
  const allThreads = await hub.pollingThreads();
  const publication = await require('./follow-up-children.js').snapshot(hub);
  const visibleThreads = (await visible(hub, allThreads)).filter(t => require('./follow-up-children.js').visible(publication, t));
  const hiddenSessions = new Set(allThreads.filter((t) => !visibleThreads.some((v) => v.id === t.id)).flatMap((t) => t.sessions.map((s) => s.name)));
  const registry = await hub.machines();
  const hubEntry = await hub.state.resolveMachine(registry, 'hub');
  for (const [machine] of Object.entries(registry)) {
    const isHub = !!hubEntry && registry[machine] === hubEntry;
    try {
      const listed = await hub.call(machine, '/v1/sessions', 'GET');
      groups.push({
        machine,
        hub: isHub,
        reachable: true,
        last_seen: hub.machineSeen(machine),
        // Other tmux sessions on the machine arrive as { name, managed: false }: listed, read-only.
        sessions: listed.filter((item) => !hiddenSessions.has(item.name)).map((item) => {
          if (item.managed === false) return { name: item.name, managed: false };
          const { token, ...publicItem } = item;
          return publicItem;
        }),
      });
    } catch {
      const recorded = visibleThreads.flatMap((thread) => (
        (thread.machine === machine || (isHub && thread.machine === 'hub'))
          ? thread.sessions.filter((session) => session.live).map((session) => {
            return { ...session, state: 'unreachable' };
          })
          : []
      ));
      groups.push({ machine, hub: isHub, reachable: false, last_seen: hub.machineSeen(machine), sessions: recorded });
    }
  }
  return groups;
}

async function findSessionMachine(hub, name) {
  const groups = await sessions(hub);
  const group = groups.find((item) => item.sessions.some((session) => session.name === name));
  return group?.machine || null;
}

module.exports = { noticePlan, recordSlug, readStatus, readStatusLocked, currentStatus, STATUS_GROUP, addNeeds, features, findSessionMachine, findSlug, discoverSlug, newPlanDirectories, sessions };
