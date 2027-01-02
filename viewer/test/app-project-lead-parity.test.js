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
  succession.pressRecovery = async (_hub, thread, card, opts) => {
    calledWith = { threadId: thread.id, cardId: card.id, by: opts?.by ?? null };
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
  assert.deepEqual(calledWith, { threadId: target.id, cardId: 'needs-rec', by: 'project-lead' });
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
  assert.deepEqual([Boolean(startedItem.group), startedItem.lane], [true, 'active']);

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
  const origAdmitRetryDelivery = retryMod.admitRetryDelivery;
  const origRecover = sessions.retryRosterReadiness;
  const origSubmit = sessions.retryOrdinaryHead;
  t.after(() => {
    retryMod.admitRetryDelivery = origAdmitRetryDelivery;
    sessions.retryRosterReadiness = origRecover;
    sessions.retryOrdinaryHead = origSubmit;
  });

  const leadName = target.sessions[0].name;
  await hub.updateThread(target.id, (doc) => {
    doc.sessions[0].turn_ended = true;
    doc.sessions[0].delivery_error = { at: '2026-12-14T00:01:00.000Z', message: 'failed' };
    doc.sessions[0].queue = [{
      id: 'e-9',
      at: '2026-12-14T00:00:00.000Z',
      submit_id: 'sub-9',
      text: 'hello',
      _lead_input: { id: 'sub-9', protocol: 'enrolled', reserved_at: '2026-12-14T00:00:00.000Z', state: 'possible_dispatch' },
    }];
  });
  const expectedToken = deliveryStatus.publicDelivery(hub, await hub.thread(target.id)).delivery.retry_token;

  const calls = { recover: 0, submit: 0, deadlockFree: false, token: null };
  sessions.retryRosterReadiness = async () => { calls.recover += 1; };
  sessions.retryOrdinaryHead = async () => { calls.submit += 1; };
  retryMod.admitRetryDelivery = async (_hub, id, token, cbs) => {
    const resolved = token || deliveryStatus.publicDelivery(hub, await hub.thread(id))?.delivery?.retry_token;
    calls.token = resolved;
    return async () => {
      calls.deadlockFree = await hub.withThread(pl, async () => true);
      await cbs.recoverReady(id, resolved, leadName, 'e1');
      await cbs.submitHead(id, leadName, 'e1', {});
      return { ok: true, delivery: { state: 'ok' } };
    };
  };

  const res = await projectLeadActions.dispatch(hub, { action: 'retry-delivery', thread: target.id, calling_session: 'wc-pl-9' }, 'hub');
  assert.equal(res.ok, true);
  assert.equal(calls.token, expectedToken);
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

test('13 (R2-1 & R2-2). project-lead thread/threads read projects private_secret to 5 fields and strips metadata; assistant read unchanged', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const secrets = {
    code: 'SECRET-CODE-9911',
    tool_id: 'secret-tool-id-8822',
    why: 'secret-why-7733',
    operation_id: 'secret-op-id-6644',
    operation_label: 'secret-op-label-5555',
    reason: 'secret-reason-4466',
    expires_at: 'secret-expiry-3377',
  };
  const leadName = 'wc-src-ps-lead';
  const target = await seedThread(c, {
    title: 'Private Secret Thread',
    sessions: [{
      name: leadName,
      role: 'lead',
      live: true,
      status: 'running',
      ready: true,
      created_at: '2026-12-14T00:00:00.000Z',
    }],
    queues: {
      [leadName]: [{
        id: 'q-ps-1',
        at: '2026-12-14T01:05:00.000Z',
        private_secret_notice: true,
        text: `[card ps-open-1] private secret supplied for ${secrets.tool_id}`,
      }],
    },
    cards: [{
      id: 'ps-open-1',
      kind: 'private_secret',
      tool_id: secrets.tool_id,
      revision: 1,
      why: secrets.why,
      operation_id: secrets.operation_id,
      answered: false,
      at: '2026-12-14T01:00:00.000Z',
      data: {
        tool_id: secrets.tool_id,
        revision: 1,
        why: secrets.why,
        operation_id: secrets.operation_id,
        operation_label: secrets.operation_label,
        reason: secrets.reason,
        expires_at: secrets.expires_at,
        state: 'waiting',
        code: secrets.code,
      },
    }],
  });
  const pl = await createProjectLead(c);
  const asst = await createAssistant(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-ps'));
  await hub.updateThread(asst, (doc) => addReadyLead(doc, 'wc-asst-ps'));

  const plThread = await projectLeadActions.dispatch(hub, {
    action: 'thread',
    thread: target.id,
    calling_session: 'wc-pl-ps',
  }, 'hub');
  assert.equal(plThread.cards.length, 1);
  assert.deepEqual(plThread.cards[0], {
    id: 'ps-open-1',
    kind: 'private_secret',
    state: 'waiting',
    answered: false,
    label: 'Private credential needed (requires you)',
  });
  const plThreadJson = JSON.stringify(plThread);
  for (const [k, val] of Object.entries(secrets)) {
    assert.equal(plThreadJson.includes(val), false, `project-lead thread leaked ${k}`);
  }

  const plThreads = await projectLeadActions.dispatch(hub, {
    action: 'threads',
    calling_session: 'wc-pl-ps',
  }, 'hub');
  const plThreadsJson = JSON.stringify(plThreads);
  for (const [k, val] of Object.entries(secrets)) {
    assert.equal(plThreadsJson.includes(val), false, `project-lead threads leaked ${k}`);
  }

  const policy = await projectLeadActions.projectPolicy(hub, await hub.thread(pl));
  assert.equal(policy.waitingText({ kind: 'private_secret' }), 'Private credential needed (requires you)');
  assert.deepEqual(
    await policy.cleanChat([{ type: 'human', card: true, at: '2026-12-14T01:06:00.000Z', text: `private secret supplied for ${secrets.tool_id}` }]),
    [{ type: 'human', card: true, at: '2026-12-14T01:06:00.000Z', text: 'private secret supplied' }],
  );

  const asstThread = await assistantActions.dispatch(hub, {
    action: 'thread',
    thread: target.id,
    calling_session: 'wc-asst-ps',
  });
  assert.equal(asstThread.cards[0].data.code, secrets.code);
  assert.equal(asstThread.cards[0].tool_id, secrets.tool_id);
  assert.equal(asstThread.cards[0].why, secrets.why);
  assert.equal(asstThread.cards[0].operation_id, secrets.operation_id);
  assert.equal(asstThread.cards[0].data.operation_label, secrets.operation_label);
  assert.equal(asstThread.cards[0].data.reason, secrets.reason);
  assert.equal(asstThread.cards[0].data.expires_at, secrets.expires_at);
});

test('14 (R2-3, R2-4, R2-5). retry-delivery Stop serialization, route/project-lead dedup, and wrong token', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const leadName = 'wc-src-retry-lead';
  const makeRetrySeed = () => ({
    title: 'Retry Race Target',
    sessions: [{
      name: leadName,
      role: 'lead',
      live: true,
      ready: true,
      turn_ended: true,
      status: 'ready',
      created_at: '2026-12-14T00:00:00.000Z',
      delivery_error: { at: '2026-12-14T00:01:00.000Z', message: 'failed' },
      queue: [{
        id: 'e-retry-1',
        at: '2026-12-14T00:00:00.000Z',
        submit_id: 'sub-retry-1',
        text: 'hello',
        _lead_input: { id: 'sub-retry-1', protocol: 'enrolled', reserved_at: '2026-12-14T00:00:00.000Z', state: 'possible_dispatch' },
      }],
    }],
  });
  const targetA = await seedThread(c, makeRetrySeed());
  const targetB = await seedThread(c, makeRetrySeed());
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-retry'));
  const delA = await projectDelegation.delegate(hub, pl, targetA.id, { target_finish: 'pr_built' });
  const delB = await projectDelegation.delegate(hub, pl, targetB.id, { target_finish: 'pr_built' });
  await hub.updateThread(pl, (doc) => {
    doc.sessions.at(-1).follow_update_protocol = 2;
    doc.sessions.at(-1)._follow_update_turn = {
      submit_id: 'sub-fu-retry',
      protocol: 'enrolled',
      follow_update_delegated: true,
      state: 'active',
      delegated_targets: [
        { thread_id: targetA.id, delegation_id: delA.delegation.delegation_id },
        { thread_id: targetB.id, delegation_id: delB.delegation.delegation_id },
      ],
      at: '2026-12-14T01:00:00.000Z',
    };
  });

  const deliveryStatus = require('../app/delivery-status.js');
  const { retryDelivery } = require('../app/retry-delivery.js');
  const sessions = require('../app/sessions.js');
  const origRecover = sessions.retryRosterReadiness;
  const origSubmit = sessions.retryOrdinaryHead;
  let dispatchCount = 0;
  let releaseNetwork = null;
  const networkStarted = new Promise((resolve) => {
    releaseNetwork = resolve;
  });
  let blockNetwork = false;
  let unblockNetwork = null;
  t.after(() => {
    sessions.retryRosterReadiness = origRecover;
    sessions.retryOrdinaryHead = origSubmit;
  });

  sessions.retryRosterReadiness = async () => { dispatchCount += 1; };
  sessions.retryOrdinaryHead = async () => {
    dispatchCount += 1;
    if (blockNetwork) {
      releaseNetwork();
      await new Promise((resolve) => { unblockNetwork = resolve; });
    }
  };

  // (5) Wrong token from project lead: no dispatch.
  const wrongRes = await projectLeadActions.dispatch(hub, {
    action: 'retry-delivery',
    thread: targetA.id,
    token: 'wc_retry_wrong-token',
    calling_session: 'wc-pl-retry',
    follow_update_submit_id: 'sub-fu-retry',
  }, 'hub');
  assert.equal(wrongRes.ok, true);
  assert.equal(dispatchCount, 0);

  // (3a) Stop committed before admission gets the project-lead lock: retry refused and neither callback runs.
  await projectDelegation.stop(hub, pl, targetA.id, { reason: 'lead_stop' });
  await assert.rejects(
    projectLeadActions.dispatch(hub, {
      action: 'retry-delivery',
      thread: targetA.id,
      calling_session: 'wc-pl-retry',
      follow_update_submit_id: 'sub-fu-retry',
    }, 'hub'),
    { status: 403, message: 'follow update turns may only act on the delegated thread' },
  );
  assert.equal(dispatchCount, 0);

  // (3b) Admission first, then slow network dispatch: Stop waits for admission, not for blocked network dispatch.
  blockNetwork = true;
  const retryPromise = projectLeadActions.dispatch(hub, {
    action: 'retry-delivery',
    thread: targetB.id,
    calling_session: 'wc-pl-retry',
    follow_update_submit_id: 'sub-fu-retry',
  }, 'hub');
  await networkStarted;
  // Stop completes while network dispatch is still blocked.
  const stopped = await projectDelegation.stop(hub, pl, targetB.id, { reason: 'lead_stop' });
  assert.equal(stopped.ok, true);
  assert.equal(dispatchCount, 1);
  unblockNetwork();
  const retryRes = await retryPromise;
  assert.equal(retryRes.ok, true);

  // (4) Two concurrent retries for one token (route + project lead) dispatch once.
  blockNetwork = false;
  dispatchCount = 0;
  const delB2 = await projectDelegation.delegate(hub, pl, targetB.id, { target_finish: 'pr_built' });
  await hub.updateThread(pl, (doc) => {
    doc.sessions.at(-1)._follow_update_turn.delegated_targets = [{ thread_id: targetB.id, delegation_id: delB2.delegation.delegation_id }];
  });
  const tokenB = deliveryStatus.publicDelivery(hub, await hub.thread(targetB.id)).delivery.retry_token;
  assert.ok(tokenB);
  let holdConcurrent = null;
  const concurrentEntered = new Promise((resolve) => {
    sessions.retryOrdinaryHead = async () => {
      dispatchCount += 1;
      resolve();
      await new Promise((r) => { holdConcurrent = r; });
    };
  });
  const retryMod = require('../app/retry-delivery.js');
  const origAdmit = retryMod.admitRetryDelivery;
  let markPlAdmitted = null;
  const plAdmitted = new Promise((resolve) => { markPlAdmitted = resolve; });
  retryMod.admitRetryDelivery = async (...args) => {
    const fn = await origAdmit(...args);
    markPlAdmitted();
    return fn;
  };
  t.after(() => { retryMod.admitRetryDelivery = origAdmit; });
  const routeCall = retryDelivery(hub, targetB.id, tokenB, {
    recoverReady: (...args) => sessions.retryRosterReadiness(hub, ...args),
    submitHead: (...args) => sessions.retryOrdinaryHead(hub, ...args),
  });
  await concurrentEntered;
  const plCall = projectLeadActions.dispatch(hub, {
    action: 'retry-delivery',
    thread: targetB.id,
    token: tokenB,
    calling_session: 'wc-pl-retry',
    follow_update_submit_id: 'sub-fu-retry',
  }, 'hub');
  await plAdmitted;
  holdConcurrent();
  const [r1, r2] = await Promise.all([routeCall, plCall]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(dispatchCount, 1);
});

test('15 (R2-6 & R2-7). real recovery press attribution: project-lead vs Collin vs no-op', async (t) => {
  const c = await setup();
  t.after(() => close(c));

  const makeRecoveringSeed = (cardId, leadName) => ({
    title: `Recovery ${cardId}`,
    cli: 'claude',
    provider: 'claude',
    active_lead: leadName,
    sessions: [{
      name: leadName,
      role: 'lead',
      cli: 'claude',
      provider: 'claude',
      live: true,
      ready: false,
      status: 'running',
      created_at: '2026-12-14T00:00:00.000Z',
      init_gate: { state: 'recovering', submit_id: `sub-${cardId}` },
    }],
    cards: [{
      id: cardId,
      kind: 'needs',
      system: true,
      reason: 'initialization_recovery',
      session: leadName,
      init_submit_id: `sub-${cardId}`,
      title: 'The new lead could not finish starting',
      body: 'Queued work is held until the lead finishes starting.',
      at: '2026-12-14T01:00:00.000Z',
    }],
  });

  const targetPl = await seedThread(c, makeRecoveringSeed('rec-pl', 'wc-rec-lead-pl'));
  const targetCollin = await seedThread(c, makeRecoveringSeed('rec-collin', 'wc-rec-lead-collin'));
  const targetNoop = await seedThread(c, {
    ...makeRecoveringSeed('rec-noop', 'wc-rec-lead-noop'),
    sessions: [{
      name: 'wc-rec-lead-noop',
      role: 'lead',
      cli: 'claude',
      provider: 'claude',
      live: true,
      ready: false,
      status: 'running',
      created_at: '2026-12-14T00:00:00.000Z',
      init_gate: { state: 'recovering', submit_id: 'sub-rec-noop', stop_decision: 'restart' },
    }],
  });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());

  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-rec'));

  // Prevent background gated timer from mutating while we inspect.
  hub.call = async () => ({ ok: true, live_restart: 1, version: hub.codeVersion });

  // (6) Project-lead real recovery press -> answered_by and resolved_by 'project-lead' after gate opens.
  const plPress = await projectLeadActions.dispatch(hub, {
    action: 'press',
    thread: targetPl.id,
    card: 'rec-pl',
    press_action: 'stop-and-restart',
    calling_session: 'wc-pl-rec',
  }, 'hub');
  assert.equal(plPress.ok, true);
  await hub.withThread(targetPl.id, async () => {
    const doc = await hub.thread(targetPl.id);
    doc.sessions[0].init_gate.state = 'open';
    delete doc._gated_restart;
    await hub.save(doc);
  });
  const plCardAfter = (await hub.thread(targetPl.id)).cards.find((card) => card.id === 'rec-pl');
  assert.equal(plCardAfter.answered, true);
  assert.equal(plCardAfter.answered_by, 'project-lead');
  assert.equal(plCardAfter.resolved_by, 'project-lead');

  // (7a) Collin's press -> answered_by undefined and resolved_by 'app'.
  const threadsMod = require('../app/threads.js');
  const collinPress = await threadsMod.press(hub, targetCollin.id, 'rec-collin', { action: 'stop-and-restart' });
  assert.equal(collinPress.ok, true);
  await hub.withThread(targetCollin.id, async () => {
    const doc = await hub.thread(targetCollin.id);
    doc.sessions[0].init_gate.state = 'open';
    delete doc._gated_restart;
    await hub.save(doc);
  });
  const collinCardAfter = (await hub.thread(targetCollin.id)).cards.find((card) => card.id === 'rec-collin');
  assert.equal(collinCardAfter.answered, true);
  assert.equal(collinCardAfter.answered_by, undefined);
  assert.equal(collinCardAfter.resolved_by, 'app');

  // (7b) No-op press records nothing.
  const noopPress = await projectLeadActions.dispatch(hub, {
    action: 'press',
    thread: targetNoop.id,
    card: 'rec-noop',
    press_action: 'stop-and-restart',
    calling_session: 'wc-pl-rec',
  }, 'hub');
  assert.equal(noopPress.ok, true);
  const noopCard = (await hub.thread(targetNoop.id)).cards.find((card) => card.id === 'rec-noop');
  assert.equal(noopCard.answered_by, undefined);
  assert.equal(noopCard.resolved_by, undefined);
});

