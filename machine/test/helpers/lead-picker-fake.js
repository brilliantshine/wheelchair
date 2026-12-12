'use strict';
// Synthetic terminal captures for the submit checkpoint tests. The pane text,
// the connector's terminal observation and tmux are all faked here; no real
// provider, model or lead input is involved.
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { MachineService } = require('../../service.js');
const connectors = require('../../../connectors');

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const EMPTY = '› Ask anything\n';
const PICKER = 'SYNTHETIC MODEL PICKER\n  1. Keep current model\n  Esc Back\n';
const PARTIAL = 'SYNTHETIC MODEL PICKER (partial)\n';
// A capture no recognizer claims: composer focus is lost without any picker.
const UNRECOGNIZED = 'SYNTHETIC UNRECOGNIZED SURFACE\n';

async function freePort() {
  const server = http.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

function observe(session, pane, { digest = true } = {}) {
  if (pane.startsWith('SYNTHETIC UNRECOGNIZED')) {
    return { focus: 'unknown', prompt: null, composer: { found: false, focused: false, empty: false }, run: null };
  }
  if (pane.startsWith('SYNTHETIC MODEL PICKER (partial)')) {
    return { focus: 'modal', prompt: null, composer: null, run: null };
  }
  if (pane.startsWith('SYNTHETIC MODEL PICKER')) {
    return {
      focus: 'prompt',
      prompt: {
        recognized: true, scope: 'model_picker', request_id: null, action: 'Escape',
        action_visible: true, allowed_actions: ['Escape'], content_digest: 'synthetic-picker',
      },
      composer: null,
      run: null,
    };
  }
  if (pane.startsWith('› [Pasted Content')) {
    return {
      focus: 'composer', prompt: null, run: null,
      composer: { found: true, focused: true, empty: false, draft_text: null, draft_digest: null, paste_indicator: true, idle_footer: true },
    };
  }
  const draft = pane.startsWith('› ') && pane !== EMPTY ? pane.slice(2).trimEnd() : '';
  return {
    focus: 'composer',
    prompt: null,
    composer: {
      found: true, focused: true, empty: !draft, draft_text: draft || null,
      draft_digest: draft && digest ? crypto.createHash('sha256').update(draft, 'utf8').digest('hex') : null,
      paste_indicator: false, idle_footer: true,
    },
    run: null,
  };
}

// Builds a service whose Codex-shaped lead sees only synthetic captures.
async function createPickerHarness(root, { name = 'wc-t-codex' } = {}) {
  const state = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  const listen = await freePort();
  await fs.mkdir(state, { recursive: true });
  await fs.writeFile(secret, 'correct-secret\n', { mode: 0o600 });
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: listen }));
  const instance = new MachineService({
    win: noWsl, stateDir: state, host: '127.0.0.1', port: listen,
    pasteSettleMs: 0, submitVerifyTimeoutMs: 20, submitVerifyPollMs: 5,
  });
  const h = {
    instance, state, name, base: `http://127.0.0.1:${listen}`, tmuxCalls: [],
    pane: EMPTY, onTmux: null, afterComposer: null, noDigest: false, afterPaste: null, enterResult: 'ok', evidence: { disposition: 'pending' },
    turn: { turn_id: 'turn-1', turn_state: 'active' }, onTurn: null,
    EMPTY, PICKER, PARTIAL, UNRECOGNIZED,
  };
  const buffers = new Map();
  instance.pane = () => h.pane;
  instance.liveTmux = () => new Set([name]);
  instance.tmux = (args, opts) => {
    h.tmuxCalls.push({ args, input: opts?.input });
    if (h.onTmux) h.onTmux(args);
    if (args[0] === 'load-buffer') buffers.set(args[2], opts?.input);
    if (args[0] === 'paste-buffer') {
      if (!h.pane.startsWith('SYNTHETIC')) {
        const text = buffers.get(args[args.indexOf('-b') + 1]) || '';
        h.pane = text.length > 200 ? `› [Pasted Content ${text.length} chars]\n` : `› ${text}\n`;
      }
      if (h.afterPaste) h.afterPaste();
    }
    if (args[0] === 'send-keys' && args.includes('Enter')) {
      if (h.enterResult === 'throw') throw new Error('enter interrupted');
      if (h.enterResult === 'fail') return { ok: false, status: 1, stdout: '', stderr: 'enter failed' };
      h.pane = EMPTY;
    }
    return { ok: true, status: 0, stdout: '', stderr: '' };
  };
  const codex = connectors.machine('codex');
  const keys = ['observeTerminalState', 'leadInputComposer', 'leadInputBoundary', 'leadInputEvidence', 'leadInputTurn', 'leadInputEnterEvidenceOnly'];
  const saved = Object.fromEntries(keys.map(k => [k, codex[k]]));
  codex.observeTerminalState = (session, pane) => observe(session, pane, { digest: !h.noDigest });
  codex.leadInputComposer = (session, pane) => {
    const ev = observe(session, pane);
    const result = ev.focus === 'composer'
      ? { focused: true, empty: ev.composer.empty, draft: ev.composer.draft_text ?? '', pasteIndicator: ev.composer.paste_indicator }
      : { focused: false, empty: false };
    if (h.afterComposer) h.afterComposer(result);
    return result;
  };
  codex.leadInputBoundary = () => ({ file: path.join(root, 'rollout.jsonl'), offset: 0 });
  codex.leadInputEvidence = async () => h.evidence;
  codex.leadInputTurn = async () => {
    if (h.onTurn) h.onTurn();
    return h.turn;
  };
  codex.leadInputEnterEvidenceOnly = true;
  await instance.listen();
  h.session = instance.sessions[name] = {
    name, role: 'lead', cli: 'codex', account: 'default-gpt', account_dir: null, thread_id: 't',
    token: 'tok-1', status: 'ready', pane_generation: 1, session_instance: 'inst-1',
    codex_thread_id: 'thread-1', worktree: path.dirname(state), created_at: new Date().toISOString(),
  };
  h.api = async (method, endpoint, body) => {
    const response = await fetch(`${h.base}${endpoint}`, {
      method, headers: { 'content-type': 'application/json', ...hubHeader },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  h.submit = (id, text, extra = {}) => h.api('POST', `/v1/lead-input/${name}/submit`, {
    id, text, kind: 'user', pane_generation: 1, session_instance: 'inst-1', account: 'default-gpt',
    intent: 'ordinary', ...extra,
  });
  h.enroll = () => h.api('POST', `/v1/lead-input/${name}/enroll`, { enrollment_id: 'e-1', session_instance: 'inst-1', pane_generation: 1 });
  h.count = pred => h.tmuxCalls.filter(c => pred(c.args)).length;
  h.pastes = () => h.count(a => a[0] === 'paste-buffer');
  h.enters = () => h.count(a => a[0] === 'send-keys' && a.includes('Enter'));
  h.keys = () => h.count(a => a[0] === 'send-keys');
  // Run fn once when persistence first sees a receipt in the matching state.
  h.onPersist = (match, fn) => {
    const orig = instance.persistSessions.bind(instance);
    let fired = false;
    instance.persistSessions = async () => {
      const rec = Object.values(h.session.lead_input?.receipts || {})[0];
      if (!fired && rec && match(rec)) { fired = true; fn(); }
      return orig();
    };
  };
  h.close = async () => {
    for (const k of keys) { if (saved[k] === undefined) delete codex[k]; else codex[k] = saved[k]; }
    await new Promise(resolve => instance.server.close(resolve));
  };
  return h;
}

module.exports = { createPickerHarness };
