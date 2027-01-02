'use strict';

const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const assert = require('node:assert/strict');
const { Hub } = require('../../app/hub');
const settings = require('../../app/settings');
const linearRoutes = require('../../app/linear/routes');
const { emptyEntry } = require('../../app/linear-board/store');
const { startFakeLinear } = require('./linear');
const { runDir } = require('../../../test-support/run-dir');

const ORIGIN = 'http://127.0.0.1:4567';
const PROJECT = { machine: 'hub', path: '/project' };
const MACHINE_SECRET = 'lc-hub-test-secret';

async function until(check) {
  const deadline = Date.now() + 3000;
  while (!await check()) {
    if (Date.now() >= deadline) throw Error('condition not reached');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

async function startFakeMachine(t, { handler = null } = {}) {
  const requests = [];
  const sockets = new Set();
  let respond = handler || (() => ({ status: 200, body: { ok: true, disposition: 'accepted' } }));
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    requests.push({ method: req.method, url: req.url, body });
    const reply = await respond({ method: req.method, url: req.url, body });
    res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply.body ?? { ok: true }));
  });
  server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    return new Promise(resolve => server.close(resolve));
  });
  return {
    port: server.address().port,
    secret: MACHINE_SECRET,
    requests,
    setHandler(fn) { respond = fn; },
    submits() { return requests.filter(r => /\/submit$/.test(r.url)); },
  };
}

async function linearRoute(hub, method, action, value = {}, origin = ORIGIN) {
  const req = Readable.from([Buffer.from(JSON.stringify(value))]);
  req.method = method;
  req.headers = { origin };
  let result;
  const url = action.startsWith('project?') ? `${ORIGIN}/?${action.split('?')[1]}` : ORIGIN;
  await linearRoutes.handle(hub, req, {}, new URL(url), action ? ['settings', 'linear', action.split('?')[0]] : ['settings', 'linear'], (_, status, body) => { result = { status, body }; });
  return result;
}

async function connectWorkspace(ctx, { project = PROJECT, clientId = 'invented-client', from = null, waiting = 0, approveIn = null } = {}) {
  if (approveIn) ctx.fake.approveIn(approveIn);
  const start = await linearRoute(ctx.hub, 'POST', 'sign-in', { project, client_id: clientId, from, waiting });
  const reply = await fetch(start.body.url, { redirect: 'manual' });
  const loc = new URL(reply.headers.get('location'));
  const returned = await linearRoute(ctx.hub, 'POST', 'return', { state: loc.searchParams.get('state'), code: loc.searchParams.get('code') });
  assert.equal(returned.body.outcome, 'connected');
  return returned;
}

async function commentRoute(ctx, payload, secret = MACHINE_SECRET) {
  const req = Readable.from([Buffer.from(JSON.stringify(payload))]);
  req.method = 'POST';
  req.headers = { 'x-wheelchair-machine-secret': secret };
  let status, body;
  const response = { writeHead(code) { status = code; }, end(raw) { body = JSON.parse(raw); } };
  await require('../../app/routes').handle(ctx.hub, req, response, new URL(`${ORIGIN}/wheelchair/api/machine/linear-comment`), true);
  return { status, body };
}

