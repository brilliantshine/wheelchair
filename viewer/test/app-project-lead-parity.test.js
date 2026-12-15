'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, close, setup } = require('./helpers/app.js');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const projectFollow = require('../app/project-follow.js');
const projectDelegation = require('../app/project-delegation.js');
const projectLeadActions = require('../app/project-lead-actions.js');
const assistantActions = require('../app/assistant-actions.js');
const wc = require('../app/wc.js');

const PROJECT = '/tmp/parity-project';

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
  assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on', assistant: 'on' } })).status, 200);
  const res = await api(c, '/project-leads', { method: 'POST', body: { machine, path: projectPath } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.thread;
}

async function createAssistant(c) {
  const listed = (await api(c, '/threads')).body.threads.find((t) => t.assistant);
  if (listed) return listed.id;
  const res = await api(c, '/assistant', { method: 'POST', body: {} });
  if (res.status === 200 && res.body?.thread?.id) return res.body.thread.id;
  const again = (await api(c, '/threads')).body.threads.find((t) => t.assistant);
  assert.ok(again, 'expected personal assistant thread');
  return again.id;
}

function addReadyLead(record, name = 'wc-pl-lead') {
  record.sessions.push({
    name,
    role: 'lead',
    live: true,
    ready: true,
    status: 'ready',
    machine: record.machine,
    worktree: `/tmp/project-lead-${record.id}`,
    created_at: '2026-12-14T00:00:00.000Z',
  });
}

async function makeHubFromSetup(c) {
  const stateDir = await makeDir('project-lead-parity-hub-');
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

test('1. press start-thread allowed for project-lead with [wc:project-lead] and answered_by, still 400 for personal assistant', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const target = await seedThread(c, {
    cards: [{
      id: 'done-1',
      kind: 'done',
      summary: 'Finished',
      can_do: ['Follow-up A'],
      left_as_is: ['Left B'],
      at: '2026-12-14T01:00:00.000Z',
    }],
  });
  const pl = await createProjectLead(c);
  const asst = await createAssistant(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-1'));
  await hub.updateThread(asst, (doc) => addReadyLead(doc, 'wc-asst-1'));
  hub.call = async () => ({ ok: true });

  await assert.rejects(
    assistantActions.dispatch(hub, {
      action: 'press',
      thread: target.id,
      card: 'done-1',
      press_action: 'start-thread',
      value: 'Follow-up A',
      calling_session: 'wc-asst-1',
    }),
    { status: 400, message: 'start thread requires a row on a visible done card' },
  );

  const res = await projectLeadActions.dispatch(hub, {
    action: 'press',
    thread: target.id,
    card: 'done-1',
    press_action: 'start-thread',
    value: 'Follow-up A',
    calling_session: 'wc-pl-1',
  }, 'hub');
  assert.equal(res.ok, true);

  const updated = await hub.thread(target.id);
  const card = updated.cards.find((item) => item.id === 'done-1');
  assert.equal(card.answered, true);
  assert.equal(card.answered_by, 'project-lead');
  assert.equal(updated._done_row_presses.some((p) => p.card === 'done-1' && p.text === 'Follow-up A'), true);
  const leadQueue = updated.queues[updated.sessions[0].name] || [];
  assert.equal(leadQueue.some((entry) => entry.text.startsWith('[wc:project-lead] [card done-1] start thread about: Follow-up A')), true);
});

test('2. press stop-and-restart on system needs card allowed for project-lead (calls succession.pressRecovery), still 403 for personal assistant', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const target = await seedThread(c, {
    cards: [{
      id: 'needs-rec',
      kind: 'needs',
      system: true,
      reason: 'initialization_recovery',
      text: 'Stuck starting',
      at: '2026-12-14T01:00:00.000Z',
    }],
  });
  const pl = await createProjectLead(c);
  const asst = await createAssistant(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-2'));
  await hub.updateThread(asst, (doc) => addReadyLead(doc, 'wc-asst-2'));

  await assert.rejects(
    assistantActions.dispatch(hub, {
      action: 'press',
      thread: target.id,
      card: 'needs-rec',
      press_action: 'stop-and-restart',
      calling_session: 'wc-asst-2',
    }),
    { status: 403, message: 'Restart needs you' },
  );

  const succession = require('../app/succession.js');
  const orig = succession.pressRecovery;
  let calledWith = null;
  succession.pressRecovery = async (_hub, thread, card) => {
    calledWith = { threadId: thread.id, cardId: card.id };
    return { ok: true, recovered: true };
  };
  t.after(() => { succession.pressRecovery = orig; });

  const res = await projectLeadActions.dispatch(hub, {
    action: 'press',
    thread: target.id,
    card: 'needs-rec',
    press_action: 'stop-and-restart',
    calling_session: 'wc-pl-2',
  }, 'hub');
  assert.equal(res.ok, true);
  assert.deepEqual(calledWith, { threadId: target.id, cardId: 'needs-rec' });
});

test('3. dismiss <t> <c>: only system needs cards (else 403), records answered_by/resolved_by project-lead without advancing target.user_at, preserves refusals', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const initialUserAt = '2026-12-14T00:00:00.000Z';
  const target = await seedThread(c, {
    user_at: initialUserAt,
    cards: [
      { id: 'q-1', kind: 'question', question: 'Q?', options: [{ id: 'a', label: 'A', consequence: 'A' }], at: '2026-12-14T01:00:00.000Z' },
      { id: 'needs-user', kind: 'needs', system: false, text: 'User needs', at: '2026-12-14T01:00:00.000Z' },
      { id: 'needs-init', kind: 'needs', system: true, reason: 'initialization_recovery', init_submit_id: 's1', text: 'Init', at: '2026-12-14T01:00:00.000Z' },
      { id: 'needs-perm', kind: 'needs', system: true, reason: 'permission_prompt', session: 'wc-perm', text: 'Perm', at: '2026-12-14T01:00:00.000Z' },
      { id: 'needs-quiet', kind: 'needs', system: true, reason: 'quiet_turn', text: 'Quiet', at: '2026-12-14T01:00:00.000Z' },
    ],
  });
  await api(c, '/threads/' + target.id);
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-3'));
  await hub.updateThread(target.id, (doc) => {
    doc.sessions.push({ name: 'wc-perm', role: 'worker', live: true, needs_card: 'needs-perm', needs_open: true, created_at: '2026-12-14T01:00:00.000Z' });
  });

  const parsed = wc.assistantRequest('dismiss', [target.id, 'needs-quiet'], true);
  assert.deepEqual(parsed, { path: '/project-lead', body: { action: 'dismiss', thread: target.id, card: 'needs-quiet' } });

  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'dismiss', thread: target.id, card: 'q-1', calling_session: 'wc-pl-3' }, 'hub'),
    { status: 403 },
  );
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'dismiss', thread: target.id, card: 'needs-user', calling_session: 'wc-pl-3' }, 'hub'),
    { status: 403 },
  );
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'dismiss', thread: target.id, card: 'needs-init', calling_session: 'wc-pl-3' }, 'hub'),
    { status: 422 },
  );
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'dismiss', thread: target.id, card: 'needs-perm', calling_session: 'wc-pl-3' }, 'hub'),
    { status: 422 },
  );

  const res = await projectLeadActions.dispatch(hub, { action: 'dismiss', thread: target.id, card: 'needs-quiet', calling_session: 'wc-pl-3' }, 'hub');
  assert.equal(res.ok, true);

  const after = await hub.thread(target.id);
  const card = after.cards.find((item) => item.id === 'needs-quiet');
  assert.equal(card.answered, true);
  assert.equal(card.answered_by, 'project-lead');
  assert.equal(card.resolved_by, 'project-lead');
  assert.equal(after.user_at, initialUserAt);
});

