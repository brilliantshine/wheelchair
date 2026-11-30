---
slug: feature-packages
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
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

### S1. Data model (`viewer/app/threads.js`, `viewer/app/state.js`)

- Coordinator record gains `package: { created_at, items: [Item], finished_at: null|ISO }`.
  `Item = { id, title, scope, needs: [item id], thread: null|thread id }`. `id` is a short
  string the coordinator chooses (`p1`, `p2`), unique in the package, never reused.
- Member record gains `package_of: <coordinator thread id>` and `package_item: <item id>`.
  Members are always in the coordinator's project and machine. A member is never itself a
  coordinator; a coordinator is never a member (no nesting).
- Fields survive load (`normalizeThread` keeps unknown fields today; add a test that
  they round-trip).

### S2. Becoming a package (offer card, press handling, lead.md)

- `offer` gains optional boolean `package`. With `package: true` the buttons are "Take it
  on as a package" and "Keep talking first"; the press arrives as
  `[card <id>] picked: take it on as a package`. Same one-open/at-most-twice offer rules as
  today. The hub refuses `package: true` (422 "this thread cannot become a package") when the
  thread record has `package_of`, `parent` or `package`: members, split-off stubs and
  existing packages never become packages.
- On that press the hub sets `thread.package = { created_at, items: [], finished_at: null }`
  in the same save that records the press. A second such press is refused like any
  answered card.
- `protocol/app/lead.md` step 1 gains: an ask too big for one planned feature (it needs
  several pull requests that each stand on their own, not one feature plus hardening) gets
  an offer with `package: true`. A feature thread never offers a package later; splits
  stay stubs (Decisions 3–4). On the press the lead reads
  `<root>/protocol/app/coordinator.md` and follows it from then on.
- `cards-lead.md` documents `offer.package` and the new press text;
  `viewer/pages/thread.js` renders the package button labels.

### S3. Coordinator rules (`protocol/app/coordinator.md`, new)

The coordinator keeps lead.md's rules on how to talk to Collin, cards, titles, lessons,
archiving and other leads, and replaces its steps 1–10 with:

