'use strict';

// Spec "Hub" of new-thread-screen: GET /new-thread, saved directories, the default folder,
// the path check at thread start, and template scope over saved paths.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { api, close, event, setup, thread } = require('./helpers/app.js');
const { startMachine } = require('./helpers/app-machine.js');
const { freePort } = require('./helpers/server.js');

async function withContext(work) {
  const context = await setup();
  try { await work(context); } finally { await close(context); }
}

async function writeMachines(context, machines) {
  await fs.writeFile(path.join(context.state, 'machines.json'), JSON.stringify(machines));
}

function entry(machine) {
  return { address: '127.0.0.1', port: machine.port, secret: machine.secret };
}

const setFolder = (context, value) => api(context, '/settings/preferences', { method: 'PUT', body: { default_project_folder: value } });

test('GET /new-thread returns found repositories for the machine and passes folder_error on', async () => {
  await withContext(async (context) => {
    await setFolder(context, '~/code');
    context.machine.projects = { found: [{ name: 'alpha', path: '/home/fake/code/alpha' }] };
    const result = await api(context, '/new-thread');
    assert.equal(result.status, 200);
    assert.equal(result.body.machine, 'hub');
    assert.equal(result.body.default_folder, '~/code');
    assert.deepEqual(result.body.found, [{ name: 'alpha', path: '/home/fake/code/alpha' }]);
    assert.equal(result.body.found_error, undefined);
    assert.ok(context.machine.calls.some((call) => call.path === '/v1/projects'));
    context.machine.projects = { found: [], folder_error: 'does not exist' };
    const missing = await api(context, '/new-thread?machine=hub');
    assert.deepEqual(missing.body.found, []);
    assert.equal(missing.body.found_error, 'does not exist');
  });
});

test('GET /new-thread asks for no folder when none is set', async () => {
  await withContext(async (context) => {
    const result = await api(context, '/new-thread');
    assert.deepEqual(result.body.found, []);
    assert.equal(result.body.default_folder, '');
    assert.equal(context.machine.calls.some((call) => call.path === '/v1/projects'), false);
  });
});

test('GET /new-thread says an unreachable machine is not reachable and an old one needs updating', async () => {
  await withContext(async (context) => {
    const old = await startMachine('old-secret');
    old.projectsAvailable = false;
    try {
      await writeMachines(context, {
        hub: entry(context.machine),
        gone: { address: '127.0.0.1', port: await freePort(), secret: 'x' },
        old: entry(old),
      });
      await setFolder(context, '/srv');
      const gone = await api(context, '/new-thread?machine=gone');
      assert.equal(gone.status, 200);
      assert.deepEqual(gone.body.found, []);
      assert.equal(gone.body.found_error, 'gone is not reachable');
      const stale = await api(context, '/new-thread?machine=old');
      assert.equal(stale.status, 200);
      assert.equal(stale.body.found_error, 'old needs updating');
      assert.equal((await api(context, '/new-thread?machine=nobody')).status, 404);
    } finally { await old.stop(); }
  });
});

test('GET /new-thread lists hub first and folds the hub hostname entry into it', async () => {
  await withContext(async (context) => {
    await fs.writeFile(path.join(context.state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: context.machine.port }));
    await writeMachines(context, {
      hearth: { name: 'hearth', ...entry(context.machine) },
      zeta: { name: 'zeta', address: '127.0.0.2', port: 9, secret: 'x' },
      alpha: { name: 'alpha', address: '127.0.0.3', port: 9, secret: 'x' },
    });
    const result = await api(context, '/new-thread');
    assert.deepEqual(result.body.machines, ['hub', 'zeta', 'alpha']);
    assert.equal((await api(context, '/new-thread?machine=hearth')).status, 200);
  });
});

test('GET /new-thread filters saved directories by machine', async () => {
  await withContext(async (context) => {
    const other = await startMachine('other-secret');
    try {
      await writeMachines(context, { hub: entry(context.machine), other: entry(other) });
      assert.equal((await api(context, '/settings/saved-dirs', { method: 'POST', body: { name: 'one', path: '/srv/one', machine: 'hub' } })).status, 201);
      assert.equal((await api(context, '/settings/saved-dirs', { method: 'POST', body: { name: 'two', path: '/srv/two', machine: 'other' } })).status, 201);
      assert.deepEqual((await api(context, '/new-thread')).body.saved, [{ name: 'one', path: '/srv/one', machine: 'hub' }]);
      assert.deepEqual((await api(context, '/new-thread?machine=other')).body.saved, [{ name: 'two', path: '/srv/two', machine: 'other' }]);
    } finally { await other.stop(); }
  });
});

test('GET /new-thread previous comes from threads on that machine, newest first, hostname alias included', async () => {
  await withContext(async (context) => {
    await fs.writeFile(path.join(context.state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: context.machine.port }));
    const other = await startMachine('other-secret');
    try {
      await writeMachines(context, {
        hearth: { name: 'hearth', ...entry(context.machine) },
        other: entry(other),
      });
      await thread(context, { project: '/srv/old', machine: 'hearth' });
      await thread(context, { project: '/srv/elsewhere', machine: 'other' });
      await thread(context, { project: '/srv/new', machine: 'hub' });
      await thread(context, { project: '/srv/old', machine: 'hub' });
      const hub = await api(context, '/new-thread');
      assert.deepEqual(hub.body.previous, ['/srv/old', '/srv/new']);
      assert.deepEqual((await api(context, '/new-thread?machine=other')).body.previous, ['/srv/elsewhere']);
    } finally { await other.stop(); }
  });
});

test('saved directories: add, duplicate 409, remove, remove unknown 404', async () => {
  await withContext(async (context) => {
    const add = (body) => api(context, '/settings/saved-dirs', { method: 'POST', body });
    const first = await add({ name: ' proj ', path: '~/proj', machine: 'hub' });
    assert.equal(first.status, 201);
    assert.deepEqual(first.body.saved, [{ name: 'proj', path: '/home/fake/proj', machine: 'hub' }]);
    assert.equal((await api(context, '/settings')).body.saved_dirs.length, 1);
    const again = await add({ name: 'proj', path: '/srv/x', machine: 'hub' });
    assert.equal(again.status, 409);
    assert.equal((await add({ name: '', path: '/srv/x', machine: 'hub' })).status, 400);
    assert.equal((await add({ name: 'x'.repeat(61), path: '/srv/x', machine: 'hub' })).status, 400);
    assert.equal((await add({ name: 'nopath', machine: 'hub' })).status, 400);
    assert.equal((await api(context, '/settings/saved-dirs/missing', { method: 'DELETE' })).status, 404);
    assert.equal((await api(context, '/settings/saved-dirs/proj?machine=other', { method: 'DELETE' })).status, 404);
    const removed = await api(context, '/settings/saved-dirs/proj', { method: 'DELETE' });
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.body.saved, []);
    assert.deepEqual((await api(context, '/settings')).body.saved_dirs, []);
  });
});

test('saving a directory is refused with the check reason, and 502 when the machine does not answer', async () => {
  await withContext(async (context) => {
    context.machine.projects = { bad: { '/srv/plain': 'is not a git repository' } };
    const refused = await api(context, '/settings/saved-dirs', { method: 'POST', body: { name: 'plain', path: '/srv/plain', machine: 'hub' } });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.detail, '/srv/plain is not a git repository on hub');
    const relative = await api(context, '/settings/saved-dirs', { method: 'POST', body: { name: 'rel', path: 'rel/dir', machine: 'hub' } });
    assert.equal(relative.status, 400);
    assert.match(relative.body.detail, /must be an absolute path/);
    assert.deepEqual((await api(context, '/settings')).body.saved_dirs, []);
    await writeMachines(context, { gone: { address: '127.0.0.1', port: await freePort(), secret: 'x' } });
    const down = await api(context, '/settings/saved-dirs', { method: 'POST', body: { name: 'a', path: '/srv/a', machine: 'gone' } });
    assert.equal(down.status, 502);
    assert.equal(down.body.detail, 'gone is not reachable');
    assert.equal((await api(context, '/settings/saved-dirs', { method: 'POST', body: { name: 'a', path: '/srv/a', machine: 'nobody' } })).status, 404);
  });
});

