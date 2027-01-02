'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const settings = require('../app/settings');
const chat = require('../app/chat');
const delivery = require('../app/linear-comment-delivery');
const {
  setupComments, connectWorkspace, makeThread, seedBoardProject, seedFakeIssue,
  seedFakeComment, seedNotification, initRealFeeds, pollNotifications, pollChanges,
  commentRef, commentRoute, startHubOn, until,
} = require('./helpers/linear-comments');
async function linkedComment(t) {
  const ctx = await setupComments(t);
  await connectWorkspace(ctx);
  seedFakeIssue(ctx.fake, { id: 'issue-1', updatedAt: ctx.iso(0) });
  const thread = makeThread({ id: 't-owner', ready: false });
  await ctx.hub.save(thread);
  await seedBoardProject(ctx.hub, { links: { [thread.id]: { issue_id: 'issue-1', round: 1 } } });
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);
  seedFakeComment(ctx.fake, { id: 'source', createdAt: ctx.iso(1000), updatedAt: ctx.iso(1000) });
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace?.comments?.source));
  await pollNotifications(ctx, ws);
  await pollNotifications(ctx, ws);
  await until(async () => {
    await ctx.hub.linearComments.tick();
    return ctx.hub.linearComments.store.data.workspaces.workspace.comments.source.active_offer?.delivery_state === 'enqueued';
  });
  return { ctx, ws, thread, ref: commentRef(ctx.hub, 'workspace', 'source') };
}
test('fresh send loses authority if its linked thread is handed off during the guard source lookup', { timeout: 10000 }, async t => {
  const { ctx, ws, thread, ref } = await linkedComment(t);
  const beforeAdmission = ctx.fake.hold('Issues');
  const reply = commentRoute(ctx, { calling_session: thread.active_lead, action: 'reply', ref, body: 'Synthetic reply' });
  t.after(() => beforeAdmission.release());
  await beforeAdmission.waitUntilHeld;
  const finalRead = ctx.fake.hold('Comments');
  t.after(() => finalRead.release());
  beforeAdmission.release();
  await finalRead.waitUntilHeld;
  const claim = ctx.hub.linearComments.store.data.workspaces.workspace.comments.source.claim;
  assert.ok(claim, 'write guard lookup must take place after reservation');
  const changed = await ctx.hub.thread(thread.id);
  changed.handed_off = { at: ctx.iso() };
  await ctx.hub.save(changed);
  finalRead.release();
  assert.equal((await reply).status, 200);
  await until(() => ws.writes.entries.some(e => e.id === claim.outgoing_id && e.status === 'settled'));
  assert.equal(ctx.fake.requests('CreateComment').length, 0, 'former lead must send zero mutations');
});
test('an additional current project link removes sole ownership of an existing offer', { timeout: 10000 }, async t => {
  const { ctx, thread, ref } = await linkedComment(t);
  await ctx.hub.linear.projects.saveSetup({ machine: 'hub', path: '/other' }, 'invented-client');
  await ctx.hub.linear.projects.move({ machine: 'hub', path: '/other' }, { from: null, to: 'workspace', waiting: 0 });
  const other = makeThread({ id: 't-other', project: '/other', ready: false });
  await ctx.hub.save(other);
  await seedBoardProject(ctx.hub, { project: '/other', links: { [other.id]: { issue_id: 'issue-1', round: 1 } } });
  const result = await commentRoute(ctx, { calling_session: thread.active_lead, action: 'read', ref });
  assert.equal(result.status, 409);
  await until(async () => {
    await ctx.hub.linearComments.tick();
    return ctx.hub.linearComments.store.data.workspaces.workspace.comments.source.hold_reason === 'competing-links';
  });
  assert.equal(commentRef(ctx.hub, 'workspace', 'source'), null);
});
test('a failed routing save leaves the mention eligible for redelivery', { timeout: 10000 }, async t => {
  const { ctx, ws } = await linkedComment(t);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await ctx.hub.save(makeThread({ id: 't-project-lead', projectLead: true, ready: false }));
  seedNotification(ctx.fake, { id: 'late-tag', commentId: 'source', createdAt: ctx.iso(1000) });
  const store = ctx.hub.linearComments.store;
  const original = ctx.hub.state.queued.bind(ctx.hub.state);
  ctx.hub.state.queued = (file, fn) => file === store.file
    ? Promise.reject(Object.assign(new Error('synthetic I/O error'), { code: 'EIO' }))
    : original(file, fn);
  try {
    assert.equal((await pollNotifications(ctx, ws)).ready, false);
    assert.equal(store.data.workspaces.workspace.mentions.source, undefined);
    assert.equal(store.data.workspaces.workspace.comments.source.owner.role, 'thread');
  } finally {
    ctx.hub.state.queued = original;
  }
  assert.equal((await pollNotifications(ctx, ws)).ready, true);
  await until(async () => {
    await ctx.hub.linearComments.tick();
    return store.data.workspaces.workspace.comments.source.owner?.role === 'project';
  });
});

