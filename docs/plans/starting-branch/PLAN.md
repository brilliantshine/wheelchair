---
slug: starting-branch
status: done
created: 2026-12-25
---

# Choose the branch threads start from

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Moving a thread rewrites its branch | Which saved commit ids (done heads, build results, comparison evidence, planning input commits) go stale, and how a build in progress is paused | yes | Settled in S7 and S8 |
| W2 | Thread d33b7dd4b4fe changes the same finishing code | Overlap confirmed by its lead | no | Settled by Decision 10; reread that branch before building |
| W3 | GitHub closes a PR when its base branch is deleted in some cases | What a thread does when its chosen branch disappears | no | Settled in S5 |
| W4 | An older machine service ignores unknown start fields | A thread asked to start from `dev` must never silently start from `main` | no | Settled in S5 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode: two-part, then changed to thorough before PLAN.md existed; hardening is in scope | "let's do the full hardening as well here" | user |
| 2 | The branch is set per project and can be changed per thread on the New thread screen | Set once, one-offs still possible | user |
| 3 | A running thread can switch by telling its agent, any time before its work is merged; only its own changes move | Wrong branch is often noticed late | idea-change |
| 4 | A missing branch can be created from the app; `wc/` branches are never listed | Asked for directly | user |
| 5 | The project setting is stored on the hub per repository path, like the repo law setting; a multi-repo project has one per member repository | Existing pattern (`viewer/app/routes.js:650`), and member repos have separate branches | defaulted |
| 6 | Changing a project's setting affects only threads started afterwards | A running thread should not move without being told to | defaulted |
| 7 | If the chosen branch is gone when a thread starts, the start fails and says so; it never falls back to another branch | Falling back would send work to `main` unnoticed | defaulted |
| 8 | A follow-up that depends on its parent starts from the parent's branch; an independent one uses the project setting | The parent's merged work is only on the parent's branch | defaulted |
| 9 | A new branch starts from the repository's default branch unless the user picks another branch in the create form | "default main. but it should let the user choose as well" | user |
| 10 | Overlap with d33b7dd4b4fe: shared work is the branch a new round starts from, which that thread builds now as always the repository default. A new round keeps the thread's chosen branch; this plan changes that thread's round start to use it, and is built after that thread merges (overlap card ba83054e-b828-e967-8490-0d8463fac8d8) | A `dev` thread's next round must not go to `main` unnoticed | user |
| 11 | Mockups agreed: question 256a0b0e-8482-c6e4-4d31-6358ee572315, group ga-ba86503d-b785-4d28-b9e5-a1024a5192fc, version gv-2b29ede1-f640-4e17-819b-552d9d729c3c. Files in order: `docs/plans/starting-branch/artifacts/mockup-picker-phone-v2.html` (New thread: find a branch, 390x1000, 299c919b-e90c-40e5-8f1e-9d5501e2f7a6); `docs/plans/starting-branch/artifacts/mockup-picker-desktop-v2.html` (New thread: find a branch, 1200x1000, 54b4f68a-1138-446e-aff0-85d89eab6196); `docs/plans/starting-branch/artifacts/mockup-create-phone-v2.html` (New thread: create a branch, 390x1050, accd1b84-f418-4777-b9b6-281610ea9bdc); `docs/plans/starting-branch/artifacts/mockup-create-desktop-v2.html` (New thread: create a branch, 1200x1050, 845be700-e4fb-41aa-9a85-9a661eddc7ae); `docs/plans/starting-branch/artifacts/mockup-settings-phone-v3.html` (Project settings: starting branch, 390x1000, cf8380dc-61a4-4385-a175-b1664a253da2); `docs/plans/starting-branch/artifacts/mockup-settings-desktop-v3.html` (Project settings: starting branch, 1200x1000, df07adaa-e3ad-41d2-9422-83462f5f25a1); `docs/plans/starting-branch/artifacts/mockup-settings-phone-create.html` (Project settings: create a branch, 390x1000, a873839d-a64b-4498-a572-a00152dcf541); `docs/plans/starting-branch/artifacts/mockup-settings-desktop-create.html` (Project settings: create a branch, 1200x1000, bc71bd81-5e2d-4cdb-9a9d-8e579031d409); `docs/plans/starting-branch/artifacts/mockup-multi-phone-v2.html` (New thread: multiple repositories, 390x1000, aff3b107-ab12-40eb-a0cd-1adcabd2edcf); `docs/plans/starting-branch/artifacts/mockup-thread-phone-v2.html` (Thread: starting branch, 390x800, a9f0e6dd-e087-4266-ace2-4c6918b03ed7); `docs/plans/starting-branch/artifacts/mockup-offline-phone-v2.html` (New thread: branches unavailable, 390x900, 0db3770b-639b-48fc-8501-2cd5b566f14b) | "this is good, but make sure the dropdown arrows aren't just characters when this is built" | user |
| 12 | Dropdown arrows in the build are drawn icons (SVG), never text characters such as ⌄ or ⌃; the mockups' arrow characters are placeholders | Same answer | user |
| 13 | The effective base stays in `default_branch`; a separate `base_branch` marks a choice. Alternative: a new field read by every consumer | The writers are few; about ten readers would each need the fallback, and one missed reader would target `main` | defaulted (planning assignment 85d3363d) |
| 14 | A switch replays the thread's own change onto the new base. Alternative: merging the new base in | From `dev` to `main`, a merge would carry `dev`'s other commits into the pull request, breaking Decision 3 | defaulted (planning assignment 85d3363d) |
| 15 | A switch has a local phase, then `--finish` changes the pull request and pushes once checks pass | Keeps the rule that nothing is pushed before its checks | defaulted |
| 16 | A dependent follow-up takes its parent's base branch, not the parent's own working branch; a package part takes the package's base | Stubs are cut from a base today (`openStub` passes none); later parts build on merged earlier ones | defaulted |
| 17 | Old worker branches (`wc-<id>-w<n>`) and `wc-tools/` branches are hidden too | They are also made by wheelchair | defaulted |
| 18 | After a switch the pull request shows the thread's work as one combined commit; the originals stay in a local backup | Conflicts at most once and nothing is lost | user |
| 19 | MAP.md's Not checked list is resolved by Evidence and the planning assignment's source reading, not by the map: creation and restart paths, settings pattern, follow-up and package creation, branch routes, version mismatch, assistant and project-lead starts, tests. GitHub's handling of a deleted base (closing or retargeting the pull request) is not relied on: S5 covers both | The mapper left the map partial | defaulted |
| 20 | Archive settles a pending switch before cleanup, as S7 says | Archive then sees an ordinary checkout on the thread's branch | defaulted |
| 21 | A finished round remembers its base, and a follow-up of that round uses it; `wheelchair_round` gets the same base option | Rereading the merged rounds work: later rounds can move to another branch, and native leads start rounds with that tool | defaulted |

## Evidence

Found by the lead from source; MAP.md is partial.

- The first lead start creates the checkout. `machine/service.js:1834-1848` fetches, then uses
  `input.base || origin/<repo default>`, and always reports the repo default back.
- `adoptLeadReceipt` (`viewer/app/sessions.js:497`) writes the reported default onto the thread on
  every single-repo start that reports one, so a chosen branch kept only in `default_branch` would be
  overwritten. A start with an existing `worktree` echoes the value sent (`machine/service.js:1774`),
  but a new verifier or worker checkout, a planning checkout (`:1693`) and an imported checkout
  (`:1833`) recompute it.
- Multi-repo starts recompute each member's default even for existing checkouts (`machine/service.js:1880`).
- These trust `thread.default_branch` or the member's: `viewer/app/pr-gate.js:21,52`,
  `viewer/app/auto-merge.js:161`, `viewer/app/cards.js:61,253-273`, `viewer/app/views.js:51,138`,
  `viewer/app/threads.js:963`, `viewer/app/remote-plan.js:17,30`, `viewer/app/comparison-media.js:100`,
  `machine/lib/multi-repo.js:51-60`, `viewer/app/live-restart.js:27,541`.
- `wc.js git pr` passes its arguments to `gh pr create` with no base (`machine/service.js:7335`), so GitHub's
  default is used unless the lead passes `--base`.
- `wc.js git` allows no reset or rebase (`machine/service.js:7309`); push arguments are not filtered.
- `session list` returns no base branch (`viewer/app/sessions.js:4780`), nor does the restart context
  (`viewer/app/threads.js:restartContextState`), so agents cannot learn it.
- Verification level is the closest existing pattern: per project, per thread, on New thread, in the
  handoff file (`viewer/app/handoff.js:25,130`), and in the assistant and project-lead commands
  (`viewer/app/assistant-actions.js:189`, `viewer/app/project-lead-actions.js:483,540`).
- Thread d33b7dd4b4fe merged as pull request 436 and is in this branch. It adds
  `machine/lib/thread-round.js`, whose lines 120-121 cut a round's branch from the repository default, and
  `viewer/app/rounds.js` and `round-start.js`. Round branches are named `wc/<name>-r<N>/<thread id>`.
  A finished round is frozen by `freeze` in `rounds.js` with its branch and pull requests but no base, and
  a follow-up finds the round it builds on with `builtOn`. A round starts through `wc.js round start` or
  the native tool `wheelchair_round` (`machine/lib/native/tools.js:296`).
- No route lists branches. `ls-remote` is already used on the machine (`machine/service.js:7708`,
  `machine/lib/project-tools.js:66`), and `project-tools.js:268` creates a remote branch safely with
  `--force-with-lease=refs/heads/<new>:`.
- Project tools, shared tools and the project lead use the repository default on purpose.

## Spec

Built on the merged rounds work (Decision 10, pull request 436).

**The base** below means the branch a thread's work starts from and its pull request targets.

```mermaid
flowchart TD
  A[Someone starts a thread] --> B{Was a branch picked for it?}
  B -- yes --> D[Use that branch]
  B -- no --> C[Use the project's setting, or GitHub's default branch]
  C --> E{Is the branch still on GitHub?}
  D --> E
  E -- no --> F[Say so, keep the message, offer the picker] --> E
  E -- yes --> G[Start from its latest commit]
  G --> H[Work, with the pull request aimed at that branch]
  H --> I{Asked to switch before it is merged?}
  I -- yes --> J[Move only this thread's changes, as one commit]
  J --> K[Check the moved work again]
  K --> L[Point the pull request at the new branch] --> H
  I -- no --> M[Merged]
  M --> N[The next round starts from the same branch unless another is chosen]
```

### S1. Which branch a thread uses

- The hub thread record owns it. `thread.default_branch` and each `multi_repo.repos[].default_branch`
  keep their present meaning, the effective base, and every existing reader stays unchanged. A new
  optional `base_branch` beside each is set only when a branch was chosen or a project setting supplied
  one. Absent means the repository default, detected at the first start.
- The base is fixed at the lead's first start. Later starts send every member's recorded base, chosen or
  not, the machine reports that value back, and `adoptLeadReceipt` fills an empty base but never changes a
  recorded one. Only a new round (below) and a switch (S7) change it.
- The machine also reports the repository's own default as `repository_default`, saved per member, for the
  header (S9).
- One function in `viewer/app/threads.js` resolves the choice once, before the lead's first start: the
  branch picked for this thread, else the project setting for that repository path, else none. It saves
  the result. Later setting changes do not touch it. Picking the repository default by name is a choice
  and overrides the setting.
- The hub sends `base_branch` to the machine as its own start input, per member for multi-repo
  (`sessionProject` in `viewer/app/sessions.js` and `validate` in `machine/lib/multi-repo.js` both drop
  extra member fields today and must carry it). It never replaces `input.base`, which workers use to
  start from the thread's branch.
- `createWorktree` and `createMultiWorktree` cut a new lead checkout from the freshly fetched base and
  report that base as `default_branch` in every return path (new, existing, planning, imported,
  verifier, worker). An existing checkout is never re-cut.
- `freeze` in `viewer/app/rounds.js` saves the finished round's effective base, per member. Before a round
  start or a switch changes the thread's base, the old base is written onto every finished round that has
  none, so rounds from before this feature keep theirs. Until then they read as the thread's present base.
- A follow-up can carry bases copied from its parent's members (`createStub` in `viewer/app/threads.js`),
  including one saved before this feature. The first start ignores copied `default_branch` and
  `base_branch` values and fills them from the table below. A branch picked for the follow-up itself is
  kept, so it is stored apart from the copied values.
- Restart, account switch and live restart keep the base. Session records' saved `multi_repo` carries it.

A branch picked for the thread itself, before it starts, wins in every row; the row gives the fallback.

| How the thread starts | Base |
|---|---|
| New thread | The picker's choice, else the setting |
| Saved idea | A branch picked when saving is kept; otherwise the setting when it is opened |
| Follow-up that depends on its parent | The effective base of the parent's round it builds on (`builtOn` in `viewer/app/rounds.js`), matched by repository path and read when it is opened; the setting for a repository the parent lacks |
| Independent follow-up | The setting when it is opened |
| Package part | The coordinator's effective base, matched the same way |
| New round of the same thread | The thread's effective base, per member, in place of `service.defaultBranch` in `machine/lib/thread-round.js`. `wc.js round start` and the native `wheelchair_round` tool can name another base (**Another base for a round** below), which replaces it for this and later rounds and counts as a choice. A round start in flight or finished keeps its resolved bases, and a retry of it naming others is refused; a refused start keeps none. Finishing the start saves the base on the hub thread and the machine's session records |
| Assistant or project lead `start` and `save-idea` | An optional `--base <branch>`, passed like `--verification`; else the setting |
| Imported handoff | The base in the file |

**Another base for a round.** `wc.js round start` takes a repeatable `--base <branch>`, or
`--base <alias>:<branch>` in a multi-repo thread; `wheelchair_round`, the hub route and the saved scope
carry the same values as `base`, an array of strings. When the user asked for another branch, the lead
puts it in the `round` scope of the question it offers. The app shows it with the scope, freezes it, saves
it on `next_round` with the rest, and uses it when that round starts, now or after the merge and whichever
lead starts it. The start instruction delivered to the lead and the saved offer given with a typed answer both name it.
A command whose `--base` differs from a frozen one is refused, like a different title, except for a member
whose frozen base was just refused as missing (S5); every other member keeps its frozen base. A request
without a frozen scope, such as a merged card's typed one, takes the command's `--base`.

