'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, sharedSetup } = require('./helpers/app.js');
const { setup, close } = sharedSetup();
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const boards = require('../app/boards.js');
const project = '/tmp/project';
const query = '?project=' + encodeURIComponent(project);
async function seed(c, fields = {}) {
  const record = { ...emptyThread({ machine: 'hub', project }), ...fields };
  await fs.mkdir(path.join(c.state, 'threads'), { recursive: true });
  await fs.writeFile(path.join(c.state, 'threads', record.id + '.json'), JSON.stringify(record));
  return record;
}
async function hubFor(c) { const hub = new Hub({ stateDir: c.state }); await hub.init(); return hub; }
const update = (c, id, body) => api(c, '/boards/items/' + id, { method: 'PUT', body: { project, ...body } });

test('board reads defaults, exact schema, ordering and status without writes', async t => {
  const c = await setup(); t.after(() => close(c));
  const a = await seed(c, { id: 'a', updated_at: '2020', stub: true, sessions: [], package_of: 'parent', saving_files: true });
  await seed(c, { id: 'b', updated_at: '2021' });
  await seed(c, { id: 'e', updated_at: '2021' });
  await seed(c, { id: 'c', updated_at: '2021', archived: true });
  await seed(c, { id: 'd', updated_at: '2021', assistant: true });
  const result = await api(c, '/boards' + query);
  assert.equal(result.status, 200); assert.deepEqual(result.body.linear, { on: false }); assert.deepEqual(result.body.items.map(i => i.id), ['b', 'e', 'a']);
  assert.deepEqual(Object.keys(result.body.items[0]).sort(), ['id','title','lane','group','group_explicit','is_stub','package_of','saving_files','stage','needs_you','waiting_on_parent','depends_on_parent','ready','updated_at','created_at'].sort());
  assert.equal(result.body.items[0].lane, 'active');
  assert.deepEqual([result.body.items[2].lane, result.body.items[2].stage, result.body.items[2].package_of, result.body.items[2].saving_files], ['backlog', 'Saved for later', 'parent', true]);
  await assert.rejects(fs.stat(path.join(c.state, 'boards.json')), { code: 'ENOENT' });
  assert.equal(JSON.parse(await fs.readFile(path.join(c.state, 'threads', a.id + '.json'))).updated_at, '2020');
});

test('a relative board project remains readable with Linear off', async t => {
  const c = await setup(); t.after(() => close(c));
  const hub = await hubFor(c); t.after(() => hub.close());
  const board = await boards.getBoard(hub, { machine: 'hub', project: 'relative-project' });
  assert.equal(board.project, 'relative-project');
  assert.deepEqual(board.linear, { on: false });
  assert.deepEqual(board.items, []);
});

test('group CRUD and atomic board moves through HTTP and store', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const a = await seed(c), b = await seed(c), outsider = await seed(c, { project: '/elsewhere' });
  const post = name => api(c, '/boards/groups', { method: 'POST', body: { project, name } });
  const created = await post(' Topic '); assert.equal(created.status, 201); const id = created.body.group.id;
  assert.match(id, /^[0-9a-f]{8}$/); assert.equal((await post('topic')).status, 409);
  for (const name of ['none', 'Ungrouped', '', 'a\nb', 'x'.repeat(61)]) assert.equal((await post(name)).status, 400);
  assert.equal((await api(c, '/boards/groups/' + id, { method: 'PUT', body: { project, name: 'Renamed' } })).status, 200);
  assert.equal((await update(c, a.id, { lane: 'someday', group: 'renamed' })).body.group, id);
  assert.equal((await update(c, a.id, { lane: 'active' })).body.group, id);
  const before = await fs.readFile(path.join(c.state, 'boards.json'), 'utf8');
  await assert.rejects(boards.moveItems(hub, { project, moves: [{ thread: a.id, lane: 'backlog' }, { thread: b.id, group: 'missing' }] }), { status: 404 });
  assert.equal(await fs.readFile(path.join(c.state, 'boards.json'), 'utf8'), before);
  await assert.rejects(boards.moveItems(hub, { project, moves: [{ thread: outsider.id, lane: 'active' }] }), { status: 422 });
  await assert.rejects(boards.moveItems(hub, { project, moves: [{ thread: outsider.id, lane: 'active' }], allowedIds: new Set() }), { status: 403 });
  for (const value of [null, '', 'none']) { await update(c, a.id, { group: id }); assert.equal((await update(c, a.id, { group: value })).body.group, null); }
  await update(c, a.id, { group: id });
  assert.equal((await api(c, '/boards/groups/' + id + query, { method: 'DELETE' })).status, 200);
  assert.equal((await api(c, '/boards' + query)).body.items.find(i => i.id === a.id).group, null);
  const another = await post('another'); assert.equal((await api(c, '/boards/groups/' + another.body.group.id, { method: 'DELETE', body: { project } })).status, 200);
  for (let i = 0; i < 50; i++) await boards.createGroup(hub, { project, name: 'group ' + i });
  await assert.rejects(boards.createGroup(hub, { project, name: 'overflow' }), { status: 422 });
});

