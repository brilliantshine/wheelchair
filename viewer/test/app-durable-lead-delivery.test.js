'use strict';

require('./helpers/isolate-models');

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const { makeTempSync } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub.js');
const leadInput = require('../app/lead-input.js');
const { freePort, startServer } = require('./helpers/server.js');

function initRepo(dir) {
  execFileSync('git', ['init', '-b', 'main', dir], { stdio: 'ignore' });
  execFileSync('git', ['-C', dir, 'config', 'user.email', 'test@example.com'], { stdio: 'ignore' });
  execFileSync('git', ['-C', dir, 'config', 'user.name', 'Test User'], { stdio: 'ignore' });
  fs.writeFileSync(path.join(dir, 'README.md'), 'init\n');
  execFileSync('git', ['-C', dir, 'add', '.'], { stdio: 'ignore' });
  execFileSync('git', ['-C', dir, 'commit', '-m', 'init'], { stdio: 'ignore' });
}

async function waitFor(fn, { timeoutMs = 6000, intervalMs = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

/**
 * Isolated fake machine server + real Hub + viewer HTTP server.
 * Models fake tmux terminal writes (`terminalWrites`), enrolled `/v1/lead-input/:name`
 * endpoints, and fault/version boundaries for T2 isolated integration tests.
 */
async function createIsolatedHarness({
  supportsEnrolledInput = true,
  provider = 'claude',
  cli = 'claude',
  queueRetryInterval = 50,
} = {}) {
  const root = makeTempSync('durable-lead-t2-');
  const hubStateDir = path.join(root, 'hub-state');
  const cacheRoot = path.join(root, 'cache');
  const repoDir = path.join(root, 'repo');
  fs.mkdirSync(hubStateDir, { recursive: true });
  fs.mkdirSync(cacheRoot, { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });
  initRepo(repoDir);

  const secret = 'test-machine-secret';
  const machineState = {
    supportsEnrolledInput,
    unreachable: false,
    enrolledBySession: new Map(),
    receiptsBySession: new Map(),
    statusBySession: new Map(),
    legacySubmitStates: new Map(),
    terminalWrites: [],
    submitAttempts: [],
    reportNotices: [],
    onNoticeHook: null,
    onReceiptHook: null,
    legacySubmits: [],
    legacyReply: null,
    archiveCalls: 0,
    transcriptBySession: new Map(),
    dropNextSubmitReply: false,
    dropNextEnrollReply: false,
    dropNextFinalizeReply: false,
    onSubmitHook: null,
    onFinalizeHook: null,
  };

  function getSessionReceipts(name) {
    if (!machineState.receiptsBySession.has(name)) {
      machineState.receiptsBySession.set(name, new Map());
    }
    return machineState.receiptsBySession.get(name);
  }

  function getSessionStatus(name) {
    if (!machineState.statusBySession.has(name)) {
      machineState.statusBySession.set(name, {
        protocol: 1,
        enrolled: false,
        pane_generation: 1,
        account: 'default-claude',
        session_instance: `inst-${name}-1`,
        turn_id: null,
        idle_boundary: 'idle-0',
      });
    }
    return machineState.statusBySession.get(name);
  }

  const machineServer = http.createServer((req, res) => {
    if (machineState.unreachable) {
      res.destroy();
      return;
    }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      const body = raw ? JSON.parse(raw) : {};
      const send = (code, data) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      const url = new URL(req.url, 'http://127.0.0.1');
      const parts = url.pathname.split('/').filter(Boolean);

      if (req.method === 'POST' && url.pathname === '/v1/archive') {
        machineState.archiveCalls++;
        return send(200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/v1/status') {
        return send(200, { ok: true, live_restart: 1, sessions: [] });
      }
      if (req.method === 'GET' && url.pathname === '/v1/sessions') {
        return send(200, [...machineState.statusBySession.entries()].map(([name, st]) => ({
          name,
          running: st.running !== false,
          status: st.running === false ? 'stopped' : 'ready',
          pane_generation: st.pane_generation,
          ...(st.managed ? { managed: true, thread_id: st.thread_id, session_instance: st.session_instance } : {}),
        })));
      }

      if (parts[0] === 'v1' && parts[1] === 'sessions' && parts[3] === 'transcript' && req.method === 'GET') {
        const name = decodeURIComponent(parts[2]);
        const data = machineState.transcriptBySession.get(name) || '';
        return send(200, { data, gen: 1, end: data.length });
      }

      if (parts[0] === 'v1' && parts[1] === 'sessions' && parts[3] === 'submit' && parts[4] && parts.length === 5 && req.method === 'GET') {
        const subId = decodeURIComponent(parts[4]);
        const st = machineState.legacySubmitStates.get(subId);
        if (!st) return send(404, { error: 'not found' });
        return send(200, { submission: st });
      }

      if (parts[0] === 'v1' && parts[1] === 'sessions' && parts[3] === 'submit' && req.method === 'POST') {
        const name = decodeURIComponent(parts[2]);
        machineState.legacySubmits.push({ name, body });
        machineState.terminalWrites.push({ route: 'legacy', name, id: body.submit_id, text: body.text });
        if (machineState.dropNextSubmitReply) {
          machineState.dropNextSubmitReply = false;
          res.destroy();
          return;
        }
        return send(200, machineState.legacyReply ? machineState.legacyReply(body) : { ok: true, submit_id: body.submit_id });
      }

      if (parts[0] === 'v1' && parts[1] === 'sessions' && parts[3] === 'switch' && req.method === 'POST') {
        return send(200, { ok: true, state: 'accepted' });
      }

      if (parts[0] === 'v1' && parts[1] === 'lead-input') {
        if (!machineState.supportsEnrolledInput) {
          return send(404, { error: 'not found' });
        }
        const name = decodeURIComponent(parts[2]);
        const st = getSessionStatus(name);
        const receipts = getSessionReceipts(name);

        if (parts.length === 3 && req.method === 'GET') {
          const eid = machineState.enrolledBySession.get(name) || null;
          return send(200, { ...st, enrolled: Boolean(eid), enrollment_id: eid });
        }
        if (parts[3] === 'enroll' && req.method === 'POST') {
          if (typeof body.enrollment_id !== 'string' || !body.enrollment_id) {
            return send(400, { error: 'enrollment_id required' });
          }
          machineState.enrolledBySession.set(name, body.enrollment_id);
          st.enrolled = true;
          st.enrollment_id = body.enrollment_id;
          if (machineState.dropNextEnrollReply) {
            machineState.dropNextEnrollReply = false;
            res.destroy();
            return;
          }
          return send(200, { ...st, enrolled: true, enrollment_id: body.enrollment_id });
        }
        if (parts[3] === 'report-notice' && req.method === 'POST') {
          machineState.reportNotices.push({ name, body });
          if (machineState.onNoticeHook) await machineState.onNoticeHook({ name, body });
          return send(body.turn_id === st.turn_id ? 200 : 409, { noted: body.turn_id === st.turn_id });
        }
        if (parts[3] === 'submit' && req.method === 'POST') {
          machineState.submitAttempts.push({ name, body });
          if (machineState.onSubmitHook) {
            const custom = await machineState.onSubmitHook({ name, body, st, receipts, send, res });
            if (custom === true) return;
          }
          const existing = receipts.get(body.id);
          if (existing) {
            if (existing.disposition === 'unsent') {
              return send(200, existing);
            }
            if (existing.disposition === 'buffered' && body.retry === true) {
              machineState.terminalWrites.push({ route: 'enrolled-enter', name, id: body.id, text: body.text });
              const accepted = {
                disposition: 'accepted',
                turn_id: existing.turn_id || `turn-${body.id.slice(0, 6)}`,
                turn_state: 'active',
                transcript_record: { id: `rec-${body.id.slice(0, 6)}`, ordinal: machineState.terminalWrites.length },
              };
              receipts.set(body.id, accepted);
              st.turn_id = accepted.turn_id;
              st.idle_boundary = null;
              if (machineState.dropNextSubmitReply) {
                machineState.dropNextSubmitReply = false;
                res.destroy();
                return;
              }
              return send(200, accepted);
            }
            return send(200, existing);
          }
          machineState.terminalWrites.push({ route: 'enrolled', name, id: body.id, text: body.text, intent: body.intent });
          const turnId = body.intent === 'send_now' && body.turn_id ? body.turn_id : `turn-${body.id.slice(0, 6)}`;
          const accepted = {
            disposition: 'accepted',
            turn_id: turnId,
            turn_state: 'active',
            transcript_record: { id: `rec-${body.id.slice(0, 6)}`, ordinal: machineState.terminalWrites.length },
          };
          receipts.set(body.id, accepted);
          st.turn_id = turnId;
          st.idle_boundary = null;
          if (machineState.dropNextSubmitReply) {
            machineState.dropNextSubmitReply = false;
            res.destroy();
            return;
          }
          return send(200, accepted);
        }
        if (parts[3] === 'receipts' && parts[4] && parts.length === 5 && req.method === 'GET') {
          const id = decodeURIComponent(parts[4]);
          if (machineState.onReceiptHook) {
            const custom = await machineState.onReceiptHook({ name, id, st, receipts, send, res });
            if (custom === true) return;
          }
          const rec = receipts.get(id);
          if (!rec) return send(200, { disposition: 'absent' });
          return send(200, rec);
        }
        if (parts[3] === 'receipts' && parts[4] && parts[5] === 'finalize' && req.method === 'POST') {
          const id = decodeURIComponent(parts[4]);
          if (machineState.onFinalizeHook) {
            const custom = await machineState.onFinalizeHook({ name, id, body, st, receipts, send, res });
            if (custom === true) return;
          }
          const rec = receipts.get(id);
          if (!rec || rec.disposition === 'absent' || rec.disposition === 'no_effect' || (rec.disposition === 'buffered' && st.running === false)) {
            const unsent = { disposition: 'unsent', permanent: true, reason: rec?.reason || 'finalized_absent' };
            receipts.set(id, unsent);
            if (machineState.dropNextFinalizeReply) {
              machineState.dropNextFinalizeReply = false;
              res.destroy();
              return;
            }
            return send(200, unsent);
          }
          return send(200, rec);
        }
      }

      send(404, { error: 'not found' });
    });
  });

  const machinePort = await freePort();
  await new Promise((resolve) => machineServer.listen(machinePort, '127.0.0.1', resolve));

  await fsp.writeFile(
    path.join(hubStateDir, 'machines.json'),
    JSON.stringify({
      hub: { name: 'hub', address: '127.0.0.1', port: machinePort, secret },
    }, null, 2),
  );
  await fsp.writeFile(
    path.join(hubStateDir, 'settings.json'),
    JSON.stringify({
      default_cli: cli,
      style_version: 1,
      style: { length: 'short', lists: 'when-helpful', terms: 'build-up', never_say: [], text: 'Initial style' },
      accounts: {
        [provider]: [
          { id: `default-${provider}`, label: 'Default' },
          { id: `alt-${provider}`, label: 'Alt' },
        ],
      },
      projects: [{ machine: 'hub', path: repoDir, approved: true }],
    }, null, 2),
  );

  let hub = new Hub({ stateDir: hubStateDir, cacheRoot, queueRetryInterval });
  await hub.init();

  const leadName = 'wc-t1-lead';
  const thread = {
    id: 't1',
    title: 'Durable test thread',
    machine: 'hub',
    project: repoDir,
    worktree: repoDir,
    branch: 'main',
    cli,
    provider,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    cards: [],
    pinned: {},
    sent: [],
    queues: { [leadName]: [] },
    sessions: [
      {
        name: leadName,
        role: 'lead',
        cli,
        provider,
        account: `default-${provider}`,
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        turn_ended_at: new Date().toISOString(),
        pane_generation: 1,
        session_instance: `inst-${leadName}-1`,
        queue: [],
        created_at: new Date().toISOString(),
      },
    ],
  };
  await hub.save(thread);

  return {
    root,
    hubStateDir,
    cacheRoot,
    repoDir,
    secret,
    machineState,
    leadName,
    threadId: 't1',
    get hub() { return hub; },
    async restartHub() {
      await hub.close();
      hub = new Hub({ stateDir: hubStateDir, cacheRoot, queueRetryInterval });
      await hub.init();
      return hub;
    },
    async close() {
      await hub.close();
      machineServer.closeAllConnections?.();
      await new Promise((resolve) => machineServer.close(resolve));
    },
  };
}

test('R3-B: Send now refuses reordering when an earlier pinned legacy reservation is possibly accepted and blocks legacy mid-turn POST while busy', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 60_000 });
  try {
    h.machineState.dropNextSubmitReply = true;
    let original;
    let next;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'original input with lost acknowledgment', 'user', false, { save: true, deliver: true });
      original = t.sessions[0].queue[0];
      await h.hub.enqueue(t, h.leadName, 'next ordinary input', 'user', false, { save: true, deliver: false });
      next = t.sessions[0].queue[1];
    });

    assert.equal(original._lead_input?.protocol, 'legacy');
    assert.equal(h.machineState.legacySubmits.length, 1);
    assert.equal(h.machineState.terminalWrites.length, 1);

    const before = await h.hub.thread(h.threadId);
    assert.equal(before.sessions[0].turn_ended, true, 'lost original response is not settlement');
    assert.equal(before.sent.length, 0);

    await assert.rejects(
      () => h.hub.sendNow(h.threadId, next.at),
      (err) => err.status === 409 && /unresolved message already owns the next dispatch/.test(err.message),
      'Send now refuses reordering ahead of an unresolved pinned legacy reservation',
    );

    const after = await h.hub.thread(h.threadId);
    assert.deepEqual(
      after.sessions[0].queue.map((e) => e.id),
      [original.id, next.id],
      'later message stays in its original order',
    );
    assert.equal(after.sessions[0].queue[1].send_now_priority, undefined, 'later message priority is untouched');
    assert.equal(after.sessions[0].queue[1].send_now_at, undefined, 'later message send_now_at is untouched');
    assert.equal(h.machineState.legacySubmits.length, 1, 'no second legacy POST occurred');
    assert.equal(h.machineState.terminalWrites.length, 1, 'no second terminal write occurred');
    assert.equal(after.sent.length, 0, 'no sent row was recorded');

    // Ordinary/front insert (e.g. enqueue(..., first = true)) cannot bypass the unresolved pinned reservation.
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'front insert while pinned', 'app', true, { save: true, deliver: false });
    });
    const afterFront = await h.hub.thread(h.threadId);
    assert.equal(
      afterFront.sessions[0].queue[0].id,
      original.id,
      'ordinary/front insert stays behind unresolved pinned legacy reservation',
    );
    assert.equal(afterFront.sessions[0].queue[1].text, 'front insert while pinned');
    assert.equal(afterFront.sessions[0].queue[2].id, next.id);

    // Targeting the already-reserved legacy queue head while Hub still looks idle after lost ack must not rewrite intent or send mid_turn:true.
    const headIdleSent = await h.hub.sendNow(h.threadId, original.at);
    assert.equal(headIdleSent, false, 'already-reserved legacy head returns false with no write while idle');
    const afterHeadIdle = await h.hub.thread(h.threadId);
    assert.equal(afterHeadIdle.sessions[0].queue[0]._lead_input?.intent, 'ordinary', 'original POST intent stays ordinary');
    assert.equal(afterHeadIdle.sessions[0].queue[0].send_now_priority, undefined, 'already-reserved legacy head priority stays untouched');
    assert.equal(h.machineState.legacySubmits.length, 1, 'no mid_turn:true POST for already-reserved legacy head while idle');

    // Even when targeting the already-pinned legacy queue head directly, busy lead must not receive a mid-turn POST.
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0].turn_ended = false;
      await h.hub.save(t);
    });
    const headBusySent = await h.hub.sendNow(h.threadId, original.at);
    assert.equal(headBusySent, false, 'pinned legacy head does not send mid-turn while busy');
    assert.equal(h.machineState.legacySubmits.length, 1, 'still no second legacy POST while busy');
  } finally {
    await h.close();
  }
});

test('R3-B: fresh Send now on known-idle legacy machine normalizes to ordinary payload without mid_turn', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 60_000 });
  try {
    let entryAt;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      assert.equal(t.sessions[0].turn_ended, true);
      await h.hub.enqueue(t, h.leadName, 'fresh idle legacy send now', 'user', false, { save: true, deliver: false });
      entryAt = t.sessions[0].queue[0].at;
    });

    const sent = await h.hub.sendNow(h.threadId, entryAt);
    assert.equal(sent, true);
    assert.equal(h.machineState.legacySubmits.length, 1);
    assert.equal(Object.hasOwn(h.machineState.legacySubmits[0].body, 'mid_turn'), false, 'idle legacy Send now normalizes to ordinary payload without mid_turn');
  } finally {
    await h.close();
  }
});

test('two waiting reports + lost ack + hub restart: active vs ended settlement counts 1 write per turn', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    h.machineState.dropNextSubmitReply = true;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'Start turn with two waiting reports', 'user');
    });

    assert.equal(h.machineState.terminalWrites.length, 1, 'exactly 1 terminal write occurred');

    // Enqueue two saved reviewer results while the initial input ack was lost.
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, '[wc:from wc-t1-reviewer] result: Report one', 'result', false, { save: true, deliver: false });
      await h.hub.enqueue(t, h.leadName, '[wc:from wc-t1-reviewer-2] result: Report two', 'result', false, { save: true, deliver: false });
    });

    // Restart hub before receipt settlement (turn still active on machine).
    await h.restartHub();

    const afterRestart = await h.hub.thread(h.threadId);
    const lead = afterRestart.sessions.find((s) => s.name === h.leadName);
    assert.equal(lead.queue.length, 2, 'initial user message settled into sent history; 2 reports still waiting');
    assert.equal(afterRestart.sent.length, 1, 'initial message recorded once in sent history');
    assert.ok(lead.active_completion_hold, 'completion hold keeps both waiting reports until turn ends');
    assert.equal(h.machineState.terminalWrites.length, 1, 'still only 1 terminal write');

    // Complete turn 1 -> should release ONLY report 1.
    await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'turn-ended',
      receipt_turn_id: lead.active_completion_hold.turn_id,
      delivery_id: 'del-turn-1',
    });

    const midThread = await waitFor(async () => {
      const current = await h.hub.thread(h.threadId);
      return h.machineState.terminalWrites.length === 2 && current.sent.length === 2 && current;
    }, { label: 'report 1 delivery and settlement' });
    assert.equal(midThread.sessions[0].queue.length, 1, 'report 2 waits while report 1 turn is active');
    assert.equal(midThread.sent.length, 2);

    // Complete report 1 turn -> releases report 2.
    await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'turn-ended',
      receipt_turn_id: midThread.sessions[0].active_completion_hold.turn_id,
      delivery_id: 'del-turn-2',
    });

    const finalThread = await waitFor(async () => {
      const current = await h.hub.thread(h.threadId);
      return h.machineState.terminalWrites.length === 3 && current.sent.length === 3 && current;
    }, { label: 'report 2 delivery and settlement' });
    assert.equal(finalThread.sessions[0].queue.length, 0);
    assert.equal(finalThread.sent.length, 3, 'exact 3 sent history rows');
  } finally {
    await h.close();
  }
});

test('ended lost ack + late replay of completion does not duplicate history or restore busy', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    h.machineState.onSubmitHook = async ({ name, body, st, receipts, send, res }) => {
      h.machineState.terminalWrites.push({ route: 'enrolled', name, id: body.id, text: body.text });
      const turnId = 'turn-ended-early';
      const completion = {
        session: name,
        type: 'turn-ended',
        receipt_turn_id: turnId,
        delivery_id: 'del-ended-early',
      };
      receipts.set(body.id, {
        disposition: 'accepted',
        turn_id: turnId,
        turn_state: 'ended',
        completion,
      });
      st.turn_id = null;
      st.idle_boundary = 'idle-1';
      res.destroy();
      return true;
    };

    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'Quick ended message', 'user');
    });

    h.machineState.onSubmitHook = null;
    await h.restartHub();

    const t = await h.hub.thread(h.threadId);
    const lead = t.sessions[0];
    assert.equal(lead.queue.length, 0, 'ended receipt consumed queue entry');
    assert.equal(t.sent.length, 1, 'sent history recorded once');
    assert.equal(lead.turn_ended, true, 'ended turn stays idle');
    assert.equal(lead.active_completion_hold, undefined, 'completion applied and hold cleared');

    // Late replay of the same completion event is a no-op.
    const replay = await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'turn-ended',
      receipt_turn_id: 'turn-ended-early',
      delivery_id: 'del-ended-early',
    });
    assert.equal(replay.duplicate, true);
  } finally {
    await h.close();
  }
});

test('mixed-version: older machine without lead-input skips Send now while busy and pins legacy fallback', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 5000 });
  try {
    let entryAt;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0].turn_ended = false;
      await h.hub.enqueue(t, h.leadName, 'Queued while busy', 'user', false, { save: true, deliver: false });
      entryAt = t.sessions[0].queue[0].at;
    });
    const sent = await h.hub.sendNow(h.threadId, entryAt);
    assert.equal(sent, false, 'legacy Send now refused while busy on older machine');

    assert.equal(h.machineState.legacySubmits.length, 0, 'no legacy Send now POST sent while busy');
    const afterDefer = await h.hub.thread(h.threadId);
    assert.equal(afterDefer.sessions[0].queue[0].send_now_priority, true, 'priority preserved for ordinary delivery');

    // Turn ends -> ordinary delivery uses pinned legacy fallback.
    await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'turn-ended',
      delivery_id: 'del-legacy-turn',
    });
    const delivered = await waitFor(async () => {
      const current = await h.hub.thread(h.threadId);
      return h.machineState.legacySubmits.length === 1 && current.sessions[0].queue.length === 0 && current;
    }, { label: 'ordinary legacy fallback settled' });
    assert.equal(h.machineState.legacySubmits[0].body.mid_turn, undefined);
    assert.ok(delivered.sessions[0].legacy_completion_hold, 'deferred Send now holds Archive after ordinary delivery');
  } finally {
    await h.close();
  }
});

test('replacement acceptance and finalized-unsent restore queue ordering and barrier', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    // 1. Accepted on unavailable original lead, then machine comes back.
    h.machineState.dropNextSubmitReply = true;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'Original lead message', 'user');
    });
    const origId = (await h.hub.thread(h.threadId)).sessions[0].queue[0].submit_id;

    // Simulate replacement lead while original machine is unreachable.
    h.machineState.unreachable = true;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0].live = false;
      t.sessions[0].status = 'stopped';
      t.sessions.push({
        name: 'wc-t1-lead-2',
        role: 'lead',
        cli: 'claude',
        provider: 'claude',
        account: 'default-claude',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        queue: [{ id: 'later-1', text: 'Later message', source: 'user', at: new Date().toISOString() }],
        created_at: new Date().toISOString(),
      });
      t.queues['wc-t1-lead-2'] = t.sessions[1].queue;
      await h.hub.save(t);
    });

    // Delivery barrier prevents wc-t1-lead-2 from delivering while wc-t1-lead has unresolved receipt.
    await h.hub.retryQueues();
    assert.equal(h.machineState.terminalWrites.length, 1, 'replacement blocked by delivery barrier');

    // Machine recovers -> original receipt settles as accepted (and turn ends) -> replacement delivers later message.
    h.machineState.unreachable = false;
    const origReceipts = h.machineState.receiptsBySession.get(h.leadName);
    origReceipts.set(origId, {
      disposition: 'accepted',
      turn_id: 'turn-orig',
      turn_state: 'ended',
      completion: { session: h.leadName, type: 'turn-ended', receipt_turn_id: 'turn-orig', delivery_id: 'del-orig-end' },
    });

    await h.hub.retryQueues();
    const afterSettle = await h.hub.thread(h.threadId);
    assert.equal(afterSettle.sent.some((s) => s.submit_id === origId && s.to === h.leadName), true, 'settled against original lead');
    assert.equal(h.machineState.terminalWrites.length, 2, 'replacement delivered later message after barrier cleared');
  } finally {
    await h.close();
  }
});

