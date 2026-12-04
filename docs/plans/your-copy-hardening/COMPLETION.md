---
slug: your-copy-hardening
date: 2026-12-04
implemented-by: "standard / gpt-6.1-terra (T1a, T1b, T1c, T3, T4); light / gpt-6-luna (T2)"
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: "standard / gpt-6.1-terra (T1a, T1b, T1c, T3, T4); light / gpt-6-luna (T2)"
---

# Completion Report — Your copy hardening

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Record & process-journal shape (`pending.mid`, `half`, `unrecoverable`, `unlink_warning`, `pgid`, `pgid_start`, `started_at`, `before_paths`, `record.clearing`, `kept[].files`/`files_count`, `last.backed_up`) | this run | `machine/lib/try.js:8-17,111-127,369-388,415-448,508-634` | `bash machine/test/run.sh machine/test/try.test.js` |
| §2 D1 `backupAndClear` (steps 0–9: `expectedHead` guard, unsafe path/symlink/unmerged checks, stash-style `commit-tree` with fallback author/committer, raw `--no-filters` blobs, `refs/wheelchair/backup/...`, `record.clearing` journaling, per-path verify + `git restore`/`git rm`/`unlink`, post-clear scan) | this run | `machine/lib/try.js:306-403` | `bash machine/test/run.sh machine/test/try.test.js` |
| §3 Canonical `runSwitch`, `judgeOutcome` full outcome table, D16 signal exit → `'killed'`, `unlink_warning` regex | this run | `machine/lib/try.js:111-127,168-193` | `bash machine/test/run.sh machine/test/try.test.js` |
| §3 Process-group orphan tracking (`groupAlive`, `activeOrphan`) and non-blocking background `terminateOrphan` (`SIGTERM` → `killGrace` → `SIGKILL`) | this run | `machine/lib/try.js:40-55,243-244,467,639` | `bash machine/test/run.sh machine/test/try.test.js` |
| §3 D2/D3 `recover` (`performRecover`) preflight & 5-step recovery (Try/Back `from`/`mid`/`to`, dirty backup, Back leg-2 attach & `appeared`, `unrecoverable` gating) | this run | `machine/lib/try.js:230-299,508-586` | `bash machine/test/run.sh machine/test/try.test.js` |
| §3 `dismiss` guards (orphan, `folderCheck` timeout, `index.lock`, unreadable HEAD) & skip Moved-commit pin for `active.return_point` | this run | `machine/lib/try.js:449-453,465-507` | `bash machine/test/run.sh machine/test/try.test.js` |
| §3 Status states (`mismatch`, `busy`, `error`, `unexpected`, `half`, `interrupted`, `stale`, `moved`, `trying-this`, `trying-other`, `none`), `unrecoverable`, `head` | this run | `machine/lib/try.js:56-58,635-667` | `bash machine/test/run.sh machine/test/try.test.js` |
| §4 D4 `forget` folder identity check before deleting pin | this run | `machine/lib/try.js:245-256` | `bash machine/test/run.sh machine/test/try.test.js` |
| §4 D5 Two-leg detach-then-attach `performBack` with `pending.mid`, `before_paths`, `resolveBranch` (`show-ref` + `rev-parse`), submodule check | this run | `machine/lib/try.js:128-135,587-634` | `bash machine/test/run.sh machine/test/try.test.js` |
| §4 D6 Shared 4s request budget, parallel `head`/`folderCheck`/preflight, `dismiss` ancestry cap reserving 1.5s via `this.git`, lightweight status snapshots | this run | `machine/lib/try.js:56-58,157-167,195-217,224-301,465-507,635-667` | `bash machine/test/run.sh machine/test/try.test.js` |
| §4 D7 Same-HEAD short-circuit in `performTry` and `performBack` without `pending` write | this run | `machine/lib/try.js:424-431,599-605` | `bash machine/test/run.sh machine/test/try.test.js` |
| §4 D8 `realpathSync` on `<stateDir>/worktrees` in `folderCheck` | this run | `machine/lib/try.js:204-207` | `bash machine/test/run.sh machine/test/try.test.js` |
| §4 D9 Capture `S.version` in `copy.ask` for `back`, `recover`, `dismiss`, `forget` | this run | `viewer/pages/thread.js:755-758,774,792,795` | `npm --prefix viewer run test:browser -- test/app-try.spec.js` |
| §4 D10 Increment `copy.seq` and clear `copy.loading = false` at start of `copyWrite()` | this run | `viewer/pages/thread.js:832-835` | `npm --prefix viewer run test:browser -- test/app-try.spec.js` |
| §4 D11 50-file cap on "in the way" list | pre-existing | `machine/lib/try.js:19-37` | `bash machine/test/run.sh machine/test/try.test.js` |
| §4 D12 Suppress duplicate `S.refused` line in `copyLines` when `S.state === 'mismatch'` | this run | `viewer/pages/thread.js:633-648` | `npm --prefix viewer run test:browser -- test/app-try.spec.js` |
| §4 D13 Hub `POST /api/threads/:id/try` action allowlist (`422` for `status`/invalid) & `ownRoot` guard extended to `recover` | this run | `viewer/app/routes.js:950,981` | `node --test viewer/test/app-try.test.js` |
| §4 D17 Unified `canFinish(S)` helper & stale Finish instruction suppression in `S.last` | this run | `viewer/pages/thread.js:630,641,655-656,757` | `npm --prefix viewer run test:browser -- test/app-try.spec.js` |
| §4 D20 Quiet `copyLoad(true)` preserves existing `copy.error` on catch | this run | `viewer/pages/thread.js:818-819` | `npm --prefix viewer run test:browser -- test/app-try.spec.js` |
| §4 D21 `copyWrite()` handles `res.json()` parse failure by setting error & refreshing via `copyLoad(true)` | this run | `viewer/pages/thread.js:838-847` | `npm --prefix viewer run test:browser -- test/app-try.spec.js` |
| §4 D22 `head(folder)` uses `git symbolic-ref HEAD` (no `-q`) to distinguish detached HEAD from timeout/error | this run | `machine/lib/try.js:157-167` | `bash machine/test/run.sh machine/test/try.test.js` |
| §4 D23 Archived-thread `try` refusal (`422` in hub route; close/block open `try` confirmation in UI) | this run | `viewer/app/routes.js:951`, `viewer/pages/thread.js:753-754,760-774` | `node --test viewer/test/app-try.test.js`, `npm --prefix viewer run test:browser -- test/app-try.spec.js` |
| §4 D24 `'sequencer'` added to in-progress git operation markers in `folderCheck` | this run | `machine/lib/try.js:210` | `bash machine/test/run.sh machine/test/try.test.js` |
| §5 Thread page UI (backup confirmations, Finish button & confirmation, `half`/`unexpected`/`error` states + `copyNeedsYou()`, `kept[].files`, `last.op === 'recover'` & `last.backed_up`) | this run | `viewer/pages/thread.js:630-800` | `npm --prefix viewer run test:browser -- test/app-try.spec.js` |
| §6 User guide entry & README link (`How do I try a thread in my own copy?`), API docs (`machine/API.md`, `viewer/app/API.md`), and remapped `Source:` line numbers | this run | `docs/guide/threads.md:11-34`, `docs/guide/README.md:8`, `machine/API.md:146-152`, `viewer/app/API.md:34-35`, `docs/guide/*.md` | Python `Source:` & link verifier (891 refs, 107 links) |

