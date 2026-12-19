'use strict';
// Keep service instances independent of the host's WSL and interop setup.
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { MachineService } = require('../service.js');
const { makeTemp, trackChild } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');
const ownership = require('../../test-support/process-ownership');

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
const readyAuto = 'auto mode on\n❯ \n';
const readyClaude = '⏵⏵ bypass permissions on (shift+tab to cycle)\n❯ \n';
const trustDialog = 'Yes, I trust this folder\n❯ No, exit\n';
const readyCodex = '› Ask Codex to do anything\n';

async function temp() { return makeTemp('wheelchair-machine-test-'); }
async function write(file, data, mode) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, data, { mode }); }
async function port() { const server = http.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const value = server.address().port; await new Promise(resolve => server.close(resolve)); return value; }
async function fakeBin(root, paneText, realGit = false) {
  const bin = path.join(root, 'bin'); const log = path.join(root, 'commands.log'); const pane = path.join(root, 'pane');
  const script = `#!/usr/bin/env bash
set -eu
echo "$(basename \"$0\") $*" >> "$FAKE_LOG"
case "$(basename \"$0\"):$1" in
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
  for (const name of ['tmux', 'systemd-run', 'systemctl', ...(realGit ? [] : ['git']), 'gh', 'claude', 'codex', 'agy', 'tailscale', 'sh']) await write(path.join(bin, name), script, 0o755);
  await write(pane, paneText);
  return { bin, log, pane };
}
async function hubServer(status = 200, { failAfterStore = false, delay = 0, cardGate = null, answer: initialAnswer = {} } = {}) {
  const calls = []; let current = status; const delivered = new Set();
  const allowed = { idea: ['lead'], done: ['lead'], package_done: ['lead'], permit: ['lead'], post_verify: ['lead'], resolve: ['lead'], disposition: ['lead'], message: ['lead', 'sub-lead', 'worker', 'mapper'], result: ['worker', 'mapper', 'sub-lead'], progress: ['sub-lead', 'lead'] };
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

async function service(root, options = {}) {
  const fake = await fakeBin(root, options.pane || readyClaude, options.realGit); const state = path.join(root, 'state'); const secret = path.join(root, 'secret'); const listen = await port();
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: listen, ...(options.config || {}) }));
  const prior = { PATH: process.env.PATH, FAKE_LOG: process.env.FAKE_LOG, FAKE_PANE: process.env.FAKE_PANE };
  process.env.PATH = `${fake.bin}:${prior.PATH}`; process.env.FAKE_LOG = fake.log; process.env.FAKE_PANE = fake.pane;
  let instance = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: listen, ...(options.serviceOptions || {}) });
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

test('submission and compaction HTTP routes preserve typing holds only', async () => {
  const env = await service(await temp());
  const leadInput = require('../lib/lead-input');
  const original = leadInput.submitLeadInput;
  let code = 'typing_paused';
  const fail = async () => { throw Object.assign(new Error('hold'), { status: 409, code }); };
  try {
    env.instance.submit = fail;
    env.instance.managedSubmit = fail;
    env.instance.compact = fail;
    leadInput.submitLeadInput = fail;
    for (const path of ['/v1/sessions/wc-t-lead/submit', '/v1/managed-turns/wc-t-lead/submit', '/v1/lead-input/wc-t-lead/submit', '/v1/sessions/wc-t-lead/compact']) {
      for (code of ['typing_paused', 'typing_draft', 'OTHER']) {
        const result = await api(env, 'POST', path, {}, hubHeader);
        assert.equal(result.status, 409);
        assert.deepEqual(result.body, { error: 'hold', ...(code === 'OTHER' ? {} : { code }) });
      }
    }
  } finally { leadInput.submitLeadInput = original; await env.close(); }
});

test('legacy keys cannot bypass another view owning a lead or worker pane', async () => {
  const { createTerminalTyping } = require('../lib/terminal-typing');
  const instance = Object.create(MachineService.prototype);
  instance.sessions = {};
  instance.managed = name => instance.sessions[name];
  instance.withSessionLock = async (_name, fn) => fn();
  instance.withHookLock = async (_name, fn) => fn();
  instance.archiveInputClosed = () => false;
  instance.assertSuccessionInput = () => {};
  const writes = [];
  instance.tmux = args => {
    if (args[0] === 'display-message') return { ok: true, stdout: `${args[3].slice(1, -1)}\t123\t@1\t%2\t0\n` };
    writes.push(args); return { ok: true };
  };
  instance.pane = () => { throw new Error('unexpected pane observation'); };
  instance.typing = createTerminalTyping(instance, { randomUUID: () => 'epoch' });
  for (const role of ['lead', 'worker']) {
    const name = `wc-typing-${role}`;
    const session = instance.sessions[name] = { name, role, cli: 'pi', session_instance: `instance-${role}`, pane_generation: 1, status: 'ready', thread_id: 'typing' };
    const meta = instance.typing.metadata(session);
    const input = { op: 'acquire', session_instance: session.session_instance, pane_generation: 1, epoch: meta.epoch, revision: meta.revision, view: 'view', generation: 'generation' };
    const acquired = await instance.typing.execute(name, input);
    await assert.rejects(instance.rawKeys(name, 'x'), { status: 409, code: 'typing_paused' });
    assert.equal(writes.length, 0);
    await instance.typing.execute(name, { ...input, op: 'release', revision: acquired.typing.revision });
    assert.deepEqual(await instance.rawKeys(name, 'x'), { ok: true, compacting: false });
    assert.deepEqual(writes.pop(), ['send-keys', '-t', name, 'x']);
  }
});

for (const managed of [false, true]) {
  test(`manual Typing transfers the exact ${managed ? 'managed-turn' : 'legacy worker'} write while verification waits`, async () => {
    const env = await service(await temp(), { pane: readyCodex, serviceOptions: { pasteSettleMs: 0, submitVerifyTimeoutMs: 0 } });
    const adapter = require('../../connectors/codex/machine');
    const methods = ['submitBaseline', 'submitCheck', 'managedTurnBaseline', 'observeTerminalState', 'submissionOutcome'];
    const originals = Object.fromEntries(methods.map(key => [key, adapter[key]]));
    const verifier = createMockGate('post-write legacy verifier');
    const lookup = createMockGate('protected submission status lookup');
    const atomicWrite = createMockGate('durable intent before paste');
    let submission, batch, pendingStatus, acquire, reads = 0, checks = 0;
    const duringVerification = async request => {
      let timeout;
      try {
        return await Promise.race([request, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('request waited for legacy verification')), 5000);
        })]);
      } finally { clearTimeout(timeout); }
    };
    try {
      const started = await start(env, { cli: 'codex', role: managed ? 'lead' : 'worker' });
      const session = env.instance.sessions[started.name];
      assert.equal(session.status, 'ready');
      session.turn_active = false;
      const binding = { session_instance: session.session_instance, pane_generation: session.pane_generation };
      const legacyUrl = `/v1/sessions/${session.name}/submit`;
      const submitUrl = managed ? `/v1/managed-turns/${session.name}/submit` : legacyUrl;
      const send = id => api(env, 'POST', submitUrl, { text: 'Original input', submit_id: id }, hubHeader);
      const status = id => api(env, 'GET', `${legacyUrl}/${id}`, undefined, hubHeader);
      const type = (op, data = {}) => api(env, 'POST', `/v1/sessions/${session.name}/typing`, { ...owner, op, ...data }, hubHeader);
      const meta = env.instance.typing.metadata(session);
      const owner = { ...binding, view: 'view', generation: 'generation', epoch: meta.epoch, revision: meta.revision };
      adapter.submitBaseline = () => ({ transcriptSize: 17 });
      adapter.managedTurnBaseline = () => ({ file: 'rollout', dev: 1, ino: 1, boundary_offset: 17, text_digest: 'digest' });
      adapter.submitCheck = async () => ++checks === 1 ? verifier.hold() : 'accepted';
      adapter.submissionOutcome = async observed => {
        const result = await lookup.hold();
        if (result) observed.protected_submit.turn_id = 'old-turn';
        return result;
      };
      let composer = { found: true, focused: true, empty: true };
      adapter.observeTerminalState = () => { reads++; return { focus: composer.focused ? 'composer' : 'other', composer }; };
      const tmux = env.instance.tmux.bind(env.instance);
      const writes = [];
      env.instance.tmux = (args, options) => {
        if (['paste-buffer', 'send-keys'].includes(args[0])) writes.push(args);
        if (args[0] === 'paste-buffer') composer = { found: true, focused: true, empty: false };
        if (args[0] === 'send-keys' && args.includes('Enter')) composer = { found: true, focused: true, empty: true };
        return tmux(args, options);
      };
      if (managed) {
        const save = env.instance.persistSessions.bind(env.instance);
        env.instance.persistSessions = async () => {
          await save();
          if (session.legacy_submit_attempts?.[0]?.id === 'original' && !writes.length) await atomicWrite.hold();
        };
      }
      submission = send('original');
      if (managed) {
        await atomicWrite.waitForReady(submission);
        assert.equal(writes.length, 0);
        const queued = env.instance.submitQueues.get(session.name);
        acquire = env.instance.typing.execute(session.name, { ...owner, op: 'acquire' });
        assert.notEqual(env.instance.submitQueues.get(session.name), queued);
        assert.equal(env.instance.typing.isActive(session), false);
        atomicWrite.release();
      }
      await verifier.waitForReady(submission);
      assert.deepEqual(writes.map(args => args[0]), ['paste-buffer', 'send-keys']);
      const persisted = async () => JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[session.name];
      const intent = (await persisted()).legacy_submit_attempts[0];
      assert.equal(intent.id, 'original');
      assert.equal(intent.text, 'Original input');
      assert.equal(intent.transcript_offset, 17);
      assert.deepEqual({ session_instance: intent.session_instance, pane_generation: intent.pane_generation }, binding);
      if (managed) {
        const pending = await persisted();
        assert.equal(pending.managed_turn.submit_id, 'original');
        assert.equal(pending.managed_turn.in_flight, true);
        assert.equal(pending.protected_submits.original.id, 'original');
        for (const [id, generation, state] of [['older', binding.pane_generation, 'running'],
          ['other-pane', binding.pane_generation - 1, 'running'], ['confirmed', binding.pane_generation, 'done']]) {
          session.accepted_submits[id] = { id, accepted: state === 'done', state };
          session.protected_submits[id] = { id, pane_generation: generation, text: id, state };
        }
        pendingStatus = status('original');
        await lookup.waitForReady(pendingStatus);
        owner.revision = (await duringVerification(acquire)).typing.revision;
      } else {
        assert.equal((await duringVerification(send('competing'))).status, 503);
        const acquired = await duringVerification(type('acquire'));
        assert.equal(acquired.status, 200);
        owner.revision = acquired.body.typing.revision;
      }
      assert.equal((await duringVerification(send('no-effect'))).body.code, 'typing_paused');
      const readsBeforeBatch = reads;
      batch = type('batch', { seq: 1, entries: [{ text: 'manual draft' }, { key: 'Left' }] });
      const typed = await duringVerification(batch);
      assert.equal(typed.status, 200, JSON.stringify(typed.body));
      assert.equal(reads, readsBeforeBatch);
      assert.deepEqual(writes.map(args => args.at(-1)), [`=${session.name}:@1.%2`, 'Enter', 'manual draft', 'Left']);
      const transferred = { id: 'original', state: 'unknown', ...binding, terminal_transferred: true };
      const held = (await persisted()).legacy_submit_attempts[0];
      assert.equal(held.state, 'terminal_transferred');
      assert.equal(held.attempt_id, intent.attempt_id);
      assert.equal(held.text, intent.text);
      assert.deepEqual((await duringVerification(status('original'))).body.submission, transferred);
      assert.deepEqual((await duringVerification(send('original'))).body.submission, transferred);
      if (managed) {
        assert.equal(held.evidence.id, 'original');
        assert.equal(session.managed_turn.invalidated, true);
        assert.equal((await status('older')).body.submission.terminal_transferred, true);
        assert.equal(session.protected_submits['other-pane'].state, 'running');
        assert.equal((await status('confirmed')).body.submission.state, 'done');
        lookup.release({ id: 'original', state: 'done', consumed: true });
        assert.deepEqual((await pendingStatus).body.submission, transferred);
      }
      assert.equal((await type('release')).status, 200);
      assert.equal(writes.length, 4);
      assert.equal(Boolean(session.turn_active), false);

      composer = { found: true, focused: false, empty: true };
      assert.equal((await send('next')).body.code, 'typing_draft');
      composer = { found: true, focused: true, empty: false };
      assert.equal((await send('next')).body.code, 'typing_draft');
      assert.equal(writes.length, 4);
      assert.equal((await status('next')).status, 404);
      composer = { found: true, focused: true, empty: true };
      assert.equal((await duringVerification(send('next'))).status, 200);
      assert.equal(writes.length, 6);
      const laterTurn = session.managed_turn;
      if (managed) verifier.release('accepted');
      else verifier.release('pending-enter');
      assert.deepEqual((await submission).body.submission, transferred);
      assert.equal(writes.length, 6);
      assert.equal(checks, 2);
      assert.equal(session.managed_turn, laterTurn);
      assert.deepEqual((await status('original')).body.submission, transferred);

      assert.equal((await api(env, 'DELETE', `/v1/sessions/${session.name}`, undefined, hubHeader)).status, 200);
      assert.deepEqual((await status('original')).body.submission, transferred);
      assert.deepEqual((await send('original')).body.submission, transferred);
      // Archive forgets the stopped worker, but its transferred receipt survives.
      if (managed) delete env.instance.sessions[session.name];
      else assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: session.thread_id }, hubHeader)).status, 200);
      assert.equal(env.instance.sessions[session.name], undefined);
      assert.deepEqual((await status('original')).body.submission, transferred);
      env.instance.sessions[session.name] = { ...started, status: 'ready', session_instance: 'replacement', pane_generation: 2 };
      assert.deepEqual((await send('original')).body.submission, transferred);
      assert.equal(writes.length, 6);
    } finally {
      atomicWrite.release();
      lookup.release(null);
      verifier.release('dropped');
      await Promise.allSettled([submission, batch, pendingStatus, acquire]);
      for (const key of methods) {
        if (originals[key] === undefined) delete adapter[key];
        else adapter[key] = originals[key];
      }
      await env.close();
    }
  });
}

test('compaction refuses an idle pane while legacy submit verification is held', async () => {
  const root = await temp();
  const pane = await fs.readFile(path.join(__dirname, 'fixtures/agy/idle.txt'), 'utf8');
  const env = await service(root, { pane, serviceOptions: { pasteSettleMs: 0, submitVerifyTimeoutMs: 0, submitMaxRetries: 0 } });
  const adapter = require('../../connectors/agy/machine');
  const originalCheck = adapter.submitCheck;
  const verifier = createMockGate('post-write legacy verifier');
  const name = 'wc-compaction-legacy-worker', url = `/v1/sessions/${name}`;
  let submission;
  try {
    const transcript = path.join(root, 'agy-transcript.jsonl');
    await fs.writeFile(transcript, '');
    const session = env.instance.sessions[name] = {
      name, role: 'worker', cli: 'agy', thread_id: 'compaction-legacy', status: 'ready',
      session_instance: 'compaction-legacy-pane', pane_generation: 1, turn_active: false, source_transcript: transcript,
    };
    assert.equal(adapter.compactReady(session, pane), true);
    adapter.submitCheck = () => verifier.hold();
    const paneWrites = async () => (await log(env)).split('\n').filter(line => /^tmux (load-buffer|paste-buffer|send-keys) /.test(line));
    await withEnv({ FAKE_SESSIONS: name }, async () => {
      submission = api(env, 'POST', `${url}/submit`, { text: 'Original input', submit_id: 'legacy' }, hubHeader);
      await verifier.waitForReady(submission);
      assert.equal(session.turn_active, false);
      const originalWrites = await paneWrites();
      assert.equal(originalWrites.length, 3);
      assert.equal(originalWrites.at(-1), `tmux send-keys -t =${name}:@1.%2 Enter`);

      const compaction = await fetch(`${env.base}${url}/compact`, { method: 'POST', headers: hubHeader, signal: AbortSignal.timeout(5000) });
      const result = await compaction.json();
      assert.equal(compaction.status, 409, JSON.stringify(result));
      assert.deepEqual(result, { error: 'session is not ready for compaction' });
      assert.equal(session.compacting, undefined);
      assert.deepEqual(await paneWrites(), originalWrites);

      verifier.release('accepted');
      assert.equal((await submission).status, 200);
    });
  } finally {
    verifier.release('accepted');
    await Promise.allSettled([submission]);
    adapter.submitCheck = originalCheck;
    env.instance.stopCompactionWatcher(name);
    await env.close();
  }
});

test('legacy submit uses the Pi live composer seam after manual Typing', async () => {
  const env = await service(await temp(), { serviceOptions: { pasteSettleMs: 0 } });
  const adapter = require('../../connectors/pi/machine');
  const original = adapter.manualResumeComposer;
  try {
    const started = await start(env, { role: 'worker' });
    const session = env.instance.sessions[started.name];
    session.cli = 'pi';
    const binding = { session_instance: session.session_instance, pane_generation: session.pane_generation };
    session.typing_takeover = { ...binding, stamp: 'test-takeover' };
    const drafts = ['ready footer, unknown editor', 'ready footer, draft', 'ready footer, empty editor'];
    let inspections = 0;
    adapter.manualResumeComposer = (observed, pane, screen) => {
      assert.equal(observed, session);
      assert.deepEqual(screen, { cursorX: 0, cursorY: 3, paneHeight: 5, inMode: false });
      const i = drafts.indexOf(pane.trim());
      assert.ok(i >= 0);
      inspections++;
      return [null, { focused: true, empty: false }, { focused: true, empty: true }][i];
    };
    const before = (await log(env)).split('\n').length;
    for (const [i, pane] of drafts.entries()) {
      await write(env.fake.pane, pane);
      const result = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'queued', submit_id: 'queue-id' }, hubHeader);
      assert.equal(result.status, i < 2 ? 409 : 200, JSON.stringify(result.body));
      if (i < 2) assert.equal(result.body.code, 'typing_draft');
    }
    const writes = (await log(env)).split('\n').slice(before - 1).filter(line => /paste-buffer|send-keys/.test(line));
    assert.equal(writes.length, 2);
    assert.equal(inspections, 4);
  } finally {
    if (original === undefined) delete adapter.manualResumeComposer;
    else adapter.manualResumeComposer = original;
    await env.close();
  }
});

test('hub route refuses a session token', async () => {
  const env = await service(await temp()); try { assert.equal((await api(env, 'GET', '/v1/sessions', undefined, { 'x-wheelchair-session-token': 'alpha' })).status, 401); } finally { await env.close(); }
});
test('archive stops the thread sessions and not another thread', async () => {
  const env = await service(await temp()); try {
    await start(env, { role: 'lead', thread_id: 'archive', token: 'archive-token' });
    await start(env, { role: 'worker', thread_id: 'archive', token: 'archive-worker-token' });
    await start(env, { role: 'lead', thread_id: 'other', token: 'other-token' });
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive' }, hubHeader);
    assert.equal(result.status, 200); assert.deepEqual(result.body.stopped.sort(), ['wc-archive-lead', 'wc-archive-worker']);
    assert.equal(env.instance.sessions['wc-archive-lead'], undefined);
    assert.equal(env.instance.sessions['wc-other-lead'].thread_id, 'other');
    assert.match(await log(env), /kill-session -t =wc-archive-lead/);
    assert.match(await log(env), /kill-session -t =wc-archive-worker/);
    assert.doesNotMatch(await log(env), /kill-session -t =wc-other-lead/);
  } finally { await env.close(); }
});
test('archive commits a dirty worktree and removes it while retaining its branch', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-dirty');
    await write(path.join(worktree, 'dirty.txt'), 'unfinished\n');
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-dirty' }, hubHeader);
    assert.equal(result.status, 200); assert.deepEqual(result.body.removed, [worktree]);
    assert.equal(result.body.committed[0].worktree, worktree);
    assert.match(git(['-C', repo, 'log', '-1', '--format=%s', 'wc/archive-dirty']).stdout, /^WIP: archived\n$/);
    assert.equal(git(['-C', repo, 'branch', '--list', 'wc/archive-dirty']).stdout.trim(), 'wc/archive-dirty');
    await assert.rejects(fs.access(worktree));
  } finally { await env.close(); }
});
test('archive forgets sessions whose worktree was already removed', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-gone');
    git(['-C', repo, 'worktree', 'remove', '--force', worktree]);
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-gone' }, hubHeader);
    assert.equal(result.status, 200); assert.deepEqual(result.body.kept, []);
    assert.equal(env.instance.sessions['wc-archive-gone-lead'], undefined);
  } finally { await env.close(); }
});
test('archive commits a worktree mid-merge as it stands', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-merge');
    await write(path.join(worktree, 'conflict.txt'), 'worktree\n');
    git(['-C', worktree, 'add', 'conflict.txt']); git(['-C', worktree, 'commit', '-m', 'worktree change']);
    git(['-C', repo, 'checkout', '-b', 'archive-merge-conflict']);
    await write(path.join(repo, 'conflict.txt'), 'other\n');
    git(['-C', repo, 'add', 'conflict.txt']); git(['-C', repo, 'commit', '-m', 'other change']);
    assert.equal(git(['-C', worktree, 'merge', 'archive-merge-conflict'], { allowFailure: true }).status, 1);
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-merge' }, hubHeader);
    assert.equal(result.status, 200); assert.deepEqual(result.body.removed, [worktree]);
    assert.match(git(['-C', repo, 'log', '-1', '--format=%s', 'wc/archive-merge']).stdout, /^WIP: archived \(mid-merge\)\n$/);
  } finally { await env.close(); }
});
test('archive keeps and reports a worktree mid-rebase', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-rebase');
    await write(path.join(worktree, 'rebase.txt'), 'worktree\n');
    git(['-C', worktree, 'add', 'rebase.txt']); git(['-C', worktree, 'commit', '-m', 'worktree change']);
    await write(path.join(repo, 'rebase.txt'), 'main\n');
    git(['-C', repo, 'add', 'rebase.txt']); git(['-C', repo, 'commit', '-m', 'main change']);
    assert.equal(git(['-C', worktree, 'rebase', 'main'], { allowFailure: true }).status, 1);
    await write(path.join(env.state, 'uploads', 'archive-rebase', '1-file'), 'saved');
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-rebase' }, hubHeader);
    assert.equal(result.body.uploads_removed, null);
    assert.equal(await fs.readFile(path.join(env.state, 'uploads', 'archive-rebase', '1-file'), 'utf8'), 'saved');
    assert.equal(env.instance.archivedThreads.has('archive-rebase'), false);
    assert.equal(result.status, 200); assert.deepEqual(result.body.removed, []);
    assert.deepEqual(result.body.kept, [{ worktree, reason: 'rebase in progress' }]);
    await fs.access(worktree);
  } finally { await env.close(); }
});
test('a retained rebase worktree is removed by archive after the rebase is aborted', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-rebase-retry');
    const mapper = await start(env, { role: 'mapper', thread_id: 'archive-rebase-retry', token: 'archive-rebase-retry-mapper', worktree });
    await write(path.join(worktree, 'rebase.txt'), 'worktree\n');
    git(['-C', worktree, 'add', 'rebase.txt']); git(['-C', worktree, 'commit', '-m', 'worktree change']);
    await write(path.join(repo, 'rebase.txt'), 'main\n');
    git(['-C', repo, 'add', 'rebase.txt']); git(['-C', repo, 'commit', '-m', 'main change']);
    assert.equal(git(['-C', worktree, 'rebase', 'main'], { allowFailure: true }).status, 1);
    const first = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-rebase-retry' }, hubHeader);
    assert.deepEqual(first.body.kept, [{ worktree, reason: 'rebase in progress' }]);
    const name = 'wc-archive-rebase-retry-lead';
    assert.equal(env.instance.sessions[name].archived_pending, true);
    assert.equal(env.instance.sessions[name].status, 'stopped');
    assert.equal(env.instance.sessions[mapper.name].archived_pending, true);
    git(['-C', worktree, 'rebase', '--abort']);
    const second = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-rebase-retry' }, hubHeader);
    assert.deepEqual(second.body.kept, []);
    assert.deepEqual(second.body.removed, [worktree]);
    assert.equal(env.instance.sessions[name], undefined);
    await assert.rejects(fs.access(worktree));
  } finally { await env.close(); }
});
test('archive route refuses a session token', async () => {
  const env = await service(await temp()); try { await start(env); assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 't' }, { 'x-wheelchair-session-token': 'alpha' })).status, 401); } finally { await env.close(); }
});
test('agent route refuses the machine secret', async () => {
  const env = await service(await temp()); try { await start(env); assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, hubHeader)).status, 401); } finally { await env.close(); }
});
test('Claude command line has session, hooks, bypass permission, and appended role prompt', async () => {
  const env = await service(await temp(), { pane: trustDialog }); try { await start(env); const calls = await log(env); assert.match(calls, /'claude' '--session-id' .* '--settings' .* '--permission-mode' 'bypassPermissions' '--append-system-prompt-file'/); assert.match(calls, /'WHEELCHAIR_MACHINE_ORIGIN=http:\/\/127\.0\.0\.1:\d+'/); const settings = await fs.readdir(path.join(env.state, 'settings')); const text = await fs.readFile(path.join(env.state, 'settings', settings[0]), 'utf8'); assert.match(text, /"Stop"/); assert.match(text, /"Notification"/); assert.match(text, /"cleanupPeriodDays":30/); assert.match(text, /"promptSuggestionEnabled":false/); } finally { await env.close(); }
});
test('Codex command line has session-name notify and inline projects trust', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try { await start(env, { cli: 'codex', role: 'worker', token: 'beta', brief: 'build it' }); const calls = await log(env); assert.match(calls, /'codex' '--dangerously-bypass-approvals-and-sandbox'/); assert.match(calls, /notify=\[.*"codex","wc-t-worker"\]/); assert.match(calls, /projects=\{.*trust_level/); assert.match(calls, /check_for_update_on_startup=false/); assert.match(calls, /\[wc:role\]/); } finally { await env.close(); }
});
test('Claude trust dialog is answered Down then Enter', async () => {
  const env = await service(await temp(), { pane: trustDialog }); try { await start(env); const calls = await log(env); assert.match(calls, /send-keys -t wc-t-lead Down/); assert.match(calls, /send-keys -t wc-t-lead Enter/); } finally { await env.close(); }
});
const themePicker = " Let's get started.\n\n Choose the text style that looks best with your terminal\n To change this later, run /theme\n\n     Auto (match terminal)\n ❯ ✔ Dark mode\n     Light mode\n";
const securityNotes = ' Security notes:\n 1. Claude can make mistakes.\n Press Enter to continue…\n';
test('Claude first-run theme picker and security notes are answered with Enter alone, and are not ready', async () => {
  for (const pane of [themePicker, securityNotes]) {
    const env = await service(await temp(), { pane }); try { await start(env); const calls = await log(env); assert.match(calls, /send-keys -t wc-t-lead Enter/); assert.doesNotMatch(calls, /send-keys -t wc-t-lead Down/); assert.notEqual(env.instance.sessions['wc-t-lead'].status, 'ready'); } finally { await env.close(); }
  }
  const adapter = require('../../connectors/claude/machine.js');
  assert.equal(adapter.readyText({ permission_mode: 'bypass' }, themePicker + '⏵⏵ bypass permissions on\n❯ \n'), false);
});
test('session is stuck after 30 seconds then becomes ready', async () => {
  const env = await service(await temp(), { pane: 'loading' }); try { await start(env); const session = env.instance.sessions['wc-t-lead']; session.created_at = new Date(Date.now() - 31_000).toISOString(); await env.instance.checkReady(session); assert.equal(session.status, 'stuck'); await write(env.fake.pane, readyClaude); await env.instance.checkReady(session); assert.equal(session.status, 'ready'); } finally { await env.close(); }
});
test('submit is bracketed paste followed by one Enter', async () => {
  const env = await service(await temp()); try { await start(env); await api(env, 'POST', '/v1/sessions/wc-t-lead/submit', { text: 'first\nsecond' }, hubHeader); const calls = await log(env); assert.match(calls, /load-buffer -b/); assert.match(calls, /paste-buffer -p -d -b .* -t =wc-t-lead:@1.%2/); assert.match(calls, /send-keys -t =wc-t-lead:@1.%2 Enter/); } finally { await env.close(); }
});
test('raw keys add no Enter', async () => {
  const env = await service(await temp()); try { await start(env); const before = (await log(env)).split('\n').length; await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', { keys: 'C-c' }, hubHeader); const after = (await log(env)).split('\n').slice(before - 1).join('\n'); assert.match(after, /send-keys -t wc-t-lead C-c/); assert.doesNotMatch(after, /C-c Enter/); } finally { await env.close(); }
});
test('hook posts a turn-ended event', async () => {
  const env = await service(await temp()); try { await start(env); const before = (await fs.readdir(path.join(env.state, 'spool', 'events'))).length; const result = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.status, 202); assert.equal((await fs.readdir(path.join(env.state, 'spool', 'events'))).length, before + 1); } finally { await env.close(); }
});
test('hook posts a permission prompt', async () => {
  const env = await service(await temp()); try { await start(env); const result = await api(env, 'POST', '/v1/agent/hooks', { type: 'prompt', notification_type: 'permission_prompt' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ok, true); } finally { await env.close(); }
});
test('hook ignores an idle prompt', async () => {
  const env = await service(await temp()); try { await start(env); const result = await api(env, 'POST', '/v1/agent/hooks', { type: 'prompt', notification_type: 'idle_prompt' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ignored, true); } finally { await env.close(); }
});
test('down-service hook is rebound to its session and drained when service starts', async () => {
  const root = await temp(); const first = await service(root); await start(first); await first.close();
  const state = path.join(root, 'state'); const configured = JSON.parse(await fs.readFile(path.join(state, 'machine.json'), 'utf8')); await write(path.join(state, 'machine.json'), JSON.stringify({ ...configured, host: '127.0.0.1', port: 1 }));
  const hook = path.join(process.cwd(), 'machine', 'hook.sh'); const priorState = process.env.WHEELCHAIR_STATE_DIR; const priorToken = process.env.WHEELCHAIR_SESSION_TOKEN;
  process.env.WHEELCHAIR_STATE_DIR = state; process.env.WHEELCHAIR_SESSION_TOKEN = 'alpha'; spawnSync(hook, ['claude', 'wc-t-lead'], { input: JSON.stringify({ hook_event_name: 'Stop' }), encoding: 'utf8' }); restoreEnv({ WHEELCHAIR_STATE_DIR: priorState, WHEELCHAIR_SESSION_TOKEN: priorToken });
  const spooled = await Promise.all((await fs.readdir(path.join(state, 'spool', 'events'))).map(async file => JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', file), 'utf8'))));
  // The first service's own ready event spooled too (no hub then); the hook's event has no thread_id until drained.
  const hooked = spooled.filter(event => event.type === 'turn-ended'); assert.equal(hooked.length, 1); assert.equal(hooked[0].thread_id, undefined);
  const hub = await hubServer(); const env = await service(root, { config: { hub_url: hub.url } }); try { await new Promise(resolve => setTimeout(resolve, 15)); assert.equal((await fs.readdir(path.join(env.state, 'spool', 'events'))).length, 0); const call = hub.calls.find(entry => entry.path === '/api/machine/events' && JSON.parse(entry.body).type === 'turn-ended'); assert.ok(call); const posted = JSON.parse(call.body); assert.equal(posted.thread_id, 't'); assert.match(posted.delivery_id, /^[0-9a-f-]{36}$/); } finally { await env.close(); await hub.close(); }
});
test('Codex binding rejects title notify and requires literal role marker plus rollout', async () => {
  const env = await service(await temp(), { pane: readyCodex }); const prior = process.env.CODEX_HOME;
  try {
    await start(env, { cli: 'codex' }); process.env.CODEX_HOME = path.join(path.dirname(env.state), 'codex');
    let result = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'title', 'input-messages': ['Generate a concise title'] }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ignored, true);
    result = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'none', 'input-messages': ['[wc:role] work'] }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ignored, true);
    await write(path.join(process.env.CODEX_HOME, 'sessions', '2026', '11', '14', 'rollout-x-real.jsonl'), '{}\n');
    result = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'real', 'input-messages': ['[wc:role] work'] }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ok, true); assert.equal(env.instance.sessions['wc-t-lead'].codex_thread_id, 'real');
  } finally { if (prior === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = prior; await env.close(); }
});
test('transcript copy dedupes content after source shrinks', async () => {
  const env = await service(await temp()); try { await start(env); const source = path.join(path.dirname(env.state), 'source.jsonl'); await write(source, '{"one":1}\n{"two":2}\n'); const session = env.instance.sessions['wc-t-lead']; await env.instance.copyTranscript(session, source); await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source); assert.equal((await fs.readFile(session.transcript_path, 'utf8')).trim().split('\n').length, 2); } finally { await env.close(); }
});
test('card spool keeps order and retries until acknowledged', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try { await start(env); const first = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, { 'x-wheelchair-session-token': 'alpha' }); const second = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'two', text: 'two' }] }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(first.body.spooled, true); assert.equal(second.body.spooled, true); assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 2); hub.setStatus(200); await env.instance.drainSpool('cards'); assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0); const cards = hub.calls.filter(call => call.path.endsWith('/cards')); assert.equal(JSON.parse(cards.at(-2).body).delivery_id, first.body.id); assert.equal(JSON.parse(cards.at(-1).body).delivery_id, second.body.id); assert.match(cards.at(-2).body, /"id":"one"/); assert.match(cards.at(-1).body, /"id":"two"/); } finally { await env.close(); await hub.close(); }
});
test('a card stored before a hub 500 is queued and deduplicated on drain', async () => {
  const hub = await hubServer(200, { failAfterStore: true }); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    const result = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(result.status, 202);
    assert.equal(result.body.spooled, true);
    await env.instance.drainSpool('cards');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    assert.equal(hub.delivered.size, 1);
    const cards = hub.calls.filter(call => call.path.endsWith('/cards')).map(call => JSON.parse(call.body));
    assert.equal(cards.length, 2);
    assert.ok(cards[0].delivery_id);
    assert.equal(cards[0].delivery_id, cards[1].delivery_id);
  } finally { await env.close(); await hub.close(); }
});
test('a refused card is returned to its worker, retained as rejected, and does not stop a following result', async () => {
  const hub = await hubServer(); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env); await start(env, { role: 'worker', token: 'worker-token' });
    const refused = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('worker-token'));
    assert.equal(refused.status, 422); assert.match(refused.body.error, /worker may not post idea/);
    const rejected = await fs.readdir(path.join(env.state, 'spool', 'rejected', 'cards'));
    assert.equal(rejected.length, 1);
    const accepted = await api(env, 'POST', '/v1/agent/cards', { kind: 'result' }, agentHeader('worker-token'));
    assert.equal(accepted.status, 200);
    assert.equal(JSON.parse(hub.calls.filter(call => call.path.endsWith('/cards')).at(-1).body).kind, 'result');
  } finally { await env.close(); await hub.close(); }
});
test('a refused spooled card moves aside and the following card drains', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env); await start(env, { role: 'worker', token: 'worker-token' });
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('worker-token'))).status, 202);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'result' }, agentHeader('worker-token'))).status, 202);
    hub.setStatus(200); await env.instance.drainSpool('cards');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'rejected', 'cards'))).length, 1);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    const delivered = hub.calls.filter(call => call.path.endsWith('/cards') && call.status === 200).map(call => JSON.parse(call.body).kind);
    assert.deepEqual(delivered, ['result']);
  } finally { await env.close(); await hub.close(); }
});
test('done is never spooled when the hub is unavailable or earlier cards are waiting', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    const cards = path.join(env.state, 'spool', 'cards');
    const done = () => api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('alpha'));
    const first = await done(); assert.equal(first.status, 503); assert.match(first.body.error, /try again in a minute/);
    assert.equal((await fs.readdir(cards)).length, 0);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('alpha'))).status, 202);
    const second = await done(); assert.equal(second.status, 503); assert.match(second.body.error, /try again in a minute/);
    assert.equal((await fs.readdir(cards)).length, 1);
  } finally { await env.close(); await hub.close(); }
  const offline = await service(await temp()); try {
    await start(offline);
    assert.equal((await api(offline, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('alpha'))).status, 503);
    assert.equal((await fs.readdir(path.join(offline.state, 'spool', 'cards'))).length, 0);
  } finally { await offline.close(); }
});
test('permit is never spooled when the hub is unavailable or earlier cards are waiting', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    const cards = path.join(env.state, 'spool', 'cards');
    const permit = () => api(env, 'POST', '/v1/agent/cards', { kind: 'permit' }, agentHeader('alpha'));
    const first = await permit(); assert.equal(first.status, 503); assert.match(first.body.error, /the permit card was not recorded; try again in a minute/);
    assert.equal((await fs.readdir(cards)).length, 0);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('alpha'))).status, 202);
    const second = await permit(); assert.equal(second.status, 503); assert.match(second.body.error, /the permit card was not recorded; try again in a minute/);
    assert.equal((await fs.readdir(cards)).length, 1);
  } finally { await env.close(); await hub.close(); }
  const offline = await service(await temp()); try {
    await start(offline);
    const result = await api(offline, 'POST', '/v1/agent/cards', { kind: 'permit' }, agentHeader('alpha'));
    assert.equal(result.status, 503); assert.match(result.body.error, /the permit card was not recorded; try again in a minute/);
    assert.equal((await fs.readdir(path.join(offline.state, 'spool', 'cards'))).length, 0);
  } finally { await offline.close(); }
});
test('permit is relayed synchronously and returns the hub\'s answer', async () => {
  const hub = await hubServer(200, { answer: { id: 'permit-card-1' }, delay: 100 });
  const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    const pending = api(env, 'POST', '/v1/agent/cards', { kind: 'permit', pr_url: 'https://github.com/o/r/pull/7', why: 'fix it' }, agentHeader('alpha'));
    let settled = false; pending.then(() => { settled = true; }, () => { settled = true; });
    const deadline = Date.now() + 5000;
    while (!hub.calls.some(call => call.path.endsWith('/cards')) && !settled && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(hub.calls.some(call => call.path.endsWith('/cards')), 'the machine must contact the hub before answering a permit card');
    const cardsWhileWaiting = await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => []);
    assert.equal(cardsWhileWaiting.filter(file => file.endsWith('.json')).length, 0);
    const result = await pending;
    assert.equal(result.status, 200);
    assert.equal(result.body.id, 'permit-card-1');
    const cards = await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => []);
    assert.equal(cards.filter(file => file.endsWith('.json')).length, 0);
    const calls = hub.calls.filter(call => call.path.endsWith('/cards'));
    assert.equal(calls.length, 1);
    assert.equal(JSON.parse(calls[0].body).kind, 'permit');
  } finally { await env.close(); await hub.close(); }

  const refusedHub = await hubServer(422, { answer: { error: 'that pull request is closed' } });
  const refusedEnv = await service(await temp(), { config: { hub_url: refusedHub.url } }); try {
    await start(refusedEnv);
    const result = await api(refusedEnv, 'POST', '/v1/agent/cards', { kind: 'permit', pr_url: 'https://github.com/o/r/pull/7', why: 'fix it' }, agentHeader('alpha'));
    assert.equal(result.status, 422);
    assert.equal(result.body.error, 'that pull request is closed');
    const cards = await fs.readdir(path.join(refusedEnv.state, 'spool', 'cards')).catch(() => []);
    assert.equal(cards.filter(file => file.endsWith('.json')).length, 0);
  } finally { await refusedEnv.close(); await refusedHub.close(); }
});
for (const kind of ['post_verify', 'resolve', 'package_done', 'disposition']) {
  test(`${kind} is never spooled when the hub is unavailable or earlier cards are waiting`, async () => {
    const message = `the ${kind} card was not recorded; try again in a minute`;
    const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
      await start(env);
      const cards = path.join(env.state, 'spool', 'cards');
      const post = () => api(env, 'POST', '/v1/agent/cards', { kind }, agentHeader('alpha'));
      const first = await post(); assert.equal(first.status, 503); assert.match(first.body.error, new RegExp(message));
      assert.equal((await fs.readdir(cards)).length, 0);
      assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('alpha'))).status, 202);
      const second = await post(); assert.equal(second.status, 503); assert.match(second.body.error, new RegExp(message));
      assert.equal((await fs.readdir(cards)).length, 1);
    } finally { await env.close(); await hub.close(); }
    const offline = await service(await temp()); try {
      await start(offline);
      const result = await api(offline, 'POST', '/v1/agent/cards', { kind }, agentHeader('alpha'));
      assert.equal(result.status, 503); assert.match(result.body.error, new RegExp(message));
      assert.equal((await fs.readdir(path.join(offline.state, 'spool', 'cards'))).length, 0);
    } finally { await offline.close(); }
  });
  test(`${kind} is relayed synchronously and returns the hub's exact answer`, async () => {
    const hub = await hubServer(200, { answer: { id: `${kind}-card-1`, exact: true }, delay: 100 });
    const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
      await start(env);
      const pending = api(env, 'POST', '/v1/agent/cards', { kind }, agentHeader('alpha'));
      let settled = false; pending.then(() => { settled = true; }, () => { settled = true; });
      const deadline = Date.now() + 5000;
      while (!hub.calls.some(call => call.path.endsWith('/cards')) && !settled && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
      assert.ok(hub.calls.some(call => call.path.endsWith('/cards')));
      assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => [])).filter(file => file.endsWith('.json')).length, 0);
      const result = await pending;
      assert.equal(result.status, 200); assert.deepEqual(result.body, { id: `${kind}-card-1`, exact: true });
      assert.equal(JSON.parse(hub.calls.find(call => call.path.endsWith('/cards')).body).kind, kind);
      assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => [])).filter(file => file.endsWith('.json')).length, 0);
    } finally { await env.close(); await hub.close(); }
    const refusedHub = await hubServer(422, { answer: { error: `${kind} exact refusal` } });
    const refusedEnv = await service(await temp(), { config: { hub_url: refusedHub.url } }); try {
      await start(refusedEnv);
      const result = await api(refusedEnv, 'POST', '/v1/agent/cards', { kind }, agentHeader('alpha'));
      assert.equal(result.status, 422); assert.deepEqual(result.body, { error: `${kind} exact refusal` });
      assert.equal((await fs.readdir(path.join(refusedEnv.state, 'spool', 'cards')).catch(() => [])).filter(file => file.endsWith('.json')).length, 0);
    } finally { await refusedEnv.close(); await refusedHub.close(); }
  });
}
test('done waits beyond five seconds for a hub refusal', async () => {
  const hub = await hubServer(422, { delay: 6000 }); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('alpha'))).status, 422);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
  } finally { await env.close(); await hub.close(); }
});
test('concurrent card drains send each spooled card exactly once', async () => {
  const hub = await hubServer(); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    await env.instance.spool('cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }], session: 'wc-t-lead', thread_id: 't' });
    await Promise.all([env.instance.drainSpool('cards'), env.instance.drainSpool('cards')]);
    assert.equal(hub.calls.filter(call => call.path.endsWith('/cards')).length, 1);
  } finally { await env.close(); await hub.close(); }
});
test('status keeps the version read when the service was constructed', async () => {
  await withEnv({ FAKE_GIT_VERSION: 'boot-commit' }, async () => {
    const env = await service(await temp()); try {
      process.env.FAKE_GIT_VERSION = 'after-pull';
      const status = await api(env, 'GET', '/v1/status', undefined, hubHeader);
      assert.equal(status.body.version, 'boot-commit');
    } finally { await env.close(); }
  });
});
test('two starts of one name at once launch one tmux session', async () => {
  const root = await temp(); const env = await service(root); try {
    const worktree = path.join(root, 'work-twice'); await fs.mkdir(worktree, { recursive: true });
    const body = { role: 'worker', cli: 'claude', thread_id: 't', token: 'twice', name: 'wc-t-worker-1', worktree };
    const [first, second] = await Promise.all([env.instance.start(body), env.instance.start(body)]);
    assert.equal(first.name, second.name);
    const launches = (await log(env)).split('\n').filter(line => line.startsWith('tmux new-session') && line.includes('wc-t-worker-1'));
    assert.equal(launches.length, 1);
  } finally { await env.close(); }
});
test('a worktree starts from origin trunk and records trunk as its default branch', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root, 'trunk');
    const session = await start(env, { thread_id: 'trunk', token: 'trunk-token', project_dir: repo, project: 'project', serviceWorktree: true });
    assert.equal(session.default_branch, 'trunk');
    assert.equal(git(['-C', repo, 'merge-base', '--is-ancestor', 'origin/trunk', session.branch]).status, 0);
  } finally { await env.close(); }
});
for (const [what, variable] of [['git fetch', 'FAKE_FETCH_SLEEP'], ['systemd-run', 'FAKE_SCOPE_SLEEP']]) test(`a slow ${what} in a session start does not hold up a status check`, async () => {
  const root = await temp(); const env = await service(root); process.env[variable] = '6'; try {
    const repo = path.join(root, 'project'); await fs.mkdir(repo, { recursive: true });
    // The status check runs in its own process: a service that blocks would also freeze a timer
    // in this one, and the check would then only begin once the fetch was over.
    const probe = `setTimeout(async () => { const began = Date.now(); const r = await fetch(${JSON.stringify(`${env.base}/v1/status`)}, { headers: ${JSON.stringify(hubHeader)} }); await r.text(); console.log(JSON.stringify({ status: r.status, waited: Date.now() - began })); }, 500);`;
    const checked = new Promise((resolve, reject) => { let out = ''; const child = spawn(process.execPath, ['-e', probe]); child.stdout.on('data', c => { out += c; }); child.on('error', reject); child.on('close', () => resolve(out)); });
    const starting = start(env, { thread_id: 'slow', token: 'slow-token', project_dir: repo, project: 'project', serviceWorktree: true });
    const { status, waited } = JSON.parse(await checked);
    assert.equal(status, 200);
    // A blocked service would make the check wait about 5 s; 3 s leaves room for a busy machine.
    assert.ok(waited < 3000, `status took ${waited} ms while it ran`);
    assert.equal((await starting).name, 'wc-slow-lead');
  } finally { delete process.env[variable]; await env.close(); }
});
test('a worker start after an overlapping failed one skips the branch the other took', async () => {
  const root = await temp(); const env = await service(root); try {
    const repo = path.join(root, 'project'); await fs.mkdir(repo, { recursive: true });
    const input = (n) => ({ role: 'worker', thread_id: 'gap', token: `gap-${n}`, name: `wc-gap-worker-${n}`, project_dir: repo, project: 'project', serviceWorktree: true });
    process.env.FAKE_FETCH_FAIL_ONCE = path.join(root, 'fetch-failed');
    // Hold the first fetch until both starts have reserved their branches. Request order
    // alone does not determine which start finishes its asynchronous preparation first.
    const createWorktree = env.instance.createWorktree.bind(env.instance);
    const allocated = new Map();
    const allocation = (name) => new Promise(resolve => allocated.set(name, resolve));
    const firstAllocated = allocation('wc-gap-worker-1');
    const secondAllocated = allocation('wc-gap-worker-2');
    const within = (promise, what) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), 10000).unref())]);
    env.instance.createWorktree = (body, name) => {
      const result = createWorktree(body, name);
      allocated.get(name)?.();
      return result;
    };
    const inRepoQueue = env.instance.inRepoQueue.bind(env.instance);
    let releaseFetch;
    const fetchGate = new Promise(resolve => { releaseFetch = resolve; });
    let firstQueue = true;
    env.instance.inRepoQueue = (repoPath, run) => {
      if (!firstQueue) return inRepoQueue(repoPath, run);
      firstQueue = false;
      return inRepoQueue(repoPath, async () => { await fetchGate; return run(); });
    };
    const firstStart = api(env, 'POST', '/v1/sessions', { cli: 'claude', ...input(1) }, hubHeader);
    let secondStart;
    try {
      await within(firstAllocated, 'the first branch allocation');
      secondStart = start(env, input(2));
      await within(secondAllocated, 'the second branch allocation');
    } finally { releaseFetch(); }
    const [failed, second] = await Promise.all([firstStart, secondStart]);
    assert.notEqual(failed.status, 201);
    assert.equal(second.branch, 'wc-gap-w2');
    assert.equal((await start(env, input(3))).branch, 'wc-gap-w3');
  } finally { delete process.env.FAKE_FETCH_FAIL_ONCE; await env.close(); }
});
test('two worker starts in one thread overlapping in git get different branches', async () => {
  const root = await temp(); const env = await service(root); process.env.FAKE_FETCH_SLEEP = '1'; try {
    const repo = path.join(root, 'project'); await fs.mkdir(repo, { recursive: true });
    const input = (n) => ({ role: 'worker', thread_id: 'pair', token: `pair-${n}`, name: `wc-pair-worker-${n}`, project_dir: repo, project: 'project', serviceWorktree: true });
    const [first, second] = await Promise.all([start(env, input(1)), start(env, input(2))]);
    assert.notEqual(first.branch, second.branch);
    assert.deepEqual([first.branch, second.branch].sort(), ['wc-pair-w1', 'wc-pair-w2']);
  } finally { delete process.env.FAKE_FETCH_SLEEP; await env.close(); }
});
test('a worker restart reuses its worktree and branch, while a missing worktree is refused', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo } = await startedWorktree(env, root, 'reuse');
    const first = await start(env, { role: 'worker', thread_id: 'reuse', token: 'worker-one', project_dir: repo, project: 'project', serviceWorktree: true });
    const before = git(['-C', repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/wc-reuse-w']).stdout;
    const replacement = await start(env, { role: 'worker', name: 'wc-reuse-worker-2', thread_id: 'reuse', token: 'worker-two', worktree: first.worktree, branch: first.branch });
    assert.equal(replacement.worktree, first.worktree); assert.equal(replacement.branch, first.branch);
    assert.equal(git(['-C', repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/wc-reuse-w']).stdout, before);
    const missing = await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'claude', thread_id: 'reuse', token: 'worker-three', name: 'wc-reuse-worker-3', worktree: path.join(root, 'missing-worker-worktree'), branch: first.branch }, hubHeader);
    assert.equal(missing.status, 400); assert.match(missing.body.error, /does not exist/);
  } finally { await env.close(); }
});
test('transcript copies wait for a complete JSONL line before advancing their offset', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'partial.jsonl');
    await write(source, '{"one":1}\n{"two":'); await env.instance.copyTranscript(session, source);
    assert.deepEqual((await fs.readFile(session.transcript_path, 'utf8')).trim().split('\n').map(JSON.parse), [{ one: 1 }]);
    await fs.appendFile(source, '2}\n'); await env.instance.copyTranscript(session, source);
    assert.deepEqual((await fs.readFile(session.transcript_path, 'utf8')).trim().split('\n').map(JSON.parse), [{ one: 1 }, { two: 2 }]);
  } finally { await env.close(); }
});
test('overlapping transcript copies append each new line once', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'busy.jsonl');
    await write(source, '{"one":1}\n{"two":2}\n');
    await Promise.all(Array.from({ length: 8 }, () => env.instance.copyTranscript(session, source)));
    assert.deepEqual((await fs.readFile(session.transcript_path, 'utf8')).trim().split('\n').map(JSON.parse), [{ one: 1 }, { two: 2 }]);
  } finally { await env.close(); }
});

test('a live session serves its kept transcript copy after the source transcript disappears', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'gone.jsonl');
    await write(source, '{"kept":true}\n'); await env.instance.copyTranscript(session, source); session.source_transcript = source;
    await fs.rename(source, `${source}.gone`);
    const transcript = await env.instance.transcript(session.name);
    assert.equal(transcript.data, '{"kept":true}\n');
  } finally { await env.close(); }
});
test('Claude trust is checked within a second instead of waiting for the two-second readiness poll', async () => {
  const env = await service(await temp(), { pane: 'loading' }); try {
    await start(env); await write(env.fake.pane, trustDialog); const deadline = Date.now() + 1_000;
    let calls = '';
    while (Date.now() < deadline) {
      calls = await log(env);
      if (calls.includes('send-keys -t wc-t-lead Down') && calls.includes('send-keys -t wc-t-lead Enter')) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.match(calls, /send-keys -t wc-t-lead Down/); assert.match(calls, /send-keys -t wc-t-lead Enter/);
  } finally { await env.close(); }
});
test('agent session forward retries then reports hub unavailable', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try { await start(env); env.instance.retryWindow = 500; env.instance.retryDelay = 5; await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), /hub unavailable/); assert.ok(hub.calls.filter(call => call.path.endsWith('/session')).length > 1); } finally { await env.close(); await hub.close(); }
});
test('git refuses paths outside the calling worktree', async () => {
  const env = await service(await temp()); try { await start(env); const result = await api(env, 'POST', '/v1/agent/git', { operation: 'commit', paths: ['../outside'], message: 'm' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.status, 403); } finally { await env.close(); }
});
test('git commit completes a resolved merge and refuses remaining conflicts', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'commit-merge');
    for (const file of ['one.txt', 'two.txt']) await write(path.join(worktree, file), 'worktree\n');
    git(['-C', worktree, 'add', 'one.txt', 'two.txt']); git(['-C', worktree, 'commit', '-m', 'worktree']);
    for (const file of ['one.txt', 'two.txt']) await write(path.join(repo, file), 'main\n');
    git(['-C', repo, 'add', 'one.txt', 'two.txt']); git(['-C', repo, 'commit', '-m', 'main']);
    assert.equal(git(['-C', worktree, 'merge', 'main'], { allowFailure: true }).status, 1);
    await write(path.join(worktree, 'one.txt'), 'resolved one\n');
    const commit = paths => api(env, 'POST', '/v1/agent/git', { operation: 'commit', paths, message: 'resolve merge' }, agentHeader('commit-merge-token'));
    const refused = await commit(['one.txt']); assert.equal(refused.body.ok, false);
    assert.equal(git(['-C', worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD']).status, 0);
    await write(path.join(worktree, 'two.txt'), 'resolved two\n');
    const completed = await commit(['two.txt']); assert.equal(completed.body.ok, true, completed.body.stderr);
    assert.notEqual(git(['-C', worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFailure: true }).status, 0);
    assert.equal(git(['-C', worktree, 'rev-list', '--parents', '-n', '1', 'HEAD']).stdout.trim().split(' ').length, 3);
  } finally { await env.close(); }
});
test('git commit refuses no paths', async () => {
  const env = await service(await temp()); try { await start(env); const result = await api(env, 'POST', '/v1/agent/git', { operation: 'commit' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.status, 400); } finally { await env.close(); }
});
test('sub-lead plan commits publish build progress without a separate card post', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { realGit: true, config: { hub_url: hub.url } });
  try {
    const { worktree } = await startedWorktree(env, root, 'build-progress');
    const first = await start(env, { role: 'sub-lead', thread_id: 'build-progress', worktree, token: 'build-first' });
    const plan = 'docs/plans/example/PLAN.md';
    const posts = () => hub.calls.filter(call => call.path.endsWith('/cards') && call.status === 200).map(call => JSON.parse(call.body));
    const save = async (token, statuses, { stage = 'implementing', owner = first.name, blankBeforeRows = false } = {}) => {
      const rows = statuses.map((status, i) => `| T${i + 1} | Task ${i + 1} | ${owner} | ${status} |`);
      await write(path.join(worktree, plan), [
        `status: ${stage}`, '', '## Implementation Tasks', '', '| # | Objective | Session id | Status |',
        '|---|---|---|---|', ...(blankBeforeRows ? [''] : []), ...rows, '', '## Log', '',
      ].join('\n'));
      const response = await api(env, 'POST', '/v1/agent/git',
        { operation: 'commit', paths: [plan], message: 'Update implementation tasks' }, agentHeader(token));
      assert.equal(response.body.ok, true, response.body.stderr);
      await env.instance.drainSpool('cards');
    };
    const dispatched = Array(7).fill('in_progress');
    await save('build-first', dispatched);
    assert.equal(posts().at(-1).done, 0);
    assert.deepEqual(posts().at(-1).tasks.map(task => task.status), dispatched);

    await save('build-first', dispatched, { owner: 'replacement-worker' });
    assert.equal(posts().at(-1).done, 0);
    git(['-C', worktree, 'switch', '-c', 'worker-result']);
    await write(path.join(worktree, 'worker-result.txt'), 'worker result\n');
    git(['-C', worktree, 'add', 'worker-result.txt']);
    git(['-C', worktree, 'commit', '-m', 'Worker result']);
    git(['-C', worktree, 'switch', '-']);
    const merged = await api(env, 'POST', '/v1/agent/git', { operation: 'merge', args: ['worker-result'] }, agentHeader('build-first'));
    assert.equal(merged.body.ok, true);
    assert.equal(posts().at(-1).done, 0);

    await api(env, 'DELETE', `/v1/sessions/${first.name}`, undefined, hubHeader);
    const restarted = await start(env, { role: 'sub-lead', name: 'wc-build-progress-sub-lead-2',
      thread_id: 'build-progress', worktree, token: 'build-restarted' });
    const reconciled = ['done', 'done', 'done', 'done', 'done', 'pending', 'in_progress'];
    hub.setStatus(503);
    await save('build-restarted', reconciled, { owner: restarted.name, blankBeforeRows: true });
    assert.equal(posts().at(-1).done, 0);
    hub.setStatus(200);
    await env.instance.drainSpool('cards');
    const updated = posts().at(-1);
    assert.equal(updated.session, restarted.name);
    assert.equal(updated.done, 5);
    assert.equal(updated.total, 7);
    assert.deepEqual(updated.tasks.map(task => task.status), reconciled);

    await save('build-restarted', reconciled, { stage: 'verifying' });
    assert.equal(posts().at(-1).delivery_id, updated.delivery_id);
  } finally { await env.close(); await hub.close(); }
});
test('a verifier gets its own detached worktree at the lead\'s unpushed commit', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'verify');
    await write(path.join(worktree, 'fix.txt'), 'fixed\n');
    git(['-C', worktree, 'add', 'fix.txt']); git(['-C', worktree, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-m', 'fix']);
    const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const verifier = await start(env, { role: 'verifier', cli: 'codex', name: 'wc-verify-verifier', thread_id: 'verify', token: 'v-token', project_dir: repo, project: 'project', default_branch: 'main', verify_ref: 'wc/verify', serviceWorktree: true });
    assert.notEqual(verifier.worktree, worktree);
    assert.equal(git(['-C', verifier.worktree, 'rev-parse', 'HEAD']).stdout.trim(), head);
  } finally { await env.close(); }
});
test('stopping a verifier removes its throwaway worktree even with untracked files', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'verify-stop');
    const verifier = await start(env, { role: 'verifier', cli: 'codex', name: 'wc-verify-stop-verifier', thread_id: 'verify-stop', token: 'verify-stop-token', project_dir: repo, project: 'project', default_branch: 'main', verify_ref: 'wc/verify-stop', serviceWorktree: true });
    assert.notEqual(verifier.worktree, worktree);
    await write(path.join(verifier.worktree, 'left-by-test.txt'), 'untracked\n');
    const stopped = await api(env, 'DELETE', `/v1/sessions/${verifier.name}`, undefined, hubHeader);
    assert.equal(stopped.status, 200);
    await assert.rejects(fs.access(verifier.worktree));
  } finally { await env.close(); }
});
test('a hub refusal reaches the agent at once, without retries', async () => {
  const hub = await hubServer(400); const env = await service(await temp(), { config: { hub_url: hub.url } }); try { await start(env); env.instance.retryWindow = 2000; env.instance.retryDelay = 5; await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), (error) => error.status === 400); assert.equal(hub.calls.filter(call => call.path.endsWith('/session')).length, 1); } finally { await env.close(); await hub.close(); }
});
test('a hub refusal detail reaches the agent', async () => {
  const detail = '--round requires a positive integer and is only allowed for reviewers';
  const hub = await hubServer(400, { answer: { error: 'app-error', detail } }); const env = await service(await temp(), { config: { hub_url: hub.url } });
  try { await start(env); await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), (error) => error.message === detail); } finally { await env.close(); await hub.close(); }
});
test('a commit with no message is refused rather than titled for the agent', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { worktree, session } = await startedWorktree(env, root, 'nomsg');
    await write(path.join(worktree, 'a.txt'), 'a\n');
    const result = await api(env, 'POST', '/v1/agent/git', { operation: 'commit', paths: ['a.txt'] }, { 'x-wheelchair-session-token': 'nomsg-token' });
    assert.equal(result.status, 400); assert.match(JSON.stringify(result.body), /message/);
    assert.ok(session);
  } finally { await env.close(); }
});
test('a thread branch made from origin/main tracks nothing', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { worktree } = await startedWorktree(env, root, 'track');
    const upstream = git(['-C', worktree, 'rev-parse', '--abbrev-ref', '@{upstream}'], { allowFailure: true });
    assert.notEqual(upstream.status, 0, upstream.stdout);
  } finally { await env.close(); }
});
test('a new worktree links the clone\'s installed packages and git ignores the link', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root);
    await write(path.join(repo, 'viewer', 'package.json'), '{}\n');
    git(['-C', repo, 'add', 'viewer/package.json']); git(['-C', repo, 'commit', '-m', 'viewer']); git(['-C', repo, 'push']);
    await write(path.join(repo, 'viewer', 'node_modules', 'dep', 'index.js'), 'x\n');
    const session = await start(env, { thread_id: 'pkgs', token: 'pkgs-token', project_dir: repo, project: 'project', default_branch: 'main', serviceWorktree: true });
    const link = path.join(session.worktree, 'viewer', 'node_modules');
    assert.equal(await fs.readlink(link), path.join(repo, 'viewer', 'node_modules'));
    assert.equal(await fs.readFile(path.join(link, 'dep', 'index.js'), 'utf8'), 'x\n');
    assert.equal(git(['-C', session.worktree, 'status', '--porcelain']).stdout, '');
  } finally { await env.close(); }
});
test('a hub 500 reaches the agent at once; a 502 is retried', async () => {
  const hub = await hubServer(500); const env = await service(await temp(), { config: { hub_url: hub.url } }); try { await start(env); env.instance.retryWindow = 2000; env.instance.retryDelay = 5; await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), (error) => error.status === 500); assert.equal(hub.calls.filter(call => call.path.endsWith('/session')).length, 1); hub.setStatus(502); env.instance.retryWindow = 500; await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'b' }), /hub unavailable/); assert.ok(hub.calls.filter(call => call.path.endsWith('/session')).length > 2); } finally { await env.close(); await hub.close(); }
});
test('a refused start is a 400 with the reason', async () => {
  const env = await service(await temp()); try { const result = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'alpha' }, hubHeader); assert.equal(result.status, 400); assert.match(result.body.error, /worktree or project_dir required/); } finally { await env.close(); }
});
test('a Codex notify payload is posted as turn-ended, keeping its last message', async () => {
  const root = await temp(); const state = path.join(root, 'state'); const bodies = [];
  const server = http.createServer((request, response) => { let body = ''; request.on('data', c => { body += c; }); request.on('end', () => { bodies.push(JSON.parse(body)); response.writeHead(202); response.end('{}'); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await write(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: server.address().port }));
    const notify = JSON.stringify({ type: 'agent-turn-complete', 'thread-id': 'x', 'last-assistant-message': 'No findings.' });
    await new Promise((resolve, reject) => { const child = spawn(process.execPath, [path.join(process.cwd(), 'machine', 'lib', 'hook-post.js'), state, 'tok', 'codex', 'wc-t-reviewer'], { stdio: ['pipe', 'ignore', 'inherit'] }); trackChild(child); child.on('exit', resolve); child.on('error', reject); child.stdin.end(notify); });
    assert.equal(bodies[0].type, 'turn-ended'); assert.equal(bodies[0]['last-assistant-message'], 'No findings.');
  } finally { await closeHttpServer(server); }
});
test('an archived session\'s kept transcript is still served; an unknown one is not', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { session } = await startedWorktree(env, root, 'kept');
    await write(path.join(env.state, 'transcripts', 'kept', `${session.name}.jsonl`), '{"line":1}\n');
    const archived = await api(env, 'POST', '/v1/archive', { thread_id: 'kept' }, hubHeader);
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    const result = await api(env, 'GET', `/v1/sessions/${session.name}/transcript`, undefined, hubHeader);
    assert.equal(result.status, 200); assert.equal(result.body.data, '{"line":1}\n');
    const unknown = await api(env, 'GET', '/v1/sessions/wc-nope-lead/transcript', undefined, hubHeader);
    assert.equal(unknown.status, 404);
  } finally { await env.close(); }
});
test('a stopped session is not reported stuck while it shuts down', async () => {
  const hub = await hubServer(); const env = await service(await temp(), { pane: 'shutting down', config: { hub_url: hub.url } }); try {
    await start(env); const session = env.instance.sessions['wc-t-lead'];
    session.status = 'stopped'; session.created_at = new Date(Date.now() - 60_000).toISOString();
    await env.instance.pollReadiness();
    assert.equal(session.status, 'stopped');
    assert.equal(hub.calls.filter(call => call.body.includes('"stuck"')).length, 0);
  } finally { await env.close(); await hub.close(); }
});

async function withEnv(vars, body) {
  const prior = Object.fromEntries(Object.keys(vars).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(vars)) process.env[key] = value;
  try { return await body(); } finally { for (const [key, value] of Object.entries(prior)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
}
const agentHeader = token => ({ 'x-wheelchair-session-token': token });

test('a relayed permission prompt is reported cleared when the pane shows input again', async () => {
  const hub = await hubServer(200, { answer: { applied: true } }); const env = await service(await temp(), { pane: 'Do you want to proceed?\n❯ 1. Yes\n', config: { hub_url: hub.url } }); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; session.status = 'ready';
    await api(env, 'POST', '/v1/agent/hooks', { type: 'prompt', notification_type: 'permission_prompt' }, agentHeader('alpha'));
    assert.equal(session.prompt_open, true);
    await env.instance.pollReadiness();
    assert.equal(hub.calls.filter(call => call.body.includes('prompt-cleared')).length, 0);
    await write(env.fake.pane, readyClaude); await env.instance.pollReadiness();
    await env.instance.drainSpool('events');
    const cleared = hub.calls.filter(call => call.body.includes('prompt-cleared'));
    assert.equal(cleared.length, 1); assert.equal(JSON.parse(cleared[0].body).session, 'wc-t-lead'); assert.equal(session.prompt_open, false);
    await env.instance.pollReadiness();
    assert.equal(hub.calls.filter(call => call.body.includes('prompt-cleared')).length, 1);
    assert.equal(hub.calls.filter(call => call.body.includes('"ready"')).length, 0);
  } finally { await env.close(); await hub.close(); }
});
test('a Claude transcript is found by session id before any Stop hook', async () => {
  const root = await temp(); const config = path.join(root, 'claude-config');
  await withEnv({ CLAUDE_CONFIG_DIR: config }, async () => {
    const env = await service(root); try {
      await start(env); const session = env.instance.sessions['wc-t-lead'];
      assert.equal((await api(env, 'GET', '/v1/sessions/wc-t-lead/transcript', undefined, hubHeader)).body.data, '');
      await write(path.join(config, 'projects', '-some-project', `${session.cli_session_id}.jsonl`), '{"a":1}\n');
      const result = await api(env, 'GET', '/v1/sessions/wc-t-lead/transcript', undefined, hubHeader);
      assert.equal(result.body.data, '{"a":1}\n'); assert.match(session.source_transcript, /-some-project/);
    } finally { await env.close(); }
  });
});
test('the spool is retried on a timer until the hub acknowledges', async () => {
  const hub = await hubServer(503);
  await withEnv({ WHEELCHAIR_SPOOL_INTERVAL_MS: '20' }, async () => {
    const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
      await start(env); await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, agentHeader('alpha'));
      assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 1);
      hub.setStatus(200);
      for (let i = 0; i < 50 && (await fs.readdir(path.join(env.state, 'spool', 'cards'))).length; i += 1) await new Promise(resolve => setTimeout(resolve, 20));
      assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    } finally { await env.close(); await hub.close(); }
  });
});
test('a failed tmux listing reports running as unknown, and "no server" as not running', async () => {
  await withEnv({ FAKE_SESSIONS: 'wc-t-lead scratch' }, async () => {
    const env = await service(await temp()); try {
      await start(env);
      const listed = async () => (await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body;
      assert.equal((await listed()).find(s => s.name === 'wc-t-lead').running, true);
      await withEnv({ FAKE_LS_ERR: 'server exited unexpectedly' }, async () => {
        const sessions = await listed();
        assert.equal('running' in sessions.find(s => s.name === 'wc-t-lead'), false);
        assert.equal(sessions.some(s => s.name === 'scratch'), false);
      });
      await withEnv({ FAKE_LS_ERR: 'no server running on /tmp/tmux-1000/default' }, async () => {
        assert.equal((await listed()).find(s => s.name === 'wc-t-lead').running, false);
      });
      await withEnv({ FAKE_LS_ERR: 'error connecting to /tmp/tmux-1000/default (Permission denied)' }, async () => {
        assert.equal('running' in (await listed()).find(s => s.name === 'wc-t-lead'), false);
      });
    } finally { await env.close(); }
  });
});
test('a replacement worker is refused while another worker still runs in its worktree', async () => {
  await withEnv({ FAKE_GIT_VERSION: 'wc-t-w1' }, async () => {
    const env = await service(await temp()); try {
      const worktree = path.join(path.dirname(env.state), 'work-shared');
      const first = await start(env, { role: 'worker', cli: 'codex', name: 'wc-t-worker', worktree, branch: 'wc-t-w1' });
      const replace = (name) => api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'codex', thread_id: 't', token: 'beta', name, worktree, branch: 'wc-t-w1' }, hubHeader);
      await withEnv({ FAKE_SESSIONS: first.name }, async () => {
        const refused = await replace('wc-t-worker-2');
        assert.equal(refused.status, 409); assert.match(refused.body.error, /in use \(wc-t-worker\)/);
      });
      await withEnv({ FAKE_LS_ERR: 'server exited unexpectedly' }, async () => {
        assert.equal((await replace('wc-t-worker-2')).status, 409);
      });
      // Recorded as stopped while tmux still has it (a failed kill) is still in use.
      env.instance.sessions[first.name].status = 'stopped';
      await withEnv({ FAKE_SESSIONS: first.name }, async () => {
        assert.equal((await replace('wc-t-worker-2')).status, 409);
      });
      assert.equal((await replace('wc-t-worker-2')).status, 201);
      await withEnv({ FAKE_SESSIONS: 'wc-t-worker-2' }, async () => {
        const second = await replace('wc-t-worker-3');
        assert.equal(second.status, 409); assert.match(second.body.error, /wc-t-worker-2/);
      });
      await withEnv({ FAKE_SESSIONS: 'wc-t-worker-2' }, async () => {
        const noBranch = await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'codex', thread_id: 't', token: 'gamma', name: 'wc-t-worker-4', worktree }, hubHeader);
        assert.equal(noBranch.status, 409);
      });
    } finally { await env.close(); }
  });
});
test('status lists other tmux sessions read-only and typing into them is refused', async () => {
  await withEnv({ FAKE_SESSIONS: 'wc-t-lead scratch' }, async () => {
    const env = await service(await temp()); try {
      await start(env);
      const sessions = (await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body;
      assert.equal(sessions.find(s => s.name === 'wc-t-lead').managed, true);
      assert.deepEqual(sessions.find(s => s.name === 'scratch'), { name: 'scratch', managed: false, running: true });
      assert.equal((await api(env, 'POST', '/v1/sessions/scratch/keys', { keys: 'C-c' }, hubHeader)).status, 404);
      assert.equal((await api(env, 'POST', '/v1/sessions/scratch/submit', { text: 'x' }, hubHeader)).status, 404);
      assert.equal((await api(env, 'DELETE', '/v1/sessions/scratch', undefined, hubHeader)).status, 404);
      assert.doesNotMatch(await log(env), /kill-session -t scratch|send-keys -t scratch/);
    } finally { await env.close(); }
  });
});
test('a live wc-* tmux session missing from sessions.json is rebuilt and tokenless', async () => {
  await withEnv({ FAKE_SESSIONS: 'wc-abc-worker-2 other' }, async () => {
    const env = await service(await temp()); try {
      const recovered = env.instance.sessions['wc-abc-worker-2'];
      assert.equal(recovered.thread_id, 'abc'); assert.equal(recovered.role, 'worker'); assert.equal(recovered.status, 'ready'); assert.equal(recovered.recovered, true);
      assert.equal(env.instance.sessions.other, undefined);
      assert.equal((await api(env, 'POST', '/v1/sessions/wc-abc-worker-2/keys', { keys: 'C-c' }, hubHeader)).status, 200);
      assert.equal((await api(env, 'GET', '/v1/sessions/wc-abc-worker-2/pane', undefined, hubHeader)).status, 200);
      assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, {})).status, 401);
      assert.equal(JSON.parse(await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8'))['wc-abc-worker-2'].recovered, true);
      assert.equal((await api(env, 'DELETE', '/v1/sessions/wc-abc-worker-2', undefined, hubHeader)).status, 200);
    } finally { await env.close(); }
  });
});
test('pane history captures requested scrollback and rejects invalid values', async () => {
  const env = await service(await temp()); try {
    await start(env);
    assert.equal((await api(env, 'GET', '/v1/sessions/wc-t-lead/pane?history=2000', undefined, hubHeader)).status, 200);
    assert.match(await log(env), /tmux capture-pane -p -e -S -2000 -t =wc-t-lead:/);
    await fs.writeFile(env.fake.log, '');
    assert.equal((await api(env, 'GET', '/v1/sessions/wc-t-lead/pane', undefined, hubHeader)).status, 200);
    assert.doesNotMatch(await log(env), /capture-pane.* -S /);
    for (const value of ['2001', 'abc']) {
      const response = await api(env, 'GET', `/v1/sessions/wc-t-lead/pane?history=${value}`, undefined, hubHeader);
      assert.equal(response.status, 400); assert.deepEqual(response.body, { error: 'history must be 0-2000' });
    }
  } finally { await env.close(); }
});
test('worktree-remove: only a merged, finished worker of the same thread, called by a sub-lead', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'wr');
    const common = { thread_id: 'wr', project_dir: repo, project: 'project', default_branch: 'main', serviceWorktree: true };
    const lead = agentHeader('wr-token'); const remove = (header, args) => api(env, 'POST', '/v1/agent/git', { operation: 'worktree-remove', args }, header);
    const worker = await start(env, { ...common, role: 'worker', token: 'w-token' });
    assert.equal((await remove(agentHeader('w-token'), [worker.name])).status, 400);
    env.instance.sessions['wc-wr-lead'].role = 'sub-lead';
    assert.equal((await remove(lead, ['wc-other-worker'])).status, 400);
    assert.equal((await remove(lead, ['wc-wr-lead'])).status, 400);
    await withEnv({ FAKE_SESSIONS: worker.name }, async () => { const r = await remove(lead, [worker.name]); assert.equal(r.status, 400); assert.match(r.body.error, /running/); });
    await write(path.join(worker.worktree, 'w.txt'), 'w\n');
    git(['-C', worker.worktree, 'add', 'w.txt']); git(['-C', worker.worktree, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-m', 'w']);
    const unmerged = await remove(lead, [worker.name]); assert.equal(unmerged.status, 400); assert.match(unmerged.body.error, /not fully merged/);
    await fs.access(worker.worktree);
    git(['-C', worktree, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'merge', 'wc-wr-w1']);
    const done = await remove(lead, [worker.name]); assert.equal(done.status, 200); assert.equal(done.body.ok, true, JSON.stringify(done.body));
    await assert.rejects(fs.access(worker.worktree));
    assert.equal(env.instance.sessions[worker.name].worktree_removed, true);
  } finally { await env.close(); }
});
test('a Claude session gets the model the hub chose, and none when it chose none', async () => {
  const env = await service(await temp()); try {
    await start(env, { model: 'haiku' }); assert.match(await log(env), /'--model' 'haiku'/);
  } finally { await env.close(); }
  const plain = await service(await temp()); try { await start(plain); assert.doesNotMatch(await log(plain), /--model/); } finally { await plain.close(); }
});
test('Claude login comes from claude auth status', async () => {
  const env = await service(await temp()); const prior = process.env.FAKE_CLAUDE_AUTH; try {
    assert.equal(env.instance.cliStatus('claude').logged_in, true);
    process.env.FAKE_CLAUDE_AUTH = '{"loggedIn":false}';
    assert.equal(env.instance.cliStatus('claude').logged_in, false);
    process.env.FAKE_CLAUDE_AUTH = 'not json';
    assert.equal(env.instance.cliStatus('claude').logged_in, false);
  } finally { if (prior === undefined) delete process.env.FAKE_CLAUDE_AUTH; else process.env.FAKE_CLAUDE_AUTH = prior; await env.close(); }
});

const readyBypass = '⏵⏵ bypass permissions on (shift+tab to cycle)\n❯ \n';
const bypassWarning = 'WARNING: Claude Code running in Bypass Permissions mode\n❯ 1. No, exit\n  2. Yes, I accept\n';
const argvOf = (env, name = 'wc-t-lead') => env.instance.sessions[name].command;
const flagValue = (argv, flag) => argv[argv.indexOf(flag) + 1];

test('permission_mode: bypass by default and when named, auto maps to auto, anything else is refused', async () => {
  const env = await service(await temp()); try {
    await start(env, { thread_id: 'a', token: 'a' });
    assert.equal(flagValue(argvOf(env, 'wc-a-lead'), '--permission-mode'), 'bypassPermissions');
    assert.equal(env.instance.sessions['wc-a-lead'].permission_mode, 'bypass');
    const defaultSettings = JSON.parse(await fs.readFile(path.join(env.state, 'settings', 'wc-a-lead.json'), 'utf8'));
    assert.equal(defaultSettings.skipDangerousModePermissionPrompt, true);
    env.fake.pane && await fs.writeFile(env.fake.pane, readyAuto);
    await start(env, { thread_id: 'b', token: 'b', permission_mode: 'auto' });
    assert.equal(flagValue(argvOf(env, 'wc-b-lead'), '--permission-mode'), 'auto');
    assert.equal(env.instance.sessions['wc-b-lead'].permission_mode, 'auto');
    const autoSettings = JSON.parse(await fs.readFile(path.join(env.state, 'settings', 'wc-b-lead.json'), 'utf8'));
    assert.equal(autoSettings.skipDangerousModePermissionPrompt, undefined);
    env.fake.pane && await fs.writeFile(env.fake.pane, readyBypass);
    await start(env, { thread_id: 'c', token: 'c', permission_mode: 'bypass' });
    assert.equal(flagValue(argvOf(env, 'wc-c-lead'), '--permission-mode'), 'bypassPermissions');
    assert.equal(env.instance.sessions['wc-c-lead'].permission_mode, 'bypass');
    for (const bad of ['bypassPermissions', 'yolo', 5, '']) {
      const result = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'd', token: 'd', worktree: env.state, permission_mode: bad }, hubHeader);
      assert.equal(result.status, 400, String(bad)); assert.match(result.body.error, /permission_mode/);
    }
    assert.equal(env.instance.sessions['wc-d-lead'], undefined);
  } finally { await env.close(); }
});
test('permission_mode does not change Codex', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', token: 'beta', permission_mode: 'bypass', codex_mode: 'sandboxed', effort: 'max' });
    const argv = argvOf(env, 'wc-t-worker');
    assert.deepEqual(argv.slice(0, 6), ['codex', '-s', 'workspace-write', '-a', 'never', '-c']);
    assert.ok(!argv.some(a => /bypass|--effort|--permission-mode/.test(a)));
  } finally { await env.close(); }
});
test('codex_mode: unrestricted by default for all roles, sandboxed isolates workers and keeps reviewers read-only, anything else is refused', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', token: 'a', thread_id: 'a' });
    const free = argvOf(env, 'wc-a-worker');
    assert.deepEqual(free.slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
    assert.ok(!free.includes('-s') && !free.includes('-a'));
    assert.ok(free.some(a => /^notify=/.test(a)) && free.some(a => /trust_level/.test(a)));
    assert.equal(env.instance.sessions['wc-a-worker'].codex_mode, 'unrestricted');
    await start(env, { cli: 'codex', role: 'worker', token: 'b', thread_id: 'b', codex_mode: 'sandboxed' });
    assert.deepEqual(argvOf(env, 'wc-b-worker').slice(0, 7), ['codex', '-s', 'workspace-write', '-a', 'never', '-c', 'sandbox_workspace_write.network_access=true']);
    assert.equal(env.instance.sessions['wc-b-worker'].codex_mode, 'sandboxed');
    await start(env, { cli: 'codex', role: 'reviewer', token: 'c', thread_id: 'c', codex_mode: 'unrestricted' });
    assert.deepEqual(argvOf(env, 'wc-c-reviewer').slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
    await start(env, { cli: 'codex', role: 'reviewer', token: 'r', thread_id: 'r', codex_mode: 'sandboxed' });
    const reviewer = argvOf(env, 'wc-r-reviewer');
    assert.deepEqual(reviewer.slice(0, 5), ['codex', '-s', 'read-only', '-a', 'never']);
    assert.ok(!reviewer.includes('--dangerously-bypass-approvals-and-sandbox'));
    for (const bad of ['yolo', '', 1, null]) {
      const result = await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'codex', thread_id: 'd', token: 'd', worktree: env.state, codex_mode: bad }, hubHeader);
      assert.equal(result.status, 400, String(bad)); assert.match(result.body.error, /codex_mode/);
    }
  } finally { await env.close(); }
});
test('codex_mode does not change Claude', async () => {
  const env = await service(await temp()); try {
    await start(env, { thread_id: 'u', token: 'u', codex_mode: 'unrestricted' });
    assert.ok(!argvOf(env, 'wc-u-lead').some(a => /dangerously|sandbox/.test(a)));
  } finally { await env.close(); }
});
test('Codex effort is passed as model_reasoning_effort when set', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', thread_id: 'effort', token: 'effort', effort: 'xhigh' });
    const argv = argvOf(env, 'wc-effort-worker');
    const index = argv.indexOf('model_reasoning_effort=xhigh');
    assert.ok(index > 0);
    assert.deepEqual(argv.slice(index - 1, index + 1), ['-c', 'model_reasoning_effort=xhigh']);
  } finally { await env.close(); }
});
test('Codex without effort has no model_reasoning_effort setting', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', thread_id: 'noeffort', token: 'noeffort' });
    assert.ok(!argvOf(env, 'wc-noeffort-worker').some(a => a.startsWith('model_reasoning_effort')));
  } finally { await env.close(); }
});
test('a bypass session is ready on the bypass status line, not on the auto one, and an auto session the reverse', async () => {
  const env = await service(await temp(), { pane: readyBypass }); try {
    const bypass = await start(env, { thread_id: 'x', token: 'x', permission_mode: 'bypass' });
    assert.equal(bypass.status, 'ready');
    const auto = await start(env, { thread_id: 'y', token: 'y', permission_mode: 'auto' });
    assert.equal(auto.status, 'starting');
    await fs.writeFile(env.fake.pane, readyAuto);
    const other = await start(env, { thread_id: 'z', token: 'z', permission_mode: 'bypass' });
    assert.equal(other.status, 'starting');
  } finally { await env.close(); }
});
test('a Bypass Permissions confirmation is answered Down then Enter, and the session is not ready until it clears', async () => {
  const env = await service(await temp(), { pane: bypassWarning }); try {
    const session = await start(env, { permission_mode: 'bypass' });
    assert.equal(session.status, 'starting');
    const calls = await log(env);
    assert.match(calls, /send-keys -t wc-t-lead Down\nbash|send-keys -t wc-t-lead Down/);
    assert.match(calls, /send-keys -t wc-t-lead Enter/);
    await fs.writeFile(env.fake.pane, readyBypass);
    assert.equal(await env.instance.checkReady(env.instance.sessions['wc-t-lead']), true);
  } finally { await env.close(); }
});
test('effort adds --effort for Claude and is refused when unknown', async () => {
  const env = await service(await temp()); try {
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
      await start(env, { thread_id: `e${effort}`, token: effort, effort });
      assert.equal(flagValue(argvOf(env, `wc-e${effort}-lead`), '--effort'), effort);
    }
    await start(env, { thread_id: 'none', token: 'none' });
    assert.ok(!argvOf(env, 'wc-none-lead').includes('--effort'));
    const bad = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'bad', worktree: env.state, effort: 'ultra' }, hubHeader);
    assert.equal(bad.status, 400); assert.match(bad.body.error, /effort/);
  } finally { await env.close(); }
});
test('composed prompts, provider pointers, and ledger', async () => {
  const env = await service(await temp()); try {
    const root = path.resolve(__dirname, '../..');
    const names = ['Artifact','Workflow','ScheduleWakeup','SendFeedback','ShareOnboardingGuide','ReportFindings','ListAgents','ArtifactComments','ArtifactData','CronCreate','CronDelete','CronList','RemoteTrigger','PushNotification','PublishPlugin','DesignSync','EnterWorktree','ExitWorktree','EnterPlanMode','ExitPlanMode','AskUserQuestion','EndConversation'];
    for (const role of ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier']) {
      const session = await start(env, { role, thread_id: role, role_layers: '  final layer  ' });
      const file = path.join(env.state, 'prompts', `${session.name}.md`), prompt = await fs.readFile(file, 'utf8');
      const cards = !['reviewer', 'verifier'].includes(role);
      const realism = ['lead', 'sub-lead', 'reviewer', 'verifier'].includes(role);
      const repoLaw = ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier'].includes(role);
      assert.ok(prompt.startsWith(`Role: ${role}\nYour role rules${cards ? ' and card rules' : ''} are below, already loaded: do not read these files again unless this text is no longer in your context. \`<root>\` is \`${root}\`.`));
      assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app', `${role}.md`), 'utf8')).trimEnd()));
      assert.equal(prompt.includes('--- realism.md ---'), realism);
      if (realism) {
        assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/realism.md'), 'utf8')).trimEnd()));
        if (cards) assert.ok(prompt.indexOf('--- realism.md ---') < prompt.indexOf('--- cards.md ---'));
      }
      assert.equal(prompt.includes('--- repo-law.md ---'), repoLaw);
      if (repoLaw) {
        assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/repo-law.md'), 'utf8')).trimEnd()));
        const lawIndex = prompt.indexOf('--- repo-law.md ---');
        if (realism) assert.ok(prompt.indexOf('--- realism.md ---') < lawIndex);
        if (cards) assert.ok(lawIndex < prompt.indexOf('--- cards.md ---'));
      }
      assert.equal(prompt.includes('--- cards.md ---'), cards);
      if (role === 'designer') assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/cards.md'), 'utf8')).trimEnd()));
      assert.equal(prompt.includes('--- cards-lead.md ---'), role === 'lead');
      assert.ok(prompt.endsWith('\n\nfinal layer'));
      assert.equal(flagValue(session.command, '--append-system-prompt-file'), file);
      assert.equal(flagValue(session.command, '--disallowedTools'), names.join(','));
      for (const flag of ['--append-system-prompt', '--strict-mcp-config', '--disable-slash-commands']) assert.ok(!session.command.includes(flag));
      if (role === 'lead') { assert.ok(Buffer.byteLength(prompt) > 30000); assert.ok(session.command.join(' ').length < 8192); }
    }
    const custom = await start(env, { thread_id: 'custom', role_prompt: 'custom prompt', role_layers: 'ignored' });
    assert.equal(await fs.readFile(path.join(env.state, 'prompts', `${custom.name}.md`), 'utf8'), 'Role: lead\ncustom prompt');
    assert.ok(!(await fs.readFile(path.join(env.state, 'prompts', `${custom.name}.md`), 'utf8')).includes('repo-law.md'));
    const ledger = (await fs.readFile(path.join(env.state, 'session-ledger.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(ledger.length, 8); assert.deepEqual(Object.keys(ledger[0]), ['at','name','role','provider','model','account_dir','cli_session_id','thread_id']);
    assert.equal(ledger[0].account_dir, null); assert.equal(ledger[0].provider, 'claude');
    await fs.unlink(path.join(env.state, 'session-ledger.jsonl')); await fs.mkdir(path.join(env.state, 'session-ledger.jsonl'));
    await start(env, { thread_id: 'ledger-error' });
    const bad = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'bad', worktree: env.state, role_layers: 5 }, hubHeader); assert.equal(bad.status, 400);
  } finally { await env.close(); }
});
test('Codex and Antigravity first messages point to prompt files', async () => {
  // Antigravity's prepare writes ~/.gemini/config/hooks.json; keep it off the real home.
  const home = await temp(); const oldHome = process.env.HOME; process.env.HOME = home;
  try { for (const cli of ['codex', 'agy']) {
    const env = await service(await temp(), { pane: cli === 'codex' ? readyCodex : '? for shortcuts' }); try {
      const brief = 'x'.repeat(100000);
      const session = await start(env, { cli, role: 'worker', brief, ...(cli === 'agy' ? { model: 'gemini-3-pro' } : {}) });
      const message = env.instance.sessions[session.name].pending_initial || await log(env);
      const pointer = `[wc:role] Role: worker\nRead ${path.join(env.state, 'prompts', `${session.name}.md`)} before responding: it holds your role rules and card rules. Read it again only if it is no longer in your context.\n\n${brief}`;
      assert.ok(message.includes(pointer)); assert.ok(pointer.length - brief.length < 1000);
    } finally { await env.close(); }
  } } finally { process.env.HOME = oldHome; }
});
test('prompt failures precede worktree creation and permit retry', async () => {
  const root = await temp(), env = await service(root, { realGit: true }); try {
    const repo = await project(root);
    const body = { role: 'worker', cli: 'claude', thread_id: 'failure', token: 'x', project_dir: repo, project: 'project', name: 'wc-failure-worker' };
    const originalRead = require('node:fs').readFileSync;
    require('node:fs').readFileSync = function(file, ...args) { if (String(file).endsWith('/protocol/app/worker.md')) throw new Error(`missing ${file}`); return originalRead.call(this, file, ...args); };
    try { const result = await api(env, 'POST', '/v1/sessions', body, hubHeader); assert.notEqual(result.status, 201); assert.match(result.body.error, /worker.md/); } finally { require('node:fs').readFileSync = originalRead; }
    await fs.mkdir(path.join(env.state, 'prompts', 'wc-failure-worker.md'), { recursive: true });
    assert.notEqual((await api(env, 'POST', '/v1/sessions', body, hubHeader)).status, 201);
    assert.equal(git(['-C', repo, 'worktree', 'list', '--porcelain']).stdout.match(/^worktree /gm).length, 1);
    assert.equal(git(['-C', repo, 'branch', '--list', 'wc-failure*']).stdout.trim(), '');
    await fs.rmdir(path.join(env.state, 'prompts', 'wc-failure-worker.md'));
    assert.equal((await api(env, 'POST', '/v1/sessions', body, hubHeader)).status, 201);
  } finally { await env.close(); }
});

async function withEnv(values, body) {
  const prior = {}; for (const key of Object.keys(values)) { prior[key] = process.env[key]; process.env[key] = values[key]; }
  try { return await body(); } finally { for (const key of Object.keys(values)) { if (prior[key] === undefined) delete process.env[key]; else process.env[key] = prior[key]; } }
}
test('/v1/preview runs claude -p with the prompt on stdin and returns trimmed stdout', async () => {
  const env = await service(await temp()); try {
    const result = await withEnv({ FAKE_PREVIEW_OUT: '  rewritten sample  ' }, () => api(env, 'POST', '/v1/preview', { prompt: 'rewrite this', model: 'claude-haiku-5-5' }, hubHeader));
    assert.equal(result.status, 200); assert.deepEqual(result.body, { text: 'rewritten sample' });
    const calls = await log(env);
    assert.match(calls, /claude -p --model claude-haiku-5-5 --permission-mode dontAsk/);
    assert.match(calls, /lane=1/);
    assert.equal(await fs.readFile(`${env.fake.log}.stdin`, 'utf8'), 'rewrite this');
  } finally { await env.close(); }
});
test('/v1/preview refuses a bad request, a session token, and reports a non-zero exit with the last stderr line', async () => {
  const env = await service(await temp()); try {
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, { 'x-wheelchair-session-token': 'alpha' })).status, 401);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x', model: '--bad flag' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: '  ', model: 'm' }, hubHeader)).status, 400);
    let result = await withEnv({ FAKE_PREVIEW_EXIT: '3', FAKE_PREVIEW_ERR: 'first\nNot logged in' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(result.status, 502); assert.deepEqual(result.body, { error: 'Not logged in' });
    result = await withEnv({ FAKE_PREVIEW_EXIT: '4' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(result.status, 502); assert.deepEqual(result.body, { error: 'claude exited 4' });
  } finally { await env.close(); }
});
test('/v1/preview times out with 504 without blocking the service, and reports claude not installed with 503', async () => {
  const env = await service(await temp()); try {
    env.instance.previewTimeoutMs = 300;
    const slow = withEnv({ FAKE_PREVIEW_SLEEP: '5' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal((await api(env, 'GET', '/health')).status, 200); // the loop is free while the preview waits
    const result = await slow;
    assert.equal(result.status, 504); assert.deepEqual(result.body, { error: 'preview timed out after 60 s' });
    const missing = await withEnv({ PATH: '/nonexistent-wheelchair-test' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(missing.status, 503); assert.deepEqual(missing.body, { error: 'claude is not installed' });
  } finally { await env.close(); }
});

test('account starts bind the CLI environment, validate directories, and report account status', async () => {
  const root = await temp(); const oldHome = process.env.HOME; process.env.HOME = root;
  const env = await service(root);
  try {
    for (const [cli, variable, id] of [['claude', 'CLAUDE_CONFIG_DIR', 'one'], ['codex', 'CODEX_HOME', 'two']]) {
      await start(env, { cli, thread_id: id, account: { id, dir: `~/.wheelchair/accounts/${id}` } });
      assert.match(await log(env), new RegExp(`${variable}=${root}/\\.wheelchair/accounts/${id}`));
    }
    const defaultSession = await start(env, { thread_id: 'default' });
    assert.equal(defaultSession.account, 'default-claude');
    const invalid = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'x', worktree: root, account: { id: 'bad', dir: '~/elsewhere/bad' } }, hubHeader);
    assert.equal(invalid.status, 400);
    const status = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.deepEqual(status.body.accounts.map(a => a.id).sort(), ['default-claude', 'default-gemini', 'default-gpt', 'default-kimi', 'default-openrouter', 'one', 'two']);
    const preflight = await api(env, 'POST', '/v1/preflight', { dir: '~/elsewhere/bad' }, hubHeader); assert.equal(preflight.status, 400);
  } finally { await env.close(); process.env.HOME = oldHome; }
});

test('usage and failures are forwarded with account and limit time', async () => {
  const root = await temp(); const hub = await hubServer(); const env = await service(root, { config: { hub_url: hub.url } });
  try {
    const session = await start(env);
    const headers = { 'x-wheelchair-session-token': 'alpha' };
    await api(env, 'POST', '/v1/agent/hooks', { type: 'usage-source', payload: { rate_limits: { five_hour: { used_percentage: 100, resets_at: 2000000000 }, seven_day: { used_percentage: 40, resets_at: 2100000000 } } } }, headers);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'limit-hit', error: 'rate_limit' }, headers);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-failed', error: 'broken' }, headers);
    const events = hub.calls.map(c => JSON.parse(c.body)).filter(x => x.session === session.name);
    assert.equal(events.find(e => e.type === 'usage').reading.account, 'default-claude');
    assert.equal(events.find(e => e.type === 'limit-hit').limited_until, new Date(2000000000 * 1000).toISOString());
    assert.equal(events.find(e => e.type === 'turn-failed').error, 'broken');
  } finally { await env.close(); await hub.close(); }
});

test('statusline posts a live reading and preflight accepts an account directory', async () => {
  const root = await temp(); const oldHome = process.env.HOME; process.env.HOME = root;
  const hub = await hubServer(); const env = await service(root, { config: { hub_url: hub.url } });
  try {
    await start(env);
    const payload = JSON.stringify({ model: { display_name: 'opus' }, rate_limits: { five_hour: { used_percentage: 42, resets_at: 2000000000 } } });
    const child = spawn(path.join(__dirname, '../statusline.sh'), ['claude', 'wc-t-lead'], { env: { ...process.env, WHEELCHAIR_STATE_DIR: env.state, WHEELCHAIR_SESSION_TOKEN: 'alpha' }, stdio: ['pipe', 'pipe', 'pipe'] });
    trackChild(child);
    let output = ''; child.stdout.on('data', chunk => { output += chunk; }); child.stdin.end(payload);
    assert.equal(await new Promise(resolve => child.on('close', resolve)), 0);
    assert.equal(output.trim(), 'opus · 5h 42%');
    const second = spawn(path.join(__dirname, '../statusline.sh'), ['claude', 'wc-t-lead'], { env: { ...process.env, WHEELCHAIR_STATE_DIR: env.state, WHEELCHAIR_SESSION_TOKEN: 'alpha' }, stdio: ['pipe', 'pipe', 'pipe'] });
    trackChild(second);
    second.stdin.end(payload);
    assert.equal(await new Promise(resolve => second.on('close', resolve)), 0);
    assert.equal(hub.calls.map(c => JSON.parse(c.body)).filter(e => e.type === 'usage').length, 1);
    assert.equal(hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'usage').reading.five_hour.used, 42);
    const dir = path.join(root, '.wheelchair/accounts/test'); await write(path.join(dir, 'auth.json'), '{}');
    const preflight = await api(env, 'POST', '/v1/preflight', { dir: '~/.wheelchair/accounts/test' }, hubHeader);
    assert.equal(preflight.status, 200); assert.deepEqual(preflight.body, { ok: true, status: 0, stdout: 'preflight: no OAuth tokens (API-key auth?); nothing to do\n', stderr: '' }); assert.ok((await fs.stat(path.join(dir, '.wheelchair-refresh.lock'))).isFile());
  } finally { await env.close(); await hub.close(); process.env.HOME = oldHome; }
});
test('preflight preserves its wire shape for success, refusal and spawn failure', async () => {
  const root = await temp(); const fake = await fakeBin(root, readyClaude);
  const secret = path.join(root, 'secret'); await write(secret, 'correct-secret\n');
  const script = `
    const { MachineService } = require('./machine/service.js');
    const { closeHttpServer } = require('./test-support/http-teardown.js');
    const connectors = require('./connectors');
    const adapter = connectors.machine('codex');
    const root = process.argv[1];
    const service = new MachineService({ stateDir: root + '/state', host: '127.0.0.1', port: 0, secretFile: root + '/secret', win: { procRoot: root, etcRoot: root, runRoot: root } });
    (async () => {
      await service.listen();
      const responses = [];
      for (const mode of ['success', 'refusal', 'spawn']) {
        adapter.preflightCommand = () => mode === 'spawn'
          ? { file: root + '/missing-preflight', args: [] }
          : { file: process.execPath, args: ['-e', mode === 'success' ? "process.stdout.write('passed')" : "process.stderr.write('refused'); process.exit(2)"] };
        const response = await fetch('http://127.0.0.1:' + service.server.address().port + '/v1/preflight', {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'correct-secret' }, body: JSON.stringify({ dir: '~/.wheelchair/accounts/test' })
        });
        responses.push({ status: response.status, body: await response.json() });
      }
      console.log('RESULT ' + JSON.stringify(responses));
      await closeHttpServer(service.server);
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `;
  const child = spawnSync(process.execPath, ['-e', script, root], { encoding: 'utf8', env: { ...process.env, HOME: root, PATH: `${fake.bin}:${process.env.PATH}`, FAKE_LOG: fake.log, FAKE_PANE: fake.pane }, timeout: 30000 });
  assert.equal(child.status, 0, child.stderr);
  const line = child.stdout.split('\n').find(value => value.startsWith('RESULT '));
  assert.ok(line, child.stdout);
  const [success, refusal, failure] = JSON.parse(line.slice(7));
  assert.deepEqual(success, { status: 200, body: { ok: true, status: 0, stdout: 'passed', stderr: '' } });
  assert.deepEqual(refusal, { status: 409, body: { ok: false, status: 2, stdout: '', stderr: 'refused' } });
  assert.equal(failure.status, 409);
  assert.deepEqual(failure.body, { ok: false, status: 127, stdout: '', stderr: `spawnSync ${root}/missing-preflight ENOENT` });
});
test('login sessions start, expose state, accept code and stay out of session recovery', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const env = await service(root); try {
    const started = await api(env, 'POST', '/v1/logins', { account: 'test', cli: 'claude', dir: '~/.wheelchair/accounts/test' }, hubHeader);
    assert.equal(started.status, 201); const cmd = await log(env); assert.doesNotMatch(cmd.split('\n').find(line => line.includes('new-session') && line.includes('wc-login-test')), / -c /); assert.match(cmd.split('\n').find(line => line.includes('new-session') && line.includes('wc-login-test')), /PATH=/); assert.match(cmd, /CLAUDE_CONFIG_DIR=/); assert.match(cmd, /auth.*login/); assert.doesNotMatch(cmd, /WHEELCHAIR_SESSION_TOKEN/);
    await write(env.fake.pane, 'starting'); assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'starting');
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude.txt'), 'utf8'));
    assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'waiting');
    assert.equal((await api(env, 'POST', '/v1/logins/test/code', { code: 'test-code' }, hubHeader)).status, 200);
    assert.match(await log(env), /test-code[\s\S]*paste-buffer -p -d -b \S+ -t =wc-login-test:[\s\S]*send-keys -t =wc-login-test: Enter/);
    await write(env.fake.pane, '__wc_login_exit 0'); assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'done');
    process.env.FAKE_CLAUDE_AUTH = '{"loggedIn":false}'; assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'failed'); delete process.env.FAKE_CLAUDE_AUTH;
    process.env.FAKE_SESSIONS = 'wc-login-test'; await env.instance.recoverFromTmux(); assert.equal(env.instance.sessions['wc-login-test'], undefined);
    assert.equal((await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body.some(s => s.name === 'wc-login-test'), false);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'test', cli: 'claude', dir: '~/bad/test' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'default-gpt', cli: 'codex', dir: null }, hubHeader)).status, 201);
    const codexCommand = (await log(env)).split('\n').find(line => line.includes('new-session') && line.includes('wc-login-default-gpt'));
    assert.doesNotMatch(codexCommand, / -c \/[^ ]/); assert.match(codexCommand, /codex.*login.*--device-auth/); assert.doesNotMatch(codexCommand, /WHEELCHAIR_SESSION_TOKEN/);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'other', cli: 'codex', dir: '~/.wheelchair/accounts/other' }, hubHeader)).status, 201);
    assert.match(await log(env), /CODEX_HOME=.*accounts\/other/);
  } finally { delete process.env.FAKE_SESSIONS; delete process.env.FAKE_CLAUDE_AUTH; if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; await env.close(); }
});
test('Claude login menu is answered once across repeated login state reads', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const env = await service(root); try {
    const started = await api(env, 'POST', '/v1/logins', { account: 'menu', cli: 'claude', dir: '~/.wheelchair/accounts/menu' }, hubHeader);
    assert.equal(started.status, 201);
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude-menu.txt'), 'utf8'));
    const first = await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader);
    assert.equal(first.body.state, 'starting');
    await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader);
    const commands = (await log(env)).split('\n').filter(line => line.includes('send-keys -t wc-login-menu Enter'));
    assert.equal(commands.length, 1);
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude.txt'), 'utf8'));
    assert.equal((await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader)).body.state, 'waiting');
  } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; await env.close(); }
});
test('default Claude start preserves complete command and settings', async () => {
  const root = await temp(), env = await service(root); try {
    const session = await start(env, { cli_session_id: 'fixed', role_prompt: 'role' });
    const settingsPath = path.join(env.state, 'settings', 'wc-t-lead.json');
    assert.equal(flagValue(session.command, '--append-system-prompt-file'), path.join(env.state, 'prompts', 'wc-t-lead.md'));
    assert.equal(await fs.readFile(flagValue(session.command, '--append-system-prompt-file'), 'utf8'), 'Role: lead\nrole');
    const hook = `'${path.resolve(__dirname, '../hook.sh')}' claude 'wc-t-lead'`;
    const entry = [{ hooks: [{ type: 'command', command: hook }] }];
    assert.deepEqual(JSON.parse(await fs.readFile(settingsPath, 'utf8')), { cleanupPeriodDays: 30, promptSuggestionEnabled: false, skipDangerousModePermissionPrompt: true, hooks: { Stop: entry, Notification: entry, StopFailure: entry, SubagentStart: entry, SubagentStop: entry, ...Object.fromEntries(['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].map(name => [name, [{ matcher: '*', hooks: [{ type: 'command', command: hook, async: true }] }]])) }, statusLine: { type: 'command', command: `'${path.resolve(__dirname, '../statusline.sh')}' claude 'wc-t-lead'` } });
    const sessionTmpDir = env.instance.tmpCleanup.sessionDir('wc-t-lead');
    const expected = ['env', `PATH=${process.env.PATH || ''}`, 'WHEELCHAIR_LANE=1', 'WHEELCHAIR_SESSION_TOKEN=alpha', `WHEELCHAIR_STATE_DIR=${env.state}`, `WHEELCHAIR_MACHINE_ORIGIN=http://127.0.0.1:${env.instance.config.port}`, `TMPDIR=${sessionTmpDir}`, `CLAUDE_CODE_TMPDIR=${path.join(sessionTmpDir, 'claude-tmp')}`, ...session.command].map(x => `'${x}'`).join(' ');
    assert.ok((await log(env)).includes(`tmux new-session -d -s wc-t-lead -x 200 -y 50 -c ${session.worktree} ${expected}`));
  } finally { await env.close(); }
});
test('Codex account turn ends read only new rollout lines and report limits', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const hub = await hubServer(), env = await service(root, { config: { hub_url: hub.url } });
  try {
    const session = await start(env, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } });
    const file = path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl');
    const line = (used, reached = null) => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: 2100000000 }, rate_limit_reached_type: reached } } }) + '\n';
    await write(file, line(20));
    const event = { type: 'turn-ended', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] };
    await env.instance.hook(session.name, event); await env.instance.hook(session.name, event);
    await fs.appendFile(file, line(100, 'primary')); await env.instance.hook(session.name, event);
    const events = hub.calls.map(c => JSON.parse(c.body));
    const ends = events.filter(e => e.type === 'turn-ended');
    assert.equal(events.filter(e => e.type === 'usage').length, 0); assert.equal(ends.length, 3);
    assert.equal(ends[0].reading.account, 'acct'); assert.equal(ends[0].reading.five_hour.used, 20); assert.equal(ends[2].reading.limited_until, new Date(2100000000 * 1000).toISOString());
  } finally { await env.close(); await hub.close(); if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
});

test('spooled Codex turn end carries its limit reading on drain', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const first = await service(root); await start(first, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } }); await first.close();
  try {
    const state = path.join(root, 'state');
    const configured = JSON.parse(await fs.readFile(path.join(state, 'machine.json'), 'utf8'));
    await write(path.join(state, 'machine.json'), JSON.stringify({ ...configured, host: '127.0.0.1', port: 1 }));
    await write(path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl'), JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: 100, window_minutes: 300, resets_at: 2100000000 }, rate_limit_reached_type: 'primary' } } }) + '\n');
    const hook = path.join(process.cwd(), 'machine', 'hook.sh');
    const result = spawnSync(hook, ['codex', 'wc-t-lead', JSON.stringify({ type: 'agent-turn-complete', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] })], { encoding: 'utf8', env: { ...process.env, WHEELCHAIR_STATE_DIR: state, WHEELCHAIR_SESSION_TOKEN: 'alpha' } });
    assert.equal(result.status, 0);
    const hub = await hubServer(), env = await service(root, { config: { hub_url: hub.url } });
    try {
      await env.instance.drainSpool('events');
      const events = hub.calls.map(c => JSON.parse(c.body));
      const ends = events.filter(e => e.type === 'turn-ended');
      assert.equal(ends.length, 1); assert.equal(ends[0].reading.limited_until, new Date(2100000000 * 1000).toISOString());
      assert.equal(events.filter(e => e.type === 'usage').length, 0);
    } finally { await env.close(); await hub.close(); }
  } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
});

for (const source of ['raw spool', 'live hook']) {
  test(`Codex ${source} retries the same prepared reading`, async () => {
    const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
    const hub = await hubServer(), env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
    try {
      const session = await start(env, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } });
      const rollout = path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl');
      const line = (used, reset) => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: reset }, rate_limit_reached_type: 'primary' } } }) + '\n';
      await write(rollout, line(100, 2100000000));
      const event = { type: 'turn-ended', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] };
      // The outage is for Stop delivery. Initial readiness now drains after
      // POST /sessions returns, so establish its delivery before the outage.
      assert.ok(await waitFor(() => hub.calls.some(call => call.status === 200
        && call.path.endsWith('/events') && JSON.parse(call.body).type === 'ready')));
      hub.setStatus(503);
      const dir = path.join(env.state, 'spool', 'events');
      if (source === 'raw spool') {
        await write(path.join(dir, '000000000000001-12345678-1234-1234-1234-123456789abc.json'), JSON.stringify({ ...event, session: session.name }) + '\n');
        await env.instance.drainSpool('events');
      } else {
        await env.instance.hook(session.name, event);
      }
      const files = await fs.readdir(dir); assert.equal(files.length, 1);
      const stored = JSON.parse(await fs.readFile(path.join(dir, files[0]), 'utf8'));
      assert.equal(stored.prepared, true);
      assert.equal(stored.reading.limited_until, new Date(2100000000 * 1000).toISOString());
      await fs.appendFile(rollout, line(100, 2200000000));
      hub.setStatus(200); await env.instance.drainSpool('events');
      const ends = hub.calls.filter(c => c.path.endsWith('/events')).map(c => JSON.parse(c.body)).filter(e => e.type === 'turn-ended');
      assert.equal(ends.length, 2); assert.deepEqual(ends[0], ends[1]);
      assert.equal(ends[1].reading.limited_until, new Date(2100000000 * 1000).toISOString());
      assert.equal(Object.hasOwn(ends[0], 'prepared'), false);
      assert.deepEqual(await fs.readdir(dir), []);
    } finally { await env.close(); await hub.close(); if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
  });
}
test('/v1/projects lists git folders, expands ~, and checks paths', async () => {
  const root = await temp(); const env = await service(root); const home = path.join(root, 'home'); const code = path.join(home, 'code');
  try {
    await fs.mkdir(path.join(code, 'alpha', '.git'), { recursive: true });
    await write(path.join(code, 'filegit', '.git'), 'gitdir: x\n');
    await fs.mkdir(path.join(code, 'plain'), { recursive: true });
    await fs.mkdir(path.join(code, '.hidden', '.git'), { recursive: true });
    await fs.mkdir(path.join(code, 'bad name', '.git'), { recursive: true });
    await fs.mkdir(path.join(code, 'a..b', '.git'), { recursive: true });
    await write(path.join(code, 'afile'), 'x');
    await fs.mkdir(path.join(root, 'elsewhere', '.git'), { recursive: true });
    await fs.symlink(path.join(root, 'elsewhere'), path.join(code, 'linked'));
    await withEnv({ HOME: home }, async () => {
      const get = query => api(env, 'GET', `/v1/projects?${query}`, undefined, hubHeader);
      const listed = await get(`folder=${encodeURIComponent('~/code')}`);
      assert.equal(listed.status, 200);
      assert.deepEqual(listed.body, { found: ['alpha', 'filegit'].map(name => ({ name, path: path.join(code, name) })) });
      assert.deepEqual((await get('folder=~')).body.found.map(p => p.name), ['alpha', 'filegit']);
      assert.deepEqual((await get(`folder=${encodeURIComponent(path.join(code, 'nope'))}`)).body, { found: [], folder_error: 'does not exist' });
      assert.deepEqual((await get(`folder=${encodeURIComponent(path.join(code, 'afile'))}`)).body, { found: [], folder_error: 'is not a directory' });
      assert.equal((await get('folder=relative/dir')).status, 400);
      assert.equal((await get('folder=~root')).status, 400);
      assert.equal((await get('')).status, 400);
      assert.equal((await api(env, 'GET', '/v1/projects?folder=~', undefined, {})).status, 401);
      const check = async value => (await get(`check=${encodeURIComponent(value)}`)).body.checked;
      assert.deepEqual(await check('~/code/alpha'), { path: path.join(code, 'alpha'), ok: true });
      assert.deepEqual(await check('~/code/alpha/'), { path: path.join(code, 'alpha'), ok: true });
      assert.deepEqual(await check(path.join(code, 'filegit')), { path: path.join(code, 'filegit'), ok: true });
      assert.deepEqual(await check(`${path.join(code, 'filegit')}///`), { path: path.join(code, 'filegit'), ok: true });
      assert.equal((await check(path.join(code, 'plain'))).reason, 'is not a git repository');
      assert.equal((await check(path.join(code, 'nope'))).reason, 'does not exist');
      assert.equal((await check(path.join(code, 'afile'))).reason, 'is not a directory');
      assert.equal((await check('rel/path')).reason, 'must be an absolute path');
      assert.deepEqual(await check('~root/x'), { path: '~root/x', ok: false, reason: 'must be an absolute path' });
      assert.equal((await check(path.join(code, 'bad name'))).reason, "has characters a thread can't use in its name");
      const both = (await get(`folder=${encodeURIComponent(code)}&check=~/code/alpha`)).body;
      assert.ok(both.found && both.checked.ok);
      assert.equal('checked' in listed.body, false);
    });
  } finally { await env.close(); }
});

test('a vouched upload is admitted without a lead session, but not for a closing or archived thread', async () => {
  const env = await service(await temp());
  const upload = (id, pending) => fetch(`${env.base}/v1/uploads?thread_id=${id}&name=x${pending ? '&vouched=1' : ''}`, { method: 'POST', headers: hubHeader, body: 'hi' });
  try {
    assert.equal((await upload('w', false)).status, 409);
    assert.equal((await upload('w', true)).status, 201);
    await start(env);
    env.instance.sessions['wc-t-lead'].status = 'stopped';
    assert.equal((await upload('t', false)).status, 409);
    assert.equal((await upload('t', true)).status, 201);
    env.instance.closingThreads.set('w', 1);
    assert.equal((await upload('w', true)).status, 409);
    env.instance.closingThreads.delete('w');
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 'w' }, hubHeader)).body.uploads_removed, true);
    assert.equal((await upload('w', true)).status, 409);
    await assert.rejects(fs.stat(path.join(env.state, 'uploads', 'w')), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('uploads sanitize, stream, serve, and enforce admission and size', async () => {
  const env = await service(await temp());
  const upload = async (name, body = 'hello') => fetch(`${env.base}/v1/uploads?thread_id=t&name=${encodeURIComponent(name)}`, { method: 'POST', headers: hubHeader, body });
  try {
    assert.equal((await upload('x')).status, 409);
    await start(env);
    for (const [name, expected] of [['name', '1-name'], ['name', '2-name'], ['...é x.txt', '3---x.txt'], ['...', '4-file'], ['a'.repeat(116) + '.png', `5-${'a'.repeat(96)}.png`]]) {
      const r = await upload(name); assert.equal(r.status, 201); assert.equal(path.basename((await r.json()).path), expected);
    }
    const dir = path.join(env.state, 'uploads', 't');
    const over = await upload('huge', Buffer.alloc(25 * 1024 * 1024 + 1)); assert.equal(over.status, 413);
    assert.equal((await fs.readdir(dir)).length, 5);
    await write(path.join(dir, '6-image.png'), 'png');
    let r = await fetch(`${env.base}/v1/uploads/t/6-image.png`, { headers: hubHeader });
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('content-disposition'), null); assert.equal(await r.text(), 'png');
    await write(path.join(dir, '3-report.pdf'), 'pdf');
    r = await fetch(`${env.base}/v1/uploads/t/3-report.pdf`, { headers: hubHeader }); assert.equal(r.headers.get('content-type'), 'application/octet-stream'); assert.equal(r.headers.get('content-disposition'), 'attachment; filename="report.pdf"'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); await r.text();
    assert.equal((await fetch(`${env.base}/v1/uploads/t/1-missing`, { headers: hubHeader })).status, 404);
    assert.equal((await fetch(`${env.base}/v1/uploads/t/bad`, { headers: hubHeader })).status, 400);
    env.instance.sessions['wc-t-lead'].archived_pending = true; assert.equal((await upload('x')).status, 409);
    env.instance.sessions['wc-t-lead'].archived_pending = false; env.instance.sessions['wc-t-lead'].status = 'stopped'; assert.equal((await upload('x')).status, 409);
    const archived = await api(env, 'POST', '/v1/archive', { thread_id: 't' }, hubHeader); assert.equal(archived.body.uploads_removed, true); await assert.rejects(fs.stat(dir), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('image cards are validated and copied before spooling, including archive ordering', async () => {
  const root = await temp(); const env = await service(root); const headers = { 'x-wheelchair-session-token': 'alpha' };
  try {
    await start(env); const png = path.join(root, 'picture.PNG'); await write(png, 'image'); const txt = path.join(root, 'picture.txt'); await write(txt, 'text');
    const relative = await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: 'shot.png', title: 'x' }, headers);
    assert.equal(relative.status, 422); assert.match(JSON.stringify(relative.body), /image path must be absolute/);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    await assert.rejects(fs.stat(path.join(env.state, 'uploads', 't')), { code: 'ENOENT' });
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: txt, title: 'x' }, headers)).status, 422);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: png, title: 'x' }, headers)).status, 202);
    const spool = await fs.readdir(path.join(env.state, 'spool', 'cards')); const card = JSON.parse(await fs.readFile(path.join(env.state, 'spool', 'cards', spool[0]), 'utf8'));
    assert.equal(await fs.readFile(card.path, 'utf8'), 'image'); assert.notEqual(card.path, png);
    let release, entered; const gate = new Promise(r => { release = r; }); const started = new Promise(r => { entered = r; });
    env.instance.options.beforeImageLock = async () => { entered(); await gate; };
    const late = api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: png, title: 'late' }, headers); await started;
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 't' }, hubHeader)).body.uploads_removed, true); release(); assert.equal((await late).status, 409);
    await assert.rejects(fs.stat(path.join(env.state, 'uploads', 't')), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('file cards validate before copying and forward sanitized names and sizes', async () => {
  const root = await temp(); const env = await service(root);
  try {
    await start(env); await start(env, { role: 'worker', thread_id: 't', token: 'worker-token' });
    const txt = path.join(root, 'hello world.txt'); const pdf = path.join(root, 'report.pdf');
    const secret = path.join(env.state, 'secret-file'); const worktreeFile = path.join(env.state, 'worktrees', 'checkout', 'work.txt');
    const link = path.join(root, 'link'); const big = path.join(root, 'big');
    await write(txt, 'hello'); await write(pdf, '%PDF'); await write(secret, 'secret'); await write(worktreeFile, 'work');
    await fs.symlink(txt, link); await write(big, ''); await fs.truncate(big, 25 * 1024 * 1024 + 1);
    const base = { kind: 'file', path: txt, title: 'Document' };
    const cases = [
      [{ ...base, path: 'relative' }, 'alpha', 422, 'file path must be absolute'],
      [{ ...base, path: path.join(root, 'missing') }, 'alpha', 422, 'file does not exist'],
      [{ ...base, path: root }, 'alpha', 422, 'file is not a regular file'],
      [{ ...base, path: link }, 'alpha', 422, 'file is not a regular file'],
      [{ ...base, path: big }, 'alpha', 422, 'file exceeds 25 MB'],
      [{ ...base, path: secret }, 'alpha', 422, 'file is inside the wheelchair state folder'],
      [base, 'worker-token', 403, 'only a lead may post a file card'],
      [{ ...base, extra: true }, 'alpha', 422, 'field extra is not allowed'],
      [{ ...base, warnings: [] }, 'alpha', 422, 'field warnings is not allowed'],
      [{ ...base, title: '  \t ' }, 'alpha', 422, 'title is required'],
      [{ kind: 'file', path: txt }, 'alpha', 422, 'title is required'],
    ];
    for (const [input, token, status, message] of cases) {
      const response = await api(env, 'POST', '/v1/agent/cards', input, agentHeader(token));
      assert.equal(response.status, status); assert.equal(response.body.error, message);
      await assert.rejects(fs.stat(path.join(env.state, 'uploads', 't')), { code: 'ENOENT' });
    }
    for (const [source, name, contents] of [[txt, 'hello-world.txt', 'hello'], [pdf, 'report.pdf', '%PDF'], [worktreeFile, 'work.txt', 'work']]) {
      const response = await api(env, 'POST', '/v1/agent/cards', { ...base, path: source }, agentHeader('alpha'));
      assert.equal(response.status, 202);
      const spool = await fs.readdir(path.join(env.state, 'spool', 'cards'));
      const cards = await Promise.all(spool.map(file => fs.readFile(path.join(env.state, 'spool', 'cards', file), 'utf8').then(JSON.parse)));
      const card = cards.find(item => item.name === name);
      assert.equal(card.title, 'Document'); assert.equal(card.size, Buffer.byteLength(contents)); assert.equal(path.basename(card.path).replace(/^\d+-/, ''), name); assert.equal(await fs.readFile(card.path, 'utf8'), contents);
    }
  } finally { await env.close(); }
});

test('archive cancels a paused upload before acquiring the lock', async () => {
  const env = await service(await temp()); try {
    await start(env); let began; const started = new Promise(r => { began = r; });
    const upload = new Promise(resolve => {
      const req = http.request(`${env.base}/v1/uploads?thread_id=t&name=slow`, { method: 'POST', headers: hubHeader }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', () => resolve('dropped')); req.write('partial');
      const poll = setInterval(() => { if (env.instance.uploadRequests.get('t')?.size) { clearInterval(poll); began(); } }, 5);
    });
    await started; const at = Date.now(); const result = await api(env, 'POST', '/v1/archive', { thread_id: 't' }, hubHeader);
    assert.ok(Date.now() - at < 5000); assert.equal(result.body.uploads_removed, true); assert.ok([409, 'dropped'].includes(await upload));
    await assert.rejects(fs.stat(path.join(env.state, 'uploads', 't')), { code: 'ENOENT' });
  } finally { await env.close(); }
});


test('a retained non-rebase session cannot post an image after archive', async () => {
  const root = await temp(); const env = await service(root); try {
    const session = await start(env); const record = env.instance.sessions[session.name];
    record.created_worktree = true; env.instance.mergeInProgress = () => false; env.instance.rebaseInProgress = () => false;
    // Force a non-rebase retention without relying on a real checkout.
    env.instance.archiveCommit = () => ({ ok: false, reason: 'cannot commit' });
    env.instance.mergeInProgress = () => true;
    const image = path.join(root, 'image.png'); await write(image, 'image');
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 't' }, hubHeader);
    assert.equal(result.body.kept[0].reason, 'cannot commit'); assert.equal(result.body.uploads_removed, true);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: image, title: 'x' }, { 'x-wheelchair-session-token': 'alpha' })).status, 409);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
  } finally { await env.close(); }
});


test('Antigravity start, prompt polling, status and login completion', async () => {
  const root = await temp();
  await withEnv({ HOME: root }, async () => {
    const hub = await hubServer(); const env = await service(root, { pane: await fs.readFile(path.join(__dirname, 'fixtures/agy/idle.txt'), 'utf8'), config: { hub_url: hub.url } });
    try {
      const tmux = env.instance.tmux.bind(env.instance);
      env.instance.tmux = (args, options) => { const result = tmux(args, options); if (args[0] === 'send-keys' && args.at(-1) === 'Enter' && ['wc-t-lead', '=wc-t-lead:@1.%2'].includes(args[2])) require('node:fs').writeFileSync(env.fake.pane, require('node:fs').readFileSync(path.join(__dirname, 'fixtures/agy/working.txt'))); return result; };
      const session = await start(env, { cli: 'agy', model: 'gemini-3-pro' });
      assert.deepEqual(JSON.parse(await fs.readFile(path.join(env.state, 'settings', `${session.name}.json`))), { trustedWorkspaces: [session.worktree], queuedMessages: 'send-immediately' });
      assert.match(await log(env), /WHEELCHAIR_SESSION_NAME=wc-t-lead/);
      assert.ok(JSON.parse(await fs.readFile(path.join(root, '.gemini/config/hooks.json'))).wheelchair);
      await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/agy/permission-prompt.txt')));
      await env.instance.pollReadiness(); assert.equal(env.instance.sessions[session.name].prompt_open, true);
      assert.ok(env.instance.status().agy);
      await env.instance.startLogin({ account: 'default-gemini', cli: 'agy' });
      const launch = (await log(env)).split('\n').find(line => line.includes('new-session') && line.includes('wc-login-default-gemini'));
      assert.ok(launch.includes(` -c ${path.join(env.state, 'agy-login')} `));
      assert.equal((await fs.stat(path.join(env.state, 'agy-login'))).mode & 0o777, 0o700);
      const before = (await log(env)).split('\n').filter(line => line.includes('kill-session -t wc-login-default-gemini')).length;
      for (const name of ['login-menu.txt', 'login-link-joined.txt', 'login-success.txt', 'onboard-1-theme.txt', 'onboard-2-data.txt', 'onboard-3-trust.txt']) {
        await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/agy', name)));
        assert.notEqual(env.instance.loginState('default-gemini').state, 'done');
        assert.notEqual(env.instance.loginState('default-gemini').state, 'done');
        assert.equal((await log(env)).split('\n').filter(line => line.includes('kill-session -t wc-login-default-gemini')).length, before);
      }
      const sends = (await log(env)).split('\n').filter(line => line.includes('send-keys -t wc-login-default-gemini ')).map(line => line.split(' ').at(-1));
      assert.deepEqual(sends, ['Enter', 'Enter', 'Enter', 'Down', 'Right', 'Enter', 'Enter']);
      await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/agy/idle.txt')));
      assert.equal(env.instance.loginState('default-gemini').state, 'done');
      assert.equal((await log(env)).split('\n').filter(line => line.includes('kill-session -t wc-login-default-gemini')).length, before + 1);
    } finally { await env.close(); await hub.close(); }
  });
});

test('idle usage probes isolate Claude and send only Codex rate-limit RPCs', async () => {
  const root = await temp(), env = await service(root);
  try {
    const record = path.join(root, 'probe.json');
    await write(path.join(env.fake.bin, 'claude'), `#!/usr/bin/env node\nconst fs = require('fs'); fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({ args: process.argv.slice(2), env: process.env.ANTHROPIC_BASE_URL })); console.log(JSON.stringify({ num_turns: 0, result: 'Current session: 100% used' }));\n`, 0o755);
    const request = { account: 'default-claude', cli: 'claude', dir: null };
    assert.equal((await api(env, 'POST', '/v1/usage', request)).status, 401);
    assert.equal((await api(env, 'POST', '/v1/usage', { ...request, cli: 'agy' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/usage', { ...request, account: 'other' }, hubHeader)).status, 400);
    const result = await api(env, 'POST', '/v1/usage', request, hubHeader);
    assert.equal(result.status, 200); assert.equal(result.body.reading.five_hour.used, 100); assert.ok(result.body.reading.limited_until);
    const capture = JSON.parse(await fs.readFile(record)); const args = capture.args;
    assert.equal(capture.env, 'http://127.0.0.1:9'); assert.equal(args[args.indexOf('--setting-sources') + 1], '');
    assert.equal(JSON.parse(args[args.indexOf('--settings') + 1]).env.ANTHROPIC_BASE_URL, capture.env);
    await write(path.join(env.fake.bin, 'codex'), `#!/usr/bin/env node\nconst fs = require('fs'); let data = ''; process.stdin.on('data', c => { data += c; if (data.trim().split('\\n').length >= 3) { fs.writeFileSync(${JSON.stringify(record)}, data); console.log(JSON.stringify({method:'notice'})); console.log(JSON.stringify({id:2,result:{rateLimits:{primary:{windowDurationMins:10080,usedPercent:42,resetsAt:1800000000}}}})); } });\n`, 0o755);
    const codex = await api(env, 'POST', '/v1/usage', { account: 'default-gpt', cli: 'codex', dir: null }, hubHeader);
    assert.equal(codex.status, 200); assert.equal(codex.body.reading.week.used, 42);
    assert.deepEqual((await fs.readFile(record, 'utf8')).trim().split('\n').map(line => JSON.parse(line).method), ['initialize', 'initialized', 'account/rateLimits/read']);
    await write(path.join(env.fake.bin, 'agy'), `#!/usr/bin/env node\nconst fs = require('fs'); fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2))); console.log(JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.7, reset_time: '2026-12-05T01:52:30Z' }, { id: 'gemini-5h', window: '5h', remaining_fraction: 0.8, reset_time: '2026-11-28T06:52:30Z' }] }] } } }));\n`, 0o755);
    const agy = await api(env, 'POST', '/v1/usage', { account: 'default-gemini', cli: 'agy', dir: null }, hubHeader);
    assert.equal(agy.status, 200); assert.equal(Math.round(agy.body.reading.week.used), 30); assert.equal(Math.round(agy.body.reading.five_hour.used), 20);
    assert.deepEqual(JSON.parse(await fs.readFile(record, 'utf8')), ['-p', '/usage', '--output-format', 'json']);
  } finally { await env.close(); }
});
test('idle usage timeout kills the child without blocking status', async () => {
  const root = await temp(), env = await service(root);
  let identity = null;
  try {
    env.instance.options.usageProbeTimeout = 1500;
    const pidfile = path.join(root, 'pid');
    await write(path.join(env.fake.bin, 'claude'), `#!/usr/bin/env node\nif (process.argv[2] !== '-p') process.exit(0); const fs = require('fs'); fs.writeFileSync(${JSON.stringify(pidfile + '.tmp')}, String(process.pid)); fs.renameSync(${JSON.stringify(pidfile + '.tmp')}, ${JSON.stringify(pidfile)}); setInterval(() => {}, 1000);\n`, 0o755);
    let pendingSettled = false;
    const pending = api(env, 'POST', '/v1/usage', { account: 'default-claude', cli: 'claude', dir: null }, hubHeader)
      .then(res => { pendingSettled = true; return res; }, err => { pendingSettled = true; throw err; });
    let pid = 0;
    const readyDeadline = Date.now() + 1400;
    while (Date.now() < readyDeadline && !pendingSettled) {
      try {
        const raw = await fs.readFile(pidfile, 'utf8');
        const parsed = Number(raw.trim());
        if (Number.isInteger(parsed) && parsed > 0) { pid = parsed; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.ok(pid > 0, 'idle usage child did not write pidfile before timeout');
    identity = ownership.captureIdentity(pid);
    assert.ok(identity && ownership.verifyIdentity(identity), 'idle usage child identity must be live before timeout');
    const statusRes = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.equal(statusRes.status, 200);
    assert.equal(pendingSettled, false, 'GET /v1/status must return before usage probe times out');
    assert.equal((await pending).status, 502);
    const stopped = await ownership.waitStoppedAsync([identity], 1500);
    assert.ok(stopped && !ownership.verifyIdentity(identity), 'idle usage child must be stopped after timeout');
  } finally {
    if (identity) { try { ownership.signalVerified(identity, 'SIGKILL'); } catch {} }
    await env.close();
  }
});
test('step hooks reach the hub with session and thread unchanged', async () => {
  const hub = await hubServer(); const env = await service(await temp(), { config: { hub_url: hub.url } });
  try {
    await start(env);
    const step = { id: 'call', kind: 'files', label: 'Read a', key: 'files:Read .', started_at: '2026-01-01T00:00:00.000Z' };
    await api(env, 'POST', '/v1/agent/hooks', { type: 'step', phase: 'start', step }, agentHeader('alpha'));
    await env.instance.drainSpool('events');
    const event = hub.calls.map(c => JSON.parse(c.body)).find(c => c.type === 'step');
    assert.deepEqual(event.step, step); assert.equal(event.phase, 'start'); assert.equal(event.session, 'wc-t-lead'); assert.equal(event.thread_id, 't'); assert.ok(event.delivery_id);
  } finally { await env.close(); await hub.close(); }
});
test('hook-post sends both status events individually to the service', async () => {
  const env = await service(await temp());
  try {
    await start(env);
    const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), env.state, 'alpha', 'claude', 'wc-t-lead'], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.stdin.end(JSON.stringify({ rate_limits: { five_hour: { used_percentage: 12 } }, context_window: { used_percentage: 34 } }));
    assert.equal(await new Promise(resolve => child.on('exit', resolve)), 0);
    const files = await fs.readdir(path.join(env.state, 'spool/events'));
    const events = await Promise.all(files.map(async f => JSON.parse(await fs.readFile(path.join(env.state, 'spool/events', f), 'utf8'))));
    assert.ok(events.some(e => e.type === 'usage')); assert.ok(events.some(e => e.type === 'context' && e.context.percent === 34));
  } finally { await env.close(); }
});

test('Codex rollout reads persist complete lines, serialize reads, and flush before turn end', async () => {
  const root = await temp(), file = path.join(root,'rollout.jsonl');
  const svc = new MachineService({ win: noWsl, stateDir:root});
  const session = {name:'wc-test',cli:'codex',thread_id:'thread',codex_thread_id:'codex-id',source_transcript:file};
  svc.sessions[session.name] = session;
  const seen = []; let active=0, peak=0;
  svc.spool = async (kind, event) => { active++; peak=Math.max(peak,active); await new Promise(resolve=>setTimeout(resolve,5)); seen.push(event); active--; };
  svc.emitEvent = async event => { seen.push(event); };
  svc.liveTmux = () => new Set(['wc-test','wc-unbound']);
  svc.sessions['wc-unbound'] = {name:'wc-unbound',cli:'codex',thread_id:'thread',source_transcript:file};
  const row = (id,type,extra={}) => JSON.stringify({timestamp:'2026-01-01T00:00:00Z',type:'response_item',payload:{type,call_id:id,...extra}});
  const start = row('a','custom_tool_call',{name:'exec',input:'tools.exec_command({cmd:"npm test"})'});
  const end = row('a','custom_tool_call_output',{output:'Script running with cell ID 1'});
  await write(file,start+'\n'+end);
  await Promise.all([svc.pollSteps(),svc.readSteps(session)]);
  assert.equal(peak,1); assert.deepEqual(seen.map(e=>e.phase),['start']); assert.equal(session.steps_offset,Buffer.byteLength(start+'\n'));
  assert.equal(svc.sessions['wc-unbound'].steps_offset,undefined);
  await fs.appendFile(file,'\n'); await svc.readSteps(session);
  const saved=JSON.parse(await fs.readFile(svc.sessionsPath,'utf8')); assert.equal(saved['wc-test'].steps_state.yielded,'a');
  const restarted=new MachineService({ win: noWsl, stateDir:root}); restarted.sessions=saved; restarted.emitEvent=svc.emitEvent; restarted.spool=svc.spool;
  const poll=row('p','function_call',{name:'wait',arguments:'{}'}), finish=row('p','function_call_output',{output:'Script completed'});
  await fs.appendFile(file,poll+'\n'+finish+'\n');
  await restarted.hook('wc-test',{type:'turn-ended',thread_id:'codex-id'});
  assert.deepEqual(seen.map(e=>e.type+':'+(e.phase||'')),['step:start','step:end','turn-ended:']);
  assert.equal(seen[1].step.clean,true); assert.equal(restarted.sessions['wc-test'].steps_offset,(await fs.stat(file)).size);
});

test('Codex rollout reader tails bounded chunks, reads appends once, and resets after truncation', async () => {
  const root = await temp(), file = path.join(root,'rollout.jsonl');
  const svc = new MachineService({ win: noWsl, stateDir:root});
  const session = {name:'wc-tail',cli:'codex',thread_id:'thread',codex_thread_id:'codex-id',source_transcript:file};
  svc.sessions[session.name] = session; svc.emitEvent = async () => {};
  const row = (id,type,extra={}) => JSON.stringify({timestamp:'2026-01-01T00:00:00Z',type:'response_item',payload:{type,call_id:id,...extra}});
  const pair = id => row(id,'custom_tool_call',{name:'exec_command',input:{cmd:'true'}})+'\n'+row(id,'custom_tool_call_output',{output:'Script completed'})+'\n';
  await write(file,pair('one'));
  await svc.readSteps(session); const firstOffset = session.steps_offset;
  await fs.appendFile(file,pair('two'));
  await svc.readSteps(session); assert.equal(session.steps_offset, (await fs.stat(file)).size);
  assert.equal(session.steps_state.open.two, undefined);
  await svc.readSteps(session); assert.equal(session.steps_offset, (await fs.stat(file)).size);
  // A full chunk without a newline is skipped, so one pathological line cannot stall the tail.
  await write(file,'x'.repeat(8 * 1024 * 1024));
  session.steps_offset = 0;
  await svc.readSteps(session); assert.equal(session.steps_offset, 8 * 1024 * 1024);
  // Replacing the file with a shorter rollout resets the offset and parser state.
  session.steps_state = {open:{stale:{poll:false}},yielded:'stale'};
  await write(file,pair('replacement'));
  await svc.readSteps(session);
  assert.equal(session.steps_offset, (await fs.stat(file)).size);
  assert.deepEqual(session.steps_state, {open:{},yielded:null});
  assert.ok(firstOffset > 0);
});


test('spooled Codex turn end drains without blocking later Claude events', async () => {
  const root = await temp(), file = path.join(root, 'rollout.jsonl'), hub = await hubServer();
  const svc = new MachineService({ win: noWsl, stateDir: root}); svc.config.hub_url = hub.url; svc.secret = async () => 'secret';
  const session = {name:'wc-x-worker',cli:'codex',thread_id:'t',codex_thread_id:'cid',source_transcript:file};
  svc.sessions[session.name] = session;
  svc.sessions['wc-x-lead'] = {name:'wc-x-lead',cli:'claude',thread_id:'t'};
  const row = JSON.stringify({timestamp:'2026-01-01T00:00:00Z',type:'response_item',payload:{type:'function_call',call_id:'a',name:'exec_command',arguments:'{"cmd":"npm test"}'}}) + '\n';
  try {
    await write(file, row);
    await svc.spool('events', {type:'turn-ended','thread-id':'cid',session:session.name});
    await svc.spool('events', {type:'prompt',notification_type:'permission_prompt',session:'wc-x-lead'});
    let timer;
    try {
      await Promise.race([svc.drainSpool('events'), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('drain timed out')), 3000); })]);
    } finally { clearTimeout(timer); }
    await svc.drainSpool('events');
    const events = hub.calls.map(c => JSON.parse(c.body));
    assert.ok(events.some(e => e.type === 'turn-ended' && e.session === session.name));
    assert.ok(events.some(e => e.type === 'step' && e.session === session.name));
    assert.ok(events.some(e => e.type === 'prompt' && e.session === 'wc-x-lead'));
    assert.deepEqual(await fs.readdir(path.join(root, 'spool/events')), []);
    assert.equal(JSON.parse(await fs.readFile(svc.sessionsPath, 'utf8'))[session.name].steps_offset, Buffer.byteLength(row));
  } finally { await hub.close(); }
});

test('an event timeout holds its own thread while another lead becomes ready', async () => {
  const root = await temp();
  const service = new MachineService({ win: noWsl, stateDir: root });
  const lead = { name: 'wc-other-lead', cli: 'claude', thread_id: 'other' };
  service.sessions[lead.name] = lead;
  const received = [];
  let stall = true;
  const hub = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const event = JSON.parse(body);
    received.push(event.delivery_id);
    if (stall && event.thread_id === 'slow') return;
    response.writeHead(202);
    response.end('{}');
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  service.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
  service.secret = async () => 'test-secret';
  try {
    const step = await service.spool('events', { type: 'step', session: 'wc-slow-worker', thread_id: 'slow', prepared: true });
    const turnEnd = await service.spool('events', { type: 'turn-ended', session: 'wc-slow-lead', thread_id: 'slow', prepared: true });
    const ready = await service.spool('events', { type: 'ready', session: lead.name, thread_id: lead.thread_id });
    await service.drainSpool('events');
    assert.deepEqual(received, [step.payload.delivery_id, ready.payload.delivery_id]);
    assert.deepEqual((await fs.readdir(path.dirname(step.file))).sort(), [path.basename(step.file), path.basename(turnEnd.file)]);

    stall = false;
    await service.drainSpool('events');
    assert.deepEqual(received, [step.payload.delivery_id, ready.payload.delivery_id, step.payload.delivery_id, turnEnd.payload.delivery_id]);
    assert.deepEqual(await fs.readdir(path.dirname(step.file)), []);
  } finally { await closeHttpServer(hub); }
});

test('live Codex turn end flushes every bounded chunk before the turn event', async (t) => {
  const root = await temp(), file = path.join(root, 'rollout.jsonl'), hub = await hubServer();
  const svc = new MachineService({ win: noWsl, stateDir:root, codexStepChunkSize:256}); svc.config.hub_url = hub.url; svc.secret = async () => 'secret';
  const session = {name:'wc-x-worker',cli:'codex',thread_id:'t',codex_thread_id:'cid',source_transcript:file}; svc.sessions[session.name] = session;
  const row = id => JSON.stringify({timestamp:'2026-01-01T00:00:00Z',type:'response_item',payload:{type:'function_call',call_id:id,name:'exec_command',arguments:'{"cmd":"npm test"}'}}) + '\n';
  const data = row('one') + row('two') + row('three');
  try {
    await write(file, data); assert.ok(Buffer.byteLength(data) > svc.codexStepChunkSize);
    const timestamp = Date.now();
    t.mock.method(Date, 'now', () => timestamp);
    const ids = [4, 3, 2, 1].map(n => `00000000-0000-4000-8000-00000000000${n}`);
    const spool = svc.spool.bind(svc);
    let index = 0;
    svc.spool = (kind, payload) => spool(kind, { ...payload, delivery_id: ids[index++] });
    await svc.hook(session.name, {type:'turn-ended','thread-id':'cid'});
    const events = hub.calls.map(c => JSON.parse(c.body));
    assert.deepEqual(events.map(e => e.delivery_id), ids);
    assert.deepEqual(events.map(e => e.type), ['step','step','step','turn-ended']);
    assert.equal(session.steps_offset, Buffer.byteLength(data));
  } finally { await hub.close(); }
});

test('handoff normalizes GitHub origins', () => {
  const { normalizeGithubOrigin } = require('../service');
  for (const [origin, expected] of [
    ['git@github.com:Owner/Repo.git', 'github.com/owner/repo'],
    ['https://github.com/Owner/Repo', 'github.com/owner/repo'],
    ['https://github.com/Owner/Repo.git', 'github.com/owner/repo'],
    ['ssh://git@github.com/Owner/Repo.git', 'github.com/owner/repo'],
    ['ssh://git@github.com/Owner/Repo', 'github.com/owner/repo'],
    ['https://example.com/Owner/Repo', null], ['', null], [null, null],
  ]) assert.equal(normalizeGithubOrigin(origin), expected, String(origin));
});

test('handoff validates input, authorization, and waits for the archive lock', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root); const id = '012345abcdef';
    const call = body => api(env, 'POST', '/v1/handoff', body, hubHeader);
    assert.equal((await api(env, 'POST', '/v1/handoff', { action: 'running', thread_id: id })).status, 401);
    const malformed = await fetch(`${env.base}/v1/handoff`, { method: 'POST', headers: hubHeader, body: '{' }); const badJson = await malformed.json();
    assert.equal(malformed.status, 422, JSON.stringify(badJson)); assert.equal(badJson.result, 'failed', JSON.stringify(badJson));
    for (const body of [
      { action: 'running', thread_id: 'bad' }, { action: 'running', thread_id: 123456789012 }, { action: 'bogus', thread_id: id },
      { action: 'inspect', thread_id: id, project: repo, branch: 'main', head: 'a'.repeat(40), slug: 'ok' },
      { action: 'inspect', thread_id: id, project: repo, branch: `wc/${id}`, head: 'bad', slug: 'ok' },
      { action: 'inspect', thread_id: id, project: repo, branch: `wc/${id}`, head: 'a'.repeat(40), slug: '../bad' },
      { action: 'status', thread_id: id, project: repo, worktree: repo, slug: 'ok' },
      { action: 'known', thread_id: id, project: '/missing', head: 'a'.repeat(40) },
      { action: 'kill', thread_id: id, names: ['wc-other-lead'] },
    ]) { const result = await call(body); assert.equal(result.status, 422, JSON.stringify(result.body)); assert.equal(result.body.result, 'failed', JSON.stringify(result.body)); }
    env.instance.sessions[`wc-${id}-lead`] = { name: `wc-${id}-lead`, thread_id: id };
    const stopGate = createMockGate('env.instance.stop');
    const originalStop = env.instance.stop.bind(env.instance);
    env.instance.stop = async name => { await stopGate.hold(); return originalStop(name); };
    const held = env.instance.archive(id);
    try {
      await stopGate.waitForReady(held);
      let finished = false; const pending = call({ action: 'running', thread_id: id }).then(result => { finished = true; return result; });
      await new Promise(resolve => setTimeout(resolve, 50)); assert.equal(finished, false);
      stopGate.release(); await held; assert.equal((await pending).status, 200);
    } finally {
      stopGate.abort();
      await Promise.allSettled([held]);
    }
  } finally { await env.close(); }
});

test('handoff fetch checks exact remote ref and updates a single-branch clone', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root); const id = '012345abcdef'; const branch = `wc/${id}`;
    git(['-C', repo, 'push', 'origin', `HEAD:refs/heads/backup/${branch}`]);
    const clone = path.join(root, 'single');
    git(['clone', '--single-branch', '--branch', 'main', `file://${path.join(root, 'origin.git')}`, clone]);
    let state = await env.instance.fetchHandoffBranch(clone, branch);
    assert.deepEqual(state, { remote_has_branch: false, remote_tip: null }, JSON.stringify(state));
    git(['-C', repo, 'push', 'origin', `HEAD:refs/heads/${branch}`]);
    state = await env.instance.fetchHandoffBranch(clone, branch);
    const head = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    assert.deepEqual(state, { remote_has_branch: true, remote_tip: head }, JSON.stringify(state));
    assert.equal(git(['-C', clone, 'rev-parse', `refs/remotes/origin/${branch}`]).stdout.trim(), head);
  } finally { await env.close(); }
});

test('handoff status, exact push, and inspect read committed state and ancestry', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const call = async (action, fields) => { const response = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };
    await write(path.join(worktree, 'docs/plans/sample/IDEA.md'), '---\nstatus: confirmed\n---\n');
    await write(path.join(worktree, 'docs/plans/sample/PLAN.md'), '---\nstatus: approved\n---\n');
    await write(path.join(worktree, 'docs/plans/sample/MAP.md'), 'map\n');
    git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'plan']);
    const old = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    await write(path.join(worktree, 'docs/plans/sample/IDEA.md'), 'status: draft\n');
    const badUrl = await api(env, 'POST', '/v1/handoff', { action: 'status', thread_id: id, project: repo, worktree, slug: 'sample', pr_url: '--help' }, hubHeader);
    assert.equal(badUrl.status, 422, JSON.stringify(badUrl.body));
    let body = await call('status', { worktree, slug: 'sample' });
    assert.equal(body.dirty, true, JSON.stringify(body)); assert.equal(body.idea_status, 'confirmed', JSON.stringify(body));
    assert.equal(body.plan_status, 'approved', JSON.stringify(body)); assert.equal(body.map_committed, true, JSON.stringify(body));
    assert.equal(body.remote_has_branch, false, JSON.stringify(body)); assert.equal(body.pr_state, null, JSON.stringify(body));
    body = await call('status', { worktree }); assert.equal(body.idea_status, null); assert.equal(body.plan_status, null); assert.equal(body.map_committed, false);
    assert.equal(body.plan_revision, undefined); assert.equal(body.plan_head, undefined);
    git(['-C', worktree, 'checkout', '--', 'docs/plans/sample/IDEA.md']);
    body = await call('push', { worktree, branch, sha: old }); assert.equal(body.head, old, JSON.stringify(body));
    await write(path.join(env.fake.bin, 'gh'), '#!/bin/sh\necho unavailable >&2\nexit 1\n', 0o755);
    body = await call('status', { worktree, slug: 'sample', pr_url: 'https://github.com/owner/repo/pull/1' });
    assert.equal(body.dirty, false, JSON.stringify(body)); assert.equal(body.remote_tip, old, JSON.stringify(body));
    assert.equal(body.pr_state, null, JSON.stringify(body)); assert.ok(body.pr_error, JSON.stringify(body));
    await write(path.join(env.fake.bin, 'gh'), '#!/bin/sh\nprintf "gh %s\\n" "$*" >> "$FAKE_LOG"\necho "{\\"state\\":\\"OPEN\\"}"\n', 0o755);
    body = await call('status', { worktree, slug: 'sample', pr_url: 'https://github.com/owner/repo/pull/1' }); assert.equal(body.pr_state, 'OPEN', JSON.stringify(body));
    assert.match(await log(env), /gh pr view --json state -- https:\/\/github\.com\/owner\/repo\/pull\/1/);
    git(['-C', worktree, 'commit', '--allow-empty', '-m', 'next']); const newer = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    body = await call('push', { worktree, branch, sha: old }); assert.equal(body.head, old, JSON.stringify(body));
    assert.equal(git(['--git-dir', path.join(root, 'origin.git'), 'rev-parse', `refs/heads/${branch}`]).stdout.trim(), old);
    await call('push', { worktree, branch, sha: newer });
    body = await call('inspect', { branch, head: old, worktree, slug: 'sample' });
    assert.equal(body.relation, 'behind', JSON.stringify(body)); assert.equal(body.remote_contains_head, true, JSON.stringify(body)); assert.ok(body.picked_up_at, JSON.stringify(body));
    body = await call('inspect', { branch, head: newer, worktree }); assert.equal(body.idea_status, null); assert.equal(body.plan_status, null); assert.equal(body.map_committed, false);
    body = await call('inspect', { branch, head: newer, worktree, slug: 'sample' }); assert.equal(body.relation, 'same', JSON.stringify(body));
    git(['-C', worktree, 'checkout', '--detach', old]);
    body = await call('inspect', { branch, head: newer, worktree, slug: 'sample' }); assert.equal(body.relation, 'ahead', JSON.stringify(body));
    git(['-C', worktree, 'commit', '--allow-empty', '-m', 'diverge']);
    body = await call('inspect', { branch, head: newer, worktree, slug: 'missing' }); assert.equal(body.relation, 'diverged', JSON.stringify(body)); assert.equal(body.idea_status, null, JSON.stringify(body)); assert.equal(body.map_committed, false, JSON.stringify(body));
    body = await call('inspect', { branch, head: old, slug: 'sample' }); assert.equal(body.local_head, newer, JSON.stringify(body));
    git(['-C', repo, 'branch', '-D', branch]);
    body = await call('inspect', { branch, head: old, slug: 'sample', fallback_head: old }); assert.equal(body.local_head, old, JSON.stringify(body)); assert.equal(body.worktree_exists, false, JSON.stringify(body));
  } finally { await env.close(); }
});

test('handoff claims use exact leases, state checks, and safe revocation', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const repo = await project(root); const branch = `wc/${id}`;
    const parent = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', repo, 'push', 'origin', `HEAD:refs/heads/${branch}`]);
    const call = async (action, fields) => { const response = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };
    const first = await call('claim-commit', { parent, message: 'pickup nonce1' });
    const second = await call('claim-commit', { parent, message: 'pickup nonce2' });
    assert.notEqual(first.sha, second.sha, JSON.stringify({ first, second }));
    const args = { branch, parent, sha: first.sha };
    let body = await call('claim-state', args); assert.equal(body.result, 'parent', JSON.stringify(body)); assert.equal(body.remote_tip, parent, JSON.stringify(body));
    body = await call('claim-revoke', args); assert.equal(body.result, 'waiting', JSON.stringify(body));
    body = await call('claim-push', args); assert.equal(body.result, 'landed', JSON.stringify(body)); assert.equal(body.remote_tip, first.sha, JSON.stringify(body));
    const hook = path.join(root, 'origin.git/hooks/pre-receive'); await write(hook, '#!/bin/sh\necho denied >&2\nexit 1\n', 0o755);
    body = await call('claim-revoke', args); assert.equal(body.result, 'failed', JSON.stringify(body)); assert.ok(body.error, JSON.stringify(body));
    await fs.unlink(hook);
    body = await call('claim-revoke', args); assert.equal(body.result, 'revoked', JSON.stringify(body));
    const replacement = await call('claim-push', { branch, parent, sha: second.sha }); assert.equal(replacement.result, 'landed', JSON.stringify(replacement));
    body = await call('claim-state', args); assert.equal(body.result, 'moved', JSON.stringify(body)); assert.ok(body.picked_up_at, JSON.stringify(body));
    body = await call('claim-push', args); assert.equal(body.result, 'moved', JSON.stringify(body)); assert.equal(body.remote_tip, second.sha, JSON.stringify(body)); assert.ok(body.picked_up_at, JSON.stringify(body));
    body = await call('claim-revoke', args); assert.equal(body.result, 'gone', JSON.stringify(body));
    const child = await call('claim-commit', { parent: second.sha, message: 'child' });
    git(['-C', repo, 'push', 'origin', `${child.sha}:refs/heads/${branch}`]);
    body = await call('claim-revoke', { branch, parent, sha: second.sha }); assert.equal(body.result, 'gone', JSON.stringify(body));
    git(['-C', repo, 'push', '--force', 'origin', `${parent}:refs/heads/${branch}`]);
    body = await call('claim-push', { branch, parent: second.sha, sha: child.sha }); assert.equal(body.result, 'moved', JSON.stringify(body)); assert.equal(body.remote_tip, parent, JSON.stringify(body));
    git(['-C', repo, 'push', 'origin', `:refs/heads/${branch}`]);
    body = await call('claim-push', args); assert.equal(body.result, 'unknown', JSON.stringify(body));
  } finally { await env.close(); }
});

test('handoff claim commits even when git on the machine has no name or email set', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const repo = await project(root);
    git(['-C', repo, 'config', '--unset', 'user.name']); git(['-C', repo, 'config', '--unset', 'user.email']);
    const parent = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim(); const emptyConfig = path.join(root, 'empty-gitconfig'); await write(emptyConfig, '');
    await withEnv({ GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: '1' }, async () => {
      const response = await api(env, 'POST', '/v1/handoff', { action: 'claim-commit', thread_id: id, project: repo, parent, message: 'pickup' }, hubHeader);
      assert.equal(response.status, 200, JSON.stringify(response.body)); assert.match(response.body.sha || '', /^[0-9a-f]{40}$/, JSON.stringify(response.body));
    });
  } finally { await env.close(); }
});

test('handoff local branch operations guard divergence and report ownership', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const call = async (action, fields) => { const response = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };
    const old = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', repo, 'commit', '--allow-empty', '-m', 'new']); const next = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    let body = await call('known', { head: next }); assert.deepEqual(body, { known: true, local_branch: true, local_ancestor: true, checked_out: [worktree] }, JSON.stringify(body));
    const duplicate = path.join(root, 'second\ncheckout');
    git(['-C', repo, 'worktree', 'add', '--force', duplicate, branch]);
    body = await call('known', { head: next }); assert.deepEqual(new Set(body.checked_out), new Set([worktree, duplicate]), JSON.stringify(body));
    git(['-C', repo, 'worktree', 'remove', '--force', duplicate]);
    await write(path.join(worktree, 'dirty'), 'x'); body = await call('fast-forward', { worktree, branch, head: next }); assert.equal(body.result, 'failed', JSON.stringify(body)); await fs.unlink(path.join(worktree, 'dirty'));
    body = await call('fast-forward', { worktree, branch, head: next }); assert.equal(body.result, 'ok', JSON.stringify(body));
    assert.equal(git(['-C', worktree, 'config', `branch.${branch}.remote`]).stdout.trim(), 'origin'); assert.equal(git(['-C', worktree, 'config', `branch.${branch}.merge`]).stdout.trim(), `refs/heads/${branch}`);
    body = await call('fast-forward', { worktree, branch, head: old }); assert.equal(body.result, 'failed', JSON.stringify(body));
    git(['-C', worktree, 'checkout', '--detach']); body = await call('fast-forward', { worktree, branch, head: next }); assert.equal(body.result, 'failed', JSON.stringify(body));
    body = await call('set-branch', { branch, sha: old }); assert.equal(body.result, 'failed', JSON.stringify(body));
    body = await call('set-branch', { branch, sha: next }); assert.equal(body.result, 'ok', JSON.stringify(body));
    body = await call('known', { head: old }); assert.equal(body.local_ancestor, false, JSON.stringify(body)); assert.deepEqual(body.checked_out, [], JSON.stringify(body));
    git(['-C', repo, 'branch', '-D', branch]); body = await call('known', { head: old }); assert.equal(body.local_branch, false, JSON.stringify(body)); assert.equal(body.local_ancestor, null, JSON.stringify(body));
    const orphan = '999999999999'; const orphanPath = path.join(env.state, 'worktrees', 'project', `wc-${orphan}-w1`);
    git(['-C', repo, 'worktree', 'add', '--detach', orphanPath, old]);
    const orphanResult = await api(env, 'POST', '/v1/handoff', { action: 'known', thread_id: orphan, project: repo, head: old }, hubHeader);
    assert.equal(orphanResult.body.known, true, JSON.stringify(orphanResult.body));
  } finally { await env.close(); }
});

test('handoff kills exact session names and cancels starts before tmux', async () => {
  const root = await temp(); const env = await service(root); const oldSessions = process.env.FAKE_SESSIONS; try {
    const id = '012345abcdef'; const lead = `wc-${id}-lead`; const sub = `wc-${id}-sub-lead`; const lead2 = `${lead}-2`;
    process.env.FAKE_SESSIONS = `${lead} ${sub} ${lead2}`;
    const call = async (action, fields = {}) => { const response = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, ...fields }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };
    let body = await call('running'); assert.deepEqual(body.names.sort(), [lead, lead2, sub].sort(), JSON.stringify(body));
    await call('kill', { names: [lead] }); const recorded = await log(env);
    assert.match(recorded, new RegExp(`kill-session -t =${lead}\\n`)); assert.doesNotMatch(recorded, new RegExp(`kill-session -t =${lead2}\\n|kill-session -t =${sub}\\n`));
    process.env.FAKE_SESSIONS = '';
    const worktreeGate = createMockGate('env.instance.createWorktree');
    const original = env.instance.createWorktree.bind(env.instance);
    env.instance.createWorktree = async (...args) => { await worktreeGate.hold(); return original(...args); };
    const worktree = path.join(root, 'waiting'); await fs.mkdir(worktree);
    const pending = api(env, 'POST', '/v1/sessions', { name: lead, role: 'lead', cli: 'claude', thread_id: id, token: 'token', worktree }, hubHeader);
    try {
      await worktreeGate.waitForReady(pending);
      body = await call('running'); assert.ok(body.names.includes(lead), JSON.stringify(body));
      body = await call('kill', { names: [lead] }); assert.ok(body.names.includes(lead), JSON.stringify(body));
      worktreeGate.release(); const result = await pending; assert.notEqual(result.status, 201, JSON.stringify(result.body)); assert.match(result.body.error, /cancelled/);
      const after = await log(env); assert.doesNotMatch(after, new RegExp(`new-session .* -s ${lead}(?: |\\n)`));
    } finally {
      worktreeGate.abort();
      await Promise.allSettled([pending]);
    }
  } finally { if (oldSessions === undefined) delete process.env.FAKE_SESSIONS; else process.env.FAKE_SESSIONS = oldSessions; await env.close(); }
});

test('archive ownership markers survive restart and reopening clears them', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const repo = await project(root); const head = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    let response = await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body));
    const restarted = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() }); await restarted.init();
    try {
      assert.equal(restarted.archivedThreads.has(id), true);
      let result = await restarted.handoff({ action: 'known', thread_id: id, project: repo, head }); assert.equal(result.known, true, JSON.stringify(result));
      await assert.rejects(restarted.upload(id, 'a.txt', null, true), /not writable/);
      result = await restarted.handoff({ action: 'reopen', thread_id: id }); assert.deepEqual(result, { ok: true }, JSON.stringify(result));
      result = await restarted.handoff({ action: 'known', thread_id: id, project: repo, head }); assert.equal(result.known, false, JSON.stringify(result));
      const markers = JSON.parse(await fs.readFile(path.join(env.state, 'archive-markers.json'), 'utf8')); assert.deepEqual(markers, { archiving: [], archived: [] });
    } finally { clearInterval(restarted.pollTimer); clearInterval(restarted.stepsTimer); clearInterval(restarted.trustTimer); }
  } finally { await env.close(); }
});

test('a kept-open archive clears archiving and continues to accept uploads', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const { worktree } = await startedWorktree(env, root, id);
    const marker = git(['-C', worktree, 'rev-parse', '--git-path', 'rebase-merge']).stdout.trim();
    await fs.mkdir(path.resolve(worktree, marker), { recursive: true });
    const archived = await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader); assert.equal(archived.body.kept[0].reason, 'rebase in progress', JSON.stringify(archived.body));
    assert.equal(env.instance.archivingThreads.has(id), false); assert.equal(env.instance.archivedThreads.has(id), false);
    const uploaded = await fetch(`${env.base}/v1/uploads?thread_id=${id}&name=test.txt&vouched=1`, { method: 'POST', headers: hubHeader, body: 'hello' }); assert.equal(uploaded.status, 201, await uploaded.text());
  } finally { await env.close(); }
});

test('imported worktree creates, advances, reuses, and rejects unsafe states', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root); const parent = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', repo, 'commit', '--allow-empty', '-m', 'remote tip']); const tip = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    const create = (id, sha) => env.instance.createWorktree({ role: 'lead', thread_id: id, project_dir: repo, project: 'project', from_remote_branch: { sha } }, `wc-${id}-lead`);
    const push = id => git(['-C', repo, 'push', 'origin', `${tip}:refs/heads/wc/${id}`]);
    const a = '111111111111'; push(a); let result = await create(a, tip); assert.equal(git(['-C', result.worktree, 'rev-parse', 'HEAD']).stdout.trim(), tip);
    assert.equal(git(['-C', result.worktree, 'config', `branch.wc/${a}.merge`]).stdout.trim(), `refs/heads/wc/${a}`);
    result = await create(a, tip); assert.equal(git(['-C', result.worktree, 'config', `branch.wc/${a}.remote`]).stdout.trim(), 'origin');
    const b = '222222222222'; push(b); git(['-C', repo, 'branch', `wc/${b}`, parent]); result = await create(b, tip); assert.equal(git(['-C', result.worktree, 'rev-parse', 'HEAD']).stdout.trim(), tip);
    const c = '333333333333'; push(c); git(['-C', repo, 'checkout', '--detach', parent]); git(['-C', repo, 'commit', '--allow-empty', '-m', 'diverged']); git(['-C', repo, 'branch', `wc/${c}`, 'HEAD']);
    await assert.rejects(create(c, tip), /already exists and differs/);
    const d = '444444444444'; push(d); await assert.rejects(create(d, 'f'.repeat(40)), /not on the remote branch/);
    const e = '555555555555'; push(e); await fs.mkdir(path.join(env.state, 'worktrees', 'project', 'wc', e), { recursive: true }); await assert.rejects(create(e, tip), /unexpected state/);
    const wrong = '777777777777'; push(wrong); const wrongPath = path.join(env.state, 'worktrees', 'project', 'wc', wrong);
    git(['-C', repo, 'worktree', 'add', '-b', 'wrong-branch', wrongPath, parent]);
    await assert.rejects(create(wrong, tip), /unexpected state/);
    const f = '666666666666'; push(f); const session = await start(env, { thread_id: f, token: 'remote-token', project_dir: repo, project: 'project', serviceWorktree: true, from_remote_branch: { sha: tip } });
    assert.equal(session.created_worktree, true); const archived = await api(env, 'POST', '/v1/archive', { thread_id: f }, hubHeader); assert.ok(archived.body.removed.includes(session.worktree), JSON.stringify(archived.body));
  } finally { await env.close(); }
});

test('inspect accepts the thread checkout after archive and falls back to the local ref or supplied head', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const fallback = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', worktree, 'commit', '--allow-empty', '-m', 'thread update']);
    const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', worktree, 'push', 'origin', `${head}:refs/heads/${branch}`]);
    const archived = await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    assert.equal(archived.status, 200, JSON.stringify(archived.body)); assert.ok(archived.body.removed.includes(worktree), JSON.stringify(archived.body));
    const inspect = () => api(env, 'POST', '/v1/handoff', { action: 'inspect', thread_id: id, project: repo, worktree, branch, head, slug: 'sample', fallback_head: fallback }, hubHeader);
    let response = await inspect(); assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.worktree_exists, false, JSON.stringify(response.body)); assert.equal(response.body.local_head, head, JSON.stringify(response.body));
    await fs.mkdir(worktree, { recursive: true });
    response = await inspect(); assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.worktree_exists, false, JSON.stringify(response.body));
    git(['-C', repo, 'branch', '-D', branch]); response = await inspect(); assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.local_head, fallback, JSON.stringify(response.body));
    const bad = await api(env, 'POST', '/v1/handoff', { action: 'status', thread_id: id, project: repo, worktree, slug: 'sample' }, hubHeader); assert.equal(bad.status, 422, JSON.stringify(bad.body));
  } finally { await env.close(); }
});

test('archive saves the in-progress marker before stopping and clears it on failure', async () => {
  const root = await temp(); const env = await service(root); try {
    const id = '012345abcdef'; await start(env, { thread_id: id });
    let observed = null;
    env.instance.stop = async () => { observed = JSON.parse(await fs.readFile(path.join(env.state, 'archive-markers.json'), 'utf8')); throw new Error('forced stop failure'); };
    const response = await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    assert.equal(response.status, 500, JSON.stringify(response.body)); assert.match(response.body.error, /forced stop failure/);
    assert.ok(observed.archiving.includes(id), JSON.stringify(observed));
    const markers = JSON.parse(await fs.readFile(path.join(env.state, 'archive-markers.json'), 'utf8'));
    assert.equal(markers.archiving.includes(id), false, JSON.stringify(markers)); assert.equal(env.instance.archivingThreads.has(id), false);
  } finally { await env.close(); }
});

test('agents cannot set approval warnings', async () => {
  const env = await service(await temp());
  try {
    await start(env);
    await start(env, { role: 'worker', thread_id: 'w', token: 'worker-token' });
    env.instance.platform = 'darwin';
    const headers = agentHeader('alpha');
    await api(env, 'POST', '/v1/agent/cards', { kind: 'approval', warnings: ['forged'] }, headers);
    await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', warnings: ['forged'] }, headers);
    await api(env, 'POST', '/v1/agent/cards', { kind: 'approval', warnings: ['forged'] }, agentHeader('worker-token'));
    const files = (await fs.readdir(path.join(env.state, 'spool', 'cards'))).sort();
    const cards = await Promise.all(files.map(file => fs.readFile(path.join(env.state, 'spool', 'cards', file), 'utf8').then(JSON.parse)));
    assert.equal(cards.length, 3);
    assert.equal(cards.filter(c => !('warnings' in c)).length, 3);
  } finally { await env.close(); }
});

test('idle and unfinished transcript copies avoid kept reads and registry writes; failed saves retry', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'idle.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    const readFile = fs.readFile; const persist = env.instance.persistSessions; let writes = 0;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) throw new Error('kept read'); return readFile(file, ...args); };
    env.instance.persistSessions = async () => { writes++; return persist.call(env.instance); };
    try {
      await env.instance.copyTranscript(session, source); await fs.appendFile(source, '{"two":'); await env.instance.copyTranscript(session, source); assert.equal(writes, 0);
      await fs.appendFile(source, '2}\n');
    } finally { fs.readFile = readFile; }
    env.instance.persistSessions = async () => { writes++; throw new Error('save failed'); };
    await assert.rejects(env.instance.copyTranscript(session, source), /save failed/); assert.equal(session.transcript_unsaved, true);
    await persist.call(env.instance); assert.equal(JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[session.name].transcript_unsaved, undefined);
    env.instance.persistSessions = async () => { writes++; return persist.call(env.instance); };
    await env.instance.copyTranscript(session, source); assert.equal(session.transcript_unsaved, undefined); assert.equal(writes, 2);
  } finally { await env.close(); }
});

test('copier cuts a crash fragment before replaying a complete source row', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'crash.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    await fs.appendFile(session.transcript_path, '{"two":'); await fs.appendFile(source, '{"two":2}\n');
    await env.instance.copyTranscript(session, source); assert.equal(await fs.readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n');
  } finally { await env.close(); }
});

test('busy transcript copies reuse in-memory hashes and drop them when idle or stopped', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'busy-hashes.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    const readFile = fs.readFile; let keptReads = 0;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) keptReads++; return readFile(file, ...args); };
    try {
      await fs.appendFile(source, '{"two":2}\n'); await env.instance.copyTranscript(session, source);
      await fs.appendFile(source, '{"three":3}\n{"three":3}\n'); await env.instance.copyTranscript(session, source);
      assert.equal(keptReads, 0);
      assert.equal(await readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n{"three":3}\n');
      const appendFile = fs.appendFile; fs.appendFile = async (file, ...args) => { if (file === session.transcript_path) { await appendFile(file, '{"fo'); throw new Error('disk full'); } return appendFile(file, ...args); };
      await fs.appendFile(source, '{"four":4}\n');
      try { await assert.rejects(env.instance.copyTranscript(session, source), /disk full/); } finally { fs.appendFile = appendFile; }
      assert.equal(env.instance.copyHashes.has(session.name), false);
      session.transcript_source.offset = 0; await env.instance.copyTranscript(session, source);
      assert.equal(keptReads, 1);
      assert.equal(await readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n{"three":3}\n{"four":4}\n');
      env.instance.copyHashes.get(session.name).used -= 11 * 60_000;
      await env.instance.copyTranscript(session, source);
      assert.equal(env.instance.copyHashes.has(session.name), false);
      await fs.appendFile(source, '{"five":5}\n'); await env.instance.copyTranscript(session, source);
      assert.equal(env.instance.copyHashes.has(session.name), true);
      await env.instance.stop(session.name);
      assert.equal(env.instance.copyHashes.has(session.name), false);
    } finally { fs.readFile = readFile; }
  } finally { await env.close(); }
});

test('idle hash timer sweeps without a copy and is cleared on close', async () => {
  const env = await service(await temp());
  const timer = env.instance.copyHashesTimer;
  const clear = global.clearInterval; const cleared = [];
  try {
    assert.ok(timer);
    env.instance.copyHashes = new Map([
      ['old', { used: Date.now() - 11 * 60_000 }],
      ['fresh', { used: Date.now() }],
    ]);
    timer._onTimeout();
    assert.equal(env.instance.copyHashes.has('old'), false);
    assert.equal(env.instance.copyHashes.has('fresh'), true);
  } finally {
    global.clearInterval = value => { cleared.push(value); return clear(value); };
    try { await env.close(); } finally { global.clearInterval = clear; }
  }
  assert.ok(cleared.includes(timer));
});

test('transcript stamps avoid all content reads on a match and detect replacement', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'stamp.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source); session.source_transcript = source;
    const route = `/v1/sessions/${session.name}/transcript`; const first = (await api(env, 'GET', route, undefined, hubHeader)).body;
    assert.equal(first.data, '{"one":1}\n'); assert.equal(first.end, Buffer.byteLength(first.data));
    const readFile = fs.readFile; const open = fs.open;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) throw new Error('kept readFile'); return readFile(file, ...args); };
    fs.open = async (file, ...args) => { const handle = await open(file, ...args); if (file === session.transcript_path) handle.read = async () => { throw new Error('kept handle read'); }; return handle; };
    try {
      const match = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${first.gen}:${first.end}`)}`, undefined, hubHeader)).body;
      assert.deepEqual(match, { unchanged: true, gen: first.gen, end: first.end });
    } finally { fs.readFile = readFile; fs.open = open; }
    for (const known of ['bad', `${first.gen}:999`, `stale:${first.end}`]) {
      const result = (await api(env, 'GET', `${route}?known=${encodeURIComponent(known)}`, undefined, hubHeader)).body;
      assert.equal(result.data, first.data); assert.equal(result.gen, first.gen); assert.equal(result.end, first.end);
    }
    const sliced = (await api(env, 'GET', `${route}?offset=2`, undefined, hubHeader)).body; assert.equal(sliced.data, first.data.slice(2));
    await fs.rename(session.transcript_path, `${session.transcript_path}.old`); await write(session.transcript_path, first.data);
    const replaced = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${first.gen}:${first.end}`)}`, undefined, hubHeader)).body;
    assert.equal(replaced.data, first.data); assert.notEqual(replaced.gen, first.gen);
    delete env.instance.sessions[session.name];
    const archived = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${replaced.gen}:${replaced.end}`)}`, undefined, hubHeader)).body;
    assert.deepEqual(archived, { unchanged: true, gen: replaced.gen, end: replaced.end });
  } finally { await env.close(); }
});

test('Kimi usage route protects credentials and reports usage failures', async () => {
  const root = await temp();
  await withEnv({ HOME: root, KIMI_CODE_HOME: path.join(root, 'kimi-home') }, async () => {
    const env = await service(root), requests = [], token = 'dummy-route-token';
    let status = 200, payload = JSON.stringify({ usages: { limit_7d: { used_ratio: '1', reset_time: '2030-01-01T00:00:00Z' }, limit_5h: { used_ratio: 0.2, reset_time: '2030-01-02T00:00:00Z' } } });
    const server = http.createServer((req, res) => { requests.push({ method: req.method, path: req.url, headers: req.headers }); res.writeHead(status, status === 302 ? { location: '/redirected' } : {}); res.end(payload); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    env.instance.options.kimiUsageUrl = `http://127.0.0.1:${server.address().port}/coding/v1/usages`;
    const config = path.join(root, 'kimi-home/config.toml'), credential = path.join(root, 'kimi-home/credentials/dummy.json');
    const setConfig = host => write(config, `[providers."managed:kimi-code".oauth]\nkey = "oauth/dummy"\noauth_host = "${host}"\n`);
    const setCredential = expires_at => write(credential, JSON.stringify({ access_token: token, expires_at }));
    const request = () => api(env, 'POST', '/v1/usage', { account: 'default-kimi', cli: 'kimi', dir: null }, hubHeader);
    try {
      await setConfig('https://auth.kimi.ai'); await setCredential(Date.now() / 1000 + 600);
      let result = await request(); assert.equal(result.status, 200); assert.equal(result.body.reading.week.used, 100); assert.equal(result.body.reading.five_hour.used, 20); assert.ok(result.body.reading.limited_until);
      assert.equal(requests[0].method, 'GET'); assert.equal(requests[0].path, '/coding/v1/usages'); assert.equal(requests[0].headers.authorization, `Bearer ${token}`);
      await setCredential(Date.now() / 1000 - 1); let count = requests.length; result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await setCredential(Date.now() / 1000 + 600); await setConfig('https://auth.kimi.cn'); result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await write(config, ''); result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await setConfig('https://auth.kimi.ai'); status = 401; payload = token; result = await request(); assert.equal(result.status, 502); assert.equal(result.body.error, 'Kimi usage request failed (HTTP 401)'); assert.ok(!JSON.stringify(result).includes(token));
      status = 200; payload = 'dummy-secret-not-json'; result = await request(); assert.equal(result.status, 502); assert.equal(result.body.error, 'invalid usage response'); assert.ok(!JSON.stringify(result).includes(payload));
      status = 302; count = requests.length; result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count + 1);
      assert.equal((await api(env, 'POST', '/v1/usage', { account: 'default-kimi', cli: 'agy', dir: null }, hubHeader)).status, 400);
    } finally { await closeHttpServer(server); await env.close(); }
  });
});

test('spooled receipt id becomes the drained hub card id', async () => {
  const { acceptCard } = require('../../viewer/app/cards');
  const thread = { id: 't', sessions: [{ name: 'wc-t-lead', role: 'lead' }], cards: [], queues: {}, pinned: {} };
  const hub = { updateThread: async (_, fn) => fn(thread), session: (t, name) => t.sessions.find(s => s.name === name) };
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', async () => {
      try {
        const result = req.url.endsWith('/cards') ? await acceptCard(hub, JSON.parse(body)) : { ok: true };
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(result));
      } catch (error) { res.writeHead(500); res.end(JSON.stringify({ error: error.message })); }
    });
  });
  const env = await service(await temp());
  try {
    await start(env);
    const result = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(result.body.spooled, true);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    env.instance.config.hub_url = `http://127.0.0.1:${server.address().port}`;
    await env.instance.drainSpool('cards');
    assert.equal(thread.cards.length, 1);
    assert.equal(thread.cards[0].id, result.body.id);
  } finally { await env.close(); await closeHttpServer(server); }
});
test('project setup routes require hub authorization', async () => {
  const root = await temp(); const env = await service(root);
  try {
    for (const [method, route] of [['GET', '/v1/projects/browse'], ['POST', '/v1/projects/check-duplicate'], ['POST', '/v1/projects/clone'], ['POST', '/v1/projects/init']]) {
      assert.equal((await api(env, method, route, method === 'POST' ? {} : undefined, {})).status, 401);
    }
  } finally { await env.close(); }
});

test('project setup routes require hub authorization and object bodies', async () => {
  const root = await temp(); const env = await service(root);
  try {
    const endpoints = ['/v1/projects/check-duplicate', '/v1/projects/clone', '/v1/projects/init'];
    for (const endpoint of endpoints) {
      for (const headers of [{}, { 'x-wheelchair-session-token': 'alpha' }]) {
        assert.equal((await api(env, 'POST', endpoint, {}, headers)).status, 401);
      }
      for (const body of [null, [], 'text', 1]) {
        assert.equal((await api(env, 'POST', endpoint, body, hubHeader)).status, 400);
      }
    }
    for (const headers of [{}, { 'x-wheelchair-session-token': 'alpha' }]) {
      assert.equal((await api(env, 'GET', '/v1/projects/browse', undefined, headers)).status, 401);
    }
    const query = value => `/v1/projects/browse?${new URLSearchParams(value)}`;
    assert.equal((await api(env, 'GET', query({ root: path.join(root, 'missing') }), undefined, hubHeader)).status, 400);
    const repo = path.join(root, 'repo'); await fs.mkdir(path.join(repo, '.git'), { recursive: true });
    const outside = await temp(); await fs.symlink(outside, path.join(root, 'outside'));
    const listing = await api(env, 'GET', query({ root }), undefined, hubHeader);
    assert.equal(listing.status, 200); assert.equal(listing.body.parent, null);
    assert.equal(listing.body.dirs.find(d => d.name === 'repo').is_git, true);
    assert.equal(listing.body.dirs.some(d => d.name === 'outside'), false);
    const subdir = await api(env, 'GET', query({ root, path: repo }), undefined, hubHeader);
    assert.equal(subdir.body.parent, root);
    assert.equal((await api(env, 'GET', query({ root, path: outside }), undefined, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', endpoints[0], { path: root }, hubHeader)).status, 400);
  } finally { await env.close(); }
});

test('project setup HTTP routes run git and handle collisions and failures', async () => {
  const root = await temp(); const env = await service(root);
  const git = `#!/bin/sh
printf 'git %s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  clone*) mkdir -p "$3/.git"; [ "\${PROJECT_FAIL:-}" != clone ] || { echo auth-failed >&2; exit 1; } ;;
  *'remote get-url origin'*) echo https://github.com/user/repo.git ;;
  *'init -b main'*) mkdir -p "$2/.git"; [ "\${PROJECT_FAIL:-}" != init ] || { echo init-failed >&2; exit 1; } ;;
  *'config user.name'*|*'config user.email'*) exit 1 ;;
  *'commit -m'*) [ "\${PROJECT_FAIL:-}" != commit ] || { echo commit-failed >&2; exit 1; } ;;
  *'push -u origin main'*) [ "\${PROJECT_FAIL:-}" != push ] || { echo push-failed >&2; exit 1; } ;;
esac
`;
  const gh = `#!/bin/sh
printf 'gh %s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  'api user --jq .login') echo user ;;
  'config get git_protocol --host github.com') echo https ;;
  *isEmpty*) [ "\${PROJECT_FAIL:-}" != inaccessible ] || exit 1; [ "\${PROJECT_FAIL:-}" != empty ] || { echo '{"nameWithOwner":"user/repo","isEmpty":true}'; exit; }; echo '{"nameWithOwner":"user/repo","isEmpty":false,"defaultBranchRef":{"name":"main"}}' ;;
  'repo view '*) [ "\${PROJECT_FAIL:-}" != collision ] || exit 0; [ "\${PROJECT_FAIL:-}" != network ] || { echo network-failed >&2; exit 1; }; echo 404-not-found >&2; exit 1 ;;
  'repo create '*) [ "\${PROJECT_FAIL:-}" != create ] || { echo create-failed >&2; exit 1; } ;;
esac
`;
  const prior = process.env.PROJECT_FAIL;
  try {
    await write(path.join(env.fake.bin, 'git'), git, 0o755); await write(path.join(env.fake.bin, 'gh'), gh, 0o755);
    const post = (route, body) => api(env, 'POST', `/v1/projects/${route}`, body, hubHeader);
    assert.equal((await post('clone', { url: 'invalid', default_folder: root })).status, 400);
    for (const failure of ['inaccessible', 'empty']) { process.env.PROJECT_FAIL = failure; assert.equal((await post('clone', { url: 'user/repo', default_folder: root })).status, 400); }
    process.env.PROJECT_FAIL = 'clone'; const empty = path.join(root, 'empty'); await fs.mkdir(empty);
    assert.equal((await post('clone', { url: 'user/repo', folder: empty, default_folder: root })).status, 502); assert.deepEqual(await fs.readdir(empty), []);
    delete process.env.PROJECT_FAIL;
    assert.equal((await post('clone', { url: 'user/repo', default_folder: root })).status, 201);
    const duplicate = await post('check-duplicate', { path: path.join(root, 'repo'), default_folder: root, saved_paths: [] }); assert.equal(duplicate.body.duplicate, true);
    assert.equal((await post('clone', { url: 'user/repo', folder: 'other', default_folder: root })).body.duplicate, true);
    assert.equal((await post('init', { path: 'bad', default_folder: root, visibility: 'internal' })).status, 400);
    const occupied = path.join(root, 'occupied'); await fs.mkdir(occupied); await fs.writeFile(path.join(occupied, 'file'), 'x');
    assert.equal((await post('init', { path: occupied })).status, 409);
    for (const [failure, status] of [['collision', 409], ['network', 502], ['init', 502], ['commit', 502], ['create', 502]]) {
      process.env.PROJECT_FAIL = failure; const dest = path.join(root, `new-${failure}`);
      assert.equal((await post('init', { path: dest })).status, status);
      await assert.rejects(fs.stat(dest), { code: 'ENOENT' });
    }
    process.env.PROJECT_FAIL = 'push'; const pushDest = path.join(root, 'push-fail');
    const pushed = await post('init', { path: pushDest, visibility: 'public' }); assert.equal(pushed.status, 502); assert.match(pushed.body.error, /https:\/\/github.com\/user\/push-fail/); assert.match(pushed.body.error, /push-fail/); assert.ok((await fs.stat(path.join(pushDest, '.git'))).isDirectory());
    delete process.env.PROJECT_FAIL;
    const created = await post('init', { path: path.join(root, 'success') }); assert.equal(created.status, 201);
    const commands = await log(env); assert.match(commands, /git clone https:\/\/github.com\/user\/repo.git/); assert.doesNotMatch(commands, /gh repo clone/); assert.match(commands, /commit.gpgsign=false/); assert.match(commands, /user.name=wheelchair/); assert.match(commands, /gh repo create user\/success --private/); assert.match(commands, /gh repo create user\/push-fail --public/);
  } finally { if (prior === undefined) delete process.env.PROJECT_FAIL; else process.env.PROJECT_FAIL = prior; await env.close(); }
});

test('researcher git and multi-repo Windows guards run before operations', async () => {
  const env = await service(await temp()); try {
    await start(env, { role: 'researcher', role_prompt: 'Research only.', token: 'research-token' });
    const headers = { 'x-wheelchair-session-token': 'research-token' };
    const before = await log(env);
    for (const operation of ['commit', 'fetch', 'pr', 'worktree-remove']) {
      const result = await api(env, 'POST', '/v1/agent/git', { operation, paths: ['a'], message: 'test' }, headers);
      assert.deepEqual(result, { status: 403, body: { error: 'researchers cannot run git write operations' } });
    }
    assert.equal(await log(env), before);
    env.instance.sessions['wc-t-researcher'].repos = { primary: { worktree: env.state } };
    const win = await api(env, 'POST', '/v1/agent/win', { op: 'info', args: [] }, headers);
    assert.deepEqual(win, { status: 422, body: { error: 'Windows bridge is not supported on multi-repo threads yet' } });
  } finally { await env.close(); }
});

test('Codex researcher receives project tools and follows codex_mode', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    for (const mode of ['sandboxed', 'unrestricted']) {
      const worktree = path.join(env.state, `research-${mode}`);
      await write(path.join(worktree, '.mcp.json'), JSON.stringify({ mcpServers: { local: { command: 'node' } } }));
      const session = await start(env, { cli: 'codex', role: 'researcher', thread_id: mode, token: mode, worktree, codex_mode: mode });
      const argv = argvOf(env, session.name);
      if (mode === 'sandboxed') assert.deepEqual(argv.slice(0, 5), ['codex', '-s', 'read-only', '-a', 'never']);
      else assert.deepEqual(argv.slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
      assert.ok(argv.includes('mcp_servers.project_local.command=<redacted>'));
      assert.equal(env.instance.sessions[session.name].codex_mode, mode);
    }
  } finally { await env.close(); }
});

test('submit route replays mid-turn sequence and preserves normal responses', async () => {
  const root = await temp(); const service = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-test', cli: 'claude', status: 'ready', turn_end_seq: 4 }; service.sessions[session.name] = session;
  let fakePane = 'auto mode on\n❯ \n'; service.pane = () => fakePane;
  service.tmux = args => { if (args[0] === 'paste-buffer') fakePane = 'auto mode on\n❯ x\n'; if (args[0] === 'send-keys') fakePane = 'auto mode on\n❯ \n'; return { ok: true }; }; service.persistSessions = async () => {};
  const secret = path.join(root, 'secret'); await fs.writeFile(secret, 'correct-secret'); service.config.secret_file = secret;
  const server = http.createServer((req, res) => service.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async body => (await fetch(`http://127.0.0.1:${server.address().port}/v1/sessions/wc-test/submit`, { method: 'POST', headers: { ...hubHeader, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    assert.deepEqual(await post({ text: 'x', submit_id: 'mid', mid_turn: true }), { ok: true, turn_end_seq: 4 });
    session.turn_end_seq = 5;
    assert.deepEqual(await post({ text: 'x', submit_id: 'mid', mid_turn: true }), { ok: true, duplicate: true, turn_end_seq: 4 });
    assert.deepEqual(await post({ text: 'x', submit_id: 'normal' }), { ok: true });
    assert.deepEqual(await post({ text: 'x', submit_id: 'normal' }), { ok: true, duplicate: true });
  } finally { await closeHttpServer(server); }
});
test('turn hooks reserve sequences before asynchronous preparation and persist them', async () => {
  const root = await temp(); const service = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-test', cli: 'claude', status: 'ready', thread_id: 't' }; service.sessions[session.name] = session;
  let release; const wait = new Promise(resolve => { release = resolve; }); service.copyTranscript = async () => wait;
  const events = []; service.emitEvent = async event => events.push(event);
  let fakePane = 'auto mode on\n❯ \n'; service.pane = () => fakePane;
  service.tmux = args => { if (args[0] === 'paste-buffer') fakePane = 'auto mode on\n❯ x\n'; return { ok: true }; };
  const pending = service.hook(session.name, { type: 'turn-ended', transcript_path: '/transcript' });
  assert.equal(session.turn_end_seq, 1);
  assert.deepEqual(await service.submit(session.name, 'x', { midTurn: true }), { ok: true, turn_end_seq: 1 });
  release(); await pending;
  for (const type of ['turn-failed', 'limit-hit']) await service.hook(session.name, { type });
  assert.deepEqual(events.map(e => [e.type, e.turn_end_seq]), [['turn-ended', 1], ['turn-failed', 2], ['limit-hit', 3]]);
  assert.equal(JSON.parse(await fs.readFile(service.sessionsPath, 'utf8'))[session.name].turn_end_seq, 3);
});

test('verifier prompt renders scratch, comparison clone and isolated server guidance', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'verifier' });
    const prompt = await fs.readFile(path.join(env.state, 'prompts', 'wc-t-verifier.md'), 'utf8');
    assert.ok(prompt.includes('${TMPDIR:-/tmp}/wc-scratch-'));
    assert.match(prompt, /git clone --quiet/);
    assert.match(prompt, /--cache-root/);
    assert.match(prompt, /--state-dir/);
  } finally { await env.close(); }
});

test('direct hook receipt is captured after authentication and before body buffering with authoritative allowlist', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });

    // Unauthenticated request must emit no receipt.
    const unauth = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', hook_timing: { trace_id: '11111111-2222-4333-8444-555555555555' } }, { 'x-wheelchair-session-token': 'wrong' });
    assert.equal(unauth.status, 401);
    await traceLogger.flush();
    assert.equal(lines.length, 0);

    // Send authenticated headers first, delay body by 250ms.
    const url = new URL(`${env.base}/v1/agent/hooks`);
    let beforeBodyMs;
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-wheelchair-session-token': 'alpha',
        },
      }, res => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      });
      req.on('error', reject);
      req.flushHeaders();
      setTimeout(() => {
        beforeBodyMs = Date.now();
        req.end(JSON.stringify({
          type: 'turn-ended',
          hook_timing: {
            trace_id: '11111111-2222-4333-8444-555555555555',
            bridge_started_at: '2026-12-06T01:00:00.000Z',
            machine_received_at: '1999-01-01T00:00:00.000Z',
            receipt_source: 'raw-spool',
            provider: 'spoofed',
            provider_event: 'Stop',
            provider_session_id: '11111111-2222-4333-8444-555555555501',
            prompt: 'secret-prompt',
          },
        }));
      }, 250);
    });
    assert.equal(response.status, 202);
    assert.equal(response.body.ok, true);
    await traceLogger.flush();

    assert.equal(lines.length, 1);
    assert.ok(lines[0].startsWith('hook_timing receipt '));
    const logged = JSON.parse(lines[0].slice('hook_timing receipt '.length));
    assert.equal(logged.stage, 'receipt');
    assert.equal(logged.session, 'wc-t-lead');
    assert.equal(logged.trace_id, '11111111-2222-4333-8444-555555555555');
    assert.equal(logged.provider, 'claude');
    assert.equal(logged.receipt_source, 'direct');
    assert.equal(logged.provider_session_id, '11111111-2222-4333-8444-555555555501');
    assert.equal(logged.prompt, undefined);
    assert.ok(Date.parse(logged.machine_received_at) < beforeBodyMs, 'machine_received_at must be captured before body arrived');

    const forwarded = hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'turn-ended');
    assert.ok(forwarded?.hook_timing);
    assert.equal(forwarded.hook_timing.receipt_source, 'direct');
    assert.equal(forwarded.hook_timing.provider, 'claude');
    assert.equal(forwarded.hook_timing.machine_received_at, logged.machine_received_at);
    assert.equal(forwarded.hook_timing.prompt, undefined);
  } finally {
    await env.close();
    await hub.close();
  }
});

test('switching session still emits receipt for validated incoming eligible hook', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const svc = new MachineService({ win: noWsl, stateDir: root, traceLogger });
  svc.sessions['wc-switch-lead'] = { name: 'wc-switch-lead', cli: 'claude', thread_id: 't', status: 'switching' };
  const result = await svc.hook('wc-switch-lead', {
    type: 'turn-ended',
    hook_timing: {
      trace_id: '99999999-aaaa-4bbb-8ccc-dddddddddddd',
      bridge_started_at: '2026-12-06T02:00:00.000Z',
      provider_event: 'Stop',
    },
  }, { receivedAt: '2026-12-06T02:00:01.000Z', receiptSource: 'direct' });
  assert.deepEqual(result, { ignored: true });
  await traceLogger.flush();
  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0].slice('hook_timing receipt '.length));
  assert.equal(parsed.session, 'wc-switch-lead');
  assert.equal(parsed.trace_id, '99999999-aaaa-4bbb-8ccc-dddddddddddd');
  assert.equal(parsed.receipt_source, 'direct');
});

test('raw offline receipt shares trace_id with lost live post under different delivery_ids', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const svc = new MachineService({ win: noWsl, stateDir: root, traceLogger });
  svc.config.hub_url = hub.url;
  svc.secret = async () => 'secret';
  const session = { name: 'wc-x-lead', cli: 'claude', thread_id: 't' };
  svc.sessions[session.name] = session;

  const traceId = '22222222-3333-4444-8555-666666666666';
  const bridgeStartedAt = '2026-12-06T01:30:00.000Z';
  try {
    // 1. Live delivery succeeds on machine (e.g. response lost to bridge) -> delivery_id #1, receipt_source: 'direct'.
    await svc.hook(session.name, {
      type: 'turn-ended',
      hook_timing: {
        trace_id: traceId,
        bridge_started_at: bridgeStartedAt,
        provider: 'claude',
        provider_event: 'Stop',
        provider_session_id: '11111111-2222-4333-8444-555555555502',
      },
    }, { receivedAt: '2026-12-06T01:30:01.000Z', receiptSource: 'direct' });

    // 2. Bridge falls back to raw spool with its own filename UUID and the same trace_id.
    const rawDeliveryId = '33333333-4444-4555-8666-777777777777';
    const rawFile = path.join(root, 'spool', 'events', `000000000000001-${rawDeliveryId}.json`);
    await write(rawFile, JSON.stringify({
      type: 'turn-ended',
      session: session.name,
      hook_timing: {
        trace_id: traceId,
        bridge_started_at: bridgeStartedAt,
        provider: 'claude',
        provider_event: 'Stop',
        provider_session_id: '11111111-2222-4333-8444-555555555502',
      },
    }) + '\n');

    await svc.drainSpool('events');
    await traceLogger.flush();

    const hubEvents = hub.calls.map(c => JSON.parse(c.body));
    assert.equal(hubEvents.length, 2);
    assert.equal(hubEvents[0].hook_timing.trace_id, traceId);
    assert.equal(hubEvents[1].hook_timing.trace_id, traceId);
    assert.notEqual(hubEvents[0].delivery_id, hubEvents[1].delivery_id);
    assert.equal(hubEvents[1].delivery_id, rawDeliveryId);
    assert.equal(hubEvents[0].hook_timing.receipt_source, 'direct');
    assert.equal(hubEvents[1].hook_timing.receipt_source, 'raw-spool');

    assert.equal(lines.length, 2);
    const r0 = JSON.parse(lines[0].slice('hook_timing receipt '.length));
    const r1 = JSON.parse(lines[1].slice('hook_timing receipt '.length));
    assert.equal(r0.receipt_source, 'direct');
    assert.equal(r0.delivery_id, undefined);
    assert.equal(r1.receipt_source, 'raw-spool');
    assert.equal(r1.delivery_id, rawDeliveryId);
  } finally {
    await hub.close();
  }
});

test('machine startup raw replay records raw-spool receipt once and skips already-prepared entries', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const state = path.join(root, 'state');
  const rawId = '44444444-5555-4666-8777-888888888888';
  const prepId = '55555555-6666-4777-8888-999999999999';
  const traceRaw = '66666666-7777-4888-8999-000000000000';
  const tracePrep = '77777777-8888-4999-8000-111111111111';

  await write(path.join(state, 'sessions.json'), JSON.stringify({
    'wc-startup-lead': { name: 'wc-startup-lead', cli: 'claude', thread_id: 't-start', status: 'ready' },
  }));
  // Raw unprepared spool entry
  await write(path.join(state, 'spool', 'events', `000000000000001-${rawId}.json`), JSON.stringify({
    type: 'turn-failed',
    error: 'boom',
    session: 'wc-startup-lead',
    hook_timing: {
      trace_id: traceRaw,
      bridge_started_at: '2026-12-06T01:40:00.000Z',
      provider: 'claude',
      provider_event: 'StopFailure',
      provider_session_id: '11111111-2222-4333-8444-555555555503',
    },
  }) + '\n');
  // Already-prepared spool entry
  await write(path.join(state, 'spool', 'events', `000000000000002-${prepId}.json`), JSON.stringify({
    type: 'turn-ended',
    session: 'wc-startup-lead',
    thread_id: 't-start',
    delivery_id: prepId,
    prepared: true,
    hook_timing: {
      trace_id: tracePrep,
      bridge_started_at: '2026-12-06T01:39:00.000Z',
      machine_received_at: '2026-12-06T01:39:01.000Z',
      receipt_source: 'direct',
      provider: 'claude',
      provider_event: 'Stop',
    },
  }) + '\n');

  const svc = new MachineService({ win: noWsl, stateDir: state, traceLogger });
  await svc.init();
  await traceLogger.flush();

  // Only the raw entry gets a receipt; prepared entry gets no new receipt.
  assert.equal(lines.length, 1);
  const rec = JSON.parse(lines[0].slice('hook_timing receipt '.length));
  assert.equal(rec.trace_id, traceRaw);
  assert.equal(rec.delivery_id, rawId);
  assert.equal(rec.receipt_source, 'raw-spool');

  const preparedRaw = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', `000000000000001-${rawId}.json`), 'utf8'));
  assert.equal(preparedRaw.prepared, true);
  assert.equal(preparedRaw.delivery_id, rawId);
  assert.equal(preparedRaw.hook_timing.trace_id, traceRaw);
  assert.equal(preparedRaw.hook_timing.receipt_source, 'raw-spool');
  assert.ok(preparedRaw.hook_timing.machine_received_at);

  const untouchedPrep = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', `000000000000002-${prepId}.json`), 'utf8'));
  assert.equal(untouchedPrep.hook_timing.receipt_source, 'direct');
  assert.equal(untouchedPrep.hook_timing.machine_received_at, '2026-12-06T01:39:01.000Z');
});

test('async trace logger bounds queue under stalled sink, drops on error, and never blocks hook delivery', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const drops = [];
  let releaseWrite;
  let concurrent = 0;
  let maxConcurrent = 0;
  const stalledLogger = createAsyncTraceLogger({
    maxQueue: 2,
    onDrop: reason => drops.push(reason),
    write: () => new Promise(resolve => {
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      releaseWrite = () => { concurrent -= 1; resolve(); };
    }),
  });

  const sample = i => ({
    session: 'wc-sink-test',
    hook_timing: {
      trace_id: `00000000-0000-4000-8000-00000000000${i}`,
      bridge_started_at: '2026-12-06T02:00:00.000Z',
      machine_received_at: '2026-12-06T02:00:01.000Z',
      receipt_source: 'direct',
      provider: 'claude',
      provider_event: 'Stop',
    },
  });

  // 1. Bounded queue + single in-flight write under stalled sink
  assert.equal(stalledLogger.log('receipt', sample(1)), true);
  await new Promise(resolve => setImmediate(resolve)); // starts write 1 (now in-flight)
  assert.equal(stalledLogger.stats().inFlight, true);
  assert.equal(stalledLogger.log('receipt', sample(2)), true);
  assert.equal(stalledLogger.log('receipt', sample(3)), true);
  assert.equal(stalledLogger.log('receipt', sample(4)), false); // queue full (maxQueue=2) -> dropped
  assert.deepEqual(drops, ['queue-full']);
  assert.equal(maxConcurrent, 1);

  // Release stalled writes one by one
  for (let i = 0; i < 3; i++) {
    if (releaseWrite) { const fn = releaseWrite; releaseWrite = null; fn(); }
    await new Promise(resolve => setImmediate(resolve));
  }
  await stalledLogger.flush();
  assert.equal(stalledLogger.stats().written, 3);
  assert.equal(stalledLogger.stats().dropped, 1);

  // 2. Failing sink does not throw or block /v1/agent/hooks delivery
  const failDrops = [];
  const failingLogger = createAsyncTraceLogger({
    onDrop: reason => failDrops.push(reason),
    write: async () => { throw new Error('sink down'); },
  });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger: failingLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });
    const res = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '88888888-9999-4000-8111-222222222222',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, true);
    await failingLogger.flush();
    assert.deepEqual(failDrops, ['write-error']);
    assert.ok(hub.calls.some(c => JSON.parse(c.body).type === 'turn-ended'));
  } finally {
    await env.close();
    await hub.close();
  }
});

test('legacy, partial, mismatched, invalid-calendar, internal, and compact-ended hooks emit no fabricated timing', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });
    const session = env.instance.sessions['wc-t-lead'];

    // 1. Old hook with no hook_timing (live POST) is processed and forwarded without timing.
    const legacyTranscript = path.join(root, 'legacy.jsonl');
    await write(legacyTranscript, '{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}\n');
    const legacyLive = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', transcript_path: legacyTranscript }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(legacyLive.status, 202);
    assert.equal(legacyLive.body.ok, true);

    // 2. Old hook with no hook_timing (raw spool) is processed and forwarded without timing.
    const legacyRawId = '12121212-3434-4567-89ab-cccccccccccc';
    await write(path.join(env.state, 'spool', 'events', `000000000000001-${legacyRawId}.json`), JSON.stringify({
      type: 'turn-ended',
      session: session.name,
    }) + '\n');
    await env.instance.drainSpool('events');

    // 3. Partial metadata (missing trace_id, missing bridge_started_at, or missing provider_event)
    for (const partial of [
      { bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'Stop' },
      { trace_id: '11111111-2222-4333-8444-555555555511', provider: 'claude', provider_event: 'Stop' },
      { trace_id: '11111111-2222-4333-8444-555555555512', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude' },
    ]) {
      const res = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', hook_timing: partial }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(res.status, 202);
      assert.equal(res.body.ok, true);
    }

    // 4. Mismatched native event-to-translated-type or wrong connector event
    for (const [type, timing] of [
      ['turn-failed', { trace_id: '11111111-2222-4333-8444-555555555513', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'Stop' }],
      ['turn-ended', { trace_id: '11111111-2222-4333-8444-555555555514', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'StopFailure' }],
      ['turn-ended', { trace_id: '11111111-2222-4333-8444-555555555515', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'codex', provider_event: 'agent-turn-complete' }],
    ]) {
      const res = await api(env, 'POST', '/v1/agent/hooks', { type, hook_timing: timing }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(res.status, 202);
      assert.equal(res.body.ok, true);
    }

    // 5. Invalid calendar timestamp in bridge_started_at is excluded rather than normalized.
    const badCalendar = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555516',
        bridge_started_at: '2026-02-30T00:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(badCalendar.status, 202);
    assert.equal(badCalendar.body.ok, true);

    // 6. Internal hook() call without ingress receipt context must never synthesize a direct receipt.
    await env.instance.hook(session.name, {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555517',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    });

    await traceLogger.flush();
    assert.equal(lines.length, 0, 'none of the legacy/partial/mismatched/invalid/internal calls may emit receipts');
    const forwarded = hub.calls
      .filter(c => c.path === '/api/machine/events')
      .map(c => JSON.parse(c.body))
      .filter(e => e.type === 'turn-ended' || e.type === 'turn-failed');
    assert.equal(forwarded.length, 10);
    for (const item of forwarded) {
      assert.equal(Object.hasOwn(item, 'hook_timing'), false, `unexpected hook_timing on ${item.type}`);
    }

    // 7. Legitimate turn-failed during ready compaction logs receipt before returning compact-ended without hook_timing.
    const claudeAdapter = require('../../connectors/claude/machine');
    const hadCompactReady = Object.hasOwn(claudeAdapter, 'compactReady');
    const origCompactReady = claudeAdapter.compactReady;
    const hadContextTokens = Object.hasOwn(claudeAdapter, 'contextTokens');
    const origContextTokens = claudeAdapter.contextTokens;
    claudeAdapter.compactReady = () => true;
    claudeAdapter.contextTokens = () => 123;
    try {
      session.compacting = { started_at: '2026-12-06T02:00:00.000Z' };
      const compactTrace = '11111111-2222-4333-8444-555555555518';
      const compactRes = await api(env, 'POST', '/v1/agent/hooks', {
        type: 'turn-failed',
        error: 'compaction aborted',
        hook_timing: {
          trace_id: compactTrace,
          bridge_started_at: '2026-12-06T02:00:00.000Z',
          provider: 'claude',
          provider_event: 'StopFailure',
        },
      }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(compactRes.status, 202);
      assert.equal(compactRes.body.ok, true);
      await traceLogger.flush();
      assert.equal(lines.length, 1);
      const receipt = JSON.parse(lines[0].slice('hook_timing receipt '.length));
      assert.equal(receipt.trace_id, compactTrace);
      assert.equal(receipt.provider_event, 'StopFailure');
      const compactEvent = hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'compact-ended');
      assert.ok(compactEvent);
      assert.equal(Object.hasOwn(compactEvent, 'hook_timing'), false);
    } finally {
      if (hadCompactReady) claudeAdapter.compactReady = origCompactReady; else delete claudeAdapter.compactReady;
      if (hadContextTokens) claudeAdapter.contextTokens = origContextTokens; else delete claudeAdapter.contextTokens;
    }
  } finally {
    await env.close();
    await hub.close();
  }

  // 8. Synchronous traceLogger.log() throw must never break hook processing or forwarding.
  const throwingRoot = await temp();
  const throwingHub = await hubServer();
  const throwingEnv = await service(throwingRoot, {
    config: { hub_url: throwingHub.url },
    serviceOptions: { traceLogger: { log() { throw new Error('logger failure'); } } },
  });
  try {
    await start(throwingEnv, { role: 'lead', cli: 'claude', token: 'alpha' });
    const res = await api(throwingEnv, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555519',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, true);
    assert.ok(throwingHub.calls.some(c => JSON.parse(c.body).type === 'turn-ended'));
  } finally {
    await throwingEnv.close();
    await throwingHub.close();
  }
});

test('status reports explicit login_observation, tool_observation and account_inventory without seeding', async t => {
  const root = await temp();
  const home = path.join(root, 'home');
  const bin = path.join(root, 'bin');
  await fs.mkdir(home, { recursive: true });
  await fs.mkdir(bin, { recursive: true });
  const priorHome = process.env.HOME;
  const priorPath = process.env.PATH;
  const priorClaude = process.env.CLAUDE_CONFIG_DIR;
  const priorCodex = process.env.CODEX_HOME;
  const priorKimi = process.env.KIMI_CODE_HOME;
  const priorPi = process.env.PI_CODING_AGENT_DIR;
  process.env.HOME = home;
  delete process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CODEX_HOME;
  delete process.env.KIMI_CODE_HOME;
  delete process.env.PI_CODING_AGENT_DIR;
  const writeExe = async (name, body) => write(path.join(bin, name), `#!/bin/sh\n${body}\n`, 0o755);
  await writeExe('sh', 'exec /bin/sh "$@"');
  await writeExe('tmux', 'exit 1');
  await writeExe('claude', 'if [ "$1" = "--version" ]; then if [ -n "${TEST_CLAUDE_VER:-}" ]; then printf "%s\\n" "$TEST_CLAUDE_VER"; else echo "2.1.337 (Claude Code)"; fi; exit 0; fi\nif [ "$1" = "auth" ]; then if [ -n "${TEST_CLAUDE_AUTH:-}" ]; then printf "%s\\n" "$TEST_CLAUDE_AUTH"; else echo \'{"loggedIn":true}\'; fi; exit "${TEST_CLAUDE_EXIT:-0}"; fi');
  await writeExe('codex', 'if [ "$1" = "--version" ]; then if [ -n "${TEST_CODEX_EMPTY_VER:-}" ]; then exit 0; fi; if [ -n "${TEST_CODEX_SIG_VER:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_CODEX_STDERR_VER:-}" ]; then echo "diagnostic stderr" >&2; exit 0; fi; if [ -n "${TEST_CODEX_BAD_VER:-}" ]; then echo fail >&2; exit 1; fi; if [ -n "${TEST_CODEX_VER:-}" ]; then printf "%s\\n" "$TEST_CODEX_VER"; else echo "codex-cli 0.172.0"; fi; exit 0; fi\nif [ "$1" = "login" ]; then if [ -n "${TEST_CODEX_SIG_LOGIN:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_CODEX_OUT:-}" ]; then printf "%s\\n" "$TEST_CODEX_OUT"; fi; if [ -n "${TEST_CODEX_STDERR:-}" ]; then printf "%s\\n" "$TEST_CODEX_STDERR" >&2; fi; exit "${TEST_CODEX_EXIT:-0}"; fi');
  await writeExe('agy', 'if [ "$1" = "--version" ]; then echo "1.5.25"; exit 0; fi\nif [ "$1" = "models" ]; then if [ -n "${TEST_AGY_SIG_LOGIN:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_AGY_OUT:-}" ]; then printf "%s\\n" "$TEST_AGY_OUT"; fi; if [ -n "${TEST_AGY_ERR:-}" ]; then printf "%s\\n" "$TEST_AGY_ERR" >&2; fi; exit "${TEST_AGY_EXIT:-0}"; fi');
  process.env.PATH = bin;
  const machine = new MachineService({ win: noWsl, stateDir: path.join(root, 'state') });
  try {
    // 1. Absent ~/.wheelchair/accounts root is complete with empty slots and never seeded by status.
    process.env.TEST_CODEX_OUT = 'Logged in using ChatGPT';
    process.env.TEST_AGY_OUT = 'Fetching available models...\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)';
    let s = machine.status();
    assert.deepEqual(s.account_inventory, { complete: true, slots: [] });
    assert.equal(await fs.access(path.join(home, '.wheelchair', 'accounts')).then(() => true, () => false), false);
    assert.equal(s.claude.tool_observation, 'ready');
    assert.equal(s.codex.tool_observation, 'ready');
    assert.equal(s.agy.tool_observation, 'ready');
    assert.equal(s.kimi.tool_observation, 'missing');
    assert.equal(s.pi.tool_observation, 'missing');
    const byId = id => s.accounts.find(a => a.id === id);
    assert.equal(byId('default-claude').login_observation, 'signed_in');
    assert.equal(byId('default-gpt').login_observation, 'signed_in');
    assert.equal(byId('default-gemini').login_observation, 'signed_in');
    assert.equal('login_observation' in byId('default-kimi'), false);
    assert.equal(byId('default-kimi').logged_in, false);
    assert.equal(byId('default-openrouter').login_observation, 'signed_out');

    // Codex API key sign-in form.
    process.env.TEST_CODEX_OUT = 'Logged in using an API key';
    s = machine.status();
    assert.equal(byId('default-gpt').logged_in, true);
    assert.equal(byId('default-gpt').login_observation, 'signed_in');

    for (const line of ['API key configured - sk-...fake', 'Logged in using an API key - sk-...fake', 'Logged in using access token', 'Logged in using personal access token', 'Logged in using Amazon Bedrock API key', 'Logged in using Amazon Bedrock AWS access keys']) {
      delete process.env.TEST_CODEX_OUT;
      process.env.TEST_CODEX_STDERR = line;
      s = machine.status();
      assert.equal(byId('default-gpt').login_observation, 'signed_in');
      assert.equal(JSON.stringify(byId('default-gpt')).includes('sk-...fake'), false);
    }
    delete process.env.TEST_CODEX_STDERR;

    // 2. Provider-specific sign-out formats (exit 1 with JSON loggedIn:false, exact Not logged in, agy fixture).
    delete process.env.TEST_CODEX_OUT;
    delete process.env.TEST_AGY_OUT;
    process.env.TEST_CLAUDE_AUTH = '{"loggedIn":false}';
    process.env.TEST_CLAUDE_EXIT = '1';
    process.env.TEST_CODEX_STDERR = 'Not logged in';
    process.env.TEST_CODEX_EXIT = '1';
    process.env.TEST_AGY_ERR = 'Fetching available models...\nError: Please sign in to view available models. Launch the CLI without arguments to sign in.';
    process.env.TEST_AGY_EXIT = '1';
    s = machine.status();
    assert.equal(byId('default-claude').logged_in, false);
    assert.equal(byId('default-claude').login_observation, 'signed_out');
    assert.equal(byId('default-gpt').logged_in, false);
    assert.equal(byId('default-gpt').login_observation, 'signed_out');
    assert.equal(byId('default-gemini').logged_in, false);
    assert.equal(byId('default-gemini').login_observation, 'signed_out');

    // 3. Malformed/failed/signaled/empty/broad-substring probe and version outputs remain unknown (omitted), keeping legacy logged_in.
    process.env.TEST_CLAUDE_AUTH = 'not-json';
    process.env.TEST_CLAUDE_EXIT = '1';
    process.env.TEST_CODEX_STDERR = 'Error: Not logged in to proxy';
    process.env.TEST_CODEX_EXIT = '1';
    process.env.TEST_AGY_ERR = 'Error: Please sign in later';
    process.env.TEST_AGY_EXIT = '1';
    process.env.TEST_CODEX_BAD_VER = '1';
    process.env.TEST_CLAUDE_VER = 'not a version';
    s = machine.status();
    assert.equal('login_observation' in byId('default-claude'), false);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal('login_observation' in byId('default-gemini'), false);
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(s.claude.installed, true);
    assert.equal(s.claude.version, 'not a version');
    assert.equal('tool_observation' in s.claude, false);
    delete process.env.TEST_CODEX_BAD_VER;
    delete process.env.TEST_CLAUDE_VER;

    process.env.TEST_CODEX_EMPTY_VER = '1';
    process.env.TEST_CODEX_OUT = '';
    process.env.TEST_CODEX_STDERR = '';
    process.env.TEST_CODEX_EXIT = '0';
    process.env.TEST_AGY_OUT = '';
    process.env.TEST_AGY_ERR = '';
    process.env.TEST_AGY_EXIT = '0';
    s = machine.status();
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(byId('default-gpt').logged_in, true);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal(byId('default-gemini').logged_in, true);
    assert.equal('login_observation' in byId('default-gemini'), false);
    delete process.env.TEST_CODEX_EMPTY_VER;

    // Antigravity retains stdout-only logged_in when stderr has Please sign in, but omits login_observation.
    process.env.TEST_AGY_OUT = 'Fetching available models...\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)';
    process.env.TEST_AGY_ERR = 'Please sign in';
    process.env.TEST_AGY_EXIT = '0';
    process.env.TEST_CODEX_STDERR_VER = '1';
    s = machine.status();
    assert.equal(byId('default-gemini').logged_in, true);
    assert.equal('login_observation' in byId('default-gemini'), false);
    assert.equal(s.codex.version, 'diagnostic stderr');
    assert.equal('tool_observation' in s.codex, false);
    delete process.env.TEST_CODEX_STDERR_VER;
    delete process.env.TEST_AGY_ERR;

    // Signaled version and login checks stay unknown.
    process.env.TEST_CODEX_SIG_VER = '1';
    process.env.TEST_CODEX_SIG_LOGIN = '1';
    process.env.TEST_AGY_SIG_LOGIN = '1';
    s = machine.status();
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(byId('default-gpt').logged_in, false);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal(byId('default-gemini').logged_in, false);
    assert.equal('login_observation' in byId('default-gemini'), false);
    delete process.env.TEST_CODEX_SIG_VER;
    delete process.env.TEST_CODEX_SIG_LOGIN;
    delete process.env.TEST_AGY_SIG_LOGIN;

    // Signaled or non-1 command -v exit does not claim missing.
    await writeExe('sh', 'exit 2');
    const nonOne = machine.cliStatus('claude', { logged_in: false });
    assert.deepEqual(nonOne, { installed: false, logged_in: false });
    await writeExe('sh', 'kill -TERM $$');
    const signaled = machine.cliStatus('claude', { logged_in: false });
    assert.deepEqual(signaled, { installed: false, logged_in: false });
    await writeExe('sh', 'exec /bin/sh "$@"');

    // 4. Valid seeded slot + unverified valid-name entries (missing marker, bad JSON, regular file) + invalid names.
    const accountsRoot = path.join(home, '.wheelchair', 'accounts');
    await write(path.join(accountsRoot, 'work', 'wheelchair-account.json'), JSON.stringify({ id: 'work', cli: 'codex' }));
    await fs.mkdir(path.join(accountsRoot, 'unseeded-dir'), { recursive: true });
    await write(path.join(accountsRoot, 'bad-marker', 'wheelchair-account.json'), '{not-json');
    await write(path.join(accountsRoot, 'file-slot'), 'blocking-file');
    await fs.mkdir(path.join(accountsRoot, 'INVALID_NAME'), { recursive: true });
    s = machine.status();
    assert.deepEqual(s.account_inventory, { complete: true, slots: ['bad-marker', 'file-slot', 'unseeded-dir', 'work'] });
    assert.ok(s.accounts.some(a => a.id === 'work' && a.cli === 'codex'));
    assert.equal(s.accounts.some(a => ['bad-marker', 'file-slot', 'unseeded-dir', 'INVALID_NAME'].includes(a.id)), false);

    // 5. Unreadable accounts root marks inventory incomplete.
    if (process.getuid?.() !== 0) {
      await fs.chmod(accountsRoot, 0o000);
      s = machine.status();
      assert.deepEqual(s.account_inventory, { complete: false, slots: [] });
      await fs.chmod(accountsRoot, 0o755);
    } else t.diagnostic('chmod unreadable accounts root check skipped as root');
  } finally {
    delete process.env.TEST_CLAUDE_AUTH;
    delete process.env.TEST_CLAUDE_EXIT;
    delete process.env.TEST_CODEX_STDERR;
    delete process.env.TEST_CODEX_EXIT;
    delete process.env.TEST_AGY_OUT;
    delete process.env.TEST_AGY_EXIT;
    delete process.env.TEST_CODEX_BAD_VER;
    delete process.env.TEST_CODEX_EMPTY_VER;
    process.env.HOME = priorHome;
    process.env.PATH = priorPath;
    for (const [k, v] of [['CLAUDE_CONFIG_DIR', priorClaude], ['CODEX_HOME', priorCodex], ['KIMI_CODE_HOME', priorKimi], ['PI_CODING_AGENT_DIR', priorPi]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test('version observations require complete strict semver for each CLI format', () => {
  const adapters = [
    [require('../../connectors/agy/machine'), v => v, v => `Antigravity ${v}`],
    [require('../../connectors/claude/machine'), v => `${v} (Claude Code)`],
    [require('../../connectors/codex/machine'), v => `codex-cli ${v}`],
  ];
  for (const [adapter, ...formats] of adapters) for (const format of formats) {
    for (const value of ['1.5.25', '1.2.3-rc.1+build.02', '0.0.0-alpha-01']) assert.equal(adapter.versionObservation({ stdout: format(value) }), 'ready', format(value));
    for (const value of ['1.05.2', '1.2.3-01', '1.2.3-alpha..1', '1.2.3+', '1.2.3+build.', '1.2.3 trailing', '1.2.3\nextra']) assert.equal(adapter.versionObservation({ stdout: format(value) }), null, format(value));
  }
});

test('GET /v1/status advertises live_restart: 1', async () => {
  const env = await service(await temp());
  try {
    const res = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.equal(res.status, 200);
    assert.equal(res.body.live_restart, 1);
  } finally { await env.close(); }
});

test('restart route refuses wrong thread, role, name, or attempt without kill', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'lead', thread_id: 't1', token: 'tok-1', name: 'wc-t1-lead', restart_attempt: 'att-1', model: 'm-lead' });
    await start(env, { role: 'worker', thread_id: 't1', token: 'tok-w', name: 'wc-t1-worker' });
    const realLive = env.instance.liveTmux.bind(env.instance);
    env.instance.liveTmux = () => new Set([...(realLive() || []), 'wc-unmanaged-lead']);
    const beforeLog = await log(env);

    const wrongThread = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'stop', thread_id: 'other' }, hubHeader);
    assert.equal(wrongThread.status, 409);

    const wrongRole = await api(env, 'POST', '/v1/sessions/wc-t1-worker/restart', { action: 'stop', thread_id: 't1' }, hubHeader);
    assert.equal(wrongRole.status, 409);

    const unmanaged = await api(env, 'POST', '/v1/sessions/wc-unmanaged-lead/restart', { action: 'stop', thread_id: 'unmanaged' }, hubHeader);
    assert.equal(unmanaged.status, 409);

    const badName = await api(env, 'POST', '/v1/sessions/plain-tmux/restart', { action: 'stop', thread_id: 't1' }, hubHeader);
    assert.equal(badName.status, 400);

    const attemptOnStop = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'stop', thread_id: 't1', restart_attempt: 'att-1' }, hubHeader);
    assert.equal(attemptOnStop.status, 400);

    const wrongAttempt = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'inspect', thread_id: 't1', restart_attempt: 'wrong' }, hubHeader);
    assert.equal(wrongAttempt.status, 409);

    const afterLog = await log(env);
    assert.equal(afterLog.slice(beforeLog.length).includes('kill-session'), false);
    assert.equal(env.instance.sessions['wc-t1-lead'].status, 'ready');
  } finally { await env.close(); }
});

test('exact stop pending with terminal still running and unsuccessful stop preserves pending submit state', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'lead', thread_id: 't2', token: 'tok-2', name: 'wc-t2-lead' });
    env.instance.pendingPastes.set('wc-t2-lead', 'pending-paste-text');
    env.instance.acceptedSubmits.set('wc-t2-lead', new Map([['sub-1', { turnEndSeq: 1 }]]));
    env.instance.sessions['wc-t2-lead'].restart_submit = { submit_id: 'rc-0', turn_start_seq: 0, turn_end_seq: null };

    // Terminal still running after kill-session -> state: running, submit state preserved
    env.instance.liveTmux = () => new Set(['wc-t2-lead']);
    const pending = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(pending.status, 200);
    assert.equal(pending.body.state, 'running');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'ready');
    assert.equal(env.instance.pendingPastes.get('wc-t2-lead'), 'pending-paste-text');
    assert.equal(env.instance.acceptedSubmits.get('wc-t2-lead')?.get('sub-1')?.turnEndSeq, 1);

    // Tmux unavailable -> state: unknown, submit state preserved
    env.instance.liveTmux = () => null;
    const unknown = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.state, 'unknown');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'ready');
    assert.equal(env.instance.pendingPastes.get('wc-t2-lead'), 'pending-paste-text');
    assert.equal(env.instance.acceptedSubmits.get('wc-t2-lead')?.get('sub-1')?.turnEndSeq, 1);

    // Exact confirmed stop -> state: stopped, submit state cleared and persisted
    env.instance.liveTmux = () => new Set();
    const confirmed = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.state, 'stopped');
    assert.equal(confirmed.body.session.status, 'stopped');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'stopped');
    assert.equal(env.instance.pendingPastes.has('wc-t2-lead'), false);
    assert.equal(env.instance.acceptedSubmits.has('wc-t2-lead'), false);
    const persisted = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'));
    assert.equal(persisted['wc-t2-lead'].status, 'stopped');
    assert.match(await log(env), /kill-session -t =wc-t2-lead/);
  } finally { await env.close(); }
});

test('retire while starting and delayed launch after retirement', async () => {
  const root = await temp();
  const env = await service(root);
  let releasePrep;
  try {
    let enterPrep;
    const prepEntered = new Promise(resolve => { enterPrep = resolve; });
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => {
      enterPrep();
      await prepWait;
      return origPrepare(...args);
    };

    const worktree = path.join(root, 'work-t3-lead-2');
    await fs.mkdir(worktree, { recursive: true });
    const startReq = api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't3', token: 'tok-3',
      name: 'wc-t3-lead-2', worktree, restart_attempt: 'att-retire', model: 'm-rep',
    }, hubHeader);

    await Promise.race([
      prepEntered,
      startReq.then(result => assert.fail(`launch finished before preparation was held: ${result.status}`)),
    ]);

    env.instance.liveTmux = () => new Set();
    const retiring = await api(env, 'POST', '/v1/sessions/wc-t3-lead-2/restart', {
      action: 'retire', thread_id: 't3', restart_attempt: 'att-retire',
    }, hubHeader);
    assert.equal(retiring.status, 200);
    assert.equal(retiring.body.state, 'starting');

    releasePrep();
    const startRes = await startReq;
    assert.equal(startRes.status, 409);
    assert.equal(env.instance.sessions['wc-t3-lead-2'], undefined);

    const retired = await api(env, 'POST', '/v1/sessions/wc-t3-lead-2/restart', {
      action: 'retire', thread_id: 't3', restart_attempt: 'att-retire',
    }, hubHeader);
    assert.equal(retired.status, 200);
    assert.equal(retired.body.state, 'retired');

    // Delayed POST for the same retired replacement is fenced, even after reloading service
    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    await reloaded.init();
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't3', token: 'tok-3b', name: 'wc-t3-lead-2', worktree, restart_attempt: 'att-retire' }),
      err => err.status === 409
    );
    assert.equal(reloaded.sessions['wc-t3-lead-2'], undefined);
  } finally {
    releasePrep?.();
    await env.close();
  }
});

test('read-only inspect distinguishes preparation, running, and exit', async () => {
  const root = await temp();
  const env = await service(root);
  try {
    const absent = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(absent.status, 200);
    assert.equal(absent.body.state, 'absent');

    let releasePrep;
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    const worktree = path.join(root, 'work-t4-lead-2');
    await fs.mkdir(worktree, { recursive: true });
    const startReq = api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't4', token: 'tok-4',
      name: 'wc-t4-lead-2', worktree, restart_attempt: 'att-4', model: 'claude-test-model',
    }, hubHeader);

    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-t4-lead-2') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }

    const preparing = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(preparing.status, 200);
    assert.equal(preparing.body.state, 'starting');
    assert.equal(preparing.body.session, undefined);

    env.instance.liveTmux = () => new Set(['wc-t4-lead-2']);
    releasePrep();
    const startRes = await startReq;
    assert.equal(startRes.status, 201);

    const running = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(running.status, 200);
    assert.equal(running.body.state, 'running');
    assert.equal(running.body.session.name, 'wc-t4-lead-2');
    assert.equal(running.body.session.restart_attempt, 'att-4');
    assert.equal(running.body.session.cli, 'claude');
    assert.equal(running.body.session.model, 'claude-test-model');
    assert.ok(running.body.session.account);

    env.instance.liveTmux = () => new Set();
    const exited = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(exited.status, 200);
    assert.equal(exited.body.state, 'stopped');
    assert.equal(exited.body.session.name, 'wc-t4-lead-2');
  } finally { await env.close(); }
});

test('restart-context submit ignores connector-discarded events and locks duplicate receipt to matching forwarded boundary', async () => {
  const root = await temp();
  const svc = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-rc-lead', cli: 'codex', status: 'ready', thread_id: 't5', codex_thread_id: 'real-thread' };
  svc.sessions[session.name] = session;
  let rcPane = readyCodex;
  svc.tmux = args => { if (args[0] === 'paste-buffer') rcPane = '› [wc:context restart]\n'; if (args[0] === 'send-keys') rcPane = readyCodex; return { ok: true }; };
  svc.pane = () => rcPane;
  const events = [];
  svc.emitEvent = async event => events.push(event);
  const secret = path.join(root, 'secret');
  await fs.writeFile(secret, 'correct-secret');
  svc.config.secret_file = secret;
  const server = http.createServer((req, res) => svc.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async body => (await fetch(`http://127.0.0.1:${server.address().port}/v1/sessions/wc-rc-lead/submit`, {
    method: 'POST', headers: { ...hubHeader, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).json();
  try {
    const first = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(first, { ok: true, turn_start_seq: 0 });

    // Connector-discarded terminal event (wrong codex thread-id) increments raw turn_end_seq
    // but must NOT establish a restart-context end boundary.
    const discarded = await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'other-thread' });
    assert.deepEqual(discarded, { ignored: true });
    assert.equal(session.turn_end_seq, 1);

    const dupAfterDiscard = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterDiscard, { ok: true, duplicate: true, turn_start_seq: 0 });

    // Accepted forwarded terminal event establishes the matching boundary.
    const accepted = await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'real-thread' });
    assert.deepEqual(accepted, { ok: true });
    assert.equal(events.length, 1);
    assert.equal(events[0].turn_end_seq, 2);

    const dupAfterAccept = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterAccept, { ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2 });

    // Subsequent turn end does not overwrite the earlier restart-context turn boundary.
    await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'real-thread' });
    assert.equal(events.length, 2);
    assert.equal(events[1].turn_end_seq, 3);

    const dupAfterLaterTurn = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterLaterTurn, { ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2 });

    // Persisted across service reload
    const reloaded = new MachineService({ win: noWsl, stateDir: root, pasteSettleMs: 0 });
    reloaded.tmux = args => { if (args[0] === 'paste-buffer') rcPane = '› [wc:context restart]\n'; return { ok: true, stdout: '' }; };
    reloaded.pane = () => rcPane;
    await reloaded.init();
    assert.deepEqual(await reloaded.submit('wc-rc-lead', '[wc:context restart]', { submitId: 'rc-1', restartContext: true }), {
      ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2,
    });
  } finally {
    await closeHttpServer(server);
  }
});

test('retire fences launches immediately but awaits durable save across overlapping retire and inspect', async () => {
  const root = await temp();
  const env = await service(root);
  let releaseSave;
  try {
    env.instance.liveTmux = () => new Set();
    const worktree = path.join(root, 'work-t6-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    const saveGate = new Promise(resolve => { releaseSave = resolve; });
    let markSaveStarted;
    const saveStarted = new Promise(resolve => { markSaveStarted = resolve; });
    let saveCalls = 0;
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markSaveStarted();
        await saveGate;
      }
      return origPersist();
    };

    let settled1 = false;
    let settled2 = false;
    const retire1 = api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'retire', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader).then(res => { settled1 = true; return res; });
    await saveStarted;

    // Late launch is fenced immediately in memory while save is deferred.
    const lateStart = await api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't6', token: 'tok-6',
      name: 'wc-t6-lead-2', worktree, restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(lateStart.status, 409);

    let markSecondEntered;
    const secondEntered = new Promise(resolve => { markSecondEntered = resolve; });
    const origEnsure = env.instance.ensureRetiredPersisted.bind(env.instance);
    env.instance.ensureRetiredPersisted = key => {
      const promise = origEnsure(key);
      markSecondEntered();
      return promise;
    };

    // Concurrent repeat retire and read-only inspect must not confirm 'retired' before durability completes.
    const retire2 = api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'retire', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader).then(res => { settled2 = true; return res; });
    await Promise.race([secondEntered, retire2, new Promise((_, reject) => setTimeout(() => reject(new Error('retire2 did not enter persistence')), 2000))]);

    const inspectPending = await api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(inspectPending.status, 200);
    assert.equal(inspectPending.body.state, 'unknown');
    assert.equal(settled1, false);
    assert.equal(settled2, false);

    releaseSave();
    const [res1, res2] = await Promise.all([retire1, retire2]);
    assert.equal(res1.status, 200);
    assert.equal(res1.body.state, 'retired');
    assert.equal(res2.status, 200);
    assert.equal(res2.body.state, 'retired');
    assert.equal(saveCalls, 1);

    const inspectDone = await api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(inspectDone.status, 200);
    assert.equal(inspectDone.body.state, 'retired');

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    assert.deepEqual(await reloaded.restartSession('wc-t6-lead-2', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }), { state: 'retired' });
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't6', token: 'tok-6b', name: 'wc-t6-lead-2', worktree, restart_attempt: 'att-defer' }),
      err => err.status === 409
    );
  } finally { releaseSave?.(); await env.close(); }
});

test('failed first retire marker save keeps launch fenced, rejects overlapping/inspect confirmation, and succeeds on retry', async () => {
  const root = await temp();
  const env = await service(root);
  let rejectFirst;
  try {
    env.instance.liveTmux = () => new Set();
    const worktree = path.join(root, 'work-t7-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    const firstGate = new Promise((_, reject) => { rejectFirst = reject; });
    let markFirstStarted;
    const firstStarted = new Promise(resolve => { markFirstStarted = resolve; });
    let saveCalls = 0;
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markFirstStarted();
        return firstGate;
      }
      return origPersist();
    };

    const retire1 = api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    await firstStarted;

    let markSecondEntered;
    const secondEntered = new Promise(resolve => { markSecondEntered = resolve; });
    const origEnsure = env.instance.ensureRetiredPersisted.bind(env.instance);
    env.instance.ensureRetiredPersisted = key => {
      const promise = origEnsure(key);
      markSecondEntered();
      return promise;
    };

    const retire2 = api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    await Promise.race([secondEntered, retire2, new Promise((_, reject) => setTimeout(() => reject(new Error('retire2 did not enter persistence')), 2000))]);

    rejectFirst(new Error('disk write failed'));
    const [res1, res2] = await Promise.all([retire1, retire2]);
    assert.equal(res1.status, 500);
    assert.equal(res2.status, 500);
    assert.equal(saveCalls, 1);

    // Marker is not on disk yet, inspect does not return retired, and in-memory fence holds.
    await assert.rejects(fs.readFile(env.instance.retiredRestartsPath, 'utf8'), err => err.code === 'ENOENT');
    const inspectAfterFail = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(inspectAfterFail.status, 200);
    assert.equal(inspectAfterFail.body.state, 'unknown');

    const lateStart = await api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't7', token: 'tok-7',
      name: 'wc-t7-lead-2', worktree, restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(lateStart.status, 409);

    // Repeat retirement retries persistence and confirms retired once saved.
    const retry = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.state, 'retired');
    assert.equal(saveCalls, 2);

    const inspectAfterRetry = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(inspectAfterRetry.status, 200);
    assert.equal(inspectAfterRetry.body.state, 'retired');

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    assert.deepEqual(await reloaded.restartSession('wc-t7-lead-2', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }), { state: 'retired' });
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't7', token: 'tok-7b', name: 'wc-t7-lead-2', worktree, restart_attempt: 'att-fail' }),
      err => err.status === 409
    );
  } finally { rejectFirst?.(new Error('cleanup')); await env.close(); }
});

test('ordinary untagged start retry and cancellation stay compatible while restart-tagged incarnations enforce identity', async () => {
  const root = await temp();
  const env = await service(root);
  let releasePrep;
  try {
    // Legacy persisted record without role still allows ordinary untagged retry (201),
    // but rejects a restart-tagged request (409).
    env.instance.sessions['wc-legacy-worker'] = {
      name: 'wc-legacy-worker', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg', status: 'ready',
    };
    const legacyRetry = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-legacy-worker', role: 'worker', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg',
    }, hubHeader);
    assert.equal(legacyRetry.status, 201);
    assert.equal(legacyRetry.body.name, 'wc-legacy-worker');

    const taggedOnLegacy = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-legacy-worker', role: 'lead', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg', restart_attempt: 'att-leg',
    }, hubHeader);
    assert.equal(taggedOnLegacy.status, 409);

    // Restart-tagged existing session rejects untagged retry and mismatched restart_attempt (409),
    // while matching restart_attempt retries idempotently (201).
    const taggedWorktree = path.join(root, 'work-tagged');
    await fs.mkdir(taggedWorktree, { recursive: true });
    const taggedStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-8',
    }, hubHeader);
    assert.equal(taggedStart.status, 201);

    const untaggedOnTagged = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8', worktree: taggedWorktree,
    }, hubHeader);
    assert.equal(untaggedOnTagged.status, 409);

    const wrongAttemptOnTagged = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-other',
    }, hubHeader);
    assert.equal(wrongAttemptOnTagged.status, 409);

    const sameTaggedRetry = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-8',
    }, hubHeader);
    assert.equal(sameTaggedRetry.status, 201);

    // Ordinary untagged in-flight start: tracks startingMeta for restart route validation,
    // allows untagged retry to join, rejects tagged retry (409), and returns 400 on ordinary cancellation.
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    const ordinaryWorktree = path.join(root, 'work-ord');
    await fs.mkdir(ordinaryWorktree, { recursive: true });
    const first = api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord', worktree: ordinaryWorktree,
    }, hubHeader);
    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-ord-lead') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }
    assert.ok(env.instance.startingNames.has('wc-ord-lead'));
    assert.equal(env.instance.startingMeta.get('wc-ord-lead')?.thread_id, 't-ord');

    const wrongThreadStop = await api(env, 'POST', '/v1/sessions/wc-ord-lead/restart', {
      action: 'stop', thread_id: 'wrong-thread',
    }, hubHeader);
    assert.equal(wrongThreadStop.status, 409);

    const taggedJoin = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord',
      worktree: ordinaryWorktree, restart_attempt: 'att-ord',
    }, hubHeader);
    assert.equal(taggedJoin.status, 409);

    const untaggedJoin = api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord', worktree: ordinaryWorktree,
    }, hubHeader);
    releasePrep();
    const [firstRes, joinedRes] = await Promise.all([first, untaggedJoin]);
    assert.equal(firstRes.status, 201);
    assert.equal(joinedRes.status, 201);

    // Ordinary untagged cancellation returns 400.
    env.instance.cancelledStarts.add('wc-cancel-lead');
    const cancelled = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-cancel-lead', role: 'lead', cli: 'claude', thread_id: 't-cancel', token: 'tok-cancel', worktree: ordinaryWorktree,
    }, hubHeader);
    assert.equal(cancelled.status, 400);
    assert.equal(cancelled.body.error, 'session start was cancelled');
  } finally { releasePrep?.(); await env.close(); }
});

test('stale retire waking after gated save refuses different in-flight or started incarnation and keeps original durable fence', async () => {
  const root = await temp();
  const env = await service(root);
  let releaseSave1;
  let releaseSave2;
  let releasePrep;
  try {
    const worktree = path.join(root, 'work-t9-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    let saveCalls = 0;
    let markSave1Started;
    const save1Started = new Promise(resolve => { markSave1Started = resolve; });
    const save1Gate = new Promise(resolve => { releaseSave1 = resolve; });
    let markSave2Started;
    const save2Started = new Promise(resolve => { markSave2Started = resolve; });
    const save2Gate = new Promise(resolve => { releaseSave2 = resolve; });
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markSave1Started();
        await save1Gate;
      } else if (saveCalls === 2) {
        markSave2Started();
        await save2Gate;
      }
      return origPersist();
    };

    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    // Case 1: old attempt starts retiring while absent; during gated save, a different attempt enters start.
    const retireOld = api(env, 'POST', '/v1/sessions/wc-t9-lead-2/restart', {
      action: 'retire', thread_id: 't9', restart_attempt: 'att-old',
    }, hubHeader);
    await save1Started;

    const startNew = api(env, 'POST', '/v1/sessions', {
      name: 'wc-t9-lead-2', role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-new',
      worktree, restart_attempt: 'att-new',
    }, hubHeader);
    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-t9-lead-2') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }
    assert.ok(env.instance.startingNames.has('wc-t9-lead-2'));

    releaseSave1();
    const retireOldRes = await retireOld;
    assert.equal(retireOldRes.status, 409);
    assert.match(retireOldRes.body.error, /restart_attempt mismatch/);
    assert.equal(env.instance.cancelledStarts.has('wc-t9-lead-2'), false);

    releasePrep();
    const startNewRes = await startNew;
    assert.equal(startNewRes.status, 201);
    assert.equal(startNewRes.body.restart_attempt, 'att-new');
    assert.equal(env.instance.sessions['wc-t9-lead-2']?.restart_attempt, 'att-new');

    // Original fence is durably preserved, both in memory and after reload.
    const lateOldStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t9-lead-2', role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-old',
      worktree, restart_attempt: 'att-old',
    }, hubHeader);
    assert.equal(lateOldStart.status, 409);
    assert.match(lateOldStart.body.error, /retired/);

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-old-2', name: 'wc-t9-lead-2', worktree, restart_attempt: 'att-old' }),
      err => err.status === 409 && /retired/.test(err.message)
    );

    // Case 2: during gated save, a nonmatching lead finishes starting (session exists) and an unmanaged tmux appears.
    const retireOther = api(env, 'POST', '/v1/sessions/wc-t10-lead-2/restart', {
      action: 'retire', thread_id: 't10', restart_attempt: 'att-10-old',
    }, hubHeader);
    await save2Started;

    const otherLeadStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t10-lead-2', role: 'lead', cli: 'claude', thread_id: 't10-other', token: 'tok-other',
      worktree,
    }, hubHeader);
    assert.equal(otherLeadStart.status, 201);

    releaseSave2();
    const retireOtherRes = await retireOther;
    assert.equal(retireOtherRes.status, 409);
    assert.match(retireOtherRes.body.error, /session identity mismatch/);
    assert.equal(env.instance.sessions['wc-t10-lead-2']?.thread_id, 't10-other');
    assert.equal(env.instance.sessions['wc-t10-lead-2']?.status, 'ready');
    assert.equal(env.instance.isDurablyRetired('wc-t10-lead-2', 't10', 'att-10-old'), true);

    // Case 3: unmanaged tmux session appears during gated save while no session/starting exists.
    let releaseSave3;
    const save3Gate = new Promise(resolve => { releaseSave3 = resolve; });
    let markSave3Started;
    const save3Started = new Promise(resolve => { markSave3Started = resolve; });
    env.instance.persistRetiredRestarts = async () => {
      markSave3Started();
      await save3Gate;
      return origPersist();
    };
    let liveSet = new Set();
    env.instance.liveTmux = () => liveSet;
    const retireUnmanaged = api(env, 'POST', '/v1/sessions/wc-t11-lead-2/restart', {
      action: 'retire', thread_id: 't11', restart_attempt: 'att-11-old',
    }, hubHeader);
    await save3Started;
    liveSet = new Set(['wc-t11-lead-2']);
    releaseSave3();
    const retireUnmanagedRes = await retireUnmanaged;
    assert.equal(retireUnmanagedRes.status, 409);
    assert.match(retireUnmanagedRes.body.error, /not a managed lead/);
    assert.equal(env.instance.isDurablyRetired('wc-t11-lead-2', 't11', 'att-11-old'), true);
  } finally {
    releaseSave1?.();
    releaseSave2?.();
    releasePrep?.();
    await env.close();
  }
});

test('codex hook-post subprocess preserves origin and hook_timing on direct POST and raw spool', async t => {
  const root = await temp();
  const state = path.join(root, 'state');
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      received.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      res.writeHead(202);
      res.end();
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const listenPort = server.address().port;
  t.after(() => closeHttpServer(server));
  await write(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: listenPort }));

  const threadId = '11111111-2222-4333-8444-555555555555';
  const turnId = '42';
  const hookPayload = JSON.stringify({ type: 'agent-turn-complete', 'thread-id': threadId, 'turn-id': turnId });
  const runBridge = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), state, 'tok', 'codex', 'wc-test-lead'], {
      stdio: ['pipe', 'ignore', 'inherit'],
      env: { ...process.env, WHEELCHAIR_ACCOUNT: 'acct-a', WHEELCHAIR_PANE_GENERATION: '1' },
    });
    trackChild(child);
    child.on('exit', resolve);
    child.on('error', reject);
    child.stdin.end(hookPayload);
  });

  // 1. Direct POST includes both origin and hook_timing
  assert.equal(await runBridge(), 0);
  assert.equal(received.length, 1);
  assert.deepEqual(received[0].body.origin, { account: 'acct-a', generation: 1 });
  assert.equal(received[0].body.hook_timing?.provider, 'codex');
  assert.equal(received[0].body.hook_timing?.provider_event, 'agent-turn-complete');
  assert.equal(received[0].body.hook_timing?.provider_thread_id, threadId);
  assert.equal(received[0].body.hook_timing?.provider_turn_id, turnId);

  // 2. Raw spool when service is unreachable includes both origin and hook_timing
  await closeHttpServer(server);
  assert.equal(await runBridge(), 0);
  const files = await fs.readdir(path.join(state, 'spool', 'events'));
  assert.equal(files.length, 1);
  const spooled = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', files[0]), 'utf8'));
  assert.equal(spooled.session, 'wc-test-lead');
  assert.deepEqual(spooled.origin, { account: 'acct-a', generation: 1 });
  assert.equal(spooled.hook_timing?.provider, 'codex');
  assert.equal(spooled.hook_timing?.provider_event, 'agent-turn-complete');
  assert.equal(spooled.hook_timing?.provider_thread_id, threadId);
  assert.equal(spooled.hook_timing?.provider_turn_id, turnId);
});

test('raw and spooled hooks carry origin stamps, prove legacy baseline, and pass model_evidence, quota fields, and pane_generation', async t => {
  const root = await temp();
  const codexHome = path.join(root, '.codex');
  const priorCodex = process.env.CODEX_HOME;
  process.env.CODEX_HOME = codexHome;
  t.after(() => { if (priorCodex === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = priorCodex; });
  const rollout = path.join(codexHome, 'sessions', '2026', '12', '05', 'rollout-1-thread-1.jsonl');
  await write(rollout, '{"type":"session_meta"}\n');

  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origOnTurnEnded = codexAdapter.onTurnEnded;
  t.after(async () => { codexAdapter.onTurnEnded = origOnTurnEnded; await env.close(); await hub.close(); });

  codexAdapter.onTurnEnded = async () => ({
    model_evidence: { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh' },
    reading: { at: '2026-12-05T00:00:00.000Z', five_hour: { used: 100, resets_at: '2026-12-05T05:00:00.000Z' }, week: null, quota_bucket: 'ordinary', ordinary_allowed: false },
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  session.codex_thread_id = 'thread-1';
  session.source_transcript = rollout;
  assert.equal(session.pane_generation, 1);

  // 1. Direct live hook gets current account and generation.
  const direct = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', transcript_path: rollout }, { 'x-wheelchair-session-token': 'alpha' });
  assert.equal(direct.status, 202);
  const directEv = JSON.parse(hub.calls.filter(c => c.path.endsWith('/events')).pop().body);
  assert.equal(directEv.pane_generation, 1);
  assert.deepEqual(directEv.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });
  assert.equal(directEv.reading.quota_bucket, 'ordinary');
  assert.equal(directEv.reading.ordinary_allowed, false);
  assert.equal(session.source_effort, 'xhigh');

  // 2. Legacy raw spooled hook at gen 1 (no relaunch) with matching rollout is proven.
  const legacyGen1 = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: rollout }, { spooled: true, spooledAt: Date.now() });
  assert.equal(legacyGen1.event.pane_generation, 1);
  assert.deepEqual(legacyGen1.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });

  // 3. Advance pane generation & relaunched_at:
  session.pane_generation = 2;
  session.account = 'other-gpt';
  session.account_dir = path.join(root, '.wheelchair', 'accounts', 'other-gpt');
  const otherRollout = path.join(session.account_dir, 'sessions', '2026', '12', '05', 'rollout-1-thread-1.jsonl');
  await write(otherRollout, '{"type":"session_meta"}\n');
  session.source_transcript = otherRollout;
  const relaunchedAt = Date.now();
  session.relaunched_at = new Date(relaunchedAt).toISOString();

  // Stamped raw spooled hook from gen 1 preserves its origin account & generation even after relaunch,
  // and its reading is tagged with the emitting account without overwriting the destination's last_reading.
  session.last_reading = { account: 'other-gpt', five_hour: { used: 10, resets_at: '2026-12-05T05:00:00.000Z' } };
  const stampedOld = await env.instance.hook(session.name, { type: 'turn-ended', origin: { account: 'default-gpt', generation: 1 } }, { spooled: true, spooledAt: relaunchedAt - 5000 });
  assert.equal(stampedOld.event.pane_generation, 1);
  assert.deepEqual(stampedOld.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });
  assert.equal(stampedOld.event.reading.account, 'default-gpt');
  assert.equal(session.last_reading.account, 'other-gpt');
  assert.equal(session.last_reading.five_hour.used, 10);

  // Legacy raw spooled hook before relaunched_at is unproven -> model_evidence omitted.
  const legacyOld = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: otherRollout }, { spooled: true, spooledAt: relaunchedAt - 5000 });
  assert.equal(legacyOld.event.model_evidence, undefined);

  // Legacy raw spooled hook at/after relaunched_at with matching rollout is proven at gen 2.
  const legacyNew = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: otherRollout }, { spooled: true, spooledAt: relaunchedAt + 100 });
  assert.equal(legacyNew.event.pane_generation, 2);
  assert.deepEqual(legacyNew.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'other-gpt', generation: 2 });
});

test('protected submission boundary persists across restart and GET /submit/:id observes abort without hook', async t => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origBoundary = codexAdapter.submissionBoundary;
  const origOutcome = codexAdapter.submissionOutcome;
  const origOnTurnEnded = codexAdapter.onTurnEnded;

  let boundaryCalls = 0;
  let outcomeState = 'running';
  codexAdapter.submissionBoundary = async (session, text, id) => {
    boundaryCalls++;
    session.protected_submit = { id, state: 'running', text, model: session.model, generation: session.pane_generation || 1, offset: 42 };
  };
  codexAdapter.submissionOutcome = async (session) => {
    if (!session.protected_submit) return null;
    return { id: session.protected_submit.id, state: outcomeState };
  };

  let env2 = null;
  t.after(async () => {
    codexAdapter.submissionBoundary = origBoundary;
    codexAdapter.submissionOutcome = origOutcome;
    codexAdapter.onTurnEnded = origOnTurnEnded;
    if (env2) await closeHttpServer(env2.server);
    await env.close();
    await hub.close();
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  process.env.FAKE_SESSIONS = session.name;
  t.after(() => { delete process.env.FAKE_SESSIONS; });

  // 1. Submit with submit_id captures boundary and returns running submission.
  const sub = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'do work', submit_id: 'sub-1' }, hubHeader);
  assert.equal(sub.status, 200);
  assert.deepEqual(sub.body, { ok: true, submission: { id: 'sub-1', state: 'running' } });
  assert.equal(boundaryCalls, 1);
  assert.equal(session.protected_submit.id, 'sub-1');
  assert.equal(session.protected_submit.offset, 42);

  // Unknown submit ID returns 404.
  assert.equal((await api(env, 'GET', `/v1/sessions/${session.name}/submit/unknown-id`, undefined, hubHeader)).status, 404);
  const runningStatus = await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-1`, undefined, hubHeader);
  assert.equal(runningStatus.status, 200);
  assert.deepEqual(runningStatus.body, { submission: { id: 'sub-1', state: 'running' } });

  // Non-terminal onTurnEnded does NOT mark submission terminal.
  codexAdapter.onTurnEnded = async () => ({ submission: { id: 'sub-1', state: 'running' } });
  await env.instance.hook(session.name, { type: 'turn-ended' });
  assert.equal(session.accepted_submits['sub-1'].state, 'running');

  // 2. Restart machine service on the same stateDir.
  await closeHttpServer(env.instance.server);
  const listenPort = await port();
  env2 = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: listenPort });
  await env2.listen();
  const base2 = `http://127.0.0.1:${listenPort}`;
  const api2 = async (method, endpoint, body) => {
    const res = await fetch(`${base2}${endpoint}`, { method, headers: { 'content-type': 'application/json', ...hubHeader }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  // Duplicate submit after restart returns duplicate without re-typing.
  const dup = await api2('POST', `/v1/sessions/${session.name}/submit`, { text: 'do work', submit_id: 'sub-1' });
  assert.equal(dup.status, 200);
  assert.deepEqual(dup.body, { ok: true, duplicate: true, submission: { id: 'sub-1', state: 'running' } });
  assert.equal(boundaryCalls, 1);

  // Observe abort without hook via GET /submit/:id.
  outcomeState = 'aborted';
  const aborted = await api2('GET', `/v1/sessions/${session.name}/submit/sub-1`);
  assert.equal(aborted.status, 200);
  assert.deepEqual(aborted.body, { submission: { id: 'sub-1', state: 'aborted' } });
  assert.equal(env2.sessions[session.name].accepted_submits['sub-1'].state, 'aborted');
});

test('POST /v1/usage preserves quota_bucket and ordinary_allowed fields', async t => {
  const root = await temp();
  const env = await service(root, { pane: readyCodex });
  const codexAdapter = require('../../connectors/codex/machine');
  const origProbe = codexAdapter.usageProbe;
  t.after(async () => { codexAdapter.usageProbe = origProbe; await env.close(); });
  codexAdapter.usageProbe = async () => ({
    five_hour: { used: 25, resets_at: '2026-12-05T05:00:00.000Z' },
    week: { used: 10, resets_at: '2026-12-10T00:00:00.000Z' },
    quota_bucket: 'ordinary',
    ordinary_allowed: true,
  });
  const res = await api(env, 'POST', '/v1/usage', { account: 'default-gpt', cli: 'codex', dir: null }, hubHeader);
  assert.equal(res.status, 200);
  assert.equal(res.body.reading.quota_bucket, 'ordinary');
  assert.equal(res.body.reading.ordinary_allowed, true);
});

test('overlapping managed Send Now IDs reconcile independently and Enter-to-ack retry checks consumption', async t => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origBoundary = codexAdapter.submissionBoundary;
  const origOutcome = codexAdapter.submissionOutcome;
  const outcomes = new Map();
  let boundaryCount = 0;

  codexAdapter.submissionBoundary = async (session, text, id) => {
    boundaryCount++;
    session.protected_submit = { id, state: 'running', text, model: session.model, generation: session.pane_generation || 1, offset: boundaryCount * 10 };
  };
  codexAdapter.submissionOutcome = async (session) => {
    const id = session.protected_submit?.id;
    return id ? (outcomes.get(id) || { id, state: 'running' }) : null;
  };
  t.after(async () => {
    codexAdapter.submissionBoundary = origBoundary;
    codexAdapter.submissionOutcome = origOutcome;
    delete process.env.FAKE_SESSIONS;
    await env.close();
    await hub.close();
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  process.env.FAKE_SESSIONS = session.name;

  // 1. Overlapping Send Now IDs: sub-1 followed by sub-2 before sub-1 finishes
  assert.equal((await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'first', submit_id: 'sub-1' }, hubHeader)).status, 200);
  assert.equal((await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'second', submit_id: 'sub-2', mid_turn: true }, hubHeader)).status, 200);
  assert.equal(session.protected_submit.id, 'sub-2');
  assert.ok(session.protected_submits['sub-1']);
  assert.ok(session.protected_submits['sub-2']);

  // sub-1 completes/aborts even though protected_submit now points to sub-2
  outcomes.set('sub-1', { id: 'sub-1', state: 'done' });
  const get1 = await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-1`, undefined, hubHeader);
  assert.deepEqual(get1.body, { submission: { id: 'sub-1', state: 'done' } });
  assert.equal(session.accepted_submits['sub-1'].state, 'done');
  assert.equal(session.protected_submits['sub-1'], undefined);
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-2`, undefined, hubHeader)).body, { submission: { id: 'sub-2', state: 'running' } });

  // 2. Enter-to-ack gap retry: consumed intent is NOT retyped; merely prepared unapplied intent IS submitted
  session.accepted_submits['sub-consumed'] = { id: 'sub-consumed', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-consumed'] = { id: 'sub-consumed', state: 'running', offset: 99 };
  outcomes.set('sub-consumed', { id: 'sub-consumed', state: 'done' });
  const beforeConsumedCount = boundaryCount;
  const retryConsumed = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'already consumed', submit_id: 'sub-consumed' }, hubHeader);
  assert.equal(retryConsumed.status, 200);
  assert.deepEqual(retryConsumed.body, { ok: true, duplicate: true, submission: { id: 'sub-consumed', state: 'done' } });
  assert.equal(boundaryCount, beforeConsumedCount);

  session.accepted_submits['sub-unapplied'] = { id: 'sub-unapplied', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-unapplied'] = { id: 'sub-unapplied', state: 'running', offset: 100 };
  outcomes.set('sub-unapplied', { id: 'sub-unapplied', state: 'running' });
  const retryUnapplied = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'not yet sent', submit_id: 'sub-unapplied' }, hubHeader);
  assert.equal(retryUnapplied.status, 200);
  assert.equal(retryUnapplied.body.duplicate, undefined);
  assert.equal(boundaryCount, beforeConsumedCount + 1);
  assert.equal(session.accepted_submits['sub-unapplied'].accepted, true);

  // 3. Unbound boundary created_at (ISO string) advances past millisecond tie before Enter
  let enterTime = 0;
  let boundCreatedAt = '';
  const origTmux = env.instance.tmux.bind(env.instance);
  env.instance.tmux = (args, opts) => {
    if (args[0] === 'send-keys' && args.includes('Enter')) enterTime = Date.now();
    return origTmux(args, opts);
  };
  codexAdapter.submissionBoundary = async (s, text, id) => {
    boundCreatedAt = new Date(Date.now() + 200).toISOString();
    s.protected_submit = { id, state: 'running', text, unbound: true, created_at: boundCreatedAt };
  };
  const unboundRes = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'first turn unbound', submit_id: 'sub-unbound' }, hubHeader);
  assert.equal(unboundRes.status, 200);
  assert.ok(enterTime > Date.parse(boundCreatedAt), `expected Enter (${enterTime}) > created_at (${boundCreatedAt})`);

  // 4. Unaccepted intent returns 'pending' on GET /submit/:id until consumed or acknowledged; tmux Enter rejection retires it
  session.accepted_submits['sub-pending'] = { id: 'sub-pending', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-pending'] = { id: 'sub-pending', state: 'running', unbound: true, created_at: 1111 };
  outcomes.set('sub-pending', { id: 'sub-pending', state: 'running' });
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-pending`, undefined, hubHeader)).body, { submission: { id: 'sub-pending', state: 'pending' } });
  outcomes.set('sub-pending', { id: 'sub-pending', state: 'running', consumed: true });
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-pending`, undefined, hubHeader)).body, { submission: { id: 'sub-pending', state: 'running' } });
  assert.equal(session.accepted_submits['sub-pending'].accepted, true);

  // A failed Enter rolls back the protected boundary and retains the possible draft.
  env.instance.tmux = (args, opts) => (args[0] === 'send-keys' && args.includes('Enter')) ? { ok: false, status: 1, stdout: '', stderr: 'pane dead' } : origTmux(args, opts);
  codexAdapter.submissionBoundary = async (s, text, id) => {
    s.protected_submit = { id, state: 'running', text, unbound: true, created_at: Date.now() };
  };
  const rejectedEnter = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'enter fails', submit_id: 'sub-enter-fail' }, hubHeader);
  assert.equal(rejectedEnter.status, 409);
  assert.equal((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-enter-fail`, undefined, hubHeader)).body.submission.state, 'pending');
  env.instance.tmux = origTmux;

  // 5. Startup-hook-proven conversation binds all pending unbound boundaries, preserving individual times
  const origOnTurnEnded = codexAdapter.onTurnEnded;
  t.after(() => { codexAdapter.onTurnEnded = origOnTurnEnded; });
  delete session.codex_thread_id;
  delete session.source_transcript;
  session.protected_submits = {
    'ub-1': { id: 'ub-1', unbound: true, created_at: 2001 },
    'ub-2': { id: 'ub-2', unbound: true, created_at: 2002 },
  };
  session.protected_submit = { id: 'ub-2', unbound: true, created_at: 2002 };
  codexAdapter.onTurnEnded = async (s) => {
    s.codex_thread_id = 'thread-bound';
    s.source_transcript = '/tmp/rollout-bound.jsonl';
    return {};
  };
  await env.instance.hook(session.name, { type: 'turn-ended' });
  assert.equal(session.protected_submits['ub-1'].unbound, false);
  assert.equal(session.protected_submits['ub-1'].thread_id, 'thread-bound');
  assert.equal(session.protected_submits['ub-1'].transcript_path, '/tmp/rollout-bound.jsonl');
  assert.equal(session.protected_submits['ub-1'].created_at, 2001);
  assert.equal(session.protected_submits['ub-2'].unbound, false);
  assert.equal(session.protected_submits['ub-2'].thread_id, 'thread-bound');
  assert.equal(session.protected_submits['ub-2'].created_at, 2002);
});

test('a delayed old session write cannot roll back a durably ready protected switch', async t => {
  const machine = Object.create(MachineService.prototype);
  machine.sessionsPath = path.join(await temp(), 'sessions.json');
  const lead = { account: 'source', switches: { recover: { state: 'running' } } };
  machine.sessions = { 'wc-fixture-lead': lead };
  const rename = fs.rename;
  let first = true;
  let entered;
  let release;
  const firstRename = new Promise(resolve => { entered = resolve; });
  const allowRename = new Promise(resolve => { release = resolve; });
  t.mock.method(fs, 'rename', async (from, to) => {
    if (to === machine.sessionsPath && first) {
      first = false;
      entered();
      await allowRename;
    }
    return rename(from, to);
  });

  const before = machine.persistSessions();
  await firstRename;
  lead.account = 'destination';
  lead.switches.recover.state = 'done';
  const ready = machine.persistSessions();
  let timeout;
  try {
    await Promise.race([ready, new Promise(resolve => { timeout = setTimeout(resolve, 1000); })]);
  } finally {
    clearTimeout(timeout);
    release();
  }
  await Promise.all([before, ready]);
  const disk = JSON.parse(await fs.readFile(machine.sessionsPath, 'utf8'));
  assert.equal(disk['wc-fixture-lead'].account, 'destination');
  assert.equal(disk['wc-fixture-lead'].switches.recover.state, 'done');
});

test('mock synchronization gate reports rejected and missing callbacks with operation diagnostics', async () => {
  const rejectedGate = createMockGate('env.instance.stop', { timeoutMs: 500 });
  const failingOp = Promise.reject(new Error('stop exploded'));
  failingOp.catch(() => {});
  await assert.rejects(
    rejectedGate.waitForReady(failingOp),
    /env\.instance\.stop: operation rejected before invoking mocked callback: stop exploded/,
  );

  const settledGate = createMockGate('env.instance.createWorktree', { timeoutMs: 500 });
  await assert.rejects(
    settledGate.waitForReady(Promise.resolve({ status: 400 })),
    /env\.instance\.createWorktree: operation settled before invoking mocked callback/,
  );

  const missingGate = createMockGate('env.instance.missingCallback', { timeoutMs: 60 });
  await assert.rejects(
    missingGate.waitForReady(new Promise(() => {})),
    /env\.instance\.missingCallback: timed out waiting for mocked callback after 60ms/,
  );
});

test('machine service and hub fixture close disposes a held active HTTP request', async () => {
  const root = await temp();
  const env = await service(root);
  const hub = await hubServer(200, { delay: 10_000 });
  try {
    env.instance.sessions['wc-held-req-lead'] = { name: 'wc-held-req-lead', thread_id: 'held-req' };
    let stopArrived;
    const stopEntered = new Promise((resolve) => { stopArrived = resolve; });
    env.instance.stop = () => {
      stopArrived();
      return new Promise(() => {});
    };
    const heldServiceReq = fetch(`${env.base}/v1/archive`, {
      method: 'POST',
      headers: { ...hubHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ thread_id: 'held-req' }),
    }).catch((error) => error);
    const heldHubReq = fetch(`${hub.url}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ thread_id: 't', session: 'wc-t-lead', kind: 'idea' }),
    }).catch((error) => error);
    const deadline = Date.now() + 5000;
    await Promise.race([
      stopEntered,
      new Promise((_, reject) => setTimeout(() => reject(new Error('archive stop was not entered')), 5000)),
    ]);
    while (!hub.calls.some((c) => c.path.endsWith('/cards'))) {
      if (Date.now() >= deadline) throw new Error('hub /cards request was not received');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const start = Date.now();
    await env.close();
    await hub.close();
    assert.ok(Date.now() - start < 2000, 'close should not stall on held active requests');

    const [serviceOutcome, hubOutcome] = await Promise.all([heldServiceReq, heldHubReq]);
    assert.ok(serviceOutcome instanceof Error, 'held service request should be disposed on close');
    assert.ok(hubOutcome instanceof Error, 'held hub request should be disposed on close');
  } finally {
    await env.close().catch(() => {});
    await hub.close().catch(() => {});
  }
});

test('service fixture close stops listener before draining held startup and restores env', async () => {
  const root = await temp();
  const env = await service(root);
  const gate = createMockGate('env.instance.createWorktree');
  env.instance.createWorktree = () => gate.hold();
  let closePromise;
  try {
    const heldStart = fetch(`${env.base}/v1/sessions`, {
      method: 'POST',
      headers: { ...hubHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'lead', cli: 'claude', thread_id: 'held-start', token: 'alpha', project: 'project', project_dir: root }),
    }).catch((error) => error);
    await gate.waitForReady(heldStart);
    assert.ok(env.instance.startingNames.has('wc-held-start-lead'));

    closePromise = env.close();
    assert.equal(env.instance.server.listening, false, 'listener should stop accepting connections immediately on close');

    const statusOutcome = await fetch(`${env.base}/v1/status`, {
      headers: hubHeader,
      signal: AbortSignal.timeout(1000),
    }).catch((error) => error);
    assert.ok(statusOutcome instanceof Error, `expected connection error after close, got ${statusOutcome?.status}`);
    assert.notEqual(statusOutcome.name, 'TimeoutError', 'status check should fail with connection error rather than timing out');
    assert.equal(statusOutcome.cause?.code, 'ECONNREFUSED', `expected ECONNREFUSED after close, got ${statusOutcome.cause?.code || statusOutcome.message}`);

    let heldTimer;
    let heldOutcome;
    try {
      heldOutcome = await Promise.race([
        heldStart,
        new Promise((_, reject) => {
          heldTimer = setTimeout(() => reject(new Error('held start HTTP request did not settle on close')), 2000);
        }),
      ]);
    } finally {
      clearTimeout(heldTimer);
    }
    assert.ok(heldOutcome instanceof Error, 'held start HTTP request should be disposed on close');
    assert.ok(process.env.PATH.startsWith(`${env.fake.bin}:`), 'fake PATH should remain active until pending start drains');
  } finally {
    gate.abort(new Error('fixture intentionally aborts held start'));
    await (closePromise || env.close());
  }
  assert.equal(env.instance.startingNames.size, 0);
  assert.equal(process.env.PATH.startsWith(`${env.fake.bin}:`), false, 'fake PATH should be restored after close settles');
});

test('succession idle candidate gates input and emits attempt readiness', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url } });
  try {
    assert.equal((await api(env, 'GET', '/v1/status', undefined, hubHeader)).body.lead_succession, 1);
    const candidate = await start(env, { idle_start: true, restart_attempt: 'attempt-idle', brief: 'must not start' });
    const session = env.instance.sessions[candidate.name];
    assert.equal(session.pending_initial, '');
    assert.doesNotMatch(await log(env), /must not start/);
    await env.instance.checkReady(session);
    assert.equal(session.status, 'ready');
    const ready = hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'ready');
    assert.equal(ready.restart_attempt, 'attempt-idle');
    assert.equal(ready.idle_start, true);
    for (const endpoint of [`/v1/lead-input/${candidate.name}/enroll`, `/v1/sessions/${candidate.name}/submit`, `/v1/sessions/${candidate.name}/keys`]) {
      const body = endpoint.endsWith('enroll') ? { enrollment_id: 'enroll' } : endpoint.endsWith('keys') ? { keys: 'Enter' } : { text: 'hello' };
      const result = await api(env, 'POST', endpoint, body, hubHeader);
      assert.equal(result.status, 409);
      assert.equal(result.body.error, 'succession candidate not activated');
    }
    const activation = await api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action: 'activate', attempt_id: 'attempt-idle', thread_id: 't' }, hubHeader);
    assert.equal(activation.body.state, 'activated');
    assert.equal((await api(env, 'POST', `/v1/lead-input/${candidate.name}/enroll`, { enrollment_id: 'enroll' }, hubHeader)).status, 200);
    env.instance.liveTmux = () => new Set([candidate.name]);
    assert.equal((await api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action: 'abort', attempt_id: 'attempt-idle', thread_id: 't' }, hubHeader)).body.state, 'aborted');
    assert.equal((await api(env, 'POST', `/v1/sessions/${candidate.name}/keys`, { keys: 'Enter' }, hubHeader)).body.error, 'succession attempt aborted');
    for (const request of [{ idle_start: true }, { idle_start: true, restart_attempt: 'x', role: 'worker' }]) {
      const result = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'a', ...request }, hubHeader);
      assert.equal(result.status, 400);
    }
  } finally { await env.close(); await hub.close(); }
});

for (const admitted of [false, true]) {
  test(`confirmed Archive refuses succession activation ${admitted ? 'waiting on the session lock' : 'while a prior stop drains'}`, async () => {
    const env = fastDrain(await service(await temp()));
    const stopGate = createMockGate('restart stop draining');
    const activationGate = createMockGate('activation waiting on session ownership');
    let priorStop, activation, locked;
    try {
      const id = 'cf-succession-activation', attempt = 'candidate-activation';
      const original = await start(env, { thread_id: id, token: 'source-token' });
      const candidate = await start(env, { name: `wc-${id}-lead-2`, thread_id: id, token: 'candidate-token', idle_start: true, restart_attempt: attempt });
      const act = action => api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action, thread_id: id, attempt_id: attempt }, hubHeader);
      const finalize = env.instance.finalizeConfirmedStop.bind(env.instance);
      env.instance.finalizeConfirmedStop = async (session, options) => {
        if (session.name === original.name) await stopGate.hold();
        return finalize(session, options);
      };
      priorStop = api(env, 'POST', `/v1/sessions/${original.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
      await stopGate.waitForReady(Promise.race([priorStop, nap(1000)]));
      if (admitted) {
        locked = env.instance.withSessionLock(candidate.name, () => activationGate.hold());
        await activationGate.waitForReady(locked);
        activation = act('activate');
        const deadline = Date.now() + 2000;
        while (env.instance.archiveConfirmed.admissions.get(id)?.size !== 2 && Date.now() < deadline) await nap(10);
        assert.equal(env.instance.archiveConfirmed.admissions.get(id)?.size, 2, 'activation reached machine admission');
      }
      const waiting = await confirm(env, id, 'stop');
      assert.equal(waiting.status, 202);
      assert.equal(waiting.body.legacy_drained, false);
      const savedFence = JSON.parse(await fs.readFile(env.instance.archiveConfirmed.file, 'utf8'));
      assert.equal(savedFence.records[id].operation_id, waiting.body.operation_id);
      if (admitted) activationGate.release();
      else activation = act('activate');
      assert.equal((await activation).status, 409);
      assert.equal((await act('release')).status, 409);
      assert.equal((await act('status')).body.state, 'none');
      assert.equal(env.instance.sessions[candidate.name].succession_activated, undefined);
      assert.equal((await api(env, 'POST', `/v1/lead-input/${candidate.name}/enroll`, { enrollment_id: 'late-enrollment' }, hubHeader)).status, 409);
      stopGate.release();
      assert.equal((await priorStop).body.state, 'stopped');
      assert.equal((await settled(env, id)).body.legacy_drained, true);
    } finally {
      activationGate.release(); stopGate.release();
      await Promise.allSettled([locked, activation, priorStop]);
      await env.close();
    }
  });
}

for (const phase of ['without Archive', 'before paste', 'before Enter', 'after Enter']) {
  test(`confirmed Archive orders successor initialization ${phase}`, async () => {
    const env = fastDrain(await service(await temp(), { serviceOptions: { handoffSettleMs: 0, pasteLandTimeoutMs: 50, pasteStableMs: 0, pastePollMs: 0 } }));
    const inputGate = createMockGate('initialization receipt boundary');
    const stopGate = createMockGate('prior stop draining');
    const id = 'cf-initialize-held', attempt = 'attempt-init', submitId = 'init-id';
    const adapter = require('../../connectors').machine('claude');
    let pasted = false, enters = 0, submit, priorStop;
    const hooks = {
      leadInputBoundary: () => ({ file: 'fixture-log', offset: 0 }),
      leadInputTurn: () => ({ turn_state: 'ended', turn_id: null }),
      leadInputComposer: () => ({ focused: true, empty: !pasted, pasteIndicator: pasted }),
      leadInputEvidence: async () => {
        if (enters && phase === 'after Enter') await inputGate.hold();
        return enters ? { disposition: 'accepted', turn_state: 'active', turn_id: 'fixture-turn' } : { disposition: 'pending' };
      },
    };
    const originalHooks = Object.fromEntries(Object.keys(hooks).map(name => [name, adapter[name]]));
    Object.assign(adapter, hooks);
    try {
      const original = await start(env, { thread_id: id });
      const candidate = await start(env, { name: `wc-${id}-lead-2`, thread_id: id, idle_start: true, restart_attempt: attempt });
      const lead = env.instance.sessions[candidate.name];
      await env.instance.checkReady(lead);
      const activation = await api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action: 'activate', thread_id: id, attempt_id: attempt }, hubHeader);
      assert.equal(activation.body.state, 'activated');
      const url = `/v1/lead-input/${candidate.name}`;
      const enrolled = await api(env, 'POST', `${url}/enroll`, { enrollment_id: 'init-enrollment' }, hubHeader);
      assert.equal(enrolled.status, 200);
      const body = { id: submitId, text: 'Initialize replacement', kind: 'initialize', intent: 'ordinary',
        session_instance: enrolled.body.session_instance, pane_generation: enrolled.body.pane_generation, account: enrolled.body.account };
      const tmux = env.instance.tmux.bind(env.instance);
      env.instance.tmux = (args, options) => {
        if (args[0] === 'paste-buffer' && args.includes(candidate.name)) pasted = true;
        if (args[0] === 'send-keys' && args.includes(candidate.name) && args.at(-1) === 'Enter') enters++;
        return tmux(args, options);
      };
      if (phase !== 'without Archive') {
        const persist = env.instance.persistSessions.bind(env.instance);
        env.instance.persistSessions = async (...args) => {
          const result = await persist(...args);
          const receipt = lead.lead_input?.receipts?.[submitId];
          if ((phase === 'before paste' && receipt?.paste_possible && !pasted)
              || (phase === 'before Enter' && receipt?.enter_attempted && !enters)) await inputGate.hold();
          return result;
        };
        const finalize = env.instance.finalizeConfirmedStop.bind(env.instance);
        env.instance.finalizeConfirmedStop = async (session, options) => {
          if (session.name === original.name) await stopGate.hold();
          return finalize(session, options);
        };
        priorStop = api(env, 'POST', `/v1/sessions/${original.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
        await stopGate.waitForReady(priorStop);
      }
      const send = () => api(env, 'POST', `${url}/submit`, body, hubHeader);
      const read = () => api(env, 'GET', `${url}/receipts/${submitId}`, undefined, hubHeader);
      submit = send();
      if (phase !== 'without Archive') {
        await inputGate.waitForReady(submit);
        assert.equal(enters, phase === 'after Enter' ? 1 : 0);
        const waiting = await confirm(env, id);
        assert.equal(waiting.status, 202);
        assert.equal(waiting.body.legacy_drained, false);
        const durable = JSON.parse(await fs.readFile(env.instance.archiveConfirmed.file, 'utf8'));
        assert.equal(durable.records[id].operation_id, waiting.body.operation_id);
        inputGate.release();
      }
      const reply = await submit;
      const keys = (await log(env)).split('\n').filter(line => line.includes('send-keys') && line.includes(candidate.name) && line.endsWith('Enter'));
      assert.equal(reply.status, 200);
      if (phase === 'before paste' || phase === 'before Enter') {
        assert.equal(keys.length, 0);
        assert.equal(reply.body.turn_id, null);
        assert.equal(lead.lead_input.receipts[submitId].enter_attempted, false);
        assert.ok(!lead.turn_active);
        if (phase === 'before paste') {
          assert.equal(pasted, false);
          assert.equal(reply.body.disposition, 'unsent');
          assert.equal(reply.body.permanent, true);
          assert.equal(lead.lead_terminal.owned_draft, null);
        } else {
          assert.equal(pasted, true);
          assert.equal(reply.body.disposition, 'buffered');
          assert.equal(reply.body.reason, 'archive_before_enter');
          assert.equal(reply.body.permanent, false);
          assert.equal(lead.lead_terminal.owned_draft.receipt_id, submitId);
          assert.equal(lead.lead_terminal.owned_draft.possible_enter, false);
        }
        assert.equal((await send()).status, 409);
        assert.equal((await read()).body.disposition, reply.body.disposition);
      } else {
        assert.equal(keys.length, 1);
        assert.equal(reply.body.disposition, 'accepted');
        assert.equal(reply.body.turn_id, 'fixture-turn');
        const replay = await (phase === 'without Archive' ? send() : read());
        assert.equal(replay.body.disposition, 'accepted');
        assert.equal(replay.body.turn_id, reply.body.turn_id);
        assert.equal(enters, 1);
      }
      if (priorStop) {
        stopGate.release();
        assert.equal((await priorStop).body.state, 'stopped');
        assert.equal((await settled(env, id)).body.stopped, true);
        if (phase === 'before Enter') {
          const stopped = await read();
          assert.equal(stopped.body.disposition, 'unsent');
          assert.equal(stopped.body.reason, 'pane_stopped_unsubmitted');
        }
      }
    } finally {
      inputGate.release(); stopGate.release();
      await Promise.allSettled([submit, priorStop]);
      Object.assign(adapter, originalHooks);
      await env.close();
    }
  });
}

test('confirmed Archive fences a legacy restart input after its protected boundary', async () => {
  const env = fastDrain(await service(await temp()));
  const inputGate = createMockGate('legacy protected boundary');
  const stopGate = createMockGate('prior stop draining');
  const id = 'cf-legacy-restart-input', attempt = 'legacy-restart-input', submitId = 'restart-context';
  const adapter = require('../../connectors').machine('claude');
  const before = adapter.submissionBoundary;
  let submit, priorStop;
  adapter.submissionBoundary = async (session, _text, trackingId) => {
    assert.equal(trackingId, submitId);
    session.protected_submit = { id: trackingId, state: 'running' };
    await inputGate.hold();
  };
  try {
    const original = await start(env, { thread_id: id });
    const candidate = await start(env, { name: `wc-${id}-lead-2`, thread_id: id, idle_start: true, restart_attempt: attempt });
    const lead = env.instance.sessions[candidate.name];
    await env.instance.checkReady(lead);
    assert.equal((await api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action: 'activate', thread_id: id, attempt_id: attempt }, hubHeader)).body.state, 'activated');
    const finalize = env.instance.finalizeConfirmedStop.bind(env.instance);
    env.instance.finalizeConfirmedStop = async (session, options) => {
      if (session.name === original.name) await stopGate.hold();
      return finalize(session, options);
    };
    priorStop = api(env, 'POST', `/v1/sessions/${original.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
    await stopGate.waitForReady(priorStop);
    submit = api(env, 'POST', `/v1/sessions/${candidate.name}/submit`, { text: 'Resume the previous work', submit_id: submitId, restart_context: true }, hubHeader);
    await inputGate.waitForReady(submit);
    assert.equal((await confirm(env, id)).status, 202);
    inputGate.release();
    const refused = await submit;
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, 'thread is archiving');
    const wire = (await log(env)).split('\n');
    assert.ok(wire.some(line => line.includes('paste-buffer') && line.includes(candidate.name)));
    assert.ok(!wire.some(line => line.includes('send-keys') && line.includes(candidate.name) && line.endsWith('Enter')));
    assert.equal(lead.restart_submit, undefined);
    assert.equal(lead.accepted_submits[submitId], undefined);
  } finally {
    inputGate.release(); stopGate.release();
    await Promise.allSettled([submit, priorStop]);
    adapter.submissionBoundary = before;
    await env.close();
  }
});

for (const cli of ['claude', 'codex']) {
  for (const archive of [false, true]) {
    test(`ordinary legacy ${cli} submit ${archive ? 'held across the confirmed Archive fence' : 'sends and replays normally'}`, async () => {
      const env = fastDrain(await service(await temp(), { pane: cli === 'codex' ? readyCodex : readyClaude }));
      const inputGate = createMockGate('ordinary legacy input preparation');
      const stopGate = createMockGate('prior stop draining');
      const id = `cf-ordinary-${cli}`, submitId = 'ordinary-submit';
      const adapter = require('../../connectors').machine(cli);
      const priorCheck = adapter.submitCheck, priorOutcome = adapter.submissionOutcome;
      let submit, priorStop, pasted = 0, enters = 0;
      if (cli === 'codex') adapter.submissionOutcome = async () => ({ id: submitId, consumed: true });
      if (priorCheck) adapter.submitCheck = () => enters ? 'accepted' : 'pending-enter';
      try {
        const target = await start(env, { cli, thread_id: id });
        const lead = env.instance.sessions[target.name];
        lead.status = 'ready';
        lead.pending_initial = '';
        lead.turn_active = false;
        const url = `/v1/sessions/${target.name}/submit`;
        const read = () => api(env, 'GET', `${url}/${submitId}`, undefined, hubHeader);
        const send = () => api(env, 'POST', url, { text: 'Ordinary message', submit_id: submitId }, hubHeader);
        const tmux = env.instance.tmux.bind(env.instance);
        env.instance.tmux = (args, options) => {
          const result = tmux(args, options);
          if (result.ok && args[0] === 'paste-buffer' && args.includes(`=${target.name}:@1.%2`)) {
            pasted++;
            if (archive && cli === 'claude') void inputGate.hold();
          }
          if (result.ok && args[0] === 'send-keys' && args.includes(`=${target.name}:@1.%2`) && args.at(-1) === 'Enter') enters++;
          return result;
        };
        if (archive) {
          const blocker = await start(env, { thread_id: id, name: `wc-${id}-lead-2` });
          const stop = env.instance.finalizeConfirmedStop.bind(env.instance);
          env.instance.finalizeConfirmedStop = async (session, options) => {
            if (session.name === blocker.name) await stopGate.hold();
            return stop(session, options);
          };
          priorStop = api(env, 'POST', `/v1/sessions/${blocker.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
          await stopGate.waitForReady(priorStop);
          if (cli === 'claude') env.instance.pasteSettleMs = 1200;
          else {
            const save = env.instance.persistSessions.bind(env.instance);
            env.instance.persistSessions = async (...args) => {
              const result = await save(...args);
              if (lead.protected_submits?.[submitId] && enters === 0) await inputGate.hold();
              return result;
            };
          }
        }
        submit = send();
        if (archive) {
          await inputGate.waitForReady(submit);
          assert.equal(pasted, 1);
          assert.equal(enters, 0);
          const waiting = await confirm(env, id);
          assert.equal(waiting.status, 202);
          const durable = JSON.parse(await fs.readFile(env.instance.archiveConfirmed.file, 'utf8'));
          assert.equal(durable.records[id].operation_id, waiting.body.operation_id);
          if (cli === 'codex') assert.equal((await read()).body.submission.state, 'pending');
          inputGate.release();
        }
        const response = await submit;
        assert.equal(pasted, 1);
        if (archive) {
          assert.equal(response.status, 409, JSON.stringify(response));
          assert.equal(response.body.error, 'thread is archiving');
          assert.equal(enters, 0);
          assert.ok(!lead.turn_active);
          assert.equal(lead.accepted_submits?.[submitId], undefined);
          assert.equal(lead.protected_submits?.[submitId], undefined);
          assert.equal((await read()).body.submission.state, 'pending');
          assert.equal(lead.legacy_submit_attempts[0].text, 'Ordinary message');
        } else {
          assert.equal(response.status, 200, JSON.stringify(response));
          assert.equal(enters, 1);
          assert.equal(lead.turn_active, true);
          assert.equal((await send()).body.duplicate, true);
          assert.equal(enters, 1);
        }
      } finally {
        inputGate.release(); stopGate.release();
        await Promise.allSettled([submit, priorStop]);
        adapter.submitCheck = priorCheck;
        adapter.submissionOutcome = priorOutcome;
        await env.close();
      }
    });
  }
}

test('confirmed Archive orders managed tmux input without fencing the detached login pane', async () => {
  const env = fastDrain(await service(await temp()));
  const stopGate = createMockGate('prior stop draining');
  const threadId = 'cf-tmux-effects';
  const login = 'wc-login-detached';
  let priorStop;
  try {
    const target = await start(env, { thread_id: threadId });
    const blocker = await start(env, { thread_id: threadId, name: `wc-${threadId}-lead-2` });
    const stop = env.instance.finalizeConfirmedStop.bind(env.instance);
    env.instance.finalizeConfirmedStop = async (session, options) => {
      if (session.name === blocker.name) await stopGate.hold();
      return stop(session, options);
    };
    priorStop = api(env, 'POST', `/v1/sessions/${blocker.name}/restart`, { action: 'stop', thread_id: threadId }, hubHeader);
    await stopGate.waitForReady(priorStop);
    const tmux = args => env.instance.tmux(args);
    assert.equal(tmux(['send-keys', '-t', `=${target.name}:`, 'Left']).ok, true);
    assert.equal((await confirm(env, threadId)).status, 202);
    assert.equal(tmux(['send-keys', '-t', `=${target.name}:`, 'Enter']).stderr, 'thread is archiving');
    assert.equal(tmux(['paste-buffer', '-b', 'pending-input', '-t', target.name]).stderr, 'thread is archiving');
    assert.equal(tmux(['send-keys', '-t', login, 'Enter']).ok, true);
    const wire = await log(env);
    assert.match(wire, /send-keys.*cf-tmux-effects-lead.*Left\n/);
    assert.doesNotMatch(wire, /send-keys.*cf-tmux-effects-lead.*Enter\n|paste-buffer.*pending-input/);
    assert.match(wire, /send-keys.*wc-login-detached Enter\n/);
  } finally {
    stopGate.release();
    await Promise.allSettled([priorStop]);
    await env.close();
  }
});

test('a delayed Codex hook completes the sent receipt when Archive refuses the prepared duplicate text', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = fastDrain(await service(root, { pane: readyCodex, config: { hub_url: hub.url } }));
  const prepared = createMockGate('prepared Codex boundary on disk');
  const waitingHook = createMockGate('earlier hook arrived');
  const drainingStop = createMockGate('prior stop draining');
  const id = 'cf-codex-prepared-hook', threadId = 'codex-thread', message = 'Continue.';
  let submit, priorStop, callback;
  try {
    const target = await start(env, { thread_id: id, cli: 'codex', idle_start: false });
    const lead = env.instance.sessions[target.name];
    lead.pending_initial = '';
    lead.status = 'ready';
    lead.turn_active = false;
    const rollout = path.join(root, 'prior-rollout.jsonl');
    const line = payload => `${JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload })}\n`;
    await fs.writeFile(rollout, `${JSON.stringify({ type: 'session_meta', payload: { id: threadId } })}\n`);
    lead.codex_thread_id = threadId;
    lead.source_transcript = rollout;
    const url = `/v1/sessions/${target.name}/submit`;
    const send = submitId => api(env, 'POST', url, { text: message, submit_id: submitId }, hubHeader);
    const read = submitId => api(env, 'GET', `${url}/${submitId}`, undefined, hubHeader);
    const enters = async () => (await log(env)).split('\n').filter(line => {
      const [tool, command, flag, pane, key, ...rest] = line.split(' ');
      return tool === 'tmux' && command === 'send-keys' && flag === '-t' && key === 'Enter' && rest.length === 0
        && (pane === target.name || pane.startsWith(`=${target.name}:`));
    }).length;
    const initialEnters = await enters();
    assert.equal((await send('first')).status, 200);
    assert.equal(await enters(), initialEnters + 1);
    const blocker = await start(env, { thread_id: id, name: `${target.name}-2` });
    const stop = env.instance.finalizeConfirmedStop.bind(env.instance);
    env.instance.finalizeConfirmedStop = async (session, options) => {
      if (session.name === blocker.name) await drainingStop.hold();
      return stop(session, options);
    };
    priorStop = api(env, 'POST', `/v1/sessions/${blocker.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
    await drainingStop.waitForReady(priorStop);
    const persist = env.instance.persistSessions.bind(env.instance);
    env.instance.persistSessions = async (...args) => {
      const result = await persist(...args);
      if (lead.protected_submits?.second) await prepared.hold();
      return result;
    };
    submit = send('second');
    await prepared.waitForReady(submit);
    const archive = await confirm(env, id);
    assert.equal(archive.status, 202);
    const durable = JSON.parse(await fs.readFile(env.instance.archiveConfirmed.file, 'utf8'));
    assert.equal(durable.records[id].operation_id, archive.body.operation_id);
    await fs.appendFile(rollout, line({ type: 'task_started', turn_id: 'first-turn' })
      + line({ type: 'user_message', message }) + line({ type: 'task_complete', turn_id: 'first-turn' }));
    const hookLock = env.instance.withHookLock.bind(env.instance);
    env.instance.withHookLock = (name, fn) => {
      if (name === target.name) void waitingHook.hold();
      return hookLock(name, fn);
    };
    callback = api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', 'thread-id': threadId }, { 'x-wheelchair-session-token': 'alpha' });
    await waitingHook.waitForReady(callback);
    assert.deepEqual(await read('second'), { status: 200, body: { submission: { id: 'second', state: 'pending' } } });
    assert.equal(await enters(), initialEnters + 1);
    prepared.release();
    assert.equal((await submit).status, 409);
    assert.ok([200, 202].includes((await callback).status));
    const completions = hub.calls.filter(call => call.path.endsWith('/events')).map(call => JSON.parse(call.body).submission).filter(Boolean);
    assert.deepEqual(completions, [{ id: 'first', state: 'done' }]);
    assert.equal(lead.accepted_submits.first.state, 'done');
    const second = { id: 'second', state: 'pending', session_instance: lead.session_instance, pane_generation: lead.pane_generation };
    assert.deepEqual(await read('second'), { status: 200, body: { submission: second } });
    assert.equal(lead.protected_submits.second, undefined);
    const sessions = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'));
    const draft = sessions[target.name].legacy_submit_attempts.find(attempt => attempt.id === 'second');
    assert.deepEqual({ id: draft.id, state: draft.state, session_instance: draft.session_instance, pane_generation: draft.pane_generation, text: draft.text }, { ...second, text: message });
    assert.equal(await enters(), initialEnters + 1);
  } finally {
    prepared.release(); waitingHook.release(); drainingStop.release();
    await Promise.allSettled([submit, priorStop, callback]);
    await env.close();
    await hub.close();
  }
});

test('succession fence and terminal abort survive repeated requests', async () => {
  const env = await service(await temp());
  try {
    const started = await start(env, { brief: 'ordinary first turn' });
    assert.match(await log(env), /ordinary first turn/);
    const session = env.instance.sessions[started.name];
    session.status = 'ready'; session.pending_initial = ''; session.turn_active = true;
    const action = (action, attempt_id = 'a') => api(env, 'POST', `/v1/sessions/${started.name}/succession`, { action, attempt_id, thread_id: 't' }, hubHeader);
    assert.equal((await action('fence')).body.state, 'busy');
    assert.equal((await action('status')).body.state, 'none');
    session.turn_active = false;
    assert.equal((await api(env, 'POST', `/v1/lead-input/${started.name}/enroll`, { enrollment_id: 'fence-enroll' }, hubHeader)).status, 200);
    session.lead_input.receipts.unsettled = { disposition: 'pending' };
    assert.equal((await action('fence')).body.state, 'busy');
    assert.equal((await action('status')).body.state, 'none');
    delete session.lead_input.receipts.unsettled;
    const fenced = await action('fence');
    assert.equal(fenced.body.state, 'fenced');
    const submit = { id: 'after-fence', text: 'hello', kind: 'user', intent: 'ordinary', account: session.account, pane_generation: 1, session_instance: session.session_instance };
    assert.equal((await api(env, 'POST', `/v1/lead-input/${started.name}/submit`, submit, hubHeader)).body.error, 'succession fence');
    assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/switch`, {}, hubHeader)).body.error, 'succession fence');
    session.status = 'starting';
    assert.equal((await api(env, 'POST', `/v1/managed-turns/${started.name}/submit`, { text: 'hello', submit_id: 'managed' }, hubHeader)).body.error, 'succession fence');
    session.status = 'ready';
    assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/compact`, {}, hubHeader)).body.error, 'succession fence');
    assert.equal((await api(env, 'POST', `/v1/lead-input/${started.name}/consultation`, { request_id: 'consult', text: 'hello', deadline: Date.now() + 5000, pane_generation: 1, session_instance: session.session_instance }, hubHeader)).body.error, 'succession fence');
    assert.equal(fenced.body.cards_pending, 0);
    assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/submit`, { text: 'hello' }, hubHeader)).body.error, 'succession fence');
    assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/keys`, { keys: 'Enter' }, hubHeader)).body.error, 'succession fence');
    for (const keys of ['C-m', 'KP_Enter', 'C-j']) assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/keys`, { keys }, hubHeader)).body.error, 'succession fence');
    assert.equal((await action('release')).body.state, 'released');
    assert.equal((await action('release')).body.state, 'released');
    assert.equal((await action('fence')).status, 409);
    assert.equal((await action('release', 'released-first')).body.state, 'released');
    assert.equal((await action('fence', 'released-first')).status, 409);
    assert.equal((await action('fence', 'abort-fenced')).body.state, 'fenced');
    assert.equal((await action('abort', 'abort-fenced')).body.state, 'aborted');
    assert.equal((await action('release', 'abort-fenced')).body.state, 'aborted');
    assert.doesNotThrow(() => env.instance.assertSuccessionInput(session));
    assert.equal((await action('abort', 'b')).body.state, 'aborted');
    assert.equal((await action('fence', 'b')).body.error, 'succession attempt aborted');
    assert.equal((await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'a', name: 'wc-t-lead-2', idle_start: true, restart_attempt: 'b' }, hubHeader)).body.error, 'succession attempt aborted');
    assert.doesNotMatch(await log(env), /new-session -d -s wc-t-lead-2/);
  } finally { await env.close(); }
});

test('background card delivery times out despite a streaming partial response', async () => {
  const root = await temp();
  const hub = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.write('{');
      const timer = setInterval(() => response.write(' '), 100);
      response.once('close', () => clearInterval(timer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  try {
    const queued = await env.instance.spool('cards', { kind: 'message', session: 'wc-t-lead', thread_id: 't' });
    const before = Date.now();
    await env.instance.drainSpool('cards');
    assert.ok(Date.now() - before < 7000);
    assert.ok(await fs.stat(queued.file), 'unacknowledged card remains durable');
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('spool schedules other threads and legacy files while preserving a stalled thread order', async () => {
  const root = await temp();
  const gate = createMockGate('partial card');
  const calls = [];
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const card = JSON.parse(body); calls.push(card);
      if (card.text === 'a1') {
        response.writeHead(200, { 'content-type': 'application/json' }); response.write('{');
        gate.hold().then(() => response.end('}'));
      } else { response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); }
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  try {
    await env.instance.spool('cards', { kind: 'message', thread_id: 'a', text: 'a1' });
    await env.instance.spool('cards', { kind: 'message', thread_id: 'a', text: 'a2' });
    await env.instance.spool('cards', { kind: 'message', text: 'legacy' });
    await env.instance.spool('cards', { kind: 'message', thread_id: 'b', text: 'b1' });
    const draining = env.instance.drainSpool('cards');
    await gate.waitForReady(draining);
    const deadline = Date.now() + 3000;
    while ((!calls.some(c => c.text === 'b1') || !calls.some(c => c.text === 'legacy')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(calls.some(c => c.text === 'b1'));
    assert.ok(calls.some(c => c.text === 'legacy'));
    assert.ok(!calls.some(c => c.text === 'a2'));
    gate.release(); await draining;
    assert.deepEqual(calls.filter(c => c.thread_id === 'a').map(c => c.text), ['a1', 'a2']);
  } finally { gate.release(); await env.close(); await closeHttpServer(hub); }
});

test('direct card admission isolates threads and refuses a synchronous card behind its own head', async () => {
  const root = await temp(); const gate = createMockGate('thread a card');
  const directGate = createMockGate('direct thread a card');
  const calls = [];
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const card = JSON.parse(body); calls.push(card);
      const reply = () => { response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); };
      if (card.text === 'a1') gate.hold().then(reply);
      else if (card.text === 'a3') directGate.hold().then(reply);
      else reply();
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  try {
    await start(env, { thread_id: 'a', token: 'a-token' });
    await start(env, { thread_id: 'b', token: 'b-token' });
    const first = await env.instance.spool('cards', { kind: 'message', thread_id: 'a', session: 'wc-a-lead', text: 'a1' });
    const draining = env.instance.drainSpool('cards'); await gate.waitForReady(draining);
    const other = await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('b-token'));
    assert.equal(other.status, 200);
    const refused = await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('a-token'));
    assert.equal(refused.status, 503);
    const queued = await api(env, 'POST', '/v1/agent/cards', { kind: 'message', text: 'a2' }, agentHeader('a-token'));
    assert.equal(queued.status, 202);
    assert.ok(!calls.some(c => c.text === 'a2'));
    gate.release(); await draining;
    const deadline = Date.now() + 3000;
    while (!calls.some(c => c.text === 'a2') && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(calls.filter(c => c.text === 'a1').map(c => c.delivery_id), [first.payload.delivery_id]);
    assert.deepEqual(calls.filter(c => c.text === 'a1' || c.text === 'a2').map(c => c.text), ['a1', 'a2']);
    const direct = api(env, 'POST', '/v1/agent/cards', { kind: 'message', text: 'a3' }, agentHeader('a-token'));
    await directGate.waitForReady(direct);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('a-token'))).status, 503);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('b-token'))).status, 200);
    directGate.release(); assert.equal((await direct).status, 200);
  } finally { gate.release(); directGate.release(); await env.close(); await closeHttpServer(hub); }
});

test('succession fence counts an unacknowledged in-flight card and excludes another session', async () => {
  const root = await temp();
  const gate = createMockGate('card relay');
  const hub = await hubServer(200, { cardGate: gate });
  const env = await service(root, { config: { hub_url: hub.url } });
  try {
    const started = await start(env, { brief: '' });
    const session = env.instance.sessions[started.name];
    session.status = 'ready'; session.pending_initial = ''; session.turn_active = false;
    const request = { action: 'fence', attempt_id: 'cards', thread_id: 't' };
    const first = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
    assert.equal(first.body.cards_pending, 0);
    // Post after the fence is recorded, while a hub response is held.
    const posting = api(env, 'POST', '/v1/agent/cards', { kind: 'message', to: 'wc-t-worker', text: 'hello' }, agentHeader('alpha'));
    await gate.waitForReady(posting);
    await env.instance.spool('cards', { kind: 'message', session: 'wc-t-worker', thread_id: 't' });
    const pending = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
    assert.ok(pending.body.cards_pending >= 1);
    gate.release();
    await posting;
    const deadline = Date.now() + 5000;
    let again;
    do {
      again = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
      if (!again.body.cards_pending) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < deadline);
    assert.equal(again.body.cards_pending, 0);
    await env.instance.drainSpool('cards');
    await env.instance.drainSpool('cards');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).filter(file => file.endsWith('.json')).length, 0);
    hub.setStatus(503);
    const spooled = await env.instance.spool('cards', { kind: 'message', session: started.name, thread_id: 't' });
    await env.instance.drainSpool('cards');
    await env.instance.drainSpool('cards');
    assert.ok(hub.calls.some(call => call.status === 503 && JSON.parse(call.body).delivery_id === spooled.payload.delivery_id));
    const outage = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
    assert.ok(outage.body.cards_pending >= 1);
    hub.setStatus(200);
    const recoveryDeadline = Date.now() + 5000;
    do {
      again = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
      if (!again.body.cards_pending) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < recoveryDeadline);
    assert.equal(again.body.cards_pending, 0);
  } finally { gate.release(); await env.close(); await hub.close(); }
});

test('succession decisions survive closing and reopening the machine service', async () => {
  const root = await temp();
  let env = await service(root);
  try {
    const predecessor = await start(env, { name: 'wc-t-lead' });
    const candidate = await start(env, { name: 'wc-t-lead-2', idle_start: true, restart_attempt: 'takeover' });
    const outgoing = env.instance.sessions[predecessor.name];
    outgoing.status = 'ready'; outgoing.pending_initial = ''; outgoing.turn_active = false;
    const action = (name, action, attempt_id) => api(env, 'POST', `/v1/sessions/${name}/succession`, { action, thread_id: 't', attempt_id }, hubHeader);
    assert.equal((await action(predecessor.name, 'fence', 'takeover')).body.state, 'fenced');
    assert.equal((await action(candidate.name, 'activate', 'takeover')).body.state, 'activated');
    assert.equal((await action('wc-t-lead-3', 'abort', 'aborted')).body.state, 'aborted');
    await env.close();
    env = await service(root);
    assert.equal((await action(predecessor.name, 'status', 'takeover')).body.state, 'fenced');
    assert.equal((await action(candidate.name, 'status', 'takeover')).body.state, 'activated');
    assert.equal((await action('wc-t-lead-3', 'status', 'aborted')).body.state, 'aborted');
  } finally { await env.close(); }
});

test('aborted idle start kills a pane that becomes ready late without emitting ready', async () => {
  const hub = await hubServer();
  const env = await service(await temp(), { pane: 'booting', config: { hub_url: hub.url } });
  try {
    const started = await start(env, { idle_start: true, restart_attempt: 'late-ready' });
    const session = env.instance.sessions[started.name];
    env.instance.liveTmux = () => new Set();
    const aborted = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, { action: 'abort', thread_id: 't', attempt_id: 'late-ready' }, hubHeader);
    assert.equal(aborted.body.state, 'aborted');
    await write(env.fake.pane, readyClaude);
    await env.instance.checkReady(session);
    assert.match(await log(env), /kill-session -t =wc-t-lead/);
    assert.equal(hub.calls.map(call => JSON.parse(call.body)).some(event => event.type === 'ready'), false);
  } finally { await env.close(); await hub.close(); }
});

test('archive cancels a dispatched but unregistered gated launch before removing checkout', async () => {
  const root = await temp();
  const env = await service(root);
  const gate = createMockGate('prepare gated launch');
  try {
    const original = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await gate.hold(); return original(...args); };
    env.instance.liveTmux = () => new Set();
    const name = 'wc-t-lead-2', attempt = 'archive-launch';
    const worktree = path.join(root, 'worktree');
    await fs.mkdir(worktree, { recursive: true });
    const launch = api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'alpha', name, worktree, idle_start: true, restart_attempt: attempt }, hubHeader);
    await gate.waitForReady(launch);
    const body = { thread_id: 't', cancel_attempts: [{ name, restart_attempt: attempt }] };
    const pending = await api(env, 'POST', '/v1/archive', body, hubHeader);
    assert.equal(pending.body.pending, true);
    gate.release();
    assert.equal((await launch).status, 409);
    assert.equal(env.instance.sessions[name], undefined);
    const retry = await api(env, 'POST', '/v1/archive', body, hubHeader);
    assert.notEqual(retry.body.pending, true);
    assert.equal((await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'alpha', name, worktree, idle_start: true, restart_attempt: attempt }, hubHeader)).status, 409);
  } finally { gate.release(); await env.close(); }
});

test('limit hooks remain deliverable for fenced and idle-start leads', async () => {
  const hub = await hubServer();
  const env = await service(await temp(), { config: { hub_url: hub.url } });
  try {
    const predecessor = await start(env, { name: 'wc-t-lead' });
    const candidate = await start(env, { name: 'wc-t-lead-2', idle_start: true, restart_attempt: 'limit' });
    const session = env.instance.sessions[predecessor.name];
    session.status = 'ready'; session.pending_initial = ''; session.turn_active = false;
    const fenced = await api(env, 'POST', `/v1/sessions/${predecessor.name}/succession`, { action: 'fence', thread_id: 't', attempt_id: 'limit' }, hubHeader);
    assert.equal(fenced.body.state, 'fenced');
    for (const name of [predecessor.name, candidate.name]) {
      await env.instance.hook(name, { type: 'limit-hit', error: 'rate limited' });
      assert.ok(hub.calls.map(call => JSON.parse(call.body)).some(event => event.session === name && event.type === 'limit-hit'));
    }
  } finally { await env.close(); await hub.close(); }
});

test('Codex idle start emits attempt readiness without a role turn', async () => {
  const hub = await hubServer();
  const env = await service(await temp(), { pane: readyCodex, config: { hub_url: hub.url } });
  try {
    const candidate = await start(env, { cli: 'codex', idle_start: true, restart_attempt: 'codex-idle', brief: 'do not submit' });
    const session = env.instance.sessions[candidate.name];
    await env.instance.checkReady(session);
    assert.equal(session.status, 'ready');
    assert.equal(session.pending_initial, '');
    assert.doesNotMatch(await log(env), /do not submit/);
    const ready = hub.calls.map(call => JSON.parse(call.body)).find(event => event.type === 'ready');
    assert.equal(ready.restart_attempt, 'codex-idle');
    assert.equal(ready.idle_start, true);
  } finally { await env.close(); await hub.close(); }
});

test('kept transcript tail proofs read only appended bytes and reject revisions', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'range.jsonl');
    const prefix = '{"value":"' + 'x'.repeat(100000) + '"}\n'; const suffix = '{"value":"é"}\n';
    await write(source, prefix); await env.instance.copyTranscript(session, source); session.source_transcript = source;
    const route = `/v1/sessions/${session.name}/transcript`; const get = async q => (await api(env, 'GET', route + q, undefined, hubHeader)).body;
    const first = await get(''); assert.equal(first.start, undefined); assert.equal(first.data, prefix);
    const proof = value => encodeURIComponent(`${value.gen}:${value.end}`);
    let bytes = 0; const open = fs.open;
    fs.open = async (file, ...args) => { const handle = await open(file, ...args); if (file === session.transcript_path) { const read = handle.read.bind(handle); handle.read = async (...params) => { const result = await read(...params); bytes += result.bytesRead; return result; }; } return handle; };
    try {
      const unchanged = await get(`?tail=1&offset=${first.end}&known=${proof(first)}`); assert.deepEqual(unchanged, { unchanged: true, gen: first.gen, end: first.end }); assert.equal(bytes, 0);
      await fs.appendFile(source, suffix); const tail = await get(`?tail=1&offset=${first.end}&known=${proof(first)}`);
      assert.equal(tail.start, first.end); assert.equal(tail.data, suffix); assert.equal(bytes, Buffer.byteLength(suffix)); assert.equal(tail.gen, first.gen);
      bytes = 0; const legacy = await get(`?offset=${first.end}`); assert.equal(legacy.data, suffix); assert.equal(bytes, Buffer.byteLength(prefix + suffix));
      await fs.truncate(session.transcript_path, 0); await fs.appendFile(session.transcript_path, '{"changed":true}\n' + prefix + suffix);
      bytes = 0; const reset = await get(`?tail=1&offset=${tail.end}&known=${proof(tail)}`); assert.equal(reset.start, 0); assert.notEqual(reset.gen, tail.gen); assert.equal(bytes, reset.end);
      const mismatch = await get(`?tail=1&offset=3&known=${encodeURIComponent(`${reset.gen}:1`)}`); assert.equal(mismatch.start, 0); assert.equal(mismatch.data, reset.data);
      const unissued = await get(`?tail=1&offset=3&known=${encodeURIComponent(`${reset.gen}:3`)}`);
      assert.equal(unissued.start, 0);
      assert.equal(unissued.data, reset.data);
      env.instance.transcriptProofs.clear(); const restart = await get(`?tail=1&offset=${reset.end}&known=${proof(reset)}`); assert.equal(restart.start, 0); assert.notEqual(restart.gen, reset.gen);
      await fs.unlink(session.transcript_path); await write(session.transcript_path, prefix + suffix);
      const recreated = await get(`?tail=1&offset=${restart.end}&known=${proof(restart)}`); assert.equal(recreated.start, 0); assert.notEqual(recreated.gen, restart.gen);
      await fs.appendFile(session.transcript_path, '{"partial":');
      const complete = await env.instance.readTranscript(session.transcript_path, 0, null, true);
      assert.equal(complete.data, prefix + suffix);
      assert.equal(complete.end, Buffer.byteLength(prefix + suffix));
    } finally { fs.open = open; }
  } finally { await env.close(); }
});
test('gallery relay is synchronous, lead-only and never spooled', async () => {
  const hub = await hubServer(200, { answer: { version_id: 'v1', error: 'refused by hub' } }); const env = await service(await temp(), { config: { hub_url: hub.url } });
  try {
    const lead = await start(env); await start(env, { role: 'worker', token: 'worker-token' }); await start(env, { role: 'designer', token: 'designer-token' });
    const post = token => api(env, 'POST', '/v1/agent/gallery', { op: 'publish', result_id: 'r1' }, agentHeader(token));
    assert.deepEqual(await post('alpha'), { status: 200, body: { version_id: 'v1', error: 'refused by hub' } });
    const call = hub.calls.find(c => c.path === '/api/machine/gallery'); assert.deepEqual(JSON.parse(call.body), { session: lead.name, thread_id: 't', op: 'publish', result_id: 'r1' });
    const lastBody = () => JSON.parse(hub.calls.filter(c => c.path === '/api/machine/gallery').at(-1).body);
    await api(env, 'POST', '/v1/agent/gallery', { op: 'publish', result_id: 'r2', caption: 'Phone', reply_to: 'u-1', notes: { two: 'Bigger' }, bogus: 1 }, agentHeader('alpha'));
    assert.deepEqual(lastBody(), { session: lead.name, thread_id: 't', op: 'publish', result_id: 'r2', caption: 'Phone', reply_to: 'u-1', notes: { two: 'Bigger' } });
    await api(env, 'POST', '/v1/agent/gallery', { op: 'agree', question_id: 'q', decision: 'D6', message_id: 'u-2', session: 'forged' }, agentHeader('alpha'));
    assert.deepEqual(lastBody(), { session: lead.name, thread_id: 't', op: 'agree', question_id: 'q', decision: 'D6', message_id: 'u-2' });
    await api(env, 'POST', '/v1/agent/gallery', { op: 'restore-agreed', question_id: 'q' }, agentHeader('alpha'));
    assert.deepEqual(lastBody(), { session: lead.name, thread_id: 't', op: 'restore-agreed', question_id: 'q' });
    await api(env, 'POST', '/v1/agent/gallery', { op: 'restore-baseline', version_id: 'gv-1', group_id: 'ga-1', bogus: 1 }, agentHeader('alpha'));
    assert.deepEqual(lastBody(), { session: lead.name, thread_id: 't', op: 'restore-baseline', version_id: 'gv-1', group_id: 'ga-1' });
    const count = hub.calls.length; for (const token of ['worker-token', 'designer-token']) assert.equal((await post(token)).status, 403); assert.equal(hub.calls.length, count);
    hub.setStatus(422); assert.deepEqual(await post('alpha'), { status: 422, body: { version_id: 'v1', error: 'refused by hub' } }); hub.setStatus(500); assert.equal((await post('alpha')).status, 503); await hub.close(); assert.equal((await post('alpha')).status, 503);
    async function files(dir) { const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []); return (await Promise.all(entries.map(entry => entry.isDirectory() ? files(path.join(dir, entry.name)) : [entry.name]))).flat(); }
    assert.deepEqual(await files(path.join(env.state, 'spool')), []);
  } finally { await env.close(); await hub.close().catch(() => {}); }
});

// ---- Confirmed Archive: durable fence, stop evidence, custody, handoff drain and reopen ----
const confirm = (env, id, step = 'stop', extra = {}) => api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step, ...extra }, hubHeader);
const settled = async (env, id, extra = {}, tries = 60) => {
  let last;
  for (let i = 0; i < tries; i++) { last = await confirm(env, id, 'stop', extra); if (last.body.stopped) return last; await new Promise(resolve => setTimeout(resolve, 50)); }
  return last;
};
// Preserve is only accepted once a stop has durably confirmed stopped sessions and a drained legacy archive.
const release = async (env, id, extra = {}, tries = 60) => { const stopped = await settled(env, id, extra, tries); assert.equal(stopped.body.stopped, true, JSON.stringify(stopped.body)); return confirm(env, id, 'preserve', extra); };
const fastDrain = env => { env.instance.archiveConfirmed.drainWaitMs = 40; return env; };
async function restartOf(env) {
  const restarted = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() }); await restarted.init();
  restarted.archiveConfirmed.drainWaitMs = 40;
  return restarted;
}

test('confirmed archive: status capability, stop observes only, preserve is a monotonic exact release', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    assert.equal((await api(env, 'GET', '/v1/status', undefined, hubHeader)).body.archive_confirmed_protocol, 1);
    const id = 'cf-a'; const { repo, worktree } = await startedWorktree(env, root, id);
    await write(path.join(worktree, 'dirty.txt'), 'unsaved');
    const upload = path.join(env.state, 'uploads', id, '1-a.txt'); await write(upload, 'kept bytes');
    const first = await confirm(env, id, 'stop'); assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.deepEqual(Object.keys(first.body).sort(), ['attention', 'complete', 'incarnation', 'kept_files', 'legacy_drained', 'operation_id', 'pending', 'protocol', 'revision', 'stopped', 'stopped_sessions', 'thread_id', 'worktrees']);
    assert.equal(first.body.protocol, 1); assert.equal(first.body.legacy_drained, true); assert.equal(first.body.stopped, true); assert.equal(first.body.complete, false);
    assert.deepEqual(first.body.stopped_sessions, [`wc-${id}-lead`]); assert.deepEqual(first.body.worktrees, []);
    // Stop observes only: checkout, uploads and the session record are untouched.
    assert.equal(await fs.readFile(path.join(worktree, 'dirty.txt'), 'utf8'), 'unsaved'); assert.equal(await fs.readFile(upload, 'utf8'), 'kept bytes');
    assert.ok(env.instance.sessions[`wc-${id}-lead`]);
    const replay = await confirm(env, id, 'stop'); assert.deepEqual(replay.body, first.body);
    assert.equal((await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-2', incarnation: 'inc-1', step: 'stop' }, hubHeader)).status, 409);
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader)).status, 409);
    assert.equal((await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'bogus' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'stop' })).status, 401);
    const done = await confirm(env, id, 'preserve', { keep: ['1-a.txt'] }); assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.complete, true); assert.deepEqual(done.body.pending, []); assert.deepEqual(done.body.attention, []); assert.deepEqual(done.body.kept_files, ['1-a.txt']);
    const head = git(['-C', repo, 'rev-parse', `wc/${id}`]).stdout.trim();
    assert.deepEqual(done.body.worktrees, [{ worktree, removed: true, commit: head }]);
    assert.match(git(['-C', repo, 'log', '-1', '--format=%s', `wc/${id}`]).stdout, /^WIP: archived\n$/);
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    assert.equal(await fs.readFile(path.join(env.state, 'kept', id, '1-a.txt'), 'utf8'), 'kept bytes'); await assert.rejects(fs.stat(upload), { code: 'ENOENT' });
    assert.equal(env.instance.sessions[`wc-${id}-lead`], undefined); assert.equal(env.instance.archivedThreads.has(id), true);
    // A later stop never un-releases a finished operation.
    assert.deepEqual((await confirm(env, id, 'stop')).body, done.body);
  } finally { await env.close(); }
});

test('confirmed archive drains an admitted legacy handler, refuses a later one, and inspects custody when the legacy call left no marker', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-legacy'; const { worktree } = await startedWorktree(env, root, id);
    const gate = createMockGate('thread lock'); const held = env.instance.withThreadLock(id, () => gate.hold()); await gate.waitForReady(held);
    const unlock = setTimeout(() => gate.release(), 4000); unlock.unref(); // a regression fails the assertions instead of hanging the suite
    // Admitted before the fence, parked behind the lock: it has written no marker yet.
    const legacy = api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    await new Promise(resolve => setTimeout(resolve, 80));
    const early = await confirm(env, id, 'stop'); assert.equal(early.status, 202);
    assert.equal(early.body.legacy_drained, false); assert.equal(early.body.stopped, false); assert.ok(early.body.pending.some(p => p.code === 'legacy_archive_running'), JSON.stringify(early.body));
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader)).status, 409);
    assert.equal(env.instance.archivingThreads.has(id), true);
    gate.release(); await held; assert.equal((await legacy).status, 200);
    // Whatever the legacy call did, the fence survives it (its cleanup no longer owns the marker).
    assert.equal(env.instance.archivingThreads.has(id), true);
    const after = await settled(env, id); assert.equal(after.body.legacy_drained, true); assert.equal(after.body.stopped, true);
    const done = await confirm(env, id, 'preserve'); assert.equal(done.status, 200, JSON.stringify(done.body));
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    // A drained call that refused without any marker: surviving custody is still inspected and released.
    const other = 'cf-nomarker'; const second = await startedWorktree(env, await temp(), other);
    const refused = await api(env, 'POST', '/v1/archive', { thread_id: other, cancel_attempts: 'bad' }, hubHeader); assert.equal(refused.status, 400);
    assert.equal(env.instance.archivingThreads.has(other), false);
    const swept = await release(env, other); assert.equal(swept.status, 200, JSON.stringify(swept.body)); assert.equal(swept.body.complete, true);
    assert.equal(env.instance.sessions[`wc-${other}-lead`], undefined); await assert.rejects(fs.stat(second.worktree), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('confirmed archive holds starts, uploads, keys, cards and commands at every boundary', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-hold'; await start(env, { thread_id: id, token: 'hold-token' });
    const gate = createMockGate('version gate'); const realGate = env.instance.versionGate.bind(env.instance);
    env.instance.versionGate = async cli => { await gate.hold(); return realGate(cli); };
    // A start admitted before the fence, held before it launches anything.
    const lateStart = api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'claude', thread_id: id, token: 'late', worktree: path.join(root, 'late-wt') }, hubHeader);
    await gate.waitForReady(Promise.race([lateStart, new Promise(r => setTimeout(r, 1000))]));
    const early = await confirm(env, id, 'stop'); assert.equal(early.status, 202); assert.ok(early.body.pending.some(p => p.code === 'start_in_progress'), JSON.stringify(early.body));
    gate.release(); const landed = await lateStart; assert.equal(landed.status, 409, JSON.stringify(landed.body)); assert.match(landed.body.error, /archiving/);
    assert.doesNotMatch(await log(env), /new-session -d -s wc-cf-hold-worker/);
    assert.equal(env.instance.sessions['wc-cf-hold-worker'], undefined);
    const settledReceipt = await settled(env, id); assert.equal(settledReceipt.body.stopped, true, JSON.stringify(settledReceipt.body));
    // New starts, uploads, keys, cards and commands refuse once fenced.
    assert.equal((await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'claude', thread_id: id, token: 'again', worktree: root }, hubHeader)).status, 409);
    const upload = await fetch(`${env.base}/v1/uploads?thread_id=${id}&name=x.txt&vouched=1`, { method: 'POST', headers: hubHeader, body: 'x' }); assert.equal(upload.status, 409);
    assert.equal((await api(env, 'POST', `/v1/sessions/wc-${id}-lead/keys`, { keys: 'Enter' }, hubHeader)).status, 409);
    assert.equal((await api(env, 'POST', '/v1/commands/start', { id: 'c1', thread_id: id, command: 'true', cwd: root }, hubHeader)).status, 409);
    const image = path.join(root, 'p.png'); await write(image, 'img');
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: image, title: 'x' }, { 'x-wheelchair-session-token': 'hold-token' })).status, 409);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'sudo', command: 'id', does: 'a', why: 'b' }, { 'x-wheelchair-session-token': 'hold-token' })).status, 409);
    // A card copy held before the fence cannot land after it.
    const other = 'cf-hold2'; await start(env, { thread_id: other, token: 'hold2' }); await write(image, 'img');
    let release; const wait = new Promise(r => { release = r; }); let entered; const inside = new Promise(r => { entered = r; });
    env.instance.options.afterUploadOpen = async () => { entered(); await wait; };
    const held = api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: image, title: 'late' }, { 'x-wheelchair-session-token': 'hold2' }); await inside;
    const fencing = confirm(env, other, 'stop'); release(); assert.equal((await held).status, 409); await fencing;
    await assert.rejects(fs.readdir(path.join(env.state, 'uploads', other)).then(names => { assert.deepEqual(names, []); throw Object.assign(new Error('empty'), { code: 'EMPTY' }); }), error => ['ENOENT', 'EMPTY'].includes(error.code));
  } finally { await env.close(); }
});

test('confirmed archive cancels admitted commands by ledger and process group and awaits their end', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-cmd'; await start(env, { thread_id: id, token: 'cmd-token' });
    const started = await api(env, 'POST', '/v1/commands/start', { id: 'sleeper', thread_id: id, command: 'echo $$ > pid; exec sleep 30', cwd: root }, hubHeader); assert.equal(started.status, 200);
    for (let i = 0; i < 100 && !await fs.stat(path.join(root, 'pid')).then(() => true, () => false); i++) await new Promise(resolve => setTimeout(resolve, 20));
    const first = await confirm(env, id, 'stop'); assert.equal(first.status, 202); assert.ok(first.body.pending.some(p => p.code === 'command_running' && p.location === 'sleeper'), JSON.stringify(first.body));
    const done = await settled(env, id); assert.equal(done.body.stopped, true, JSON.stringify(done.body));
    assert.equal(env.instance.commands.entries.sleeper?.state === 'running', false);
    const pid = Number((await fs.readFile(path.join(root, 'pid'), 'utf8')).trim()); assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.equal((await api(env, 'POST', '/v1/commands/start', { id: 'next', thread_id: id, command: 'true', cwd: root }, hubHeader)).status, 409);
  } finally { await env.close(); }
});

test('confirmed archive fence and progress survive a kill mid-stop, replay and reply loss', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-kill'; const { worktree } = await startedWorktree(env, root, id);
    process.env.FAKE_SESSIONS = `wc-${id}-lead`;
    try {
      const first = await confirm(env, id, 'stop'); assert.equal(first.status, 202); assert.ok(first.body.pending.some(p => p.code === 'session_stop')); assert.equal(first.body.stopped, false);
      const lost = await confirm(env, id, 'stop'); assert.equal(lost.body.operation_id, 'op-1'); // a replay after a lost reply resumes the same operation
      const restarted = await restartOf(env);
      try {
        assert.equal(restarted.archiveConfirmed.fenced(id), true); assert.equal(restarted.archivingThreads.has(id), true); assert.equal(restarted.closingThreads.get(id), 1);
        assert.equal(restarted.archiveConfirmed.record(id).revision, lost.body.revision);
        await assert.rejects(restarted.upload(id, 'a.txt', null, true), /not writable/);
        await assert.rejects(restarted.start({ role: 'worker', cli: 'claude', thread_id: id, token: 'x', worktree }), /archiving/);
        process.env.FAKE_SESSIONS = '';
        await restarted.archiveConfirmed.tick();
        await restarted.archiveConfirmed.running.get(id);
        assert.equal(restarted.archiveConfirmed.record(id).stopped, true);
        const done = await restarted.archiveConfirmed.request({ thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' });
        assert.equal(done.complete, true, JSON.stringify(done)); await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
      } finally { clearInterval(restarted.pollTimer); clearInterval(restarted.stepsTimer); clearInterval(restarted.trustTimer); }
    } finally { delete process.env.FAKE_SESSIONS; }
  } finally { await env.close(); }
});

test('confirmed archive resumes a kill between the WIP commit and the removal without a second commit', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-mid'; const { repo, worktree } = await startedWorktree(env, root, id);
    await write(path.join(worktree, 'work.txt'), 'precious'); await settled(env, id);
    const real = env.instance.archiveCommit.bind(env.instance);
    env.instance.archiveCommit = (dir, message) => { real(dir, message); throw new Error('killed after commit'); };
    const crashed = await confirm(env, id, 'preserve'); assert.equal(crashed.status, 202); assert.ok(crashed.body.pending.some(p => p.code === 'machine_error'), JSON.stringify(crashed.body));
    assert.equal(await fs.readFile(path.join(worktree, 'work.txt'), 'utf8'), 'precious');
    const commitAtKill = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const restarted = await restartOf(env);
    try {
      const done = await restarted.archiveConfirmed.request({ thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' });
      assert.equal(done.complete, true, JSON.stringify(done)); assert.deepEqual(done.worktrees, [{ worktree, removed: true, commit: commitAtKill }]);
      assert.equal(git(['-C', repo, 'rev-parse', `wc/${id}`]).stdout.trim(), commitAtKill); assert.equal(git(['-C', repo, 'rev-list', '--count', `wc/${id}`]).stdout.trim(), '2');
      await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    } finally { clearInterval(restarted.pollTimer); clearInterval(restarted.stepsTimer); clearInterval(restarted.trustTimer); }
  } finally { await env.close(); }
});

test('confirmed archive keeps unconfirmed stops pending while independent steps progress, including fatal stops and aside errors', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-stops'; await start(env, { thread_id: id, token: 'stops-lead' }); await start(env, { thread_id: id, role: 'worker', token: 'stops-worker' });
    const turn = '11111111-1111-4111-8111-111111111111'; const unknown = 'not-a-turn'; const stray = '33333333-3333-4333-8333-333333333333';
    const realStop = env.instance.asideTurns.stop.bind(env.instance.asideTurns); let mode = 500;
    env.instance.asideTurns.stop = async value => {
      if (value === turn) throw Object.assign(new Error('aside backend failed'), { status: mode });
      if (value === unknown) throw Object.assign(new Error('invalid turn_id'), { status: 400 });
      if (value === stray) throw Object.assign(new Error('something unfamiliar'), { status: 400 });
      return realStop(value);
    };
    process.env.FAKE_SESSIONS = `wc-${id}-lead wc-${id}-worker`;
    try {
      env.instance.sessions[`wc-${id}-worker`].end_reason = 'fatal provider error';
      const first = await confirm(env, id, 'stop', { aside_turn_ids: [turn, unknown, stray] });
      assert.equal(first.status, 202); assert.equal(first.body.stopped, false);
      const codes = first.body.pending.map(p => `${p.code}:${p.location}`).sort();
      assert.deepEqual(codes, [`aside_stop:${stray}`, `aside_stop:${turn}`, `session_stop:wc-${id}-lead`, `session_stop:wc-${id}-worker`].sort(), JSON.stringify(first.body));
      // Only the exact refusal of a malformed id proves nothing was started; any other 400 is unfamiliar and proves nothing.
      assert.equal(env.instance.archiveConfirmed.record(id).manifest.asides[unknown], 'never_started');
      assert.match(first.body.pending.find(p => p.code === 'aside_stop').message, /500/);
      assert.equal(env.instance.sessions[`wc-${id}-worker`].end_reason, 'fatal provider error'); assert.deepEqual(first.body.stopped_sessions, []);
      // The lead's pane dies; the fatal one is still unconfirmed, and so is the aside.
      process.env.FAKE_SESSIONS = `wc-${id}-worker`;
      const second = await confirm(env, id, 'stop'); assert.deepEqual(second.body.stopped_sessions, [`wc-${id}-lead`]);
      assert.deepEqual(second.body.pending.map(p => p.code).sort(), ['aside_stop', 'aside_stop', 'session_stop']);
      process.env.FAKE_SESSIONS = ''; mode = 'ok'; env.instance.asideTurns.stop = realStop;
      const third = await settled(env, id); assert.equal(third.body.stopped, true, JSON.stringify(third.body)); assert.deepEqual(third.body.stopped_sessions.sort(), [`wc-${id}-lead`, `wc-${id}-worker`]);
    } finally { delete process.env.FAKE_SESSIONS; }
  } finally { await env.close(); }
});

test('confirmed archive copies a fatally ended Kimi session\'s final record before the session is forgotten', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-kimi'; const name = `wc-${id}-lead`; const source = path.join(root, 'kimi-wire.jsonl');
    await write(source, '{"n":1}\n{"n":2,"final":true}\n'); const stat = await fs.stat(source);
    const record = () => ({ name, thread_id: id, role: 'lead', cli: 'kimi', status: 'stopped', end_reason: 'fatal', source_transcript: source, kimi_log_id: { dev: stat.dev, ino: stat.ino }, transcript_source: { path: source, offset: 0, ino: stat.ino }, token: 'k', session_instance: 'i1' });
    env.instance.sessions[name] = record();
    await settled(env, id);
    // The live copier skips an ended provider with a poller; the preserve step copies the final record.
    const done = await confirm(env, id, 'preserve'); assert.equal(done.status, 200, JSON.stringify(done.body));
    const kept = await fs.readFile(path.join(env.state, 'transcripts', id, `${name}.jsonl`), 'utf8'); assert.equal(kept, '{"n":1}\n{"n":2,"final":true}\n');
    assert.equal(env.instance.sessions[name], undefined);
    // A copy that cannot be verified keeps the identity, source and copy metadata and is not complete.
    const again = 'cf-kimi2'; const name2 = `wc-${again}-lead`;
    env.instance.sessions[name2] = { ...record(), name: name2, thread_id: again, source_transcript: path.join(root, 'missing.jsonl'), transcript_source: { path: path.join(root, 'missing.jsonl'), offset: 0, ino: 1 } };
    await settled(env, again, {}); const stuck = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: again, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }, hubHeader);
    assert.equal(stuck.status, 202, JSON.stringify(stuck.body)); assert.equal(stuck.body.complete, false); assert.ok(stuck.body.pending.some(p => p.code === 'transcript_copy' && p.location === name2), JSON.stringify(stuck.body));
    const retained = env.instance.sessions[name2]; assert.ok(retained, 'session record retained'); assert.equal(retained.source_transcript, path.join(root, 'missing.jsonl')); assert.equal(retained.transcript_source.offset, 0); assert.equal(retained.archived_pending, true);
    const proof = env.instance.archiveConfirmed.record(again).manifest.transcripts[name2]; assert.equal(proof.state, 'retained'); assert.equal(proof.source, path.join(root, 'missing.jsonl'));
    // The source appears: the retry copies it, verifies it, and completes.
    await write(path.join(root, 'missing.jsonl'), '{"n":9,"final":true}\n'); const st2 = await fs.stat(path.join(root, 'missing.jsonl'));
    retained.kimi_log_id = { dev: st2.dev, ino: st2.ino }; retained.transcript_source.ino = st2.ino;
    const healed = await confirm(env, again, 'preserve'); assert.equal(healed.status, 200, JSON.stringify(healed.body));
    assert.equal(await fs.readFile(path.join(env.state, 'transcripts', again, `${name2}.jsonl`), 'utf8'), '{"n":9,"final":true}\n'); assert.equal(env.instance.sessions[name2], undefined);
  } finally { await env.close(); }
});

test('confirmed archive reports Windows sync held then failed and keeps both sides', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-win'; const { worktree } = await startedWorktree(env, root, id); const copy = path.join(root, 'win-copy');
    let held = [`wc-${id}-lead`]; let failed = [];
    env.instance.win.archiveCheck = () => ({ pending: held }); env.instance.win.archiveFailed = () => failed; env.instance.win.archiveFinish = async () => {};
    const first = await confirm(env, id, 'stop'); assert.equal(first.status, 202); assert.equal(first.body.stopped, false);
    assert.ok(first.body.pending.some(p => p.code === 'windows_sync' && p.location === `wc-${id}-lead`), JSON.stringify(first.body));
    assert.equal((await fs.stat(worktree)).isDirectory(), true); assert.deepEqual(first.body.stopped_sessions, [`wc-${id}-lead`]);
    // A held bridge is not stop evidence, so the release is refused outright.
    assert.equal((await confirm(env, id, 'preserve')).status, 409);
    held = []; failed = [{ worktree, copy }];
    const second = await release(env, id); assert.equal(second.status, 202, JSON.stringify(second.body)); assert.equal(second.body.complete, false);
    assert.ok(second.body.attention.some(a => a.code === 'windows_reconcile_failed' && a.location === worktree), JSON.stringify(second.body));
    assert.deepEqual(second.body.worktrees, [{ worktree, removed: false, reason: 'Windows reconciliation failed; checkout kept with its Windows copy' }]);
    assert.equal((await fs.stat(worktree)).isDirectory(), true); assert.ok(env.instance.sessions[`wc-${id}-lead`].archived_pending);
    failed = []; const third = await confirm(env, id, 'preserve'); assert.equal(third.status, 200, JSON.stringify(third.body)); await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('confirmed archive retains unsafe Git states with reasons and removes them once safe', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    // Rebase in progress: kept with its reason; uploads stay; the session is archived_pending.
    const id = 'cf-git'; const { worktree } = await startedWorktree(env, root, id);
    const marker = path.resolve(worktree, git(['-C', worktree, 'rev-parse', '--git-path', 'rebase-merge']).stdout.trim()); await fs.mkdir(marker, { recursive: true });
    const upload = path.join(env.state, 'uploads', id, '1-f.txt'); await write(upload, 'u');
    const rebase = await release(env, id, { keep: ['1-f.txt'] }); assert.equal(rebase.status, 202);
    assert.ok(rebase.body.attention.some(a => a.code === 'rebase_in_progress' && a.location === worktree), JSON.stringify(rebase.body));
    assert.equal(await fs.readFile(upload, 'utf8'), 'u'); assert.equal(env.instance.archivedThreads.has(id), false); assert.equal(env.instance.sessions[`wc-${id}-lead`].archived_pending, true);
    await fs.rm(marker, { recursive: true }); const resolved = await confirm(env, id, 'preserve', { keep: ['1-f.txt'] }); assert.equal(resolved.status, 200, JSON.stringify(resolved.body));
    // Commit failure, locked tree (remove failure), broken status and a dirty detached verifier.
    for (const [suffix, prepare, code, reason] of [
      ['commit', async (w, i) => { await write(path.join(w, 'dirty'), 'x'); i.archiveCommit = () => ({ ok: false, reason: 'cannot commit' }); }, 'commit_failed', 'cannot commit'],
      ['lock', async (w, i, r) => { git(['-C', r, 'worktree', 'lock', w]); }, 'remove_failed', null],
      ['status', async w => { await fs.writeFile(path.join(w, '.git'), 'gitdir: /nonexistent/gitdir\n'); }, 'status_failed', null],
      ['verifier', async (w, i, r, session) => { session.role = 'verifier'; await write(path.join(w, 'dirty'), 'x'); }, 'worktree_dirty', null],
    ]) {
      const thread = `cf-git-${suffix}`; const made = await startedWorktree(env, await temp(), thread); const session = env.instance.sessions[`wc-${thread}-lead`];
      const real = env.instance.archiveCommit; await prepare(made.worktree, env.instance, made.repo, session);
      const result = await release(env, thread); env.instance.archiveCommit = real;
      assert.equal(result.status, 202, `${suffix}: ${JSON.stringify(result.body)}`); assert.equal(result.body.complete, false);
      const entry = result.body.attention.find(a => a.code === code); assert.ok(entry, `${suffix}: ${JSON.stringify(result.body)}`); assert.equal(entry.location, made.worktree); if (reason) assert.equal(entry.message, reason);
      assert.equal((await fs.stat(made.worktree)).isDirectory(), true);
      assert.deepEqual(result.body.worktrees.map(w => [w.worktree, w.removed]), [[made.worktree, false]]);
    }
  } finally { await env.close(); }
});

test('confirmed archive preserves uploads: matching kept copies, conflicts, failures and verified retry', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-up'; await start(env, { thread_id: id, token: 'up-token' });
    const uploads = path.join(env.state, 'uploads', id); const kept = path.join(env.state, 'kept', id);
    await write(path.join(uploads, '1-same.txt'), 'same'); await write(path.join(kept, '1-same.txt'), 'same');
    await write(path.join(uploads, '2-clash.txt'), 'new bytes'); await write(path.join(kept, '2-clash.txt'), 'old bytes');
    await write(path.join(uploads, '3-fresh.txt'), 'fresh'); await write(path.join(uploads, '4-skip.txt'), 'not requested'); await write(path.join(kept, '5-prior.txt'), 'prior');
    const keep = ['1-same.txt', '2-clash.txt', '3-fresh.txt', '5-prior.txt'];
    const first = await release(env, id, { keep }); assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.ok(first.body.attention.some(a => a.code === 'kept_file_conflict' && a.location === path.join(kept, '2-clash.txt')), JSON.stringify(first.body));
    assert.equal(await fs.readFile(path.join(uploads, '2-clash.txt'), 'utf8'), 'new bytes'); assert.equal(await fs.readFile(path.join(kept, '2-clash.txt'), 'utf8'), 'old bytes');
    await assert.rejects(fs.stat(path.join(uploads, '1-same.txt')), { code: 'ENOENT' }); assert.equal(await fs.readFile(path.join(kept, '3-fresh.txt'), 'utf8'), 'fresh');
    assert.deepEqual(first.body.kept_files.sort(), ['1-same.txt', '3-fresh.txt', '5-prior.txt']); assert.equal(env.instance.archivedThreads.has(id), false);
    // An unwritable kept folder: the copy fails, the original stays, and a retry succeeds with verified bytes.
    await fs.rm(path.join(kept, '2-clash.txt')); await fs.chmod(kept, 0o500);
    await write(path.join(uploads, '6-late.txt'), 'late'); const failing = await confirm(env, id, 'preserve', { keep: [...keep, '6-late.txt'] });
    if (process.getuid?.() !== 0) { assert.equal(failing.status, 202, JSON.stringify(failing.body)); assert.ok(failing.body.pending.some(p => p.code === 'upload_preserve' && p.location === '2-clash.txt'), JSON.stringify(failing.body)); assert.equal(await fs.readFile(path.join(uploads, '6-late.txt'), 'utf8'), 'late'); }
    await fs.chmod(kept, 0o700);
    const done = await confirm(env, id, 'preserve'); assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await fs.readFile(path.join(kept, '2-clash.txt'), 'utf8'), 'new bytes'); assert.equal(await fs.readFile(path.join(kept, '6-late.txt'), 'utf8'), 'late');
    assert.deepEqual((await fs.readdir(kept)).sort(), ['1-same.txt', '2-clash.txt', '3-fresh.txt', '5-prior.txt', '6-late.txt']);
    await assert.rejects(fs.stat(uploads), { code: 'ENOENT' }); assert.equal(env.instance.archivedThreads.has(id), true);
  } finally { await env.close(); }
});

test('handoff export push: exact versioned reply, drain order and per-attempt verdicts', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const call = (action, fields) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader);
    const sha = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const pushed = await call('push', { worktree, branch, sha, export_id: 'exp-1', pre_push_remote_tip: null }); assert.equal(pushed.status, 200, JSON.stringify(pushed.body));
    assert.deepEqual(pushed.body, { export_id: 'exp-1', drained: true, result: 'pushed', remote_tip: sha, head: sha, repository: pushed.body.repository });
    for (const bad of [{ export_id: 'bad id' }, { export_id: 'x', pre_push_remote_tip: 'nope' }, { export_id: 'x' }, { pre_push_remote_tip: null }]) assert.equal((await call('push', { worktree, branch, sha, ...bad })).status, 422);
    assert.equal((await call('status', { worktree, export_id: 'x', pre_push_remote_tip: null })).status, 422);
    // A hook refuses the next push: a verified unchanged remote is a definitive rejection for that attempt only.
    await write(path.join(worktree, 'n.txt'), 'n'); git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'next']); const next = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const hook = path.join(root, 'origin.git', 'hooks', 'pre-receive'); await write(hook, '#!/bin/sh\necho refused >&2\nexit 1\n', 0o755);
    const rejected = await call('push', { worktree, branch, sha: next, export_id: 'exp-2', pre_push_remote_tip: sha });
    assert.deepEqual(rejected.body, { export_id: 'exp-2', drained: true, result: 'rejected', remote_tip: sha, error: 'remote: refused' === rejected.body.error ? 'remote: refused' : rejected.body.error });
    const doubtful = await call('push', { worktree, branch, sha: next, export_id: 'exp-3', pre_push_remote_tip: null }); assert.equal(doubtful.body.result, 'unknown'); assert.equal(doubtful.body.remote_tip, sha); assert.equal(doubtful.body.export_id, 'exp-3');
    const unfetchable = await call('push', { worktree, branch, sha: next, export_id: 'exp-4', pre_push_remote_tip: sha, project: path.join(root, 'project') });
    assert.equal(unfetchable.body.result, 'rejected');
    await fs.rm(hook);
    // Legacy exact success is unchanged and carries no drain claim.
    assert.deepEqual(await call('push', { worktree, branch, sha: next }).then(r => r.body), { head: next, repository: pushed.body.repository });
    // Admission order: a push admitted first finishes before a claim-state admitted after it reads the remote.
    await write(path.join(worktree, 'm.txt'), 'm'); git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'claim parent']); const parent = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const gate = createMockGate('git push'); const realFetch = env.instance.fetchHandoffBranch.bind(env.instance); let first = true;
    env.instance.fetchHandoffBranch = async (...args) => { if (first) { first = false; await gate.hold(); } return realFetch(...args); };
    const pushing = call('push', { worktree, branch, sha: parent, export_id: 'exp-5', pre_push_remote_tip: next });
    await gate.waitForReady(Promise.race([pushing, new Promise(r => setTimeout(r, 1000))]));
    let claimDone = false; const claiming = call('claim-state', { branch, parent: next, sha: parent }).then(r => { claimDone = true; return r; });
    await new Promise(resolve => setTimeout(resolve, 100)); assert.equal(claimDone, false);
    gate.release(); const order = await pushing; const claim = await claiming;
    assert.equal(order.body.result, 'pushed'); assert.equal(claim.body.drained, true); assert.equal(claim.body.result, 'landed'); assert.equal(claim.body.remote_tip, parent);
  } finally { await env.close(); }
});

test('handoff reopen retires the exact confirmed fence only after the thread stopped, rejects replay of the old confirmation', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const head = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    const reopen = fields => api(env, 'POST', '/v1/handoff', { action: 'reopen', thread_id: id, ...fields }, hubHeader);
    const exact = { archive_operation_id: 'op-1', archive_incarnation: 'inc-1', next_incarnation: 'inc-2' };
    process.env.FAKE_SESSIONS = `wc-${id}-lead`;
    try {
      assert.equal((await confirm(env, id, 'stop')).body.stopped, false);
      let refused = await reopen(exact); assert.equal(refused.body.result, 'failed'); assert.match(refused.body.error, /not retired|stopping/);
    } finally { delete process.env.FAKE_SESSIONS; }
    assert.equal((await settled(env, id)).body.stopped, true);
    assert.equal((await confirm(env, id, 'preserve')).status, 200);
    assert.equal((await reopen({})).body.result, 'failed'); assert.equal(env.instance.archiveConfirmed.fenced(id), true);
    assert.equal((await reopen({ ...exact, archive_operation_id: 'other' })).body.result, 'failed');
    assert.equal((await reopen({ archive_operation_id: 'op-1' })).status, 422);
    const ok = await reopen(exact); assert.deepEqual(ok.body, { ok: true, fence_retired: true }, JSON.stringify(ok.body));
    assert.equal(env.instance.archiveConfirmed.fenced(id), false); assert.equal(env.instance.archivingThreads.has(id), false); assert.equal(env.instance.archivedThreads.has(id), false); assert.equal(env.instance.closingThreads.has(id), false);
    const markers = JSON.parse(await fs.readFile(path.join(env.state, 'archive-markers.json'), 'utf8')); assert.deepEqual(markers, { archiving: [], archived: [] });
    assert.deepEqual((await reopen(exact)).body, { ok: true, fence_retired: true, replay: true });
    // The old confirmation cannot close the reopened thread; the next incarnation can, and it gets a fresh operation.
    assert.equal((await confirm(env, id, 'stop')).status, 409);
    assert.equal((await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-2', step: 'stop' }, hubHeader)).status, 409);
    const again = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-2', incarnation: 'inc-2', step: 'stop' }, hubHeader); assert.equal(again.status, 202, JSON.stringify(again.body)); assert.equal(again.body.incarnation, 'inc-2');
    // Retirement survives a restart.
    const restarted = await restartOf(env); try { assert.equal(restarted.archiveConfirmed.retired.get(id).length, 1); assert.equal(restarted.archiveConfirmed.fenced(id), true); } finally { clearInterval(restarted.pollTimer); clearInterval(restarted.stepsTimer); clearInterval(restarted.trustTimer); }
    assert.ok(head && worktree);
  } finally { await env.close(); }
});

// ---- Confirmed Archive, second attempt: release gate, restart evidence, push verdicts, reopen preflight, asides ----
const nap = ms => new Promise(resolve => setTimeout(resolve, ms));
const ledgerEntries = async env => Object.values(JSON.parse(await fs.readFile(path.join(env.state, 'writer-ledger.json'), 'utf8').catch(() => '{"entries":{}}')).entries);
const until = async (check, tries = 100) => { for (let i = 0; i < tries; i++) { const value = await check(); if (value) return value; await nap(30); } return null; };
const fakeScan = state => async arg => { state.calls.push(arg); if (state.mode === 'unknown') return { ok: false, writers: [] }; return { ok: true, writers: state.mode === 'survivor' ? [{ pid: 4242, comm: 'git' }] : [] }; };
const orphan = (id, kind, worktree, extra = {}) => ({ id: `o-${kind}-${id}`, kind, thread_id: id, admitted_at: new Date().toISOString(), paths: [worktree], heads: {}, pids: [], ...extra });
const quiet = instance => { clearInterval(instance.pollTimer); clearInterval(instance.stepsTimer); clearInterval(instance.trustTimer); };

test('confirmed archive: preserve never creates an operation and releases only a durably confirmed, drained, exact stop', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-gate'; const { worktree } = await startedWorktree(env, root, id); const archive = env.instance.archiveConfirmed;
    // 1. Preserve first never creates an operation or a fence.
    const none = await confirm(env, id, 'preserve'); assert.equal(none.status, 409, JSON.stringify(none.body));
    assert.equal(archive.fenced(id), false); assert.equal(env.instance.archivingThreads.has(id), false); assert.equal((await fs.stat(worktree)).isDirectory(), true);
    // 2. A cleanup an earlier run admitted still has a writer: stopped, but undrained, so nothing is released.
    const scan = { mode: 'survivor', calls: [] }; env.instance.writers.scan = fakeScan(scan); const planted = orphan(id, 'archive', worktree); env.instance.writers.orphans.set(planted.id, planted);
    const first = await confirm(env, id, 'stop'); assert.equal(first.body.legacy_drained, false); assert.equal(first.body.stopped, true, JSON.stringify(first.body));
    assert.ok(first.body.pending.some(p => p.code === 'legacy_writer_active' && p.location === 'pid 4242'), JSON.stringify(first.body));
    const undrained = await confirm(env, id, 'preserve'); assert.equal(undrained.status, 409, JSON.stringify(undrained.body)); assert.equal(archive.record(id).released, false);
    assert.equal((await fs.stat(worktree)).isDirectory(), true);
    // 3. The survivor is gone but a pane is not: still no release.
    scan.mode = 'clear'; process.env.FAKE_SESSIONS = `wc-${id}-lead`;
    try {
      const held = await confirm(env, id, 'stop'); assert.equal(held.body.legacy_drained, true); assert.equal(held.body.stopped, false);
      assert.equal((await confirm(env, id, 'preserve')).status, 409); assert.equal(archive.record(id).released, false);
    } finally { delete process.env.FAKE_SESSIONS; }
    assert.equal((await settled(env, id)).body.stopped, true); assert.equal(env.instance.writers.orphansOf(id, 'archive').length, 0);
    // 4. Inputs that widen the protective scope make the stop evidence stale: nothing is authorized.
    const turn = '11111111-1111-4111-8111-111111111111';
    const stale = await confirm(env, id, 'preserve', { aside_turn_ids: [turn] }); assert.equal(stale.status, 409, JSON.stringify(stale.body)); assert.match(stale.body.error, /send the stop step/);
    assert.equal(archive.record(id).released, false); assert.equal(archive.record(id).stopped, false); assert.equal((await fs.stat(worktree)).isDirectory(), true);
    assert.equal((await confirm(env, id, 'preserve', { aside_turn_ids: [turn] })).status, 409, 'the stop has not yet confirmed the widened scope');
    // 5. The exact scope, stopped and drained, releases; a replay returns the terminal receipt.
    const done = await release(env, id, { aside_turn_ids: [turn] }); assert.equal(done.status, 200, JSON.stringify(done.body)); await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    assert.deepEqual((await confirm(env, id, 'preserve', { aside_turn_ids: [turn] })).body, done.body);
    // 6. The evidence must be on disk: a failed write refuses the release instead of trusting memory.
    const other = 'cf-gate2'; await start(env, { thread_id: other, token: 'gate2' }); await settled(env, other);
    const realWrite = archive.atomicWrite; archive.atomicWrite = async () => { throw new Error('disk full'); };
    try { await assert.rejects(archive.request({ thread_id: other, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }), /disk full/); } finally { archive.atomicWrite = realWrite; }
    assert.equal(archive.record(other).released, false);
    assert.equal((await confirm(env, other, 'preserve')).status, 200);
  } finally { await env.close(); }
});

test('confirmed archive: a legacy cleanup admitted before a restart stays unresolved until the process table is clear, then reconciles surviving custody', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); let restarted; let legacy;
  const gate = createMockGate('thread lock'); const unlock = setTimeout(() => gate.release(), 8000); unlock.unref();
  try {
    const id = 'cf-orphan'; const { worktree } = await startedWorktree(env, root, id); const admittedHead = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const held = env.instance.withThreadLock(id, () => gate.hold()); await gate.waitForReady(held);
    // Admitted: its ownership is on disk (with the checkout and head it was admitted at) before any mutation.
    legacy = api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    const entry = (await until(async () => (await ledgerEntries(env)).find(item => item.kind === 'archive' && item.thread_id === id))); assert.ok(entry, 'legacy ownership was persisted at admission');
    assert.ok(entry.paths.includes(worktree)); assert.equal(entry.heads[worktree], admittedHead);
    // The old call made a WIP commit and then died with its parent.
    await write(path.join(worktree, 'late.txt'), 'late'); git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'WIP: archived']); const movedHead = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    restarted = await restartOf(env); const scan = { mode: 'survivor', calls: [] }; restarted.writers.scan = fakeScan(scan);
    assert.equal(restarted.writers.orphansOf(id, 'archive').length, 1);
    const request = step => restarted.archiveConfirmed.request({ thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step });
    // A surviving child: pending, not drained, exact scope scanned, and nothing is released.
    const first = await request('stop'); assert.equal(first.legacy_drained, false); assert.ok(first.pending.some(p => p.code === 'legacy_writer_active'), JSON.stringify(first));
    assert.ok(scan.calls[0].paths.includes(worktree) && scan.calls[0].paths.includes(path.join(env.state, 'uploads', id)), 'the scan covers the exact checkout and uploads');
    await assert.rejects(request('preserve'), /durably confirmed/); assert.equal((await fs.stat(worktree)).isDirectory(), true);
    // An unreadable process table is not "drained": custody is kept and attention is reported.
    scan.mode = 'unknown'; const unknown = await request('stop'); assert.equal(unknown.legacy_drained, false); assert.ok(unknown.attention.some(a => a.code === 'legacy_drain_unverified'), JSON.stringify(unknown));
    await assert.rejects(request('preserve'), /durably confirmed/);
    // Drained: progress resumes, the surviving checkout is reconciled and the dead call's commit is recorded.
    scan.mode = 'clear'; await request('stop'); await restarted.archiveConfirmed.running.get(id);
    const ready = await request('stop'); assert.equal(ready.legacy_drained, true); assert.equal(ready.stopped, true, JSON.stringify(ready)); assert.equal(restarted.writers.orphansOf(id).length, 0);
    const done = await request('preserve'); assert.equal(done.complete, true, JSON.stringify(done)); assert.deepEqual(done.worktrees, [{ worktree, removed: true, commit: movedHead }]);
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' }); assert.deepEqual((await ledgerEntries({ state: env.state })).filter(item => item.kind === 'archive' && item.thread_id === id && item.id === entry.id), []);
  } finally { gate.release(); await Promise.resolve(legacy).catch(() => {}); await env.close(); if (restarted) quiet(restarted); }
});

test('writer scanner names Git writers and recorded children from the process table and treats an unreadable table as unknown', async () => {
  const { createScanner } = require('../lib/writer-ledger.js'); const table = await temp(); const roots = ['/w/wt'];
  const proc = async (pid, { comm, argv, cwd, state = 'S', ppid = 1, start = '100' }) => {
    const dir = path.join(table, String(pid)); await fs.mkdir(dir, { recursive: true });
    const fields = Array(20).fill('0'); fields[0] = state; fields[1] = String(ppid); fields[19] = start;
    await write(path.join(dir, 'stat'), `${pid} (${comm}) ${fields.join(' ')}\n`); await write(path.join(dir, 'comm'), `${comm}\n`); await write(path.join(dir, 'cmdline'), `${argv.join('\0')}\0`);
    if (cwd) await fs.symlink(cwd, path.join(dir, 'cwd'));
  };
  await proc(11, { comm: 'git', argv: ['git', 'push'], cwd: '/w/wt/sub' });
  await proc(12, { comm: 'git', argv: ['git', '-C', '/repo', 'worktree', 'remove', '/w/wt'], cwd: '/' });
  await proc(13, { comm: 'vim', argv: ['vim', 'a'], cwd: '/w/wt' });
  await proc(14, { comm: 'git', argv: ['git', 'status'], cwd: '/elsewhere' });
  await proc(15, { comm: 'sleep', argv: ['sleep', '9'], cwd: '/', start: '555' });
  await proc(16, { comm: 'sleep', argv: ['sleep', '9'], cwd: '/', start: '777' });
  await proc(17, { comm: 'git', argv: ['git', 'push'], cwd: '/w/wt', state: 'Z' });
  await proc(18, { comm: 'git', argv: ['git', 'push'], cwd: '/w/wt', ppid: 999 });
  await proc(19, { comm: 'git-remote-https', argv: ['git-remote-https', 'origin', '--work-tree=/w/wt'], cwd: '/' });
  await fs.mkdir(path.join(table, 'self'), { recursive: true });
  const scanner = createScanner({ procRoot: table, selfPid: 999 });
  const found = await scanner.scan({ paths: roots, pids: [{ pid: 15, start: '555' }, { pid: 16, start: '123' }] });
  assert.equal(found.ok, true); assert.deepEqual(found.writers.map(w => w.pid).sort((a, b) => a - b), [11, 12, 15, 19], 'git under the scope and the exactly recorded child, nothing else');
  assert.deepEqual(await createScanner({ procRoot: path.join(table, 'absent'), selfPid: 999, exec: () => { throw new Error('no ps'); } }).scan({ paths: roots }), { ok: false, writers: [] });
});

test('handoff claim-state and export push report drained only once a previous run\'s pushes are gone', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); let restarted;
  try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const sha = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim(); const go = path.join(root, 'go');
    await write(path.join(repo, '.git', 'hooks', 'pre-push'), `#!/bin/sh\nwhile [ ! -f "${go}" ]; do sleep 0.05; done\n`, 0o755);
    const call = (action, fields) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader);
    const pushing = call('push', { worktree, branch, sha, export_id: 'exp-a', pre_push_remote_tip: null });
    // The push is on disk before it starts, with the exact child it spawned.
    const held = await until(async () => (await ledgerEntries(env)).find(item => item.kind === 'push' && item.thread_id === id && item.pids.length)); assert.ok(held, 'the push and its child were recorded');
    assert.equal(typeof held.pids[0].pid, 'number'); assert.equal(typeof held.pids[0].start, 'string'); assert.ok(held.paths.includes(worktree));
    restarted = await restartOf(env); const scan = { mode: 'survivor', calls: [] }; restarted.writers.scan = fakeScan(scan);
    assert.equal(restarted.writers.orphansOf(id, 'push').length, 1);
    const claim = () => restarted.handoff({ action: 'claim-state', thread_id: id, project: repo, branch, parent: sha, sha });
    assert.equal((await claim()).drained, false, 'a push left by the previous run may still land');
    assert.deepEqual(scan.calls[0].pids.map(p => p.pid), held.pids.map(p => p.pid), 'the scan names the recorded child');
    scan.mode = 'unknown'; assert.equal((await claim()).drained, false);
    scan.mode = 'clear'; assert.equal((await claim()).drained, true); assert.equal(restarted.writers.orphansOf(id, 'push').length, 0);
    // Export pushes carry the same evidence in their reply and never claim a drain they cannot show.
    await write(go, 'go'); const landed = await pushing; assert.equal(landed.body.result, 'pushed', JSON.stringify(landed.body)); assert.equal(landed.body.drained, true);
    const exportPush = (exportId, tip) => restarted.handoff({ action: 'push', thread_id: id, project: repo, worktree, branch, sha, export_id: exportId, pre_push_remote_tip: tip });
    const planted = orphan(id, 'push', worktree); restarted.writers.orphans.set(planted.id, planted); scan.mode = 'survivor';
    const blocked = await exportPush('exp-b', sha); assert.equal(blocked.result, 'pushed'); assert.equal(blocked.drained, false);
    scan.mode = 'clear'; const clear = await exportPush('exp-c', sha); assert.equal(clear.drained, true); assert.equal(clear.result, 'pushed');
  } finally { await write(path.join(root, 'go'), 'go'); await env.close(); if (restarted) quiet(restarted); }
});

test('handoff export push tells a refused, landed and ambiguous push apart and handles verified absence', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const call = (fields, thread = id, project = repo, tree = worktree) => api(env, 'POST', '/v1/handoff', { action: 'push', thread_id: thread, project, worktree: tree, branch: `wc/${thread}`, ...fields }, hubHeader);
    const sha = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    assert.equal((await call({ sha, export_id: 'e1', pre_push_remote_tip: null })).body.result, 'pushed');
    // Same head again, the push is refused (the push URL is unreachable) and the remote is verifiably where it was: rejected.
    git(['-C', repo, 'config', 'remote.origin.pushurl', path.join(root, 'nowhere.git')]);
    const same = await call({ sha, export_id: 'e2', pre_push_remote_tip: sha }); assert.deepEqual([same.body.result, same.body.remote_tip, same.body.drained], ['rejected', sha, true], JSON.stringify(same.body));
    assert.ok(same.body.error);
    // A refused push whose baseline differs from a remote that already holds the commit: the commit is there, so it landed.
    const landed = await call({ sha, export_id: 'e3', pre_push_remote_tip: 'a'.repeat(40) }); assert.deepEqual([landed.body.result, landed.body.remote_tip], ['pushed', sha], JSON.stringify(landed.body));
    git(['-C', repo, 'config', '--unset', 'remote.origin.pushurl']);
    // A push the machine killed mid-way says nothing about the remote, even when the tip matches the baseline.
    await write(path.join(worktree, 'k.txt'), 'k'); git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'k']); const next = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    await write(path.join(repo, '.git', 'hooks', 'pre-push'), '#!/bin/sh\nkill -9 $PPID\n', 0o755);
    const killed = await call({ sha: next, export_id: 'e4', pre_push_remote_tip: sha }); assert.deepEqual([killed.body.result, killed.body.remote_tip], ['unknown', sha], JSON.stringify(killed.body));
    await fs.rm(path.join(repo, '.git', 'hooks', 'pre-push'));
    assert.equal((await call({ sha: next, export_id: 'e5', pre_push_remote_tip: sha })).body.result, 'pushed');
    // Verified absence is explicit: a refused push to a branch that does not exist stays rejected only against a null baseline.
    const second = '123456789abc'; const made = await startedWorktree(env, await temp(), second); const base = git(['-C', made.worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const hook = path.join(await fs.realpath(path.join(made.repo, '..')), 'origin.git', 'hooks', 'pre-receive'); await write(hook, '#!/bin/sh\necho refused >&2\nexit 1\n', 0o755);
    const absent = await call({ sha: base, export_id: 'a1', pre_push_remote_tip: null }, second, made.repo, made.worktree); assert.deepEqual([absent.body.result, absent.body.remote_tip, absent.body.drained], ['rejected', null, true], JSON.stringify(absent.body));
    const mismatch = await call({ sha: base, export_id: 'a2', pre_push_remote_tip: sha }, second, made.repo, made.worktree); assert.equal(mismatch.body.result, 'unknown', 'a remote that is absent while a tip was expected is not a verified unchanged baseline');
    await fs.rm(hook); assert.equal((await call({ sha: base, export_id: 'a3', pre_push_remote_tip: null }, second, made.repo, made.worktree)).body.result, 'pushed');
    assert.ok(branch);
  } finally { await env.close(); }
});

test('handoff reopen-check preflights the exact fence read-only, names every overlapping custody, and reopen revalidates', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = '123456789abc'; const { worktree } = await startedWorktree(env, root, id); const archive = env.instance.archiveConfirmed;
    const exact = { archive_operation_id: 'op-1', archive_incarnation: 'inc-1', next_incarnation: 'inc-2' };
    const act = (action, fields = exact) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, ...fields }, hubHeader).then(r => r.body);
    assert.match((await act('reopen-check')).error, /no archive fence/);
    assert.equal((await api(env, 'POST', '/v1/handoff', { action: 'reopen-check', thread_id: id, archive_operation_id: 'op-1' }, hubHeader)).status, 422);
    // Stopped is not enough: the checkout and the session record that holds it are still in custody.
    await settled(env, id); const stopped = await act('reopen-check'); assert.equal(stopped.result, 'failed'); assert.match(stopped.error, /retained/);
    assert.equal((await act('reopen')).result, 'failed'); assert.equal(archive.fenced(id), true); assert.equal((await fs.stat(worktree)).isDirectory(), true);
    assert.equal((await confirm(env, id, 'preserve')).status, 200);
    const before = JSON.stringify([...archive.records], (key, value) => key === 'revision' ? undefined : value);
    assert.deepEqual(await act('reopen-check'), { ok: true });
    assert.equal(archive.fenced(id), true); assert.equal(archive.retired.get(id), undefined, 'the preflight retires nothing'); assert.equal(JSON.stringify([...archive.records], (key, value) => key === 'revision' ? undefined : value), before);
    assert.equal(env.instance.archivingThreads.has(id), true);
    // Each overlapping custody refuses both the preflight and the reopen, and clears again.
    const record = archive.record(id); const uploads = path.join(env.state, 'uploads', id); const planted = orphan(id, 'push', worktree); const realFailed = env.instance.win.archiveFailed;
    const cases = [
      ['command', () => { env.instance.commands.entries.held = { thread_id: id, state: 'running' }; }, () => { delete env.instance.commands.entries.held; }, /command/],
      ['aside', () => { env.instance.asideTurns.turns.held = { thread_id: id, state: 'running', input: null }; }, () => { delete env.instance.asideTurns.turns.held; }, /aside/],
      ['uploads', () => { fsSync.mkdirSync(uploads, { recursive: true }); }, () => { fsSync.rmSync(uploads, { recursive: true }); }, /upload/],
      ['helper request', () => { record.holds = ['a'.repeat(32)]; }, () => { record.holds = []; }, /helper request|aside/],
      ['bridge', () => { env.instance.win.archiveFailed = () => [{ worktree, copy: path.join(root, 'copy') }]; }, () => { env.instance.win.archiveFailed = realFailed; }, /Windows/],
      ['writer', () => { env.instance.writers.orphans.set(planted.id, planted); }, () => { env.instance.writers.orphans.delete(planted.id); }, /archive or handoff push/],
      ['retained checkout', () => { record.manifest.worktrees[worktree] = { state: 'kept' }; fsSync.mkdirSync(worktree, { recursive: true }); }, () => { delete record.manifest.worktrees[worktree]; fsSync.rmSync(worktree, { recursive: true }); }, /checkout/],
      ['retained session', () => { env.instance.sessions[`wc-${id}-lead`] = { name: `wc-${id}-lead`, thread_id: id, role: 'lead' }; }, () => { delete env.instance.sessions[`wc-${id}-lead`]; }, /session record/],
    ];
    for (const [name, plant, clear, message] of cases) {
      plant();
      try {
        const check = await act('reopen-check'); assert.equal(check.result, 'failed', name); assert.match(check.error, message, name);
        const reopen = await act('reopen'); assert.equal(reopen.result, 'failed', name); assert.equal(archive.fenced(id), true, name); assert.equal(archive.retired.get(id), undefined, name);
      } finally { clear(); }
      assert.deepEqual(await act('reopen-check'), { ok: true }, `${name} cleared`);
    }
    // A pane that appears after the preflight is caught by the reopen itself.
    assert.deepEqual(await act('reopen-check'), { ok: true });
    process.env.FAKE_SESSIONS = `wc-${id}-lead`;
    try { assert.equal((await act('reopen')).result, 'failed'); assert.equal(archive.fenced(id), true); } finally { delete process.env.FAKE_SESSIONS; }
    assert.deepEqual(await act('reopen'), { ok: true, fence_retired: true }); assert.equal(archive.fenced(id), false);
    assert.deepEqual(await act('reopen-check'), { ok: true }, 'a retired exact fence answers as a replay');
    assert.match((await act('reopen-check', { ...exact, archive_incarnation: 'inc-9' })).error, /no archive fence/);
    assert.match((await act('reopen-check', { ...exact, next_incarnation: 'inc-9' })).error, /no archive fence/);
  } finally { await env.close(); }
});

test('handoff after the confirmed fence accepts only reads, stops and ref association for the exact fence', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`; const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const call = (action, fields) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader).then(r => r.body);
    const exact = { archive_operation_id: 'op-1', archive_incarnation: 'inc-1' };
    // A request naming a fence that does not exist is refused outright.
    assert.match((await call('set-branch', { branch, sha: head, ...exact })).error, /No archive fence/);
    await settled(env, id);
    const refused = [['push', { worktree, branch, sha: head }], ['push', { worktree, branch, sha: head, export_id: 'x', pre_push_remote_tip: null }], ['claim-push', { branch, parent: head, sha: head }],
      ['claim-revoke', { branch, parent: head, sha: head }], ['claim-commit', { parent: head, message: 'm' }], ['fast-forward', { worktree, branch, head }], ['set-branch', { branch, sha: head }],
      ['fast-forward', { worktree, branch, head, archive_operation_id: 'other', archive_incarnation: 'inc-1' }], ['set-branch', { branch, sha: head, archive_operation_id: 'op-1', archive_incarnation: 'other' }]];
    for (const [action, fields] of refused) { const body = await call(action, fields); assert.equal(body.result, 'failed', `${action} ${JSON.stringify(fields)}`); assert.match(body.error, /archived|fence/); }
    assert.deepEqual(await fs.readdir(path.join(root, 'origin.git', 'refs', 'heads')).catch(() => []), ['main'], 'nothing reached the remote');
    // Reads, the drain question, stops and the reopen preflight stay open.
    assert.equal((await call('claim-state', { branch, parent: head, sha: head })).drained, true);
    assert.equal(typeof (await call('known', { head })).known, 'boolean'); assert.ok(Array.isArray((await call('running', {})).names));
    assert.equal((await call('inspect', { branch, head })).repository === undefined, false);
    // Finishing ref association for the exact fence is allowed once the checkout no longer holds the branch.
    assert.equal((await confirm(env, id, 'preserve')).status, 200);
    assert.deepEqual(await call('set-branch', { branch, sha: head, ...exact }), { result: 'ok' });
    const retired = await call('reopen', { archive_operation_id: 'op-1', archive_incarnation: 'inc-1', next_incarnation: 'inc-2' }); assert.equal(retired.fence_retired, true);
    assert.match((await call('set-branch', { branch, sha: head, ...exact })).error, /No archive fence/);
    assert.deepEqual(await call('set-branch', { branch, sha: head }), { result: 'ok' }, 'an unfenced thread keeps its ordinary behaviour');
  } finally { await env.close(); }
});

test('aside starts are attributable to a thread, fenced, tracked while admitted and stopped by exact evidence', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-aside'; await start(env, { thread_id: id, token: 'aside-lead' }); const asides = env.instance.asideTurns; const cwd = env.instance.sessions[`wc-${id}-lead`].worktree;
    asides.run = async () => {}; // never spawn a CLI
    const uuid = () => crypto.randomUUID();
    const body = (turn, extra = {}) => ({ turn_id: turn, provider: 'claude', mode: 'fork', from: 'parent', new_id: uuid(), cwd, model: 'test-model', prompt: 'hi', account_dir: null, ...extra });
    const post = payload => api(env, 'POST', '/v1/aside-turns', payload, hubHeader);
    // Admitted before the fence, with the hub's thread: tracked by exact scope and stopped by it, though the hub never named it.
    const named = uuid(); const first = await post(body(named, { thread_id: id })); assert.equal(first.status, 202, JSON.stringify(first.body));
    // Attributable without a hub field too: the checkout it runs in names the thread.
    const derived = uuid(); assert.equal((await post(body(derived))).status, 202);
    assert.deepEqual(asides.forThread(id).sort(), [named, derived].sort());
    assert.equal((await post(body(uuid(), { thread_id: 'someone-else' }))).status, 400, 'a thread that disagrees with the checkout is refused');
    const stopped = await settled(env, id); assert.equal(stopped.body.stopped, true, JSON.stringify(stopped.body));
    for (const turn of [named, derived]) { assert.equal(asides.turns[turn].state, 'failed'); assert.equal(asides.turns[turn].error, 'stopped'); assert.equal(env.instance.archiveConfirmed.record(id).manifest.asides[turn], 'stopped'); }
    // Fenced: neither the hub's thread nor the checkout can start another.
    for (const extra of [{ thread_id: id }, {}]) { const late = uuid(); const refused = await post(body(late, extra)); assert.equal(refused.status, 409, JSON.stringify(refused.body)); assert.equal(asides.turns[late], undefined); }
    // An unknown id from the hub is recorded stopped, so a later start under it does nothing.
    const ghost = uuid(); assert.equal((await settled(env, id, { aside_turn_ids: [ghost] })).body.stopped, true); assert.equal(asides.turns[ghost].state, 'failed');

    // Admitted before the fence but still being admitted when it lands: the stop waits, and the start ends without a turn.
    const other = 'cf-aside2'; await start(env, { thread_id: other, token: 'aside-lead2' }); const cwd2 = env.instance.sessions[`wc-${other}-lead`].worktree;
    const gate = createMockGate('aside admission'); const timer = setTimeout(() => gate.release(), 4000); timer.unref(); asides.admit = async () => { await gate.hold(); };
    const slow = uuid(); const starting = post(body(slow, { cwd: cwd2, thread_id: other })); await gate.waitForReady(Promise.race([starting, nap(1000)]));
    const waiting = await confirm(env, other, 'stop'); assert.equal(waiting.body.stopped, false); assert.equal(waiting.body.legacy_drained, false);
    assert.ok(waiting.body.pending.some(p => p.code === 'admission_in_flight'), JSON.stringify(waiting.body));
    assert.equal((await confirm(env, other, 'preserve')).status, 409);
    gate.release(); const landed = await starting; assert.equal(landed.status, 409, JSON.stringify(landed.body)); assert.equal(asides.turns[slow], undefined);
    assert.equal((await settled(env, other)).body.stopped, true);
    assert.deepEqual(asides.forThread(other), []);
  } finally { await env.close(); }
});

test('confirmed Archive drains a scoped handoff stop and refuses another cleanup after its fence', async () => {
  const env = fastDrain(await service(await temp()));
  const gate = createMockGate('handoff cleanup');
  try {
    const id = 'cf-handoff-stop';
    const lead = await start(env, { thread_id: id, token: 'lead-handoff-stop' });
    const stop = env.instance.stop.bind(env.instance);
    let stops = 0;
    env.instance.stop = async name => { stops++; await gate.hold(); return stop(name); };
    const route = `/v1/sessions/${lead.name}?cleanup_thread_id=${id}`;
    assert.equal((await api(env, 'DELETE', route.replace(`=${id}`, '=foreign'), undefined, hubHeader)).status, 409);
    const stopping = api(env, 'DELETE', route, undefined, hubHeader);
    await gate.waitForReady(Promise.race([stopping, nap(1000)]));
    const aside = crypto.randomUUID();
    const waiting = await confirm(env, id, 'stop', { aside_turn_ids: [aside] });
    assert.equal(waiting.body.stopped, false);
    assert.equal(waiting.body.legacy_drained, false);
    assert.ok(waiting.body.pending.some(item => item.code === 'admission_in_flight'));
    assert.equal((await api(env, 'DELETE', route, undefined, hubHeader)).status, 409);
    assert.equal((await api(env, 'DELETE', `/v1/aside-turns/${aside}?cleanup_thread_id=${id}`, undefined, hubHeader)).status, 409);
    assert.equal(env.instance.asideTurns.turns[aside], undefined);
    assert.equal(stops, 1, 'the late DELETE never entered the stop handler');
    gate.release();
    assert.equal((await stopping).status, 200);
    const settledStop = await settled(env, id, { aside_turn_ids: [aside] });
    assert.equal(settledStop.body.stopped, true);
    assert.equal(settledStop.body.legacy_drained, true);
    assert.equal(env.instance.archiveConfirmed.record(id).manifest.asides[aside], 'stopped');
  } finally { gate.release(); await env.close(); }
});

test('confirmed Archive drains an unscoped restart stop once and refuses every late retirement entry point', async () => {
  const env = fastDrain(await service(await temp()));
  const gate = createMockGate('restart stop before its final receipt');
  try {
    const id = 'cf-restart-stop', attempt = 'replacement-attempt';
    const lead = await start(env, { thread_id: id, token: 'restart-source' });
    const next = `wc-${id}-lead-2`;
    const post = (name, body, suffix = '') => api(env, 'POST', `/v1/sessions/${name}/restart${suffix}`, { thread_id: id, ...body }, hubHeader);
    const stop = env.instance.finalizeConfirmedStop.bind(env.instance);
    let finalizations = 0;
    env.instance.finalizeConfirmedStop = async (session, options) => {
      if (session.name === lead.name) { finalizations++; await gate.hold(); }
      return stop(session, options);
    };
    assert.equal((await post(lead.name, { action: 'stop', thread_id: 'another-thread' })).status, 409);
    const admitted = post(lead.name, { action: 'stop' });
    await gate.waitForReady(Promise.race([admitted, nap(1000)]));
    const waiting = await confirm(env, id, 'stop');
    assert.equal(waiting.body.legacy_drained, false);
    assert.equal(waiting.body.stopped, false);
    assert.ok(waiting.body.pending.some(entry => entry.code === 'admission_in_flight'));
    assert.equal((await post(lead.name, { action: 'stop' })).status, 409);
    assert.equal((await post(next, { action: 'retire', restart_attempt: attempt })).status, 409);
    assert.equal((await post(next, { action: 'retire', restart_attempt: attempt }, '?cleanup_thread_id=another-thread')).status, 409);
    assert.equal((await api(env, 'POST', `/v1/sessions/${next}/succession`, { action: 'abort', thread_id: id, attempt_id: attempt }, hubHeader)).status, 409);
    assert.equal((await api(env, 'POST', '/v1/sessions/retire-if-unadmitted', { name: next, thread_id: id, attempt_id: attempt }, hubHeader)).status, 409);
    assert.equal((await api(env, 'DELETE', `/v1/sessions/${lead.name}`, undefined, hubHeader)).status, 409);
    assert.equal((await post(next, { action: 'inspect', restart_attempt: attempt })).status, 200);
    assert.equal(env.instance.isRetiredStart(next, id, attempt), false);
    gate.release();
    assert.equal((await admitted).body.state, 'stopped');
    const done = await settled(env, id);
    assert.equal(done.body.legacy_drained, true);
    assert.equal(done.body.stopped, true);
    assert.equal(finalizations, 1);
  } finally { gate.release(); await env.close(); }
});

test('confirmed archive holds preservation while an admitted writer could still write, around each destructive step', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-late'; const { worktree } = await startedWorktree(env, root, id); const uploads = path.join(env.state, 'uploads', id); await write(path.join(uploads, '1-a.txt'), 'a');
    await settled(env, id); const archive = env.instance.archiveConfirmed; const lead = `wc-${id}-lead`;
    // A keyed tool run admitted before the fence is still finishing: nothing is touched.
    env.instance.toolRuns.set(lead, new Set([{ abort() {} }]));
    const tool = await confirm(env, id, 'preserve', { keep: ['1-a.txt'] }); assert.equal(tool.status, 202); assert.ok(tool.body.pending.some(p => p.code === 'tool_running' && p.location === lead), JSON.stringify(tool.body));
    assert.equal(archive.record(id).released, true); assert.equal((await fs.stat(worktree)).isDirectory(), true); assert.equal(await fs.readFile(path.join(uploads, '1-a.txt'), 'utf8'), 'a');
    env.instance.toolRuns.delete(lead);
    // A writer that appears while the checkout is being removed holds the uploads (asked again after the awaits).
    const realFinish = env.instance.win.archiveFinish.bind(env.instance.win);
    env.instance.win.archiveFinish = async (...args) => { env.instance.uploadRequests.set(id, new Set([{ destroy() {} }])); return realFinish(...args); };
    const held = await confirm(env, id, 'preserve'); assert.equal(held.status, 202, JSON.stringify(held.body)); assert.ok(held.body.pending.some(p => p.code === 'upload_in_flight'), JSON.stringify(held.body));
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' }); assert.equal(await fs.readFile(path.join(uploads, '1-a.txt'), 'utf8'), 'a'); assert.equal(env.instance.archivedThreads.has(id), false);
    env.instance.win.archiveFinish = realFinish; env.instance.uploadRequests.delete(id);
    const done = await confirm(env, id, 'preserve'); assert.equal(done.status, 200, JSON.stringify(done.body)); assert.deepEqual(done.body.kept_files, ['1-a.txt']); await assert.rejects(fs.stat(uploads), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('legacy archive ownership is on disk before its first mutation and leaves nothing behind when it is refused or finished', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-ledger'; await start(env, { thread_id: id, token: 'ledger-lead' });
    const gate = createMockGate('thread lock'); const held = env.instance.withThreadLock(id, () => gate.hold()); await gate.waitForReady(held); const unlock = setTimeout(() => gate.release(), 4000); unlock.unref();
    const legacy = api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    const entry = await until(async () => (await ledgerEntries(env)).find(item => item.kind === 'archive' && item.thread_id === id)); assert.ok(entry, 'persisted while the call has made no change');
    assert.doesNotMatch(await log(env), /kill-session/);
    gate.release(); await held; assert.equal((await legacy).status, 200); assert.deepEqual(await ledgerEntries(env), []);
    // A call the fence refuses never registers.
    await start(env, { thread_id: 'cf-ledger2', token: 'ledger-lead2' }); await settled(env, 'cf-ledger2');
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 'cf-ledger2' }, hubHeader)).status, 409); assert.deepEqual(await ledgerEntries(env), []);
    // If ownership cannot be made durable the call is refused before it changes anything.
    await start(env, { thread_id: 'cf-ledger3', token: 'ledger-lead3' }); env.instance.log = () => {};
    const realWrite = env.instance.writers.atomicWrite; env.instance.writers.atomicWrite = async () => { throw new Error('disk full'); };
    try { const failed = await api(env, 'POST', '/v1/archive', { thread_id: 'cf-ledger3' }, hubHeader); assert.notEqual(failed.status, 200); } finally { env.instance.writers.atomicWrite = realWrite; }
    assert.ok(env.instance.sessions['wc-cf-ledger3-lead']); assert.doesNotMatch(await log(env), /kill-session -t wc-cf-ledger3-lead/);
  } finally { await env.close(); }
});

test('claim-commit and claim-push run under the old fence only with its exact identity and the next incarnation, after the reopen custody check', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`; const archive = env.instance.archiveConfirmed;
    const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const call = (action, fields) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader);
    assert.equal((await call('push', { worktree, branch, sha: head })).body.head, head);
    await settled(env, id);
    const exact = { archive_operation_id: 'op-1', archive_incarnation: 'inc-1', next_incarnation: 'inc-2' };
    // Ordinary claims stay fenced, and so does a claim missing any of the three fields or naming another fence.
    assert.equal((await call('claim-commit', { parent: head, message: 'claim' })).body.result, 'failed');
    assert.equal((await call('claim-commit', { parent: head, message: 'claim', archive_operation_id: 'op-1', archive_incarnation: 'inc-1' })).status, 422);
    assert.equal((await call('claim-commit', { parent: head, message: 'claim', ...exact, archive_operation_id: 'other' })).body.result, 'failed');
    assert.equal((await call('claim-revoke', { branch, parent: head, sha: head, ...exact })).status, 422);
    // The checkout is still in custody: the reopen check refuses the claim too, and nothing is committed.
    const early = await call('claim-commit', { parent: head, message: 'claim', ...exact }); assert.equal(early.body.result, 'failed'); assert.match(early.body.error, /not settled/);
    assert.equal((await confirm(env, id, 'preserve')).status, 200);
    const made = await call('claim-commit', { parent: head, message: 'claim', ...exact }); assert.match(made.body.sha, /^[0-9a-f]{40}$/, JSON.stringify(made.body));
    assert.equal(archive.fenced(id), true, 'the fence stays until the association succeeded');
    // A conflict that appears before the push is caught under the lock.
    env.instance.commands.entries.held = { thread_id: id, state: 'running' };
    try { assert.equal((await call('claim-push', { branch, parent: head, sha: made.body.sha, ...exact })).body.result, 'failed'); } finally { delete env.instance.commands.entries.held; }
    assert.equal(git(['-C', path.join(root, 'origin.git'), 'rev-parse', branch]).stdout.trim(), head);
    const pushed = await call('claim-push', { branch, parent: head, sha: made.body.sha, ...exact }); assert.equal(pushed.body.result, 'landed', JSON.stringify(pushed.body));
    assert.equal(git(['-C', path.join(root, 'origin.git'), 'rev-parse', branch]).stdout.trim(), made.body.sha);
    assert.equal((await call('reopen', exact)).body.fence_retired, true);
    assert.equal((await call('claim-commit', { parent: head, message: 'claim', ...exact })).body.result, 'failed');
  } finally { await env.close(); }
});

test('confirmed archive retains an unbound fatal Kimi session while discovery is inaccessible', async () => {
  const root = await temp(); const env = fastDrain(await service(root));
  const readDir = fs.readdir;
  try {
    const id = 'cf-kimi-discovery';
    const name = `wc-${id}-lead`;
    const accountDir = path.join(root, 'kimi');
    const source = path.join(accountDir, 'sessions/project/provider/agents/main/wire.jsonl');
    const transcript = [
      { type: 'metadata', protocol_version: '1.5' },
      { type: 'turn.prompt', origin: { kind: 'user' }, input: `[wc:role] Lead\nSession: ${name}` },
      { type: 'turn.end', final: true },
    ].map(row => JSON.stringify(row)).join('\n') + '\n';
    await write(source, transcript);
    env.instance.sessions[name] = {
      name, thread_id: id, role: 'lead', cli: 'kimi', status: 'stopped', end_reason: 'fatal',
      account_dir: accountDir, created_at: new Date(Date.now() - 1000).toISOString(), token: 'k', session_instance: 'kimi-held',
    };
    await settled(env, id);
    fs.readdir = async (dir, options) => {
      if (dir === path.join(accountDir, 'sessions')) throw Object.assign(Error('transient access failure'), { code: 'EACCES' });
      return readDir(dir, options);
    };
    const pending = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }, hubHeader);
    assert.equal(pending.status, 202, JSON.stringify(pending.body));
    assert.equal(env.instance.sessions[name].session_instance, 'kimi-held');
    assert.equal(env.instance.archiveConfirmed.record(id).manifest.transcripts[name].state, 'retained');
    fs.readdir = readDir;
    const done = await confirm(env, id, 'preserve');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await fs.readFile(path.join(env.state, 'transcripts', id, `${name}.jsonl`), 'utf8'), transcript);
    assert.equal(env.instance.sessions[name], undefined);
  } finally { fs.readdir = readDir; await env.close(); }
});

test('confirmed Archive retains Claude transcript custody while discovery is inaccessible', async () => {
  const root = await temp(); const env = fastDrain(await service(root));
  const readDir = fs.readdir;
  try {
    const id = 'archive-claude-discovery';
    const name = `wc-${id}-lead`;
    const accountDir = path.join(root, 'claude');
    const cliId = 'claude-archive-session';
    const projects = path.join(accountDir, 'projects');
    const source = path.join(projects, 'project', `${cliId}.jsonl`);
    const transcript = '{"type":"assistant","uuid":"final","message":{"content":"Kept on retry"}}\n';
    await write(source, transcript);
    env.instance.sessions[name] = {
      name, thread_id: id, role: 'lead', cli: 'claude', status: 'stopped', end_reason: 'fatal',
      account_dir: accountDir, cli_session_id: cliId, session_instance: 'claude-held', token: 'test-claude',
    };
    await settled(env, id);
    fs.readdir = async (dir, options) => {
      if (dir === projects) throw Object.assign(Error('temporary project access failure'), { code: 'EACCES' });
      return readDir(dir, options);
    };
    const pending = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }, hubHeader);
    assert.equal(pending.status, 202, JSON.stringify(pending.body));
    assert.equal(env.instance.sessions[name].session_instance, 'claude-held');
    const proof = env.instance.archiveConfirmed.record(id).manifest.transcripts[name];
    assert.equal(proof.state, 'retained');
    assert.match(proof.reason, /EACCES/);
    fs.readdir = readDir;
    const done = await confirm(env, id, 'preserve');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await fs.readFile(path.join(env.state, 'transcripts', id, `${name}.jsonl`), 'utf8'), transcript);
    assert.equal(env.instance.sessions[name], undefined);
  } finally { fs.readdir = readDir; await env.close(); }
});

test('confirmed Archive retains the Codex session while transcript discovery is inaccessible', async () => {
  const root = await temp(); const env = fastDrain(await service(root));
  const readDir = fs.readdir;
  try {
    const id = 'archive-codex-discovery';
    const name = `wc-${id}-lead`;
    const accountDir = path.join(root, 'codex');
    const codexId = '201f9228-d27e-4a2a-aebd-b4aa243cb81f';
    const nested = path.join(accountDir, 'sessions', '2026', '12');
    const source = path.join(nested, `rollout-${codexId}.jsonl`);
    const transcript = '{"type":"event_msg","payload":{"type":"agent_message","message":"Final Codex record"}}\n';
    await write(source, transcript);
    env.instance.sessions[name] = {
      name, thread_id: id, role: 'lead', cli: 'codex', status: 'stopped', end_reason: 'fatal', account_dir: accountDir,
      codex_thread_id: codexId, session_instance: 'codex-held', token: 'test-codex',
    };
    await settled(env, id);
    fs.readdir = async (dir, options) => {
      if (dir === nested) throw Object.assign(Error('temporary Codex directory access failure'), { code: 'EACCES' });
      return readDir(dir, options);
    };
    const pending = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }, hubHeader);
    assert.equal(pending.status, 202, JSON.stringify(pending.body));
    assert.equal(env.instance.sessions[name].session_instance, 'codex-held');
    const proof = env.instance.archiveConfirmed.record(id).manifest.transcripts[name];
    assert.equal(proof.state, 'retained');
    assert.match(proof.reason, /EACCES/);
    assert.equal(await fs.readFile(source, 'utf8'), transcript);
    fs.readdir = readDir;
    const done = await confirm(env, id, 'preserve');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await fs.readFile(path.join(env.state, 'transcripts', id, `${name}.jsonl`), 'utf8'), transcript);
    assert.equal(env.instance.sessions[name], undefined);
  } finally { fs.readdir = readDir; await env.close(); }
});

test('confirmed Archive reads remote checkout plan status before the machine removes it', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true }));
  const { Hub } = require('../../viewer/app/hub.js');
  const archive = require('../../viewer/app/archive-confirmed.js');
  const stateDir = path.join(root, 'viewer');
  const { port: machinePort } = new URL(env.base);
  await write(path.join(stateDir, 'machines.json'), JSON.stringify({ remote: { name: 'remote', address: '127.0.0.1', port: Number(machinePort), secret: hubHeader['x-wheelchair-machine-secret'] } }));
  const hub = new Hub({ stateDir, root: path.resolve(__dirname, '../..') });
  hub.archiveAutoSchedule = false;
  try {
    await hub.state.init();
    const id = '1234abcde567';
    const slug = 'remote-archive';
    const { repo, session, worktree } = await startedWorktree(env, root, id);
    const plan = path.join('docs', 'plans', slug, 'PLAN.md');
    await write(path.join(worktree, plan), 'status: planning\n');
    git(['-C', worktree, 'add', plan]);
    git(['-C', worktree, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'Plan']);
    await write(path.join(worktree, plan), 'status: verifying\n');
    const invalid = await api(env, 'POST', '/v1/plan-files', { thread_id: id, project: repo, worktree: repo, slug, action: 'read-worktree-plan' }, hubHeader);
    assert.deepEqual(invalid.body, { unsafe: true });
    const thread = {
      id, machine: 'remote', title: 'Remote archive', slug, project: repo, branch: `wc/${id}`, worktree,
      default_branch: 'main', last_status: 'planning', cards: [], sent: [], queues: {}, asides: [],
      sessions: [{ ...session, name: session.name, role: 'lead', cli: 'claude', live: true }],
    };
    await hub.save(thread);
    const result = await archive.confirm(hub, id, { confirmation_id: 'remote-plan-archive', incarnation: archive.incarnationOf(await hub.thread(id)) });
    assert.equal(result.status, 202);
    for (let i = 0; i < 10 && !(await hub.thread(id))._archive_operation.complete; i++) await archive.advance(hub, id, { force: true });
    const saved = await hub.thread(id);
    assert.equal(saved._archive_operation.complete, true, JSON.stringify(saved._archive_operation.pending));
    assert.equal(saved.last_status, 'verifying');
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    assert.equal(git(['-C', repo, 'show', `wc/${id}:${plan}`]).stdout, 'status: verifying\n');
  } finally { await hub.close(); await env.close(); }
});

test('staged tracked clear leaves event FIFO and survives a service restart until its original receipt', async () => {
  const root = await temp(); const calls = []; let opened = false;
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const event = JSON.parse(body); calls.push(event);
      if (event.type === 'prompt') opened = true;
      const answer = event.type === 'prompt-cleared'
        ? { delivery_id: event.delivery_id, ...(opened ? { applied: true } : { staged: true }) }
        : { ok: true };
      response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const config = { hub_url: `http://127.0.0.1:${hub.address().port}` };
  let env = await service(root, { config });
  try {
    const clear = await env.instance.spool('events', { type: 'prompt-cleared', legacy_prompt_id: 'p', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.spool('events', { type: 'ready', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    assert.ok(calls.some(event => event.type === 'ready'));
    assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'staged-clears')), [path.basename(clear.file)]);
    await env.close(); env = await service(root, { config });
    await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', legacy_prompt_id: 'p', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    await env.instance.drainSpool('staged-clears');
    assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'staged-clears')), []);
    assert.ok(calls.filter(event => event.type === 'prompt-cleared').every(event => event.delivery_id === clear.payload.delivery_id));
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('journal worker retries isolate threads and retain order within each thread', async () => {
  const root = await temp(); const gate = createMockGate('journal thread a'); const calls = [];
  const reports = ['a1', 'a2', 'b1'].map(id => ({ kind: 'worker', key: id, delivery_id: id, payload: { kind: 'result' }, scope: { thread_id: id[0], reporter: `wc-${id[0]}-worker`, revision: 'rev', report_path: 'report.md' } }));
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const card = JSON.parse(body); calls.push(card.delivery_id);
      const reply = () => { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ id: card.delivery_id })); };
      if (card.delivery_id === 'a1') gate.hold().then(reply); else reply();
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  const original = env.instance.comparison.journal;
  env.instance.comparison.journal = { status: async () => ({ reports }), bindResult: async ({ worker_key, hiddenResultId }) => { reports.find(r => r.key === worker_key).result_id = hiddenResultId; } };
  try {
    const retry = env.instance.retryComparisonWorkerResults(); await gate.waitForReady(retry);
    const deadline = Date.now() + 3000;
    while (!reports[2].result_id && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(reports[2].result_id, 'b1'); assert.ok(!calls.includes('a2'));
    gate.release(); await retry;
    assert.deepEqual(calls.filter(id => id.startsWith('a')), ['a1', 'a2']);
    assert.deepEqual(reports.map(r => r.result_id), ['a1', 'a2', 'b1']);
  } finally { gate.release(); env.instance.comparison.journal = original; await env.close(); await closeHttpServer(hub); }
});

// A hub for the journal tests: authenticated, idempotent by thread and delivery ID, and able to hold or lose a reply.
async function journalHub({ hold = () => null, lose = () => false } = {}) {
  const calls = [], applied = new Map(); let inflight = 0, peak = 0; const perThread = new Map(); let perThreadPeak = 0;
  const server = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', async () => {
      if (request.headers['x-wheelchair-machine-secret'] !== 'correct-secret') { response.writeHead(401); response.end('{}'); return; }
      const card = JSON.parse(body || '{}'); calls.push({ url: request.url, id: card.delivery_id, thread: card.thread_id, kind: card.kind });
      inflight++; peak = Math.max(peak, inflight);
      const now = (perThread.get(card.thread_id) || 0) + 1; perThread.set(card.thread_id, now); perThreadPeak = Math.max(perThreadPeak, now);
      const key = `${card.thread_id}:${card.delivery_id}`; const duplicate = applied.has(key);
      if (!duplicate) applied.set(key, calls.length);
      try {
        const gate = hold(card); if (gate) await gate;
        if (lose(card)) { request.socket.destroy(); return; }
        response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ id: card.delivery_id, ...(duplicate ? { duplicate: true } : {}) }));
      } finally { inflight--; perThread.set(card.thread_id, perThread.get(card.thread_id) - 1); }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, applied, peak: () => peak, perThreadPeak: () => perThreadPeak, close: () => closeHttpServer(server) };
}
const stubReport = (id, created) => ({ kind: 'worker', key: id, delivery_id: id, payload: { kind: 'result' }, created_at: created, scope: { thread_id: id[0], reporter: `wc-${id[0]}-worker`, revision: 'rev', report_path: 'report.md' } });
function stubJournal(env, reports) {
  const original = env.instance.comparison.journal;
  env.instance.comparison.journal = { status: async () => ({ reports }), bindResult: async ({ worker_key, hiddenResultId }) => { reports.find(r => r.key === worker_key).result_id = hiddenResultId; }, rejectWorkerResult: async key => { reports.find(r => r.key === key).abandoned = true; } };
  return () => { env.instance.comparison.journal = original; };
}
async function waitFor(check, ms = 4000) {
  const stop = Date.now() + ms;
  while (Date.now() < stop) {
    if (await check()) return true;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  return false;
}

test('journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once', async () => {
  const root = await temp(); const gates = { a1: createMockGate('a1'), b1: createMockGate('b1') };
  const hub = await journalHub({ hold: card => gates[card.delivery_id]?.hold() });
  const reports = [stubReport('a1', 1), stubReport('a2', 2), stubReport('a3', 3), stubReport('b1', 4), stubReport('c1', 5), stubReport('d1', 6)];
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    const pass = env.instance.drainSpool('cards');
    await waitFor(() => hub.calls.length >= 2); await new Promise(resolve => setTimeout(resolve, 250));
    // A and B hold both slots: nothing else is admitted, and A's next report waits behind a1.
    assert.deepEqual(hub.calls.map(call => call.id), ['a1', 'b1']);
    gates.b1.release();
    await waitFor(() => reports.find(r => r.key === 'c1').result_id);
    // B's slot goes to C at once while A is still stalled, and A's second report still waits.
    assert.equal(reports.find(r => r.key === 'c1').result_id, 'c1'); assert.ok(!hub.calls.some(call => call.id === 'a2'));
    await waitFor(() => reports.find(r => r.key === 'd1').result_id);
    assert.equal(reports.find(r => r.key === 'd1').result_id, 'd1'); assert.ok(!hub.calls.some(call => call.id === 'a2'));
    gates.a1.release(); await pass;
    await env.instance.drainSpool('cards');
    // The long queue did not go ahead of the single report of another thread, and each thread was one at a time.
    assert.ok(hub.calls.findIndex(call => call.id === 'd1') < hub.calls.findIndex(call => call.id === 'a2'));
    assert.deepEqual(hub.calls.filter(call => call.thread === 'a').map(call => call.id), ['a1', 'a2', 'a3']);
    assert.ok(hub.peak() <= 2, `peak ${hub.peak()}`); assert.equal(hub.perThreadPeak(), 1);
    assert.deepEqual(reports.map(r => r.result_id), reports.map(r => r.key));
  } finally { gates.a1.release(); gates.b1.release(); restore(); await env.close(); await hub.close(); }
});

test('one journal pass schedules a bounded number of heads and leaves the rest for the next wake', async () => {
  const root = await temp(); const hub = await journalHub();
  const reports = Array.from({ length: 40 }, (_, i) => { const r = stubReport(`t${i}`, i + 1); r.scope.thread_id = `t${String(i).padStart(2, '0')}`; return r; });
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await env.instance.drainSpool('cards');
    assert.equal(hub.calls.length, 32); assert.equal(reports.filter(r => r.result_id).length, 32);
    await env.instance.drainSpool('cards');
    assert.equal(hub.calls.length, 40); assert.equal(reports.filter(r => !r.result_id).length, 0);
  } finally { restore(); await env.close(); await hub.close(); }
});

test('a pending journal result and ordinary cards of one thread send in stored order and a direct-only card is refused behind them', async () => {
  const root = await temp(); const gate = createMockGate('card c1');
  const hub = await journalHub({ hold: card => (card.kind === 'idea' ? gate.hold() : null) });
  const reports = [];
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await start(env, { role: 'lead', thread_id: 't', token: 'tok' });
    const header = { 'x-wheelchair-session-token': 'tok' };
    const first = await env.instance.spool('cards', { kind: 'idea', session: 'wc-t-lead', thread_id: 't' });
    const result = stubReport('t1', env.instance.orderTime()); result.scope.thread_id = 't'; result.scope.reporter = 'wc-t-worker'; reports.push(result);
    const second = await env.instance.spool('cards', { kind: 'message', session: 'wc-t-lead', thread_id: 't' });
    const other = stubReport('u1', env.instance.orderTime()); other.scope.thread_id = 'u'; reports.push(other);
    const pass = env.instance.drainSpool('cards'); await gate.waitForReady(pass);
    // The older card is held at the hub: the thread's result and later card wait, the other thread's result does not.
    await waitFor(() => other.result_id); assert.equal(other.result_id, 'u1'); assert.equal(result.result_id, undefined);
    // A direct-only card is refused truthfully while older items of its thread are pending; another thread is not.
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, header)).status, 503);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'x', text: 'x' }] }, header)).body.spooled, true);
    // A pending journal result alone, with no card file ahead, also refuses a direct-only card and queues an ordinary one.
    await start(env, { role: 'lead', thread_id: 'v', token: 'vtok' });
    const lone = stubReport('v1', env.instance.orderTime()); lone.scope.thread_id = 'v'; lone.scope.reporter = 'wc-v-worker'; reports.push(lone);
    const alone = { 'x-wheelchair-session-token': 'vtok' };
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, alone)).status, 503);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'y', text: 'y' }] }, alone)).body.spooled, true);
    gate.release();
    await pass;
    const drained = await waitFor(async () => {
      await env.instance.drainSpool('cards');
      const files = await fs.readdir(path.join(env.state, 'spool', 'cards'));
      return files.length === 0 && result.result_id && lone.result_id;
    });
    assert.ok(drained, 'the queued cards and both journal receipts settle');
    const order = hub.calls.filter(call => call.thread === 't' && call.url.endsWith('/cards')).map(call => call.id);
    assert.equal(order[0], first.payload.delivery_id); assert.equal(order[1], 't1'); assert.equal(order[2], second.payload.delivery_id);
    assert.equal(order.length, 4); assert.equal(result.result_id, 't1');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
  } finally { gate.release(); restore(); await env.close(); await hub.close(); }
});

test('real durable journal: B gets a bound receipt while A is stalled, and A replays its exact lost report once after a restart', async () => {
  const root = await temp(); const gate = createMockGate('worker a1 at the hub');
  let lost = true;
  // The hub records A's first report durably, holds it, then drops the reply.
  const hub = await journalHub({ hold: card => (card.thread_id === 'ta' && card.comparison_result?.revision && lost ? gate.hold() : null), lose: card => { if (card.thread_id === 'ta' && lost) { return true; } return false; } });
  const config = { hub_url: hub.url };
  const repos = {};
  for (const thread of ['ta', 'tb']) {
    const repo = path.join(root, `repo-${thread}`); await fs.mkdir(repo, { recursive: true });
    git(['-C', repo, 'init', '-q']); git(['-C', repo, 'config', 'user.name', 'Test']); git(['-C', repo, 'config', 'user.email', 'test@example.test']);
    repos[thread] = repo;
  }
  const commit = async (thread, text) => { await fs.writeFile(path.join(repos[thread], 'report.md'), `# Report\n${text}\n`); git(['-C', repos[thread], 'add', 'report.md']); git(['-C', repos[thread], 'commit', '-qm', text]); return git(['-C', repos[thread], 'rev-parse', 'HEAD']).stdout.trim(); };
  let env = await service(root, { config, realGit: true });
  const build = { mode: 'comparison', run_id: 'run', approval_id: 'approval' };
  const worker = thread => ({ name: `wc-${thread}-worker`, thread_id: thread, role: 'worker', cli: 'claude', status: 'ready', token: `${thread}-token`, attempt_id: `${thread}-attempt`, started_by: `wc-${thread}-sub`, session_instance: `${thread}-instance`, worktree: repos[thread], comparison_launch: 'started', comparison_build: build, comparison_report: { task: 'T1', acceptance_id: `${thread}-accept` }, created_at: '2026-01-01T00:00:00Z' });
  const arm = async e => {
    e.instance.sessions = { 'wc-ta-worker': worker('ta'), 'wc-tb-worker': worker('tb') };
    e.instance.liveTmux = () => new Set(['wc-ta-worker', 'wc-tb-worker']); e.instance.comparisonPaneMatches = () => true;
    await e.instance.persistSessions();
  };
  const post = (e, thread, body) => api(e, 'POST', '/v1/agent/cards', body, { 'x-wheelchair-session-token': `${thread}-token` });
  const result = (rev, summary) => ({ kind: 'result', task: 'T1', outcome: 'done', summary, report: 'report.md', commit: rev });
  const state = async e => (await e.instance.comparison.journal.status()).reports;
  try {
    await arm(env);
    const a1 = await commit('ta', 'a1'), b1 = await commit('tb', 'b1');
    const heldA = post(env, 'ta', result(a1, 'A one'));
    await gate.waitForReady(heldA);
    // B is a separate thread: it is answered and bound while A is held at the hub.
    const bAnswer = await post(env, 'tb', result(b1, 'B one'));
    assert.equal(bAnswer.status, 200, JSON.stringify(bAnswer.body));
    let reports = await state(env);
    const b = reports.find(r => r.scope.thread_id === 'tb'), a = reports.find(r => r.scope.thread_id === 'ta');
    assert.equal(b.result_id, b.delivery_id); assert.equal(bAnswer.body.id, b.delivery_id); assert.equal(a.result_id, null);
    // A's next result is journaled at once but does not overtake a1 or send while a1 is in flight.
    const a2 = await commit('ta', 'a2');
    const second = await post(env, 'ta', result(a2, 'A two'));
    assert.equal(second.status, 202); assert.equal(second.body.spooled, true);
    assert.equal(hub.calls.filter(call => call.thread === 'ta').length, 1);
    // The hub already has a1; the reply is lost.
    gate.release(); const first = await heldA; assert.equal(first.status, 202); assert.equal(first.body.spooled, true);
    reports = await state(env);
    assert.equal(reports.filter(r => r.scope.thread_id === 'ta' && !r.result_id).length, 2);
    assert.equal(hub.applied.size, 2);
    // Restart: the reports are replayed from disk with the same identities, one hub application each.
    await env.close(); lost = false; env = await service(root, { config, realGit: true }); await arm(env);
    await env.instance.drainSpool('cards');
    reports = await state(env);
    assert.equal(reports.length, 3); assert.ok(reports.every(r => r.result_id === r.delivery_id), JSON.stringify(reports.map(r => [r.scope.thread_id, r.result_id])));
    const aIds = reports.filter(r => r.scope.thread_id === 'ta').map(r => r.delivery_id);
    assert.deepEqual(hub.calls.filter(call => call.thread === 'ta').map(call => call.id), [aIds[0], aIds[0], aIds[1]]);
    assert.equal(hub.applied.size, 3); assert.equal(new Set(hub.calls.map(call => call.id)).size, 3);
    const total = hub.calls.length; await env.instance.drainSpool('cards'); assert.equal(hub.calls.length, total);
    assert.equal(JSON.stringify(hub.calls).includes('A one'), false);
  } finally { gate.release(); await env.close(); await hub.close(); }
});

test('staged clear keeps its exact identity and generation, holds for an unrelated or missing open, and ends once after a lost reply and restart', async () => {
  const root = await temp(); const calls = []; const opened = new Set(); const applied = new Set(); let lose = false;
  const hub = http.createServer((request, response) => {
    if (request.method !== 'POST' || request.url !== '/api/machine/events') {
      response.writeHead(404); response.end(); return;
    }
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const event = JSON.parse(body); calls.push(event);
      if (event.type === 'prompt') opened.add(`${event.legacy_prompt_id}:${event.pane_generation}`);
      let answer = { ok: true };
      if (event.type === 'prompt-cleared') {
        const matched = opened.has(`${event.legacy_prompt_id}:${event.pane_generation}`) || applied.has(event.delivery_id);
        if (matched) applied.add(event.delivery_id);
        answer = { delivery_id: event.delivery_id, legacy_prompt_id: event.legacy_prompt_id, ...(matched ? { applied: true } : { staged: true }) };
        if (matched && lose) { request.socket.destroy(); return; }
      }
      response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const config = { hub_url: `http://127.0.0.1:${hub.address().port}` };
  const staged = e => path.join(e.state, 'spool', 'staged-clears');
  let env = await service(root, { config });
  try {
    const unrelated = await fetch(`${config.hub_url}/unrelated`, { signal: AbortSignal.timeout(5000) });
    assert.equal(unrelated.status, 404);
    const clear = await env.instance.spool('events', { type: 'prompt-cleared', legacy_prompt_id: 'p1', pane_generation: 7, session: 'wc-t-lead', thread_id: 't', prepared: true });
    const clears = () => calls.filter(event => event.type === 'prompt-cleared');
    await env.instance.spool('events', { type: 'ready', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    // The clear left the ordinary FIFO and the event behind it was not held up.
    assert.ok(calls.some(event => event.type === 'ready'));
    assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]); assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'events')), []);
    // An unrelated prompt (another ID, another generation) and repeated passes without a match change nothing.
    for (const open of [{ legacy_prompt_id: 'other', pane_generation: 7 }, { legacy_prompt_id: 'p1', pane_generation: 6 }]) {
      await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', session: 'wc-t-lead', thread_id: 't', prepared: true, ...open });
      await env.instance.drainSpool('events'); await env.instance.drainSpool('staged-clears'); await env.instance.drainSpool('staged-clears');
    }
    assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]);
    assert.ok(clears().length >= 3); assert.ok(clears().every(event => event.delivery_id === clear.payload.delivery_id && event.pane_generation === 7 && event.legacy_prompt_id === 'p1'));
    assert.equal(applied.size, 0);
    // The matching open arrives, but the hub's terminal reply is lost, and the service restarts.
    await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', legacy_prompt_id: 'p1', pane_generation: 7, session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events'); lose = true;
    await env.instance.drainSpool('staged-clears');
    assert.equal(applied.size, 1); assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]);
    await env.close(); lose = false; env = await service(root, { config });
    await env.instance.drainSpool('staged-clears');
    // The replay is the original clear and ends it terminally, once.
    assert.deepEqual(await fs.readdir(staged(env)), []); assert.deepEqual([...applied], [clear.payload.delivery_id]);
    const total = calls.length; await env.instance.drainSpool('staged-clears'); await env.instance.drainSpool('events'); assert.equal(calls.length, total);
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('journal relay takes one report from each waiting thread before a long queue sends its second', async () => {
  const root = await temp(); const hub = await journalHub();
  const reports = ['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'c1', 'd1'].map((id, i) => stubReport(id, i + 1));
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await env.instance.drainSpool('cards');
    const order = hub.calls.map(call => call.id);
    assert.deepEqual(new Set(order.slice(0, 4)), new Set(['a1', 'b1', 'c1', 'd1']), order.join());
    assert.deepEqual(order.filter(id => id[0] === 'a'), ['a1', 'a2', 'a3', 'a4', 'a5']);
    assert.ok(hub.peak() <= 2);
  } finally { restore(); await env.close(); await hub.close(); }
});

test('Codex original-turn reader requires exact raw source and ignores later answers', async () => {
  const { readOriginalTurn } = require('../../connectors/codex/original-turn');
  const root = await temp();
  const file = path.join(root, 'sessions', '2026', 'rollout-original-session.jsonl');
  const args = { accountDir: root, file, sessionId: 'original-session', turnId: 'original-turn', cwd: '/checkout' };
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  const meta = row('session_meta', { id: 'original-session', cwd: '/checkout' });
  const start = row('event_msg', { type: 'task_started', turn_id: 'original-turn' });
  const finish = row('event_msg', { type: 'task_complete', turn_id: 'original-turn', last_agent_message: 'original report' });
  const later = row('event_msg', { type: 'task_started', turn_id: 'later' })
    + row('event_msg', { type: 'task_complete', turn_id: 'later', last_agent_message: 'later answer' });
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, meta + start);
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, meta + start + finish + later);
  assert.deepEqual(await readOriginalTurn(args), { state: 'found', text: 'original report' });
  assert.equal((await readOriginalTurn({ ...args, baseline: Buffer.byteLength(meta + start) })).state, 'unresolved');
  assert.equal((await readOriginalTurn({ ...args, baseline: 1 })).state, 'unresolved');
  assert.equal((await readOriginalTurn({ ...args, sourceIdentity: { dev: -1, ino: -1 } })).state, 'unresolved');
  await write(file, meta + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, meta + start + row('event_msg', { type: 'task_complete', turn_id: 'original-turn' }) + later);
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, row('session_meta', { id: 'original-session', session_id: 'other-session', cwd: '/checkout' }) + start + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, row('session_meta', { id: 'other-session', cwd: '/checkout' }) + start + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, meta + start + row('event_msg', { type: 'task_complete', turn_id: 'later', last_agent_message: 'wrong' }) + finish);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
});

test('legacy verifier Stop preserves its original delivery across competing hooks and restart', async () => {
  const root = await temp(), hub = await hubServer();
  const config = { hub_url: hub.url };
  let env = await service(root, { pane: readyCodex, config });
  const verifierThread = 'originalreport';
  const reporter = 'wc-originalreport-verifier';
  const token = 'verifier-token';
  const auth = { 'x-wheelchair-session-token': token };
  const revision = 'a'.repeat(40);
  const binding = {
    run_id: 'run', approval_id: 'approval', role: 'verifier', reporter, attempt_id: 'attempt',
    started_by: 'wc-originalreport-sub-lead', revision, round_id: 'round', slot: 1, pass: 1,
  };
  const originalId = crypto.randomUUID();
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  const events = () => hub.calls.filter(call => call.path.endsWith('/events')).map(call => JSON.parse(call.body));
  try {
    await start(env, { thread_id: verifierThread, role: 'verifier', name: reporter, cli: 'codex', token });
    const session = env.instance.sessions[reporter];
    session.account_dir = path.join(root, 'account');
    session.attempt_id = binding.attempt_id;
    session.started_by = binding.started_by;
    session.comparison_build = { mode: 'comparison', run_id: binding.run_id, approval_id: binding.approval_id };
    session.comparison_report = { revision, round_id: binding.round_id, slot: 1, pass: 1, slot_count: 1 };
    await env.instance.persistSessions();
    await start(env, { thread_id: 'otherowner', token: 'other-token' });
    const rollout = path.join(session.account_dir, 'sessions', '2026', 'rollout-provider-session.jsonl');
    const stop = (turn, overrides = {}) => ({
      type: 'turn-ended', 'thread-id': 'provider-session', 'turn-id': turn,
      'input-messages': ['[wc:role] Role: verifier\nCheck the build.'],
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
      ...overrides,
    });
    const spoolDir = path.join(env.state, 'spool', 'events');
    const stage = async (turn, deliveryId, offset, overrides = {}) => {
      const filename = `${String(Date.now() + offset).padStart(15, '0')}-${deliveryId}.json`;
      await write(path.join(spoolDir, filename), JSON.stringify({ ...stop(turn, overrides), session: reporter }));
    };
    session.managed_turn = { suppressed_turn_ids: ['suppressed'] };
    // Keep the older original staged until the competing live POST has arrived.
    const drain = env.instance.drainSpool.bind(env.instance);
    env.instance.drainSpool = async () => {};
    await stage('stale', crypto.randomUUID(), -100, { session_instance: crypto.randomUUID() });
    await stage('suppressed', crypto.randomUUID(), -75);
    await stage('original', originalId, -50);
    const later = await api(env, 'POST', '/v1/agent/hooks', stop('live-later'), auth);
    assert.equal(later.status, 202);
    assert.equal(later.body.deferred, true);
    env.instance.drainSpool = drain;
    await stage('raw-later', crypto.randomUUID(), 0);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended' }, { 'x-wheelchair-session-token': 'other-token' });
    await env.instance.drainSpool('events');
    assert.ok(events().some(event => event.thread_id === 'otherowner' && event.type === 'turn-ended'));
    assert.equal(events().some(event => event.session === reporter && event.type === 'turn-ended'), false);

    const request = { thread_id: verifierThread, session: reporter, event_id: originalId, binding };
    const lookup = (body = request, headers = hubHeader) => api(env, 'POST', '/v1/report-lookup', body, headers);
    assert.equal((await lookup()).body.state, 'pending');
    assert.equal((await lookup(request, auth)).status, 401);
    env.instance.closingThreads.set(verifierThread, 1);
    assert.equal((await api(env, 'POST', '/v1/agent/hooks', stop('archived-later'), auth)).body.ignored, true);
    await env.instance.drainSpool('events');
    assert.equal((await lookup()).body.state, 'unresolved');
    env.instance.closingThreads.delete(verifierThread);
    await write(rollout, '');
    await env.close();
    env = await service(root, { pane: readyCodex, config });
    await write(rollout, '{broken json}\n');
    await env.instance.drainSpool('events');
    assert.equal((await lookup()).body.state, 'pending');

    const turn = (id, answer, marker = '') => row('event_msg', { type: 'task_started', turn_id: id })
      + (marker ? row('event_msg', { type: 'user_message', message: marker }) : '')
      + row('event_msg', { type: 'task_complete', turn_id: id, last_agent_message: answer });
    await write(rollout, row('session_meta', { id: 'provider-session', cwd: session.worktree })
      + turn('original', 'VERDICT: PASSED\nOriginal evidence', '[wc:role] Role: verifier\nCheck the build.')
      + turn('live-later', 'Wrong live answer') + turn('raw-later', 'Wrong replay answer'));
    await env.instance.drainSpool('events');
    const completions = events().filter(event => event.session === reporter && event.type === 'turn-ended');
    assert.equal(completions.length, 1);
    assert.deepEqual(completions[0].report_lookup, { event_id: originalId });
    assert.equal(completions[0].delivery_id, originalId);
    assert.doesNotMatch(JSON.stringify(completions), /Original evidence|Wrong live answer|Wrong replay answer|rollout-provider-session/);
    assert.deepEqual((await lookup()).body, { state: 'found', text: 'VERDICT: PASSED\nOriginal evidence' });
    assert.equal((await lookup({ ...request, binding: { ...binding, slot: 2 } })).body.state, 'unresolved');
    assert.equal((await lookup({ ...request, event_id: crypto.randomUUID() })).body.state, 'unresolved');
  } finally { await env.close(); await hub.close(); }
});

test('legacy verifier Stop exhaustion after a verifier stops relays one observation and retains exact lookup', async () => {
  const root = await temp(), hub = await hubServer();
  const config = { hub_url: hub.url };
  let env = await service(root, { pane: readyCodex, config });
  const threadId = 'exhaustedreport', reporter = 'wc-exhaustedreport-verifier', token = 'exhausted-token';
  const binding = {
    role: 'verifier', reporter, attempt_id: 'exhausted-attempt', started_by: 'wc-exhaustedreport-sub-lead',
    run_id: 'exhausted-run', approval_id: 'approval', revision: 'b'.repeat(40), round_id: 'round', slot: 1, pass: 1,
  };
  const deliveries = () => hub.calls.filter(call => call.path.endsWith('/events'))
    .map(call => ({ ...JSON.parse(call.body), status: call.status })).filter(event => event.session === reporter);
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  try {
    await start(env, { thread_id: threadId, role: 'verifier', name: reporter, cli: 'codex', token });
    const session = env.instance.sessions[reporter];
    session.account_dir = path.join(root, 'account');
    session.attempt_id = binding.attempt_id;
    session.started_by = binding.started_by;
    session.comparison_build = { mode: 'comparison', run_id: binding.run_id, approval_id: binding.approval_id };
    session.comparison_report = { revision: binding.revision, round_id: binding.round_id, slot: 1, pass: 1, slot_count: 1 };
    session.codex_thread_id = 'bound-session';
    session.source_transcript = path.join(session.account_dir, 'sessions', '2026', 'rollout-bound-session.jsonl');
    await write(session.source_transcript, '');
    await env.instance.persistSessions();

    // Exercise the real notify bridge. Its live POST must adopt the raw spool receipt it staged.
    const packet = JSON.stringify({
      type: 'agent-turn-complete', 'thread-id': 'bound-session', 'turn-id': 'original',
      'last-assistant-message': 'Inline answer must stay private.', transcript_path: session.source_transcript,
    });
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), env.state, token, 'codex', reporter], {
        env: { ...process.env, TMUX_PANE: '%4', WHEELCHAIR_ACCOUNT: session.account, WHEELCHAIR_PANE_GENERATION: String(session.pane_generation) },
        stdio: ['pipe', 'ignore', 'inherit'],
      });
      trackChild(child);
      child.on('error', reject);
      child.on('exit', code => code === 0 ? resolve() : reject(new Error(`notify exited ${code}`)));
      child.stdin.end(packet);
    });
    await env.instance.drainSpool('events');
    const original = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(original.phase, 'reserved');
    assert.equal(original.launch.pane_id, '%4');
    assert.equal(original.source.turnId, 'original');
    assert.ok(original.source.sourceIdentity?.ino);
    const spoolDir = path.join(env.state, 'spool', 'events');
    assert.deepEqual((await fs.readdir(spoolDir)).filter(name => name.endsWith('.json')), [original.raw_file]);

    session.compacting = { started_at: new Date().toISOString() };
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    session.compacting = null;
    session.status = 'switching';
    session.pane_generation += 1;
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    session.status = 'ready';
    const newer = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended', 'thread-id': 'bound-session', 'turn-id': 'newer-pane-turn',
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
    }, { 'x-wheelchair-session-token': token });
    assert.equal(newer.body.ignored, true);
    assert.equal((await env.instance.verifierReports.find(threadId, binding)).event_id, original.event_id);
    session.status = 'stopped';
    session.stopped_at = new Date().toISOString();
    await env.instance.persistSessions();
    await env.close();
    env = await service(root, { pane: readyCodex, config });
    env.instance.verifierReports.now = () => original.retry_until - 1;
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    assert.equal(deliveries().some(event => ['turn-ended', 'verifier-report-unresolved'].includes(event.type)), false);

    await write(session.source_transcript, '{unreadable}\n');
    let time = original.retry_until + 1;
    env.instance.verifierReports.now = () => time;
    hub.setStatus(503);
    await env.instance.drainSpool('events');
    const observation = deliveries().find(event => event.type === 'verifier-report-unresolved');
    assert.equal(observation.status, 503);
    assert.notEqual(observation.delivery_id, original.event_id);
    assert.deepEqual(observation.report_lookup, { event_id: original.event_id });
    assert.deepEqual(observation.binding, binding);
    assert.equal(observation.session_instance, session.session_instance);
    assert.equal(Object.hasOwn(observation, 'turn_end_seq'), false);
    assert.doesNotMatch(JSON.stringify(observation), /Inline answer|rollout-bound-session|\{unreadable\}/);
    assert.equal((await fs.readdir(spoolDir)).some(name => name === original.raw_file), false);
    assert.equal(env.instance.sessions[reporter].turn_end_seq || 0, 0);

    await env.close();
    hub.setStatus(200);
    env = await service(root, { pane: readyCodex, config });
    env.instance.verifierReports.now = () => time;
    const resumed = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(resumed.notice.acknowledged, true);
    const late = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended', 'thread-id': 'bound-session', 'turn-id': 'later', 'last-assistant-message': 'Wrong answer',
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
    }, { 'x-wheelchair-session-token': token });
    assert.equal(late.status, 202);
    const notices = deliveries().filter(event => event.type === 'verifier-report-unresolved');
    assert.ok(notices.some(event => event.status === 200));
    assert.deepEqual(new Set(notices.map(event => event.delivery_id)), new Set([observation.delivery_id]));

    const request = { thread_id: threadId, session: reporter, event_id: original.event_id, binding };
    const lookup = (body = request) => api(env, 'POST', '/v1/report-lookup', body, hubHeader);
    assert.equal((await lookup()).body.state, 'unresolved');
    assert.equal((await lookup({ ...request, event_id: observation.delivery_id })).body.state, 'unresolved');
    const turn = (turn_id, last_agent_message) => row('event_msg', { type: 'task_started', turn_id })
      + row('event_msg', { type: 'task_complete', turn_id, last_agent_message });
    await write(session.source_transcript, row('session_meta', { id: 'bound-session', cwd: session.worktree })
      + turn('original', 'Bound original report') + turn('later', 'Later report'));
    time = resumed.next_probe_at + 1;
    await env.instance.verifierReports.tick();
    assert.ok((await env.instance.verifierReports.find(threadId, binding)).proof?.digest);
    assert.deepEqual((await lookup({ ...request, file: path.join(root, 'wrong.jsonl') })).body, { state: 'found', text: 'Bound original report' });
    assert.equal(deliveries().some(event => event.type === 'turn-ended'), false);
    time = resumed.expires_at;
    assert.deepEqual((await lookup()).body, { state: 'unresolved', reason: 'Original source recovery expired.' });
    const expired = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(expired.event_id, original.event_id);
    assert.equal(expired.phase, 'expired');
    assert.equal(expired.source, undefined);
  } finally { await env.close(); await hub.close(); }
});

test('launch replies before a same-thread ready callback can acquire the hub lock', { timeout: 15000 }, async () => {
  const env = await service(await temp());
  let release, started;
  const pending = new Promise(resolve => { release = resolve; });
  const attempted = new Promise(resolve => { started = resolve; });
  const original = env.instance.drainSpool.bind(env.instance);
  env.instance.drainSpool = async kind => {
    if (kind !== 'events') return original(kind);
    started();
    await pending;
  };
  // Simulate the hub holding the thread lock until POST /sessions answers.
  // The timer only bounds a regression that would otherwise deadlock teardown.
  const fallback = setTimeout(release, 8000);
  let released = false;
  pending.then(() => { released = true; });
  try {
    const lead = await start(env);
    assert.equal(lead.status, 'ready');
    await attempted;
    assert.equal(released, false, 'launch waited for its own event');
    const dir = path.join(env.state, 'spool', 'events');
    const files = (await fs.readdir(dir)).filter(file => file.endsWith('.json'));
    const saved = await Promise.all(files.map(async file => JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'))));
    assert.equal(saved.filter(event => event.type === 'ready' && event.session === lead.name).length, 1);
  } finally {
    clearTimeout(fallback);
    release();
    await env.close();
  }
});

test('one event spool pass reads each large payload once for scheduling and once for dispatch', async t => {
  const stateDir = await temp();
  const machine = new MachineService({ stateDir, win: noWsl });
  machine.config = { hub_url: 'http://unused.invalid' };
  machine.startingUp = false;
  const dir = path.join(stateDir, 'spool', 'events');
  await fs.mkdir(dir, { recursive: true });
  const count = 27;
  for (let i = 0; i < count; i++) await machine.spool('events',
    { prepared: true, thread_id: 'test', order: i, text: 'x'.repeat(256 * 1024) });
  const read = fs.readFile;
  let reads = 0;
  t.mock.method(fs, 'readFile', async (file, ...args) => {
    if (typeof file === 'string' && path.dirname(file) === dir) reads++;
    return read(file, ...args);
  });
  const sent = [];
  machine.drainSpoolNow = async (kind, file) => {
    const target = path.join(dir, file);
    sent.push(JSON.parse(await fs.readFile(target, 'utf8')).order);
    await fs.unlink(target);
    if (sent.length === 2) await machine.spool(kind, { prepared: true, thread_id: 'test', order: count });
  };
  const start = performance.now();
  await machine.drainSpool('events');
  t.diagnostic(JSON.stringify({ files: sent.length, reads, elapsedMs: Math.round(performance.now() - start) }));
  assert.deepEqual(sent, Array.from({ length: count + 1 }, (_, i) => i));
  assert.equal(reads, 2 * sent.length);
});

test('an event with changed ownership cannot use the earlier thread reservation', async () => {
  const stateDir = await temp();
  const machine = new MachineService({ stateDir, win: noWsl });
  machine.config = { hub_url: 'http://unused.invalid' };
  const queued = await machine.spool('events', { prepared: true, thread_id: 'new' });
  for (const old of [null, 'prior']) {
    assert.equal(await machine.drainSpoolNow('events', path.basename(queued.file), old), 'reroute');
    assert.deepEqual(JSON.parse(await fs.readFile(queued.file, 'utf8')), queued.payload);
  }
});

test('failed worker launch removes its newly created orphan worktree and branch', async () => {
  const root = await temp();
  const repo = path.join(root, 'repo');
  const origin = path.join(root, 'origin.git');
  await fs.mkdir(repo, { recursive: true });
  const git = args => {
    const res = require('node:child_process').spawnSync('/usr/bin/git', args, { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    return res.stdout.trim();
  };
  git(['init', '--bare', origin]);
  git(['init', '--initial-branch=main', repo]);
  git(['-C', repo, 'config', 'user.name', 'Test']);
  git(['-C', repo, 'config', 'user.email', 'test@example.test']);
  await write(path.join(repo, 'README.md'), 'hello\n');
  git(['-C', repo, 'add', '.']);
  git(['-C', repo, 'commit', '-m', 'init']);
  git(['-C', repo, 'remote', 'add', 'origin', origin]);
  git(['-C', repo, 'push', '-u', 'origin', 'main']);

  const env = await service(root, { realGit: true });
  try {
    const lead = await start(env, { cli: 'codex', role: 'lead', thread_id: 'orphan', token: 'lead-tok', project_dir: repo, project: 'repo' });
    const workerBranch = 'wc/orphan/w-fail';
    const workerWorktree = path.join(env.state, 'worktrees', 'repo', 'orphan-w-fail');
    const result = await api(env, 'POST', '/v1/sessions', {
      role: 'worker',
      cli: 'codex',
      thread_id: 'orphan',
      token: 'worker-tok',
      started_by: lead.name,
      project_dir: repo,
      project: 'repo',
      branch: workerBranch,
      from_branch: lead.branch,
      worktree: workerWorktree,
      required_native_protocol: 1,
    }, hubHeader);
    assert.equal(result.status, 409, JSON.stringify(result.body));
    await assert.rejects(fs.stat(workerWorktree), { code: 'ENOENT' });
    const branchCheck = require('node:child_process').spawnSync('/usr/bin/git', ['-C', repo, 'rev-parse', '--verify', `refs/heads/${workerBranch}`], { encoding: 'utf8' });
    assert.notEqual(branchCheck.status, 0, 'orphan worker branch should be deleted');
  } finally {
    await env.close();
  }
});