test('default_project_folder is trimmed, cleared by empty, and must be absolute or start with ~', async () => {
  await withContext(async (context) => {
    assert.equal((await api(context, '/settings')).body.default_project_folder, '');
    const saved = await setFolder(context, '  ~/code  ');
    assert.equal(saved.status, 200);
    assert.equal(saved.body.default_project_folder, '~/code');
    assert.equal((await api(context, '/settings')).body.default_project_folder, '~/code');
    assert.equal((await setFolder(context, '~')).status, 200);
    assert.equal((await setFolder(context, '/srv/code')).status, 200);
    for (const bad of ['~user', '~user/code', 'code', './code']) {
      const refused = await setFolder(context, bad);
      assert.equal(refused.status, 400, bad);
    }
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { default_project_folder: 5 } })).status, 400);
    assert.equal((await api(context, '/settings')).body.default_project_folder, '/srv/code');
    const cleared = await setFolder(context, '   ');
    assert.equal(cleared.body.default_project_folder, '');
  });
});

test('starting a thread on a path the machine refuses leaves no thread and no projects.json entry', async () => {
  await withContext(async (context) => {
    context.machine.projects = { bad: { '/srv/plain': 'is not a git repository' } };
    const refused = await api(context, '/threads', { method: 'POST', body: { project: '/srv/plain', cli: 'codex', machine: 'hub' } });
    assert.equal(refused.status, 400);
    assert.equal(refused.body.detail, '/srv/plain is not a git repository on hub');
    assert.deepEqual((await api(context, '/threads')).body.threads, []);
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(context.state, 'projects.json'), 'utf8')), []);
    assert.equal(context.machine.sessions.size, 0);
    assert.equal((await api(context, '/threads', { method: 'POST', body: { project: '/srv/x', cli: 'codex', machine: 'nobody' } })).status, 404);
    await writeMachines(context, { gone: { address: '127.0.0.1', port: await freePort(), secret: 'x' } });
    const down = await api(context, '/threads', { method: 'POST', body: { project: '/srv/x', cli: 'codex', machine: 'gone' } });
    assert.equal(down.status, 502);
    assert.equal(down.body.detail, 'gone is not reachable');
    assert.deepEqual((await api(context, '/threads')).body.threads, []);
  });
});

test('starting a thread stores the path the machine expanded', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { project: '~/proj', machine: 'hub' });
    assert.equal(made.project, '/home/fake/proj');
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(context.state, 'projects.json'), 'utf8')), ['/home/fake/proj']);
    const check = context.machine.calls.find((call) => call.path === '/v1/projects');
    assert.ok(check);
  });
});

test('a template scope may name a saved directory path, and settings lists it as a project', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/saved-dirs', { method: 'POST', body: { name: 'proj', path: '/srv/proj', machine: 'hub' } });
    const template = {
      name: 'Saved scope', role: 'worker', scope: '/srv/proj', text: 'x',
      switches: { packages: 'ask', unsettled: 'decide' },
    };
    const created = await api(context, '/settings/templates', { method: 'POST', body: template });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const listed = await api(context, '/settings');
    assert.ok(listed.body.projects.includes('/srv/proj'));
    assert.equal(listed.body.templates[0].scope_missing, false);
    const nowhere = await api(context, '/settings/templates', { method: 'POST', body: { ...template, scope: '/srv/unknown' } });
    assert.equal(nowhere.status, 400);
    const moved = await api(context, `/settings/templates/${created.body.id}`, { method: 'PUT', body: { scope: '/srv/unknown' } });
    assert.equal(moved.status, 400);
  });
});

test('saved directories refuse . and .. as names and treat a malformed escape as unknown', async () => {
  await withContext(async (context) => {
    for (const name of ['..', '.', ' .. ']) {
      const refused = await api(context, '/settings/saved-dirs', { method: 'POST', body: { name, path: '/srv/x', machine: 'hub' } });
      assert.equal(refused.status, 400);
      assert.match(refused.body.detail || refused.body.error || '', /can't be \. or \.\./);
    }
    assert.equal((await api(context, '/settings/saved-dirs/%E0%A4%A', { method: 'DELETE' })).status, 404);
  });
});

test('trailing slashes on project paths are normalized across threads, projects, saved dirs, and verification', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { project: '/srv/dup/', machine: 'hub' });
    assert.equal(made.project, '/srv/dup');
    const second = await thread(context, { project: '/srv/dup', machine: 'hub' });
    assert.equal(second.project, '/srv/dup');
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(context.state, 'projects.json'), 'utf8')), ['/srv/dup']);

    // Existing state on disk with trailing slashes is normalized and deduplicated on read.
    await fs.writeFile(path.join(context.state, 'projects.json'), JSON.stringify(['/srv/dup/', '/srv/dup', '/srv/other///']));
    const threadFile = path.join(context.state, 'threads', `${made.id}.json`);
    const rawThread = JSON.parse(await fs.readFile(threadFile, 'utf8'));
    rawThread.project = '/srv/dup/';
    await fs.writeFile(threadFile, JSON.stringify(rawThread));

    const saved = await api(context, '/settings/saved-dirs', { method: 'POST', body: { name: 'dup', path: '/srv/dup/', machine: 'hub' } });
    assert.equal(saved.status, 201);
    assert.deepEqual(saved.body.saved, [{ name: 'dup', path: '/srv/dup', machine: 'hub' }]);

    const pv = await api(context, '/settings/project-verification', { method: 'PUT', body: { project: '/srv/dup/', verification: 'quick' } });
    assert.equal(pv.status, 200);
    assert.equal(pv.body.project, '/srv/dup');
    assert.equal(pv.body.project_verification['/srv/dup'], 'quick');
    assert.equal(pv.body.project_verification['/srv/dup/'], undefined);

    const listed = await api(context, '/settings');
    assert.deepEqual(listed.body.projects, ['/srv/dup', '/srv/other']);
    assert.equal(listed.body.project_verification['/srv/dup'], 'quick');

    const nt = await api(context, '/new-thread?machine=hub');
    assert.deepEqual(nt.body.previous, ['/srv/dup']);

    // Existing project-scoped templates and lessons with trailing slashes still apply after normalization.
    const settingsPath = path.join(context.state, 'settings.json');
    const rawSettings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
    rawSettings.templates = [{
      id: 't-trail', name: 'Trail', role: 'worker', scope: '/srv/dup/', in_use: true,
      switches: { packages: 'ask', unsettled: 'decide' }, text: 'follow trailing slash rule',
    }];
    rawSettings.lessons = {
      ...(rawSettings.lessons || {}),
      worker: [{ id: 'L123456', text: 'check trailing slash lesson', project: '/srv/dup/', saved_by: 'agent', saved_at: '2026-11-28T00:00:00.000Z' }],
    };
    await fs.writeFile(settingsPath, JSON.stringify(rawSettings));
    const afterSettings = await api(context, '/settings');
    assert.equal(afterSettings.body.templates[0].scope, '/srv/dup');
    assert.equal(afterSettings.body.templates[0].scope_missing, false);
    assert.equal(afterSettings.body.lessons.worker[0].project, '/srv/dup');
    const settingsMod = require('../app/settings.js');
    const loaded = settingsMod.normalize(JSON.parse(await fs.readFile(settingsPath, 'utf8')));
    const layers = settingsMod.roleLayers(loaded, 'worker', '/srv/dup', 'claude');
    assert.match(layers.text, /follow trailing slash rule/);
    assert.match(layers.text, /check trailing slash lesson/);
  });
});

test('new thread group placement is saved before the lead starts', async () => {
  await withContext(async context => {
    const { Hub } = require('../app/hub.js');
    const boards = require('../app/boards.js');
    const hub = new Hub({ stateDir: context.state }); await hub.init();
    const scope = { machine: 'hub', project: '/tmp/project' };
    const group = (await boards.createGroup(hub, { ...scope, name: 'Topic' })).group;
    const call = hub.call.bind(hub); let observed;
    hub.call = async (machine, route, method, body, ...rest) => {
      if (route === '/v1/sessions' && method === 'POST') {
        const all = await hub.allThreads();
        const current = all.find(t => t.id === body.thread_id);
        if (current) observed = await boards.getThreadGroup(hub, current);
      }
      return call(machine, route, method, body, ...rest);
    };
    for (const [value, expected, explicit] of [[group.id, group.id, true], ['Topic', group.id, true], ['none', null, true], [null, null, true], ['', null, true], ['auto', null, false], [undefined, null, false]]) {
      observed = null;
      const made = await hub.createThread({ ...scope, cli: 'codex', ...(value === undefined ? {} : { group: value }) });
      const placement = await boards.getThreadGroup(hub, made);
      assert.deepEqual([placement.group, placement.group_explicit], [expected, explicit]);
      assert.ok(observed); assert.deepEqual([observed.group, observed.group_explicit], [expected, explicit]);
    }
    const before = (await hub.allThreads()).length;
    await assert.rejects(hub.createThread({ ...scope, group: 'missing' }), e => e.status === 404 && e.message === 'group not found');
    assert.equal((await hub.allThreads()).length, before);
  });
});


