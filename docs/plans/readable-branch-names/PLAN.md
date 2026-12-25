---
slug: readable-branch-names
status: verifying
created: 2026-12-24
---

# Readable branch names

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | MAP.md Not checked | Areas the Spec relies on | no | Settled, Decision 12 |
| 2 | Hub and machine versions can differ | Older machine accepts only `wc/<id>` | no | Settled, Decision 9 |
| 3 | `wc/x` and `wc/x/y` cannot coexist in Git | Readable part must not equal an ID | no | Settled, Decision 6 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough | Collin picked it | user |
| 2 | Existing threads keep their branches; a pushed branch is never renamed | Confirmed with IDEA.md | user |
| 3 | No mockups | No screen changes; only the text of the name differs | defaulted |
| 4 | Worktree folders keep their ID-only path | Folder paths are parsed and recorded in many places and are not the branch name Collin asked about | defaulted |
| 5 | The name comes from the thread's short title, set once by the first title card, before anything is on GitHub | Collin picked it over the first message | user |
| 6 | Name part is ASCII lowercase words joined by hyphens, at most 40 characters; a title with no usable ASCII keeps the ID-only branch | Matches `safeName`; avoids odd refs | defaulted |
| 7 | Rename the local branch in place; identity digests use the ID-only form | Native lead bindings are fixed at launch and include the branch, so a plain rename would lock the live lead out | defaulted |
| 8 | Rename only while one ready lead is the sole live or starting session; otherwise keep the wanted name and try again later | Children and build bindings record the exact branch | defaulted |
| 13 | Considered and rejected: keep `wc/<id>` locally and use the readable name only on GitHub. It avoids the rename, but `git branch` on the computer would still show random characters, which IDEA.md names as part of the problem, and Collin was told the branch itself gets the name | IDEA.md, answered name question | review-round-1 |
| 14 | The first title card fixes the name even if the rename has to wait; while a rename's outcome is unknown, actions that need the branch refuse and can be repeated | A lost reply must never lead to using a stale branch | review-round-1 |
| 9 | A machine without the rename route leaves the thread on `wc/<id>`; no version negotiation | Everything keeps working with the old form | defaulted |
| 10 | Stub leads repost their title on the first turn | One naming path for every thread | defaulted |
| 11 | Merged package parts are found by matching the ID in merged pull requests' branch names | Works when the part lives on another computer, with no handoff format change | defaulted |
| 12 | Unchecked map areas resolved: `Service.git` (`machine/service.js:7263`) has no branch or refspec check; `asideScope` (`machine/service.js:3290`), `threadWorktree` (`:1914`) and `viewer/app/documents.js:29` parse the folder, which does not change; archive code reads no branch field; the only title edit besides the title card is on unopened stubs (`viewer/app/threads.js:326`), which have no branch; `createWorktree` and `createMultiWorktree` are the only branch creators; worker branches `wc-<id>-wN` are merged locally | Read in source at b35402426 | defaulted |

## Spec

Terms: `<id>` is the 12-hex thread ID. The **ID-only** branch is `wc/<id>`. The **named** branch
is `wc/<name>/<id>`. Both are valid forever; a thread has exactly one at a time.

```mermaid
flowchart TD
  A[New thread starts on its ID-only branch] --> B[Agent gives the thread its first title]
  B --> C{Title has usable letters or numbers?}
  C -- no --> K[Keep the ID-only branch for good]
  C -- yes --> D[Remember the wanted name]
  D --> E{Safe to rename now?}
  E -- already on GitHub --> K
  E -- busy or GitHub unreachable --> F[Carry on and try again at the next start or Done]
  F --> E
  E -- no answer --> G[Hold actions that need the branch until a retry confirms it]
  G --> E
  E -- yes --> H[Rename the local branch, same folder]
  H --> I[Everything uses the saved branch: agents, pull request, handoff]
```

### S1. One owner of the format
New `machine/lib/thread-branch.js` (pure, no I/O), required by machine and viewer code:
- `idOnly(id)` returns `wc/<id>`.
- `nameFrom(title)`: NFKD, drop combining marks, lowercase, replace each run outside `[a-z0-9]`
  with `-`, trim hyphens, cut to 40 characters at a hyphen where one exists, trim again. Returns
  null when empty. A result matching `/^[0-9a-f]{12}$/` gets the prefix `t-`, so it can never
  collide with an ID-only ref.
