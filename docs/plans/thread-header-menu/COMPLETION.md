---
slug: thread-header-menu
date: 2026-12-01
implemented-by: standard (claude-sonnet-5-5), standard (gpt-6.1-terra), light (gpt-6-luna)
verified-by: [claude-opus-5-5, gpt-6.2-sol]
---

# Completion Report — Less cramped thread header

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Desktop (`>= 900px`) unchanged: inline actions, confirmations, `.verify-error`, `stub`/`archived` badges, single-repo PR link, `#files` sidebar; phone-only controls & `#files-sheet` hidden | this run | `viewer/pages/thread.css:21`, `viewer/pages/thread.css:256`, `viewer/pages/thread.js:433-437` | `app-thread-header-menu.spec.js` (desktop inline + outside click), `app-ui.spec.js`, `app-files.spec.js`, `app-verification-options.spec.js`, `app-threads.spec.js` |
| §1 Resizing across `900px` closes phone menu & Files sheet, re-renders `#head`, and calls `mountCopy()` | this run | `viewer/pages/thread.js:618-623` | `app-thread-header-menu.spec.js` (resize menu & files) |
| §2 Compact single-row phone header (`< 900px`): `flex-wrap: nowrap`, `.title-block { flex: 1 1 0; min-width: 0; }`, single-line truncated `h1`, secondary chips & phone badges/PR link wrapping inside `.thread-title-line`, `<= 90px` height at `390×844` and `320×568`, no horizontal overflow, stable `--head-h` / `#pinned` | this run | `viewer/pages/thread.css:258-277`, `viewer/pages/thread.js:426-437`, `viewer/pages/thread.js:485` | `app-thread-header-menu.spec.js` (`390px`, `320px`, stable offsets), `app-ui.spec.js`, `app-verification-options.spec.js` |
| §2 Persistent `#files-toggle` inside `.head-phone-controls`: count-free `Files` label, `44px` touch target, hidden when empty or special, `needs-you` class + amber dot + `aria-label="Files · Your copy needs you"` + `title` when copy needs attention | this run | `viewer/pages/thread.js:126-129`, `viewer/pages/thread.js:426-428`, `viewer/pages/thread.js:600-617`, `viewer/pages/thread.css:271-277` | `app-files.spec.js`, `app-files-followup.spec.js`, `app-pictures.spec.js`, `app-try.spec.js`, `app-thread-header-menu.spec.js` |
| §2 `#head-menu-toggle` disclosure button (`aria-controls="head-menu"`, `aria-expanded`, no `aria-haspopup`, `44×44px`, omitted on special threads) with amber dot + accessible label when Verification is `quick` or `skip` | this run | `viewer/pages/thread.js:373-384`, `viewer/pages/thread.js:485`, `viewer/pages/thread.css:274-277` | `app-thread-header-menu.spec.js` (quick/skip indicators, special threads), `app-assistant.spec.js`, `app-project-lead.spec.js` |
| §3 Floating action menu popover (`#head-menu.menu-open`) with all 5 action rows, `.menu-only` Verification label & helper, inline `.export-menu-reason`, `Archive thread?` heading, `44px` touch targets, right-aligned below header (`z-index: 20`), `#export-reason` retained below `#pinned` | this run | `viewer/pages/thread.js:430-486`, `viewer/pages/thread.css:279-309` | `app-thread-header-menu.spec.js`, `app-handoff.spec.js`, `app-multi-repo.spec.js`, `app-threads.spec.js`, `app-verification-options.spec.js` |
| §3 Menu interactions: `composedPath()` outside click (guarded to `menuOpen && !wideScreen.matches`), Escape closes and focuses `#head-menu-toggle`, nav links close menu, Export/Archive/Verification keep menu open, failed phone Verification save reopens menu, `doArchive()` clears `menuOpen`/`archiveAsk`/`exportAsk` and re-renders before `poll()` without touching `mergedArchiveAsk` | this run | `viewer/pages/thread.js:322`, `viewer/pages/thread.js:342-353`, `viewer/pages/thread.js:364-370`, `viewer/pages/thread.js:455`, `viewer/pages/thread.js:880`, `viewer/pages/thread.js:883-886` | `app-thread-header-menu.spec.js`, `app-handoff.spec.js`, `app-threads.spec.js` |
| §4 Scrollable phone Files modal sheet (`#files-sheet` direct child of `<body>`, `z-index: 42`, `inset: 12px 8px 8px`, `#0008` backdrop, sticky `.files-sheet-head` with `#files-close`, scrollable `#files-panel`, `44px` links, background scroll lock) | this run | `viewer/pages/thread.html:72-81`, `viewer/pages/thread.css:311-336` | `app-files.spec.js`, `app-thread-header-menu.spec.js`, `app-try.spec.js` |
| §4 Files sheet modal behavior: aside mutual exclusion, closed→open-only `copyFresh()` + `inert` on `#app-nav`/`.shell`/`.wc-asst-float`, `Tab`/`Shift+Tab` focus trap, `document` Escape precedence over overlays, live-redraw focus preservation (`keepSheetFocus` + `data-copy-key`), close-path focus restoration to `#files-toggle`, `mountCopy()` reconciliation | this run | `viewer/pages/thread.js:600-617`, `viewer/pages/thread.js:647-711`, `viewer/pages/thread.js:827-881` | `app-thread-header-menu.spec.js`, `app-files.spec.js`, `app-try.spec.js` |
| §5 Poll redraw, confirmation reset & focus preservation: `setMenuOpen(false)` immediate DOM reset, `headSignature()` synced on direct `renderHead()`, deferred `headDirty` redraw while `#verification` is focused or `pointerDownInHead` is true, `verifyRefocus` across `setVerification()` via `#head-menu` (`tabindex="-1"`), general `data-head-focus` restoration in `renderHead()` | this run | `viewer/pages/thread.js:79-81`, `viewer/pages/thread.js:291-327`, `viewer/pages/thread.js:337-362`, `viewer/pages/thread.js:389-391`, `viewer/pages/thread.js:487-488`, `viewer/pages/thread.js:2036-2061` | `app-thread-header-menu.spec.js` (40/40 Chromium + Firefox), `app-verification-options.spec.js` |
| §6 Edge cases: special threads (assistant, project lead), archived threads, unopened stubs, multi-repo threads, single-repo PR link, no horizontal overflow at `390×844` and `320×568` | this run | `viewer/pages/thread.css:556`, `viewer/pages/thread.js:433-485`, `viewer/pages/thread.js:607` | `app-assistant.spec.js`, `app-project-lead.spec.js`, `app-multi-repo.spec.js`, `app-thread-header-menu.spec.js` |
| §7 Docs & guide: `docs/guide/threads.md`, `docs/guide/asides-diagrams-mockups.md`, and script-remapped `viewer/pages/thread.*` `Source:` line citations across `docs/guide/` | this run | `docs/guide/threads.md`, `docs/guide/asides-diagrams-mockups.md`, `docs/guide/agents-and-models.md`, `docs/guide/handoffs.md`, `docs/guide/plan-modes.md`, `docs/guide/review-and-verification.md`, `docs/guide/stubs.md` | Python citation verification script (all 29 `viewer/pages/thread.*` citations verified against `HEAD`; max `thread.js` line `1770`, unaffected by T5 edits after line `2033`) |
| §7 Tests & Firefox list: updated 9 existing Playwright specs, added `viewer/test/app-thread-header-menu.spec.js`, added `app-thread-header-menu.spec.js`, `app-files.spec.js`, `app-files-followup.spec.js`, `app-try.spec.js` to `viewer/test/firefox-specs.js` | this run | `viewer/test/app-thread-header-menu.spec.js`, `viewer/test/firefox-specs.js`, and 9 updated specs | Spec §8 Playwright suites (Chromium + Firefox) |

