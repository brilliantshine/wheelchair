# Custom theme creator map

Checked against: `e261ceb2d82ba2f885367f7b9b71ab2d187134e1` (origin/main). Detailed flow, token inventory, consumers and test pointers: [theme runtime, editor and tests](../../maps/theme-creator-runtime.md). The older [appearance](../../maps/viewer-appearance.md), [graph](../../maps/graph-viewer-theme.md), and [Settings](../../maps/settings-page.md) maps are historical where their files changed.

```text
Settings You -> local draft -> palette resolution -> this page's CSS
                           -> PUT revision -> hub settings -> cache and other pages
                                  | conflict
                                409 -> Reset
```

- Storage currently holds exactly one selection `{mode,preset,accent,revision}`; six hardcoded preset IDs, null or lowercase six-digit accent and safe nonnegative revision are the whole normalized model. A PUT with extra fields fails, is limited to 4 KiB, and uses the shared settings-file queue and optimistic revision; an unchanged PUT does not increment it (`viewer/app/theme.js:3-11,12-18,32-49`; `viewer/app/settings.js:333`). Creating named, editable saved palettes therefore crosses the API, normalization, persistence and conflict boundary, not just the editor.
- Palette resolution selects one of six built-in dark/light surface sets, derives accent and graph tokens, and produces spinner URLs; browser validation and pre-paint cache also recognize only built-in IDs (`viewer/pages/theme-palette.js:7-46,249-254,272-319`; `viewer/pages/theme.js:3-7,20-27`). Surface tokens are `--bg`, `--panel`, `--panel-2`, `--panel-3`, `--band`, `--line`, `--line-2`, `--ink`, `--ink-2`, `--dim`, `--figure`, `--code-bg`, `--idle`; derived and semantic tokens are inventoried in the linked map. The existing accent contrast calculation assumes preset surfaces; arbitrary user-supplied foreground and background contrast is not checked (`viewer/pages/theme-palette.js:263-283`).
- The You editor snapshots the saved revision on first edit and applies a token-owned preview only in its window. It retains the draft across refreshes; Save writes the snapshot revision, and a 409 keeps the preview until Reset. Leaving You or pagehide discards it; a successful save after leaving still propagates (`viewer/pages/theme-editor.js:26-99`; `viewer/pages/settings.js:2860,3482`). Saved changes reach other windows and graph frames through cache, storage events and refresh; a draft does not (`viewer/pages/theme.js:20-51`; `viewer/test/theme-rendering.spec.js:794-817`).
- App and graph have Default Dark CSS fallbacks; graph and standalone doc bootstrap the palette, while terminal xterm stays hardcoded dark and graph export uses its frame's computed colors (`viewer/pages/app.css:12-23`; `viewer/index.html:4-9`; `viewer/doc.html:4-5`; `viewer/pages/term-view.js:170`; `viewer/pages/picture-export.js:34-63`). Theme node and Chromium/Firefox browser coverage is indexed in the linked map (`viewer/test/theme.test.js:9-87`; `viewer/test/firefox-specs.js:14-15`).

## What I did not look at

Every page's CSS and component color, every test assertion, actual rendering or accessibility of proposed colors, and unrelated Settings/background behavior. No tests were run for this documentation-only map.
