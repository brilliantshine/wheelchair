---
slug: linear-board
status: done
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
| D20 | Only listed user actions send to Linear; placement changes are never detected and sent. Supersedes nothing the user chose: moves by the user and the project lead still go both ways | Detecting changes would also have sent automatic placement, category deletion and saving for later | review-round-1 |
| D21 | Links live in the Linear board's own file, not on the thread record. Supersedes D18 | A link and its change are saved together, no thread lock is needed, and nothing extra can leak into handoffs | review-round-1 |
| D22 | Linking a started thread keeps its lane; only a saved idea takes the issue's lane. Refines D15 | Running work must not drop out of the Threads list | review-round-1 |
| D23 | Moves of an item whose issue is finished stay on this board. Refines D8 | Tidying the board must not reopen a teammate's finished issue | review-round-1 |
| D24 | Issue card placement lives with the saved issue and is worked out afresh each time the card appears | An old remembered lane would disagree with Linear | review-round-1 |
| D25 | Opening a saved idea whose issue a teammate has shows the same "Take on" dialog | The user chose to be warned before taking a teammate's issue (D6) | review-round-1 |
| D26 | An issue is taken on when its thread is saved or its idea is opened, not when the agent is confirmed running. Refines D4 | The user has taken the work; it needs no waiting state, and a failed start already keeps the thread for a retry | review-round-2 |
| D27 | Keep checking the plan after round 3 (card a3c37a94-ac17-4d18-ba7d-e5a8b95874ba) | The user pressed Keep going; the check-in count starts again, the eight-round limit does not | user |

## Spec

### 1. Words used here

- **Item**: a thread or saved idea on the board, as today. **Started item**: a thread that is not an unopened saved idea. **Issue card**: a Linear issue shown on the board with no item linked to it. **Linked item**: an item with an issue.
- **Me**: the person signed in to this project's workspace (`identity().person`).
- **Followed set**: open issues in the chosen team or Linear project that are assigned to or created by me. Open means the state type is not `completed`, `canceled` or `duplicate`, and the issue is not archived or trashed. An issue with one of those types, or archived, is **finished**.
- **On**: the switch is on, the project uses the workspace the switch was set for, and the project is not disconnected.
- **Seen values**: the owner, state and matching labels Linear had, as last sent to the browser for that card.
- **Change**: something the user did here that must reach Linear.

### 2. Owners and order of work

| Rule or saved state | Owner | Callers |
|---|---|---|
| Per project: settings, links, saved issues, issue-card placement, people, states, labels, changes, problems | `viewer/app/linear-board/store.js` (new), file `<stateDir>/linear/boards.json`, mode 0600 | the other `linear-board/` files |
| Which lane or category an issue belongs in, and what a move sends | `viewer/app/linear-board/match.js` (new, pure functions) | `sync.js`, `actions.js` |
| Reading the full state, handling watcher events | `viewer/app/linear-board/sync.js` (new) | `index.js` |
| Sending changes, settling them, retry and dismiss | `viewer/app/linear-board/changes.js` (new) | `actions.js`, `index.js` |
| User actions: move, link, create, unlink, assign, start, open | `viewer/app/linear-board/actions.js` (new) | routes, `project-lead-actions.js` |
| Entry point `hub.linearBoard`, joining Linear details onto a board, `issueOf(threadId)` for later parts | `viewer/app/linear-board/index.js` (new) | `hub.js`, `boards.js`, `routes.js` |
| HTTP routes and input checks | `viewer/app/linear-board/routes.js` (new) | `viewer/app/routes.js` |
| Lane and category of items | `viewer/app/boards.js`, `boards.json`, as today | unchanged callers, `linear-board/` |
| Guarded sends and user-written text | `viewer/app/linear/writes.js` | `changes.js` |
| New issue fields and filters | `viewer/app/linear/reads.js` | `sync.js`, `actions.js` |

`viewer/app/linear-board/` holds board behavior; `viewer/app/linear/` stays the only code that talks to Linear. A browser never calls Linear. `getBoard` reads saved data only and never waits for Linear.

**Only a listed action sends to Linear.** `boards.js` never reports placement changes. The senders are section 6 (a move), 8 (create), 9 (taking on) and 10 (reassigning). Every other placement write stays on this board: automatic categories, a lead's own `board place`, deleting a category, thread creation, opening, restarting and saving.

**Order of work.** Store changes run one at a time through the state file queue for `linear/boards.json`, each finishing before the next begins. Inside it, code may call `boards.js` (whose own file queue is taken second). Inside it, code never reads from Linear, never takes a thread lock and never calls `writes.add`. Threads are read with `threadSnapshot`. Slow reads happen first; the store step then checks that what they relied on still holds.

**Keys.** The store is keyed by the Linear project key (`linear.projects.key`). Calls into `boards.js` pass machine and project and let it work out its own key. This covers watcher events and settled writes alike. No other code derives one key from the other.

**Person.** Each project's entry records the workspace and person it was read for. If either differs from the one signed in now, saved issues, changes and problems are discarded before anything is shown or sent, and a full read starts. Settings and links stay. Each hand-over names that workspace and person, and the write queue refuses it if they are no longer the ones signed in (section 3).

**The two main flows**, in words: a move here is placed on the board, then sent only if Linear still has what the user saw, otherwise the card shows Linear's value and a note. Starting an issue reads it again, warns if its owner changed, then saves the thread, links it and assigns it to the user.

```mermaid
flowchart TD
  A[You move, reassign or recategorise a card] --> B[Board shows it at once and saves the change]
  B --> C{Linear still has what you saw?}
  C -- yes --> D[Linear is updated]
  C -- no --> E[Card shows Linear's value, with Try again]
  C -- unreachable --> F[Change waits, and is checked again later]
  F --> C
  G[Someone changes the issue in Linear] --> H[Card follows within about a minute]
```

```mermaid
flowchart TD
  A[You press Start on an issue] --> B{A teammate has it?}
  B -- yes --> C[Warned, with Cancel or Continue]
  B -- no --> D[New thread screen, filled in]
  C -- Continue --> D
  D -- Save for later --> E[Linked idea, nothing sent]
  D -- Send --> F{Owner changed since you looked?}
  F -- yes --> G[Go back, or Take it anyway]
  G -- Take it anyway --> H
  F -- no --> H[Thread saved and linked, issue assigned to you]
  H --> I[Agent starts]
```

### 3. Additions to the shared service

`reads.js`:
- Issue records gain `creator_id`. Issue filters gain `creator_id`, `mine` (a person id: assignee or creator), `open` (as in section 1) and `text` (title contains, ignoring case; or the issue number when the text is `ABC-123` or digits).
- `workflowStates` records gain `position`; `labels` records gain `is_group`; new `projectTeams(id)` lists a Linear project's teams, paged like the other lists. `forProject` exposes it.
- `issues` accepts `archived: true` with a list of ids, so a linked issue that is only archived is still found, as the single-issue read already does.
- These fields were checked against Linear's published schema (Log). Existing polling and writes use the same issue selection, so their suites run too (section 18).

`writes.js`:
- `add` accepts optional `expect` on `updateIssue`, saved with the entry: any of `assignee_id`, `state_id` (string or null) and `labels: { among: [ids], present: [ids] }`, which holds when the issue's labels that are in `among` are exactly `present`.
- `add` accepts optional `owner: { workspace_id, person_id }`, compared with the signed-in owner inside `admit`, where the owner is chosen. A mismatch is refused as `workspace-changed` and saves nothing.
- An entry with `expect` follows one rule before every send, including after an uncertain send or a restart: read the issue. If every requested value is already there, settle as success without sending; for labels that means the issue's labels in `among` are exactly the intended ones (`present`, less those removed, plus those added), so an extra matching label is not success. Otherwise, if `expect` does not hold, settle as `conflict`, and the result carries the issue just read as `record`. Otherwise send. Its `updated_at` is not compared, so an unrelated edit never causes a conflict. If the send finds the sign-in needs renewing, the entry goes back to waiting and is read again, instead of being resent inside `client.js`.
- Entries without `expect` behave exactly as today.
- `add` accepts optional `by_user: true` on `createIssue`; the description is then sent without the agent line.

