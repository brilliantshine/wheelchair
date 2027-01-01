---
slug: linear-thread-issues
status: verifying
created: 2026-12-31
---

# Give new threads a Linear issue and keep it current

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

None waiting.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | The board's create sends `by_user: true`, which omits the agent line (`viewer/app/linear-board/actions.js:227`) | Automatic creation needs the line, through the same store step so a manual and an automatic create cannot both run | no | Settled: Spec 5, Creating |
| W2 | Plan statuses are read when a page asks, not announced (`viewer/app/views.js:160`) | Steps must be worked out from saved state on a timer or at saves, and repeated safely | no | Settled: Spec 6, When it runs |
| W3 | `issueOf` can be null while a link exists (`viewer/app/linear-board/index.js:182`) | "Has an issue" must be read from the link store, not from `issueOf` | no | Settled: Spec 5 reads the link record |
| W4 | A dropped create may still exist in Linear (`viewer/app/linear/writes.js:343`) | Retry must reuse the same issue id | no | Settled: same id and key; a change of workspace mid-create is an Accepted Risk |
| W5 | Following a Linear project can involve several teams | Which team new issues go to | no | Settled: D18 |
| W6 | Handoff files carry no Linear link (`viewer/app/handoff.js:15`) | An imported thread must not create a second issue; the handoff part carries the link later | no | Settled: D22 |
| W7 | Threads open when the switch turns on | Left alone per IDEA.md; say how "new" is recorded | no | Settled: D19 |
| W8 | A Linear team can be set to close a parent when its sub-issues close, and sub-issues when the parent closes | Package issue may already be Done, or be closed early between parts; what our own close does then | no | Settled: Spec 7 sends nothing when already finished; all parts exist up front (D14) |
| W9 | The board holds one issue link per item | A new round needs the current link replaced while the earlier issue is remembered | no | Settled: Spec 5, Later rounds |
| W10 | `writes.js` has no `parent_id` on issues | Add to create, update and the record read back | no | Settled: Spec 10 |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is thorough | Later parts build on these issues, and mistakes show to teammates | user |
| D2 | IDEA.md confirmed as written | | user |
| D3 | No separate mockups | The visible part here is one more switch in the project's existing Linear section; the wording teammates see is agreed through questions | defaulted |
| D4 | Overlap with 2b3878b37f0c: keep the plan as it is. That thread creates or links issues for items already on the board and adds label, team, state and project creation; this one covers threads started after the switch is on, and progress updates. It was doing its share when this was logged. Both use the board's one reserved create step, so an item never gets two issues | The package split and the confirmed IDEA.md (Not doing) already settle who does what | user |
| D5 | A saved idea or follow-up gets its issue when it is started, not when it is saved. One already linked keeps its issue. Create an issue on the board stays for sharing an idea sooner | Linear shows only real work; about 50 unopened ideas would be noise, and no lead exists yet to write for teammates | user |
| D6 | Each issue has one status comment, rewritten as work moves. A new comment is added only when the pull request is ready, the work is blocked, or it is merged | Always current without a stream of notifications; those three are what a teammate may act on | user |
| D7 | Blocked means the work cannot go on. A thread waiting for the user's answer to a question or approval is not blocked | Otherwise every question would post to teammates | defaulted |
| D8 | The thread's lead writes the title, description and update text in its own words and posts without approval. The issue is created when the lead supplies that text, soon after the thread starts | It should happen by itself; an approval card per thread would get old | user |
| D9 | When a thread's work is merged, its issue moves to Done, whether it was made for the thread or the thread started from it | Most issues are one piece of work; reopening one is easier than closing all by hand | user |
| D10 | Archiving without a merge leaves the issue's state alone and its status says the work stopped | The app cannot tell whether the idea was dropped or someone else will continue | defaulted |
| D11 | Each later round gets its own new issue; the earlier one stays Done. The new issue's description links the earlier one | Finished work stays finished and each pull request has its own issue (card 231f3a0f-b060-6ab5-b720-89f1a0294157) | user |
| D12 | A package is one issue with its parts as sub-issues. The package's issue closes when the package is done, not when any one part merges. The thread's existing issue becomes the package's issue | "packages are issues with sub-issues attached, and the issue closes when the package is done" (same card) | user |
| D13 | If Linear refuses a sub-issue, the part gets an ordinary issue with a link to the package's issue in its description | "if sub-issues doesn't work, just link them some way to the parent package issue". Linear's published schema accepts `parentId` on create and update, across teams | user |
| D14 | All of a package's parts get sub-issues at once, when the user confirms the roadmap. The coordinator can add, reword and drop them as the roadmap changes. An exception to D5 | "all at once. and the coordinator should be able to manage them as needed if the roadmap changes" (card f9775b50-2044-6653-8865-854714bff0f5) | user |
| D15 | A part dropped from the roadmap has its sub-issue moved to a cancelled state, never deleted | Teammates keep the history and any comments | defaulted |
| D16 | A thread that is only a question gets no issue. The lead makes one when the thread turns into a fix or a feature | Teammates care about work; question issues would never close | user |
| D17 | The app works out the stage from what is already saved and rewrites the status itself. The lead supplies only the words: title, description, summary, blocked | A lead that forgets a step cannot leave the issue out of date, and restarts neither miss nor repeat one | defaulted |
| D18 | The switch sits under the board's Linear switch, off by default, with a team choice when several teams are followed | New issues need a followed team, and nothing should reach teammates until asked for | defaulted |
| D19 | A saved idea opened, or a round started, after the switch is on counts as new. Work already running does not | Matches "existing threads are left alone" while following D5 and D11 | defaulted |
| D20 | For an issue this feature did not create, only comments and Done are sent; its title and description are never touched. For one it did, a field a person has edited in Linear is left alone | Never overwrite a teammate's words | defaulted |
| D21 | If the user unlinks the issue, that round gets no other automatically | Unlinking is a clear no | defaulted |
| D22 | An imported thread gets no automatic issue for the round it arrived in | Its issue may exist on the sender's side; the handoff part carries the link | defaulted |
| D23 | The ready comment is posted once per pull request, not after each fix to it | Later fixes would ping teammates again for the same review | defaulted |
| D24 | Parts not yet started are hidden from the board and cannot be started from there | Starting one there would bypass the coordinator and make a second thread for it | defaulted |
| D25 | Sub-issue titles and descriptions are always written by the coordinator for teammates; the roadmap's own wording never goes to Linear | Roadmap titles are in the user's private words | review-round-1 |
| D26 | A finished package closes its issue without a separate comment | Keeps to the three moments agreed in D6 | review-round-1 |
| D27 | Issues for parts are created only once the package's own issue exists in Linear, instead of being reserved early and held | The holding rule drew findings in every review; without it a child cannot be sent early, released with the switch off, or created just to be cancelled. Parts still appear together (D14) | review-round-3 |
| D28 | Keep reviewing after three unclean rounds | Pressed Keep going after round 3 (card 88684562-4e8d-89e0-0b2d-8116e72d4203) | user |

## Spec

```mermaid
flowchart TD
  A[A thread starts real work with the switch on] --> B{Does it already have an issue?}
  B -- yes --> E[Use that issue, leave its title and description alone]
  B -- no --> C[The lead writes a title, description and summary]
  C --> P{Is it part of a package?}
  P -- no --> D[The app creates the issue]
  P -- yes --> Q[Wait for the package's own issue, then create it as a sub-issue]
  Q -- Linear refuses the sub-issue --> R[Create an ordinary issue that links the package's]
  D --> E2[Keep one status comment up to date as the thread moves]
  E --> E2
  Q --> E2
  R --> E2
  E2 --> F[Add a new comment only for pull request ready, blocked and merged]
  F --> G{Merged, or package finished?}
  G -- yes --> H[Move the issue to Done]
  G -- archived without merging --> I[Status says stopped, issue stays where it is]
  X[Linear is down or signed out] -.-> Y[Work carries on, the latest status is posted later]
  Y -.-> E2
```

### 1. Words used here

- **Board**: the Linear board feature in `viewer/app/linear-board/` (`docs/plans/linear-board/PLAN.md`). **On**, **take on**, **link**, **finished**, **change** and **followed** mean what they mean there.
- **Switch**: the new per-project setting "Give new threads an issue". It counts only while the board is On.
- **Run**: one round of one thread. A thread's first run begins when its first lead session is created; a later run begins at `round.started_at`. An unopened saved idea has no run.
- **In scope**: a run that began at or after the moment the switch was last turned on (`since`), or that already has a run record. The assistant and project leads are never in scope, nor is a thread this hub has handed away (`handed_off`). A thread imported here is in scope, with the limit in section 5.
- **Made here**: an issue this feature created. An issue the user linked, started from, or created by hand on the board is not made here.
- **Step**: what a teammate is told: Planning, Approved, Building, Checking, Pull request ready, Merged, Blocked, Stopped, and for packages also Finished.
- **Summary**: the lead's one to three sentences on what the work is.

### 2. Who does what

