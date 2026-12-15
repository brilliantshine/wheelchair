'use strict';
// Keep service instances independent of the host's WSL and interop setup.
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { MachineService } = require('../service.js');
const { makeTemp } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');
const { spawnSync } = require('node:child_process');
const codex = spawnSync('sh', ['-c', 'command -v codex'], { encoding: 'utf8' }).stdout.trim();

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const readyClaude = 'auto mode on\n❯ Try anything\n';
const machineVersion = 'a'.repeat(40);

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
    (set -C; printf '%s\\n' "$marker" > "$FAKE_TMUX_DIR/$name") ;;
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

async function service(root) {
  const fake = await fakeBin(root); const state = path.join(root, 'state'); const secret = path.join(root, 'secret');
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret }));
  const prior = { PATH: process.env.PATH, FAKE_LOG: process.env.FAKE_LOG, FAKE_TMUX_DIR: process.env.FAKE_TMUX_DIR };
  process.env.PATH = `${fake.bin}:${prior.PATH}`; process.env.FAKE_LOG = fake.log; process.env.FAKE_TMUX_DIR = fake.tmux;
  const instance = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: 0 });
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

const { registerCapture } = require('../lib/upload-scope');

test('standalone replacement shares only exact registered predecessor captures', async () => {
  const root = await temp(); const env = await service(root);
  const worktree = path.join(root, 'work'); await fs.mkdir(worktree);
  await start(env, { name: 'wc-old-sub-lead', role: 'sub-lead', thread_id: 't', token: 'old-parent-token', worktree });
  await start(env, { name: 'wc-old-verifier', role: 'verifier', thread_id: 't', token: 'old-verifier-token', started_by: 'wc-old-sub-lead', worktree: path.join(root, 'verifier-work') });
  const parent = env.instance.sessions['wc-old-sub-lead'];
  const reporter = env.instance.sessions['wc-old-verifier'];
  const foreign = { ...reporter, name: 'wc-foreign-verifier', started_by: 'wc-other-sub-lead', session_instance: 'foreign-instance' };
  const otherThread = { ...reporter, name: 'wc-other-thread', thread_id: 'other', session_instance: 'other-instance' };
  Object.assign(env.instance.sessions, { [parent.name]: parent, [reporter.name]: reporter, [foreign.name]: foreign, [otherThread.name]: otherThread });
  const screen = path.join(env.state, 'screens', 'capture');
  const image = path.join(screen, 'shot.png'); const otherImage = path.join(screen, 'other.png');
  const unregistered = path.join(screen, 'unregistered.png'); const auth = path.join(screen, 'auth.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=', 'base64');
  await write(image, png); await write(otherImage, png); await write(unregistered, png); await write(auth, 'private auth');
  registerCapture(env.state, reporter, image); registerCapture(env.state, foreign, otherImage);
  assert.equal((await api(env, 'DELETE', '/v1/sessions/' + reporter.name, undefined, hubHeader)).status, 200);
  assert.equal((await api(env, 'DELETE', '/v1/sessions/' + parent.name, undefined, hubHeader)).status, 200);
  assert.equal(reporter.status, 'stopped'); assert.equal(parent.status, 'stopped');
  const grant = { thread_id: 't', local_run_id: 'legacy-run', predecessors: [{ name: parent.name, reporters: [{ name: reporter.name }] }] };
  const base = { name: 'wc-new-sub-lead', role: 'sub-lead', cli: 'claude', thread_id: 't', token: 'replacement-token', worktree };
  const post = body => api(env, 'POST', '/v1/sessions', body, hubHeader);
  const card = (token, file, kind = 'image') => api(env, 'POST', '/v1/agent/cards', { kind, path: file, ...(kind === 'file' ? { title: 'evidence' } : {}) }, { 'x-wheelchair-session-token': token });
  try {
    assert.equal((await post({ ...base, name: 'wc-bad-thread', comparison_capture_grant: { ...grant, thread_id: 'elsewhere' } })).status, 409);
    assert.equal((await post({ ...base, name: 'wc-bad-reporter', comparison_capture_grant: { ...grant, predecessors: [{ name: parent.name, reporters: [{ name: foreign.name }] }] } })).status, 409);
    assert.equal((await post({ ...base, name: 'wc-bad-reporter-thread', comparison_capture_grant: { ...grant, predecessors: [{ name: parent.name, reporters: [{ name: otherThread.name }] }] } })).status, 409);
    reporter.attempt_id = 'actual-attempt';
    assert.equal((await post({ ...base, name: 'wc-bad-attempt', comparison_capture_grant: { ...grant, predecessors: [{ name: parent.name, reporters: [{ name: reporter.name, attempt_id: 'wrong-attempt' }] }] } })).status, 409);
    reporter.comparison_build = { run_id: 'other-run', approval_id: 'approval', mode: 'standalone' };
    assert.equal((await post({ ...base, name: 'wc-bad-run', comparison_capture_grant: grant })).status, 409);
    delete reporter.comparison_build;
    const started = await post({ ...base, comparison_capture_grant: grant }); assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal(started.body.comparison_capture_grant, undefined);
    assert.equal((await post({ ...base, token: 'wrong-token', comparison_capture_grant: grant })).status, 409);
    assert.equal((await post({ ...base, comparison_capture_grant: { ...grant, local_run_id: 'other-run' } })).status, 409);
    const saved = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'));
    assert.deepEqual(saved[base.name].comparison_capture_grant, grant);
    assert.deepEqual(env.instance.sessions[base.name].comparison_capture_sources, [{ name: parent.name, session_instance: parent.session_instance }, { name: reporter.name, session_instance: reporter.session_instance }]);
    const accepted = await card(base.token, image); assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
    const uploadDir = path.join(env.state, 'uploads', 't');
    const uploads = await fs.readdir(uploadDir); assert.deepEqual(await fs.readFile(path.join(uploadDir, uploads[0])), png);
    const secret = path.join(root, 'secret'); const alias = path.join(worktree, 'secret-alias.png'); await fs.symlink(secret, alias);
    const stateFile = path.join(screen, 'state.json'); const xauthority = path.join(screen, 'Xauthority');
    await write(stateFile, 'dummy screen state'); await write(xauthority, 'dummy xauthority');
    const stateAlias = path.join(worktree, 'state-alias.png'); const xAlias = path.join(worktree, 'x-alias.png');
    await fs.symlink(stateFile, stateAlias); await fs.symlink(xauthority, xAlias);
    const authFile = path.join(root, 'configured-account', 'auth.png');
    await write(authFile, 'dummy credential');
    env.instance.sessions['wc-account'] = { name: 'wc-account', account_dir: path.dirname(authFile) };
    const accountAlias = path.join(worktree, 'account-alias.png'); await fs.symlink(authFile, accountAlias);
    for (const file of [otherImage, unregistered, auth, secret, alias, authFile, accountAlias, stateAlias, xAlias]) {
      const refused = await card(base.token, file); assert.equal(refused.status, 422); assert.equal(JSON.stringify(refused.body).includes(file), false); for (const privateContent of ['private auth', 'dummy credential', 'dummy screen state', 'dummy xauthority', 'correct-secret']) assert.equal(JSON.stringify(refused.body).includes(privateContent), false);
    }
    const direct = await start(env, { role: 'verifier', name: 'wc-direct-verifier', thread_id: 't', token: 'direct-token', started_by: base.name, worktree: path.join(root, 'direct') });
    const directRecord = env.instance.sessions[direct.name];
    assert.equal(directRecord.started_by_instance, env.instance.sessions[base.name].session_instance);
    const directImage = path.join(screen, 'direct.png'); await write(directImage, png);
    registerCapture(env.state, directRecord, directImage);
    assert.equal((await card(base.token, directImage)).status, 202);
    directRecord.started_by_instance = 'different-instance';
    assert.equal((await card(base.token, directImage)).status, 422);
    await start(env, { ...base, name: 'wc-legacy-sub-lead', token: 'legacy-token' });
    assert.equal((await card('legacy-token', image)).status, 422);
    env.instance.sessions[reporter.name].session_instance = 'replacement-instance';
    assert.equal((await card(base.token, image)).status, 422);
  } finally { await env.close(); }
});