- `named(title, id)`: `wc/<name>/<id>`, or null.
- `matches(branch, id)`: true only for the ID-only branch or a well-formed named branch of that
  exact ID (name: 1-42 characters, `[a-z0-9]` words joined by single hyphens, not 12 hex).
- `identity(branch, id)`: the ID-only branch when `matches`, otherwise the input unchanged.

No other file builds or pattern-matches these forms.

### S2. Creation is unchanged
A new thread still starts on `wc/<id>`, in `<stateDir>/worktrees/<project>/wc/<id>` (or
`workspaces/<id>`). The folder never changes. When a checkout is made from a named remote branch
(import, reopen), `createWorktree` still uses the folder built from the ID-only form.
The hub's `adoptLeadReceipt` saves the branch the machine's receipt reports when it `matches`,
otherwise the ID-only one. When it first assigns a branch the machine created fresh, it sets
`thread.branch_unnamed = true`. Imports, reopened threads, threads that already have a branch,
assistants and project leads never get this flag, so existing threads are never renamed.
An unopened stub that is opened after the update is a new branch and does get it.

### S3. Naming
The first accepted `title` card on a thread with `branch_unnamed` decides the name for good. The
hub saves, with the title, `branch_wanted = named(title, id)`. If that is null it clears
`branch_unnamed` and the thread stays ID-only. Later title cards change only the title.

`settleBranchName` in the new `viewer/app/branch-name.js` does the rest, under the hub's thread
lock. It has an entry for callers already holding that lock. With no `branch_wanted` it does
nothing. It runs:
- after a deciding title card, outside that card's reply;
- before a non-lead session start, a lead restart, reserving an automatic lead switch or live
  restart, an export's status check and a `done` card's pull request check. These callers then use the reread `thread.branch`.

It does not call the machine while a lead switch or live restart of the thread is open
(`succession.pending`, `succession.needsReconcile`, `succession.gatedPending` or
`liveRestart.isPending`; the records alone outlive a finished switch); the names stay saved for the
next trigger.
Otherwise it saves `branch_unsure = true`, then calls hub-only `POST /v1/thread-branch` with
`{thread_id, project, from: "wc/<id>", to: branch_wanted, multi_repo?}`, bounded at 10 seconds:

| Reply | Hub does |
|---|---|
| `{result:"named", branch}` | Saves `thread.branch`, clears all three fields |
| `{result:"keep", reason}` (already on GitHub, or Git cannot use the name) | Clears all three; ID-only for good |
| `{result:"later", reason}` (another session, GitHub unreachable or slow, Git operation in progress, checkout missing, detached or on another branch) | Clears only `branch_unsure` |
| 404 (older machine) | Clears all three |
| Timeout, transport error, any other error, or `{result:"partial"}` | Keeps all three |

While `branch_unsure` is still set after settling, the saved branch may be wrong, so the start,
restart, export or `done` that asked is refused with "Couldn't confirm this thread's branch yet;
try again in a minute", and running it again settles again with the same target. A live
restart the user asked for is a restart: it is refused before anything is saved or stopped. Only an
automatic switch is skipped silently and considered again on its next check. For both, settling
comes before any check that compares the saved branch or workspace with the machine's. In every other
case that caller carries on normally. The title card itself never fails.

### S4. The machine rename
`POST /v1/thread-branch` validates with `matches`, takes the thread lock, then each repository's
queue. For every member it first checks, before changing any:
1. the recorded lead checkout exists and is on `from` or already on `to`;
2. the thread has no live or starting session besides one ready lead, or no session at all, and
   no archive fence stands;
3. no merge, rebase, cherry-pick or revert is in progress;
4. `git ls-remote origin` shows neither `from` nor `to`.

A member already on `to` skips checks 2 to 4.

The reply depends only on where the members end up, whatever this call did:
- all on `to`: `named`;
- some on `to` and some not: `partial`;
- none on `to`: `keep` when check 4 finds a published branch or Git refuses the name, otherwise
  `later`.

