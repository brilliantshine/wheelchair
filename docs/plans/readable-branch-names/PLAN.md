---
slug: readable-branch-names
status: ready-for-review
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
| 8 | Rename only while the lead is the sole live or starting session; otherwise keep the wanted name and try again later | Children and build bindings record the exact branch | defaulted |
| 9 | A machine without the rename route leaves the thread on `wc/<id>`; no version negotiation | Everything keeps working with the old form | defaulted |
| 10 | Stub leads repost their title on the first turn | One naming path for every thread | defaulted |
| 11 | Merged package parts are found by matching the ID in merged pull requests' branch names | Works when the part lives on another computer, with no handoff format change | defaulted |
| 12 | Unchecked map areas resolved: `Service.git` (`machine/service.js:7263`) has no branch or refspec check; `asideScope` (`machine/service.js:3290`), `threadWorktree` (`:1914`) and `viewer/app/documents.js:29` parse the folder, which does not change; archive code reads no branch field; the only title edit besides the title card is on unopened stubs (`viewer/app/threads.js:326`), which have no branch; `createWorktree` and `createMultiWorktree` are the only branch creators; worker branches `wc-<id>-wN` are merged locally | Read in source at b35402426 | defaulted |

## Spec

Terms: `<id>` is the 12-hex thread ID. The **ID-only** branch is `wc/<id>`. The **named** branch
is `wc/<name>/<id>`. Both are valid forever; a thread has exactly one at a time.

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
- On an accepted `title` card, when `branch_unnamed` is set, the hub saves
  `branch_wanted = named(title, id)` with the title. A null result saves nothing.
- Then, outside the card's reply, `settleBranchName(hub, id)` (new `viewer/app/branch-name.js`)
  runs under the hub's thread lock. It also runs before each non-lead session start and each lead
  restart, after which the caller must reread `thread.branch`. With no `branch_wanted` it does
  nothing. It never fails the title card, start or restart that triggered it. The machine call
  is bounded at 10 seconds.
- It calls hub-only `POST /v1/thread-branch` with
  `{thread_id, project, from: "wc/<id>", to, multi_repo?}`:

| Reply | Hub does |
|---|---|
| `{result:"named", branch}` | Saves `thread.branch`, clears both fields |
| `{result:"keep", reason}` (already on GitHub, name unusable in Git) | Clears both fields; the thread stays ID-only for good |
| `{result:"later", reason}` (another session live or starting, GitHub unreachable, Git operation in progress) | Keeps both fields for the next trigger |
| 404 (older machine) | Clears both fields |
| Timeout or transport error | Keeps both fields and `branch_wanted` unchanged |

- While `branch_wanted` is saved, a later title card replaces it unless a call has timed out
  or lost its reply, in which case the same target is retried so a rename that did land is
  recognised.
- Once named or kept, later title cards change only the title.

### S4. The machine rename
`POST /v1/thread-branch` validates with `matches`, takes the thread lock, then each repository's
queue. For every member it first checks, before changing any:
1. the recorded lead checkout exists and is on `from` or already on `to`;
2. no non-lead session of the thread is live or starting, and no archive fence stands;
3. no merge, rebase, cherry-pick or revert is in progress;
4. `git ls-remote origin` shows neither `from` nor `to`. A member already on `to` skips this check.

It then runs `git branch -m <from> <to>` in each member still on `from`. In a multi-repo
thread, if one member fails, the ones renamed in this call are renamed back and the reply is
`keep`, or `later` if renaming back also fails. Every session record of the thread whose branch
is `from`, including `repos[alias].branch`, is changed to `to` and persisted. Worker records are
untouched. Repeating the call after a crash or lost reply completes any remaining members
and records and returns `named`. A repeat never renames a branch twice.