test('4. open-stub <t> [--start-now]: boolean flag in wc.js flags(), refuses package_of 409, normalizes both return shapes to { id, title, status, waiting_on_parent, url }', async (t) => {
  assert.deepEqual(wc.flags(['t1', '--start-now']), { _: ['t1'], 'start-now': true });
  assert.deepEqual(
    wc.assistantRequest('open-stub', ['--start-now', 't1'], true),
    { path: '/project-lead', body: { action: 'open-stub', thread: 't1', start_now: true } },
  );

  const c = await setup();
  t.after(() => close(c));
  const pkgStub = await seedThread(c, { stub: true, sessions: [], package_of: 'pkg-1', title: 'Pkg Part', context: 'Part' });
  const waitStub = await seedThread(c, { stub: true, sessions: [], depends_on_parent: true, ready: false, title: 'Waiting Stub', context: 'Wait' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-4'));
  hub.call = async (_m, p) => p === '/v1/sessions/start' ? { name: 'wc-opened-lead', status: 'running', live: true } : { ok: true };

  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'open-stub', thread: pkgStub.id, calling_session: 'wc-pl-4' }, 'hub'),
    { status: 409 },
  );

  const waitRes = await projectLeadActions.dispatch(hub, { action: 'open-stub', thread: waitStub.id, calling_session: 'wc-pl-4' }, 'hub');
  assert.deepEqual(Object.keys(waitRes).sort(), ['id', 'status', 'title', 'url', 'waiting_on_parent']);
  assert.deepEqual(waitRes, {
    id: waitStub.id,
    title: 'Waiting Stub',
    status: 'waiting',
    waiting_on_parent: true,
    url: `/wheelchair/app/thread?id=${waitStub.id}`,
  });

  const openRes = await projectLeadActions.dispatch(hub, { action: 'open-stub', thread: waitStub.id, start_now: true, calling_session: 'wc-pl-4' }, 'hub');
  assert.deepEqual(Object.keys(openRes).sort(), ['id', 'status', 'title', 'url', 'waiting_on_parent']);
  assert.equal(openRes.id, waitStub.id);
  assert.equal(openRes.title, 'Waiting Stub');
  assert.equal(openRes.status, 'open');
  assert.equal(openRes.url, `/wheelchair/app/thread?id=${waitStub.id}`);
});

