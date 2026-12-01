# Remediation 1 — `thread-header-menu`

Verification attempt 1 checked commit `4e7da89f0822986e23a5c53bb62b8a81b7033376`.
- Verifier 1 (`wc-a5a94c94455a-verifier`, `claude-opus-5-5`): **PASS**
- Verifier 2 (`wc-a5a94c94455a-verifier-2`, `gpt-6.2-sol`): **FAIL**

## Verbatim GAP list (merged)

- `GAP: §3 Archive failure feedback — A rejected archive leaves the phone menu open over the error banner. In Chromium and Firefox at 390×844, most of the rejection message was obscured with the chat at the top. — viewer/pages/thread.js:883, viewer/pages/thread.css:281, [rejection screenshot](/tmp/wc-header-verifier.s1TOTO/archive-rejected.png)`
- `GAP: §5 Focus across poll redraws — At 667×375, a title update reset the open menu’s scroll position from 153px to 0 in both browsers. The Confirm archive button retained keyboard focus but moved below the visible menu. — viewer/pages/thread.js:337, viewer/pages/thread.js:392, viewer/pages/thread.js:488, [reproduction log](/tmp/wc-header-verifier.s1TOTO/firefox/capture.log)`
- `GAP: §7 Files scroll-lock test — The dedicated test opens a sheet with one or two files and assigns scrollTop without checking that the sheet scrolls. It also records the chat position after opening the sheet, so it can miss a jump on open. A separate probe with overflowing content passed in both browsers. — viewer/test/app-thread-header-menu.spec.js:91, viewer/test/app-thread-header-menu.spec.js:103, [probe log](/tmp/wc-header-verifier.s1TOTO/narrow.log)`
- `GAP: Open-menu mockup — The selected option reads Verification: Quick on a brown fill. The approved mockup shows Quick on a neutral fill beneath the Verification label. — viewer/pages/thread.js:285, [mockup](/tmp/wc-header-verifier.s1TOTO/mockup-menu.png), [built screen](/tmp/wc-header-verifier.s1TOTO/built-menu.png)`
- `GAP: Files sheet mockup — The built sheet groups all sent files before Your copy and omits the separate More files section. The approved mockup places Your copy between the recent and older files. The sheet’s outer geometry matches. — viewer/pages/thread.js:600, viewer/pages/thread.js:808, [mockup](/tmp/wc-header-verifier.s1TOTO/mockup-files.png), [built screen](/tmp/wc-header-verifier.s1TOTO/built-files.png)`

### Disposition of GAP 5 (Files sheet mockup placeholder sections)

`PLAN.md` §4 explicitly specifies: "`#files-panel` stays the direct container populated by `fillFiles(filesPanel)` and `mountCopy()`, so `:scope > .files-section` and `#files-panel .copy-panel` continue working unchanged." The "More files" section in `mockup-phone-files-open.html` is placeholder filler added to make the static mockup tall enough to demonstrate scrollability, not a real app section or section reordering requirement. No code change is made for GAP 5; `COMPLETION.md` will note this explicitly for Attempt 2.

## Remediation tasks

### R1-1 — Fix Archive failure menu close, open-menu scroll preservation, and phone Verification select presentation (`claude`)
- **Ownership boundary:** `viewer/pages/thread.js`, `viewer/pages/thread.css`
- **Gaps addressed:** GAP 1 (§3 Archive failure feedback), GAP 2 (§5 Focus/scroll across poll redraws), GAP 4 (Open-menu mockup Verification select)
- **Changes:**
  1. In `doArchive()` (`viewer/pages/thread.js:883-886`), close the phone menu in `catch (e)` (`if (!wideScreen.matches) setMenuOpen(false);`) before `showError(...)` so `#head-menu` does not obscure the rejection error banner.
  2. In `renderHead()` (`viewer/pages/thread.js:389-490`), capture `scrollTop` of `#head-menu` before clearing `headEl.textContent = ''` and restore it on the newly rendered `#head-menu` when `menuOpen` is true (using `focus({ preventScroll: true })` or restoring `scrollTop` right after `focusHead()` so landscape `667×375` poll redraws keep the focused button visible in the scrolled menu).
  3. In `verificationControl(t)` (`viewer/pages/thread.js:284-285`), omit the `'Verification: '` prefix when `!wideScreen.matches` (since `<label class="menu-only" for="verification">Verification</label>` sits directly above it on phone) while preserving `'Verification: '` on desktop (`wideScreen.matches`). In `viewer/pages/thread.css` inside `@media (max-width: 899px)` (after line 320 so no `docs/guide/` line citations shift), style `.head-actions.menu-open .verify-select.amber` with neutral `--bg` fill (`background: var(--bg); border-color: var(--warn-line); color: var(--warn);`) matching `mockup-phone-header-menu-open-v2.html`.
  4. Keep line numbers in `viewer/pages/thread.js` (above line 1770) and `viewer/pages/thread.css` (at or above line 320) unchanged so all 29 `docs/guide/` citations remain exact.
- **Validation:** `node --check viewer/pages/thread.js`, `viewer/test/app-thread-header-menu.spec.js`, and `viewer/test/app-verification-options.spec.js` (Chromium + Firefox).

### R1-2 — Strengthen Files scroll-lock test and add regression tests for Archive failure, menu scroll preservation, and phone Verification labels (`gpt`)
- **Ownership boundary:** `viewer/test/app-thread-header-menu.spec.js`
- **Gaps addressed:** GAP 3 (§7 Files scroll-lock test), plus regression coverage for GAP 1, GAP 2, and GAP 4
- **Changes:**
  1. Seed enough files in the Files sheet scroll-lock test so `#files-panel` genuinely overflows (`scrollHeight > clientHeight`), record `window.scrollY` BEFORE opening `#files-sheet`, assert `window.scrollY` does not jump on open, scroll `#files-panel` and assert `scrollTop > 0`, and assert `window.scrollY` stays unchanged while scrolled and after close.
  2. Add phone (`390×844`) test that a rejected `POST /archive` closes `#head-menu` and leaves `#error` visible and unobstructed.
  3. Add landscape phone (`667×375`) test that scrolling `#head-menu` down to `Confirm archive` and triggering a `headSig`-mutating poll redraw preserves `#head-menu.scrollTop` and keeps `Confirm archive` focused and within the visible menu bounds.
  4. Assert phone `#verification` option text is `Quick` (without `Verification: `) while desktop keeps `Verification: Quick`.
- **Validation:** `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-thread-header-menu.spec.js` (Chromium + Firefox).
