'use strict';
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../service.js');
const connectors = require('../../connectors');
const { makeTemp } = require('../../test-support/run-dir');
const { createLeadTerminalController } = require('../lib/lead-terminal');
const ownPaste = require('../lib/own-paste');

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const IDLE_CLAUDE = '❯\nauto mode on\n';
const WORKING_CLAUDE = 'esc to interrupt\n❯\nauto mode on\n';
const OVERLAY_CLAUDE = 'Do you want to proceed?\n❯ 1. Yes\n  2. No\nEsc to cancel\n';

async function write(file, data, mode) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data, { mode });
}

async function port() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

async function setupService(root, { paneText = IDLE_CLAUDE, serviceOptions = {} } = {}) {
  const state = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  const listen = await port();
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: listen }));
  const instance = new MachineService({
    win: noWsl,
    stateDir: state,
    host: '127.0.0.1',
    port: listen,
    pasteSettleMs: 0,
    submitVerifyTimeoutMs: 20,
    submitVerifyPollMs: 5,
    ...serviceOptions,
  });
  instance.pasteLandTimeoutMs = serviceOptions.pasteLandTimeoutMs ?? 20;
  instance.pasteStableMs = serviceOptions.pasteStableMs ?? 0;
  instance.pastePollMs = serviceOptions.pastePollMs ?? 1;
  instance.handoffSettleMs = serviceOptions.handoffSettleMs ?? 0;
  let typingActive = false;
  let typingStamp = null;
  instance.typing = {
    assertUnattended() {
      if (typingActive) throw Object.assign(new Error('terminal typing is active'), { status: 409, code: 'typing_paused' });
    },
    hasTakenOver() { return Boolean(typingStamp); },
    isActive() { return typingActive; },
  };
  let currentPane = paneText;
  let clientActivity = 1000;
  const tmuxCalls = [];
  let enterShouldFail = false;
  let onPaste = null;
  let onEnter = null;
  instance.pane = () => currentPane;
  instance.liveTmux = () => new Set(['wc-t-lead']);
  instance.tmux = (args, opts) => {
    tmuxCalls.push({ args, input: opts?.input });
    if (args[0] === 'display' && args.includes(ownPaste.CLIENT_ACTIVITY_FORMAT)) {
      return { ok: true, status: 0, stdout: `${clientActivity}\n`, stderr: '' };
    }
    if (args[0] === 'paste-buffer') {
      if (onPaste) onPaste(args, opts);
      return { ok: true, status: 0, stdout: '', stderr: '' };
    }
    if (args[0] === 'send-keys' && args.includes('Enter')) {
      if (onEnter) onEnter(args, opts);
      if (enterShouldFail) return { ok: false, status: 1, stdout: '', stderr: 'enter failed' };
      return { ok: true, status: 0, stdout: '', stderr: '' };
    }
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  await instance.listen();
  return {
    instance,
    state,
    base: `http://127.0.0.1:${listen}`,
    tmuxCalls,
    setPane: v => { currentPane = v; },
    setClientActivity: v => { clientActivity = v; },
    setTypingActive: v => { typingActive = v; },
    setTypingStamp: (session, stamp) => {
      typingStamp = stamp;
      session.typing_takeover = stamp ? { session_instance: session.session_instance, pane_generation: session.pane_generation || 1, stamp } : null;
    },
    setEnterFail: v => { enterShouldFail = v; },
    setOnPaste: fn => { onPaste = fn; },
    setOnEnter: fn => { onEnter = fn; },
    enters: () => tmuxCalls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length,
    pastes: () => tmuxCalls.filter(c => c.args[0] === 'paste-buffer').length,
    async close() {
      instance.server.closeAllConnections?.();
      await new Promise(resolve => instance.server.close(resolve));
    },
  };
}

