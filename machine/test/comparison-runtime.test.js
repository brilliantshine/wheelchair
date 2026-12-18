'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');
const { BEGIN, END } = require('../lib/comparison-report');
const { buildProgress, parseTasks } = require('../lib/build-progress');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

test('authenticated routes use saved reporter roster, real preparation, checkpoint proof and restart relay', async () => {
  const root = await makeTemp('comparison-runtime-');
  const state = path.join(root, 'state'), repo = path.join(root, 'repo');
  await fs.mkdir(state); await fs.mkdir(repo);
  const secret = path.join(root, 'secret'); await fs.writeFile(secret, 'secret');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' }).toString().trim();
  git('init'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.com');
  await fs.writeFile(path.join(repo, 'file'), 'test'); git('add', '.'); git('commit', '-m', 'test'); const revision = git('rev-parse', 'HEAD');
  let service; let hubMode = 'closed'; const calls = [];
  const hub = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw); calls.push({ raw, body, secret: req.headers['x-wheelchair-machine-secret'], url: req.url });
    if (hubMode === 'closed') { res.writeHead(409, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'comparison admission is closed' })); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, receipt: { id: 'receipt', group_id: 'group', entries: body.entries.map(e => ({ id: e.id, screenshot_card_id: 'card', built_status: 'available', mockup_status: 'unpaired' })) } }));
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const config = { secret_file: secret, host: '127.0.0.1', port: 0 };
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify(config));
  let exactStarterPane = true;
  const start = async () => {
    const instance = new MachineService({ stateDir: state });
    instance.liveTmux = () => new Set(['wc-thread-sub']);
    instance.comparisonPaneMatches = session => exactStarterPane && session.name === 'wc-thread-sub';
    await instance.listen();
    return instance;
  };
  const post = async (url, body, auth) => { const response = await fetch(`http://127.0.0.1:${service.server.address().port}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', ...auth }, body: JSON.stringify(body) }); return [response.status, await response.json()]; };
  const machine = { 'x-wheelchair-machine-secret': 'secret' }, agent = { 'x-wheelchair-session-token': 'sub-token' };
  try {
    service = await start();
    let cleanupPasses = 0;
    const firstService = service;
    service.comparisonCleanup = () => ({ reconcile: async () => { assert.ok(Array.isArray((await firstService.comparison.journal.status()).abandoned_attempts)); cleanupPasses++; } });
    service.comparison.wake();
    const cleanupDeadline = Date.now() + 5000;
    while (!cleanupPasses && Date.now() < cleanupDeadline) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(cleanupPasses > 0);
    const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
    const sub = { name: 'wc-thread-sub', thread_id: 'thread', role: 'sub-lead', attempt_id: 'sub-attempt', token: 'sub-token', session_instance: 'sub-instance', status: 'ready', created_at: '2026-01-01T00:00:00Z', worktree: repo, comparison_build: build, comparison_launch: 'started' };
    const verifier = { name: 'wc-thread-verifier', thread_id: 'thread', role: 'verifier', attempt_id: 'attempt', session_instance: 'verifier-instance', status: 'stopped', created_at: '2026-01-01T00:01:00Z', started_by: sub.name, started_by_instance: sub.session_instance, worktree: repo, comparison_build: build, comparison_launch: 'started', comparison_report: { round_id: 'round', slot: 1, slot_count: 1, pass: 1, revision } };
    service.sessions = { [sub.name]: sub, [verifier.name]: verifier }; await service.persistSessions();
    const dir = service.tmpCleanup.ensureSessionDir(verifier.name); const file = path.join(dir, 'screen.png'); await fs.writeFile(file, png);
    const report = `${BEGIN}\n${JSON.stringify({ version: 1, entries: [{ id: 'screen', screen: 'Screen', screenshot: { path: file } }] })}\n${END}`;
    const selected = { thread_id: 'thread', local_run_id: 'run', session: verifier.name, attempt_id: 'attempt', result_id: 'result', report_text: report };
    assert.equal((await post('/v1/comparisons/verifier-report', selected, agent))[0], 401);
    assert.equal((await post('/v1/agent/comparisons/status', {}, machine))[0], 401);
    assert.equal((await post('/v1/comparisons/verifier-report', { ...selected, attempt_id: 'foreign' }, machine))[0], 403);
    assert.deepEqual(await post('/v1/comparisons/verifier-report', selected, machine), [200, { accepted: true, result_id: 'result' }]);
    const head = { thread_id: 'thread', local_run_id: 'run', session: sub.name, attempt_id: 'sub-attempt' };
    exactStarterPane = false;
    assert.equal((await post('/v1/comparisons/heads', head, machine))[0], 403);
    assert.equal((await post('/v1/agent/comparisons/status', {}, agent))[0], 403);
    exactStarterPane = true;
    assert.deepEqual(await post('/v1/comparisons/heads', head, machine), [200, { revision }]);
    assert.deepEqual(await post('/v1/agent/comparisons/intake', { result_id: 'result', entries: [{ id: 'screen', note: 'Checked' }] }, agent), [200, { result_id: 'result', prepared: true }]);
    const cp = { checkpoint_id: 'checkpoint', cohort_id: 'round', reports: [{ result_id: 'result' }] };
    assert.equal((await post('/v1/agent/comparisons/publish', { ...cp, reports: [] }, agent))[0], 403);
    assert.deepEqual(await post('/v1/agent/comparisons/publish', cp, agent), [200, { checkpoint_id: 'checkpoint', report_ids: ['result'] }]);
    await service.comparison.journal.reconcile();
    const [proofStatus, proof] = await post('/v1/comparisons/checkpoint', { thread_id: 'thread', local_run_id: 'run', checkpoint_id: 'checkpoint', result_id: 'result' }, machine);
    assert.equal(proofStatus, 200); assert.deepEqual(proof.report_ids, ['result']); assert.equal(JSON.parse(proof.sealed).entries[0].note, 'Checked');
    assert.equal(JSON.stringify((await post('/v1/agent/comparisons/status', {}, agent))[1]).includes(file), false);
    for (const started of [false, true]) {
      const roundId = 'fallback-' + started;
      const first = { ...verifier, name: 'wc-' + roundId + '-one', attempt_id: roundId + '-one', session_instance: roundId + '-one', comparison_report: { ...verifier.comparison_report, round_id: roundId, slot_count: 2 } };
      service.sessions[first.name] = first;
      const second = { ...first, name: 'wc-' + roundId + '-two', attempt_id: roundId + '-two', session_instance: roundId + '-two', status: 'ready', comparison_report: { ...first.comparison_report, slot: 2 } };
      if (started) service.sessions[second.name] = second;
      const omit = { thread_id: 'thread', local_run_id: 'run', session: first.name, attempt_id: first.attempt_id, round_id: roundId, slot: 2 };
      const emptyReport = { ...selected, session: first.name, attempt_id: first.attempt_id, result_id: roundId + '-result', report_text: 'VERDICT: PASS\nScreenshot: none' };
      assert.equal((await post('/v1/comparisons/verifier-report', emptyReport, machine))[0], 200);
      const fallback = { checkpoint_id: roundId + '-checkpoint', cohort_id: roundId, reports: [{ result_id: emptyReport.result_id }] };
      assert.equal((await post('/v1/agent/comparisons/publish', fallback, agent))[0], 403);
      assert.equal((await post('/v1/comparisons/omit', omit, agent))[0], 401);
      assert.equal((await post('/v1/comparisons/omit', { ...omit, local_run_id: 'foreign' }, machine))[0], 403);
      if (started) {
        assert.equal((await post('/v1/comparisons/omit', omit, machine))[0], 403);
        second.status = 'stopped';
      }
      assert.deepEqual(await post('/v1/comparisons/omit', omit, machine), [200, { ...omit, omitted: true }]);
      assert.deepEqual(await post('/v1/comparisons/omit', omit, machine), [200, { ...omit, omitted: true }]);
      assert.equal((await post('/v1/agent/comparisons/publish', fallback, agent))[0], 200);
      assert.equal((await post('/v1/comparisons/verifier-report', { ...emptyReport, session: second.name, attempt_id: second.attempt_id, result_id: roundId + '-late' }, machine))[0], 403);
    }
    const old = { ...verifier, name: 'wc-thread-old', attempt_id: 'old', session_instance: 'old-instance', comparison_report: { ...verifier.comparison_report, round_id: 'next' } };
    const replacement = { ...old, name: 'wc-thread-new', attempt_id: 'new', session_instance: 'new-instance', created_at: '2026-01-01T00:02:00Z', comparison_report: { ...old.comparison_report, replaces: old.name } };
    service.sessions[old.name] = old; service.sessions[replacement.name] = replacement;
    const later = { ...selected, session: old.name, attempt_id: old.attempt_id, result_id: 'old-result' };
    assert.equal((await post('/v1/comparisons/verifier-report', later, machine))[0], 403);
    const close = { thread_id: 'thread', local_run_id: 'run', session: replacement.name, attempt_id: replacement.attempt_id, round_id: 'next' };
    sub.status = 'stopped';
    assert.deepEqual(await post('/v1/comparisons/verifier-report', { ...later, session: replacement.name, attempt_id: replacement.attempt_id, result_id: 'new-result' }, machine), [200, { accepted: true, result_id: 'new-result' }]);
    assert.deepEqual(await post('/v1/comparisons/abandon', close, machine), [200, { abandoned: true }]);
    assert.equal((await post('/v1/comparisons/verifier-report', { ...later, session: replacement.name, attempt_id: replacement.attempt_id, result_id: 'new-result' }, machine))[0], 403);
    sub.status = 'ready';
    await new Promise(resolve => service.server.close(resolve)); service = null;
    await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ ...config, hub_url: `http://127.0.0.1:${hub.address().port}` }));
    service = await start();
    const deadline = Date.now() + 5000;
    while (!calls.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(calls.length, 1); await service.comparison.journal.reconcile();
    assert.equal((await service.comparison.journal.status()).reports.find(r => r.result_id === 'result').terminal, undefined);
    hubMode = 'open'; await service.comparison.journal.reconcile();
    assert.ok(calls.length >= 2); assert.equal(calls[0].secret, 'secret'); assert.equal(calls[0].url, '/api/machine/comparisons'); assert.ok(calls.every(call => call.raw === proof.sealed));
    assert.equal(calls[0].body.entries[0].note, 'Checked');
    assert.equal((await service.comparison.journal.status()).reports.find(r => r.result_id === 'result').terminal.ok, true);
  } finally { if (service) await new Promise(resolve => service.server.close(resolve)); await new Promise(resolve => hub.close(resolve)); }
});

