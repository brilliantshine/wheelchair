'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { runDir } = require('../../test-support/run-dir');
const { startFakeLinear } = require('./helpers/linear');
const { seedWorkspace, startService } = require('./helpers/linear-service');

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-changes-'));
  let time = Date.now(); const now = () => time;
  const state = new State(dir, now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine });
  state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now, bumpSettingsRevision() {} };
  const fake = await startFakeLinear({ now });
  const workspace = fake.workspace({ id: 'first', name: 'first', clientId: 'client-first', person: { id: 'person', name: 'Person' } });
  await seedWorkspace(hub, workspace, { loopback: 'http://127.0.0.1:4567' });
  const second = fake.workspace({ id: 'second', name: 'second', clientId: 'client-second', person: { id: 'other', name: 'Other' } });
  await seedWorkspace(hub, second, { loopback: 'http://127.0.0.1:4567' });
  const service = await startService(hub, fake, { loopback: 'http://127.0.0.1:4567' });
  t.after(async () => { await service.close(); await fake.close(); });
  return { dir, fake, hub, workspace, second, service, advance(ms) { time += ms; } };
}
async function until(check) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('condition did not become true');
}
test('watch validates its arguments and joins when a project gains a workspace', async t => {
  const { service } = await setup(t), target = { machine: 'hub', project: '/first', name: 'board' };
  await assert.rejects(service.watch({ ...target, name: '' }, () => {}), { kind: 'invalid' });
  await assert.rejects(service.watch(target, null), { kind: 'invalid' });
  await assert.rejects(service.watch({ ...target, project: 'invalid' }, () => {}), { status: 400 });
  const events = []; await service.watch(target, event => events.push(event));
  service.tick(); await until(() => !service.items.get('first').ticking && !service.items.get('first').changes.ticking);
  assert.equal(service.items.get('first').changes.data.watchers.length, 0);
  await service.projects.move({ machine: 'hub', path: '/first' }, { from: null, to: 'first', waiting: 0 });
  await service.items.get('first').changes.tick(); await until(() => service.items.get('first').changes.data.watchers.length === 1);
  await until(() => events.length === 1); assert.equal(events[0].type, 'reset');
});

test('without a watcher no change queries or state file are created', async t => {
  const { service, fake, dir } = await setup(t);
  await service.items.get('first').changes.tick();
  assert.equal(fake.requests('ChangedIssues').length, 0);
  assert.equal(fake.requests('ChangedComments').length, 0);
  await assert.rejects(fs.stat(path.join(dir, 'linear/workspaces/first/changes.json')), { code: 'ENOENT' });
});

test('checks are spaced at least one minute apart', async t => {
  const { service, fake, advance } = await setup(t);
  await service.projects.move({ machine: 'hub', path: '/first' }, { from: null, to: 'first', waiting: 0 });
  await service.watch({ machine: 'hub', project: '/first', name: 'board' }, () => {});
  const changes = service.items.get('first').changes;
  await until(() => !service.items.get('first').ticking && !changes.ticking);
  await changes.tick(); await changes.ticking;
  assert.equal(fake.requests('ChangedIssues').length, 1);
  advance(59999); await changes.tick(); await changes.ticking;
  assert.equal(fake.requests('ChangedIssues').length, 1);
  advance(1); await changes.tick(); await changes.ticking;
  assert.equal(fake.requests('ChangedIssues').length, 2);
});

test('an issue and comment arrive once after reset with the read records', async t => {
  const { service, advance } = await setup(t);
  await service.projects.move({ machine: 'hub', path: '/first' }, { from: null, to: 'first', waiting: 0 });
  const events = [], target = { machine: 'hub', project: '/first', name: 'board' };
  await service.watch(target, event => events.push(event));
  const changes = service.items.get('first').changes, reads = service.items.get('first').reads;
  await until(() => !service.items.get('first').ticking && !changes.ticking);
  await changes.tick(); await changes.ticking; await until(() => events.length === 1);
  assert.equal(events[0].type, 'reset'); assert.equal(events[0].workspace_id, 'first');
  assert.equal(events[0].machine, 'hub'); assert.equal(events[0].project, '/first');
  assert.equal(events[0].name, 'board'); assert.equal(events[0].current(), true);
  advance(1000);
  await reads.createIssue({ id: 'issue-one', team_id: 'team', title: 'One' });
  await reads.createComment({ id: 'comment-one', issue_id: 'issue-one', body: 'Hello' });
  advance(59000); await changes.tick(); await changes.ticking;
  await until(() => events.length === 3);
  const issue = events.find(e => e.kind === 'issue'), comment = events.find(e => e.kind === 'comment');
  assert.deepEqual(issue.record, await reads.issue('issue-one'));
  assert.deepEqual(comment.record, await reads.comment('comment-one'));
  assert.equal(issue.type, 'change'); assert.equal(comment.type, 'change');
  advance(60000); await changes.tick(); await changes.ticking;
  assert.equal(events.length, 3);
});

async function watching(ctx, handler) {
  const { service } = ctx;
  await service.projects.move({ machine: 'hub', path: '/first' }, { from: null, to: 'first', waiting: 0 });
  await service.watch({ machine: 'hub', project: '/first', name: 'board' }, handler);
  const w = service.items.get('first'), changes = w.changes;
  await until(() => !w.ticking && !changes.ticking);
  await changes.tick(); await changes.ticking;
  return changes;
}
test('the first position is saved before reset and edits during reset are observed', async t => {
  const ctx = await setup(t), events = [], file = path.join(ctx.dir, 'linear/workspaces/first/changes.json');
  const reads = ctx.service.items.get('first').reads;
  const changes = await watching(ctx, async event => {
    events.push(event);
    if (event.type === 'reset') {
      assert.notEqual(JSON.parse(await fs.readFile(file, 'utf8')).positions, null);
      await reads.createIssue({ id: 'during-reset', team_id: 'team', title: 'During reset' });
    }
  });
  await until(() => !changes.running.size && events.length === 1);
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  await until(() => events.some(e => e.record?.id === 'during-reset'));
});

test('equal times and late arrivals in the overlap are delivered once', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  const changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1);
  ctx.advance(10000);
  await reads.createIssue({ id: 'same-a', team_id: 'team', title: 'A' });
  await reads.createIssue({ id: 'same-b', team_id: 'team', title: 'B' });
  ctx.advance(50000); await changes.tick(); await changes.ticking;
  await until(() => events.filter(e => e.kind === 'issue').length === 2);
  await reads.createIssue({ id: 'late', team_id: 'team', title: 'Late' });
  const late = ctx.workspace.data.issues.find(row => row.id === 'late');
  late.updatedAt = new Date(Date.parse(ctx.workspace.data.issues[0].updatedAt) - 1000).toISOString();
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  await until(() => events.filter(e => e.kind === 'issue').length === 3);
  assert.deepEqual(events.filter(e => e.kind === 'issue').map(e => e.record.id).sort(), ['late', 'same-a', 'same-b']);
});

test('archived and trashed issues and agent posts arrive while comments without issues do not', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  const changes = await watching(ctx, event => events.push(event)); await until(() => events.length === 1);
  ctx.advance(1000);
  await reads.createIssue({ id: 'archive', team_id: 'team', title: 'Archived', description: 'Written by an agent in Wheelchair.' });
  const issue = ctx.workspace.data.issues.find(row => row.id === 'archive'); issue.archivedAt = issue.updatedAt; issue.trashed = true;
  ctx.workspace.data.comments.push({ id: 'orphan', issueId: null, body: 'orphan', updatedAt: issue.updatedAt, createdAt: issue.createdAt });
  ctx.advance(59000); await changes.tick(); await changes.ticking;
  await until(() => events.length === 2);
  assert.equal(events[1].record.archived_at, issue.archivedAt); assert.equal(events[1].record.trashed, true);
  assert.equal(events[1].record.agent_written, true); assert.equal(events.some(e => e.record?.id === 'orphan'), false);
});

test('the first issue and comment in an empty workspace arrive', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  const changes = await watching(ctx, event => events.push(event)); await until(() => events.length === 1);
  assert.deepEqual(changes.data.positions, { issue: null, comment: null });
  await reads.createIssue({ id: 'first-issue', team_id: 'team', title: 'First' });
  await reads.createComment({ id: 'first-comment', issue_id: 'first-issue', body: 'First' });
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  await until(() => events.length === 3);
  assert.deepEqual(events.slice(1).map(e => e.kind).sort(), ['comment', 'issue']);
});

test('newer edits replace an undelivered version of the same item', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { events.push(event); if (event.type === 'reset') return held; });
  await until(() => events.length === 1);
  ctx.advance(1000); await reads.createIssue({ id: 'edited', team_id: 'team', title: 'Old' });
  ctx.advance(59000); await changes.tick(); await changes.ticking;
  await reads.updateIssue('edited', { title: 'New' });
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  release(); await until(() => events.length === 2);
  assert.equal(events[1].record.title, 'New');
  await until(() => !changes.running.size); assert.equal(events.length, 2);
});

