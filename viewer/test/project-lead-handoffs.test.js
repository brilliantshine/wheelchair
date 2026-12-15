'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeTempSync } = require('../../test-support/run-dir.js');
const { appError } = require('../app/state.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');
const { dispatch } = require('../app/project-lead-actions.js');
const { dispatch: assistantDispatch, run: assistantRun } = require('../app/assistant-actions.js');
const { PAIR_LIMIT } = require('../app/peer-log.js');
const { emptyThread } = require('../app/threads.js');
const sessions = require('../app/sessions.js');

function createTestHub({
  projectLeadsOn = 'on',
  assistantOn = 'on',
  machines = { hub: { name: 'local-host', address: '127.0.0.1', port: 7374, secret: 's' } },
  onCall,
} = {}) {
  const threads = new Map();
  const locks = new Map();
  const heldLocks = new Set();
  const saveLog = [];
  const delivered = [];
  const settingsData = {
    project_leads: projectLeadsOn,
    assistant: assistantOn,
    saved_dirs: [],
    multi_repo_projects: [],
    disconnected_projects: [],
  };

  const stateDir = makeTempSync('pl-handoffs-');
  const hub = {
    closed: false,
    removingProjects: new Set(),
    state: {
      dir: stateDir,
      async thread(id) { return hub.thread(id); },
      async settings() { return structuredClone(settingsData); },
      async machines() { return structuredClone(machines); },
      async resolveMachine(registry, name) {
        if (name === 'hub') return registry.hub || Object.values(registry)[0] || null;
        return registry[name] || Object.values(registry).find(m => m?.name === name) || null;
      },
    },
    settingsData,
    threads,
    heldLocks,
    saveLog,
    delivered,
    async machines() { return structuredClone(machines); },
    async allThreads() { return [...threads.values()].map(t => structuredClone(t)); },
    async pollingThreads() { return [...threads.values()].map(t => structuredClone(t)); },
    async thread(id) {
      const t = threads.get(id);
      if (!t) throw appError(404, 'thread not found');
      return structuredClone(t);
    },
    async threadSnapshot(id) {
      return this.thread(id);
    },
    async save(record) {
      saveLog.push({ id: record.id, snapshot: structuredClone(record) });
      threads.set(record.id, structuredClone(record));
    },
    async withThread(id, fn) {
      const prev = locks.get(id) || Promise.resolve();
      const next = prev.catch(() => {}).then(async () => {
        heldLocks.add(id);
        try { return await fn(); }
        finally { heldLocks.delete(id); }
      });
      locks.set(id, next);
      return next;
    },
    async enqueue(thread, name, text, source = 'app', first = false, options = {}) {
      return sessions.enqueue(this, thread, name, text, source, first, options);
    },
    async deliver(thread, name) {
      delivered.push({ threadId: thread.id, name, queue: structuredClone(thread.queues?.[name] || []) });
      return true;
    },
    async call(machineName, suffix, method, body) {
      if (!onCall) throw new Error(`unexpected hub.call ${suffix}`);
      return onCall({ machineName, suffix, method, body, heldLocks: new Set(heldLocks) });
    },
  };

  return hub;
}

function seedProjectLead(hub, {
  id = 'pl-1',
  machine = 'hub',
  project = '/tmp/project-a',
  sessionName = 'wc-pl-1-lead-1',
  extraSessions = [],
  extra = {},
} = {}) {
  const record = {
    ...emptyThread({ machine, project }),
    id,
    project_lead: true,
    title: 'project-a lead',
    active_lead: sessionName,
    sessions: [
      { name: sessionName, role: 'lead', live: true, status: 'ready', worktree: `/tmp/project-lead-${id}`, created_at: '2026-12-14T00:00:00.000Z', queue: [] },
      ...extraSessions,
    ],
    ...extra,
  };
  hub.threads.set(id, record);
  return record;
}

function seedOrdinary(hub, {
  id = 'ord-1',
  machine = 'hub',
  project = '/tmp/project-a',
  sessionName = 'wc-ord-1-lead-1',
  live = true,
  extra = {},
} = {}) {
  const record = {
    ...emptyThread({ machine, project }),
    id,
    title: 'ordinary thread',
    ...(live ? { active_lead: sessionName } : {}),
    sessions: [
      { name: sessionName, role: 'lead', live, status: live ? 'idle' : 'ended', created_at: '2026-12-14T00:00:00.000Z', queue: [] },
    ],
    ...extra,
  };
  hub.threads.set(id, record);
  return record;
}

function makeFakeHistory(records = []) {
  const calls = { list: [], resolve: [] };
  return {
    calls,
    listAttachmentMessages: async (hub, thread, cursor) => {
      calls.list.push({ threadId: thread.id, cursor });
      if (cursor === 'bad-cursor') throw appError(400, 'invalid cursor');
      return {
        messages: records.map(r => ({
          id: r.id,
          text: r.text,
          attachments: r.attachments,
        })),
        next_cursor: null,
      };
    },
    resolveSentAttachmentRefs: async (hub, thread, refs) => {
      calls.resolve.push({ threadId: thread.id, refs: [...refs] });
      const byRef = new Map();
      for (const msg of records) {
        for (const att of msg.attachments) byRef.set(att.ref, att);
      }
      return refs.map(ref => {
        const found = byRef.get(ref);
        if (!found) throw appError(422, `unknown attachment ref: ${ref}`);
        return found;
      });
    },
  };
}