test('polling cannot release a reply reservation during write queue admission', { timeout: 10000 }, async t => {
  const { ctx, ws, thread, ref } = await linkedComment(t);
  let release, reached;
  const held = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { reached = resolve; });
  const original = ctx.hub.state.queued.bind(ctx.hub.state);
  ctx.hub.state.queued = (file, fn) => {
    if (file === ws.writes.file) return original(file, async () => { reached(); await held; return fn(); });
    return original(file, fn);
  };
  t.after(release);
  const reply = commentRoute(ctx, { calling_session: thread.active_lead, action: 'reply', ref, body: 'Synthetic reply' });
  await waiting;
  const reserved = ctx.hub.linearComments.store.data.workspaces.workspace.comments.source.claim;
  assert.ok(reserved);
  await ctx.hub.linearComments.tick();
  const active = ctx.hub.linearComments.store.data.workspaces.workspace.comments.source.claim;
  ctx.hub.state.queued = original;
  release();
  assert.equal((await reply).status, 200);
  await until(() => ws.writes.entries.some(e => e.id === reserved.outgoing_id && e.status === 'settled'));
  assert.equal(ctx.fake.requests('CreateComment').length, 1, 'acknowledged reply must reach fake Linear');
  assert.equal(active?.claim_id, reserved.claim_id, 'poller must preserve the live reservation');
});
test('a scoped comment read in a later user turn does not publish its body in tool steps', { timeout: 10000 }, async t => {
  const { ctx, thread, ref } = await linkedComment(t);
  const sensitive = 'Synthetic body only available through the scoped read';
  ctx.fake.data.comments.find(comment => comment.id === 'source').body = sensitive;
  const result = await commentRoute(ctx, { calling_session: thread.active_lead, action: 'read', ref });
  assert.equal(result.status, 200);
  assert.equal(result.body.comment.body, sensitive);
  const row = payload => ({ type: 'response_item', payload });
  const turn = (id, text) => [
    { type: 'turn_context', payload: { turn_id: id } },
    row({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] }),
  ];
  const raw = [
    ...turn('private', delivery.noticeText(ref)),
    ...turn('visible', 'Please check whether the issue needs an answer.'),
    row({ type: 'function_call', name: 'wheelchair_linear_comment', arguments: JSON.stringify({ action: 'read', ref }), call_id: 'read-1' }),
    row({ type: 'function_call_output', call_id: 'read-1', output: JSON.stringify(result.body) }),
    row({ type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'node viewer/app/wc.js linear-comment read --ref ' + ref }), call_id: 'read-2' }),
    row({ type: 'function_call_output', call_id: 'read-2', output: JSON.stringify(result.body) }),
  ].map(entry => JSON.stringify(entry)).join('\n') + '\n';
  const items = chat.transcriptItems('codex', raw, thread, thread.active_lead);
  const conf = await settings.load(ctx.hub);
  const shown = chat.assembleChatFromDeps(ctx.hub, {
    thread, items, settings: { ...conf, tool_steps: 'show' }, isSpecial: false, notices: [],
  }, { frozen: false });
  const publicChat = JSON.stringify(shown);
  assert.ok(!publicChat.includes(sensitive), 'public chat must omit the comment body');
  assert.ok(!publicChat.includes(ref), 'public chat must omit the opaque reference');
});
test('all generated opaque references are valid for private enqueue and the lead action route', { timeout: 10000 }, async t => {
  const { ctx, thread } = await linkedComment(t);
  const result = await ctx.hub.linearComments.store.mutate(tx => {
    const comment = tx.workspace('workspace').comments.source;
    const offer = comment.active_offer;
    const original = tx.data.refs[offer.ref];
    tx.dropRefsFor('workspace', 'source');
    // 0xff makes the underlying base64url token start with an underscore.
    const entropy = t.mock.method(crypto, 'randomBytes', size => Buffer.alloc(size, 0xff));
    let ref;
    try { ref = tx.issueRef(original); } finally { entropy.mock.restore(); }
    assert.match(ref, /^[A-Za-z0-9]/);
    offer.ref = ref;
    offer.delivery_state = 'pending';
    return { id: offer.offer_id, ref };
  });
  const { id, ref } = result.result;
  const enqueue = await ctx.hub.linearComments.deliverOffer('workspace', 'source', id, { force: true });
  const read = await commentRoute(ctx, { calling_session: thread.active_lead, action: 'read', ref });
  assert.deepEqual({ enqueued: enqueue.ok, status: read.status }, { enqueued: true, status: 200 });
});
test('a saved late mention invalidates a queued thread reply before dispatch', { timeout: 10000 }, async t => {
  const { ctx, ws, thread, ref } = await linkedComment(t);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await ctx.hub.save(makeThread({ id: 't-pl', projectLead: true, ready: false }));
  ws.writes.holdUntil = ctx.now() + 5000;
  const reply = await commentRoute(ctx, { calling_session: thread.active_lead, action: 'reply', ref, body: 'Pending thread answer' });
  assert.equal(reply.status, 200);
  seedNotification(ctx.fake, { id: 'late-confirmation', commentId: 'source', createdAt: ctx.iso(1000) });
  assert.equal((await pollNotifications(ctx, ws)).ready, true);
  const rec = ctx.hub.linearComments.store.data.workspaces.workspace.comments.source;
  assert.equal(rec.owner, null, 'mention and ownership revocation are committed together');
  assert.equal(rec.active_offer, null);
  await ws.writes.tick();
  await until(() => ws.writes.entries.some(e => e.id === reply.body.id && e.status === 'settled'));
  assert.equal(ctx.fake.requests('CreateComment').length, 0);
});

