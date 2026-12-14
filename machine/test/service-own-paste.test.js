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
    legacySettleMs: 0,
    legacyPasteLandTimeoutMs: 50,
    legacyPasteLandStableMs: 0,
    legacyPasteLandPollMs: 0,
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