test('5. edit-stub <t> --title --text-file [--expected-title] [--expected-text-file]: updates stub, 409 on conflict, credential guard preserved', async (t) => {
  const tmpDir = await makeDir('edit-stub-cli-');
  const textFile = path.join(tmpDir, 'text.txt');
  const expFile = path.join(tmpDir, 'exp.txt');
  await fs.writeFile(textFile, 'New body');
  await fs.writeFile(expFile, 'Old body');
  const parsed = wc.assistantRequest('edit-stub', ['t1', '--title', 'New Title', '--text-file', textFile, '--expected-title', 'Old Title', '--expected-text-file', expFile], true);
  assert.deepEqual(parsed, {
    path: '/project-lead',
    body: { action: 'edit-stub', thread: 't1', title: 'New Title', context: 'New body', expected_title: 'Old Title', expected_text: 'Old body' },
  });

  const c = await setup();
  t.after(() => close(c));
  const stub = await seedThread(c, { stub: true, sessions: [], title: 'Old Title', context: 'Old body' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-5'));

  const okRes = await projectLeadActions.dispatch(hub, {
    action: 'edit-stub',
    thread: stub.id,
    title: 'Updated Title',
    context: 'Updated body',
    expected_title: 'Old Title',
    expected_text: 'Old body',
    calling_session: 'wc-pl-5',
  }, 'hub');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.title, 'Updated Title');

  await assert.rejects(
    projectLeadActions.dispatch(hub, {
      action: 'edit-stub',
      thread: stub.id,
      title: 'Conflict Title',
      context: 'Conflict body',
      expected_title: 'Old Title',
      calling_session: 'wc-pl-5',
    }, 'hub'),
    { status: 409 },
  );

  await assert.rejects(
    projectLeadActions.dispatch(hub, {
      action: 'edit-stub',
      thread: stub.id,
      title: 'Cred',
      context: 'token ghp_123456789012345678901234567890123456',
      calling_session: 'wc-pl-5',
    }, 'hub'),
    { status: 400 },
  );
});

test('6. start and save-idea accept --verification and --group, validated by settings.VERIFICATION_LEVELS and boards.resolveGroup', async (t) => {
  const tmpDir = await makeDir('start-idea-cli-');
  const msgFile = path.join(tmpDir, 'msg.txt');
  await fs.writeFile(msgFile, 'Build thing');
  assert.deepEqual(
    wc.assistantRequest('start', ['--message-file', msgFile, '--verification', 'quick', '--group', 'Alpha'], true),
    { path: '/project-lead', body: { action: 'start', project: undefined, machine: undefined, message: 'Build thing', verification: 'quick', group: 'Alpha' } },
  );
  assert.deepEqual(
    wc.assistantRequest('save-idea', ['--message-file', msgFile, '--verification', 'skip'], true),
    { path: '/project-lead', body: { action: 'save-idea', message: 'Build thing', verification: 'skip' } },
  );

  const c = await setup();
  t.after(() => close(c));
  await seedThread(c, { title: 'Seed' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-6'));
  hub.call = async (_m, p) => p === '/v1/sessions/start'
    ? { name: 'wc-new-lead', status: 'running', live: true }
    : { checked: { ok: true, path: PROJECT }, ok: true };

  await projectLeadActions.dispatch(hub, {
    action: 'board-group',
    op: 'create',
    name: 'Alpha',
    calling_session: 'wc-pl-6',
  }, 'hub');

  const startRes = await projectLeadActions.dispatch(hub, {
    action: 'start',
    message: 'Start with options',
    verification: 'quick',
    group: 'Alpha',
    calling_session: 'wc-pl-6',
  }, 'hub');
  assert.equal(startRes.ok, true);
  assert.equal((await hub.thread(startRes.thread)).verification, 'quick');
  const boardAfter = await projectLeadActions.dispatch(hub, { action: 'board', calling_session: 'wc-pl-6' }, 'hub');
  const startedItem = boardAfter.items.find((i) => i.id === startRes.thread);
  assert.ok(startedItem.group);

  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'start', message: 'Bad level', verification: 'bogus', calling_session: 'wc-pl-6' }, 'hub'),
    { status: 400 },
  );
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'start', message: 'Bad group', group: 'MissingGroup', calling_session: 'wc-pl-6' }, 'hub'),
    { status: 404 },
  );

  const ideaRes = await projectLeadActions.dispatch(hub, {
    action: 'save-idea',
    message: 'Idea with skip',
    verification: 'skip',
    calling_session: 'wc-pl-6',
  }, 'hub');
  assert.equal(ideaRes.ok, true);
  assert.equal((await hub.thread(ideaRes.thread)).verification, 'skip');

  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'save-idea', message: 'Bad idea', verification: 'bogus', calling_session: 'wc-pl-6' }, 'hub'),
    { status: 400 },
  );
});

