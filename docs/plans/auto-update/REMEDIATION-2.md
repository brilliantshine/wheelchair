# Remediation 2 — `auto-update` (Full-run failure)

Full-run on verified commit `cf1156fb7769c0383837aa2a92b29626208d49d0` passed 7 of 8 suites (`viewer-node`, `machine`, `test-support`, `sensitivity`, `codex`, `install`, `sudo-helper`) and 2047 of 2049 browser tests, with 2 failures in one test file:

- **Failed commit:** `cf1156fb7769c0383837aa2a92b29626208d49d0`
- **Failing test file:** `viewer/test/background-settings-surfaces.spec.js`
- **Retry command:** `npm --prefix viewer run test:browser -- background-settings-surfaces.spec.js`

## GAP (verbatim)

- `Full-run failure (viewer-browser): [chromium] and [firefox] viewer/test/background-settings-surfaces.spec.js:122:3 › all Settings categories group content in solid panels with clear gutters on phone — expect(locator('.cat-link')).toHaveCount(Object.keys(OWNERS).length) expected 8, received 9 because the new 'updates' Settings category is missing from OWNERS and NESTED in viewer/test/background-settings-surfaces.spec.js.`

## Remediation tasks

### R2-1
- **Owner:** Claude worker (`--provider claude`, `--tier standard`)
- **Ownership boundary:** `viewer/test/background-settings-surfaces.spec.js`, `viewer/pages/settings.css` (only if needed for background surface opacity), `docs/plans/auto-update/reports/R2-1.md`
- **Objective:** Add `updates` to `OWNERS` and `NESTED` in `viewer/test/background-settings-surfaces.spec.js` (and adjust `viewer/pages/settings.css` only if `updates` fails any solid-panel / gutter / bare-surface check over a custom background image).
- **Validation:**
  - `npm --prefix viewer run test:browser -- background-settings-surfaces.spec.js`
  - `npm --prefix viewer run test:browser -- app-updates.spec.js`
  - `node --test machine/test/name-guard.test.js`
