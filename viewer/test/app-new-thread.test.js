'use strict';

// Spec "Hub" of new-thread-screen: GET /new-thread, saved directories, the default folder,
// the path check at thread start, and template scope over saved paths.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { api, close, setup, thread } = require('./helpers/app.js');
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
  assert.equal(single.repository_default, 'trunk');
  assert.equal(sessionProject(single).base_branch, 'main');
  const multi = { id: 'bbbbbbbbbbbb', multi_repo: { id: 'g', primary: 'one', repos: [{ alias: 'one', path: '/srv/one' }, { alias: 'two', path: '/srv/two', base_branch: 'dev', default_branch: 'dev' }] } };
  const receipt = name => ({ worktree: '/w', repos: [{ alias: 'one', worktree: '/w/one', default_branch: name, repository_default: name }, { alias: 'two', worktree: '/w/two', default_branch: name, repository_default: name }] });
  adoptLeadReceipt(multi, 'lead', receipt('main'));
  delete multi.worktree;
  adoptLeadReceipt(multi, 'lead', receipt('trunk'));
  assert.deepEqual(sessionProject(multi).multi_repo.repos.map(repo => repo.base_branch), ['main', 'dev']);
  assert.deepEqual(multi.multi_repo.repos.map(repo => repo.repository_default), ['trunk', 'trunk']);
});

test('a chosen base refuses a start with 503 when machine status cannot be read', async () => {
  await withContext(async (context) => {
    await thread(context);
    context.machine.statusOverride = { status: 500, body: { error: 'down' } };
    const before = startBodies(context).length;
    await thread(context);
    assert.equal(startBodies(context).length, before + 1, 'no status check without a chosen base');
    const refused = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex', base_choice: { primary: 'dev' } } });
    assert.equal(refused.status, 503);
    assert.equal(startBodies(context).length, before + 1);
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
