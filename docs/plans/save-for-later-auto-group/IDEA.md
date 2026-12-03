---
slug: save-for-later-auto-group
status: confirmed
mode: thorough
created: 2026-12-03
---

# Project lead auto-grouping for Save for later

## What we're building

When you save a new idea for later without picking a project board group, and the project's Project lead is enabled, the app quietly asks the Project lead in the background to read the saved idea and place it into a fitting existing group. The Project lead's chat stays clean, no new groups are created, and any group (or explicit Ungrouped) you chose yourself is never overridden.

## Why — the problem

Ideas saved with **Save for later** do not start a thread lead until you open them. Without background placement by the Project lead, saved ideas sit ungrouped on the project board until you either sort them by hand or open them to start work.

## What good looks like

- Saving an idea for later with **Group** left on **Auto** in a project that has board groups and an enabled Project lead causes the saved idea to appear in a fitting existing group on the board without opening the stub.
- If the saved idea includes file attachments, the Project lead inspects the full saved idea (including its attachments) once saving finishes.
- The background request stays hidden from the Project lead's visible chat, so normal conversations with the Project lead stay uncluttered.
- If you picked a group or **Ungrouped** yourself—either when saving or before the Project lead acts—your choice stays untouched.
- If the Project lead is disabled, the project has no groups, no existing group fits, or the Project lead is waiting on a user decision, the saved idea stays ungrouped (and will still be placed by its own lead when opened later).

## Not doing

- Creating new groups automatically when a project has no groups or when nothing fits.
- Overriding a group or explicit Ungrouped choice the user made.
- Auto-grouping ideas saved by the Project lead itself (it already places or leaves them as requested).
- Force-restarting an already-running Project lead session just to pick up new instructions after an update.

## Constraints

- A user-chosen group or explicit Ungrouped always wins; background placement only applies while the saved idea is still auto-eligible.
- The background placement must never retract or discard pending questions or decisions waiting for the user on a stopped Project lead.
- Cross-project privacy boundaries still apply: the Project lead only sees redacted project data through its normal tools.