test('7. verification <t> --level full|quick|skip|default via threads.setVerification (default -> null), 422 while verifying or verifier live', async (t) => {
  assert.deepEqual(
    wc.assistantRequest('verification', ['t1', '--level', 'default'], true),
    { path: '/project-lead', body: { action: 'verification', thread: 't1', level: 'default' } },
  );

  const c = await setup();
  t.after(() => close(c));
  const target = await seedThread(c, { title: 'Verify Target' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-7'));
  hub.call = async () => ({ ok: true });

  const setQuick = await projectLeadActions.dispatch(hub, {
    action: 'verification',
    thread: target.id,
    level: 'quick',
    calling_session: 'wc-pl-7',
  }, 'hub');
  assert.equal(setQuick.ok, true);
  assert.equal(setQuick.verification, 'quick');
  assert.equal((await hub.thread(target.id)).verification, 'quick');

  const setDefault = await projectLeadActions.dispatch(hub, {
    action: 'verification',
    thread: target.id,
    level: 'default',
    calling_session: 'wc-pl-7',
  }, 'hub');
  assert.equal(setDefault.ok, true);
  assert.equal(setDefault.verification, null);
  assert.equal((await hub.thread(target.id)).verification, null);

  await hub.updateThread(target.id, (doc) => {
    doc.sessions.push({ name: 'wc-verifier-1', role: 'verifier', live: true, created_at: '2026-12-14T01:00:00.000Z' });
  });
  await assert.rejects(
    projectLeadActions.dispatch(hub, {
      action: 'verification',
      thread: target.id,
      level: 'skip',
      calling_session: 'wc-pl-7',
    }, 'hub'),
    { status: 422 },
  );
});

test('8. live-restart <t> [--expected-lead] [--attempt]: resolves live lead if omitted (409 if none), default UUID attempt, calls hub.liveRestartLead, refuses archived/frozen', async (t) => {
  assert.deepEqual(
    wc.assistantRequest('live-restart', ['t1', '--expected-lead', 'lead-a', '--attempt', '11111111-1111-4111-8111-111111111111'], true),
    { path: '/project-lead', body: { action: 'live-restart', thread: 't1', expected_lead: 'lead-a', attempt_id: '11111111-1111-4111-8111-111111111111' } },
  );

  const c = await setup();
  t.after(() => close(c));
  const target = await seedThread(c, { title: 'Live Restart Target' });
  const noLead = await seedThread(c, { title: 'No Lead', sessions: [] });
  const archived = await seedThread(c, { title: 'Archived', archived: true });
  const frozen = await seedThread(c, { title: 'Frozen', handed_off: { at: '2026-12-14T00:00:00.000Z' } });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-8'));

  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'live-restart', thread: noLead.id, calling_session: 'wc-pl-8' }, 'hub'),
    { status: 409 },
  );
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'live-restart', thread: archived.id, calling_session: 'wc-pl-8' }, 'hub'),
    { status: 409 },
  );
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'live-restart', thread: frozen.id, calling_session: 'wc-pl-8' }, 'hub'),
    { status: 409 },
  );

  let called = null;
  hub.liveRestartLead = async (id, body) => {
    called = { id, body };
    return { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'pending' };
  };
  const res = await projectLeadActions.dispatch(hub, { action: 'live-restart', thread: target.id, calling_session: 'wc-pl-8' }, 'hub');
  assert.equal(res.ok, true);
  assert.equal(called.id, target.id);
  assert.equal(called.body.expected_lead, target.sessions[0].name);
  assert.match(called.body.attempt_id, /^[0-9a-f-]{36}$/i);
});

