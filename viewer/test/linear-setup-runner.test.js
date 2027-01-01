'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const boards = require('../app/boards');
const { setup, idea, project, job, propose, drive, key, deadline, until, boardRoute } = require('./helpers/linear-setup');

test('following a single-team project creates a workspace label', async t => {
  const ctx = await setup(t); await idea(ctx, 'project-item');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Project label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'project-item', group: group.id }] });
  ctx.fake.data.projects.push({ id: 'one-team-project', name: 'One team', teamIds: ['team-a'] });
  const settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'project', id: 'one-team-project' } });
  await propose(ctx, [{ item: 'project-item', action: 'create', team: 'team-a', title: 'Project issue', description: 'Details' }]);
  const finished = await drive(ctx, current => current.state === 'finished');
  const label = finished.labels.find(row => row.category === group.id);
  assert.equal(label.team_id, null);
  assert.equal(ctx.fake.data.labels.find(row => row.id === label.id).team, null);
  assert.equal(ctx.fake.requests('CreateLabel')[0].body.variables.input.teamId, undefined);
  const issue = ctx.fake.requests('CreateIssue')[0].body.variables.input;
  assert.deepEqual(issue.labelIds, [label.id]);
  assert.equal(issue.projectId, 'one-team-project');
});

test('created issue uses reviewed text, agent line and the newly created label', async t => {
  const ctx = await setup(t); await idea(ctx, 'created');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Fresh category' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'created', group: group.id }] });
  await propose(ctx, [{ item: 'created', action: 'create', team: 'team-a', title: 'Reviewed title', description: 'Reviewed description' }]);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].result.status, 'done');
  const sent = ctx.fake.requests('CreateIssue')[0].body.variables.input;
  assert.equal(sent.title, 'Reviewed title');
  assert.match(sent.description, /^Reviewed description/);
  assert.match(sent.description, /Written by an agent in Wheelchair\.$/);
  assert.deepEqual(sent.labelIds, [ctx.fake.data.labels.find(label => label.name === 'Fresh category').id]);
  const writes = ctx.hub.linear.items.get('workspace').writes.entries.filter(entry => ['createLabel', 'createIssue'].includes(entry.op));
  assert.deepEqual(writes.map(entry => entry.owner), [
    { workspace_id: 'workspace', person_id: 'person' }, { workspace_id: 'workspace', person_id: 'person' }
  ]);
  assert.equal((await job(ctx)).rev, finished.rev);
});

const proposal = (item, action = 'create') => ({ item, action, ...(action === 'create' ? { team: 'team-a', title: `Title ${item}`, description: 'Details' } : {}) });

async function resume(ctx) {
  const current = await job(ctx);
  await ctx.hub.linearSetup.resume({ ...project, id: current.id, rev: current.rev });
}
async function pause(ctx) {
  const current = await job(ctx);
  await ctx.hub.linearSetup.pause({ ...project, id: current.id });
}

test('refusal stops with the shared sentence and resume retries the same id with a new key', async t => {
  const ctx = await setup(t); await idea(ctx, 'refused');
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await propose(ctx, [proposal('refused')]);
  const stopped = await drive(ctx, current => current.state === 'stopped');
  const row = stopped.rows[0];
  const text = "Linear refused Title refused. Ask a workspace admin to give you permission to create issues. If Workspace is on Linear's free plan, it may also have reached its limit of 250 active issues.";
  assert.equal(row.result.text, text);
  assert.equal(stopped.reason, `${text} Then resume.`);
  await until(async () => !(await ctx.hub.linearBoard.store.get(await key(ctx))).links.refused);
  await resume(ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].issue_id, row.issue_id);
  assert.equal(finished.rows[0].attempt, row.attempt + 1);
  assert.equal(ctx.fake.data.issues.filter(value => value.id === row.issue_id).length, 1);
  const writes = ctx.hub.linear.items.get('workspace').writes.entries.filter(entry => entry.id === row.issue_id);
  assert.equal(new Set(writes.map(value => value.key)).size, 2);
});

for (const action of ['leave', 'link', 'merge', 'drop']) {
  test(`a refused create changed to ${action} executes the edited action`, async t => {
    const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
    const ctx = await setup(t, { machine });
    await idea(ctx, 'source');
    if (action === 'merge') await idea(ctx, 'target');
    ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
    await propose(ctx, [proposal('source'), ...(action === 'merge' ? [proposal('target', 'leave')] : [])]);
    const stopped = await drive(ctx, current => current.state === 'stopped');
    await until(async () => !(await ctx.hub.linearBoard.store.get(await key(ctx))).links.source);
    const row = stopped.rows.find(value => value.item === 'source');
    await ctx.hub.linearSetup.saveRow({ ...project, id: stopped.id, item: 'source', row_rev: row.rev, action,
      ...(action === 'link' ? { issue: 'first' } : {}), ...(action === 'merge' ? { into: 'target' } : {}) });
    await resume(ctx);
    const finished = await drive(ctx, current => current.state === 'finished');
    assert.equal(finished.rows.find(value => value.item === 'source').result.status, 'done');
    assert.equal(ctx.fake.requests('CreateIssue').length, 1);
    if (action === 'link') assert.equal((await ctx.hub.linearBoard.store.get(await key(ctx))).links.source.issue_id, 'first');
    if (action === 'merge') assert.match((await ctx.hub.thread('target')).context, /Idea text/);
    if (['merge', 'drop'].includes(action)) assert.equal((await ctx.hub.thread('source')).archived, true);
  });
}

test('pause keeps the in-flight create locked, saves its result, and starts no second row', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); await idea(ctx, 'two');
  const held = ctx.fake.hold('CreateIssue');
  await propose(ctx, [proposal('one'), proposal('two')]);
  await deadline(held.waitUntilHeld);
  await pause(ctx);
  const before = await job(ctx), pending = before.rows.find(row => row.issue_id);
  assert.equal(require('../app/linear-setup/items').locked(pending), true);
  held.release();
  const paused = await drive(ctx, current => current.rows.find(row => row.item === pending.item).result?.status === 'done');
  assert.equal(paused.state, 'paused');
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  assert.equal(paused.rows.filter(row => row.result).length, 1);
  await resume(ctx);
  await drive(ctx, current => current.state === 'finished');
  assert.equal(ctx.fake.requests('CreateIssue').length, 2);
});

for (const manualPause of [false, true]) {
  test(`board off holds an in-flight create until resume${manualPause ? ' after user pause' : ''}`, async t => {
    const ctx = await setup(t); await idea(ctx, 'one'); await idea(ctx, 'two');
    const held = ctx.fake.hold('CreateIssue');
    await propose(ctx, [proposal('one'), proposal('two')]); await deadline(held.waitUntilHeld);
    if (manualPause) { await pause(ctx); assert.equal((await job(ctx)).reason, null); }
    let settings = await boardRoute(ctx, 'GET', 'settings');
    const follow = { kind: 'team', id: 'team-a' };
    settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow });
    await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow });
    held.release();
    const workspace = ctx.hub.linear.items.get('workspace');
    await until(() => workspace.writes.entries.some(entry => entry.op === 'createIssue' && entry.status === 'settled'));
    await ctx.hub.linearSetup.tick();
    let current = await job(ctx), first = current.rows.find(row => row.issue_id);
    assert.equal(current.state, 'paused'); assert.ok(current.reason);
    assert.equal(require('../app/linear-setup/items').locked(first), true); assert.equal(first.result, null);
    await ctx.hub.linearSetup.tick(); await ctx.hub.linearSetup.tick();
    current = await job(ctx); first = current.rows.find(row => row.issue_id);
    assert.equal(current.state, 'paused'); assert.ok(current.reason);
    assert.equal(require('../app/linear-setup/items').locked(first), true); assert.equal(first.result, null);
    assert.equal(ctx.fake.requests('CreateIssue').length, 1);
    await resume(ctx);
    const finished = await drive(ctx, value => value.state === 'finished');
    assert.equal(finished.reason, null); assert.equal(finished.rows.find(row => row.item === first.item).result.status, 'done');
    assert.equal(finished.rows.filter(row => row.result?.status === 'done').length, 2);
    assert.equal(ctx.fake.requests('CreateIssue').length, 2);
    for (const row of finished.rows) assert.equal(ctx.fake.requests('CreateIssue').filter(req => req.body.variables.input.id === row.issue_id).length, 1);
  });
}

