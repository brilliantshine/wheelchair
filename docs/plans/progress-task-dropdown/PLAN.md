---
slug: progress-task-dropdown
status: ready-for-review
created: 2026-12-01
---

# Expandable task list in the building progress card

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

(None — all planning questions are settled.)

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | The task dropdown is collapsed by default, and its open/closed state for the pinned progress card survives progress card updates (re-renders and card replacements) in page memory, matching the `ideaOpen` pattern in `viewer/pages/thread.js`. | Keeps the pinned bar compact by default and prevents the dropdown from snapping shut whenever a task finishes and replaces the pinned card. | defaulted |
| 2 | Historical `progress` cards in the chat stream that carry tasks can also expand/collapse independently (keyed by card id), while cards without tasks (older cards, review/verify cards, or small-fix cards without tasks) render with no dropdown toggle. | Preserves backward compatibility with existing cards and keeps review/verify cards unchanged as stated in `IDEA.md`. | defaulted |
| 3 | Update any matching `docs/guide/` entry (and `docs/guide/README.md` if needed) if the user guide describes the building progress card. | Required by `CONTRIBUTING.md`. | defaulted |
| 4 | Carry the task list directly in an optional `tasks` array on `stage: build` (or absent `stage`) `progress` cards, posted by the sub-lead on each build progress update (and optional for small fixes). | Keeps progress cards self-contained across local, remote, archived, and small-fix threads without Markdown parsing of `PLAN.md`; cards without `tasks` render unchanged. | user |
| 5 | Each task row displays its task id, short title, and full status (`done`, `in_progress`, `pending` shown as Waiting, or `blocked`). | Gives clear visibility into finished, active, waiting, and blocked tasks on one compact row per task. | user |
| 6 | Agreed v2 mockups (`docs/plans/progress-task-dropdown/artifacts/mockup-desktop-v2.html` and `docs/plans/progress-task-dropdown/artifacts/mockup-phone-v2.html`): arrow-only chevron toggle with an invisible 44×44 px hit area (no bordered button chrome), clicking around the arrow or summary header expands/collapses. | Matches Collin's feedback on v1 ("no need for a actual button literally just the small arrow is fine and clicking around there will expand. everything else looks fine"). | user |

## Spec

### Mockups

- `docs/plans/progress-task-dropdown/artifacts/mockup-desktop-v2.html` — Desktop (`1280×800`), building progress card in collapsed and expanded states with arrow-only chevron toggle and full task status rows.
- `docs/plans/progress-task-dropdown/artifacts/mockup-phone-v2.html` — Phone (`390×844`), building progress card in collapsed and expanded states with arrow-only chevron toggle, wrapping summary, and full task status rows.

### S1. `progress` card schema and validation

**Files:** `viewer/app/card.js`, `viewer/app/cards.js` (verify pass-through)

1. Extend `fields.progress` in `viewer/app/card.js` with an optional `tasks` field:
   - `tasks` may be `undefined`.
   - When present, `tasks` must be an array of `1` to `100` objects.
   - Each task object must contain only the keys `id`, `title`, and `status` (no unknown keys):
     - `id`: non-empty string (`text(item.id)`), length `<= 40`, unique across all items in `tasks`.
     - `title`: non-empty string (`text(item.title)`), length `<= 200`, single-line (no `\r`, `\n`, `\v`, `\f`, `\u0085`, `\u2028`, `\u2029`).
     - `status`: one of `'pending'`, `'in_progress'`, `'done'`, `'blocked'`.
2. Stage restriction in `validate()` (`viewer/app/card.js`):
   - `tasks` is allowed only when `build` is true (`card.stage === undefined || card.stage === 'build'`).
   - Add `'tasks'` to `forbidden` when `!build` (`review` and `verify` stages), returning `{ ok: false, reason: 'invalid or missing field: tasks' }`.
3. Count consistency in `validate()` (`viewer/app/card.js`):
   - When `build` is true and `card.tasks !== undefined`:
     - Require `card.tasks.length === card.total`.
     - Require `card.tasks.filter((t) => t.status === 'done').length === card.done`.
     - If either fails, return `{ ok: false, reason: 'progress counts are invalid' }`.
4. Hub storage and delivery (`viewer/app/cards.js`, `viewer/app/chat.js`):
   - `tasks` is stored on the card record and returned verbatim on both `data.cards` and `data.pinned`.
   - Cards without `tasks` remain valid and unchanged.

**Validation:**
```bash
node --test viewer/test/app-hub.test.js
```

