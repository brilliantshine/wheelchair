'use strict';

require('./isolate-models');

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const { makeTemp, makeTempSync } = require('../../../test-support/run-dir');
const { MachineService } = require('../../../machine/service');
const { Hub } = require('../../app/hub.js');
const { strip: stripFollowThrough } = require('../../app/follow-through');
const sessionsModule = require('../../app/sessions.js');
const { freePort, startServer } = require('./server.js');

const IDLE_PANE = [
  'OpenAI Codex (v0.0.0-test)',
  '› Ask Codex to do anything',
  '? for shortcuts',
].join('\n');

const WORKING_PANE = [
  'OpenAI Codex (v0.0.0-test)',
  '• Working (esc to interrupt)',
  '› Ask Codex to do anything',
].join('\n');

function draftPane(draft) {
  return [
    'OpenAI Codex (v0.0.0-test)',
    `› ${draft}`,
    '? for shortcuts',
  ].join('\n');
}

function rolloutPath(accountDir, threadId) {
  const dir = path.join(accountDir, 'sessions', '2026', '12', '06');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `rollout-2026-12-06T08-00-00-${threadId}.jsonl`);
}

function appendRollout(file, rows) {
  const text = rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
  fs.appendFileSync(file, text, 'utf8');
}

function userMessageRow(turnId, text, timestamp = new Date().toISOString()) {
  return {
    timestamp,
    type: 'event_msg',
    payload: {
      type: 'item_completed',
      turn_id: turnId,
      item: {
        type: 'UserMessage',
        content: [{ type: 'input_text', text }],
      },
    },
  };
}

function taskStartedRow(turnId, timestamp = new Date().toISOString()) {
  return {
    timestamp,
    type: 'event_msg',
    payload: {
      type: 'task_started',
      turn_id: turnId,
    },
  };
}

function taskCompleteRow(turnId, timestamp = new Date().toISOString()) {
  return {
    timestamp,
    type: 'event_msg',
    payload: {
      type: 'task_complete',
      turn_id: turnId,
    },
  };
}

function turnAbortedRow(turnId, reason = 'interrupted', timestamp = new Date().toISOString()) {
  return {
    timestamp,
    type: 'event_msg',
    payload: {
      type: 'turn_aborted',
      turn_id: turnId,
      reason,
    },
  };
}

function rateLimitRow({ used = 100, resetsAt, reached = true, planType = 'pro' } = {}, timestamp = new Date().toISOString()) {
  return {
    timestamp,
    type: 'event_msg',
    payload: {
      type: 'token_count',
      rate_limits: {
        primary: {
          used_percent: used,
          window_minutes: 300,
          resets_at: resetsAt,
        },
        plan_type: planType,
        ...(reached ? { rate_limit_reached_type: 'primary' } : {}),
      },
    },
  };
}

