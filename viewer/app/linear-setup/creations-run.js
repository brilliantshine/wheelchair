'use strict';

const { allPages } = require('../linear-board');
const { table, findExisting } = require('../linear/resources');
const { sentence } = require('../linear/refusals');
const { snapshotsFor, isPendingLinearCreate } = require('../thread-work');

const states = new WeakMap();

const nowIso = owner => new Date(owner.hub.now()).toISOString();

function sameApproved(context, approved) {
  return Boolean(context.linear && !context.signedOut && context.identity
    && context.identity.workspace.id === approved.workspace_id
    && context.identity.person.id === approved.person_id);
}

function itemTeamName(card, item) {
  if (item.team_ref !== undefined) return card.items[item.team_ref]?.name;
  return item.team_name || undefined;
}

function buildWriteInput(card, item) {
  let teamId = item.team_id;
  if (item.team_ref !== undefined) {
    const parentResult = card.results[item.team_ref];
    if (!parentResult) return { wait: true };
    if (parentResult.status === 'refused') return { parentFailed: card.items[item.team_ref].name };
    teamId = parentResult.real_id || card.items[item.team_ref].id;
  }
  const input = { name: item.name };
  if (item.resource === 'label') {
    if (item.color !== undefined) input.color = item.color;
    if (teamId !== undefined) input.team_id = teamId;
  } else if (item.resource === 'team') {
    if (item.key !== undefined) input.key = item.key;
  } else if (item.resource === 'state') {
    input.team_id = teamId;
    input.type = item.type;
    input.color = item.color;
  } else if (item.resource === 'project') {
    input.team_ids = teamId !== undefined ? [teamId] : item.team_ids;
  }
  const lookup = { name: input.name };
  if (item.resource === 'label' && input.team_id !== undefined) lookup.team_id = input.team_id;
  if (item.resource === 'state') { lookup.team_id = input.team_id; lookup.type = input.type; }
  return { input, lookup };
}

function summaryText(card) {
  const created = card.results.filter(row => row?.status === 'created').length;
  const already = card.results.filter(row => row?.status === 'already').length;
  const refused = card.results.filter(row => row?.status === 'refused').length;
  const parts = [];
  if (created) parts.push(`${created} created`);
  if (already) parts.push(`${already} already there`);
  if (refused) parts.push(`${refused} not created`);
  const lines = card.items.map((item, idx) => {
    const res = card.results[idx];
    if (res?.status === 'created') return `- ${item.name}: Created`;
    if (res?.status === 'already') return `- ${item.name}: Already there`;
    return `- ${item.name}: Not created — ${res?.text || ''}`;
  });
  return [`[card ${card.id}] Linear: ${parts.join(', ')}`, ...lines].join('\n');
}

function workspaceRefusal(mayExist, at) {
  return {
    status: 'refused',
    kind: 'workspace-changed',
    ...(mayExist ? { may_exist: true } : {}),
    text: sentence({ kind: 'workspace-changed', may_exist: Boolean(mayExist) }),
    at,
  };
}

async function findById(linear, resource, id) {
  const spec = table[resource];
  return (await allPages(after => linear[spec.list]({ after }))).find(row => row.id === id);
}

async function addBoardLabel(owner, thread, record) {
  if (!record) return;
  const scope = { machine: thread.machine, project: thread.project };
  const project = await owner.hub.linearBoard.project(scope);
  if (await owner.hub.linearBoard.store.get(project.key)) {
    await owner.hub.linearBoard.addLabel(scope, record);
  }
}

async function queueLeadMessage(hub, thread, text, options = {}) {
  const followRecovery = require('../project-follow-recovery');
  const recoveryHold = Boolean(thread.project_lead && (followRecovery.hasPendingRecovery(thread) || followRecovery.hasUncertainFollowUpdate(thread)));
  const lead = followRecovery.heldQueueTarget(thread);
  const deliverable = Boolean(lead?.live && !recoveryHold);
  if (lead) await hub.enqueue(thread, lead.name, text, 'card', false, { ...options, ...(deliverable ? {} : { deliver: false }) });
  return { lead, deliverable };
}

