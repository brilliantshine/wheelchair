'use strict';
// Shared test fixture helpers for machine/test/service*.test.js.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const { MachineService } = require('../../service.js');
const { makeTemp } = require('../../../test-support/run-dir');
const { closeHttpServer } = require('../../../test-support/http-teardown');

// Keep service instances independent of the host's WSL and interop setup.
const noWsl = { procRoot: path.resolve(__dirname, '..'), etcRoot: path.resolve(__dirname, '..'), runRoot: path.resolve(__dirname, '..') };

function createMockGate(operationName, { timeoutMs = 5000 } = {}) {
  let entered = false;
  let released = false;
  let resolveReady;
  let resolveRelease;
  let rejectRelease;
  const readyPromise = new Promise((resolve) => { resolveReady = resolve; });
  const releasePromise = new Promise((resolve, reject) => {
    resolveRelease = resolve;
    rejectRelease = reject;
  });
  releasePromise.catch(() => {});
  return {
    async hold() {
      entered = true;
      resolveReady();
      return releasePromise;
    },
    async waitForReady(operationPromise) {
      let timer;
      try {
        await Promise.race([
          readyPromise,
          Promise.resolve(operationPromise).then(
            () => {
              if (!entered) {
                throw new Error(`${operationName}: operation settled before invoking mocked callback`);
              }
            },
            (error) => {
              if (!entered) {
                throw new Error(
                  `${operationName}: operation rejected before invoking mocked callback: ${error?.message || error}`,
                  { cause: error },
                );
              }
            },
          ),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`${operationName}: timed out waiting for mocked callback after ${timeoutMs}ms`)),
              timeoutMs,
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    release(value) {
      if (released) return;
      released = true;
      resolveRelease(value);
    },
    abort(error = new Error(`${operationName}: aborted`)) {
      if (released) return;
      released = true;
      rejectRelease(error);
    },
  };
}

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const agentHeader = token => ({ 'x-wheelchair-session-token': token });
const readyAuto = 'auto mode on\n❯ \n';
const readyClaude = '⏵⏵ bypass permissions on (shift+tab to cycle)\n❯ \n';
const trustDialog = 'Trust this folder?\n\n ❯ No, exit\n   Yes, I trust this folder\n\n enter to confirm · esc to cancel\n';
const readyCodex = '› Ask Codex to do anything\n';

async function temp() { return makeTemp('wheelchair-machine-test-'); }
async function write(file, data, mode) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, data, { mode }); }
async function port() { const server = http.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const value = server.address().port; await new Promise(resolve => server.close(resolve)); return value; }