function installProcessShims() {
  const shimRoot = makeTempSync('app-codex-missed-turn-end-shims-');
  const binDir = path.join(shimRoot, 'bin');
  const fakeLog = path.join(shimRoot, 'commands.log');
  const fakePane = path.join(shimRoot, 'pane');
  const fakeSessionsFile = path.join(shimRoot, 'sessions');
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(fakePane, IDLE_PANE);
  fs.writeFileSync(fakeSessionsFile, '');
  const fakeScript = `#!/usr/bin/env bash
set -eu
cmd="$(basename "$0")"
echo "$cmd $*" >> "$FAKE_LOG"
case "$cmd:\${1:-}" in
  tmux:new-session)
    sess=""
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "-s" ]; then sess="$arg"; break; fi
      prev="$arg"
    done
    if [ -n "$sess" ] && ! grep -Fxq "$sess" "$FAKE_SESSIONS_FILE" 2>/dev/null; then
      printf '%s\\n' "$sess" >> "$FAKE_SESSIONS_FILE"
    fi
    ;;
  tmux:kill-session)
    target=""
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "-t" ]; then target="$arg"; break; fi
      prev="$arg"
    done
    target="\${target#=}"
    target="\${target%:}"
    if [ -n "$target" ] && [ -f "$FAKE_SESSIONS_FILE" ]; then
      grep -Fxv "$target" "$FAKE_SESSIONS_FILE" > "$FAKE_SESSIONS_FILE.tmp" || true
      mv "$FAKE_SESSIONS_FILE.tmp" "$FAKE_SESSIONS_FILE"
    fi
    ;;
  tmux:list-sessions)
    if [ -f "$FAKE_SESSIONS_FILE" ]; then cat "$FAKE_SESSIONS_FILE"; fi
    ;;
  tmux:capture-pane)
    cat "$FAKE_PANE"
    ;;
  tmux:load-buffer)
    buf="default"
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "-b" ]; then buf="$arg"; break; fi
      prev="$arg"
    done
    tee -a "$FAKE_LOG" > "$FAKE_PANE.buf.$buf"
    ;;
  tmux:paste-buffer)
    buf="default"
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "-b" ]; then buf="$arg"; break; fi
      prev="$arg"
    done
    if [ -f "$FAKE_PANE.buf.$buf" ]; then
      text="$(head -n 1 "$FAKE_PANE.buf.$buf")"
      printf 'OpenAI Codex (v0.0.0-test)\\n› %s\\n? for shortcuts\\n' "$text" > "$FAKE_PANE"
    fi
    ;;
  tmux:send-keys)
    for arg in "$@"; do
      if [ "$arg" = "Enter" ]; then
        printf 'OpenAI Codex (v0.0.0-test)\\n› Ask Codex to do anything\\n? for shortcuts\\n' > "$FAKE_PANE"
        break
      fi
    done
    ;;
  systemd-run:*)
    exit 1
    ;;
  systemctl:*)
    exit 0
    ;;
  codex:--version)
    echo codex-test
    ;;
  claude:--version)
    echo claude-test
    ;;
  claude:auth)
    echo '{"loggedIn":true}'
    ;;
esac
`;
  for (const name of ['tmux', 'systemd-run', 'systemctl', 'codex', 'claude', 'gh', 'agy', 'tailscale']) {
    fs.writeFileSync(path.join(binDir, name), fakeScript, { mode: 0o755 });
  }
  process.env.PATH = `${binDir}:${process.env.PATH || ''}`;
  process.env.FAKE_LOG = fakeLog;
  process.env.FAKE_PANE = fakePane;
  process.env.FAKE_SESSIONS_FILE = fakeSessionsFile;
  return { shimRoot, binDir, fakeLog, fakePane, fakeSessionsFile };
}

const PROCESS_SHIMS = installProcessShims();

