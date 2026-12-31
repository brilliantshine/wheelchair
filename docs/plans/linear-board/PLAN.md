---
slug: linear-board
status: ready-for-review
created: 2026-12-30
---

# Connect project board items to Linear issues

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first.

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Board keys and Linear project keys can differ for the local machine (MAP.md, Board and identity) | One owner that turns a board into its Linear project | no | Settled: `linear-board/sync.js` goes from machine and project to each key; neither is derived from the other (Spec 12) |
| W2 | Permanent deletion gives no change event (MAP.md, Linear surface) | How a linked item learns its issue is gone | no | Settled: a trashed record, a failed find, or the hourly read of linked issues (Spec 11, 12) |
| W3 | Changes arrive for the whole workspace, not the chosen team or project | Filtering, and issues moved out of the chosen team or project | no | Settled: filtered on arrival; linked items stay when an issue moves away (Spec 12) |
| W4 | Issue records and filters have no creator | Add to reads | no | Settled: added to reads (Spec 3) |
| W5 | Removing a project and removing a saved idea were not fully traced | What happens to links and settings | no | Settled: `removeProject` and multi-repo deletion drop the entry (Spec 4). A saved idea is removed by archiving, which frees its issue (Spec 5) |
| W7 | A Linear project can include several teams, each with its own states, and a new issue needs a team | Matching per team, and which team a new issue goes to | no | Settled: matching per team, team choice when creating (Spec 4, 8) |
| W6 | Agents read the board through project-lead tools | Which Linear details agents see on it | no | Settled: D17 |

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Later parts build on these links | user |
| D2 | IDEA.md confirmed as written | | user |
| D3 | Open issues assigned to or created by the user, with no thread here, appear as cards in the normal lanes, marked with issue number and who has them | One place to see all work | user |
| D4 | Start on an issue opens the New thread screen filled in with its title and description; sending it links the issue and assigns it to the user | Issues are often short or written by someone else, so the user checks before an agent acts | user |
| D5 | Saving that filled-in screen for later links the issue without changing who has it | Saving an idea is not taking the work on; it matches "assigned when you send" | defaulted |
| D6 | Starting an issue a teammate has shows who has it, then lets the user take it over; there is no "start but leave it theirs" choice | Stops accidental grabs without blocking, and the name in Linear matches who is working | user |
| D7 | The issue is read again when the user sends. If its owner changed since the user looked, nothing starts until they choose Go back or Take it anyway. If someone else ends up with it afterwards, the thread keeps running and the card says who has it | Linear has no "only if still free" assignment, so a small gap remains and must be visible | defaulted |
| D8 | Lanes and Linear states follow each other both ways for items with an issue | Things only need moving once, the same way reassigning works | user |
| D9 | Lanes match by state type: Active = started, Up next = unstarted, Backlog = backlog and triage. Someday matches nothing unless the user picks a state for it. Project settings can change which state each lane sends | Works without setup, and Linear has no usual step meaning Someday | defaulted |
| D10 | Several Linear states can belong to one lane. A move is sent only when the issue's state is not already in that lane | Moving a card must not push In Review back to In Progress | defaulted |
| D11 | When an issue is finished or cancelled in Linear, a card that is only an issue leaves the board; a thread or saved idea stays and says so. Archiving or merging here does not finish the issue | Work here is never hidden by Linear; updating issues at major steps is the next part | defaulted |
| D12 | A category with no label of the same name stays on this board only, with a small note. It starts matching if such a label appears | Categories keep working with no setup; the project-lead part creates labels | user |
| D13 | Where a label of the same name exists (ignoring case), a linked item's category and that label follow each other both ways. Changing category removes the old matching label and adds the new one; other labels are never touched. An issue with several matching labels keeps its current category if it is one of them, else takes the first in board order | Same both-ways rule as lanes, without disturbing labels the board does not know | defaulted |
| D14 | A change made here is sent only if Linear still has the value the user saw; otherwise Linear's newer value stays and the user can try again | Waiting changes must not overwrite a teammate's newer one | defaulted |
| D15 | Linking changes nothing in Linear: the card takes the issue's owner, lane and category | Linking should never surprise teammates | defaulted |
| D16 | Issues the user creates by hand do not carry the "Written by an agent" line | The user wrote and approved the text; the line is for agent posts | defaulted |
| D17 | The project lead sees issue numbers, titles and owners on the board, and its moves of linked items reach Linear. It cannot assign, link, create or move issue cards in this part | Its board moves already act for the user; more tools belong to the project-lead part | defaulted |
| D18 | Links are stored on the thread record with their workspace | Follows the rule in `docs/plans/linear-workspaces/PLAN.md:179`, saves with the thread, and later parts need it there | defaulted |
| D19 | Mockups agreed: all 26 screens, question `bc4aaf24-d2f8-70fd-ebef-832b4a02cc6f`, group `ga-47423e94-7bb7-4b74-ac60-869b0fe089fa`, version `gv-994cd145-2db9-4ce3-898b-d327f0124757`. Ordered files in `docs/plans/linear-board/artifacts/`: `98b1025d-63d1-4db5-9f88-c0819cd544f8` `mockup-board-desktop-v2.html` Board · By priority · desktop 1280x900; `eb78b163-d91d-4beb-b880-1be0b3433d2d` `mockup-board-phone-v2.html` Board · By priority · phone 390x844; `a73ca021-a9fd-450f-a307-66378c67560e` `mockup-done-in-linear.html` Thread with finished Linear issue 1280x900; `aa7ef2d5-0b55-4fbf-bf92-8d509c36a026` `mockup-card-actions-v2.html` Linked card actions 1280x900; `13e6dd74-3104-4079-a980-cd5eb7a14740` `mockup-link-actions-v2.html` Unlinked card actions 1280x900; `795d1405-eb53-4175-b72e-06148e528553` `mockup-reassign-v2.html` Reassign issue 390x844; `443f637b-fc66-4fa8-aee3-a0ab178efd76` `mockup-link-issue-v2.html` Link an existing issue 390x844; `752298e7-936c-4cf5-b78b-a7db3f3ef0fe` `mockup-create-issue-v2.html` Create an issue 390x844; `96f580ad-37d8-4652-a2c0-181f90670636` `mockup-create-issue-multiple-teams.html` Create issue · multiple teams 390x844; `3efdea2a-95f4-4739-9524-09e821595e85` `mockup-unlink-v2.html` Unlink issue 390x844; `9e70d109-3952-4307-be38-3b1088e2491a` `mockup-take-warning-v3.html` Taking a teammate’s issue 390x844; `0eeaa1d1-93ae-47f5-a0f5-b4162c64380b` `mockup-new-thread-desktop-v2.html` New thread from an issue · desktop 1280x900; `eb7c2ba0-0db9-4ffb-abd0-47b02b0e945d` `mockup-new-thread-phone-v2.html` New thread from an issue · phone 390x844; `31a7a07c-e80a-4b00-8d8c-eb079023daf0` `mockup-take-changed-before-send.html` Issue taken before starting 390x844; `e3c50d0f-e1bf-46d9-bd1e-75fd05435bac` `mockup-take-changed-after-start-v2.html` Issue assigned to someone else after starting 1280x900; `e460e557-4e3b-433b-8714-41c0e01e388e` `mockup-offline-v2.html` Linear unreachable 1280x900; `71aa9727-f0b5-4de2-8b28-70370e9681b3` `mockup-signed-out-v2.html` Signed out of Linear 390x844; `7700ba8b-1271-459b-8300-b4184529de3d` `mockup-deleted-v2.html` Issue deleted in Linear 1280x900; `8001dc84-b8c1-4573-aca6-477cc6d03260` `mockup-refused-v3.html` Change refused 390x844; `a7618028-257f-4a4e-81c7-379109db7f23` `mockup-change-not-sent.html` Change not sent after Linear changed 390x844; `7e136584-86e5-4693-ab86-1c7719e733a2` `mockup-topic-v2.html` By topic · local category 1280x900; `3a6af6a3-1e86-45f4-be76-b41d64ae1f78` `mockup-settings-off-desktop.html` Linear settings · off · desktop 1280x900; `876e8c3c-b296-4222-a980-f87ffc80214e` `mockup-settings-off-phone.html` Linear settings · off · phone 390x844; `b0cc9d0e-c79a-488d-8c5a-1fcb738e6850` `mockup-settings-on-desktop-v3.html` Linear settings · on · desktop 1280x900; `e449de8d-0f0c-4276-9aca-b93086c287dd` `mockup-settings-on-phone-v3.html` Linear settings · on · phone 390x844; `d9ca7079-36a0-48d0-9695-d174c4cfcbb1` `mockup-settings-multiple-teams-v2.html` Linear settings · multiple teams 1280x900 | The user approved the whole set | user |

