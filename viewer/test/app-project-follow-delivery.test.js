'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const sessions = require('../app/sessions.js');
const cards = require('../app/cards.js');
const deliveryStatus = require('../app/delivery-status.js');
const followDelivery = require('../app/project-follow-delivery.js');
const followThroughPub = require('../app/follow-through-publication.js');
const { chatWithSnapshot, transcriptItems } = require('../app/chat.js');
const { conditionalChat, createChatCache, decorateChatResult, serializeChatJson } = require('../app/chat-cache.js');
const { projectThread } = require('../app/polling.js');
const { followUpdateHash } = require('../../connectors/hub-common');
const { startMachine } = require('./helpers/app-machine.js');

const FOLLOW_PATH = path.resolve(__dirname, '../app/project-follow.js');
const RECOVERY_PATH = path.resolve(__dirname, '../app/project-follow-recovery.js');

async function withMockModule(modulePath, mock, fn) {
  const hadPrevious = Object.hasOwn(require.cache, modulePath);
  const previous = require.cache[modulePath];
  require.cache[modulePath] = { id: modulePath, filename: modulePath, loaded: true, exports: mock };
  try {
    return await fn();
  } finally {
    if (hadPrevious) require.cache[modulePath] = previous;
    else delete require.cache[modulePath];
  }
}

async function setupHub(t, { projectLeads = 'on' } = {}) {
  const stateDir = await makeTemp('follow-delivery-');
  const machine = await startMachine();
  await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  await fs.writeFile(path.join(stateDir, 'settings.json'), JSON.stringify({
    project_leads: projectLeads,
    saved_dirs: [{ machine: 'hub', path: '/tmp/project', name: 'project' }],
  }));
  const hub = new Hub({ stateDir });
  await hub.init();
  t.after(async () => {
    await hub.close();
    await machine.stop();
  });
  return { hub, machine, stateDir };
}

async function makeProjectLeadThread(hub, overrides = {}) {
  const base = emptyThread({ machine: 'hub', project: '/tmp/project' });
  base.project_lead = true;
  base.title = 'project lead';
  const leadName = `wc-${base.id}-lead`;
  const lead = {
    name: leadName,
    role: 'lead',
    cli: 'codex',
    provider: 'gpt',
    account: 'acct-1',
    live: true,
    status: 'ready',
    ready: true,
    turn_ended: true,
    session_instance: 'inst-1',
    pane_generation: 7,
    follow_update_protocol: 1,
    _lead_input_enrollment: { state: 'committed', id: 'enr-1' },
    queue: [],
    created_at: new Date().toISOString(),
  };
  base.sessions = [lead];
  base.queues = { [leadName]: lead.queue };
  base._project_follows = {
    'src-1': {
      thread_id: 'src-1',
      generation: 1,
      status: 'active',
      followed_at: '2026-12-13T00:00:00.000Z',
      updated_at: '2026-12-13T00:00:00.000Z',
      baseline_seq: 0,
      observed_through_seq: 1,
      recent_facts: [],
      truncated: false,
    },
  };
  base._project_follow_pending = {
    'src-1:1:fact-1': {
      key: 'src-1:1:fact-1',
      source_thread_id: 'src-1',
      generation: 1,
      fact_id: 'fact-1',
      seq: 1,
      category: 'decision',
      at: '2026-12-13T00:00:01.000Z',
      label: 'Question needs an answer',
      card_id: 'card-1',
      card_kind: 'question',
      status: 'pending',
      retry_count: 0,
    },
  };
  Object.assign(base, overrides);
  await hub.save(base);
  return hub.thread(base.id);
}

