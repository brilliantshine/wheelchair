# Run by R1-apply.py, which provides replace() and append().
T = 'machine/test/base-switch.test.js'
replace(T, r"""const everything = f => ({""", r"""const journal = f => fs.readFileSync(path.join(f.stateDir, 'base-switches', `${ID}.json`), 'utf8');

test('check answers what push and abort would, and changes nothing', async () => {
  const f = fixture(), before = published(f);
  const moved = await f.call('start');
  const state = () => ({ refs: run(f.repo, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/wheelchair'), head: f.head(), status: f.status(), journal: journal(f) });
  const check = async extra => {
    const was = state(), answer = await f.call('check', extra);
    assert.deepEqual(state(), was, JSON.stringify(answer));
    return answer;
  };
  assert.deepEqual(await check({ commit: moved.tip }), { outcome: 'ready' });
  assert.deepEqual(await check(), { outcome: 'ready' });
  assert.equal((await check({ commit: before })).code, 'not_tip');
  write(f.worktree, { 'loose.txt': 'x\n' });
  assert.equal((await check({ commit: moved.tip })).code, 'uncommitted');
  fs.rmSync(path.join(f.worktree, 'loose.txt'));
  fs.renameSync(f.bare, `${f.bare}.gone`);
  const unreadable = await check({ commit: moved.tip });
  assert.deepEqual([unreadable.outcome, unreadable.remote], ['not_pushed', 'unreadable']);
  assert.equal((await check()).code, 'unreachable');
  assert.deepEqual(await check({ offline_ok: true }), { outcome: 'ready' });
  fs.renameSync(`${f.bare}.gone`, f.bare);
  f.elsewhere(BRANCH, { 'theirs.txt': 'x\n' }, 'theirs');
  const other = await check({ commit: moved.tip });
  assert.deepEqual([other.outcome, other.remote], ['not_pushed', 'other']);

  // The push lands but its result is never read, so the journal still says pushing.
  const g = fixture(); published(g);
  const next = await g.call('start');
  let sent = false;
  const blind = async (program, args, options) => {
    if (sent && args.includes('ls-remote')) return { ok: false, status: 1, stdout: '', stderr: 'offline' };
    if (!args.includes('push')) return commandAsync(program, args, options);
    await commandAsync(program, args, options);
    sent = true;
    return { ok: false, status: 1, stdout: '', stderr: 'connection lost' };
  };
  assert.equal((await g.call('push', { commit: next.tip }, { commandAsync: blind })).remote, 'unreadable');
  assert.equal((await g.call('check')).code, 'pushed');
  commit(g.worktree, { 'later.txt': 'x\n' }, 'later');
  assert.deepEqual(await g.call('check', { commit: g.head() }), { outcome: 'pushed' }, 'GitHub has a commit this switch sent');
  assert.equal(g.remote(BRANCH), next.tip);
});

test('the push sends only the branch, whatever push.followTags says', async () => {
  const f = fixture(); published(f);
  const moved = await f.call('start');
  run(f.repo, 'config', 'push.followTags', 'true');
  run(f.worktree, 'tag', '-a', 'v1', '-m', 'v1');
  assert.deepEqual(await f.call('push', { commit: moved.tip }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), moved.tip);
  assert.equal(run(f.bare, 'for-each-ref', 'refs/tags'), '');
});

test('an invalid branch name is answered as invalid', async () => {
  const f = fixture(); work(f);
  assert.deepEqual(await f.call('start', { to_base: 'a..b' }), { outcome: 'refused', code: 'invalid', reason: "That isn't a valid branch name." });
  assert.equal(baseSwitch.pending(f.m, ID), false);
});

const everything = f => ({""")

V = 'viewer/test/app-base-switch.test.js'
replace(V, r"""  assert.match(result.message, /could not be read/);
  assert.equal(f.prBase(), 'main');""", r"""  assert.match(result.message, /could not be read/);
  assert.equal(f.prBase(), 'dev');""")
replace(V, r"""  assert.equal(f.remote(), theirs);
  assert.equal(f.prBase(), 'main');
  assert.ok((await f.read())._base_switch.primary);""", r"""  assert.equal(f.remote(), theirs);
  assert.equal(f.prBase(), 'dev');
  assert.doesNotMatch(f.gh(), /pr edit/);
  assert.ok((await f.read())._base_switch.primary);""")