test('pending-before-copy, no mutex held during machine copy, ordered receipt and single atomic target save', async () => {
  const calls = [];
  let sourcePendingAtCopy = null;
  const hub = createTestHub({
    onCall: async ({ suffix, body, heldLocks }) => {
      calls.push({ suffix, body, heldLocks: [...heldLocks] });
      assert.equal(heldLocks.has('pl-1'), false, 'source mutex must not be held during machine call');
      if (suffix === '/v1/uploads/handoff') {
        assert.equal(heldLocks.has('ord-1'), false, 'target mutex must not be held during longer machine copy');
        const src = hub.threads.get('pl-1');
        sourcePendingAtCopy = structuredClone(src._project_lead_file_handoffs);
        assert.equal(body.source_thread_id, 'pl-1');
        assert.equal(body.target_thread_id, 'ord-1');
        assert.match(body.operation_id, /^[0-9a-f-]{36}$/i);
        assert.deepEqual(body.files, ['100-a.txt', '101-b.txt']);
        return {
          files: [
            { file: `0-wc-handoff-${body.operation_id}-0-a.txt`, path: `/state/uploads/ord-1/0-wc-handoff-${body.operation_id}-0-a.txt` },
            { file: `0-wc-handoff-${body.operation_id}-1-b.txt`, path: `/state/uploads/ord-1/0-wc-handoff-${body.operation_id}-1-b.txt` },
          ],
        };
      }
      if (suffix === '/v1/uploads/resolve') {
        assert.equal(heldLocks.has('ord-1'), true, 'destination verification runs under target lock before queue save');
        assert.equal(body.thread_id, 'ord-1');
        return {
          files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })),
        };
      }
      throw new Error(`unexpected ${suffix}`);
    },
  });

  seedProjectLead(hub);
  seedOrdinary(hub);
  const history = makeFakeHistory([
    {
      id: 'msg-1',
      text: 'Here are the files',
      attachments: [
        { ref: 'ref-a', file: '100-a.txt', name: 'a.txt', path: '/state/uploads/pl-1/100-a.txt' },
        { ref: 'ref-b', file: '101-b.txt', name: 'b.txt', path: '/state/uploads/pl-1/101-b.txt' },
      ],
    },
  ]);

  const wakes = [];
  const res = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'Please inspect both files',
    operation_key: 'op-1',
    attachment_refs: ['ref-a', 'ref-b'],
  }, 'hub', {
    attachmentHistory: history,
    wake: async (h, threadId, sessionName) => {
      assert.equal(h.heldLocks.size, 0, 'wake must happen outside locks');
      wakes.push({ threadId, sessionName });
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.queued, true);
  assert.equal(res.operation_key, 'op-1');
  assert.equal(res.files.length, 2);
  assert.equal(res.files[0].ref, 'ref-a');
  assert.equal(res.files[0].name, 'a.txt');
  assert.match(res.files[0].path, /^\/state\/uploads\/ord-1\/0-wc-handoff-/);
  assert.equal(res.files[1].ref, 'ref-b');
  assert.equal(res.files[1].name, 'b.txt');

  // Pending operation was persisted BEFORE machine copy and does not pollute peer_log while pending.
  assert.equal(sourcePendingAtCopy.length, 1);
  assert.equal(sourcePendingAtCopy[0].status, 'pending');
  assert.equal(sourcePendingAtCopy[0].operation_id, res.operation_id);
  assert.equal(hub.threads.get('pl-1').peer_log.length, 1);

  // Target was saved ONCE with both queue admission and journal receipt.
  const targetSaves = hub.saveLog.filter(entry => entry.id === 'ord-1');
  assert.equal(targetSaves.length, 1);
  const savedTarget = targetSaves[0].snapshot;
  const queued = savedTarget.queues['wc-ord-1-lead-1'];
  assert.equal(queued.length, 1);
  assert.equal(queued[0].text, '[wc:project-lead] Please inspect both files');
  assert.equal(queued[0].raw_text, 'Please inspect both files');
  assert.equal(queued[0].attribution, 'project-lead');
  assert.deepEqual(queued[0].attachments, res.files);
  assert.ok(savedTarget.project_lead_handoff_receipts[res.operation_id]);
  assert.equal(wakes.length, 1);
  assert.deepEqual(wakes[0], { threadId: 'ord-1', sessionName: 'wc-ord-1-lead-1' });
});

test('replay returns existing receipt without copying, queueing, charging, or requiring target permissions; changed payload returns 409', async () => {
  let machineCalls = 0;
  const hub = createTestHub({
    onCall: async ({ suffix, body }) => {
      machineCalls++;
      if (suffix === '/v1/uploads/handoff') {
        return { files: [{ file: '0-wc-handoff-copy.txt', path: '/state/uploads/ord-1/0-wc-handoff-copy.txt' }] };
      }
      if (suffix === '/v1/uploads/resolve') {
        return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
      }
      throw new Error('unexpected');
    },
  });

  seedProjectLead(hub);
  seedOrdinary(hub);
  const history = makeFakeHistory([
    { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
  ]);

  const first = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'Check this',
    operation_key: 'op-replay',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history, wake: async () => {} });

  assert.equal(machineCalls, 2);
  assert.equal(hub.threads.get('pl-1').peer_log.length, 1);

  // Archive and reopen target AFTER acceptance: replay must still succeed without touching target permissions!
  hub.threads.get('ord-1').archived = true;
  hub.threads.get('ord-1')._archive_incarnation = 'reopened-after-accept';
  hub.threads.get('ord-1').sessions[0].live = false;

  const replay = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'Check this',
    operation_key: 'op-replay',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history, wake: async () => {} });

  assert.deepEqual(replay, first);
  assert.equal(machineCalls, 2);
  assert.equal(hub.threads.get('pl-1').peer_log.length, 1);
  assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);

  // Changed payload with same operation_key must return 409.
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'Different text',
    operation_key: 'op-replay',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history }), e => e.status === 409);
});