test('enrolled path: exact body, marker, consumed settlement, and missing-evidence or binding-mismatch ambiguity', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  const leadName = thread.sessions[0].name;
  const calls = [];
  let submitMode = 'ambiguous';

  hub.call = async (_machine, route, method, body) => {
    calls.push({ route, method, body });
    if (route === '/v1/status') return { follow_update_protocol: 1 };
    if (route === `/v1/lead-input/${encodeURIComponent(leadName)}/submit`) {
      if (submitMode === 'ambiguous') {
        // Accepted disposition WITHOUT matching follow_update evidence is ambiguous!
        return {
          disposition: 'accepted',
          id: body.id,
          session_instance: 'inst-1',
          pane_generation: 7,
          account: 'acct-1',
        };
      }
      return {
        disposition: 'accepted',
        id: body.id,
        session_instance: 'inst-1',
        pane_generation: 7,
        account: 'acct-1',
        follow_update: { state: 'consumed', turn_ended: false },
      };
    }
    if (route.startsWith(`/v1/lead-input/${encodeURIComponent(leadName)}/receipts/`)) {
      const id = decodeURIComponent(route.split('/').pop());
      if (submitMode === 'ambiguous') return { disposition: 'accepted', id };
      if (submitMode === 'missing_binding') {
        return { disposition: 'accepted', id, follow_update: { state: 'consumed', turn_ended: true } };
      }
      if (submitMode === 'mismatched_account') {
        return {
          disposition: 'accepted',
          id,
          session_instance: 'inst-1',
          pane_generation: 7,
          account: 'acct-other',
          follow_update: { state: 'consumed', turn_ended: true },
        };
      }
      if (submitMode === 'mismatched_no_effect') {
        return {
          disposition: 'no_effect',
          id,
          session_instance: 'inst-other',
          pane_generation: 7,
          account: 'acct-1',
          follow_update: { state: 'no_effect', turn_ended: false },
        };
      }
      return {
        disposition: 'accepted',
        id,
        session_instance: 'inst-1',
        pane_generation: 7,
        account: 'acct-1',
        follow_update: { state: 'consumed', turn_ended: true },
      };
    }
    return {};
  };

  // 1. Ambiguous reply leaves entry uncertain, exposes Resume chat with queue count 0
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const lead = current.sessions[0];
    lead.queue.push({
      id: 'q-1',
      text: 'Followed thread updates',
      source: 'follow_update',
      private: true,
      at: new Date().toISOString(),
    });
    current.queues[lead.name] = lead.queue;
    await hub.save(current);
    await sessions.deliver(hub, current, lead);
  });

  const submitCall = calls.find((c) => c.route.endsWith('/submit'));
  assert.ok(submitCall);
  assert.equal(submitCall.body.kind, 'follow_update');
  assert.equal(submitCall.body.intent, 'ordinary');
  assert.equal(submitCall.body.pane_generation, 7);
  assert.equal(submitCall.body.session_instance, 'inst-1');
  assert.equal(submitCall.body.account, 'acct-1');
  assert.ok(submitCall.body.text.startsWith(`[wc:follow-update ${submitCall.body.id}]`));

  const afterAmbiguous = await hub.thread(thread.id);
  const st = followDelivery.status(hub, afterAmbiguous);
  assert.deepEqual(st, {
    state: 'uncertain',
    text: 'A thread update could not be confirmed. Resume chat to continue.',
    resume_chat: true,
    blocks_send_now: true,
  });
  const projected = deliveryStatus.publicDelivery(hub, afterAmbiguous);
  assert.deepEqual(projected.follow_update, st);
  assert.equal(followThroughPub.publicEntries(afterAmbiguous.sessions[0].queue, afterAmbiguous).length, 0);

  // Missing or mismatched binding keeps BOTH consumed and no_effect uncertain
  for (const mode of ['missing_binding', 'mismatched_account', 'mismatched_no_effect']) {
    submitMode = mode;
    const check = await followDelivery.reconcileAttempt(hub, thread.id);
    assert.equal(check.resolved, false, `${mode} must stay unresolved`);
    assert.equal(check.outcome, 'uncertain', `${mode} must remain uncertain`);
  }

  // Even if session.account changes later (e.g., switch), stored receipt binding still governs!
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current.sessions[0].account = 'acct-switched';
    await hub.save(current);
  });

  // 2. Reconcile exact attempt once machine returns matching consumed evidence against stored receipt binding
  submitMode = 'consumed';
  const rec = await followDelivery.reconcileAttempt(hub, thread.id);
  assert.equal(rec.resolved, true);
  assert.equal(rec.outcome, 'consumed');
  assert.equal(rec.turn_ended, true);

  const afterConsumed = await hub.thread(thread.id);
  assert.equal(afterConsumed.sessions[0].queue.length, 0);
  assert.equal(Object.keys(afterConsumed._project_follow_pending || {}).length, 0);
  assert.equal(afterConsumed._project_follows['src-1'].recent_facts.length, 1);
  assert.equal(followDelivery.status(hub, afterConsumed), null);
});

test('legacy path (Pi/OpenRouter): exact body, missing/mismatched binding ambiguity, and consumed hold', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  const leadName = thread.sessions[0].name;
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current.sessions[0].cli = 'pi';
    current.sessions[0].provider = 'openrouter';
    delete current.sessions[0]._lead_input_enrollment;
    await hub.save(current);
  });

  const calls = [];
  let legacyMode = 'missing';
  hub.call = async (_machine, route, method, body) => {
    calls.push({ route, method, body });
    if (route === '/v1/status') return { follow_update_protocol: 1 };
    if (route === `/v1/sessions/${encodeURIComponent(leadName)}/submit`) {
      if (legacyMode === 'missing') return { ok: true, submission: { id: body.submit_id, state: 'sent' } };
      return {
        ok: true,
        id: body.submit_id,
        session_instance: 'inst-1',
        pane_generation: 7,
        account: 'acct-1',
        follow_update: { state: 'consumed', turn_ended: false },
      };
    }
    if (route.startsWith(`/v1/sessions/${encodeURIComponent(leadName)}/submit/`)) {
      const rawId = decodeURIComponent(route.split('/').pop().split('?')[0]);
      if (legacyMode === 'wrong_id') {
        return {
          id: 'wrong-id',
          submission: { id: 'wrong-id', state: 'running' },
          session_instance: 'inst-1',
          pane_generation: 7,
          account: 'acct-1',
          follow_update: { state: 'consumed', turn_ended: false },
        };
      }
      if (legacyMode === 'wrong_no_effect') {
        return {
          id: rawId,
          submission: { id: rawId, state: 'aborted' },
          session_instance: 'inst-1',
          pane_generation: 99,
          account: 'acct-1',
          follow_update: { state: 'no_effect', turn_ended: false },
        };
      }
      return {
        id: rawId,
        submission: { id: rawId, state: 'running' },
        session_instance: 'inst-1',
        pane_generation: 7,
        account: 'acct-1',
        follow_update: { state: 'consumed', turn_ended: false },
      };
    }
    return {};
  };

  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const lead = current.sessions[0];
    lead.queue.push({
      id: 'q-legacy-1',
      text: 'Followed thread updates',
      source: 'follow_update',
      private: true,
      at: new Date().toISOString(),
    });
    current.queues[lead.name] = lead.queue;
    await hub.save(current);
    await sessions.deliver(hub, current, lead);
  });

  const submitCall = calls.find((c) => c.route.endsWith('/submit'));
  assert.ok(submitCall);
  assert.equal(submitCall.body.follow_update, true);
  assert.equal(submitCall.body.session_instance, 'inst-1');
  assert.equal(submitCall.body.pane_generation, 7);
  assert.equal(submitCall.body.account, 'acct-1');
  assert.ok(submitCall.body.text.startsWith(`[wc:follow-update ${submitCall.body.submit_id}]`));

  // Missing follow_update evidence is ambiguous -> uncertain, NOT consumed!
  const mid = await hub.thread(thread.id);
  assert.equal(followDelivery.status(hub, mid).state, 'uncertain');
  assert.equal(Object.keys(mid._project_follow_pending || {}).length, 1);

  // Mismatched ID or pane_generation must remain uncertain for both consumed & no_effect
  legacyMode = 'wrong_id';
  assert.equal((await followDelivery.reconcileAttempt(hub, thread.id)).outcome, 'uncertain');
  legacyMode = 'wrong_no_effect';
  assert.equal((await followDelivery.reconcileAttempt(hub, thread.id)).outcome, 'uncertain');

  // Reconcile gets consumed with turn_ended: false -> active turn hold
  legacyMode = 'consumed';
  const rec = await followDelivery.reconcileAttempt(hub, thread.id);
  assert.equal(rec.resolved, true);
  assert.equal(rec.outcome, 'consumed');
  assert.equal(rec.turn_ended, false);
  const queryCall = calls.find((c) => c.method === 'GET' && c.route.includes('/submit/'));
  assert.ok(queryCall.route.includes('follow_update=1'));
  const activeThread = await hub.thread(thread.id);
  assert.equal(activeThread.sessions[0].turn_ended, false);
  assert.equal(followDelivery.status(hub, activeThread).state, 'active');
  assert.equal(followDelivery.status(hub, activeThread).blocks_send_now, true);
});

