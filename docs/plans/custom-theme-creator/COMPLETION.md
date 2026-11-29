---
slug: custom-theme-creator
date: 2026-11-29
implemented-by: standard / gpt-6.1-terra (T1, T2, T4, T5), standard / claude-sonnet-5-5 (T3)
verified-by: []
---

# Completion Report — Custom Theme Creator

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| §1 Data shape, `DEFAULT` frozen with `custom: []`, exports (`MAX_CUSTOM_THEMES`, `CUSTOM_ID_RE`, `normalizeTheme`, `handle`), `settings.js` defaults | this run | `viewer/app/theme.js:3-10`, `viewer/app/settings.js:67` | `node --test viewer/test/theme.test.js` (tests 6, 7, 11) |
| §1 Custom theme validation (`0..24`, unique `CUSTOM_ID_RE`, exact keys, trimmed 1–40 non-control `name`, lowercase 6-digit hex `dark`/`light`) & `normalizeTheme` backward compatibility / missing-custom fallback | this run | `viewer/app/theme.js:12-60` | `node --test viewer/test/theme.test.js` (tests 7, 11) |
| §1 `GET`/`PUT /wheelchair/api/settings/theme` (32 KiB limit / 413, 4-key legacy preserving `custom`, 5-key payload, queued revision check, deep-equality no-op, 409 conflict) | this run | `viewer/app/theme.js:62-128` | `node --test viewer/test/theme.test.js` (tests 6, 11) |
| §1 & §6 `viewer/app/API.md` documentation for `custom`, 32 KiB limit, 4-key & 5-key `PUT` | this run | `viewer/app/API.md:240-242` | Inspected in T1 diff review |
| §2 `deriveSurfaces` with exact formulas & bidirectional `accessibleText` readability floors (4.5:1 / 3.0:1) | this run | `viewer/pages/theme-palette.js:273-286` | `node --test viewer/test/theme.test.js` (test 8) |
| §2 `extractCoreColors`, `evaluateCustomContrast` (`Math.min` border check), `MAX_CUSTOM_THEMES`, `CUSTOM_ID_RE` | this run | `viewer/pages/theme-palette.js:287-299` | `node --test viewer/test/theme.test.js` (test 10) |
| §2 `resolveTheme` for custom themes (68 vars, `semanticMode` from `luminance(core.bg)`, bidirectional `accessible` for custom accent/graph, fallback to `'default'`, built-in presets unchanged) | this run | `viewer/pages/theme-palette.js:340-368` | `node --test viewer/test/theme.test.js` (tests 2–5, 9) |
| §3 Client `theme.js` full-metadata `wc-theme-v1` cache, `valid()`/`acceptMetadata()` deep-equal `custom`, `current()` `prefersLight`/`resolvedMode`, media `change` `apply`+`notify`, `preview`/`release` | this run | `viewer/pages/theme.js:8-82` | `npm --prefix viewer run test:browser -- theme-editor.spec.js theme-rendering.spec.js` (106/106 Chromium & Firefox) |
| §4 Polarity-aware Accent row, `baseSaved`/`baseRevision`, `Reset` enablement, `subscribe` OS-flip without clobbering `hexText`/`hexError` | this run | `viewer/pages/theme-editor.js:48-70, 597-615` | `theme-editor.spec.js` (Chromium & Firefox) |
| §4 Custom themes row (3-color preview bar, `textContent`, checkmark, `Edit`/`Delete`, `+ New theme`, 24-cap, Decision #10 single-flow disable & hint) | this run | `viewer/pages/theme-editor.js:429-475` | `theme-editor.spec.js` (Chromium & Firefox) |
| §4 Inline Delete confirmation (`v.deleteConfirm` snapshot, outer controls disabled except `Confirm delete`/`Cancel`/`Reset`, `v.saving` locks all, `200`/`409`/error recovery, active delete -> `'default'`) | this run | `viewer/pages/theme-editor.js:139-170, 460-474` | `theme-editor.spec.js` (Chromium & Firefox) |
| §4 Inline Custom Theme Creator (immediate preview on open, outer controls disabled except `Reset`, `v.saving` locks all, name validation, `Start from preset`, `Dark`/`Light` variant toggle, 5 pickers + contrast lines, live preview strip, `Load latest & retry` with deleted/edited notices, `Save theme` slug ID / in-place edit / conditional accent clear, `discard()`) | this run | `viewer/pages/theme-editor.js:58-65, 172-427` | `theme-editor.spec.js` (Chromium & Firefox) |
| §4 `.theme-low-contrast` legibility safeguard (local token overrides + explicit `color: var(--ink);` on `.theme-box.theme-low-contrast`, preview strip inline vars) | this run | `viewer/pages/theme-editor.js:477-495`, `viewer/pages/settings.css:558-571` | `theme-editor.spec.js` (all-white & all-black Dark palettes >= 4.5:1) |
| §4 Responsive desktop (`> 700px`) & phone (`<= 700px`, `.theme-box` flex column, open creator `order: -1`) layout matching agreed mockups | this run | `viewer/pages/settings.css:505-596` | `theme-editor.spec.js` (`1280×900` & `390×844` layout tests) + desktop/phone screenshots posted |
| §6 Router updates in `viewer/AGENTS.md` | this run | `viewer/AGENTS.md:25-30` | Inspected in T3 diff review |
| §7 Validation suites (Node unit tests, Chromium & Firefox browser tests, `browser.spec.js`, `name-guard.test.js`) | this run | `viewer/test/theme.test.js:77-202`, `viewer/test/theme-editor.spec.js:66-600`, `viewer/test/theme-rendering.spec.js:827-868` | All 4 commands executed and passed (below) |

## Deviations from plan

None.

## Routers

- `viewer/AGENTS.md` (`lines 25–30`): Updated file-role entries for `app/theme.js`, `pages/theme-palette.js`, `pages/theme.js`, and `pages/theme-editor.js` to reflect custom theme storage, derivation, caching, and editor support. No ownership moved between directories.

## Validation evidence

### 1. `node --test viewer/test/theme.test.js`
```text
✔ parse colors and contrast inks (1.237151ms)
✔ palette contrast matrix (151.216241ms)
✔ default dark tokens and spinner colors (0.329201ms)
✔ graph default dark tokens and custom accents (2.74969ms)
✔ graph token and contrast matrix (149.871693ms)
✔ theme API saves, conflicts, validates and preserves settings (150.930072ms)
✔ normalizeTheme validates and clones custom metadata (0.825723ms)
✔ derived surfaces match reference colors and contrast floors (6.173071ms)
✔ custom palettes resolve with accessible accent and graph colors (22.721908ms)
✔ core extraction returns independent values and contrast warnings use both surfaces (0.560143ms)
✔ theme API validates custom themes, legacy saves and body boundaries (108.814914ms)
ℹ tests 11
ℹ suites 0
ℹ pass 11
ℹ fail 0
```

### 2. `npm --prefix viewer run test:browser -- theme-editor.spec.js theme-rendering.spec.js`
```text
Running 106 tests using 2 workers
  106 passed (55.5s)
```
(Both Chromium and Firefox via `viewer/test/firefox-specs.js`.)

### 3. `npm --prefix viewer run test:browser -- browser.spec.js`
```text
Running 122 tests using 2 workers
  122 passed (1.1m)
```

### 4. `node --test machine/test/name-guard.test.js`
```text
✔ detector recognizes name checks across lines (5.108661ms)
✔ tool names do not dispatch outside connectors (191.92654ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
```

## Known gaps / residual risks

- All 4 Accepted Risks recorded in `PLAN.md` (`review-round-3`, `review-round-4`, `review-round-6`).
- Full repo test run (`bash test-support/full-run.sh`) will be run on the verified commit during verification and its `summary.txt` pasted here before reporting done.

## Remediation rounds

*(None yet.)*
