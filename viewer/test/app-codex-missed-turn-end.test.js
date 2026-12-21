'use strict';

require('./helpers/isolate-models');

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const { makeTemp, makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../../machine/service');
const { Hub } = require('../app/hub.js');
const { strip: stripFollowThrough } = require('../app/follow-through');
const sessionsModule = require('../app/sessions.js');
const { freePort, startServer } = require('./helpers/server.js');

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
      if (machine.server) {
        machine.server.closeAllConnections?.();
        await new Promise((resolve) => machine.server.close(resolve));
      }
    },
  };
  return harness;
}

function targetSession(target) { return String(target || '').replace(/^=/, '').split(':')[0]; }

async function waitFor(fn, { timeoutMs = 4000, intervalMs = 25, label = 'condition' } = {}) {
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

test('harness boots isolated hub and MachineService and binds Codex lead', { timeout: 30000 }, async () => {
  const h = await createHarness();
  try {
    const res = await h.api('/threads');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { threads: [], revoke_notices: [] });
    const bound = await startBoundCodexThread(h);
    assert.equal(h.machine.sessions[bound.leadName].codex_thread_id, bound.codexThreadId);
    assert.equal(h.machine.sessions[bound.leadName].source_transcript, bound.rollout);
  } finally {
    await h.close();
  }
});

function pastedPayloads(h, needle) {
  return h.tmuxCalls.filter((c) => c.args[0] === 'load-buffer' && typeof c.input === 'string' && (!needle || c.input.includes(needle)));
}

function lastPastedText(h, needle) {
  const hits = pastedPayloads(h, needle);
  assert.ok(hits.length > 0, `expected pasted payload matching ${needle}`);
  return hits[hits.length - 1].input;
}

function assertNoPrivateSessionFields(sessionObj) {
  for (const key of ['managed_turn_generation', 'managed_turn_guard', 'handled_managed_generations', 'managed_turn']) {
    assert.equal(Object.hasOwn(sessionObj, key), false, `private session field leaked: ${key}`);
  }
}

function assertNoPrivateQueueFields(entry) {
  for (const key of ['_managed_retry', 'guard', 'generation', 'delivery_id', 'pending_submit', 'retry_count', 'raw_text', 'private_text']) {
    assert.equal(Object.hasOwn(entry, key), false, `private queue field leaked: ${key}`);
  }
}

function assertPublicQueuePrivacy(detailBody, listBody, privateTokens = []) {
  const detailSessions = detailBody?.thread?.sessions || [];
  const listThreads = listBody?.threads || [];
  const publicQueuePayloads = [];
  for (const s of detailSessions) {
    assertNoPrivateSessionFields(s);
    for (const q of s.queue || []) {
      assertNoPrivateQueueFields(q);
      publicQueuePayloads.push(q);
    }
  }
  for (const q of Object.values(detailBody?.queues || detailBody?.thread?.queues || {}).flat()) {
    assertNoPrivateQueueFields(q);
    publicQueuePayloads.push(q);
  }
  for (const t of listThreads) {
    for (const s of t.sessions || []) {
      assertNoPrivateSessionFields(s);
      for (const q of s.queue || []) {
        assertNoPrivateQueueFields(q);
        publicQueuePayloads.push(q);
      }
    }
    for (const q of Object.values(t.queues || {}).flat()) {
      assertNoPrivateQueueFields(q);
      publicQueuePayloads.push(q);
    }
  }
  const serialized = JSON.stringify(publicQueuePayloads);
  for (const tok of privateTokens) {
    assert.equal(serialized.includes(tok), false, `private token leaked in public queue: ${tok}`);
  }
}

function assertNoMarkers(value, markers) {
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of markers) {
    assert.equal(serialized.includes(marker), false, `synthetic marker leaked: ${marker}`);
  }
}

test('case 1: bound regular lead recovers missed rollout end, empty Enter preserves enrollment, and reports serialize one at a time', { timeout: 60000 }, async () => {
  const h = await createHarness({
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' },
  });
  try {
    const { threadId, leadName, codexThreadId, rollout } = await startBoundCodexThread(h);
    await sendUserMessage(h, threadId, 'First app turn');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'managed_turn enrolled' });
    const gen1 = h.machine.sessions[leadName].managed_turn.generation;
    assert.ok(h.tmuxCalls.some(({ args }) => args[0] === 'paste-buffer' && args[args.indexOf('-t') + 1] === `=${leadName}:@1.%1`), 'managed legacy submit uses the physical pane target');

    h.panes.set(leadName, WORKING_PANE);
    await saveReviewerResult(h, leadName, 'att-1', 'REVIEW_REPORT_ONE');
    await saveReviewerResult(h, leadName, 'att-2', 'REVIEW_REPORT_TWO');

    const keyRes = await h.api(`/sessions/${leadName}/keys`, {
      method: 'POST',
      body: { keys: 'Enter' },
    });
    assert.equal(keyRes.status, 200);
    assert.equal(h.machine.sessions[leadName].managed_turn?.generation, gen1, 'empty Enter preserves original enrollment');
    assert.equal(h.machine.sessions[leadName].managed_turn?.invalidated, false);

    let preparedCompletion = null;
    await h.installProxy(async ({ req, res, forward }) => {
      if (req.url.includes(`/v1/managed-turns/${leadName}/recover`)) {
        const result = await forward();
        try {
          const parsed = JSON.parse(result.body.toString('utf8'));
          if (parsed?.completion?.delivery_id && !preparedCompletion) {
            preparedCompletion = parsed.completion;
          }
        } catch {}
        res.writeHead(result.status, result.headers);
        res.end(result.body);
        return true;
      }
      return false;
    });

    h.panes.set(leadName, IDLE_PANE);
    appendRollout(rollout, [
      taskStartedRow('turn-app-1'),
      userMessageRow('turn-app-1', lastPastedText(h, 'First app turn')),
      taskCompleteRow('turn-app-1'),
    ]);

    const firstSubmitId = h.machine.sessions[leadName].managed_turn.submit_id;
    await waitFor(() => pastedPayloads(h, 'REVIEW_REPORT_ONE').length === 1, { label: 'first report submitted once' });
    assert.deepEqual((await h.machine.getSubmissionStatus(leadName, firstSubmitId)).submission, { id: firstSubmitId, state: 'done' });
    assert.ok(preparedCompletion?.delivery_id, 'captured actual prepared completion/delivery ID before report 1 changed generation');
    assert.equal(pastedPayloads(h, 'REVIEW_REPORT_TWO').length, 0, 'second report held while first report turn active');

    // Old generation recover returns null once report 1 changed generation
    const oldRecover = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/managed-turns/${leadName}/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': h.secret },
      body: JSON.stringify({ generation: gen1 }),
    });
    assert.equal(oldRecover.status, 200);
    assert.equal((await oldRecover.json()).completion, null, 'old generation recover returns null');

    // Replay prepared completion through /machine/events plural -> deduped, cannot release second report
    const replayRes = await h.api('/machine/events', {
      method: 'POST',
      secret: h.secret,
      body: { ...preparedCompletion, delivery_id: preparedCompletion.delivery_id },
    });
    assert.equal(replayRes.status, 200, JSON.stringify(replayRes.body));
    assert.equal(replayRes.body?.duplicate, true, 'replay returns dedup confirmation');

    // Late genuine notification for turn-app-1 cannot release second report
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-app-1',
      'input-messages': ['First app turn'],
      'last-assistant-message': 'Done 1',
    });
    assert.equal(pastedPayloads(h, 'REVIEW_REPORT_TWO').length, 0, 'stale replay and suppressed genuine notification cannot release second report');

    appendRollout(rollout, [
      taskStartedRow('turn-report-1'),
      userMessageRow('turn-report-1', lastPastedText(h, 'REVIEW_REPORT_ONE')),
      taskCompleteRow('turn-report-1'),
    ]);
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-report-1',
      'input-messages': [lastPastedText(h, 'REVIEW_REPORT_ONE')],
      'last-assistant-message': 'Ack report 1',
    });
    await waitFor(() => pastedPayloads(h, 'REVIEW_REPORT_TWO').length === 1, { label: 'second report submitted once after first report turn ends' });
    assert.equal(pastedPayloads(h, 'REVIEW_REPORT_ONE').length, 1);
  } finally {
    await h.close();
  }
});

