'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { publicSession } = require('../app/sessions');
const { setupRealMachine } = require('./helpers/real-machine');
const { startServer } = require('./helpers/server');
const { api, machinePost, waitForHubEffect } = require('./helpers/app');
const { binding } = require('../app/comparison-results');
const { orderedEligibleCohort } = require('../app/comparison-fallback');

test('session projection withholds private replacement capture ancestry', () => {
  const session = { name: 'replacement', role: 'sub-lead', comparison_capture_grant: { thread_id: 'secret', predecessors: [{ name: 'private' }] }, comparison_capture_sources: [{ path: '/private' }] };
  assert.deepEqual(publicSession(session), { name: 'replacement', role: 'sub-lead' });
  assert.equal(session.comparison_capture_grant.thread_id, 'secret');
});

test('C2 the original source returns after fresh round and cleanup and settles one private historical receipt', { timeout: 35000 }, async t => {
  const { Hub } = require('../app/hub');
  const { emptyThread } = require('../app/threads');
  const rounds = require('../app/comparison-rounds');
  const report = 'VERDICT: FAIL\nOriginal saved report.';
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ state, instance, project, root }) => {
    const thread = emptyThread({ project, machine: 'hub' });
    const revision = execFileSync('git', ['-C', project, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const build = { mode: 'comparison', run_id: thread.local_run_id, approval_id: 'approval' };
    const lifecycle = { local_run_id: build.run_id, comparison_build: build, created_at: new Date().toISOString(), queue: [] };
    const base = `wc-${thread.id}`;
    const starter = { ...lifecycle, name: base + '-sub-lead', attempt_id: 'original-owner', role: 'sub-lead', live: false, status: 'stopped', session_instance: 'owner-one' };
    const successor = { ...lifecycle, created_at: new Date(Date.parse(lifecycle.created_at) + 1).toISOString(), name: base + '-sub-lead-2', attempt_id: 'fresh-owner', role: 'sub-lead', live: true, status: 'ready', session_instance: 'owner-two', token: 'fixture-owner-secret' };
    const verifier = { ...lifecycle, name: base + '-verifier', attempt_id: 'original-attempt', role: 'verifier', live: false, status: 'stopped', cli: 'codex',
      session_instance: 'original-instance', pane_generation: 1, started_by: starter.name,
      comparison_report: { round_id: 'historical-round', slot: 1, slot_count: 1, pass: 1, revision } };
    thread.comparison_build = build;
    thread.sessions.push(starter, successor, verifier);
    thread.comparison_rounds = [{ id: 'historical-round', starter: starter.name, starter_attempt: starter.attempt_id,
      local_run_id: build.run_id, build, pass: 1, revision, slots: [{ slot: 1, children: [{ name: verifier.name, attempt_id: verifier.attempt_id, started_by: starter.name, machine: 'hub', revision }] }] }];
    const hub = new Hub({ stateDir: state });
    await hub.save(thread);
    const common = { thread_id: thread.id, worktree: project, comparison_launch: 'started' };
    const accountDir = path.join(root, 'codex-fixture');
    const source = path.join(accountDir, 'sessions', '2026', 'rollout-original-source.jsonl');
    await fs.mkdir(path.dirname(source), { recursive: true });
    await fs.writeFile(source, '');
    instance.sessions[starter.name] = { ...starter, ...common, cli: 'claude', comparison_instance: 'owner-one-pane', stopped_at: lifecycle.created_at };
    instance.sessions[successor.name] = { ...successor, ...common, cli: 'claude', comparison_instance: 'owner-two-pane' };
    instance.sessions[verifier.name] = { ...verifier, ...common, comparison_instance: 'old-pane', started_by_instance: starter.session_instance,
      account: 'fixture-account', account_dir: accountDir, source_transcript: source, codex_thread_id: 'original-source', stopped_at: lifecycle.created_at };
    instance.liveTmux = () => new Set([successor.name]);
    instance.comparisonPaneMatches = record => record.name === successor.name && record.comparison_instance === 'owner-two-pane';
    await instance.persistSessions();
    const originalBinding = binding(thread, verifier);
    const snapshot = await fs.stat(source);
    const original = await instance.verifierReports.reserve(instance.sessions[verifier.name], originalBinding, {
      eventId: 'original-completion', rawFile: 'original.json', observedAt: Date.now(), stagedAt: Date.now(),
      source: { accountDir, file: source, sessionId: 'original-source', turnId: 'original-turn', cwd: project,
        baseline: 0, sourceIdentity: { dev: snapshot.dev, ino: snapshot.ino } },
    });
    await instance.verifierReports.prepareExhaustion(original, 'Original source is unavailable.');
    await instance.verifierReports.finishExhaustion(original, async () => {});
    return { thread, starter, successor, verifier, revision, source, original, env: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } };
  } });
  let restarted;
  t.after(async () => { await restarted?.stop(); await ctx.close(); });
  const { thread, starter, successor, verifier, revision, source, original } = ctx.seeded;
  const active = () => restarted ? { ...ctx, server: restarted } : ctx;
  ctx.instance.config.hub_url = ctx.server.url;
  const owner = (action, input = {}) => machinePost(active(), '/machine/session', { action, calling_session: successor.name, ...input });
  const readThread = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${thread.id}.json`), 'utf8'));
  const exact = { verification_round: 'historical-round', verification_slot: 1, attempt: verifier.attempt_id };
  assert.equal((await machinePost(ctx, '/machine/events', original.notice.event)).status, 202);
  assert.equal((await readThread()).sessions.find(item => item.name === verifier.name).turn_ended, undefined);
  const refused = await owner('verification-open', { attempt: 'fresh-round', pass: 2, slots: 1 });
  assert.equal(refused.status, 409, JSON.stringify(refused.body));
  const reconciled = await owner('verification-reconcile', exact);
  assert.equal(reconciled.status, 200, JSON.stringify(reconciled.body));
  assert.equal(reconciled.body.custody.state, 'preserved');
  const opened = await owner('verification-open', { attempt: 'fresh-round', pass: 2, slots: 1 });
  assert.equal(opened.status, 200, JSON.stringify(opened.body));
  const freshId = opened.body.round_id;
  await waitForHubEffect(async () => (await readThread()).comparison_rounds[0]._closed_children?.includes(verifier.name), 'ordinary cleanup of the original attempt');
  assert.equal((await ctx.instance.comparison.journal.status()).abandoned_attempts.length, 1);

  await ctx.server.stop();
  const isolatedHub = new Hub({ stateDir: ctx.state });
  const saved = await isolatedHub.thread(thread.id);
  const caller = saved.sessions.find(item => item.name === successor.name);
  const freshVerifier = { name: `wc-${thread.id}-verifier-2`, attempt_id: 'fresh-attempt', started_by: caller.name, role: 'verifier', cli: 'claude',
    live: false, status: 'stopped', local_run_id: saved.local_run_id, comparison_build: saved.comparison_build,
    comparison_report: { round_id: freshId, slot: 1, slot_count: 1, pass: 2, revision } };
  saved.sessions.push(freshVerifier);
  rounds.bind(saved, caller, { round_id: freshId, slot: 1, name: freshVerifier.name, attempt_id: freshVerifier.attempt_id, machine: 'hub', revision });
  const fresh = saved.comparison_rounds.find(round => round.id === freshId);
  const freshCohort = orderedEligibleCohort(saved, fresh);
  assert.equal(freshCohort.length, 1);
  await isolatedHub.save(saved);
  restarted = await startServer({ stateDir: ctx.state, env: { ...ctx.seeded.env } });
  ctx.instance.config.hub_url = restarted.url;
  assert.equal((await owner('list')).status, 200);
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  const turn = (turn_id, last_agent_message) => row('event_msg', { type: 'task_started', turn_id })
    + row('event_msg', { type: 'task_complete', turn_id, last_agent_message });
  const lookup = ctx.instance.verifierReports.lookup.bind(ctx.instance.verifierReports);
  const observedStates = new Set();
  ctx.instance.verifierReports.lookup = async request => {
    const response = await lookup(request);
    observedStates.add(response.state);
    return response;
  };
  await fs.writeFile(source, row('session_meta', { id: 'original-source', cwd: ctx.project })
    + turn('original-turn', report) + turn('later-turn', 'VERDICT: PASS\nLater unrelated answer.'));
  assert.deepEqual(await lookup({ thread_id: thread.id, session: verifier.name,
    event_id: original.event_id, binding: original.binding }), { state: 'found', text: report });
  const registration = await waitForHubEffect(async () => {
    const registrations = (await readThread()).comparison_rounds[0]._registrations;
    return registrations?.find(item => item.state === 'accepted');
  }, 'historical journal receipt after source restoration', 12000).catch(async error => {
    const saved = await readThread();
    const work = saved._report_lookup_work?.map(({ state, completion, observed_unresolved, reason }) => ({ state, completion, observed_unresolved, reason }));
    const registrations = saved.comparison_rounds[0]._registrations?.map(({ state, historical }) => ({ state, historical }));
    const target = saved.sessions.find(item => item.name === verifier.name);
    throw new Error(`${error.message} ${JSON.stringify({ work, registrations, target: { finished: target?.finished, status: target?.status }, observedStates: [...observedStates] })}`);
  });
  assert.equal(registration.payload.report_text, report);
  assert.equal(registration.payload.history_only, true);
  assert.deepEqual(registration.receipt, { accepted: true, result_id: registration.result_id });
  const journal = await ctx.instance.comparison.journal.status();
  assert.equal(journal.reports.length, 1);
  assert.equal(journal.reports[0].result_id, registration.result_id);
  const done = await readThread();
  assert.equal(done._comparison_results.length, 1);
  assert.equal(done._comparison_results[0].event_id, original.event_id);
  assert.equal(done.comparison_rounds[0]._registrations.length, 1);
  assert.deepEqual(orderedEligibleCohort(done, done.comparison_rounds.find(round => round.id === freshId)), freshCohort);
  for (const name of [starter.name, successor.name]) assert.ok(!(done.sessions.find(item => item.name === name).queue || []).some(item => item.private_comparison_report));
  const status = await owner('list');
  assert.equal(status.status, 200, JSON.stringify(status.body));
  assert.ok(Array.isArray(status.body.verification_recovery), 'The active owner has private recovery status.');
  assert.equal(status.body.verification_recovery.find(item => item.binding.attempt_id === verifier.attempt_id).result_id, registration.result_id);
  const result = { ...exact, result: registration.result_id };
  for (let read = 0; read < 2; read++) assert.deepEqual((await owner('verification-report', result)).body, { result_id: registration.result_id, text: report });
  assert.equal((await owner('verification-report', { ...result, verification_round: freshId })).status, 409);
  const chat = await api(active(), '/threads/' + thread.id + '/chat');
  assert.equal(chat.status, 200);
  assert.doesNotMatch(JSON.stringify(chat.body), /Original saved report|private_comparison_report|_report_lookup_work/);
  assert.ok(!JSON.stringify(chat.body).includes(registration.result_id));
});