const fakeBinScript = `#!/usr/bin/env bash
set -eu
echo "$(basename "$0") $*" >> "$FAKE_LOG"
case "$(basename "$0"):$1" in
  tmux:capture-pane) cat "$FAKE_PANE" ;;
  tmux:display-message)
    if [[ "\${5:-}" == *'#{pane_dead}' ]]; then
      target="\${4#=}"; printf '%s\\t123\\t@1\\t%%2\\t0\\n' "\${target%%:*}"
    elif [[ "\${5:-}" == '#{cursor_x}'* && "\${6:-}" == ';' && "\${7:-}" == 'capture-pane' && "\${9:-}" == '-t' && "\${10:-}" == "$4" ]]; then
      printf '0\\t3\\t5\\t0\\n'; cat "$FAKE_PANE"
    fi ;;
  tmux:list-sessions) if [ -n "\${FAKE_LS_ERR:-}" ]; then printf '%s\\n' "$FAKE_LS_ERR" >&2; exit 1; fi; printf '%s\\n' \${FAKE_SESSIONS:-} ;;
  tmux:load-buffer) cat | tee -a "$FAKE_LOG" > "\${FAKE_PANE}.buf" ;;
  tmux:paste-buffer)
    if [ -s "\${FAKE_PANE}.buf" ] && [ -f "$FAKE_PANE" ]; then
      cp "$FAKE_PANE" "\${FAKE_PANE}.pre_paste"
      node -e 'const fs=require("fs"); const p=fs.readFileSync(process.argv[1],"utf8"); const b=fs.readFileSync(process.argv[2],"utf8").replace(/\\n/g," "); const out=p.replace(/([❯›>][^\\n]*)/m, (m, g) => m.slice(0, 2) + b); fs.writeFileSync(process.argv[1], out === p ? p + "\\n❯ " + b + "\\n" : out);' "$FAKE_PANE" "\${FAKE_PANE}.buf"
    fi ;;
  tmux:send-keys)
    if [[ " $* " == *" Enter"* ]] && [ -f "\${FAKE_PANE}.pre_paste" ]; then
      mv "\${FAKE_PANE}.pre_paste" "$FAKE_PANE"
    fi ;;
  systemd-run:*) [ -z "\${FAKE_SCOPE_SLEEP:-}" ] || sleep "$FAKE_SCOPE_SLEEP"; exit 1 ;;
  git:*) if [[ " $* " == *" rev-parse "* ]]; then echo "\${FAKE_GIT_VERSION:-deadbeef}"; fi; if [[ " $* " == *" fetch "* && -n "\${FAKE_FETCH_SLEEP:-}" ]]; then sleep "$FAKE_FETCH_SLEEP"; fi; if [[ " $* " == *" fetch "* && -n "\${FAKE_FETCH_FAIL_ONCE:-}" && ! -e "$FAKE_FETCH_FAIL_ONCE" ]]; then touch "$FAKE_FETCH_FAIL_ONCE"; echo 'fetch failed' >&2; exit 1; fi ;;
  claude:-p) cat > "$FAKE_LOG.stdin"; echo "lane=\${WHEELCHAIR_LANE:-}" >> "$FAKE_LOG"; [ -z "\${FAKE_PREVIEW_SLEEP:-}" ] || sleep "$FAKE_PREVIEW_SLEEP"; [ -z "\${FAKE_PREVIEW_ERR:-}" ] || printf '%s\\n' "$FAKE_PREVIEW_ERR" >&2; [ -z "\${FAKE_PREVIEW_OUT:-}" ] || printf '%s\\n' "$FAKE_PREVIEW_OUT"; exit "\${FAKE_PREVIEW_EXIT:-0}" ;;
  claude:--version) echo claude-test ;;
  claude:auth) printf '%s\\n' "\${FAKE_CLAUDE_AUTH:-{\\"loggedIn\\":true}}" ;;
  codex:--version) echo "codex-cli 0.171.0" ;;
  codex:app-server) exec node -e 'const r=require("node:readline").createInterface({input:process.stdin}); r.on("line",line=>{const m=JSON.parse(line); if(m.id) console.log(JSON.stringify({id:m.id,result:m.id===2?{requirements:null}:m.id===3?{config:{features:{}}}:{}}));});' ;;
esac
`;

const sharedBins = new Map();
async function getSharedBin(realGit) {
  const key = realGit ? 'realGit' : 'fakeGit';
  if (!sharedBins.has(key)) {
    const promise = (async () => {
      const base = await makeTemp(`service-shared-bin-${key}-`);
      const shim = path.join(base, 'shim');
      const bin = path.join(base, 'bin');
      await write(shim, fakeBinScript, 0o755);
      await fs.mkdir(bin, { recursive: true });
      for (const name of ['tmux', 'systemd-run', 'systemctl', ...(realGit ? [] : ['git']), 'gh', 'claude', 'codex', 'agy', 'tailscale', 'sh']) {
        await fs.symlink(shim, path.join(bin, name));
      }
      return bin;
    })();
    sharedBins.set(key, promise);
  }
  return sharedBins.get(key);
}