test('T1 seam: lock-held single-fact reserve/mark/settle, cleared label wording, and unfollow cancellation', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  const leadName = thread.sessions[0].name;
  const mockCalls = [];
  let allowWriteCalled = 0;

  const mockFollow = {
    authorizeFollowWrite(dest) { allowWriteCalled++; return dest; },
    async reserveNextPendingInPlace(_hub, dest, { attempt_id, session_name, now }) {
      mockCalls.push({ op: 'reserve', attempt_id, session_name });
      const pending = Object.values(dest._project_follow_pending || {})
        .filter((e) => e && e.status === 'pending' && dest._project_follows?.[e.source_thread_id]?.status === 'active')
        .sort((a, b) => a.seq - b.seq);
      const head = pending[0];
      if (!head) return { reserved: false, entry: null, reason: 'none_eligible', skipped: [] };
      head.status = 'reserved';
      head.attempt_id = attempt_id;
      head.session_name = session_name;
      head.reserved_at = new Date(now).toISOString();
      mockFollow.authorizeFollowWrite(dest);
      return { reserved: true, entry: { ...head }, source: { id: head.source_thread_id, title: 'Auth fix' }, open: false, skipped: [] };
    },
    markUncertainInPlace(dest, attemptId) {
      mockCalls.push({ op: 'markUncertain', attemptId });
      let count = 0;
      for (const e of Object.values(dest._project_follow_pending || {})) {
        if (e.attempt_id === attemptId && e.status === 'reserved') { e.status = 'uncertain'; count++; }
      }
      return count;
    },
    settleAttemptInPlace(dest, attemptId, { outcome }) {
      mockCalls.push({ op: 'settle', attemptId, outcome });
      let settled = 0;
      for (const [k, e] of Object.entries(dest._project_follow_pending || {})) {
        if (e.attempt_id !== attemptId) continue;
        settled++;
        if (outcome === 'unsent' && dest._project_follows?.[e.source_thread_id]?.status === 'active') {
          e.status = 'pending';
          delete e.attempt_id;
        } else {
          delete dest._project_follow_pending[k];
        }
      }
      return { settled, needsDelivery: outcome === 'unsent' };
    },
  };

  hub.followModule = mockFollow;
  try {
    // Add a second fact on the same source so we verify only ONE fact is reserved
    await hub.withThread(thread.id, async () => {
      const current = await hub.thread(thread.id);
      current._project_follow_pending['src-1:1:fact-2'] = {
        key: 'src-1:1:fact-2',
        source_thread_id: 'src-1',
        generation: 1,
        fact_id: 'fact-2',
        seq: 2,
        category: 'completion',
        label: 'Lead posted Done',
        status: 'pending',
        retry_count: 0,
      };
      await hub.save(current);
    });

    let mode = 'no_effect';
    const submittedTexts = [];
    hub.call = async (_m, route, _method, body) => {
      if (route === '/v1/status') return { follow_update_protocol: 1 };
      if (route === `/v1/lead-input/${encodeURIComponent(leadName)}/submit`) {
        submittedTexts.push(body.text);
        if (mode === 'no_effect') {
          return {
            disposition: 'no_effect',
            id: body.id,
            session_instance: 'inst-1',
            pane_generation: 7,
            account: 'acct-1',
            follow_update: { state: 'no_effect', turn_ended: false },
          };
        }
        return {
          disposition: 'accepted',
          id: body.id,
          session_instance: 'inst-1',
          pane_generation: 7,
          account: 'acct-1',
          follow_update: { state: 'consumed', turn_ended: true },
        };
      }
      return {};
    };

    await hub.withCoordinatedThread(thread.id, async () => {
      const current = await hub.thread(thread.id);
      const lead = current.sessions[0];
      lead.queue.push({ id: 'q-one', text: 'u', source: 'follow_update', private: true, at: new Date().toISOString() });
      current.queues[lead.name] = lead.queue;
      await hub.save(current);
      await sessions.deliver(hub, current, lead);
    });

    // Reserved only fact-1, used cleared wording ("Earlier event ... no longer needs attention"), settled unsent
    assert.equal(submittedTexts.length, 1);
    assert.match(submittedTexts[0], /Earlier event — Question needs an answer \(no longer needs attention\)/);
    assert.doesNotMatch(submittedTexts[0], /Lead posted Done/);
    assert.equal(mockCalls[0].op, 'reserve');
    assert.equal(mockCalls[1].op, 'settle');
    assert.equal(mockCalls[1].outcome, 'unsent');
    assert.ok(allowWriteCalled >= 1);

    // Unfollow before next delivery -> stale queue entry must NOT submit again for old generation
    await hub.withThread(thread.id, async () => {
      const current = await hub.thread(thread.id);
      current._project_follows['src-1'].status = 'unfollowed';
      delete current._project_follow_pending['src-1:1:fact-1'];
      delete current._project_follow_pending['src-1:1:fact-2'];
      current.sessions[0].queue.push({ id: 'q-stale', text: 'u', source: 'follow_update', private: true, at: new Date().toISOString() });
      current.queues[leadName] = current.sessions[0].queue;
      await hub.save(current);
    });

    mode = 'consumed';
    await hub.withCoordinatedThread(thread.id, async () => {
      const current = await hub.thread(thread.id);
      const delivered = await sessions.deliver(hub, current, current.sessions[0]);
      assert.equal(delivered, false);
    });
    assert.equal(submittedTexts.length, 1);
    const afterUnfollow = await hub.thread(thread.id);
    assert.equal(afterUnfollow.sessions[0].queue.length, 0);
  } finally {
    delete hub.followModule;
  }
});

