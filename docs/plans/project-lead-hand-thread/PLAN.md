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

*(None — all open questions settled.)*

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | 2026-12-14 | Whether visible handoff UI (active handoff indicator + Stop control in project chat and/or target thread) needs a designer mockup once Q1 settles the surfaces. | yes | Promoted to Open Question "Agree the mockups" and designer started |
| W2 | 2026-12-14 | `deriveSourceFacts` (`viewer/app/project-follow.js`) currently does not emit facts for `offer`, `check`, or `post_verify` cards; delegated threads need `offer` and broken `check` facts so the project lead wakes up when a thread asks to plan or hits a broken check. | no | open |
| W3 | 2026-12-14 | Follow-update read-only fence (`project-follow-delivery.js`, `machine/service.js:7953`, `project-lead-actions.js:184`, `cards.js:309`) must be scoped so a delegated follow-update turn can act on that delegated thread and escalate in project-lead chat, while non-delegated followed threads remain read-only. | no | open |
| W4 | 2026-12-14 | `PAIR_LIMIT` (20 messages/thread/hour on `wc.js project-lead message`) and how delegated threads handle loop protection vs escalating to Collin when a thread gets chatty. | no | open |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Planning mode: `thorough`. | Collin chose Thorough so permission boundaries, live-update actions, and restart recovery are designed up front. | user |
| D2 | Keep security/trust-boundary cards (`sudo`, `command`, `private_secret`, `reach`, `permit`) Collin-only (403 for project lead) and escalate them to Collin in project-lead chat when a delegated thread hits one. | Required by `IDEA.md` Constraints: safety-critical actions requiring Collin's direct approval cannot be silently bypassed. | defaulted |
| D3 | Start handoffs directly from project-lead chat (no separate confirmation card when the target finish is clear; ask a clarifying question if vague). Auto-follow the thread, show an active handoff indicator with target finish and one-tap Stop button in both project chat and the target thread, and keep the delegation record reusable by part 3's scheduler. | Chosen by Collin (`6e8c82ba`): lowest friction when he already asked in chat, while keeping clear visibility and instant revocation on both surfaces. | user |
| D4 | Close all routine thread-driving action gaps for the project lead: open and edit unopened stubs, start follow-ups from `done` cards (`start-thread`), dismiss or `stop-and-restart` system `needs` cards, live-restart a stuck lead / retry failed delivery, and set verification level or board group on thread start or via a verification action. Keep destructive force-archiving (`archive-confirmed`) and the five security-boundary cards (`sudo`, `command`, `private_secret`, `reach`, `permit`) Collin-only. | Chosen by Collin (`924bce86`): lets the project lead drive a thread from stub to PR without stalling on routine buttons, while keeping destructive and trust-boundary actions under Collin's direct control. | user |
| D5 | Allow project chat to spin up dedicated read-only `researcher` helpers (running in the project lead's read-only sparse clone on the configured researcher tier/provider) for deep cross-repo, doc, or web research without clogging or blocking project chat. Coding stays strictly in threads. | Chosen by Collin (`531c0558`): keeps heavy background diagnosis out of project chat while preserving the read-only boundary above the code. | user |
| D6 | Overlap with e2825bec7f77: Keep our delegation and thread-action work in the shared project-lead files (`project-lead-actions.js`, `wc.js`, `protocol/app/project-lead.md`, `thread.js`, `assistant-popup.js`), using `delegate`/`delegations` so we do not collide with `e2825bec7f77`'s file-transfer `handoffs` action; `e2825bec7f77` was doing project-lead chat file attachments and transfers, not thread delegation. (overlap card 1e5e6eae-a7f4-43f5-92cb-e24a67bf39ec) | Chosen by Collin (`1e5e6eae`): overlap is small and sits in separate commands and header/dropdown UI areas. | user |
| D7 | Agreed mockups (question `0b94d638-f39f-452f-88de-5695ee55da8a`, group `ga-f7a01104-2c0f-4f76-a049-56a9df388253`, version `gv-3747c950-595b-4424-aadb-f34f6ca20a4b`): (1) `d49827a1-2d1f-4c3d-a390-11d35bf69db1` `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-desktop.html` "Followed threads dropdown (desktop)" 1280x800; (2) `031318d3-83a5-4413-b312-a21490c5c225` `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-phone.html` "Followed threads dropdown in popup (phone)" 390x844; (3) `c07edc71-8937-4fc8-9db5-c1390290f91f` `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-phone.html` "Target thread with active handoff (phone)" 390x844; (4) `f480bff2-40ad-45a0-834d-de82269a34ee` `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-desktop.html` "Target thread with active handoff (desktop)" 1280x800. | Approved by Collin (`0b94d638`). | user |

## Spec

### Mockups

| Path | Screen / State | Size |
|------|----------------|------|
| `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-desktop.html` | Followed threads dropdown (desktop) | 1280x800 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-followed-threads-phone.html` | Followed threads dropdown in popup (phone) | 390x844 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-phone.html` | Target thread with active handoff (phone) | 390x844 |
| `docs/plans/project-lead-hand-thread/artifacts/mockup-target-thread-desktop.html` | Target thread with active handoff (desktop) | 1280x800 |

*(Full Spec draft in progress — will be finalized before review.)*

### 1. Thread Delegation Model
- Collin asks the project lead in project-lead chat to take a thread through to an agreed finish (e.g., ready plan, approved plan, built PR, or merged/done, plus any user-stated boundaries). If the target finish is clear, the project lead activates delegation immediately via `wc.js project-lead delegate`; if vague, it asks a clarifying question first.
- Activating delegation automatically ensures an active follow subscription (`_project_follows[sourceId]`) on the target thread. Stopping delegation leaves the user able to stop independently (and optionally unfollow), while unfollowing a delegated thread or archiving it ends/retires the delegation cleanly.
- The delegation record is stored durably on the project-lead thread (parallel to `_project_follows[sourceId]` and protected from stale overwrites) and is structured so part 3's scheduler can reuse the same delegation contract.
- Both the project-lead `Followed threads` dropdown (full page and popup) and the target thread page show active delegation state, the agreed finish, and a one-tap **Stop** control so Collin can take back control immediately.
- Security/trust-boundary cards (`sudo`, `command`, `private_secret`, `reach`, `permit`) remain Collin-only (403 for project lead) and are escalated to Collin in project-lead chat when encountered on a delegated thread.

### 2. Routine Thread-Action Parity (Project Lead)
- **Cards:** Allow project lead to press `start-thread` on `done` cards (preserving `project-lead` attribution), `stop-and-restart` on system `needs` cards, and `dismiss` on dismissible system `needs` cards. Keep `sudo`, `command`, `private_secret`, `reach`, and `permit` blocked (403) and escalated to Collin.
- **Stubs & starting:** Add project-lead actions to open an unopened stub (`open-stub` with optional `start_now`) and edit an unopened stub's text/title (`edit-stub`). Extend `start` (and `save-idea`) to accept optional `verification` (`full` | `quick` | `skip`) and `group` (for `start`).
- **Recovery & settings:** Add project-lead actions for `verification` (`PUT`-equivalent on a thread's verification level), `live-restart` (for a live stuck lead), and `retry-delivery` (for an uncertain/failed chat delivery). Keep `archive-confirmed` Collin-only (existing safe `archive` remains available for clean/finished threads).

### 3. Read-Only Researcher Helpers in Project Chat
- Allow a project lead to start, list, and stop read-only `researcher` sessions (and only `researcher` — no workers, mappers, designers, reviewers, verifiers, or sub-leads).
- Each project-lead researcher runs in the project lead's read-only sparse clone (`project_lead_folder`, with no writable git worktree/branch), uses the configured researcher tier/provider, reports back to the project lead via normal researcher transcript-based `result` delivery, and is stopped by the project lead once its report arrives.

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