### S2. Thread UI: expandable task dropdown

**Files:** `viewer/pages/thread.js`, `viewer/pages/thread.css`

1. **Eligibility:**
   - Only build-stage `progress` cards (`card.stage !== 'review' && card.stage !== 'verify'`) with `Array.isArray(card.tasks) && card.tasks.length > 0` render the dropdown toggle and task list.
   - Cards without `tasks` (older cards, small fixes without `tasks`, and all `review`/`verify` cards) render identically to today with no toggle button and no task list container.
2. **State and signatures (`viewer/pages/thread.js`):**
   - Add page-memory state beside `ideaOpen` and `deferredOpen`:
     - `let progressPinOpen = false;` — open/closed state for the pinned building progress card. Because it is not keyed by card id, replacing the pinned `progress` card with a newer card during a build preserves the user's open/closed state across polls.
     - `const progressChatOpen = {};` — per-card-id open/closed map for historical `progress` cards rendered in `#chat`, independent of `progressPinOpen`.
   - Update `renderCard(card, opts)` to accept an optional `{ inPinned = false }` second argument; `renderPinned()` calls `renderCard(live, { inPinned: true })`, while chat rendering calls `renderCard(card)` (`inPinned: false`).
   - Include `progressPinOpen` in `sync('pinned', ...)` dependencies.
   - Include `card.kind === 'progress' ? Boolean(progressChatOpen[card.id]) : null` in `cardSig(card, pinned)` and `progressChatOpen` in `chatSig` so toggling a chat copy redraws only that card without resetting selection or scrolling.
   - When toggling `progressPinOpen`, set `sigs.pinned = null; render();`. When toggling `progressChatOpen[card.id]`, call `render();` (which updates `chatSig` and reconciles only that card).
3. **DOM structure and interaction (`viewer/pages/thread.js`, `viewer/pages/thread.css`):**
   - Match the agreed v2 mockups (`mockup-desktop-v2.html` and `mockup-phone-v2.html`).
   - Inside `.card-progress`:
     - When `hasTasks` is true, add class `.has-tasks` (and `.is-open` when expanded) on `.card-progress`, switching `.card-progress` to a vertical flex column (`flex-direction: column; align-items: stretch; gap: 0;`) with `.progress-head` holding the summary row (`display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;`) so cards without tasks keep their exact existing flat flex layout.
     - `.progress-head` contains the existing summary elements (`.dotmark.blue`, `.progress-label`, `.segs` when `total <= 24`, `.progress-text`, `.grow`, optional `.choice-pill`) plus an arrow-only toggle `<button type="button" class="progress-toggle">` containing an inline chevron SVG.
     - `.progress-toggle` has no visible border or button fill (`background: transparent; border: 0;`), a `44×44px` invisible hit area (using negative margin or compact alignment so the collapsed bar height stays compact as in v2 mockups), a clear `:focus-visible` outline, `aria-expanded="true|false"`, `aria-label` (`'Hide build tasks'` when open, `'Show build tasks'` when closed), and `aria-controls` pointing to the task list element's id (using `data-chat-id` or scoped id so pinned and chat copies never collide on DOM `id`).
     - Clicking `.progress-toggle` toggles the dropdown. Clicking elsewhere on `.progress-head` (outside interactive controls) also toggles the dropdown so tapping around the arrow expands/collapses comfortably on mobile without double-toggling.
     - When open, render `<ul class="progress-tasks" role="list">` below `.progress-head` separated by `1px solid var(--line)`. Each task is an `<li class="progress-task" data-task-id="..." data-status="...">` with:
       - Status indicator icon/dot (`.progress-task-icon`, `aria-hidden="true"`): checkmark for `done` (`--good`), filled dot for `in_progress` (`--accent-vis`), hollow ring/dot for `pending` (`--dim`), warning/alert mark for `blocked` (`--warn` or `--bad-text`).
       - Monospace task id (`.progress-task-id`, `textContent = task.id`).
       - Task title (`.progress-task-title`, `textContent = task.title`, wrapping cleanly with `overflow-wrap: anywhere` and no horizontal overflow).
       - Status label (`.progress-task-status`): `'Done'` (`done`), `'In progress'` (`in_progress`), `'Waiting'` (`pending`), `'Blocked'` (`blocked`), styled per status tone using theme CSS variables so both dark and light themes maintain readable contrast.
     - When collapsed, `.progress-tasks` is omitted (or `hidden`), keeping the collapsed bar height compact.
   - Folded pin strip (`pinLabel(card)`): unchanged (`Building D of T` plus `: choice for you` when `choice_waiting`).
   - `.pin-list` already caps height at `calc(40dvh - var(--dead-h, 0px))` with `overflow: auto;`, so long expanded task lists scroll cleanly inside the pinned strip without covering the chat.