append(V, r"""
test('16: a refused --finish changes nothing, so Archive still undoes the switch with GitHub unreachable', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  const refused = async (commit, message) => {
    const result = await f.finish(commit);
    assert.equal(result.ok, false);
    assert.match(result.message, message);
    assert.doesNotMatch(f.gh(), /pr edit/);
    const mark = (await f.read())._base_switch.primary;
    assert.deepEqual([mark.step, mark.commit, mark.pr], ['moved', undefined, undefined]);
  };
  await refused(f.heads.main, /not the tip/);
  fs.writeFileSync(path.join(f.members.main, 'unsaved'), 'unsaved\n');
  await refused(undefined, /uncommitted changes/);
  f.moveOrigin();
  await f.hub.archive(f.id);
  const thread = await f.read();
  assert.deepEqual([thread.default_branch, thread._base_switch, thread.archived], ['dev', undefined, true]);
  assert.equal(f.prBase(), 'dev');
});

const prEdits = f => f.gh().split('\n').filter(line => line.startsWith('pr edit'));

test('17: a retried --finish leaves the pull request alone when someone else moved the branch', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  f.rejectPushes();
  await f.finish();
  assert.equal(f.prBase(), 'dev');
  f.acceptPushes();
  const theirs = gitIn(f.repos.main, 'commit-tree', `${f.heads.main}^{tree}`, '-p', f.heads.main, '-m', 'theirs');
  gitIn(f.repos.main, 'push', '-q', 'origin', `${theirs}:refs/heads/${f.branch}`);
  const before = prEdits(f);
  const result = await f.finish();
  assert.deepEqual([result.ok, result.remote], [false, 'other'], result.message);
  assert.deepEqual(prEdits(f), before);
  assert.equal(f.prBase(), 'dev');
  assert.equal(f.remote(), theirs);
});

test('18: Archive leaves the pull request alone while a landed push cannot be read', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  const commit = f.git('rev-parse', 'HEAD');
  // GitHub takes the push, then the connection drops and nothing answers any more.
  fs.writeFileSync(path.join(f.root, 'origin.git', 'hooks', 'reference-transaction'),
    `#!/bin/sh\n[ "$1" = committed ] || exit 0\nmv '${f.root}/origin.git' '${f.root}/origin.away'\nkill -9 $PPID\n`, { mode: 0o755 });
  const result = await f.finish(commit);
  assert.deepEqual([result.ok, result.remote], [false, 'unreadable'], result.message);
  const edits = prEdits(f);
  await assert.rejects(confirmArchive(f), error => error.status === 409 && /switch to `main` is still pending/.test(error.message));
  assert.equal(f.prBase(), 'main');
  assert.deepEqual(prEdits(f), edits);
  assert.equal(gitIn(path.join(f.root, 'origin.away'), 'rev-parse', `refs/heads/${f.branch}`), commit, 'the push had landed');
});

// The `clear` request never reaches the machine.
function loseClear(f) {
  const real = f.hub.call.bind(f.hub);
  f.hub.call = async (...args) => {
    if (args[3]?.action === 'clear') throw new Error('connection lost');
    return real(...args);
  };
  return () => { f.hub.call = real; };
}

test('19: a never-pushed switch whose clear was lost is closed by a repeated command, and nothing is pushed', { timeout: 90000 }, async t => {
  for (const repeat of [f => f.to('main'), f => f.finish()]) {
    const f = await world(t, { push: false });
    const restore = loseClear(f);
    assert.equal((await f.to('main')).outcome, 'unanswered');
    assert.equal((await f.request({ step: 'continue' })).outcome, 'unanswered');
    restore();
    const result = await repeat(f);
    assert.deepEqual([result.ok, result.outcome], [true, 'moved'], result.message);
    assert.match(result.message, /never pushed, so the switch is finished/);
    assert.equal((await f.read())._base_switch, undefined);
    assert.equal(f.remote(), '');
    assert.doesNotMatch(f.gh(), /pr edit/);
  }
});
""")
