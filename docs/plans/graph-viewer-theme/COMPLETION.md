---
slug: graph-viewer-theme
date: 2026-11-28
implemented-by: standard / gpt-6.1-terra (T1), standard / claude-sonnet-5-5 (T2, T3)
verified-by:
  - round: 1
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1), standard / claude-sonnet-5-5 (T2, T3)
  - round: 1
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1), standard / claude-sonnet-5-5 (T2, T3)
  - round: 2
    lane: claude / claude-opus-5-5
    checks: standard / gpt-6.1-terra (T1, R1-1), standard / claude-sonnet-5-5 (T2, T3)
  - round: 2
    lane: gpt / gpt-6.2-sol
    checks: standard / gpt-6.1-terra (T1, R1-1), standard / claude-sonnet-5-5 (T2, T3)
---

# Completion Report — Theme the graph viewer and its PNG export

Written for a hostile reviewer: every claim checkable, no claim without evidence.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| §1.1 Leave `PRESETS`, `status`, and `deriveAccent()` (including `--accent-vis`) untouched | this run | `viewer/pages/theme-palette.js:7-284` (unchanged) | `node --test viewer/test/theme.test.js` (existing palette contrast matrix + default dark tests pass unchanged) |
| §1.2 `buildGraphVars()` called in `resolveTheme()`, literal Default Dark special case (`default` + `dark` + `#5b9dd9`) and non-Default-Dark contrast-derived `--graph-*` tokens & opacities | this run | `viewer/pages/theme-palette.js:285-318` | `node --test viewer/test/theme.test.js` (`graph default dark tokens and custom accents`, `graph token and contrast matrix`) |
| §2.1 Synchronous pre-paint `<script>` bootstrap (`theme-palette.js`, `theme.js`) in `<head>` before `<style>` | this run | `viewer/index.html:6-7` | `viewer/test/theme-rendering.spec.js:744` (pre-paint reload without flash), `:159-160` (Picture iframe light mode), `:782` (live Settings save to open Picture) |
| §2.2 Complete Default Dark `:root` fallback defaults for all base, semantic, and `--graph-*` tokens | this run | `viewer/index.html:9-29` | `viewer/test/theme-rendering.spec.js:761` (uncached first load with empty `localStorage` and blocked `/api/settings/theme` checks every stylesheet `var(--...)` against Default Dark palette) |
| §2.3 Flat selector specificity (no mode/preset-scoped element rules) | this run | `viewer/index.html:30-241` | `viewer/test/theme-rendering.spec.js:617` (`.node.run-status-needs-you .node-box` and `.node.run-status-done .node-box` strokes still win over `.node.selected .node-box` in light mode) |
| §2.4 Tokenized CSS rules in `viewer/index.html` (`#controls button:hover`, `#select-toggle.active` + `:hover`, banners, nodes, child badges, run-status tags & strokes, `--bad-text` for `needs-you`, edges/leaders/handles, group region, detail panel, marquee; single `var(--graph-stroke)` arrowhead marker untouched) | this run | `viewer/index.html:49-241`, `:1277` (marker unchanged) | `viewer/test/theme-rendering.spec.js:580,617,658,687,693`; `viewer/test/app-picture-download.spec.js`; `viewer/test/browser.spec.js` (Chromium + Firefox) |
| §3.1 Synchronous iframe-owned graph PNG export (`graphBackground`, `graphCanvas`) | pre-existing | `viewer/pages/picture-export.js:34-87` | `viewer/test/theme-rendering.spec.js:580,642,782`; `viewer/test/app-picture-download.spec.js` |
| §3.2 Update stale comment in `viewer/pages/picture-export.js:35-36` | this run | `viewer/pages/picture-export.js:35-36` | `node --test machine/test/name-guard.test.js` + code inspection |
| §4.1 Unit and WCAG 2.1 contrast tests across 6 presets × 2 modes × 13 edge accents | this run | `viewer/test/theme.test.js:33-95` | `node --test viewer/test/theme.test.js` (6/6 pass) |
| §4.2 Browser tests (Chromium + Firefox) covering light Picture + PNG export, separate node/edge selection + `.edge-leader` + `.detail.overlapping`/`.detail-leader`, run-graph `done`/`needs-you` + `#ffffff` accent, iframe-ownership PNG regression, Default Dark exact colors/opacities/`needs-you` `#e09a96`, Default Light `#ffffff`/`#000000` custom accents, standalone pre-paint reload + uncached fallback + live Settings save | this run | `viewer/test/theme-rendering.spec.js:3-6,156-160,474-813` | `npm --prefix viewer run test:browser -- test/theme-rendering.spec.js test/app-picture-download.spec.js test/browser.spec.js` (178/178 pass across Chromium + Firefox) |
| §5 Non-goals (no changes to main app CSS, Settings editor, `doc.html`, `signin.html`, `theme.js`, terminal, layout geometry, or arrowhead marker) | this run | Verified by `git diff 6fa184ff..HEAD --stat` (only `theme-palette.js`, `index.html`, `picture-export.js`, `theme.test.js`, `theme-rendering.spec.js`, `docs/maps/graph-viewer-theme.md`, and `docs/plans/graph-viewer-theme/`) | `git diff` + full suite |

