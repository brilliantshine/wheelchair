# Remediation 1 — graph-viewer-theme

## Verbatim gaps entering remediation

- `GAP: Visible selection with extreme custom accents — In Default Light with #f8ffff, selecting a done node changes its fill from #ffffff to #feffff at 1.002:1 and leaves its green stroke and stroke width identical. The box gives almost no visible indication of selection in Chromium or Firefox — viewer/pages/theme-palette.js:299, viewer/index.html:156, /tmp/wc-graph-verifier.1FV48q/embedded.log`
- `GAP: repo law CONTRIBUTING.md:50 — The completion report cites line 84 for the Default Dark contrast exemptions. The exemptions are at line 63 — docs/plans/graph-viewer-theme/COMPLETION.md:30, viewer/test/theme.test.js:63`

*(The other three GPT verifier GAPs — Default Dark exemptions already directed by lead during T1, and desktop/phone mockup differences from pre-existing viewer controls/copy/layout preserved by §5 Non-goals — were recorded in `PLAN.md` Accepted Risks with round `verification-1`.)*

## Tasks

### R1-1: Fix near-background selected node fill contrast (`theme-palette.js`, `theme.test.js`)
- **Provider:** `gpt` (same provider that built T1)
- **Ownership boundary:** `viewer/pages/theme-palette.js`, `viewer/test/theme.test.js`, `docs/plans/graph-viewer-theme/reports/R1-1.md`
- **Objective:** Replace the strict `derived['--accent-soft'] === nodeBg` fallback check in `buildGraphVars()` (`viewer/pages/theme-palette.js:299`) with `contrast(derived['--accent-soft'], nodeBg) < 1.05` so near-white/near-background custom accents (like `#f8ffff` in Default Light, which produced `#feffff` at 1.002:1) fall back to `surfaces['--panel']` (dark) or `surfaces['--panel-2']` (light), ensuring visible selection fill contrast (>= 1.05:1) on `done` and `needs-you` nodes while preserving all 6 presets' default light accents unchanged. Add `#f8ffff` to the contrast/distinction assertions in `viewer/test/theme.test.js` and assert `contrast(vars['--graph-node-selected-bg'], vars['--graph-node-bg']) >= 1.05` for all non-Default-Dark combinations.
- **Validation:** `node --test viewer/test/theme.test.js` and `node --test machine/test/name-guard.test.js`

### R1-2: Fix line citation in `COMPLETION.md`
- **Owner:** sub-lead (direct doc fix)
- **Objective:** Update `docs/plans/graph-viewer-theme/COMPLETION.md:30` from `viewer/test/theme.test.js:84` to `viewer/test/theme.test.js:63`.
