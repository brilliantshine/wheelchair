'use strict';

const { appError } = require('./state.js');
const { publicSession } = require('./sessions.js');
const assistantHelpers = require('./assistant.js');
const routes = require('./routes.js');

// A by-id lookup that, like the scan's failed .find, gives nothing for a missing or invalid id.
async function snapshotOrNull(hub, id) {
  try { return await hub.threadSnapshot(id); }
  catch (error) { if (error?.status === 404 || error?.status === 400) return null; throw error; }
}

async function dispatch(hub, input) {
  if (!await assistantHelpers.isOn(hub)) throw appError(403, 'the assistant is off');
  const listed = (await hub.pollingThreads()).find((thread) => thread.assistant);
  const assistant = listed ? await snapshotOrNull(hub, listed.id) : undefined;
  const lead = assistant?.sessions.filter((s) => s.role === 'lead' && s.live).at(-1);
  if (!lead || lead.name !== input.calling_session) throw appError(403, 'only the personal assistant may do that');
  return run(hub, input, { allowSettings: true, filterImported: true, source: assistant, target: async (id) => {
    if (id === assistant.id) throw appError(403, 'the assistant thread cannot be a target');
    const target = id ? await snapshotOrNull(hub, id) : null;
    if (target?.project_lead) throw appError(403, "that's a project lead; talk to it directly");
  }, include: (t) => !assistantHelpers.special(t) });
}

function pairBudgetStart(source, targetId) {
  const delegation = source?.project_lead && require('./project-delegation.js').pairBudget(source, targetId);
  return delegation?.resetAt ?? (Date.parse(source?.user_at) || 0);
}

function pairLimitState(source, targetId, { reservedCount = 0, now = Date.now() } = {}) {
  const { PAIR_LIMIT, PAIR_WINDOW_MS } = require('./peer-log.js');
  const since = pairBudgetStart(source, targetId);
  const cutoff = now - PAIR_WINDOW_MS;
  const count = (source?.peer_log || []).filter((entry) =>
    entry.direction === 'sent'
    && entry.thread === targetId
    && Date.parse(entry.at) > since
    && Date.parse(entry.at) > cutoff
  ).length;
  const paused = Date.parse(source?.peer_pauses?.[targetId]) > since;
  return {
    since,
    cutoff,
    count,
    paused,
    committedLimited: count >= PAIR_LIMIT || paused,
    reservedLimited: count + reservedCount >= PAIR_LIMIT,
  };
}

async function enforcePairLimit(hub, source, targetId, { reservedCount = 0, keepPending = false, now = Date.now() } = {}) {
  const state = pairLimitState(source, targetId, { reservedCount, now });
  const delegation = source.project_lead && require('./project-delegation.js');
  const active = delegation && delegation.activeDelegation(source, targetId);
  const limitMessage = active
    ? 'message limit reached: 20 messages within an hour; escalate to the user in project chat to continue or stop delegation'
    : 'message limit reached: 20 messages within an hour';
  if (state.committedLimited) {
    source.peer_pauses ||= {};
    if (!state.paused) source.peer_pauses[targetId] = new Date(now).toISOString();
    if (active && delegation.markLimitPaused(source, targetId, source.peer_pauses[targetId])) {
      require('./project-follow.js').authorizeFollowWrite(source);
    }
    await hub.save(source);
    throw Object.assign(appError(422, limitMessage), keepPending ? { keepPending: true } : {});
  }
  if (state.reservedLimited) {
    throw Object.assign(appError(422, limitMessage), keepPending ? { keepPending: true } : {});
  }
  if (active && delegation.clearLimitPaused(source, targetId)) {
    require('./project-follow.js').authorizeFollowWrite(source);
  }
  return state;
}

function recordPeerMessage(source, targetId, sessionName, text, at = new Date().toISOString()) {
  require('./peer-log.js').append(source, { at, thread: targetId, direction: 'sent', session: sessionName, text });
}