async function fakeBin(root, paneText, realGit = false, ownBin = false) {
  const log = path.join(root, 'commands.log'); const pane = path.join(root, 'pane');
  let bin;
  if (ownBin) {
    bin = path.join(root, 'bin');
    for (const name of ['tmux', 'systemd-run', 'systemctl', ...(realGit ? [] : ['git']), 'gh', 'claude', 'codex', 'agy', 'tailscale', 'sh']) {
      await write(path.join(bin, name), fakeBinScript, 0o755);
    }
  } else {
    bin = await getSharedBin(realGit);
  }
  await write(pane, paneText);
  return { bin, log, pane };
}

async function hubServer(status = 200, { failAfterStore = false, delay = 0, cardGate = null, answer: initialAnswer = {} } = {}) {
  const calls = []; let current = status; const delivered = new Set();
  const allowed = { idea: ['lead'], done: ['lead'], package_done: ['lead'], permit: ['lead'], post_verify: ['lead'], issue: ['lead'], resolve: ['lead'], disposition: ['lead'], message: ['lead', 'sub-lead', 'worker', 'mapper'], result: ['worker', 'mapper', 'sub-lead'], progress: ['sub-lead', 'lead'] };
  const server = http.createServer((request, response) => { let body = ''; request.on('data', c => { body += c; }); request.on('end', () => {
    let code = current; let answer = initialAnswer;
    let payload = {}; try { payload = JSON.parse(body || '{}'); } catch { /* test server records malformed payloads too */ }
    if (code >= 200 && code < 300 && request.url.endsWith('/events') && !payload.thread_id) { code = 404; answer = { error: 'thread not found' }; }
    if (code >= 200 && code < 300 && request.url.endsWith('/cards')) {
      const role = /-(lead|sub-lead|worker|mapper|designer|reviewer|verifier)(?:-\d+)?$/.exec(payload.session || '')?.[1];
      if (!allowed[payload.kind]?.includes(role)) { code = 422; answer = { error: `${role || 'unknown'} may not post ${payload.kind || 'that card'}` }; }
      else if (payload.delivery_id && delivered.has(`${payload.thread_id}:${payload.delivery_id}`)) answer = { ok: true, duplicate: true };
      else if (payload.delivery_id) delivered.add(`${payload.thread_id}:${payload.delivery_id}`);
      if (failAfterStore && code === 200 && !answer.duplicate) { code = 500; failAfterStore = false; }
    }
    calls.push({ path: request.url, body, status: code });
    const reply = () => { if (!response.writableEnded && !response.destroyed) { response.writeHead(code, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer)); } };
    if (cardGate && request.url.endsWith('/cards')) {
      cardGate.hold().then(reply, () => {});
    } else if (delay && request.url.endsWith('/cards')) {
      const timer = setTimeout(reply, delay);
      if (typeof timer.unref === 'function') timer.unref();
      response.once('close', () => clearTimeout(timer));
    } else reply();
  }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, delivered, setStatus: value => { current = value; }, close: () => closeHttpServer(server) };
}

function restoreEnv(prior) {
  for (const [key, value] of Object.entries(prior)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

async function withEnv(vars, body) {
  const prior = Object.fromEntries(Object.keys(vars).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(vars)) process.env[key] = value;
  try { return await body(); } finally { restoreEnv(prior); }
}

async function service(root, options = {}) {
  const fake = await fakeBin(root, options.pane || readyClaude, options.realGit, options.ownBin); const state = path.join(root, 'state'); const secret = path.join(root, 'secret'); const listen = await port();
  await write(secret, 'correct-secret\n', 0o600);
  const nativeOptions = Object.keys(options.serviceOptions || {}).some(key => key.startsWith('native'));
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: listen, ...(!options.installedDefault && !nativeOptions ? { agent_transport: 'terminal' } : {}), ...(options.config || {}) }));
  const prior = { PATH: process.env.PATH, FAKE_LOG: process.env.FAKE_LOG, FAKE_PANE: process.env.FAKE_PANE };
  process.env.PATH = `${fake.bin}:${prior.PATH}`; process.env.FAKE_LOG = fake.log; process.env.FAKE_PANE = fake.pane;
  let instance = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: listen, pasteSettleMs: 0, ...(options.serviceOptions || {}) });
  try { await instance.listen(); } catch (error) { restoreEnv(prior); throw error; }
  return { instance, state, fake, base: `http://127.0.0.1:${listen}`, async close() {
    // Stop accepting new HTTP connections and dispose active sockets immediately, then drain
    // pending starts before PATH drops the fake tmux so they cannot launch real sessions.
    try {
      await closeHttpServer(instance.server);
      while (instance.startingNames.size) await Promise.allSettled([...instance.startingNames.values()]);
    } finally {
      restoreEnv(prior);
    }
  } };
}

