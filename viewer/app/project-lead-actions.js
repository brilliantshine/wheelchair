'use strict';

const { performance } = require('node:perf_hooks');
const { appError, normalizeProjectPath } = require('./state.js');
const projectLead = require('./project-lead.js');
const settings = require('./settings.js');
const { currentLiveLead } = require('./lead-recipient.js');
const { special } = require('./assistant.js');

// A URL prefix is not a match when the next character continues the URL.
function containsTrimmedUrl(text, url) {
  let index = text.indexOf(url);
  while (index !== -1) {
    const rest = text.slice(index + url.length);
    if (!/^(?:[a-z0-9\/_?#=&%\-]|\.[a-z0-9])/i.test(rest)) return true;
    index = text.indexOf(url, index + 1);
  }
  return false;
}

const isPathLike = (value) => typeof value === 'string' && /^(?:\/|[A-Za-z]:[\\/])/.test(value);
// Same trailing-slash rule as project identity, plus a trailing backslash on Windows-style paths for matching.
const matchPath = (value) => normalizeProjectPath(value).replace(/(?<=.)\\+$/, '');
const isRootPath = (value) => value === '/' || /^[A-Za-z]:$/.test(value);
// Characters that can continue a path component (a leading dot also marks a relative path). Slashes, whitespace, quotes, brackets and
// sentence punctuation do not, so Markdown and prose around a path end it.
const NAME_BEFORE = /(?:[\p{L}\p{N}\p{M}_+@~.-])$/u;
const NAME_AFTER = /^[\p{L}\p{N}\p{M}_+@~-]/u;
// A path ends at a component boundary, not inside a longer name. A dot continues the name only before another name character.
function pathEndsAt(text, end) {
  if (end >= text.length) return true;
  const rest = text.slice(end, end + 4);
  return !(NAME_AFTER.test(rest) || (rest[0] === '.' && NAME_AFTER.test(rest.slice(1))));
}
const pathStartsAt = (text, index) => index === 0 || !NAME_BEFORE.test(text.slice(Math.max(0, index - 2), index));

// GitHub pull request links compare by host, owner, repo and number.
const GITHUB_PR = /https?:\/\/(?:www\.)?github\.com\/([^\/\s?#()<>\[\]"']+)\/([^\/\s?#()<>\[\]"']+)\/pull\/(\d+)/gi;
function githubPrKeys(text) {
  const keys = [];
  for (const match of text.matchAll(GITHUB_PR)) {
    const rest = text.slice(match.index + match[0].length);
    if (/^(?:[A-Za-z0-9_%\-]|\.[A-Za-z0-9])/.test(rest)) continue;
    keys.push(`${match[1]}/${match[2]}#${match[3].replace(/^0+(?=\d)/, '')}`.toLowerCase());
  }
  return keys;
}

async function authenticateExtendedSource(hub, threads, input, machine) {
  const source = threads.find((thread) => {
    if (!thread.project_lead || thread.assistant) return false;
    const lead = currentLiveLead(thread);
    return Boolean(lead && !lead.retired_unadmitted && !['waiting', 'pending'].includes(lead.status) && lead.name === input.calling_session);
  });
  if (source && await projectLead.deleted(hub, source.project)) throw appError(422, 'this multi-repo project was deleted');
  if (!await projectLead.isOn(hub)) throw Object.assign(appError(403, 'project leads are off'), { keepPending: true });
  if (!source) throw Object.assign(appError(403, 'only a project lead may do that'), { keepPending: true });
  const registry = await hub.machines();
  const canonical = await settings.canonicalMachine(hub, source.machine, registry);
  if (!machine || typeof machine !== 'string') throw appError(403, 'machine identity required');
  if (canonical !== machine) throw appError(403, 'session machine does not match');
  require('./handoff.js').refuseFrozen(hub, source);
  const archiveConfirmed = require('./archive-confirmed.js');
  if (source.archived || archiveConfirmed.closed(source) || await archiveConfirmed.closedNow(hub, source.id)) {
    throw appError(409, 'this thread is archived');
  }
  if (source.stop_pending) throw Object.assign(appError(409, 'project lead is stopping'), { keepPending: true });
  const settingsValue = await settings.load(hub);
  if (hub.removingProjects?.has(settings.projectKey(canonical, source.project))) throw appError(409, 'This project is being removed');
  if (settings.isDisconnected(settingsValue, canonical, source.project)) throw appError(409, 'this project is disconnected');
  await projectLead.checkCurrent(hub, source);
  if (resolveFollowScope(source, input.calling_session, input.follow_update_submit_id).fenced) {
    throw appError(403, 'follow update turns are read-only');
  }
  return { source, registry, canonical };
}

async function dispatch(hub, input, machine, deps = {}) {
  const threads = await hub.allThreads();
  const isHandoffMessage = input.action === 'message' && (input.operation_key !== undefined || input.attachment_refs !== undefined);
  const isExtendedAction = isHandoffMessage || ['attachments', 'handoffs'].includes(input.action);
  if (isExtendedAction) {
    const { source, registry } = await authenticateExtendedSource(hub, threads, input, machine);
    const attachmentHistory = () => deps.attachmentHistory || require('./project-lead-attachment-history.js');
    if (input.action === 'attachments') {
      if (input.cursor !== undefined && input.cursor !== null && (typeof input.cursor !== 'string' || !input.cursor)) throw appError(400, 'invalid cursor');
      const result = await attachmentHistory().listAttachmentMessages(hub, source, input.cursor);
      return { ok: true, ...result };
    }
    if (input.action === 'handoffs') {
      if (input.cursor !== undefined && input.cursor !== null && (typeof input.cursor !== 'string' || !input.cursor)) throw appError(400, 'invalid cursor');
      const result = await require('./project-lead-handoffs.js').listHandoffs(hub, source, input.cursor, deps);
      return { ok: true, ...result };
    }
    const key = await projectLead.identity(hub, registry, source.machine, source.project);
    return require('./project-lead-handoffs.js').sendHandoff(hub, {
      source,
      targetId: input.thread,
      text: input.text,
      operationKey: input.operation_key,
      attachmentRefs: input.attachment_refs,
      attribution: 'project-lead',
      resolveSentAttachmentRefs: attachmentHistory().resolveSentAttachmentRefs,
      revalidateAuth: async (overrideSource) => {
        const freshThreads = await hub.allThreads();
        const merged = overrideSource
          ? freshThreads.map(t => (t.id === overrideSource.id ? overrideSource : t))
          : freshThreads;
        const auth = await authenticateExtendedSource(hub, merged, input, machine);
        const freshKey = await projectLead.identity(hub, auth.registry, auth.source.machine, auth.source.project);
        if (!freshKey || freshKey !== key) throw appError(403, 'project scope changed');
        return { source: auth.source, registry: auth.registry, key: freshKey };
      },
      checkTargetScope: async (targetThread, auth) => {
        if (!targetThread) throw appError(404, 'thread not found');
        if (special(targetThread)) throw appError(403, 'that thread is in another project; ask your assistant');
        const targetKey = await projectLead.identity(hub, auth.registry, targetThread.machine, targetThread.project);
        if (!targetKey || targetKey !== auth.key) throw appError(403, 'that thread is in another project; ask your assistant');
      },
      wake: deps.wake,
    });
  }
  const source = threads.find((thread) => thread.project_lead &&
    (thread.sessions || []).some(s => s.role === 'lead' && s.live && s.name === input.calling_session));
  if (source && await projectLead.deleted(hub, source.project)) throw appError(422, 'this multi-repo project was deleted');
  if (!await projectLead.isOn(hub)) throw appError(403, 'project leads are off');
  if (!source) throw appError(403, 'only a project lead may do that');
  const memory = require('./project-lead-memory.js');
  if (memory.isMemoryAction(input.action)) return memory.agent(hub, source.id, input, machine);
  // The bounded overview is a read: like memory actions it does not queue behind the project's action fence.
  if (input.action === 'thread-overview') {
    const current = await hub.withThread(source.id, () => memory.admittedAgent(hub, source.id, input.calling_session, machine));
    return runAction(hub, input, current.thread, deps);
  }
  return require('./project-lead-fence.js').withActionFence(hub, source.machine, source.project, async () => {
    const current = await hub.withThread(source.id, () => memory.admittedAgent(hub, source.id, input.calling_session, machine));
    return runAction(hub, input, current.thread, deps);
  });
}

async function projectPolicy(hub, source) {
  const threads = await hub.allThreads();
  const registry = await hub.machines();
  const key = await projectLead.identity(hub, registry, source.machine, source.project);
  const allowed = new Set();
  for (const thread of threads) {
    if (!special(thread) && key && await projectLead.identity(hub, registry, thread.machine, thread.project) === key) allowed.add(thread.id);
  }
  const outside = threads.filter((thread) => !allowed.has(thread.id));
  const forbidden = new Set(outside.flatMap((thread) => [thread.id, thread.project, ...thread.sessions.map((s) => s.name)].filter(Boolean)));
  // Every round's pull requests stay that thread's own, not only the current round's.
  const outsideUrls = new Set(outside.flatMap((thread) => [thread.pr_url,
    ...require('./rounds.js').earlier(thread).flatMap((round) => [round.target_pr?.url, ...(round.prs || []).map((pr) => pr.pr_url)]),
    typeof thread.target_pr === 'string' && /^https?:\/\//i.test(thread.target_pr) ? thread.target_pr : thread.target_pr?.url,
    ...(require('./multi-repo.js').isMultiRepoThread(thread) ? (thread.cards || []).filter(c => c.kind === 'done').flatMap(c => (c.prs || []).map(p => p.pr_url)) : [require('./handoff.js').donePr(thread)])].filter((url) => typeof url === 'string' && url)));
  // Cross-thread queues and cards can contain the other lead's message without its id.
  for (const thread of threads.filter((t) => allowed.has(t.id))) {
    for (const entry of thread.peer_log || []) if (!allowed.has(entry.thread)) {
      for (const value of [entry.text, entry.session]) if (value) forbidden.add(value);
    }
  }
  const allowedProjects = threads.filter((t) => allowed.has(t.id)).map((t) => t.project).filter((p) => typeof p === 'string' && p);
  const allowedPaths = new Set([source.project, ...allowedProjects].filter(isPathLike).map(matchPath).filter((p) => !isRootPath(p)));
  const outsidePaths = new Set();
  for (const thread of outside) {
    if (!isPathLike(thread.project)) continue;
    const path = matchPath(thread.project);
    forbidden.delete(thread.project);
    if (!isRootPath(path) && !allowedPaths.has(path)) outsidePaths.add(path);
  }
  // Thread paths are already classified above. Add registered folders that may have no threads.
  for (const [projectKey, project] of await projectLead.projects(hub, registry, [])) {
    if (!isPathLike(project.path)) continue;
    const path = matchPath(project.path);
    if (isRootPath(path)) continue;
    if (projectKey === key) allowedPaths.add(path);
    else if (!allowedPaths.has(path)) outsidePaths.add(path);
  }
  for (const path of allowedPaths) outsidePaths.delete(path);
  for (const value of forbidden) {
    if (value === source.project || source.project.includes(value)) forbidden.delete(value);
  }
  const forbiddenList = [...forbidden].filter((part) => typeof part === 'string' && part.length >= 8);
  const knownPaths = [...new Set([...allowedPaths, ...outsidePaths])].sort((a, b) => b.length - a.length);
  const githubKeys = new Set();
  const legacyUrls = [];
  for (const url of outsideUrls) {
    const keys = githubPrKeys(url);
    if (keys.length === 1 && /^https?:\/\/(?:www\.)?github\.com\//i.test(url)) keys.forEach((key) => githubKeys.add(key));
    else legacyUrls.push(url.replace(/\/$/, ''));
  }
  const referencesOutsidePath = (value) => {
    for (const path of outsidePaths) {
      let index = value.indexOf(path);
      while (index !== -1) {
        if (pathStartsAt(value, index) && pathEndsAt(value, index + path.length)) {
          const owner = knownPaths.find((known) => value.startsWith(known, index) && pathEndsAt(value, index + known.length));
          if (owner && outsidePaths.has(owner)) return true;
        }
        index = value.indexOf(path, index + 1);
      }
    }
    return false;
  };
  const containsOutside = (value) => {
    if (typeof value !== 'string') return false;
    if (forbiddenList.some((part) => value.includes(part))) return true;
    if (outsidePaths.size > 0 && referencesOutsidePath(value)) return true;
    if (githubKeys.size > 0 && githubPrKeys(value).some((key) => githubKeys.has(key))) return true;
    if (legacyUrls.length === 0) return false;
    const trimmed = value.replace(/\/$/, '');
    return legacyUrls.some((url) => containsTrimmedUrl(trimmed, url));
  };
  let sliceStart = performance.now();
  async function clean(value, field) {
    if (typeof value === 'string') return containsOutside(value) ? undefined : value;
    if (Array.isArray(value)) {
      const result = [];
      for (const item of value) {
        if (performance.now() - sliceStart >= 10) { await new Promise((resolve) => setImmediate(resolve)); sliceStart = performance.now(); }
        if (field === 'cards' && (item.replaced || item.answered || item.retracted_at)) continue;
        const filtered = await clean(item, field);
        if (filtered !== undefined) result.push(filtered);
      }
      return result;
    }
    if (!value || typeof value !== 'object') return value;
    if (['reach', 'permit'].includes(value.kind)) return { id: value.id, kind: value.kind, text: value.kind === 'reach' ? "a request to talk to another project's lead" : "a request to push to someone else's pull request" };
    if (value.kind === 'private_secret') {
      return {
        id: value.id,
        kind: 'private_secret',
        state: value.state ?? value.data?.state ?? null,
        answered: Boolean(value.answered),
        label: 'Private credential needed (requires you)',
      };
    }
    if (value.private_secret_notice) return undefined;
    // A delivered notice comes back as a card bubble that names the tool.
    if (value.type === 'human' && value.card && typeof value.text === 'string' && /^private secret supplied for /.test(value.text)) value = { ...value, text: 'private secret supplied' };
    if ((value.thread && containsOutside(value.thread)) || (value.thread_id && containsOutside(value.thread_id)) || (value.to && containsOutside(value.to)) || (value.text && containsOutside(value.text))) return undefined;
    const result = {};
    for (const [name, item] of Object.entries(value)) {
      if (performance.now() - sliceStart >= 10) { await new Promise((resolve) => setImmediate(resolve)); sliceStart = performance.now(); }
      if (containsOutside(name)) continue;
      const filtered = await clean(item, name);
      if (filtered !== undefined) result[name] = filtered;
    }
    return result;
  }
  return {
    source,
    attribution: 'project-lead',
    include: (thread) => allowed.has(thread.id),
    target: async (id) => {
      if (!allowed.has(id)) throw appError(403, 'that thread is in another project; ask your assistant');
    },
    clean,
    cleanChat: (items) => clean(items),
    waitingText: (n) => n.kind === 'reach' ? "a request to talk to another project's lead" : n.kind === 'permit' ? "a request to push to someone else's pull request" : n.kind === 'private_secret' ? 'Private credential needed (requires you)' : null,
    start: { project: source.project, machine: source.machine },
    allowed,
  };
}

const READ_ONLY_ACTIONS = new Set(['threads', 'thread', 'thread-overview', 'follows', 'follow-history', 'delegations', 'board', 'memory', 'schedules', 'linear-setup', 'linear-items', 'linear-issues', 'linear-lists']);
const DELEGATED_TURN_TARGET_ACTIONS = new Set([
  'message',
  'press',
  'dismiss',
  'restart',
  'retry-delivery',
  'open-stub',
  'edit-stub',
  'verification',
  'stop-delegation',
]);

function resolveFollowScope(thread, callingSession, submitId) {
  const delivery = require('./project-follow-delivery.js');
  if (typeof delivery?.followTurnScope === 'function') {
    return delivery.followTurnScope(thread, callingSession, submitId);
  }
  if (require('./project-follow.js').isBoundUpdateSession(thread, callingSession)) {
    return { fenced: true, mode: 'read-only', allowedTargets: new Set() };
  }
  return { fenced: false };
}

/**
 * Reusable non-reentrant lock-ordered admission helper for target-bearing project-lead actions
 * (used by press, restart, and T5's dismiss, open-stub, edit-stub, verification, retry-delivery).
 *
 * Acquires hub.withThread(source.id) once to re-verify live project-lead session and followTurnScope
 * (so a concurrent Stop immediately revokes delegated authority).
 * - When releaseBeforeDispatch is false (default): invokes fn(targetId, scope, current) inside the
 *   hub.withThread(source.id) lock (strict destId -> targetId lock order when fn locks targetId).
 * - When releaseBeforeDispatch is true (e.g. retry-delivery): runs fn(targetId, scope, current) inside
 *   destId to perform target-lock admission and return a dispatch callback, then releases
 *   withThread(source.id) before invoking that callback for slow network dispatch.
 */
function checkScope(scope, input) {
  if (!scope.fenced) return;
  if (scope.linear_setup === true && input.action === 'linear-setup-save') return;
  if (scope.placing === true && input.action === 'board-move' && Array.isArray(input.moves)
      && input.moves.length > 0 && input.moves.every(move => move?.if_auto === true)) return;
  if (scope.mode !== 'delegated') throw appError(403, 'follow update turns are read-only');
  if (scope.run && input.thread && scope.stoppedTargets.has(input.thread)) throw appError(409, 'Collin stopped this handoff');
  if (scope.run?.quiet) throw appError(403, 'follow update turns are read-only');
  if (input.action === 'linear-create-ask') return;
  if (scope.run && input.action === 'schedule-quiet') return;
  if (input.action === 'refresh') return;
  const targets = scope.run && ['delegate', 'open-stub'].includes(input.action) ? scope.namedTargets : scope.allowedTargets;
  if ((!DELEGATED_TURN_TARGET_ACTIONS.has(input.action) && !(scope.run && input.action === 'delegate')) || !input.thread || !targets.has(input.thread)) throw appError(403, 'follow update turns may only act on the delegated thread');
}

async function admitTarget(hub, source, input, fn, { releaseBeforeDispatch = false } = {}) {
  let postDispatch = null;
  const result = await hub.withThread(source.id, async () => {
    const current = await hub.thread(source.id);
    if (!current?.project_lead || current.sessions.filter((s) => s.role === 'lead' && s.live).at(-1)?.name !== input.calling_session) {
      throw appError(403, 'only a project lead may do that');
    }
    const scope = resolveFollowScope(current, input.calling_session, input.follow_update_submit_id);
    checkScope(scope, input);
    const out = await fn(input.thread, scope, current);
    if (releaseBeforeDispatch && typeof out === 'function') {
      postDispatch = out;
      return undefined;
    }
    return out;
  });
  if (postDispatch) {
    return postDispatch();
  }
  return result;
}

async function runLinearAction(fn) {
  try { return await fn(); }
  catch (error) {
    const mapped = require('./linear/route-errors.js').mapLinearError(error);
    if (mapped) throw appError(mapped.status, mapped.detail);
    throw error;
  }
}

async function runAction(hub, input, source, deps = {}) {
  const policy = await projectPolicy(hub, source);
  const { allowed, clean } = policy;
  if (!['threads', 'thread', 'thread-overview', 'start', 'message', 'press', 'restart', 'archive', 'refresh', 'board', 'board-group', 'board-move', 'save-idea', 'follow', 'unfollow', 'follows', 'follow-history', 'delegate', 'stop-delegation', 'delegations', 'dismiss', 'open-stub', 'edit-stub', 'verification', 'live-restart', 'retry-delivery', 'schedules', 'schedule-create', 'schedule-change', 'schedule-cancel', 'schedule-quiet', 'linear-setup-save', 'linear-setup', 'linear-items', 'linear-issues', 'linear-lists', 'linear-create-ask'].includes(input.action)) throw appError(400, 'unsupported project lead action');
  if (input.action.startsWith('linear-') && (Object.hasOwn(input, 'machine') || Object.hasOwn(input, 'project'))) throw appError(400, 'machine and project come from the session');
  if (!READ_ONLY_ACTIONS.has(input.action)) {
    const current = await hub.threadSnapshot(source.id);
    if (!current?.project_lead || current.sessions.filter((session) => session.role === 'lead' && session.live).at(-1)?.name !== input.calling_session) {
      throw appError(403, 'only a project lead may do that');
    }
    const scope = resolveFollowScope(current, input.calling_session, input.follow_update_submit_id);
    checkScope(scope, input);
  }
  const linearReads = { 'linear-setup': 'setupView', 'linear-items': 'itemView', 'linear-issues': 'issueView', 'linear-lists': 'listView' };
  if (Object.hasOwn(linearReads, input.action)) {
    return runLinearAction(() => require('./project-lead-linear')[linearReads[input.action]](hub, source, input));
  }
  if (input.action === 'linear-create-ask') {
    return runLinearAction(() => require('./project-lead-linear').createAsk(hub, source, input));
  }
  if (input.action === 'linear-setup-save') {
    return runLinearAction(() => require('./project-lead-linear.js').save(hub, source, input));
  }
  if (input.action === 'thread-overview') return require('./project-lead-overview.js').overview(hub, input, policy, deps.overview);
  if (['schedules', 'schedule-create', 'schedule-change', 'schedule-cancel', 'schedule-quiet'].includes(input.action)) {
    const schedule = require('./project-schedule.js');
    if (input.action === 'schedules') return { ok: true, ...await clean(await schedule.list(hub, source.id)) };
    if (input.action === 'schedule-quiet') return hub.withThread(source.id, async () => {
      const dest = await hub.thread(source.id);
      const scope = resolveFollowScope(dest, input.calling_session, input.follow_update_submit_id);
      checkScope(scope, input);
      if (!scope.run || scope.run.must_report) throw appError(409, 'schedule cannot go quiet');
      scope.run.quiet = true; require('./project-follow.js').authorizeFollowWrite(dest); await hub.save(dest);
      return { ok: true };
    });
    const authorize = async dest => {
      if (dest.sessions.filter(s => s.role === 'lead' && s.live).at(-1)?.name !== input.calling_session) throw appError(403, 'only a project lead may do that');
      checkScope(resolveFollowScope(dest, input.calling_session, input.follow_update_submit_id), input);
    };
    for (const id of [input.schedule?.threads, input.schedule?.resume].flatMap(x => Array.isArray(x) ? x : []).map(x => x?.thread_id ?? x)) if (typeof id === 'string') await policy.target(id);
    if (input.action === 'schedule-create') return schedule.create(hub, source.id, input.schedule, { authorize });
    if (input.action === 'schedule-change') return schedule.change(hub, source.id, input.schedule_id, input.schedule, { authorize });
    return schedule.cancel(hub, source.id, input.schedule_id, { handoffs: input.handoffs, authorize });
  }
  if (['delegate', 'stop-delegation', 'delegations'].includes(input.action)) {
    const projectDelegation = require('./project-delegation.js');
    if (input.action === 'delegations') {
      const listed = projectDelegation.list(source);
      const delegations = await Promise.all(listed.map(async (d) => {
        const src = await hub.threadSnapshot(d.thread_id).catch(() => null);
        const title = src?.title ? ((await clean(src.title)) ?? '[redacted]') : undefined;
        const label = (await clean(d.target_finish_label)) ?? '[redacted]';
        const boundary = d.boundary_note ? ((await clean(d.boundary_note)) ?? '[redacted]') : null;
        return {
          ...d,
          ...(title ? { thread_title: title } : {}),
          target_finish_label: label,
          boundary_note: boundary,
        };
      }));
      return { ok: true, delegations };
    }
    if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
    await policy.target(input.thread);
    if (input.action === 'delegate') {
      const initialScope = resolveFollowScope(await hub.threadSnapshot(source.id), input.calling_session, input.follow_update_submit_id);
      if (initialScope.run && [input.target_finish, input.target_finish_label, input.boundary_note].some(v => v !== undefined)) throw appError(400, 'a run cannot supply a finish');
      return projectDelegation.delegate(hub, source.id, input.thread, {
        target_finish: input.target_finish,
        target_finish_label: input.target_finish_label,
        boundary_note: input.boundary_note,
        origin: initialScope.run ? 'schedule' : 'chat',
        schedule_id: initialScope.run?.schedule_id,
        authorize: async dest => {
          if (!dest?.project_lead || dest.sessions.filter(s => s.role === 'lead' && s.live).at(-1)?.name !== input.calling_session) throw appError(403, 'only a project lead may do that');
          const scope = resolveFollowScope(dest, input.calling_session, input.follow_update_submit_id); checkScope(scope, input); return scope;
        },
      });
    }
    const reason = input.reason ?? 'lead_stop';
    if (!['lead_stop', 'finish_reached'].includes(reason)) {
      throw appError(400, 'invalid stop reason');
    }
    return projectDelegation.stop(hub, source.id, input.thread, {
      reason,
      summary: input.summary,
      authorize: async (dest, delegation) => {
        if (!dest?.project_lead || dest.sessions.filter((s) => s.role === 'lead' && s.live).at(-1)?.name !== input.calling_session) {
          throw appError(403, 'only a project lead may do that');
        }
        const scope = require('./project-follow-delivery.js').followTurnScope(dest, input.calling_session, input.follow_update_submit_id);
        checkScope(scope, input);
        if (scope.fenced && !require('./project-delegation.js').activeDelegationFor(dest, input.thread, delegation?.delegation_id)) throw appError(403, 'follow update turns may only act on the delegated thread');
        return scope;
      },
    });
  }
  if (['follow', 'unfollow', 'follows', 'follow-history'].includes(input.action)) {
    const projectFollow = require('./project-follow.js');
    if (input.action === 'follows') {
      const listed = await projectFollow.list(hub, source);
      const follows = await Promise.all(listed.follows.map(async (f) => ({ ...f, title: (await clean(f.title)) ?? '[redacted]' })));
      return {
        ok: true,
        follows,
        ...(listed.delivery_paused ? { delivery_paused: true, paused_reason: listed.paused_reason } : {}),
      };
    }
    if (input.action === 'follow-history') {
      if (input.thread !== undefined) {
        if (typeof input.thread !== 'string' || !input.thread.trim()) throw appError(400, 'thread is required');
        await policy.target(input.thread);
      }
      const hist = await projectFollow.followHistory(hub, source, { thread: input.thread });
      const follows = await Promise.all(hist.follows.map(async (entry) => ({
        ...entry,
        title: (await clean(entry.title)) ?? '[redacted]',
        facts: await Promise.all(entry.facts.map(async (f) => ({ ...f, label: (await clean(f.label)) ?? '[redacted]' }))),
      })));
      return { ok: true, follows };
    }
    if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
    await policy.target(input.thread);
    const opOptions = {
      operation_id: input.operation_id ?? input.operation,
      expected_generation: input.expected_generation ?? input.generation,
    };
    if (input.action === 'follow') {
      return projectFollow.follow(hub, source.id, input.thread, opOptions);
    }
    return projectFollow.unfollow(hub, source.id, input.thread, opOptions);
  }
  if (['board', 'board-group', 'board-move', 'save-idea'].includes(input.action)) {
    const boards = require('./boards.js');
    const scope = { machine: source.machine, project: source.project };
    const cleanGroups = async groups => Promise.all(groups.map(async g => ({ id: g.id, name: (await clean(g.name)) ?? '[redacted]' })));
    const cleanItems = async items => Promise.all(items.map(async item => {
      // Only the fields named here leave the hub: an issue card's own id is Linear's internal one.
      const { issue, create_failed: _createFailed, id, ...rest } = item;
      const publicIssue = issue && { number: issue.identifier, title: issue.title, url: issue.url, owner: issue.assignee?.name || null, status: issue.status, waiting: Boolean(issue.waiting), problem: Boolean(issue.problem) };
      return { ...(item.is_issue ? {} : { id }), ...await clean(rest), title: (await clean(item.title)) ?? '[redacted]', package_of: item.package_of && allowed.has(item.package_of) ? item.package_of : null, ...(publicIssue ? { issue: await clean(publicIssue) } : {}) };
    }));
    if (input.action === 'board') {
      const result = await boards.getBoard(hub, scope);
      const publicBoard = { ...result }; delete publicBoard.linear;
      return { ok: true, ...publicBoard, groups: await cleanGroups(result.groups), items: await cleanItems(result.items) };
    }
    if (input.action === 'board-group') {
      const methods = { create: boards.createGroup, rename: boards.renameGroup, delete: boards.deleteGroup };
      if (!Object.hasOwn(methods, input.op)) throw appError(400, 'invalid group operation');
      const result = await methods[input.op](hub, { ...scope, groupRef: input.group, name: input.name });
      return { ok: true, ...result, groups: await cleanGroups(result.groups), ...(result.group ? { group: (await cleanGroups([result.group]))[0] } : {}) };
    }
    if (input.action === 'board-move') {
      if (Array.isArray(input.moves) && input.moves.some(move => typeof move?.thread === 'string' && move.thread.startsWith('linear:'))) {
        throw appError(403, 'issue cards cannot be moved by the project lead');
      }
      await boards.checkMoves(hub, { ...scope, moves: input.moves, allowedIds: allowed });
      const linked = await hub.linearBoard.linkedItems(scope);
      const local = input.moves.filter(move => !linked.has(move.thread));
      const localResults = local.length ? (await boards.moveItems(hub, { ...scope, moves: local, allowedIds: allowed })).updated : [];
      let localIndex = 0;
      const updated = [];
      for (const move of input.moves) {
        if (!linked.has(move.thread)) updated.push(localResults[localIndex++]);
        else {
          const selected = { thread: move.thread, ...(Object.hasOwn(move, 'lane') ? { lane: move.lane } : {}),
            ...(Object.hasOwn(move, 'group') ? { group: move.group } : {}), ...(move.if_auto === true ? { if_auto: true } : {}) };
          updated.push(await hub.linearBoard.move({ ...scope, ...selected }, { allowAuto: true }));
        }
      }
      return { ok: true, updated };
    }
    if (typeof input.message !== 'string' || !input.message.trim()) throw appError(400, 'message is required');
    const lane = input.lane === undefined ? 'backlog' : input.lane;
    if (!boards.LANES.includes(lane)) throw appError(400, 'invalid lane');
    let group = null;
    if (input.group != null && input.group !== '' && input.group !== 'none') {
      group = boards.resolveGroup(await boards.getBoard(hub, scope), input.group)?.id;
      if (!group) throw appError(404, 'group not found');
    }
    const thread = await hub.createThread({ ...scope, stub: true, _skip_auto_group: true, message: input.message.trim(), ...(input.title ? { title: input.title } : {}), ...(input.verification !== undefined ? { verification: input.verification } : {}), ...(await require('./assistant-actions.js').baseChoice(hub, scope.project, input.base)) });
    const url = `/wheelchair/app/thread?id=${thread.id}`;
    try { await boards.moveItems(hub, { ...scope, moves: [{ thread: thread.id, lane, ...(input.group !== undefined ? { group } : {}) }] }); }
    catch (err) { return { ok: false, error: err.message, thread: thread.id, url }; }
    return { ok: true, thread: thread.id, url, lane, group };
  }
  if (input.action === 'refresh') {
    try {
      const multi = require('./multi-repo.js');
      const group = multi.isMultiRepoKey(source.project) ? await require('./settings.js').getMultiRepoProject(hub, multi.multiRepoId(source.project)) : null;
      if (multi.isMultiRepoKey(source.project) && !group) throw appError(422, 'this multi-repo project was deleted');
      const primary = group ? group.repos.find(repo => repo.alias === group.primary) : null;
      const result = await hub.call(source.machine, '/v1/project-lead/refresh', 'POST', { thread_id: source.id, project_dir: primary?.path || source.project, ...(group ? { multi_repo: group } : {}) }, 100000);
      return { ok: true, ...(result.commits ? { commits: result.commits } : { commit: result.commit }) };
    } catch (error) { if (error.status === 422 && require('./multi-repo.js').isMultiRepoKey(source.project)) throw error; return { ok: false, error: error.message }; }
  }
  if (input.action === 'dismiss') {
    if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
    if (!input.card || typeof input.card !== 'string') throw appError(400, 'card is required');
    await policy.target(input.thread);
    return admitTarget(hub, source, input, () => hub.withThread(input.thread, () => require('./threads.js').dismiss(hub, input.thread, input.card, { by: 'project-lead' })));
  }
  if (input.action === 'open-stub') {
    if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
    await policy.target(input.thread);
    return admitTarget(hub, source, input, async (_id, scope, current) => {
      if (scope.run) { scope.run.must_report = true; require('./project-follow.js').authorizeFollowWrite(current); await hub.save(current); }
      const existing = await hub.threadSnapshot(input.thread);
      if (existing?.package_of) throw appError(409, 'the coordinator opens this part');
      const result = await hub.openStub(input.thread, { start_now: Boolean(input.start_now), _throw_start_error: true });
      const thread = result?.waiting && result?.thread ? result.thread : result;
      const waitingOnParent = Boolean(result?.waiting || (!thread.sessions?.length && thread.waiting_on_parent));
      const status = waitingOnParent ? 'waiting' : (thread.sessions?.length ? 'open' : 'stub');
      const title = thread.title ? ((await clean(thread.title)) ?? null) : null;
      return {
        id: thread.id,
        title,
        status,
        waiting_on_parent: waitingOnParent,
        url: `/wheelchair/app/thread?id=${thread.id}`,
      };
    });
  }
  if (input.action === 'edit-stub') {
    if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
    await policy.target(input.thread);
    return admitTarget(hub, source, input, async () => {
      const result = await hub.updateStub(input.thread, {
        title: input.title,
        context: input.context ?? input.text,
        ...(input.expected_title !== undefined ? { expected_title: input.expected_title } : {}),
        ...(input.expected_text !== undefined ? { expected_text: input.expected_text } : {}),
      });
      if (result?.conflict) throw appError(409, result.error || 'this stub changed while you were editing it');
      return { ok: true, ...result };
    });
  }
  if (input.action === 'verification') {
    if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
    if (input.level === undefined) throw appError(400, 'level is required');
    await policy.target(input.thread);
    return admitTarget(hub, source, input, async () => ({
      ok: true,
      ...(await require('./threads.js').setVerification(hub, input.thread, input.level)),
    }));
  }
  if (input.action === 'live-restart') {
    if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
    await policy.target(input.thread);
    return admitTarget(hub, source, input, async () => {
      let expectedLead = typeof input.expected_lead === 'string' ? input.expected_lead.trim() : '';
      if (!expectedLead) {
        const target = await hub.thread(input.thread);
        require('./handoff.js').refuseFrozen(hub, target);
        if (target.archived) throw appError(409, 'this thread is archived');
        const liveLead = require('./lead-recipient.js').currentLiveLead(target)
          || (target.sessions || []).filter((s) => s.role === 'lead' && s.live).at(-1);
        if (!liveLead) throw appError(409, 'that thread has no live lead');
        expectedLead = liveLead.name;
      }
      const attemptId = input.attempt_id || require('node:crypto').randomUUID();
      return { ok: true, ...(await hub.liveRestartLead(input.thread, { expected_lead: expectedLead, attempt_id: attemptId })) };
    });
  }
  if (input.action === 'retry-delivery') {
    if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
    await policy.target(input.thread);
    const sessions = require('./sessions.js');
    return admitTarget(hub, source, input, () => require('./retry-delivery.js').admitRetryDelivery(hub, input.thread, input.token, {
      recoverReady: (...args) => sessions.retryRosterReadiness(hub, ...args),
      submitHead: (...args) => sessions.retryOrdinaryHead(hub, ...args),
    }), { releaseBeforeDispatch: true });
  }
  if (input.action === 'press') {
    return admitTarget(hub, source, input, (_targetId, scope, current) => {
      if (scope.fenced && scope.mode === 'delegated' && input.press_action === 'start-building') {
        const delegation = require('./project-delegation.js').activeDelegation(current, input.thread);
        if (delegation?.target_finish === 'plan_ready') {
          throw appError(403, 'this handoff stops at the approved-plan gate; Start building needs the user');
        }
      }
      return runPolicy(hub, input, policy);
    });
  }
  if (input.action === 'restart') {
    return admitTarget(hub, source, input, () => runPolicy(hub, input, policy));
  }
  return runPolicy(hub, input, policy);
}
async function runPolicy(hub, input, policy) {
  policy.press = async (request) => {
    const target = await hub.thread(request.thread);
    if (['sudo', 'command', 'private_secret', 'reach', 'permit', 'linear_create'].includes(target.cards.find(card => card.id === request.card)?.kind)) throw appError(403, 'that needs you');
  };
  return require('./assistant-actions.js').run(hub, input, policy);
}
module.exports = { dispatch, projectPolicy, runPolicy, admitTarget, checkScope };