A handoff file carries `base_branch` only when one was chosen, under a new file version written only in
that case, so other files still import on older hubs.

Project tools, shared tools, a project lead's own checkout and wheelchair's own updates keep using the
repository default.

### S2. Project setting

`project_base_branch`, a hub settings map from normalized repository path to branch name, beside
`project_repo_law`, with a `PUT` settings route like `project-repo-law` (a null value clears it). A
multi-repo project shows one row per member and shares each member's setting with its standalone
project. It affects only threads started afterwards and sends no notice to running threads.

### S3. Listing branches

- `machine/lib/branches.js` runs `git ls-remote --symref origin HEAD 'refs/heads/*'` in the project's
  repository on the project's machine and returns the repository default and the other names.
- It leaves out names starting `wc/`, old worker names (`wc-<thread id>-w<n>`) and `wc-tools/`.
- A hub-only machine route serves it; the hub route accepts only a project the app already knows on
  that machine.
- Nothing is cached as current. If the list cannot be read, the picker keeps the default choice
  selected and usable, says other branches couldn't be loaded, and offers Try again. Starting is still
  allowed; the machine checks the branch then (S5).
- The picker searches the full list and shows a count when it is cut.
- When the list loads without the saved or default choice, that choice stays visible, marked "no longer
  on GitHub".

### S4. Creating a branch

- The form takes a name and a source, preset to the repository default. The machine checks the name with
  `git check-ref-format --branch`, refuses names S3 hides, fetches the source by name, and pushes that
  exact commit with `--no-verify` and `--force-with-lease=refs/heads/<name>:`, so an existing branch is
  never moved. The new branch is then selected in the picker, or saved as the setting in Projects.

| Problem | Message |
|---|---|
| Invalid name | That isn't a valid branch name. |
| Hidden name | Names starting with wc/ are used by threads. Pick another. (naming the prefix that matched) |
| Exists | `dev` already exists. With a **Use it** button |
| Source gone | `<source>` no longer exists on GitHub. |
| No push rights | This machine's GitHub account can't push to this repository. |
| Refused by a GitHub rule | GitHub's rules don't allow creating `<name>`. With GitHub's reason |
| Offline | Couldn't reach GitHub. Nothing was created. |
| Lost reply | The machine reads the branch again: at the intended commit is success, else the error |

### S5. Starting, and a branch that is gone

- Before cutting a lead's checkout with a chosen base, the machine fetches that branch by name
  (`+refs/heads/<base>:refs/remotes/origin/<base>`), because a plain fetch keeps a stale copy of a
  deleted branch. If GitHub does not have it, the start fails: "`dev` no longer exists on GitHub. Pick
  another branch or create it again." A multi-repo message starts with the repository's name. Being unable
  to reach GitHub is a different message and never reported as a missing branch. No other branch is tried.
  The thread and the first message are
  kept. The thread page shows the message with the same picker, and choosing a branch retries the start.
- With any `base_branch` set, a start is refused with 503 when the machine's status cannot be read.
  A machine on another version is already refused, so an old one never ignores the field.
- A round start fetches the base the same way before it moves the checkout, and refuses an out-of-date
  machine (`outOfDate` in `viewer/app/ready.js`) as well as one without `thread_rounds`. If the base is
  gone, the round does not start and the lead asks in a `question`: create it again, or pick another with
  `--base`. A round saved to start by itself takes the existing refusal path and is asked the same way.
- A running thread whose base disappears keeps its checkout and work. `wc.js git fetch` without arguments
  still fetches everything it does today, then also fetches the base by name; `wc.js git pr` and a switch
  fetch it by name too. Each reports it missing with the same message. The
  finishing rules already fetch before merging the base in. The lead then posts a `question`: create it
  again, or switch (S7). If GitHub closed the pull request, the lead reopens it or opens a new one after
  the choice.

### S6. Pull requests and what agents know

- `wc.js git pr` adds `--base <effective base>` from the calling session's record (the member's with
  `--repo`). A caller's `--base` or `-B` naming another branch is refused, naming the right one.
- `pr-gate.js`, `auto-merge.js`, permits and build checks already compare against the effective base
  and need no rule change.
- `wc.js session list` and the restart context gain the effective base, per member for multi-repo.
- `protocol/app/lead.md` defines "the thread's base branch" once. Wording that means it changes from
  "default branch" in `lead.md`, `sub-lead.md`, `verifier.md`, `mapper.md`, `reviewer.md`,
  `repo-law.md` and `cards-lead.md`; wording about a repository's own default stays. Leads name the base
  in mapper, sub-lead and verifier briefs. Before: grep every "default branch" and `origin/main` in
  `protocol/` and decide each one.

### S7. Switching a running thread

**Command.** `wc.js session switch-base <branch> [--repo <alias>]`, then `--continue`, `--abort` or
`--finish <commit>`; `--repo` picks the member in all four. Only the thread's live lead may run it. The hub (`viewer/app/base-switch.js`) owns
the pending switch and the base, and saves each step before it happens, as `round-start.js` does for a
round. The machine (`machine/lib/base-switch.js`) does the git work. If the branch does not exist, the
lead asks in a `question` whether to create it, then runs
`wc.js session create-branch <name> [--from <branch>] [--repo <alias>]` (S4).

**Refused, changing nothing, when:**
- anything `refusal` in `viewer/app/round-start.js` covers is unsettled: a helper live, waiting,
  starting or with an unanswered start; a lead restart or replacement; a pending round; an open handoff
  or export; a running command or post-verification;
