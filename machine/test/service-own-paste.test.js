'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');

async function fixture(serviceOptions = {}) {
  const root = await makeTemp('service-own-paste-');
  const state = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  await fs.mkdir(state, { recursive: true });
  await fs.writeFile(secret, 'correct-secret\n');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const service = new MachineService({
    stateDir: state,
    host: '127.0.0.1',
    port: 0,
    pasteSettleMs: 0,
    win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname },
    ...serviceOptions,
  });
  let pane = 'auto mode on\n❯ \n';
  let onPaste = null;
  const calls = [];
  service.liveTmux = () => new Set(['wc-t-worker']);
  service.pane = () => pane;
  service.tmux = (args, opts) => {
    calls.push({ args, input: opts?.input });
    if (args[0] === 'paste-buffer' && onPaste) onPaste();
    if (args[0] === 'display-message') {
      return { ok: true, status: 0, stdout: 'wc-t-worker\t1234\t@1\t%1\t0\n', stderr: '' };
    }
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  await service.listen();
  return {
    service,
    root,
    calls,
    setPane: v => { pane = v; },
    setOnPaste: fn => { onPaste = fn; },
    close: async () => {
      service.server.closeAllConnections?.();
      await new Promise(resolve => service.server.close(resolve));
    },
  };
}

const enters = h => h.calls.filter(c => c.args[0] === 'send-keys' && c.args.includes('Enter')).length;
const pastes = h => h.calls.filter(c => c.args[0] === 'paste-buffer').length;

