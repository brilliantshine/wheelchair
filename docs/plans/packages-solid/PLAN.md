---
slug: packages-solid
status: verifying   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-30
---

# Make feature packages solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

Map: `MAP.md` and `docs/maps/package-portability-and-views.md`. Parent plan:
`docs/plans/feature-packages/PLAN.md`.

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Mode is thorough | Collin's pick | user |
| 2 | Collapsed package groups are stored in the browser's `localStorage` (like `wheelchair.listWidth`), keyed by coordinator thread id; absent means expanded | Matches the existing per-browser sidebar width; survives reloads and new tabs | defaulted |
| 3 | No designer: the visible changes are a label and an existing tree shown read-only, using existing styles | Too small to need mockups | defaulted |
| 4 | Part of a package can be handed off on its own. Package links travel in the handoff file; whatever is not on this machine shows "On another machine"; a coordinator cannot direct a part on another machine but counts it finished once that part's pull request merges, checked on GitHub | Collin picked "Move freely, keep links" | user |
| 5 | The handoff file becomes version 4 with optional package fields; version 3 files still import | An older app refusing a newer file is today's behaviour for any version bump | defaulted |
| 6 | When an import advances an existing record, package links from the file fill in only what the record lacks | The local record is the fresher view of its own links | defaulted |
| 7 | The Agents tab shows every archived package in a folded "Archived packages" section | Collin picked "All, in a folded section" | user |
| 8 | The "Archived packages" section starts closed on each visit; its open state is kept only while the page stays open, like "Finished today" | Matches the neighbouring section | defaulted |
| 9 | Supersedes 6: advancing a record replaces its package fields with the file's | A handed-off record is frozen, so the file is always the newer state; keeping the old one loses roadmap changes made while away | review-round-1 |
| 10 | A coordinator gets its own handoff stopping point, `package`: quiet and on its branch | Coordinators skip the plan workflow, so no ordinary stage ever fits them | review-round-1 |
| 11 | Members on another machine never block archiving the coordinator | This hub cannot act on them; an abandoned away part would otherwise lock the package forever | review-round-1 |
| 12 | Only a member owned by this hub sets an item's outcome; carried outcomes otherwise stay | A handed-off copy archived on the old hub says nothing about the live work elsewhere | review-round-2 |

## Spec

How a package part's state is worked out once handoff can split a package across hubs
(S1, S2):

```mermaid
flowchart TD
  A[a roadmap item has a part thread] --> B{is that part's record on this hub and not handed off?}
  B -- yes --> C[use its own record: open, merged or archived]
  B -- no --> D{does the item carry a merge?}
  D -- yes --> E[merged]
  D -- no --> F{does the item carry an archive?}
  F -- yes --> G[archived]
  F -- no --> H[On another machine]
  H --> I[merge poller asks GitHub for a merged pull request on its branch]
  I -- found --> E
```

### S1. Package links travel with a handoff

"This hub" below means the wheelchair app's own thread records. Handoff moves a thread
between hubs; importing a thread id this hub already has goes to that existing record,
whatever machine was picked (today's behaviour, unchanged). A member is **owned here** when
this hub has its record and that record is not `handed_off`.

- **File format.** Export (`viewer/app/handoff.js`) writes version 4: version 3 plus two
  optional fields and one new stage. The validator keeps reading versions 1–3 exactly as
  today; version 4 keeps v3's scoped `lessons`. In v4, `thread.slug` may be null only when
  `stage` is `package`.
  - Coordinator (`thread.package` set): `package`, its package record (items with ids,
    titles, scope, needs, member thread ids and any carried outcome; rev, confirmed_rev,
    stopped_at, finished_at, repository). Each item's outcome is refreshed at export from a
    member owned here: `merged_url` from its `merge_noticed_url`, `archived: true` when it is
    archived. For a member not owned here, the item keeps whatever outcome it already
    carries.
  - Member (`thread.package_of` set): `package_of`: `{ id, title, item, item_title,
    scope }`. Taken from the coordinator's record here when this hub has one (even if
    handed off); otherwise from the member's `package_of_info`.
- **Coordinator stopping point.** A new stage `package`: a coordinator that is not
  archived, not handed off, quiet (`quietReason` is null) and on its own branch can be
  exported, whatever plan documents it has. `stageFor` returns `package` for it; the
  export button, exporter and importer all accept it. A coordinator is never given another
  stage.
