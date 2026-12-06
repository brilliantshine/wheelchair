const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const source = path.resolve(__dirname, '../full-run.sh');
const names = ['viewer-browser', 'viewer-node', 'machine', 'test-support', 'sensitivity', 'codex', 'install', 'sudo-helper', 'secret-helper'];
function fixture(t, failure = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'full-run-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const d of ['test-support/test', 'viewer/test', 'machine/test', 'sensitivity/test', 'codex/test', 'install/test', 'sudo-helper/test', 'secret-helper/test', 'bin']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.copyFileSync(source, path.join(dir, 'test-support/full-run.sh'));
  fs.copyFileSync(path.resolve(__dirname, '../node-concurrency.js'), path.join(dir, 'test-support/node-concurrency.js'));
  fs.writeFileSync(path.join(dir, 'viewer/test/a.test.js'), '');
  fs.writeFileSync(path.join(dir, 'test-support/test/a.test.js'), '');
  const stub = `#!/bin/bash\nif [[ $1 == */node-concurrency.js ]]; then exec "${process.execPath}" "$@"; fi\ncase "$0 $*" in\n *npm*) name=viewer-browser;;\n *viewer/test*) name=viewer-node;;\n *test-support/test*) name=test-support;;\n *machine/test*) name=machine;;\n *sensitivity/test*) name=sensitivity;;\n *codex/test*) name=codex;;\n *secret-helper/test*) name=secret-helper;;\n *install/test*) name=install;;\n *) name=sudo-helper;;\nesac\nstop_stub() {\n  if [[ $name == viewer-browser ]]; then\n    deadline=$((SECONDS + 5))\n    while ! grep -q '^viewer-node stopped ' "$EVENTS" && (( SECONDS < deadline )); do sleep 0.1; done\n    sleep 1\n  fi\n  printf '%s stopped %s\\n' "$name" "$(date +%s%N)" >> "$EVENTS"\n  exit 143\n}\ntrap stop_stub TERM HUP\nprintf '%s start %s %s %s\\n' "$name" "$(date +%s%N)" "$$" "$0 $*" >> "$EVENTS"\nif [[ $name == machine ]]; then printf 'machine concurrency %s\\n' "$WHEELCHAIR_NODE_CONCURRENCY" >> "$EVENTS"; fi\nif [[ $name == viewer-browser ]]; then sleep \${BROWSER_SLEEP:-3} & else sleep \${OTHER_SLEEP:-1} & fi\nwait $!\nprintf '%s end %s\\n' "$name" "$(date +%s%N)" >> "$EVENTS"\n[[ $name != "$FAIL_SUITE" ]] || exit 7\n`;
  for (const file of ['bin/npm', 'bin/node', 'bin/python3', 'machine/test/run.sh', 'sensitivity/test/run.sh', 'codex/test/run.sh', 'install/test/run.sh', 'sudo-helper/test/install-test.sh', 'secret-helper/test/install-test.sh']) {
    fs.writeFileSync(path.join(dir, file), stub, { mode: 0o755 });
  }
  for (const args of [['init', '-q'], ['config', 'user.email', 'test@example.com'], ['config', 'user.name', 'Test'], ['add', '.'], ['commit', '-qm', 'fixture']]) assert.equal(spawnSync('git', args, { cwd: dir }).status, 0);
  const env = { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, EVENTS: path.join(dir, 'events'), FAIL_SUITE: failure, WHEELCHAIR_FULL_RUN_LOCK: path.join(dir, 'full-run.lock') };
  delete env.WHEELCHAIR_NODE_CONCURRENCY;
  return { dir, env, log: path.join(dir, 'logs') };
}
function run(f, options = {}) {
  const child = spawn('bash', ['test-support/full-run.sh', f.log], { cwd: f.dir, env: f.env, ...options });
  let output = ''; child.stdout.on('data', d => output += d); child.stderr.on('data', d => output += d);
  const done = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal, output })));
  return { child, done };
}
function events(f) { return fs.existsSync(f.env.EVENTS) ? fs.readFileSync(f.env.EVENTS, 'utf8') : ''; }
async function until(predicate, done, ms = 10000) {
  const deadline = Date.now() + ms;
  let settled = false; done.then(() => { settled = true; });
  while (!predicate() && !settled && Date.now() < deadline) await new Promise(r => setTimeout(r, 100));
  assert.ok(predicate(), 'event did not occur before deadline or process exit');
}
for (const failure of ['', 'machine', 'viewer-browser', 'secret-helper']) test(`summary and exit: ${failure || 'success'}`, async t => {
  const f = fixture(t, failure); const { done } = run(f); const result = await done;
  assert.equal(result.code, failure ? 1 : 0, result.output);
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
for (const signal of ['TERM', 'HUP']) test(`${signal} stops both suites`, async t => {
  const f = fixture(t); Object.assign(f.env, { BROWSER_SLEEP: '20', OTHER_SLEEP: '20' }); const { child, done } = run(f);
  await until(() => events(f).includes('viewer-browser start') && events(f).includes('viewer-node start'), done);
  child.kill(`SIG${signal}`); const result = await done;
  assert.notEqual(result.code, 0);
  assert.match(events(f), /viewer-browser stopped/); assert.match(events(f), /viewer-node stopped/);
  assert.ok(!fs.existsSync(path.join(f.log, 'summary.txt')));
  for (const name of ['viewer-browser', 'viewer-node']) {
    const start = events(f).trim().split('\n').map(line => line.split(' ')).find(x => x[0] === name && x[1] === 'start');
    assert.ok(start, `${name} start recorded`);
    assert.throws(() => process.kill(Number(start[3]), 0), { code: 'ESRCH' });
  }
});
test('dirty tracked tree is refused', async t => {
  const f = fixture(t); fs.appendFileSync(path.join(f.dir, 'viewer/test/a.test.js'), 'dirty');
  const result = await run(f).done; assert.equal(result.code, 2); assert.match(result.output, /refusing dirty/);
});

const hasFlock = spawnSync('sh', ['-c', 'command -v flock'], { stdio: 'ignore' }).status === 0;
function second(f) { return { ...f, log: path.join(f.dir, 'logs2'), env: { ...f.env, EVENTS: path.join(f.dir, 'events2') } }; }
async function queued(t, normal = false) {
  if (!hasFlock) { t.skip('flock unavailable'); return; }
  const f = fixture(t); Object.assign(f.env, normal ? { BROWSER_SLEEP: '2', OTHER_SLEEP: '0.3' } : { BROWSER_SLEEP: '20', OTHER_SLEEP: '20' });
  const first = run(f, { detached: true });
  t.after(() => { try { process.kill(-first.child.pid, 'SIGKILL'); } catch {} });
  await until(() => events(f).includes('viewer-browser start') && events(f).includes('viewer-node start'), first.done);
  const g = second(f); Object.assign(g.env, { BROWSER_SLEEP: '0.1', OTHER_SLEEP: '0.1' });
  const waiter = run(g); let stderr = ''; waiter.child.stderr.on('data', d => stderr += d);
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
  const start = Date.now(); q.waiter.child.kill('SIGTERM');
  assert.notEqual((await q.waiter.done).code, 0); assert.ok(Date.now() - start < 3000);
  assert.equal(events(q.g), ''); assert.ok(!fs.existsSync(path.join(q.g.log, 'summary.txt')));
  q.first.child.kill('SIGTERM'); await q.first.done;
});
test('active INT stops both suites before waiter starts', async t => {
  const q = await queued(t); if (!q) return;
  q.first.child.kill('SIGINT'); await q.first.done; assert.equal((await q.waiter.done).code, 0);
  const stamp = (e, name, action) => BigInt(e.split('\n').find(x => x.startsWith(`${name} ${action} `)).split(' ')[2]);
  for (const name of ['viewer-browser', 'viewer-node']) assert.ok(stamp(events(q.f), name, 'stopped') < stamp(events(q.g), 'viewer-node', 'start'));
});
test('killing holder releases lock', async t => {
  const q = await queued(t); if (!q) return;
  q.first.child.kill('SIGKILL');
  assert.equal((await q.waiter.done).code, 0);
  for (const line of events(q.f).split('\n')) {
    const match = line.match(/^(?:viewer-browser|viewer-node) start \d+ (\d+)/);
    if (match) {
      const pgid = Number(spawnSync('ps', ['-o', 'pgid=', '-p', match[1]], { encoding: 'utf8' }).stdout.trim());
      if (pgid > 0) { try { process.kill(-pgid, 'SIGKILL'); } catch {} }
    }
  }
  await q.first.done;
});
test('tracked edit while queued is refused after admission', async t => {
  const q = await queued(t); if (!q) return;
  fs.appendFileSync(path.join(q.f.dir, 'viewer/test/a.test.js'), 'dirty');
  q.first.child.kill('SIGTERM'); await q.first.done;
  assert.equal((await q.waiter.done).code, 2); assert.equal(events(q.g), '');
  assert.ok(!fs.existsSync(path.join(q.g.log, 'summary.txt')));
});
test('runs without flock', async t => {
  const f = fixture(t); const bin = path.join(f.dir, 'no-flock'); fs.mkdirSync(bin);
  for (const name of ['bash', 'git', 'mkdir', 'dirname', 'rm', 'sleep', 'date', 'grep', 'cat']) {
    const found = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' }).stdout.trim();
    if (found) fs.symlinkSync(found, path.join(bin, name));
  }
  f.env.PATH = `${f.dir}/bin:${bin}`; f.env.WHEELCHAIR_NODE_CONCURRENCY = '3';
  Object.assign(f.env, { BROWSER_SLEEP: '0.1', OTHER_SLEEP: '0.1' });
  const result = await run(f).done; assert.equal(result.code, 0, result.output);
  assert.ok(fs.existsSync(path.join(f.log, 'summary.txt')));
  assert.match(events(f), /viewer-node start .*--test-concurrency=3/);
  assert.match(events(f), /test-support start .*--test-concurrency=3/);
  assert.match(events(f), /machine concurrency 3/);
});