test('9. retry-delivery <t> [--token]: resolves nested delivery.retry_token if omitted (409 if none), calls retryDelivery with recoverReady and submitHead callbacks', async (t) => {
  assert.deepEqual(
    wc.assistantRequest('retry-delivery', ['t1', '--token', 'tok-1'], true),
    { path: '/project-lead', body: { action: 'retry-delivery', thread: 't1', token: 'tok-1' } },
  );

  const c = await setup();
  t.after(() => close(c));
  const target = await seedThread(c, { title: 'Retry Target' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-9'));

  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'retry-delivery', thread: target.id, calling_session: 'wc-pl-9' }, 'hub'),
    { status: 409 },
  );

  const deliveryStatus = require('../app/delivery-status.js');
  const retryMod = require('../app/retry-delivery.js');
  const sessions = require('../app/sessions.js');
  const origPublicDelivery = deliveryStatus.publicDelivery;
  const origRetryDelivery = retryMod.retryDelivery;
  const origRecover = sessions.retryRosterReadiness;
  const origSubmit = sessions.retryOrdinaryHead;
  t.after(() => {
    deliveryStatus.publicDelivery = origPublicDelivery;
    retryMod.retryDelivery = origRetryDelivery;
    sessions.retryRosterReadiness = origRecover;
    sessions.retryOrdinaryHead = origSubmit;
  });

  deliveryStatus.publicDelivery = () => ({ delivery: { retry_token: 'nested-tok-9' } });
  const calls = { recover: 0, submit: 0, deadlockFree: false, token: null };
  sessions.retryRosterReadiness = async () => { calls.recover += 1; };
  sessions.retryOrdinaryHead = async () => { calls.submit += 1; };
  retryMod.retryDelivery = async (_hub, id, token, cbs) => {
    calls.token = token;
    calls.deadlockFree = await hub.withThread(pl, async () => true);
    await cbs.recoverReady(id, token, 's', 'e1');
    await cbs.submitHead(id, 's', 'e1', {});
    return { ok: true, delivery: { state: 'ok' } };
  };

  const res = await projectLeadActions.dispatch(hub, { action: 'retry-delivery', thread: target.id, calling_session: 'wc-pl-9' }, 'hub');
  assert.equal(res.ok, true);
  assert.equal(calls.token, 'nested-tok-9');
  assert.equal(calls.deadlockFree, true);
  assert.equal(calls.recover, 1);
  assert.equal(calls.submit, 1);
});