The call has 6 seconds in total from its arrival, shorter than the hub's 10. When its turn for a
lock or queue comes after that, it changes nothing; the hub has by then timed out, keeps
`branch_unsure`, and its next attempt gets a clear answer. `git ls-remote` is killed at the limit, which
releases the locks. Both reply by the rule above.

After these checks, in one synchronous stretch with no `await`, each member still on `from`
rechecks its current branch, check 3, and that no `refs/remotes/origin/<from>` exists, then runs
`git branch -m <from> <to>`. `Service.git` also runs its commands synchronously, so no managed
commit, merge or push can fall between the recheck and the rename. If one member of a multi-repo
thread fails, the ones renamed in this call are renamed back, then the reply rule applies.

Every session record of the thread whose branch is `from`, including `repos[alias].branch`, is
changed to `to` and persisted before replying `named`. Worker records are untouched. A repeat after
a crash or lost reply finds the members on `to`, completes the records and replies `named`.

### S5. A live lead keeps its access
Digests of a thread's checkout use `identity(branch, thread_id)` in place of every raw thread
branch, both `session.branch` and each `session.repos[alias].branch`: `binding` and `checkout` in `machine/lib/native/documents.js`, and `workspace` in
`machine/lib/native/selection.js`. ID-only threads produce byte-identical digests, so saved
assignments and running leads stay valid. The equality gates at `documents.js:73`,
`selection.js:100` and `shell.js:13` become `matches(branch, thread_id)`. Checks comparing the
recorded branch with the actual checkout stay exact. `build.js` is unchanged because S4 refuses
while a child is live.

### S6. Readers use the saved branch
- Hub: replace every rebuilt `wc/${id}` in `viewer/app/` (`handoff.js`, `handoff-ops.js`,
  `sessions.js`, `threads.js`, `cards.js`, `packages.js`) with `thread.branch`, falling back to
  `idOnly` when a record has none. Import uses `file.branch`.
- Machine starts: a multi-repo worker is cut from `input.base` and a multi-repo verifier from
  `input.verify_ref` (`createMultiWorktree`), which the hub already fills with `thread.branch`. The
  ID-only form is only the fallback when a caller sends neither.
- `ownsDeferredStub` accepts the saved branch in the summary.
- `/v1/plan-files`, `/v1/try` and `/v1/handoff` (`status`, `known`) accept an optional
  `branch`. It must `matches` the request's thread ID, or the request is refused as invalid; absent
  means ID-only. The hub always sends it for threads with a named branch. Other handoff actions and
  the remote checkout replace their regex with `matches` for the request's thread ID.
- Handoff files keep their versions. `validateHandoffFile` accepts `branch` when it `matches`
  the thread ID. An older hub refuses a named file as it does today for an unknown branch.
- An export pushes the saved branch. A thread still without a name is exported ID-only and
  clears `branch_unnamed` and `branch_wanted`.
- `remote-plan.js` keeps `branch` in its refresh snapshot, and the Try route and import's `known`
  request send it.