test('protocol compatibility: incompatible machine or role pauses without user items and surfaces in deliveryStatus', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  let statusCalls = 0;
  let submitCalls = 0;
  hub.call = async (_machine, route) => {
    if (route === '/v1/status') { statusCalls++; return {}; }
    if (route.endsWith('/submit')) { submitCalls++; }
    return {};
  };

  // Zero user queue items: schedule surfaces machine incompatibility in follow status
  followDelivery.schedule(hub, thread.id);
  await followDelivery.whenIdle(hub);

  assert.equal(statusCalls > 0, true);
  assert.equal(submitCalls, 0);
  const pausedThread = await hub.thread(thread.id);
  const st = followDelivery.status(hub, pausedThread);
  assert.equal(st.state, 'paused');
  assert.equal(st.resume_chat, false);
  assert.equal(st.blocks_send_now, false);
  assert.equal(pausedThread.sessions[0].queue.length, 0);

  const dStatus = await followDelivery.deliveryStatus(hub, pausedThread);
  assert.equal(dStatus.paused, true);
  assert.equal(dStatus.paused_reason, 'incompatible_machine');

  // Incompatible role also surfaces via status & deliveryStatus without user items
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    delete current.sessions[0].follow_update_protocol;
    delete current._follow_update_delivery;
    await hub.save(current);
  });
  const roleThread = await hub.thread(thread.id);
  assert.equal(followDelivery.status(hub, roleThread).state, 'paused');
  assert.equal((await followDelivery.deliveryStatus(hub, roleThread)).paused_reason, 'incompatible_role');
});

test('Send now blocked before mutation during reserved/active/uncertain and normal user input clears authority only at same-session admission', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  const leadName = thread.sessions[0].name;

  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const lead = current.sessions[0];
    lead.queue.push(
      {
        id: 'q-fu',
        text: 'u',
        source: 'follow_update',
        private: true,
        submit_id: 'sub-fu-1',
        at: '2026-12-13T00:00:00.000Z',
        _lead_input: { id: 'sub-fu-1', state: 'uncertain', protocol: 'enrolled', session_instance: 'inst-1', pane_generation: 7, account: 'acct-1' },
      },
      {
        id: 'q-user',
        text: 'User message',
        source: 'user',
        at: '2026-12-13T00:00:01.000Z',
      },
    );
    current.queues[leadName] = lead.queue;
    await hub.save(current);
  });

  // Send now must throw 409 BEFORE mutating queue order or send_now_priority
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    await assert.rejects(
      sessions.sendNow(hub, current, '2026-12-13T00:00:01.000Z'),
      (err) => err.status === 409,
    );
    const reloaded = await hub.thread(thread.id);
    assert.equal(reloaded.sessions[0].queue[0].id, 'q-fu');
    assert.equal(reloaded.sessions[0].queue[1].id, 'q-user');
    assert.equal(reloaded.sessions[0].queue[1].send_now_priority, undefined);
  });

  // Authority: cards and bound-session dispatcher helper deny during uncertain/active/ended follow_update turn
  await assert.rejects(
    cards.acceptCard(hub, { thread_id: thread.id, session: leadName, kind: 'needs', title: 'Should be denied', body: 'Follow update active' }),
    (err) => err.status === 409,
  );
  assert.equal(followDelivery.isBoundUpdateSession(await hub.thread(thread.id), leadName), true);

  // Public chat JSON and polling projection hide follow_update queue/sent/private fields
  const snap = await hub.thread(thread.id);
  const serialized = JSON.parse(serializeChatJson({ thread: snap }));
  assert.equal(serialized.thread.sessions[0].queue.length, 1);
  assert.equal(serialized.thread.sessions[0].queue[0].id, 'q-user');
  const polled = projectThread(snap);
  assert.equal(polled._project_follow_pending, undefined);
  assert.equal(polled.sessions[0].queue.length, 1);
});

