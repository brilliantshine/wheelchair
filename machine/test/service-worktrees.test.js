'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { trackChild } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');
const {
  hubHeader,
  readyClaude,
  trustDialog,
  temp,
  write,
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
  waitFor,
} = require('./helpers/service');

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


test('a relayed permission prompt is reported cleared when the pane shows input again', async () => {
  const hub = await hubServer(200, { answer: { applied: true } }); const env = await service(await temp(), { pane: 'Do you want to proceed?\n❯ 1. Yes\n', config: { hub_url: hub.url } }); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; session.status = 'ready';
    await api(env, 'POST', '/v1/agent/hooks', { type: 'prompt', notification_type: 'permission_prompt' }, agentHeader('alpha'));
    assert.equal(session.prompt_open, true);
    await env.instance.pollReadiness();
    assert.equal(hub.calls.filter(call => call.body.includes('prompt-cleared')).length, 0);
    await write(env.fake.pane, readyClaude); await env.instance.pollReadiness();
    await env.instance.drainSpool('events');
    await waitFor(() => hub.calls.some(call => call.body.includes('prompt-cleared')), 10000);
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