test('base resolver gives a thread pick precedence over the project setting', async () => {
  const { resolveThreadBases } = require('../app/threads.js');
  const hub = { state: { settings: async () => ({ project_base_branch: { '/srv/proj': 'develop' } }) }, save: async () => {} };
  const selected = { project: '/srv/proj', base_choice: { primary: 'main' } };
  await resolveThreadBases(hub, selected);
  assert.equal(selected.base_branch, 'main');
  assert.equal(selected.default_branch, 'main');
  const implicit = { project: '/srv/proj' };
  await resolveThreadBases(hub, implicit);
  assert.equal(implicit.base_branch, 'develop');
  const unset = { project: '/srv/other' };
  await resolveThreadBases(hub, unset);
  assert.equal(unset.base_branch, undefined);
});

const setBase = (context, branch) => api(context, '/settings/project-base-branch', { method: 'PUT', body: { project: '/tmp/project', branch } });
const startBodies = context => context.machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions').map(call => call.body);

test('a start sends the picked branch over the setting, then the setting, then nothing', async () => {
  await withContext(async (context) => {
    const unset = await thread(context);
    assert.equal(startBodies(context).at(-1).base_branch, undefined);
    assert.equal(unset.base_branch, undefined);
    await setBase(context, 'develop');
    const fromSetting = await thread(context);
    assert.equal(startBodies(context).at(-1).base_branch, 'develop');
    assert.equal(fromSetting.base_branch, 'develop');
    await thread(context, { base_choice: { primary: 'release' } });
    assert.equal(startBodies(context).at(-1).base_branch, 'release');
    const byName = await thread(context, { base_choice: { primary: 'main' } });
    assert.equal(startBodies(context).at(-1).base_branch, 'main');
    assert.equal(byName.base_branch, 'main');
    await setBase(context, 'other');
    const later = await api(context, `/threads/${fromSetting.id}/chat`);
    assert.equal(later.body.thread.base_branch, 'develop');
  });
});

test('a later start keeps the recorded base after the repository default is renamed', () => {
  const { adoptLeadReceipt, sessionProject } = require('../app/sessions.js');
  const single = { id: 'aaaaaaaaaaaa', project: '/srv/proj', branch: 'wc/x' };
  adoptLeadReceipt(single, 'lead', { worktree: '/w', default_branch: 'main', repository_default: 'main' });
  adoptLeadReceipt(single, 'lead', { worktree: '/w', default_branch: 'trunk', repository_default: 'trunk' });
  assert.equal(single.default_branch, 'main');
  assert.equal(single.repository_default, 'main');
  assert.equal(sessionProject(single).base_branch, 'main');
  const multi = { id: 'bbbbbbbbbbbb', multi_repo: { id: 'g', primary: 'one', repos: [{ alias: 'one', path: '/srv/one' }, { alias: 'two', path: '/srv/two', base_branch: 'dev', default_branch: 'dev' }] } };
  const receipt = name => ({ worktree: '/w', repos: [{ alias: 'one', worktree: '/w/one', default_branch: name, repository_default: name }, { alias: 'two', worktree: '/w/two', default_branch: name, repository_default: name }] });
  adoptLeadReceipt(multi, 'lead', receipt('main'));
  delete multi.worktree;
  adoptLeadReceipt(multi, 'lead', receipt('trunk'));
  assert.deepEqual(sessionProject(multi).multi_repo.repos.map(repo => repo.base_branch), ['main', 'dev']);
  assert.deepEqual(multi.multi_repo.repos.map(repo => repo.repository_default), ['trunk', 'trunk']);
});

test('a chosen base keeps the thread when machine status cannot be read', async () => {
  await withContext(async (context) => {
    await thread(context);
    context.machine.statusOverride = { status: 500, body: { error: 'down' } };
    const before = startBodies(context).length;
    await thread(context);
    assert.equal(startBodies(context).length, before + 1, 'no status check without a chosen base');
    const refused = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex', base_choice: { primary: 'dev' } } });
    assert.equal(refused.status, 201);
    assert.equal(refused.body.sessions[0].status, 'failed');
    assert.match(refused.body.sessions[0].error, /machine service status unavailable/);
    assert.equal(startBodies(context).length, before + 1);
    context.machine.statusOverride = null;
    const restarted = await api(context, `/threads/${refused.body.id}/restart`, { method: 'POST', body: {} });
    assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
    assert.equal(startBodies(context).length, before + 2);
    assert.equal(startBodies(context).at(-1).base_branch, 'dev');
  });
});

test('follow-ups and package parts take their base from the right row of the table', async () => {
  const { resolveThreadBases } = require('../app/threads.js');
  const records = new Map();
  const hub = { state: { settings: async () => ({ project_base_branch: { '/srv/proj': 'setting', '/srv/new': 'other' } }) }, save: async () => {}, thread: async id => records.get(id) };
  const resolve = async child => { await resolveThreadBases(hub, child); return child; };
  records.set('p', { project: '/srv/proj', base_branch: 'dev', default_branch: 'dev', repository_default: 'main' });
  const follow = () => ({ project: '/srv/proj', parent: 'p', parent_round: 1, depends_on_parent: true });
  assert.equal((await resolve(follow())).base_branch, 'dev');
  assert.equal((await resolve({ ...follow(), base_choice: { primary: 'picked' } })).base_branch, 'picked');
  assert.equal((await resolve({ ...follow(), depends_on_parent: false })).base_branch, 'setting');
  assert.equal((await resolve({ project: '/srv/proj', package_of: 'p' })).base_branch, 'dev');
  records.set('p', { project: '/srv/proj', default_branch: 'main', repository_default: 'main' });
  const plain = await resolve(follow());
  assert.equal(plain.base_branch, undefined);
  assert.equal(plain.default_branch, undefined);
  records.set('p', { project: '/srv/proj', default_branch: 'main' });
  assert.equal((await resolve(follow())).default_branch, undefined);
  const members = [{ alias: 'one', path: '/srv/proj', base_branch: 'dev', default_branch: 'dev', repository_default: 'main' }];
  records.set('p', { multi_repo: { primary: 'one', repos: members }, round: { n: 2 }, rounds: [{ n: 1 }] });
  const child = await resolve({ parent: 'p', parent_round: 1, depends_on_parent: true, default_branch: 'stale',
    multi_repo: { primary: 'one', repos: [{ ...members[0], base_branch: 'stale', default_branch: 'stale' }, { alias: 'two', path: '/srv/new', base_branch: 'stale' }] } });
  assert.deepEqual(child.multi_repo.repos.map(repo => repo.base_branch), ['dev', 'other']);
  assert.equal(child.default_branch, 'dev');
});

const missing = (branch, code = 'base_missing', message = `${branch} no longer exists on GitHub. Pick another branch or create it again.`) =>
  input => input.base_branch === branch && { status: 422, body: { error: message, code, branch } };
const listed = async (context, id) => (await api(context, '/threads?view=list')).body.threads.find(item => item.id === id);
// Delivery runs behind the request: end turns until nothing is left queued, up to a deadline.
async function delivered(context, id, name) {
  for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
    await event(context, id, name, 'turn-ended');
    const row = (await api(context, '/threads')).body.threads.find(item => item.id === id);
    if (!row.sessions.find(session => session.name === name).queue?.length) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return context.machine.sessions.get(name).submits;
}

test('a browser start on a missing branch keeps the thread and message, and another pick delivers it once', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    context.machine.startFailure = missing('gone');
    const made = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'first words', base_choice: { primary: 'gone' } } });
    assert.equal(made.status, 201);
    const problem = { code: 'base_missing', message: 'gone no longer exists on GitHub. Pick another branch or create it again.', branch: 'gone' };
    assert.deepEqual(made.body.base_problem, problem);
    const baseSaved = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.body.id}.json`), 'utf8'));
    assert.equal(baseSaved.sessions.length, 1);
    assert.deepEqual(baseSaved._base_held.map(item => item.text), ['first words']);
    assert.equal(Object.hasOwn(made.body, '_base_held'), false);
    const row = await listed(context, made.body.id);
    assert.deepEqual(row.base_problem, problem);
    assert.equal(Object.hasOwn(row, '_base_held'), false);
    const route = `/threads/${made.body.id}`;
    const post = (suffix, body) => api(context, route + suffix, { method: 'POST', body });
    assert.equal((await post('/messages', { text: 'second words' })).status, 202);
    assert.equal((await post('/restart', {})).status, 409);
    const again = await post('/base', { base_choice: { primary: 'gone' } });
    assert.equal(again.status, 422);
    assert.deepEqual((await listed(context, made.body.id)).base_problem, problem);
    // The branch card is the only way on: a refused restart leaves no stall, which would post a Restart lead card.
    assert.equal((await post('/restart', {})).status, 409);
    const saved = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.body.id}.json`), 'utf8'));
    assert.deepEqual(saved.sessions.map(session => session._stall), [undefined, undefined]);
    const retried = await post('/base', { base_choice: { primary: 'dev' } });
    assert.equal(retried.status, 200);
    assert.equal(retried.body.id, made.body.id);
    assert.equal(retried.body.base_problem, undefined);
    assert.equal(retried.body.base_branch, 'dev');
    assert.equal(Object.hasOwn(retried.body, '_base_held'), false);
    assert.equal(startBodies(context).at(-1).base_branch, 'dev');
    const lead = retried.body.sessions.at(-1).name;
    assert.deepEqual(await delivered(context, made.body.id, lead), ['first words', 'second words']);
    assert.equal((await post('/base', { base_choice: { primary: 'dev' } })).status, 409);
  });
});