async function createHarness(options = {}) {
  const root = await makeTemp('app-codex-missed-turn-end-');
  const hubStateDir = path.join(root, 'hub-state');
  const machineStateDir = path.join(root, 'machine-state');
  const accountDir = path.join(root, 'codex-account');
  const originDir = path.join(root, 'origin.git');
  const worktree = path.join(root, 'project');
  await fsp.mkdir(hubStateDir, { recursive: true });
  await fsp.mkdir(machineStateDir, { recursive: true });
  await fsp.writeFile(path.join(machineStateDir, 'machine.json'), JSON.stringify({ agent_transport: 'terminal' }));
  await fsp.mkdir(accountDir, { recursive: true });
  await fsp.mkdir(originDir, { recursive: true });
  await fsp.mkdir(worktree, { recursive: true });
  execFileSync('git', ['init', '--bare', '-b', 'main', originDir]);
  execFileSync('git', ['-C', worktree, 'init', '-b', 'main']);
  execFileSync('git', ['-C', worktree, 'config', 'user.email', 'test@example.com']);
  execFileSync('git', ['-C', worktree, 'config', 'user.name', 'Test User']);
  execFileSync('git', ['-C', worktree, 'commit', '--allow-empty', '-m', 'init']);
  execFileSync('git', ['-C', worktree, 'remote', 'add', 'origin', originDir]);
  execFileSync('git', ['-C', worktree, 'push', '-u', 'origin', 'main']);

  const secret = options.secret || 'codex-missed-turn-secret';
  const secretFile = path.join(root, 'machine.secret');
  await fsp.writeFile(secretFile, secret, { mode: 0o600 });

  const models = path.join(hubStateDir, 'models');
  const modelsCache = path.join(hubStateDir, 'models-cache.json');
  await fsp.writeFile(modelsCache, JSON.stringify({ models: [] }));

  const hubPort = await freePort();
  const hubUrl = `http://127.0.0.1:${hubPort}/wheelchair`;

  const fakeSessionsFile = PROCESS_SHIMS.fakeSessionsFile;
  const panes = new Map();
  const tmuxCalls = [];
  let tmuxHandler = null;
  const liveSessions = new Set();
  const readFakeSessions = () => {
    try {
      const text = fs.readFileSync(fakeSessionsFile, 'utf8');
      return new Set(text.split('\n').map((s) => s.trim()).filter(Boolean));
    } catch {
      return new Set();
    }
  };
  const writeFakeSessions = (set) => {
    fs.writeFileSync(fakeSessionsFile, [...set].join('\n') + (set.size ? '\n' : ''), 'utf8');
  };
  const accounts = options.accounts || [
    { id: 'default-gpt', cli: 'codex', logged_in: true },
  ];

  function attachMachineStubs(m) {
    const tmuxBuffers = new Map();
    m.tmux = (args, opts) => {
      tmuxCalls.push({ args, input: opts?.input });
      if (tmuxHandler) {
        const custom = tmuxHandler(args, opts);
        if (custom) return custom;
      }
      const cmd = args[0];
      if (cmd === 'list-sessions') {
        const current = new Set([...liveSessions, ...readFakeSessions()]);
        return { ok: true, status: 0, stdout: [...current].join('\n') + (current.size ? '\n' : ''), stderr: '' };
      }
      if (cmd === 'new-session') {
        const sIdx = args.indexOf('-s');
        if (sIdx >= 0 && args[sIdx + 1]) {
          liveSessions.add(args[sIdx + 1]);
          const current = readFakeSessions();
          current.add(args[sIdx + 1]);
          writeFakeSessions(current);
        }
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      if (cmd === 'kill-session') {
        const tIdx = args.indexOf('-t');
        const target = tIdx >= 0 ? String(args[tIdx + 1] || '').replace(/^=/, '').replace(/:$/, '') : '';
        liveSessions.delete(target);
        const current = readFakeSessions();
        current.delete(target);
        writeFakeSessions(current);
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      if (cmd === 'display-message' && args.at(-1) === '#{session_name}\t#{pid}\t#{window_id}\t#{pane_id}\t#{pane_dead}') {
        const name = targetSession(args[args.indexOf('-t') + 1]);
        const live = liveSessions.has(name) || readFakeSessions().has(name);
        return { ok: live, status: live ? 0 : 1, stdout: live ? `${name}\t2468\t@1\t%1\t0\n` : '', stderr: '' };
      }
      if (cmd === 'capture-pane') {
        const tIdx = args.indexOf('-t');
        const target = tIdx >= 0 ? targetSession(args[tIdx + 1]) : '';
        return { ok: true, status: 0, stdout: panes.get(target) ?? IDLE_PANE, stderr: '' };
      }
      if (cmd === 'load-buffer') {
        const bIdx = args.indexOf('-b');
        const buf = bIdx >= 0 && args[bIdx + 1] ? args[bIdx + 1] : 'default';
        tmuxBuffers.set(buf, String(opts?.input ?? ''));
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      if (cmd === 'paste-buffer') {
        const bIdx = args.indexOf('-b');
        const buf = bIdx >= 0 && args[bIdx + 1] ? args[bIdx + 1] : 'default';
        const tIdx = args.indexOf('-t');
        const target = tIdx >= 0 ? targetSession(args[tIdx + 1]) : '';
        if (tmuxBuffers.has(buf) && target) {
          const firstLine = tmuxBuffers.get(buf).split('\n')[0];
          panes.set(target, `OpenAI Codex (v0.0.0-test)\n› ${firstLine}\n? for shortcuts\n`);
        }
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      if (cmd === 'send-keys') {
        if (args.includes('Enter')) {
          const tIdx = args.indexOf('-t');
          const target = tIdx >= 0 ? targetSession(args[tIdx + 1]) : '';
          if (target) panes.set(target, IDLE_PANE);
        }
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      return { ok: true, status: 0, stdout: '', stderr: '' };
    };
    m.pane = (name) => panes.get(name) ?? IDLE_PANE;
    m.status = () => ({
      version: m.version,
      follow_update_protocol: 2,
      codex: { installed: true, logged_in: true },
      claude: { installed: true, logged_in: true },
      accounts,
      account_inventory: { complete: true, slots: accounts.map((a) => a.id).filter((id) => id !== 'default-gpt') },
      recipes: { claude: false, gpt: false, gemini: false, kimi: false, openrouter: false },
      sessions: m.sessionList(),
    });
    return m;
  }

  async function spawnMachine(overrideOpts = {}) {
    const m = attachMachineStubs(new MachineService({
      stateDir: machineStateDir,
      host: '127.0.0.1',
      port: 0,
      hubUrl,
      secretFile,
      win: { detected: null },
      pasteSettleMs: 0,
      submitVerifyTimeoutMs: 0,
      submitMaxRetries: 1,
      idleTurnGraceMs: 0,
      ...options.machineOptions,
      ...overrideOpts,
    }));
    await m.listen();
    return m;
  }

  async function writeMachinesFile(port) {
    const machines = {
      hub: {
        name: 'hub',
        address: '127.0.0.1',
        port,
        secret,
      },
    };
    await fsp.writeFile(path.join(hubStateDir, 'machines.json'), JSON.stringify(machines));
  }

  async function spawnHub(overrideEnv = {}) {
    return startServer({
      port: hubPort,
      stateDir: hubStateDir,
      env: {
        WHEELCHAIR_AGY: '',
        WHEELCHAIR_MODELS: models,
        WHEELCHAIR_MODELS_CACHE: modelsCache,
        ...options.serverEnv,
        ...overrideEnv,
      },
    });
  }

  let machine;
  let machineProxy;
  let server;
  try {
    machine = await spawnMachine();
    machineProxy = await startProxy(machine.config.port, null, { legacyLeadInput404: options.legacyManagedCodex !== false });
    await writeMachinesFile(machineProxy.port);
    server = await spawnHub();
  } catch (error) {
    if (machineProxy) try { await machineProxy.close(); } catch {}
    if (machine?.server) {
      machine.server.closeAllConnections?.();
      await new Promise((resolve) => machine.server.close(resolve));
    }
    throw error;
  }

  const harness = {
    root,
    hubStateDir,
    machineStateDir,
    accountDir,
    worktree,
    secret,
    secretFile,
    hubPort,
    hubUrl,
    get machine() { return machine; },
    get server() { return server; },
    get proxy() { return machineProxy; },
    panes,
    tmuxCalls,
    liveSessions,
    setTmuxHandler(fn) { tmuxHandler = fn; },
    async installProxy(intercept) {
      machineProxy.setIntercept(intercept);
      return machineProxy;
    },
    async runWithStoppedHub(fn) {
      await server.stop();
      const tmpHub = new Hub({
        stateDir: hubStateDir,
        queueRetryInterval: 60000,
      });
      await tmpHub.init();
      try {
        return await fn(tmpHub);
      } finally {
        await tmpHub.close();
        server = await spawnHub();
      }
    },
    async stopMachine() {
      machine.server.closeAllConnections?.();
      await new Promise(resolve => machine.server.close(resolve));
    },
    async startMachine() {
      machine = await spawnMachine();
      machineProxy.setTargetPort(machine.config.port);
    },
    async restart({ restartHub = true, restartMachine = true, serverEnv = {}, machineOptions = {} } = {}) {
      if (restartMachine) {
        while (machine.startingNames?.size) await Promise.allSettled([...machine.startingNames.values()]);
      }
      if (restartHub) await server.stop();
      if (restartMachine && machine.server) {
        machine.server.closeAllConnections?.();
        await new Promise((resolve) => machine.server.close(resolve));
      }
      if (restartMachine) {
        machine = await spawnMachine(machineOptions);
        machineProxy.setTargetPort(machine.config.port);
      }
      await writeMachinesFile(machineProxy.port);
      if (restartHub) {
        server = await spawnHub(serverEnv);
      }
    },
    async api(route, reqOptions = {}) {
      const method = reqOptions.method || 'GET';
      const headers = {};
      if (reqOptions.secret) headers['x-wheelchair-machine-secret'] = reqOptions.secret;
      else {
        headers['x-graph-token'] = server.token;
        if (method !== 'GET') headers.origin = new URL(server.url).origin;
      }
      if (reqOptions.body !== undefined) headers['content-type'] = 'application/json';
      const url = new URL(`${server.url}/api${route}`);
      if (method === 'GET') url.searchParams.set('token', server.token);
      const response = await fetch(url, {
        method,
        headers,
        body: reqOptions.body === undefined ? undefined : JSON.stringify(reqOptions.body),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
    async close() {
      while (machine.startingNames?.size) await Promise.allSettled([...machine.startingNames.values()]);
      await server.stop();
      await machineProxy.close();
      if (machine.server?.listening) {
        machine.server.closeAllConnections?.();
        await new Promise((resolve) => machine.server.close(resolve));
      }
    },
  };
  return harness;
}

function targetSession(target) { return String(target || '').replace(/^=/, '').split(':')[0]; }

async function waitFor(fn, { timeoutMs = 15000, intervalMs = 25, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

async function startBoundCodexThread(h, { codexThreadId = `codex-${crypto.randomUUID().slice(0, 8)}`, message } = {}) {
  await h.api('/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
  const created = await h.api('/threads', {
    method: 'POST',
    body: { project: h.worktree, cli: 'codex', ...(message ? { message } : {}) },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const thread = created.body;
  const lead = thread.sessions[0];
  const mSession = h.machine.sessions[lead.name];
  assert.ok(mSession, 'machine recorded lead session');
  mSession.account_dir = h.accountDir;

  const rollout = rolloutPath(h.accountDir, codexThreadId);
  appendRollout(rollout, [
    { timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: codexThreadId } },
    taskStartedRow('turn-role-0'),
    userMessageRow('turn-role-0', '[wc:role] Role: lead'),
    taskCompleteRow('turn-role-0'),
  ]);

  h.panes.set(lead.name, IDLE_PANE);
  await h.machine.pollReadiness();
  await waitFor(async () => {
    const detail = await h.api(`/threads/${thread.id}/chat`);
    return detail.body.thread.sessions[0]?.ready === true;
  }, { label: 'lead ready' });

  await h.machine.hook(lead.name, {
    type: 'turn-ended',
    'thread-id': codexThreadId,
    'input-messages': ['[wc:role] Role: lead'],
    'last-assistant-message': 'Ready.',
  });
  await waitFor(async () => {
    const mBound = h.machine.sessions[lead.name];
    if (mBound?.codex_thread_id !== codexThreadId || mBound?.source_transcript !== rollout) return false;
    const detail = await h.api(`/threads/${thread.id}/chat`);
    return detail.body.thread.sessions[0]?.turn_ended === true;
  }, { label: 'lead bound on machine and turn_ended on hub' });

  return { threadId: thread.id, leadName: lead.name, codexThreadId, rollout };
}

async function saveReviewerResult(h, leadName, attemptId, reportText) {
  const started = await h.api('/machine/session', {
    method: 'POST',
    secret: h.secret,
    body: {
      calling_session: leadName,
      action: 'start',
      role: 'reviewer',
      cli: 'codex',
      attempt_id: attemptId,
    },
  });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const reviewerName = started.body.session.name;
  const mReviewer = h.machine.sessions[reviewerName];
  assert.ok(mReviewer, 'machine recorded reviewer session');
  mReviewer.account_dir = h.accountDir;

  const reviewerThreadId = `rev-${crypto.randomUUID().slice(0, 8)}`;
  const reviewerRollout = rolloutPath(h.accountDir, reviewerThreadId);
  appendRollout(reviewerRollout, [
    { timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: reviewerThreadId } },
  ]);

  h.panes.set(reviewerName, IDLE_PANE);
  await h.machine.pollReadiness();
  await h.machine.hook(reviewerName, {
    type: 'turn-ended',
    'thread-id': reviewerThreadId,
    'input-messages': ['[wc:role] Role: reviewer'],
    'last-assistant-message': reportText,
  });
  return reviewerName;
}

async function sendUserMessage(h, threadId, text) {
  const res = await h.api(`/threads/${threadId}/messages`, {
    method: 'POST',
    body: { text },
  });
  assert.equal(res.status, 202, JSON.stringify(res.body));
  return res.body;
}

async function startProxy(initialTargetPort, initialIntercept = null, { legacyLeadInput404 = false } = {}) {
  const port = await freePort();
  const calls = [];
  let currentTargetPort = initialTargetPort;
  let currentIntercept = initialIntercept;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks);
    let parsedBody = null;
    try { parsedBody = rawBody.length ? JSON.parse(rawBody.toString('utf8')) : null; } catch {}
    calls.push({ method: req.method, path: req.url, body: parsedBody });

    if (legacyLeadInput404 && req.url && req.url.startsWith('/v1/lead-input')) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
      return;
    }

    const forward = () => new Promise((resolve) => {
      const upstream = http.request({
        host: '127.0.0.1',
        port: currentTargetPort,
        method: req.method,
        path: req.url,
        headers: req.headers,
      }, (upRes) => {
        const upChunks = [];
        upRes.on('data', (c) => upChunks.push(c));
        upRes.on('end', () => resolve({ status: upRes.statusCode, headers: upRes.headers, body: Buffer.concat(upChunks) }));
      });
      upstream.on('error', (err) => resolve({ status: 502, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify({ error: err.message })) }));
      upstream.end(rawBody);
    });

    if (currentIntercept) {
      const handled = await currentIntercept({ req, res, rawBody, body: parsedBody, forward });
      if (handled === true) return;
    }
    const result = await forward();
    if (!res.destroyed && !res.headersSent) {
      res.writeHead(result.status, result.headers);
      res.end(result.body);
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    port,
    calls,
    server,
    setTargetPort(nextPort) { currentTargetPort = nextPort; },
    setIntercept(fn) { currentIntercept = fn; },
    close: () => {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}


module.exports = { createHarness, waitFor, startBoundCodexThread, rolloutPath, appendRollout, userMessageRow, taskStartedRow, taskCompleteRow, turnAbortedRow, rateLimitRow, IDLE_PANE, WORKING_PANE };
