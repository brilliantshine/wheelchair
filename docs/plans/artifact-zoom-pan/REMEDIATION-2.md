# Remediation 2 — Verification Attempt 2 Gap

## Verbatim Gap List

From `wc-495e9a4cef51-verifier-7` (`gpt-6.2-sol`; `wc-495e9a4cef51-verifier-6` on `claude-opus-5-5` returned `VERDICT: PASS` with 0 gaps):

- `GAP: Spec §§1 and 5, existing artifact layout — A browser pinch at 390 × 844 shrinks the form and plain HTML artifact areas from 724 px to about 83 px, and the embedded graph from 724 px to about 114 px. All three retain their 724 px layout height under the same gestures with the comparison commit’s picture page assets. The resize handler applies the spot composer’s keyboard workaround to every picture page.`

## Remediation Tasks

### R2-1 — Scope `--picture-vh` / `100dvh` height and `visualViewport` resize handler to viewport picture pages

- **Plan slug:** `artifact-zoom-pan`
- **Task id:** `R2-1`
- **Provider:** `claude` (`standard`, same provider that built T1 and T4)
- **Ownership boundary:** `viewer/pages/picture.css`, `viewer/pages/picture.js`, `viewer/test/app-picture-zoom.spec.js`, `docs/plans/artifact-zoom-pan/reports/R2-1.md`
- **Objective:**
  1. In `viewer/pages/picture.css`, restore `.picture-page` to its exact pre-change rule (`height: calc(100vh - var(--nav-h, 48px));`, no `100dvh`, no `--picture-vh`, no `overflow-y: auto`), and apply `height: calc(var(--picture-vh, 100dvh) - var(--nav-h, 48px)); overflow-y: auto;` ONLY to `.picture-page.has-viewport`.
  2. In `viewer/pages/picture.js`, guard the `visualViewport` `resize` handler so it only sets `--picture-vh` when `.picture-page.has-viewport` is active (i.e., never on forms, plain HTML, or graphs), or only bind it when mounting `WCPictureViewport`.
  3. In `viewer/test/app-picture-zoom.spec.js`, add a regression assertion on form, plain HTML, and graph picture pages at `390x844` verifying that `--picture-vh` is not set on `visualViewport` resize and `#picture` retains its full height (`724px`, not shrunk) under browser pinch/visual-viewport shrink.
- **Validation:**
  - `npm --prefix viewer run test:browser -- test/app-picture-zoom.spec.js test/app-spot-comment.spec.js test/app-screenshot-view.spec.js test/app-mockups.spec.js test/app-pictures.spec.js`
  - `node --test machine/test/name-guard.test.js`
