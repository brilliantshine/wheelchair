---
slug: linear-changes
status: verifying
created: 2026-12-30
---

# Notice changes made in Linear

**Idea:** `IDEA.md` says what this is for and why. Read it first. `MAP.md` describes the code this builds on.

## Open Questions

None.

## Watch List

Empty.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Check about once a minute, only for what changed, only while something watches; no public address | Settled in the package | adopted |
| D2 | Issues and comments keep separate positions; watchers resume by name after a restart | Settled in the package | adopted |
| D3 | Plan mode is thorough | Three later parts rely on this | user |
| D4 | A watcher belongs to a project and a name, not to a workspace | Every other service call names a project, and a project must only hear about its own workspace (IDEA Constraints) | defaulted |
| D5 | Everything a workspace's check needs is in one file in that workspace's folder | One atomic save per step, and one bad file cannot affect another workspace | defaulted |
| D6 | When a project leaves a workspace, its undelivered changes are dropped, and it starts again in the next one | IDEA, What good looks like | defaulted |
| D7 | Read newest first with the existing forward paging, and move the position only after every page is read | The draft's oldest-first paging needed a second paging style. Reading everything before moving the position does not depend on the order at all | defaulted |
| D8 | Too many changes to replay becomes a `reset` | Bounds the file and the requests with the signal watchers already handle | defaulted |
| D9 | No usage-budget headers and no 20% threshold; checks obey the client's existing pause | A check costs about 120 requests an hour of 5,000. The client has no budget tracking today and nothing here needs it | defaulted |
| D10 | A new person in a workspace needs no owner record in the file | It is only possible after a sign-out, and sign-out deletes the file (`attempts.js:119`, `signin.js:118`) | defaulted |
| D11 | MAP's unchecked Linear schema was read in Linear's published `schema.graphql` on 2026-12-30: `updatedAt` `gte` filters exist on issues and comments; `orderBy: updatedAt` is newest first with `first`; `includeArchived` includes archived but not deleted items; `Issue.trashed` is true or null; `Comment.issueId` can be null; some background changes do not move `updatedAt` | Resolves MAP "Not checked" for the parts the Spec relies on | defaulted |
| D12 | MAP's unchecked eventual consistency is handled by the 2-minute overlap, with the leftover case accepted | See Accepted Risks | defaulted |
| D14 | Supersedes D8. Every change is replayed, however many; there is no cap | A `reset` cannot recover comments, and IDEA promises that changes made while away still arrive | review-round-1 |
| D15 | Each stay of a watcher in a workspace has its own id, and events carry `current()` | A handler still running after a move or sign-out must be able to stop, and must not confirm events of the watcher that replaced it | review-round-1 |
| D16 | A disconnected project counts as having left | IDEA: no checking when nothing needs it; reconnecting then starts with a `reset` | review-round-1 |
| D17 | Supersedes D10's reasoning. `changes.clear()` also runs where a sign-in is saved with no previous person on record | An unreadable sign-in file can also be replaced by another person | review-round-1 |
| D13 | No other live thread overlaps | Looked on 2026-12-30 after the map arrived | defaulted |

## Spec

Adds `viewer/app/linear/changes.js`: one `Changes` object per `Workspace`, plus two calls on `hub.linear`. Nothing in the app looks different, and no part of wheelchair watches yet.

For each signed-in workspace, about once a minute while a project there is watching: ask Linear what changed, save it, then hand it to each watcher. A new watcher is first told to read its starting state.

```mermaid
flowchart TD
  A[A part of wheelchair watches a project] --> B{Does the project use a signed-in workspace?}
  B -- not yet --> A
  B -- yes --> C[Note how far Linear has got, and save it]
  C --> D[Tell the watcher to read its starting state]
  D --> E[About once a minute, ask what changed since the saved point]
  E --> F[Save the new changes and the new point together]
  F --> G[Hand each change to the watcher, and retry if it fails]
  G --> E
  E -- project moves, disconnects or signs out --> H[Drop what was not handed over]
  H --> B
```

### 1. Calls

- `await hub.linear.watch({machine, project, name}, handler)` starts or resumes watching. `project` is validated with `projects.key`, as in `forProject`; `name` is a nonempty string and `handler` a function, otherwise `LinearError('invalid')`.
  - It resolves once the watcher is registered in memory. The project needs no workspace yet; watching begins when it has a signed-in one.
  - Calling it again for the same project and name replaces the handler.
  - Handlers are not saved. A caller calls `watch` again at every hub start, after `hub.linear.init`.