test('browser stub lane is protected, opening preserves group and archive hides placement', async t => {
  const c = await setup(); t.after(() => close(c));
  const made = await api(c, '/threads', { method: 'POST', body: { project, stub: true, message: 'idea', title: 'Title', _initial_lane: 'up_next' } });
  assert.equal(made.status, 201); assert.equal(made.body.title, 'Title'); const id = made.body.id;
  let board = (await api(c, '/boards' + query)).body; assert.equal(board.items.find(i => i.id === id).lane, 'backlog');
  const group = (await api(c, '/boards/groups', { method: 'POST', body: { project, name: 'Topic' } })).body.group.id;
  await update(c, id, { lane: 'someday', group });
  const opened = await api(c, '/threads/' + id + '/open', { method: 'POST', body: { _lane: 'up_next', lane: 'backlog' } });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  board = (await api(c, '/boards' + query)).body; assert.deepEqual([board.items.find(i => i.id === id).lane, board.items.find(i => i.id === id).group], ['active', group]);
  const file = path.join(c.state, 'threads', id + '.json');
  // Opening answers before its first message is delivered; edit the record only after that save.
  let record;
  for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
    record = JSON.parse(await fs.readFile(file));
    if (!record.sessions[0].queue?.length) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.deepEqual(record.sessions[0].queue, []);
  record.archived = true; await fs.writeFile(file, JSON.stringify(record));
  assert.equal((await api(c, '/boards' + query)).body.items.some(i => i.id === id), false);
  record.archived = false; await fs.writeFile(file, JSON.stringify(record));
  assert.equal((await api(c, '/boards' + query)).body.items.find(i => i.id === id).group, group);
});

test('project identities, invalid targets and status are resolved without migration writes', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const settings = require('../app/settings.js');
  await settings.createMultiRepoProject(hub, { id: 'abcd', name: 'Multi', machine: 'hub', repos: [] });
  assert.equal((await boards.resolveProject(hub, undefined, 'multi:abcd')).project, 'multi:abcd');
  await assert.rejects(boards.resolveProject(hub, 'hub', 'multi:missing'), { status: 404 });
  await assert.rejects(boards.resolveProject(hub, 'missing', project), { status: 404 });
  await assert.rejects(boards.resolveProject(hub, 'hub', ''), { status: 400 });
  const active = await seed(c, { cards: [{ kind: 'question', id: 'q' }], updated_at: '2019' });
  const archived = await seed(c, { archived: true }); const special = await seed(c, { project_lead: true });
  const item = (await boards.getBoard(hub, { project })).items.find(i => i.id === active.id);
  assert.equal(item.needs_you, true); assert.equal(item.stage, 'Needs you');
  for (const record of [archived, special]) await assert.rejects(boards.moveItems(hub, { project, moves: [{ thread: record.id, lane: 'active' }] }), { status: 422 });
  await boards.moveItems(hub, { project, moves: [{ thread: active.id, lane: 'up_next' }] });
  assert.equal(JSON.parse(await fs.readFile(path.join(c.state, 'threads', active.id + '.json'))).updated_at, '2019');
});

