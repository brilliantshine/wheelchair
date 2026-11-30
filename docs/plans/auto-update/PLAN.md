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
- **Context:** Designer posted `docs/plans/auto-update/artifacts/mockup-updates-mobile.html` (390×844) and `docs/plans/auto-update/artifacts/mockup-updates-desktop.html` (1280×800).
- **Options:** Agree or give feedback on the posted mockups.
- **Recommendation:** Ask once design questions are settled (or if Collin comments earlier).

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| 2 | 2026-11-30 | How `git` updates a canonical clone cleanly across branch (`main`) and release tags (`v*`) without losing uncommitted changes or failing on detached HEAD | no | pending |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Periodic checks and automatic installation when idle: when Auto-update is enabled, wheelchair checks on a periodic schedule and automatically installs available updates when idle; when disabled, updates are manual via the "Update now" button. | Gives the Auto-update toggle a clear purpose, keeps wheelchair up to date automatically, and preserves manual control via "Update now". | user |
| 2 | Idle means no agent is actively working a turn (idle/waiting open threads do not block auto-updates). Pressing "Update now" while an agent is mid-turn warns Collin and asks for confirmation before restarting. | Avoids cutting off work in progress while preventing idle open threads from blocking automatic updates indefinitely. | user |
| 3 | Detached self-update runner executes `install.sh` non-interactively: systemd `KillMode=process` (`install.sh:472`) and launchd `AbandonProcessGroup=true` (`install.sh:400`) keep detached child processes alive across service restarts, and `has_terminal()` (`install.sh:236-242`) skips interactive prompts when stdin/stdout are non-TTY. | Verified in source; settles Watch List #1 without modifying `install.sh` prompt logic. | defaulted |

## Spec

### Settings & Schedule (in progress)
- **Auto-update toggle** (`auto_update.enabled`, boolean, default `false`): when enabled, wheelchair checks periodically (default interval: 60 minutes) and installs available updates automatically once idle. When disabled, no automatic install runs; Collin can still check and trigger an update manually via **Update now**.
- **Update channel** (`auto_update.channel`, `'main' | 'release'`, default `'release'`): choose between pulling changes directly from `main` or waiting for a published release.
- **Idle gating**: "idle" means no live session across threads has an active turn in progress (checking `viewer/app/sessions.js` active-turn state: live sessions that are `starting`, not `ready`, `!turn_ended`, or have running steps). Idle waiting threads do not block auto-updates.
- **Manual trigger**: **Update now** triggers an immediate check/install. If any agent is currently mid-turn, the UI warns Collin and asks for confirmation before proceeding.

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
- 2026-11-30: Q1 answered — check periodically and auto-update when idle.
- 2026-11-30: Designer posted mobile and desktop mockups; posted both artifact cards.
- 2026-11-30: Q2 answered — wait for active turns to finish; Update now warns and confirms if busy. Settled Watch List #1 via scout (`install.sh:236-242,400,472`).
