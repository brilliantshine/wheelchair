---
slug: project-lead-thread-updates
status: ready-for-review
created: 2026-12-13
---

# Follow thread updates as they happen

**Idea** [IDEA.md](IDEA.md)

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough planning. | This feature supplies updates for the next package part. | user |
| D2 | Confirm the scope in IDEA.md. | Following and update delivery are the first package part. | user |
| D3 | Save typed update facts on the source thread and follow and delivery state on the project-lead conversation. Reuse the existing delivery queue. | The source can save an update with the change that produced it. The conversation keeps one follow list and survives replacement lead sessions. | defaulted |
| D4 | On first follow, include still-open decisions and blockers, then deliver new qualifying events. | The project lead learns what needs attention immediately and avoids replaying closed history. | defaulted |
| D5 | Let an update wake an idle lead and use one bounded recovery attempt after an unexpected end. Respect explicit stops, disabled settings and machine or account holds. | Updates should arrive without a new chat message. Deliberate stops and failed recovery have a durable place to hold pending work. | defaulted |
| D6 | Keep project-lead chat quiet. | Followed updates reach the project lead in the background. Collin can ask for a recap when wanted. | user |
| D7 | Approve the followed-thread mockups. | Use the approved phone and desktop screens for the list. | user |

D7 approval question `9e2aebe3-5a23-4f2d-bd08-9858125a0a01`, group `ga-c6460f19-8384-478a-b6ae-b3c2581fc8f0`, version `gv-0c0962be-8635-4bf3-ae8f-093af34211b4`. Ordered files below.

| ID | Path | Title | Width | Height |
|---|---|---|---|---|
| `8ddd26a0-fd74-41e2-8b18-bcad9bbd59d7` | `docs/plans/project-lead-thread-updates/artifacts/mockup-phone-chat.html` | Project lead chat — followed threads control | 390 | 844 |
| `d8d733f1-fb19-4540-892d-6bd4de346177` | `docs/plans/project-lead-thread-updates/artifacts/mockup-phone-empty.html` | Project lead chat — empty followed list | 390 | 844 |
| `9594be26-de3d-4f10-bd52-7c9ae96f512b` | `docs/plans/project-lead-thread-updates/artifacts/mockup-desktop-list.html` | Project lead conversation — followed threads | 1280 | 800 |

## Spec

### Settled scope

- Follow and unfollow specific threads through the project lead, within its own project.
- Deliver questions that need an answer, blockers, and completion when they occur. Retain subscriptions and updates pending delivery across restarts.
- Give Collin a place to see which threads are followed. Project-lead chat shows no automatic entries or unread indicators for followed updates. Collin can ask the project lead for a recap and open a source thread for details.
- Update the relevant user guide page and its index for the new behavior.

### Follow actions and project scope

- Add `project-lead follow <thread>`, `unfollow <thread>`, and `follows` through the existing project-lead command and route. A follow starts on the user's instruction in project-lead chat. Repeated follow or unfollow of the current state returns the committed membership without a duplicate change. Bind stale retries to their operation or expected generation so they cannot change a later follow.
- Resolve both ends through the existing project-lead extension points, using canonical machine plus normalized project identity, including the multi-repo group key. Validate at action, intake, and reservation time. Exclude special conversations, unopened stubs, archived threads and threads frozen by handoff. Individual member repositories do not inherit the group's subscriptions.
- Write a generation and baseline to the project-lead conversation from the same committed source snapshot. Include decisions and blockers still open at that point. A later source change is eligible even if it commits before the destination baseline is saved. A new generation after unfollow uses a fresh baseline. Earlier closed decisions and earlier completions stay out of the new follow.
- Unfollow cancels that generation's unreserved updates. A reservation already made can settle for its old generation. After unfollow, query uncertain admissions and cancel work proven unsent without resubmitting. Archive, a completed handoff, deletion, and a change of project retire the follow and cancel its unreserved updates. Pause during an in-flight handoff and resume on abort. A locally imported thread can be followed as a new identity.

### What produces an update

- Capture transitions into a question or other app-recognized decision that needs the user, a new needs card or actionable lead blocker (failed start, permission, sign-in, usage hold, or actionable ended or failed lead), and accepted completion. Reuse existing open/closed and blocker classification where it matches. Record thread Done, canonical merge success, and live package completion for a followed package. Denote merge later as a distinct milestone when Done was already reported. Collapse Done already known merged in the same write into the merge milestone. Ignore restored or imported completion history.
- Store structured facts with durable identities for card, completion, and recurring blocker episodes, ordered by a source-local sequence. Collapse repeat observations and overlapping signals for the same blocker. A blocker that clears and recurs produces a new fact. Chat, progress, worker results, terminal text, and unrelated session changes never trigger updates. Follow behavior works with the personal assistant turned off.
- When a queued update's decision or blocker has since cleared, describe it as an earlier event that no longer needs attention. Use only server-chosen labels and validated IDs. Detailed reads remain available through the scoped thread action.