test('all watchers receive changes and handled changes leave the shared file', async t => {
  const ctx = await setup(t), events = [[], [], []], service = ctx.service;
  await service.projects.move({ machine: 'hub', path: '/second' }, { from: null, to: 'first', waiting: 0 });
  await service.watch({ machine: 'hub', project: '/first', name: 'second' }, e => events[1].push(e));
  await service.watch({ machine: 'hub', project: '/second', name: 'third' }, e => events[2].push(e));
  const changes = await watching(ctx, e => events[0].push(e));
  await until(() => events.every(list => list.length === 1));
  ctx.advance(1000); await service.items.get('first').reads.createIssue({ id: 'everyone', team_id: 'team', title: 'Everyone' });
  ctx.advance(59000); await changes.tick(); await changes.ticking;
  await until(() => events.every(list => list.length === 2));
  assert(events.every(list => list[1].record.id === 'everyone'));
  const file = path.join(ctx.dir, 'linear/workspaces/first/changes.json');
  await until(async () => Object.keys(JSON.parse(await fs.readFile(file, 'utf8')).changes).length === 0);
});

async function restart(t, ctx) {
  await ctx.service.close();
  const service = await startService(ctx.hub, ctx.fake, { loopback: 'http://127.0.0.1:4567' });
  t.after(() => service.close()); return service;
}
test('restart after a comment read failure preserves the issue position', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  const changes = await watching(ctx, event => events.push(event)); await until(() => events.length === 1);
  ctx.advance(1000); await reads.createIssue({ id: 'restart-issue', team_id: 'team', title: 'Issue' });
  await reads.createComment({ id: 'restart-comment', issue_id: 'restart-issue', body: 'Comment' });
  ctx.workspace.fail('ChangedComments', { status: 503 });
  ctx.advance(59000); await changes.tick(); await changes.ticking;
  await until(() => events.length === 2 && !changes.running.size);
  await until(() => !changes.handled.size && !changes.flushQueued);
  const service = await restart(t, ctx), resumed = [];
  await service.watch({ machine: 'hub', project: '/first', name: 'board' }, event => resumed.push(event));
  const next = service.items.get('first').changes;
  await until(() => !service.items.get('first').ticking && !next.ticking);
  ctx.advance(60000); await next.tick(); await next.ticking;
  await until(() => resumed.some(e => e.kind === 'comment'));
  assert.equal(resumed.some(e => e.kind === 'issue' || e.type === 'reset'), false);
});

test('restart resumes waiting changes and collects before registration', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { events.push(event); if (event.type === 'change') return held; });
  await until(() => events.length === 1);
  ctx.advance(1000); await reads.createIssue({ id: 'waiting', team_id: 'team', title: 'Waiting' });
  ctx.advance(59000); await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  const service = await restart(t, ctx), next = service.items.get('first').changes;
  await service.items.get('first').reads.createComment({ id: 'while-away', issue_id: 'waiting', body: 'Away' });
  await until(() => !service.items.get('first').ticking && !next.ticking);
  ctx.advance(60000); await next.tick(); await next.ticking;
  assert(Object.values(next.data.changes).some(change => change.record.id === 'while-away'));
  const resumed = []; await service.watch({ machine: 'hub', project: '/first', name: 'board' }, event => resumed.push(event));
  await next.tick(); await next.ticking;
  await until(() => resumed.length === 2);
  assert.deepEqual(resumed.map(e => e.record.id).sort(), ['waiting', 'while-away']);
  assert(resumed.every(e => e.type === 'change'));
});

test('restart repeats the same key when the handler finished but its save failed', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { events.push(event); if (event.type === 'change') return held; });
  await until(() => events.length === 1); ctx.advance(1000);
  await reads.createIssue({ id: 'save-failed', team_id: 'team', title: 'Failed save' });
  ctx.advance(59000); await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  const queued = ctx.hub.state.queued.bind(ctx.hub.state);
  ctx.hub.state.queued = (file, work) => file.endsWith('/changes.json') ? Promise.reject(new Error('test save failure')) : queued(file, work);
  release(); await until(() => !changes.running.size && changes.handled.size > 0 && !changes.flushQueued);
  await ctx.service.close(); ctx.hub.state.queued = queued;
  const service = await startService(ctx.hub, ctx.fake, { loopback: 'http://127.0.0.1:4567' }); t.after(() => service.close());
  const resumed = []; await service.watch({ machine: 'hub', project: '/first', name: 'board' }, event => resumed.push(event));
  const next = service.items.get('first').changes;
  await until(() => !service.items.get('first').ticking && !next.ticking); await next.tick(); await next.ticking;
  await until(() => resumed.length === 1); assert.equal(resumed[0].key, events[1].key);
});

test('an offline, limited, or broken workspace does not stop another workspace', async t => {
  for (const failure of ['offline', 'limited', 'broken']) await t.test(failure, async t => {
    const ctx = await setup(t), firstEvents = [], secondEvents = [];
    const first = await watching(ctx, event => firstEvents.push(event)); await until(() => firstEvents.length === 1);
    await ctx.service.projects.move({ machine: 'hub', path: '/second' }, { from: null, to: 'second', waiting: 0 });
    await ctx.service.watch({ machine: 'hub', project: '/second', name: 'board' }, event => secondEvents.push(event));
    let service = ctx.service, other = service.items.get('second').changes;
    await until(() => !service.items.get('second').ticking && !other.ticking);
    await other.tick(); await other.ticking; await until(() => secondEvents.length === 1);
    if (failure === 'broken') {
      const hold = ctx.workspace.hold('CreateIssue'); t.after(() => hold.release());
      await service.items.get('first').writes.add(JSON.stringify(['hub', '/first']), { key: 'waiting-post', op: 'createIssue', input: { team_id: 'team', title: 'Pending' } });
      await until(() => ctx.workspace.requests('CreateIssue').length === 1);
      assert.equal(service.items.get('first').writes.waiting(), 1);
      const signinFile = path.join(ctx.dir, 'linear/workspaces/first/signin.json');
      const signinBefore = await fs.readFile(signinFile, 'utf8');
      await service.close();
      const file = path.join(ctx.dir, 'linear/workspaces/first/changes.json'); await fs.writeFile(file, '{broken');
      service = await startService(ctx.hub, ctx.fake, { loopback: 'http://127.0.0.1:4567' }); t.after(() => service.close());
      const recovered = []; await service.watch({ machine: 'hub', project: '/first', name: 'board' }, event => recovered.push(event));
      await service.watch({ machine: 'hub', project: '/second', name: 'board' }, event => secondEvents.push(event));
      const resumed = service.items.get('first');
      assert.equal(resumed.status().state, 'connected'); assert.equal(resumed.writes.waiting(), 1);
      assert.equal(await fs.readFile(signinFile, 'utf8'), signinBefore);
      await until(() => !resumed.ticking && !resumed.changes.ticking);
      await resumed.changes.tick(); await resumed.changes.ticking;
      await until(() => recovered.some(e => e.type === 'reset'));
      other = service.items.get('second').changes;
    } else {
      if (failure === 'offline') ctx.workspace.outage(true);
      else ctx.workspace.limit({ retryAfter: 60 });
      ctx.advance(60000); await first.tick(); await first.ticking;
    }
    const reads = service.items.get('second').reads;
    await reads.createIssue({ id: `other-${failure}`, team_id: 'team', title: 'Unaffected' });
    ctx.advance(60000); await until(() => !service.items.get('second').ticking && !other.ticking);
    await other.tick(); await other.ticking;
    await until(() => secondEvents.some(e => e.record?.id === `other-${failure}`));
  });
});

async function waitingBeforeMove(t, ctx) {
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const events = [], first = await watching(ctx, event => { events.push(event); if (event.type === 'reset' && event.workspace_id === 'first') return held; });
  await until(() => events.length === 1);
  ctx.advance(1000); await ctx.service.items.get('first').reads.createIssue({ id: 'old-waiting', team_id: 'team', title: 'Old' });
  ctx.advance(59000); await first.tick(); await first.ticking;
  assert.equal(first.data.watchers[0].waiting.length, 1);
  return { events, first, release };
}
test('moving workspaces drops waiting changes and resets in the new workspace', async t => {
  const ctx = await setup(t), { events, first, release } = await waitingBeforeMove(t, ctx);
  await ctx.service.projects.move({ machine: 'hub', path: '/first' }, { from: 'first', to: 'second', waiting: 0 });
  assert.equal(events[0].current(), false); assert.equal(first.data.watchers.length, 0); release();
  const next = ctx.service.items.get('second').changes;
  await until(() => !ctx.service.items.get('second').ticking && !next.ticking);
  await next.tick(); await next.ticking; await until(() => events.length === 2);
  assert.equal(events[1].type, 'reset'); assert.equal(events[1].workspace_id, 'second');
  assert.equal(events.some(e => e.record?.id === 'old-waiting'), false);
});

