---
slug: thread-header-menu
status: done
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
| 8 | On phones (`< 900px`), when "Your copy" needs attention, `#files-toggle` keeps the short `Files` label with `needs-you` amber styling, a small amber dot, `aria-label="Files · Your copy needs you"`, and `title="Your copy needs you"` instead of appending `· Your copy needs you` text inline; full status text stays inside the Files sheet. | Appending the full status text would break the compact single-row phone header at `320–390px`, while the amber dot + accessible label matches the approved Verification indicator pattern. | review-round-1 |

## Spec

```mermaid
flowchart TD
  A[User opens a thread on a narrow screen] --> B[Compact sticky header: Back, title, Files, menu button]
  B --> C{Which control is tapped?}
  C -- "Menu button" --> D[Close Files sheet if open]
  D --> E[Show floating action popover below header]
  E --> F{Action inside menu}
  F -- "Verification / Archive / Export" --> G[Keep menu open for save or inline confirmation]
  F -- "Open in terminal / Agents / Escape / outside tap" --> H[Close menu and clear pending confirmations]
  C -- "Files button" --> I{Aside panel open?}
  I -- "Yes" --> J[Keep aside active; do not open sheet]
  I -- "No" --> K[Close action menu and open scrollable Files modal sheet]
  K --> L[Trap focus and lock background scroll]
  L -- "Close, backdrop tap, Escape, or file link" --> M[Close sheet, restore focus and chat scroll position]
```

### Mockups

- `docs/plans/thread-header-menu/artifacts/mockup-phone-header-closed-v2.html` — Phone thread header (compact, menu closed, `Files` button without count, amber verification dot on menu button), `390×844`
- `docs/plans/thread-header-menu/artifacts/mockup-phone-header-menu-open-v2.html` — Phone thread header (floating action menu popover open over chat, showing `Open in terminal`, `Verification`, `Agents`, `Export`, and `Archive` with inline confirmation), `390×844`
- `docs/plans/thread-header-menu/artifacts/mockup-phone-files-open.html` — Phone `Files` scrollable overlay sheet opened from the sticky header over a mid-scroll chat, `390×844`

### 1. Viewport scope and desktop preservation

- **Desktop (`min-width: 900px`)**: Unchanged. Inline header action controls (`Open in terminal`, `Verification`, `Agents`, `Export`, `Archive`), inline export/archive confirmations, `.verify-error`, `stub` / `archived` badges, single-repo `Pull request #N` link, and the right-hand `#files` sidebar keep their exact current DOM placement, wrapping, and sticky header height. `#head-menu-toggle`, the phone popover styling, phone-only menu helpers/headings, `#files-toggle`, and `#files-sheet` are hidden on desktop (`display: none`).
- **Phones / narrow screens (`max-width: 899px`)**: Compact single-row sticky header with a floating action menu popover and a scrollable `Files` modal overlay sheet.
- **Resizing across `900px`**: When `wideScreen` (`matchMedia('(min-width: 900px)')`) changes, close both the phone action menu (`setMenuOpen(false)`) and the phone Files sheet (`setPanel(false)`), call `renderHead()` (so badges/PR link move between `.head-actions` on desktop and `.thread-title-line` on phone), and call `mountCopy()` (so "Your copy" moves cleanly between `#files` and `#files-panel`).

### 2. Compact phone header (`#head` at `max-width: 899px`)