## Spec

### 1. Words used here

- **Board item**: a thread or saved idea, as today. **Issue card**: a Linear issue shown on the board with no item linked to it. **Linked item**: a board item with an issue.
- **Me**: the person signed in to this project's workspace (`identity().person`).
- **Followed set**: open issues in the chosen team or project that are assigned to or created by me. Open means the state type is not `completed`, `canceled` or `duplicate`, and the issue is not archived or trashed.
- **On**: the board's Linear switch is on and the project currently uses the workspace the switch was set for.

### 2. Owners

| Rule or saved state | Owner | Callers |
|---|---|---|
| Switch, followed team or project, lane matching, saved issues, people, states, labels, waiting changes and problems per project | `viewer/app/linear-board/store.js` (new), file `<stateDir>/linear/boards.json`, mode 0600 | the other `linear-board/` files |
| Which lane or category an issue belongs in, and what a lane or category change sends | `viewer/app/linear-board/match.js` (new, pure functions) | `sync.js`, `actions.js` |
| Reading the starting state, handling changes from Linear, hourly refresh, settled writes | `viewer/app/linear-board/sync.js` (new) | `linear-board/index.js` |
| Link, create, unlink, assign, take on, retry, dismiss | `viewer/app/linear-board/actions.js` (new) | routes, `threads.js` |
| Entry point `hub.linearBoard`, and joining Linear details onto a board | `viewer/app/linear-board/index.js` (new) | `hub.js`, `boards.js`, `threads.js`, `routes.js` |
| HTTP routes and input checks | `viewer/app/linear-board/routes.js` (new) | `viewer/app/routes.js` |
| The link itself: `thread.linear_issue = { workspace_id, issue_id }` | the thread record, written only by `linear-board/actions.js` and by thread creation in `threads.js` | everything that asks which issue an item has |
| Lane and category of every card, issue cards included | `viewer/app/boards.js`, `boards.json`; issue cards use the key `linear:<issue id>` | unchanged callers, `sync.js` |
| "Send only if this field is still what I saw", and user-written text without the agent line | `viewer/app/linear/writes.js` | `actions.js` |
| New issue fields and filters | `viewer/app/linear/reads.js` | `sync.js`, `actions.js` |

