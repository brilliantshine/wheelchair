---
slug: linear-onboarding
status: planning
created: 2026-12-31
---

# Let the project lead set up Linear and move the board over

**Idea:** `IDEA.md`. **Source map:** `MAP.md`.

## Open Questions

None waiting on the user.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Linear's free plan allows 250 issues and 2 teams | What the user sees when a move would pass or hits the limit; Linear does not document the error | yes | Decision 15 |
| W2 | The hidden wake used for saved-idea placement is lost if the lead fails to start | Setup needs a saved record that survives this and restarts | yes | Decision 12 |
| W3 | Write keys are kept 30 days | A setup paused for longer must not create again | yes | Decision 12 |
| W4 | What an issue made from an item says, since teammates read it | Reuse what the board's own "create issue" sends, shown in the proposal | yes | Decision 11 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan mode is thorough | Creates many shared issues at once | user |
| 2 | Overlap with 2ab380abd9d0: that thread gives new threads an issue and keeps issues current; this one covers items already on the board and Linear setup tools. It is doing that work now. | The confirmed IDEA.md leaves new threads to that part. Both use the board's existing link record, so one item never gets two issues | user |
| 3 | The sign-in keeps asking for read and write only; no admin scope is requested | Linear's docs require no admin scope for creating labels, teams, workflow states or projects. What matters is the person's own role and the workspace's settings. When Linear refuses, the user is told what an admin must do | defaulted |
| 4 | Every item in the proposal may also be left as it is | Finished or private items need not go to Linear | defaulted |
| 5 | Turning Linear on starts setup; a project where it is already on gets a way to start it from its Linear settings | Existing users would otherwise never see it | defaulted |
| 6 | The proposal is a setup page: every item with its suggested action, any row changeable by the user, one approve button. The hub saves the approved list and carries it out | Easiest to scan and fix in one place, and shows progress after an interruption | user |
| 7 | Only the user can approve on the setup page; the project lead can fill in and change a proposal but never approve it | An agent can press its own question card today, so a chat card would not prove approval | defaulted |
| 8 | Only saved ideas that were never opened can be merged or dropped. A merge adds the idea's text to the item kept, then archives it; a drop archives it. Opened threads can get an issue, be linked or stay as they are. Existing Linear issues are never closed | Clears duplicates without a bulk approval ending real work; archive has no undo | user |
| 9 | Every label, team, workflow state or project the project lead creates needs the user's press on a card showing exactly what will be created; one card can hold several. The hub creates them on that press, and only the user can press it | Teammates see the result and wheelchair has no undo for it | user |
| 10 | Mockups agreed: question 21623f75-fcf1-a0b3-c229-e5a2f871eab0, gallery version gv-8d47902f-ea4f-44c9-a0c9-af49189fa1a0, files in order under `docs/plans/linear-onboarding/artifacts/`: mockup-proposal-desktop-v4.html, mockup-proposal-phone-v4.html, mockup-comparing-desktop.html, mockup-progress-desktop-v2.html, mockup-progress-phone-v2.html, mockup-stopped-desktop.html, mockup-stopped-phone.html, mockup-finished-phone.html, mockup-settings-phone.html, mockup-chat-approval-phone.html | The user approved the exact set | user |
| 11 | The project lead writes each new issue's title and a short description a teammate can follow; the user can edit both before approving. No thread chat is copied. These issues carry the agent line | Teammates read them, and an agent wrote them (settles W4) | defaulted |
| 12 | The hub saves the setup and each row's reserved issue id and result, and runs approved rows itself, one at a time. A row whose item already has an issue is finished without creating | Survives restarts and long pauses without duplicates, and does not depend on the lead staying alive (settles W2, W3) | defaulted |
| 13 | A merge can only go into a saved idea that is being kept. An idea covered by an opened thread is dropped, or left | Only a saved idea can take added text | defaulted |
| 14 | Items that already have an issue are left out of the list, with a count | Nothing is left to do for them | defaulted |
| 15 | When active issues plus planned creates pass 250, the page says so before approval, worded for a workspace on the free plan. A refusal by Linear stops the setup and says what to do | The plan itself may not be readable (settles W1) | defaulted |

## Spec

Not written yet.

### Mockups

| Path | Screen | Size |
|---|---|---|
| `docs/plans/linear-onboarding/artifacts/mockup-proposal-desktop-v4.html` | Proposal ready | 1280 × 2200 |
| `docs/plans/linear-onboarding/artifacts/mockup-proposal-phone-v4.html` | Proposal ready | 390 × 2560 |
| `docs/plans/linear-onboarding/artifacts/mockup-comparing-desktop.html` | Still comparing | 1280 × 800 |
| `docs/plans/linear-onboarding/artifacts/mockup-progress-desktop-v2.html` | Moving | 1280 × 800 |
| `docs/plans/linear-onboarding/artifacts/mockup-progress-phone-v2.html` | Moving | 390 × 900 |
| `docs/plans/linear-onboarding/artifacts/mockup-stopped-desktop.html` | Stopped part way | 1280 × 900 |
| `docs/plans/linear-onboarding/artifacts/mockup-stopped-phone.html` | Stopped part way | 390 × 1200 |
| `docs/plans/linear-onboarding/artifacts/mockup-finished-phone.html` | Finished | 390 × 1000 |
| `docs/plans/linear-onboarding/artifacts/mockup-settings-phone.html` | Linear settings entry | 390 × 1100 |
| `docs/plans/linear-onboarding/artifacts/mockup-chat-approval-phone.html` | Create in Linear card, waiting and partly done | 390 × 1150 |

### Linear facts (from its public docs and schema)

- `issueLabelCreate`, `teamCreate`, `workflowStateCreate` and `projectCreate` each accept an optional `id`. What a repeated id returns is undocumented, so a retry looks the id up first.
- `viewer { role }` gives the person's workspace role. Workspace settings can limit team creation to admins; team settings can limit label and state changes to team owners.
- States: types `backlog`, `unstarted`, `started`, `completed`, `canceled`; names unique per team and type; 50 per team. Labels: 1–80 characters, no emoji; workspace or team.
- `searchIssues` allows 30 requests a minute; ordinary filtered issue lists, up to 250 a page, suit the comparison.
- Free plan: 250 unarchived issues and 2 teams.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- After the map: archive has no undo for any item (`viewer/app/threads.js:1006`); a project lead can archive an unopened stub with no confirmation in code (`viewer/app/project-lead-actions.js:340`). Stub text is appended only inside the stub card path (`viewer/app/cards.js:723`).
- A project lead can press its own question card; proof that the user pressed is `answered_by` being absent (`viewer/app/project-memory-proof.js:29`).
- `reach.allow` is the smallest example of the hub acting on a press (`viewer/app/threads.js:1482`).
- 2ab380abd9d0 leaves threads that exist when its switch turns on to this plan. It will likely split the reserve step out of `create` in `viewer/app/linear-board/actions.js`; whoever merges second takes the other's version.