- `await hub.linear.unwatch({machine, project, name})` forgets the watcher and its undelivered changes, in memory first and then in every workspace file that has it. A failed save rejects, and the caller may call it again.

Registrations live in `index.js` as one map from project key and name to handler, shared by all workspaces like `handlers` for `onSettled`.

A handler gets one object and may return a promise:

| Field | Meaning |
|---|---|
| `type` | `reset` or `change` |
| `key` | Stable for this event; a repeat has the same key |
| `workspace_id`, `machine`, `project`, `name` | Where it belongs |
| `current()` | False once this project has left the workspace, the watcher was forgotten, the workspace is signing out or signed out, or the hub is closing. It stays false if the project comes back |
| `kind`, `record` | For `change` only: `issue` or `comment`, and the same record `issue()` or `comment()` returns |

What a watcher can rely on, all documented in `API.md`:
- **`reset` means: read your starting state now.** It comes first in every workspace, before any change.
- A `change` means "this item now looks like this". Several edits may arrive as one, and a change may repeat what the starting state already showed.
- Delivery is at least once. A crash after the handler finishes and before that is saved repeats the event with the same key, so a handler that must not act twice saves the key with its own work.
- A handler that waits for anything checks `current()` again before it changes anything of its own, and stops when it is false.
- Every watcher gets every issue and issue comment the signed-in person can see in the workspace, including wheelchair's own posts (`agent_written`). Watchers filter.
- Archived issues arrive with `archived_at`, trashed ones also with `trashed: true`. Deleted items never arrive; looking one up gives `not-found`.
- Comments that are not on an issue are never delivered.

### 2. Saved file

`<stateDir>/linear/workspaces/<id>/changes.json`, written with `hub.state.queued` and `atomicWrite`, with all updates in one serialized queue as in `writes.js`:

```json
{ "version": 1,
  "positions": { "issue": "<updated_at or null>", "comment": "<updated_at or null>" },
  "seen": { "issue": ["<change key>"], "comment": [] },
  "watchers": [{ "id": "<random id>", "project": "<project key>", "name": "board", "reset": true, "waiting": ["<change key>"] }],
  "changes": { "<change key>": { "kind": "issue", "record": {} } } }
```

- `positions` is null until the first position is known. Inside it, null means that kind had no items yet.
- A watcher's `id` is made when it joins. `reset` is true until its reset is handled; that event's key is `reset:<id>`.
- A change key is `kind:id:updated_at`. A change is stored once and listed under each watcher still waiting for it; a save drops changes nobody waits for.
- In-memory state changes only after its save succeeds.
- A file that cannot be read or has the wrong shape is treated as absent, and the next save replaces it. Its watchers then join again and get a `reset`. It never affects the sign-in, the workspace's status or its waiting posts.

### 3. Joining and leaving

- A project is **here** when `projects.uses` says so and `settings.isDisconnected` does not. Each tick loads the settings once for this, and only when a watcher is registered or in the file. If they cannot be loaded, that tick does nothing. Every other check of "here" uses the settings that tick loaded. So a disconnect counts once a tick has seen it. A project disconnected and connected again before that, or while the sign-in has ended, simply carries on from its saved position; nothing was missed, so no `reset` is needed.
- **Join.** Each tick, every registered watcher whose project is here and which is not in the file is added with a new `id`, `reset: true` and nothing waiting. All joins in a tick are one save.
- **A watcher already in the file resumes.** It keeps its waiting changes, and keeps collecting even before `watch` is called again.
- **Leave.** `Projects.move` and `Projects.forget` call `old.changes.drop(projectKey)` right after `old.writes.drop(...)`, inside the same `try`, so a failure sets `dropPending`. `changes.dropLeft()` removes every watcher whose project is not here. It runs first in every `changes.tick()`, and `Linear.dropLeft` calls it too, which covers startup and a move after a failed drop. So a failed drop repairs itself within a tick, and moving away and back always ends in a `reset`. It does nothing while `projects.json` is unreadable.
- **Sign-out.** `finishSignout` calls `changes.clear()` after `writes.clearWaiting()` and before `remove()`. It deletes the file, empties memory and raises a generation number that makes a check still in flight discard its results. A failure leaves the sign-out unfinished, and the existing retry repeats it.
- **A sign-in saved with no previous person on record** (`attempts.js`, the `!previous` case) and `finishOwnerCleanup` also call `changes.clear()`, before `cleaning_owner` is removed. Normally there is nothing to clear.
- When the last watcher leaves, positions, seen keys and changes are cleared in the same save, and checks stop.
- An ended sign-in keeps the file. Reconnecting is only possible for the same person, so watchers catch up from the saved positions without a `reset`.

