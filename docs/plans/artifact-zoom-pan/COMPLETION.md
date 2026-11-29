---
slug: artifact-zoom-pan
date: 2026-11-29
implemented-by: standard / claude-sonnet-5-5 (T1, T4), light / gpt-6-luna (T2), standard / gpt-6.1-terra (T3)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: claude-sonnet-5-5 (T1, T4), gpt-6-luna (T2), gpt-6.1-terra (T3)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: claude-sonnet-5-5 (T1, T4), gpt-6-luna (T2), gpt-6.1-terra (T3)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: claude-sonnet-5-5 (T1, T4, R1-1), gpt-6-luna (T2), gpt-6.1-terra (T3)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: claude-sonnet-5-5 (T1, T4, R1-1), gpt-6-luna (T2), gpt-6.1-terra (T3)
  - round: 3
    lane: claude / claude-opus-5-5
    checks: claude-sonnet-5-5 (T1, T4, R1-1, R2-1), gpt-6-luna (T2), gpt-6.1-terra (T3)
  - round: 3
    lane: gpt / gpt-6.2-sol
    checks: claude-sonnet-5-5 (T1, T4, R1-1, R2-1), gpt-6-luna (T2), gpt-6.1-terra (T3)
---

# Completion Report — Zoom, pan, and center for artifact viewing

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. `WCPictureViewport` controller (`attach`, DOM, scroll reset, data attrs, inner-origin transform math, `PAD`, `fitScale`, `minScale`/`maxScale`, `centerAt`, `--spot-inv-scale`, `ResizeObserver`, pan clamping, toolbar controls/hints, wheel, pointer drag/pinch with deferred capture and `lastX`/`lastY`, `dblclick`, keyboard `+`/`-`/`0`/`1`, screenshot load/broken guard) | this run | `viewer/pages/picture-viewport.js:18-270` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js` |
| 1. `picture.html` loads `picture-viewport.js` (deferred) before `picture.js` and adds hidden `#picture-toolbar` | this run | `viewer/pages/picture.html:16,30` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-pictures.spec.js` |
| 1. `picture.css` viewport/toolbar/phone styles, `--picture-vh` / `100dvh` page-owned scroll fallback, static `.spot-box` with hidden `.spot-hint`, real `app.css` tokens, obsolete `.picture-mockup-content` removed | this run | `viewer/pages/picture.css:2-4,24-58` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-mockups.spec.js test/app-spot-comment.spec.js` + mockup comparison screenshots |
| 1. `picture.js` `visualViewport` `--picture-vh` sync, `view=image` first with viewport, mockup viewport without `.picture-mockup-content`, `iframe.tabIndex = -1`, `WCDiagram.spot` wired with `after: viewportEl`, `toggleCancel`, `canPlace`, `onToggle`; forms/HTML/graphs/downloads unchanged | this run | `viewer/pages/picture.js:15-21,67-113,118-143` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-pictures.spec.js test/app-picture-download.spec.js test/app-mockup-png.spec.js` |
| 1 & 3. `diagram.js` `spot()` divides by actual rendered scale (`sx = r.width / spec.width`, `sy = r.height / spec.height`), supports `canPlace`, `onToggle`, `toggleCancel` with `pending` guard; inline thread cards unchanged | this run | `viewer/pages/diagram.js:125-160` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js` |
| 1 & 3. `thread.css` `.spot-pin` uses `transform: translate(-50%, -50%) scale(var(--spot-inv-scale, 1))` instead of `margin: -8px 0 0 -8px` | this run | `viewer/pages/thread.css:479` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js` |
| 1 & 4. Graph viewer `#zoom-center` button immediately after `#zoom-in` calling `fitToView(); render();` (no `0` shortcut) | this run | `viewer/index.html:254,2402` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/browser.spec.js test/app-views.spec.js` |
| 1. `viewer/AGENTS.md` updated for `pages/picture-viewport.js` | this run | `viewer/AGENTS.md:54` | Router inspection |
| 1 & 5. `viewer/test/firefox-specs.js` updated with `app-picture-zoom.spec.js` and `app-mockups.spec.js` | this run | `viewer/test/firefox-specs.js:30-31` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-mockups.spec.js` |
| 5. New `viewer/test/app-picture-zoom.spec.js` covering all 7 Spec §5 groups (Chromium + Firefox) | this run | `viewer/test/app-picture-zoom.spec.js:1-745` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js` |
| 5. Updated existing specs (`app-mockups.spec.js`, `app-screenshot-view.spec.js`, `app-spot-comment.spec.js`) | this run | `viewer/test/app-mockups.spec.js:62-88`, `viewer/test/app-screenshot-view.spec.js:33-52`, `viewer/test/app-spot-comment.spec.js:218-347,459-468` | `npm --prefix viewer run test:browser -- test/app-spot-comment.spec.js test/app-screenshot-view.spec.js test/app-mockups.spec.js` |

## Deviations from plan

None. All three agreed mockups (`mockup-desktop.html` 1280x800, `mockup-phone.html` 390x844, `mockup-phone-spot.html` 390x844) were visually checked and posted as `image` cards with `mockup` references; composer keeps `diagram.js`'s `"Send"` / `"Cancel"` labels and hides redundant `.spot-hint` as specified in Spec §§1 & 3.

## Routers

- `viewer/AGENTS.md:54`: Added `pages/picture-viewport.js` to the file/role table describing the picture page's zoom, pan, center, and toolbar controller.

## Validation evidence

Integrated targeted validation on the merged feature branch (all PLAN.md §6 commands, Chromium + Firefox):

```text
$ npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js test/app-screenshot-view.spec.js test/app-mockups.spec.js test/app-pictures.spec.js test/app-picture-download.spec.js test/app-mockup-png.spec.js
Running 170 tests using 2 workers
  1 skipped (Chromium CDP-only trusted pinch in Firefox)
  169 passed (1.3m)
