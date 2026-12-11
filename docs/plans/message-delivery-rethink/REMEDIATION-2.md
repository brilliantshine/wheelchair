# Verification 2 remediation

Checked revision: `9abaf690398956caba98ca7209f2cf1cae6d4554`.

## Finding

GAP: S1.1 — The existing Kimi permission-hold regression test crashes before it can check prompt handling. Its fixture bypasses the `MachineService` constructor, leaving `activity` undefined when the new readiness path calls `activity.due()`. The isolated rerun failed at the checked revision and passed all 40 tests at the comparison commit. [Fixture](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-dac98b9e3e0d-verifier-4/machine/test/kimi.test.js:487) · [Polling code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-dac98b9e3e0d-verifier-4/machine/service.js:2907) · [Rerun](/tmp/wc-1000/e18b147a241d/wc-scratch-SBRDL8/repeat-kimi.log) · [Comparison](/tmp/wc-1000/e18b147a241d/wc-scratch-SBRDL8/base-kimi.log)

GAP: Existing machine tests (picked by the test picker from base 405c1db09) — the branch breaks `machine/test/kimi.test.js` "readiness polling opens one Kimi permission hold and clears it on input". The new `pollReadiness` → `sampleActivity` step calls `this.activity.due(...)`. That test builds its service with `Object.create(MachineService.prototype)`, which never runs the constructor, so `this.activity` is undefined and `pollReadiness` throws. Production always sets `this.activity` in the constructor, so this is a test-fixture break and not a live bug, but the suite (and so the full run) fails on this branch. The fix is either a guard such as `this.activity ||= new ActivityTracker()`, or setting `activity` in the fixture. — On the branch, `bash machine/test/run.sh machine/test/kimi.test.js` gives exit 1 with `not ok 32 … TypeError: Cannot read properties of undefined (reading 'due')` at `machine/service.js:2907:26`, called from `pollReadiness` at `machine/service.js:2901`. At comparison commit 7875a831261fefd03280ca3910ee531ab16d00a8 the same command gives exit 0, 40/40 passing.

Both reports describe the same fixture failure.

## Repair and evidence

Use a real MachineService instance backed by the test's temporary directory for the existing Kimi permission-hold test. The fixture keeps its fake pane, tmux command, event capture and original prompt assertions. This gives readiness polling its normal initialized activity tracker.

Before the repair, the isolated Kimi file had 39 passing tests and the permission test crashed in the activity poll. After the repair, `bash machine/test/run.sh machine/test/kimi.test.js` passed all 40.

The GPT verifier also saw a timeout/cancellation fixture fail once during the wider parallel picker batch. Its isolated reruns passed at both the checked and comparison revisions. It reported no separate product gap for that transient result.

The sub-lead applied this test repair directly under the lead's standing approval for small required fixes, using the existing workaround for comparison worker dispatch during verification.
