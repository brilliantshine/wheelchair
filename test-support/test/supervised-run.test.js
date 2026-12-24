'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const helper = require('../run-dir');
const ownership = require('../process-ownership');
const registry = require('../supervised-registry');

const supervisedRunPath = path.resolve(__dirname, '..', 'supervised-run.js');
const hasFlock = spawnSync('sh', ['-c', 'command -v flock'], { stdio: 'ignore' }).status === 0;

function sandbox() {
  return helper.makeTempSync('sup-');
}

function cleanEnv(root) {
  const env = { ...process.env, TMPDIR: root };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

// Fixture startup is several process starts deep, which takes seconds on a GitHub Mac.
function waitFile(filePath, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tick = () => {
      if (fs.existsSync(filePath)) {
        const content = fs.readFileSync(filePath, 'utf8').trim();
        if (content) return resolve(content);
      }
      if (Date.now() >= deadline) return reject(new Error(`timed out waiting for ${filePath}`));
      setTimeout(tick, 20);
    };
    tick();
  });
}

function waitExited(child, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out waiting for child exit')), timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

async function waitStopped(pid, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!ownership.isStopped(pid) && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 25));
  }
  return ownership.isStopped(pid);
}

// Expires the watchdog's --timeout-ms deadline once every ready file exists, so a slow
// process start cannot use up the time a fixture needs to reach the state under test.
const DEADLINE_MS = 1200;
function deadlineWhenReady(root, readyFiles) {
  const preload = path.join(root, 'deadline-when-ready.js');
  fs.writeFileSync(preload, `
    'use strict';
    const fs = require('node:fs');
    if (process.env.WHEELCHAIR_SUPERVISED_WATCHDOG === '1') {
      const original = globalThis.setTimeout;
      globalThis.setTimeout = function(callback, ms, ...args) {
        if (ms !== ${DEADLINE_MS}) return original(callback, ms, ...args);
        const giveUp = Date.now() + 30000;
        const poll = setInterval(() => {
          const ready = ${JSON.stringify(readyFiles)}.every(file => fs.existsSync(file));
          if (!ready && Date.now() < giveUp) return;
          clearInterval(poll);
          // Let the event loop read output the fixture wrote before its ready file.
          setImmediate(callback);
        }, 20);
        return poll;
      };
    }
  `);
  const env = cleanEnv(root);
  env.NODE_OPTIONS = registry.buildNodeOptions(env.NODE_OPTIONS, preload);
  return env;
}

test('success with lingering descendant exits 0 and cleans up descendant', async () => {
  const root = sandbox();
  const pidFile = path.join(root, 'child.pid');
  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '10000',
    '--label', 'success-descendant',
    '--grace-ms', '300',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
      console.log('ok');
      process.exit(0);
    `,
  ], { env: { ...process.env, TMPDIR: root }, encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /^ok/m);
  const childPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  assert.ok(childPid > 0);
  assert.equal(await waitStopped(childPid, 3000), true, 'lingering descendant should be cleaned up');
});

test('nonzero exit status is preserved', () => {
  const root = sandbox();
  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '10000',
    '--label', 'nonzero-case',
    '--',
    process.execPath, '-e', 'process.stderr.write("boom\\n"); process.exit(42);',
  ], { env: { ...process.env, TMPDIR: root }, encoding: 'utf8' });

  assert.equal(res.status, 42);
  assert.match(res.stderr, /boom/);
});

test('timeout with two fixture node test files reports only the stalling buffered file', () => {
  const root = sandbox();
  const passFile = path.join(root, 'fast.test.js');
  const stallFile = path.join(root, 'stall.test.js');
  const passDone = path.join(root, 'fast-done');
  const stallReady = path.join(root, 'stall-ready');
  fs.writeFileSync(passFile, `
    const { test } = require('node:test');
    test('fast', () => {});
    // Runs after the preload's own exit handler has unregistered this file.
    process.on('exit', () => require('node:fs').writeFileSync(${JSON.stringify(passDone)}, '1'));
  `);
  fs.writeFileSync(stallFile, `
    const { test } = require('node:test');
    test('stall', async () => {
      console.log('buffered-output-not-flushed');
      require('node:fs').writeFileSync(${JSON.stringify(stallReady)}, '1');
      setInterval(() => {}, 1000);
      await new Promise(() => {});
    });
  `);

  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', String(DEADLINE_MS),
    '--grace-ms', '200',
    '--label', 'two-file-timeout',
    '--',
    process.execPath, '--test', '--test-concurrency=2', passFile, stallFile,
  ], { env: deadlineWhenReady(root, [passDone, stallReady]), encoding: 'utf8' });

  assert.equal(res.status, 124);
  assert.match(res.stderr, /two-file-timeout timed out after 1200ms \(status 124\)/);
  assert.match(res.stderr, new RegExp(`active test file: ${stallFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.doesNotMatch(res.stderr, /fast\.test\.js/);
});

test('timeout with multiple active node test files reports candidates plural', () => {
  const root = sandbox();
  const stallA = path.join(root, 'stall-a.test.js');
  const stallB = path.join(root, 'stall-b.test.js');
  const body = `const { test } = require('node:test'); test('hang', () => { require('node:fs').writeFileSync(__filename + '.ready', '1'); setInterval(() => {}, 1000); return new Promise(() => {}); });\n`;
  fs.writeFileSync(stallA, body);
  fs.writeFileSync(stallB, body);

  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', String(DEADLINE_MS),
    '--grace-ms', '200',
    '--label', 'plural-timeout',
    '--',
    process.execPath, '--test', '--test-concurrency=2', stallA, stallB,
  ], { env: deadlineWhenReady(root, [`${stallA}.ready`, `${stallB}.ready`]), encoding: 'utf8' });

  assert.equal(res.status, 124);
  assert.match(res.stderr, /active test file candidates:/);
  assert.ok(res.stderr.includes(stallA));
  assert.ok(res.stderr.includes(stallB));
});

