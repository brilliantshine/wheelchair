---
slug: lead-silent-stops
date: 2026-12-05
implemented-by: "Gemini gemini-4-hydrogen Standard (T1 and T3 high effort, T2 medium)"
verified-by:
  - round: 1
    lane: GPT gpt-6.2-sol
    checks: Gemini implementation lanes
---

# Completion Report — Trace delayed turn-end notifications

## Spec coverage

| Spec item | Origin | Implemented at | Validated by |
|-----------|--------|----------------|--------------|
| Codex agent-turn-complete and Claude Stop and StopFailure for managed lead and child sessions, including workflow input | this run | `connectors/codex/manifest.js:152`, `connectors/claude/manifest.js:144`, `machine/lib/hook-post.js:11` | `machine/test/char-hook.test.js:46`; the manifest selects by native hook label and translated event type for every managed session |
| Capture bridge entry before reading payload, create a trace after translation, carry it over existing live and raw spool paths, and emit the Linux breadcrumb independently | this run | `machine/lib/hook-in.js:2`, `machine/lib/hook-post.js:30`, `machine/lib/hook-post.js:42`, `machine/lib/hook-timing.js:234` | `machine/test/char-hook.test.js:46`, `machine/test/char-hook.test.js:146`, `machine/test/char-hook.test.js:321` |
| Capture authenticated direct receipts before body buffering and raw receipts on pickup in both normal draining and startup replay | this run | `machine/service.js:1555`, `machine/service.js:2058`, `machine/service.js:2084`, `machine/service.js:3098` | `machine/test/service.test.js:2302`, `machine/test/service.test.js:2383`, `machine/test/service.test.js:2407`, `machine/test/service.test.js:2473` |
| Retain each prepared delivery's receipt and existing delivery identity. Explain first observed and first direct contact, exact applied delivery, and carried evidence | this run | `machine/service.js:1561`, `machine/service.js:2066`, `machine/service.js:2160`, `machine/API.md:178`, `viewer/app/API.md:277` | `machine/test/service.test.js:2407`, `machine/test/service.test.js:2473`, `viewer/test/app-hub.test.js:3133` |
| Capture hub application after accepted state is saved and before a queued submit. Preserve existing stale and duplicate checks | this run | `viewer/app/sessions.js:35`, `viewer/app/sessions.js:819`, `viewer/app/sessions.js:960` | `viewer/test/app-hub.test.js:2920`, `viewer/test/app-hub.test.js:3078`, `viewer/test/app-hub.test.js:3133` |
| Validate correlation metadata, omit invalid optional IDs, and keep native IDs out of lifecycle decisions and contents out of timing logs | this run | `machine/lib/hook-timing.js:68`, `machine/lib/hook-timing.js:109`, `machine/service.js:2088`, `viewer/app/sessions.js:35` | `machine/test/char-hook.test.js:170`, `machine/test/service.test.js:2617`, `viewer/test/app-hub.test.js:2863`, `viewer/test/app-hub.test.js:3133` |
| Document the exact, read-only Codex completion lookup, existing logs, clock limits, and processing covered by the carried interval | this run | `machine/API.md:154`, `machine/API.md:178`, `machine/API.md:187`, `viewer/app/API.md:277` | `machine/test/hook-timing-lookup.test.js:53`, `machine/test/hook-timing-lookup.test.js:133`; synthetic wrong thread, wrong turn, date, malformed input, and ambiguous completion fixtures |
| Emit bounded, deferred diagnostics with existing log retention. Exercise live and offline delivery while the independent logger blocks and queue release under sink stall or failure | this run | `machine/lib/hook-timing.js:142`, `machine/lib/hook-timing.js:159`, `machine/lib/hook-timing.js:234`, `viewer/app/sessions.js:962` | `machine/test/char-hook.test.js:272`, `machine/test/char-hook.test.js:321`, `machine/test/service.test.js:2540`, `viewer/test/app-hub.test.js:2920` |

## Deviations from plan

None.

## Routers

`machine/AGENTS.md:68` locates the shared timing helper. `connectors/README.md:170` documents the optional manifest field for translated hook eligibility. Existing guide source references were remapped to their corresponding lines after the production insertions.

## Validation evidence

Sub-lead acceptance used synthetic fixtures in isolated checkouts and app servers. The running machine and hub services were outside the verification environment.