## Deviations from plan

- **Scroll lock (`viewer/pages/thread.css:335-336`):** Spec §4 specified `overflow: hidden` on both `html:has(body.files-sheet-open)` and `body.files-sheet-open`. Using `overflow: hidden` on `body` turned `body` into a scroll container, which unstuck `position: sticky` `#head` and `#pinned` while the Files sheet was open. Implementation uses `html:has(body.files-sheet-open) { overflow: hidden; }` and `body.files-sheet-open { overflow: clip; }`, which locks background scrolling while keeping sticky elements anchored.
- **Minor visual polish & interaction choices (logged in `PLAN.md`):** Phone header is 61px vs mockup 70px (`8px 12px` padding per Spec §2, 44px touch targets); Verification select retains existing `Verification: Quick` option wording; Files sheet retains app section titles ("Project documents", "Sent to you") and Download links; menu nav links close on next tick (`setTimeout(..., 0)`) so click navigation is not cancelled when a confirmation is pending; failed Export also closes the phone menu so the error banner is visible; `renderHead()` syncs `sigs.head = headSignature()` and `render()` defers poll redraws while `pointerDownInHead` is true so Firefox does not cancel outside clicks when a poll lands mid-click.

## Routers

None — this change moved no ownership and no router (`AGENTS.md`, `viewer/AGENTS.md`) named a file it moved or changed ownership of.

