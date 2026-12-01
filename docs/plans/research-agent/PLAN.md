---
slug: research-agent
status: planning
created: 2026-12-01
---

# Dedicated research agent

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: Should the research agent have access to project tools?
- **Context:** Today, project tools (`shared_tools_repo` and project MCP/tools) are passed to lead, sub-lead, worker, and verifier, but not to mapper, reviewer, or designer.
- **Options:**
  - `with-tools`: Yes, give it project tools — it can use configured project/shared tools (such as web, doc, or API lookup tools) alongside reading the codebase.
  - `codebase-only`: No, codebase and built-in CLI capabilities only — keeps it without project API keys or custom tools.
- **Recommendation:** `with-tools` — broader research often needs project-configured lookup tools, and project tools are already opt-in per project.

### Q3: What should the default model tier and provider order be in Settings → Models?
- **Context:** Roles in Settings → Models have a default tier (`Light`, `Standard`, `Heavy`, `Critical`) and provider order (`Lead order` or `Worker order`), all changeable by the user.
- **Options:**
  - `light-worker`: Light tier, Worker provider order — fast and cheap by default, keeping research off the lead's capacity.
  - `standard-worker`: Standard tier, Worker provider order — stronger reasoning by default, still off the lead's capacity.
  - `light-lead`: Light tier, Lead provider order — fast and cheap, preferring the lead's provider first.
- **Recommendation:** `light-worker` — matches the goal of a lighter, faster model while saving lead capacity.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Skip mockups (no designer session). | UI changes are single rows/checkboxes/options added to existing Settings lists and Agents badges, with no new screens or layouts. | defaulted |
| 2 | Role identifier is `researcher`; UI label in Settings → Models is **Research**; Agents abbreviation is `Res`; thread lesson plural is `researchers`. | Matches existing noun pattern (`reviewer`, `verifier`, `mapper`, `designer`, `worker`) and short Settings labels (**Code mapping**, **Mockups**, **Checker**). | defaulted |
| 3 | Research agent reports via its final assistant message (transcript-based delivery, like reviewer and verifier) rather than `card.js result`. | Lighter models are more reliable when their final response is the report itself, without needing to format JSON and invoke `card.js`; also keeps the role strictly read-only. | defaulted |
| 4 | Research agent runs in the thread's worktree as read-only (no code edits, no git writes, Codex sandbox forced to `read-only` like reviewer), and multiple researchers may run in parallel per thread. | Matches IDEA.md's non-goal against code edits/commits while letting a starter fan out independent research questions. | defaulted |
| 5 | Include `researcher` in `ROLES` (behavior templates, lessons with `lead` as saver), `held_back` (default `true`, with saved-settings migration like `designer`), and quiet tracking. | Keeps the new role consistent with every other configured role in Settings and usage balancing. | defaulted |
| 6 | Both thread leads and build sub-leads can start and stop `researcher` sessions. | Both roles run into broader research questions during planning, triage, and builds. | user |

## Spec

(In progress — remaining Open Questions: Q2, Q3.)

- **Role & callers:** New role `researcher` (Settings → Models label **Research**, Agents abbreviation `Res`, lesson plural `researchers`). Both `lead` and `sub-lead` may start and stop `researcher` sessions via `wc.js session start --role researcher --tier top --brief-file <path> --attempt <id> --title "<title>"`. Multiple `researcher` sessions may run in parallel per thread.
- **Workspace & reporting:** Runs in the thread's worktree as read-only (no edits, no git writes, Codex sandbox forced to `read-only`). Reports via its final assistant message (transcript-based delivery to the starter, like `reviewer` and `verifier`); starter stops it once its `result` arrives.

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

- 2026-12-01: Created PLAN.md after IDEA.md confirmation and MAP.md completion.