test('16. a route retry that arrives while a project-lead retry is being admitted joins it and dispatches once', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const target = await seedThread(c, {
    sessions: [{
      name: 'wc-join-lead', role: 'lead', live: true, ready: true, turn_ended: true, status: 'ready', created_at: '2026-12-14T00:00:00.000Z',
      delivery_error: { at: '2026-12-14T00:01:00.000Z', message: 'failed' },
      queue: [{
        id: 'e-join', at: '2026-12-14T00:00:00.000Z', submit_id: 'sub-join', text: 'hello',
        _lead_input: { id: 'sub-join', protocol: 'enrolled', reserved_at: '2026-12-14T00:00:00.000Z', state: 'possible_dispatch' },
      }],
    }],
  });
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  const retryMod = require('../app/retry-delivery.js');
  const sessions = require('../app/sessions.js');
  const token = require('../app/delivery-status.js').publicDelivery(hub, await hub.thread(target.id)).delivery.retry_token;
  let dispatched = 0;
  const callbacks = { recoverReady: async () => { dispatched += 1; }, submitHead: async () => { dispatched += 1; } };
  const origCanDeliver = sessions.canDeliver;
  t.after(() => { sessions.canDeliver = origCanDeliver; });
  let routeCall = null;
  // canDeliver runs at the end of admission, with the target lock still held.
  sessions.canDeliver = (...args) => {
    routeCall ||= retryMod.retryDelivery(hub, target.id, token, callbacks);
    return origCanDeliver(...args);
  };
  const dispatch = await retryMod.admitRetryDelivery(hub, target.id, token, callbacks);
  assert.ok(routeCall);
  assert.equal(dispatched, 0);
  const results = await Promise.all([dispatch(), routeCall]);
  assert.deepEqual(results.map((r) => r.ok), [true, true]);
  assert.equal(dispatched, 1);
});