test('moving away and back creates a fresh reset without old waiting changes', async t => {
  const ctx = await setup(t), { events, first, release } = await waitingBeforeMove(t, ctx);
  await ctx.service.projects.move({ machine: 'hub', path: '/first' }, { from: 'first', to: 'second', waiting: 0 });
  await ctx.service.projects.move({ machine: 'hub', path: '/first' }, { from: 'second', to: 'first', waiting: 0 });
  assert.equal(events[0].current(), false); release();
  await until(() => !first.ticking); await first.tick(); await first.ticking;
  await until(() => events.length === 2); assert.equal(events[1].type, 'reset');
  assert.notEqual(events[0].key, events[1].key);
  assert.equal(events.some(e => e.record?.id === 'old-waiting'), false);
});

test('disconnecting a project or forgetting it stops checks and discards waiting changes', async t => {
  for (const action of ['move', 'forget']) await t.test(action, async t => {
    const ctx = await setup(t), { events, first, release } = await waitingBeforeMove(t, ctx);
    if (action === 'move') await ctx.service.projects.move({ machine: 'hub', path: '/first' }, { from: 'first', to: null, waiting: 0 });
    else await ctx.service.projects.forget({ machine: 'hub', path: '/first' });
    assert.equal(events[0].current(), false); assert.equal(first.data.watchers.length, 0); release();
    const count = ctx.workspace.requests('ChangedIssues').length;
    ctx.advance(60000); await first.tick(); await first.ticking;
    assert.equal(ctx.workspace.requests('ChangedIssues').length, count);
    assert.equal(first.data.watchers.length, 0); assert.equal(events.length, 1);
  });
});

test('a malformed saved change is treated as absent and restarts with reset', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { events.push(event); if (event.type === 'change') return held; });
  await until(() => events.length === 1); ctx.advance(1000);
  await reads.createIssue({ id: 'malformed', team_id: 'team', title: 'Before' });
  ctx.advance(59000); await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  await ctx.service.close();
  const file = path.join(ctx.dir, 'linear/workspaces/first/changes.json'), data = JSON.parse(await fs.readFile(file, 'utf8'));
  delete Object.values(data.changes)[0].record.id; await fs.writeFile(file, JSON.stringify(data));
  const service = await startService(ctx.hub, ctx.fake, { loopback: 'http://127.0.0.1:4567' }); t.after(() => service.close());
  const resumed = []; await service.watch({ machine: 'hub', project: '/first', name: 'board' }, event => resumed.push(event));
  const next = service.items.get('first').changes;
  await until(() => !service.items.get('first').ticking && !next.ticking); await next.tick(); await next.ticking;
  await until(() => resumed.length === 1); assert.equal(resumed[0].type, 'reset');
});

test('closing fences a save waiting behind another state operation', async t => {
  const ctx = await setup(t), events = [], changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1 && !changes.handled.size && !changes.flushQueued);
  const file = path.join(ctx.dir, 'linear/workspaces/first/changes.json'), before = await fs.readFile(file, 'utf8');
  let release, entered; const held = new Promise(resolve => { release = resolve; }), ready = new Promise(resolve => { entered = resolve; });
  t.after(release);
  const blocker = ctx.hub.state.queued(file, async () => { entered(); await held; }); await ready;
  const queuedBlocker = ctx.hub.state.writes.get(file);
  await ctx.service.watch({ machine: 'hub', project: '/first', name: 'new' }, () => {});
  changes.tick(); await until(() => ctx.hub.state.writes.get(file) !== queuedBlocker);
  const closing = ctx.service.close(); release(); await blocker; await closing;
  assert.equal(await fs.readFile(file, 'utf8'), before);
});

test('closing during replacement sign-in leaves owner cleanup for restart', async t => {
  const ctx = await setup(t), { first } = await waitingBeforeMove(t, ctx);
  await ctx.service.close();
  await fs.writeFile(path.join(ctx.dir, 'linear/workspaces/first/signin.json'), '{broken');
  const service = await startService(ctx.hub, ctx.fake, { loopback: 'http://127.0.0.1:4567' });
  t.after(() => service.close());
  ctx.fake.identity({ id: 'new-owner', name: 'New Owner' }, { id: 'first', name: 'first', url_key: 'first' });
  const changes = service.items.get('first').changes;
  let release, entered; const held = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { entered = resolve; }); t.after(release);
  const blocker = changes.exclusive(async () => { entered(); await held; }); await ready;
  const url = await service.attempts.start({ workspace_id: 'first' }, 'http://127.0.0.1:4567');
  const response = await fetch(url, { redirect: 'manual' }), result = new URL(response.headers.get('location'));
  const returning = service.attempts.returned({ state: result.searchParams.get('state'), code: result.searchParams.get('code') }, 'http://127.0.0.1:4567');
  await until(() => service.items.get('first').signin.record?.cleaning_owner === true && changes.generation > 0);
  const closing = service.close(); release(); await blocker; await returning.catch(() => {}); await closing;
  assert.equal(JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear/workspaces/first/signin.json'), 'utf8')).cleaning_owner, true);
  const resumed = await startService(ctx.hub, ctx.fake, { loopback: 'http://127.0.0.1:4567' }); t.after(() => resumed.close());
  const events = [], next = resumed.items.get('first');
  await resumed.watch({ machine: 'hub', project: '/first', name: 'board' }, event => events.push(event));
  await until(() => !next.ticking && !next.changes.ticking);
  await next.tick(); await next.changes.tick(); await next.changes.ticking;
  await until(() => events.some(event => event.type === 'reset'));
  assert.equal(events.some(event => event.record?.id === 'old-waiting'), false);
  assert.equal(first.data.watchers.length, 1);
});


test('saved records retain fields owned by the read model across restart', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { events.push(event); if (event.type === 'change') return held; });
  await until(() => events.length === 1); ctx.advance(1000);
  await reads.createIssue({ id: 'shape', team_id: 'team', title: 'Shape' });
  ctx.advance(59000); await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  await ctx.service.close();
  const file = path.join(ctx.dir, 'linear/workspaces/first/changes.json'), data = JSON.parse(await fs.readFile(file, 'utf8'));
  delete Object.values(data.changes)[0].record.title; await fs.writeFile(file, JSON.stringify(data));
  const service = await startService(ctx.hub, ctx.fake, { loopback: 'http://127.0.0.1:4567' }); t.after(() => service.close());
  const resumed = []; await service.watch({ machine: 'hub', project: '/first', name: 'board' }, event => resumed.push(event));
  const next = service.items.get('first').changes;
  await until(() => !service.items.get('first').ticking && !next.ticking); await next.tick(); await next.ticking;
  await until(() => resumed.length === 1); assert.equal(resumed[0].record?.id, 'shape');
});

test('retry state is discarded when a watcher leaves or an item is replaced', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  const changes = await watching(ctx, event => { events.push(event); if (event.type === 'change') throw new Error('failure'); });
  await until(() => events.length === 1 && !changes.running.size);
  ctx.advance(1000); await reads.createIssue({ id: 'retry', team_id: 'team', title: 'Old' });
  ctx.advance(59000); await changes.tick(); await changes.ticking;
  await until(() => changes.retries.size === 1);
  await reads.updateIssue('retry', { title: 'New' });
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  await until(() => events.some(event => event.record?.title === 'New') && !changes.running.size);
  assert.equal(changes.retries.size, 1);
  await ctx.service.unwatch({ machine: 'hub', project: '/first', name: 'board' });
  assert.equal(changes.retries.size, 0);
});

test('a held handler does not block other watchers or later checks', async t => {
  const ctx = await setup(t), heldEvents = [], other = [];
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { heldEvents.push(event); return held; });
  await until(() => heldEvents.length === 1);
  await ctx.service.watch({ machine: 'hub', project: '/first', name: 'other' }, event => other.push(event));
  await changes.tick(); await changes.ticking; await until(() => other.length === 1);
  ctx.advance(1000); await ctx.service.items.get('first').reads.createIssue({ id: 'independent', team_id: 'team', title: 'Independent' });
  ctx.advance(59000); const before = ctx.workspace.requests('ChangedIssues').length;
  await changes.tick(); await changes.ticking; await until(() => other.length === 2);
  assert.equal(ctx.workspace.requests('ChangedIssues').length, before + 1);
  assert.equal(other[1].record.id, 'independent'); assert.equal(heldEvents.length, 1);
});

test('replacing a handler keeps a running event current and delivers the next to the replacement', async t => {
  const ctx = await setup(t), old = [], replacement = [];
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { old.push(event); return held; });
  await until(() => old.length === 1);
  await ctx.service.watch({ machine: 'hub', project: '/first', name: 'board' }, event => replacement.push(event));
  assert.equal(old[0].current(), true);
  ctx.advance(1000); await ctx.service.items.get('first').reads.createIssue({ id: 'replacement', team_id: 'team', title: 'Next' });
  ctx.advance(59000); await changes.tick(); await changes.ticking; release();
  await until(() => replacement.length === 1);
  assert.equal(replacement[0].record.id, 'replacement'); assert.equal(old.length, 1);
});