test('timeout during node test startup before any file becomes active reports startup stall', () => {
  const root = sandbox();
  const stallPreload = path.join(root, 'stall-preload.js');
  const neverRunTest = path.join(root, 'never.test.js');
  fs.writeFileSync(stallPreload, 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10000);\n');
  fs.writeFileSync(neverRunTest, 'const { test } = require("node:test"); test("x", () => {});\n');

  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '800',
    '--grace-ms', '200',
    '--label', 'startup-stall',
    '--',
    process.execPath, '--require', stallPreload, '--test', neverRunTest,
  ], { env: { ...process.env, TMPDIR: root }, encoding: 'utf8' });

  assert.equal(res.status, 124);
  assert.match(res.stderr, /startup stalled before any test file became active/);
});

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) {
  test(`${signal} stops command and TERM-resistant grandchild within bounded grace`, async () => {
    const root = sandbox();
    const gcPidFile = path.join(root, 'resistant.pid');
    const readyFile = path.join(root, 'ready');
    const graceFile = path.join(root, 'grace.log');
    const gcScript = path.join(root, 'resistant.js');
    // Logs how long it has outlived TERM, which times the grace without process start or ps.
    fs.writeFileSync(gcScript, `
      const fs = require('node:fs');
      process.on('SIGTERM', () => {
        const since = Date.now();
        setInterval(() => fs.appendFileSync(${JSON.stringify(graceFile)}, (Date.now() - since) + '\\n'), 20);
      });
      fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(process.pid));
      fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
      setInterval(() => {}, 1000);
    `);

    const child = spawn(process.execPath, [
      supervisedRunPath,
      '--timeout-ms', '20000',
      '--grace-ms', '300',
      '--label', `sig-${signal}`,
      '--',
      process.execPath, '-e', `
        const { spawn } = require('node:child_process');
        spawn(process.execPath, [${JSON.stringify(gcScript)}], { detached: true, stdio: 'ignore' });
        setInterval(() => {}, 1000);
      `,
    ], { env: { ...process.env, TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe'] });

    await waitFile(readyFile);
    const gcPid = Number(fs.readFileSync(gcPidFile, 'utf8').trim());
    assert.equal(ownership.isStopped(gcPid), false);

    child.kill(signal);
    const { code } = await waitExited(child, 15000);

    assert.notEqual(code, 0);
    assert.equal(await waitStopped(gcPid, 2000), true, 'TERM-resistant grandchild must be killed');
    // A starved grandchild can be killed before it logs anything, which is also bounded.
    const logged = fs.existsSync(graceFile) ? fs.readFileSync(graceFile, 'utf8').trim().split('\n') : ['0'];
    const survivedMs = Number(logged.at(-1));
    assert.ok(survivedMs < 4000, `grandchild outlived TERM by ${survivedMs}ms with a 300ms grace`);
  });
}

test('caller SIGKILL triggers watchdog cleanup of owned detached group', async () => {
  const root = sandbox();
  const gcPidFile = path.join(root, 'gc.pid');
  const readyFile = path.join(root, 'ready');

  const sup = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '20000',
    '--grace-ms', '250',
    '--label', 'caller-kill',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { detached: true, stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
      fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
      setInterval(() => {}, 1000);
    `,
  ], { env: { ...process.env, TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe'] });

  await waitFile(readyFile);
  const gcPid = Number(fs.readFileSync(gcPidFile, 'utf8').trim());
  assert.equal(ownership.isStopped(gcPid), false);

  sup.kill('SIGKILL');
  await waitExited(sup, 5000);
  assert.equal(await waitStopped(gcPid, 5000), true, 'watchdog must clean up detached group after caller SIGKILL');
});

test('overlapping runs stay isolated when one is killed', async () => {
  const root = sandbox();
  const pidAFile = path.join(root, 'a.pid');
  const pidBFile = path.join(root, 'b.pid');

  const runA = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '20000',
    '--grace-ms', '200',
    '--label', 'overlap-a',
    '--',
    process.execPath, '-e', `require('node:fs').writeFileSync(${JSON.stringify(pidAFile)}, String(process.pid)); setInterval(() => {}, 1000);`,
  ], { env: { ...process.env, TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe'] });

  const runB = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '20000',
    '--grace-ms', '200',
    '--label', 'overlap-b',
    '--',
    process.execPath, '-e', `require('node:fs').writeFileSync(${JSON.stringify(pidBFile)}, String(process.pid)); setInterval(() => {}, 1000);`,
  ], { env: { ...process.env, TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe'] });

  const pidA = Number(await waitFile(pidAFile));
  const pidB = Number(await waitFile(pidBFile));

  runA.kill('SIGTERM');
  await waitExited(runA, 5000);
  assert.equal(await waitStopped(pidA, 2000), true, 'runA child should be stopped');
  assert.equal(ownership.isStopped(pidB), false, 'runB child must survive untouched');

  runB.kill('SIGTERM');
  await waitExited(runB, 5000);
  assert.equal(await waitStopped(pidB, 2000), true);
});

test('setup and finalize scripts share WHEELCHAIR_TEST_RUN_DIR, preserve 124, and propagate guard errors', () => {
  const root = sandbox();
  const setupScript = path.join(root, 'setup.sh');
  const finalizeOk = path.join(root, 'finalize-ok.sh');
  const finalizeFail = path.join(root, 'finalize-fail.sh');
  const orderLog = path.join(root, 'order.log');

  fs.writeFileSync(setupScript, `#!/usr/bin/env bash
echo "setup:$WHEELCHAIR_TEST_RUN_DIR" >> ${JSON.stringify(orderLog)}
echo "token-123" > "$WHEELCHAIR_TEST_RUN_DIR/state.txt"
`);
  fs.writeFileSync(finalizeOk, `#!/usr/bin/env bash
val=$(cat "$WHEELCHAIR_TEST_RUN_DIR/state.txt")
echo "finalize:$val" >> ${JSON.stringify(orderLog)}
`);
  fs.writeFileSync(finalizeFail, `#!/usr/bin/env bash
echo "guard-fail" >&2
exit 7
`);

  // Case 1: timeout preserves 124 when finalize succeeds, and runs finalize after cleanup
  const resTimeout = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '400',
    '--grace-ms', '150',
    '--label', 'setup-finalize-124',
    '--setup', setupScript,
    '--finalize', finalizeOk,
    '--',
    process.execPath, '-e', 'setInterval(() => {}, 1000);',
  ], { env: { ...process.env, TMPDIR: root }, encoding: 'utf8' });

  assert.equal(resTimeout.status, 124, resTimeout.stderr);
  const lines = fs.readFileSync(orderLog, 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^setup:/);
  assert.equal(lines[1], 'finalize:token-123');

  // Case 2: test exits 0, finalize fails -> propagates guard error 7
  const resGuard = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '5000',
    '--label', 'guard-error',
    '--setup', setupScript,
    '--finalize', finalizeFail,
    '--',
    process.execPath, '-e', 'process.exit(0);',
  ], { env: { ...process.env, TMPDIR: root }, encoding: 'utf8' });

  assert.equal(resGuard.status, 7);
  assert.match(resGuard.stderr, /guard-fail/);
});

test('the supplied lock descriptor does not reach the test command', () => {
  const root = sandbox();
  const lockFile = path.join(root, 'test.lock');
  const scriptPath = path.join(root, 'run-with-lock.sh');
  const childInoFile = path.join(root, 'child-fd.txt');

  fs.writeFileSync(scriptPath, `#!/usr/bin/env bash
exec 9>>${JSON.stringify(lockFile)}
node ${JSON.stringify(supervisedRunPath)} --timeout-ms 10000 --grace-ms 200 --lock-fd 9 --label lock-test -- node -e '
  const fs = require("node:fs");
  let info = "closed";
  try { info = String(fs.fstatSync(9).ino); } catch {}
  fs.writeFileSync(${JSON.stringify(childInoFile)}, info);
'
`);

  const lockIno = (() => {
    fs.writeFileSync(lockFile, '');
    return fs.statSync(lockFile).ino;
  })();

  const res = spawnSync('bash', [scriptPath], { env: { ...process.env, TMPDIR: root }, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const childFd = fs.readFileSync(childInoFile, 'utf8').trim();
  assert.notEqual(childFd, String(lockIno), 'command must not inherit the lock fd');
});

test('nested fixture watchdog is cleaned up when outer supervised run is cancelled', async () => {
  const root = sandbox();
  const innerChildPidFile = path.join(root, 'inner-child.pid');
  const readyFile = path.join(root, 'nested-ready');

  const outer = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '20000',
    '--grace-ms', '300',
    '--label', 'outer-nested',
    '--',
    process.execPath, '-e', `
      const { spawn } = require('node:child_process');
      const inner = spawn(process.execPath, [
        ${JSON.stringify(supervisedRunPath)},
        '--timeout-ms', '20000',
        '--grace-ms', '300',
        '--label', 'inner-fixture',
        '--',
        process.execPath, '-e', \`
          const fs = require('node:fs');
          const { spawn } = require('node:child_process');
          const dc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { detached: true, stdio: 'ignore' });
          fs.writeFileSync(${JSON.stringify(innerChildPidFile)}, String(dc.pid));
          fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
          setInterval(() => {}, 1000);
        \`
      ], { stdio: 'ignore' });
      setInterval(() => {}, 1000);
    `,
  ], { env: { ...process.env, TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe'] });

  await waitFile(readyFile);
  const innerChildPid = Number(fs.readFileSync(innerChildPidFile, 'utf8').trim());
  assert.equal(ownership.isStopped(innerChildPid), false);

  outer.kill('SIGTERM');
  await waitExited(outer, 8000);
  assert.equal(await waitStopped(innerChildPid, 3000), true, 'nested fixture detached child must be stopped');
});

test('watchdog cleans up owned child even after caller checkout directory is deleted', async () => {
  const root = sandbox();
  const checkoutDir = path.join(root, 'disposable-checkout');
  fs.mkdirSync(checkoutDir, { recursive: true });
  const gcPidFile = path.join(root, 'checkout-gc.pid');
  const readyFile = path.join(root, 'checkout-ready');

  const sup = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '20000',
    '--grace-ms', '250',
    '--label', 'deleted-checkout',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { detached: true, stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
      fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
      setInterval(() => {}, 1000);
    `,
  ], { cwd: checkoutDir, env: { ...process.env, TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe'] });

  await waitFile(readyFile);
  const gcPid = Number(fs.readFileSync(gcPidFile, 'utf8').trim());
  fs.rmSync(checkoutDir, { recursive: true, force: true });
  assert.equal(fs.existsSync(checkoutDir), false);
  assert.equal(ownership.isStopped(gcPid), false);

  sup.kill('SIGKILL');
  await waitExited(sup, 5000);
  assert.equal(await waitStopped(gcPid, 5000), true, 'watchdog must clean up even after checkout deletion');
});

test('detached preload gates payload start until group ownership is recorded', () => {
  const root = sandbox();
  const markerFile = path.join(root, 'payload-ran.json');

  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '10000',
    '--label', 'exec-gate',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const path = require('node:path');
      const { spawn } = require('node:child_process');
      const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
      const assert = require('node:assert/strict');
      const { trackChild } = require(${JSON.stringify(require.resolve('../run-dir'))});
      const child = spawn(process.execPath, ['-e', \`
        const fs = require('node:fs');
        const path = require('node:path');
        const regFile = path.join(\${JSON.stringify(regDir)}, 'groups', 'group-' + process.pid + '.json');
        const exists = fs.existsSync(regFile);
        fs.writeFileSync(${JSON.stringify(markerFile)}, JSON.stringify({ pid: process.pid, registeredBeforeStart: exists }));
      \`], { detached: true, stdio: 'ignore' });
      const groupFile = path.join(regDir, 'groups', 'group-' + child.pid + '.json');
      const before = JSON.parse(fs.readFileSync(groupFile, 'utf8'));
      trackChild(child, { group: true });
      assert.ok(before.launchId);
      assert.deepEqual(JSON.parse(fs.readFileSync(groupFile, 'utf8')), before);
      child.on('exit', (code) => process.exit(code || 0));
    `,
  ], { env: cleanEnv(root), encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  const info = JSON.parse(fs.readFileSync(markerFile, 'utf8'));
  assert.equal(info.registeredBeforeStart, true, 'group-<pgid>.json must exist before detached payload runs');
});

test('detached exec gate works under restricted PATH fixture', () => {
  const root = sandbox();
  const shimDir = path.join(root, 'shims');
  fs.mkdirSync(shimDir, { recursive: true });
  const shim = path.join(shimDir, 'my-shim');
  const outFile = path.join(root, 'shim-ran.txt');
  fs.writeFileSync(shim, `#!/bin/sh\necho "ran" > ${JSON.stringify(outFile)}\n`);
  fs.chmodSync(shim, 0o755);

  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '10000',
    '--label', 'restricted-path-gate',
    '--',
    process.execPath, '-e', `
      const { spawn } = require('node:child_process');
      const c = spawn('my-shim', [], {
        detached: true,
        stdio: 'ignore',
        env: { PATH: ${JSON.stringify(shimDir)} },
      });
      c.on('exit', code => process.exit(code || 0));
    `,
  ], { env: cleanEnv(root), encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  assert.equal(fs.readFileSync(outFile, 'utf8').trim(), 'ran');
});

test('cancelling during setup stops setup group before finalize and lock release', async () => {
  const root = sandbox();
  const setupScript = path.join(root, 'setup-stall.sh');
  const finalizeScript = path.join(root, 'finalize-check.sh');
  const setupPidFile = path.join(root, 'setup-child.pid');
  const setupReadyFile = path.join(root, 'setup-ready');
  const finalizeResultFile = path.join(root, 'finalize-saw-stopped.txt');

  fs.writeFileSync(setupScript, `#!/usr/bin/env bash
sleep 30 &
echo $! > ${JSON.stringify(setupPidFile)}
echo "ready" > ${JSON.stringify(setupReadyFile)}
wait
`);
  fs.writeFileSync(finalizeScript, `#!/usr/bin/env bash
pid=$(cat ${JSON.stringify(setupPidFile)})
if kill -0 "$pid" 2>/dev/null; then
  echo "still-alive" > ${JSON.stringify(finalizeResultFile)}
else
  echo "stopped" > ${JSON.stringify(finalizeResultFile)}
fi
`);

  const sup = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '20000',
    '--grace-ms', '200',
    '--label', 'cancel-during-setup',
    '--setup', setupScript,
    '--finalize', finalizeScript,
    '--',
    process.execPath, '-e', 'process.exit(0);',
  ], { env: cleanEnv(root), stdio: ['ignore', 'pipe', 'pipe'] });

  await waitFile(setupReadyFile);
  const setupChildPid = Number(fs.readFileSync(setupPidFile, 'utf8').trim());
  assert.equal(ownership.isStopped(setupChildPid), false);

  sup.kill('SIGTERM');
  const { code } = await waitExited(sup, 5000);
  assert.notEqual(code, 0);
  assert.equal(ownership.isStopped(setupChildPid), true, 'setup child must be stopped');
  assert.equal(fs.readFileSync(finalizeResultFile, 'utf8').trim(), 'stopped', 'setup group must be stopped before finalize runs');
});

test('normal exit preserves trailing stdout and stderr', () => {
  const root = sandbox();
  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '10000',
    '--label', 'stdio-drain',
    '--',
    process.execPath, '-e', 'for (let i = 0; i < 200; i++) { process.stdout.write("out-" + i + "\\n"); process.stderr.write("err-" + i + "\\n"); }',
  ], { env: cleanEnv(root), encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  assert.ok(res.stdout.includes('out-199\n'), 'trailing stdout must not be truncated');
  assert.ok(res.stderr.includes('err-199\n'), 'trailing stderr must not be truncated');
});

test('supervised command receives WHEELCHAIR_SUPERVISED_LABEL', () => {
  const root = sandbox();
  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '10000',
    '--label', 'suite-label-check',
    '--',
    process.execPath, '-e', 'console.log(process.env.WHEELCHAIR_SUPERVISED_LABEL);',
  ], { env: cleanEnv(root), encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), 'suite-label-check');
});

test('timeout during startup via bash run.sh wrapper reports startup stall', () => {
  const root = sandbox();
  const wrapper = path.join(root, 'run.sh');
  fs.writeFileSync(wrapper, '#!/usr/bin/env bash\nsleep 10\n');

  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '500',
    '--grace-ms', '150',
    '--label', 'bash-wrapper-startup',
    '--',
    'bash', wrapper,
  ], { env: cleanEnv(root), encoding: 'utf8' });

  assert.equal(res.status, 124);
  assert.match(res.stderr, /startup stalled before any test file became active/);
});

test('timeout reports active browser project/spec from registry and list reporter output', () => {
  const root = sandbox();
  const registryModPath = path.resolve(__dirname, '..', 'supervised-registry.js');
  const regReady = path.join(root, 'reg-ready');
  const listReady = path.join(root, 'list-ready');

  const regRes = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', String(DEADLINE_MS),
    '--grace-ms', '150',
    '--label', 'browser-reg-timeout',
    '--',
    process.execPath, '-e', `
      const reg = require(${JSON.stringify(registryModPath)});
      reg.registerActiveBrowser(process.env.WHEELCHAIR_SUPERVISED_REGISTRY, {
        project: 'firefox',
        spec: 'test/browser.spec.js:42:5',
      });
      console.log('  1 [chromium] › test/other.spec.js:10:1 › passed');
      require('node:fs').writeFileSync(${JSON.stringify(regReady)}, '1');
      setInterval(() => {}, 1000);
    `,
  ], { env: deadlineWhenReady(root, [regReady]), encoding: 'utf8' });

  assert.equal(regRes.status, 124);
  assert.match(regRes.stdout, /\[chromium\] › test\/other\.spec\.js:10:1/);
  assert.match(regRes.stderr, /active browser project\/spec: \[firefox\] test\/browser\.spec\.js:42:5/);

  const listRes = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', String(DEADLINE_MS),
    '--grace-ms', '150',
    '--label', 'browser-list-timeout',
    '--',
    process.execPath, '-e', `
      console.log('  2 [chromium] › test/draw.spec.js:15:3 › draws');
      require('node:fs').writeFileSync(${JSON.stringify(listReady)}, '1');
      setInterval(() => {}, 1000);
    `,
  ], { env: deadlineWhenReady(root, [listReady]), encoding: 'utf8' });

  assert.equal(listRes.status, 124);
  assert.match(listRes.stdout, /\[chromium\] › test\/draw\.spec\.js:15:3/);
  assert.match(listRes.stderr, /active browser project\/spec: \[chromium\] test\/draw\.spec\.js:15:3/);
});

