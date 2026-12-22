'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, event, waitForHubEffect } = require('./app.js');
const { makeDir } = require('./server.js');
const { Hub } = require('../../app/hub.js');
const settings = require('../../app/settings.js');
const { emptyThread } = require('../../app/threads.js');

const project = '/tmp/project';
const projectStatus = (c, id) => api(c, id === undefined ? '/project-lead' : '/project-lead?thread=' + id);
const preferences = (c, body) => api(c, '/settings/preferences', { method: 'PUT', body });
const post = (c, route, body = {}) => api(c, route, { method: 'POST', body });
const create = (c, machine = 'hub', projectPath = project) => post(c, '/project-leads', { machine, path: projectPath });

function refused(response, status, text) {
  assert.equal(response.status, status, JSON.stringify(response.body));
  assert.match(JSON.stringify(response.body), text);
}

async function seed(c, fields = {}) {
  const record = { ...emptyThread({ machine: 'hub', project }), ...fields };
  const dir = path.join(c.state, 'threads');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, record.id + '.json'), JSON.stringify(record));
  return record;
}

async function edit(c, id, change) {
  const file = path.join(c.state, 'threads', id + '.json');
  const record = JSON.parse(await fs.readFile(file, 'utf8'));
  change(record);
  await fs.writeFile(file, JSON.stringify(record));
  return record;
}

async function enableAndCreate(c) {
  assert.equal((await preferences(c, { project_leads: 'on' })).body.project_leads, 'on');
  const created = await create(c);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  return created.body.thread;
}

const savedLead = async (c, id) => JSON.parse(await fs.readFile(path.join(c.state, 'threads', id + '.json'), 'utf8'));
const sendMessage = (c, id, text) => post(c, `/threads/${id}/messages`, { text });
const starts = (c, id) => c.machine.calls.filter((call) => call.path === '/v1/sessions' && call.method === 'POST' && call.body.thread_id === id);

async function finishQueuedProjectLeadTurns(c, id, name, inputs) {
  const received = () => c.machine.sessions.get(name).submits || [];
  for (const input of inputs) {
    if (!received().some(text => text.startsWith(input))) await event(c, id, name, 'turn-ended');
    await waitForHubEffect(async () => {
      const saved = (await savedLead(c, id)).sessions.find(session => session.name === name);
      return received().some(text => text.startsWith(input)) && !saved.queue.some(entry => entry.text.startsWith(input));
    }, `the project lead's ${input} input to settle`);
  }
}

function readyCopy(record, name = 'project-lead-session') {
  record.active_lead = name;
  record.sessions = [{ name, role: 'lead', live: true, ready: true, status: 'ready',
    machine: record.machine, worktree: `/machine/worktrees/project/project-lead-${record.id}` }];
  return record;
}

async function actionFixture() {
  const hub = new Hub({ stateDir: await makeDir('project-lead-followup-') });
  await hub.state.init();
  await settings.update(hub, (value) => { value.project_leads = 'on'; });
  hub.machines = async () => ({ hub: { name: 'hub' }, remote: { name: 'remote' } });
  const source = readyCopy({ ...emptyThread({ machine: 'hub', project }), project_lead: true });
  const local = emptyThread({ machine: 'hub', project });
  const outside = { ...emptyThread({ machine: 'remote', project }), title: 'Outside project title' };
  const otherLead = { ...emptyThread({ machine: 'hub', project: '/other/project-path' }), project_lead: true };
  for (const record of [source, local, outside, otherLead]) await hub.save(record);
  const call = (action, extra = {}, machine = 'hub') => require('../../app/project-lead-actions.js').dispatch(hub, { calling_session: 'project-lead-session', action, ...extra }, machine);
  return { hub, source, local, outside, otherLead, call };
}

module.exports = {
  project,
  projectStatus,
  preferences,
  post,
  create,
  refused,
  seed,
  edit,
  enableAndCreate,
  savedLead,
  sendMessage,
  starts,
  finishQueuedProjectLeadTurns,
  readyCopy,
  actionFixture,
};