### S5. A live lead keeps its access
Digests of a thread's checkout use `identity(session.branch, session.thread_id)` in place of the
raw branch: `binding` and `checkout` in `machine/lib/native/documents.js`, and `workspace` in
`machine/lib/native/selection.js`. ID-only threads produce byte-identical digests, so saved
assignments and running leads stay valid. The equality gates at `documents.js:73`,
`selection.js:100` and `shell.js:13` become `matches(branch, thread_id)`. Checks comparing the
recorded branch with the actual checkout stay exact. `build.js` is unchanged because S4 refuses
while a child is live.

### S6. Readers use the saved branch
- Hub: replace every rebuilt `wc/${id}` in `viewer/app/` (`handoff.js`, `handoff-ops.js`,
  `sessions.js`, `threads.js`, `cards.js`, `packages.js`) with `thread.branch`, falling back to
  `idOnly` when a record has none. Import uses `file.branch`.
- `ownsDeferredStub` accepts the saved branch in the summary.
- `/v1/plan-files`, `/v1/try` and `/v1/handoff` (`status`, `known`) accept an optional
  `branch`. It must `matches` the request's thread ID, or the request is refused as invalid; absent
  means ID-only. The hub always sends it for threads with a named branch. Other handoff actions and
  the remote checkout replace their regex with `matches` for the request's thread ID.
- Handoff files keep their versions. `validateHandoffFile` accepts `branch` when it `matches`
  the thread ID. An older hub refuses a named file as it does today for an unknown branch.
- `settleBranchName` runs before an export checks its status. An export always pushes the
  saved branch, so a thread without a name is exported ID-only and clears both fields.
- `pollPackages`' merged check makes one `gh pr list --state merged --limit 200 --json
  url,headRefName` call per coordinator with unmerged parts, and picks each part with `matches`.

### S7. Agent rules and docs
- `protocol/app/lead.md` defines `<branch>` once: the output of `git branch --show-current` in
  the thread's checkout, read immediately before use, since it gains its name shortly after the
  first title card. Every `wc/<thread-id>` branch use there becomes `<branch>`. The thread ID is
  its last segment.
- The title rule: every lead posts `title` on its first turn; a stub's lead reposts the stub's
  title when it still fits.
- `sub-lead.md` uses `<branch>`. `project-lead.md` finds another thread's branch with
  `git branch -r --list 'origin/wc/<id>' 'origin/wc/*/<id>'`.
- Update `machine/API.md`, `viewer/app/API.md` and `machine/AGENTS.md` for the new route, fields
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
- Deciding when to name, `branch_unnamed`, `branch_wanted`: `viewer/app/branch-name.js`; callers:
  title card, session start, lead restart, export. `adoptLeadReceipt` sets the first flag through it.
- Performing the rename and updating session records: the `/v1/thread-branch` handler in
  `machine/service.js`; caller: `viewer/app/branch-name.js`.

### Validation
Run from the repository root. Extend existing files except for the two new unit files.
1. `node --test machine/test/thread-branch.test.js` (new): S1, including non-Latin, long, 12-hex
   and malformed names, and another thread's ID.
2. `node --test machine/test/service.test.js`: S2 and S4 with real temporary repositories: rename,
   repeat, published, busy, unreachable remote, in-progress merge, import into the ID-only folder.
3. `node --test machine/test/multi-repo-workspace.test.js`: S4 across members, including one failure.
4. `node --test machine/test/native-runner.test.js machine/test/native-providers.test.js`: S5, a
   live lead commits a document and uses its shell before and after the rename.
5. `node --test machine/test/plan-files.test.js machine/test/try.test.js`: S6 machine readers.
6. `npm --prefix viewer test -- test/branch-name.test.js` (new): S3, every table row, and that an
   existing thread is never renamed.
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
| A commit typed directly in a shell at the exact moment of the rename can fail once and need repeating | Millisecond window; nothing is lost; `wc.js git` commits cannot interleave | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-24

**Lanes:** intent lens; mechanics lens; cross-family: requested.

**Input:** `0e84457e1938c3a942bf0a7ebc9a780b5931c5aa`. **State:** reserved.

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

None.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
