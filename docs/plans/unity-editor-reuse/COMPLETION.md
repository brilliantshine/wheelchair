---
slug: unity-editor-reuse
date: 2026-12-24
implemented-by: standard (gpt-6.1-terra) for T1 to T5, heavy (gpt-6.2-sol) for T6; sub-lead claude-opus-5-6 for small fixes
verified-by:
  - round: 1
    lane: gemini-4-neon
    checks: gpt-6.1-terra, gpt-6.2-sol
  - round: 2
    lane: gemini-4-neon
    checks: gpt-6.1-terra, claude-opus-5-6
---

# Completion Report — Reuse the open Unity editor

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

Tests named without a file are in `machine/test/win-service.test.js`.

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| `win editor`, `--status`, `--close`, `--for-worker`, `--prepare-merge` | this run | `machine/lib/win-args.js:12`, `machine/lib/win.js:218`, `viewer/app/wc.js:448` | win-args and wc-win tests |
| Match by parsed project path, PID and creation time; fail closed on doubt | this run | `machine/lib/win-unity.js:5`, `:27`, `:35`, `:62` | win-apps tests on discovery, identity and vanished processes; "external editor and batch job are copy scoped and scan errors stay local" |
| One launch per copy, intent saved before spawning, interrupted starts reconciled | this run | `machine/lib/win.js:199`, `machine/lib/win-apps.js:383` | "concurrent editor and direct start share one launch", "unresolved launch intent remains blocked after restart"; live slow-startup |
| Direct interactive Unity starts use the same guard; batch unchanged | this run | `machine/lib/win.js:785` | "concurrent editor and direct start share one launch", "relative project path is guarded and launched as an absolute copy path" |
| Different copies get different editors | this run | `machine/lib/win.js:218` | "different copies launch different editors" |
| Agent guidance: check first, wait, ten-minute rule by role, batch permission | this run | `machine/lib/win-prompt.js:5`, `protocol/app/worker.md:75`, `protocol/app/verifier.md` | `machine/test/win-launch.test.js`; "ten-minute status does not relaunch" |
| Sandboxed worker handoff to its starter | this run | `machine/lib/win.js:757`, `protocol/app/sub-lead.md:223` | "worker handoff requires a synced copy and launches and closes that copy", "sandboxed preparation requires owner close and reconciles saved edits" |
| Editor survives session end, sweeps and service restart | this run | `machine/lib/win-apps.js:248`, `:260`, `:505` | "stop, sweep and restart preserve the editor"; live shared and restart |
| Normal quit only, no repeated prompt, never forced | this run | `machine/lib/win-apps.js:416`, `machine/lib/win-unity.js:74` | "quit intent survives an uncertain request and prevents a second prompt" (win-apps); live dirty-quit and cancel |
| Checks before archive, verifier, planning and worker removal; final sync; retry | this run | `machine/lib/win.js:510`, `machine/service.js:1390`, `:1399`, `:1700`, `:5960`, `:7285`, `machine/lib/comparison-cleanup.js:93` | the ten retirement tests from "archive retirement keeps an open Unity checkout" to "worker checkout removal records success"; live dirty-quit and worker-merge |
| Ready record and merge check, including native merges | this run | `machine/lib/win.js:439`, `:467`, `machine/service.js:7328`, `machine/lib/native/integration.js:87` | the eight merge tests from "sandboxed preparation" to "native merge-worker"; live worker-merge |
| Guide, index, API and routers | this run | `docs/guide/machines.md:35`, `docs/guide/README.md:200`, `machine/API.md`, `machine/AGENTS.md` | read by the sub-lead |

## Deviations from plan

- `win stop` without an id leaves the shared editor open. Closing it takes the editor's id or `win editor --close`.
- Retirement and preparation wait at most 10 seconds for Unity to exit, then report blocked and can be retried. Real exits took 2 to 4 seconds.
- A new test helper and suite, `machine/test/windows-live-scenarios.js` and `.test.js`, hold the live scenarios and their simulated check.

## Routers

`machine/AGENTS.md`: `lib/win.js` now names merge readiness and retirement gates; the live check row names the scenarios. No ownership moved between directories.

## Validation evidence

On 7f6668ea2:

```text
node --test win-launch, win-args, win-service (Spec command)                     exit 0  pass 45  fail 0
npm --prefix viewer test -- test/wc-win.test.js (Spec command)                   exit 0  pass 15  fail 0
node --test win, win-apps, windows-live-scenarios, planning-sub-lead,
  comparison-worker-cleanup, service-confirmed-archive                           exit 0  pass 96  fail 0
```

On the T4 branch tip e51956829: service.test.js 167 pass, native-runner.test.js 96 pass.

### Check Once Built, on real Unity

Windows Unity 6000.5.0f1, disposable projects, an isolated service per run on its own port and state folder. No Unity editor was open before the first run. Runs used T6's 08e802d6f, except shared, which needed the fix committed as 7f6668ea2.