async function api(env, method, endpoint, body) {
  const response = await fetch(`${env.base}${endpoint}`, {
    method,
    headers: { 'content-type': 'application/json', ...hubHeader },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function seedLead(env, overrides = {}) {
  const name = overrides.name || 'wc-t-lead';
  const session = {
    name,
    role: 'lead',
    cli: 'claude',
    account: 'default-claude',
    account_dir: null,
    thread_id: 't',
    token: 'tok-1',
    status: 'ready',
    pane_generation: 1,
    session_instance: 'inst-1',
    project_lead: true,
    worktree: path.dirname(env.state),
    created_at: new Date().toISOString(),
    ...overrides,
  };
  env.instance.sessions[name] = session;
  return session;
}

function patchAdapter(adapter, { boundary, evidence, turn }) {
  const saved = {
    leadInputBoundary: adapter.leadInputBoundary,
    leadInputEvidence: adapter.leadInputEvidence,
    leadInputTurn: adapter.leadInputTurn,
  };
  adapter.leadInputBoundary = boundary;
  adapter.leadInputEvidence = evidence;
  adapter.leadInputTurn = turn;
  return () => {
    adapter.leadInputBoundary = saved.leadInputBoundary;
    adapter.leadInputEvidence = saved.leadInputEvidence;
    adapter.leadInputTurn = saved.leadInputTurn;
  };
}

test('S3-1: fresh lead paste with multiline + soft-wrapped box sends Enter', async () => {
  const root = await makeTemp('lead-s3-1-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => ({ disposition: 'accepted', turn_id: 'turn-1', turn_state: 'active' }),
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    const payload = 'First paragraph wraps across\ntwo lines.\n\nSecond paragraph here.';
    // Box shows soft-wrapped version (extra newline inside first paragraph)
    env.setOnPaste(() => env.setPane('auto mode on\n❯ First paragraph wraps\nacross two lines.\n\nSecond paragraph here.\n'));
    const res = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-s3-1', text: payload, kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.disposition, 'accepted');
    assert.equal(env.enters(), 1);
  } finally {
    restore();
    await env.close();
  }
});

test('S3-2: slow echo sends Enter after landed; no echo returns buffered/paste_unconfirmed with no Enter', async () => {
  const root = await makeTemp('lead-s3-2-');
  const env = await setupService(root, {
    serviceOptions: { handoffSettleMs: 0, pasteLandTimeoutMs: 120, pasteStableMs: 20, pastePollMs: 10 },
  });
  const adapter = connectors.machine('claude');
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => ({ disposition: 'accepted', turn_id: 'turn-2', turn_state: 'active' }),
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });

    // Slow echo: appears 35 ms after paste
    env.setOnPaste(() => {
      setTimeout(() => env.setPane('auto mode on\n❯ slow hello\n'), 35);
    });
    const slowRes = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-slow', text: 'slow hello', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(slowRes.status, 200);
    assert.equal(slowRes.body.disposition, 'accepted');
    assert.equal(env.enters(), 1);

    // No echo: box stays empty -> buffered / paste_unconfirmed, no Enter
    env.setPane(IDLE_CLAUDE);
    env.setOnPaste(null);
    const noEchoRes = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-noecho', text: 'never echoed', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(noEchoRes.status, 200);
    assert.equal(noEchoRes.body.disposition, 'buffered');
    assert.equal(noEchoRes.body.reason, 'paste_unconfirmed');
    assert.equal(env.enters(), 1);
  } finally {
    restore();
    await env.close();
  }
});

test('S3-3: busy (working) pane before paste is deferred with no keys and no alert; later settled pastes', async () => {
  const root = await makeTemp('lead-s3-3-');
  const env = await setupService(root, {
    paneText: WORKING_CLAUDE,
    serviceOptions: { handoffSettleMs: 20, pasteLandTimeoutMs: 60, pasteStableMs: 10, pastePollMs: 5 },
  });
  const adapter = connectors.machine('claude');
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => ({ disposition: 'accepted', turn_id: 'turn-3', turn_state: 'active' }),
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });

    const deferred = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-busy', text: 'wait until idle', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(deferred.status, 200);
    assert.equal(deferred.body.disposition, 'no_effect');
    assert.equal(deferred.body.permanent, false);
    assert.equal(env.pastes(), 0);
    assert.equal(env.enters(), 0);

    // Later settled: pastes and sends Enter
    env.setPane(IDLE_CLAUDE);
    env.setOnPaste(() => env.setPane('auto mode on\n❯ wait until idle\n'));
    const ok = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-busy', text: 'wait until idle', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.disposition, 'accepted');
    assert.equal(env.pastes(), 1);
    assert.equal(env.enters(), 1);
  } finally {
    restore();
    await env.close();
  }
});

