#!/usr/bin/env python3
"""T4 test changes. Run from the repository root; every old text must occur exactly once."""
import pathlib


def rep(path, old, new, count=1):
    p = pathlib.Path(path)
    s = p.read_text()
    assert s.count(old) == count, (path, old[:90], s.count(old))
    p.write_text(s.replace(old, new))


def append(path, text):
    p = pathlib.Path(path)
    p.write_text(p.read_text() + text)


F = 'viewer/test/app-round-start.test.js'
s = pathlib.Path(F).read_text()
# A round start now also needs the machine on the hub's version.
assert s.count('{ thread_rounds: 1 }') >= 5
s = s.replace('{ thread_rounds: 1 }', "{ thread_rounds: 1, version: 'v' }").replace("codeVersion: ''", "codeVersion: 'v'")
pathlib.Path(F).write_text(s)
rep(F, r'''  return { thread: async () => t, save''', r'''  return { codeVersion: 'v', thread: async () => t, save''')
rep(F, r'''  const hub = new Hub({ stateDir: f.context.state, codeVersion: 'v' });''',
    r'''  const hub = new Hub({ stateDir: f.context.state, codeVersion: f.context.instance.version });''')
rep(F, r'''async function world(t, { pr = 'MERGED', change = () => {}, stateDir''', r'''async function world(t, { pr = 'MERGED', multiRepo = false, change = () => {}, stateDir''')
rep(F, r'''  await w.open();
  const thread = beforeRound2();''', r'''  await w.open();
  const thread = beforeRound2({ multiRepo });''')

# The real fixture can start on `dev`, and can have the scripted native lead name a base.
rep(F, r'''async function shipped(t, { native = false, state = 'MERGED' } = {}) {''', r'''// A branch beside main, with a commit of its own.
function pushBranch(repo, name) {
  gitIn(repo, 'checkout', '-qb', name);
  require('node:fs').writeFileSync(path.join(repo, `${name}-only`), `${name}\n`);
  gitIn(repo, 'add', '.'); gitIn(repo, 'commit', '-qm', name); gitIn(repo, 'push', '-q', 'origin', name);
  gitIn(repo, 'checkout', '-q', 'main');
}
function nameBaseInLead(bin, base) {
  const fs = require('node:fs'), file = path.join(bin, 'codex'), script = fs.readFileSync(file, 'utf8');
  const call = "title: 'Search filters', work: 'plan'";
  assert.ok(script.includes(call), 'the scripted lead no longer calls the round tool this way');
  fs.writeFileSync(file, script.replace(call, `${call}, base: ${JSON.stringify(base)}`));
}
async function shipped(t, { native = false, state = 'MERGED', dev = false, on = 'main', leadBase } = {}) {''')
rep(F, r'''    if (!native) return;
    require('../../test-support/native-planning')(t, path.join(root, 'bin'));
''', r'''    if (dev) pushBranch(project, 'dev');
    if (!native) return;
    require('../../test-support/native-planning')(t, path.join(root, 'bin'));
    if (leadBase) nameBaseInLead(path.join(root, 'bin'), leadBase);
''')
rep(F, r'''  const made = await makeThread(context, { project: context.project, cli: native ? 'codex' : 'claude' });''',
    r'''  const made = await makeThread(context, { project: context.project, cli: native ? 'codex' : 'claude', ...(on === 'main' ? {} : { base_choice: { primary: on } }) });''')
rep(F, r'''headRefName: f.branch, baseRefName: 'main' }));''', r'''headRefName: f.branch, baseRefName: on }));''')
rep(F, r'''  gitIn(context.project, 'merge', '-q', '--squash', f.branch); gitIn(context.project, 'commit', '-qm', 'Round one (#1)'); gitIn(context.project, 'push', '-q', 'origin', 'main');
  f.base = gitIn(context.project, 'rev-parse', 'main');''', r'''  gitIn(context.project, 'checkout', '-q', on);
  gitIn(context.project, 'merge', '-q', '--squash', f.branch); gitIn(context.project, 'commit', '-qm', 'Round one (#1)'); gitIn(context.project, 'push', '-q', 'origin', on);
  f.base = gitIn(context.project, 'rev-parse', on);
  gitIn(context.project, 'checkout', '-q', 'main');''')