test('Take back finalizes on machine and refuses late race after unsent', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    // Simulate a pending/absent dispatch that lost its ack before reaching terminal.
    h.machineState.onSubmitHook = async ({ res }) => {
      res.destroy();
      return true;
    };
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'Take back me', 'user');
    });
    h.machineState.onSubmitHook = null;

    const before = await h.hub.thread(h.threadId);
    const entry = before.sessions[0].queue[0];
    assert.ok(entry.submit_id, 'entry has submit_id');

    const res = await h.hub.takeBack(h.threadId, { id: entry.id });
    assert.equal(res.taken_back, true);

    // Late submit with the finalized ID is rejected as unsent by machine.
    const lateRes = await fetch(`http://127.0.0.1:${(await h.hub.machine('hub')).port}/v1/lead-input/${h.leadName}/submit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: entry.submit_id, text: 'Take back me', intent: 'ordinary' }),
    });
    const lateBody = await lateRes.json();
    assert.equal(lateBody.disposition, 'unsent', 'late request cannot type after finalization');
  } finally {
    await h.close();
  }
});

test('pinned style preserved across buffered draft Enter-only retry', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    h.machineState.onSubmitHook = async ({ name, body, receipts, send }) => {
      if (body.retry) return false; // fall through to default Enter-only accept
      h.machineState.terminalWrites.push({ route: 'enrolled-paste', name, id: body.id, text: body.text });
      receipts.set(body.id, { disposition: 'buffered', reason: 'enter failed' });
      send(200, { disposition: 'buffered', reason: 'enter failed' });
      return true;
    };

    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'Pinned style message', 'user');
    });

    const bufferedThread = await h.hub.thread(h.threadId);
    const pinnedText = bufferedThread.sessions[0].queue[0]._lead_input.text;
    assert.ok(pinnedText.includes('[wc:style]'), 'initial style appended and pinned');

    // Change settings style before Enter-only retry.
    await h.hub.state.updateSettings((s) => ({
      ...s,
      style_version: 2,
      style: { length: 'long', lists: 'when-helpful', terms: 'build-up', never_say: [], text: 'Updated style' },
    }));

    await h.hub.retryQueues();
    const afterRetry = await h.hub.thread(h.threadId);
    assert.equal(afterRetry.sessions[0].queue.length, 0);
    assert.equal(afterRetry.sessions[0].style_version, 1, 'delivered style_version matches pinned payload');
    assert.equal(afterRetry.sent[0].text, pinnedText, 'sent history matches pinned payload');
  } finally {
    await h.close();
  }
});

test('offline & spilled chat merges only by transcript_record coordinate, not matching text', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    // Seed 500 spilled entries + 1 durable entry with a real T14 uuid/ordinal coordinate,
    // plus an entry from an unrelated earlier run (pane_generation: 0) at the same ordinal.
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0].pane_generation = 1;
      t.sessions[0].cli_session_id = 'sess-live';
      const spilled = [];
      for (let i = 0; i < 500; i++) {
        spilled.push({
          to: h.leadName,
          text: i === 0 ? 'Repeated hello' : (i === 1 ? 'Cross-run hello' : `Spilled ${i}`),
          source: 'user',
          at: new Date(1700000000000 + i * 1000).toISOString(),
          queue_id: `q-spill-${i}`,
          submit_id: `sub-spill-${i}`,
          ...(i === 0 ? { transcript_record: { uuid: 'rec-spill-0', ordinal: 1 }, receipt_binding: { pane_generation: 1, cli_session_id: 'sess-live' } } : {}),
          ...(i === 1 ? { transcript_record: { ordinal: 0 }, receipt_binding: { pane_generation: 0, cli_session_id: 'sess-old' } } : {}),
        });
      }
      // The history file can exist before the thread's spill marker is saved.
      await h.hub.appendSent(t, spilled);
      await h.hub.save(t);
    });

    // Offline (machine unreachable, no transcript): chat still shows spilled durable rows.
    h.machineState.unreachable = true;
    const offlineChat = await h.hub.chat(h.threadId);
    const offlineRepeated = offlineChat.items.filter((item) => item.type === 'human' && item.text === 'Repeated hello');
    assert.equal(offlineRepeated.length, 1, 'offline spilled chat shows durable user row once');
    assert.equal(offlineRepeated[0].id, 'q-spill-0', 'uses stable queue_id');

    // Online with transcript containing an unrelated earlier identical-text message AND the matching record:
    // only the matching record merges via T14 matchTranscriptRecord; unrelated equal text and cross-run receipts stay distinct;
    // private _transcript_record and receipt_binding are stripped from wire responses.
    h.machineState.unreachable = false;
    const transcriptRows = [
      { type: 'user', uuid: 'rec-unrelated', sessionId: 'sess-live', origin: { kind: 'human' }, timestamp: new Date(1699999000000).toISOString(), message: { role: 'user', content: [{ type: 'text', text: 'Repeated hello' }] } },
      { type: 'user', uuid: 'rec-spill-0', sessionId: 'sess-live', origin: { kind: 'human' }, timestamp: new Date(1700000000000).toISOString(), message: { role: 'user', content: [{ type: 'text', text: 'Repeated hello' }] } },
    ];
    h.machineState.transcriptBySession.set(h.leadName, transcriptRows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const onlineChat = await h.hub.chat(h.threadId);
    const onlineRepeated = onlineChat.items.filter((item) => item.type === 'human' && item.text === 'Repeated hello');
    assert.equal(onlineRepeated.length, 2, 'only matching coordinate merges; earlier identical row stays distinct');
    assert.equal(onlineRepeated[1].id, 'q-spill-0', 'merged row preserves durable queue_id');
    assert.equal(onlineRepeated[1].submit_id, 'sub-spill-0');
    assert.equal(onlineChat.items.every((item) => !Object.hasOwn(item, '_transcript_record')), true, 'strips _transcript_record from wire chat items');
    assert.equal(onlineChat.thread.sent.every((s) => !Object.hasOwn(s, 'transcript_record') && !Object.hasOwn(s, 'receipt_binding')), true, 'strips private receipt coordinates from thread.sent');
    const crossRun = onlineChat.items.filter((item) => item.type === 'human' && item.text === 'Cross-run hello');
    assert.equal(crossRun.length, 1, 'cross-run receipt remains distinct without merging onto live transcript ordinal 0');
  } finally {
    await h.close();
  }
});

test('old completion & older limit cannot clear newer turn or overwrite newer limit; deferred switch retries on settle', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const newerObserved = new Date(Date.now() - 10_000).toISOString();
    const newerLimit = new Date(Date.now() + 600_000).toISOString();
    const olderObserved = new Date(Date.now() - 120_000).toISOString();
    const olderLimit = new Date(Date.now() + 60_000).toISOString();

    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const lead = t.sessions[0];
      lead.turn_ended = false;
      lead.limited_until = newerLimit;
      lead.limit_observed_at = newerObserved;
      lead.active_completion_hold = {
        submit_id: 'sub-newer',
        turn_id: 'turn-newer',
        session: h.leadName,
        ended_awaiting_completion: false,
      };
      lead.deferred_switch = {
        account: `default-${lead.provider}`,
        limited_until: newerLimit,
        reason: 'receipt_unsettled',
        at: newerObserved,
      };
      await h.hub.save(t);
    });

    // Deliver an older completion with an older limit observation -> must NOT clear newer turn or newer limit!
    await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'limit-hit',
      receipt_turn_id: 'turn-older',
      limited_until: olderLimit,
      observed_at: olderObserved,
      delivery_id: 'del-older-limit',
    });

    const afterOld = await h.hub.thread(h.threadId);
    const leadAfterOld = afterOld.sessions[0];
    assert.equal(leadAfterOld.limited_until, newerLimit, 'newer limit preserved');
    assert.equal(leadAfterOld.active_completion_hold.turn_id, 'turn-newer', 'newer turn hold preserved');
    assert.equal(leadAfterOld.turn_ended, false, 'newer active turn not cleared');

    // Now settle newer turn -> deferred_switch is re-evaluated after hub restart!
    await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'turn-ended',
      receipt_turn_id: 'turn-newer',
      delivery_id: 'del-newer-end',
    });
    await h.restartHub();
    await h.hub.retryQueues();

    const afterSwitchCheck = await h.hub.thread(h.threadId);
    assert.equal(afterSwitchCheck.sessions[0].deferred_switch, undefined, 'deferred switch re-evaluated and cleared/dispatched');
  } finally {
    await h.close();
  }
});

test('Pi/OpenRouter exclusion and T6 guard helpers (Archive, Handoff, browser keys, consultation)', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const t = await h.hub.thread(h.threadId);
    assert.equal(leadInput.isEnrollableLead(t, t.sessions[0]), true);
    assert.equal(leadInput.isEnrollableLead(t, { role: 'lead', cli: 'pi', provider: 'openrouter' }), false, 'Pi/OpenRouter excluded');

    // Unsettled completion hold blocks Archive, Handoff, and consultation.
    t.sessions[0].active_completion_hold = { submit_id: 's1', turn_id: 'turn-1' };
    assert.ok(leadInput.archiveBlockReason(t));
    assert.ok(leadInput.handoffBlockReason(t));
    assert.equal(leadInput.canDispatchConsultation(t, h.leadName).ok, false);
    delete t.sessions[0].active_completion_hold;

    // Buffered draft blocks browser Enter/Backspace.
    t.sessions[0].queue.push({ id: 'q1', submit_id: 's1', _lead_input: { id: 's1', state: 'buffered' } });
    assert.equal(leadInput.canSendBrowserKey(t, h.leadName, 'Enter').ok, false);
    assert.equal(leadInput.canSendBrowserKey(t, h.leadName, 'BSpace').ok, false);
    assert.equal(leadInput.canSendBrowserKey(t, h.leadName, 'Escape').ok, true);
    t.sessions[0].queue = [];

    // Archive input hold blocks browser keys and consultation.
    const holdId = await leadInput.beginArchiveInputHold(h.hub, t);
    assert.ok(holdId);
    assert.equal(leadInput.canSendBrowserKey(t, h.leadName, 'a').ok, false);
    assert.equal(leadInput.canDispatchConsultation(t, h.leadName).ok, false);
    await leadInput.clearArchiveInputHold(h.hub, t, holdId);
    assert.equal(leadInput.canSendBrowserKey(t, h.leadName, 'a').ok, true);
  } finally {
    await h.close();
  }
});

test('Send now deferral retains priority ahead of limit-expiry Continue and behind restart_context; deferred completion replays after receipt settles', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 5000 });
  try {
    let prioritizedAt;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const lead = t.sessions[0];
      lead.turn_ended = false;
      lead.limited_until = new Date(Date.now() - 1000).toISOString();
      await h.hub.enqueue(t, h.leadName, 'First normal', 'user', false, {
        save: false,
        deliver: false,
        onEnqueued: (m) => { m.at = '2026-12-06T00:00:01.000Z'; },
      });
      await h.hub.enqueue(t, h.leadName, 'Prioritized user', 'user', false, {
        save: true,
        deliver: false,
        onEnqueued: (m) => { m.at = '2026-12-06T00:00:02.000Z'; },
      });
      prioritizedAt = lead.queue[1].at;
    });
    const sent = await h.hub.sendNow(h.threadId, prioritizedAt);
    assert.equal(sent, false);

    // Expire limit -> inserts 'Continue.' at front, but AFTER prioritized user entry!
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const sessions = require('../app/sessions.js');
      await sessions.settleExpiredLimit(h.hub, t, t.sessions[0], { deliver: false });
    });

    const afterContinue = await h.hub.thread(h.threadId);
    assert.deepEqual(
      afterContinue.sessions[0].queue.map((e) => e.text),
      ['Prioritized user', 'Continue.', 'First normal'],
      'Send now priority stays ahead of automatic limit-expiry Continue',
    );
  } finally {
    await h.close();
  }
});


test('defect 1: unknown session 404 does not mark unsupported; identity disagreement never overwrites; finalized unsent permanent fence requeues', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    // 1) Unknown session 404 ('unknown managed session') must NOT mark unsupported
    const leadInput = require('../app/lead-input.js');
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const lead = t.sessions[0];
      const origCall = h.hub.call.bind(h.hub);
      h.hub.call = async (machine, pathName, method, body, timeout) => {
        if (pathName.startsWith('/v1/lead-input/') && method === 'GET') {
          const err = new Error('unknown managed session');
          err.status = 404;
          throw err;
        }
        return origCall(machine, pathName, method, body, timeout);
      };
      const res = await leadInput.ensureEnrollment(h.hub, t, lead);
      assert.equal(res.mode, 'pending', 'unknown session 404 stays pending, not legacy unsupported');
      assert.notEqual(lead._lead_input_enrollment?.state, 'unsupported');
      h.hub.call = origCall;
    });

    // 2) Identity disagreement never overwrites hub-known session_instance / pane_generation / account
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const lead = t.sessions[0];
      lead.session_instance = 'inst-hub';
      lead.pane_generation = 7;
      lead.account = 'acct-hub';
      const disagreed = leadInput.syncAdmissionMetadata(lead, {
        session_instance: 'inst-other',
        pane_generation: 99,
        account: 'acct-other',
      });
      assert.equal(disagreed, false);
      assert.equal(lead.session_instance, 'inst-hub');
      assert.equal(lead.pane_generation, 7);
      assert.equal(lead.account, 'acct-hub');
    });

    // 3) Finalized unsent with permanent:true (fence) clears reservation and requeues even under unrelated hold
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const lead = t.sessions[0];
      lead.permission_open = true; // unrelated hold
      lead.queue.push({
        id: 'card-1',
        source: 'card',
        text: '[card c1] picked: A',
        at: new Date().toISOString(),
        submit_id: 'sub-absent-fence',
        _lead_input: {
          id: 'sub-absent-fence',
          protocol: 'enrolled',
          session: lead.name,
          pane_generation: 1,
          session_instance: 'inst-1',
        },
      });
      const res = await leadInput.reconcileSessionReceipts(h.hub, t, lead);
      assert.equal(res.changed, true);
      assert.equal(lead.queue.length, 1);
      assert.equal(lead.queue[0].submit_id, undefined, 'finalized unsent fence clears reservation');
      assert.equal(lead.queue[0]._lead_input, undefined);
      lead.permission_open = false;
      lead.queue.length = 0;
    });
  } finally {
    await h.close();
  }
});

test('defect 1 & 2: Send now buffered draft retries as {retry:true, intent:ordinary}; multi-turn active_turns and Live Restart settlement', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const submitPayloads = [];
    h.machineState.onSubmitHook = async ({ body, receipts, send }) => {
      submitPayloads.push({ id: body.id, intent: body.intent, retry: body.retry, turn_id: body.turn_id });
      if (!body.retry && body.intent === 'send_now') {
        receipts.set(body.id, { disposition: 'buffered', reason: 'modal_interrupt' });
        send(200, { disposition: 'buffered', reason: 'modal_interrupt' });
        return true;
      }
      return false;
    };

    // Enroll first, then start an active turn on lead
    const leadInput = require('../app/lead-input.js');
    let sendNowAt;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const lead = t.sessions[0];
      await leadInput.ensureEnrollment(h.hub, t, lead);
      lead.turn_ended = false;
      lead.active_completion_hold = {
        submit_id: 'sub-pred',
        turn_id: 'turn-pred',
        session: lead.name,
        ended_awaiting_completion: false,
        at: new Date().toISOString(),
      };
      lead.active_turns = { 'turn-pred': lead.active_completion_hold };
      await h.hub.enqueue(t, h.leadName, 'Mid-turn draft', 'user', false, { save: true, deliver: false });
      sendNowAt = lead.queue[0].at;
    });
    const st = h.machineState.statusBySession.get(h.leadName);
    st.turn_id = 'turn-pred';

    await h.hub.sendNow(h.threadId, sendNowAt);
    assert.equal(submitPayloads[0].intent, 'send_now');
    assert.equal(submitPayloads[0].retry, undefined);

    // Predecessor completes -> buffered draft retries with { retry: true, intent: 'ordinary' }
    await h.hub.event({
      type: 'turn-ended',
      session: h.leadName,
      thread_id: h.threadId,
      receipt_turn_id: 'turn-pred',
      delivery_id: 'del-pred-end',
    });
    const afterThread = await waitFor(async () => {
      await h.hub.retryQueues();
      const saved = await h.hub.thread(h.threadId);
      return submitPayloads.length === 2 && !saved.sessions[0].queue.length && saved;
    }, { label: 'buffered draft released and settled after turn end' });

    assert.equal(submitPayloads.length, 2);
    assert.equal(submitPayloads[1].retry, true);
    assert.equal(submitPayloads[1].intent, 'ordinary');
    assert.equal(submitPayloads[1].id, submitPayloads[0].id);
    assert.equal(afterThread.sessions[0].queue.length, 0);
  } finally {
    await h.close();
  }
});

test('defect 3: no fixed-count eviction of >50 deferred completions or >600 transcript coordinates; table dedup keeps fields & strips trailers', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const leadInput = require('../app/lead-input.js');
    const chat = require('../app/chat.js');
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      for (let i = 0; i < 65; i++) {
        leadInput.deferCompletionEvent(t, { type: 'turn-ended', session: h.leadName, delivery_id: `del-${i}` }, new Date().toISOString());
      }
      assert.equal(t._deferred_completions.length, 65, 'must not evict deferred completions at 50');

      for (let i = 0; i < 620; i++) {
        leadInput.recordTranscriptCoordinate(t, `sub-${i}`, { id: `rec-${i}`, ordinal: i });
      }
      assert.equal(Object.keys(t._receipt_transcript_records).length, 620, 'must not evict transcript coordinates at 600');

      t.sent ||= [];
      t.sent.push({
        to: h.leadName,
        text: 'Hello world\n\n[wc:style]\nThis replaces any earlier writing style.\nBe brief.',
        source: 'user',
        at: '2026-12-06T01:00:00.000Z',
        queue_id: 'q-123',
        submit_id: 'sub-dedup',
        account: 'acct-1',
        style_version: 3,
        transcript_record: { id: 'rec-dedup', ordinal: 5 },
      });
      await h.hub.save(t);
    });

    const snap = await chat.chatWithSnapshot(h.hub, h.threadId);
    const row = snap.result.items.find((r) => r.submit_id === 'sub-dedup');
    assert.ok(row);
    assert.equal(row.id, 'q-123');
    assert.equal(row.text, 'Hello world', 'style trailer stripped reliably');
    assert.equal(snap.result.thread._deferred_completions, undefined, 'private fields stripped from public thread');
    assert.equal(snap.result.thread._receipt_transcript_records, undefined);
    assert.equal(snap.result.thread.sent[0].transcript_record, undefined, 'correlation payload stripped from public sent');
  } finally {
    await h.close();
  }
});

test('defect 4: older source failure does not overwrite newer account limit or clear newer holds after reset', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const usage = require('../app/usage.js');
    const now = Date.now();
    const newerObserved = new Date(now - 5_000).toISOString();
    const newerUntil = new Date(now + 1_800_000).toISOString();
    const olderObserved = new Date(now - 120_000).toISOString();
    const olderExpiredUntil = new Date(now - 10_000).toISOString();

    await usage.record(h.hub, {
      account: 'default-claude',
      machine: 'local',
      at: newerObserved,
      limited_until: newerUntil,
    }, { receivedAt: newerObserved });

    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0].limited_until = newerUntil;
      t.sessions[0].limit_observed_at = newerObserved;
      await h.hub.save(t);
    });

    // Older already-expired failure arrives for an earlier turn
    await h.hub.event({
      type: 'limit-hit',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'del-old-expired',
      observed_at: olderObserved,
      limited_until: olderExpiredUntil,
      reading: { account: 'default-claude', at: olderObserved, limited_until: olderExpiredUntil },
    });

    const readings = await usage.readings(h.hub);
    assert.equal(readings['default-claude'].limited_until, newerUntil, 'newer account limit preserved');
    assert.equal(readings['default-claude'].at, newerObserved, 'account clock not overwritten by relay clock');

    const after = await h.hub.thread(h.threadId);
    assert.equal(after.sessions[0].limited_until, newerUntil, 'newer session hold preserved');
    assert.equal(after.sessions[0].queue.length, 0, 'no Continue enqueued while newer hold active');
  } finally {
    await h.close();
  }
});

test('defect 5: guarded prompt/enrollment boundary: tagged open/clear, early clear, epoch supersede, legacy reject after commit', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const leadInput = require('../app/lead-input.js');

    // Enroll first
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await leadInput.ensureEnrollment(h.hub, t, t.sessions[0]);
    });
    const enrolledThread = await h.hub.thread(h.threadId);
    const eid = enrolledThread.sessions[0]._lead_input_enrollment.id;

    // 1) Untagged legacy prompt rejected after enrollment despite missing fields
    const legacyRes = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'del-legacy-prompt',
    });
    assert.equal(legacyRes.applied, false);
    assert.equal(legacyRes.ignored, true);

    // 2) Tagged open epoch 1
    const open1 = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'del-open-1',
      enrollment_id: eid,
      prompt_id: 'p-1',
      epoch: 1,
      pane_generation: 1,
      turn_id: 'turn-1',
      action: 'Allow once',
    });
    assert.equal(open1.applied, true);

    // 3) Ready / old completion never clears enrolled guarded prompt
    await h.hub.event({ type: 'ready', session: h.leadName, thread_id: h.threadId, delivery_id: 'del-ready-1' });
    let mid = await h.hub.thread(h.threadId);
    assert.equal(mid.sessions[0].permission_open, true);

    // 4) Greater epoch (epoch 2) supersedes old hold/Needs in same save
    const open2 = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'del-open-2',
      enrollment_id: eid,
      prompt_id: 'p-2',
      epoch: 2,
      pane_generation: 1,
      turn_id: 'turn-1',
      action: 'Allow always',
    });
    assert.equal(open2.applied, true);

    // 5) Older clear (epoch 1) rejected
    const staleClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'del-clear-1',
      enrollment_id: eid,
      prompt_id: 'p-1',
      epoch: 1,
      pane_generation: 1,
      turn_id: 'turn-1',
    });
    assert.equal(staleClear.applied, false);
    assert.equal(staleClear.stale, true);

    // 6) Early clear for epoch 3 arrives BEFORE its open -> staged, then open arrives and stays closed
    const earlyClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'del-clear-3',
      enrollment_id: eid,
      prompt_id: 'p-3',
      epoch: 3,
      pane_generation: 1,
      turn_id: 'turn-1',
    });
    assert.equal(earlyClear.applied, false);
    assert.equal(earlyClear.staged, true);

    const open3 = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'del-open-3',
      enrollment_id: eid,
      prompt_id: 'p-3',
      epoch: 3,
      pane_generation: 1,
      turn_id: 'turn-1',
      action: 'Allow once',
    });
    assert.equal(open3.applied, true);
    const finalThread = await h.hub.thread(h.threadId);
    assert.equal(finalThread.sessions[0].permission_open, false, 'early clear prevented reopening');
  } finally {
    await h.close();
  }
});

test('defect 2: replacement restart_context enrolls under /v1/lead-input, completes before next input, and manual restartLead preserves unresolved predecessor receipt', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    // 1. Seed an ended original lead with an unresolved enrolled receipt AND a waiting report behind it,
    // plus a live replacement lead with queued restart_context.
    const predId = 'sub-pred-manual-1';
    const predEntry = {
      id: 'q-pred-1',
      text: 'Original unresolved input',
      source: 'user',
      at: new Date(Date.now() - 5000).toISOString(),
      submit_id: predId,
      _lead_input: {
        id: predId,
        protocol: 'enrolled',
        machine: 'hub',
        session: h.leadName,
        pane_generation: 1,
        session_instance: `inst-${h.leadName}-1`,
        account: 'default-claude',
        kind: 'user',
        intent: 'ordinary',
        text: 'Original unresolved input',
        state: 'possible_dispatch',
      },
    };
    const waitingReport = {
      id: 'q-rep-after-ctx',
      text: 'Waiting report behind context',
      source: 'report',
      at: new Date(Date.now() - 4000).toISOString(),
    };
    const waitingUser = {
      id: 'q-user-after-ctx',
      text: 'User message for Send now check',
      source: 'user',
      at: new Date(Date.now() - 3000).toISOString(),
    };

    // Original lead has ended with unresolved predEntry and waitingReport.
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0].live = false;
      t.sessions[0].status = 'ended';
      t.sessions[0].ended_at = new Date().toISOString();
      t.sessions[0]._lead_input_enrollment = { id: 'enr-orig', session: h.leadName, state: 'committed', protocol: 1 };
      t.sessions[0].queue = [predEntry, waitingReport, waitingUser];
      t.queues[h.leadName] = t.sessions[0].queue;
      await h.hub.save(t);
    });

    // Stub machine start/session for manual restartLead.
    h.machineState.statusBySession.set(`${h.leadName}-2`, {
      protocol: 1,
      enrolled: false,
      pane_generation: 1,
      account: 'default-claude',
      session_instance: `inst-${h.leadName}-2`,
      turn_id: null,
      idle_boundary: 'idle-0',
    });
    const origCall = h.hub.client.call.bind(h.hub.client);
    h.hub.client.call = async (machine, route, method, body, timeout) => {
      if (route === '/v1/status' && method === 'GET') {
        return {
          ok: true,
          version: h.hub.codeVersion,
          live_restart: 1,
          claude: { installed: true, logged_in: true },
          accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }],
          sessions: [],
        };
      }
      if (route === '/v1/sessions' && method === 'POST') {
        return {
          name: body.name,
          role: 'lead',
          cli: 'claude',
          account: 'default-claude',
          status: 'ready',
          worktree: body.worktree,
          pane_generation: 1,
        };
      }
      return origCall(machine, route, method, body, timeout);
    };

    // Trigger manual continuation (hub.restartLead): unresolved predEntry MUST stay on original lead, never redispatch on successor!
    const restartedLead = await h.hub.restartLead(h.threadId);
    const afterManual = await h.hub.thread(h.threadId);
    const origAfter = afterManual.sessions.find((s) => s.name === h.leadName);
    const succAfter = afterManual.sessions.find((s) => s.name === restartedLead.name);
    assert.equal(origAfter.queue.length, 1, 'unresolved predecessor entry stayed on original ended lead');
    assert.equal(origAfter.queue[0].submit_id, predId);
    assert.equal(succAfter.queue[0].restart_context, true, 'restart_context is first on successor');
    assert.equal(succAfter.queue.some((q) => q.submit_id === predId), false, 'unresolved entry not moved to successor');

    // Make successor ready; while predecessor receipt is still pending, successor must NOT deliver context.
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const s2 = t.sessions.find((s) => s.name === restartedLead.name);
      s2.ready = true;
      s2.turn_ended = true;
      await h.hub.save(t);
    });
    h.machineState.receiptsBySession.set(h.leadName, new Map([[predId, { disposition: 'pending' }]]));
    await h.hub.retryQueues();
    assert.equal(h.machineState.terminalWrites.length, 0, 'successor waits while predecessor receipt is pending');

    // Now predecessor receipt settles as accepted + ended!
    h.machineState.receiptsBySession.set(h.leadName, new Map([[predId, {
      disposition: 'accepted',
      turn_id: 'turn-pred-1',
      turn_state: 'ended',
      completion: { type: 'turn-ended', session: h.leadName, receipt_turn_id: 'turn-pred-1', delivery_id: 'del-pred-1' },
    }]]));
    await h.hub.retryQueues();

    // Successor MUST enroll restart_context under /v1/lead-input (NOT legacy /v1/sessions/:name/submit)
    // and deliver context ahead of waitingReport / waitingUser!
    assert.equal(h.machineState.legacySubmits.length, 0, 'restart_context did not use legacy /v1/sessions/:name/submit');
    assert.equal(h.machineState.terminalWrites.length, 1, 'only restart_context was delivered');
    assert.equal(h.machineState.terminalWrites[0].route, 'enrolled');
    assert.equal(h.machineState.terminalWrites[0].name, restartedLead.name);
    assert.match(h.machineState.terminalWrites[0].text, /^\[wc:context restart\]/);
    const ctxJson = JSON.parse(h.machineState.terminalWrites[0].text.split('\n')[1]);
    assert.equal(ctxJson.recent_messages.some((m) => m.queue_id === 'q-pred-1'), true, 'refreshed restart_context includes settled predecessor message');
    assert.equal(ctxJson.unacknowledged_messages?.some((m) => m.id === 'q-pred-1') || false, false);

    // While enrolled restart_context turn is still active, even Send now must wait for context turn completion!
    await assert.rejects(
      () => h.hub.sendNow(h.threadId, waitingUser.at),
      { status: 409 },
      'Send now blocked until enrolled restart_context turn completes',
    );

    // Complete restart_context turn -> next report delivers!
    const ctxHold = (await h.hub.thread(h.threadId)).sessions.find((s) => s.name === restartedLead.name).active_completion_hold;
    await h.hub.event({
      type: 'turn-ended',
      thread_id: h.threadId,
      session: restartedLead.name,
      receipt_turn_id: ctxHold.turn_id,
      delivery_id: 'del-ctx-done',
    });
    const deadline = Date.now() + 2000;
    while (h.machineState.terminalWrites.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(h.machineState.terminalWrites.length, 2, 'report delivered only after restart_context completed');
    assert.equal(h.machineState.terminalWrites[1].text, 'Waiting report behind context');
  } finally {
    await h.close();
  }
});

test('a staged legacy clear cannot retire the same prompt identity on a newer pane', async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const identity = { session: h.leadName, thread_id: h.threadId };
    const olderClear = { ...identity, type: 'prompt-cleared', legacy_prompt_id: 'shared', pane_generation: 1, delivery_id: 'prior-pane-clear' };
    assert.equal((await h.hub.event(olderClear)).staged, true);
    await h.hub.event({ ...identity, type: 'ready', pane_generation: 2, delivery_id: 'new-pane-ready' });
    const opened = await h.hub.event({ ...identity, type: 'prompt', notification_type: 'permission_prompt', legacy_prompt_id: 'shared', pane_generation: 2, delivery_id: 'new-pane-open' });
    assert.equal(opened.applied, true);
    await h.restartHub();
    const replay = await h.hub.event(olderClear);
    assert.equal(replay.superseded, true);
    assert.equal(replay.applied, false);
    const delayedOpen = await h.hub.event({ ...identity, type: 'prompt', notification_type: 'permission_prompt', legacy_prompt_id: 'shared', pane_generation: 1, delivery_id: 'prior-pane-open' });
    assert.equal(delayedOpen.superseded, true);
    const saved = (await h.hub.thread(h.threadId)).sessions[0];
    assert.equal(saved.permission_open, true);
    assert.equal(saved._legacy_prompt_guard.pane_generation, 2);
    const current = await h.hub.event({ ...olderClear, pane_generation: 2, delivery_id: 'current-pane-clear' });
    assert.equal(current.applied, true);
  } finally {
    await h.close();
  }
});

test('T17 legacy_prompt_id seam: open/clear matching, ack reset, replay after newer open & restart, stale/untagged guards, and staged delivery_id retention', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const sessionsMod = require('../app/sessions.js');

    // 1. Open legacy prompt A -> applies & creates Needs card
    const openA = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-A',
      delivery_id: 'd-open-A',
    });
    assert.deepEqual(openA, { ok: true, applied: true });
    let t = await h.hub.thread(h.threadId);
    let s = t.sessions[0];
    assert.equal(s.permission_open, true);
    assert.equal(s.needs_open, true);
    const cardAId = s.needs_card;
    assert.ok(cardAId);

    // 2. Clear legacy prompt A with matching legacy_prompt_id -> applied: true, ack set
    const clearA = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-A',
      delivery_id: 'd-clear-A',
    });
    assert.deepEqual(clearA, { ok: true, applied: true });
    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s.permission_open, false);
    assert.equal(s.needs_open, false);
    assert.equal(s._legacy_prompt_clear_acked, true);
    assert.equal(t.cards.find((c) => c.id === cardAId).answered, true);

    // 3. Open newer legacy prompt B -> opens new Needs card and resets _legacy_prompt_clear_acked
    const openB = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-B',
      delivery_id: 'd-open-B',
    });
    assert.deepEqual(openB, { ok: true, applied: true });
    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    const cardBId = s.needs_card;
    assert.notEqual(cardBId, cardAId);
    assert.equal(s.permission_open, true);
    assert.equal(s.needs_open, true);
    assert.equal(s._legacy_prompt_clear_acked, undefined, 'new open resets legacy ack');

    // 4. Stale different clear for lp-A (new delivery_id) must NOT clear B or mark B acked
    const staleOther = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-A',
      delivery_id: 'd-clear-A-different',
    });
    assert.equal(staleOther.applied, false);
    assert.equal(staleOther.superseded, true);

    // 5. Untagged legacy clear (no legacy_prompt_id) cannot clear B's tagged hold
    const untaggedClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-clear-untagged',
    });
    assert.equal(untaggedClear.applied, false);
    assert.equal(untaggedClear.ignored, true);

    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s.permission_open, true);
    assert.equal(s.needs_open, true);
    assert.equal(t.cards.find((c) => c.id === cardBId).answered, false);
    assert.equal(s._legacy_prompt_clear_acked, undefined);

    // 6. Replay original clear A (d-clear-A) AND superseded clear (d-clear-A-different) after B opens & restart
    await h.restartHub();
    const replayA = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-A',
      delivery_id: 'd-clear-A',
    });
    assert.equal(replayA.applied, true);
    assert.equal(replayA.duplicate, true);
    const replayStaleOther = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-A',
      delivery_id: 'd-clear-A-different',
    });
    assert.equal(replayStaleOther.applied, false);
    assert.equal(replayStaleOther.superseded, true);
    assert.equal(replayStaleOther.duplicate, true);
    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s.permission_open, true, 'prompt B remains held on replay of original or superseded A clear');
    assert.equal(s.needs_open, true);
    assert.equal(t.cards.find((c) => c.id === cardBId).answered, false);
    assert.equal(s._legacy_prompt_clear_acked, undefined);

    // 6b. Unknown (non-retired) legacy_prompt_id clear while B is active returns staged:true, applied:false,
    // preserves B's hold & Needs card, and applies once its own open arrives later.
    const unknownWhileB = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-unknown-while-B',
      delivery_id: 'd-clear-unknown-while-B',
    });
    assert.equal(unknownWhileB.applied, false);
    assert.equal(unknownWhileB.staged, true);
    assert.equal(unknownWhileB.legacy_prompt_id, 'lp-unknown-while-B');
    assert.equal(unknownWhileB.delivery_id, 'd-clear-unknown-while-B');
    assert.equal(unknownWhileB.superseded, undefined);
    const lateOpenUnknown = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-unknown-while-B',
      delivery_id: 'd-open-unknown-while-B',
    });
    assert.equal(lateOpenUnknown.applied, true);
    const replayUnknownClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-unknown-while-B',
      delivery_id: 'd-clear-unknown-while-B',
    });
    assert.equal(replayUnknownClear.applied, true);
    assert.equal(replayUnknownClear.duplicate, true);
    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s._legacy_prompt_guard?.legacy_prompt_id, 'lp-B', 'B remains active hold');
    assert.equal(t.cards.find((c) => c.id === cardBId).answered, false);

    // 7. Public session projection strips all legacy guard/replay private fields
    const pub = sessionsMod.publicSession(s);
    for (const privKey of ['_legacy_prompt_guard', '_early_legacy_prompt_clears', '_retired_legacy_prompt_ids', '_applied_prompt_delivery_ids', '_superseded_prompt_delivery_ids', '_legacy_prompt_clear_acked']) {
      assert.equal(Object.hasOwn(pub, privKey), false, `publicSession leaked ${privKey}`);
    }

    // 8. Clear B -> closes B & sets ack; then late older open does not supersede newer timed hold
    const clearB = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-B',
      delivery_id: 'd-clear-B',
    });
    assert.deepEqual(clearB, { ok: true, applied: true });
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].permission_open, false);
    assert.equal(t.cards.find((c) => c.id === cardBId).answered, true);
    assert.equal(t.sessions[0]._legacy_prompt_clear_acked, true);

    const openTimedNew = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-timed-new',
      observed_at: '2026-01-02T00:00:10.000Z',
      delivery_id: 'd-open-timed-new',
    });
    assert.equal(openTimedNew.applied, true);
    const lateOlderBlocked = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-timed-old',
      observed_at: '2026-01-02T00:00:01.000Z',
      delivery_id: 'd-open-timed-old',
    });
    assert.equal(lateOlderBlocked.applied, false);
    assert.equal(lateOlderBlocked.superseded, true);
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0]._legacy_prompt_guard?.legacy_prompt_id, 'lp-timed-new');
    await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-timed-new',
      delivery_id: 'd-clear-timed-new',
    });

    // 8b. Identified legacy clear with no active hold and no retirement returns staged:true, applied:false, then replays to applied:true once open arrives
    const earlyLegacyClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-early',
      delivery_id: 'd-clear-early-legacy',
    });
    assert.equal(earlyLegacyClear.applied, false);
    assert.equal(earlyLegacyClear.staged, true);
    const openEarlyLegacy = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-early',
      delivery_id: 'd-open-early-legacy',
    });
    assert.equal(openEarlyLegacy.applied, true);
    const replayEarlyLegacyClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-early',
      delivery_id: 'd-clear-early-legacy',
    });
    assert.equal(replayEarlyLegacyClear.applied, true);
    assert.equal(replayEarlyLegacyClear.duplicate, true);

    // 9. Staged early clear does not poison delivered_ids: original delivery_id replays to applied:true once applied
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await leadInput.ensureEnrollment(h.hub, cur, cur.sessions[0]);
    });
    const eid = (await h.hub.thread(h.threadId)).sessions[0]._lead_input_enrollment.id;
    const early = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-staged-early',
      enrollment_id: eid,
      prompt_id: 'p-early',
      epoch: 1,
      pane_generation: 1,
    });
    assert.equal(early.applied, false);
    assert.equal(early.staged, true);
    const earlyReplayBeforeOpen = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-staged-early',
      enrollment_id: eid,
      prompt_id: 'p-early',
      epoch: 1,
      pane_generation: 1,
    });
    assert.equal(earlyReplayBeforeOpen.applied, false);

    const openEarly = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-open-early',
      enrollment_id: eid,
      prompt_id: 'p-early',
      epoch: 1,
      pane_generation: 1,
    });
    assert.equal(openEarly.applied, true);
    const replayAfterApply = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-staged-early',
      enrollment_id: eid,
      prompt_id: 'p-early',
      epoch: 1,
      pane_generation: 1,
    });
    assert.equal(replayAfterApply.applied, true);
    assert.equal(replayAfterApply.duplicate, true);
  } finally {
    await h.close();
  }
});

test('pinned legacy fallback keeps submit_id on 404/unknown lookup without converting to safe retry', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, provider: 'gpt', cli: 'codex', queueRetryInterval: 5000 });
  try {
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      const entry = {
        id: 'q-pinned-legacy',
        text: 'Pinned legacy msg',
        source: 'user',
        at: new Date().toISOString(),
        submit_id: 'sub-pinned-404',
        _lead_input: {
          id: 'sub-pinned-404',
          protocol: 'legacy',
          machine: 'hub',
          session: h.leadName,
          kind: 'user',
          intent: 'ordinary',
          entry_id: 'q-pinned-legacy',
        },
      };
      cur.sessions[0].live = false;
      cur.sessions[0].status = 'stopped';
      cur.sessions[0].queue = [entry];
      cur.queues[h.leadName] = cur.sessions[0].queue;
      cur.sessions.push({
        name: 'wc-t1-lead-2',
        role: 'lead',
        cli: 'codex',
        provider: 'gpt',
        account: 'default-gpt',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        queue: [{ id: 'ctx-2', text: '[wc:context restart] {}', source: 'context', restart_context: true, at: new Date().toISOString() }],
      });
      cur.queues['wc-t1-lead-2'] = cur.sessions[1].queue;
      await h.hub.save(cur);
    });

    await h.hub.retryQueues();
    const after = await h.hub.thread(h.threadId);
    assert.equal(after.sessions[0].queue.length, 1);
    assert.equal(after.sessions[0].queue[0].submit_id, 'sub-pinned-404', 'unknown lookup must not clear pinned legacy submit_id');
    assert.equal(h.machineState.legacySubmits.length, 0, 'replacement held while pinned legacy submit remains unknown');
    await assert.rejects(() => h.hub.takeBack(h.threadId, { id: 'q-pinned-legacy' }), { status: 409 });
  } finally {
    await h.close();
  }
});

test('mixed-version admission guard: malformed/unversioned 200 and 404/501 with pending or enrolled retry never fall back to legacy', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    const sessionsMod = require('../app/sessions.js');
    const origCall = h.hub.client.call.bind(h.hub.client);
    let getReply = () => ({});
    h.hub.client.call = async (machine, route, method, body, timeout) => {
      if (route.startsWith('/v1/lead-input/') && method === 'GET') {
        return getReply();
      }
      if (route.startsWith('/v1/lead-input/') && method === 'POST') {
        const err = new Error('lead input unsupported');
        err.status = 501;
        throw err;
      }
      return origCall(machine, route, method, body, timeout);
    };

    // 1. Fresh lead receiving null, {}, or unversioned 200 stays pending (never legacy unsupported)
    for (const reply of [null, {}, { ok: true }, { protocol: 2 }]) {
      getReply = () => reply;
      const t = await h.hub.thread(h.threadId);
      const res = await leadInput.ensureEnrollment(h.hub, t, t.sessions[0]);
      assert.equal(res.mode, 'pending');
      assert.equal(t.sessions[0]._lead_input_enrollment, undefined);
    }

    // 2. Pre-existing pending reservation retains its id on 404/501 and returns pending (never legacy)
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0]._lead_input_enrollment = {
        id: 'pending-id-keep',
        session: h.leadName,
        protocol: 1,
        state: 'pending',
        created_at: new Date().toISOString(),
      };
      await h.hub.save(t);
    });
    for (const [status, msg] of [[404, 'not found'], [501, 'lead input unsupported']]) {
      getReply = () => {
        const err = new Error(msg);
        err.status = status;
        throw err;
      };
      const t = await h.hub.thread(h.threadId);
      const res = await leadInput.ensureEnrollment(h.hub, t, t.sessions[0]);
      assert.equal(res.mode, 'pending');
      assert.equal(t.sessions[0]._lead_input_enrollment.state, 'pending');
      assert.equal(t.sessions[0]._lead_input_enrollment.id, 'pending-id-keep');
    }

    // 3. Enrolled-pinned entry never falls back to legacy submit even if enrollment is pending or 501
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0].queue = [{
        id: 'q-enrolled-pinned',
        text: 'Pinned enrolled retry',
        source: 'user',
        at: new Date().toISOString(),
        submit_id: 'sub-enrolled-1',
        _lead_input: { id: 'sub-enrolled-1', protocol: 'enrolled', state: 'reserved', text: 'Pinned enrolled retry' },
      }];
      t.queues[h.leadName] = t.sessions[0].queue;
      await h.hub.save(t);
      const delivered = await sessionsMod.deliver(h.hub, t, t.sessions[0]);
      assert.equal(delivered, false);
    });
    assert.equal(h.machineState.legacySubmits.length, 0);

    // 4. Committed enrollment never falls back to legacy even on 501 /submit error
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      t.sessions[0]._lead_input_enrollment = {
        id: 'committed-id-1',
        session: h.leadName,
        protocol: 1,
        state: 'committed',
      };
      const delivered = await sessionsMod.deliver(h.hub, t, t.sessions[0]);
      assert.equal(delivered, false);
    });
    assert.equal(h.machineState.legacySubmits.length, 0);
  } finally {
    await h.close();
  }
});

test('R5-A: stop requires exact independent evidence before releasing a legacy turn', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 60000 });
  const { MachineService } = require('../../machine/service.js');
  const sessions = require('../app/sessions.js');
  const threads = require('../app/threads.js');
  try {
    const m = new MachineService({ stateDir: path.join(h.root, 'real-stop-machine'), pasteSettleMs: 0 });
    const name = h.leadName;
    m.sessions[name] = { name, role: 'lead', status: 'ready', provider: 'claude', account: 'default-claude', cli: 'claude', thread_id: h.threadId };
    let running = true;
    let paneDraft = '';
    const bufs = new Map();
    m.liveTmux = () => new Set(running ? [name] : []);
    m.tmux = (args, opts) => {
      if (args[0] === 'load-buffer') { bufs.set(args[2], opts?.input || ''); return { ok: true, status: 0, stdout: '', stderr: '' }; }
      if (args[0] === 'paste-buffer') { const b = args[args.indexOf('-b') + 1]; paneDraft = bufs.get(b) || 'pasted'; return { ok: true, status: 0, stdout: '', stderr: '' }; }
      if (args[0] === 'send-keys' && args.at(-1) === 'Enter') { paneDraft = ''; return { ok: true, status: 0, stdout: '', stderr: '' }; }
      if (args[0] === 'capture-pane') return { ok: true, status: 0, stdout: `────────────────────\n❯ ${paneDraft}\n────────────────────\n  auto mode on\n`, stderr: '' };
      return { ok: args[0] !== 'kill-session' || !running, status: running && args[0] === 'kill-session' ? 1 : 0, stdout: '', stderr: '' };
    };
    const originalCall = h.hub.client.call.bind(h.hub.client);
    let listing = () => m.sessionList();
    h.hub.client.call = async (machine, route, method, body, timeout) => {
      if (route === `/v1/sessions/${name}/submit` && method === 'POST') return m.submit(name, body.text, { submitId: body.submit_id });
      if (route === `/v1/sessions/${name}` && method === 'DELETE') return (await m.stop(name)) || { ok: true };
      if (route === '/v1/sessions' && method === 'GET') return listing();
      return originalCall(machine, route, method, body, timeout);
    };
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      await h.hub.enqueue(thread, name, 'Original accepted turn', 'user');
    });
    const stop = () => h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      return sessions.stopManagedSession(h.hub, thread, thread.sessions[0]);
    });
    for (const getListing of [() => m.sessionList(), () => [], () => [{ name }], () => { throw new Error('unreachable'); }]) {
      listing = getListing;
      await assert.rejects(stop(), { status: 409 });
      const lead = (await h.hub.thread(h.threadId)).sessions[0];
      assert.equal(lead.live, true);
      assert.ok(lead.legacy_completion_hold);
      await assert.rejects(h.hub.withThread(h.threadId, () => threads.archive(h.hub, h.threadId)), { status: 409 });
      assert.equal(h.machineState.archiveCalls, 0);
    }
    running = false;
    listing = () => m.sessionList();
    await stop();
    const lead = (await h.hub.thread(h.threadId)).sessions[0];
    assert.equal(lead.live, false);
    assert.equal(lead.legacy_completion_hold, undefined);
    await h.hub.withThread(h.threadId, () => threads.archive(h.hub, h.threadId));
    assert.equal(h.machineState.archiveCalls, 1);
  } finally { await h.close(); }
});

test('R3-D: accepted legacy turn holds Archive through restart until its completion', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 5000 });
  const routes = require('../app/routes.js');
  async function archive() {
    let status = 200;
    const response = { setHeader() {}, writeHead(code) { status = code; }, end() {} };
    const request = { method: 'POST', headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { yield Buffer.from('{}'); } };
    try { await routes.handle(h.hub, request, response, new URL(`http://localhost/wheelchair/api/threads/${h.threadId}/archive`), false); }
    catch (error) { status = error.status || 500; }
    return status;
  }
  try {
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'Legacy input', 'user');
    });
    assert.equal(h.machineState.legacySubmits.length, 1);
    assert.equal((await h.hub.thread(h.threadId)).sessions[0].queue.length, 0);
    assert.equal(await archive(), 409);
    assert.equal(h.machineState.archiveCalls, 0);
    await h.restartHub();
    assert.equal(await archive(), 409);
    assert.equal(h.machineState.archiveCalls, 0);
    await h.hub.event({ thread_id: h.threadId, session: h.leadName, type: 'turn-ended', submission: { id: 'predecessor', state: 'done' }, delivery_id: 'r3d-stale' });
    assert.equal(await archive(), 409);
    assert.equal(h.machineState.archiveCalls, 0);
    const original = (await h.hub.thread(h.threadId)).sessions[0];
    for (const payload of [
      { receipt_turn_id: 'foreign-turn' },
      { receipt_turn_id: 'older-turn', submission: { id: 'predecessor', state: 'done' } },
    ]) {
      await h.hub.event({ thread_id: h.threadId, session: h.leadName, type: 'turn-ended', ...payload });
      const lead = (await h.hub.thread(h.threadId)).sessions[0];
      assert.deepEqual(lead.legacy_completion_hold, original.legacy_completion_hold);
      assert.equal(lead.active_submit_id, original.active_submit_id);
      assert.equal(lead.turn_ended, original.turn_ended);
      assert.equal(lead.pane_generation, original.pane_generation);
      assert.equal(await archive(), 409);
      assert.equal(h.machineState.archiveCalls, 0);
    }
    await h.hub.event({ thread_id: h.threadId, session: h.leadName, type: 'turn-ended', delivery_id: 'r3d-end' });
    assert.equal((await h.hub.thread(h.threadId)).sessions[0].legacy_completion_hold, undefined);
    assert.equal(await archive(), 200);
    assert.equal(h.machineState.archiveCalls, 1);
  } finally { await h.close(); }
});