function redactLinearCard(card) {
  if (!card || typeof card !== 'object') return card;
  if (card.kind === 'needs' && card.reason === 'linear_setup') {
    const { setup_job, setup_state, setup_active, ...rest } = card;
    return rest;
  }
  if (card.kind === 'linear_create') {
    const { workspace_id, person_id, approved, sending, ...rest } = card;
    return {
      ...rest,
      ...(Array.isArray(card.items) ? {
        items: card.items.map((entry) => {
          if (!entry || typeof entry !== 'object') return entry;
          const { id, team_id, team_ids, real_id, team_ref, ...item } = entry;
          return item;
        }),
      } : {}),
      ...(Array.isArray(card.results) ? {
        results: card.results.map((entry) => {
          if (!entry || typeof entry !== 'object') return entry;
          const { real_id, ...res } = entry;
          return res;
        }),
      } : {}),
    };
  }
  return card;
}

// One thread's row for the threads list and thread read: cleaned summary, status, lead liveness and waiting cards.
// `currentStatus` lets a bounded caller race the status lookup; it defaults to the plain lookup.
async function threadRow(hub, policy, summary, snapshot, { currentStatus } = {}) {
  const cleanVal = async (value, field) => policy.clean ? await policy.clean(value, field) : value;
  const views = require('./views.js');
  const openCards = (snapshot.cards || []).filter((c) => !c.replaced && !c.answered && !c.retracted_at).map(redactLinearCard);
  const cleanedCards = await cleanVal(openCards, 'cards');
  const needs = [];
  views.addNeeds(needs, { id: snapshot.id, cards: cleanedCards });
  const statusTarget = summary.slug && !snapshot.slug ? { ...snapshot, slug: summary.slug } : snapshot;
  const rawStatus = statusTarget.slug ? await (currentStatus ? currentStatus(statusTarget) : views.currentStatus(hub, statusTarget)) : summary.last_status;
  const status = policy.clean && typeof rawStatus === 'string' ? ((await policy.clean(rawStatus)) ?? null) : rawStatus;
  const { asides, ...rest } = summary;
  const visibleSummary = await cleanVal(rest);
  const lead_live = (snapshot.sessions || []).some((s) => s.role === 'lead' && s.live);
  return { row: { ...visibleSummary, last_status: status, lead_live, waiting: needs.map((n) => ({ id: n.card_id, kind: n.kind, text: policy.waitingText?.(n) || n.title.split('\n')[0] })) }, snapshot, cleanedCards };
}

// The thread read's verified unopened-stub context and attachments, and its lead queue texts, cleaned by policy.
async function threadDetail(hub, policy, snapshot) {
  const cleanVal = async (value, field) => policy.clean ? await policy.clean(value, field) : value;
  const unopenedStub = require('./threads.js').isUnopenedStub(hub, snapshot);
  const cleanedContext = unopenedStub && typeof snapshot.context === 'string' ? await cleanVal(snapshot.context) : undefined;
  const cleanedUploads = unopenedStub && Array.isArray(snapshot.uploaded_files) ? await cleanVal(snapshot.uploaded_files) : [];
  const attachments = Array.isArray(cleanedUploads) ? cleanedUploads.filter((p) => typeof p === 'string' && p.trim()) : [];
  const leadSessions = (snapshot.sessions || []).filter((s) => s.role === 'lead');
  const leadQueues = {};
  for (const [name, queue] of Object.entries(snapshot.queues || {})) {
    if (leadSessions.some((s) => s.name === name) && (!policy.clean || (await policy.clean(name)) !== undefined)) leadQueues[name] = queue;
  }
  const queued = policy.clean ? Object.values((await cleanVal(leadQueues)) || {}).flatMap((q) => Array.isArray(q) ? q.map((e) => e?.text).filter((t) => t !== undefined) : []) : Object.values(leadQueues).flatMap((q) => q.map((e) => e.text));
  return { context: cleanedContext, attachments, queued };
}

// A command's `base` strings as the thread's `base_choice`; `parseBases` refuses bad ones.
async function baseChoice(hub, project, base) {
  if (base === undefined) return {};
  const multi = require('./multi-repo.js');
  let group = null;
  if (multi.isMultiRepoKey(project)) {
    group = await require('./settings.js').getMultiRepoProject(hub, multi.multiRepoId(project));
    if (!group) throw appError(404, 'project not found');
  }
  return { base_choice: require('./threads.js').parseBases(group?.repos, base) };
}