append(F, r'''
// ---- The base a new round starts from (starting-branch S1, S5) -------------------------------------

// Pushes one more commit from elsewhere, so the thread's own copy of the branch is out of date.
function advance(f, branch, origin = 'origin.git') {
  const dir = path.join(makeTempSync('round-advance-'), 'clone');
  execFileSync('git', ['clone', '-q', '--branch', branch, path.join(f.context.root, origin), dir], { stdio: 'ignore' });
  require('node:fs').writeFileSync(path.join(dir, `later-${branch}`), 'later\n');
  gitIn(dir, 'add', '.');
  gitIn(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'later');
  gitIn(dir, 'push', '-q', 'origin', branch);
  return gitIn(dir, 'rev-parse', 'HEAD');
}
const cli = f => (...args) => new Promise(resolve => execFile(process.execPath, [require.resolve('../app/wc.js'), ...args], { cwd: f.worktree, encoding: 'utf8',
  env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: f.session().token, WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${f.context.machine.port}`, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_REPOS: '' } },
(error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));
const roundCommand = (record, ...extra) => ['round', 'start', '--record', record.id, '--proof', record.proof, '--title', 'Search filters', '--work', 'plan', ...extra];
async function typedDecision(f) {
  const pressed = await press(f, 'Add search filters');
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  return eventually(async () => (await f.read()).follow_through?.find(r => r.card_id === 'merged' && r.proof), 'the decision never reached the lead');
}
const untouched = async f => {
  const saved = await f.read();
  assert.equal(f.git('branch', '--show-current'), f.branch);
  assert.equal(f.git('rev-parse', 'HEAD'), f.head);
  assert.equal(saved._round_start, undefined);
  assert.equal(saved.cards.filter(c => c.kind === 'round').length, 0);
};

test('S1: a dev thread starts round 2 at the freshly fetched dev', { timeout: 90000 }, async t => {
  const f = await shipped(t, { dev: true, on: 'dev' });
  const tip = advance(f, 'dev');
  const record = await typedDecision(f);
  const started = await cli(f)(...roundCommand(record));
  assert.equal(started.code, 0, started.stderr);
  assert.equal(f.git('rev-parse', 'HEAD'), tip);
  const saved = await f.read();
  assert.deepEqual([saved.default_branch, saved.base_branch, saved.rounds[0].bases], ['dev', 'dev', { primary: 'dev' }]);
});

test('S5: a missing base and an out-of-date machine refuse before the checkout moves', { timeout: 90000 }, async t => {
  const gone = await shipped(t, { dev: true, on: 'dev' });
  const record = await typedDecision(gone);
  gitIn(gone.context.project, 'push', '-q', 'origin', ':dev');
  const refused = await cli(gone)(...roundCommand(record));
  assert.notEqual(refused.code, 0);
  assert.match(refused.stderr, /dev no longer exists on GitHub\. Pick another branch or create it again\./);
  await untouched(gone);
  assert.equal((await gone.read()).default_branch, 'dev', 'no other branch is taken');

  const old = await shipped(t);
  const decision = await typedDecision(old);
  old.context.instance.version = 'an-older-commit';
  const outdated = await cli(old)(...roundCommand(decision));
  assert.notEqual(outdated.code, 0);
  assert.match(outdated.stderr, /this machine needs updating/);
  await untouched(old);
});

test('S1: --base from wc.js changes the checkout and the saved base', { timeout: 90000 }, async t => {
  const f = await shipped(t, { dev: true });
  const record = await typedDecision(f);
  const tip = advance(f, 'dev');
  const started = await cli(f)(...roundCommand(record, '--base', 'dev'));
  assert.equal(started.code, 0, started.stderr);
  assert.equal(f.git('rev-parse', 'HEAD'), tip);
  const saved = await f.read();
  assert.deepEqual([saved.default_branch, saved.base_branch, saved.rounds[0].bases], ['dev', 'dev', { primary: 'main' }]);
  assert.equal(f.session().default_branch, 'dev');
});

test('C4: a lost reply, then the same decision with another base, is refused and dev stays', { timeout: 90000 }, async t => {
  const f = await shipped(t, { dev: true });
  const machineRound = require('../../machine/lib/thread-round.js'), real = machineRound.startRound;
  let calls = 0;
  t.mock.method(machineRound, 'startRound', async (...args) => {
    const answer = await real(...args);
    if (++calls === 1) throw Object.assign(new Error('the reply was lost'), { status: 502 });
    return answer;
  });
  const record = await typedDecision(f), wc = cli(f);
  const tip = gitIn(f.context.project, 'rev-parse', 'dev');
  const lost = await wc(...roundCommand(record, '--base', 'dev'));
  assert.notEqual(lost.code, 0); assert.match(lost.stderr, /run the same command again/);
  const changed = async () => {
    const other = await wc(...roundCommand(record, '--base', 'main'));
    assert.notEqual(other.code, 0); assert.match(other.stderr, /already began a different round scope/);
    assert.equal(f.git('rev-parse', 'HEAD'), tip);
  };
  await changed();
  assert.deepEqual((await f.read())._round_start.bases, { primary: 'dev' });
  const again = await wc(...roundCommand(record, '--base', 'dev'));
  assert.equal(again.code, 0, again.stderr);
  await changed();
  assert.equal((await f.read()).default_branch, 'dev');
});

// The lead's idea document is written on the new branch, cut from each member's `tip`.
async function nativeRound(f, members) {
  const fs = require('node:fs'), marker = name => path.join(f.context.root, 'bin', name);
  fs.writeFileSync(marker('next-idea'), '---\nslug: second\nstatus: draft\n---\n\nSearch filters.\n');
  const pressed = await press(f, 'Add search filters');
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  await eventually(() => {
    if (fs.existsSync(marker('refused-why'))) assert.fail(`the lead's ${fs.readFileSync(marker('refused'), 'utf8')} call was refused: ${fs.readFileSync(marker('refused-why'), 'utf8')}`);
    return fs.existsSync(marker('document'));
  }, 'the new idea was never saved', 40000);
  assert.match(gitIn(members[0].worktree, 'show', 'HEAD:docs/plans/second/IDEA.md'), /Search filters\./);
  assert.equal(gitIn(members[0].worktree, 'rev-parse', 'HEAD~1'), members[0].tip);
  for (const member of members.slice(1)) assert.equal(gitIn(member.worktree, 'rev-parse', 'HEAD'), member.tip);
}

test('S1: base through wheelchair_round changes the checkout and saved base, and the live native lead still writes its plan', { timeout: 90000 }, async t => {
  const f = await shipped(t, { native: true, dev: true, leadBase: ['dev'] });
  await nativeRound(f, [{ worktree: f.worktree, tip: gitIn(f.context.project, 'rev-parse', 'dev') }]);
  const saved = await f.read();
  assert.deepEqual([saved.default_branch, saved.base_branch], ['dev', 'dev']);
  assert.equal(f.session().default_branch, 'dev');
});

// Two repositories, round 1 squash-merged in both. `dev` is in both, `release` only in `other`.
async function shippedMulti(t, { native = false, leadBase } = {}) {
  const { setupRealMachine } = require('./helpers/real-machine');
  const { api, thread: makeThread } = require('./helpers/app');
  const fsp = require('node:fs/promises');
  const { onto } = require('./helpers/finished-round');
  const context = await setupRealMachine({ async beforeViewerStart({ instance, project, root }) {
    await fsp.writeFile(path.join(root, 'bin', 'gh'), `#!/bin/sh\ncase "$*" in *example/other/*) cat '${root}/other.json' ;; *) cat '${root}/pr.json' ;; esac\n`, { mode: 0o755 });
    if (!native) return;
    require('../../test-support/native-planning')(t, path.join(root, 'bin'));
    if (leadBase) nameBaseInLead(path.join(root, 'bin'), leadBase);
    Object.assign(instance.options, { nativePilotProject: project, nativeRequired: true, nativePilotDocuments: '@thread', nativePilotChildren: true, nativePilotPlanning: true });
  } });
  t.after(async () => {
    try { for (const { launch } of context.instance.nativeOwners.owners.values()) await eventually(() => context.instance.nativeOwners.stop(launch), 'the native lead never stopped'); }
    finally { await context.close(); }
  });
  context.instance.config.hub_url = context.server.url;
  const project = await require('../../test-support/native-planning').group(context, 'hub');
  const repos = { main: context.project, other: path.join(context.root, 'other') };
  gitIn(repos.other, 'config', 'user.name', 'Test'); gitIn(repos.other, 'config', 'user.email', 'test@example.test');
  pushBranch(repos.main, 'dev'); pushBranch(repos.other, 'dev'); pushBranch(repos.other, 'release');
  const made = await makeThread(context, { project, cli: native ? 'codex' : 'claude' });
  assert.ok(made.id, JSON.stringify(made));
  const f = { context, id: made.id, lead: made.sessions[0].name, repos, heads: {} };
  await eventually(() => context.instance.sessions[f.lead]?.status === 'ready', 'the lead never became ready');
  f.session = () => context.instance.sessions[f.lead];
  f.branch = f.session().branch;
  f.members = Object.fromEntries(Object.keys(repos).map(alias => [alias, f.session().repos[alias].worktree]));
  const file = path.join(context.state, 'threads', `${f.id}.json`);
  f.read = async () => JSON.parse(await fsp.readFile(file, 'utf8'));
  f.api = (route, options) => api(context, `/threads/${f.id}${route}`, options);
  for (const [alias, repo] of Object.entries(repos)) {
    const worktree = f.members[alias];
    await fsp.mkdir(path.join(worktree, 'docs/plans/first'), { recursive: true });
    await fsp.writeFile(path.join(worktree, 'docs/plans/first/IDEA.md'), 'Round one\n');
    gitIn(worktree, 'add', '.'); gitIn(worktree, 'commit', '-qm', 'round one'); gitIn(worktree, 'push', '-q', 'origin', f.branch);
    f.heads[alias] = gitIn(worktree, 'rev-parse', 'HEAD');
    gitIn(repo, 'merge', '-q', '--squash', `origin/${f.branch}`); gitIn(repo, 'commit', '-qm', 'Round one'); gitIn(repo, 'push', '-q', 'origin', 'main');
  }
  for (const [alias, name] of [['main', 'pr.json'], ['other', 'other.json']]) {
    await fsp.writeFile(path.join(context.root, name), JSON.stringify({ state: 'MERGED', headRefOid: f.heads[alias], headRefName: f.branch, baseRefName: 'main' }));
  }
  const facts = beforeRound2({ multiRepo: true });
  const thread = await f.read();
  onto(thread, JSON.parse(JSON.stringify(facts).replaceAll('a'.repeat(40), f.heads.main).replaceAll('b'.repeat(40), f.heads.other)
    .replaceAll('"repo":"primary"', '"repo":"main"').replaceAll('"primary":', '"main":').replaceAll(facts.branch, f.branch)));
  await fsp.writeFile(file, JSON.stringify(thread, null, 2));
  return f;
}

test('S1: in a multi-repository thread the live native lead writes its plan after a round starts on other bases', { timeout: 120000 }, async t => {
  const f = await shippedMulti(t, { native: true, leadBase: ['main:dev', 'other:dev'] });
  await nativeRound(f, ['main', 'other'].map(alias => ({ worktree: f.members[alias], tip: gitIn(f.repos[alias], 'rev-parse', 'dev') })));
  const saved = await f.read();
  assert.deepEqual(saved.multi_repo.repos.map(r => [r.alias, r.default_branch, r.base_branch]), [['main', 'dev', 'dev'], ['other', 'dev', 'dev']]);
});

// The hub runs in this process over the real machine and its repositories.
async function hubHere(t, f) {
  await f.context.server.stop();
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: f.context.state, codeVersion: f.context.instance.version });
  await hub.init();
  t.after(() => hub.close());
  t.mock.method(gate, 'readPrView', async url => JSON.parse(require('node:fs').readFileSync(path.join(f.context.root, url.includes('/other/') ? 'other.json' : 'pr.json'), 'utf8')));
  return hub;
}
// The lead's question offering a round, asked about an earlier request, and the user's Keep it.
async function offerRound(hub, f, round) {
  await hub.withThread(f.id, async () => {
    const thread = await hub.thread(f.id);
    thread.follow_through = [{ id: 'request', kind: 'chat', text: 'Filters too', input_id: 'input', at: '2026-01-01T12:00:00Z', lead: f.lead, submit_id: 's', proof: 'proof', state: 'confirmed', budget: 1, waits: [], receipts: ['proof'] }];
    await hub.save(thread);
  });
  const question = await hub.acceptCard({ thread_id: f.id, session: f.lead, kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'keep',
    options: [{ id: 'keep', label: 'Keep it', consequence: 'Same thread.' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: 'request', proof: 'proof', actions: { keep: 'round', leave: 'none' } },
    round: { option: 'keep', title: 'Search filters', work: 'plan', summary: 'Filters', ...round } });
  await hub.press(f.id, question.id, { action: 'picked', value: 'Keep it' });
  return question;
}

test('S5: of two frozen bases only the missing one may be replaced, and the other is kept', { timeout: 120000 }, async t => {
  const f = await shippedMulti(t);
  const hub = await hubHere(t, f);
  const question = await offerRound(hub, f, { when: 'now', base: ['main:dev', 'other:gone'] });
  const record = await eventually(async () => (await hub.thread(f.id)).follow_through?.find(r => r.card_id === question.id && r.proof), 'the decision never reached the lead');
  const run = base => start.start(hub, f.id, f.lead, { record: record.id, proof: record.proof, title: 'Search filters', work: 'plan', ...(base ? { base } : {}) });
  await assert.rejects(run(['other:release']), /approved a different round scope/, 'nothing was reported missing yet');
  await assert.rejects(run(), error => error.status === 422 && /^other: gone no longer exists on GitHub\./.test(error.message));
  for (const worktree of Object.values(f.members)) assert.equal(gitIn(worktree, 'branch', '--show-current'), f.branch);
  await assert.rejects(run(['main:main', 'other:release']), /approved a different round scope/);
  await run(['other:release']);
  assert.equal(gitIn(f.members.main, 'rev-parse', 'HEAD'), gitIn(f.repos.main, 'rev-parse', 'dev'));
  assert.equal(gitIn(f.members.other, 'rev-parse', 'HEAD'), gitIn(f.repos.other, 'rev-parse', 'release'));
  const saved = await hub.thread(f.id);
  assert.deepEqual(saved.multi_repo.repos.map(r => r.default_branch), ['dev', 'release']);
  assert.equal(f.session().repos.other.default_branch, 'release');
});

test('S1: a round saved for after the merge shows dev, tells a replacement lead, and starts there with no --base', { timeout: 90000 }, async t => {
  const f = await shipped(t, { state: 'OPEN', dev: true });
  const hub = await hubHere(t, f);
  const edit = fn => hub.withThread(f.id, async () => { const saved = await hub.thread(f.id); fn(saved); await hub.save(saved); });
  const question = await offerRound(hub, f, { when: 'after-merge', base: ['dev'] });
  const asked = await hub.thread(f.id);
  assert.equal(asked.cards.find(c => c.id === question.id).options[0].consequence, 'Same thread. Starts from `dev`.');
  assert.deepEqual(asked.next_round.base, ['dev']);
  assert.deepEqual((await hub.chat(f.id)).thread.next_round.base, ['dev']);
  const tip = advance(f, 'dev');
  await f.pr('MERGED', f.head);
  for (let i = 0; i < 3; i++) { await hub.pollMerged(); await start.sweep(hub); }
  const record = await handOver(edit, entry => entry.follow?.round?.source === 'next_round');
  // A replacement lead is told from the saved decision.
  const told = require('../app/follow-through-consent.js').roundInstructions(await hub.thread(f.id), record);
  assert.match(told, /round start .* --base 'dev'/);
  await start.start(hub, f.id, f.lead, { record: record.id, proof: record.proof, title: 'Search filters', work: 'plan' });
  assert.equal(f.git('rev-parse', 'HEAD'), tip);
  assert.equal((await hub.thread(f.id)).default_branch, 'dev');
});

test('S1: a base other than the frozen one is refused', async t => {
  const w = await world(t);
  const question = await w.ask({ when: 'now', base: ['dev'] });
  await w.press(question.id, 'picked', 'Keep it');
  const record = await w.deliver(entry => entry.follow?.card_id === question.id);
  const run = base => start.start(w.hub, w.id, LEAD, { record: record.id, proof: record.proof, title: 'Search', work: 'plan', base });
  await assert.rejects(run(['release']), error => error.status === 422 && /approved a different round scope/.test(error.message));
  assert.equal(w.starts.length, 0);
  await run(['dev']);
  assert.deepEqual(w.starts[0].bases, { primary: 'dev' });
});

test('S1: a follow-up of round 1 keeps its base after a later round moves', async t => {
  const threads = require('../app/threads.js');
  for (const multiRepo of [false, true]) for (const legacy of [false, true]) {
    const w = await world(t, { multiRepo, change: thread => {
      const main = { default_branch: 'main', repository_default: 'trunk' };
      Object.assign(thread, main);
      if (multiRepo) Object.assign(thread, { project: 'multi:group', multi_repo: { id: 'group', primary: 'primary', repos: [{ alias: 'primary', path: '/a', ...main }, { alias: 'other', path: '/b', ...main }] } });
    } });
    const bases = multiRepo ? ['primary:dev', 'other:dev'] : ['dev'];
    const next = async (id, base) => {
      const question = await w.ask({ when: 'now', ...(base ? { base } : {}) }, id);
      await w.press(question.id, 'picked', 'Keep it');
      const record = await w.deliver(entry => entry.follow?.card_id === question.id);
      await start.start(w.hub, w.id, LEAD, { record: record.id, proof: record.proof, title: 'Search', work: 'plan' });
    };
    if (legacy) {
      // Round 1 finished before rounds saved their bases.
      await next('second');
      await w.edit(saved => {
        delete saved.rounds[0].bases;
        const done = structuredClone(saved.cards.find(c => c.id === 'done'));
        saved.cards.push({ ...done, id: 'done-2', at: new Date().toISOString(), created_at: new Date().toISOString() });
      });
      await next('third', bases);
    } else await next('second', bases);
    const parent = await w.read();
    assert.equal(parent.default_branch, 'dev');
    for (const copied of [false, true]) {
      const stale = copied ? { default_branch: 'dev', base_branch: 'dev' } : {};
      const child = Object.assign(threads.emptyThread({ project: parent.project, machine: 'hub' }), { parent: w.id, depends_on_parent: true, parent_round: 1, stub: true, ...stale },
        multiRepo ? { multi_repo: { ...parent.multi_repo, repos: parent.multi_repo.repos.map(({ alias, path }) => ({ alias, path, ...stale })) } } : {});
      await threads.resolveThreadBases(w.hub, child);
      assert.deepEqual(multiRepo ? child.multi_repo.repos.map(r => r.default_branch) : [child.default_branch], multiRepo ? ['main', 'main'] : ['main'], JSON.stringify({ multiRepo, legacy, copied }));
    }
  }
});
''')