### 4. Checking

`Workspace.tick` calls `changes.tick()` last, after renewal, **without awaiting it**, so a check waiting on Linear holds no lock that renewal, posts or sign-out need. `changes.tick()` returns at once if one is still running or the workspace is closed. One tick removes watchers that left, adds new ones, starts delivery, checks if due, then starts delivery again.

- A check is due 60 s after the previous one started, by `hub.now()`, and at the first tick after start. It runs only when the file has a watcher, `signin.working()` is true and `projects.readable()` is true. A failed check waits for its next turn; it does not record trouble on the workspace.
- **A check is an ordinary signed-in request**, one page at a time. As with every other read, a refused token renews the sign-in once and a second refusal ends it, and a limit reply pauses the whole workspace, because Linear counts per person. Waiting posts stay saved and go out after the pause.
- **First position.** While `positions` is null, read the newest issue and the newest comment (`first: 1`, no filter), then save both positions together. Only then can a `reset` be delivered, so nothing changed after the starting state was read can be missed.
- **Regular check**, once for issues and once for comments, each with its own save, so a failure in one does not lose the other:
  1. Read every page with `updatedAt >= position - 2 minutes` (no filter for a null position), `orderBy: updatedAt`, archived included.
  2. Ignore keys in `seen`, and comments with no `issue_id`.
  3. In one save: add the new changes to every watcher in the file; set the position to the newest `updated_at` returned, never earlier than before; set `seen` to the returned and remembered keys inside the 2 minutes before the new position.
- Positions use Linear's times only, never this computer's clock.
- An item edited while pages are being read may be skipped by that read. Its new time is later than the newest one returned at the start of the read, so the next check finds it.
- **A newer change replaces an older waiting one** for the same item and watcher, unless the older one is being handled at that moment.
- **There is no limit on how much is replayed.** A read that stops partway, by an error, a pause or a restart, begins again from the saved position at the next check.
- After every page, and again inside the save, a check confirms the generation number is unchanged and the file still has watchers; otherwise it discards them.

### 5. Delivering

- Only while `signin.working()`, the project is still here and a handler is registered. This is checked again immediately before each handler call.
- Each watcher has one handler call running at a time; watchers do not wait for each other, and the tick does not wait for handlers. When a call finishes, that watcher's next event starts without waiting for a tick.
- `reset` first, then changes from oldest to newest `updated_at`.
- When a handler finishes, its key is removed from the watcher with the same `id`. If that watcher is gone, nothing is saved. The next event does not wait for this save and skips anything already handled; if the save fails, the event stays handled in memory and the next save or tick saves it. Only a restart can repeat it, and then in the usual oldest-first order. Also, events finished while a save is running share the next one, so a long backlog does not rewrite the file for every change.
- A failed handler call is retried after 10 s, doubling to 5 minutes, kept in memory. A failed `reset` holds back that watcher's changes; a failed change does not hold back the others. If a newer change for the same item is waiting when a call fails, the older one is dropped, so an old version never arrives after a newer one.
- A handler left running after its watcher went away does not hold up the watcher that replaced it.
- Records are cloned for each handler, as `writes.js` does. No event text or handler error is logged.

### 6. Reads

In `reads.js`, two new fixed documents, `ChangedIssues` and `ChangedComments`, and `changedIssues({since, after, first})` and `changedComments(...)`, returning `{items, next}`. They reuse `ISSUE`, `COMMENT`, `issueRecord` and `commentRecord`, use `orderBy: updatedAt` and `includeArchived: true`, and are not offered on project handles. `ISSUE` gains `trashed`; issue records gain `trashed` as true or false.

### 7. Closing

`Workspace.close` stops new checks, calls and saves, then waits for the running check and the save queue. The client's close already aborts requests. It does not wait for handlers. Nothing is written after close returns.

### 8. Owners