test('unexpected end triggers scheduleUnexpected; uncertain submission does not; replacement release keeps fact pending without replay', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  const recoveryCalls = [];
  const scheduleCalls = [];

  hub.followRecovery = {
    schedule(_hub, threadId) { scheduleCalls.push(threadId); },
    scheduleUnexpected(_hub, threadId) { recoveryCalls.push(threadId); },
  };

  // 1. Ended lead with uncertain follow_update must NOT trigger automatic recovery
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const lead = current.sessions[0];
    lead.live = false;
    lead.status = 'ended';
    lead.ended_at = new Date().toISOString();
    current._project_follow_pending['src-1:1:fact-1'].status = 'uncertain';
    current._project_follow_pending['src-1:1:fact-1'].attempt_id = 'sub-ended-1';
    current._project_follow_pending['src-1:1:fact-1'].session_name = lead.name;
    lead.queue.push({
      id: 'q-uncertain',
      text: 'u',
      source: 'follow_update',
      private: true,
      submit_id: 'sub-ended-1',
      at: new Date().toISOString(),
      follow_update_facts: [{ ...current._project_follow_pending['src-1:1:fact-1'] }],
      _lead_input: { id: 'sub-ended-1', protocol: 'enrolled', state: 'uncertain', session_instance: 'inst-1', pane_generation: 7, account: 'acct-1' },
    });
    current.queues[lead.name] = lead.queue;
    await hub.save(current);
  });

  hub.call = async () => ({ disposition: 'pending', id: 'sub-ended-1', session_instance: 'inst-1', pane_generation: 7, account: 'acct-1' });
  followDelivery.schedule(hub, thread.id);
  await followDelivery.whenIdle(hub);
  assert.equal(recoveryCalls.length, 0);

  // 2. Release uncertain for replacement: keeps fact pending without replay, detaches from replacement admission
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const released = followDelivery.releaseUncertainForReplacement(current, current.sessions[0].name, 'sub-ended-1');
    assert.equal(released, true);
    assert.equal(current.sessions[0].queue.length, 0);
    assert.equal(current.sessions[0]._follow_update_detached.length, 1);
    assert.equal(current._project_follow_pending['src-1:1:fact-1'].status, 'uncertain');
    assert.equal(followDelivery.pendingFacts(current).length, 0);
    // Old ended session retains authority fence on detached attempt
    assert.equal(followDelivery.deniesAuthority(current, current.sessions[0]), true);
    await hub.save(current);
  });

  // 3. Reconcile on ended historical session settles the detached entry when late consumed evidence arrives
  hub.call = async (_m, route) => {
    if (route.includes('/receipts/sub-ended-1')) {
      return {
        disposition: 'accepted',
        id: 'sub-ended-1',
        session_instance: 'inst-1',
        pane_generation: 7,
        account: 'acct-1',
        follow_update: { state: 'consumed', turn_ended: true },
      };
    }
    return {};
  };
  const late = await followDelivery.reconcileAttempt(hub, thread.id, { submitId: 'sub-ended-1' });
  assert.equal(late.resolved, true);
  assert.equal(late.outcome, 'consumed');
  const finalThread = await hub.thread(thread.id);
  assert.equal(finalThread.sessions[0]._follow_update_detached, undefined);
  assert.equal(Object.keys(finalThread._project_follow_pending || {}).length, 0);

  // 4. Eligible unexpected end (pending fact, no uncertain submission) calls scheduleUnexpected
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current._project_follow_pending['src-1:1:fact-2'] = {
      key: 'src-1:1:fact-2',
      source_thread_id: 'src-1',
      generation: 1,
      fact_id: 'fact-2',
      seq: 2,
      category: 'completion',
      label: 'Lead posted Done',
      status: 'pending',
      retry_count: 0,
    };
    await hub.save(current);
  });
  followDelivery.schedule(hub, thread.id);
  await followDelivery.whenIdle(hub);
  assert.deepEqual(recoveryCalls, [thread.id]);

  // 5. Active persisted recovery operation calls recovery.schedule and suppresses new private discovery/queuing
  hub.followRecovery = {
    isActive: () => true,
    schedule(_hub, threadId) { scheduleCalls.push(threadId); },
    scheduleUnexpected(_hub, threadId) { recoveryCalls.push(threadId); },
  };
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current.sessions[0].live = true;
    current.sessions[0].status = 'ready';
    current.sessions[0].ready = true;
    current.sessions[0].turn_ended = true;
    await hub.save(current);
  });
  followDelivery.schedule(hub, thread.id);
  await followDelivery.whenIdle(hub);
  assert.deepEqual(scheduleCalls, [thread.id]);
  assert.equal(recoveryCalls.length, 1);
  assert.equal((await hub.thread(thread.id)).sessions[0].queue.length, 0);
});

