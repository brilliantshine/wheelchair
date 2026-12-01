---
slug: feature-packages
status: verifying   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-30
---

# Feature packages

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

**Map:** `MAP.md` and `docs/maps/feature-package-hooks.md`.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is two-part, chosen before PLAN.md existed. | Collin picked it on the mode card. | user |
| 2 | The package's own thread is the coordinator's thread: it builds no code and opens no pull request of its own; every piece of work is a member thread. | Collin: the lead that creates the package takes the coordinator role; mixing building and coordinating in one lead clutters both. | defaulted |
| 3 | A package starts only in a new thread's first conversation (step 1): when the lead judges the ask too big for one feature, its offer card offers "Take it on as a package" instead of planning. A feature thread that splits something off still posts a plain stub, never a package. | IDEA.md Not doing; Collin: "This is mainly decided in a thread" and packages do not arise from splits. | defaulted |
| 4 | The coordinator decides package vs feature; it does not turn a package back into a single feature unless Collin cuts the scope to fit well within one. | IDEA.md Not doing. | defaulted |
| 5 | The coordinator's rough plan is a roadmap: an ordered list of member threads, each with a title, a few lines of scope and which earlier members it needs merged first. Collin confirms it with a question card; it gets no reviewer rounds. | "Very roughly"; each member plans and reviews its own part. | defaulted |
| 6 | A member that needs earlier members waits for their pull requests to merge, reusing today's "waits on parent merge" mechanism generalised to several prerequisites. Members with no unmerged prerequisites can run in parallel. | Reuses the existing dependency wait; keeps branches from building on unmerged work. | defaulted |
| 7 | The coordinator may change the roadmap later (add, drop, reorder members that have not started) only with Collin's agreement on a question card. Started members are never removed; dropping one means archiving it at his request. | Keeps the registry honest; membership is permanent once a thread exists. | defaulted |
| 8 | Membership is permanent: done and archived members stay listed under the package. | IDEA.md What good looks like. | defaulted |
| 9 | Member leads know they are in a package (their starting context names the package, the coordinator and the roadmap). They send package-wide questions to the coordinator as lead messages; the coordinator is told when a member posts `done`, is merged or is archived. | Lets Collin talk to members directly while the coordinator still tracks state. | defaulted |
| 10 | The coordinator may act for Collin in member threads with the project lead's existing action set (read, message, press a card, restart, archive), limited to its own members, and never sudo, reach or permit presses. It tells Collin in its thread what it did. | Reuses a proven action policy; Collin: it "can also act on behalf of the user if necessary". | defaulted |
| 11 | When Collin asks the coordinator about one member's details, it answers briefly if it knows and points him to that member thread; it does not relay a member's design questions through itself. | Collin: going through the coordinator for everything clutters things. | defaulted |
| 12 | A package is finished when every member is done and merged, or archived. The coordinator then posts a closing card summarising what shipped; the package thread can then be archived like any thread. | Package has no pull request of its own (Decision 2). | defaulted |
| 13 | The coordinator opens each member thread itself as soon as every member it needs is merged (members with no prerequisites open right after Collin confirms the roadmap); its lead starts planning and Collin talks to it there. | Collin picked it: keeps the package moving without him. | user |
| 14 | Mockups agreed: the eight files from the designer's first version (commit e6a3d75f), listed under Spec → Mockups. | Collin picked "Agree them". | user |
| 15 | Decision 6 is superseded: members do not use the "waits on parent merge" flag (`depends_on_parent: false`); the hub's `package open` enforces order instead (S4). | Review round 1: two mechanisms would otherwise be built. | review-round-1 |
| 16 | Decision 10 narrowed: the coordinator acts in member threads only when Collin explicitly asks, never on its own initiative, and never presses a member's card unasked. | Review round 1: acting unasked could take Collin's decisions (plan approval, mode, mockups). | review-round-1 |
| 17 | The roadmap Collin confirms is bound to a revision; nothing opens until the current revision is confirmed. | Review round 1: a restart could otherwise open an unconfirmed roadmap. | review-round-1 |
| 18 | A coordinator cannot be archived while its package has unfinished parts. | Review round 1: archiving it early strands members waiting to open. | review-round-1 |
| 19 | Supersedes Decision 3: a thread can become a package at step 1 or any time before Start building is accepted. Split-off stubs and members still never become packages. | Collin picked "Yes, until building starts": size often shows only after mapping. | user |
| 20 | After four review rounds, keep all three recurring areas (member opening, mid-planning conversion, archive/finish rules) as specified; no cut. | Collin picked "Keep going as is". | user |
| 21 | Supersedes Decision 18: a coordinator can be archived once no member is still running (each archived or merged), even with unopened items (abandoning); if the package is finished, only after its current `package_done`. | Review rounds 4–6: a direct way to abandon a package. | review-round-6 |

## Spec

A feature package is a coordinator thread plus an ordered list of member threads. The
coordinator thread builds no code (Decision 2). The hub stores the package on the
coordinator's thread record and enforces membership and order; the coordinator lead drives
it with new `wc.js package` commands; the app shows it in the sidebar, on thread pages and
on the Agents tab.

Terms: **coordinator** = the thread that became a package, and its lead. **Item** = one
row of the roadmap. **Member** = the thread opened for an item. **Merged** = the member
record has `merge_noticed_url` set (the existing merge poll, `viewer/app/threads.js`
`pollMerged`, which also posts its `merged` card).

```mermaid
flowchart TD
  A[Thread's lead finds the ask too big for one feature] --> B[Offer: take it on as a package]
  B -->|Collin presses| C[Thread becomes the coordinator]
  C --> D[Coordinator writes the list of member threads and their order]
  D --> E{Collin presses Confirm?}
  E -->|types or asks a change| D
  E -->|yes| F[Coordinator opens every member whose prerequisites are merged]
  F --> G[Members plan, build and open their own pull requests; Collin talks to them directly]
  G --> H[App tells the coordinator: done, merged or archived]
  H --> F
  H --> I{Every member merged or archived?}
  I -->|yes| J[Coordinator posts Package finished]
  J --> K[Collin can archive the coordinator]
  D -.->|Collin drops the package| L[Stop: nothing new opens; archive running members]
  L --> K
```

### S1. Data model (`viewer/app/threads.js`, `viewer/app/state.js`)