test('a label queued before pause stays locked and settles once while paused', async t => {
  const ctx = await setup(t); await idea(ctx, 'one');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Fresh label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'one', group: group.id }] });
  const held = ctx.fake.hold('CreateLabel');
  await propose(ctx, [proposal('one')]); await deadline(held.waitUntilHeld); await pause(ctx);
  assert.equal(require('../app/linear-setup/items').locked((await job(ctx)).labels[0]), true);
  held.release();
  const saved = await drive(ctx, current => current.labels[0].result?.status === 'done');
  assert.equal(saved.state, 'paused');
  assert.equal(ctx.fake.requests('CreateLabel').length, 1);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await resume(ctx); await drive(ctx, current => current.state === 'finished');
  assert.equal(ctx.fake.requests('CreateLabel').length, 1);
});

test('an existing label is used without creating it again', async t => {
  const ctx = await setup(t); await idea(ctx, 'one');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Added elsewhere' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'one', group: group.id }] });
  ctx.fake.data.labels.push({ id: 'existing-new', name: 'Added elsewhere', color: '#123456', isGroup: false, team: { id: 'team-a' } });
  await propose(ctx, [proposal('one')]);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.labels[0].result.text, 'Already there.');
  assert.equal(finished.labels[0].id, 'existing-new');
  assert.equal(ctx.fake.requests('CreateLabel').length, 0);
  assert.deepEqual(ctx.fake.requests('CreateIssue')[0].body.variables.input.labelIds, ['existing-new']);
});

test('sign-out pauses and a changed follow stops without discarding results', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); await idea(ctx, 'two');
  const held = ctx.fake.hold('CreateIssue');
  await propose(ctx, [proposal('one', 'leave'), proposal('two')]);
  await deadline(held.waitUntilHeld);
  const workspace = ctx.hub.linear.items.get('workspace');
  await workspace.signin.end('expired');
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).state, 'paused');
  held.release();
  const before = await job(ctx);
  const auth = await ctx.signin('sign-in', { workspace_id: 'workspace' });
  const response = await fetch(auth.url, { redirect: 'manual' });
  const redirect = new URL(response.headers.get('location'));
  await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  const settings = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-b' } });
  await ctx.hub.linearSetup.refresh(await key(ctx));
  const stopped = await job(ctx);
  assert.equal(stopped.state, 'stopped');
  assert.equal(stopped.reason, 'The board now follows something else in Linear. Start again to compare with it.');
  assert.deepEqual(stopped.rows.map(row => row.result), before.rows.map(row => row.result));
});

for (const scenario of ['gained issue', 'archived', 'opened', 'target opened', 'issue linked', 'issue closed']) {
  test(`S3 recheck: ${scenario} is settled with the specified result and the run continues`, async t => {
    const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
    const ctx = await setup(t, { machine });
    await idea(ctx, 'source');
    if (scenario === 'target opened') await idea(ctx, 'target');
    if (scenario === 'issue linked') await idea(ctx, 'other');
    await idea(ctx, 'blocker');
    const held = ctx.fake.hold('CreateIssue');
    const action = scenario === 'opened' ? 'drop' : scenario === 'target opened' ? 'merge' : ['issue linked', 'issue closed'].includes(scenario) ? 'link' : 'leave';
    const entries = [proposal('blocker'), ...(scenario === 'target opened' ? [proposal('target', 'leave')] : []), { item: 'source', action,
      ...(action === 'link' ? { issue: 'first' } : {}), ...(action === 'merge' ? { into: 'target' } : {}) },
      ...(scenario === 'issue linked' ? [proposal('other', 'leave')] : [])];
    await propose(ctx, entries); await deadline(held.waitUntilHeld);
    let expected;
    if (scenario === 'gained issue') {
      await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'source', issue: 'first' });
      expected = ['done', 'Already has ABC-first.'];
    } else if (scenario === 'archived') {
      await ctx.hub.archive('source', 'user'); expected = ['skipped', 'This item is no longer on the board.'];
    } else if (scenario === 'opened' || scenario === 'target opened') {
      const id = scenario === 'opened' ? 'source' : 'target';
      const record = await ctx.hub.thread(id); record.sessions.push({ name: 'opened', role: 'lead', live: false }); await ctx.hub.save(record);
      expected = scenario === 'opened' ? ['skipped', 'This idea was opened, so it was kept.'] : ['skipped', 'target can no longer take this idea\'s text.'];
    } else if (scenario === 'issue linked') {
      await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'other', issue: 'first' });
      expected = ['skipped', 'ABC-first is already linked to other.'];
    } else {
      ctx.fake.data.issues.find(issue => issue.id === 'first').state = { id: 'done-a' };
      expected = ['skipped', 'ABC-first is no longer open in Alpha.'];
    }
    held.release();
    const finished = await drive(ctx, current => current.state === 'finished');
    const result = finished.rows.find(row => row.item === 'source').result;
    assert.deepEqual([result.status, result.text], expected);
    assert.equal(finished.rows.find(row => row.item === 'blocker').result.status, 'done');
  });
}

for (const phase of ['before applying', 'after applying']) {
  test(`restart during issue create ${phase} leaves exactly one issue and finishes the row`, async t => {
    const ctx = await setup(t, { outageWorkspace: true }); await idea(ctx, 'restart');
    const held = phase === 'before applying' ? ctx.fake.hold('CreateIssue') : ctx.fake.holdAfterApplying('CreateIssue');
    await propose(ctx, [proposal('restart')]); await deadline(held.waitUntilHeld);
    const started = await job(ctx), id = started.rows[0].issue_id;
    assert.ok(id); assert.equal(started.rows[0].attempt, 1);
    await require('./helpers/linear-setup').restart(t, ctx, held);
    ctx.advance(10000);
    const finished = await drive(ctx, current => current.state === 'finished');
    assert.equal(finished.rows[0].issue_id, id);
    assert.equal(finished.rows[0].result.status, 'done');
    assert.equal(ctx.fake.data.issues.filter(issue => issue.id === id).length, 1);
  });
}