test('response loss and replacement lead recovers both pending and accepted operations via target journal', async () => {
  let failOnTargetSave = true;
  const hub = createTestHub({
    onCall: async ({ suffix, body }) => {
      if (suffix === '/v1/uploads/handoff') {
        return { files: [{ file: '0-wc-handoff-copy.txt', path: '/state/uploads/ord-1/0-wc-handoff-copy.txt' }] };
      }
      if (suffix === '/v1/uploads/resolve') {
        return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
      }
      throw new Error('unexpected');
    },
  });

  seedProjectLead(hub);
  seedOrdinary(hub);
  const history = makeFakeHistory([
    { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
  ]);

  // Simulate crash/failure during target save.
  const origSave = hub.save.bind(hub);
  hub.save = async (record) => {
    if (record.id === 'ord-1' && failOnTargetSave) throw new Error('simulated target save failure');
    return origSave(record);
  };

  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'Recoverable',
    operation_key: 'op-recover',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history, wake: async () => {} }), /simulated target save failure/);

  // Replace project lead session.
  const pl = hub.threads.get('pl-1');
  pl.sessions[0].live = false;
  pl.sessions.push({ name: 'wc-pl-1-lead-2', role: 'lead', live: true, status: 'idle', created_at: '2026-12-14T00:01:00.000Z', queue: [] });
  pl.active_lead = 'wc-pl-1-lead-2';

  // Replacement lead inspects handoff history and sees pending operation with full request info and zero peer_log entry.
  assert.equal((hub.threads.get('pl-1').peer_log || []).length, 0);
  const listedPending = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-2',
    action: 'handoffs',
  }, 'hub');
  assert.equal(listedPending.ok, true);
  assert.equal(listedPending.handoffs.length, 1);
  assert.equal(listedPending.handoffs[0].status, 'pending');
  assert.equal(listedPending.handoffs[0].operation_key, 'op-recover');
  assert.equal(listedPending.handoffs[0].thread, 'ord-1');
  assert.equal(listedPending.handoffs[0].text, 'Recoverable');
  assert.deepEqual(listedPending.handoffs[0].attachment_refs, ['ref-1']);
  assert.ok(listedPending.handoffs[0].created_at);

  // Now allow target save, but simulate failure when updating source to accepted (target accepted, source still pending).
  failOnTargetSave = false;
  let failSourceAccept = true;
  hub.save = async (record) => {
    if (record.id === 'pl-1' && failSourceAccept && record._project_lead_file_handoffs?.[0]?.status === 'accepted') {
      throw new Error('simulated response loss');
    }
    return origSave(record);
  };

  const wakes = [];
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-2',
    action: 'message',
    thread: 'ord-1',
    text: 'Recoverable',
    operation_key: 'op-recover',
    attachment_refs: ['ref-1'],
  }, 'hub', {
    attachmentHistory: history,
    wake: async (h, threadId, sessionName) => { wakes.push({ threadId, sessionName }); },
  }), /simulated response loss/);

  // Wake must have fired immediately after durable target save despite lost source update!
  assert.deepEqual(wakes, [{ threadId: 'ord-1', sessionName: 'wc-ord-1-lead-1' }]);

  // Target now has the journal receipt and queue item, while source still says pending and peer_log is still empty!
  assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'pending');
  assert.equal((hub.threads.get('pl-1').peer_log || []).length, 0);
  assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);
  const expectedReceiptId = Object.keys(hub.threads.get('ord-1').project_lead_handoff_receipts)[0];
  const expectedMessageId = hub.threads.get('ord-1').project_lead_handoff_receipts[expectedReceiptId].message_id;

  // Replacement lead discovers accepted status and receipt DIRECTLY in listHandoffs BEFORE explicit replay,
  // performing zero machine calls, zero queue additions, and zero rate charges.
  let machineCallsDuringRead = 0;
  const origCall = hub.call.bind(hub);
  hub.call = async (...args) => { machineCallsDuringRead++; return origCall(...args); };

  const discoveredInHistory = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-2',
    action: 'handoffs',
  }, 'hub');
  assert.equal(machineCallsDuringRead, 0);
  assert.equal(discoveredInHistory.ok, true);
  assert.equal(discoveredInHistory.handoffs.length, 1);
  assert.equal(discoveredInHistory.handoffs[0].status, 'accepted');
  assert.equal(discoveredInHistory.handoffs[0].operation_key, 'op-recover');
  assert.equal(discoveredInHistory.handoffs[0].thread, 'ord-1');
  assert.equal(discoveredInHistory.handoffs[0].text, 'Recoverable');
  assert.deepEqual(discoveredInHistory.handoffs[0].attachment_refs, ['ref-1']);
  assert.equal(discoveredInHistory.handoffs[0].receipt.message_id, expectedMessageId);
  assert.equal(discoveredInHistory.handoffs[0].receipt.operation_id, expectedReceiptId);
  assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);
  assert.equal((hub.threads.get('pl-1').peer_log || []).length, 0, 'listHandoffs read does not charge rate limit');

  // Mismatched target receipt (wrong source_thread or operation_key) must NOT falsely join a pending op.
  const mismatchOp = {
    operation_key: 'op-mismatch',
    operation_id: '11111111-1111-4111-8111-111111111111',
    thread: 'ord-1',
    text: 'Mismatch',
    attachment_refs: ['ref-1'],
    created_at: '2026-12-14T00:02:00.000Z',
    status: 'pending',
  };
  hub.threads.get('pl-1')._project_lead_file_handoffs.push(mismatchOp);
  hub.threads.get('ord-1').project_lead_handoff_receipts[mismatchOp.operation_id] = {
    operation_id: mismatchOp.operation_id,
    source_thread: 'other-source',
    operation_key: 'op-mismatch',
    message_id: 'msg-wrong-src',
    session: 'wc-ord-1-lead-1',
    at: '2026-12-14T00:02:00.000Z',
    files: [],
  };
  const withMismatch = await dispatch(hub, { calling_session: 'wc-pl-1-lead-2', action: 'handoffs' }, 'hub');
  assert.equal(withMismatch.handoffs.find(h => h.operation_key === 'op-mismatch').status, 'pending');
  hub.threads.get('pl-1')._project_lead_file_handoffs.pop();
  delete hub.threads.get('ord-1').project_lead_handoff_receipts[mismatchOp.operation_id];

  // Replacement lead retries again: must recover from target journal WITHOUT copying or queueing again!
  failSourceAccept = false;
  let extraMachineCalls = 0;
  hub.call = async () => { extraMachineCalls++; throw new Error('should not call machine'); };

  const recovered = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-2',
    action: 'message',
    thread: 'ord-1',
    text: 'Recoverable',
    operation_key: 'op-recover',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history, wake: async () => {} });

  assert.equal(extraMachineCalls, 0);
  assert.equal(recovered.ok, true);
  assert.equal(recovered.queued, true);
  assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);
  assert.equal(hub.threads.get('pl-1').peer_log.length, 1, 'pair limit charged only once');

  // Repeating replay again still keeps peer_log at 1 and queue at 1.
  const secondReplay = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-2',
    action: 'message',
    thread: 'ord-1',
    text: 'Recoverable',
    operation_key: 'op-recover',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history, wake: async () => {} });
  assert.deepEqual(secondReplay, recovered);
  assert.equal(hub.threads.get('pl-1').peer_log.length, 1);

  const listedAccepted = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-2',
    action: 'handoffs',
  }, 'hub');
  assert.equal(listedAccepted.handoffs[0].status, 'accepted');
  assert.equal(listedAccepted.handoffs[0].receipt.message_id, recovered.message_id);
});

test('concurrent same-key attempts serialize and never duplicate copy, admission, or pair-limit charge', async () => {
  let handoffCount = 0;
  const hub = createTestHub({
    onCall: async ({ suffix, body }) => {
      if (suffix === '/v1/uploads/handoff') {
        handoffCount++;
        await new Promise(resolve => setTimeout(resolve, 25));
        return { files: [{ file: '0-wc-handoff-race.txt', path: '/state/uploads/ord-1/0-wc-handoff-race.txt' }] };
      }
      if (suffix === '/v1/uploads/resolve') {
        return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
      }
      throw new Error('unexpected');
    },
  });

  seedProjectLead(hub);
  seedOrdinary(hub);
  const history = makeFakeHistory([
    { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
  ]);

  const req = {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'Concurrent handoff',
    operation_key: 'op-race',
    attachment_refs: ['ref-1'],
  };
  const [a, b] = await Promise.all([
    dispatch(hub, req, 'hub', { attachmentHistory: history, wake: async () => {} }),
    dispatch(hub, req, 'hub', { attachmentHistory: history, wake: async () => {} }),
  ]);

  assert.deepEqual(a, b);
  assert.equal(handoffCount, 1);
  assert.equal(hub.threads.get('pl-1').peer_log.length, 1);
  assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);
});

test('pair limit counts file handoff once and enforces 20-message limit across text and file handoffs', async () => {
  const hub = createTestHub({
    onCall: async ({ suffix, body }) => {
      if (suffix === '/v1/uploads/handoff') {
        return { files: [{ file: '0-wc-handoff-limit.txt', path: '/state/uploads/ord-1/0-wc-handoff-limit.txt' }] };
      }
      if (suffix === '/v1/uploads/resolve') {
        return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
      }
      throw new Error('unexpected');
    },
  });

  seedProjectLead(hub);
  seedOrdinary(hub);
  const history = makeFakeHistory([
    { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
  ]);

  for (let i = 0; i < PAIR_LIMIT - 1; i++) {
    await dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'message', thread: 'ord-1', text: `text ${i}` }, 'hub');
  }
  await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'final slot file handoff',
    operation_key: 'op-20',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history, wake: async () => {} });

  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'over limit',
    operation_key: 'op-21',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history }), e => e.status === 422);
});

