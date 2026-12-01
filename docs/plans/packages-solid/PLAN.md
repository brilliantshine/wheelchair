---
slug: packages-solid
status: planning   # planning | ready-for-review | approved | implementing | verifying | done
created: 2026-11-30
---

# Make feature packages solid

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here.

Map: `MAP.md` and `docs/maps/package-portability-and-views.md`. Parent plan:
`docs/plans/feature-packages/PLAN.md`.

## Open Questions

### Q2: Which archived packages show on the Agents tab?
- **Context:** The Agents tab lists unfinished leads plus those finished today
  (`viewer/pages/agents.js:148`); simply keeping archived coordinators in the API still hides
  older ones.
- **Options:** (a) only those archived today, in "Finished today", like other finished
  leads; (b) every archived package, in a folded "Archived packages" section.
- **Recommendation:** (b), folded by default, so old packages stay out of the way.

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

## Spec

### S1. Package links travel with a handoff

- Export (`viewer/app/handoff.js`) writes file version 4. For a coordinator it adds
  `package`: the coordinator's package record (items with ids, titles, scope, needs and
  member thread ids, plus rev, confirmed_rev, stopped_at, finished_at). For a member it adds
  `package_of`: `{ id, title, item }`, the coordinator's thread id and title at export time
  and the member's item id. The validator accepts versions 3 and 4; fields stay optional;
  anything else unknown is still refused.
- Import (`viewer/app/handoff-import.js`, `viewer/app/handoff-ops.js`): creating a record
  restores `package` and `package_of`/`package_item` (and stores the carried coordinator
  title as `package_of_title`). Advancing an existing record fills only fields it lacks
  (Decision 6).
- Ids are kept by import (MAP.md), so when both sides of a link end up on the same machine
  they resolve with no extra step.

### S2. Parts on another machine

- A link target is **on another machine** when its thread record is absent here, or present
  with `handed_off` set.
- Roadmap and sidebar: an item whose member is on another machine shows state
  "On another machine" (new item state `away`), unless it is merged (below). A member whose
  coordinator is on another machine keeps its "Part of <title>" chip, using the carried
  title, marked "on another machine", and not linked.
- A coordinator's actions (`packages.js` dispatch: thread, press, restart, archive) on an
  away member are refused with "that part is on another machine". Its status listing shows
  the away state.
- Merge of an away part: the merge poller (`viewer/app/threads.js` `pollMerged`) also checks,
  for each coordinator here, each item whose member is away, with
  `gh pr list --head wc/<member id> --state merged --json url` in the coordinator's project.
  When found it stores `merged_url` on the item; `itemStates`, prerequisite checks and
  completion treat such an item as merged, and the coordinator's lead is notified as for a
  local merge.
- A member here whose coordinator is away sends no member events (nothing to notify).

### S3. Collapsed package groups are remembered

- `viewer/pages/threads.js` keeps `collapsedPackages` in `localStorage` key
  `wheelchair.collapsedPackages` (a JSON array of coordinator ids), read at start and
  written on toggle, with the same guarded access and fallback as `wheelchair.listWidth`.
  Unknown ids are ignored; absent or unreadable means all expanded.

### S4. Archived packages on the Agents tab

(Waits on Q2.) An archived coordinator's tree is shown read-only: no buttons that act on
sessions; selecting and double-click navigation still work.

### Validation

- `node --test viewer/test/app-handoff.test.js viewer/test/app-handoff-import.test.js viewer/test/app-packages.test.js viewer/test/app-agents.test.js`
- `npm --prefix viewer run test:browser -- app-packages.spec.js app-threads.spec.js`
- New tests cover: v4 export of a coordinator and a member; v3 file still imports; import
  restores links; away state in roadmap and chip; merged away part counted; coordinator
  action on an away member refused; collapse remembered across a reload; archived package on
  the Agents tab.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Review Rounds

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
