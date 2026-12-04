---
slug: personal-assistant-followup
status: draft
mode: thorough
created: 2026-12-04
---

# Personal assistant updates and fixes

## What we're building

The personal assistant tells Collin when a thread finishes, gets stuck, or needs a decision. This follow-up also fixes how the assistant shows queued actions, imported conversations, and new activity, and brings its thread and pop-up closer to the original mockups.

## Why — the problem

Collin has to check Threads or ask the assistant for news. When the assistant acts on a busy thread, Collin can miss the queued action, and the assistant can see older imported chat than the thread page shows. Some new activity leaves the pop-up unread dot dark, and several layout details differ from the mockups.

## What good looks like

- The assistant surfaces meaningful changes across projects without repeated notices or unnecessary model use.
- A queued assistant card press shows as pending on the target thread until it is delivered or dropped.
- The assistant sees the same chat history cutoff Collin sees on an imported thread.
- New tool steps and messages between agents light the assistant pop-up's unread dot.
- The pinned assistant row keeps its blue dot beside the amber Needs you badge. The composer, desktop list control, conversation width and spacing, and closed pop-up width match the original mockups.
- The planning record accounts for the original Settings item, including the controls shipped in PR #217 and the existing decision to keep project-tool edits manual.

## Not doing

- Rebuilding Settings controls that already shipped for models, account details, and auto-merge.
- Changing how project leads run their threads.

## Constraints

- The personal assistant remains opt-in.
- The follow-up starts from the Deferred items in [the original assistant plan](../personal-assistant/PLAN.md) and the decisions in [the assistant Settings plan](../assistant-settings/PLAN.md).
