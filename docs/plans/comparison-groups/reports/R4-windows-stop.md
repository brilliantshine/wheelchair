# R4-5: Preserve legacy verifier Stop return while Windows reconciles its copy

## Changed
- `machine/service.js`: in `MachineService.removeVerifierCheckout` (`machine/service.js:1053`), stopped awaiting `this.win.onWorktreeRemoved(session, { kind: 'verifier' }).catch(error => this.log(error))` so standalone/default verifier `stop` and `stopFatal` remove the Linux checkout and schedule Windows cleanup without blocking on `win.stopTasks` / `win.apps.killSession`. Comparison-mode custody, checked source cleanup, multi-repo `session.repos` removal, active session checks, and Windows copy retirement remain intact.

## Validation
- `bash machine/test/run.sh machine/test/win-service.test.js machine/test/service.test.js machine/test/comparison-worker-cleanup.test.js`:
```
exit 0
# Subtest: stop and merge remove copies and archive waits for final reconciliation
ok 191 - stop and merge remove copies and archive waits for final reconciliation
  ---
  duration_ms: 2272.101368
  type: 'test'
  ...
1..196
# tests 196
# suites 0
# pass 196
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 69781.1214
```
- `git diff --check`: exit 0, no output.

## Choices
none
