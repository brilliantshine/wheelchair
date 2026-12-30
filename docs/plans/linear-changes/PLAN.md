---
slug: linear-changes
status: ready-for-review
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
| D13 | No other live thread overlaps | Looked on 2026-12-30 after the map arrived | defaulted |

## Spec

Adds `viewer/app/linear/changes.js`: one `Changes` object per `Workspace`, plus two calls on `hub.linear`. Nothing in the app looks different, and no part of wheelchair watches yet.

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
| `kind`, `record` | For `change` only: `issue` or `comment`, and the same record `issue()` or `comment()` returns |

What a watcher can rely on, all documented in `API.md`:
- **`reset` means: read your starting state now.** It comes first in every workspace, before any change.
- A `change` means "this item now looks like this". Several edits may arrive as one, and a change may repeat what the starting state already showed.
- Delivery is at least once. A crash after the handler finishes and before that is saved repeats the event with the same key, so a handler that must not act twice saves the key with its own work.
- Every watcher gets every issue and issue comment the signed-in person can see in the workspace, including wheelchair's own posts (`agent_written`). Watchers filter.
- Archived issues arrive with `archived_at`, trashed ones also with `trashed: true`. Deleted items never arrive; looking one up gives `not-found`.
- Comments that are not on an issue are never delivered.

### 2. Saved file

`<stateDir>/linear/workspaces/<id>/changes.json`, written with `hub.state.queued` and `atomicWrite`, with all updates in one serialized queue as in `writes.js`:

```json
{ "version": 1,
  "positions": { "issue": "<updated_at or null>", "comment": "<updated_at or null>" },
  "seen": { "issue": ["<change key>"], "comment": [] },
  "watchers": [{ "project": "<project key>", "name": "board", "reset": "<random key or null>", "waiting": ["<change key>"] }],
  "changes": { "<change key>": { "kind": "issue", "record": {} } } }
```

- `positions` is null until the first position is known. Inside it, null means that kind had no items yet.
- A change key is `kind:id:updated_at`. A change is stored once and listed under each watcher still waiting for it; a save drops changes nobody waits for.
- In-memory state changes only after its save succeeds.
- A file that cannot be read or has the wrong shape is treated as absent, and the next save replaces it. Its watchers then join again and get a `reset`. It never affects the sign-in, the workspace's status or its waiting posts.

### 3. Joining and leaving

- **Join.** Each tick, every registered watcher whose project uses this workspace (`projects.uses`) and is not in the file is added with a new random `reset` key and nothing waiting. All joins in a tick are one save.
- **A watcher already in the file resumes.** It keeps its waiting changes, and keeps collecting even before `watch` is called again.
- **Leave.** `Projects.move` and `Projects.forget` call `old.changes.drop(projectKey)` right after `old.writes.drop(...)`, inside the same `try`, so a failure sets `dropPending`. `Linear.dropLeft` also calls `changes.dropLeft()`, which removes watchers whose project no longer uses the workspace. It already runs at startup and before each move, so moving away and back always ends in a `reset`. `dropLeft` does nothing while `projects.json` is unreadable.
- **Sign-out.** `finishSignout` calls `changes.clear()` after `writes.clearWaiting()` and before `remove()`. It deletes the file, empties memory and raises a generation number that makes a check still in flight discard its results. A failure leaves the sign-out unfinished, and the existing retry repeats it.
- When the last watcher leaves, positions, seen keys and changes are cleared in the same save, and checks stop.
- An ended sign-in keeps the file. Reconnecting is only possible for the same person, so watchers catch up from the saved positions without a `reset`.

### 4. Checking

`Workspace.tick` calls `changes.tick()` last, after renewal, **without awaiting it**, so a slow check never delays renewal, posts or sign-out. `changes.tick()` returns at once if one is still running or the workspace is closed. One tick joins watchers, checks if due, then delivers.

- A check is due 60 s after the previous one started, by `hub.now()`, and at the first tick after start. It runs only when the file has a watcher, `signin.working()` is true and `projects.readable()` is true. A failed check waits for its next turn; it does not change the workspace's status.
- **First position.** While `positions` is null, read the newest issue and the newest comment (`first: 1`, no filter), then save both positions together. Only then can a `reset` be delivered, so nothing changed after the starting state was read can be missed.
- **Regular check**, once for issues and once for comments, each with its own save, so a failure in one does not lose the other:
  1. Read every page with `updatedAt >= position - 2 minutes` (no filter for a null position), `orderBy: updatedAt`, archived included.
  2. Ignore keys in `seen`, and comments with no `issue_id`.
  3. In one save: add the new changes to every watcher in the file; set the position to the newest `updated_at` returned, never earlier than before; set `seen` to the returned and remembered keys inside the 2 minutes before the new position.
- Positions use Linear's times only, never this computer's clock.
- An item edited while pages are being read may be skipped by that read. Its new time is later than the newest one returned at the start of the read, so the next check finds it.
- **A newer change replaces an older waiting one** for the same item and watcher, unless the older one is being handled at that moment.
- **Too many changes.** A read stops after 20 pages (1,000 items). Then the position moves to the newest time returned and every watcher in the file gets an empty waiting list and a new `reset` key. A single watcher whose waiting list would pass 1,000 gets the same on its own.
- Before saving results, a check confirms the generation number is unchanged and the file still has watchers; otherwise it discards them.

