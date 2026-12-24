'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const helper = require('../run-dir');
const ownership = require('../process-ownership');
const modulePath = require.resolve('../run-dir');
const supervisedRunPath = require.resolve('../supervised-run');

function sandbox() { return helper.makeTempSync('case-'); }
function script(code, root) {
  return spawnSync(process.execPath, ['-e', `const h = require(${JSON.stringify(modulePath)}); ${code}`], { env: { ...process.env, TMPDIR: root }, encoding: 'utf8' });
}
function remaining(root) { return fs.readdirSync(root).filter(name => name.startsWith('wheelchair-test-run-')); }
function waitLine(child) {
  return new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; if (output.includes('\n')) resolve(output.trim()); });
    child.once('error', reject);
    child.once('exit', () => reject(new Error('child exited before ready')));
  });
}
function exited(child) { return new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal }))); }

test('normal and failing exits remove the run folder', () => {
  for (const ending of ['', 'process.exitCode = 1;', 'throw new Error("failure");']) {
    const root = sandbox();
    const result = script(`h.makeTempSync(); ${ending}`, root);
    assert.equal(result.status, ending ? 1 : 0);
    assert.deepEqual(remaining(root), []);
  }
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  test(`${signal} removes the folder and preserves signal termination`, async () => {
    const root = sandbox();
    const child = spawn(process.execPath, ['-e', `const h = require(${JSON.stringify(modulePath)}); h.makeTempSync(); console.log('ready'); setInterval(() => {}, 1000);`], { env: { ...process.env, TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe'] });
    await waitLine(child);
    const done = exited(child);
    child.kill(signal);
    assert.deepEqual(await done, { code: null, signal });
    assert.deepEqual(remaining(root), []);
  });
}

test('exit kills a tracked running child before removing the folder', () => {
  const root = sandbox();
  const result = script(`const { spawn } = require('node:child_process'); const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); h.trackChild(c); console.log(c.pid); process.exit(0);`, root);
  assert.equal(result.status, 0, result.stderr);
  const pid = Number(result.stdout.trim());
  assert.ok(pid > 0);
  let state;
  try { state = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ').pop()[0]; } catch {}
  assert.ok(state === undefined || state === 'Z');
  assert.deepEqual(remaining(root), []);
});

test('sweep respects owner liveness and legacy age', async () => {
  const root = sandbox();
  const sibling = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  try {
    const dead = path.join(root, 'wheelchair-test-run-dead');
    const live = path.join(root, 'wheelchair-test-run-live');
    const old = path.join(root, 'wc-doc-old');
    const young = path.join(root, 'wc-doc-young');
    for (const dir of [dead, live, old, young]) fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dead, 'owner.json'), JSON.stringify({ pid: 2147483647, start: null, children: [] }));
    fs.writeFileSync(path.join(live, 'owner.json'), JSON.stringify({ pid: sibling.pid, start: null, children: [] }));
    const past = new Date(Date.now() - 7200000);
    fs.utimesSync(old, past, past);
    const result = script('h.runDir();', root);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.existsSync(dead), false);
    assert.equal(fs.existsSync(live), true);
    assert.equal(fs.existsSync(old), false);
    assert.equal(fs.existsSync(young), true);
  } finally {
    const done = exited(sibling);
    sibling.kill('SIGKILL');
    await done;
  }
});

test('custom base is created, swept and cleaned along with default root', () => {
  const root = sandbox(), base = path.join(root, 'custom', 'nested');
  fs.mkdirSync(base, { recursive: true });
  const dead = path.join(base, 'wheelchair-test-run-dead'); fs.mkdirSync(dead);
  fs.writeFileSync(path.join(dead, 'owner.json'), JSON.stringify({ pid: 2147483647, children: [] }));
  const result = script(`const base = ${JSON.stringify(base)}; const dir = h.runDir(base); h.makeTempSync('custom-', base); h.makeTempSync(); console.log(JSON.stringify({ dir, owner: require('node:fs').existsSync(require('node:path').join(dir, 'owner.json')), dead: require('node:fs').existsSync(${JSON.stringify(dead)}) })); h.cleanupNow();`, root);
  assert.equal(result.status, 0, result.stderr);
  const value = JSON.parse(result.stdout); assert.equal(value.owner, true); assert.equal(value.dead, false);
  assert.equal(fs.existsSync(value.dir), false); assert.deepEqual(remaining(root), []);
});

test('exit cleanup and sweep remove read-only trees without chmodding symlink targets', () => {
  const root = sandbox();
  const external = path.join(root, 'external-readonly');
  fs.writeFileSync(external, 'keep');
  fs.chmodSync(external, 0o444);

  const dead = path.join(root, 'wheelchair-test-run-dead-ro');
  const deadNested = path.join(dead, 'state', 'shared-tools', 'locked');
  fs.mkdirSync(deadNested, { recursive: true });
  fs.writeFileSync(path.join(dead, 'owner.json'), JSON.stringify({ pid: 2147483647, start: null, children: [] }));
  fs.writeFileSync(path.join(deadNested, 'tool.json'), '{}');
  fs.chmodSync(path.join(deadNested, 'tool.json'), 0o444);
  fs.chmodSync(deadNested, 0o555);
  fs.chmodSync(path.dirname(deadNested), 0o555);

  const orphan = path.join(root, 'wheelchair-test-run-2147483647-orphan');
  const orphanNested = path.join(orphan, 'locked');
  fs.mkdirSync(orphanNested, { recursive: true });
  fs.writeFileSync(path.join(orphanNested, 'tool.json'), '{}');
  fs.chmodSync(orphanNested, 0o555);

  const result = script(`
    const fs = require('node:fs');
    const path = require('node:path');
    const dir = h.makeTempSync('ro-');
    const nested = path.join(dir, 'outer', 'inner');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, 'file.txt'), 'data');
    fs.symlinkSync(${JSON.stringify(external)}, path.join(nested, 'link'));
    fs.chmodSync(path.join(nested, 'file.txt'), 0o444);
    fs.chmodSync(nested, 0o555);
    fs.chmodSync(path.dirname(nested), 0o000);
  `, root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(dead), false);
  assert.equal(fs.existsSync(orphan), false);
  assert.deepEqual(remaining(root), []);
  assert.equal(fs.statSync(external).mode & 0o777, 0o444);
  fs.chmodSync(external, 0o644);
});

test('stale sweep recovers detached group with reaped leader and preserves unrelated groups', async () => {
  const root = sandbox();
  const grandchildPidFile = path.join(root, 'grandchild.pid');

  // Unrelated live process in its own process group
  const unrelated = spawn(process.execPath, ['-e', 'console.log("ready"); setInterval(() => {}, 1000);'], {
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await waitLine(unrelated);

  try {
    // Spawn a launcher that creates a stale runDir, tracks a detached group leader,
    // which spawns a grandchild in the same group and exits, then launcher exits (reaped)
    // without running cleanupNow (simulated via SIGKILL after recording).
    const staleDir = path.join(root, 'wheelchair-test-run-999999-stale');
    fs.mkdirSync(staleDir, { recursive: true });

    const leader = spawn(process.execPath, ['-e', `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });
      fs.writeFileSync(${JSON.stringify(grandchildPidFile)}, String(gc.pid));
      console.log('ready');
      process.stdin.on('end', () => process.exit(0)).resume();
    `], { detached: true, stdio: ['pipe', 'pipe', 'pipe'] });

    await waitLine(leader);
    const leaderIdentity = ownership.captureIdentity(leader.pid, { group: true });
    assert.ok(leaderIdentity && leaderIdentity.start, 'leader identity captured');
    const grandchildPid = Number(fs.readFileSync(grandchildPidFile, 'utf8').trim());
    assert.ok(grandchildPid > 0);

    // The leader exits only once its identity is captured; reap it while grandchild stays alive
    leader.stdin.end();
    await exited(leader);
    assert.equal(ownership.isAlive(leader.pid), false);
    assert.equal(ownership.isAlive(grandchildPid), true);
    assert.equal(ownership.isGroupStopped(leaderIdentity.pgid), false);

    // Write actual stale owner record for the reaped leader's group
    fs.writeFileSync(path.join(staleDir, 'owner.json'), JSON.stringify({
      pid: 2147483647,
      start: '1',
      children: [leaderIdentity],
    }));

    // Write a second stale record pointing to the unrelated group ID with an invalid saved identity
    const invalidStaleDir = path.join(root, 'wheelchair-test-run-999998-invalid');
    fs.mkdirSync(invalidStaleDir, { recursive: true });
    fs.writeFileSync(path.join(invalidStaleDir, 'owner.json'), JSON.stringify({
      pid: 2147483646,
      start: '1',
      children: [{
        pid: unrelated.pid,
        pgid: unrelated.pid,
        start: 'invalid-identity-999999',
        group: true,
      }],
    }));

    const result = script('h.runDir();', root);
    assert.equal(result.status, 0, result.stderr);

    assert.equal(ownership.isStopped(grandchildPid), true, 'owned descendant must be killed');
    assert.equal(ownership.isGroupStopped(leaderIdentity.pgid), true, 'owned group must be stopped');
    assert.equal(fs.existsSync(staleDir), false, 'stale dir must be removed');
    assert.equal(ownership.isStopped(unrelated.pid), false, 'unrelated process must survive');
  } finally {
    try { process.kill(-unrelated.pid, 'SIGKILL'); } catch {}
    await exited(unrelated);
  }
});

test('portable liveness treats zombie child as stopped', async () => {
  const root = sandbox();
  const py = spawn('python3', ['-c', `
import os, time
pid = os.fork()
if pid == 0:
    os._exit(0)
print(pid, flush=True)
time.sleep(30)
`], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const line = await waitLine(py);
    const zombiePid = Number(line);
    assert.ok(zombiePid > 0);
    // Give child a moment to exit into zombie state
    const deadline = Date.now() + 2000;
    while (!ownership.isStopped(zombiePid) && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 20));
    }
    assert.equal(ownership.isStopped(zombiePid), true, 'zombie process must be reported stopped');
  } finally {
    py.kill('SIGKILL');
    await exited(py);
  }
  assert.deepEqual(remaining(root), []);
});

test('intermediate launcher exit leaves owned grandchild alive until watchdog forced cancellation cleans it', async () => {
  const root = sandbox();
  const gcPidFile = path.join(root, 'gc.pid');
  const readyFile = path.join(root, 'ready');

  const sup = spawn(process.execPath, [
    supervisedRunPath,
    '--timeout-ms', '15000',
    '--label', 'intermediate-exit-test',
    '--',
    process.execPath, '-e', `
      const fs = require('node:fs');
      const { spawn } = require('node:child_process');
      // Intermediate detached launcher that spawns a detached grandchild and exits
      const inter = spawn(process.execPath, ['-e', \`
        const fs = require('node:fs');
        const { spawn } = require('node:child_process');
        const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { detached: true, stdio: 'ignore' });
        fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
        fs.writeFileSync(${JSON.stringify(readyFile)}, 'ok');
        process.exit(0);
      \`], { detached: true, stdio: 'ignore' });
      inter.on('exit', () => {
        // Keep test process alive until forced cancellation
        setInterval(() => {}, 1000);
      });
    `,
  ], { env: { ...process.env, TMPDIR: root }, stdio: ['ignore', 'pipe', 'pipe'] });

  const deadline = Date.now() + 30000;
  while (!fs.existsSync(readyFile) && Date.now() < deadline) {
    await new Promise(r => setTimeout(r, 20));
  }
  assert.equal(fs.existsSync(readyFile), true, 'intermediate launcher should have started grandchild');
  const gcPid = Number(fs.readFileSync(gcPidFile, 'utf8').trim());
  assert.ok(gcPid > 0);
  assert.equal(ownership.isStopped(gcPid), false, 'grandchild should be alive after intermediate exit');

  // Force-cancel the supervised-run caller via SIGKILL so test process cannot run exit handlers
  sup.kill('SIGKILL');
  await exited(sup);

  const cleanDeadline = Date.now() + 5000;
  while (!ownership.isStopped(gcPid) && Date.now() < cleanDeadline) {
    await new Promise(r => setTimeout(r, 30));
  }
  assert.equal(ownership.isStopped(gcPid), true, 'watchdog must clean up grandchild after forced cancellation');
});

test('vanished leader with matching sid but no anchored surviving member is ineligible for signaling', async () => {
  const root = sandbox();
  const gcPidFile = path.join(root, 'gc-no-anchor.pid');
  const leader = spawn(process.execPath, ['-e', `
    const fs = require('node:fs');
    const { spawn } = require('node:child_process');
    const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' });
    fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
    console.log('ready');
    process.stdin.on('end', () => process.exit(0)).resume();
  `], { detached: true, stdio: ['pipe', 'pipe', 'pipe'] });

  await waitLine(leader);
  const leaderIdentity = ownership.captureIdentity(leader.pid, { group: true });
  const gcPid = Number(fs.readFileSync(gcPidFile, 'utf8').trim());
  leader.stdin.end();
  await exited(leader);

  try {
    // Strip anchored surviving members while keeping matching sid and start
    const bareGroupRecord = { ...leaderIdentity, members: [] };
    assert.equal(ownership.verifyIdentity(bareGroupRecord), false, 'bare sid without anchored member must fail verification');
    assert.equal(ownership.signalVerified(bareGroupRecord, 'SIGKILL'), false, 'ineligible group must not be signaled');
    assert.equal(ownership.isStopped(gcPid), false, 'unverified descendant must remain untouched');
  } finally {
    try { process.kill(-leaderIdentity.pgid, 'SIGKILL'); } catch {}
  }
});

test('snapshotGroupMembers preserves verified group identity after leader dies on TERM', async () => {
  const root = sandbox();
  const gcPidFile = path.join(root, 'gc-snapshot.pid');
  const leader = spawn(process.execPath, ['-e', `
    const fs = require('node:fs');
    const { spawn } = require('node:child_process');
    const gc = spawn('/bin/sleep', ['6'], { stdio: 'ignore' });
    fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
    console.log('ready');
    setTimeout(() => {}, 6000);
  `], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });

  await waitLine(leader);
  const gcPid = Number(fs.readFileSync(gcPidFile, 'utf8').trim());
  const identity = ownership.captureIdentity(leader.pid, { group: true });
  // Clear members to simulate capture before descendant spawned, then snapshot while leader is live
  identity.members = [];

  try {
    ownership.snapshotGroupMembers(identity);
    assert.ok(identity.members.some(m => m.pid === gcPid), 'snapshot must record live descendant while leader is live');

    leader.kill('SIGTERM');
    await exited(leader);

    assert.equal(ownership.verifyIdentity(identity), true, 'snapshotted member must keep group identity verifiable after leader exits');
    assert.equal(ownership.signalVerified(identity, 'SIGKILL'), true, 'must be able to SIGKILL surviving descendant');
    const deadline = Date.now() + 2000;
    while (!ownership.isStopped(gcPid) && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 20));
    }
    assert.equal(ownership.isStopped(gcPid), true);
  } finally {
    try { process.kill(-identity.pgid, 'SIGKILL'); } catch {}
    try { process.kill(gcPid, 'SIGKILL'); } catch {}
  }
});

