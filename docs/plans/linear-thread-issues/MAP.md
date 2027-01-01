# Linear thread issues: partial source map

Checked against: `a88a57a5be8e5352cb92dd9bafe70495e8957557` (origin/main). Current source map for planning.

```text
thread saved -> optional board link and take-on -> lead starts
board create -> reserve link and issue ID -> durable Linear write -> settlement
thread events -> persisted cards and state -> status views
handoff export -> bounded format and history -> import
```

## Existing Linear service

`hub.linear.forProject` resolves the project to its selected signed-in workspace and returns a handle whose calls recheck that binding; it exposes identity, status, writes.add/get, issue(s), comment(s), people, teams, projects, projectTeams, labels and workflowStates (`viewer/app/linear/index.js:85`). The queue supports create/update issue and create/update comment, but no delete operation (`viewer/app/linear/writes.js:12`). A caller chooses a nonempty key; the same key under the same project and workspace/person returns its saved ID, retained for 30 days after settlement. Creates use a stable UUID; callers may supply one for issue creation (`viewer/app/linear/writes.js:9`, `:141`, `:150`). Requests are serialized per issue, with dependency checks for pending creates; a restarted sending operation becomes uncertain, then is reconciled by reading before resend (`viewer/app/linear/writes.js:108`, `:230`, `:273`, `:305`).

`owner` fences admission to the signed-in workspace/person; `expect` is only for issue updates and supports assignee, state and matching labels, not a general version compare-and-swap (`viewer/app/linear/writes.js:18`, `:69`, `:150`). The service appends “Written by an agent in Wheelchair.” to nonempty agent descriptions and comment bodies; `by_user: true` is allowed only on issue creation and bypasses the description line. Empty descriptions do not get the line (`viewer/app/linear/writes.js:5`, `:23`, `:165`). The existing board create uses `by_user: true`, so an automated caller cannot copy that request unchanged and satisfy the idea's attribution requirement (`viewer/app/linear-board/actions.js:227`).

`onSettled(prefix, handler)` registers a handler for queued receipts (`viewer/app/linear/index.js:111`); the board owns `board:` (`viewer/app/linear-board/index.js:26`). Outages and uncertain sends retry with exponential backoff from five seconds to five minutes; workspace changes settle dropped sends with a possible `may_exist` marker (`viewer/app/linear/writes.js:10`, `:132`, `:327`, `:343`). This means a new attempt after an uncertain dropped create can duplicate an issue unless the old identity and outcome are reconciled.

## Board ownership and linking

`linear/boards.json` stores per-project settings, links, cached issue records, changes and problems; its serialized store transaction writes atomically (`viewer/app/linear-board/store.js:7`, `:15`, `:31`). The board is active only when its switch is on, the selected workspace still matches, and the project is connected (`viewer/app/linear-board/index.js:33`). Settings require a followed team or project and use a revision fence (`viewer/app/linear-board/index.js:257`, `viewer/app/linear-board/routes.js:8`). Project settings mounts its board controls inside the connected Linear section (`viewer/pages/project-linear.js:5`, `:75`, `:88`).

Manual create validates an existing board item and team, then inside the board store reserves both `links[thread]` and a random issue ID plus a `board:` sending request before handover. Existing links reject a competing create. Settlement drops the link after a failed create and stores a problem, except workspace changes are not presented as a problem (`viewer/app/linear-board/actions.js:208`, `viewer/app/linear-board/changes.js:162`). Manual link likewise checks the link inside that store transaction and rejects another active thread linked to the same issue; it can remove an archived thread's old link (`viewer/app/linear-board/actions.js:9`). A new automatic path needs the same transaction and ownership boundary, including in-flight creation, rather than checking `issueOf` then creating separately. `issueOf` can return null even for a stored link while the board is off, refreshing, signed in as a different person, or lacking the saved issue record (`viewer/app/linear-board/index.js:182`). Unlink clears the link and waiting changes, but not necessarily a sending operation (`viewer/app/linear-board/actions.js:48`).

