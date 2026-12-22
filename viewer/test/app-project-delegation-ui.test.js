'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, sharedSetup } = require('./helpers/app.js');
const { setup, close } = sharedSetup();
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const routes = require('../app/routes.js');
const { chat } = require('../app/chat.js');
const { ChatResponseCache, conditionalChat, decorateChatResult } = require('../app/chat-cache.js');
const projectFollow = require('../app/project-follow.js');
const projectDelegation = require('../app/project-delegation.js');

const PROJECT = '/tmp/delegation-ui-project';
const OTHER_PROJECT = '/tmp/delegation-ui-other-project';

async function seedThread(c, fields = {}) {
  const record = {
    ...emptyThread({ machine: 'hub', project: PROJECT }),
    sessions: [{
      name: `wc-src-lead-${Math.random().toString(36).slice(2, 7)}`,
      role: 'lead',
      live: true,
      status: 'running',
      ready: true,
      created_at: '2026-12-14T00:00:00.000Z',
    }],
    ...fields,
  };
  const dir = path.join(c.state, 'threads');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${record.id}.json`), JSON.stringify(record));
  return record;
}

async function createProjectLead(c, machine = 'hub', projectPath = PROJECT) {
  assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on', assistant: 'off' } })).status, 200);
  const res = await api(c, '/project-leads', { method: 'POST', body: { machine, path: projectPath } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.thread;
}

async function makeHubFromSetup(c) {
  const stateDir = await makeDir('project-delegation-ui-hub-');
  await fs.mkdir(path.join(stateDir, 'threads'), { recursive: true });
  for (const name of ['machines.json', 'settings.json']) {
    await fs.copyFile(path.join(c.state, name), path.join(stateDir, name)).catch(() => {});
  }
  for (const name of await fs.readdir(path.join(c.state, 'threads'))) {
    await fs.copyFile(path.join(c.state, 'threads', name), path.join(stateDir, 'threads', name));
  }
  const hub = new Hub({ stateDir });
  await hub.init();
  return { hub, stateDir };
}

async function routeCall(hub, method, urlPath, body) {
  let statusCode = 200;
  let payload = null;
  const response = {
    getHeader() { return undefined; },
    setHeader() {},
    writeHead(code) { statusCode = code; },
    end(raw) { payload = raw ? JSON.parse(raw) : null; },
  };
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const request = {
    method,
    url: `/wheelchair/api${urlPath}`,
    headers: { 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() { for (const chunk of chunks) yield chunk; },
  };
  try {
    await routes.handle(hub, request, response, new URL(`http://127.0.0.1/wheelchair/api${urlPath}`), false);
  } catch (error) {
    return { status: error.status || 500, body: { error: error.message } };
  }
  return { status: statusCode, body: payload };
}

