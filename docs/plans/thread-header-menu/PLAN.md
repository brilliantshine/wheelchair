---
slug: thread-header-menu
status: ready-for-review
created: 2026-12-01
---

# Less cramped thread header

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

*(None — all settled.)*

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Action menu opens as a floating popover anchored to the header menu button (not pushing chat down), closing on Escape, outside click, or navigation links, and staying open for in-menu Verification changes and Archive/Export confirmations. | Keeps `--head-h` and chat scroll position stable while interacting with the menu, and keeps destructive confirmations safe and in-place. | defaulted |
| 2 | Menu open state, active confirmations, and keyboard focus survive the 2-second poll redraws. | Currently `renderHead()` rebuilds `#head` on signature changes; without state/focus preservation the menu would flicker or close mid-use. | defaulted |
| 3 | Special threads (assistant, project lead) that have no thread actions do not render an empty menu button. | Avoids a dead control on threads without actions. | defaulted |
| 4 | Apply the header action menu only on phones / narrow screens (`< 900px`); keep the separate inline action buttons unchanged on desktop (`>= 900px`). | Collin prefers keeping desktop's one-click inline buttons where there is room and reclaiming space specifically on narrow screens. | user |
| 5 | On phones (`< 900px`), move all 5 action controls (`Open in terminal`, `Verification`, `Agents`, `Export`, `Archive`) into the header menu (with an amber dot on the menu button when Verification is `Quick` or `Skip`), and move the phone `Files` button into the header row beside the menu button. | Reclaims both the two extra button rows and the separate Files row below the header. | user |
| 6 | Phone `Files` button shows just `Files` (no count) and opens a scrollable overlay sheet/popup (similar to the assistant popup) visible at any scroll position instead of expanding inline at the top of the chat; opening `Files` closes the action menu and vice versa. | Collin doesn't need the count and wants to view files from anywhere in the thread without scrolling back to the top. | user |
| 7 | Agreed phone mockups (v2 headers + scrollable Files sheet): `docs/plans/thread-header-menu/artifacts/mockup-phone-header-closed-v2.html`, `docs/plans/thread-header-menu/artifacts/mockup-phone-header-menu-open-v2.html`, and `docs/plans/thread-header-menu/artifacts/mockup-phone-files-open.html`. | Collin approved the v2 phone mockups with count-free `Files` button and scrollable Files sheet. | user |

## Spec

### Mockups

- `docs/plans/thread-header-menu/artifacts/mockup-phone-header-closed-v2.html` — Phone thread header (compact, menu closed, `Files` button without count, amber verification dot on menu button), `390×844`
- `docs/plans/thread-header-menu/artifacts/mockup-phone-header-menu-open-v2.html` — Phone thread header (floating action menu popover open over chat, showing `Open in terminal`, `Verification`, `Agents`, `Export`, and `Archive` with inline confirmation), `390×844`
- `docs/plans/thread-header-menu/artifacts/mockup-phone-files-open.html` — Phone `Files` scrollable overlay sheet opened from the sticky header over a mid-scroll chat, `390×844`

### 1. Viewport scope and desktop preservation

- **Desktop (`min-width: 900px`)**: Unchanged. Inline header action controls (`Open in terminal`, `Verification`, `Agents`, `Export`, `Archive`), inline export/archive confirmations, `.verify-error`, and the right-hand `#files` sidebar behave identically to before. `#head-menu-toggle`, the phone popover styling, `#files-toggle`, and `#files-sheet` are hidden on desktop (`display: none`).
- **Phones / narrow screens (`max-width: 899px`)**: Compact sticky header with a floating action menu popover and a scrollable `Files` overlay sheet.
- **Resizing across `900px`**: When `wideScreen` (`matchMedia('(min-width: 900px)')`) changes to `true` (desktop), close both the phone action menu (`menuOpen = false`) and the phone Files sheet (`setPanel(false)`), and run `mountCopy()` so "Your copy" moves cleanly to `#files` (and back to `#files-panel` when crossing to `< 900px`).