- Coordinator record gains `package: { created_at, rev, confirmed_rev, items: [Item],
  finished_at }`. `rev` starts at 0 and rises by one on every roadmap save;
  `confirmed_rev` is null until Collin confirms a revision (S3, S4). `finished_at` is null
  or an ISO time (S5).
  `Item = { id, title, scope, needs: [item id], thread: null|thread id }`. `id` is a short
  string the coordinator chooses (`p1`, `p2`), unique in the package.
  `thread` is written only by the hub's `open` (S4).
- Member record gains `package_of: <coordinator thread id>` and `package_item: <item id>`.
  Members are always in the coordinator's project and machine. A member is never itself a
  coordinator; a coordinator is never a member (no nesting).
- Fields survive load (`normalizeThread` keeps unknown fields today; add a test that
  they round-trip).

### S2. Becoming a package (offer card, press handling, lead.md)

- `offer` gains optional boolean `package`. With `package: true` the buttons are "Take it
  on as a package" and "Keep talking first"; the press arrives as
  `[card <id>] picked: take it on as a package`. Package offers are counted apart from
  planning offers: one package offer, a second only if the first was answered "keep
  talking first" or retracted, never a third. The hub refuses `package: true` (422 "this
  thread cannot become a package") when the thread record has `package_of`, `parent` or
  `package` (members, split-off stubs and existing packages never become packages), or
  when Start building was accepted on any approval card in the thread, or it has a
  `done` card (building has started). The same check runs again when the package offer is
  pressed; the press is refused with that reason if it fails. Once `package` is set, the
  hub refuses a Start building press. lead.md adds that a small fix converts only before
  its lead makes any edit; after that it finishes the fix as usual and tells Collin the
  rest needs a new thread, which he starts and which can become a package.
- On that press the hub sets `thread.package = { created_at, rev: 0, confirmed_rev: null,
  items: [], finished_at: null }` in the same save that records the press, and unpins the
  thread's `deferred` and `progress` cards (the `idea` card stays pinned as the
  package's purpose; unpinned cards stay in the conversation). In the same step the hub withdraws the
  thread's open `question`, `approval` and `deferred` cards (note "Became a package"; a
  withdrawn deferred card refuses pull-back presses as today), so no feature decision is
  left open. The hub stops no sessions: the coordinator does (S3.1, S3.8). A second
  such press is refused like any answered card.
- `protocol/app/lead.md` gains: an ask too big for one planned feature (it needs several
  pull requests that each stand on their own, not one feature plus hardening) gets an
  offer with `package: true`, either at step 1 or at any point before Start building is
  accepted, when mapping or planning shows it. Splitting a part off stays a stub, never a
  package (Decision 19). On the press the lead leaves any
  `docs/plans/<slug>/` files as notes for the roadmap, then reads
  `<root>/protocol/app/coordinator.md` and follows it from then on.
- A coordinator thread shows as a package everywhere (S8–S10) whatever its PLAN.md
  `status:` says.
- `cards-lead.md` documents `offer.package` and the new press text;
  `viewer/pages/thread.js` renders the package button labels.

### S3. Coordinator rules (`protocol/app/coordinator.md`, new)

The coordinator keeps lead.md's rules on how to talk to Collin, cards, titles, lessons,
archiving and other leads, and replaces its steps 1–10 with:

1. On becoming a coordinator, stop any live designer or reviewer this thread started; a
   running mapper may finish and its map feeds the roadmap. Map only as much as a rough
   roadmap needs (a mapper is allowed; no plan review).
2. Write a roadmap: ordered items, each a title in Collin's words, 2–5 lines of scope,
   and `needs` (earlier items whose merge it waits on). Save it with
   `wc.js package roadmap --file <json>`, which prints the new `rev`. Show it with a
   `question` card carrying `roadmap_rev: <rev>`, question "Start the package with this
   roadmap?", options with ids `confirm` and `change`. Decision 5.
   Only the button confirms: if Collin types an answer (in the card's box or in chat),
   this overrides lead.md's typed-answer rule. Act on what he wrote (a change means a new
   save); if he meant yes, resolve the old card if still open, then post a fresh confirmation card for the same `rev` and say the
   button starts the package.
3. When Collin picks `confirm` on that card, the hub records the confirmation (S4).
   If an `open` reports that the member's lead did not start, tell Collin the reason in a
   visible reply and run `open` for that item again when he asks or at the next notice;
   if `open` says "already open" (a lead session exists but died), tell Collin and offer
   `package restart`; restart it only when he says so (rule 6). Then
   open every item whose `needs` are all merged (`wc.js package open <item id>`). From
   then on, on each app notice (S5) open newly unblocked items. Decision 13. When a
   member is archived without being merged and other items `need` it, post a roadmap
   change (rule 4) asking Collin how to proceed (drop the need, drop those items, or add
   a replacement item).
4. Roadmap changes after confirmation (add, drop, reorder, edit `needs`/scope of an item
   with no thread) are a new roadmap save and a new confirmation card; nothing new opens
   until Collin confirms it. Items with a thread are never removed or edited; dropping a
   started one means archiving that member at his request. Decision 7.
5. Talking: answer package-wide questions; for a member's own details answer briefly and
   point Collin to that thread by title; never relay a member's design questions
   (Decision 11). Answer member leads' `[question]` messages from the roadmap; pass on to
   Collin as a `question` card only what only he can decide.
6. Acting for Collin: only when he explicitly asks, and only what he asked. Never press a
   member's card on its own initiative. Use `wc.js package` actions (S4); say in a visible
   reply what was done.
6a. Scope cut to one feature: if Collin cuts the package down to one feature, save a
   roadmap that drops every unopened item except that one (started items stay listed;
   archive them only at his request), with the kept item's `needs` trimmed to items that
   are merged or still running. After his confirmation it opens as an ordinary
   member.
   A thread never stops being a package.
6b. Abandoning: if Collin wants to drop the package, first run `wc.js package stop`
   (no more members open), then archive its running members at his request. If that leaves the package finished (S5), post `package_done` with `abandoned: true` saying what, if anything, shipped; then he can archive the coordinator.
6c. On becoming a coordinator, list any stubs this thread posted earlier with
   `depends_on_parent: true` (they would wait forever for a merge that never comes) and
   tell Collin; he can open them early, or the roadmap can include their work.
