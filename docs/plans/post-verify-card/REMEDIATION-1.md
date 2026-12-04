# Remediation 1 — `post-verify-card`

- **Verification attempt:** 1
- **Failed commit:** `6fb4f091fc7cb4eb7e36217429315f02a6ee967f`
- **Retry commands:** `node --test viewer/test/app-hub.test.js`
- **Picker base for next verifier:** `6fb4f091fc7cb4eb7e36217429315f02a6ee967f`

## Non-baseline full-run failure (must-fix)

```text
# Subtest: retract validates targets, removes pins and refuses stale presses
not ok 457 - retract validates targets, removes pins and refuses stale presses
  ---
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc/45925a41fb9a/viewer/test/app-hub.test.js:2207:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    + actual - expected
    
    + 'only a question, offer, approval, needs, sudo, command, deferred, reach, permit, progress or post_verify card can be retracted'
    - 'only a question, offer, approval, needs, sudo, command, deferred, reach, permit or progress card can be retracted'
```

## Baseline failures confirmed on `origin/main` (`8346f6b8f455a3cdf869e2e7cfdb7003343a82cf`)

All 7 `viewer-browser` failures in `full-run-1` reproduced identically on a detached worktree at `8346f6b8f455a3cdf869e2e7cfdb7003343a82cf` (same tests, same errors):
- `[chromium] › test/app-asides.spec.js:51:1` (30000ms timeout at `page.unrouteAll`)
- `[chromium] › test/app-hidden-tabs.spec.js:79:1` (30000ms timeout clicking `Aside 1 ·`, intercepted by `<nav class="col-list" aria-label="Threads">`)
- `[chromium] › test/app-threads.spec.js:959:5` (`Expected pattern: /You picked Not quite/, Received string: " Answered"`)
- `[chromium]` & `[firefox] › test/background-rendering.spec.js:285:3` at 1280px and 390px (`locator('.v-group') Expected: 8, Received: 9`)

## Remediation Tasks

### R1 — Update `retractable` error message expectation in `viewer/test/app-hub.test.js`
- **Lane:** `light` (`--provider gpt`)
- **Ownership boundary:** `viewer/test/app-hub.test.js`
- **Objective:** Update line 2213 of `viewer/test/app-hub.test.js` so the expected `retractable` rejection reason for an unretractable card matches the updated message in `viewer/app/card.js:319` (`'only a question, offer, approval, needs, sudo, command, deferred, reach, permit, progress or post_verify card can be retracted'`).
- **Deliverable:** Updated `viewer/test/app-hub.test.js` committed on the worker branch, plus report at `docs/plans/post-verify-card/reports/R1.md`.
- **Validation command:** `node --test viewer/test/app-hub.test.js`
