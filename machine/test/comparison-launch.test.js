'use strict';
// Keep service instances independent of the host's WSL and interop setup.
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../service.js');
const { createComparisonJournal } = require('../lib/comparison-custody');
const { makeTemp } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');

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
const readyClaude = 'bypass permissions on\n❯ Try anything\n';
const machineVersion = 'a'.repeat(40);
const otherVersion = 'b'.repeat(40);

async function temp() { return makeTemp('wheelchair-machine-test-'); }
async function write(file, data, mode) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, data, { mode }); }
async function fakeBin(root) {
  const bin = path.join(root, 'bin');
  const log = path.join(root, 'commands.log');
  const tmux = path.join(root, 'tmux');
  await fs.mkdir(tmux, { recursive: true });
  const script = `#!/usr/bin/env bash
set -eu
echo "$(basename "$0") $*" >> "$FAKE_LOG"
case "$(basename "$0"):$1" in
  tmux:capture-pane) printf '%s' '${readyClaude}' ;;
  tmux:list-sessions)
    if [ -f "$FAKE_TMUX_DIR/unknown" ]; then echo 'tmux unavailable' >&2; exit 1; fi
    for file in "$FAKE_TMUX_DIR"/wc-*; do [ ! -f "$file" ] || basename "$file"; done ;;
  tmux:new-session)
    name= marker=
    while [ "$#" -gt 1 ]; do
      case "$1" in
        -s) name="$2"; shift ;;
        -e) marker="$2"; shift ;;
      esac
      shift
    done
    if [ -f "$FAKE_TMUX_DIR/refuse-start" ]; then exit 1; fi
    (set -C; printf '%s\\n' "$marker" > "$FAKE_TMUX_DIR/$name")
    case "$1" in *verifier-launch-gate.js*) bash -c "\${1%% && exec *}" ;; esac ;;
  tmux:show-environment) cat "$FAKE_TMUX_DIR/\${3#=}" ;;
  tmux:kill-session)
    target="\${3#=}"
    rm -f -- "$FAKE_TMUX_DIR/\${target%:}" ;;
  systemd-run:*)
    if [ -f "$FAKE_TMUX_DIR/run-scoped" ]; then shift 3; "$@"; exit 1; fi
    exit 1 ;;
  git:*) if [[ " $* " == *" rev-parse "* ]]; then echo '${machineVersion}'; fi ;;
  claude:--version) echo claude-test ;;
  claude:auth) echo '{"loggedIn":true}' ;;
esac
`;
  for (const name of ['tmux', 'systemd-run', 'systemctl', 'git', 'gh', 'claude', 'codex', 'agy', 'tailscale', 'sh']) await write(path.join(bin, name), script, 0o755);
  return { bin, log, tmux };
}