test('1. GET /threads/:id/project-lead-follows carries delegation only while active', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const srcActive = await seedThread(c, { title: 'Active Delegated Thread' });
  const srcPlain = await seedThread(c, { title: 'Plain Followed Thread' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectDelegation.delegate(hub, pl, srcActive.id, {
    target_finish: 'pr_built',
    boundary_note: 'Ask before pushing',
    nowIso: '2026-12-14T01:00:00.000Z',
  });
  await projectFollow.follow(hub, pl, srcPlain.id);

  const res1 = await routeCall(hub, 'GET', `/threads/${pl}/project-lead-follows`);
  assert.equal(res1.status, 200, JSON.stringify(res1.body));
  const rowActive = res1.body.follows.find((f) => f.id === srcActive.id);
  const rowPlain = res1.body.follows.find((f) => f.id === srcPlain.id);
  assert.ok(rowActive);
  assert.ok(rowPlain);
  assert.equal(rowPlain.delegation, null);
  assert.equal(rowActive.delegation.status, 'active');
  assert.equal(rowActive.delegation.target_finish, 'pr_built');
  assert.equal(rowActive.delegation.target_finish_label, 'Built PR');
  assert.equal(rowActive.delegation.boundary_note, 'Ask before pushing');
  assert.equal(rowActive.delegation.origin, 'chat');
  assert.ok(rowActive.delegation.delegation_id);

  await projectDelegation.stopFromUi(hub, pl, srcActive.id);

  const res2 = await routeCall(hub, 'GET', `/threads/${pl}/project-lead-follows`);
  assert.equal(res2.status, 200);
  const rowAfterStop = res2.body.follows.find((f) => f.id === srcActive.id);
  assert.ok(rowAfterStop);
  assert.equal(rowAfterStop.delegation, null);
});

test('2. POST /threads/:id/project-lead-delegation/stop works from project-lead and target thread, is idempotent, and refuses cross-project or unknown threads', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src1 = await seedThread(c, { title: 'Target One' });
  const src2 = await seedThread(c, { title: 'Target Two' });
  const other = await seedThread(c, { title: 'Other Project Thread', project: OTHER_PROJECT });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectDelegation.delegate(hub, pl, src1.id, { target_finish: 'plan_ready' });
  await projectDelegation.delegate(hub, pl, src2.id, { target_finish: 'pr_built' });

  // Stop from project-lead thread
  const stopPl = await routeCall(hub, 'POST', `/threads/${pl}/project-lead-delegation/stop`, { thread: src1.id });
  assert.equal(stopPl.status, 200, JSON.stringify(stopPl.body));
  assert.equal(stopPl.body.ok, true);
  assert.equal(stopPl.body.already_stopped, false);
  assert.equal(stopPl.body.delegation.status, 'stopped');
  assert.equal(stopPl.body.delegation.end_reason, 'user_stop');

  // Idempotent second call from project-lead thread
  const stopPlAgain = await routeCall(hub, 'POST', `/threads/${pl}/project-lead-delegation/stop`, { thread: src1.id });
  assert.equal(stopPlAgain.status, 200);
  assert.equal(stopPlAgain.body.ok, true);
  assert.equal(stopPlAgain.body.already_stopped, true);

  // Stop from target thread
  const stopTarget = await routeCall(hub, 'POST', `/threads/${src2.id}/project-lead-delegation/stop`, {});
  assert.equal(stopTarget.status, 200);
  assert.equal(stopTarget.body.ok, true);
  assert.equal(stopTarget.body.already_stopped, false);
  assert.equal(stopTarget.body.delegation.status, 'stopped');
  assert.equal(stopTarget.body.delegation.end_reason, 'user_stop');

  // Idempotent second call from target thread
  const stopTargetAgain = await routeCall(hub, 'POST', `/threads/${src2.id}/project-lead-delegation/stop`, {});
  assert.equal(stopTargetAgain.status, 200);
  assert.equal(stopTargetAgain.body.ok, true);
  assert.equal(stopTargetAgain.body.already_stopped, true);

  // Cross-project and unknown thread refused
  const crossRes = await routeCall(hub, 'POST', `/threads/${pl}/project-lead-delegation/stop`, { thread: other.id });
  assert.equal(crossRes.status, 403);
  const unknownRes = await routeCall(hub, 'POST', `/threads/${pl}/project-lead-delegation/stop`, { thread: 'nonexistent-thread-id' });
  assert.equal(unknownRes.status, 404);
  const unknownRoute = await routeCall(hub, 'POST', '/threads/nonexistent-thread-id/project-lead-delegation/stop', {});
  assert.equal(unknownRoute.status, 404);
});

