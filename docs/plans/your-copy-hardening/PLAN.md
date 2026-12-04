---
slug: your-copy-hardening
status: verifying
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
| 7 | `recover` runs `backupAndClear` on any `half` or dirty `pending` switch (first Try at `from` or `to`, and any active-trial Try/Back at `from`, `mid`, or `to`), then re-judges to complete or undo. | Matches IDEA.md's goal so Finish actually recovers interrupted/half-switched Back and Try-at-target cases from the phone instead of repeating `half`. | review-round-1 |
| 8 | When `recover` on a `try` at `to` hits a `git restore` failure (such as a broken required smudge filter on the target), safely roll back to `pending.from` with `--force --no-overwrite-ignore` after verifying the backup is pinned and only tracked files remain dirty. | Prevents Finish from repeating the same broken target filter endlessly (e.g. the delayed-smudge fixture). | review-round-2 |
| 9 | Supersedes Decision 8: remove `git switch --force` rollback from `recover`. When `backupAndClear` cannot clear files (e.g. a broken required Git filter, unmerged index, or unsafe path), mark `pending.unrecoverable = true` (avoiding duplicate backup pins if `B^{tree}` matches the latest backup for this `pending`), hide Finish, and direct Collin to fix the issue at his computer and press Done. | `git switch --force` overrides `--no-overwrite-ignore` and can discard edits left alone by step 8; broken filters also affect Back, and stopping cleanly with Done is safer and simpler than force-switching. | review-round-3 |
| 10 | Confirmed Decision 9 ("Back up, stop Finish, and ask for Done") for broken Git filters during `recover`. | Chosen by Collin on card `e5c7a96b-566c-423b-94ec-35221c63c2c0`; resets review budget. | user |
| 11 | Keep the latest crash and timeout edge-case fixes (`record.clearing`, Finish scan/unexpected-commit guards, Done timeout budget split) and continue review. | Chosen by Collin on card `deed7fb3-0159-42ce-b0ca-b050dcfa19fd`; resets review budget. | user |

## Spec

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

```mermaid
flowchart TD
  A["User presses Switch back or Try (while trying)"] --> B{Any trial files changed?}
  B -- no --> C["Run git switch (tracked process group)"]
  B -- yes --> D["Verify HEAD, pin byte-exact backup commit, clear path by path"]
  D -- "cleared cleanly" --> C
  D -- "filter failed or files still changing" --> E["Keep backup ref and report failure"]
  C -- "reached target cleanly" --> F["Complete switch and update status"]
  C -- "stopped partway or interrupted" --> G["Show Finish and Done"]
  G -- "User presses Finish" --> H["Scan folder and verify HEAD"]
  H -- "dirty at known point" --> I["Back up and clear leftover files"]
  I -- "filter or path cannot be cleared" --> J["Hide Finish; ask user to fix at computer and press Done"]
  I -- "cleared cleanly" --> K["Revalidate HEAD; finish branch attach if mid-Back, then finalize"]
  H -- "clean at known point" --> K
  K -- "done" --> F
```

### 1. Record schema & compatibility (`machine/lib/try.js`)

Keep the existing per-folder record at `<stateDir>/tries/<sha256 of real folder path>.json` (atomic temp-file + mode `0600` + rename) and its sibling `.protected` file (NUL-delimited ignored paths captured at first Try).

Extend the existing shapes without breaking existing records on disk:

- `pending`: `null | { op: "try"|"back", first: bool, thread_id, from: HEADid, to: HEADid, mid?: HEADid, pgid?: int, pgid_start?: string, started_at?: int, exit?: int|"killed", unlink_warning?: bool, half?: bool, unrecoverable?: bool, files?: [path], files_count?: int, before_paths?: [path], return_point?: HEADid, return_ref?: string }`
  - `mid` is `{ branch: null, sha: target }` on a branch-return `back` (Section 4, D5) while detaching to `target` before attaching `point.branch`.
  - `pgid`, `pgid_start`, and `started_at` (Unix ms timestamp) are written when a switch process is spawned; `pgid` and `pgid_start` are cleared (retired) as soon as the process exits and `exit` is recorded.
  - `exit` is written once the process group exits (`0`, nonzero integer, or `"killed"` for timeout or signal exit). Absent on a record left behind by a service crash/restart before exit was recorded (treated as `"unknown"`).
  - `unlink_warning` is `true` when git stderr matched `/^warning: unable to (?:unlink|rmdir) '/m` during the switch.
  - `half` is `true` when the switch stopped partway (`files` capped to 50, `files_count` total).
  - `before_paths` holds the raw untracked paths seen in the pre-switch scan on `back` so a recovered `back` can compute `appeared` accurately.
- `clearing`: `null | { pgid: int, pgid_start?: string, started_at: int }` — set while `backupAndClear` is running `git restore` or `git rm` (cleared on exit) so a service restart during a hanging filter can still detect and terminate the orphan process group across active-trial Try, Switch back, and Finish.
- `kept`: array of `{ ref, label, thread_id, at, branch?, files?, files_count?, old_identity? }` (status adds computed `missing: bool` when resolving refs).
  - Leftover backups created by D1 use ref prefix `refs/wheelchair/backup/<folderHash>/<nonce>` (8 random hex chars) and include `files` (capped to 50) and `files_count` (total count). Existing `refs/wheelchair/kept/...` and return-pin entries continue working unchanged.
- `last`: `{ op, thread_id, at, outcome, reason?, files?, files_count?, appeared?, appeared_count?, backed_up?: { ref, label, files, files_count } }`.

### 2. D1 — Back up and clear leftovers while trying (`machine/lib/try.js`)

Runs **only while trying** (`record.active` is set, during `performBack` or during `performTry` when switching from an active trial to another thread / Get newest) or during `recover` on a `pending` switch (Section 3). **Never** runs on a first Try's pre-trial dirty check (a dirty copy before trying is still refused without touching any file).

Algorithm `backupAndClear(folder, record, threadId, protectedSet, label = "changes while trying thread " + threadId, expectedHead)`:

0. **HEAD guard:** `expectedHead` (exact `{ branch, sha }`) is passed by every caller (`from` in `performTry`/`performBack`, and the post-scan `head` in `performRecover`). Re-read `this.head(folder)` right before step 4, during step 6 (Verify), and right before each path's restore/rm/unlink in step 8; if `head` is unreadable or `!sameHead(head, expectedHead)`, abort safely without clearing anything (`outcome: 'refused'`, reason `'Your copy moved while backing up files.'`).

1. **Scan:** run the existing status scan (`git --no-optional-locks status --porcelain=v2 -z --no-renames --untracked-files=all --ignore-submodules=none`), dropping protected untracked (`?`) entries. If clean, return `{ backedUp: null }`.
2. **Safety check (refuse before modifying anything):** refuse with `"These changes can't be backed up safely"` and `listFields(entries)` if any of the following holds:
   - the index has unmerged entries (any `u` entry in the scan, or `git ls-files -u` non-empty);
   - any listed entry is a submodule/gitlink change or its path on disk is a directory (`lstat` succeeds and `isDirectory()` is true);
   - any existing parent directory of any listed path (walking parent segments inside `folder` up to `folder`) is a symlink or not a directory (`lstat`; `ENOENT` for a missing parent is allowed, e.g. when a whole tracked directory was deleted).
3. **Commit identity env:** for both `git commit-tree` calls in steps 3 and 4, pass command-local fallback identity environment variables (`GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`, matching `machine/service.js:159,2449`) when not already configured, so repos without `user.name`/`user.email` never fail backup creation.
4. **Index snapshot `I`:**
   - Create a temporary directory (mode `0700`, always cleaned up in `finally`).
   - Copy `<git-dir>/index` to `<tmp>/index-copy` if `<git-dir>/index` exists (never mutate the real index).
   - Run `git write-tree` with `GIT_INDEX_FILE=<tmp>/index-copy` → `indexTree`.
   - Run `git commit-tree <indexTree> -p HEAD -m "wheelchair backup index"` → `indexCommit` (`I`).
5. **Working-copy snapshot `B`:**
   - Set `GIT_INDEX_FILE=<tmp>/work-index` and run `git read-tree HEAD`.
   - For each listed path (in deterministic order):
     - `lstat` `<folder>/<path>`:
       - `ENOENT`: run `git update-index --force-remove -- <path>` (with `GIT_INDEX_FILE=<tmp>/work-index`).
       - `isSymbolicLink()`: read link target with `fsp.readlink`, hash target bytes via `git hash-object -w --no-filters --stdin` → `<sha>`, run `git update-index --add --cacheinfo 120000,<sha>,<path>`.
       - `isFile()`: hash file via `git hash-object -w --no-filters -- <absPath>` → `<sha>`, mode `100755` if `(stat.mode & 0o111) !== 0` else `100644`, run `git update-index --add --cacheinfo <mode>,<sha>,<path>`.
       - Any other file type (FIFO, socket, device, directory): fail safely with `"These changes can't be backed up safely"`.
   - Run `git write-tree` (with `GIT_INDEX_FILE=<tmp>/work-index`) → `workTree`.
   - Run `git commit-tree <workTree> -p HEAD -p <I> -m "wheelchair backup: <label>"` → `backupCommit` (`B`).
   - Snapshot the expected index entries for each listed path from `<tmp>/index-copy` via `git ls-files -s -z` and check whether each listed path exists in `HEAD` via `git ls-tree -r -z HEAD`.
6. **Verify (retry up to 3 attempts total):**
   - For every listed path, re-`lstat` and recompute type, mode, and `git hash-object --no-filters` and confirm it matches `B`.
   - Copy `<git-dir>/index` to `<tmp>/index-verify` and run `git write-tree` → confirm it equals `indexTree` (`I^{tree}`, NOT commit `I` sha).
   - If any check mismatches (an app is still writing), clean temp dir and retry from step 1 up to 3 total attempts. If still mismatched after 3 attempts, stop with `"Your copy keeps changing; close the app using it and try again"` (nothing pinned or cleared).
7. **Pin and record BEFORE clearing:**
   - Run `git update-ref refs/wheelchair/backup/<folderHash>/<nonce> <B>` (fail safely if this fails).
   - Append `{ ref, label, thread_id: threadId, files: paths.slice(0, 50), files_count: paths.length, at: new Date().toISOString() }` to `record.kept`.
   - Atomically write `record` (`this.write(folder, record)`).