- **Single-row phone flex layout (`max-width: 899px`)**:
  - `.thread-head` uses `flex-wrap: nowrap; align-items: center; gap: 8px; padding: 8px 12px;` (removing the old `.head-actions { display: contents; }` / `order` wrapping rules and `.title-block { flex: 1 1 55%; }`).
  - Left: Back link (`a.back`, `‹`, `aria-label="Back to threads"`, `flex: none`).
  - Middle (`.title-block`, `flex: 1 1 0; min-width: 0;`):
    - `.thread-title-line`: Thread `h1` (on phone, truncated to one line with `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`, matching `mockup-phone-header-closed-v2.html`, so long titles never wrap and inflate header height). `.thread-title-line` keeps `flex-wrap: wrap` so secondary chips (lead chip, `Package` badge, `Part of ...` chip with `max-width: 100%; overflow: hidden; text-overflow: ellipsis;`, and on phone `stub` badge, `archived` badge, and single-repo `Pull request #N` link) wrap neatly inside `.title-block` when multiple are present without pushing `.head-phone-controls` off-screen or causing horizontal overflow. On desktop (`wideScreen.matches`), `renderHead()` keeps `stub`, `archived`, and single-repo `Pull request #N` at the start of `.head-actions` and keeps `h1` wrapping unchanged.
    - `.meta`: Single swipeable mono line (`white-space: nowrap; overflow-x: auto; scrollbar-width: none;`) as today.
    - `.mr-chips`: Multi-repo chips when present, as today.
  - Right (`.head-phone-controls`, `flex: none; display: flex; align-items: center; gap: 6px;` at `max-width: 899px`; `display: none` at `min-width: 900px`; intentional accessibility sizing: `#files-toggle` and `#head-menu-toggle` use `44px` minimum touch targets rather than the mockup's `36–38px` button height, with compact padding so closed `#head` stays `<= 90px`):
    - **`Files` button (`#files-toggle`)**: Persistent `<button type="button" id="files-toggle" class="btn small" aria-controls="files-sheet" aria-expanded="false">` mounted inside `.head-phone-controls` (removing the old `#head-files` wrapper row below `#head` from `viewer/pages/thread.html`).
      - Hidden (`hidden = true`) when `filesCount() === 0 && !phoneCopy` (and always hidden on `special(t)` threads via existing CSS + `mountCopy()`).
      - Visible text is always `Files` (no count).
      - Minimum touch target height `44px` on phone (`min-height: 44px; white-space: nowrap;`).
      - When `phoneCopy && copyNeedsYou()` is true: toggles class `needs-you` (amber border/text + small amber dot `<span class="menu-dot amber" aria-hidden="true"></span>`) and sets `aria-label="Files · Your copy needs you"` and `title="Your copy needs you"`; otherwise removes the dot, clears `aria-label` (so accessible name is `Files`), and clears `title`.
    - **Action menu button (`#head-menu-toggle`)**: Rendered inside `.head-phone-controls` for ordinary threads (`!special(t)`) whenever `.head-actions` has at least one control. Not rendered on `special(t)` (assistant / project lead) threads.
      - Uses disclosure semantics (not ARIA menu): `class="btn small head-menu-toggle"`, `aria-controls="head-menu"`, `aria-expanded="true|false"`, no `aria-haspopup`, displaying `⋯` (`\u22ef`), minimum `44px × 44px` touch target on phone.
      - Non-default verification indicator: when `t.effective_verification === 'quick' || t.effective_verification === 'skip'`, renders `<span class="menu-dot amber" aria-hidden="true"></span>` on the button and sets `aria-label="Thread actions · Verification: Quick"` (or `Skip`) and matching `title`; otherwise `aria-label="Thread actions"` and `title="Thread actions"`.
- **Single-header height**: `#head` stays on a single row even at `320px` width (no wrapping of Back, title, Files, and menu toggle). Neither opening `#head-menu` nor opening `#files-sheet` changes `#head`'s `offsetHeight`, `--head-h`, or `#pinned`'s `top` offset, so chat scroll position never jumps.

### 3. Floating action menu popover (`#head-menu` at `max-width: 899px`)

- **Single DOM container, responsive presentation**:
  - `.head-actions` carries `id="head-menu"` (and `tabindex="-1"` so it can hold temporary focus during Verification saves) and holds the 5 thread action controls:
    1. `Open in terminal` (when `lead && !t.archived`)
    2. `Verification` (`.verify-menu-group` wrapping a phone-only `<label class="menu-only" for="verification">Verification</label>`, `#verification` select, and a phone-only `<div class="menu-helper menu-only">` displaying `select.title`, e.g. `Set for this thread` / `Inherited from the project's default` / lock reason)
    3. `Agents`
    4. `Export` (`.export-action` with inline export confirmation; when Export is disabled and a reason exists — `isMulti(t) ? EXPORT_MULTI : t.export?.reason` — also renders `<div class="export-menu-reason menu-only">` inline below the disabled Export button so touch users see why Export is disabled even while the popover covers `#export-reason`)
    5. `Archive` (when `!t.archived`; when `archiveAsk` is true, renders a phone-only `<div class="archive-title menu-only">Archive thread?</div>` above the existing confirmation note `Stops its sessions and removes the worktree.` when `!stubless` and the `Confirm archive` / `Cancel` buttons)
    6. `.verify-error` (`role="alert"`) when present.
  - At `min-width: 900px`: `.head-actions` renders inline in `#head` exactly as today, `.verify-menu-group` uses `display: contents`, and `.menu-only` elements are `display: none`.
  - At `max-width: 899px`:
    - When `menuOpen === false`: `.head-actions` is hidden (`display: none`).
    - When `menuOpen === true`: `.head-actions.menu-open` renders as a floating popover anchored below `#head-menu-toggle`, right-aligned (`position: absolute; top: calc(100% + 4px); right: 12px; z-index: 20;`), `width: min(300px, calc(100vw - 24px))`, `max-height: calc(100dvh - var(--nav-h) - var(--head-h) - 24px)`, `overflow-y: auto`, panel background, border, rounded corners, and shadow matching `mockup-phone-header-menu-open-v2.html`.
    - Controls inside the phone popover stack vertically as full-width rows with comfortable touch targets (`min-height: 44px`), and `#verification` fills the menu width cleanly without horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`).
- **Interaction rules**:
  - Clicking `#head-menu-toggle` toggles `setMenuOpen(!menuOpen)`. Opening closes the Files sheet (`setPanel(false)`).
  - **Outside-click detection**: the document click listener runs **only when `menuOpen && !wideScreen.matches`** (so desktop inline confirmations are never affected by outside clicks). It classifies clicks using `e.composedPath()` (checking whether `#head-menu` or `#head-menu-toggle` is in the original event path, not `contains(e.target)` after bubbling). Because `Export`, `Archive`, and `Cancel` rebuild `#head` and detach `e.target` during their click handlers, using `composedPath()` guarantees those clicks are recognized as inside `#head-menu` and never trigger an accidental close.
  - Clicking outside `#head-menu` and `#head-menu-toggle` while `menuOpen && !wideScreen.matches` calls `setMenuOpen(false)`.
  - Pressing `Escape` while `menuOpen` is true calls `setMenuOpen(false)` and returns focus to `#head-menu-toggle`.
  - Clicking a navigation link inside `#head-menu` (`Open in terminal`, `Agents`) calls `setMenuOpen(false)`.
  - Clicking `Export`, `Archive`, `Cancel`, or changing `#verification` keeps `menuOpen = true` so inline confirmations, optimistic Verification saving, and `.verify-error` remain visible in-place. If a Verification save fails on phone (`!wideScreen.matches`) after the user closed the menu, `setVerification()` reopens the menu (`setMenuOpen(true)`) so `.verify-error` (`role="alert"`) is visible.
  - Confirming `Archive` (`doArchive()` success) sets `menuOpen = false; archiveAsk = false; exportAsk = false; sigs.head = null; renderHead();` before `await poll()`, removing confirmation markup immediately on both phone and desktop without touching `mergedArchiveAsk`. Confirming `Export` download closes `menuOpen` (`setMenuOpen(false)`).
  - `#export-reason` remains in `.chat-wrap` below `#pinned` as before (so desktop and existing handoff/multi-repo assertions hold).

### 4. Scrollable phone Files overlay sheet (`#files-sheet` / `#files-panel` at `max-width: 899px`)

- **HTML structure (`viewer/pages/thread.html`)**:
  - Remove `#head-files` from `.col-main`.
  - Place `#files-sheet` as a direct child of `<body>` (sibling of `#app-nav` and `.shell`, like `.wc-asst-panel`, so background regions can be marked `inert` cleanly and `#files-sheet` avoids ancestor stacking contexts):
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
- **Overlay layout & scrolling (`max-width: 899px`, matching `mockup-phone-files-open.html`)**:
  - `.files-sheet:not([hidden])` is `position: fixed; inset: 0; z-index: 42;` — above `#head` (`9`), `#head-menu` (`20`), and `.wc-asst-float` (`40`, so the floating assistant launcher is covered by the backdrop and cannot open a second dialog over Files), and below `.wc-asst-shade` (`45`), `.wc-asst-panel` (`50`), and `#aside-panel` (`50`).
  - `.files-sheet-backdrop` is `position: fixed; inset: 0; background: #0008; overscroll-behavior: contain;`.
  - `.files-sheet-dialog` is `position: fixed; inset: 12px 8px 8px; z-index: 1; background: var(--bg); border: 1px solid var(--line-2); border-radius: 12px; box-shadow: 0 8px 40px #000a; display: flex; flex-direction: column; overflow: hidden;`.
  - `.files-sheet-head` stays fixed at the top of the sheet (`flex: none; display: flex; align-items: center; padding: 10px 16px; background: var(--panel); border-bottom: 1px solid var(--line);`) with `<h2>Files</h2>` and `#files-close` (`min-width: 44px; min-height: 44px;`).
  - `#files-panel` is the scrollable body (`flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; padding: 12px 16px 24px;`), visible immediately at any chat scroll position without scrolling back to the top.
  - **Background scroll lock**: while `#files-sheet` is open on phone, toggle `body.files-sheet-open` (setting `overflow: hidden;` on `html:has(body.files-sheet-open), body.files-sheet-open`) so scrolling to the end of `#files-panel` or swiping over `.files-sheet-backdrop` never moves the chat scroll position behind the sheet.
  - Every `a` inside `#files-panel` keeps `min-height: 44px` on phone.
  - At `min-width: 900px`: `.files-sheet` is `display: none !important;`.
- **Modal behavior, focus containment, and interaction rules**:
  - Because `#files-sheet` is a full-viewport modal above `#head`, `#files-toggle` and `#head-menu-toggle` are covered while it is open; users dismiss the sheet via `#files-close`, clicking `.files-sheet-backdrop`, pressing `Escape`, or clicking a link inside `#files-panel`.
  - **Aside mutual exclusion**: `setPanel(true)` returns without opening if `#aside-panel` is currently open (`!asidePanel.hidden` or `document.body.classList.contains('aside-open')`), preventing `#files-sheet` from marking an open `#aside-panel` (inside `.shell`) `inert` while the aside covers the sheet.
  - **Closed-to-open transition only**: `setPanel(open)` checks `const wasOpen = !filesSheet.hidden;` and exits if there is no state change (`open === wasOpen`, when `open` is true and `filesPanel.children.length > 0`). On closed→open only: call `setMenuOpen(false)`, unhide `#files-sheet`, add `body.files-sheet-open`, set `filesToggle.setAttribute('aria-expanded', 'true')`, mark `#app-nav`, `.shell`, and any `.wc-asst-float` element `inert = true`, move focus to `#files-close`, and call `copyFresh()`.
  - **Keyboard focus trap & live-redraw focus preservation**: while `#files-sheet` is open, `Tab` and `Shift+Tab` wrap within focusable elements inside `.files-sheet-dialog`. Before `fillFiles(filesPanel)` or `renderCopy()` replaces DOM nodes inside `#files-panel`, if `filesSheet.contains(document.activeElement)`, record a stable focus key (link `href` for file links, or a unique `data-copy-key` attribute on copy buttons combining action and saved commit `ref` where applicable, e.g. `delete:<ref>`) and restore focus to the matching control after rebuild — falling back to `#files-close` if that control disappeared.
  - **Escape precedence**: bind the `Escape` handler on `document` (so it works even if focus moved), handling `Escape` only when `!filesSheet.hidden` and no higher overlay (`.wc-asst-panel:not([hidden])`, `#aside-panel:not([hidden])`) is open, calling `ev.stopPropagation()` and `setPanel(false)`.
  - **Closing (`setPanel(false)`)**: clears `inert` on `#app-nav`, `.shell`, and `.wc-asst-float`, removes `body.files-sheet-open`, hides `#files-sheet`, sets `filesToggle.setAttribute('aria-expanded', 'false')`, and restores focus to `#files-toggle` whenever `!wideScreen.matches && !filesToggle.hidden` (including close button, backdrop click, Escape, and download links that stay on the page; when closed due to resize to desktop or empty files, focus is not left on hidden content). Closing preserves the chat's `window.scrollY`.
  - **`mountCopy()` reconciliation**: `mountCopy()` updates `#files-toggle`'s visibility, `needs-you` class/dot, and `aria-label`, and calls `setPanel(false)` only when `filesCount() === 0 && !phoneCopy`; it never calls `setPanel(true)`, never calls `copyFresh()`, and never moves focus when the sheet is already open.

### 5. Poll redraw, confirmation reset & focus preservation (`viewer/pages/thread.js`)

- **`setMenuOpen(open)`**: when `open === false` and `!menuOpen`, returns immediately (no-op, so desktop confirmations are never touched). Otherwise updates `menuOpen`, and when closing (`open === false`), resets `archiveAsk = false; exportAsk = false;`. If either confirmation flag was `true`, clears `sigs.head = null` and calls `renderHead()` immediately so stale Confirm buttons are removed from the DOM on every close path (toggle click, outside click, Escape, nav link, opening Files, resizing across `900px`). Otherwise updates `#head-menu` (`.menu-open`) and `#head-menu-toggle` (`aria-expanded`) in place without losing focus.
- **Persistent `#files-toggle`**: `renderHead()` re-attaches the persistent `#files-toggle` element into `.head-phone-controls` so its listener, `hidden`, `needs-you`, `aria-expanded`, and `aria-label` state survive redraws intact.
- **Surviving open `<select>` and Verification saves**:
  - **Defer background poll redraw while `#verification` is focused (pointer-safe flush)**: in `render()`, if `#head`'s signature changed while `document.activeElement && document.activeElement.id === 'verification'` and `!verifySaving`, set `headDirty = true` and skip rebuilding `#head` so a background poll never destroys an open native `<select>` picker. Track `pointerDownInHead` (`true` on `headEl` `pointerdown`, cleared after `window` `pointerup`/`pointercancel` on the next tick via `setTimeout(..., 0)`): on `#verification` `blur`, flush `headDirty` immediately only when `!pointerDownInHead`; if a pointer interaction inside `#head` caused the blur (e.g. clicking `Archive`, `Export`, or a nav link), wait until `pointerup`/`pointercancel`'s post-click tick to flush `headDirty` if still dirty, so the clicked control is never destroyed between `pointerdown` and `click`.
  - **Restore focus across `setVerification()`**: before `verifySaving = true`, record `verifyRefocus = (document.activeElement && document.activeElement.id === 'verification')`. On the `verifySaving = true` redraw (where `#verification` becomes disabled and unfocusable), move focus to the temporary visible target `#head-menu` (`tabindex="-1"`, visible both inline on desktop and when `menuOpen` on phone; fallback to `#head-menu-toggle` only if `!wideScreen.matches && !menuOpen`). When `setVerification()` finishes and re-enables `#verification`, restore focus to `#verification` **only if `verifyRefocus` is true, `!select.disabled`, and `document.activeElement` is still that temporary target** (then clear `verifyRefocus`). If the user moved focus anywhere else (inside or outside `#head`), focus is not stolen.
- **General focus restoration in `renderHead()`**: before clearing `headEl.textContent = ''`, record a stable `data-head-focus` key from `document.activeElement` if it is inside `headEl` (`head-menu`, `menu-toggle`, `files-toggle`, `verification`, `terminal`, `agents`, `export`, `export-confirm`, `export-cancel`, `archive`, `archive-confirm`, `archive-cancel`); after rebuilding `#head`, restore focus to the matching focusable element (or fallback to `#head-menu` / `#head-menu-toggle` when `menuOpen` is true and the previous control was replaced, e.g. `Export` → `Confirm`, or `Archive` → `Confirm archive`).

### 6. Edge cases & boundaries

- **Special threads (assistant, project lead)**: No `#head-menu-toggle`, no `#files-toggle`, no `#files-sheet` (existing `body.assistant-thread` rules + `!special(t)` guard).
- **Archived threads**: `#head-menu-toggle` still appears on phones because `Verification` (disabled/locked) and `Agents` (and disabled `Export`) remain in `.head-actions`; `Open in terminal` and `Archive` are omitted as before.
- **Unopened stubs**: `stub` badge stays visible in `.thread-title-line` on phones (and `.head-actions` on desktop); `Archive` confirmation inside the menu still omits the worktree warning (`!stubless`) as before.
- **Multi-repo threads**: `.mr-chips` stay visible in `.title-block`; `Export` inside the menu is disabled with `EXPORT_MULTI` title and inline `.export-menu-reason` on phone, while `#export-reason` remains visible below `#pinned`.
- **Single-repo PR link**: Stays visible directly in `.thread-title-line` on phones and in `.head-actions` on desktop.
- **No horizontal overflow**: At both `390×844` and `320×568` (with long thread titles, long file paths in `#files-panel`, and open action menu), `document.documentElement.scrollWidth <= window.innerWidth` and phone header controls stay on one horizontal row.
- **Non-goals**: No changes to `#app-nav`, `#composer`, `#pinned` folding behavior, or server routes.

### 7. Files to touch

- `viewer/pages/thread.html` — remove `#head-files`, place `#files-sheet` modal overlay structure as a direct child of `<body>` wrapping `#files-panel`.
- `viewer/pages/thread.css` — compact single-row phone `#head` (`flex-wrap: nowrap`, `.title-block { flex: 1 1 0; min-width: 0; }`), `.head-phone-controls`, `.head-menu-toggle` + `.menu-dot.amber`, floating `#head-menu.menu-open` popover and `.menu-only` helpers/headings at `< 900px`, `#files-sheet` modal overlay matching `mockup-phone-files-open.html` at `< 900px` (`z-index: 42`), desktop `>= 900px` preservation.
- `viewer/pages/thread.js` — desktop/phone placement of badges and PR link, persistent `#files-toggle` inside `#head`, `#head-menu-toggle` (disclosure ARIA) + `menuOpen` state, `composedPath()` outside-click, Escape/resize/mutual-exclusion handlers, immediate confirmation DOM reset on menu close, deferred poll redraw while `#verification` is focused, `verifyRefocus` across `setVerification()`, `#files-sheet` modal `inert`/focus-trap/Escape-precedence/closed-to-open-only `copyFresh()`, plain `Files` label with `needs-you` class/dot and accessible label.
- `docs/guide/threads.md`, `docs/guide/README.md` (if entries change), and affected `viewer/pages/thread.js` source line references across `docs/guide/` (including `docs/guide/handoffs.md` and `docs/guide/review-and-verification.md`) — note that on narrow screens thread actions (Archive, Verification, Agents, Export, Open in terminal) live in the header menu and Files opens as a sheet, and keep source citations accurate.
- Existing browser tests updated for phone menu / phone Files sheet:
  - `viewer/test/app-ui.spec.js` (phone header height/compactness, menu open/close, sticky placement)
  - `viewer/test/app-threads.spec.js` (phone archive confirmation via menu if at phone viewport; desktop unchanged)
  - `viewer/test/app-verification-options.spec.js` (phone verification via menu if at phone viewport; desktop unchanged)
  - `viewer/test/app-handoff.spec.js` (phone export via menu; `#export-reason` below `#pinned` unchanged)
  - `viewer/test/app-files.spec.js` (phone `Files` button without count, modal overlay sheet visible when scrolled down, close via `#files-close` / backdrop / Escape / link click instead of clicking covered toggle, 44px touch targets)
  - `viewer/test/app-files-followup.spec.js` (phone `Files` button selector updated from `/Files \(/` to count-free `Files`)
  - `viewer/test/app-pictures.spec.js` (phone `Files` button selector updated from `/^Files \(\d+\)$/` to count-free `Files`)
  - `viewer/test/app-try.spec.js` (phone `Files` button `needs-you` class + `aria-label` instead of `#head-files` / `Files · Your copy needs you` text)
  - `viewer/test/app-multi-repo.spec.js` (phone export button checked after opening `#head-menu-toggle`)
- New dedicated Playwright spec `viewer/test/app-thread-header-menu.spec.js` covering:
  - Phone (`390×844` and `320×568`): compact single-row header (`<= 90px` on ordinary single-repo thread including with a long title at `320×568`, controls stay on one row, no horizontal overflow), opening/closing `#head-menu` leaves `--head-h` and `#pinned` `top` unchanged, outside click / Escape / nav link close and reset confirmation markup immediately, non-default Verification amber dot, inline disabled Export reason inside menu, Archive confirmation and Verification change surviving an active `headSig`-mutating poll redraw (`ctx.patch`) without losing focus, clicking `Archive` directly from focused `#verification` after a `headSig`-mutating poll opens the confirmation cleanly (pointer-safe flush), `Files` button (no count) opening scrollable modal `#files-sheet` in viewport while scrolled far down in chat with `Tab` focus containment, background scroll lock (`window.scrollY` unchanged after scrolling sheet and closing), live redraw focus preservation, and close-path focus restoration to `#files-toggle`, mutual exclusion between action menu and Files sheet, special threads showing no menu button.
  - Desktop (`1280×800`): inline buttons, badges, and PR link remain in `.head-actions` unchanged with no menu toggle; clicking outside `#head` does not cancel an inline Archive confirmation; resizing from phone (`390×844`) with menu/sheet open to desktop (`1280×800`) closes both cleanly.
- `viewer/test/firefox-specs.js` — add `app-thread-header-menu.spec.js`, `app-files.spec.js`, `app-files-followup.spec.js`, and `app-try.spec.js` (all test touch targets, scroll, or overlay layout; `app-pictures.spec.js` is already listed).

### 8. Validation commands

```bash
npx --prefix viewer playwright test --config viewer/playwright.config.js \
  viewer/test/app-thread-header-menu.spec.js \
  viewer/test/app-ui.spec.js \
  viewer/test/app-files.spec.js \
  viewer/test/app-files-followup.spec.js \
  viewer/test/app-pictures.spec.js \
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
| Sub-second race where a background 2s poll changes `headSig` in the ~50ms window between `pointerdown`/`blur` on `#verification` and `click` on another header control. | Rare path (`realism.md`): requires a poll signature change to land inside the sub-second pointerdown-to-click window; normal deferred blur/pointerup flush handles the common case. | 3 |
| Sub-second race where a user backs out of an aside mid-creation-request and opens `#files-sheet` before the delayed aside response returns. | Rare path (`realism.md`): requires canceling an aside mid-request and opening Files in the exact sub-second window before the local response finishes. | 3 |
| Sub-second race where a user changes Verification, closes `#head-menu`, and opens `#files-sheet` or the assistant popup before a local `PUT /verification` failure returns. | Rare path (`realism.md`): requires three sequential actions inside the sub-second window of a failing local verification request. | 3 |
| At `320×568`, a single-repo package-member thread simultaneously displaying a live lead chip, `Part of …` chip, PR link (and optionally an `archived` badge) wraps to `93px`–`113px` instead of `<= 90px`. | Rare path (`realism.md`): requires the narrowest 320px viewport combined with a package-member thread carrying multiple simultaneous badges/chips; all chips, title, and PR link remain readable with zero horizontal overflow, and ordinary single-repo threads (including with live lead + PR link) stay `73px <= 90px`. | verification-4 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-01

**Lanes:** `claude / claude-opus-5-5` (intent); `gpt / gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 0:** n/a (first round — whole Spec in scope)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | §2 moves `stub`, `archived`, and single-repo PR link into `.title-block` at both widths, changing desktop layout against Decision 4. | upheld | Keep them in `.head-actions` when `wideScreen.matches` and place in `.thread-title-line` only on phone (`!wideScreen.matches`), re-rendering on `wideScreen` change (§1, §2). |
| intent | major | §4 Files sheet geometry (`min(420px, ...)`, `75dvh` bottom sheet) contradicts approved `mockup-phone-files-open.html` (`inset: 12px 8px 8px`, `#0008` backdrop). | upheld | Updated §4 to match `mockup-phone-files-open.html` geometry and backdrop exactly. |
| intent | major | `app-files.spec.js` tests touch targets and scroll but wasn't added to `viewer/test/firefox-specs.js`. | upheld | Added `app-files.spec.js` (and `app-files-followup.spec.js`) alongside `app-thread-header-menu.spec.js` in `firefox-specs.js` (§7). |
| intent | minor | Disabled Export reason in `#export-reason` is covered by the open phone menu, unlike `mockup-phone-header-menu-open-v2.html`. | upheld | Render inline `.export-menu-reason` (phone-only) beneath disabled Export inside `#head-menu` while keeping `#export-reason` intact (§3). |
| intent | minor | Replacing visible `· Your copy needs you` text on `#files-toggle` with amber dot + `aria-label` wasn't logged in Decision Log. | upheld | Logged Decision 8 (`review-round-1`) explaining the compact single-row phone indicator and `aria-label` while full status stays in the Files sheet. |
| intent | minor | Small details from `mockup-phone-header-menu-open-v2.html` (`Archive thread?` heading, Verification helper) weren't reconciled in §3. | upheld | Specified phone-only `.menu-only` Verification label/helper and `Archive thread?` heading in §3 (hidden on desktop). |
| mechanics | blocking | Full-viewport Files sheet backdrop covers `#head`, making `#files-toggle` and `#head-menu-toggle` unreachable while open; `app-files.spec.js` clicks covered toggle. | upheld | Specified modal dismissal via `#files-close`, backdrop, Escape, or link click (not covered toggle) and updated `app-files.spec.js` in §4 and §7. |
| mechanics | blocking | Focus restoration loses `#verification` across disabled saving state, poll redraw can destroy open native `<select>`, and test must mutate `headSig`. | upheld | Added `verifyRefocus` across `setVerification()`, deferred background `renderHead()` while `#verification` has focus (`headDirty` flushed on blur), and required `ctx.patch` `headSig` mutation in test (§5, §7). |
| mechanics | major | Outside-click handler checking DOM containment during bubbling treats detached `Export`/`Archive`/`Cancel` targets as outside clicks. | upheld | Specified `e.composedPath()` classification against `#head-menu` and `#head-menu-toggle` (§3). |
| mechanics | major | Desktop preservation conflicts with moving `stub`/`archived`/PR link into `.title-block` at both widths (same root as intent finding 1). | upheld | Resolved with intent finding 1: desktop keeps them in `.head-actions`, phone places them in `.thread-title-line` (§1, §2). |
| mechanics | major | Modal Files sheet lacked keyboard focus trap, background `inert`, close-path focus restoration, `z-index` separation from `.wc-asst-float` (`40`), and Escape precedence. | upheld | Moved `#files-sheet` to direct child of `<body>` at `z-index: 42`, added `inert` on `#app-nav`/`.shell`/`.wc-asst-float`, `Tab` trap, Escape precedence, and close-path focus restoration (§4). |
| mechanics | major | `mountCopy()` calls `setPanel(true)` when already open, which would steal focus and loop `copyFresh()`. | upheld | Separated closed-to-open transition side effects in `setPanel()` from `mountCopy()` reconciliation (§4). |
| mechanics | major | Closing menu must clear confirmation DOM immediately across all close paths, and `doArchive()` must preserve desktop/merged-card behavior. | upheld | `setMenuOpen(false)` clears `archiveAsk`/`exportAsk` and immediately re-renders `#head` if either was set; `doArchive()` resets `menuOpen` without touching `mergedArchiveAsk` (§3, §5). |
| mechanics | major | `app-files-followup.spec.js` and `app-pictures.spec.js` still click by `/Files \(/` and were missing from §7/§8; `app-files-followup.spec.js` needs Firefox coverage. | upheld | Added both specs to §7 and §8 and added `app-files-followup.spec.js` to `firefox-specs.js` (§7, §8). |
| mechanics | minor | Compactness check lacked measurable baseline and `flex: 1 1 55%` wraps at `320px`. | upheld | Specified `flex-wrap: nowrap` + `.title-block { flex: 1 1 0; min-width: 0; }` on phone and added `320×568` row check, `<= 90px` height check, and `--head-h`/`#pinned` stability checks (§2, §7). |
| mechanics | minor | `aria-haspopup="true"` announces an ARIA menu instead of a disclosure. | upheld | Removed `aria-haspopup="true"`, keeping `aria-expanded` and `aria-controls` (§2). |
| mechanics | minor | Blanket exclusion of `docs/guide/` conflicts with `CONTRIBUTING.md:41-43`. | upheld | Removed exclusion from §6 and added `docs/guide/threads.md` (and `index.json` if needed) to §7. |

### Round 2 — 2026-12-01

**Lanes:** `claude / claude-opus-5-5` (intent); `gpt / gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 1:**
- §1 & §2: Keep `stub`/`archived` badges and single-repo PR link in `.head-actions` on desktop (`wideScreen.matches`) and place them in `.thread-title-line` on phone (`!wideScreen.matches`); re-render on `wideScreen` change.
- §2: Single-row phone flex sizing (`flex-wrap: nowrap`, `.title-block { flex: 1 1 0; min-width: 0; }`) for `320px+` without wrapping; removed `aria-haspopup="true"` in favor of disclosure ARIA; logged Decision 8 for `#files-toggle` amber dot + `aria-label`.
- §3: Added phone-only `.menu-only` Verification label/helper, inline disabled Export reason, and `Archive thread?` heading; specified `e.composedPath()` outside-click detection; scoped `doArchive()` menu reset.
- §4: Matched `mockup-phone-files-open.html` geometry (`inset: 12px 8px 8px`, `#0008` backdrop), moved `#files-sheet` to direct child of `<body>` at `z-index: 42`, added `inert` + `Tab` focus trap + Escape precedence + close-path focus restoration, removed covered-toggle close path, and separated closed-to-open side effects from `mountCopy()`.
- §5: Immediate confirmation DOM reset in `setMenuOpen(false)`, deferred poll `renderHead()` while `#verification` has focus (`headDirty` flushed on blur), and `verifyRefocus` across `setVerification()`.
- §6, §7, §8: Added `docs/guide/threads.md`, `app-files-followup.spec.js`, `app-pictures.spec.js`, `firefox-specs.js` entries (`app-files.spec.js`, `app-files-followup.spec.js`, `app-thread-header-menu.spec.js`), `320×568` + `<= 90px` + `--head-h` stability + `ctx.patch` `headSig`-mutation test assertions.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | §3 outside-click rule wasn't limited to `menuOpen && !wideScreen.matches`, so clicking outside on desktop would cancel inline Archive/Export confirmations. | upheld | Guarded outside-click with `menuOpen && !wideScreen.matches`, made `setMenuOpen(false)` a no-op when `!menuOpen`, and added desktop outside-click check (§3, §5, §7). |
| intent | minor | On phones, a failed Verification save after closing the menu hides `.verify-error` inside the closed `#head-menu`. | upheld | Reopen `#head-menu` (`setMenuOpen(true)`) when `setVerification()` fails on phone so `.verify-error` is visible (§3). |
| mechanics | major | Flushing `headDirty` synchronously on `#verification` `blur` can destroy the next clicked control between `pointerdown` and `click`. | upheld | Track `pointerDownInHead` and defer `headDirty` flush until `pointerup`/`pointercancel`'s post-click tick when blur came from a pointer interaction inside `#head`, and added test (§5, §7). |
| mechanics | major | `fillFiles(filesPanel)` and `renderCopy()` replace focused links/buttons inside `#files-sheet`, dropping focus to `body` and breaking sheet-scoped Escape. | upheld | Bound Files `Escape` on `document` and preserved focus by stable key across `fillFiles`/`renderCopy` with `#files-close` fallback (§4). |
| mechanics | major | Opening `#files-sheet` while phone `#aside-panel` is open marks `.shell` (including `#aside-panel`) `inert` while the aside covers the sheet. | upheld | Guarded `setPanel(true)` to no-op while `#aside-panel` is open (§4). |
| mechanics | minor | `setVerification()` fallback `#head-menu-toggle` is hidden on desktop, and checking only focus outside `#head` still steals focus from another header control. | upheld | Always use visible `#head-menu` (`tabindex="-1"`) as temporary target and restore `#verification` focus only while that temporary target still owns `document.activeElement` (§5). |
| mechanics | minor | Scope confirmation cleanup to phone menu dismissal and clear confirmation DOM before polling finishes in `doArchive()`. | upheld | Combined with intent finding 1; `doArchive()` sets `menuOpen = false; archiveAsk = false; sigs.head = null; renderHead();` before `await poll()` (§3, §5). |
| mechanics | minor | Files sheet lacked scroll containment, allowing touch/wheel overscroll to move chat behind it. | upheld | Added `overscroll-behavior: contain` and `body.files-sheet-open` overflow lock, plus `window.scrollY` assertion in test (§4, §7). |
| mechanics | minor | Long thread title on phone (`320px`) can wrap and exceed `90px` header target. | upheld | Single-line ellipsis truncation on phone `.thread-head h1` matching mockup, tested at `320×568` with long title (§2, §7). |
| mechanics | minor | `app-try.spec.js` checks horizontal scroll containment inside `#files-panel` and needs Firefox coverage. | upheld | Added `app-try.spec.js` to `viewer/test/firefox-specs.js` (§7). |
| mechanics | minor | Guide index is `docs/guide/README.md` (not `index.json`), and shifted `thread.js` line references also exist in `handoffs.md` and `review-and-verification.md`. | upheld | Updated §7 to name `docs/guide/README.md`, `docs/guide/threads.md`, and shifted `thread.js` references across `docs/guide/`. |

### Round 3 — 2026-12-01

**Lanes:** `claude / claude-opus-5-5` (intent); `gpt / gpt-6.2-sol` (mechanics); cross-family: yes.

**Changed since Round 2:**
- §2: Single-line ellipsis truncation on phone `.thread-head h1` matching mockup (`320px` long-title height check).
- §3 & §5: Guarded outside-click listener to `menuOpen && !wideScreen.matches` and made `setMenuOpen(false)` a no-op when `!menuOpen`; reopen phone menu on Verification save failure; `doArchive()` re-renders immediately before `await poll()`.
- §4: Guarded `setPanel(true)` while `#aside-panel` is open; bound Files `Escape` on `document` and preserved focus across `fillFiles`/`renderCopy` live redraws; added `overscroll-behavior: contain` + `body.files-sheet-open` scroll lock.
- §5: Pointer-safe `headDirty` flush (`pointerDownInHead`) on `#verification` blur; `setVerification()` uses visible `#head-menu` (`tabindex="-1"`) and restores focus only if the temporary target still owns focus.
- §7: Added `app-try.spec.js` to `firefox-specs.js`, updated guide scope (`docs/guide/README.md` + shifted `thread.js` refs in `handoffs.md`/`review-and-verification.md`), and added tests for desktop outside-click, pointer-safe Verification→Archive click, long-title `320×568` height, and Files scroll lock.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | `.thread-title-line` wrapping rule when PR link / `Part of ...` / `stub` / `archived` badges appear on `320–390px` wasn't spelled out. | downgraded | Worst outcome is secondary badges wrapping cleanly inside `.title-block` without horizontal overflow (existing `flex-wrap: wrap` in `thread.css:11`); clarified in §2 that `h1` truncates to one line while secondary chips wrap neatly and `Part of ...` truncates with ellipsis. |
| intent | minor | 44px touch targets on `#files-toggle` and `#head-menu-toggle` are taller than the mockup's 36–38px buttons. | upheld | Noted in §2 as an intentional accessibility sizing difference while keeping closed `#head <= 90px`. |
| mechanics | major | Sub-second race where a poll lands between `blur` and `click` on another header control, or `pointerup` flushes while `#verification` stays focused. | accepted-risk | Rare path (`realism.md`): sub-second poll-between-blur-and-click race recorded in Accepted Risks. |
| mechanics | major | Files focus restoration using button text `"Delete"` can move focus to the first saved commit's Delete button when multiple saved commits exist. | downgraded | Worst outcome is focus landing on the first Delete button rather than the second during a live refresh (no work lost); tightened §4 to use unique `data-copy-key` (action + saved `ref`). |
| mechanics | major | Backing out of an aside mid-creation-request and opening Files before the delayed aside response returns can reopen the aside inside the inert shell. | accepted-risk | Rare path (`realism.md`): sub-second race between two user actions and an in-flight request; recorded in Accepted Risks. |
| mechanics | major | Failed Verification save reopening `#head-menu` after user closed menu and opened Files or assistant popup in the same sub-second window. | accepted-risk | Rare path (`realism.md`): three actions in a sub-second local request window; recorded in Accepted Risks. |
| mechanics | major | Confirming Archive while Export confirmation is also open simultaneously leaves `exportAsk` set if the menu is reopened on the archived thread. | downgraded | Requires opening both confirmations simultaneously and worst outcome is a no-op prompt on an archived thread; fixed in §3 so `doArchive()` also clears `exportAsk = false`. |
| mechanics | minor | `#head-menu` needs a `data-head-focus="head-menu"` key so a poll redraw during `verifySaving` preserves focus on `#head-menu`. | upheld | Added `head-menu` to the `data-head-focus` list in §5. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | Compact phone header, floating `#head-menu` popover, and `#files-sheet` modal overlay (`tricky`) | `viewer/pages/thread.html`, `viewer/pages/thread.css`, `viewer/pages/thread.js` | standard (`claude-sonnet-5-5`) | `wc-a5a94c94455a-worker` | `node --check viewer/pages/thread.js` + `app-assistant.spec.js` + `app-project-lead.spec.js` + 3 mockup screenshots | done |
| T2 | Update existing Playwright specs and `viewer/test/firefox-specs.js` for phone menu & Files sheet | `viewer/test/app-ui.spec.js`, `app-threads.spec.js`, `app-verification-options.spec.js`, `app-handoff.spec.js`, `app-files.spec.js`, `app-files-followup.spec.js`, `app-pictures.spec.js`, `app-try.spec.js`, `app-multi-repo.spec.js`, `firefox-specs.js` | standard (`gpt-6.1-terra`) | `wc-a5a94c94455a-worker-2` | Spec §8 existing specs in Playwright (Chromium + Firefox) | done |
| T3 | Add dedicated `viewer/test/app-thread-header-menu.spec.js` covering all phone & desktop Spec §7 checks | `viewer/test/app-thread-header-menu.spec.js` | standard (`gpt-6.1-terra`) | `wc-a5a94c94455a-worker-5` | `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js` | done |
| T4 | Update `docs/guide/threads.md` (and `README.md` if needed) + script-driven `Source:` line remap across `docs/guide/` | `docs/guide/` | standard (`gpt-6.1-terra`) | `wc-a5a94c94455a-worker-4` | Script verification of all `viewer/pages/thread.*:<line>` citations in `docs/guide/` | done |
| T5 | Sync `sigs.head` in `renderHead()` and defer poll redraw during `pointerDownInHead` (Firefox outside-click fix) | `viewer/pages/thread.js` | light (`gpt-6-luna`) | `wc-a5a94c94455a-worker-6` | `node --check viewer/pages/thread.js` + `app-thread-header-menu.spec.js` (Chromium + Firefox) | done |

## Log

- 2026-12-01: Created `PLAN.md` from `MAP.md` and confirmed `IDEA.md`. No overlapping active threads found via `session leads`. Started designer (`design-1`) and posted Q1.
- 2026-12-01: Settled Q1 (phones/narrow screens only), Q2 (all 5 actions in menu + Files in header), Files label/scrollable overlay sheet, and Q3 (agreed v2 phone mockups + scrollable Files sheet). Stopped designer. Ran `session leads` before `ready-for-review` (no overlapping active threads). Set `status: ready-for-review`.
- 2026-12-01: Triaged Round 1 review (intent + mechanics, 17 upheld findings) and updated Spec, Decision Log (Decision 8), and Review Rounds for Round 2.
- 2026-12-01: Triaged Round 2 review (intent + mechanics, 11 upheld findings) and updated Spec and Review Rounds for Round 3.
- 2026-12-01: Triaged Round 3 review (clean: 0 upheld blocking/major; 3 rare-path Accepted Risks, 3 downgraded+fixed, 2 minor fixed), added Spec Mermaid diagram, and set `status: approved`.
- 2026-12-01 — Choice: T1, scroll lock (`viewer/pages/thread.css`): `body.files-sheet-open` uses `overflow: clip` (with `html:has(body.files-sheet-open) { overflow: hidden; }`) instead of `body { overflow: hidden }` so sticky `#head` and `#pinned` do not unstick while `#files-sheet` is open.
- 2026-12-01 — Choice: T1, menu nav links (`viewer/pages/thread.js`): close menu on next tick (`setTimeout(..., 0)`) so redrawing during click does not cancel navigation when a confirmation is pending.
- 2026-12-01 — Choice: T1, Verification blur (`viewer/pages/thread.js`): flush deferred `headDirty` on next tick (`setTimeout(flushHead, 0)`) so keyboard focus reaches the next control first.
- 2026-12-01 — Choice: T1, Export confirm (`viewer/pages/thread.js`): failed export also closes the phone menu and redraws immediately so the error banner is visible.
- 2026-12-01 — Choice: T1, menu links & dividers (`viewer/pages/thread.css`, `viewer/pages/thread.js`): CSS `↗` indicator hidden from accessible name; dividers placed above Verification and Archive as in the mockup.
- 2026-12-01 — Choice: T1, phone header & Files sheet styling (`viewer/pages/thread.css`): `6em` flex basis on phone `h1` to keep lead chip inline, `28px` back link width on phone, `44px` Your copy buttons, sans font for file names, row dividers.
- 2026-12-01 — T1 accepted (band: self): merged `wc-a5a94c94455a-w1`, posted 3 mockup-comparison screenshots, re-verified `node --check` and 24/24 `app-assistant.spec.js` + `app-project-lead.spec.js` passing; dispatched T2, T3, T4 in parallel.
- 2026-12-01 — Choice: T4, terminology (`docs/guide/asides-diagrams-mockups.md`): updated "phone panel" to "phone Files sheet" to match the new sheet control.
- 2026-12-01 — Choice: T4, stale citations (`docs/guide/*.md`): replaced previously stale references with exact supporting source statements found during verification.
- 2026-12-01 — T4 accepted (band: scout): merged `wc-a5a94c94455a-w4`, independently verified every `viewer/pages/thread.*:<line>` citation across `docs/guide/`.
- 2026-12-01 — T3 attempt 1 (`wc-a5a94c94455a-worker-3`) stopped after hitting fails-twice guardrail on 1/14 test (locator `.first()` shifted after adding a newer file); sharpened brief and started fresh attempt 2 (`wc-a5a94c94455a-worker-5`).
- 2026-12-01 — Choice: T3, test fixtures (`viewer/test/app-thread-header-menu.spec.js`): intercepted chat responses via `page.route` (with `unrouteAll` in `afterEach`) for special-thread, Export, and PR metadata, and prevented Agents navigation to observe immediate DOM cleanup.
- 2026-12-01 — Choice: T3, scroll baseline (`viewer/test/app-thread-header-menu.spec.js`): seeded 80-item transcript and measured `scrollY` after live file redraw so adding a chat card does not confound the sheet scroll-lock assertion.
- 2026-12-01 — T3 accepted (band: scout): merged `wc-a5a94c94455a-w5`, independently re-verified 20/20 Chromium tests passing in `viewer/test/app-thread-header-menu.spec.js`.
- 2026-12-01 — Choice: T2, touch-target measurement (`viewer/test/app-files.spec.js`): rounded measured link height with `Math.round` to handle Firefox subpixel geometry (`43.99998474121094px`) while retaining the 44px check.
- 2026-12-01 — Choice: T2, scroll fixture (`viewer/test/app-files.spec.js`): seeded a 60-message transcript to open the Files overlay after real page scrolling.
- 2026-12-01 — Choice: T2, export flow (`viewer/test/app-handoff.spec.js`): reopened `#head-menu` after confirmation on phone to inspect the updated export control state.
- 2026-12-01 — T2 accepted (band: scout): merged `wc-a5a94c94455a-w2`, independently re-verified 374 passed / 4 skipped / 0 failed across all 9 updated specs in Chromium and Firefox.
- 2026-12-01 — T5 accepted (band: scout): merged `wc-a5a94c94455a-w6`, independently re-verified `node --check viewer/pages/thread.js`, 40/40 Chromium + Firefox tests passing in `viewer/test/app-thread-header-menu.spec.js`, and 0 shifted `docs/guide/` citations (max cited `thread.js` line is 1770).
- 2026-12-01 — Choice: R2-2, `viewer/test/app-thread-header-menu.spec.js`: Added separate tests for the three new header and error scenarios, preserving existing tests.
- 2026-12-01 — Choice: R2-2, `viewer/test/app-thread-header-menu.spec.js`: Used the existing chat response override for the PR URL and marked the seeded session live for the lead chip.
- 2026-12-01 — Choice: R2-2, `viewer/test/app-thread-header-menu.spec.js`: Positioned the focused file link two pixels above the panel bottom and asserted its initial position before redraw.
- 2026-12-01 — R2-2 accepted (band: scout): merged `wc-a5a94c94455a-w12` (`407c15c88`), independently re-verified 52/52 Chromium + Firefox tests passing in `viewer/test/app-thread-header-menu.spec.js`.
- 2026-12-01 — Choice: R3-1, `viewer/pages/thread.css`: Kept the brief's padding values (`6px 10px`) and did not add a Package-only override for the 93px case.
- 2026-12-01 — Choice: R3-1, `viewer/pages/thread.css`: Kept `h1` at line 264's flex rule unchanged, since the required widths were met.
- 2026-12-01 — R3-1 accepted (band: scout): merged `wc-a5a94c94455a-w13` (`0e3307027`), verified `node --check viewer/pages/thread.js` and 92 passed / 4 skipped + Chromium/Firefox probes.
- 2026-12-01 — R3-2 accepted (band: scout): merged `wc-a5a94c94455a-w14` (`8bdb892d4`), independently re-verified 56/56 Chromium + Firefox tests passing in `viewer/test/app-thread-header-menu.spec.js`.
- 2026-12-01 — Choice: R4-1, `viewer/test/app-spot-comment.spec.js`: scroll `.spot-layer`'s bottom edge 8px clear of sticky `.spot-box` rather than a fixed offset, and assert `document.elementFromPoint` hits `.spot-layer` before clicking; left `thread.css` unchanged because `.spot-box` already covered the mockup on merge-base `69dc43d49`.
- 2026-12-01 — Choice: R4-1, `viewer/test/app-spot-comment.spec.js`: reported pre-existing upper-clamp coverage gap (clicks arrive at whole pixels in Chromium and Firefox) without adding an out-of-scope tap case.
- 2026-12-01 — R4-1 accepted (band: scout): merged `wc-a5a94c94455a-w15` (`2e834036b`), independently re-verified 104/104 Chromium + Firefox tests passing in `viewer/test/app-spot-comment.spec.js` + `viewer/test/app-thread-header-menu.spec.js`.
- 2026-12-01: Sub-lead completed build and full verification (`7ffef6cf4`); stopped sub-lead and set `status: done`.
