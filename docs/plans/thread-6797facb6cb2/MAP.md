# Lead responsiveness map

Checked against b73434e041490ec8666f9f15ba419378e6eb55ad.

```text
user message -> hub queue -> eligible native steer or ordinary delivery -> provider receipt
                                                                -> model activity -> public reply
shell command -> running job -> 20-second poll -> same turn continues
blocked lead -> stop or restart -> reconcile old input -> replacement context -> queued input
```

## Evidence and boundaries

- The hub admits direct user input to a running native lead as a steer only with a committed enrollment, matching active turn and no blocking holds or competing reserved entries; it submits against that exact turn (viewer/app/sessions.js:2155, viewer/app/sessions.js:2175). Other queue delivery has its own hold checks, including `native_limit`, restart, recovery and completion holds (viewer/app/sessions.js:1570, viewer/app/sessions.js:1622).
- Native lead submission maps `send_now` to steer, validates user and turn identity, and sends the operation to the runner (machine/lib/native/lead.js:74). The protocol rejects a stale turn or a steer when not active and reserves a durable receipt before sending (machine/lib/native/protocol.js:48). Claude advertises steer and sends user stream messages; its accepted receipt is emitted upon a matching echoed user UUID, while its result emits the final message and end (connectors/claude/native.js:10, connectors/claude/native.js:19, connectors/claude/native.js:44, connectors/claude/native.js:54). Codex sends `turn/steer` with `expectedTurnId` and generates receipt from its response (connectors/codex/native.js:39, connectors/codex/native.js:58, connectors/codex/native.js:172). Acceptance therefore is provider input evidence, not evidence that a public answer has been produced.
- Native shell starts a detached process and polls for completion for up to 20 seconds, returning a job ID and running state; later polls address a job in the same turn. Turn abort stops its process group (machine/lib/native/shell.js:40, machine/lib/native/shell.js:52, machine/lib/native/shell.js:59, machine/lib/native/shell.js:69). A running job can outlive one tool call, but this code ties it to the turn and does not establish that it survives yielding the turn. Lead protocol directs foreground PR polling in windows that can last ten minutes and full-run coverage before push (protocol/app/lead.md:1196, protocol/app/lead.md:1226, protocol/app/repo-law.md:72).
- Shell activity contains start, latest output update, byte count, job count and optional numeric progress (machine/lib/native/shell.js:75, machine/lib/native/shell.js:109). Roster reconciliation remembers native activity (viewer/app/sessions.js:4934), and the agent projection exposes current activity and a helper step (viewer/app/agents.js:84, viewer/app/agents.js:281). These are activity observations, not proof of responsiveness.
- Failed native lead outcomes can set a `native_limit` hold (viewer/app/sessions.js:3838); a keyed route clears it only for the matching live native lead under specified guards (viewer/app/routes.js:1506). A hold label alone does not establish which provider failure occurred.
- Stop and send requires a message ID and turn key and rejects replacement during a recovery hold (viewer/app/routes.js:1552, viewer/app/routes.js:1580). Live restart records and reconciles stop dispatch before proceeding; uncertain stop stays pending (viewer/app/live-restart.js:1178, viewer/app/live-restart.js:1286). Queue and restart-context ordering, including preserved inputs across restart, are exercised in viewer/test/app-restart-queue.test.js:178 and viewer/test/app-restart-queue.test.js:245; reconciliation of the outgoing answer is exercised in viewer/test/app-live-restart.test.js:224.

## Observations supplied for this thread

In cacb815bbfc5, receipts accepted both status messages at 02:12:24 and 02:13:42 UTC on one running turn; the lead repeatedly waited about 20 seconds while full-run continued, and first public status text appeared at 02:16:24. The screenshot's stalls concerned separate helper queues. Both that thread and e0a28a224ddd also had idle lead delivery holds labeled `native_limit`. These observations are supplied by the requester, not independently verified here. They do not prove the provider consumed the questions at a particular model step, why it continued polling, or why either hold arose.

## Focused fixtures and related work

- Native provider encoding and runner receipts, including steering: machine/test/native-providers.test.js:27, machine/test/native-runner.test.js:134; shell wait and cancellation: machine/test/native-runner.test.js:2277.
- Repeated native receipts and same-turn input rendering: viewer/test/app-chat-sent.test.js:164 and viewer/test/app-chat-sent.test.js:186.
- Restart and preserved queue: viewer/test/app-live-restart.test.js:224 and viewer/test/app-restart-queue.test.js:178. Legacy Claude send-now evidence: machine/test/lead-send-now-evidence.test.js:147.
- Adjacent existing maps include docs/maps/lead-chat-delivery.md, docs/maps/send-now-delivery.md and docs/maps/lead-receipt-recovery.md; related plan docs/plans/message-delivery-rethink/MAP.md.

## Not checked

The end-to-end public reply rendering, precise Stop implementation and decision-card recovery, full provider scheduling semantics, screenshot logs, other adjacent plans, and map freshness against the remote default branch were not fully traced. Remote access failed DNS resolution, so existing maps were not certified current. The exact way to yield a lead turn while keeping a native shell job alive remains unresolved.