test('source/target machine, project, liveness, active-lead, and fence refusals', async () => {
  const hub = createTestHub({
    machines: {
      hub: { name: 'local-host', address: '127.0.0.1', port: 7374, secret: 's' },
      remote: { name: 'remote-host', address: '10.0.0.2', port: 7374, secret: 's' },
    },
    onCall: async ({ suffix, body }) => {
      if (suffix === '/v1/uploads/handoff') {
        return { files: [{ file: '0-wc-handoff-x.txt', path: '/state/uploads/ord-1/0-wc-handoff-x.txt' }] };
      }
      if (suffix === '/v1/uploads/resolve') {
        // Simulate target upload missing or archived on machine
        throw appError(409, 'thread is archiving');
      }
      throw new Error('unexpected');
    },
  });

  seedProjectLead(hub, {
    extraSessions: [
      { name: 'wc-pl-1-lead-cand', role: 'lead', live: true, succession_candidate: true, status: 'idle', created_at: '2026-12-14T00:05:00.000Z', queue: [] },
    ],
  });
  seedOrdinary(hub);
  seedOrdinary(hub, { id: 'ord-other-proj', project: '/tmp/project-b' });
  seedOrdinary(hub, { id: 'ord-other-mach', machine: 'remote' });
  const history = makeFakeHistory([
    { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
  ]);

  // Missing or wrong authenticated machine is refused.
  await assert.rejects(() => dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'attachments' }), e => e.status === 403);
  await assert.rejects(() => dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'handoffs' }, 'remote'), e => e.status === 403);

  // Non-active succession candidate is refused and cannot read handoffs.
  await assert.rejects(() => dispatch(hub, { calling_session: 'wc-pl-1-lead-cand', action: 'handoffs' }, 'hub'), e => e.status === 403);

  // Cross-project and cross-machine targets are refused.
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1', action: 'message', thread: 'ord-other-proj', text: 'no', operation_key: 'k1', attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history }), e => e.status === 403);
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1', action: 'message', thread: 'ord-other-mach', text: 'no', operation_key: 'k2', attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history }), e => e.status === 403);

  // Target resolve failure (e.g. archived/missing copy) prevents queueing and does not pollute peer_log.
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1', action: 'message', thread: 'ord-1', text: 'no', operation_key: 'k3', attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history }), e => e.status === 409);
  assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);
  assert.equal((hub.threads.get('pl-1').peer_log || []).length, 0);
  assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs.find(h => h.operation_key === 'k3').status, 'failed');

  // Source fence (handed_off) refuses handoffs.
  hub.threads.get('pl-1').handed_off = { at: '2026-12-14T00:00:00.000Z' };
  await assert.rejects(() => dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'handoffs' }, 'hub'), e => e.status === 409);
});

test('handoffs pagination with valid and unknown cursors, plus attachments cursor and text-only compatibility', async () => {
  const hub = createTestHub();
  const handoffs = [];
  for (let i = 1; i <= 5; i++) {
    handoffs.push({
      operation_key: `op-${i}`,
      operation_id: `00000000-0000-4000-8000-00000000000${i}`,
      thread: 'ord-1',
      text: `msg ${i}`,
      attachment_refs: [`ref-${i}`],
      created_at: `2026-12-14T00:0${i}:00.000Z`,
      status: i === 5 ? 'pending' : 'accepted',
      ...(i === 5 ? {} : { receipt: { queued: true, operation_key: `op-${i}`, operation_id: `00000000-0000-4000-8000-00000000000${i}`, message_id: `m-${i}`, at: `2026-12-14T00:0${i}:00.000Z`, files: [] } }),
    });
  }
  seedProjectLead(hub, { extra: { _project_lead_file_handoffs: handoffs } });
  seedOrdinary(hub);

  const page1 = await dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'handoffs' }, 'hub', { pageSize: 2 });
  assert.equal(page1.ok, true);
  assert.deepEqual(page1.handoffs.map(h => h.operation_key), ['op-5', 'op-4']);
  assert.equal(page1.handoffs[0].status, 'pending');
  assert.equal(page1.handoffs[1].status, 'accepted');
  assert.ok(page1.next_cursor);

  const page2 = await dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'handoffs', cursor: page1.next_cursor }, 'hub', { pageSize: 2 });
  assert.deepEqual(page2.handoffs.map(h => h.operation_key), ['op-3', 'op-2']);
  assert.ok(page2.next_cursor);

  const page3 = await dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'handoffs', cursor: page2.next_cursor }, 'hub', { pageSize: 2 });
  assert.deepEqual(page3.handoffs.map(h => h.operation_key), ['op-1']);
  assert.equal(page3.next_cursor, null);

  // Unknown or malformed cursor throws 400.
  await assert.rejects(() => dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'handoffs', cursor: 'unknown-cursor' }, 'hub'), e => e.status === 400);
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'handoffs',
    cursor: Buffer.from(JSON.stringify({ v: 1, key: 'nonexistent-key' })).toString('base64url'),
  }, 'hub'), e => e.status === 400);

  // Attachments lookup works with valid and unknown cursor.
  const history = makeFakeHistory([{ id: 'm1', text: 'hi', attachments: [{ ref: 'r1', file: '1-a.txt', name: 'a.txt', path: '/p/a.txt' }] }]);
  const att = await dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'attachments' }, 'hub', { attachmentHistory: history });
  assert.equal(att.ok, true);
  assert.equal(att.messages.length, 1);
  await assert.rejects(() => dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'attachments', cursor: 'bad-cursor' }, 'hub', { attachmentHistory: history }), e => e.status === 400);

  // Text-only message compatibility preserved.
  const textRes = await dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'message', thread: 'ord-1', text: 'hello text only' }, 'hub');
  assert.deepEqual(textRes, { ok: true, queued: true });
  assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'][0].text, '[wc:project-lead] hello text only');
});

test('concurrent rate reservations enforce pair limit without pending or failed peer_log pollution', async () => {
  let releaseCopy;
  let copyEntered;
  const copyGate = new Promise(resolve => { releaseCopy = resolve; });
  const copyStarted = new Promise(resolve => { copyEntered = resolve; });

  const hub = createTestHub({
    onCall: async ({ suffix, body }) => {
      if (suffix === '/v1/uploads/handoff') {
        copyEntered();
        await copyGate;
        return { files: [{ file: '0-wc-handoff-conc.txt', path: '/state/uploads/ord-1/0-wc-handoff-conc.txt' }] };
      }
      if (suffix === '/v1/uploads/resolve') {
        return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
      }
      throw new Error('unexpected');
    },
  });

  seedProjectLead(hub);
  seedOrdinary(hub);
  const history = makeFakeHistory([
    { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
  ]);

  for (let i = 0; i < PAIR_LIMIT - 1; i++) {
    await dispatch(hub, { calling_session: 'wc-pl-1-lead-1', action: 'message', thread: 'ord-1', text: `text ${i}` });
  }
  assert.equal(hub.threads.get('pl-1').peer_log.length, PAIR_LIMIT - 1);

  const firstHandoff = dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'slot 20',
    operation_key: 'op-slot-20',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history, wake: async () => {} });

  await copyStarted;
  // While pending, peer_log still has only 19 entries, yet the 21st concurrent request is blocked by the reservation.
  assert.equal(hub.threads.get('pl-1').peer_log.length, PAIR_LIMIT - 1);
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'slot 21',
    operation_key: 'op-slot-21',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history }), e => e.status === 422);

  releaseCopy();
  const accepted = await firstHandoff;
  assert.equal(accepted.ok, true);
  assert.equal(hub.threads.get('pl-1').peer_log.length, PAIR_LIMIT);

  // Subsequent text-only message sees the settled count of 20 and is refused.
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1',
    action: 'message',
    thread: 'ord-1',
    text: 'text over limit',
  }), e => e.status === 422);
});

