---
slug: auto-update
status: planning
created: 2026-11-30
---

# Auto-update setting

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: How should periodic checks and automatic updates work?
- **Context:** Collin wants an auto-update setting with an "Update now" button and wasn't sure yet about periodic checks. Because installing an update restarts the viewer and machine services, the behavior of the timer and the toggle shapes the whole update loop.
- **Options:**
  1. Check periodically and auto-update when idle (when Auto-update is on, check on a schedule and install automatically when idle; when off, manual via Update now)
  2. Check periodically and notify only (always wait for Update now to install)
  3. No background timer (only check when opening Settings or pressing Update now)
- **Recommendation:** Option 1 (Check periodically and auto-update when idle).

### Q2: What should happen if sessions or agents are running when an update wants to restart wheelchair?
- **Context:** `install.sh` restarts `wheelchair-viewer` and `wheelchair-machine`. Systemd uses `KillMode=process` and launchd uses `AbandonProcessGroup`, so tmux sessions survive, but restarting interrupts in-flight HTTP calls and briefly disconnects the UI.
- **Options:**
  1. Auto-updates wait until no agent is mid-turn (idle); "Update now" warns if sessions are busy and lets you proceed or wait.
  2. Restart immediately whenever an update is triggered (auto or manual).
  3. Block all updates while any session is live.
- **Recommendation:** Option 1.

### Q3: Should updates roll out to all reachable registered machines or only the hub?
- **Context:** Readiness (`viewer/app/ready.js`) requires every registered machine's boot commit to match the hub's exact commit. Updating only the hub would fail Ready checks on other machines until updated manually.
- **Options:**
  1. Update the hub and all reachable registered machines to the exact same target commit, reporting any offline/failed machines clearly.
  2. Update only the hub machine.
- **Recommendation:** Option 1.

### Q4: When switching from `main` to `release` while currently ahead of the latest release, what should happen?
- **Context:** GitHub releases (`v0.1.0`, `v0.2.0`, `v0.3.0`) exist as tags. If the machine is on a newer `main` commit and Collin switches the channel to `release`, moving immediately to the latest release would downgrade the code.
- **Options:**
  1. Stay on the current commit and wait for the next newer release (no automatic downgrade).
  2. Switch immediately to the latest release even if it is older.
- **Recommendation:** Option 1.

### Q5: Agree the mockups
- **Context:** Designer is creating mockups for the Settings Updates section (phone and desktop) covering idle/available and updating/error states.
- **Options:** Agree or give feedback on the posted mockups.
- **Recommendation:** Review once the designer posts them.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| 1 | 2026-11-30 | How `install.sh` behaves non-interactively during a self-update when `wheelchair-machine` or `wheelchair-viewer` invokes it (restarting its own service mid-script) | no | pending |
| 2 | 2026-11-30 | How `git` updates a canonical clone cleanly across branch (`main`) and release tags (`v*`) without losing uncommitted changes or failing on detached HEAD | no | pending |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|

## Spec

To be filled as decisions land.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|---|---|---|---|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|---|---|---|---|---|---|

## Log

- 2026-11-30: `IDEA.md` confirmed (`mode: thorough`). Checked `session leads`: no overlapping active threads. Checked `gh release list`: real GitHub releases exist (`v0.1.0`, `v0.2.0`, `v0.3.0`).