- Positions, seen keys, watchers in a file, checking and delivering: `changes.js`; called by `workspace.js` (tick, close), `projects.js` (drop), `signin.js` and `attempts.js` (clear), `index.js` (dropLeft, unwatch).
- Handler registrations and the two public calls: `index.js`; called by later parts.
- Which workspace a project uses: `projects.js`; whether it is disconnected: `settings.js`. Both read by `changes.js`.
- Queries and record shapes: `reads.js`; called by `changes.js`.
- Pausing after a limit: `client.js`, unchanged.

Lock order stays projects, then writes, then changes. `changes.js` never waits for the other two.

### 9. Not included

Any watcher, any page or route, usage-budget tracking, filters on `watch`, and noticing deletions.

### 10. Documents

`viewer/app/API.md` (Linear section: the two calls, the event, what a watcher can rely on, `trashed`, and `changes.json` wherever the state files are listed), `viewer/AGENTS.md` rows for the module and its test, and `docs/maps/linear-runtime.md`. The user guide does not change because there is nothing for the user to see.

### 11. Validation

Tests use the local fake Linear and an injected clock. No agent signs in to the real Linear.

`viewer/test/helpers/linear.js` gains the two operations: newest-first by `updatedAt`, `first`, archived rows and `trashed`, for each workspace. Their cursor names the last row read, as Linear describes `after`. It reads `first`, `orderBy` and `includeArchived` from the sent document, so leaving one out of the query fails a test.

New `viewer/test/linear-changes.test.js` covers sections 1 to 5 and 7, including:
- an edit and a comment each arrive once, after one `reset`; nothing is requested with no watcher
- equal timestamps, and a late item inside the overlap
- rebuild the service on the same folder: after an issue save with comments unread, with changes waiting, and after a handler finished but its save failed (same key again)
- two workspaces: one offline, limited or with a broken file while the other delivers
- move away, move away and back, stop using Linear, forget, sign out with a check held in flight, then sign in as someone else: no old change arrives and a `reset` does
- an ended sign-in, then reconnect: changes made in between arrive without a `reset`
- a failing change, a failing `reset`, a handler that never returns, and a handler replaced by a second `watch`
- a handler held across a move away and back, and across sign-out: `current()` is false, and its late finish does not remove the same change from the new watcher
- a newer change arrives while the older one is being handled and that call fails: only the newer one arrives afterwards
- a failed drop with no further move: checks of the old workspace stop within a tick
- disconnect a project: no more requests; connect it again: a `reset`
- a sign-in file that cannot be read, with changes waiting: another person signs in through a real attempt, cleanup is interrupted after the new sign-in is saved, and the restart clears the old changes before the new `reset`
- a save that fails after a handler finished, with a newer change for the same item delivered next: the older one does not come back
- `unwatch` with changes waiting, then rebuild on the same folder: no requests until `watch`, which then starts with a `reset` and nothing waiting
- an edit made between two pages; a backlog of more than 1,000 changes, interrupted partway, then delivered in full with far fewer saves than changes
- a check held at Linear does not delay renewal, posts or sign-out; a check that gets a refused token renews once and continues; a limited check pauses posts, which go out afterwards; close during a check writes nothing afterwards

Extend `linear-client.test.js` for the new reads and `trashed`, `linear-fake.test.js` for the fake, and `linear-hub.test.js` with one real-hub test that a watcher registered after start gets a `reset` and then a change, and one that closes the hub with a check and a handler both held: close finishes, and releasing them leaves `changes.json` untouched.

```bash
npm --prefix viewer test -- test/linear-changes.test.js
npm --prefix viewer test -- test/linear-client.test.js test/linear-fake.test.js test/linear-hub.test.js
npm --prefix viewer test -- test/linear-isolation.test.js test/linear-signin.test.js test/linear-workspaces.test.js test/linear-writes.test.js test/linear-privacy.test.js test/linear-upgrade.test.js
npm --prefix viewer test -- test/multi-repo-projects.test.js
npm --prefix viewer run test:browser -- test/project-linear.spec.js test/linear-settings.spec.js   # they use the shared fake
node test-support/code-checks.js
```

