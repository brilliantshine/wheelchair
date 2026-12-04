---
slug: your-copy-hardening
status: ready-for-review
created: 2026-12-03
---

# Make "Your copy" solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Plan mode set to `thorough`. | Chosen by Collin; this is the hardening follow-up and touches Collin's own working copy. | user |
| 2 | Drop D11 from scope (already implemented). | Mapper confirmed `wayPaths` already caps listed paths to 50 with a remaining count in `machine/lib/try.js:8-20`. | defaulted |
| 3 | Skip mockup designer for this thread. | Visible changes are small additions to the existing Your copy panel (Finish button, backup/recovery wording, and bug fixes reusing existing panel styles). | defaulted |
| 4 | Include 13 normal-use bugs (D5, D6, D7, D9, D10, D12, D13, D17, D20, D21, D22, D23, D24) + 3 quick safety fixes (D4, D8, D16); record 4 rare corners (D14, D15, D18, D19) as Accepted Risks. | Chosen by Collin on Q1; matches his standing preference to fix normal-use breakage and skip rare corners. | user |
| 5 | Follow the prior reviewed designs from `docs/plans/local-checkout-handoff/PLAN.md` at `45b21ec` (D1/D2) and `ab0e5c7` (D3), keeping the existing `kept` record array and post-PR-#130 features (`nothing_new`, multi-repo rejection, Files panel placement). | Both designs were already reviewed in the parent thread; keeping `kept` (adding optional `files`/`files_count`) stays backward-compatible with existing records on disk. | defaulted |
| 6 | Add a concise "Your copy" entry to `docs/guide/threads.md` and link it in `docs/guide/README.md`. | Required by `CONTRIBUTING.md:43` because Finish (`recover`) and backup-and-clear alter what a user can do in wheelchair. | defaulted |

## Spec

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

### 1. Record schema & compatibility (`machine/lib/try.js`)

Keep the existing per-folder record at `<stateDir>/tries/<sha256 of real folder path>.json` (atomic temp-file + mode `0600` + rename) and its sibling `.protected` file (NUL-delimited ignored paths captured at first Try).

Extend the existing shapes without breaking existing records on disk:

- `pending`: `null | { op: "try"|"back", first: bool, thread_id, from: HEADid, to: HEADid, pgid?: int, started_at?: int, exit?: int|"killed", half?: bool, files?: [path], files_count?: int, return_point?: HEADid, return_ref?: string }`
  - `pgid` (integer PID of the detached git process group leader) and `started_at` (Unix ms timestamp) are written when a switch process is spawned.
  - `exit` is written once the process group exits (`0`, nonzero integer, or `"killed"` for timeout or signal exit). Absent on a record left behind by a service crash/restart before exit was recorded (treated as `"unknown"`).
  - `half` is `true` when the switch stopped partway (`files` capped to 50, `files_count` total).
- `kept`: array of `{ ref, label, thread_id, at, branch?, files?, files_count?, old_identity? }` (status adds computed `missing: bool` when resolving refs).
  - Leftover backups created by D1 use ref prefix `refs/wheelchair/backup/<folderHash>/<nonce>` (8 random hex chars) and include `files` (capped to 50) and `files_count` (total count). Existing `refs/wheelchair/kept/...` and return-pin entries continue working unchanged.
- `last`: unchanged shape `{ op, thread_id, at, outcome, reason?, files?, files_count?, appeared?, appeared_count?, backed_up?: { ref, label, files, files_count } }`.

### 2. D1 — Back up and clear leftovers while trying (`machine/lib/try.js`)

Runs **only while trying** (`record.active` is set, during `performBack` or during `performTry` when switching from an active trial to another thread / Get newest) or during `recover` on a half-switched **first Try** (Section 3). **Never** runs on a first Try's pre-trial dirty check (a dirty copy before trying is still refused without touching any file).

Algorithm `backupAndClear(folder, record, threadId, protectedSet)`:

1. **Scan:** run the existing status scan (`git --no-optional-locks status --porcelain=v2 -z --no-renames --untracked-files=all --ignore-submodules=none`), dropping protected untracked (`?`) entries. If clean, return `{ backedUp: null }`.
2. **Safety check (refuse before modifying anything):** refuse with `"These changes can't be backed up safely"` and `listFields(entries)` if any of the following holds:
   - the index has unmerged entries (any `u` entry in the scan, or `git ls-files -u` non-empty);
   - any listed entry is a submodule/gitlink change (already caught by submodule check) or its path on disk is a directory (when `lstat` succeeds and `isDirectory()` is true — e.g. a directory replaced a tracked file, or a nested git repo reported as a directory);
   - any existing parent directory of any listed path (walking parent segments inside `folder` up to `folder`) is a symlink or not a directory (`lstat`; `ENOENT` for a missing parent is allowed, e.g. when a whole tracked directory was deleted).
