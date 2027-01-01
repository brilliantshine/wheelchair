'use strict';

const crypto = require('node:crypto');
const { appError } = require('../state');
const { addCard } = require('../cards');
const { allPages } = require('../linear-board');
const { validateResource, findExisting } = require('../linear/resources');
const { HOLD } = require('./upkeep');

const ALLOWED_KEYS = ['resource', 'name', 'team', 'type', 'key', 'color'];
const RESOURCE_NOUN = { label: 'label', team: 'team', state: 'workflow state', project: 'project' };
const WORKSPACE_CHANGED_PRESS = 'This project now uses another Linear workspace. Ask your project lead again.';
const SIGNED_OUT = HOLD['signed-out'];

function parseTeamRef(value) {
  const match = /^#(\d+)$/.exec(value);
  return match ? Number(match[1]) : null;
}

function toAppError(error) {
  if (Number.isInteger(error?.status)) return error;
  if (['ended', 'signed-out', 'not-connected'].includes(error?.kind)) return appError(409, SIGNED_OUT);
  if (error?.kind === 'workspace-changed') return appError(409, WORKSPACE_CHANGED_PRESS);
  if (['offline', 'busy', 'linear-error'].includes(error?.kind)) return appError(503, 'Linear is unavailable.');
  if (error?.kind === 'invalid') return appError(422, 'Invalid Linear creation request.');
  return error;
}

function resourceInput(raw, teamId) {
  const candidate = { name: raw.name };
  if (raw.type !== undefined) candidate.type = raw.type;
  if (raw.key !== undefined) candidate.key = raw.key;
  if (raw.color !== undefined) candidate.color = raw.color;
  if (raw.resource === 'team') {
    if (raw.team !== undefined) candidate.team = raw.team;
  } else if (raw.resource === 'project') {
    if (teamId !== undefined) candidate.team_ids = [teamId];
  } else if (teamId !== undefined) {
    candidate.team_id = teamId;
  }
  return candidate;
}

async function prepareItems(linear, rawItems) {
  const needsTeams = rawItems.some(item => item.team !== undefined && parseTeamRef(item.team) === null);
  const teams = needsTeams ? await allPages(after => linear.teams({ after })) : [];
  const prepared = [];
  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)
      || Object.keys(raw).some(key => !ALLOWED_KEYS.includes(key))
      || !Object.hasOwn(RESOURCE_NOUN, raw.resource)
      || typeof raw.name !== 'string'
      || Object.values(raw).some(value => typeof value !== 'string')) {
      throw appError(422, 'Invalid Linear creation item.');
    }
    let teamRef = null;
    let teamId;
    let teamName = null;
    if (raw.team !== undefined) {
      if (raw.resource === 'team') throw appError(422, 'A team cannot belong to another team.');
      const parsed = parseTeamRef(raw.team);
      if (parsed !== null) {
        const refIndex = parsed - 1;
        if (parsed < 1 || refIndex >= i || prepared[refIndex].resource !== 'team') {
          throw appError(422, `${raw.team} is not a team earlier on this card.`);
        }
        teamRef = refIndex;
        teamId = prepared[refIndex].id;
        teamName = prepared[refIndex].name;
      } else {
        const team = teams.find(entry => entry.key === raw.team);
        if (!team) throw appError(422, 'Linear has no such team.');
        teamId = team.id;
        teamName = team.name;
      }
    }
    let clean;
    try {
      clean = validateResource(raw.resource, resourceInput(raw, teamId));
    } catch (error) {
      if (error?.kind === 'invalid') {
        throw appError(422, `Invalid ${RESOURCE_NOUN[raw.resource]} details.`);
      }
      throw error;
    }
    // A state or label under a team this card creates cannot exist yet; a project name is workspace-wide.
    if (teamRef === null || raw.resource === 'project') {
      const existing = await findExisting(linear, raw.resource, {
        name: clean.name,
        ...(clean.team_id !== undefined ? { team_id: clean.team_id } : {}),
        ...(clean.type !== undefined ? { type: clean.type } : {}),
      });
      if (existing) {
        throw appError(422, `Linear already has a ${RESOURCE_NOUN[raw.resource]} named ${clean.name}.`);
      }
    }
    prepared.push({
      id: crypto.randomUUID(),
      resource: raw.resource,
      name: clean.name,
      ...(raw.team !== undefined ? { team: raw.team } : {}),
      ...(teamRef !== null ? { team_ref: teamRef } : {}),
      ...(teamName !== null ? { team_name: teamName } : {}),
      ...(clean.team_id !== undefined ? { team_id: clean.team_id } : {}),
      ...(clean.team_ids !== undefined ? { team_ids: clean.team_ids } : {}),
      ...(clean.type !== undefined ? { type: clean.type } : {}),
      ...(clean.key !== undefined ? { key: clean.key } : {}),
      ...(clean.color !== undefined ? { color: clean.color } : {}),
    });
  }
  return prepared;
}