test('waitStoppedSync allowAnchorOnly treats anchor-only group as ready while preserving full wait otherwise', () => {
  const root = sandbox();
  const env = { ...process.env, TMPDIR: root };
  delete env.WHEELCHAIR_SUPERVISED_REGISTRY;
  const ownershipPath = require.resolve('../process-ownership');
  const res = spawnSync(process.execPath, ['-e', `
    const assert = require('node:assert/strict');
    const { spawn } = require('node:child_process');
    const ownership = require(${JSON.stringify(ownershipPath)});
    const anchor = spawn('/bin/sh', ['-c', 'trap "" TERM; exec /bin/sleep 60'], {
      detached: true,
      stdio: 'ignore',
    });
    const anchorIdentity = ownership.captureAnchorIdentity(anchor.pid, anchor.pid);
    assert.ok(anchorIdentity, 'anchor identity captured');
    const record = {
      pid: anchor.pid,
      pgid: anchor.pid,
      sid: anchorIdentity.sid,
      start: anchorIdentity.start,
      startMs: anchorIdentity.startMs,
      group: true,
      anchor: anchorIdentity,
      members: [{ pid: anchorIdentity.pid, start: anchorIdentity.start, startMs: anchorIdentity.startMs, sid: anchorIdentity.sid }],
    };
    try {
      assert.equal(ownership.isOnlyAnchorAlive(record), true);
      // A zero budget leaves room for the first check only, however long one check takes.
      assert.equal(ownership.waitStoppedSync([record], 0, { allowAnchorOnly: true }), true, 'allowAnchorOnly must accept an anchor-only group on its first check');
      assert.equal(ownership.waitStoppedSync([record], 60), false, 'without allowAnchorOnly, live anchor is not stopped');
      assert.equal(ownership.signalVerified(record, 'SIGKILL'), true);
      assert.equal(ownership.waitStoppedSync([record], 5000), true, 'SIGKILL stops anchor');
    } finally {
      try { process.kill(-anchor.pid, 'SIGKILL'); } catch {}
    }
  `], { env, encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(remaining(root), []);
});