### 2. Compact phone header (`#head` at `max-width: 899px`)

- **Structure of `#head`**:
  - Left: Back link (`a.back`, `‹`, `aria-label="Back to threads"`).
  - Middle (`.title-block`):
    - `.thread-title-line`: Thread `h1`, live lead chip (`a.lead-chip` or `span.lead-chip`), `Package` badge, `Part of ...` package parent chip, and (for ordinary threads) `stub` badge, `archived` badge, and single-repo `Pull request #N` link (`prLink`). Keeping badges and the PR link in `.title-block` / `.head-badges` ensures they stay visible on phones without opening the menu, and still appear in `#head` on desktop.
    - `.meta`: Single swipeable mono line (`white-space: nowrap; overflow-x: auto; scrollbar-width: none;`) as today.
    - `.mr-chips`: Multi-repo chips when present, as today.
  - Right (`.head-phone-controls`, visible only at `max-width: 899px`, `display: none` at `min-width: 900px`):
    - **`Files` button (`#files-toggle`)**: Persistent `<button type="button" id="files-toggle" class="btn small" aria-controls="files-panel" aria-expanded="false">` mounted inside `.head-phone-controls` (removing the old `#head-files` wrapper row below `#head` from `viewer/pages/thread.html`).
      - Hidden (`hidden = true`) when `filesCount() === 0 && !phoneCopy` (and always hidden on `special(t)` threads via existing CSS + `mountCopy()`).
      - Visible text is always `Files` (no count).
      - Minimum touch target height `44px` on phone (`min-height: 44px`).
      - When `phoneCopy && copyNeedsYou()` is true: toggles class `needs-you` (amber border/text + small amber dot inside/beside label) and sets `aria-label="Files · Your copy needs you"` and `title="Your copy needs you"`; otherwise clears `aria-label` (so accessible name is `Files`) and `title`.
    - **Action menu button (`#head-menu-toggle`)**: Rendered inside `.head-phone-controls` for ordinary threads (`!special(t)`) whenever `.head-actions` has at least one control. Not rendered on `special(t)` (assistant / project lead) threads.
      - Button displays `⋯` (`\u22ef` or `\u2026` styled clearly) with `class="btn small head-menu-toggle"`, `aria-haspopup="true"`, `aria-controls="head-menu"`, `aria-expanded="true|false"`, minimum `44px × 44px` touch target on phone.
      - Non-default verification indicator: when `t.effective_verification === 'quick' || t.effective_verification === 'skip'`, renders a small amber dot `<span class="menu-dot amber" aria-hidden="true"></span>` on the button and sets `aria-label="Thread actions · Verification: Quick"` (or `Skip`) and matching `title`; otherwise `aria-label="Thread actions"` and `title="Thread actions"`.
- **Single-header height**: `#head` no longer wraps action buttons into 2–3 rows on phones. Neither opening the action menu nor opening the Files sheet changes `#head`'s `offsetHeight` or `--head-h`, so `#dead`, `#pinned`, and chat scroll position never jump.

### 3. Floating action menu popover (`#head-menu` at `max-width: 899px`)

