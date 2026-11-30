# Remediation 1 — `auto-update`

Verification attempt 1 (`ada1daaad58d1e49010906424f2946d49d349b43`) returned PASS from Claude (`wc-e2552a8c5239-verifier`) and FAIL with 4 GAPs from GPT (`wc-e2552a8c5239-verifier-2`).

## Merged GAP list (verbatim)

- `GAP: Spec §4 restart handling — Clicking **Update now** while the hub machine is already unreachable shows “Restarting wheelchair…” and disables both actions for up to 90 seconds. The update never started, and the UI hides the actionable connection error. — Isolated browser reproduced POST /run → 200, state: error → Restarting wheelchair… at viewer/app/auto-update.js:79 and viewer/pages/settings.js:3497.`
- `GAP: Spec §4 desktop mockup — The mid-turn confirmation appears as an amber alert directly below the status card. The approved layout gives it a separate heading and a neutral card. The failed-update status also omits the available target version shown in the mockup. — viewer/pages/settings.js:3554, viewer/pages/settings.js:3584, and the desktop screenshot pair below.`
- `GAP: Spec §4 mobile mockup — The selected Main segment is about 23 px wider and the **Update now** button is about 12 px narrower than in the approved layout, shifting both adjacent controls. — viewer/pages/settings.css:650 and the mobile screenshot pair below.`
- `GAP: repo law CONTRIBUTING.md:95 — The new spec checks horizontal overflow at phone width but is absent from Firefox’s test list. — viewer/test/app-updates.spec.js:303, viewer/test/firefox-specs.js:3.`

Note on GAP 2: Spec §4 (`PLAN.md:283`) explicitly specifies an inline mid-turn `.alert` warning banner with **Update anyway** and **Cancel** buttons, so the `.alert` banner follows the Spec over the static mockup; the failed-update subtitle omission (`Update available: <target>`) is fixed in R1-1.

## Remediation tasks

### R1-1 (GAPs 1 & 2)
- **Owner:** Claude worker (`--provider claude`, `--tier standard`)
- **Ownership boundary:** `viewer/pages/settings.js`, `viewer/test/app-updates.spec.js`, `docs/plans/auto-update/reports/R1-1.md`
- **Objective:**
  1. In `viewer/pages/settings.js` (`updateAction`), do not turn a `POST /wheelchair/api/settings/updates/run` response with `machine_unreachable: true` (HTTP 200 `state: 'error'`) into `state: 'updating'` / `"Restarting wheelchair…"`. Call `applyUpdates(result, ticket)` directly so an unreachable hub machine immediately shows the `"Update status unavailable"` error alert and keeps actions usable.
  2. In `viewer/pages/settings.js` (`updateSubtitle`), when `s.state === 'error' && s.update_available && (s.target_label || s.target_sha)`, append ` · Update available: ${s.target_label || s.target_sha.slice(0, 7)}` to the subtitle.
  3. Add Playwright test coverage in `viewer/test/app-updates.spec.js` for clicking **Update now** while the hub machine is unreachable (`POST /run` returning `200` with `state: 'error', error_phase: 'status', machine_unreachable: true` shows the error immediately without `"Restarting wheelchair…"` and keeps buttons enabled) and for the failed-update subtitle showing the available target version.
- **Validation:** `npm --prefix viewer run test:browser -- app-updates.spec.js`, `node --test machine/test/name-guard.test.js`

### R1-2 (GAP 3)
- **Owner:** Claude worker (`--provider claude`, `--tier light`)
- **Ownership boundary:** `viewer/pages/settings.css`, `docs/plans/auto-update/reports/R1-2.md`
- **Objective:**
  1. In `viewer/pages/settings.css:650`, change `[data-block="updates"] .seg-radio button` from `flex: 1 1 auto;` to `flex: 1 1 0;` so both channel segments (`Main (latest changes)` and `Releases only`) have equal 50/50 width matching `mockup-updates-mobile.html` (`.seg span { flex: 1 }`).
  2. In `viewer/pages/settings.css`, add `.panel [data-block="updates"] .status button.primary { min-height: 34px; padding: 6px 14px; }` matching `mockup-updates-mobile.html`'s primary button width/padding.
- **Validation:** `npm --prefix viewer run test:browser -- app-updates.spec.js`, `node --test machine/test/name-guard.test.js`

### R1-3 (GAP 4)
- **Owner:** Claude worker (`--provider claude`, `--tier light`)
- **Ownership boundary:** `viewer/test/firefox-specs.js`, `docs/plans/auto-update/reports/R1-3.md`
- **Objective:** Add `'app-updates.spec.js', // Horizontal scroll containment at phone width.` to `viewer/test/firefox-specs.js` per `CONTRIBUTING.md:95`, and verify `app-updates.spec.js` passes in both Chromium and Firefox.
- **Validation:** `npm --prefix viewer run test:browser -- app-updates.spec.js`, `node --test machine/test/name-guard.test.js`
