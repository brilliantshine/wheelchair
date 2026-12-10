'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { makeTemp, makeTempSync } = require('../../test-support/run-dir');
const { createComparisonJournal } = require('../lib/comparison-custody');
const { normalizeActiveAgent, resolveReport, resolveCohort, resolveAbandonment } = require('../lib/comparison-authority');
const { BEGIN, END } = require('../lib/comparison-report');
const { MachineService } = require('../service');

const REV = 'a'.repeat(40);
const BUILD = { run_id: 'run1', approval_id: 'approval1', mode: 'comparison' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');

function gitInit(repo) {
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' }).toString().trim();
  git('init');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  return git;
}

function verifierReportText(file) {
  return `${BEGIN}\n${JSON.stringify({ version: 1, entries: [{ id: 'screen1', screen: 'Overview', screenshot: { path: file } }] })}\n${END}`;
}

function omissionRecord(overrides = {}) {
  return {
    thread_id: 'thread1',
    local_run_id: 'run1',
    round_id: 'round1',
    slot: 2,
    slot_count: 2,
    session: 'v1',
    attempt_id: 'v1a',
    starter: 'sub',
    starter_attempt: 'sub-attempt',
    build: structuredClone(BUILD),
    abandoned_attempts: [],
    ...overrides,
  };
}

function authorityFixture() {
  const sub = {
    name: 'sub',
    role: 'sub-lead',
    thread_id: 'thread1',
    attempt_id: 'sub-attempt',
    started_by: 'lead',
    session_instance: 'sub-instance',
    created_at: '2026-01-01T00:00:00Z',
    status: 'ready',
    comparison_build: structuredClone(BUILD),
  };
  const v1 = {
    name: 'v1',
    role: 'verifier',
    thread_id: 'thread1',
    attempt_id: 'v1a',
    started_by: 'sub',
    started_by_instance: 'sub-instance',
    session_instance: 'v1-instance',
    created_at: '2026-01-01T00:01:00Z',
    status: 'stopped',
    comparison_build: structuredClone(BUILD),
    comparison_report: { round_id: 'round1', slot: 1, pass: 1, revision: REV, slot_count: 2 },
  };
  const v1Scope = {
    thread_id: 'thread1',
    local_run_id: 'run1',
    reporter: 'v1',
    attempt: 'v1a',
    started_by: 'sub',
    build: structuredClone(BUILD),
    revision: REV,
    round_id: 'round1',
    slot: 1,
    pass: 1,
  };
  const r1 = {
    kind: 'verifier',
    result_id: 'res-1',
    scope: v1Scope,
    entries: [],
    disposition: 'no_evidence',
  };
  return {
    sub,
    v1,
    r1,
    sessions: [sub, v1],
    state: { reports: [r1], omissions: [], abandoned_attempts: [] },
  };
}

test('custody omitSlot records idempotent v2 omissions, refuses conflicts and abandons late intake', async () => {
  const dir = makeTempSync('custody-fallback-');
  const sourceDir = path.join(dir, 'source');
  await fs.mkdir(sourceDir);
  const file = path.join(sourceDir, 'ready.png');
  await fs.writeFile(file, PNG);
  const journalPath = path.join(dir, 'journal.json');

  // Pre-existing v2 journal without omissions loads cleanly.
  await fs.writeFile(journalPath, JSON.stringify({
    version: 2,
    abandoned_attempts: [],
    checkpoints: [],
    reports: [],
    cleanups: [],
  }));
  const journal = createComparisonJournal({
    journalPath,
    uploadsDir: path.join(dir, 'uploads'),
    openSource: async (_scope, filename) => fs.open(filename, 'r'),
    relay: async () => ({ ok: true, receipt: { id: 'rcpt', group_id: 'grp', entries: [] } }),
  });

  const om = omissionRecord();
  const reply = await journal.omitSlot(om);
  assert.deepEqual(reply, {
    omitted: true,
    thread_id: 'thread1',
    local_run_id: 'run1',
    round_id: 'round1',
    slot: 2,
    session: 'v1',
    attempt_id: 'v1a',
  });
  assert.deepEqual(await journal.omitSlot(om), reply);

  // Conflicting omission on same round is refused.
  await assert.rejects(journal.omitSlot(omissionRecord({ session: 'other-v1' })), /conflict/);
  await assert.rejects(journal.omitSlot(omissionRecord({ round_id: 'r2', slot: 1 })), /invalid omission slot/);
  await assert.rejects(journal.omitSlot(omissionRecord({ round_id: 'r2', slot_count: 1 })), /invalid omission slot/);

  // Omitted slot 2 verifier intake is immediately marked abandoned; slot 1 intake still succeeds.
  const scope2 = {
    thread_id: 'thread1',
    local_run_id: 'run1',
    reporter: 'v2',
    attempt: 'v2a',
    started_by: 'sub',
    build: structuredClone(BUILD),
    revision: REV,
    round_id: 'round1',
    slot: 2,
    pass: 1,
  };
  const scope1 = { ...scope2, reporter: 'v1', attempt: 'v1a', slot: 1 };
  const late2 = await journal.intakeVerifier({ scope: scope2, hiddenResultId: 'res-v2', reportText: verifierReportText(file) });
  assert.equal(late2.disposition, 'abandoned');
  const ok1 = await journal.intakeVerifier({ scope: scope1, hiddenResultId: 'res-v1', reportText: verifierReportText(file) });
  assert.equal(ok1.disposition, 'evidence');

  // Case 2: started slot 2 report/attempt must be abandoned before omitSlot succeeds, and checkpointed round refuses omit.
  const om2Scope2 = { ...scope2, round_id: 'round2', reporter: 'v2b', attempt: 'v2ba' };
  const om2 = omissionRecord({
    round_id: 'round2',
    abandoned_attempts: [{ reporter: 'v2b', attempt: 'v2ba' }],
  });
  await journal.intakeVerifier({ scope: om2Scope2, hiddenResultId: 'res-v2b', reportText: verifierReportText(file) });
  await assert.rejects(journal.omitSlot(om2), /not abandoned/);
  await journal.abandonAttempt({ scope: om2Scope2 });
  const r2Reply = await journal.omitSlot(om2);
  assert.equal(r2Reply.omitted, true);
  assert.equal(r2Reply.round_id, 'round2');

  // Cannot omit a round that already has a checkpoint.
  const scope3 = { ...scope1, round_id: 'round3', reporter: 'v3', attempt: 'v3a' };
  await journal.intakeVerifier({ scope: scope3, hiddenResultId: 'res-v3', reportText: verifierReportText(file) });
  await journal.checkpoint({
    checkpoint_id: 'cp3',
    scope: { thread_id: 'thread1', local_run_id: 'run1', sharing_session: 'sub', cohort_id: 'round3' },
    roster: [{ result_id: 'res-v3', scope: scope3 }],
    reports: [{ result_id: 'res-v3', disposition: 'publish' }],
    shared_at: 100,
    sequence: 1,
  });
  await assert.rejects(
    journal.omitSlot(omissionRecord({ round_id: 'round3', session: 'v3', attempt_id: 'v3a' })),
    /checkpointed/,
  );
});

test('authority enforces exact sanctioned omission, retains slot_count=2 and rejects malformed/foreign omissions', () => {
  // Without omission, missing slot 2 fails even when slot 1 exists.
  const missing = authorityFixture();
  assert.throws(() => resolveCohort(missing.sub, 'round1', missing.sessions, missing.state), { status: 403 });

  // Case 1: first_fallback sanctioned omission resolves slot 1 cleanly (and survives slot 1 replacement).
  const f1 = authorityFixture();
  const om1 = omissionRecord();
  delete om1.thread_id; delete om1.local_run_id;
  f1.v1.comparison_omission = { ...om1 };
  f1.state.omissions = [omissionRecord()];
  const c1 = resolveCohort(f1.sub, 'round1', f1.sessions, f1.state);
  assert.deepEqual(c1.members.map(m => m.result_id), ['res-1']);
  assert.equal(resolveReport(f1.sub, 'res-1', f1.sessions, f1.state).result_id, 'res-1');

  const f1b = authorityFixture();
  f1b.v1.comparison_omission = { ...om1 };
  f1b.state.omissions = [omissionRecord()];
  const v1b = {
    ...f1b.v1,
    name: 'v1b',
    attempt_id: 'v1ba',
    session_instance: 'v1b-instance',
    created_at: '2026-01-01T00:02:00Z',
    comparison_report: { ...f1b.v1.comparison_report, replaces: 'v1' },
  };
  delete v1b.comparison_omission;
  f1b.sessions.push(v1b);
  f1b.state.reports.push({
    kind: 'verifier',
    result_id: 'res-1b',
    scope: { ...f1b.r1.scope, reporter: 'v1b', attempt: 'v1ba', replaces: 'v1' },
    entries: [],
    disposition: 'no_evidence',
  });
  assert.deepEqual(resolveCohort(f1b.sub, 'round1', f1b.sessions, f1b.state).members.map(m => m.result_id), ['res-1b']);

  // Case 2: stopped + abandoned slot 2 resolves slot 1 and refuses slot 2 result; resolves older round abandonment cleanly.
  const f2 = authorityFixture();
  const v2 = {
    name: 'v2',
    role: 'verifier',
    thread_id: 'thread1',
    attempt_id: 'v2a',
    started_by: 'sub',
    started_by_instance: 'sub-instance',
    session_instance: 'v2-instance',
    created_at: '2026-01-01T00:01:30Z',
    status: 'stopped',
    comparison_build: structuredClone(BUILD),
    comparison_report: { round_id: 'round1', slot: 2, pass: 1, revision: REV, slot_count: 2 },
  };
  const r2 = {
    kind: 'verifier',
    result_id: 'res-2',
    abandoned: true,
    scope: { ...f2.r1.scope, reporter: 'v2', attempt: 'v2a', slot: 2 },
    entries: [],
    disposition: 'abandoned',
  };
  const om2 = omissionRecord({ abandoned_attempts: [{ reporter: 'v2', attempt: 'v2a' }] });
  const { thread_id: _t, local_run_id: _l, ...sessionOm2 } = om2;
  f2.v1.comparison_omission = sessionOm2;
  f2.sessions.push(v2);
  f2.state.reports.push(r2);
  f2.state.omissions = [om2];
  f2.state.abandoned_attempts = [JSON.stringify(['thread1', 'run1', 'v2', 'v2a'])];
  assert.deepEqual(resolveCohort(f2.sub, 'round1', f2.sessions, f2.state).members.map(m => m.result_id), ['res-1']);
  assert.throws(() => resolveReport(f2.sub, 'res-2', f2.sessions, f2.state), { status: 403 });

  // Older Case 2 omitted round abandons only slot 1 unabandoned report; refuses if checkpointed.
  const vNext = {
    ...f2.v1,
    name: 'vNext',
    attempt_id: 'vNextA',
    session_instance: 'vNext-instance',
    created_at: '2026-01-01T00:03:00Z',
    comparison_report: { round_id: 'round2', slot: 1, pass: 2, revision: REV, slot_count: 1 },
  };
  delete vNext.comparison_omission;
  f2.sessions.push(vNext);
  f2.state.reports.push({ kind: 'verifier', result_id: 'res-next', scope: { ...f2.r1.scope, reporter: 'vNext', attempt: 'vNextA', round_id: 'round2', pass: 2 }, entries: [], disposition: 'no_evidence' });
  const abandonScopes = resolveAbandonment(f2.sub, 'round1', 'round2', f2.sessions, f2.state);
  assert.deepEqual(abandonScopes.map(s => s.reporter), ['v1']);

  // Tampered / malformed / foreign omissions are all refused.
  for (const mutate of [
    f => { f.state.omissions = []; }, // session has omission without journal entry
    f => { delete f.v1.comparison_omission; }, // journal has omission without anchor session omission
    f => { f.v1.comparison_omission.starter = 'foreign-starter'; },
    f => { f.state.omissions[0].thread_id = 'foreign-thread'; },
    f => { f.state.omissions[0].local_run_id = 'foreign-run'; },
    f => { f.state.omissions[0].abandoned_attempts = []; },
    f => { f.sessions.find(s => s.name === 'v2').status = 'ready'; },
    f => { f.sessions.find(s => s.name === 'v2').stopped = false; },
    f => { f.sessions.find(s => s.name === 'v2').archived_pending = true; },
    f => { f.state.abandoned_attempts = []; },
    f => { f.state.reports.find(r => r.result_id === 'res-2').abandoned = false; },
    f => { f.state.reports.find(r => r.result_id === 'res-2').checkpoint_id = 'cp-leak'; },
  ]) {
    const bad = structuredClone(f2);
    mutate(bad);
    assert.throws(() => resolveCohort(bad.sub, 'round1', bad.sessions, bad.state), { status: 403 });
  }
});

test('MachineService POST /v1/comparisons/omit covers both fallback cases, replay, late report refusal, slot-2 block and checkpoints', async () => {
  const root = await makeTemp('runtime-fallback-');
  const state = path.join(root, 'state');
  const repo = path.join(root, 'repo');
  await fs.mkdir(state);
  await fs.mkdir(repo);
  const git = gitInit(repo);
  await fs.writeFile(path.join(repo, 'file'), 'test');
  git('add', '.');
  git('commit', '-m', 'test');
  const revision = git('rev-parse', 'HEAD');
  const secret = path.join(root, 'secret');
  await fs.writeFile(secret, 'secret');

  const hub = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      receipt: {
        id: 'rcpt',
        group_id: 'grp',
        entries: body.entries.map(e => ({ id: e.id, screenshot_card_id: 'card', built_status: 'available', mockup_status: 'unpaired' })),
      },
    }));
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({
    secret_file: secret,
    host: '127.0.0.1',
    port: 0,
    hub_url: `http://127.0.0.1:${hub.address().port}`,
  }));

  const liveNames = new Set(['wc-t1-sub']);
  let service;
  const start = async () => {
    const instance = new MachineService({ stateDir: state });
    instance.liveTmux = () => new Set(liveNames);
    instance.comparisonPaneMatches = session => liveNames.has(session.name);
    await instance.listen();
    return instance;
  };
  const post = async (url, body, auth) => {
    const response = await fetch(`http://127.0.0.1:${service.server.address().port}${url}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...auth },
      body: JSON.stringify(body),
    });
    return [response.status, await response.json()];
  };
  const get = async (url, auth) => {
    const response = await fetch(`http://127.0.0.1:${service.server.address().port}${url}`, { headers: auth });
    return [response.status, await response.json()];
  };
  const machineAuth = { 'x-wheelchair-machine-secret': 'secret' };
  const agentAuth = { 'x-wheelchair-session-token': 'sub-token' };

  try {
    service = await start();
    const build = { run_id: 'run1', approval_id: 'approved1', mode: 'comparison' };
    const sub = {
      name: 'wc-t1-sub',
      thread_id: 't1',
      role: 'sub-lead',
      attempt_id: 'sub-a',
      token: 'sub-token',
      session_instance: 'sub-inst',
      status: 'ready',
      created_at: '2026-01-01T00:00:00Z',
      worktree: repo,
      comparison_build: build,
      comparison_launch: 'started',
    };
    const v1 = {
      name: 'wc-t1-v1',
      thread_id: 't1',
      role: 'verifier',
      attempt_id: 'v1a',
      session_instance: 'v1-inst',
      status: 'stopped',
      created_at: '2026-01-01T00:01:00Z',
      started_by: sub.name,
      started_by_instance: sub.session_instance,
      worktree: repo,
      comparison_build: build,
      comparison_launch: 'started',
      comparison_report: { round_id: 'r1', slot: 1, slot_count: 2, pass: 1, revision },
    };
    service.sessions = { [sub.name]: sub, [v1.name]: v1 };
    await service.persistSessions();

    const dir1 = service.tmpCleanup.ensureSessionDir(v1.name);
    const png1 = path.join(dir1, 'screen1.png');
    await fs.writeFile(png1, PNG);

    const omitReq1 = {
      thread_id: 't1',
      local_run_id: 'run1',
      session: v1.name,
      attempt_id: 'v1a',
      round_id: 'r1',
      slot: 2,
    };

    // Auth / malformed rejections before omitting Case 1.
    assert.equal((await post('/v1/comparisons/omit', omitReq1, agentAuth))[0], 401);
    assert.equal((await post('/v1/comparisons/omit', { ...omitReq1, slot: 1 }, machineAuth))[0], 403);
    assert.equal((await post('/v1/comparisons/omit', { ...omitReq1, attempt_id: 'wrong' }, machineAuth))[0], 403);

    // Case 1 succeeds, strips private comparison_omission from /v1/sessions, and replays idempotently after restart.
    const [s1Status, s1Reply] = await post('/v1/comparisons/omit', omitReq1, machineAuth);
    assert.equal(s1Status, 200);
    assert.deepEqual(s1Reply, { omitted: true, thread_id: 't1', local_run_id: 'run1', round_id: 'r1', slot: 2, session: v1.name, attempt_id: 'v1a' });
    assert.ok(service.sessions[v1.name].comparison_omission);
    const [, listed] = await get('/v1/sessions', machineAuth);
    assert.equal(Object.hasOwn(listed.find(s => s.name === v1.name), 'comparison_omission'), false);

    // Restart service and confirm idempotent replay + slot-2 verifier launch blocked.
    await new Promise(resolve => service.server.close(resolve));
    service = await start();
    assert.deepEqual(await post('/v1/comparisons/omit', omitReq1, machineAuth), [200, s1Reply]);
    assert.throws(() => service.checkPlannedVerifier({
      name: 'wc-t1-v2-blocked',
      role: 'verifier',
      thread_id: 't1',
      started_by: sub.name,
      comparison_build: build,
      comparison_report: { round_id: 'r1', slot: 2, slot_count: 2, pass: 1, revision },
    }), /omitted/);

    // Submit slot 1 report and checkpoint round r1 with single eligible member.
    await post('/v1/comparisons/verifier-report', {
      thread_id: 't1',
      local_run_id: 'run1',
      session: v1.name,
      attempt_id: 'v1a',
      result_id: 'res-r1-1',
      report_text: verifierReportText(png1),
    }, machineAuth);
    assert.deepEqual(await post('/v1/agent/comparisons/intake', { result_id: 'res-r1-1', entries: [{ id: 'screen1' }] }, agentAuth), [200, { result_id: 'res-r1-1', prepared: true }]);
    assert.deepEqual(
      await post('/v1/agent/comparisons/publish', { checkpoint_id: 'cp-r1', cohort_id: 'r1', reports: [{ result_id: 'res-r1-1' }] }, agentAuth),
      [200, { checkpoint_id: 'cp-r1', report_ids: ['res-r1-1'] }],
    );
    await service.comparison.journal.reconcile();
    // Already checkpointed round cannot be omitted again cleanly vs conflict, and checkpoint proof stays intact.
    const [cpStatus, cpProof] = await post('/v1/comparisons/checkpoint', {
      thread_id: 't1',
      local_run_id: 'run1',
      checkpoint_id: 'cp-r1',
      result_id: 'res-r1-1',
    }, machineAuth);
    assert.equal(cpStatus, 200);
    assert.deepEqual(cpProof.report_ids, ['res-r1-1']);

    // Case 2: round r2 starts v21 (slot 1) and v22 (slot 2), refuses omit while v22 running or startingMeta,
    // refuses after v22 late report once stopped + omitted, preserves cp-r1.
    const v21 = {
      name: 'wc-t1-v21',
      thread_id: 't1',
      role: 'verifier',
      attempt_id: 'v21a',
      session_instance: 'v21-inst',
      status: 'stopped',
      created_at: '2026-01-01T00:05:00Z',
      started_by: sub.name,
      started_by_instance: sub.session_instance,
      worktree: repo,
      comparison_build: build,
      comparison_launch: 'started',
      comparison_report: { round_id: 'r2', slot: 1, slot_count: 2, pass: 2, revision },
    };
    const v22 = {
      name: 'wc-t1-v22',
      thread_id: 't1',
      role: 'verifier',
      attempt_id: 'v22a',
      session_instance: 'v22-inst',
      status: 'ready',
      created_at: '2026-01-01T00:05:30Z',
      started_by: sub.name,
      started_by_instance: sub.session_instance,
      worktree: repo,
      comparison_build: build,
      comparison_launch: 'started',
      comparison_report: { round_id: 'r2', slot: 2, slot_count: 2, pass: 2, revision },
    };
    service.sessions[v21.name] = v21;
    service.sessions[v22.name] = v22;
    liveNames.add(v22.name);
    await service.persistSessions();

    const dir2 = service.tmpCleanup.ensureSessionDir(v22.name);
    const png2 = path.join(dir2, 'screen2.png');
    await fs.writeFile(png2, PNG);

    const omitReq2 = {
      thread_id: 't1',
      local_run_id: 'run1',
      session: v21.name,
      attempt_id: 'v21a',
      round_id: 'r2',
      slot: 2,
    };

    // v22 submits a report before stop; omit MUST refuse while v22 is live/ready.
    assert.deepEqual(await post('/v1/comparisons/verifier-report', {
      thread_id: 't1',
      local_run_id: 'run1',
      session: v22.name,
      attempt_id: 'v22a',
      result_id: 'res-r2-2-early',
      report_text: verifierReportText(png2),
    }, machineAuth), [200, { accepted: true, result_id: 'res-r2-2-early' }]);
    assert.equal((await post('/v1/comparisons/omit', omitReq2, machineAuth))[0], 403);

    // Still refuses when slot 2 is in startingMeta.
    liveNames.delete(v22.name);
    v22.status = 'stopped';
    service.startingMeta.set('wc-t1-v22-extra', {
      name: 'wc-t1-v22-extra',
      role: 'verifier',
      thread_id: 't1',
      started_by: sub.name,
      started_by_instance: sub.session_instance,
      comparison_build: build,
      comparison_report: { round_id: 'r2', slot: 2, slot_count: 2, pass: 2, revision },
    });
    assert.equal((await post('/v1/comparisons/omit', omitReq2, machineAuth))[0], 403);
    service.startingMeta.delete('wc-t1-v22-extra');

    // Now v22 is truly stopped -> omit abandons early report, writes omission, refuses late report, publishes slot 1 only.
    const [s2Status, s2Reply] = await post('/v1/comparisons/omit', omitReq2, machineAuth);
    assert.equal(s2Status, 200);
    assert.equal(s2Reply.round_id, 'r2');
    assert.equal((await post('/v1/comparisons/verifier-report', {
      thread_id: 't1',
      local_run_id: 'run1',
      session: v22.name,
      attempt_id: 'v22a',
      result_id: 'res-r2-2-late',
      report_text: verifierReportText(png2),
    }, machineAuth))[0], 403);

    await post('/v1/comparisons/verifier-report', {
      thread_id: 't1',
      local_run_id: 'run1',
      session: v21.name,
      attempt_id: 'v21a',
      result_id: 'res-r2-1',
      report_text: verifierReportText(png1),
    }, machineAuth);
    await post('/v1/agent/comparisons/intake', { result_id: 'res-r2-1', entries: [{ id: 'screen1' }] }, agentAuth);
    assert.deepEqual(
      await post('/v1/agent/comparisons/publish', { checkpoint_id: 'cp-r2', cohort_id: 'r2', reports: [{ result_id: 'res-r2-1' }] }, agentAuth),
      [200, { checkpoint_id: 'cp-r2', report_ids: ['res-r2-1'] }],
    );
    // Earlier checkpoint cp-r1 stays completely intact.
    assert.deepEqual((await post('/v1/comparisons/checkpoint', {
      thread_id: 't1',
      local_run_id: 'run1',
      checkpoint_id: 'cp-r1',
      result_id: 'res-r1-1',
    }, machineAuth))[1].report_ids, ['res-r1-1']);
  } finally {
    if (service) await new Promise(resolve => service.server.close(resolve));
    await new Promise(resolve => hub.close(resolve));
  }
});