8. **Clear path by path:**
   - For each listed path, re-check immediately before clearing that:
     - its current on-disk type, mode, and `hash-object --no-filters` still match `B`, AND
     - its current index entry (`git ls-files -s -z -- ":(literal)<path>"`, exact path match) still matches `I`'s entry for that path.
   - If both match:
     - If the path exists in `HEAD`: run `git restore --source=HEAD --staged --worktree -- ":(literal)<path>"`, journaling its process group to `record.clearing = { pgid: pid, pgid_start: readProcStart(pid), started_at: Date.now() }` via `onSpawn` and clearing `record.clearing = null` on exit (serialized with the post-exit write), so a service restart during a hanging filter can detect and terminate the orphan across Try, Back, and Finish. Check its exit code; if nonzero (for example, a failing required smudge filter), record `restoreFailed = true` and leave the path as-is.
     - Else if the path exists in the index (staged new file, not in `HEAD`): run `git rm -f -- ":(literal)<path>"` (journaling `record.clearing` the same way). Check its exit code; if nonzero, record `restoreFailed = true`.
     - Else (untracked file or symlink, not in `HEAD` or index): `fsp.unlink(<absPath>)` (ignoring `ENOENT`).
   - If either check no longer matches, leave that path untouched.
9. **Post-clear scan:**
   - Run the status scan again (dropping protected untracked entries).
   - If still not clean, return failure (`outcome: 'refused'`, `backedUp: keptEntry`, `restoreFailed`, `remaining`, reason `restoreFailed ? 'Git could not restore some files (for example, a broken Git filter).' : 'Some files changed while clearing and were left alone.'`, with `listFields(remaining)`). HEAD is unchanged; the backup entry stays in `record.kept`.
   - If clean, return `{ backedUp: keptEntry }`.

### 3. D2 & D3 — Process-group tracking, full outcome table, and Finish (`recover`) (`machine/lib/try.js`)

#### Process-group tracking, canonical `runSwitch`, & non-blocking orphan termination
- `readProcStart(pid)`: returns a stable start token for `pid` — on Linux, field 22 (`starttime` ticks) from `/proc/<pid>/stat` (parsed after the last `)`), falling back to `ps -o lstart= -p <pid>` trimmed on macOS/other Unix; returns `null` if the process is gone or unreadable.
- `runGit` accepts an optional `onSpawn(pid)` callback.
- **Canonical `runSwitch(folder, record, switchArgs)` helper:** used by **every** `git switch` across `performTry`, `performBack` (leg 1 and leg 2), and `performRecover` (leg 2):
  1. Always passes the full safe flags: `['-c', 'submodule.recurse=false', 'switch', '--no-guess', '--no-overwrite-ignore', '--no-recurse-submodules', ...switchArgs]`.
  2. Before spawning, clears any prior leg's `pending.exit`, `pending.unlink_warning`, `pending.pgid`, `pending.pgid_start`, `pending.started_at`, and writes `record`.
  3. In `onSpawn(pid)`, sets `pending.pgid = pid`, `pending.pgid_start = readProcStart(pid)`, `pending.started_at = Date.now()`, and writes `record` (serialized with the post-exit write so `onSpawn` can never overwrite `exit`).
  4. On exit, computes `exit = (result.killed || result.code === null || result.signal) ? 'killed' : result.code` (**D16**) and `unlinkWarning = /^warning: unable to (?:unlink|rmdir) '/m.test(result.stderr?.toString() || '')`, persists `pending.exit = exit`, sets `pending.unlink_warning = true` if `unlinkWarning`, deletes `pending.pgid` and `pending.pgid_start`, and writes `record` before returning `{ result, exit, unlinkWarning }`.
- `groupAlive(proc)` and `activeOrphan(record)`:
  - `groupAlive(proc)` returns `false` if `!Number.isInteger(proc?.pgid) || proc.pgid <= 0 || !proc.pgid_start` (a tokenless journal is never treated as alive or signaled, preventing PID-reuse signals).
  - Checks `process.kill(-proc.pgid, 0)` (returns `false` on `ESRCH`).
  - Compares `readProcStart(proc.pgid)` against `proc.pgid_start`: if non-null and different from `proc.pgid_start`, the PID was reused by another process (e.g. after a reboot) → return `false` and never signal it. (If leader already exited while a child remains in the group, `readProcStart(proc.pgid)` is `null` while `kill(-pgid, 0)` succeeds; treat as alive only while `Date.now() - (proc.started_at || 0)` is within a sane bound and `kill(-pgid, 0)` succeeds.)
  - `activeOrphan(record)` returns `record.pending` if `groupAlive(record.pending)`, else `record.clearing` if `groupAlive(record.clearing)`, else `null`. (Once a `record.clearing` process exits, `activeOrphan` returns `null` and never triggers `interrupted`/`half`.)
- **Non-blocking orphan termination:**
  - Track a per-folder `terminating` Set in `TryService`.
  - When `status` or any write sees `const orphan = activeOrphan(record)` is non-null:
    - If `Date.now() - (orphan.started_at || 0) > this.switchTimeout` (15 minutes default, configurable in tests): if not already in `this.terminating`, add `folder` and start background termination: re-check `groupAlive(orphan)`, send `SIGTERM` to `-orphan.pgid`, wait up to `killGrace` (default 10s, configurable, polling early exit), re-check `groupAlive(orphan)` before sending `SIGKILL` to `-orphan.pgid` (skipping `SIGKILL` if the group exited or its identity changed), poll until `!groupAlive(orphan)` or capped wait, removing `folder` from `this.terminating` in `finally`.
    - **Do not await termination inside the HTTP handler.** Immediately return `state: 'busy'` (for `status`) or `{ accepted: false, reason: 'A switch is already running', status }` (for writes). Keep reporting `busy` until `!activeOrphan(record)` is confirmed. This keeps all HTTP responses well under the hub's 5-second timeout.