function restoreEnv(prior) {
  for (const [key, value] of Object.entries(prior)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

async function service(root, options = {}) {
  const fake = await fakeBin(root); const state = path.join(root, 'state'); const secret = path.join(root, 'secret');
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, ...(!Object.keys(options).some(key => key.startsWith('native')) ? { agent_transport: 'terminal' } : {}) }));
  const prior = { PATH: process.env.PATH, FAKE_LOG: process.env.FAKE_LOG, FAKE_TMUX_DIR: process.env.FAKE_TMUX_DIR };
  process.env.PATH = `${fake.bin}:${prior.PATH}`; process.env.FAKE_LOG = fake.log; process.env.FAKE_TMUX_DIR = fake.tmux;
  const instance = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: 0, ...options });
  try { await instance.listen(); } catch (error) { restoreEnv(prior); throw error; }
  return { instance, state, fake, base: `http://127.0.0.1:${instance.server.address().port}`, async close() {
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

test('retiring a guarded dispatch keeps the comparison attempt stable', async () => {
  const root = await temp();
  const env = await service(root);
  const worktree = path.join(root, 'work');
  await fs.mkdir(worktree);
  const body = {
    name: 'wc-t-sub-lead', role: 'sub-lead', cli: 'claude', thread_id: 't', token: 'fixture-token',
    worktree, expected_version: env.instance.version, attempt_id: 'logical-attempt',
    comparison_build: { run_id: 'run', approval_id: 'approval', mode: 'comparison' },
  };
  const retire = attempt_id => api(env, 'POST', '/v1/sessions/retire-if-unadmitted', { name: body.name, thread_id: body.thread_id, attempt_id }, hubHeader);
  const receipt = attempt => api(env, 'GET', `/v1/sessions/${body.name}/start-receipt?thread_id=t&role=sub-lead&attempt_id=${attempt}`, undefined, hubHeader);
  try {
    assert.deepEqual(await retire(body.attempt_id), { status: 200, body: { state: 'retired' } });
    assert.equal((await api(env, 'POST', '/v1/sessions', body, hubHeader)).status, 409);
    const started = await api(env, 'POST', '/v1/sessions', { ...body, dispatch_attempt_id: 'replacement-dispatch' }, hubHeader);
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal(env.instance.sessions[body.name].attempt_id, body.attempt_id);
    assert.equal((await receipt(body.attempt_id)).status, 409);
    assert.equal((await receipt('replacement-dispatch')).body.state, 'started');
    assert.equal((await retire('replacement-dispatch')).body.state, 'admitted');
    assert.equal(await countLaunches(env), 1);
  } finally { await env.close(); }
});

test('guarded launch version, identity, private receipts and legacy recovery', async () => {
  const root = await temp(); const env = await service(root);
  const worktree = path.join(root, 'work'); await fs.mkdir(worktree);
  const build = { run_id: 'run-1', approval_id: 'approval-1', mode: 'comparison' };
  const report = { task_id: 'T1', roster: ['one'], revision: 'a'.repeat(40) };
  const body = { name: 'wc-t-worker-1', role: 'worker', cli: 'claude', thread_id: 't', token: 'private-token', worktree,
    expected_version: env.instance.version, attempt_id: 'attempt-1', comparison_build: build, comparison_report: report };
  const post = input => api(env, 'POST', '/v1/sessions', input, hubHeader);
  const receipt = (thread = 't', role = 'worker', attempt = 'attempt-1', headers = hubHeader, name = body.name) =>
    api(env, 'GET', `/v1/sessions/${name}/start-receipt?thread_id=${thread}&role=${role}&attempt_id=${attempt}`, undefined, headers);
  try {
    assert.equal((await api(env, 'GET', '/health')).body.comparison_launch, 1);
    assert.equal((await api(env, 'GET', '/v1/status', undefined, hubHeader)).body.comparison_launch, 1);
    assert.equal((await receipt()).status, 404);
    assert.equal((await receipt('t', 'worker', 'attempt-1', {})).status, 401);
    assert.equal((await receipt('t', 'worker', 'attempt-1', { 'x-wheelchair-session-token': body.token })).status, 401);
    assert.equal((await api(env, 'POST', '/v1/sessions', body, { 'x-wheelchair-session-token': body.token })).status, 401);
    const versionGate = env.instance.versionGate.bind(env.instance);
    let preflights = 0;
    env.instance.versionGate = (...args) => { preflights++; return versionGate(...args); };
    for (const wrong of [
      { expected_version: 'bad' }, { role: 'reviewer' }, { role: 'lead', assistant: true },
      { role: 'lead', package_coordinator: true }, { prompt_role: 'project-lead' },
      { role: 'sub-lead', purpose: 'planning', input_commit: machineVersion, project_dir: root },
      { comparison_report: [] }, { comparison_build: { ...build, extra: 'unrecognized' } },
    ]) assert.equal((await post({ ...body, ...wrong })).status, 400, JSON.stringify(wrong));
    const mismatch = { ...body, expected_version: otherVersion };
    assert.equal((await post(mismatch)).status, 409);
    assert.equal((await post(mismatch)).status, 409); // exact resend never reached provisioning
    assert.equal(env.instance.startingNames.size, 0);
    assert.equal(env.instance.sessions[body.name], undefined);
    const originalVersion = env.instance.version; env.instance.version = otherVersion;
    assert.equal((await post(body)).status, 409); // reverse direction
    assert.equal(preflights, 0);
    assert.equal(await countLaunches(env), 0);
    env.instance.version = originalVersion;
    const gate = createMockGate('launch');
    const original = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await gate.hold(); return original(...args); };
    const first = post(body);
    let pendingRetry;
    try {
      await gate.waitForReady(first);
      env.instance.version = otherVersion;
      const pending = await receipt();
      assert.equal(pending.status, 200); assert.equal(pending.body.state, 'starting'); assert.deepEqual(pending.body.comparison_build, build);
      assert.equal((await receipt('other')).status, 409);
      assert.equal((await receipt('t', 'lead')).status, 409);
      assert.equal((await receipt('t', 'worker', 'other')).status, 409);
      assert.equal((await post({ ...body, attempt_id: 'other' })).status, 409);
      assert.equal((await post({ ...body, comparison_build: { ...build, mode: 'standalone' } })).status, 409);
      assert.equal((await post({ ...body, expected_version: undefined, comparison_build: undefined, comparison_report: undefined })).status, 409);
      const list = await api(env, 'GET', '/v1/sessions', undefined, hubHeader);
      assert.equal(list.body.some(session => session.name === body.name), false);
      const retryGate = createMockGate('exact concurrent retry');
      const startRequest = env.instance.start.bind(env.instance);
      env.instance.start = input => {
        const reply = startRequest(input);
        retryGate.hold();
        return reply;
      };
      pendingRetry = post(body);
      await retryGate.waitForReady(pendingRetry);
      retryGate.release();
      env.instance.start = startRequest;
    } finally { gate.release(); }
    const launched = await first; assert.equal(launched.status, 201, JSON.stringify(launched.body));
    assert.deepEqual(await pendingRetry, launched);
    assert.equal(launched.body.comparison_build, undefined); assert.equal(launched.body.comparison_report, undefined); assert.equal(launched.body.token, undefined);
    const stored = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[body.name];
    assert.deepEqual(stored.comparison_build, build); assert.deepEqual(stored.comparison_report, report); assert.equal(stored.attempt_id, body.attempt_id);
    const started = await receipt(); assert.equal(started.body.state, 'started'); assert.deepEqual(started.body.comparison_build, build);
    assert.equal(started.body.session.token, undefined); assert.equal(started.body.session.comparison_report, undefined);
    assert.equal((await post(body)).status, 201);
    const listed = (await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body.find(session => session.name === body.name);
    for (const key of ['comparison_build', 'comparison_report', 'comparison_launch', 'comparison_instance', 'attempt_id', 'token']) assert.equal(listed[key], undefined);
    assert.equal(await countLaunches(env), 1);
    env.instance.version = originalVersion;
    const legacy = await start(env, { name: 'wc-legacy-sub-lead', role: 'sub-lead', thread_id: 'legacy', token: 'legacy-token' });
    env.instance.version = otherVersion;
    assert.equal((await receipt('legacy', 'sub-lead', 'legacy-attempt', hubHeader, legacy.name)).status, 409);
    assert.equal((await receipt('legacy', 'sub-lead', 'legacy-attempt', { ...hubHeader, 'x-wheelchair-start-token': 'wrong' }, legacy.name)).status, 409);
    const recovered = await receipt('legacy', 'sub-lead', 'legacy-attempt', { ...hubHeader, 'x-wheelchair-start-token': 'legacy-token' }, legacy.name);
    assert.equal(recovered.status, 200); assert.equal(recovered.body.state, 'started'); assert.equal(recovered.body.session.token, undefined);
    assert.equal(recovered.body.comparison_build, undefined);
  } finally { await env.close(); }
});

async function guardedBody(root, mode = 'comparison') {
  const worktree = path.join(root, 'checkout');
  await fs.mkdir(worktree);
  return {
    name: 'wc-restart-worker', role: 'worker', cli: 'claude', thread_id: 'restart', token: 'restart-token',
    worktree, expected_version: machineVersion, attempt_id: 'attempt-restart',
    comparison_build: { run_id: 'run-restart', approval_id: 'approval-restart', mode },
  };
}

function postStart(env, body) {
  return api(env, 'POST', '/v1/sessions', body, hubHeader);
}

function probe(env, body) {
  const query = new URLSearchParams({ thread_id: body.thread_id, role: body.role, attempt_id: body.attempt_id });
  return api(env, 'GET', `/v1/sessions/${body.name}/start-receipt?${query}`, undefined, hubHeader);
}

async function countLaunches(env) {
  const log = await fs.readFile(env.fake.log, 'utf8');
  return (log.match(/^tmux new-session /gm) || []).length;
}

test('a matching tmux pane recovers the persisted exact launch on restart', async () => {
  const root = await temp();
  const body = await guardedBody(root);
  let env = await service(root);
  let interrupted;
  const persist = env.instance.persistSessions.bind(env.instance);
  env.instance.persistSessions = async () => {
    await persist();
    if (env.instance.sessions[body.name]?.comparison_launch === 'starting') {
      interrupted = await fs.readFile(env.instance.sessionsPath, 'utf8');
    }
  };
  try {
    assert.equal((await postStart(env, body)).status, 201);
    assert.ok(interrupted);
    assert.equal(await countLaunches(env), 1);
    await fs.writeFile(env.instance.sessionsPath, interrupted);
  } finally { await env.close(); }

  env = await service(root);
  try {
    env.instance.version = otherVersion;
    const recovered = await probe(env, body);
    assert.equal(recovered.status, 200);
    assert.deepEqual(recovered.body, {
      state: 'started', thread_id: body.thread_id, role: body.role, name: body.name, attempt_id: body.attempt_id,
      comparison_build: body.comparison_build, session: recovered.body.session,
    });
    assert.equal(recovered.body.session.session_instance, JSON.parse(interrupted)[body.name].session_instance);
    assert.equal((await postStart(env, body)).status, 201);
    assert.equal((await postStart(env, { ...body, token: 'other-token' })).status, 409);
    assert.equal(await countLaunches(env), 1);
    assert.equal((await api(env, 'DELETE', `/v1/sessions/${body.name}`, undefined, hubHeader)).status, 200);
    await assert.rejects(fs.stat(path.join(env.fake.tmux, body.name)), { code: 'ENOENT' });
  } finally { await env.close(); }
});

for (const phase of ['prepared', 'starting']) {
  test(`restart reconciles an interrupted ${phase} marker without duplicating launch`, async () => {
    const root = await temp();
    const body = await guardedBody(root, 'standalone');
    let env = await service(root);
    const persist = env.instance.persistSessions.bind(env.instance);
    env.instance.persistSessions = async () => {
      await persist();
      if (env.instance.sessions[body.name]?.comparison_launch === phase) throw new Error('fake service interruption');
    };
    try {
      const interrupted = await postStart(env, body);
      assert.equal(interrupted.status, 500);
      assert.equal(interrupted.body.error, 'fake service interruption');
      assert.equal(await countLaunches(env), 0);
    } finally { await env.close(); }

    env = await service(root);
    try {
      const unknown = path.join(env.fake.tmux, 'unknown');
      await fs.writeFile(unknown, '');
      assert.equal((await probe(env, body)).body.state, 'starting');
      assert.equal((await postStart(env, body)).status, 409);
      await fs.unlink(unknown);
      const sameName = path.join(env.fake.tmux, body.name);
      await fs.writeFile(sameName, 'WHEELCHAIR_COMPARISON_INSTANCE=other-instance\n');
      assert.equal((await probe(env, body)).body.state, 'starting');
      assert.equal((await postStart(env, body)).status, 409);
      assert.equal((await api(env, 'DELETE', `/v1/sessions/${body.name}`, undefined, hubHeader)).status, 202);
      assert.ok(await fs.stat(sameName));
      await fs.unlink(sameName);
      assert.equal(await countLaunches(env), 0);

      if (phase === 'prepared') {
        const saved = await fs.readFile(env.instance.sessionsPath, 'utf8');
        assert.equal((await probe(env, body)).status, 404);
        assert.equal(await fs.readFile(env.instance.sessionsPath, 'utf8'), saved);
        env.instance.version = otherVersion;
        const mismatch = await postStart(env, body);
        assert.match(mismatch.body.error, /version mismatch/);
        assert.equal(mismatch.status, 409);
        env.instance.version = machineVersion;
        assert.equal((await postStart(env, { ...body, attempt_id: 'another-attempt' })).status, 409);
        assert.equal((await postStart(env, { ...body, comparison_build: { ...body.comparison_build, mode: 'comparison' } })).status, 409);
        env.instance.createWorktree = () => assert.fail('retry should reuse the saved checkout');
        assert.equal((await postStart(env, body)).status, 201);
        assert.deepEqual((await probe(env, body)).body.comparison_build, body.comparison_build);
        assert.equal(await countLaunches(env), 1);
      } else {
        assert.equal((await probe(env, body)).body.state, 'starting');
        assert.equal((await postStart(env, body)).status, 409);
        assert.equal(await countLaunches(env), 0);
      }
    } finally { await env.close(); }
  });
}

test('stop cancels a guarded launch that is still preparing', async () => {
  const root = await temp();
  const body = await guardedBody(root);
  const env = await service(root);
  const gate = createMockGate('cancel launch');
  env.instance.prepareLaunch = () => gate.hold();
  const first = postStart(env, body);
  try {
    await gate.waitForReady(first);
    assert.equal((await api(env, 'DELETE', `/v1/sessions/${body.name}`, undefined, hubHeader)).status, 202);
    gate.release({ commandText: 'dummy' });
    assert.match((await first).body.error, /cancelled/);
    assert.equal((await probe(env, body)).status, 409);
    assert.equal((await postStart(env, body)).status, 409);
    assert.equal(await countLaunches(env), 0);
  } finally { gate.release({ commandText: 'dummy' }); await env.close(); }
});

test('a failed scope that entered tmux never falls back to a second invocation', { skip: process.platform === 'darwin' }, async () => {
  const root = await temp();
  const body = await guardedBody(root);
  const env = await service(root);
  try {
    await fs.writeFile(path.join(env.fake.tmux, 'run-scoped'), '');
    assert.equal((await postStart(env, body)).status, 201);
    assert.equal(await countLaunches(env), 1);
    await fs.writeFile(path.join(env.fake.tmux, 'refuse-start'), '');
    const refused = { ...body, name: 'wc-restart-worker-2', attempt_id: 'another-attempt', worktree: root };
    assert.equal((await postStart(env, refused)).status, 409);
    assert.equal((await probe(env, refused)).body.state, 'starting');
    assert.equal(await countLaunches(env), 2);
  } finally { await env.close(); }
});

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

async function comparisonRepo(root, env) {
  await fs.unlink(path.join(env.fake.bin, 'git'));
  const repo = path.join(root, 'actual-repo');
  await fs.mkdir(repo);
  git(repo, 'init', '-b', 'main');
  git(repo, 'config', 'user.email', 'fixture@example.invalid');
  git(repo, 'config', 'user.name', 'Fixture');
  await fs.writeFile(path.join(repo, 'report.md'), '# Report\n\n## Screenshots\n\nNone.\n');
  git(repo, 'add', 'report.md');
  git(repo, 'commit', '-m', 'checked report');
  return repo;
}

test('planned verifier launch pins a detached checkout and refuses conflicting slots', async () => {
  const root = await temp(), env = await service(root);
  try {
    const repo = await comparisonRepo(root, env);
    git(repo, 'remote', 'add', 'origin', repo);
    const revision = git(repo, 'rev-parse', 'HEAD');
    git(repo, 'commit', '--allow-empty', '-m', 'later HEAD');
    const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
    const expected_version = env.instance.version;
    const starter = await start(env, { name: 'wc-plan-sub-lead', role: 'sub-lead', thread_id: 'plan', worktree: repo, comparison_build: build, expected_version, attempt_id: 'starter' });
    const verifier = { role: 'verifier', cli: 'claude', thread_id: 'plan', token: 'verifier-token', name: 'wc-plan-verifier', attempt_id: 'first', started_by: starter.name, project_dir: repo,
      comparison_build: build, expected_version, comparison_report: { round_id: 'round', pass: 1, slot: 1, slot_count: 2, revision } };
    const launched = await postStart(env, verifier);
    assert.equal(launched.status, 201, JSON.stringify(launched.body));
    const checkout = env.instance.sessions[verifier.name].worktree;
    assert.equal(git(checkout, 'rev-parse', 'HEAD'), revision);
    assert.equal(git(checkout, 'branch', '--show-current'), '');
    const duplicate = await postStart(env, { ...verifier, name: 'wc-duplicate-verifier', attempt_id: 'duplicate' });
    assert.equal(duplicate.status, 400);
    const unpinned = await postStart(env, { ...verifier, name: 'wc-unpinned-verifier', attempt_id: 'unpinned', comparison_report: { ...verifier.comparison_report, revision: 'main' } });
    assert.equal(unpinned.status, 400);
  } finally { await env.close(); }
});

test('checked worker HTTP result recovers a lost acknowledgement from its private journal', async () => {
  const root = await temp(), env = await service(root);
  const relays = [];
  const hub = http.createServer(async (req, res) => {
    if (req.url !== '/api/machine/cards' || req.headers['x-wheelchair-machine-secret'] !== 'correct-secret') return res.writeHead(401).end('{}');
    let data = '';
    for await (const chunk of req) data += chunk;
    const payload = JSON.parse(data);
    relays.push(payload);
    if (relays.length === 1) return req.socket.destroy();
    res.writeHead(200).end(JSON.stringify({ id: payload.delivery_id }));
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  try {
    const repo = await comparisonRepo(root, env);
    const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
    const journal = createComparisonJournal({ journalPath: path.join(env.state, 'test-custody.json'), uploadsDir: path.join(env.state, 'test-uploads') });
    env.instance.comparison = { ...env.instance.comparison, journal };
    env.instance.config.hub_url = 'http://127.0.0.1:' + hub.address().port;
    const worker = { name: 'wc-report-worker', role: 'worker', thread_id: 'report', worktree: repo, token: 'worker-token', started_by: 'wc-report-sub-lead',
      expected_version: env.instance.version, attempt_id: 'worker', comparison_build: build, comparison_report: { task: 'T1', acceptance_id: 'accepted' } };
    await start(env, worker);
    const report = { kind: 'result', task: 'T1', outcome: 'done', summary: 'Checked', report: 'report.md', commit: git(repo, 'rev-parse', 'HEAD') };
    const headers = { 'x-wheelchair-session-token': worker.token };
    const submit = payload => api(env, 'POST', '/v1/agent/cards', payload, headers);
    assert.equal((await submit({ ...report, comparison_result: {} })).status, 422);
    const pane = path.join(env.fake.tmux, worker.name);
    const exactMarker = await fs.readFile(pane);
    await fs.writeFile(pane, 'WHEELCHAIR_COMPARISON_INSTANCE=another-instance\n');
    assert.equal((await submit(report)).status, 403);
    await fs.writeFile(pane, exactMarker);
    const unknownTmux = path.join(env.fake.tmux, 'unknown');
    await fs.writeFile(unknownTmux, '');
    assert.equal((await submit(report)).status, 403);
    await fs.unlink(unknownTmux);
    assert.equal(relays.length, 0);
    const first = await submit(report);
    assert.equal(first.status, 202);
    assert.equal(first.body.spooled, true);
    assert.equal((await journal.status()).reports[0].result_id, null);
    await env.instance.retryComparisonWorkerResults();
    assert.deepEqual(relays[0], relays[1]);
    assert.equal((await journal.status()).reports[0].result_id, first.body.id);
    assert.equal((await submit(report)).body.id, first.body.id);
    assert.equal((await journal.status()).reports.length, 1);
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('authenticated recovery stops the exact predecessor and retains replacement receipts across restart', async () => {
  const root = await temp();
  let env = await service(root);
  try {
    const repo = await comparisonRepo(root, env);
    git(repo, 'remote', 'add', 'origin', repo);
    const revision = git(repo, 'rev-parse', 'HEAD');
    const build = { run_id: 'recovery-run', approval_id: 'approval', mode: 'comparison' };
    const expected_version = env.instance.version;
    const thread_id = 'recovery';
    const starter = await start(env, { name: 'wc-recovery-sub-lead', role: 'sub-lead', thread_id, worktree: repo,
      comparison_build: build, expected_version, attempt_id: 'starter' });
    const original = { role: 'verifier', cli: 'claude', thread_id, token: 'verifier-token', name: 'wc-recovery-verifier',
      attempt_id: 'original', started_by: starter.name, project_dir: repo, comparison_build: build, expected_version,
      comparison_report: { round_id: 'round', pass: 1, slot: 1, slot_count: 1, revision } };
    assert.equal((await postStart(env, original)).status, 201);
    const binding = { role: 'verifier', reporter: original.name, run_id: build.run_id, approval_id: build.approval_id,
      attempt_id: original.attempt_id, started_by: starter.name, round_id: 'round', pass: 1, slot: 1, revision };
    const stop = () => api(env, 'DELETE', `/v1/sessions/${original.name}?recovery_stop=1`, { thread_id, binding }, hubHeader);
    const recovery = action => api(env, 'POST', '/v1/comparisons/recovery', { thread_id, binding, action }, hubHeader);
    assert.equal((await stop()).status, 202);
    assert.equal((await recovery('preserve')).body.stop_required, true);
    const pane = path.join(env.fake.tmux, original.name);
    const marker = await fs.readFile(pane);
    await fs.writeFile(pane, 'WHEELCHAIR_COMPARISON_INSTANCE=other');
    assert.equal((await stop()).status, 202);
    assert.equal(await fs.readFile(pane, 'utf8'), 'WHEELCHAIR_COMPARISON_INSTANCE=other');
    await fs.writeFile(pane, marker);
    const unknown = path.join(env.fake.tmux, 'unknown');
    await fs.writeFile(unknown, '');
    assert.equal((await stop()).status, 202);
    await fs.unlink(unknown);
    const stopped = await stop();
    assert.deepEqual(stopped, { status: 200, body: { ok: true, state: 'stopped' } });
    assert.deepEqual(await stop(), stopped);
    assert.deepEqual((await recovery('stop-status')).body, { state: 'stopped' });

    const candidate = (suffix, attempt_id) => ({ ...original, name: original.name + '-' + suffix, attempt_id,
      comparison_report: { ...original.comparison_report, replaces: original.name }, recovery_replaces: { binding } });
    const receipt = body => api(env, 'GET', `/v1/sessions/${body.name}/start-receipt?thread_id=${thread_id}&role=verifier&attempt_id=${body.attempt_id}`, undefined, hubHeader);
    const refused = candidate('2', 'refused-attempt');
    const prepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = (input, ...args) => input.name === refused.name
      ? Promise.reject(Object.assign(Error('fixture refused after preparation'), { status: 409 }))
      : prepare(input, ...args);
    assert.equal((await postStart(env, refused)).status, 409);
    assert.equal((await receipt(refused)).body.state, 'refused');
    const admitted = candidate('3', 'replacement-attempt');
    const started = await postStart(env, admitted);
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal(started.body.recovery_replaces, undefined);
    const positive = await receipt(admitted);
    assert.equal(positive.body.state, 'started');
    assert.equal(positive.body.attempt_id, admitted.attempt_id);
    assert.ok(positive.body.session_instance);
    assert.equal(positive.body.pane_generation, 1);
    await fs.unlink(path.join(env.fake.tmux, admitted.name));
    await env.close();
    env = await service(root);
    assert.deepEqual(await receipt(admitted), positive);
    assert.equal((await receipt(refused)).body.state, 'refused');
    assert.deepEqual((await recovery('stop-status')).body, { state: 'stopped' });
  } finally { await env.close(); }
});

test('a stopped planned verifier keeps its TMPDIR screenshot past cleanup grace before intake', async () => {
  const root = await temp();
  const env = await service(root, { tmpManagedGraceMs: 5 });
  try {
    const repo = await comparisonRepo(root, env);
    git(repo, 'remote', 'add', 'origin', repo);
    const revision = git(repo, 'rev-parse', 'HEAD');
    const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
    const expected_version = env.instance.version;
    const starter = await start(env, { name: 'wc-capture-sub-lead', role: 'sub-lead', thread_id: 'capture', worktree: repo, comparison_build: build, expected_version, attempt_id: 'starter' });
    const verifier = { role: 'verifier', cli: 'claude', thread_id: 'capture', token: 'verifier-token', name: 'wc-capture-verifier', attempt_id: 'first', started_by: starter.name, project_dir: repo,
      comparison_build: build, expected_version, comparison_report: { round_id: 'round', pass: 1, slot: 1, slot_count: 1, revision } };
    assert.equal((await postStart(env, verifier)).status, 201);
    const directory = env.instance.tmpCleanup.sessionDir(verifier.name);
    const screenshot = path.join(directory, 'screen.png');
    const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
    await fs.writeFile(screenshot, original);
    const scope = { thread_id: 'capture', local_run_id: 'run', reporter: verifier.name, attempt: 'first', started_by: starter.name, build, round_id: 'round', pass: 1, slot: 1, revision };
    const reportText = 'VERDICT: PASS\n<!-- wheelchair:comparison start -->\n' + JSON.stringify({ version: 1, entries: [{ id: 'screen', screen: 'Screen', screenshot: { path: screenshot } }] }) + '\n<!-- wheelchair:comparison end -->';
    const shared = [];
    const uploadsDir = path.join(env.state, 'test-uploads');
    const journal = createComparisonJournal({ journalPath: path.join(env.state, 'test-custody.json'), uploadsDir,
      openSource: (_scope, file) => fs.open(file, 'r'), relay: async wire => {
        const batch = JSON.parse(wire);
        const [entry] = batch.entries;
        shared.push(await fs.readFile(path.join(uploadsDir, 'capture', entry.screenshot.file)));
        return { ok: true, receipt: { id: 'receipt', group_id: 'group', entries: [{ id: entry.id, screenshot_card_id: 'card', built_status: 'available', mockup_status: 'absent' }] } };
      } });
    env.instance.comparison = { ...env.instance.comparison, journal };
    assert.equal((await api(env, 'DELETE', '/v1/sessions/' + verifier.name, undefined, hubHeader)).status, 200);
    await env.instance.sweepTmp();
    await new Promise(resolve => setTimeout(resolve, 30));
    await env.instance.sweepTmp();
    assert.deepEqual(await fs.readFile(screenshot), original);
    const checkout = env.instance.sessions[verifier.name].worktree;
    await fs.access(checkout);
    assert.equal(shared.length, 0);
    await journal.intakeVerifier({ scope, hiddenResultId: 'selected', reportText });
    await journal.checkpoint({ checkpoint_id: 'checkpoint', scope: { thread_id: 'capture', local_run_id: 'run', sharing_session: starter.name, cohort_id: 'round' },
      roster: [{ result_id: 'selected', scope }], reports: [{ result_id: 'selected', disposition: 'publish' }] });
    await journal.reconcile();
    await journal.reconcile();
    assert.deepEqual(shared, [original]);
    await env.instance.sweepTmp();
    await assert.rejects(fs.access(screenshot), { code: 'ENOENT' });
    await assert.rejects(fs.access(checkout), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('launch relay bounds a dribbling reply and carries one clamped deadline', async () => {
  const root = await temp(); const env = await service(root); const calls = [];
  const hub = http.createServer((req, res) => {
    calls.push(req.headers['x-wheelchair-launch-deadline']);
    req.resume(); req.on('end', () => {
      if (calls.length === 1) { res.writeHead(503); res.end('{}'); return; }
      res.writeHead(200); res.write('{');
      const timer = setInterval(() => res.write(' '), 10);
      res.on('close', () => clearInterval(timer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  try {
    env.instance.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    env.instance.retryWindow = 200; env.instance.retryDelay = 5;
    const deadline = Date.now() + 120; const begin = Date.now();
    await assert.rejects(env.instance.forwardSession({ name: 'wc-t-lead' }, { action: 'start', attempt_id: 'bounded' }, { deadline }), /hub unavailable/);
    assert.ok(Date.now() - begin < 700);
    assert.ok(calls.length >= 2); assert.ok(calls.every(value => Number(value) === deadline));
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('exact caller receipt and replay preserve one admitted launch', async () => {
  const root = await temp(); const env = await service(root);
  try {
    const lead = await start(env);
    const worktree = path.join(root, 'child'); await fs.mkdir(worktree);
    const body = { name: 'wc-t-worker-1', role: 'worker', cli: 'claude', thread_id: 't', token: 'child-token', worktree, attempt_id: 'exact', started_by: lead.name };
    const gate = createMockGate('lost reply');
    const original = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await gate.hold(); return original(...args); };
    const controller = new AbortController();
    const firstRequest = fetch(`${env.base}/v1/sessions`, { method: 'POST', headers: { 'content-type': 'application/json', ...hubHeader }, body: JSON.stringify(body), signal: controller.signal });
    await gate.waitForReady(firstRequest);
    controller.abort(); await assert.rejects(firstRequest);
    gate.release();
    while (env.instance.startingNames.size) await Promise.allSettled([...env.instance.startingNames.values()]);
    const first = await postStart(env, body); assert.equal(first.status, 201);
    const query = new URLSearchParams({ thread_id: 't', role: 'worker', attempt_id: 'exact', started_by: lead.name, started_by_instance: lead.session_instance });
    const receipt = await api(env, 'GET', `/v1/sessions/${body.name}/start-receipt?${query}`, undefined, hubHeader);
    assert.equal(receipt.status, 200); assert.equal(receipt.body.session_instance, first.body.session_instance);
    query.set('started_by_instance', 'wrong');
    assert.equal((await api(env, 'GET', `/v1/sessions/${body.name}/start-receipt?${query}`, undefined, hubHeader)).status, 409);
    assert.equal((await postStart(env, body)).body.session_instance, first.body.session_instance);
    assert.equal((await postStart(env, { ...body, started_by: 'wc-t-other' })).status, 409);
    assert.equal(await countLaunches(env), 2);
  } finally { await env.close(); }
});

test('partial launch request expires at its caller deadline', async () => {
  const root = await temp(); const env = await service(root);
  try {
    await start(env);
    const began = Date.now();
    await new Promise((resolve, reject) => {
      const req = http.request(`${env.base}/v1/agent/session`, { method: 'POST', headers: { 'x-wheelchair-session-token': 'alpha', 'x-wheelchair-launch-deadline': String(Date.now() + 100), 'content-type': 'application/json', 'content-length': 100 } });
      const timer = setTimeout(() => { req.destroy(); reject(new Error('partial request did not expire')); }, 1500);
      req.on('error', () => { clearTimeout(timer); resolve(); });
      req.on('response', res => { res.resume(); res.on('end', () => { clearTimeout(timer); resolve(); }); });
      req.write('{"action":"start"');
    });
    assert.ok(Date.now() - began < 1000);
  } finally { await env.close(); }
});

test('verifier gate survives process and ledger restarts and fences delayed runners', async () => {
  const { createVerifierReplacement } = require('../lib/verifier-replacement');
  const { gatePath } = require('../lib/verifier-launch-gate');
  const root = await temp(), file = path.join(root, 'sessions.json');
  const binding = { run_id: 'run', approval_id: 'approval', role: 'verifier', reporter: 'wc-v', attempt_id: 'attempt', started_by: 'wc-s', revision: 'abc', round_id: 'round', slot: 1, pass: 1 };
  const identity = { thread_id: 'thread', binding, instance: 'instance', pane: 'pane' };
  let sessions = { 'wc-v': { name: 'wc-v', role: 'verifier', thread_id: 'thread', session_instance: 'instance', comparison_instance: 'pane', attempt_id: 'attempt', started_by: 'wc-s', comparison_build: { run_id: 'run', approval_id: 'approval' }, comparison_report: { revision: 'abc', round_id: 'round', slot: 1, pass: 1 } } };
  const order = [];
  const make = () => createVerifierReplacement({ sessions, stateDir: root, persistSessions: () => fs.writeFile(file, JSON.stringify(sessions)), withThreadLock: async (_, fn) => { order.push('thread'); return fn(); }, withSessionLock: async (_, fn) => { order.push('session'); return fn(); } });
  const gateScript = path.resolve(__dirname, '../lib/verifier-launch-gate.js');
  const marker = path.join(root, 'executed');
  const run = gate => require('node:child_process').spawnSync('/bin/sh', ['-c', '"$1" "$2" "$3" && printf ran > "$4"', 'fixture', process.execPath, gateScript, gate, marker]);
  let ledger = make();
  await ledger.prepare(identity); await ledger.enter(identity);
  sessions = JSON.parse(await fs.readFile(file)); ledger = make();
  assert.equal(await ledger.receipt(identity), 'starting'); // No listing proves admission or non-admission.
  const gate = gatePath(root, sessions['wc-v']);
  assert.equal(await ledger.retire(identity), 'retired');
  assert.notEqual(run(gate).status, 0);
  await assert.rejects(fs.access(marker), { code: 'ENOENT' });
  sessions = JSON.parse(await fs.readFile(file)); ledger = make();
  assert.equal(await ledger.receipt(identity), 'retired');
  await assert.rejects(ledger.enter(identity), /identity mismatch/);
  await assert.rejects(ledger.receipt({ ...identity, pane: 'other' }), /identity mismatch/);
  await assert.rejects(ledger.receipt({ ...identity, binding: { ...binding, slot: 2 } }), /identity mismatch/);
  assert.ok(order.every((v, i) => v === (i % 2 ? 'session' : 'thread')));

  // A different attempt enters in a child process, then the process exits. Its
  // positive receipt survives both pane death and loss of the service's state.
  sessions['wc-v'].attempt_id = binding.attempt_id = 'second';
  delete sessions['wc-v'].verifier_replacement;
  await ledger.prepare(identity); await ledger.enter(identity);
  const admittedGate = gatePath(root, sessions['wc-v']);
  assert.equal(run(admittedGate).status, 0);
  assert.equal(await fs.readFile(marker, 'utf8'), 'ran');
  sessions = JSON.parse(await fs.readFile(file)); ledger = make();
  assert.equal(await ledger.receipt(identity), 'started');
  assert.equal(await ledger.retire(identity), 'started');
  assert.notEqual(run(admittedGate).status, 0); // A duplicate runner cannot enter.
  assert.equal(await ledger.stopStatus(identity, { authorizedStop: true }), 'pending');
  const proof = { authorizedStop: true, exactPaneLiveBeforeKill: true, listingAfterKill: 'ok', exactPaneLiveAfterKill: false, dispatchQuiesced: true };
  for (const missing of Object.keys(proof)) {
    const invalid = { ...proof }; delete invalid[missing];
    assert.equal(await ledger.recordStop(identity, invalid), 'pending');
  }
  assert.equal(await ledger.recordStop(identity, proof), 'stopped');
  sessions = JSON.parse(await fs.readFile(file)); ledger = make();
  assert.equal(await ledger.stopStatus(identity), 'stopped');
  assert.equal(await ledger.receipt(identity), 'started');

  sessions['wc-v'].attempt_id = binding.attempt_id = 'third';
  delete sessions['wc-v'].verifier_replacement;
  await ledger.prepare(identity);
  assert.equal(await ledger.refuse(identity), 'refused');
  assert.notEqual(run(gatePath(root, sessions['wc-v'])).status, 0);
  sessions = JSON.parse(await fs.readFile(file)); ledger = make();
  assert.equal(await ledger.receipt(identity), 'refused');
});

test('Claude launches comparison roles with shells and pins verifiers and drafters', async t => {
  const root = await temp();
  const bin = path.join(root, 'bin'), repo = path.join(root, 'repo');
  const logs = path.join(root, 'logs'), stateDir = path.join(root, 'state');
  await fs.mkdir(logs);
  const prior = { PATH: process.env.PATH, WC_FIXTURE_SERVICE_ONLY: process.env.WC_FIXTURE_SERVICE_ONLY };
  process.env.PATH = bin + path.delimiter + prior.PATH;
  const serviceValue = 'fixture-service-only-value';
  const token = 'fixture-runner-shell-token';
  process.env.WC_FIXTURE_SERVICE_ONLY = serviceValue;
  t.after(() => restoreEnv(prior));
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main', repo);
  git('-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'start', '--allow-empty');
  const head = git('-C', repo, 'rev-parse', 'HEAD');
  const workerTree = path.join(root, 'worker'), verifierTree = path.join(root, 'verifier');
  git('-C', repo, 'worktree', 'add', '-qb', 'fixture-worker', workerTree);
  git('-C', repo, 'worktree', 'add', '-q', '--detach', verifierTree);
  git('-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'next', '--allow-empty');
  const newer = git('-C', repo, 'rev-parse', 'HEAD');

  await write(path.join(bin, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
const send = frame => process.stdout.write(JSON.stringify(frame) + '\\n');
const args = process.argv.slice(2);
const session = args[args.indexOf('--session-id') + 1];
const config = JSON.parse(args[args.indexOf('--mcp-config') + 1]);
const [modulePath, descriptor] = config.mcpServers.wheelchair.args;
const client = require(modulePath).connect(descriptor);
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') {
    return send({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } });
  }
  const brief = input.message.content.split('\\n', 1)[0];
  send(input);
  const cases = {
    name: brief,
    cwd: process.cwd(),
    tools: client.tools.map(tool => tool.name),
    projectServers: args.includes('/dev/fd/3') ? Object.keys(JSON.parse(fs.readFileSync(3, 'utf8')).mcpServers) : [],
    shortProviderEnv: !process.env.WC_FIXTURE_SERVICE_ONLY && !process.env.WHEELCHAIR_SESSION_TOKEN,
    privateArgv: !args.some(arg => arg.includes('fixture-service-only-value') || arg.includes('fixture-runner-shell-token'))
  };
  if (brief === 'verifier-group') {
    for (const letter of ['a', 'b']) {
      send({ type: 'assistant', session_id: session, message: { content: [{ type: 'thinking', thinking: letter.repeat(1100000) }] } });
    }
    const result = await client.execute('wheelchair_shell', { command: 'printf "%s/%s/%s" "$WC_FIXTURE_SERVICE_ONLY" "$WHEELCHAIR_PROGRESS" "$WHEELCHAIR_SESSION_TOKEN"' });
    cases.shell = JSON.parse(result.content[0].text);
  }
  fs.writeFileSync(${JSON.stringify(logs)} + '/' + brief, JSON.stringify(cases));
  fs.writeFileSync(${JSON.stringify(logs)} + '/' + brief + '.prompt', input.message.content);
  send({ type: 'result', session_id: session, subtype: 'success', result: 'Fixture final answer' });
});
`, 0o700);
  const httpStub = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    assert.equal(JSON.parse(body).operation, 'authorize-coordinator-shell');
    const record = machine.sessions['wc-verifier-group'];
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ instance: record.session_instance, cwd: record.worktree,
      pin: record.native_pin, head: { main: newer, other: newer } }));
  });
  await new Promise(resolve => httpStub.listen(0, '127.0.0.1', resolve));
  t.after(() => closeHttpServer(httpStub));
  const machine = new MachineService({ stateDir, nativePilotProject: repo, nativePilotProviders: ['claude'],
    nativePilotChildren: true, nativePilotBuilds: true, nativeShellProjects: [repo] });
  const adapter = require('../../connectors').machine('claude');
  const lead = require('../lib/native/lead');
  const build = require('../lib/native/build');
  const owners = machine.nativeOwners;
  machine.cliStatus = () => ({ version: '2.1.348' });
  machine.launchEnv = () => [['PATH', process.env.PATH], ['WHEELCHAIR_MACHINE_ORIGIN', 'http://127.0.0.1:' + httpStub.address().port]];
  t.after(() => owners.stopThread('fixture'));
  const comparison = { mode: 'comparison', run_id: 'fixture' };
  const check = require('../lib/native/check');
  const sandboxCalls = [];
  t.mock.method(check, 'prepare', async (session, project, binary) => {
    assert.equal(session.permission_mode, 'auto');
    sandboxCalls.push(session.name);
    return { binary, root: session.worktree, revision: head, ...(session.role === 'worker' ? { branch: session.branch } : {}) };
  });

  async function run(label, role, profile, fields = {}) {
    const { mode, ...overrides } = fields;
    const name = 'wc-' + label;
    const record = { name, role, cli: 'claude', account: 'fixture', thread_id: 'fixture', token,
      worktree: repo, branch: 'main', permission_mode: 'bypass', pane_generation: 1, session_instance: name,
      ...(mode ? { comparison_build: { ...comparison, mode }, comparison_launch: 'prepared', comparison_instance: name } : {}),
      ...overrides };
    const prompt = path.join(stateDir, 'prompts', name + '.md');
    await write(prompt, 'Fixture role.');
    machine.startingNames.set(name, Promise.resolve());
    machine.startingMeta.set(name, { thread_id: record.thread_id });
    try {
      await lead.start(machine, record, { role, brief: label, project_dir: repo,
        ...(profile === 'planning' ? { attempt_id: 'draft-attempt' } : {}) }, adapter, prompt, 'Fixture role.', profile);
    } finally {
      machine.startingNames.delete(name);
      machine.startingMeta.delete(name);
    }
    const handle = owners.owners.get(name);
    const deadline = Date.now() + 5000;
    while ((await owners.inspect(handle.launch)).work !== 'settled' && Date.now() < deadline)
      await require('node:timers/promises').setTimeout(20);
    assert.equal((await owners.inspect(handle.launch)).work, 'settled');
    return { record, handle, received: JSON.parse(await fs.readFile(path.join(logs, label), 'utf8')),
      text: await fs.readFile(path.join(logs, label + '.prompt'), 'utf8') };
  }

  const builder = await run('comparison-builder', 'sub-lead', 'sub-lead', { mode: 'comparison' });
  assert.ok(builder.received.tools.includes('wheelchair_shell'));
  assert.ok(builder.received.tools.includes('wheelchair_build_progress'));
  assert.ok(!builder.received.tools.includes('wheelchair_worker_merge'));
  const standalone = await run('standalone-builder', 'sub-lead', 'sub-lead', { mode: 'standalone' });
  assert.ok(standalone.received.tools.includes('wheelchair_shell'));
  assert.ok(!standalone.received.tools.some(name => /comparison|worker_start|build_progress|verification_|worker_merge/.test(name)));
  assert.match(standalone.text, /card.js result with task build/);
  assert.equal(standalone.record.native_merge_branch, undefined);
  const parent = { started_by: builder.record.name, started_by_instance: builder.record.session_instance };
  const worker = await run('comparison-worker', 'worker', 'build-worker', {
    ...parent, mode: 'comparison', branch: 'fixture-worker', worktree: workerTree, created_worktree: true,
  });
  assert.ok(worker.received.tools.includes('wheelchair_git_commit'));
  assert.ok(worker.received.tools.includes('wheelchair_build_result'));
  assert.ok(!worker.received.tools.some(name => /wheelchair_(check|edit|project_tools)/.test(name)));
  assert.equal(worker.record.native_edit_base, undefined);
  const verifierFields = { worktree: verifierTree, branch: null, created_worktree: true };
  const verifier = await run('comparison-verifier', 'verifier', 'verifier', { ...parent, mode: 'comparison', ...verifierFields });
  assert.deepEqual(verifier.received.tools, ['wheelchair_read_context', 'wheelchair_ack_context',
    'wheelchair_read_attachment', 'wheelchair_shell', 'wheelchair_shell_wait']);
  assert.match(verifier.text, /Return to the pinned commit before reporting/);
  assert.equal(verifier.record.native_pin, head);
  const oldRecord = { ...verifier.record };
  delete oldRecord.native_pin;
  assert.equal(build.binding(oldRecord), verifier.handle.buildBinding);
  assert.equal((await run('no-build-verifier', 'verifier', 'verifier', verifierFields)).record.native_pin, head);
  const draft = await run('planning-draft', 'sub-lead', 'planning', { ...verifierFields, input_commit: newer });
  assert.equal(draft.record.native_pin, head);
  assert.ok(draft.received.tools.includes('wheelchair_planning_result'));
  assert.ok(!draft.received.tools.includes('wheelchair_snapshot'));

  const workspace = path.join(root, 'workspace');
  const memberTrees = { main: path.join(workspace, 'main'), other: path.join(workspace, 'other') };
  await fs.mkdir(workspace);
  for (const [alias, tree] of Object.entries(memberTrees))
    git('-C', repo, 'worktree', 'add', '-q', '--detach', tree, alias === 'main' ? head : newer);
  const group = await run('verifier-group', 'verifier', 'verifier', { ...verifierFields, worktree: workspace,
    repos: Object.fromEntries(Object.entries(memberTrees).map(([alias, worktree]) => [alias, { worktree }])),
    multi_repo: { primary: 'main', repos: ['main', 'other'].map(alias => ({ alias, path: repo })) } });
  assert.equal(group.received.cwd, workspace);
  assert.deepEqual(group.record.native_pin, { main: head, other: newer });
  assert.equal(group.received.shortProviderEnv, true);
  assert.equal(group.received.privateArgv, true);
  assert.equal(group.received.shell.output, serviceValue + '/1/[redacted]');
  assert.deepEqual(group.received.shell.pinned_commit, group.record.native_pin);
  assert.deepEqual(group.received.shell.current_commit, { main: newer, other: newer });
  assert.match(group.text, /group workspace root/);
  assert.deepEqual(sandboxCalls, []);

  if (process.platform === 'linux') {
    machine.options.nativePilotSandbox = path.join(bin, 'bwrap');
    const auto = await run('auto-verifier', 'verifier', 'verifier', {
      ...parent, mode: 'comparison', ...verifierFields, permission_mode: 'auto',
    });
    assert.ok(auto.received.tools.includes('wheelchair_check'));
    assert.ok(!auto.received.tools.includes('wheelchair_shell'));
    assert.match(auto.text, /No network, host files/);
    assert.doesNotMatch(auto.text, /Commands and tools in this session/);
    const autoWorker = await run('auto-worker', 'worker', 'build-worker', {
      ...parent, mode: 'comparison', branch: 'fixture-worker', worktree: workerTree, created_worktree: true, permission_mode: 'auto',
    });
    assert.ok(autoWorker.received.tools.includes('wheelchair_edit'));
    assert.ok(autoWorker.received.tools.includes('wheelchair_check'));
    assert.ok(!autoWorker.received.tools.includes('wheelchair_shell'));
    assert.match(autoWorker.text, /No network, host files/);
    assert.doesNotMatch(autoWorker.text, /Commands and tools in this session/);
    assert.deepEqual(sandboxCalls, ['wc-auto-verifier', 'wc-auto-worker']);
  }
  machine.cliStatus = () => ({ version: '2.1.358' });
  await write(path.join(repo, '.mcp.json'), JSON.stringify({ mcpServers: { project_example: { command: 'example' } } }));
  const toolsBuilder = await run('comparison-tools', 'sub-lead', 'sub-lead', { mode: 'comparison' });
  assert.ok(toolsBuilder.received.projectServers.includes('project_example'));
  assert.match(toolsBuilder.text, /Project servers: .*project_example/);
  for (const file of await fs.readdir(stateDir, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue;
    const name = path.join(file.parentPath, file.name);
    const contents = await fs.readFile(name, 'utf8');
    assert.ok(!contents.includes(serviceValue), 'service environment in ' + file.name);
    if (name !== machine.sessionsPath) assert.ok(!contents.includes(token), 'session token in ' + file.name);
  }
});