- **Multi-repo coordinators** stay unexportable, as every multi-repo thread is today; the
  new stage changes nothing for them.
- **Coordinators without a slug.** The hub's handoff status refresh (`viewer/app/hub.js`
  `chat`, today gated on `thread.slug`), export, import and Undo work for a coordinator with
  no slug: they send no `slug` to the machine. The machine's handoff `status` and `inspect`
  actions (`machine/service.js` `handoff`) accept a missing slug and then skip reading plan
  files (plan and idea status come back empty). Validated through the Export button in the
  browser.
- **Import keeps the links.** The package fields are stored in the import operation
  (`handoff_op`, `viewer/app/handoff-ops.js` `operation`) with the rest of the carried
  data, so Retry applies them and Cancel leaves an existing record as it was. Applying:
  creating a record sets `package`, `package_of`, `package_item`, and keeps the carried
  coordinator title, item title and scope as `package_of_info`. Advancing an existing
  record from a v4 file replaces its `package` and `package_of*` fields with the file's
  (Decision 9); advancing from a v1–v3 file leaves them as they are. The import also stores
  the file's `repository` on a coordinator as `package.repository`.
- **Catching up.** After an import or undo that leaves a coordinator here, or a member here
  whose coordinator is here, run the package recompute (`packages.js` `recompute`) for that
  coordinator. Recompute saves the coordinator whenever it changes `finished_at`, whether
  or not a lead exists to notify.
- **Imported member's lead.** The import context given to a member's new lead includes one
  line: "Part of package <title>; your part: <item title> — <scope>", from
  `package_of_info`.
- **Roadmap saves keep outcomes.** `package roadmap` (`packages.js`) keeps each kept item's
  `merged_url` and `archived` along with its thread id.
- Ids are kept by import (MAP.md), so when both sides of a link are on this hub they
  resolve with no extra step.

### S2. Parts on another machine

- A member is **on another machine** when it is not owned here. A coordinator is on another
  machine when this hub has no record of it or its record is handed off.
- **Item state.** For an item whose member is on another machine: `merged` if the item has
  `merged_url`; else `archived` if the item has `archived: true`; else the new state
  `away`, shown as "On another machine" in the roadmap, sidebar, the Agents tab's package
  tree (`viewer/pages/agents.js` `itemLabel`) and the coordinator's status listing; the
  status listing also says for each item whether its member is owned here. Prerequisite checks and completion use these states.
- **Member side.** A member whose coordinator is on another machine keeps its
  "Part of <title>" chip, marked "on another machine" and not linked; the title comes from
  the coordinator's record here if any, else `package_of_info`. It sends no member events. Member events (done, merged, archived) are sent only by a
  member owned here; a handed-off copy sends none.
  In the Threads sidebar: if the coordinator's record is here (handed off), the member stays
  in that coordinator's group as today; if there is no coordinator record here, the member is
  listed as an ordinary top-level row with that chip.
- **Coordinator actions** (`packages.js` dispatch: thread, press, restart, archive) on a
  member on another machine are refused with "that part is on another machine".
  `package open` on an item that already has a thread acts only when that thread is owned
  here and its `package_of` is this coordinator and `package_item` is that item; otherwise
  it is refused. A coordinator never links to itself.
- **Merge of a part on another machine.** The merge poller (`viewer/app/threads.js`
  `pollMerged`, on the hub) also checks every item of each coordinator here whose member is
  on another machine and which has no `merged_url`, with
  `gh pr list --repo <repository> --head wc/<member id> --state merged --json url`, where
  `<repository>` is `package.repository`. Exporting a member also sets the coordinator's
  `package.repository` (if the coordinator is here and lacks it) from the export's
  repository. With no repository known, the item is not checked. When a merged PR is found,
  store its URL as the item's `merged_url`, notify the coordinator's lead as for a local
  merge, and run recompute.
- **Archiving a coordinator** (`viewer/app/threads.js` `archive`): a member blocks it only
  when it is owned here, not archived, not merged, and its item has no `merged_url`.
  Members on another machine never block it.

### S3. Collapsed package groups are remembered