F = 'viewer/test/app-follow-through-consent.test.js'
append(F, r'''
test('a round base is checked on its question, delivered, and replaced only when missing', () => run([], async f => {
  const { validate } = require('../app/card.js');
  const scope = { option: 'go', when: 'now', title: 'Next', work: 'fix', summary: 'Repair', base: ['dev'] };
  const question = round => ({ kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'go', round,
    options: [{ id: 'go', label: 'Go', consequence: 'Here.' }, { id: 'leave', label: 'Leave', consequence: 'No.' }],
    consent: { record: 'a', proof: 'b', actions: { go: 'round', leave: 'none' } } });
  assert.equal(validate('question', question(scope), 'lead').ok, true);
  for (const base of ['dev', [], [''], [7]]) assert.equal(validate('question', question({ ...scope, base }), 'lead').ok, false, JSON.stringify(base));

  const thread = structuredClone(await f.read());
  thread.cards.push({ id: 'q', options: [{ id: 'go', label: 'Go' }] });
  thread.follow_through.push(record('source', { offers: { q: { actions: { go: 'round' }, round: scope, outcome: { via: 'box', value: 'yes', notification: 'notice' } } } }));
  const answer = record('answer', { kind: 'card', card_id: 'q', input_id: 'notice', receipts: ['proof-answer'] });
  thread.follow_through.push(answer);
  assert.match(consent.scopedAnswerContext(thread, answer), /"base":\["dev"\]/);
  answer.consent = { card: 'q', action: 'round', via: 'box', offer: 'q', option: 'go', digest: consent.scopeDigest(scope) };
  thread._round_choice = { input: 'notice' };
  assert.match(consent.roundInstructions(thread, answer), /--base 'dev'/);
  const input = { record: 'answer', proof: 'proof-answer', title: 'Next', work: 'fix' };
  const decide = base => consent.roundDecision(thread, thread.sessions[1], { ...input, ...(base ? { base } : {}) }).scope.named;
  assert.deepEqual(decide(), { primary: 'dev' });
  assert.throws(() => decide(['main']), /different round scope/);
  answer.round_missing = ['primary'];
  assert.deepEqual(decide(['main']), { primary: 'main' });
}));
''')