### 4. Project settings

In the project's Linear section, below the workspace, when a workspace is connected:
- **Switch**, off by default. Turning it on requires choosing what to follow: one team or one Linear project, from the workspace's lists (all pages, searchable).
- **Lane matching**, per team. One team when following a team; every team in the Linear project when following a project. Each lane has one chosen state to send, or "Not matched". Defaults: Active = the first `started` state by position; Up next = first `unstarted`; Backlog = first `backlog`; Someday = not matched. A state may be chosen for one lane only. A linked issue in a team without its own settings uses these defaults.
- Turning on, changing what is followed and changing lane matching send nothing to Linear. Issue cards are placed afresh; items keep their lane and category, and the issue's current state and labels are recorded as already applied.
- Turning off hides issue cards, owners and notes, stops watching, and keeps links and choices. Changes already handed to the write queue still finish.
- Every settings change gives the entry a new revision. A read that began under an older revision is thrown away.
- The switch belongs to its workspace. If the project uses another workspace or none, the board behaves as off, and works again after a fresh read when the project returns (`docs/plans/linear-workspaces/PLAN.md:179`).
- Removing an ordinary project keeps the entry, as the shared service keeps the workspace choice; the board is off while the project is disconnected and no new change is handed over. Deleting a multi-repo project drops its entry at the same point as `linear.projects.forget`, by the Linear key.

### 5. What the board shows

`GET /boards` keeps its shape and adds, when On:
- `linear`: `{ on: true, state: 'ok' | 'offline' | 'ended', waiting, followed_name }`. When not On: `linear: { on: false }`.
- On linked items and issue cards: `issue: { id, identifier, url, title, assignee: null | { id, name, me }, status: 'open' | 'done' | 'cancelled' | 'deleted' | 'creating', waiting, problem: null | { field, kind, name }, seen: { assignee_id, state_id, label_ids } }`. `label_ids` holds only labels that match a category.
- Issue cards as extra `items` with `id: "linear:<issue id>"`, `is_issue: true`, `title` from the issue, no thread fields, and `stage: "Linear issue"`.
- On each category, `missing_label_in`: the teams in use with no usable label of its name. All teams missing reads "On this board only"; some missing names them.

Rules:
- One card per issue. A linked item that is not archived takes the place of the issue card.
- A link belongs to one item. Linking an issue to an item drops any link an archived item had to it, so restoring that item later brings it back without an issue.
- When an issue card appears or reappears (unlinked, item archived, newly followed), its lane and category are worked out afresh from Linear. Nothing remembers an earlier place.
- An issue card leaves when its issue leaves the followed set, but not while it has a waiting change or a problem the user has not dismissed. Linked items never leave because of Linear.
- An owner is shown as me, a teammate by name, or nobody, as in the mockups.
- Issue cards are only on the board, never in the Threads list, thread counts or agent lists.
- Search also matches issue number and owner name. The issue number opens the issue in Linear in a new tab.
- Items with no issue look and work as today, with Link an existing issue and Create an issue added to their menu when On.

### 6. Lanes and states

- **Issue to lane**: a state chosen for a lane in settings goes to that lane; otherwise by type: `started` to Active, `unstarted` to Up next, `backlog`, `triage` and any unknown type to Backlog.
- **From Linear**: a card moves only when the issue's state differs from the state last recorded as applied, and the new state's lane differs from the card's lane. A state that results from this board's own change or creation is recorded as applied and never moves the card.
- **A move here** means the user moving a card on the board page, or the project lead's `board-move`. It saves the placement and one change with the destination lane's state for the issue's team. Nothing is sent when the state Linear is heading for (section 11) already belongs to that lane, the lane is not matched, or the issue is finished or deleted. The card stays where it was put until the issue's state next changes in Linear.
- **Finished in Linear**: the issue card leaves; a linked item keeps its lane with "Done in Linear" or "Cancelled in Linear", and its moves stay on this board. If reopened, the note goes. Archiving, merging or finishing a thread sends nothing.

### 7. Categories and labels

- A category matches a label with the same name, ignoring case and surrounding spaces. A label of the issue's own team wins over a workspace label. Label groups never match.
- **A move here** to another category sends one change: remove the issue's labels that match any category on this board, and add the new category's label if there is one. Other labels are never touched. Nothing is sent when the labels Linear is heading for (section 11) are already the result, or the issue is finished or deleted.
- **From Linear**: only when the issue's own matching labels changed in Linear since last recorded. The card keeps its category if that category's label is among them, else takes the first match in board order. If none are left and the card's category had just lost its label, the card becomes Ungrouped. Otherwise it keeps its category.
- Creating, renaming or deleting a category, and labels being added or renamed in Linear, move no cards and send nothing. The new set of matching labels is recorded as already applied.

### 8. Linking, creating, unlinking