`viewer/app/linear-board/` holds board behavior; `viewer/app/linear/` stays the only code that talks to Linear. A browser never calls Linear, and `getBoard` never waits for it: it reads saved issues only.

### 3. Additions to the shared service

`reads.js`:
- Issue records gain `creator_id`. Issue filters gain `creator_id`, `mine` (a person id: assignee or creator), `open` (state type not completed, canceled or duplicate) and `text` (title contains, ignoring case; or the issue number when the text is `ABC-123` or digits).
- `workflowStates` records gain `position`; `labels` records gain `is_group`; new `projectTeams(id)` lists a Linear project's teams, paged like the other lists. `forProject` exposes it.

`writes.js`:
- `add` accepts optional `expect` on `updateIssue`: an object with any of `assignee_id` and `state_id` (string or null). Immediately before every send of that entry, the issue is read; if any named field differs, the entry settles as `conflict` without sending. An uncertain send keeps the existing reconcile rule: if the issue already matches the input it succeeded. `expect` is saved with the entry.
- `add` accepts optional `by_user: true` on `createIssue`; the description is then sent without the agent line. Without it, behavior is unchanged.

### 4. Project settings

In the project's Linear section, below the workspace, when a workspace is connected:
- **Switch**, off by default. Turning it on requires choosing what to follow: one team or one Linear project, from the workspace's lists (all pages, searchable).
- **Lane matching**, per team. One team when following a team; every team in the Linear project when following a project. Each lane has one chosen state to send, or "Not matched". Defaults: Active = the first `started` state by position; Up next = first `unstarted`; Backlog = first `backlog`; Someday = not matched. A state may be chosen for one lane only.
- Turning on creates and changes nothing in Linear.
- Turning off hides issue cards, owners and Linear notes, stops watching, and keeps links and choices. Changes already waiting are still sent.
- Changing what is followed keeps links; issue cards are rebuilt from the new choice.
- The switch belongs to the workspace it was set for. If the project uses another workspace, or none, the board behaves as off, and works again as before when the project returns to it (`docs/plans/linear-workspaces/PLAN.md:179`). Links to another workspace are kept and not shown.
- Removing the project (`removeProject`) or deleting a multi-repo project drops its entry in `linear/boards.json`.