test('a pause beyond receipt expiry never creates a second issue', async t => {
  const ctx = await setup(t); await idea(ctx, 'old');
  const held = ctx.fake.hold('CreateIssue');
  await propose(ctx, [proposal('old')]); await deadline(held.waitUntilHeld); await pause(ctx);
  held.release();
  await until(() => ctx.fake.data.issues.some(value => value.title === 'Title old'));
  const workspace = ctx.hub.linear.items.get('workspace');
  await until(() => workspace.writes.entries.some(entry => entry.op === 'createIssue' && entry.status === 'settled'));
  ctx.advance(31 * 86400000);
  const tokens = ctx.fake.grant();
  await workspace.signin.save({ ...workspace.signin.record, ...tokens, expires_at: ctx.hub.now() + tokens.expires_in * 1000 });
  await resume(ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].result.status, 'done');
  assert.equal(ctx.fake.data.issues.filter(value => value.id === finished.rows[0].issue_id).length, 1);
});

test('labels, creates and links, merges, then drops run in board order', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine });
  for (const id of ['drop', 'merge', 'target', 'linked', 'created']) await idea(ctx, id);
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Order label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'created', group: group.id }] });
  const events = [], board = ctx.hub.linearBoard, archive = ctx.hub.archive.bind(ctx.hub);
  const create = board.create.bind(board), link = board.link.bind(board);
  board.create = async (...args) => { events.push(`create:${args[0].thread}`); return create(...args); };
  board.link = async (...args) => { events.push(`link:${args[0].thread}`); return link(...args); };
  ctx.hub.archive = async id => { events.push(`archive:${id}`); return archive(id, 'user'); };
  await propose(ctx, [proposal('target', 'leave'), { item: 'merge', action: 'merge', into: 'target' },
    proposal('drop', 'drop'), { item: 'linked', action: 'link', issue: 'first' }, proposal('created')]);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.deepEqual(events, ['create:created', 'link:linked', 'archive:merge', 'archive:drop']);
  assert.equal(finished.labels[0].result.status, 'done');
  const sent = ctx.fake.allRequests().filter(req => ['CreateLabel', 'CreateIssue'].includes(req.op));
  assert.deepEqual(sent.map(req => req.op), ['CreateLabel', 'CreateIssue']);
  const rev = finished.rev;
  await ctx.hub.linearSetup.refresh(await key(ctx));
  assert.equal((await job(ctx)).rev, rev);
});

test('a credential in a merge skips it, and an archive refusal is reported', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine });
  await idea(ctx, 'refused'); await idea(ctx, 'secret', { context: 'sk-' + 'ABcde12345'.repeat(3) }); await idea(ctx, 'target');
  const archive = ctx.hub.archive.bind(ctx.hub);
  ctx.hub.archive = (id, by) => id === 'refused' ? Promise.reject(Object.assign(new Error('Archive was refused.'), { status: 409 })) : archive(id, by);
  await propose(ctx, [proposal('target', 'leave'), { item: 'secret', action: 'merge', into: 'target' }, proposal('refused', 'drop')]);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows.find(row => row.item === 'secret').result.text, "This idea's text looks like it holds a password or key, so it was kept.");
  assert.equal(finished.rows.find(row => row.item === 'refused').result.text, 'Archive was refused.');
  assert.equal((await ctx.hub.thread('secret')).archived, false);
  assert.equal((await ctx.hub.thread('refused')).archived, false);
  assert.equal((await ctx.hub.thread('target')).context, 'Idea text');
});

test('merge is appended once when the hub restarts before archive', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine });
  await idea(ctx, 'source', { context: 'Unique source text' }); await idea(ctx, 'target');
  let arrived;
  const entered = new Promise(resolve => { arrived = resolve; });
  ctx.hub.archive = async () => { arrived(); throw new Error('simulated interruption'); };
  await propose(ctx, [proposal('target', 'leave'), { item: 'source', action: 'merge', into: 'target' }]);
  await deadline(entered);
  assert.match((await ctx.hub.thread('target')).context, /Unique source text/);
  assert.equal((await ctx.hub.thread('source')).archived, false);
  const saved = await job(ctx);
  assert.equal(saved.rows.find(row => row.item === 'source').step, 'appended');
  await require('./helpers/linear-setup').restart(t, ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows.find(row => row.item === 'source').result.status, 'done');
  assert.equal((await ctx.hub.thread('target')).context.split('Unique source text').length - 1, 1);
  assert.equal((await ctx.hub.thread('source')).archived, true);
});

test('unreachable Linear keeps the run active with a waiting message', async t => {
  const ctx = await setup(t, { outageWorkspace: true }); await idea(ctx, 'one');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Offline label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'one', group: group.id }] });
  ctx.fake.outage(true);
  await propose(ctx, [proposal('one')]);
  const waiting = await drive(ctx, current => current.waiting === 'Waiting for Linear.');
  assert.equal(waiting.state, 'running');
  assert.equal(waiting.rows[0].result, null);
  ctx.fake.outage(false);
});

for (const replacement of [false, true]) {
  test(`expired receipt with ${replacement ? 'another linked issue' : 'the existing issue but no link'} recovers without another create`, async t => {
    const ctx = await setup(t); await idea(ctx, 'recover');
    const held = ctx.fake.hold('CreateIssue');
    await propose(ctx, [proposal('recover')]); await deadline(held.waitUntilHeld); await pause(ctx); held.release();
    const item = await ctx.hub.linearBoard.project(project);
    await until(async () => {
      const entry = await ctx.hub.linearBoard.store.get(item.key);
      return entry.links.recover && !ctx.hub.linearBoard.sendingCreate(entry, 'recover');
    });
    const id = (await job(ctx)).rows[0].issue_id;
    await boardRoute(ctx, 'POST', 'unlink', { ...project, thread: 'recover' });
    if (replacement) await boardRoute(ctx, 'POST', 'link', { ...project, thread: 'recover', issue: 'first' });
    ctx.advance(31 * 86400000);
    const workspace = ctx.hub.linear.items.get('workspace'), tokens = ctx.fake.grant();
    await workspace.signin.save({ ...workspace.signin.record, ...tokens, expires_at: ctx.hub.now() + tokens.expires_in * 1000 });
    await resume(ctx);
    const finished = await drive(ctx, current => current.state === 'finished');
    assert.equal(finished.rows[0].result.status, 'done');
    assert.equal(finished.rows[0].result.text, replacement ? 'Already has ABC-first.' : 'Created.');
    assert.equal(ctx.fake.data.issues.filter(value => value.id === id).length, 1);
    assert.equal(ctx.fake.requests('CreateIssue').length, 1);
    assert.equal((await ctx.hub.linearBoard.store.get(item.key)).links.recover.issue_id, replacement ? 'first' : id);
  });
}

test('a reserved board link with no queue receipt waits for board resume', async t => {
  const ctx = await setup(t); await idea(ctx, 'reserved');
  const board = ctx.hub.linearBoard, create = board.create.bind(board);
  board.create = async (input, options) => {
    board.create = create;
    const { item, entry } = await board.scoped(input);
    await require('../app/linear-board/actions').reserveIssue(board, item, input.thread,
      { rev: entry.rev, team_id: input.team_id, title: input.title, description: input.description },
      { ...options, by_user: false });
  };
  await propose(ctx, [proposal('reserved')]);
  await until(async () => {
    const current = await job(ctx), entry = await board.store.get(await key(ctx));
    return current.rows[0].attempt && entry.links.reserved;
  });
  const before = await job(ctx);
  await require('../app/linear-setup/runner').tick(ctx.hub.linearSetup);
  assert.equal((await job(ctx)).rows[0].result, null);
  assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  await require('../app/linear-board/changes').resume(board);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].issue_id, before.rows[0].issue_id);
  assert.equal(finished.rows[0].result.status, 'done');
  assert.equal(ctx.fake.data.issues.filter(value => value.id === before.rows[0].issue_id).length, 1);
});

