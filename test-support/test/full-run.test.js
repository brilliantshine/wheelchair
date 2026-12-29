'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { makeTempSync } = require('../run-dir');

const source = path.resolve(__dirname, '../full-run.sh');
const supportFiles = [
  'node-concurrency.js',
  'supervised-run.js',
  'supervised-registry.js',
  'supervised-watchdog.js',
  'process-ownership.js',
  'detached-preload.js',
  'run-dir.js',
  'machine-hooks-setup.sh',
  'machine-hooks-finalize.sh',
];
const names = ['viewer-browser', 'viewer-node', 'machine', 'test-support', 'sensitivity', 'codex', 'install', 'sudo-helper', 'secret-helper', 'code-checks'];

function loadOwnership(dir) {
  return require(path.join(dir, 'test-support/process-ownership.js'));
}

function fixture(t, failure = '') {
  const dir = makeTempSync('full-run-test-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const d of ['test-support/test', 'viewer/test', 'machine/test', 'machine/sensitivity/test', 'codex/test', 'install/test', 'sudo-helper/test', 'secret-helper/test', 'bin', 'home']) {
    fs.mkdirSync(path.join(dir, d), { recursive: true });
  }
  fs.copyFileSync(source, path.join(dir, 'test-support/full-run.sh'));
  for (const file of supportFiles) {
    const src = path.resolve(__dirname, '..', file);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, 'test-support', file));
  }
  fs.writeFileSync(path.join(dir, 'viewer/test/a.test.js'), '');
  fs.writeFileSync(path.join(dir, 'test-support/test/a.test.js'), '');
  const stub = `#!/bin/bash
if [[ $1 == */node-concurrency.js || $1 == */supervised-run.js ]]; then exec "${process.execPath}" "$@"; fi
case "$0 $*" in
 *code-checks.js*) name=code-checks;;
 *cached-run.js*) name=cached;;
 *npm*) name=viewer-browser;;
 *viewer/test*) name=viewer-node;;
 *test-support/test*) name=test-support;;
 *machine/test*) name=machine;;
 *machine/sensitivity/test*) name=sensitivity;;
 *codex/test*) name=codex;;
 *secret-helper/test*) name=secret-helper;;
 *install/test*) name=install;;
 *) name=sudo-helper;;
esac
if (: <&9) 2>/dev/null; then printf '%s fd9-open\\n' "$name" >> "$EVENTS"; fi
stop_stub() {
  if [[ $name == viewer-browser ]]; then
    deadline=$((SECONDS + 5))
    while ! grep -q '^viewer-node stopped ' "$EVENTS" && (( SECONDS < deadline )); do sleep 0.05; done
    sleep 0.15
  fi
  printf '%s stopped %s\\n' "$name" "$(date +%s%N)" >> "$EVENTS"
  exit 143
}
trap stop_stub TERM HUP
printf '%s start %s %s %s\\n' "$name" "$(date +%s%N)" "$$" "$0 $*" >> "$EVENTS"
if [[ $name == machine ]]; then printf 'machine concurrency %s\\n' "$WHEELCHAIR_NODE_CONCURRENCY" >> "$EVENTS"; fi
if [[ $name == viewer-browser ]]; then sleep \${BROWSER_SLEEP:-0.9} & else sleep \${OTHER_SLEEP:-0.05} & fi
wait $!
printf '%s end %s\\n' "$name" "$(date +%s%N)" >> "$EVENTS"
[[ $name != "$FAIL_SUITE" ]] || exit 7
`;
  for (const file of ['bin/npm', 'bin/node', 'bin/python3', 'machine/test/run.sh', 'machine/sensitivity/test/run.sh', 'codex/test/run.sh', 'install/test/run.sh', 'sudo-helper/test/install-test.sh', 'secret-helper/test/install-test.sh']) {
    fs.writeFileSync(path.join(dir, file), stub, { mode: 0o755 });
  }
  for (const args of [['init', '-q'], ['config', 'user.email', 'test@example.com'], ['config', 'user.name', 'Test'], ['add', '.'], ['commit', '-qm', 'fixture']]) {
    assert.equal(spawnSync('git', args, { cwd: dir }).status, 0);
  }
  const env = {
    ...process.env,
    HOME: path.join(dir, 'home'),
    PATH: `${dir}/bin:${process.env.PATH}`,
    EVENTS: path.join(dir, 'events'),
    FAIL_SUITE: failure,
    WHEELCHAIR_FULL_RUN_LOCK: path.join(dir, 'full-run.lock'),
  };
  delete env.WHEELCHAIR_NODE_CONCURRENCY;
  delete env.WHEELCHAIR_FULL_RUN;
  return { dir, env, log: path.join(dir, 'logs') };
}