test('failed changes retry on the clock without blocking others and reset blocks only its watcher', async t => {
  const ctx = await setup(t), attempts = [], other = []; let resetFails = true;
  const changes = await watching(ctx, event => { attempts.push({ event, at: ctx.hub.now() }); if (event.type === 'reset' && resetFails || event.record?.id === 'bad') throw new Error('failure'); });
  await until(() => attempts.length === 1 && changes.retries.size === 1);
  await ctx.service.watch({ machine: 'hub', project: '/first', name: 'other' }, event => other.push(event));
  await changes.tick(); await changes.ticking; await until(() => other.length === 1);
  ctx.advance(1000); const reads = ctx.service.items.get('first').reads;
  await reads.createIssue({ id: 'bad', team_id: 'team', title: 'Bad' });
  await reads.createIssue({ id: 'good', team_id: 'team', title: 'Good' });
  ctx.advance(59000); await changes.tick(); await changes.ticking;
  await until(() => other.length === 3 && attempts.length === 2);
  assert(attempts.every(item => item.event.type === 'reset'));
  resetFails = false; ctx.advance(20000); await changes.tick(); await changes.ticking;
  await until(() => attempts.some(item => item.event.record?.id === 'good') && attempts.some(item => item.event.record?.id === 'bad'));
  const delay = [10000, 20000, 40000, 80000, 160000, 300000, 300000];
  for (const ms of delay) {
    const count = attempts.filter(item => item.event.record?.id === 'bad').length;
    ctx.advance(ms - 1); await changes.tick(); await changes.ticking;
    assert.equal(attempts.filter(item => item.event.record?.id === 'bad').length, count);
    ctx.advance(1); await changes.tick(); await changes.ticking;
    await until(() => attempts.filter(item => item.event.record?.id === 'bad').length === count + 1);
  }
});

test('a failed older handler yields to the newer version', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  let reject; const held = new Promise((_, fail) => { reject = fail; }); t.after(() => reject(new Error('released')));
  const changes = await watching(ctx, event => { events.push(event); if (event.record?.title === 'Old') return held; });
  await until(() => events.length === 1); ctx.advance(1000);
  await reads.createIssue({ id: 'edited-failing', team_id: 'team', title: 'Old' });
  ctx.advance(59000); await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  await reads.updateIssue('edited-failing', { title: 'New' });
  ctx.advance(60000); await changes.tick(); await changes.ticking; reject(new Error('failed'));
  await until(() => events.length === 3 && !changes.running.size);
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  assert.deepEqual(events.slice(1).map(event => event.record.title), ['Old', 'New']);
});

test('a failed confirmation save does not replay a handled older version', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { events.push(event); if (event.record?.title === 'Old') return held; });
  await until(() => events.length === 1); ctx.advance(1000);
  await reads.createIssue({ id: 'confirmation', team_id: 'team', title: 'Old' });
  ctx.advance(59000); await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  const queued = ctx.hub.state.queued.bind(ctx.hub.state); let failing = true;
  ctx.hub.state.queued = (file, work) => file === changes.file && failing ? Promise.reject(new Error('save failed')) : queued(file, work);
  t.after(() => { ctx.hub.state.queued = queued; });
  release(); await until(() => !changes.running.size && changes.handled.size > 0 && !changes.flushQueued);
  failing = false; await reads.updateIssue('confirmation', { title: 'New' });
  ctx.advance(60000); await changes.tick(); await changes.ticking; await until(() => events.length === 3);
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  assert.deepEqual(events.slice(1).map(event => event.record.title), ['Old', 'New']);
});

test('a handler held through sign-out becomes stale and cannot write on completion', async t => {
  const ctx = await setup(t), events = []; let release;
  const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const changes = await watching(ctx, event => { events.push(event); return held; });
  await until(() => events.length === 1); assert.equal(events[0].current(), true);
  const key = JSON.stringify(['hub', '/first']);
  await ctx.service.items.get('first').signin.signout({ waiting: 0, projects: [key] });
  assert.equal(events[0].current(), false);
  const file = path.join(ctx.dir, 'linear/workspaces/first/changes.json');
  await assert.rejects(fs.stat(file), { code: 'ENOENT' });
  release(); await until(() => !changes.running.size);
  await changes.queue; await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});

test('a failed move drop is repaired on the next tick without another move', async t => {
  const ctx = await setup(t), { first } = await waitingBeforeMove(t, ctx);
  const queued = ctx.hub.state.queued.bind(ctx.hub.state); let fail = true;
  ctx.hub.state.queued = (file, work) => file === first.file && fail ? Promise.reject(new Error('drop failed')) : queued(file, work);
  t.after(() => { ctx.hub.state.queued = queued; });
  await ctx.service.projects.move({ machine: 'hub', path: '/first' }, { from: 'first', to: 'second', waiting: 0 });
  assert.equal(first.data.watchers.length, 1); fail = false;
  const before = ctx.workspace.requests('ChangedIssues').length;
  ctx.advance(60000); await first.tick(); await first.ticking;
  assert.equal(first.data.watchers.length, 0); assert.equal(ctx.workspace.requests('ChangedIssues').length, before);
});

test('unwatch retries a failed save and restart stays idle until a fresh watch', async t => {
  const ctx = await setup(t), { first } = await waitingBeforeMove(t, ctx), target = { machine: 'hub', project: '/first', name: 'board' };
  const queued = ctx.hub.state.queued.bind(ctx.hub.state); let fail = true;
  ctx.hub.state.queued = (file, work) => file === first.file && fail ? Promise.reject(new Error('save failed')) : queued(file, work);
  t.after(() => { ctx.hub.state.queued = queued; });
  await assert.rejects(ctx.service.unwatch(target)); fail = false;
  await ctx.service.unwatch(target); assert.equal(first.data.watchers.length, 0);
  const service = await restart(t, ctx), changes = service.items.get('first').changes;
  await until(() => !service.items.get('first').ticking && !changes.ticking);
  const before = ctx.workspace.requests('ChangedIssues').length;
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  assert.equal(ctx.workspace.requests('ChangedIssues').length, before);
  const events = []; await service.watch(target, event => events.push(event));
  await changes.tick(); await changes.ticking; await until(() => events.length === 1);
  assert.equal(events[0].type, 'reset'); assert.equal(changes.data.watchers[0].waiting.length, 0);
});

test('disconnect stops checks, unreadable settings preserve watchers, reconnect resets', async t => {
  const ctx = await setup(t), events = [], settings = require('../app/settings');
  const changes = await watching(ctx, event => events.push(event)); await until(() => events.length === 1);
  await settings.update(ctx.hub, value => { value.disconnected_projects.push({ machine: 'hub', path: '/first' }); });
  const original = ctx.hub.state.settings.bind(ctx.hub.state);
  ctx.hub.state.settings = async () => { throw new Error('settings unavailable'); };
  const before = ctx.workspace.requests('ChangedIssues').length;
  ctx.advance(60000); await changes.tick(); await changes.ticking;
  assert.equal(changes.data.watchers.length, 1); assert.equal(ctx.workspace.requests('ChangedIssues').length, before);
  ctx.hub.state.settings = original;
  await changes.tick(); await changes.ticking;
  assert.equal(changes.data.watchers.length, 0); assert.equal(ctx.workspace.requests('ChangedIssues').length, before);
  await settings.update(ctx.hub, value => { value.disconnected_projects = []; });
  await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  assert.equal(events[1].type, 'reset'); assert.notEqual(events[0].key, events[1].key);
});

async function approveAttempt(service, input) {
  const origin = 'http://127.0.0.1:4567', url = await service.attempts.start(input, origin);
  const response = await fetch(url, { redirect: 'manual' }), redirect = new URL(response.headers.get('location'));
  return service.attempts.returned({ state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') }, origin);
}

test('an ended sign-in catches up after reconnecting the same person without reset', async t => {
  const ctx = await setup(t), events = [], changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1); const workspace = ctx.service.items.get('first');
  await workspace.signin.end('expired');
  ctx.advance(1000);
  const issue = { id: 'away', title: 'Away', updatedAt: new Date(ctx.hub.now()).toISOString(), createdAt: new Date(ctx.hub.now()).toISOString(), team: { id: 'team' } };
  ctx.workspace.data.issues.push(issue);
  assert.equal((await approveAttempt(ctx.service, { workspace_id: 'first' })).outcome, 'connected');
  await until(() => !workspace.ticking && !changes.ticking); ctx.advance(60000);
  await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  assert.equal(events[1].record.id, 'away'); assert.equal(events.filter(event => event.type === 'reset').length, 1);
});

test('sign-out fences a held check before another person signs in', async t => {
  const ctx = await setup(t), events = [], changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1);
  ctx.advance(1000); await ctx.service.items.get('first').reads.createIssue({ id: 'old-person', team_id: 'team', title: 'Old' });
  const hold = ctx.workspace.hold('ChangedIssues'); t.after(() => hold.release());
  ctx.advance(59000); await changes.tick(); await until(() => ctx.workspace.requests('ChangedIssues').length === 2);
  await ctx.service.items.get('first').signin.signout({ waiting: 0, projects: [JSON.stringify(['hub', '/first'])] });
  const file = path.join(ctx.dir, 'linear/workspaces/first/changes.json'); await assert.rejects(fs.stat(file), { code: 'ENOENT' });
  hold.release(); await until(() => !changes.ticking);
  ctx.fake.identity({ id: 'next', name: 'Next' }, { id: 'first', name: 'first', url_key: 'first' });
  const outcome = await approveAttempt(ctx.service, { project: { machine: 'hub', path: '/first' }, client_id: 'client-first', from: null, waiting: 0 });
  assert.equal(outcome.outcome, 'connected');
  await until(() => !ctx.service.items.get('first').ticking && !changes.ticking);
  await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  assert.equal(events[1].type, 'reset'); assert.equal(events.some(event => event.record?.id === 'old-person'), false);
});