test('13a. Legacy startup paste_unconfirmed stays pending and enters once landed on later checkReady (not stuck after 30s)', async () => {
  const h = await fixture({
    handoffSettleMs: 0,
    pasteLandTimeoutMs: 50,
    pasteStableMs: 0,
    pastePollMs: 0,
  });
  try {
    const session = h.service.sessions['wc-t-worker'] = {
      name: 'wc-t-worker',
      role: 'worker',
      cli: 'claude',
      account: 'default-claude',
      thread_id: 't',
      status: 'starting',
      pane_generation: 1,
      session_instance: 'instance-1',
      worktree: h.root,
      pending_initial: '[wc:role] worker instructions',
      created_at: new Date(Date.now() - 35_000).toISOString(),
    };
    // Paste does not echo yet -> paste_unconfirmed, stays pending, not stuck even at >30s
    const firstReady = await h.service.checkReady(session);
    assert.equal(firstReady, false);
    assert.equal(session.status, 'starting');
    assert.equal(session.pending_initial, '[wc:role] worker instructions');
    assert.equal(h.service.pendingPastes.get(session.name), '[wc:role] worker instructions');
    assert.equal(pastes(h), 1);
    assert.equal(enters(h), 0);

    // Now the paste lands on the pane; later checkReady enters without re-pasting
    h.setPane('auto mode on\n❯ [wc:role] worker instructions\n');
    const secondReady = await h.service.checkReady(session);
    assert.equal(secondReady, true);
    assert.equal(session.status, 'ready');
    assert.equal(session.pending_initial, '');
    assert.equal(h.service.pendingPastes.has(session.name), false);
    assert.equal(pastes(h), 1);
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('13b. Legacy Send now (midTurn) on a working pane with empty focused box pastes (sendNow exemption)', async () => {
  const h = await fixture();
  try {
    h.service.sessions['wc-t-worker'] = {
      name: 'wc-t-worker',
      role: 'worker',
      cli: 'claude',
      account: 'default-claude',
      thread_id: 't',
      status: 'ready',
      pane_generation: 1,
      session_instance: 'instance-1',
      worktree: h.root,
    };
    h.setPane('esc to interrupt\nauto mode on\n❯ \n');
    h.setOnPaste(() => h.setPane('esc to interrupt\nauto mode on\n❯ urgent\n'));
    const res = await h.service.submit('wc-t-worker', 'urgent', { midTurn: true });
    assert.equal(res.ok, true);
    assert.equal(pastes(h), 1);
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});

test('13c. Legacy submit on an unsettled (working) pane does not paste', async () => {
  const h = await fixture();
  try {
    h.service.sessions['wc-t-worker'] = {
      name: 'wc-t-worker',
      role: 'worker',
      cli: 'claude',
      account: 'default-claude',
      thread_id: 't',
      status: 'ready',
      pane_generation: 1,
      session_instance: 'instance-1',
      worktree: h.root,
    };
    h.setPane('esc to interrupt\nauto mode on\n❯ \n');
    await assert.rejects(
      h.service.submit('wc-t-worker', 'normal message'),
      err => err.status === 409 && err.reason === 'not_ready'
    );
    assert.equal(pastes(h), 0);
    assert.equal(enters(h), 0);
  } finally { await h.close(); }
});

test('13d. Legacy startup dropped paste clears pending on empty focused re-check and re-pastes once', async () => {
  const h = await fixture({
    handoffSettleMs: 0,
    pasteLandTimeoutMs: 20,
    pasteStableMs: 0,
    pastePollMs: 0,
  });
  try {
    const session = h.service.sessions['wc-t-worker'] = {
      name: 'wc-t-worker',
      role: 'worker',
      cli: 'claude',
      account: 'default-claude',
      thread_id: 't',
      status: 'starting',
      pane_generation: 1,
      session_instance: 'instance-1',
      worktree: h.root,
      pending_initial: '[wc:role] worker instructions',
      created_at: new Date(Date.now() - 35_000).toISOString(),
    };
    // 1. Initial paste never echoes (dropped) -> paste_unconfirmed, pendingPastes set
    assert.equal(await h.service.checkReady(session), false);
    assert.equal(pastes(h), 1);
    assert.equal(h.service.pendingPastes.get(session.name), '[wc:role] worker instructions');
    assert.equal(session.status, 'starting');

    // 2. Re-check sees empty focused box with no turn started -> clears pendingPastes for one re-paste
    assert.equal(await h.service.checkReady(session), false);
    assert.equal(pastes(h), 1);
    assert.equal(h.service.pendingPastes.has(session.name), false);
    assert.equal(session.status, 'starting');

    // 3. Next readiness poll pastes again (once); if it lands, session becomes ready
    h.setOnPaste(() => h.setPane('auto mode on\n❯ [wc:role] worker instructions\n'));
    assert.equal(await h.service.checkReady(session), true);
    assert.equal(pastes(h), 2);
    assert.equal(enters(h), 1);
    assert.equal(session.status, 'ready');
    assert.equal(session.pending_initial, '');
  } finally { await h.close(); }
});

test('13e. Legacy startup pending paste suppresses stuck only for bounded grace, then marks stuck and does not re-paste a third time', async () => {
  const events = [];
  const h = await fixture({
    handoffSettleMs: 0,
    pasteLandTimeoutMs: 20,
    pasteStableMs: 0,
    pastePollMs: 0,
    pendingPasteStuckGraceMs: 60,
  });
  h.service.emitEvent = async ev => events.push(ev);
  try {
    const session = h.service.sessions['wc-t-worker'] = {
      name: 'wc-t-worker',
      role: 'worker',
      cli: 'claude',
      account: 'default-claude',
      thread_id: 't',
      status: 'starting',
      pane_generation: 1,
      session_instance: 'instance-1',
      worktree: h.root,
      pending_initial: '[wc:role] worker instructions',
      created_at: new Date(Date.now() - 35_000).toISOString(),
    };
    // 1. Initial paste dropped
    assert.equal(await h.service.checkReady(session), false);
    assert.equal(pastes(h), 1);
    assert.equal(session.status, 'starting');

    // 2. Re-check clears pendingPastes
    assert.equal(await h.service.checkReady(session), false);
    assert.equal(pastes(h), 1);
    assert.equal(session.status, 'starting');

    // 3. Re-paste (still dropped) -> pastes = 2, stays pending within grace
    assert.equal(await h.service.checkReady(session), false);
    assert.equal(pastes(h), 2);
    assert.equal(h.service.pendingPastes.get(session.name), '[wc:role] worker instructions');
    assert.equal(session.status, 'starting');

    // 4. Subsequent re-check does NOT clear pendingPastes again (only re-pastes once)
    assert.equal(await h.service.checkReady(session), false);
    assert.equal(pastes(h), 2);
    assert.equal(h.service.pendingPastes.get(session.name), '[wc:role] worker instructions');

    // 5. After grace expires, checkReady marks session stuck
    await new Promise(resolve => setTimeout(resolve, 70));
    assert.equal(await h.service.checkReady(session), false);
    assert.equal(session.status, 'stuck');
    assert.equal(events.some(e => e.type === 'stuck' && e.session === session.name), true);
  } finally { await h.close(); }
});

test('15. Decision 15: Antigravity exact feedback survey is auto-skipped with 0 before settled/delivery; non-exact stays not_ready', async () => {
  const h = await fixture({
    handoffSettleMs: 0,
    pasteLandTimeoutMs: 50,
    pasteStableMs: 0,
    pastePollMs: 0,
  });
  const idleAgy = '──────────────────────────\n> \n──────────────────────────\nauto · ? for shortcuts\n';
  const exactSurvey = "Finished.\n\nHow's the CLI experience so far?\nHelp us improve: [1] Good [2] Fine [3] Bad [0] Skip\n";
  const nonExactSurvey = `${exactSurvey}Unexpected extra prompt [y/N]\n`;
  try {
    const session = h.service.sessions['wc-t-worker'] = {
      name: 'wc-t-worker',
      role: 'worker',
      cli: 'agy',
      account: 'default-agy',
      thread_id: 't',
      status: 'ready',
      pane_generation: 1,
      session_instance: 'instance-agy',
      worktree: h.root,
    };
    const origTmux = h.service.tmux.bind(h.service);
    const sentKeys = [];
    h.service.tmux = (args, opts) => {
      if (args[0] === 'send-keys') {
        const key = args[args.length - 1];
        sentKeys.push(key);
        if (key === '0') h.setPane(idleAgy);
        if (key === 'Enter') h.setPane('──────────────────────────\n> \n──────────────────────────\nesc to cancel\n');
      }
      return origTmux(args, opts);
    };
    h.setOnPaste(text => h.setPane(`──────────────────────────\n> ${text}\n──────────────────────────\nauto · ? for shortcuts\n`));

    // Non-exact survey: Wheelchair must NOT send 0 and must reject not_ready
    h.setPane(nonExactSurvey);
    await assert.rejects(
      () => h.service.submit('wc-t-worker', 'hello agy'),
      err => err?.reason === 'not_ready' && err?.detail === 'overlay',
    );
    assert.deepEqual(sentKeys, []);
    assert.equal(pastes(h), 0);

    // Exact survey: Wheelchair sends 0 (Skip), survey clears, then settled + paste + Enter proceed
    h.setPane(exactSurvey);
    await h.service.submit('wc-t-worker', 'hello agy');
    assert.equal(sentKeys[0], '0');
    assert.equal(pastes(h), 1);
    assert.equal(enters(h), 1);
  } finally { await h.close(); }
});
