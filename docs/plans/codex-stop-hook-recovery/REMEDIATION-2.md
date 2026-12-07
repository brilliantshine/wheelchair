# Verification 2 remediation

Checked commit `bf29575cf010cfa3bb5d4eabeeb40a3930a3b523`. The verifier's 327 prescribed and focused tests passed. It found two additional races and one incomplete API description.

## Verifier findings

```text
GAP: S2 pending Stop survives first binding — Binding the startup rollout discards a successor’s already-pending Stop. With two Stops waiting on a rollout that required two bounded passes, only the startup completion was emitted and the successor stayed active. — `machine/lib/structured-turns.js:230`, `connectors/codex/stop-evidence.js:93`, [fixture log](/tmp/wc-1000/36a07ca32be1/wc-scratch-9tNHV1/pending-binding.log)
GAP: Check once built #4 — Rare path: a protected receipt lookup can overwrite an acknowledged receipt from `aborted` back to `running`. The lookup read the rollout while the relay acknowledged the completion, then wrote its pre-acknowledgment result. A subsequent lookup still returned `running`. — `machine/service.js:183`, `machine/service.js:2399`, `machine/lib/structured-turns.js:272`, [fixture log](/tmp/wc-1000/36a07ca32be1/wc-scratch-9tNHV1/receipt-ack-race.log)
GAP: S3 receipt status API contract — The receipt status route says it reports aborts from rollout evidence alone. On structured panes it returns `running` for a consumed submission until the matching completion is acknowledged. The managed submit route also says a successful guarded submit enrolls a new generation, although the non-enrolled `Continue.` path sends without one. — `machine/API.md:26`, `machine/API.md:27`, `machine/service.js:2401`, `machine/lib/managed-turns.js:162`
```

## Tasks

| Task | Fix | Owner | Validation |
|---|---|---|---|
| Previously admitted successor Stop | Resume verification under the newly established pane binding and retain the original observation time. A first-role message from a different turn can leave the successor pending until first binding. | Sub-lead / GPT | Two waiting observations each require bounded reads, then both complete once after first binding. |
| Protected receipt acknowledgement | Read a copy of the structured receipt boundary and recheck the saved receipt after rollout I/O. An acknowledgement arriving while lookup waits keeps its terminal state. | Sub-lead / GPT | Gate a lookup across actual acknowledgement, wait for both operations and read the terminal receipt again. |
| S3 receipt and guarded submit documentation | State when a structured receipt reports running and when a guard-only send skips scanner enrollment. | Sub-lead / GPT | Recheck the route entries against the implementation. |

Both independent reproductions now pass. The targeted machine run passed 59 tests. The acknowledgement race is fixed even though the verifier marked it rare.
