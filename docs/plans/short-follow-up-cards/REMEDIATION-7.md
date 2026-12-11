# Verification 7 full-suite remediation

Two independent verifiers passed `a95e1f003feae4fd4a4a21c008519660a5f38557`. They confirmed the legacy browser comparison, all nine Check Once Built rows, ordinary questions, plan and fix consent, exact mockup approval, package confirmation and overlap choices. The approved visual comparison reports were checkpointed together.

## Full-suite failures and retry commands

Four viewer Node checks failed on the feature branch and passed on pinned main `7875a831261fefd03280ca3910ee531ab16d00a8`. In `app-features.test.js` and `app-slug.test.js`, the feature view loaded the board even though none of the listed threads had a follow-up reservation witness. The minimal hub fixtures have no board store. R7-1 reads the publication snapshot once when the candidate list contains a witness and filters the witnessed children against it. Board reads, direct access and placement keep their existing publication checks.

- `npm --prefix viewer test -- test/app-features.test.js test/app-slug.test.js test/app-follow-up-reservation.test.js` passed 16 tests on the isolated fix. The retry must run these files.
- Four countdown tests in `app-accounts.spec.js` failed in both browsers when the local refill time crossed midnight. Main reproduced the same assertions and weekday-formatted time. Preserve this baseline comparison for the full-run retry.
- The framed-document appearance case in `background-rendering.spec.js` timed out in Chromium in the first full run. It passed on isolated main and candidate in both browsers. Re-run the file during the independent verification and repeat the full gate.

Full-run summary:

```text
commit a95e1f003feae4fd4a4a21c008519660a5f38557
suite viewer-browser exit 1 seconds 1276
suite viewer-node exit 1 seconds 425
suite machine exit 0 seconds 724
suite test-support exit 0 seconds 79
suite sensitivity exit 0 seconds 3
suite codex exit 0 seconds 18
suite install exit 0 seconds 83
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 35
```