test('S3-4: send_now on working pane with empty focused box pastes (exemption); with overlay defers', async () => {
  const root = await makeTemp('lead-s3-4-');
  const env = await setupService(root, {
    paneText: OVERLAY_CLAUDE,
    serviceOptions: { handoffSettleMs: 20, pasteLandTimeoutMs: 60, pasteStableMs: 10, pastePollMs: 5 },
  });
  const adapter = connectors.machine('claude');
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => ({ disposition: 'accepted', turn_id: 'turn-active', turn_state: 'active' }),
    turn: () => ({ turn_id: 'turn-active', turn_state: 'active' }),
  });
  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });

    // Overlay -> deferred
    const overlayRes = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-sn-overlay', text: 'urgent', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'send_now', turn_id: 'turn-active',
    });
    assert.equal(overlayRes.status, 200);
    assert.equal(overlayRes.body.disposition, 'no_effect');
    assert.equal(env.pastes(), 0);

    // Working pane with empty focused box -> pasted via send_now exemption
    env.setPane(WORKING_CLAUDE);
    env.setOnPaste(() => env.setPane('✶ Thinking…\n❯ urgent\n'));
    const workRes = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-sn-work', text: 'urgent', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'send_now', turn_id: 'turn-active',
    });
    assert.equal(workRes.status, 200);
    assert.equal(workRes.body.disposition, 'accepted');
    assert.equal(env.pastes(), 1);
    assert.equal(env.enters(), 1);
  } finally {
    restore();
    await env.close();
  }
});

test('S3-5 & S3-6 & S3-11: buffered receipt continuation with wrapped/collapsed text, typing stamp change, foreign text, and client activity', async () => {
  const root = await makeTemp('lead-s3-5611-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  let evidenceState = { disposition: 'pending' };
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => evidenceState,
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    const session = seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    const fullText = 'line one with longtokenhere\nline two';
    env.setEnterFail(true);
    env.setOnPaste(() => env.setPane('auto mode on\n❯ line one with long\ntokenhere\nline two\n'));
    const buf = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-buf', text: fullText, kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(buf.body.disposition, 'buffered');
    const entersAfterFirst = env.enters();

    // 6a: foreign text -> no Enter
    env.setEnterFail(false);
    env.setPane('auto mode on\n❯ totally foreign text\n');
    env.setClientActivity(1005);
    const foreign = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-buf', text: fullText, kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(foreign.body.disposition, 'buffered');
    assert.equal(env.enters(), entersAfterFirst);

    // 11: client activity increased -> no Enter
    env.setPane('auto mode on\n❯ [Pasted text #1 +2 lines]\n');
    env.setClientActivity(1005);
    const clientAct = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-buf', text: fullText, kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(clientAct.body.disposition, 'buffered');
    assert.equal(env.enters(), entersAfterFirst);

    // 6b: typing stamp changed -> no Enter
    env.setClientActivity(1000);
    env.setTypingStamp(session, 'stamp-changed');
    const stamped = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-buf', text: fullText, kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(stamped.body.disposition, 'buffered');
    assert.equal(env.enters(), entersAfterFirst);

    // 5: continuity restored with collapsed paste chip -> Enter-only continuation succeeds without re-paste
    env.setTypingStamp(session, null);
    env.setOnEnter(() => {
      evidenceState = { disposition: 'accepted', turn_id: 'turn-5', turn_state: 'active' };
    });
    const cont = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-buf', text: fullText, kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(cont.body.disposition, 'accepted');
    assert.equal(env.pastes(), 1);
    assert.equal(env.enters(), entersAfterFirst + 1);
  } finally {
    restore();
    await env.close();
  }
});