test('case 2: stale generation, missing enrollment, newer terminal turn hold queue; legacy end advances; bidirectional upgrade and ambiguous submit', { timeout: 30000 }, async () => {
  const h = await createHarness({
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' },
  });
  try {
    const { threadId, leadName, codexThreadId, rollout } = await startBoundCodexThread(h);
    await sendUserMessage(h, threadId, 'Guarded turn');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'enrolled' });
    let injectStale = true;
    let staleReplies = 0;
    await h.installProxy(async ({ req, res }) => {
      if (!injectStale || !req.url.endsWith(`/${leadName}/recover`)) return false;
      staleReplies++;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        completion: {
          type: 'turn-ended', session: leadName, generation: 'synthetic-stale-generation',
          delivery_id: 'synthetic-stale-delivery', turn_end_seq: 99,
        },
      }));
      return true;
    });
    await saveReviewerResult(h, leadName, 'att-c2', 'CASE2_QUEUED_REPORT');

    await waitFor(() => staleReplies > 0, { label: 'stale response returned to queue recovery' });
    const barrier = await h.api(`/sessions/${leadName}/keys`, { method: 'POST', body: { keys: 'Escape' } });
    assert.equal(barrier.status, 200);
    assert.equal(pastedPayloads(h, 'CASE2_QUEUED_REPORT').length, 0);
    injectStale = false;

    // Newer terminal turn in rollout holds queue
    appendRollout(rollout, [
      taskStartedRow('turn-c2-1'),
      userMessageRow('turn-c2-1', lastPastedText(h, 'Guarded turn')),
      taskCompleteRow('turn-c2-1'),
      taskStartedRow('turn-c2-newer'),
      userMessageRow('turn-c2-newer', 'Newer terminal turn'),
    ]);
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(pastedPayloads(h, 'CASE2_QUEUED_REPORT').length, 0, 'newer terminal turn holds queue');

    // Genuine legacy end still advances queue
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-c2-newer',
      'input-messages': ['Newer terminal turn'],
      'last-assistant-message': 'Done newer',
    });
    await waitFor(() => pastedPayloads(h, 'CASE2_QUEUED_REPORT').length === 1, { label: 'legacy genuine end advances queue' });

    // Old hub ordinary submit used with new machine does not enroll managed_turn
    appendRollout(rollout, [
      taskStartedRow('turn-c2-rep'),
      userMessageRow('turn-c2-rep', lastPastedText(h, 'CASE2_QUEUED_REPORT')),
      taskCompleteRow('turn-c2-rep'),
    ]);
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-c2-rep',
      'input-messages': ['CASE2_QUEUED_REPORT'],
      'last-assistant-message': 'Done rep',
    });
    const oldHubSubmit = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/sessions/${leadName}/submit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': h.secret },
      body: JSON.stringify({ text: 'Old hub ordinary submit', submit_id: 'old-hub-1' }),
    });
    assert.equal(oldHubSubmit.status, 200);
    assert.equal(h.machine.sessions[leadName].managed_turn?.invalidated ?? true, true, 'old hub submit does not enroll managed_turn');

    // New hub + explicitly unsupported old machine (404/501) falls back only for unguarded input, not guarded; ambiguous 502 never falls back
    let mode = 'unsupported';
    const proxy = await h.installProxy(async ({ req, res }) => {
      if (req.url.includes('/v1/managed-turns/') && req.url.endsWith('/submit')) {
        if (mode === 'unsupported') {
          res.writeHead(404, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'not found' }));
          return true;
        }
        if (mode === 'ambiguous') {
          res.writeHead(502, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'ambiguous gateway failure' }));
          return true;
        }
      }
      return false;
    });
    appendRollout(rollout, [
      taskStartedRow('turn-old-hub-1'),
      userMessageRow('turn-old-hub-1', lastPastedText(h, 'Old hub ordinary submit')),
      taskCompleteRow('turn-old-hub-1'),
    ]);
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-old-hub-1',
      'input-messages': ['Old hub ordinary submit'],
      'last-assistant-message': 'Done old hub',
    });
    await sendUserMessage(h, threadId, 'Unguarded fallback prompt');
    await waitFor(() => pastedPayloads(h, 'Unguarded fallback prompt').length === 1, { label: 'unguarded falls back on 404/501' });

    // The old machine cannot acknowledge enrollment for the fallback turn.
    const recoverCalls = () => proxy.calls.filter(call => call.path.endsWith(`/${leadName}/recover`)).length;
    const recoverCallsBefore = recoverCalls();
    await sendUserMessage(h, threadId, 'Queued during an unenrolled turn');
    appendRollout(rollout, [
      taskStartedRow('turn-unguarded-1'),
      userMessageRow('turn-unguarded-1', lastPastedText(h, 'Unguarded fallback prompt')),
      taskCompleteRow('turn-unguarded-1'),
    ]);
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(recoverCalls(), recoverCallsBefore);
    assert.equal(pastedPayloads(h, 'Queued during an unenrolled turn').length, 0);
    await h.machine.hook(leadName, {
      type: 'turn-ended', 'thread-id': codexThreadId, 'turn-id': 'turn-unguarded-1',
    });
    await waitFor(() => pastedPayloads(h, 'Queued during an unenrolled turn').length === 1, { label: 'genuine end releases legacy queue' });

    // A paste can be observed before the legacy submit response reaches the
    // hub. Finish that dispatch before switching the proxy to the next case.
    await waitFor(async () => {
      const detail = await h.api(`/threads/${threadId}/chat`);
      const lead = detail.body.thread.sessions.find(s => s.name === leadName);
      return lead.queue.length === 0 && lead.turn_ended === false;
    }, { label: 'legacy submit recorded by hub' });
    mode = 'ambiguous';
    const legacyCallsBefore = proxy.calls.filter((c) => c.path.includes('/v1/sessions/') && c.path.endsWith('/submit')).length;
    appendRollout(rollout, [
      taskStartedRow('turn-legacy-queued'),
      userMessageRow('turn-legacy-queued', lastPastedText(h, 'Queued during an unenrolled turn')),
      taskCompleteRow('turn-legacy-queued'),
    ]);
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-legacy-queued',
    });
    await sendUserMessage(h, threadId, 'Ambiguous no fallback prompt');
    await waitFor(() => proxy.calls.filter(call =>
      call.path.endsWith(`/managed-turns/${leadName}/submit`) && call.body?.text.includes('Ambiguous no fallback prompt')).length >= 2,
    { label: 'managed submit retried after ambiguous response' });
    const legacyCallsAfter = proxy.calls.filter((c) => c.path.includes('/v1/sessions/') && c.path.endsWith('/submit')).length;
    assert.equal(legacyCallsAfter, legacyCallsBefore, 'ambiguous managed submit does not fall back to legacy submit');
  } finally {
    await h.close();
  }
});

test('case 3: recovery progresses while hub thread lock is held and finishes without waiting for blocked hook relay', { timeout: 30000 }, async () => {
  const h = await createHarness({
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' },
  });
  try {
    const { threadId, leadName, codexThreadId, rollout } = await startBoundCodexThread(h);
    await sendUserMessage(h, threadId, 'Lock test turn');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'enrolled' });

    // Queue the report before arming the /recover gate so its own hook relay does not block on the held thread lock.
    await saveReviewerResult(h, leadName, 'att-c3', 'C3_QUEUED_REPORT');

    // Now hub retryQueues holds hub.withThread while calling /v1/managed-turns/:name/recover
    let releaseRecover = () => {};
    let recoverIntercepted = false;
    const recoverGate = new Promise((resolve) => { releaseRecover = resolve; });
    let recoverResponse;
    let hookPromise;
    let hookRelayed = false;

    try {
      await h.installProxy(async ({ req, res, forward }) => {
        if (req.url.includes(`/v1/managed-turns/${leadName}/recover`) && !recoverIntercepted) {
          recoverIntercepted = true;
          await recoverGate;
          const result = await forward();
          recoverResponse = { status: result.status, body: JSON.parse(result.body.toString('utf8')) };
          res.writeHead(result.status, result.headers);
          res.end(result.body);
          return true;
        }
        return false;
      });

      await waitFor(() => recoverIntercepted, { label: 'hub holds the thread lock on recovery request' });

      const stepId = 'synthetic-step-c3';
      appendRollout(rollout, [
        taskStartedRow('turn-c3-1'),
        userMessageRow('turn-c3-1', lastPastedText(h, 'Lock test turn')),
        {
          timestamp: new Date().toISOString(),
          type: 'response_item',
          payload: { type: 'function_call', name: 'exec_command', arguments: '{"cmd":"true"}', call_id: stepId },
        },
        taskCompleteRow('turn-c3-1'),
      ]);
      hookPromise = h.machine.hook(leadName, {
        type: 'turn-ended',
        'thread-id': codexThreadId,
        'turn-id': 'turn-c3-1',
        'last-assistant-message': 'Done c3',
      }).then(result => {
        hookRelayed = true;
        return result;
      });

      const eventDir = path.join(h.machineStateDir, 'spool', 'events');
      await waitFor(async () => {
        const events = await Promise.all((await fsp.readdir(eventDir)).filter(file => file.endsWith('.json'))
          .map(async file => JSON.parse(await fsp.readFile(path.join(eventDir, file), 'utf8'))));
        return events.some(event => event.session === leadName && event.type === 'step' && event.step.id === stepId)
          && events.some(event => event.session === leadName && event.type === 'turn-ended' && event['turn-id'] === 'turn-c3-1');
      }, { label: 'genuine hook and flushed step prepared locally' });
      assert.equal(hookRelayed, false, 'hub lock is still blocking the ordinary relay');
      releaseRecover();
      await waitFor(() => recoverResponse, { label: 'bounded recovery replied while ordinary relay was pending' });
      assert.deepEqual(recoverResponse, { status: 200, body: { completion: null } });
      assert.equal((await hookPromise).ok, true);
    } finally {
      releaseRecover();
      if (hookPromise) await hookPromise.catch(() => {});
    }
    await waitFor(() => pastedPayloads(h, 'C3_QUEUED_REPORT').length === 1, { label: 'queued report delivered after arbitration' });

    // Ordinary genuine delivery still works
    appendRollout(rollout, [
      taskStartedRow('turn-c3-rep'),
      userMessageRow('turn-c3-rep', lastPastedText(h, 'C3_QUEUED_REPORT')),
      taskCompleteRow('turn-c3-rep'),
    ]);
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-c3-rep',
      'input-messages': [lastPastedText(h, 'C3_QUEUED_REPORT')],
      'last-assistant-message': 'Done c3 rep',
    });
    await sendUserMessage(h, threadId, 'Followup genuine turn');
    await waitFor(() => pastedPayloads(h, 'Followup genuine turn').length === 1, { label: 'ordinary delivery works' });
  } finally {
    await h.close();
  }
});