test('multi-level nested fixture watchdogs are force-cleaned before releasing any held lock', async () => {
  const root = sandbox();
  const lockFile = path.join(root, 'tree.lock');
  fs.writeFileSync(lockFile, '');
  const innerPayloadPidFile = path.join(root, 'inner-payload.pid');
  const readyFile = path.join(root, 'tree-ready');
  const outerCallerScript = path.join(root, 'outer-holder.sh');

  const unrelated = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], {
    detached: true,
    stdio: 'ignore',
  });

  try {
    const innerScript = path.join(root, 'inner-payload.js');
    const middleScript = path.join(root, 'middle-runner.js');
    const outerScript = path.join(root, 'outer-runner.js');

    fs.writeFileSync(innerScript, `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      const p = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);'], { detached: true, stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(innerPayloadPidFile)}, String(p.pid));
      fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
      setInterval(() => {}, 1000);
    `);

    fs.writeFileSync(middleScript, `
      const { spawn } = require('node:child_process');
      spawn(process.execPath, [
        ${JSON.stringify(supervisedRunPath)},
        '--timeout-ms', '30000',
        '--grace-ms', '250',
        '--label', 'inner-tree',
        '--',
        process.execPath, ${JSON.stringify(innerScript)},
      ], { stdio: 'ignore' });
      setInterval(() => {}, 1000);
    `);

    fs.writeFileSync(outerScript, `
      const { spawn } = require('node:child_process');
      spawn(process.execPath, [
        ${JSON.stringify(supervisedRunPath)},
        '--timeout-ms', '30000',
        '--grace-ms', '250',
        '--label', 'middle-tree',
        '--',
        process.execPath, ${JSON.stringify(middleScript)},
      ], { stdio: 'ignore' });
      setInterval(() => {}, 1000);
    `);

    fs.writeFileSync(outerCallerScript, `#!/usr/bin/env bash
exec 9>>${JSON.stringify(lockFile)}
${hasFlock ? 'flock -n 9 || exit 99' : ''}
exec node ${JSON.stringify(supervisedRunPath)} --timeout-ms 30000 --grace-ms 250 --lock-fd 9 --label outer-tree -- ${JSON.stringify(process.execPath)} ${JSON.stringify(outerScript)}
`);

    const outer = spawn('bash', [outerCallerScript], {
      env: cleanEnv(root),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const exited = waitExited(outer, 40000);
    exited.catch(() => {});
    await waitFile(readyFile);
    const innerPayloadPid = Number(fs.readFileSync(innerPayloadPidFile, 'utf8').trim());
    assert.ok(innerPayloadPid > 0);
    assert.equal(ownership.isStopped(innerPayloadPid), false);

    // Only the watchdogs survive the death of the outer caller.
    outer.kill('SIGKILL');
    assert.equal((await exited).signal, 'SIGKILL');

    if (hasFlock) {
      const waiter = spawnSync('bash', ['-c', `exec 9>>${JSON.stringify(lockFile)}; flock 9`], {
        timeout: 8000,
        encoding: 'utf8',
      });
      assert.equal(waiter.status, 0, 'lock must eventually be released after tree cleanup');
      assert.equal(ownership.isStopped(innerPayloadPid), true, 'deep nested detached payload must be stopped before lock release');
    } else {
      assert.equal(await waitStopped(innerPayloadPid, 8000), true, 'deep nested detached payload must stop without flock');
    }
    assert.equal(ownership.isStopped(unrelated.pid), false, 'unrelated process must survive');
  } finally {
    try { process.kill(-unrelated.pid, 'SIGKILL'); } catch {}
    await waitExited(unrelated, 3000).catch(() => {});
  }
});

function writeHideProcPreload(dir) {
  const preload = path.join(dir, 'hide-proc-stat.js');
  fs.writeFileSync(preload, `
    'use strict';
    const fs = require('node:fs');
    const orig = fs.existsSync;
    fs.existsSync = function(p) {
      if (p === '/proc/self/stat') return false;
      return orig.apply(this, arguments);
    };
  `);
  return preload;
}

test('forced ps backend: success with lingering /bin/sleep 6 descendant exits 0 and cleans up descendant', async () => {
  const root = sandbox();
  const preload = writeHideProcPreload(root);
  const pidFile = path.join(root, 'sleep.pid');
  const env = cleanEnv(root);
  env.NODE_OPTIONS = `--require ${preload}`;

  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '10000',
    '--grace-ms', '300',
    '--label', 'forced-ps-lingering-sleep',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      const c = spawn('/bin/sleep', ['6'], { stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
      console.log('ok');
      process.exit(0);
    `,
  ], { env, encoding: 'utf8' });

  const sleepPid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8').trim()) : 0;
  try {
    assert.equal(res.status, 0, res.stderr);
    assert.doesNotMatch(res.stderr, /cleanup failed to stop all owned processes/);
    assert.match(res.stdout, /^ok/m);
    assert.ok(sleepPid > 0);
    assert.equal(await waitStopped(sleepPid, 3000), true, 'lingering /bin/sleep 6 must be stopped');
  } finally {
    if (sleepPid > 0) try { process.kill(sleepPid, 'SIGKILL'); } catch {}
  }
});

test('forced ps backend: TERM killing group leader before TERM-resistant descendant still cleans up descendant', async () => {
  const root = sandbox();
  const preload = writeHideProcPreload(root);
  const gcPidFile = path.join(root, 'resistant.pid');
  const readyFile = path.join(root, 'ready');
  const env = cleanEnv(root);
  env.NODE_OPTIONS = `--require ${preload}`;

  const child = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '20000',
    '--grace-ms', '300',
    '--label', 'forced-ps-term-resistant',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      const gc = spawn('/bin/sh', ['-c', 'trap "" TERM; /bin/sleep 6'], { stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
      fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
      setTimeout(() => {}, 6000);
    `,
  ], { env, stdio: ['ignore', 'pipe', 'pipe'] });

  let gcPid = 0;
  try {
    await waitFile(readyFile);
    gcPid = Number(fs.readFileSync(gcPidFile, 'utf8').trim());
    assert.ok(gcPid > 0);
    assert.equal(ownership.isStopped(gcPid), false);

    const start = Date.now();
    child.kill('SIGTERM');
    const { code } = await waitExited(child, 5000);
    const elapsed = Date.now() - start;

    assert.notEqual(code, 0);
    assert.ok(elapsed < 4000, `cleanup took too long: ${elapsed}ms`);
    assert.equal(await waitStopped(gcPid, 2000), true, 'TERM-resistant descendant must be SIGKILLed');
  } finally {
    if (gcPid > 0) try { process.kill(gcPid, 'SIGKILL'); } catch {}
  }
});

test('forced ps backend: detached spawn and fork stop anchor promptly on clean exit', () => {
  const root = sandbox();
  const preload = writeHideProcPreload(root);
  const env = cleanEnv(root);
  env.NODE_OPTIONS = `--require ${preload}`;
  const forkScript = path.join(root, 'fork-child.js');
  fs.writeFileSync(forkScript, 'process.exit(0);\n');
  const stateFile = path.join(root, 'detached-state.json');

  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '10000',
    '--grace-ms', '300',
    '--label', 'forced-ps-detached-clean',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const path = require('node:path');
      const { spawn, fork } = require('node:child_process');
      const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
      const c1 = spawn(process.execPath, ['-e', 'process.exit(0)'], { detached: true, stdio: 'ignore' });
      const c2 = fork(${JSON.stringify(forkScript)}, [], { detached: true, stdio: 'ignore' });
      Promise.all([
        new Promise(r => c1.once('exit', r)),
        new Promise(r => c2.once('exit', r)),
      ]).then(() => {
        setTimeout(() => {
          const g1 = fs.existsSync(path.join(regDir, 'groups', 'group-' + c1.pid + '.json'));
          const g2 = fs.existsSync(path.join(regDir, 'groups', 'group-' + c2.pid + '.json'));
          fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify({ g1, g2 }));
          process.exit(0);
        }, 50);
      });
    `,
  ], { env, encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(state.g1, false, 'detached spawn group should unregister promptly on clean exit');
  assert.equal(state.g2, false, 'detached fork group should unregister promptly on clean exit');
});

test('reaped detached leader with env-filtered descendant is cleaned up via retained anchor', async () => {
  const root = sandbox();
  const gcPidFile = path.join(root, 'filtered-gc.pid');
  const readyFile = path.join(root, 'ready');

  const sup = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '15000',
    '--grace-ms', '300',
    '--label', 'filtered-detached-anchor',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      // Detached leader spawns an env-filtered descendant then exits immediately
      const leader = spawn(process.execPath, ['-e', \`
        const fs = require('node:fs');
        const { spawn } = require('node:child_process');
        const gc = spawn('/bin/sleep', ['6'], { env: {}, stdio: 'ignore' });
        fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
        fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
        process.exit(0);
      \`], { detached: true, stdio: 'ignore' });
      leader.unref();
      setInterval(() => {}, 1000);
    `,
  ], { env: cleanEnv(root), stdio: ['ignore', 'pipe', 'pipe'] });

  let gcPid = 0;
  try {
    await waitFile(readyFile);
    gcPid = Number(fs.readFileSync(gcPidFile, 'utf8').trim());
    assert.ok(gcPid > 0);
    assert.equal(ownership.isStopped(gcPid), false);

    // Cancel via SIGTERM so watchdog cleans up without parent exit handlers
    sup.kill('SIGTERM');
    const { code } = await waitExited(sup, 5000);
    assert.equal(code, 143);
    assert.equal(await waitStopped(gcPid, 3000), true, 'env-filtered descendant must be stopped via retained anchor');
  } finally {
    if (gcPid > 0) try { process.kill(gcPid, 'SIGKILL'); } catch {}
  }
});