| The app, by itself | The lead |
|---|---|
| Works out the step and rewrites the status comment | Decides that a thread has work to do, by sending the issue's text |
| Creates the issue once it has the text | Writes the title, description and summary |
| Adds the ready and merged comments | Says when work is blocked and why, and when it no longer is |
| Moves the issue to Done | Keeps the summary true when the work changes |
| Creates and cancels a package's sub-issues to match the confirmed roadmap | The coordinator writes and rewords their titles and descriptions |

The app never writes text of its own beyond the fixed words in section 6. Nothing in a thread waits for Linear: a lead's card only saves text here, and everything sent goes through the existing durable write queue.

### 3. Owners

| Rule or saved state | Owner | Callers |
|---|---|---|
| Run records, part records, outgoing comments; working out what is due; sending it | `viewer/app/linear-updates/index.js` (new), as `hub.linearUpdates` | `hub.js`, `cards.js`, `packages.js`, `sessions/agent-requests.js` |
| Step from a thread's saved state, and every fixed word sent to Linear | `viewer/app/linear-updates/steps.js` (new, pure functions) | `linear-updates/index.js` |
| A package's sub-issues against its roadmap | `viewer/app/linear-updates/parts.js` (new) | `linear-updates/index.js` |
| Storage of all of it: `entry.updates` in `linear/boards.json` | `viewer/app/linear-board/store.js` | `linear-updates/` |
| Creating an issue and reserving its link, for a click or without one | `viewer/app/linear-board/actions.js` | board routes, `linear-updates/` |
| Every change to an issue's owner, state and labels, including finishing it | `viewer/app/linear-board/changes.js` | `linear-updates/`, board actions |
| Comments, and rewording an issue's title or description | `outbox` in `linear-updates/index.js` | none other |
| Which issues the board must keep reading though no thread links them (unfinished earlier runs, parts) | `trackedIssues(entry)` in `viewer/app/linear-board/store.js` (new) | `sync.js` |
| Which round a link belongs to | `round` on the link, written by `actions.js` | `linear-updates/` |
| Which state means Done, Cancelled or in progress for a team | `viewer/app/linear-board/match.js` | `changes.js` |
| The switch and the team for new issues | `viewer/app/linear-board/index.js` (settings) and `routes.js` | settings page |
| `parent_id` on issues | `viewer/app/linear/writes.js`, `reads.js` | `actions.js`, `changes.js` |
| The `issue` card | `viewer/app/card.js` (shape), `viewer/app/linear-updates/card.js` (new, acceptance) | `cards.js` calls it; leads post it |
| Thread stage | `viewer/app/status.js`, unchanged | `steps.js` |

Records live in the board's own file so that a run and its link are saved in one step, and so that nothing extra enters thread records or handoff files. The board's order-of-work rules hold: inside a store change, never read from Linear, take a thread lock or call `writes.add`.

`entry.updates`:
```
{ since, team_id,
  runs: { <thread>: { <round>: { issue_id, made_here, text: {title, description}, linear: {title, description}, tried: {title, description}, hands_off: [], suffix,
                                 summary, blocked, status: {comment_id, body}, told: {ready: [pr urls], blocked, merged},
                                 unlinked, create_refused, reminded: {issue, parts_rev}, finished, finish_refused } } },
  parts: { <coordinator>: { <item id>: { issue_id, text, linear, tried, hands_off, create_refused, cancelled, suffix } } },
  outbox: [ { key, owner, slot, issue_id, request, handed, moment, prs } ]   // owner: {thread, round} or {coordinator, item}; moment: which key moment a comment is for; prs: the pull requests a ready comment names }
```

### 4. The switch

- In the project's Linear section, inside the board's settings, shown only when the board's switch is on: **Give new threads an issue**, off by default, with the hint "Leads write the issue and keep it current. Threads you already have are left alone." When more than one team is followed, a **New issues go to** choice appears under it; default is the first team. If that team stops being followed, the first followed team is used.
- It is saved with the board's settings through the same route, revision check and Save. Turning it on sets `since` to now. Saving with it already on leaves `since` alone.
- Turning it off, or the board not being On, stops new sends. Anything already in the write queue finishes. Records stay. Turning it on again brings issues with a record up to where their thread is now: one status, plus only the latest unsent key moment.
- Turning it on creates nothing and posts nothing for threads whose current run began earlier.
- The board's full read and its clean-up (`sync.js` `read` and `applyIssue`) treat `trackedIssues` like linked issues: read by id, and their saved record and changes kept. Tracked issues that no thread links never get a board placement.

### 5. Getting an issue

**The lead's text.** A new lead-only card kind, `issue`, never shown to the user:

| Field | Rule |
|---|---|
| `title` | one line, at most 120 characters |
| `description` | at most 4,000 characters |
| `summary` | at most 500 characters |
| `blocked` | at most 500 characters, or `null` to clear |
| `parts` | coordinators only: array of `{item, title?, description?}` for items in the last saved roadmap, confirmed or not |

At least one field is required. Omitted fields keep their value. It is relayed synchronously, like `resolve`, refused for the assistant and project leads, and `card.js` prints the receipt `{"ok":true,"linear":"saved"|"off"|"unlinked"|"out-of-scope"}`; anything but `saved` stores nothing. The hub refuses (422) text that `containsCredential` (`viewer/pages/credential-guard.js`) matches, `parts` from a non-coordinator, and an unknown item. Accepting it never reads or waits for Linear, and works while signed out.

**Creating.** The app creates the issue when a run is in scope, has a title and summary, has no link, is not marked `unlinked` or `create_refused`, is not an imported thread's arriving run, the thread is not archived, and, for a package member, its package's issue is not still on its way (section 8). It uses the board's own create step, split out of `actions.js` `create` so that every caller shares the reservation and the refusal of a second link. The step takes a target: a thread, which needs a board row and reserves `links[thread]`, or a part `{coordinator, item}`, which reserves the part record's `issue_id`. When a create finally fails, `changes.js` `settle` clears whichever record now holds that issue id, so a link that moved from a part to its thread is cleared too. The automatic caller differs only in: no `by_user`, so the description carries the agent line; an optional `parent_id`; and the run record saved in the same store change. If the description is empty, the summary is used, so the agent line is always present. Assignee, lane state, category label and followed project are as for a hand-made create on a started thread.

**A thread that already has an issue** (started from one, linked, or created by hand) uses it. No issue is created. Its title and description are never changed by this feature; the summary, status, key moments and Done still apply.