test('S3-7: buffered receipt after simulated machine restart continues with durable paste_record', async () => {
  const root = await makeTemp('lead-s3-7-');
  const env1 = await setupService(root);
  const adapter = connectors.machine('claude');
  let evidenceState = { disposition: 'pending' };
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => evidenceState,
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    seedLead(env1);
    await api(env1, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    env1.setEnterFail(true);
    env1.setOnPaste(() => env1.setPane('auto mode on\n❯ restartable\nwrapped text\n'));
    const buf = await api(env1, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-restart', text: 'restartable wrapped text', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(buf.body.disposition, 'buffered');
    await env1.close();

    // Simulated machine restart: new MachineService loading sessions.json from disk
    const env2 = await setupService(root, { paneText: 'auto mode on\n❯ restartable\nwrapped text\n' });
    env2.setOnEnter(() => {
      evidenceState = { disposition: 'accepted', turn_id: 'turn-7', turn_state: 'active' };
    });
    try {
      const retry = await api(env2, 'POST', '/v1/lead-input/wc-t-lead/submit', {
        id: 'r-restart', text: 'restartable wrapped text', kind: 'user',
        pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
      });
      assert.equal(retry.status, 200);
      assert.equal(retry.body.disposition, 'accepted');
      assert.equal(env2.pastes(), 0, 'must not re-paste after restart');
      assert.equal(env2.enters(), 1);
    } finally {
      await env2.close();
    }
  } finally {
    restore();
  }
});

test('S3-8: submitConsultation retry with wrapped box + continuity sends Enter; with foreign text refuses', async () => {
  const root = await makeTemp('lead-s3-8-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => ({ disposition: 'pending' }),
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });

    const deadline = Date.now() + 10000;
    env.setEnterFail(true);
    env.setOnPaste(() => env.setPane('auto mode on\n❯ consult\nwrapped line\n'));
    const first = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
      request_id: 'c-wrap', text: 'consult wrapped line', deadline, pane_generation: 1, session_instance: 'inst-1',
    });
    assert.equal(first.status, 409);

    // Foreign text -> refuses (no Enter)
    env.setEnterFail(false);
    env.setPane('auto mode on\n❯ foreign consult\n');
    env.setClientActivity(1005);
    const foreign = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
      request_id: 'c-wrap', text: 'consult wrapped line', deadline, pane_generation: 1, session_instance: 'inst-1',
    });
    assert.equal(foreign.status, 409);
    assert.equal(env.enters(), 1);

    // Wrapped box + continuity -> Enter sent without re-pasting
    env.setPane('auto mode on\n❯ consult\nwrapped line\n');
    env.setClientActivity(1000);
    const retry = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
      request_id: 'c-wrap', text: 'consult wrapped line', deadline, pane_generation: 1, session_instance: 'inst-1',
    });
    assert.equal(retry.status, 200);
    assert.equal(env.pastes(), 1);
    assert.equal(env.enters(), 2);
  } finally {
    restore();
    await env.close();
  }
});

test('S3-9: takeover lease holds Enter, then the owned draft submits once when the lease ends', async () => {
  const root = await makeTemp('lead-s3-9-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  let evidenceState = { disposition: 'pending' };
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => evidenceState,
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });

    env.setOnPaste(() => {
      env.setPane('auto mode on\n❯ takeover msg\n');
      env.setTypingActive(true);
    });
    const held = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-takeover', text: 'takeover msg', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(held.status, 200);
    assert.equal(held.body.disposition, 'buffered');
    assert.equal(held.body.reason, 'held_takeover');
    assert.equal(env.enters(), 0);

    // Retry while lease live -> still held_takeover, no keys
    const heldRetry = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-takeover', text: 'takeover msg', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(heldRetry.body.disposition, 'buffered');
    assert.equal(heldRetry.body.reason, 'held_takeover');
    assert.equal(env.enters(), 0);

    // Lease ends with the owned paste unsent -> Enter once.
    env.setTypingActive(false);
    env.setOnEnter(() => { evidenceState = { disposition: 'accepted', turn_id: 'turn-manual-9', turn_state: 'active' }; });
    const stuck = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-takeover', text: 'takeover msg', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(stuck.body.disposition, 'accepted');
    assert.equal(env.enters(), 1);

    // Transcript lookup preserves the single delivery.

    const settled = await api(env, 'GET', '/v1/lead-input/wc-t-lead/receipts/r-takeover');
    assert.equal(settled.status, 200);
    assert.equal(settled.body.disposition, 'accepted');
    assert.equal(settled.body.turn_id, 'turn-manual-9');
  } finally {
    restore();
    await env.close();
  }
});

