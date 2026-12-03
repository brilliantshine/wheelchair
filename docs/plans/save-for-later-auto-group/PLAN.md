---
slug: save-for-later-auto-group
status: planning
created: 2026-12-03
---

# Project lead auto-grouping for Save for later

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

### Q1: Should Save for later wake a stopped Project lead, or only ask one that is already running?
- **Context:** When Project leads are enabled, a project's Project lead may be stopped (or never started yet) when you click **Save for later**. Waking it runs a short background turn to place the saved idea (and if it was previously stopped, restarting it leaves a "Lead restarted" system line in the Project lead's chat, while the auto-group request and reply stay hidden). If we never wake it, Save for later only auto-groups when the Project lead is already running; otherwise the stub stays ungrouped until you open it.
- **Options:**
  - `wake` — Start or wake the Project lead automatically (skipping only if it has a pending user question/needs card)
  - `live-only` — Only ask the Project lead if it is already running; leave stopped ones asleep
- **Recommendation:** `wake` — otherwise Save for later will rarely auto-group unless you happened to chat with the Project lead recently.

### Overlap with 2c7fde8ed5bd (Project lead stalling the server): shared files `viewer/app/project-lead-actions.js`, `viewer/app/assistant-actions.js`, and `viewer/app/routes.js`
- **Context:** Thread `2c7fde8ed5bd` ("Project lead stalling the server") is currently in `verifying` (finishing its full test suite before opening a PR). It changes `policy.clean` / `policy.cleanChat` in `viewer/app/project-lead-actions.js` to be `async` (cooperative yielding), updates `action: 'thread'` in `viewer/app/assistant-actions.js` to read via `hub.readSnapshot` and `await policy.clean`, and updates `listThreads` in `viewer/app/routes.js`. Our plan also touches `viewer/app/assistant-actions.js` (`action: 'thread'` returning redacted stub `context`), `viewer/app/project-lead-actions.js` (`board-move` / `save-idea`), and `viewer/app/routes.js` (`POST /threads` and `stub-attachments`).
- **Options:** Keep the plan as it is (we'll design our `assistant-actions.js` stub `context` redaction to work cleanly whether `policy.clean` is sync or async, or rebase once it merges), or change how we handle those shared files.
- **Recommendation:** Keep the plan as it is (making our `policy.clean` call `await`-safe so merging is straightforward).

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Skip designer mockups for this feature. | The only visible UI change is a one-line hint wording update on the New thread page (`viewer/pages/new.html:50`), with no layout or control changes. | defaulted |
| 2 | Pass only the saved stub's `thread.id` in the hidden `[wc:from app]` prompt and have the Project lead inspect it via `project-lead thread <id>` (extended to return redacted `context` for unopened stubs) and `project-lead board`, then place it via `project-lead board-move --if-auto`. | Reuses the existing cross-project redaction (`policy.clean`) without duplicating redaction logic or risking truncated excerpts. | defaulted |
| 3 | Trigger background placement after `withProject(...)` finishes for no-file stubs, and on the `saving_files: true -> unset` transition in `POST /wheelchair/api/threads/:id/stub-attachments` (`done: true`) for stubs with files. | Ensures the Project lead sees attachment paths and prevents duplicate triggers if `done: true` is replayed. | defaulted |
| 4 | Skip background auto-grouping for stubs created by `project-lead save-idea` using an internal `_skip_auto_group: true` flag stripped at browser `POST /wheelchair/api/threads`. | Prevents a feedback loop when the Project lead itself saves an idea. | defaulted |

## Spec

(In progress — will be finalized once Q1 is answered.)

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| Already-running pre-upgrade Project lead sessions keep their older user-only instructions until restarted. | Matches standard wheelchair rule-update behavior (`CONTRIBUTING.md:69`) without clearing an active conversation; ungrouped stubs are still placed when opened. | planning |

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