test('a verified mention stays pending while a project-lead live restart is pending', { timeout: 10000 }, async t => {
  const ctx = await setupComments(t);
  await connectWorkspace(ctx);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const lead = makeThread({ id: 't-stopping', projectLead: true, live: true, ready: false });
  lead._live_restart = { attempt_id: 'fixture-restart', expected_lead: lead.active_lead, state: 'pending', phase: 'preparing' };
  await ctx.hub.save(lead);
  await seedBoardProject(ctx.hub, {});
  seedFakeIssue(ctx.fake, { updatedAt: ctx.iso() });
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);
  const at = ctx.iso(1000);
  seedNotification(ctx.fake, { id: 'n-stopping', commentId: 'source', createdAt: at });
  seedFakeComment(ctx.fake, { id: 'source', createdAt: at, updatedAt: at });
  await pollNotifications(ctx, ws);
  await pollChanges(ctx, ws);
  await until(() => ['held', 'offered'].includes(ctx.hub.linearComments.store.data.workspaces.workspace?.comments.source?.status));
  assert.equal(ctx.hub.linearComments.store.data.workspaces.workspace.comments.source.status, 'held');
});

test('two live workspaces use their own viewer, offers, and cursors across both feed orders', { timeout: 10000 }, async t => {
  const ctx = await setupComments(t);
  await connectWorkspace(ctx);
  const otherProject = { machine: 'hub', path: '/other' };
  const alternate = ctx.fake.workspace({ id: 'workspace-2', name: 'Alternate', clientId: 'other-client', person: { id: 'person-2', name: 'Alternate viewer' } });
  await connectWorkspace(ctx, { project: otherProject, clientId: 'other-client', approveIn: alternate });
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const mainLead = makeThread({ id: 't-main-pl', projectLead: true, ready: false });
  const alternateLead = makeThread({ id: 't-alt-pl', project: '/other', projectLead: true, ready: false });
  await ctx.hub.save(mainLead);
  await ctx.hub.save(alternateLead);
  await seedBoardProject(ctx.hub, {});
  await seedBoardProject(ctx.hub, { project: otherProject.path, workspaceId: 'workspace-2', personId: 'person-2' });
  seedFakeIssue(ctx.fake, { updatedAt: ctx.iso() });
  seedFakeIssue(alternate, { updatedAt: ctx.iso() });
  const main = ctx.hub.linear.items.get('workspace');
  const second = ctx.hub.linear.items.get('workspace-2');
  await initRealFeeds(ctx, main);
  await initRealFeeds(ctx, second);
  const liveAt = ctx.iso(1000);
  seedNotification(ctx.fake, { id: 'main-notice', commentId: 'shared-source', personId: 'person', createdAt: liveAt });
  await pollNotifications(ctx, main);
  seedFakeComment(ctx.fake, { id: 'shared-source', body: 'main workspace comment', createdAt: liveAt, updatedAt: liveAt });
  seedFakeComment(alternate, { id: 'shared-source', body: 'alternate workspace comment', createdAt: liveAt, updatedAt: liveAt });
  seedFakeComment(alternate, { id: 'plain', body: '@Alternate viewer typed', createdAt: liveAt, updatedAt: liveAt });
  seedFakeComment(alternate, { id: 'wrong', body: '@Another viewer', createdAt: liveAt, updatedAt: liveAt });
  await pollChanges(ctx, main);
  await pollChanges(ctx, second);
  await until(() => Boolean(commentRef(ctx.hub, 'workspace', 'shared-source')));
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces['workspace-2']?.comments?.wrong));
  await pollNotifications(ctx, second);
  await pollNotifications(ctx, second);
  await until(async () => {
    await ctx.hub.linearComments.tick();
    return ctx.hub.linearComments.store.data.workspaces['workspace-2'].comments['shared-source'].status === 'left-in-linear';
  });
  assert.equal(commentRef(ctx.hub, 'workspace-2', 'shared-source'), null);
  seedNotification(alternate, { id: 'wrong-notice', commentId: 'wrong', personId: 'person', createdAt: liveAt });
  seedNotification(alternate, { id: 'alt-notice', commentId: 'shared-source', personId: 'person-2', createdAt: liveAt });
  await pollNotifications(ctx, second);
  await pollNotifications(ctx, second);
  await ctx.hub.linearComments.tick();
  await until(() => Boolean(commentRef(ctx.hub, 'workspace-2', 'shared-source')));
  const first = commentRef(ctx.hub, 'workspace', 'shared-source');
  const last = commentRef(ctx.hub, 'workspace-2', 'shared-source');
  assert.notEqual(first, last);
  assert.equal(commentRef(ctx.hub, 'workspace-2', 'plain'), null);
  assert.equal(commentRef(ctx.hub, 'workspace-2', 'wrong'), null);
  assert.equal((await commentRoute(ctx, { calling_session: mainLead.active_lead, action: 'read', ref: last })).status, 403);
  assert.equal((await commentRoute(ctx, { calling_session: mainLead.active_lead, action: 'read', ref: first })).body.comment.body, 'main workspace comment');
  assert.equal((await commentRoute(ctx, { calling_session: alternateLead.active_lead, action: 'read', ref: last })).body.comment.body, 'alternate workspace comment');
  for (const fake of [ctx.fake, alternate]) {
    assert.ok(fake.requests('MentionNotifications').every(call => call.body.query.startsWith('query MentionNotifications')));
    assert.equal(fake.requests('CreateComment').length, 0);
  }
});
test('handoff and lost response leave exactly one posted reply after restart and source deletion', { timeout: 10000 }, async t => {
  const ctx = await setupComments(t);
  await connectWorkspace(ctx);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const linked = makeThread({ id: 'linked', ready: false });
  const lead = makeThread({ id: 'project-lead', projectLead: true, ready: false });
  await ctx.hub.save(linked);
  await ctx.hub.save(lead);
  await seedBoardProject(ctx.hub, { links: { [linked.id]: { issue_id: 'issue-1', round: 1 } } });
  seedFakeIssue(ctx.fake, { updatedAt: ctx.iso() });
  const ws = ctx.hub.linear.items.get('workspace');
  await initRealFeeds(ctx, ws);
  const at = ctx.iso(1000);
  seedNotification(ctx.fake, { id: 'routed', commentId: 'source', createdAt: at });
  seedFakeComment(ctx.fake, { id: 'source', createdAt: at, updatedAt: at });
  await pollNotifications(ctx, ws);
  await pollChanges(ctx, ws);
  await until(() => Boolean(commentRef(ctx.hub, 'workspace', 'source')));
  const oldRef = commentRef(ctx.hub, 'workspace', 'source');
  const first = await commentRoute(ctx, { calling_session: lead.active_lead, action: 'handoff', ref: oldRef });
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const ref = commentRef(ctx.hub, 'workspace', 'source');
  assert.notEqual(oldRef, ref);
  assert.equal((await commentRoute(ctx, { calling_session: lead.active_lead, action: 'reply', ref: oldRef, body: 'former lead' })).status, 404);
  ctx.fake.dropReplyAfterApplying('CreateComment');
  const inputs = { calling_session: linked.active_lead, action: 'reply', ref, body: 'synthetic answer' };
  const both = await Promise.all([commentRoute(ctx, inputs), commentRoute(ctx, inputs)]);
  assert.deepEqual(both.map(result => result.status).sort(), [200, 409]);
  const id = both.find(result => result.status === 200).body.id;
  await until(() => ws.writes.entries.some(entry => entry.id === id && entry.status === 'uncertain'));
  ctx.fake.data.comments = ctx.fake.data.comments.filter(item => item.id !== 'source');
  await ctx.hub.close();
  const restarted = await startHubOn(t, ctx.dir, ctx.fake, ctx.now);
  const current = restarted.linear.items.get('workspace');
  ctx.advance(180000);
  await current.writes.tick();
  await until(() => restarted.linearComments.store.data.workspaces.workspace.comments.source.status === 'posted');
  assert.equal(restarted.linearComments.store.data.workspaces.workspace.comments.source.posted_id, id);
  assert.deepEqual(ctx.fake.requests('CreateComment').map(call => call.body.variables.input.id), [id]);
});