### 5. What the board shows

`GET /boards` keeps its shape and adds, when On:
- `linear`: `{ on: true, state: 'ok' | 'offline' | 'ended', waiting, followed_name, url_settings }`. When not On: `linear: { on: false, available }`, where `available` says a workspace is connected.
- On linked items and issue cards: `issue: { id, identifier, url, title, assignee: null | { id, name, me }, status: 'open' | 'done' | 'deleted' | 'creating', waiting: bool, problem: null | { field, text_kind, name } }`.
- Issue cards as extra `items` with `id: "linear:<issue id>"`, `is_issue: true`, `title` from the issue, no thread fields, and `stage: "Linear issue"`.
- On each group, `local_only: true` when no usable label has its name.

Rules:
- One card per issue. An issue linked to a live (not archived) board item never has an issue card. After that item is archived, the issue shows as an issue card again if it is still in the followed set.
- Issue cards leave when the issue leaves the followed set. Linked items never leave because of Linear.
- An owner is shown as me, a teammate by name, or nobody, as in the mockups.
- Issue cards appear only on the board. They are not threads and never enter the Threads list, thread counts or agent lists.
- Search also matches issue number and owner name. The issue number opens the issue in Linear in a new tab.
- Items with no issue look and work as they do today, with Link an existing issue and Create an issue added to their menu when On.

### 6. Lanes and states

- Issue to lane: a state chosen for a lane in settings goes to that lane; otherwise by type: `started` to Active, `unstarted` to Up next, `backlog`, `triage` and any unknown type to Backlog.
- A change from Linear moves the card only when the issue's state differs from the last state the board applied and the new state's lane differs from the card's lane.
- A lane change here (drag, menu, project lead, opening an idea, thread start) on a linked item or issue card sends that lane's chosen state for the issue's team, with `expect` set to the state last shown. Nothing is sent when the issue's current state already belongs to that lane, or the lane is not matched. In that last case the card stays in the lane until the issue's state next changes in Linear.
- `boards.js` `change()` is the only writer of placement, so it reports lane and category changes to `hub.linearBoard` after saving, by comparing items before and after. Changes that `sync.js` makes are marked and never sent back.
- An issue finished or cancelled in Linear: its issue card leaves; a linked item stays in its lane with a "Done in Linear" or "Cancelled in Linear" note. If reopened, the note goes. Archiving, merging or finishing a thread sends nothing.

### 7. Categories and labels