**Rewording.** For an issue made here, a changed title or description is sent through the outbox as its own `updateIssue`, one field per request, with `expect` naming the value Linear last returned for that field (`linear.title`, `linear.description`, taken from the settled record, so the agent line, any added last line and Linear's own formatting are included). `writes.js` reads the issue just before sending, so an edit made during an outage is seen. On a conflict the field joins `hands_off` and is never sent again. The outbox holds at most one row per field of an issue; a newer value waits for it to settle and is then built with the value Linear returned. Each lead value is tried once (`tried`): a refusal is dropped quietly, and only a different value is sent again. One function builds the description for creating and rewording, so the last line ("Follows …" or "Part of …"), saved as `suffix`, is always kept.

**Without duplicates:**
- One link per item, one issue id reserved with it before anything is sent, and the same write key after a restart (existing behavior).
- A refused create follows the board's existing failure note and Try again. The run is marked `create_refused`, so the app does not try again by itself, even after Dismiss. A later `issue` card with a different title or description clears the mark. A refused part has no card on the board, so it shows no note: it is listed in `parts_missing` (section 9) until the coordinator sends different text.
- The user unlinking the issue marks the run `unlinked`: no new issue is created and nothing more is posted for that run. Linking another issue clears the mark, and the new issue gets its own status comment.
- An imported thread gets no automatic issue for the run it arrived in, because its issue may exist on the sender's side; linking by hand starts updates. The handoff part of the package carries the link later.

**A lead that forgets.** When an in-scope run has a step (section 6) and `needs` (section 9) is not empty, the app sends its live lead one `[wc:from app]` message for that run asking for the `issue` card. A coordinator also gets one per confirmed roadmap revision while `parts_missing` (section 9) is not empty. The mark is saved with the send.

**Later rounds.** When a new run is in scope and the thread's link belongs to its earlier run, the link is released in the same store change that creates the new run record. Links record the thread's round when they are made; a link without one, made before this feature, belongs to the first round. The earlier run keeps its own issue id and, if in scope, is still brought to Merged and Done if that was not finished. Its state is read from the frozen entry in `thread.rounds` (a round starts only after its pull requests merged, so its step is Merged and its addresses are `prs`), never from `resolveThreadStatus`, which sees only the current round. The new issue's description ends with "Follows <earlier issue's address>" when that address is known. An issue the user links during the new run is used as in "already has an issue".

### 6. The step and what is posted

`steps.js` takes the thread snapshot and the plan status, and uses the `key` from `resolveThreadStatus` (`memberStage` in `packages.js` for a package member), never its `merged` flag, which stays true while reopened work is building. The pass reads the plan status with `currentStatus` (`viewer/app/views.js`); when a local thread has no `slug` yet it first finds and records it with the same functions and guard the threads list uses (`views.js:49`), since otherwise a plan is only noticed while a browser is open. First match wins:

| Situation | Step | Status comment starts |
|---|---|---|
| Stage `merged` | Merged | **Merged** |
| Thread archived | Stopped | **Stopped** |
| `blocked` is set | Blocked | **Blocked** |
| Stage `done` | Pull request ready | **Pull request ready** |
| Stage `verifying`, `verified` | Checking | **Checking** |
| Stage `building`, `awaiting_done` | Building | **Building** |
| Stage `ready` | Approved | **Approved** |
| Stage `planning`, `idea`, `review` | Planning | **Planning** |
| Anything else | none yet; nothing is posted | |

A thread waiting on the user keeps the step it is in. Accepting a `done` card clears `blocked`. A handed-off thread posts nothing.

**Status comment**: the bold step; the blocked reason when blocked, else the summary; then a line with the pull request addresses when there are any; then the agent line the service adds. It is created once per run and issue, then rewritten in place whenever its body would differ from what was last sent. If Linear says it is gone (`not-found`) or not ours to edit (`not-allowed`, such as after another person signed in), its id is forgotten and the next different body creates a new one.

**Key moments**, each a new comment:
- **Ready for review:** the pull request addresses and the summary. Once per pull request in a run; a fix to the same pull request only rewrites the status.
- **Blocked:** the reason. Once each time the run goes from not blocked to blocked; rewording the reason only rewrites the status.
- **Merged:** the pull request addresses. Once per run.
- A key-moment comment is posted only while its moment is the run's current step: ready for review only at Pull request ready, for that step's own pull requests; blocked only at Blocked; merged only at Merged. This is checked again just before the comment enters the write queue. One that is no longer true is dropped and not marked as told, so it is posted if it becomes true again. A moment is marked told when its comment enters the write queue. A comment already in the write queue goes out as it is.

**Done.** When a run is merged, the issue is moved to the team's first `completed` state by position. Nothing is sent if the issue is already finished, or no such state exists. If a finished run's work is reopened, so that its step is no longer Merged (or Finished for a package), the issue goes back to in progress (`finish` with `started`), but only while it is still in the finished state it had when the run finished. `finished` records that state, whoever moved it there. If someone has moved it since, it is left alone. Either way `finished` is cleared, so the next merge is handled afresh.

**When it runs.** A pass goes over in-scope threads and unfinished runs every 30 seconds, and soon after an accepted card, a merge, an archive, a round start or a package change. It compares what should be posted with what the record says was posted, so a missed event or a restart loses nothing and repeats nothing. A step that came and went between passes is never posted. Finished runs, and archived ones whose Stopped status has been posted, are skipped until their thread changes. One thread's failure never stops the pass.

**Sending.** Nothing is put in `outbox` until the issue is known to exist in Linear (its create has settled well, or it was read); until then the pass simply finds the same work due again. A row is saved with a write key (`updates:<uuid>`) and the full request, then handed to `writes.add`; one `onSettled('updates:')` handler removes the row and records the result on the row's `owner`. When a part starts, its rows' owner changes to the member's run in the same store change, so a rewording still in the queue reaches the member. When a run is unlinked or changes issue, all its rows for the old issue are removed; one already in the write queue still goes out, and its result is ignored. After a restart, or when `writes.add` refuses because the sign-in has ended, the same row is handed over again under the same key on a later pass. A run has at most one status row in the outbox; a newer body waits for it to settle and only the newest is then sent. So an outage of any length ends with one status update, not a replay. A row for a changed workspace or person is dropped with the board's own unsent changes. If Linear refuses a comment, that body is not tried again; the next different one is.

### 7. Finishing, cancelling and reopening an issue

`changes.js` gains one wish, `finish`, with a target type: `completed`, `canceled` or `started`. When promoted it picks the team's first state of that type by position (for `started`, the state matched to Active, else the first `started`), and sends nothing if the issue is already of that type or, for `completed` and `canceled`, already finished. `completed` and `canceled` expect the state last read. `started` carries the state from `finished` and expects that one, both when promoted and on Try again; if the issue is no longer there, the wish is dropped. On a conflict the other two are worked out again from the state just read instead of showing a note, so a teammate moving the issue at that moment does not leave it open. It replaces a waiting lane change, and a lane move made after it is dropped as for any finished issue. It never moves the card. It is always sent as its own update, never combined with a waiting owner or category change. A refusal shows the board's existing "Linear refused this change" note with Try again and Dismiss, which `retry` and `dismiss` accept as field `finish`. For an issue with no card on the board (a part not started, an earlier run) a refusal is dropped quietly.

### 8. Packages

- The thread that becomes a package keeps its issue, which becomes the package's issue. Its step: **Building** while parts remain, **Blocked** as usual, **Finished** while the current finish has its accepted `package_done` card (`packages.hasClosing`) and that card is not `abandoned`; **Stopped** if it is abandoned, the package was stopped, or the thread is archived. The first match wins in this order: Finished, Stopped, Blocked, Planning, Building, so archiving a finished package still closes its issue. Before a roadmap is confirmed it is **Planning**. The status also lists how many parts are merged, as "3 of 8 parts merged".
- **Finished** rewrites the status comment and moves the package's issue to Done; it adds no other comment (D6).
- **Sub-issues.** The coordinator sends its own issue text before saving the roadmap, then the parts' titles and descriptions, in teammate wording, after saving and before asking the user to confirm. The roadmap's own titles and scope are never sent to Linear: they are in the user's private words. Once the saved revision is confirmed and the package's issue exists in Linear, every item with no thread, a part title and description, and no `issue_id` (or a record marked `cancelled`, which is replaced when an item comes back) gets its issue reserved unless marked `create_refused`, all in one pass, each with its own id and key, as a child of the package's issue. Assignee nobody; state the one matched to Backlog. An item without both gets its issue as soon as the coordinator sends them. While the package's issue is still on its way, nothing is reserved for its parts; the pass reserves them all as soon as it exists. So a child is never sent before its parent, and `changes.js` needs no holding rule. While the package has no issue, parts not started wait.
- **Roadmap changes**, once confirmed: a new item gets a sub-issue the same way; a removed item's sub-issue is moved to a cancelled state and its record marked `cancelled` (a removed item with no issue just loses its record). Started items cannot change (existing rule). The coordinator rewords through `parts` at any time.
- **Starting a part.** `packages.js` calls `hub.linearUpdates.partStarted` after the coordinator's record has saved the member as the item's thread and before `openStub`, also on a retry: the link, saved text, `linear`, `tried`, `hands_off` and `suffix` move from the part record to the member thread and its run in one store change, and opening then takes the issue on as for any linked idea. A pass does the same for a member found without it, so a crash in between is repaired. The member's lead sends only a summary, and may reword under the rule above; the issue counts as made here.
- **Before a part starts**, its issue is not shown as a board card, and Link and Start on it are refused with "The package's coordinator starts this part."
- A part that starts with no issue reserved keeps any title and description from its part record, which move to the member's run, so its lead sends only what is missing. If the package's issue is on its way (reserved and not settled, or its run meets the conditions in section 5 and the pass has yet to reach it), the member's waits for it and is then a child. If the package has no issue linked or on its way (refused, unlinked or its text never sent), the member's is created without a parent.
- **If Linear refuses the parent** (`invalid`, `not-allowed` or `not-found` on a create that had `parent_id`), `settle` replaces only the refused create in the same store change, under a new key and the same id, without the parent, with "Part of <package issue's address>" at the end of its description, saved as `suffix`. The current link and any waiting take-on stay, so a part opened meanwhile is still assigned to the user. The same applies to a member created with `parent_id`.
- Follow-ups of a package member are ordinary threads with ordinary issues.

### 9. What leads are told

- `wc.js session list` gains, for a lead whose project has the switch on: `linear: { issue: null | {identifier, url, made_here}, needs: [fields], parts_missing: [item ids], blocked }`. Absent otherwise. `needs` lists the fields still wanted from the lead: `title` and `description` when they are not saved and no issue is linked or reserved, and `summary` when it is not saved. It is empty when a card would change nothing: the run is out of scope, unlinked or an import's arriving run. `parts_missing` lists items of the last saved roadmap with no thread that lack a title, a description or both, or whose issue Linear refused. It is empty when the package's run is out of scope, unlinked, an import's arriving run or stopped.
- `protocol/app/lead.md` gains one short section, "Keeping the Linear issue current":
  - When `session list` shows fields in `linear.needs`, send an `issue` card with those fields once the thread has work to do: at the start of a small fix, or once planning is agreed. A thread that only answers a question sends none.
  - Write for a teammate who has never seen the thread: what is being done and why it matters to them. Never quote or paraphrase what the user said in private, a stub's or package's summary, reviewer findings, agent names, local paths, or anything the user would not have said in public. No log of steps: the app adds the stage.
  - Refresh `summary` when it stops being true, and just before `done` so it says what changed.
  - `blocked` only when the work cannot go on, never for a question or approval waiting on the user. Clear it when work resumes.
  - Never hold up work for Linear, and never mention a Linear problem to the user unless they ask; the board shows it.
- `protocol/app/coordinator.md` gains the parts rules, including that an item still listed after both its title and description were sent was refused: try different text once, then leave it. `cards.md` and `cards-lead.md` list the kind and its fields. `docs/guide/linear.md` and the index `docs/guide/README.md` say what the switch does.

### 10. Additions to the shared service

- `createIssue` accepts `parent_id`, sent as `parentId`. `expect` on `updateIssue` also accepts `title` and `description` (string or null), compared like the other fields. Issue records gain `parent_id`. The write queue's own ordering is unchanged; a child is only created once its parent exists (section 8).
- Nothing else in `viewer/app/linear/` changes. In the board, `checkOpen` (`linear-board/actions.js`) treats every failed read other than `not-found` as Linear being unreachable, so an unexpected Linear error cannot stop a linked saved idea from starting; its owner warning is unchanged. That thread 2b3878b37f0c also edits `writes.js` and `reads.js` (D4): whichever merges second keeps both sets of fields.

### 11. Not included

Answering or reading comments; carrying the issue in a handoff; creating labels, states or teams; issues for work that began before the switch; showing the issue on a running thread's page.

### 12. Validation

Extend existing test files where named; new files only for the new module. Fake Linear only.

| What | Command |
|---|---|
| `parent_id` sent and read back; `expect` on title and description | `npm --prefix viewer test -- test/linear-writes.test.js test/linear-guarded-writes.test.js` |
| Shared create step: hand-made create unchanged, automatic one carries the agent line, two at once give one issue; a part target; failure clears the record that holds the id | `npm --prefix viewer test -- test/linear-board-create.test.js` |
| `finish` wish: each target, already finished, conflict, refusal, with a waiting lane change | `npm --prefix viewer test -- test/linear-board-changes.test.js` |
| Linked idea opens when Linear answers with an unexpected error | `npm --prefix viewer test -- test/linear-board-take-on.test.js` |
| A full read keeps an unfinished earlier run's and a part's record and changes, and gives them no placement | `npm --prefix viewer test -- test/linear-board-sync.test.js` |
| Steps table, fixed words, summary and blocked rules | `npm --prefix viewer test -- test/linear-updates-steps.test.js` (new) |
| Scope and `since`, creating, unlinking, linking another, reminder once, rounds, import, restart between save and send, outage ending in one status, key moments once, Done; a plan noticed with no browser open; a refused create not retried; an edit made in Linear during an outage kept; two rewordings during an outage both land; no comment queued for an issue whose create is refused; a link made before the switch not reused by the next round; `session list` shows the right `linear` field through the real route | `npm --prefix viewer test -- test/linear-updates.test.js` (new) |
| Package issue, all sub-issues at once, none reserved until the package's own exists, no roadmap title ever sent, roadmap add, reword and remove, part start and retry, a member opened while the package's issue is being created, or visited by the pass before its package, becomes a child, a part's rewording that settles after it starts is recorded on the member, one opened after it was refused gets its own issue, a part opened before the parent is refused still taken on (also with a restart before the refusal arrives) and still ending "Part of …" after a rewording, its status posted once after the fallback, a refused part listed as missing, an item dropped and put back, a reopened member going back to in progress, and left alone when a teammate has moved it, also while the move back is waiting, Link and Start refused for a part not started, parent refused, finish, finish then archive, reopen | `npm --prefix viewer test -- test/linear-updates-parts.test.js` (new) and `test/app-packages.test.js` |
| `issue` card shape, lead only, credential refused, synchronous, native tool list, printed receipt keeps `linear` | `npm --prefix viewer test -- test/card-receipt.test.js test/protocol-rules.test.js` and `bash machine/test/run.sh` |
| Settings switch and team choice, saved and shown again; a not-started part is not on the board | `npm --prefix viewer run test:browser -- project-linear.spec.js app-board-linear.spec.js` |
| Size and lint | `node test-support/code-checks.js` |

`viewer/app/cards.js`, `threads.js` and `routes.js` are over the size limit and frozen (`CONTRIBUTING.md`, Code size and linting): they may not grow, so each change there is a one-line call offset by moving code out, never a raised limit.

Update `viewer/AGENTS.md` for the new directory, and `test-support/test-map.json` for the new files.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Signing out or changing workspace in the seconds while an issue is being created, then coming back, could create it twice | Two unlikely things together; the leftover issue is visible and easy to delete | planning |
| A crash between queuing a lead's reminder and saving its mark can send that one reminder twice | Needs a crash inside a very short window; the lead sees one extra message, and a reminder is never lost | build |
| An issue reserved while Linear is unreachable or signed out is still created if the switch is turned off before Linear returns | Needs an outage and the switch turned off during it; the card already shows the issue as waiting, and it holds only text written for teammates | build |
| A later round of a package member whose sub-issue Linear refuses loses its "Follows" line at the next rewording, keeping "Part of" | Needs a later round, a refused parent and a rewording; only one line of text is lost | build |
| A blocker cleared and the sign-in restored before the next pass posts Blocked, then corrects it | An accepted card starts a pass at once, so both must happen within a fraction of a second; it corrects itself | verification-2 |
| A lost reply to the first status comment, then signing out and back in, can leave two identical status comments | Needs a lost reply and a sign-out together; a teammate sees one repeated comment | verification-2 |
| Work merged and reopened while signed out, then handed off, can still be moved to Done after signing in again | Needs an outage, a reopening and a hand-off in that order; one click undoes it | verification-2 |
| A title changed while the first create is on its way, which Linear then refuses, is not tried until the next change | Needs a refused create and an edit in the same moment; the board shows the refusal with Try again | verification-2 |
| Turning the switch off while an earlier edit to the same issue is still sending, with a merge in between, can still move the issue to Done | Needs a slow or unreachable Linear, a merge and the switch turned off together; one click undoes it | verification-3 |
| A blocker saved before the switch goes off, and cleared by the lead while it is off, still counts as blocked when the switch comes back on, until the lead sends the card again | Needs the switch turned off while work is blocked and the blocker cleared before it is back on; `session list` shows the lead the saved blocker | build |
| A key-moment comment still goes out if the thread changes step between the last check and the write queue | Needs the change inside a few local file writes, with no wait on Linear; the comment was true an instant earlier and the status corrects itself | verification-4 |
| A crash between marking a key-moment comment as handed over and queuing it, then a step change before the restart, sends the old comment | Needs a crash inside a very short window and a step change before the hub is back | verification-4 |
| Turning the switch off while a waiting comment is being handed over still sends that one comment | Needs the setting saved inside the same few file writes; one comment, true when it was written | verification-4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | The background pass runs from a confirmed roadmap while the real package Open action saves and opens a member: both complete, the member holds exactly one issue, and no part record still claims it. Covered in `linear-updates-parts.test.js` with the real store queue and thread locks | review-round-2 |

## Review Rounds

### Round 1 — 2026-12-31

**Lanes:** intent, GPT; mechanics, Gemini; cross-family: yes.

**Input:** `1287b075b`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | Roadmap titles, in the user's words, go to Linear | upheld | Spec 8: only coordinator-written titles are sent |
| intent | major | A part started before the package issue exists loses its place | upheld | Spec 8: reserved at confirmation, waits in the write queue |
| intent | major | Opening a linked idea waits for a Linear read | downgraded (minor) | The read is the user's own choice in the board plan (its D6, D7, D25) and already carries on when offline (`actions.js` checkOpen). Only an unexpected error stops it: 10 fixes that |
| intent | major | First in-scope later round reuses an old hand-made link | upheld | Spec 5: links record their round |
| intent | major | A queued retitle overwrites an edit made during an outage | upheld | Spec 5 and 10: compared just before sending |
| intent | major | Finished package archived early stays open | upheld | Spec 8: order of steps |
| intent | major | A member on the ordinary path gets no issue | upheld | Spec 9: `needs` says which fields |
| intent | major | Imported and handed-off rules conflict | downgraded (minor) | Handed away and imported are different threads; section 1 now says so |
| intent | minor | Finishing adds a fourth kind of comment | upheld | Spec 8: status only |
| mechanics | blocking | Full read drops earlier runs' and parts' records | upheld | Spec 3 and 4: `trackedIssues` |
| mechanics | blocking | Rewording has two owners and no path | upheld | Spec 3 and 5: outbox owns it, per field |
| mechanics | blocking | Parts cannot use the create step as written | upheld | Spec 5: thread or part target; 8: fallback in `settle` |
| mechanics | major | Plan unnoticed with no browser open | upheld | Spec 6: finds the slug itself |
| mechanics | major | Refused create is retried every pass | upheld | Spec 5: `create_refused` |
| mechanics | major | Earlier rounds invisible to the stage function | upheld | Spec 5: read from `thread.rounds` |
| mechanics | major | `partStarted` can run before the member is saved | upheld | Spec 8: order fixed |
| mechanics | major | Revised package or reopened member stuck at Done | upheld | Spec 6 and 8: stage key, `hasClosing` |
| mechanics | major | Three handoffs have no test | upheld | Spec 12 |
| mechanics | minor | Refused finish with no card; combined updates | upheld | Spec 7 |
| mechanics | minor | Another person's comment cannot be edited | upheld | Spec 6 |
| mechanics | minor | Assistant refusal and receipt field | upheld | Spec 5, 12 |

### Round 2 — 2026-12-31

**Lanes:** intent, Claude; mechanics, GPT; cross-family: yes.

**Input:** `d05601356`. **Outcome:** unclean.

**Changed since Round 1** (`git diff 1287b075b d05601356 -- docs/plans/linear-thread-issues/PLAN.md`):
- Sections 1, 3: scope wording for imported and handed-away threads; owners for rewording, tracked issues and a link's round.
- Section 4: board reads keep tracked issues.
- Section 5: create step takes a thread or a part; `create_refused`; rewording through the outbox with a guard; links carry their round; earlier runs read from `thread.rounds`.
- Section 6: stage key instead of `merged`; finds the plan without a browser; comment not ours is replaced.
- Section 7: finish sent alone; quiet refusal with no card.
- Section 8: coordinator-written titles only; parts reserved at confirmation; step order; `partStarted` order; parent fallback.
- Sections 9, 10, 12: `needs` and `parts_missing`; `expect` on title and description; `checkOpen` on unexpected errors; added tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | A part dropped then put back is stuck on its cancelled issue | upheld | Spec 8 |
| intent | minor | `needs` asks for text that cannot be used | upheld | Spec 9 |
| intent | minor | The parts reminder is used up by the first one | upheld | Spec 5: one per confirmed revision |
| intent | minor | A part with no description has no agent line | upheld | Spec 8: needs both |
| intent | minor | Rewording drops the added last line | upheld | Spec 5: one builder |
| intent | minor | Package create refused scatters its parts | upheld | Spec 8: parts wait; the parent-failed fallback is gone |
| intent | minor | `parts_missing` is vague | upheld | Spec 9 |
| mechanics | major | A child can be sent before its parent | upheld | Spec 8: held in `handOver` |
| mechanics | major | The fallback loses a waiting take-on | upheld | Spec 8 |
| mechanics | major | Comments can fail against a reserved issue | upheld | Spec 6: held until the issue exists |
| mechanics | major | Rewording drops the added last line | downgraded (minor) | Same as the intent finding: a lost link line loses no work |
| mechanics | major | A reopened member stays Done; `awaiting_done` unmapped | upheld | Spec 6 |
| mechanics | minor | A refused part retries every pass | upheld | Spec 5, 8 |
| mechanics | minor | A refused rewording retries every pass | upheld | Spec 5: `tried` |
| mechanics | minor | Overlap of the pass and opening a part | check-once-built | Check Once Built 1 |

### Round 3 — 2026-12-31

**Lanes:** intent, Claude; mechanics, GPT; cross-family: yes.

**Input:** `ee78fe82e`. **Outcome:** unclean.

**Changed since Round 2** (`git diff d05601356 ee78fe82e -- docs/plans/linear-thread-issues/PLAN.md`):
- Section 3: records gain `tried`, `hands_off` for parts, and `reminded` per roadmap revision.
- Section 5: each rewording is tried once; one function builds descriptions; a refused create waits for different text, for parts too; one parts reminder per confirmed revision.
- Section 6: `awaiting_done` is Building; reopened work leaves Done; status and comments wait until the issue exists.
- Section 8: a child's create is held until the package's issue exists; a cancelled part that comes back gets a new issue; parts need a title and a description; the no-parent fallback replaces only the create and keeps a waiting take-on.
- Section 9: when `needs` is `null`; what `parts_missing` lists.
- Sections 10, 12 and Check Once Built 1: matching service wording and tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | `parts_missing` never empties for a package out of scope | upheld | Spec 9 |
| intent | minor | A started part waits on its package's refused issue | upheld | Spec 8: gets its own issue without a parent |
| intent | minor | A dropped part is created only to be cancelled | upheld | Spec 8: nothing reserved before the package's issue exists |
| intent | minor | A refused part is invisible | upheld | Spec 5, 9: listed in `parts_missing` |
| intent | minor | "No title or description" is ambiguous | upheld | Spec 9 |
| intent | minor | A started member has nowhere to keep `no_parent` | upheld | Spec 3, 8: `suffix`, moved with the link |
| mechanics | major | Parent of a held child is not saved, so the fallback misses it | upheld | Spec 8: holding rule cut; the parent is in the saved request from the start |
| mechanics | major | Removed part is published, then cancelled | upheld | Spec 8: same cut |
| mechanics | major | Held children are released with the switch off | upheld | Spec 8: same cut; only the pass, which checks the switch, reserves them |
| mechanics | major | A status row for a refused issue blocks the run's slot | upheld | Spec 6: no row before the issue exists |
| mechanics | major | Reopening can overwrite a teammate's move | upheld | Spec 6, 7 |
| mechanics | major | Two rewordings in an outage make the app conflict with itself | upheld | Spec 5: one row per field |
| mechanics | minor | The added last line is not saved with the member | upheld | Spec 3, 8: `suffix` |

### Round 4 — 2026-12-31

**Lanes:** intent, Claude; mechanics, GPT; cross-family: yes.

**Input:** `6c9d177b9`. **Outcome:** unclean.

**Changed since Round 3** (`git diff ee78fe82e 6c9d177b9 -- docs/plans/linear-thread-issues/PLAN.md`):
- Section 3: `suffix` on run and part records replaces `no_parent`.
- Section 5: a member waits while its package's issue is being created; one outbox row per field; a refused part is listed instead of showing a note.
- Section 6: nothing enters the outbox before the issue exists; rows are removed when a run changes issue; reopening only from the state this feature set.
- Section 7: a conflict drops `started`.
- Section 8 (D27): parts are reserved only once the package's issue exists, so the holding rule is gone; what moves with a part when it starts; a member whose package has no issue.
- Sections 9, 10, 12: `parts_missing` contents and when it is empty; matching wording and tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | A member with a title but no summary is never reminded | upheld | Spec 5: reminder follows `needs` |
| intent | minor | `needs` asks that member for text it already has | upheld | Spec 9: `needs` lists the missing fields |
| intent | minor | A coordinator cannot tell when to stop on a refused part | upheld | Spec 9: try once, then leave it |
| intent | minor | A rewording in flight when a part starts loses its result | upheld | Spec 6 |
| mechanics | major | A waiting move back can overwrite a teammate's move | downgraded (minor) | Needs a move in the seconds another change is being sent, or before Try again; one move undoes it. Fixed anyway: Spec 7 |
| mechanics | major | A teammate's own move to Done is taken for the app's | downgraded (minor) | The work has been reopened, so in progress is right whoever closed it. Spec 6 now says so |
| mechanics | major | A member missing only its summary is not told | downgraded (minor) | `needs` was `issue` in that case, so the lead was asked, for too much. Spec 9 |
| mechanics | major | A member visited before its package gets an unattached issue | upheld | Spec 5, 8: an eligible package counts as on its way |
| mechanics | major | A part's rewording loses its result when the part starts | downgraded (minor) | Only later rewordings stop; no work or issue is lost. Fixed: Spec 6 |
| mechanics | minor | An old issue's row holds the only status slot | upheld | Spec 6 |

### Round 5 — 2026-12-31

**Lanes:** intent, Claude; mechanics, GPT; cross-family: yes.

**Input:** `cd20c5ac4`. **Outcome:** clean.

**Changed since Round 4** (`git diff 6c9d177b9 cd20c5ac4 -- docs/plans/linear-thread-issues/PLAN.md`):
- Sections 5, 8: what counts as a package's issue being on its way; the reminder follows `needs`.
- Section 6: `finished` records the finished state whoever set it; results go to the record that holds the issue now; all rows for an old issue are removed.
- Section 7: a move back to in progress carries the state it expects.
- Section 9: `needs` is a list of missing fields; when a coordinator stops on a refused part.
- Section 12: matching tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | Two rounds sharing one issue can swap status comments | downgraded (minor) | Needs the user to link the old round's issue to the new round while an update to it is still unsent; the worst result is an old comment being rewritten. Fixed anyway: Spec 3, 6 |
| mechanics | minor | The reopen rule contradicts itself on who closed the issue | upheld | Spec 6 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Send and read an issue's parent, and guard title and description edits (Spec 10) | `linear/writes.js`, `reads.js`, fake Linear, their tests | Standard (gpt-6.1-terra) | wc-2ab380abd9d0-worker | linear-writes, linear-guarded-writes | done |
| T2 | Saved records, their helpers, and the fixed words sent to Linear (Spec 3, 6) | `linear-board/store.js`, `linear-updates/steps.js` | Standard (gpt-6.1-terra) | wc-2ab380abd9d0-worker-2 | linear-updates-steps, linear-board | done |
| T3 | The `issue` card through the machine service, and what leads are told (Spec 5, 9) | `card.js`, `machine/`, `protocol/app/` | Standard (gpt-6.1-terra) | wc-2ab380abd9d0-worker-6 | card-receipt, protocol-rules, machine suite | done |
| T4 | Shared create step, finishing an issue, tracked issues, opening on odd errors (Spec 5, 7, 8, 10) `tricky` | `linear-board/actions.js`, `changes.js`, `sync.js` | Standard (gpt-6.1-terra) | wc-2ab380abd9d0-worker-4 | linear-board-create, -changes, -take-on, -sync | done |
| T5 | The project switch and team choice (Spec 4) | `linear-board/index.js`, `routes.js`, `project-linear-board.js` | Standard (gpt-6.1-terra) | wc-2ab380abd9d0-worker-7 | project-linear.spec, app-board-linear.spec | done |
| T6 | Runs, the lead's text and creating issues (Spec 1, 5, 9) `tricky` | `linear-updates/index.js`, `card.js`, hub wiring | Standard, effort high (gpt-6.1-terra) | wc-2ab380abd9d0-worker-11 | linear-updates | done |
| T7 | Status comment, key moments, rewording and Done (Spec 5, 6) `tricky` | `linear-updates/index.js` | Standard, effort xhigh (gpt-6.1-terra) | wc-2ab380abd9d0-worker-13 | linear-updates | done |
| T8 | Packages and their sub-issues, with Check Once Built 1 (Spec 8) `tricky` | `linear-updates/parts.js`, `index.js`, `packages.js` | Standard, effort xhigh (gpt-6.1-terra) | wc-2ab380abd9d0-worker-14 | linear-updates-parts, app-packages | done |
| T9 | User guide, routers, test map and moved source references | `docs/guide/`, `viewer/AGENTS.md`, `test-map.json` | Standard, effort high (gemini-helium) | wc-2ab380abd9d0-worker-15 | code checks, pick-tests | done |
| T10 | Later rounds, imports, noticing the plan, and reminders (Spec 5, 6) `tricky` | `linear-updates/`, `views.js` | Standard, effort high (gpt-6.1-terra) | wc-2ab380abd9d0-worker-11 | linear-updates, app-rounds | done |
| T11 | Correct three Linear tests this build left stale or unsteady | `linear-client.test.js`, `linear-board-sync.test.js` | Light (gpt-6-luna) | wc-2ab380abd9d0-worker-10 | all linear tests | done |
| T12 | Correct the new Linear guide text and its sources | `docs/guide/linear.md` | Light (gpt-6-luna) | wc-2ab380abd9d0-worker-17 | code checks, protocol-rules | done |
| T13 | Package status while the roadmap is edited or empty, and tests the Spec names but nothing covers `tricky` | `linear-updates/index.js`, `linear-updates*.test.js` | Standard (gpt-6.1-terra) | wc-2ab380abd9d0-worker-18 | linear-updates, app-packages | done |
| T14 | Fix the six code gaps from verification attempt 1 (`REMEDIATION-1.md`) `tricky` | `linear-updates/`, `linear-board/actions.js`, `changes.js`, `packages.js`, their tests | Standard, effort high (gpt-6.1-terra) | wc-2ab380abd9d0-worker-19 | linear-updates, linear-board, app-packages | done |
| T15 | Two unsteady tests, and a waiting comment whose thread is gone | `linear-privacy.test.js`, `linear-updates-parts.test.js`, `linear-updates/outbox.js` | Light (gpt-6-luna) | wc-2ab380abd9d0-worker-20 | all linear tests | done |
| T16 | Fix the seven gaps from verification attempt 2 (`REMEDIATION-2.md`) `tricky` | `linear-updates/`, `linear-board/actions.js`, `changes.js`, their tests | Standard, effort high (gpt-6.1-terra) | wc-2ab380abd9d0-worker-21 | all linear tests, app-packages | done |
| T17 | One rule for when a key-moment comment may be sent, and the five other gaps from verification attempt 3 (`REMEDIATION-3.md`) `tricky` | `linear-updates/`, `linear-board/actions.js`, their tests, `docs/guide/linear.md` | Standard, effort xhigh (gpt-6.1-terra) | wc-2ab380abd9d0-worker-22 | all linear tests, app-packages, project-linear.spec | done |
| T18 | Merge main's Linear setup page and make it work with thread issues `tricky` | `linear-board/changes.js`, `linear-setup/items.js`, `linear-setup-thread-issues.test.js` | Standard, effort high (gpt-6.1-terra) | wc-2ab380abd9d0-worker-23 | all linear tests, app-packages, app-rounds, linear-setup.spec | done |

## Log
- Settled (D28): review decision after round 3 (three unclean rounds): check-in `needs` card 88684562-4e8d-89e0-0b2d-8116e72d4203, keep going or talk about it.
- Ready check 2026-12-31: hub and machine service answer; claude, codex and gh installed; GitHub signed in; Codex preflight passes. Ready.
- 2026-12-31 — Build split into T1 to T9. Shared names are in `INTERFACES.md`. Check Once Built 1 is owned by T8.
- 2026-12-31 — T1 accepted (band: scout): Issues can be created under a parent, and title and description edits are guarded.
- 2026-12-31 — Choice: T1, linear-writes.test.js: also covers a null and an invalid parent, and a refused queued parent
- 2026-12-31 — Choice: T1, linear-guarded-writes.test.js: also covers empty strings and invalid text types
- 2026-12-31 — Choice: T1, helpers/linear.js: the parent uses the fake's existing relation mapping and failure hook
- 2026-12-31 — T2 accepted (band: bigger-scout): Saved records, their helpers and the wording of updates. T4 narrows tracked issues to earlier runs and strengthens that test.
- 2026-12-31 — Choice: T2, store.js: tracked issues also included the current run (T4 changes this to earlier runs only)
- 2026-12-31 — Choice: T2, steps.js: one address per line, with the package count right after
- 2026-12-31 — Choice: T2, steps.js: plural wording when there are no addresses; an empty description gives an empty string
- 2026-12-31 — Choice: T2, steps.js: the blocked reason shows only when the step is Blocked, so a stopped or merged run shows its summary
- 2026-12-31 — Choice: T2, steps.js: the parts line shows whenever a count is passed, so callers leave it out before a roadmap exists
- 2026-12-31 — T3 sent back (new brief, same tier): `session list` lost the `linear` field in the shell and in some lead modes, code was packed onto one line to fit a size limit, and two protocol sentences were unclear.
- 2026-12-31 — T5 sent back (new brief, same tier): turning the switch off depended on a cached health reading. Its second attempt starts once T4 is merged, so its unstarted-part test can pass.
- 2026-12-31 — T3's boundary now includes a new `machine/test/native-tools.test.js`, because the existing native tool tests are at their size limit (lead). T9 gives it a test map entry.
- 2026-12-31 — T4 accepted (band: self): The board can create an issue for a thread or a package part, finish or reopen one, and keep reading tracked ones. Three small edge cases in finishing go to T6.
- 2026-12-31 — Choice: T4, linear-board-take-on.test.js: holds the reopen retry test, to keep the changes test file under 1,000 lines
- 2026-12-31 — Choice: T4, linear-board-create.test.js: the create race runs a direct reservation against the board's create
- 2026-12-31 — Choice: T4, linear-board-create.test.js: the restart case stops the hub before the saved request reaches the write queue
- 2026-12-31 — Choice: T4, linear-board-changes.test.js: a small direct store fixture covers separate waiting changes
- 2026-12-31 — Choice: T4, changes.js: tried text is the built description, its added last line included
- 2026-12-31 — Choice: T4, match.js: finishState chooses the state for each target
- 2026-12-31 — T5 accepted (band: scout): The project setting: Give new threads an issue, and which team new issues go to.
- 2026-12-31 — Choice: T5, linear-board.test.js: a stand-in that fails every Linear request while reporting good health
- 2026-12-31 — Choice: T5, index.js: the team is saved whenever it is sent, even with the switch off, and comes back if that team is followed again
- 2026-12-31 — Choice: T5, project-linear-board.js: the switch and team save at once, like the board's other controls
- 2026-12-31 — Choice: T5, app-board-linear.spec.js: restarts the isolated server after writing the saved board file
- 2026-12-31 — Choice: T5, Screenshots: the switched-off picture is phone width only
- 2026-12-31 — T3 accepted (band: scout): A lead can send the text for its Linear issue, and the session list and lead guidance cover it. The report predates the last commit (37af63184, tests moved to native-tools.test.js); the full machine suite passed with it (2725 pass, 0 fail).
- 2026-12-31 — Choice: T3, card.js: texts must be non-empty and parts must name distinct items with at least one text
- 2026-12-31 — Choice: T3, native tools.js: who sees the linear field follows the offered card schema, not a second list of modes
- 2026-12-31 — Choice: T3, machine/lib/native/card-result.js: result shaping moved out to make room in the frozen tools file
- 2026-12-31 — Choice: T3, coordinator.md: part texts are sent after every roadmap save, changes included
- 2026-12-31 — T6's first attempt (worker-8) reported after only the three board corrections. Those are taken (476169ee9, 2534f264e, c9119aae0; 67 tests pass). T6 is split: rounds, imports, the plan and reminders become T10, which runs before T7. The second attempt gets a rewritten brief, holding the worker's draft and its known faults, and starts at high effort.
- 2026-12-31 — Clarification (lead): in Spec 5 an empty description means the lead left the field out. The `issue` card still refuses `""`; an issue made from title and summary alone uses the summary and the agent line as its description.
- 2026-12-31 — T1's acceptance missed two tests in `linear-client.test.js` that expect issue records without `parent_id` (found by worker-9). A run of every Linear test on the merged code gave 499 pass, 3 fail: those two, and one sync test that passes alone. T11 corrects all three.
- 2026-12-31 — T11 accepted (band: scout): Two Linear client tests expect parent_id, and one sync test waits for the setup's read.
- 2026-12-31 — T6's second attempt (worker-9, 40c073c58) is merged but not accepted. It stopped over an empty description, which the lead has settled. Checked on the merged code (band: self): 1271 pass, 2 fail, both the stale tests T11 corrects. Left for T10's step 0: four tests, moving unrelated done-card code out of the Linear card file, and lighter passes. T6 is done when those are.
- 2026-12-31 — Choice: T6, runs.js: a board is found by its saved key, so a project that is no longer registered still answers cleanly
- 2026-12-31 — Choice: T6, index.js: a thread write counts as a change when its first lead's start time appears or changes
- 2026-12-31 — Choice: T6, tests: the done-card tests replace the pull request check with a stand-in
- 2026-12-31 — Clarification (lead): in Spec 5, "the mark is saved with the send" means the reminder is queued first and its `reminded` mark saved straight after, with no extra receipt. A crash between the two may repeat one reminder but never loses one.
- 2026-12-31 — T6 accepted (band: self): new threads get one Linear issue from the lead's text, through the real card route. Finished by T10's worker.
- 2026-12-31 — T10 accepted (band: self): later rounds get their own issue, imports skip the arriving round, a plan is noticed with no page open, and a lead is reminded once per run. Merged code: 1357 pass, 0 fail. The extra reminder receipt it keeps on the thread was ruled out by the lead; T7 removes it first.
- 2026-12-31 — T6 and T10 have no comparison record: both workers reported as unfinished, and neither has a screen.
- 2026-12-31 — Clarification (lead): "Follows" and "Part of" are the last paragraph of the text we supply, saved as `suffix`; the agent line comes after. Rewording builds from the lead's text plus `suffix`, never from what Linear returned.
- 2026-12-31 — Choice: T10, card-admission.js and done-rows.js: the two pieces moved out of cards.js have their own files
- 2026-12-31 — Choice: T10, views.js: `noticePlan` is shared by the page and the background pass
- 2026-12-31 — Choice: T10, index.js: a reminder's step comes from `packages.memberStage`
- 2026-12-31 — Clarification (lead): in Spec 6, "If several are due at once" counts only key moments not yet handed to the write queue. A run has one key-moment row at a time; later moments wait, then only the latest is posted and the rest are marked told. An outage can so end with at most two key-moment comments: the one already handed over and the latest. The status comment works the same way: the update already handed over goes out, then only the newest, as an edit of the same comment, so one status comment shows the latest step after at most two writes. The shared write queue is unchanged.
- 2026-12-31 — T7's first attempt (worker-12, merged as a230d9d11, not accepted) stopped over the outage question the lead has answered. Merged code: 571 pass, 0 fail. Review (band: self) found a refused finish sent again on every pass, one bad row stopping the pass, dropped writes recorded as posted, finished runs never skipped, and nine missing or partial tests. The second attempt gets a rewritten brief and starts at xhigh effort.
- 2026-12-31 — Choice: T7, outbox.js: the saved rows, handing over and settling have their own file
- 2026-12-31 — Choice: T7, index.js: a ready moment missed before the merge is marked told when the merged one is queued
- 2026-12-31 — T7 accepted (band: self): each run keeps one status comment, posts the ready, blocked and merged moments, follows rewording, and moves its issue to Done and back. The whole viewer Node suite, run cold on the merged code: 237 files pass, 1 fails.
- 2026-12-31 — That failure, `app-agy-succession.test.js`, and worker-13's `app-quiet.test.js` are timing failures main already has. Under the same load the merge-base with `origin/main` fails the same two tests: "same-commit status gates the replay of a lost pooled POST" in 11 of 30 runs and "replayed result delivery leaves a later stall untouched" in 4 of 30. This branch failed them in 3 of 20 and 6 of 20.
- 2026-12-31 — Clarification (lead): `finish_refused` marks a run whose move to Done Linear really refused, not one offline, signed out or in conflict. It is cleared when the work is reopened, when the run gets another issue and on Try again. T8 adds the last two.
- 2026-12-31 — Clarification (lead): a row's `handed` flag is saved before `writes.add` and cleared only when that clearly refuses the row, so a row the queue may already hold never takes new text. T8 changes the order first.
- 2026-12-31 — Choice: T7, outbox.js: a status or key moment not yet handed over takes the newest text under the same key; title and description rows never do
- 2026-12-31 — Choice: T7, index.js: which runs a full pass has already looked at is kept in memory, so a restart looks at each once
- 2026-12-31 — T8 accepted (band: self): A package's parts are sub-issues of its issue, and a part's issue passes to the thread that starts it. Check Once Built 1 is covered in both orders. Both of the lead's T7 rulings are in.
- 2026-12-31 — Choice: T8, outbox.js: an older row with no handed flag is never given new text
- 2026-12-31 — Choice: T8, linear-board/index.js: known Linear and disk errors in a package member's take-on are logged and do not stop Open; anything else still does
- 2026-12-31 — Choice: T8, parts.js: text the member already has wins over the part's; a member that already has another issue keeps it
- 2026-12-31 — Choice: T8, parts.js: a removed part keeps its text, used again if the item comes back
- 2026-12-31 — Choice: T8, card.js: a coordinator's edit to a started part goes to the thread that holds it
- 2026-12-31 — T8's merged code: 708 pass, 1 fail (every Linear and package test, with rounds, sessions and cards). The failure, "Linear sign-in stays out of server outputs and machine requests" in `linear-privacy.test.js`, is a race in the test that main already has: under the same load main fails it in 10 of 24 runs and this branch in 8 of 24, with the same error (`Cannot read properties of undefined (reading 'startsWith')`).
- 2026-12-31 — T8's review found that a finished package is never skipped by the background pass. T9 fixes it first.
- 2026-12-31 — Checked before verification: the values the tests set by hand against what the app really saves. No field name, type or shape read by `linear-updates/` is wrong. Many tests give a first-round thread a `round`, which the app only writes from round 2. In a scratch copy, those tests were switched to a real progress card and dated `done` and `merged` cards: 118 of 120 pass, and the other two fail only because that edit also added `at` to cards posted through the card route, which refuses it.
- 2026-12-31 — T9's worker runs on Gemini, so two providers have built: verification uses two verifiers, GPT and Gemini.
- 2026-12-31 — T9 accepted (band: bigger-scout): Finished packages are skipped by the background pass; guide, routers, test map, moved source references and the settings spacing. The scout found wrong sentences and citations in the new guide text, which T12 corrects.
- 2026-12-31 — Choice: T9, project-linear.css: the second switch gets 20px above it through a sibling selector, to match the rule above the first
- 2026-12-31 — Choice: T9, test-map.json: changes to linear-updates/ also run app-packages.test.js
- 2026-12-31 — Choice: T9, docs/guide/linear.md: two question sections cover the switch; the sentence that finishing sends nothing now says when the switch is off
- 2026-12-31 — Choice: T9, docs/guide/linear.md: role files are cited as sources for what leads are told to write
- 2026-12-31 — Choice: T9, linear-updates/index.js: a package counts as settled on its saved finish and Finished status, with no merged comment expected
- 2026-12-31 — T9's merged code: every Linear test with packages, rounds and protocol rules, 802 pass, 0 fail; code checks passed.
- 2026-12-31 — T12's first worker (worker-16, Gemini) was refused a command before it confirmed its handoff and never began. Stopped; replaced by a GPT worker on the same brief. Not a failed attempt at the task.
- 2026-12-31 — T12 accepted (band: scout): The Linear guide text now matches what the code does, and every sentence is cited to lines that show it.
- 2026-12-31 — Choice: T12, docs/guide/linear.md: two more sources, for the agent line and for the switch starting off
- 2026-12-31 — Spec commands on the merged code (ec00a465e, before T12's guide text): `project-linear.spec.js` and `app-board-linear.spec.js` 84 pass; `bash machine/test/run.sh` 2725 pass, 0 fail, 3 skipped.
- 2026-12-31 — A scout compared every Spec rule with the code. Two faults go to T13 with nine missing tests: a building package shows Planning while its roadmap is being edited, and a package with no roadmap posts "0 of 0 parts merged". Two rare cases went to Accepted Risks.
- 2026-12-31 — Choice: an `issue` card sent while the switch is off, or for a thread out of scope or unlinked, gets its receipt before its text is checked. Nothing is stored or sent, so the 422 checks apply only to text that would be saved.
- 2026-12-31 — T13 accepted (band: self): A package keeps Building while its roadmap is edited, and posts no parts count before it has parts. Nine tests the Spec names were added, each shown to fail on a deliberate break.
- 2026-12-31 — Choice: T13, the two status tests are in linear-updates-sending.test.js and the other seven in linear-updates.test.js, to keep the parts file under 1,000 lines
- 2026-12-31 — Choice: T13, linear-updates.test.js: the archived-thread test turns off early passes so it can archive the thread before any pass runs
- 2026-12-31 — All 13 tasks are done. Merged code: 813 pass, 0 fail; code checks passed. Verification attempt 1 starts with a GPT and a Gemini verifier.
- 2026-12-31 — Verification attempt 1 on 1d0c5928f: GPT verifier FAIL with seven gaps, Gemini verifier PASS. None is a rare path. Six code gaps go to T14; the seventh, a missing cause note, is recorded with the remediation file.
- 2026-12-31 — T14 accepted (band: self): all six gaps from verification attempt 1 are fixed, each with a test that fails on the old code. Its combined run failed in two tests; the causes are in the tests, are proven in `REMEDIATION-1.md`, and go to T15.
- 2026-12-31 — Choice: T14, linear-board/actions.js: unlinking in a later round, before its first pass, also marks that round unlinked
- 2026-12-31 — Choice: T14, linear-updates/index.js: reopening cancels only the finish its own run asked for
- 2026-12-31 — Choice: T14, tests: early passes are turned off while the unlink happens, and sign-out and sign-in use the real routes
- 2026-12-31 — T15 accepted (band: scout): Both unsteady tests wait for the event they depend on, and a waiting comment whose thread is gone is dropped. I ran the combined command three times on its final commit, because the worker had not rerun it after its last fix.
- 2026-12-31 — Choice: T15, linear-updates-parts.test.js: the last check is that the pass ran at least once, since a saved change can rightly start another
- 2026-12-31 — All 15 tasks are done. Three combined runs on the final code: 718 pass, 0 fail each. Verification attempt 2 starts with a GPT and a Gemini verifier.
- 2026-12-31 — Verification attempt 2: the second verifier, on the Gemini provider, hit a usage limit before checking anything and gave no verdict. At the lead's choice a Claude verifier takes its place on the same commit and brief, with a closer look at T9. The service had recorded the limit message as a report and would not refill that slot, so the Claude verifier runs in its own one-slot round (103eda32). This is still attempt 2 and uses up no fix attempt.
- 2026-12-31 — Verification attempt 2 on 6b4aa9b66: GPT verifier FAIL with eleven gaps, Claude verifier FAIL with three, one in both. Seven go to T16, four are rare paths (Accepted Risks), and two are not gaps (`REMEDIATION-2.md` says why).
- 2026-12-31 — T16 accepted (band: self): fixed the seven gaps from verification attempt 2. Three combined runs 731 pass, 0 fail; 0 of 24 loaded runs failed
- 2026-12-31 — Choice: T16, linear-board/actions.js: Start also writes its link through the new `writeLink`, so every board action writes the round in one place
- 2026-12-31 — Choice: T16, linear-updates/index.js: when the current round is out of scope, earlier rounds are brought up to date without looking up the plan, and skipped once everything they owe is done
- 2026-12-31 — Choice: T16, linear-updates/index.js: also fixed an earlier round's owed status and comment being dropped once the later round was archived
- 2026-12-31 — Choice: T16, linear-updates/outbox.js: waiting comments now save which moment they belong to; rows saved without one are kept
- 2026-12-31 — Choice: T16, linear-updates-sending.test.js: the signed-out coalescing test now expects a cleared, unsent blocker to leave the outbox
- 2026-12-31 — Choice: T16, tests: added a deleted issue case for merge and reopen, and a round check on the real package Open
- 2026-12-31 — Spec 3's record shape now lists the outbox row's `moment`, which T16 needed to drop a blocked comment that is no longer true. Behaviour is unchanged.
- 2026-12-31 — Verification attempt 3 starts with a GPT and a Claude verifier. Gemini built T9, but its top tier had reached its usage limit, and the lead chose Claude in its place for attempt 2.
- 2026-12-31 — Verification attempt 3 on `ff7ad567b`: both verifiers FAIL. One fault, a key-moment comment that is no longer true, survived two fix attempts in new forms, so it went to the lead with a proposed rule for Spec 6. Five other gaps to fix, three rare, and two machine test failures shown to be on main. `REMEDIATION-3.md` has them all.
- 2027-01-01 — Clarification (user, card 6d9810b0-2981-1f2a-0a27-e13ceb05f4c0, "Fix it"): Spec 6 now says a key-moment comment is posted only while it is true, checked again just before sending, and marked told only when it enters the write queue. It replaces "If several are due at once, ... the others are marked as told" and the matching part of the earlier clarification; a comment already in the write queue still goes out as it is. The five other gaps are fixed in the same task. If this gap shows up again in any form, stop and message the lead before another fix.
- 2027-01-01 — T17 starts at effort xhigh: the comment gap came back after T14 and T16.
- 2027-01-01 — Clarification (lead, asked by T17): an `issue` card stores nothing while the switch is off, so a blocker cannot be raised or cleared then. T17's table leaves those cells out with a reason. A blocker saved earlier stays saved; the effect is in Accepted Risks. This corrects `REMEDIATION-3.md`, where the new rule was expected to close every old blocked comment after the switch comes back on: it closes those where the thread's step has moved on, such as a merge, and not this one.
- 2026-12-31 — T17 accepted (band: self): one rule decides when a key-moment comment may be sent, and the five other gaps from verification attempt 3 are fixed. Three combined runs 753 pass, 0 fail; 0 of 24 loaded runs failed
- 2026-12-31 — Choice: T17, linear-updates/index.js: an earlier round stays due while it has an unsent row, even if its saved status and merge mark look settled
- 2026-12-31 — Choice: T17, linear-updates/index.js: a full pass also forgets threads missing from the scan, so they are looked at again
- 2026-12-31 — Choice: T17, linear-updates/outbox.js: a ready row saves the pull requests it names, so only those are marked told
- 2026-12-31 — Choice: T17, linear-board/actions.js: unlinking drops the unsent rows of both the link's round and the current one
- 2026-12-31 — Choice: T17, linear-updates-moments.test.js: one fake workspace per condition is reused for all the changes; blockers that cannot be raised or cleared with the switch off are left out, and threads the board cannot link are too
- 2026-12-31 — Choice: T17, linear-updates-parts.test.js: the queue replay test hands its made-up status over directly, because a pass now drops a status with no step behind it
- 2026-12-31 — Choice: T17, docs/guide/linear.md: the answers on linking and on outages follow the new rule
- 2026-12-31 — Choice: T17, project-linear.spec.js: the overflow check uses 390 x 844
- 2027-01-01 — The lead approved merging origin/main (`ea3b574c6`) before verification attempt 4; merged as `c7a50ee95`. That commit is the new comparison commit
- 2027-01-01 — Choice: T18, actions.js: `reserveCreate` holds every rule for creating an issue; `reserveIssue` keeps the name and arguments main's tests call, and only opens the store change around it
- 2027-01-01 — Choice: T18, helpers/linear-updates.js: the shared setup waits for the first board read to finish; a read still under way put back a state a test had just set (0 of 72 loaded runs fail after, 2 of 24 before)
- 2027-01-01 — Three tests from main fail now and then on main itself, each a race inside the test: linear-writes "1 all operations…" (5 of 96 loaded runs on main), linear-board-changes "an applied move with a lost reply…" and linear-guarded-writes "guarded refusal settles…" (9 of 72 together). Left as they are
- 2027-01-01 — Clarification (lead): when Linear refuses the setup page's create for a thread, the lead's first `issue` card may make the app create one, since the refused issue never existed. Setup, resumed or retried, then sees the thread's link and never creates a second issue
- 2027-01-01 — Clarification (lead): T18's test of a setup row proposed before a part got its issue is dropped. A part holds its issue id before the create is sent, so that order cannot happen; the order that can is tested instead
- 2027-01-01 — T18 accepted (band: self): Thread issues and the Linear setup page share one create step; a create given up on a workspace change is released everywhere, and setup sees issues held by unstarted parts
- 2027-01-01 — Choice: T18, linear-setup-thread-issues.test.js: early passes are turned off and driven by hand to control the order; the workspace is switched through the real route just before the saved create is handed over
- 2027-01-01 — Choice: T18, linear-setup-thread-issues.test.js: two cases added, an unstarted part when the workspace changes and the lead's late-card case
- 2027-01-01 — Choice: T18, items.js: an issue held by a part is shown as used with its public title and no thread
- 2027-01-01 — Choice: T18, test-map.json: the new test runs for board, setup and updates changes
- 2027-01-01 — Verification attempt 4 checked `df90925b1`: the Claude verifier passed it with no gaps, the GPT verifier reported four. The lead accepted gaps 1 to 3 as rare paths and dropped gap 4, so the attempt counts as passed
- 2027-01-01 — Dropped gap (lead): the automatic create checks that the thread is on the board (`linear-updates/index.js:205`) before calling `reserveCreate`, which also refuses a thread that is not. The caller decides whether there is anything to do and `reserveCreate` refuses a bad request: a skip and a guard, not one rule in two places