test('project lead copies both kinds from the authorized opened descriptor', async () => {
  const root = await temp(); const env = await service(root);
  const worktree = path.join(root, 'work'); await fs.mkdir(worktree);
  const project = { name: 'wc-project-lead', role: 'lead', project_lead: true, thread_id: 't', status: 'ready', token: 'project-token', session_instance: 'project-instance', worktree };
  env.instance.sessions[project.name] = project;
  const outside = path.join(root, 'outside.png'); await write(outside, 'outside');
  try {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=', 'base64');
    for (const kind of ['image', 'file']) {
      const source = path.join(worktree, kind + '.png'); await write(source, png);
      env.instance.options.afterUploadOpen = async () => { await fs.rename(source, source + '.old'); await fs.symlink(outside, source); };
      const result = await api(env, 'POST', '/v1/agent/cards', { kind, path: source, ...(kind === 'file' ? { title: 'file' } : {}) }, { 'x-wheelchair-session-token': project.token });
      assert.equal(result.status, 202, JSON.stringify(result.body));
      const files = await fs.readdir(path.join(env.state, 'uploads', 't'));
      const copied = files.find(f => f.endsWith(kind + '.png')); assert.deepEqual(await fs.readFile(path.join(env.state, 'uploads', 't', copied)), png);
      env.instance.options.afterUploadOpen = null;
      const denied = await api(env, 'POST', '/v1/agent/cards', { kind, path: source, ...(kind === 'file' ? { title: 'file' } : {}) }, { 'x-wheelchair-session-token': project.token });
      assert.equal(denied.status, 403);
    }
  } finally { await env.close(); }
});