test('R3-D: legacy completion advances the ordinary queue', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 5000 });
  try {
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'First', 'user');
      await h.hub.enqueue(t, h.leadName, 'Second', 'user');
    });
    assert.equal(h.machineState.legacySubmits.length, 1);
    await h.hub.event({ thread_id: h.threadId, session: h.leadName, type: 'turn-ended', delivery_id: 'r3d-queue-end' });
    await waitFor(async () => h.machineState.legacySubmits.length === 2
      && (await h.hub.thread(h.threadId)).sessions[0].queue.length === 0, { label: 'next legacy input settled' });
    assert.equal((await h.hub.thread(h.threadId)).sessions[0].queue.length, 0);
  } finally { await h.close(); }
});

test('R3-D: stale legacy terminal evidence preserves active submit until applicable terminal hook', { timeout: 20000 }, async () => {
  for (const completionType of ['turn-ended', 'turn-failed', 'limit-hit']) {
    const h = await createIsolatedHarness({ supportsEnrolledInput: false, provider: 'gpt', cli: 'codex', queueRetryInterval: 5000 });
    try {
      h.machineState.legacyReply = (body) => ({ ok: true, submission: { id: body.submit_id, state: 'running' }, turn_start_seq: 10 });
      await h.hub.withThread(h.threadId, async () => {
        const t = await h.hub.thread(h.threadId);
        t.sessions[0].model = 'gpt-5.4';
        await h.hub.enqueue(t, h.leadName, 'Legacy input', 'user');
      });
      const original = (await h.hub.thread(h.threadId)).sessions[0];
      const submitId = original.active_submit_id;
      assert.ok(submitId);
      for (const payload of [
        { submission: { id: submitId, state: 'done' }, turn_end_seq: 10 },
        { submission: { id: 'predecessor', state: 'done' }, turn_end_seq: 11 },
        { submission: { id: submitId, state: 'done' }, turn_end_seq: 11, pane_generation: 0 },
      ]) {
        await h.hub.event({ thread_id: h.threadId, session: h.leadName, type: 'turn-ended', ...payload });
        const lead = (await h.hub.thread(h.threadId)).sessions[0];
        assert.equal(lead.active_submit_id, submitId);
        assert.ok(lead.legacy_completion_hold);
        assert.equal(lead.turn_ended, false);
      }
      await h.hub.event({ thread_id: h.threadId, session: h.leadName, type: completionType, turn_end_seq: 11 });
      const lead = (await h.hub.thread(h.threadId)).sessions[0];
      assert.equal(lead.active_submit_id, undefined);
      assert.equal(lead.legacy_completion_hold, undefined);
      assert.equal(lead.turn_ended, true);
    } finally { await h.close(); }
  }
});

test('R1-B: pending enrollment newer tracked legacy hold rejects older unidentified open & clear across Hub restart', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    // 1. Pre-upgrade untracked behavior when there is no identified hold:
    // untagged open creates an unguarded Needs card and untagged clear closes it & sets ack.
    const untrackedOpen = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-r1b-untracked-open',
    });
    assert.deepEqual(untrackedOpen, { ok: true, applied: true });
    let t = await h.hub.thread(h.threadId);
    let s = t.sessions[0];
    const untrackedCardId = s.needs_card;
    assert.ok(untrackedCardId);
    assert.equal(s._legacy_prompt_guard, undefined);
    assert.equal(s.permission_open, true);
    assert.equal(s.needs_open, true);

    const untrackedClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-r1b-untracked-clear',
    });
    assert.deepEqual(untrackedClear, { ok: true, applied: true });
    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s.permission_open, false);
    assert.equal(s.needs_open, false);
    assert.equal(s._legacy_prompt_clear_acked, true);
    assert.equal(t.cards.find((c) => c.id === untrackedCardId).answered, true);

    // 2. While enrollment is pending, a newer tracked legacy prompt opens an identified hold and Needs card.
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      cur.sessions[0]._lead_input_enrollment = {
        id: 'pending-enroll-r1b',
        session: h.leadName,
        protocol: 1,
        state: 'pending',
        created_at: new Date().toISOString(),
      };
      await h.hub.save(cur);
    });

    const newerOpen = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-new-r1b',
      observed_at: '2026-01-03T00:00:10.000Z',
      delivery_id: 'd-r1b-new-open',
    });
    assert.deepEqual(newerOpen, { ok: true, applied: true });
    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    const newerCardId = s.needs_card;
    assert.ok(newerCardId);
    assert.notEqual(newerCardId, untrackedCardId);
    assert.equal(s.permission_open, true);
    assert.equal(s.needs_open, true);
    assert.equal(s._legacy_prompt_guard?.legacy_prompt_id, 'lp-new-r1b');
    assert.equal(s._legacy_prompt_guard?.card_id, newerCardId);
    assert.equal(s._legacy_prompt_clear_acked, undefined);

    // 3. Incoming older unidentified untagged legacy open must never retire or replace the newer hold/card.
    const oldUnidentifiedOpen = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-r1b-old-untagged-open',
    });
    assert.equal(oldUnidentifiedOpen.applied, false);
    assert.equal(oldUnidentifiedOpen.superseded, true);

    // 4. Old unidentified clear cannot close the hold or advance acknowledgment.
    const oldUnidentifiedClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-r1b-old-untagged-clear',
    });
    assert.equal(oldUnidentifiedClear.applied, false);
    assert.equal(oldUnidentifiedClear.ignored, true);

    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s._lead_input_enrollment?.state, 'pending');
    assert.equal(s._legacy_prompt_guard?.legacy_prompt_id, 'lp-new-r1b');
    assert.equal(s._legacy_prompt_guard?.card_id, newerCardId);
    assert.equal(s.needs_card, newerCardId);
    assert.equal(s.permission_open, true);
    assert.equal(s.needs_open, true);
    assert.equal(s._legacy_prompt_clear_acked, undefined);
    assert.equal((s._retired_legacy_prompt_ids || []).some((r) => r.legacy_prompt_id === 'lp-new-r1b'), false);
    assert.equal(t.cards.find((c) => c.id === newerCardId).answered, false);

    // 5. Persist through Hub restart and replay the old unidentified open & clear.
    await h.restartHub();
    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s._lead_input_enrollment?.state, 'pending');
    assert.equal(s._legacy_prompt_guard?.legacy_prompt_id, 'lp-new-r1b');
    assert.equal(s._legacy_prompt_guard?.card_id, newerCardId);
    assert.equal(s.needs_card, newerCardId);
    assert.equal(s.permission_open, true);
    assert.equal(s.needs_open, true);
    assert.equal(s._legacy_prompt_clear_acked, undefined);
    assert.equal(t.cards.find((c) => c.id === newerCardId).answered, false);

    const replayOldOpen = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-r1b-old-untagged-open',
    });
    assert.equal(replayOldOpen.applied, false);
    assert.equal(replayOldOpen.superseded, true);
    assert.equal(replayOldOpen.duplicate, true);

    const replayOldClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-r1b-old-untagged-clear',
    });
    assert.equal(replayOldClear.applied, false);
    assert.equal(replayOldClear.ignored, true);

    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s._legacy_prompt_guard?.legacy_prompt_id, 'lp-new-r1b');
    assert.equal(s.needs_card, newerCardId);
    assert.equal(s._legacy_prompt_clear_acked, undefined);
    assert.equal(t.cards.find((c) => c.id === newerCardId).answered, false);

    // 6. Matching clear for lp-new-r1b works after restart.
    const matchingClear = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-new-r1b',
      delivery_id: 'd-r1b-new-clear',
    });
    assert.deepEqual(matchingClear, { ok: true, applied: true });
    t = await h.hub.thread(h.threadId);
    s = t.sessions[0];
    assert.equal(s._legacy_prompt_guard, undefined);
    assert.equal(s.permission_open, false);
    assert.equal(s.needs_open, false);
    assert.equal(s._legacy_prompt_clear_acked, true);
    assert.equal((s._retired_legacy_prompt_ids || []).some((r) => r.legacy_prompt_id === 'lp-new-r1b'), true);
    assert.equal(t.cards.find((c) => c.id === newerCardId).answered, true);
  } finally {
    await h.close();
  }
});

test('R3-C: pinned legacy fallback preserves rendered style across settings change, lost ack, and Hub restart', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 5000 });
  try {
    h.machineState.dropNextSubmitReply = true;

    let origEntryId;
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await h.hub.enqueue(cur, h.leadName, 'Pinned legacy style prompt', 'user', false, { deliver: true });
    });

    assert.equal(h.machineState.legacySubmits.length, 1, 'exactly one legacy POST dispatched');
    const origPost = h.machineState.legacySubmits[0];
    assert.ok(origPost.body.text.includes('Pinned legacy style prompt'));
    assert.ok(origPost.body.text.includes('[wc:style]'));
    assert.ok(origPost.body.text.includes('Initial style'));

    const afterLostAck = await h.hub.thread(h.threadId);
    assert.equal(afterLostAck.sessions[0].queue.length, 1);
    const pinnedEntry = afterLostAck.sessions[0].queue[0];
    origEntryId = pinnedEntry.id;
    assert.equal(pinnedEntry.submit_id, origPost.body.submit_id);
    assert.equal(pinnedEntry._lead_input?.protocol, 'legacy');
    assert.equal(pinnedEntry._lead_input?.text, origPost.body.text);
    assert.equal(pinnedEntry._lead_input?.style_version, 1);
    assert.equal(afterLostAck.sessions[0].style_version, undefined, 'style_version not advanced before acceptance');

    const { publicSession } = require('../app/sessions.js');
    const pubSession = publicSession(afterLostAck.sessions[0]);
    assert.equal(pubSession.queue[0]._lead_input, undefined, 'private _lead_input omitted from public projection');
    assert.equal(pubSession.queue[0].text, 'Pinned legacy style prompt', 'public queue text stays unrendered');

    // Change settings style between original POST and positive lookup across Hub restart.
    await h.hub.state.updateSettings((s) => ({
      ...s,
      style_version: 2,
      style: { length: 'thorough', lists: 'when-helpful', terms: 'build-up', never_say: [], text: 'Updated style v2' },
    }));

    h.machineState.legacySubmitStates.set(origPost.body.submit_id, { id: origPost.body.submit_id, state: 'done' });
    await h.restartHub();
    await h.hub.retryQueues();

    const afterRestart = await h.hub.thread(h.threadId);
    assert.equal(h.machineState.legacySubmits.length, 1, 'no duplicate legacy POST after Hub restart');
    assert.equal(afterRestart.sessions[0].queue.length, 0, 'queue entry settled after positive lookup');
    assert.equal(afterRestart.sent.length, 1, 'exactly one sent row recorded');
    assert.equal(afterRestart.sent[0].text, origPost.body.text, 'sent text matches original rendered payload');
    assert.equal(afterRestart.sent[0].queue_id, origEntryId, 'original queue ID preserved');
    assert.equal(afterRestart.sent[0].submit_id, origPost.body.submit_id, 'original submit ID preserved');
    assert.equal(afterRestart.sessions[0].style_version, 1, 'delivered style_version matches original POST');
  } finally {
    await h.close();
  }
});

