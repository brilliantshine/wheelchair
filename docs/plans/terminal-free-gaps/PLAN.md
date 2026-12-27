---
slug: terminal-free-gaps
status: planning
created: 2026-12-26
---

# Every project can run its agents without terminals

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

## Open Questions

### Q1: One pull request or several?
- **Context:** MAP.md, Focused checks and planning size, puts the whole list at roughly 25 to
  50 production files and says it is too broad for one reviewable pull request. Kimi reports
  and version messages are independent of the rest. What happens when an agent cannot start
  matters mostly once the default changes.
- **Options:** (a) this round does groups, every role and tools, and the next round does Kimi
  reports, too-old messages and what happens when an agent cannot start; (b) all of it now.
- **Recommendation:** (a).

### Q2: What happens when an agent cannot start without a terminal?
- **Context:** IDEA.md says the work must not stop. The earlier design's D6 refused any
  terminal fallback; MAP.md, Launch refusal, retry and transport, shows a terminal fallback
  creates threads holding both kinds and touches restart, succession and queues.
- **Options:** another AI that can start, with a plain message; or the same agent in a terminal.
- **Recommendation:** another AI plus the message. Asked only if Q1 keeps it in this round.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | A lead that saves its first IDEA.md with a plain commit cannot start any helper and gets no hint why (`machine/lib/native/documents.js:185`); it cost this thread two failed mapper starts | A message at that check naming the missing step | no | |
| W2 | A native mapper had no session token, so `wc.js git fetch` failed and it stopped with its map unfinished | Role instructions must match the tools each native profile has (earlier design, section 3) | no | |
| W3 | Kimi and Pi do not load `.mcp.json` in a terminal either (MAP.md, MCP and trust by provider), so IDEA.md's "same tools" does not promise it for them | State the promise per provider in the Spec | no | |
| W4 | Whether a provider loads the user's own MCP servers, or acts without asking permission, is not established from source (MAP.md, Not checked) | Settle for each provider the Spec relies on | no | |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | The plan is thorough (card ef6b2d50-515a-4cd0-113f-2489357f5c38) | Round 3 puts every project on this | user |
| D2 | The idea is confirmed (card e085e9a3-c5a0-33ce-9a78-6ab24b1d0f00) | | user |
| D3 | Terminal-free agents keep the access terminal agents have today; a narrower mode stays narrower. Carried from the earlier design's D2 | Collin chose it when the switch was first planned, and IDEA.md, Constraints, repeats it | user |
| D4 | The live thread fe85c7628f70 (splitting large files) was already asked about in round 1, and the answer was to keep the plan as it is. It has no plan yet, so nothing has changed | An overlap already asked is not asked again | defaulted |

## Spec

Not written yet.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

None yet.

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
