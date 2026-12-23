---
slug: lead-answers-mid-wait
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-12-23
---

# Leads answer you while they wait

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Findings (2026-12-23)

1. **Claude sees a steered message at the next tool boundary.** Live run of `claude -p --input-format stream-json` (haiku, three sequential `sleep 15` Bash calls; a second user message written 4 s into the first): the message was replayed right after the first tool result (t=16.1 s), the model wrote "PINEAPPLE" at t=17.8 s, then carried on with calls two and three in the same turn.
2. **The real incident (thread b206865f28a7, PR #414, 2026-12-23 13:23–13:31 UTC).** Transcript `~/.local/state/wheelchair/transcripts/b206865f28a7/wc-b206865f28a7-lead.jsonl`. Each of Collin's three messages reached the lead within 30–60 s, wrapped as "The user sent a new message while you were working: …". Each time the lead ran a quick read-only check (`gh pr view`), posted a `disposition` with `outcome: answered` and a `reply` sentence, **wrote no visible text**, and went straight back to `wheelchair_shell_wait`. The visible answers came only after the turn ended, when the app's follow-through nudge fired (13:31:57, 13:32:35) because the reply sentence was never found in chat.
3. **Why the lead did that.** Its instructions push the visible answer to the end of the turn: the follow-through block says "After posting the card, send that answer in chat", lesson Lb27106 says "make your full answer the final visible text of the turn", and `machine/lib/native/lead.js:3-5` says "repeat shell_wait until exit … do not end the turn while waiting". Nothing tells it to answer before the next tool call.
4. **Codex** steers through app-server `turn/steer` (`connectors/codex/native.js:61`); timing to be confirmed once built.
5. **Antigravity** cannot steer (`connectors/native-acp.js:37`, `:59`); a message to a busy Antigravity lead waits for the turn end.

## Open Questions

### Q2: Rules only, or rules plus an app safety net?
- **Context:** The fix is to tell leads to write the answer as visible text before their next tool call when a message arrives mid-turn. Models mostly follow such rules but not always. The app already notices an "answered" record whose reply sentence never appeared in chat, but only acts at turn end.
- **Options:** (a) rules only; (b) rules plus a mid-turn nudge: if a lead records an answer and makes another tool call without the reply sentence appearing in visible text, the app's tool response tells it right away to write the answer now.
- **Recommendation:** (b). It catches a miss within one tool call instead of many minutes.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | MAP.md | Native Antigravity has no steer capability; a message to a busy Antigravity lead always waits for the turn end | no | Settled: D3 |
| W2 | MAP.md | Whether text a lead writes mid-turn is shown in the thread right away, or only when the turn ends. In the incident, mid-turn text at 13:21:40 ("I'm still waiting on GitHub's Mac test job…") does not appear in Collin's screenshot taken later in that turn | no | |
| W3 | MAP.md | Project-lead rules require a memory lookup before each substantive request and limit unsolicited speech (`protocol/app/project-lead.md:27`, `:98`); how that fits a quick mid-wait reply | no | |
| W4 | Findings 3 | Lead lesson Lb27106 ("final visible text of the turn") conflicts with answering mid-turn; replace it when the rule lands | no | |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode: thorough | Collin picked it on the mode card | user |
| D2 | Q1 settled by evidence: the cause is lead behaviour (answer recorded privately, no visible text before resuming the wait), not delivery. Fix the rules and how mid-turn text reaches the thread | Findings 1–3 | defaulted |
| D3 | Antigravity leads keep waiting for the turn end; no cancel-and-resubmit workaround | It cannot steer, and interrupting would cancel the lead's wait, which IDEA rules out; IDEA allows "as far as each AI allows" | defaulted |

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