test('legacy direct children bind only when saved lifetimes match the starter', async () => {
  const root = await temp(); let env = await service(root);
  const parent = { name: 'wc-parent', role: 'sub-lead', thread_id: 't', status: 'stopped', created_at: '2025-01-01T00:00:00Z', stopped_at: '2025-01-03T00:00:00Z' };
  const child = { name: 'wc-child', role: 'verifier', thread_id: 't', started_by: parent.name, status: 'stopped', created_at: '2025-01-02T00:00:00Z' };
  const stale = { ...child, name: 'wc-stale', created_at: '2024-01-01T00:00:00Z' };
  Object.assign(env.instance.sessions, { [parent.name]: parent, [child.name]: child, [stale.name]: stale });
  await env.instance.persistSessions();
  await env.close();
  env = await service(root);
  try {
    assert.equal(env.instance.sessions[child.name].started_by_instance, env.instance.sessions[parent.name].session_instance);
    assert.equal(env.instance.sessions[stale.name].started_by_instance, undefined);
  } finally { await env.close(); }
});

for (const symlinkState of [false, true]) test(`uploaded selections resolve and hand off atomically with durable ordered replay (symlink state: ${symlinkState})`, async () => {
  const root = await temp();
  if (symlinkState) {
    await fs.mkdir(path.join(root, 'canonical-state'));
    await fs.symlink(path.join(root, 'canonical-state'), path.join(root, 'state'), 'dir');
  }
  let env = await service(root);
  const upload = async (name, text) => {
    const r = await fetch(`${env.base}/v1/uploads?thread_id=source&vouched=1&name=${name}`, { method: 'POST', headers: hubHeader, body: text });
    assert.equal(r.status, 201); return path.basename((await r.json()).path);
  };
  try {
    const a = await upload('notes.part', 'alpha'), b = await upload('b.txt', 'bravo');
    assert.ok(a.endsWith('notes.part'));
    const resolve = files => api(env, 'POST', '/v1/uploads/resolve', { thread_id: 'source', files }, hubHeader);
    const selected = await resolve([b, a]); assert.equal(selected.status, 200);
    assert.deepEqual(selected.body.files.map(x => x.file), [b, a]);
    assert.deepEqual(selected.body.files.map(x => x.path), [b, a].map(name => path.join(env.state, 'uploads', 'source', name)));
    assert.equal(await fs.readFile(selected.body.files[0].path, 'utf8'), 'bravo');
    if (codex) {
      const sandbox = spawnSync(codex, ['sandbox', '-c', 'sandbox_mode="workspace-write"', '-c', 'sandbox_workspace_write.network_access=true', '--', '/bin/cat', selected.body.files[0].path], { encoding: 'utf8' });
      assert.equal(sandbox.status, 0, sandbox.stderr); assert.equal(sandbox.stdout, 'bravo');
    }

    assert.equal((await resolve([a, '99-missing'])).status, 404);
    assert.equal((await resolve(['../escape'])).status, 400);
    const operation_id = 'e4f7ab57-bd5d-4d9b-9285-591f974f330c';
    const payload = { source_thread_id: 'source', target_thread_id: 'target', operation_id, message: 'hello', files: [b, a] };
    const send = body => api(env, 'POST', '/v1/uploads/handoff', body, hubHeader);
    assert.equal((await send({ ...payload, files: [a, '99-missing'] })).status, 404);
    assert.deepEqual((await fs.readdir(path.join(env.state, 'uploads', 'target')).catch(() => [])).filter(name => !name.startsWith('.handoff-')), []);
    const conflict = await send(payload); assert.equal(conflict.status, 409);
    const good = { ...payload, operation_id: 'f0f7ab57-bd5d-4d9b-9285-591f974f330c' };
    const first = await send(good); assert.equal(first.status, 200, JSON.stringify(first));
    assert.deepEqual(await Promise.all(first.body.files.map(x => fs.readFile(x.path, 'utf8'))), ['bravo', 'alpha']);
    assert.deepEqual((await api(env, 'POST', '/v1/uploads/resolve', { thread_id: 'target', files: first.body.files.map(x => x.file) }, hubHeader)).body.files, first.body.files);
    assert.equal((await send({ ...good, message: 'different' })).status, 409);
    await env.close(); await fs.rm(path.join(env.state, 'uploads', 'source'), { recursive: true });
    env = await service(root);
    assert.deepEqual(await api(env, 'POST', '/v1/uploads/handoff', good, hubHeader), first);
  } finally { await env.close(); }
});