1. Map only as much as a rough roadmap needs (a mapper is allowed; no plan review).
2. Write a roadmap: ordered items, each a title in Collin's words, 2–5 lines of scope,
   and `needs` (earlier items whose merge it waits on). Save it with
   `wc.js package roadmap --file <json>` and show it with a `question` card ("Start the
   package with this roadmap?", options confirm / change). Decision 5.
3. On confirmation, open every item whose `needs` are all merged
   (`wc.js package open <item id>`). From then on, on each app notice (S5) open newly
   unblocked items. Decision 13.
4. Roadmap changes after confirmation (add, drop, reorder, edit `needs`/scope of an item
   with no thread) only after Collin agrees on a `question` card. Items with a thread are
   never removed or edited; dropping a started one means archiving that member at his
   request. Decision 7.
5. Talking: answer package-wide questions; for a member's own details answer briefly and
   point Collin to that thread by title; never relay a member's design questions
   (Decision 11). Answer member leads' `[question]` messages from the roadmap; pass on to
   Collin as a `question` card only what only he can decide.
6. Acting for Collin: only when he asks or a member is stuck and he is not reachable
   through it; use `wc.js package` actions (S6); say in a visible reply what was done.
7. Finishing: when the app says the package is finished, post a `package_done` card (S7).
8. Restart: reread the roadmap (`wc.js package threads`) and carry on; open any item that
   is unblocked and not yet opened.
9. The coordinator never commits code; it may commit only `docs/plans/<slug>/` notes.

The machine adds `coordinator.md` after `lead.md` in the starting instructions of any lead
started for a thread whose record has `package` (`machine/service.js` `composeRolePrompt`,
passed as a role layer by `viewer/app/sessions.js` at start). A lead already running when
its thread becomes a package reads the file as S2 says.

### S4. Package commands (`viewer/app/wc.js`, hub route, `viewer/app/packages.js` new)

`wc.js package <action>` posts to a new hub route. The caller must be the live lead of a
coordinator thread (else 403 "only a package's coordinator may do that").

- `roadmap --file <path>`: replaces `items`. Refused (422, with the reason) when ids are
  not unique, an id is reused after removal, a `needs` names an unknown or later item, or
  an item that has a `thread` is missing or changed (title, scope, needs).
- `open <item id>`: refused if the item has a thread already, or any `needs` item has no
  thread, an unmerged thread, or an archived-unmerged thread (422 naming the blocking
  items). Otherwise creates a member record like `createStub` does (same project, machine,
  `parent` = coordinator, `parent_title`, `depends_on_parent: false`, plus `package_of`,
  `package_item`), sets the item's `thread`, and opens it with `openStub` so its lead starts
  with `[wc:context stub]`. The stub summary is generated by the hub: package title, the
  item's title and scope, the full roadmap (titles, scopes, order, status), the coordinator
  lead's session name, and which merged members it builds on. Returns the new thread id.
- `threads`, `thread <id>`, `message`, `press`, `restart`, `archive`: the project lead's
  actions (`viewer/app/project-lead-actions.js`), with the same refusals (sudo, reach and
  permit presses need Collin), but the target must be a member of the caller's package
  (403 otherwise). Factor the shared policy so both callers use one code path; the
  project-lead behaviour does not change. Decision 10.

### S5. Notices to the coordinator (`viewer/app/threads.js`)

The hub types `[wc:from app] package: <member title> <event>` to the coordinator's latest
lead (held for the next lead if none is live, as cross-thread messages are) when a member
posts an accepted `done` card, becomes merged, or is archived. When every item has a
thread and every member is merged or archived, it sets `package.finished_at` once and
sends `[wc:from app] package: every part is merged or archived`. Each event is sent once
per member (record which in the member's record).

### S6. Member leads (`protocol/app/lead.md`)

New short section "In a package": a member's stub context names its package. It is an
ordinary thread at every step (small fix or feature, its own mode, its own pull request).
Package-wide questions go to the coordinator as an asking `message`; it never offers a
package; its stubs stay ordinary stubs (not package members). Collin talks to it directly.

### S7. `package_done` card (`cards-lead.md`, `viewer/app/card.js`, `viewer/pages/thread.js`)

Lead-only, shown, not pinned. Fields: `title` (required), `shipped` (array of strings, one
per member, required), `note` (optional). Refused unless the thread's `package.finished_at`
is set. Shown as "Package finished" with the list. Archiving the coordinator thread works as
for any thread and does not archive members.

### S8. Threads sidebar (`viewer/pages/threads.js`, thread summaries in `viewer/app/views.js`/`routes.js`)

- Thread summaries carry `package` (for coordinators: title, items with id, title,
  needs, thread id, state) and `package_of`.
- Inside its project group a coordinator renders as one package row (title, "N of M
  done", expand/collapse, expanded by default), its members nested under it in roadmap
  order, including archived members (dimmed, "archived") in the active list. Items without
  a thread show "not started" or "waiting on <item title>". Members never also appear as
  top-level rows. An archived coordinator moves its whole group to the Archived view.
- Member states: not started, waiting on <item>, planning, building, verifying, done,
  merged, archived (from existing stage data).
- Look and layout follow `mockup-sidebar-phone.html` and `mockup-sidebar-desktop.html`.

### S9. Thread pages (`viewer/pages/thread.js`)

- Coordinator: header marks it as a package; a pinned roadmap block (from the summary
  data, not a card) lists items in order with state and a link to each member thread.
  Mockups `mockup-coordinator-*.html`.
- Member: a "Part of <package>" chip in the header linking to the coordinator thread.
  Mockups `mockup-member-*.html`.

### S10. Agents tab (`viewer/app/agents.js`, `viewer/pages/agents.js`)

- `GET /agents` adds, on a coordinator's lead entry, `package_members: [{ thread_id,
  title, lead_name|null, stage, archived }]` in roadmap order (archived members included;
  items without a thread left out).
- With a coordinator selected, the tree shows the coordinator lead as the top node, its
  own sessions as today, and one node per member lead under it. Double-clicking a member
  node goes to `?lead=<member thread id>` (that lead's own Agents view); for an archived
  member or one with no lead it opens the member's thread page instead. Single click keeps
  today's select behaviour. Mockups `mockup-agents-*.html`.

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

- `node --test viewer/test/app-packages.test.js` (new): S1 round-trip; S2 offer validation
  and press sets `package`; S4 roadmap refusals, `open` order enforcement, member record
  fields and generated summary, action target limits; S5 notices once each and
  `finished_at`; S7 refused before finished; S10 `package_members` shape.
- `node --test viewer/test/project-lead.test.js viewer/test/app-agents.test.js viewer/test/app-thread-list.test.js viewer/test/app-new-stub.test.js` (existing, unchanged behaviour).
- `npm --prefix viewer run test:browser -- app-packages.spec.js` (new): sidebar package
  group incl. archived member and not-started item, coordinator roadmap block, member
  chip, Agents double-click navigation, at phone and desktop widths.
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

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** intent lens; mechanics lens; cross-family: pending.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
