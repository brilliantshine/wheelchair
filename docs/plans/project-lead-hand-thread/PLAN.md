---
slug: project-lead-hand-thread
status: planning
created: 2026-12-14
---

# Hand a thread to the project lead

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

### Q1: How should a thread handoff start, how is the agreed finish set, and how do you take control back?
- **Context:** Today a project lead can follow a thread's updates, but follow-update turns are strictly read-only (`403 'follow update turns are read-only'`). Handing a thread to the project lead needs a durable delegation record (also reusable by part 3's scheduler) naming the target finish and boundaries, plus clear visibility and a way to stop it.
- **Options:**
  1. Ask in project chat and start immediately when the finish is clear (ask a quick clarifying question if vague); auto-follow the thread; show active handoff status + one-tap Stop button in both project chat and the thread.
  2. Ask in project chat, always confirm via a card before delegation activates; same active status + Stop button.
  3. Support both project chat and a dedicated "Hand to project lead" control directly on the thread page.
- **Recommendation:** Option 1 — lowest friction when you already asked in chat, while keeping clear visibility and one-tap Stop in both project chat and the thread.

### Q2: Which currently missing or blocked thread actions should the project lead be able to take on your behalf?
- **Context:** `MAP.md` Section 3 found routine thread actions that currently fail or are missing for the project lead (`done` follow-up `start-thread`, system `needs` `dismiss`/`stop-and-restart`, opening/editing unopened stubs, setting verification level, `liveRestartLead`/`retry-delivery`, confirmed `archive`, and `start` options like `verification`/`group`). Security-boundary cards (`sudo`, `command`, `private_secret`, `reach`, `permit`) stay Collin-only per `IDEA.md`.
- **Options:**
  1. Close all routine thread-driving gaps (open/edit stub, `done` `start-thread`, system `needs` `dismiss` & `stop-and-restart`, verification level & `start` options, `liveRestartLead`/`retry-delivery`), while keeping destructive/privileged actions (`archive-confirmed` without explicit ask, `sudo`/`command`/`private_secret`/`reach`/`permit`) gated or escalated.
  2. Close only the minimal set needed to drive an already-open thread (`done` `start-thread`, system `needs` `dismiss`/`stop-and-restart`, `liveRestartLead`/`retry-delivery`, open stub) and leave verification level and confirmed archive Collin-only.
  3. Close everything outside the five security-boundary cards, including confirmed archive when delegated.
- **Recommendation:** Option 1 — lets the project lead actually drive a thread end-to-end without stalling on routine friction, while keeping destructive and trust-boundary actions under Collin's control.

### Q3: Should project chat get a dedicated helper of its own, or keep relying on its built-in scout and thread leads?
- **Context:** Today `machine/service.js:7754` and `viewer/app/sessions.js:4061,4099` block project leads from starting any `wc.js session start` helpers. A project lead only has its harness's built-in `scout` (read-only) and runs in a read-only sparse clone (`worktree: null, branch: null`).
- **Options:**
  1. Allow read-only `researcher` helpers from project chat (running against the project lead's read-only folder on the lighter researcher provider) for heavy cross-repo/doc/web research without clogging project chat.
  2. Keep no dedicated session helpers in project chat — rely on the built-in `scout` for quick lookups and hand heavier research or coding to threads.
- **Recommendation:** Option 2 (or Option 1 if Collin frequently asks the project lead for broad research) — keep project chat simple and lean unless he actually hits scout limits in project chat.

### Q4: Overlap with e2825bec7f77 (Attach files in project-lead chat): shares project-lead runtime and UI files (`project-lead-actions.js`, `wc.js`, `protocol/app/project-lead.md`, `thread.js`, `assistant-popup.js`)
- **Context:** `e2825bec7f77` is part 5 of the same package, currently in Full verification (no PR yet). Its lead confirmed:
  - Uses `attachments`, `handoffs` (file-transfer history — so our delegation actions should use `delegate` / `delegations`, not `handoffs`), and file-bearing `message` in `project-lead-actions.js` / `wc.js`.
  - Touches composer Send/take-back/message rendering in `thread.js` and `assistant-popup.js`; delegation controls in the header/dropdown have low direct overlap.
- **Options:** Keep the plan as it is / coordinate once its turn comes (or mark moot if `e2825bec7f77` finishes first).
- **Recommendation:** Re-check `session leads --all-projects` when Q4's turn comes; avoid the `handoffs` action name either way.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | 2026-12-14 | Whether visible handoff UI (active handoff indicator + Stop control in project chat and/or target thread) needs a designer mockup once Q1 settles the surfaces. | no | open |
| W2 | 2026-12-14 | `deriveSourceFacts` (`viewer/app/project-follow.js`) currently does not emit facts for `offer`, `check`, or `post_verify` cards; delegated threads need `offer` and broken `check` facts so the project lead wakes up when a thread asks to plan or hits a broken check. | no | open |
| W3 | 2026-12-14 | Follow-update read-only fence (`project-follow-delivery.js`, `machine/service.js:7953`, `project-lead-actions.js:184`, `cards.js:309`) must be scoped so a delegated follow-update turn can act on that delegated thread and escalate in project-lead chat, while non-delegated followed threads remain read-only. | no | open |
| W4 | 2026-12-14 | `PAIR_LIMIT` (20 messages/thread/hour on `wc.js project-lead message`) and how delegated threads handle loop protection vs escalating to Collin when a thread gets chatty. | no | open |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Planning mode: `thorough`. | Collin chose Thorough so permission boundaries, live-update actions, and restart recovery are designed up front. | user |
| D2 | Keep security/trust-boundary cards (`sudo`, `command`, `private_secret`, `reach`, `permit`) Collin-only (403 for project lead) and escalate them to Collin in project-lead chat when a delegated thread hits one. | Required by `IDEA.md` Constraints: safety-critical actions requiring Collin's direct approval cannot be silently bypassed. | defaulted |

## Spec

*(In progress — will be written as Open Questions settle.)*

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

- 2026-12-14: Created `PLAN.md` after mapping (`0b29a12eb`) and `IDEA.md` confirmation (`9a6d83ad9`).