Board changes hold one sending request and coalesced waiting wishes per issue; settlement promotes and hands over the next one (`viewer/app/linear-board/changes.js:35`, `:68`, `:124`, `:218`). Start from a selected issue saves the link and, for a started thread, queues take-on; opening a linked stub takes it on only after eligibility checks (`viewer/app/linear-board/actions.js:298`, `:383`). When account or workspace identity differs from the last read, board sync clears cached issues, placements, changes, problems and people, but retains links; it then rereads (`viewer/app/linear-board/sync.js:104`). Switching off prevents board sync and handover (`viewer/app/linear-board/index.js:33`, `viewer/app/linear-board/changes.js:124`). The board plan says finishing, merging and archiving do not send a state change (`docs/plans/linear-board/PLAN.md:171`); this particular negative claim has not been exhaustively checked across every caller.

## Thread creation and lifecycle evidence

New thread creation derives a title from the first line of the message or supplied title, saves the thread before optional Linear board linking and before starting a lead; stubs return without starting (`viewer/app/threads.js:264`, `:308`, `:323`, `:329`). The browser route performs optional existing-issue checks before calling it (`viewer/app/routes.js:1401`). A lead's stub card creates a separate saved child with title and summary as context; a reserved follow-up child has a stable ID and checks the existing child on replay (`viewer/app/threads.js:371`, `:399`, `viewer/app/follow-up-children.js:74`). `openStub` waits for an unready parent unless explicitly started early; only after that does it place and take on the issue before starting the lead (`viewer/app/threads.js:533`). The package coordinator creates member stubs with item title and scope (`viewer/app/packages.js:659`); assistant and project lead creation use `createThread` (`viewer/app/assistant-actions.js:196`, `viewer/app/project-lead-actions.js:507`). A title card later replaces the thread title (`viewer/app/cards.js:524`).

A plan status is read from the worktree or branch rather than emitted by a single durable status event (`viewer/app/views.js:160`, `:165`; `viewer/app/planning.js:116`). Start building verifies the approval and readiness before binding the approved revision (`viewer/app/threads.js:1577`). A merge sweep checks completion and creates a merged card only when that completion lacks its historical card; it records completion sweep evidence (`viewer/app/threads.js:1789`, `:1803`). The legacy archive marks the thread archived after cleanup; confirmed archive marks it archived at confirmation before cleanup completes (`viewer/app/threads.js:1140`, `:1174`; `viewer/app/archive-confirmed.js:366`, `:401`). These are different event sources; repeated cards, later rounds and hub restarts need explicit event identities and reconciliation, not a single assumed callback.

Handoff validation permits a fixed set of top-level fields and no Linear link; import creates its own thread record (`viewer/app/handoff.js:15`, `:21`, `viewer/app/handoff-ops.js:418`). The old `docs/maps/thread-handoffs.md` says lessons are not carried, but current code explicitly exports eligible thread lessons; code wins (`viewer/app/handoff.js:114`, `:132`). Export builds bounded public history from selected sent messages and cards, redacts tokens, and truncates long text; this is not evidence that arbitrary chat or summaries are safe to publish to Linear (`viewer/app/handoff.js:117`, `:129`).

## Test and UI entry points

Existing Linear fixtures are `viewer/test/helpers/linear.js`, `linear-service.js` and `linear-board.js`; queue and board suites include `viewer/test/linear-writes.test.js`, `linear-guarded-writes.test.js`, `linear-board-create.test.js`, `linear-board-take-on.test.js` and `linear-board-sync.test.js`. Browser entry points include `viewer/test/project-linear.spec.js`, `viewer/test/app-board-linear.spec.js` and `viewer/test/app-new-thread-linear.spec.js`. The thread GET adds the issue returned by `issueOf` (`viewer/app/linear-board/routes.js:74`).

# Thread life events

Checked against `a88a57a5be8e5352cb92dd9bafe70495e8957557` (origin/main). Files: `viewer/app/{views,status,planning,cards,threads,round-start,rounds,archive-confirmed,completion-merges}.js`.

```text
card or press -> thread record saved -> list status resolved
plan file -> status read on list request -> last_status saved -> list status resolved
PR observation -> completion evidence -> merged card -> list status resolved
```