// thread-overview: the bounded native project-lead read (plan thread-11075c7c41de, T1).
const OVERVIEW_PROJECT = '/tmp/overview-project';
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const codePoints = (value) => Array.from(value).length;
// The thread page's own request, GET <thread>/chat?compact=1, normalized as the chat route does.
const COMPACT_LATEST = require('../app/compact.js').normalizeQuery(new URLSearchParams({ compact: '1' }));
const { LIMITS, HISTORY_BUDGET_MS, STATUS_BUDGET_MS } = require('../app/project-lead-overview.js');
// Settle a promise or fail at a deadline, so a regression fails the test instead of hanging the suite.
function settleWithin(promise, ms) {
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`did not settle within ${ms} ms`)), ms); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}
// A cached page while the thread's lead is live: partial, as of the hub's last proved read of the lead transcript.
const asOfHistory = (hub, thread, source, lead = 'overview-local-lead') => ({ status: 'partial', source, reason: 'as-of', as_of: new Date(hub.transcripts.get(`${thread.machine}/${lead}`).provedAt).toISOString() });

async function overviewFixture() {
  const hub = new Hub({ stateDir: await makeDir('project-lead-overview-') });
  await hub.state.init();
  await require('../app/settings.js').update(hub, (value) => { value.project_leads = 'on'; });
  hub.machines = async () => ({ hub: { name: 'hub' }, remote: { name: 'remote' } });
  const source = { ...emptyThread({ machine: 'hub', project: OVERVIEW_PROJECT }), project_lead: true, active_lead: 'overview-pl' };
  source.sessions = [{ name: 'overview-pl', role: 'lead', live: true, ready: true, status: 'ready', machine: 'hub', worktree: `/machine/worktrees/overview/project-lead-${source.id}` }];
  const local = { ...emptyThread({ machine: 'hub', project: OVERVIEW_PROJECT }), title: 'Overview target' };
  local.sessions = [{ name: 'overview-local-lead', role: 'lead', cli: 'claude', live: true, ready: true, status: 'ready' }];
  const outside = { ...emptyThread({ machine: 'remote', project: OVERVIEW_PROJECT }), title: 'Outside overview title' };
  for (const record of [source, local, outside]) await hub.save(record);
  // The fake machine serves Claude transcript rows for the target's lead; `stalled` holds its transcript route until
  // `release()`, and `failing` makes the transcript route throw as an unreachable machine does.
  const machine = { rows: [], gen: 'g1', stalled: false, failing: false, transcriptCalls: 0, held: [] };
  machine.release = () => { for (const resume of machine.held.splice(0)) resume(); };
  hub.call = async (_name, route) => {
    if (!route.includes('/transcript')) return { ok: true };
    machine.transcriptCalls += 1;
    if (machine.stalled) await new Promise((resolve) => machine.held.push(resolve));
    if (machine.failing) throw new Error('machine unreachable');
    const data = machine.rows.map(([text, at]) => JSON.stringify({ type: 'user', origin: { kind: 'human' }, ...(at ? { timestamp: at } : {}), message: { content: text } })).join('\n');
    const end = Buffer.byteLength(data);
    return route.includes(`known=${machine.gen}:`) ? { unchanged: true, gen: machine.gen, end } : { data, gen: machine.gen, end };
  };
  hub.chat = async () => { throw new Error('the overview must not assemble chat'); };
  const call = (action, extra = {}, deps) => projectLeadActions.dispatch(hub, { calling_session: 'overview-pl', action, ...extra }, 'hub', deps);
  const fast = { overview: { historyBudgetMs: 1000, statusBudgetMs: 1000 } };
  // Load the thread through the plain conditional chat read, which fills the full (non-compact) identity cache entry.
  const loadPage = async (id) => {
    assert.equal((await hub.conditionalChat(id)).status, 200);
    assert.ok(hub.chatCache.entries.has(id), 'the page read cached the thread');
  };
  // Load the thread as the thread page does: through the real chat route in routes.js, compact and gzip by default.
  const loadThreadPage = async (id, { compact = true, gzip = true, query = '' } = {}) => {
    const { PassThrough } = require('node:stream');
    const request = Object.assign(new PassThrough(), { method: 'GET', headers: gzip ? { 'accept-encoding': 'gzip' } : {} });
    request.end();
    const sent = { status: 0, headers: {} };
    const response = {
      getHeader: () => undefined,
      setHeader() {},
      writeHead(status, headers = {}) { sent.status = status; sent.headers = headers; },
      end() {},
    };
    const search = compact ? `?compact=1${query}` : '';
    await require('../app/routes.js').handle(hub, request, response, new URL(`http://localhost/wheelchair/api/threads/${id}/chat${search}`), false);
    return sent;
  };
  return { hub, local, outside, machine, call, fast, loadPage, loadThreadPage };
}

test('thread-overview 1. large Unicode fields stay under the byte cap as well-formed UTF-8 with every waiting ID', async (t) => {
  const { hub, local, machine, call, fast, loadPage } = await overviewFixture();
  t.after(() => hub.close());
  const questions = Array.from({ length: 20 }, (_, i) => ({ id: `big-q-${i}`, kind: 'question', question: `q${i}` + '🎉'.repeat(600) }));
  local.title = 'a' + '😀𝄞'.repeat(600);
  local.cards = questions;
  local.queues = { 'overview-local-lead': Array.from({ length: 15 }, (_, i) => ({ text: `queued ${i} ` + '🚀'.repeat(1_100) })) };
  await hub.save(local);
  machine.rows = Array.from({ length: 30 }, (_, i) => [`message ${i} ` + '🌍'.repeat(4_100)]);
  const inputBytes = Buffer.byteLength(JSON.stringify([local.title, questions, local.queues, machine.rows]), 'utf8');
  assert.ok(inputBytes < 1024 * 1024, `fixture is ${inputBytes} bytes`);
  assert.ok(30 * LIMITS.recentText * 4 > LIMITS.responseBytes);
  await loadPage(local.id);
  const result = await call('thread-overview', { thread: local.id }, fast);
  const json = JSON.stringify(result);
  assert.ok(Buffer.byteLength(json, 'utf8') <= 450 * 1024, `serialized ${Buffer.byteLength(json, 'utf8')} bytes`);
  assert.deepEqual(JSON.parse(Buffer.from(json, 'utf8').toString('utf8')), result);
  assert.equal(LONE_SURROGATE.test(json), false);
  assert.deepEqual(result.waiting.map((w) => w.id), questions.map((q) => q.id));
  assert.equal(codePoints(result.title), 1000);
  assert.ok(result.title.endsWith('…'));
  assert.ok(result.waiting.every((w) => codePoints(w.text) <= 500));
  assert.ok(result.cards.every((card) => codePoints(card.title) <= 300));
  assert.equal(result.queued.length, 10);
  assert.equal(result.history.status, 'partial');
  assert.ok(result.recent.length > 0 && result.recent.length < 30);
  assert.ok(result.recent.at(-1).text.startsWith('message 29 '));
  assert.equal(result.omitted.queued, 5);
  assert.equal(result.omitted.recent, 30 - result.recent.length);
  for (const field of ['title', 'waiting.text', 'cards.title', 'queued', 'recent.text']) assert.ok(result.clipped.includes(field), field);
});