## Deviations from plan

1. **`status.head` field (lead-approved coordination, `question 9dc16d35-51ba-420d-a811-ca06902b3331`):** Spec §3 #4 and §5 require the `unexpected` state UI to show git's view of HEAD, which was not yet in the `status()` JSON shape. The lead approved exposing `head: head ? { branch: head.branch ? head.branch.replace(/^refs\/heads\//, '') : null, sha: head.sha } : null` in `TryService.status()` (and `head: null` on lightweight error/busy/stale-version snapshots) and documenting `head` in `machine/API.md` and `viewer/app/API.md`.
2. **D22 `git symbolic-ref HEAD` exit code 128 (lead-approved decision, `question 57377c95-114d-4438-9df1-81adacffbda9`):** On Git 2.47.3, `git symbolic-ref HEAD` (without `-q`) exits `128` (not `1`) with `fatal: ref HEAD is not a symbolic ref`. The lead approved accepting `!res.error && !res.signal && (res.status === 1 || res.status === 128) && /not a symbolic ref/i.test(res.stderr)` as detached HEAD while returning `null` on timeout, signal, or any other error.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

### 1. Machine Try and name-guard suites

`bash machine/test/run.sh machine/test/try.test.js && bash machine/test/run.sh machine/test/name-guard.test.js`