test('a saved create attempt with no reservation queues its original id after restart', async t => {
  const ctx = await setup(t); await idea(ctx, 'reserved');
  const board = ctx.hub.linearBoard, original = board.create.bind(board);
  let hit;
  const entered = new Promise(resolve => { hit = resolve; });
  board.create = async () => { board.create = original; hit(); throw new Error('simulated interruption'); };
  await propose(ctx, [proposal('reserved')]); await deadline(entered);
  const before = await job(ctx);
  assert.ok(before.rows[0].issue_id);
  await require('./helpers/linear-setup').restart(t, ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].issue_id, before.rows[0].issue_id);
  assert.equal(finished.rows[0].result.status, 'done');
  assert.equal(ctx.fake.data.issues.filter(value => value.id === before.rows[0].issue_id).length, 1);
});

test('a refused label stops and resume retries its saved id with a fresh key', async t => {
  const ctx = await setup(t); await idea(ctx, 'one');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Refused label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'one', group: group.id }] });
  ctx.fake.fail('CreateLabel', { code: 'FORBIDDEN' });
  await propose(ctx, [proposal('one')]);
  const stopped = await drive(ctx, current => current.state === 'stopped');
  const label = stopped.labels[0];
  assert.equal(label.result.text, 'Linear refused the label. Ask a workspace admin or Alpha team owner to create Refused label, or give you permission to create labels for Alpha.');
  assert.equal(stopped.reason, `${label.result.text} Then resume.`);
  await resume(ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.labels[0].id, label.id);
  assert.equal(finished.labels[0].attempt, label.attempt + 1);
  assert.equal(ctx.fake.data.labels.filter(value => value.id === label.id).length, 1);
  assert.equal(ctx.fake.requests('CreateLabel').length, 2);
  const writes = ctx.hub.linear.items.get('workspace').writes.entries.filter(entry => entry.id === label.id);
  assert.equal(new Set(writes.map(entry => entry.key)).size, 2);
});

test('a refused label added by an admin is reused on resume', async t => {
  const ctx = await setup(t); await idea(ctx, 'one');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Admin label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'one', group: group.id }] });
  ctx.fake.fail('CreateLabel', { code: 'FORBIDDEN' });
  await propose(ctx, [proposal('one')]);
  await drive(ctx, current => current.state === 'stopped');
  ctx.fake.data.labels.push({ id: 'admin-label', name: 'Admin label', color: '#123456', isGroup: false, team: { id: 'team-a' } });
  await resume(ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(ctx.fake.requests('CreateLabel').length, 1);
  assert.equal(ctx.fake.data.labels.filter(value => value.name === 'Admin label').length, 1);
  assert.equal(finished.labels[0].result.text, 'Already there.');
  assert.deepEqual(ctx.fake.requests('CreateIssue')[0].body.variables.input.labelIds, ['admin-label']);
});

test('an uncertain issue receipt waits until Linear confirms the original issue', async t => {
  const ctx = await setup(t); await idea(ctx, 'uncertain');
  ctx.fake.dropReplyAfterApplying('CreateIssue');
  await propose(ctx, [proposal('uncertain')]);
  const handle = await ctx.hub.linear.forProject(project);
  await until(async () => {
    const saved = await job(ctx), row = saved.rows[0];
    return handle.writes.get(`board:setup:${saved.id}:0:${row.attempt}`)?.status === 'uncertain';
  });
  await require('../app/linear-setup/runner').tick(ctx.hub.linearSetup);
  const row = (await job(ctx)).rows[0];
  assert.equal(row.result, null);
  ctx.advance(10000);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].result.status, 'done');
  assert.equal(ctx.fake.data.issues.filter(value => value.id === finished.rows[0].issue_id).length, 1);
});

test('ready and stopped notices close on leaving and return once per new entry, including after restart', async t => {
  const { thread, start } = require('./helpers/linear-setup');
  const ctx = await setup(t); await thread(ctx, 'project-lead', { project_lead: true }); await idea(ctx, 'notice');
  const api = ctx.hub.linearSetup, saved = await start(ctx);
  await api.saveProposals({ ...project, id: saved.id, rows: [{ ...proposal('notice'), reason: 'Reviewed' }] });
  const cards = async () => (await ctx.hub.thread('project-lead')).cards.filter(card => card.reason === 'linear_setup');
  let notices = await cards();
  assert.equal(notices.length, 1); assert.equal(notices[0].system, true);
  assert.equal(notices[0].title, 'Your board is ready to move to Linear');
  assert.equal(notices[0].body, 'Review 1 suggestions. Nothing changes until you approve.');
  await require('../app/linear-setup/notice').tick(api);
  assert.equal((await cards()).length, 1);
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await api.approve({ ...project, id: saved.id, rev: (await job(ctx)).rev });
  let stopped = await drive(ctx, current => current.state === 'stopped');
  notices = await cards();
  assert.equal(notices.length, 2); assert.equal(notices[0].answered, true);
  assert.equal(notices[1].title, 'Moving your board to Linear stopped');
  assert.equal(notices[1].body, stopped.reason);
  await ctx.hub.dismiss('project-lead', notices[1].id);
  await require('../app/linear-setup/notice').tick(api);
  assert.equal((await cards()).length, 2);
  await until(async () => !(await ctx.hub.linearBoard.store.get(await key(ctx))).links.notice);
  ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await resume(ctx);
  stopped = await drive(ctx, current => current.state === 'stopped');
  notices = await cards(); assert.equal(notices.length, 3); assert.equal(notices[2].answered, false);
  assert.equal(notices[2].body, stopped.reason);
  await require('./helpers/linear-setup').restart(t, ctx);
  await require('../app/linear-setup/notice').tick(ctx.hub.linearSetup);
  notices = await cards(); assert.equal(notices.length, 3); assert.equal(notices[2].answered, false);
  await ctx.hub.linearSetup.start(project);
  notices = await cards(); assert.equal(notices[2].answered, true);
});

test('a missing ready notice is restored by a tick after hub restart', async t => {
  const { thread, start } = require('./helpers/linear-setup');
  const ctx = await setup(t); await idea(ctx, 'waiting');
  const saved = await start(ctx);
  await ctx.hub.linearSetup.saveProposals({ ...project, id: saved.id,
    rows: [{ item: 'waiting', action: 'leave', reason: 'Reviewed' }] });
  assert.equal((await job(ctx)).state, 'ready');
  await require('./helpers/linear-setup').restart(t, ctx);
  await thread(ctx, 'late-lead', { project_lead: true });
  await require('../app/linear-setup/notice').tick(ctx.hub.linearSetup);
  const notices = (await ctx.hub.thread('late-lead')).cards.filter(card => card.reason === 'linear_setup');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Your board is ready to move to Linear');
});

