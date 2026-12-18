'use strict';

// Paid opt-in. A disposable local comparison build with four native Codex
// sessions. --pi, --kimi, --claude or --agy selects a coordinator on its own profile.
// WHEELCHAIR_SMOKE_SANDBOX=/usr/bin/bwrap selects a verifier instead.
// Add WHEELCHAIR_SMOKE_WORKER=1 to test a code change by that provider.
// WHEELCHAIR_SMOKE_ALL_ROLES=1 uses the selected provider in all four roles.
// WHEELCHAIR_SMOKE_MULTI=1 with all roles edits one file in each of two repositories.
// Use a synthetic brief for each role and no production hub data.
const mixed = ['--pi', '--kimi', '--claude', '--agy'].includes(process.argv[3]);
const sandbox = process.env.WHEELCHAIR_SMOKE_SANDBOX;
if (sandbox && !mixed) throw Error('Choose a stream or ACP verifier');
const allRoles = process.env.WHEELCHAIR_SMOKE_ALL_ROLES === '1';
const multi = process.env.WHEELCHAIR_SMOKE_MULTI === '1';
if (multi && !allRoles) throw Error('A grouped build requires all roles');
const workerTest = allRoles || process.env.WHEELCHAIR_SMOKE_WORKER === '1';
if (workerTest && !sandbox) throw Error('A worker test requires the local sandbox');
const shellProbe = process.env.WHEELCHAIR_SMOKE_SHELL === '1';
if (shellProbe && (process.argv[3] !== '--claude' || sandbox || multi)) throw Error('Use --claude as the coordinator for the shell probe');
const mixedRole = workerTest ? 'worker' : sandbox ? 'verifier' : 'sub-lead';
const cli = mixed ? process.argv[3].slice(2) : 'codex';
if (process.argv.length !== (mixed ? 4 : 3) || process.argv[2] !== '--live') throw Error('Pass --live to spend Codex turns');
require('../../viewer/test/helpers/isolate-models');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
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
  const userHome = process.env.HOME;
  const home = process.env.CODEX_HOME || path.join(process.env.HOME, '.codex');
  process.env.CODEX_HOME = home;
  connector.preflightCommand = () => ({ file: 'codex', args: ['login', 'status'] });
  const marker = randomUUID();
  const prompts = {
    lead: 'You only acknowledge events in a synthetic test. Reply READY to every message including "[card ...] start building". The test harness alone starts all sessions and handles every action. Never call any tools.',
    'sub-lead': 'The harness handles worker stop and cleanup at archive. Never stop, clean up, list or poll any session. On your first turn call wheelchair_build_progress with tasks [{"id":"T1","title":"Task","status":"pending"}], machines ["hub"], choice_waiting false. Then call wheelchair_worker_start with task T1, attempt live-worker, provider gpt, title Task, brief Write the fixture report. End your turn. ' +
      'On receiving worker completion read wheelchair_worker_report page 0 with name set to the exact wc- session.name from worker_start (not the title, attempt or task ID) and page integer 0. Then merge that revision using wheelchair_worker_merge. If successful, call wheelchair_verification_open attempt live-round, pass 1, slots 1. Use the returned round_id as round in wheelchair_verifier_start with slot 1, title Verify, brief Run the fixture test, attempt live-verifier, provider gpt. Immediately end this turn with WAITING. Never poll or run additional tools. The verifier will send a separate message automatically. On receiving the verifier result reply only with its 64 hex digits. No other actions or tools.',
    worker: 'Use apply_patch to create only task-report.md containing the single line ' + marker +
      '. Call wheelchair_git_commit with paths ["task-report.md"] and message Task report. Use git rev-parse HEAD to get your full commit. Call wheelchair_build_result with task T1, summary Task complete, report task-report.md and that commit. No other actions.',
    verifier: 'Run node fixture.test.cjs "$(git rev-parse HEAD)" in your checkout. If it passes, reply only with the 64 hex digits from the test output. If it fails report the failure. No other commands.',
  };
  if (shellProbe) prompts['sub-lead'] = 'First call wheelchair_shell once with command "git rev-parse HEAD > .git-shell-probe". Then continue. ' + prompts['sub-lead'];
  connector.firstMessage = input => '[wc:role] Role: ' + input.role + '\nSynthetic local test. ' + prompts[input.role];
  const coordinator = require('../../connectors').machine(cli);
  const provider = require('../../connectors').manifest(cli).provider;
  const command = multi ? 'cd main && node fixture.test.cjs "$(git rev-parse HEAD)$(git -C ../other rev-parse HEAD)"'
    : 'node fixture.test.cjs "$(git rev-parse HEAD)"';
  if (workerTest) {
    prompts['sub-lead'] = prompts['sub-lead'].replace('live-worker, provider gpt', 'live-worker, provider ' + provider);
    prompts.worker = 'Use exactly four tool calls in order. First call wheelchair_edit with action write, file double.cjs, '
      + 'content "module.exports = n => n * 2;", message Fix doubling, base set to the starting base from the assignment. '
      + 'Then call wheelchair_edit with action write, file task-report.md, '
      + 'content equal to the exact marker ' + marker + ', message Task report, base equal to the commit returned by the first edit. '
      + 'Then call wheelchair_check with command ' + JSON.stringify(command)
      + '. If code is zero call wheelchair_build_result with task T1, summary Task complete, report task-report.md and commit equal to the returned revision. End your turn.';
  }
  if (multi) {
    prompts['sub-lead'] = prompts['sub-lead'].replace('merge that revision using wheelchair_worker_merge',
      'call wheelchair_worker_merge twice with the same worker name. First repo main and commit revision.main, then repo other and commit revision.other. Only after both merges proceed');
    prompts.worker = prompts.worker.replace('file double.cjs', 'repo other, file double.cjs')
      .replace('starting base', 'other starting base')
      .replace('file task-report.md', 'repo main, file task-report.md')
      .replace('commit returned by the first edit', 'main starting base from the assignment')
      .replace('report task-report.md and commit equal to the returned revision',
        'report main:task-report.md and commits equal to the complete revision object from the check, both main and other');
  }
  if (sandbox && (!workerTest || allRoles)) {
    prompts['sub-lead'] = prompts['sub-lead'].replace('live-verifier, provider gpt', 'live-verifier, provider ' + provider);
    prompts.verifier = 'Call wheelchair_check once with command ' + JSON.stringify(command)
      + '. If code is zero return only the 64 hex digits from the test output. Otherwise report the failure. No other tools.';
  }
  const profile = require('./native-cli-profile');
  const executable = mixed && profile.locate(cli, userHome);
  const machineConfig = ({ project, root }) => ({ native_runtime: {
    ...(shellProbe && { coordinator_shell_projects: [project] }),
    protocol: 1, projects: [project], children: true, builds: true, worker_writes: true, build_merges: true,
    ...(mixed && { additional_clis: [cli], documents: 'example' }),
    ...(sandbox && { sandbox }),
    ...(multi && { planning: true, members: [{ alias: 'main', path: project }, { alias: 'other', path: path.join(root, 'other') }] }),
  } });
  const ctx = await setupRealMachine({ machineConfig, beforeViewerStart: async ({ instance, root, state }) => {
    const registry = path.join(state, 'machines.json');
    const machines = JSON.parse(await fs.readFile(registry, 'utf8'));
    machines.hub.required_native_protocol = 1;
    await fs.writeFile(registry, JSON.stringify(machines));
    if (mixed) {
      coordinator.native.roleInput = input => '[wc:role] Synthetic build. ' + prompts[input.role];
      await profile.install({ instance, root, cli, connector: coordinator, executable, home: userHome });
      const launch = instance.startIn.bind(instance);
      instance.startIn = (input, ...args) => {
        if (input.cli === cli) {
          const prompt = path.join(instance.stateDir, 'prompts', args[0] + '.md');
          assert.equal(args[7], prompt);
          require('node:fs').writeFileSync(prompt, coordinator.native.roleInput(input));
        }
        return launch(input, ...args);
      };
    }
    const env = instance.launchEnv.bind(instance);
    instance.launchEnv = (session, ...args) => session.cli === 'codex'
      ? [...env(session, ...args), ['CODEX_HOME', home]] : env(session, ...args);
    const start = instance.startNamed.bind(instance);
    const roles = new Map();
    instance.startNamed = async (input, ...args) => {
      console.log('Starting', input.role, input.cli);
      assert.equal(input.required_native_protocol, 1);
      assert.equal(input.cli, allRoles || input.role === mixedRole ? cli : 'codex');
      assert.ok(Object.hasOwn(prompts, input.role));
      if (allRoles) input.role_prompt = coordinator.native.roleInput(input);
      if (roles.has(input.role)) assert.equal(args[0], roles.get(input.role));
      roles.set(input.role, args[0]);
      try { return await start(input, ...args); }
      catch (error) { console.error(input.role, error.stack); throw error; }
    };
  } });
  const service = ctx.instance;
  service.config.hub_url = ctx.server.url;
  let operations = 0;
  const operationLimit = allRoles ? 24 : 16;
  service.server.on('request', (req, res) => {
    if (!req.url.startsWith('/v1/agent/')) return;
    operations++;
    res.once('finish', () => console.log(req.url.split('?')[0], res.statusCode));
  });
  try {
    if (['pi', 'agy'].includes(cli)) assert.equal((await api(ctx, '/settings/models', { method: 'PUT',
      body: { provider, slot: 'heavy', model: cli === 'agy' ? 'gemini-4-neon' : 'qwen/qwen3.5-9b', effort: 'low' } })).status, 200);
    // Only change the disposable hub when explicitly requested.
    if (process.env.WHEELCHAIR_SMOKE_ZERO_RESERVE === '1') {
      const response = await api(ctx, '/settings/balancing', { method: 'PUT', body: { leave: 0 } });
      assert.equal(response.status, 200, response.body?.detail);
    }
    if (workerTest) assert.equal((await api(ctx, '/settings/balancing',
      { method: 'PUT', body: { worker_order: allRoles ? [provider] : [provider, 'gpt'], ...(allRoles && { lead_order: [provider] }) } })).status, 200);
    const prefs = await api(ctx, '/settings/preferences', { method: 'PUT', body: { ...(shellProbe && { permission_mode: 'bypass' }), provider_orders: { 'sub-lead': [sandbox && !allRoles ? 'gpt' : provider], verifier: [allRoles || mixedRole === 'verifier' ? provider : 'gpt'] } } });
    assert.equal(prefs.status, 200);
    const project = multi ? await require('../native-planning').group(ctx, 'hub') : ctx.project;
    const made = allRoles ? (await api(ctx, '/threads', { method: 'POST',
      body: { project, cli }, timeoutMs: 65000 })).body
      : await thread(ctx, { project: ctx.project, cli: 'codex', message: 'Ready' });
    assert.ok(made.sessions?.length, made.error);
    const lead = made.sessions[0];
    assert.equal(lead.transport, 'native');
    const route = '/threads/' + made.id;
    const main = multi ? service.sessions[lead.name].primary_worktree : lead.worktree;
    const other = multi ? service.sessions[lead.name].repos.other.worktree : main;
    const at = cwd => (...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
    const git = at(main);
    const dir = path.join(main, 'docs/plans/example');
    await fs.mkdir(dir, { recursive: true });
    for (const [file, status] of [['IDEA', 'confirmed'], ['MAP', 'mapped'], ['PLAN', 'approved']])
      await fs.writeFile(path.join(dir, file + '.md'), '---\nslug: example\nstatus: ' + status + '\n---\n\n# Fixture\n');
    // Run node:test in-process with the revision from the shell. This Linux
    // read-only sandbox refuses Node's child-process pipes with EPERM.
    // The proof depends on the worker revision, unknown until after approval.
    await fs.writeFile(path.join(main, 'fixture.test.cjs'), `
const test = require('node:test');
test('the worker report matches the assignment', () => {
  ${multi ? "require('node:assert/strict').equal(require('../other/double.cjs')(21), 42);" : workerTest ? "require('node:assert/strict').equal(require('./double.cjs')(21), 42);" : ''}
  const report = require('node:fs').readFileSync('task-report.md', 'utf8').trim();
  require('node:assert/strict').equal(report, '${marker}');
  const head = process.argv[2];
  require('node:assert/strict').match(head, /^[0-9a-f]{${multi ? 80 : 40}}$/);
  console.log(require('node:crypto').createHash('sha256').update(head + report).digest('hex'));
});
`);
    if (workerTest) await fs.writeFile(path.join(other, 'double.cjs'), 'module.exports = n => n;');
    git('add', 'docs/plans', 'fixture.test.cjs', ...(workerTest && !multi ? ['double.cjs'] : []));
    git('commit', '-m', 'Approve fixture');
    const approved = git('rev-parse', 'HEAD');
    if (multi) {
      at(other)('config', '--local', 'user.name', 'Fixture');
      at(other)('config', '--local', 'user.email', 'fixture@example.invalid');
      at(other)('add', 'double.cjs');
      at(other)('commit', '-m', 'Prepare second fixture');
    }
    const otherBase = at(other)('rev-parse', 'HEAD');
    const posted = await machinePost(ctx, '/machine/cards', { thread_id: made.id, session: lead.name,
      kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
    assert.equal(posted.status, 202);
    const pressed = await api(ctx, route + '/cards/' + posted.body.id + '/press', { method: 'POST', body: { action: 'start-building' } });
    assert.equal(pressed.status, 202);
    const launched = await api(ctx, '/machine/session', { method: 'POST', secret: ctx.machine.secret, timeoutMs: 65000, body: { calling_session: lead.name, action: 'start',
      role: 'sub-lead', attempt_id: 'live-build', brief: 'Coordinate the approved fixture.', title: 'Build' } });
    assert.equal(launched.status, 200);
    if (shellProbe) {
      const probe = path.join(main, '.git-shell-probe');
      await until('coordinator shell', async () => fs.readFile(probe, 'utf8').catch(() => null));
      assert.equal((await fs.readFile(probe, 'utf8')).trim(), git('rev-parse', 'HEAD'));
      await fs.unlink(probe);
      console.log('Coordinator shell verified');
    }
    const approvals = new Set();
    const decisions = new Map();
    let step = 0;
    const steps = ['build_progress', 'worker_start', 'worker_merge', ...(multi ? ['worker_merge'] : []), 'verification_open', 'verifier_start'];
    const accepted = kind => until(kind + ' report', async () => {
      assert.ok(operations <= operationLimit, 'Unexpected repeated tool calls');
      const state = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
      if (['agy', 'kimi'].includes(cli)) {
        const review = (await api(ctx, route + '/native-review')).body.review;
        if (review && !approvals.has(review.key)) {
          if (allRoles && !review.helper) {
            assert.equal(review.kind, 'tool');
            assert.equal(review.cwd, lead.worktree);
            assert.match(review.command, /^Wheelchair tool wheelchair_(disposition|read_context|ack_context)\(\)$/);
            const count = decisions.get(lead.name) || 0;
            assert.ok(count < 6);
            decisions.set(lead.name, count + 1);
          } else if (sandbox && review.helper !== launched.body.session.name) {
            const helper = service.sessions[review.helper];
            assert.ok(helper && ['worker', 'verifier'].includes(helper.role));
            if (!allRoles) assert.equal(helper.role, mixedRole);
            assert.equal(helper.cli, cli);
            assert.equal(helper.started_by, launched.body.session.name);
            assert.equal(review.kind, 'tool');
            assert.equal(review.cwd, helper.worktree);
            const expected = helper.role === 'worker' ? ['edit', 'edit', 'check', 'build_result'] : ['check'];
            const index = decisions.get(helper.name) || 0;
            assert.ok(index < expected.length, review.command);
            decisions.set(helper.name, index + 1);
            assert.equal(review.command, 'Wheelchair tool wheelchair_' + expected[index] + '()');
          } else {
            assert.ok(!sandbox || allRoles);
            assert.equal(review.helper, launched.body.session.name);
            assert.equal(review.kind, 'tool');
            assert.equal(review.cwd, lead.worktree);
            assert.ok(step < steps.length);
            assert.equal(review.command, 'Wheelchair tool wheelchair_' + steps[step++] + '()');
          }
          const response = await api(ctx, route + '/native-review', { method: 'POST',
            body: { helper: review.helper, key: review.key, decision: 'allow' } });
          assert.ok([200, 202].includes(response.status));
          approvals.add(review.key);
          console.log('Approved', review.command);
        }
      }
      const waiting = state.sessions.find(s => s.status === 'waiting');
      if (waiting) throw Error(waiting.role + ' launch waiting until ' + waiting.waiting_until + ' (' + waiting.waiting_reason + ')');
      assert.ok(!state.sessions.some(s => s.status === 'failed'), 'Failed native session');
      return (await service.comparison.journal.status()).reports.find(r => r.kind === kind && r.result_id);
    }, allRoles ? 240000 : 120000);
    const worker = await accepted('worker');
    const revision = multi ? worker.scope.revision.main : worker.scope.revision;
    assert.equal(git('show', revision + ':task-report.md'), marker);
    assert.equal(git('diff', '--name-only', approved, revision),
      workerTest && !multi ? 'double.cjs\ntask-report.md' : 'task-report.md');
    if (multi) {
      assert.equal(git('rev-parse', revision + '^'), approved);
      assert.equal(at(other)('rev-parse', worker.scope.revision.other + '^'), otherBase);
      assert.equal(at(other)('diff', '--name-only', otherBase, worker.scope.revision.other), 'double.cjs');
    } else if (workerTest) {
      assert.equal(git('rev-parse', worker.scope.revision + '^^'), approved);
      assert.equal(git('diff', '--name-only', approved, worker.scope.revision + '^'), 'double.cjs');
      assert.equal(git('diff', '--name-only', worker.scope.revision + '^', worker.scope.revision), 'task-report.md');
    }
    console.log('Verified committed worker report');
    const verifier = await accepted('verifier');
    assert.equal(git('rev-parse', 'HEAD'), revision);
    if (multi) assert.equal(at(other)('rev-parse', 'HEAD'), worker.scope.revision.other);
    assert.deepEqual(verifier.scope.revision, worker.scope.revision);
    const proof = createHash('sha256').update(revision + (multi ? worker.scope.revision.other : '') + marker).digest('hex');
    await until('hub verification registration', async () => {
      const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
      const registration = saved.comparison_rounds[0]._registrations[0];
      if (registration.state !== 'accepted') return false;
      assert.equal(registration.payload.result_id, verifier.result_id);
      assert.equal(registration.payload.report_text.trim(), proof);
      return true;
    });
    const sessions = Object.values(service.sessions);
    assert.equal(sessions.length, 4);
    assert.ok(sessions.every(s => s.transport === 'native'));
    const owner = service.nativeOwners.owners.get(sessions.find(s => s.role === 'verifier').name);
    const { events } = require('../../machine/lib/native/journal').recover(owner.directory, owner.launch);
    const commands = events.filter(e => e.type === 'command_started');
    if (workerTest) {
      const writer = service.nativeOwners.owners.get(sessions.find(s => s.role === 'worker').name);
      const log = require('../../machine/lib/native/journal').recover(writer.directory, writer.launch);
      assert.equal(log.events.filter(e => e.type === 'tool_confirmed').length, 4);
    }
    if (sandbox && (!workerTest || allRoles)) {
      const call = events.filter(e => e.type === 'tool_reserved');
      assert.equal(call.length, 1);
      assert.ok(events.some(e => e.type === 'tool_confirmed' && e.key === call[0].key));
    } else assert.ok(commands.length && commands.every(c => events.some(e => e.type === 'command_finished'
      && e.turn === c.turn && e.item === c.item && e.seq > c.seq)), 'Missing verifier command evidence');
    const builder = service.nativeOwners.owners.get(launched.body.session.name);
    const digest = createHash('sha256').update(proof).digest('hex');
    await until('coordinator receipt of the verification result', () => {
      assert.ok(operations <= operationLimit, 'Unexpected repeated tool calls');
      const { events } = require('../../machine/lib/native/journal').recover(builder.directory, builder.launch);
      const received = events.find(e => e.type === 'message' && e.digest === digest);
      return received && events.some(e => e.type === 'settled' && e.turn === received.turn && e.status === 'completed');
    });
    await until('lead and coordinator delivery to settle', async () => {
      const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
      return !require('../../viewer/app/lead-input').archiveBlockReason(saved)
        && saved.sessions.filter(s => ['lead', 'sub-lead'].includes(s.role)).every(s => s.turn_ended && !s.queue?.length);
    });
    await until('archive', async () => {
      const archived = await api(ctx, route + '/archive', { method: 'POST', body: {} });
      assert.equal(archived.status, 200, archived.body?.error);
      return !archived.body.pending;
    });
    console.log('Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive');
  } finally {
    try {
      for (const owner of service.nativeOwners.owners.values()) await until('stop', () => service.nativeOwners.stop(owner.launch), 10000);
    } finally { await ctx.close(); }
  }
}
smoke().catch(error => { console.error(error.stack); process.exitCode = 1; });
