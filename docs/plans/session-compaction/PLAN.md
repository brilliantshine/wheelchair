---
slug: session-compaction
status: planning
created: 2026-11-30
---

# Session compaction settings

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Overlap with e2552a8c5239 (Auto-update setting): both threads touch Settings and machine/service.js
- **Context:** `Auto-update setting` (`e2552a8c5239`, currently planning) is adding its own `auto_update` preference fields, update routes, an Updates section in Settings, and `machine/service.js` hooks. It is not refactoring shared Settings infrastructure or touching `connectors/`. Both threads edit `viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/pages/settings.js`, and `machine/service.js` for independent features.
- **Options:** Keep the plan as it is (separate fields/sections; normal merge), or change this plan (e.g., leave Settings UI out of this plan for a follow-up).
- **Recommendation:** Keep the plan as it is — the two features touch separate fields and sections.

### Q1: How should compaction limits be configured in Settings?
- **Context:** The three tools have very different context cliffs and defaults: Gemini has a 200k long-context cliff (native compaction waits until ~510k), Codex has a 272k cap (native compaction at ~245k), and Claude has flat pricing up to 1M (native compaction at ~967k).
- **Options:**
  1. Per-tool token limit (with sensible defaults: Gemini 160k, Claude off/auto, Codex off/auto) — each tool can be set to a token cap or left on its tool default.
  2. One shared token limit (e.g. 160k) applied across all three tools, with a single on/off toggle.
  3. Per-tool token limit, all enabled by default (e.g. Gemini 160k, Claude 200k, Codex 180k).
- **Recommendation:** Option 1 (per-tool limits, with Gemini defaulting to 160k and Claude/Codex defaulting to tool default until you set a cap).

### Q2: Which agent roles should use the compaction limit?
- **Context:** Long-lived sessions (`lead`, `sub-lead`, `project-lead`, `assistant`) stay alive for hours and cross 200k routinely. Short-lived sessions (`worker`, `reviewer`, `verifier`, `mapper`, `designer`) finish a single task and exit, though heavy ones can occasionally grow large too.
- **Options:**
  1. All sessions on that tool (every role launched with that provider gets the configured limit).
  2. Long-lived roles only (`lead`, `sub-lead`, `project-lead`, `assistant`); short-lived workers/reviewers/verifiers stay on tool defaults.
- **Recommendation:** Option 1 (all sessions on that tool) — simpler, predictable, and protects against runaway worker/verifier context too.

### Q3: Should compaction stay silent in the background, or also have a manual button?
- **Context:** Auto-compaction runs between turns when a session is idle above the cap. It doesn't need to post chat cards, since thread chat stays focused on user decisions.
- **Options:**
  1. Silent in the background (configured in Settings only; no extra thread clutter).
  2. Silent auto-compaction plus a manual "Compact" action on the Agents screen for live sessions.
- **Recommendation:** Option 1 (silent in the background) to keep the scope clean and focused on preventing quota burn automatically.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | 2026-11-30 | Verify live `agy` `/compact` behavior (whether it fires the Stop hook, how `transcript.jsonl` records compaction, and how completion is detected cleanly). | no | open |
| W2 | 2026-11-30 | Confirm exact launch wiring for Claude (`--autocompact <tokens>`) and Codex (`-c model_auto_compact_token_limit=<tokens>`) in `connectors/{claude,codex}/machine.js`, including minimum token bounds (Claude requires >=100k). | no | open |
| W3 | 2026-11-30 | Check `Auto-update setting` (`e2552a8c5239`) lead's reply on whether it touches shared Settings infrastructure. | no | promoted to Open Question (Overlap with e2552a8c5239) |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Skip designer mockups for Settings compaction controls. | The controls reuse existing Settings page category and input styling; no new screen or visual layout is introduced. | defaulted |
| D2 | Trigger Antigravity Gemini compaction only between turns when the session is idle and unheld, before delivering the next queued message, with a per-session cooldown/loop guard if context does not shrink below the threshold. | Avoids interrupting active tool loops, racing with incoming messages, or infinite compact loops. | defaulted |
| D3 | Pass a short preservation hint to Antigravity `/compact` (keep open card IDs, plan status, active branch/task state, and role prompt path) so compacted sessions keep thread state and re-read their role prompt if needed. | Preserves wheelchair coordination state across compaction without modifying role prompt files. | defaulted |

## Spec

*(Grows as decisions land.)*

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

- 2026-11-30: Created `PLAN.md` after `IDEA.md` confirmed (`4ed16e2a`). Messaged `wc-e2552a8c5239-lead` (`Auto-update setting`) to check Settings overlap.