test('final admission rechecks destination archive/reopen incarnation, custody loss, target scope, and source rights', async () => {
  // 1. Target archive + reopen between machine copy and final acceptance must fail (409) without queueing or charging peer_log.
  {
    let afterCopy;
    const hub = createTestHub({
      onCall: async ({ suffix, body }) => {
        if (suffix === '/v1/uploads/handoff') {
          if (afterCopy) afterCopy(hub);
          return { files: [{ file: '0-wc-handoff-reopen.txt', path: '/state/uploads/ord-1/0-wc-handoff-reopen.txt' }] };
        }
        if (suffix === '/v1/uploads/resolve') {
          return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
        }
        throw new Error('unexpected');
      },
    });
    seedProjectLead(hub);
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);
    afterCopy = (h) => {
      const ord = h.threads.get('ord-1');
      ord._archive_incarnation = 'reopened-incarnation-2';
    };
    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'race reopen',
      operation_key: 'op-reopen-race',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history }), e => e.status === 409 && /reopened/i.test(e.message));
    assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);
    assert.equal((hub.threads.get('pl-1').peer_log || []).length, 0);
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'failed');
  }

  // 2. Destination custody loss (files deleted after machine copy before final admission) fails under target lock without queueing.
  {
    const hub = createTestHub({
      onCall: async ({ suffix, heldLocks }) => {
        if (suffix === '/v1/uploads/handoff') {
          return { files: [{ file: '0-wc-handoff-lost.txt', path: '/state/uploads/ord-1/0-wc-handoff-lost.txt' }] };
        }
        if (suffix === '/v1/uploads/resolve') {
          assert.equal(heldLocks.has('ord-1'), true);
          throw appError(404, 'missing upload');
        }
        throw new Error('unexpected');
      },
    });
    seedProjectLead(hub);
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);
    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'custody lost',
      operation_key: 'op-custody-lost',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history }), e => e.status === 404);
    assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);
    assert.equal((hub.threads.get('pl-1').peer_log || []).length, 0);
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'failed');
  }

  // 3. Target scope changed between initial pending save (500) and retry / final admission: must NOT use stale allowed snapshot.
  {
    let failCopy = true;
    const hub = createTestHub({
      onCall: async () => {
        if (failCopy) throw appError(502, 'transient machine error');
        throw new Error('should not copy out-of-scope target');
      },
    });
    seedProjectLead(hub);
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);
    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'scope change',
      operation_key: 'op-scope-change',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history }), e => e.status === 502);

    failCopy = false;
    hub.threads.get('ord-1').project = '/tmp/project-other';
    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'scope change',
      operation_key: 'op-scope-change',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history }), e => e.status === 403);
    assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);
    assert.equal((hub.threads.get('pl-1').peer_log || []).length, 0);
  }

  // 4. Source rights lost (calling session replaced mid-copy) blocks final admission and keeps op pending for replacement.
  {
    let replaceMidCopy = true;
    const hub = createTestHub({
      onCall: async ({ suffix, body }) => {
        if (suffix === '/v1/uploads/handoff') {
          if (replaceMidCopy) {
            const pl = hub.threads.get('pl-1');
            pl.sessions[0].live = false;
            pl.sessions.push({ name: 'wc-pl-1-lead-2', role: 'lead', live: true, status: 'idle', created_at: '2026-12-14T00:02:00.000Z', queue: [] });
            pl.active_lead = 'wc-pl-1-lead-2';
          }
          return { files: [{ file: '0-wc-handoff-replaced.txt', path: '/state/uploads/ord-1/0-wc-handoff-replaced.txt' }] };
        }
        if (suffix === '/v1/uploads/resolve') {
          return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
        }
        throw new Error('unexpected');
      },
    });
    seedProjectLead(hub);
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);
    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'replaced mid copy',
      operation_key: 'op-replaced-mid',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history }), e => e.status === 403);
    assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'pending');

    // Replacement lead can now complete the pending handoff.
    replaceMidCopy = false;
    const completed = await dispatch(hub, {
      calling_session: 'wc-pl-1-lead-2',
      action: 'message',
      thread: 'ord-1',
      text: 'replaced mid copy',
      operation_key: 'op-replaced-mid',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history, wake: async () => {} });
    assert.equal(completed.ok, true);
    assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);
  }
});

test('legacy assistant behavior and current project-lead text admission survive file handoffs', async () => {
  // 1. Assistant message preserves legacy live-lead selection (accepts waiting/pending, ignores active_lead mismatch, ignores _archive_operation when archived=false).
  {
    const hub = new Hub({ stateDir: makeTempSync('pl-handoffs-legacy-asst-') });
    await hub.state.init();
    await settings.update(hub, (value) => { value.assistant = 'on'; });
    hub.deliver = async () => true;
    await hub.save({
      ...emptyThread({ machine: 'hub', project: null }),
      id: 'assistant-1',
      assistant: true,
      sessions: [{ name: 'wc-assistant-lead', role: 'lead', live: true, status: 'waiting', queue: [] }],
    });
    await hub.save({
      ...emptyThread({ machine: 'hub', project: '/tmp/project-a' }),
      id: 'ord-waiting',
      title: 'ordinary thread',
      active_lead: 'ended-lead',
      sessions: [
        { name: 'ended-lead', role: 'lead', live: false, status: 'ended', queue: [] },
        { name: 'waiting-lead', role: 'lead', live: true, status: 'waiting', queue: [] },
      ],
    });
    await hub.save({
      ...emptyThread({ machine: 'hub', project: '/tmp/project-a' }),
      id: 'ord-closed-flag',
      title: 'ordinary closing thread',
      archived: false,
      _archive_operation: { operation_id: 'op-arch', incarnation: 'i1', rev: 1, complete: false },
      sessions: [
        { name: 'closing-lead', role: 'lead', live: true, status: 'idle', queue: [] },
      ],
    });
    const res = await assistantDispatch(hub, {
      calling_session: 'wc-assistant-lead',
      action: 'message',
      thread: 'ord-waiting',
      text: 'legacy assistant hello',
    });
    assert.deepEqual(res, { ok: true, queued: true });
    const savedTarget = await hub.thread('ord-waiting');
    assert.equal(savedTarget.queues['waiting-lead'][0].text, '[wc:assistant] legacy assistant hello');

    // Legacy assistant message does not reject on _archive_operation alone when archived=false.
    const closedRes = await assistantDispatch(hub, {
      calling_session: 'wc-assistant-lead',
      action: 'message',
      thread: 'ord-closed-flag',
      text: 'legacy assistant while closing',
    });
    assert.deepEqual(closedRes, { ok: true, queued: true });
  }

  // 2. Project-lead actions respect main's current-copy admission.
  {
    const hub = new Hub({ stateDir: makeTempSync('pl-handoffs-legacy-pl-') });
    await hub.state.init();
    await settings.update(hub, (value) => { value.project_leads = 'on'; });
    hub.machines = async () => ({
      hub: { name: 'local-host', address: '127.0.0.1', port: 7374, secret: 's' },
      remote: { name: 'remote-host', address: '10.0.0.2', port: 7374, secret: 's' },
    });
    hub.deliver = async () => true;
    await hub.save({
      ...emptyThread({ machine: 'hub', project: '/tmp/project-a' }),
      id: 'pl-1',
      project_lead: true,
      title: 'project-a lead',
      active_lead: 'old-lead',
      stop_pending: true,
      handed_off: { at: '2026-12-14T00:00:00.000Z' },
      sessions: [
        { name: 'old-lead', role: 'lead', live: false, status: 'ended', queue: [] },
        { name: 'wc-pl-1-lead-waiting', role: 'lead', live: true, status: 'waiting', queue: [] },
      ],
    });
    await hub.save({
      ...emptyThread({ machine: 'hub', project: '/tmp/project-a' }),
      id: 'ord-1',
      title: 'ordinary thread',
      active_lead: 'ord-old',
      sessions: [
        { name: 'ord-old', role: 'lead', live: false, status: 'ended', queue: [] },
        { name: 'ord-pending-lead', role: 'lead', live: true, status: 'pending', queue: [] },
      ],
    });
    hub.chat = async () => ({ items: [] });

    const calling_session = 'wc-pl-1-lead-waiting';
    await assert.rejects(() => dispatch(hub, { calling_session, action: 'threads' }, 'remote'), e => e.status === 404);
    await assert.rejects(() => dispatch(hub, { calling_session, action: 'handoffs' }, 'hub'), e => e.status === 403);
    await assert.rejects(() => dispatch(hub, { calling_session, action: 'attachments' }, 'hub'), e => e.status === 403);
    const pl = await hub.thread('pl-1');
    pl.active_lead = calling_session;
    pl.sessions[1].status = 'ready';
    pl.sessions[1].worktree = '/tmp/project-lead-pl-1';
    delete pl.handed_off;
    await hub.save(pl);
    await assert.rejects(() => dispatch(hub, { calling_session, action: 'handoffs' }, 'hub'), e => e.status === 409);
    await assert.rejects(() => dispatch(hub, { calling_session, action: 'threads' }, 'hub'), e => e.status === 403);
    delete pl.stop_pending;
    await hub.save(pl);
    const listRes = await dispatch(hub, { calling_session, action: 'threads' }, 'hub');
    assert.equal(listRes.threads.length, 1);

    const detailRes = await dispatch(hub, { calling_session, action: 'thread', thread: 'ord-1' }, 'hub');
    assert.equal(detailRes.id, 'ord-1');

    const msgRes = await dispatch(hub, { calling_session, action: 'message', thread: 'ord-1', text: 'legacy pl msg' }, 'hub');
    assert.deepEqual(msgRes, { ok: true, queued: true });
    assert.equal((await hub.thread('ord-1')).queues['ord-pending-lead'][0].text, '[wc:project-lead] legacy pl msg');

  }
});

