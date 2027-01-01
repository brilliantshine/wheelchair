# Remediation 9

Verification attempt 9 on commit 5946cad2d8889b21b050513ddaf4fcb7c6252af2: both verifiers FAIL with the same one gap. Both confirmed the fixes from round eight and found no visual difference. The first Gemini verifier ended without a report, because its command tool refused a command; a replacement checked the same commit.

## Gaps

- **settings-entry-test** (sub-lead): S11 — The required settings browser test fails because its running-job fixture uses `pending-id` as a reserved issue ID. The runner reaches UUID validation, records the refusal, and the settings row shows “Setup stopped.” where the test expects “Moving: 0 of 1.” — viewer/test/project-linear.spec.js:791,796, viewer/app/linear/writes.js:20, viewer/app/linear-setup/runner.js:53.

## Cause

The test's running job had an issue id that is not a UUID. The write queue refuses such an id. Before round eight the runner swallowed that refusal and retried for ever, so the job only looked as if it was running, and the test passed. Since refusals stop the setup, the test showed what its fixture really did. Both verifiers agree that the product behaves as the Spec says; the fixture is wrong, so the fix is there. The sub-lead had skipped the browser specs after round eight because no page changed, which is why it was not seen earlier.

## Task

The sub-lead fixed it in `viewer/test/project-linear.spec.js`: a valid reserved id, and the fake Linear does not answer issue lookups while the job should be running, so the runner keeps waiting. Checked by running that test five times and all eight browser specs that use Linear or the board.
