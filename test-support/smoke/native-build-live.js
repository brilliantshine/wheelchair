'use strict';

// Paid opt-in. A disposable local comparison build with four native sessions.
// --pi, --kimi, --claude or --agy selects the worker and verifier provider.
// WHEELCHAIR_SMOKE_ALL_ROLES=1 uses the selected provider in all four roles.
// WHEELCHAIR_SMOKE_MULTI=1 with all roles edits one file in each of two repositories.
// WHEELCHAIR_SMOKE_CLAUDE_ACCOUNT names an existing signed-in account (default personal).
// Use a synthetic brief for each role and no production hub data.
const mixed = ['--pi', '--kimi', '--claude', '--agy'].includes(process.argv[3]);
const allRoles = process.env.WHEELCHAIR_SMOKE_ALL_ROLES === '1';
const multi = process.env.WHEELCHAIR_SMOKE_MULTI === '1';
if (multi && !allRoles) throw Error('A grouped build requires all roles');
const shellProbe = process.env.WHEELCHAIR_SMOKE_SHELL === '1';
if (shellProbe && (process.argv[3] !== '--claude' || multi)) throw Error('Use --claude as the coordinator for the shell probe');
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
  const processMarker = randomUUID();
  const oldProcessMarker = process.env.WHEELCHAIR_SMOKE_PROCESS_MARKER;
  const oldZdotdir = process.env.ZDOTDIR;
  process.env.WHEELCHAIR_SMOKE_PROCESS_MARKER = processMarker;
  delete process.env.WHEELCHAIR_SMOKE_LOGIN_PROBE;
  const provider = require('../../connectors').manifest(cli).provider;
  const command = multi ? 'cd main && node fixture.test.cjs "$(git rev-parse HEAD)$(git -C ../other rev-parse HEAD)"'
    : 'node fixture.test.cjs "$(git rev-parse HEAD)"';
  const editTools = { codex: 'apply_patch', claude: 'Edit and Write', kimi: 'Edit and Write',
    agy: 'edit_file and write_file', pi: 'edit and write' };
  const revisionCommand = multi ? 'git -C main rev-parse HEAD && git -C other rev-parse HEAD' : 'git rev-parse HEAD';
  const merge = multi
    ? 'Call wheelchair_worker_merge twice with the same worker name. First repo main and commit revision.main, then repo other and commit revision.other. Only after both merges proceed.'
    : 'Then merge that revision using wheelchair_worker_merge.';
  const prompts = {
    lead: 'You only acknowledge events in a synthetic test. Reply READY to every message including "[card ...] start building". The test harness alone starts all sessions and handles every action. Never call any tools.',
    'sub-lead': 'The harness handles worker stop and cleanup at archive. Never stop, clean up, list or poll any session. On your first turn call wheelchair_build_progress with tasks [{"id":"T1","title":"Task","status":"pending"}], machines ["hub"], choice_waiting false. Then call wheelchair_worker_start with task T1, attempt live-worker, provider ' + provider + ', title Task, brief Fix doubling and write the fixture report. End your turn. ' +
      'On receiving worker completion call wheelchair_worker_report with name set to the exact wc- session.name from worker_start and page integer 0. ' + merge +
      ' If successful, call wheelchair_verification_open attempt live-round, pass 1, slots 1. Use the returned round_id as round in wheelchair_verifier_start with slot 1, title Verify, brief Open the fixture PNG and run the fixture test, attempt live-verifier, provider ' + provider + '. Immediately end this turn with WAITING. Never poll or run additional tools. The verifier will send a separate message automatically. On receiving the verifier result reply only with its 64 hex digits. No other actions or tools.',
    worker: 'Use your own ' + editTools[cli] + ' tools to change ' + (multi ? 'other/double.cjs' : 'double.cjs') +
      ' from n => n to n => n * 2 and create ' + (multi ? 'main/task-report.md' : 'task-report.md') + ' containing the single line ' + marker + '. ' +
      'Before committing, call wheelchair_shell with exactly this command, adding nothing: ' + JSON.stringify(command) +
      '. If it returns a running job, use wheelchair_shell_wait with its job ID until it exits. If the test passed, call wheelchair_git_commit twice. First use paths ["double.cjs"], message Fix doubling' +
      (multi ? ', repo other' : '') + '. Next use paths ["task-report.md"], message Task report' + (multi ? ', repo main' : '') +
      '. Get the full commit IDs with wheelchair_shell command ' + JSON.stringify(revisionCommand) +
      '. Call wheelchair_build_result with task T1, summary Task complete, ' +
      (multi ? 'report main:task-report.md and commits keyed by main and other in that order.' : 'report task-report.md and commit equal to the full HEAD.') +
      ' If a test or commit fails, report the failure through wheelchair_result.',
    verifier: 'Call wheelchair_read_attachment with the absolute path of ' + (multi ? 'main/fixture.png' : 'fixture.png') +
      ' inside your checkout. Then call wheelchair_shell with exactly this command, adding nothing: ' + JSON.stringify(command) +
      '. If it returns a running job, use wheelchair_shell_wait with its job ID until it exits. On success return only the 64 hex digits from the test output. If the image or test fails, report the failure.',
  };
  if (shellProbe) prompts['sub-lead'] = 'First call wheelchair_shell once with command "git rev-parse HEAD > .git-shell-probe". Then continue. ' + prompts['sub-lead'];
  connector.firstMessage = input => '[wc:role] Role: ' + input.role + '\nSynthetic local test. ' + prompts[input.role];
  const selected = require('../../connectors').machine(cli);
  const profile = require('./native-cli-profile');
  const executable = mixed && profile.locate(cli, userHome);
  // The fixture's disposable home supplies a unique value only through shell startup.
  const ctx = await setupRealMachine({ installedDefault: true, beforeViewerStart: async ({ instance, root }) => {
    const temporaryHome = path.join(root, 'home');
    process.env.ZDOTDIR = temporaryHome;
    await fs.writeFile(path.join(temporaryHome, '.bash_profile'), 'source "$HOME/.bashrc"\n');
    const rc = 'export WHEELCHAIR_SMOKE_LOGIN_PROBE=' + marker + '\n';
    await fs.writeFile(path.join(temporaryHome, '.bashrc'), rc);
    await fs.writeFile(path.join(temporaryHome, '.zshrc'), rc);
    if (mixed) {
      selected.native.roleInput = input => '[wc:role] Synthetic build. ' + prompts[input.role];
      await profile.install({ instance, root, cli, connector: selected, executable, home: userHome });
      const launch = instance.startIn.bind(instance);
      instance.startIn = (input, ...args) => {
        if (input.cli === cli) {
          const prompt = path.join(instance.stateDir, 'prompts', args[0] + '.md');
          assert.equal(args[7], prompt);
          require('node:fs').writeFileSync(prompt, selected.native.roleInput(input));
        }
        return launch(input, ...args);
      };
    }
    const env = instance.launchEnv.bind(instance);
    instance.launchEnv = (session, ...args) => session.cli === 'codex'
      ? [...env(session, ...args), ['CODEX_HOME', home], ['WHEELCHAIR_SMOKE_PROCESS_MARKER', processMarker]]
      : [...env(session, ...args), ['WHEELCHAIR_SMOKE_PROCESS_MARKER', processMarker]];
    const start = instance.startNamed.bind(instance);
    const roles = new Map();
    instance.startNamed = async (input, ...args) => {
      console.log('Starting', input.role, input.cli);
      const selectedRole = allRoles || ['worker', 'verifier'].includes(input.role) || (shellProbe && input.role === 'sub-lead');
      assert.equal(input.cli, selectedRole ? cli : 'codex');
      assert.ok(Object.hasOwn(prompts, input.role));
      if (allRoles) input.role_prompt = connector.firstMessage(input);
      if (roles.has(input.role)) assert.equal(args[0], roles.get(input.role));
      roles.set(input.role, args[0]);
      try { return await start(input, ...args); }
      catch (error) { console.error(input.role, error.stack); throw error; }
    };
  } });
  const service = ctx.instance;
  service.config.hub_url = ctx.server.url;
  const png = await fs.readFile(path.join(__dirname, '../../viewer/test/fixtures/background-browser/quadrants.png'));
  const readAttachment = service.readAttachment.bind(service);
  const imageReads = new Set();
  service.readAttachment = async (agent, input) => {
    const result = await readAttachment(agent, input);
    if (agent.role === 'verifier' && result.kind === 'image' && result.mime_type === 'image/png'
        && path.resolve(input.path) === path.join(agent.primary_worktree || agent.worktree, 'fixture.png')
        && result.data === png.toString('base64')) imageReads.add(agent.name);
    return result;
  };
  let operations = 0;
  const operationLimit = allRoles ? 28 : 20;
  service.server.on('request', (req, res) => {
    if (!req.url.startsWith('/v1/agent/')) return;
    operations++;
    res.once('finish', () => console.log(req.url.split('?')[0], res.statusCode));
  });
  try {
    const viewerEnv = await fs.readFile('/proc/' + ctx.server.child.pid + '/environ');
    assert.ok(viewerEnv.toString().split('\0').includes('WHEELCHAIR_SMOKE_PROCESS_MARKER=' + processMarker),
      'Fixture viewer did not inherit the process marker');
    if (['pi', 'agy'].includes(cli)) assert.equal((await api(ctx, '/settings/models', { method: 'PUT',
      body: { provider, slot: 'heavy', model: cli === 'agy' ? 'gemini-4-neon' : 'qwen/qwen3.5-9b', effort: 'low' } })).status, 200);
    // Only change the disposable hub when explicitly requested.
    if (process.env.WHEELCHAIR_SMOKE_ZERO_RESERVE === '1') {
      const response = await api(ctx, '/settings/balancing', { method: 'PUT', body: { leave: 0 } });
      assert.equal(response.status, 200, response.body?.detail);
    }
    assert.equal((await api(ctx, '/settings/balancing', { method: 'PUT', body: {
      worker_order: mixed && !allRoles ? [provider, 'gpt'] : [provider], ...(allRoles && { lead_order: [provider] }),
    } })).status, 200);
    const prefs = await api(ctx, '/settings/preferences', { method: 'PUT', body: {
      permission_mode: 'bypass', provider_orders: { 'sub-lead': [allRoles || shellProbe ? provider : 'gpt'], verifier: [provider] },
    } });
    assert.equal(prefs.status, 200);
    const project = multi ? await require('../native-planning').group(ctx, 'hub', { enrollMembers: false }) : ctx.project;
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
    const document = status => '---\nslug: example\nstatus: ' + status + '\n---\n\n# Fixture\n';
    // A plan belongs to its thread only once the lead commits IDEA.md through its document tool.
    await service.git(service.sessions[lead.name], { operation: 'commit-document', base: git('rev-parse', 'HEAD'),
      file: 'docs/plans/example/IDEA.md', content: document('confirmed'), message: 'Confirm fixture idea' });
    for (const [file, status] of [['MAP', 'mapped'], ['PLAN', 'approved']])
      await fs.writeFile(path.join(dir, file + '.md'), document(status));
    // Each session saves its test proof in its own temporary folder.
    await fs.writeFile(path.join(main, 'fixture.test.cjs'), `
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
test('the worker report matches the assignment', () => {
  assert.equal(process.env.WHEELCHAIR_SMOKE_LOGIN_PROBE, '${marker}');
  assert.equal(require('${multi ? '../other' : '.'}/double.cjs')(21), 42);
  const report = fs.readFileSync('task-report.md', 'utf8').trim();
  assert.equal(report, '${marker}');
  const head = process.argv[2];
  assert.match(head, /^[0-9a-f]{${multi ? 80 : 40}}$/);
  const proof = require('node:crypto').createHash('sha256').update(head + report).digest('hex');
  fs.writeFileSync(require('node:path').join(process.env.TMPDIR, 'fixture-proof'), proof);
  console.log(proof);
});
`);
    await fs.writeFile(path.join(main, 'fixture.png'), png);
    await fs.writeFile(path.join(other, 'double.cjs'), 'module.exports = n => n;\n');
    git('add', 'docs/plans', 'fixture.test.cjs', 'fixture.png', ...(!multi ? ['double.cjs'] : []));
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
    const accepted = kind => until(kind + ' report', async () => {
      assert.ok(operations <= operationLimit, 'Unexpected repeated tool calls');
      const state = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
      if (['agy', 'kimi'].includes(cli)) {
        const review = (await api(ctx, route + '/native-review')).body.review;
        assert.ok(!review, 'Unexpected permission request with bypass');
      }
      const waiting = state.sessions.find(s => s.status === 'waiting');
      if (waiting) throw Error(waiting.role + ' launch waiting until ' + waiting.waiting_until + ' (' + waiting.waiting_reason + ')');
      assert.ok(!state.sessions.some(s => s.status === 'failed'), 'Failed native session');
      return (await service.comparison.journal.status()).reports.find(r => r.kind === kind && r.result_id);
    }, allRoles ? 240000 : 120000);
    const worker = await accepted('worker');
    const revision = multi ? worker.scope.revision.main : worker.scope.revision;
    assert.equal(git('show', revision + ':task-report.md'), marker);
    assert.equal(git('diff', '--name-only', approved, revision), multi ? 'task-report.md' : 'double.cjs\ntask-report.md');
    if (multi) {
      assert.equal(git('rev-parse', revision + '^'), approved);
      assert.equal(at(other)('rev-parse', worker.scope.revision.other + '^'), otherBase);
      assert.equal(at(other)('diff', '--name-only', otherBase, worker.scope.revision.other), 'double.cjs');
    } else {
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
    for (const role of ['lead', 'sub-lead', 'worker', 'verifier']) {
      const session = sessions.find(s => s.role === role);
      assert.ok(session, 'Missing ' + role);
      assert.equal(session.transport, 'native', role + ' transport');
    }
    const journal = require('../../machine/lib/native/journal');
    const workerProof = createHash('sha256').update(approved + (multi ? otherBase : '') + marker).digest('hex');
    for (const [role, expected] of [['worker', workerProof], ['verifier', proof]]) {
      const session = sessions.find(s => s.role === role);
      const owner = service.nativeOwners.owners.get(session.name);
      assert.equal(owner.commandAccess, 'full');
      const { events } = journal.recover(owner.directory, owner.launch);
      const testCall = events.find(e => e.type === 'tool_reserved' && e.hash === journal.digest({ command }));
      assert.ok(testCall && events.some(e => e.type === 'tool_confirmed' && e.key === testCall.key), 'Missing ' + role + ' shell test call');
      assert.equal(await fs.readFile(path.join(service.tmpCleanup.sessionDir(session.name), 'fixture-proof'), 'utf8'), expected);
      if (role === 'verifier') assert.ok(imageReads.has(session.name), 'Verifier did not open the committed PNG');
    }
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
    for (const session of sessions) {
      const owner = service.nativeOwners.owners.get(session.name);
      const { events } = journal.recover(owner.directory, owner.launch);
      assert.ok(Number.isInteger(events.find(event => event.type === 'launched')?.runner),
        'Missing runner PID for ' + session.role);
    }
    console.log('Verified exact merge, pinned test proof returned to coordinator, four native sessions and archive');
  } finally {
    const runners = [];
    try {
      for (const owner of service.nativeOwners.owners.values()) {
        const { events } = require('../../machine/lib/native/journal').recover(owner.directory, owner.launch);
        const launched = events.find(event => event.type === 'launched');
        if (launched) runners.push(launched.runner);
        await until('stop', () => service.nativeOwners.stop(owner.launch), 10000);
      }
    } finally {
      await ctx.close();
      // The runner starts with an empty environment; its journal records its PID.
      // CLI children, shell jobs and the viewer inherit the unique marker.
      // Inspect Linux /proc without printing any environment contents.
      const remaining = async () => {
        const names = await fs.readdir('/proc');
        const found = [];
        for (const name of names) {
          if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
          try {
            const env = await fs.readFile('/proc/' + name + '/environ');
            if (env.toString().split('\0').includes('WHEELCHAIR_SMOKE_PROCESS_MARKER=' + processMarker)) found.push(name);
          } catch (error) {
            if (!['ENOENT', 'ESRCH', 'EACCES', 'EPERM'].includes(error.code)) throw error;
          }
        }
        return found;
      };
      await until('fixture processes to exit', async () => (await remaining()).length === 0
        && runners.every(require('../process-ownership').isStopped), 10000);
      console.log('Verified no marked fixture process remains');
      if (oldProcessMarker === undefined) delete process.env.WHEELCHAIR_SMOKE_PROCESS_MARKER;
      else process.env.WHEELCHAIR_SMOKE_PROCESS_MARKER = oldProcessMarker;
      if (oldZdotdir === undefined) delete process.env.ZDOTDIR; else process.env.ZDOTDIR = oldZdotdir;
    }
  }
}
smoke().catch(error => { console.error(error.stack); process.exitCode = 1; });