test('user queue ordering, idle-only delivery, exact attempt matching, and ordinary user turn authority restoration', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  const leadName = thread.sessions[0].name;
  const submittedKinds = [];
  let allowReconcile = false;

  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return { follow_update_protocol: 1 };
    if (route === `/v1/lead-input/${encodeURIComponent(leadName)}/status`) {
      return { enrolled: true, enrollment_id: 'enr-1', session_instance: 'inst-1', pane_generation: 7, account: 'acct-1' };
    }
    if (route === `/v1/lead-input/${encodeURIComponent(leadName)}/submit`) {
      submittedKinds.push({ kind: body.kind, id: body.id });
      if (body.kind === 'follow_update') {
        if (submittedKinds.filter((x) => x.kind === 'follow_update').length === 1) {
          return {
            disposition: 'accepted',
            id: body.id,
            session_instance: 'inst-1',
            pane_generation: 999,
            account: 'acct-1',
            follow_update: { state: 'consumed', turn_ended: true },
          };
        }
        return {
          disposition: 'accepted',
          id: body.id,
          session_instance: 'inst-1',
          pane_generation: 7,
          account: 'acct-1',
          follow_update: { state: 'consumed', turn_ended: true },
        };
      }
      return {
        disposition: 'accepted',
        id: body.id,
        turn_id: 'turn-user-1',
        turn_state: 'active',
      };
    }
    if (route.startsWith(`/v1/lead-input/${encodeURIComponent(leadName)}/receipts/`)) {
      const id = decodeURIComponent(route.split('/').pop());
      if (!allowReconcile) return { disposition: 'accepted', id };
      return {
        disposition: 'accepted',
        id,
        session_instance: 'inst-1',
        pane_generation: 7,
        account: 'acct-1',
        follow_update: { state: 'consumed', turn_ended: true },
      };
    }
    return {};
  };

  // 1. User message queued ahead of pending follow updates: schedule must wait until user queue drains
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    await sessions.enqueue(hub, current, leadName, 'User question', 'user', false, { save: true, deliver: false });
  });
  followDelivery.schedule(hub, thread.id);
  await followDelivery.whenIdle(hub);
  let snap = await hub.thread(thread.id);
  assert.equal(snap.sessions[0].queue.length, 1);
  assert.equal(snap.sessions[0].queue[0].source, 'user');

  // 2. Idle-only: midTurn=true must NOT deliver a follow_update entry
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const lead = current.sessions[0];
    assert.equal(sessions.canDeliver(hub, current, lead, true, false, false, { head: { source: 'follow_update' } }), false);
  });

  // 3. Deliver user message, then end user turn -> schedule delivers follow_update
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    await sessions.deliver(hub, current, current.sessions[0]);
  });
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    await sessions.event(hub, { type: 'turn-ended', thread_id: thread.id, session: leadName, turn_id: 'turn-user-1', receipt_turn_id: 'turn-user-1', delivery_id: 'd-user-1', pane_generation: 7 }, new Date().toISOString(), { thread: current, deliver: false });
  });
  followDelivery.schedule(hub, thread.id);
  await followDelivery.whenIdle(hub);
  for (let i = 0; i < 30; i++) {
    const s = await hub.thread(thread.id);
    if (followDelivery.status(hub, s)?.state === 'uncertain') break;
    await new Promise((r) => setTimeout(r, 20));
  }

  snap = await hub.thread(thread.id);
  assert.equal(followDelivery.status(hub, snap).state, 'uncertain');

  // 4. Reconcile settles with matching pane_generation: 7 -> turn_ended: true
  allowReconcile = true;
  const rec = await followDelivery.reconcileAttempt(hub, thread.id);
  assert.equal(rec.resolved, true);
  assert.equal(rec.outcome, 'consumed');

  // Delayed replay after ended follow_update turn is still denied
  await assert.rejects(
    cards.acceptCard(hub, { thread_id: thread.id, session: leadName, kind: 'needs', title: 'Delayed replay', body: 'Should be denied' }),
    (err) => err.status === 409,
  );

  // Enqueueing normal user input BEFORE admission must NOT clear authority
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    await sessions.enqueue(hub, current, leadName, 'Another user question', 'user', false, { save: true, deliver: false });
  });
  assert.equal(followDelivery.deniesAuthority(await hub.thread(thread.id), (await hub.thread(thread.id)).sessions[0]), true);

  // 5. Admitting the user input on that same session restores full authority
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    await sessions.deliver(hub, current, current.sessions[0]);
  });
  const allowed = await cards.acceptCard(hub, { thread_id: thread.id, session: leadName, kind: 'needs', title: 'Allowed now', body: 'Ordinary user turn' });
  assert.ok(allowed.id || allowed.card?.id);
});