test('created stubs and restart paths receive their intended lanes', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const threads = require('../app/threads.js');
  const parent = await seed(c);
  const child = await threads.createStub(hub, parent, { title: 'Child', summary: 'Work', depends_on_parent: false });
  const lane = async id => (await boards.getBoard(hub, { project })).items.find(i => i.id === id).lane;
  assert.equal(await lane(child.id), 'up_next');
  for (const [by, packageOf] of [['assistant', null], ['user', null], ['user', parent.id]]) {
    const stub = await seed(c, { stub: true, sessions: [], context: 'work',
      ...(packageOf ? { package_of: packageOf, package_item: 'part' } : {}),
    });
    if (packageOf) {
      await hub.updateThread(packageOf, coordinator => {
        coordinator.package = {
          rev: 1, confirmed_rev: 1, finished_at: null,
          items: [{ id: 'part', title: 'Part', scope: 'Work', needs: [], thread: stub.id }],
        };
      });
    }
    await boards.moveItems(hub, { project, moves: [{ thread: stub.id, lane: 'someday' }] });
    await hub.restartLead(stub.id, by);
    assert.equal(await lane(stub.id), 'active');
  }
  const waiting = await threads.createStub(hub, parent, { title: 'Waiting child', summary: 'Work', depends_on_parent: true });
  await assert.rejects(hub.restartLead(waiting.id, 'assistant'), { status: 409, message: 'this thread is waiting on its parent' });
  assert.equal(await lane(waiting.id), 'up_next');
  const archived = await seed(c, { stub: true, sessions: [], archived: true });
  assert.equal((await api(c, '/threads/' + archived.id + '/open', { method: 'POST', body: {} })).status, 409);
});

test('agent starts and failed launches land in Active', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const run = require('../app/assistant-actions.js').run;
  const policy = { source: {}, target: async () => {}, include: () => true };
  const lane = async id => (await boards.getBoard(hub, { project })).items.find(i => i.id === id).lane;
  const success = await run(hub, { action: 'start', project, machine: 'hub', message: 'work' }, policy);
  assert.equal(success.ok, true); assert.equal(await lane(success.thread), 'active');
  await boards.moveItems(hub, { project, moves: [{ thread: success.thread, lane: 'up_next' }] });
  await hub.withThread(success.thread, async () => {
    const started = await hub.thread(success.thread);
    await require('../app/sessions.js').stopManagedSession(hub, started, started.sessions[0]);
  });
  await hub.restartLead(success.thread, 'assistant');
  assert.equal(await lane(success.thread), 'up_next');
  c.machine.startOk = false;
  const failed = await run(hub, { action: 'start', project, machine: 'hub', message: 'more work' }, policy);
  assert.equal(failed.ok, false); assert.equal(await lane(failed.thread), 'active');
  const stub = await seed(c, { stub: true, sessions: [], context: 'idea' });
  const group = (await boards.createGroup(hub, { project, name: 'Topic' })).group.id;
  await boards.moveItems(hub, { project, moves: [{ thread: stub.id, lane: 'someday', group }] });
  await hub.withThread(stub.id, () => require('../app/threads.js').openStub(hub, stub.id));
  const kept = (await hub.thread(stub.id)).sessions;
  assert.deepEqual(kept.map(s => [s.role, s.live, s.status]), [['lead', false, 'failed']]);
  assert.match(kept[0].queue[0].text, /idea/);
  const item = (await boards.getBoard(hub, { project })).items.find(i => i.id === stub.id);
  assert.deepEqual([item.lane, item.group], ['active', group]);
});