test('hub repair evidence uses the active primary checkout and committed task table', async () => {
  const root = await makeTemp('repair-evidence-');
  const state = path.join(root, 'state'), repo = path.join(root, 'repo'), other = path.join(root, 'other');
  await fs.mkdir(state); await fs.mkdir(repo); await fs.mkdir(other);
  const secret = path.join(root, 'secret'); await fs.writeFile(secret, 'secret');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' }).toString().trim();
  git('init'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.com');
  const file = path.join(repo, 'docs/plans/example/PLAN.md'); await fs.mkdir(path.dirname(file), { recursive: true });
  const table = (rows, status = 'verifying') => `status: ${status}\n## Implementation Tasks\n| ID | Objective | Status |\n| --- | --- | --- |\n${rows}\n`;
  const rows = ['| T1 | First | pending |', '| T2 | Second | in_progress |', ...Array.from({ length: 101 }, (_, i) => `| X${i} | Extra | done |`)].join('\n');
  const commit = async content => { await fs.writeFile(file, content); git('add', '.'); git('commit', '--allow-empty', '-m', 'plan'); return git('rev-parse', 'HEAD'); };
  let head = await commit(table(rows));
  const service = new MachineService({ stateDir: state });
  service.liveTmux = () => new Set(['wc-thread-sub']); service.comparisonPaneMatches = () => true;
  const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const sub = { name: 'wc-thread-sub', thread_id: 'thread', role: 'sub-lead', attempt_id: 'attempt', session_instance: 'instance', token: 'token', status: 'ready', created_at: '2026-01-01T00:00:00Z', worktree: other, primary_worktree: repo, repos: { primary: { worktree: repo }, other: { worktree: other } }, comparison_build: build };
  await service.listen(); service.sessions = { [sub.name]: sub };
  const body = { thread_id: 'thread', starter: sub.name, starter_attempt: 'attempt', build, slug: 'example', task: 'T1' };
  const post = async (data = body, auth = 'secret') => { const r = await fetch(`http://127.0.0.1:${service.server.address().port}/v1/comparison/repair-task`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': auth }, body: JSON.stringify(data) }); return [r.status, await r.json()]; };
  try {
    assert.deepEqual(await post(), [200, { head, revision: head, status: 'verifying', task: 'T1', task_status: 'pending' }]);
    assert.deepEqual(await post({ ...body, task: 'T2' }), [200, { head, revision: head, status: 'verifying', task: 'T2', task_status: 'in_progress' }]);
    for (const change of [{ task: 'X1' }, { task: 'absent' }, { task: 'T1', task_status: 'pending' }, { starter_attempt: 'wrong' }, { thread_id: 'wrong' }, { build: { ...build, approval_id: 'wrong' } }, { slug: '../example' }]) assert.equal((await post({ ...body, ...change }))[0], 409);
    assert.equal((await post(body, 'wrong'))[0], 401);
    const tokenResponse = await fetch(`http://127.0.0.1:${service.server.address().port}/v1/comparison/repair-task`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': 'token' }, body: JSON.stringify(body) });
    assert.equal(tokenResponse.status, 401);
    assert.equal((await post({ ...body, starter: 'wc-thread-other' }))[0], 409);
    sub.status = 'stopped'; assert.equal((await post())[0], 409); sub.status = 'ready';
    service.liveTmux = () => new Set(); assert.equal((await post())[0], 409);
    service.liveTmux = () => null; assert.equal((await post())[0], 503);
    service.liveTmux = () => new Set([sub.name]);
    await fs.writeFile(file, table(rows.replace('pending', 'done'))); assert.equal((await post())[0], 409);
    head = await commit(table(rows.replace('pending', 'done'))); assert.equal((await post())[0], 409);
    await commit(table(rows.replace('pending', 'blocked'))); assert.equal((await post())[0], 409);
    await commit(table(rows) + '\n## Implementation Tasks\n'); assert.equal((await post())[0], 409);
    await commit(table(rows + '\n| T1 | Duplicate | pending |')); assert.equal((await post())[0], 409);
    for (const malformed of [
      table(rows).replace('| ID | Objective | Status |', '| ID | ID | Status |').replace('| --- | --- | --- |', '| --- | --- | --- |'),
      table(rows).replace('| ID | Objective | Status |', '| ID | Task | Objective | Status |').replace('| --- | --- | --- |', '| --- | --- | --- | --- |'),
      table(rows).replace('| ID | Objective | Status |', '| ID | Objective | Status | Status |').replace('| --- | --- | --- |', '| --- | --- | --- | --- |'),
      table(rows).replace('pending', 'Pending'),
      table(rows) + '\n| T1 | Duplicate | pending |\n',
      table(rows) + '\n| Task | Objective | Status |\n| --- | --- | --- |\n| T3 | Third | pending |\n',
      table(rows) + '\nstatus: verifying\n',
    ]) { await commit(malformed); assert.equal((await post())[0], 409); }
    const longId = 'R'.repeat(128);
    const longTitle = 'Objective '.repeat(25);
    const longRows = `| ${longId} | ${longTitle} | pending |`;
    head = await commit(table(longRows));
    assert.deepEqual(await post({ ...body, task: longId }), [200, { head, revision: head, status: 'verifying', task: longId, task_status: 'pending' }]);
    assert.equal((await post({ ...body, task: longId.slice(0, -1) }))[0], 409);
    assert.deepEqual(parseTasks(table(longRows)), [{ id: longId, title: longTitle.trim(), status: 'pending' }]);
    assert.equal(buildProgress(table(longRows, 'implementing')), null);
    const displayId = 'R'.repeat(40);
    assert.deepEqual(buildProgress(table(`| ${displayId} | ${longTitle} | pending |`, 'implementing')), {
      done: 0, total: 1, tasks: [{ id: displayId, title: longTitle.trim().slice(0, 200), status: 'pending' }],
    });
    const progress = buildProgress(table(rows, 'implementing'));
    assert.equal(progress.total, 103); assert.equal(progress.done, 101); assert.equal(progress.tasks, undefined);
    assert.equal(buildProgress(table('| T1 | First | pending |', 'implementing')).tasks[0].status, 'pending');
    await commit(table(rows, 'implementing')); assert.equal((await post())[0], 409);
    await commit(table(rows) + 'x'.repeat(2 * 1024 * 1024)); assert.equal((await post())[0], 409);
    git('rm', 'docs/plans/example/PLAN.md'); git('commit', '-m', 'missing'); assert.equal((await post())[0], 409);
    await fs.mkdir(path.dirname(file), { recursive: true }); await fs.symlink('elsewhere', file); git('add', '.'); git('commit', '-m', 'symlink'); assert.equal((await post())[0], 409); await fs.unlink(file);
    await fs.rename(repo, repo + '-unavailable'); assert.equal((await post())[0], 503); await fs.rename(repo + '-unavailable', repo);
    sub.primary_worktree = other; assert.equal((await post())[0], 503);
    sub.primary_worktree = path.join(root, 'unregistered'); assert.equal((await post())[0], 409);
    // A registered directory inside an enclosing repository must not inherit that repository.
    const nested = path.join(repo, 'nested'); await fs.mkdir(nested); sub.repos.primary.worktree = nested; sub.primary_worktree = nested;
    assert.equal((await post())[0], 503);
    sub.repos.primary.worktree = repo; sub.primary_worktree = repo;
    await commit(table(rows));
    const bin = path.join(root, 'bin'), marker = path.join(root, 'git-count'); await fs.mkdir(bin);
    const realGit = execFileSync('which', ['git']).toString().trim();
    await fs.writeFile(path.join(bin, 'git'), `#!/bin/sh\nif [ "$REPAIR_GIT_MODE" = fail ]; then exit 1; fi\nif [ "$REPAIR_GIT_MODE" = slow ]; then exec sleep 20; fi\nif [ "$REPAIR_GIT_MODE" = race ] && [ "$3" = rev-parse ] && [ "$5" = 'HEAD^{commit}' ]; then\n  if [ -f "$REPAIR_GIT_MARKER" ]; then printf '%040d\\n' 1; exit 0; fi\n  touch "$REPAIR_GIT_MARKER"\nfi\nexec "$REPAIR_REAL_GIT" "$@"\n`, { mode: 0o755 });
    const saved = { ...process.env };
    try {
      process.env.PATH = `${bin}:${saved.PATH}`; process.env.REPAIR_REAL_GIT = realGit; process.env.REPAIR_GIT_MARKER = marker;
      process.env.REPAIR_GIT_MODE = 'fail'; assert.equal((await post())[0], 503);
      process.env.REPAIR_GIT_MODE = 'race'; assert.equal((await post())[0], 503);
      process.env.REPAIR_GIT_MODE = 'slow'; const start = Date.now(); assert.equal((await post())[0], 503); assert.ok(Date.now() - start < 10000);
    } finally {
      process.env.PATH = saved.PATH; delete process.env.REPAIR_REAL_GIT; delete process.env.REPAIR_GIT_MARKER; delete process.env.REPAIR_GIT_MODE;
    }
  } finally { await new Promise(resolve => service.server.close(resolve)); }
});

test('native verifier shares only its exact starter’s revision folder', async () => {
  const root = await makeTemp('comparison-folder-');
  const revision = 'b'.repeat(40), build = { mode: 'comparison', approval_id: 'approval', run_id: 'run' };
  const parent = { role: 'sub-lead', name: 'builder', thread_id: 'thread', transport: 'native', session_instance: 'owner', comparison_build: build };
  const verifier = { role: 'verifier', name: 'verifier', thread_id: 'thread', transport: 'native', session_instance: 'child',
    started_by: parent.name, started_by_instance: parent.session_instance, attempt_id: 'attempt', comparison_build: build,
    comparison_report: { round_id: 'round', revision, slot: 1, slot_count: 1, pass: 1 } };
  const sessionDir = name => path.join(root, 'tmp', name);
  const service = { stateDir: root, sessions: { builder: parent, verifier }, tmpCleanup: { sessionDir },
    config: {}, uploadCredentialPaths: () => [], closingThreads: new Set(), archivingThreads: new Set(), archivedThreads: new Set(),
    withThreadLock: (_, fn) => fn() };
  const { journal } = require('../lib/comparison-runtime').createComparisonRuntime(service, {});
  const folder = path.join(sessionDir('builder'), 'wheelchair-comparisons');
  const files = [path.join(folder, revision, 'good.png'), path.join(folder, 'a'.repeat(40), 'other.png'), path.join(sessionDir('builder'), 'private.png')];
  for (const file of files) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, png);
  }
  const link = path.join(folder, revision, 'link.png');
  await fs.symlink(files[2], link);
  files.push(link);
  const scope = { thread_id: 'thread', local_run_id: 'run', reporter: verifier.name, started_by: parent.name,
    attempt: 'attempt', build, revision, round_id: 'round', slot: 1, pass: 1 };
  const entries = files.map((file, i) => ({ id: String(i), screen: 'Screen', screenshot: { path: file } }));
  await journal.intakeVerifier({ scope, hiddenResultId: 'result', reportText: BEGIN + JSON.stringify({ version: 1, entries }) + END });
  await journal.reconcile();
  assert.deepEqual((await journal.status()).reports[0].entries.map(e => e.state), ['ready', 'unavailable', 'unavailable', 'unavailable']);
});