test('R3-C: pinned legacy retry reuses saved payload, backfills _managed_retry, and never infers unrecorded legacy style', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 5000 });
  try {
    const sessionsMod = require('../app/sessions.js');

    // 1. Pinned legacy entry with saved text + style_version reuses exact payload on retry after settings change.
    await h.hub.state.updateSettings((s) => ({
      ...s,
      style_version: 2,
      style: { length: 'thorough', lists: 'when-helpful', terms: 'build-up', never_say: [], text: 'Updated style v2' },
    }));
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      const entry = {
        id: 'q-legacy-retry-exact',
        text: 'Raw prompt',
        source: 'user',
        submit_id: 'sub-legacy-retry-exact',
        _lead_input: {
          id: 'sub-legacy-retry-exact',
          protocol: 'legacy',
          machine: 'hub',
          session: h.leadName,
          kind: 'user',
          intent: 'ordinary',
          state: 'no_effect',
          text: 'Raw prompt\n\n[wc:style]\nThis replaces any earlier writing style.\nInitial style',
          style_version: 1,
          entry_id: 'q-legacy-retry-exact',
          reserved_at: new Date().toISOString(),
        },
        at: new Date().toISOString(),
      };
      cur.sessions[0].queue = [entry];
      cur.queues[h.leadName] = cur.sessions[0].queue;
      await h.hub.save(cur);
      await sessionsMod.deliver(h.hub, cur, cur.sessions[0]);
    });
    assert.equal(h.machineState.legacySubmits.length, 1);
    assert.equal(
      h.machineState.legacySubmits[0].body.text,
      'Raw prompt\n\n[wc:style]\nThis replaces any earlier writing style.\nInitial style',
    );
    let t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].style_version, 1, 'retry preserves pinned style_version 1');

    await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'turn-ended',
      delivery_id: 'del-r3c-turn-1',
    });

    // 2. Pre-fix legacy pin without text but with _managed_retry backfills from _managed_retry evidence.
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      delete cur.sessions[0].style_version;
      const entry = {
        id: 'q-legacy-backfill',
        text: 'Backfill prompt',
        source: 'user',
        submit_id: 'sub-legacy-backfill',
        _lead_input: {
          id: 'sub-legacy-backfill',
          protocol: 'legacy',
          machine: 'hub',
          session: h.leadName,
          kind: 'user',
          intent: 'ordinary',
          state: 'no_effect',
          entry_id: 'q-legacy-backfill',
          reserved_at: new Date().toISOString(),
        },
        _managed_retry: {
          session: h.leadName,
          text: 'Backfill prompt\n\n[wc:style]\nThis replaces any earlier writing style.\nInitial style',
          style_version: 1,
        },
        at: new Date().toISOString(),
      };
      cur.sessions[0].queue = [entry];
      cur.queues[h.leadName] = cur.sessions[0].queue;
      await h.hub.save(cur);
      await sessionsMod.deliver(h.hub, cur, cur.sessions[0]);
    });
    assert.equal(h.machineState.legacySubmits.length, 2);
    assert.equal(
      h.machineState.legacySubmits[1].body.text,
      'Backfill prompt\n\n[wc:style]\nThis replaces any earlier writing style.\nInitial style',
    );
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].style_version, 1, 'backfilled style_version 1 applied');

    await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'turn-ended',
      delivery_id: 'del-r3c-turn-2',
    });

    // 3. Pre-fix legacy pin without text and without _managed_retry keeps waiting on lookup without posting or inferring style.
    let unrecordedDelivered;
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      delete cur.sessions[0].style_version;
      const entry = {
        id: 'q-legacy-no-infer',
        text: 'Unrecorded legacy prompt',
        source: 'user',
        submit_id: 'sub-legacy-no-infer',
        _lead_input: {
          id: 'sub-legacy-no-infer',
          protocol: 'legacy',
          machine: 'hub',
          session: h.leadName,
          kind: 'user',
          intent: 'ordinary',
          entry_id: 'q-legacy-no-infer',
          reserved_at: new Date().toISOString(),
        },
        at: new Date().toISOString(),
      };
      cur.sessions[0].queue = [entry];
      cur.queues[h.leadName] = cur.sessions[0].queue;
      await h.hub.save(cur);
      unrecordedDelivered = await sessionsMod.deliver(h.hub, cur, cur.sessions[0]);
    });
    assert.equal(unrecordedDelivered, false, 'unrecorded legacy pin waits on lookup without dispatching');
    assert.equal(h.machineState.legacySubmits.length, 2, 'no additional POST sent for unrecorded legacy pin');
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].queue.length, 1, 'queue entry preserved');
    assert.equal(t.sessions[0].queue[0].submit_id, 'sub-legacy-no-infer', 'submit_id preserved');
    assert.equal(t.sessions[0].queue[0]._lead_input?.protocol, 'legacy', 'legacy reservation preserved');
    assert.equal(t.sessions[0].queue[0]._lead_input?.text, undefined, 'no payload text inferred');
    assert.equal(t.sessions[0].queue[0]._lead_input?.style_version, undefined, 'no reservation style_version inferred');
    assert.equal(t.sessions[0].style_version, undefined, 'no retroactive style_version inferred');
  } finally {
    await h.close();
  }
});

test('R2-B: switch recovery reconciles pinned legacy submit (unknown holds, running preserves active, done settles once before switch/continuation) and holds enrolled pending input', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, provider: 'gpt', cli: 'codex', queueRetryInterval: 5000 });
  try {
    const settingsMod = require('../app/settings.js');
    const leadRecovery = require('../app/lead-recovery.js');
    await settingsMod.update(h.hub, (s) => {
      s.accounts.push({ id: 'second-gpt', provider: 'gpt', name: 'Second GPT', plan: 'unknown', weight: 1, paused: false });
    });

    const events = [];
    const submitStates = new Map();
    const switchCalls = [];
    const origCall = h.hub.client.call.bind(h.hub.client);
    h.hub.client.call = async (machine, route, method, body, timeout) => {
      if (route === '/v1/preflight' && method === 'POST') {
        return { ok: true };
      }
      if (route === '/v1/status' && method === 'GET') {
        return {
          ok: true,
          live_restart: 1,
          codex: { installed: true },
          accounts: [
            { id: 'default-gpt', cli: 'codex', logged_in: true },
            { id: 'second-gpt', cli: 'codex', logged_in: true },
          ],
          sessions: [],
        };
      }
      const subMatch = route.match(/^\/v1\/sessions\/([^/]+)\/submit\/([^/]+)$/);
      if (subMatch && method === 'GET') {
        const subId = decodeURIComponent(subMatch[2]);
        events.push({ type: 'lookup', submit_id: subId });
        const st = submitStates.get(subId);
        if (!st) {
          const err = new Error('not found');
          err.status = 404;
          throw err;
        }
        return { submission: st };
      }
      if (route.endsWith('/switch') && method === 'POST') {
        const cur = await h.hub.thread(h.threadId);
        events.push({
          type: 'switch',
          switch_id: body.switch_id,
          sent_count: (cur.sent || []).length,
          sent_ids: (cur.sent || []).map((s) => s.submit_id),
        });
        switchCalls.push(body);
        return { ok: true, state: 'done', switch_id: body.switch_id, pane_generation: 2, model: 'gpt-5.4', effort: null };
      }
      if (route.endsWith('/submit') && method === 'POST') {
        if (String(body.text || '').includes('[wc:context switch]')) {
          events.push({ type: 'continuation', submit_id: body.submit_id });
        }
      }
      return origCall(machine, route, method, body, timeout);
    };

    // 1. Seed a pinned legacy entry whose submit reply was lost.
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      cur.sessions[0].account = 'default-gpt';
      cur.sessions[0].model = 'gpt-5.4';
      cur.sessions[0].pane_generation = 1;
      cur.sessions[0].turn_ended = true;
      await h.hub.save(cur);
      h.machineState.dropNextSubmitReply = true;
      await h.hub.enqueue(cur, h.leadName, 'Pinned legacy original prompt', 'user', false, { deliver: true });
    });

    let t = await h.hub.thread(h.threadId);
    const origEntry = t.sessions[0].queue[0];
    const origSubmitId = origEntry.submit_id;
    assert.ok(origSubmitId, 'pinned legacy entry has submit_id');
    assert.equal(origEntry._lead_input?.protocol, 'legacy');

    // Trigger downgrade hold.
    await h.hub.event({
      thread_id: h.threadId,
      session: h.leadName,
      type: 'turn-ended',
      pane_generation: 1,
      model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1 },
    });

    // 2. Unknown lookup: must hold dispatch, preserve submit_id, and not fall back.
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await leadRecovery.tick(h.hub, cur, cur.sessions[0], {});
    });
    t = await h.hub.thread(h.threadId);
    assert.equal(events.filter((e) => e.type === 'lookup' && e.submit_id === origSubmitId).length >= 1, true, 'original lookup counted on unknown');
    assert.equal(switchCalls.length, 0, 'unknown lookup holds switch dispatch');
    assert.equal(events.some((e) => e.type === 'continuation'), false, 'unknown lookup holds continuation');
    assert.equal(t.sessions[0].queue[0]?.submit_id, origSubmitId, 'no fallback clearing submit_id on unknown');
    assert.equal((t.sent || []).length, 0, 'no sent row on unknown');

    // 3. Running lookup: settles sent row once with exact old recipient and holds switch until turn ends.
    submitStates.set(origSubmitId, { id: origSubmitId, state: 'running' });
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await leadRecovery.tick(h.hub, cur, cur.sessions[0], {});
    });
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sent.filter((s) => s.submit_id === origSubmitId && s.to === h.leadName).length, 1, 'running settles original sent row once with exact old recipient');
    assert.equal(t.sessions[0].active_submit_id, origSubmitId, 'running preserves original active ownership');
    assert.equal(switchCalls.length, 0, 'running holds switch until turn ends');

    // 4. Enrolled pending input: holds switch admission without calling /submit.
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      delete cur.sessions[0].active_submit_id;
      cur.sessions[0].turn_ended = true;
      cur.sessions[0].queue.push({
        id: 'q-enrolled-pending',
        text: 'Enrolled pending msg',
        source: 'user',
        submit_id: 'sub-enrolled-pending',
        _lead_input: { id: 'sub-enrolled-pending', protocol: 'enrolled', state: 'possible_dispatch' },
        at: new Date().toISOString(),
      });
      cur.queues[h.leadName] = cur.sessions[0].queue;
      await h.hub.save(cur);
    });
    const lookupsBeforeEnrolled = events.filter((e) => e.type === 'lookup').length;
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await leadRecovery.tick(h.hub, cur, cur.sessions[0], {});
    });
    assert.equal(events.filter((e) => e.type === 'lookup').length, lookupsBeforeEnrolled, 'enrolled pending input does not query legacy /submit');
    assert.equal(switchCalls.length, 0, 'enrolled pending input holds switch admission');

    // 5. Done lookup on a pinned legacy entry: settles durable history once before switch and continuation.
    const doneSubmitId = 'sub-pinned-done-2';
    submitStates.set(doneSubmitId, { id: doneSubmitId, state: 'done' });
    events.length = 0;
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      cur.sessions[0].queue = [{
        id: 'q-pinned-done-2',
        text: 'Pinned legacy done prompt',
        source: 'user',
        submit_id: doneSubmitId,
        _lead_input: {
          id: doneSubmitId,
          protocol: 'legacy',
          machine: 'hub',
          session: h.leadName,
          kind: 'user',
          intent: 'ordinary',
          entry_id: 'q-pinned-done-2',
        },
        at: new Date().toISOString(),
      }];
      cur.queues[h.leadName] = cur.sessions[0].queue;
      await h.hub.save(cur);
    });

    const sessionsMod = require('../app/sessions.js');
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await leadRecovery.tick(h.hub, cur, cur.sessions[0], { enqueue: sessionsMod.enqueue, deliver: sessionsMod.deliver });
    });
    t = await h.hub.thread(h.threadId);
    assert.equal(events.filter((e) => e.type === 'lookup' && e.submit_id === doneSubmitId).length, 1, 'original lookup counted once for done');
    assert.equal(t.sent.filter((s) => s.submit_id === doneSubmitId && s.to === h.leadName).length, 1, 'original sent row settled once with exact old recipient');
    assert.equal(switchCalls.length, 1, 'switch dispatched after done settlement');
    const switchEvt = events.find((e) => e.type === 'switch');
    assert.equal(switchEvt.sent_ids.includes(doneSubmitId), true, 'original sent row committed before switch');
    const lookupIdx = events.findIndex((e) => e.type === 'lookup' && e.submit_id === doneSubmitId);
    const switchIdx = events.findIndex((e) => e.type === 'switch');
    const contIdx = events.findIndex((e) => e.type === 'continuation');
    assert.equal(lookupIdx >= 0 && switchIdx > lookupIdx && contIdx > switchIdx, true, 'order is lookup -> switch -> continuation');
  } finally {
    await h.close();
  }
});

test('confirmed stopped legacy hold retires without clearing unresolved delivery evidence', () => {
  const queued = { submit_id: 'queued', _lead_input: { protocol: 'legacy', state: 'dispatching' } };
  const enrolled = { submit_id: 'enrolled', _lead_input: { protocol: 'enrolled', state: 'dispatching' } };
  const unsent = { id: 'unsent', submit_id: 'refused', send_now_priority: true, send_now_at: 'then', _send_now_boundary: { turn: 'old' }, _managed_retry: { session: 'original' }, _lead_input: { protocol: 'legacy', state: 'no_effect' } };
  const lead = { role: 'lead', name: 'original', live: true, status: 'running', legacy_completion_hold: { submit_id: 'accepted' }, queue: [queued, unsent, enrolled], active_turns: { turn: {} }, active_completion_hold: { submit_id: 'enrolled' } };
  const thread = { sessions: [lead] };
  assert.equal(leadInput.retireStoppedLegacyHold(lead), false, 'unreachable or ambiguous stop retains hold');
  lead.live = false;
  assert.equal(leadInput.retireStoppedLegacyHold(lead), false, 'unconfirmed state retains hold');
  assert.equal(unsent.submit_id, 'refused');
  Object.assign(lead, { status: 'ended', ended_at: new Date().toISOString() });
  assert.equal(leadInput.retireStoppedLegacyHold(lead), true);
  assert.equal(lead.legacy_completion_hold, undefined);
  assert.deepEqual(lead.queue, [queued, { id: 'unsent', send_now_priority: true, send_now_at: 'then', _send_now_boundary: { turn: 'old' } }, enrolled]);
  assert.ok(lead.active_turns.turn);
  assert.ok(lead.active_completion_hold);
  assert.equal(leadInput.hasUnresolvedDelivery(thread), true);
});

test('confirmed stop releases proven unsent legacy input after replacement context', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 60000 });
  try {
    const sessions = require('../app/sessions.js');
    const originalCall = h.hub.client.call.bind(h.hub.client);
    let stopped = false;
    h.hub.client.call = async (machine, route, method, body, timeout) => {
      if (route === `/v1/sessions/${h.leadName}/submit` && method === 'POST') {
        const err = new Error('thread is archiving');
        err.status = 409;
        throw err;
      }
      if (route === `/v1/sessions/${h.leadName}` && method === 'DELETE') {
        stopped = true;
        return { ok: true };
      }
      if (route === '/v1/sessions' && method === 'GET' && stopped) {
        return [{ name: h.leadName, running: false, status: 'stopped' }];
      }
      return originalCall(machine, route, method, body, timeout);
    };
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      await h.hub.enqueue(thread, h.leadName, 'Original unsent input', 'user');
    });
    let thread = await h.hub.thread(h.threadId);
    const original = thread.sessions[0].queue[0];
    assert.equal(original._lead_input.state, 'no_effect');
    assert.equal(thread.sent.length, 0);
    await h.hub.withThread(h.threadId, async () => {
      const current = await h.hub.thread(h.threadId);
      await sessions.stopManagedSession(h.hub, current, current.sessions[0]);
      current.sessions.push({ name: 'wc-replacement', role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude', live: true, ready: true, status: 'ready', turn_ended: true, queue: [{ id: 'ctx', text: '[wc:context restart] {}', source: 'context', restart_context: true, at: new Date().toISOString() }] });
      current.queues['wc-replacement'] = current.sessions[1].queue;
      await h.hub.save(current);
    });
    await h.hub.retryQueues();
    thread = await h.hub.thread(h.threadId);
    assert.equal(thread.sessions[0].queue.length, 0);
    assert.equal(thread.sent.length, 1);
    assert.equal(thread.sent[0].to, 'wc-replacement');
    assert.equal(thread.sent[0].queue_id, 'ctx');
    assert.equal(thread.sessions[1].queue[0].id, original.id);
    assert.equal(thread.sessions[1].queue[0].submit_id, undefined);
    await h.hub.event({ thread_id: h.threadId, session: 'wc-replacement', type: 'turn-ended', delivery_id: 'replacement-context-ended' });
    thread = await waitFor(async () => {
      await h.hub.retryQueues();
      const saved = await h.hub.thread(h.threadId);
      return saved.sent.length >= 2 && saved;
    }, { label: 'replacement delivery after confirmed legacy stop' });
    assert.equal(thread.sent.length, 2);
    assert.equal(thread.sent[1].to, 'wc-replacement');
    assert.equal(thread.sent[1].queue_id, original.id);
    assert.match(thread.sent[1].text, /Original unsent input/);
    assert.equal(thread.sent.some((row) => row.to === h.leadName), false);
  } finally {
    await h.close();
  }
});

test('Hub restart releases a known unsent legacy pin only after confirming the stopped original', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 60000 });
  try {
    const entry = { id: 'known-unsent', source: 'user', text: 'Known unsent after restart', submit_id: 'legacy-refusal', _lead_input: { protocol: 'legacy', state: 'no_effect' } };
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      const preceding = thread.sessions[0];
      Object.assign(preceding, { queue: [entry], live: false, status: 'stopped', ended_at: new Date().toISOString() });
      thread.queues[h.leadName] = preceding.queue;
      thread.sessions.push({ name: 'wc-next', role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude', live: true, ready: true, status: 'ready', turn_ended: true, queue: [] });
      await h.hub.save(thread);
    });
    h.machineState.statusBySession.set(h.leadName, { running: true, pane_generation: 1 });
    await h.restartHub();
    await h.hub.retryQueues();
    let saved = await h.hub.thread(h.threadId);
    assert.equal(saved.sessions[0].queue[0].submit_id, entry.submit_id);
    assert.equal(h.machineState.terminalWrites.length, 0);
    h.machineState.statusBySession.set(h.leadName, { running: false, pane_generation: 1 });
    await h.hub.retryQueues();
    saved = await h.hub.thread(h.threadId);
    assert.deepEqual(saved.sessions[0].queue, []);
    assert.equal(h.machineState.terminalWrites.length, 1);
    assert.equal(saved.sent.length, 1);
    assert.equal(saved.sent[0].queue_id, entry.id);
    assert.equal(saved.sent[0].to, 'wc-next');
    assert.notEqual(saved.sent[0].submit_id, entry.submit_id);
  } finally {
    await h.close();
  }
});

test('startup preserves an inherited permission queue when an older Hub marked its pane stopped', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 60000 });
  try {
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      const preceding = thread.sessions[0];
      Object.assign(preceding, {
        live: false, status: 'stopped', ended_at: new Date().toISOString(),
        permission_open: true, needs_open: true, needs_card: 'old-permission',
        queue: [{ id: 'original-input', source: 'user', text: 'Queued before the stop' }],
      });
      thread.cards.push({
        id: preceding.needs_card, kind: 'needs', reason: 'permission_prompt',
        system: true, session: h.leadName, answered: false,
      });
      thread.queues[h.leadName] = preceding.queue;
      thread.sessions.push({
        name: 'wc-next', role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude',
        live: true, ready: true, status: 'ready', turn_ended: true,
        queue: [{ id: 'later-input', source: 'user', text: 'Queued after the stop' }],
      });
      thread.queues['wc-next'] = thread.sessions[1].queue;
      await h.hub.save(thread);
    });
    h.machineState.statusBySession.set(h.leadName, { running: true, pane_generation: 1 });
    await h.restartHub();
    await h.hub.retryQueues();
    let saved = await h.hub.thread(h.threadId);
    assert.deepEqual(saved.sessions.map((s) => s.queue.map((entry) => entry.id)), [['original-input'], ['later-input']]);
    assert.equal(saved.cards.find((c) => c.id === 'old-permission').answered, false);
    assert.equal(h.machineState.terminalWrites.length, 0);

    h.machineState.statusBySession.set(h.leadName, { running: false, pane_generation: 1 });
    await h.hub.retryQueues();
    saved = await h.hub.thread(h.threadId);
    assert.equal(saved.cards.find((c) => c.id === 'old-permission').answered, true);
    assert.deepEqual(saved.sessions.map((s) => s.queue.map((entry) => entry.id)), [[], ['later-input']]);
    assert.deepEqual(saved.sent.map((row) => [row.queue_id, row.to]), [['original-input', 'wc-next']]);
    assert.equal(h.machineState.terminalWrites.length, 1);
  } finally {
    await h.close();
  }
});

test('R4-A: lost legacy reply + Hub restart + machine upgrade + GET 404 holds with zero duplicate POSTs, then settles once on positive lookup', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 5000 });
  try {
    h.machineState.dropNextSubmitReply = true;
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'Legacy acceptance lost during restart', 'user');
    });

    assert.equal(h.machineState.legacySubmits.length, 1);
    assert.equal(h.machineState.terminalWrites.length, 1);
    const first = h.machineState.legacySubmits[0];
    const afterLost = await h.hub.thread(h.threadId);
    const pinned = afterLost.sessions[0].queue[0];
    assert.equal(pinned._lead_input?.protocol, 'legacy');
    assert.equal(pinned._lead_input?.state, 'possible_dispatch');
    assert.equal(h.machineState.legacySubmitStates.has(first.body.submit_id), false, 'older machine has no durable acceptance record after restart');

    // Upgrade machine and restart Hub; GET /v1/sessions/:name/submit/:id returns 404.
    h.machineState.supportsEnrolledInput = true;
    await h.restartHub();
    await h.hub.retryQueues();

    let afterRetry = await h.hub.thread(h.threadId);
    assert.equal(h.machineState.legacySubmits.length, 1, 'no duplicate legacy POST after Hub restart + upgrade + 404');
    assert.equal(h.machineState.terminalWrites.length, 1, 'no second terminal write after 404');
    assert.equal(afterRetry.sessions[0].queue.length, 1, 'pinned legacy entry remains queued on unknown');
    assert.equal(afterRetry.sessions[0].queue[0].submit_id, first.body.submit_id);
    assert.equal((afterRetry.sent || []).length, 0, 'no sent row on unknown');

    // Positive fallback evidence settles exact saved text/style_version/recipient/ID into one durable sent row.
    await h.hub.state.updateSettings((s) => ({
      ...s,
      style_version: 2,
      style: { length: 'thorough', lists: 'when-helpful', terms: 'build-up', never_say: [], text: 'Updated style v2' },
    }));
    h.machineState.legacySubmitStates.set(first.body.submit_id, { id: first.body.submit_id, state: 'done' });
    await h.hub.retryQueues();

    afterRetry = await h.hub.thread(h.threadId);
    assert.equal(h.machineState.legacySubmits.length, 1, 'still zero duplicate POSTs after positive lookup');
    assert.equal(afterRetry.sessions[0].queue.length, 0, 'queue settled on positive lookup');
    assert.equal(afterRetry.sent.length, 1, 'exactly one durable sent row');
    assert.equal(afterRetry.sent[0].to, h.leadName);
    assert.equal(afterRetry.sent[0].submit_id, first.body.submit_id);
    assert.equal(afterRetry.sent[0].queue_id, pinned.id);
    assert.equal(afterRetry.sent[0].text, first.body.text);
    assert.equal(afterRetry.sessions[0].style_version, 1);
  } finally {
    await h.close();
  }
});

test('R4-A: legacy pre-effect no_effect permits retry while bare 5xx, transport error, and ambiguous 409 hold in possible_dispatch', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 5000 });
  try {
    const sessionsMod = require('../app/sessions.js');

    // 1. Definite pre-effect 409 ('thread is archiving') sets state='no_effect' and allows retry with same submit_id & saved text/style.
    const origCall = h.hub.client.call.bind(h.hub.client);
    let mode = 'thread_is_archiving';
    h.hub.client.call = async (machine, route, method, body, timeout) => {
      if (method === 'POST' && route.endsWith('/submit')) {
        if (mode === 'thread_is_archiving') {
          const err = new Error('thread is archiving');
          err.status = 409;
          throw err;
        }
        if (mode === 'bare_503') {
          const err = new Error('temporarily unavailable');
          err.status = 503;
          throw err;
        }
        if (mode === 'tmux_submit_failed') {
          const err = new Error('tmux submit failed');
          err.status = 409;
          throw err;
        }
        if (mode === 'tmux_buffer_failed') {
          const err = new Error('tmux buffer failed');
          err.status = 409;
          throw err;
        }
      }
      return origCall(machine, route, method, body, timeout);
    };

    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      await h.hub.enqueue(t, h.leadName, 'Pre-effect retryable prompt', 'user');
    });
    let t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].queue.length, 1);
    const firstSubmitId = t.sessions[0].queue[0].submit_id;
    assert.ok(firstSubmitId);
    assert.equal(t.sessions[0].queue[0]._lead_input?.state, 'no_effect');

    mode = 'pass';
    await h.hub.retryQueues();
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].queue.length, 0, 'provable no_effect retried and delivered');
    assert.equal(t.sent.length, 1);
    assert.equal(t.sent[0].submit_id, firstSubmitId, 'retry reused original submit_id');

    await h.hub.event({ thread_id: h.threadId, session: h.leadName, type: 'turn-ended', delivery_id: 'del-r4a-1' });

    // 2. Bare 503 holds in possible_dispatch and refuses retry.
    mode = 'bare_503';
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await h.hub.enqueue(cur, h.leadName, 'Ambiguous 503 prompt', 'user');
    });
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].queue[0]._lead_input?.state, 'possible_dispatch');
    mode = 'pass';
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      assert.equal(await sessionsMod.deliver(h.hub, cur, cur.sessions[0]), false, 'bare 503 holds in possible_dispatch');
    });
    assert.equal(h.machineState.legacySubmits.length, 1, 'no second POST after bare 503');

    // Clear for next case
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      cur.sessions[0].queue = [];
      cur.queues[h.leadName] = [];
      await h.hub.save(cur);
    });

    // 3. Ambiguous 409 ('tmux submit failed', which can occur after paste-buffer) holds in possible_dispatch.
    mode = 'tmux_submit_failed';
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await h.hub.enqueue(cur, h.leadName, 'Ambiguous tmux submit failed prompt', 'user');
    });
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].queue[0]._lead_input?.state, 'possible_dispatch');
    mode = 'pass';
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      assert.equal(await sessionsMod.deliver(h.hub, cur, cur.sessions[0]), false, 'tmux submit failed holds in possible_dispatch');
    });
    assert.equal(h.machineState.legacySubmits.length, 1, 'still no second POST after ambiguous 409');

    // Clear for next case
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      cur.sessions[0].queue = [];
      cur.queues[h.leadName] = [];
      await h.hub.save(cur);
    });

    // 4. Ambiguous 409 ('tmux buffer failed', which an older Antigravity machine can return on a second internal load-buffer after paste+Enter) holds in possible_dispatch.
    mode = 'tmux_buffer_failed';
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      await h.hub.enqueue(cur, h.leadName, 'Ambiguous tmux buffer failed prompt', 'user');
    });
    t = await h.hub.thread(h.threadId);
    assert.equal(t.sessions[0].queue[0]._lead_input?.state, 'possible_dispatch');
    mode = 'pass';
    await h.hub.withThread(h.threadId, async () => {
      const cur = await h.hub.thread(h.threadId);
      assert.equal(await sessionsMod.deliver(h.hub, cur, cur.sessions[0]), false, 'tmux buffer failed holds in possible_dispatch');
    });
    assert.equal(h.machineState.legacySubmits.length, 1, 'still no second POST after late tmux buffer failed 409');
  } finally {
    await h.close();
  }
});