- `pollPackages`' merged check makes one `gh pr list --state merged --search
  "merged:>=<date the package was created>" --limit 1000 --json url,headRefName` call per
  coordinator with unmerged parts, and picks each part with `matches`.

### S7. Agent rules and docs
- `protocol/app/lead.md` defines `<branch>` once: the output of `git branch --show-current` in
  the thread's checkout, read immediately before use, since it gains its name shortly after the
  first title card. Every `wc/<thread-id>` branch use there becomes `<branch>`. The thread ID is
  its last segment.
- The title rule: every lead posts `title` on its first turn; a stub's lead reposts the stub's
  title when it still fits.
- `sub-lead.md` uses `<branch>`. `project-lead.md` finds another thread's branch with
  `git branch -r --list 'origin/wc/<id>' 'origin/wc/*/<id>'`.
- Update `machine/API.md`, `viewer/app/API.md`, `machine/AGENTS.md` and `viewer/AGENTS.md` for the new route, fields
  and file, and `docs/guide/` wherever it describes thread branches.

### Edge cases
- Two threads with one title differ by ID.
- A lead that commits, or has uncommitted work, before the rename loses nothing.
- Restart, account switch and archive after naming use the saved named branch and the same folder.

### Non-goals
Renaming existing or published branches; worker branch or folder names; branches made by project
tools; following later title changes.

### Owners
- Branch format and identity: `machine/lib/thread-branch.js`; callers: machine service, native
  modules, try, viewer/app.
- Deciding when to name, `branch_unnamed`, `branch_wanted`, `branch_unsure`: `viewer/app/branch-name.js`; callers:
  title card, session start, lead restart, export, done card. `adoptLeadReceipt` sets the first flag through it.
- Performing the rename and updating session records: the `/v1/thread-branch` handler in
  `machine/service.js`; caller: `viewer/app/branch-name.js`.

### Validation
Run from the repository root. Extend existing files except for the two new unit files.
1. `node --test machine/test/thread-branch.test.js` (new): S1, including non-Latin, long, 12-hex
   and malformed names, and another thread's ID.
2. `node --test machine/test/service.test.js`: S2 and S4 with real temporary repositories: rename,
   repeat, published, busy, unreachable and hanging remote (short injected limit), in-progress merge,
   detached checkout, a repository queue held past the limit (no rename runs afterwards), import into the ID-only folder.
3. `node --test machine/test/multi-repo-workspace.test.js`: S4 across members, including one failure, a
   failed repeat after a partial rename (`partial`), a completing one (`named`), and a worker and verifier started after the rename.
4. `node --test machine/test/native-runner.test.js machine/test/native-providers.test.js`: S5, a
   live lead commits a document and uses its shell before and after the rename, and a multi-repo
   lead commits a document after it.
5. `node --test machine/test/plan-files.test.js machine/test/try.test.js`: S6 machine readers.
6. `npm --prefix viewer test -- test/branch-name.test.js` (new): S3, every table row, a second title card,
   a hub restart with `branch_unsure` set, open and finished lead switches, a switch considered while unsure, a refused then repeated start and
   `done`, and that an existing thread is never renamed.
7. `npm --prefix viewer test -- test/app-handoff.test.js test/app-handoff-import.test.js
   test/app-handoff-ops.test.js test/app-remote-plan.test.js test/app-packages.test.js
   test/app-done-gate.test.js test/multi-repo-projects.test.js`: S6 hub readers, both forms.
8. `npm --prefix viewer test -- test/protocol-rules.test.js`: S7.
9. `git grep -nE 'wc/\$\{' -- machine viewer/app ':!machine/test' ':!machine/lib/thread-branch.js'`
   prints nothing.
10. `node test-support/pick-tests.js --base <merge-base>` and the targeted commands it prints.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A multi-repo rename fails partway, renaming back also fails, and the leftover branch is then pushed: the thread stays "unsure" until fixed by hand | Three unlikely failures together | review-round-3 |
| A commit typed directly in a shell at the exact moment of the rename can fail once and need repeating | Millisecond window; nothing is lost; `wc.js git` commits cannot interleave | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Post a title through the real card path, then start a child and export while the real rename settles. The card returns, neither hangs on the thread lock, and each uses the branch the machine reported | 1 |
| 2 | After a real rename, remote plan discovery finds the plan, Try selects the named branch's tip, and an exported file imports onto the named branch in the ID-only folder | 1 |
| 3 | Drop the reply to a real rename, then post `done` for a pull request on the named branch. The saved branch is corrected first and the card is accepted | 2 |
| 4 | After a real multi-repo rename, restart the native lead through the hub. It is eligible, and the replacement starts on the named branch in the same workspace | 2 |
| 5 | Drop the reply to a real multi-repo rename, then let an automatic lead switch become due. The hub corrects the branch first and the new lead starts on it | 3 |

## Review Rounds

### Round 1 — 2026-12-24

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `0e84457e1938c3a942bf0a7ebc9a780b5931c5aa`. **Outcome:** unclean.

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | blocking | S5 leaves `repos[alias].branch` in the document binding | upheld | S5 normalises member branches |
| both | blocking | Multi-repo workers and verifiers start from a rebuilt `wc/<id>` | upheld | S6 machine starts; Validation 3 |
| mechanics | major | No durable record that a rename may have landed | upheld | S3 `branch_unsure`, saved before the call |
| both | major | Unknown outcome lets starts, export or Done use a stale branch | upheld | S3 refuses while unsure; `done` is a trigger |
| both | major / minor | A second lead (switch, restart) is not excluded | upheld | S3 hub check; S4 check 2 |
| mechanics | major | A later title could change the chosen name | upheld | S3: first card decides for good |
| mechanics | major | Managed Git writes can run between check and rename | upheld | S4 synchronous recheck and rename |
| mechanics / intent | major / minor | 200 merged pull request cap can miss a part | downgraded | Minor: needs 200 merges between polls. Fixed anyway by searching from the package's start date |
| intent | minor | Simpler GitHub-only naming not recorded | upheld | Decision 13 |
| intent | minor | S7 omits `viewer/AGENTS.md` | upheld | Added |
| mechanics | minor | Card, child start and export against a real rename | check-once-built | Row 1 |
| mechanics | minor | Remote plan, Try, import after a real rename | check-once-built | Row 2; missing `branch` in requests added to S6 |

### Round 2 — 2026-12-24

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `30825454a7333578d6e0fa16ab0dac72ceef642a`. **Outcome:** unclean.

**Changed since Round 1** (`git diff 0e84457e1 30825454a -- docs/plans/readable-branch-names/PLAN.md`): S3 rewritten (first title decides,
`branch_unsure`, new triggers and refusals); S4 rewritten (checks, synchronous rename, `partial`);
S5 covers member branches; S6 adds machine starts, request senders and the package search; S7 adds
`viewer/AGENTS.md`; Decisions 8, 13, 14; Validation 3, 4, 6; Check Once Built 1 and 2.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Rolling back only this call's renames can leave a split checkout reported as `keep` or `later` | upheld | S4 reply rule by end state |
| mechanics | major | An automatic lead switch can use the stale branch after a lost reply | upheld | S3 trigger and skip while unsure |
| both | major / minor | Remote probe and queue waits have no machine limit | upheld | S4 6-second total |
| intent | minor | A missing or detached checkout has no reply and blocks later actions | upheld | S4 reply rule: `later` |
| intent | minor | Finished switch records would block naming forever | upheld | S3 names the state checks |
| mechanics | minor | Done after a lost rename reply | check-once-built | Row 3 |
| mechanics | minor | Native multi-repo lead restart after a rename | check-once-built | Row 4 |

### Round 3 — 2026-12-24

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `1b2a7746df112a617c755d6af2ca413f746ab168`. **Outcome:** clean.

**Changed since Round 2** (`git diff 30825454a 1b2a7746d -- docs/plans/readable-branch-names/PLAN.md`): S3 adds the automatic switch and live restart
trigger, the exact open-switch checks and wider `later` reasons; S4 has one reply rule based on
where the members end up and a 6-second total limit; Validation 2, 3, 6; Check Once Built 3 and 4.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | minor | A live restart has no later check, so it must be refused, not skipped | upheld | S3 |
| mechanics | major | Switch and live restart compare the workspace before settling | downgraded | Minor: needs a lost reply and an account switch together, and the next start or `done` corrects it. One-line order rule added to S3 |
| mechanics | major | A rename queued behind a fetch can answer after 6 seconds | downgraded | Minor: the late turn changes nothing (S4), so the cost is one repeated action. Stated outright, with a held-queue test |
| intent | minor | Rare path: failed rename, failed rename-back, then a push | accepted-risk | Accepted Risks |
| mechanics | minor | Automatic switch after a lost real rename reply | check-once-built | Row 5 |

## Prior Work

None.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | The one owner of the branch format (S1) | `machine/lib/thread-branch.js`, `machine/test/thread-branch.test.js` | light | worker-3 (gpt-6-luna) | 1 | done |
| T2 | Machine creation and the rename route (S2, S4, S6 machine starts); tricky | `machine/service.js`, `machine/test/service.test.js`, `machine/test/multi-repo-workspace.test.js` | standard | worker-7 (gpt-6.1-terra, xhigh) | 2, 3 | done |
| T3 | A live native lead keeps its access (S5); tricky | `machine/lib/native/{documents,selection,shell}.js`, native tests | standard | worker-10 (gpt-6.1-terra) | 4 | done |
| T4 | Handoff uses the saved branch (S6 hub) | `viewer/app/handoff*.js`, `hub.js` status request, their tests | standard | worker-8 (gpt-6.1-terra, xhigh) | 7, 9 | done |
| T5 | Agent rules (S7 protocol) | `protocol/app/{lead,sub-lead,project-lead}.md`, `viewer/test/protocol-rules.test.js` | standard | worker-2 (gpt-6.1-terra) | 8 | done |
| T6 | Machine readers: plan files, Try, handoff (S6 machine), after T2 | `machine/service.js`, `machine/lib/try.js`, their tests | standard | worker-12 (gpt-6.1-terra, xhigh) | 5, 9 | done |
| T7 | Deciding and settling the name in the hub: logic, title card, starts, lead restart, done (S3, S2 hub); tricky | `viewer/app/branch-name.js`, `{sessions,threads,cards,hub}.js` call sites, `viewer/test/branch-name.test.js` | standard | worker-11 (gpt-6.1-terra, xhigh) | 6 | done |
| T8 | Real hub and real machine around a rename, after T3, T6, T11; Check Once Built 1-5 | existing real-machine viewer tests | standard | worker-15 (gpt-6.1-terra, xhigh) | Check Once Built 1-5 | done |
| T9 | API docs, routers and guide (S7), after T8 | `machine/API.md`, `viewer/app/API.md`, routers, `docs/guide/` | standard | worker-17 (gpt-6.1-terra) | 8, 10 | done |
| T10 | Other hub readers use the saved branch (S6 hub), split from T4 | `viewer/app/{sessions,threads,cards,packages,remote-plan,routes,gallery}.js` and their tests | standard | worker-9 (gpt-6.1-terra, xhigh) | 7, 9 | done |
| T11 | Settle before a lead switch, live restart and export (S3), after T7; tricky | `viewer/app/{succession,live-restart,handoff}.js` and their tests | standard | worker-14 (gpt-6.1-terra, xhigh) | 6, 7 | done |
| T12 | A real multi-repo rename, then a lead restart and an automatic switch (Check Once Built 4 and 5), split from T8 | `viewer/test/app-planning-remote-{single,multi}.test.js`, `viewer/test/app-lead-succession.test.js` | standard | worker-19 (gpt-6.1-terra, xhigh) | 4, 5 | done |
| R1 | The lead switch's plan status request sends the named branch (S6), from verification 1 | `viewer/app/succession.js`, `viewer/test/app-lead-succession.test.js` | standard | worker-20 (gpt) | 7 | done |
| R2 | A replacement worker keeps the dead worker's own branch (S3), from the full run after verification 2 | `viewer/app/sessions.js`, `viewer/test/app-hub-delivery.test.js`, `viewer/test/branch-name.test.js` | standard | worker-21 (gpt-6.1-terra) |  | done |

## Log

- 2026-12-24: Ready check: hub and machine answer, Claude Code 2.1.357 and Codex 0.178.0 installed, Codex preflight passes.
- 2026-12-24: Build started. Decomposed into T1-T9; Check Once Built 1-5 are owned by T8.
- 2026-12-24 — T5 accepted (band: scout, read by the sub-lead because no scout is available): agent rules use <branch>.
- 2026-12-24 — Choice: T5, sub-lead.md: the short meaning of <branch> is written inline there too; worker reported none, I listed 1.
- 2026-12-24 — T1 first attempt reviewed at da243e86c, but it sent two results and the merge tool refuses that; worker-3 lands the same files. Its old worktree wc-bd6509c3592d-w1 stays unmerged.
- 2026-12-24 — T1 accepted (band: scout, read by the sub-lead because no scout is available): branch format owner and its tests.
- 2026-12-24 — Choice: T1, thread-branch.test.js: cases grouped into three tests.
- 2026-12-24 — T2: worker-4 stopped without changing anything. Rewritten brief with a step-by-step design, effort raised to xhigh. Creation and starts (S2, S6 machine starts) moved to T6. The rename logic goes in machine/lib/branch-rename.js, called by the route in service.js.
- 2026-12-24 — T4: worker-6 stopped without changing anything. Split into T4 (handoff) and T10 (other hub readers) with line-by-line briefs, effort raised to xhigh. The sub-lead committed the two small shared helpers in viewer/app/branch-name.js that both need.
- 2026-12-24 — T3: worker-5 left working but uncommitted code (132 of 132 native tests pass when I run them). A fresh worker lands it, adds three missing checks and reports.
- 2026-12-24 — T4 accepted (band: scout, read by the sub-lead because no scout is available): 197 handoff tests pass.
- 2026-12-24 — Choice: T4, handoff-import.js: a file whose branch differs from the branch saved for that thread is refused before anything is inspected.
- 2026-12-24 — Choice: T4, handoff-ops.js: each new operation saves its branch and uses it through every replay; older operations fall back to ID-only.
- 2026-12-24 — Choice: T4, handoff-ops.js: the check before a claim also sends the optional branch in its status request.
- 2026-12-24 — T3 accepted (band: scout, tricky, read by the sub-lead): 132 native tests pass; ID-only digests equal the old formula.
- 2026-12-24 — Choice: T3, native-runner.test.js: older fixtures with placeholder thread IDs now use a valid 12-hex ID, since the gates check it. Worker reported none; I listed 1.
- 2026-12-24 — T10 accepted (band: scout, read by the sub-lead): 160 of 161 pass; the one failure is an older poll test that expects the replaced query, repaired as step 0 of T7.
- 2026-12-24 — Choice: T10, threads.js: a 4 MB reply limit for the merged list, and one failing part does not stop the others.
- 2026-12-24 — Choice: T10, cards.js: a two-part follow-up is recognised by the saved branch or the ID-only one.
- 2026-12-24 — T7 split: the lead switch, live restart and export call sites are T11.
- 2026-12-24 — T2 accepted (band: self, tricky, read by the sub-lead): 170 service and 20 multi-repo tests pass. One gap found while reading, a late reply that says later without looking at the checkouts, is part 0 of T6.
- 2026-12-24 — Choice: T2, branch-rename.js: the remote check runs in its own process group, which is killed at the limit.
- 2026-12-24 — Choice: T2, branch-rename.js: Git's refusal messages decide between keep and later; an unexpected inspection error is later.
- 2026-12-24 — Choice: T2, service.js: time spent on authorization and reading the body counts against the 6 seconds.
- 2026-12-24 — Choice: T2, tests: one shared fixture for the unsafe states and one for the multi-repo retries.
- 2026-12-24 — T6 accepted (band: scout, read by the sub-lead): plan files, Try, service and multi-repo suites pass (4, 36, 170, 21). The sub-lead moved a 150 ms test limit so that it covers only the held-queue cases.
- 2026-12-24 — Choice: T6, branch-rename.js: a member without a usable folder counts as unavailable, so the reply still reflects members already renamed.
- 2026-12-24 — Choice: T6, plan-files.test.js: a wrong-branch exact read is asserted through the route's existing 200 unsafe reply.
- 2026-12-24 — T7 accepted (band: self, tricky): the settle rules, title card, child starts, lead restart, Done and browser privacy. Six focused files 250 pass; chat, polling, restart, switch, handoff, native and session suites 697 pass on the merged branch.
- 2026-12-24 — Choice: T7, older machine: only a 404 whose text is `not found` counts as a machine without the route; any other 404 stays uncertain.
- 2026-12-24 — Choice: T7, time limit: the hub also races the machine call against its own timer, so a hanging reply cannot hold the thread lock.
- 2026-12-24 — Choice: T7, browser privacy: the three fields are removed in the shared JSON serializer (`chat-cache.js`) through `publicThread`, not at each route.
- 2026-12-24 — Choice: T7, tests: in-process hub with the existing fake machine, a temporary `gh` shim for Done, and an additive test-map entry.
- 2026-12-24 — Choice: sub-lead, `hub.js`: Done takes the thread lock before the pull request check only when a name is waiting (`branch-name.js` `waiting`), so other threads behave as before. The existing multi-repo deadline test showed the need. Fixed by the sub-lead because the worker had already sent its result.
- 2026-12-24 — T11 started (worker-14). worker-13 was stopped within a minute, before changing anything, because it began from a commit missing half of the `waiting` change.
- 2026-12-24 — T11 accepted (band: self, tricky): settling before automatic switches, gated and live restarts and exports; saved session branches follow a rename. 849 viewer tests across the affected suites pass on the merged branch.
- 2026-12-24 — Choice: T11, `branch-name.js`: `settleForAutomatic` answers whether an automatic path may go ahead, so callers never read the naming fields.
- 2026-12-24 — Choice: T11, `succession.js`: restart admission got a check that runs before an open switch is cancelled, so a refused live restart cancels nothing.
- 2026-12-24 — Choice: T11, `branch-name.js`: on a confirmed rename only saved session and member branches equal to the old ID-only name change.
- 2026-12-24 — Choice: sub-lead, `succession.js` `recordPromotedExit`: a lead that exits while its branch is unconfirmed gets the usual ended card with Restart, which settles first. Settling comes before recovery is marked open, because an open recovery blocks settling and would leave the thread stuck.
- 2026-12-24 — T8 and T9 started together: T8 changes tests only and T9 documents only.
- 2026-12-24 — T9: worker-16 stopped without changing anything. Rewritten as a list of exact text edits for a fresh worker-17; the guide's line-number remap moves to the sub-lead, as a script run after the last merge.
- 2026-12-24 — T8 split: worker-15 proved row 3 and stopped with rows 1, 2, 4 and 5 undone. It continues with 1 and 2; rows 4 and 5 become T12.
- 2026-12-24 — T9 accepted (band: self, no scout): API docs, routers and guide text match the built code; protocol-rules 94 pass. The guide's line-number remap follows the last merge.
- 2026-12-24 — Choice: T9, `docs/guide/multi-repo.md`: added one sentence saying every repository in a thread shares the branch name.
- 2026-12-24 — T8 accepted (band: self, tests only): Check Once Built 1, 2 and 3 pass with a real app, machine, card path and temporary Git origins; `branch-name.test.js` run three times on the merged branch.
- 2026-12-24 — Choice: T8, tests: child start and export use separate threads, because a running child blocks export; the GitHub-shaped origin is a local SSH shim over a real bare repository.
- 2026-12-24 — Check Once Built 4 found a real bug: the machine's rename route refused every multi-repo thread, because it required a path where the app sends `multi:<id>`. Fixed by the sub-lead in `machine/lib/branch-rename.js`; the machine test now sends the real value and fails without the fix (T2's tests used a path the app never sends).
- 2026-12-24 — Check Once Built 4 passes (`app-planning-remote-single.test.js`, 22 pass). Its fixture's second repository got its own origin, because the first one was its origin and made the branch look published.
- 2026-12-24 — T12: worker-18 was stopped after reporting row 4; its test was finished and committed by the sub-lead. worker-19 does row 5.
- 2026-12-24 — T12 accepted (band: self, tests only): Check Once Built 5 passes with a real machine, two real repositories and a real lost reply. The test stops at the new lead existing on the machine on the named branch; the fake CLI cannot report it ready.
- 2026-12-24 — Choice: T12, tests: account, usage and lead-input readings are faked, and the old lead is marked ready directly because a fake terminal sends no readiness event.
- 2026-12-24 — Verification 1 (gemini-4-neon) on eb63f210d: FAIL with one gap, now R1: the lead switch's plan status request leaves out the named branch.
- 2026-12-24 — R1 accepted (band: self, no scout): the lead switch's plan status request sends the named branch; 182 pass on the merged branch.
- 2026-12-24 — Choice: R1, tests: driven through `assessApproval`, with the remote status reply mocked.
- 2026-12-24 — Verification 2 (gemini-4-neon) on 9ca1656d6: PASS, no gaps. The full run on that commit failed: a replacement worker is started on the thread's branch instead of the dead worker's own, now R2. Three other failing files are being checked against main.
- 2026-12-24 — R2 accepted (band: scout, read by me, no scout): a replacement worker keeps the dead worker's branch; 282 viewer and 60 machine tests pass on the merged branch.
- 2026-12-24 — Choice: R2, tests: the waiting replacement case is added to the existing rename test for waiting children (worker reported none).
- 2026-12-24 — Verification 3 (gemini-4-neon) on 7304488a0: PASS, no gaps. Full run on the same commit: every suite exit 0.
