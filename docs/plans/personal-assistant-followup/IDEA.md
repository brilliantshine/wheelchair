---
slug: personal-assistant-followup
status: confirmed
mode: thorough
created: 2026-12-04
---

# Personal assistant fixes

## What we're building

Fix how the personal assistant shows queued actions, imported conversations, and new activity. Bring the assistant thread, pinned row, and pop-up in line with the original mockups.

## Why — the problem

When the assistant acts on a busy thread, Collin can miss the queued action. The assistant can see older imported chat than the thread page shows. Some new activity leaves the pop-up unread dot dark, and several layout details differ from the mockups.

## What good looks like

- A queued assistant card press shows as pending on the target thread until it is delivered or dropped.
- The assistant sees the same chat history cutoff Collin sees on an imported thread.
- New tool steps and messages between agents light the assistant pop-up's unread dot.
- The pinned assistant row keeps its blue dot beside the amber Needs you badge. The composer, desktop list control, conversation width and spacing, and closed pop-up width match the original mockups.

## Not doing

- Automatic updates across projects have their own follow-up, “Personal assistant thread updates.”
- Models, account details, and auto-merge shipped in PR #217. The Settings plan keeps project-tool edits manual.
- Changing how project leads run their threads.

## Constraints

- The personal assistant remains opt-in.
- The follow-up starts from the Deferred items in [the original assistant plan](../personal-assistant/PLAN.md) and the decisions in [the assistant Settings plan](../assistant-settings/PLAN.md).