| Event | Hub entry; one or several hooks | Can fire twice? | Can restart miss it? | Existing repeat protection |
|---|---|---|---|---|
| Mode answer / planning starts | `threads.js:1604` handles offer/question press; plan itself is read separately in `views.js:160` | Press once; reads repeat | Transient planning status can be missed | Press is single-answer; planning has no independent durable event, so a transient status can be missed between reads. |
| PLAN `planning` | `views.js:160`, `:195`: read at list/status request, not a transition callback | Yes, repeated reads | Yes, intermediate statuses | Repeated reads; only latest value is cached in `last_status`, so intermediate values can be missed after restart. |
| PLAN `ready-for-review` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation. |
| PLAN `approved` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation. |
| PLAN `implementing` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation. |
| PLAN `verifying` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation. |
| PLAN `done` | Same `views.js:160`, `:195` | Yes, repeated reads | Yes, intermediate statuses | Same latest-value limitation; displayed stage need not be done. |
| Start building accepted | `threads.js:1580`, `:1591`, `:1663`: press plus revision binding | Yes, retries or later events | Saved state survives; a callback can be missed | Answered card and revision binding guard repeat; reconcile saved press after restart, not callback alone. |
| Progress build | `cards.js:300`, `:357`, `:827`; `status.js:80` | Yes, retries or later events | Saved state survives; a callback can be missed | Multiple updates expected; later progress replaces the pin (`cards.js:20`, `:101`); saved cards survive restart. |
| Progress review | `cards.js:300`, `:357`, `:827`; `status.js:89` | Yes, retries or later events | Saved state survives; a callback can be missed | Multiple passes expected; pin replaced; saved cards survive restart. |
| Progress verify | `cards.js:300`, `:357`, `:827`; `status.js:89` | Yes, retries or later events | Saved state survives; a callback can be missed | Multiple updates expected; pin replaced; saved cards survive restart. |
| Done accepted | `cards.js:300`, `:740`, `:827` | Yes, retries or later events | Saved state survives; a callback can be missed | Equal done payload replays existing ID (`:741`); new completions are possible. Saved card survives restart. |
| PR merged | `threads.js:1789`, `:1803` merge sweep and completion evidence | Yes, sweep repeats | Delayed observation can recover | Sweep repeats; completion identity and historical merged card guard duplicates. Restart can delay observation, later sweep recovers it. |
| PR closed unmerged | `threads.js:1735`, `:1782` observes GitHub; `round-start.js:31`, `:530` handles a saved next round | Yes, multiple readers | Yes, if observation unavailable | Several readers; the saved-next-round notice sets `next.closed` in the enqueue transaction (`round-start.js:530`), cleared if the PR reopens; GitHub observation can fail. |
| Waiting on user | `cards.js:300`, `status.js:8` | Yes, retries or later events | Saved state survives; a callback can be missed | Each unanswered question, needs or approval is a separate durable card; `collectNeeds` excludes answered, replaced and retracted cards. Re-reading repeats. |
| Dead / stuck lead | Machine stuck event `sessions/event-finish.js:59` invokes `quiet.js:46`; dead lead restart closes open needs cards (`threads.js:988`) | Yes | Transient conditions can be missed | No single lifecycle callback follows from list stage; state is recoverable from saved sessions/cards but transient conditions can be missed. |
| Archive confirmed | `archive-confirmed.js:366`, `:401` saves operation and marks archived before cleanup | Yes, retries or later events | Saved state survives; a callback can be missed | Operation identity guards replay; cleanup may continue after restart (`archive-confirmed.js:1004`). |
| Archive finished | `threads.js:1140`, `:1174`; confirmed archive has separate advancement (`archive-confirmed.js:1004`) | Yes, retries or later events | Saved state survives; a callback can be missed | Multiple archive paths; success flag saved after cleanup, failures remain retryable. |
| Restore | `handoff-ops.js:388`, `:249` checks and saves explicit import/undo restoration; `archive-confirmed.js:441` protects incarnation | Yes, retries or later events | Saved state survives; a callback can be missed | Separate persisted incarnation; repeated observations are possible. |
| Round start | `round-start.js:110`, `:133`, `:193`, `:282` | Yes, retries or later events | Saved state survives; a callback can be missed | Saved decision/receipt and startup sweep reconcile retries; each new round is distinct. |
| Next round saved | `round-start.js:482`, `:526`, `:540` | Yes, retries or later events | Saved state survives; a callback can be missed | Saved card/record and sweep survive restart; later replacement is a distinct state. |
| Small fix without PLAN | `status.js:80`, `:89`, `:105` resolves progress, done and merged directly | Yes | Persisted cards remain | Card-based progress works without a plan; repeated progress replaces prior pin. |

