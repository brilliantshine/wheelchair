---
slug: fewer-full-test-runs
status: planning
created: 2026-11-28
---

# Fewer full test runs during verification

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: When should the full test suite (`full-run.sh`) start during full verification?
- **Context:** Today (`protocol/app/sub-lead.md:281-283`, `protocol/app/lead.md:125-145`), `full-run.sh` starts in the background at the same time as the verifier(s) on every verification attempt—including Attempt 1, every remediation commit, every small/after-done fix, and every PR repair. If verifiers find gaps, that full run is wasted (stopped and restarted on the next commit), and meanwhile verifiers and `full-run.sh` compete for CPU/memory on the same machine.
- **Options:**
  - A. **After verifiers pass (everywhere):** In planned builds, small fixes, after-done fixes, and PR repairs, run verifiers first with targeted tests; start `full-run.sh` only once verifiers pass on the commit, right before finishing/pushing.
  - B. **Parallel on Attempt 1, wait on retries:** Start `full-run.sh` alongside verifiers on the first pass (so clean passes overlap), and only defer `full-run.sh` until verifiers pass on remediation/retry commits.
  - C. **Wait on builds, keep parallel on small fixes & PR repairs:** Defer `full-run.sh` until verifiers pass for planned builds, while small fixes and PR repairs keep starting `full-run.sh` alongside the verifier.
- **Recommendation:** A — removes wasted full runs on failed passes everywhere and eliminates concurrent overlap between verifiers and `full-run.sh` on the same commit with one consistent rule.

### Q2: How should verifiers handle picked tests and Spec commands relative to the full run?
- **Context:** Today (`protocol/app/verifier.md:44-54`), verifiers run all Spec validation commands plus picked individual test files, and skip whole suites selected by the picker because `full-run.sh` covers them. Depending on Q1, we need to decide whether verifiers still run targeted picked tests + Spec commands (fast feedback before `full-run.sh`) or avoid running tests that an already-running `full-run.sh` covers.
- **Options:** Depends on Q1; will be refined once Q1 is settled.
- **Recommendation:** Keep verifiers running targeted Spec + individual picked tests (skipping whole suites), which gives fast feedback before `full-run.sh` starts if Q1=A.

### Q3: Should routine threads change their default verification level (`full` vs `quick`)?
- **Context:** Today (`viewer/app/settings.js:57-67`), `full` is the implicit default for every project unless changed on the Projects page (where per-project defaults of `full`, `quick`, or `skip` already exist).
- **Options:**
  - A. Keep `full` as the global default (use the existing per-project setting to opt a project into `quick`).
  - B. Change the global default for all projects to `quick` (projects opt into `full`).
  - C. Keep `full` for planned features, but default small fixes (no plan) to `quick`.
- **Recommendation:** A or C depending on Collin's workflow preference.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | 2026-11-28 | Check whether a full-run failure after verifiers pass requires re-running verifiers on the fix commit, or only targeted checks + full run. | No | Pending Q1 |
| 2 | 2026-11-28 | Check whether PR conflict merges with no conflicts (clean merge of default branch) still need a verifier + full run or just the existing rule. | No | Pending Q1 |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip UI mockups unless Q3 introduces a non-trivial visible UI change. | This feature primarily changes workflow protocol rules; any verification-level default tweak in existing settings is trivial. | defaulted |

## Spec

*(To be filled as decisions land.)*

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