## Validation evidence

### Syntax check (`node --check viewer/pages/thread.js`)

```text
exit 0
```

### Dedicated phone header, menu & Files sheet spec (Chromium + Firefox, after T5 merge)

Command: `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js`

```text
Running 40 tests using 2 workers
  40 passed (45.4s)
exit 0
```

### All 9 updated existing specs (Chromium + Firefox)

Command: `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js viewer/test/app-threads.spec.js viewer/test/app-verification-options.spec.js viewer/test/app-handoff.spec.js viewer/test/app-files.spec.js viewer/test/app-files-followup.spec.js viewer/test/app-pictures.spec.js viewer/test/app-try.spec.js viewer/test/app-multi-repo.spec.js`

```text
Running 378 tests using 2 workers
  4 skipped
  374 passed (4.9m)
exit 0
```

### Special-thread specs (Chromium)

Command: `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-assistant.spec.js viewer/test/app-project-lead.spec.js`

```text
Running 24 tests using 2 workers
  24 passed
exit 0
```

### Guide citation verification

```text
Total thread.* citations: 29, max thread.js line: 1770
All 29 viewer/pages/thread.{js,css,html}:<line> citations verified against HEAD.
```

### Visual mockup comparison (`390×844`)

Captured and inspected all 3 phone states against approved v2 mockups (`mockup-phone-header-closed-v2.html`, `mockup-phone-header-menu-open-v2.html`, `mockup-phone-files-open.html`) and posted as `image` cards.

## Known gaps / residual risks

- Accepted Risks recorded in `docs/plans/thread-header-menu/PLAN.md` (three sub-second rare-path races from Review Round 3).
- `viewer/pages/background.css:7` still references the removed `.head-files` selector (harmless unused selector, outside scope).

## Remediation rounds

### Remediation 1 (from Verification Attempt 1 on `4e7da89f0822986e23a5c53bb62b8a81b7033376`)

- **R1-1 (`claude-sonnet-5-5`, merged `6ef65868b`):**
  - **§3 Archive failure feedback (`viewer/pages/thread.js:885`):** `doArchive()` `catch (e)` now closes the phone menu (`if (!wideScreen.matches) setMenuOpen(false);`) before calling `showError(...)`, so `#head-menu` never obscures `#error`.
  - **§5 Open-menu scroll preservation across poll redraws (`viewer/pages/thread.js:392,488`):** `renderHead()` captures `#head-menu.scrollTop` before clearing `#head` and restores it after `focusHead()` whenever `menuOpen && menuScrollTop`, keeping the focused `Confirm archive` button visible in landscape (`667×375`) poll redraws.
  - **Open-menu mockup Verification select (`viewer/pages/thread.js:283-285`, `viewer/pages/thread.css:354-355`):** `verificationControl()` omits the `'Verification: '` prefix on phone (`!wideScreen.matches`, where `<label class="menu-only">Verification</label>` sits above it) while preserving `'Verification: '` on desktop (`wideScreen.matches`); `.head-actions.menu-open .verify-select.amber` uses neutral `--bg` fill with `--warn-line` border and `--warn` text matching `mockup-phone-header-menu-open-v2.html`.
  - All `docs/guide/` line citations in `viewer/pages/thread.js` (<= 1770) and `viewer/pages/thread.css` (<= 320) remain unshifted.