test('a late old handler cannot confirm the same item for a watcher that returned', async t => {
  const ctx = await setup(t), events = [], reads = ctx.service.items.get('first').reads;
  let releaseOld, releaseNew; const oldHeld = new Promise(resolve => { releaseOld = resolve; }), newHeld = new Promise(resolve => { releaseNew = resolve; });
  t.after(() => { releaseOld(); releaseNew(); });
  const changes = await watching(ctx, event => { events.push(event); if (event.type === 'change') return events.filter(e => e.type === 'change').length === 1 ? oldHeld : newHeld; });
  await until(() => events.length === 1); ctx.advance(1000);
  await reads.createIssue({ id: 'returning', team_id: 'team', title: 'Version' });
  ctx.advance(59000); await changes.tick(); await changes.ticking; await until(() => events.length === 2);
  const old = events[1], oldCall = [...changes.running.values()][0].call; assert.equal(old.current(), true);
  await ctx.service.projects.move({ machine: 'hub', path: '/first' }, { from: 'first', to: 'second', waiting: 0 });
  assert.equal(old.current(), false);
  await ctx.service.projects.move({ machine: 'hub', path: '/first' }, { from: 'second', to: 'first', waiting: 0 });
  await changes.tick(); await changes.ticking; await until(() => events.length === 3);
  assert.equal(events[2].type, 'reset'); assert.equal(old.current(), false);
  ctx.advance(60000); await changes.tick(); await changes.ticking; await until(() => events.length === 4);
  assert.equal(events[3].key, old.key); releaseOld(); await oldCall; await new Promise(resolve => setImmediate(resolve));
  await changes.queue; assert(changes.data.watchers[0].waiting.includes(events[3].key));
  releaseNew(); await until(() => !changes.running.size);
});

test('an item edited between pages is discovered by the next check', async t => {
  const ctx = await setup(t), events = [], changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1); ctx.advance(1000);
  for (let i = 0; i < 51; i++) ctx.workspace.data.issues.push({ id: `page-${i}`, title: 'Before', createdAt: new Date(ctx.hub.now()).toISOString(), updatedAt: new Date(ctx.hub.now() + i).toISOString(), team: { id: 'team' } });
  const reads = ctx.service.items.get('first').reads, original = reads.changedIssues.bind(reads); let edited = false;
  reads.changedIssues = async options => { const page = await original(options); if (!edited && page.next) { edited = true; ctx.advance(1000); await reads.updateIssue('page-0', { title: 'After' }); } return page; };
  ctx.advance(59000); await changes.tick(); await changes.ticking;
  assert.equal(edited, true); ctx.advance(60000); await changes.tick(); await changes.ticking;
  await until(() => events.some(event => event.record?.id === 'page-0' && event.record.title === 'After'));
});

test('an interrupted large backlog resumes oldest first with shared saves', async t => {
  const ctx = await setup(t), events = [], changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1 && !changes.running.size && !changes.handled.size);
  ctx.advance(1000); const base = ctx.hub.now();
  for (let i = 0; i < 1001; i++) ctx.workspace.data.issues.push({ id: `bulk-${String(i).padStart(4, '0')}`, title: 'Bulk', createdAt: new Date(base + i).toISOString(), updatedAt: new Date(base + i).toISOString(), team: { id: 'team' } });
  const reads = ctx.service.items.get('first').reads, original = reads.changedIssues.bind(reads); let interrupted = false;
  reads.changedIssues = async options => { const page = await original(options); if (!interrupted && page.next) { interrupted = true; ctx.workspace.fail('ChangedIssues', { status: 503 }); } return page; };
  const queued = ctx.hub.state.queued.bind(ctx.hub.state); let saves = 0;
  ctx.hub.state.queued = (file, work) => { if (file === changes.file) saves++; return queued(file, work); };
  t.after(() => { ctx.hub.state.queued = queued; });
  ctx.advance(59000); await changes.tick(); await changes.ticking; assert.equal(interrupted, true);
  assert.equal(events.length, 1); ctx.advance(60000); await changes.tick(); await changes.ticking;
  await until(() => events.length === 1002); await until(() => !changes.running.size && !changes.handled.size);
  assert.deepEqual(events.slice(1).map(event => event.record.id), Array.from({ length: 1001 }, (_, i) => `bulk-${String(i).padStart(4, '0')}`));
  assert(saves < 100, `expected shared saves, got ${saves}`);
});

test('close stops held checks and handlers without later writes', { timeout: 3000 }, async t => {
  for (const mode of ['check', 'handler']) await t.test(mode, async t => {
    const ctx = await setup(t), events = []; let release;
    const held = new Promise(resolve => { release = resolve; }); t.after(release);
    const changes = await watching(ctx, event => { events.push(event); if (mode === 'handler') return held; });
    await until(() => events.length === 1);
    if (mode === 'check') await until(() => !changes.running.size && !changes.handled.size && !changes.flushQueued);
    const hold = ctx.workspace.hold('ChangedIssues'); t.after(() => hold.release());
    if (mode === 'check') { ctx.advance(60000); await changes.tick(); await until(() => ctx.workspace.requests('ChangedIssues').length === 2); }
    const file = path.join(ctx.dir, 'linear/workspaces/first/changes.json'), before = await fs.readFile(file);
    await ctx.service.close(); assert.equal(events[0].current(), false);
    release(); hold.release(); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(await fs.readFile(file), before);
  });
});

test('a refused change check renews once and continues', async t => {
  const ctx = await setup(t), events = [], changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1); ctx.advance(1000);
  await ctx.service.items.get('first').reads.createIssue({ id: 'renew-check', team_id: 'team', title: 'Renew' });
  ctx.workspace.fail('ChangedIssues', { status: 401 });
  const before = ctx.fake.requests('refresh').length, requests = ctx.workspace.requests('ChangedIssues').length;
  ctx.advance(59000); await changes.tick(); await changes.ticking;
  await until(() => events.some(event => event.record?.id === 'renew-check'));
  assert.equal(ctx.fake.requests('refresh').length, before + 1);
  assert.equal(ctx.workspace.requests('ChangedIssues').length, requests + 2);
});

test('a limited check pauses posts until the shared pause expires', async t => {
  const ctx = await setup(t), events = [], changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1); const workspace = ctx.service.items.get('first');
  ctx.workspace.limit({ retryAfter: 20 }); ctx.advance(60000);
  await changes.tick(); await changes.ticking; assert(workspace.client.pausedUntil() > ctx.hub.now());
  const key = JSON.stringify(['hub', '/first']);
  await workspace.writes.add(key, { key: 'after-limit', op: 'createIssue', input: { team_id: 'team', title: 'After limit' } });
  await workspace.tick(); assert.equal(ctx.workspace.requests('CreateIssue').length, 0);
  ctx.advance(20000); await workspace.tick();
  await until(() => workspace.writes.get(key, 'after-limit')?.status === 'settled');
  assert.equal(ctx.workspace.requests('CreateIssue').length, 1);
});

test('a held change check does not delay renewal, a post, or sign-out', { timeout: 3000 }, async t => {
  const ctx = await setup(t), events = [], changes = await watching(ctx, event => events.push(event));
  await until(() => events.length === 1); const workspace = ctx.service.items.get('first');
  const hold = ctx.workspace.hold('ChangedIssues'); t.after(() => hold.release());
  ctx.advance(60000); await changes.tick(); await until(() => ctx.workspace.requests('ChangedIssues').length === 2);
  const refreshes = ctx.fake.requests('refresh').length; ctx.advance(23 * 3600000);
  await workspace.tick(); assert.equal(ctx.fake.requests('refresh').length, refreshes + 1);
  const key = JSON.stringify(['hub', '/first']);
  await workspace.writes.add(key, { key: 'unblocked', op: 'createIssue', input: { team_id: 'team', title: 'Unblocked' } });
  await until(() => workspace.writes.get(key, 'unblocked')?.status === 'settled');
  assert.equal(ctx.workspace.requests('CreateIssue').length, 1);
  await workspace.signin.signout({ waiting: 0, projects: [key] });
  assert.equal(workspace.signin.record, null); hold.release(); await until(() => !changes.ticking);
});

