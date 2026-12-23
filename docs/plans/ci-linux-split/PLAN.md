---
slug: ci-linux-split
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Fast Linux checks alongside the Mac CI job

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Evidence so far

- Every failed `macOS` workflow run on 2026-12-23 (runs 51355779194, 51338470272,
  51294022643, 51290808744, 51257556347, 51206158473) is the single `macos` job cancelled
  after exactly 15 minutes with zero steps. The job annotation reads "The job was not
  acquired by Runner of type hosted even after multiple attempts", with a notice "Due to
  capacity constraints, jobs targeting macOS arm64 runners may experience longer queue
  times."
- `main` branch protection has no required status checks; GitHub never blocks a merge on
  CI here. Wheelchair's own readiness is the gate.
- Wheelchair readiness (`viewer/app/pr-wait.py:82-87,128-141`, `viewer/app/pr-gate.js:17-38`,
  `viewer/app/auto-merge.js:65-78`) judges every returned check by state only, with no
  expected names or counts. A cancelled check is a failure; a skipped one passes; a queued
  one is pending. So today a runner-acquisition cancel looks like a test failure, and a
  queued Mac check keeps a PR not-ready regardless of a passing Linux check.

## Open Questions

### Q1: Which Macs run on pull requests, and what does a PR wait for?
- **Context:** research (2026-12-23) found GitHub's standard labels: Apple Silicon
  `macos-latest`, `macos-15`, `macos-26`; Intel `macos-15-intel`, `macos-26-intel`
  (retirement dates unconfirmed; GitHub is phasing out Intel). The repo is public, so
  standard runners are free. PR #415's rollup shows the acquisition-cancelled job as
  `macos COMPLETED CANCELLED`, and its run concluded `failure`, so Wheelchair sees it as a
  failed check. Whether a dependent job reliably starts after an acquisition cancel is
  unproven.
- **Options:**
  - A. PRs run Linux + Intel Mac; Apple Silicon runs on each push to `main`. No Wheelchair
    code change. Apple Silicon-only breakage shows after merge, not before. Intel's label
    has a limited life.
  - B. PRs run Linux + Intel Mac + Apple Silicon; Wheelchair readiness learns to treat a
    runner-never-acquired Apple Silicon cancel as "not run" rather than failed. Keeps
    Apple Silicon on PRs when capacity allows; needs a Wheelchair readiness change.
  - C. PRs run Linux + Apple Silicon only, with an automatic rerun when no runner was
    acquired. Keeps the current gap: a PR can wait hours with no Mac result.
- **Recommendation:** A. It removes the stall with no change to Wheelchair's readiness
  rules, and Apple Silicon is still checked on every merge.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | `AGENTS.md:28-29` and `CONTRIBUTING.md:71-73` name the Mac CI job | update wording once the job layout is settled | no | open |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode: thorough | Collin's pick | user |
| D2 | The portable suites keep running on the Mac job under bash 3.2 and BSD tools, and also run on Linux | IDEA.md constraint: macOS portability coverage must not be lost; Linux is the extra fast signal | defaulted |

## Spec

Not yet written.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

None yet.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-23: mapper sessions lacked a session token and could not post results; MAP.md
  commits 5d4e99ca2 and 2aec9b308 were adopted as is.