- **R1-2 (`gpt-6.1-terra`, merged `cbc5d9b13`):**
  - **§7 Files scroll-lock test (`viewer/test/app-thread-header-menu.spec.js:128-146`):** Seeded 20 extra file cards so `#files-panel` overflows (`scrollHeight > clientHeight`), recorded `window.scrollY` before opening `#files-sheet`, asserted `window.scrollY` stays unchanged on open, during `#files-panel` scroll (`scrollTop > 0`), and after every close path.
  - Added Chromium + Firefox regression tests for rejected archive closing the phone menu and exposing `#error`, landscape `667×375` open-menu `scrollTop` + focus preservation across redraw, and phone vs desktop Verification labels and neutral fill.
- **Note on Files sheet mockup placeholder sections:** `PLAN.md` §4 specifies "`#files-panel` stays the direct container populated by `fillFiles(filesPanel)` and `mountCopy()`, so `:scope > .files-section` and `#files-panel .copy-panel` continue working unchanged." The "More files" section in `mockup-phone-files-open.html` is static mockup filler to demonstrate scrollability, not an app section or section-order change.
- **Remediation 1 validation:**
  - `node --check viewer/pages/thread.js` → `exit 0`
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-verification-options.spec.js` → `80 passed, 4 skipped` (Chromium + Firefox, after R1-1)
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js` → `46 passed (33.1s)` (Chromium + Firefox, after R1-2)

### Remediation 2 (from Verification Attempt 2 on `b912398a0efbbae25f7c450a990a6778cd2ee76a`)

- **R2-1 (`claude-sonnet-5-5`, merged `e703d10d5`):**
  - **§2 Compact phone header at `320×568` with PR link (`viewer/pages/thread.css:357-360`):** `.thread-title-line` stays on a single swipeable row (`flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none;`) with `flex: 1 1 auto; min-width: 4em;` on `.thread-head h1` and `flex: none;` on `.thread-title-line > .lead-chip, .thread-title-line > .badge, .thread-title-line > .btn`, bringing `#head` height to `61px <= 90px` at `320×568` with a long title, live lead chip, PR link, and Files button without horizontal page overflow.
  - **§3 Archive failure visibility when scrolled partway down chat (`viewer/pages/thread.js:885`, `viewer/pages/thread.css:361`):** `doArchive()` `catch (e)` scrolls `#error` into view on phone (`if (!wideScreen.matches) errorEl.scrollIntoView({ block: 'nearest' });`) with `#error { scroll-margin-top: calc(var(--nav-h) + var(--head-h, 0px) + 12px); }`, placing the error banner cleanly below the sticky `#head`.
  - **§3 Verification failure alert visibility at `667×375` (`viewer/pages/thread.js:427,442,480`, `viewer/pages/thread.css:362`):** `.verify-error` (`role="alert"`) is appended inside `.verify-menu-group` (`display: contents` on desktop with `order: 1` keeping desktop unchanged) so on phone it renders directly beneath `#verification` inside the visible top of `#head-menu`.
  - **§4 Files redraw focus visibility (`viewer/pages/thread.js:844`):** `keepSheetFocus()` calls `next.scrollIntoView({ block: 'nearest' })` after `next.focus({ preventScroll: true })`, keeping a focused Download link visible inside `#files-panel` when a new file card is prepended without moving `window.scrollY`.
  - All `viewer/pages/thread.js` edits are strictly line-count neutral and all added CSS rules sit after line 355, so all 29 `docs/guide/` line citations remain exact.
