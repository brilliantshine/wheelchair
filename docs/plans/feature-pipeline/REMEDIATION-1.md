# Remediation 1

Checked commit `9c0f67dcbcb40d88e292fc892e007e7f4ff8b797`.

## Verifier gaps

GAP: Keyboard-scroll validation — The required browser suite failed at `expect(reachedMerged).toBe(true)` in Chromium and Firefox on both full invocations. The case passed all ten targeted retries, and an independent keyboard probe reached the empty Merged stop in both browsers. The failing assertion is absent from the comparison commit. [Test source](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-f02f12e21c05-verifier/viewer/test/app-views.spec.js:1271) · [Full-suite rerun](/tmp/wc-1000/52bb56005122/wc-scratch-H4QSal/work-repeat.log)  

GAP: Phone mockups — All three built phone states show visible breaks above and below the stage dots. The reference rail runs up to each dot. The built phone layout places an opaque 20 px wrapper over the rail at each stop. [Side-by-side evidence](/tmp/wc-1000/52bb56005122/wc-scratch-H4QSal/pair-features-phone-sparse.png) · [Rail CSS](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-f02f12e21c05-verifier/viewer/pages/views.css:244)

## T5 — Keyboard test timing

Fix the narrow desktop browser regression test around viewer/test/app-views.spec.js:1251. On the verified commit, the three-spec browser command failed in Chromium and Firefox because 100 rapidly issued ArrowRight events can finish before native animated scrolling makes the trailing Merged heading visible. A separate isolated probe using one native ArrowRight about every 100 ms reached the trailing stage in both engines under the same layout. Keep the product's native keyboard behavior. Use a deadline-bounded polling assertion with intervals on the order of 100 ms between real ArrowRight inputs, verify the region remains focused and the trailing empty Merged stop actually enters the scroll region. Keep the remainder of the test. Ownership: viewer/test/app-views.spec.js only, plus your report. Relevant art is artifacts/mockup-desktop-overflow.html at 1024 x 768.

Exact validation:

- npm --prefix viewer run test:browser -- app-views.spec.js -g 'narrow desktop rail' --repeat-each=3
- git diff --check

## T6 — Phone rail continuity

Close the phone mockup gap in viewer/pages/views.css. The verifier observed visible gaps in the vertical rail around each stage dot because the 20 px .stage-node wrapper has an opaque background. At the phone breakpoint only, add a transparent background to that wrapper on its existing declaration line. Keep the actual dot, its theme colors, geometry and focus unchanged. Keeping the line count stable preserves guide citations already verified. Ownership: viewer/pages/views.css only, plus your report.
Compare artifacts/mockup-phone-sparse.html, artifacts/mockup-phone-crowded.html, and artifacts/mockup-phone-crowded-open.html (each 390 x 844), owning the rail segment immediately above and below each dot. The provided capture script uses the isolated viewer test helper and renders mockups and built scenes into scratch. Inspect the three phone comparisons and link the built screenshots in your report.

Exact validation:

- node /tmp/wc-1000/e68d4012be86/feature-pipeline.MiShAn/phone-remediation/capture.cjs
- git diff --check
