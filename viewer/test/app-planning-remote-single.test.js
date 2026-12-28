'use strict';
// A remote single-repo thread whose project has no origin plans and approves from its committed
// plan: a real hub server in front of a real MachineService with real git (panes are stand-ins).
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const { setupRealMachine } = require('./helpers/real-machine.js');
const { api, machinePost, thread } = require('./helpers/app.js');

// The hub is a child process; this route calls usage.clearCache on that hub.
async function refreshNativeOptions(context) {
  assert.equal((await api(context, '/harnesses?fresh=1')).status, 200);
}

const slug = 'no-origin';
const doc = (status, extra = '') => `---\nslug: ${slug}\nstatus: ${status}\n---\n\n# Plan\n${extra}`;

async function fixture(t, native = false, multi = false, drafter = 'gpt', leadCli = 'codex', reportProof = false, { fullShell = false, firstIdea = false } = {}) {
  const context = await setupRealMachine({
    machineConfig: firstIdea ? ({ project }) => ({ native_runtime: {
      protocol: 1, projects: [project], additional_clis: ['claude'], documents: '@thread', children: true, planning: true,
    } }) : undefined,
    async beforeViewerStart({ instance, project, root }) {
      if (!native) return;
      require('../../test-support/native-planning')(t, path.join(root, 'bin'));
      if (drafter === 'claude' || leadCli === 'claude') {
        if (!firstIdea) instance.options.nativePilotProviders = ['claude'];
        await require('../../test-support/native-planning').stream(path.join(root, 'bin'));
      }
      if (!firstIdea) Object.assign(instance.options, { nativePilotProject: project, nativeRequired: true, nativePilotDocuments: slug, nativePilotChildren: true, nativePilotPlanning: true });
      if (fullShell && !firstIdea) instance.options.nativeShellProjects = [project];
      if (reportProof) {
        await fs.writeFile(path.join(root, 'bin', 'record-turns'), '');
        return { env: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } };
      }
    },
  });
  t.after(async () => {
    try {
      const owners = context.instance.nativeOwners;
      for (const { launch } of owners.owners.values()) {
        const deadline = Date.now() + 5000;
        while (!await owners.stop(launch)) {
          assert.ok(Date.now() < deadline);
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      }
    } finally { await context.close(); }
  });
  if (native) context.instance.config.hub_url = context.server.url;
  // The same real machine, listed under a second name, is a remote machine to the hub.
  const registry = path.join(context.state, 'machines.json');
  const machines = JSON.parse(await fs.readFile(registry, 'utf8'));
  machines.far = { ...machines.hub, name: 'far' };
  delete machines.hub;
  await fs.writeFile(registry, JSON.stringify(machines));
  if (native) assert.equal((await api(context, '/settings/preferences', { method: 'PUT',
    body: { provider_orders: { 'sub-lead': [drafter] } } })).status, 200);
  const project = multi ? await require('../../test-support/native-planning').group(context, 'far', { enrollMembers: !fullShell && !firstIdea }) : context.project;
  const made = await thread(context, { project, cli: native ? leadCli : 'claude', machine: 'far' });
  if (native) assert.equal(made.sessions?.[0]?.transport, 'native', made.error);
  const f = { context, id: made.id, lead: made.sessions[0].name, worktree: made.sessions[0].worktree };
  if (multi) f.worktree = context.instance.sessions[f.lead].primary_worktree;
  // The lead's checkout exists; now the project has no origin at all.
  f.origin = execFileSync('git', ['-C', context.project, 'remote', 'get-url', 'origin'], { encoding: 'utf8' }).trim();
  if (!multi) execFileSync('git', ['-C', context.project, 'remote', 'remove', 'origin']);
  const git = (...args) => execFileSync('git', ['-C', f.worktree, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  f.git = git;
  const dir = path.join(f.worktree, 'docs', 'plans', slug);
  f.save = async (status, extra) => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'IDEA.md'), `---\nslug: ${slug}\nstatus: confirmed\n---\n\nIdea.\n`);
    await fs.writeFile(path.join(dir, 'MAP.md'), '# Map\n');
    await fs.writeFile(path.join(dir, 'PLAN.md'), doc(status, extra));
    git('add', 'docs/plans'); git('commit', '-m', `plan ${status}`);
    return git('rev-parse', 'HEAD');
  };
  f.delegate = async (input, attempt) => {
    const started = await machinePost(context, '/machine/session', { calling_session: f.lead, action: 'start', role: 'sub-lead', purpose: 'planning', input_commit: input, attempt_id: attempt, brief: 'Draft it.', title: 'Draft' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const name = started.body.session.name;
    const end = Date.now() + 15_000;
    while (context.instance.sessions[name]?.status !== 'ready') {
      assert.ok(Date.now() < end, 'the drafter never reached its pane');
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const stopped = await machinePost(context, '/machine/session', { calling_session: f.lead, action: 'stop', name });
    assert.equal(stopped.status, 200, JSON.stringify(stopped.body));
    return name;
  };
  f.approval = async () => {
    const posted = await machinePost(context, '/machine/cards', { thread_id: f.id, session: f.lead, kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
    assert.equal(posted.status, 202, JSON.stringify(posted.body));
    return posted.body.id;
  };
  f.press = (card) => api(context, `/threads/${f.id}/cards/${card}/press`, { method: 'POST', body: { action: 'start-building' } });
  return f;
}

test('a remote single checkout with no origin plans, and its approval binds to the committed plan', async (t) => {
  const f = await fixture(t);
  assert.equal(execFileSync('git', ['-C', f.context.project, 'remote'], { encoding: 'utf8' }).trim(), '', 'the project has no origin');
  const input = await f.save('planning');
  const name = await f.delegate(input, 'draft');
  assert.equal(f.context.instance.sessions[name].input_commit, input);
  const approved = await f.save('approved');
  const card = await f.approval();
  const stored = JSON.parse(await fs.readFile(path.join(f.context.state, 'threads', `${f.id}.json`), 'utf8'));
  assert.equal(stored.cards.find((item) => item.id === card)._plan_revision, approved);
  const pressed = await f.press(card);
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  assert.equal(pressed.body.queued, true, JSON.stringify(pressed.body));
});

test('round 2 on another machine approves its own plan beside a restored round 1 plan (S2, S4)', async (t) => {
  const f = await fixture(t);
  await f.delegate(await f.save('planning'), 'draft');
  const first = path.join(f.worktree, 'docs', 'plans', 'first', 'PLAN.md');
  await fs.mkdir(path.dirname(first), { recursive: true });
  await fs.writeFile(first, '---\nslug: first\nstatus: approved\n---\n');
  const approved = await f.save('approved');
  const file = path.join(f.context.state, 'threads', `${f.id}.json`);
  const read = async () => JSON.parse(await fs.readFile(file, 'utf8'));
  const saved = await read(), at = saved.created_at;
  saved.slug = null;
  saved.cards.push({ id: 'round-2', kind: 'round', at, created_at: at });
  saved.rounds = [{ n: 1, title: 'First', slug: 'first', started_at: at, ended_at: at, first_card: null, prs: [], tips: {} }];
  saved.round = { n: 2, title: 'Second', card: 'round-2', started_at: at };
  await fs.writeFile(file, JSON.stringify(saved));
  const card = await f.approval();
  const stored = await read();
  assert.equal(stored.slug, slug);
  assert.equal(stored.cards.find((item) => item.id === card)._plan_revision, approved);
});

test('a PLAN change after the approval card on a remote no-origin checkout refuses the press', async (t) => {
  const f = await fixture(t);
  await f.delegate(await f.save('planning'), 'draft');
  await f.save('approved');
  const card = await f.approval();
  await f.save('approved', '\nChanged after the card.\n');
  const pressed = await f.press(card);
  assert.equal(pressed.status, 409, JSON.stringify(pressed.body));
  assert.match(JSON.stringify(pressed.body), /changed after this approval/);
});

const variants = [[false, false], [true, false], [true, true], [true, false, true], [true, true, true],
  [true, false, true, true], [true, true, true, true]];
for (const [native, multi, stream, isolated] of variants) test('a direct approval starts a guarded ' +
  (native ? 'native' : 'terminal') + ' build on the remote machine' + (multi ? ' across repositories' : '') +
  (isolated ? ' with sandbox workers and verifiers' : stream ? ' with a stream coordinator' : ''), { timeout: 60000 }, async t => {
  const f = await fixture(t, native, multi, stream ? 'claude' : 'gpt');
  const revision = session => {
    const head = cwd => execFileSync('git', ['-C', cwd, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    return multi ? Object.fromEntries(['main', 'other'].map(alias => [alias, head(path.join(session.worktree, alias))])) : head(session.worktree);
  };
  if (native) { f.context.instance.options.nativePilotBuilds = true; await refreshNativeOptions(f.context); }
  await f.save(native ? 'ready-for-review' : 'approved');
  const markerPath = name => path.join(f.context.root, 'bin', name);
  if (isolated) {
    f.context.instance.options.nativeShellProjects = [f.context.project];
    await refreshNativeOptions(f.context);
    delete f.context.instance.options.nativePilotMembers;
    await refreshNativeOptions(f.context);
    await fs.writeFile(markerPath('sandbox'), '');
    assert.equal((await api(f.context, '/settings/balancing', { method: 'PUT', body: { worker_order: ['claude'] } })).status, 200);
    assert.equal((await api(f.context, '/settings/preferences', { method: 'PUT',
      body: { provider_orders: { 'sub-lead': ['claude'], verifier: ['claude'] } } })).status, 200);
  }
  const receiptFromTool = async name => {
    const end = Date.now() + 12000;
    while (Date.now() < end) {
      const value = await fs.readFile(markerPath(name), 'utf8').catch(() => '');
      if (value) return JSON.parse(value);
      const refused = await fs.readFile(markerPath('refused'), 'utf8').catch(() => '');
      assert.equal(refused, '');
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    assert.fail('missing ' + name + ' tool receipt');
  };
  if (native) {
    const parent = f.context.instance.sessions[f.lead];
    const secondaryHead = multi && revision(parent).other;
    assert.equal((await api(f.context, '/threads/' + f.id + '/messages', { method: 'POST',
      body: { text: 'document-fixture', client_id: 'edit-plan' } })).status, 202);
    assert.equal((await receiptFromTool('document')).commit, f.git('rev-parse', 'HEAD'));
    assert.match(f.git('show', 'HEAD:docs/plans/no-origin/PLAN.md'), /status: approved/);
    if (multi) {
      assert.equal(revision(parent).other, secondaryHead);
      const original = parent.primary_worktree;
      parent.primary_worktree = parent.repos.other.worktree;
      try {
        await assert.rejects(f.context.instance.git(parent, { operation: 'commit-document',
          file: 'docs/plans/no-origin/PLAN.md', base: secondaryHead, content: 'changed', message: 'wrong' }), /outside assignment/);
      } finally { parent.primary_worktree = original; }
    }
    await fs.writeFile(markerPath('implement-plan'), '');
  }
  if (multi) {
    await fs.writeFile(markerPath('ask-approval'), '');
    assert.equal((await api(f.context, '/threads/' + f.id + '/messages', { method: 'POST',
      body: { text: 'approval-fixture', client_id: 'request-approval' } })).status, 202);
  }
  const card = multi ? (await receiptFromTool('approval')).id : await f.approval();
  assert.ok(card);
  if (native) {
    // Worker checkout creation fetches from the fixture's local bare repository.
    if (!multi) f.git('remote', 'add', 'origin', f.origin);
    f.context.instance.options.nativePilotWorkerWrites = true;
    await refreshNativeOptions(f.context);
    f.context.instance.options.nativePilotBuildMerges = true;
    await refreshNativeOptions(f.context);
  }
  assert.ok(!Object.values(f.context.instance.sessions).some(s => s.role === 'sub-lead'));
  const pressed = await f.press(card);
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  assert.equal(pressed.body.queued, true);
  let builder;
  if (multi) builder = (await receiptFromTool('session_start')).session;
  else {
    const started = await machinePost(f.context, '/machine/session', { calling_session: f.lead, action: 'start',
      role: 'sub-lead', attempt_id: 'direct-build', brief: 'Build the approved plan.', title: 'Build directly' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    builder = started.body.session;
  }
  const stored = JSON.parse(await fs.readFile(path.join(f.context.state, 'threads', `${f.id}.json`), 'utf8'));
  const binding = { run_id: stored.local_run_id, approval_id: card, mode: 'comparison' };
  const session = f.context.instance.sessions[builder.name];
  if (stream) assert.equal(session.cli, 'claude');
  if (native) {
    assert.equal(session.transport, 'native', JSON.stringify([session.role, session.cli, session.started_by, !!session.started_by_instance, session.worktree === f.worktree]));
    const { alive } = require('../../machine/lib/native/build');
    const service = f.context.instance;
    // The builder advances the primary HEAD as its first action. Compare
    // both readers against that receipt before allowing the fixture to merge.
    const implementation = await receiptFromTool('implementation');
    assert.equal(implementation.commit, f.git('rev-parse', 'HEAD'));
    assert.ok(await alive(service, session));
    assert.deepEqual(await service.comparison.heads({ session: session.name, thread_id: f.id,
      local_run_id: binding.run_id, attempt_id: session.attempt_id }), { revision: revision(session) });
    const owner = service.nativeOwners.owners.get(session.name);
    const socket = owner.socket;
    owner.socket += '-disconnected';
    assert.equal(await alive(service, session), false);
    owner.socket = socket;
    const marker = session.comparison_instance;
    session.comparison_instance = 'different';
    assert.equal(await alive(service, session), false);
    assert.deepEqual(await service.stop(session.name), { pending: true, state: 'unknown' });
    session.comparison_instance = marker;
    assert.ok(await alive(service, session));
  }
  assert.deepEqual(session.comparison_build, binding);
  assert.equal(session.comparison_launch, 'started');
  assert.equal(session.status, 'ready');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: f.context.state });
  assert.equal(f.context.instance.version, hub.codeVersion);
  const receipt = await hub.client.startReceipt('far', session);
  assert.equal(receipt.status, 200);
  assert.deepEqual(receipt.body.comparison_build, binding);
  assert.equal(receipt.body.session.status, 'ready');
  if (!native) return;
  const deadline = Date.now() + 15000;
  const result = path.join(f.context.root, 'bin', 'worker-result');
  while (!await fs.stat(result).catch(() => null)) {
    assert.ok(Date.now() < deadline, 'no accepted worker result');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const children = Object.values(f.context.instance.sessions).filter(s => s.attempt_id === 'approved-worker');
  assert.equal(children.length, 1);
  const [child] = children;
  if (isolated) assert.equal(child.cli, 'claude');
  assert.match(f.git('show', 'HEAD:docs/plans/no-origin/PLAN.md'), /status: implementing/);
  assert.equal(child.transport, 'native');
  assert.notEqual(child.worktree, session.worktree);
  await assert.rejects(f.context.instance.removeWorkerWorktree(session, child.name, session.worktree), /exit unconfirmed/);
  const accepted = JSON.parse(await fs.readFile(result, 'utf8'));
  const { reports } = await f.context.instance.comparison.journal.status();
  assert.equal(reports.length, 1);
  assert.ok(accepted.id);
  assert.equal(reports[0].delivery_id, accepted.id);
  assert.equal(reports[0].scope.acceptance_id, child.comparison_report.acceptance_id);
  assert.equal(reports[0].scope.reporter_instance, child.session_instance);
  assert.equal(reports[0].scope.report_path, 'task-report.md');
  assert.deepEqual(reports[0].scope.revision, revision(child));
  if (multi) {
    const { binding } = require('../../machine/lib/native/build');
    const changed = structuredClone(child);
    changed.repos.other.worktree = session.repos.other.worktree;
    assert.notEqual(binding(changed), binding(child));
    assert.equal(f.context.instance.nativeOwners.matches(f.context.instance.nativeOwners.owners.get(child.name), changed), false);
    assert.equal(reports[0].scope.report_alias, 'main');
    assert.notEqual(revision(child).main, revision(session).main);
    assert.equal(revision(child).other, revision(session).other);
  }
  const service = f.context.instance;
  const { NativeOwners } = require('../../machine/lib/native/owners');
  const reconnected = new NativeOwners(service);
  reconnected.load();
  assert.ok(await require('../../machine/lib/native/build').alive({ sessions: service.sessions, nativeOwners: reconnected }, child));
  // Restore the exact pre-ack snapshot, as after losing the machine response.
  const initial = child.native_initial;
  child.comparison_launch = 'starting';
  delete child.native_initial;
  assert.equal(await require('../../machine/lib/native/build').recoverRole(service, child), true);
  assert.deepEqual(child.native_initial, initial);
  assert.equal(child.comparison_launch, 'started');
  assert.equal(await require('../../machine/lib/native/build').recoverRole(service, child), false);
  assert.equal((await service.comparison.journal.status()).reports.length, 1);
  const until = Date.now() + 5000;
  while ((await service.stop(child.name))?.pending) {
    assert.ok(Date.now() < until);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  await assert.rejects(service.authorize({ headers: { 'x-wheelchair-session-token': child.token } }, 'agent'), /session token required/);
  assert.ok(reconnected.confirmedWorkerExit(child));
  assert.equal(reconnected.confirmedWorkerExit({ ...child, session_instance: 'replacement' }), false);

  const marker = name => path.join(f.context.root, 'bin', name);
  const approvedHead = reports[0].scope.revision;
  const merge = { name: child.name, ...(multi ? { repo: 'main', commit: approvedHead.main } : { commit: approvedHead }) };
  const integrate = input => service.git(session, { operation: 'merge-worker', ...merge, ...input });
  await assert.rejects(integrate({ commit: '0'.repeat(40) }), /expected accepted/);
  await assert.rejects(integrate({ repo: 'unknown' }), /invalid repository/);
  service.options.nativePilotBuildMerges = false;
  await refreshNativeOptions(f.context);
  await assert.rejects(integrate({}), /unavailable/);
  service.options.nativePilotBuildMerges = true;
  await refreshNativeOptions(f.context);
  if (multi) execFileSync('git', ['-C', child.repos.main.worktree, '-c', 'user.name=Test', '-c',
    'user.email=test@localhost', 'commit', '--allow-empty', '-m', 'later work']);
  // A polling child can see a file between open and write. Publish each
  // payload only once the entire command is readable.
  const publish = async (key, payload) => {
    await fs.writeFile(marker(key + '.tmp'), payload);
    await fs.rename(marker(key + '.tmp'), marker(key));
  };
  const readReport = extra => service.git(session, { operation: 'read-worker-report', name: child.name, page: 0, ...extra });
  await assert.rejects(readReport({ file: 'PLAN.md' }), /invalid worker report/);
  await assert.rejects(readReport({ page: 1 }), /invalid worker report page/);
  await assert.rejects(readReport({ name: session.name }), /worker checkout unavailable/);
  assert.deepEqual((await readReport({})).revision, approvedHead);
  if (multi) {
    const partial = await integrate({ repo: 'other', commit: approvedHead.other });
    assert.equal(partial.repo, 'other');
    assert.deepEqual(partial.remaining, { main: approvedHead.main });
  }
  await publish('merge-now', 'ready');
  const merged = await receiptFromTool('worker_merge');
  assert.equal(merged.commit, merge.commit);
  assert.deepEqual(revision(session), approvedHead);
  if (multi) {
    assert.equal(merged.repo, 'main');
    assert.deepEqual(merged.remaining, {});
    assert.notDeepEqual(revision(child), approvedHead);
    await assert.rejects(service.git(session, { operation: 'cleanup-worker', name: child.name }), /not fully merged/);
  } else {
    await publish('cleanup-now', child.name);
    assert.equal((await receiptFromTool('worker_cleanup')).ok, true);
  }
  let original;
  const launch = service.start.bind(service);
  t.mock.method(service, 'start', input => {
    if (input.attempt_id === 'approved-verifier') original = structuredClone(input);
    return launch(input);
  });
  await fs.writeFile(marker('verify-now'), '');
  const end = Date.now() + 15000;
  const verifier = () => Object.values(service.sessions).find(s => s.attempt_id === 'approved-verifier');
  while (!await fs.stat(marker('verified')).catch(() => null)) {
    const refused = await fs.readFile(marker('refused'), 'utf8').catch(() => '');
    assert.equal(refused, '');
    assert.ok(Date.now() < end, JSON.stringify([verifier()?.transport, verifier()?.status,
      (await service.comparison.journal.status()).reports.map(r => r.kind)]));
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const v = verifier();
  if (isolated) assert.equal(v.cli, 'claude');
  assert.equal(v.transport, 'native');
  assert.deepEqual(v.comparison_report.revision, revision(session));
  assert.deepEqual(revision(v), v.comparison_report.revision);
  assert.equal(await fs.readFile(marker('verified'), 'utf8'), '1');
  const readThread = () => hub.thread(f.id);
  const stale = await require('../app/sessions').event(hub, {
    type: 'stop', thread_id: f.id, session: v.name, account: v.account,
    pane_generation: v.pane_generation, session_instance: v.session_instance,
    native_outcome: 'completed', receipt_turn_id: 'different-turn',
    delivery_id: 'wrong-turn', 'last-assistant-message': 'wrong report',
  });
  assert.equal(stale.ignored, 'stale native verifier turn');
  const registration = async () => (await readThread()).comparison_rounds[0]._registrations[0];
  while ((await registration()).state !== 'accepted') {
    assert.ok(Date.now() < end, 'verifier report was not registered');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const { payload } = await registration();
  assert.equal(payload.report_text, 'Verified pinned fixture');
  assert.equal(payload.session, v.name);
  const report = (await service.comparison.journal.status()).reports.find(r => r.kind === 'verifier');
  assert.equal(report.result_id, payload.result_id);
  assert.deepEqual(report.scope.revision, v.comparison_report.revision);
  assert.equal(report.scope.slot, 1);
  const saved = await readThread();
  const bound = require('../app/comparison-results').binding(saved, saved.sessions.find(s => s.name === v.name));
  const recovery = { thread_id: f.id, binding: bound };
  assert.equal((await service.comparison.recovery({ action: 'preserve', ...recovery })).state, 'preserved');
  const owner = service.nativeOwners.owners.get(v.name);
  const socket = owner.socket;
  owner.socket += '-unavailable';
  try {
    assert.equal((await service.stopForVerifierRecovery(v.name, recovery)).state, 'pending');
    await service.sweepTmp();
    assert.equal(v.comparison_source_exit_ms, undefined);
    assert.ok((await fs.stat(v.worktree)).isDirectory());
    assert.equal(await service.removeVerifierCheckout(v), false);
  } finally { owner.socket = socket; }
  while ((await service.stopForVerifierRecovery(v.name, recovery)).state === 'pending') {
    assert.ok(Date.now() < end, 'verifier failed to stop');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(service.recoveryStopConfirmed(v, bound));
  await assert.rejects(service.comparison.verifierReport({ ...payload, report_text: 'wrong report' }));
  assert.equal((await service.comparison.verifierReport(payload)).result_id, payload.result_id);
  assert.equal((await service.comparison.journal.status()).reports.filter(r => r.kind === 'verifier').length, 1);
  // Exercise both orders at the machine boundary using the exact saved scope.
  const candidate = n => ({ ...original, name: v.name + '-' + n, token: 'replacement-' + n,
    attempt_id: 'replacement-' + n, dispatch_attempt_id: 'dispatch-' + n,
    comparison_report: { ...original.comparison_report, replaces: v.name }, recovery_replaces: { binding: bound } });
  const retire = input => service.retireIfUnadmitted({ name: input.name, thread_id: f.id, attempt_id: input.dispatch_attempt_id,
    verifier_attempt_id: input.attempt_id, recovery_replaces: input.recovery_replaces });
  const replacementReceipt = input => service.comparisonReceipt(input.name, f.id, 'verifier', input.dispatch_attempt_id, input.token);
  const loser = candidate(2);
  const spawn = service.nativeOwners.start.bind(service.nativeOwners);
  t.mock.method(service.nativeOwners, 'start', async (config, target) => {
    if (config.name === loser.name) assert.equal((await retire(loser)).state, 'retired');
    return spawn(config, target);
  });
  await assert.rejects(service.start(loser), error => {
    assert.equal(error.status, 422);
    assert.equal(error.message, `${require('../../connectors').manifest(v.cli).displayName} stopped while starting on ${require('node:os').hostname()}. Try again. If it repeats, check it in Settings → AI providers.`);
    return true;
  });
  assert.equal(replacementReceipt(loser).state, 'retired');
  const rejected = service.nativeOwners.owners.get(loser.name);
  assert.ok(!service.nativeOwners.saved(rejected).events.some(event => event.type === 'launched'));
  await fs.writeFile(marker('admission-only'), '');
  const winner = candidate(3);
  const admitted = await service.start(winner);
  assert.equal(admitted.transport, 'native');
  assert.equal(replacementReceipt(winner).state, 'started');
  assert.equal((await retire(winner)).state, 'started');
  assert.ok(admitted.session_instance);
  assert.equal((await service.start(winner)).session_instance, admitted.session_instance);
  await assert.rejects(service.start(candidate(4)), /invalid comparison verification replacement/);
  await hub.close();
});

async function seedKeyedScript(t, f, marker) {
  const { createHash, randomUUID } = require('node:crypto');
  const key = randomUUID();
  const digest = createHash('sha256').update(key).digest('hex');
  const { context: ctx } = f;
  const { projectIdentity, writeKeyStore } = require('../../machine/lib/project-keys');
  await writeKeyStore(ctx.machineState, await projectIdentity(ctx.project), { set: { FIXTURE_KEY: key } });
  const dir = path.join(f.worktree, '.wheelchair/tools/demo');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'tool.json'), JSON.stringify({
    name: 'demo', description: 'Check a machine-held fixture key', kind: 'script', inputs: {},
    run: [process.execPath, 'run.js'], keys: ['FIXTURE_KEY'], timeout_seconds: 10,
  }));
  await fs.writeFile(path.join(dir, 'run.js'), `
const { existsSync } = require('node:fs');
const { createHash } = require('node:crypto');
if (createHash('sha256').update(process.env.FIXTURE_KEY || '').digest('hex') !== ${JSON.stringify(digest)}) process.exit(1);
const timer = setInterval(() => {
  if (!existsSync(${JSON.stringify(marker('release-keyed'))})) return;
  clearInterval(timer);
  process.stdout.write('keyed fixture passed');
}, 30);
`);
  f.git('add', '.wheelchair/tools/demo');
  f.git('commit', '-m', 'Seed the keyed script');
  const runner = require('../../machine/lib/native/runner');
  const launch = runner.launch;
  t.mock.method(runner, 'launch', (root, config) => launch(root, config.role === 'worker'
    ? { ...config, initialWaitMs: 100 } : config));
  await fs.writeFile(marker('keyed'), '');
  return key;
}

for (const [multi, replacement] of [[false, false], [true, false], [false, true]]) test(replacement
  ? 'a standalone native replacement continues on the stopped worker checkout and removes it'
  : 'a standalone native build commits, merges, verifies and reports through its sessions' +
      (multi ? ' across repositories' : ''), { timeout: 45000 }, async t => {
  const f = await fixture(t, true, multi, 'claude', 'codex', false, { fullShell: true });
  const { context: ctx } = f;
  const service = ctx.instance;
  Object.assign(service.options, { nativePilotBuilds: true, nativePilotWorkerWrites: true, nativePilotBuildMerges: true });
  await refreshNativeOptions(ctx);
  assert.equal(service.options.nativePilotMembers, undefined);
  await f.save('approved');
  if (!multi) f.git('remote', 'add', 'origin', f.origin);
  const marker = name => path.join(ctx.root, 'bin', name);
  const key = multi || replacement ? null : await seedKeyedScript(t, f, marker);
  const members = multi ? service.sessions[f.lead].repos : { '': { worktree: f.worktree, path: ctx.project } };
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const bases = Object.fromEntries(Object.entries(members).map(([alias, member]) => [alias, {
    build: git(member.worktree, 'rev-parse', 'HEAD'), project: git(member.path, 'rev-parse', 'HEAD'),
  }]));
  const read = name => fs.readFile(marker(name), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const evidence = name => until('missing ' + name, async () => {
    assert.equal(await read('standalone-error'), '');
    assert.equal(await read('refused-why'), '');
    return read(name);
  });
  await fs.writeFile(marker('standalone'), '');
  await fs.writeFile(marker('ask-approval'), '');
  if (replacement) await fs.writeFile(marker('replacement'), '');
  assert.equal((await api(ctx, '/threads/' + f.id + '/messages', { method: 'POST',
    body: { text: 'approval-fixture', client_id: 'request-approval' } })).status, 202);
  const { id: card } = JSON.parse(await evidence('approval'));
  const status = service.status;
  service.status = function (...args) {
    const { comparison_launch, ...legacy } = status.apply(this, args);
    return legacy;
  };
  try {
    const pressed = await f.press(card);
    assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
    assert.equal(pressed.body.queued, true);
  } finally {
    service.status = status;
  }
  const { session: builder } = JSON.parse(await evidence('session_start'));
  assert.equal(service.sessions[builder.name].transport, 'native');
  assert.equal(service.sessions[builder.name].comparison_build.mode, 'standalone');
  const firstWorker = JSON.parse(await evidence('standalone-worker'));
  const worker = replacement ? JSON.parse(await evidence('standalone-replacement')) : firstWorker;
  const verifier = JSON.parse(await evidence('standalone-verifier'));
  const revisions = JSON.parse(await evidence('standalone-merged'));
  assert.equal(service.sessions[worker.name].transport, 'native');
  assert.equal(service.sessions[verifier.name].transport, 'native');
  assert.equal(service.sessions[worker.name].started_by, builder.name);
  assert.equal(service.sessions[verifier.name].started_by, builder.name);
  assert.deepEqual(Object.keys(revisions).sort(), Object.keys(members).sort());
  for (const [alias, member] of Object.entries(members)) {
    const label = alias || 'main';
    assert.equal(git(member.worktree, 'rev-parse', replacement ? 'HEAD~2' : 'HEAD^'), bases[alias].build);
    assert.equal(git(member.worktree, 'rev-parse', 'HEAD'), revisions[alias]);
    assert.equal(git(member.worktree, 'show', 'HEAD:standalone-' + label + '.md'), 'Built in ' + label);
    assert.deepEqual(git(member.worktree, 'diff', '--name-only', bases[alias].build, 'HEAD').split('\n'),
      ['standalone-' + label + '.md', ...(replacement ? ['standalone-partial.md'] : [])]);
    assert.equal(git(member.path, 'rev-parse', 'HEAD'), bases[alias].project);
  }
  assert.equal(service.sessions[worker.name].worktree_removed, true);
  await assert.rejects(fs.stat(service.sessions[worker.name].worktree), { code: 'ENOENT' });
  assert.ok(JSON.parse(await evidence('standalone-verdict-delivered')).startsWith('[wc:from ' + verifier.name + ']'));
  assert.ok((await evidence('standalone-build-delivered')).startsWith('[wc:from ' + builder.name + ']'));
  const { id: resultId } = JSON.parse(await evidence('standalone-worker-result'));
  const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', f.id + '.json'), 'utf8'));
  const result = saved.cards.find(card => card.id === resultId);
  assert.equal(result.task, 'T1');
  if (multi) assert.deepEqual(result.commits, revisions);
  else assert.equal(result.commit, revisions['']);
  assert.ok(JSON.parse(await evidence('standalone-build-result')).id);
  if (replacement) {
    assert.notEqual(worker.name, firstWorker.name);
    const prior = service.sessions[firstWorker.name];
    const successor = service.sessions[worker.name];
    assert.equal(prior.status, 'stopped');
    assert.equal(prior.created_worktree, false);
    assert.equal(prior.worktree, successor.worktree);
    assert.equal(prior.branch, successor.branch);
    const partial = JSON.parse(await evidence('standalone-partial-tip'));
    assert.deepEqual(JSON.parse(await evidence('standalone-replacement-tip')), partial);
    assert.equal(partial.head, f.git('rev-parse', 'HEAD^'));
    assert.equal(f.git('show', 'HEAD:standalone-partial.md'), 'Partial work from the first worker');
  }
  if (key) {
    const output = await evidence('keyed-result');
    const owner = service.nativeOwners.owners.get(worker.name);
    const savedFiles = [service.sessionsPath, path.join(owner.directory, 'owner.json'), path.join(owner.directory, 'events.jsonl')];
    const savedState = await Promise.all(savedFiles.map(file => fs.readFile(file, 'utf8')));
    const initial = await evidence('keyed-initial');
    assert.ok([initial, output, ...savedState].every(value => !value.includes(key)), 'Fixture key escaped the key store or tool process');
    const keyed = JSON.parse(output);
    assert.match(keyed.listing, /demo.*FIXTURE_KEY set/);
    assert.equal(keyed.output, 'keyed fixture passed');
  }
});

for (const multi of [false, true]) test('a native lead saves its first IDEA.md and starts a mapper' +
  (multi ? ' across repositories' : ''), { timeout: 30000 }, async t => {
  const f = await fixture(t, true, multi, 'claude', 'codex', false, { firstIdea: true });
  const { context: ctx } = f;
  const { instance: service } = ctx;
  const lead = service.sessions[f.lead];
  const base = f.git('rev-parse', 'HEAD');
  const file = 'docs/plans/no-origin/IDEA.md';
  const secondary = multi && lead.repos.other.worktree;
  const secondHead = multi && execFileSync('git', ['-C', secondary, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  await assert.rejects(fs.stat(path.join(f.worktree, file)), { code: 'ENOENT' });
  assert.equal(lead.native_plan, '@thread');
  assert.equal(service.options.nativePilotMembers, undefined);
  assert.deepEqual(service.options.nativeShellProjects, [ctx.project]);
  assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT',
    body: { provider_orders: { mapper: ['claude'] } } })).status, 200);
  assert.equal((await api(ctx, '/threads/' + f.id + '/messages', { method: 'POST',
    body: { text: 'first-idea-fixture', client_id: 'write-first-idea' } })).status, 202);
  const marker = name => path.join(ctx.root, 'bin', name);
  const read = name => fs.readFile(marker(name), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const receipt = name => until('missing ' + name, async () => {
    assert.equal(await read('refused-why'), '', await read('refused'));
    assert.equal(await read('first-idea-error'), '');
    return read(name);
  });
  const written = JSON.parse(await receipt('first-idea-written'));
  const { session: mapper } = JSON.parse(await receipt('session_start'));
  const saved = await receipt('first-idea-mapped');
  const helper = service.sessions[mapper.name];
  assert.equal(helper.transport, 'native');
  assert.equal(helper.cli, 'claude');
  assert.equal(helper.started_by, f.lead);
  assert.equal(helper.worktree, lead.worktree);
  assert.equal(helper.native_plan, slug);
  assert.equal(f.git('rev-parse', 'HEAD^'), base);
  assert.equal(written.commit, f.git('rev-parse', 'HEAD'));
  assert.match(f.git('show', 'HEAD:' + file), /First idea from the document tool/);
  assert.equal(saved.trim(), f.git('show', 'HEAD:' + file));
  if (multi) {
    assert.equal(execFileSync('git', ['-C', secondary, 'rev-parse', 'HEAD'], { encoding: 'utf8' }), secondHead);
    await assert.rejects(fs.stat(path.join(secondary, file)), { code: 'ENOENT' });
  }
});

const verdict = 'Verified pinned fixture';

async function until(label, read) {
  const deadline = Date.now() + 10000;
  do {
    const value = await read();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 30));
  } while (Date.now() < deadline);
  assert.fail(label);
}

function reportEvidence(f) {
  const marker = name => path.join(f.context.root, 'bin', name);
  const read = name => fs.readFile(marker(name), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  return {
    read,
    mark: name => fs.writeFile(marker(name), ''),
    turns: async role => (await read('codex-turns')).split('\n').filter(Boolean)
      .map(line => JSON.parse(line)).filter(row => row.role === role),
    session: async name => JSON.parse(await fs.readFile(path.join(f.context.state, 'threads', f.id + '.json'), 'utf8'))
      .sessions.find(session => session.name === name),
  };
}

async function openVerifier(t) {
  const f = await fixture(t, true, false, 'gpt', 'codex', true);
  const evidence = reportEvidence(f);
  f.context.instance.options.nativePilotBuilds = true;
  await refreshNativeOptions(f.context);
  await evidence.mark('hold-builder');
  await f.save('approved');
  f.git('remote', 'add', 'origin', f.origin);
  assert.equal((await f.press(await f.approval())).status, 202);
  const started = await machinePost(f.context, '/machine/session', { calling_session: f.lead, action: 'start',
    role: 'sub-lead', attempt_id: 'direct-build', brief: 'Build the approved plan.', title: 'Build directly' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const name = started.body.session.name;
  const receipt = JSON.parse(await until('sub-lead did not start its verifier', () => evidence.read('verifier-started')));
  assert.equal(f.context.instance.sessions[receipt.session.name]?.transport, 'native');
  const [initial] = await evidence.turns('builder');
  assert.equal(initial.method, 'turn/start');
  await until('the hub did not record the original builder turn as open', async () =>
    (await evidence.session(name))?.active_completion_hold?.turn_id === initial.turnId);
  return { f, evidence, name, turnId: initial.turnId };
}

const withText = (rows, text) => rows.filter(row => row.text?.includes(text));

async function assertOpenSteer(evidence, turnId) {
  await until('verifier report did not arrive by steer', async () =>
    withText(await evidence.turns('builder'), verdict).find(row => row.method === 'turn/steer'));
  const turns = await evidence.turns('builder');
  assert.deepEqual(withText(turns, verdict).map(row => [row.method, row.turnId, row.expectedTurnId]),
    [['turn/steer', turnId, turnId]]);
  assert.ok(!turns.some(row => row.method === 'turn/completed' && row.turnId === turnId));
}

async function builderIdle(evidence, name) {
  await until('the builder did not end its turn and drain its queue', async () => {
    const builder = await evidence.session(name);
    return builder?.turn_ended === true && builder.queue?.length === 0;
  });
}

test('a verifier report joins the original open Codex builder turn exactly once and stays out of chat', { timeout: 30000 }, async t => {
  const { f, evidence, name, turnId } = await openVerifier(t);
  await evidence.mark('release-verifier');
  await until('the scripted verifier did not finish', async () =>
    (await evidence.turns('helper')).some(row => row.method === 'turn/completed'));
  await assertOpenSteer(evidence, turnId);
  await evidence.mark('release-builder');
  await builderIdle(evidence, name);
  const turns = await evidence.turns('builder');
  assert.ok(turns.some(row => row.method === 'turn/completed' && row.turnId === turnId));
  assert.deepEqual(withText(turns, verdict).map(row => row.method), ['turn/steer']);
  const chat = await api(f.context, '/threads/' + f.id + '/chat');
  assert.equal(chat.status, 200);
  assert.ok(!JSON.stringify(chat.body).includes(verdict));
});

// Observe actual HTTP replies and cut exactly one socket at the machine's HTTP boundary.
// For an unsent request, the hub has already written its reservation when this socket opens.
function machineEdge(t, f, name, fault) {
  const service = f.context.instance;
  const handle = service.handle.bind(service);
  const base = '/v1/lead-input/' + encodeURIComponent(name);
  const edge = { submits: [], receipts: [], notices: [] };
  t.mock.method(service, 'handle', async (request, response) => {
    const submit = request.method === 'POST' && request.url === base + '/submit';
    const receipt = request.method === 'GET' && request.url.startsWith(base + '/receipts/');
    const notice = request.method === 'POST' && request.url === base + '/report-notice';
    if (!submit && !receipt && !notice) return handle(request, response);
    const first = submit && edge.submits.length === 0;
    const entry = {};
    (submit ? edge.submits : receipt ? edge.receipts : edge.notices).push(entry);
    if (first && fault === 'request') {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      entry.input = JSON.parse(Buffer.concat(chunks));
      edge.cut = () => response.destroy();
      return;
    }
    const end = response.end.bind(response);
    response.end = (data, ...args) => {
      entry.answer = JSON.parse(data);
      entry.status = response.statusCode;
      if (first && fault === 'response') return response.destroy();
      return end(data, ...args);
    };
    return handle(request, response);
  });
  return edge;
}

test('an id-less helper result nudges the open lead through a real tool reply without steering', { timeout: 30000 }, async t => {
  const f = await fixture(t, true, false, 'claude', 'codex', true);
  const evidence = reportEvidence(f);
  const text = 'pinned-source-report for the lead nudge';
  await f.save('ready-for-review', text);
  assert.equal((await api(f.context, '/settings/preferences', { method: 'PUT',
    body: { provider_orders: { mapper: ['claude'] } } })).status, 200);
  assert.equal((await api(f.context, '/threads/' + f.id + '/messages', { method: 'POST',
    body: { text: 'report-nudge-fixture', client_id: 'open-lead' } })).status, 202);
  const open = await until('the lead did not open its probe turn', async () =>
    withText(await evidence.turns('lead'), 'report-nudge-fixture').find(row => row.method === 'turn/start'));
  await until('the hub did not record the lead turn as open', async () =>
    (await evidence.session(f.lead))?.active_completion_hold?.turn_id === open.turnId);
  const edge = machineEdge(t, f, f.lead);
  const helper = await machinePost(f.context, '/machine/session', { calling_session: f.lead, action: 'start',
    role: 'mapper', attempt_id: 'nudge-mapper', title: 'Map', brief: 'Read the assigned plan.' });
  assert.equal(helper.status, 200, JSON.stringify(helper.body));
  const queued = await until('mapper result did not reach the lead queue', async () =>
    withText((await evidence.session(f.lead)).queue || [], text)[0]);
  assert.equal(queued.id, undefined);
  assert.equal(queued.source, 'result');
  assert.ok(queued._helper_card_id);
  await until('machine did not acknowledge the report notice', () =>
    edge.notices.find(entry => entry.status === 200 && entry.answer?.noted === true));
  await evidence.mark('probe-lead-tool');
  const result = JSON.parse(await until('the lead did not receive its tool reply', () => evidence.read('lead-tool-result')));
  assert.equal(result.success, true);
  assert.match(result.contentItems.map(item => item.text).join('\n'), /\[wc:reply-due\] News from a helper is waiting\./);
  const turns = await evidence.turns('lead');
  assert.ok(!turns.some(row => row.method === 'turn/steer'));
  assert.ok(!turns.some(row => row.method === 'turn/completed' && row.turnId === open.turnId));
  assert.equal(edge.submits.length, 0);
  await evidence.mark('release-lead');
  await until('the lead did not get the queued report after its turn', async () =>
    withText(await evidence.turns('lead'), text).find(row => row.method === 'turn/start'));
});

test('a lost accepted report reply reconciles without a second provider write', { timeout: 30000 }, async t => {
  const { f, evidence, name, turnId } = await openVerifier(t);
  const edge = machineEdge(t, f, name, 'response');
  await evidence.mark('release-verifier');
  await assertOpenSteer(evidence, turnId);
  const lost = await until('machine did not answer the report submit', () => edge.submits[0]?.answer);
  assert.equal(edge.submits[0].status, 200);
  assert.equal(lost.disposition, 'accepted');
  assert.equal(lost.turn_id, turnId);
  await until('hub did not recover the accepted receipt', () => edge.receipts.find(entry =>
    entry.answer?.id === lost.id && entry.answer.disposition === 'accepted'));
  await until('the reconciled report remained queued', async () => (await evidence.session(name)).queue?.length === 0);
  await evidence.mark('release-builder');
  await builderIdle(evidence, name);
  assert.equal(edge.submits.length, 1);
  assert.deepEqual(withText(await evidence.turns('builder'), verdict).map(row => row.method), ['turn/steer']);
});

for (const ended of [false, true]) test(ended
  ? 'a never-sent report gets a new ordinary id after the turn ends and the next message follows'
  : 'a never-sent report retries with the same id in the open turn after a real unrecorded receipt',
{ timeout: 30000 }, async t => {
  const { f, evidence, name, turnId } = await openVerifier(t);
  const edge = machineEdge(t, f, name, 'request');
  await evidence.mark('release-verifier');
  await until('the reserved report never reached the HTTP boundary', () => edge.cut);
  const original = edge.submits[0].input;
  assert.equal(original.intent, 'send_now');
  assert.equal(original.turn_id, turnId);
  assert.ok(original.text.includes(verdict));
  const saved = (await evidence.session(name)).queue.find(entry => entry.submit_id === original.id);
  assert.equal(saved?._lead_input?.id, original.id);
  const next = 'next message after the reserved verdict';
  if (ended) {
    assert.equal((await machinePost(f.context, '/machine/cards', { thread_id: f.id, session: f.lead,
      kind: 'message', to: name, text: next })).status, 202);
    await evidence.mark('release-builder');
    const owners = f.context.instance.nativeOwners;
    const { launch } = owners.owners.get(name);
    await until('the original builder turn did not end on the machine', async () => {
      const state = await owners.inspect(launch);
      return state.process === 'running' && state.turn === null;
    });
  }
  edge.cut();
  const unrecorded = await until('machine did not report the original reservation as unrecorded', () =>
    edge.receipts.find(entry => entry.answer?.id === original.id && entry.answer.recorded === false));
  assert.equal(unrecorded.status, 200);
  assert.equal(unrecorded.answer.disposition, 'pending');
  assert.equal(unrecorded.answer.current_turn_id, ended ? null : turnId);
  const retried = await until('hub did not dispatch the unrecorded report', () => edge.submits[1]?.answer);
  assert.equal(retried.disposition, 'accepted');
  if (ended) {
    assert.notEqual(retried.id, original.id);
    assert.notEqual(retried.turn_id, turnId);
    await until('the next message did not follow the report', async () => withText(await evidence.turns('builder'), next)[0]);
    const delivered = (await evidence.turns('builder')).filter(row => row.text?.includes(verdict) || row.text?.includes(next));
    assert.deepEqual(delivered.map(row => [row.method, row.text.includes(verdict)]), [['turn/start', true], ['turn/start', false]]);
    assert.equal(delivered[0].turnId, retried.turn_id);
  } else {
    assert.equal(retried.id, original.id);
    assert.equal(retried.turn_id, turnId);
    await assertOpenSteer(evidence, turnId);
    assert.equal(withText(await evidence.turns('builder'), verdict)[0].text, original.text);
    await evidence.mark('release-builder');
  }
  await builderIdle(evidence, name);
  assert.equal(edge.submits.length, ended ? 3 : 2);
  assert.equal(withText(await evidence.turns('builder'), verdict).length, 1);
});

test('a missing native verdict requires custody and confirmed exit before a replacement can report', { timeout: 45000 }, async t => {
  const f = await fixture(t, true);
  const service = f.context.instance;
  service.options.nativePilotBuilds = true;
  await refreshNativeOptions(f.context);
  const marker = name => path.join(f.context.root, 'bin', name);
  await fs.writeFile(marker('recover-verifier'), '');
  await f.save('approved');
  assert.equal((await f.press(await f.approval())).status, 202);
  f.git('remote', 'add', 'origin', f.origin);
  const started = await machinePost(f.context, '/machine/session', { calling_session: f.lead, action: 'start',
    role: 'sub-lead', attempt_id: 'recovery-builder', title: 'Build', brief: 'Verify the approved revision' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const find = id => Object.values(service.sessions).find(s => s.attempt_id === id);
  const wait = async (label, read) => {
    const until = Date.now() + 12000;
    while (!await read()) {
      assert.equal(await fs.readFile(marker('refused'), 'utf8').catch(() => ''), '');
      if (Date.now() >= until) {
        const saved = JSON.parse(await fs.readFile(path.join(f.context.state, 'threads', f.id + '.json'), 'utf8'));
        const slot = saved.comparison_rounds.at(-1).slots[0];
        assert.fail(JSON.stringify({label, attempts: Object.values(service.sessions).map(s => [s.attempt_id, s.status, s.transport]),
          sessions: saved.sessions.map(s => [s.attempt_id, s.status, s.live, s.finished, s.queue?.length]),
          recovery: slot._recovery?.state, prior: slot._recovery_history?.map(r => r.state),
          reports: (await service.comparison.journal.status()).reports.map(r => r.scope.attempt),
          stages: await fs.readFile(marker('stages'), 'utf8').catch(() => '') }));
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  };
  const evidence = require('../../machine/lib/native/build').verifierReport;
  const original = () => find('approved-verifier');
  await wait('missing verdict', () => original() && evidence(service, original()).state === 'unresolved');
  const first = original();
  assert.equal((await service.comparison.journal.status()).reports.length, 0);
  // Hold the start response until the new runner's report has reached the
  // hub. It must stay in the machine spool until identity can be checked.
  const start = service.start.bind(service);
  let retained = false;
  t.mock.method(service, 'start', async input => {
    const launched = await start(input);
    if (input.attempt_id === 'recovered-verifier') {
      const replacement = find(input.attempt_id);
      const owner = service.nativeOwners.owners.get(replacement.name);
      await wait('early report', () => evidence(service, replacement).state === 'found');
      await require('../../machine/lib/native/lead').pump(service, owner);
      await service.drainSpool('events');
      const dir = path.join(service.stateDir, 'spool', 'events');
      for (const file of await fs.readdir(dir)) {
        if (!file.endsWith('.json')) continue;
        const event = JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'));
        if (event.delivery_id === evidence(service, replacement).event_id) retained = true;
      }
    }
    return launched;
  });
  await fs.writeFile(marker('reconcile-now'), '');
  await wait('replacement verdict', () => fs.stat(marker('verified')).catch(() => null));
  assert.ok(retained, 'the hub consumed the result before admitting the verifier');
  const next = find('recovered-verifier');
  assert.equal(next.transport, 'native');
  assert.equal(first.status, 'stopped');
  assert.equal(next.comparison_report.replaces, first.name);
  assert.ok(service.recoveryStopConfirmed(first, next.recovery_replaces.binding));
  assert.equal(next.comparison_report.revision, first.comparison_report.revision);
  assert.equal(next.comparison_report.round_id, first.comparison_report.round_id);
  assert.equal(evidence(service, next).text, 'Verified pinned fixture');
  await wait('replacement registration', async () => (await service.comparison.journal.status()).reports.length > 0);
  const reports = (await service.comparison.journal.status()).reports;
  assert.deepEqual(reports.map(r => r.scope.reporter), [next.name]);
  const chat = await api(f.context, '/threads/' + f.id + '/chat');
  assert.equal(chat.status, 200);
  assert.doesNotMatch(JSON.stringify(chat.body), /Verified pinned fixture|wrong report|still checking|verification_recovery|native_initial|_native_verifier_turn/);
});

for (const drafter of ['gpt', 'claude']) for (const multi of [false, true]) test('a native lead on the remote path requests and retrieves one pinned draft via ' + drafter +
  (multi ? ' across repositories' : ''), { timeout: 45000 }, async t => {
  const f = await fixture(t, true, multi, drafter);
  const { instance, machine } = f.context;
  const session = async body => {
    const response = await fetch('http://127.0.0.1:' + machine.port + '/v1/agent/session', {
      method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json',
        'x-wheelchair-session-token': instance.sessions[f.lead].token },
    });
    const value = await response.json();
    assert.equal(response.status, 200, JSON.stringify(value).slice(0, 200));
    return value;
  };
  const input_commit = await f.save('planning');
  const request = { action: 'start', role: 'sub-lead', purpose: 'planning', input_commit, attempt_id: 'native-draft',
    brief: 'Draft it.', title: 'Draft' };
  const route = '/threads/' + f.id;
  const deadline = Date.now() + 20000;
  while (!(await api(f.context, route + '/chat')).body.thread.sessions[0].turn_ended) {
    assert.ok(Date.now() < deadline, 'role initialization');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const sent = await api(f.context, route + '/messages', { method: 'POST',
    body: { text: 'plan-fixture ' + input_commit, client_id: 'plan-native' } });
  assert.equal(sent.status, 202);
  if (drafter === 'claude') {
    const saved = path.join(f.context.state, 'threads', f.id + '.json');
    while (true) {
      const helper = JSON.parse(await fs.readFile(saved, 'utf8')).sessions.find(s => s.purpose === 'planning');
      if (helper?.launch_confirmed) {
        assert.equal(helper.transport, 'native');
        assert.equal(helper.turn_ended, false);
        assert.equal(helper.active_completion_hold.turn_id, instance.sessions[helper.name].native_initial.turn_id);
        assert.equal(helper.active_completion_hold.session_instance, helper.session_instance);
        break;
      }
      assert.ok(Date.now() < deadline, 'planning admission');
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    await fs.writeFile(path.join(f.context.root, 'bin', 'draft-admitted'), '');
  }
  let id;
  do {
    await new Promise(resolve => setTimeout(resolve, 100));
    id = await fs.readFile(path.join(f.context.root, 'bin', 'closed-report'), 'utf8').catch(() => null);
    assert.ok(Date.now() < deadline, JSON.stringify(Object.values(instance.sessions).map(s => [s.role, s.status, s.transport])));
  } while (!id);
  const { session: draft } = await session(request);
  assert.equal(draft.assignment.result_id, id);
  assert.equal(instance.sessions[draft.name].transport, 'native');
  assert.equal(instance.sessions[draft.name].cli, drafter === 'gpt' ? 'codex' : 'claude');
  if (multi) {
    const saved = instance.sessions[draft.name];
    assert.equal(saved.input_members.main, input_commit);
    assert.deepEqual(Object.keys(saved.input_members).sort(), ['main', 'other']);
    for (const [alias, sha] of Object.entries(saved.input_members)) {
      const dir = path.join(saved.worktree, alias);
      const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
      assert.equal(git('rev-parse', 'HEAD'), sha);
      assert.equal(git('branch', '--show-current'), '');
    }
  }
  const result = await session({ action: 'planning-result', id });
  assert.equal(result.report, 'Synthetic draft');
  assert.equal(result.current, false);
});

for (const cli of ['codex', 'claude']) test('a native multi-repository lead restarts in both original checkouts and takes a new turn via ' + cli, { timeout: 45000 }, async t => {
  const f = await fixture(t, true, true, 'gpt', cli);
  const { instance } = f.context;
  const old = instance.sessions[f.lead];
  const route = '/threads/' + f.id;
  const waitLead = async previous => {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const state = (await api(f.context, route + '/chat')).body.thread;
      const lead = state.sessions.find(s => s.role === 'lead' && s.name !== previous && s.live
        && s.transport === 'native' && s.turn_ended && !s.queue?.length && !s.native_turn);
      if (lead) return instance.sessions[lead.name];
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    assert.fail('lead did not settle');
  };
  assert.equal(await waitLead(), old);
  assert.equal(old.cli, cli);
  if (cli === 'codex') {
    const saved = path.join(f.context.state, 'threads', f.id + '.json');
    const readThread = async () => JSON.parse(await fs.readFile(saved, 'utf8'));
    const original = `wc/${f.id}`;
    const named = `wc/real-multi-rename/${f.id}`;
    const branch = repo => execFileSync('git', ['-C', repo.worktree, 'branch', '--show-current'], { encoding: 'utf8' }).trim();
    assert.equal((await readThread()).branch, original);
    for (const repo of Object.values(old.repos)) assert.equal(branch(repo), original);
    const posted = await machinePost(f.context, '/machine/cards', { thread_id: f.id, session: f.lead,
      kind: 'title', title: 'Real multi rename' });
    assert.equal(posted.status, 202, JSON.stringify(posted.body));
    const deadline = Date.now() + 12000;
    while ((await readThread()).branch !== named) {
      assert.ok(Date.now() < deadline, 'rename did not settle');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    for (const repo of Object.values(old.repos)) assert.equal(branch(repo), named);
  }
  for (const [alias, repo] of Object.entries(old.repos))
    await fs.writeFile(path.join(repo.worktree, 'uncommitted'), alias);
  const start = { ...old, name: f.lead + '-retry', project_dir: f.context.project,
    account: { id: old.account }, required_native_protocol: 1, restart_attempt: 'changed-workspace' };
  for (const change of [{ branch: 'wrong' }, { worktree: f.context.root }, { multi_repo: undefined },
    { multi_repo: { ...old.multi_repo, id: 'changed' } }]) {
    await assert.rejects(instance.start({ ...start, ...change }), /native restart workspace changed/);
  }
  const restart = attempt_id => api(f.context, route + '/restart', { method: 'POST',
    body: { expected_lead: f.lead, attempt_id }, timeoutMs: 25000 });
  const members = instance.options.nativePilotMembers;
  instance.options.nativePilotMembers = members.slice(0, 1);
  await refreshNativeOptions(f.context);
  assert.equal((await restart('missing-member')).status, 409);
  assert.equal(old.status, 'ready');
  instance.options.nativePilotMembers = members;
  await refreshNativeOptions(f.context);
  const response = await restart('same-workspace');
  assert.ok([200, 202].includes(response.status), JSON.stringify(response.body).slice(0, 250));
  const replacement = await waitLead(f.lead);
  assert.equal(replacement.cli, cli);
  assert.equal(replacement.worktree, old.worktree);
  assert.equal(replacement.primary_worktree, old.primary_worktree);
  // A later start sends each member's recorded base, so the group stays the same and keeps its bases.
  assert.deepEqual(replacement.multi_repo, { ...old.multi_repo,
    repos: old.multi_repo.repos.map(repo => ({ ...repo, base_branch: repo.default_branch })) });
  assert.deepEqual(replacement.repos, old.repos);
  if (cli === 'codex') {
    const named = `wc/real-multi-rename/${f.id}`;
    assert.equal(replacement.branch, named);
    for (const repo of Object.values(replacement.repos)) {
      assert.equal(repo.branch, named);
      assert.equal(execFileSync('git', ['-C', repo.worktree, 'branch', '--show-current'], { encoding: 'utf8' }).trim(), named);
    }
  }
  for (const [alias, repo] of Object.entries(replacement.repos))
    assert.equal(await fs.readFile(path.join(repo.worktree, 'uncommitted'), 'utf8'), alias);
  const owner = instance.nativeOwners.owners.get(replacement.name);
  const turns = () => require('../../machine/lib/native/journal').recover(owner.directory, owner.launch)
    .events.filter(e => e.type === 'settled').length;
  const before = turns();
  assert.ok(before > 0);
  assert.equal((await api(f.context, route + '/messages', { method: 'POST',
    body: { text: 'after restart', client_id: 'multi-later' } })).status, 202);
  await waitLead(f.lead);
  assert.equal(turns(), before + 1);
});

test('a native lead shares a workspace file and its replacement builder inherits only a registered image', { timeout: 45000 }, async t => {
  const f = await fixture(t, true);
  const { instance, state, root } = f.context;
  const route = '/threads/' + f.id;
  const waitCard = async kind => {
    const until = Date.now() + 12000;
    while (Date.now() < until) {
      const saved = JSON.parse(await fs.readFile(path.join(state, 'threads', f.id + '.json'), 'utf8'));
      const cards = saved.cards.filter(c => c.kind === kind);
      if (cards.length) {
        assert.equal(cards.length, 1);
        return fs.readFile(path.join(instance.stateDir, 'uploads', f.id, cards[0].file));
      }
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    assert.fail('missing ' + kind + ' card');
  };
  assert.equal((await api(f.context, route + '/messages', { method: 'POST',
    body: { text: 'post-file-fixture', client_id: 'workspace-file' } })).status, 202);
  assert.equal(String(await waitCard('file')), 'test\n');
  const marker = path.join(root, 'bin', 'capture-test');
  await fs.writeFile(marker, '');
  instance.options.nativePilotBuilds = true;
  await refreshNativeOptions(f.context);
  await f.save('approved');
  assert.equal((await f.press(await f.approval())).status, 202);
  const session = body => machinePost(f.context, '/machine/session', { calling_session: f.lead, ...body });
  const builder = async attempt_id => {
    const reply = await session({ action: 'start', role: 'sub-lead', attempt_id, title: 'Build', brief: 'Check capture.' });
    assert.equal(reply.status, 200, JSON.stringify(reply.body).slice(0, 200));
    assert.equal(reply.body.session.comparison_capture_grant, undefined);
    const target = instance.sessions[reply.body.session.name];
    assert.equal(target.transport, 'native');
    return target;
  };
  const old = await builder('old-builder');
  const capture = path.join(instance.stateDir, 'screens', 'prior.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=', 'base64');
  await fs.mkdir(path.dirname(capture), { recursive: true });
  await fs.writeFile(capture, png);
  require('../../machine/lib/upload-scope').registerCapture(instance.stateDir, old, capture);
  await fs.writeFile(path.join(root, 'bin', 'stop-builder'), old.name);
  assert.equal((await api(f.context, route + '/messages', { method: 'POST',
    body: { text: 'retire-builder-fixture', client_id: 'stop-builder' } })).status, 202);
  const deadline = Date.now() + 10000;
  const receipt = () => fs.readFile(path.join(root, 'bin', 'stop-receipt'), 'utf8').catch(() => '');
  while (!await receipt()) {
    assert.ok(Date.now() < deadline, 'builder exit pending');
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  assert.ok(!JSON.parse(await receipt()).pending);
  assert.equal(old.status, 'stopped');
  await fs.writeFile(marker, capture);
  const next = await builder('new-builder');
  assert.deepEqual(next.comparison_capture_sources, [{ name: old.name, session_instance: old.session_instance }]);
  assert.deepEqual(await waitCard('image'), png);
  const altered = structuredClone(next);
  altered.comparison_capture_sources[0].session_instance = 'wrong';
  assert.equal(instance.nativeOwners.matches(instance.nativeOwners.owners.get(next.name), altered), false);
  const outside = path.join(root, 'outside.png');
  await fs.writeFile(outside, png);
  await fs.symlink(outside, path.join(next.worktree, 'linked.png'));
  for (const file of [outside, path.join(next.worktree, 'linked.png')])
    await assert.rejects(instance.openCardSource(next, file, true), /source refused/);
  await fs.rename(capture, capture + '.saved');
  await fs.writeFile(capture, png);
  await assert.rejects(instance.openCardSource(next, capture, true), /source refused/);
});


test('strict native pilot refuses an ineligible drafter without opening a terminal', async t => {
  const f = await fixture(t, true);
  const service = f.context.instance;
  const commit = await f.save('planning');
  // Give the hub an explicitly stale grant, so this test still reaches machine admission.
  const status = service.status;
  let priorStarts;
  service.status = function (...args) {
    const current = status.apply(this, args);
    priorStarts ||= structuredClone(current.native_starts);
    return { ...current, native_starts: priorStarts };
  };
  await refreshNativeOptions(f.context);
  service.options.nativePilotPlanning = false;
  try { await refreshNativeOptions(f.context); } finally { service.status = status; }
  const create = t.mock.method(service, 'createWorktree');
  const tmux = t.mock.method(service, 'tmux');
  const launch = t.mock.method(service, 'start');
  const result = await machinePost(f.context, '/machine/session', { calling_session: f.lead, action: 'start',
    role: 'sub-lead', purpose: 'planning', input_commit: commit, attempt_id: 'strict', brief: 'Draft', title: 'Draft' });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const deadline = Date.now() + 8000;
  while (!launch.mock.calls.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 30));
  await assert.rejects(launch.mock.calls[0].result, { status: 409, message: 'required native launch unavailable' });
  Object.assign(service.options, { nativePilotBuilds: true, nativePilotProviders: ['claude'] });
  await refreshNativeOptions(f.context);
  for (let retry = 0; retry < 2; retry++) {
    await assert.rejects(service.startNamed({ role: 'verifier', project_dir: f.context.project,
      cli: 'claude', comparison_build: { mode: 'comparison' } }, 'wc-test-verifier'),
      { status: 409, message: 'required native launch unavailable' });
  }
  assert.equal(create.mock.calls.length, 0);
  assert.ok(!tmux.mock.calls.some(call => call.arguments[0].includes('new-session')));
  assert.ok(!Object.values(service.sessions).some(session => session.role === 'sub-lead'));
});

for (const role of ['reviewer', 'mapper', 'designer']) for (const multi of [false, true])
test('a stream ' + role + ' reports committed evidence to the lead' +
  (multi ? ' across repositories' : ''), async t => {
  const f = await fixture(t, true, multi, 'claude');
  const ctx = f.context;
  assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT',
    body: { provider_orders: { [role]: ['claude'] } } })).status, 200);
  const report = 'pinned-source-report ' + require('node:crypto').randomUUID();
  const base = await f.save('ready-for-review', report);
  const file = path.join(f.worktree, 'docs/plans/no-origin/PLAN.md');
  await fs.writeFile(file, 'uncommitted decoy');
  const started = await machinePost(ctx, '/machine/session', { calling_session: f.lead, action: 'start',
    role, attempt_id: 'read-committed', title: 'Review', brief: 'Read the assigned plan.' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const name = started.body.session.name;
  const deadline = Date.now() + 15000;
  const received = () => fs.readFile(path.join(ctx.root, 'bin', 'review-delivery'), 'utf8').catch(() => '');
  while (!(await received()).includes(report)) {
    assert.ok(Date.now() < deadline, 'missing native review report');
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  const helper = ctx.instance.sessions[name];
  assert.equal(helper.cli, 'claude');
  assert.equal(helper.transport, 'native');
  assert.equal(helper.started_by, f.lead);
  assert.equal((await received()).split(report).length, 2);
  if (role !== 'reviewer') {
    const target = 'docs/plans/no-origin/' + (role === 'mapper' ? 'MAP.md' : 'artifacts/mockup-start.html');
    assert.equal(f.git('rev-parse', 'HEAD^'), base);
    assert.equal(f.git('diff', '--name-only', base, 'HEAD'), target);
    assert.ok(f.git('show', 'HEAD:' + target).includes(report));
  }
  assert.equal(await fs.readFile(file, 'utf8'), 'uncommitted decoy');
});

test('hub refusals reach Codex, MCP and Pi through the machine service', async t => {
  const { spawn } = require('node:child_process');
  const net = require('node:net');
  const http = require('node:http');
  const f = await fixture(t);
  const { context } = f;
  context.instance.config.hub_url = context.server.url;
  const lead = context.instance.sessions[f.lead];
  const identity = { name: 'wc-refusal-lead', instance: 'test', generation: 1 };
  const { Journal } = require('../../machine/lib/native/journal');
  const journalDir = path.join(context.root, 'reason-journal');
  await fs.mkdir(journalDir);
  const journal = new Journal(journalDir, identity);
  t.after(() => journal.close());
  const run = require('../../machine/lib/native/tools').create({ agentTools: 'lead', toolRequestTimeout: 1000, env: {
    WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${context.machine.port}`, WHEELCHAIR_SESSION_TOKEN: lead.token,
  } }, journal, new AbortController().signal);
  const socket = path.join(context.root, 'reason.sock');
  const rpc = net.createServer(peer => require('../../machine/lib/native/runner').lines(peer, async frame => {
    const { id, name, args } = frame.command;
    peer.end(JSON.stringify({ value: await run('turn', id, name, args) }) + '\n');
  }, () => peer.destroy()));
  await new Promise(resolve => rpc.listen(socket, resolve));
  t.after(() => rpc.close());
  const toolFile = path.join(context.root, 'reason-tools.json');
  await fs.writeFile(toolFile, JSON.stringify({ launch: identity, socket, mode: 'lead', key: 'fixture' }));
  const mcp = spawn(process.execPath, [require.resolve('../../machine/lib/native/tool-client'), toolFile], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => mcp.kill());
  const lines = require('node:readline').createInterface({ input: mcp.stdout });
  const waiting = new Map();
  lines.on('line', line => { const item = JSON.parse(line); waiting.get(item.id)?.(item); waiting.delete(item.id); });
  let serial = 1000;
  const mcpCall = (name, args) => new Promise((resolve, reject) => {
    const id = ++serial;
    const timer = setTimeout(() => { waiting.delete(id); reject(Error('MCP tool reply missing')); }, 1000);
    waiting.set(id, value => { clearTimeout(timer); resolve(JSON.parse(value.result.content[0].text)); });
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }) + '\n');
  });
  const previousToolFile = process.env.WHEELCHAIR_TOOL_FILE;
  process.env.WHEELCHAIR_TOOL_FILE = toolFile;
  const registered = new Map();
  try {
    const extension = await import('../../connectors/pi/native-extension.mjs');
    extension.default({ on() {}, registerTool(tool) { registered.set(tool.name, tool); } });
  } finally {
    if (previousToolFile === undefined) delete process.env.WHEELCHAIR_TOOL_FILE;
    else process.env.WHEELCHAIR_TOOL_FILE = previousToolFile;
  }
  const piCall = (name, args) => registered.get(name).execute('pi-' + ++serial, args).then(value => JSON.parse(value.content[0].text));
  const packets = [];
  const codex = require('../../connectors/codex/native')({ model: 'test', cwd: context.root, sandbox: 'read-only', versionString: '0.178.0', agentTools: 'lead' });
  const send = packet => packets.push(packet);
  codex.start(send);
  codex.receive({ id: packets.at(-1).id, result: {} }, send, () => {});
  codex.receive({ id: packets.at(-1).id, result: { thread: { id: 'thread' }, model: 'test' } }, send, () => {});
  codex.receive({ method: 'turn/started', params: { threadId: 'thread', turn: { id: 'turn' } } }, send, () => {});
  const codexCall = async (name, args) => {
    const id = ++serial;
    await codex.receive({ id, method: 'item/tool/call', params: { threadId: 'thread', turnId: 'turn', callId: 'codex-' + id, tool: name, arguments: args } }, send, () => {},
      (_turn, callId, tool, input) => run('turn', callId, tool, input));
    const reply = packets.find(packet => packet.id === id).result;
    assert.equal(reply.success, true);
    return JSON.parse(reply.contentItems[0].text);
  };
  const disposition = { id: 'missing', proof: 'proof', outcome: 'answered', reply: 'Answer.' };
  for (const call of [codexCall, mcpCall, piCall]) {
    assert.deepEqual(await call('wheelchair_disposition', disposition), { ok: false, status: 'refused', reason: 'this lead does not hold that request' });
  }
  const threadFile = path.join(context.state, 'threads', `${f.id}.json`);
  const saved = JSON.parse(await fs.readFile(threadFile, 'utf8'));
  saved.sessions.push({ name: 'wc-existing-sublead', role: 'sub-lead', live: true, status: 'ready', queue: [] });
  await fs.writeFile(threadFile, JSON.stringify(saved));
  const start = { role: 'sub-lead', attempt: 'refused-build', title: 'Build', brief: 'Build it.' };
  for (const call of [codexCall, mcpCall, piCall]) {
    assert.deepEqual(await call('wheelchair_session_start', start), { ok: false, status: 'refused', reason: 'a live sub-lead already exists' });
  }
  let code = 409;
  const fault = http.createServer((_req, res) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'app-error', detail: 'Unmarked private detail' })); });
  await new Promise(resolve => fault.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => fault.close(resolve)));
  context.instance.config.hub_url = `http://127.0.0.1:${fault.address().port}`;
  for (code of [409, 500]) for (const call of [codexCall, mcpCall, piCall]) {
    assert.deepEqual(await call('wheelchair_disposition', disposition), { ok: false, status: 'unknown', reason: 'This may have happened. Check before repeating it.' });
  }
});