test('an interrupted publication resumes without duplicate files and an archive fence refuses pending admission', async () => {
  const root = await temp(); let env = await service(root);
  try {
    const upload = async name => {
      const r = await fetch(`${env.base}/v1/uploads?thread_id=source&vouched=1&name=${name}`, { method: 'POST', headers: hubHeader, body: name });
      return path.basename((await r.json()).path);
    };
    const files = [await upload('one.txt'), await upload('two.txt')];
    const payload = { source_thread_id: 'source', target_thread_id: 'target', operation_id: 'a0f7ab57-bd5d-4d9b-9285-591f974f330c', message: '', files };
    const rename = fs.rename; let injected = false;
    fs.rename = async (from, to) => {
      if (!injected && to.includes('0-wc-handoff-') && to.includes('-1-')) { injected = true; throw new Error('interrupted'); }
      return rename(from, to);
    };
    try { assert.equal((await api(env, 'POST', '/v1/uploads/handoff', payload, hubHeader)).status, 500); } finally { fs.rename = rename; }
    assert.equal(injected, true);
    const names = files.map((file, i) => `0-wc-handoff-${payload.operation_id}-${i}-${file.replace(/^\d+-/, '')}`);
    const get = (thread, name) => fetch(`${env.base}/v1/uploads/${thread}/${name}`, { headers: hubHeader });
    const resolveTarget = selected => api(env, 'POST', '/v1/uploads/resolve', { thread_id: 'target', files: selected }, hubHeader);
    assert.equal((await get('target', names[0])).status, 404);
    assert.equal((await resolveTarget([names[0]])).status, 404);
    assert.equal((await resolveTarget(names)).status, 404);
    await env.close(); env = await service(root);
    const replay = await api(env, 'POST', '/v1/uploads/handoff', payload, hubHeader);
    assert.equal(replay.status, 200, JSON.stringify(replay));
    assert.deepEqual(await Promise.all(replay.body.files.map(x => fs.readFile(x.path, 'utf8'))), files.map(x => x.replace(/^\d+-/, '')));
    assert.deepEqual(replay.body.files.map(x => x.file), names);
    assert.deepEqual((await resolveTarget(names)).body.files.map(x => x.file), names);
    assert.deepEqual(await Promise.all(names.map(async name => { const response = await get('target', name); assert.equal(response.status, 200); return response.text(); })), ['one.txt', 'two.txt']);
    assert.equal((await get('source', names[0])).status, 404);
    await fs.mkdir(path.join(env.state, 'kept', 'target'), { recursive: true });
    await fs.rename(replay.body.files[0].path, path.join(env.state, 'kept', 'target', names[0]));
    assert.equal(await (await get('target', names[0])).text(), 'one.txt');
    await fs.rename(path.join(env.state, 'kept', 'target', names[0]), replay.body.files[0].path);
    assert.deepEqual((await fs.readdir(path.join(env.state, 'uploads', 'target'))).filter(name => !name.startsWith('.handoff-')).sort(), replay.body.files.map(x => x.file).sort());
    const original = env.instance.openStoredUpload.bind(env.instance);
    env.instance.openStoredUpload = async (...args) => { const result = await original(...args); env.instance.archivedThreads.add('target'); return result; };
    const refused = await api(env, 'POST', '/v1/uploads/handoff', { ...payload, operation_id: 'b0f7ab57-bd5d-4d9b-9285-591f974f330c' }, hubHeader);
    assert.equal(refused.status, 409); assert.deepEqual((await fs.readdir(path.join(env.state, 'uploads', 'target'))).filter(name => !name.startsWith('.handoff-')).sort(), replay.body.files.map(x => x.file).sort());
  } finally { await env.close(); }
});
