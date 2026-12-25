# Remediation 1 — Readable branch names

Checked commit: `eb63f210ddf011b2cbd8580eeedd696d431970eb`.

## Gaps

- GAP: S6 — `planStatus` calls `/v1/handoff` with `action: 'status'` without sending the optional `branch` field for threads with a named branch, so the machine defaults to `wc/<id>` and fetches the wrong remote branch instead of the thread's saved named branch — `viewer/app/succession.js:168-173` (omits `...branchField(thread)`), `machine/service.js:7790,7926`

Judged must-fix: the Spec says the hub always sends the branch for threads with a named branch. The effect today is small, because the plan status itself is read from the checkout.

## Tasks

### R1 — send the named branch with the lead switch's plan status request

Gap, from the verifier: S6 — `planStatus` calls `/v1/handoff` with `action: 'status'` without sending the optional `branch` field for threads with a named branch, so the machine defaults to `wc/<id>` and fetches the wrong remote branch instead of the thread's saved named branch — `viewer/app/succession.js:168-173` (omits `...branchField(thread)`), `machine/service.js:7790,7926`

Objective: `planStatus` in `viewer/app/succession.js:168` sends the thread's branch the way every other `status` request does (`...branchField(thread)`, see `viewer/app/hub.js:751` and `viewer/app/handoff.js:392`). An ID-only thread's request must not change.

Ownership boundary: `viewer/app/succession.js`, `viewer/test/app-lead-succession.test.js`.

Steps:
1. Write the cause note first. It goes in the commit body after a line `Cause:` and in a **Cause** section of your report.
2. Make the change.
3. Extend `viewer/test/app-lead-succession.test.js`: drive a real caller of `planStatus` (lines 155 or 402; a thread on another machine), once with a named branch and once ID-only. The first request carries `branch`, the second has no `branch` key. Watch the first case fail without the change and paste the failure line.

Validation: `npm --prefix viewer test -- test/app-lead-succession.test.js test/app-lead-succession-init.test.js test/app-live-restart.test.js`
