---
slug: artifact-zoom-pan
date: 2026-11-29
implemented-by: standard / claude-sonnet-5-5 (T1, T4), light / gpt-6-luna (T2), standard / gpt-6.1-terra (T3)
verified-by: []
---

# Completion Report — Zoom, pan, and center for artifact viewing

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| 1. `WCPictureViewport` controller (`attach`, DOM, scroll reset, data attrs, inner-origin transform math, `PAD`, `fitScale`, `minScale`/`maxScale`, `centerAt`, `--spot-inv-scale`, `ResizeObserver`, pan clamping, toolbar controls/hints, wheel, pointer drag/pinch with deferred capture and `lastX`/`lastY`, `dblclick`, keyboard `+`/`-`/`0`/`1`, screenshot load/broken guard) | this run | `viewer/pages/picture-viewport.js:18-265` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js` |
| 1. `picture.html` loads `picture-viewport.js` (deferred) before `picture.js` and adds hidden `#picture-toolbar` | this run | `viewer/pages/picture.html:16,30` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-pictures.spec.js` |
| 1. `picture.css` viewport/toolbar/phone styles, `--picture-vh` / `100dvh` page-owned scroll fallback, static `.spot-box` with hidden `.spot-hint`, real `app.css` tokens, obsolete `.picture-mockup-content` removed | this run | `viewer/pages/picture.css:2-4,23-56` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-mockups.spec.js test/app-spot-comment.spec.js` + mockup comparison screenshots |
| 1. `picture.js` `visualViewport` `--picture-vh` sync, `view=image` first with viewport, mockup viewport without `.picture-mockup-content`, `iframe.tabIndex = -1`, `WCDiagram.spot` wired with `after: viewportEl`, `toggleCancel`, `canPlace`, `onToggle`; forms/HTML/graphs/downloads unchanged | this run | `viewer/pages/picture.js:16-17,65-111,116-141` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-pictures.spec.js test/app-picture-download.spec.js test/app-mockup-png.spec.js` |
| 1 & 3. `diagram.js` `spot()` divides by actual rendered scale (`sx = r.width / spec.width`, `sy = r.height / spec.height`), supports `canPlace`, `onToggle`, `toggleCancel` with `pending` guard; inline thread cards unchanged | this run | `viewer/pages/diagram.js:125-160` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js` |
| 1 & 3. `thread.css` `.spot-pin` uses `transform: translate(-50%, -50%) scale(var(--spot-inv-scale, 1))` instead of `margin: -8px 0 0 -8px` | this run | `viewer/pages/thread.css:479` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js` |
| 1 & 4. Graph viewer `#zoom-center` button immediately after `#zoom-in` calling `fitToView(); render();` (no `0` shortcut) | this run | `viewer/index.html:254,2402` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/browser.spec.js test/app-views.spec.js` |
| 1. `viewer/AGENTS.md` updated for `pages/picture-viewport.js` | this run | `viewer/AGENTS.md:54` | Router inspection |
| 1 & 5. `viewer/test/firefox-specs.js` updated with `app-picture-zoom.spec.js` and `app-mockups.spec.js` | this run | `viewer/test/firefox-specs.js:30-31` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-mockups.spec.js` |
| 5. New `viewer/test/app-picture-zoom.spec.js` covering all 7 Spec §5 groups (Chromium + Firefox) | this run | `viewer/test/app-picture-zoom.spec.js:1-679` | `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js` |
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

Full-run summary (`bash test-support/full-run.sh`) will be appended below upon completion.

## Known gaps / residual risks

- Real mobile hardware / native soft keyboard was not tested directly; phone layout and keyboard-shrink behavior were verified in Chromium and Firefox using `390x844` viewports, `--picture-vh` override, and viewport height resize (`app-picture-zoom.spec.js:540`).
- Trusted CDP two-finger pinch (`Input.dispatchTouchEvent`) runs in Chromium only and is skipped in Firefox (`app-picture-zoom.spec.js:406`), while synthetic two-finger `PointerEvent` pinch runs in both Chromium and Firefox.

## Remediation rounds

*(None yet.)*