test('comment activation skips overlapped history and retains its boundary after restart', async t => {
  const ctx = await setupComments(t);
  await connectWorkspace(ctx);
  const oldTime = ctx.iso(-86400000);
  seedFakeIssue(ctx.fake, { updatedAt: oldTime });
  seedFakeComment(ctx.fake, { id: 'historical', createdAt: oldTime, updatedAt: oldTime });
  const thread = makeThread({ id: 'baseline-owner', ready: false });
  await ctx.hub.save(thread);
  await seedBoardProject(ctx.hub, { links: { [thread.id]: { issue_id: 'issue-1', round: 1 } } });

  const ws = ctx.hub.linear.items.get('workspace');
  const commentWatcher = changes => changes.data.watchers.find(w => w.name === 'comments');
  await ctx.hub.linearComments.syncWatchers();
  await ws.changes.join(await settings.load(ctx.hub));
  const boundary = commentWatcher(ws.changes).comments_since;
  assert.equal(boundary, ctx.iso());
  await pollChanges(ctx, ws);
  assert.equal(ws.changes.data.positions.comment, oldTime);
  await pollNotifications(ctx, ws);
  await ctx.hub.close();

  const at = ctx.iso();
  seedFakeComment(ctx.fake, { id: 'fresh', createdAt: at, updatedAt: at });
  ctx.advance(60000);
  const hub = await startHubOn(t, ctx.dir, ctx.fake, ctx.now);
  const restarted = hub.linear.items.get('workspace');
  const resumed = { ...ctx, hub };
  await restarted.changes.join(await settings.load(hub));
  assert.equal(commentWatcher(restarted.changes).comments_since, boundary);
  await pollChanges(resumed, restarted);
  await until(() => Boolean(hub.linearComments.store.data.workspaces.workspace?.comments.fresh));
  await pollNotifications(resumed, restarted);
  await pollNotifications(resumed, restarted);
  await until(async () => {
    await hub.linearComments.tick();
    return Boolean(commentRef(hub, 'workspace', 'fresh'));
  });
  assert.equal(hub.linearComments.store.data.workspaces.workspace.comments.historical, undefined);
  assert.equal(commentRef(hub, 'workspace', 'historical'), null);
});