test('R4-A: physical gate with real MachineService restart across upgrade preserves single paste-buffer and Enter', { timeout: 20000 }, async () => {
  const { MachineService } = require('../../machine/service.js');
  const root = makeTempSync('r4a-physical-');
  const machineStateDir = path.join(root, 'machine-state');
  const hubStateDir = path.join(root, 'hub-state');
  const repoDir = path.join(root, 'repo');
  fs.mkdirSync(machineStateDir, { recursive: true });
  fs.mkdirSync(hubStateDir, { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });
  initRepo(repoDir);

  const threadId = 'r4a-physical-thread';
  const leadName = 'wc-r4a-physical-lead';
  const tmuxActions = [];
  let dropNextSubmitReply = false;
  let supportsLeadInput = false;

  const startMachine = async (sessions) => {
    const service = new MachineService({ stateDir: machineStateDir, pasteSettleMs: 0 });
    service.sessions = sessions;
    let paneDraft = '';
    const bufs = new Map();
    service.tmux = (args, opts) => {
      tmuxActions.push(args);
      if (args[0] === 'load-buffer') { bufs.set(args[2], opts?.input || ''); return { ok: true, stdout: '', stderr: '', out: '', err: '' }; }
      if (args[0] === 'paste-buffer') { const b = args[args.indexOf('-b') + 1]; paneDraft = bufs.get(b) || 'pasted'; return { ok: true, stdout: '', stderr: '', out: '', err: '' }; }
      if (args[0] === 'send-keys' && args.at(-1) === 'Enter') { paneDraft = ''; return { ok: true, stdout: '', stderr: '', out: '', err: '' }; }
      if (args[0] === 'capture-pane') {
        const out = `────────────────────\n❯ ${paneDraft}\n────────────────────\n  auto mode on\n`;
        return { ok: true, stdout: out, stderr: '', out, err: '' };
      }
      return { ok: true, stdout: '', stderr: '', out: '', err: '' };
    };
    service.liveTmux = () => new Set([leadName]);
    const port = await freePort();
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : {};
      if (!supportsLeadInput && url.pathname.startsWith('/v1/lead-input/')) {
        res.writeHead(404, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: 'not found' }));
      }
      if (req.method === 'POST' && url.pathname === `/v1/sessions/${encodeURIComponent(leadName)}/submit`) {
        try {
          const result = await service.submit(leadName, String(body.text || ''), {
            submitId: body.submit_id,
            midTurn: body.mid_turn === true,
            restartContext: body.restart_context === true,
          });
          if (dropNextSubmitReply) {
            dropNextSubmitReply = false;
            return res.socket.destroy();
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          return res.end(JSON.stringify(result));
        } catch (err) {
          res.writeHead(err.status || 500, { 'content-type': 'application/json' });
          return res.end(JSON.stringify({ error: err.message }));
        }
      }
      if (req.method === 'GET' && url.pathname.startsWith(`/v1/sessions/${encodeURIComponent(leadName)}/submit/`)) {
        const subId = decodeURIComponent(url.pathname.split('/').pop());
        const st = service.acceptedSubmits?.get(leadName)?.get(subId);
        if (!st) {
          res.writeHead(404, { 'content-type': 'application/json' });
          return res.end(JSON.stringify({ error: 'not found' }));
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ submission: { id: subId, state: 'done' } }));
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });
    await new Promise((r) => server.listen(port, '127.0.0.1', r));
    return { service, server, port };
  };

  let machine = await startMachine({
    [leadName]: {
      name: leadName,
      role: 'lead',
      status: 'ready',
      provider: 'claude',
      account: 'default-claude',
      cli: 'claude',
      thread_id: threadId,
    },
  });
  let hub = new Hub({ stateDir: hubStateDir, queueRetryInterval: 5000 });
  try {
    await fsp.writeFile(
      path.join(hubStateDir, 'machines.json'),
      JSON.stringify({
        hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: 'test-secret' },
      }, null, 2),
    );
    await fsp.writeFile(
      path.join(hubStateDir, 'settings.json'),
      JSON.stringify({
        default_cli: 'claude',
        style_version: 1,
        style: { length: 'short', lists: 'when-helpful', terms: 'build-up', never_say: [], text: 'Initial style' },
        accounts: {
          claude: [{ id: 'default-claude', label: 'Default' }],
        },
        projects: [{ machine: 'hub', path: repoDir, approved: true }],
      }, null, 2),
    );
    await hub.save({
      id: threadId,
      machine: 'hub',
      repo: repoDir,
      branch: 'main',
      sessions: [{
        name: leadName,
        role: 'lead',
        cli: 'claude',
        provider: 'claude',
        account: 'default-claude',
        live: true,
        ready: true,
        turn_ended: true,
        queue: [],
      }],
      queues: { [leadName]: [] },
      sent: [],
      cards: [],
    });

    dropNextSubmitReply = true;
    await hub.withThread(threadId, async () => {
      const t = await hub.thread(threadId);
      await hub.enqueue(t, leadName, 'Physical gate legacy prompt', 'user');
    });

    assert.equal(tmuxActions.filter((a) => a[0] === 'paste-buffer').length, 1);
    assert.equal(tmuxActions.filter((a) => a[0] === 'send-keys' && a.at(-1) === 'Enter').length, 1);

    // Simulate machine upgrade/restart (process-local acceptedSubmits gone) + Hub restart.
    await new Promise((r) => machine.server.close(r));
    hub.close();
    const savedSessions = JSON.parse(fs.readFileSync(path.join(machineStateDir, 'sessions.json'), 'utf8'));
    supportsLeadInput = true;
    machine = await startMachine(savedSessions);
    await fsp.writeFile(
      path.join(hubStateDir, 'machines.json'),
      JSON.stringify({
        hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: 'test-secret' },
      }, null, 2),
    );
    hub = new Hub({ stateDir: hubStateDir, queueRetryInterval: 5000 });

    await hub.retryQueues();
    const after = await hub.thread(threadId);
    assert.equal(tmuxActions.filter((a) => a[0] === 'paste-buffer').length, 1, 'no second paste-buffer after restart/upgrade + 404');
    assert.equal(tmuxActions.filter((a) => a[0] === 'send-keys' && a.at(-1) === 'Enter').length, 1, 'no second Enter after restart/upgrade + 404');
    assert.equal(after.sessions[0].queue.length, 1);
    assert.equal((after.sent || []).length, 0);
  } finally {
    hub.close();
    await new Promise((r) => machine.server.close(r));
  }
});

test('R6-B: real Hub and MachineService restarts clear completion hold on confirmed enrolled stop with no_completion_due and allow one Archive', { timeout: 20000 }, async () => {
  const { MachineService } = require('../../machine/service.js');
  const sessionsMod = require('../app/sessions.js');
  const threadsMod = require('../app/threads.js');
  const root = makeTempSync('r6b-enrolled-stop-');
  const machineStateDir = path.join(root, 'machine-state');
  const hubStateDir = path.join(root, 'hub-state');
  const cacheRoot = path.join(root, 'cache');
  const repoDir = path.join(root, 'repo');
  const secretFile = path.join(root, 'machine-secret');
  const transcriptPath = path.join(root, 'bound-claude.jsonl');
  fs.mkdirSync(machineStateDir, { recursive: true });
  fs.mkdirSync(hubStateDir, { recursive: true });
  fs.mkdirSync(cacheRoot, { recursive: true });
  fs.mkdirSync(repoDir, { recursive: true });
  initRepo(repoDir);
  fs.writeFileSync(secretFile, 'test-secret\n', { mode: 0o600 });
  fs.writeFileSync(transcriptPath, '');

  const threadId = 'r6b-enrolled-stop-thread';
  const leadName = 'wc-r6b-enrolled-lead';
  const tmuxActions = [];
  let running = true;
  let paneText = 'auto mode on\n❯ \n';
  let lastPasted = '';
  let archiveCalls = 0;

  const startRealMachine = async (seedSessions = null) => {
    const port = await freePort();
    fs.writeFileSync(
      path.join(machineStateDir, 'machine.json'),
      JSON.stringify({ secret_file: secretFile, host: '127.0.0.1', port }),
    );
    const service = new MachineService({
      stateDir: machineStateDir,
      host: '127.0.0.1',
      port,
      pasteSettleMs: 0,
      submitVerifyTimeoutMs: 20,
      submitVerifyPollMs: 5,
    });
    // This fixture creates no screens. Keep boot and archive independent
    // of the host's user systemd bus while exercising the real service.
    service.screens.ctl = async () => ({ ok: true, stdout: '', stderr: '' });
    service.screens.immediate = () => {};
    // No installed CLI or account is part of the simulated lead.
    service.pollStatus = async () => ({
      version: service.version, lead_input_protocol: 1, archive_confirmed_protocol: 1,
      claude: { installed: true, logged_in: true }, sessions: service.sessionList(),
      accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }],
    });
    if (seedSessions) {
      service.sessions = seedSessions;
      await service.persistSessions();
    }
    service.liveTmux = () => new Set(running ? [leadName] : []);
    service.pane = () => (running ? paneText : '');
    service.tmux = (args, opts) => {
      tmuxActions.push({ args, input: opts?.input });
      if (args[0] === 'load-buffer' && opts?.input !== undefined) {
        lastPasted = opts.input;
      } else if (args[0] === 'paste-buffer') {
        paneText = 'auto mode on\n❯ [Pasted text #1]\n';
      } else if (args[0] === 'send-keys' && args.includes('Enter')) {
        paneText = 'Working…\n';
        fs.appendFileSync(
          transcriptPath,
          `${JSON.stringify({ type: 'user', origin: { kind: 'human' }, uuid: 'r6b-turn-1', message: { content: lastPasted } })}\n`,
        );
      } else if (args[0] === 'kill-session') {
        running = false;
      }
      return { ok: true, status: 0, stdout: '', stderr: '' };
    };
    const origArchive = service.archive.bind(service);
    service.archive = async (...args) => {
      archiveCalls++;
      return origArchive(...args);
    };
    await service.listen();
    return { service, port };
  };

  let machine = await startRealMachine({
    [leadName]: {
      name: leadName,
      role: 'lead',
      cli: 'claude',
      provider: 'claude',
      status: 'ready',
      thread_id: threadId,
      account: 'default-claude',
      session_instance: 'inst-r6b-1',
      pane_generation: 1,
      worktree: repoDir,
      source_transcript: transcriptPath,
      cli_session_id: 'claude-r6b-1',
      turn_active: false,
    },
  });

  const writeMachines = (port) => {
    fs.writeFileSync(
      path.join(hubStateDir, 'machines.json'),
      JSON.stringify({
        hub: { name: 'hub', address: '127.0.0.1', port, secret: 'test-secret' },
      }, null, 2),
    );
  };
  writeMachines(machine.port);
  fs.writeFileSync(
    path.join(hubStateDir, 'settings.json'),
    JSON.stringify({
      default_cli: 'claude',
      style_version: 1,
      style: { length: 'short', lists: 'when-helpful', terms: 'build-up', never_say: [], text: 'Initial style' },
      accounts: { claude: [{ id: 'default-claude', label: 'Default' }] },
      projects: [{ machine: 'hub', path: repoDir, approved: true }],
    }, null, 2),
  );

  let hub = new Hub({ stateDir: hubStateDir, cacheRoot, queueRetryInterval: 60_000 });
  await hub.init();
  try {
    await hub.save({
      id: threadId,
      title: 'R6-B enrolled stop thread',
      machine: 'hub',
      project: repoDir,
      worktree: repoDir,
      repo: repoDir,
      branch: 'main',
      cli: 'claude',
      provider: 'claude',
      sessions: [{
        name: leadName,
        role: 'lead',
        cli: 'claude',
        provider: 'claude',
        account: 'default-claude',
        session_instance: 'inst-r6b-1',
        pane_generation: 1,
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        queue: [],
      }],
      queues: { [leadName]: [] },
      sent: [],
      cards: [],
    });

    await hub.withThread(threadId, async () => {
      const t = await hub.thread(threadId);
      await hub.enqueue(t, leadName, 'Deliver once before stop', 'user');
    });

    const afterSend = await hub.thread(threadId);
    assert.equal(tmuxActions.filter((a) => a.args[0] === 'paste-buffer').length, 1);
    assert.equal(tmuxActions.filter((a) => a.args[0] === 'send-keys' && a.args.includes('Enter')).length, 1);
    assert.equal((afterSend.sent || []).length, 1);
    const submitId = afterSend.sent[0].submit_id;
    const queueId = afterSend.sent[0].queue_id;
    assert.ok(submitId, 'expected original submit_id');
    assert.ok(queueId, 'expected original queue_id');
    assert.equal(afterSend.sessions[0].active_completion_hold?.submit_id, submitId);

    // Archive before confirmed stop must be refused with zero cleanup calls.
    await assert.rejects(
      () => hub.withThread(threadId, () => threadsMod.archive(hub, threadId)),
      (err) => err && err.status === 409,
    );
    assert.equal(archiveCalls, 0, 'zero cleanup before confirmed stop');

    // Confirmed physical stop sets durable no_completion_due: true.
    await hub.withThread(threadId, async () => {
      const t = await hub.thread(threadId);
      await sessionsMod.stopManagedSession(hub, t, t.sessions[0]);
    });
    assert.equal(running, false);
    assert.equal(machine.service.sessionList().find((r) => r.name === leadName).running, false);

    // Restart both MachineService and Hub from disk.
    await new Promise((r) => machine.service.server.close(r));
    hub.close();

    machine = await startRealMachine();
    writeMachines(machine.port);
    hub = new Hub({ stateDir: hubStateDir, cacheRoot, queueRetryInterval: 60_000 });
    await hub.init();

    const receiptRes = await hub.client.call(
      'hub',
      `/v1/lead-input/${encodeURIComponent(leadName)}/receipts/${encodeURIComponent(submitId)}`,
      'GET',
    );
    assert.equal(receiptRes.disposition, 'accepted');
    assert.equal(receiptRes.turn_state, 'ended');
    assert.equal(receiptRes.no_completion_due, true);

    await hub.retryQueues();
    const afterReconcile = await hub.thread(threadId);
    assert.equal(afterReconcile.sessions[0].active_completion_hold, undefined, 'Hub must retire completion hold after confirmed terminal stop');

    await hub.withThread(threadId, () => threadsMod.archive(hub, threadId));
    assert.equal(archiveCalls, 1, 'exactly one Archive cleanup call after confirmed stop');
    const archivedThread = await hub.thread(threadId);
    assert.ok(archivedThread.archived_at, 'thread marked archived');
    assert.equal(tmuxActions.filter((a) => a.args[0] === 'paste-buffer').length, 1);
    assert.equal(tmuxActions.filter((a) => a.args[0] === 'send-keys' && a.args.includes('Enter')).length, 1);
    assert.equal((archivedThread.sent || []).length, 1);
    assert.equal(archivedThread.sent[0].submit_id, submitId);
    assert.equal(archivedThread.sent[0].queue_id, queueId);
  } finally {
    hub.close();
    await new Promise((r) => machine.service.server.close(r));
  }
});

test('R7-C: legacy prompt-cleared duplicate recovery after old Hub upgrade', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 5000 });
  try {
    // 1. Simulate old Hub state: permission opened & cleared, Needs card answered,
    // only delivery_id persisted in thread.delivered_ids (no _applied_prompt_delivery_ids / _retired_legacy_prompt_ids).
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const s = t.sessions[0];
      const cardId = 'card-old-closed';
      t.cards.push({
        id: cardId,
        kind: 'needs',
        title: 'Permission needed',
        body: `${s.name} needs attention before messages can continue.`,
        reason: 'permission_prompt',
        system: true,
        session: s.name,
        answered: true,
      });
      s.permission_open = false;
      s.needs_open = false;
      s.needs_card = cardId;
      t.delivered_ids = [...(t.delivered_ids || []), 'd-open-old-1', 'd-clear-old-1'];
      await h.hub.save(t);
    });

    const replayClosed = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-old-1',
      observed_at: '2026-12-06T00:00:01.000Z',
      delivery_id: 'd-clear-old-1',
    });
    assert.deepEqual(replayClosed, { ok: true, duplicate: true, applied: true });

    await h.restartHub();
    const afterClosed = await h.hub.thread(h.threadId);
    const sClosed = afterClosed.sessions[0];
    assert.equal(sClosed._legacy_prompt_clear_acked, true);
    assert.ok(sClosed._applied_prompt_delivery_ids?.includes('d-clear-old-1'));
    assert.equal(
      sClosed._retired_legacy_prompt_ids?.find((r) => r.legacy_prompt_id === 'lp-old-1')?.delivery_id,
      'd-clear-old-1',
    );

    // Different delivery_id for the retired legacy_prompt_id is superseded.
    const diffDelivery = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-old-1',
      delivery_id: 'd-clear-old-1-other',
    });
    assert.equal(diffDelivery.applied, false);
    assert.equal(diffDelivery.superseded, true);

    // 2. Provably newer scoped hold under matching original evidence (observed_at < guard.observed_at):
    // recovers exact already-durable clear without clearing the newer hold or setting ack.
    const openNewer = await h.hub.event({
      type: 'prompt',
      notification_type: 'permission_prompt',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-new-2',
      observed_at: '2026-12-06T00:00:10.000Z',
      delivery_id: 'd-open-new-2',
    });
    assert.deepEqual(openNewer, { ok: true, applied: true });

    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const s = t.sessions[0];
      t.delivered_ids = [...(t.delivered_ids || []), 'd-clear-prior-to-2', 'd-clear-no-ts'];
      await h.hub.save(t);
    });

    // Missing observed_at must NOT infer against the newer scoped hold.
    const replayNoTs = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-prior-to-2',
      delivery_id: 'd-clear-no-ts',
    });
    assert.deepEqual(replayNoTs, { ok: true, duplicate: true, applied: false });

    const replayUnderNewer = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-prior-to-2',
      observed_at: '2026-12-06T00:00:05.000Z',
      delivery_id: 'd-clear-prior-to-2',
    });
    assert.deepEqual(replayUnderNewer, { ok: true, duplicate: true, applied: false, superseded: true });

    const tNewer = await h.hub.thread(h.threadId);
    const sNewer = tNewer.sessions[0];
    assert.equal(sNewer._legacy_prompt_guard?.legacy_prompt_id, 'lp-new-2');
    assert.equal(sNewer.permission_open, true);
    assert.equal(sNewer.needs_open, true);
    assert.equal(tNewer.cards.find((c) => c.id === sNewer.needs_card)?.answered, false);
    assert.equal(sNewer._legacy_prompt_clear_acked, undefined);
    assert.ok(sNewer._superseded_prompt_delivery_ids?.includes('d-clear-prior-to-2'));

    // 3. Unscoped open prompt hold (from old Hub) and untagged pre-receipt-capable clear:
    // must NOT recover applied:true or clear the open hold.
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const s = t.sessions[0];
      delete s._legacy_prompt_guard;
      delete s._legacy_prompt_clear_acked;
      t.delivered_ids = [...(t.delivered_ids || []), 'd-clear-unscoped', 'd-clear-untagged', 'd-clear-missing-card', 'd-clear-gen-mismatch'];
      await h.hub.save(t);
    });

    const replayWhileUnscoped = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-unscoped-old',
      observed_at: '2026-12-06T00:00:01.000Z',
      delivery_id: 'd-clear-unscoped',
    });
    assert.deepEqual(replayWhileUnscoped, { ok: true, duplicate: true, applied: false });

    // Close the unscoped hold, then verify:
    // (a) mismatched pane_generation when both stamped does NOT recover
    // (b) missing closure evidence (missing needs_card) does NOT recover
    // (c) untagged pre-receipt-capable clear is NOT migrated
    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      const s = t.sessions[0];
      s.permission_open = false;
      s.needs_open = false;
      s.pane_generation = 2;
      const card = t.cards.find((c) => c.id === s.needs_card);
      if (card) card.answered = true;
      await h.hub.save(t);
    });

    const replayGenMismatch = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-gen-mismatch',
      pane_generation: 1,
      observed_at: '2026-12-06T00:00:01.000Z',
      delivery_id: 'd-clear-gen-mismatch',
    });
    assert.deepEqual(replayGenMismatch, { ok: true, duplicate: true, applied: false });

    await h.hub.withThread(h.threadId, async () => {
      const t = await h.hub.thread(h.threadId);
      delete t.sessions[0].needs_card;
      await h.hub.save(t);
    });

    const replayMissingCard = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      legacy_prompt_id: 'lp-missing-card',
      observed_at: '2026-12-06T00:00:01.000Z',
      delivery_id: 'd-clear-missing-card',
    });
    assert.deepEqual(replayMissingCard, { ok: true, duplicate: true, applied: false });

    const replayUntagged = await h.hub.event({
      type: 'prompt-cleared',
      session: h.leadName,
      thread_id: h.threadId,
      delivery_id: 'd-clear-untagged',
    });
    assert.deepEqual(replayUntagged, { ok: true, duplicate: true, applied: false });
    const afterUntagged = await h.hub.thread(h.threadId);
    assert.equal(afterUntagged.sessions[0]._legacy_prompt_clear_acked, undefined);
  } finally {
    await h.close();
  }
});

test('follow-through proof survives an enrolled lost reply and receipt reconciliation', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    h.machineState.dropNextSubmitReply = true;
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      await h.hub.enqueue(thread, h.leadName, 'Check this request', 'user');
    });
    let thread = await h.hub.thread(h.threadId);
    const entry = thread.sessions[0].queue[0];
    assert.match(entry._lead_input.text, /\[wc:follow-through\]/);
    assert.equal(entry._lead_input.text, h.machineState.terminalWrites[0].text);
    assert.equal(thread.follow_through[0].state, 'pending');
    await h.restartHub();
    thread = await h.hub.thread(h.threadId);
    assert.equal(thread.sessions[0].queue.length, 0);
    assert.equal(thread.follow_through[0].state, 'confirmed');
    assert.equal(thread.follow_through[0].confirmed_by, 'receipt');
    assert.equal(thread.sent.length, 1);
    assert.equal(h.machineState.terminalWrites.length, 1);
  } finally { await h.close(); }
});

test('enrolled bare success and queued receipts do not confirm follow-through', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    h.machineState.onSubmitHook = async ({ send }) => { send(200, { ok: true }); return true; };
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      await h.hub.enqueue(thread, h.leadName, 'A request awaiting a receipt', 'user');
    });
    let thread = await h.hub.thread(h.threadId);
    assert.equal(thread.follow_through[0].state, 'pending');
    assert.equal(thread.sessions[0].queue.length, 1);
    assert.equal(thread.sent.length, 0);
    const id = thread.sessions[0].queue[0].submit_id;
    h.machineState.receiptsBySession.get(h.leadName).set(id, { disposition: 'queued' });
    await h.restartHub();
    thread = await h.hub.thread(h.threadId);
    assert.equal(thread.follow_through[0].state, 'pending');
    assert.equal(thread.sessions[0].queue[0].submit_id, id);
    assert.equal(thread.sent.length, 0);
  } finally { await h.close(); }
});

test('Archive reconciles an already queued inline Claude receipt when its turn ends', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    h.machineState.onSubmitHook = async ({ body, receipts, send }) => {
      const receipt = { disposition: 'queued' };
      receipts.set(body.id, receipt);
      send(200, receipt);
      return true;
    };
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      await h.hub.enqueue(thread, h.leadName, 'Inline message', 'user');
    });
    const thread = await h.hub.thread(h.threadId);
    const id = thread.sessions[0].queue[0].submit_id;
    const receipts = h.machineState.receiptsBySession.get(h.leadName);
    await assert.rejects(h.hub.archive(h.threadId), { status: 409, message: /queued lead message/ });

    const accepted = {
      disposition: 'accepted', turn_id: 'original-turn', turn_state: 'active',
      transcript_record: { type: 'queued_command', offset: 80, end_offset: 160, inline_request_offset: 200 },
    };
    receipts.set(id, accepted);
    await assert.rejects(h.hub.archive(h.threadId), { status: 409, message: /turn completion/ });
    assert.equal(h.machineState.archiveCalls, 0);

    receipts.set(id, { ...accepted, turn_state: 'ended', no_completion_due: true });
    await h.hub.archive(h.threadId);
    const archived = await h.hub.thread(h.threadId);
    assert.ok(archived.archived);
    assert.equal(archived.sent.filter(entry => entry.submit_id === id).length, 1);
    assert.equal(h.machineState.archiveCalls, 1);
  } finally { await h.close(); }
});

test('enrolled overlapping Send now keeps distinct accepted proofs and the original turn hold', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    let at;
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      await h.hub.enqueue(thread, h.leadName, 'First request', 'user');
      await h.hub.enqueue(thread, h.leadName, 'Correct the first request', 'user', false, { deliver: false, onEnqueued: (entry) => { at = entry.at; } });
    });
    assert.equal(await h.hub.sendNow(h.threadId, at), true);
    const thread = await h.hub.thread(h.threadId);
    assert.equal(thread.follow_through.length, 2);
    assert.deepEqual(thread.follow_through.map((item) => item.state), ['confirmed', 'confirmed']);
    assert.notEqual(thread.follow_through[0].proof, thread.follow_through[1].proof);
    assert.ok(thread.follow_through.every((item) => item.shared));
    assert.equal(h.machineState.terminalWrites.length, 2);
    assert.ok(thread.sessions[0].active_completion_hold);
  } finally { await h.close(); }
});

test('enrolled Send now settles its own ended receipt once and leaves correction ahead of recovery', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    let at;
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      await h.hub.enqueue(thread, h.leadName, '[wc:from worker] private result', 'result');
      await h.hub.enqueue(thread, h.leadName, 'Status?', 'user', false, { deliver: false, onEnqueued: (entry) => { at = entry.at; } });
      await h.hub.enqueue(thread, h.leadName, 'Correction first', 'user', false, { deliver: false });
    });
    let completion;
    h.machineState.onSubmitHook = async ({ name, body, st, receipts, send }) => {
      const turn = body.turn_id;
      completion = { session: name, type: 'turn-ended', receipt_turn_id: turn, delivery_id: 'overlap-end' };
      const receipt = { id: body.id, disposition: 'accepted', turn_id: turn, turn_state: 'ended', completion, transcript_record: { uuid: 'status-coordinate' } };
      h.machineState.terminalWrites.push({ name, id: body.id, text: body.text, intent: body.intent });
      receipts.set(body.id, receipt);
      st.turn_id = null;
      st.idle_boundary = 'idle-after-overlap';
      send(200, receipt);
      return true;
    };
    assert.equal(await h.hub.sendNow(h.threadId, at), true);
    h.machineState.onSubmitHook = null;
    let thread = await h.hub.thread(h.threadId);
    const status = thread.follow_through.find((item) => item.text === 'Status?');
    const write = h.machineState.terminalWrites[1];
    assert.equal(status.submit_id, write.id);
    assert.equal(status.state, 'confirmed');
    assert.equal(status.shared, true);
    assert.ok(status.ended_at);
    assert.deepEqual(thread._receipt_transcript_records[write.id], { uuid: 'status-coordinate' });
    assert.equal(thread.sessions[0].turn_visibility, 'private');
    assert.equal(thread.sessions[0].queue[0].text, 'Correction first');
    assert.equal(thread.delivered_ids.filter((id) => id === completion.delivery_id).length, 1);
    assert.equal((await h.hub.event({ ...completion, thread_id: h.threadId })).duplicate, true);
    await h.hub.retryQueues();
    thread = await h.hub.thread(h.threadId);
    assert.equal(h.machineState.terminalWrites[2].text.startsWith('Correction first'), true);
    assert.equal(thread.follow_through.find((item) => item.text === 'Status?').budget, 1);
  } finally { await h.close(); }
});

