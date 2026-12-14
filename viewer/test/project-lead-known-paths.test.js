'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeDir } = require('./helpers/server');
const { Hub } = require('../app/hub');
const settings = require('../app/settings');
const lead = require('../app/project-lead');
const { dispatch } = require('../app/project-lead-actions');
const { emptyThread } = require('../app/threads');

test('saved nested project without threads owns its paths', async () => {
  const hub = new Hub({ stateDir: await makeDir('saved-project-path-') });
  await hub.state.init();
  hub.machines = async () => ({ hub: { name: 'hub' } });
  const project = '/x/one';
  const nested = '/x/one/nested';
  await settings.update(hub, value => {
    value.project_leads = 'on';
    value.saved_dirs.push({ machine: 'hub', path: nested, name: 'Nested' });
  });
  const source = { ...emptyThread({ machine: 'hub', project }), project_lead: true,
    sessions: [{ name: 'test-project-lead', role: 'lead', live: true }] };
  source.sessions[0].worktree = `/tmp/project-lead-${source.id}`;
  const local = emptyThread({ machine: 'hub', project });
  await hub.save(source);
  await hub.save(local);
  const saved = await lead.status(hub, { machine: 'hub', project: nested });
  assert.equal(saved.project.path, nested);
  assert.equal(saved.thread, null);
  hub.chat = async () => ({ items: [
    { type: 'human', text: 'Open /x/one/local.js' },
    { type: 'human', text: 'Open /x/one/nested/file.js' },
  ] });
  const result = await dispatch(hub, { calling_session: 'test-project-lead', action: 'thread', thread: local.id });
  assert.deepEqual(result.recent.map(item => item.text), ['Open /x/one/local.js']);
});
