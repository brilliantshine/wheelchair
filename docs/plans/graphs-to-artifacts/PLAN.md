---
slug: graphs-to-artifacts
status: planning
created: 2026-11-28
---

# Rename graphs to artifacts

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: Rename the `diagram` card kind to `artifact`, or keep `diagram` and rename only its `graph` field?
- **Context:** Today a visual output card has `kind: "diagram"` with field `graph` (the file basename) and optional `format` (`graph` | `form` | `html` | `mockup`). `image` cards also carry `mockup: { graph, width, height }`. Renaming `graph` -> `artifact` covers the field; renaming `kind: "diagram"` -> `kind: "artifact"` would also rename the card kind itself (with old `diagram` cards still rendered for compatibility).
- **Options:**
  1. Rename both the card kind (`diagram` -> `artifact`) and the field (`graph` -> `artifact`), keeping old `diagram` cards working.
  2. Keep the `diagram` card kind and rename only the `graph` field (on `diagram` and `image.mockup`) to `artifact`, keeping old `graph` fields working.
- **Recommendation:** Option 1 — if a card can hold a mockup, form, HTML, or graph, calling the card `artifact` matches the rest of the rename cleanly, while keeping old `diagram` cards readable.

### Q2: Keep the internal viewer cache at `~/.cache/agent-graphs` or move it to `~/.cache/agent-artifacts`?
- **Context:** The viewer server and installer store runtime state (`.server`, `.token`, `.serving`, `.registered`, `.plans`, and saved aside files) in `~/.cache/agent-graphs`. Moving it requires fallback/migration on upgrade so existing machines and running services do not lose credentials or state.
- **Options:**
  1. Keep `~/.cache/agent-graphs` as the internal cache directory (no migration risk to running services or credentials).
  2. Move to `~/.cache/agent-artifacts`, migrating or falling back to `~/.cache/agent-graphs` on existing machines.
- **Recommendation:** Option 1 — it is an internal cache path that users never see, and keeping it avoids upgrade/migration risk for running services and saved tokens.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use `thorough` plan mode | Chosen by Collin at ideation | user |
| 2 | Rename everywhere: UI, plan folders, protocol rules, and card/API names, keeping older threads readable | Chosen by Collin at ideation | user |
| 3 | Skip mockups (no designer session) | Visible UI changes are text-label renames only (`graphs/` -> `artifacts/`), with no layout or screen redesign | defaulted |
| 4 | Keep `format: "graph"` and the box-and-arrow JSON schema's child `graph` link field | A box-and-arrow diagram is still a graph — one kind of artifact (per IDEA.md) | defaulted |
| 5 | New plans write to `docs/plans/<slug>/artifacts/`; readers, live routes, archived git lookups, and `test-support/test-map.json` check `artifacts/` and fall back to `graphs/` for older plans | Preserves existing live and archived threads without rewriting historical plans | defaulted |
| 6 | Emit new artifact API routes and fields while keeping legacy `graph` routes and stored card fields accepted and readable | Prevents breaking existing threads, stored cards, or sessions during rollout | defaulted |
| 7 | Rename `protocol/graphs.md` to `protocol/artifacts.md` and update `protocol/sensitivity.md`, `sensitivity/test/run.sh`, `protocol/AGENTS.md`, `protocol/diagrams.md`, and `protocol/app/*.md` | Matches full protocol rename scope | defaulted |
| 8 | Keep aside fenced block tag `wc-graph` | Aside fenced blocks specifically emit box-and-arrow graphs, not general artifacts | defaulted |
| 9 | Leave `graphify` and `graphify-out/` untouched | Unrelated code-navigation tool (per IDEA.md) | defaulted |

## Spec

_In progress — will be finalized once Q1 and Q2 are settled._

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

- 2026-11-28: IDEA.md confirmed; PLAN.md created. Checked `session leads`: no overlapping active threads.