test('concurrent text-only send respects active file reservation, at most 20 accepted, exact-key replay charges once, and personal assistant skips', async () => {
  // 1. Seed 19 committed, hold copy, attempt text-only send -> refused 422, handoff finishes 20th, replay charges once.
  {
    let releaseCopy;
    let copyStartedResolve;
    const copyStarted = new Promise(resolve => { copyStartedResolve = resolve; });
    const copyGate = new Promise(resolve => { releaseCopy = resolve; });
    let handoffCalls = 0;
    let resolveCalls = 0;

    const hub = createTestHub({
      onCall: async ({ suffix, body, heldLocks }) => {
        assert.equal(heldLocks.has('pl-1'), false, 'source lock must not be held during machine calls');
        if (suffix === '/v1/uploads/handoff') {
          handoffCalls++;
          assert.equal(heldLocks.has('ord-1'), false, 'target lock must not be held during machine copy');
          copyStartedResolve();
          await copyGate;
          return { files: [{ file: '0-wc-handoff-held.txt', path: '/state/uploads/ord-1/0-wc-handoff-held.txt' }] };
        }
        if (suffix === '/v1/uploads/resolve') {
          resolveCalls++;
          assert.equal(heldLocks.has('ord-1'), true);
          return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
        }
        throw new Error(`unexpected ${suffix}`);
      },
    });

    const baseAt = Date.now() - 10_000;
    seedProjectLead(hub, {
      extra: {
        user_at: new Date(baseAt - 5_000).toISOString(),
        peer_log: Array.from({ length: PAIR_LIMIT - 1 }, (_, i) => ({
          at: new Date(baseAt + i).toISOString(),
          thread: 'ord-1',
          direction: 'sent',
          session: 'wc-ord-1-lead-1',
          text: `committed ${i}`,
        })),
      },
    });
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);

    const handoffPromise = dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Held file handoff',
      operation_key: 'op-held-20',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history, wake: async () => {} });

    await copyStarted;

    // Concurrent legacy project-lead text-only send must count the active pending file reservation and fail 422.
    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Concurrent text 20th attempt',
    }, 'hub'), e => e.status === 422);

    assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);
    assert.equal(hub.threads.get('pl-1').peer_log.length, 19);
    assert.equal(hub.threads.get('pl-1').peer_pauses?.['ord-1'], undefined, 'pending contention does not set peer_pauses');

    // Personal assistant skips project-lead file reservation counting.
    seedOrdinary(hub, { id: 'ord-asst', sessionName: 'wc-ord-asst-lead-1' });
    hub.threads.set('asst-1', {
      ...emptyThread({ machine: 'hub', project: null }),
      id: 'asst-1',
      assistant: true,
      user_at: new Date(baseAt - 5_000).toISOString(),
      sessions: [{ name: 'wc-asst-1-lead-1', role: 'lead', live: true, status: 'idle', queue: [] }],
      peer_log: Array.from({ length: PAIR_LIMIT - 1 }, (_, i) => ({
        at: new Date(baseAt + i).toISOString(),
        thread: 'ord-asst',
        direction: 'sent',
        session: 'wc-ord-asst-lead-1',
        text: `asst committed ${i}`,
      })),
      _project_lead_file_handoffs: [{
        operation_key: 'ignored-by-asst',
        thread: 'ord-asst',
        created_at: new Date().toISOString(),
        status: 'pending',
      }],
    });
    const asstRes = await assistantDispatch(hub, {
      calling_session: 'wc-asst-1-lead-1',
      action: 'message',
      thread: 'ord-asst',
      text: 'Assistant 20th ignores file reservation',
    });
    assert.deepEqual(asstRes, { ok: true, queued: true });
    assert.equal(hub.threads.get('ord-asst').queues['wc-ord-asst-lead-1'].length, 1);

    // Even direct assistant-actions.run with non-project-lead attribution skips file reservations.
    hub.threads.set('asst-2', {
      ...hub.threads.get('asst-1'),
      id: 'asst-2',
      assistant: false,
      peer_log: Array.from({ length: PAIR_LIMIT - 1 }, (_, i) => ({
        at: new Date(baseAt + i).toISOString(),
        thread: 'ord-asst',
        direction: 'sent',
        session: 'wc-ord-asst-lead-1',
        text: `asst2 committed ${i}`,
      })),
    });
    const asstRunRes = await assistantRun(hub, { action: 'message', thread: 'ord-asst', text: 'assistant run text' }, {
      source: hub.threads.get('asst-2'),
      include: () => true,
      target: async () => {},
    });
    assert.deepEqual(asstRunRes, { ok: true, queued: true });
    assert.equal(hub.threads.get('ord-asst').queues['wc-ord-asst-lead-1'].length, 2);

    releaseCopy();
    const first = await handoffPromise;
    assert.equal(first.ok, true);
    assert.equal(first.queued, true);
    assert.equal(handoffCalls, 1);
    assert.equal(resolveCalls, 1);
    assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);
    assert.equal(hub.threads.get('pl-1').peer_log.length, 20);

    // Exact-key replay returns the accepted receipt with no extra machine calls, queue entries, or peer_log charges.
    const replay = await dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Held file handoff',
      operation_key: 'op-held-20',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history, wake: async () => {} });
    assert.deepEqual(replay, first);
    assert.equal(handoffCalls, 1);
    assert.equal(resolveCalls, 1);
    assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);
    assert.equal(hub.threads.get('pl-1').peer_log.length, 20);

    // Further text-only send is refused (20 committed).
    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: '21st text refused',
    }, 'hub'), e => e.status === 422);
    assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);
    assert.equal(hub.threads.get('pl-1').peer_log.length, 20);
  }

  // 2. If a pending file handoff fails permanently after contending with text-only, text-only can use the freed 20th slot.
  {
    let releaseCopy;
    let copyStartedResolve;
    const copyStarted = new Promise(resolve => { copyStartedResolve = resolve; });
    const copyGate = new Promise(resolve => { releaseCopy = resolve; });
    const hub = createTestHub({
      onCall: async ({ suffix }) => {
        if (suffix === '/v1/uploads/handoff') {
          copyStartedResolve();
          await copyGate;
          return { files: [{ file: '0-wc-handoff-fail.txt', path: '/state/uploads/ord-1/0-wc-handoff-fail.txt' }] };
        }
        if (suffix === '/v1/uploads/resolve') {
          throw appError(409, 'missing target copy');
        }
        throw new Error(`unexpected ${suffix}`);
      },
    });
    const baseAt = Date.now() - 10_000;
    seedProjectLead(hub, {
      extra: {
        peer_log: Array.from({ length: PAIR_LIMIT - 1 }, (_, i) => ({
          at: new Date(baseAt + i).toISOString(),
          thread: 'ord-1',
          direction: 'sent',
          session: 'wc-ord-1-lead-1',
          text: `committed ${i}`,
        })),
      },
    });
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);

    const failingHandoff = dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Will fail resolve',
      operation_key: 'op-fail-free',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history });

    await copyStarted;
    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Blocked while pending',
    }, 'hub'), e => e.status === 422);

    releaseCopy();
    await assert.rejects(() => failingHandoff, e => e.status === 409);
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'failed');
    assert.equal(hub.threads.get('pl-1').peer_log.length, 19, 'failed handoff adds no peer_log entry');
    assert.equal(hub.threads.get('pl-1').peer_pauses?.['ord-1'], undefined);

    const text20 = await dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Takes freed 20th slot',
    }, 'hub');
    assert.deepEqual(text20, { ok: true, queued: true });
    assert.equal(hub.threads.get('pl-1').peer_log.length, 20);
  }
});