test('initial comment catch-up covers the saved boundary only for the new routing watcher', async t => {
  const ctx = await setupComments(t);
  await connectWorkspace(ctx);
  const old = ctx.iso(-86400000);
  seedFakeIssue(ctx.fake, { updatedAt: old });
  seedFakeComment(ctx.fake, { id: 'old', createdAt: old, updatedAt: old });
  const thread = makeThread({ id: 'delayed-owner', ready: false });
  await ctx.hub.save(thread);
  await seedBoardProject(ctx.hub, { links: { [thread.id]: { issue_id: 'issue-1', round: 1 } } });
  const ws = ctx.hub.linear.items.get('workspace');
  await ctx.hub.linearComments.syncWatchers();
  await ws.changes.join(await settings.load(ctx.hub));
  const routed = changes => changes.data.watchers.find(w => w.name === 'comments');
  const boundary = routed(ws.changes).comments_since;
  assert.equal(ws.changes.data.positions, null);
  await ctx.hub.close();

  ctx.advance(60000);
  const earlier = ctx.iso();
  seedFakeComment(ctx.fake, { id: 'earlier', createdAt: earlier, updatedAt: earlier });
  ctx.advance(180000);
  const later = ctx.iso();
  seedFakeComment(ctx.fake, { id: 'later', createdAt: later, updatedAt: later });

  ctx.fake.fail('ChangedComments', {
    status: 503, times: 20, match: args => args.filter?.updatedAt?.gte === boundary,
  });
  const hub = await startHubOn(t, ctx.dir, ctx.fake, ctx.now);
  const resumed = { ...ctx, hub };
  const current = hub.linear.items.get('workspace');
  await current.ticking;
  const sharedEvents = [];
  await hub.linear.watch({ machine: 'hub', project: '/project', name: 'generic' }, event => {
    if (event.kind === 'comment') sharedEvents.push(event.record.id);
  });
  await current.changes.join(await settings.load(hub));
  assert.equal(routed(current.changes).comments_since, boundary);
  await pollNotifications(resumed, current);
  await pollChanges(resumed, current);
  assert.equal(current.changes.data.positions.comment, later);

  await pollChanges(resumed, current);
  assert.equal(routed(current.changes).comments_caught_up, undefined);
  await until(() => sharedEvents.includes('later'));
  assert.deepEqual(sharedEvents, ['later']);
  assert.equal(commentRef(hub, 'workspace', 'later'), null);
  ctx.fake.fail('ChangedComments', { times: 0 });
  await pollChanges(resumed, current);
  assert.equal(routed(current.changes).comments_caught_up, true);
  await until(() => Boolean(hub.linearComments.store.data.workspaces.workspace?.comments.later));
  await pollNotifications(resumed, current);
  await pollNotifications(resumed, current);
  await until(async () => {
    await hub.linearComments.tick();
    return Boolean(commentRef(hub, 'workspace', 'later'));
  });
  assert.ok(commentRef(hub, 'workspace', 'earlier'));
  assert.equal(commentRef(hub, 'workspace', 'old'), null);
  assert.deepEqual(sharedEvents, ['later']);
});