`views.js:58` calls `currentStatus` and `status.js:105` resolves list/board stage from plan, current-round cards, merge evidence and needs; this is a shared projection, not an event log. `viewer/pages/threads.js:643` polls every five seconds and `viewer/pages/projects.js:1370` polls project views every five seconds; `views.js:160` reads the worktree on each applicable request, falls back to last status or archived branch; remote status uses last status. `planning.js:116` separately reads committed HEAD or remote pinned revision for approval. A projection hook alone cannot recover a status that came and went between polls.


## Remaining creation paths

| Path | Save/start and title/context | Entry |
|---|---|---|
| Done-row | Press records row; lead posts a stub with title and summary including row. Child is saved, unopened. | `threads.js:1615`, `cards.js:669`, `:885`, `threads.js:371` |
| Split / replacement | Review question binds exact proposed child; affirmative split or replacement authorizes lead stub with that title and summary, saved unopened under the reserved child ID. | `protocol/app/cards-lead.md:83`, `viewer/app/cards.js:616`, `:811`, `:875`, `viewer/app/follow-up-children.js:20`, `:75`, `viewer/app/threads.js:371` |
| Two-part follow-up | Lead stub uses title and summary; moving a saved list generates title/context in the app and reserves a child, saved unopened; the list can instead stay for a later round. | `cards.js:144`, `:697`, `:875`; `round-start.js:382`, `:400`; `threads.js:371` |
| Missed merge | A lead supplies `build_handoff` with matching build or missed-merge evidence, title and summary; saved unopened. | `cards.js:224`, `:660`, `:875` |
| Package member | `start` synthesizes context from coordinator, part title/scope, roadmap and dependencies; `createStub` saves, then package management starts it. | `packages.js:659`, `:662`, `:693` |
| Package coordinator | Existing ordinary thread becomes coordinator upon accepted package offer, rather than a second coordinator thread; its original creation uses `createThread`. | `threads.js:264`, `:1628`; `packages.js:613` |
| Import | `createLocked` constructs and saves a record directly, preserving file ID/title and empty context, then runs operation and restarts lead; advancing an existing record is separate. | `handoff-ops.js:418`, `:435`, `:449` |
| Archived reopen | Import advance/undo can reopen same record; it is not a new thread. | `handoff-ops.js:435`, `:465`, `:252` |
| `adds_to` | Appends lead-supplied summary to an existing unopened stub's context and saves it; no new thread or start. | `cards.js:724` |

`createThread` saves at `threads.js:323`, before optional link and start; `createStub` saves independently at `threads.js:415`; import saves independently at `handoff-ops.js:427`. Thus neither constructor is a universal new-thread hook. `hub.save` is shared but also writes existing records, so it cannot by itself distinguish first creation. Follow-up and package summaries are agent-directed context and may contain private conversation; do not copy them to an external issue merely because they are persisted (`threads.js:381`, `packages.js:660`, `cards.js:735`).

## Adding a synchronous lead card

`post_verify` traces the route: `viewer/app/card.js:25`, `:54`, `:141`, `:384`, `:617`, `:668` lists kind, lead permission, fields and exclusive head/commits, then sends to machine. `machine/lib/service/routes-agent.js:55`, `:135`, `:151`, `:164` authenticates and relays to `/api/machine/cards`; `viewer/app/routes.js:1171` calls hub acceptance, and `viewer/app/cards.js:300`, `:391`, `:827` validates thread and session, checks current verification and stores the running card. Native tool definition and allowed lead kinds are `machine/lib/native/tools.js:13`, `:220`; its longer card timeout selection is `:784`. Usage and contract live in `protocol/app/cards.md`, `protocol/app/cards-lead.md:230`, and `protocol/app/lead.md:1189`. Tests cover hub semantics in `viewer/test/app-post-verify.test.js`, UI in `viewer/test/app-post-verify.spec.js`, protocol in `viewer/test/protocol-rules.test.js`, relay failures in `machine/test/service.test.js:701`, native permissions in `machine/test/project-lead-delegation.test.js:767`, and fixture permissions in `machine/test/helpers/service-fixture.js:157`.