test('comparing wake failure notice closes when the wake problem clears', async t => {
  const { thread, start, edit } = require('./helpers/linear-setup');
  const ctx = await setup(t); await thread(ctx, 'project-lead', { project_lead: true });
  await idea(ctx, 'pending'); await start(ctx);
  await ctx.hub.linearSetup.tick();
  await edit(ctx, draft => { draft.wake.problem = 'stopped'; });
  const notice = require('../app/linear-setup/notice');
  await notice.changed(ctx.hub.linearSetup, await key(ctx));
  let cards = (await ctx.hub.thread('project-lead')).cards.filter(card => card.reason === 'linear_setup');
  assert.equal(cards[0].title, 'Your project lead stopped before finishing');
  assert.equal(cards[0].body, 'Open the setup to restart it and ask again.');
  await edit(ctx, draft => { draft.wake.problem = null; });
  await notice.changed(ctx.hub.linearSetup, await key(ctx));
  cards = (await ctx.hub.thread('project-lead')).cards.filter(card => card.reason === 'linear_setup');
  assert.equal(cards[0].answered, true);
});

test('S4 waits for a create queued behind another issue', async t => {
  const ctx = await setup(t); await idea(ctx, 'queued');
  const handle = await ctx.hub.linear.forProject(project), held = ctx.fake.hold('CreateIssue');
  await handle.writes.add({ key: 'test:occupy', op: 'createIssue', input: { team_id: 'team-a', title: 'Unrelated' },
    owner: { workspace_id: 'workspace', person_id: 'person' } });
  await deadline(held.waitUntilHeld);
  await propose(ctx, [proposal('queued')]);
  await until(async () => {
    const saved = await job(ctx), row = saved.rows[0];
    return handle.writes.get(`board:setup:${saved.id}:0:${row.attempt}`)?.status === 'waiting';
  });
  await require('../app/linear-setup/runner').tick(ctx.hub.linearSetup);
  assert.equal((await job(ctx)).rows[0].result, null);
  held.release();
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].result.status, 'done');
});

for (const refused of [false, true]) {
  test(`S4 reads a settled ${refused ? 'refusal' : 'success'} before board delivery`, async t => {
    const ctx = await setup(t); await idea(ctx, 'settled');
    const registration = [...ctx.hub.linear.handlers.values()].find(value => value.prefix === 'board:');
    const original = registration.handler;
    let arrived, release;
    const entered = new Promise(resolve => { arrived = resolve; });
    const held = new Promise(resolve => { release = resolve; });
    registration.handler = async result => { arrived(); await held; return original(result); };
    if (refused) ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
    await propose(ctx, [proposal('settled')]); await deadline(entered);
    const observed = await drive(ctx, current => refused ? current.state === 'stopped' : current.state === 'finished');
    assert.equal(observed.rows[0].result.status, refused ? 'refused' : 'done');
    assert.equal(ctx.hub.linearBoard.sendingCreate(await ctx.hub.linearBoard.store.get(await key(ctx)), 'settled'), true);
    if (refused) {
      await resume(ctx);
      await require('../app/linear-setup/runner').tick(ctx.hub.linearSetup);
      assert.equal((await job(ctx)).rows[0].attempt, 1);
      assert.equal(ctx.fake.requests('CreateIssue').length, 1);
    }
    release();
    if (refused) {
      await until(async () => !(await ctx.hub.linearBoard.store.get(await key(ctx))).links.settled);
      await drive(ctx, current => current.state === 'finished');
      assert.equal(ctx.fake.requests('CreateIssue').length, 2);
    }
  });
}

test('S4 waits when another board create owns the link, then reports that issue', async t => {
  const ctx = await setup(t); await idea(ctx, 'other-create');
  const board = ctx.hub.linearBoard, original = board.create.bind(board);
  let arrive;
  const stopped = new Promise(resolve => { arrive = resolve; });
  board.create = async () => { board.create = original; arrive(); throw new Error('simulated interruption'); };
  await propose(ctx, [proposal('other-create')]); await deadline(stopped);
  const held = ctx.fake.hold('CreateIssue');
  await boardRoute(ctx, 'POST', 'create', { ...project, thread: 'other-create', title: 'Manual create', description: 'Details' });
  await deadline(held.waitUntilHeld);
  await require('../app/linear-setup/runner').tick(ctx.hub.linearSetup);
  assert.equal((await job(ctx)).rows[0].result, null);
  held.release();
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.match(finished.rows[0].result.text, /^Already has EX-\d+\.$/);
  assert.equal(ctx.fake.data.issues.filter(issue => issue.title === 'Manual create').length, 1);
  assert.equal(ctx.fake.data.issues.filter(issue => issue.title === 'Title other-create').length, 0);
});

test('a link started before pause is locked and settles while paused', async t => {
  const ctx = await setup(t); await idea(ctx, 'linking');
  const board = ctx.hub.linearBoard, original = board.link.bind(board);
  let arrived, release;
  const entered = new Promise(resolve => { arrived = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  board.link = async (...args) => { arrived(); await held; return original(...args); };
  const saved = await propose(ctx, [{ item: 'linking', action: 'link', issue: 'first' }]);
  await deadline(entered); await pause(ctx);
  try {
    const row = (await job(ctx)).rows[0];
    assert.equal(require('../app/linear-setup/items').locked(row), true);
    await assert.rejects(ctx.hub.linearSetup.saveRow({ ...project, id: saved.id, item: row.item, row_rev: row.rev, action: 'leave' }),
      { status: 409, message: 'Being sent to Linear.' });
  } finally { release(); }
  const paused = await drive(ctx, current => current.rows[0].result?.status === 'done');
  assert.equal(paused.state, 'paused');
  assert.equal((await board.store.get(await key(ctx))).links.linking.issue_id, 'first');
});

test('a paused edit during a link check prevents the old link from starting', async t => {
  const { start, issue } = require('./helpers/linear-setup');
  const ctx = await setup(t); await idea(ctx, 'changing-link');
  ctx.fake.data.issues.push(issue('second', 'team-a', 'open-a', 'person', 'person'));
  const saved = await start(ctx), api = ctx.hub.linearSetup;
  await api.saveProposals({ ...project, id: saved.id, rows: [{ item: 'changing-link', action: 'link', issue: 'first', reason: 'Reviewed' }] });
  const rules = require('../app/linear-setup/items'), original = rules.checkRow;
  let arrive, release;
  const entered = new Promise(resolve => { arrive = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  rules.checkRow = async (...args) => { const result = await original(...args); arrive(); await held; return result; };
  await api.approve({ ...project, id: saved.id, rev: (await job(ctx)).rev });
  await deadline(entered); await pause(ctx);
  try {
    const row = (await job(ctx)).rows[0];
    await api.saveRow({ ...project, id: saved.id, item: row.item, row_rev: row.rev, action: 'link', issue: 'second' });
    await resume(ctx);
  } finally { rules.checkRow = original; release(); }
  await require('../app/linear-setup/runner').tick(api);
  assert.notEqual((await ctx.hub.linearBoard.store.get(await key(ctx))).links['changing-link']?.issue_id, 'first');
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].result.status, 'done');
  assert.equal((await ctx.hub.linearBoard.store.get(await key(ctx))).links['changing-link'].issue_id, 'second');
});

test('a paused label edit wins over an existing-label lookup already in flight', async t => {
  const { start } = require('./helpers/linear-setup');
  const ctx = await setup(t); await idea(ctx, 'changing-label');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Fresh lookup' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'changing-label', group: group.id }] });
  const api = ctx.hub.linearSetup, saved = await start(ctx);
  await api.saveProposals({ ...project, id: saved.id, rows: [{ ...proposal('changing-label'), reason: 'Reviewed' }] });
  ctx.fake.data.labels.push({ id: 'found-late', name: 'Fresh lookup', color: '#123456', isGroup: false, team: { id: 'team-a' } });
  const held = ctx.fake.hold('Labels');
  await api.approve({ ...project, id: saved.id, rev: (await job(ctx)).rev });
  await deadline(held.waitUntilHeld); await pause(ctx);
  try {
    const current = await job(ctx);
    await api.setLabel({ ...project, id: saved.id, rev: current.rev, category: group.id, wanted: false });
    await resume(ctx);
  } finally { held.release(); }
  await require('../app/linear-setup/runner').tick(api);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.labels[0].result, null);
  assert.equal(ctx.fake.requests('CreateLabel').length, 0);
});

test('restart after a saved link finishes without linking a second time', async t => {
  const ctx = await setup(t); await idea(ctx, 'link-restart');
  const board = ctx.hub.linearBoard, original = board.link.bind(board);
  let arrive;
  const entered = new Promise(resolve => { arrive = resolve; });
  board.link = async (...args) => { await original(...args); arrive(); throw new Error('simulated interruption'); };
  await propose(ctx, [{ item: 'link-restart', action: 'link', issue: 'first' }]); await deadline(entered);
  assert.equal((await job(ctx)).rows[0].result, null);
  assert.equal((await board.store.get(await key(ctx))).links['link-restart'].issue_id, 'first');
  await require('./helpers/linear-setup').restart(t, ctx, null, hub => {
    hub.linearBoard.link = async () => { throw new Error('link was repeated'); };
  });
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].result.text, 'Linked.');
});