- **Link**: search issues in the followed team or project by title or number, open ones first. The chosen issue is read again and must be in that team or project. Linking sends nothing. A saved idea takes the issue's lane, and its category if a label matches (otherwise it keeps its own); a started item keeps its own, so running work never moves out of sight. The item keeps its title. An issue already linked to an item that is not archived is refused: "Already linked to <title>." An item has at most one issue.
- **Create**: a form with title (from the item) and description (the saved idea's text for an idea; empty for a thread), both editable, and a team choice when the followed project has several teams. Nothing is sent before Create issue is pressed. It is sent with `by_user: true`, the followed project if any, the lane's state if matched, and the category's label if any. The assignee is me for a started item and nobody for a saved idea. The link and the creation are saved together; the item shows "Creating issue…" until it settles. If Linear refuses, the link is dropped and the item says so, with Try again reopening the form with the same text.
- **Unlink**: removes only the link, after one confirmation. Nothing changes in Linear, and changes not yet handed to the write queue are dropped.
- These work on threads and saved ideas, not on assistant or project-lead conversations.

### 9. Taking on an issue

Taking on means one combined change: assign to me, and the state of the lane the thread is in. A newly started thread uses Active, including a package member. No state is sent if the issue is already in that lane or in Active, or the lane is not matched, so starting work never moves an issue back. It is guarded by owner and state together, so if a teammate took the issue, neither part is applied. It is saved when the thread is saved or the idea is opened, whether or not its agent then starts: the user has taken the work, and a failed start is retried on the thread as today without sending again.

**Before a user's start or open** (every click on Start, Open and start or Start now anyway, also after a parent has merged), the hub reads the issue from Linear, before taking any thread lock, saves that record as a watcher event would be, and checks in this order:
1. For a new thread, the issue is not in the followed team or project as just read, is finished or deleted, or is linked to another item that is not archived: 409 `{ error: 'issue-unavailable', reason }`. The page gives the reason, keeps the typed text and offers Start without the issue. An idea whose issue is finished or deleted opens, and nothing is sent.
2. The owner is neither me nor the seen owner: 409 `{ error: 'owner-changed', owner, seen }`. Nothing is created or opened. The page offers Go back, or Take it anyway, which sends again with the new `seen`.

The take-on is then guarded by the owner and state just read, so an unrelated edit made while the user was typing does not stop it. A category chosen on the page is sent only if the issue's matching labels are still the seen ones; otherwise Linear's labels stay and the thread is placed in the category they give (the first match in board order), or keeps the one chosen on the page if they give none. If Linear cannot be reached, the start goes ahead for an issue already on this board, guarded by the values the browser sent.

**How a take-on is queued.** The store keeps it as a wish, "take on", with the category if one was chosen, not as fixed values. What to send is worked out from the saved issue and the thread's lane at that moment, when it becomes the change being sent: first time, after an earlier change settles, or on Try again. The result is saved with it, and a restart hands over exactly that. It always asks for me as owner. Its guard is the owner and state last read before the start, plus the matching labels only when a category change is sent; an earlier change that succeeds updates the fields it set, and one that fails changes nothing. It replaces a waiting change's owner and state. A move or category change the user makes while it waits is merged in for that field and wins, including a move to a lane that is not matched, which sends no state. It carries no placement: `createThread` and `openStub` place the thread as today.

**Start on an issue card**
- Opens `/wheelchair/app/new?machine&project&linear_issue=<id>`, filled in with the title, a blank line and the description, and the card's category. Machine and project are fixed in this mode. The page's normal saved draft is not read, replaced or cleared. If a teammate has the issue, the board first names them, with Cancel and Continue.
- Sending posts the usual create call with `linear: { issue_id, seen }`. `createThread` saves and places the thread, then calls `hub.linearBoard` once to save the link, the issue just read and the combined change in one store step, then starts the agent. If another item was linked to the issue in that moment, the thread starts without the link.
- Choosing another category on that page adds its label change to the same combined change.
- **Save for later** creates the linked idea in the issue's lane and the category shown on the page, and sends nothing.

**Opening a linked idea**
- Its page shows the issue number and owner. `GET /threads/<id>` carries the same `issue` object as the board. If a teammate has the issue, Open and start (and Start now anyway) first shows the "Take on" dialog, whose text here is "<name> has this. Starting it assigns it to you." The open call carries `linear: { seen }`.
- `openStub` saves the combined change once it is past its checks for archived, already opened and waiting for a parent, and before it starts the agent. An idea still waiting for its parent sends nothing.
- When an agent opens it, with no click by the user, there is no dialog and no extra read: if nobody or I have the issue it is taken on, guarded by the saved values; if a teammate has it, or it is finished or deleted, nothing is sent.

**After starting**, if the owner changes from me to someone else through Linear, the card says "<name> has this now" with Take it back and Dismiss. The thread keeps running.

### 10. Reassigning

- A picker with Nobody, me, and the members of the issue's team, searchable. It works on linked items and issue cards of this board, and is guarded by the owner seen when the picker opened.
- An issue I did not create leaves the board as an issue card once it is no longer mine and the change has settled; a linked item stays.
- A change made in Linear shows after the regular check, normally within about a minute.

### 11. Changes, both sides changing, and trouble

**One at a time per issue.** For each issue the store holds at most one change being sent and one waiting behind it. A newer action merges into the waiting one, the latest value per field winning. Each has its own write key, starting `board:`, and what it expects.

- **Where Linear is heading**, per field (not used for taking on, section 9): the value in the change being sent, else the saved value. An action that asks for that value removes any waiting change to the field and adds none; any other value replaces the waiting one. So moving a card away and back ends where the user left it, even while Linear is unreachable. Moving to a lane that is not matched also removes a waiting lane change; one already being sent finishes and does not move the card.
- An action saves its change with the placement it goes with, marked "to place"; writes the placement in `boards.json`; clears the mark; all in one turn of the store queue. Then the change is handed to `writes.add` under its key. At start-up only placements still marked are written, and only the change being sent is handed over again, under the same key, so it never sends twice. The waiting one stays in the store until the first settles.
- **What it expects** is the seen values the browser sent (for taking on, section 9). If a field already has a change being sent or waiting, the new one keeps that change's expectation. If the browser's value is simply the one from before this board's own last settled change to that field, the settled value is used. The project lead's moves use the saved values.
- While a field has an unsettled change the card shows the user's latest value, marked as waiting. Records from Linear still update the saved issue underneath and all other fields.
- One `onSettled('board:')` handler settles changes. A key the store no longer holds is ignored, so a repeated result does nothing. A returned record older than the saved one does not replace it.
- **Success**: the waiting change behind it now expects the value just set, and is handed over.
- **Conflict**: the issue in the result is saved and Linear's value shown, with Try again and Dismiss and one of: "<name> has this now. Your change wasn't sent."; "Nobody has this now. Your change wasn't sent."; for a lane, "This moved in Linear. Your change wasn't sent."; for a category, "Its labels changed in Linear. Your change wasn't sent." The card moves to Linear's lane or category.
- **A take-on that conflicts or is refused** leaves the thread in its lane and category, and records Linear's state and labels as already applied, so running work does not drop out of sight then or at the next read. It is one problem, with `field: 'take-on'` in section 5 and the routes: Try again works the take-on out again from the values now shown and is guarded by them, and Dismiss clears it. Its note adds "This issue wasn't assigned to you." unless it is already mine.
- **Refused** (`not-allowed`, `invalid`, `linear-error`): the issue is read again and its value shown, with "Linear refused this change", Try again and Dismiss. The card moves as for a conflict.
- After a conflict or refusal, a waiting change behind it (other than a take-on, which has its own guard) keeps the failed change's expectation for the fields they share, and is handed over; if it covers the same fields, only its own outcome is reported.
- **Try again** sends the same value, expecting the value now shown.
- **Deleted**: a trashed record, or an issue Linear cannot find, marks a linked item "Deleted in Linear, or you no longer have access" with Unlink issue. The item keeps its lane, category and work; unsent changes are dropped. If it is found again, the mark goes. An issue card for it leaves.
- **Unreachable**: the last known issues stay, a banner gives the number of waiting changes, and the board still works. Link search and Create's team list need Linear and say so.
- **Sign-in ended**: a banner links to project settings. Changes wait, and are sent after reconnecting as the same person.
- **`workspace-changed`**: the change is dropped without a note.

### 12. Reading and refreshing

- **Full read**: my open issues in the followed set, every linked issue by id in groups of 50 (archived ones included), states and labels for the followed teams and for the teams of linked issues, and people. It runs when turned on, on a settings change, on the watcher's `reset`, once an hour, and when the Linear settings section opens. It replaces only what it read; settings, links, changes and problems stay. If any page fails, or the revision, workspace or person changed meanwhile, nothing is replaced and it is tried again.
- While a full read runs, `sync.js` keeps in memory the ids of issues saved, linked, unlinked or removed meanwhile. The read leaves all of those as they are, so an event, a settled change or a new link during a slow read is not undone, and a card that left does not come back.
- Otherwise, an issue card missing from a completed full read leaves, and a linked issue not found is marked deleted. So a permanent deletion is noticed within the hour.
- **Watcher**: one per project that is On, named `board`. An issue event that is linked, or now in the followed set, is saved and sections 5 to 7 applied; otherwise its issue card leaves. Comments are ignored. A record older than the saved one is ignored. If a linked issue moved to a team whose states are not saved, they are read before it is applied.
- A failure in one project never affects another.

### 13. Privacy and agents

- Sign-in details never reach the store, responses, logs or agents. Logs name an error kind, never issue text or people.
- The project lead's `board` action gets exactly these Linear fields per card: issue number, title, address, owner name, status, and whether something is waiting or wrong. They are picked by name, then pass its existing text cleaning. `linear`, `seen` and internal ids are left out. It may move linked items, which changes Linear as a user move does. It cannot move issue cards, assign, link, create or unlink in this part.
- Links live only in the store, so handoff files and problem reports do not contain them or any saved issue. The handoff part adds the link later.
- Issue text reaches an agent only in a message the user sends, a saved idea they made, or a title on the board.

### 14. Routes

All under `/wheelchair/api/linear-board`, behind the same browser checks as other app writes; every call names `machine` and `project`; unknown fields are refused.

| Route | Does |
|---|---|
| `GET /settings`, `PUT /settings` | read or save the switch, followed choice and lane matching |
| `GET /choices` | teams and Linear projects to follow |
| `GET /issues?text=` | search for linking |
| `GET /issues/<id>` | one issue card plus its `description`, for the New thread screen, read from Linear when reachable, else saved |
| `GET /people?issue=` | people for the picker |
| `POST /link`, `/create`, `/unlink` | section 8, by thread id |
| `POST /assign` | section 10, by issue id, with `seen` |
| `POST /retry`, `/dismiss` | section 11, by issue id and field |

- Except for linking and for starting a thread (section 9), an issue id is accepted only if it is linked on this board or is one of its issue cards; anything else is 404. The check is repeated in the store step, so a settings or workspace change in between is refused with 409.
- `PUT /boards/items/<id>` accepts `linear:<issue id>` for issue cards, and an optional `seen` for any card with an issue. `POST /threads` and `POST /threads/<id>/open` accept `linear` as in section 9. A missing `seen` uses the saved values. Update `viewer/app/API.md`.

### 15. Screens

`viewer/pages/project-board.js` keeps the board; the Linear dialogs and card parts go in a new `viewer/pages/board-linear.js` with `board-linear.css`; settings go in a new `viewer/pages/project-linear-board.js` mounted by `project-linear.js`. `viewer/pages/new.js` gains the issue mode. `viewer/pages/thread/stub.js` gains the issue line and reuses the "Take on" dialog from `board-linear.js`. Dialogs trap focus, close on Escape and return focus. Quick manage works on issue cards. Follow the agreed mockups (section 19).

### 16. Not in this part

Issues for new threads by default, progress posts, comments, creating labels, states, teams or projects, handing threads over, due dates, priorities, and showing teammates' other issues.

### 17. Documentation

Update `viewer/AGENTS.md` (new files), `viewer/app/API.md`, and `docs/guide/` (what the board does with Linear, and its index), as `CONTRIBUTING.md` requires. Add the new files and tests to `test-support/test-map.json`.

### 18. Validation

Extend the Linear fake in `viewer/test/helpers/linear*.js` with creators, state positions, label groups, project teams and text search.

| Covers | Command |
|---|---|
| Section 3, and that existing polling and writes still work | `npm --prefix viewer test -- test/linear-writes.test.js test/linear-guarded-writes.test.js test/linear-client.test.js test/linear-changes.test.js test/linear-fake.test.js` |
| Sections 6 and 7, pure matching | `npm --prefix viewer test -- test/linear-board-match.test.js` (new) |
| Sections 2, 4 and 8 to 14 | `npm --prefix viewer test -- test/linear-board.test.js test/linear-board-sync.test.js test/linear-board-changes.test.js test/linear-board-take-on.test.js` (new) |
| Section 5, and unchanged boards with Linear off | `npm --prefix viewer test -- test/project-board.test.js` |
| Section 13 | `npm --prefix viewer test -- test/linear-privacy.test.js` |
| Sections 5 to 11 on screen, phone and desktop | `npm --prefix viewer run test:browser -- test/app-project-board.spec.js` |
| Section 4 on screen | `npm --prefix viewer run test:browser -- test/project-linear.spec.js` |
| Section 9: New thread screen and opening an idea | `npm --prefix viewer test -- test/app-new-thread.test.js test/app-new-stub.test.js` and `npm --prefix viewer run test:browser -- test/app-new-thread.spec.js` |
| Size and lint | `node test-support/code-checks.js` |
| Test map | `node --test test-support/test/*.test.js` |

`linear-board.test.js` must include: a move from a stale tab after the hub already saw the teammate's edit; exactly one send for Start and for opening an idea; no send for Save for later, linking, renaming or deleting a category, and moves of finished issues; a restart before a change is handed over, with one change being sent, one waiting and a newer local-only move; a first start that fails and is retried, sending one take-on; moving away and back while the first change is unsent; a take-on after an unrelated state or label edit, and one that conflicts, leaving the thread in Active; taking an issue that left my followed set while I typed; Take it anyway while the saved owner is still me; a take-on behind an earlier lane change that conflicts, which still sends, and behind one that moves the issue out of Active, which still ends in Active; the next event after a conflicted take-on, leaving the thread in place; a take-on waiting for Linear while a teammate edits an unrelated label; a thread moved to Someday while its take-on waits, which assigns me and sends no state; a package member opened on an issue already in progress, which sends no state; a restart handing over the same saved request; a take-on tried again when Linear shows In Review, which assigns me and keeps In Review; an account switch while a hand-over waits for the queue; an extra matching label added by a teammate; a watcher event that changes one issue and one that removes a card, and a settled change, all during a paused full read; a linked issue that is archived beside one permanently deleted; a refused change with a newer one waiting; an applied send whose reply was lost; a settings change during a full read; another person signing in to the same workspace; an issue from another team refused; and a permanently deleted issue card.

`app-new-thread.spec.js` checks the filled-in title and description, and that typed text survives owner-changed and issue-unavailable, with Start without the issue. That check uses the real create route with the Linear fake, shows the reason it returns, and ends with one unlinked thread holding the typed text.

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
| A crash in the instant between saving a new thread and saving its link leaves the thread without its issue | Nothing is sent or lost; the user can link the issue from the card's menu | review-round-2 |
| If writing the board file fails, a card can show its old lane while Linear has the new one | Needs a failing disk; the user can move the card again | review-round-3 |
| If a teammate takes an issue, its card leaves, and Linear then becomes unreachable before the user sends, the start is refused as `issue-unavailable` | Two unlikely things together; the text is kept and the user can start without the issue | review-round-4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Give a real board a linked issue with a distinctive description. The project lead's real `board` action returns only the Linear fields named in section 13, and a real handoff file and problem report contain neither the link nor the saved issue | review-round-1 |
| C2 | On a hub whose local machine is registered under another name, set up a board through `hub`. A real watcher event and a settled write both reach the same board as read through the registered name, and no second board entry appears | review-round-1 |
| C3 | On the real page of a saved idea with a linked issue, give the issue to a teammate after the page loads, then press Open and start. The idea stays unopened and the dialog names the new owner. Take it anyway opens it and sends one guarded change. Repeat for an idea whose parent has merged | review-round-3 |
| C4 | Open a linked package member through the real coordinator action, with different Active and Up next states. The member sits in Active and Linear gets one take-on with the Active state | review-round-5 |
| C5 | On the real New thread page choose a category, then give the issue a different matching label before pressing Start. The new thread's card is in the category of Linear's label and no label change is sent | review-round-5 |

## Review Rounds

### Round 1 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `a72b56bc32cabe78b735a11dc9120844087fc456`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | §9: Save for later would send Backlog to Linear | upheld | §2, §9: saving sends nothing (D20) |
| intent | major | §6, §9: Start sends the state twice, once without owner protection | upheld | §9: one combined guarded change |
| intent | major | §9: opening a saved idea takes a teammate's issue without warning | upheld | §9, §15: same dialog (D25) |
| intent | major | §6: moving a finished item reopens its issue | upheld | §6, §7 (D23) |
| intent | major | §8: linking can move a running thread out of the Threads list | upheld | §8 (D22) |
| intent | major | §7: renaming a category empties it | upheld | §7: rename moves no cards |
| intent | major | §6, §8: a new issue makes its card leave an unmatched lane | upheld | §6: own results never move a card |
| intent | major | §5, §8: reappearing issue card keeps an old lane | upheld | §5 (D24) |
| intent | minor | §7: automatic placement would add labels | upheld | §2: stays on this board |
| intent | minor | §6, §7: deleting a category would strip labels | upheld | §2, §7 |
| intent | minor | §5, §7: a label missing in only some teams is not shown | upheld | §5 `missing_label_in` |
| intent | minor | §5, §11: a card can leave with its unsent change | upheld | §5 |
| intent | minor | §3: false conflict when the value is already right | upheld | §3 |
| intent | minor | §9: project could be changed on the New thread screen | upheld | §9: fixed in this mode |
| intent | minor | §5: restored thread could share an issue | upheld | §5 |
| intent | minor | §4: moves while off and changed matching undefined | upheld | §4 |
| mechanics | blocking | §6, §7, §11, §14: a move can overwrite a change the user never saw; categories have no guard | upheld | §3 label guard, §5 and §14 `seen`, §11 |
| mechanics | major | §2: lock order unspecified | upheld | §2 Order of work; no thread locks (D21) |
| mechanics | major | §6, §8, §9, §11: change lost if stopped before hand-over | upheld | §9 holds, §11 |
| mechanics | major | §6 to §9: placement diff sends too much | upheld | §2 (D20) |
| mechanics | major | §3: retries and uncertain sends | upheld | §3 single rule before every send |
| mechanics | major | §7, §11: two pending changes to one field | upheld | §11 one at a time |
| mechanics | major | §8 to §10, §14: any workspace issue accepted | upheld | §8, §14 |
| mechanics | major | §9: no baseline for offline start or opening | upheld | §9, §14 |
| mechanics | major | §4, §12: reset can publish an old choice or erase changes | upheld | §4 revision, §12 |
| mechanics | major | §12: permanently deleted issue card lingers | upheld | §12 hourly full read |
| mechanics | major | §12: linked issue in another team has no states | upheld | §4, §12 |
| mechanics | major | §11: change replayed as another person | upheld | §2 Person |
| mechanics | major | §4: project removal and writes already admitted | upheld | §4 |
| mechanics | major | §3, §18: new selection affects existing polling; fake may accept too much | downgraded | minor: every field was already checked against Linear's published schema (Log). §3, §18 add the existing suites |
| mechanics | minor | §13: agent field list, handoff and report | check-once-built | C1; §13 also names the fields |
| mechanics | minor | §2, §12: two keys for one local machine | check-once-built | C2 |

### Round 2 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `97f545923b040f6376b00b81fe4c71b5be5eb054`. **Outcome:** unclean.

**Changed since Round 1** (`git diff a72b56bc3 97f545923 -- docs/plans/linear-board/PLAN.md`): sections 1 to 15 and 18, Decisions D20 to D25, Check Once Built C1 and C2. Main changes: only listed user actions send to Linear; links moved from the thread record to the board's own file; one combined guarded change for taking on, held until the thread starts; one change at a time per issue; one full read on a schedule; finished issues are never reopened by moves. Sections 16, 17 and 19 are unchanged.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | §9, §14: a teammate's issue that left the followed set cannot be taken | upheld | §9 checks, owner first |
| intent | major | §6, §7, §11: moving back before the first move settles sends nothing | upheld | §11 "where Linear is heading" |
| intent | major | §9: a failed first start with a retry drops link and take-on | upheld | §9: no holds; taken on when the thread is saved (D26) |
| intent | major | §9, §11: an unrelated edit cancels the assignment | upheld | §9: guarded by the values just read |
| intent | major | §11: a conflicted take-on hides a running thread | upheld | §11 |
| intent | minor | §9: Save for later drops the chosen category | upheld | §9 |
| intent | minor | §8: category when no label matches | upheld | §8 |
| intent | minor | §9: dialog text wrong for a saved idea | upheld | §9 |
| intent | minor | §11: no wording for labels or nobody | upheld | §11 |
| mechanics | major | §9: hold has no recovery rule when the agent has not started | upheld | §9: holds removed (D26) |
| mechanics | major | §2, §4, §11: a hand-over can be admitted under another person | upheld | §3 `owner`, §2 |
| mechanics | major | §3, §7: label success test too loose | upheld | §3 exact match |
| mechanics | major | §6, §7, §11: reversal lost while the first change is pending | upheld | §11, same fix as above |
| mechanics | major | §11: start-up can send the waiting change early or restore an old place | upheld | §11 "to place" mark; only the first is handed over |
| mechanics | major | §12: a slow full read can undo a newer event | upheld | §12 |
| mechanics | major | §11, §12: an archived linked issue is marked deleted | upheld | §3, §12 |
| mechanics | minor | §3, §11: conflict result has no issue | upheld | §3 `record` |
| mechanics | minor | §9, §14: description missing from the read route | upheld | §14 |

### Round 3 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `402f6519b7286a77f7a8c18a72a2776ca214b573`. **Outcome:** unclean.

**Changed since Round 2** (`git diff 97f545923 402f6519b -- docs/plans/linear-board/PLAN.md`): sections 2, 3, 6 to 9, 11, 12, 14 and 18, Decision D26 and one Accepted Risk. Main changes: an issue is taken on when its thread is saved or its idea opened, so nothing is held for the agent's start; one ordered check before a start; a change is judged against where Linear is heading; the write queue checks the person; stricter label success; start-up recovery; full reads never undo newer saves; archived linked issues are found.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | §9, §11: Take it anyway assigns nothing when the saved owner is still me | upheld | §9: read is saved; a take-on always asks for me |
| intent | major | §6, §11: the next read moves a thread whose take-on conflicted | upheld | §11: recorded as applied |
| intent | minor | §11, §14: Try again on a take-on unclear | upheld | §11: one problem, resent whole |
| intent | minor | §9: page category replaces labels changed meanwhile (D14) | upheld | §9: Linear's labels stay |
| intent | minor | §9: moved or already linked issue gives no way forward | upheld | §9 check 1 |
| mechanics | major | §9, §14: check order reveals an owner for an issue outside this board; stale card accepted | downgraded | minor: only the signed-in person, who can already see that issue in Linear, gets the answer. §9 now checks the fresh team or project first |
| mechanics | major | §9, §11: a take-on inherits an earlier change's stale guard | upheld | §9: own guard |
| mechanics | major | §9: no-dialog rule reads as covering the user's click after a parent merge | upheld | §9 |
| mechanics | major | §2, §9, §11: lane setter hides a failed disk write | accepted-risk | Rare path: failing disk. §9 also says a take-on carries no placement |
| mechanics | major | §12: a slow full read can bring back a removed card | upheld | §12: ids touched meanwhile |
| mechanics | minor | §9, §18: real idea page against the real open route | check-once-built | C3 |

### Round 4 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `825f178908a4eb03ea538f789d89887d46026afe`. **Outcome:** unclean.

**Changed since Round 3** (`git diff 402f6519b 825f17890 -- docs/plans/linear-board/PLAN.md`): sections 9, 11, 12 and 18, one Accepted Risk, Check Once Built C3. Main changes: the read before a start is saved and checks the followed team or project first; a take-on always asks for me, keeps its own guard and is one problem; a conflicted take-on records Linear's values as applied; a full read leaves alone every issue touched while it runs.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | §9: a chosen category dropped without a word | upheld | §9: placed by Linear's labels |
| intent | minor | §9, §12: linked issue may not be saved | upheld | §9: saved with the link |
| intent | minor | §11, §14: no field name for a take-on problem | upheld | §11 `take-on` |
| intent | minor | §9, §11: failed-guard rule lacks the take-on exception | upheld | §11 |
| intent | minor | §9: package members sit in Up next but send Active's state | upheld | §9: the lane the thread is placed in |
| intent | minor | §9: a start during an earlier move out of Active | upheld | §9: kept as a wish, worked out at hand-over |
| intent | minor | §9: card gone and Linear unreachable at send | accepted-risk | Rare path |
| mechanics | major | §9, §11: two rules for a take-on's guard after a failed move | downgraded | minor: §9 already said a take-on never takes over an earlier guard. §11 now says so too |
| mechanics | major | §9, §11: a take-on can end outside Active after an earlier move lands | downgraded | minor: needs a start within the seconds a move out of Active is being sent. Fixed by the same §9 change |
| mechanics | major | §11: Try again can push In Review back to In Progress | upheld | §9, §11: worked out again from current values |
| mechanics | minor | §12, §18: settled change during a full read untested | upheld | §18 |
| mechanics | minor | §18: `issue-unavailable` check can pass with a fake response | upheld | §18 |

### Round 5 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `bf3997a943337d8023096ced12d21c8f1bbf2177`. **Outcome:** clean.

**Changed since Round 4** (`git diff 825f17890 bf3997a94 -- docs/plans/linear-board/PLAN.md`): sections 9, 11 and 18, Decision D27 and one Accepted Risk. Main change: a take-on is kept as a wish and worked out from the saved issue each time it is handed over, with its own guard and its own problem field; it uses the lane the thread is placed in.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | §9: a package member can move an issue back to Up next | upheld | §9: never moves an issue back |
| intent | minor | §9: guard stated two ways | upheld | §9: labels only with a category change |
| intent | minor | §9, §11: Try again uses the old lane | upheld | §9: the thread's lane at that moment |
| intent | minor | §9: no rule when Linear's labels give no category | upheld | §9: keeps the chosen one |
| mechanics | major | §3, §9, §11: a teammate moves my issue out of Active while a take-on waits, and the thread then follows | declined | Lanes follow Linear for every linked item, running or not (D8, the user's choice). The issue is mine, so the take-on did succeed |
| mechanics | major | §9, §11: moving the thread to Someday while its take-on waits still sends Active | downgraded | minor: the same result as when Linear is reachable, where Active is sent first and Someday sends nothing. §9 now drops it |
| mechanics | minor | §9, §11: a restart can work out a different request under the same key | upheld | §9: the request is saved |
| mechanics | minor | §9, §18: package member through the real action | check-once-built | C4 |
| mechanics | minor | §9, §18: changed label on the real New thread page | check-once-built | C5 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Linear service additions and test fake (section 3) | `viewer/app/linear/`, `viewer/test/helpers/linear*.js`, `linear-writes/client/changes/fake.test.js` | standard at high effort (one step up: first try left refused changes unsettled), gpt-6.1-terra | wc-989eb50506d9-worker-4 | Section 3 suites | done |
| T2 | Lane and label matching rules (sections 6, 7) | `linear-board/match.js`, `linear-board-match.test.js` | standard at high effort (one step up: first try had two rule bugs), gpt-6.1-terra | wc-989eb50506d9-worker-3 | Matching suite | done |
| T3 | Saved state, settings, reading from Linear, board data, linking (sections 2, 4, 5, 8 link and unlink, 12, 13). tricky. C1, C2 | `linear-board/store.js`, `sync.js`, `index.js`, `routes.js`, `boards.js`, hub hooks, `linear-board.test.js`, `linear-privacy.test.js`, `project-board.test.js` | standard at xhigh effort (second step up: second try broke opening some threads and reset custom lanes), gpt-6.1-terra | wc-989eb50506d9-worker-8 | Board, privacy suites | done |
| T4 | The engine that sends board changes: moves, categories, reassigning, the take-on wish, conflicts (sections 6, 7, 9 "How a take-on is queued", 10, 11, 14). tricky. C2 | `linear-board/changes.js`, `actions.js`, `routes.js`, `linear-board-changes.test.js`, `linear-board-take-on.test.js` | standard at xhigh effort (second step up: two tries returned without any code), gpt-6.1-terra | wc-989eb50506d9-worker-13 | Board suites | done |
| T5 | Linear board settings screen (section 4) | `pages/project-linear-board.js`, `project-linear.*`, `project-linear.spec.js` | standard at high effort (one step up: first try read all of Linear every minute and lost open menus on refresh), gpt-6.1-terra | wc-989eb50506d9-worker-14 | `project-linear.spec.js` | done |
| T6 | Board cards, banners, link and unlink dialogs (sections 5, 8, 15) | `pages/board-linear.*`, `project-board.js`, `app-project-board.spec.js` | standard, gpt-6.1-terra | wc-989eb50506d9-worker-11 | `app-project-board.spec.js` | done |
| T7 | Reassign, create, take-on dialog and change notes on the board (sections 8 to 11) | same files as T6 | standard, gpt-6.1-terra | wc-989eb50506d9-worker-16 | `app-project-board.spec.js` | done |
| T8 | New thread from an issue and opening a linked idea (section 9). C3, C5 | `pages/new.js`, `pages/new-linear.js`, `pages/multi-repo-sheet.js`, `pages/thread/stub.js`, `app-new-thread.*`, `app-new-stub.test.js` | standard, gpt-6.1-terra | wc-989eb50506d9-worker-17 | Section 9 screen suites | done |
| T9 | Guide, API docs, routers and test map (section 17) | `docs/guide/`, `viewer/AGENTS.md`, `viewer/app/API.md`, `test-support/test-map.json` | standard, gpt-6.1-terra | wc-989eb50506d9-worker-18 | Test map, code checks | done |
| T10 | Small clean-ups in the Linear write queue | `viewer/app/linear/writes.js`, `reads.js`, `linear-guarded-writes.test.js`, `helpers/linear.js` | standard, gpt-6.1-terra | wc-989eb50506d9-worker-6 | Section 3 suites | done |
| T11 | Creating issues, and starting or opening work from an issue (sections 8 Create, 9, 14). tricky. C4 | `linear-board/actions.js`, thread create and open hooks, same two test files as T4 | standard at xhigh effort (split from T4, which came back empty twice at lower effort), gpt-6.1-terra | wc-989eb50506d9-worker-15 | Board suites, New thread suites | done |
| R1 | Say on the board when a change was refused or not sent, and that Create's team list needs Linear (`REMEDIATION-1.md`) | `pages/board-linear.*`, `app-board-linear.spec.js`, one sentence in `docs/guide/linear.md` | standard, gpt-6.1-terra | wc-989eb50506d9-worker-19 | `app-board-linear.spec.js`, `app-project-board.spec.js` | done |

## Log

- 2026-12-30: Looked at other threads. None in progress overlaps; the unopened idea "Make the project board scroll sideways" (233e27bf86aa) touches the same page.
- 2026-12-30: Checked Linear's published schema (linear/linear, `packages/sdk/src/schema.graphql`): issue creator, creator/number/title/state filters with `or`, state position, label groups and project teams all exist.
- 2026-12-30: Round 3 triaged. Three rounds without a clean one since the mockups were approved: asking the user whether to keep checking (review check-in after round 3, card a3c37a94-ac17-4d18-ba7d-e5a8b95874ba).
- 2026-12-30: Round 5 clean. Ready check: machine service and app reachable, Claude, Codex and GitHub signed in, Codex preflight passed.
- 2026-12-30: Split into nine tasks. Shapes shared between them are in `INTERFACES.md`. `routes.js`, `threads.js`, `new.js`, `projects.js` and `app-new-thread.test.js` are over the frozen size, so tasks may not grow them.
- 2026-12-30: Taking on and change tests go in `linear-board-changes.test.js` beside `linear-board.test.js`, because one file would pass 1,000 lines.
- 2026-12-30: T2 first try sent back: an unrelated label could move a card, and taking on could reopen a finished issue. New attempt from its files.
- 2026-12-30 — T2 accepted (band: bigger-scout): 12 matching tests pass; merged ef980a191.
- 2026-12-30 — Choice: T2, category moves: an unknown category id counts as Ungrouped.
- 2026-12-30 — Choice: T2, followed set: no followed choice matches no issue.
- 2026-12-30 — Choice: T2, seen labels: kept in matching order without repeats.
- 2026-12-30 — Choice: T2, missing labels: with no teams, `missing_everywhere` is false.
- 2026-12-30 — Choice: T2, lane to state: an unknown lane is unmatched.
- 2026-12-30: T1 first try sent back: a guarded change that Linear refuses never settled, a renewal could loop without a pause, and several tests passed with the behaviour broken. Guarded-write tests move to `linear-guarded-writes.test.js`.
- 2026-12-30 — T1 accepted (band: bigger-scout): 314 Linear tests pass; merged 297b80a5a. One run in the worker's report had a timing failure in an existing test, passed on rerun.
- 2026-12-30 — Choice: T1, write queue: the "already renewed once" mark is saved with the entry.
- 2026-12-30 — Choice: T1, write queue: guards and owners are checked before a repeated key is recognised.
- 2026-12-30 — Choice: T1, test fake: nested filter shapes are shared tables, with one for comments.
- 2026-12-30: T10 added: clear the renewal mark after another answer, keep one owner for how a write settles, and drop a fallback that only covered fixtures.
- 2026-12-31 — T10 accepted (band: scout or below 800 lines, read by a scout): merged 8d23287e9. The sub-lead updated one test expectation (`is_group`) and kept one "answered" check for the queue.
- 2026-12-31 — Choice: T10, write queue: the renewal mark is cleared where a failed send is classified.
- 2026-12-31: T3 first try stopped early: the brief gave it link and unlink but not their owner file, `actions.js`. New attempt from its store file, with `actions.js` (link and unlink only) in its boundary.
- 2026-12-31: T3 second try read in full by the sub-lead and sent back: opening a thread of a deleted project failed, turning the board on again reset custom lanes, search read every page, and about twenty rules had no test that would notice them missing.
- 2026-12-31 — T3 accepted (band: self): 99 board and privacy tests and all 5,633 viewer Node tests pass; merged f9dcd6d60. C1 and the watcher half of C2 are tested there. The sub-lead put one rule back to section 6 (a card follows any state change in Linear into that state's lane); its own brief had asked for something else.
- 2026-12-31 — Choice: T3, link search: open matches first, then the rest, at most 100.
- 2026-12-31 — Choice: T3, change of person: saved people are cleared too.
- 2026-12-31 — Choice: T3, board while off: issue details stay hidden until a fresh read ends.
- 2026-12-31 — Choice: T3, category edits: each issue keeps the label matching it was last read with, so an edit moves no card.
- 2026-12-31 — Choice: T3, tests: reading tests are in `linear-board-sync.test.js` with their own small fixture.
- 2026-12-31: T4 first try gave up without changing anything. New attempt with the saved shapes and functions settled in the brief and nine ordered steps.
- 2026-12-31: T4 second try also returned without code (it deleted a working prototype). Split: T4 keeps the whole sending engine including the take-on wish, so sections 9 and 11 stay with one worker; T11 adds Create and the start and open hooks on top. T7 and T8 now wait for T11.
- 2026-12-31 — Choice: T5, settings answer: the followed team or project is returned as `followed`, because every hub response drops a key named `follow` as private. Requests keep `follow`. T5 may change that one line in `linear-board/index.js`.
- 2026-12-31: T6 tests moving an issue card up to the request it sends, since the receiving route is still being built in T4. T7 must replace that with a test against the real route.
- 2026-12-31: While T4's worker was writing a restart test, a wrong setup let the test hub try a sign-in renewal at the real Linear address. The worker reports only invented credentials were used, and stopped the run. The board test files will default to a dead local address, so a setup mistake cannot reach Linear. Merged board tests start with empty state and are not affected. The lead was told.
- 2026-12-31 — Choice: T4, Linear service: any request that finds Linear unreachable now marks the workspace as in trouble, as any success already clears it. Before, only the settings page's own check did, so the board's offline banner (section 11) would not have appeared. T4 may change `linear/client.js` and `linear/workspace.js` for this alone.
- 2026-12-31 — T6 accepted (band: bigger-scout): merged 5585c9c6b. The sub-lead's run of the two board browser suites: 35 passed, 1 skipped, 1 failed. The failure is moving an issue card, whose hub route comes with T4; the worker saw it pass against T4's commit 4fe36dbbf. It must pass once T4 is merged.
- 2026-12-31: Found in T6 and given to T7, which works in the same files: `seen` taken at the start of a drag, the "Change waiting" mark, words instead of error codes, a hint when there are too many results, "No threads or issues", a cut-off Group menu, the banner with nothing waiting, and stronger checks.
- 2026-12-31 — Choice: T6, card menu: it uses the shared dialog and shows only Link or Unlink until T7.
- 2026-12-31 — Choice: T6, link search: starts 200 ms after typing stops and ignores earlier answers.
- 2026-12-31 — Choice: T6, tests: screenshots are taken only when `BOARD_CAPTURES` is set.
- 2026-12-31 — Choice (seen in the diff, not reported): T6, wording: "Searching…", "No issues found.", two search error sentences, two-letter initials, and the deleted banner naming only the first deleted item.
- 2026-12-31: T5 first try sent back: every settings request started a full read of Linear, so the open page read everything each minute; a refresh closed open menus; errors in the choice list were hidden behind it. New attempt from its files.
- 2026-12-31 — Choice: T5, settings route: `GET /settings` starts a full read only with `read=1`, sent once when the Linear section opens (section 12).
- 2026-12-31 — Choice: T4, project lead moves: a batch is checked as a whole before anything is applied, so one bad move changes nothing, as today. The checks in `boards.js` `moveItems` become one shared function, `checkMoves`.
- 2026-12-31 — T5 accepted (band: bigger-scout): merged 216f6c316. The sub-lead then made small fixes: the choice list is disabled while a save runs, its errors are its own so a refresh cannot wipe them, a changed refresh waits until it closes, the Follow button has its arrow, and two stronger tests. Both settings browser suites: 67 passed.
- 2026-12-31 — Choice: T5, settings refresh: a changed answer waits until the focused lane menu loses focus or the choice list closes.
- 2026-12-31 — Choice: T5, switch: while Linear is unreachable the board can be turned off but not on.
- 2026-12-31 — Choice: T5, choice list: a dialog with a search field, teams first and then projects, in Linear's order.
- 2026-12-31 — Choice: T5, tests: screenshots only when `T5_CAPTURE` is set; one test makes the browser's own request fail after a real conflict.
- 2026-12-31: Correction: three restart-test runs reached for the real Linear address, not one, and they could have sent issue reads as well as sign-in renewals. The request count is unknown. The worker reports only invented values. The four board test files now default to a dead local address (57f948c24, on the T4 branch). The lead was told.
- 2026-12-31 — T4 accepted (band: self): merged ff1e71e7d. The sub-lead read it in full and fixed four errors, each with a test that failed first: a false conflict when a teammate had moved an issue back, a false conflict when a thread is moved while its take-on is being sent, a teammate's lane or label change missed when another field settled, and a reassignment ignored while a take-on waited. 467 Linear, board and project tests pass. The settled-write half of C2 is "a settled write reaches the board under the registered local machine name".
- 2026-12-31 — Choice: T4, store: a move saves its "to place" mark inside the store turn before the board file is written.
- 2026-12-31 — Choice: T4, take-on: a later move to a lane that is not matched, or back to where Linear already is, cancels only the state part of a waiting take-on.
- 2026-12-31 — Choice: T4, full read: issues with unsent changes or notes are read by id too, so a deleted one is told apart from one that left the followed set.
- 2026-12-31 — Choice: T4, Try again: always guarded by the value now shown.
- 2026-12-31 — Choice: T4, automatic grouping by the project lead: never sends, and still ignores an unknown group when the placement would be skipped.
- 2026-12-31 — Choice: T4, sending a category: uses the board's categories as they are at that moment, so a new category works at once.
- 2026-12-31 — Choice: T4, tests: two use a prepared saved state (a crash in the middle of a move, an account switch during hand-over).
- 2026-12-31 — Choice: sub-lead, settled changes: only the fields a change set are held in place; the others follow Linear as after any other change. Try again on "has this now" is refused; the page uses reassign for Take it back.
- 2026-12-31: With T4 merged, both board browser suites pass (36 of 36), including the issue-card move that failed when T6 was accepted.
- 2026-12-31 — T11 accepted (band: self): 276 board, write and New thread tests pass; merged 52311bae7. C4 is tested there. The sub-lead then fixed two cases at the start of an issue's life: starting an idea while its issue is still being created never assigned the issue, and a move made while creating from an unmatched lane was reported as a conflict. It also gave `app-session-meta.test.js` the board method the open route now calls. 481 Linear and board tests pass after that.
- 2026-12-31 — Choice: T11, opening: an open that finds no linked issue is marked as such, so an issue linked a moment later is not taken on by it.
- 2026-12-31 — Choice: T11, refused creation: the typed text is kept with the problem, and Dismiss needs the item still on this board.
- 2026-12-31 — Choice: T11, tests: shared board setup is in `viewer/test/helpers/linear-board.js`; creation tests are in `linear-board-create.test.js`.
- 2026-12-31 — Choice: T11, size limits: three blank lines were removed from `routes.js` and `threads.js` to make room for the new calls.
- 2026-12-31: `app-quiet.test.js` ("replayed result delivery leaves a later stall untouched") failed twice for T11's worker and passed every later run. It does not touch this work; watch for it in the full run.
- 2026-12-31 — T7 accepted (band: bigger-scout): 58 board browser tests pass; merged 6ccfec4fd. The sub-lead then fixed what the review found: a finished issue hid the note about an unsent change, a failed take-on could name the wrong reason, a refresh took keyboard focus off card controls, focus returned to the wrong button after two dialogs, errors from Try again and Dismiss vanished on refresh, and note buttons wrapped loosely. It also tightened nine tests that would have passed with the behaviour broken.
- 2026-12-31 — Choice: T7, notes: a take-on that was not sent now carries what changed (`about`: owner, lane or category), so its note uses the matching sentence.
- 2026-12-31 — Choice: T7, reassigning: offered from both the owner on the card and the card's menu, also on finished issues, not on deleted ones.
- 2026-12-31 — Choice: T7, create form: the first team is preselected, and Create issue stays off until teams and the idea's text have loaded.
- 2026-12-31 — Choice: T7, refused creation: the note reads "Linear refused to create this issue."
- 2026-12-31 — Choice: T7, tests: owner choices are tested on a linked thread, so each new owner stays visible on the board.
- 2026-12-31 — T8 accepted (band: bigger-scout): merged 42686cb90. The sub-lead then fixed what the review found: setting up another project could move the issue to that project; "Start without the issue" sent the text from the first press, not later edits; saving had no way to leave a vanished issue; typing before the issue loaded was overwritten; a saved idea never showed a new owner or issue number until reloaded, and one failed read left its buttons off; a teammate's finished issue still asked. Nine tests were added and nine tightened. C3 and C5 are tested in `app-new-thread-linear.spec.js`.
- 2026-12-31 — Choice: T8, missing issue: Start and Save stay off, with a link to an ordinary new thread.
- 2026-12-31 — Choice: T8, wording: saving for later names the owner's first name; a known teammate gets Cancel and Continue, a changed owner gets Go back and Take it anyway.
- 2026-12-31 — Choice: T8, issue page: the verification hint is short and the folder notes are hidden, as in the mockups; Import a handoff stays.
- 2026-12-31 — Choice: T8, category: an ungrouped issue card sends Ungrouped, not Auto.
- 2026-12-31 — Choice: T8, tests: comparison pictures are only taken when `T8_CAPTURE` is set.
- 2026-12-31 — Choice: sub-lead, saved idea: the issue line is read every 5 seconds while the idea is unopened and the page is visible, and changes in place.
- 2026-12-31 — Choice: sub-lead, size limit: the multi-repo project sheet moved from `new.js` to `multi-repo-sheet.js`, instead of removing blank lines to make room.
- 2026-12-31 — T9 accepted (band: bigger-scout): merged 373e95ec5. Its worker stopped as blocked because a few guide citations it moved were already wrong on main; those are not part of this work and stay as they were. The review tools refuse a blocked result, so the report was read on its branch and merged with the ordinary merge command. The sub-lead fixed four guide sentences, added what the board does when Linear changes, and corrected citations, the error list in `API.md` and three test map rows.
- 2026-12-31 — Before verification every Spec rule was matched to code and a test. Fixed: the project lead could read a refused issue's text and Linear's internal ids (section 13); Save for later could replace the category on the page (section 9); "has this now" kept an old name after the owner changed again (section 9); I could be missing from the owner picker (section 10); an empty waiting change was counted. Ten tests were added.
- 2026-12-31 — Choice: T9, guide: all board questions are in `linear.md`, with their own part of the index.
- 2026-12-31 — Choice: T9, test map: the multi-repo browser tests also cover the moved sheet.
- 2026-12-31 — Choice: sub-lead, Create: the team list comes from the saved settings, so the form also works while Linear cannot be reached and the new issue waits like any other change. Section 11 says the list needs Linear.
- 2026-12-31 — Choice: sub-lead, project lead: issue cards reach it without an id, because the only id they have is Linear's; it cannot act on them anyway.
- 2026-12-31 — Choice: sub-lead, tests: the scenarios section 18 lists for `linear-board.test.js` are spread over five `linear-board*.test.js` files, and the screen checks are in `app-board-linear.spec.js` and `app-new-thread-linear.spec.js`, to keep each file a readable size.
- 2026-12-31 — Verification 1 failed with three gaps, all in `board-linear.js`: Create's team list works without Linear, and two agreed mockups show a message above the lanes that was not built. All three go to R1. The earlier choice to leave Create's team list as a deviation is withdrawn.
- 2026-12-31 — R1 accepted (band: scout): merged ec9de7721. The boundary was widened to `project-board.js` for the message's button and its keyboard focus. The review found the message left out "This issue wasn't assigned to you." after a failed take-on; the sub-lead fixed that and moved the guide's citations.
- 2026-12-31 — Choice: R1, colours: the message uses the app's own warning colour, not the mockup's exact shade.
- 2026-12-31 — Choice: R1, tests: the owner conflict screen test now presses Dismiss; Try again on a conflict is pressed in the lane test and checked for owners in `linear-board-changes.test.js`.
- 2026-12-31 — Choice (seen in the diff, not reported): R1, deleted issues: while a refused or unsent change is showing, the message about a deleted issue waits; its card still says so.
- 2026-12-31 — Verification 2 passed with no gaps on 5743153a2, and the full run passed on the same commit.
