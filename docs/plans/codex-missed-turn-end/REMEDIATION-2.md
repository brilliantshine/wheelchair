# Verification attempt 2 remediation

Failed full-run commit `938d3ba889795bf768ca1157932febd012a8e3a5`.

Both independent verifiers passed on that commit. The full machine suite failed `machine/test/steps-turn-end.test.js` in **steps flush at turn end without onTurnEnded**. The old assertion expected `{ spoolOnly: false, flush: true }`; the approved lock-safe hook now uses `{ spoolOnly: true, flush: true }` while preparing the event. The same unmodified test passed on comparison commit `6fc1699d72b8e42e4828710f40ace998b33c0b93`.

Retry command `node --test machine/test/steps-turn-end.test.js`.

T9 updates the existing test to check the genuine hook's local flush, final event spool, lock release and ordinary relay order. No production code changes are needed.

```text
commit 938d3ba889795bf768ca1157932febd012a8e3a5
suite viewer-browser exit 0 seconds 938
suite viewer-node exit 0 seconds 277
suite machine exit 1 seconds 216
suite test-support exit 0 seconds 39
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 25
suite install exit 0 seconds 63
suite sudo-helper exit 0 seconds 8
```
