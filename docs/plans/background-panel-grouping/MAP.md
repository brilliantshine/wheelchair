# Background panel grouping map

Checked against `ac4a08c79fc0d99d3c2c648dd41a4ed674b30d87` (origin/main); source paths and detailed selector inventory are in [background-panel-surfaces.md](../../maps/background-panel-surfaces.md).

```text
image loaded or previewed -> html.background-active -> shared and Settings surface selectors
                                                  -> separate headings, groups and controls
image removed -> active class removed -> ordinary boxes and page layout
```

The layer alone receives image opacity; surfaces are selected independently and use theme colors (`viewer/pages/background.js:13`; `viewer/pages/background.css:5`). Settings creates a heading and block hosts for nine categories, with different wrappers per block; model sections group headings with content, but category, Theme and Background headings have independent surfaces, and Project/Shared tools surface each direct `.pt` child (`viewer/pages/settings.js:11`, `:1029`, `:3492`; `viewer/pages/theme-editor.js:136`; `viewer/pages/settings.js:2888`, `:3403`; `viewer/pages/background.css:48`; `viewer/pages/settings.css:310`, `:486`).

New thread's title, form and Saved directories are siblings and become three separate boxes (`viewer/pages/new.html:15`; `viewer/pages/background.css:14`). Features section and stage heads, Agents heading/title/count/legend, and thread labels also get distinct surfaces (`viewer/pages/features.js:140`; `viewer/pages/agents.js:164`; `viewer/pages/background.css:17`, `:39`).

Existing tests check opaque surfaces, image opacity, selected radii/padding and overflow, but the Settings test's explicit category loop omits Shared tools and does not assert grouping geometry (`viewer/test/background-settings-surfaces.spec.js:34`; `viewer/test/background-rendering.spec.js:107`). The Settings source comment says eight categories even though the array has nine (`viewer/pages/settings.js:3`, `:11`).

Not looked at: server-side image persistence and validation, all ordinary page styles, or runtime geometry beyond the cited tests.