Add `linear-changes.test.js` to the `viewer/app/linear/**` and `viewer/test/helpers/linear*.js` entries in `test-support/test-map.json`. New files stay under 1,000 lines.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Linear shows a change more than 2 minutes late, so it is missed until the item next changes | Not known to happen; the next edit corrects it. Accepted in the connect part | planning |
| Linear does not move `updatedAt` for some background changes, so they are not noticed | Linear says these are not meaningful updates | planning |
| A later version stops using a watcher name without calling `unwatch`, so that workspace keeps being checked and its changes pile up | A coding mistake in a later part, visible in review; `API.md` says to call `unwatch` | planning |
| An item is deleted, or access to it lost, between two pages of a long catch-up, and one other change is skipped | Only if Linear's cursors count rows instead of naming one, and only in that moment | review-round-1 |
| A catch-up too big for one hour of Linear's allowance starts over each time and never finishes | Needs roughly 70,000 changed issues in one gap: about 1,450 points per page of 50, of 2,000,000 an hour | review-round-2 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `e0cfe440062eba2946e43055ac5ce29f39785c1d`. **Outcome:** unclean

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | The 1,000-change limit loses comments that `reset` cannot recover | upheld | Limit removed; D14 |
| mechanics | blocking | The overflow reset repeats forever when the rows are within 2 minutes | upheld | Limit removed; D14 |
| mechanics | major | A handler still running after a move applies old data or confirms the new watcher's events | upheld | `current()` and watcher ids; D15 |
| both | major | An older change retried after a newer one | upheld | Section 5: older one dropped |
| mechanics | major | A row leaving an already-read page shifts another behind the cursor | accepted-risk | Rare path: a deletion between two pages of a catch-up, and only with counting cursors; schema describes `after` as a position after a named result |
| mechanics | major | Shared sign-in and limit effects of a check are not stated | downgraded | Minor: every existing read behaves this way (`client.js:82`, `client.js:146`). Section 4 now says so; tests added |
| intent | minor | Disconnected projects keep being checked | upheld | D16 |
| intent | minor | Another person can replace an unreadable sign-in | upheld | D17 |
| both | minor | A failed drop waits for another move | upheld | Section 3: `dropLeft` in every tick |
| mechanics | minor | No `unwatch` restart test | upheld | Validation |
| mechanics | minor | No real-hub close test with a check and handler held | upheld | Validation |
| mechanics | minor | Fake-fixture suites missing from Validation | upheld | Validation |

### Round 2 — 2026-12-30

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `f8c81c22a2d6ccd70ea34880520f03563469b278`. **Outcome:** clean

**Changed since Round 1** (`git diff e0cfe440062eba2946e43055ac5ce29f39785c1d f8c81c22a2d6ccd70ea34880520f03563469b278 -- docs/plans/linear-changes/PLAN.md`):
- No limit on replayed changes; the overflow `reset` is gone (sections 4, 5; D14)
- `current()` on events and an `id` per watcher; late confirmations match by id (sections 1, 2, 5; D15)
- A failed older change is dropped when a newer one waits (section 5)
- `dropLeft` in every tick; disconnected projects count as left (section 3; D16)
- `changes.clear()` where a sign-in has no previous person on record (section 3; D17)
- A check's shared sign-in and limit effects stated; saves are shared during a backlog (sections 4, 5)
- Validation and Accepted Risks extended

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| both | major (mechanics), minor (intent) | A disconnect and reconnect that no tick sees gives no `reset` | downgraded | Minor: same workspace, positions kept, so nothing is lost or wrong. Section 3 now says so |
| mechanics | major | A catch-up larger than one rate-limit window never finishes | accepted-risk | Rare path: about 70,000 issues in one gap, from the published point costs |
| mechanics | major | A failed confirmation save can bring back an older version | downgraded | Minor: needs a failed disk write at that moment. Fixed in section 5, test added |
| mechanics | minor | Owner-cleanup path untested | upheld | Validation |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Read what changed in Linear, and teach the fake Linear to answer it | `viewer/app/linear/reads.js`, `viewer/test/helpers/linear.js`, `viewer/test/linear-client.test.js`, `viewer/test/linear-fake.test.js` | standard (gpt-6.1-terra) | wc-dc7890ff630d-worker | client and fake suites, the other linear suites, code-checks | done |
| T2 | tricky: Watch, check and deliver changes, with their tests | `viewer/app/linear/` except `reads.js`; `viewer/test/linear-changes.test.js`, `viewer/test/linear-hub.test.js`, `test-support/test-map.json` | standard (gpt-6.1-terra), then effort high: the first attempt stopped at a skeleton | wc-dc7890ff630d-worker-3 | every Spec validation command | done |
| T4 | tricky: Prove sign-out, retries, backlogs, held requests and closing, and fix what the tests find | same as T2 | standard (gpt-6.1-terra), effort high as T2 | wc-dc7890ff630d-worker-4 | every Spec validation command | done |
| T3 | Document the service and fix shifted references | `viewer/app/API.md`, `viewer/AGENTS.md`, `docs/maps/linear-runtime.md`, `Source:` lines in `docs/guide/` | standard (gpt-6.1-terra) | wc-dc7890ff630d-worker-5 | cited lines checked, code-checks | done |