test('SIGTERM during already-started natural-exit cleanup retains 143 exit status', async () => {
  const root = sandbox();
  const finStarted = path.join(root, 'finalize-started');
  const finalizeScript = path.join(root, 'finalize.sh');
  fs.writeFileSync(finalizeScript, `#!/usr/bin/env bash
echo 1 > ${JSON.stringify(finStarted)}
/bin/sleep 0.4
exit 0
`);
  fs.chmodSync(finalizeScript, 0o755);

  const sup = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '15000',
    '--grace-ms', '200',
    '--finalize', finalizeScript,
    '--label', 'term-during-cleanup',
    '--',
    process.execPath, '-e', 'process.exit(0);',
  ], { env: cleanEnv(root), stdio: ['ignore', 'pipe', 'pipe'] });

  await waitFile(finStarted);
  sup.kill('SIGTERM');
  const { code } = await waitExited(sup, 5000);
  assert.equal(code, 143, 'SIGTERM during natural-exit cleanup must return 143');
});

test('preload path with spaces in NODE_OPTIONS loads without MODULE_NOT_FOUND', () => {
  const root = sandbox();
  const spaceDir = path.join(root, 'checkout with space', 'test-support');
  fs.mkdirSync(spaceDir, { recursive: true });
  for (const name of ['supervised-run.js', 'supervised-watchdog.js', 'detached-preload.js', 'process-ownership.js', 'supervised-registry.js']) {
    fs.copyFileSync(path.resolve(__dirname, '..', name), path.join(spaceDir, name));
  }

  const res = spawnSync(process.execPath, [
    path.join(spaceDir, 'supervised-run.js'),
    '--timeout-ms', '10000',
    '--grace-ms', '300',
    '--label', 'space-preload',
    '--',
    process.execPath, '-e', 'console.log("space-ok"); process.exit(0);',
  ], { env: cleanEnv(root), encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  assert.doesNotMatch(res.stderr, /MODULE_NOT_FOUND/);
  assert.match(res.stdout, /^space-ok$/m);
});

for (const mode of [
  { name: 'linux env-filtered late child', hideProc: false, filteredEnv: true },
  { name: 'forced ps inherited-env late child', hideProc: true, filteredEnv: false },
]) {
  test(`TERM handler spawning ordinary late child and exiting is contained (${mode.name})`, async () => {
    const root = sandbox();
    const env = cleanEnv(root);
    if (mode.hideProc) {
      const preload = writeHideProcPreload(root);
      env.NODE_OPTIONS = `--require ${preload}`;
    }
    const readyFile = path.join(root, 'ready');
    const pidFile = path.join(root, 'late-child.pid');
    const spawnOpts = mode.filteredEnv ? '{ env: {}, stdio: "ignore" }' : '{ stdio: "ignore" }';

    const sup = spawn(process.execPath, [
      supervisedRunPath,
      '--timeout-ms', '15000',
      '--grace-ms', '300',
      '--label', mode.name.replace(/\s+/g, '-'),
      '--',
      process.execPath, '-e', `
        const fs = require('node:fs');
        const { spawn } = require('node:child_process');
        process.on('SIGTERM', () => {
          const c = spawn('/bin/sleep', ['6'], ${spawnOpts});
          fs.writeFileSync(${JSON.stringify(pidFile)}, String(c.pid));
          process.exit(0);
        });
        fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
        setTimeout(() => {}, 10000);
      `,
    ], { env, stdio: ['ignore', 'pipe', 'pipe'] });

    let stderr = '';
    sup.stderr.on('data', chunk => { stderr += chunk; });

    let latePid = 0;
    try {
      await waitFile(readyFile);
      sup.kill('SIGTERM');
      const { code } = await waitExited(sup, 5000);
      latePid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8').trim()) : 0;
      assert.equal(code, 143, stderr);
      assert.doesNotMatch(stderr, /cleanup failed to stop all owned processes/);
      assert.ok(latePid > 0, 'late child pid must be recorded');
      assert.equal(await waitStopped(latePid, 3000), true, 'late child spawned in TERM handler must be stopped');
    } finally {
      if (latePid > 0) try { process.kill(latePid, 'SIGKILL'); } catch {}
    }
  });
}

test('gated detached spawn and fork retain TERM-ignoring anchor when TERM handler spawns late child', async () => {
  const root = sandbox();
  const readyFile = path.join(root, 'ready');
  const spawnPidFile = path.join(root, 'spawn-late.pid');
  const forkPidFile = path.join(root, 'fork-late.pid');
  const forkScript = path.join(root, 'fork-late.js');
  const readySpawn = path.join(root, 'ready-spawn');
  const readyFork = path.join(root, 'ready-fork');

  fs.writeFileSync(forkScript, `
    const fs = require('node:fs');
    const { spawn } = require('node:child_process');
    process.on('SIGTERM', () => {
      const c = spawn('/bin/sleep', ['6'], { env: {}, stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(forkPidFile)}, String(c.pid));
      process.exit(0);
    });
    fs.writeFileSync(${JSON.stringify(readyFork)}, '1');
    setTimeout(() => {}, 10000);
  `);

  const sup = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '15000',
    '--grace-ms', '300',
    '--label', 'detached-late-child',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const { spawn, fork } = require('node:child_process');
      const d1 = spawn(process.execPath, ['-e', \`
        const fs = require('node:fs');
        const { spawn } = require('node:child_process');
        process.on('SIGTERM', () => {
          const c = spawn('/bin/sleep', ['6'], { env: {}, stdio: 'ignore' });
          fs.writeFileSync(${JSON.stringify(spawnPidFile)}, String(c.pid));
          process.exit(0);
        });
        fs.writeFileSync(${JSON.stringify(readySpawn)}, '1');
        setTimeout(() => {}, 10000);
      \`], { detached: true, stdio: 'ignore' });
      const d2 = fork(${JSON.stringify(forkScript)}, [], { detached: true, stdio: 'ignore' });
      d1.unref();
      d2.unref();
      const poll = setInterval(() => {
        if (fs.existsSync(${JSON.stringify(readySpawn)}) && fs.existsSync(${JSON.stringify(readyFork)})) {
          clearInterval(poll);
          fs.writeFileSync(${JSON.stringify(readyFile)}, '1');
        }
      }, 20);
      setTimeout(() => {}, 10000);
    `,
  ], { env: cleanEnv(root), stdio: ['ignore', 'pipe', 'pipe'] });

  let stderr = '';
  sup.stderr.on('data', chunk => { stderr += chunk; });

  let spawnLatePid = 0;
  let forkLatePid = 0;
  try {
    await waitFile(readyFile);
    sup.kill('SIGTERM');
    const { code } = await waitExited(sup, 5000);
    spawnLatePid = fs.existsSync(spawnPidFile) ? Number(fs.readFileSync(spawnPidFile, 'utf8').trim()) : 0;
    forkLatePid = fs.existsSync(forkPidFile) ? Number(fs.readFileSync(forkPidFile, 'utf8').trim()) : 0;
    assert.equal(code, 143, stderr);
    assert.doesNotMatch(stderr, /cleanup failed to stop all owned processes/);
    assert.ok(spawnLatePid > 0, 'detached spawn late child pid must be recorded');
    assert.ok(forkLatePid > 0, 'detached fork late child pid must be recorded');
    assert.equal(await waitStopped(spawnLatePid, 3000), true, 'detached spawn late child must be stopped');
    assert.equal(await waitStopped(forkLatePid, 3000), true, 'detached fork late child must be stopped');
  } finally {
    if (spawnLatePid > 0) try { process.kill(spawnLatePid, 'SIGKILL'); } catch {}
    if (forkLatePid > 0) try { process.kill(forkLatePid, 'SIGKILL'); } catch {}
  }
});

test('clean exit and prompt TERM exit do not wait out the grace period', async () => {
  const root = sandbox();
  // A grace far above any real start or cleanup time makes waiting it out unmistakable.
  const graceMs = 60000;
  const limitMs = 30000;

  const t0 = Date.now();
  const cleanRes = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '120000',
    '--grace-ms', String(graceMs),
    '--label', 'fast-clean-exit',
    '--',
    process.execPath, '-e', 'process.exit(0);',
  ], { env: cleanEnv(root), encoding: 'utf8', timeout: limitMs });
  const cleanElapsed = Date.now() - t0;
  assert.equal(cleanRes.status, 0, `clean exit took ${cleanElapsed}ms with a ${graceMs}ms grace: ${cleanRes.stderr}`);

  const readyFile = path.join(root, 'term-ready');
  const sup = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '120000',
    '--grace-ms', String(graceMs),
    '--label', 'fast-term-exit',
    '--',
    process.execPath, '-e', `
      require('node:fs').writeFileSync(${JSON.stringify(readyFile)}, '1');
      // Never exits by itself, so exiting at all means TERM reached it.
      setInterval(() => {}, 1000);
    `,
  ], { env: cleanEnv(root), stdio: ['ignore', 'pipe', 'pipe'] });

  await waitFile(readyFile);
  sup.kill('SIGTERM');
  const { code } = await waitExited(sup, limitMs);
  assert.equal(code, 143);
});

