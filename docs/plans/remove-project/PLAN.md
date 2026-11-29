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
| D3 | Removing a project automatically stops any running sessions and project lead and archives all active (unarchived) ordinary threads for that `(machine, normalized path)`, after showing the active thread and running-session counts in the confirmation prompt. | One-step disconnect without tedious manual archiving, while making the impact explicit before confirming. | user |
| D4 | Keep disconnected projects hidden from Projects and New Thread by recording `(machine, normalized path)` in hub settings; reconnect only when the user explicitly adds the folder path again in New Thread or Saved directories (no separate Disconnected projects list in Settings). | Keeps Settings uncluttered while ensuring folder scans and past threads do not make a removed project reappear. | user |
| D5 | Keep archived thread history, project lead history, verification defaults, project-scoped templates and lessons, and machine-local tool keys dormant on disconnect rather than deleting them; remove only the matching `saved_dirs` entry and remove the path from `projects.json` when no other connected machine uses it. | Non-destructive, avoids affecting same-path projects on other machines, and restores settings cleanly if reconnected later. | user |

## Spec

### 1. Active threads and project lead on disconnect
- Before confirming removal, the Projects UI shows how many active (unarchived) ordinary threads and live agent sessions will be stopped and archived for the selected `(machine, normalized path)`.
- On confirmation, the hub stops any live project lead session for that `(machine, normalized path)` and stops and archives every active ordinary thread belonging to that `(machine, normalized path)`.
- The repository folder and working files on disk are never deleted or modified.

### 2. Staying disconnected and reconnecting
- Disconnecting records `(machine, normalized path)` in a persisted disconnected-projects list in hub settings and removes any matching entry from `saved_dirs`.
- Disconnected `(machine, normalized path)` entries are excluded from the Projects catalog (sidebar, phone picker, All projects) and from `/new-thread` discovery (`found` and `previous` lists), so refreshing or rescanning folders does not bring them back.
- Reconnecting happens automatically when the user explicitly adds that `(machine, normalized path)` again—either by saving the directory in Settings → Saved directories or by starting a new thread with that explicit folder path in New Thread.

### 3. Dormant settings and archived threads
- Archived thread records, project lead records (stopped), verification defaults, project-scoped templates, project-scoped lessons, machine-local tool keys, and repository `.mcp.json` files are left untouched so reconnecting restores them.
- The path is removed from `projects.json` only if no other connected machine still references it (via saved directories or active threads); otherwise it stays in `projects.json`.

*(Remaining Spec details and validation commands to be finalized once mockups are agreed.)*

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