test('S3-10: browser Enter on unedited owned draft continues with write-ahead; editing key -> owned_draft_protected; non-owned -> browser_draft_submission_disabled', async () => {
  const sentKeys = [];
  const sessions = {
    'wc-1-lead': {
      name: 'wc-1-lead',
      role: 'lead',
      cli: 'claude',
      thread_id: 'th-1',
      status: 'ready',
      pane_generation: 1,
      session_instance: 'inst-1',
      terminal_enrolled: true,
      lead_input: {
        enrolled: true,
        receipts: {
          'rcpt-1': {
            id: 'rcpt-1',
            disposition: 'buffered',
            enter_attempted: false,
            text: 'hello\nworld',
            pane_generation: 1,
            session_instance: 'inst-1',
          },
        },
      },
    },
  };
  let currentPane = 'auto mode on\n❯ hello world\n';
  const ctrl = createLeadTerminalController({
    getSession: name => sessions[name] || null,
    getSessions: () => Object.values(sessions),
    getAdapter: () => connectors.machine('claude'),
    withSessionLock: async (_n, fn) => fn(),
    withHookLock: async (_n, fn) => fn(),
    persistSessions: async () => {},
    pane: () => currentPane,
    tmux: args => {
      if (args[0] === 'display') return { ok: true, stdout: '500\n' };
      if (args[0] === 'send-keys') sentKeys.push(args[args.length - 1]);
      return { ok: true };
    },
    archiveFenced: () => false,
    emitEvent: async () => {},
    hasSpooledEvent: async () => false,
  });

  const pasteRec = ownPaste.pasteRecord({
    session_instance: 'inst-1',
    pane_generation: 1,
    physical: { server: null, target: 'wc-1-lead' },
    typing_stamp: null,
    client_activity: 500,
  });
  sessions['wc-1-lead'].lead_input.receipts['rcpt-1'].paste_record = pasteRec;
  await ctrl.setOwnedDraft('wc-1-lead', { receipt_id: 'rcpt-1', draft_text: 'hello\nworld', paste_record: pasteRec });
  assert.equal(sessions['wc-1-lead'].lead_terminal.owned_draft.draft_text, undefined);
  assert.ok(sessions['wc-1-lead'].lead_terminal.owned_draft.draft_digest);

  // Editing key on owned draft -> owned_draft_protected
  await assert.rejects(
    () => ctrl.handleKey('wc-1-lead', { keys: 'Backspace' }),
    err => err.status === 409 && err.reason === 'owned_draft_protected'
  );

  // Browser Enter on unedited owned draft (even with typing_takeover stamp changed by this Enter) -> continuation + write-ahead
  sessions['wc-1-lead'].typing_takeover = { session_instance: 'inst-1', pane_generation: 1, stamp: 'browser-enter-stamp' };
  const enterRes = await ctrl.handleKey('wc-1-lead', { keys: 'Enter' });
  assert.equal(enterRes.ok, true);
  assert.equal(enterRes.kind, 'owned_draft_enter');
  assert.equal(enterRes.possible_enter, true);
  assert.equal(sessions['wc-1-lead'].lead_terminal.owned_draft.possible_enter, true);
  assert.equal(sessions['wc-1-lead'].lead_input.receipts['rcpt-1'].enter_attempted, true);
  assert.equal(sessions['wc-1-lead'].lead_input.receipts['rcpt-1'].disposition, 'pending');
  assert.deepEqual(sentKeys, ['Enter']);

  // Non-owned draft -> browser_draft_submission_disabled
  await ctrl.clearOwnedDraft('wc-1-lead', 'rcpt-1');
  sessions['wc-1-lead'].lead_input.receipts['rcpt-1'].disposition = 'accepted';
  currentPane = 'auto mode on\n❯ user typed draft\n';
  await assert.rejects(
    () => ctrl.handleKey('wc-1-lead', { keys: 'Enter' }),
    err => err.status === 409 && err.reason === 'browser_draft_submission_disabled'
  );
});

