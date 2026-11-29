# Graph viewer appearance and export

**Historical:** covered files changed since the checked commit; use [theme-creator-runtime](theme-creator-runtime.md) for the rechecked theme overlap. Other claims below have not been rechecked.

Checked against: `6fa184ffe3656cd352910dae8c157bd31b936936` (origin/main).
Files covered: `viewer/index.html`, `viewer/pages/theme-palette.js`, `viewer/pages/theme.js`, `viewer/pages/picture.html`, `viewer/pages/picture.js`, `viewer/pages/picture-export.js`, `viewer/pages/diagram.js`, `viewer/pages/aside.js`, `viewer/server.js`, `viewer/test/theme-rendering.spec.js`, `viewer/test/theme-editor.spec.js`, `viewer/test/app-picture-download.spec.js`, `viewer/test/browser.spec.js`, `viewer/test/firefox-specs.js`.

## Flow

A remembered browser opens a registered graph path or an archived graph at `/wheelchair/`; the server sends the same graph HTML, while a bare root redirects to Threads (`viewer/server.js:1810-1832`). Thread diagrams and aside entries build graph iframe URLs; Picture opens the same graph in a same-origin iframe and passes its document to the PNG exporter (`viewer/pages/diagram.js:22-24,160-166`; `viewer/pages/aside.js:57`; `viewer/pages/picture.js:19-23,46-50,129-149`). The graph page currently loads only its inline CSS and inline script, not theme assets (`viewer/index.html:1-6,221-245`).

```text
remembered browser -> graph URL -> index.html -> graph SVG
Thread / aside / Picture -> same graph iframe -> SVG
Picture Download -> iframe styles and background -> cloned SVG -> PNG canvas
```

The relevant portions of the older `viewer-appearance`, `viewer-serving`, and `mockup-viewer-flow` maps changed since their recorded commits; this map rechecks the graph/theme/export overlap, not their wider coverage.

## Graph appearance inventory

- Root defaults are `--bg #14161a`, `--panel #1c1f25`, `--panel-2 #23262d`, `--line #2a2f38`, `--ink #e6e8ec`, `--dim #8b929e`, `--graph-stroke #6b7280`, `--success #4ea87b`, `--danger #c4645f`, `--accent #5b9dd9` (`viewer/index.html:7-10`). The favicon independently hardcodes blue and white (`viewer/index.html:5`).
- Chrome uses those tokens for body, topbar, breadcrumbs, buttons, explanation, fatal and notification surfaces. Button hover is `#2b3542`, disabled opacity `.4`, active Select is accent on background; error is `#3a1f1f`/danger/`#f2d4d1`, polling notice `#2a2a1f`/`#8a8a4a`/`#e6e4c8` (`viewer/index.html:13-36,54-62,79-95,138-143`). Controls scroll horizontally on narrow screens; no custom scrollbar or focus rule, sidebar, inspector, or modal is defined in this page's stylesheet (`viewer/index.html:6-221`).
- Nodes use `#21252c` with graph stroke; selected boxes use `#2b3140` and accent; labels ink/dim, fork `#d8b45f`. Child badge uses `#2c3340` and accent, or dim for disabled; status tags and box strokes use accent/success/danger, with dashed in-progress and needs-you strokes (`viewer/index.html:105-136`). `.node.selected .node-box` and `.node.run-status-* .node-box` have equal specificity, so later status rules override selected stroke where both match (`viewer/index.html:111,134-136`).
- Edges use graph stroke; selected line and handle accent, sequence line dashed at `.85` opacity; handles start at 0 and hover/selection/label-hover makes them `.9`. Labels use dim and `#14161a` background, edge leaders graph stroke at `.6`; group dim opacity `.2`, region accent fill-opacity `.06` with line stroke, hover accent stroke (`viewer/index.html:145-168,180-200`). The marker path has `fill="var(--graph-stroke)"` independent of edge selection (`viewer/index.html:1252-1257,1573`). Sequence is represented by the edge rule; the stylesheet has no separate lifeline, activation bar, or message color rules (`viewer/index.html:6-221`).
- Detail panel uses panel/line and ink/dim, inferred text `#d8b45f`; overlap border and leader use accent, shadow black `.7`, leader opacity `.8`. Marquee is blue `rgba(91,157,217,.12)` with accent stroke (`viewer/index.html:205-220`). JS sets marker fill as above; other inline style assignments set display, font size and position rather than colors (`viewer/index.html:563-565,1144,1252-1257,1883-1885`). Selector specificity and composited opacity matter: adding `html[data-theme-mode="light"]` to a base rule can outrank selected/status rules (`docs/plans/theme-options/PLAN.md:403-412`).

## Theme and export

- Palette supplies six presets, each with dark/light surface tokens (`--bg`, panels 1–3, band, lines, inks, dim, figure, code-bg, idle), shared mode-specific good/warn/bad/terminal tokens, plus derived accent, ink, hover, hover-ink, soft, line, chip, vis, human, text and hi and spinner tokens (`viewer/pages/theme-palette.js:7-46,48-248,250-254,272-294`). `--accent-vis` is derived against seven palette surfaces at 3:1; text variants target 4.5:1. Default Dark with default blue takes a literal special case including `--accent-vis: #5b9dd9` (`viewer/pages/theme-palette.js:270-283`).
- Picture loads palette and theme synchronously before its styles (`viewer/pages/picture.html:1-16`). Theme validates cached `wc-theme-v1`, immediately applies it to root inline properties and mode/preset attributes, resolves system mode via media query, then fetches the authenticated hub setting; revision gating, storage events, focus/pageshow and visible polling propagate saved changes. Preview ownership is local to that window; a draft does not write localStorage or broadcast to frames (`viewer/pages/theme.js:3-51`). The graph currently loads none of this, so Picture theme changes do not change its frame (`viewer/index.html:1-6,221-245`).
- Assets are public, but root graph and app pages require remember-cookie authentication; token visits redirect without the token and set the cookie; settings API GET requires read auth (`viewer/server.js:7,1764-1780,1788-1793,1810-1832,2120-2132`).
- Export snapshots iframe SVG background first, then computed styles of every SVG descendant, removes pan/zoom transform, sets bbox plus 24px, serializes and draws at 2x capped at 8192; it fills canvas using that captured iframe background, falling back to iframe root `--bg` then `#14161a`. Form export instead reads Picture page palette (`viewer/pages/picture-export.js:5-9,34-86,159-165`). The background and computed styles are captured synchronously before image decoding, so both belong to the frame at export time (`viewer/pages/picture-export.js:50-85`).

## Tests

Theme rendering asserts a light Picture page still contains a dark graph and exports its dark background, alongside saved theme, contrast and pre-paint checks (`viewer/test/theme-rendering.spec.js:138-160,432-443,472-499`). Theme editor tests preview, system mode and cross-browser polling (`viewer/test/theme-editor.spec.js:65,168,194`). Picture download tests graph extent after pan/zoom and translucent group shading (`viewer/test/app-picture-download.spec.js:60-113`); `browser.spec.js` exercises graph rendering and geometry. All three browser specs are on the Firefox list (`viewer/test/firefox-specs.js:9,13-14,22`).

## What I did not look at

Actual browser rendering, calculated contrast of every combination, every graph interaction assertion, and unrelated app-page appearance. No tests were run for this documentation-only map.
