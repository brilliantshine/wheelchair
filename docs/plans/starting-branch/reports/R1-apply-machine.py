# Run by R1-apply.py, which provides replace().
M = 'machine/lib/base-switch.js'

replace(M, "const ACTIONS = ['start', 'continue', 'push', 'abort', 'clear', 'status'];",
        "const ACTIONS = ['start', 'continue', 'check', 'push', 'abort', 'clear', 'status'];")
replace(M, r"""      || (input.action === 'push' && !SHA.test(input.commit))) invalid();""",
        r"""      || (input.action === 'push' && !SHA.test(input.commit))
      || (input.action === 'check' && input.commit !== undefined && !SHA.test(input.commit))) invalid();""")
replace(M, r"""    if (branches.hiddenPrefix(input.to_base)) return refused('hidden', `Names starting with ${branches.hiddenPrefix(input.to_base)} are used by threads. Pick another.`);
""", r"""    const problem = branches.nameProblem(input.to_base);
    if (problem) return refused(problem.code, problem.message);
""")
replace(M, r"""    if (!(await tryGit(rec.worktree, ['check-ref-format', '--branch', input.to_base])).ok) return refused('base_missing', branches.missingMessage(input.to_base, input.alias));
""", "")

replace(M, r"""  async function push() {
    if (!MOVED.includes(rec.step)) return refused('not_moved', 'phase 1 of the switch is not complete');
    const first = await remoteBranch();
    if (!first.ok) return { outcome: 'not_pushed', remote: 'unreadable', reason: first.reason };
    // Only a commit this switch sent counts: the old tip is on GitHub already.
    if (rec.sent.includes(input.commit) && first.sha === input.commit) {
      if (rec.step !== 'pushed') save('pushed');
      return { outcome: 'pushed' };
    }
""", r"""  // Everything `push` reads and refuses before it sends anything; `check` asks the same. Null: send.
  async function beforePush() {
    if (!MOVED.includes(rec.step)) return refused('not_moved', 'phase 1 of the switch is not complete');
    const first = await remoteBranch();
    if (!first.ok) return { outcome: 'not_pushed', remote: 'unreadable', reason: first.reason };
    // Only what this switch sent counts: the old tip is on GitHub already.
    if (await onGitHub(first.sha)) {
      if (rec.step !== 'pushed') save('pushed');
      return { outcome: 'pushed' };
    }
    if ((first.sha || null) !== (rec.remote_tip || null)) return { outcome: 'not_pushed', remote: 'other', reason: 'the branch on GitHub has moved' };
""")
replace(M, r"""    if (await inProgress() || await dirty()) return refused('uncommitted', 'the checkout has uncommitted changes');
    if (!rec.sent.includes(input.commit)) rec.sent.push(input.commit);
""", r"""    if (await inProgress() || await dirty()) return refused('uncommitted', 'the checkout has uncommitted changes');
    return null;
  }
  // A journal already closed has nothing left to send.
  const closedPush = () => rec.step === 'cleared' ? { outcome: 'pushed' } : refused('not_pending', 'no base switch is pending');

  async function push() {
    const stopped = await beforePush();
    if (stopped) return stopped;
    if (!rec.sent.includes(input.commit)) rec.sent.push(input.commit);
""")
replace(M, r"""['push', `--force-with-lease=${ref}:${rec.remote_tip || ''}`,""",
        r"""['push', '--no-follow-tags', `--force-with-lease=${ref}:${rec.remote_tip || ''}`,""")

replace(M, r"""  async function abort() {
    const answer = await finished();
    if (answer) return answer.outcome === 'cleared'
      ? refused('pushed', 'the switch is already finished')
      : { ...answer, outcome: 'aborted' };
    const onlyFinish""", r"""  const alreadyFinished = () => refused('pushed', 'the switch is already finished');
  // What `abort` refuses before it restores anything; `check` asks the same. Null: restore.
  async function beforeAbort() {
    const onlyFinish""")
replace(M, r"""    if (MOVED.includes(rec.step) && await onBranch() !== rec.branch) return refused('workspace', "the checkout is not on the thread's branch");
    return restore('aborted');
  }
""", r"""    if (MOVED.includes(rec.step) && await onBranch() !== rec.branch) return refused('workspace', "the checkout is not on the thread's branch");
    return null;
  }

  async function abort() {
    const answer = await finished();
    if (answer) return answer.outcome === 'cleared' ? alreadyFinished() : { ...answer, outcome: 'aborted' };
    return await beforeAbort() || restore('aborted');
  }

  // With `commit`, whether `push` would send it; without, whether `abort` would restore.
  async function check() {
    const ready = { outcome: 'ready' };
    if (input.commit) return (DONE.includes(rec.step) ? closedPush() : await beforePush()) || ready;
    if (rec.step === 'cleared') return alreadyFinished();
    // A restore already begun is only resumed.
    if (DONE.includes(rec.step) || rec.step === 'restoring') return ready;
    return await beforeAbort() || ready;
  }
""")
replace(M, r"""    if (!rec) {
      if (input.action !== 'abort')""", r"""    if (!rec) {
      // An abort with nothing recorded is never refused.
      if (input.action === 'check' && !input.commit) return { outcome: 'ready' };
      if (input.action !== 'abort')""")
replace(M, r"""    if (input.action === 'push') {
      if (DONE.includes(rec.step)) return rec.step === 'cleared' ? { outcome: 'pushed' } : refused('not_pending', 'no base switch is pending');
      return push();
    }""", r"""    if (input.action === 'check') return check();
    if (input.action === 'push') return DONE.includes(rec.step) ? closedPush() : push();""")

A = 'machine/API.md'
replace(A, "`push` sends `commit` with a lease on that `remote_tip` and replies",
        '`check` changes nothing, apart from recording a push it finds landed: with `commit` it makes every reading and refusal `push` makes before sending, and replies `{outcome:"ready"}`, `{outcome:"pushed"}` (GitHub already has a commit this switch sent), `{outcome:"not_pushed", remote:"unreadable"|"other", reason}` (`other`: GitHub\'s branch is neither `remote_tip` nor something this switch sent) or a refusal; without `commit` it replies `ready` or the refusal `abort` would make before restoring, honouring `offline_ok`. `push` sends only the branch (never tags) as `commit` with a lease on that `remote_tip` and replies')
replace(A, "Refusal codes: `hidden`,", "Refusal codes: `invalid`, `hidden`,")