- **R2-2 (`gpt-6.1-terra`, merged `407c15c88`):**
  - Added Chromium + Firefox regression tests in `viewer/test/app-thread-header-menu.spec.js` covering all four fixes: `320×568` header with long title, live lead chip, PR link, and Files (`<= 90px`, no horizontal overflow); rejected Archive from `scrollY = 1000` scrolling `#error` below `#head` inside the viewport; `667×375` rejected Verification save keeping `.verify-error` inside `#head-menu`'s visible box; and prepending a new file card while a Download link is focused near the bottom of an overflowing `#files-panel` keeping the link visible inside `#files-panel` and `window.scrollY` unchanged.
- **Note on Files sheet mockup content:** As confirmed by Verifier 3 (`claude-opus-5-5`) and specified in `PLAN.md` §4, `#files-panel` remains populated by `fillFiles(filesPanel)` and `mountCopy()` unchanged ("Project documents", "Download all", per-file "Download" links, "Your copy"), which `viewer/test/app-files.spec.js` explicitly asserts. The static "Plan docs" icon rows in `mockup-phone-files-open.html` are placeholder mockup filler to illustrate the sheet's outer geometry and scrollability, not a redesign of `fillFiles`.
- **Remediation 2 validation:**
  - `node --check viewer/pages/thread.js` → `exit 0`
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-verification-options.spec.js` → `86 passed, 4 skipped` (Chromium + Firefox, after R2-1)
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js` → `52 passed (33.7s)` (Chromium + Firefox, after R2-2)

### Remediation 3 (from Verification Attempt 3 on `d5acb9e141f0b2389172190d855f3d9591b55e96`)

- **R3-1 (`claude-sonnet-5-5`, merged `0e3307027`):**
  - **§2 & §6 `.thread-title-line` wrapping, `h1` width, and unclipped PR link (`viewer/pages/thread.css:356-360`):** Replaced Remediation 2's `flex-wrap: nowrap; overflow-x: auto;` and `4em` `h1` override with compact wrapping rules (`.thread-head { padding: 6px 10px; gap: 6px; }`, `.thread-title-line { flex-wrap: wrap; gap: 2px 5px; }`, compact `11px` / `1px 5px` chips/PR link, `.thread-head .meta { margin-top: 2px; line-height: 1.25; }`) while keeping `h1` at line 264's `flex: 1 1 6em`. Live Chromium + Firefox probes confirmed `head: 73px <= 90px` at both `320×568` (`h1: 107-126px`) and `390×844` (`h1: 192-201px`), full PR link (`116-118px`) completely inside `.title-block`, and closed phone header `57px` matching `mockup-phone-header-closed-v2.html`.
  - **§3 Export refusal feedback when scrolled partway down chat (`viewer/pages/thread.js:457`):** Added `if (!wideScreen.matches) errorEl.scrollIntoView({ block: 'nearest' });` right after `showError(e.message);` in the Export confirm `catch (e)` handler (same line, strictly line-count neutral).
  - All `docs/guide/` line citations in `viewer/pages/thread.js` (<= 1770) and `viewer/pages/thread.css` (<= 320) remain exact.
- **R3-2 (`gpt-6.1-terra`, merged `8bdb892d4`):**
  - Strengthened `viewer/test/app-thread-header-menu.spec.js` at both `320×568` (`minTitle: 100`) and `390×844` (`minTitle: 150`) to assert `#head.offsetHeight <= 90`, `h1` width `>= minTitle`, visible live lead chip inside `.title-block`, and visible PR link (`width >= 60`) fully inside `.title-block`'s bounding box with no horizontal page overflow.
  - Added Chromium + Firefox regression test `export failure scrolls the error below the header` from `scrollY = 1000` at `390×844`.
