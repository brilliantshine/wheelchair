---
slug: split-machine-service
status: planning
created: 2026-12-28
---

# Split up the program that runs agents on each machine

**Idea:** `IDEA.md` — what this is for and why. Goal and Constraints live there.

## Open Questions

### Q1: How do the moved pieces share the service's state?
- **Context:** 275 methods share about 157 fields. The direct calls between candidate groups form
  one cycle. Tests build objects with `Object.create(MachineService.prototype)` and replace methods
  on instances. `emitEvent` is compared with its prototype version.
- **Options:** (a) method files installed on `MachineService.prototype`, so `this` and every name
  stay the same; (b) separate objects that own their state and are called through the service;
  (c) a mix, with stateless code moved out as plain functions.
- **Recommendation:** being compared in a planning assignment.

### Q2: One pull request or several?
- **Context:** IDEA.md asks for a report to the package lead if one is too big to review safely.
  The file sees constant changes, so a long build also risks conflicts with main.
- **Options:** one pull request of pure moves plus separate commits for broken-up functions; or a
  divided roadmap.
- **Recommendation:** one, if moved code can be proven unchanged by a script.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Open PR #437 adds 62 lines to `machine/service.js` | How the build takes in changes that land on main while code is moving | yes | |
| W2 | `test-map.json` names `machine/service.js` in six entries | New files must select at least the tests the old path selected | no | |
| W3 | `docs/guide/` cites line numbers in `machine/service.js` | Every such reference must be updated | no | |
| W4 | MAP.md's Not checked list | Each item the Spec relies on is traced or the dependency removed | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Collin's choice | user |
| D2 | Bugs found while moving code are noted, not fixed here | Keeps any breakage traceable to the move; confirmed with IDEA.md | user |

## Spec

Owners: to be settled with Q1.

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