## Deviations from plan

- **Literal Default Dark contrast exemptions in `viewer/test/theme.test.js`:** Preserving literal Default Dark colors verbatim (`#8b929e` `--dim`, `#5b9dd9` `--graph-status-in-progress`, and `#4ea87b` `--graph-status-done` on `#2b3140` `--graph-node-selected-bg`) yields 4.15:1, 4.50:1 (4.4983), and 4.46:1 respectively. Per lead direction during T1, exact Default Dark preservation takes precedence, and `viewer/test/theme.test.js:63` exempts those three pairs only for literal Default Dark while enforcing >= 4.5:1 on every other preset, mode, and accent combination.

## Routers

None — this change moved no ownership and no router (`AGENTS.md`, `viewer/AGENTS.md`) needed updating; existing file-to-role entries remain accurate.

## Validation evidence

### `node --test viewer/test/theme.test.js` (run on T1 branch before merge; exit 0)

```text
✔ parse colors and contrast inks (1.005905ms)
✔ palette contrast matrix (143.581789ms)
✔ default dark tokens and spinner colors (0.285627ms)
✔ graph default dark tokens and custom accents (2.606636ms)
✔ graph token and contrast matrix (127.514054ms)
✔ theme API saves, conflicts, validates and preserves settings (154.078098ms)
ℹ tests 6
ℹ suites 0
ℹ pass 6
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

### `node --test machine/test/name-guard.test.js` (run on T1 and T2 branches before merge; exit 0)

```text
✔ detector recognizes name checks across lines (5.115325ms)
✔ tool names do not dispatch outside connectors (185.856164ms)
ℹ tests 2
ℹ suites 0
ℹ pass 2
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

### `npm --prefix viewer run test:browser -- test/theme-rendering.spec.js test/app-picture-download.spec.js test/browser.spec.js` (run on merged T1+T2+T3; exit 0)

```text
Running 178 tests using 2 workers
  178 passed (1.3m)
```

### Full suite run (`bash test-support/full-run.sh`, exit 0)

```text
commit 1ea362cefa15e0d0e3d7d15e000439b81ef7ff89
suite viewer-browser exit 0 seconds 513
suite viewer-node exit 0 seconds 119
suite machine exit 0 seconds 130
suite test-support exit 0 seconds 28
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 23
suite install exit 0 seconds 50
suite sudo-helper exit 0 seconds 9
```

## Known gaps / residual risks

- Observed during T3 phone screenshot capture (not introduced by this change): on a 390px-wide **run** picture, the pre-existing "updated N min ago" header text squeezes the breadcrumb title to a few characters. This is layout geometry, explicitly out of scope for this color/theme plan (§5 Non-goals).

## Remediation rounds

### Remediation 1

- **R1-1 (`viewer/pages/theme-palette.js:299`, `viewer/test/theme.test.js:56-66`, standard / `gpt-6.1-terra`):** Replaced strict `derived['--accent-soft'] === nodeBg` check with `contrast(derived['--accent-soft'], nodeBg) < 1.05` so near-background custom accents like `#f8ffff` in Default Light fall back to `surfaces['--panel-2']` (`#edf0f4`, 1.14:1) instead of `#feffff` (1.002:1). Added `#f8ffff` to `graph token and contrast matrix` and asserted `>= 1.05` contrast between `--graph-node-selected-bg` and `--graph-node-bg` for every non-literal preset × mode × accent combination.
- **R1-2 (`docs/plans/graph-viewer-theme/COMPLETION.md`):** Fixed the Default Dark exemption line citation from `viewer/test/theme.test.js:84` to `viewer/test/theme.test.js:63`.
- **Validation re-run:** `node --test viewer/test/theme.test.js` (6/6 pass, exit 0) and `node --test machine/test/name-guard.test.js` (2/2 pass, exit 0).
