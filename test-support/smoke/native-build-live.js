'use strict';

// Paid opt-in. A disposable local comparison build with four native Codex
// sessions. Use a synthetic brief for each role and no production hub data.
if (process.argv.length !== 3 || process.argv[2] !== '--live') throw Error('Pass --live to spend Codex turns');
require('../../viewer/test/helpers/isolate-models');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
const { setupRealMachine } = require('../../viewer/test/helpers/real-machine');
const { api, machinePost, thread } = require('../../viewer/test/helpers/app');
const connector = require('../../connectors').machine('codex');

async function until(label, read, ms = 120000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const result = await read();
    if (result) return result;
    await delay(400);
  }
  throw Error('Timed out waiting for ' + label);
}

async function smoke() {
  const home = process.env.CODEX_HOME || path.join(process.env.HOME, '.codex');
  process.env.CODEX_HOME = home;
  connector.preflightCommand = () => ({ file: 'codex', args: ['login', 'status'] });
  const marker = randomUUID();
  const prompts = {
    lead: 'Reply only READY to every message. The harness handles approval and starts the coordinator. No tools.',
    'sub-lead': 'On your first turn call wheelchair_build_progress with tasks [{"id":"T1","title":"Task","status":"pending"}], machines ["hub"], choice_waiting false. Then call wheelchair_worker_start with task T1, attempt live-worker, provider gpt, title Task, brief Write the fixture report. End your turn. ' +
      'On receiving worker completion read wheelchair_worker_report page 0 with the worker session name and merge that revision using wheelchair_worker_merge. If successful, call wheelchair_verification_open attempt live-round, pass 1, slots 1. Use the returned round_id as round in wheelchair_verifier_start with slot 1, title Verify, brief Read the fixture report, attempt live-verifier, provider gpt. End your turn. On receiving verification reply only DONE. No other actions or tools.',
    worker: 'Use apply_patch to create only task-report.md containing the single line ' + marker +
      '. Call wheelchair_git_commit with paths ["task-report.md"] and message Task report. Use git rev-parse HEAD to get your full commit. Call wheelchair_build_result with task T1, summary Task complete, report task-report.md and that commit. No other actions.',
    verifier: 'Read task-report.md with cat and reply only with its exact single line. Do not use other tools.',
  };
  connector.firstMessage = input => '[wc:role] Role: ' + input.role + '\nSynthetic local test. ' + prompts[input.role];
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project }) => {
    Object.assign(instance.options, { nativePilotProject: project, nativeRequired: true, nativePilotChildren: true,
      nativePilotBuilds: true, nativePilotWorkerWrites: true, nativePilotBuildMerges: true });
    const env = instance.launchEnv.bind(instance);
    instance.launchEnv = (...args) => [...env(...args), ['CODEX_HOME', home]];
    const start = instance.startNamed.bind(instance);
    const roles = new Map();
    instance.startNamed = async (input, ...args) => {
      console.log('Starting', input.role, input.cli);
      assert.equal(input.cli, 'codex');
      assert.ok(Object.hasOwn(prompts, input.role));
      if (roles.has(input.role)) assert.equal(args[0], roles.get(input.role));
      roles.set(input.role, args[0]);
      try { return await start(input, ...args); }
      catch (error) { console.error(input.role, error.stack); throw error; }
    };
  } });
  const service = ctx.instance;
  service.config.hub_url = ctx.server.url;
  service.server.on('request', (req, res) => {
    if (req.url.startsWith('/v1/agent/')) res.once('finish', () => console.log(req.url.split('?')[0], res.statusCode));
  });
  try {
    const prefs = await api(ctx, '/settings/preferences', { method: 'PUT', body: { provider_orders: { 'sub-lead': ['gpt'], verifier: ['gpt'] } } });
    assert.equal(prefs.status, 200);
    const made = await thread(ctx, { project: ctx.project, cli: 'codex', message: 'Ready' });
    const lead = made.sessions[0];
    assert.equal(lead.transport, 'native');
    const route = '/threads/' + made.id;
    const git = (...args) => execFileSync('git', ['-C', lead.worktree, ...args], { encoding: 'utf8' }).trim();
    const dir = path.join(lead.worktree, 'docs/plans/example');
    await fs.mkdir(dir, { recursive: true });
    for (const [file, status] of [['IDEA', 'confirmed'], ['MAP', 'mapped'], ['PLAN', 'approved']])
      await fs.writeFile(path.join(dir, file + '.md'), '---\nslug: example\nstatus: ' + status + '\n---\n\n# Fixture\n');
    git('add', 'docs/plans');
    git('commit', '-m', 'Approve fixture');
    const posted = await machinePost(ctx, '/machine/cards', { thread_id: made.id, session: lead.name,
      kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
    assert.equal(posted.status, 202);
    const pressed = await api(ctx, route + '/cards/' + posted.body.id + '/press', { method: 'POST', body: { action: 'start-building' } });
    assert.equal(pressed.status, 202);
    const launched = await machinePost(ctx, '/machine/session', { calling_session: lead.name, action: 'start',
      role: 'sub-lead', attempt_id: 'live-build', brief: 'Coordinate the approved fixture.', title: 'Build' });
    assert.equal(launched.status, 200);
    const accepted = kind => until(kind + ' report', async () => {
      const state = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
      assert.ok(!state.sessions.some(s => s.status === 'failed'), 'Failed native session');
      return (await service.comparison.journal.status()).reports.find(r => r.kind === kind && r.result_id);
    });
    const worker = await accepted('worker');
    assert.equal(git('show', worker.scope.revision + ':task-report.md'), marker);
    console.log('Verified committed worker report');
    const verifier = await accepted('verifier');
    assert.equal(git('rev-parse', 'HEAD'), worker.scope.revision);
    assert.deepEqual(verifier.scope.revision, worker.scope.revision);
    await until('hub verification registration', async () => {
      const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
      const registration = saved.comparison_rounds[0]._registrations[0];
      if (registration.state !== 'accepted') return false;
      assert.equal(registration.payload.result_id, verifier.result_id);
      assert.equal(registration.payload.report_text.trim(), marker);
      return true;
    });
    const sessions = Object.values(service.sessions);
    assert.equal(sessions.length, 4);
    assert.ok(sessions.every(s => s.transport === 'native'));
    await until('archive', async () => {
      const archived = await api(ctx, route + '/archive', { method: 'POST', body: {} });
      assert.equal(archived.status, 200);
      return !archived.body.pending;
    });
    console.log('Verified exact merge, pinned verification, four native sessions and archive');
  } finally {
    try {
      for (const owner of service.nativeOwners.owners.values()) await until('stop', () => service.nativeOwners.stop(owner.launch), 10000);
    } finally { await ctx.close(); }
  }
}
smoke().catch(error => { console.error(error.stack); process.exitCode = 1; });