- **Single DOM container, responsive presentation**:
  - `.head-actions` carries `id="head-menu"` and holds the 5 thread action controls: `Open in terminal` (when `lead && !t.archived`), `Verification` (`#verification` select), `Agents`, `Export` (`.export-action` with inline export confirmation), `Archive` (with inline archive confirmation when `!t.archived`), and `.verify-error` (`role="alert"`).
  - At `min-width: 900px`: `.head-actions` renders inline in `#head` exactly as today (no popover chrome, always visible).
  - At `max-width: 899px`:
    - When `menuOpen === false`: `.head-actions` is hidden (`display: none`).
    - When `menuOpen === true`: `.head-actions.menu-open` renders as a floating popover anchored below `#head-menu-toggle`, right-aligned (`position: absolute; top: calc(100% + 4px); right: 12px; z-index: 20;`), `width: min(300px, calc(100vw - 24px))`, `max-height: calc(100dvh - var(--nav-h) - var(--head-h) - 24px)`, `overflow-y: auto`, panel background, border, rounded corners, and subtle shadow matching `mockup-phone-header-menu-open-v2.html`.
    - Controls inside the phone popover stack vertically as full-width rows with comfortable touch targets (`min-height: 44px`), and `#verification` fills the menu width cleanly without horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`).
- **Interaction rules**:
  - Clicking `#head-menu-toggle` toggles `menuOpen`. Opening it calls `setPanel(false)` so the Files sheet and action menu are never open together.
  - Clicking outside `#head-menu` and `#head-menu-toggle` closes the menu (`menuOpen = false`) and resets any pending inline confirmation (`archiveAsk = false; exportAsk = false;`) so reopening the menu later never shows a stale confirmation.
  - Pressing `Escape` while `menuOpen` is true closes the menu (`menuOpen = false; archiveAsk = false; exportAsk = false;`), re-renders/updates attributes, and returns focus to `#head-menu-toggle`.
  - Clicking a navigation link inside `#head-menu` (`Open in terminal`, `Agents`) closes the menu.
  - Clicking `Export`, `Archive`, `Cancel`, or changing `#verification` keeps `menuOpen = true` so inline confirmations (`Export and hand off?...` + `Confirm`/`Cancel`, `Stops its sessions and removes the worktree.` + `Confirm archive`/`Cancel`), optimistic Verification saving, and `.verify-error` remain visible in-place.
  - Confirming `Archive` (`doArchive()` success) or `Export` download closes `menuOpen` (`menuOpen = false`).
  - `#export-reason` remains in `.chat-wrap` below `#pinned` as before (so disabled export reasons remain visible and existing handoff/multi-repo assertions hold).

### 4. Scrollable phone Files overlay sheet (`#files-sheet` / `#files-panel` at `max-width: 899px`)

- **HTML structure (`viewer/pages/thread.html`)**:
  - Remove `#head-files` from `.col-main`.
  - Replace the bare `<section id="files-panel" ...>` in `.col-main` with an overlay sheet wrapper:
    ```html
    <div id="files-sheet" class="files-sheet" hidden>
      <div class="files-sheet-backdrop"></div>
      <div class="files-sheet-dialog" role="dialog" aria-modal="true" aria-label="Files">
        <div class="files-sheet-head">
          <h2>Files</h2>
          <button type="button" id="files-close" class="btn small" aria-label="Close files">&times;</button>
        </div>
        <section id="files-panel" class="files-panel" aria-label="Files"></section>
      </div>
    </div>
    ```
  - `#files-panel` stays the direct container populated by `fillFiles(filesPanel)` and `mountCopy()`, so `:scope > .files-section` and `#files-panel .copy-panel` continue working unchanged.
- **Overlay layout & scrolling (`max-width: 899px`)**:
  - `.files-sheet:not([hidden])` is `position: fixed; inset: 0; z-index: 40; display: flex; align-items: flex-end; justify-content: center; padding: 12px;` (or centered/bottom sheet matching `mockup-phone-files-open.html`, above `#head` and `#composer`, below `#aside-panel` at `z-index: 50`).
  - `.files-sheet-backdrop` covers the viewport (`position: fixed; inset: 0; background: rgba(0, 0, 0, .55);`).
  - `.files-sheet-dialog` is a flex column (`position: relative; z-index: 1; width: min(420px, calc(100vw - 24px)); max-height: min(75dvh, calc(100dvh - 48px)); background: var(--panel); border: 1px solid var(--line-2); border-radius: 14px; display: flex; flex-direction: column; overflow: hidden;`).
  - `.files-sheet-head` stays fixed at the top of the sheet (`flex: none`) with title `Files` and `#files-close` (`min-width: 44px; min-height: 44px`).
  - `#files-panel` is the scrollable body (`flex: 1 1 auto; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: 10px 14px 14px;`), visible immediately at any chat scroll position without scrolling back to the top.
  - Every `a` inside `#files-panel` keeps `min-height: 44px` on phone.
  - At `min-width: 900px`: `.files-sheet` is `display: none !important;`.
