# Map: graph viewer theme

The graph HTML supplies its own dark CSS and is used both standalone and in same-origin Thread, aside and Picture frames. Picture's exporter snapshots the graph iframe's computed SVG and background, so changing the frame's theme also changes what the exporter sees (`viewer/index.html:1-10,101-105`; `viewer/pages/diagram.js:22-24,160-166`; `viewer/pages/aside.js:57`; `viewer/pages/picture.js:46-50`; `viewer/pages/picture-export.js:37-85`). The detailed current inventory, palette and tests are in [graph viewer appearance and export](../../maps/graph-viewer-theme.md).

```text
saved theme -> pre-paint cache / hub sync -> graph frame -> SVG colors
Picture Download -> frame background + computed SVG -> PNG
```

The first arrow is the intended connection: the graph does not currently load the theme scripts (`viewer/index.html:1-6,221-245`; `viewer/pages/theme.js:20-51`). Local preview belongs to its own window and does not broadcast a draft; saved changes use storage and polling (`viewer/pages/theme.js:20-25,37-46`).

## Review checklist carried forward

- Rounds 1–3: replace literal dark graph fills, raw accent text, active and inactive toolbar hover, inferred amber, status mappings and dark banner slabs for light mode; graph export must capture the graph iframe's background rather than Picture's (`docs/plans/theme-options/PLAN.md:289-290,316,336-338`).
- Rounds 4–5: preserve Default Dark node outline/fill, selected fill, child badge, marquee, hover and banners; check visible non-text accent cues, selected edge opacity and handle, light/dark preset contrast and extreme white/black accents. Existing dark danger on the node fill was measured at 3.91:1 (`docs/plans/theme-options/PLAN.md:357-363,379-385`).
- Round 6: Default Dark special case needs `--accent-vis`; shared warning/accent and sequence-opacity changes can break exact Default Dark; uncached first load needs complete `:root` fallbacks; a light-scoped base node selector can outrank selected and status strokes; `.9` handle and `.8` detail leader opacity can defeat 3:1 with white accent; dark danger fails on non-default dark presets too (`docs/plans/theme-options/PLAN.md:403-412`). This follow-up must resolve those conflicts rather than assume the removed earlier spec already did.
- The later parent-plan fix already uses iframe-owned export background, with a dark-graph/light-Picture pixel test; update its expectation when graph theming changes, and test frame/parent changes at export time (`docs/plans/theme-options/PLAN.md:433`; `viewer/pages/picture-export.js:37-62`; `viewer/test/theme-rendering.spec.js:472`).

## What I did not look at

Actual rendered contrast or timing, every interaction test, and unrelated app-page appearance. No tests were run for this documentation-only map.