async function startHubOn(t, dir, fake, now, { machine = null } = {}) {
  const prev = process.env.WHEELCHAIR_LINEAR_TEST_URL;
  process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
  const hub = new Hub({ stateDir: dir, now, origins: { loopback: ORIGIN }, linearTickInterval: 60000, codeVersion: 'invented' });
  try {
    await hub.init();
    if (hub.linearPromise) await hub.linearPromise;
  } finally {
    if (prev === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL;
    else process.env.WHEELCHAIR_LINEAR_TEST_URL = prev;
  }
  hub.linear.baseUrl = fake.url;
  t.after(() => hub.close());
  if (machine) {
    await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', host: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  }
  return hub;
}

async function setupComments(t, { withMachine = false, machineHandler = null } = {}) {
  let time = 1800000000000;
  const now = () => time;
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-comments-'));
  const fake = await startFakeLinear({ now });
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  const machine = withMachine ? await startFakeMachine(t, { handler: machineHandler }) : null;
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({
    hub: machine
      ? { name: 'hub', host: '127.0.0.1', port: machine.port, secret: machine.secret }
      : { name: 'hub', secret: MACHINE_SECRET },
  }));
  const hub = await startHubOn(t, dir, fake, now);
  t.after(() => fake.close());
  return { hub, fake, dir, now, machine, advance(ms) { time += ms; }, iso(offsetMs = 0) { return new Date(time + offsetMs).toISOString(); } };
}

function makeThread({ id, machine = 'hub', project = '/project', leadName = null, sessionInstance = null, live = true, status = 'ready', ready = null, turnEnded = true, archived = false, handedOff = false, imported = false, projectLead = false, stopPending = false, endReason = null, leadStartError = null, leadError = null, generation = 0, handoffOp = null }) {
  const name = leadName || `wc-${id}-lead`;
  const isReady = ready !== null ? ready : (live && status === 'ready');
  return {
    id,
    machine,
    project,
    title: `Thread ${id}`,
    created_at: '2027-01-01T00:00:00.000Z',
    sessions: name ? [{
      name,
      role: 'lead',
      live,
      status,
      ready: isReady,
      turn_ended: turnEnded,
      created_at: '2027-01-01T00:00:00.000Z',
      queue: [],
      ...(sessionInstance ? { session_instance: sessionInstance } : {}),
      ...(endReason ? { end_reason: endReason } : {}),
      ...(leadError ? { error: leadError } : {}),
    }] : [],
    cards: [],
    queues: {},
    active_lead: name || undefined,
    archived,
    ...(handedOff ? { handed_off: { at: '2027-01-01T00:00:00.000Z', head: 'abc' } } : {}),
    ...(imported ? { imported: { at: '2027-01-01T00:00:00.000Z' } } : {}),
    ...(projectLead ? { project_lead: true, project_lead_generation: generation } : {}),
    ...(stopPending ? { stop_pending: true } : {}),
    ...(leadStartError ? { lead_start_error: leadStartError } : {}),
    ...(handoffOp ? { handoff_op: handoffOp } : {}),
  };
}

async function seedBoardProject(hub, { machine = 'hub', project = '/project', workspaceId = 'workspace', personId = 'person', on = true, follow = on ? { kind: 'project', id: 'proj-1' } : null, links = {}, issues = {}, runs = {}, parts = {}, updatesSince = null }) {
  const key = settings.projectKey(machine, project);
  await hub.linearBoard.store.change(key, draft => {
    Object.assign(draft, emptyEntry({ machine, path: project }), {
      on,
      workspace_id: workspaceId,
      read_workspace: workspaceId,
      read_person: personId,
      follow,
      links,
      issues,
    });
    draft.updates.since = updatesSince;
    draft.updates.runs = runs;
    draft.updates.parts = parts;
  });
  return key;
}

function seedFakeIssue(target, { id = 'issue-1', identifier = 'ABC-1', url = 'https://linear.app/example/issue/ABC-1', teamId = 'team-1', projectId = 'proj-1', updatedAt = '2027-01-01T00:00:00.000Z' } = {}) {
  const record = {
    id,
    identifier,
    url,
    title: `Issue ${identifier}`,
    team: { id: teamId },
    project: projectId ? { id: projectId } : null,
    state: { id: 'state' },
    assignee: { id: 'person' },
    creator: { id: 'person' },
    labelIds: [],
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt,
    archivedAt: null,
  };
  target.data.issues.push(record);
  return record;
}

function seedFakeComment(target, { id, issueId = 'issue-1', parentId = null, userId = 'teammate', userName = 'Teammate', body = 'Hello', createdAt = '2027-01-01T00:01:00.000Z', updatedAt = '2027-01-01T00:01:00.000Z', agentWritten = false }) {
  const existing = target.data.comments.find(c => c.id === id);
  if (existing) {
    Object.assign(existing, { issueId, parentId, user: { id: userId, name: userName }, body, updatedAt });
  } else {
    target.data.comments.push({ id, issueId, parentId, user: { id: userId, name: userName }, body, createdAt, updatedAt });
  }
  return {
    id,
    issue_id: issueId,
    parent_id: parentId,
    author: { id: userId, name: userName },
    body,
    created_at: createdAt,
    updated_at: updatedAt,
    agent_written: agentWritten,
  };
}

// Scrubbed IssueNotification row shaped like T1's real MentionNotifications GraphQL result.
function seedNotification(target, { id, commentId, issueId = 'issue-1', personId = 'person', type = 'issueCommentMention', category = 'mentions', createdAt, updatedAt = createdAt, readAt = null, archivedAt = null }) {
  target.data.notifications.push({
    id,
    type,
    category,
    commentId,
    issueId,
    user: { id: personId },
    createdAt,
    updatedAt,
    readAt,
    archivedAt,
  });
}

async function initRealFeeds(ctx, ws, { positionIso = null } = {}) {
  await ctx.hub.linearComments.syncWatchers();
  await ws.changes.join(await settings.load(ctx.hub));
  const pos = positionIso || ctx.iso(0);
  ws.changes.data.positions = { issue: pos, comment: pos };
  ws.changes.lastCheck = ctx.now();
  return ws.notifications.check();
}

async function pollNotifications(ctx, ws, { advanceMs = 60000 } = {}) {
  if (advanceMs) ctx.advance(advanceMs);
  return ws.notifications.check();
}

async function pollChanges(ctx, ws, { advanceMs = 0 } = {}) {
  if (advanceMs) ctx.advance(advanceMs);
  await ws.changes.check();
  ws.changes.deliver(await settings.load(ctx.hub));
}

function queuedCommentEntries(thread, leadName = null) {
  const session = leadName
    ? (thread.sessions || []).find(s => s.name === leadName)
    : (thread.sessions || []).find(s => s.role === 'lead' && s.live);
  return (session?.queue || []).filter(entry => entry.source === 'linear-comment');
}

function commentRef(hub, workspaceId, commentId) {
  return hub.linearComments.store.data.workspaces[workspaceId]?.comments?.[commentId]?.active_offer?.ref || null;
}

async function seedClaimedComments(hub, workspaceId, key, rev, specs) {
  await hub.linearComments.store.mutate(tx => {
    const ws = tx.workspace(workspaceId);
    for (const [cid, outgoing, person, mayExist, admitted] of specs) {
      ws.comments[cid] = {
        id: cid, issue_id: 'issue-1', parent_id: null, revision: rev, account_person_id: person,
        mention_verified: true, status: 'claimed', route_retired: 'workspace-changed',
        owner: { role: 'project', project_key: key },
        claim: { claim_id: `cl-${cid}`, outgoing_id: outgoing, revision: rev, issue_id: 'issue-1', parent_id: cid, project_key: key, account_person_id: person, owner: { role: 'project', project_key: key }, session_name: 'pl', session_instance: null, admitted, may_exist: mayExist },
        active_offer: null,
      };
    }
    return true;
  });
}

module.exports = {
  ORIGIN,
  PROJECT,
  MACHINE_SECRET,
  until,
  startFakeMachine,
  linearRoute,
  connectWorkspace,
  commentRoute,
  startHubOn,
  setupComments,
  makeThread,
  seedBoardProject,
  seedFakeIssue,
  seedFakeComment,
  seedNotification,
  initRealFeeds,
  pollNotifications,
  pollChanges,
  queuedCommentEntries,
  commentRef,
  seedClaimedComments,
};