test('an accepted interrupted receipt spends the follow-through budget after settlement', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    h.machineState.onSubmitHook = async ({ name, body, receipts, send }) => {
      const turn = 'interrupted-turn';
      const receipt = { id: body.id, disposition: 'accepted', turn_id: turn, turn_state: 'ended', transcript_record: { uuid: 'interrupted-input' }, completion: { session: name, type: 'turn-ended', receipt_turn_id: turn, delivery_id: 'interrupted-end', interrupted: true } };
      receipts.set(body.id, receipt);
      send(200, receipt);
      return true;
    };
    await h.hub.withThread(h.threadId, async () => h.hub.enqueue(await h.hub.thread(h.threadId), h.leadName, 'Stopped work', 'user'));
    const thread = await h.hub.thread(h.threadId);
    assert.equal(thread.follow_through[0].state, 'confirmed');
    assert.equal(thread.follow_through[0].interrupted, 'stopped');
    assert.equal(thread.follow_through[0].budget, 0);
    assert.equal(thread.sent.length, 1);
  } finally { await h.close(); }
});

test('legacy fallback retains exact transcript evidence requirement', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ supportsEnrolledInput: false, queueRetryInterval: 60000 });
  try {
    await h.hub.withThread(h.threadId, async () => {
      const thread = await h.hub.thread(h.threadId);
      await h.hub.enqueue(thread, h.leadName, 'Legacy request', 'user');
    });
    const thread = await h.hub.thread(h.threadId);
    assert.match(h.machineState.legacySubmits[0].body.text, /\[wc:follow-through\]/);
    assert.equal(thread.follow_through[0].state, 'pending');
    assert.equal(thread.sent.length, 1);
  } finally { await h.close(); }
});

// Ordinary enrolled queue wakes make their machine call with no thread lock held.
async function postMessage(hub, id, text, options = {}) {
  const { Readable } = require('node:stream');
  const { handle } = require('../app/hub.js');
  const req = Readable.from([Buffer.from(JSON.stringify({ text, ...options }))]);
  req.method = 'POST';
  let status, output;
  const res = { writeHead(code) { status = code; }, end(bytes) { output = JSON.parse(bytes); } };
  await handle(hub, req, res, new URL(`http://localhost/wheelchair/api/threads/${id}/messages`), false);
  return { status, body: output };
}

function holdLeadSubmits(h, name) {
  const held = { ids: [], release: null };
  const gate = new Promise((resolve) => { held.release = resolve; });
  let first = true;
  h.machineState.onSubmitHook = async ({ name: session, body }) => {
    if (session !== name) return false;
    held.ids.push(body.id);
    if (first) { first = false; await gate; }
    return false;
  };
  return held;
}

const within = (promise, ms, label) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} blocked for ${ms}ms`)), ms)),
]);

test('an enrolled message submit holds no lock: a same-thread save and unrelated thread delivery finish during the wait', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    const other = JSON.parse(JSON.stringify(await h.hub.thread(h.threadId)));
    other.id = 't2'; other.title = 'Unrelated'; other.queues = { 'wc-t2-lead': [] };
    Object.assign(other.sessions[0], { name: 'wc-t2-lead', session_instance: 'inst-wc-t2-lead-1', queue: [] });
    await h.hub.save(other);
    const held = holdLeadSubmits(h, h.leadName);

    const sending = postMessage(h.hub, h.threadId, 'First');
    await waitFor(() => held.ids.length === 1, { label: 'held machine submit' });

    // The lock is free: a same-thread save and an unrelated thread's whole delivery both complete.
    await within(h.hub.withThread(h.threadId, async () => {
      const current = await h.hub.thread(h.threadId);
      current.title = 'Saved during the wait';
      await h.hub.save(current);
    }), 2000, 'same-thread save');
    const second = await within(postMessage(h.hub, h.threadId, 'Second'), 2000, 'second message');
    assert.equal(second.status, 202);
    await within(postMessage(h.hub, 't2', 'Unrelated message'), 5000, 'unrelated thread');
    await waitFor(() => h.machineState.terminalWrites.some((write) => write.name === 'wc-t2-lead'), { label: 'unrelated delivery' });
    assert.deepEqual(h.machineState.terminalWrites.filter((write) => write.name === h.leadName).map((write) => write.text.split('\n')[0]), []);

    held.release();
    assert.equal((await sending).status, 202);
    const settled = await waitFor(async () => {
      const current = await h.hub.thread(h.threadId);
      return current.sessions[0].turn_ended === false && current.sessions[0].queue.length === 1 ? current : null;
    }, { label: 'settlement' });
    assert.equal(settled.title, 'Saved during the wait');
    assert.match(settled.sessions[0].queue[0].text, /Second/);
    assert.equal(h.machineState.terminalWrites.filter((write) => write.name === h.leadName).length, 1);
    assert.equal(held.ids.length, 1);
  } finally { await h.close(); }
});

test('an enrolled submit settles on a fresh read; a lost reply reconciles the same ID and a changed pane is not settled', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    const held = holdLeadSubmits(h, h.leadName);
    h.machineState.dropNextSubmitReply = true;
    const sending = postMessage(h.hub, h.threadId, 'First');
    await waitFor(() => held.ids.length === 1, { label: 'held machine submit' });
    await h.hub.withThread(h.threadId, async () => {
      const current = await h.hub.thread(h.threadId);
      await h.hub.enqueue(current, h.leadName, 'Second', 'user', false, { deliver: false });
      current.title = 'Event during the wait';
      await h.hub.save(current);
    });
    held.release();
    await sending;
    const ambiguous = await h.hub.thread(h.threadId);
    // The reply was lost: nothing is clobbered, the head keeps its ID and reservation.
    assert.equal(ambiguous.title, 'Event during the wait');
    assert.deepEqual(ambiguous.sessions[0].queue.map((entry) => entry.text.split('\n')[0]), ['First', 'Second']);
    assert.equal(ambiguous.sessions[0].queue[0].submit_id, held.ids[0]);
    assert.equal(ambiguous.sessions[0].queue[0]._lead_input.state, 'possible_dispatch');

    await h.hub.retryQueues();
    const settled = await waitFor(async () => {
      const current = await h.hub.thread(h.threadId);
      return current.sessions[0].queue.length === 1 ? current : null;
    }, { label: 'retry settlement' });
    // The retry reconciled the saved ID through the machine's receipt: no second ID, one terminal write.
    assert.deepEqual(held.ids, [held.ids[0]]);
    assert.equal(settled.sessions[0].turn_ended, false);
    assert.equal(h.machineState.terminalWrites.filter((write) => write.name === h.leadName).length, 1);
    assert.equal(settled.title, 'Event during the wait');
    assert.match(settled.sessions[0].queue[0].text, /Second/);
  } finally { await h.close(); }

  const fenced = await createIsolatedHarness({ queueRetryInterval: 60000 });
  try {
    const held = holdLeadSubmits(fenced, fenced.leadName);
    const sending = postMessage(fenced.hub, fenced.threadId, 'First');
    await waitFor(() => held.ids.length === 1, { label: 'held machine submit' });
    await fenced.hub.withThread(fenced.threadId, async () => {
      const current = await fenced.hub.thread(fenced.threadId);
      current.sessions[0].pane_generation = 2; // a restart replaced the pane the submit went to
      await fenced.hub.save(current);
    });
    held.release();
    await sending;
    const after = await fenced.hub.thread(fenced.threadId);
    assert.equal(after.sessions[0].queue.length, 1);
    assert.equal(after.sessions[0].queue[0]._lead_input.state, 'possible_dispatch');
    assert.equal(after.sessions[0].queue[0].submit_id, held.ids[0]);
    assert.equal(after.sessions[0].turn_ended, true);
  } finally { await fenced.close(); }
});

test('takeover_ended buffered receipt reports a stall and retries Enter without a card', { timeout: 20000 }, async () => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  let now = 1_700_000_000_000, accept = false;
  h.hub.now = () => now;
  try {
    h.machineState.onSubmitHook = async ({ name, body, receipts, send }) => {
      if (body.retry && accept) return false;
      if (!body.retry) h.machineState.terminalWrites.push({ route: 'enrolled-paste', name, id: body.id, text: body.text });
      receipts.set(body.id, { disposition: 'buffered', reason: 'takeover_ended' });
      send(200, { disposition: 'buffered', reason: 'takeover_ended' });
      return true;
    };
    await postMessage(h.hub, h.threadId, 'Held message');
    let thread = await h.hub.thread(h.threadId);
    assert.equal(thread.sessions[0].queue[0]._lead_input.state, 'buffered');
    assert.equal(thread.cards.some(c => c.reason === 'takeover_ended'), false);
    assert.equal(thread.sessions[0].delivery_error, undefined);
    now += 60_000; await h.hub.retryQueues();
    thread = await h.hub.thread(h.threadId);
    assert.equal(thread.sessions[0]._stall.reason, 'queue');
    assert.equal(thread.sessions[0]._stall.detail.delivery, 'not_sent');
    accept = true; await h.hub.retryQueues();
    thread = await h.hub.thread(h.threadId);
    assert.equal(thread.sessions[0].queue.length, 1, 'the next try is not due yet');
    // Send now does not wait for the next retry time.
    await h.hub.sendNow(h.threadId, thread.sessions[0].queue[0].at);
    thread = await h.hub.thread(h.threadId);
    assert.equal(thread.sessions[0].queue.length, 0);
    assert.equal(thread.sent.filter(entry => entry.text.includes('Held message')).length, 1);
    assert.equal(h.machineState.terminalWrites.filter(w => w.route === 'enrolled-paste').length, 1);
    assert.equal(thread.cards.some(c => c.reason === 'takeover_ended'), false);
  } finally { await h.close(); }
});

for (const midTurn of [false, true]) {
  test('measure saved lead input during a one-second machine delay: ' + (midTurn ? 'Send now' : 'ordinary'), { timeout: 20000 }, async t => {
    const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
    let held;
    try {
      if (midTurn) await postMessage(h.hub, h.threadId, 'Start');
      const queued = midTurn ? await postMessage(h.hub, h.threadId, 'Correction') : null;
      held = holdLeadSubmits(h, h.leadName);
      const start = performance.now();
      const elapsed = () => Math.round(performance.now() - start);
      const initial = (midTurn ? h.hub.sendNow(h.threadId, queued.body.at, { background: true }) : postMessage(h.hub, h.threadId, 'First', { client_id: 'one' }))
        .then(result => ({ result, ms: elapsed() }));
      await waitFor(() => held.ids.length === 1, { label: 'held submit' });
      const heldAt = elapsed();
      const delay = require('node:perf_hooks').monitorEventLoopDelay({ resolution: 10 });
      delay.enable();
      let released = false;
      const release = setTimeout(() => { released = true; held.release(); }, 1000);
      try {
        const saved = await h.hub.thread(h.threadId);
        assert.equal(saved.sessions[0].queue.length, 1);
        assert.equal(saved.sessions[0].queue[0].text, midTurn ? 'Correction' : 'First');
        const lock = h.hub.withThread(h.threadId, elapsed);
        const next = postMessage(h.hub, h.threadId, 'Next thought', { client_id: 'two' }).then(result => ({ result, ms: elapsed() }));
        const [response, lockAt, second] = await Promise.all([initial, lock, next]);
        t.diagnostic(JSON.stringify({
          dispatchObservedMs: heldAt, responseMs: response.ms, lockMs: lockAt, nextMs: second.ms,
          loopMaxMs: Math.round(delay.max / 1e6), rssMiB: Math.round(process.memoryUsage.rss() / 1048576),
        }));
        assert.equal(second.result.status, 202);
        assert.equal(released, false, 'receipt, thread lock and next message all precede dispatch release');
        if (midTurn) assert.deepEqual(response.result, { queued: true });
        else assert.equal(response.result.status, 202);
        const ack = await h.hub.event({ type: 'ready', session: h.leadName, thread_id: h.threadId, delivery_id: 'ready-under-load' });
        assert.ok(ack.ok);
        assert.equal(released, false, 'a same-thread event can finish during dispatch');
        const samples = [];
        const ids = [];
        for (let i = 0; i < 50; i++) {
          const before = performance.now();
          const response = await postMessage(h.hub, h.threadId, 'Rapid thought ' + i, { client_id: 'rapid-' + i });
          samples.push(performance.now() - before);
          assert.equal(response.status, 202);
          ids.push(response.body.id);
        }
        samples.sort((a, b) => a - b);
        t.diagnostic(JSON.stringify({ midTurn, saves: samples.length, medianMs: samples[24], p95Ms: samples[47], barrierStillHeld: !released }));
        assert.equal(new Set(ids).size, ids.length);
        await waitFor(() => h.machineState.terminalWrites.some(write => write.id === held.ids[0]));
        assert.equal(held.ids.length, 1);
        assert.equal(h.machineState.terminalWrites.filter(write => write.id === held.ids[0]).length, 1);
        await waitFor(async () => {
          const remaining = (await h.hub.thread(h.threadId)).sessions[0].queue;
          return remaining.length === 51 && remaining[0].text === 'Next thought'
            && remaining.slice(1).every((entry, index) => entry.id === ids[index]);
        }, { label: 'second thought retained' });
      } finally { delay.disable(); clearTimeout(release); }
    } finally { held?.release(); await h.close(); }
  });
}

test('concurrent retries share a receipt through delivery and take-back without merging intentional repeats', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  t.after(() => h.close());
  const send = (client_id, text = 'Repeat', fields) => postMessage(h.hub, h.threadId, text, { client_id, ...fields });
  const [first, retry] = await Promise.all([send('first'), send('first')]);
  assert.equal(first.status, 202);
  assert.deepEqual(first, retry);
  await waitFor(async () => !(await h.hub.thread(h.threadId)).sessions[0].queue.length);
  assert.deepEqual(await send('first'), first);
  assert.equal(h.machineState.terminalWrites.length, 1);
  await assert.rejects(send('first', 'Changed'), { status: 409 });
  await assert.rejects(send('first', 'Repeat', { attachment_refs: ['different'] }), { status: 409 });
  await assert.rejects(send('first', 'Repeat', { intent: 'next' }), { status: 409 });
  await assert.rejects(send(''), { status: 400 });
  const second = await send('repeat');
  assert.notEqual(second.body.id, first.body.id);
  await h.hub.takeBack(h.threadId, { id: second.body.id });
  assert.deepEqual(await send('repeat'), second);
  assert.deepEqual((await h.hub.thread(h.threadId)).sessions[0].queue, []);
});

test('saved input survives shutdown between queue commit and wake', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  t.after(() => h.close());
  const track = h.hub.trackDelivery;
  h.hub.trackDelivery = () => {};
  const receipt = await postMessage(h.hub, h.threadId, 'Survive', { client_id: 'crash' });
  h.hub.trackDelivery = track;
  assert.equal(receipt.status, 202);
  assert.equal(h.machineState.terminalWrites.length, 0);
  await h.hub.retryQueues();
  await waitFor(() => h.machineState.terminalWrites.length === 1);
  assert.deepEqual(await postMessage(h.hub, h.threadId, 'Survive', { client_id: 'crash' }), receipt);
  assert.equal(h.machineState.terminalWrites.length, 1);
});

test('Send now admission releases the lock and checks the launch again before dispatch', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  t.after(() => h.close());
  await postMessage(h.hub, h.threadId, 'Start');
  const queued = await postMessage(h.hub, h.threadId, 'Correction');
  const call = h.hub.call.bind(h.hub);
  let entered, release;
  const waiting = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  h.hub.call = async (...args) => {
    if (args[1].startsWith('/v1/lead-input/') && args[2] === 'GET') { entered(); await gate; }
    return call(...args);
  };
  const sending = h.hub.sendNow(h.threadId, queued.body.at);
  try {
    await within(waiting, 2000, 'admission');
    await within(h.hub.withThread(h.threadId, async () => {
      const current = await h.hub.thread(h.threadId);
      current.sessions[0].pane_generation = 42;
      await h.hub.save(current);
    }), 2000, 'replace pane');
  } finally { release(); }
  assert.equal(await sending, false);
  assert.equal(h.machineState.terminalWrites.length, 1);
});

test('a native lead steers direct messages in order while explicit next-turn input stays queued', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  t.after(() => h.close());
  const send = (text, intent) => postMessage(h.hub, h.threadId, text, { client_id: text, intent });
  await h.hub.withThread(h.threadId, async () => {
    const thread = await h.hub.thread(h.threadId);
    Object.assign(thread.sessions[0], { transport: 'native', native_runtime: { version: 1, capabilities: ['steer'] } });
    await h.hub.save(thread);
  });
  await send('begin');
  const lead = async () => (await h.hub.thread(h.threadId)).sessions[0];
  const hold = await waitFor(async () => (await lead()).active_completion_hold);
  await send('later', 'next');
  await send('change');
  await send('clarify');
  await waitFor(async () => (await lead()).queue.length === 1, { label: 'both corrections' });
  const current = await lead();
  assert.deepEqual(current.queue.map(item => item.text), ['later']);
  assert.deepEqual(current.active_completion_hold, hold);
  assert.deepEqual(h.machineState.terminalWrites.map(w => [w.text.split('\n')[0], w.intent]),
    [['begin', 'ordinary'], ['change', 'send_now'], ['clarify', 'send_now']]);
  assert.equal(new Set(h.machineState.terminalWrites.map(w => w.id)).size, 3);
});

const reportSessions = require('../app/sessions.js');
const reportQuiet = require('../app/quiet.js');
const helperRecovery = require('../app/helper-recovery.js');
const { acceptCard } = require('../app/cards.js');
const turnInput = require('../app/turn-input.js');

async function editReports(h, edit) {
  return h.hub.withThread(h.threadId, async () => {
    const thread = await h.hub.thread(h.threadId);
    const result = await edit(thread);
    await h.hub.save(thread);
    return result;
  });
}

async function reportAgent(h, name) {
  return (await h.hub.thread(h.threadId)).sessions.find(s => s.name === name);
}

async function addReportAgent(h, name, {
  role = 'worker', parent = h.leadName, capabilities = null, active = false, planning = false,
} = {}) {
  const turnId = active ? `role-${name}` : null;
  await editReports(h, thread => {
    const target = thread.sessions.find(s => s.name === name) || {
      name, role, started_by: parent, cli: 'claude', provider: 'claude', account: 'default-claude',
      session_instance: `inst-${name}-1`, pane_generation: 1, live: true, ready: true, status: 'ready', queue: [],
      created_at: new Date().toISOString(),
    };
    if (!thread.sessions.includes(target)) thread.sessions.push(target);
    thread.queues[name] = target.queue;
    target.turn_ended = !active;
    if (active) {
      target.turn_started_at = new Date(Date.now() - 100).toISOString();
      reportSessions.beginTurn(target, target.turn_started_at);
      if (reportQuiet.watched(target)) target.owes_reply = true;
    }
    if (planning) Object.assign(target, { purpose: 'planning', planning: { launch: 'launched' } });
    const scope = { account: target.account, pane_generation: target.pane_generation, session_instance: target.session_instance };
    if (capabilities) target.cli_session_id = `claude-${name}`;
    if (capabilities) leadInput.adoptNativeLaunch(target, {
      ...scope, transport: 'native', native_runtime: { version: 1, capabilities },
      ...(turnId ? { native_initial: { turn_id: turnId, submit_id: `role-submit-${name}` } } : {}),
    });
    h.machineState.statusBySession.set(name, {
      ...scope, protocol: 1, turn_id: turnId, idle_boundary: turnId ? null : 'idle-0',
      managed: true, thread_id: thread.id,
    });
    if (capabilities) h.machineState.enrolledBySession.set(name, target.session_instance);
  });
  return reportAgent(h, name);
}

async function reportFixture(t, capabilities = ['steer', 'report_steer', 'report_notice']) {
  const h = await createIsolatedHarness({ queueRetryInterval: 60_000 });
  t.after(() => h.close());
  const starter = 'wc-t1-sub-lead';
  const worker = 'wc-t1-worker';
  await addReportAgent(h, starter, { role: 'sub-lead', capabilities, active: true });
  await addReportAgent(h, worker, { parent: starter });
  return { h, starter, worker };
}

function reportCard(h, name, id, extras = {}) {
  return acceptCard(h.hub, {
    kind: 'result', task: 'T1', outcome: 'done', summary: id, delivery_id: id,
    session: name, thread_id: h.threadId, ...extras,
  });
}

function reportEnd(h, target, id, extras = {}) {
  const hold = target.active_completion_hold;
  return {
    thread_id: h.threadId, session: target.name, account: target.account, session_instance: target.session_instance,
    pane_generation: target.pane_generation, delivery_id: id, type: 'turn-ended',
    ...(hold ? { native_outcome: 'completed', receipt_turn_id: hold.turn_id } : {}), ...extras,
  };
}

async function endReportTurn(h, name, id, extras) {
  const target = await reportAgent(h, name);
  const status = h.machineState.statusBySession.get(name);
  if (status) Object.assign(status, { turn_id: null, idle_boundary: `idle-${id}` });
  return h.hub.event(reportEnd(h, target, id, extras));
}

const reportAttempts = (h, name) => h.machineState.submitAttempts.filter(item => item.name === name).map(item => item.body);
const reportWrites = (h, name) => h.machineState.terminalWrites.filter(item => item.name === name);
const reportTurnState = session => Object.fromEntries([
  'active_completion_hold', 'active_turns', '_last_turn_source', 'owes_reply', 'awaiting_answer', 'quiet_check_at',
  'turn_started_at', 'turn_ended', 'turn_ended_at', 'turns', 'follow_check_at', 'turn_visibility',
].map(key => [key, session[key]]));

test('helper reports join the native sub-lead role turn with the lead busy and preserve its turn state', async t => {
  const { h, starter, worker } = await reportFixture(t);
  await addReportAgent(h, h.leadName, { capabilities: ['steer', 'report_steer'], active: true });
  // A question to another agent sets awaiting_answer through the real card path.
  await acceptCard(h.hub, { thread_id: h.threadId, session: starter, kind: 'message', to: worker, asks: true, text: 'Can you check?' });
  const before = await reportAgent(h, starter);
  assert.equal(before.active_completion_hold.initial_role, true);
  assert.equal(before.awaiting_answer, true);
  assert.equal(before.owes_reply, false);
  await reportCard(h, worker, 'initial-report');
  const after = await waitFor(async () => {
    const current = await reportAgent(h, starter);
    return current.reconciled_submit_ids?.length && current;
  }, { label: 'accepted role-turn report' });
  assert.deepEqual(reportTurnState(after), reportTurnState(before));
  assert.equal(after.queue.length, 0);
  const [body] = reportAttempts(h, starter);
  assert.equal(body.kind, 'result');
  assert.equal(body.intent, 'send_now');
  assert.equal(body.report, true);
  assert.equal(body.turn_id, before.active_completion_hold.turn_id);
  const sent = (await h.hub.thread(h.threadId)).sent.find(item => item.to === starter);
  assert.equal(sent.submit_id, body.id);
  assert.ok(sent.queue_id);
});

test('helper reports dispatch one at a time and the next wakes when the first settles', async t => {
  const { h, starter, worker } = await reportFixture(t);
  const second = 'wc-t1-worker-2';
  await addReportAgent(h, second, { parent: starter });
  // Queue both cards before dispatch so an arrival wake cannot send the second one.
  await editReports(h, thread => { thread.sessions.find(s => s.name === starter).prompt_hold = { reason: 'prompt' }; });
  await reportCard(h, worker, 'first-report');
  await reportCard(h, second, 'second-report');
  await reportSessions.wakeOrdinary(h.hub, h.threadId, starter);
  await editReports(h, thread => { delete thread.sessions.find(s => s.name === starter).prompt_hold; });
  const held = holdLeadSubmits(h, starter);
  const retry = h.hub.retryQueues();
  try {
    await waitFor(() => held.ids.length === 1, { label: 'first report in flight' });
    await h.hub.retryQueues();
    assert.equal(held.ids.length, 1);
    assert.deepEqual((await reportAgent(h, starter)).queue.map(item => item._helper_card_id), ['first-report', 'second-report']);
  } finally { held.release(); }
  await retry;
  await waitFor(async () => (await reportAgent(h, starter)).queue.length === 0, { label: 'second report without timer' });
  assert.deepEqual(reportAttempts(h, starter).map(body => [body.text.split(' ').at(-1), body.report]), [
    ['first-report', true], ['second-report', true],
  ]);
  assert.notEqual(held.ids[0], held.ids[1]);
});

test('helper reports classify real app notices and results while excluding helper questions and agent reminders', async t => {
  const { h, starter, worker } = await reportFixture(t, []);
  const failedName = 'wc-t1-failed';
  const busy = 'wc-t1-busy';
  const planning = 'wc-t1-planning';
  const recovery = 'wc-t1-recovery';
  const exit = 'wc-t1-exit';
  const ended = 'wc-t1-ended';
  await addReportAgent(h, planning, { role: 'sub-lead', parent: starter, planning: true });
  await addReportAgent(h, recovery, { parent: starter });
  await addReportAgent(h, exit, { parent: starter });
  await addReportAgent(h, ended, { role: 'lead', parent: starter });
  await addReportAgent(h, busy, { parent: starter, active: true });
  const failed = await addReportAgent(h, failedName, { parent: starter, capabilities: [], active: true });
  await endReportTurn(h, failedName, 'fail-helper', {
    type: 'turn-failed', native_outcome: 'failed', native_auth_failed: true, error: 'authentication fixture',
  });
  await editReports(h, async thread => {
    await h.hub.enqueue(thread, busy, 'Busy helper follow-up', 'session', false, { save: false, deliver: false });
    await reportQuiet.tellBusyQueue(h.hub, thread, thread.sessions.find(s => s.name === busy));
    for (const name of [recovery, exit, ended]) {
      const target = thread.sessions.find(s => s.name === name);
      const state = h.machineState.statusBySession.get(name);
      if (name === recovery) await h.hub.enqueue(thread, name, 'recover this', 'session', false, { save: false, deliver: false });
      target.live = false;
      target.status = 'ended';
      target.ended_at = new Date().toISOString();
      state.running = false;
      helperRecovery.capture(thread, target, helperRecovery.rosterProof(target, state));
      await reportSessions.notifyEnded(h.hub, thread, target);
    }
    await helperRecovery.reconcile(h.hub, thread);
  });
  await acceptCard(h.hub, { thread_id: h.threadId, session: worker, kind: 'message', to: starter, asks: true, text: 'A helper question' });
  await reportCard(h, planning, 'planning-report', { task: 'planning', report: 'Draft text' });

  // Drive the quiet ladder with a due check while a screen hold keeps its reminder queued.
  await editReports(h, thread => {
    const w = thread.sessions.find(s => s.name === worker);
    w.owes_reply = true;
    w.prompt_hold = { reason: 'prompt' };
    w.quiet_check_at = new Date(Date.now() - 100).toISOString();
  });
  await reportQuiet.checkQuiet(h.hub);
  const withAgentReminder = await h.hub.thread(h.threadId);
  const reminder = withAgentReminder.sessions.find(s => s.name === worker).queue.find(entry => entry.quiet === 'agent');
  assert.ok(reminder);
  assert.equal(turnInput.isHelperReport(reminder, withAgentReminder), false);

  await reportCard(h, worker, 'worker-report');
  const thread = await h.hub.thread(h.threadId);
  const queue = thread.sessions.find(s => s.name === starter).queue;
  const expected = [
    ['failed', e => e.text.includes('turn failed:'), 'app', failed.name],
    ['stalled', e => e.text.includes('is stuck:'), 'app', failed.name],
    ['busy queue', e => e.text.includes('has been working for 30 minutes'), 'app', busy],
    ['ended', e => e.text.includes(`session ${ended} ended`), 'app', ended],
    ['exit', e => e.source === helperRecovery.EXIT_NOTICE, helperRecovery.EXIT_NOTICE],
    ['recovery', e => e.source === 'helper_recovery_notice', 'helper_recovery_notice', recovery],
    ['planning', e => e.planning?.result === 'planning-report', 'result'],
    ['result card', e => e._helper_card_id === 'worker-report', 'result'],
  ];
  for (const [label, matches, source, about] of expected) {
    const entry = queue.find(matches);
    assert.ok(entry, label);
    assert.equal(entry.source, source, label);
    assert.equal(entry.about, about, label);
    assert.equal(turnInput.isHelperReport(entry, thread), true, label);
  }
  const question = queue.find(entry => entry.text.includes('A helper question'));
  assert.ok(question);
  assert.equal(turnInput.isHelperReport(question, thread), false);
  const publicStarter = reportSessions.publicSession(thread.sessions.find(s => s.name === starter));
  assert.ok(publicStarter.queue.some(entry => entry.text.includes('has been working for 30 minutes')));
  assert.ok(publicStarter.queue.every(entry => !Object.hasOwn(entry, 'about')));
});

async function startReportLead(h, { hidden = false, project = false, capabilities = ['steer', 'report_steer', 'report_notice'] } = {}) {
  if (project) {
    await require('../app/settings.js').update(h.hub, settings => { settings.project_leads = 'on'; });
    await editReports(h, thread => { thread.project_lead = true; });
  }
  await addReportAgent(h, h.leadName, { capabilities });
  if (hidden) {
    await editReports(h, thread => h.hub.enqueue(thread, h.leadName, '[wc:from app] Background work', 'app'));
  } else {
    assert.equal((await postMessage(h.hub, h.threadId, 'Question for the lead', { client_id: 'original-lead-question' })).status, 202);
  }
  return waitFor(async () => {
    const target = await reportAgent(h, h.leadName);
    return target.active_completion_hold && target;
  }, { label: 'open lead turn' });
}

function leadReplyTranscript(h, write, reply, steer = null) {
  const timestamp = new Date().toISOString();
  const sessionId = `claude-${h.leadName}`;
  const rows = [
    { type: 'user', uuid: 'lead-input', timestamp, sessionId, entrypoint: 'sdk-cli', turnOrigin: 'sdk',
      rowSource: 'local', promptSource: 'sdk', message: { role: 'user', content: write.text } },
  ];
  if (steer) rows.push({
    type: 'attachment', uuid: 'lead-steer', timestamp, sessionId, entrypoint: 'sdk-cli',
    attachment: { type: 'queued_command', commandMode: 'prompt', hostsOwnTurn: true, delivery_id: steer.id, prompt: steer.text },
  });
  rows.push({ type: 'assistant', uuid: 'lead-answer', timestamp, sessionId,
    message: { role: 'assistant', content: [{ type: 'text', text: reply }] } });
  h.machineState.transcriptBySession.set(h.leadName, rows.map(row => JSON.stringify(row)).join('\n') + '\n');
}

for (const hidden of [false, true]) {
  test(`helper reports nudge the lead's ${hidden ? 'hidden' : 'visible'} turn without reserving a result or delaying delivery`, async t => {
    const h = await createIsolatedHarness({ queueRetryInterval: 60_000 });
    t.after(() => h.close());
    const worker = 'wc-t1-worker';
    await startReportLead(h, { hidden });
    if (hidden) {
      await postMessage(h.hub, h.threadId, 'Question in the hidden turn', { client_id: 'hidden-lead-question' });
      await waitFor(async () => {
        const lead = await reportAgent(h, h.leadName);
        return lead.reconciled_submit_ids?.length === 2;
      }, { label: 'direct user input accepted during hidden turn' });
    }
    const before = await reportAgent(h, h.leadName);
    await addReportAgent(h, worker);
    const beforeThread = await h.hub.thread(h.threadId);
    assert.equal(before.turn_visibility, hidden ? 'private' : 'public');
    assert.ok(beforeThread.follow_through.some(record => record.delivered_at && !record.shared));
    const [initial, steer] = reportWrites(h, h.leadName);
    const originalCount = hidden ? 2 : 1;
    const noticeGate = Promise.withResolvers();
    h.machineState.onNoticeHook = () => noticeGate.promise;
    try {
      await reportCard(h, worker, 'lead-report');
      await waitFor(() => h.machineState.reportNotices.length === 1, { label: 'lead report notice' });
      const after = await reportAgent(h, h.leadName);
      const [entry] = after.queue;
      assert.equal(entry.id, undefined);
      assert.equal(entry.submit_id, undefined);
      assert.equal(entry._lead_input, undefined);
      assert.deepEqual(h.machineState.reportNotices[0], { name: h.leadName, body: {
        account: after.account, session_instance: after.session_instance, pane_generation: after.pane_generation,
        turn_id: before.active_completion_hold.turn_id, key: 'card:lead-report',
      } });
      assert.deepEqual(reportTurnState(after), reportTurnState(before));
      assert.deepEqual((await h.hub.thread(h.threadId)).follow_through, beforeThread.follow_through);
      assert.equal(reportAttempts(h, h.leadName).length, originalCount);

      leadReplyTranscript(h, initial, 'Lead answered the original input.', steer);
      const chat = await h.hub.chat(h.threadId);
      assert.ok(chat.items.some(item => item.type === 'assistant' && item.text === 'Lead answered the original input.'));
      await endReportTurn(h, h.leadName, 'lead-end');
      const sent = await waitFor(async () => {
        const thread = await h.hub.thread(h.threadId);
        return thread.sent.find(item => item.source === 'result');
      }, { label: 'ordinary report during the slow nudge' });
      assert.ok(sent.queue_id);
      assert.equal(reportWrites(h, h.leadName).length, originalCount + 1);
      const [body] = reportAttempts(h, h.leadName).slice(originalCount);
      assert.equal(body.intent, 'ordinary');
      assert.equal(body.report, undefined);
      assert.equal(reportWrites(h, h.leadName).at(-1).text, entry.text);
    } finally { noticeGate.resolve(); }
  });
}