3. **Index snapshot `I`:**
   - Create a temporary directory (mode `0700`, always cleaned up in `finally`).
   - Copy `<git-dir>/index` to `<tmp>/index-copy` if `<git-dir>/index` exists (never mutate the real index).
   - Run `git write-tree` with `GIT_INDEX_FILE=<tmp>/index-copy` → `indexTree`.
   - Run `git commit-tree <indexTree> -p HEAD -m "wheelchair backup index"` → `indexCommit` (`I`).
4. **Working-copy snapshot `B`:**
   - Set `GIT_INDEX_FILE=<tmp>/work-index` and run `git read-tree HEAD`.
   - For each listed path (in deterministic order):
     - `lstat` `<folder>/<path>`:
       - `ENOENT`: run `git update-index --force-remove -- <path>` (with `GIT_INDEX_FILE=<tmp>/work-index`).
       - `isSymbolicLink()`: read link target with `fsp.readlink`, hash target bytes via `git hash-object -w --no-filters --stdin` → `<sha>`, run `git update-index --add --cacheinfo 120000,<sha>,<path>`.
       - `isFile()`: hash file via `git hash-object -w --no-filters -- <absPath>` → `<sha>`, mode `100755` if `(stat.mode & 0o111) !== 0` else `100644`, run `git update-index --add --cacheinfo <mode>,<sha>,<path>`.
       - Any other file type (FIFO, socket, device, directory): fail safely with `"These changes can't be backed up safely"`.
   - Run `git write-tree` (with `GIT_INDEX_FILE=<tmp>/work-index`) → `workTree`.
   - Run `git commit-tree <workTree> -p HEAD -p <I> -m "wheelchair backup: changes while trying thread <threadId>"` → `backupCommit` (`B`).
   - Also snapshot the expected index entries for each listed path from `<tmp>/index-copy` via `git ls-files -s -z` (so step 7 can compare exact index entries).
   - Also check whether each listed path exists in `HEAD` (e.g. via `git ls-tree -z HEAD -- ":(literal)<path>"` or one `git ls-tree -r -z HEAD` lookup for listed paths) so step 7 knows how to clear it cleanly.
5. **Verify (retry up to 3 attempts total):**
   - For every listed path, re-`lstat` and recompute type, mode, and `git hash-object --no-filters` (without `-w`, or comparing exact hash) and confirm it matches what was stored in `B`.
   - Copy `<git-dir>/index` to `<tmp>/index-verify` and run `git write-tree` → confirm it equals `indexTree` (`I^{tree}`, NOT commit `I` sha).
   - If any check mismatches (an app is still writing), retry from step 1 up to 3 total attempts. If still mismatched after 3 attempts, stop with `"Your copy keeps changing; close the app using it and try again"` (nothing pinned or cleared).
6. **Pin and record BEFORE clearing:**
   - `git update-ref refs/wheelchair/backup/<folderHash>/<nonce> <B>` (fail safely if this fails).
   - Append `{ ref, label: "changes while trying thread <threadId>", thread_id: threadId, files: paths.slice(0, 50), files_count: paths.length, at: new Date().toISOString() }` to `record.kept`.
   - Atomically write `record` (`this.write(folder, record)`).
7. **Clear path by path:**
   - For each listed path, re-check immediately before clearing that:
     - its current on-disk type, mode, and `hash-object --no-filters` still match `B`, AND
     - its current index entry (`git ls-files -s -z -- ":(literal)<path>"`, exact path match) still matches `I`'s entry for that path.
   - If both match:
     - If the path exists in `HEAD`: run `git restore --source=HEAD --staged --worktree -- ":(literal)<path>"`.
     - Else if the path exists in the index (staged new file, not in `HEAD`): run `git rm -f -- ":(literal)<path>"`.
     - Else (untracked file or symlink, not in `HEAD` or index): `fsp.unlink(<absPath>)` (ignoring `ENOENT`).
   - If either check no longer matches, leave that path untouched.
