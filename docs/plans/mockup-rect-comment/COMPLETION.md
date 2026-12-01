---
slug: mockup-rect-comment
date: 2026-12-01
implemented-by: "standard (gpt / gpt-6.1-terra: T1, T2, T3), light (gpt / gpt-6-luna: T4)"
verified-by:
  - round: 1
    lane: "claude / claude-opus-5-5 (quick)"
    checks: "standard (gpt / gpt-6.1-terra: T1, T2, T3), light (gpt / gpt-6-luna: T4)"
---

# Completion Report — Rectangle drag-select for mockup spot comments

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Shared spot-comment click-and-drag control (`touchDrag`, `canStart`, `selection`, `cancelDrag`, `.spot-rect`, `layer`-only pointer listeners, 6 px threshold, clamping, zero-area collapse, `spotText`, labels/hints) | this run | `viewer/pages/diagram.js:98-219` | `node --check viewer/pages/diagram.js`, `npm --prefix viewer run test:browser -- app-spot-comment.spec.js app-picture-zoom.spec.js` (T2, T4) |
| §2 Full-size picture viewport cooperation (`spaceHeld` keydown/keyup/blur, `canStartSpot()`, middle-button `preventDefault` on `pointerdown`/`mousedown`/`auxclick`, `onSpot` guard, pinch capture takeover, updated `spotHint`) | this run | `viewer/pages/picture-viewport.js:106-279`, `viewer/pages/picture.js:98-99` | `node --check viewer/pages/picture-viewport.js viewer/pages/picture.js`, `npm --prefix viewer run test:browser -- app-picture-zoom.spec.js` (T2) |
| §3 Selection rectangle and overlay styling (`touch-action: manipulation` + `user-select: none` on inline `.spot-layer`, `.spot-rect` styling with `--spot-inv-scale`, `.picture-viewport .spot-layer { touch-action: none; }`) | this run | `viewer/pages/thread.css:476-480`, `viewer/pages/picture.css:43-46` | `npm --prefix viewer run test:browser -- app-spot-comment.spec.js app-picture-zoom.spec.js` (T2, T4) |
| §4 Protocol and user guide updates (`lead.md`, `designer.md`, `docs/guide/asides-diagrams-mockups.md` with verified `Source:` citations, `docs/guide/README.md` verified matching) | this run | `protocol/app/lead.md:1061-1063`, `protocol/app/designer.md:44`, `docs/guide/asides-diagrams-mockups.md:23-35` | `node --test machine/test/name-guard.test.js`, `Source:` line check in `reports/T3.md`, protocol review check (`CONTRIBUTING.md:97`) |
| §5 Browser tests (inline forward/reverse rect, 4-edge clamping, <6 px vs no-move release, zero-area collapse, switching selection preserves draft, mid-drag redraw cancel, inline phone touch scroll vs tap, picture page rect, updated hints, desktop/phone spot drag, background/Space/middle-button pan, two-finger pinch in both orders, Cancel/dblclick) | this run | `viewer/test/app-spot-comment.spec.js:15,325,558-656`, `viewer/test/app-picture-zoom.spec.js:455-515,723-758` | `npm --prefix viewer run test:browser -- app-spot-comment.spec.js app-picture-zoom.spec.js` (Chromium + Firefox) |

## Deviations from plan

None.

## Routers

None — this change moved no ownership and no router named a file whose role changed (`viewer/AGENTS.md:59` still accurately describes `pages/picture-viewport.js`).

## Validation evidence

### Syntax & Viewer Node unit suite (T1)

```text
$ node --check viewer/pages/diagram.js viewer/pages/picture-viewport.js viewer/pages/picture.js
exit 0

$ node --test viewer/test/*.test.js
# tests 1304
# suites 0
# pass 1304
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

### Protocol & name-guard check (T3)

```text
$ node --test machine/test/name-guard.test.js
✔ detector recognizes name checks across lines
✔ tool names do not dispatch outside connectors
ℹ tests 2
ℹ pass 2
ℹ fail 0
```

Protocol review (`CONTRIBUTING.md:97`): `protocol/app/lead.md:1061-1063` and `protocol/app/designer.md:44` both name `at x=<x>, y=<y>` (point) and `at x=<x1>..<x2>, y=<y1>..<y2>` (rectangle) and require passing the location line verbatim. All `Source:` citations in `docs/guide/asides-diagrams-mockups.md` were verified against their target lines (`docs/plans/mockup-rect-comment/reports/T3.md`).

### Browser tests in Chromium and Firefox (T2 + T4)

```text
$ npm --prefix viewer run test:browser -- app-spot-comment.spec.js app-picture-zoom.spec.js
  2 skipped (CDP-only trusted touch tests skipped in Firefox, matching existing fixture)
  128 passed (2.2m)

$ npm --prefix viewer run test:browser -- app-spot-comment.spec.js -g "inline drag clamps edges"
  ✓  1 [chromium] › inline drag clamps edges and switching selection preserves the draft (1.4s)
  ✓  2 [firefox] › inline drag clamps edges and switching selection preserves the draft (2.6s)
  2 passed (4.7s)
```

Check Once Built #1: `app-picture-zoom.spec.js:725-741` verified middle-button drag panning in spot mode in both Chromium and Firefox, confirming panning moves the viewport without placing a mark or cancelling spot mode and `defaultPrevented` is true on middle-button `pointerdown`/`mousedown`/`auxclick`.

## Known gaps / residual risks

- Trusted multi-touch / inline touch-scroll gestures in Playwright use CDP (`context.newCDPSession`) and are skipped in Firefox where CDP is unavailable (`app-spot-comment.spec.js:641`, matching existing `app-picture-zoom.spec.js:406`); Firefox touch drag and pinch takeover are covered via synthetic pointer events.

## Remediation rounds

*(None yet.)*