test('3. /chat carries project_lead_delegation on ordinary threads and projected notices on project-lead threads', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Feature Header Fix' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const before = await chat(hub, src.id);
  assert.equal(before.thread.project_lead_delegation, null);

  await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'pr_built',
    boundary_note: 'Keep existing breakpoint',
    nowIso: '2026-12-14T02:00:00.000Z',
  });

  const activeChat = await chat(hub, src.id);
  assert.equal(activeChat.thread.project_lead_delegation.project_lead_thread_id, pl);
  assert.equal(activeChat.thread.project_lead_delegation.status, 'active');
  assert.equal(activeChat.thread.project_lead_delegation.target_finish_label, 'Built PR');
  assert.equal(activeChat.thread.project_lead_delegation.boundary_note, 'Keep existing breakpoint');

  await projectDelegation.stop(hub, pl, src.id, {
    reason: 'finish_reached',
    summary: 'Opened PR #42 and verified all checks pass.',
    nowIso: '2026-12-14T03:00:00.000Z',
  });

  const afterStop = await chat(hub, src.id);
  assert.equal(afterStop.thread.project_lead_delegation, null);

  const plChat = await chat(hub, pl);
  assert.equal(plChat.thread._project_lead_notices, undefined);
  assert.equal(plChat.thread._project_delegations, undefined);
  const notice = plChat.items.find((item) => item.type === 'notice' && item.kind === 'delegation_finished');
  assert.ok(notice);
  assert.equal(notice.thread, src.id);
  assert.equal(notice.title, 'Feature Header Fix');
  assert.equal(notice.target_finish_label, 'Built PR');
  assert.equal(notice.summary, 'Opened PR #42 and verified all checks pass.');
  assert.match(notice.text, /^Finished: Feature Header Fix — Built PR$/);
});

test('4. cached /chat is invalidated (no 304) after activate, edit, Stop, and retirement', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Cache Invalidation Thread', sessions: [] });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.save(await hub.thread(src.id));
  const cache = new ChatResponseCache();

  // Seed initial cached entry (no delegation)
  const r0 = await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, includeResult: true });
  assert.equal(r0.status, 200);
  assert.equal(r0.result.thread.project_lead_delegation, null);
  assert.equal((await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, ifNoneMatch: r0.etag })).status, 304);

  // Activate delegation -> invalidates cache (200, not 304)
  await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'plan_ready',
    nowIso: '2026-12-14T04:00:00.000Z',
  });
  const rActivate = await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, ifNoneMatch: r0.etag, includeResult: true });
  assert.equal(rActivate.status, 200);
  assert.equal(rActivate.result.thread.project_lead_delegation.target_finish_label, 'Plan ready for review');
  assert.equal((await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, ifNoneMatch: rActivate.etag })).status, 304);

  // Edit active delegation -> invalidates cache (200, not 304)
  await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'pr_built',
    boundary_note: 'No force push',
    nowIso: '2026-12-14T04:05:00.000Z',
  });
  const rEdit = await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, ifNoneMatch: rActivate.etag, includeResult: true });
  assert.equal(rEdit.status, 200);
  assert.equal(rEdit.result.thread.project_lead_delegation.target_finish_label, 'Built PR');
  assert.equal((await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, ifNoneMatch: rEdit.etag })).status, 304);

  // Stop delegation -> invalidates cache (200, not 304)
  await projectDelegation.stopFromUi(hub, pl, src.id);
  const rStop = await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, ifNoneMatch: rEdit.etag, includeResult: true });
  assert.equal(rStop.status, 200);
  assert.equal(rStop.result.thread.project_lead_delegation, null);

  // Re-activate, seed 304, then retire via unfollow -> invalidates cache (200, not 304)
  await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'merged_done',
    nowIso: '2026-12-14T04:10:00.000Z',
  });
  const rReactivate = await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, includeResult: true });
  assert.equal(rReactivate.status, 200);
  assert.equal((await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, ifNoneMatch: rReactivate.etag })).status, 304);

  await projectFollow.unfollow(hub, pl, src.id);
  const rRetire = await conditionalChat(hub, src.id, { cache, decorate: decorateChatResult, ifNoneMatch: rReactivate.etag, includeResult: true });
  assert.equal(rRetire.status, 200);
  assert.equal(rRetire.result.thread.project_lead_delegation, null);
});