async function run(hub, input, policy) {
  const assistant = policy.source;
  const attribution = policy.attribution || 'assistant';
  const marker = attribution === 'project-lead' ? '[wc:project-lead]' : '[wc:assistant]';
  const action = input.action;
  if (action === 'settings' || action === 'setting') {
    if (policy.allowSettings !== true) throw appError(403, 'only the personal assistant may do that');
    if (action === 'settings') {
      const base = (await routes.invokeSettings(hub, 'GET', '')).body;
      if (input.include_history !== true) delete base.lesson_history;
      return { ...base, diagram_sensitivity: await require('./diagram-sensitivity.js').read(hub), background: await require('./background.js').metadata(hub) };
    }
    return changeSetting(hub, input);
  }
  if (input.thread) await policy.target(input.thread);
  if (action === 'projects') {
    const initial = await routes.newThread(hub, 'hub');
    const machines = await Promise.all(initial.machines.map(async (name) => {
      const data = name === 'hub' ? initial : await routes.newThread(hub, name);
      const seen = new Set();
      const projects = [...data.saved, ...data.found, ...data.previous.map((path) => ({ path }))].filter((entry) => entry.path && !seen.has(entry.path) && seen.add(entry.path)).map((entry) => ({ path: entry.path, name: entry.name || require('node:path').basename(entry.path) }));
      const registry = await hub.machines();
      const machineKey = await require('./project-lead.js').machineKey(hub, registry, name);
      for (const group of await require('./settings.js').listMultiRepoProjects(hub)) if (await require('./project-lead.js').machineKey(hub, registry, group.machine) === machineKey) projects.push({ id: group.id, name: group.name, project: `multi:${group.id}`, multi_repo: true, primary: group.primary, repos: group.repos });
      return { name, projects };
    }));
    return { machines };
  }
  if (action === 'threads' || action === 'thread') {
    const readSnap = (id) => hub.readSnapshot ? hub.readSnapshot(id, { locked: false }) : hub.thread(id);
    const include = action === 'threads' ? (t) => policy.include(t) && (input.archived || !t.archived) : (t) => t.id === input.thread && policy.include(t);
    const list = await routes.listThreads(hub, true, { include });
    const snapshots = await Promise.all(list.map((summary) => readSnap(summary.id)));
    const entries = [];
    for (let i = 0; i < list.length; i++) {
      const summary = list[i], snapshot = snapshots[i];
      if (!policy.include(snapshot) || (action === 'threads' && !input.archived && snapshot.archived)) continue;
      entries.push(await threadRow(hub, policy, summary, snapshot));
    }
    if (action === 'threads') return { threads: entries.map((e) => e.row) };
    const entry = entries.find((e) => e.row.id === input.thread);
    if (!entry) throw appError(404, 'thread not found');
    const { context: cleanedContext, attachments, queued } = await threadDetail(hub, policy, entry.snapshot);
    const chat = await hub.chat(input.thread);
    if (chat?.thread && !policy.include(chat.thread)) throw appError(404, 'thread not found');
    const cutoff = policy.filterImported ? Date.parse((chat?.thread || entry.snapshot)?.imported?.at) : NaN;
    const relevant = chat.items.filter((item) => {
      if (!['human', 'assistant', 'context'].includes(item.type)) return false;
      if (!Number.isFinite(cutoff)) return true;
      const when = Date.parse(item.at);
      return !Number.isFinite(when) || when >= cutoff;
    });
    let recent;
    if (policy.cleanChat) {
      recent = [];
      for (let i = relevant.length - 1; i >= 0 && recent.length < 30; i--) {
        const cleaned = await policy.cleanChat([relevant[i]]);
        if (Array.isArray(cleaned) && cleaned.length === 1 && ['human', 'assistant', 'context'].includes(cleaned[0]?.type)) recent.push(cleaned[0]);
      }
      recent.reverse();
    } else recent = relevant.slice(-30);
    return { ...entry.row, ...(typeof cleanedContext === 'string' ? { context: cleanedContext } : {}), ...(attachments.length ? { attachments } : {}), cards: entry.cleanedCards, queued, recent };
  }
  if (action === 'start') {
    if (policy.start) input = { ...input, ...policy.start };
    if (typeof input.message !== 'string' || !input.message.trim() || !input.machine || !input.project) throw appError(400, 'project, machine and message are required');
    const choice = await baseChoice(hub, input.project, input.base);
    try {
      const thread = await hub.createThread({
        project: input.project,
        machine: input.machine,
        message: `${marker} ${input.message}`,
        _assistant_title: input.title ?? input.message,
        _throw_start_error: true,
        _initial_lane: 'up_next',
        ...(input.verification !== undefined ? { verification: input.verification } : {}),
        ...choice,
        ...(input.group !== undefined ? { group: input.group } : {}),
      });
      return { ok: true, thread: thread.id, url: `/wheelchair/app/thread?id=${thread.id}` };
    } catch (error) {
      if (!error.savedThread) throw error;
      return { ok: false, error: error.message, thread: error.savedThread, url: `/wheelchair/app/thread?id=${error.savedThread}` };
    }
  }
  if (!['message', 'press', 'restart', 'archive'].includes(action)) throw appError(400, 'unsupported assistant action');
  if (!input.thread || typeof input.thread !== 'string') throw appError(400, 'thread is required');
  if (action === 'message') return hub.withThread(assistant.id, async () => {
    const source = await hub.thread(assistant.id);
    if (source.project_lead && input.calling_session) {
      const scope = require('./project-follow-delivery.js').followTurnScope(source, input.calling_session, input.follow_update_submit_id);
      require('./project-lead-actions.js').checkScope(scope, input);
    }
    const reservedCount = attribution === 'project-lead' && !source.assistant
      ? require('./project-lead-handoffs.js').countPendingReservations(source, input.thread)
      : 0;
    await enforcePairLimit(hub, source, input.thread, { reservedCount });
    if (typeof input.text !== 'string' || !input.text.trim()) throw appError(400, 'text is required');
    await hub.withThread(input.thread, async () => {
      const target = await hub.thread(input.thread);
      require('./handoff.js').refuseFrozen(hub, target);
      if (target.archived) throw appError(409, 'this thread is archived');
      const targetLead = target.sessions.filter((s) => s.role === 'lead' && s.live).at(-1);
      if (!targetLead) throw appError(409, 'that thread has no live lead; restart it first');
      await hub.enqueue(target, targetLead.name, `${marker} ${input.text}`, 'user');
      recordPeerMessage(source, target.id, targetLead.name, input.text);
      await hub.save(source);
    });
    return { ok: true, queued: true };
  });
  if (action === 'restart') {
    const target = await hub.thread(input.thread);
    require('./handoff.js').refuseFrozen(hub, target);
    if (target.archived) throw appError(409, 'this thread is archived');
    return { ok: true, result: publicSession(await hub.restartLead(input.thread, 'assistant')) };
  }
  if (action === 'archive') {
    try { return { ok: true, result: await hub.archive(input.thread, 'assistant') }; }
    catch (error) {
      // The confirmed Archive (which keeps going through an offline machine or unfinished work) needs the user's own second tap.
      if (error?.status === 409) throw appError(409, `${error.message} To archive it regardless and let cleanup finish later, open the thread and use Archive on the thread page.`);
      throw error;
    }
  }
  if (policy.press) await policy.press(input);
  return { ok: true, result: await hub.press(input.thread, input.card, { action: input.press_action, value: input.value, ...(attribution !== 'assistant' ? { attribution } : {}) }, 'assistant') };
}
const preferenceKeys = new Set('lead_names lead_name_list shared_tools_repo project_leads auto_merge auto_merge_delete_branch review_families tool_steps escalation default_project_folder user_name other_agents provider_orders lead_tier_notice_dismissed'.split(' '));
const param = (payload, key) => {
  if (typeof payload[key] !== 'string' || !payload[key].trim()) throw appError(400, `${key} is required`);
  return encodeURIComponent(payload[key]);
};
const withoutId = ({ id, ...rest }) => rest;
const routeTable = {
  style: ['PUT', () => '/style'],
  harness: ['PUT', p => `/harnesses/${param(p, 'provider')}`, p => ({ enabled: p.enabled })],
  'account-add': ['POST', () => '/accounts'],
  'account-update': ['PUT', p => `/accounts/${param(p, 'id')}`, withoutId],
  'account-remove': ['DELETE', p => `/accounts/${param(p, 'id')}`, () => ({})],
  'account-restore': ['POST', p => `/accounts/${param(p, 'id')}/restore`, () => ({})],
  balancing: ['PUT', () => '/balancing'], model: ['PUT', () => '/models'],
  'models-heads-up': ['POST', () => '/models/heads-up'],
  'template-create': ['POST', () => '/templates'],
  'template-update': ['PUT', p => `/templates/${param(p, 'id')}`, withoutId],
  'template-delete': ['DELETE', p => `/templates/${param(p, 'id')}`, () => ({})],
  'lessons-update': ['PUT', p => `/lessons/${param(p, 'role')}`, p => ({ edits: p.edits, removals: p.removals })],
  'lesson-restore': ['POST', p => `/lessons/${param(p, 'role')}/restore`, p => ({ id: p.id, vid: p.vid })],
  'lesson-keep': ['POST', p => `/lessons/${param(p, 'role')}/keep`, p => ({ id: p.id })],
  'lesson-waiting': ['POST', p => `/lessons/${param(p, 'role')}/waiting`, p => ({ wid: p.wid, action: p.action })],
};
async function changeSetting(hub, input) {
  const { target, payload } = input;
  if (typeof target !== 'string' || !target.trim() || !payload || typeof payload !== 'object' || Array.isArray(payload) || ![Object.prototype, null].includes(Object.getPrototypeOf(payload))) throw appError(400, 'target and object payload are required');
  if (target === 'preferences') {
    if (Object.hasOwn(payload, 'assistant')) throw appError(403, 'the assistant cannot change its own on/off setting; change it under Settings → Assistant and project leads');
    const keys = Object.keys(payload);
    if (!keys.length) throw appError(400, 'preferences payload must name at least one setting');
    for (const key of keys) if (!preferenceKeys.has(key)) throw appError(400, `unsupported preference key: ${key}`);
    return { ok: true, result: (await routes.invokeSettings(hub, 'PUT', '/preferences', payload)).body };
  }
  if (target === 'diagram-sensitivity') {
    const res = await routes.invokeSettings(hub, 'POST', '/diagram-sensitivity', payload);
    return res.status === 200 ? { ok: true, result: res.body } : { ok: false, error: 'one or more machines did not update diagram sensitivity', result: res.body };
  }
  if (target === 'background') {
    const background = require('./background.js');
    let result;
    if (payload.action === 'opacity') {
      if (!Number.isInteger(payload.opacity) || payload.opacity < 0 || payload.opacity > 100 || (payload.revision !== undefined && (!Number.isSafeInteger(payload.revision) || payload.revision < 0))) throw appError(400, 'invalid background opacity or revision');
      const current = await background.metadata(hub);
      if (!current.image_id) throw appError(400, 'no background image is set');
      result = await background.commit(hub, payload.revision ?? current.revision, payload.opacity, current.image_id, current.media_type, null);
    } else if (payload.action === 'remove') {
      if (!Number.isSafeInteger(payload.revision) || payload.revision < 0) throw appError(400, 'background remove requires revision');
      result = await background.commit(hub, payload.revision, 35, null, null, null);
    } else throw appError(400, 'background action must be opacity or remove');
    return { ok: true, result };
  }
  if (!Object.hasOwn(routeTable, target)) throw appError(400, 'unsupported setting target');
  const [method, path, body = p => p] = routeTable[target];
  return { ok: true, result: (await routes.invokeSettings(hub, method, path(payload), body(payload))).body };
}
module.exports = { baseChoice, dispatch, run, threadRow, threadDetail, pairBudgetStart, pairLimitState, enforcePairLimit, recordPeerMessage };
