# Verification remediation 3

The independent verifier passed the merged candidate `4fbcac416d26eef71d00537182a2ac573e8973e2`. Full then reproduced an event intake compatibility failure. The stopped run supplies no Full coverage.

## Gap

```text
not ok 1341 - usage event receipt time is captured before waiting for the thread lock
location: viewer/test/app-hub.test.js:3965:1
error: 'thread not found'
```

The same test fails in isolation on the candidate and passes at comparison commit `817b2a06172ddcd3dc5cc12c97fcacbe142345cd`. The new Hub wrapper loads the thread before the original event handler and resolves a named machine for every machine event. Preserve ordinary authenticated intake and its original lock, and perform the recovery-specific authentication on the thread already loaded by the shared event handler, before processing private work.

The stopped Full run also recorded the Codex case 6 timeout, an unexpected queued initialization in the stopped-Restart fixture, a queued child answer timeout, and a terminal picker browser failure. Case 6 passed independently on the candidate and in the comparison viewer Node suite. The stopped-Restart and terminal picker checks passed in isolated runs on both revisions. The queued child answer fixture passed on the candidate in isolation and reproduced its Full assertion on the comparison revision. The repaired candidate requires a complete Full run covering all of these checks.

| Task | Change | Owner | Validation |
|------|--------|-------|------------|
| T10 | Authenticate private machine events after the existing thread load and retain the shared event lock and receipt timestamp. | GPT Standard | Hub receipt timing, private launch intake, carried C1/C2 and both Spec commands |