- `viewer/pages/threads.js` keeps `collapsedPackages` in `localStorage` key
  `wheelchair.collapsedPackages` (a JSON array of coordinator ids), read at start and
  written on toggle, with the same guarded access and fallback as `wheelchair.listWidth`.
  Unknown ids are ignored; absent or unreadable means all expanded.

### S4. Archived packages on the Agents tab

- `viewer/app/agents.js` `buildAgents` keeps archived threads that are coordinators
  (`thread.package` set) and have a lead session record; each such entry gets
  `archived: true`. Other archived threads stay dropped, as today.
- `viewer/pages/agents.js`: entries with `archived: true` are left out of the live and
  "Finished today" lists and listed, newest archive first (by `archived_at`, which archiving now sets; records without it
  sort by `updated_at`, then id), in a `<details>` section
  "Archived packages (N)" after "Finished today", closed by default (Decision 8). It is
  absent when N is 0. The empty-page message counts these entries too.
- Opening one shows its coordinator, member leads and package items as for a live package,
  with a small "Archived" tag in the heading. It is read-only: no terminal opens, and no
  control that starts, stops, messages or presses anything is shown. Selecting boxes and
  details still work; double-clicking any box that belongs to a thread (the coordinator
  and every member) opens that thread's page.
- A `?lead=<archived coordinator id>` link opens it directly.

### S5. Protocol and guide

- `protocol/app/coordinator.md`: rule 6 says a part on another machine cannot be acted on;
  rule 7 says members on another machine don't block archiving; rule 8 (restart) opens or
  offers to restart only members owned here (per the status listing), whatever the item's
  state; a new line says an imported coordinator
  (`[wc:context import]`, stage `package`) follows rule 8.
- `protocol/app/lead.md`, Imported threads: add stage `package` → follow
  `coordinator.md` rule 8 (one line).
- `machine/API.md`: `slug` becomes optional for handoff `status` and `inspect`; without it
  the plan and idea status come back empty.
- `docs/guide/handoffs.md`: a thread in a package can be handed off on its own; its links
  go with it; what "On another machine" means; a package thread can be handed off whenever
  it is quiet (add it to the stopping points and the stage-matching answer).
- `docs/guide/threads.md`: package groups in the thread list remember being collapsed, per browser.
- `docs/guide/agents-and-models.md` (Agents tab): the "Archived packages" section.
- Update `docs/guide/README.md` index lines for all three where its wording no longer fits
  (CONTRIBUTING.md, Editing conventions).

### Non-goals

- Handing off several threads in one action; archived threads still cannot be exported.
- Moving a thread between machines of the same hub (import already goes to the existing record).
- Directing a part on another machine from its coordinator.
- Any other change to packages, the sidebar or the Agents tab.

### Validation

- `node --test viewer/test/app-handoff.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-packages.test.js viewer/test/app-agents.test.js viewer/test/protocol-rules.test.js`
- `npm --prefix viewer run test:browser -- app-packages.spec.js app-threads.spec.js app-handoff.spec.js`
- `bash machine/test/run.sh` (machine handoff actions without a slug)
- Protocol edits have no suite: read the rendered `coordinator.md` and `lead.md` changes and check the imported coordinator's context leads it to rule 8 (CONTRIBUTING.md, Validation).
- New tests cover: v4 export of a coordinator and a member; a coordinator export and import
  at stage `package`, including one without a slug through the Export button; v1–v3 files
  still import, and advancing from a v3 file keeps package links; a second-hop export keeps
  carried title, scope and outcomes; a handed-off copy's archive is not stamped; roadmap
  save keeps outcomes; recompute saves `finished_at` with no lead; `package open` refuses
  a thread that isn't this item's member; a v4 import interrupted before apply and
  resumed restores the links; advancing replaces package fields; away member listed
  top-level in the sidebar; archive not blocked by an away member; recompute after import; import
  restores links; away state in roadmap and chip; merged away part counted; coordinator
  action on an away member refused; collapse remembered across a reload; archived package on
  the Agents tab.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A part on another machine that is abandoned (archived there) never counts as archived here, so the package never reports finished | Rare path: needs a moved part plus abandonment; the coordinator can still be archived (Decision 11) | review-round-1 |