for (const mode of [
  { name: 'linux /proc', hideProc: false },
  { name: 'forced ps', hideProc: true },
]) {
  test(`filtered detached fork gates before payload, preserves caller opts, and cleans descendant on exit 0 (${mode.name})`, async () => {
    const root = sandbox();
    const env = cleanEnv(root);
    if (mode.hideProc) {
      const preload = writeHideProcPreload(root);
      env.NODE_OPTIONS = `--require ${preload}`;
    }
    const observedFile = path.join(root, 'filtered-fork-observed.json');
    const forkScript = path.join(root, 'filtered-fork-child.js');
    fs.writeFileSync(forkScript, `
      const fs = require('node:fs');
      const path = require('node:path');
      const { spawn } = require('node:child_process');
      const ownership = require(${JSON.stringify(require.resolve('../process-ownership.js'))});
      const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
      const registeredBeforePayload = Boolean(
        regDir && fs.existsSync(path.join(regDir, 'groups', 'group-' + process.pid + '.json'))
      );
      const descendant = spawn('/bin/sleep', ['10'], { env: {}, stdio: 'ignore' });
      const descendantIdentity = ownership.captureIdentity(descendant.pid);
      fs.writeFileSync(${JSON.stringify(observedFile)}, JSON.stringify({
        registeredBeforePayload,
        callerMarker: process.env.CALLER_MARKER || null,
        hasExecArg: process.execArgv.includes('--no-warnings'),
        arg1: process.argv[2] || null,
        hasNodeOptionsPreload: typeof process.env.NODE_OPTIONS === 'string' && process.env.NODE_OPTIONS.includes('detached-preload.js'),
        descendantIdentity,
      }));
      process.exit(0);
    `);

    let observed = null;
    try {
      const res = spawnSync(process.execPath, [
        supervisedRunPath,
        '--timeout-ms', '15000',
        '--grace-ms', '300',
        '--label', `filtered-fork-${mode.hideProc ? 'ps' : 'proc'}`,
        '--',
        process.execPath, '-e', `
          const { fork } = require('node:child_process');
          const child = fork(${JSON.stringify(forkScript)}, ['arg1'], {
            detached: true,
            stdio: 'ignore',
            env: { PATH: process.env.PATH, CALLER_MARKER: 'kept' },
            execArgv: ['--no-warnings'],
          });
          child.once('exit', code => process.exit(code ?? 0));
        `,
      ], { env, encoding: 'utf8' });

      assert.equal(res.status, 0, res.stderr);
      observed = JSON.parse(fs.readFileSync(observedFile, 'utf8'));
      assert.equal(observed.registeredBeforePayload, true, 'detached fork group must register before payload');
      assert.equal(observed.callerMarker, 'kept', 'caller explicit env must be preserved');
      assert.equal(observed.hasExecArg, true, 'caller explicit execArgv must be preserved');
      assert.equal(observed.arg1, 'arg1', 'fork args must be preserved');
      assert.equal(observed.hasNodeOptionsPreload, true, 'NODE_OPTIONS must retain detached-preload.js for further child Node launches');
      assert.equal(observed.descendantIdentity && observed.descendantIdentity.pid > 0, true, 'descendant identity must be captured');
      assert.equal(await waitStopped(observed.descendantIdentity.pid, 3000), true, 'descendant of filtered detached fork must be cleaned up on exit 0');
    } finally {
      if (observed && observed.descendantIdentity) {
        try { ownership.signalVerified(observed.descendantIdentity, 'SIGKILL'); } catch {}
      }
    }
  });
}

for (const mode of [
  { name: 'linux /proc', hideProc: false },
  { name: 'forced ps', hideProc: true },
]) {
  test(`detached fork preserves native overloads, node -e parent, explicit execArgv, and gates before caller NODE_OPTIONS preload (${mode.name})`, async () => {
    const root = sandbox();
    const env = cleanEnv(root);
    if (mode.hideProc) {
      const preload = writeHideProcPreload(root);
      env.NODE_OPTIONS = `--require ${preload}`;
    }

    const ownershipPath = require.resolve('../process-ownership.js');
    const childScript = path.join(root, 'fork-overload-child.js');
    const callerPreload = path.join(root, 'caller-preload.js');
    const preloadObservedFile = path.join(root, 'caller-preload-observed.json');
    const trackedIdentities = [];

    fs.writeFileSync(childScript, `
      const fs = require('node:fs');
      const path = require('node:path');
      const { spawn } = require('node:child_process');
      const ownership = require(${JSON.stringify(ownershipPath)});
      const outFile = process.env.FORK_OUT_FILE;
      const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
      const groupFile = regDir ? path.join(regDir, 'groups', 'group-' + process.pid + '.json') : null;
      const groupRecord = groupFile && fs.existsSync(groupFile) ? JSON.parse(fs.readFileSync(groupFile, 'utf8')) : null;
      const descendant = spawn('/bin/sleep', ['10'], { env: {}, stdio: 'ignore' });
      const descendantIdentity = ownership.captureIdentity(descendant.pid);
      fs.writeFileSync(outFile, JSON.stringify({
        pid: process.pid,
        kind: groupRecord ? groupRecord.kind : null,
        args: process.argv.slice(2),
        execArgv: process.execArgv,
        callerMarker: process.env.CALLER_MARKER || null,
        descendantIdentity,
      }));
      Promise.resolve(globalThis.__preloadChildDone).then(() => process.exit(0));
    `);

    fs.writeFileSync(callerPreload, `
      const fs = require('node:fs');
      const path = require('node:path');
      const { spawn } = require('node:child_process');
      const ownership = require(${JSON.stringify(ownershipPath)});
      const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
      const groupFile = regDir ? path.join(regDir, 'groups', 'group-' + process.pid + '.json') : null;
      const registeredBeforeCallerPreload = Boolean(groupFile && fs.existsSync(groupFile));
      const gatePending = Boolean(process.env.WHEELCHAIR_DETACHED_GATE_FILE);
      // In forced-ps mode on Linux, hide-proc-stat.js is loaded after prepended detached-preload.js,
      // so let the preload-launched detached child exit cleanly before the forked child exits.
      const preloadDescendant = ${mode.hideProc}
        ? spawn(process.execPath, ['-e', 'process.exit(0)'], { detached: true, env: {}, stdio: 'ignore' })
        : spawn('/bin/sleep', ['10'], { detached: true, env: {}, stdio: 'ignore' });
      if (${mode.hideProc}) {
        globalThis.__preloadChildDone = new Promise(resolve => {
          preloadDescendant.once('exit', () => setTimeout(resolve, 100));
        });
      }
      const preloadDescendantGroupFile = regDir ? path.join(regDir, 'groups', 'group-' + preloadDescendant.pid + '.json') : null;
      const preloadDescendantRegistered = Boolean(preloadDescendantGroupFile && fs.existsSync(preloadDescendantGroupFile));
      const preloadDescendantIdentity = ownership.captureIdentity(preloadDescendant.pid, { group: true });
      fs.writeFileSync(${JSON.stringify(preloadObservedFile)}, JSON.stringify({
        registeredBeforeCallerPreload,
        gatePending,
        preloadDescendantRegistered,
        preloadDescendantIdentity,
      }));
    `);

    const variants = [
      { name: 'explicit-args', outFile: path.join(root, 'out-explicit-args.json'), invoke: `fork(${JSON.stringify(childScript)}, ['payload-1', 'payload-2'], { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH, CALLER_MARKER: 'explicit', FORK_OUT_FILE: ${JSON.stringify(path.join(root, 'out-explicit-args.json'))} }, execArgv: ['--no-warnings'] })` },
      { name: 'null-args', outFile: path.join(root, 'out-null-args.json'), invoke: `fork(${JSON.stringify(childScript)}, null, { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH, CALLER_MARKER: 'null', FORK_OUT_FILE: ${JSON.stringify(path.join(root, 'out-null-args.json'))} }, execArgv: ['--no-warnings'] })` },
      { name: 'undefined-args', outFile: path.join(root, 'out-undefined-args.json'), invoke: `fork(${JSON.stringify(childScript)}, undefined, { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH, CALLER_MARKER: 'undef', FORK_OUT_FILE: ${JSON.stringify(path.join(root, 'out-undefined-args.json'))} }, execArgv: ['--no-warnings'] })` },
      { name: 'object-options', outFile: path.join(root, 'out-object-options.json'), invoke: `fork(${JSON.stringify(childScript)}, { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH, CALLER_MARKER: 'obj', FORK_OUT_FILE: ${JSON.stringify(path.join(root, 'out-object-options.json'))} }, execArgv: ['--no-warnings'] })` },
      { name: 'eval-parent-omitted-execargv', outFile: path.join(root, 'out-eval-parent.json'), invoke: `fork(${JSON.stringify(childScript)}, ['eval-arg'], { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH, CALLER_MARKER: 'eval', FORK_OUT_FILE: ${JSON.stringify(path.join(root, 'out-eval-parent.json'))} } })` },
      { name: 'caller-preload', outFile: path.join(root, 'out-caller-preload.json'), invoke: `fork(${JSON.stringify(childScript)}, null, { detached: true, stdio: 'ignore', env: { ...process.env, CALLER_MARKER: 'preload', FORK_OUT_FILE: ${JSON.stringify(path.join(root, 'out-caller-preload.json'))}, NODE_OPTIONS: '--require ' + ${JSON.stringify(callerPreload)} + (process.env.NODE_OPTIONS ? ' ' + process.env.NODE_OPTIONS : '') } })` },
    ];

    try {
      const res = spawnSync(process.execPath, [
        supervisedRunPath,
        '--timeout-ms', '60000',
        '--grace-ms', '300',
        '--label', `fork-overloads-${mode.hideProc ? 'ps' : 'proc'}`,
        '--',
        process.execPath, '--no-warnings', '-e', `
          const assert = require('node:assert/strict');
          const { fork } = require('node:child_process');
          assert.throws(() => fork(${JSON.stringify(childScript)}, 123, { detached: true }), { code: 'ERR_INVALID_ARG_TYPE' });
          assert.throws(() => fork(${JSON.stringify(childScript)}, [], 'bad-options'), { code: 'ERR_INVALID_ARG_TYPE' });
          assert.throws(() => fork(${JSON.stringify(childScript)}, null, ['bad-options']), { code: 'ERR_INVALID_ARG_TYPE' });
          const children = [
            ${variants.map(v => v.invoke).join(',\n            ')}
          ];
          Promise.all(children.map(c => new Promise(resolve => c.once('exit', code => resolve(code ?? 0)))))
            .then(codes => {
              assert.deepEqual(codes, children.map(() => 0));
              process.exit(0);
            });
        `,
      ], { env, encoding: 'utf8' });

      assert.equal(res.status, 0, res.stderr);

      for (const v of variants) {
        const obs = JSON.parse(fs.readFileSync(v.outFile, 'utf8'));
        assert.equal(obs.kind, 'detached-fork', `${v.name}: must register as detached-fork`);
        assert.ok(obs.descendantIdentity && obs.descendantIdentity.pid > 0, `${v.name}: must capture descendant`);
        trackedIdentities.push(obs.descendantIdentity);
        assert.equal(await waitStopped(obs.descendantIdentity.pid, 3000), true, `${v.name}: descendant must be stopped on exit 0`);

        if (v.name === 'explicit-args') {
          assert.deepEqual(obs.args, ['payload-1', 'payload-2']);
          assert.deepEqual(obs.execArgv, ['--no-warnings']);
        } else if (v.name === 'null-args' || v.name === 'undefined-args' || v.name === 'object-options') {
          assert.deepEqual(obs.args, []);
          assert.deepEqual(obs.execArgv, ['--no-warnings']);
        } else if (v.name === 'eval-parent-omitted-execargv') {
          assert.deepEqual(obs.args, ['eval-arg']);
          assert.deepEqual(obs.execArgv, ['--no-warnings']);
        }
      }

      const preloadObs = JSON.parse(fs.readFileSync(preloadObservedFile, 'utf8'));
      assert.equal(preloadObs.registeredBeforeCallerPreload, true, 'detached-preload must gate and register before caller NODE_OPTIONS preload runs');
      assert.equal(preloadObs.gatePending, false, 'gate env must be cleared before caller NODE_OPTIONS preload runs');
      assert.equal(preloadObs.preloadDescendantRegistered, true, 'detached descendant launched by caller preload must be registered');
      assert.ok(preloadObs.preloadDescendantIdentity && preloadObs.preloadDescendantIdentity.pid > 0);
      trackedIdentities.push(preloadObs.preloadDescendantIdentity);
      assert.equal(await waitStopped(preloadObs.preloadDescendantIdentity.pid, 3000), true, 'detached descendant launched by caller preload must be stopped');
    } finally {
      for (const id of trackedIdentities) {
        try { ownership.signalVerified(id, 'SIGKILL'); } catch {}
      }
    }
  });
}

