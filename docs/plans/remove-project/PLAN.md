---
slug: remove-project
status: planning
created: 2026-11-29
---

# Remove a project from Wheelchair

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: What should happen when a project still has active threads?
- **Context:** A project can have active (unarchived) threads—some with running agents—and an active project lead conversation.
- **Options:**
  1. Stop and archive active threads automatically on confirm (showing the count in the confirmation prompt), and stop the project lead.
  2. Block removal while active threads exist, telling the user to archive them first.
- **Recommendation:** Option 1 — one-step disconnect with a clear count of active threads/sessions in the confirmation prompt avoids tedious manual archiving while staying safe.

### Q2: How should you reconnect a removed project later?
- **Context:** Automatic folder scans on a machine will keep finding the folder on disk, so Wheelchair needs to remember disconnected projects to keep them hidden.
- **Options:**
  1. Show a "Disconnected projects" list in Settings with a one-tap Reconnect button, and also reconnect automatically if you re-add the folder path in New Thread or Saved directories.
  2. Reconnect only by re-adding the folder path in New Thread or Saved directories (no extra list in Settings).
- **Recommendation:** Option 1 — one-tap Reconnect in Settings is much easier on a phone than retyping a full folder path.

### Q3: What happens to project settings and archived threads when disconnecting?
- **Context:** Wheelchair stores archived thread history, project lead conversations, verification defaults, project-scoped templates, project-scoped lessons, and machine-local tool keys separately from the saved directory list. (Repository `.mcp.json` is never touched.)
- **Options:**
  1. Keep archived threads and project settings dormant (hidden from Projects and New Thread, but preserved if reconnected later; saved directory entry and unused `projects.json` entry are removed).
  2. Clear Wheelchair-side project settings (verification default, project-scoped templates/lessons, machine-local tool keys) on disconnect while keeping archived thread history and repo files untouched.
- **Recommendation:** Option 1 — non-destructive, avoids breaking same-path projects on another machine (since templates, verification defaults, and lessons are keyed by path without machine), and restores settings cleanly if reconnected.

### Q4: Agree the mockups
- **Context:** Visible UI addition on the Projects tab (Settings panel) and confirmation flow on desktop and phone.
- **Options:** Review and approve mockups produced by the designer.
- **Recommendation:** Agree mockups before moving to review.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Place the "Remove from Wheelchair" control at the bottom of the selected project's Settings tab rather than in the sidebar or Work tab. | Keeps a destructive action out of the main navigation and avoids accidental taps on phones, matching how settings are organized on the Projects page. | defaulted |
| D2 | Scope project disconnection to `(machine, normalized path)` rather than path alone. | Two machines can have repositories at the same folder path; disconnecting one must not hide the other. | defaulted |

## Spec

*(To be filled as decisions land.)*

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

- 2026-11-29: IDEA.md confirmed (`mode: thorough`). Checked `session leads`: no overlapping threads. Started designer for Projects Settings remove control and confirmation flow.
