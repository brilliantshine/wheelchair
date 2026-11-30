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

### Q2: When should automatic updates wait, and what should Update now do if agents are active?
- **Context:** `install.sh` restarts `wheelchair-viewer` and `wheelchair-machine`. Systemd (`KillMode=process`) and launchd (`AbandonProcessGroup`) keep tmux agent processes alive, but restarting the services briefly disconnects the app and interrupts in-flight turns/HTTP calls. Open threads keep live lead sessions waiting even when idle.
- **Options:**
  1. Wait for active turns to finish (auto-updates run once no agent is actively working a turn; waiting threads are fine; Update now warns and asks to confirm if an agent is mid-turn).
  2. Wait until all sessions are stopped (auto-updates only run when zero live sessions exist; Update now asks to confirm).
  3. Restart right away (no waiting for active turns on auto or manual updates).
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
| 1 | 2026-11-30 | How `install.sh` behaves non-interactively during a self-update when `wheelchair-machine` or `wheelchair-viewer` invokes it (restarting its own service mid-script) | no | investigating |
| 2 | 2026-11-30 | How `git` updates a canonical clone cleanly across branch (`main`) and release tags (`v*`) without losing uncommitted changes or failing on detached HEAD | no | investigating |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Periodic checks and automatic installation when idle: when Auto-update is enabled, wheelchair checks on a periodic schedule and automatically installs available updates when idle; when disabled, updates are manual via the "Update now" button. | Gives the Auto-update toggle a clear purpose, keeps wheelchair up to date automatically, and preserves manual control via "Update now". | user |

## Spec

### Settings & Schedule (in progress)
- **Auto-update toggle** (`auto_update.enabled`, boolean, default `false` or to be defaulted): when enabled, wheelchair checks periodically (default interval: hourly) and installs available updates automatically once idle. When disabled, no automatic install runs; Collin can still check and trigger an update manually via **Update now**.
- **Update channel** (`auto_update.channel`, `'main' | 'release'`): choose between pulling changes directly from `main` or waiting for a published release.
- **Manual trigger**: an **Update now** button in Settings triggers an immediate update check and install (with confirmation if active turns are in progress, pending Q2).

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