F = 'machine/test/native-runner.test.js'
append(F, r'''
test('native agents see the base branch in the session list and send bases like shell commands', async t => {
  const tools = require('../lib/native/tools');
  const journal = new Journal(makeTempSync('base-tool-'), identity);
  t.after(() => journal.close());
  let answer = { sessions: [] };
  const fetch = t.mock.method(global, 'fetch', async () => Response.json(answer));
  const env = { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'test' };
  const make = agentTools => tools.create({ agentTools, env }, journal, new AbortController().signal);
  const lead = make('lead');
  let calls = 0;
  for (const base_branch of ['dev', { main: 'dev', other: 'release' }, undefined]) {
    answer = { sessions: [], ...(base_branch ? { base_branch } : {}) };
    assert.deepEqual(JSON.parse(await lead('turn', 'list' + ++calls, 'wheelchair_session_list', {})).base_branch, base_branch);
  }
  answer = { ok: true };
  const sends = [
    ['assistant', 'wheelchair_assistant_start', { machine: 'hub', project: '/p', message: 'Go', base: ['dev'] }, 'assistant'],
    ['project-lead', 'wheelchair_project_lead_start', { message: 'Go', base: ['main:dev'] }, 'project-lead'],
    ['project-lead', 'wheelchair_project_lead_save_idea', { message: 'Later', base: ['dev'] }, 'project-lead'],
  ];
  for (const [mode, name, args, route] of sends) {
    await make(mode)('turn', 'send' + ++calls, name, args);
    const [url, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url, 'http://localhost/v1/agent/' + route);
    assert.deepEqual(JSON.parse(options.body).base, args.base, name);
  }
});
''')
print('T4 test changes applied')