#### Exit result & full outcome table (including D16 and unlink warning safeguard)
- `runSwitch` records `pending.exit` (`0`, nonzero, or `'killed'`) and `pending.unlink_warning` (`/^warning: unable to (?:unlink|rmdir) '/m`). On a record left by a service restart before exit was recorded, `pending.exit` is `undefined` (treated as `'unknown'`).
- Interrupted/half `last.reason` wording (replaces old computer-only text in `machine/lib/try.js:271,277,362,368`): `'A switch stopped partway. Press Finish to recover it, or Done after checking at your computer.'` (for `half`) and `'A switch was interrupted. Press Finish to recover it, or Done after checking at your computer.'` (for `interrupted`).
- `judgeOutcome(from, to, head, scan, exit, stderr, unlinkWarning)`:
  - If `scan` failed: `{ outcome: 'scan-failed', reason: 'Git could not check your copy after switching.' }` (`pending` left as is).
  - If `unlinkWarning` is true (either from `stderr` or persisted `pending.unlink_warning`): treat `head == to` as `half-switched` (`pending.half = true`, `pending.unlink_warning = true`, `files` from scan if any, reason `'Git could not remove an old file while switching.'`) so a genuine removal failure is never silently finalized as exit-0 success (`machine/test/try.test.js:501`), while a commit subject containing the warning text still succeeds (`machine/test/try.test.js:510`).
  - Otherwise, compare `head` against `to` (`sameHead(head, to)`) and `from` (`sameHead(head, from)`):
    - `head == to` & clean & `exit === 0`: `success`.
    - `head == to` & clean & `exit` is nonzero, `'killed'`, or `'unknown'`: `warning` (reason: `'git took too long'` if `'killed'`, `'The switch was interrupted after reaching the target.'` if `'unknown'`, else git's last stderr line).
    - `head == to` & not clean & `exit === 0`: `warning` listing the changed files (`listFields(scan)`).
    - `head == to` & not clean & `exit` is nonzero, `'killed'`, or `'unknown'`: `half-switched` (`pending.half = true`, `pending.files` / `pending.files_count`).
    - `head == from` & clean & any exit: `nothing-moved` (reason: `'git took too long'` if `'killed'`, `'An earlier switch was interrupted before moving.'` if `'unknown'`, else `wayPaths(stderr)` or git's last stderr line). Clear `pending`; on a first Try also delete `pending.return_ref` and unlink `.protected`.
    - `head == from` & not clean & any exit: `half-switched` (`pending.half = true`, `pending.files` / `pending.files_count`).
    - `head` elsewhere (neither `from`, `mid`, nor `to`): `unexpected` (`pending` kept; Status reports `state: 'unexpected'`).

#### Status states & priority
Status checks in this order (read-only metadata only; never runs status scan or writes, except kicking off background termination for a past-deadline orphan group):
1. `mismatch`: identity mismatch while `active` or `pending` is set → `"This folder is no longer the copy that was switched"`. Only `dismiss` (and `forget` for `old_identity` entries) allowed.
2. `busy`: in-memory lock held OR `activeOrphan(record)` is non-null → `"A switch is running"`.
3. `error`: `head === null` OR `folderCheck` timed out (`'Git did not answer in time. Try again.'`) → retryable error state (`state: 'error'`, `refused: head === null ? 'Git could not read the current commit.' : refused`), offering Refresh only — never classified as `unexpected`, `stale`, or `moved`, never hiding Finish behind a computer-only prompt, and never offering `dismiss`.
4. `unexpected`: `pending` is set and `head` matches none of `pending.from`, `pending.mid` (if set), or `pending.to` → `"Your copy is in an unexpected state"` (with git's view of HEAD and **Done** / `dismiss` only — no Finish).
5. `half`: `pending` is set and `pending.half === true` → `"A switch stopped partway"` (with `pending.files` / `pending.files_count`, `unrecoverable: !!record.pending?.unrecoverable`, **Finish** and **Done** — omitting **Finish** when `unrecoverable` or `refused` is set).
6. `interrupted`: `pending` is set (and not `unexpected` or `half`) → `"An earlier switch was interrupted"` (with **Finish** and **Done**).
7. `stale`: `active` is set and `head.branch` is non-null → `"You switched your copy by hand"`.
8. `moved`: `active` is set and `head.sha !== active.commit` → `"Your copy moved since you tried <thread>"`.
9. `trying-this` / `trying-other` / `none`: unchanged from current behavior.

#### Finish (`action: "recover"`) & unified half-switched recovery (D2 + D3)
- Validated in `handle()` alongside `try`, `back`, `dismiss`, `forget`: requires `version` (checked under folder lock before anything else); forbids `kept`.
- Preflight checks under folder lock:
  - Version matches `record.version`.
  - Folder checks pass (identity mismatch refuses; `pending` must exist, else refuse `"There is no interrupted switch to finish."`; if `pending.unrecoverable` is true, refuse `"Check your copy at your computer, then press Done."`).
  - Group not alive (`!activeOrphan(record)`; if past deadline, kick off background termination and refuse `"A switch is already running"`).
  - `<git-dir>/index.lock` does not exist (else refuse with the index.lock message naming the full path).
  - `head` is readable (`head !== null`).
  - `head` matches `pending.from`, `pending.mid` (if set), or `pending.to` (if elsewhere, refuse `"Your copy is in an unexpected state. Check it at your computer, then press Done."`).
- Returns lightweight `{ accepted: true, status }` immediately (D6) and runs `performRecover(input, folder, record)` asynchronously (wrapped in `try/catch` so any unexpected error or failed scan records `last` and writes `record` cleanly):
  1. Loads `.protected`, runs status scan, then reads `head` **after** the scan. If `scan()` throws, `head === null`, or `head` does not match `pending.from`/`mid`/`to`: keep `record.pending` unchanged (leaving `unrecoverable` unset), record `last` (`op: 'recover'`, `outcome: 'refused'`, reason `'Your copy is in an unexpected state.'` if `head` moved elsewhere, else `'Git could not check your copy.'`), write `record`, and return.
  2. **Back up and clear leftovers when dirty:** if the scan is **not clean** (and `head` is at `pending.from`, `pending.mid`, or `pending.to`):
     - Pass a recover-specific backup label: `pending.op === 'try' ? 'files from a stopped switch to thread ' + pending.thread_id : 'files from a stopped switch'`.
     - Run `backupAndClear(folder, record, pending.thread_id, protectedSet, label, head)` (D1).
     - If `backupAndClear` fails (for example `restoreFailed: true` from a broken required smudge filter, unmerged index, unsafe path, HEAD moving mid-backup, or files that keep changing):
       - Keep `pending` (`pending.half = true`, updated `files`/`files_count`).
       - Set `pending.unrecoverable = true` when the failure cannot be solved by pressing Finish again (`restoreFailed`, unmerged index, or unsafe path; leave `unrecoverable` unset when files simply kept changing while an app was open or HEAD moved).
       - Record `last` (`op: 'recover'`, `outcome: 'refused'`, `backed_up` if pinned, diagnostic reason naming the failure — without duplicating `'press Done'`, which the status caption already displays when `!canFinish(S)`) and return.
     - If `backupAndClear` succeeds (step 9 already verified the tree is clean), keep `backedUp` for `last.backed_up`.
  3. **Revalidate HEAD & clear clean `unlink_warning`:** re-read `headNow = await this.head(folder)` right before step 4 / step 5; if `!sameHead(headNow, head)` (HEAD moved or became unreadable during backup or re-scan), keep `record.pending` unchanged (leaving `unrecoverable` unset), record `last` (`op: 'recover'`, `outcome: 'refused'`, `backed_up` if pinned, reason `'Your copy moved while recovering.'`), write `record`, and return without attaching or deleting `return_ref`. If `pending.unlink_warning` was set and scan is now clean, clear `pending.unlink_warning`.
  4. **D5 mid-leg recovery (`pending.op === 'back'` and `pending.mid` set and `sameHead(head, pending.mid)`):**
     - Re-resolve `pending.to.branch` using `this.git()` (capturing `signal` as well as `status`/`error`): check existence with `git show-ref --verify --quiet <branch>` and resolve commit SHA with `git rev-parse --verify --quiet <branch>^{commit}`:
       - If confirmed missing (`!res.error && !res.signal && res.status === 1` from `show-ref`): keep `pending` (`half: true`, `unrecoverable: true`), record `last` (`outcome: 'refused'`, reason `'Your earlier branch no longer exists.'`), and return.
       - If timed out, signaled, or Git returned another error: keep `pending` (`half: true`, leaving `unrecoverable` unset so Finish stays retryable), record `last` (`outcome: 'refused'`, reason `'Git could not check your earlier branch.'`), and return.
     - If `tipNow !== pending.mid.sha` and `gitlinks(pending.mid.sha, tipNow)`: keep `pending` (`half: true`, `unrecoverable: true`), record `last` (`outcome: 'refused'`, reason `'Your earlier branch moved to a commit with submodule changes.'`), and return.
     - Otherwise update `pending.to.sha = tipNow`, run leg 2 via `runSwitch(folder, record, [shortBranch])` (resets leg 1's exit, passes `--no-overwrite-ignore`, journals `pgid`), run scan, then read `head` **after** the scan, and judge leg 2 with `judgeOutcome(pending.mid, pending.to, head, filtered, exit, stderr, unlinkWarning)` using ordered `if / else if / else`:
       - **If** leg 2's outcome is `'success'` or `'warning'` (takes precedence even if `exit === 'killed'` with a clean tree at `to`): record `leg2After = after` for `appeared` computation and proceed to step 5.
       - **Else if** leg 2 returned `outcome === 'nothing-moved'` (clean tree still at `mid`, e.g. an ignored file in the way) OR `exit === 'killed'` (timeout): keep `pending` (`half: true`, leaving `unrecoverable` unset so Finish can be retried after moving the file or waiting), write `last` (`op: 'recover'`, `outcome: outcome === 'nothing-moved' ? 'nothing-moved' : 'interrupted'`, reason `exit === 'killed' ? 'git took too long' : wayPaths(stderr, exit)`), and return without clearing `pending`, `return_ref`, or `active`.
       - **Else** (`'half-switched'`, `'scan-failed'`, `'unexpected'`):
         - Only when `head` is readable and matches `pending.mid` or `pending.to` (i.e. `'half-switched'`, never on `'unexpected'` or `'scan-failed'`) and the tree is dirty after leg 2, run `backupAndClear(folder, record, pending.thread_id, protectedSet, 'files from a stopped switch', head)` so any files left by the failed leg are backed up.
         - Revalidate `sameHead(await this.head(folder), head)` before proceeding; if HEAD moved, keep `pending` unchanged (leaving `unrecoverable` unset), write `last` (`op: 'recover'`, `outcome: 'refused'`, `backed_up` if pinned, reason `'Your copy moved while recovering.'`), and return.
         - If `sameHead(head, pending.to)` and the tree is now clean (either the scan was already clean after an exit-0 unlink warning, or `backupAndClear` succeeded leaving a clean tree at `to`), clear `pending.unlink_warning`, keep `backedUp` (if any), and proceed to step 5 to complete Switch back.
         - Otherwise stop: update `pending` (`half: true` when `half-switched`, `unrecoverable: true` when `backupAndClear` failed unrecoverably or on nonzero non-`'killed'` leg-2 failure at `mid`, updated `files`/`files_count`), write `last` (`op: 'recover'`, `outcome: 'refused'`, `backed_up` if pinned, diagnostic failure reason without `'press Done'`), and return without deleting `return_ref` or clearing `active`.
  5. **Finalize by `head` (now clean, or leg 2 succeeded/warned):**
     - `sameHead(head, pending.to)`: complete `pending.op`:
       - `try`: set/update `record.active` (from `pending` on first Try, else update `thread_id`/`commit`), clear `pending`, write `last` (`op: 'recover'`, `outcome: backedUp || pending.exit !== 0 ? 'warning' : 'success'`, `backed_up`, reason describing completion).
       - `back`: clear `record.active`, delete `return_ref`, unlink `.protected`, compute `appeared` from `leg2After` compared against `pending.before_paths` only when leg 2 reached step 5 via `'success'`/`'warning'` (if `pending.before_paths` is absent on a legacy record, report all unprotected entries in `leg2After`; when `back` reached `to` via `backupAndClear` — either already at `to` in step 2 or after a failed leg 2 in step 4 — report the cleared files only in `last.backed_up` and leave `appeared` empty), clear `pending`, write `last` (`op: 'recover'`, `outcome: 'success'`, `backed_up`, `appeared`/`appeared_count` if non-empty, reason `'Finished switching back to your branch.'`).
     - `sameHead(head, pending.from)`: undo `pending`:
       - Clear `pending`; on a first Try (`pending.first === true`) also delete `pending.return_ref` and unlink `.protected`.
       - Write `last` (`op: 'recover'`, `outcome: 'success'`, `backed_up`, reason: `backedUp ? 'Restored your copy and backed up the files from the stopped switch.' : 'Cleared the interrupted switch; your copy did not move.'`).
     - Otherwise: keep `pending`, write `last` (`outcome: 'interrupted'`).
- While `pending` is set, `try` and `back` remain refused with `"An earlier switch was interrupted. Press Finish or Done first."` (or `"A switch stopped partway. Press Finish or Done first."` when `pending.half`).
- **`dismiss` (`Done`) guards:** refused while `activeOrphan(record)` is non-null, AND refused if `head === null` when identity is NOT mismatched (`'Git could not read the current commit.'`). When `sameHead(head, pending.mid)` on `back`, `dismiss` clears `pending` and leaves `active` intact so Switch back still knows the return point; in `performTry` and `performBack`'s Moved-commit pinning check, skip pinning `from.sha` as "commits made while trying thread X" if `from.sha` equals `active.return_point.sha` or the current tip of `active.return_point.branch`.

### 4. Selected Deferred Bug Fixes (16 items)

- **D4 (`machine/lib/try.js`):** In `forget`, before deleting any non-`old_identity` git ref, check folder identity: if `record.identity` is set and does not match the current folder identity, refuse Forget with `"This folder is no longer the copy that was switched"`. Entries already marked `old_identity: true` still remove from `record.kept` without running git.
- **D5 (`machine/lib/try.js`):** In `performBack`, when returning to a branch (`point.branch`):
  1. In `handle()` preflight and `performBack`, check `point.branch` with `git show-ref --verify --quiet <branch>` and resolve `target` via `git rev-parse --verify --quiet <branch>^{commit}` (capturing `signal` in `this.git()`): refuse with `'Your earlier branch no longer exists.'` ONLY on confirmed absence (`!res.error && !res.signal && res.status === 1`), and `'Git could not check your earlier branch.'` on timeout/signal/other Git error. Check `gitlinks(from.sha, target)` before switching.
  2. Write `pending` with `to: { branch: point.branch, sha: target }`, `mid: { branch: null, sha: target }`, and `before_paths` (raw untracked paths from pre-back scan).
  3. Leg 1: run `runSwitch(folder, record, ['--detach', target])` (includes `--no-overwrite-ignore` and process journaling), then re-read `head` and scan, and judge leg 1 via `judgeOutcome(from, mid, head, filtered, exit, stderr, unlinkWarning)`.
  4. Proceed to leg 2 **only** when leg 1's `judgeOutcome` is `'success'` or `'warning'` (`sameHead(head, mid)`, scan succeeded, no unlink warning, and either clean or `exit === 0` — allowing a `post-checkout` hook that creates an untracked file to finish in one Switch back, `machine/test/try.test.js:330`). Otherwise stop at leg 1 and handle via the standard outcome table (clearing `pending` on `nothing-moved`, or keeping `pending.half = true` at `mid`/`from` on `half-switched`/`scan-failed`).
  5. When leg 1 succeeded at `mid`, re-resolve `point.branch` using the same `show-ref` + `rev-parse` helper:
     - If confirmed missing (`!res.error && !res.signal && res.status === 1`): set `pending.half = true`, `pending.unrecoverable = true`, write `last` (`outcome: 'refused'`, reason `'Your earlier branch no longer exists.'`), and stop.
     - If timed out, signaled, or Git returned another error: set `pending.half = true` (leaving `unrecoverable` unset so Finish can retry), write `last` (`outcome: 'refused'`, reason `'Git could not check your earlier branch.'`), and stop.
     - If `tipNow !== target` and `gitlinks(target, tipNow)`: set `pending.half = true`, `pending.unrecoverable = true`, write `last` (`outcome: 'refused'`, reason `'Your earlier branch moved to a commit with submodule changes.'`), and stop (HEAD is at `pending.mid`, so Status shows `half` with `unrecoverable: true` and offers Done, never `unexpected`).
     - Otherwise update `pending.to.sha = tipNow` (if changed), run Leg 2 via `runSwitch(folder, record, [shortBranch])` (resets leg 1's exit, includes `--no-overwrite-ignore` and process journaling), then re-read `head` and scan and judge Leg 2 via `judgeOutcome(mid, to, head, filtered, exit, stderr, unlinkWarning)`:
       - Only `'success'` or `'warning'` finalizes `back`.
       - On `'nothing-moved'` at `mid`, do **not** clear `pending` (the folder is still detached at `mid`, not `from`): keep `pending` (`half: true`), preserve `active` and `return_ref`, and write `last` with `wayPaths(stderr, exit)`.
       - On any other failure (`'half-switched'`, `'scan-failed'`, `'unexpected'`), keep `pending` (`half: true` if `half-switched`, updated `files`/`files_count`) and write `last`.
- **D6 (`machine/lib/try.js`):**
  - Parallelize `head(folder)` (`Promise.all` for `rev-parse --verify HEAD` and `symbolic-ref HEAD`) and `folderCheck(folder, record)` (`Promise.all` for `rev-parse --show-toplevel`, `--is-bare-repository`, `--absolute-git-dir`, `ls-files -u`, and `identity` when `active || pending`) so each takes one git round-trip instead of sequential calls.
  - Enforce a shared per-request deadline (default 4s budget across `status()`, `handle()` preflight, and `dismiss()`'s `merge-base --is-ancestor` check, passing remaining ms to `this.git(folder, args, timeoutMs)` so every metadata call has a hard wall-clock `SIGKILL` cap; skip `nothingNew` when `head === null` or remaining time is low; in `dismiss()`, run `merge-base --is-ancestor` via `this.git` — not `runGit`'s 10s `killGrace` — capped to leave at least 1.5s of the 4s budget for return-pin verification/update, skipping the ancestry check and treating `contains = false` when less than 1.5s remains so `return_ref` is safely preserved in `kept` without timing out the HTTP response) so slow Git returns a retryable `error` state instead of exceeding the hub's 5s timeout.
  - In `handle()`, run independent read-only preflight checks (`head`, `folderCheck`, `indexLock`, ref resolution) concurrently where possible.
  - Build and return a lightweight status snapshot synchronously from the already-read `record` (without calling `await this.status(input, folder)` again) on:
    - accepted `try`, `back`, or `recover` (`state: 'busy'`, `busy: true`, `version: record.version`, `active_thread_id`, `target_available`, `refused: null`, `last: record.last`, `kept: record.kept || []`, `unrecoverable: !!record.pending?.unrecoverable`) before scheduling `setImmediate(...)`;
    - `busy` refusals (`!this.acquire(folder)` or `activeOrphan(record)` → `state: 'busy'`, `busy: true`);
    - stale-version refusals (`input.version !== record.version` → lightweight snapshot carrying `version: record.version` and `last: record.last`);
    - `!head` or git metadata timeout refusals (`state: 'error'`, `refused: reason`).
- **D7 (`machine/lib/try.js`):** In `performTry` and `performBack`, when `sameHead(from, to)` (same branch and same sha): after preflight checks, any Moved pinning, and any D1 `backupAndClear` (when trying), do NOT write `pending` or run a post-switch scan/judge. Update `record.active` (set/update for Try; clear + delete `return_ref` + unlink `.protected` for Back) and `record.last` (`outcome: 'success'`) in one atomic `this.write(folder, record)`.
- **D8 (`machine/lib/try.js`):** Resolve `<stateDir>/worktrees` using `fs.realpathSync` (falling back to `path.resolve` if it does not exist yet) before checking whether `folder` lies inside the worktrees directory.
- **D9 (`viewer/pages/thread.js`):** Capture `S.version` when opening a confirmation (`copy.ask = { kind, version: S.version, ... }`) for `back`, `recover`, `dismiss`, and `forget`. Send `copy.ask.version` when Confirm is pressed instead of reading the live `S.version`.
- **D10 (`viewer/pages/thread.js`):** Increment `copy.seq` AND clear `copy.loading = false` at the start of `copyWrite()` so any slower, older `copyLoad()` reply is ignored and cannot clear `busy`, stop polling, or leave Refresh permanently disabled.
- **D12 (`viewer/pages/thread.js`):** In `copyLines(S)`, when `S.state === 'mismatch'`, do not also render `S.refused` (avoiding the duplicate `"This folder is no longer the copy that was switched"` sentence).
- **D13 (`viewer/app/routes.js`):** On `POST /api/threads/:id/try`, validate `body.action` is one of `['try', 'back', 'dismiss', 'recover', 'forget']`. Return `422` (`{ error: 'Invalid action.' }`) for `'status'` or any other value before calling the machine. Also extend the hub's running-checkout guard (`viewer/app/routes.js:950,977`) to `'recover'` as well as `'try'` and `'back'`.
- **D16 (`machine/lib/try.js`):** Covered in Section 3: treat signal exit (`result.code === null` or `result.signal`) as `'killed'` in `pending.exit` and `judgeOutcome`.
- **D17 (`viewer/pages/thread.js`):** Define one helper `canFinish(S) = (S.state === 'interrupted' || S.state === 'half') && !S.unrecoverable && !S.refused && !S.index_lock`. When rendering `S.last`, if `!canFinish(S)` and (`S.last.outcome` is `'interrupted'` or `'half-switched'`, or `S.last.reason` contains `'Press Finish'`), show only `'A switch was interrupted.'` instead of stale Finish instructions (preserving diagnostic refusal reasons like broken Git filters while suppressing stale Finish instructions in post-Dismiss and Done-only states).
- **D20 (`viewer/pages/thread.js`):** In `copyLoad(quiet)`'s catch handler, if `quiet` is true and `copy.error` is already set (e.g. from a write refusal), preserve the existing `copy.error` instead of overwriting it with `"Can't reach the hub."`.
- **D21 (`viewer/pages/thread.js`):** In `copyWrite()`, parse the response body without swallowing parse failures into `{}`: if `res.json()` throws, set `copy.error = "Can't reach the hub."` and call `copyLoad(true)` to refresh the real state.
- **D22 (`machine/lib/try.js`):** In `head(folder)`, run `this.git(folder, ['symbolic-ref', 'HEAD'], timeoutMs)` (without `-q`, returning `{ status, stdout, stderr, error }`) so detached HEAD exits 1 with stderr matching `/not a symbolic ref/i`. Treat `branch = null` ONLY when `!res.error && res.status === 1 && /not a symbolic ref/i.test(res.stderr)`. On timeout (`res.error?.code === 'ETIMEDOUT'`), signal, or any other error, return `null` so Status reports retryable `state: 'error'` and writes refuse with `"Git could not read the current commit."`.
- **D23 (`viewer/pages/thread.js`, `viewer/app/routes.js`):**
  - In `viewer/pages/thread.js`: if `t.archived` is true when rendering an open `try` confirmation or when pressing Confirm for `try`, close/hide the confirmation and do not send `try` (Switch back, Finish, Dismiss, and Forget remain allowed on archived threads).
  - In `viewer/app/routes.js`: on `POST /api/threads/:id/try`, if `action === 'try'` and `thread.archived` is true, refuse with `422` (`{ error: 'This thread is archived.' }`).
- **D24 (`machine/lib/try.js`):** Add `'sequencer'` to the in-progress git operation marker list checked in `folderCheck` (`['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'sequencer']`).

### 5. Thread page UI updates (`viewer/pages/thread.js`)

- **Confirmations:**
  - Switch back confirmation (and Try / Get newest confirmation when already trying) notes that anything changed while trying will be backed up first, and suggests closing any app using the folder.
  - **Finish** (`recover`) button appears when `canFinish(S)` is true (`(S.state === 'interrupted' || S.state === 'half') && !S.unrecoverable && !S.refused && !S.index_lock`), alongside **Done** (`dismiss`), with a short confirmation capturing `S.version` (`D9`). Use the same `canFinish(S)` check for the status caption line (`viewer/pages/thread.js:640`): show `'Press Finish to recover your copy, or check it at your computer and press Done.'` when `canFinish(S)` is true, and `'Check your copy at your computer, then press Done.'` when `canFinish(S)` is false.
  - Add `'half'`, `'unexpected'`, and `'error'` to `copyNeedsYou()` (`viewer/pages/thread.js:666`) so the Files toggle flags all recovery/error states on mobile.
  - When `S.state === 'unexpected'`, show `"Your copy is in an unexpected state"` with git's view of HEAD and **Done** (`dismiss`) only (no Finish).
  - When `S.state === 'error'`, show `S.refused` (`"Git could not read the current commit."`) and Refresh only (no Done/Finish/Try).
- **Saved commits (`kept`) list:**
  - Entries with `files` show the file list / count (same capped format as `last.files` / `files_count`) alongside label, date, ref, and Delete button.
- **`last` display:**
  - Handle `S.last.op === 'recover'` explicitly on `outcome === 'success'` or `'warning'`, showing `S.last.reason || 'Finished recovering your copy.'` instead of the default `"Switched your copy to this thread."` text.
  - If `S.last.backed_up` is present, show a concise neutral line naming what was backed up (e.g. `"Backed up N files (saved as <label>)."`), accurate whether the switch completed, undid, or was refused.

### 6. Documentation (`docs/guide/threads.md`, `docs/guide/README.md`, `machine/API.md`, `viewer/app/API.md`)

- Add a plain-language Q&A entry **"How do I try a thread in my own copy?"** to `docs/guide/threads.md` (with `Source:` pointing to `machine/lib/try.js`, `viewer/app/routes.js`, `viewer/pages/thread.js`), covering:
  - Try, Get newest, Switch back (including automatic backup of trial leftovers), Finish for interrupted/half-switched copies, what to do when Finish is hidden (for example after a broken Git filter, deleted return branch, or an in-progress Git merge/rebase: fix it at the computer, optionally restore from the shown backup ref, then press Done — and if a Switch back was stopped, restore or switch to your branch at the computer if needed, or press Switch back again after Done), and saved commits;
  - how to restore backed-up files at the computer using the shown ref: `git stash apply <ref>` (or `git stash apply --index <ref>` to also restore staged changes) to apply only the backed-up leftover changes without overwriting unrelated files on Collin's branch, per-path `git restore --source=<ref> -- <path>` for a single working-copy file, `git restore --source=<ref>^2 -- <path>` for a file's staged version when it was staged and then edited, and raw-byte extraction to a fresh temporary file (`out=$(mktemp) && git show <ref>:<path> > "$out"` — verify `git show` succeeded and inspect `"$out"` before replacing `<path>`) when a required Git filter is broken or would transform the bytes; never `git checkout <ref> -- .`; and note that **Delete** (`forget`) removes the saved backup.
- Link it under `## Threads` in `docs/guide/README.md`.
- Update any existing `Source:` line references in `docs/guide/threads.md` (or other guide files) shifted by edits to `viewer/pages/thread.js` (`CONTRIBUTING.md:43`).
- Update `machine/API.md` (around line 148) to document `recover`, the new states (`half`, `unexpected`, `error`), and the `unrecoverable` status field while retaining `action: 'status'` (which the hub sends on `POST /v1/try`), and update `viewer/app/API.md` (around line 35) to document `recover`, the new states and `unrecoverable` field, `422` refusal of `action: 'status'` on `POST /api/threads/:id/try`, and `422` refusal of `try` on archived threads.

### 7. Where it lives

- `machine/lib/try.js` — D1, D2, D3, D4, D5, D6, D7, D8, D16, D22, D24
- `viewer/app/routes.js` — D13 (`recover` allowed, `status` rejected 422, running-checkout guard extended to `recover`), D23 (`try` rejected 422 on archived thread)
- `viewer/pages/thread.js` — D1/D2/D3 UI (`Finish` button, `half`/`unexpected`/`error` states, `recover` `last` wording, `backed_up` & `kept[].files` display), D9, D10 (`copy.seq` + `copy.loading = false`), D12, D17, D20, D21, D23
- `docs/guide/threads.md`, `docs/guide/README.md`, `machine/API.md`, `viewer/app/API.md` — user guide & API contracts
- Tests: `machine/test/try.test.js`, `viewer/test/app-try.test.js`, `viewer/test/app-try.spec.js`

### 8. Non-goals

- Supporting multi-repo threads in **Your copy** (remains rejected).
- Restoring a backup commit automatically from the phone (status shows its ref and files; guide explains restoring at the computer).
- Supporting submodule changes (remains refused).
- Fixing the 4 accepted rare corners (D14, D15, D18, D19).

### 9. Validation

Targeted test commands (full-suite run is performed before push per `AGENTS.md`):
- `bash machine/test/run.sh machine/test/try.test.js`
- `bash machine/test/run.sh machine/test/name-guard.test.js`
- `node --test viewer/test/app-try.test.js`
- `npm --prefix viewer run test:browser -- test/app-try.spec.js`

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| D14: A project's own `post-checkout` hook printing `warning: unable to unlink '` can be misread as git's removal warning. | Rare corner; explicitly accepted by Collin on Q1. | planning |
| D15: Two untracked files with invalid UTF-8 names differing only in bad bytes can collide after UTF-8 decoding. | Rare corner; explicitly accepted by Collin on Q1. | planning |
| D18: Colliding files whose names start with a space or contain a newline display trimmed in git's "in the way" message (files themselves are preserved). | Rare corner; explicitly accepted by Collin on Q1. | planning |
| D19: An untracked file created inside an ignored nested git repository when a thread removes its ignore rule can go unlisted on Switch back (file itself is preserved). | Rare corner; explicitly accepted by Collin on Q1. | planning |
| D1 clear-window race: sub-second window between a path's final per-path check in backup step 8 and its restore/unlink. | Rare path (two actors modifying the exact file in the same millisecond); carried over from parent plan `45b21ec`. | planning |
| Leg-2 branch-tip TOCTOU race: advancing `point.branch` to a commit with submodule changes during the millisecond window between `gitlinks` check and `git switch <shortBranch>`. | Rare path (concurrent branch mutation mid-switch; `git switch` still passes `--no-recurse-submodules` and post-switch check catches the SHA mismatch). | review-round-9 |
| Manual `git checkout` during Finish's leg-2 submodule diff (`git diff --raw`) right after step 3 HEAD revalidation. | Rare path (user manually switching branches inside the same folder during an active Finish recovery). | review-round-9 |
| Force-resetting or rebasing `point.branch` to a non-descendant commit while detached in a trial before Finish deletes `return_ref` upon reaching the branch tip. | Rare path (tampering with the return branch ref while detached in a trial; matches existing `performBack` behavior at `machine/lib/try.js:355`). | review-round-9 |

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

### Round 1 — 2026-12-03

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | major | Finish did nothing in most `half` states (only first Try at `from` ran `backupAndClear`). | upheld | Unified `recover` (§3, Decision 7) to run `backupAndClear` on any dirty `pending` switch (first Try at `from`/`to`, active-trial Try/Back at `from`/`mid`/`to`) before re-judging. |
| intent | minor | Guide entry omitted how to restore backed-up files at the computer and that Delete removes a backup. | upheld | Added restore command guidance and Delete explanation to §6. |
| mechanics | blocking | D22's detached-HEAD check failed with `symbolic-ref -q` (empty stderr on detached HEAD). | upheld | Changed §4 D22 to omit `-q` (`git symbolic-ref HEAD`) and check `!res.killed && res.code === 1 && /not a symbolic ref/i.test(res.stderr)`. |
| mechanics | blocking | D5 added a detached intermediate HEAD without journaling it in `pending` for restarts/refusals. | upheld | Added `pending.mid` (§1, §3, §4 D5) so Status recognizes `mid` as `half`/`interrupted`, `recover` finishes/validates leg 2, and `dismiss` preserves `active`. |
| mechanics | blocking | Finish repeatedly reported `half` for failed first Try at `to` (e.g. delayed-smudge fixture). | upheld | Resolved with intent finding #1: `recover` runs `backupAndClear` on any dirty `pending` switch at `from`, `mid`, or `to` before finalizing. |
| mechanics | blocking | Outcome table dropped the `warning: unable to unlink '` exit-0 safeguard across restarts. | upheld | Preserved `unlinkWarning` check and persisted `pending.unlink_warning` (§1, §3) so exit-0 removal failures stay `half-switched` until recovered. |
| mechanics | major | Status treated unreadable HEAD (`null`) as `unexpected`, offering Done and hiding Finish. | upheld | Added retryable `state: 'error'` (§3 #3, §5) before `unexpected` and guarded `dismiss` against `head === null` when not mismatched. |
| mechanics | major | Backup `commit-tree` calls lacked command-local author/committer identity fallback. | upheld | Added command-local `GIT_AUTHOR_*`/`GIT_COMMITTER_*` fallback (§2 step 3, matching `machine/service.js:159,2449`). |
| mechanics | major | Blocking orphan termination (>10s) could exceed the hub's 5s timeout. | upheld | Made orphan termination non-blocking/backgrounded (§3) while returning `busy` immediately until group exit is confirmed. |
| mechanics | major | Persisted numeric PGID could be reused after reboot and signalled by polling Status. | upheld | Added `pending.pgid_start` verification (`/proc/<pid>/stat` or `ps -o lstart=`) and retired `pgid`/`pgid_start` as soon as `exit` is recorded (§1, §3). |
| mechanics | major | Hub running-checkout guard omitted `recover`. | upheld | Extended hub running-checkout guard in `viewer/app/routes.js` to `recover` (§4 D13). |
| mechanics | minor | D10 invalidated in-flight `copyLoad` without clearing `copy.loading`, leaving Refresh disabled. | upheld | Clear `copy.loading = false` alongside bumping `copy.seq` in `copyWrite()` (§4 D10). |
| mechanics | minor | Recovered `back` lacked pre-switch baseline for `appeared` files. | upheld | Persist `pending.before_paths` on `back` (§1, §3, §4 D5) with fallback to post-back unprotected entries for legacy records. |
| mechanics | minor | Thread page `last` renderer mislabeled `op: 'recover'` as a switch to a thread. | upheld | Added explicit `op === 'recover'` rendering using `S.last.reason` (§5). |
| mechanics | minor | `machine/API.md` and `viewer/app/API.md` omitted `recover`, new states, and new 422 refusals. | upheld | Added both API docs to §6 and §7. |
| mechanics | minor | Guide task omitted updating stale `Source:` line references per `CONTRIBUTING.md:43`. | upheld | Added `Source:` line-reference update pass to §6. |

### Round 2 — 2026-12-03

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Unified `recover` (§3, Decision 7) to run `backupAndClear` on any dirty `pending` switch (`from`, `mid`, or `to`), then re-judge/finalize.
- Added `pending.mid` (§1, §3, §4 D5) for D5's two-leg detach-then-attach return to a branch, including restart and submodule-move handling.
- Fixed D22 (§4) to run `git symbolic-ref HEAD` (without `-q`) and check `!res.killed && res.code === 1 && /not a symbolic ref/i.test(res.stderr)`.
- Preserved `warning: unable to unlink '` safeguard via `pending.unlink_warning` (§1, §3).
- Added retryable `state: 'error'` for unreadable HEAD (`head === null`) before `unexpected` and guarded `dismiss` (§3, §5).
- Added command-local `GIT_AUTHOR_*`/`GIT_COMMITTER_*` fallback for D1 `commit-tree` (§2 step 3).
- Made past-deadline orphan process-group termination non-blocking/backgrounded while returning `busy` (§3), and added `pending.pgid_start` verification + retiring `pgid` on exit (§1, §3).
- Extended hub running-checkout guard to `recover` (§4 D13); cleared `copy.loading = false` in `copyWrite()` (§4 D10); persisted `pending.before_paths` for recovered `back` appeared-files (§1, §3, §4 D5); added `op === 'recover'` `last` rendering (§5); added restore/Delete instructions, stale `Source:` pass, and `machine/API.md` + `viewer/app/API.md` updates (§6, §7).

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | major | §6 restore example `git checkout <ref> -- .` overwrites tracked files on Collin's branch with the trial tree. | upheld | Replaced with `git stash apply <ref>` (or `--index`) and per-path `git restore --source=<ref> -- <path>` (§6). |
| intent | minor | Spec never retired computer-only wording in `machine/lib/try.js:271,277,362,368` and `viewer/pages/thread.js:640`. | upheld | Updated `interrupted`/`half` wording in §3 and §5 to point to **Finish** (or **Done** after checking at the computer). |
| intent | minor | `copyNeedsYou()` omitted `half`, `unexpected`, and `error`. | upheld | Added `'half'`, `'unexpected'`, and `'error'` to `copyNeedsYou()` in §5. |
| intent | minor | Backups created during `recover` got the normal `"changes while trying thread <id>"` label. | upheld | Added optional `label` to `backupAndClear` (§2) and passed a recover-specific label from `performRecover` (§3). |
| mechanics | blocking | Finish could repeat a failing target smudge filter via `git restore --source=HEAD` with no safe undo path. | upheld | Checked `git restore`/`git rm` exit codes in §2 step 8 and added safe rollback to `pending.from` (via `runSwitch` with `--force --no-overwrite-ignore`) when `recover` hits `restoreFailed` on a `try` at `to` (§3, Decision 8). |
| mechanics | blocking | New Back and Finish `git switch` commands omitted `--no-overwrite-ignore` (and full safe flags). | upheld | Introduced canonical `runSwitch` helper (§3) always passing `-c submodule.recurse=false switch --no-guess --no-overwrite-ignore --no-recurse-submodules`, used by every switch in `performTry`, `performBack`, and `performRecover`. |
| mechanics | major | Back leg 1 and Finish leg 2 proceeded/finalized solely on HEAD without judging scan failure, dirty tree, or removal warnings. | upheld | Required `judgeOutcome` `'success'` after leg 1 before running leg 2 (§4 D5) and `'success'`/`'warning'` after leg 2 before finalizing (§3 step 4, §4 D5). |
| mechanics | major | Process journal did not cover Finish's switch or reset leg 1's exit before leg 2. | upheld | Unified all switch legs under `runSwitch` (§3), which clears prior `exit`/`unlink_warning`/`pgid` before spawning, records `pgid`/`pgid_start`/`started_at` on spawn, and retires `pgid` on exit. |
| mechanics | major | Background termination sent `SIGKILL` after `killGrace` without re-checking `groupAlive(pending)`. | upheld | Added `groupAlive(pending)` re-check (and early exit polling) before `SIGKILL` (§3). |
| mechanics | major | Two sequential HEAD reads and re-calling `status()` on `!head` refusal still exceeded the 5s hub deadline on slow Git. | upheld | Parallelized `head()` and independent preflight checks in `handle()`, and returned a synchronous lightweight error status snapshot on `!head`/timeout refusal without re-calling `status()` (§4 D6). |
| mechanics | minor | Revised removal-warning regex dropped line anchor and `rmdir`, breaking existing regression fixture. | upheld | Restored exact `/^warning: unable to (?:unlink|rmdir) '/m` regex (§1, §3). |
| mechanics | minor | Recovered Back computed `appeared` after `backupAndClear` already removed files. | upheld | Clarified §3 step 4–5: compute `appeared` from post-leg-2 scan when leg 2 runs, and report files cleared at `to` in `last.backed_up`. |
| mechanics | minor | Guide restore examples omitted `<ref>^2` for staged-then-edited files. | upheld | Added `git stash apply --index <ref>` and `git restore --source=<ref>^2 -- <path>` to §6. |
| mechanics | minor | API doc task applied POST `status` refusal to both endpoints, though hub calls `POST /v1/try` with `action: 'status'`. | upheld | Scoped POST `status` refusal doc to `viewer/app/API.md` and retained `action: 'status'` in `machine/API.md` (§6). |

### Round 3 — 2026-12-03

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Unified all `git switch` calls (`performTry`, `performBack` legs 1–2, `performRecover` leg 2 & rollback) under a single canonical `runSwitch` helper (§3, §4 D5) that always passes `-c submodule.recurse=false switch --no-guess --no-overwrite-ignore --no-recurse-submodules`, clears prior leg `exit`/`unlink_warning`/`pgid` before spawning, journals `pgid`/`pgid_start`/`started_at`, and checks `/^warning: unable to (?:unlink|rmdir) '/m`.
- Checked `git restore`/`git rm` exit codes in `backupAndClear` step 8 (§2) and added safe rollback to `pending.from` on `try`-at-`to` restore failure (Decision 8, §3 step 2).
- Required `judgeOutcome` `'success'` after Back leg 1 before leg 2 (§4 D5) and `'success'`/`'warning'` after leg 2 in both Back and Recover before finalizing (§3 step 4, §4 D5), fixing `appeared` vs `backed_up` reporting on recovered Back (§3 step 5).
- Re-checked `groupAlive(pending)` before `SIGKILL` in background orphan termination (§3).
- Parallelized `head()` and independent preflight checks in `handle()`, returning synchronous lightweight error status on `!head`/timeout refusal without re-calling `status()` (§4 D6).
- Updated `interrupted`/`half` wording to point to Finish (§3, §5), added `half`/`unexpected`/`error` to `copyNeedsYou()` (§5), added recover-specific backup label (§2, §3), replaced unsafe `git checkout <ref> -- .` with `git stash apply [--index] <ref>` + `<ref>^2` per-path restore (§6), and kept `action: 'status'` in `machine/API.md` while documenting the `422` refusal in `viewer/app/API.md` (§6).

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | major | Rare path: Decision 8's `--force` rollback did not re-check that remaining tracked entries still match backup `B`, risking discarding edits preserved by step 8. | upheld | Superseded Decision 8 (Decision 9): removed `git switch --force` rollback from `recover`; mark `pending.unrecoverable = true` instead. |
| intent | minor | Rare path: `git switch --force` overrides `--no-overwrite-ignore`. | upheld | Resolved by Decision 9 (removed `--force` rollback). |
| intent | minor | Repeated Finish presses after a `recover` refusal re-pinned identical backups and kept showing Finish alongside "check at your computer, then press Done". | upheld | Added `pending.unrecoverable = true` to hide Finish on unrecoverable refusals (§1, §3, §5) and reused the latest `kept` pin when `B^{tree}` matches (§2 step 7). |
| intent | minor | `last.backed_up` text "Backed up N files before switching." was inaccurate on undo/refusal outcomes. | upheld | Changed §5 wording to neutral `"Backed up N files (saved as <label>)."` |
| mechanics | blocking | Forced Finish rollback could overwrite an ignored file because `git switch --force` overrides `--no-overwrite-ignore`. | upheld | Resolved by Decision 9 (removed `--force` rollback). |
| mechanics | blocking | Forced rollback could discard a tracked edit that step 8 deliberately preserved. | upheld | Resolved by Decision 9 (removed `--force` rollback). |
| mechanics | blocking | Back leg-1 gate (`outcome === 'success'` only) broke the `post-checkout` hook fixture (`machine/test/try.test.js:330`), which exits 0 with a new untracked file (`warning`). | upheld | Updated §4 D5 step 4 so leg 1 proceeds to leg 2 on `judgeOutcome` `'success'` or `'warning'` (exit 0 or clean, no unlink warning, scan succeeded). |
| mechanics | blocking | Finish repeated the same failed restore on Back with a broken smudge filter because Decision 8 excluded Back. | upheld | Resolved by Decision 9: both Try and Back mark `pending.unrecoverable = true` on `restoreFailed`, hide Finish, and direct Collin to Done. |
| mechanics | minor | Guide needed a raw-byte extraction option (`git show <ref>:<path> > <path>`) when a required smudge filter is broken. | upheld | Added `git show <ref>:<path> > <path>` raw-byte extraction to §6. |
| mechanics | minor | Dismiss could leave stale Finish/Done instructions visible because D17 only checked `last.outcome === 'interrupted'`. | upheld | Extended §4 D17 to suppress stale Finish/Done instructions for `half-switched` and any reason mentioning `Press Finish`/`press Done` when state is neither `interrupted` nor `half`. |

### Round 4 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 3:**
- Superseded Decision 8 with Decision 9: removed `git switch --force` rollback from `recover`; on unrecoverable `backupAndClear` failures (`restoreFailed`, unmerged, unsafe path) for either Try or Back, set `pending.unrecoverable = true`, hide Finish, and direct Collin to Done (§1, §3, §5), reusing an existing `kept` pin if `B^{tree}` matches (§2 step 7).
- Allowed Back leg 1 (D5) to proceed to leg 2 on `judgeOutcome` `'success'` or `'warning'` so `post-checkout` hooks creating untracked files finish in one Switch back (§4 D5).
- Extended D17 to suppress stale Finish/Done instructions after Dismiss (§4 D17), neutralized `last.backed_up` wording (§5), and added `git show <ref>:<path> > <path>` raw-byte extraction to the guide (§6).

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | Machine `recover` preflight did not refuse when `pending.unrecoverable` is true, leaving only the UI to enforce it and making §2 step 7's reuse rule necessary. | upheld | Added `pending.unrecoverable` refusal in `recover` preflight (§3) and removed §2 step 7's backup-reuse rule. |
| intent | minor | Guide did not cover the Done-only outcome when Finish is hidden after a broken Git filter. | upheld | Added the Done-only / broken-filter path to §6 user guide requirements. |
| intent | minor | `unrecoverable` field was used by §5 UI but omitted from `status()` response and API docs. | upheld | Added `unrecoverable` to §3 Status response and §6 `machine/API.md` + `viewer/app/API.md`. |
| intent | minor | §3 step 2 still cleared `pending.unrecoverable` on success, unreachable once preflight refuses. | upheld | Removed clearing `pending.unrecoverable` from §3 step 2. |
| mechanics | blocking | Backup reuse in §2 step 7 compared only `B^{tree}`, risking discarding a changed staged snapshot (`I^{tree}`). | upheld | Removed the backup-reuse rule from §2 step 7 entirely (always pin a fresh nonce ref; `recover` preflight refuses `unrecoverable`). |
| mechanics | blocking | Finish's Back leg 2 failure (e.g. broken required filter after return branch moved) left Finish available to loop. | upheld | Set `pending.unrecoverable = true` and `last` refusal directing to Done when Back leg 2 fails in `performRecover` step 4 (§3). |
| mechanics | major | Raw extraction `git show <ref>:<path> > <path>` truncated destination before checking ref/path. | upheld | Changed §6 guide example to extract to `<path>.restored` and inspect before replacing `<path>`. |
| mechanics | major | `folderCheck` sequential git calls, post-check `nothingNew`, and busy/stale-version refusals calling full `status()` still risked the 5s hub timeout. | upheld | Parallelized `folderCheck`, added a shared 4s per-request deadline (skipping `nothingNew` when low), and returned synchronous lightweight status on busy and stale-version refusals (§4 D6). |
| mechanics | minor | An already-unmerged index rejected by `folderCheck` kept offering Finish on the page. | upheld | Hid Finish in §5 when `S.refused` or `S.index_lock` is set, directing Collin to check at his computer and press Done. |
| mechanics | minor | `runSwitch` contract still mentioned recovery rollback after Decisions 9–10 removed it. | upheld | Removed "and rollback" from §3 `runSwitch`. |

### Round 5 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 4:**
- Refused `recover` in machine preflight when `pending.unrecoverable` is true (§3), exposed `unrecoverable` in `status()` and API docs (§3, §6), removed the backup-reuse rule in §2 step 7, and removed dead `pending.unrecoverable` clearing in §3 step 2 and stale "and rollback" in §3 `runSwitch`.
- Marked `pending.unrecoverable = true` on Back leg-2 failures in `performRecover` step 4 (§3) so Finish cannot loop on a broken filter there either.
- Parallelized `folderCheck`, added a shared 4s per-request deadline in `status()`/`handle()`, and returned synchronous lightweight status on busy and stale-version refusals (§4 D6).
- Hid Finish when `S.refused` or `S.index_lock` is set (§5), changed §6 raw extraction to `<path>.restored`, and added the Done-only broken-filter guidance to §6.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | §3 step 4 marked `unrecoverable` on `'killed'`/timeout and `nothing-moved` leg-2 failures and dropped `wayPaths`. | upheld | Kept `unrecoverable` unset on `'killed'` and `nothing-moved` in §3 step 4 and preserved `wayPaths(stderr, exit)` in `last.reason`. |
| intent | minor | `folderCheck` timeout set `S.refused`, hiding Finish behind a computer-only prompt instead of retryable `error`. | upheld | Routed `folderCheck` timeout (`'Git did not answer in time. Try again.'`) to retryable `state: 'error'` in §3 Status #3. |
| intent | minor | After `dismiss` at `pending.mid`, the next Switch back pinned Collin's own return commit as "commits made while trying thread X". | upheld | Skipped Moved-commit pinning when `from.sha` matches `active.return_point.sha` or the current tip of `active.return_point.branch` (§3 `dismiss`). |
| mechanics | blocking | Shared `nothing-moved` rule cleared `pending` when Back leg 2 failed cleanly at `mid`, stranding detached HEAD without Finish. | upheld | Specified in §4 D5 step 5 and §3 step 4 that leg 2 `nothing-moved` at `mid` keeps `pending` (`half: true`), `active`, and `return_ref` with `wayPaths`. |
| mechanics | major | Finish stopped after a broken filter in Back leg 2 without backing up the dirty tree leg 2 just produced. | upheld | Added `backupAndClear` call in §3 step 4 before marking `pending.unrecoverable = true` when leg 2 leaves a dirty tree. |
| mechanics | major | Service restart during `backupAndClear`'s `git restore`/`git rm` left an untracked process group holding `index.lock`. | upheld | Journaled `git restore`/`git rm` via the same `onSpawn`/`pgid`/`pgid_start`/`started_at` mechanism when `record.pending` is set (§2 step 8). |
| mechanics | major | `dismiss()` ran `merge-base --is-ancestor` with the 5-minute `scanTimeout` outside D6's 4s request budget. | upheld | Included `dismiss()`'s `merge-base --is-ancestor` in the shared 4s request budget (§4 D6), treating timeout as `contains = false` (safely keeping `return_ref`). |
| mechanics | major | Raw extraction `git show <ref>:<path> > <path>.restored` could still truncate an existing `.restored` file before validating ref/path. | upheld | Changed §6 guide example to `out=$(mktemp) && git show <ref>:<path> > "$out"` (verify exit and inspect before replacing `<path>`). |
| mechanics | minor | `index_lock` hid Finish, but caption and D17 still showed "Press Finish" wording. | upheld | Unified Finish button, status caption, and D17 suppression under one `canFinish(S)` helper (§4 D17, §5). |

### Round 6 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 5:**
- Preserved `pending` (`half: true`), `active`, `return_ref`, and `wayPaths` when Back leg 2 returns `nothing-moved` at `mid` (§3 step 4, §4 D5 step 5); kept `unrecoverable` unset on `'killed'`/`nothing-moved`, and backed up any dirty tree left by a failed leg 2 before marking `unrecoverable` (§3 step 4).
- Journaled `git restore`/`git rm` in `backupAndClear` step 8 via `onSpawn`/`pgid` when `record.pending` is set (§2 step 8).
- Routed `folderCheck` timeout to retryable `state: 'error'` (§3 Status #3), included `dismiss()`'s ancestry check in D6's shared 4s request budget (§4 D6), and skipped Moved-commit pinning for `active.return_point`'s commit (§3 `dismiss`).
- Unified Finish button, status caption, and D17 suppression under `canFinish(S)` (§4 D17, §5), and updated §6 raw extraction to `out=$(mktemp) && git show <ref>:<path> > "$out"`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | Under §3 step 4, a failed leg 2 at `pending.to` whose dirty files were backed up and cleared still stopped with `unrecoverable: true` instead of proceeding to step 5. | upheld | Updated §3 step 4 so a clean tree at `pending.to` after `backupAndClear` clears `pending.unlink_warning` and proceeds to step 5. |
| intent | minor | Pressing Done at `pending.mid` leaves `active` set and HEAD detached at the return commit; §6 never noted pressing Switch back afterwards. | upheld | Added a note in §6 that if a Switch back was stopped, press Switch back again after Done. |
| mechanics | blocking | Rare path: §3 step 4 ran `backupAndClear` on an `unexpected` HEAD after Back leg 2. | upheld | Restricted §3 step 4's `backupAndClear` to readable HEAD matching `pending.mid` or `pending.to` (`'half-switched'` only, never `'unexpected'` or `'scan-failed'`). |
| mechanics | major | Process journaling in `backupAndClear` step 8 only ran when `record.pending` was set, missing active-trial Try and Switch back restarts. | upheld | Added `record.clearing` (§1, §2 step 8) and `activeOrphan(record)` (§3) so `git restore`/`git rm` are journaled and terminated across Try, Back, and Finish. |
| mechanics | major | `dismiss()`'s `merge-base --is-ancestor` could exhaust the 4s request budget before verifying/updating `return_ref`. | upheld | Capped `dismiss()`'s ancestry check in §4 D6 to leave at least 1.5s for return-pin verification/update. |
| mechanics | major | `performRecover` step 1 had no failure transition if `head` was unreadable or `scan()` threw. | upheld | Wrapped `performRecover` in `try/catch` and specified the `last` refusal transition on unreadable `head`, unexpected HEAD, or failed `scan()` (§3 step 1). |
| mechanics | minor | §3 step 4 tested for `outcome === 'killed'`, which `judgeOutcome` never returns. | upheld | Branched on `outcome === 'nothing-moved'` or `exit === 'killed'` in §3 step 4. |
| mechanics | minor | D17's `'press Done'` match hid diagnostic broken-filter refusal reasons from `performRecover`. | upheld | Kept `performRecover` refusal reasons diagnostic without `'press Done'` (§3) and narrowed D17 to `interrupted`/`half-switched` or `'Press Finish'` (§4 D17). |

### Round 7 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 6:**
- Added `record.clearing` (§1, §2 step 8) and `activeOrphan(record)` (§3) so `git restore`/`git rm` are journaled and terminated across service restarts during active-trial Try, Switch back, and Finish.
- Wrapped `performRecover` in `try/catch` with explicit failure transitions for unreadable `head`, unexpected HEAD, or failed `scan()` (§3 step 1).
- In §3 step 4 (Finish Back leg 2): restricted `backupAndClear` to readable HEAD matching `pending.mid`/`pending.to` (never `'unexpected'`/`'scan-failed'`), proceeded to step 5 when a clean tree at `pending.to` results after `backupAndClear`, and branched on `outcome === 'nothing-moved'` or `exit === 'killed'`.
- Capped `dismiss()`'s `merge-base --is-ancestor` check in §4 D6 to reserve at least 1.5s of the 4s budget for return-pin verification/update.
- Kept `performRecover` refusal reasons diagnostic without `'press Done'` (§3) and narrowed D17 to `interrupted`/`half-switched` or `'Press Finish'` (§4 D17); added the Switch-back-after-Done note in §6.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | Finish leg-2 `!tipNow` and `gitlinks` refusals left `pending.unrecoverable` unset (Finish could loop), and §6's "press Switch back after Done" did not cover a deleted branch. | upheld | Set `pending.unrecoverable = true` on `!tipNow` and `gitlinks` refusals in §3 step 4 and updated the §6 guide note to mention restoring/switching at the computer if needed. |
| intent | minor | §3 step 5's `back` rule did not clearly say `appeared` stays empty when step 4 reaches `to` via `backupAndClear`. | upheld | Clarified §3 step 5 `back` to compute `appeared` only on leg-2 `'success'`/`'warning'` and leave `appeared` empty when cleared via `backupAndClear`. |
| mechanics | blocking | Finish checked `head` before `scan()` (up to 5 min) without revalidating HEAD after `scan()` or inside `backupAndClear`. | upheld | Read `head` after `scan()` in §3 steps 1 and 4, and added an `expectedHead` guard to `backupAndClear` (§2 step 0) checked before snapshotting, during verify, and before each path's restore/rm/unlink. |
| mechanics | major | `dismiss()`'s `merge-base --is-ancestor` used `runGit` (`SIGTERM` + 10s `killGrace`), which could blow past the 1.5s reserve and 5s hub deadline. | upheld | Specified running `dismiss()`'s `merge-base --is-ancestor` via `this.git(folder, args, timeoutMs)` with a hard wall-clock `SIGKILL` cap (§4 D6). |
| mechanics | major | Rare path: a tokenless `clearing`/`pending` journal (`!pgid_start`) could match a reused PGID and signal an unrelated process. | upheld | Required non-null `proc.pgid_start` in `groupAlive(proc)` (§3) so tokenless journals are never treated as alive or signaled. |
| mechanics | minor | Back leg 2 reaching `pending.to` with a clean scan and an exit-0 unlink warning skipped both backup and step 5, requiring a second Finish press. | upheld | Updated §3 step 4 so a clean tree at `pending.to` (whether already clean or after `backupAndClear`) clears `pending.unlink_warning` and proceeds to step 5. |

### Round 8 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 7:**
- Added `expectedHead` guard to `backupAndClear` (§2 step 0) checked before snapshotting, during verify, and before each path's restore/rm/unlink; read `head` after `scan()` in `performRecover` steps 1 and 4 (§3).
- Switched `dismiss()`'s `merge-base --is-ancestor` to `this.git(folder, args, timeoutMs)` for a hard wall-clock `SIGKILL` cap within the 4s budget (§4 D6).
- Required non-null `proc.pgid_start` in `groupAlive(proc)` (§3) so tokenless journals are never treated as alive or signaled.
- Set `pending.unrecoverable = true` on `!tipNow` and `gitlinks` refusals in §3 step 4, let a clean tree at `pending.to` after leg 2 proceed directly to step 5, clarified `appeared` stays empty when cleared via `backupAndClear` (§3 step 5), and updated the §6 Done-after-stopped-Back note.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | `performBack` (§4 D5 step 5) did not set `pending.unrecoverable = true` on missing branch / submodule move, unlike `performRecover` (§3 step 4). | upheld | Set `pending.unrecoverable = true` on confirmed missing branch and `gitlinks` refusals in §4 D5 step 5 as well. |
| mechanics | blocking | Finish did not revalidate HEAD after `backupAndClear` and its follow-up scan (or early clean return) before attaching leg 2 or finalizing. | upheld | Added post-step-2 and post-leg-2-backup `sameHead(await this.head(folder), head)` revalidation in §3 steps 3 and 4 before attaching or finalizing. |
| mechanics | major | `resolveRef` returned `null` for both missing branch and timeout, causing a transient timeout to set `pending.unrecoverable = true`. | upheld | Distinguished confirmed missing branch (`!res.error && res.status !== 0`) from timeout/error (`res.error`) in §3 step 4 and §4 D5 step 5, setting `unrecoverable` only on confirmed absence. |
| mechanics | major | D22 checked `!res.killed && res.code === 1`, but `this.git()` returns `{ status, stdout, stderr, error }`. | upheld | Updated §4 D22 predicate to `!res.error && res.status === 1 && /not a symbolic ref/i.test(res.stderr)`. |
| mechanics | minor | Back leg 2 reaching `to` cleanly with `exit === 'killed'` matched both `'warning'` and `exit === 'killed'` in §3 step 4. | upheld | Made §3 step 4 an explicit ordered `if / else if / else` where `'success'`/`'warning'` takes precedence over `exit === 'killed'`. |
| mechanics | minor | §9 Validation omitted `machine/test/name-guard.test.js` selected by `test-support/test-map.json`. | upheld | Added `bash machine/test/run.sh machine/test/name-guard.test.js` to §9 Validation. |

### Round 9 — 2026-12-04

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 8:**
- Added post-backup/re-scan HEAD revalidation in §3 steps 3 and 4 before attaching leg 2 or finalizing/deleting `return_ref`.
- Distinguished confirmed missing return branch from timeout/error in §3 step 4 and §4 D5 step 5, setting `pending.unrecoverable = true` only on confirmed branch absence or submodule move.
- Fixed §4 D22 predicate to match `this.git()`'s `{ status, stdout, stderr, error }` shape (`!res.error && res.status === 1 && /not a symbolic ref/i.test(res.stderr)`).
- Made §3 step 4's outcome/exit branches an explicit ordered `if / else if / else`, and added `machine/test/name-guard.test.js` to §9 Validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| intent | minor | Switch back preflight (§4 D5 step 1) still used `resolveRef`, reporting a timeout as "Your earlier branch no longer exists." | upheld | Updated §4 D5 step 1 to use the same `show-ref` + `rev-parse` check as step 5, refusing timeouts with `'Git could not check your earlier branch.'`. |
| intent | minor | §3 steps 2 and 3 both cleared `pending.unlink_warning`. | upheld | Cut the duplicate clear from §3 step 2; step 3 owns clearing `pending.unlink_warning`. |
| mechanics | blocking | Leg-2 `git switch <shortBranch>` can race if `point.branch` advances to a submodule-changing commit during `gitlinks` diff. | accepted-risk | Rare path (`realism.md`: concurrent branch mutation mid-switch; `--no-recurse-submodules` is still set and post-switch check catches SHA mismatch). Recorded in Accepted Risks. |
| mechanics | blocking | User running manual `git checkout` during Finish's leg-2 `gitlinks` diff after step 3 HEAD revalidation. | accepted-risk | Rare path (`realism.md`: manual checkout tampering mid-recovery). Recorded in Accepted Risks. |
| mechanics | major | `rev-parse --verify --quiet` exits 128 on fatal error and `this.git()` mapped signals to status 1 without `error`, which could mark `unrecoverable` on a live branch. | downgraded | Downgraded to `minor` (worst outcome is hiding Finish and asking Collin to press Done, no data loss) and fixed in §3 step 4 & §4 D5 by using `git show-ref --verify --quiet` and capturing `signal` in `this.git()` (`!res.error && !res.signal && res.status === 1`). |
| mechanics | major | §3 step 2 assumed its follow-up re-scan after `backupAndClear` was clean without a dirty transition. | downgraded | Downgraded to `minor` and fixed by cutting the redundant re-scan from §3 step 2 (`backupAndClear` step 9 already runs and enforces the post-clear scan; writes after step 9 are the same mid-operation race as D1's Accepted Risk). |
| mechanics | major | Finish deletes `return_ref` on reaching `point.branch`, which could drop the original commit pin if `point.branch` was rebased/reset during the trial. | accepted-risk | Rare path (`realism.md`: force-moving/rebasing the return branch ref while detached in a trial; matches existing `performBack` behavior in `machine/lib/try.js:355`). Recorded in Accepted Risks. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|
| D11 (50-file cap on "in the way" list) | pre-existing | `machine/lib/try.js:8-20` | high |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|
| T1a | Machine Try metadata/identity checks (D4, D8, D22, D24, parallel checks, status states & `head`) (`tricky`) | `machine/lib/try.js`, `machine/test/try.test.js` | standard / gpt-6.1-terra | wc-5003435ae4fd-worker | `bash machine/test/run.sh machine/test/try.test.js && bash machine/test/run.sh machine/test/name-guard.test.js` | done |
| T1b | Implement D1 backup-and-clear, canonical `runSwitch`, D5 two-leg Back, D7, D16 (`tricky`) | `machine/lib/try.js`, `machine/test/try.test.js` | standard / gpt-6.1-terra | wc-5003435ae4fd-worker-5 | `bash machine/test/run.sh machine/test/try.test.js && bash machine/test/run.sh machine/test/name-guard.test.js` | done |
| T1c | Implement D2/D3 Finish (`recover`), orphan termination, `dismiss` guards, and full D6 budget (`tricky`) | `machine/lib/try.js`, `machine/test/try.test.js` | standard / gpt-6.1-terra | wc-5003435ae4fd-worker-6 | `bash machine/test/run.sh machine/test/try.test.js && bash machine/test/run.sh machine/test/name-guard.test.js` | done |
| T2 | Validate hub Try route actions and archived/ownRoot guards (D13, D23) | `viewer/app/routes.js`, `viewer/test/app-try.test.js` | light / gpt-6-luna | wc-5003435ae4fd-worker-4 | `node --test viewer/test/app-try.test.js` | done |
| T3 | Harden thread page Your copy UI (Finish, states, D9–D12, D17, D20–D23) and browser tests | `viewer/pages/thread.js`, `viewer/test/app-try.spec.js` | standard / gpt-6.1-terra | wc-5003435ae4fd-worker-3 | `npm --prefix viewer run test:browser -- test/app-try.spec.js` | done |
| T4 | Update user guide, API contracts, and script-remapped Source: line numbers | `docs/guide/*.md`, `machine/API.md`, `viewer/app/API.md` | standard / gpt-6.1-terra | wc-5003435ae4fd-worker-7 | verify `Source:` line numbers and `docs/guide/README.md` links against final tree | done |

## Log

- 2026-12-03: Created `PLAN.md` after confirmed `IDEA.md` and `MAP.md` (`56ffcaa9a`). Checked `session leads`: no overlapping active threads.
- 2026-12-03: Settled Q1 (`normal_plus_cheap`), resolved W1 and W2, wrote full Spec, checked `session leads` (no overlaps), set `status: ready-for-review`.
- 2026-12-03: Triaged Round 1 (16 findings, all upheld) and updated Spec for Round 2.
- 2026-12-03: Triaged Round 2 (14 findings, all upheld) and updated Spec for Round 3.
- 2026-12-03: Triaged Round 3 (10 findings, all upheld), fixed all 10 (Decision 9), and paused at 3-round review budget for user decision.
- 2026-12-04: Collin confirmed "Back up, stop Finish, and ask for Done" (Decision 10); starting Round 4 review.
- 2026-12-04: Triaged Round 4 (10 findings, all upheld), simplified Spec, and starting Round 5 review.
- 2026-12-04: Triaged Round 5 (9 findings, all upheld), updated Spec, and starting Round 6 review.
- 2026-12-04: Triaged Round 6 (8 findings, all upheld), fixed all 8, and paused at 3-round review budget for user go-ahead.
- 2026-12-04: Collin chose "Keep the fixes and run another check" (Decision 11); starting Round 7 review.
- 2026-12-04: Triaged Round 7 (6 findings, all upheld), updated Spec, and starting Round 8 review.
- 2026-12-04: Triaged Round 8 (6 findings, all upheld), updated Spec, and starting Round 9 review.
- 2026-12-04: Triaged Round 9 (clean: 0 upheld blocking/major; 2 minor upheld + 2 downgraded to minor and fixed + 3 rare-path accepted risks). Added Spec Mermaid diagram, set `status: approved`.
- 2026-12-04 — T2 accepted (band: scout): validated hub Try route action allowlist, own-checkout recover guard, and archived try refusal (D13, D23); `node --test viewer/test/app-try.test.js` passed.
- 2026-12-04 — Choice: T1a, `machine/lib/try.js` `head()`: accepted exit 128 for matching detached-HEAD diagnostic (`not a symbolic ref`), approved by lead.
- 2026-12-04 — T1a accepted (band: self): split T1 after partial completion; merged D4, D8, D22, D24, parallel `head`/`folderCheck`, status states & `head` field (75/75 `try.test.js`, 2/2 `name-guard.test.js`); dispatched T1b and queued T1c for remaining machine work.
- 2026-12-04 — Choice: T3, `viewer/pages/thread.js`: used shared `'Mark this switch as done?'` confirmation for dismiss actions and `'Finish recovering your copy?'` for Finish; formatted unexpected HEAD as `'Git sees HEAD at <branch|sha> (<sha>).'` using `S.head: { branch, sha }` (lead-approved); hid `kept` list in `error` state; guarded `copySchedule` with `seq === copy.seq`; mapped `res.json()` failure via `TypeError` to `"Can't reach the hub."`.
- 2026-12-04 — T3 accepted (band: bigger-scout): hardened Your copy thread page UI and browser tests (52/52 Chromium + Firefox passed); posted mobile screenshot.
- 2026-12-04 — Choice: T1b, `machine/lib/try.js`: on failed restore, recreate a missing saved file with exclusive creation (`wx`) without overwriting any concurrently created file.
- 2026-12-04 — T1b accepted (band: self): implemented D1 `backupAndClear`, `record.clearing`, canonical `runSwitch`, D5 two-leg Back, D7 same-HEAD, and D16 signal exit (89/89 `try.test.js`, 2/2 `name-guard.test.js`); dispatched T1c (`wc-5003435ae4fd-worker-6`).
- 2026-12-04 — Choice: T1c, `machine/lib/try.js`: poll orphan termination every 50 ms with the second wait also capped by `killGrace`; treat timeout while resolving a thread or return branch as an error snapshot while retaining the existing return-branch diagnostic.
- 2026-12-04 — Choice: T1c, `machine/test/try.test.js`: stub gitlink comparison for the moved-branch recovery case and use a two-second bound on the orphan child wait.
- 2026-12-04 — T1c accepted (band: self): implemented D2/D3 `performRecover`, non-blocking orphan termination, `dismiss` guards & return-commit skip, and full D6 shared request budget + lightweight snapshots with `head: null` (105/105 `try.test.js`, 2/2 `name-guard.test.js`).
- 2026-12-04 — Choice: T4, `docs/guide/asides-diagrams-mockups.md` and `docs/guide/sudo.md`: replaced three pre-existing unrelated Source citations discovered during line inspection with relevant current citations.
- 2026-12-04 — T4 accepted (band: scout): added Your copy user guide entry and README link, updated `machine/API.md` and `viewer/app/API.md`, and remapped all shifted `Source:` references across `docs/guide/*.md` (891 Source refs and 107 README links verified).