**Validation:**
```bash
npx --prefix viewer playwright test viewer/test/app-threads.spec.js
```

### S3. Protocol and user guide updates

**Files:** `protocol/app/cards.md`, `protocol/app/sub-lead.md`, `protocol/app/lead.md`, `docs/guide/cards.md`

1. `protocol/app/cards.md` (under `### progress`):
   - Add `tasks` row to the field table: `array of {id, title, status}`, optional, `build` stage only (forbidden for `review` and `verify`). Document item constraints (`id` <= 40 chars unique, `title` <= 200 chars single-line, `status` in `pending | in_progress | done | blocked`, 1–100 items) and count consistency (`tasks.length === total` and `done` tasks equal `done`).
   - Note that the thread UI shows an expandable task dropdown on build progress cards when `tasks` is present.
2. `protocol/app/sub-lead.md`:
   - Update the `progress` posting instructions (under "While workers run" and "A finished worker is a claim") so that whenever the sub-lead posts a `build` `progress` card (on dispatch, acceptance, or when a task becomes blocked), it includes `tasks` reflecting every row of `PLAN.md`'s Implementation Tasks (`id` such as `T1`, short single-line `title`, and current `status`: `pending`, `in_progress`, `done`, or `blocked`).
3. `protocol/app/lead.md`:
   - In step 7 (item 3), clarify that re-posting the sub-lead's last `progress` card with `choice_waiting: true`/`false` keeps its `tasks` array intact.
4. `docs/guide/cards.md`:
   - Under `### What does choice for you mean on the progress line?`, add one concise sentence explaining that during a build you can expand the progress card to see the task list and which tasks are done, in progress, waiting, or blocked.
   - Update the `Source:` line references below that section so they point at the exact lines in `protocol/app/cards.md` after editing.

### S4. Unit and browser tests

**Files:** `viewer/test/app-hub.test.js`, `viewer/test/app-threads.spec.js`

1. `viewer/test/app-hub.test.js`:
   - Accept a valid `build` `progress` card with `tasks` covering all four statuses (`done`, `in_progress`, `pending`, `blocked`) and verify `tasks` persists in hub card storage and chat/pinned responses.
   - Accept a `build` `progress` card without `tasks`.
   - Reject: `tasks` on `review` or `verify` stage; empty `tasks: []`; invalid task `status`; duplicate task `id`; multiline `title`; unknown key on a task item; `tasks.length !== total`; count of `done` tasks `!== done`.
2. `viewer/test/app-threads.spec.js` (runs in both Chromium and Firefox via `viewer/test/firefox-specs.js`):
   - Render a build `progress` card with `tasks`: verify it starts collapsed (`aria-expanded="false"`), expands when clicking the arrow toggle or summary row, displays each task's id, title, and status label (`Done`, `In progress`, `Waiting`, `Blocked`), and collapses again.
   - Post a replacement build `progress` card (new id, updated task statuses and `done` count) while the pinned dropdown is open: verify the pinned card updates its task statuses and stays expanded.
   - Verify a historical build `progress` card in `#chat` expands/collapses independently of the pinned card.
   - Verify build `progress` cards without `tasks` and `review`/`verify` cards render without a `.progress-toggle` button.
   - On a phone viewport (`390×844`), verify the expanded building progress card has no horizontal overflow (`scrollWidth <= clientWidth`).

**Validation:**
```bash
node --test viewer/test/app-hub.test.js
npx --prefix viewer playwright test viewer/test/app-threads.spec.js
```

### Non-goals

- Interactive task editing, reordering, cancelling, or retrying from the dropdown.
- Task dropdowns on `review` or `verify` progress cards.
- Retroactive Markdown parsing of `PLAN.md` for older cards that do not carry `tasks`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-01: `IDEA.md` confirmed (`mode: thorough`). `session leads` checked; no active overlapping threads. Designer started (`design-1`).
- 2026-12-01: Q1 (`Sent in the progress card`), Q2 (`Task name + full status`), and Q3 (`mockup-desktop-v2.html` and `mockup-phone-v2.html`) settled. Designer stopped. Pre-review `session leads` checked; no overlaps. Spec written and moved to `ready-for-review`.
