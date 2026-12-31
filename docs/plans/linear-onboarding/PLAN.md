---
slug: linear-onboarding
status: planning
created: 2026-12-31
---

# Let the project lead set up Linear and move the board over

**Idea:** `IDEA.md`. **Source map:** `MAP.md`.

## Open Questions

### Q2: What do "merge" and "drop" do to an item?
- **Context:** The only way to remove an item is archive, and there is no way to bring an archived one back. Archiving an opened thread stops its agents. `adds_to` already appends one item's text to an unopened stub.
- **Options:** only saved ideas can be merged or dropped; opened threads too; nothing is removed, only marked.
- **Recommendation:** only saved ideas. Opened threads can be created, linked or left alone. Existing Linear issues are never closed.

### Q3: Do the project lead's Linear setup tools need a confirmation each time?
- **Context:** Labels, teams, workflow states and projects are visible to the whole workspace.
- **Recommendation:** each one is confirmed by the user before it is created.

### Q4: Agree the mockups
- **Context:** The designer is drafting the setup page (Decision 6), its progress and stopped states, and the settings row.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Linear's free plan allows 250 issues and 2 teams | What the user sees when a move would pass or hits the limit; Linear does not document the error | no | |
| W2 | The hidden wake used for saved-idea placement is lost if the lead fails to start | Setup needs a saved record that survives this and restarts | no | |
| W3 | Write keys are kept 30 days | A setup paused for longer must not create again | no | |
| W4 | What an issue made from an item says, since teammates read it | Reuse what the board's own "create issue" sends, shown in the proposal | no | |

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

## Spec

Not written yet.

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