test('S3-12: final Enter recheck blocks changed text after client activity even when leadInputEnterEvidenceOnly is false', async () => {
  const root = await makeTemp('lead-s3-12-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const origEvidenceOnly = adapter.leadInputEnterEvidenceOnly;
  const origObserve = adapter.observeTerminalState;
  let observeCalls = 0;
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => ({ disposition: 'pending' }),
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  adapter.leadInputEnterEvidenceOnly = false;
  adapter.observeTerminalState = (_session, pane) => {
    observeCalls++;
    const base = origObserve(_session, pane);
    // Flip to contradicting text on the final liveSubmitBlock synchronous recheck (after preEnterObs passed).
    if (observeCalls >= 6 && base?.composer && !base.composer.empty) {
      env.setClientActivity(1005);
      return { ...base, composer: { ...base.composer, draft_text: 'foreign unrelated text' } };
    }
    return base;
  };
  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    env.setOnPaste(() => env.setPane('auto mode on\n❯ intended payload\n'));
    const res = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', {
      id: 'r-contradict-non-ev', text: 'intended payload', kind: 'user',
      pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary',
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.disposition, 'buffered');
    assert.equal(res.body.reason, 'foreign_text_before_enter');
    assert.equal(env.enters(), 0);
  } finally {
    adapter.leadInputEnterEvidenceOnly = origEvidenceOnly;
    adapter.observeTerminalState = origObserve;
    restore();
    await env.close();
  }
});

test('S3-13: submitConsultation paste that has not landed yet records pendingConsultations and retries Enter-only', async () => {
  const root = await makeTemp('lead-s3-13-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => ({ disposition: 'pending' }),
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    const deadline = Date.now() + 10000;
    // Paste fires, but echo has not landed in the box before pasteLandTimeoutMs expires.
    const first = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
      request_id: 'c-slow', text: 'slow consult', deadline, pane_generation: 1, session_instance: 'inst-1',
    });
    assert.equal(first.status, 409);
    assert.equal(env.pastes(), 1);
    assert.equal(env.enters(), 0);
    const pending = env.instance.pendingConsultations.get('wc-t-lead');
    assert.equal(pending?.request_id, 'c-slow');
    assert.ok(pending?.paste_record);

    // Same-request retry within deadline once box holds the paste -> Enter-only continuation (no second paste).
    env.setPane('auto mode on\n❯ slow consult\n');
    const retry = await api(env, 'POST', '/v1/lead-input/wc-t-lead/consultation', {
      request_id: 'c-slow', text: 'slow consult', deadline, pane_generation: 1, session_instance: 'inst-1',
    });
    assert.equal(retry.status, 200);
    assert.equal(env.pastes(), 1);
    assert.equal(env.enters(), 1);
  } finally {
    restore();
    await env.close();
  }
});


