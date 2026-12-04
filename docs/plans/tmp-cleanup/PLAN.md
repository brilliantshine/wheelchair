---
slug: tmp-cleanup
status: planning
created: 2026-12-04
---

# Automatic /tmp cleanup for long-running machines

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q2: Should the machine service also sweep stray and shared folders directly in `/tmp`?
- **Context:** Even with a per-session `TMPDIR` (and `CLAUDE_CODE_TMPDIR` for wheelchair's Claude sessions), tools or agents that hardcode `/tmp` (e.g. `/tmp/claude-<uid>`, Playwright temp folders, stray `wc-*` or `*-verifier*` folders) can still leave files directly in `/tmp`. Note that `/tmp/claude-<uid>` is also used by manual Claude Code sessions outside wheelchair.
- **Options:**
  1. Isolate wheelchair sessions (`TMPDIR` + `CLAUDE_CODE_TMPDIR`) **and** periodically sweep stale entries (older than 24 h, owned by current user, not belonging to a live session) in `/tmp/claude-<uid>`, Playwright temp folders, and stray `wc-*` / `*-verifier*` folders in `/tmp`.
  2. Isolate wheelchair sessions and sweep stray `wc-*` / `*-verifier*` / Playwright folders in `/tmp`, but leave `/tmp/claude-<uid>` untouched.
  3. Only clean wheelchair's own per-session temp folders; never sweep other top-level `/tmp` entries.
- **Recommendation:** Option 1 (isolate and sweep stale entries > 24 h old).

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Per-session temp folders live under `/tmp` (a wheelchair-managed subfolder, e.g. `/tmp/wc-tmp/<session-name>`), deleted when the session stops and swept periodically when dead. | Keeps tests/browsers fast on tmpfs and works with Codex's `/tmp` sandbox without widening sandbox write roots; deleting on stop keeps `/tmp` small. | user |

## Spec

The settled design, grown as decisions land. Bar: a fresh agent with no conversation
history can implement from this section alone — behavior, boundaries, edge cases,
non-goals, and concrete validation commands.

## Accepted Risks

Real issues consciously not fixed, each with the reason. Part of the spec, not review
scaffolding — an implementer should read these, and later review rounds must not
re-raise them. Rare paths per `protocol/app/realism.md` land here in every mode, with round
`review-round-N`, `verification-N` or `lead-check`.

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Verifiers
check each row against the build; a listed row is settled for later review rounds and
stays as review history.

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

- 2026-12-04: IDEA.md confirmed in thorough mode; PLAN.md created.
