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

### Overlap with d1205f545b2a (Antigravity Gemini usage burn): both threads add independent settings, routes, and machine endpoints in `viewer/app/settings.js`, `viewer/app/routes.js`, `viewer/pages/settings.js`, and `machine/service.js`
- **Context:** The "Antigravity Gemini usage burn" thread is adding session compaction settings in the same Settings and machine service files. Neither thread changes shared Settings infrastructure; both add separate fields/sections.
- **Options:** Keep the plan as it is, or leave the Settings UI/machine changes out of this plan.
- **Recommendation:** Keep the plan as it is (separate features, no conflicting behavior).

### Q5: Agree the mockups
- **Context:** Designer is refreshing `docs/plans/auto-update/artifacts/mockup-updates-mobile.html` (390×844) and `docs/plans/auto-update/artifacts/mockup-updates-desktop.html` (1280×800) to remove multi-machine rows for the hub-only design.
- **Options:** Agree or give feedback once the refreshed mockups arrive.
- **Recommendation:** Ask Collin to confirm as soon as the designer posts the updated mockups.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Periodic checks and automatic installation when idle: when Auto-update is enabled, wheelchair checks on a periodic schedule and automatically installs available updates when idle; when disabled, updates are manual via the "Update now" button. | Gives the Auto-update toggle a clear purpose, keeps wheelchair up to date automatically, and preserves manual control via "Update now". | user |
| 2 | Idle means no agent is actively working a turn (idle/waiting open threads do not block auto-updates). Pressing "Update now" while an agent is mid-turn warns Collin and asks for confirmation before restarting. | Avoids cutting off work in progress while preventing idle open threads from blocking automatic updates indefinitely. | user |
| 3 | Detached self-update runner executes `install.sh` non-interactively: systemd `KillMode=process` (`install.sh:472`) and launchd `AbandonProcessGroup=true` (`install.sh:400`) keep detached child processes alive across service restarts, and `has_terminal()` (`install.sh:236-242`) skips interactive prompts when stdin/stdout are non-TTY. | Verified in source; settles Watch List #1 without modifying `install.sh` prompt logic. | defaulted |
| 4 | Hub machine only: updates target only the hub machine (web clients/phones reload the updated app after the hub restarts); no multi-machine rollout. | Collin has no plans to run extra worker machines soon; keeping updates hub-only avoids unnecessary multi-machine complexity. | user |
| 5 | No automatic downgrade when switching from `main` to `release`: if the current commit is ahead of (or not an ancestor of) the latest release, stay on the current commit and wait until a newer release is published. | Avoids unexpected downgrades that could drop features or hit incompatible saved state. | user |
| 6 | Clean-tree and unpushed-commit safety guard before checkout: refuse updates if the canonical clone has tracked uncommitted changes, an in-progress merge/rebase, or unpushed local commits that would be orphaned; check out `main` cleanly for the `main` channel and detached release tag for the `release` channel. | Settles Watch List #2 and protects local work in the canonical clone. | defaulted |

## Spec

### Scope & Settings (in progress)
- **Target:** Hub machine only (its canonical wheelchair checkout). Phones/browsers pick up the new UI when the page reloads after restart.
- **Auto-update toggle** (`auto_update.enabled`, boolean, default `false`): when enabled, the hub checks periodically (default: every 60 minutes) and automatically installs available updates once idle. When disabled, no automatic install runs; Collin can still check and trigger an update manually via **Update now**.
- **Update channel** (`auto_update.channel`, `'main' | 'release'`, default `'release'`): choose between pulling changes directly from `main` or waiting for a published release.
- **Release channel & no downgrade**: On `release`, wheelchair selects the latest non-draft, non-prerelease published release. If `HEAD` is already at that release commit, or `HEAD` is ahead of that release (the release commit is an ancestor of `HEAD`), no update is offered and no downgrade runs; wheelchair waits for a newer release.
- **Idle gating**: "idle" means no live session across threads has an active turn in progress (`viewer/app/sessions.js`: no live session that is `starting`, not `ready`, `!turn_ended`, or has running steps). Idle waiting threads do not block auto-updates.
- **Manual trigger**: **Update now** triggers an immediate check/install. If any agent is currently mid-turn, the UI warns Collin and asks for confirmation before proceeding.
- **Safety checks**: Before pulling or switching commits, verify the canonical clone has no uncommitted tracked changes, no merge/rebase in progress, and no unpushed local commits that would be lost. On any failure, abort without modifying the checkout and surface a plain-language reason in Settings.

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
- 2026-11-30: Q3 answered — hub machine only. Messaged designer to remove multi-machine status rows from mockups.
- 2026-11-30: Q4 answered — wait for next newer release (no automatic downgrade). Watch List is now empty.