test('buffered lead retries use owned paste despite unavailable evidence, missing boundary, unknown footer, and literal chip text', async () => {
  for (const variant of ['evidence', 'boundary', 'footer', 'literal']) {
    const root = await makeTemp('lead-owned-retry-');
    const isCodex = variant === 'footer';
    const footer = '  GPT-6 medium · example\n  Workspace indexing paused\n';
    const env = await setupService(root, { paneText: isCodex ? `› Ask Codex to do anything\n\n${footer}` : IDLE_CLAUDE });
    const adapter = connectors.machine(isCodex ? 'codex' : 'claude');
    let boundary = { file: 'log.jsonl', offset: 10 };
    let evidence = { disposition: 'pending' };
    let deliveries = 0;
    const restore = patchAdapter(adapter, {
      boundary: () => boundary,
      evidence: () => evidence,
      turn: () => ({ turn_id: null, turn_state: 'ended' }),
    });
    try {
      const account = isCodex ? 'default-codex' : 'default-claude';
      const text = variant === 'literal' ? 'literal … [Pasted text #1 +2 lines]' : 'owned message';
      const session = seedLead(env, { cli: isCodex ? 'codex' : 'claude', account });
      await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
      const input = { id: `r-${variant}`, text, kind: 'user', pane_generation: 1, session_instance: 'inst-1', account, intent: 'ordinary' };
      env.setOnPaste(() => {
        env.setPane(isCodex ? `› ${text}\n\n${footer}` : `auto mode on\n❯ ${text}\n`);
        env.setTypingActive(true);
      });
      const first = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input);
      assert.equal(first.body.reason, 'held_takeover', variant);
      assert.equal(env.enters(), 0, variant);
      env.setTypingActive(false);
      if (variant === 'evidence') evidence = null;
      if (variant === 'boundary') {
        boundary = null;
        session.lead_input.receipts[input.id].boundary = null;
      }
      if (variant === 'literal') env.setClientActivity(1005);
      env.setOnEnter(() => {
        deliveries++;
        if (variant !== 'boundary' && variant !== 'evidence') evidence = { disposition: 'accepted', turn_id: 'turn-1', turn_state: 'active' };
      });
      const retry = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input);
      assert.equal(env.enters(), 1, variant);
      assert.equal(env.pastes(), 1, variant);
      assert.equal(deliveries, 1, variant);
      assert.equal(retry.body.disposition, ['boundary', 'evidence'].includes(variant) ? 'pending' : 'accepted', variant);
      if (variant === 'boundary') assert.equal(session.lead_input.receipts[input.id].boundary, null);
      const again = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input);
      assert.ok(['pending', 'accepted'].includes(again.body.disposition), variant);
      assert.equal(deliveries, 1, variant);
      assert.equal(env.enters(), 1, variant);
    } finally {
      restore();
      await env.close();
    }
  }
});

test('buffered lead retry keeps overlay, prompt, typing and proven-start fences', async () => {
  const root = await makeTemp('lead-owned-fences-');
  const env = await setupService(root);
  const adapter = connectors.machine('claude');
  let evidence = { disposition: 'pending' };
  const restore = patchAdapter(adapter, {
    boundary: () => ({ file: 'log.jsonl', offset: 10 }),
    evidence: () => evidence,
    turn: () => ({ turn_id: null, turn_state: 'ended' }),
  });
  try {
    const session = seedLead(env);
    await api(env, 'POST', '/v1/lead-input/wc-t-lead/enroll', { enrollment_id: 'e1' });
    const input = { id: 'r-fences', text: 'owned message', kind: 'user', pane_generation: 1, session_instance: 'inst-1', account: 'default-claude', intent: 'ordinary' };
    env.setOnPaste(() => { env.setPane('auto mode on\n❯ owned message\n'); env.setTypingActive(true); });
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input)).body.reason, 'held_takeover');
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input)).body.reason, 'held_takeover');
    env.setTypingActive(false);
    env.setPane(OVERLAY_CLAUDE);
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input)).body.disposition, 'buffered');
    env.setPane('auto mode on\n❯ owned message\n');
    session.prompt_open = true;
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input)).body.disposition, 'buffered');
    session.prompt_open = false;
    env.setClientActivity(1005);
    env.setPane('auto mode on\n❯ different text\n');
    assert.equal((await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input)).body.disposition, 'buffered');
    assert.equal(env.enters(), 0);
    env.setPane('auto mode on\n❯ owned message\n');
    evidence = { disposition: 'accepted', turn_id: 'already-started', turn_state: 'active' };
    const proven = await api(env, 'POST', '/v1/lead-input/wc-t-lead/submit', input);
    assert.equal(proven.body.disposition, 'accepted');
    assert.equal(proven.body.turn_id, 'already-started');
    assert.equal(env.enters(), 0);
    assert.equal(env.pastes(), 1);
  } finally {
    restore();
    await env.close();
  }
});