test('detached spawn preserves null, undefined, and object options overloads and native errors', async () => {
  const root = sandbox();
  const hangScript = path.join(root, 'hang.sh');
  fs.writeFileSync(hangScript, '#!/bin/sh\n/bin/sleep 10\n');
  fs.chmodSync(hangScript, 0o755);
  const observedFile = path.join(root, 'spawn-overloads.json');
  const sleepIds = [];

  try {
    const res = spawnSync(process.execPath, [
      supervisedRunPath,
      '--timeout-ms', '60000',
      '--grace-ms', '300',
      '--label', 'spawn-overloads',
      '--',
      process.execPath, '-e', `
        const assert = require('node:assert/strict');
        const fs = require('node:fs');
        const path = require('node:path');
        const { spawn } = require('node:child_process');
        const ownership = require(${JSON.stringify(require.resolve('../process-ownership.js'))});
        const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
        assert.throws(() => spawn(${JSON.stringify(hangScript)}, 123, { detached: true }), { code: 'ERR_INVALID_ARG_TYPE' });
        assert.throws(() => spawn(${JSON.stringify(hangScript)}, [], ['bad-options']), { code: 'ERR_INVALID_ARG_TYPE' });

        const sNull = spawn(${JSON.stringify(hangScript)}, null, { detached: true, stdio: 'ignore' });
        const sUndef = spawn(${JSON.stringify(hangScript)}, undefined, { detached: true, stdio: 'ignore' });
        const sObj = spawn(${JSON.stringify(hangScript)}, { detached: true, stdio: 'ignore' });
        const records = [
          { name: 'null', pid: sNull.pid, group: JSON.parse(fs.readFileSync(path.join(regDir, 'groups', 'group-' + sNull.pid + '.json'), 'utf8')), id: ownership.captureIdentity(sNull.pid, { group: true }) },
          { name: 'undefined', pid: sUndef.pid, group: JSON.parse(fs.readFileSync(path.join(regDir, 'groups', 'group-' + sUndef.pid + '.json'), 'utf8')), id: ownership.captureIdentity(sUndef.pid, { group: true }) },
          { name: 'object', pid: sObj.pid, group: JSON.parse(fs.readFileSync(path.join(regDir, 'groups', 'group-' + sObj.pid + '.json'), 'utf8')), id: ownership.captureIdentity(sObj.pid, { group: true }) },
        ];
        fs.writeFileSync(${JSON.stringify(observedFile)}, JSON.stringify(records));
        process.exit(0);
      `,
    ], { env: cleanEnv(root), encoding: 'utf8' });

    assert.equal(res.status, 0, res.stderr);
    const records = JSON.parse(fs.readFileSync(observedFile, 'utf8'));
    for (const r of records) {
      assert.equal(r.group.kind, 'detached-spawn', `${r.name}: must register as detached-spawn`);
      assert.ok(r.id && r.id.pid > 0);
      sleepIds.push(r.id);
      assert.equal(await waitStopped(r.id.pid, 3000), true, `${r.name}: detached spawn must be cleaned up on exit 0`);
    }
  } finally {
    for (const id of sleepIds) {
      try { ownership.signalVerified(id, 'SIGKILL'); } catch {}
    }
  }
});

test('detached spawn preserves native ENOENT/EACCES, invalid input, missing custom shell, and gates empty/relative PATH, uncertain env, uid/gid, and inconclusive stat', async () => {
  const root = sandbox();
  const callerCwd = path.join(root, 'caller-cwd');
  const targetCwd = path.join(root, 'target-cwd');
  const relBin = path.join(targetCwd, 'rel-bin');
  fs.mkdirSync(callerCwd, { recursive: true });
  fs.mkdirSync(relBin, { recursive: true });

  const nonExec = path.join(relBin, 'non-exec');
  fs.writeFileSync(nonExec, '#!/bin/sh\nexit 0\n', { mode: 0o644 });

  // Payload script that checks its own group-$$.json is already registered before it executes
  const checkRegPayload = `#!/bin/sh
group_file="$WHEELCHAIR_SUPERVISED_REGISTRY/groups/group-$$.json"
if [ -f "$group_file" ]; then
  printf "reg=%s\\n" "$$"
else
  printf "missing=%s\\n" "$group_file"
fi
`;
  const cwdTool = path.join(targetCwd, 'cwd-tool');
  fs.writeFileSync(cwdTool, checkRegPayload, { mode: 0o755 });
  const callerTool = path.join(callerCwd, 'caller-tool');
  fs.writeFileSync(callerTool, checkRegPayload, { mode: 0o755 });
  const symParent = path.join(root, 'sym-parent');
  const symTarget = path.join(symParent, 'sub');
  fs.mkdirSync(symTarget, { recursive: true });
  const symTool = path.join(symParent, 'sym-tool');
  fs.writeFileSync(symTool, checkRegPayload, { mode: 0o755 });
  fs.symlinkSync(symTarget, path.join(targetCwd, 'sym'));
  const relTool = path.join(relBin, 'rel-tool');
  fs.writeFileSync(relTool, checkRegPayload, { mode: 0o755 });
  const relShell = path.join(targetCwd, 'rel-sh');
  fs.writeFileSync(relShell, `#!/bin/sh\n${checkRegPayload}`, { mode: 0o755 });
  const relPathShell = path.join(relBin, 'path-sh');
  fs.writeFileSync(relPathShell, `#!/bin/sh\n${checkRegPayload}`, { mode: 0o755 });

  const outFile = path.join(root, 'spawn-classification.json');
  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '60000',
    '--grace-ms', '300',
    '--label', 'spawn-classification',
    '--',
    process.execPath, '-e', `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const path = require('node:path');
      const { spawn } = require('node:child_process');
      process.chdir(${JSON.stringify(callerCwd)});
      const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
      const groupsDir = path.join(regDir, 'groups');

      function runSpawn(cmd, args, opts) {
        return new Promise(resolve => {
          let err = null;
          let stdout = '';
          let stderr = '';
          const child = spawn(cmd, args, opts);
          const pidAtReturn = child.pid;
          if (child.stdout) child.stdout.on('data', d => { stdout += d; });
          if (child.stderr) child.stderr.on('data', d => { stderr += d; });
          child.on('error', e => { err = e; });
          child.on('close', (code, signal) => resolve({ pidAtReturn, errCode: err && err.code, code, signal, stdout, stderr }));
        });
      }

      (async () => {
        assert.throws(() => spawn('', [], { detached: true }), { code: 'ERR_INVALID_ARG_VALUE' });
        assert.throws(() => spawn(123, [], { detached: true }), { code: 'ERR_INVALID_ARG_TYPE' });
        assert.throws(() => spawn(${JSON.stringify(cwdTool)}, [], { detached: true, shell: 123 }), { code: 'ERR_INVALID_ARG_TYPE' });

        const absMissing = await runSpawn('/nonexistent/wc-missing-bin', [], { detached: true, stdio: 'pipe' });
        const pathMissing = await runSpawn('wc-missing-by-path-xyz', [], { detached: true, stdio: 'pipe' });
        const nonExecRes = await runSpawn(${JSON.stringify(nonExec)}, [], { detached: true, stdio: 'pipe' });
        const customEnvMissing = await runSpawn('ls', [], { detached: true, env: { PATH: ${JSON.stringify(relBin)} }, stdio: 'pipe' });
        const missingShell = await runSpawn('echo', ['hi'], { detached: true, shell: 'wc-missing-shell-xyz', stdio: 'pipe' });
        const missingRelShell = await runSpawn('echo', ['hi'], { detached: true, cwd: ${JSON.stringify(targetCwd)}, shell: './missing-sh', stdio: 'pipe' });
        const nonExecShell = await runSpawn('echo', ['hi'], { detached: true, shell: ${JSON.stringify(nonExec)}, stdio: 'pipe' });
        const missingCwdCmd = await runSpawn('./caller-tool', [], { detached: true, cwd: '/nonexistent/wc-cwd-xyz', stdio: 'pipe' });

        const groupsBeforePresent = fs.existsSync(groupsDir) ? fs.readdirSync(groupsDir) : [];

        // Normal cwd-relative command against opts.cwd
        const relCmdInCwd = await runSpawn('./cwd-tool', [], {
          detached: true,
          cwd: ${JSON.stringify(targetCwd)},
          env: { PATH: '/bin:/usr/bin', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        // Empty cwd in cp.spawn (unlike spawnSync) inherits process.cwd() and stays gated
        const emptyCwdCmd = await runSpawn('./caller-tool', [], {
          detached: true,
          cwd: '',
          env: { PATH: '/bin:/usr/bin', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        const emptyBufCwdCmd = await runSpawn('./caller-tool', [], {
          detached: true,
          cwd: Buffer.from(''),
          env: { PATH: '/bin:/usr/bin', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        // Symlink + .. resolves in the kernel, not lexically
        const symlinkDotDotCmd = await runSpawn('sym/../sym-tool', [], {
          detached: true,
          cwd: ${JSON.stringify(targetCwd)},
          env: { PATH: '/bin:/usr/bin', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        // Inherited, non-enumerable, and accessor PATH stay gated
        const inheritedPathEnv = Object.create({ PATH: ${JSON.stringify(relBin)} });
        inheritedPathEnv.WHEELCHAIR_SUPERVISED_REGISTRY = regDir;
        const inheritedPathOk = await runSpawn('rel-tool', [], {
          detached: true,
          env: inheritedPathEnv,
          stdio: 'pipe',
        });
        const nonEnumPathEnv = { WHEELCHAIR_SUPERVISED_REGISTRY: regDir };
        Object.defineProperty(nonEnumPathEnv, 'PATH', { value: ${JSON.stringify(relBin)}, enumerable: false });
        const nonEnumPathOk = await runSpawn('true', [], {
          detached: true,
          env: nonEnumPathEnv,
          stdio: 'pipe',
        });
        const accessorPathEnv = { WHEELCHAIR_SUPERVISED_REGISTRY: regDir };
        Object.defineProperty(accessorPathEnv, 'PATH', { get: () => ${JSON.stringify(relBin)}, enumerable: true });
        const accessorPathOk = await runSpawn('rel-tool', [], {
          detached: true,
          env: accessorPathEnv,
          stdio: 'pipe',
        });

        // Empty PATH includes cwd and registers before payload executes
        const emptyPathInCwd = await runSpawn('cwd-tool', [], {
          detached: true,
          cwd: ${JSON.stringify(targetCwd)},
          env: { PATH: '', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        // Empty segment in PATH includes cwd
        const emptySegInCwd = await runSpawn('cwd-tool', [], {
          detached: true,
          cwd: ${JSON.stringify(targetCwd)},
          env: { PATH: '/nonexistent:', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        // Relative PATH segment resolves against opts.cwd, not caller process.cwd()
        const relPathInCwd = await runSpawn('rel-tool', [], {
          detached: true,
          cwd: ${JSON.stringify(targetCwd)},
          env: { PATH: 'rel-bin', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        // Relative configured shell path against opts.cwd
        const relShellOk = await runSpawn('ignored', [], {
          detached: true,
          cwd: ${JSON.stringify(targetCwd)},
          shell: './rel-sh',
          env: { PATH: '/bin:/usr/bin', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        // Relative configured shell resolved via relative PATH against opts.cwd
        const relPathShellOk = await runSpawn('ignored', [], {
          detached: true,
          cwd: ${JSON.stringify(targetCwd)},
          shell: 'path-sh',
          env: { PATH: 'rel-bin', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        // Omitted PATH falls back to /bin:/usr/bin
        const omittedPathOk = await runSpawn('true', [], { detached: true, env: {}, stdio: 'pipe' });
        // Uncertain raw-env cases stay gated and work normally
        const nonObjEnvOk = await runSpawn('true', [], { detached: true, env: 123, stdio: 'pipe' });
        const arrayEnvOk = await runSpawn('true', [], { detached: true, env: [], stdio: 'pipe' });
        // Explicit uid/gid stays gated
        const uidGidOk = await runSpawn('cwd-tool', [], {
          detached: true,
          cwd: ${JSON.stringify(targetCwd)},
          env: { PATH: '', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          uid: process.getuid(),
          gid: process.getgid(),
          stdio: 'pipe',
        });
        // Inconclusive statSync stays gated
        const origStatSync = fs.statSync;
        fs.statSync = function patchedStat(p) {
          if (String(p) === ${JSON.stringify(cwdTool)}) {
            const err = new Error('EIO');
            err.code = 'EIO';
            throw err;
          }
          return origStatSync.apply(this, arguments);
        };
        const inconclusiveStatOk = await runSpawn(${JSON.stringify(cwdTool)}, [], {
          detached: true,
          env: { WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        });
        fs.statSync = origStatSync;

        fs.writeFileSync(${JSON.stringify(outFile)}, JSON.stringify({
          absMissing, pathMissing, nonExecRes, customEnvMissing, missingShell, missingRelShell, nonExecShell, missingCwdCmd,
          groupsBeforePresentCount: groupsBeforePresent.length,
          relCmdInCwd, emptyCwdCmd, emptyBufCwdCmd, symlinkDotDotCmd, inheritedPathOk, nonEnumPathOk, accessorPathOk,
          emptyPathInCwd, emptySegInCwd, relPathInCwd, relShellOk, relPathShellOk,
          omittedPathOk, nonObjEnvOk, arrayEnvOk, uidGidOk, inconclusiveStatOk,
        }));
      })();
    `,
  ], { env: cleanEnv(root), encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  const obs = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  for (const [name, r, expectedErr] of [
    ['absMissing', obs.absMissing, 'ENOENT'],
    ['pathMissing', obs.pathMissing, 'ENOENT'],
    ['nonExecRes', obs.nonExecRes, 'EACCES'],
    ['customEnvMissing', obs.customEnvMissing, 'ENOENT'],
    ['missingShell', obs.missingShell, 'ENOENT'],
    ['missingRelShell', obs.missingRelShell, 'ENOENT'],
    ['nonExecShell', obs.nonExecShell, 'EACCES'],
    ['missingCwdCmd', obs.missingCwdCmd, 'ENOENT'],
  ]) {
    assert.equal(r.pidAtReturn ?? null, null, `${name}: pid must be null/undefined`);
    assert.equal(r.errCode, expectedErr, `${name}: expected ${expectedErr}`);
    assert.equal(r.stderr, '', `${name}: must not emit shell stderr`);
  }
  assert.equal(obs.groupsBeforePresentCount, 0, 'native error cases must not register groups');

  for (const [name, r] of [
    ['relCmdInCwd', obs.relCmdInCwd],
    ['emptyCwdCmd', obs.emptyCwdCmd],
    ['emptyBufCwdCmd', obs.emptyBufCwdCmd],
    ['symlinkDotDotCmd', obs.symlinkDotDotCmd],
    ['inheritedPathOk', obs.inheritedPathOk],
    ['accessorPathOk', obs.accessorPathOk],
    ['emptyPathInCwd', obs.emptyPathInCwd],
    ['emptySegInCwd', obs.emptySegInCwd],
    ['relPathInCwd', obs.relPathInCwd],
    ['relShellOk', obs.relShellOk],
    ['relPathShellOk', obs.relPathShellOk],
    ['uidGidOk', obs.uidGidOk],
    ['inconclusiveStatOk', obs.inconclusiveStatOk],
  ]) {
    assert.ok(r.pidAtReturn > 0, `${name}: expected pid > 0`);
    assert.equal(r.code, 0, `${name}: expected exit 0, got stderr=${r.stderr}`);
    assert.equal(r.stdout.trim(), `reg=${r.pidAtReturn}`, `${name}: group-${r.pidAtReturn}.json must be registered before payload executes (stdout=${JSON.stringify(r.stdout)})`);
  }
  for (const [name, r] of [
    ['omittedPathOk', obs.omittedPathOk],
    ['nonEnumPathOk', obs.nonEnumPathOk],
    ['nonObjEnvOk', obs.nonObjEnvOk],
    ['arrayEnvOk', obs.arrayEnvOk],
  ]) {
    assert.ok(r.pidAtReturn > 0, `${name}: expected pid > 0`);
    assert.equal(r.code, 0, `${name}: expected exit 0`);
  }
});