test('a machine outage keeps archive pending until the machine returns', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'archive-wait');
  const archive = ctx.hub.archive.bind(ctx.hub);
  let offline = true;
  ctx.hub.archive = (...args) => offline ? Promise.reject(Object.assign(new Error('unreachable'), { status: 503 })) : archive(...args);
  await propose(ctx, [proposal('archive-wait', 'drop')]);
  const waiting = await drive(ctx, current => current.waiting === 'Waiting for hub.');
  assert.equal(waiting.state, 'running'); assert.equal(waiting.rows[0].result, null);
  offline = false;
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].result.status, 'done');
  assert.equal((await ctx.hub.thread('archive-wait')).archived, true);
});

test('restart after archive finishes without archiving twice', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'archived-before-save');
  const archive = ctx.hub.archive.bind(ctx.hub);
  let arrive;
  const entered = new Promise(resolve => { arrive = resolve; });
  ctx.hub.archive = async (...args) => { await archive(...args); arrive(); throw new Error('simulated interruption'); };
  await propose(ctx, [proposal('archived-before-save', 'drop')]); await deadline(entered);
  assert.equal((await ctx.hub.thread('archived-before-save')).archived, true);
  assert.equal((await job(ctx)).rows[0].result, null);
  await require('./helpers/linear-setup').restart(t, ctx, null, hub => {
    hub.archive = async () => { throw new Error('archive was repeated'); };
  });
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].result.text, 'Dropped.');
});

test('an expired label receipt is recovered by id without a second create', async t => {
  const ctx = await setup(t); await idea(ctx, 'label-expiry');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Old label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'label-expiry', group: group.id }] });
  const held = ctx.fake.hold('CreateLabel');
  await propose(ctx, [proposal('label-expiry')]); await deadline(held.waitUntilHeld); await pause(ctx); held.release();
  const workspace = ctx.hub.linear.items.get('workspace');
  await until(() => workspace.writes.entries.some(entry => entry.op === 'createLabel' && entry.status === 'settled'));
  const before = await job(ctx);
  assert.equal(before.labels[0].result, null);
  ctx.advance(31 * 86400000);
  const tokens = ctx.fake.grant();
  await workspace.signin.save({ ...workspace.signin.record, ...tokens, expires_at: ctx.hub.now() + tokens.expires_in * 1000 });
  const matchesId = variables => variables.filter?.id?.eq === before.labels[0].id;
  const lookups = () => ctx.fake.requests('Labels').filter(call => matchesId(call.body.variables));
  const startCalls = lookups().length;
  ctx.fake.fail('Labels', { status: 503, times: 10000, match: matchesId });
  await resume(ctx);
  await require('../app/linear-setup/runner').tick(ctx.hub.linearSetup);
  assert.equal((await job(ctx)).labels[0].result, null);
  assert.equal(ctx.fake.requests('CreateLabel').length, 1);
  const failedLookups = lookups().length;
  assert.ok(failedLookups > startCalls);
  ctx.fake.fail('Labels', { times: 0 });
  ctx.advance(60000);
  await require('../app/linear-setup/runner').tick(ctx.hub.linearSetup);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(lookups().length, failedLookups + 1);
  assert.equal(finished.labels[0].id, before.labels[0].id);
  assert.equal(finished.labels[0].result.status, 'done');
  assert.equal(ctx.fake.requests('CreateLabel').length, 1);
  assert.deepEqual(ctx.fake.requests('CreateIssue')[0].body.variables.input.labelIds, [before.labels[0].id]);
});

test('an unexpected runner failure reaches the awaiting tick', async t => {
  const { start } = require('./helpers/linear-setup');
  const ctx = await setup(t); await idea(ctx, 'internal-error'); await start(ctx);
  const api = ctx.hub.linearSetup, refresh = api.refresh;
  api.refresh = async () => { throw new Error('simulated internal failure'); };
  try {
    await assert.rejects(require('../app/linear-setup/runner').tick(api), { message: 'simulated internal failure' });
  } finally { api.refresh = refresh; }
});

test('saved create attempt settles when its item is archived during a Linear outage', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { outageWorkspace: true, machine }); await idea(ctx, 'stale-create');
  const board = ctx.hub.linearBoard, original = board.create.bind(board);
  let arrive; const entered = new Promise(resolve => { arrive = resolve; });
  board.create = async () => { board.create = original; ctx.fake.outage(true); arrive(); throw Object.assign(new Error('offline'), { kind: 'offline' }); };
  await propose(ctx, [proposal('stale-create')]); await deadline(entered);
  const before = await job(ctx); assert.equal(before.rows[0].attempt, 1);
  await ctx.hub.archive('stale-create', 'user'); ctx.fake.outage(false);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.deepEqual([finished.rows[0].result.status, finished.rows[0].result.text], ['skipped', 'This item is no longer on the board.']);
  assert.equal(ctx.fake.data.issues.filter(issue => issue.id === before.rows[0].issue_id).length, 0);
});

test('saved link step settles when its issue closes during a Linear outage', async t => {
  const ctx = await setup(t, { outageWorkspace: true }); await idea(ctx, 'stale-link');
  const board = ctx.hub.linearBoard, original = board.link.bind(board);
  let arrive; const entered = new Promise(resolve => { arrive = resolve; });
  board.link = async () => { board.link = original; ctx.fake.outage(true); arrive(); throw Object.assign(new Error('offline'), { kind: 'offline' }); };
  await propose(ctx, [{ item: 'stale-link', action: 'link', issue: 'first' }]); await deadline(entered);
  assert.equal((await job(ctx)).rows[0].step, 'starting');
  ctx.fake.data.issues.find(issue => issue.id === 'first').state = { id: 'done-a' }; ctx.fake.outage(false);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.deepEqual([finished.rows[0].result.status, finished.rows[0].result.text], ['skipped', 'ABC-first is no longer open in Alpha.']);
});