- **Interaction rules**:
  - Clicking `#files-toggle` toggles `setPanel(open)`. Opening calls `closeMenu()` (so the action menu closes) and `copyFresh()`, unhides `#files-sheet`, sets `filesToggle.setAttribute('aria-expanded', 'true')`, and moves focus into `#files-close` (or the sheet dialog).
  - Closing (`setPanel(false)`): clicking `#files-close`, clicking `.files-sheet-backdrop`, clicking `#files-toggle` while open, pressing `Escape` (returns focus to `#files-toggle`), clicking any link (`<a>`) inside `#files-panel`, or when all files/copy items disappear (`filesCount() === 0 && !phoneCopy`).
  - Closing does not reset chat scroll position.

### 5. Poll redraw & focus preservation (`viewer/pages/thread.js`)

- `menuOpen` is module-level state. Calling `setMenuOpen(open)` updates `menuOpen`, resets `archiveAsk = false; exportAsk = false;` when closing, and updates `#head-menu` (`.menu-open`) and `#head-menu-toggle` (`aria-expanded`) without losing focus.
- `renderHead()` preserves:
  - The persistent `#files-toggle` element (re-attached into `.head-phone-controls` on each `renderHead()` so its listener, `hidden`, `needs-you`, `aria-expanded`, and `aria-label` state survive intact).
  - Open menu state (`menuOpen` applies `.menu-open` to `#head-menu` and `aria-expanded` to `#head-menu-toggle`).
  - Focus: before clearing `headEl.textContent = ''`, record a stable `data-head-focus` key from `document.activeElement` if it is inside `headEl` (e.g. `menu-toggle`, `files-toggle`, `verification`, `terminal`, `agents`, `export`, `export-confirm`, `export-cancel`, `archive`, `archive-confirm`, `archive-cancel`); after rebuilding `#head`, restore focus to the matching element (or fallback to `#head-menu-toggle` when `menuOpen` is true and the previous control was replaced, e.g. `Export` → `Confirm`, or `Archive` → `Confirm archive`).
- `renderHead()` always reflects the current `menuOpen` state and restores focus, handling both poll redraws and explicit `renderHead()` calls (e.g. `setVerification`, `archiveAsk`, `exportAsk`).

### 6. Edge cases & boundaries

- **Special threads (assistant, project lead)**: No `#head-menu-toggle`, no `#files-toggle`, no `#files-sheet` (existing `body.assistant-thread` rules + `!special(t)` guard).
- **Archived threads**: `#head-menu-toggle` still appears on phones because `Verification` (disabled/locked) and `Agents` (and disabled `Export`) remain in `.head-actions`; `Open in terminal` and `Archive` are omitted as before.
- **Unopened stubs**: `stub` badge stays visible in the header; `Archive` confirmation inside the menu still omits the worktree warning (`!stubless`) as before.
- **Multi-repo threads**: `.mr-chips` stay visible in `.title-block`; `Export` inside the menu is disabled with `EXPORT_MULTI` title and `#export-reason` remains visible below `#pinned`.
- **Single-repo PR link**: Stays visible directly in `.title-block` / header badges on phones (not hidden in the menu).
- **No horizontal overflow**: At `390×844` (with long thread titles, long file paths in `#files-panel`, and open action menu), `document.documentElement.scrollWidth <= window.innerWidth`.
- **Non-goals**: No changes to `#app-nav`, `#composer`, `#pinned` folding behavior, server routes, or `docs/guide/` (the user guide does not document phone header button placement or inline Files expansion).