test('detached spawn native fallback that unexpectedly starts registers group immediately and is reaped on shutdown', async () => {
  const root = sandbox();
  const sleepScript = path.join(root, 'unexpected-start.sh');
  fs.writeFileSync(sleepScript, '#!/bin/sh\nexec /bin/sleep 30\n', { mode: 0o755 });
  const outFile = path.join(root, 'unexpected-start.json');
  let spawnedId = null;

  try {
    const res = spawnSync(process.execPath, [
      supervisedRunPath,
      '--timeout-ms', '15000',
      '--grace-ms', '300',
      '--label', 'unexpected-native-start',
      '--',
      process.execPath, '-e', `
        const assert = require('node:assert/strict');
        const fs = require('node:fs');
        const path = require('node:path');
        const { spawn } = require('node:child_process');
        const ownership = require(${JSON.stringify(require.resolve('../process-ownership.js'))});
        const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;

        // Force probeExecutable to see ENOENT so wrappedSpawn takes the native fallback,
        // while the real executable on disk unexpectedly starts.
        const origStatSync = fs.statSync;
        fs.statSync = function patchedStat(p) {
          if (String(p) === ${JSON.stringify(sleepScript)}) {
            const err = new Error('ENOENT');
            err.code = 'ENOENT';
            throw err;
          }
          return origStatSync.apply(this, arguments);
        };
        const child = spawn(${JSON.stringify(sleepScript)}, [], { detached: true, stdio: 'ignore' });
        fs.statSync = origStatSync;

        assert.ok(child.pid > 0, 'native fallback unexpectedly started');
        const groupPath = path.join(regDir, 'groups', 'group-' + child.pid + '.json');
        assert.equal(fs.existsSync(groupPath), true, 'unexpectedly started group must be registered immediately');
        const groupRecord = JSON.parse(fs.readFileSync(groupPath, 'utf8'));
        const id = ownership.captureIdentity(child.pid, { group: true });
        fs.writeFileSync(${JSON.stringify(outFile)}, JSON.stringify({ pid: child.pid, groupRecord, id }));
        process.exit(0);
      `,
    ], { env: cleanEnv(root), encoding: 'utf8' });

    assert.equal(res.status, 0, res.stderr);
    const obs = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    spawnedId = obs.id;
    assert.equal(obs.groupRecord.pid, obs.pid);
    assert.equal(obs.groupRecord.pgid, obs.pid);
    assert.equal(obs.groupRecord.kind, 'detached-spawn');
    assert.equal(obs.groupRecord.group, true);
    assert.ok(obs.groupRecord.start, 'registered group must carry verified start identity');
    assert.equal(await waitStopped(obs.pid, 3000), true, 'unexpectedly started fallback group must be reaped on shutdown');
  } finally {
    if (spawnedId) {
      try { ownership.signalVerified(spawnedId, 'SIGKILL'); } catch {}
    }
  }
});

