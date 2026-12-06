---
slug: codex-missed-turn-end
status: confirmed
mode: thorough
created: 2026-12-06
---

# Recover missed Codex turn endings

## What we're building

Wheelchair should resume delivery when a Codex lead finishes its current turn and its turn-end notification never arrives. Saved reviewer reports should reach the lead automatically after Wheelchair confirms that turn has ended.

## Why

On hearth, Codex recorded completed turns while Wheelchair still showed the lead as busy. Two saved reviewer reports stayed queued for more than half an hour, so the lead could not act on them.

## What good looks like

- A Codex lead doing real work can finish its turn before a queued report arrives.
- With two saved reports waiting and the current turn's notification missing, the lead receives both automatically, once each and in order, as it becomes free to take each report.
- A late notification for an earlier turn leaves any newer turn alone. A service restart during recovery preserves the reports and their delivery state.

## Outside this scope

The cause of the missing notification remains an open investigation. Automatic follow-through after a completed turn and recovery for other providers are separate work.

## Constraints

Recovery requires evidence that the current Codex turn finished. Reports still respect existing delivery holds. Use the hearth incident as the regression case and keep chat and tool contents out of diagnostics.