7. Finishing: when the app says the package is finished, post a `package_done` card (S7).
8. Restart: run `session list` and stop any live designer, reviewer or mapper (a mapper's
   result would go to the dead lead; start a fresh one if the roadmap still needs it).
   Run `wc.js package status`, which returns the roadmap with `rev`,
   `confirmed_rev`, `finished_at`, each item's state and member thread. If `rev` is 0, go to
   rule 2. If `stopped_at` is set, open nothing. If `confirmed_rev` differs from `rev`, re-post the confirmation card (unless one
   for that rev is still open). Otherwise run `open` for each unblocked item that has no
   thread or whose member is unarchived with no sessions (`status` reports each member's
   session count), and tell Collin about any other unarchived, not-done member with no live lead
   (offering to restart it). If `finished_at` is set, post `package_done` (with `abandoned: true` when
   `stopped_at` is set); the hub refuses
   a duplicate, which means it was already posted. Follow these rules, not lead.md's
   restart rules: no approval card, planning agent or review round is restarted.
9. The coordinator never commits code; it may commit only `docs/plans/<slug>/` notes.

The machine adds `coordinator.md` after `lead.md` in the starting instructions of any lead
started for a thread whose record has `package` (`machine/service.js` `composeRolePrompt`,
passed as a role layer by `viewer/app/sessions.js` at start). A lead already running when
its thread becomes a package reads the file as S2 says.

### S4. Package commands (`viewer/app/wc.js`, `machine/service.js`, `viewer/app/routes.js`, `viewer/app/packages.js` new)

