# Shapes shared between the build's tasks

`PLAN.md` says what must happen; this file fixes the names the tasks use to meet each other.
Where the two disagree, PLAN.md wins: stop and say so. A task may add private helpers freely,
but changing anything named here needs a message to the sub-lead or lead first.

## Saved records (`viewer/app/linear-board/store.js`, task T2)

`entry.updates` as in Spec 3, with these points settled:

- The switch is on exactly when `updates.since` is a timestamp (ISO string). Off is `since: null`.
  Turning it on again writes a new `since`; runs that already have a record stay in scope.
- `updates.team_id`: the chosen team, or null for "the first followed team".
- `runs[thread][round]` and `parts[coordinator][item]`: rounds are numbers used as object keys.
- `run.finished`: null, or `{ state_id }`. `state_id` is null when the team has no completed state.
- `run.status`: `{ comment_id, body }`, both null at first. `body` is the last body sent or refused.
- `run.told`: `{ ready: [pr urls], blocked: false, merged: false }`.
- `run.reminded`: `{ issue: false, parts_rev: null }`.
- `text`, `linear`, `tried`: objects holding `title` and/or `description` only once known.
- `hands_off`: array of `'title'` / `'description'`.
- A link in `entry.links` is `{ issue_id, round }`. No `round` means round 1.

Exports added to `store.js`:

| Function | Does |
|---|---|
| `emptyUpdates()` | a fresh `updates` value |
| `updatesOf(entry)` | returns `entry.updates`, adding the empty value to an entry saved before this feature |
| `emptyRun()`, `emptyPart()` | fresh records |
| `runOf(entry, thread, round)` / `partOf(entry, coordinator, item)` | the record or null; never create |
| `holdersOf(entry, issueId)` | every record holding that issue: `[{ kind: 'link', thread }, { kind: 'run', thread, round, record }, { kind: 'part', coordinator, item, record }]` |
| `trackedIssues(entry)` | Set of issue ids that must keep being read though no thread links them (Spec 3, 4): parts with an issue that are not `cancelled`, and earlier runs with an issue that is neither `finished` nor `unlinked` |
| `unstartedPart(entry, issueId)` | `{ coordinator, item }` when a part record that is not `cancelled` holds the issue, else null |

All are pure functions of the entry (or draft) passed in.

## Fixed words (`viewer/app/linear-updates/steps.js`, task T2, pure)

| Function | Returns |
|---|---|
| `stepOf({ stage, archived, blocked })` | `'Planning' | 'Approved' | 'Building' | 'Checking' | 'Pull request ready' | 'Merged' | 'Blocked' | 'Stopped'` or null (Spec 6 table, first match wins) |
| `packageStep({ finished, abandoned, stopped, archived, blocked, confirmed })` | the same names plus `'Finished'`, in Spec 8's order. `finished` means "has its accepted `package_done`, not abandoned" |
| `statusBody({ step, blocked, summary, prs, parts })` | the status comment without the agent line (the service adds it). `parts` is `{ merged, total }` for a package |
| `readyBody({ prs, summary })`, `blockedBody({ reason })`, `mergedBody({ prs })` | key-moment comments |
| `describe({ description, summary, suffix })` | the description for creating and rewording: description or, when empty, the summary; then `suffix` as its own last paragraph |
| `followsSuffix(url)`, `partOfSuffix(url)` | `Follows <url>` / `Part of <url>`; null for no url |

`prs` is an array of addresses.

## Board (`viewer/app/linear-board/`, task T4)

- `actions.reserveCreate(owner, draft, board, options)`: called inside a caller's `store.change`,
  never reads from Linear. `options`: `{ target, team_id, title, description, parent_id?, by_user? }`.
  `target` is `{ thread, round }` or `{ coordinator, item }`. Returns the new issue id. Refuses a
  second link or a part that already has an issue exactly as `create` does today. It writes the link
  or the part record's `issue_id` and the `sending` request. The caller writes the run record in the
  same change, then calls `changes.handOver(owner, item, id)` after it. `create` uses it.
- `changes.finish(draft, id, type, { state_id } = {})`: `type` is `'completed' | 'canceled' | 'started'`;
  `state_id` is required for `started` (the finished state it expects). Called inside a
  `store.change`; records the wish and promotes it. The caller hands over afterwards.
- `changes.settle` on a failed create, unless a parent fallback replaces it: clears the link, run or
  part (`holdersOf`) that holds the id, and marks the run or part `create_refused` when the reason
  is not `workspace-changed`.
- A part's or earlier run's problem is dropped quietly when no board item shows the issue.
- `sync.tick`'s clean-up on a changed person or workspace also empties `updates.outbox`.

## Settings (`linear-board/index.js`, `routes.js`, task T5)

`GET settings` adds `new_issues: boolean` and `new_issues_team: <team id>` (the team in effect, or
null when nothing is followed). `PUT settings` accepts optional `new_issues: boolean` and
`new_issues_team: string`; leaving them out leaves the saved values alone.

## Card (`viewer/app/card.js`, `machine/`, task T3; acceptance T6)

The `issue` card has the fields of Spec 5. `viewer/app/linear-updates/card.js` exports
`accept(hub, thread, card)`, returning `{ ok: true, linear: 'saved' | 'off' | 'unlinked' | 'out-of-scope' }`.
`cards.js` calls it once the generic checks have passed; the card is never stored in `thread.cards`.

## `hub.linearUpdates` (`viewer/app/linear-updates/index.js`, tasks T6 to T8)

| Method | For |
|---|---|
| `tick()` | the 30-second pass; one at a time, never throws |
| `soon(threadId)` | asks for an early pass over that thread; returns at once, never throws |
| `sessionField(thread)` | the `linear` value for `session list`, or undefined when the switch is off |
| `partStarted(coordinatorId, itemId, threadId)` | T8: moves a part's records to its member |
| `close()` | waits for a running pass |