test('a new round revokes the old issue link before reading or dispatching a comment', async t => {
  const { ctx, ws, thread, ref } = await linkedComment(t);
  ws.writes.holdUntil = ctx.now() + 600000;
  const reply = await commentRoute(ctx, { calling_session: thread.active_lead, action: 'reply', ref, body: 'Round one draft' });
  assert.equal(reply.status, 200);
  await ctx.hub.withThread(thread.id, async () => {
    const updated = await ctx.hub.thread(thread.id);
    updated.round = { n: 2, started_at: ctx.iso() };
    await ctx.hub.save(updated);
  });

  const stale = await commentRoute(ctx, { calling_session: thread.active_lead, action: 'read', ref });
  assert.equal(stale.status, 409);
  ws.writes.holdUntil = 0;
  await ws.writes.tick();
  await until(() => ws.writes.entries.some(entry => entry.id === reply.body.id && entry.status === 'settled'));
  assert.equal(ctx.fake.requests('CreateComment').length, 0);

  const at = ctx.iso();
  seedFakeComment(ctx.fake, { id: 'old-link-comment', createdAt: at, updatedAt: at });
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace.comments['old-link-comment']));
  await pollNotifications(ctx, ws);
  await pollNotifications(ctx, ws);
  await until(async () => {
    await ctx.hub.linearComments.tick();
    return ctx.hub.linearComments.store.data.workspaces.workspace.comments['old-link-comment'].status === 'left-in-linear';
  });
  assert.equal(commentRef(ctx.hub, 'workspace', 'old-link-comment'), null);

  await seedBoardProject(ctx.hub, { links: { [thread.id]: { issue_id: 'round-two-issue', round: 2 } } });
  const nextAt = ctx.iso();
  seedFakeIssue(ctx.fake, { id: 'round-two-issue', updatedAt: nextAt });
  seedFakeComment(ctx.fake, { id: 'current-link-comment', issueId: 'round-two-issue', createdAt: nextAt, updatedAt: nextAt });
  await pollChanges(ctx, ws);
  await until(() => Boolean(ctx.hub.linearComments.store.data.workspaces.workspace.comments['current-link-comment']));
  await pollNotifications(ctx, ws);
  await pollNotifications(ctx, ws);
  await until(async () => {
    await ctx.hub.linearComments.tick();
    return ctx.hub.linearComments.store.data.workspaces.workspace.comments['current-link-comment'].active_offer?.delivery_state === 'enqueued';
  });
  const current = commentRef(ctx.hub, 'workspace', 'current-link-comment');
  assert.equal((await commentRoute(ctx, { calling_session: thread.active_lead, action: 'read', ref: current })).status, 200);
});

test('queued Linear notifications do not block exporting a stopped lead', () => {
  const { quietReason } = require('../app/handoff');
  const hub = { uploadsInFlight: new Map() };
  const lead = { name: 'lead', role: 'lead', live: false, queue: [{ source: 'linear-comment', linear_comment_ref: 'private-ref' }] };
  const thread = { id: 't-owner', sessions: [lead], cards: [], asides: [] };
  assert.equal(quietReason(hub, thread), null);

  lead.queue.push({ source: 'user', text: 'Pending request' });
  assert.equal(quietReason(hub, thread), 'The lead is busy');
});