test('10. Collin-only blocks: sudo, command, private_secret, reach, permit -> 403 that needs you; archive-confirmed and settings/setting unreachable', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const target = await seedThread(c, {
    cards: [
      { id: 'c-sudo', kind: 'sudo', command: 'ls', at: '2026-12-14T01:00:00.000Z' },
      { id: 'c-cmd', kind: 'command', command: 'echo 1', at: '2026-12-14T01:00:00.000Z' },
      { id: 'c-sec', kind: 'private_secret', data: { state: 'pending' }, at: '2026-12-14T01:00:00.000Z' },
      { id: 'c-reach', kind: 'reach', thread: 'other', at: '2026-12-14T01:00:00.000Z' },
      { id: 'c-permit', kind: 'permit', pr_url: 'https://github.com/o/r/pull/1', at: '2026-12-14T01:00:00.000Z' },
    ],
  });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-10'));

  for (const [cardId, press_action, value] of [
    ['c-sudo', 'picked', 'run'],
    ['c-cmd', 'picked', 'run'],
    ['c-sec', 'decline', undefined],
    ['c-reach', 'picked', 'allow'],
    ['c-permit', 'picked', 'allow'],
  ]) {
    await assert.rejects(
      projectLeadActions.dispatch(hub, {
        action: 'press',
        thread: target.id,
        card: cardId,
        press_action,
        ...(value ? { value } : {}),
        calling_session: 'wc-pl-10',
      }, 'hub'),
      { status: 403, message: 'that needs you' },
    );
  }

  for (const action of ['archive-confirmed', 'settings', 'setting']) {
    assert.throws(() => wc.assistantRequest(action, [target.id], true), /unsupported assistant action/);
    await assert.rejects(
      projectLeadActions.dispatch(hub, { action, thread: target.id, calling_session: 'wc-pl-10' }, 'hub'),
      { status: 400, message: 'unsupported project lead action' },
    );
  }
});

