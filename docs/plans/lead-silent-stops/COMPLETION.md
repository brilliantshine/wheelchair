---
slug: lead-silent-stops
date: 2026-12-05
implemented-by: "Gemini gemini-4-hydrogen Standard (T1 and T3 high effort, T2 medium)"
verified-by: []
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

