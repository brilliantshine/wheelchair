---
slug: faster-local-tests
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-28
---

# Faster local test runs across multiple threads

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: How should concurrent full runs on the same machine be coordinated?
- **Context:** Today `test-support/full-run.sh` starts `viewer-browser` (up to 8 workers) alongside uncapped `node --test` (default 15 workers on a 16-core machine). When 2+ threads verify at once, they pile 40+ processes onto 16 cores and crawl.
- **Options:**
  - `queue` — Queue full runs one at a time with a machine-wide lock (automatically released if a run is killed), while capping CPU per run so 3–4 other threads' agents and targeted checks stay responsive.
  - `split` — Allow up to 2 full runs side by side by splitting both browser workers and `node --test` concurrency across active runs (still queuing a 3rd).
- **Recommendation:** `queue` — One full run at a time with capped CPU finishes predictably without thrashing or load-induced flakes, and leaves steady headroom for 3–4 other threads.

### Overlap with 39c41c57c986 (Rework Features into Projects): edits 9 browser spec files under `viewer/test/`
- **Context:** Active thread `39c41c57c986` ("Rework Features into Projects", currently verifying) edits `app-new-thread.spec.js`, `app-project-tools.spec.js`, `app-settings.spec.js`, `app-ui.spec.js`, `app-verification-options.spec.js`, `app-views.spec.js`, `background-rendering.spec.js`, `firefox-specs.js`, and `theme-rendering.spec.js` (none of `test-support/` or `viewer/test/helpers/`).
- **Options:** Keep the plan as it is (we may merge around those specs if it lands first) or leave those 9 specs out of this plan for now.

### Q2: How should shared browser test servers stay isolated between tests?
- **Context:** 29 of 56 browser spec files spawn a fresh `viewer/server.js` + fake machine in `beforeEach` for every test. `viewer/server.js` holds a lazily initialized `Hub` with in-memory caches, timers, and on-disk state (`MAP.md`).
- **Options:**
  - `reset-flag` — Add a test-only `--allow-test-reset` flag to `viewer/server.js` (never enabled in normal use) plus a `reset()` on the fake machine so each spec file boots one server in `beforeAll` and resets it to a clean slate between tests in milliseconds.
  - `no-server-change` — Leave `viewer/server.js` untouched and only share servers in specs that do not mutate global settings/lists (using unique thread IDs per test); specs that touch global state keep restarting per test.
- **Recommendation:** `reset-flag` — Gives full isolation across nearly all 29+ per-test specs without rewriting individual test assertions or risking cross-test leaks.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | 2026-11-28 | Check `viewer/app/hub.js` teardown (`close()`) to confirm all timers, SSE connections, and write queues stop cleanly on reset | no | open |
| W2 | 2026-11-28 | Check how `node --test --test-concurrency` interacts with `machine/test/run.sh`, `viewer/package.json`, and `test-support/pick-tests.js` | no | open |
| W3 | 2026-11-28 | Check overlap with active thread `39c41c57c986` ("Rework Features into Projects", currently verifying) on `viewer/test/` files | no | promoted to Open Question (`Overlap with 39c41c57c986`) |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is `thorough` | Reusing servers and queuing runs across threads can cause sneaky flakiness if isolation or lock-cleanup edge cases are skipped | user |
| D2 | Keep tests local (no GitHub CI offload) and preserve all existing test coverage | User chose local Option 1 + Option 2 and IDEA.md keeps all current checks including Firefox specs | user |

## Spec

*(Grows as decisions land.)*

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-11-28: Created PLAN.md after IDEA.md confirmation and MAP.md completion.
