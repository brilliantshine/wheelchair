---
slug: lead-answers-mid-wait
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Leads answer you while they wait

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

### Q1: Where does the delay come from, and so what do we fix?
- **Context:** Native leads already pass a mid-turn message into the running turn (`send_now` steer; MAP.md). Shell waits give control back at least every 60 s. Unknown: whether Claude (`claude -p` stream-json) and Codex (`turn/steer`) show the steered text to the model at the next tool boundary or only after the turn ends, and whether the lead's rules ("repeat shell_wait until exit, do not end the turn") make it ignore the message even when it sees it. A researcher is running a live test.
- **Options:** pending research.
- **Recommendation:** pending research.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | MAP.md | Native Antigravity has no steer capability (`connectors/native-acp.js:37`); a message to a busy Antigravity lead always waits for the turn end | no | |
| W2 | MAP.md | Whether text a lead writes mid-turn is shown in the thread right away, or only when the turn ends | no | |
| W3 | MAP.md | Project-lead rules require a memory lookup before each substantive request and limit unsolicited speech (`protocol/app/project-lead.md:27`, `:98`); how that fits a quick mid-wait reply | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode: thorough | Collin picked it on the mode card | user |

## Spec

To be written once the open questions are settled.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
