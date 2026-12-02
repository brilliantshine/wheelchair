---
slug: progress-task-dropdown
status: verifying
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
| 7 | Supersedes Decision 2: use one shared page-level boolean (`progressOpen`, default `false`) for both the pinned card and the live chat copy, matching `ideaOpen` and `deferredOpen`. | `viewer/app/chat.js:169` filters out replaced singleton cards, so `#chat` only holds the live copy; a card-id map would snap the chat copy shut on every progress update. | review-round-1 |
| 8 | Hub-side progress preservation in `viewer/app/cards.js`: when a lead posts a build `progress` card without `tasks` while the current pinned `progress` card is a build card with `tasks`, preserve the pin's `done`, `total`, `machines`, and `tasks` (taking only `choice_waiting` from the lead); when a sub-lead posts a build `progress` card with `choice_waiting: false` while an unanswered `question` card with `passes_on` or open `question` card exists and the previous build pin had `choice_waiting: true`, preserve `choice_waiting: true`. | Prevents lead `choice_waiting` reposts from rolling back sub-lead task statuses and prevents sub-lead task posts from clearing an active `choice_waiting` indicator. | review-round-1 |
| 9 | Supersedes Decision 8: narrow hub-side preservation in `viewer/app/cards.js` to the lead carry-forward rule only, and require a live `sub-lead` in `thread.sessions`. Drop the sub-lead `choice_waiting` preservation rule. | Requiring a live `sub-lead` prevents a later small fix (such as after a `skip`-verification build) from being overwritten by old sub-lead tasks; sub-lead `choice_waiting` behavior is pre-existing and out of scope for `IDEA.md`. | review-round-2 |
| 10 | Supersedes Decision 7: render the expandable task dropdown only inside the pinned progress card (`inPinned === true`), leaving the live chat copy as a plain summary card. | Matches `IDEA.md` ("inside the pinned building progress card") and removes chat-copy ID, scroll-offset, and sticky-pin overlap complexity. | review-round-3 |

## Spec

```mermaid
flowchart TD
  A["Sub-lead dispatches or accepts a build task"] --> B["Posts build progress card with task list"]
  B --> C{"Hub checks card fields and counts"}
  C -- "invalid or non-build stage" --> D["Rejects card"]
  C -- "valid" --> E["Replaces pinned progress card"]
  F["Lead toggles waiting-for-choice while sub-lead runs"] --> G["Hub carries forward latest tasks and counts"]
  G --> E
  E --> H["Pinned card renders summary row with arrow toggle"]
  H --> I{"User expands or collapses"}
  I -- "expanded" --> J["Shows task id, title, and status; stays open across updates"]
  I -- "collapsed" --> K["Hides task list; chat copy stays summary-only"]
```

### Mockups

- `docs/plans/progress-task-dropdown/artifacts/mockup-desktop-v2.html` — Desktop (`1280×800`), building progress card in collapsed and expanded states with arrow-only chevron toggle and full task status rows.
- `docs/plans/progress-task-dropdown/artifacts/mockup-phone-v2.html` — Phone (`390×844`), building progress card in collapsed and expanded states with arrow-only chevron toggle, wrapping summary, and full task status rows.

### S1. `progress` card schema, validation, and hub preservation

**Files:** `viewer/app/card.js`, `viewer/app/cards.js`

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
4. Hub storage and lead carry-forward (`viewer/app/cards.js`, `viewer/app/chat.js`):
   - `tasks` is stored on the card record and returned verbatim on both `data.cards` and `data.pinned`.
   - Cards without `tasks` remain valid and unchanged.
   - In `addCard(thread, card, meta)` (`viewer/app/cards.js`), when `card.kind === 'progress'` is a build card (`card.stage === undefined || card.stage === 'build'`), the existing unreplaced `progress` pin (`old`) is also a build card with `Array.isArray(old.tasks)`, the poster is a `lead` (from `meta.role` or looking up `meta.session` in `thread.sessions`), `card.tasks === undefined`, and `thread.sessions` has a live `sub-lead` (`s.role === 'sub-lead' && s.live`):
     - Carry forward `old.done`, `old.total`, `old.machines`, and `old.tasks` onto `record`, keeping `card.choice_waiting` from the lead's post.
     - When no `sub-lead` is live (for example, after a `skip`-verification build finishes), do not carry forward `old.tasks`; the lead's post replaces the pin normally.

