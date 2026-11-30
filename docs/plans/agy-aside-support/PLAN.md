---
slug: agy-aside-support
status: planning
created: 2026-11-29
---

# Antigravity aside support

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: How should an Antigravity side conversation get the main thread's context?
- **Context:** Unlike Claude (`--fork-session`), Codex (`exec fork`), and Pi (`--fork`), the installed Antigravity CLI (`agy` 1.5.20) has `--conversation`/`--resume` to continue an existing conversation, but no fork or clone flag. Resuming the lead's conversation ID directly appends aside turns into the live lead's own history.
- **Options:**
  1. **Fresh conversation seeded with thread history (Recommended):** Start a brand-new `agy -p` conversation for each aside and include a bounded transcript of the main thread (up to the selected message) in the first turn's prompt, then resume that new aside conversation ID on follow-up turns. Keeps the lead's conversation completely isolated.
  2. **Resume the lead's conversation directly:** Pass `--resume <lead_conversation_id>` on aside turns so the aside shares the lead's full memory and prompt cache, at the cost of mixing aside turns into the lead's own conversation history and risking collisions while the lead is active.
- **Recommendation:** Option 1 — isolation matches Claude, Codex, and Pi and protects the live lead from interference.

### Q2: How should read-only mode work for Antigravity asides?
- **Context:** Settings defaults asides to `read-only` (with an option for `full`). `agy` has no `--tools Read,Grep,Glob` flag or filesystem read-only sandbox flag, but running headless `agy -p --mode plan` (without `--dangerously-skip-permissions`) auto-denies tools that require permission (such as shell commands) and reports `denied_actions` in its JSON output.
- **Options:**
  1. **Use `--mode plan` without `--dangerously-skip-permissions` for read-only (Recommended):** Keeps the default read-only setting working on Antigravity threads. Read-only asides run in plan mode (auto-denying commands/writes) and report a clear message if an action is blocked; full-access asides pass `--dangerously-skip-permissions`.
  2. **Require Full access in Settings for Antigravity asides:** Refuse read-only Antigravity asides with a message explaining that Antigravity asides need Full access turned on in Settings.
- **Recommendation:** Option 1 — works out of the box with the default Settings value while still blocking unapproved commands and edits in headless mode.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Skip designer/mockups; no UI layout changes needed. | Existing thread and aside UI (`viewer/pages/aside.js`, `viewer/pages/thread.js`) already enables asides automatically when `capabilities.aside` is true. | defaulted |
| 2 | Pass `--disable-slash-commands`, `--output-format json`, and inline/file `--settings` with `trustedWorkspaces: [cwd]`, without loading project MCP plugins (`--add-dir`). | Prevents user text starting with `/` from triggering slash commands, avoids workspace trust prompts in headless mode, and matches Claude/Codex/Pi which disable project MCP servers during asides. `aside-turns.js` strips `WHEELCHAIR_*` env vars so the global `Stop` hook (`machine/hook.sh agy`) is a safe no-op. | defaulted |
| 3 | Resolve Antigravity model and effort through `codex/model.sh agy-launch` before spawning `agy -p` (falling back to the requested model/effort on failure, matching `connectors/agy/machine.js:70-81`). | Keeps aside model/effort selection consistent with interactive Antigravity sessions. | defaulted |
| 4 | Parse `agy -p --output-format json` stdout for `conversation_id`, `status`, `response`, `denied_actions`, and error/rate-limit strings (`/quota\|rate.?limit\|resource.?exhausted\|429/i`). | Matches `machine/test/fixtures/agy/aside.json`, `plan-output.json.txt`, and `connectors/agy/machine.js:134`. | defaulted |

## Spec

(In progress — will be filled as Open Questions are settled.)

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

- 2026-11-29: IDEA.md confirmed in `thorough` mode. Checked `session leads` — only one other active thread (`8dde1d84ec1a`, Multi-repo projects), no overlap.
