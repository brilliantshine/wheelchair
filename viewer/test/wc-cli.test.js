'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync, spawn } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir.js');
const cli = path.resolve(__dirname, '../app/wc.js');
function repo() {
  const dir = makeTempSync('wc cli space ');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.com');
  fs.writeFileSync(path.join(dir, 'seed'), 'seed\n'); git('add', '.'); git('commit', '-qm', 'base'); git('branch', 'base');
  return { dir, git };
}
function write(dir, name, value) { const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, value); }
function size(dir, ...args) { const env = { ...process.env }; delete env.WHEELCHAIR_SESSION_TOKEN; return JSON.parse(execFileSync(process.execPath, [cli, 'diff', 'size', 'base', 'HEAD', ...args], { cwd: dir, env, encoding: 'utf8' })); }
function commit(git) { git('add', '-A'); git('commit', '-qm', 'change'); }
test('line bands and tricky', () => {
  for (const [n, band] of [[199, 'scout'], [200, 'bigger-scout'], [800, 'bigger-scout'], [801, 'self']]) {
    const { dir, git } = repo(); write(dir, 'file', 'x\n'.repeat(n)); commit(git);
    assert.equal(size(dir).lines, n); assert.equal(size(dir).band, band); assert.equal(size(dir, '--tricky').band, 'self');
  }
});
test('excluded paths, raw names, subdirectories and executable scout diff', () => {
  const { dir, git } = repo(); write(dir, 'docs/plans/a[*].md', 'secret\n'); write(dir, 'src/a', 'visible\n'); commit(git);
  const result = size(dir); assert.equal(result.lines, 1); assert.deepEqual(result.excluded_paths, [{ status: 'A', old: null, new: 'docs/plans/a[*].md' }]);
  assert.deepEqual(size(path.join(dir, 'src')), result);
  const diff = execFileSync('sh', ['-c', result.scout_diff], { cwd: '/', encoding: 'utf8' }); assert.match(diff, /visible/); assert.doesNotMatch(diff, /secret/);
});
test('only excluded changes and exact file or symlink', () => {
  for (const type of ['nested', 'file', 'symlink']) {
    const { dir, git } = repo(); fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    if (type === 'nested') write(dir, 'docs/plans/x', 'hidden\n');
    else if (type === 'file') write(dir, 'docs/plans', 'hidden\n');
    else fs.symlinkSync('../seed', path.join(dir, 'docs/plans'));
    commit(git); const result = size(dir); assert.equal(result.lines, 0); assert.equal(result.band, 'scout'); assert.equal(size(dir, '--tricky').band, 'self');
    assert.equal(result.excluded_paths[0].new, type === 'nested' ? 'docs/plans/x' : 'docs/plans');
  }
});
test('renames across exclusion with renames disabled in config', () => {
  const { dir, git } = repo(); write(dir, 'src/x.js', 'unique x\n'); write(dir, 'docs/plans/y.md', 'unique y\n'); git('add', '.'); git('commit', '-qm', 'sources'); git('branch', '-f', 'base');
  fs.renameSync(path.join(dir, 'src/x.js'), path.join(dir, 'docs/plans/x.js')); fs.renameSync(path.join(dir, 'docs/plans/y.md'), path.join(dir, 'src/y.md')); git('config', 'diff.renames', 'false'); commit(git);
  assert.deepEqual(size(dir).excluded_paths, [{ status: 'R100', old: 'src/x.js', new: 'docs/plans/x.js' }, { status: 'R100', old: 'docs/plans/y.md', new: 'src/y.md' }]);
});
test('binary counts zero and errors are prefixed', () => {
  const { dir, git } = repo(); write(dir, 'binary', Buffer.from([0, 1, 2])); commit(git); assert.equal(size(dir).lines, 0);
  assert.throws(() => execFileSync(process.execPath, [cli, 'diff', 'size', 'base'], { cwd: dir, stdio: 'pipe' }), e => e.status === 1 && e.stderr.toString().startsWith('wc:'));
});
test('session output compact and full', async () => {
  const dir = makeTempSync('wc session '); const brief = path.join(dir, 'brief'); fs.writeFileSync(brief, 'work');
  const session = { name: 'worker', role: 'worker', branch: 'branch', worktree: '/tree', status: 'running', command: 'secret', extra: 1 };
  const received = []; const server = http.createServer(async (req, res) => { let body = ''; for await (const chunk of req) body += chunk; const input = JSON.parse(body); received.push(input); res.end(JSON.stringify(input.action === 'list' ? { sessions: [session], review_families: 'both' } : { session, note: 'note' })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise((resolve, reject) => { const child = spawn(process.execPath, [cli, 'session', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', code => code ? reject(new Error(`exit ${code}`)) : resolve(JSON.parse(out))); });
  try {
    const list = await run(['list']); assert.deepEqual(list, { sessions: [{ name: 'worker', role: 'worker', status: 'running', branch: 'branch', worktree: '/tree' }], review_families: 'both' });
    assert.deepEqual(await run(['list', '--full']), { sessions: [session], review_families: 'both' });
    const args = ['start', '--role', 'worker', '--attempt', 'a', '--brief-file', brief];
    assert.deepEqual(await run(args), { session: list.sessions[0], note: 'note' }); assert.deepEqual(await run([...args, '--full']), { session, note: 'note' });
    assert.ok(received.every(body => !Object.hasOwn(body, 'full')));
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('session leads sends the all-projects flag and prints the response', async () => {
  const received = []; const server = http.createServer(async (req, res) => { let body = ''; for await (const chunk of req) body += chunk; received.push(JSON.parse(body)); res.end(JSON.stringify({ leads: [{ thread: 'a' }] })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise((resolve, reject) => { const child = spawn(process.execPath, [cli, 'session', 'leads', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', code => code ? reject(new Error(`exit ${code}`)) : resolve(out)); });
  try { assert.equal(await run([]), '{"leads":[{"thread":"a"}]}\n'); assert.equal(await run(['--all-projects']), '{"leads":[{"thread":"a"}]}\n'); assert.deepEqual(received, [{ action: 'leads', all_projects: false }, { action: 'leads', all_projects: true }]); } finally { await new Promise(resolve => server.close(resolve)); }
});

test('assistant settings reads retry and setting writes do not', async () => {
  const dir = makeTempSync('wc assistant '); const file = path.join(dir, 'payload.json');
  fs.writeFileSync(file, JSON.stringify({ enabled: true, nested: { value: 1 } }));
  const received = []; let response = () => ({ status: 200, body: { ok: true } });
  const server = http.createServer(async (req, res) => {
    let text = ''; for await (const chunk of req) text += chunk;
    received.push({ path: req.url, body: JSON.parse(text) });
    const result = response(); res.statusCode = result.status; res.end(JSON.stringify(result.body));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = (group, args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, group, ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } });
    let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', code => resolve({ code, out }));
  });
  try {
    for (const extra of [[], ['--include-history']]) {
      received.length = 0; let calls = 0;
      response = () => ++calls === 1 ? { status: 503, body: { error: 'hub unavailable' } } : { status: 200, body: { ok: true } };
      assert.deepEqual(await run('assistant', ['settings', ...extra]), { code: 0, out: '{"ok":true}\n' });
      const body = { action: 'settings', ...(extra.length ? { include_history: true } : {}) };
      assert.deepEqual(received, [{ path: '/assistant', body }, { path: '/assistant', body }]);
    }
    received.length = 0; response = () => ({ status: 200, body: { ok: true } });
    assert.deepEqual(await run('assistant', ['setting', 'preferences', '--file', file]), { code: 0, out: '{"ok":true}\n' });
    assert.deepEqual(received, [{ path: '/assistant', body: { action: 'setting', target: 'preferences', payload: { enabled: true, nested: { value: 1 } } } }]);
    for (const [status, error] of [[503, 'hub unavailable'], [409, 'Background changed elsewhere']]) {
      received.length = 0; response = () => ({ status, body: { error } });
      assert.deepEqual(await run('assistant', ['setting', 'background', '--file', file]), { code: 0, out: `${JSON.stringify({ ok: false, error })}\n` });
      assert.equal(received.length, 1);
    }
    for (const args of [['setting'], ['setting', 'target'], ['setting', '--file', file]]) {
      assert.deepEqual(await run('assistant', args), { code: 0, out: '{"ok":false,"error":"setting requires <target> and --file"}\n' });
    }
    for (const value of ['{', 'null', '[]', '123', '"text"', 'true']) {
      fs.writeFileSync(file, value);
      assert.deepEqual(await run('assistant', ['setting', 'target', '--file', file]), { code: 0, out: '{"ok":false,"error":"setting --file must contain a JSON object"}\n' });
    }
    for (const operation of ['settings', 'setting']) {
      assert.deepEqual(await run('project-lead', [operation]), { code: 0, out: '{"ok":false,"error":"unsupported assistant action"}\n' });
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('project lead board CLI parses requests and retries only reads', async () => {
  const dir = makeTempSync('wc board '), message = path.join(dir, 'message'), file = path.join(dir, 'moves.json');
  fs.writeFileSync(message, 'idea\n'); fs.writeFileSync(file, JSON.stringify({ moves: [{ thread: 'a', lane: 'backlog' }] }));
  const received = []; let fail = false;
  const server = http.createServer(async (req, res) => { let text = ''; for await (const chunk of req) text += chunk; received.push(JSON.parse(text)); res.statusCode = fail && received.length === 1 ? 503 : 200; res.end(JSON.stringify({ ok: res.statusCode === 200 })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise((resolve, reject) => { const child = spawn(process.execPath, [cli, 'project-lead', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', () => resolve(JSON.parse(out))); });
  try {
    const cases = [
      [['board'], { action: 'board' }],
      [['board-group', 'create', '--name', 'X'], { action: 'board-group', op: 'create', name: 'X' }],
      [['board-group', 'rename', 'X', '--name', 'Y'], { action: 'board-group', op: 'rename', group: 'X', name: 'Y' }],
      [['board-group', 'delete', 'Y'], { action: 'board-group', op: 'delete', group: 'Y' }],
      [['board-move', 'a', '--lane', 'active', '--group', 'none'], { action: 'board-move', moves: [{ thread: 'a', lane: 'active', group: null }] }],
      [['board-move', 'a', '--group', 'X', '--if-auto'], { action: 'board-move', moves: [{ thread: 'a', group: 'X', if_auto: true }] }],
      [['board-move', 'a', '--group', '--if-auto'], { action: 'board-move', moves: [{ thread: 'a', group: '--if-auto' }] }],
      [['board-move', '--file', file], { action: 'board-move', moves: [{ thread: 'a', lane: 'backlog' }] }],
      [['save-idea', '--message-file', message, '--title', 'T', '--lane', 'someday', '--group', 'X'], { action: 'save-idea', message: 'idea\n', title: 'T', lane: 'someday', group: 'X' }],
    ];
    for (const [args, body] of cases) { received.length = 0; await run(args); assert.deepEqual(received, [body]); }
    received.length = 0; assert.match((await run(['board-move', 'a'])).error, /--lane or --group/); assert.equal(received.length, 0);
    for (const args of [['--file', file, '--if-auto'], ['a', '--group', 'X', '--lane', 'active', '--if-auto'], ['a', '--group', 'none', '--if-auto'], ['a', '--group', 'Ungrouped', '--if-auto'], ['a', '--if-auto']]) {
      received.length = 0; assert.match((await run(['board-move', ...args])).error, /board-move --if-auto/); assert.equal(received.length, 0);
    }
    fs.writeFileSync(file, '{}'); assert.match((await run(['board-move', '--file', file])).error, /moves array/);
    fail = true;
    for (const args of [['board'], ['board-group', 'delete', 'X'], ['board-move', 'a', '--lane', 'active'], ['save-idea', '--message-file', message]]) {
      received.length = 0; await run(args); assert.equal(received.length, args[0] === 'board' ? 2 : 1);
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('ordinary board CLI retries group reads but never placement', async () => {
  const calls = []; let status = 503;
  const server = http.createServer(async (req, res) => { let body = ''; for await (const c of req) body += c; calls.push({ path: req.url, body: JSON.parse(body), token: req.headers['x-wheelchair-session-token'] }); res.statusCode = status; status = 200; res.end('{"ok":true}'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise((resolve, reject) => { const child = spawn(process.execPath, [cli, 'board', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}/v1/agent`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', code => resolve({ code, out })); });
  try {
    assert.deepEqual(await run(['groups']), { code: 0, out: '{"ok":true}\n' });
    assert.deepEqual(calls, Array(2).fill({ path: '/v1/agent/board', body: { action: 'groups' }, token: 'test' }));
    calls.length = 0; status = 503; assert.notEqual((await run(['place', 'Topic'])).code, 0);
    assert.deepEqual(calls, [{ path: '/v1/agent/board', body: { action: 'place', group: 'Topic' }, token: 'test' }]);
    calls.length = 0; assert.equal((await run(['place', 'Topic'])).code, 0); assert.equal(calls.length, 1);
    assert.notEqual((await run(['place'])).code, 0); assert.notEqual((await run(['place', ' '])).code, 0);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('session launch shares one deadline across retry and a partial response', async () => {
  // Compile the real module with a short budget; the CLI has no test-only setting.
  const Module = require('node:module');
  const fixture = new Module(cli, module); fixture.filename = cli; fixture.paths = module.paths;
  fixture._compile(fs.readFileSync(cli, 'utf8').replace('const RETRY_MS = 90_000;', 'const RETRY_MS = 1_500;') + '\nmodule.exports.postSessionWithRetry = postSessionWithRetry;\n', cli);
  const deadlines = [];
  const server = http.createServer((req, res) => {
    deadlines.push(req.headers['x-wheelchair-launch-deadline']);
    req.resume();
    if (deadlines.length === 1) { res.statusCode = 503; res.end(); }
    else { res.writeHead(200); res.write('{'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const started = Date.now();
  try {
    await assert.rejects(fixture.exports.postSessionWithRetry(`http://127.0.0.1:${server.address().port}/session`, 'test', { action: 'start' }, true), /hub unavailable/);
    assert.equal(deadlines.length, 2);
    assert.equal(deadlines[0], deadlines[1]);
    assert.ok(Number(deadlines[0]) >= started + 1_500);
    assert.ok(Date.now() - started < 4_000);
    await new Promise(resolve => server.close(resolve));
  } finally { server.closeAllConnections(); server.close(); }
});

test('project lead schedule actions parse bodies, reject bad input, and expose conflicts', async () => {
  const dir = makeTempSync('wc schedules '), file = path.join(dir, 'schedule.json');
  const schedule = { title: 'Check', threads: [{ thread_id: 't' }] };
  fs.writeFileSync(file, JSON.stringify(schedule));
  const calls = []; let conflict = false;
  const server = http.createServer(async (req, res) => { let text = ''; for await (const c of req) text += c; calls.push(JSON.parse(text)); res.statusCode = conflict ? 409 : 200; res.end(JSON.stringify(conflict ? { error: 'changed', schedule: { revision: 2 }, handoffs: [{ delegation_id: 'h' }] } : { ok: true })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise((resolve, reject) => { const child = spawn(process.execPath, [cli, 'project-lead', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', () => resolve(JSON.parse(out))); });
  try {
    for (const [args, body] of [
      [['schedules'], { action: 'schedules' }], [['schedule-quiet'], { action: 'schedule-quiet' }],
      [['schedule-create', file], { action: 'schedule-create', schedule }], [['schedule-change', 's1', file], { action: 'schedule-change', schedule_id: 's1', schedule }],
      [['schedule-cancel', 's1'], { action: 'schedule-cancel', schedule_id: 's1', handoffs: [] }], [['schedule-cancel', 's1', '--handoffs', 'h1,h2'], { action: 'schedule-cancel', schedule_id: 's1', handoffs: ['h1', 'h2'] }],
      [['delegate', 't'], { action: 'delegate', thread: 't' }], [['delegate', 't', '--finish', 'done'], { action: 'delegate', thread: 't', target_finish: 'done' }],
    ]) { calls.length = 0; assert.deepEqual(await run(args), { ok: true }); assert.deepEqual(calls, [body]); }
    for (const args of [['schedule-create'], ['schedule-create', path.join(dir, 'missing')], ['schedule-change'], ['schedule-change', 's1'], ['schedule-cancel'], ['schedule-cancel', 's1', '--unknown', 'x'], ['schedules', '--unknown'], ['schedule-quiet', '--unknown']]) {
      calls.length = 0; assert.ok((await run(args)).error, args.join(' ')); assert.equal(calls.length, 0);
    }
    for (const value of ['null', '[]', '123', '"text"', '{']) { fs.writeFileSync(file, value); assert.match((await run(['schedule-create', file])).error, /JSON object/); }
    conflict = true; assert.deepEqual(await run(['schedule-cancel', 's1']), { ok: false, error: 'changed', schedule: { revision: 2 }, handoffs: [{ delegation_id: 'h' }] });
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('round command validates arguments, sends exact scope and prints replies', async () => {
  const seen = []; let status = 200, notes = ['new slug'];
  const server = http.createServer(async (req, res) => { let text = ''; for await (const part of req) text += part; seen.push({ path: req.url, body: JSON.parse(text) }); res.statusCode = status; res.end(JSON.stringify(status === 200 ? { n: 2, title: 'A "quoted" title', branch: 'branch', members: [{ alias: 'primary', base: 'abc' }], notes } : { error: 'cannot start' })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise(resolve => { const child = spawn(process.execPath, [cli, 'round', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = '', err = ''; child.stdout.on('data', c => out += c); child.stderr.on('data', c => err += c); child.on('close', code => resolve({ code, out, err })); });
  const args = ['start', '--record', 'id', '--proof', 'proof', '--title', 'A "quoted" title', '--work', 'plan', '--list', 'list'];
  try {
    let result = await run(args); assert.equal(result.code, 0); assert.equal(result.out, 'Round 2: A "quoted" title\nBranch: branch\nprimary: abc\nnew slug\n');
    assert.deepEqual(seen[0], { path: '/round', body: { action: 'start', record: 'id', proof: 'proof', title: 'A "quoted" title', work: 'plan', list: 'list' } });
    notes = []; result = await run(args); assert.doesNotMatch(result.out, /new slug/);
    status = 422; result = await run(args); assert.equal(result.code, 1); assert.match(result.err, /cannot start/);
    for (const invalid of [['start'], [...args, '--bad', 'x'], [...args, '--work', 'wat'], ['stop']]) { result = await run(invalid); assert.equal(result.code, 1); assert.match(result.err, /usage: wc.js round start/); }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('session list output keeps the base, compact and full', async () => {
  const base_branch = { app: 'dev', lib: 'main' };
  let linear;
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => res.end(JSON.stringify({ sessions: [], base_branch, ...(linear === undefined ? {} : { linear }) }))); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise((resolve, reject) => { const child = spawn(process.execPath, [cli, 'session', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', code => code ? reject(new Error(`exit ${code}`)) : resolve(JSON.parse(out))); });
  try {
    assert.deepEqual((await run(['list'])).base_branch, base_branch);
    assert.equal(Object.hasOwn(await run(['list']), 'linear'), false);
    linear = { needs: ['summary'], parts_missing: ['one'] };
    assert.deepEqual((await run(['list'])).linear, linear);
    assert.deepEqual((await run(['list', '--full'])).base_branch, base_branch);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('session list and restart context carry the effective base, single and multi-repo', async (t) => {
  const { Hub } = require('../app/hub.js');
  const sessions = require('../app/sessions.js');
  const threads = require('../app/threads.js');
  const hub = new Hub({ stateDir: makeTempSync('wc-base-') });
  await hub.state.init();
  t.after(() => hub.close());
  const member = (alias, default_branch, extra = {}) => ({ alias, path: `/tmp/${alias}`, default_branch, ...extra });
  const cases = [
    [{ default_branch: 'dev', base_branch: 'dev' }, 'dev'],
    [{ default_branch: 'main' }, 'main'],
    [{ default_branch: 'dev', multi_repo: { primary: 'app', repos: [member('app', 'dev', { base_branch: 'dev' }), member('lib', 'main')] } }, { app: 'dev', lib: 'main' }],
    [{ default_branch: 'main', multi_repo: { primary: 'app', repos: [member('app', 'main'), member('lib', 'trunk')] } }, { app: 'main', lib: 'trunk' }],
    [{}, undefined],
  ];
  for (const [index, [fields, expected]] of cases.entries()) {
    const name = `wc-base${index}-lead`;
    const thread = { ...threads.emptyThread({ project: '/tmp/x', machine: 'hub' }), ...fields, sessions: [{ name, role: 'lead', live: true }] };
    await hub.save(thread);
    assert.deepEqual((await sessions.sessionRequest(hub, { calling_session: name, action: 'list' })).base_branch, expected);
    assert.deepEqual(threads.restartContextState(thread).base_branch, expected);
  }
});

test('project lead Linear CLI sends six requests and retries only reads', async () => {
  const dir = makeTempSync('wc linear '), file = path.join(dir, 'input.json');
  const received = []; let fail = false;
  const server = http.createServer(async (req, res) => { let text = ''; for await (const chunk of req) text += chunk; received.push({ path: req.url, body: JSON.parse(text) }); res.statusCode = fail && received.length === 1 ? 503 : 200; res.end(JSON.stringify({ ok: res.statusCode === 200 })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise((resolve, reject) => { const child = spawn(process.execPath, [cli, 'project-lead', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', () => resolve(JSON.parse(out))); });
  const rows = [{ item: 'idea', action: 'leave', reason: 'Keep' }], items = [{ resource: 'team', name: 'Alpha' }];
  try {
    const cases = [
      [['linear-setup'], { action: 'linear-setup' }],
      [['linear-items', '--after', 'item', '--missing-only'], { action: 'linear-items', after: 'item', missing_only: true }],
      [['linear-issues', '--query', 'text', '--identifier', 'ABC-1', '--identifier', 'ABC-2', '--include-finished', '--after', '1'], { action: 'linear-issues', query: 'text', identifiers: ['ABC-1', 'ABC-2'], include_finished: true, after: '1' }],
      [['linear-lists', '--kind', 'states', '--after', '1'], { action: 'linear-lists', kind: 'states', after: '1' }],
      [['linear-setup-save', '--file', file], { action: 'linear-setup-save', rows }],
      [['linear-create-ask', '--file', file], { action: 'linear-create-ask', why: 'Needed', items }]
    ];
    for (const [args, body] of cases) {
      if (body.rows) fs.writeFileSync(file, JSON.stringify({ rows }));
      if (body.items) fs.writeFileSync(file, JSON.stringify({ why: 'Needed', items }));
      received.length = 0; fail = true; await run(args);
      assert.deepEqual(received, Array(args[0] === 'linear-setup-save' || args[0] === 'linear-create-ask' ? 1 : 2).fill({ path: '/project-lead', body }));
    }
    received.length = 0; assert.match((await run(['linear-items', '--unknown'])).error, /invalid/); assert.equal(received.length, 0);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
