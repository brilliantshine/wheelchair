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

### Q1: What happens when no Apple Silicon Mac is free?
- **Context:** awaiting runner research (supported Intel labels and their retirement dates,
  Apple Silicon labels, whether a later job can react to an earlier job's acquisition
  cancel). A cancelled check fails Wheelchair readiness, so any design where an Apple
  Silicon job can still end `cancelled` keeps the PR not-ready.
- **Options:** to be filled after research.
- **Recommendation:** pending.

### Q2: Does a PR count as ready on the Linux check alone, or wait for the Mac too?
- **Context:** depends on Q1.
- **Options:** pending.
- **Recommendation:** pending.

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