**Validation:**
```bash
node --test viewer/test/app-hub.test.js
```

### S2. Thread UI: expandable task dropdown

**Files:** `viewer/pages/thread.js`, `viewer/pages/thread.css`

1. **Eligibility:**
   - Only the **pinned** copy (`inPinned === true`) of a build-stage `progress` card (`card.stage !== 'review' && card.stage !== 'verify'`) with `Array.isArray(card.tasks) && card.tasks.length > 0` renders the dropdown toggle and task list.
   - The live chat copy in `#chat`, cards without `tasks` (older cards, small fixes without `tasks`), and all `review`/`verify` cards render identically to today with no toggle button and no task list container.
2. **State, signatures, focus, and scroll (`viewer/pages/thread.js`):**
   - Add one page-memory flag beside `ideaOpen` and `deferredOpen`:
     - `let progressOpen = false;` — controls the open/closed state of the pinned build `progress` card (matching `ideaOpen` and `deferredOpen`). Because it is not keyed by card id, replacing the singleton `progress` card during a build preserves the expanded/collapsed state across polls.
   - Pass `{ inPinned = false }` from `renderPinned()` (`renderCard(live, { inPinned: true })`) so only the pinned copy renders the dropdown toggle and `<ul class="progress-tasks" id="progress-tasks-pin">`.
   - Include `progressOpen` in `sync('pinned', ...)` dependencies and in `cardSig(card, pinned)` when `pinned` is true (`pinned && card.kind === 'progress' ? progressOpen : null`).
   - **Scroll preservation:**
     - In `renderPinned()`, save `const prevList = pinnedEl.querySelector('.pin-list'); const prevScrollTop = prevList ? prevList.scrollTop : 0;` before clearing `pinnedEl`, and restore `list.scrollTop = prevScrollTop;` after appending the new `.pin-list`.
   - **Focus preservation:**
     - When `.progress-toggle` inside `#pinned` is `document.activeElement` when activated, call `.focus({ preventScroll: true })` on the re-rendered `.progress-toggle` inside `#pinned` right after `render()`.