test('case 4: prepared end fetched fresh after restart preserves event ID while active holds block recovery', { timeout: 30000 }, async () => {
  const h = await createHarness({
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' },
  });
  try {
    const { threadId, leadName, rollout } = await startBoundCodexThread(h);
    await sendUserMessage(h, threadId, 'Restart recovery turn');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'enrolled' });
    const generation = h.machine.sessions[leadName].managed_turn.generation;

    appendRollout(rollout, [
      taskStartedRow('turn-c4-1'),
      userMessageRow('turn-c4-1', lastPastedText(h, 'Restart recovery turn')),
      taskCompleteRow('turn-c4-1'),
    ]);

    // Active hold (compacting) blocks recovery before it clears
    h.machine.sessions[leadName].compacting = { started_at: Date.now() };
    const blockedRes = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/managed-turns/${leadName}/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': h.secret },
      body: JSON.stringify({ generation }),
    });
    const blockedBody = await blockedRes.json();
    assert.equal(blockedBody.completion, null, 'active hold blocks recovery');

    delete h.machine.sessions[leadName].compacting;
    const preparedRes = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/managed-turns/${leadName}/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': h.secret },
      body: JSON.stringify({ generation }),
    });
    const preparedBody = await preparedRes.json();
    assert.ok(preparedBody.completion?.delivery_id, 'prepared end created with delivery_id');
    const eventId = preparedBody.completion.delivery_id;

    await h.restart({ restartHub: true, restartMachine: true, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' } });
    const afterRestartRes = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/managed-turns/${leadName}/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': h.secret },
      body: JSON.stringify({ generation }),
    });
    const afterRestartBody = await afterRestartRes.json();
    assert.equal(afterRestartBody.completion?.delivery_id, eventId, 'prepared end preserves event ID across restart');
  } finally {
    await h.close();
  }
});

test('case 5: dropped submit reply retains the actual payload and hides pending retry state', { timeout: 30000 }, async () => {
  const h = await createHarness({ serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' } });
  try {
    const { threadId, leadName, rollout } = await startBoundCodexThread(h);
    await sendUserMessage(h, threadId, 'Turn before dropped reply');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'enrolled' });

    const report = 'SYNTHETIC_REPORT_5';
    const firstStyleText = 'SYNTHETIC_STYLE_BEFORE_RETRY';
    const nextStyleText = 'SYNTHETIC_STYLE_AFTER_RETRY';
    const style = { length: 'short', lists: 'when-helpful', terms: 'build-up', never_say: [] };
    const firstStyle = await h.api('/settings/style', { method: 'PUT', body: { ...style, text: firstStyleText } });
    assert.equal(firstStyle.status, 200);

    let accepted;
    let allowRetry = false;
    const submissions = [];
    await h.installProxy(async ({ req, res, body, forward }) => {
      if (!req.url.includes(`/v1/managed-turns/${leadName}/submit`) || !body?.text?.includes(report)) return false;
      submissions.push(body);
      if (!accepted) {
        const result = await forward();
        assert.equal(result.status, 200);
        accepted = body;
      } else if (allowRetry) {
        return false;
      }
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'dropped fixture acknowledgment' }));
      return true;
    });

    await saveReviewerResult(h, leadName, 'att-c5', report);
    appendRollout(rollout, [
      taskStartedRow('turn-c5-1'),
      userMessageRow('turn-c5-1', lastPastedText(h, 'Turn before dropped reply')),
      taskCompleteRow('turn-c5-1'),
    ]);

    const storedLead = async () => {
      const stored = JSON.parse(await fsp.readFile(path.join(h.hubStateDir, 'threads', `${threadId}.json`), 'utf8'));
      return stored.sessions.find(session => session.name === leadName);
    };
    const pending = await waitFor(async () => (await storedLead()).queue[0]?._managed_retry, { label: 'private retry state saved' });
    assert.equal(pending.text, accepted.text);
    assert.equal(pending.style_version, firstStyle.body.style_version);
    assert.ok(accepted.text.includes(firstStyleText));

    const detail = await h.api(`/threads/${threadId}/chat`);
    const list = await h.api('/threads');
    const listed = list.body.threads.find(thread => thread.id === threadId);
    for (const thread of [detail.body.thread, listed]) {
      assert.ok(thread.sessions.find(session => session.name === leadName).queue.some(entry => entry.text.includes(report)));
      assert.ok(thread.queues[leadName].some(entry => entry.text.includes(report)));
    }
    assertPublicQueuePrivacy(detail.body, list.body, [firstStyleText]);

    const nextStyle = await h.api('/settings/style', { method: 'PUT', body: { ...style, text: nextStyleText } });
    assert.equal(nextStyle.status, 200);
    assert.ok(nextStyle.body.style_version > firstStyle.body.style_version);
    allowRetry = true;
    const sent = await waitFor(async () => {
      const after = await h.api(`/threads/${threadId}/chat`);
      return after.body.thread.sent.find(entry => entry.text.includes(report));
    }, { label: 'original payload saved in sent history' });
    assert.deepEqual(submissions.at(-1), accepted);
    assert.equal(sent.text, accepted.text);
    assert.equal((await storedLead()).style_version, firstStyle.body.style_version);
    assert.equal(pastedPayloads(h, report).length, 1);
  } finally {
    await h.close();
  }
});

test('case 6: delayed first guarded acknowledgment after genuine ended event settles history without restoring busy state and second report follows', { timeout: 30000 }, async () => {
  const h = await createHarness({
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' },
  });
  try {
    const { threadId, leadName, codexThreadId, rollout } = await startBoundCodexThread(h);
    await sendUserMessage(h, threadId, 'Turn C6');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'enrolled' });

    await saveReviewerResult(h, leadName, 'att-c6-1', 'C6_REPORT_FIRST');
    await saveReviewerResult(h, leadName, 'att-c6-2', 'C6_REPORT_SECOND');

    let firstReportGen;
    let endSavedBeforeAck = false;
    await h.installProxy(async ({ req, res, body, forward }) => {
      if (!req.url.includes(`/v1/managed-turns/${leadName}/submit`) || !body?.text?.includes('C6_REPORT_FIRST')) return false;
      if (!firstReportGen) {
        const result = await forward();
        firstReportGen = JSON.parse(result.body.toString('utf8')).generation;
        assert.ok(firstReportGen);
      } else {
        const stored = JSON.parse(await fsp.readFile(path.join(h.hubStateDir, 'threads', `${threadId}.json`), 'utf8'));
        if (stored.sessions[0].handled_managed_generations?.includes(firstReportGen)) {
          assert.equal(stored.sessions[0].turn_ended, true);
          endSavedBeforeAck = true;
          return false;
        }
      }
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'delayed/dropped ack' }));
      return true;
    });

    appendRollout(rollout, [
      taskStartedRow('turn-c6-1'),
      userMessageRow('turn-c6-1', lastPastedText(h, 'Turn C6')),
      taskCompleteRow('turn-c6-1'),
    ]);

    await waitFor(() => firstReportGen, { label: 'first report pasted and initial ack dropped' });
    const reportText = lastPastedText(h, 'C6_REPORT_FIRST');
    appendRollout(rollout, [
      taskStartedRow('turn-c6-rep1'),
      userMessageRow('turn-c6-rep1', reportText),
      taskCompleteRow('turn-c6-rep1'),
    ]);
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-c6-rep1',
      'input-messages': [lastPastedText(h, 'C6_REPORT_FIRST')],
      'last-assistant-message': 'Done C6 first',
    });

    await waitFor(() => pastedPayloads(h, 'C6_REPORT_SECOND').length === 1, { label: 'retried ack settles history without restoring busy state and second report follows' });
    assert.equal(endSavedBeforeAck, true, 'hub saved the exact genuine generation before accepting the retry acknowledgment');
    assert.equal(pastedPayloads(h, 'C6_REPORT_FIRST').length, 1);
    const detail = await h.api(`/threads/${threadId}/chat`);
    assert.equal(detail.status, 200);
    assert.ok((detail.body.thread.sent || []).some((e) => e.text?.includes('C6_REPORT_FIRST')), 'first report settled in sent history');
  } finally {
    await h.close();
  }
});