test('publicSession strips follow_update state, sent excludes follow_update, and unrelated turn-ended does not clear active turn', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  const leadName = thread.sessions[0].name;

  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const lead = current.sessions[0];
    lead.queue.push({
      id: 'q-fu-pub',
      text: 'Private update',
      source: 'follow_update',
      private: true,
      submit_id: 'sub-exact-1',
      at: new Date().toISOString(),
    });
    lead._follow_update_turn = { submit_id: 'sub-exact-1', protocol: 'enrolled', state: 'active', at: new Date().toISOString() };
    lead._follow_update_detached = [{ id: 'q-det-1', source: 'follow_update', submit_id: 'sub-old' }];
    await hub.save(current);
  });

  const current = await hub.thread(thread.id);
  const pubSession = sessions.publicSession(current.sessions[0]);
  assert.equal(pubSession.queue.length, 0);
  assert.equal(pubSession._follow_update_turn, undefined);
  assert.equal(pubSession._follow_update_detached, undefined);

  // Generic turn-ended with NO submission id must NOT transition active follow_update turn
  await hub.withCoordinatedThread(thread.id, async () => {
    const c = await hub.thread(thread.id);
    await sessions.event(hub, { type: 'turn-ended', thread_id: thread.id, session: leadName }, new Date().toISOString(), { thread: c, deliver: false });
  });
  assert.equal((await hub.thread(thread.id)).sessions[0]._follow_update_turn.state, 'active');

  // Mismatched submission.id turn-ended must NOT transition active follow_update turn
  await hub.withCoordinatedThread(thread.id, async () => {
    const c = await hub.thread(thread.id);
    await sessions.event(hub, { type: 'turn-ended', thread_id: thread.id, session: leadName, submission: { id: 'other-submit-id' } }, new Date().toISOString(), { thread: c, deliver: false });
  });
  const afterMismatch = await hub.thread(thread.id);
  assert.equal(afterMismatch.sessions[0]._follow_update_turn.state, 'active');
  assert.equal(followDelivery.deniesAuthority(afterMismatch, afterMismatch.sessions[0]), true);

  // Exact matching submission.id turn-ended transitions active -> ended (still denies delayed replay until user turn)
  await hub.withCoordinatedThread(thread.id, async () => {
    const c = await hub.thread(thread.id);
    await sessions.event(hub, { type: 'turn-ended', thread_id: thread.id, session: leadName, submission: { id: 'sub-exact-1' } }, new Date().toISOString(), { thread: c, deliver: false });
  });
  const afterMatch = await hub.thread(thread.id);
  assert.equal(afterMatch.sessions[0]._follow_update_turn.state, 'ended');
  assert.equal(followDelivery.deniesAuthority(afterMatch, afterMatch.sessions[0]), true);
  assert.equal((afterMatch.sent || []).some((e) => e.source === 'follow_update'), false);
});

