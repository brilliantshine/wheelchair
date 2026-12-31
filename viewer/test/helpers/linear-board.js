'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { runDir } = require('../../../test-support/run-dir');
const { Readable } = require('node:stream');
const { Hub } = require('../../app/hub');
const linearRoutes = require('../../app/linear/routes');
const boardRoutes = require('../../app/linear-board/routes');
const { startFakeLinear } = require('./linear');
const ORIGIN = 'http://127.0.0.1:4567';
const project = { machine: 'hub', project: '/project' };

async function setup(t, { machineName = 'hub', outageWorkspace = false, machine = null } = {}) {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-board-'));
  let time = Date.now();
  const now = () => time;
  const fake = await startFakeLinear({ now });
  const holds = [];
  const hold = fake.hold.bind(fake);
  fake.hold = op => {
    const value = hold(op);
    holds.push(value);
    return value;
  };
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  const clientId = outageWorkspace ? 'outage-client' : 'invented-client';
  if (outageWorkspace) {
    const workspace = fake.workspace({ id: 'workspace-outage', name: 'Workspace', urlKey: 'example', clientId, person: { id: 'person', name: 'Person' } });
    fake.data = workspace.data;
    fake.outage = workspace.outage;
    fake.holdAfterApplying = workspace.holdAfterApplying;
  }
  const port = machine?.port || 7374;
  const codeVersion = machine ? require('./app-machine').REPO_HEAD : 'test';
  const hub = new Hub({ stateDir: dir, origins: { loopback: ORIGIN }, codeVersion, now, linearTickInterval: 10 });
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ [machineName]: { name: machineName, address: '127.0.0.1', port, ...(machine ? { secret: machine.secret } : {}) } }));
  await fs.writeFile(path.join(dir, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port }));
  hub.linear.baseUrl = fake.url;
  hub.linear.attempts.client.baseUrl = fake.url;
  await hub.init();
  t.after(async () => {
    for (const held of holds) held.release();
    await hub.close();
    await fake.close();
  });
  async function signin(action, value) {
    const req = Readable.from([Buffer.from(JSON.stringify(value))]);
    req.method = 'POST'; req.headers = { origin: ORIGIN };
    let result;
    await linearRoutes.handle(hub, req, {}, new URL(ORIGIN), ['settings', 'linear', action], (_, status, body) => { result = { status, body }; });
    return result.body;
  }
  const start = await signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: clientId, from: null, waiting: 0 });
  const response = await fetch(start.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  return { hub, fake, signin, advance(ms) { time += ms; } };
}
async function boardRoute(ctx, method, action, body = {}) {
  const [route, raw] = action.split('?');
  const query = new URLSearchParams({ ...project, ...Object.fromEntries(new URLSearchParams(raw || '')) });
  let result;
  await boardRoutes.handle(ctx.hub, { method }, {}, new URL(`${ORIGIN}/?${query}`), ['linear-board', ...route.split('/')], body, (_, status, value) => { result = { status, body: value }; });
  return result.body;
}

async function until(check) {
  const deadline = Date.now() + 3000;
  while (!await check()) {
    if (Date.now() >= deadline) throw Error('condition not reached');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}
async function deadline(promise, label = 'held request') {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), 5000); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function issue(id, team, state, assignee, creator) {
  return { id, identifier: `ABC-${id}`, url: `https://example.invalid/${id}`, title: `Issue ${id}`, description: 'Description', team: { id: team }, state: { id: state }, assignee: assignee && { id: assignee }, creator: creator && { id: creator }, labelIds: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archivedAt: null };
}

async function linkedSetup(t, options) {
  const ctx = await setup(t, options);
  require('./linear-service').seedBoardWorkspace(ctx.fake);
  ctx.fake.data.states.push({ id: 'next', name: 'Next', type: 'unstarted', position: 2, team: { id: 'team-a' } }, { id: 'back', name: 'Back', type: 'backlog', position: 3, team: { id: 'team-a' } });
  ctx.fake.data.people.push({ id: 'person', name: 'Person', teamIds: ['team-a'] }, { id: 'other', name: 'Other', teamIds: ['team-a'] });
  ctx.fake.data.issues.push(issue('first', 'team-a', 'open-a', 'person', 'person'));
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } });
  const boards = require('../../app/boards');
  await until(async () => (await boards.getBoard(ctx.hub, project)).items.length === 1);
  return ctx;
}
async function thread(ctx, id, extra = {}) {
  const record = { ...require('../../app/threads').emptyThread(project), id, ...extra };
  await ctx.hub.save(record);
  return record;
}

async function appRoute(ctx, method, route, value = {}) {
  const req = Readable.from([Buffer.from(JSON.stringify(value))]);
  req.method = method; req.headers = {};
  let status, body;
  const response = { writeHead(code) { status = code; }, end(raw) { body = JSON.parse(raw); } };
  await require('../../app/routes').handle(ctx.hub, req, response, new URL(ORIGIN + '/wheelchair/api/' + route), false);
  return { status, body };
}


module.exports = { setup, boardRoute, until, deadline, issue, linkedSetup, thread, appRoute, project, ORIGIN };