```text
$ node --test machine/test/char-hook.test.js machine/test/service.test.js machine/test/name-guard.test.js machine/test/connectors-contract.test.js
# tests 167
# pass 167
# fail 0
tests=0 registry=0

$ node --test machine/test/char-hook.test.js
# tests 7
# pass 7
# fail 0

$ node --test viewer/test/app-hub.test.js viewer/test/app-chat.test.js
# tests 186
# pass 186
# fail 0
Viewer acceptance exit 0

$ node --test machine/test/name-guard.test.js
# tests 2
# pass 2
# fail 0

$ node --test machine/test/hook-timing-lookup.test.js
# tests 5
# pass 5
# fail 0
```

The seven bridge tests were repeated on the worker's final fixed-watchdog commit after the 167-test machine and connector check. The viewer command ran in an isolated checkout containing both the shared timing implementation and hub changes. See the [machine](reports/T1.md), [hub](reports/T2.md), and [lookup](reports/T3.md) reports for the named fixtures and worker evidence.

## Known gaps / residual risks

Best-effort breadcrumbs can be dropped. A raw-only receipt leaves first contact uncertain. Wall-clock comparisons across hosts depend on clock synchronization. The independent host breadcrumb is implemented for Linux. Tests used synthetic provider payloads and a blocked logger shim.

## Remediation rounds

None.

## Independent verification

Attempt 1 passed on `7d949a817169b015bd08267edaf708bc94e6de37`. The comparison commit and picker base were `d45cc66871ec94b053162e92393ee6fd147ac624`. The picker selected whole suites for the full run.

| Check on the verified commit | Outcome |
|------------------------------|---------|
| `node --test machine/test/char-hook.test.js machine/test/service.test.js machine/test/name-guard.test.js` | Exit 0, 160 passed |
| `node --test viewer/test/app-hub.test.js viewer/test/app-chat.test.js` | Exit 0, 186 passed |
| `node --test machine/test/hook-timing-lookup.test.js` | Exit 0, 5 passed |
| `node connectors/export.js --check` | Exit 0 |
| Isolated Claude and Codex workflow and log descriptor probes | Both exit 0 |

The workflow probe exercised lead and worker turns. Losing the worker's live HTTP reply led to raw replay with the same trace UUID and distinct delivery IDs. Each applied record carried the receipt for its own delivery. The descriptor probe exercised a blocked output while other filesystem operations progressed and an invalid descriptor whose write was dropped. The verbatim Codex lookup printed only the matching timestamp and IDs. Accepted risks recorded during verification: 0.

The initial independent test run invoked the host's logger with synthetic identifiers, then repeated the tests with a logger shim. The full run also used a local logger shim. Verification used Linux fixtures and isolated app servers.

## Full-suite evidence

```text
commit 7d949a817169b015bd08267edaf708bc94e6de37
suite viewer-browser exit 1 seconds 792
suite viewer-node exit 1 seconds 200
suite machine exit 0 seconds 193
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 8
```

The full-run command exited 1. Six suites exited 0, and all eight failing cases in the two viewer suites reproduced with the same errors in an isolated checkout at `d45cc66871ec94b053162e92393ee6fd147ac624`. The full verification gate accepts those confirmed baseline failures.

| Baseline test | Reproduced result |
|--------------|-------------------|
| `viewer/test/app-snapshot.test.js:76` | The captured thread-list snapshot omits `board_lane` and `show_in_threads`. The complete assertion failure matched. |
| `viewer/test/app-asides.spec.js:51` (Chromium) | 30-second timeout and `page.unrouteAll: Target page, context or browser has been closed`. |
| `viewer/test/app-hidden-tabs.spec.js:79` (Chromium) | 30-second timeout clicking the aside row. |
| `viewer/test/app-threads.spec.js:973` (Chromium phone) | Expected `You picked Not quite`, received `Answered`. |
| `viewer/test/background-rendering.spec.js:285` (Chromium and Firefox, both widths) | Expected 8 project groups, received 9 in all four cases. |

The baseline Node comparison ran `node --test viewer/test/app-snapshot.test.js`. The browser comparison ran `npm --prefix viewer run test:browser -- test/app-asides.spec.js:51 test/app-hidden-tabs.spec.js:79 test/app-threads.spec.js:973 test/background-rendering.spec.js:285` on both commits, with seven identical failures and three passes each time. The full browser suite reported 2,559 passed and 47 skipped alongside those seven failures.
