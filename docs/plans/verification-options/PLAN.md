---
slug: verification-options
status: planning
created: 2026-11-28
---

# Shorter or skipped verification

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Q1: How should auto-merge behave when verification is Quick or Skip?
- **Context:** Today, auto-merge only runs after a post-done `check` card arrives with at least one `matched` step and every `done` card has `verified: true`. Both Quick and Skip skip the post-done agent check, and Skip has no verifier at all.
- **Options:**
  - Hold auto-merge for both Quick and Skip (PR stays open for the user to test and merge).
  - Allow auto-merge for Quick (1 verifier passed), hold for Skip.
  - Allow auto-merge for both Quick and Skip once GitHub checks pass.
- **Recommendation:** Hold auto-merge for both Quick and Skip, since the user is opting into testing directly.

### Q2: Where and when can a thread's verification override be set or changed?
- **Context:** Projects will have a default level in Settings. Individual threads can override it.
- **Options:**
  - On New Thread AND in the thread page (changeable before verification runs).
  - On New Thread only (locked once the thread is created).
  - On New Thread + by asking the lead in chat (no thread-page control).
- **Recommendation:** On New Thread and in the thread page before verification runs.

### Q3: Should Quick and Skip apply to small fixes, after-done fixes, and repo full-runs?
- **Context:** Projects like wheelchair have a `Test picker and full run` heading that runs the whole test suite before every push. Small fixes and after-done fixes also run a verifier today.
- **Options:**
  - Apply to all flows (planned builds, small fixes, after-done fixes, PR repairs); both Quick and Skip skip the repo full-run.
  - Apply to all flows, but Quick still runs the repo full-run when opted in.
  - Apply to planned builds only; small fixes and after-done fixes always use Full.
- **Recommendation:** Apply to all flows and skip the repo full-run in Quick and Skip.

### Q4: Amend `CONTRIBUTING.md` for `Skip` mode's `PLAN.md` status transition?
- **Context:** `CONTRIBUTING.md:36-38` states `planning -> ready-for-review -> approved -> implementing -> verifying -> done` ("Do not edit it to skip a stage"). When a planned build runs with verification set to `Skip`, it skips the `verifying` stage (`implementing -> done`). Per `repo-law.md`, changing a rule in `CONTRIBUTING.md` requires the user's explicit agreement and a Spec item editing it.
- **Options:**
  - Update `CONTRIBUTING.md` to document that `Skip` verification transitions `implementing -> done` directly.
  - Keep `CONTRIBUTING.md` unchanged and have `Skip` still pass through `verifying` immediately (no verifier started).
- **Recommendation:** Update `CONTRIBUTING.md` so the documented state machine matches reality cleanly.

### Q5: Agree the mockups
- **Context:** Designer started for Settings (per-project verification defaults), New Thread (per-thread verification override), and Thread page (override control and Quick/Skipped done-card display) at phone and desktop sizes.
- **Options:** Agree the mockups or request revisions.
- **Recommendation:** Review once the designer delivers the mockups.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Internal verification level values are `'full'`, `'quick'`, and `'skip'` (UI labels: `Full`, `Quick`, `Skip`). Absent project default means `'full'`; absent thread override means inherit the project default. | Preserves existing behavior for all existing projects and threads with zero migration. | defaulted |
| D2 | Store per-project verification defaults in hub `settings.json` under `project_verification` (object mapping exact project path to `'quick'` or `'skip'`; `'full'` removes the key). | Matches how `templates[].scope` and `lessons[].project` key projects by exact path in `settings.json`, keeping defaults compact and backward-compatible. | defaulted |
| D3 | Propagate the thread's effective verification level to `lead`, `sub-lead`, and `verifier` sessions via hub `role_layers` and expose it in thread views / `session list`. | Agents need the effective level in their starting instructions and when starting sub-leads or verifiers without guessing. | defaulted |

## Spec

*(In progress — will be fleshed out as Open Questions are settled.)*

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

- 2026-11-28: IDEA.md confirmed (`thorough` mode). Checked `session leads`: only two unrelated unopened Windows-tools stubs; no overlaps. Started designer (`design-1`) alongside Q1.