test('an unreachable GitHub is kept as its own message, and a retry that fails otherwise stays retryable', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    context.machine.startFailure = missing('dev', 'unreachable', "Couldn't reach GitHub.");
    const made = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'hello', base_choice: { primary: 'dev' } } });
    assert.deepEqual(made.body.base_problem, { code: 'unreachable', message: "Couldn't reach GitHub.", branch: 'dev' });
    context.machine.startFailure = () => ({ status: 409, body: { error: 'something else' } });
    const retry = () => api(context, `/threads/${made.body.id}/base`, { method: 'POST', body: { base_choice: { primary: 'dev' } } });
    assert.equal((await retry()).status, 409);
    assert.equal((await listed(context, made.body.id)).base_problem.code, 'unreachable');
    context.machine.startFailure = null;
    const retried = await retry();
    assert.equal(retried.status, 200);
    const lead = retried.body.sessions.at(-1).name;
    assert.deepEqual(await delivered(context, made.body.id, lead), ['hello']);
  });
});

test('the public thread carries the base, the pick and the fallback so pages never work it out', async () => {
  await withContext(async (context) => {
    context.machine.repositoryDefault = 'main';
    const started = await thread(context, { base_choice: { primary: 'dev' } });
    const row = await listed(context, started.id);
    assert.equal(row.default_branch, 'dev');
    assert.equal(row.repository_default, 'main');
    assert.equal(Object.hasOwn(row, 'base_fallback'), false);
    const idea = async body => (await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', stub: true, message: 'idea', ...body } })).body;
    const plain = await idea({});
    assert.deepEqual(plain.base_fallback, { primary: null });
    await setBase(context, 'develop');
    const picked = await idea({ base_choice: { primary: 'release' } });
    for (const [saved, choice] of [[plain, undefined], [picked, { primary: 'release' }]]) {
      const view = await listed(context, saved.id);
      assert.deepEqual(view.base_fallback, { primary: 'develop' });
      assert.deepEqual(view.base_choice, choice);
      assert.equal(view.default_branch, undefined);
      const chat = (await api(context, `/threads/${saved.id}/chat`)).body.thread;
      assert.deepEqual(chat.base_fallback, { primary: 'develop' });
      assert.deepEqual(chat.base_choice, choice);
    }
  });
});

test('a multi-repository saved follow-up shows each fallback and none of the copied bases', async () => {
  const { publishBases } = require('../app/threads.js');
  const copied = { alias: 'one', path: '/srv/proj', default_branch: 'stale', base_branch: 'stale', repository_default: 'main' };
  const parent = { multi_repo: { primary: 'one', repos: [{ ...copied, default_branch: 'dev', base_branch: 'dev' }] } };
  const hub = { state: { settings: async () => ({ project_base_branch: { '/srv/new': 'other' } }) }, thread: async () => parent };
  const child = { stub: true, sessions: [], parent: 'p', parent_round: 1, depends_on_parent: true, default_branch: 'stale',
    multi_repo: { primary: 'one', repos: [copied, { alias: 'two', path: '/srv/new', base_branch: 'stale' }] } };
  const view = await publishBases(hub, { ...child });
  assert.deepEqual(view.base_fallback, { one: 'dev', two: 'other' });
  assert.equal(view.default_branch, undefined);
  assert.deepEqual(view.multi_repo.repos, [{ alias: 'one', path: '/srv/proj', repository_default: 'main' }, { alias: 'two', path: '/srv/new' }]);
  assert.equal(child.multi_repo.repos[0].default_branch, 'stale', 'the saved record is not changed');
});

test('a follow-up of a finished round uses the bases saved with that round', async () => {
  const { resolveThreadBases } = require('../app/threads.js');
  const parent = { project: '/srv/proj', base_branch: 'new', default_branch: 'new', repository_default: 'main', round: { n: 2 }, rounds: [{ n: 1, bases: { primary: 'old-dev' } }] };
  const hub = { state: { settings: async () => ({}) }, save: async () => {}, thread: async () => parent };
  const child = { project: '/srv/proj', parent: 'p', parent_round: 1, depends_on_parent: true };
  await resolveThreadBases(hub, child);
  assert.equal(child.base_branch, 'old-dev');
});

test('C1: through the real hub and machine, a deleted branch keeps the thread, and another pick starts it with its message once', { timeout: 90000 }, async (t) => {
  const { execFileSync } = require('node:child_process');
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const context = await require('./helpers/real-machine.js').setupRealMachine();
  t.after(() => context.close());
  context.instance.config.hub_url = context.server.url;
  const project = context.project;
  for (const name of ['gone', 'dev']) {
    git(project, 'checkout', '-q', '-b', name, 'main');
    git(project, 'commit', '-q', '--allow-empty', '-m', name);
    git(project, 'push', '-q', 'origin', name);
  }
  git(project, 'checkout', '-q', 'main');
  const tip = git(project, 'rev-parse', 'dev');
  const read = async id => JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${id}.json`), 'utf8'));
  const post = (route, body) => api(context, route, { method: 'POST', body, timeoutMs: 40000 });
  const idea = await post('/threads', { project, cli: 'claude', stub: true, message: 'the saved idea', base_choice: { primary: 'gone' } });
  assert.equal(idea.status, 201, JSON.stringify(idea.body));
  // Deleted on GitHub while this clone still has its old copy.
  git(project, 'push', '-q', 'origin', ':gone');
  git(project, 'update-ref', 'refs/remotes/origin/gone', tip);
  const made = await post('/threads', { project, cli: 'claude', message: 'the first words', base_choice: { primary: 'gone' } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal((await post(`/threads/${idea.body.id}/open`, {})).status, 422);
  for (const [id, text] of [[made.body.id, 'the first words'], [idea.body.id, 'the saved idea']]) {
    const failed = await read(id);
    assert.deepEqual(failed.base_problem, { code: 'base_missing', message: 'gone no longer exists on GitHub. Pick another branch or create it again.', branch: 'gone' });
    assert.equal(Object.values(context.instance.sessions).some(session => session.thread_id === id), false);
    const retried = await post(`/threads/${id}/base`, { base_choice: { primary: 'dev' } });
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.equal(retried.body.id, id);
    let saved;
    // This fixture's terminal takes the text but never confirms it, so the entry stays queued once dispatched.
    const entries = () => [...saved.sent, ...Object.values(saved.queues).flat()].filter(message => message.text.includes(text));
    for (const deadline = Date.now() + 20000; Date.now() < deadline;) {
      saved = await read(id);
      if (entries().some(message => message._lead_input?.dispatched_at)) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(entries().length, 1);
    assert.ok(entries()[0]._lead_input?.dispatched_at, 'the message never reached the lead');
    assert.equal(saved._base_held, undefined);
    assert.deepEqual([saved.base_branch, saved.default_branch, saved.repository_default, saved.base_problem], ['dev', 'dev', 'main', undefined]);
    const leads = Object.values(context.instance.sessions).filter(session => session.thread_id === id);
    assert.equal(leads.length, 1);
    assert.equal(git(leads[0].worktree, 'rev-parse', 'HEAD'), tip);
  }
});

test('an open saved idea updates when the project setting or the base of its parent changes', async (t) => {
  const { Hub } = require('../app/hub.js');
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const { emptyThread } = require('../app/threads.js');
  const settings = require('../app/settings.js');
  const hub = new Hub({ stateDir: await require('./helpers/server.js').makeDir('base-fallback-') });
  await hub.state.init();
  t.after(() => hub.close());
  hub.call = async () => ({});
  const base = { project: '/srv/proj', machine: 'hub' };
  const parent = { ...emptyThread(base), default_branch: 'dev', base_branch: 'dev', repository_default: 'main' };
  const alone = { ...emptyThread(base), stub: true };
  const child = { ...emptyThread(base), stub: true, parent: parent.id, parent_round: 1, depends_on_parent: true };
  for (const thread of [parent, alone, child]) await hub.save(thread);
  const cache = new ChatResponseCache();
  const etags = {};
  const look = async (id, expected) => {
    const answer = await conditionalChat(hub, id, { cache, ifNoneMatch: etags[id] });
    if (expected === undefined) return assert.equal(answer.status, 304);
    assert.equal(answer.status, 200);
    etags[id] = answer.etag;
    assert.deepEqual(JSON.parse(answer.bodyBytes.toString('utf8')).thread.base_fallback, { primary: expected });
  };
  await look(alone.id, null);
  await look(child.id, 'dev');
  await look(alone.id); await look(child.id);
  await settings.update(hub, value => { value.project_base_branch = { '/srv/proj': 'develop' }; });
  await look(alone.id, 'develop');
  await look(child.id);
  await hub.updateThread(parent.id, thread => { thread.default_branch = thread.base_branch = 'release'; });
  await look(child.id, 'release');
  await look(alone.id);
});

test('C1: a multi-repository start names the repository whose branch is gone, and only that pick is replaced', { timeout: 90000 }, async (t) => {
  const { execFileSync } = require('node:child_process');
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const context = await require('./helpers/real-machine.js').setupRealMachine();
  t.after(() => context.close());
  context.instance.config.hub_url = context.server.url;
  const project = await require('../../test-support/native-planning').group(context, 'hub');
  const repos = { main: context.project, other: path.join(context.root, 'other') };
  const tips = {};
  for (const [alias, repo] of Object.entries(repos)) {
    git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.test');
    git(repo, 'checkout', '-q', '-b', 'dev', 'main');
    git(repo, 'commit', '-q', '--allow-empty', '-m', `dev in ${alias}`);
    git(repo, 'push', '-q', 'origin', 'dev');
    git(repo, 'checkout', '-q', 'main');
    tips[alias] = git(repo, 'rev-parse', 'dev');
  }
  const post = (route, body) => api(context, route, { method: 'POST', body, timeoutMs: 40000 });
  const made = await post('/threads', { project, cli: 'claude', message: 'both', base_choice: { main: 'dev', other: 'gone' } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.deepEqual(made.body.base_problem, { code: 'base_missing', message: 'other: gone no longer exists on GitHub. Pick another branch or create it again.', branch: 'gone', alias: 'other' });
  const retried = await post(`/threads/${made.body.id}/base`, { base_choice: { other: 'dev' } });
  assert.equal(retried.status, 200, JSON.stringify(retried.body));
  assert.deepEqual(retried.body.multi_repo.repos.map(repo => [repo.alias, repo.default_branch, repo.repository_default]), [['main', 'dev', 'main'], ['other', 'dev', 'main']]);
  const lead = Object.values(context.instance.sessions).find(session => session.thread_id === made.body.id);
  for (const alias of Object.keys(repos)) assert.equal(git(lead.repos[alias].worktree, 'rev-parse', 'HEAD'), tips[alias]);
});

test('through the real hub and machine, a renamed default is what a new thread records and a worker start keeps', { timeout: 90000 }, async (t) => {
  const { execFileSync } = require('node:child_process');
  const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const context = await require('./helpers/real-machine.js').setupRealMachine();
  t.after(() => context.close());
  context.instance.config.hub_url = context.server.url;
  const project = context.project;
  git(project, 'remote', 'set-head', 'origin', 'main');
  git(project, 'checkout', '-q', '-b', 'dev', 'main');
  git(project, 'commit', '-q', '--allow-empty', '-m', 'dev');
  git(project, 'push', '-q', 'origin', 'dev');
  git(project, 'checkout', '-q', 'main');
  git(path.join(context.root, 'origin.git'), 'symbolic-ref', 'HEAD', 'refs/heads/dev');
  assert.equal(git(project, 'symbolic-ref', 'refs/remotes/origin/HEAD'), 'refs/remotes/origin/main');
  const made = await api(context, '/threads', { method: 'POST', body: { project, cli: 'claude', message: 'go' }, timeoutMs: 40000 });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const listed = await api(context, `/branches?machine=hub&project=${encodeURIComponent(project)}`, { timeoutMs: 40000 });
  assert.equal(listed.body.default, 'dev', JSON.stringify(listed.body));
  const read = async () => JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.body.id}.json`), 'utf8'));
  const bases = record => [record.default_branch, record.repository_default];
  assert.deepEqual(bases(await read()), ['dev', 'dev']);
  const lead = Object.values(context.instance.sessions).find(session => session.thread_id === made.body.id);
  const start = async (caller, role) => {
    const response = await fetch(`http://127.0.0.1:${context.machine.port}/v1/agent/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': caller.token },
      body: JSON.stringify({ action: 'start', role, attempt_id: `${role}-one` }),
      signal: AbortSignal.timeout(40000),
    });
    const answer = await response.json();
    assert.equal(response.status, 200, `${role}: ${JSON.stringify(answer)}`);
    return context.instance.sessions[answer.session.name];
  };
  const builder = await start(lead, 'sub-lead');
  const worker = await start(builder, 'worker');
  assert.equal(worker.repository_default, 'main', 'the worker reports the clone value');
  assert.deepEqual(bases(await read()), ['dev', 'dev']);
});

test('lead start saves its message and uncertainty before dispatch and clears on a definite result', async () => {
  const fs = require('node:fs/promises');
  const { appError, refusal } = require('../app/state');
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  for (const outcome of ['success', 'refusal', 'lost', 'server', 'base', 'previously-confirmed']) {
    const hub = new Hub({ stateDir: await makeTemp('lead-start-record-'), codeVersion: 'v1' });
    await hub.state.init();
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.allThreads = async () => [];
    let attempts = 0;
    let dispatchConfirmed;
    let originalRequest;
    const first = { id: 'first', text: 'hello', source: 'user', at: new Date().toISOString() };
    const thread = { id: `lead-${outcome}`, cli: 'claude', provider: 'claude', machine: 'hub', project: '/tmp/project', sessions: [], cards: [], queues: {}, sent: [] };
    const waiting = outcome === 'previously-confirmed' ? { name: 'wc-existing-lead', role: 'lead', cli: 'claude', token: 'fixture', status: 'waiting', live: true, queue: [], launch_confirmed: true } : null;
    if (waiting) thread.sessions.push(waiting);
    await hub.save(thread);
    hub.call = async (_machine, route, _method, body) => {
      if (route === '/v1/status') return { version: 'v1', claude: { installed: true }, accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }] };
      if (route !== '/v1/sessions') return {};
      attempts++;
      if (originalRequest) { assert.equal(body.name === originalRequest.name, true); assert.equal(body.token === originalRequest.token, true); }
      else originalRequest = { name: body.name, token: body.token };
      const saved = JSON.parse(await fs.readFile(hub.state.threadPath(thread.id), 'utf8'));
      assert.equal(saved.sessions[0].start_unconfirmed, true);
      dispatchConfirmed = saved.sessions[0].launch_confirmed;
      assert.deepEqual(saved.sessions[0].queue, [first]);
      const visible = sessions.publicSession(saved.sessions[0]);
      assert.equal(visible.start_unconfirmed, true);
      assert.equal(Object.hasOwn(visible, 'token'), false);
      assert.equal(Object.hasOwn(visible, 'unanswered_start'), false);
      assert.equal(Object.hasOwn(visible, 'pending_start'), false);
      assert.equal(Object.hasOwn(body, '_first_message'), false);
      if (outcome === 'lost') throw Error('lost reply');
      if (outcome === 'server') throw appError(500, 'failed');
      if (outcome === 'refusal' || outcome === 'previously-confirmed') throw refusal(422, 'refused');
      if (outcome === 'base') throw Object.assign(appError(422, 'missing branch'), { code: 'base_missing' });
      return { name: body.name, status: 'ready' };
    };
    try {
      const start = sessions.startSession(hub, thread, { role: 'lead', _first_message: first, ...(waiting ? { _waiting: waiting } : {}) });
      if (outcome === 'success') await start; else await assert.rejects(start);
      const saved = JSON.parse(await fs.readFile(hub.state.threadPath(thread.id), 'utf8'));
      assert.equal(dispatchConfirmed, outcome === 'previously-confirmed', outcome);
      assert.equal(saved.sessions[0].start_unconfirmed, ['lost', 'server'].includes(outcome) ? true : undefined, outcome);
      assert.equal(saved.sessions[0].launch_confirmed, outcome === 'success' || outcome === 'previously-confirmed', outcome);
      assert.equal(attempts, outcome === 'lost' ? 2 : 1, outcome);
    } finally { await hub.close(); }
  }
});

test('a start rejected before launch does not save a session', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const fs = require('node:fs/promises');
  const hub = new Hub({ stateDir: await makeTemp('start-refusal-'), codeVersion: 'v1' });
  await hub.state.init();
  const thread = { id: 'invalid-start', cli: 'claude', provider: 'claude', machine: 'hub', project: '/tmp/project', sessions: [], cards: [], queues: {}, sent: [] };
  await hub.save(thread);
  const before = await fs.readFile(hub.state.threadPath(thread.id), 'utf8');
  try {
    await assert.rejects(sessions.startSession(hub, thread, { role: 'invalid' }), error => error.status === 400 && error.agent_reason === true);
    assert.equal(await fs.readFile(hub.state.threadPath(thread.id), 'utf8'), before);
  } finally { await hub.close(); }
});

test('first message waits with the account and is delivered once after the start', async () => {
  const { Hub } = require('../app/hub.js');
  const sessions = require('../app/sessions.js');
  const settings = require('../app/settings.js');
  const threads = require('../app/threads.js');
  const { waitForHubEffect } = require('./helpers/app.js');
  await withContext(async c => {
    const hub = new Hub({ stateDir: c.state });
    try {
      await settings.update(hub, value => { value.lead_order = ['claude']; value.accounts.forEach(account => { account.paused = true; }); });
      const record = threads.emptyThread({ project: '/tmp/first-wait', machine: 'hub' });
      const first = { id: 'first-wait', text: 'first saved message', source: 'user', at: new Date().toISOString() };
      await hub.save(record);
      const waiting = await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', _first_message: first }));
      assert.equal(waiting.status, 'waiting');
      let saved = await hub.thread(record.id);
      assert.equal(saved.sessions[0].launch_confirmed, false);
      assert.equal(saved.sessions[0].queue.filter(entry => entry.id === first.id).length, 1);
      assert.equal(saved.user_at, first.at);
      let callbackCalled = false;
      await hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.enqueue(hub, current, waiting.name, first.text, first.source, false, {
          _entry: { ...first }, save: false, deliver: false, onEnqueued: () => { callbackCalled = true; },
        });
        assert.equal(current.sessions[0].queue.filter(entry => entry.id === first.id).length, 1);
        assert.equal(current.user_at, first.at);
      });
      assert.equal(callbackCalled, false);
      assert.equal(Object.hasOwn(saved.sessions[0].pending_start, '_first_message'), false);
      await settings.update(hub, value => { value.accounts.forEach(account => { account.paused = false; }); });
      await sessions.retryWaiting(hub);
      const machineSession = await waitForHubEffect(() => c.machine.sessions.get(waiting.name), 'waiting lead start', 1000);
      await waitForHubEffect(() => machineSession.submits?.includes(first.text), 'first message delivery', 1000);
      assert.equal(machineSession.submits.filter(text => text === first.text).length, 1);
      saved = await waitForHubEffect(async () => {
        const current = await hub.thread(record.id);
        return current.sessions[0].queue.some(entry => entry.id === first.id) ? null : current;
      }, 'first message queue drain', 1000);
      assert.equal(saved.sessions[0].queue.filter(entry => entry.id === first.id).length, 0);
      assert.equal(saved.user_at, first.at);
      assert.equal(saved.follow_through.filter(item => item.input_id === first.id && item.text === first.text).length, 1);
      const post = c.machine.calls.find(call => call.path === '/v1/sessions' && call.body?.name === waiting.name);
      assert.equal(Object.hasOwn(post.body, '_first_message'), false);
    } finally { await hub.close(); }
  });
});

test('helper, project lead and assistant starts keep their existing request and no uncertainty mark', async () => {
  const syncFs = require('node:fs');
  const { Hub } = require('../app/hub.js');
  const sessions = require('../app/sessions.js');
  const settings = require('../app/settings.js');
  const threads = require('../app/threads.js');
  await withContext(async c => {
    const hub = new Hub({ stateDir: c.state });
    await settings.update(hub, value => { value.project_leads = 'on'; value.assistant = 'on'; value.lead_order = ['claude']; });
    try {
      for (const kind of ['helper', 'project lead', 'assistant']) {
        const record = threads.emptyThread({ project: kind === 'assistant' ? null : '/tmp/special-start', machine: 'hub' });
        if (kind === 'project lead') record.project_lead = true;
        if (kind === 'assistant') record.assistant = true;
        const snapshots = [];
        c.machine.startFailure = body => {
          const disk = JSON.parse(syncFs.readFileSync(hub.state.threadPath(record.id), 'utf8'));
          const stored = disk.sessions.find(session => session.name === body.name);
          const copy = structuredClone(body);
          delete copy.token;
          snapshots.push({ body: copy, marked: Object.hasOwn(stored, 'start_unconfirmed'), confirmed: Object.hasOwn(stored, 'launch_confirmed') });
          return { status: 422, body: { error: 'refused', agent_reason: true } };
        };
        const first = { id: 'special-first', text: 'hello', source: 'user', at: '2026-01-01T00:00:00Z' };
        for (const includeFirst of [false, true]) {
          await hub.save(structuredClone(record));
          const input = { role: kind === 'helper' ? 'reviewer' : 'lead', name: 'fixed-session', ...(includeFirst ? { _first_message: first } : {}) };
          await assert.rejects(hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), input)), error => error.status === 422 && error.agent_reason === true);
        }
        assert.equal(snapshots.length, 2, kind);
        assert.equal(snapshots[0].marked, false, kind);
        assert.equal(snapshots[1].marked, false, kind);
        assert.equal(snapshots[0].confirmed, false, kind);
        assert.equal(snapshots[1].confirmed, false, kind);
        assert.deepEqual(snapshots[0].body, snapshots[1].body, kind);
        assert.equal(Object.hasOwn(snapshots[1].body, '_first_message'), false);
      }
    } finally { c.machine.startFailure = null; await hub.close(); }
  });
});

test('a marked machine refusal clears the saved lead start', async () => {
  const syncFs = require('node:fs');
  const { Hub } = require('../app/hub.js');
  const sessions = require('../app/sessions.js');
  const settings = require('../app/settings.js');
  const threads = require('../app/threads.js');
  await withContext(async c => {
    const hub = new Hub({ stateDir: c.state });
    await settings.update(hub, value => { value.lead_order = ['claude']; });
    const record = threads.emptyThread({ project: '/tmp/machine-refusal', machine: 'hub' });
    const first = { id: 'refused-first', text: 'keep this', source: 'user', at: '2026-01-01T00:00:00Z' };
    await hub.save(record);
    let seen;
    c.machine.startFailure = body => {
      const disk = JSON.parse(syncFs.readFileSync(hub.state.threadPath(record.id), 'utf8'));
      const saved = disk.sessions.find(item => item.name === body.name);
      seen = { marked: saved.start_unconfirmed, queue: saved.queue, hasFirst: Object.hasOwn(body, '_first_message') };
      return { status: 422, body: { error: 'machine refused', agent_reason: true } };
    };
    try {
      await assert.rejects(hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', _first_message: first })), error => error.status === 422 && error.agent_reason === true);
      assert.deepEqual(seen, { marked: true, queue: [first], hasFirst: false });
      const saved = await hub.state.thread(record.id);
      assert.equal(saved.sessions[0].start_unconfirmed, undefined);
      assert.deepEqual(saved.sessions[0].queue, [first]);
    } finally { c.machine.startFailure = null; await hub.close(); }
  });
});

test('a start refusal after branch settlement is marked', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const hub = new Hub({ stateDir: await makeTemp('branch-before-refusal-'), codeVersion: 'v1' });
  await hub.state.init();
  const thread = { id: 'abcdef123456', machine: 'hub', project: '/tmp/project', branch_wanted: 'wc/named/abcdef123456', sessions: [], cards: [], queues: {}, sent: [] };
  await hub.save(thread);
  let calls = 0;
  hub.call = async (_machine, route) => { assert.equal(route, '/v1/thread-branch'); calls++; return { result: 'keep' }; };
  try {
    await assert.rejects(sessions.startSession(hub, thread, { role: 'invalid' }), error => error.status === 400 && error.agent_reason === true);
    assert.equal(calls, 1);
    assert.equal((await hub.state.thread(thread.id)).branch_wanted, undefined);
  } finally { await hub.close(); }
});


test('a saved waiting start that may still run does not report a definite refusal', async () => {
  const { makeTemp } = require('../../test-support/run-dir');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const hub = new Hub({ stateDir: await makeTemp('waiting-refusal-'), codeVersion: 'v1' });
  await hub.state.init();
  const waiting = { role: 'invalid', live: true, status: 'waiting', pending_start: { role: 'invalid' } };
  const thread = { id: 'waiting-start', machine: 'hub', project: '/tmp/project', sessions: [waiting], cards: [], queues: {}, sent: [] };
  await hub.save(thread);
  try {
    await assert.rejects(sessions.startSession(hub, thread, { role: 'invalid', _waiting: waiting }), error => error.status === 400 && error.agent_reason === undefined);
    assert.equal((await hub.state.thread(thread.id)).sessions[0].status, 'waiting');
  } finally { await hub.close(); }
});

test('a failed first lead keeps the first and later messages for restart', async () => {
  await withContext(async context => {
    context.machine.startFailure = () => ({ status: 422, body: { error: 'cannot start' } });
    const created = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'first message' } });
    assert.equal(created.status, 201);
    const id = created.body.id;
    const stored = () => fs.readFile(path.join(context.state, 'threads', `${id}.json`), 'utf8').then(JSON.parse);
    let saved = await stored();
    assert.equal(saved.sessions.length, 1);
    assert.equal(saved.sessions[0].status, 'failed');
    assert.match(saved.sessions[0].error, /cannot start/);
    assert.equal(saved.lead_start_error, undefined);
    assert.deepEqual(saved.sessions[0].queue.map(item => item.text), ['first message']);
    const first = saved.sessions[0].queue[0];
    assert.equal(saved.user_at, first.at);
    const later = await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'later message' } });
    assert.equal(later.status, 202);
    saved = await stored();
    assert.deepEqual(saved.sessions[0].queue.map(item => item.text), ['first message', 'later message']);
    context.machine.startFailure = null;
    const restarted = await api(context, `/threads/${id}/restart`, { method: 'POST', body: {} });
    assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
    assert.deepEqual((await delivered(context, id, restarted.body.name)).filter(text => !text.startsWith('[wc:context restart]')), ['first message', 'later message']);
    saved = await stored();
    assert.equal(saved.follow_through.filter(item => item.input_id === first.id && item.text === 'first message').length, 1);
  });
});

test('only explicitly unconfirmed first leads accept messages after ending', () => {
  const { firstStartQueueTarget } = require('../app/threads.js');
  const lead = { role: 'lead', live: false, status: 'ended', launch_confirmed: false };
  assert.equal(firstStartQueueTarget({ sessions: [lead] }), lead);
  assert.equal(firstStartQueueTarget({ sessions: [{ ...lead, status: 'failed' }] }).status, 'failed');
  assert.equal(firstStartQueueTarget({ sessions: [{ ...lead, launch_confirmed: true }] }), null);
  const prepared = { ...lead, first_message: true, worktree: '/existing' };
  assert.equal(firstStartQueueTarget({ sessions: [prepared] }), prepared);
  assert.equal(firstStartQueueTarget({ sessions: [lead, { ...prepared, live: true }] }), lead);
  const historical = { ...lead }; delete historical.launch_confirmed;
  assert.equal(firstStartQueueTarget({ sessions: [historical] }), null);
  assert.equal(firstStartQueueTarget({ sessions: [lead, { ...lead, launch_confirmed: true }] }), null);
});

test('a failure while choosing the base keeps the first message on a failed lead', async t => {
  await withContext(async context => {
    const { Hub } = require('../app/hub.js');
    const threads = require('../app/threads.js');
    const settings = require('../app/settings.js');
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    const load = settings.load;
    const mock = t.mock.method(settings, 'load', async (...args) => {
      if (new Error().stack.includes('resolveThreadBases')) throw Object.assign(new Error('settings could not be read'), { status: 500 });
      return load(...args);
    });
    const made = await threads.createThread(hub, { project: '/tmp/project', message: 'keep this' });
    mock.mock.restore();
    const saved = await hub.thread(made.id);
    assert.deepEqual(saved.sessions.map(session => [session.role, session.live, session.status, session.error]), [['lead', false, 'failed', 'settings could not be read']]);
    assert.deepEqual(saved.sessions[0].queue.map(item => item.text), ['keep this']);
  });
});

test('an attachment sent after a failed first start is delivered with the kept message', async () => {
  await withContext(async context => {
    context.machine.startFailure = () => ({ status: 422, body: { error: 'start refused' } });
    const created = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'first with file' } });
    assert.equal(created.status, 201);
    const id = created.body.id;
    const url = `${context.server.url}/api/threads/${id}/uploads?name=note.txt`;
    const upload = await fetch(url, { method: 'POST', headers: { 'x-graph-token': context.server.token, origin: new URL(url).origin, 'content-type': 'application/octet-stream' }, body: 'note' });
    assert.equal(upload.status, 201);
    const file = await upload.json();
    const text = `attached file\n[attached: ${file.path}]`;
    assert.equal((await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text } })).status, 202);
    context.machine.startFailure = null;
    const restarted = await api(context, `/threads/${id}/restart`, { method: 'POST', body: {} });
    assert.equal(restarted.status, 201);
    const messages = (await delivered(context, id, restarted.body.name)).filter(value => !value.startsWith('[wc:context restart]'));
    assert.deepEqual(messages, ['first with file', text]);
    const filePath = path.join(context.state, 'threads', `${id}.json`);
    const ended = JSON.parse(await fs.readFile(filePath, 'utf8'));
    Object.assign(ended.sessions.at(-1), { live: false, status: 'ended' });
    await fs.writeFile(filePath, JSON.stringify(ended));
    assert.equal((await fetch(url, { method: 'POST', headers: { 'x-graph-token': context.server.token, origin: new URL(url).origin, 'content-type': 'application/octet-stream' }, body: 'later' })).status, 409);
    assert.equal((await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'too late' } })).status, 409);
  });
});


test('the browser cannot request an agent-style start error', async () => {
  await withContext(async context => {
    context.machine.startFailure = () => ({ status: 422, body: { error: 'start refused' } });
    const made = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'browser first', _throw_start_error: true } });
    assert.equal(made.status, 201);
    assert.equal(made.body.sessions[0].status, 'failed');
    assert.deepEqual(made.body.sessions[0].queue.map(item => item.text), ['browser first']);
  });
});


test('an unanswered restart is settled before a second restart delivers retained input', async () => {
  await withContext(async context => {
    context.machine.startFailure = () => ({ status: 422, body: { error: 'first failed' } });
    const created = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'first retry input' } });
    assert.equal(created.status, 201);
    const id = created.body.id;
    assert.equal((await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'second retry input' } })).status, 202);
    context.machine.startFailure = null;
    context.machine.dropNextStart = 2;
    const uncertain = await api(context, `/threads/${id}/restart`, { method: 'POST', body: {} });
    assert.equal(uncertain.status, 503);
    const saved = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${id}.json`), 'utf8'));
    assert.equal(saved.sessions.at(-1).start_unconfirmed, true);
    const retried = await api(context, `/threads/${id}/restart`, { method: 'POST', body: {} });
    assert.equal(retried.status, 201, JSON.stringify(retried.body));
    assert.ok(context.machine.calls.some(call => call.path === `/v1/sessions/${saved.sessions.at(-1).name}/settle-start`));
    assert.equal(context.machine.sessions.get(saved.sessions.at(-1).name).running, false);
    const messages = (await delivered(context, id, retried.body.name)).filter(value => !value.startsWith('[wc:context restart]'));
    assert.deepEqual(messages, ['first retry input', 'second retry input']);
  });
});