| A hub restart in the instant between saving an away part's merge (or finishing an import/undo) and the package recompute leaves `finished_at` unset until the next member event | Rare path: a restart inside a sub-second window | review-round-3 |
| An archived coordinator with no lead record at all (its lead never started after an import) is missing from the Agents tab's archived section | Rare path: a failed lead start plus archiving; the sidebar and roadmap still show it | review-round-3 |

## Review Rounds

### Round 1 — 2026-11-30

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt / gpt-6.2-sol; cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Coordinators can't reach a handoff stopping point | upheld | S1 stage `package`, Decision 10 |
| intent | minor | Archive gate ignores item `merged_url` | upheld | S2 archive rule, Decision 11 |
| intent | minor | Rare path: away part abandoned, package never finishes | accepted-risk | Accepted Risks; S2 archive rule still lets it be archived |
| mechanics | blocking | No coordinator stopping point | upheld (dup of intent 1) | S1 |
| mechanics | blocking | Returning coordinator loses roadmap changes | downgraded major: loses decisions, not wrong build | Decision 9 |
| mechanics | blocking | Archive gate vs `merged_url`; archived parts lost on coordinator export | downgraded major | S1 outcome stamps; S2 item state and archive rule |
| mechanics | blocking | Poller can't find repository for remote coordinator | upheld | `gh pr list --repo` with `package.repository` |
| mechanics | major | Same-hub import undefined | downgraded minor: existing behaviour, needed wording | S1 intro, Non-goals |
| mechanics | major | Member with away coordinator vanishes from sidebar | upheld | S2 member side |
| mechanics | major | Package fields outside retry boundary | upheld | S1 stored in `handoff_op` |
| mechanics | major | No recompute when link returns | upheld | S1 catch-up |
| mechanics | major | Imported member loses package context | downgraded minor: its plan docs travel on its branch | S1 import context line |
| mechanics | major | v1/v2 support dropped | downgraded minor: wording | S1 file format |
| mechanics | minor | Coordinator restart rule ignores away | upheld | S5 coordinator.md |
| mechanics | minor | No archive timestamp | upheld | S4 `archived_at` |
| mechanics | minor | Double-click targets | upheld | S4 |
| mechanics | minor | Guide entries for all three | upheld | S5 |
| mechanics | minor | Validation suites missing | upheld | Validation |

### Round 2 — 2026-11-30

**Lanes:** intent — claude / claude-opus-5-5; mechanics — gpt; cross-family: yes.

**Changed since Round 1:** S1 rewritten (version 1–4 reading, coordinator stage `package`,
outcome stamps on coordinator export, package fields in `handoff_op`, advance replaces
package fields, recompute after import/undo, imported member context line,
`package.repository`); S2 rewritten (item states incl. `away`, member listed top-level when
coordinator away, refused actions, `gh pr list --repo` poll, archive rule); S4 archive order
and double-click; S5 protocol edits and guide files; Validation suites; Decisions 9–11;
Accepted Risk row 1.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | coordinator.md rule 7 not updated | upheld | S5 |
| intent | minor | Action line belongs in rule 6, not 3 | upheld | S5 |
| intent | minor | Member staying here has no chip title | upheld | S2 member side |
| intent | minor | Second hop drops carried values | upheld | S1 file format |
| mechanics | blocking | Coordinator without slug can't export | upheld | S1 "Coordinators without a slug" |
| mechanics | blocking | `package open` by carried id without membership check | downgraded minor: only a tampered file reaches it | S2 coordinator actions |
| mechanics | major | Advancing from v1–v3 erases links | upheld | S1 import |
| mechanics | major | Recompute doesn't save with no lead | upheld | S1 catching up |
| mechanics | major | Roadmap save drops outcomes | upheld | S1 roadmap saves |
| mechanics | major | Archived-away part that later merges is never polled | upheld | S2 poll every unmerged away item |
| mechanics | major | Archive stamp from a handed-off copy | upheld | S1 owned-here rule, Decision 12 |
| mechanics | major | Second hop loses package_of_info | downgraded minor (dup of intent 4): worst is a missing title | S1 |
| mechanics | minor | Handed-off coordinator's members duplicated in sidebar | upheld | S2 member side |
| mechanics | minor | Rule 7 and handoffs guide | upheld | S5 |
| mechanics | minor | Browser spec and protocol check missing | upheld | Validation |