```text
ℹ tests 105
ℹ suites 0
ℹ pass 105
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 32896.367683
✔ detector recognizes name checks across lines (5.198093ms)
✔ tool names do not dispatch outside connectors (223.815986ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 278.044248
```

### 2. Hub Try route suite

`node --test viewer/test/app-try.test.js`

```text
✔ app try routes proxy status and writes, enrich active title, and block the hub checkout
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
```

### 3. Browser UI suite (Chromium + Firefox)

`npm --prefix viewer run test:browser -- test/app-try.spec.js`

```text
52 passed (Chromium and Firefox)
```

### 4. Documentation `Source:` references and README links

```text
Checked 891 Source refs and 107 README links; errors=0
```

### 5. Pre-push full run (`bash test-support/full-run.sh /tmp/wc-5003435ae4fd-fullrun`)

`summary.txt`:

```text
commit a7ef1bc3d1a34772cec8010fb4a9ad24436d44de
suite viewer-browser exit 1 seconds 716
suite viewer-node exit 0 seconds 147
suite machine exit 0 seconds 193
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 19
suite install exit 0 seconds 47
suite sudo-helper exit 0 seconds 9
```

**`viewer-browser` failures confirmed already on `origin/main` (comparison commit `36d36010fa707ba6c8a6d412af6474cf1663c595`)** — re-ran all failed tests on both `HEAD` (`a7ef1bc3d`) and comparison commit `36d36010fa707ba6c8a6d412af6474cf1663c595`:
- `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls` — same error (`Test timeout of 30000ms exceeded`, `page.unrouteAll`) at `36d36010fa`.
- `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show` — same error (`locator.click: Test timeout of 30000ms exceeded`, `group-toggle` intercepts pointer events) at `36d36010fa`.
- `[chromium] › test/app-threads.spec.js:959:5 › phone › S4: a double tap sends one press, and a card answered elsewhere shows answered with no error` — same error (`Expected pattern: /You picked Not quite/, Received string: " Answered"`) at `36d36010fa`.
- `[chromium]` and `[firefox]` (1280px and 390px, 4 tests) `test/background-rendering.spec.js:285:3 › Features groups Needs you and the stages into two panels` — same error (`Expected: 8, Received: 9` for `.v-group`) at `36d36010fa`.
- `[chromium] › test/app-spot-comment.spec.js:339:1 › the picture page sends the same format and shows Sent to the thread` — transient flake under full-run load; passed cleanly on immediate re-run on `HEAD` in both Chromium (`753ms`) and Firefox (`1.6s`) (`picture.js` is untouched by this branch).

## Known gaps / residual risks

- All 8 accepted risks in `PLAN.md` (D14, D15, D18, D19, D1 clear-window race, leg-2 branch-tip submodule TOCTOU race, manual `git checkout` during Finish leg-2 submodule diff, and force-resetting/rebasing `point.branch` while detached in a trial) remain accepted by design.
- In `machine/test/try.test.js`, the moved-branch submodule recovery test stubs `gitlinkChanged` to return `true` (while `performBack` and `gitlinkChanged` itself have live gitlink tests in the same file).

## Remediation rounds

(None yet.)