function run(f, options = {}) {
  const child = spawn('bash', ['test-support/full-run.sh', f.log], { cwd: f.dir, env: f.env, ...options });
  let output = '';
  child.stdout.on('data', d => output += d);
  child.stderr.on('data', d => output += d);
  const done = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal, output })));
  return { child, done };
}

function events(f) { return fs.existsSync(f.env.EVENTS) ? fs.readFileSync(f.env.EVENTS, 'utf8') : ''; }

async function until(predicate, done, ms = 15000) {
  const deadline = Date.now() + ms;
  let settled = false;
  if (done) done.then(() => { settled = true; });
  while (!predicate() && !settled && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
  assert.ok(predicate(), 'event did not occur before deadline or process exit');
}

for (const failure of ['', 'machine', 'viewer-browser', 'secret-helper', 'code-checks']) {
  test(`summary and exit: ${failure || 'success'}`, async t => {
    const f = fixture(t, failure);
    if (!failure) f.env.WHEELCHAIR_PROGRESS = '1';
    else delete f.env.WHEELCHAIR_PROGRESS;
    const { done } = run(f);
    const result = await done;
    assert.equal(result.code, failure ? 1 : 0, result.output);
    const progress = [...result.output.matchAll(/::wheelchair-progress::suites (\d+) 10/g)].map(m => Number(m[1]));
    assert.deepEqual(progress, failure ? [] : [0,1,2,3,4,5,6,7,8,9,10]);
    assert.ok(!events(f).includes('fd9-open'), 'lock fd 9 must not leak into workloads');
    const lines = fs.readFileSync(path.join(f.log, 'summary.txt'), 'utf8').trim().split('\n');
    assert.match(lines.shift(), /^commit [0-9a-f]{40}$/);
    assert.equal(lines.length, names.length);
    names.forEach((name, i) => assert.match(lines[i], new RegExp(`^suite ${name} exit ${name === failure ? 7 : 0} seconds \\d+$`)));
    const e = events(f).trim().split('\n').map(line => line.split(' '));
    if (failure) {
      for (const name of names) {
        const starts = e.filter(x => x[0] === name && x[1] === 'start');
        assert.equal(starts.length, name.endsWith('-helper') ? 2 : 1, `${name} starts`);
        assert.equal(new Set(starts.map(x => x.slice(4).join(' ').trim())).size, starts.length, `${name} commands`);
      }
      for (const helper of ['sudo-helper', 'secret-helper']) {
        const commands = e.filter(x => x[0] === helper && x[1] === 'start').map(x => x.slice(4).join(' ').trim());
        assert.ok(commands.some(command => command.endsWith(`python3 -m unittest discover -s ${helper}/test`)));
        assert.ok(commands.includes(`${helper}/test/install-test.sh`));
      }
    }
    const stamp = (name, event) => BigInt(e.find(x => x[0] === name && x[1] === event)[2]);
    assert.ok(stamp('viewer-browser', 'start') < stamp('machine', 'end') && stamp('machine', 'start') < stamp('viewer-browser', 'end'));
    for (const name of names) assert.match(result.output, new RegExp(`${name}: exit \\d+ seconds \\d+`));
  });
}

for (const signal of ['TERM', 'HUP']) {
  test(`${signal} stops both suites`, async t => {
    const f = fixture(t);
    const ownership = loadOwnership(f.dir);
    Object.assign(f.env, { BROWSER_SLEEP: '20', OTHER_SLEEP: '20' });
    const { child, done } = run(f);
    await until(() => events(f).includes('viewer-browser start') && events(f).includes('viewer-node start'), done);
    child.kill(`SIG${signal}`);
    const result = await done;
    assert.notEqual(result.code, 0);
    assert.match(events(f), /viewer-browser stopped/);
    assert.match(events(f), /viewer-node stopped/);
    assert.ok(!fs.existsSync(path.join(f.log, 'summary.txt')));
    for (const name of ['viewer-browser', 'viewer-node']) {
      const start = events(f).trim().split('\n').map(line => line.split(' ')).find(x => x[0] === name && x[1] === 'start');
      assert.ok(start, `${name} start recorded`);
      assert.ok(ownership.isStopped(Number(start[3])), `${name} pid ${start[3]} should be stopped`);
    }
  });
}

test('dirty tracked tree is refused', async t => {
  const f = fixture(t);
  fs.appendFileSync(path.join(f.dir, 'viewer/test/a.test.js'), 'dirty');
  const result = await run(f).done;
  assert.equal(result.code, 2);
  assert.match(result.output, /refusing dirty/);
});

const hasFlock = spawnSync('sh', ['-c', 'command -v flock'], { stdio: 'ignore' }).status === 0;
function second(f) { return { ...f, log: path.join(f.dir, 'logs2'), env: { ...f.env, EVENTS: path.join(f.dir, 'events2') } }; }

async function queued(t, normal = false) {
  if (!hasFlock) { t.skip('flock unavailable'); return; }
  const f = fixture(t);
  Object.assign(f.env, normal ? { BROWSER_SLEEP: '0.6', OTHER_SLEEP: '0.08' } : { BROWSER_SLEEP: '20', OTHER_SLEEP: '20' });
  const first = run(f, { detached: true });
  t.after(() => { try { process.kill(-first.child.pid, 'SIGKILL'); } catch {} });
  await until(() => events(f).includes('viewer-browser start') && events(f).includes('viewer-node start'), first.done);
  const g = second(f);
  Object.assign(g.env, { BROWSER_SLEEP: '0.1', OTHER_SLEEP: '0.1' });
  const waiter = run(g);
  let stderr = '';
  waiter.child.stderr.on('data', d => stderr += d);
  await until(() => stderr.includes('waiting for another full run'), waiter.done);
  assert.match(stderr, new RegExp(`pid=${first.child.pid} commit=[0-9a-f]{40}`));
  assert.equal(events(g), '');
  return { f, g, first, waiter };
}

test('full runs sharing a lock execute serially', async t => {
  const q = await queued(t, true); if (!q) return;
  assert.equal((await q.first.done).code, 0);
  assert.equal((await q.waiter.done).code, 0);
  const firstEnds = [...events(q.f).matchAll(/^[^ ]+ end (\d+)/gm)].map(m => BigInt(m[1]));
  const waiterStart = BigInt(events(q.g).match(/^[^ ]+ start (\d+)/m)[1]);
  assert.ok(firstEnds.every(stamp => stamp < waiterStart));
});

test('queued TERM exits promptly without suites or summary', async t => {
  const q = await queued(t); if (!q) return;
  const start = Date.now();
  q.waiter.child.kill('SIGTERM');
  assert.notEqual((await q.waiter.done).code, 0);
  assert.ok(Date.now() - start < 3000);
  assert.equal(events(q.g), '');
  assert.ok(!fs.existsSync(path.join(q.g.log, 'summary.txt')));
  q.first.child.kill('SIGTERM');
  await q.first.done;
});

test('active INT stops both suites before waiter starts', async t => {
  const q = await queued(t); if (!q) return;
  q.first.child.kill('SIGINT');
  await q.first.done;
  assert.equal((await q.waiter.done).code, 0);
  const stamp = (e, name, action) => BigInt(e.split('\n').find(x => x.startsWith(`${name} ${action} `)).split(' ')[2]);
  for (const name of ['viewer-browser', 'viewer-node']) {
    assert.ok(stamp(events(q.f), name, 'stopped') < stamp(events(q.g), 'viewer-node', 'start'));
  }
});

test('killing holder releases lock after supervised cleanup', async t => {
  const q = await queued(t); if (!q) return;
  const ownership = loadOwnership(q.f.dir);
  q.first.child.kill('SIGKILL');
  assert.equal((await q.waiter.done).code, 0);
  for (const line of events(q.f).split('\n')) {
    const match = line.match(/^(?:viewer-browser|viewer-node) start \d+ (\d+)/);
    if (match) assert.ok(ownership.isStopped(Number(match[1])), `suite pid ${match[1]} should be stopped before waiter ran`);
  }
  await q.first.done;
});

test('tracked edit while queued is refused after admission', async t => {
  const q = await queued(t); if (!q) return;
  fs.appendFileSync(path.join(q.f.dir, 'viewer/test/a.test.js'), 'dirty');
  q.first.child.kill('SIGTERM');
  await q.first.done;
  assert.equal((await q.waiter.done).code, 2);
  assert.equal(events(q.g), '');
  assert.ok(!fs.existsSync(path.join(q.g.log, 'summary.txt')));
});

test('runs without flock', async t => {
  const f = fixture(t);
  const bin = path.join(f.dir, 'no-flock');
  fs.mkdirSync(bin);
  for (const name of ['bash', 'git', 'mkdir', 'dirname', 'rm', 'sleep', 'date', 'grep', 'cat', 'ps']) {
    const found = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();
    if (found) fs.symlinkSync(found, path.join(bin, name));
  }
  f.env.PATH = `${f.dir}/bin:${bin}`;
  f.env.WHEELCHAIR_NODE_CONCURRENCY = '3';
  Object.assign(f.env, { BROWSER_SLEEP: '0.1', OTHER_SLEEP: '0.1' });
  const result = await run(f).done;
  assert.equal(result.code, 0, result.output);
  assert.ok(fs.existsSync(path.join(f.log, 'summary.txt')));
  assert.match(events(f), /viewer-node start .*--test-concurrency=3/);
  assert.match(events(f), /test-support start .*--test-concurrency=3/);
  assert.match(events(f), /machine concurrency 3/);
});

test('hooks finalization runs after machine timeout', async t => {
  const f = fixture(t);
  const fullRunFile = path.join(f.dir, 'test-support/full-run.sh');
  const updated = fs.readFileSync(fullRunFile, 'utf8').replace('2 machine 1200000 ', '2 machine 1500 ');
  fs.writeFileSync(fullRunFile, updated, { mode: 0o755 });

  const finalizeFile = path.join(f.dir, 'test-support/machine-hooks-finalize.sh');
  fs.writeFileSync(finalizeFile, fs.readFileSync(finalizeFile, 'utf8').replace(
    'before=$(cat "$state_file")',
    'printf "machine finalize %s\\n" "$(date +%s%N)" >> "$EVENTS"\nbefore=$(cat "$state_file")'
  ), { mode: 0o755 });

  fs.writeFileSync(path.join(f.dir, 'machine/test/run.sh'), `#!/bin/bash
trap 'printf "machine stopped %s\\n" "$(date +%s%N)" >> "$EVENTS"; exit 143' TERM HUP
mkdir -p "$HOME/.gemini/config"
printf '{"dirty":true}\\n' > "$HOME/.gemini/config/hooks.json"
printf 'machine modified-hooks %s\\n' "$(date +%s%N)" >> "$EVENTS"
sleep 20 &
wait $!
`, { mode: 0o755 });
  spawnSync('git', ['add', '.'], { cwd: f.dir });
  spawnSync('git', ['commit', '-qm', 'short machine timeout'], { cwd: f.dir });
  Object.assign(f.env, { BROWSER_SLEEP: '0.1', OTHER_SLEEP: '0.1' });
  const result = await run(f).done;
  assert.equal(result.code, 1, result.output);
  const machineLog = fs.readFileSync(path.join(f.log, 'machine.log'), 'utf8');
  assert.match(machineLog, /machine test suite modified/);
  const summary = fs.readFileSync(path.join(f.log, 'summary.txt'), 'utf8');
  assert.match(summary, /^suite machine exit 124 seconds \d+$/m);
  assert.match(summary, /^suite test-support exit 0 seconds \d+$/m);
  const e = events(f).trim().split('\n').map(line => line.split(' '));
  const stamp = (name, action) => BigInt(e.find(x => x[0] === name && x[1] === action)[2]);
  assert.ok(stamp('machine', 'stopped') < stamp('machine', 'finalize'), 'finalize must run after machine stops');
});

test('holder SIGKILL retains lock until browser and fixture watchdog detached payload exit', async t => {
  if (!hasFlock) { t.skip('flock unavailable'); return; }
  const f = fixture(t);
  const ownership = loadOwnership(f.dir);
  const browserChildFile = path.join(f.dir, 'browser-child.json');
  const browserWatchdogFile = path.join(f.dir, 'browser-watchdog.json');
  const fixturePayloadFile = path.join(f.dir, 'fixture-payload.json');
  const fixtureWatchdogFile = path.join(f.dir, 'fixture-watchdog.json');
  const releaseFile = path.join(f.dir, 'release-fixture');

  const payloadScript = path.join(f.dir, 'fixture-payload.js');
  fs.writeFileSync(payloadScript, `
const fs = require('node:fs');
const ownership = require(${JSON.stringify(path.join(f.dir, 'test-support/process-ownership'))});
let releasing = false;
process.on('SIGTERM', () => { releasing = true; });
fs.writeFileSync(${JSON.stringify(fixturePayloadFile)}, JSON.stringify(ownership.captureIdentity(process.pid, { group: true })));
const deadline = Date.now() + 15000;
const timer = setInterval(() => {
  if ((releasing && fs.existsSync(${JSON.stringify(releaseFile)})) || Date.now() >= deadline) {
    clearInterval(timer);
    fs.appendFileSync(process.env.EVENTS, 'fixture-payload end ' + (BigInt(Date.now()) * 1000000n) + '\\n');
    process.exit(0);
  }
}, 50);
`);

  const driverScript = path.join(f.dir, 'fixture-driver.js');
  fs.writeFileSync(driverScript, `
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const registry = require('./test-support/supervised-registry');
const ownership = require('./test-support/process-ownership');
const meta = registry.readMeta(process.env.WHEELCHAIR_SUPERVISED_REGISTRY);
if (meta && meta.watchdogPid) {
  fs.writeFileSync(${JSON.stringify(fixtureWatchdogFile)}, JSON.stringify(ownership.captureIdentity(meta.watchdogPid, { group: false })));
}
const child = spawn(process.execPath, [${JSON.stringify(payloadScript)}], { detached: true, stdio: 'ignore' });
registry.registerGroup(process.env.WHEELCHAIR_SUPERVISED_REGISTRY, child.pid, { label: 'fixture-payload', kind: 'detached' });
setInterval(() => {}, 1000);
`);

  fs.writeFileSync(path.join(f.dir, 'bin/npm'), `#!/bin/bash
if [[ $WAITER_FAST == 1 ]]; then
  printf 'viewer-browser start %s %s %s\\n' "$(date +%s%N)" "$$" "$0 $*" >> "$EVENTS"
  exit 0
fi
trap 'exit 0' TERM HUP
"${process.execPath}" -e '
  const fs = require("node:fs");
  const registry = require(process.argv[1]);
  const ownership = require(process.argv[2]);
  const meta = registry.readMeta(process.env.WHEELCHAIR_SUPERVISED_REGISTRY);
  if (meta && meta.watchdogPid) {
    fs.writeFileSync(process.argv[3], JSON.stringify(ownership.captureIdentity(meta.watchdogPid, { group: false })));
  }
' ${JSON.stringify(path.join(f.dir, 'test-support/supervised-registry'))} ${JSON.stringify(path.join(f.dir, 'test-support/process-ownership'))} ${JSON.stringify(browserWatchdogFile)}
sleep 20 &
child_pid=$!
"${process.execPath}" -e '
  const fs = require("node:fs");
  const ownership = require(process.argv[1]);
  fs.writeFileSync(process.argv[2], JSON.stringify(ownership.captureIdentity(Number(process.argv[3]), { group: false })));
' ${JSON.stringify(path.join(f.dir, 'test-support/process-ownership'))} ${JSON.stringify(browserChildFile)} "$child_pid"
printf 'viewer-browser start %s %s %s\\n' "$(date +%s%N)" "$$" "$0 $*" >> "$EVENTS"
wait "$child_pid"
`, { mode: 0o755 });

  fs.writeFileSync(path.join(f.dir, 'bin/node'), `#!/bin/bash
if [[ $1 == */node-concurrency.js || $1 == */supervised-run.js ]]; then exec "${process.execPath}" "$@"; fi
if [[ $WAITER_FAST == 1 ]]; then
  case "$0 $*" in
    *viewer/test*) printf 'viewer-node start %s %s\\n' "$(date +%s%N)" "$$" >> "$EVENTS"; exit 0;;
    *test-support/test*) printf 'test-support start %s %s\\n' "$(date +%s%N)" "$$" >> "$EVENTS"; exit 0;;
  esac
fi
case "$0 $*" in
  *viewer/test*) printf 'viewer-node start %s %s\\n' "$(date +%s%N)" "$$" >> "$EVENTS"; exit 0;;
  *test-support/test*)
    printf 'test-support start %s %s\\n' "$(date +%s%N)" "$$" >> "$EVENTS"
    WHEELCHAIR_SUPERVISED_WATCHDOG=fixture "${process.execPath}" "${path.join(f.dir, 'test-support/supervised-run.js')}" --timeout-ms 30000 --grace-ms 10000 --label fixture-watchdog -- "${process.execPath}" ${JSON.stringify(driverScript)}
    exit $?
    ;;
esac
`, { mode: 0o755 });

  fs.writeFileSync(path.join(f.dir, 'machine/test/run.sh'), `#!/bin/bash
printf 'machine start %s %s\\n' "$(date +%s%N)" "$$" >> "$EVENTS"
exit 0
`, { mode: 0o755 });

  spawnSync('git', ['add', '.'], { cwd: f.dir });
  spawnSync('git', ['commit', '-qm', 'lock barrier fixture'], { cwd: f.dir });

  const first = run(f, { detached: true });
  t.after(() => {
    try { fs.writeFileSync(releaseFile, '1'); } catch {}
    try { process.kill(-first.child.pid, 'SIGKILL'); } catch {}
  });

  await until(
    () => fs.existsSync(browserChildFile) && fs.existsSync(browserWatchdogFile) && fs.existsSync(fixturePayloadFile) && fs.existsSync(fixtureWatchdogFile),
    first.done,
    15000
  );
  const browserChild = JSON.parse(fs.readFileSync(browserChildFile, 'utf8'));
  const browserWatchdog = JSON.parse(fs.readFileSync(browserWatchdogFile, 'utf8'));
  const fixturePayload = JSON.parse(fs.readFileSync(fixturePayloadFile, 'utf8'));
  const fixtureWatchdog = JSON.parse(fs.readFileSync(fixtureWatchdogFile, 'utf8'));
  assert.ok(ownership.verifyIdentity(browserChild) && ownership.verifyIdentity(browserWatchdog));
  assert.ok(ownership.verifyIdentity(fixturePayload) && ownership.verifyIdentity(fixtureWatchdog));

  const g = second(f);
  Object.assign(g.env, { WAITER_FAST: '1', BROWSER_SLEEP: '0.1', OTHER_SLEEP: '0.1' });
  const waiter = run(g);
  let stderr = '';
  waiter.child.stderr.on('data', d => stderr += d);
  await until(() => stderr.includes('waiting for another full run'), waiter.done, 10000);

  // Kill ONLY the full-run holder shell.
  first.child.kill('SIGKILL');
  await first.done;

  // Wait until BOTH browser child AND browser watchdog have exited (proving browser lock share is released).
  await until(
    () => ownership.isStopped(browserChild.pid) && !ownership.verifyIdentity(browserWatchdog),
    null,
    10000
  );
  await new Promise(r => setTimeout(r, 400));
  assert.ok(ownership.verifyIdentity(fixturePayload), 'fixture payload should still be alive before release');
  assert.equal(events(g), '', 'waiter must remain blocked while fixture watchdog holds lock');

  // Release fixture payload and verify waiter completes with healthy stubs after both watchdogs and payloads exit.
  fs.writeFileSync(releaseFile, '1');
  const waiterRes = await waiter.done;
  assert.equal(waiterRes.code, 0, waiterRes.output);
  assert.ok(fs.existsSync(path.join(g.log, 'summary.txt')));
  assert.ok(ownership.isStopped(browserChild.pid), 'browser child must be gone');
  assert.ok(!ownership.verifyIdentity(browserWatchdog), 'browser watchdog must be gone');
  assert.ok(!ownership.verifyIdentity(fixtureWatchdog), 'fixture watchdog must be gone');
  assert.ok(!ownership.verifyIdentity(fixturePayload), 'fixture payload must be gone');
});


test('code checks run directly in both cache modes', async t => {
  for (const cached of [false, true]) {
    const f = fixture(t);
    if (cached) { fs.writeFileSync(path.join(f.dir, 'test-support/cached-run.js'), ''); spawnSync('git', ['add', '.'], { cwd: f.dir }); spawnSync('git', ['commit', '-qm', 'cache'], { cwd: f.dir }); }
    else f.env.WHEELCHAIR_NO_CACHE = '1';
    const result = await run(f).done;
    assert.equal(result.code, 0, result.output);
    assert.match(events(f), /^code-checks start .*\/node [^\n ]*\/test-support\/code-checks\.js$/m);
    assert.match(fs.readFileSync(path.join(f.log, 'summary.txt'), 'utf8'), /^suite code-checks exit 0 seconds \d+$/m);
  }
});