async function finishLocked(owner, threadId, cardId, mutate) {
  let deliverTo = null;
  const hub = owner.hub;
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const card = (thread.cards || []).find(item => item.id === cardId);
    if (!card || !card.approved || card.finished_at || card.retracted_at || card.replaced) return;
    if (mutate) mutate(card, nowIso(owner));
    if (card.items.some((_, idx) => !card.results[idx])) return;
    card.sending = null;
    card.finished_at = nowIso(owner);
    const { lead, deliverable } = await queueLeadMessage(hub, thread, summaryText(card), { save: false, deliver: false });
    if (deliverable) deliverTo = lead.name;
    await hub.save(thread);
  });
  if (deliverTo) await deliverLead(owner, threadId, deliverTo);
}

async function deliverLead(owner, threadId, name) {
  if (owner.closed) return;
  const hub = owner.hub;
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const target = (thread.sessions || []).find(s => s.name === name);
    if (target) await require('../sessions').deliver(hub, thread, target);
  }).catch(() => {});
}

function finishWorkspaceChanged(owner, threadId, cardId, mayExistIndex) {
  return finishLocked(owner, threadId, cardId, (card, at) => {
    const sendingIndex = mayExistIndex !== undefined ? mayExistIndex : card.sending;
    for (let idx = 0; idx < card.items.length; idx++) {
      if (!card.results[idx]) card.results[idx] = workspaceRefusal(idx === sendingIndex, at);
    }
  });
}

async function saveItemResult(owner, threadId, cardId, index, result) {
  await owner.hub.withThread(threadId, async () => {
    const thread = await owner.hub.thread(threadId);
    const card = (thread.cards || []).find(item => item.id === cardId);
    if (!card || !card.approved || card.finished_at || card.retracted_at || card.replaced) return;
    if (card.results[index]) return;
    card.results[index] = result;
    if (card.sending === index) card.sending = null;
    await owner.hub.save(thread);
  });
}

async function markSending(owner, threadId, cardId, index) {
  return owner.hub.withThread(threadId, async () => {
    const thread = await owner.hub.thread(threadId);
    const card = (thread.cards || []).find(item => item.id === cardId);
    if (!card || !card.approved || card.finished_at || card.retracted_at || card.replaced || card.results[index]) return false;
    if (card.sending !== index) {
      card.sending = index;
      await owner.hub.save(thread);
    }
    return true;
  });
}

