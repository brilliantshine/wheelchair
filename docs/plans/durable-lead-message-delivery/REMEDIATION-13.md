# Remediation 13 — Full suite on the independently verified candidate

Failed full-run candidate: `3ef383a5b31aa5765cfc73f0a97fe7477790f962`. Use it as the picker base and repeat the retry commands below. Comparison: `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

The independent verifier passed Decision 28 and the required Spec, picker, counted delivery and Check Once Built checks. The subsequent full run found one Viewer Node regression and browser expectations outside the Spec's focused browser selection.

```text
commit 3ef383a5b31aa5765cfc73f0a97fe7477790f962
suite viewer-browser exit 1 seconds 1126
suite viewer-node exit 1 seconds 441
suite machine exit 0 seconds 365
suite test-support exit 0 seconds 58
suite sensitivity exit 0 seconds 5
suite codex exit 0 seconds 22
suite install exit 0 seconds 55
suite sudo-helper exit 0 seconds 9
suite secret-helper exit 0 seconds 35
```

The snapshot test failed with one file read instead of zero, and failed again in isolation on the candidate. All 11 snapshot tests passed on the comparison commit. The browser failures clustered around older-machine Send now, immediately accepted messages, unsettled restart context at Archive, a file-only attachment locator and the terminal's separate guidance element. All 25 focused browser cases passed on the comparison commit.

| Task | Fix | Acceptance |
|---|---|---|
| R13-A | Skip empty or missing sent-history files while preserving durable history | Snapshot reads stay cached, and an existing history shard without a spill marker still deduplicates using provider coordinates. |
| R13-B | Seed enrolled, busy Send now in the success fixtures | Current acceptance appears once, and an equal earlier message remains distinct from the new provider-correlated row. The older-machine deferral remains covered. |
| R13-C | Settle restart context before attempting Archive | An authenticated completion lets the existing confirmation test reach the archived state. |
| R13-D | Give queue-display fixtures a busy turn | Test the composer during actual queueing, independent of when the UI refreshes. |
| R13-E | Inspect visible sent attachment content | Preserve file-only upload preview and byte checks and assert the chat hides the raw attachment marker. |
| R13-F | Target the visible terminal typing notice | Keep checking terminal visibility and surface appearance in both layouts and browsers. |

Retry commands:

```bash
node --test --test-concurrency=2 viewer/test/app-snapshot.test.js viewer/test/app-durable-lead-delivery.test.js
npm --prefix viewer run test:browser -- test/app-assistant.spec.js test/app-diagrams-uploads.spec.js test/app-threads.spec.js test/background-rendering.spec.js -g 'queued assistant card presses|paste uploads bytes|send now hands a queued|send now keeps a repeated|dead lead offers Restart|message box posts and shows queued|representative interactions and solid surfaces|thread composer waits for thread data' --workers=4
```

[Full-run summary](/tmp/wc-durable-full-3ef383a5b.Qd6z3v/summary.txt) · [Candidate snapshot failure](/tmp/wc-durable-resume.k5zWnE/app-snapshot-current.log) · [Comparison snapshot](/tmp/wc-durable-baseline.SEVgMQ/app-snapshot.log) · [Comparison browser](/tmp/wc-durable-baseline.SEVgMQ/browser-comparison.log)
