# Verification 4 remediation

Full repository run at `5519bef74c1d39226b45ba8e8534f351757ff67a`. Independent verification otherwise passed after the legacy-machine fallback finding was recorded as an accepted risk.

## Full-run gaps

- `viewer/test/app-assistant-popup.spec.js` — “popup keeps a delayed older notice unread until opening reveals it” failed in Chromium and Firefox. After navigating out of the popup, the main thread showed zero links for the already-seen notice, where the test expected one.
- `viewer/test/app-packages.spec.js` — “ordinary thread polling does not fetch package summaries” failed in Chromium. Its combined list request counter increased from one to two after the chat polls.

Both failures reproduced on the feature commit. Both tests passed on comparison commit `cee63a8aa6dd8a54e6ae0f47c17f3859c10ece22`. CDP request attribution showed that both list requests came from the sidebar, including its own periodic refresh. The browser run had 2,821 passes, 47 skips and three failed cases across the two specifications.

```text
$(cat /tmp/wc-373f4059e53f/full-5519bef74/summary.txt)
```

## Tasks

### R4-1 — Seed a seen popup notice for the main thread view

The GPT worker owns the popup fixture. Seed a real synthetic source thread and durable notice. Keep the existing popup assertions and use Load older in the actual full-page thread view to reveal the previously read notice and verify its link. The isolated popup spec passed 70 tests. The independent focused rerun passed in Chromium and Firefox.

### R4-2 — Attribute package list requests to the thread view

The GPT worker owns the package polling fixture. Measure list requests initiated by the package summary in the thread page and leave the sidebar's initial request and later refreshes running. The assertion must still cover two subsequent chat polls.

The package worker's full spec passed 13 tests. The integrated focused retry passed all three previously failing browser cases.

## Retry commands

```bash
npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js test/app-packages.spec.js
npm --prefix viewer run test:browser -- test/app-assistant-popup.spec.js test/app-packages.spec.js -g 'popup keeps a delayed older notice|ordinary thread polling does not fetch'
```