async function createQuietNotice(h, helper, starter) {
  h.hub.quietGraceMs = 0;
  await editReports(h, thread => {
    const child = thread.sessions.find(s => s.name === helper);
    child.owes_reply = true;
    reportQuiet.arm(h.hub, child);
  });
  await reportQuiet.checkQuiet(h.hub);
  const reminded = await reportAgent(h, helper);
  assert.equal(reminded.quiet_stage, 1);
  assert.equal(reminded.turn_ended, false);
  await endReportTurn(h, helper, 'quiet-reminder-ended');
  await reportQuiet.checkQuiet(h.hub);
  return (await reportAgent(h, starter)).queue.find(entry => entry.quiet === 'starter');
}

test('helper reports skip a quiet-starter notice and nudge for the result behind it', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60_000 });
  t.after(() => h.close());
  await startReportLead(h);
  await addReportAgent(h, 'wc-t1-quiet');
  await addReportAgent(h, 'wc-t1-done');
  const quiet = await createQuietNotice(h, 'wc-t1-quiet', h.leadName);
  assert.equal(quiet.about, 'wc-t1-quiet');
  await h.hub.retryQueues();
  assert.equal(h.machineState.reportNotices.length, 0);
  await reportCard(h, 'wc-t1-done', 'behind-quiet');
  await waitFor(() => h.machineState.reportNotices.length > 0, { label: 'first non-quiet report notice' });
  assert.ok(h.machineState.reportNotices.every(item => item.body.key === 'card:behind-quiet'));
  assert.deepEqual((await reportAgent(h, h.leadName)).queue.map(entry => entry.source), ['app', 'result']);
});

test('helper reports wait silently during a project lead follow-update turn', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60_000 });
  t.after(() => h.close());
  await require('../app/settings.js').update(h.hub, settings => { settings.project_leads = 'on'; });
  await addReportAgent(h, h.leadName, { capabilities: ['steer', 'report_notice'] });
  await editReports(h, async thread => {
    thread.project_lead = true;
    const lead = thread.sessions[0];
    const scope = { id: 'follow-submit', session_instance: lead.session_instance, pane_generation: lead.pane_generation, account: lead.account };
    await h.hub.enqueue(thread, lead.name, '[wc:follow-update follow-submit] News', 'follow_update', false, {
      save: false, deliver: false, onEnqueued: entry => {
        entry.submit_id = scope.id;
        entry._lead_input = { ...scope, protocol: 'enrolled', state: 'reserved' };
      },
    });
    const entry = lead.queue[0];
    await require('../app/project-follow-delivery.js').applyEnrolledResponse(h.hub, thread, lead, entry, { res: {
      ...scope, disposition: 'accepted', turn_id: 'follow-turn', follow_update: { state: 'consumed', turn_ended: false },
    } });
    h.machineState.statusBySession.get(lead.name).turn_id = 'follow-turn';
  });
  const lead = await reportAgent(h, h.leadName);
  assert.equal(lead._follow_update_turn.state, 'active');
  await addReportAgent(h, 'wc-t1-researcher', { role: 'researcher', capabilities: [], active: true });
  await endReportTurn(h, 'wc-t1-researcher', 'follow-research', { 'last-assistant-message': 'Research during follow.' });
  await h.hub.retryQueues();
  assert.equal(h.machineState.reportNotices.length, 0);
  assert.equal(reportAttempts(h, h.leadName).length, 0);
  const saved = await h.hub.thread(h.threadId);
  const held = saved.sessions[0];
  assert.equal(held.queue[0].source, 'result');
  assert.equal(turnInput.select(h.hub, saved, held, { canDeliver: reportSessions.canDeliver }), null);
});

test('helper reports preserve the project lead’s visible reply to an ordinary researcher result', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60_000 });
  t.after(() => h.close());
  await startReportLead(h, { project: true });
  await addReportAgent(h, 'wc-t1-researcher', { role: 'researcher', capabilities: [], active: true });
  await endReportTurn(h, 'wc-t1-researcher', 'research-finished', { 'last-assistant-message': 'Research finished.' });
  await waitFor(() => h.machineState.reportNotices.length === 1, { label: 'project lead notice' });
  assert.equal(reportAttempts(h, h.leadName).length, 1);
  await endReportTurn(h, h.leadName, 'project-lead-end');
  await waitFor(async () => (await reportAgent(h, h.leadName)).reconciled_submit_ids?.length === 2, { label: 'research delivery' });
  const result = reportAttempts(h, h.leadName)[1];
  assert.equal(result.intent, 'ordinary');
  assert.match(result.text, /Research finished\./);
  assert.doesNotMatch(result.text, /report notice/);
  leadReplyTranscript(h, result, 'Research summary for the user.');
  const chat = await h.hub.chat(h.threadId);
  assert.ok(chat.items.some(item => item.type === 'assistant' && item.text === 'Research summary for the user.'));
  assert.equal(chat.items.some(item => item.type === 'human' && item.text.includes('Research finished.')), false);
});

for (const arrivesAfterEnd of [false, true]) {
  test(`helper reports preserve the original completion ${arrivesAfterEnd ? 'on receipt replay after its event' : 'when carried by the submit reply'}`, async t => {
    const { h, starter, worker } = await reportFixture(t);
    const original = await reportAgent(h, starter);
    const completion = reportEnd(h, original, 'sublead-completion', { context_tokens: 2345 });
    const gate = Promise.withResolvers();
    h.machineState.onSubmitHook = async ({ name, body, st, receipts, send, res }) => {
      if (name !== starter) return false;
      if (arrivesAfterEnd) await gate.promise;
      st.turn_id = null;
      const receipt = { id: body.id, disposition: 'accepted', turn_id: body.turn_id,
        ...(arrivesAfterEnd ? { turn_state: 'active' } : { turn_state: 'ended', completion }),
      };
      receipts.set(body.id, receipt);
      if (arrivesAfterEnd) res.destroy();
      else send(200, receipt);
      return true;
    };
    let ended;
    try {
      await reportCard(h, worker, 'at-original-completion');
      if (arrivesAfterEnd) {
        await waitFor(() => reportAttempts(h, starter).length === 1, { label: 'held report submit' });
        await h.hub.event(completion);
        ended = await reportAgent(h, starter);
        assert.equal(ended.turn_ended, true);
        assert.equal(ended.active_completion_hold, undefined);
        assert.equal(ended.context_tokens, 2345);
        assert.ok(ended.quiet_check_at);
      }
    } finally { gate.resolve(); }
    const settled = await waitFor(async () => {
      if (arrivesAfterEnd) await h.hub.retryQueues();
      const current = await reportAgent(h, starter);
      return current.queue.length === 0 && current;
    }, { label: 'report settled without another turn' });
    assert.equal(settled.active_completion_hold, undefined);
    assert.equal(settled.turn_ended, true);
    assert.equal(settled.turn_started_at, original.turn_started_at);
    assert.equal(settled.turns.length, 1);
    assert.equal(settled.owes_reply, true);
    assert.ok(settled.quiet_check_at);
    assert.equal(settled.context_tokens, 2345);
    if (ended) assert.deepEqual(reportTurnState(settled), reportTurnState(ended));
    assert.equal((await h.hub.event(completion)).duplicate, true);
    assert.deepEqual(reportTurnState(await reportAgent(h, starter)), reportTurnState(settled));
  });
}

test('helper reports accepted in a different turn get ordinary delivery bookkeeping', async t => {
  const { h, starter, worker } = await reportFixture(t);
  const original = await reportAgent(h, starter);
  h.machineState.onSubmitHook = ({ name, body, st, send }) => {
    if (name !== starter) return false;
    st.turn_id = 'new-report-turn';
    send(200, { id: body.id, disposition: 'accepted', turn_id: st.turn_id, turn_state: 'active' });
    return true;
  };
  await reportCard(h, worker, 'new-turn-result');
  const current = await waitFor(async () => {
    const target = await reportAgent(h, starter);
    return target.queue.length === 0 && target;
  }, { label: 'ordinary bookkeeping for different turn' });
  assert.equal(reportAttempts(h, starter)[0].turn_id, original.active_completion_hold.turn_id);
  assert.equal(current.active_completion_hold.turn_id, 'new-report-turn');
  assert.notEqual(current.turn_started_at, original.turn_started_at);
  assert.equal(current.turns.length, 2);
});

test('helper reports settle a lost accepted reply by receipt without another submit', async t => {
  const { h, starter, worker } = await reportFixture(t);
  h.machineState.dropNextSubmitReply = true;
  await reportCard(h, worker, 'lost-report-reply');
  await waitFor(() => reportWrites(h, starter).length === 1, { label: 'accepted before losing reply' });
  await waitFor(async () => {
    await h.hub.retryQueues();
    return (await reportAgent(h, starter)).queue.length === 0;
  }, { label: 'receipt-only settlement' });
  assert.equal(reportAttempts(h, starter).length, 1);
  assert.equal((await h.hub.thread(h.threadId)).sent.filter(entry => entry.to === starter).length, 1);
});

test('helper reports leave an uncertain journal row reserved even after its turn ends', async t => {
  const { h, starter, worker } = await reportFixture(t);
  const before = await reportAgent(h, starter);
  h.machineState.onSubmitHook = ({ name, body, receipts, send }) => {
    if (name !== starter) return false;
    const receipt = { id: body.id, disposition: 'pending', recorded: true, current_turn_id: body.turn_id };
    receipts.set(body.id, receipt);
    send(200, receipt);
    return true;
  };
  await reportCard(h, worker, 'uncertain-report');
  await waitFor(async () => (await reportAgent(h, starter)).queue[0]?._lead_input?.state === 'pending',
    { label: 'uncertain receipt' });
  await endReportTurn(h, starter, 'ended-before-evidence');
  await h.hub.retryQueues();
  const [attempt] = reportAttempts(h, starter);
  assert.equal(reportAttempts(h, starter).length, 1);
  const waiting = await reportAgent(h, starter);
  assert.equal(waiting.queue[0].submit_id, attempt.id);
  assert.equal(waiting.delivery_error, undefined);
  h.machineState.receiptsBySession.get(starter).set(attempt.id, {
    id: attempt.id, disposition: 'accepted', turn_id: before.active_completion_hold.turn_id, turn_state: 'ended',
  });
  await h.hub.retryQueues();
  assert.equal(reportAttempts(h, starter).length, 1);
  assert.equal((await reportAgent(h, starter)).queue.length, 0);
});

function loseUnrecordedSubmit(h, name, { inReply = false } = {}) {
  let lost;
  const noRow = (st, id) => ({
    id, disposition: 'pending', recorded: false, current_turn_id: st.turn_id,
    account: st.account, session_instance: st.session_instance, pane_generation: st.pane_generation,
  });
  if (inReply) {
    h.machineState.onSubmitHook = ({ name: recipient, body, st, send }) => {
      if (recipient !== name || body.intent !== 'send_now' || lost) return false;
      lost = body;
      send(200, noRow(st, body.id));
      return true;
    };
  } else {
    const call = h.hub.call.bind(h.hub);
    const submitRoute = `/v1/lead-input/${encodeURIComponent(name)}/submit`;
    h.hub.call = async (...args) => {
      if (args[1] === submitRoute && args[2] === 'POST' && args[3]?.report && !lost) {
        lost = args[3];
        throw new Error('Fixture stopped before the machine call');
      }
      return call(...args);
    };
  }
  h.machineState.onReceiptHook = ({ name: recipient, id, st, receipts, send }) => {
    if (recipient !== name || id !== lost?.id || receipts.has(id)) return false;
    send(200, noRow(st, id));
    return true;
  };
  return () => lost;
}

function saveMachineTurnEnd(h, target, deliveryId) {
  const status = h.machineState.statusBySession.get(target.name);
  Object.assign(status, { turn_id: null, idle_boundary: `idle-${deliveryId}` });
  const hold = target.active_completion_hold;
  const receipts = h.machineState.receiptsBySession.get(target.name) || new Map();
  receipts.set(hold.submit_id, {
    id: hold.submit_id, disposition: 'accepted', turn_id: hold.turn_id, turn_state: 'ended',
    completion: reportEnd(h, target, deliveryId),
  });
  h.machineState.receiptsBySession.set(target.name, receipts);
}

for (const stillOpen of [true, false]) {
  test(`helper reports recover an unrecorded reservation after restart with the turn ${stillOpen ? 'open' : 'ended'}`, async t => {
    const { h, starter, worker } = await reportFixture(t);
    const lost = loseUnrecordedSubmit(h, starter);
    await reportCard(h, worker, 'before-runner');
    const attempt = await waitFor(lost, { label: 'saved submit omitted at the runner' });
    assert.equal((await reportAgent(h, starter)).queue[0].submit_id, attempt.id);
    await editReports(h, thread => h.hub.enqueue(thread, starter, '[wc:from app] later item', 'session', false, { save: false, deliver: false }));
    if (!stillOpen) saveMachineTurnEnd(h, await reportAgent(h, starter), 'ended-with-hub-down');
    await h.restartHub();
    // Startup may look up evidence but sends nothing.
    assert.equal(reportAttempts(h, starter).length, 0);
    await h.hub.retryQueues();
    const accepted = await waitFor(() => reportWrites(h, starter)[0], { label: 'recovered report write' });
    const next = reportAttempts(h, starter)[0];
    if (stillOpen) {
      assert.deepEqual(next, attempt);
    } else {
      assert.notEqual(next.id, attempt.id);
      assert.equal(next.intent, 'ordinary');
      assert.equal(next.turn_id, undefined);
      assert.equal(next.report, undefined);
    }
    assert.equal(accepted.text, attempt.text);
    await waitFor(async () => (await reportAgent(h, starter)).queue.length === 1, { label: 'report settled before the next input' });
    await endReportTurn(h, starter, 'accepted-report-turn-ended');
    await waitFor(() => reportWrites(h, starter).length === 2, { label: 'later input flows' });
    assert.equal(reportWrites(h, starter)[1].text, '[wc:from app] later item');
    assert.equal(reportAttempts(h, starter).length, 2);
  });
}

test('helper reports use the same missing-row rules as direct user input and respect project lead retirement', async t => {
  for (const mode of ['open', 'ended', 'retired']) await t.test(mode, async t => {
    const h = await createIsolatedHarness({ queueRetryInterval: 60_000 });
    t.after(() => h.close());
    const lead = await startReportLead(h, { project: mode === 'retired' });
    const lost = loseUnrecordedSubmit(h, h.leadName, { inReply: true });
    await postMessage(h.hub, h.threadId, 'Direct correction', { client_id: 'lost-correction' });
    const attempt = await waitFor(lost, { label: 'reserved direct correction without a journal row' });
    assert.equal(attempt.report, undefined);
    await waitFor(async () => (await reportAgent(h, h.leadName)).queue[0]?._lead_input?.state === 'mid_turn_unrecorded',
      { label: 'submit reply records live no-row evidence' });
    if (mode !== 'open') saveMachineTurnEnd(h, lead, 'lead-ended-at-machine');
    if (mode === 'retired') {
      const settings = require('../app/settings.js');
      const machine = await settings.canonicalMachine(h.hub, 'hub');
      await settings.update(h.hub, value => {
        value.project_lead_generations = [{ machine, path: h.repoDir, generation: 1, started_at: new Date().toISOString() }];
      });
    }
    await h.restartHub();
    assert.equal(reportAttempts(h, h.leadName).length, 2);
    await h.hub.retryQueues();
    if (mode === 'retired') {
      await assert.rejects(require('../app/project-lead.js').checkCurrent(h.hub, await h.hub.thread(h.threadId)), /retired/);
      assert.equal(reportAttempts(h, h.leadName).length, 2);
      assert.equal(reportWrites(h, h.leadName).length, 1);
      assert.equal((await reportAgent(h, h.leadName)).queue[0].submit_id, attempt.id);
    } else {
      const retried = await waitFor(() => reportAttempts(h, h.leadName)[2], { label: 'dispatched user correction' });
      if (mode === 'open') assert.deepEqual(retried, attempt);
      else {
        assert.notEqual(retried.id, attempt.id);
        assert.equal(retried.intent, 'ordinary');
        assert.equal(retried.turn_id, undefined);
      }
      assert.equal(retried.report, undefined);
      assert.equal(retried.text.split('\n')[0], 'Direct correction');
    }
  });
});

test('helper reports keep a recovery notice and custody after a no-effect join', async t => {
  const { h, starter, worker } = await reportFixture(t);
  h.machineState.onSubmitHook = ({ name, body, send }) => {
    if (name !== starter || body.intent !== 'send_now') return false;
    send(200, { id: body.id, disposition: 'no_effect', reason: 'input pending', session_instance: body.session_instance, pane_generation: body.pane_generation });
    return true;
  };
  await editReports(h, async thread => {
    const child = thread.sessions.find(s => s.name === worker);
    await h.hub.enqueue(thread, worker, 'recover this request', 'session', false, { save: false, deliver: false });
    child.live = false;
    child.status = 'ended';
    const roster = h.machineState.statusBySession.get(worker);
    roster.running = false;
    helperRecovery.capture(thread, child, helperRecovery.rosterProof(child, roster));
    await helperRecovery.reconcile(h.hub, thread);
  });
  const before = (await reportAgent(h, worker))._helper_recovery;
  assert.deepEqual(before.owner.name, starter);
  await h.hub.retryQueues();
  const [attempt] = reportAttempts(h, starter);
  assert.equal(attempt.report, true);
  assert.equal(attempt.kind, 'helper_recovery_notice');
  const current = await reportAgent(h, starter);
  assert.equal(current.queue[0].id, before.notices[0].id);
  assert.equal(current.queue[0].submit_id, undefined);
  assert.equal(current.delivery_error, undefined);
  assert.deepEqual((await reportAgent(h, worker))._helper_recovery, before);
  await endReportTurn(h, starter, 'after-recovery-refusal');
  await waitFor(async () => (await reportAgent(h, worker))._helper_recovery.notices[0].state === 'accepted',
    { label: 'recovery notice accepted by ordinary delivery' });
  assert.equal(reportAttempts(h, starter)[1].report, undefined);
  assert.equal(reportWrites(h, starter).length, 1);
});

for (const accepted of [true, false]) {
  test(`helper reports reconcile a quiet notice withdrawn while its join is ${accepted ? 'accepted' : 'refused'}`, async t => {
    const { h, starter, worker } = await reportFixture(t);
    const gate = Promise.withResolvers();
    h.machineState.onSubmitHook = async ({ name, body, st, send }) => {
      if (name !== starter || body.kind !== 'app') return false;
      await gate.promise;
      send(200, { id: body.id, session_instance: body.session_instance, pane_generation: body.pane_generation, account: body.account,
        ...(accepted ? { disposition: 'accepted', turn_id: st.turn_id, turn_state: 'active' } : { disposition: 'no_effect', reason: 'input pending' }),
      });
      return true;
    };
    let attempt;
    try {
      await createQuietNotice(h, worker, starter);
      attempt = await waitFor(() => reportAttempts(h, starter)[0], { label: 'quiet report in flight' });
      await reportCard(h, worker, 'finished-while-quiet-notice-pending');
      const held = await reportAgent(h, starter);
      assert.equal(held.queue[0].quiet, 'starter');
      assert.equal(held.queue[0].submit_id, attempt.id);
    } finally { gate.resolve(); }
    await waitFor(async () => {
      await h.hub.retryQueues();
      return (await reportAgent(h, starter)).queue.length === 0;
    }, { label: 'quiet reservation and later result settled' });
    const saved = await h.hub.thread(h.threadId);
    assert.equal(saved.sent.some(entry => entry.submit_id === attempt.id), accepted);
    assert.equal(Boolean(saved.sessions.find(s => s.name === worker).quiet_starter_at), accepted);
    assert.equal(reportAttempts(h, starter).filter(body => body.kind === 'app').length, 1);
    assert.equal((await reportAgent(h, starter)).delivery_error, undefined);
  });
}

for (const capabilities of [[], ['report_notice']]) {
  test(`helper reports ${capabilities.length ? 'nudge a native non-lead without report steering' : 'wait for ordinary delivery on an older native launch'}`, async t => {
    const { h, starter, worker } = await reportFixture(t, capabilities);
    await reportCard(h, worker, 'mixed-version-report');
    if (capabilities.length) {
      await waitFor(() => h.machineState.reportNotices.length === 1, { label: 'notice-only capabilities' });
    } else {
      await h.hub.retryQueues();
      assert.equal(h.machineState.reportNotices.length, 0);
    }
    assert.equal(reportAttempts(h, starter).length, 0);
    assert.equal((await reportAgent(h, starter)).queue[0]._helper_card_id, 'mixed-version-report');
    await endReportTurn(h, starter, 'mixed-version-turn-close');
    await waitFor(() => reportWrites(h, starter).length === 1, { label: 'ordinary native delivery' });
    assert.equal(reportAttempts(h, starter)[0].intent, 'ordinary');
    assert.equal(reportAttempts(h, starter)[0].report, undefined);
  });
}

test('helper reports wait for a terminal sub-lead turn to end and deliver the original text once', async t => {
  const { h, starter, worker } = await reportFixture(t, null);
  await reportCard(h, worker, 'terminal-report');
  await h.hub.retryQueues();
  assert.equal(reportAttempts(h, starter).length, 0);
  assert.equal(reportWrites(h, starter).length, 0);
  assert.equal(h.machineState.reportNotices.length, 0);
  const pending = (await reportAgent(h, starter)).queue[0];
  assert.equal(pending.id, undefined);
  await endReportTurn(h, starter, 'terminal-turn-close');
  await waitFor(() => reportWrites(h, starter).length === 1, { label: 'ordinary terminal delivery' });
  assert.equal(reportWrites(h, starter)[0].text, pending.text);
  assert.equal(reportWrites(h, starter)[0].route, 'legacy');
  assert.equal(h.machineState.reportNotices.length, 0);
});