test('explicit and automatic group state survives board operations', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const a = await seed(c), b = await seed(c), legacy = await seed(c);
  const one = (await boards.createGroup(hub, { project, name: 'One' })).group;
  const two = (await boards.createGroup(hub, { project, name: 'Two' })).group;
  const boardFile = path.join(c.state, 'boards.json');
  const data = JSON.parse(await fs.readFile(boardFile));
  const key = (await boards.resolveProject(hub, 'hub', project)).identityKey;
  data.projects[key].items[legacy.id] = { lane: 'active', group: one.id };
  await fs.writeFile(boardFile, JSON.stringify(data));
  const item = async id => (await boards.getBoard(hub, { project })).items.find(i => i.id === id);
  assert.equal((await item(legacy.id)).group_explicit, false);
  let result = await boards.placeThreadIfAuto(hub, a, 'one');
  assert.deepEqual(result, { placed: true, group: one.id, group_name: 'One' });
  assert.equal((await item(a.id)).group_explicit, false);
  result = await boards.moveItems(hub, { project, moves: [{ thread: a.id, lane: 'someday' }] });
  assert.deepEqual([result.updated[0].group, result.updated[0].group_explicit], [one.id, false]);
  result = await boards.moveItems(hub, { project, moves: [{ thread: a.id, group: two.id }] });
  assert.equal(result.updated[0].group_explicit, true);
  assert.equal((await item(a.id)).group_explicit, true);
  result = await boards.moveItems(hub, { project, moves: [{ thread: a.id, lane: 'active' }] });
  assert.deepEqual([result.updated[0].group, result.updated[0].group_explicit], [two.id, true]);
  for (const group of [null, 'none', '']) {
    result = await boards.moveItems(hub, { project, moves: [{ thread: b.id, group }] });
    assert.deepEqual([result.updated[0].group, result.updated[0].group_explicit], [null, true]);
    assert.equal((await item(b.id)).group_explicit, true);
  }
  hub.allThreads = () => { throw new Error('must not scan threads'); };
  assert.deepEqual(await boards.getThreadGroup(hub, a), { groups: [one, two], group: two.id, group_explicit: true });
  assert.deepEqual(await boards.getThreadGroup(hub, { ...a, project: 'multi:deleted' }), { groups: [], group: null, group_explicit: false });
  assert.deepEqual(await boards.getThreadGroup(hub, { ...a, machine: 'missing' }), { groups: [], group: null, group_explicit: false });
  assert.deepEqual(await boards.placeThreadIfAuto(hub, a, one.id), { placed: false, reason: 'already-set', group: two.id, group_explicit: true });
  assert.deepEqual(await boards.placeThreadIfAuto(hub, b, one.id), { placed: false, reason: 'already-set', group: null, group_explicit: true });
  assert.deepEqual(await boards.placeThreadIfAuto(hub, legacy, one.id), { placed: false, reason: 'already-set', group: one.id, group_explicit: false });
  for (const ref of ['', '  ', 'none', 'UNGROUPED']) await assert.rejects(boards.placeThreadIfAuto(hub, a, ref), { status: 400 });
  const fresh = await seed(c);
  await assert.rejects(boards.placeThreadIfAuto(hub, fresh, 'missing'), { status: 404, message: 'group not found' });
  for (const thread of [{ ...fresh, archived: true }, { ...fresh, assistant: true }]) await assert.rejects(boards.placeThreadIfAuto(hub, thread, one.id), { status: 422 });
  await boards.deleteGroup(hub, { project, groupRef: two.id });
  const stored = JSON.parse(await fs.readFile(boardFile)).projects[key].items[a.id];
  assert.equal(stored.group, null); assert.equal(Object.hasOwn(stored, 'group_explicit'), false);
  assert.deepEqual(await boards.placeThreadIfAuto(hub, a, one.id), { placed: true, group: one.id, group_name: 'One' });
  await boards.deleteGroup(hub, { project, groupRef: one.id });
  assert.deepEqual(await boards.placeThreadIfAuto(hub, b, 'anything'), { placed: false, reason: 'no-groups', group: null, group_explicit: true });
});

