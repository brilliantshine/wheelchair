---
slug: full-run-time-limits
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-21
---

# Make the full test run finish in time

**Idea:** `IDEA.md`. **Map:** `MAP.md`.

## Open Questions

### Q1: Should the browser suite keep running beside the other suites?
- **Context:** `full-run.sh` runs `viewer-browser` in the background for the whole run while
  `viewer-node`, `machine` and the rest run one after another. Without it beside them,
  viewer-node took 761 s and machine 885 s; with it, both hit their limits. Limits are per
  suite, not for the whole run. Browser took 2720–3361 s side by side with 3–4 workers.
- **Options:** (A) keep side by side, but give the browser fewer workers while the Node
  suites run; (B) run the browser suite after the others, alone with its full worker
  count; (C) keep it as is and only make tests cheaper.
- **Recommendation:** B. Each suite's time stops depending on what runs beside it, and the
  load-only failures mostly go away. The whole run likely gets somewhat longer (estimate,
  not measured).

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode two-part, chosen before PLAN.md existed. | Another thread is blocked; get the run finishing first, harden after. | user |
| 2 | "Enough room" means each suite finishes in at most 75% of its limit when run in a full run on a 12-core machine. | Gives a few weeks of test growth before the limit bites again; matches IDEA's headroom wish. | defaulted |
| 3 | Split `viewer/test/app-hub.test.js` (222 serial tests) and `viewer/test/project-lead.test.js` (119) into several files by section, moving their local helpers to a shared helper. | They are the last files still running when viewer-node times out; Node runs files in parallel but tests inside a file one at a time. No test is removed or changed in what it checks. | defaulted |
| 4 | Measure and cut the per-process overhead `test-support/detached-preload.js` adds (20 ms poll gate, anchor shell) without weakening its orphan cleanup guarantees. | machine jumped 205 s → 698–905 s the day it was introduced (MAP.md). | defaulted |
| 5 | Load-only failures are fixed by the `load-flaky-tests` rules: event waits and wider good/bad gaps, never looser assertions, never re-runs. | Earlier plan's settled rules; IDEA asks these stop failing. | defaulted |

## Spec

(Grows as decisions land.)

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