## Log

- 2026-12-30: review clean after round 2. Ready check: machine service and hub answered, Claude Code 2.1.358 installed, Codex login fresh (26 h).
- 2026-12-30: build started; three tasks in sequence (T1, T2, T3).
- 2026-12-30 — Choice: T1, fake Linear: equal update times are ordered by ascending id; the cursor is the last row's time and id as base64url JSON.
- 2026-12-30 — Choice: T1, fake Linear: without `orderBy` a page resumes after the named row in insertion order.
- 2026-12-30 — Choice: T1, `linear-client.test.js`: the handle test runs `Linear.forProject` on a small stub.
- 2026-12-30 — Choice: T1, `linear-fake.test.js`: literal `first` and `includeArchived` are checked as well as variables.
- 2026-12-30 — T1 accepted (band: scout): Linear suites 248 of 248 and code checks pass on my own run.
- 2026-12-30 — T2 attempt 1 came back unfinished (an uncommitted 72-line skeleton). Brief rewritten and split: T2 builds the whole module with tests 1–17 and 37, T4 adds the rest. Effort raised from medium to high. Order: T1, T2, T4, T3.
- 2026-12-30 — Choice: T2, `changes.js`: each watcher keeps an in-memory place in its waiting list, reset on every save and tick.
- 2026-12-30 — Choice: T2, `changes.js`: saved records were checked field by field on load. Rejected by the sub-lead as a second copy of the record shape; T4 removes it.
- 2026-12-30 — Choice: T2, `changes.js` (listed by the sub-lead): when the last watcher leaves or a sign-out clears the file, the next check is due at once instead of after the rest of the minute.
- 2026-12-30 — Choice: T2, `changes.js` (listed by the sub-lead): while the sign-in is not working, a disconnected project is not counted as having left; the first tick after reconnecting decides (Spec section 3, "or while the sign-in has ended").
- 2026-12-30 — T2 accepted (band: self): Linear and multi-repo suites 319 of 319 three times, browser specs 50 of 50, code checks pass on my own run. Three faults found in reading go to T4: `clear()` returning quietly while closing, the copied record shape, and leftover retry entries.
- 2026-12-30 — Choice: T4, `linear-changes.test.js`: the interrupted-cleanup test covers both the unreadable sign-in replaced by another person and the close-while-clearing fault.
- 2026-12-30 — Choice: T4, `linear-changes.test.js`: pages are edited or failed between reads by wrapping the read method; rows for paging and the 1,001-item backlog are seeded in the fake directly; a shared `approveAttempt` helper runs real local sign-in attempts.
- 2026-12-30 — Choice: T4, both test files: held-request and close tests have a three-second limit so a blocked operation fails.
- 2026-12-30 — T4 accepted (band: self): Linear and multi-repo suites 343 of 343 three times and code checks pass on my own run. The three faults from T2 are fixed, each with a cause note and a test.
- 2026-12-30 — Choice: T3, `docs/maps/linear-runtime.md`: old citations of a method's first line now point at the statement inside it that states the claim; the header names the commit checked.
- 2026-12-30 — T3 accepted (band: scout) with four wording fixes by the sub-lead: one map citation, and in `API.md` that a reset is per watcher, what a disconnect does, when a retry runs, and that `changes.json` holds the undelivered records.
- 2026-12-30 — Checked before verification: every value the tests put in by hand has the shape the real settings, sign-in and Linear produce, apart from fields left out of some fake rows, which no assertion depends on.
- 2026-12-30 — Verification 1 (gemini-4-neon) passed `661759430` with no gaps. Full run on that commit passed on the second try; the first failed in four test files under heavy load, explained in COMPLETION.md.