3. **DOM structure and styling (`viewer/pages/thread.js`, `viewer/pages/thread.css`):**
   - Match the agreed v2 mockups (`mockup-desktop-v2.html` and `mockup-phone-v2.html`), with one deliberate addition agreed in Q2 (Decision 5): each task row includes a compact monospace `.progress-task-id` prefix before the task title.
   - Inside `.card-progress` (when `inPinned && hasTasks` is true):
     - Add class `.has-tasks` (and `.is-open` when `progressOpen` is true) on `.card-progress`, switching `.card-progress` to a vertical flex column (`flex-direction: column; align-items: stretch; gap: 0;`) with `.progress-head` holding the summary row (`display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px;`) so cards without tasks and chat copies keep their exact existing flat flex layout.
     - `.progress-head` contains the existing summary elements (`.dotmark.blue`, `.progress-label`, `.segs` when `total <= 24`, `.progress-text`, `.grow`, optional `.choice-pill`) plus an arrow-only toggle `<button type="button" class="progress-toggle">` containing an inline chevron SVG that rotates when expanded.
     - `.progress-toggle` has no visible border or button fill (`background: transparent; border: 0;`), an invisible `44×44px` hit area (keeping the collapsed bar height compact as in the v2 mockups), a clear `:focus-visible` outline, `aria-expanded="true|false"`, `aria-label` (`'Hide build tasks'` when open, `'Show build tasks'` when closed), and `aria-controls="progress-tasks-pin"`.
     - Clicking `.progress-toggle` toggles `progressOpen`. Clicking elsewhere on `.progress-head` (when `!e.target.closest('button')`) also toggles `progressOpen`, so clicking around the arrow expands/collapses comfortably without double-toggling.
     - Always render `<ul class="progress-tasks" id="progress-tasks-pin" role="list">` inside `.card-progress.has-tasks`, with `hidden = !progressOpen` (and CSS `.progress-tasks[hidden] { display: none; }`) so `aria-controls` always points to a live DOM element.
     - When visible, `.progress-tasks` is separated from `.progress-head` by `1px solid var(--line)`. Each task is an `<li class="progress-task" data-task-id="..." data-status="...">` with:
       - Status indicator icon/dot (`.progress-task-icon`, `aria-hidden="true"`): checkmark for `done` (`--good`), filled dot for `in_progress` (`--accent-vis`), hollow ring/dot for `pending` (`--dim`), warning/alert mark for `blocked` (`--warn` or `--bad-text`).
       - Monospace task id (`.progress-task-id`, `textContent = task.id`).
       - Task title (`.progress-task-title`, `textContent = task.title`, wrapping cleanly with `overflow-wrap: anywhere` and no horizontal overflow).
       - Status label (`.progress-task-status`): `'Done'` (`done`), `'In progress'` (`in_progress`), `'Waiting'` (`pending`), `'Blocked'` (`blocked`), styled per status tone using theme CSS variables so both dark and light themes maintain readable contrast.
   - Folded pin strip (`pinLabel(card)`): unchanged (`Building D of T` plus `: choice for you` when `choice_waiting`).
   - `.pin-list` keeps its `max-height: calc(40dvh - var(--dead-h, 0px)); overflow: auto;` cap so long expanded task lists scroll cleanly inside the pinned strip.

**Validation:**
```bash
npm --prefix viewer run test:browser -- app-threads.spec.js
```

### S3. Protocol and user guide updates

**Files:** `protocol/app/cards.md`, `protocol/app/sub-lead.md`, `protocol/app/lead.md`, `docs/guide/cards.md`, `docs/guide/README.md`, and any `docs/guide/*.md` with shifted `Source:` lines

1. `protocol/app/cards.md` (under `### progress`):
   - Add `tasks` row to the field table: `array of {id, title, status}`, optional, `build` stage only (forbidden for `review` and `verify`). Document item constraints (`id` <= 40 chars unique, `title` <= 200 chars single-line, `status` in `pending | in_progress | done | blocked`, 1–100 items; omit `tasks` if a build ever exceeds 100 tasks) and count consistency (`tasks.length === total` and `done` tasks equal `done`).
   - Note that the thread UI shows an expandable task dropdown on build progress cards when `tasks` is present.
2. `protocol/app/sub-lead.md`:
   - Under "While workers run" and "A finished worker is a claim": when posting a `build` `progress` card on dispatch or acceptance, include `tasks` reflecting every row of `PLAN.md`'s Implementation Tasks (`id` such as `T1`, short single-line `title`, and current `status`: `pending`, `in_progress`, `done`, or `blocked`), deriving `done` and `total` from that snapshot. (Keep existing dispatch and acceptance triggers; no new posting trigger is added.)
   - Under step 3 ("Resuming") and "Decomposing and briefing": when reconciling after a dead sub-lead:
     - Keep genuinely completed rows in `Implementation Tasks` with status `done` (in addition to recording them in `Prior Work` so they are not re-dispatched).
     - Keep rows whose worker is still live in `wc.js session list` with their existing IDs and status `in_progress`.
     - Reset claimed-but-unlanded rows with no live worker to `pending` (keeping their IDs) and re-dispatch them; if a replacement sub-lead splits or replaces an unfinished row instead of reusing it, remove the superseded unfinished row before publishing so no orphaned `pending` row remains. Append new task IDs only for remaining Spec work not covered by an existing row.
     - Right after reconciling `Implementation Tasks` and live sessions, post a refreshed `build` `progress` card derived from all `Implementation Tasks` rows so completed and active rows stay in `tasks` and `done`/`total` remain consistent across recovery and subsequent dispatches.
