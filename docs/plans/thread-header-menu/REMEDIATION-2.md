# Remediation 2 — `thread-header-menu`

Verification attempt 2 checked commit `b912398a0efbbae25f7c450a990a6778cd2ee76a`.
- Verifier 3 (`wc-a5a94c94455a-verifier-3`, `claude-opus-5-5`): **PASS**
- Verifier 4 (`wc-a5a94c94455a-verifier-4`, `gpt-6.2-sol`): **FAIL** (all 4 Attempt 1 gaps resolved; 5 new items reported)

## Verbatim GAP list (merged)

- `GAP: §2 Compact phone header — At 320×568, a single-repo thread with a long title, a lead chip, a PR link, and Files produces a 113px header in both browsers. The spec caps it at 90px. — viewer/pages/thread.css:260, [capture](/tmp/wc-header-attempt2.3iNr4Y/chromium-320px-pr.png), [measurements](/tmp/wc-header-attempt2.3iNr4Y/header-sizes.log)`
- `GAP: §3 Archive failure feedback — A rejected Archive closes the phone menu, but the error banner is above the viewport when the reader is partway down the chat. At 390×844 with the chat scrolled to about 1,249px, the banner’s bottom was at −1,058px in both browsers. — viewer/pages/thread.js:885, [reproduction](/tmp/wc-header-attempt2.3iNr4Y/header-sizes.log)`
- `GAP: §3 Verification failure feedback — At 667×375, a rejected save leaves focus on Verification and places the error below the visible menu. Both browsers measured the alert at y≈468px with the menu clipped at y=354px and its scroll position at zero. — viewer/pages/thread.js:480, [reproduction](/tmp/wc-header-attempt2.3iNr4Y/verification-error.log)`
- `GAP: §4 Files focus across live redraws — Adding one new file moved the focused Download link from fully visible to entirely below the Files sheet’s scroll area in both browsers. The link retained keyboard focus, leaving the focus indicator offscreen. — viewer/pages/thread.js:838, [reproduction](/tmp/wc-header-attempt2.3iNr4Y/files-focus.log)`
- `GAP: Files sheet mockup — At 390×844, the document section is labeled “Project documents” and shows a separate “Download all” row and per-file Download links. The approved mockup shows “Plan docs” with icon-led rows and document subtitles. — [mockup](/tmp/wc-header-attempt2.3iNr4Y/mockup-files.png), [built sheet](/tmp/wc-header-attempt2.3iNr4Y/built-files-two-sent.png)`

### Disposition of GAP 5 (Files sheet mockup existing `fillFiles` content)

`PLAN.md` §4 explicitly requires keeping `#files-panel` populated by `fillFiles(filesPanel)` and `mountCopy()` unchanged, and `viewer/test/app-files.spec.js` explicitly tests "Project documents", "Download all", and per-file "Download" links. Verifier 3 (`claude-opus-5-5`) confirmed this matches Spec §4. No code change is made for GAP 5.

## Remediation tasks

### R2-1 — Fix 320px PR-link header height, archive error scrollIntoView, inline `.verify-error`, and Files redraw focus visibility (`claude`)
- **Ownership boundary:** `viewer/pages/thread.js`, `viewer/pages/thread.css`
- **Gaps addressed:** GAP 1 (§2 320px header height), GAP 2 (§3 Archive failure visibility when scrolled), GAP 3 (§3 Verification failure visibility at 667×375), GAP 4 (§4 Files focus visibility across live redraw)
- **Changes:**
  1. `viewer/pages/thread.css` (inside `@media (max-width: 899px)` after line 355): keep `.thread-title-line` on a single swipeable row (`flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none;`) with `flex: 1 1 auto; min-width: 4em;` on `.thread-head h1` and `flex: none;` on `.thread-title-line > .lead-chip, .thread-title-line > .badge, .thread-title-line > .btn`, so `#head` stays `<= 90px` even at `320×568` with a long title, lead chip, PR link, and Files button.
  2. `viewer/pages/thread.js:885` + `viewer/pages/thread.css` (after line 355): after `showError('Archive failed: ' + e.message)` in `doArchive()` `catch (e)`, scroll `#error` into view on phone (`if (!wideScreen.matches) errorEl.scrollIntoView({ block: 'nearest' });`) with `#error { scroll-margin-top: calc(var(--nav-h) + var(--head-h, 0px) + 12px); }`.
  3. `viewer/pages/thread.js:444-484` + `viewer/pages/thread.css` (after line 355): append `.verify-error` (`role="alert"`) inside `.verify-menu-group` (which uses `display: contents` on desktop, keeping desktop unchanged) so on phone (including `667×375`) the error renders directly beneath `#verification` inside the visible top of `#head-menu`.
  4. `viewer/pages/thread.js:844`: in `keepSheetFocus()`, after `next.focus({ preventScroll: true })`, call `next.scrollIntoView({ block: 'nearest' })` so a focused link pushed down by a newly prepended file stays visible inside `#files-panel` without shifting `window.scrollY`.
  5. Keep all `viewer/pages/thread.js` edits line-count neutral and place all new `viewer/pages/thread.css` rules after line 355 so zero `docs/guide/` citations shift.
- **Validation:** `node --check viewer/pages/thread.js`, `viewer/test/app-thread-header-menu.spec.js`, and `viewer/test/app-verification-options.spec.js` (Chromium + Firefox).

### R2-2 — Add Chromium + Firefox regression tests for all 4 Remediation 2 fixes (`gpt`)
- **Ownership boundary:** `viewer/test/app-thread-header-menu.spec.js`
- **Changes:** Add assertions covering: (1) `320×568` single-repo thread with long title + lead chip + PR link + Files has `#head` height `<= 90px`; (2) rejected Archive when scrolled down scrolls `#error` into the viewport below `#head`; (3) `667×375` rejected Verification save keeps `.verify-error` visible inside `#head-menu`'s bounding box; (4) adding a new file while a Download link is focused inside an overflowing `#files-panel` keeps the focused link inside `#files-panel`'s visible bounding box while keeping `window.scrollY` unchanged.
- **Validation:** `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js` (Chromium + Firefox).