test('helper reports neither join nor nudge while compaction, a permission, or an open prompt holds the queue', async t => {
  for (const hold of ['compaction', 'permission', 'prompt']) await t.test(hold, async t => {
    const { h, starter, worker } = await reportFixture(t);
    await addReportAgent(h, h.leadName, { capabilities: ['steer', 'report_steer', 'report_notice'], active: true });
    const leadWorker = 'wc-t1-lead-worker';
    await addReportAgent(h, leadWorker);
    for (const name of [starter, h.leadName]) {
      const target = await reportAgent(h, name);
      if (hold === 'permission') {
        const response = await h.hub.event(reportEnd(h, target, `permission-${name}`, {
          type: 'prompt', notification_type: 'permission_prompt', prompt_id: `permission-${name}`, epoch: 1,
          enrollment_id: target._lead_input_enrollment.id, turn_id: target.active_completion_hold.turn_id, action: 'Allow once',
        }));
        assert.equal(response.applied, true);
      } else if (hold === 'prompt') {
        // The screen verdict only sets a hold if a queue exists.
        await editReports(h, thread => h.hub.enqueue(thread, name, '[wc:from app] prior queued input', 'session', false, { save: false, deliver: false }));
        await h.hub.event(reportEnd(h, target, `prompt-${name}`, {
          type: 'idle-blocked', reason: 'prompt', sampled_at: new Date().toISOString(),
        }));
        assert.equal((await reportAgent(h, name)).prompt_hold.reason, 'prompt');
      } else {
        // Same persisted hold the hub records on a 409 "session is compacting".
        await editReports(h, thread => {
          const hld = thread.sessions.find(s => s.name === name);
          hld.compacting = true;
          hld.compacting_since = new Date().toISOString();
        });
      }
    }
    await reportCard(h, worker, `sublead-${hold}`);
    await reportCard(h, leadWorker, `lead-${hold}`);
    await h.hub.retryQueues();
    assert.equal(reportAttempts(h, starter).length, 0);
    assert.equal(reportAttempts(h, h.leadName).length, 0);
    assert.equal(h.machineState.reportNotices.length, 0);
    const thread = await h.hub.thread(h.threadId);
    for (const name of [starter, h.leadName]) {
      const target = thread.sessions.find(s => s.name === name);
      assert.ok(target.queue.some(entry => entry.source === 'result'));
      assert.equal(turnInput.select(h.hub, thread, target, { canDeliver: reportSessions.canDeliver }), null);
    }
  });
});

test('helper reports clear an older machine’s invalid steering target without a delivery error', async t => {
  const { h, starter, worker } = await reportFixture(t);
  h.machineState.onSubmitHook = ({ name, body, send }) => {
    if (name !== starter || body.intent !== 'send_now') return false;
    send(409, { error: 'invalid steering target' });
    return true;
  };
  await reportCard(h, worker, 'older-machine-report');
  await waitFor(async () => {
    if (!reportAttempts(h, starter).length) return false;
    return !(await reportAgent(h, starter)).queue[0]?.submit_id;
  }, { label: 'no-effect reservation released' });
  assert.equal((await reportAgent(h, starter)).delivery_error, undefined);
  await endReportTurn(h, starter, 'old-machine-turn-end');
  await waitFor(() => reportWrites(h, starter).length === 1, { label: 'report after older-machine refusal' });
  assert.deepEqual(reportAttempts(h, starter).map(body => body.intent), ['send_now', 'ordinary']);
});

for (const reason of ['handoff', 'usage', 'authentication']) test('a late native ' + reason + ' failure pauses only its own launch and holds the next queued message', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  t.after(() => h.close());
  await h.hub.withThread(h.threadId, async () => {
    const thread = await h.hub.thread(h.threadId);
    Object.assign(thread.sessions[0], { transport: 'native', native_runtime: { version: 1, capabilities: ['steer'] } });
    await h.hub.save(thread);
  });
  const lead = async () => (await h.hub.thread(h.threadId)).sessions[0];
  await postMessage(h.hub, h.threadId, 'begin', { client_id: 'begin' });
  const hold = await waitFor(async () => (await lead()).active_completion_hold);
  const queued = await postMessage(h.hub, h.threadId, 'next', { client_id: 'next', intent: 'next' });
  const failed = { thread_id: h.threadId, session: h.leadName, type: 'turn-failed', native_outcome: 'failed',
    ...(reason === 'handoff' ? { native_context_failed: true } : reason === 'authentication' ? { native_auth_failed: true } : { native_limit: true }), session_instance: hold.session_instance, pane_generation: hold.pane_generation,
    receipt_turn_id: hold.turn_id, account: (await lead()).account, delivery_id: 'native-limit' };
  await h.hub.event({ ...failed, delivery_id: 'old-instance', session_instance: 'stale' });
  await h.hub.event({ ...failed, delivery_id: 'old-turn', receipt_turn_id: 'stale' });
  assert.ok(!(await lead()).native_limit);
  await h.hub.event(failed);
  const held = await lead();
  assert.equal(!!held.native_limit?.authentication, reason === 'authentication');
  if (reason === 'handoff') {
    assert.ok(held.native_limit?.context);
    assert.equal(held.native_limit.key, undefined);
  } else assert.ok(held.native_limit?.key);
  assert.equal(held.active_completion_hold, undefined);
  await h.hub.event(failed);
  assert.deepEqual((await lead()).native_limit, held.native_limit);
  await assert.rejects(h.hub.sendNow(h.threadId, queued.body.at), { status: 409 });
  assert.deepEqual((await lead()).queue.map(entry => entry.text), ['next']);
  assert.equal(h.machineState.terminalWrites.length, 1);
});

test('a build limit follows the admitted native coordinator and clears on success', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  t.after(() => h.close());
  const name = 'wc-coordinator';
  await h.hub.withThread(h.threadId, async () => {
    const thread = await h.hub.thread(h.threadId);
    thread.sessions.push({ name, role: 'sub-lead', started_by: h.leadName, status: 'ready', live: true,
      thread_id: thread.id, session_instance: 'instance', pane_generation: 1, account: 'default-claude',
      comparison_build: { mode: 'comparison', run_id: 'run', approval_id: 'approved' }, transport: 'native',
      queue: [], turn_ended: false, launch_confirmed: true,
      active_completion_hold: { session_instance: 'instance', pane_generation: 1, turn_id: 'first' } });
    await h.hub.save(thread);
  });
  const held = async () => (await h.hub.thread(h.threadId)).sessions.find(s => s.name === name)._native_build_limit;
  const failed = { thread_id: h.threadId, session: name, type: 'turn-failed', native_outcome: 'failed',
    session_instance: 'instance', pane_generation: 1, account: 'default-claude', receipt_turn_id: 'first',
    native_limit: true, error: 'The provider reported a usage limit', delivery_id: 'build-limit' };
  await h.hub.event({ ...failed, account: 'other', delivery_id: 'stale-build-limit' });
  assert.equal(await held(), undefined);
  await h.hub.event(failed);
  assert.equal(await held(), 'default-claude');
  await h.hub.event({ ...failed, type: 'turn-ended', native_outcome: 'completed', native_limit: false,
    receipt_turn_id: 'second', delivery_id: 'build-success' });
  assert.equal(await held(), undefined);
});

test('special messages stay on the held restart target with a durable receipt', { timeout: 20000 }, async t => {
  for (const kind of ['assistant', 'project_lead']) await t.test(kind, async t => {
    const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
    t.after(() => h.close());
    await require('../app/settings.js').update(h.hub, value => { value.assistant = 'on'; value.project_leads = 'on'; });
    const thread = await h.hub.thread(h.threadId);
    thread[kind] = true;
    thread.sessions[0].live = false;
    thread._live_restart = { state: 'pending', expected_lead: h.leadName, attempt_id: 'attempt' };
    await h.hub.save(thread);
    const first = await postMessage(h.hub, h.threadId, 'held input', { client_id: 'held', intent: 'next' });
    assert.equal(first.status, 202);
    assert.deepEqual(await postMessage(h.hub, h.threadId, 'held input', { client_id: 'held', intent: 'next' }), first);
    let saved = await h.hub.thread(h.threadId);
    assert.equal(saved.sessions.length, 1);
    assert.equal(saved.sessions[0].queue.length, 1);
    assert.equal(saved.sessions[0].queue[0].id, first.body.id);
    assert.equal(saved.sessions[0].queue[0].delivery_intent, 'next');
    assert.equal(h.machineState.terminalWrites.length, 0);
    delete saved._live_restart;
    saved.sessions[0].live = true;
    await h.hub.save(saved);
    await h.hub.retryQueues();
    await waitFor(() => h.machineState.terminalWrites.length === 1, { label: 'held message delivery' });
    assert.equal(h.machineState.terminalWrites[0].text.includes('held input'), true);
    assert.deepEqual(await postMessage(h.hub, h.threadId, 'held input', { client_id: 'held', intent: 'next' }), first);
  });
});

test('held project lead message rechecks removal inside the dispatch gate before saving a receipt', { timeout: 20000 }, async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  t.after(() => h.close());
  const settings = require('../app/settings.js');
  await settings.update(h.hub, value => { value.project_leads = 'on'; });
  const thread = await h.hub.thread(h.threadId);
  thread.project_lead = true;
  thread.sessions[0].live = false;
  thread._live_restart = { state: 'pending', expected_lead: h.leadName, attempt_id: 'attempt' };
  await h.hub.save(thread);

  const projectKey = settings.projectKey(await settings.canonicalMachine(h.hub, thread.machine), thread.project);
  const withProjectDispatch = h.hub.withProjectDispatch.bind(h.hub);
  const dispatches = [];
  h.hub.withProjectDispatch = (key, operation) => withProjectDispatch(key, () => {
    dispatches.push(key);
    // Model removal publishing its marker after the early route guard passed.
    h.hub.removingProjects.add(key);
    return operation();
  });

  await assert.rejects(
    postMessage(h.hub, h.threadId, 'held input during removal', { client_id: 'held-removal' }),
    { status: 409, message: 'This project is being removed' },
  );
  assert.deepEqual(dispatches, [projectKey]);
  const saved = await h.hub.thread(h.threadId);
  assert.deepEqual(saved._user_receipts, thread._user_receipts);
  assert.deepEqual(saved.sessions[0].queue, thread.sessions[0].queue);
});

test('settled old special card answers transfer once, accepted answers never transfer', { timeout: 20000 }, async t => {
  for (const disposition of ['unsent', 'no_effect', 'accepted']) await t.test(disposition, async t => {
    const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
    t.after(() => h.close());
    const thread = await h.hub.thread(h.threadId);
    thread.assistant = true;
    thread.cards = [{ id: 'answer', kind: 'question', question: 'Pick one', answered_action: 'answer', answered_value: 'yes' }, { id: 'open', kind: 'needs', body: 'Still open' }];
    const old = thread.sessions[0];
    old.live = false;
    const entry = { id: 'card-entry', at: new Date().toISOString(), source: 'card', text: '[card answer] yes', submit_id: 'submit-card', _lead_input: { id: 'submit-card', protocol: 'enrolled', state: 'reserved', text: '[card answer] yes' } };
    old.queue = [entry];
    const next = { ...old, name: 'replacement', live: true, queue: [], session_instance: 'inst-replacement-1' };
    thread.sessions.push(next);
    thread.queues = { [old.name]: old.queue, [next.name]: next.queue };
    h.machineState.receiptsBySession.set(old.name, new Map([['submit-card', disposition === 'accepted' ? { disposition, turn_id: 'turn-card', turn_state: 'ended' } : { disposition }]]));
    await h.hub.save(thread);
    const sessions = require('../app/sessions.js');
    await sessions.reconcileLeadThread(h.hub, thread);
    await sessions.reconcileLeadThread(h.hub, thread);
    const transferred = next.queue.filter(item => item.id === entry.id);
    assert.equal(transferred.length, disposition === 'accepted' ? 0 : 1);
    if (transferred.length) assert.match(transferred[0].text, /decision:.*Pick one/);
    assert.equal(thread.cards.find(card => card.id === 'open').answered, undefined);
  });
});

test('late native card receipts settle on the old launch before replacement delivery', { timeout: 20000 }, async t => {
  const { Readable } = require('node:stream');
  const { MachineService } = require('../../machine/service.js');
  const { Journal } = require('../../machine/lib/native/journal');
  const { Runtime } = require('../../machine/lib/native/protocol');
  const sessions = require('../app/sessions.js');
  for (const outcome of ['refused', 'accepted', 'uncertain', 'unknown']) await t.test(outcome, async t => {
    const root = makeTempSync('late-native-card-');
    const hub = new Hub({ stateDir: path.join(root, 'hub'), queueRetryInterval: 60000 });
    t.after(() => hub.close());
    const old = { name: 'wc-t1-lead', role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude',
      live: false, status: 'stopped', transport: 'native', session_instance: 'inst-original', pane_generation: 1 };
    const submitId = 'old-card-submit';
    const answer = '[card answer] answered: yes';
    const scope = { session_instance: old.session_instance, pane_generation: old.pane_generation };
    const entry = { id: 'card-entry', at: new Date().toISOString(), source: 'card', text: answer, submit_id: submitId,
      _lead_input: { ...scope, id: submitId, session: old.name, protocol: 'enrolled', state: 'reserved', text: answer } };
    old.queue = [entry];
    const next = { ...old, name: 'replacement', live: true, ready: true, turn_ended: true,
      status: 'ready', transport: 'tmux', queue: [], session_instance: 'inst-replacement' };
    const thread = { id: 't1', machine: 'hub', assistant: true, active_lead: next.name, sent: [],
      cards: [{ id: 'answer', kind: 'question', question: 'Pick one', answered_action: 'answer', answered_value: 'yes' }],
      sessions: [old, next], queues: { [old.name]: old.queue, [next.name]: next.queue } };

    // Route old receipt requests to the real machine, with a disconnected owner
    // recovering what the original Runtime persisted before it stopped.
    const directory = fs.mkdtempSync(path.join(root, 'old-native-'));
    const launch = { version: 1, name: old.name, instance: scope.session_instance, generation: scope.pane_generation };
    const journal = new Journal(directory, launch);
    t.after(() => journal.close());
    const runtime = new Runtime(journal, { capabilities: ['submit'], encode: value => value }, () => {});
    runtime.observe({ type: 'ready', conversation: 'old-native' });
    if (outcome !== 'unknown') runtime.command({ op: 'submit', id: submitId, text: answer });
    const machine = new MachineService({ stateDir: directory });
    const secret = 'fixture-machine-secret';
    machine.config.secret_file = path.join(directory, 'secret');
    fs.writeFileSync(machine.config.secret_file, secret);
    machine.nativeOwners.owners.set(old.name, {
      launch, directory, thread: thread.id, account: old.account, socket: path.join(directory, 'disconnected'),
    });
    machine.sessions[old.name] = { ...old, thread_id: thread.id };
    const writes = [];
    const oldReceipts = `/v1/lead-input/${old.name}/receipts/`;
    const nextInput = `/v1/lead-input/${next.name}`;
    hub.call = async (_machine, route, method, body) => {
      if (route.startsWith(oldReceipts)) {
        const request = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
        Object.assign(request, { url: route, method, headers: { 'x-wheelchair-machine-secret': secret } });
        let status, result;
        await machine.handle(request, {
          writeHead(code) { status = code; },
          end(data) { result = JSON.parse(data); },
        });
        if (status !== 200) throw Object.assign(new Error(result.error), { status });
        return result;
      }
      if (route === nextInput) return { protocol: 1, enrolled: true, enrollment_id: next.session_instance,
        session_instance: next.session_instance, pane_generation: next.pane_generation, account: next.account, idle_boundary: 'idle' };
      if (route === nextInput + '/submit' && method === 'POST') {
        writes.push(body);
        return { disposition: 'accepted', turn_id: 'replacement-turn', turn_state: 'active' };
      }
      throw Object.assign(new Error('not found'), { status: 404 });
    };
    await hub.save(thread);
    await sessions.reconcileLeadThread(hub, thread);
    assert.deepEqual(old.queue.map(item => item.submit_id), [submitId]);
    assert.equal(next.queue.length, 0);

    if (outcome === 'accepted') runtime.observe({ type: 'started', turn: 'old-turn' });
    if (outcome === 'refused' || outcome === 'accepted') {
      runtime.observe({ type: 'receipt', submit: submitId, outcome, ...(outcome === 'accepted' ? { turn: 'old-turn' } : {}) });
    }
    if (outcome === 'accepted') runtime.observe({ type: 'settled', turn: 'old-turn', status: 'completed' });
    journal.append('stopped');
    await sessions.reconcileLeadThread(hub, thread);
    await sessions.reconcileLeadThread(hub, thread);
    // A stopped runner with no journal record for the ID never received it, so it is unsent.
    const migrates = outcome === 'refused' || outcome === 'unknown';
    const unresolved = outcome === 'uncertain';
    assert.equal(leadInput.hasUnresolvedOtherLead(thread, next.name), unresolved);
    assert.deepEqual(old.queue.map(item => item.submit_id), unresolved ? [submitId] : []);
    assert.deepEqual(next.queue.map(item => item.id), migrates ? [entry.id] : []);
    assert.deepEqual(thread.sent.map(item => [item.to, item.submit_id]),
      outcome === 'accepted' ? [[old.name, submitId]] : []);
    if (migrates) {
      assert.equal(next.queue[0].submit_id, undefined);
      assert.match(next.queue[0].text, /decision:.*Pick one/);
    }
    await hub.save(thread);
    await hub.retryQueues();
    await hub.retryQueues();
    assert.equal(writes.length, migrates ? 1 : 0);
    if (migrates) {
      assert.notEqual(writes[0].id, submitId);
      assert.match(writes[0].text, /answered: yes/);
    }
  });
});

test('pending restart takes precedence over uncertain project follow recovery', { timeout: 20000 }, async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60000 });
  t.after(() => h.close());
  await require('../app/settings.js').update(h.hub, value => { value.project_leads = 'on'; });
  const thread = await h.hub.thread(h.threadId);
  thread.project_lead = true;
  thread.sessions[0].live = false;
  thread.sessions[0].queue.push({ id: 'follow', source: 'follow_update', submit_id: 'uncertain', text: 'update' });
  thread.sessions.push({ name: 'replacement', role: 'lead', live: false, queue: [] });
  thread._live_restart = { state: 'pending', expected_lead: h.leadName, replacement_name: 'replacement', attempt_id: 'attempt' };
  await h.hub.save(thread);
  const first = await postMessage(h.hub, h.threadId, 'hold despite follow', { client_id: 'follow-hold' });
  assert.equal(first.status, 202);
  assert.deepEqual(await postMessage(h.hub, h.threadId, 'hold despite follow', { client_id: 'follow-hold' }), first);
  const saved = await h.hub.thread(h.threadId);
  assert.equal(saved.sessions[0].queue.length, 1);
  assert.equal(saved.sessions[1].queue[0].id, first.body.id);
  assert.equal(h.machineState.terminalWrites.length, 0);
  assert.equal(h.machineState.legacySubmits.length, 0);
});

test('a refused report waits for the turn to end despite queue retries', async t => {
  const { h, starter, worker } = await reportFixture(t);
  h.machineState.onSubmitHook = ({ name, body, send }) => {
    if (name !== starter || body.intent !== 'send_now') return false;
    send(200, { id: body.id, disposition: 'no_effect' });
    return true;
  };
  await reportCard(h, worker, 'refused-report');
  await waitFor(async () => (await reportAgent(h, starter)).queue[0]?.report_refused_turn, { timeoutMs: 900, label: 'refusal saved' });
  for (let i = 0; i < 3; i++) await h.hub.retryQueues();
  assert.equal(reportAttempts(h, starter).length, 1);
  await endReportTurn(h, starter, 'refused-turn-ended');
  await waitFor(() => reportWrites(h, starter).length === 1, { timeoutMs: 900, label: 'ordinary report' });
  assert.deepEqual(reportAttempts(h, starter).map(x => x.intent), ['send_now', 'ordinary']);
  assert.doesNotMatch(reportWrites(h, starter)[0].text, /^You may already have seen this report\./);
});

test('an uncertain report is replaced after its ended receipt survives a hub restart', async t => {
  const { h, starter, worker } = await reportFixture(t);
  h.machineState.onSubmitHook = ({ name, body, receipts, send }) => {
    if (name !== starter || body.intent !== 'send_now') return false;
    receipts.set(body.id, { id: body.id, disposition: 'pending' });
    send(200, { id: body.id, disposition: 'pending' });
    return true;
  };
  await reportCard(h, worker, 'uncertain-replay');
  const old = await waitFor(() => reportAttempts(h, starter)[0], { timeoutMs: 900, label: 'uncertain submit' });
  await waitFor(async () => (await reportAgent(h, starter)).queue[0]?._lead_input?.state === 'pending', { timeoutMs: 900, label: 'reservation saved' });
  await h.restartHub();
  await endReportTurn(h, starter, 'uncertain-turn-ended');
  h.machineState.receiptsBySession.get(starter).set(old.id, { id: old.id, disposition: 'pending', uncertain: true, turn_state: 'ended' });
  await h.hub.retryQueues();
  await waitFor(() => reportWrites(h, starter).length === 1, { timeoutMs: 900, label: 'replayed report' });
  const replay = reportAttempts(h, starter).at(-1);
  assert.notEqual(replay.id, old.id);
  assert.match(replay.text, /^You may already have seen this report\./);
  assert.equal(replay.intent, 'ordinary');
  assert.equal(reportAttempts(h, starter).filter(x => x.id === old.id).length, 1);
});

test('a Kimi unanswered report crosses the real runner receipt and the hub queue', async t => {
  const { launch, call } = require('../../machine/lib/native/runner');
  const nativeLead = require('../../machine/lib/native/lead');
  const { h, starter, worker } = await reportFixture(t, ['report_steer']);
  const root = path.join(h.root, 'kimi-runner');
  fs.mkdirSync(root);
  const executable = path.join(root, 'kimi');
  fs.writeFileSync(executable, `#!${process.execPath}\nconst fs = require('node:fs');\nconst send = x => console.log(JSON.stringify(x));\nlet prompts = 0;\nrequire('node:readline').createInterface({ input: process.stdin }).on('line', line => {\n const p = JSON.parse(line);\n if (p.method === 'initialize') send({id:p.id,result:{protocolVersion:1,_meta:{steering:{supported:true}}}});\n if (p.method === 'session/new') send({id:p.id,result:{sessionId:'sid'}});\n if (p.method === 'session/prompt') {\n  fs.appendFileSync('inputs', JSON.stringify(p.params.prompt[0].text)+'\\n');\n  send({method:'session/update',params:{sessionId:'sid',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'working'}}}});\n  if (++prompts === 1) { const timer = setInterval(() => { if (fs.existsSync('finish')) { clearInterval(timer); send({id:p.id,result:{stopReason:'end_turn'}}); } }, 20); }\n  else send({id:p.id,result:{stopReason:'end_turn'}});\n }\n if (p.method === '_session/steering') fs.writeFileSync('steered','yes');\n});\n`, { mode: 0o700 });
  const initial = await reportAgent(h, starter);
  const config = { version: 1, name: starter, instance: initial.session_instance, generation: initial.pane_generation,
    thread: h.threadId, account: initial.account, cwd: root, cli: 'kimi', executable, env: { PATH: process.env.PATH },
    versionString: '2.11.0', sandbox: 'read-only' };
  const handle = launch(root, config);
  t.after(async () => { await call(handle, { op: 'stop' }).catch(() => {}); });
  const status = await waitFor(async () => { const s = await call(handle, { op: 'inspect' }).catch(() => null); return s?.work === 'idle' && s; }, { timeoutMs: 900, label: 'Kimi ready' });
  assert.ok(status.capabilities.includes('report_steer'));
  await call(handle, { op: 'submit', id: 'initial-input', text: 'initial' });
  const running = await waitFor(async () => { const s = await call(handle, { op: 'inspect' }); return s.work === 'active' && s; }, { timeoutMs: 900, label: 'Kimi turn' });
  await editReports(h, thread => {
    const target = thread.sessions.find(s => s.name === starter);
    target.active_completion_hold.turn_id = running.turn;
    h.machineState.statusBySession.get(starter).turn_id = running.turn;
  });
  const owners = { command: (_launch, command) => call(handle, command) };
  const originalCall = h.hub.call.bind(h.hub);
  const base = `/v1/lead-input/${encodeURIComponent(starter)}`;
  const attempts = [];
  h.hub.call = async (...args) => {
    if (args[1] === base + '/submit' && args[2] === 'POST') {
      attempts.push(args[3]);
      return nativeLead.submit(owners, handle, args[3], 25);
    }
    if (args[1].startsWith(base + '/receipts/') && args[2] === 'GET') {
      return nativeLead.receipt(owners, handle, decodeURIComponent(args[1].slice((base + '/receipts/').length)));
    }
    return originalCall(...args);
  };
  await reportCard(h, worker, 'real-kimi-uncertain');
  await waitFor(() => fs.existsSync(path.join(root, 'steered')), { timeoutMs: 900, label: 'steering request' });
  await waitFor(async () => (await reportAgent(h, starter)).queue[0]?._lead_input?.state === 'pending', { timeoutMs: 900, label: 'uncertain reservation' });
  fs.writeFileSync(path.join(root, 'finish'), 'yes');
  await waitFor(async () => (await call(handle, { op: 'inspect' })).work === 'settled', { timeoutMs: 900, label: 'Kimi turn ended' });
  await endReportTurn(h, starter, 'kimi-turn-ended');
  await h.hub.retryQueues();
  await waitFor(() => attempts.length >= 2, { timeoutMs: 900, label: 'report replay' });
  assert.notEqual(attempts[0].id, attempts[1].id);
  assert.match(attempts[1].text, /^You may already have seen this report\./);
  await waitFor(async () => (await reportAgent(h, starter)).queue.length === 0, { timeoutMs: 900, label: 'report accepted' });
  await endReportTurn(h, starter, 'kimi-replay-ended');
  await editReports(h, thread => h.hub.enqueue(thread, starter, 'unrelated next prompt', 'session', false, { save: false, deliver: false }));
  await h.hub.retryQueues();
  await waitFor(() => attempts.length === 3, { timeoutMs: 900, label: 'next prompt' });
  const inputs = fs.readFileSync(path.join(root, 'inputs'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(inputs.length, 3);
  assert.equal(inputs[2], 'unrelated next prompt');
});

test('an uncertain lead user message remains reserved after its turn ends', async t => {
  const h = await createIsolatedHarness({ queueRetryInterval: 60_000 });
  t.after(() => h.close());
  await startReportLead(h);
  h.machineState.onSubmitHook = ({ name, body, receipts, send }) => {
    if (name !== h.leadName || body.intent !== 'send_now') return false;
    receipts.set(body.id, { id: body.id, disposition: 'pending', uncertain: true, turn_state: 'ended' });
    send(200, { id: body.id, disposition: 'pending', uncertain: true, turn_state: 'ended' });
    return true;
  };
  await postMessage(h.hub, h.threadId, 'User correction', { client_id: 'uncertain-user' });
  const attempt = await waitFor(() => reportAttempts(h, h.leadName).find(x => x.intent === 'send_now'), { timeoutMs: 900, label: 'user steering' });
  await endReportTurn(h, h.leadName, 'uncertain-user-end');
  await h.hub.retryQueues();
  const entry = (await reportAgent(h, h.leadName)).queue.find(x => x.submit_id === attempt.id);
  assert.ok(entry);
  assert.equal(entry.text, 'User correction');
  assert.equal(reportAttempts(h, h.leadName).filter(x => x.id === attempt.id).length, 1);
});

test('a report queued as the turn ends uses the ordinary route once', async t => {
  const { h, starter, worker } = await reportFixture(t);
  await endReportTurn(h, starter, 'turn-ended-before-report');
  const ended = await h.hub.thread(h.threadId);
  const target = ended.sessions.find(s => s.name === starter);
  target.queue.push({ source: 'result', text: 'report' });
  assert.equal(turnInput.select(h.hub, ended, target, { canDeliver: () => true, inFlight: false }), null);
  await reportCard(h, worker, 'at-turn-end');
  await waitFor(() => reportWrites(h, starter).length === 1, { timeoutMs: 900, label: 'ordinary report after end' });
  assert.deepEqual(reportAttempts(h, starter).map(x => x.intent), ['ordinary']);
  assert.doesNotMatch(reportWrites(h, starter)[0].text, /^You may already have seen this report\./);
});
