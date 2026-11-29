# Remediation 1 — Custom Theme Creator

## Verifier Gap List (Verbatim from Attempt 1)

- **Claude verifier (`wc-d94ac9388a7b-verifier`, `claude-opus-5-5`):** `VERDICT: PASS` (no gaps).
- **GPT verifier (`wc-d94ac9388a7b-verifier-2`, `gpt-6.2-sol`):** `VERDICT: FAIL`
  1. `GAP: Spec §1, revision conflicts — If another tab deletes the selected custom theme while the outer card has an unsaved preview, Save returns 400 Invalid theme metadata and skips the conflict recovery message — the isolated reproduction returned 400 for revision 1 after the deletion advanced the hub to revision 2. [viewer/app/theme.js:87]`
  2. `GAP: Spec §2, readable status colors — On the plan’s #b0b0b0 Dark palette, the creator’s warning text measured 1.01:1 and its success text measured 1.27:1 — the palette resolver selects dark status colors for that gray, and the creator uses them directly. [viewer/pages/theme-palette.js:347]`
  3. `GAP: Spec §3, cached palette validation — Rare path: a malformed cache entry with one accent,bg key passes the five-key palette check — the controller accepted metadata missing both colors and painted Default. [viewer/pages/theme.js:8]` *(Judged rare path per `realism.md` and recorded in `PLAN.md` Accepted Risks `verification-1`; not remediated.)*
  4. `GAP: Spec desktop mockup, 1280 × 900 — The built Theme card reverses the Color mode order to System, Light, Dark and places the creator about 64 px lower with the Theme headings aligned, clipping the creator actions.`
  5. `GAP: Spec phone mockup, 390 × 844 — The built Palette instruction wraps onto two lines and pushes the pickers and preview strip down. At the matched scroll position, the preview card falls below the viewport.`

*(Note on GAP 4 Color mode order: `System | Light | Dark` is the pre-existing `MODES` order in `viewer/pages/theme-editor.js` and existing tests; it is intentionally preserved. Vertical spacing in GAP 4 & GAP 5 is addressed together in `R1-3`.)*

---

## Tasks

### R1-1 — Check revision conflict (409) before 4-key preset membership (400)
- **Provider:** `gpt` (built T1/T4)
- **Ownership boundary:** `viewer/app/theme.js`, `viewer/test/theme.test.js`, `docs/plans/custom-theme-creator/reports/R1-1.md`
- **Objective:** In `viewer/app/theme.js` inside `hub.state.queued(...)`, check `if (body.revision !== current.revision) return send(response, 409, { error: 'Theme changed elsewhere', ...current });` BEFORE checking `if (!PRESETS.includes(body.preset) && !nextCustom.some(item => item.id === body.preset)) return send(response, 400, { error: 'Invalid theme metadata' });`. Add a regression test in `viewer/test/theme.test.js` reproducing a stale-revision 4-key `PUT` whose `preset` was deleted in another tab and asserting it returns `409 { error: 'Theme changed elsewhere', ...current }`.
- **Validation:** `node --test viewer/test/theme.test.js && node --test machine/test/name-guard.test.js`

### R1-2 — Use WCAG luminance midpoint for custom `semanticMode`
- **Provider:** `gpt` (built T2/T4) — runs after `R1-1` merges (shared `viewer/test/theme.test.js`)
- **Ownership boundary:** `viewer/pages/theme-palette.js`, `viewer/test/theme.test.js`, `docs/plans/custom-theme-creator/reports/R1-2.md`
- **Objective:** In `viewer/pages/theme-palette.js:347`, compute `semanticMode` for custom themes using the WCAG relative luminance midpoint (`luminance(core.bg) <= 0.179 ? 'dark' : 'light'`, where white vs black contrast crosses over) instead of `< 0.5`, so mid-light grays like `#b0b0b0` (`L = 0.434`) select readable light status colors (`--good-text`, `--warn`, `--bad-text`) instead of dark status colors (1.01:1 / 1.27:1). Add a regression assertion in `viewer/test/theme.test.js` verifying that the `#b0b0b0` Dark palette receives light status tokens with readable contrast (`>= 4.0:1` for `--warn` and `>= 4.5:1` for `--good-text` against `#b0b0b0`).
- **Validation:** `node --test viewer/test/theme.test.js && node --test machine/test/name-guard.test.js`

### R1-3 — Tighten creator vertical spacing on desktop (1280×900) and phone (390×844)
- **Provider:** `claude` (built T3) — parallel with `R1-1`
- **Ownership boundary:** `viewer/pages/settings.css`, `docs/plans/custom-theme-creator/reports/R1-3.md`
- **Objective:** Tighten vertical padding/spacing in `.theme-creator-row`, `.theme-creator`, `.theme-creator-head`, `.theme-creator-sub`, `.theme-pickers`, `.theme-creator-preview`, and `.theme-creator-actions` in `viewer/pages/settings.css` so that:
  1. On desktop (`1280×900`), the open creator and its `Cancel`/`Save theme` actions fit higher and more compactly inside the Theme card without clipping when aligned at the Theme heading.
  2. On phone (`390×844`), the Palette subtitle (`Edit each variant separately.`) fits neatly without excessive vertical push and the preview card sits comfortably in view with zero horizontal overflow (`scrollWidth <= clientWidth`).
- **Validation:** `npm --prefix viewer run test:browser -- theme-editor.spec.js`
