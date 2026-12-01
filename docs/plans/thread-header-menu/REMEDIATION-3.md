# Remediation 3 — `thread-header-menu`

Verification attempt 3 checked commit `d5acb9e141f0b2389172190d855f3d9591b55e96`.
- Verifier 5 (`wc-a5a94c94455a-verifier-5`, `claude-opus-5-5`): **FAIL** (2 gaps on `.thread-title-line` `flex-wrap: nowrap` regression; all other checks and mockups passed)
- Verifier 6 (`wc-a5a94c94455a-verifier-6`, `gpt-6.2-sol`): **FAIL** (same `.thread-title-line` PR-link clipping gap + Export refusal scrollIntoView gap; all 3 mockups including Files sheet accepted)

## Verbatim GAP list (merged)

- `GAP: §2 Compact phone header (.thread-title-line "keeps flex-wrap: wrap so secondary chips … wrap neatly inside .title-block"; h1 truncated to one line) — Remediation 2 changed the phone title line to flex-wrap: nowrap; overflow-x: auto, with h1 { flex: 1 1 auto; min-width: 4em } and the chips set to flex: none. On an ordinary single-repo thread with a live lead and a PR link, the chips now crowd the title down to its 4em minimum. At 390×844 only "Make …" shows. — viewer/pages/thread.css:357-359`
- `GAP: §2 and §6 Single-repo PR link ("Stays visible directly in .thread-title-line on phones") — At 320×568, Chromium and Firefox show only about 28px of the roughly 120px pull request link, hiding its label and number until the reader swipes the title row. With package chips also present, the PR link is entirely off-screen. — viewer/pages/thread.css:357`
- `GAP: §3 Export refusal feedback — At 390×844, confirming Export partway down the chat closes the phone menu on a refusal and leaves the user with no visible feedback. The error banner appeared entirely above the viewport in both browsers, at y=−582px in Chromium and y≈−920px in Firefox. — viewer/pages/thread.js:457`

## Remediation tasks

### R3-1 — Restore `.thread-title-line` wrapping within 90px at 320px/390px and scroll Export error into view (`claude`)
- **Ownership boundary:** `viewer/pages/thread.css`, `viewer/pages/thread.js`
- **Gaps addressed:** GAP 1 & 2 (§2/§6 phone `.thread-title-line` wrapping, `h1` width, visible PR link, `<= 90px` at 320px), GAP 3 (§3 Export refusal `scrollIntoView` on phone)
- **Changes:**
  1. `viewer/pages/thread.css` (after line 355 inside `@media (max-width: 899px)`): revert `.thread-title-line` from `flex-wrap: nowrap; overflow-x: auto` back to `flex-wrap: wrap; gap: 2px 5px;` (removing the `4em` `h1` override and `overflow-x: auto`), tighten compact phone header spacing/chips (`.thread-head { padding: 6px 10px; gap: 6px; }`, `.thread-head .meta { margin-top: 2px; line-height: 1.25; }`, `.thread-title-line > .lead-chip, .thread-title-line > .badge { padding: 1px 5px; font-size: 11px; line-height: 1.25; }`, `.thread-title-line > .btn { padding: 1px 5px; font-size: 11px; line-height: 1.25; }`) so:
     - On `390×844` with a long title + live lead + PR link, `h1` stays wide (not squeezed to 4em) and the PR link wraps cleanly and is fully visible inside `#head`.
     - On `320×568` with a long title + live lead + PR link + Files button, `#head` stays `<= 90px`, `h1` is readable, AND the full PR link is visible inside `.title-block` / `#head` without horizontal clipping or page overflow.
     - Closed phone header mockup (`390×844`) still matches `mockup-phone-header-closed-v2.html`.
  2. `viewer/pages/thread.js:457`: in the Export confirm `catch (e)` handler, add `if (!wideScreen.matches) errorEl.scrollIntoView({ block: 'nearest' });` right after `showError(e.message);` (same line, strictly line-count neutral).
  3. Keep `viewer/pages/thread.js` line-count neutral and all new CSS rules after line 355 so zero `docs/guide/` citations shift.
- **Validation:** `node --check viewer/pages/thread.js`, `viewer/test/app-thread-header-menu.spec.js`, `viewer/test/app-verification-options.spec.js` (Chromium + Firefox), plus a live browser probe measuring `h1` width, PR link bounding box inside `#head`, `#head.offsetHeight <= 90`, and Export refusal `#error` bounds at `scrollY = 1000` in Chromium and Firefox.

### R3-2 — Strengthen 320px/390px PR-link visibility & `h1` width test and add Export refusal scroll test (`gpt`)
- **Ownership boundary:** `viewer/test/app-thread-header-menu.spec.js`
- **Changes:**
  1. In the `320px header fits a live lead and PR link` test (and at `390px` with long title + live lead + PR link): assert `#head` height `<= 90`, `h1` width is at least `100px` at 320px (and `150px` at 390px), AND the PR link's `boundingBox()` is fully inside `.title-block`'s `boundingBox()` (`prBox.x >= blockBox.x - 1 && prBox.x + prBox.width <= blockBox.x + blockBox.width + 1`) and `prBox.width >= 60` (not clipped to "Pull").
  2. Add a test for `export failure scrolls the error below the header` at `390×844` scrolled to `scrollY = 1000` (intercepting `POST /api/threads/*/export` with `409`), asserting `#head-menu` closes, `#error` is visible, and `bounds.error.top >= bounds.head.bottom && bounds.error.bottom <= innerHeight`.
- **Validation:** `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js` (Chromium + Firefox).
