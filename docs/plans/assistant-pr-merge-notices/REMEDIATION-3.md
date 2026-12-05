# Full verification attempt 3 remediation

Failed full-run commit `bf0cc34694e5f033a9b774a9b89077d307aeba7d`. Comparison commit `fa073ec815d6dca839bf80b7d9cdac625a4e2d44`. The first launch ended before it produced a summary. The durable retry used the same clean commit.

- GAP: `viewer/test/app-views.spec.js` — Features grouped-by-status test placed both Done and Merged fixtures in Done. The Merged fixture had a saved head and historical merged card, with no GitHub observation scoped to the Done. Supply matching evidence in the shared setup. Both Chromium baseline variants passed at the comparison commit; all four focused Chromium and Firefox variants passed in an isolated fixture probe after the change.
- GAP: `machine/test/win.test.js` — Windows stop-sync test saw `tool-edit` exist and then read an empty file before the asynchronous copy wrote the expected bytes. The comparison runs did not reproduce the timing failure. Keep the same bound and assertion and wait until the copied file contains the expected data.

## R6 — Seed matching merge evidence for the Features fixture

GPT Light. Own `viewer/test/helpers/app-views-setup.js` and `reports/R6.md`. Run the prepared patch script `python3 /tmp/wc-merge-notices.yK4Eqz/seed-views-proof.py` in your checkout. It invokes the existing completion recorder for only the merged fixture before adding the attributed system card. Keep the headed unmerged fixture and existing browser assertions.

Exact validation:

```sh
npm --prefix viewer run test:browser -- app-views.spec.js -g 'features are grouped by status'
```

## R7 — Wait for completed bytes in the Windows copy assertion

GPT Light. Own `machine/test/win.test.js` and `reports/R7.md`. Read the machine router. Run the prepared patch script `python3 /tmp/wc-merge-notices.yK4Eqz/wait-win-proof.py` in your checkout. It waits for the expected bytes within the original bound, ignoring only ENOENT while the copy is pending, and retains the final assertion. No production code changes.

Exact validation:

```sh
bash machine/test/run.sh machine/test/win.test.js
```

## Full-run evidence

```text
commit bf0cc34694e5f033a9b774a9b89077d307aeba7d
suite viewer-browser exit 1 seconds 814
suite viewer-node exit 1 seconds 208
suite machine exit 1 seconds 203
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 18
suite install exit 0 seconds 55
suite sudo-helper exit 0 seconds 10
```

The comparison commit reproduced eight failures across the viewer suites. The API snapshot expected a response without `board_lane` and `show_in_threads`. Chromium's aside archive and hidden-tab aside tests timed out with the same closed-page and sidebar pointer interception messages. Chromium's phone double-tap test showed “Answered” instead of “You picked Not quite”. The Features background tests at 1280 and 390 pixels expected eight groups and found nine in both Chromium and Firefox.

The Features grouped-status failures and the Windows stop-sync failure remain the two repair items. Retry commands are the two affected test files. The five approved targeted commands also run during re-verification.