test('case 7: inferred usage limit holds queue across restart, pre-sweep retry sends Continue once without switch, genuine limit still switches', { timeout: 30000 }, async () => {
  const h = await createHarness({
    accounts: [
      { id: 'default-gpt', cli: 'codex', logged_in: true },
      { id: 'gpt-2', cli: 'codex', logged_in: true },
    ],
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '80' },
  });
  try {
    const addedAcct = await h.api('/settings/accounts', {
      method: 'POST',
      body: { provider: 'gpt', name: 'gpt-2', plan: 'pro' },
    });
    assert.equal(addedAcct.status, 201, JSON.stringify(addedAcct.body));
    const proxy = await h.installProxy(async ({ req, res }) => {
      if (req.url === '/v1/preflight') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return true;
      }
      return false;
    });
    const { threadId, leadName, codexThreadId, rollout } = await startBoundCodexThread(h);
    const initialAccount = h.machine.sessions[leadName].account || 'default-gpt';
    await sendUserMessage(h, threadId, 'Usage limit turn');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'enrolled' });
    await saveReviewerResult(h, leadName, 'att-c7', 'C7_QUEUED_REPORT');

    const futureReset = Math.floor(Date.now() / 1000) + 6;
    appendRollout(rollout, [
      taskStartedRow('turn-c7-1'),
      userMessageRow('turn-c7-1', lastPastedText(h, 'Usage limit turn')),
      rateLimitRow({ used: 100, resetsAt: futureReset, reached: true }),
      taskCompleteRow('turn-c7-1'),
    ]);

    await waitFor(async () => {
      const d = await h.api(`/threads/${threadId}/chat`);
      return Boolean(d.body.thread.sessions[0]?.limited_until);
    }, { label: 'inferred usage limit recorded on hub' });
    assert.equal(proxy.calls.filter((c) => c.path.includes('/switch')).length, 0, 'inferred recovery starts no switch');
    assert.equal(h.machine.sessions[leadName].account || 'default-gpt', initialAccount, 'account remains unchanged after inferred recovery');

    await h.restart({ restartHub: true, restartMachine: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
    assert.equal(pastedPayloads(h, 'C7_QUEUED_REPORT').length, 0, 'inferred limit holds queue across restart');
    assert.equal(pastedPayloads(h, 'Continue.').length, 0, 'inferred limit holds Continue. before expiry');

    // Wait just past expiry, then queue retry (before 60s sweep) sends Continue. before reports
    await waitFor(() => Date.now() >= (futureReset * 1000) + 150, { timeoutMs: 8000, label: 'limit expired' });
    await waitFor(async () => {
      if (pastedPayloads(h, 'Continue.').length === 1) return true;
      return false;
    }, {
      timeoutMs: 5000,
      label: `Continue. sent before reports (session=${JSON.stringify((await h.api(`/threads/${threadId}/chat`)).body.thread.sessions[0])})`,
    });
    assert.equal(pastedPayloads(h, 'C7_QUEUED_REPORT').length, 0, 'Continue. precedes queued report');

    // Actual expiry sweep (releaseLimits) must not duplicate Continue.
    await h.runWithStoppedHub(async (hub) => {
      await sessionsModule.releaseLimits(hub);
    });
    assert.equal(pastedPayloads(h, 'Continue.').length, 1, 'expiry sweep does not duplicate Continue.');

    // Genuine limit-hit still invokes the ordinary switch route when a selectable account exists
    const switchCallsBefore = proxy.calls.filter((c) => c.path.includes(`/v1/sessions/${leadName}/switch`)).length;
    await h.machine.hook(leadName, {
      type: 'limit-hit',
      'thread-id': codexThreadId,
      resets_at: futureReset + 120,
    });
    await waitFor(
      () => proxy.calls.filter((c) => c.path.includes(`/v1/sessions/${leadName}/switch`)).length > switchCallsBefore,
      { label: 'genuine limit-hit invokes ordinary switch route' },
    );
    const detail = await h.api(`/threads/${threadId}/chat`);
    assert.equal(detail.status, 200);
  } finally {
    await h.close();
  }
});

test('case 8: temporary unsent draft blocks guarded paste, clearing retries, definite refusal allows Take back, prior ambiguity preserves ID, superseded guard never falls back', { timeout: 30000 }, async () => {
  const h = await createHarness({
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' },
  });
  try {
    const { threadId, leadName, codexThreadId, rollout } = await startBoundCodexThread(h);
    await sendUserMessage(h, threadId, 'Turn C8');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'enrolled' });

    h.panes.set(leadName, draftPane('unsent user draft'));
    const queuedUserMsg = await sendUserMessage(h, threadId, 'C8_TAKEBACK_MSG');
    appendRollout(rollout, [
      taskStartedRow('turn-c8-1'),
      userMessageRow('turn-c8-1', lastPastedText(h, 'Turn C8')),
      taskCompleteRow('turn-c8-1'),
    ]);

    await new Promise((r) => setTimeout(r, 150));
    assert.equal(pastedPayloads(h, 'C8_TAKEBACK_MSG').length, 0, 'unsent draft blocks guarded paste');

    // First definite pre-paste refusal allows API Take back
    const takeBackOk = await h.api(`/threads/${threadId}/take-back`, {
      method: 'POST',
      body: { id: queuedUserMsg.id },
    });
    assert.equal(takeBackOk.status, 200, JSON.stringify(takeBackOk.body));

    // Queue another message, clear draft without another turn -> retry succeeds
    await sendUserMessage(h, threadId, 'C8_RETRY_AFTER_CLEAR');
    h.panes.set(leadName, IDLE_PANE);
    await waitFor(() => pastedPayloads(h, 'C8_RETRY_AFTER_CLEAR').length === 1, { label: 'clearing draft allows successful retry' });

    // Prior ambiguity preserves submit_id so Take back refuses with 409
    let blockWithAmbiguity = true;
    const proxy = await h.installProxy(async ({ req, res }) => {
      if (blockWithAmbiguity && req.url.includes(`/v1/managed-turns/${leadName}/submit`)) {
        res.writeHead(502, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'ambiguous' }));
        return true;
      }
      return false;
    });
    appendRollout(rollout, [
      taskStartedRow('turn-c8-retry'),
      userMessageRow('turn-c8-retry', lastPastedText(h, 'C8_RETRY_AFTER_CLEAR')),
      taskCompleteRow('turn-c8-retry'),
    ]);
    await h.machine.hook(leadName, {
      type: 'turn-ended',
      'thread-id': codexThreadId,
      'turn-id': 'turn-c8-retry',
      'input-messages': ['C8_RETRY_AFTER_CLEAR'],
      'last-assistant-message': 'Done c8 retry',
    });
    const ambigMsg = await sendUserMessage(h, threadId, 'C8_AMBIGUOUS_MSG');
    await waitFor(() => proxy.calls.some((c) => c.body?.text?.includes('C8_AMBIGUOUS_MSG')), { label: 'ambiguous submit attempted' });
    const takeBackBlocked = await h.api(`/threads/${threadId}/take-back`, {
      method: 'POST',
      body: { id: ambigMsg.id },
    });
    assert.equal(takeBackBlocked.status, 409, 'prior ambiguity preserves submit_id and blocks take-back');
    blockWithAmbiguity = false;
    proxy.setIntercept(null);

    // Superseded guard never falls back to legacy submit
    await waitFor(() => pastedPayloads(h, 'C8_AMBIGUOUS_MSG').length === 1, { label: 'ambiguous msg delivered' });
    appendRollout(rollout, [
      taskStartedRow('turn-c8-ambig'),
      userMessageRow('turn-c8-ambig', lastPastedText(h, 'C8_AMBIGUOUS_MSG')),
      taskCompleteRow('turn-c8-ambig'),
      taskStartedRow('turn-c8-superseded'),
      userMessageRow('turn-c8-superseded', 'Terminal turn superseding guard'),
    ]);
    const legacyBefore = proxy.calls.filter((c) => c.path.includes('/v1/sessions/') && c.path.endsWith('/submit')).length;
    await sendUserMessage(h, threadId, 'C8_SUPERSEDED_MSG');
    await new Promise((r) => setTimeout(r, 150));
    const legacyAfter = proxy.calls.filter((c) => c.path.includes('/v1/sessions/') && c.path.endsWith('/submit')).length;
    assert.equal(legacyAfter, legacyBefore, 'superseded guard never falls back to legacy submit');
  } finally {
    await h.close();
  }
});

test('case 9: rejected pane and rollout observations expose metadata only without synthetic markers', { timeout: 30000 }, async () => {
  const h = await createHarness();
  try {
    const { threadId, leadName, rollout } = await startBoundCodexThread(h);
    await sendUserMessage(h, threadId, 'Turn C9');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.managed_turn?.generation), { label: 'enrolled' });
    const generation = h.machine.sessions[leadName].managed_turn.generation;

    const PANE_MARKER = 'SYNTHETIC_PANE_MARKER_DO_NOT_LEAK';
    const ROLLOUT_MARKER = 'SYNTHETIC_ROLLOUT_MARKER_DO_NOT_LEAK';
    h.panes.set(leadName, draftPane(PANE_MARKER));
    appendRollout(rollout, [
      taskStartedRow('turn-c9-mismatch'),
      userMessageRow('turn-c9-mismatch', ROLLOUT_MARKER),
      taskCompleteRow('turn-c9-mismatch'),
    ]);

    const recoverRes = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/managed-turns/${leadName}/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': h.secret },
      body: JSON.stringify({ generation }),
    });
    const recoverBody = await recoverRes.json();
    assertNoMarkers(recoverBody, [PANE_MARKER, ROLLOUT_MARKER]);

    const detail = await h.api(`/threads/${threadId}/chat`);
    const list = await h.api('/threads');
    assertNoMarkers(detail.body, [PANE_MARKER, ROLLOUT_MARKER]);
    assertNoMarkers(list.body, [PANE_MARKER, ROLLOUT_MARKER]);
  } finally {
    await h.close();
  }
});


test('case 10: real MachineService /v1/lead-input wire: enrollment_id, rollout-backed receipt settlement, lost reply, and finalized unsent fence', { timeout: 30000 }, async () => {
  const h = await createHarness({
    legacyManagedCodex: false,
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '50' },
  });
  try {
    const { threadId, leadName, rollout } = await startBoundCodexThread(h);

    // Send first user message -> Hub negotiates enrollment with enrollment_id and dispatches via /v1/lead-input/:name/submit
    await sendUserMessage(h, threadId, 'Real machine enrolled turn 1');
    await waitFor(() => Boolean(h.machine.sessions[leadName]?.lead_input?.enrolled), { label: 'machine lead_input enrolled' });
    assert.ok(h.machine.sessions[leadName].lead_input.enrollment_id, 'machine persisted enrollment_id');

    await waitFor(() => pastedPayloads(h, 'Real machine enrolled turn 1').length === 1, { label: 'enrolled paste once' });
    const receipts = h.machine.sessions[leadName].lead_input.receipts || {};
    const firstId = Object.keys(receipts)[0];
    assert.ok(firstId, 'receipt recorded on real machine');

    // Provide rollout evidence so machine settles receipt as accepted + ended
    appendRollout(rollout, [
      taskStartedRow('turn-real-1'),
      userMessageRow('turn-real-1', lastPastedText(h, 'Real machine enrolled turn 1')),
      taskCompleteRow('turn-real-1'),
    ]);

    await h.api(`/sessions/${leadName}/hooks`, { method: 'GET' }).catch(() => {});
    // Trigger receipt reconciliation via machine GET /v1/lead-input/:name/receipts/:id
    await waitFor(async () => {
      const recRes = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/lead-input/${leadName}/receipts/${firstId}`, {
        headers: { 'x-wheelchair-machine-secret': h.secret },
      });
      assert.equal(recRes.status, 200);
      const recBody = await recRes.json();
      return recBody.disposition === 'accepted' && recBody.turn_state === 'ended';
    }, { label: 'receipt accepted and ended' });

    // Verify finalize on an absent receipt returns permanent:true fence, not a payload refusal
    const absentId = crypto.randomUUID();
    const finRes = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/lead-input/${leadName}/receipts/${absentId}/finalize`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': h.secret },
      body: JSON.stringify({}),
    });
    assert.equal(finRes.status, 200);
    const finBody = await finRes.json();
    assert.equal(finBody.disposition, 'unsent');
    assert.equal(finBody.permanent, true);
    assert.equal(finBody.reason, 'finalized_absent');
  } finally {
    await h.close();
  }
});