### Save, deliver, and recover

- Save source facts atomically with the thread change through both hub writes. Preserve the journal across stale full saves. Schedule reconciliation after the write, outside thread and settings locks. Reconcile from disk at hub startup, on relevant writes and ready or restart transitions, and on bounded background retry. Keep pending updates regardless of age. Compact source facts only with durable proof they are outside every active intake range.
- Under the destination thread lock, copy newly eligible facts into pending records and advance the observed-through cursor in the same save. Deduplicate by project-lead conversation, source, follow generation, and fact identity. Preserve each source's event order. After a crash, reconstruct from disk and reuse the same identifiers.
- Deliver through the existing idle-only queue after already queued user work. Reserve each update once with a recorded attempt identity before calling the machine. Honor ready, typing, permission, usage, and transport holds. Keep the update pending until positive admission evidence ties it to the matching attempt. Settle that attempt and remove its queue entry atomically from the destination record. A missing reply triggers receipt reconciliation with the same attempt. A fresh session may try delivery once there is evidence the old attempt was never admitted. Use the existing ambiguous-input hold on transports without enough evidence.
- Wake a live idle lead for an update. For an eligible lead that ended unexpectedly, use one recovery attempt through the existing start machinery, persisted before calling the machine. A failed or interrupted attempt leaves updates pending for a manual restart or existing user-message recovery. Explicit stop, disabled project leads, disconnected machine, or unavailable project prevents automatic starts. Keep pending updates for recoverable holds and drain after the lead becomes ready. A new update does not clear a stop or keep retrying a failed automatic start.
- Save update provenance on the queue item and its submission. A trusted app-created update is informational. Hide its agent input and reply in user chat, and exclude its queue entries from user counts and user queue actions. Deny state-changing project-lead actions and cards in the update turn, including delayed replay and a still-uncertain submit. The next actual user turn retains its existing authority. Keep project and privilege checks on all routes. Keep updates pending for running sessions that lack the updated role and transport contract until safe delivery is possible.

### Followed threads list

- Make Following available in the project-lead popup and full project-lead conversation. Show a project-scoped list of active follows, with each source thread's current title and a link to open it. Show a distinct loaded-empty state and allow the user to retry a failed load. Reading the list does not start a session. Following and unfollowing in chat should be visible the next time the list is opened or refreshed. Use the approved layouts and ordinary accessible button, link, focus, and overlay behavior.

### Mockups

| Path | Screen/state | Size |
|---|---|---|
| `docs/plans/project-lead-thread-updates/artifacts/mockup-phone-chat.html` | Project-lead popup with Following control | 390 × 844 |
| `docs/plans/project-lead-thread-updates/artifacts/mockup-phone-empty.html` | Project-lead popup with empty list | 390 × 844 |
| `docs/plans/project-lead-thread-updates/artifacts/mockup-desktop-list.html` | Full project-lead conversation with populated list | 1280 × 800 |

### Focused verification

- `npm --prefix viewer test -- test/project-lead.test.js test/assistant.test.js test/protocol-rules.test.js`. Exercise current and new facts, assistant off, project identity, durable intake and receipt paths, user queue ordering, recovery with and without a restart, unfollow races, and update-turn authority.
- `bash machine/test/run.sh machine/test/project-lead.test.js machine/test/lead-input.test.js`. Exercise the authenticated relay, supported receipt paths and ambiguous fallback, dropped replies and delayed replay, and session replacement.
- `npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js`. Cover the agreed entry points, list load and reload, links, empty state, and the absence of automatic chat entries and unread indicators in the appropriate popup and full-thread specs.
- Update `protocol/app/project-lead.md` and marker guidance in `protocol/app/cards.md` as needed. Update `docs/guide/assistant-and-project-lead.md`, its index, and guide source references affected by moved lines.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-13

**Lanes:** intent gpt / gpt-6.2-sol, mechanics gemini / gemini-4-neon. Cross-family: yes.

**Input:** `ef6ddb95242e1b792d1db2cc0489395d19b5b059`. **State:** reserved.

**Changed since prior round:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Background restart can retract open questions or add a visible restart entry (threads.js:687–703). | Pending | |
| Intent | major | The recap has no durable query for delivered facts, including cleared blockers (assistant-actions.js:65–69,94–109). | Pending | |
| Intent | major | Legacy providers lack an explicit supported delivery or paused outcome (lead-input.js:49–58,400–403). | Pending | |
| Intent | minor | Add the name-guard test selected for viewer app and page changes (test-support/test-map.json:260–272). | Pending | |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
