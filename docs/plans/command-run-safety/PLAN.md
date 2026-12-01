---
slug: command-run-safety
status: planning
created: 2026-12-01
---

# Safe recovery and archive handling for Run a command

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows. **Map:** `MAP.md` and `docs/maps/user-command-surfaces.md`.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Overlap with 4a43351700e5 (Make the Run a command card solid): Both threads change the Run a command card states, presses, machine runner, UI, protocol and guide
- **Context:** Thread `4a43351700e5` ("Make the Run a command card solid", currently in `planning`) is adding Stop/cancel with a `cancelled` state, live output while running, waiting-card expiry, and fixing the withdrawn-press error order in `viewer/app/threads.js`. This thread adds the unconfirmed-start recovery state and archive safety across the same files (`viewer/app/{cards,threads,routes,views,handoff}.js`, `machine/lib/commands.js`, `viewer/pages/thread.js`, `protocol/app/cards-lead.md`, `docs/guide/sudo.md`).
- **Options:**
  - Keep the plan as it is (both threads keep their separate scopes; whichever merges second rebases on the first)
  - Change it: leave the Run-card start-recovery changes out of this plan (keep only archive safety; start-recovery can come back later as a follow-up)
  - Change it: leave the shared Run a command card files out of this plan (it can come back later as a follow-up)
- **Recommendation:** Keep the plan as it is — the two scopes are complementary (normal-use features vs. lost-reply & archive safety) and do not duplicate each other.

### Q1: How should Collin get out of the unconfirmed-start state if he no longer wants to run the command?
- **Context:** When pressing **Run** loses the machine's answer (network drop, timeout, or 5xx), the card enters an unconfirmed-start (`starting`) state so a running command cannot be silently declined. If the machine comes back later—or stays offline—Collin may want to retry or may want to give up without running it.
- **Options:**
  - **Check machine before declining:** Pressing **Decline** asks the machine first. If the command never started, the machine blocks it from starting later and declines the card; if it did start, the card switches to its real state (Running/Ran/Failed). If the machine stays unreachable past the 10-minute command limit (11 minutes after the last Run attempt), Decline succeeds locally.
  - **Retry only until the machine answers:** No Decline button while unconfirmed—only **Try again** and **Talk about it**. If the machine stays down, the card stays unconfirmed until the thread is archived.
  - **Check machine, never decline offline:** Same machine check on Decline, but always refuse while the machine is unreachable (no 11-minute local fallback).
- **Recommendation:** Check machine before declining — it prevents declining a running command while still letting Collin back out cleanly once the machine is back or after any possible run has timed out.

### Q2: What should archiving a thread do while a command is running or might be starting?
- **Context:** Archiving stops sessions, commits uncommitted changes, and removes the thread's checkout directory. Doing that while a command is running (or may have just started) pulls the folder out from under it.
- **Options:**
  - **Refuse archive until the command finishes:** Block archive while any command is `running` (checked on both hub and machine) or unconfirmed within 11 minutes of the latest Run attempt, showing a clear message telling Collin to wait.
  - **Stop the running command and archive:** Have archive kill any running command's process group first, wait for it to exit, then commit and remove the checkout as usual.
- **Recommendation:** Refuse archive until the command finishes — commands are short (at most 10 minutes) and refusing avoids cutting off a user-approved command mid-flight.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough | Collin picked Thorough on the mode card | user |
| 2 | No designer mockup: the unconfirmed-start state reuses the existing Run a command card layout and button row | Trivial visible change; matches Decision 8 in `user-run-commands` | defaulted |
| 3 | Definitive machine refusals on start (non-5xx HTTP errors such as 400, 401, 403, 404, 422) move the card from `starting` to `failed` with the machine's error rather than leaving it stuck retrying | Only a lost reply, timeout, or 5xx is ambiguous; a clear 4xx means the machine did not start the command | defaulted |

## Spec

To be written as Open Questions are settled.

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

- 2026-12-01 — Created PLAN.md after IDEA.md confirmation and MAP.md completion. Peer lead `wc-4a43351700e5-lead` (`Make the Run a command card solid`) reached out during ideation about overlapping Run a command card files; added as the first Open Question.
