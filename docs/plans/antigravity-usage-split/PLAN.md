---
slug: antigravity-usage-split
status: planning
created: 2026-12-09
---

# Split Antigravity model usage

**Idea:** `IDEA.md`

## Open Questions

None yet.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | The Models and Usage entries share one Antigravity installation and account. | Identify how model choice and usage can stay separate across launches, retries, and existing settings while sharing the Google sign-in. | Scope confirmed | Pending design draft |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough planning. | Cover the full split and carryover of existing settings. | user |
| D2 | Reuse the existing Models and Usage row layouts. Skip mockups. | The visible change adds an entry using controls and usage windows the pages already display. | defaulted |
| D3 | Both entries use the existing Antigravity sign-in. | Both model groups are served by the same CLI and the same Google account. | defaulted |

## Spec

- Show **Antigravity (Gemini)** and **Antigravity (third party)** using the existing Models and Usage layouts. Limit each entry to its matching model family. Keep the Gemini entry's current behavior and keep the Antigravity entries distinct from standalone Claude and GPT.
- A local, signed-in `agy -p /usage --output-format json` probe on 2026-12-09 confirmed `Gemini Models` with `gemini-weekly` and `gemini-5h`, and `Claude and GPT models` with `3p-weekly` and `3p-5h`. The window values are `weekly` and `5h`. Remaining fractions are numeric. The third-party reset times in this response were null. The implementation must keep the usage percentages when no reset time is available.
- Update the matching user guide entries and index under `docs/guide/`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