### 7. Files to touch

- `viewer/pages/thread.html` — remove `#head-files`, wrap `#files-panel` in `#files-sheet` overlay structure.
- `viewer/pages/thread.css` — compact phone `#head`, `.head-phone-controls`, `.head-menu-toggle` + `.menu-dot.amber`, floating `#head-menu.menu-open` popover at `< 900px`, `#files-sheet` scrollable overlay at `< 900px`, desktop `>= 900px` preservation.
- `viewer/pages/thread.js` — persistent `#files-toggle` inside `#head`, `#head-menu-toggle` + `menuOpen` state, Escape/outside-click/resize/mutual-exclusion handlers, focus restoration across `renderHead()`, `#files-sheet` open/close logic, plain `Files` label with `needs-you` class and accessible label.
- Existing browser tests updated for phone menu / phone Files sheet:
  - `viewer/test/app-ui.spec.js` (phone header height/compactness, menu open/close, sticky placement)
  - `viewer/test/app-threads.spec.js` (phone archive confirmation via menu if at phone viewport; desktop unchanged)
  - `viewer/test/app-verification-options.spec.js` (phone verification via menu if at phone viewport; desktop unchanged)
  - `viewer/test/app-handoff.spec.js` (phone export via menu; `#export-reason` below `#pinned` unchanged)
  - `viewer/test/app-files.spec.js` (phone `Files` button without count, scrollable overlay sheet visible when scrolled down, 44px touch targets, close button/backdrop/Escape/link-click)
  - `viewer/test/app-try.spec.js` (phone `Files` button `needs-you` class + `aria-label` instead of `#head-files` / `Files · Your copy needs you` text)
  - `viewer/test/app-multi-repo.spec.js` (phone export button checked after opening `#head-menu-toggle`)
- New dedicated Playwright spec `viewer/test/app-thread-header-menu.spec.js` covering:
  - Phone (`390×844`): compact header height vs actions hidden by default, opening/closing `#head-menu` (click toggle, outside click, Escape, nav link), non-default Verification amber dot, Verification change + Archive confirmation + Export confirmation staying open inside menu across 2s poll redraws without losing focus, `Files` button (no count) opening scrollable `#files-sheet` in viewport while scrolled far down in chat, mutual exclusion between action menu and Files sheet, special threads showing no menu button, no horizontal overflow.
  - Desktop (`1280×800`): inline buttons remain visible with no menu toggle; resizing from phone (`390×844`) with menu/sheet open to desktop (`1280×800`) closes both cleanly.
- `viewer/test/firefox-specs.js` — add `app-thread-header-menu.spec.js` (tests touch targets, scroll, overlay layout, and pixels in both Chromium and Firefox).

### 8. Validation commands

```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js \
  viewer/test/app-thread-header-menu.spec.js \
  viewer/test/app-ui.spec.js \
  viewer/test/app-files.spec.js \
  viewer/test/app-try.spec.js \
  viewer/test/app-handoff.spec.js \
  viewer/test/app-verification-options.spec.js \
  viewer/test/app-threads.spec.js \
  viewer/test/app-multi-repo.spec.js \
  viewer/test/app-assistant.spec.js \
  viewer/test/app-project-lead.spec.js
```

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** pending launch.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- 2026-12-01: Created `PLAN.md` from `MAP.md` and confirmed `IDEA.md`. No overlapping active threads found via `session leads`. Started designer (`design-1`) and posted Q1.
- 2026-12-01: Settled Q1 (phones/narrow screens only), Q2 (all 5 actions in menu + Files in header), Files label/scrollable overlay sheet, and Q3 (agreed v2 phone mockups + scrollable Files sheet). Stopped designer. Ran `session leads` before `ready-for-review` (no overlapping active threads). Set `status: ready-for-review`.
