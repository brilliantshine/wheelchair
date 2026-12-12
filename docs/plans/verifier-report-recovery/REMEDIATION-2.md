# Verification remediation 2

The independent Gemini verifier passed `db8c20f347b7db11aa789ca6b1b571048e93cb9e`. The Full runner then failed a viewer Node test. The failing run was stopped for remediation and supplies no Full coverage.

## Gap

```text
not ok 1 - events pair in either order, upgrade closure once, and preserve turn and queue
location: viewer/test/app-activity.test.js:22:1
error: 'unknown connector: undefined'
```

The same test failed in isolation at the candidate and passed at comparison commit `3d1468b56d4ab647385bb3dcd81356e73c4acefa`. The new lookup eligibility guard dispatches to the connector before checking its verifier role and comparison registration. An ordinary historical row can lack a connector ID, throwing while the hub closes the turn.

The stopped run also hit the 30-second timeout in `viewer/test/app-codex-missed-turn-end.test.js` case 6. That case passed on the same candidate in both independent and sub-lead picker runs and passed in isolation at the comparison commit. The timed-out candidate does not supply coverage. Repeat the test after remediation and run Full with reduced supported concurrency settings to limit browser and Node contention.

| Task | Change | Owner | Validation |
|------|--------|-------|------------|
| T9 | Check the verifier role, comparison registration and registered connector before evaluating managed-turn recovery eligibility. | GPT Standard | Viewer activity, Codex missed turn end, both Spec commands and C1/C2 |