test('5. GET /threads?view=list carries driven_by_project_lead and project_lead_handoffs only while active, without private fields', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src1 = await seedThread(c, { title: 'Target one' });
  const src2 = await seedThread(c, { title: 'Target two' });
  const src3 = await seedThread(c, { title: 'Plain follow' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);

  await projectFollow.follow(hub, pl, src1.id, { nowIso: '2026-12-14T05:00:00.000Z' });
  await projectFollow.follow(hub, pl, src2.id, { nowIso: '2026-12-14T05:01:00.000Z' });
  await projectFollow.follow(hub, pl, src3.id, { nowIso: '2026-12-14T05:02:00.000Z' });

  // Warm the polling cache before activating delegation.
  const before = await routeCall(hub, 'GET', '/threads?view=list');
  assert.equal(before.status, 200);
  const beforeSrc1 = before.body.threads.find((row) => row.id === src1.id);
  const beforePl = before.body.threads.find((row) => row.id === pl);
  assert.equal(Object.hasOwn(beforeSrc1, 'driven_by_project_lead'), false);
  assert.equal(Object.hasOwn(beforePl, 'project_lead_handoffs'), false);

  const del = await projectDelegation.delegate(hub, pl, src1.id, {
    target_finish: 'pr_built',
    boundary_note: 'Ask before pushing',
    nowIso: '2026-12-14T05:03:00.000Z',
  });
  assert.equal(del.ok, true);

  const active = await routeCall(hub, 'GET', '/threads?view=list');
  assert.equal(active.status, 200);
  const activeSrc1 = active.body.threads.find((row) => row.id === src1.id);
  const activeSrc2 = active.body.threads.find((row) => row.id === src2.id);
  const activePl = active.body.threads.find((row) => row.id === pl);
  assert.equal(activeSrc1.driven_by_project_lead, true);
  assert.equal(Object.hasOwn(activeSrc1, 'followed_by_project_lead'), false);
  assert.equal(Object.hasOwn(activeSrc2, 'driven_by_project_lead'), false);
  assert.equal(activeSrc2.followed_by_project_lead, true);
  assert.deepEqual(activePl.project_lead_handoffs, { driving: 1, following: 3 });

  const serialized = JSON.stringify(active.body.threads);
  assert.equal(serialized.includes('"_project_'), false);
  assert.equal(serialized.includes(del.delegation.delegation_id), false);
  assert.equal(serialized.includes('Built PR'), false);
  assert.equal(serialized.includes('Ask before pushing'), false);

  await projectDelegation.stopFromUi(hub, pl, src1.id);
  const afterStop = await routeCall(hub, 'GET', '/threads?view=list');
  assert.equal(afterStop.status, 200);
  const stoppedSrc1 = afterStop.body.threads.find((row) => row.id === src1.id);
  const stoppedPl = afterStop.body.threads.find((row) => row.id === pl);
  assert.equal(Object.hasOwn(stoppedSrc1, 'driven_by_project_lead'), false);
  assert.equal(stoppedSrc1.followed_by_project_lead, true);
  await projectFollow.unfollow(hub, pl, src2.id);
  const unfollowed = (await routeCall(hub, 'GET', '/threads?view=list')).body.threads.find((row) => row.id === src2.id);
  assert.equal(Object.hasOwn(unfollowed, 'followed_by_project_lead'), false);
  assert.equal(Object.hasOwn(stoppedPl, 'project_lead_handoffs'), false);
});

