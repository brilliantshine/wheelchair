# Remediation 1 — `background-panel-grouping`

## Gap list (verbatim from Verification Attempt 1)

- `GAP: §1 Background stale banner — A two-tab edit showed the banner with --warn-bg instead of the specified --bg. The banner stayed opaque and remained a direct child of the Background block. [CSS](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-0a59ff683569-verifier/viewer/pages/settings.css:31) · [Screenshot](/tmp/wc-background-verifier.zmdcxt/settings-chromium-stale.png)`

*(Note: Verification Attempt 1 also listed 5 mockup-placeholder differences on untouched pre-existing app layout/content — Settings sidebar per-link `--panel`, Accounts y-offset, New thread desktop/phone height from existing Verification/Attach fields, Agents 380px detail pane, and Features 952px Needs you card width. The lead confirmed all 5 are out-of-scope mockup simplifications and must not be altered.)*

## Task R1 — Background stale banner `--bg` surface

- **Objective:** Under `.background-active`, give `.block[data-block="background"] > .stale-banner` an opaque `var(--bg)` background (matching Spec §1) while keeping it a direct child of `.block[data-block="background"]` and keeping plain-mode `--warn-bg` untouched. Add a browser test asserting that when the Background stale banner is visible over a custom background image, its computed background matches `--bg` (and stays a direct child of `.block[data-block="background"]`).
- **Ownership boundary:** `viewer/pages/settings.css`, `viewer/test/background-editor.spec.js`, `viewer/test/background-settings-surfaces.spec.js`, `docs/plans/background-panel-grouping/reports/R1.md`
- **Lane:** `standard` / `claude-sonnet-5-5`
- **Validation:**
  ```bash
  npm --prefix viewer run test:browser -- background-settings-surfaces.spec.js background-editor.spec.js
  node --test machine/test/name-guard.test.js
  ```
