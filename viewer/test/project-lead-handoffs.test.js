'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { appError } = require('../app/state.js');
const { dispatch } = require('../app/project-lead-actions.js');
const { PAIR_LIMIT } = require('../app/peer-log.js');
const { emptyThread } = require('../app/threads.js');
const sessions = require('../app/sessions.js');

function createTestHub({
  projectLeadsOn = 'on',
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
    saved_dirs: [],
    multi_repo_projects: [],
    disconnected_projects: [],
  };

  const hub = {
    closed: false,
    removingProjects: new Set(),
    state: {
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
      { name: sessionName, role: 'lead', live: true, status: 'idle', created_at: '2026-12-14T00:00:00.000Z', queue: [] },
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
      assert.equal(heldLocks.has('ord-1'), false, 'target mutex must not be held during machine call');
      if (suffix === '/v1/uploads/handoff') {
        const src = hub.threads.get('pl-1');
        sourcePendingAtCopy = structuredClone(src.project_lead_handoffs);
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

  // Pending operation was persisted BEFORE machine copy.
  assert.equal(sourcePendingAtCopy.length, 1);
  assert.equal(sourcePendingAtCopy[0].status, 'pending');
  assert.equal(sourcePendingAtCopy[0].operation_id, res.operation_id);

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

  // Archive target AFTER acceptance: replay must still succeed without touching target permissions!
  hub.threads.get('ord-1').archived = true;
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

  // Replacement lead inspects handoff history and sees pending operation.
  const listedPending = await dispatch(hub, {
    calling_session: 'wc-pl-1-lead-2',
    action: 'handoffs',
  }, 'hub');
  assert.equal(listedPending.ok, true);
  assert.equal(listedPending.handoffs.length, 1);
  assert.equal(listedPending.handoffs[0].status, 'pending');
  assert.equal(listedPending.handoffs[0].operation_key, 'op-recover');

  // Now allow target save, but simulate failure when updating source to accepted (target accepted, source still pending).
  failOnTargetSave = false;
  let failSourceAccept = true;
  hub.save = async (record) => {
    if (record.id === 'pl-1' && failSourceAccept && record.project_lead_handoffs?.[0]?.status === 'accepted') {
      throw new Error('simulated response loss');
    }
    return origSave(record);
  };

  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-2',
    action: 'message',
    thread: 'ord-1',
    text: 'Recoverable',
    operation_key: 'op-recover',
    attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history, wake: async () => {} }), /simulated response loss/);

  // Target now has the journal receipt and queue item, while source still says pending!
  assert.equal(hub.threads.get('pl-1').project_lead_handoffs[0].status, 'pending');
  assert.equal(hub.threads.get('ord-1').queues['wc-ord-1-lead-1'].length, 1);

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

  // Target resolve failure (e.g. archived/missing copy) prevents queueing.
  await assert.rejects(() => dispatch(hub, {
    calling_session: 'wc-pl-1-lead-1', action: 'message', thread: 'ord-1', text: 'no', operation_key: 'k3', attachment_refs: ['ref-1'],
  }, 'hub', { attachmentHistory: history }), e => e.status === 409);
  assert.equal((hub.threads.get('ord-1').queues['wc-ord-1-lead-1'] || []).length, 0);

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
  seedProjectLead(hub, { extra: { project_lead_handoffs: handoffs } });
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