A new synchronous lead kind needs edits to `viewer/app/card.js`, `viewer/app/cards.js`, `machine/lib/service/routes-agent.js`, `machine/lib/native/tools.js`, the three protocol documents and relevant tests/fixture above; the route already dispatches generic cards. Kind-specific display, status, replay and timeout changes depend on its semantics. `routes-agent.js:135` chooses synchronous `done`, `package_done`, `lesson`, `permit`, `post_verify`, `resolve`, `disposition`, and delegated-fence cards; ordinary other cards are spooled (`:170`), with special command paths handled earlier in the route. The synchronous path refuses when the app cannot confirm, while the spool survives retry (`machine/lib/service/spool.js:40`, `machine/service.js:233`).

## Board writes, handoff, limits and tests

All board handovers funnel through `linear-board/changes.js:124`: callers are move, assign, take-on, create, initial start and opening a stub (`actions.js:75`, `:154`, `:181`, `:208`, `:298`, `:383`), plus settlement, startup/periodic retry and user retry (`changes.js:220`, `:258`, `:320`). There is no finish, merge, archive or restore lifecycle caller. That does not cancel earlier writes: `handOver` checks board/account, not thread lifecycle, and retry can send a pending change after archive (`changes.js:124`, `:225`). Archived threads are excluded from local board (`boards.js:60`), while finished unarchived threads remain; explicit board actions can still write for eligible displayed items (`actions.js:75`, `:154`). Restore can expose the retained link again; it does not itself enqueue a write (`handoff-ops.js:252`).

The bounded handoff schema contains no Linear link (`handoff.js:15`, `:21`); import constructs its own thread record without one (`handoff-ops.js:418`). An old local board link is separate state and may remain on reopening the same ID; it is not transported in the handoff.

`linear/client.js:69` permits four concurrent requests, queues further callers, and on HTTP 429 or GraphQL rate limit pauses all requests until Retry-After (seconds or date), default 60 seconds (`:82`, `:109`, `:124`). Waiting clients are rejected as busy, not held until the deadline; durable writes retain retry state and wait through the limit (`linear/writes.js:339`, `:345`). Default request timeout is 15 seconds (`client.js:48`).

Focused ownership: `viewer/test/app-new-thread.test.js` and `app-thread-storage.test.js` cover creation; `app-follow-through-publication.test.js`, `app-follow-up-repeat.test.js` and `app-follow-through.test.js` cover follow-up stubs; `app-archive-confirmed-gaps.test.js` and `app-uploads-archive.test.js` archive; `app-rounds.test.js` and `app-round-start.test.js` rounds; `app-merged.test.js` merge sweep; `app-packages.test.js` packages; `app-handoff-import.test.js` and `app-handoff-ops.test.js` import. The board card renders `issuePart` in `viewer/pages/project-board.js:179`, `:185`, implemented at `viewer/pages/board-linear.js:73`. The unopened stub's thread page fetches and renders its issue in `viewer/pages/thread/stub.js:270`, `:284`; the thread issue endpoint is `viewer/app/linear-board/routes.js:74`.

## Hazards

- Concurrent manual and automatic creation must reserve the same link/issue ID under the board store transaction (`linear-board/actions.js:208`); a check-then-create can duplicate.
- A crash between saving a thread and handing a Linear request over loses a callback unless the intended operation is durable and reconciled on restart (`threads.js:323`, `linear-board/changes.js:124`).
- A single step can be visible through plan polling, cards, PR sweep and later rounds; use stable event identities rather than posting once per observer (`status.js:105`, `threads.js:1803`, `round-start.js:133`).

## Not checked

- Exact timing of future GitHub/Linear outages or process crashes cannot be determined from source.
