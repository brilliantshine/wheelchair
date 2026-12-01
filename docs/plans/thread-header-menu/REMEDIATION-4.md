# Remediation 4 — `thread-header-menu`

Verification Attempt 4 passed on `295c96d78cf3345440645f6700d92ec2b4d3e232` (with 1 rare path logged at `eeaf708f552a9f7687b2c7f7f9b8891b0d1875cb`). The required pre-push full run (`bash test-support/full-run.sh /tmp/wc-a5a94c94455a-full-run`) on commit `eeaf708f552a9f7687b2c7f7f9b8891b0d1875cb` passed 7/8 suites (`viewer-node`, `machine`, `test-support`, `sensitivity`, `codex`, `install`, `sudo-helper`) and failed `viewer-browser` with 4 failures:

- **Baseline failures (confirmed identical on merge-base `69dc43d49aa6ba6d85d09eb05460b6cb9bb76ccc`):**
  - `[chromium] › viewer/test/app-asides.spec.js:51:1 › archiving makes all aside controls read-only and hides creation controls`
  - `[chromium] › viewer/test/app-hidden-tabs.spec.js:79:1 › an aside poll pauses while hidden, and a closed aside is not polled on show`
- **Non-baseline full-run failure (must-fix):**
  - **Failed commit:** `eeaf708f552a9f7687b2c7f7f9b8891b0d1875cb`
  - **Failing test file:** `viewer/test/app-spot-comment.spec.js` (line 67, Chromium + Firefox: `taps at the far corner are clamped to the mockup edge` — passed on `69dc43d49` in 799ms / 1.9s; timed out on `eeaf708f5` waiting for `.spot-text` to become enabled after clicking `(r.x + r.width - 0.2, r.y + r.height - 0.2)`).
  - **Retry command:** `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-spot-comment.spec.js`

## Remediation tasks

### R4-1 — Diagnose and fix `app-spot-comment.spec.js:67` far-corner click failure (`claude`)
- **Ownership boundary:** `viewer/test/app-spot-comment.spec.js`, `viewer/pages/thread.css`
- **Gap addressed:** Non-baseline full-run failure in `viewer/test/app-spot-comment.spec.js:67` (Chromium + Firefox)
- **Changes:** Inspect what element intercepts `page.mouse.click(r.x + r.width - 0.2, r.y + r.height - 0.2)` on `390×844` (e.g., `.wc-asst-float` or `#composer` overlapping the bottom-right corner after the shorter phone header shifted the mockup's vertical position) and fix the root cause (either in `viewer/pages/thread.css` after line 355 if a real phone UI overlap was introduced, or in `viewer/test/app-spot-comment.spec.js` if the test's `scrollIntoView` / click coordinates collide with a fixed overlay). Keep all `docs/guide/` line citations unshifted.
- **Validation:** `npx --prefix viewer playwright test --config viewer/playwright.config.js viewer/test/app-spot-comment.spec.js viewer/test/app-thread-header-menu.spec.js` (Chromium + Firefox).