test('thread-overview 2. many ended lead sessions and no cached chat return quickly without transcript reads', async (t) => {
  const { hub, local, machine, call } = await overviewFixture();
  t.after(() => hub.close());
  local.sessions = Array.from({ length: 200 }, (_, i) => ({ name: `overview-old-lead-${i}`, role: 'lead', cli: 'claude', live: false, status: 'stopped', ended_at: '2026-12-01T00:00:00.000Z' }));
  local.cards = [{ id: 'many-q', kind: 'question', question: 'Which one?' }];
  await hub.save(local);
  const started = Date.now();
  const result = await call('thread-overview', { thread: local.id });
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  assert.equal(machine.transcriptCalls, 0);
  assert.deepEqual(result.history, { status: 'unavailable', reason: 'not-loaded' });
  assert.deepEqual(result.recent, []);
  assert.equal(result.lead_live, false);
  assert.deepEqual(result.waiting.map((w) => w.id), ['many-q']);
});

test('thread-overview 3. stalled history returns waiting IDs in time, and the thread page gzip compact read then supplies recent messages', { timeout: 20000 }, async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => { machine.stalled = false; machine.release(); return hub.close(); });
  local.cards = [{ id: 'cold-q', kind: 'question', question: 'Ship it?' }, { id: 'cold-n', kind: 'needs', title: 'Need a key' }];
  await hub.save(local);
  machine.rows = [['first message'], ['second message']];
  machine.stalled = true;
  // The thread page's request is in flight, held on the stalled transcript route.
  const page = loadThreadPage(local.id);
  for (const deadline = Date.now() + 5000; !machine.held.length && Date.now() < deadline;) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(machine.held.length, 1, 'the page request reached the stalled transcript route');
  const callsBefore = machine.transcriptCalls;
  let started = Date.now();
  const cold = await call('thread-overview', { thread: local.id }, fast);
  assert.ok(Date.now() - started < 5000, `took ${Date.now() - started} ms`);
  assert.deepEqual(cold.waiting.map((w) => w.id), ['cold-q', 'cold-n']);
  assert.deepEqual(cold.history, { status: 'unavailable', reason: 'not-loaded' });
  assert.deepEqual(cold.recent, []);
  assert.equal(machine.transcriptCalls, callsBefore, 'the overview made no transcript request');

  // The route answers and the page request completes, caching the compact latest page under its gzip key.
  machine.stalled = false;
  machine.release();
  const sent = await page;
  assert.equal(sent.status, 200);
  assert.equal(sent.headers['content-encoding'], 'gzip');
  const gzipKey = local.id + '\0' + JSON.stringify(COMPACT_LATEST) + '\0gzip';
  assert.equal(require('../app/chat-cache.js').chatCacheKey(local.id, COMPACT_LATEST, 'gzip'), gzipKey);
  assert.ok(hub.chatCache.entries.has(gzipKey), 'the thread page read cached the compact gzip page');
  assert.equal(hub.chatCache.entries.has(local.id), false, 'no plain entry exists');
  const warm = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(warm.recent.map((item) => [item.type, item.session, item.text]), [['human', 'overview-local-lead', 'first message'], ['human', 'overview-local-lead', 'second message']]);
  assert.deepEqual(warm.history, asOfHistory(hub, local, 'compact'));
  assert.deepEqual(warm.waiting.map((w) => w.id), ['cold-q', 'cold-n']);

  // Validation is in memory only: a stalled transcript route neither delays nor blocks the warm cached page.
  machine.stalled = true;
  const callsWarm = machine.transcriptCalls;
  started = Date.now();
  const stalled = await settleWithin(call('thread-overview', { thread: local.id }, fast), 5000);
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  assert.deepEqual(stalled.history, asOfHistory(hub, local, 'compact'));
  assert.deepEqual(stalled.waiting.map((w) => w.id), ['cold-q', 'cold-n']);
  assert.equal(machine.transcriptCalls, callsWarm, 'the warm overview made no transcript request');
  // The default budgets bound every wait the overview makes, with room under the ten-second native deadline.
  assert.equal(HISTORY_BUDGET_MS, 3000);
  assert.equal(STATUS_BUDGET_MS, 2000);
  assert.ok(HISTORY_BUDGET_MS + STATUS_BUDGET_MS + 2000 < 10000);
});

test('thread-overview 4. a stale cached chat entry is not used and waiting IDs still return', async (t) => {
  const { hub, local, machine, call, fast, loadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = [['old message']];
  await loadPage(local.id);
  const entry = hub.chatCache.entries.get(local.id);
  await hub.save({ ...local, cards: [{ id: 'late-q', kind: 'question', question: 'Changed after caching?' }] });
  // Keep the pre-change entry, as a page read that raced the write could have left it.
  hub.chatCache.entries.set(local.id, entry);
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.history, { status: 'unavailable', reason: 'stale' });
  assert.deepEqual(result.recent, []);
  assert.deepEqual(result.waiting.map((w) => w.id), ['late-q']);
});

test('thread-overview 5. crowded waiting cards and queues are bounded with waiting cards first', async (t) => {
  const { hub, local, call, fast } = await overviewFixture();
  t.after(() => hub.close());
  const plain = Array.from({ length: 5 }, (_, i) => ({ id: `art-${i}`, kind: 'artifact', title: `Artifact ${i}` }));
  const asks = Array.from({ length: 60 }, (_, i) => ({ id: `ask-${i}`, kind: i % 2 ? 'needs' : 'question', ...(i % 2 ? { title: `Needs ${i}` } : { question: `Question ${i}` }) }));
  local.cards = [...plain, ...asks];
  local.queues = { 'overview-local-lead': Array.from({ length: 40 }, (_, i) => ({ text: `queued ${i}` })) };
  await hub.save(local);
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.waiting.map((w) => w.id), asks.slice(0, 25).map((card) => card.id));
  assert.deepEqual(result.cards.map((card) => card.id), asks.slice(0, 25).map((card) => card.id));
  assert.deepEqual(result.cards.slice(0, 2), [{ id: 'ask-0', kind: 'question', title: 'Question 0' }, { id: 'ask-1', kind: 'needs', title: 'Needs 1' }]);
  assert.deepEqual(result.queued, Array.from({ length: 10 }, (_, i) => `queued ${i}`));
  assert.deepEqual(result.omitted, { waiting: 35, cards: 40, queued: 30 });
  assert.equal(result.clipped, undefined);
});

test('thread-overview 6. a verified unopened stub keeps the thread read context and attachments; an opened thread omits them', async (t) => {
  const { hub, local, call, fast } = await overviewFixture();
  t.after(() => hub.close());
  hub.chat = async () => ({ items: [] });
  const stub = { ...emptyThread({ machine: 'hub', project: OVERVIEW_PROJECT }), stub: true, sessions: [], context: 'Place this stub on the board.', uploaded_files: ['/tmp/overview/a.png', '/tmp/overview/b.pdf'] };
  await hub.save(stub);
  const full = await call('thread', { thread: stub.id });
  const brief = await call('thread-overview', { thread: stub.id }, fast);
  assert.equal(full.context, 'Place this stub on the board.');
  assert.equal(brief.context, full.context);
  assert.deepEqual(brief.attachments, ['/tmp/overview/a.png', '/tmp/overview/b.pdf']);
  assert.deepEqual(brief.attachments, full.attachments);

  await hub.save({ ...stub, context: 'é' + 'x'.repeat(20_000), uploaded_files: Array.from({ length: 60 }, (_, i) => `/tmp/overview/file-${i}.png`) });
  const big = await call('thread-overview', { thread: stub.id }, fast);
  const fullBig = await call('thread', { thread: stub.id });
  assert.ok(Buffer.byteLength(big.context, 'utf8') <= 16 * 1024);
  assert.ok(fullBig.context.startsWith(big.context.slice(0, -1)));
  assert.deepEqual(big.attachments, fullBig.attachments.slice(0, 50));
  assert.equal(big.omitted.attachments, 10);
  assert.ok(big.clipped.includes('context'));

  const opened = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(Object.hasOwn(opened, 'context'), false);
  assert.equal(Object.hasOwn(opened, 'attachments'), false);
});

test('thread-overview 7. project scope refusals and card cleaning match the thread read', async (t) => {
  const { hub, local, outside, call, fast } = await overviewFixture();
  t.after(() => hub.close());
  hub.chat = async () => ({ items: [] });
  for (const id of [outside.id, 'missing-thread']) {
    const full = await call('thread', { thread: id }).catch((error) => error);
    const brief = await call('thread-overview', { thread: id }, fast).catch((error) => error);
    assert.equal(full.status, 403);
    assert.deepEqual([brief.status, brief.message], [full.status, full.message]);
  }
  local.cards = [
    { id: 'leak-q', kind: 'question', question: `Merge ${outside.id} first?` },
    { id: 'leak-a', kind: 'artifact', title: `Notes for ${outside.id}`, text: 'local text' },
    { id: 'safe-q', kind: 'question', question: 'Local question' },
  ];
  await hub.save(local);
  const full = await call('thread', { thread: local.id });
  const brief = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(JSON.stringify(brief).includes(outside.id), false);
  assert.deepEqual(brief.cards.map((card) => card.id).sort(), full.cards.map((card) => card.id).sort());
  assert.deepEqual(brief.waiting, full.waiting);
  assert.deepEqual(brief.cards.find((card) => card.id === 'leak-q'), { id: 'leak-q', kind: 'question', title: null });
  assert.deepEqual(brief.cards.find((card) => card.id === 'leak-a'), { id: 'leak-a', kind: 'artifact', title: 'local text' });
});

