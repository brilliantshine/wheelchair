# Verification attempt 5 remediation

Checked commit `d6528a961fd5cdf82f90e5fa86d28f723c0ff938`.

Both verifiers closed the preceding replay defects. Their duplicate launch compatibility finding and the two additional checks require remediation.

## Findings as reported

> GAP: Spec 6, launch environment compatibility — `launchEnv` now throws `Cannot read properties of undefined (reading 'provider')` when a Codex caller supplies the adapter and a session without `cli` or `account`. Both picker failures reproduced in isolation, and both passed at the comparison commit. [Machine launch code](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-9/machine/service.js:1060) · [Failing tests](/tmp/wc-1000/3d5de647934a/wc-scratch-2dFXOi/checked-tmp.log:81) · [Comparison](/tmp/wc-1000/3d5de647934a/wc-scratch-2dFXOi/comparison-tmp.log:87)

— wc-8bab39972da9-verifier-9

> GAP: Specs 4 and 5, initial dispatch eligibility — The hub checks eligibility before saving the protected request, then sends the POST without rechecking. An isolated fixture paused `second` during that save and observed a POST targeting `second`. The comparison commit never entered protected request preparation, so it did not reproduce this failure. [Eligibility check](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-9/viewer/app/balancer.js:153) · [Save and dispatch](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-9/viewer/app/lead-recovery.js:693) · [Fixture output](/tmp/wc-1000/3d5de647934a/wc-scratch-2dFXOi/destination-recheck.log:3) · [Comparison](/tmp/wc-1000/3d5de647934a/wc-scratch-2dFXOi/comparison-destination.log:3)

— wc-8bab39972da9-verifier-9

> GAP: Spec 6, committed replay coverage — The machine HTTP suite restarts after tmux accepts respawn and tests a missing-PID failure, but lacks the required successful restarts before launch and after persisted readiness. The hub’s ambiguous-response test reuses the same Hub instance and supplies a completed outcome, leaving the delayed, unaccepted destination case uncovered. Scratch fixtures passed the two machine restart cases and confirmed that a fresh hub looks up the same ID and declines to replay to a newly paused destination. [Plan](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-9/docs/plans/keep-lead-model/PLAN.md:48) · [Machine restart fixture](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-9/machine/test/switch-http.test.js:415) · [Hub fixture](/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-9/viewer/test/app-switch.test.js:516) · [Scratch restart results](/tmp/wc-1000/3d5de647934a/wc-scratch-2dFXOi/restart-phases.log)

— wc-8bab39972da9-verifier-9

> GAP: Spec 6 (ordinary non-Luna compatibility) — `MachineService.launchEnv()` calls `defaultAccount(session.cli)` whenever `adapter.onTurnEnded` is present and `session.account` is unset, which throws `TypeError: Cannot read properties of undefined (reading 'provider')` when `session.cli` is omitted (for example when `launchEnv` is invoked with `{ name }` and the Codex adapter) — [service.js:40](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-10/machine/service.js#L40), [service.js:1060](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-10/machine/service.js#L1060); 2 failures in picked test [tmp-cleanup.test.js:525](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-10/machine/test/tmp-cleanup.test.js#L525) (`service temp root precedence and connector launch environment`) and [tmp-cleanup.test.js:593](file:///home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-8bab39972da9-verifier-10/machine/test/tmp-cleanup.test.js#L593) (`assigned Codex temp directory supports sandbox writes when usable`), `exit 1` (15/17 pass), while the same file passes 17/17 (`exit 0`) at comparison commit `2c7f972bc6543cdb5d6951e871f2490e1b1e45c9`.

— wc-8bab39972da9-verifier-10

## Fixes

| Task | Objective | Owned files | Lane | Validation |
|---|---|---|---|---|
| R16 | Preserve launch environment callers without a CLI or account identity | machine/service.js | GPT sub-lead integration | Tmp-cleanup and machine suites |
| R17 | Repeat destination eligibility immediately after request persistence | viewer/app/lead-recovery.js, viewer/test/app-switch.test.js | GPT sub-lead integration | Hub and usage, ordinary compatibility |
| R18 | Commit successful before-launch and after-readiness machine restart fixtures and the fresh-hub unaccepted retry fixture | machine/test/switch-http.test.js, viewer/test/app-switch.test.js | GPT sub-lead integration | Machine HTTP and hub switch |
## Acceptance

- R16 preserves the launch environment for compatibility callers without enough information to stamp an account. The two existing tmp-cleanup cases reproduced the failure and passed after the fix.
- R17 rechecks the persisted destination just before POST. An ineligible destination retires the unaccepted request and leaves the queue held for the existing retry interval. The regression pauses the account inside the save and sees no switch POST.
- R18 uses the verifier's scratch cases as committed regressions. A restart from durable acceptance launches once. A second restart after durable readiness retains the same done outcome and emits no extra readiness. A fresh hub looks up the unaccepted ID and skips a newly paused destination.