for (const outcome of ['active', 'ended', 'replacement']) {
  const endBeforeRestart = outcome !== 'active';
  const replaceLead = outcome === 'replacement';
  test(`enrolled machine and hub restart after lost initial and report acknowledgments (${outcome})`, { timeout: 60_000 }, async () => {
    const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
    try {
      const { threadId, leadName, codexThreadId, rollout } = await startBoundCodexThread(h);
      const initial = 'First receipt-backed user input';
      const reportOne = 'Receipt-backed reviewer report A';
      const reportTwo = 'Receipt-backed reviewer report B';
      const actualInputs = [];
      const actualPastes = [];
      let recipient = leadName;
      let recipientRollout = rollout;
      let recipientThreadId = codexThreadId;
      const bufferText = new Map();
      let draft = null;
      const enterCount = (name) => h.tmuxCalls.filter(({ args }) =>
        args[0] === 'send-keys' && targetSession(args[args.indexOf('-t') + 1]) === name && args.at(-1) === 'Enter').length;
      const initialEnterCount = enterCount(leadName);
      let replacementEnterCount;
      h.setTmuxHandler((args, opts) => {
        const buffer = args[args.indexOf('-b') + 1];
        const target = args[args.indexOf('-t') + 1];
        const ok = { ok: true, status: 0, stdout: '', stderr: '' };
        if (args[0] === 'load-buffer') bufferText.set(buffer, opts?.input);
        if (targetSession(target) !== recipient) return undefined;
        if (args[0] === 'paste-buffer') {
          draft = bufferText.get(buffer);
          assert.equal(typeof draft, 'string');
          actualPastes.push({ recipient, text: draft });
          h.panes.set(recipient, draftPane(draft));
          return ok;
        }
        if (args[0] === 'send-keys' && args.at(-1) === 'Enter' && draft !== null) {
          const turn = `fixture-receipt-turn-${actualInputs.length + 1}`;
          actualInputs.push({ turn, text: draft, recipient, file: recipientRollout, codexThread: recipientThreadId });
          appendRollout(recipientRollout, [
            taskStartedRow(turn),
            { type: 'turn_context', payload: { turn_id: turn } },
            { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: draft }] } },
            userMessageRow(turn, draft),
          ]);
          draft = null;
          h.panes.set(recipient, WORKING_PANE);
          return ok;
        }
        return undefined;
      });

      const stored = async () => JSON.parse(await fsp.readFile(path.join(h.hubStateDir, 'threads', `${threadId}.json`), 'utf8'));
      const liveLead = (state) => state.sessions.find((item) => item.name === recipient);
      const isRestartContext = (text) => text?.startsWith('[wc:context restart]');
      const matchesInput = (candidate, text) => !isRestartContext(candidate) && candidate?.includes(text);
      const countHistory = (state, text) => state.sent.filter((item) => matchesInput(item.text, text)).length;
      const countedPastes = (text) => pastedPayloads(h, text).filter((candidate) => matchesInput(candidate.input, text));
      const lost = new Map();
      let allowReceipts = false;
      let transcriptOffline = true;
      let loseNext = initial;
      await h.installProxy(async ({ req, res, body, forward }) => {
        if (transcriptOffline && req.url.includes(`/v1/sessions/${leadName}/transcript`)) {
          res.writeHead(503, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'fixture transcript unavailable' }));
          return true;
        }
        if (req.url.startsWith(`/v1/lead-input/${leadName}/receipts/`) && !allowReceipts) {
          res.destroy();
          return true;
        }
        if (!allowReceipts && req.url.endsWith('/submit') && body?.id === lost.get(initial)) {
          res.destroy();
          return true;
        }
        if (loseNext && req.url.endsWith('/submit') && req.url.startsWith('/v1/lead-input/') && matchesInput(body?.text, loseNext)) {
          const text = loseNext;
          loseNext = null;
          const result = await forward();
          assert.equal(result.status, 200, result.body.toString('utf8'));
          lost.set(text, body.id);
          res.destroy();
          return true;
        }
        return false;
      });
      const finish = async ({ turn, text, recipient: sessionName, file, codexThread }) => {
        appendRollout(file, [taskCompleteRow(turn)]);
        h.panes.set(sessionName, IDLE_PANE);
        await h.machine.hook(sessionName, {
          type: 'turn-ended',
          'thread-id': codexThread,
          'turn-id': turn,
          'input-messages': [text],
          'last-assistant-message': 'Finished the fixture turn.',
        });
      };

      const enqueued = await sendUserMessage(h, threadId, initial);
      await waitFor(() => lost.has(initial), { label: 'real machine executed enrolled input before acknowledgment loss' });
      await saveReviewerResult(h, leadName, 'durable-report-A', reportOne);
      await saveReviewerResult(h, leadName, 'durable-report-B', reportTwo);
      await waitFor(async () => {
        const queue = liveLead(await stored()).queue;
        return queue.length === 3 && queue[1].text.includes(reportOne) && queue[2].text.includes(reportTwo);
      }, { label: 'two durable reports behind the unacknowledged input' });
      if (endBeforeRestart) await finish(actualInputs[0]);
      assert.equal(countHistory(await stored(), initial), 0);
      assert.equal(actualInputs.length, 1);

      await h.restart({ restartHub: true, restartMachine: true });
      if (replaceLead) {
        const machineStatus = h.machine.status;
        h.machine.status = () => ({ ...machineStatus(), live_restart: 1 });
        const replaced = await h.api(`/threads/${threadId}/restart`, {
          method: 'POST',
          body: { expected_lead: leadName, attempt_id: 'receipt-replacement' },
        });
        assert.equal(replaced.status, 200, JSON.stringify(replaced.body));
        recipient = await waitFor(async () => {
          const state = await stored();
          return state.sessions.find((item) => item.role === 'lead' && item.live && item.name !== leadName)?.name;
        }, { timeoutMs: 8_000, label: 'confirmed physical replacement while original receipt remains inaccessible' });
        assert.equal(h.machine.sessions[leadName].status, 'stopped');
        assert.equal(countedPastes(reportOne).length, 0);
        assert.equal(countedPastes(reportTwo).length, 0);
        assert.equal(countHistory(await stored(), initial), 0);

        const machineLead = h.machine.sessions[recipient];
        machineLead.account_dir = h.accountDir;
        recipientThreadId = 'replacement-codex-session';
        recipientRollout = rolloutPath(h.accountDir, recipientThreadId);
        appendRollout(recipientRollout, [
          { type: 'session_meta', payload: { id: recipientThreadId } },
          taskStartedRow('replacement-role-start'),
          userMessageRow('replacement-role-start', '[wc:role] Role: lead'),
          taskCompleteRow('replacement-role-start'),
        ]);
        h.panes.set(recipient, IDLE_PANE);
        await h.machine.pollReadiness();
        await h.machine.hook(recipient, {
          type: 'turn-ended',
          'thread-id': recipientThreadId,
          'input-messages': ['[wc:role] Role: lead'],
          'last-assistant-message': 'Replacement ready.',
        });
        replacementEnterCount = enterCount(recipient);
        assert.equal(actualInputs.length, 1, 'replacement has no queue input while predecessor receipt is inaccessible');
      }
      loseNext = reportOne;
      allowReceipts = true;
      assert.equal((await h.api(`/threads/${threadId}/chat`)).status, 200);
      await waitFor(async () => countHistory(await stored(), initial) === 1, { label: 'original delivery reconciles after both service restarts' });
      const chatPath = `/threads/${threadId}/chat`;
      const initialRows = (result) => result.body.items.filter((row) => row.type === 'human' && row.text === initial);
      const offlineRows = initialRows(await h.api(chatPath));
      assert.deepEqual(offlineRows.map((row) => row.id), [enqueued.id]);
      if (!endBeforeRestart) {
        const state = await stored();
        assert.equal(liveLead(state).turn_ended, false);
        assert.equal(liveLead(state).queue.length, 2);
        assert.equal(actualInputs.length, 1);
        await finish(actualInputs[0]);
      }

      if (replaceLead) {
        const context = await waitFor(
          () => actualInputs.find((item) => item.recipient === recipient && isRestartContext(item.text)),
          { timeoutMs: 8_000, label: 'settled original input allows replacement context ahead of reports' },
        );
        assert.equal(countedPastes(reportOne).length, 0);
        const contextState = JSON.parse(context.text.split('\n')[1]);
        assert.equal(contextState.recent_messages.filter((item) => item.queue_id === enqueued.id).length, 1);
        assert.equal(contextState.unacknowledged_messages?.some((item) => item.id === enqueued.id) || false, false);
        await finish(context);
      }
      await waitFor(() => lost.has(reportOne), { label: 'only the first saved report is released' });
      await waitFor(async () => countHistory(await stored(), reportOne) === 1, { label: 'report reconciles without another paste' });
      const delivered = replaceLead ? 3 : 2;
      assert.equal(actualInputs.length, delivered);
      assert.equal(liveLead(await stored()).queue.length, 1);
      if (!replaceLead) {
        await finish(actualInputs[0]);
        assert.equal(actualInputs.length, delivered, 'replayed predecessor cannot release the next report');
      }
      const firstReport = actualInputs.find((item) => matchesInput(item.text, reportOne));
      await finish(firstReport);
      await waitFor(async () => countHistory(await stored(), reportTwo) === 1, { label: 'second report follows the first report completion' });

      transcriptOffline = false;
      const onlineRows = initialRows(await h.api(chatPath));
      assert.deepEqual(onlineRows.map((row) => row.id), [enqueued.id], 'restored provider record merges without changing the visible message ID');
      const state = await stored();
      for (const text of [initial, reportOne, reportTwo]) {
        assert.equal(actualInputs.filter((item) => matchesInput(item.text, text)).length, 1, text);
        assert.equal(countedPastes(text).length, 1, text);
        assert.equal(actualPastes.filter((item) => matchesInput(item.text, text)).length, 1, text);
        assert.equal(countHistory(state, text), 1, text);
      }
      assert.equal(enterCount(leadName) - initialEnterCount, replaceLead ? 1 : 3, 'all original lead Enter keys counted');
      if (replaceLead) {
        assert.equal(enterCount(recipient) - replacementEnterCount, 3, 'context and two reports each issue exactly one Enter');
        assert.equal(actualPastes.filter((item) => item.recipient === recipient && isRestartContext(item.text)).length, 1);
      }
      assert.deepEqual(state.sent.filter((item) => item.submit_id === lost.get(initial)).map((item) => item.to), [leadName]);
      assert.deepEqual(state.sent.filter((item) => item.submit_id === lost.get(reportOne)).map((item) => item.to), [recipient]);
    } finally {
      await h.close();
    }
  });
}

