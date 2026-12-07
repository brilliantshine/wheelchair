# R8-A — blocked: old Hub cannot identify its current card

No production or fixture changes were made. The requested positive proof cannot be established from the old Hub's durable state in every required case. The old Hub adds a permission card with a fresh random ID without recording the open delivery ID on the card, and returns only `{ok:true}`. Its delivered-ID list records event delivery, not which card that delivery created. The upgraded Hub's untracked open can close the previous card and create another without a delivery ID. Thus the same persisted delivered IDs, answered historical card, current unanswered card, pane/session fields, and source machine proof are compatible with either the original open being current or a later untracked open being current. Requiring the original ID to be the last delivered ID and exactly one unanswered card does not distinguish these histories; timestamps are not trusted proof. Clearing on that basis risks clearing the newer card, while staging preserves it but does not settle the requested original hold.

The old Hub's `viewer/app/sessions.js` permission handler creates the card without passing a delivery ID, and `viewer/app/cards.js` generates its ID independently. The current Hub handler in `viewer/app/lead-input.js` closes an existing card on a new untracked open. A protocol or scope decision is needed to resolve this information loss; silently adopting the suggested evidence would violate the explicit newer-untracked protection.

## Validation

Command: `node /tmp/wc-1000/861e17b4533d/wheelchair-durable-build.vI9nbR/legacy-open-across-hub-upgrade.cjs` (log: scratch directory recorded in `/tmp/wc-r8-worker47-scratch`).

```text
exit 1
TAP version 13
machine: screen startup cleanup failed: wcscreen-fdb113b369e0.slice
machine service listening on 127.0.0.1:41415
fatal: not a git repository (or any parent up to mount point /)
Stopping at filesystem boundary (GIT_DISCOVERY_ACROSS_FILESYSTEM not set).
machine: screen startup cleanup failed: wcscreen-fdb113b369e0.slice
machine service listening on 127.0.0.1:39955
{"relays":[{"type":"prompt","id":"1870495d-2d92-49c1-9294-e112843446b9","reply":{"ok":true}},{"type":"prompt-cleared","id":"99c2dc81-54e6-4877-9392-c1dfe7965741","reply":{"ok":true}},{"type":"prompt-cleared","id":"99c2dc81-54e6-4877-9392-c1dfe7965741","reply":{"ok":true,"duplicate":true}},{"type":"prompt","id":"74b22b92-c1f9-4c66-b61b-48ee8dad089f","reply":{"ok":true}},{"type":"prompt-cleared","id":"99c2dc81-54e6-4877-9392-c1dfe7965741","reply":{"ok":true,"duplicate":true}},{"type":"prompt-cleared","id":"99c2dc81-54e6-4877-9392-c1dfe7965741","reply":{"ok":true,"duplicate":true,"applied":false}},{"type":"prompt-cleared","id":"99c2dc81-54e6-4877-9392-c1dfe7965741","reply":{"ok":true,"duplicate":true,"applied":false}},{"type":"prompt-cleared","id":"507cb235-dd17-48e1-bd96-9b3489aaa668","reply":{"ok":true,"applied":false,"staged":true}},{"type":"prompt-cleared","id":"99c2dc81-54e6-4877-9392-c1dfe7965741","reply":{"ok":true,"duplicate":true,"applied":false}},{"type":"prompt-cleared","id":"507cb235-dd17-48e1-bd96-9b3489aaa668","reply":{"ok":true,"applied":false,"staged":true}}],"servicesRestarted":true,"activePromptId":"11504ab9-1c6f-45c1-9e72-610925b90fd3","machinePromptOpen":false,"stagedClearIds":["5450a4fa-3eb0-4385-b9bb-6df8fac2fb40","11504ab9-1c6f-45c1-9e72-610925b90fd3"],"hubPermissionOpen":true,"hubCardAnswered":false,"hubEarlyClears":["11504ab9-1c6f-45c1-9e72-610925b90fd3"],"enrollment":{"status":409,"body":{"error":"legacy prompt clear not acknowledged"}}}
# Subtest: permission first observed on receipt-capable machine and relayed to old Hub can close across Hub upgrade
not ok 1 - permission first observed on receipt-capable machine and relayed to old Hub can close across Hub upgrade
  ---
  duration_ms: 232.892421
  type: 'test'
  location: '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w46/machine/test/lead-delivery-integration.test.js:111:1'
  failureType: 'testCodeFailure'
  error: |-
    Expected values to be strictly equal:
    
    true !== false
    
  code: 'ERR_ASSERTION'
  name: 'AssertionError'
  expected: false
  actual: true
  operator: 'strictEqual'
  stack: |-
    TestContext.<anonymous> (/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc-270b86cb6061-w46/machine/test/lead-delivery-integration.test.js:186:12)
    process.processTicksAndRejections (node:internal/process/task_queues:103:5)
    async Test.run (node:internal/test_runner/test:1054:7)
    async startSubtestAfterBootstrap (node:internal/test_runner/harness:296:3)
  ...
1..1
# tests 1
# suites 0
# pass 0
# fail 1
# cancelled 0
# skipped 0
# todo 0
# duration_ms 754.721809
```

## Choices

- No unsafe inference from an old Hub acknowledgment or timestamps; retain existing behavior pending a design decision.