8. **Post-clear scan:**
   - Run the status scan again (dropping protected untracked entries).
   - If still not clean, return failure (`outcome: 'refused'`, reason listing the remaining files, e.g. `"Some files changed while clearing and were left alone."`, with `listFields(remaining)`). HEAD is unchanged; the backup entry stays in `record.kept`.
   - If clean, return `{ backedUp: keptEntry }`.

### 3. D2 & D3 — Process-group tracking, full outcome table, and Finish (`recover`) (`machine/lib/try.js`)

#### Process-group tracking & survival across restarts
- `runGit` accepts an optional `onSpawn(pid)` callback. When spawning a switch (`git switch ...`), `performTry` and `performBack` write `pending` first, then in `onSpawn(pid)` persist `pending.pgid = pid` and `pending.started_at = Date.now()` via `this.write(folder, record)` (serialized so it doesn't race with exit).
- `groupAlive(pgid)`: returns `false` if `!Number.isInteger(pgid) || pgid <= 0`; otherwise calls `process.kill(-pgid, 0)` — returns `true` on success or `EPERM`, `false` on `ESRCH`.
- `terminateGroup(pgid)`: sends `SIGTERM` to `-pgid`, waits up to `killGrace` (default 10s, configurable for tests), then sends `SIGKILL` to `-pgid` and polls until `!groupAlive(pgid)` (capped wait so it cannot hang forever).
- **Group-alive check in `status` and every write:**
  - If `record.pending?.pgid` is set and `groupAlive(record.pending.pgid)` is true:
    - If `Date.now() - (record.pending.started_at || 0) > this.switchTimeout` (15 minutes default, configurable in tests): terminate the group with `terminateGroup(pgid)` before proceeding.
    - Otherwise (still within deadline): `status` reports `busy: true`, `state: 'busy'`, and every write (`try`, `back`, `recover`, `dismiss`, `forget`) is refused immediately with `"A switch is already running"`. Nothing is judged while the group is alive.

#### Exit result & full outcome table (including D16)
- When `runGit` finishes, compute `exit`:
  - If timed out (`result.killed`) OR killed by signal (`result.code === null` or `result.signal`), `exit = 'killed'` (**D16**).
  - Otherwise `exit = result.code` (integer).
  - Persist `pending.exit = exit` before judging (if the service crashed before exit was recorded, `pending.exit` is `undefined`, treated as `'unknown'`).
- `judgeOutcome(from, to, head, scan, exit, stderr)`:
  - If `scan` failed: `{ outcome: 'scan-failed', reason: 'Git could not check your copy after switching.' }` (`pending` left as is).
  - Compare `head` against `to` (`sameHead(head, to)`) and `from` (`sameHead(head, from)`):
    - `head == to` & clean & `exit === 0`: `success`.
    - `head == to` & clean & `exit` is nonzero, `'killed'`, or `'unknown'`: `warning` (reason: `'git took too long'` if `'killed'`, `'The switch was interrupted after reaching the target.'` if `'unknown'`, else git's last stderr line).
    - `head == to` & not clean & `exit === 0`: `warning` listing the changed files (`listFields(scan)`).
    - `head == to` & not clean & `exit` is nonzero, `'killed'`, or `'unknown'`: `half-switched` (`pending.half = true`, `pending.files` / `pending.files_count`).
    - `head == from` & clean & any exit: `nothing-moved` (reason: `'git took too long'` if `'killed'`, `'An earlier switch was interrupted before moving.'` if `'unknown'`, else `wayPaths(stderr)` or git's last stderr line). Clear `pending`; on a first Try also delete `pending.return_ref` and unlink `.protected`.
    - `head == from` & not clean & any exit: `half-switched` (`pending.half = true`, `pending.files` / `pending.files_count`).
    - `head` elsewhere (neither `from` nor `to`): `unexpected` (`pending` kept; Status reports `state: 'unexpected'`).

#### Status states & priority
Status checks in this order (read-only metadata only; never runs status scan or writes, except terminating a past-deadline orphan process group):
1. `mismatch`: identity mismatch while `active` or `pending` is set → `"This folder is no longer the copy that was switched"`. Only `dismiss` (and `forget` for `old_identity` entries) allowed.
2. `busy`: in-memory lock held OR `pending.pgid` group alive (and not past deadline) → `"A switch is running"`.
3. `unexpected`: `pending` is set and `head` is at neither `pending.from` nor `pending.to` → `"Your copy is in an unexpected state"` (with git's view of HEAD and **Done** / `dismiss` only — no Finish).
4. `half`: `pending` is set and `pending.half === true` → `"A switch stopped partway"` (with `pending.files` / `pending.files_count`, **Finish** and **Done**).
5. `interrupted`: `pending` is set (and not `unexpected` or `half`) → `"An earlier switch was interrupted"` (with **Finish** and **Done**).
6. `stale`: `active` is set and `head.branch` is non-null → `"You switched your copy by hand"`.
7. `moved`: `active` is set and `head.sha !== active.commit` → `"Your copy moved since you tried <thread>"`.
8. `trying-this` / `trying-other` / `none`: unchanged from current behavior.

#### Finish (`action: "recover"`) & D2 half-switched first Try recovery
- Validated in `handle()` alongside `try`, `back`, `dismiss`, `forget`: requires `version` (checked under folder lock before anything else); forbids `kept`.
- Preflight checks under folder lock:
  - Version matches `record.version`.
  - Folder checks pass (identity mismatch refuses; `pending` must exist, else refuse `"There is no interrupted switch to finish."`).
  - Group not alive (terminating first if past deadline).
  - `<git-dir>/index.lock` does not exist (else refuse with the index.lock message naming the full path).
  - `head` is readable (`head !== null`).
  - `head` is at `pending.from` or `pending.to` (if elsewhere, refuse `"Your copy is in an unexpected state. Check it at your computer, then press Done."`).
- Returns lightweight `{ accepted: true, status }` immediately (D6) and runs `performRecover(input, folder, record)` asynchronously:
  1. Re-reads `head`, loads `.protected`, runs status scan.
  2. **D2 special case — half-switched first Try:** if `pending.op === 'try' && pending.first === true && sameHead(head, pending.from)` and scan is **not clean**:
     - Runs `backupAndClear(folder, record, pending.thread_id, protectedSet)` (D1).
     - If `backupAndClear` fails (e.g. unmerged, unsafe path, or keeps changing), keep `pending` (`pending.half = true`, updated `files`/`files_count`) and record `last` with the refusal reason.
     - If `backupAndClear` succeeds: clear `pending`, delete `pending.return_ref`, unlink `.protected`, and record `last` (`op: 'recover'`, `outcome: 'success'`, `backed_up`, reason `"Restored your copy and backed up the files from the stopped switch."`).
  3. **All other cases:** run `judgeOutcome(pending.from, pending.to, head, scan, pending.exit ?? 'unknown', '')`:
     - `success` or `warning`: apply the completed `pending.op` (`try` sets/updates `active`; `back` clears `active`, deletes `return_ref`, unlinks `.protected`, and runs post-back appeared-files scan), clear `pending`, write `last`.
     - `nothing-moved`: clear `pending` (and on first Try delete `pending.return_ref` and unlink `.protected`), write `last`.
     - `half-switched`: update `pending.half = true`, `pending.files`, `pending.files_count`, write `last`.
     - `unexpected` or `scan-failed`: keep `pending`, write `last`.
- While `pending` is set, `try` and `back` remain refused with `"An earlier switch was interrupted. Press Finish or Done first."` (or `"A switch stopped partway. Press Finish or Done first."` when `pending.half`).

### 4. Selected Deferred Bug Fixes (16 items)

- **D4 (`machine/lib/try.js`):** In `forget`, before deleting any non-`old_identity` git ref, check folder identity (if `record.active || record.pending` or `record.identity` is set and current folder identity does not match `record.identity`, refuse Forget with `"This folder is no longer the copy that was switched"`). Entries already marked `old_identity: true` still remove from `record.kept` without running git.
- **D5 (`machine/lib/try.js`):** In `performBack`, when returning to a branch (`point.branch`):
  1. Resolve `target = resolveRef(point.branch)` and check `gitlinks(from.sha, target)` right before switching.
  2. Switch detached first (`git switch --detach <target>`).
  3. If detached switch reached `target`, re-resolve `tipNow = resolveRef(point.branch)`:
     - If `tipNow === target`: attach with `git switch <shortBranch>` (same tree, instant).
     - If `tipNow !== target`: check `gitlinks(target, tipNow)`. If no gitlink change, run `git switch <shortBranch>` (updating `pending.to.sha = tipNow`). If gitlinks changed, stop and report `"Your earlier branch moved to a commit with submodule changes."` (leaving the copy safely detached or rolling back cleanly — specifically, keeping `pending` or leaving `active` intact with `last` reporting the refusal so Switch back can be retried after checking).
- **D6 (`machine/lib/try.js`):** When `try`, `back`, or `recover` is accepted in `handle()`, do NOT call `await this.status(input, folder)` before returning `{ accepted: true, status }`. Instead, construct and return a lightweight busy status snapshot from the already-read `record`, `head`, and `input` (`{ state: 'busy', busy: true, version: record.version, active_thread_id: record.active?.thread_id || null, target_available: ..., refused: null, last: record.last, kept: record.kept || [], ... }`) synchronously before scheduling `setImmediate(...)`.
- **D7 (`machine/lib/try.js`):** In `performTry` and `performBack`, when `sameHead(from, to)` (same branch and same sha): after preflight checks, any Moved pinning, and any D1 `backupAndClear` (when trying), do NOT write `pending` or run a post-switch scan/judge. Update `record.active` (set/update for Try; clear + delete `return_ref` + unlink `.protected` for Back) and `record.last` (`outcome: 'success'`) in one atomic `this.write(folder, record)`.
- **D8 (`machine/lib/try.js`):** Resolve `<stateDir>/worktrees` using `fs.realpathSync` (falling back to `path.resolve` if it does not exist yet) before checking whether `folder` lies inside the worktrees directory.
- **D9 (`viewer/pages/thread.js`):** Capture `S.version` when opening a confirmation (`copy.ask = { kind, version: S.version, ... }`) for `back`, `recover`, `dismiss`, and `forget`. Send `copy.ask.version` when Confirm is pressed instead of reading the live `S.version`.
- **D10 (`viewer/pages/thread.js`):** Increment `copy.seq` at the start of `copyWrite()` (matching `copyLoad()`) so any slower, older `copyLoad()` reply is ignored and cannot clear `busy` or stop polling.
- **D12 (`viewer/pages/thread.js`):** In `copyLines(S)`, when `S.state === 'mismatch'`, do not also render `S.refused` (avoiding the duplicate `"This folder is no longer the copy that was switched"` sentence).
- **D13 (`viewer/app/routes.js`):** On `POST /api/threads/:id/try`, validate `body.action` is one of `['try', 'back', 'dismiss', 'recover', 'forget']`. Return `422` (`{ error: 'Invalid action.' }`) for `'status'` or any other value before calling the machine.
- **D16 (`machine/lib/try.js`):** Covered in Section 3 above: treat signal exit (`result.code === null` or `result.signal`) as `'killed'` in `pending.exit` and `judgeOutcome`.
- **D17 (`viewer/pages/thread.js`):** When rendering `S.last`, if `S.last.outcome === 'interrupted'` and `S.state !== 'interrupted'` and `S.state !== 'half'`, show only `'A switch was interrupted.'` instead of the stale reason ending with `'then press Done.'`.
- **D20 (`viewer/pages/thread.js`):** In `copyLoad(quiet)`'s catch handler, if `quiet` is true and `copy.error` is already set (e.g. from a write refusal), preserve the existing `copy.error` instead of overwriting it with `"Can't reach the hub."`.
- **D21 (`viewer/pages/thread.js`):** In `copyWrite()`, parse the response body without swallowing parse failures into `{}`: if `res.json()` throws, set `copy.error = "Can't reach the hub."` and call `copyLoad(true)` to refresh the real state.
- **D22 (`machine/lib/try.js`):** In `head(folder)`, check `symbolic-ref` exit/stderr: only treat it as detached (`branch: null`) when `symbolic-ref` exited cleanly with non-symbolic-ref status (exit code 1 and stderr containing `not a symbolic ref`, not timed out/killed). On timeout or other error, return `null` so `handle()` refuses Try/Back with `"Git could not read the current commit."`.
- **D23 (`viewer/pages/thread.js`, `viewer/app/routes.js`):**
  - In `viewer/pages/thread.js`: if `t.archived` is true when rendering an open `try` confirmation or when pressing Confirm for `try`, close/hide the confirmation and do not send `try` (Switch back, Finish, Dismiss, and Forget remain allowed on archived threads).
  - In `viewer/app/routes.js`: on `POST /api/threads/:id/try`, if `action === 'try'` and `thread.archived` is true, refuse with `422` (`{ error: 'This thread is archived.' }`).
- **D24 (`machine/lib/try.js`):** Add `'sequencer'` to the in-progress git operation marker list checked in `folderCheck` (`['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'sequencer']`).

### 5. Thread page UI updates (`viewer/pages/thread.js`)

- **Confirmations:**
  - Switch back confirmation (and Try / Get newest confirmation when already trying) notes that anything changed while trying will be backed up first, and suggests closing any app using the folder.
  - Finish (`recover`) button appears when `S.state === 'interrupted'` or `S.state === 'half'`, alongside **Done** (`dismiss`). Clicking **Finish** sends `{ action: 'recover', version: S.version }` (or with a brief confirmation capturing `S.version` — no extra confirmation needed for Finish unless half-switched first Try; actually a simple confirmation on Finish capturing `S.version` for D9 consistency that says "Check your copy and finish or undo the interrupted switch" — or for `half` on first Try: "Back up the partial files and restore your copy" — keeps D9 consistent and prevents accidental taps on mobile!).
  - When `S.state === 'unexpected'`, show `"Your copy is in an unexpected state"` with git's view of HEAD and **Done** (`dismiss`) only (no Finish).
- **Saved commits (`kept`) list:**
  - Entries with `files` show the file list / count (same capped format as `last.files` / `files_count`) alongside label, date, ref, and Delete button.
- **`last` display:**
  - If `S.last.backed_up` is present, show a concise line naming what was backed up (e.g. `"Backed up N files before switching."`).

### 6. Documentation (`docs/guide/threads.md`, `docs/guide/README.md`)

- Add a plain-language Q&A entry **"How do I try a thread in my own copy?"** to `docs/guide/threads.md` (with `Source:` pointing to `machine/lib/try.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`), covering Try, Get newest, Switch back (including automatic backup of trial leftovers), Finish for interrupted/half-switched copies, and saved commits, and link it under `## Threads` in `docs/guide/README.md`.

### 7. Where it lives

- `machine/lib/try.js` — D1, D2, D3, D4, D5, D6, D7, D8, D16, D22, D24
- `viewer/app/routes.js` — D13 (`recover` allowed, `status` rejected 422), D23 (`try` rejected 422 on archived thread)
- `viewer/pages/thread.js` — D1/D2/D3 UI (`Finish` button, `half`/`unexpected` states, `backed_up` & `kept[].files` display), D9, D10, D12, D17, D20, D21, D23
- `docs/guide/threads.md`, `docs/guide/README.md` — user guide entry
- Tests: `machine/test/try.test.js`, `viewer/test/app-try.test.js`, `viewer/test/app-try.spec.js`

### 8. Non-goals

- Supporting multi-repo threads in **Your copy** (remains rejected).
- Restoring a backup commit automatically from the phone (status shows its ref and files).
- Supporting submodule changes (remains refused).
- Fixing the 4 accepted rare corners (D14, D15, D18, D19).

### 9. Validation

Targeted test commands (full-suite run is performed before push per `AGENTS.md`):
- `bash machine/test/run.sh machine/test/try.test.js`
- `node --test viewer/test/app-try.test.js`
- `npm --prefix viewer run test:browser -- test/app-try.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| D14: A project's own `post-checkout` hook printing `warning: unable to unlink '` can be misread as git's removal warning. | Rare corner; explicitly accepted by Collin on Q1. | planning |
| D15: Two untracked files with invalid UTF-8 names differing only in bad bytes can collide after UTF-8 decoding. | Rare corner; explicitly accepted by Collin on Q1. | planning |
| D18: Colliding files whose names start with a space or contain a newline display trimmed in git's "in the way" message (files themselves are preserved). | Rare corner; explicitly accepted by Collin on Q1. | planning |
| D19: An untracked file created inside an ignored nested git repository when a thread removes its ignore rule can go unlisted on Switch back (file itself is preserved). | Rare corner; explicitly accepted by Collin on Q1. | planning |
| D1 clear-window race: sub-second window between a path's final per-path check in backup step 7 and its restore/unlink. | Rare path (two actors modifying the exact file in the same millisecond); carried over from parent plan `45b21ec`. | planning |

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-12-03

**Lanes:** pending start.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|
| D11 (50-file cap on "in the way" list) | pre-existing | `machine/lib/try.js:8-20` | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

- 2026-12-03: Created `PLAN.md` after confirmed `IDEA.md` and `MAP.md` (`56ffcaa9a`). Checked `session leads`: no overlapping active threads.
- 2026-12-03: Settled Q1 (`normal_plus_cheap`), resolved W1 and W2, wrote full Spec, checked `session leads` (no overlaps), set `status: ready-for-review`.