test('an unscoped older-Hub permission holds queued inputs until confirmed replacement', { timeout: 60_000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    const { threadId, leadName } = await startBoundCodexThread(h);
    const statePath = path.join(h.hubStateDir, 'threads', `${threadId}.json`);
    const stored = async () => JSON.parse(await fsp.readFile(statePath, 'utf8'));
    const original = (state) => state.sessions.find((session) => session.name === leadName);
    const event = (body) => h.api('/machine/events', {
      method: 'POST', secret: h.secret, body: { thread_id: threadId, session: leadName, ...body },
    });
    const oldOpenId = 'old-hub-open-delivery';
    const open = await h.machine.hook(leadName, {
      type: 'prompt', notification_type: 'permission_prompt',
    }, { spooled: true, deliveryId: oldOpenId });
    assert.ok(open.event?.legacy_prompt_id, 'receipt-capable machine recorded the opening prompt');
    const cardId = 'older-hub-current-permission';
    await h.runWithStoppedHub(async (hub) => {
      const state = await hub.thread(threadId);
      Object.assign(original(state), { permission_open: true, needs_open: true, needs_card: cardId });
      // The older Hub recorded the first delivery but could also open a later
      // card without a delivery ID or a link back to its originating prompt.
      state.delivered_ids.push(oldOpenId);
      state.cards.push(
        { id: 'older-hub-first-permission', kind: 'needs', reason: 'permission_prompt', system: true, session: leadName, answered: true },
        { id: cardId, kind: 'needs', reason: 'permission_prompt', system: true, session: leadName, answered: false },
      );
      await hub.save(state);
    });

    const texts = ['First input held by the older Hub', 'Second input held by the older Hub'];
    const ids = [];
    for (const message of texts) ids.push((await sendUserMessage(h, threadId, message)).id);
    const proxy = await h.installProxy(null);
    await h.machine.checkPrompt(h.machine.sessions[leadName]);
    const clear = await waitFor(() => h.machine.sessions[leadName].lead_input.legacy_clears?.[0],
      { label: 'machine saved dismissal before relay' });
    assert.equal(clear.legacy_prompt_id, open.event.legacy_prompt_id);
    await h.machine.drainSpool('events');
    await h.restart();
    await h.machine.drainSpool('events');
    assert.equal(h.machine.sessions[leadName].lead_input.legacy_clears[0].delivery_id, clear.delivery_id);
    assert.equal((await event(clear)).body.applied, false);
    assert.equal((await event({ ...open.event, delivery_id: oldOpenId })).body.duplicate, true);
    assert.equal((await event({ ...open.event, delivery_id: 'late-unproven-open' })).body.applied, false);
    assert.equal((await event({ type: 'permission-cleared', delivery_id: 'late-unscoped-clear' })).body.applied, false);
    await event({ type: 'ready', delivery_id: 'late-ready' });
    await event({ type: 'turn-ended', delivery_id: 'late-completion' });

    const assertHeld = async () => {
      const state = await stored();
      assert.equal(original(state).permission_open, true);
      assert.equal(original(state).needs_open, true);
      assert.equal(original(state).needs_card, cardId);
      assert.equal(state.cards.find((card) => card.id === cardId).answered, false);
      assert.deepEqual(original(state).queue.map((item) => item.id), ids);
      assert.equal(state.sent.some((row) => ids.includes(row.queue_id)), false);
      assert.equal(proxy.calls.some(({ method, path: route }) => method === 'POST' && route.includes(leadName) && /\/(enroll|submit)$/.test(route)), false);
    };
    await assertHeld();

    // A failing physical kill must never move the queue to a successor.
    let refuseKill = true;
    let replacement;
    let draft;
    const inputs = [];
    const pastes = [];
    const buffers = new Map();
    const timeline = 'older-hub-permission-replacement';
    const rollout = rolloutPath(h.accountDir, timeline);
    h.setTmuxHandler((args, opts) => {
      const target = args[args.indexOf('-t') + 1];
      const buffer = args[args.indexOf('-b') + 1];
      const ok = { ok: true, status: 0, stdout: '', stderr: '' };
      if (args[0] === 'kill-session' && target.replace(/^=/, '').replace(/:$/, '') === leadName && refuseKill) {
        return { ...ok, ok: false, status: 1, stderr: 'fixture kill failed' };
      }
      if (args[0] === 'load-buffer') buffers.set(buffer, opts?.input);
      if (!replacement || targetSession(target) !== replacement) return undefined;
      if (args[0] === 'paste-buffer') {
        assert.equal(draft, undefined);
        draft = buffers.get(buffer);
        assert.equal(typeof draft, 'string');
        pastes.push(draft);
        h.panes.set(replacement, draftPane(draft));
        return ok;
      }
      if (args[0] === 'send-keys' && args.at(-1) === 'Enter' && draft !== undefined) {
        const turn = `replacement-input-${inputs.length}`;
        inputs.push({ turn, text: draft });
        appendRollout(rollout, [taskStartedRow(turn), userMessageRow(turn, draft)]);
        draft = undefined;
        h.panes.set(replacement, WORKING_PANE);
        return ok;
      }
      return undefined;
    });
    const liveRestart = () => h.api(`/threads/${threadId}/restart`, {
      method: 'POST', body: { expected_lead: leadName, attempt_id: 'permission-replacement' },
    });
    await h.runWithStoppedHub(async (hub) => {
      await hub.withThread(threadId, async () => {
        const state = await hub.thread(threadId);
        const lead = original(state);
        await assert.rejects(sessionsModule.stopManagedSession(hub, state, lead), { status: 409 });
        assert.equal(lead.live, true);
        // Check recovery from a stopped label left by an older Hub after a failed kill.
        lead.live = false;
        await hub.save(state);
        try {
          await assert.rejects(require('../app/threads.js').restartLead(hub, threadId, 'user'), {
            status: 409, message: `cannot confirm ${leadName} stopped; try again`,
          });
        } finally {
          lead.live = true;
          await hub.save(state);
        }
        assert.deepEqual(lead.queue.map((item) => item.id), ids);
      });
    });
    const status = h.machine.status;
    h.machine.status = () => ({ ...status(), live_restart: 1 });
    const pending = await liveRestart();
    assert.equal(pending.status, 200, JSON.stringify(pending.body));
    assert.ok(h.tmuxCalls.some(({ args }) => args[0] === 'kill-session' && args.some((arg) => arg.includes(leadName))));
    assert.equal(h.machine.liveTmux().has(leadName), true);
    assert.equal((await stored()).sessions.filter((item) => item.role === 'lead').length, 1);
    await assertHeld();

    refuseKill = false;
    await liveRestart();
    replacement = await waitFor(async () => (await stored()).sessions.find((item) => item.role === 'lead' && item.live && item.name !== leadName)?.name,
      { timeoutMs: 10_000, label: 'replacement after confirmed pane stop' });
    assert.equal(h.machine.liveTmux().has(leadName), false);
    assert.equal((await stored()).cards.find((card) => card.id === cardId).answered, true);
    h.machine.sessions[replacement].account_dir = h.accountDir;
    appendRollout(rollout, [
      { type: 'session_meta', payload: { id: timeline } },
      taskStartedRow('replacement-role-start'),
      userMessageRow('replacement-role-start', '[wc:role] Role: lead'),
      taskCompleteRow('replacement-role-start'),
    ]);
    h.panes.set(replacement, IDLE_PANE);
    await h.machine.pollReadiness();
    await h.machine.hook(replacement, {
      type: 'turn-ended', 'thread-id': timeline, 'input-messages': ['[wc:role] Role: lead'],
    });
    const finish = async ({ turn, text: input }) => {
      appendRollout(rollout, [taskCompleteRow(turn)]);
      h.panes.set(replacement, IDLE_PANE);
      await h.machine.hook(replacement, {
        type: 'turn-ended', 'thread-id': timeline, 'turn-id': turn, 'input-messages': [input],
      });
    };
    const context = await waitFor(() => inputs[0], { label: 'replacement context' });
    assert.match(context.text, /^\[wc:context restart\]/);
    await finish(context);
    await waitFor(async () => (await stored()).sent.some((row) => row.queue_id === ids[0]), { label: 'first queued input' });
    assert.equal(inputs.length, 2);
    await h.restart();
    assert.equal(inputs.length, 2, 'restart preserves the first turn hold');
    await finish(inputs[1]);
    await waitFor(async () => (await stored()).sent.some((row) => row.queue_id === ids[1]), { label: 'second queued input' });

    const state = await stored();
    const submissions = proxy.calls.filter(({ method, path: route }) => method === 'POST' && route === `/v1/lead-input/${replacement}/submit`);
    assert.equal(submissions.length, 3, 'one submit per context and queued input');
    assert.deepEqual(inputs.map((input) => input.text), submissions.map(({ body }) => body.text));
    assert.deepEqual(pastes, inputs.map((input) => input.text), 'one physical paste per handled Enter');
    assert.deepEqual(state.sent.filter((row) => ids.includes(row.queue_id)).map(({ queue_id, to }) => [queue_id, to]), ids.map((id) => [id, replacement]));
    for (const [index, message] of texts.entries()) assert.ok(inputs[index + 1].text.includes(message));
    assert.deepEqual(original(state).queue, []);
  } finally {
    await h.close();
  }
});