- A category matches a label with the same name, ignoring case and surrounding spaces. A label of the issue's own team wins over a workspace label. Label groups never match. Only labels usable by the followed team or teams count.
- Moving a linked item or issue card to another category sends one change: remove the issue's labels that match any category on this board, add the new category's label if it has one. No other label is touched.
- From Linear: when the set of matching labels on the issue changed since last applied, the card keeps its category if that category is in the set, else takes the first match in board order. If the set became empty and the card's category had just lost its label, the card becomes Ungrouped. Otherwise it keeps its category.
- Creating, renaming or deleting a category never changes labels in Linear. Matching is worked out again after a rename.

### 8. Linking, creating, unlinking

- **Link**: search issues in the followed team or project by title or number, open ones first. Choosing one saves the link and writes nothing to Linear; the card takes the issue's owner, lane and category by sections 6 and 7. The item keeps its own title. An issue already linked to a live item on this board is refused: "Already linked to <title>." An item has at most one issue.
- **Create**: a form with title (from the item) and description (the saved idea's text for an idea; empty for a thread), both editable, and a team choice when the followed project has several teams. Nothing is sent before Create issue is pressed. It is sent with `by_user: true`, the followed project if any, the lane's state, and the category's label. The assignee is me for a started thread and nobody for a saved idea. The item shows "Creating issue…" until it settles. If Linear refuses, the item is unlinked again and says so, with Try again reopening the form with the same text.
- **Unlink**: removes only the link, after one confirmation. Nothing changes in Linear. If the issue is still in the followed set it becomes an issue card.
- These work on threads and saved ideas, not on the assistant or project-lead conversations.

### 9. Taking on an issue

- **Start** on an issue card opens `/wheelchair/app/new?machine&project&linear_issue=<id>`, filled in with title, a blank line and the description, and the card's category. It does not read, replace or clear the page's normal saved draft. If a teammate has the issue, the board first names them, with Cancel and Continue.
- Sending posts the usual create call with `linear: { issue_id, seen_assignee_id }`. The hub first reads the issue. If its owner is neither me nor `seen_assignee_id`, it answers 409 with the current owner, and creates nothing; the page offers Go back or Take it anyway, which sends again with the new `seen_assignee_id`. If the issue is already linked to a live item here, it answers 409 naming that item.
- Otherwise the thread is created with `linear_issue` in its first save, then one change is queued: assign to me and move to the Active lane's state (when the current state is not already in Active), with `expect` for both fields.
- If Linear cannot be reached for that first read, the thread still starts and the change waits; `expect` protects a teammate who took it meanwhile.
- **Save for later** creates the linked idea and sends nothing.
- **Opening a linked idea** from its page takes the issue on in the same way, with the same check and 409. When an agent or a waiting parent opens it, the issue is assigned to me only if nobody has it; if a teammate has it the thread opens and the owner is left alone.
- After start, if the owner changes from me to someone else through Linear, the card says "<name> has this now" with Take it back and Dismiss. The thread keeps running.

### 10. Reassigning

- A picker with Nobody, me, and the members of the issue's team, searchable. It works on linked items and issue cards, and sends the assignee with `expect` set to the owner shown when the picker opened.
- An issue I did not create leaves the board as an issue card once it is no longer mine; a linked item stays.
- A change made in Linear shows after the regular check, normally within about a minute.

### 11. When both sides change, and trouble

- Each waiting change is saved with its write key before it is queued, so a restart resends it under the same key and never twice. Write keys start `board:`; one `onSettled('board:')` handler settles them.
- While a field has a waiting change, the card shows the user's value marked as waiting, and records from Linear do not replace that field. Other fields update normally. A second change to the same field is sent after the first, with `expect` set to the first change's value.
- **Settled well**: the returned record becomes the saved issue.
- **Conflict**: Linear's value is shown, with "<name> has this now. Your change wasn't sent." (or the equivalent for a state), Try again and Dismiss. So a newer change in Linear is never silently overwritten.
- **Refused** (`not-allowed`, `invalid`, `linear-error`): the issue is read again, its value shown, with "Linear refused this change", Try again and Dismiss.
- **Try again** sends the same value with `expect` set to the value now shown.
- **Deleted**: a trashed record, or an issue that cannot be found, marks a linked item "Deleted in Linear" with Unlink issue. The item keeps its lane, category and work, and nothing more is sent for it. If restored in Linear, the mark goes. An issue card for it leaves. "Cannot be found" also covers lost access, so its text is "Deleted in Linear, or you no longer have access."
- **Unreachable**: the last known issues stay, a banner gives the number of waiting changes, and everything on the board still works.
- **Sign-in ended**: a banner links to project settings. Changes wait, and are sent after reconnecting as the same person.
- **Workspace changed or signed out**: the shared service drops waiting changes; their marks are cleared without a problem note.

### 12. Reading and refreshing

- One watcher per project that is On, named `board`. On `reset`, and when turned on or when the followed choice changes, read: my open issues in the followed set, every linked issue by id in groups of 50, states and labels for each followed team, and people. Build the whole result, then replace the saved state in one write. An interrupted read leaves the old state and is retried by the watcher.
- On an issue change: if it is linked, or now in the followed set, save it and apply sections 6 and 7; otherwise drop it. Comment changes are ignored. A change older than the saved record is ignored.
- Once an hour, and when the Linear settings section opens, read states, labels and people again, and read linked issues by id to notice permanent deletion.
- Matching an issue change to a board uses the watcher's machine and project; `boards.resolveProject` turns that into the board's own key. No other code may derive one key from the other.
- Work for one project is queued one at a time in `store.js`. A failure in one project never affects another.

### 13. Privacy and agents

- Sign-in details never reach these files, responses, logs or agents. Logs name an error kind, never issue text or people.
- The project lead's `board` action gets issue number, title, address, owner name and note for each card, passed through its existing text cleaning. It may move linked items, which changes Linear as a user move does. It cannot move issue cards, assign, link, create or unlink in this part.
- Handoff files and problem reports do not contain `linear_issue` or any saved issue. The handoff part adds the link later.
- Issue text reaches an agent only as part of a message the user sends, or a saved idea they made.

### 14. Routes

All under `/wheelchair/api/linear-board`, behind the same browser checks as other app writes; every body names `machine` and `project`; unknown fields are refused.

| Route | Does |
|---|---|
| `GET /settings`, `PUT /settings` | read or save the switch, followed choice and lane matching |
| `GET /choices` | teams and Linear projects to follow |
| `GET /issues?text=` | search for linking |
| `GET /issues/<id>` | one issue for the New thread screen, read from Linear when reachable, else saved |
| `GET /people?issue=` | people for the picker |
| `POST /link`, `/create`, `/unlink` | section 8, by thread id |
| `POST /assign` | section 10, by issue id |
| `POST /retry`, `/dismiss` | section 11, by issue id and field |

`PUT /boards/items/<id>` accepts `linear:<issue id>` for issue cards of that board and refuses any other unknown id as today. `POST /threads` and `POST /threads/<id>/open` accept the `linear` field of section 9. Update `viewer/app/API.md`.

### 15. Screens

`viewer/pages/project-board.js` keeps the board; the Linear dialogs and card parts go in a new `viewer/pages/board-linear.js` with `board-linear.css`; settings go in a new `viewer/pages/project-linear-board.js` mounted by `project-linear.js`. Dialogs trap focus, close on Escape and return focus. Quick manage works on issue cards. Follow the agreed mockups (below).

### 16. Not in this part

Issues for new threads by default, progress posts, comments, creating labels, states, teams or projects, handing threads over, due dates, priorities, and showing teammates' other issues.

### 17. Documentation

Update `viewer/AGENTS.md` (new files), `viewer/app/API.md`, and `docs/guide/` (what the board does with Linear, and its index), as `CONTRIBUTING.md` requires. Add the new files and tests to `test-support/test-map.json`.

### 18. Validation

Extend the Linear fake in `viewer/test/helpers/linear*.js` with creators, state positions, label groups, project teams and text search.

| Covers | Command |
|---|---|
| Section 3 | `npm --prefix viewer test -- test/linear-writes.test.js test/linear-client.test.js test/linear-fake.test.js` |
| Sections 6, 7 (pure matching) | `npm --prefix viewer test -- test/linear-board-match.test.js` (new) |
| Sections 4, 8 to 12, 14 (hub behavior, restarts, two people, offline, deletion, workspace change) | `npm --prefix viewer test -- test/linear-board.test.js` (new) |
| Section 5 and unchanged boards with Linear off | `npm --prefix viewer test -- test/project-board.test.js` |
| Section 13 | `npm --prefix viewer test -- test/linear-privacy.test.js` |
| Sections 5, 8 to 11 on screen, phone and desktop | `npm --prefix viewer run test:browser -- test/app-project-board.spec.js` |
| Section 4 on screen | `npm --prefix viewer run test:browser -- test/project-linear.spec.js` |
| Section 9, New thread screen | `npm --prefix viewer test -- test/app-new-thread.test.js test/app-new-stub.test.js` and `npm --prefix viewer run test:browser -- test/app-new-thread.spec.js` |
| Size and lint | `node test-support/code-checks.js` |
| Test map | `node --test test-support/test/*.test.js` |

Real Linear is not used by any automated check.

### 19. Mockups

Agreed set (D19), in order. Sizes are CSS pixels.

| File | Screen and state | Size |
|---|---|---|
| `docs/plans/linear-board/artifacts/mockup-board-desktop-v2.html` | Board · By priority · desktop | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-board-phone-v2.html` | Board · By priority · phone | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-done-in-linear.html` | Thread with finished Linear issue | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-card-actions-v2.html` | Linked card actions | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-link-actions-v2.html` | Unlinked card actions | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-reassign-v2.html` | Reassign issue | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-link-issue-v2.html` | Link an existing issue | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-create-issue-v2.html` | Create an issue | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-create-issue-multiple-teams.html` | Create issue · multiple teams | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-unlink-v2.html` | Unlink issue | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-take-warning-v3.html` | Taking a teammate’s issue | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-new-thread-desktop-v2.html` | New thread from an issue · desktop | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-new-thread-phone-v2.html` | New thread from an issue · phone | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-take-changed-before-send.html` | Issue taken before starting | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-take-changed-after-start-v2.html` | Issue assigned to someone else after starting | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-offline-v2.html` | Linear unreachable | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-signed-out-v2.html` | Signed out of Linear | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-deleted-v2.html` | Issue deleted in Linear | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-refused-v3.html` | Change refused | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-change-not-sent.html` | Change not sent after Linear changed | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-topic-v2.html` | By topic · local category | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-settings-off-desktop.html` | Linear settings · off · desktop | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-settings-off-phone.html` | Linear settings · off · phone | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-settings-on-desktop-v3.html` | Linear settings · on · desktop | 1280x900 |
| `docs/plans/linear-board/artifacts/mockup-settings-on-phone-v3.html` | Linear settings · on · phone | 390x844 |
| `docs/plans/linear-board/artifacts/mockup-settings-multiple-teams-v2.html` | Linear settings · multiple teams | 1280x900 |

Sample names and issues in them are made up. Where a mockup and sections 4 to 11 differ on behavior, the sections win.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A teammate assigning an issue in the instant between the last read and the send can be overwritten | Linear offers no "only if unchanged" write; both people then see the final owner | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-30

**Lanes:** pending; cross-family: pending.

**Input:** `a72b56bc32cabe78b735a11dc9120844087fc456`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-30: Looked at other threads. None in progress overlaps; the unopened idea "Make the project board scroll sideways" (233e27bf86aa) touches the same page.
- 2026-12-30: Checked Linear's published schema (linear/linear, `packages/sdk/src/schema.graphql`): issue creator, creator/number/title/state filters with `or`, state position, label groups and project teams all exist.