for (const appended of [false, true]) {
  test(`restart ${appended ? 'after' : 'before'} merge append when target opens`, async t => {
    const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
    const ctx = await setup(t, { machine }); await idea(ctx, 'source', { context: 'Distinct merge text' }); await idea(ctx, 'target');
    const append = require('../app/stub-append'), original = append.append;
    let arrive; const entered = new Promise(resolve => { arrive = resolve; });
    append.append = async (...args) => { append.append = original; if (appended) await original(...args); arrive(); throw new Error('interrupted'); };
    t.after(() => { append.append = original; });
    await propose(ctx, [proposal('target', 'leave'), { item: 'source', action: 'merge', into: 'target' }]); await deadline(entered);
    assert.equal((await job(ctx)).rows.find(row => row.item === 'source').step, 'starting');
    const target = await ctx.hub.thread('target'); target.sessions.push({ name: 'opened', role: 'lead', live: false }); await ctx.hub.save(target);
    await require('./helpers/linear-setup').restart(t, ctx);
    const finished = await drive(ctx, current => current.state === 'finished');
    const result = finished.rows.find(row => row.item === 'source').result;
    assert.equal(result.status, appended ? 'done' : 'skipped');
    assert.equal(result.text, appended ? 'Merged.' : "target can no longer take this idea's text.");
    assert.equal((await ctx.hub.thread('source')).archived, appended);
    assert.equal((await ctx.hub.thread('target')).context.split('Distinct merge text').length - 1, appended ? 1 : 0);
  });
}

for (const initiallyWanted of [false, true]) {
  test(`label ${initiallyWanted ? 'refused then turned off' : 'off at approval then turned on'} follows the resumed choice`, async t => {
    const { start } = require('./helpers/linear-setup');
    const ctx = await setup(t); await idea(ctx, 'label-choice');
    const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Choice label' });
    await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'label-choice', group: group.id }] });
    const api = ctx.hub.linearSetup, saved = await start(ctx);
    await api.saveProposals({ ...project, id: saved.id, rows: [{ ...proposal('label-choice'), reason: 'Reviewed' }] });
    if (!initiallyWanted) {
      await api.setLabel({ ...project, id: saved.id, rev: (await job(ctx)).rev, category: group.id, wanted: false });
      ctx.fake.fail('CreateIssue', { code: 'FORBIDDEN' });
    } else ctx.fake.fail('CreateLabel', { code: 'FORBIDDEN' });
    await api.approve({ ...project, id: saved.id, rev: (await job(ctx)).rev });
    const stopped = await drive(ctx, current => current.state === 'stopped');
    assert.equal(stopped.labels[0].result?.status ?? null, initiallyWanted ? 'refused' : null);
    if (!initiallyWanted) await until(async () => !(await ctx.hub.linearBoard.store.get(await key(ctx))).links['label-choice']);
    await api.setLabel({ ...project, id: saved.id, rev: (await job(ctx)).rev, category: group.id, wanted: !initiallyWanted });
    await resume(ctx);
    const finished = await drive(ctx, current => current.state === 'finished');
    assert.equal(finished.rows[0].result.status, 'done');
    assert.equal(finished.labels[0].result?.status, initiallyWanted ? 'refused' : 'done');
    assert.equal(ctx.fake.data.labels.filter(label => label.name === 'Choice label').length, initiallyWanted ? 0 : 1);
    assert.equal(ctx.fake.requests('CreateLabel').length, 1);
  });
}

test('9: merge source archived by user before append is skipped without copying text', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine });
  await idea(ctx, 'source', { context: 'Must not be copied' });
  await idea(ctx, 'target', { context: 'Target stays clean' });
  const append = require('../app/stub-append'), original = append.append;
  let arrive; const entered = new Promise(resolve => { arrive = resolve; });
  append.append = async () => { append.append = original; arrive(); throw new Error('interrupted before append'); };
  t.after(() => { append.append = original; });
  await propose(ctx, [proposal('target', 'leave'), { item: 'source', action: 'merge', into: 'target' }]);
  await deadline(entered);
  assert.equal((await job(ctx)).rows.find(row => row.item === 'source').step, 'starting');
  await ctx.hub.archive('source', 'user');
  await require('./helpers/linear-setup').restart(t, ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  const result = finished.rows.find(row => row.item === 'source').result;
  assert.deepEqual([result.status, result.text], ['skipped', 'This item is no longer on the board.']);
  assert.equal((await ctx.hub.thread('target')).context, 'Target stays clean');
  assert.deepEqual((await ctx.hub.thread('target')).merged_from || [], []);
});

for (const [label, change] of [
  ['published', { _proposal: { parent: 'missing', proposal: 'pending' } }],
  ['frozen', { handed_off: true }],
]) {
  test(`attempt 2 #8: merge whose append landed settles Merged after target becomes ${label}`, async t => {
    const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
    const ctx = await setup(t, { machine });
    await idea(ctx, 'source', { context: 'Distinct landed text' });
    await idea(ctx, 'target', { context: 'Target base' });
    const append = require('../app/stub-append'), original = append.append;
    let arrive; const entered = new Promise(resolve => { arrive = resolve; });
    append.append = async (...args) => { append.append = original; await original(...args); arrive(); throw new Error('interrupted after append'); };
    t.after(() => { append.append = original; });
    await propose(ctx, [proposal('target', 'leave'), { item: 'source', action: 'merge', into: 'target' }]);
    await deadline(entered);
    assert.equal((await job(ctx)).rows.find(row => row.item === 'source').step, 'starting');
    const target = await ctx.hub.thread('target');
    await ctx.hub.save({ ...target, ...change });
    await require('./helpers/linear-setup').restart(t, ctx);
    const finished = await drive(ctx, current => current.state === 'finished');
    const result = finished.rows.find(row => row.item === 'source').result;
    assert.deepEqual([result.status, result.text], ['done', 'Merged.']);
    assert.equal((await ctx.hub.thread('source')).archived, true);
    assert.equal((await ctx.hub.thread('target')).context.split('Distinct landed text').length - 1, 1);
  });
}

async function moveWorkspace(ctx, from, to) {
  const { Readable } = require('node:stream');
  const input = { project: { machine: 'hub', path: '/project' }, from, workspace_id: to, waiting: 100 };
  const request = Readable.from([Buffer.from(JSON.stringify(input))]);
  request.method = 'PUT'; request.headers = { origin: 'http://127.0.0.1:4567' };
  let status;
  await require('../app/linear/routes').handle(ctx.hub, request, {}, new URL('http://127.0.0.1:4567'), ['settings', 'linear', 'project'], (_, code) => { status = code; });
  assert.equal(status, 200);
}

test('leaving and immediately rejoining a workspace holds the started create until resume', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); await idea(ctx, 'two');
  const held = ctx.fake.hold('CreateIssue');
  await propose(ctx, [proposal('one'), proposal('two')]); await deadline(held.waitUntilHeld);
  const first = (await job(ctx)).rows.find(row => row.issue_id);
  await deadline(moveWorkspace(ctx, 'workspace', null), 'leave workspace');
  await moveWorkspace(ctx, null, 'workspace');
  held.release();
  await until(() => ctx.fake.data.issues.some(issue => issue.id === first.issue_id));
  await ctx.hub.linearSetup.tick(); await ctx.hub.linearSetup.tick();
  const paused = await job(ctx), row = paused.rows.find(value => value.item === first.item);
  assert.equal(paused.state, 'paused'); assert.ok(paused.reason);
  assert.equal(require('../app/linear-setup/items').locked(row), true); assert.equal(row.result, null);
  assert.equal(ctx.fake.requests('CreateIssue').length, 1);
  await resume(ctx);
  const stopped = await drive(ctx, value => value.state === 'stopped');
  assert.match(stopped.reason, /workspace changed before this finished/i);
  await resume(ctx);
  const finished = await drive(ctx, value => value.state === 'finished');
  assert.equal(finished.rows.filter(value => value.result?.status === 'done').length, 2);
  for (const value of finished.rows) assert.equal(ctx.fake.data.issues.filter(issue => issue.id === value.issue_id).length, 1);
  assert.equal(ctx.fake.requests('CreateIssue').filter(req => req.body.variables.input.id === first.issue_id).length, 1);
});