async function ask(owner, source, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || typeof input.why !== 'string' || !input.why.trim() || input.why.length > 300
    || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 20) {
    throw appError(422, 'Invalid Linear creation request.');
  }
  const scope = { machine: source.machine, project: source.project };
  const context = await owner.context(scope);
  if (!context.linear || context.signedOut || !context.identity) throw appError(409, SIGNED_OUT);
  let prepared;
  try {
    prepared = await prepareItems(context.linear, input.items);
  } catch (error) {
    throw toAppError(error);
  }
  const workspaceId = context.identity.workspace.id;
  const personId = context.identity.person.id;
  const workspaceName = context.identity.workspace.name;
  const team = context.entry?.follow?.kind === 'team' ? context.entry.follow.name : null;
  const hub = owner.hub;
  return hub.withThread(source.id, async () => {
    const thread = await hub.thread(source.id);
    require('../handoff.js').refuseFrozen(hub, thread);
    if (thread.archived) throw appError(409, 'thread is archived');
    const latest = await owner.context(scope);
    if (!latest.linear || latest.signedOut || !latest.identity) throw appError(409, SIGNED_OUT);
    if (latest.identity.workspace.id !== workspaceId || latest.identity.person.id !== personId) {
      throw appError(409, WORKSPACE_CHANGED_PRESS);
    }
    const session = (thread.sessions || []).findLast(s => s.role === 'lead' && s.live)?.name || null;
    const card = addCard(thread, {
      kind: 'linear_create',
      why: input.why.trim(),
      workspace: workspaceName,
      workspace_id: workspaceId,
      person_id: personId,
      team,
      items: prepared,
      results: [],
      approved: null,
      sending: null,
      finished_at: null,
    }, { session });
    await hub.save(thread);
    return { ok: true, id: card.id };
  });
}

async function press(owner, hub, thread, card, input, { prefix, attribute }) {
  if (thread.archived) throw appError(409, 'thread is archived');
  if (input.action !== 'picked' || !['create', "don't create"].includes(input.value)) throw appError(400, 'unknown card press');
  if (card.answered) throw appError(422, 'card is already answered');
  const at = new Date(owner.hub.now()).toISOString();
  const context = await owner.context({ machine: thread.machine, project: thread.project });
  if (context.identity && context.identity.workspace.id !== card.workspace_id) throw appError(409, WORKSPACE_CHANGED_PRESS);
  if (input.value === 'create') {
    if (!context.linear || context.signedOut || !context.identity) throw appError(409, SIGNED_OUT);
    if (context.identity.person.id !== card.person_id) throw appError(409, WORKSPACE_CHANGED_PRESS);
    card.answered = true;
    card.answered_at = at;
    attribute();
    card.answered_action = 'picked';
    card.answered_value = input.value;
    card.approved = { workspace_id: context.identity.workspace.id, person_id: context.identity.person.id, at };
    thread.user_at = at;
    await hub.save(thread);
    setImmediate(() => { if (!owner.closed) kick(owner); });
    return { queued: false, approved: true };
  }
  card.answered = true;
  card.answered_at = at;
  attribute();
  card.answered_action = 'picked';
  card.answered_value = input.value;
  card.finished_at = at;
  thread.user_at = at;
  const text = "picked: don't create";
  const { lead } = await runner.queueLeadMessage(hub, thread, `${prefix}[card ${card.id}] ${text}`);
  if (!lead) await hub.save(thread);
  return { queued: Boolean(lead?.live), text };
}

const runner = require('./creations-run');

function kick(owner) { return runner.kick(owner); }

function tick(owner) { return runner.tick(owner); }

function close(owner) { return runner.close(owner); }

function bind(owner) {
  return {
    ask: (source, input) => ask(owner, source, input),
    press: (hub, thread, card, input, helpers) => press(owner, hub, thread, card, input, helpers),
    kick: () => kick(owner),
    tick: () => tick(owner),
    close: () => close(owner),
  };
}

module.exports = { ask, press, kick, tick, close, bind, RESOURCE_NOUN, WORKSPACE_CHANGED_PRESS, SIGNED_OUT };
