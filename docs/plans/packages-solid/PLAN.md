---
slug: packages-solid
status: ready-for-review   # planning | ready-for-review | approved | implementing | verifying | done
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

## Spec

### S1. Package links travel with a handoff

"This hub" below means the wheelchair app's own thread records. Handoff moves a thread
between hubs; importing a thread id this hub already has goes to that existing record,
whatever machine was picked (today's behaviour, unchanged).

- **File format.** Export (`viewer/app/handoff.js`) writes version 4: version 3 plus two
  optional fields and one new stage. The validator keeps reading versions 1–3 exactly as
  today; version 4 keeps v3's scoped `lessons`.
  - Coordinator (`thread.package` set): `package`, its package record (items with ids,
    titles, scope, needs and member thread ids; rev, confirmed_rev, stopped_at,
    finished_at), with each item's member outcome stamped at export: `merged_url` when the
    member here has `merge_noticed_url` (or the item already has one), `archived: true` when
    the member here is archived.
  - Member (`thread.package_of` set): `package_of`: `{ id, title, item, item_title,
    scope }`, the coordinator's id and title and this member's item id, title and scope,
    read from the coordinator here at export (title and scope may be empty if the
    coordinator is not here).
- **Coordinator stopping point.** A new stage `package`: a coordinator that is not
  archived, not handed off, quiet (`quietReason` is null) and on its own branch can be
  exported, whatever its plan documents say. `stageFor` returns `package` for it; the
  export button, exporter and importer all accept it. A coordinator is never given another
  stage.
- **Import keeps the links.** The package fields are stored in the import operation
  (`handoff_op`, `viewer/app/handoff-ops.js` `operation`) with the rest of the carried
  data, so Retry applies them and Cancel leaves an existing record as it was. Applying:
  creating a record sets `package`, `package_of`, `package_item`, and keeps the carried
  coordinator title, item title and scope as `package_of_info`. Advancing an existing
  record replaces its `package` and `package_of*` fields with the file's (Decision 9). The
  import also stores the file's `repository` on a coordinator as `package.repository`.
- **Undo / import makes the package catch up.** After an import or undo that leaves a
  coordinator here, or a member here whose coordinator is here, run the package recompute
  (`packages.js` `recompute`) for that coordinator.
- **Imported member's lead.** The import context given to a member's new lead includes one
  line: "Part of package <title>; your part: <item title> — <scope>", from
  `package_of_info`.
- Ids are kept by import (MAP.md), so when both sides of a link are on this hub they
  resolve with no extra step.

### S2. Parts on another machine

- A link target is **on another machine** when this hub has no record of it, or its record
  has `handed_off` set.
- **Item state.** For an item whose member is on another machine: `merged` if the item has
  `merged_url`; else `archived` if the item has `archived: true`; else the new state
  `away`, shown as "On another machine" in the roadmap, sidebar and the coordinator's
  status listing. Prerequisite checks and completion use these states.
- **Member side.** A member whose coordinator is on another machine keeps its
  "Part of <title>" chip, from `package_of_info`, marked "on another machine" and not
  linked. It sends no member events. In the Threads sidebar it is listed as an ordinary
  top-level row (with that chip), since no coordinator row is here to hold it.
- **Coordinator actions** (`packages.js` dispatch: thread, press, restart, archive, and
  `package open` on an item that already has a thread) on an away member are refused with
  "that part is on another machine".
- **Merge of an away part.** The merge poller (`viewer/app/threads.js` `pollMerged`, on the
  hub) also checks each `away` item of each coordinator here with
  `gh pr list --repo <repository> --head wc/<member id> --state merged --json url`, where
  `<repository>` is `package.repository`. Exporting a member also sets the coordinator's
  `package.repository` (if the coordinator is here and lacks it) from the export's
  repository. With no repository known, the item is not checked. When a merged PR is found,
  store its URL as the item's `merged_url`, notify the coordinator's lead as for a local
  merge, and run recompute.
- **Archiving a coordinator** (`viewer/app/threads.js` `archive`): a member blocks it only
  when it is here, not handed off, not archived, not merged, and its item has no
  `merged_url`. Members on another machine never block it.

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

- `protocol/app/coordinator.md`: rule 3 says a part on another machine cannot be acted on;
  rule 8 (restart) leaves `away` items alone (no open, no restart offer); a new line says
  an imported coordinator (`[wc:context import]`, stage `package`) follows rule 8.
- `protocol/app/lead.md`, Imported threads: add stage `package` → follow
  `coordinator.md` rule 8 (one line).
- `docs/guide/handoffs.md`: a thread in a package can be handed off on its own; its links
  go with it; what "On another machine" means.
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

- `node --test viewer/test/app-handoff.test.js viewer/test/app-handoff-import.test.js viewer/test/app-handoff-ops.test.js viewer/test/app-handoff-restart.test.js viewer/test/app-packages.test.js viewer/test/app-agents.test.js`
- `npm --prefix viewer run test:browser -- app-packages.spec.js app-threads.spec.js`
- New tests cover: v4 export of a coordinator and a member; a coordinator export and import
  at stage `package`; v1–v3 files still import; a v4 import interrupted before apply and
  resumed restores the links; advancing replaces package fields; away member listed
  top-level in the sidebar; archive not blocked by an away member; recompute after import; import
  restores links; away state in roadmap and chip; merged away part counted; coordinator
  action on an away member refused; collapse remembered across a reload; archived package on
  the Agents tab.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A part on another machine that is abandoned (archived there) never counts as archived here, so the package never reports finished | Rare path: needs a moved part plus abandonment; the coordinator can still be archived (Decision 11) | review-round-1 |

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

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