3. `protocol/app/lead.md`:
   - In step 7 (item 3), note that when re-posting `progress` with `choice_waiting: true`/`false` during a sub-lead build, the lead omits `tasks` (while a sub-lead is live, the hub carries forward the sub-lead's latest counts, machines, and `tasks`).
4. `docs/guide/cards.md`, `docs/guide/README.md`, and `Source:` maintenance across `docs/guide/`:
   - Add a concise Q&A section in `docs/guide/cards.md` (`### Can I see which build tasks are done?`) explaining that during a build you can click the arrow on the pinned building progress card to expand the task list and see each task's status (Done, In progress, Waiting, or Blocked), with `Source:` pointing to the updated `protocol/app/cards.md` lines.
   - Add that entry to `docs/guide/README.md` under Cards and decisions.
   - Audit and update every `Source:` line across `docs/guide/*.md` that points to lines in any file edited by this change (`protocol/app/cards.md`, `protocol/app/lead.md`, `protocol/app/sub-lead.md`, `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/app/cards.js`) so no reference drifts.

**Validation:**
- Protocol documents have no test suite (`CONTRIBUTING.md:97-99`): review the rendered Markdown of `protocol/app/cards.md`, `protocol/app/sub-lead.md`, `protocol/app/lead.md`, and `docs/guide/` to confirm the `tasks` field table, lead `choice_waiting` omission, and resumed sub-lead `progress` payload still match what the hub and thread UI expect.

### S4. Unit and browser tests

**Files:** `viewer/test/app-hub.test.js`, `viewer/test/app-threads.spec.js`

1. `viewer/test/app-hub.test.js`:
   - Accept a valid `build` `progress` card with `tasks` covering all four statuses (`done`, `in_progress`, `pending`, `blocked`) and verify `tasks` persists in hub card storage and chat/pinned responses.
   - Accept a `build` `progress` card without `tasks`.
   - Reject: `tasks` on `review` or `verify` stage; empty `tasks: []`; invalid task `status`; duplicate task `id`; multiline `title`; unknown key on a task item; `tasks.length !== total`; count of `done` tasks `!== done`.
   - Lead carry-forward:
     - With a live `sub-lead` session, sub-lead posts build `progress` with `tasks` (`1 of 2 done`); lead posts build `progress` with `choice_waiting: true` and no `tasks` (even with stale counts `0 of 2`) → stored pin retains sub-lead's `1 of 2` and `tasks` with `choice_waiting: true`; lead later posts `choice_waiting: false` without `tasks` → stored pin keeps `1 of 2` and `tasks` with `choice_waiting: false`.
     - With no live `sub-lead` session (stopped/absent), lead posts build `progress` (`0 of 1`) without `tasks` → stored pin replaces the old pin normally with `0 of 1` and no `tasks`.
2. `viewer/test/app-threads.spec.js` (runs in both Chromium and Firefox via `viewer/test/firefox-specs.js`):
   - Render a build `progress` card with `tasks`: verify the pinned copy starts collapsed (`aria-expanded="false"`, `#progress-tasks-pin` hidden), expands when clicking the arrow toggle or summary row, displays each task's id, title, and status label (`Done`, `In progress`, `Waiting`, `Blocked`), and collapses again; verify the live chat copy in `#chat` renders without `.progress-toggle` or `.progress-tasks`.
   - Verify keyboard activation (Enter/Space on `.progress-toggle` inside `#pinned`) toggles the dropdown, keeps focus on `.progress-toggle`, and `aria-controls` resolves to `#progress-tasks-pin`.
   - Post a replacement build `progress` card (new id, updated task statuses and `done` count) while the dropdown is open: verify the pinned card updates its task statuses, stays expanded, and preserves `.pin-list` `scrollTop` when scrolled.
   - Verify build `progress` cards without `tasks` and `review`/`verify` cards render without a `.progress-toggle` button.
   - On a phone viewport (`390×844`) and in both dark and light themes (switching to light theme via the app's real theme setting/bootstrap path as in `viewer/test/theme-rendering.spec.js` and asserting `document.documentElement.getAttribute('data-theme-mode') === 'light'`), verify the expanded building progress card has no horizontal overflow (`scrollWidth <= clientWidth`) and renders visibly with distinct, non-transparent computed colors.

**Validation:**
```bash
node --test viewer/test/app-hub.test.js
npm --prefix viewer run test:browser -- app-threads.spec.js
```

### Non-goals

- Interactive task editing, reordering, cancelling, or retrying from the dropdown.
- Task dropdowns on `review` or `verify` progress cards.
- Retroactive Markdown parsing of `PLAN.md` for older cards that do not carry `tasks`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| A build exceeding 100 tasks cannot carry `tasks` in `progress` (capped at 100 items in `card.js`). | Rare path (`realism.md`): normal builds have 2–12 tasks, not >100; `protocol/app/cards.md` notes omitting `tasks` if a build ever exceeds 100 so counts still publish cleanly. | review-round-1 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round N-1:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Replaced `progress` cards are filtered out by `viewer/app/chat.js:169`; `progressChatOpen` keyed by card id would snap the live chat copy shut on every update, and the "historical card" test cannot be set up. | upheld | Superseded Decision 2 with Decision 7: one shared `progressOpen` boolean matching `ideaOpen`/`deferredOpen`; updated S2 and S4. |
| intent | minor | Task row `.progress-task-id` is not shown in v2 mockups; Spec should explicitly state it is an intentional addition per Q2. | upheld | Clarified in S2.3 that `.progress-task-id` is an intentional addition over the v2 mockups per Decision 5 (Q2). |
| intent | minor | S3.2 added a new sub-lead posting trigger ("or when a task becomes blocked") beyond dispatch and acceptance. | upheld | Removed the extra posting trigger in S3.2; kept existing dispatch and acceptance triggers. |
| intent | minor | No test checks light theme despite IDEA's dark/light theme constraint. | upheld | Added light-theme visibility/overflow check to S4.2. |
| mechanics | major | Two writers (`lead` and `sub-lead`) share the `progress` pin; lead `choice_waiting` reposts can roll back `tasks`/counts and sub-lead posts can clear `choice_waiting`. | upheld | Added Decision 8 and S1.4 hub-side preservation in `viewer/app/cards.js`, updated S3.3 (`lead.md`) and S4.1 unit tests. |
| mechanics | major | S3 lacked a sub-lead restart/resuming rule (`sub-lead.md:59`) to retain completed rows and republish a reconciled `tasks` snapshot. | upheld | Added resuming reconciliation and `progress` republish rule in S3.2. |
| mechanics | minor | Toggling chat copy via `render()` can trigger near-bottom auto-scroll (`thread.js:2186`), and `renderPinned()` recreates `.pin-list` resetting `scrollTop`. | upheld | Added `.pin-list` `scrollTop` preservation and local-toggle auto-scroll guard in S2.2, plus tests in S4.2. |
| mechanics | minor | Redraw drops keyboard focus from `.progress-toggle`; omitting collapsed list breaks `aria-controls`; `data-chat-id` can collide between copies. | upheld | Always render `<ul class="progress-tasks">` with `hidden`, use distinct ids (`progress-tasks-pin` / `progress-tasks-chat-${card.id}`), and restore focus on `.progress-toggle` in S2.2/S2.3; added test in S4.2. |
| mechanics | minor | Playwright command `npx --prefix viewer playwright test viewer/test/app-threads.spec.js` misses `viewer/playwright.config.js`. | upheld | Switched S2 and S4 validation commands to `npm --prefix viewer run test:browser -- app-threads.spec.js`. |
| mechanics | minor | S3 omitted `docs/guide/README.md` check and refreshing all shifted `Source:` lines in `docs/guide/cards.md`. | upheld | Updated S3.4 to verify `docs/guide/README.md` and refresh all shifted `Source:` references in `docs/guide/cards.md` and any other guide file citing `protocol/app/cards.md`. |
| mechanics | minor | Rare path: builds with >100 tasks exceed S1's 100-item cap while truncation fails `tasks.length === total`. | accepted-risk | Recorded in Accepted Risks (`review-round-1`) and noted in S3.1 (`cards.md`) to omit `tasks` if a build ever exceeds 100 tasks. |

### Round 2 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 1:**
- Replaced per-card `progressChatOpen` with one shared `progressOpen` boolean (Decision 7, S2, S4).
- Added hub-side dual-writer preservation in `viewer/app/cards.js` for `tasks`/counts on lead `choice_waiting` reposts and `choice_waiting` on sub-lead posts while a question is open (Decision 8, S1.4, S3.3, S4.1).
- Added sub-lead resuming reconciliation rule for `tasks` snapshots in `protocol/app/sub-lead.md` and removed the extra blocked-task posting trigger (S3.2).
- Added `.pin-list` scroll preservation, chat toggle scroll guard, keyboard focus preservation, persistent `hidden` task list for `aria-controls`, and distinct pinned/chat list IDs (S2.2, S2.3, S4.2).
- Clarified `.progress-task-id` as an intentional addition over v2 mockups (S2.3).
- Added light-theme browser test (S4.2), fixed Playwright command (S2, S4), and expanded guide `Source:` refresh and `docs/guide/README.md` verification (S3.4).
- Recorded >100-task cap as a rare-path Accepted Risk (`review-round-1`) with omit-`tasks` note in `cards.md`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | S1.4 lead carry-forward did not check for a live `sub-lead`; after a `skip`-verification build, a later small fix from the lead would be overwritten by old sub-lead tasks. | upheld | Added live `sub-lead` session check (`s.role === 'sub-lead' && s.live`) to S1.4 and Decision 9, plus stopped/absent sub-lead test in S4.1. |
| intent | minor | S1.4's sub-lead `choice_waiting` preservation rule is pre-existing behavior outside IDEA's scope. | upheld | Dropped the sub-lead `choice_waiting` preservation rule (Decision 9, S1.4, S4.1). |
| intent | minor | Decision 8 and S1.4 described the open-question condition differently (`passes_on`). | upheld | Resolved by Decision 9 dropping the sub-lead `choice_waiting` rule. |
| mechanics | major | S3.2 resuming rule kept completed tasks in the first snapshot, while `sub-lead.md:59-74` moves them to Prior Work and decomposes only remaining work, risking dropping them on subsequent dispatches. | upheld | Clarified S3.2: retain completed rows as `done` in `Implementation Tasks` (as well as recording them in `Prior Work`), append new IDs for remaining work, and derive every post from `Implementation Tasks`. |
| mechanics | minor | `viewer/pages/thread.js:1093` strips descendant `id`s on pinned chat copies into `data-chat-id`. | upheld | Exempted `.progress-tasks` from the `data-chat-id` strip in S2.2 and added simultaneous mounted-copy `aria-controls` assertion in S4.2. |
| mechanics | minor | `chatPlace()`/`restorePlace()` returns early near the bottom, and opening the chat copy also grows the pinned copy above it; focus restore needs `preventScroll`. | upheld | Specified viewport-top delta restoration (`window.scrollBy`) on chat-copy toggle and `.focus({ preventScroll: true })` in S2.2, plus near-bottom test in S4.2. |
| mechanics | minor | S4.2 named `data-theme="light"`, whereas `theme.js` uses `data-theme-mode="light"` via the theme bootstrap. | upheld | Updated S4.2 to switch themes through the real theme path and assert `data-theme-mode === 'light'`. |
| mechanics | minor | S3.4 left `docs/guide/README.md` unchanged and limited `Source:` refreshes to `cards.md`, missing other shifted citations across `docs/guide/`. | upheld | Updated S3.4 to add a new Q&A in `docs/guide/cards.md`, link it in `docs/guide/README.md`, and audit/refresh all `Source:` lines across `docs/guide/*.md` for all modified files. |

### Round 3 — 2026-12-01

**Lanes:** claude / claude-opus-5-5 (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Changed since Round 2:**
- Narrowed S1.4 hub preservation to lead carry-forward only when a `sub-lead` is live, dropping the out-of-scope sub-lead `choice_waiting` rule (Decision 9, S1.4, S3.3, S4.1).
- Clarified S3.2 resuming rule so completed rows stay in `Implementation Tasks` (`done`) alongside `Prior Work` and subsequent dispatches keep them in `tasks`.
- Exempted `.progress-tasks` from `data-chat-id` stripping in `thread.js:1093`, specified viewport-top delta restoration and `focus({ preventScroll: true })` for chat-copy toggles, and updated S4.2 tests for both + `data-theme-mode === 'light'` via the real theme path.
- Expanded S3.4 to add a dedicated Q&A entry in `docs/guide/cards.md`, link it in `docs/guide/README.md`, and refresh all shifted `Source:` lines across `docs/guide/*.md`.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | S3.2 resuming rule appends newly decomposed rows without saying what happens to old unlanded rows, which could leave permanent `Waiting` rows. | upheld | Clarified S3.2: keep completed (`done`) and live-worker (`in_progress`) rows with existing IDs, reset unlanded rows to `pending` and reuse or replace them (removing superseded rows before publishing), and append new IDs only for uncovered Spec work. |
| intent | minor | `IDEA.md` asks for the dropdown inside the pinned progress card only; adding it to the live chat copy drives most of S2's ID, scroll, and focus machinery. | upheld | Added Decision 10 superseding Decision 7: render the dropdown only inside `#pinned` (`inPinned === true`), removing chat-copy dropdown code, `data-chat-id` exemption, and scroll-delta/per-container focus logic from S2 and S4. |
| mechanics | major | S3.2 resuming rule could leave superseded unfinished rows in `Implementation Tasks` after re-decomposition on sub-lead restart. | downgraded | Downgraded to `minor`: only arises on a sub-lead crash recovery if an unfinished task is re-decomposed instead of reused, loses no user decision or code work, and does not block a worker (intent lens independently rated it `minor`). Fixed cleanly in S3.2 alongside the intent finding. |
| mechanics | minor | Chat-copy viewport scroll restoration can leave the clicked chat toggle hidden under the expanded sticky pin on a phone. | upheld | Eliminated by Decision 10 (pinned-card-only dropdown in S2 and S4). |
| mechanics | minor | S3.4 named `Source:` audit omits `viewer/pages/thread.css`. | upheld | Added `viewer/pages/thread.css` to S3.4's `Source:` audit list. |
| mechanics | minor | S3 omits the `CONTRIBUTING.md:97-99` protocol review check. | upheld | Added S3 `Validation` check to review rendered protocol docs and confirm each stage produces the next stage's expected `progress` payload. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Add `progress.tasks` schema, validation, hub lead carry-forward, and unit tests (S1, S4.1) | `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/test/app-hub.test.js` | standard / gpt-6.1-terra | wc-4801fc85c67c-worker | `node --test viewer/test/app-hub.test.js` | done |
| T2 | Update protocol docs for `progress.tasks`, sub-lead dispatch/resuming, and lead `choice_waiting` omission (S3.1–S3.3) | `protocol/app/cards.md`, `protocol/app/sub-lead.md`, `protocol/app/lead.md` | standard / gpt-6.1-terra | wc-4801fc85c67c-worker-2 | Rendered Markdown & contract review (`CONTRIBUTING.md:97-99`) | done |
| T3 | Implement pinned building progress task dropdown UI and Chromium/Firefox browser tests (S2, S4.2) | `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/test/app-threads.spec.js` | standard / gpt-6.1-terra | wc-4801fc85c67c-worker-3 | `npm --prefix viewer run test:browser -- app-threads.spec.js` | done |
| T4 | Add user guide Q&A and remap shifted `Source:` lines across `docs/guide/*.md` from merge-base (S3.4) | `docs/guide/` | standard / gpt-6.1-terra | wc-4801fc85c67c-worker-4 | `Source:` line verification & rendered Markdown review | done |

## Log

- 2026-12-01: `IDEA.md` confirmed (`mode: thorough`). `session leads` checked; no active overlapping threads. Designer started (`design-1`).
- 2026-12-01: Q1 (`Sent in the progress card`), Q2 (`Task name + full status`), and Q3 (`mockup-desktop-v2.html` and `mockup-phone-v2.html`) settled. Designer stopped. Pre-review `session leads` checked; no overlaps. Spec written and moved to `ready-for-review`.
- 2026-12-01: Round 1 review completed (10 counted findings resolved, 1 rare-path Accepted Risk). Starting Round 2 review.
- 2026-12-01: Round 2 review completed (8 counted findings resolved). Starting Round 3 review.
- 2026-12-01: Round 3 review clean (6 counted findings resolved: 5 minor upheld, 1 major downgraded to minor and fixed). Spec Mermaid diagram added; `status: approved`.
- 2026-12-01 — T2 accepted (band: scout): updated `protocol/app/cards.md`, `protocol/app/sub-lead.md`, and `protocol/app/lead.md` for `progress.tasks`, sub-lead dispatch/acceptance/resuming rules, and lead `choice_waiting` omission.
- 2026-12-01 — T1 accepted (band: scout): implemented `progress.tasks` validation in `viewer/app/card.js`, live sub-lead carry-forward in `viewer/app/cards.js`, and 14 unit test cases in `viewer/test/app-hub.test.js`.
- 2026-12-01 — Choice: T3, thread.css: used outlined circular status icons and a 31px minimum row height to follow the mockup while preserving wrapped titles.
- 2026-12-01 — Choice: T3, app-threads.spec.js: used 20 tasks and a long unbroken title to exercise scroll retention and phone wrapping; exercised both viewport contexts for each new test.
- 2026-12-01 — Choice: T3, app-threads.spec.js: switched both themes using the real settings API and reloaded to exercise bootstrap; checked status colors for distinct non-transparent values.
- 2026-12-01 — T3 accepted (band: scout): implemented pinned build progress task dropdown UI and Chromium/Firefox Playwright tests (all 12 new dropdown tests passed; unrelated Chromium phone S4 double-tap failure confirmed pre-existing on base).
- 2026-12-01 — Choice: T4, docs/guide/agents-and-models.md: corrected pre-existing unrelated spacer citation to the actual Open terminal button at viewer/pages/thread.js:1691.
- 2026-12-01 — T4 accepted (band: scout): added build task dropdown Q&A to docs/guide/cards.md and docs/guide/README.md, and script-remapped 190 Source: citations across docs/guide/*.md with 0 drift.
- 2026-12-01 — Choice: R1, app-threads.spec.js: restricted bounding-box height assertions to desktop and used 28px as the expanded desktop head height limit (allowing tolerance above 20px measured).
- 2026-12-01 — R1 accepted (band: scout): added `flex-wrap: nowrap` on `.card-progress.has-tasks` and `min-height: 0` on `.progress-toggle` in `viewer/pages/thread.css`; desktop collapsed height reduced from 82.8px to 40px (head 20px), and all 12 targeted Playwright tests pass in Chromium and Firefox.