### Round 3 — 2026-11-30

**Lanes:** intent — claude; mechanics — gpt; cross-family: yes.

**Changed since Round 2:** S1 "owned here" definition, outcome refresh only from owned
members, member `package_of` fallback to `package_of_info`, slug-less coordinators
(hub status refresh, machine `status`/`inspect`), v4-only replacement on advance, recompute
saves `finished_at`, roadmap saves keep outcomes; S2 member chip title source and sidebar
placement, `package open` membership check, poll every unmerged item on another machine,
archive rule wording; S5 coordinator.md rules 6/7/8 and handoffs guide stopping points;
Validation additions; Decision 12.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Agents tab tree would show raw "away" | upheld | S2 item state |
| mechanics | blocking | Multi-repo coordinators and the new stage | downgraded minor: the exporter refuses multi-repo before any stage check (`viewer/app/handoff.js:159`); wording only | S1 multi-repo line |
| mechanics | major | Restart between merge save and recompute | accepted-risk (rare path) | Accepted Risks |
| mechanics | major | Archived coordinator with no lead record missing from Agents | accepted-risk (rare path) | Accepted Risks |
| mechanics | minor | Events from a handed-off member copy | upheld | S2 member side |
| mechanics | minor | Rule 8 needs an ownership check | upheld | S2 status listing, S5 rule 8 |
| mechanics | minor | machine/API.md not updated | upheld | S5 |
| mechanics | minor | protocol-rules test missing | upheld | Validation |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Handoff carries package links: v4 file, stage `package`, slug-less coordinators (hub + machine status/inspect), import ops keep/replace links, catch-up recompute, member export sets coordinator repository, machine/API.md | `viewer/app/handoff.js`, `handoff-import.js`, `handoff-ops.js`, `hub.js`, handoff parts of `viewer/app/API.md`, `machine/service.js` handoff, `machine/API.md`, `machine/test/`, `viewer/test/app-handoff*.test.js`, `app-handoff.spec.js` | standard / gpt-6.1-terra | wc-0476fdfc71f5-worker | handoff node tests + app-packages.test.js; `test:browser -- app-handoff.spec.js`; `bash machine/test/run.sh` | done |
| T1b | T1 fix-ups: repository stamp outside member lock (best effort, owned coordinator), best-effort catchUp, machine/API.md sentence placement, stray spec screenshot, lock-order test | `viewer/app/handoff.js`, `viewer/app/handoff-ops.js`, `machine/API.md`, `viewer/test/app-handoff.spec.js`, `viewer/test/app-handoff.test.js` | light / gpt-6-luna | wc-0476fdfc71f5-worker-5 | handoff node tests; `test:browser -- app-handoff.spec.js` | done |
| T2 | Item states (`away`, `owned`), needs via merged state, recompute saves, owned-only member events, refused actions and `open` check, roadmap keeps outcomes, archive rule + `archived_at`, pollMerged away items, import context line | `viewer/app/packages.js`, `viewer/app/threads.js`, `viewer/test/app-packages*.test.js` | standard / gpt-6.1-terra | wc-0476fdfc71f5-worker-2 | `node --test viewer/test/app-packages.test.js viewer/test/app-agents.test.js viewer/test/app-handoff-restart.test.js` + picker | done |
| T3 | Sidebar collapse memory, away labels/chip/top-level row, Agents archived packages section (after T2) | `viewer/pages/threads.js`, `viewer/pages/thread.js` (chip/roadmap), `viewer/pages/agents.js`, `viewer/app/agents.js`, `viewer/app/routes.js` (summaries), their CSS, `app-packages.spec.js`, `app-threads.spec.js`, `app-agents.test.js`, Agents part of `app-packages.test.js` | standard / gpt-6.1-terra (claude unavailable) | wc-0476fdfc71f5-worker-4 | `node --test viewer/test/app-agents.test.js viewer/test/app-packages.test.js`; `test:browser -- app-packages.spec.js app-threads.spec.js` | done |
| T3b | T3 fix-ups: chip waits for package summaries before saying "on another machine", remove /tmp screenshots, Agents line in viewer/app/API.md | `viewer/pages/thread.js` (chip), `viewer/test/app-packages.spec.js`, `viewer/app/API.md` (Agents paragraph) | light / gpt-6-luna (claude unavailable) | wc-0476fdfc71f5-worker-6 | `test:browser -- app-packages.spec.js app-threads.spec.js`; agents/packages node tests | done |
| T4 | Protocol (coordinator.md rules 6/7/8, lead.md imported stage) and guide pages | `protocol/app/coordinator.md`, `protocol/app/lead.md` (Imported threads), `docs/guide/handoffs.md`, `threads.md`, `agents-and-models.md`, `README.md`, `viewer/test/protocol-rules.test.js` | standard / gpt-6.1-terra (claude unavailable) | wc-0476fdfc71f5-worker-3 | `node --test viewer/test/protocol-rules.test.js`; read rendered rules | done |
| R1 | Remediation 1: sidebar shows Merged/Archived for parts with no record here | `viewer/pages/threads.js` (else branch), `viewer/test/app-packages.spec.js` | light / gpt-6-luna | wc-0476fdfc71f5-worker-7 | `test:browser -- app-packages.spec.js app-threads.spec.js` | done |
| R2 | Remediation 1: guide `Source:` line references after line shifts, and file:line for new package answers | `docs/guide/*.md` (Source lines) | standard / gpt-6.1-terra | wc-0476fdfc71f5-worker-8 | reference-check script output | done |

