---
slug: sidebar-collapse-buttons
date: 2026-12-02
implemented-by: standard / gpt-6.1-terra (T1, T2, T3; sub-lead: gemini-4-neon)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra
---

# Completion Report — Redesign the thread page sidebar collapse buttons

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Markup: remove `#list-collapse` from `.col-list .list-head` and `#side-collapse` from `.col-side`; add `.col-edge-list` before `<nav class="col-list">` and `.col-edge-side` before `<aside class="col-side">` with inline SVG chevrons, preserving IDs and ARIA attributes | this run | `viewer/pages/thread.html:22-27`, `viewer/pages/thread.html:70-75` | `viewer/test/app-ui.spec.js:44`, `viewer/test/app-ui.spec.js:230` |
| §2 Grid tracks (`app.css`): `--side-track` clamp at `>= 1100px` and `900–1099px`; `grid-template-columns: var(--list-track) minmax(0, 1fr) var(--side-track)`; `.col-list, .col-side { z-index: 11; }` at `>= 900px` | this run | `viewer/pages/app.css:113-114`, `viewer/pages/app.css:124`, `viewer/pages/app.css:207-208` | `viewer/test/app-ui.spec.js:258`, `viewer/test/app-ui.spec.js:298` |
| §2 Full 0px collapse (`thread.css`): remove 44px rails; hide `.col-list` / `.col-side` on collapse; handle both-collapsed, `body.assistant-thread` (including both-collapsed), and `body.aside-open` overrides | this run | `viewer/pages/thread.css:528-533`, `viewer/pages/thread.css:583-586` | `viewer/test/app-ui.spec.js:44`, `viewer/test/app-ui.spec.js:272`, `viewer/test/app-ui.spec.js:317`, `viewer/test/app-ui.spec.js:347` |
| §2 Floating assistant popup compatibility (`assistant-popup.css` unchanged; `.side-collapsed` stays on `.shell.on-thread`) | pre-existing | `viewer/pages/assistant-popup.css:10` | `viewer/test/app-ui.spec.js:336`, `viewer/test/app-assistant-popup.spec.js` |
| §3 Hover-only edge tabs (`thread.css`): hidden below 900px; fixed `z-index: 10` full-height 8px divider strips / 20px outer collapsed strips; 17×34px `.col-toggle` at `top: 105px`, offset `4px` onto `.col-main` side; hover / `:focus-visible` / `.touch-reveal` / `:has(.col-*-resize:hover)` reveals; `prefers-reduced-motion`; `hover: none` fallback; final `body.col-resizing` suppression | this run | `viewer/pages/thread.css:526`, `viewer/pages/thread.css:534-555`, `viewer/pages/thread.css:639-642` | `viewer/test/app-ui.spec.js:44`, `viewer/test/app-ui.spec.js:80`, `viewer/test/app-ui.spec.js:230`, `viewer/test/app-ui.spec.js:258`, visual screenshots (`img-T1-open`, `img-T1-collapsed`) |
| §4 Script (`thread.js`): preserve SVG chevron (no `textContent` overwrite), keep `localStorage` & ARIA toggles, dispatch `window` `resize` on expand, handle `.touch-reveal` on `pointerdown` (`pointerType === 'touch'`) and clear on outside tap or toggle | this run | `viewer/pages/thread.js:71-100` | `viewer/test/app-ui.spec.js:272`, `node --test machine/test/name-guard.test.js` |
| §5 User guide: update `docs/guide/threads.md` desktop sidebar hover-tab guidance, check `docs/guide/README.md` (no change needed), and script-remap all shifted `Source:` line references across `docs/guide/*.md` | this run | `docs/guide/threads.md:29`, `docs/guide/threads.md:33`, plus remapped `Source:` citations across 9 `docs/guide/*.md` files (see `reports/T3.md`) | Python `difflib` verification: 62/62 targeted citations in bounds, 36/36 remapped lines match merge-base text verbatim |
| §6 Tests & validation: update `viewer/test/app-ui.spec.js` desktop layout, resize, and phone tests; add hover/keyboard handoff, drag-band coexistence & suppression, 0px collapse/persistence/breakpoint ARIA resync, `--side-track` clamp alignment, aside, floating assistant popup, and assistant/project-lead thread tests (Chromium + Firefox) | this run | `viewer/test/app-ui.spec.js:44-90`, `viewer/test/app-ui.spec.js:156-225`, `viewer/test/app-ui.spec.js:230-364` | `node --test machine/test/name-guard.test.js` (2/2 pass), `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js` (42/42 pass across Chromium & Firefox) |

## Deviations from plan

- **Open `.col-toggle` horizontal offset (deliberate, already recorded in Decision Log #6):** Open `.col-toggle` sits `4px` past the divider onto the `.col-main` side (`left: 4px` / `right: 4px` inside `.col-edge`, ~13px off the divider-centered position in `mockup-option-b-hover-tabs.html`) so `.col-list-resize`, `.col-side-resize`, and sidebar scrollbars are never obstructed while keeping 0px gap hover handoff.
- No unapproved deviations from the Spec.

## Routers

None — this change moved no ownership and no router named a file it touched.

## Validation evidence

### 1. Name guard (run after T2 merge)

```text
$ node --test machine/test/name-guard.test.js
✔ detector recognizes name checks across lines (5.222278ms)
✔ tool names do not dispatch outside connectors (229.00114ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 281.069442
```

### 2. Primary browser test suite (`viewer/test/app-ui.spec.js`, Chromium + Firefox)

```text
$ npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-ui.spec.js
Running 42 tests using 2 workers
...
  42 passed (29.0s)
```

### 3. Companion browser suites (run after T1; unchanged by T2/T3)

- `viewer/test/app-assistant.spec.js`, `viewer/test/app-project-lead.spec.js`, `viewer/test/app-assistant-popup.spec.js`: all passed across Chromium & Firefox.
- `viewer/test/app-asides.spec.js`: 73/74 total across the four companion specs passed; 1 test (`[chromium] viewer/test/app-asides.spec.js:51` — `archiving makes all aside controls read-only and hides creation controls`) timed out at 30s because `.aside-list` (`viewer/pages/thread.css:386`) has `right: 0` inside `.thread-head` (`z-index: 9`) and overflows behind `.col-list` (`z-index: 10` on `origin/main`, `11` now), causing `<li class="group-label">project</li>` to intercept pointer events on `.aside-list-item`. Confirmed identical timeout on pre-T1 baseline commit `8540111c2` (merge-base `1954d23b63506510e9392cb692b10ad3dae3c185`); pre-existing on `main` and out of scope for this plan.

### 4. User guide `Source:` verification (T3)

Independent Python verification against merge-base `1954d23b63506510e9392cb692b10ad3dae3c185`: 62/62 targeted `Source:` citations across 9 `docs/guide/*.md` files are in bounds (0 errors) and 36/36 remapped lines match their merge-base text verbatim.

### 5. Visual comparison against mockup

Posted two `image` cards comparing the built desktop thread page (`1280×800`, open and collapsed states) against `mockup-option-b-hover-tabs.html`.

## Known gaps / residual risks

- Pre-existing `[chromium] viewer/test/app-asides.spec.js:51` `.aside-list` / `.col-list` z-index overlap on `origin/main` (confirmed on baseline `8540111c2`; untouched by this change).
- Peer thread `593edb26ba91` (resizable right sidebar) was not merged into `origin/main` yet at build time; `--side-track` clamp formulas, `.col-side-resize` hover/z-index compatibility, and `#side-collapse` ID were implemented to stay compatible when it merges.

## Remediation rounds

*(None yet.)*
