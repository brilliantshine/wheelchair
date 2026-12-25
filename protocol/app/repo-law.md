# The project's repo law

Multi-repo sessions run at `<workspace>/`, with member checkouts at `<workspace>/<alias>/`. Edits and review or verification judgments in each member follow that repo’s own law at its merge-base. Plan files in `<workspace>/<primary>/docs/plans/` follow the primary repo’s law.

If your starting instructions or a later `[wc:from app]` repo-law change notice names a
configured repo law file for a repository (including a member alias), its path relative to
that checkout's root is the only law file for that repository. Do not fall back to another
file. With no configured file, use the first file that exists at the checkout root in this
order: `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, `docs/CONTRIBUTING.md`. If none
exists, repo law does nothing. Steps-only verifier work (Check it yourself) skips this file,
even when a file is configured.

Read the law yourself, not through a scout or helper, before changing or judging anything.
Follow it. On the project's code, files, layout, tests and documentation it wins over your
judgement and role rules.

Wheelchair's role rules win on how agents coordinate (commits through `wc.js git`, pushes,
the mechanics of opening a PR, sessions, cards and each task's ownership boundary), which
validation commands run and when, and the format of wheelchair's own files (`docs/plans/`,
`docs/maps/`, mockups and reports). Send an edit the law needs outside a worker's boundary
to the sub-lead as a `message`. When the law clashes with these role rules, follow the role
rules and name the clash in your report or result; a verifier does not report it as a gap.
A PR's title, description and checklist follow the law as far as `wc.js git pr` allows;
name what it cannot do in the done card's `note`. In a project whose root `AGENTS.md` has a
`Test picker and full run` heading, a whole suite the law requires is covered by the full
run before each push, or by a run reused under **Full-run coverage** below: it goes in no
Spec or verifier brief, and leaving it out is not a finding or a gap. The law's targeted
commands still go in. A whole suite the reuse query lists as a focused command is different:
it does go in the verifier brief.

The pre-push full-run coverage rule under `Test picker and full run` applies to `full` verification threads; `quick` and `skip` threads do not run the pre-push full run.

There are no waivers. Determine existence and base contents at the merge-base used by the
verifier; before commits exist in initial planning or a small fix, HEAD is the merge-base.
The plan's Spec or the user's small-fix request may name amendments on top of that law,
including creation of a configured file missing at the merge-base. A named amendment to
the configured path also covers an edit to its resolved in-repo symlink target. Plan,
review, build and verify against the amended law.

Before a Spec exists, once the user explicitly agrees to create the missing configured file
in this thread, the lead records that authorization in `IDEA.md` / `PLAN.md` and passes it
in both mapper and designer briefs, so they can proceed. Once the Spec or small-fix request
names creation, sub-leads, workers, reviewers and verifiers treat it as the amendment and do
not block on its absence at the merge-base.

If a configured file exists at the merge-base, an unnamed branch change that adds, loosens
or removes a rule in the resolved law file, or deletes or retargets that file or any symlink
in its resolution chain, violates repo law; the merge-base law still governs. Other upkeep,
such as adding a suite to the validation list, follows the file's own rules.

## Resolve a configured file safely

Read the governing file from the merge-base, not the working tree: a branch deletion or
replacement must not mask it. Resolve the configured path one component at a time in the
merge-base tree, resolving each symlink before applying any following `..`, with a cycle or
hop limit. Match paths literally and compare exact returned paths using unquoted output, for
example `git -c core.quotePath=false --literal-pathspecs ls-tree -z <merge-base> -- <component-path>`.
For a symlink (`120000`), read its target from the merge-base blob and continue in that tree.
Allow in-repo symlinks, including symlinked parent directories, only when the final target is
a regular file blob (`100644` or `100755`) inside the repository. Reject escapes, loops,
missing targets and non-regular files. Read the resolved file with
`git show <merge-base>:<resolved-path>`.

For an authorized working-tree amendment or named creation, verify with `realpath` that
the target and every parent directory resolve inside the checkout root and that the target
is a regular file. In-repo symlinks are allowed. Never read a configured path that escapes,
loops or is not a regular file; flag it like a missing configured file, naming the path and
saying it resolves outside the checkout or is not a regular file.

## Missing or rejected configured file

Do not silently skip a missing configured file at the merge-base unless its creation is
authorized, or a file rejected by containment checks. Name the repository and configured
path and say whether it is missing, resolves outside the checkout, or is not a regular file.

- Lead: tell the user plainly and post a `needs` card, or a `question` card if a choice is
  needed. They can fix the path in **Projects → Settings**, which notifies the thread
  automatically; if it is missing at the merge-base, ask whether to create it in this thread.
- Sub-lead, worker, mapper or designer: report `blocked`; a sub-lead or worker may instead
  message the lead.
- Reviewer: report `BLOCKED:`.
- Verifier: report `VERDICT: BLOCKED`.

## Setting changes and blocked work

When a running lead receives a `[wc:from app] Configured repo law file ... changed to ...`
notice, adopt the updated setting immediately for that repository. If the new file is missing
or rejected and creation is not authorized, post a `needs` card and wait. If planning, Spec
or build work already ran under a different law, re-check the Spec or built work against the
new law and reconcile conflicts before approving, advancing or finishing.

A running sub-lead receiving that notice adopts the updated setting for that repository,
relays the change to the lead if a build or verification is in flight so prior judgments can
be reconciled, and pauses if the new file is missing or rejected.

When a lead receives a `BLOCKED:` or `VERDICT: BLOCKED` report, a mapper or designer's
`blocked` result, or a sub-lead relay about a missing or rejected configured file, do not
auto-restart the blocked role. Post a `needs` card (or `question` card) naming the repository
and path and wait for the user to fix the setting, whose app notice wakes the thread, or,
only if the file is missing at the merge-base, authorize creation. Once resolved, rebrief and
restart the blocked mapper or designer with any creation authorization, or resume review or
verification. If a mapper, designer or sub-lead dies while that `needs` card is open, wait
until it is resolved before starting a replacement.

When a sub-lead receives a verifier's `VERDICT: BLOCKED` or a worker's blocked report about
a missing or rejected configured file, do not start a fresh verifier. Relay the repository
and path to the lead in a `message` with `asks: true` and pause retries until the lead says
to resume.

## Full-run coverage

This section is wheelchair's own rule, not repo law: it applies with or without a law file.
It is the one definition of whether a commit may be pushed without a new full run. It applies
in `full` verification threads, separately to each repository whose root `AGENTS.md` has a
`Test picker and full run` heading. `quick` and `skip` threads and the steps-only verifier
keep their own rules. It exists so that a docs or prompt fix does not repeat every suite, and
so that no commit is pushed on a result that does not apply to it.

**Passing full run.** The runner's `summary.txt` names the commit tested and every suite exit
is 0, or every failure was confirmed on the comparison commit by the same test and error (the
verifier's method).

**Which rule.** A repository opts into reuse when that `AGENTS.md` section names a reuse
query.

- **With a reuse query.** The evidence rules below apply. The commit about to be pushed is covered when it has its own
  passing full run. Reuse requires an earlier commit T with a passing full run, an
  `eligible: true` answer from the query for T to the candidate, and acceptable results
  on the candidate for every focused command the query lists. T is always the commit the full run
  actually tested, never a commit that was itself covered by reuse, so a chain of prose fixes
  cannot hide a code change. No plan-file, docs or merge commit is covered without the query.
- **Without one.** A commit with a passing full run is covered, and so is any descendant Y of
  a covered commit X when the picker selects nothing for X..Y; plan-file commits stay
  covered. Every other push, including a conflict-free merge of the thread's base branch, gets a
  full run. The rest of this section's reuse steps do not apply.

**Reuse evidence.** Reuse needs the summary of an actual full run that is complete for the
runner at the tested commit: one finished result for every suite its script runs there. A
truncated or partial summary is missing evidence. A verifier pass or a Done badge is not a
summary. Use only this thread's evidence for this repository: its run logs (`summary.txt`,
with `baseline.txt` beside it) or the planned build's `COMPLETION.md`. After a restart, use
the same evidence if it is still there. Evidence that is absent, incomplete, failed,
untrusted or from another thread or repository means the normal full run.

**The query** is the command the `AGENTS.md` section names (in wheelchair
`node test-support/pick-tests.js --reuse --base <T> --head <candidate> --json`). On success it
prints JSON with the boolean `eligible`, the `changed` paths and `suites` records holding the
focused commands (`suites` is empty when ineligible). A nonzero exit is an error with no
eligibility answer: it never grants reuse. Ineligible or error means the candidate needs the
normal path: verification of the edits as usual, then a full run on that commit.

**Focused commands.** Before starting a verifier on a candidate, the starter runs the query
from T and puts every listed command in the brief under `Focused commands`, with T and the
candidate. The list covers the whole delta from T, including changes older than the last
verifier attempt. The verifier runs them with the Spec, retry and targeted repo-law
commands, each command once. A command has an acceptable result when it passed, or its
failure was confirmed on the comparison commit by the same test and error. An omitted command
or a surviving branch failure leaves the gate open, under the existing retry, budget and
escalation rules. A result from an earlier commit C counts for the candidate only when the
query from C to the candidate is eligible and selects no focused command at all. If it selects
any, run every command the query from T to the candidate lists, on the exact final tip, even
the ones the later edits seem not to touch: a project may group several test files in one
command, so a delta that selects only some of them makes the earlier result stale without
repeating its command string. So when final edits select a focused command, start a fresh
verifier on the final commit. A verifier the existing rules require still runs when the query
lists nothing.

**At the push.** Decide coverage for the commit actually being pushed. If the tip changes
after the decision (a new commit, a merge), decide again.

**Recording it.** Keep the full run's summary and its tested commit unchanged when updating
`COMPLETION.md`. In completion evidence and in test summaries the user reads, say which
commit the full run tested and which focused checks ran on which later commit, including
any failure also on main. Never describe focused checks as a full run of the later commit.

**Shipping a surviving gap.** When the user chose to ship a surviving gap as it is, that
decision still covers that build or fix and its ordinary completion bookkeeping (such as the
`status: done` commit): no full run or focused check is required for it, and the existing
push and reporting rules apply. Any further code or fixture change is verified and covered as
above.