test('thread-overview 8. follow-update turns may read thread-overview exactly where they may read thread', async (t) => {
  const c = await setup();
  t.after(() => close(c));
  const src = await seedThread(c, { title: 'Overview scope source' });
  const other = await seedThread(c, { title: 'Overview other source' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  hub.call = async () => ({ ok: true });
  hub.chat = async () => ({ items: [] });
  const del = await projectDelegation.delegate(hub, pl, src.id, { target_finish: 'pr_built' });
  await hub.updateThread(pl, (doc) => {
    addReadyLead(doc, 'wc-pl-ov');
    doc.sessions.find((s) => s.name === 'wc-pl-ov')._follow_update_turn = {
      submit_id: 'sub-ov',
      protocol: 'enrolled',
      follow_update_delegated: true,
      delegated_targets: [{ thread_id: src.id, delegation_id: del.delegation.delegation_id }],
      state: 'active',
      at: '2026-12-14T01:00:00.000Z',
    };
  });
  const dispatch = (action, extra) => projectLeadActions.dispatch(hub, { calling_session: 'wc-pl-ov', action, ...extra }, 'hub', { overview: { historyBudgetMs: 1000, statusBudgetMs: 1000 } });
  // The turns are fenced: a delegated turn may not act on another thread and a read-only turn may not act at all.
  await assert.rejects(dispatch('dismiss', { thread: other.id, card: 'none', follow_update_submit_id: 'sub-ov' }), { status: 403, message: 'follow update turns may only act on the delegated thread' });
  await assert.rejects(dispatch('dismiss', { thread: src.id, card: 'none', follow_update_submit_id: 'sub-wrong' }), { status: 403, message: 'follow update turns are read-only' });
  for (const submit of ['sub-ov', 'sub-wrong']) {
    for (const target of [src.id, other.id]) {
      assert.equal((await dispatch('thread', { thread: target, follow_update_submit_id: submit })).id, target);
      assert.equal((await dispatch('thread-overview', { thread: target, follow_update_submit_id: submit })).id, target);
    }
  }
  const stale = { calling_session: 'wc-pl-ended', action: 'thread', thread: src.id, follow_update_submit_id: 'sub-ov' };
  for (const action of ['thread', 'thread-overview']) {
    await assert.rejects(projectLeadActions.dispatch(hub, { ...stale, action }, 'hub'), { status: 403, message: 'only a project lead may do that' });
  }
  await require('../app/settings.js').update(hub, (value) => { value.project_leads = 'off'; });
  for (const action of ['thread', 'thread-overview']) {
    await assert.rejects(dispatch(action, { thread: src.id, follow_update_submit_id: 'sub-ov' }), { status: 403, message: 'project leads are off' });
  }
});

test('thread-overview 9. the CLI thread read keeps its full cards, queued and recent fields', async (t) => {
  const { hub, local, call, fast } = await overviewFixture();
  t.after(() => hub.close());
  const question = { id: 'cli-q', kind: 'question', question: 'Full question text', options: ['A', 'B'] };
  local.cards = [question];
  local.queues = { 'overview-local-lead': [{ text: 'queued for lead' }] };
  await hub.save(local);
  hub.chat = async () => ({ thread: local, items: [{ type: 'human', text: 'hello', at: '2026-12-14T00:00:00.000Z' }, { type: 'tool', text: 'hidden' }] });
  const full = await call('thread', { thread: local.id });
  assert.deepEqual(full.cards, [question]);
  assert.deepEqual(full.queued, ['queued for lead']);
  assert.deepEqual(full.recent, [{ type: 'human', text: 'hello', at: '2026-12-14T00:00:00.000Z' }]);
  assert.deepEqual(full.waiting, [{ id: 'cli-q', kind: 'question', text: 'Full question text' }]);
  for (const field of ['history', 'omitted', 'clipped', 'note']) assert.equal(Object.hasOwn(full, field), false, field);
  const brief = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(brief.cards, [{ id: 'cli-q', kind: 'question', title: 'Full question text' }]);
  await assert.rejects(assistantActions.run(hub, { action: 'thread-overview', thread: local.id }, { include: () => true, target: async () => {} }), { status: 400, message: 'unsupported assistant action' });
});

test('thread-overview 10. eligible pre-import messages in the cached page stay in recent history', async (t) => {
  const { hub, local, machine, call, fast, loadPage } = await overviewFixture();
  t.after(() => hub.close());
  local.imported = { at: '2026-04-01T12:00:00.000Z' };
  await hub.save(local);
  machine.rows = [['before import', '2026-04-01T11:00:00.000Z'], ['after import', '2026-04-01T13:00:00.000Z']];
  await loadPage(local.id);
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.recent.map((item) => [item.text, item.at]), [['before import', '2026-04-01T11:00:00.000Z'], ['after import', '2026-04-01T13:00:00.000Z']]);
  assert.deepEqual(result.history, asOfHistory(hub, local, 'full'));
});

test('thread-overview 11. an identity compact thread page read supplies recent messages', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = [['identity one'], ['identity two']];
  const sent = await loadThreadPage(local.id, { gzip: false });
  assert.equal(sent.status, 200);
  assert.equal(sent.headers['content-encoding'], undefined);
  assert.ok(hub.chatCache.entries.has(local.id + '\0' + JSON.stringify(COMPACT_LATEST)), 'the page read cached the identity compact page');
  assert.equal(hub.chatCache.entries.size, 1);
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.recent.map((item) => item.text), ['identity one', 'identity two']);
  assert.deepEqual(result.history, asOfHistory(hub, local, 'compact'));
});

test('thread-overview 12. a plain full chat entry from the non-compact route is still used', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = [['plain one'], ['plain two']];
  assert.equal((await loadThreadPage(local.id, { compact: false })).status, 200);
  assert.ok(hub.chatCache.entries.has(local.id + '\0gzip'), 'the full read cached its gzip body');
  assert.equal(hub.chatCache.entries.size, 1);
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.recent.map((item) => item.text), ['plain one', 'plain two']);
  assert.deepEqual(result.history, asOfHistory(hub, local, 'full'));
});

test('thread-overview 13. a compact page read with pending sends is not used', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = [['pending one']];
  assert.equal((await loadThreadPage(local.id, { query: '&pending=q-unconfirmed' })).status, 200);
  const pendingQuery = require('../app/compact.js').normalizeQuery(new URLSearchParams('compact=1&pending=q-unconfirmed'));
  assert.ok(hub.chatCache.entries.has(require('../app/chat-cache.js').chatCacheKey(local.id, pendingQuery, 'gzip')), 'the pending page was cached');
  assert.equal(hub.chatCache.entries.size, 1);
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.history, { status: 'unavailable', reason: 'not-loaded' });
  assert.deepEqual(result.recent, []);
});

test('thread-overview 14. a compact gzip page wins over a plain entry for the same thread', async (t) => {
  const { hub, local, machine, call, fast, loadPage, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = [['shared one'], ['shared two']];
  await loadPage(local.id);
  assert.equal((await loadThreadPage(local.id)).status, 200);
  assert.ok(hub.chatCache.entries.has(local.id));
  assert.ok(hub.chatCache.entries.has(require('../app/chat-cache.js').chatCacheKey(local.id, COMPACT_LATEST, 'gzip')));
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.recent.map((item) => item.text), ['shared one', 'shared two']);
  assert.deepEqual(result.history, asOfHistory(hub, local, 'compact'));
});