test('privacy, connector fixture transcripts, lookalike marker, chat cache, and unread projection', async (t) => {
  const { hub } = await setupHub(t);
  const thread = await makeProjectLeadThread(hub);
  const leadName = thread.sessions[0].name;

  // Real Agy and Codex fixtures from machine/test/fixtures for realistic transcript structure
  const agyFixture = readFileSync(path.join(__dirname, '../../machine/test/fixtures/agy/transcript.jsonl'), 'utf8').trim();
  const codexContextFixture = readFileSync(path.join(__dirname, '../../machine/test/fixtures/codex-steps/context.jsonl'), 'utf8').trim();
  assert.ok(agyFixture.length > 0 && codexContextFixture.length > 0);

  const realSubmitId = 'sub-priv-1';
  const trustedPayload = followDelivery.formatUpdateText(realSubmitId, [{
    source_thread_id: 'src-1',
    title: 'Auth fix',
    label: 'Secret private update payload',
    open: true,
  }]);

  // 1. Persist reservation & _follow_update_publications BEFORE positive receipt (turn is still active/uncertain!)
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const lead = current.sessions[0];
    current._follow_update_publications ||= {};
    current._follow_update_publications[realSubmitId] = followUpdateHash(trustedPayload);
    lead.queue.push({
      id: 'q-priv-1',
      text: 'Followed thread updates',
      source: 'follow_update',
      private: true,
      submit_id: realSubmitId,
      at: '2026-12-13T00:05:00.000Z',
      _lead_input: {
        id: realSubmitId,
        protocol: 'enrolled',
        session: leadName,
        session_instance: 'inst-1',
        pane_generation: 7,
        account: 'acct-1',
        state: 'uncertain',
        dispatched_at: '2026-12-13T00:05:00.000Z',
      },
    });
    current.queues[leadName] = lead.queue;
    await hub.save(current);
  });

  // Activity step emitted while uncertain must be marked internal (excluded from public steps)
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    await sessions.event(hub, {
      type: 'step',
      thread_id: thread.id,
      session: leadName,
      phase: 'start',
      step: { id: 'step-priv-1', kind: 'read', label: 'Reading src-1', started_at: '2026-12-13T00:05:01.000Z' },
    }, '2026-12-13T00:05:01.000Z', { thread: current, deliver: false });
  });
  const withPrivateStep = await hub.thread(thread.id);
  assert.equal(withPrivateStep.sessions[0].steps[0].internal, true);
  assert.equal(sessions.publicSession(withPrivateStep.sessions[0]).steps.length, 0);

  // Build real Codex transcript (extending context.jsonl) and Agy transcript (extending agy/transcript.jsonl):
  // Turn 1: Trusted follow_update (distinct input + distinct reply + tool call)
  // Turn 2: User lookalike [wc:follow-update fake-user-marker] (MUST stay visible!)
  // Turn 3: Next true user turn (MUST stay visible!)
  const codexTranscript = [
    codexContextFixture,
    JSON.stringify({ type: 'turn_context', payload: { turn_id: 't-fu', cwd: '/tmp/project' } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:05:00.000Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: trustedPayload }] } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:05:02.000Z', payload: { type: 'function_call', name: 'bash', arguments: '{"cmd":"wc.js"}', call_id: 'call-priv' } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:05:03.000Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Private follow-update reply that must be hidden' }] } }),
    JSON.stringify({ type: 'turn_context', payload: { turn_id: 't-lookalike', cwd: '/tmp/project' } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:06:00.000Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '[wc:follow-update user-typed-fake]\nUser lookalike message' }] } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:06:05.000Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Visible reply to lookalike' }] } }),
    JSON.stringify({ type: 'turn_context', payload: { turn_id: 't-user', cwd: '/tmp/project' } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:07:00.000Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Real user question' }] } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:07:05.000Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Real user reply' }] } }),
  ].join('\n') + '\n';

  let transcriptData = codexTranscript;
  let transcriptGen = 'gen-1';
  hub.call = async (_m, route) => {
    if (route.includes('/transcript')) {
      return {
        data: transcriptData,
        gen: transcriptGen,
        start: 0,
        end: Buffer.byteLength(transcriptData),
      };
    }
    return {};
  };

  // Check chatWithSnapshot and conditionalChat cache
  const cache = createChatCache();
  const chat1 = await chatWithSnapshot(hub, thread.id);
  const items1 = chat1.result.items;
  assert.equal(items1.some((i) => /Secret private update payload|Private follow-update reply/.test(i.text || '')), false);
  assert.equal(items1.some((i) => /User lookalike message/.test(i.text || '')), true);
  assert.equal(items1.some((i) => /Visible reply to lookalike/.test(i.text || '')), true);
  assert.equal(items1.some((i) => /Real user question/.test(i.text || '')), true);
  assert.equal(items1.some((i) => /Real user reply/.test(i.text || '')), true);

  // Verify conditionalChat strips _follow_update_publications and exposes delivery_status.follow_update
  const cachedResp = await conditionalChat(hub, thread.id, { cache, decorate: decorateChatResult, includeResult: true });
  assert.equal(cachedResp.status, 200);
  const wireBody = JSON.parse(cachedResp.bodyBytes.toString('utf8'));
  assert.equal(wireBody.thread._follow_update_publications, undefined);
  assert.equal(wireBody.thread.delivery_status.follow_update.state, 'uncertain');
  assert.equal(wireBody.queued, 0);

  // Also test real Agy fixture transcript + lookalike + unread projection
  const agyWithPrivate = [
    agyFixture,
    JSON.stringify({ type: 'USER_INPUT', content: trustedPayload, created_at: '2026-12-13T00:10:00.000Z' }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', content: 'Agy hidden follow reply', created_at: '2026-12-13T00:10:02.000Z' }),
  ].join('\n') + '\n';
  const agySnap = await hub.thread(thread.id);
  const agyItems = transcriptItems('agy', agyWithPrivate, agySnap, leadName);
  assert.deepEqual(agyItems.map((i) => i.text), ['reply with the word ok', 'ok']);

  // Unread projection (matching assistant-popup computeMarkers):
  // If user already saw through 2026-12-13T00:07:05.000Z, an active/uncertain/consumed private follow_update
  // turn at 2026-12-13T00:10:00.000Z must NOT advance newest lead activity (unread remains false).
  const agyOnlyPrivateAfterSeen = [
    JSON.stringify({ type: 'USER_INPUT', content: 'Initial user ask', created_at: '2026-12-13T00:01:00.000Z' }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', content: 'Initial reply', created_at: '2026-12-13T00:01:05.000Z' }),
    JSON.stringify({ type: 'USER_INPUT', content: trustedPayload, created_at: '2026-12-13T00:10:00.000Z' }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', content: 'Private reply after seen', created_at: '2026-12-13T00:10:05.000Z' }),
  ].join('\n') + '\n';
  const parsedForUnread = transcriptItems('agy', agyOnlyPrivateAfterSeen, agySnap, leadName);
  const newestLeadActivity = parsedForUnread
    .filter((i) => i.type === 'assistant' || i.type === 'context')
    .map((i) => i.at)
    .sort()
    .pop();
  assert.equal(newestLeadActivity, '2026-12-13T00:01:05.000Z');

  // Verify chat cache invalidates cleanly when a new trusted follow_update publication is saved
  // and transcript appends that turn
  const secondId = 'sub-priv-2';
  const secondPayload = followDelivery.formatUpdateText(secondId, [{
    source_thread_id: 'src-1',
    title: 'Auth fix',
    label: 'Second secret update',
    open: true,
  }]);
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current._follow_update_publications[secondId] = followUpdateHash(secondPayload);
    await hub.save(current);
  });
  transcriptData = codexTranscript + [
    JSON.stringify({ type: 'turn_context', payload: { turn_id: 't-fu-2', cwd: '/tmp/project' } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:12:00.000Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: secondPayload }] } }),
    JSON.stringify({ type: 'response_item', timestamp: '2026-12-13T00:12:02.000Z', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Second hidden reply' }] } }),
  ].join('\n') + '\n';
  transcriptGen = 'gen-2';
  const cachedResp2 = await conditionalChat(hub, thread.id, { cache, decorate: decorateChatResult, ifNoneMatch: cachedResp.etag, includeResult: true });
  assert.equal(cachedResp2.status, 200);
  assert.equal(cachedResp2.result.items.some((i) => /Second secret update|Second hidden reply/.test(i.text || '')), false);
});
