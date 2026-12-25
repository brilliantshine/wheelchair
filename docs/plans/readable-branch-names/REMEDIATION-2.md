# Remediation 2 — Readable branch names

Verification 2 (gemini-4-neon) passed on `9ca1656d604eed50d61544e2a4092572a5a104cd`. The full run on that commit then failed.

Failed commit (picker base for the next check): `9ca1656d604eed50d61544e2a4092572a5a104cd`.

Retry commands:

- `npm --prefix viewer test -- test/app-hub-delivery.test.js`
- `node --test --test-reporter=tap machine/test/service-live-restart.test.js machine/test/switch-http.test.js`
- `npm --prefix viewer run test:browser -- test/app-diagrams-uploads.spec.js`

## Gaps

- GAP: S3 — a worker started to replace a dead one is launched on the thread's branch instead of the dead worker's own branch, because `startSession` overwrites every `branch`, `base` and `verify_ref` of a non-lead start — `viewer/app/sessions.js:1045-1058`. The full run on `9ca1656d604eed50d61544e2a4092572a5a104cd` failed on it: suite `viewer-node`, `viewer/test/app-hub-delivery.test.js:579` "worker replacement reuses a dead worker worktree and branch only", `actual: 'wc/989f8cd720f0'`, `expected: 'wc/reused-worker'`. It fails the same way when the file runs alone.

Judged must-fix: replacing a dead worker is normal use, and the replacement would lose that worker's committed partial work.

The other three failing files (`machine/test/service-live-restart.test.js`, `machine/test/switch-http.test.js`, `viewer/test/app-diagrams-uploads.spec.js`) are being checked separately; the two machine files passed when run alone on the same commit.

## Tasks

### R2 — a replacement worker keeps the dead worker's own branch

GAP: S3 — a worker started to replace a dead one is launched on the thread's branch instead of the dead worker's own branch, because `startSession` overwrites every `branch`, `base` and `verify_ref` of a non-lead start — `viewer/app/sessions.js:1045-1058`. The full run on `9ca1656d604eed50d61544e2a4092572a5a104cd` failed on it: suite `viewer-node`, `viewer/test/app-hub-delivery.test.js:579` "worker replacement reuses a dead worker worktree and branch only", `actual: 'wc/989f8cd720f0'`, `expected: 'wc/reused-worker'`. It fails the same way when the file runs alone.

Objective: after the settle in `startSession` (`viewer/app/sessions.js:1045`), only a value that is this thread's own branch (the ID-only or the named one) is refreshed to the saved branch. Any other branch, such as a replaced worker's own branch returned at `viewer/app/sessions.js:4904`, is passed on untouched, both in the new input and in a waiting row's `pending_start`. Use the format owner's `matches(value, thread.id)` from `machine/lib/thread-branch.js` (already imported at the top of the file) to tell; do not add a special case for replacements or for the worker role. The refresh itself must stay: a waiting reviewer or verifier saved with the old branch still launches on the renamed one.

Ownership boundary: `viewer/app/sessions.js`, `viewer/test/app-hub-delivery.test.js`, `viewer/test/app-branch-name.test.js`.

Steps:
1. Write the cause note first. It goes in the commit body after a line `Cause:` and in a **Cause** section of your report.
2. Make the change.
3. Tests, numbered; map each in your report:
   1. `app-hub-delivery.test.js:579` passes with its assertions unchanged.
   2. In the existing test file that covers waiting starts across a rename (search `pending_start.verify_ref` under `viewer/test/`), add a waiting replacement worker whose `pending_start.branch` is `wc-<id>-w1` and whose `base` is the thread's old ID-only branch, on a thread now on its named branch. At launch the machine receives `branch: wc-<id>-w1` and `base` equal to the named branch. Watch it fail without the change and paste the failure line. If that file is not in your boundary list, it is added to it by this line.

Validation: `npm --prefix viewer test -- test/app-hub-delivery.test.js` and `npm --prefix viewer test -- <the file you extended in test 2>`, then `npm --prefix viewer test -- test/app-lead-succession.test.js test/app-live-restart.test.js`