### 5. Delivering

- Only while `signin.working()`, the project still uses the workspace and a handler is registered. This is checked again immediately before each handler call.
- Each watcher has one handler call running at a time; watchers do not wait for each other, and the tick does not wait for handlers. When a call finishes, that watcher's next event starts without waiting for a tick.
- `reset` first, then changes from oldest to newest `updated_at`.
- When a handler finishes, one save removes that exact key. If a new `reset` replaced it meanwhile, the new one stays.
- A failed handler call is retried after 10 s, doubling to 5 minutes, kept in memory. A failed `reset` holds back that watcher's changes; a failed change does not hold back the others.
- Records are cloned for each handler, as `writes.js` does. No event text or handler error is logged.

### 6. Reads

In `reads.js`, two new fixed documents, `ChangedIssues` and `ChangedComments`, and `changedIssues({since, after, first})` and `changedComments(...)`, returning `{items, next}`. They reuse `ISSUE`, `COMMENT`, `issueRecord` and `commentRecord`, use `orderBy: updatedAt` and `includeArchived: true`, and are not offered on project handles. `ISSUE` gains `trashed`; issue records gain `trashed` as true or false.

### 7. Closing

`Workspace.close` stops new checks, calls and saves, then waits for the running check and the save queue. The client's close already aborts requests. It does not wait for handlers. Nothing is written after close returns.

### 8. Owners

- Positions, seen keys, watchers in a file, checking and delivering: `changes.js`; called by `workspace.js` (tick, close), `projects.js` (drop), `signin.js` (clear), `index.js` (dropLeft, unwatch).
- Handler registrations and the two public calls: `index.js`; called by later parts.
- Which workspace a project uses: `projects.js`, unchanged; read by `changes.js`.
- Queries and record shapes: `reads.js`; called by `changes.js`.
- Pausing after a limit: `client.js`, unchanged.

Lock order stays projects, then writes, then changes. `changes.js` never waits for the other two.

### 9. Not included

Any watcher, any page or route, usage-budget tracking, filters on `watch`, and noticing deletions.

### 10. Documents

`viewer/app/API.md` (Linear section: the two calls, the event, what a watcher can rely on, `trashed`, and `changes.json` wherever the state files are listed), `viewer/AGENTS.md` rows for the module and its test, and `docs/maps/linear-runtime.md`. The user guide does not change because there is nothing for the user to see.

### 11. Validation

Tests use the local fake Linear and an injected clock. No agent signs in to the real Linear.

`viewer/test/helpers/linear.js` gains the two operations: newest-first by `updatedAt`, `first`, archived rows and `trashed`, for each workspace. It reads `first`, `orderBy` and `includeArchived` from the sent document, so leaving one out of the query fails a test.

New `viewer/test/linear-changes.test.js` covers sections 1 to 5 and 7, including:
- an edit and a comment each arrive once, after one `reset`; nothing is requested with no watcher
- equal timestamps, and a late item inside the overlap
- rebuild the service on the same folder: after an issue save with comments unread, with changes waiting, and after a handler finished but its save failed (same key again)
- two workspaces: one offline, limited or with a broken file while the other delivers
- move away, move away and back, stop using Linear, forget, sign out with a check held in flight, then sign in as someone else: no old change arrives and a `reset` does
- an ended sign-in, then reconnect: changes made in between arrive without a `reset`
- a failing change, a failing `reset`, a handler that never returns, and a handler replaced by a second `watch`
- an edit made between two pages; more than 1,000 changes; a watcher whose waiting list passes 1,000
- a held check does not delay renewal, posts or sign-out; close during a check writes nothing afterwards

Extend `linear-client.test.js` for the new reads and `trashed`, `linear-fake.test.js` for the fake, and `linear-hub.test.js` with one real-hub test that a watcher registered after start gets a `reset` and then a change.

```bash
npm --prefix viewer test -- test/linear-changes.test.js
npm --prefix viewer test -- test/linear-client.test.js test/linear-fake.test.js test/linear-hub.test.js
npm --prefix viewer test -- test/linear-isolation.test.js test/linear-signin.test.js test/linear-workspaces.test.js test/linear-writes.test.js test/linear-privacy.test.js test/linear-upgrade.test.js
node test-support/code-checks.js
```

Add `linear-changes.test.js` to the `viewer/app/linear/**` and `viewer/test/helpers/linear*.js` entries in `test-support/test-map.json`. New files stay under 1,000 lines.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| Linear shows a change more than 2 minutes late, so it is missed until the item next changes | Not known to happen; the next edit corrects it. Accepted in the connect part | planning |
| Linear does not move `updatedAt` for some background changes, so they are not noticed | Linear says these are not meaningful updates | planning |
| A later version stops using a watcher name without calling `unwatch`, so that workspace keeps being checked | Costs a few requests; the waiting list is capped | planning |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-30

**Input:** `e0cfe440062eba2946e43055ac5ce29f39785c1d`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