test('file reservations and text sends share the active delegation budget', async () => {
  const now = Date.now();
  const previous = new Date(now - 20_000).toISOString();
  const reset = new Date(now - 10_000).toISOString();
  const recent = new Date(now - 5_000).toISOString();
  const hub = createTestHub();
  const source = seedProjectLead(hub, { extra: {
    user_at: new Date(now - 30_000).toISOString(),
    _project_delegations: { 'ord-1': { status: 'active', activated_at: reset } },
    peer_log: [
      { at: previous, direction: 'sent', thread: 'ord-1' },
      ...Array.from({ length: PAIR_LIMIT - 1 }, () => ({ at: recent, direction: 'sent', thread: 'ord-1' })),
    ],
    _project_lead_file_handoffs: [
      { status: 'pending', thread: 'ord-1', reserved_at: previous },
      { status: 'pending', thread: 'ord-1', reserved_at: recent },
    ],
  } });
  const { countPendingReservations } = require('../app/project-lead-handoffs.js');
  const { pairLimitState } = require('../app/assistant-actions.js');
  const reservedCount = countPendingReservations(source, 'ord-1', { now });
  assert.equal(reservedCount, 1);
  const budget = pairLimitState(source, 'ord-1', { now, reservedCount });
  assert.equal(budget.count, PAIR_LIMIT - 1);
  assert.equal(budget.committedLimited, false);
  assert.equal(budget.reservedLimited, true);
});

