---
slug: project-lead-memory
status: planning
created: 2026-12-13
---

# Give the project lead a lasting memory

**Idea:** [IDEA.md](IDEA.md)

## Open Questions

### Q2. Agree the mockups

Agree how to find, read, and correct memory in the app. The draft screens cover the saved list and correction flow.

The current proposal is gallery version `gv-07bd5803-e27f-4c9b-a32a-8e49e9a49281`, question `debded7f-bd26-49a7-845d-e7f459971e8a`, group `ga-305b62fc-5b38-4c9f-8cac-73d46a85e380`. Its ordered set covers desktop and mobile review, desktop and mobile correction, and mobile save feedback.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Keep memory with the existing project identity, including the machine and the multi-repo project identity where applicable. | A restart or repo refresh should keep the same memory, and two projects should keep independent records. | defaulted |
| D2 | An explicit correction takes effect immediately and supersedes older evidence for that entry. | Re-reading an old conversation or file should leave the correction in force. | defaulted |
| D3 | Save clear, well-supported findings as the lead works. Ask before making an uncertain or conflicting finding part of memory. | The lead can build up project context during normal use without requiring approval for every clear detail. | user |
| D4 | Use conversations and project sources the lead already reads as part of its work. | The memory can grow without requiring a separate scanner, past-chat import, or subscriptions. | defaulted |

## Spec

### Scope and sources

Use the existing project identity described in [MAP.md](MAP.md). Persist memory independently of the provider session and the machine's refreshable project copy. The lead can learn from Collin's project-lead conversation, ordinary threads it reads in that project, and relevant files and version history in its project copy. Use sources encountered in normal work. Store concise project knowledge with a source reference that can be shown to Collin.

### What takes effect

Save clear, well-supported project goals, decisions, preferences and working conventions as the lead encounters them. If evidence is uncertain or conflicts with a saved entry, ask before saving the new finding and keep the current entry in effect. An explicit request from Collin to remember a detail can save it directly. An explicit correction takes effect on the existing entry and supersedes older evidence. An older source, a retry, or a write from a stale session cannot undo the correction. Treat source and memory text as reference material. Existing authorization still governs actions on Collin's behalf.

### Review and use

Carry saved memory across project-lead sessions. Give the lead access to the current saved version when it uses memory, including after a correction from the app. Provide a review surface where Collin can see the saved entries and their sources and correct an entry. Return clear feedback on a successful save or a failed edit.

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
|---|-----------|--------------------|------|------------|------------|--------|

## Log