test('real hub and machine: an unread large restart holds the waiting message, and Keep going releases it after both files are read', { timeout: 90_000 }, async t => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  t.after(() => h.close());
  const { threadId, leadName } = await startBoundCodexThread(h);
  const stored = async () => JSON.parse(await fsp.readFile(path.join(h.hubStateDir, 'threads', `${threadId}.json`), 'utf8'));
  await h.runWithStoppedHub(async (hub) => {
    const state = await hub.thread(threadId);
    for (let i = 0; i < 20; i++) state.sent.push({ id: `old-${i}`, source: 'user', text: `SAVED_STATE ${i} ${'word '.repeat(2000)}`, at: new Date().toISOString(), to: leadName });
    await hub.save(state);
  });
  const status = h.machine.status;
  h.machine.status = () => ({ ...status(), live_restart: 1, lead_input_protocol: 1, lead_succession: 1 });

  const buffers = new Map(), inputs = [], ok = { ok: true, status: 0, stdout: '', stderr: '' };
  let current, rollout, draft;
  h.setTmuxHandler((args, opts) => {
    if (args[0] === 'load-buffer') buffers.set(args[args.indexOf('-b') + 1], opts?.input);
    if (!current || targetSession(args[args.indexOf('-t') + 1]) !== current) return undefined;
    if (args[0] === 'paste-buffer') { draft = buffers.get(args[args.indexOf('-b') + 1]); h.panes.set(current, draftPane(draft)); return ok; }
    if (args[0] !== 'send-keys' || args.at(-1) !== 'Enter' || draft === undefined) return undefined;
    const turn = `large-restart-${inputs.length}`;
    inputs.push({ turn, text: draft });
    appendRollout(rollout, [taskStartedRow(turn), userMessageRow(turn, draft)]);
    draft = undefined;
    h.panes.set(current, WORKING_PANE);
    return ok;
  });
  const adopt = async (previous, { idle = false } = {}) => {
    const name = await waitFor(async () => (await stored()).sessions.find((item) => item.role === 'lead' && item.live && !previous.includes(item.name))?.name,
      { timeoutMs: 15_000, label: 'replacement lead' });
    rollout = rolloutPath(h.accountDir, name);
    await waitFor(() => h.machine.sessions[name], { timeoutMs: 10_000, label: 'replacement on the machine' });
    h.machine.sessions[name].account_dir = h.accountDir;
    appendRollout(rollout, [{ type: 'session_meta', payload: { id: name } },
      ...(idle ? [] : [taskStartedRow('role'), userMessageRow('role', '[wc:role] Role: lead'), taskCompleteRow('role')])]);
    current = name;
    h.panes.set(name, IDLE_PANE);
    await h.machine.pollReadiness();
    // A gated replacement starts idle: its first turn is the pointer, not a role turn.
    if (!idle) await h.machine.hook(name, { type: 'turn-ended', 'thread-id': name, 'input-messages': ['[wc:role] Role: lead'] });
    return name;
  };
  const finish = async ({ turn, text }) => {
    appendRollout(rollout, [taskCompleteRow(turn)]);
    h.panes.set(current, IDLE_PANE);
    await h.machine.hook(current, { type: 'turn-ended', 'thread-id': current, 'turn-id': turn, 'input-messages': [text] });
  };
  const pointer = async (index, marker) => {
    const input = await waitFor(() => inputs[index], { timeoutMs: 15_000, label: `pointer ${index + 1}` });
    assert.match(input.text, marker);
    assert.ok(Buffer.byteLength(input.text) < 4096, `${Buffer.byteLength(input.text)} bytes`);
    assert.equal(input.text.includes('SAVED_STATE'), false);
    return { ...input, id: /session handoff-read ([0-9a-f-]{36})/.exec(input.text)[1] };
  };
  const read = async (id) => {
    const response = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/agent/handoff`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': h.machine.sessions[current].token }, body: JSON.stringify({ id }),
    });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    return body;
  };
  const leadIn = (state) => state.sessions.find((session) => session.name === current);

  const restarted = await h.api(`/threads/${threadId}/restart`, { method: 'POST', body: { expected_lead: leadName, attempt_id: 'large-restart' } });
  assert.equal(restarted.status, 200, JSON.stringify(restarted.body));
  const second = await adopt([leadName]);
  const unread = await pointer(0, /^\[wc:context restart\]/);
  await sendUserMessage(h, threadId, 'WAITING_MESSAGE');
  assert.ok(leadIn(await stored()).handoff_hold);
  await finish(unread);
  const card = await waitFor(async () => (await stored()).cards.find((item) => item.reason === 'initialization_recovery' && !item.answered), { label: 'recovery card' });
  assert.match(card.body, /The lead did not read the handoff file\./);
  assert.equal(inputs.length, 1, 'the waiting message stays back');

  const pressed = await h.api(`/threads/${threadId}/cards/${card.id}/press`, { method: 'POST', body: { action: 'stop-and-restart' } });
  assert.ok(pressed.status < 300, JSON.stringify(pressed.body));
  await adopt([leadName, second], { idle: true });
  const init = await pointer(1, /^\[wc:role\][\s\S]*\n\[wc:init\]\n\[wc:context restart\]\n/);
  await read(init.id);
  await finish(init);
  const context = await pointer(2, /^\[wc:context restart\]/);
  assert.match(await read(context.id), /SAVED_STATE/);
  assert.equal(inputs.length, 3, 'nothing passes an unfinished pointer turn');
  await finish(context);
  const waiting = await waitFor(() => inputs[3], { timeoutMs: 15_000, label: 'waiting message' });
  assert.ok(waiting.text.includes('WAITING_MESSAGE'));
  await finish(waiting);
  const state = await waitFor(async () => { const saved = await stored(); return leadIn(saved).queue.length === 0 && saved; }, { label: 'empty queue' });
  assert.equal(inputs.length, 4);
  assert.equal(leadIn(state).handoff_hold, undefined);
  assert.equal(leadIn(state).init_gate.state, 'open');
});

test('real hub and machine: an unread large restart whose turn ends while the receipt is still unbound shows the recovery card and sends nothing', { timeout: 90_000 }, async t => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  t.after(() => h.close());
  const { threadId, leadName } = await startBoundCodexThread(h);
  const stored = async () => JSON.parse(await fsp.readFile(path.join(h.hubStateDir, 'threads', `${threadId}.json`), 'utf8'));
  await h.runWithStoppedHub(async (hub) => {
    const state = await hub.thread(threadId);
    for (let i = 0; i < 20; i++) state.sent.push({ id: `old-${i}`, source: 'user', text: `SAVED_STATE ${i} ${'word '.repeat(2000)}`, at: new Date().toISOString(), to: leadName });
    await hub.save(state);
  });
  const status = h.machine.status;
  h.machine.status = () => ({ ...status(), live_restart: 1, lead_input_protocol: 1, lead_succession: 1 });

  const buffers = new Map(), inputs = [], ok = { ok: true, status: 0, stdout: '', stderr: '' };
  let current, rollout, draft;
  h.setTmuxHandler((args, opts) => {
    if (args[0] === 'load-buffer') buffers.set(args[args.indexOf('-b') + 1], opts?.input);
    if (!current || targetSession(args[args.indexOf('-t') + 1]) !== current) return undefined;
    if (args[0] === 'paste-buffer') { draft = buffers.get(args[args.indexOf('-b') + 1]); h.panes.set(current, draftPane(draft)); return ok; }
    if (args[0] !== 'send-keys' || args.at(-1) !== 'Enter' || draft === undefined) return undefined;
    const turn = `large-restart-${inputs.length}`;
    inputs.push({ turn, text: draft });
    // The prompt reaches the transcript late: the end below arrives before the receipt is bound.
    draft = undefined;
    h.panes.set(current, WORKING_PANE);
    return ok;
  });
  const adopt = async (previous, { idle = false } = {}) => {
    const name = await waitFor(async () => (await stored()).sessions.find((item) => item.role === 'lead' && item.live && !previous.includes(item.name))?.name,
      { timeoutMs: 15_000, label: 'replacement lead' });
    rollout = rolloutPath(h.accountDir, name);
    await waitFor(() => h.machine.sessions[name], { timeoutMs: 10_000, label: 'replacement on the machine' });
    h.machine.sessions[name].account_dir = h.accountDir;
    appendRollout(rollout, [{ type: 'session_meta', payload: { id: name } },
      ...(idle ? [] : [taskStartedRow('role'), userMessageRow('role', '[wc:role] Role: lead'), taskCompleteRow('role')])]);
    current = name;
    h.panes.set(name, IDLE_PANE);
    await h.machine.pollReadiness();
    // A gated replacement starts idle: its first turn is the pointer, not a role turn.
    if (!idle) await h.machine.hook(name, { type: 'turn-ended', 'thread-id': name, 'input-messages': ['[wc:role] Role: lead'] });
    return name;
  };
  const finish = async ({ turn, text }) => {
    appendRollout(rollout, [taskCompleteRow(turn)]);
    h.panes.set(current, IDLE_PANE);
    await h.machine.hook(current, { type: 'turn-ended', 'thread-id': current, 'turn-id': turn, 'input-messages': [text] });
  };
  const pointer = async (index, marker) => {
    const input = await waitFor(() => inputs[index], { timeoutMs: 15_000, label: `pointer ${index + 1}` });
    assert.match(input.text, marker);
    assert.ok(Buffer.byteLength(input.text) < 4096, `${Buffer.byteLength(input.text)} bytes`);
    assert.equal(input.text.includes('SAVED_STATE'), false);
    return { ...input, id: /session handoff-read ([0-9a-f-]{36})/.exec(input.text)[1] };
  };
  const read = async (id) => {
    const response = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/agent/handoff`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': h.machine.sessions[current].token }, body: JSON.stringify({ id }),
    });
    const body = await response.text();
    assert.equal(response.status, 200, body);
    return body;
  };
  const leadIn = (state) => state.sessions.find((session) => session.name === current);

  const restarted = await h.api(`/threads/${threadId}/restart`, { method: 'POST', body: { expected_lead: leadName, attempt_id: 'large-restart' } });
  assert.equal(restarted.status, 200, JSON.stringify(restarted.body));
  await adopt([leadName]);
  const unread = await pointer(0, /^\[wc:context restart\]/);
  await sendUserMessage(h, threadId, 'WAITING_MESSAGE');
  assert.ok(leadIn(await stored()).handoff_hold);
  appendRollout(rollout, [taskCompleteRow(unread.turn)]);
  h.panes.set(current, IDLE_PANE);
  await h.machine.hook(current, { type: 'turn-ended', 'thread-id': current, 'input-messages': [unread.text] });
  appendRollout(rollout, [taskStartedRow(unread.turn), userMessageRow(unread.turn, unread.text), taskCompleteRow(unread.turn)]);
  const card = await waitFor(async () => (await stored()).cards.find((item) => item.reason === 'initialization_recovery' && !item.answered), { timeoutMs: 20_000, label: 'recovery card' });
  assert.match(card.body, /The lead did not read the handoff file\./);
  assert.equal(inputs.length, 1, 'the waiting message stays back');

});