test('expired and pre-window pending reservations observe current limit on replay and final admission without invalidating accepted replay', async () => {
  // 1. Expired (> 1h) pending reservation cannot bypass full window, stays pending, and succeeds once window clears.
  {
    let machineCalls = 0;
    const hub = createTestHub({
      onCall: async ({ suffix, body }) => {
        machineCalls++;
        if (suffix === '/v1/uploads/handoff') {
          return { files: [{ file: '0-wc-handoff-exp.txt', path: '/state/uploads/ord-1/0-wc-handoff-exp.txt' }] };
        }
        if (suffix === '/v1/uploads/resolve') {
          return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
        }
        throw new Error(`unexpected ${suffix}`);
      },
    });
    const now = Date.now();
    const expiredAt = new Date(now - 2 * 3600 * 1000).toISOString();
    seedProjectLead(hub, {
      extra: {
        peer_log: Array.from({ length: PAIR_LIMIT }, (_, i) => ({
          at: new Date(now - 10_000 + i).toISOString(),
          thread: 'ord-1',
          direction: 'sent',
          session: 'wc-ord-1-lead-1',
          text: `current ${i}`,
        })),
        _project_lead_file_handoffs: [{
          operation_key: 'op-expired',
          operation_id: '22222222-2222-4222-8222-222222222222',
          thread: 'ord-1',
          text: 'Old pending op',
          attachment_refs: ['ref-1'],
          resolved_files: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt' }],
          created_at: expiredAt,
          status: 'pending',
        }],
      },
    });
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);

    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Old pending op',
      operation_key: 'op-expired',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history }), e => e.status === 422);

    assert.equal(machineCalls, 0, 'refused expired replay must not invoke machine');
    assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);
    assert.equal(hub.threads.get('pl-1').peer_log.length, 20, 'no failed-operation sent record');
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'pending', 'preserve pending availability');
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].reserved_at, undefined);

    // User writes in project-lead thread -> clears window & pause -> exact-key retry now succeeds!
    hub.threads.get('pl-1').user_at = new Date(Date.now() - 1).toISOString();
    hub.threads.get('pl-1').peer_log = hub.threads.get('pl-1').peer_log.map(entry => ({
      ...entry,
      at: new Date(Date.now() - 5_000).toISOString(),
    }));
    hub.threads.get('pl-1').peer_pauses['ord-1'] = new Date(Date.now() - 5_000).toISOString();

    const retried = await dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Old pending op',
      operation_key: 'op-expired',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history, wake: async () => {} });

    assert.equal(retried.ok, true);
    assert.equal(retried.queued, true);
    assert.equal(machineCalls, 2);
    assert.equal(hub.threads.get('pl-1').peer_log.length, 21);
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'accepted');
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].created_at, expiredAt, 'original created_at preserved');
  }

  // 2. Reservation from before user_at is not counted, observes 19 committed + 1 active reservation, stays pending, and succeeds when slot opens.
  {
    let machineCalls = 0;
    const hub = createTestHub({
      onCall: async ({ suffix, body }) => {
        machineCalls++;
        if (suffix === '/v1/uploads/handoff') {
          return { files: [{ file: '0-wc-handoff-preuser.txt', path: '/state/uploads/ord-1/0-wc-handoff-preuser.txt' }] };
        }
        if (suffix === '/v1/uploads/resolve') {
          return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
        }
        throw new Error(`unexpected ${suffix}`);
      },
    });
    const now = Date.now();
    seedProjectLead(hub, {
      extra: {
        user_at: new Date(now - 5_000).toISOString(),
        peer_log: Array.from({ length: PAIR_LIMIT - 1 }, (_, i) => ({
          at: new Date(now - 2_000 + i).toISOString(),
          thread: 'ord-1',
          direction: 'sent',
          session: 'wc-ord-1-lead-1',
          text: `after-user ${i}`,
        })),
        _project_lead_file_handoffs: [
          {
            operation_key: 'op-before-user',
            operation_id: '33333333-3333-4333-8333-333333333333',
            thread: 'ord-1',
            text: 'Before user_at',
            attachment_refs: ['ref-1'],
            resolved_files: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt' }],
            created_at: new Date(now - 10_000).toISOString(),
            status: 'pending',
          },
          {
            operation_key: 'op-active-20',
            operation_id: '44444444-4444-4444-8444-444444444444',
            thread: 'ord-1',
            text: 'Active slot 20',
            attachment_refs: ['ref-1'],
            resolved_files: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt' }],
            created_at: new Date(now - 1_000).toISOString(),
            status: 'pending',
          },
        ],
      },
    });
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);

    await assert.rejects(() => dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Before user_at',
      operation_key: 'op-before-user',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history }), e => e.status === 422);
    assert.equal(machineCalls, 0);
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'pending');
    assert.equal(hub.threads.get('pl-1').peer_pauses?.['ord-1'], undefined);

    // Free slot 20 by marking the newer op failed -> retrying pre-user_at pending op can now take slot 20.
    hub.threads.get('pl-1')._project_lead_file_handoffs[1].status = 'failed';
    const succeeded = await dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Before user_at',
      operation_key: 'op-before-user',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history, wake: async () => {} });
    assert.equal(succeeded.ok, true);
    assert.equal(succeeded.queued, true);
    assert.equal(hub.threads.get('pl-1').peer_log.length, 20);
  }

  // 3. Final admission rechecks expired/superseded reservation after machine copy AND inside target lock during resolve.
  for (const mutatePhase of ['handoff', 'resolve']) {
    let releasePhase;
    let phaseStartedResolve;
    const phaseStarted = new Promise(resolve => { phaseStartedResolve = resolve; });
    const phaseGate = new Promise(resolve => { releasePhase = resolve; });
    let resolveCount = 0;

    const hub = createTestHub({
      onCall: async ({ suffix, body }) => {
        if (suffix === '/v1/uploads/handoff') {
          if (mutatePhase === 'handoff') {
            phaseStartedResolve();
            await phaseGate;
          }
          return { files: [{ file: '0-wc-handoff-fin.txt', path: '/state/uploads/ord-1/0-wc-handoff-fin.txt' }] };
        }
        if (suffix === '/v1/uploads/resolve') {
          resolveCount++;
          if (mutatePhase === 'resolve') {
            phaseStartedResolve();
            await phaseGate;
          }
          return { files: body.files.map(file => ({ file, path: `/state/uploads/ord-1/${file}` })) };
        }
        throw new Error(`unexpected ${suffix}`);
      },
    });
    const baseAt = Date.now() - 10_000;
    seedProjectLead(hub, {
      extra: {
        peer_log: Array.from({ length: PAIR_LIMIT - 1 }, (_, i) => ({
          at: new Date(baseAt + i).toISOString(),
          thread: 'ord-1',
          direction: 'sent',
          session: 'wc-ord-1-lead-1',
          text: `committed ${i}`,
        })),
      },
    });
    seedOrdinary(hub);
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);

    const handoffPromise = dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Final admission race',
      operation_key: `op-final-${mutatePhase}`,
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history, wake: async () => {} });

    await phaseStarted;
    // Simulate reservation expiring and 20 messages taking the new window while copy/resolve is in flight.
    const pl = hub.threads.get('pl-1');
    const newerAt = Date.now() - 500;
    pl.user_at = new Date(newerAt - 100).toISOString();
    pl._project_lead_file_handoffs[0].created_at = new Date(newerAt - 5_000).toISOString();
    pl.peer_log = Array.from({ length: PAIR_LIMIT }, (_, i) => ({
      at: new Date(newerAt + i).toISOString(),
      thread: 'ord-1',
      direction: 'sent',
      session: 'wc-ord-1-lead-1',
      text: `new-window ${i}`,
    }));
    releasePhase();

    await assert.rejects(() => handoffPromise, e => e.status === 422);
    if (mutatePhase === 'handoff') assert.equal(resolveCount, 0, 'handoff-phase expiry avoids resolve');
    assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'pending', 'kept pending after recoverable 422');
    assert.equal(hub.threads.get('pl-1').peer_log.length, 20, 'no failed peer_log entry added');
    assert.ok(Date.parse(hub.threads.get('pl-1').peer_pauses?.['ord-1']) > Date.parse(pl.user_at));
  }

  // 4. Accepted replay and target journal receipt recovery succeed even with expired reservation and full/paused current window.
  {
    let machineCalls = 0;
    const hub = createTestHub({
      onCall: async () => {
        machineCalls++;
        throw new Error('should not call machine');
      },
    });
    const now = Date.now();
    const expiredAt = new Date(now - 2 * 3600 * 1000).toISOString();
    const pendingJournalOp = {
      operation_key: 'op-expired-accepted-on-target',
      operation_id: '55555555-5555-4555-8555-555555555555',
      thread: 'ord-1',
      text: 'Already accepted on target',
      attachment_refs: ['ref-1'],
      resolved_files: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt' }],
      created_at: expiredAt,
      status: 'pending',
    };
    const acceptedOp = {
      operation_key: 'op-old-accepted',
      operation_id: '66666666-6666-4666-8666-666666666666',
      thread: 'ord-1',
      text: 'Already accepted on source',
      attachment_refs: ['ref-1'],
      resolved_files: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt' }],
      created_at: expiredAt,
      status: 'accepted',
      peer_log_recorded: true,
      receipt: {
        queued: true,
        operation_key: 'op-old-accepted',
        operation_id: '66666666-6666-4666-8666-666666666666',
        message_id: 'msg-accepted',
        at: expiredAt,
        files: [],
      },
    };
    seedProjectLead(hub, {
      extra: {
        peer_pauses: { 'ord-1': new Date(now - 1_000).toISOString() },
        peer_log: Array.from({ length: PAIR_LIMIT }, (_, i) => ({
          at: new Date(now - 10_000 + i).toISOString(),
          thread: 'ord-1',
          direction: 'sent',
          session: 'wc-ord-1-lead-1',
          text: `current ${i}`,
        })),
        _project_lead_file_handoffs: [pendingJournalOp, acceptedOp],
      },
    });
    seedOrdinary(hub, {
      extra: {
        project_lead_handoff_receipts: {
          [pendingJournalOp.operation_id]: {
            operation_id: pendingJournalOp.operation_id,
            source_thread: 'pl-1',
            operation_key: pendingJournalOp.operation_key,
            message_id: 'msg-target-journal',
            session: 'wc-ord-1-lead-1',
            at: expiredAt,
            files: [{ ref: 'ref-1', file: '0-wc-handoff-j.txt', name: 'f.txt', path: '/state/uploads/ord-1/0-wc-handoff-j.txt' }],
          },
        },
      },
    });
    const history = makeFakeHistory([
      { id: 'm1', text: 'hi', attachments: [{ ref: 'ref-1', file: '1-f.txt', name: 'f.txt', path: '/state/uploads/pl-1/1-f.txt' }] },
    ]);

    const recovered = await dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Already accepted on target',
      operation_key: 'op-expired-accepted-on-target',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history, wake: async () => {} });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.message_id, 'msg-target-journal');
    assert.equal(hub.threads.get('pl-1')._project_lead_file_handoffs[0].status, 'accepted');
    assert.equal(hub.threads.get('pl-1').peer_log.length, 21, 'recovered journal records historical peer_log once');

    const acceptedReplay = await dispatch(hub, {
      calling_session: 'wc-pl-1-lead-1',
      action: 'message',
      thread: 'ord-1',
      text: 'Already accepted on source',
      operation_key: 'op-old-accepted',
      attachment_refs: ['ref-1'],
    }, 'hub', { attachmentHistory: history, wake: async () => {} });
    assert.deepEqual(acceptedReplay, { ok: true, ...acceptedOp.receipt });
    assert.equal(hub.threads.get('pl-1').peer_log.length, 21, 'accepted replay adds no extra peer_log');
    assert.equal(machineCalls, 0);
  }
});
