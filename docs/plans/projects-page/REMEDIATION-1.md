# Remediation 1 — `projects-page`

Verification attempt 1 checked commit `8068bc5ad423ccc2e01600032a8672783ce4a220` (`wc-39c41c57c986-verifier` Claude + `wc-39c41c57c986-verifier-2` GPT + starter `full-run.sh`).

## Merged Gap List

### Gaps going to remediation (4)

1. **`full-run.sh` (`viewer-browser`):** `viewer/test/background-settings-surfaces.spec.js:34` failed in Chromium and Firefox waiting for `#sections a[data-section="tools"]`, which was removed from Settings in Spec §4.
2. **Claude verifier:** `GAP: Mockup mockup-projects-settings-desktop.html / mockup-projects-settings-phone.html — In the Project tools section, the lede under the heading is clearly bigger and brighter than the mockup. The mockup shows a short dim 12px hint ("Tools available to agents working in this project."). The built page reuses Settings' .panel .lede, which is 14px in --ink-2, so the sentence outweighs the section heading on both desktop and phone. — viewer/pages/settings.css:16, viewer/pages/project-tools.js:155.`
3. **GPT verifier #1:** `GAP: Spec §2.2–2.3, canonical hub identity — Selecting a hostname-keyed project from the sidebar during a temporary /sessions failure can leave it selected under the raw hostname. After recovery, the sidebar shows a duplicate hub row, Work loses its cards, and Project tools remains bound to the raw hostname. — viewer/pages/projects.js:78, viewer/pages/projects.js:524.`
4. **GPT verifier #2:** `GAP: Spec §2.5, verification default reconciliation — A poll can acknowledge a revision while skipping verification reconciliation. When the hub commits a save and the connection drops before its response arrives, the radio rolls back and stays stale through later polls. In the reproduction, only a reload showed the committed value. — viewer/pages/projects.js:419, viewer/pages/projects.js:565.`

### Non-gaps (noted for record; out of Spec scope / non-goals)

- GPT verifier #3–#5 (Folder tools section, existing Needs you / stage card text format, unchanged shared phone nav layout): all explicitly preserved by Spec §1.2, §2.4, §3, and §5 (Non-goals), as confirmed by Claude verifier.
- `full-run.sh` pre-existing failures confirmed on `origin/main` (`5d097be2`): `sudo-helper/test/install-test.sh`, `machine/test/aside-turns.test.js:153`, `machine/test/harness-install.test.js:13`, `machine/test/kimi.test.js:166`, `viewer/test/app-slug.test.js:44,66` (reported to lead).

## Remediation Tasks

| # | Gap(s) | Objective | Ownership boundary | Provider / Tier | Validation |
|---|---|---|---|---|---|
| R1 | #2, #3, #4 | Style bound-mode Project tools `.lede` as 12px dim hint in `views.css`; normalize raw-hostname `selection.machine` on `/sessions` recovery in `projects.js`; avoid advancing `lastSettingsRev` when `verification` reconciliation is skipped (and clear on failed save) in `projects.js` | `viewer/pages/views.css`, `viewer/pages/projects.js` | `claude` / `standard` | `node -c viewer/pages/projects.js` |
| R2 | #1, #3, #4 | Update `viewer/test/background-settings-surfaces.spec.js` (remove `#tools`, cover `shared-tools`), and add regression tests for raw-hostname sidebar selection recovery (`app-views.spec.js`) and dropped-response verification save reconciliation (`app-verification-options.spec.js`) | `viewer/test/background-settings-surfaces.spec.js`, `viewer/test/app-views.spec.js`, `viewer/test/app-verification-options.spec.js` | `gpt` / `standard` | Targeted Playwright specs (Chromium + Firefox) |
