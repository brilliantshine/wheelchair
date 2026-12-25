---
slug: readable-branch-names
status: planning
created: 2026-12-24
---

# Readable branch names

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves.

## Open Questions

### Q1: Where does the readable name come from, and when is it fixed?
- **Context:** the branch and worktree exist before the lead's first turn. At that point the
  title is only the first line of the first message, cut to 60 characters.
- **Options:** (a) rename the local branch once when the lead posts its first `title` card,
  before any push; (b) use the title at creation and never rename.
- **Recommendation:** (a), better names. It needs one safe rename owner in the machine service.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| 1 | MAP.md Not checked | Trace each unchecked area the Spec relies on: git wrapper refspec checks, aside-turn path parser, archive cleanup, manual rename route, prewarmed starts | no | |
| 2 | Hub and machine versions can differ | An older machine accepts only `wc/<id>`; decide when readable names may be used | no | |
| 3 | `wc/x` and `wc/x/y` cannot coexist in Git | The readable part must never equal a 12-character hex ID | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough | Collin picked it | user |
| 2 | Existing threads keep their branches; a pushed branch is never renamed | Confirmed with IDEA.md | user |
| 3 | No mockups | No screen changes; only the text of the name differs | defaulted |
| 4 | Worktree folders keep their ID-only path | Folder paths are parsed and recorded in many places and are not the branch name Collin asked about | defaulted |

## Spec

Pending Q1.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

None.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
