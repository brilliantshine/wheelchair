'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { MachineService } = require('../service.js');
const { closeHttpServer } = require('../../test-support/http-teardown');
const ownership = require('../../test-support/process-ownership');
const {
  noWsl,
  createMockGate,
  hubHeader,
  temp,
  write,
  port,
  hubServer,
  service,
  api,
  start,
  log,
  git,
  project,
  startedWorktree,
  withEnv,
  agentHeader,
} = require('./helpers/service');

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