test('a successful first start delivers its message once in a terminal project', async () => {
  await withContext(async context => {
    const made = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'successful first' } });
    assert.equal(made.status, 201);
    const lead = made.body.sessions[0];
    assert.notEqual(lead.transport, 'native');
    assert.deepEqual(await delivered(context, made.body.id, lead.name), ['successful first']);
    const saved = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.body.id}.json`), 'utf8'));
    const records = saved.follow_through.filter(item => item.text === 'successful first');
    assert.equal(records.length, 1);
    assert.equal(saved.user_at, records[0].at);
    assert.ok(records[0].input_id);
  });
});

test('a failure before saving the thread leaves no thread', async () => {
  await withContext(async context => {
    context.machine.projects = { bad: { '/srv/invalid': 'is not a git repository' } };
    const before = (await api(context, '/threads')).body.threads.length;
    const made = await api(context, '/threads', { method: 'POST', body: { project: '/srv/invalid', message: 'keep draft' } });
    assert.equal(made.status, 400);
    assert.match(made.body.detail, /not a git repository/);
    assert.equal((await api(context, '/threads')).body.threads.length, before);
    const hub = new (require('../app/hub.js').Hub)({ stateDir: context.state });
    try {
      await require('../app/settings.js').update(hub, value => { value.disconnected_projects = [{ machine: 'hub', path: '/srv/disconnected' }]; });
      const blocked = await api(context, '/threads', { method: 'POST', body: { project: '/srv/disconnected', message: 'still a draft' } });
      assert.equal(blocked.status, 409);
      assert.match(blocked.body.detail, /disconnected/);
      assert.equal((await api(context, '/threads')).body.threads.length, before);
    } finally { await hub.close(); }
  });
});

test('a ready-made queue entry gets the normal follow-through side effects once', async () => {
  const { Hub } = require('../app/hub.js');
  const { enqueue } = require('../app/sessions.js');
  await withContext(async context => {
    const hub = new Hub({ stateDir: context.state });
    try {
      const lead = { name: 'wc-entry-lead', role: 'lead', live: true, queue: [], turn_visibility: 'private' };
      const record = { id: 'prior', lead: lead.name, state: 'confirmed', delivered_at: '2026-01-01T00:00:00Z', budget: 1,
        offers: { offer1: { actions: { yes: 'plan' } } } };
      const thread = { id: 'entry-effects', machine: 'hub', project: '/tmp/project', sessions: [lead], queues: {},
        cards: [{ id: 'offer1', options: [{ id: 'yes', label: 'Yes' }] }], follow_through: [record] };
      const first = { id: 'switch-entry', text: '[wc:context switch] continue', source: 'user', at: '2026-01-02T00:00:00Z' };
      await enqueue(hub, thread, lead.name, first.text, first.source, false, { _entry: first, save: false, deliver: false });
      assert.equal(record.interrupted, 'limit');
      assert.equal(first.private, true);
      const reply = { id: 'answer-entry', text: 'yes', source: 'user', at: '2026-01-03T00:00:00Z' };
      await enqueue(hub, thread, lead.name, reply.text, reply.source, false, { _entry: reply, save: false, deliver: false });
      assert.deepEqual(reply.follow, { offer_candidates: ['offer1'], answers: 'offer1' });
      assert.equal(thread.user_at, reply.at);
      const before = structuredClone(thread);
      await enqueue(hub, thread, lead.name, reply.text, reply.source, false, { _entry: { ...reply }, save: false, deliver: false });
      assert.deepEqual(thread, before);
    } finally { await hub.close(); }
  });
});

test('messages remain accepted after two failed lead attempts', async () => {
  await withContext(async context => {
    context.machine.startFailure = () => ({ status: 422, body: { error: 'start refused' } });
    const made = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'first' } });
    assert.equal(made.status, 201);
    const second = await api(context, `/threads/${made.body.id}/restart`, { method: 'POST', body: {} });
    assert.equal(second.status, 422);
    const file = path.join(context.state, 'threads', `${made.body.id}.json`);
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.deepEqual(saved.sessions.map(session => session.launch_confirmed), [false, false]);
    assert.deepEqual(saved.sessions.flatMap(session => session.queue.map(entry => entry.text)), ['first']);
    const later = await api(context, `/threads/${made.body.id}/messages`, { method: 'POST', body: { text: 'later' } });
    assert.equal(later.status, 202);
    context.machine.startFailure = null;
    const restart = await api(context, `/threads/${made.body.id}/restart`, { method: 'POST', body: {} });
    assert.equal(restart.status, 201);
    const messages = (await delivered(context, made.body.id, restart.body.name)).filter(value => !value.startsWith('[wc:context restart]'));
    assert.deepEqual(messages, ['first', 'later']);
  });
});


test('chat exposes whether the first lead can hold input in live and cached responses', async t => {
  const { Hub } = require('../app/hub.js');
  const { ChatResponseCache, conditionalChat, decorateChatResult } = require('../app/chat-cache.js');
  const { emptyThread } = require('../app/threads.js');
  const hub = new Hub({ stateDir: await require('./helpers/server.js').makeDir('first-chat-') });
  await hub.state.init();
  t.after(() => hub.close());
  const thread = { ...emptyThread({ project: '/srv/proj', machine: 'hub' }), sessions: [{ name: 'first', role: 'lead', live: false, status: 'failed', launch_confirmed: false, queue: [] }] };
  await hub.save(thread);
  const cache = new ChatResponseCache();
  const check = async expected => {
    assert.equal((await hub.chat(thread.id)).thread.first_start_waiting, expected);
    const result = await conditionalChat(hub, thread.id, { cache, decorate: decorateChatResult });
    assert.equal(JSON.parse(result.bodyBytes.toString()).thread.first_start_waiting, expected);
  };
  await check(true);
  await hub.updateThread(thread.id, item => { item.sessions[0].launch_confirmed = true; });
  await check(false);
});

test('gated start wait follows the saved operation in live, cached, and Agents projections', async t => {
  const { Hub } = require('../app/hub.js');
  const { ChatResponseCache, conditionalChat, decorateChatResult } = require('../app/chat-cache.js');
  const { emptyThread } = require('../app/threads.js');
  const { projectThread } = require('../app/polling.js');
  const { buildAgents } = require('../app/agents.js');
  const hub = new Hub({ stateDir: await require('./helpers/server.js').makeDir('gated-chat-') });
  await hub.state.init();
  t.after(() => hub.close());
  const thread = { ...emptyThread({ project: '/srv/proj', machine: 'hub' }), sessions: [{ name: 'lead', role: 'lead', live: false, status: 'ended', queue: [] }] };
  await hub.save(thread);
  const cache = new ChatResponseCache();
  let etag;
  const check = async expected => {
    assert.equal((await hub.chat(thread.id)).thread.restart_start_wait, expected);
    const result = await conditionalChat(hub, thread.id, { cache, decorate: decorateChatResult, ifNoneMatch: etag });
    assert.equal(result.status, 200);
    etag = result.etag;
    assert.equal(JSON.parse(result.bodyBytes.toString()).thread.restart_start_wait, expected);
    const saved = await hub.thread(thread.id);
    assert.equal(buildAgents([saved])[0].restart_start_wait, expected);
    assert.equal(buildAgents([projectThread(saved)])[0].restart_start_wait, expected);
  };
  await check(null);
  await hub.updateThread(thread.id, item => { item._gated_restart = { phase: 'placement', waiting_reason: 'quota wait' }; });
  assert.equal((await hub.chat(thread.id)).thread.restart_start_wait, null);
  await hub.updateThread(thread.id, item => { Object.assign(item._gated_restart, { waiting_reason: 'Waiting: Codex is too old.', waiting_problems: [{ provider: 'gpt', machine: 'hub', cause: 'too_old' }] }); });
  await check('Waiting: Codex is too old.');
  await hub.updateThread(thread.id, item => { delete item._gated_restart.waiting_problems; });
  await check(null);
});

test('gated restart wait is public for automatic recovery and an attempted restart', async t => {
  const { Hub } = require('../app/hub.js');
  const { emptyThread } = require('../app/threads.js');
  const succession = require('../app/succession.js');
  for (const automatic of [true, false]) await t.test(automatic ? 'automatic' : 'attempt', async t => {
    const machine = await startMachine();
    t.after(() => machine.stop());
    const dir = await require('./helpers/server.js').makeDir('gated-auto-');
    await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', ...entry(machine) } }));
    Object.assign(machine.status, {
      live_restart: 1, lead_succession: 1, lead_input_protocol: 1,
      native_starts: { projects: { '/srv/proj': { lead: { required: true, clis: ['claude'] } } } },
      claude: { installed: false, logged_in: true, tool_observation: 'missing' },
    });
    const hub = new Hub({ stateDir: dir, codeVersion: machine.status.version });
    await hub.state.init();
    t.after(() => hub.close());
    const lead = { name: 'lead', role: 'lead', provider: 'claude', cli: 'claude', account: 'default-claude', live: false, status: 'ended', created_at: new Date().toISOString(), init_gate: { state: 'open', submit_id: 'first' }, queue: [] };
    const record = { ...emptyThread({ project: '/srv/proj', machine: 'hub' }), sessions: [lead], active_lead: lead.name };
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      await succession.requestGatedRestart(hub, current, current.sessions[0], automatic ? { automatic: true } : { attemptId: 'attempt-one' });
    });
    const deadline = Date.now() + 3000;
    let result;
    do {
      result = await hub.chat(record.id);
      if (result.thread.restart_start_wait) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < deadline);
    assert.match(result.thread.restart_start_wait || '', /Waiting:/);
    assert.ok(result.cards.some(card => card.reason === 'start_problem' && !card.answered));
    assert.equal(result.thread.restart?.attempt_id || null, automatic ? null : 'attempt-one');
  });
});