test('setThreadBoard and setThreadLane preserve explicit choices and handle deleted groups', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const a = await seed(c), b = await seed(c);
  const group = (await boards.createGroup(hub, { project, name: 'Topic' })).group.id;
  const state = async thread => { const board = await boards.getBoard(hub, { project }); const i = board.items.find(x => x.id === thread.id); return [i.lane, i.group, i.group_explicit]; };
  await boards.setThreadBoard(hub, a, { lane: 'backlog', group, group_explicit: true });
  await boards.setThreadBoard(hub, b, { group: null, group_explicit: true });
  assert.deepEqual(await state(a), ['backlog', group, true]);
  assert.deepEqual(await state(b), ['active', null, true]);
  for (const thread of [a, b]) {
    await boards.setThreadBoard(hub, thread, { lane: 'someday', group: null, group_explicit: false, ifAuto: true });
    await boards.setThreadLane(hub, thread, 'up_next');
  }
  assert.deepEqual(await state(a), ['up_next', group, true]);
  assert.deepEqual(await state(b), ['up_next', null, true]);
  await assert.rejects(boards.setThreadBoard(hub, a, { lane: 'invalid' }), { status: 400 });
  await boards.deleteGroup(hub, { project, groupRef: group });
  await boards.setThreadBoard(hub, a, { group, group_explicit: true });
  assert.deepEqual(await state(a), ['up_next', null, false]);
});

test('board visibility defaults for new and existing entries and normalizes stored values', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const read = async () => (await api(c, '/boards' + query)).body.visible_lanes;
  assert.deepEqual(await read(), ['active', 'up_next']);
  await boards.createGroup(hub, { project, name: 'Existing' });
  assert.deepEqual(await read(), ['active', 'up_next']);
  const file = path.join(c.state, 'boards.json'), data = JSON.parse(await fs.readFile(file));
  const board = Object.values(data.projects)[0];
  for (const value of [null, 'active']) { board.visible_lanes = value; await fs.writeFile(file, JSON.stringify(data)); assert.deepEqual(await read(), ['active', 'up_next']); }
  board.visible_lanes = ['someday', 'active', 'someday', 'unknown']; await fs.writeFile(file, JSON.stringify(data));
  assert.deepEqual(await read(), ['active', 'someday']);
});

test('lane visibility persists toggles including all unchecked and re-enabled', async t => {
  const c = await setup(); t.after(() => close(c));
  const put = (lane, visible) => api(c, '/boards/lanes/' + lane, { method: 'PUT', body: { project, visible } });
  for (const lane of boards.LANES) assert.equal((await put(lane, false)).status, 200);
  assert.deepEqual((await api(c, '/boards' + query)).body.visible_lanes, []);
  assert.deepEqual((await put('backlog', true)).body, { lane: 'backlog', visible: true, visible_lanes: ['backlog'] });
  assert.deepEqual((await api(c, '/boards' + query)).body.visible_lanes, ['backlog']);
});

test('lane visibility rejects invalid lanes and non-boolean values', async t => {
  const c = await setup(); t.after(() => close(c));
  for (const [lane, visible] of [['invalid', true], ['active', 'false'], ['active', null]]) {
    assert.equal((await api(c, '/boards/lanes/' + lane, { method: 'PUT', body: { project, visible } })).status, 400);
  }
});

test('lane visibility is isolated per project', async t => {
  const c = await setup(); t.after(() => close(c));
  await api(c, '/boards/lanes/active', { method: 'PUT', body: { project, visible: false } });
  assert.deepEqual((await api(c, '/boards' + query)).body.visible_lanes, ['up_next']);
  assert.deepEqual((await api(c, '/boards?project=' + encodeURIComponent('/other'))).body.visible_lanes, ['active', 'up_next']);
});

test('lane visibility supports multi-repo projects', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  await require('../app/settings.js').createMultiRepoProject(hub, { id: 'abcd', name: 'Multi', machine: 'hub', repos: [] });
  const multiProject = 'multi:abcd';
  assert.deepEqual((await api(c, '/boards/lanes/someday', { method: 'PUT', body: { project: multiProject, visible: true } })).body.visible_lanes, ['active', 'up_next', 'someday']);
  assert.deepEqual((await api(c, '/boards?project=' + encodeURIComponent(multiProject))).body.visible_lanes, ['active', 'up_next', 'someday']);
});