test('off and leaving workspace answer while a create is held', async t => {
  const ctx = await setup(t); await idea(ctx, 'one'); await idea(ctx, 'two');
  const held = ctx.fake.hold('CreateIssue');
  await propose(ctx, [proposal('one'), proposal('two')]); await deadline(held.waitUntilHeld);
  let settings = await boardRoute(ctx, 'GET', 'settings');
  const follow = { kind: 'team', id: 'team-a' };
  settings = await deadline(boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow }), 'switch off');
  assert.equal((await job(ctx)).state, 'paused'); assert.ok((await job(ctx)).reason);
  await deadline(moveWorkspace(ctx, 'workspace', null), 'leave workspace');
  await moveWorkspace(ctx, null, 'workspace');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow });
  held.release();
  await ctx.hub.linearSetup.tick(); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).state, 'paused');
  await resume(ctx);
  await drive(ctx, value => value.state === 'stopped');
  await resume(ctx);
  const finished = await drive(ctx, value => value.state === 'finished');
  for (const row of finished.rows) assert.equal(ctx.fake.data.issues.filter(issue => issue.id === row.issue_id).length, 1);
});

test('saving lane changes while on does not pause a running setup', async t => {
  const ctx = await setup(t); await idea(ctx, 'one');
  const held = ctx.fake.hold('CreateIssue');
  await propose(ctx, [proposal('one')]); await deadline(held.waitUntilHeld);
  const settings = await boardRoute(ctx, 'GET', 'settings');
  const lanes = { 'team-a': { ...settings.teams[0].lanes, backlog: 'back' } };
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow: { kind: 'team', id: 'team-a' }, lanes });
  assert.equal((await job(ctx)).state, 'running');
  held.release(); await drive(ctx, value => value.state === 'finished');
});

test('a comparing setup keeps its state across off and on', async t => {
  const ctx = await setup(t); await idea(ctx, 'one');
  await ctx.hub.linearSetup.start(project);
  let settings = await boardRoute(ctx, 'GET', 'settings');
  const follow = { kind: 'team', id: 'team-a' };
  settings = await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: false, follow });
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: settings.rev, on: true, follow });
  assert.equal((await job(ctx)).state, 'comparing');
});


test('signing out records the hold before the request answers', async t => {
  const ctx = await setup(t); await idea(ctx, 'one');
  const held = ctx.fake.hold('CreateIssue');
  await propose(ctx, [proposal('one')]); await deadline(held.waitUntilHeld);
  const signingOut = ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 100, projects: [await key(ctx)] });
  held.release();
  await deadline(signingOut, 'sign out');
  const paused = await job(ctx);
  assert.equal(paused.state, 'paused'); assert.ok(paused.reason);
});

test('refused label lookup stops setup and resume creates label and issue once', async t => {
  const ctx = await setup(t); await idea(ctx, 'lookup-label');
  const { group } = await boards.createGroup(ctx.hub, { ...project, name: 'Lookup label' });
  await boards.moveItems(ctx.hub, { ...project, moves: [{ thread: 'lookup-label', group: group.id }] });
  ctx.fake.fail('Labels', { code: 'FORBIDDEN', times: 100 });
  await propose(ctx, [proposal('lookup-label')]);
  const stopped = await drive(ctx, current => current.state === 'stopped');
  const text = 'Linear refused the label. Ask a workspace admin or Alpha team owner to create Lookup label, or give you permission to create labels for Alpha.';
  assert.equal(stopped.labels[0].result.status, 'refused'); assert.equal(stopped.labels[0].result.kind, 'not-allowed'); assert.equal(stopped.reason, `${text} Then resume.`); assert.equal(ctx.fake.requests('CreateLabel').length, 0); assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  ctx.fake.fail('Labels', { times: 0 }); await resume(ctx);
  const finished = await drive(ctx, current => current.state === 'finished'); assert.equal(ctx.fake.data.labels.filter(row => row.name === 'Lookup label').length, 1); assert.equal(ctx.fake.requests('CreateIssue').length, 1); assert.deepEqual(ctx.fake.requests('CreateIssue')[0].body.variables.input.labelIds, [finished.labels[0].id]);
});

test('refused reserved issue lookup stops and resume retains its id', async t => {
  const ctx = await setup(t); await idea(ctx, 'lookup-issue');
  ctx.fake.fail('Issues', { code: 'FORBIDDEN', times: 100, match: vars => /^[0-9a-f]{8}-/.test(vars.filter?.id?.in?.[0] || '') });
  await propose(ctx, [proposal('lookup-issue')]);
  const stopped = await drive(ctx, current => current.state === 'stopped');
  const row = stopped.rows[0]; assert.ok(row.issue_id); assert.equal(row.result.kind, 'not-allowed'); assert.equal(stopped.reason, "Linear refused Title lookup-issue. Ask a workspace admin to give you permission to create issues. If Workspace is on Linear's free plan, it may also have reached its limit of 250 active issues. Then resume."); assert.equal(ctx.fake.requests('CreateIssue').length, 0);
  ctx.fake.fail('Issues', { times: 0 }); await resume(ctx);
  const finished = await drive(ctx, current => current.state === 'finished');
  assert.equal(finished.rows[0].issue_id, row.issue_id); assert.equal(finished.rows[0].attempt, row.attempt + 1); assert.equal(ctx.fake.requests('CreateIssue').length, 1); assert.equal(ctx.fake.data.issues.filter(issue => issue.id === row.issue_id).length, 1);
});

test('refused link lookup names the issue and resume links it', async t => {
  const ctx = await setup(t); await idea(ctx, 'lookup-link');
  const saved = await require('./helpers/linear-setup').start(ctx);
  await ctx.hub.linearSetup.saveProposals({ ...project, id: saved.id, rows: [{ item: 'lookup-link', action: 'link', issue: 'first', reason: 'Reviewed' }] });
  const current = await job(ctx);
  ctx.fake.fail('Issues', { code: 'FORBIDDEN', times: 100, match: vars => vars.filter?.id?.in?.includes('first') });
  await ctx.hub.linearSetup.approve({ ...project, id: saved.id, rev: current.rev });
  const stopped = await drive(ctx, value => value.state === 'stopped'); assert.equal(stopped.rows[0].result.kind, 'not-allowed'); assert.equal(stopped.reason, 'Linear would not open ABC-first. Ask a workspace admin to give you access to it. Then resume.');
  ctx.fake.fail('Issues', { times: 0 }); await resume(ctx);
  const finished = await drive(ctx, value => value.state === 'finished');
  assert.equal(finished.rows[0].result.status, 'done'); assert.equal((await ctx.hub.linearBoard.store.get(await key(ctx))).links['lookup-link'].issue_id, 'first');
});
