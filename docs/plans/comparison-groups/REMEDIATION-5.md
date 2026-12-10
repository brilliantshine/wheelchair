# Comparison groups remediation 5

Full run on `99d4ec273dec2b6b1c9c7279e4b1529d4d5683af`. The comparison commit is `be105cff311f4e3129934264e79c6c69a27b378f`. The other four browser failures reproduced with matching errors on the comparison commit. [COMPLETION.md](COMPLETION.md) records the raw summary and baseline evidence.

GAP: Full viewer-browser suite — Chromium `viewer/test/app-project-board.spec.js:352`, “phone hold places in both modes, supports chevrons and tears down at breakpoint,” fails in `hold` at line 192 with `locator.scrollIntoViewIfNeeded: Element is not attached to the DOM`. It occurs at line 362, column 125, when placing the already-picked first card onto the second after switching back to By priority. The call log says it was waiting for the element to be stable. The comparison commit passed 92 isolated repetitions and four full-file runs of the exact case.

### R5-1 · Reacquire the phone board gesture target across a redraw

Keep all existing placement, persistence, chevron, breakpoint, PUT count and viewport assertions. Make the target acquisition wait for the active DOM node before pointer-down.

Ownership. Projects board browser fixture and its task report.

Validation. `npm --prefix viewer run test:browser -- test/app-project-board.spec.js --project chromium`, a 12-repeat run of the exact failing test, and `git diff --check`.