exit 0

$ node --test machine/test/name-guard.test.js
✔ detector recognizes name checks across lines (4.451233ms)
✔ tool names do not dispatch outside connectors (150.057604ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
exit 0
```

Graph viewer regression check (run on T2):

```text
$ npm --prefix viewer run test:browser -- test/browser.spec.js test/app-views.spec.js
  28 skipped
  212 passed (2.4m)
exit 0
```

Full-run summary (`bash test-support/full-run.sh` on verified commit `3b2a17ab5a7e1a8a561920dee265fddd674aef85`):

```text
commit 3b2a17ab5a7e1a8a561920dee265fddd674aef85
suite viewer-browser exit 1 seconds 470
suite viewer-node exit 1 seconds 128
suite machine exit 1 seconds 172
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 17
suite install exit 0 seconds 51
suite sudo-helper exit 1 seconds 9
```

Full-run failure accounting:
- **Confirmed already on `main` (`d42af89f3efc1b7a064b742f7bf345d05bd90410`, same test, same error):**
  - `viewer-node` (`viewer/test/app-slug.test.js:44,66`): 2 failures (`actual: [], expected: ['new-thing']`).
  - `machine` (`machine/test/aside-turns.test.js:153`, `machine/test/harness-install.test.js:13`, `machine/test/kimi.test.js:166`): 3 failures (`'failed' !== 'ok'`, `1 !== 22`, `Error: Kimi Code is not installed`).
  - `sudo-helper` (`sudo-helper/test/install-test.sh`): `exit 1` (all 9 Python unit tests passed).
- **Unrelated transient load timeout in `viewer-browser`:**
  - `1893 passed`, `43 skipped`, `1 failed`: `[firefox] test/app-settings.spec.js:2054:3 › live refresh › a late model re-read never undoes a newer save` (timed out while both Attempt 3 verifiers ran Playwright in parallel). Re-run immediately after on `3b2a17ab` passed in both Chromium and Firefox (`2 passed (2.9s)`, exit 0). Every picture, mockup, spot-comment, screenshot, and graph spec passed in the full run.

## Known gaps / residual risks

- Real mobile hardware / native soft keyboard was not tested directly; phone layout and keyboard-shrink behavior were verified in Chromium and Firefox using `390x844` viewports, `--picture-vh` override, and viewport height resize (`app-picture-zoom.spec.js:540`).
- Trusted CDP two-finger pinch (`Input.dispatchTouchEvent`) runs in Chromium only and is skipped in Firefox (`app-picture-zoom.spec.js:406`), while synthetic two-finger `PointerEvent` pinch runs in both Chromium and Firefox.

## Remediation rounds

### Remediation 1

- **Attempt 1 results:** `wc-495e9a4cef51-verifier-3` (`claude / claude-opus-5-5`) returned `VERDICT: PASS`; `wc-495e9a4cef51-verifier-5` (`gpt / gpt-6.2-sol`) returned `VERDICT: FAIL` with 2 gaps (see `REMEDIATION-1.md`).
- **Fixes (`R1-1`, `standard / claude-sonnet-5-5`):**
  1. Scoped viewport-only header and `@media (max-width: 600px)` rules in `viewer/pages/picture.css:8,48-52` to `.picture-page.has-viewport` (toggled in `viewer/pages/picture-viewport.js:44-47,263-264`), restoring pixel-identical 390×844 layout for forms, plain HTML, and graphs (`#download` right-aligned, no 6px shift). Added phone regression assertions in `viewer/test/app-picture-zoom.spec.js:680-687`.
  2. Set `.picture-body.is-viewport > .spot-box .spot-text` height to `58px` (`viewer/pages/picture.css:45`) matching `mockup-phone-spot.html` and asserted it in `viewer/test/app-picture-zoom.spec.js:461`. Kept `Cancel spot comment`, `Download HTML`, and `Download` on a single row at 390px (a natural result of the app's `.btn.small` padding, matching `mockup-phone.html` and preserving 44px of canvas height).
- **Re-validation (`R1-1`):**
  - `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js test/app-screenshot-view.spec.js test/app-mockups.spec.js test/app-pictures.spec.js`: `139 passed, 1 skipped` (exit 0).
  - `node --test machine/test/name-guard.test.js`: `2 passed, 0 failed` (exit 0).

### Remediation 2

- **Attempt 2 results:** `wc-495e9a4cef51-verifier-6` (`claude / claude-opus-5-5`) returned `VERDICT: PASS`; `wc-495e9a4cef51-verifier-7` (`gpt / gpt-6.2-sol`) returned `VERDICT: FAIL` with 1 gap (see `REMEDIATION-2.md`).
- **Fixes (`R2-1`, `standard / claude-sonnet-5-5`):**
  1. Restored base `.picture-page` in `viewer/pages/picture.css:2-3` to its exact pre-change CSS (`height: calc(100vh - var(--nav-h, 48px))`) and scoped `height: calc(var(--picture-vh, 100dvh) - var(--nav-h, 48px)); overflow-y: auto;` exclusively to `.picture-page.has-viewport` (`viewer/pages/picture.css:4`).
  2. Guarded the `visualViewport` `resize` listener in `viewer/pages/picture.js:15-21` so `--picture-vh` is only set on `.picture-page.has-viewport`.
  3. Added regression tests in `viewer/test/app-picture-zoom.spec.js:691-743` confirming form, plain HTML, and graph pages keep full height (~724px) and unset `--picture-vh` under browser pinch / `visualViewport` resize, while mockup spot-comment pages still sync `--picture-vh` and scroll.
- **Re-validation (`R2-1`):**
  - `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js test/app-screenshot-view.spec.js test/app-mockups.spec.js test/app-pictures.spec.js`: `147 passed, 1 skipped` (exit 0).
  - `node --test machine/test/name-guard.test.js`: `2 passed, 0 failed` (exit 0).