`wc.js package <action>` posts to the machine's `/v1/agent/package` with the session
token, exactly like `wc.js project-lead`. The machine authorizes the agent and relays to
the hub's `/api/machine/package` with the machine secret and `calling_session`
(same pattern as `/v1/agent/project-lead`, `machine/service.js`). The hub requires the
calling session to be the live lead of a thread with `package` (else 403 "only a
package's coordinator may do that").

- `roadmap --file <path>`: the file is `{ items: [{ id, title, scope, needs }] }`; a
  `thread` field is refused. Replaces the items, copying each kept item's `thread` from
  the stored item of the same id; `rev += 1`. Refused (422, with the reason) when ids are
  not unique, the list is empty, a `needs` names an unknown or later item, or an item that
  has a thread is missing or changed (title, scope, needs).
- Confirmation: `question` gains optional integer `roadmap_rev` (lead-only use). When
  Collin presses a button on a question card with `roadmap_rev` in a coordinator thread,
  the hub looks up the pressed label among that stored card's options; if it is the option
  with id `confirm` (a typed answer never confirms), the hub sets `package.confirmed_rev = roadmap_rev` if it equals the
  current `rev` (otherwise the press is recorded and nothing else changes).
- `open <item id>`: refused (422) unless `confirmed_rev === rev`, and unless every `needs`
  item's member is merged. The refusal names the blocking items. `pollMerged` keeps
  checking archived threads that have `package_of` (same all-pull-requests rule as for
  any thread), so a member archived just before its merge was noticed still becomes
  merged. An item whose member has any session is refused "already open"; an item whose
  member exists but has no session (its first start failed before any session was
  recorded, such as a failed preflight) and is not archived is started again exactly as
  `openStub` would, with no new record; the archive check runs under the member's lock
  just before the start (an archived member is refused "this thread is archived"). Otherwise, under
  the coordinator's thread lock, the hub creates the member record like `createStub` does
  (same project, machine, `parent` = coordinator, `parent_title`, `depends_on_parent:
  false`, `package_of`, `package_item`, `context` = the generated summary below), sets the
  item's `thread` in the same locked step, then starts its lead and queues the
  `[wc:context stub]` message exactly as `openStub` does.
  If the lead fails to start, the member is an ordinary thread with a failed lead: it is
  recovered with the ordinary restart (Collin's Restart lead button, or the coordinator's
  `package restart`), whose `[wc:context restart]` already carries the summary as
  `stub_summary` (`viewer/app/threads.js` restart context). No package check is needed
  there: the item was opened under a confirmed revision and can no longer change.
  The existing open route (`POST /threads/:id/open`) refuses a thread with `package_of`
  (409 "the coordinator opens this part"); the member's thread page shows "Opened by the
  coordinator" instead of the Open button.
  The stub summary is generated by the hub: package title, the item's title and scope,
  the full roadmap (titles, scopes, order, state), the coordinator lead's session name,
  which merged members it builds on, and, when the coordinator has a
  `docs/plans/<slug>/` directory, where to read it (`git show wc/<coordinator id>:<path>`;
  that branch never merges). Returns the member thread id.
- `stop`: sets `package.stopped_at`; every later `open` is refused ("this package was
  stopped"). Not reversible.
- `status`: also lists stubs whose `parent` is the coordinator and `depends_on_parent` is
  true (id, title, opened or not), for S3.6c; and `stopped_at`. The roadmap (`rev`, `confirmed_rev`, `finished_at`, every item with its state
  and member thread id, stage, lead, session count and archived flag).
- Package members are never candidate stubs for additions: `session leads` does not list
  them as `takes_additions`, and a `stub` card with `adds_to` naming one is refused
  ("that stub has started; post your own stub").
- `thread <id>`, `press`, `restart`, `archive`: the project lead's actions
  (`viewer/app/project-lead-actions.js`), with the same refusals (sudo, reach and permit
  presses need Collin), but the target must be a member of the caller's package (403
  otherwise; `restart` of an archived member is refused 409 "this thread is archived"). Factor the shared policy so both callers use one code path; the project-lead
  behaviour does not change. Messages to members use the ordinary lead `message` card.
  Decision 10.

### S5. Notices and finishing (`viewer/app/threads.js`, `viewer/app/packages.js`)

The hub types `[wc:from app] package: <member title> <event>` to the coordinator's latest
lead (held for the next lead if none is live, as cross-thread messages are) when a member
posts an accepted `done` card, becomes merged, or is archived; each event once per member
(recorded on the member). The package is **finished** when `confirmed_rev === rev`, the
roadmap has at least one item, every item has a thread, and every member is merged or
archived. The hub recomputes this after every roadmap save, confirmation and member event:
on becoming finished it sets `finished_at` and sends `[wc:from app] package: every part is
merged or archived`; a roadmap save that makes it unfinished clears `finished_at` (so the
package reopens and the notice is sent again when it next finishes).

### S6. Member leads (`protocol/app/lead.md`)

New short section "In a package": a member's stub context names its package. It is an
ordinary thread at every step (small fix or feature, its own mode, its own pull request).
Package-wide questions go to the coordinator as an asking `message`; it never offers a
package; its stubs stay ordinary stubs (not package members). Collin talks to it directly.

### S7. `package_done` card and archiving (`cards-lead.md`, `viewer/app/card.js`, `viewer/app/threads.js`, `viewer/pages/thread.js`)

- `cards-lead.md` documents `question.roadmap_rev` in the `question` section: lead-only,
  used by a coordinator; a button press on the `confirm` option confirms that revision, a
  typed answer never does.
- `package_done`: lead-only, shown, not pinned. Fields: `title` (required), `shipped`
  (array of strings, one per member, required), `note` (optional). Refused unless
  `package.finished_at` is set; optional boolean `abandoned` changes the heading to
  "Package stopped". Refused ("already posted") when a `package_done` card
  was already posted after the current `finished_at`. Shown as "Package finished" with
  the list.
- Archiving a coordinator is refused (409, naming the reason) while any member is neither
  archived nor merged ("parts are still running: archive or merge them first"), or while
  `finished_at` is set and no `package_done` card was posted after the current
  `finished_at` (the same test as the duplicate refusal) ("the coordinator
  hasn't posted its closing summary yet"). Otherwise it is allowed, including to abandon a
  package halfway: items never opened simply never open. Archiving an unfinished
  coordinator also sets `stopped_at`, so its unopened items show "Stopped". It never archives members.
  Member archiving is unchanged.

### S8. Threads sidebar (`viewer/pages/threads.js`, thread summaries in `viewer/app/views.js`/`routes.js`)

- Thread summaries carry `package` (for coordinators: title, items with id, title,
  needs, thread id, state) and `package_of`.
- Inside its project group a coordinator renders as one package row (title, "N of M
  done", expand/collapse, expanded by default), its members nested under it in roadmap
  order, including archived members (dimmed, "archived") in the active list. Items without
  a thread show "Not started" or "Waiting on #<n>" (n = the blocking item's position).
  Members never also appear as top-level rows. An archived coordinator moves its whole
  group to the Archived view.
- Item states: Not started, Waiting on #<n>, Stopped (an unopened item once the package
  has `stopped_at`; the summary carries `stopped_at`), then the member's existing stage (planning,
  building, verifying, done), Merged, Archived.
- Look and layout follow `mockup-sidebar-phone.html` and `mockup-sidebar-desktop.html`.

### S9. Thread pages (`viewer/pages/thread.js`)

- Coordinator: header marks it as a package; a pinned roadmap block (from the summary
  data, not a card) lists items in order with their state; items with a member thread
  have an "Open" link to it, items without one have no link (the mockup's links on
  not-started rows are not built). The Files panel lists whatever files the thread has
  (the mockup's IDEA.md/PLAN.md are illustrative). Mockups `mockup-coordinator-*.html`.
- Member: a "Part of <package>" chip in the header linking to the coordinator thread.
  Mockups `mockup-member-*.html`.

### S10. Agents tab (`viewer/app/agents.js`, `viewer/pages/agents.js`)

- `GET /agents` adds, on a coordinator's lead entry, `package_items: [{ item_id, title,
  state, waiting_on|null, thread_id|null, lead_name|null, stage, archived }]` for every
  roadmap item in order.
- With a coordinator selected, the tree shows the coordinator lead as the top node, its
  own sessions as today, and one node per item under it, labelled with its state as in the
  mockups. Double-clicking an item whose member is unarchived and has a lead goes to
  `?lead=<member thread id>` (that lead's own Agents view); an archived member's node
  opens its thread page; a node with no member does nothing on double-click. Single click
  selects as today. So the two clicks of a double-click land on the same node, the
  double-click handler is delegated on the tree's container and finds the node by a
  `data-thread` attribute, and a single click on a package item node updates the selection
  in place rather than rebuilding the tree.
- An explicit `?lead=<id>` resolves against every lead the API returned (not only live
  ones and ones finished today), so a member whose lead ended days ago opens correctly.
- Mockups `mockup-agents-*.html`.

### Non-goals

Nested packages; members in another project or machine; packages from a feature split;
automatic downgrade to a feature; the coordinator writing code; handing off or importing a
package (see Deferred).

### Mockups

| Path | Screen / state | Size |
|---|---|---|
| `docs/plans/feature-packages/artifacts/mockup-sidebar-phone.html` | Threads list, expanded package among ordinary threads | 390 x 844 |
| `docs/plans/feature-packages/artifacts/mockup-sidebar-desktop.html` | Same | 1440 x 900 |
| `docs/plans/feature-packages/artifacts/mockup-coordinator-phone.html` | Coordinator thread, pinned roadmap, all states | 390 x 844 |
| `docs/plans/feature-packages/artifacts/mockup-coordinator-desktop.html` | Same | 1440 x 900 |
| `docs/plans/feature-packages/artifacts/mockup-member-phone.html` | Member thread, package link in header | 390 x 844 |
| `docs/plans/feature-packages/artifacts/mockup-member-desktop.html` | Same | 1440 x 900 |
| `docs/plans/feature-packages/artifacts/mockup-agents-phone.html` | Agents package tree | 390 x 844 |
| `docs/plans/feature-packages/artifacts/mockup-agents-desktop.html` | Same | 1440 x 900 |

### Validation

New tests, each run on its own:

- `node --test viewer/test/app-packages.test.js` (new): S1 round-trip; S2 offer validation (incl. refused after Start building or a `done` card,
  separate package-offer count)
  and press sets `package`; S4 machine relay and caller check, roadmap refusals and link
  preservation, confirmation only for the current `rev`, `open` refused before
  confirmation and before prerequisites merge, archived-but-merged prerequisite accepted,
  `status` shape, action target limits; S5 notices once each, `finished_at` set,
  cleared by an added item, and set when the last unopened item is dropped; S7
  `package_done` refused before finished;
  S10 `package_items` shape; Start building refused after conversion and conversion
  refused after Start building; confirmation by button label only; open route refused for
  members; `stop` then `open` refused; zero-session retry refused for an archived member; package members excluded
  from stub additions; failed member start recovered by restart with its summary; conversion
  withdraws question, approval and deferred cards; `open` restarts a zero-session member
  without a new record; coordinator archive refused while a member runs or before `package_done`, allowed
  after members are archived (abandon); duplicate `package_done`
  refused; empty roadmap refused; archived member's merge noticed.
- `node --test viewer/test/project-lead.test.js viewer/test/app-agents.test.js viewer/test/app-thread-list.test.js viewer/test/app-new-stub.test.js` (existing, unchanged behaviour).
- `npm --prefix viewer run test:browser -- app-packages.spec.js` (new): sidebar package
  group incl. archived member and not-started item, coordinator roadmap block, member
  chip, Agents tree with not-started and waiting items, double-click to a member whose
  lead ended before today, at phone and desktop widths.
- `npm --prefix viewer run test:browser -- app-threads.spec.js app-project-lead.spec.js`.
- `bash machine/test/run.sh` (coordinator.md included only for coordinator leads).
- `node --test viewer/test/protocol-rules.test.js`.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| 1 | Handing off or importing a package | Packages work on one machine without it | planning | `viewer/app/handoff.js`/`handoff-import.js` ignore `package`/`package_of`; a handed-off member or coordinator loses its link |
| 2 | Remembering whether a package group is collapsed | Groups default to expanded; works without it | planning | Store per-browser like other sidebar state |
| 3 | Agents tab view of an archived package | Agents API drops archived threads (`viewer/app/agents.js` `buildAgents`); the sidebar and roadmap still show it | planning | Show an archived coordinator's tree read-only |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A hub crash between writing a new member and linking it to its roadmap item can leave an unlinked member and a duplicate on retry | Rare path (crash in a sub-second window) | review-round-4 |
| A member archived after its pull request merged but before its `done` card was accepted is never seen as merged, so items needing it stay waiting | Rare path; the coordinator's roadmap-change card lets Collin drop the need | review-round-3 |

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Coordinator may act unasked and press members' decision cards | upheld | S3.6 explicit request only; Decision 16 |
| intent | major | Agents tree omits not-started items shown in mockups | upheld | S10 `package_items` covers every item |
| intent | minor | Package only possible from step 1; mid-planning discovery has no path | user-decision | Collin: yes until building starts; S2, Decision 19 |
| intent | minor | Double-click goes to two kinds of page | declined | Collin asked for "the lead agent page": a member with a lead opens its Agents view; archived ones can't be shown there (Agents API drops archived), so their thread page is the only option |
| intent | minor | Decision 6 contradicts S4 | upheld | Decision 15 |
| intent | minor | Package `message` action duplicates lead messages | upheld | Dropped from S4 |
| intent | minor | Spec vs mockup: links on not-started rows, "Waiting on #2", Files panel | upheld | S8, S9 |
| mechanics | blocking | Restart can open an unconfirmed roadmap | upheld | S1 `rev`/`confirmed_rev`, S4 confirmation and `status`, S3.8; Decision 17 |
| mechanics | blocking | Failed member start leaves item stuck | upheld | S4 `open` retry with `context_delivered_at` |
| mechanics | blocking | CLI cannot reach hub without machine relay | upheld | S4 relay via `/v1/agent/package` |
| mechanics | major | Roadmap replace can rewrite member links | upheld | S4: `thread` refused in file, copied by id |
| mechanics | major | Finish predicate ignores roadmap edits | upheld | S5 recomputed, reopen rule |
| mechanics | major | Archived-but-merged prerequisite strands dependents | upheld | S4 checks PR state at open |
| mechanics | major | Archiving coordinator mid-package | upheld | S7 archive refusal; Decision 18 |
| mechanics | blocking | Agents payload cannot render not-started/waiting nodes | upheld | S10 |
| mechanics | major | `?lead=` ignores leads ended before today | upheld | S10 resolution rule |

### Round 2 — 2026-11-30

**Lanes:** intent: claude / claude-opus-5-5; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round 1:**
- S1/S3/S4: roadmap revisions (`rev`, `confirmed_rev`), confirmation via a `question` card with `roadmap_rev`, `status` action, restart rule.
- S4: machine relay `/v1/agent/package`; `open` is retryable (`context_delivered_at`), checks archived prerequisites with gh; roadmap file cannot set `thread`; package `message` action dropped.
- S3.6: coordinator acts only on Collin's explicit request.
- S5: finish predicate recomputed on every change; reopens when items are added.
- S7: coordinator archive refused while unfinished.
- S8/S9: "Waiting on #n", no links on not-started rows, Files panel note.
- S10: `package_items` for every item; double-click rules; `?lead=` resolves against all returned leads.
- S2: a package can start any time before building (Decision 19), separate package-offer count, refused after a sub-lead started.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Start building and package press can both land | upheld | S2: check rerun at press; Start building refused after conversion |
| mechanics | blocking | Button press sends label, not option id | upheld | S4: hub maps label to stored option |
| mechanics | blocking | `idea` cards can't be retracted | upheld | S2: hub unpins idea/deferred/progress on conversion |
| mechanics | blocking | Archived prerequisite check ignores multi-repo | upheld | Cut the gh check; `pollMerged` keeps watching archived members |
| mechanics | major | Empty roadmap can be confirmed; restart can't tell new from waiting | upheld | S4 empty refused; S3.8 rev 0 goes to rule 2 |
| mechanics | major | Member can be opened from its thread page, skipping checks | upheld | S4: open route refuses members |
| mechanics | major | Removed ids not persisted | upheld | Cut the no-reuse rule (removed items never had threads) |
| mechanics | major | Click rebuilds tree, breaking double-click | upheld | S10 delegated handler, in-place selection |
| mechanics | minor | Closing card not recovered on restart | upheld | S3.8 |
| intent | minor | Archived-unmerged prerequisite stalls dependents silently | upheld | S3.3 roadmap-change rule |
| intent | minor | Members can't see the coordinator's earlier plan notes | upheld | S4 summary names the notes path |
| intent | minor | Small fixes pass the "building started" check | upheld | S2: also refused with a `done` card; small fix converts only before edits |

### Round 3 — 2026-11-30

**Lanes:** intent: claude; mechanics: gpt; cross-family: yes.

**Changed since Round 2:**
- S2: conversion check rerun at press and keyed to Start building acceptance; Start building refused after conversion; hub unpins idea/deferred/progress; lead retracts only question and approval cards; small fixes only before edits.
- S3.3: archived-unmerged prerequisite triggers a roadmap-change card. S3.8: restart handles rev 0 and a missing closing card.
- S4: confirmation matches the pressed label to the stored option; empty roadmap refused; no-reuse id rule removed; archived-prerequisite gh check replaced by `pollMerged` watching archived members; ordinary open route refuses members; stub summary names the coordinator's notes path.
- S10: double-click delegated on the tree container; package item selection updates in place.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Failed launch leaves a dead lead record; open never recovers | upheld | Cut `context_delivered_at` and the custom retry: `open` uses `openStub`'s sequence; recovery is ordinary restart, whose context carries the summary |
| mechanics | blocking | Restart route skips package checks | upheld | Not needed after the cut: the item was opened under a confirmed revision (S4) |
| mechanics | major | Member archived after merge but before `done` isn't noticed | accepted-risk | Rare path: Collin archiving a member in the minutes between its merge and its lead's `done`; the coordinator's roadmap-change card (S3.3) still lets him drop the need |
| mechanics | major | Restart could relaunch an archived member | upheld | Gone with the cut: `open` refuses any linked item; restart refuses archived threads |
| mechanics | major | Lead dying mid-conversion leaves planning cards and agents | upheld | S2: hub does the cleanup in the press save; S3.8 overrides lead.md restart rules |
| mechanics | minor | `status` lacks delivered-context signal | upheld | Gone with the cut |
| mechanics | minor | `package_done` can be posted twice | upheld | S7 hub refuses a duplicate per `finished_at` |
| intent | minor | Unpinning `idea` hides the package's purpose | upheld | S2 keeps `idea` pinned |
| intent | minor | Validation still names the sub-lead rule | upheld | Validation reworded |
| intent | minor | Small fix past its edits has no path | upheld | S2: finish, tell Collin to start a new thread |
| intent | minor | Wrong decision cited | upheld | S2 cites Decision 19 |

### Round 4 — 2026-11-30

**Lanes:** intent: claude; mechanics: gpt; cross-family: yes.

**Changed since Round 3:**
- S1/S4: `context_delivered_at` and the custom open retry removed; `open` creates the member and starts it like `openStub`; a failed start is recovered by ordinary restart (its context carries the summary); package `restart` refuses archived members.
- S2: the hub withdraws open question/approval cards and stops planning sessions at conversion; the `idea` card stays pinned; small fix past its edits finishes and points Collin to a new thread.
- S3.8: restart rules replace lead.md's restart rules; failed member leads are reported; `package_done` recovery relies on the hub's duplicate refusal.
- S7: duplicate `package_done` refused per `finished_at`.
- Accepted Risks: one row (member archived between merge and `done`).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | Partial session stop at conversion | upheld | Cut: hub stops nothing; coordinator stops designer/reviewer (S3.1, S3.8) |
| mechanics | major | Zero-session member after failed preflight can't be recovered | upheld | S4 `open` restarts a member with no session |
| mechanics | major | Old deferred card's pull-back stays live | upheld | S2 withdraws `deferred` at conversion |
| mechanics | major | Archive possible before `package_done` | upheld | S7 requires `package_done` posted |
| mechanics | major | Rare path: hub exit between member write and roadmap link duplicates a member | accepted-risk | Rare path (crash in a sub-second window between two writes) |
| mechanics | minor | Mapper result goes to a dead coordinator | upheld | S3.8 stops and restarts the mapper |
| mechanics | minor | `roadmap_rev` not in cards-lead.md | upheld | S7 bullet |
| intent | minor | Restart can't tell failed start from idle lead | upheld | S3.8: "no live lead and not done" |
| intent | minor | Stopping the mapper at conversion wastes it | upheld | S2: mapper keeps running |
| intent | minor | "No confirmed roadmap" ambiguous for archive | upheld | S7: `confirmed_rev` is null |

### Round 5 — 2026-11-30

**Lanes:** intent: claude; mechanics: gpt; cross-family: yes.

**Changed since Round 4:**
- S2: hub withdraws `question`, `approval` and `deferred` at conversion and stops no sessions; S3.1/S3.8: the coordinator stops leftover designer/reviewer (and on restart the mapper).
- S3.8: "no live lead and not done" wording.
- S4: `open` restarts a member that exists with zero sessions, without a new record.
- S7: coordinator archive needs `package_done` posted (or `confirmed_rev` null); `question.roadmap_rev` documented in cards-lead.md.
- Accepted Risks: crash between member write and roadmap link.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | Zero-session retry can start an archived member | upheld | S4 archive check under member lock |
| mechanics | major | Coordinator restart skips zero-session members | upheld | S3.8 and `status` session count |
| mechanics | major | Package members accept stub additions | upheld | S4: excluded from additions |
| mechanics | major | Typed "yes" closes confirmation without confirming | upheld | S3.2 explicit override |
| mechanics | major | Archive guard ambiguous after reopen | downgraded (minor) | S7 already said "posted after it"; made explicit "current `finished_at`" |
| intent | minor | No rule for Collin cutting a package to one feature | upheld | S3.6a |
| intent | minor | No direct way to abandon a package | upheld | S7 archive rule reworded; S3.6b |
| intent | minor | Earlier dependent stubs stranded after conversion | upheld | S3.6c |

### Round 6 — 2026-11-30

**Lanes:** intent: claude; mechanics: gpt; cross-family: yes.

**Changed since Round 5:**
- S3.2: only the confirmation button confirms; typed answers override lead.md's rule. S3.6a–c: scope cut to one item, abandoning, earlier dependent stubs. S3.8: retries zero-session members.
- S4: zero-session retry checks archive under the member lock; `status` session count; package members excluded from stub additions.
- S7: coordinator archive allowed once no member runs (abandon), refused before the current `package_done`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | Abandoned package can still open members | upheld | S4 `stop`; S3.6b |
| mechanics | major | First launch failing with a live coordinator stalls | upheld | S3.3: report and retry |
| mechanics | minor | Scope cut can keep an unsatisfiable `needs` | upheld | S3.6a trims needs |
| mechanics | minor | Two confirmation cards after a chat "yes" | upheld | S3.2 resolve old card first |
| mechanics | minor | No lookup for earlier dependent stubs | upheld | S4 `status` lists them |
| intent | minor | Scope-cut save would be refused once items started | upheld | S3.6a keeps started items |
| intent | minor | Decision 18 and validation contradict abandon | upheld | Decision 21; validation reworded |
| intent | minor | Abandon of a fully opened package hits the `package_done` guard | upheld | S3.6b posts an abandoned `package_done` |

### Round 7 — 2026-11-30

**Lanes:** intent: claude; mechanics: gpt; cross-family: yes.

**Changed since Round 6:**
- S3.2: resolve the old card before re-posting confirmation. S3.3: report and retry a failed first launch. S3.6a: scope cut keeps started items and trims needs. S3.6b: `package stop` before abandoning; abandoned `package_done`.
- S4: `stop` action; `status` lists earlier dependent stubs and `stopped_at`.
- Decision 21 supersedes 18; validation wording.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | Notice-driven restart conflicts with "only when asked" | downgraded (minor) | Worst outcome is restarting a member lead that had died, which loses nothing of Collin's; reworded S3.3 so restart waits for him |
| mechanics | minor | Restart posts plain `package_done` for an abandoned package | upheld | S3.8 uses `abandoned` when `stopped_at` set |
| mechanics | minor | Archiving the coordinator directly leaves items "Waiting" | upheld | S7 archive sets `stopped_at` |
| intent | minor | Stopped package looks under way | upheld | S8 "Stopped" state (S9/S10 reuse states) |
| intent | minor | Abandoned card titled "Package finished" | upheld | S7 `abandoned` flag |
| intent | minor | Restart ignores `stopped_at` | upheld | S3.8 |
| intent | minor | Retry advice wrong for a lead that died | upheld | S3.3 uses `package restart` |
| intent | minor | Duplicate validation phrase | upheld | Merged |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: hub side of S1, S2, S4, S5, S7 (package data, conversion, `wc.js package`, notices, `package_done`, coordinator archive); exports `itemStates` | `viewer/app/{packages,threads,state,cards,card,project-lead-actions,assistant-actions,wc,sessions,peers,hub}.js`, `viewer/app/routes.js` (not summaries), `viewer/AGENTS.md`, `viewer/test/app-packages.test.js`, `test-support/test-map.json` | standard / gpt-6.1-terra, effort xhigh (attempt 3: tests-only brief with 22 named tests, effort raised — attempts 1 and 2 returned partial, 3 then 7 tests) | wc-258115ee727e-worker-6 | `node --test viewer/test/app-packages.test.js`; existing project-lead, agents, thread-list, new-stub tests; protocol-rules | done |
| T2 | Protocol rules: `coordinator.md`, lead.md package offer and "In a package", cards-lead.md/cards.md fields and `package_done` | `protocol/app/{coordinator,lead,cards-lead,cards,AGENTS}.md`, `viewer/test/protocol-rules.test.js` | standard / gpt-6.1-terra | wc-258115ee727e-worker | `node --test viewer/test/protocol-rules.test.js` | done |
| T3 | Machine: `/v1/agent/package` relay, `package_coordinator` start field adds coordinator.md after lead.md | `machine/service.js`, `machine/test/package.test.js`, `machine/AGENTS.md` | light / gpt-6-luna (attempt 2: brief rewritten, same rung — attempt 1 test expected 403 not 401) | wc-258115ee727e-worker-4 | `node --test machine/test/package.test.js`; `bash machine/test/run.sh` | done |
| T4 | Pages and data for S8–S10: thread-list summaries, `/agents` `package_items`, sidebar group, coordinator roadmap block, member chip, Agents package tree, browser spec | `viewer/app/{views,agents}.js`, `viewer/app/routes.js` (summaries only), `viewer/pages/{threads,thread,agents}.js` and their CSS/HTML, `viewer/test/app-packages.spec.js`, S10 test in `viewer/test/app-packages.test.js` | standard / gpt-6.1-terra (asked for claude, placed on gpt; attempt 2: brief rewritten, same rung — attempt 1 polled thread list on every page, screenshots hardcoded to /tmp, roadmap colours and member stage lines missing, untested pieces) | wc-258115ee727e-worker-9 (attempt 3, effort xhigh: attempt 2 hit its fails-twice stop on two wrongly specified tests) | `npm --prefix viewer run test:browser -- app-packages.spec.js app-threads.spec.js app-project-lead.spec.js` | done |
| T5 | Three small fixes left from T4: undefined `--blue`, package fetch failing the poll, trivially passing double-click test | `viewer/pages/views.css`, `viewer/pages/thread.js`, `viewer/test/app-packages.spec.js` | light / gpt-6-luna | wc-258115ee727e-worker-10 | `npm --prefix viewer run test:browser -- app-packages.spec.js app-threads.spec.js` | done |

## Log

Ready check 2026-11-30: hub and machine service answer `session list`; claude, codex and gh installed, gh logged in; `codex/preflight.sh` passed.
Build accepted: approval 3bc889fd-9315-4f2b-a0a5-ebe583d94a5b
- 2026-11-30 — Choice: T2, cards-lead.md stub `adds_to`: package members are refused even with no session (follows S4 "never candidate stubs").
- 2026-11-30 — Choice: T2, cards-lead.md `question.roadmap_rev`: a `confirm` press confirms only if the revision is current (S4).
- 2026-11-30 — T2 report said no choices; the scout listed 2 (above).
- 2026-11-30 — T2 accepted (band: scout): coordinator.md carries S3 rules 1–9; lead.md offer rule and "In a package"; cards-lead.md `offer.package`, `roadmap_rev`, `package_done`; protocol-rules 52/52.
- 2026-11-30 — Choice: T3, machine/AGENTS.md: service.js row now names the three agent relays and the package coordinator layer.
- 2026-11-30 — Choice: T3, machine/service.js start: a non-boolean `package_coordinator` is refused for any role; `false` is accepted for any role.
- 2026-11-30 — T3 report said no choices; the scout listed 2 (above).
- 2026-11-30 — T3 accepted (band: scout): `/v1/agent/package` relay and coordinator.md layer after lead.md; package.test.js 2/2, machine suite 1055 pass. Attempt 1's test expected 403 for an unknown token; attempt 2 corrected it to 401.
- 2026-11-30 — Choice: T1, packages.js `status`: member `stage` is `views.js` `currentStatus` for planned threads, else `done` with a done card, else from the pinned progress card (`building`, `verifying`, `verified`).
- 2026-11-30 — Choice: T1, packages.js notices: queued on the coordinator's latest live lead, else its latest lead, the same way `hub.js` holds cross-thread messages.
- 2026-11-30 — Choice: T1, packages.js `open` summary: plain-text lines (Package, Part, scope, Coordinator, numbered Roadmap with states, Builds on as title plus thread id, Notes as a `git show` path).
- 2026-11-30 — Choice: T1, packages.js roadmap: ids, titles and scopes must be non-empty strings with no length limit; a single 422 "invalid roadmap item or dependency" covers bad items, unknown or later needs and a `thread` field.
- 2026-11-30 — Choice: T1, threads.js `archive`: package checks run after the special-thread and unfinished-import refusals, so a refused archive sets no `stopped_at`.
- 2026-11-30 — T1 accepted (band: self, tricky): third attempt; 22 named tests plus 7 earlier ones (29 pass), each mutation-checked; project-lead, agents, thread-list, new-stub, lead-list, wc-cli and protocol-rules 121 pass. Attempts 1 and 2 returned partial; attempt 3 got a tests-only brief at effort xhigh.
- 2026-11-30 — Choice: T4, threads.js sidebar: member rows keep the lead chip; the second line shows the item state alone (stage, Merged, Archived), dropping the model/host line.
- 2026-11-30 — Choice: T4, threads.js package row: a ▾/▸ toggle; collapse state is kept in memory only (Deferred #2 covers remembering it); "N of M done" counts merged and archived items.
- 2026-11-30 — Choice: T4, thread.js roadmap: state colours are Done/Merged success, Building/Planning/Verifying accent, Waiting warning, other states muted; Idea is the fallback stage.
- 2026-11-30 — Choice: T4, thread.js: the package offer heading reads "This looks like a package".
- 2026-11-30 — Choice: T4, agents page: package items form a 3-column grid on desktop and 2 on phone, with no connector lines on desktop; the header reads "Coordinator" with a "Package" tag and the help line "Double-click a lead to open that lead's page. Select a node for details."; a not-started node reads "Lead · Not started".
- 2026-11-30 — Choice: T4, routes.js summaries: coordinator `package` = {title, stopped_at, items}, each item carrying both `id`/`item_id` and `thread`/`thread_id`.
- 2026-11-30 — Choice: T4, views.css: unopened members get a hollow accent marker; the phone Agents tree sets `min-height: 100px !important`.
- 2026-11-30 — T4 accepted (band: bigger-scout): third attempt; package node tests 47 pass, browser app-packages, app-threads, app-project-lead and app-agents-decks 270 pass. Its stop on app-handoff "export reason, confirmation and filename" is flaky on the feature branch without T4 (failed 2 of 3 there, passed 3 of 3 on T4). Leftovers go to T5: undefined `--blue` in views.css, a failed package fetch failing the whole poll, and a no-member double-click test that passes trivially.
- 2026-11-30 — Choice: T5, thread.js: the try covers the JSON parsing and redraw flags too, and the catch is silent; a mid-block failure can update stages without summaries until the next poll.
- 2026-11-30 — T5 report said no choices; the scout listed 1 (above).
- 2026-11-30 — T5 accepted (band: scout): `--accent-text` for the toggle, package fetch wrapped in try/catch, double-click test now fails under a navigation mutation; app-packages and app-threads 180 pass (rerun by the sub-lead).
- 2026-11-30 — Sub-lead stopped at a usage limit after T5; all five tasks are merged; COMPLETION.md and verification are not started.
- 2026-11-30 — Verification attempt 1 (gemini-4-neon) on 5501a6dd: FAIL, one gap (Agents list shows a coordinator as an ordinary lead); no rare paths. The lead said fix it, not defer. It confirmed the app-asides timeout and the intermittent app-handoff export test on main at 6388cdf1.
- 2026-11-30 — Choice: R1-1, app-packages.spec.js: the test sets the coordinator's stage through `slug` and `last_status: planning`, and checks the ordinary lead still reads "Idea · 1 agent".
- 2026-11-30 — R1-1 report said no choices; the scout listed 1 (above).
- 2026-11-30 — R1-1 accepted (band: scout): second attempt (first attempt's test expected the fixture's lead name to be "Lead"); app-packages and app-agents-decks 85 pass, app-agents 13 pass, mutation fails the new test.
- 2026-11-30 — Verification attempt 2 (gemini-4-neon) on 67ba7e7e: PASS. Full run on 67ba7e7e: viewer-browser and machine exit 1. app-asides:51 and app-hidden-tabs:79 confirmed on main at 6388cdf1 (same test, same error). machine/test/service.test.js:433 (overlapping failed start) failed once and was not reproduced on main or here in 3 suite runs each, so it goes to remediation 2 as must-fix (R2-1, standard gpt).
- 2026-11-30 — Choice: R2-1, machine/test/service.test.js: the overlapping-start test wraps `createWorktree` to signal each allocation and holds the first queued fetch (`inRepoQueue`) until both starts have a branch; no service change (the service may validly reuse w1 once the failed start releases it).
- 2026-11-30 — R2-1 reports listed no choices beyond the test gate; the scout listed the two hook choices (above).
- 2026-11-30 — R2-1 accepted (band: scout): the scout read attempt 1's diff; attempt 2 added 10 s deadlines to its waits, verbatim from the brief, after the scout found they could hang. service.test.js 135 pass; the focused test 10 of 10; with the signal removed it fails in about 10 s instead of hanging.
- 2026-11-30 — Verification attempt 3 (gemini-4-neon) on 49315c1d: PASS. Full run on 49315c1d: every suite exit 0 except viewer-browser, whose only failures (app-asides:51, app-hidden-tabs:79) are confirmed on main. Rare paths accepted: none.