| Scenario | Result | Evidence |
|---|---|---|
| Slow startup | ok | cold open 18.6 s, same pid on each repeat, one editor, exit 3.6 s |
| Two sessions, one editor | ok | same pid and creation time for both, before and after the first session stopped |
| Service restart, isolated unit only | ok | same pid and creation time, still owned, reused after the restart |
| Saved scene, normal quit | ok | exit 3.4 s, saved object in the checkout's scene |
| Dirty scene, normal quit | ok | save prompt shown, editor open; archive kept copy and checkout with "Unity is still open. Finish or cancel the save prompt and close Unity by hand", and sent no second request |
| Cancellation | ok | prompt cancelled, change still there, same editor reused, saved, exit 3.3 s |
| Worker edit surviving merge | ok | dirty, merge refused, committed, ready at a7bc87ee, merged, object on the target branch, worker checkout and copy removed |

Earlier failures: shared failed three times before 7f6668ea2 with "fetch failed: other side closed", a fault in the test script.

### Missing live coverage

- The MCP for Unity connection. The last step of the older `classic` check fails on this build: no matching instance, with advice to set the add-on's transport to Stdio. On the code before this build (e94871488) it fails twice at an earlier step, "MCP initialize timed out". It did not work before this change either, but the cause is not shown to be the same. Launch and reuse do not depend on MCP.
- The ten-minute wait, the sandboxed worker handoff, an editor opened outside Wheelchair, a running batch job, and verifier and planning cleanup are covered by simulated tests only.

### Full run and later checks

- Full run on a42448cb7, the commit verification attempt 2 passed. It used the runner's default cache, so suites and files with unchanged inputs reused earlier passes.

```text
commit a42448cb75d44e7835518a2385848c138e7f1518
suite viewer-browser exit 1 seconds 100
suite viewer-node exit 1 seconds 76
suite machine exit 1 seconds 29
suite test-support exit 0 seconds 162
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 0
suite secret-helper exit 0 seconds 0
```

Every failure was also seen on the comparison commit e94871488c4191b202f6f03433b6ba264b5a9a77, with the same test and error:

| Test | Error on both |
|---|---|
| machine private-secret-tools, "sandboxed Codex MCP bridge connects to protected Unix socket fixture for list and call" | same first error line |
| machine folder-tools-launch, "the shared refresh deadline kills a stalled git fetch and launch completes" and "a partial copy never publishes and launch uses the newest complete copy if present" | same first error lines |
| viewer pi-chat-coordinates, "Pi uses recorded visibility..." and "Pi old receipt collisions..." | same first error lines |
| viewer pi-project-lead-delivery, "Pi keeps the recorded publication hash..." and "Pi preserves literal attachment lines..." | same first error lines |
| viewer project-lead, "settings: actual Settings Off response while stop is pending..." | same assertion |
| browser app-thread-search:224, "capped results remain scrollable" | `toHaveCount` on `.thread-search-result`, line 230 |
| browser app-project-board:416, "stale board refresh cannot clobber concurrent lane saves" (intermittent) | `toHaveCount` on `.board-card`, line 425 |

- Focused checks on a later commit: none. Only plan records changed after a42448cb7.

## Known gaps / residual risks

- The `classic` check can leave its MCP helper processes running on Windows for a while after it ends, because stopping the WSL side does not end them at once. The helper code predates this build. One group from a baseline run was still there a minute later and had exited by the next look.
- After someone cancels a save prompt, automatic cleanup does not ask Unity again. The copy is kept until Unity is closed by hand or by an explicit `--close`.

## Remediation rounds

### Remediation 1

The full run on a43bc91ea found two tests in `machine/test/connectors-char.test.js` that this build had made outdated. Cause: one faked `sync`, while the bridge now reconciles through `syncLocked` under the copy lock, and one expected the old `win start` instruction. Both were updated in e10b35fe3 (`machine/test/connectors-char.test.js:254`, `:318`) with no product change. A counter in `machine/test/win.test.js:158` watched `sync` for the same reason and now watches `syncLocked`; it fails when ordinary merge cleanup is made to sync.

```text
connectors-char 16 pass, win-launch and win-service 43 pass, win 28 pass
```

Other failures in that full run, compared with the code before this build (e94871488):

| Test | On e94871488 |
|---|---|
| viewer pi-chat-coordinates, pi-project-lead-delivery | same tests fail |
| viewer project-lead, "settings: actual Settings Off response..." | same assertion fails |
| machine folder-tools-launch, private-secret-tools | same tests fail |
| machine win-relay-live, "listener passes data" | same Windows socket error, 1 of 6 runs |
| browser app-thread-search:224 | same test fails |
| browser app-project-board:416 | fails intermittently (1 of 4 runs of both files), at line 425; the full run stopped at line 423, which has not been seen on e94871488 |