test('Codex structured startup completion after dropped ready releases exact first input', { timeout: 40000 }, async t => {
  const shim = path.join(PROCESS_SHIMS.binDir, 'codex');
  const original = fs.readFileSync(shim);
  t.after(() => fs.writeFileSync(shim, original, { mode: 0o755 }));
  fs.writeFileSync(shim, `#!/usr/bin/env node
const readline = require('node:readline');
if (process.argv[2] === '--version') { console.log('codex-cli ' + (process.env.FAKE_VERSION || '0.172.0')); process.exit(); }
const registration = process.argv.find(x => x.startsWith('hooks.Stop='));
const command = registration && JSON.parse(registration.match(/command=("(?:[^"\\\\]|\\\\.)*")/)[1]);
readline.createInterface({input:process.stdin}).on('line', line => {
 const m = JSON.parse(line); let result;
 if (m.id === 1) result = {};
 if (m.id === 2) result = process.env.FAKE_POLICY === 'unreadable' ? undefined : {requirements: process.env.FAKE_POLICY === 'managed' ? {allowManagedHooksOnly:true} : process.env.FAKE_POLICY === 'incomplete' ? {} : null};
 if (m.id === 3) result = {config:{features:process.env.FAKE_POLICY === 'disabled' ? {hooks:false} : {}}};
 if (m.id === 4) result = {data:[{hooks:[{source:'sessionFlags',command,key:'/<session-flags>/config.toml:stop:0:0',enabled:true,currentHash:'sha256:'+'a'.repeat(64)}]}]};
 if (m.id) console.log(JSON.stringify(result ? {id:m.id,result} : {id:m.id,error:{code:-1}}));
});
`, { mode: 0o755 });
  const h = await createHarness({
    legacyManagedCodex: false,
    machineOptions: { spoolInterval: 100 },
    serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' },
  });
  let relay, allowReady = false;
  const events = [];
  try {
    relay = await startProxy(h.hubPort, async ({ req, res, body, forward }) => {
      if (!req.url.endsWith('/api/machine/events')) return false;
      if (body.type === 'ready') {
        events.push({ body, status: 202 });
        res.writeHead(202, { 'content-type': 'application/json' }).end('{"ok":true}');
        return true;
      }
      const reply = await forward();
      events.push({ body, status: reply.status });
      res.writeHead(reply.status, reply.headers).end(reply.body);
      return true;
    });
    h.machine.config.hub_url = `http://127.0.0.1:${relay.port}/wheelchair`;
    const readyText = h.machine.readyText.bind(h.machine);
    h.machine.readyText = (...args) => allowReady && readyText(...args);
    await h.api('/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    const created = await h.api('/threads', { method: 'POST', body: { project: h.worktree, cli: 'codex' } });
    assert.equal(created.status, 201, JSON.stringify(created.body.errors));
    const { id } = created.body;
    const { name } = created.body.sessions[0];
    const machine = h.machine.sessions[name];
    machine.account_dir = h.accountDir;
    assert.equal(machine.hook_transport, 'structured-stop');
    assert.ok(machine.startup_role_marker);
    const input = 'first queued input after structured startup';
    await sendUserMessage(h, id, input);
    const read = async () => JSON.parse(await fsp.readFile(path.join(h.hubStateDir, 'threads', id + '.json'), 'utf8'));
    const saved = async () => (await read()).sessions.find(s => s.name === name);
    const before = await saved();
    assert.equal(before.first_message, true);
    assert.equal(before.ready, false);
    assert.deepEqual(before.queue.map(q => q.text), [input]);
    h.panes.set(name, IDLE_PANE + '\npermissions: sandboxed\n');
    allowReady = true;
    await h.machine.pollReadiness();
    await waitFor(() => events.some(e => e.body.type === 'ready' && e.body.session === name), { label: 'machine emitted ready and relay dropped it', timeoutMs: 7000 });
    await waitFor(async () => (await saved()).roster_ready_pending, { label: 'current hub roster-ready proof', timeoutMs: 14000 });

    const provider = 'codex-structured-startup-fixture', turn = 'first-startup-turn';
    const rollout = rolloutPath(h.accountDir, provider);
    appendRollout(rollout, [
      { timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: provider, cwd: machine.worktree } },
      taskStartedRow(turn),
      userMessageRow(turn, machine.startup_role_marker),
      { timestamp: new Date().toISOString(), type: 'event_msg', payload: { type: 'task_complete', turn_id: turn, last_agent_message: 'Initialization complete.' } },
    ]);
    const buffers = new Map(), submitted = [];
    let draft = null;
    h.setTmuxHandler((args, options) => {
      const flag = key => args[args.indexOf(key) + 1];
      if (args[0] === 'load-buffer') buffers.set(flag('-b'), options?.input);
      if (flag('-t')?.replace(/^=/, '').replace(/:$/, '') !== name) return;
      if (args[0] === 'paste-buffer') {
        draft = buffers.get(flag('-b'));
        h.panes.set(name, draftPane(draft));
      }
      if (args[0] === 'send-keys' && args.at(-1) === 'Enter' && draft !== null) {
        const next = 'first-user-turn';
        submitted.push(draft);
        appendRollout(rollout, [taskStartedRow(next), userMessageRow(next, draft)]);
        draft = null;
        h.panes.set(name, WORKING_PANE);
      }
    });
    await h.machine.spool('structured-hooks', {
      session: name, origin: { account: machine.account, generation: machine.pane_generation },
      payload: { session_id: provider, turn_id: turn, transcript_path: rollout },
    });
    await h.machine.pollStructuredHooks();
    await h.machine.pollStructuredHooks();
    await h.machine.drainSpool('events');
    const completion = await waitFor(() => events.find(e => e.body.structured_stop && e.body.session === name), { label: 'verified startup event from real structured spool' });
    assert.equal(completion.body.verified_answer, 'Initialization complete.');
    assert.equal(completion.body.turn_end_seq, 1);
    assert.equal(completion.body.pane_generation, machine.pane_generation);
    assert.equal(completion.body.session_instance, before.session_instance);
    assert.equal(completion.status, 202);
    await waitFor(async () => {
      const state = await read();
      return state.delivered_ids.includes(completion.body.delivery_id)
        && state.sessions.find(item => item.name === name).queue.length === 0;
    }, { label: 'exact first input delivered', timeoutMs: 12000 });
    assert.equal((await saved()).roster_ready_pending, undefined);
    assert.deepEqual(submitted.map(stripFollowThrough), [input]);
  } finally {
    if (relay) await relay.close();
    await h.close();
  }
});