## Log

- 2026-11-30 — Sub-lead: shared helpers `ownedHere` and `memberLink` added to `viewer/app/packages.js` before dispatch (7f859df9); `package_of_info` shape `{ title, item_title, scope }`; pollMerged checks away items only for coordinators owned here and not archived. T3 runs after T2 merges.
- 2026-11-30 — Choice: T4, lead.md Imported threads: reading plan documents and IDEA.md made conditional on their presence (a package coordinator may have none).
- 2026-11-30 — Choice: T4, docs/guide/handoffs.md: package coordinator stopping point added to the "When can I export" paragraph ("whenever it is quiet and on its branch, even without plan documents"); "On another machine" defined as "not owned by this app on this machine".
- 2026-11-30 — Choice: T4, docs/guide/README.md: three new index entries rather than rewording existing ones.
- 2026-11-30 — T4 accepted (band: scout): rules 6/7/8, imported-coordinator line and lead.md `package` stage present; guide cites T1–T3 functions by file until they land (verifier to recheck citations).
- 2026-11-30 — Choice: T2, threads.js pollMerged: reuses `notify` (now exported from packages.js) and announces "<item title> merged"; repository passed to `gh --repo` with `github.com/` stripped; away items polled serially.
- 2026-11-30 — Choice: T2, threads.js import context: the "Part of package" line is added only on the first import context, not on later restarts.
- 2026-11-30 — Choice: T2, threads.js archive: `archived_at` deleted on the two rollback paths inside `archive()`; the Undo unarchive in handoff-ops.js is left to T1.
- 2026-11-30 — Choice: T2, packages.js open: membership check runs before the archived check, so the existing open test fixture gained `package_of`/`package_item`.
- 2026-11-30 — T2 accepted (band: scout): states, refusals, roadmap outcomes, recompute save, owned-only events, archive rule, away merge poll, import line all present; test gaps (pollMerged skip paths) left for verification.
- 2026-11-30 — Choice: T1, handoff.js validator: package record requires `created_at`; `stopped_at`, `repository` and timestamps may be null.
- 2026-11-30 — Choice: T1, handoff-ops.js: `archived_at` cleared wherever an applied operation clears `archived` (sub-lead addition).
- 2026-11-30 — Choice: T1, handoff.js export refresh: an owned member without the matching state clears a carried `merged_url`/`archived` on its item.
- 2026-11-30 — Choice: T1, handoff.js exportReason: the merged-card and closed-PR refusals are skipped for coordinators.
- 2026-11-30 — Choice: T1, machine/service.js: without a slug, `status`/`inspect` return null idea and plan statuses and `map_committed: false`.
- 2026-11-30 — Choice: T1, handoff-ops.js: new exported `catchUp` helper runs after the locks are released (also after a successful Retry); `package.repository` is overwritten from the file on every apply.
- 2026-11-30 — Choice: T1, tests: existing "unknown version" fixtures moved from 4 to 5 and version assertions from 3 to 4.
- 2026-11-30 — T1 accepted (band: bigger-scout) and merged; scout found the member-export repository stamp takes the coordinator lock inside the member lock (opposite order to `package open`), an unguarded post-handoff stamp and catch-up, a misplaced machine/API.md sentence and a stray /tmp screenshot in the spec. Sent as follow-up T1b (light) rather than redoing T1.
- 2026-11-30 — Choice: T3, pages/agents.js: archived packages with equal archive times ordered by coordinator id ascending; the section reuses the `agents-finished` styling; "Read its brief" stays available on archived selections.
- 2026-11-30 — Choice: T3, app/agents.js: archived coordinator entries also carry `archived_at` and `updated_at` for ordering.
- 2026-11-30 — Choice: T3, pages/threads.js: unknown ids in `wheelchair.collapsedPackages` are ignored for rendering but kept in storage.
- 2026-11-30 — Choice: T3, pages/thread.js and pages/threads.js: the away test is written inline in the pages (the server-side `ownedHere`/`memberLink` helpers are not available in the browser).
- 2026-11-30 — Choice: T3, pages/agents.js: the double-click listener is attached for packages with zero items too.
- 2026-11-30 — T3 accepted (band: scout) and merged; scout found the member chip shows "on another machine" until package summaries load, a stale Agents line in viewer/app/API.md and hard-coded /tmp screenshots in the spec. Sent as follow-up T3b (light).
- 2026-11-30 — Choice: T1b, handoff.js exportThread: the coordinator repository stamp is queued fire-and-forget (queued on the coordinator's lock before export returns, not awaited).
- 2026-11-30 — Choice: T1b, app-handoff.test.js: the existing slugless-coordinator test waits on the coordinator's lock before asserting the stamped repository.
- 2026-11-30 — T1b: worker reported "none" for choices; I listed 2 from the scout's read of the diff.
- 2026-11-30 — T1b accepted (band: scout): stamp outside the member lock, requires ownedHere, best effort; catchUp best effort; API sentence moved; screenshot removed; lock-order regression test.
- 2026-11-30 — Choice: T3b, pages/thread.js: the package summaries request no longer blocks the first render; one request in flight at a time, refreshed on later polls; the features request is fetched separately.
- 2026-11-30 — Choice: T3b, pages/thread.js: a failed summaries or features request is retried at the next poll without showing "Could not load the thread"; until summaries load the chip is a plain "Part of <title>" and the roadmap appears once they arrive.
- 2026-11-30 — Choice: T3b, app-packages.spec.js: `afterEach` unrouteAll at file scope.
- 2026-11-30 — T3b accepted (band: scout): chip waits for summaries, regression test with delayed list request, /tmp screenshots removed, Agents API line updated.
- 2026-11-30 — Verification attempt 1 (gemini-4-neon) FAIL on fb580f6d: 2 gaps (sidebar label for away merged/archived items; stale guide Source line numbers), both normal use, 0 rare paths. REMEDIATION-1.md; R1 and R2 dispatched to gpt (the builders' provider).
- 2026-11-30 — Choice: R2, docs/guide: references that already pointed at unrelated or blank lines at the base (e.g. threads.md:53 → lead.md blank line, handoffs.md:45 → service.js brace) were shifted with the code, not rewritten; they predate this branch and are outside this change's law duty.
- 2026-11-30 — Choice: R2, docs/guide: package answers cite several lines where an answer combines several behaviours.
- 2026-11-30 — R2 accepted (band: scout): scout mapped all 173 base references into changed files through the hunk offsets, and none are stale; the new package references state their claims.
- 2026-11-30 — Choice: R1, app-packages.spec.js: existing away-row and Agents assertions narrowed with `hasText` filters, since the fixture now has several rows that are not on this machine.
- 2026-11-30 — R1: worker reported "none" for choices; I listed 1 from the scout's read of the diff.
- 2026-11-30 — R1 accepted (band: scout): no-record rows show Merged/Archived after away, matching the member branch; test fails on the old line.
- 2026-11-30 — Verification attempt 2 (gemini-4-neon) PASS on 6d24d6ad, 0 rare paths. Full run on 6d24d6ad: all suites exit 0 except viewer-browser (8 failures, all reproduced with the same errors at the comparison commit 5da8a1e0, so they are already on main).