test('thread-overview 15. a compact page with older rows and few messages reports partial history', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = Array.from({ length: 20 }, (_, i) => [`early ${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()]);
  // Later cards fill most of the 50-row latest page, so only the newest five messages are on it.
  local.cards = Array.from({ length: 45 }, (_, i) => ({ id: `late-art-${i}`, kind: 'artifact', title: `Artifact ${i}`, at: new Date(Date.UTC(2026, 0, 2, 0, i)).toISOString() }));
  await hub.save(local);
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.recent.map((item) => item.text), ['early 15', 'early 16', 'early 17', 'early 18', 'early 19']);
  assert.deepEqual(result.history, asOfHistory(hub, local, 'compact'));
});

test('thread-overview 16. a stalled plan-status lookup does not hold back waiting IDs and the history marker', async (t) => {
  const { hub, local, call } = await overviewFixture();
  t.after(() => hub.close());
  const views = require('../app/views.js');
  const original = views.currentStatus;
  t.after(() => { views.currentStatus = original; });
  let stalledLookups = 0;
  // This thread's plan-status lookup never settles; every other thread's runs as usual.
  views.currentStatus = (target, snapshot, ...rest) => {
    if (snapshot?.id === local.id) { stalledLookups += 1; return new Promise(() => {}); }
    return original(target, snapshot, ...rest);
  };
  local.slug = 'overview-stalled-plan';
  local.cards = [{ id: 'stall-q', kind: 'question', question: 'Still waiting?' }];
  await hub.save(local);
  const budgets = { overview: { historyBudgetMs: 3000, statusBudgetMs: 1000 } };
  const started = Date.now();
  const result = await settleWithin(call('thread-overview', { thread: local.id }, budgets), 8000);
  const elapsed = Date.now() - started;
  assert.ok(stalledLookups >= 1, 'the stalled lookup was reached');
  assert.ok(elapsed < 1000 + 1500, `took ${elapsed} ms; the budgets sum to 4000 ms`);
  assert.deepEqual(result.waiting.map((w) => w.id), ['stall-q']);
  assert.deepEqual(result.history, { status: 'unavailable', reason: 'not-loaded' });
});

test('thread-overview 17. a pending project action holding the action fence does not delay the overview', async (t) => {
  const { hub, local, call, fast } = await overviewFixture();
  t.after(() => hub.close());
  local.cards = [{ id: 'fence-q', kind: 'question', question: 'Behind the fence?' }];
  await hub.save(local);
  let release;
  const held = require('../app/project-lead-fence.js').withActionFence(hub, 'hub', OVERVIEW_PROJECT, () => new Promise((resolve) => { release = resolve; }));
  t.after(() => release?.());
  for (const deadline = Date.now() + 2000; !release && Date.now() < deadline;) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(release, 'the long action entered the fence');
  // A fenced action queues behind it.
  let fencedSettled = false;
  const fenced = call('threads').catch(() => null).finally(() => { fencedSettled = true; });
  const started = Date.now();
  const result = await settleWithin(call('thread-overview', { thread: local.id }, fast), 5000);
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  assert.deepEqual(result.waiting.map((w) => w.id), ['fence-q']);
  assert.equal(fencedSettled, false, 'the fenced action is still queued');
  release();
  await settleWithin(held, 2000);
  await settleWithin(fenced, 5000);
});

test('thread-overview 18. an evicted parsed transcript makes the warm cached page stale with no transcript or sent-spill read', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = [['kept one'], ['kept two']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const warm = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(warm.history, asOfHistory(hub, local, 'compact'));
  const key = `${local.machine}/overview-local-lead`;
  assert.ok(hub.transcripts.has(key), 'the page read parsed the lead transcript');
  hub.transcripts.delete(key);
  const requests = [];
  const machineCall = hub.call;
  hub.call = async (name, route, ...rest) => { requests.push(route); return machineCall(name, route, ...rest); };
  let sentReads = 0;
  const readSent = hub.state.readSent;
  hub.state.readSent = async (...args) => { sentReads += 1; return readSent.apply(hub.state, args); };
  const result = await settleWithin(call('thread-overview', { thread: local.id }, fast), 5000);
  assert.ok(hub.chatCache.entries.has(require('../app/chat-cache.js').chatCacheKey(local.id, COMPACT_LATEST, 'gzip')), 'the cached page is still present');
  assert.deepEqual(result.history, { status: 'unavailable', reason: 'stale' });
  assert.deepEqual(result.recent, []);
  assert.deepEqual(requests.filter((route) => route.includes('/transcript')), []);
  assert.equal(sentReads, 0);
});

test('thread-overview 19. a stale compact entry does not hide a fresh plain entry from the non-compact route', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  const compactKey = require('../app/chat-cache.js').chatCacheKey(local.id, COMPACT_LATEST, 'gzip');
  machine.rows = [['first message']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const warm = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(warm.history, asOfHistory(hub, local, 'compact'));
  const compactEntry = hub.chatCache.entries.get(compactKey);
  // A new transcript message makes the compact page's proof fail; the plain page is then refreshed.
  machine.rows = [['first message'], ['second message']];
  machine.gen = 'g2';
  assert.equal((await loadThreadPage(local.id, { compact: false })).status, 200);
  assert.equal(hub.chatCache.entries.get(compactKey), compactEntry, 'the stale compact page is still cached');
  assert.ok(hub.chatCache.entries.has(local.id + '\0gzip'), 'the plain page is cached');
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(result.recent.map((item) => item.text), ['first message', 'second message']);
  assert.deepEqual(result.history, asOfHistory(hub, local, 'full'));
});

test('thread-overview 20. no passing entry reports stale, not-loaded or timed-out within one shared budget', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  const chatCache = require('../app/chat-cache.js');
  assert.deepEqual((await call('thread-overview', { thread: local.id }, fast)).history, { status: 'unavailable', reason: 'not-loaded' });
  machine.rows = [['cached message']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  assert.equal((await loadThreadPage(local.id, { compact: false })).status, 200);
  const kept = new Map(hub.chatCache.entries);
  assert.equal(kept.size, 2);
  // Both entries survive a thread change, as page reads that raced the write could have left them.
  await hub.save({ ...local, cards: [{ id: 'after-q', kind: 'question', question: 'Changed?' }] });
  for (const [key, entry] of kept) hub.chatCache.entries.set(key, entry);
  const stale = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(stale.history, { status: 'unavailable', reason: 'stale' });
  assert.deepEqual(stale.recent, []);
  assert.deepEqual(stale.waiting.map((w) => w.id), ['after-q']);

  // Fresh pages whose proofs never settle: the two proofs share the one history budget.
  hub.chatCache.entries.clear();
  assert.equal((await loadThreadPage(local.id)).status, 200);
  assert.equal((await loadThreadPage(local.id, { compact: false })).status, 200);
  assert.equal(hub.chatCache.entries.size, 2);
  const original = chatCache.isDynamicProofCurrent;
  t.after(() => { chatCache.isDynamicProofCurrent = original; });
  let proofs = 0;
  chatCache.isDynamicProofCurrent = () => { proofs += 1; return new Promise(() => {}); };
  const started = Date.now();
  const timed = await settleWithin(call('thread-overview', { thread: local.id }, { overview: { historyBudgetMs: 1000, statusBudgetMs: 1000 } }), 5000);
  const elapsed = Date.now() - started;
  assert.equal(proofs, 2, 'both entries were tried');
  assert.ok(elapsed < 1800, `took ${elapsed} ms against a 1000 ms history budget`);
  assert.deepEqual(timed.history, { status: 'unavailable', reason: 'timed-out' });
  assert.deepEqual(timed.waiting.map((w) => w.id), ['after-q']);
});

test('thread-overview 21. peer history keeps the newest ten entries from the thread read with clipped text', async (t) => {
  const { hub, local, call, fast } = await overviewFixture();
  t.after(() => hub.close());
  hub.chat = async () => ({ items: [] });
  const none = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(Object.hasOwn(none, 'peer_log'), false);
  assert.equal(none.omitted?.peer_log, undefined);
  local.peer_log = Array.from({ length: 12 }, (_, i) => ({ at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), thread: local.id, direction: i % 2 ? 'sent' : 'received', session: 'overview-local-lead', text: i === 7 ? 'long ' + '🦊'.repeat(600) : `peer ${i}` }));
  await hub.save(local);
  const full = await call('thread', { thread: local.id });
  const brief = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(full.peer_log.length, 12);
  const expected = full.peer_log.slice(-10).map((entry) => entry.text.length > 500 ? { ...entry, text: 'long ' + '🦊'.repeat(494) + '…' } : entry);
  assert.deepEqual(brief.peer_log, expected);
  assert.deepEqual(brief.peer_log.map((entry) => entry.text.slice(0, 7)), ['peer 2', 'peer 3', 'peer 4', 'peer 5', 'peer 6', 'long 🦊', 'peer 8', 'peer 9', 'peer 10', 'peer 11']);
  assert.equal(codePoints(brief.peer_log[5].text), 500);
  assert.equal(brief.omitted.peer_log, 2);
  assert.ok(brief.clipped.includes('peer_log.text'));
});

test('thread-overview 22. cross-project peer history is cleaned as in the thread read', async (t) => {
  const { hub, local, outside, call, fast } = await overviewFixture();
  t.after(() => hub.close());
  hub.chat = async () => ({ items: [] });
  local.peer_log = [
    { at: '2026-12-01T00:00:00.000Z', thread: outside.id, direction: 'received', session: 'outside-peer-lead', text: 'outside peer secret words' },
    { at: '2026-12-01T00:01:00.000Z', thread: local.id, direction: 'sent', session: 'overview-local-lead', text: 'inside peer words' },
  ];
  await hub.save(local);
  const full = await call('thread', { thread: local.id });
  const brief = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(full.peer_log.map((entry) => entry.text), ['inside peer words']);
  assert.deepEqual(brief.peer_log, full.peer_log);
  const json = JSON.stringify(brief);
  for (const leak of [outside.id, 'outside peer secret words', 'outside-peer-lead']) assert.equal(json.includes(leak), false, leak);
});

test('thread-overview 23. the byte guard drops the oldest peer history after queue texts and before cards', async (t) => {
  const { hub, local, call, fast } = await overviewFixture();
  t.after(() => hub.close());
  hub.chat = async () => ({ items: [] });
  local.cards = [
    ...Array.from({ length: 3 }, (_, i) => ({ id: `guard-q-${i}`, kind: 'question', question: `Question ${i}` })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: `guard-art-${i}`, kind: 'artifact', title: `Artifact ${i}` })),
  ];
  local.queues = { 'overview-local-lead': Array.from({ length: 4 }, (_, i) => ({ text: `queued ${i}` })) };
  local.peer_log = Array.from({ length: 10 }, (_, i) => ({ at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(), thread: local.id, direction: 'sent', session: 'overview-local-lead', text: `peer ${i} ` + 'é'.repeat(400) }));
  await hub.save(local);
  const base = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(base.peer_log.length, 10);
  assert.equal(base.cards.length, 8);
  const cap = Buffer.byteLength(JSON.stringify(base), 'utf8') - 500;
  const original = LIMITS.responseBytes;
  t.after(() => { LIMITS.responseBytes = original; });
  LIMITS.responseBytes = cap;
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.ok(Buffer.byteLength(JSON.stringify(result), 'utf8') <= cap);
  assert.deepEqual(result.queued, []);
  assert.equal(result.omitted.queued, 4);
  assert.ok(result.omitted.peer_log >= 1);
  assert.deepEqual(result.peer_log, base.peer_log.slice(result.omitted.peer_log));
  assert.deepEqual(result.cards, base.cards);
  assert.equal(result.omitted.cards, undefined);
});

test('thread-overview 24. a live lead\'s cached page is partial as of the hub\'s last transcript read after the transcript advances', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  let clock = Date.parse('2026-12-01T10:00:00.000Z');
  hub.now = () => clock;
  machine.rows = [['first message']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  assert.equal(hub.transcripts.get(`${local.machine}/overview-local-lead`).provedAt, Date.parse('2026-12-01T10:00:00.000Z'));
  // The live transcript gains a message with no page poll, and time moves on.
  machine.rows = [['first message'], ['second message']];
  machine.gen = 'g2';
  clock += 1000;
  const callsBefore = machine.transcriptCalls;
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(machine.transcriptCalls, callsBefore, 'the overview made no transcript request');
  assert.equal(result.lead_live, true);
  assert.deepEqual(result.recent.map((item) => item.text), ['first message']);
  assert.deepEqual(result.history, { status: 'partial', source: 'compact', reason: 'as-of', as_of: '2026-12-01T10:00:00.000Z' });
});

test('thread-overview 25. a cached page whose lead has ended stays complete with no as-of time', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  local.sessions = [{ ...local.sessions[0], live: false, ready: false, status: 'stopped', ended_at: '2026-12-01T00:00:00.000Z' }];
  await hub.save(local);
  machine.rows = [['ended one'], ['ended two']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  assert.ok(hub.transcripts.has(`${local.machine}/overview-local-lead`), 'the page read parsed the ended lead transcript');
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(result.lead_live, false);
  assert.deepEqual(result.recent.map((item) => item.text), ['ended one', 'ended two']);
  assert.deepEqual(result.history, { status: 'complete', source: 'compact' });
});

test('thread-overview 26. a live lead with no readable transcript read time is partial as-of with no time', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = [['kept message']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const key = `${local.machine}/overview-local-lead`;
  const entry = hub.transcripts.get(key);
  const provedAt = entry.provedAt;
  // The proof checks the parsed object, not the time: a non-numeric provedAt still passes it.
  entry.provedAt = undefined;
  const noTime = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(noTime.recent.map((item) => item.text), ['kept message']);
  assert.deepEqual(noTime.history, { status: 'partial', source: 'compact', reason: 'as-of' });
  entry.provedAt = provedAt;
  // The proof needs the store entry, so drop it only once the real proof has passed, as an eviction in between would.
  const chatCache = require('../app/chat-cache.js');
  const original = chatCache.isDynamicProofCurrent;
  t.after(() => { chatCache.isDynamicProofCurrent = original; });
  let proved = 0;
  chatCache.isDynamicProofCurrent = async (...args) => { const ok = await original(...args); if (ok) proved += 1; hub.transcripts.delete(key); return ok; };
  const missing = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(proved, 1, 'the real proof passed');
  assert.equal(hub.transcripts.has(key), false);
  assert.deepEqual(missing.recent.map((item) => item.text), ['kept message']);
  assert.deepEqual(missing.history, { status: 'partial', source: 'compact', reason: 'as-of' });
});

test('thread-overview 27. the byte guard keeps the as-of reason and time on a live thread', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  machine.rows = Array.from({ length: 6 }, (_, i) => [`guard message ${i} ` + 'é'.repeat(300)]);
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const expected = asOfHistory(hub, local, 'compact');
  const base = await call('thread-overview', { thread: local.id }, fast);
  assert.equal(base.recent.length, 6);
  assert.deepEqual(base.history, expected);
  const cap = Buffer.byteLength(JSON.stringify(base), 'utf8') - 300;
  const original = LIMITS.responseBytes;
  t.after(() => { LIMITS.responseBytes = original; });
  LIMITS.responseBytes = cap;
  const result = await call('thread-overview', { thread: local.id }, fast);
  assert.ok(Buffer.byteLength(JSON.stringify(result), 'utf8') <= cap);
  assert.ok(result.omitted.recent >= 1 && result.recent.length < 6);
  assert.deepEqual(result.history, expected);
});

// Counts hub-wide thread scans, polling-file reads and thread re-reads made only while the overview's cache proof
// runs. `mapRows` changes the polling rows the proof is given.
function countProofReads(t, hub, { mapRows } = {}) {
  const chatCache = require('../app/chat-cache.js');
  const counts = { proofs: 0, scans: 0, files: 0, snapshots: [] };
  let inProof = 0;
  const original = chatCache.isDynamicProofCurrent;
  chatCache.isDynamicProofCurrent = async (proofHub, id, thread, deps, notices, options = {}) => {
    counts.proofs += 1;
    inProof += 1;
    const rows = mapRows && Array.isArray(options.pollingThreads) ? mapRows(options.pollingThreads) : options.pollingThreads;
    try { return await original(proofHub, id, thread, deps, notices, { ...options, pollingThreads: rows }); } finally { inProof -= 1; }
  };
  const { pollingThreads, allThreads, threadSnapshot } = hub;
  const pollingFile = hub.state._pollingFile;
  hub.pollingThreads = function (...args) { if (inProof) counts.scans += 1; return pollingThreads.apply(this, args); };
  hub.allThreads = function (...args) { if (inProof) counts.scans += 1; return allThreads.apply(this, args); };
  hub.threadSnapshot = function (id, ...args) { if (inProof) counts.snapshots.push(id); return threadSnapshot.call(this, id, ...args); };
  hub.state._pollingFile = function (...args) { if (inProof) counts.files += 1; return pollingFile.apply(this, args); };
  t.after(() => {
    chatCache.isDynamicProofCurrent = original;
    delete hub.pollingThreads; delete hub.allThreads; delete hub.threadSnapshot; delete hub.state._pollingFile;
  });
  return counts;
}
const overviewProjectLead = async (hub) => (await hub.pollingThreads()).find((row) => row.project_lead && row.project === OVERVIEW_PROJECT);
const cachedDelegationKey = (hub, id) => hub.chatCache.entries.get(require('../app/chat-cache.js').chatCacheKey(id, COMPACT_LATEST, 'gzip')).deps.delegationKey;

test('thread-overview 28. the history proof reuses the overview\'s polling rows and reads no unrelated thread', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  // Twenty unrelated threads: half in other projects (some on another machine), half in the same project with no delegation.
  for (let i = 0; i < 20; i++) {
    const project = i % 2 ? OVERVIEW_PROJECT : `/tmp/overview-unrelated-${i}`;
    await hub.save({ ...emptyThread({ machine: i % 4 === 0 ? 'remote' : 'hub', project }), title: `Unrelated ${i}` });
  }
  machine.rows = [['cached one'], ['cached two']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const counts = countProofReads(t, hub);
  const result = await call('thread-overview', { thread: local.id }, fast);
  // Before the fix this proof made one scan and 23 polling-file reads.
  assert.deepEqual(counts, { proofs: 1, scans: 0, files: 0, snapshots: [local.id] });
  assert.equal(result.lead_live, true);
  assert.deepEqual(result.recent.map((item) => item.text), ['cached one', 'cached two']);
  assert.deepEqual(result.history, asOfHistory(hub, local, 'compact'));
});

test('thread-overview 29. a delegation added, changed or stopped after the page was cached makes cached history stale', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  const pl = await overviewProjectLead(hub);
  machine.rows = [['cached message']];
  // Cache the page, check the overview uses it, change the delegation with no page poll, then expect stale.
  const warmThenStale = async (change, label) => {
    assert.equal((await loadThreadPage(local.id)).status, 200);
    const warm = await call('thread-overview', { thread: local.id }, fast);
    assert.deepEqual(warm.recent.map((item) => item.text), ['cached message'], `${label}: warm before the change`);
    assert.deepEqual(warm.history, asOfHistory(hub, local, 'compact'), `${label}: warm before the change`);
    const key = cachedDelegationKey(hub, local.id);
    await change();
    const stale = await call('thread-overview', { thread: local.id }, fast);
    assert.deepEqual(stale.history, { status: 'unavailable', reason: 'stale' }, label);
    assert.deepEqual(stale.recent, [], label);
    return key;
  };
  const before = await warmThenStale(() => projectDelegation.delegate(hub, pl.id, local.id, { target_finish: 'plan_ready', nowIso: '2026-12-14T01:00:00.000Z' }), 'added');
  assert.equal(before, '');
  const active = await warmThenStale(() => projectDelegation.delegate(hub, pl.id, local.id, { target_finish: 'pr_built', nowIso: '2026-12-14T01:05:00.000Z' }), 'updated');
  assert.notEqual(active, '');
  const updated = await warmThenStale(() => projectDelegation.stopFromUi(hub, pl.id, local.id, { nowIso: '2026-12-14T01:10:00.000Z' }), 'stopped');
  assert.notEqual(updated, active);
});

test('thread-overview 30. a project-lead row without polling facts is re-read fresh, so its delegation is still seen', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  const pl = await overviewProjectLead(hub);
  await projectDelegation.delegate(hub, pl.id, local.id, { target_finish: 'plan_ready', nowIso: '2026-12-14T01:00:00.000Z' });
  // Saved after the delegation, so these rows come first: another project's lead and plain threads.
  const otherPl = { ...emptyThread({ machine: 'hub', project: '/tmp/overview-other-project' }), project_lead: true };
  await hub.save(otherPl);
  for (let i = 0; i < 5; i++) await hub.save({ ...emptyThread({ machine: 'hub', project: OVERVIEW_PROJECT }), title: `Plain ${i}` });
  machine.rows = [['delegated message']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const key = cachedDelegationKey(hub, local.id);
  assert.notEqual(key, '', 'the page was cached while the delegation was active');
  assert.equal(await projectDelegation.cacheKeyForTarget(hub, local.id), key, 'the full lookup sees the same delegation');
  const { POLLING_FACTS } = require('../app/polling.js');
  // The proof gets the overview's rows with every row's polling facts missing.
  const counts = countProofReads(t, hub, { mapRows: (rows) => rows.map((row) => { const copy = { ...row }; delete copy[POLLING_FACTS]; return copy; }) });
  const result = await call('thread-overview', { thread: local.id }, fast);
  // The target, then only project-lead rows until the delegating lead matches; plain rows are skipped in memory.
  assert.deepEqual(counts, { proofs: 1, scans: 0, files: 0, snapshots: [local.id, otherPl.id, pl.id] });
  assert.deepEqual(result.recent.map((item) => item.text), ['delegated message']);
  assert.deepEqual(result.history, asOfHistory(hub, local, 'compact'));
});

// The page poll through the real chat route while the machine transcript route fails, so the stored parse is reused.
async function failedPoll(machine, loadThreadPage, id) {
  machine.failing = true;
  const callsBefore = machine.transcriptCalls;
  await loadThreadPage(id);
  assert.ok(machine.transcriptCalls > callsBefore, 'the page poll tried the machine transcript route');
  machine.failing = false;
}

test('thread-overview 32. a failed transcript refresh keeps the cached page and its as-of time', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  let clock = Date.parse('2026-12-01T10:00:00.000Z');
  hub.now = () => clock;
  machine.rows = [['first message']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const before = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(before.recent.map((item) => item.text), ['first message']);
  assert.deepEqual(before.history, { status: 'partial', source: 'compact', reason: 'as-of', as_of: '2026-12-01T10:00:00.000Z' });
  // Five seconds on, the machine transcript read fails and the page poll falls back to the stored parse.
  clock += 5000;
  await failedPoll(machine, loadThreadPage, local.id);
  assert.equal(hub.transcripts.get(`${local.machine}/overview-local-lead`).lastRead, clock, 'the fallback ran and touched the entry');
  const after = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(after.recent, before.recent);
  assert.deepEqual(after.history, before.history);
});

test('thread-overview 33. a proved transcript read after a failure advances the as-of time', async (t) => {
  const { hub, local, machine, call, fast, loadThreadPage } = await overviewFixture();
  t.after(() => hub.close());
  let clock = Date.parse('2026-12-01T10:00:00.000Z');
  hub.now = () => clock;
  // The machine answers a conditional read of the current generation and end with an unchanged reply.
  const machineCall = hub.call;
  hub.call = async (name, route, ...rest) => {
    const reply = await machineCall(name, route, ...rest);
    return reply?.data !== undefined && route.includes(`known=${encodeURIComponent(`${reply.gen}:${reply.end}`)}`) ? { unchanged: true, gen: reply.gen, end: reply.end } : reply;
  };
  machine.rows = [['first message']];
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const key = `${local.machine}/overview-local-lead`;
  const entry = hub.transcripts.get(key);
  clock += 5000;
  await failedPoll(machine, loadThreadPage, local.id);
  assert.equal((await call('thread-overview', { thread: local.id }, fast)).history.as_of, '2026-12-01T10:00:00.000Z');
  // The machine answers again with an unchanged transcript: the proved read time advances.
  clock += 2000;
  assert.equal((await loadThreadPage(local.id)).status, 200);
  assert.equal(hub.transcripts.get(key), entry, 'the unchanged reply kept the stored entry');
  const unchanged = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(unchanged.recent.map((item) => item.text), ['first message']);
  assert.deepEqual(unchanged.history, { status: 'partial', source: 'compact', reason: 'as-of', as_of: '2026-12-01T10:00:07.000Z' });
  // A line is appended. Before a poll the cached page keeps its proved time, as in test 24.
  machine.rows = [['first message'], ['second message']];
  machine.gen = 'g2';
  clock += 1000;
  const waiting = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(waiting.recent.map((item) => item.text), ['first message']);
  assert.equal(waiting.history.as_of, '2026-12-01T10:00:07.000Z');
  // The page poll reads the new line: the refreshed page carries it, as of that read.
  assert.equal((await loadThreadPage(local.id)).status, 200);
  const refreshed = await call('thread-overview', { thread: local.id }, fast);
  assert.deepEqual(refreshed.recent.map((item) => item.text), ['first message', 'second message']);
  assert.deepEqual(refreshed.history, { status: 'partial', source: 'compact', reason: 'as-of', as_of: '2026-12-01T10:00:08.000Z' });
});

test('17. project lead start and save-idea carry --base to the thread, and nothing without it', async (t) => {
  const msgFile = path.join(await makeDir('start-base-cli-'), 'msg.txt');
  await fs.writeFile(msgFile, 'Work');
  for (const operation of ['start', 'save-idea']) {
    assert.deepEqual(wc.assistantRequest(operation, ['--message-file', msgFile, '--base', 'dev'], true).body.base, ['dev']);
    assert.equal(Object.hasOwn(wc.assistantRequest(operation, ['--message-file', msgFile], true).body, 'base'), false);
  }

  const c = await setup();
  t.after(() => close(c));
  await seedThread(c, { title: 'Seed' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-17'));
  hub.call = async (_m, p) => p === '/v1/sessions/start'
    ? { name: 'wc-new-lead', status: 'running', live: true }
    : { checked: { ok: true, path: PROJECT }, ok: true };
  const act = (action, extra) => projectLeadActions.dispatch(hub, { action, message: 'Work', calling_session: 'wc-pl-17', ...extra }, 'hub');

  for (const action of ['start', 'save-idea']) {
    const chosen = await hub.thread((await act(action, { base: ['dev'] })).thread);
    assert.deepEqual(chosen.base_choice, { primary: 'dev' }, action);
    if (action === 'start') assert.equal(chosen.base_branch, 'dev');
    const plain = await hub.thread((await act(action, {})).thread);
    assert.equal(plain.base_choice, undefined, action);
    assert.equal(plain.base_branch, undefined, action);
    await assert.rejects(act(action, { base: ['wc/x'] }), { status: 400 });
  }
});