- an automatic merge attempt is running in this hub (one left without an outcome by a hub restart does not
  count; the pull request's own state decides);
- the thread's branch on GitHub has commits this checkout lacks (the lead merges them in first). This is
  judged on the same fetched tip that phase 1 saves for the push, never on a separate reading;
- that member's pull request is merged, or the thread fixes someone else's pull request;
- the thread is a package coordinator with an opened part, since later parts build on merged earlier ones;
- the branch is missing, hidden (S3) or already the base;
- the checkout has uncommitted changes, or a merge, cherry-pick, revert or rebase is in progress.

**While a switch is pending**, a round start, handoff, `done` and automatic merging are refused. The
pending mark and an automatic merge's start are both saved under the thread's lock, so only one can begin.
The machine
keeps the pending mark with the thread, and its `git()` handler refuses `push` and `pr` for every session
of the thread, so the direct route is covered too. No session but the lead starts until phase 1 is
complete.

**Phase 1, local.**
1. Fetch the new base by name, the old base, and the thread's own branch; save that branch's tip on GitHub.
   If the old base is gone, use its last fetched copy.
2. Keep the old tip at `refs/wheelchair/base-switch/<thread>/<operation>/before`.
3. Take the thread's own change: the difference between `merge-base(HEAD, origin/<old base>)` and HEAD's
   files. Detach at `origin/<new base>` and replay it as one commit whose message lists the original
   commits' subjects. The thread's branch does not move yet. With no change of its own, there is nothing
   to replay.
4. When clean, move the thread's branch to the result, and save the new base on the hub thread and the
   machine's session records.

A thread whose branch was never pushed is finished here. Otherwise helpers may start again, so the lead
can verify and commit fixes on the moved branch.

**Conflicts.** The command lists the files. The lead edits them and runs `--continue`, which stages
them, refuses leftover conflict markers and commits. If the new base already contains the whole change,
the command says so and aborts.

**Phase 2, `--finish <commit>`,** once that commit has the checks S8 requires. It is refused unless the
commit is the branch's tip, the checkout is clean and nothing is unsettled (the first two refusals above).
1. Save the commit and the pull request's current base.
2. Change an open pull request's base on GitHub. If it has merged meanwhile, stop, say so and tell the lead
   to run `--abort` and follow the merged path.
3. Push only the thread's branch at that commit, with `--force-with-lease` naming the tip saved in
   phase 1, never a later one, so a commit someone pushed since is not overwritten.
4. Clear the pending switch.

If step 3 fails or its reply is lost, read the remote branch before anything else. At the saved commit:
the push worked, carry on. At the old tip: put the pull request's base back and stay pending. Unreadable,
moved by someone else, or the base could not be put back: change nothing more, stay pending and say
which. Running `--finish` again starts from this same reading. When someone else moved the branch, the
message tells the lead to `--abort`, merge their commits in and switch again.

**`--abort`** is available whenever GitHub does not have the moved branch, including after a `--finish`
that stopped. It puts back the pull request's base if that changed, saves the present tip and any
uncommitted edits at `.../after`, restores the old branch and base, and names that ref when it holds
anything new. Once GitHub has the moved branch, only finishing is possible.

**Protected files.** Files that were ignored when a thread moved to another base, by a switch or by a new
round, are protected for the rest of the thread; a folder a rule ignores as a whole protects everything in it, also files that
come later and also when it holds tracked files. Those tracked files stay ordinary files.
They stay on disk. Agents never publish them, and no permission is saved: every answer is read from git.
- A commit of a folder leaves out, and names, a protected file that `HEAD` does not hold; naming one refuses
  the commit. This holds in every checkout of the thread. A file `HEAD` and the index
  both hold is edited as usual.
- `wc.js git merge`, `cherry-pick`, `revert` and the native worker merge refuse, before anything happens, when
  they would newly bring one in. Merging the thread's own base works, also when it tracks such a path.
- A pick, revert or squash merge is also refused, by contents, on a branch that holds the path: when a commit it brings
  touches a protected file which that commit's own unpublished history added, unless contents and mode are those `HEAD`
  has. Arguments whose commits cannot be worked out are refused.
- What a check cannot read is refused, never taken for "nothing found". The checks read git with the settings that change its
  output or meaning switched off, and accept only output of the expected shape. While a member has protected files, a merge takes
  only listed options in full, as a pick or revert does, `--continue`, `--abort`, `--quit` and `--skip` only alone, and only
  revisions that resolve; the settings that would change what the command does are switched off for it. A thread without
  protected files runs git as before.
- While a merge, cherry-pick, revert or switch is stopped, a protected file that only one side holds is
  accepted only with that side's exact contents and mode. Otherwise the commit or `--continue` is refused, or a
  folder leaves the file out. The push check looks at such merges on its own.
- A push, `pr`, `--finish` and a handoff are refused when an unpublished commit adds one, unless the thread's
  branch on GitHub, read at that moment, holds that path with exactly the same contents and mode. So a shared file
  edited but not pushed before a switch stops `--finish`: abort, push the edit and switch again.
- While a member has protected files, `wc.js git push` accepts only `origin`, one explicit refspec whose source is
  `HEAD` or the checked-out branch, and a short list of plain options. Any other form is refused before git runs,
  naming the right command; the lead posts a `command` card for it. Git is given the checked-out branch's full name, so
  no other ref is sent in its place, and the checks ignore replace refs.
- Undoing a switch never puts into git a protected file whose contents match neither side. It is saved as a private
  copy outside git, beside the switch journals, before anything is removed; the answer names the files and the folder.
  Nothing deletes the copies.
- A switch that moved anything and is then undone or contained leaves the thread's protection on: what was in force during the
  switch, plus every file on disk that the new base ignored and the old side does not track, stays protected for the rest of the
  thread. A switch refused before it moved adds nothing. An abort keeps the same files on disk and the same `git status`, and a
  second switch starts normally. When the kept commits add a protected file, the answer names it and says not to bring them back
  whole: the other changes are done again on the old base, then the thread is switched again.
- Undoing a switch also asks what the old base's rules ignore. Such a file written during the switch is copied outside git, named in
  the answer, left out of the uncommitted work kept at `.../after`, protected from then on, and stays on disk where it was. A path the old side
  tracks and the new base ignores, with other contents written during the switch, is copied and named too; the old branch's version
  takes its place on disk. The answer tells the two apart. The rest of the kept work can be brought back and pushed.
  A file the new base holds, also one merged in during the switch, leaves the checkout with it; other contents written over one that the
  old base ignores are copied and named, so the next switch starts.
- Archive never puts into git a protected file its commit would newly add. It copies the file outside git the same way,
  before anything is committed or removed; if a copy fails, that checkout is kept unchanged. The archived thread's page and
  a reopened thread's lead name the files and the folder. Nothing is put back by itself.
- Before a switch moves anything, the push check reads the thread's own unpublished commits. A refusal says to ask the
  user about the named file.
- When one is meant to be shared, only the lead asks: a `command` card with the exact commit and push of that
  one file, which names it and says who will see it. A pending switch is finished first.

**Restarts and Archive.** Repeating a command joins the running one or resumes it from the saved step and
what git and GitHub show. The restart context names a pending switch. Archive settles it first. If
`--finish` never began, it aborts without asking GitHub. Otherwise it reads GitHub: abort when the moved
branch is not there, finish the bookkeeping when it is, and keep cleanup pending when GitHub cannot be read.

**Multi-repo.** Each member has its own pending switch, and several may be pending together, so they are
checked once and then finished one by one. Merged members keep their base.

### S8. What a switch means for the thread's work

| Step | What the lead does |
|---|---|
| Idea or planning | Let helpers finish, switch, recheck affected map areas on the new base |
| Review | Stop reviewers, mark the round abandoned, switch, recheck the Spec's code claims, review again |
| Approved, not started | Retract the approval, switch, recheck the Spec, post a new approval |
| Building | The sub-lead stops at a task boundary with workers merged and is stopped; switch; a fresh sub-lead continues from PLAN.md |
| Verifying, or done but not merged | Switch, verify again, post a new `done` |
| Merged | Refused. A new round can start from another branch with `--base`; the lead first says that already merged work does not come along |

After a switch, earlier full runs, verifier results, comparison captures and `done` heads count as
history, never as evidence for the moved commit. `full` threads need a fresh verifier and a full run of
the moved commit before `--finish`; members switched together are checked together, and a change to any
of their tips, including an abort, needs that check again before another is finished; `quick` and `skip` follow their own rules. Repo law is read at the
new merge-base. The lead tells the user what moved, any conflicts and what was checked again.

### S9. Screens

The agreed mockups below. The New thread field is **Start from**, between Project and Group; Projects
settings has **Starting branch**. The thread header shows "on <branch>" only when the base differs from
`repository_default`. An unopened stub's edit form has the same picker. Without a choice it shows
the fallback as its own option, such as "Project default (`dev`)", and saves a branch only when one is picked. Changing machine or project reloads the choice. Every dropdown arrow is a drawn
SVG icon. The list works by keyboard and screen reader like the page's other controls.

### Mockups

The build matches these, except that every dropdown arrow is a drawn SVG icon, never a text character.

| File | Screen | Size |
|---|---|---|
| `docs/plans/starting-branch/artifacts/mockup-picker-phone-v2.html` | New thread: find a branch | 390x1000 |
| `docs/plans/starting-branch/artifacts/mockup-picker-desktop-v2.html` | New thread: find a branch | 1200x1000 |
| `docs/plans/starting-branch/artifacts/mockup-create-phone-v2.html` | New thread: create a branch | 390x1050 |
| `docs/plans/starting-branch/artifacts/mockup-create-desktop-v2.html` | New thread: create a branch | 1200x1050 |
| `docs/plans/starting-branch/artifacts/mockup-settings-phone-v3.html` | Project settings: starting branch | 390x1000 |
| `docs/plans/starting-branch/artifacts/mockup-settings-desktop-v3.html` | Project settings: starting branch | 1200x1000 |
| `docs/plans/starting-branch/artifacts/mockup-settings-phone-create.html` | Project settings: create a branch | 390x1000 |
| `docs/plans/starting-branch/artifacts/mockup-settings-desktop-create.html` | Project settings: create a branch | 1200x1000 |
| `docs/plans/starting-branch/artifacts/mockup-multi-phone-v2.html` | New thread: multiple repositories | 390x1000 |
| `docs/plans/starting-branch/artifacts/mockup-thread-phone-v2.html` | Thread: starting branch | 390x800 |
| `docs/plans/starting-branch/artifacts/mockup-offline-phone-v2.html` | New thread: branches unavailable | 390x900 |

### Owners

| Rule or state | Owner | Callers |
|---|---|---|
| Project setting and its lookup | `viewer/app/settings.js`, beside `projectRepoLawFor` | routes, S1 resolver |
| Resolving a thread's choice | one function in `viewer/app/threads.js` | create, open, packages, assistant, project lead |
| Cutting from and reporting the base | `machine/service.js` `createWorktree`, `createMultiWorktree` | every session start |
| Listing, creating, fetching by name, hidden names | new `machine/lib/branches.js` | machine routes, starts, rounds, switches |
| Base on pull request creation | `machine/service.js` `git()` | `wc.js git pr` |
| Pending switch, pull request base, saving the new base | new `viewer/app/base-switch.js` | `wc.js session`, restart context, done and handoff refusals |
| Git half of a switch | new `machine/lib/base-switch.js` | hub base switch |
| Picker and create form | one shared page script | New thread, Projects, failed-start card |
| Switch procedure for agents | `protocol/app/lead.md` | the other role files point to it |

Update `viewer/app/API.md`, `machine/API.md`, the machine and viewer routers, and the guide pages
`README.md` (index), `threads.md`, `projects-and-tools.md`, `multi-repo.md` and `pull-requests.md`.

### Not doing

Moving merged work; merging `dev` into `main`; switching a fix to someone else's pull request; switching a package once a part is open; deleting
or renaming branches; a branch choice for project tools or shared tools.

### Validation

Viewer paths below are given from the repository root; drop the `viewer/` prefix in `npm --prefix viewer`
commands. Browser runs add `--project=chromium`. Run with `node test-support/supervised-run.js --timeout-ms 600000 --label <name> -- node --test <files>`
for machine files, `npm --prefix viewer test -- <file>` and `npm --prefix viewer run test:browser -- <file>`.

| Item | Extend |
|---|---|
| S1, S5 checkout, stale `origin/dev`, refusal; S6 `--base` | `machine/test/char-service-branches.test.js` |
| S1 multi-repo | `machine/test/multi-repo-workspace.test.js`, `viewer/test/multi-repo-projects.test.js` |
| S1 planning checkout, restart | `machine/test/planning-sub-lead.test.js`, `machine/test/service-live-restart.test.js`, `viewer/test/app-live-restart.test.js` |
| S1 new, saved, follow-up, package, assistant, project lead | `viewer/test/app-new-thread.test.js`, `app-new-stub.test.js`, `app-packages.test.js`, `assistant.test.js`, `app-project-lead-parity.test.js` |
| S1, S5 rounds | that thread's `viewer/test/app-round-start.test.js` real hub and machine fixture: a `dev` thread starts round 2 at freshly fetched `dev`; an out-of-date machine and a missing base refuse before the checkout moves; `--base` from `wc.js`, and `base` from `wheelchair_round` through the file's existing real native-lead fixture, both change the checkout and the saved base; a round saved for after the merge with `dev` shows `dev` in its public scope and in the instruction a replacement lead gets, and starts there with no `--base`; a different `--base` is refused; with two frozen member bases and one missing, replacing that one keeps the other; after round 2 moves from `main` to `dev`, a follow-up of round 1 starts from `main`, single and multi-repo, also when round 1 finished without a saved base or the follow-up already carries copied ones |
| S1 base stays put | `viewer/test/app-new-thread.test.js`: a later start after the repository default is renamed keeps the recorded base, single and multi-repo |
| S5 failed start | `viewer/test/app-new-thread.test.js`, `app-new-stub.test.js`: message shown, another branch picked, the first message delivered once |
| S1 handoff | `viewer/test/app-handoff.test.js`, `app-handoff-import.test.js`: files without a choice (plain and with a gallery) keep today's version and shape; a file with one uses the new version and survives import |
| S2 | `viewer/test/app-settings.test.js` |
| S3, S4 against a local bare remote | `machine/test/projects-setup.test.js` |
| S6 agent-facing text and list output | `viewer/test/protocol-rules.test.js`, `wc-cli.test.js` |
| S7 git half | new `machine/test/base-switch.test.js`, real temporary repositories: `dev` to `main` leaves out `dev`'s other commits; old-base merges, a worker merge and a conflict fix keep exactly the thread's change; conflict then continue; conflict then abort; a killed process resumes; a moved remote branch is not overwritten; abort after new commits keeps them at `after`; a lost push reply is read back |
| S7 hub half | `viewer/test/app-done-gate.test.js`, `app-auto-merge.test.js`, plus a hub test file for the new module |
| S9 | `viewer/test/app-new-thread.spec.js`, `app-repo-law.spec.js`, `app-thread-header-menu.spec.js`, Chromium only |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A thread handed to another machine, switched there and handed back is not imported over the copy left behind; the import says both moved on and changes nothing | Needs a handoff, a switch after it and a handoff back; nothing is lost and importing elsewhere still works (`viewer/app/handoff-import.js:58`) | review-round-1 |
| A thread with no chosen branch that is handed off after the repository's default branch is changed records the new default on import | Needs a default-branch change and a handoff of unfinished work; the header or a refused `done` shows it and a switch corrects it | review-round-2 |
| A round start saved just before the hub stops is resumed against a machine downgraded to a version without bases, and cuts from the repository default | The start was only saved after that machine passed the version check, so it needs a downgrade during an interrupted start | review-round-4 |
| Someone merges on GitHub in the seconds between a switch changing the pull request's base and its push | Two actors inside a few seconds; no order of the two steps removes it both ways | planning |
| A pull request opened before any `done` card recorded it is not found by a switch: a merged one is not refused there, and an open one keeps its base | Needs a switch between opening the pull request and the `done` that follows; `--finish` says to change the base with `gh pr edit` | build |
| A native lead started before thread rounds existed is told to restart before it can switch | Needs a lead older than the rounds release still running; restarting it is the existing advice | build |
| A multi-repository native lead launched before this update and still running after it cannot use its document tool until relaunched | Needs a lead that spans the update; nothing is lost | build |
| A switch started between Archive settling the last one and its cleanup | Two actors in a window of moments | build |
| `create-branch` repeated after a lost reply can say the branch already exists | Needs a lost reply; the branch is there and the next command works | build |
| A restore interrupted by a crash with new files written before the retry; the thread's branch renamed during a pending switch; a second `--finish` with a newer commit after an earlier push landed unread | Each needs two unlikely events together | build |
| The old base is rebased on GitHub during the thread and the thread is then switched: old-base commits can come along | Needs a rewritten shared branch and a switch; the moved commit's message lists the commits it holds and `--abort` undoes it | verification-1 |
| A helper started in the seconds a `--finish` is running is not noticed by it | A race of seconds between two commands of the same lead | verification-1 |
| A follow-up whose parent sat on the repository default, opened after that default changed on GitHub, starts from the new default | Needs a default-branch change between the two threads | verification-1 |
| After an interrupted push that did land and a collaborator’s push on top of it, an abort goes ahead when GitHub lists the branch but the fetch right after fails; the thread and the pull request go back to the old base while GitHub keeps the moved branch | Needs a lost push reply, someone else’s push and a failed fetch together | verification-2 |
| An abort goes ahead after a push that landed with its reply lost, a collaborator’s push on top of it, when the new base already contained the old published tip; the thread and the pull request go back to the old base while GitHub keeps the moved branch | Needs a lost push reply, someone else’s push and that shape of history together | verification-3 |
| During a switch: the new base's `.gitignore` re-includes with a `!` rule a file the old base ignored, so it counts as untracked; a file the old branch tracks is replaced by a folder, whose ignored contents an abort drops; a crash in the middle of an abort whose retry cleans a file only the new base ignored, or in the middle of `--continue` whose retry leaves a file unnamed | Each needs an unusual ignore rule, a file turned into a folder or a crash inside one command, on top of a switch | verification-3 |
| The connection is lost between the checks and the push of `create-branch`, then works again: the refusal names a GitHub rule | Needs a drop inside one command; nothing is created and the real error is shown beside it | verification-5 |
| After a finished switch or a round on another base, a private file is already in an unpublished commit made with raw git: the push stays refused and an agent has no way to take the file out of history, so it stops and asks the user | Needs a git write our rules forbid and a private file in it; nothing is published, and a later switch is refused before it moves anything; a pick onto a branch that holds the path was a leak; refused since R17. The lead decided against a command for it | verification-5, corrected by verification-12 |
| After a finished switch or a round on another base, a file only the old base ignored counts as an uncommitted change for a handoff, which is refused until it is moved out | Needs a move between branches with different ignore rules, such a file on disk, and then a handoff; it only refuses. Archive copies such a file outside git and never commits it (R18), so another thread that brings the archived commit in finds no private file there. No commit from before R18 exists | verification-5, corrected by verification-12 |
| After a finished switch or a round on another base, the new base later tracks a file at the path of a file ignored before the switch: if the private contents are put over it, a folder commit and a push publish them, since the last check reads only added files. The same holds for private contents put directly over any protected file the branch holds, also when Archive, a round's save or an abort's backup puts them in a local commit that is then pushed after a reopen, or picked and pushed (each run): no check can tell that from an ordinary edit. The same when such contents are committed over a file merged from the new base during a switch, the switch is undone, and the kept work is merged back and pushed | Collin's choice (card 3679fcf6-3d28-12c2-54ab-2b5e7d2ccdaf): needs a tracked file arriving at that exact path and the private contents put over it | user, verification-6 |
| In that same state, a new round saves the private contents in its local commit and replaces the file on disk | Collin's choice (card 3679fcf6-3d28-12c2-54ab-2b5e7d2ccdaf): the same rare start; the round itself sends nothing, but a pick of its saved commit onto a branch that holds the file, then a push, publishes the contents (run). The lead confirmed the card covers this longer route of the same risk | user, verification-6 |
| A merge, cherry-pick or revert brings in the removal of an ignore rule: the file it hid becomes visible and a later folder commit can take it | Plain git does the same and this build did not add it | verification-6 |
| The native document and edit commits do not refuse a protected file, so a push after one is refused | Needs the old base to have ignored that exact path; it only refuses, a later switch too | verification-6 |
| A round to another base that is refused and rolled back keeps its new list in force: a file no longer ignored on purpose is then left out of a folder commit | Needs a refused round and then a removed ignore rule; nothing is lost or published, and Collin can publish the file with a command card | verification-8 |
| A thread edits a file its base tracks under a listed folder, then switches to a base without that file and keeps the edit: the push is refused, also after switching again | Needs two switches and an edit to such a file; it only refuses, and `--abort` puts the work back; lead.md says to stay on the old base and ask the user | verification-9 |
| A `refs/remotes/origin/*` ref written on purpose, with raw git or `wc.js git fetch . HEAD:refs/remotes/origin/x`, can hide an unpublished commit from the push check | Tampering, and it also needs a commit that already holds the protected file | lead-check |
| The old base's rule names a whole folder and the new base tracks files in it: committing that folder by its own path fails with git's "ignored" message | Needs that shape of rule and base; committing `.` or the file works, and nothing is lost or published | verification-7 |
| Finishing unusual stopped states: an octopus merge is compared with its first head only, a `revert -m 2` with parent 1, a file a rename merge puts under a protected folder with mixed contents is refused, and an abbreviated `--continu` is read only by the push check | Each needs an unusual git command on top of a protected path. Run again in verification-12: the push refuses the octopus merge and a `merge --continu`, and `cherry-pick` does not accept `--continu`. A `revert -m 2` on a branch that holds the path was a leak; refused since R17 | lead-check, corrected by verification-12 |
| After a conflicted `merge --squash` or `cherry-pick -n`, a folder commit takes in a private file written at a conflicted protected path `HEAD` does not hold, or a new round saves it in its local commit and takes it off the disk | Needs one of those two commands, a conflict on a protected file the thread had deleted, and a private file written there; the push refuses it, and so does a later switch | verification-11 |
| After a switch, the new base's `.gitignore` re-includes a protected file with a `!` rule: a folder commit takes it in while the note says it was left out | Needs that rule in the new base and such a file on disk; the push refuses it, and so does a later switch (run again). Picking that commit onto a branch that holds the path was a leak; refused since R17 | verification-11, corrected by verification-12 |
| Try on this computer keeps a backup of Collin's own changed files as a ref in the same repository; a merge of it could bring in a changed file the thread had deleted, at a protected path | No agent is told about that ref, it cannot be pushed by name, and an added protected file in it is refused. A changed file the branch holds goes out after a merge, pick or squash, like any edit of it. Run with a ref of the same shape, not with the feature itself | lead-check, corrected by verification-12 |
| The Windows copy keeps snapshots under `refs/wheelchair/conflicts`, `refs/wheelchair/<key>/base` and `refs/wheelchair/<key>/windows`, which can hold a protected file; merging one is refused, and one picked into the thread is an added file, which the push and a later switch refuse, and where `HEAD` holds that path the pick itself is refused since R17 | Needs a private file in the Windows copy and an agent that picks an internal ref. Run with refs of the same shape, not with the feature itself | lead-check, verification-12 |
| Undoing a switch: a protected file neither base nor `HEAD` holds, staged with raw git and changed on disk since, keeps its version on disk, but the staged version is not saved | Needs `git add -f` of a protected file, which our rules forbid, then another edit and an abort | R16 |
| Another thread picks a native edit or document commit of a protected path and publishes it | An agent wrote those contents itself; they are not a private file lying on disk. The way was run with Archive's commit, not with these two | lead-check |
| An agent deliberately copies a private file's text into a message, description or another file, for example with `wc.js git pr --body-file <file>` | The agent has to choose that file's text itself, and `--body`, a commit message or a card would do the same; no check on files can tell | lead-check |
| A protected file published with raw git and then removed on GitHub is published again by the thread's next push, since its commit still counts as public | Needs a raw push of the file and a deliberate removal on GitHub | verification-14 |
| A pre-commit hook that runs `git add -A` puts protected files into a local commit; another thread that picks that commit publishes them | Needs such a hook and a pick from another thread; the thread's own push is refused | verification-14 |
| The checkout is made again at another path with raw git, a private file is put back by hand and a round starts: its saved commit holds the file, and another thread that picks it publishes it | Needs raw git and a pick from another thread | verification-14 |
| An ignored file whose name is not valid UTF-8 leaves a moved switch that can be neither finished nor undone | Needs such a name; nothing is published | verification-14 |
| The machine service is killed between two saved steps at the start of a switch, a file only the old base ignores is written before the switch is run again, and a folder commit and a push then publish it | Needs a crash at that moment and a new private file before the retry | verification-14 |
| A thread's own `.gitignore` edit that was not merged is gone after a new round on the same base, so the file it covered is published by a folder commit and a push | Not caused by this build: the same happens on the comparison commit `1ce85a268` (run). On the Done card as something to start a thread about | verification-14 |
| A file created after the thread moved to another base, which only the old base would have ignored, is an ordinary file: a folder commit and a push publish it. The same for a new file in a folder whose rule names its contents, like `out/*` with `!out/.gitkeep` | Accepted by Collin (card 1e22a5f2-3ee6-ded3-7f3a-dd01a78b5644). A thread that was always on that base does the same | user |
| The user's own git excludes file covers a file that the old base tracks in a folder it ignores as a whole: private text written there during a switch is copied out by an abort, but also stays in the kept work, and a pick of it with `-X theirs` and a push publish it | Needs that setting and that option; a plain pick stops on a conflict. On the Done card | verification-15 |
| A tracked file with a line break in its name, in a folder the old base ignores as a whole, lets a folder commit take a file whose name differs only there | Needs such a name; the push refuses it, so nothing is published | verification-15 |
| Undoing a switch copies a whole folder that only the old base ignores file by file, when it was written during the switch: 4,000 files took 16 seconds, and beyond the hub's five minutes the lead has to run the abort again | Needs a build or package folder that one base ignores and the other does not, filled during the switch; the repeat rejoins the running abort and nothing is lost | R20 |
| `merge --squash` or `cherry-pick` of the new base's newer commit during a switch, or `merge --squash` of the whole kept tip after an abort, brings in the new base's own files that the old base ignores: they stay on disk outside the commit, and the next switch or round to that base is refused until they are moved or removed | Needs that way of merging, such a file and another switch; a switch's refusal names the files, nothing is lost or published, and a normal merge or pick works (run) | R21 |
| A `!` rule of the new base takes in again thousands of files the old base ignores: an abort names those on git's command line, which can be too long | Needs both rules and thousands of long names; the abort then stops with git's error | R21 |
| A protected file whose folder is renamed after the move is an ordinary file at its new path: a folder commit and a push publish it | Accepted by Collin (card 1e22a5f2-3ee6-ded3-7f3a-dd01a78b5644). A thread that was always on that base does the same | user |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Start a browser thread and open a saved idea on a deleted branch, then pick another in the recovery picker: the same thread opens on the new branch and the first message arrives exactly once | review-round-1 |
| C2 | Run a switch through a real hub and machine against a temporary remote, with a two-member thread that has one merged member: only the chosen member's branch and base move, a new helper gets that base, push, handoff, `done` and automatic merging are refused while pending, and an interrupted `--finish` resumes at the checked commit | review-round-1 |
| C3 | Archive a thread after phase 1 and before `--finish` with GitHub unreachable, through a real hub and machine: the old base and branch are restored, later work is kept at `after`, and only then does cleanup run | review-round-3 |
| C4 | A round start with `--base dev` completes but its reply is lost, then the same decision is retried with `--base main`: refused, with the checkout and saved base still on `dev` | review-round-3 |

## Review Rounds

### Round 1 — 2026-12-25

**Lanes:** claude / opus (intent); second family (mechanics); cross-family: yes.

**Input:** `412016f18052b1f61a9a7872a3c22589dc5f9410`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

**Outcome:** unclean.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | A new round on a deleted base has no way to pick another | upheld | S1, S5: `round start --base`; the lead asks |
| intent | major | Switching a coordinator splits a package | upheld | S7 refuses once a part is open |
| intent | minor | Parent base undefined for a different repository set | upheld | S1: matched by path, else the setting |
| intent | minor | Header has no field for the real default | upheld | S1 `repository_default`, S9 |
| intent | minor | Opening a saved idea does not show its branch | upheld | S9: picker in the edit form |
| intent | minor | A loaded list hides that the saved branch is gone | upheld | S3 marks it |
| intent | minor | Multi-repo message does not name the repository | upheld | S5 |
| intent | minor | Abort contradicts a merge during finish | upheld | S7 abort rule rewritten |
| intent | minor | No test for failed-start recovery | upheld | Validation |
| mechanics | blocking | Abort is disabled when finish needs it; Archive during finish | upheld | Same rewrite; Archive rule in S7 (counted once with the intent finding) |
| mechanics | blocking | Abort can lose work done after phase 1; finish must push the checked commit | upheld | `after` ref; `--finish <commit>` |
| mechanics | major | A lost push reply can roll back a push that worked | upheld | S7 reads the remote first |
| mechanics | major | Unsettled starts are not covered; round start both ways | upheld | S7 reuses `refusal`; rounds refused while pending |
| mechanics | major | Automatic merge and exports under way; machine push refusal | upheld | S7 |
| mechanics | major | A later start can still overwrite an unchosen base | upheld | S1: fixed at first start |
| mechanics | major | Rounds have their own compatibility gate | upheld | S5, Validation |
| mechanics | major | Handoff out, switch there, handoff back fails | accepted-risk | Rare path; refused without loss |
| mechanics | major | Running threads can use a stale base | upheld | S5 names the operations that fetch it by name |
| mechanics | minor | Recovery picker opens the thread once | check-once-built | C1 |
| mechanics | minor | Switch through both halves | check-once-built | C2 |
| mechanics | minor | Handoff compatibility cases | upheld | Validation |
| mechanics | minor | Command paths, Chromium flag, guide index | upheld | Validation, Owners |

### Round 2 — 2026-12-25

**Lanes:** claude / opus (intent); second family (mechanics); cross-family: yes.

**Input:** `b3ca97fe6d9003e66fcd4cf7a6b2a0dc529d38e2`. **State:** reserved.

**Changed since Round 1:** S1 (base fixed at first start, `repository_default`, parent and package matching, `round start --base`), S3 (missing choice marked), S5 (repository names, unreachable versus missing, rounds, running threads), S7 (rewritten), S8 merged row, S9 saved idea, Not doing, Validation, Accepted Risks, Check Once Built.

**Outcome:** unclean.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | A picked branch on a dependent follow-up is unclear | upheld | S1: a pick wins in every row |
| intent | minor | Edit form could save an unpicked setting | upheld | S9 |
| intent | minor | No warning that merged work stays behind | upheld | S8 |
| intent | minor | Finish stops on a merge without a next step | upheld | S7 phase 2 |
| intent | minor | Second automatic-merge check is redundant | upheld | Cut |
| intent | minor | Multi-repo switches one at a time | upheld | S7: several may be pending together |
| intent | minor | Decision 20 out of date | upheld | Points to S7 |
| both | major / minor | A merge attempt interrupted by a hub restart blocks switching | upheld | S7: only an attempt running now counts |
| mechanics | blocking | Finish's lease could cover a collaborator's new commit | upheld | S7: the lease is the tip saved in phase 1 |
| mechanics | major | Handoff after the repository default changes | accepted-risk | Rare path |
| mechanics | major | Named fetch must not replace the ordinary one | upheld | S5 |
| mechanics | minor | Archive asks GitHub when nothing was sent | upheld | S7 |
| mechanics | minor | A round retry could use another base | upheld | S1 |

### Round 3 — 2026-12-25

**Lanes:** claude / opus (intent); second family (mechanics); cross-family: yes.

**Input:** `0e44aae6b2fe02e8f09e7e8af56ee8e1ef32eaee`. **State:** reserved.

**Changed since Round 2:** S1 (a pick wins, saved round bases), S5 (ordinary fetch kept), S7 (refusals, remote tip saved in phase 1, merged during finish, Archive, multi-repo together), S8 merged row, S9 edit form, Decision 20, Accepted Risks.

**Outcome:** clean.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Saved round bases conflict with picking another base | upheld | S1 |
| intent | minor | `--repo` unclear on the other command forms | upheld | S7 |
| intent | minor | No way out named when someone else moved the branch | upheld | S7 |
| mechanics | blocking | The lease tip and the refusal check could read different tips | downgraded (minor) | Needs a push landing between two reads inside one command; S7 already refuses extra remote commits. Wording now requires one reading |
| mechanics | major | Members checked together can be finished after one changes | downgraded (minor) | `lead.md` already accepts `verified` only when every member matches the verified commits, so a mismatch is caught before `done`; S8 now says to check again |
| mechanics | minor | Archive after phase 1 with GitHub unreachable | check-once-built | C3 |
| mechanics | minor | Lost reply, then a retry with another base | check-once-built | C4 |

### Round 4 — 2026-12-25

**Input:** `e4e27c681933f0d29ed9712170679732050655fc`. **State:** reserved.

**Changed since Round 3** (`git diff 0e44aae6b e4e27c681 -- docs/plans/starting-branch/PLAN.md`): the round 3 fixes in S1, S7 and S8, C3 and C4; then, after pull request 436 merged, S1 (follow-up uses the base of the parent's round it builds on, `freeze` saves a round's base, `wheelchair_round` option, when the lead passes `--base`, where a round start saves the base), Evidence, Decision 21, the rounds row in Validation.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Outcome:** unclean.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Rounds finished before this feature lose their base when a later round moves | upheld | S1: old base written onto them first |
| both | major / minor | A saved next round can lose the branch the user asked for | upheld | S1: Another base for a round |
| mechanics | major | A multi-repo follow-up copies the parent's later bases | upheld | S1: copied without bases; Validation |
| mechanics | major | A resumed round start skips the version check | accepted-risk | Rare path: needs a machine downgrade during an interrupted start |
| mechanics | minor | Native `--base` test mocks the receiver; field shape undefined | upheld | S1 names `base`; Validation uses the real fixture |

### Round 5 — 2026-12-25

**Input:** `a17602fc7bc8a132c18dd40a8e719d904df7eb7e`. **State:** reserved.

**Changed since Round 4:** S1 (Another base for a round; old bases written onto finished rounds; follow-ups copied without bases), the rounds row in Validation, one Accepted Risk.

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Outcome:** clean.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | A command's `--base` can override the approved branch | upheld | S1: refused, except for a missing base |
| intent | minor | Independent follow-ups can copy the parent's bases too | upheld | S1: any follow-up |
| mechanics | major | Replacing one missing member base could drop another's | downgraded (minor) | The table already sets the base per member; needs two chosen branches with one deleted. S1 now says the others stay |
| mechanics | major | Follow-ups saved before this feature carry copied bases | downgraded (minor) | The table already gives the right base; only old unopened multi-repo follow-ups whose parent later moves are affected. S1 now ignores copied values at first start |
| mechanics | major | The typed-answer offer could omit the base | downgraded (minor) | "Yes, on main" is a condition, which `lead.md` never accepts as approval, and the question shows the branch. S1 now names this copy too |
| mechanics | minor | The saved-round test could pass without the branch being shown | upheld | Validation |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: Machine: list, create and fetch branches (S3, S4, S5 fetch by name) | `machine/lib/branches.js`, its routes in `machine/service.js`, `machine/API.md`, `machine/AGENTS.md`, `machine/test/projects-setup.test.js` | Standard (gpt-6.1-terra), effort high | worker-4 | Spec Validation rows for its items | done |
| T11 | tricky: Machine: cut checkouts from the chosen base and report it; `--base` on pull requests; fetch checks (S1, S5, S6) | `machine/service.js`, `machine/lib/multi-repo.js`, `machine/API.md`, `machine/test/{char-service-branches,multi-repo-workspace,planning-sub-lead,service-live-restart}.test.js` | Standard, Claude | worker-11 | Spec Validation rows for its items | done |
| T2 | Hub: project setting, branch routes, saved round bases (S2, S3, S4) | `viewer/app/{settings,routes,rounds}.js`, `parseBases` in `threads.js`, `viewer/app/API.md`, `viewer/test/{app-settings,app-repo-law,app-rounds}.test.js`, an opt-in branch hook in `viewer/test/helpers/app-machine.js` | Standard (gpt-6.1-terra), effort high | worker-6 | Spec Validation rows for its items | done |
| T12 | tricky: Hub: which branch each thread uses, sent to and kept from the machine (S1) | `viewer/app/{threads,sessions,multi-repo,packages,follow-up-children,live-restart,routes,lead-recovery}.js`, `viewer/app/API.md` and their tests | Standard, Claude | worker-12 | Spec Validation rows for its items | done |
| T13 | Hub: failed start on a missing branch, retry with another, public facts for pages (S5, S9) | `viewer/app/{threads,sessions,routes,views,machine-client,chat,chat-cache}.js`, `viewer/app/API.md`, `viewer/test/{app-new-thread,app-new-stub}.test.js` | Standard, Claude | worker-15 | Spec Validation rows for its items | done |
| T3 | Base in assistant and project-lead commands, handoff files, session list and restart context (S1, S6) | `viewer/app/{assistant-actions,project-lead-actions,handoff,handoff-import,handoff-ops}.js`, the session-list and restart-context functions, and their tests | Standard, Claude | worker-16 | Spec Validation rows for its items | done |
| T4 | New rounds start from the thread's base or a named one (S1, S5 rounds, C4) | `machine/lib/thread-round.js`, `machine/lib/native/{tools,special}.js`, `viewer/app/{round-start,follow-through-consent}.js`, `viewer/app/wc.js`, round card pages text, and their tests | Standard, Claude | worker-19 | Spec Validation rows for its items | done |
| T5 | tricky: Git half of switching a running thread (S7) | `machine/lib/base-switch.js`, its route and pending checks in `machine/service.js`, `machine/test/base-switch.test.js` | Standard, Claude | worker-17 | Spec Validation rows for its items | done |
| T6 | Branch picker and create form, on New thread (S3, S4, S9) | `viewer/pages/branch-picker.js`, `viewer/pages/new.{js,html,css}`, `viewer/test/app-new-thread.spec.js` | Standard, Claude | worker-13 | Spec Validation rows for its items | done |
| T14 | Starting branch in Projects settings (S2, S4, S9) | `viewer/pages/projects.{js,html}`, `viewer/test/app-repo-law.spec.js` | Standard, Claude | worker-18 | Spec Validation rows for its items | done |
| T7 | tricky: Hub half of switching: command, pending switch, pull request base, refusals, Archive (S7, C2, C3) | `viewer/app/base-switch.js`, the callers named in S7, `viewer/app/wc.js`, `viewer/test/app-base-switch.test.js` | Standard, Claude | worker-20 | Spec Validation rows for its items | done |
| T15 | Native agents and their edit tool compare repositories by identity, not by base (S1) | `machine/lib/native/{selection,edit,documents}.js`, `machine/test/{native-runner,native-providers}.test.js` | Standard, Claude | worker-14 | the two suites | done |
| T8 | Agent rules for the thread's base branch and switching (S5, S6, S8) | `protocol/`, `viewer/test/protocol-rules.test.js` | Standard (gpt-6.1-terra) | worker-3 | Spec Validation rows for its items | done |
| T9 | Failed-start picker, saved idea edit form and thread header (S5, S9, C1) | `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/pages/thread.html`, `viewer/test/app-thread-header-menu.spec.js`, `viewer/test/app-edit-stub.spec.js` | Standard, Claude | worker-21 | Spec Validation rows for its items | done |
| T10 | User guide, routers and API docs match the finished build | `docs/guide/`, `viewer/AGENTS.md`, `viewer/app/API.md`, `machine/API.md`, `test-support/test-map.json` | Standard, Claude | worker-22 | Spec Validation rows for its items | done |
| R1 | Check a switch before touching the pull request, and four smaller switch fixes (remediation 1) | `viewer/app/base-switch.js`, `machine/lib/base-switch.js`, `machine/API.md`, their two test files | Standard, Claude | worker-23 | REMEDIATION-1.md | done |
| R2 | One owner for the project setting in the picker; Projects settings order (remediation 1) | `viewer/app/routes.js`, `viewer/app/API.md`, `viewer/pages/{branch-picker.js,projects.html}`, `viewer/test/{app-settings.test.js,app-new-thread.spec.js,app-repo-law.spec.js}` | Standard, Claude | worker-24 | REMEDIATION-1.md | done |
| R3 | Creating a branch sends no tags; picker and settings match the mockups; shared test repositories (remediation 2) | `machine/lib/branches.js`, `viewer/pages/{branch-picker.js,branch-picker.css,projects.js}`, `viewer/test/{app-new-thread.spec.js,app-repo-law.spec.js,helpers/real-machine.js}`, `machine/test/{projects-setup.test.js,base-switch.test.js}` | Standard, Claude | worker-25 | REMEDIATION-2.md | done |
| R4 | A switch never publishes, deletes or loses files that are not the thread’s change (remediation 3); tricky | `machine/lib/base-switch.js`, `viewer/app/base-switch.js`, their two test files, `machine/API.md` | Standard, Claude | worker-26 | REMEDIATION-3.md | done |
| R5 | One rule for files that are not plainly committed in a switch, tested as a table (remediation 3); tricky | as R4 | Standard, Claude | worker-27 | REMEDIATION-3.md | done |
| R6 | The commit command leaves out files ignored before a switch (remediation 4) | `machine/lib/base-switch.js`, `machine/service.js` (`gitOperation`, commit), `machine/API.md`, `machine/test/base-switch.test.js` | Standard, Claude | worker-28 | REMEDIATION-4.md | done |
| R7 | A new thread starts from the default branch GitHub has now (remediation 5) | `machine/service.js` (starts), `machine/lib/branches.js`, `machine/lib/thread-round.js`, `viewer/app/sessions.js` (`adoptLeadReceipt`), their tests | Standard, Claude | worker-29 | REMEDIATION-5.md | done |
| R8 | A folder commit leaves out ignored files staged by hand, and publishing refuses a commit that adds one (remediation 5); tricky | `machine/lib/base-switch.js`, `machine/service.js` (commit, push and handoff push), `machine/API.md`, `machine/test/base-switch.test.js`, `viewer/test/app-base-switch.test.js` | Standard, Claude | worker-30 | REMEDIATION-5.md | done |
| R9 | What a refused push says and what the lead does then, and a new round leaves ignored files alone (remediation 5) | `machine/lib/base-switch.js`, `machine/lib/thread-round.js` (saving work), the check's callers in `machine/service.js`, `machine/API.md`, `protocol/app/lead.md`, `docs/guide/threads.md`, their tests | Standard, Claude | worker-31 | REMEDIATION-5.md | done |
| R10 | A round start saves the list of ignored files as a switch does, the list names files instead of whole folders, and `wc.js git pr` runs the push check (remediation 6); tricky | `machine/lib/base-switch.js`, `machine/lib/thread-round.js`, `machine/service.js` (`gitOperation`), `machine/API.md`, `protocol/app/lead.md`, `docs/guide/threads.md`, their tests | Standard, Claude | worker-32 | REMEDIATION-6.md | done |
| R11 | An abort takes back the names given during a switch, and a name counts only once the file is committed (remediation 7); tricky | `machine/lib/base-switch.js`, the commit part of `gitOperation` in `machine/service.js`, `machine/API.md`, `machine/test/base-switch.test.js` | Standard, Claude | worker-33 | REMEDIATION-7.md | done |
| R12 | Only a commit made in the checkout that moved can save a name; every use of the saved names checked (remediation 8); tricky | `machine/lib/base-switch.js`, `machine/API.md`, `machine/test/base-switch.test.js`, the matching sentences of `protocol/app/lead.md` and `docs/guide/threads.md` | Standard, Claude | worker-34 | REMEDIATION-8.md | done |
| R13 | A protected file is never published from a thread: no saved permission, and commits, merges and pushes refuse by what git holds (remediation 9); tricky | `machine/lib/base-switch.js`, `machine/service.js` (`git()` and the handoff push checks), `machine/lib/native/integration.js` (its merge), `machine/API.md`, `protocol/app/lead.md`, `docs/guide/threads.md`, their tests | Standard, Claude | worker-35 | REMEDIATION-9.md | done |
| R14 | While a merge, pick or switch is stopped, a protected file counts by its contents, and the push check notices such merges (remediation 10); tricky | `machine/lib/base-switch.js`, `machine/service.js` (`git()`), `machine/API.md`, `machine/test/base-switch.test.js`, the matching sentences of `protocol/app/lead.md` and `docs/guide/threads.md` | Standard, Claude | worker-36 | REMEDIATION-10.md | done |
| R15 | A protected file taken out of the index counts as new also after `merge --squash` or `cherry-pick -n`; `git push --mirror` is checked for every ref it sends; and a path GitHub's branch holds is accepted only with GitHub's exact contents (remediation 10) | `machine/lib/base-switch.js`, `machine/API.md`, `machine/test/base-switch.test.js`, the matching sentences of `protocol/app/lead.md` and `docs/guide/threads.md` | Standard, Claude | worker-37 | REMEDIATION-10.md | done |
| R16 | A protected file no longer gets out through a push's other forms, an undone switch's backup, or commits a switch squashes (remediation 11); tricky | `machine/lib/base-switch.js`, `machine/service.js` (`git()`), `viewer/app/base-switch.js` (texts), `machine/API.md`, `protocol/app/lead.md`, `docs/guide/threads.md`, their tests | Standard, Claude | worker-38 | REMEDIATION-11.md | done |
| R17 | A private file in a local commit no longer gets out through a pick, revert or squash merge, a ref git takes for `HEAD`, or a replace ref (remediation 12); tricky | `machine/lib/base-switch.js`, `machine/service.js` (`git()`), `machine/API.md`, their tests, the matching sentences of `protocol/app/lead.md` and `docs/guide/threads.md` | Standard, Claude | worker-39 | REMEDIATION-12.md | done |
| R18 | Archive copies protected files outside git instead of committing them, and says where they are (remediation 12); tricky | `machine/lib/base-switch.js`, `machine/service.js` (`archiveCommit`, `teardownWorktrees`), `machine/lib/archive-confirmed.js`, `viewer/app/archive-confirmed.js`, the reopened lead's context, `machine/API.md`, `protocol/app/lead.md`, `docs/guide/threads.md`, their tests | Standard, Claude | worker-40 | REMEDIATION-12.md | done |
| R19 | An undone switch keeps its protection, and a check that cannot read its input refuses (remediation 13); tricky | `machine/lib/base-switch.js`, `machine/service.js` (`gitOperation`), `machine/lib/native/integration.js`, `viewer/app/base-switch.js` (texts), `machine/API.md`, `protocol/app/lead.md`, `docs/guide/threads.md`, their tests | Standard, Claude | worker-41 | REMEDIATION-13.md | done |
| R20 | An undone switch keeps private files out of the kept work, and an ignored folder is protected as a whole (remediation 14); tricky | `machine/lib/base-switch.js`, `machine/lib/thread-round.js` (its call), `viewer/app/base-switch.js` (texts), `machine/API.md`, `protocol/app/lead.md`, `docs/guide/threads.md`, their tests | Standard, Claude | worker-42 | REMEDIATION-14.md | done |
| R21 | An abort sends the new base's files back with it, and names no file on git's command line (remediation 15); tricky | `machine/lib/base-switch.js`, `viewer/app/base-switch.js` (texts), `machine/API.md`, `protocol/app/lead.md`, `docs/guide/threads.md`, their tests | Standard, Claude | worker-43 | REMEDIATION-15.md | done |

## Log

- 2026-12-25 — Build started by the sub-lead from 04924de49. Order: T1, T2 and T8 together; then T3, T4, T5 and T6; then T7 and T9; then T10. C1 goes to T9, C2 and C3 to T7, C4 to T4.
- 2026-12-25 — T1's first worker (worker) stopped with nothing built: the brief was too big for one session. Split into T1 (branches.js and routes) and T11 (starts, pull requests), both staged; T1 restarts one effort step up (high).
- 2026-12-25 — Order: T11 after T1; T3 to T6 after T11 and T2.
- 2026-12-25 — T2's first worker (worker-2) also stopped with nothing built. Split into T2 (setting, routes, helpers), T12 (which branch each thread uses) and T13 (failed start, public facts), staged, one effort step up. Order: T12 after T1 and T2; T13 after T11 and T12; T3, T4 and T6 after T13; T5 after T11.
- 2026-12-25 — T8 accepted (band: scout; read directly by the sub-lead because it is agent wording): 95 protocol tests pass. The sub-lead corrected five missed base-branch phrases and the two lines about what stubs start from.
- 2026-12-25 — Choice: T8, `lead.md`: the switch table is written as short direct actions, keeping the Spec's stages.
- 2026-12-25 — The lead widened T2's boundary: `viewer/test/app-rounds.test.js` and an opt-in branch hook in `viewer/test/helpers/app-machine.js`, default behaviour unchanged. T12, T13 and T3 reuse it.
- 2026-12-25 — T1 accepted (band: bigger-scout, read directly by the sub-lead: no scout helper in this session): 21 tests pass here too. Two follow-ups found: branch creation joins the repository's fetch queue (T11), one owner for the name check and GitHub's SSH permission wording (T2).
- 2026-12-25 — Choice: T1, `branches.js`: an old worker name is reported whole as the hidden prefix; without a source, creation asks GitHub for its default first.
- 2026-12-25 — T2's second worker (worker-5) built the setting (merged, 54 tests pass) and stopped at a boundary question the lead then answered. A fresh worker finishes the rest.
- 2026-12-25 — Choice: T2, `routes.js`: setting names are checked with git check-ref-format, as the machine does.
- 2026-12-25 — T11's first worker (worker-7) finished only its first stage (merged; 90 tests pass) and reported it had run out of capacity. Four GPT Standard workers have now stopped early, so the rest goes to another provider at the same tier, with the finished stage taken out of the brief.
- 2026-12-25 — T2 accepted (band: scout, read directly by the sub-lead: no scout helper here): 21 machine and 63 hub tests pass after merge. The sub-lead narrowed the 403 match the worker flagged.
- 2026-12-25 — Choice: T2, `routes.js`: known projects include multi-repo members and leave out disconnected ones; no machine means the hub.
- 2026-12-25 — Choice: T2, `threads.js`: a null base is an empty choice; bad input answers 400.
- 2026-12-25 — Choice: T2, `rounds.js`: a member with no known base is left out of the saved map.
- 2026-12-25 — Choice: T2, `app-machine.js`: the branch hook is scripted per test and cleared on reset; `app-settings.test.js` runs every refusal code through the route.
- 2026-12-25 — T6 split: T6 is the picker on New thread, T14 puts it on Projects. T6 runs beside T12; they share no files.
- 2026-12-25 — T11's Gemini worker (worker-8) could not start: its tools only replace whole files, and `machine/service.js` is 9,000 lines. Moved to a Claude worker, same tier and brief.
- 2026-12-25 — T12's GPT worker (worker-9) stopped inside stage 1. Its partial resolver is merged as a starting point (its five suites pass) and a Claude worker finishes the task, same tier.
- 2026-12-25 — Choice: T12, inherited base: a follow-up or package part records a chosen branch only when its parent's base is not simply the repository default, so threads nobody chose a branch for start as today.
- 2026-12-25 — T6's GPT worker (worker-10) stopped after an untested picker scaffold (merged as a starting point). A Claude worker finishes the task, same tier.
- 2026-12-25 — The lead widened T12's boundary to `viewer/app/lead-recovery.js` and its test: its own sessionProject copy drops the members' base on account switches.
- 2026-12-25 — New task T15, found by T12: five native checks compare whole member entries and would refuse members that differ only in base. T12 is not accepted for multi-repo until T15 is in.
- 2026-12-25 — The lead widened T15's boundary to `machine/lib/native/documents.js`: a base that changes in place must not stop a live native lead from writing its plan. T4 (rounds), T5 and T7 (switching) each test that, single and multi-repo.
- 2026-12-25 — T12's code is applied and committed (its worker delivered a tested script because its edit tool only replaces whole files). The sub-lead read the diff and made `lead-recovery.js` use the shared sessionProject. 333 of 342 pass; the 9 failures are all native multi-repo starts, T15's cause. Accepted once T15 is merged.
- 2026-12-25 — Choice: T12, `threads.js`: assistant and project-lead threads get no base; a follow-up whose parent is gone uses the setting; an imported saved idea keeps the base it came with.
- 2026-12-25 — Choice: T12, `sessions.js`: the 503 check applies only when a branch was chosen or came from a setting.
- 2026-12-25 — Choice: T12, `live-restart.js`: repositories are compared without their base.
- 2026-12-25 — Every later brief tells workers to commit a tested change script when their edit tool cannot edit large files; the sub-lead applies it.
- 2026-12-25 — T11 accepted (band: self, tricky; the worker's tested scripts were applied and the diff read by the sub-lead): 117 focused tests and the whole machine suite (2133 pass, 0 fail) here. The sub-lead also made the hub's live-restart check ignore both base fields.
- 2026-12-25 — Choice: T11, `service.js`: missing-base and unreachable starts answer 422; a recorded default_branch wins over base_branch when both are sent; a checkout with no origin reports no default; a session with no recorded base keeps today's pr and fetch.
- 2026-12-25 — Choice: T11, tests: planning and restart cases sit in `char-service-branches` and `multi-repo-workspace` to reuse their real-git fixtures.
- 2026-12-25 — The lead widened T13's boundary to `viewer/app/machine-client.js` (keep `branch` and `alias` beside `code`). T13 builds against a test double, so at merge the sub-lead runs its tests with T11's and checks one failed start through the real hub and machine fixture.
- 2026-12-25 — T6 accepted (band: self; the worker's scripts and whole-file pages were read by the sub-lead): app-new-thread.spec.js 43 passed in Chromium here; six New thread screens compared with their mockups, all match. The sub-lead gave the picker button the 44px phone height.
- 2026-12-25 — Choice: T6, picker: it loads its own branch list, and reads the project setting from /settings when the list cannot be read; the picked branch is listed second.
- 2026-12-25 — Choice: T6, create form: it stays open on an outside click; Create from is a native select with a drawn arrow; Start is not blocked while a branch is being created.
- 2026-12-25 — Choice: T6, icons: every select on New thread gets the drawn arrow, and the picker's check and plus are drawn too; the setup card's existing open/close character is left as it is.
- 2026-12-25 — T15 accepted (band: self, 291 lines read directly by the sub-lead; no scout helper in this session): both native suites 140 pass, 0 fail here, including the three its sandbox could not run.
- 2026-12-25 — Choice: T15, documents.js: base fields are filtered out of the digests so saved key order is kept; a multi-repository native lead launched before this update and still running after it has its document tool refused until relaunched.
- 2026-12-25 — T12 accepted: the nine failures were native multi-repository starts; seven were T15's cause, and two asserted the old member record, now updated to S1's rule that later starts send each recorded base. The files rerun: 342 tests, 340 pass, then the two pass (23 of 23 in their file).
- 2026-12-25 — T14 accepted (band: self; script applied and read by the sub-lead): app-repo-law.spec.js and app-new-thread.spec.js 54 pass in Chromium here; four Projects screens compared with their mockups, all match apart from the page's own section boxes and the existing PR checks wait section. Its environment-only screenshot test was dropped.
- 2026-12-25 — Choice: T14, projects.html: Starting branch sits directly before Repo law file. projects.js: a failed save returns to the saved branch with the error beside it. branch-picker.js: gained an optional onLoad for the Repository default line. Styles are in views.css.
- 2026-12-25 — T3 accepted (band: self; script applied and read by the sub-lead): 291 pass, 0 fail in its six suites here. Handoff does not support multi-repo threads, so no file carries per-member bases.
- 2026-12-25 — Choice: T3: the session list and restart context key is base_branch, a string or an alias map; the new handoff version is 6; importing a file without a base over an existing thread keeps that thread's base; a base for a deleted project answers 404.
- 2026-12-25 — T3 found that the native session list drops the base and that native assistant and project-lead tools cannot send one. Both are added to T4, which also owns machine/lib/native/special.js.
- 2026-12-25 — T5 accepted (band: self, tricky; module, script and tests read by the sub-lead): 78 focused tests pass here with the multi-repo document case on, and the whole machine suite passes (2166 tests, 2164 pass, 0 fail).
- 2026-12-25 — Choice: T5: start can also answer contained; continue stages everything in the checkout; push runs the repository's pre-push hook; a replay that fails without a conflict drops the switch; abort of an unknown operation succeeds and stops a late start of it; round starts and switch starts share one lock in base-switch.js; no capability flag was added.
- 2026-12-25 — Rare paths named by T5 and not built: a restore interrupted by a crash with new files written before the retry; the thread's branch renamed during a pending switch; a second finish with a newer commit after an earlier push landed unread.
- 2026-12-25 — T4 accepted (band: self; scripts, source and tests read by the sub-lead): native-runner, native-providers, thread-round and base-switch 200 pass; app-round-start, follow-through-consent, wc-cli, private-secret-card, rounds and live-restart 265 pass, 0 fail. Check Once Built C4 passes through the real wc.js, hub and machine with the reply dropped after the machine finished.
- 2026-12-25 — Choice: T4: the base is shown as a sentence added to the round option's text; one refusal names every missing member; missing members are remembered on the decision so only they may be replaced; naming a base when the offered scope has none is refused; a retry naming no base keeps the saved ones; an out-of-date machine gets the existing 'this machine needs updating'.
- 2026-12-25 — The sub-lead allowed T4 the one-line round route change in routes.js and a version field in app-private-secret-card.test.js's fake machine.
- 2026-12-25 — T13 accepted (band: self; script and diff read by the sub-lead): its suites with T11's and T4's, 586 pass, 0 fail. The sub-lead added a C1 test through the real hub, machine and Git repositories: a browser start and a saved idea on a branch deleted on GitHub keep the thread; picking dev starts the same thread at dev and hands its message over once.
- 2026-12-25 — Choice: T13: POST /threads answers 201 with base_problem while open and /base answer the error; a new pick is merged per repository and null clears it; messages sent meanwhile are held; lead restart is refused until the start is retried; any other failure of a retry keeps it retryable; an unopened idea's public view drops bases copied from its parent. chat.js gained one call to publicBases.
- 2026-12-25 — T10 started beside T7 and T9: its files are disjoint, and the sub-lead reruns its reference remap after they merge.
- 2026-12-25 — At the lead's request T13's boundary also covers chat.js. The sub-lead added a real multi-repository failed start that names the repository, and fixed the chat response's cache, which kept a stale fallback branch when the project setting or the parent's base changed (151 pass in app-new-thread, app-chat and app-hub-runtime; the new cache test fails without the fix).
- 2026-12-25 — T9 accepted (band: self, no scout here): report read, script applied by the sub-lead, screenshots compared; header, edit form, new thread and settings specs pass in Chromium (106 after the last edit).
- 2026-12-25 — Choice: T9, failed-start card: the button reads Start on this branch, or Try again when GitHub was unreachable; an unchanged retry sends no branch; the failing repository's picker has a red border.
- 2026-12-25 — Choice: T9, thread header: several repositories read '<alias> on <branch>'; the message box says 'Message will be held until the thread starts'; the next-round card shows the base strings as the hub sends them.
- 2026-12-25 — Choice: T9, branch picker: a new fallback option carries the branch in trouble.
- 2026-12-25 — Choice: sub-lead, thread header on phones: 'on <branch>' comes before the project name, unlike the mockup, because a phone cuts the end of the line off and the branch was lost.
- 2026-12-25 — Choice: sub-lead, failed-start card: the extra hint shows only when GitHub was unreachable, since it repeated the message otherwise.
- 2026-12-25 — T7 accepted (band: self, no scout here): report, module and 20 tests read, script applied by the sub-lead.
- 2026-12-25 — T10 accepted (band: self, no scout here): script applied, references remapped twice and the changed ones settled by the sub-lead; both scripts removed.
- 2026-12-25 — Choice: T7, wc.js: switch and create-branch answers are JSON with ok, outcome and message; the hub keeps each member's last ending so a repeated command answers the same; the list and restart context field is base_switch.
- 2026-12-25 — Choice: T7, finish: a merged pull request counts as finished only when an earlier push may have landed and its head is the checked commit on the new base; a push the machine refuses also puts the pull request's base back.
- 2026-12-25 — Choice: T7, create-branch: uses the machine route directly, since the path is the thread's own; a machine without the switch route is reported as needing an update.
- 2026-12-25 — Choice: T10, test map: branch-picker maps to four specs instead of the whole viewer suites; the switch modules are additive.
- 2026-12-25 — Choice: T10, guide: the 'failure on the main branch' line in the verification page now names the thread's starting branch, a page the brief did not list.
- 2026-12-25 — Integrated checks pass before verification: viewer Node, machine, test-support and browser suites. Rare paths found while building are in Accepted Risks.
- 2026-12-25 — Verification attempt 1 on f6291e74e: FAIL from both verifiers. Seven gaps go to R1 and R2 (REMEDIATION-1.md), four rare paths to Accepted Risks; the phone header order is with Collin through the lead.
- 2026-12-25 — The lead confirmed the four rare paths of verification 1 and has asked Collin about the phone header order; the present order stays meanwhile.
- 2026-12-25 — R2 accepted (band: self, no scout here): script read and applied by the sub-lead; 55 Node tests and 62 Chromium specs pass, settings screens match the mockups' order.
- 2026-12-25 — Choice: R2, routes.js: a machine that does not answer gets the server's usual error body plus the setting, written in the route, so viewer/server.js is unchanged.
- 2026-12-25 — R1 accepted (band: self, no scout here): diff read by the sub-lead; 62 machine and 192 hub tests pass, then the whole viewer Node, machine and test-support suites.
- 2026-12-25 — Choice: R1, check: a branch on GitHub built on a commit the switch sent also counts as sent; a merged pull request is refused before anything is saved.
- 2026-12-25 — Choice: sub-lead, R1: the unreadable-branch message no longer says a push failed, since it can come before one.
- 2026-12-25 — Verification attempt 2 on c70594390: FAIL from the GPT verifier; the Claude verifier was BLOCKED by its sandbox (no history, no browser) and found nothing in the rest. Four gaps go to R3 (REMEDIATION-2.md), two rare paths to Accepted Risks.
- 2026-12-25 — R3 started: worker-25, Standard, Claude.
- 2026-12-25 — The lead agreed to split attempt 3: the GPT verifier does a complete check that stands on its own; the Claude verifier is an extra check of hub, machine, switching and C1 to C4, because its sandbox has no history, node_modules or browser. If the GPT verifier lands elsewhere or without those, stop and tell the lead.
- 2026-12-25 — Collin chose "Branch first on phones" (card 17141d9c-fc12-6896-fca6-35a9f575015f): phones show "on dev · wheelchair / starting-branch", desktop follows the mockup. An agreed deviation from mockup-thread-phone-v2.html.
- 2026-12-25 — R3 accepted (band: self, no scout here): diff and scripts read by the sub-lead; 160 Chromium, 52 machine and 46 hub tests pass, then the whole viewer Node, machine and test-support suites.
- 2026-12-25 — Choice: R3, branch-picker.css: the settings line follows the create form through a sibling rule, so projects.js is unchanged.
- 2026-12-25 — Choice: R3, real-machine.js: the index is refreshed after the copy.
- 2026-12-25 — Choice: sub-lead, R3: the hub's switch tests keep a real machine and hub each; the resettable harness drives a fake machine.
- 2026-12-25 — Verification attempt 3 on b5fe5c308: FAIL from both verifiers, only on switching. Four gaps go to R4 (REMEDIATION-3.md), one rare path to Accepted Risks. The GPT verifier had history and a browser, so its check was complete; the fixes of attempt 2 held.
- 2026-12-25 — R4 started: worker-26, Standard, Claude.
- 2026-12-25 — The lead asked for gaps 1 to 3 to be fixed as one rule about files that are not plainly committed, tested as a table; sent to worker-26 before it had changed anything (REMEDIATION-3.md).
- 2026-12-25 — R4 accepted against its brief (band: self, tricky): script, source and tests read by the sub-lead; 70 machine and 91 hub tests pass. It finished before the lead's rule reached it; R5 completes the rule and adds the table.
- 2026-12-25 — Choice: R4, restore: cleans under the current ignore rules, unstages force-added ignored files, then resets a detached HEAD to the old tip.
- 2026-12-25 — Choice: R4, journal and hub: the staged tree at a conflict and the uncommitted names are saved, so repeats answer the same; a landed push whose pull request merged finishes without a second push.
- 2026-12-25 — R5 started: worker-27, Standard, Claude.
- 2026-12-25 — R5 accepted (band: self, tricky): script, source and table read by the sub-lead; 73 machine and 27 hub tests pass, then the whole viewer Node, machine and test-support suites. Two accepted risks are proven closed and removed; one row of rarer cases added.
- 2026-12-25 — Choice: R5: conflict markers are checked before unstaging; a staged file that was ignored before does not count as uncommitted; a folder standing where the old tip has a file is not backed up when ignored.
- 2026-12-25 — Choice: sub-lead, R5: files left out because they were ignored before the switch have their own list and sentence, so the message never suggests committing a .env.
- 2026-12-25 — Verification attempt 4 on b0d61c0e7: the Claude verifier's extra check PASS; the GPT verifier's complete check FAIL with two gaps. One goes to R6 (REMEDIATION-4.md); a file staged and then deleted from disk not being committed by `--continue` is judged not a gap.
- 2026-12-25 — R6 started: worker-28, Standard, Claude.
- 2026-12-25 — R6 accepted (band: self): 122 machine tests in the worker's copy, then the viewer-node, machine and test-support suites here; files that failed under other threads' load passed when run by themselves (COMPLETION.md, Remediation 4).
- 2026-12-25 — Choice: R6, second switch: an aborted or contained second switch keeps the list the earlier finished switch left.
- 2026-12-25 — Choice: R6, unfinished switch: only the earlier switch's list applies to a commit until the branch has moved.
- 2026-12-25 — Choice: R6, commit handler: staging uses the synchronous runner, so no other request comes between staging and committing.
- 2026-12-25 — Choice: R6, order: files named one by one are staged first, then folders and patterns.
- 2026-12-25 — Verification attempt 5 on aa1edd309: FAIL from both verifiers. The first GPT verifier's turn failed without a verdict and was replaced in its slot. Two rare paths accepted; three gaps (a folder staged by hand after a switch, a stale repository default, the default branch missing from the picker by name) are with the lead before any fix.
- 2026-12-25 — Lead's decisions on attempt 5: the staged folder waits for Collin's answer; the stale repository default is fixed now (R7), with GitHub asked only where a thread's base is decided; the approved screens stay, so the default branch cannot be picked by name (deviation, source: defaulted).
- 2026-12-25 — R7 started: worker-29, Standard, Claude.
- 2026-12-25 — R7 accepted (band: self, read as a script): 274 machine and 157 viewer tests pass here.
- 2026-12-25 — Choice: R7, machine/service.js: the owner is `startDefault` beside `defaultBranch`; the listing stays owned by branches.js.
- 2026-12-25 — Choice: R7, machine/service.js: a lead start that creates a missing member of an existing workspace also asks GitHub.
- 2026-12-25 — Choice: R7, machine/service.js: a multi-repo member being created no longer reads the clone's default before the fetch.
- 2026-12-25 — Collin picked "Fix it" for the staged folder (card 21708ef2-9253-53ca-c8bb-533e84b5806f). R8 started: worker-30, Standard, Claude. The lead asked for a last check before a push; the two handoff pushes get it too, since they publish the same branch.
- 2026-12-25 — Lead's decision for R9: a refused push names the file and the commit; says that naming the file publishes it and is only for a file meant to be shared; otherwise, during a switch, abort and switch again, and after a finished switch stop and ask the user. The rule goes in lead.md, a refused handoff shows the same message, and there is no new command for taking a file out of history.
- 2026-12-25 — R8 accepted (band: self, read as scripts): 338 machine and 104 viewer tests pass here.
- 2026-12-25 — Choice: R8, `stage`: a file that a merge or cherry-pick under way brings is not unstaged.
- 2026-12-25 — Choice: R8, `stage`: a worker's commit of a listed file by name is remembered for the member; only the switched checkout filters folders.
- 2026-12-25 — Choice: R8, `stage`: a name is remembered only when it is a file on disk.
- 2026-12-25 — Choice: R8, `pushRefusal`: `--all`, `--branches`, `--mirror`, `--tags` and `*` refspecs are read too.
- 2026-12-25 — Choice: R8, handoff pushes: they use the single repository's journal entry, since handoff refuses multi-repository threads.
- 2026-12-25 — Choice: R8, refusal text: says git may answer that there is nothing to commit (replaced by R9).
- 2026-12-25 — Choice: R8, tests: the older finished-switch folder test is folded into the folder test.
- 2026-12-25 — R8's worker found that a new round after a switch saves ignored files into a commit on the old branch (from reading, not run); added to R9.
- 2026-12-25 — R9 accepted (band: self, read as a script): the machine, viewer-node and test-support suites pass here, except screen.test.js, which passed when run by itself.
- 2026-12-25 — Choice: R9, `publishRefusal`: a switch counts as over when it is cleared, aborted or contained; any other step is pending.
- 2026-12-25 — Choice: R9, `publishRefusal`: the pending text gives both commands, with the target branch and `--repo` for a member; the oldest commit that adds a file is named; it still says git may answer that there is nothing to commit.
- 2026-12-25 — Choice: R9, `savingGit`: applies only in the checkout the switch moved.
- 2026-12-25 — Choice: R9, tests: the two new-round tests are in base-switch.test.js, because they need a real switch first.
- 2026-12-25 — Archive after a finished switch keeps a file only the old base ignored in its local WIP commit and pushes nothing; a handoff calls it uncommitted (read in the code). Both in Accepted Risks; the conflict-time rare path is closed and its row is gone.
- 2026-12-25 — Verification attempt 6 on 5ac6114a1: FAIL from both verifiers (REMEDIATION-6.md). Two more routes for ignored files: a new round on another base, and a base that later tracks the path. No fix starts before the lead's and Collin's answers; the refused push of a clean branch is accepted.
- 2026-12-25 — Collin chose "Fix the likely one" (card 3679fcf6-3d28-12c2-54ab-2b5e7d2ccdaf): R10 fixes the round start and the whole-folder entry, with the push check before `wc.js git pr`; the two cases of a base that later tracks the path are accepted. The lead accepted the merge leftover and the native commits. Another leak route in attempt 7 goes to the lead first, and so does any other must-fix gap.
- 2026-12-25 — R10 accepted (band: self): the sub-lead read the whole change. Its version let an abort take a file committed by name during the switch off disk; reproduced, then narrowed to files the thread's branch already held (`own`), with a test. Machine suite 88 passed, 51 cached; viewer 150 passed, 63 cached, and protocol-rules passes after its expected sentence was updated.
- 2026-12-25 — Choice: R10, thread-round.js: a round that moves a member to a new project default records it as the lead's base; the pull request then goes there.
- 2026-12-25 — Choice: R10, base-switch.js: a round's record has step `round` and no operation id, so no switch request matches it.
- 2026-12-25 — Choice: R10, base-switch.js: a file committed by name before a switch stays part of the thread's change in `continue` and `abort`.
- 2026-12-25 — Choice: R10, thread-round.js: a listing that fails refuses the round with "status failed".
- 2026-12-25 — Choice: R10, tests: the hub test starts the round through the lead's question and the press, not the wc.js process.
- 2026-12-25 — Verification attempt 7 on 92668ea4d: FAIL from the Claude verifier's extra check (REMEDIATION-7.md); no verdict from the complete check, whose GPT sessions OpenAI's safety filter stopped three times (verifier-14, -16, -17). No more GPT verifiers are started; the lead asks Collin who runs the complete check, and attempt 8 waits for that.
- 2026-12-25 — Collin chose "Claude plus me" (card 05dc0dde-97ba-0509-b3c5-e44cfb14a025) for attempt 8's complete check: one Claude verifier does everything its sandbox can, and the lead does the browser specs, the 11 screens and the drawn header, the full diff, repo law and the Validation commands the sandbox cannot run, on the same commit. The lead's half is less independent.
- 2026-12-25 — R11 accepted (band: self): the sub-lead read the whole change and its own reproduction of the gap no longer publishes the file. Machine suite 34 passed, 105 cached; viewer 16 passed, 197 cached, and app-native-pilot timed out once and then passed three times by itself.
- 2026-12-25 — Choice: R11, base-switch.js: git refuses a commit by name during a cherry-pick, so that attempt records nothing.
- 2026-12-25 — Choice: R11, base-switch.js: a switch begun by an older build has no saved starting names, so an abort drops them all; the push is then refused until the file is named again.
- 2026-12-25 — Choice: R11, base-switch.js: whether the tip holds the file is judged in the checkout that ran the command, a worker's own branch for a worker.
- 2026-12-25 — Verification attempt 8 on edf42ba4b: no gaps from the lead's half, FAIL from the Claude verifier (REMEDIATION-8.md): a worker's commit by name gives permission for the lead's private file. No fix starts before Collin's answer. Two rare paths accepted by the lead.
- 2026-12-25 — Collin picked the small fix for the worker-commit leak (source: user, card e0763061-fb14-4bb9-cbf8-b59f7226d44a): only a commit made in the checkout that moved can save a name. Another leak through this list in attempt 9 goes back to Collin with the stricter design.
- 2026-12-25 — R12 accepted (band: self): the sub-lead read the whole change and compared the worker's list of every use of the saved names with a search of the code; nothing is missing. Its own runs of the leak cases of attempts 7 and 8 no longer publish the file. Machine, viewer and test-support suites pass.
- 2026-12-25 — Choice: R12, base-switch.js: sessions that share the thread's own checkout (sub-lead, designer, mapper, reviewer) can still give a name, because they commit that very file.
- 2026-12-25 — Choice: R12, base-switch.js: the push refusal text is unchanged; lead.md says that a worker's commit does not count.
- 2026-12-25 — Choice: R12, tests: the merged worker file is under the listed folder out/, so it is listed and not on the lead's disk.
- 2026-12-25 — Attempt 9 on `d851f05c8`: the lead's half found no gaps; the Claude verifier FAILED it. A file committed by name keeps its permission after it is deleted from the branch, so a later private file at that path is published. The sub-lead reproduced it. Third attempt in a row with a leak through the saved names; with the lead for a decision on the design, no fix started. The second gap is accepted as a rare path.
- 2026-12-25 — Collin picked the strictest design, "Only me" (source: user, card 28b6dedb-13bf-06f2-748b-ed826301dfc6): agents can never publish a protected file; the lead posts a command card that Collin runs. S7 has the rule. This replaces two earlier decisions: that names carry over between rounds (R11), and that only a commit in the checkout that moved can save a name (R12). No name is saved any more.
- 2026-12-25 — Lead's decisions for R13: `git revert` refuses as merge and cherry-pick do; the commit rule holds in every checkout; the only exception is what the thread's branch on GitHub already holds; a file only the old base holds is refused and is in Accepted Risks.
- 2026-12-25 — R13 dispatched to worker-35 (Claude, Standard) after Collin's answer.
- 2026-12-25 — R13 accepted (band: self): the sub-lead read the whole change and ran the leaks of attempts 7, 8 and 9 on it; none publishes the file. Machine, viewer and test-support suites pass. The sub-lead found that `wc.js git fetch` can write an origin ref; that needs a raw commit as well and is in the Accepted Risks row, whose reason was wrong before.
- 2026-12-25 — Choice: R13, base-switch.js: a protected folder `HEAD` holds something under is kept out file by file, because git refuses to add from an ignored folder.
- 2026-12-25 — Choice: R13, base-switch.js: the thread's branch is the lead's recorded branch for that repository; with none, nothing is accepted. The handoff pushes pass their own.
- 2026-12-25 — Choice: R13, base-switch.js: `git merge` with no commit named is read as its upstream; when git cannot read the commits, merge, cherry-pick and revert are refused.
- 2026-12-25 — Choice: R13, rounds: a file Collin published is protected again on a new round's branch that does not hold it.
- 2026-12-25 — Choice: R13, messages: the publishing refusal's last sentence starts with a capital, and the commit refusal ends with a period.
- 2026-12-25 — Choice: R13, tests: the native worker merge is tested in base-switch.test.js with its fixtures.
- 2026-12-25 — Attempt 10 on `2056556f5`: the lead's half found no gaps; the Claude verifier FAILED it. During a merge or cherry-pick that stopped on a conflict, a private file at a path the thread had deleted counts as the other side's file, is committed by our own command, and the push check does not notice it. The sub-lead reproduced it. No fix starts before Collin's answer.
- 2026-12-25 — Collin chose to fix the merge leak (source: user, card dccaeca7-20cb-4013-ac1f-627a4df8129f). The sub-lead found two more cases of the same cause (the other side deletes the file; a stopped switch); the same comparison closes them, so R14 has all five. The push exception for a path GitHub holds and `--mirror` need another rule and are with the lead.
- 2026-12-25 — R14 dispatched to worker-36 (Claude, Standard).
- 2026-12-25 — Lead's decisions on the list of places that trust a path: the content comparison (R14) and reading every ref for `--mirror` are approved; the exact-contents rule for a path GitHub holds waits for Collin, because it changes when a switch can finish. Both go into R15, since R14 was already running. Attempt 11 waits for that answer.
- 2026-12-25 — Collin picked comparing contents for the push check's one exception (source: user, card 1f815ca9-3c37-29af-0b69-4b299d23fda5) and accepts the extra step on a switch: a shared file with an unpushed edit is pushed before the switch. It goes into R15 with `--mirror`.
- 2026-12-25 — R14 accepted (band: self): the sub-lead read the whole change and ran every leak case of attempts 7 to 10 and its own on it. The stopped states no longer publish the file. Machine, viewer and test-support suites pass. The accepted risk about a file staged by hand while finishing a merge is closed and its row is gone.
- 2026-12-25 — The sub-lead found that `merge --squash` and `cherry-pick -n` leave nothing stopped for git, so a private file at a path they delete is still published. The index check the lead approved as rule 1 closes it; it goes into R15.
- 2026-12-25 — Choice: R14, base-switch.js: a switch counts as stopped while its cherry-pick is; after a commit ended it, commits follow the ordinary rule and `switch-base --continue` still compares contents.
- 2026-12-25 — Choice: R14, base-switch.js: the whole index is checked for every commit while something is stopped, so a commit naming another file is refused too; a staged file moved off the disk does not refuse it.
- 2026-12-25 — Choice: R14, base-switch.js and service.js: when a left-out file is one `HEAD` holds, the commit takes the whole index, because git would read the file back in.
- 2026-12-25 — Choice: R14, base-switch.js: accepted files are added with `git add -f`, since git's own rules may ignore a path a side holds.
- 2026-12-25 — Choice: R14, base-switch.js: only the first head of an octopus merge is a side, and a revert with `-m 2` is compared with parent 1.
- 2026-12-25 — R15 dispatched to worker-37 (Claude, Standard).
- 2026-12-25 — R15 accepted (band: self): the sub-lead read the whole change and ran every leak case on it; only the two accepted routes still publish. Machine, viewer and test-support suites pass.
- 2026-12-25 — Choice: R15, publishRefusal: when some refused files have another version on GitHub and others are not there at all, only the other-version advice is given; the oldest adding commit that differs is named.
- 2026-12-25 — Choice: R15, stage: a commit that leaves out a file `HEAD` holds takes the whole index, after new protected files staged anywhere leave it.
- 2026-12-25 — Choice: R15, pushRefusal: `--mirror` is read with `git log --all`, which also reads the `HEAD` of other worktrees, more than the push sends.
- 2026-12-25 — The worker's correction holds: `revert -n` does leave `REVERT_HEAD`, so the rule for stopped states covers it.
- 2026-12-25 — Attempt 11 on `9b7788e54`: the lead's half no gaps; Claude FAIL with two leaks (the backup of an undone switch pushed; shortened push options), both reproduced by the sub-lead and with the lead for Collin. Two rare paths that publish nothing are in Accepted Risks.
- 2026-12-25 — Collin chose to fix all four leaks of attempt 11 (source: user, card 771273f3-41b7-2a2c-921b-aa4ecaf1fda5): allow-listed push forms, private copies outside git for an undone switch, and the push check before a switch. Spec S7 says so. One task, R16, since all three change base-switch.js.
- 2026-12-25 — R16 dispatched to worker-38 (Claude, Standard).
- 2026-12-26 — R16 accepted (band: self): the sub-lead read the whole change and ran every leak case on it; only the two accepted routes still publish. Suites pass except three files that failed once under load and pass alone.
- 2026-12-26 — Choice: R16, beforePush: the second check in `--finish` is left out, since it would refuse the finish of a thread that committed a file by mistake, then untracked and ignored it.
- 2026-12-26 — Choice: R16, pushRefusal: a source `HEAD` is refused while a ref git would take for it exists (for example `refs/tags/HEAD`); the refusal offers the branch name.
- 2026-12-26 — Choice: R16, setAside: copies are in `base-switches/copies/<thread>/<operation>/<member>/`; a staged version is `<path>.staged`, a clash gets a number; the answer lists every file in that folder.
- 2026-12-26 — Choice: R16, base-switch.js: a new refusal code `copy_failed`; submodule entries are not judged; the backup keeps files `HEAD` holds.
- 2026-12-26 — Accepted Risks read again for a later switch: seven rows say it is refused too, two rows closed by the push forms are gone, and rows for Try's backup, the Windows conflict copy and a staged version changed since are added.
- 2026-12-26 — Attempt 12 on `178a2c7be`: the lead's half PASS, the Claude half FAIL with two gaps (REMEDIATION-12.md). A private file in a local commit is published after a pick or squash merge over a path the branch holds; reproduced, with the lead for Collin. The `refs/remotes/HEAD/HEAD` gap is a forged ref and joins that Accepted Risks row.
- 2026-12-26 — Six Accepted Risks rows had been written into the Check Once Built table by mistake; moved. The pick row there is reopened and the Windows row names all three refs.
- 2026-12-26 — Collin chose to fix the pick leak (card 650e912a-493e-ae24-d248-41ae818ca505): R17 compares contents, pushes the full branch name and ignores replace refs. The runs the lead asked for found two more holes (REMEDIATION-12.md, The runs): a commit that changes an unpublished private file, and an archived commit brought into another thread. With the lead before R17 is dispatched. Seven Accepted Risks rows corrected by those runs.
- 2026-12-26 — The lead approved R17 in the wider form: a changed file counts when the commit's own unpublished history added it, and arguments that cannot be worked out are refused. That Archive should copy protected files outside git is with Collin on a card; if yes it is R18, after R17 and in the same attempt 13.
- 2026-12-26 — No `WIP: archived` commit made under this feature exists: no switch journal is in this machine's state, and `base-switch.js` is neither in the installed app nor on any branch on GitHub.
- 2026-12-26 — R17 dispatched to worker-39 (Standard, Claude) from the brief in REMEDIATION-12.md's terms.
- 2026-12-26 — R17 accepted (band: self, tricky): the sub-lead read the whole change, repeated the 210 runs and 85 further ones, and found one more hole, `cherry-pick --boundary`. Machine 99 passed and 40 cached, viewer Node 137 and 77, test-support 3 and 7, none failed.
- 2026-12-26 — Choice: R17, revisionsIn (the sub-lead, at acceptance): a pick or revert takes only listed options, and any other is refused with "name the commits"; shortened long options are refused too.
- 2026-12-26 — Choice: R17, bringRefusal: a file `HEAD` holds ends with "Ask the user about it"; one it lacks keeps the old sentence.
- 2026-12-26 — Choice: R17, bringRefusal: a squash merge is refused also when a private version was only in between and the last commit cleaned it up.
- 2026-12-26 — Choice: R17, pushRefusal: `HEAD` alone is sent to the branch's own name; the branch name alone is mapped by git as before; a detached checkout is refused.
- 2026-12-26 — Choice: R17, git(): while files are protected, git ignores replace refs when it merges, picks or reverts.
- 2026-12-26 — Collin chose Keep them out for Archive (card d726ebbe-8cab-fb30-5085-f975464d40d9): task R18, no change in viewer/pages.
- 2026-12-26 — R18 dispatched to worker-40 (Standard, Claude).
- 2026-12-26 — R18 accepted (band: self, tricky): commit 262f235f5. The sub-lead read the whole diff, ran the leak from start to finish in seven forms with none leaking, corrected the browser test's locator and ran it, and ran the machine, viewer-node and test-support suites.
- 2026-12-26 — Choice: R18, keepFromArchive: a file whose removal is staged but which is private on disk again is copied, as stage treats it as new.
- 2026-12-26 — Choice: R18, keepFromArchive: the list is computed with add -A on a copy of the index; this leaves unreferenced blobs in the local object database, which no ref holds and no push sends.
- 2026-12-26 — Choice: R18, receipt: copies is [{folder, files}], one entry per checkout, and lists every Archive copy the thread has, also from an earlier Archive.
- 2026-12-26 — Choice: R18, hub: a legacy-archived thread's page shows the items too; while an Archive is unfinished they are added only when its list already needs attention, so they never change its phase.
- 2026-12-26 — Choice: R18, limits: over 20 checkouts the page shows 19 and a count; the lead's context names up to 2000 characters of file names per checkout, then a count.
- 2026-12-26 — Choice: R18, tests: service.archiveFault is a test hook for the three stop points.
- 2026-12-26 — The lead accepted deliberate copying of a private file's text as a risk (lead-check). Refusing `merge -F` and `--file` while files are protected is approved as part of R19, which waits for Collin's choice on attempt 13.
- 2026-12-26 — Collin chose to fix everything attempt 13 found, task R19 (source: user, card f522bd83-81d2-2f8d-7e69-b5da9836a86e).
- 2026-12-26 — Collin's rule for attempt 14, the last hunt for rare leaks (source: user, card f522bd83-81d2-2f8d-7e69-b5da9836a86e): a leak that needs an unusual setting, an odd command, raw git or a deliberate act goes to Accepted Risks and on the Done card, with no new round; a leak that takes only normal steps goes through the lead to Collin before any code changes; an unsure one goes to the lead with its exact steps. It covers leaks only: a failing Spec validation command, a full-run failure not already on main, or something broken in ordinary use is handled as before.
- 2026-12-26 — R19 dispatched to worker-41 (Standard, Claude).
- 2026-12-26 — R19 accepted (band: self, tricky): commit fa3c42772. The sub-lead read the whole diff, fixed a leak of files in a folder the new base ignores and the old base tracks files in, stopped a refused checkout from leaving limits behind, took out a change of merge strategy, broke six parts once, and ran the extended matrix (5 x 390 runs, no leak), 75 setting values and the suites.
- 2026-12-26 — Choice: R19, merges: a branch, tag, FETCH_HEAD or upstream named in a merge stays as written, so the default message keeps the name; every other revision is replaced by the commit that was checked.
- 2026-12-26 — Choice: R19, picks and reverts: a range is replaced by the full names of its commits.
- 2026-12-26 — Choice: R19, refusals: a commit is shown by its first seven characters.
- 2026-12-26 — Choice: R19, push: with files protected, push.followTags and push.recurseSubmodules are switched off.
- 2026-12-26 — Choice: R19, abort: the answer has a field protected with the files the kept commits add.
- 2026-12-26 — Choice: R19, additions: a parent number a commit does not have is a failure, not an empty answer.
- 2026-12-26 — Choice: R19, pull.twohead: left alone; with the value ours a switch answers that nothing was left to move and goes back, and nothing is lost or sent.
- 2026-12-26 — Verification attempt 14 on 1f6457412: the lead's half PASS, the Claude half FAIL (REMEDIATION-14.md). Three unusual leak routes and one rare path are in Accepted Risks by Collin's rule; five routes with only normal steps and two unsure ones are with the lead. No code changes before the answer.
- 2026-12-26 — The lead: E and N from verification attempt 14 go to Accepted Risks; A, B, D, S and K are with Collin. N was run on the comparison commit and leaks there too.
- 2026-12-26 — Collin chose to fix A, B and D from attempt 14 and to accept S and K (card 1e22a5f2-3ee6-ded3-7f3a-dd01a78b5644); the protected-files part of S7 says so. R20 added.
- 2026-12-26 — R20 dispatched to worker-42 (Standard, Claude).
- 2026-12-26 — R20 accepted (band: self): commit 86e38415a. The sub-lead read the whole change, ran the attempt 14 steps again (A, B and D publish nothing), both changed suites, and broke five parts once.
- 2026-12-26 — Choice: R20, answer: copies gets a field in_checkout beside files.
- 2026-12-26 — Choice: R20, answer: a new refusal code check_failed when the old rules cannot be read.
- 2026-12-26 — Choice: R20, B: what the new base ignores is asked of the checked-out rules, without the saved list.
- 2026-12-26 — Choice: R20, A: a folder the old rules name is listed whole also for files written during the switch, with the old tip's files as exceptions.
- 2026-12-26 — Choice: R20, D: a file an earlier list protects does not become an exception because a later tip tracks it.
- 2026-12-26 — Choice: R20, D: what only the new base ignores is still listed file by file after an abort.
- 2026-12-26 — Choice: R20, protocol-rules.test.js: one asserted phrase follows the rewritten sentence in lead.md.
- 2026-12-26 — Verification attempt 15 on fc847745b: the lead's half PASS, the Claude half FAIL (REMEDIATION-15.md). A, B and D are closed; R20 broke a second switch after an abort when a newer new base was merged. With the lead; no code changes before the answer.
- 2026-12-26 — The lead: R21 fixes merged-base-file and too-many-files; own-excludes and newline-name go to Accepted Risks. Before attempt 16 the sub-lead runs random sequences of switch, merge, commit, abort, round and second switch.
- 2026-12-26 — R21 dispatched to worker-43 (Standard, Claude).
- 2026-12-26 — R21 accepted (band: self): commit ad278c5c1. The attempt 15 steps for both gaps work again, five parts broken once each failed a test, 261 machine and 132 viewer tests pass.
- 2026-12-26 — Choice: R21, base-switch.js: files that leave with the new base are excepted only while the checkout is cleaned and reset (rec.leaving), not saved in rec.except as the brief says; a saved exception would leave a later private file at that path unprotected.
- 2026-12-26 — Choice: R21, base-switch.js: MERGE_HEAD counts, so a merge of the new base left stopped on conflicts takes its files too; what it brought is not copied.
- 2026-12-26 — Choice: R21, base-switch.js: a path with conflicts counts as held only when rec.base tracks it, as before.
- 2026-12-26 — Choice: R21, base-switch.js: a folder that holds only merged files is not listed.
- 2026-12-26 — Choice: R21, base-switch.js: a name already on the list stays on it when the merge brings a file there; only the file leaves.
- 2026-12-26 — Choice: R21, base-switch.js: asIn became one update-index call.
- 2026-12-26 — The worker saw three more ways: a committed edit of a merged file brought back after an abort (older than R20, the case Collin accepted on card 3679fcf6), a squash merge or pick of the new base, and a ! rule over thousands of files. All three are in Accepted Risks; the lead was told of the first two.
- 2026-12-26 — Verification attempt 16 on dca9cf5ed: PASS, both halves.
- 2026-12-26 — The lead: no full run on that commit. Merge origin/main first (507 commits, 26 conflicts), have the merge commit verified by a fresh Claude verifier and the lead, then one full run on it. If main moves again it is not chased unless it conflicts.
- 2026-12-26 — Merged origin/main a09eb0b3c as c1d0b8707: 26 conflicts resolved keeping both sides, one fix in viewer/app/quiet.js; suites, browser specs and the leak matrix pass; attempt 17 checks it
- 2026-12-26 — Attempt 17 passed on a6eb6307f, both halves, no gaps; the full run is next
- 2026-12-26 — Full run on 547e069ae: six failed tests, each also failing on main a09eb0b3c with the same error (one of them only with a slowed program); recorded in COMPLETION.md
- 2026-12-26 — The lead accepts the full run on 547e069ae: the reuse query from it to the tip is eligible with no focused commands. The umask failure is a race in the test on code this branch does not change. Status done.