async function setupMentions(t, handler, { seed, startTime = '2027-01-01T00:00:00.000Z', selectFirst = true, autoClose = true } = {}) {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-mentions-'));
  let time = Date.parse(startTime); const now = () => time;
  const state = new State(dir, now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine });
  state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now, bumpSettingsRevision() {} };
  const fake = await startFakeLinear({ now });
  const workspace = fake.workspace({ id: 'first', name: 'first', clientId: 'client-first', person: { id: 'viewer-1', name: 'Viewer One' } });
  const second = fake.workspace({ id: 'second', name: 'second', clientId: 'client-second', person: { id: 'viewer-2', name: 'Viewer Two' } });
  await seedWorkspace(hub, workspace, { loopback: 'http://127.0.0.1:4567' });
  await seedWorkspace(hub, second, { loopback: 'http://127.0.0.1:4567' });
  if (seed) seed({ workspace, second, fake });
  const { Linear } = require('../app/linear');
  const service = new Linear(hub, { loopback: 'http://127.0.0.1:4567' }, { baseUrl: fake.url });
  if (handler) service.onCommentMentions(handler);
  await service.init();
  await until(() => ['first', 'second'].every(id => { const ws = service.items.get(id); return !ws.ticking && !ws.notifications.ticking && !ws.notifications.inFlight; }));
  if (selectFirst) await service.projects.move({ machine: 'hub', path: '/first' }, { from: null, to: 'first', waiting: 0 });
  if (autoClose) t.after(async () => { await service.close(); await fake.close(); });
  return { dir, fake, hub, workspace, second, service, now, advance(ms) { time += ms; } };
}
function mentionRow(overrides = {}) {
  const ts = overrides.updatedAt || overrides.createdAt || '2027-01-01T00:00:00.000Z';
  return { id: overrides.id || 'notif-1', type: overrides.type ?? 'issueCommentMention', category: overrides.category ?? 'mentions', commentId: 'commentId' in overrides ? overrides.commentId : 'comment-1', issueId: 'issueId' in overrides ? overrides.issueId : 'issue-1', user: overrides.user ?? { id: 'viewer-1' }, createdAt: overrides.createdAt || ts, updatedAt: ts, readAt: overrides.readAt ?? null, archivedAt: overrides.archivedAt ?? null, ...(overrides.actor ? { actor: overrides.actor } : {}) };
}

test('mention polling records fixed activation boundary, skips historical read/archived updates, and delivers arrivals during first query', async t => {
  const received = [];
  const ctx = await setupMentions(t, event => { received.push(event); }, {
    seed: ({ workspace }) => workspace.data.notifications.push(
      mentionRow({ id: 'hist-old', commentId: 'c-old', issueId: 'i-old', createdAt: '2026-12-31T23:59:00.000Z', updatedAt: '2026-12-31T23:59:00.000Z' }),
      mentionRow({ id: 'hist-read-later', commentId: 'c-hread', issueId: 'i-hread', createdAt: '2026-12-31T23:59:10.000Z', updatedAt: '2027-01-01T00:00:05.000Z', readAt: '2027-01-01T00:00:05.000Z' }),
      mentionRow({ id: 'hist-arch-later', commentId: 'c-harch', issueId: 'i-harch', createdAt: '2026-12-31T23:59:20.000Z', updatedAt: '2027-01-01T00:00:06.000Z', archivedAt: '2027-01-01T00:00:06.000Z' })
    )
  });
  assert.throws(() => ctx.service.onCommentMentions('nope'), { kind: 'invalid' });
  assert.equal(ctx.second.requests('MentionNotifications').length, 0);
  await assert.rejects(fs.stat(path.join(ctx.dir, 'linear/workspaces/second/notifications.json')), { code: 'ENOENT' });
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' });
  assert.deepEqual(handle.notifications.status(), { cycle: 0, ready: false, due: true });
  const hold = ctx.workspace.hold('MentionNotifications'); t.after(() => hold.release());
  const firstCheck = handle.notifications.check(); await hold.waitUntilHeld;
  const notifFile = path.join(ctx.dir, 'linear/workspaces/first/notifications.json');
  const duringFirst = JSON.parse(await fs.readFile(notifFile, 'utf8'));
  assert.deepEqual([duringFirst.activation_at, duringFirst.initialized], ['2027-01-01T00:00:00.000Z', false]);
  ctx.advance(3000);
  ctx.workspace.data.notifications.push(mentionRow({ id: 'arrived-during-first', commentId: 'c-first', issueId: 'i-first', createdAt: '2027-01-01T00:00:03.000Z', updatedAt: '2027-01-01T00:00:03.000Z', actor: { id: 'viewer-1' } }));
  hold.release();
  assert.deepEqual(await firstCheck, { cycle: 1, ready: true, due: false });
  assert.match(ctx.workspace.requests('MentionNotifications')[0].body.query, /\.\.\. on IssueNotification \{ commentId issueId \}/);
  assert.equal(ctx.workspace.requests('MentionNotifications')[0].body.query.includes('IssueCommentMentionNotification'), false);
  assert.equal(received.length, 1);
  assert.deepEqual(received[0].items, [{ id: 'arrived-during-first', comment_id: 'c-first', issue_id: 'i-first', person_id: 'viewer-1', created_at: '2027-01-01T00:00:03.000Z', updated_at: '2027-01-01T00:00:03.000Z' }]);
  const saved = JSON.parse(await fs.readFile(notifFile, 'utf8'));
  assert.deepEqual([saved.person_id, saved.activation_at, saved.initialized, saved.cycle, saved.position], ['viewer-1', '2027-01-01T00:00:00.000Z', true, 1, '2027-01-01T00:00:06.000Z']);
  assert.ok(saved.seen.every(entry => typeof entry === 'object' && entry.id && entry.updated_at));
  await assert.rejects(fs.stat(path.join(ctx.dir, 'linear/workspaces/first/changes.json')), { code: 'ENOENT' });

  ctx.advance(60000);
  ctx.workspace.data.notifications.push(
    mentionRow({ id: 'new:with:colon', commentId: 'c-read', issueId: 'i-read', createdAt: '2027-01-01T00:01:00.000Z', updatedAt: '2027-01-01T00:01:00.000Z', readAt: '2027-01-01T00:01:01.000Z' }),
    mentionRow({ id: 'new-arch', commentId: 'c-narch', issueId: 'i-narch', createdAt: '2027-01-01T00:01:02.000Z', updatedAt: '2027-01-01T00:01:02.000Z', archivedAt: '2027-01-01T00:01:03.000Z' }),
    mentionRow({ id: 'wrong-user', commentId: 'c-wrong', issueId: 'i-wrong', user: { id: 'someone-else' }, createdAt: '2027-01-01T00:01:04.000Z', updatedAt: '2027-01-01T00:01:04.000Z' }),
    mentionRow({ id: 'wrong-cat', commentId: 'c-cat', issueId: 'i-cat', category: 'assignments', createdAt: '2027-01-01T00:01:05.000Z', updatedAt: '2027-01-01T00:01:05.000Z' }),
    mentionRow({ id: 'wrong-type', commentId: 'c-type', issueId: 'i-type', type: 'issueAssignedToYou', createdAt: '2027-01-01T00:01:06.000Z', updatedAt: '2027-01-01T00:01:06.000Z' }),
    mentionRow({ id: 'no-comment', commentId: null, issueId: 'i-miss', createdAt: '2027-01-01T00:01:07.000Z', updatedAt: '2027-01-01T00:01:07.000Z' })
  );
  assert.deepEqual(await handle.notifications.check(), { cycle: 2, ready: true, due: false });
  assert.deepEqual([received.length, received[1].workspace_id, received[1].person_id, received[1].current()], [2, 'first', 'viewer-1', true]);
  assert.deepEqual(received[1].items, [
    { id: 'new:with:colon', comment_id: 'c-read', issue_id: 'i-read', person_id: 'viewer-1', created_at: '2027-01-01T00:01:00.000Z', updated_at: '2027-01-01T00:01:00.000Z' },
    { id: 'new-arch', comment_id: 'c-narch', issue_id: 'i-narch', person_id: 'viewer-1', created_at: '2027-01-01T00:01:02.000Z', updated_at: '2027-01-01T00:01:02.000Z' }
  ]);
  ctx.advance(60000);
  assert.deepEqual(await handle.notifications.check(), { cycle: 3, ready: true, due: false });
  assert.equal(received.length, 2);
  const callsBefore = ctx.workspace.requests('MentionNotifications').length;
  assert.deepEqual(await handle.notifications.check(), { cycle: 3, ready: true, due: false });
  assert.equal(ctx.workspace.requests('MentionNotifications').length, callsBefore);
});