test('detached spawn matches native control for missing shebang, absent cwd, and undefined own PATH', async () => {
  const root = sandbox();
  const binDir = path.join(root, 'bin');
  const workDir = path.join(root, 'work');
  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(workDir, { recursive: true });

  const missingInterpAbs = path.join(binDir, 'missing-interp-abs');
  fs.writeFileSync(missingInterpAbs, '#!/nonexistent/wc-interp-xyz\necho should-not-run\n', { mode: 0o755 });

  const missingInterpPath = path.join(binDir, 'missing-interp-path');
  fs.writeFileSync(missingInterpPath, '#!/nonexistent/wc-interp-xyz\necho should-not-run\n', { mode: 0o755 });

  const validShebang = path.join(binDir, 'valid-shebang');
  fs.writeFileSync(
    validShebang,
    '#!/bin/sh\necho "reg=$( [ -f "$WHEELCHAIR_SUPERVISED_REGISTRY/groups/group-$$.json" ] && echo yes || echo no ) arg=$1"\n',
    { mode: 0o755 }
  );

  const fileAsCwd = path.join(root, 'not-a-dir');
  fs.writeFileSync(fileAsCwd, 'x\n', { mode: 0o644 });

  const longShebang = path.join(binDir, 'long-shebang');
  fs.writeFileSync(longShebang, `#!/${'a'.repeat(300)}/bin/sh\necho ok\n`, { mode: 0o755 });

  const nonUtf8Shebang = path.join(binDir, 'non-utf8-shebang');
  fs.writeFileSync(nonUtf8Shebang, Buffer.concat([Buffer.from('#!/nonexistent/'), Buffer.from([0xff, 0x0a]), Buffer.from('echo ok\n')]), { mode: 0o755 });

  const probeScript = `
    const cp = require('node:child_process');
    const fs = require('node:fs');
    const path = require('node:path');

    function runProbe(cmd, args, opts) {
      return new Promise(resolve => {
        let syncErr = null;
        let child;
        try {
          child = cp.spawn(cmd, args, opts);
        } catch (err) {
          syncErr = { code: err.code };
          resolve({ syncErr });
          return;
        }
        const pidAssigned = Number.isInteger(child.pid) && child.pid > 0;
        const spawnfile = child.spawnfile;
        const spawnargs = child.spawnargs;
        let stdout = '';
        let stderr = '';
        let err = null;
        if (child.stdout) child.stdout.on('data', d => { stdout += d; });
        if (child.stderr) child.stderr.on('data', d => { stderr += d; });
        child.on('error', e => {
          err = {
            code: e.code,
            syscall: e.syscall,
            path: e.path,
            spawnargs: e.spawnargs,
          };
        });
        child.on('close', (code, signal) => {
          resolve({ pidAssigned, spawnfile, spawnargs, err, code, signal, stdout: stdout.trim(), stderr: stderr.trim() });
        });
      });
    }

    (async () => {
      const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY || '';
      const groupsDir = regDir ? path.join(regDir, 'groups') : '';
      const nonEnumUndef = { WHEELCHAIR_SUPERVISED_REGISTRY: regDir };
      Object.defineProperty(nonEnumUndef, 'PATH', { value: undefined, enumerable: false });
      const inheritedUndef = Object.create({ PATH: undefined });
      inheritedUndef.WHEELCHAIR_SUPERVISED_REGISTRY = regDir;
      const getterUndef = { WHEELCHAIR_SUPERVISED_REGISTRY: regDir };
      Object.defineProperty(getterUndef, 'PATH', { get: () => undefined, enumerable: true });

      const results = {
        missingInterpAbs: await runProbe(${JSON.stringify(missingInterpAbs)}, ['one value'], { detached: true, stdio: 'pipe' }),
        missingInterpPath: await runProbe('missing-interp-path', ['one value'], {
          detached: true,
          cwd: ${JSON.stringify(workDir)},
          env: { PATH: ${JSON.stringify(binDir)} },
          stdio: 'pipe',
        }),
        absentCwd: await runProbe('/bin/true', ['one value'], {
          detached: true,
          cwd: '/nonexistent/wc-cwd-xyz',
          stdio: 'pipe',
        }),
        fileAsCwd: await runProbe('/bin/true', ['one value'], {
          detached: true,
          cwd: ${JSON.stringify(fileAsCwd)},
          stdio: 'pipe',
        }),
        undefOwnPathMissing: await runProbe('wc-missing-cmd-xyz', ['one value'], {
          detached: true,
          env: { PATH: undefined },
          stdio: 'pipe',
        }),
        undefOwnPathTrue: await runProbe('true', [], {
          detached: true,
          env: { PATH: undefined },
          stdio: 'pipe',
        }),
        longShebang: await runProbe(${JSON.stringify(longShebang)}, [], { detached: true, stdio: 'pipe' }),
        nonUtf8Shebang: await runProbe(${JSON.stringify(nonUtf8Shebang)}, [], { detached: true, stdio: 'pipe' }),
        nonUtf8CwdBuf: await runProbe(process.execPath, ['-e', ''], { detached: true, cwd: Buffer.from([0x2f, 0xff]), stdio: 'pipe' }),
        groupsAfterErrors: groupsDir && fs.existsSync(groupsDir) ? fs.readdirSync(groupsDir).length : 0,
        validShebang: await runProbe(${JSON.stringify(validShebang)}, ['ok'], {
          detached: true,
          env: { PATH: '/bin:/usr/bin', WHEELCHAIR_SUPERVISED_REGISTRY: regDir },
          stdio: 'pipe',
        }),
        nonEnumUndef: await runProbe('true', [], { detached: true, env: nonEnumUndef, stdio: 'pipe' }),
        inheritedUndef: await runProbe('true', [], { detached: true, env: inheritedUndef, stdio: 'pipe' }),
        getterUndef: await runProbe('true', [], { detached: true, env: getterUndef, stdio: 'pipe' }),
      };
      fs.writeFileSync(process.argv[1], JSON.stringify(results));
    })();
  `;

  const nativeOut = path.join(root, 'native.json');
  const nativeRes = spawnSync(process.execPath, ['-e', probeScript, nativeOut], {
    env: cleanEnv(root),
    encoding: 'utf8',
  });
  assert.equal(nativeRes.status, 0, nativeRes.stderr);

  const supOut = path.join(root, 'supervised.json');
  const supRes = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '60000',
    '--grace-ms', '300',
    '--label', 'shebang-cwd-undef-path',
    '--',
    process.execPath, '-e', probeScript, supOut,
  ], { env: cleanEnv(root), encoding: 'utf8' });
  assert.equal(supRes.status, 0, supRes.stderr);

  const nat = JSON.parse(fs.readFileSync(nativeOut, 'utf8'));
  const sup = JSON.parse(fs.readFileSync(supOut, 'utf8'));

  for (const key of ['missingInterpAbs', 'missingInterpPath', 'absentCwd', 'undefOwnPathMissing']) {
    assert.deepEqual(sup[key], nat[key], `${key}: supervised result must match native control`);
    assert.equal(sup[key].pidAssigned, false, `${key}: pid must not be assigned`);
    assert.equal(sup[key].err.code, 'ENOENT', `${key}: expected ENOENT`);
  }
  assert.deepEqual(sup.fileAsCwd, nat.fileAsCwd, 'fileAsCwd must match native synchronous ENOTDIR');
  assert.equal(sup.groupsAfterErrors, 0, 'native error cases must not register groups');

  assert.equal(sup.undefOwnPathTrue.pidAssigned, true);
  assert.equal(sup.undefOwnPathTrue.code, 0);
  assert.equal(sup.validShebang.pidAssigned, true);
  assert.equal(sup.validShebang.code, 0);
  assert.equal(sup.validShebang.stdout, 'reg=yes arg=ok');
  assert.equal(sup.longShebang.pidAssigned, true, 'overlong shebang exceeds bounded header and stays gated');
  assert.equal(sup.longShebang.err, null);
  assert.equal(sup.nonUtf8Shebang.pidAssigned, true, 'non-UTF8 shebang stays gated');
  assert.equal(sup.nonUtf8Shebang.err, null);
  assert.equal(sup.nonUtf8CwdBuf.pidAssigned, true, 'non-UTF8 cwd Buffer stays gated');
  assert.equal(sup.nonUtf8CwdBuf.err, null);
  assert.equal(sup.nonUtf8CwdBuf.code, nat.nonUtf8CwdBuf.code, sup.nonUtf8CwdBuf.stderr);
  for (const key of ['nonEnumUndef', 'inheritedUndef', 'getterUndef']) {
    assert.equal(sup[key].pidAssigned, true, `${key}: expected pid > 0`);
    assert.equal(sup[key].code, 0, `${key}: expected exit 0`);
  }
});

test('detached spawn preserves valid argv0, skips Bash startup hooks, registers before start, and cleans up', async () => {
  const root = sandbox();
  const binDir = path.join(root, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  const dashCmd = path.join(binDir, '-dash-cmd');
  fs.writeFileSync(dashCmd, `#!/bin/sh\necho "ok:$1"\n`, { mode: 0o755 });
  const bashEnvTrap = path.join(root, 'bash-env-trap.sh');
  const trapMarker = path.join(root, 'trap-ran');
  fs.writeFileSync(bashEnvTrap, `echo trapped > ${JSON.stringify(trapMarker)}\n`, { mode: 0o644 });

  const outFile = path.join(root, 'argv0-out.json');
  const res = spawnSync(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '60000',
    '--grace-ms', '300',
    '--label', 'detached-argv0',
    '--',
    process.execPath, '-e', `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const path = require('node:path');
      const { spawn } = require('node:child_process');
      const regDir = process.env.WHEELCHAIR_SUPERVISED_REGISTRY;
      const groupsDir = path.join(regDir, 'groups');

      function runSpawn(cmd, args, opts) {
        return new Promise(resolve => {
          const child = spawn(cmd, args, opts);
          const pid = child.pid;
          let stdout = '';
          let stderr = '';
          if (child.stdout) child.stdout.on('data', d => { stdout += d; });
          if (child.stderr) child.stderr.on('data', d => { stderr += d; });
          child.on('close', (code, signal) => resolve({ pid, code, signal, stdout: stdout.trim(), stderr: stderr.trim() }));
        });
      }

      (async () => {
        assert.throws(() => spawn(process.execPath, ['-e', ''], { detached: true, argv0: 123 }), { code: 'ERR_INVALID_ARG_TYPE' });
        assert.throws(() => spawn(process.execPath, ['-e', ''], { detached: true, argv0: 'bad\\0val' }), { code: 'ERR_INVALID_ARG_VALUE' });

        const nodePayload = "const fs=require('fs'),p=require('path');const g=path.join(process.env.WHEELCHAIR_SUPERVISED_REGISTRY,'groups','group-'+process.pid+'.json');console.log(JSON.stringify({argv0:process.argv0,args:process.argv.slice(1),reg:fs.existsSync(g)}));";
        const customNode = await runSpawn(process.execPath, ['-e', nodePayload, 'arg one', 'arg$two'], {
          detached: true,
          argv0: 'wc-fixture-argv0',
          env: { ...process.env, BASH_ENV: ${JSON.stringify(bashEnvTrap)} },
          stdio: 'pipe',
        });
        const emptyArgv0 = await runSpawn(process.execPath, ['-e', nodePayload, 'x'], {
          detached: true,
          argv0: '',
          stdio: 'pipe',
        });
        const nullArgv0 = await runSpawn(process.execPath, ['-e', nodePayload], {
          detached: true,
          argv0: null,
          env: { ...process.env, BASH_ENV: ${JSON.stringify(bashEnvTrap)} },
          stdio: 'pipe',
        });
        const shellArgv0 = await runSpawn('echo "$0"', [], {
          detached: true,
          shell: true,
          argv0: 'wc-shell-argv0',
          stdio: 'pipe',
        });
        const dashArgv0 = await runSpawn('-dash-cmd', ['val'], {
          detached: true,
          argv0: 'wc-dash-argv0',
          env: { ...process.env, PATH: ${JSON.stringify(`${binDir}:/bin:/usr/bin`)} },
          stdio: 'pipe',
        });

        // Wait briefly for exit cleanup to unregister finished groups
        const deadline = Date.now() + 2000;
        while (fs.existsSync(groupsDir) && fs.readdirSync(groupsDir).length > 0 && Date.now() < deadline) {
          await new Promise(r => setTimeout(r, 20));
        }
        const remainingGroups = fs.existsSync(groupsDir) ? fs.readdirSync(groupsDir) : [];

        fs.writeFileSync(${JSON.stringify(outFile)}, JSON.stringify({
          customNode,
          emptyArgv0,
          nullArgv0,
          shellArgv0,
          dashArgv0,
          remainingGroups,
        }));
      })();
    `,
  ], { env: cleanEnv(root), encoding: 'utf8' });

  assert.equal(res.status, 0, res.stderr);
  const obs = JSON.parse(fs.readFileSync(outFile, 'utf8'));

  assert.equal(obs.customNode.code, 0, obs.customNode.stderr);
  assert.deepEqual(JSON.parse(obs.customNode.stdout), {
    argv0: 'wc-fixture-argv0',
    args: ['arg one', 'arg$two'],
    reg: true,
  });

  assert.equal(obs.emptyArgv0.code, 0, obs.emptyArgv0.stderr);
  assert.deepEqual(JSON.parse(obs.emptyArgv0.stdout), {
    argv0: '',
    args: ['x'],
    reg: true,
  });

  assert.equal(obs.nullArgv0.code, 0, obs.nullArgv0.stderr);
  assert.deepEqual(JSON.parse(obs.nullArgv0.stdout), {
    argv0: process.execPath,
    args: [],
    reg: true,
  });

  assert.equal(obs.shellArgv0.code, 0, obs.shellArgv0.stderr);
  assert.equal(obs.shellArgv0.stdout, 'wc-shell-argv0');
  assert.equal(obs.dashArgv0.code, 0, obs.dashArgv0.stderr);
  assert.equal(obs.dashArgv0.stdout, 'ok:val');
  assert.equal(fs.existsSync(trapMarker), false, 'BASH_ENV startup hook must not run');
  assert.deepEqual(obs.remainingGroups, [], 'normal exit cleanup must unregister all groups');
});
