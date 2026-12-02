---
slug: command-card-stop
status: confirmed
mode: thorough
created: 2026-12-02
---

# Stop button for running command cards

## What we're building

A one-tap **Stop** button on running **Run a command** cards so Collin can cancel an in-progress command from the app instead of waiting for it to finish or time out. Stopping ends the command and anything it started, shows **Cancelled** on the card along with any partial output captured so far, and notifies the thread's lead that the command was cancelled.

## Why — the problem

Today, once Collin taps **Run** on a command card, there is no way to stop it from the app. If a command hangs, does the wrong thing, or runs longer than expected, he has to wait up to 10 minutes for the automatic timeout or log into the machine to stop it manually.

## What good looks like

- A running **Run a command** card shows a one-tap **Stop** button right on the card, with no extra confirmation step.
- Tapping **Stop** stops the command and every child process it spawned, asking them to exit cleanly first and force-stopping them after a short grace period if they do not exit.
- The card settles to a **Cancelled** state and keeps any partial output captured before the command stopped.
- The thread's lead receives a notification that the command was cancelled (with any partial output) so it knows not to wait or treat it as a crash.
- Stopping near a natural exit, near the 10-minute timeout, or across a machine-service restart settles cleanly without leaving the card stuck or reporting the wrong outcome.
- The command-card rules and user guide reflect the **Stop** button and **Cancelled** outcome.

## Not doing

- Adding a Stop button to root **sudo** cards (handled by the separate root helper).
- Adding pause/resume or interactive input for running commands.
- Changing the 10-minute command timeout, output size bounds, or waiting-card expiry controls already on `main`.

## Constraints

- Builds on the active command tracking, live output, archive guards, and command-card state machine already on `main`.
- Works cleanly on phone and desktop viewports (both Chromium and Firefox).
- Follows `CONTRIBUTING.md`, including keeping `protocol/app/` and `docs/guide/` in sync with the behavior.