async function api(env, method, endpoint, body, headers = {}) {
  const response = await fetch(`${env.base}${endpoint}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}

async function start(env, input = {}) {
  const { serviceWorktree, ...requested } = input;
  const worktree = serviceWorktree ? undefined : (requested.worktree || path.join(path.dirname(env.state), `work-${requested.thread_id || 't'}-${requested.role || 'lead'}`));
  if (worktree) await fs.mkdir(worktree, { recursive: true });
  const body = { role: 'lead', cli: 'claude', thread_id: 't', token: 'alpha', ...(worktree ? { worktree } : {}), ...requested };
  const result = await api(env, 'POST', '/v1/sessions', body, hubHeader); assert.equal(result.status, 201, JSON.stringify(result.body)); return result.body;
}

async function log(env) { return fs.readFile(env.fake.log, 'utf8'); }

function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'utf8', ...options });
  if (!options.allowFailure) assert.equal(result.status, 0, result.stderr);
  return result;
}

async function project(root, branch = 'main') {
  const origin = path.join(root, 'origin.git'); const repo = path.join(root, 'project');
  git(['init', '--bare', `--initial-branch=${branch}`, origin]);
  git(['clone', origin, repo]);
  git(['-C', repo, 'config', 'user.name', 'Machine test']);
  git(['-C', repo, 'config', 'user.email', 'machine-test@example.test']);
  await write(path.join(repo, 'README.md'), 'base\n');
  git(['-C', repo, 'add', 'README.md']); git(['-C', repo, 'commit', '-m', 'base']); git(['-C', repo, 'push', '-u', 'origin', branch]);
  return repo;
}

async function startedWorktree(env, root, threadId) {
  const repo = await project(root);
  const session = await start(env, { thread_id: threadId, token: `${threadId}-token`, project_dir: repo, project: 'project', default_branch: 'main', serviceWorktree: true });
  return { repo, session, worktree: session.worktree };
}

const confirm = (env, id, step = 'stop', extra = {}) => api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step, ...extra }, hubHeader);
const settled = async (env, id, extra = {}, tries = 60) => {
  let last;
  for (let i = 0; i < tries; i++) { last = await confirm(env, id, 'stop', extra); if (last.body.stopped) return last; await new Promise(resolve => setTimeout(resolve, 50)); }
  return last;
};
const release = async (env, id, extra = {}, tries = 60) => { const stopped = await settled(env, id, extra, tries); assert.equal(stopped.body.stopped, true, JSON.stringify(stopped.body)); return confirm(env, id, 'preserve', extra); };
const fastDrain = env => { env.instance.archiveConfirmed.drainWaitMs = 40; return env; };
async function restartOf(env) {
  const restarted = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() }); await restarted.init();
  restarted.archiveConfirmed.drainWaitMs = 40;
  return restarted;
}

const nap = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(check, ms = 4000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await check()) return true;
    await nap(15);
  }
  return false;
}

module.exports = {
  noWsl, createMockGate, hubHeader, agentHeader, readyAuto, readyClaude, trustDialog, readyCodex,
  temp, write, port, fakeBin, hubServer, restoreEnv, withEnv, service, api, start, log, git, project,
  startedWorktree, confirm, settled, release, fastDrain, restartOf, nap, waitFor,
};