- **Remediation 3 validation:**
  - `node --check viewer/pages/thread.js` → `exit 0`
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js viewer/test/app-verification-options.spec.js` → `92 passed, 4 skipped` (Chromium + Firefox, after R3-1)
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js` → `56 passed` (Chromium + Firefox, after R3-2)

### Remediation 4 (from pre-push full run 1 on `eeaf708f552a9f7687b2c7f7f9b8891b0d1875cb`)

- **R4-1 (`claude-sonnet-5-5`, merged `2e834036b`):**
  - **Full-run failure in `viewer/test/app-spot-comment.spec.js:67` (`taps at the far corner are clamped to the mockup edge`):** `document.elementFromPoint` at the far corner hit sticky `.spot-box` (`550.2..724`) instead of `.spot-layer` (`150.8..693.8`). On merge-base `69dc43d49`, `.spot-box` already covered the mockup (`185.5..728.5`), and the test only passed because the far corner (`728.3`) happened to land 4px below `.spot-box`; the shorter phone header shifted the centred mockup up ~35px so the corner landed inside `.spot-box`.
  - Updated `viewer/test/app-spot-comment.spec.js:73-78` to scroll `.spot-layer`'s bottom edge 8px clear of `.spot-box` and assert `document.elementFromPoint(corner.x, corner.y)` hits `.spot-layer` before clicking, keeping all x/y assertions unchanged. `viewer/pages/thread.css` was left unchanged (no `docs/guide/` line-citation shift).
- **Remediation 4 validation:**
  - `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-spot-comment.spec.js viewer/test/app-thread-header-menu.spec.js` → `104 passed (1.0m)` (Chromium + Firefox, after R4-1)

## Verification & Pre-push Full Run

- **Verification Attempt 5 (on `0620688bbf081ea98c2e62bedeedb6b23df94be6`):**
  - `wc-a5a94c94455a-verifier-9` (`claude-opus-5-5`): **PASS** (`48 passed` on `app-spot-comment.spec.js`, `454 passed / 4 skipped` on Spec §8, all 3 mockups at `390×844` and all `docs/guide/` `Source:` citations verified).
  - `wc-a5a94c94455a-verifier-10` (`gpt-6.2-sol`): **PASS** (`48 passed` on `app-spot-comment.spec.js`, `454 passed / 4 skipped` on Spec §8, all 3 mockups at `390×844` in Chromium and Firefox verified).
- **Rare paths accepted during verification:** 1 (`verification-4` in `PLAN.md` Accepted Risks: `320×568` package-member thread simultaneously displaying live lead chip + `Part of …` chip + PR link + optional `archived` badge wrapping to `93px`–`113px` with zero horizontal overflow).
- **Pre-push full run (`bash test-support/full-run.sh /tmp/wc-a5a94c94455a-full-run-2`):**

```text
commit 0620688bbf081ea98c2e62bedeedb6b23df94be6
suite viewer-browser exit 1 seconds 633
suite viewer-node exit 0 seconds 132
suite machine exit 0 seconds 180
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 20
suite install exit 0 seconds 51
suite sudo-helper exit 0 seconds 9
```

- **Notes on `viewer-browser` (`2193 passed, 43 skipped, 4 failed`):**
  - Confirmed baseline failures on merge-base `69dc43d49aa6ba6d85d09eb05460b6cb9bb76ccc` (reproduced with identical `<nav class="col-list" aria-label="Threads"> intercepts pointer events` error in a detached worktree at `69dc43d49`):
    - `[chromium] › test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls`
    - `[chromium] › test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show`
  - Transient unrelated full-run flakes (both passed in full run 1 on `eeaf708f5` and passed immediately on targeted re-run `3 passed (2.9s)`):
    - `[chromium] › test/background-network.spec.js:101:1 › native candidate completion cannot replace newer candidate or Remove`
    - `[firefox] › test/browser.spec.js:2442:1 › legacy verdict fields have no visual effect` (`route.fetch: connect ECONNREFUSED`)