test('mention polling preserves cycle, seen state, and position across restart without rereading full history', async t => {
  const firstReceived = [];
  const ctx = await setupMentions(t, event => { firstReceived.push(event); }, { autoClose: false, seed: ({ workspace }) => workspace.data.notifications.push(mentionRow({ id: 'old-hist', commentId: 'c-old', issueId: 'i-old', createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z' })) });
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' });
  await handle.notifications.check(); ctx.advance(60000);
  ctx.workspace.data.notifications.push(mentionRow({ id: 'colon:id:1', commentId: 'c-1', issueId: 'i-1', createdAt: '2027-01-01T00:01:00.000Z', updatedAt: '2027-01-01T00:01:00.000Z' }));
  assert.deepEqual(await handle.notifications.check(), { cycle: 2, ready: true, due: false });
  assert.equal(firstReceived.length, 1); await ctx.service.close();
  const { Linear } = require('../app/linear'); const restartedReceived = [];
  const restarted = new Linear(ctx.hub, { loopback: 'http://127.0.0.1:4567' }, { baseUrl: ctx.fake.url });
  restarted.onCommentMentions(event => { restartedReceived.push(event); });
  t.after(async () => { await restarted.close(); await ctx.fake.close(); });
  await restarted.init();
  const handle2 = await restarted.forProject({ machine: 'hub', project: '/first' });
  assert.deepEqual(handle2.notifications.status(), { cycle: 2, ready: false, due: true });
  const callsBefore = ctx.workspace.requests('MentionNotifications').length; ctx.advance(60000);
  assert.deepEqual(await handle2.notifications.check(), { cycle: 3, ready: true, due: false });
  assert.deepEqual([restartedReceived.length, ctx.workspace.requests('MentionNotifications')[callsBefore].body.variables.filter.updatedAt.gte, ctx.second.requests('MentionNotifications').length], [0, '2026-12-31T23:59:00.000Z', 0]);
});

test('mention polling coalesces concurrent due checks across projects sharing one workspace', async t => {
  const ctx = await setupMentions(t, () => {});
  await ctx.service.projects.move({ machine: 'hub', path: '/first-b' }, { from: null, to: 'first', waiting: 0 });
  const handleA = await ctx.service.forProject({ machine: 'hub', project: '/first' });
  const handleB = await ctx.service.forProject({ machine: 'hub', project: '/first-b' });
  ctx.service.onCommentMentions(() => {}, { watcher: 'comments' });
  assert.deepEqual(await handleA.notifications.check(), { cycle: 0, ready: false, due: false });
  assert.equal(ctx.workspace.requests('MentionNotifications').length, 0);
  await ctx.service.watch({ machine: 'hub', project: '/first', name: 'comments' }, () => {});
  assert.deepEqual(await handleA.notifications.check(), { cycle: 1, ready: true, due: false });
  const before = ctx.workspace.requests('MentionNotifications').length; ctx.advance(60000);
  const hold = ctx.workspace.hold('MentionNotifications'); t.after(() => hold.release());
  const p1 = handleA.notifications.check(), p2 = handleB.notifications.check(); await hold.waitUntilHeld;
  assert.deepEqual(handleB.notifications.status(), { cycle: 1, ready: false, due: true });
  assert.equal(ctx.workspace.requests('MentionNotifications').length, before + 1); hold.release();
  assert.deepEqual(await Promise.all([p1, p2]), [{ cycle: 2, ready: true, due: false }, { cycle: 2, ready: true, due: false }]);
});

test('failed, partial, empty-cursor, and repeated-cursor mention polls fail without advancing state', async t => {
  const received = [];
  const ctx = await setupMentions(t, event => { received.push(event); });
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' });
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: true, due: false });
  const base = Date.parse('2027-01-01T00:01:00.000Z');
  for (let i = 0; i < 55; i++) { const ts = new Date(base + i * 1000).toISOString(); ctx.workspace.data.notifications.push(mentionRow({ id: `n-${String(i).padStart(2, '0')}`, commentId: `c-${i}`, issueId: `i-${i}`, createdAt: ts, updatedAt: ts })); }
  const reads = ctx.service.items.get('first').reads, orig = reads.mentionNotifications.bind(reads);
  const pos = async () => JSON.parse(await fs.readFile(path.join(ctx.dir, 'linear/workspaces/first/notifications.json'), 'utf8')).position;
  let failSecond = true; reads.mentionNotifications = async opts => { if (failSecond && opts.after) { failSecond = false; throw new Error('partial failure'); } return orig(opts); };
  ctx.advance(60000); assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.deepEqual([received.length, await pos()], [0, '2027-01-01T00:00:00.000Z']);
  reads.mentionNotifications = async () => ({ items: [], next: '' }); ctx.advance(10000);
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.deepEqual([received.length, await pos()], [0, '2027-01-01T00:00:00.000Z']);
  let repeatedCalls = 0; reads.mentionNotifications = async () => { repeatedCalls++; return { items: [], next: 'same-cursor' }; }; ctx.advance(20000);
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.deepEqual([repeatedCalls, received.length, await pos()], [2, 0, '2027-01-01T00:00:00.000Z']);
  reads.mentionNotifications = orig; ctx.advance(40000);
  assert.deepEqual(await handle.notifications.check(), { cycle: 2, ready: true, due: false });
  assert.deepEqual([received.length, received[0].items.length], [1, 55]); assert.notEqual(await pos(), '2027-01-01T00:00:00.000Z');
});

test('mention polling awaits handler and retries on handler error or save failure', async t => {
  let mode = 'throw', failSave = true; const calls = [];
  const ctx = await setupMentions(t, async event => { calls.push(event); if (mode === 'throw') throw new Error('handler failed'); });
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' }); await handle.notifications.check();
  ctx.advance(60000); ctx.workspace.data.notifications.push(mentionRow({ id: 'retry-n', commentId: 'c-r', issueId: 'i-r', createdAt: '2027-01-01T00:01:00.000Z', updatedAt: '2027-01-01T00:01:00.000Z' }));
  const notifFile = path.join(ctx.dir, 'linear/workspaces/first/notifications.json');
  const pos = async () => JSON.parse(await fs.readFile(notifFile, 'utf8')).position;
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.deepEqual([calls.length, await pos()], [1, '2027-01-01T00:00:00.000Z']);
  mode = 'ok'; const queued = ctx.hub.state.queued.bind(ctx.hub.state);
  ctx.hub.state.queued = (file, work) => file === notifFile && failSave ? Promise.reject(new Error('disk full')) : queued(file, work); t.after(() => { ctx.hub.state.queued = queued; });
  ctx.advance(10000); assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.deepEqual([calls.length, await pos()], [2, '2027-01-01T00:00:00.000Z']);
  failSave = false; ctx.advance(20000); assert.deepEqual(await handle.notifications.check(), { cycle: 2, ready: true, due: false }); assert.deepEqual([calls.length, await pos()], [3, '2027-01-01T00:01:00.000Z']);
});

test('mention callback fence invalidates on handler replace, account change, and sign-out', async t => {
  let release; const held = new Promise(resolve => { release = resolve; }); t.after(release);
  const seen = [], nextSeen = [];
  const ctx = await setupMentions(t, async event => { seen.push(event); await held; });
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' }); await handle.notifications.check();
  ctx.advance(60000); ctx.workspace.data.notifications.push(mentionRow({ id: 'fence-1', commentId: 'c-f', issueId: 'i-f', createdAt: '2027-01-01T00:01:00.000Z', updatedAt: '2027-01-01T00:01:00.000Z' }));
  const pending = handle.notifications.check(); await until(() => seen.length === 1); assert.equal(seen[0].current(), true);
  ctx.service.onCommentMentions(event => { nextSeen.push(event); }); assert.equal(seen[0].current(), false); release();
  const notifFile = path.join(ctx.dir, 'linear/workspaces/first/notifications.json');
  assert.equal((await pending).cycle, 1); assert.equal(JSON.parse(await fs.readFile(notifFile, 'utf8')).position, '2027-01-01T00:00:00.000Z');
  const ws = ctx.service.items.get('first'); ws.signin.record = { ...ws.signin.record, person: { id: 'viewer-new', name: 'New Viewer' } };
  assert.deepEqual(handle.notifications.status(), { cycle: 0, ready: false, due: true });
  ctx.workspace.data.notifications.push(mentionRow({ id: 'for-new-old', commentId: 'c-new', issueId: 'i-new', user: { id: 'viewer-new' }, createdAt: '2027-01-01T00:00:30.000Z', updatedAt: '2027-01-01T00:02:00.000Z' }));
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: true, due: false });
  assert.deepEqual([nextSeen.length, JSON.parse(await fs.readFile(notifFile, 'utf8')).person_id], [0, 'viewer-new']);
});

test('disconnecting all selected projects while fetch or callback is suspended prevents delivery and advancing', { timeout: 10000 }, async t => {
  const settings = require('../app/settings');
  let release = () => {}, hold = null, holdCallback = false; const seen = [];
  const ctx = await setupMentions(t, async event => { seen.push(event); if (holdCallback) await new Promise(resolve => { release = resolve; }); }, { autoClose: false });
  t.after(async () => { hold?.release(); release(); await ctx.service.close(); await ctx.fake.close(); });
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' });
  const notifFile = path.join(ctx.dir, 'linear/workspaces/first/notifications.json');
  const saved = async () => JSON.parse(await fs.readFile(notifFile, 'utf8'));
  const disconnect = list => settings.update(ctx.hub, value => { value.disconnected_projects = list; });
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: true, due: false });
  ctx.advance(60000);
  ctx.workspace.data.notifications.push(mentionRow({ id: 'n-disc', commentId: 'c-d', issueId: 'i-d', createdAt: '2027-01-01T00:01:00.000Z', updatedAt: '2027-01-01T00:01:00.000Z' }));
  // Suspended fetch + disconnect.
  hold = ctx.workspace.hold('MentionNotifications');
  let pending = handle.notifications.check(); await hold.waitUntilHeld;
  await disconnect([{ machine: 'hub', path: '/first' }]); hold.release(); hold = null;
  assert.deepEqual(await pending, { cycle: 1, ready: false, due: false });
  assert.deepEqual([seen.length, (await saved()).position, (await saved()).cycle], [0, '2027-01-01T00:00:00.000Z', 1]);
  // Suspended fetch + disconnect-then-reconnect (ABA).
  await disconnect([]); hold = ctx.workspace.hold('MentionNotifications');
  pending = handle.notifications.check(); await hold.waitUntilHeld;
  await disconnect([{ machine: 'hub', path: '/first' }]); await disconnect([]); hold.release(); hold = null;
  await pending; assert.deepEqual([seen.length, (await saved()).position, (await saved()).cycle], [0, '2027-01-01T00:00:00.000Z', 1]);
  // Direct settings.json write bypassing afterSettingsWrite while fetch is suspended.
  hold = ctx.workspace.hold('MentionNotifications'); pending = handle.notifications.check(); await hold.waitUntilHeld;
  const raw = JSON.parse(await fs.readFile(ctx.hub.state.settingsPath, 'utf8'));
  await fs.writeFile(ctx.hub.state.settingsPath, JSON.stringify({ ...raw, disconnected_projects: [{ machine: 'hub', path: '/first' }] }));
  hold.release(); hold = null; await pending;
  assert.deepEqual([seen.length, (await saved()).position, (await saved()).cycle], [0, '2027-01-01T00:00:00.000Z', 1]);
  // Suspended callback + synchronous current() check after disconnect.
  holdCallback = true; await disconnect([]); pending = handle.notifications.check(); await until(() => seen.length === 1);
  assert.equal(seen[0].current(), true);
  await disconnect([{ machine: 'hub', path: '/first' }]);
  assert.equal(seen[0].current(), false);
  release(); assert.deepEqual(await pending, { cycle: 1, ready: false, due: false });
  assert.deepEqual([(await saved()).position, (await saved()).cycle], ['2027-01-01T00:00:00.000Z', 1]);
  // Reconnecting preserves cycle and delivers on next check; disconnecting only one of two selected projects still polls.
  holdCallback = false; await disconnect([]); assert.deepEqual(handle.notifications.status(), { cycle: 1, ready: false, due: true });
  await ctx.service.projects.move({ machine: 'hub', path: '/first-b' }, { from: null, to: 'first', waiting: 0 });
  await disconnect([{ machine: 'hub', path: '/first' }]);
  assert.deepEqual(await handle.notifications.check(), { cycle: 2, ready: true, due: false });
  assert.deepEqual([(await saved()).position, (await saved()).cycle], ['2027-01-01T00:01:00.000Z', 2]);
});