async function stepCard(owner, threadId, cardId) {
  if (owner.closed) return false;
  const thread = await owner.hub.thread(threadId);
  const card = (thread.cards || []).find(item => item.id === cardId);
  if (!card || !card.approved || card.finished_at || card.retracted_at || card.replaced) return false;
  const index = card.items.findIndex((_, idx) => !card.results[idx]);
  if (index < 0) {
    await finishLocked(owner, threadId, cardId);
    return false;
  }
  const scope = { machine: thread.machine, project: thread.project };
  const context = await owner.context(scope);
  if (!sameApproved(context, card.approved)) {
    await finishWorkspaceChanged(owner, threadId, cardId);
    return false;
  }
  const item = card.items[index];
  const built = buildWriteInput(card, item);
  if (built.wait) return false;
  if (built.parentFailed) {
    await saveItemResult(owner, threadId, cardId, index, {
      status: 'refused', kind: 'parent-failed',
      text: sentence({ kind: 'parent-failed', parent: built.parentFailed }), at: nowIso(owner),
    });
    return true;
  }
  const writeKey = `linear-card:${card.id}:${index}`;
  const receipt = context.linear.writes.get(writeKey);
  if (receipt && receipt.status !== 'settled') {
    await markSending(owner, threadId, cardId, index);
    return false;
  }
  if (receipt && receipt.status === 'settled') {
    if (receipt.ok) {
      if (item.resource === 'label') {
        const record = receipt.record || await findById(context.linear, item.resource, item.id);
        await addBoardLabel(owner, thread, record);
      }
      await saveItemResult(owner, threadId, cardId, index, {
        status: 'created', text: 'Created.', real_id: receipt.record?.id || item.id, at: nowIso(owner),
      });
      return true;
    }
    if (receipt.kind === 'workspace-changed') {
      await finishWorkspaceChanged(owner, threadId, cardId, receipt.may_exist ? index : null);
      return false;
    }
    const role = await context.linear.role();
    const text = sentence({
      kind: receipt.kind, resource: item.resource, name: item.name, type: item.type,
      team: itemTeamName(card, item), workspace: context.identity.workspace.name, role,
    });
    await saveItemResult(owner, threadId, cardId, index, { status: 'refused', kind: receipt.kind, text, at: nowIso(owner) });
    return true;
  }
  const spec = table[item.resource];
  if (card.sending === index) {
    const existingById = await findById(context.linear, item.resource, item.id);
    if (existingById) {
      if (item.resource === 'label') await addBoardLabel(owner, thread, existingById);
      await saveItemResult(owner, threadId, cardId, index, {
        status: 'created', text: 'Created.', real_id: existingById.id, at: nowIso(owner),
      });
      return true;
    }
  }
  const existing = await findExisting(context.linear, item.resource, built.lookup);
  if (existing) {
    if (item.resource === 'label') await addBoardLabel(owner, thread, existing);
    await saveItemResult(owner, threadId, cardId, index, {
      status: 'already', text: 'Already there.', real_id: existing.id, at: nowIso(owner),
    });
    return true;
  }
  const hadSending = card.sending === index;
  if (!await markSending(owner, threadId, cardId, index)) return false;
  const latest = await owner.context(scope);
  if (!sameApproved(latest, card.approved)) {
    await finishWorkspaceChanged(owner, threadId, cardId, hadSending ? index : null);
    return false;
  }
  try {
    await latest.linear.writes.add({
      key: writeKey, id: item.id, op: spec.op, input: built.input,
      owner: { workspace_id: card.approved.workspace_id, person_id: card.approved.person_id },
    });
  } catch (error) {
    if (error?.kind === 'invalid') {
      const role = await latest.linear.role();
      const text = sentence({
        kind: 'invalid', resource: item.resource, name: item.name, type: item.type,
        team: itemTeamName(card, item), workspace: latest.identity.workspace.name, role,
      });
      await saveItemResult(owner, threadId, cardId, index, { status: 'refused', kind: 'invalid', text, at: nowIso(owner) });
      return true;
    }
    if (['signed-out', 'ended', 'not-connected', 'workspace-changed'].includes(error?.kind)) {
      await finishWorkspaceChanged(owner, threadId, cardId, error.sent === false && !hadSending ? null : index);
      return false;
    }
    throw error;
  }
  return false;
}

async function runCard(owner, threadId, cardId) {
  try {
    while (!owner.closed && await stepCard(owner, threadId, cardId)) {}
  } catch (error) {
    if (['offline', 'busy', 'linear-error'].includes(error?.kind) || error?.server) return;
    if (['signed-out', 'ended', 'not-connected', 'workspace-changed'].includes(error?.kind)) {
      await finishWorkspaceChanged(owner, threadId, cardId);
      return;
    }
    throw error;
  }
}

async function runAll(owner) {
  const threads = await snapshotsFor(owner.hub, 'linear_create');
  for (const thread of threads) {
    if (owner.closed) return;
    for (const card of thread.cards || []) {
      if (!isPendingLinearCreate(card)) continue;
      try {
        await runCard(owner, thread.id, card.id);
      } catch (error) {
        console.error('linear creation card:', error?.name || 'Error');
      }
    }
  }
}

function kick(owner) {
  if (owner.closed) return null;
  let state = states.get(owner);
  if (state) { state.rerun = true; return state.promise; }
  state = { rerun: false, promise: null };
  state.promise = (async () => {
    do {
      state.rerun = false;
      await runAll(owner);
    } while (state.rerun && !owner.closed);
  })().catch(() => { console.error('linear creation runner: internal'); }).finally(() => {
    if (states.get(owner) === state) states.delete(owner);
  });
  states.set(owner, state);
  return state.promise;
}

function tick(owner) {
  return kick(owner);
}

async function close(owner) {
  const state = states.get(owner);
  if (state) await state.promise;
}

module.exports = { kick, tick, close, summaryText, queueLeadMessage };
