# Remediation 1 — Full-run mobile navigation findings

The checked commit was `b1f5a2daf68f528b3ee043d8528b89345e180d3b`. Comparison commit was `7dcea8804446fd83ff06e317b233f5013e7722f8`. The independent verifier passed the proposed behavior and exact mockup comparisons before the repository-wide run found the following issues.

## Findings

- T4. The old phone spacing spec still expects the launcher to occupy the transcript area and add bottom padding. The 30-message and latest-jump cases compare all transcript rectangles to the sticky launcher even when the intersecting rows are earlier rows scrolling behind the bar. Both browsers fail the long-chat overlap and mobile-only padding assertions. The exact test file passes all 10 cases at the comparison commit and reproduces 6 failures at the checked commit. Preserve the meaningful hit and scrolling coverage while updating the three cases to the approved behavior.
- T5. The compact app bar styles apply on pages with no available launcher. In both browsers, the form, HTML, and graph picture fixtures fail their full-height viewport assertions. The Chromium focus run reports `#picture height: 728 vs 724` in all three cases, while all four cases in the group pass at the comparison commit. Restore baseline app-bar sizing when the launcher is absent, while keeping the compact and wrapped layouts when it appears.

## Retry coverage

The verification picker base is the failed commit above. Explicitly re-run these files in addition to the Spec validation and current picker output:

- `npm --prefix viewer run test:browser -- app-assistant-phone.spec.js`
- `npm --prefix viewer run test:browser -- app-picture-zoom.spec.js`
- `npm --prefix viewer run test:browser -- app-views.spec.js`
- `node test-support/supervised-run.js --timeout-ms 900000 --label viewer-node -- node --test viewer/test/app-private-secret-card.test.js`
- `node test-support/supervised-run.js --timeout-ms 1200000 --label machine -- node --test machine/test/name-guard.test.js`

The discovery refresh case in `app-views.spec.js` and the HTTP handoff case in `app-private-secret-card.test.js` were observed failing once under the full run. Isolated probes passed on both the checked and comparison commits. Retry them on the corrected revision and in the next full run. The name-guard file has the identical known comparison-commit assertion on `viewer/pages/settings.js:2801` and `:2803`.

## Work

- T4 owns `viewer/test/app-assistant-phone.spec.js` and `reports/T4.md`. Preserve short and long thread coverage, late replies and the clickable latest jump. Check the nav mount, visible recent content, composer reachability and stable chat padding without relying on all transcript rectangles remaining outside the sticky header.
- T5 owns `viewer/pages/app.css`, `viewer/pages/nav.js` and `reports/T5.md`. Scope compact layout dimensions to a nav that owns an available launcher and derive the wrap from the actual content. Preserve upstream picture geometry when no launcher exists. Keep the launcher size, wrapping and all approved states intact. Validate picture, app UI and assistant popup coverage.

## Runner summary

```text
commit b1f5a2daf68f528b3ee043d8528b89345e180d3b
suite viewer-browser exit 1 seconds 1462
suite viewer-node exit 1 seconds 467
suite machine exit 1 seconds 738
suite test-support exit 0 seconds 83
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 79
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 32
```

The browser suite reported 13 failed, 57 skipped and 3374 passed. The isolated assistant-phone probe reproduced 6 failures; the comparison commit passed all 10 tests. The isolated Chromium picture-viewport probe reproduced 3 failures; the comparison commit passed all 4 tests. The two unrelated transient cases passed isolated probes at both revisions.