test('settings-load failure during a due check marks ready false and applies normal backoff', async t => {
  const ctx = await setupMentions(t, () => {});
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' });
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: true, due: false });
  const orig = ctx.hub.state.settings.bind(ctx.hub.state);
  let loads = 0, fail = true;
  ctx.hub.state.settings = fallback => { loads++; return fail ? Promise.reject(new Error('settings unreadable')) : orig(fallback); };
  t.after(() => { ctx.hub.state.settings = orig; });
  ctx.advance(60000); assert.deepEqual(handle.notifications.status(), { cycle: 1, ready: true, due: true });
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.equal(loads, 1);
  ctx.advance(5000); assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.equal(loads, 1);
  ctx.advance(5000); assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.equal(loads, 2);
  ctx.advance(10000); assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: false, due: false }); assert.equal(loads, 2);
  fail = false; ctx.advance(10000);
  // Load 3 starts the due retry; load 4 re-validates settings after fetch before saving.
  assert.deepEqual(await handle.notifications.check(), { cycle: 2, ready: true, due: false }); assert.equal(loads, 4);
});

test('transient non-working same account preserves durable cycle while different identity resets', async t => {
  const ctx = await setupMentions(t, () => {});
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' });
  const ws = ctx.service.items.get('first');
  const notifFile = path.join(ctx.dir, 'linear/workspaces/first/notifications.json');
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: true, due: false });
  ctx.advance(60000);
  assert.deepEqual(await handle.notifications.check(), { cycle: 2, ready: true, due: false });
  ws.signin.folderUnreadable = true;
  assert.deepEqual(handle.notifications.status(), { cycle: 0, ready: false, due: false });
  assert.deepEqual(await handle.notifications.check(), { cycle: 0, ready: false, due: false });
  ws.notifications.tick();
  ws.signin.folderUnreadable = false;
  assert.deepEqual(handle.notifications.status(), { cycle: 2, ready: false, due: true });
  assert.deepEqual(await handle.notifications.check(), { cycle: 3, ready: true, due: false });
  assert.equal(JSON.parse(await fs.readFile(notifFile, 'utf8')).cycle, 3);
  ws.signin.record = { ...ws.signin.record, person: { id: 'viewer-diff', name: 'Different' } };
  assert.deepEqual(handle.notifications.status(), { cycle: 0, ready: false, due: true });
  assert.deepEqual(await handle.notifications.check(), { cycle: 1, ready: true, due: false });
  const saved = JSON.parse(await fs.readFile(notifFile, 'utf8'));
  assert.deepEqual([saved.person_id, saved.cycle], ['viewer-diff', 1]);
});

test('WHEELCHAIR_LINEAR_CHANGES_GAP_MS applies only under valid testBaseUrl with positive finite value', async t => {
  const savedUrl = process.env.WHEELCHAIR_LINEAR_TEST_URL, savedGap = process.env.WHEELCHAIR_LINEAR_CHANGES_GAP_MS;
  t.after(() => {
    if (savedUrl === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = savedUrl;
    if (savedGap === undefined) delete process.env.WHEELCHAIR_LINEAR_CHANGES_GAP_MS; else process.env.WHEELCHAIR_LINEAR_CHANGES_GAP_MS = savedGap;
  });
  const ctx = await setupMentions(t, () => {}); const { Workspace } = require('../app/linear/workspace');
  const make = () => new Workspace(ctx.hub, 'first', {}, ctx.service.projects, new Map(), () => {}, async () => [], ctx.fake.url, new Map(), () => false, () => () => {});
  delete process.env.WHEELCHAIR_LINEAR_TEST_URL; process.env.WHEELCHAIR_LINEAR_CHANGES_GAP_MS = '100';
  assert.deepEqual([make().changes.checkGapMs, make().notifications.checkGapMs], [60000, 60000]);
  process.env.WHEELCHAIR_LINEAR_TEST_URL = ctx.fake.url;
  for (const bad of ['0', '-10', 'NaN', 'Infinity', 'abc', '']) {
    process.env.WHEELCHAIR_LINEAR_CHANGES_GAP_MS = bad;
    assert.deepEqual([make().changes.checkGapMs, make().notifications.checkGapMs], [60000, 60000], `bad=${JSON.stringify(bad)}`);
  }
  process.env.WHEELCHAIR_LINEAR_CHANGES_GAP_MS = '100';
  assert.deepEqual([make().changes.checkGapMs, make().notifications.checkGapMs], [100, 100]);
});

test('commentIds performs exact body-free existence checks across pages and rejects empty/repeated cursors and incomplete responses', async t => {
  const ctx = await setupMentions(t, () => {});
  const handle = await ctx.service.forProject({ machine: 'hub', project: '/first' });
  assert.deepEqual(await handle.commentIds([]), []); assert.equal(ctx.workspace.requests('CommentIds').length, 0);
  await assert.rejects(handle.commentIds('bad'), { kind: 'invalid' }); await assert.rejects(handle.commentIds(['']), { kind: 'invalid' });
  for (let i = 0; i < 60; i++) ctx.workspace.data.comments.push({ id: `cid-${i}`, issueId: 'issue-1', body: `secret-body-${i}`, createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z', ...(i === 5 ? { archivedAt: '2027-01-01T00:00:01.000Z' } : {}) });
  const ids = [...Array.from({ length: 60 }, (_, i) => `cid-${i}`), 'missing-id', 'cid-5'];
  const present = await handle.commentIds(ids);
  assert.deepEqual([present.length, present.includes('cid-5'), present.includes('missing-id')], [60, true, false]);
  assert.equal(/\bbody\b/.test(ctx.workspace.requests('CommentIds')[0].body.query), false);
  ctx.workspace.fail('CommentIds', { status: 503, match: vars => vars.filter?.id?.in?.includes('cid-55') });
  await assert.rejects(handle.commentIds(ids));
  const reads = ctx.service.items.get('first').reads, origSend = reads.send.bind(reads);
  reads.send = async () => ({ comments: { nodes: [{ id: 'cid-0' }], pageInfo: { hasNextPage: true, endCursor: '' } } });
  await assert.rejects(handle.commentIds(['cid-0']), { kind: 'linear-error' });
  let count = 0; reads.send = async () => { count++; return { comments: { nodes: [{ id: 'cid-0' }], pageInfo: { hasNextPage: true, endCursor: 'loop' } } }; };
  await assert.rejects(handle.commentIds(['cid-0']), { kind: 'linear-error' }); assert.equal(count, 2); reads.send = origSend;
});
