# Remediation 2 — feature-packages

Verification attempt 2 passed on `67ba7e7ee7bba5b379a04478373a50d9fed6fb09`. The pre-push full run on that commit failed; this records the failure.

## Full run (failed commit `67ba7e7ee7bba5b379a04478373a50d9fed6fb09`)

```
commit 67ba7e7ee7bba5b379a04478373a50d9fed6fb09
suite viewer-browser exit 1 seconds 590
suite viewer-node exit 0 seconds 130
suite machine exit 1 seconds 178
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 4
suite codex exit 0 seconds 20
suite install exit 0 seconds 44
suite sudo-helper exit 0 seconds 9
```

- `viewer-browser`: `viewer/test/app-asides.spec.js:51` and `viewer/test/app-hidden-tabs.spec.js:79` failed. Both are confirmed on main at `6388cdf1`: same test, same error (30 s timeout; for hidden-tabs, the Threads nav intercepts the click on "Aside 1"). Baseline, not gaps.
- `machine`: **`machine/test/service.test.js`**, test "a worker start after an overlapping failed one skips the branch the other took" (`:433`): `second.branch` was `'wc-gap-w1'`, expected `'wc-gap-w2'`. Not confirmed on main: it passed 5 of 5 alone and in 3 of 3 whole machine-suite runs on main, and 3 of 3 alone and 3 of 3 suite runs on this branch. Treated as must-fix (non-baseline full-run failure).

Retry commands for the next attempt: `node --test machine/test/service.test.js` and `bash machine/test/run.sh`. Picker base for the next attempt: `67ba7e7ee7bba5b379a04478373a50d9fed6fb09`.

## R2-1 — the overlapping-start branch race

Standard. Find why, under the full run's load, a worker start that overlaps a failing start can be given the failing start's branch (`wc-gap-w1`), and fix the cause: in `machine/service.js` if the service can really hand out that branch, or in the test if its assumption about ordering is wrong. Evidence required either way.
