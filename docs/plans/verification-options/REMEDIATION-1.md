# Remediation 1 — verification-options

## Gaps (merged from Pass 1 verifiers and full run)

1. **GAP (verifier-4, Spec 1.4):** Changing the level while the lead is busy adds the hidden system notice to the composer’s queued-message count — `viewer/app/chat.js:171`, `viewer/pages/thread.js:1772`. With no user message queued, the page showed “1 queued: waiting for the lead to finish its turn.”
2. **GAP (verifier-4, Spec 4.3):** A chat poll can undo the immediate header update while the save is pending — `viewer/pages/thread.js:258`, `viewer/pages/thread.js:1794`. A delayed save displayed Quick, then Full during the request, then Quick again after success.
3. **GAP (full-run.sh, `viewer-browser`):** `viewer/test/app-spot-comment.spec.js:63:1 › taps at the far corner are clamped to the mockup edge` fails with a 30s timeout waiting for `.spot-text` to become enabled in Chromium and Firefox on `fa0fe52a` (passes on comparison commit `117ff9e8` in 2.7s).

*(Also folded into R2: move Settings -> Threads "Verification defaults" section right after Tool steps so it is visible on entry per `mockup-settings-*.html`. Verifier-4's GAP 1 recorded as a rare path in `PLAN.md` Accepted Risks; GAP 5 & GAP 6 are existing app controls/tests outside the mockups and are documented in `COMPLETION.md`; GAP 7 was a transient Firefox timeout under concurrent load that passed 26/26 on rerun.)*

## Tasks

### R1 — Exclude hidden app notices from `chat.js` queued count (`--provider gpt`)

- **Ownership:** `viewer/app/chat.js`, `viewer/test/app-verification-options.test.js`, `docs/plans/verification-options/reports/R1.md`
- **Objective:** Filter out `entry.source === 'app'` (hidden system notices) when computing `queued` in `viewer/app/chat.js:171`, and add a regression test in `viewer/test/app-verification-options.test.js` verifying that changing verification while the lead is busy enqueues the hidden notice without incrementing `chat.queued`.
- **Validation:** `node --test viewer/test/app-verification-options.test.js viewer/test/app-chat.test.js`

### R2 — Fix pending-override poll race, `app-spot-comment.spec.js` regression, and Settings placement (`--provider claude`)

- **Ownership:** `viewer/pages/thread.js`, `viewer/pages/thread.css`, `viewer/pages/settings.js`, `viewer/test/app-verification-options.spec.js`, `docs/plans/verification-options/reports/R2.md`
- **Objective:**
  1. In `viewer/pages/thread.js:1802`, guard `poll()` with `if (data && (verifySaving || seq !== verifySeq)) return;` so a poll started while `PUT /threads/:id/verification` is in flight cannot overwrite the optimistic header state; add a test in `viewer/test/app-verification-options.spec.js` delaying the `PUT` while a poll lands.
  2. Diagnose and fix why `viewer/test/app-spot-comment.spec.js:63:1 › taps at the far corner are clamped to the mockup edge` fails on `fa0fe52a` (passes on `117ff9e8`), without breaking `app-threads.spec.js` or `app-verification-options.spec.js`.
  3. In `viewer/pages/settings.js`, place the Verification defaults section right after Tool steps (matching `mockup-settings-*.html` visibility on entry).
- **Validation:** `npm --prefix viewer run test:browser -- test/app-spot-comment.spec.js test/app-verification-options.spec.js`