test('11. new target actions refused during plain follow-update turn and on non-delegated thread during delegated turn, allowed on delegated thread', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const srcDel = await seedThread(c, {
    title: 'Delegated Target',
    cards: [{ id: 'needs-q', kind: 'needs', system: true, reason: 'quiet_turn', text: 'Quiet', at: '2026-12-14T01:00:00.000Z' }],
  });
  const srcStubEdit = await seedThread(c, { stub: true, sessions: [], title: 'Stub Edit', context: 'Body' });
  const srcStubOpen = await seedThread(c, { stub: true, sessions: [], title: 'Stub Open', context: 'Body' });
  const srcOther = await seedThread(c, { title: 'Other Thread' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  const del = await projectDelegation.delegate(hub, pl, srcDel.id, { target_finish: 'pr_built' });
  await projectFollow.follow(hub, pl, srcOther.id);

  await hub.updateThread(pl, (doc) => {
    addReadyLead(doc, 'wc-pl-11');
    projectFollow.authorizeFollowWrite(doc);
    doc._project_follows[srcStubEdit.id] = { thread_id: srcStubEdit.id, status: 'active', generation: 1, observed_through_seq: 0 };
    doc._project_follows[srcStubOpen.id] = { thread_id: srcStubOpen.id, status: 'active', generation: 1, observed_through_seq: 0 };
    doc._project_delegations[srcStubEdit.id] = { delegation_id: 'del-edit-11', thread_id: srcStubEdit.id, status: 'active', target_finish: 'pr_built', target_finish_label: 'Built PR', follow_generation: 1 };
    doc._project_delegations[srcStubOpen.id] = { delegation_id: 'del-open-11', thread_id: srcStubOpen.id, status: 'active', target_finish: 'pr_built', target_finish_label: 'Built PR', follow_generation: 1 };
    doc.sessions[0]._follow_update_turn = {
      submit_id: 'sub-plain-11',
      protocol: 'enrolled',
      follow_update_delegated: false,
      state: 'active',
      at: '2026-12-14T01:00:00.000Z',
    };
  });

  const targetPayloads = (threadId) => [
    { action: 'dismiss', thread: threadId, card: 'needs-q' },
    { action: 'edit-stub', thread: threadId, title: 'T', context: 'C' },
    { action: 'open-stub', thread: threadId },
    { action: 'verification', thread: threadId, level: 'quick' },
    { action: 'live-restart', thread: threadId },
    { action: 'retry-delivery', thread: threadId, token: 'tok' },
  ];

  // Plain follow-update turn: all refused 403 read-only
  for (const payload of targetPayloads(srcDel.id)) {
    await assert.rejects(
      projectLeadActions.dispatch(hub, { ...payload, calling_session: 'wc-pl-11' }, 'hub'),
      { status: 403, message: 'follow update turns are read-only' },
    );
  }

  // Switch to delegated follow-update turn for srcDel, srcStubEdit, srcStubOpen
  await hub.updateThread(pl, (doc) => {
    doc.sessions[0]._follow_update_turn = {
      submit_id: 'sub-del-11',
      protocol: 'enrolled',
      follow_update_delegated: true,
      delegated_targets: [
        { thread_id: srcDel.id, delegation_id: del.delegation.delegation_id },
        { thread_id: srcStubEdit.id, delegation_id: 'del-edit-11' },
        { thread_id: srcStubOpen.id, delegation_id: 'del-open-11' },
      ],
      state: 'active',
      at: '2026-12-14T01:00:00.000Z',
    };
  });

  // Non-delegated thread: all refused 403
  for (const payload of targetPayloads(srcOther.id)) {
    await assert.rejects(
      projectLeadActions.dispatch(hub, { ...payload, calling_session: 'wc-pl-11', follow_update_submit_id: 'sub-del-11' }, 'hub'),
      { status: 403, message: 'follow update turns may only act on the delegated thread' },
    );
  }

  // live-restart stays refused even on delegated thread
  await assert.rejects(
    projectLeadActions.dispatch(hub, { action: 'live-restart', thread: srcDel.id, calling_session: 'wc-pl-11', follow_update_submit_id: 'sub-del-11' }, 'hub'),
    { status: 403, message: 'follow update turns may only act on the delegated thread' },
  );

  // Delegated thread: dismiss, verification, retry-delivery, edit-stub, open-stub allowed
  hub.call = async (_m, p) => p === '/v1/sessions/start' ? { name: 'wc-del-lead', status: 'running', live: true } : { ok: true };
  const retryMod = require('../app/retry-delivery.js');
  const origRetry = retryMod.retryDelivery;
  t.after(() => { retryMod.retryDelivery = origRetry; });
  retryMod.retryDelivery = async () => ({ ok: true });

  assert.equal((await projectLeadActions.dispatch(hub, {
    action: 'dismiss', thread: srcDel.id, card: 'needs-q', calling_session: 'wc-pl-11', follow_update_submit_id: 'sub-del-11',
  }, 'hub')).ok, true);
  assert.equal((await projectLeadActions.dispatch(hub, {
    action: 'verification', thread: srcDel.id, level: 'quick', calling_session: 'wc-pl-11', follow_update_submit_id: 'sub-del-11',
  }, 'hub')).ok, true);
  assert.equal((await projectLeadActions.dispatch(hub, {
    action: 'retry-delivery', thread: srcDel.id, token: 'tok', calling_session: 'wc-pl-11', follow_update_submit_id: 'sub-del-11',
  }, 'hub')).ok, true);
  assert.equal((await projectLeadActions.dispatch(hub, {
    action: 'edit-stub', thread: srcStubEdit.id, title: 'Edited', context: 'Edited body', calling_session: 'wc-pl-11', follow_update_submit_id: 'sub-del-11',
  }, 'hub')).ok, true);
  assert.equal((await projectLeadActions.dispatch(hub, {
    action: 'open-stub', thread: srcStubOpen.id, calling_session: 'wc-pl-11', follow_update_submit_id: 'sub-del-11',
  }, 'hub')).id, srcStubOpen.id);
});

test('12. PUT /threads/:id/verification shares threads.setVerification, including default -> null', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const thread = await seedThread(c, { title: 'Route Verify' });

  const r1 = await api(c, `/threads/${thread.id}/verification`, { method: 'PUT', body: { verification: 'quick' } });
  assert.equal(r1.status, 200);
  assert.equal(r1.body.verification, 'quick');
  assert.equal(r1.body.effective_verification, 'quick');
  assert.equal(r1.body.verification_locked, false);

  const r2 = await api(c, `/threads/${thread.id}/verification`, { method: 'PUT', body: { verification: null } });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.verification, null);

  assert.equal((await api(c, `/threads/${thread.id}/verification`, { method: 'PUT', body: { verification: 'quick' } })).body.verification, 'quick');
  const rDefault = await api(c, `/threads/${thread.id}/verification`, { method: 'PUT', body: { verification: 'default' } });
  assert.equal(rDefault.status, 200);
  assert.equal(rDefault.body.verification, null);
  assert.equal(rDefault.body.effective_verification, 'full');

  const rBad = await api(c, `/threads/${thread.id}/verification`, { method: 'PUT', body: { verification: 'bogus' } });
  assert.equal(rBad.status, 400);

  const archived = await seedThread(c, { title: 'Archived Verify', archived: true });
  const rArch = await api(c, `/threads/${archived.id}/verification`, { method: 'PUT', body: { verification: 'skip' } });
  assert.equal(rArch.status, 422);
});