test('auto-only moves place eligible stubs and skip existing choices or opened threads', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const stub = () => seed(c, { stub: true, sessions: [] });
  const eligible = await stub(), grouped = await stub(), explicit = await stub(), opened = await seed(c), archived = await seed(c, { stub: true, sessions: [], archived: true });
  const group = (await boards.createGroup(hub, { project, name: 'Topic' })).group.id;
  await boards.moveItems(hub, { project, moves: [{ thread: eligible.id, lane: 'someday' }, { thread: grouped.id, group }, { thread: explicit.id, group: null }, { thread: opened.id, lane: 'up_next' }] });
  const move = (thread, target = 'missing') => boards.moveItems(hub, { project, moves: [{ thread: thread.id, group: target, if_auto: true }] });
  assert.deepEqual((await move(eligible, 'Topic')).updated[0], { thread_id: eligible.id, lane: 'someday', group, group_explicit: false });
  const file = path.join(c.state, 'boards.json');
  for (const [thread, lane, current, groupExplicit] of [[grouped, 'backlog', group, true], [explicit, 'backlog', null, true], [opened, 'up_next', null, false], [archived, 'backlog', null, false]]) {
    const before = await fs.readFile(file, 'utf8');
    assert.deepEqual((await move(thread)).updated[0], { thread_id: thread.id, lane, group: current, group_explicit: groupExplicit, skipped: true });
    assert.equal(await fs.readFile(file, 'utf8'), before);
  }
  const batched = await stub();
  const batchRes = await boards.moveItems(hub, { project, moves: [{ thread: archived.id, group: 'Topic', if_auto: true }, { thread: batched.id, group: 'Topic', if_auto: true }] });
  assert.deepEqual(batchRes.updated, [
    { thread_id: archived.id, lane: 'backlog', group: null, group_explicit: false, skipped: true },
    { thread_id: batched.id, lane: 'backlog', group, group_explicit: false },
  ]);
  await assert.rejects(boards.moveItems(hub, { project, moves: [{ thread: archived.id, group: 'Topic' }] }), { status: 422, message: 'archived or special threads cannot be placed on the board' });
  const fresh = await stub();
  const before = await fs.readFile(file, 'utf8');
  await assert.rejects(move(fresh), { status: 404, message: 'group not found' });
  assert.equal(await fs.readFile(file, 'utf8'), before);
  await boards.deleteGroup(hub, { project, groupRef: group });
  const noGroupsBefore = await fs.readFile(file, 'utf8');
  assert.deepEqual((await move(fresh)).updated[0], { thread_id: fresh.id, lane: 'backlog', group: null, group_explicit: false, skipped: true });
  assert.equal(await fs.readFile(file, 'utf8'), noGroupsBefore);
});

test('auto-only moves validate their flag and group combinations', async t => {
  const c = await setup(); t.after(() => close(c)); const hub = await hubFor(c);
  const thread = await seed(c, { stub: true, sessions: [] });
  for (const fields of [{ group: 'Topic', if_auto: 'true' }, { if_auto: true }, { group: 'Topic', lane: 'active', if_auto: true }, ...[null, '', '  ', 'none', ' NoNe ', 'ungrouped', 'Ungrouped'].map(group => ({ group, if_auto: true }))]) {
    await assert.rejects(boards.moveItems(hub, { project, moves: [{ thread: thread.id, ...fields }] }), { status: 400, message: 'invalid moves' });
  }
});

test('checking board moves validates a batch without writing placement', async t => {
  const c = await setup(); t.after(() => close(c));
  const hub = await hubFor(c); t.after(() => hub.close());
  const item = await seed(c);
  const file = path.join(c.state, 'boards.json');
  await boards.checkMoves(hub, { project, moves: [{ thread: item.id, lane: 'someday' }] });
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
  await assert.rejects(boards.checkMoves(hub, { project, moves: [{ thread: item.id, group: 'missing' }] }), { status: 404 });
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});
