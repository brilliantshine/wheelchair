# Remediation 1 — Verification Attempt 1 Gaps

## Verbatim Gap List

From `wc-495e9a4cef51-verifier-5` (`gpt-6.2-sol`; `wc-495e9a4cef51-verifier-3` on `claude-opus-5-5` returned `VERDICT: PASS` with 0 gaps):

- `GAP: Spec §1, phone spot-comment mockup — At 390 × 844, Download stays beside Download HTML in the build. The approved mockup puts it on its own row. The built canvas starts 44 px higher, and the comment field is 81 px tall versus the approved 58 px. This comparison uses the Spec’s explicit Send label and hidden composer hint.`
- `GAP: Spec §§1 and 5, existing form and plain HTML layout — The new phone styles move Download from the right edge to the left and shift the artifact area down 6 px for both formats. Chromium reproduced the change at 390 × 844 by swapping only the picture stylesheet from the comparison commit.`

## Remediation Tasks

### R1-1 — Scope phone viewport styles so forms/HTML stay unchanged and match phone spot textarea height

- **Plan slug:** `artifact-zoom-pan`
- **Task id:** `R1-1`
- **Provider:** `claude` (`standard`, same provider that built T1 and T4)
- **Ownership boundary:** `viewer/pages/picture-viewport.js`, `viewer/pages/picture.css`, `viewer/test/app-picture-zoom.spec.js`, `docs/plans/artifact-zoom-pan/reports/R1-1.md`
- **Objective:**
  1. Fix GAP 2: In `viewer/pages/picture-viewport.js`, add class `has-viewport` to `bodyEl.closest('.picture-page')` on `attach()` and remove it in `destroy()`. In `viewer/pages/picture.css`, scope `.picture-bar h1 { flex: 1 1 auto; }` and the `@media (max-width: 600px)` `.picture-page` / `.picture-bar` / `#download-html` / `#download` overrides to `.picture-page.has-viewport` so forms, plain HTML, and graphs retain their exact pre-change layout at both desktop and 390×844 phone widths (right-aligned `#download`, original 12px 16px padding, original bar height).
  2. Fix GAP 1 (textarea height): In `viewer/pages/picture.css`, set `height: 58px; min-height: 58px;` on `.picture-body.is-viewport > .spot-box .spot-text` so the spot comment field matches the agreed `58px` height in `mockup-phone-spot.html`. Do NOT artificially wrap `Download` onto an orphan third row — fitting `Cancel spot comment`, `Download HTML`, and `Download` on one row is a natural result of the app's `.btn.small` padding and gives 44px more canvas space.
  3. Add a phone (`390x844`) regression assertion in `viewer/test/app-picture-zoom.spec.js` confirming form and HTML artifacts do NOT have `.has-viewport` and keep `#download` right-aligned (`margin-left: auto`, right edge aligned with `.picture-bar` right edge).
- **Validation:**
  - `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js test/app-screenshot-view.spec.js test/app-mockups.spec.js test/app-pictures.spec.js`
  - `node --test machine/test/name-guard.test.js`