test('6. (R6-1) finish_reached Stop with summary appears once in GET /chat?compact=1 and GET /chat; assistant source notice stays out of compact chat', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Compact Notice Target' });
  const pl = await createProjectLead(c);
  const asst = await seedThread(c, {
    assistant: true,
    project: null,
    title: 'Assistant',
  });
  await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
  const asstSrc = await seedThread(c, {
    title: 'Assistant Notice Source',
    _assistant_notices: [{
      type: 'notice',
      id: 'asst-src-1',
      at: '2026-12-14T02:30:00.000Z',
      text: 'Source thread posted Done',
      title: 'Assistant Notice Source',
      project: '/tmp/project',
    }],
  });
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectDelegation.delegate(hub, pl, src.id, {
    target_finish: 'pr_built',
    nowIso: '2026-12-14T02:00:00.000Z',
  });
  await projectDelegation.stop(hub, pl, src.id, {
    reason: 'finish_reached',
    summary: 'Opened PR #99 and verified all tests pass.',
    nowIso: '2026-12-14T03:00:00.000Z',
  });

  const compactRes = await routeCall(hub, 'GET', `/threads/${pl}/chat?compact=1`);
  assert.equal(compactRes.status, 200);
  const compactNotices = compactRes.body.page.rows.filter((r) => r.item?.type === 'notice' && r.item?.kind === 'delegation_finished');
  assert.equal(compactNotices.length, 1);
  assert.equal(compactNotices[0].item.summary, 'Opened PR #99 and verified all tests pass.');
  assert.equal(compactNotices[0].item.thread, src.id);

  const fullRes = await routeCall(hub, 'GET', `/threads/${pl}/chat`);
  assert.equal(fullRes.status, 200);
  const fullNotices = fullRes.body.items.filter((i) => i.type === 'notice' && i.kind === 'delegation_finished');
  assert.equal(fullNotices.length, 1);
  assert.equal(fullNotices[0].summary, 'Opened PR #99 and verified all tests pass.');

  const asstCompact = await routeCall(hub, 'GET', `/threads/${asst.id}/chat?compact=1`);
  assert.equal(asstCompact.status, 200);
  const asstCompactNotices = asstCompact.body.page.rows.filter((r) => r.item?.type === 'notice' && r.item?.id === 'asst-src-1');
  assert.equal(asstCompactNotices.length, 0);
  void asstSrc;
});

test('7. (R6-3) GET /threads/:id/project-lead-follows lists Driving rows first, keeping follow order within each group, and returns stopped row to plain group', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const f1 = await seedThread(c, { title: 'Plain Follow One' });
  const f2 = await seedThread(c, { title: 'Plain Follow Two' });
  const h1 = await seedThread(c, { title: 'Handoff One' });
  const h2 = await seedThread(c, { title: 'Handoff Two' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await projectFollow.follow(hub, pl, f1.id);
  await projectFollow.follow(hub, pl, f2.id);
  await projectDelegation.delegate(hub, pl, h1.id, {
    target_finish: 'pr_built',
  });
  await projectDelegation.delegate(hub, pl, h2.id, {
    target_finish: 'merged_done',
  });

  const beforeStop = await routeCall(hub, 'GET', `/threads/${pl}/project-lead-follows`);
  assert.equal(beforeStop.status, 200);
  assert.deepEqual(beforeStop.body.follows.map((r) => r.id), [h1.id, h2.id, f1.id, f2.id]);
  assert.equal(beforeStop.body.follows[0].delegation?.status, 'active');
  assert.equal(beforeStop.body.follows[1].delegation?.status, 'active');
  assert.equal(beforeStop.body.follows[2].delegation, null);
  assert.equal(beforeStop.body.follows[3].delegation, null);

  const stopRes = await routeCall(hub, 'POST', `/threads/${pl}/project-lead-delegation/stop`, { thread: h1.id });
  assert.equal(stopRes.status, 200);

  const afterStop = await routeCall(hub, 'GET', `/threads/${pl}/project-lead-follows`);
  assert.equal(afterStop.status, 200);
  assert.deepEqual(afterStop.body.follows.map((r) => r.id), [h2.id, f1.id, f2.id, h1.id]);
  assert.equal(afterStop.body.follows[0].delegation?.status, 'active');
  assert.equal(afterStop.body.follows[3].delegation, null);
});
