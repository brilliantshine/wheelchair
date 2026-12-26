# Map: prompt helper reports (partial)

Checked against worktree source at `a4c6f8dc3c1a0b509ef4d480fec71eaba1540472`. This map is incomplete; see Not checked.

```text
helper result card / completed final report
  -> starter's result queue -> ordinary delivery after turn ends -> receipt -> sent history
direct user input to eligible active native lead
  -> exact turn admission -> native runner -> provider -> receipt -> sent history
```

## Reports and queue

Worker, mapper, designer and sub-lead result cards enqueue a `source: 'result'` entry containing a helper-card ID and sender name and instance; some include build or designer card IDs, commit, and private comparison status (`viewer/app/cards.js:832-875`). Reviewers, verifiers and researchers instead have their last completed assistant message turned into a result card and queued with the same source, sender instance and card ID; native reports require a completed native outcome and never fall back to transcript progress (`viewer/app/sessions.js:1460-1549`). Planned comparison verifiers select and register their report before queueing; historical selection finishes the helper without delivering it (`viewer/app/sessions.js:1492-1515`). Planning results have a separate private notice with an ID and `source: 'result'` (`viewer/app/planning.js:66`; `protocol/app/cards.md:217`).

Ordinary delivery is held while a turn is active, and also for compaction, switching, recovery, permission and other holds (`viewer/app/sessions.js:1732-1739,1766-1814`). A stopped helper's exit notice goes to the resolved starter; a failure notice uses `source: 'app'` (`viewer/app/sessions.js:4147,5206-5219`). Quiet-stall notices also use app messages (`viewer/app/quiet.js:75-97`). Researcher reports have a special replacement sub-lead fallback; lead recipients are resolved through the current live lead (`viewer/app/sessions.js:1523-1534`).

## Native steering and receipts

On both an immediate wake and periodic retry, `nativeCorrection` selects a direct user message only for the current live lead with native steer capability, committed enrollment, an active non-initial completion hold and matching session instance/generation. Prompt, in-flight and other gates apply; existing reserved, initialization and priority entries block the correction (`viewer/app/sessions.js:2405-2446,5970-5987`). Thus a sub-lead and a result queue entry independently fail admission. Native enrollment applies beyond lead roles (`viewer/app/lead-input.js:55-61,1673-1685`), but the correction selector is lead-only. Initial role turns are expressly excluded.

The selected entry moves to the head and `deliverEnrolled` receives the exact turn and launch identity (`viewer/app/sessions.js:2424-2431,1966-2005`). Machine native submission requires matching account, session instance and generation, and explicitly rejects a send-now input unless its kind is user and it names a valid turn (`machine/lib/native/lead.js:157-175`). The runner rejects stale turns, pending inputs, permissions, inactive turns and follow-update turns, journals the reservation before writing to the provider, and correlates an accepted steer with the same turn (`machine/lib/native/protocol.js:55-80,99-121`; `machine/lib/native/runner.js:184-205,286-293`). Duplicate IDs reuse the matching journal receipt and conflict on changed payload (`machine/lib/native/protocol.js:55-63`). A refused receipt is no-effect; absent or uncertain evidence remains pending, and the machine does not infer non-delivery while a request is in flight (`machine/lib/native/lead.js:113-154`). These mechanisms do not establish exactly-once model action; they provide submission identity and acceptance evidence.

Codex encodes `turn/steer` with `expectedTurnId` (`connectors/codex/native.js:42-63`). Claude sends a streaming user frame and observes its UUID echo (`connectors/claude/native.js:10-26,51-57`). Pi sends a prompt with `streamingBehavior: 'steer'` and checks the response disposition (`connectors/pi/native.js:10-21,38-47`). Kimi and agy use the shared ACP adapter (`connectors/kimi/native.js:3-4`; `connectors/agy/native.js:3-16`); tests assert ACP adapters do not advertise steer (`machine/test/native-providers.test.js:27`). Local `agy --help` describes stream-json as running a turn for each input line; it does not establish whether ACP has a separate mid-turn facility. Kimi CLI was not found on PATH.

## Tool waits and visibility

The shell starts by waiting at most 20 seconds, and shell_wait races only the job's exit against a 60-second timer; an accepted steer does not wake that race (`machine/lib/native/shell.js:54-67,98-109`). The tool description says to answer a user message and resume waiting (`machine/lib/native/tools.js:71-75`). The runner signals `replyDue` on accepted steer; the wrapper appends reminders to tool results, but starts the reminder snapshot before dispatching that tool (`machine/lib/native/runner.js:200-205`; `machine/lib/native/tools.js:809-817`; `machine/lib/native/reply-due.js:3-4,43`). A shell result currently contains job status and output, not a queued report. Shell availability is limited to the listed coordinator profiles, with additional eligibility checks; the ordinary sub-lead and report profiles do not receive it (`machine/lib/native/tools.js:71-76,246-260`; `machine/lib/native/shell.js:10-13`). Other calls including check, session start, document, screen, project tools and git have a 95-second tool timeout (`machine/lib/native/tools.js:843-847`).

A mid-turn input can have visibility different from the reply: follow-through uses `inputShow` to distinguish input-only from chat depending on existing turn visibility and whether the connector hosts steers as turns (`viewer/app/follow-through-publication.js:73-75`). Cards specify that `[wc:from ...]` input and its reply are hidden, whereas the user's own message and reply are visible (`protocol/app/cards.md:233-248`). Receipts and completion holds bind input and turn (`viewer/app/lead-input.js:645-730`). An accepted steer also schedules a user-reply reminder, which is relevant if non-user input uses the same mechanism (`machine/lib/native/reply-due.js:3-4,43`).

The queue watchdog incorporates native activity (`viewer/app/delivery-checks.js:98-100`). Quiet's stalled-helper ladder sends a notice, can stop a helper after its waiting period only with additional liveness and permission checks, and does not stop simply for 30 minutes of no visible output with queued messages (`viewer/app/quiet.js:75-97,123-147,153-193`). Turn-end reminders distinguish report roles from result-card roles (`viewer/app/quiet.js:374-389,591-594`).

## Role instructions and test anchors

Native worker/verifier start explicitly returns: “Results arrive as a new message. End your turn when waiting for results. Do not poll.” (`machine/lib/native/tools.js:748-754`). Sub-lead instructions also say “wait for it to finish. Never end a turn while waiting on background work” for the full run (`protocol/app/sub-lead.md:405`); this concerns its own background command, not necessarily a helper. Planning sub-leads end their turn after their result is accepted (`protocol/app/planning-sub-lead.md:64`). Lead planning dispatch says “Dispatch, then end the turn” and not to poll (`protocol/app/lead.md:546-558`).

Existing fixtures include native direct-steer ordering and next-turn queuing (`viewer/test/app-durable-lead-delivery.test.js:3919`), verifier report retry (`viewer/test/app-hub-delivery.test.js:210`), native runner steer receipts (`machine/test/native-runner.test.js:3513`), and the remote native build/verifier flow (`viewer/test/app-planning-remote-single.test.js:137-166,346-405`). The latter uses `test-support/native-planning.js`, whose scripted builder starts a verifier (`test-support/native-planning.js:300-324`). A proof must hold that builder's exact native turn open across verifier completion, then assert receipt of that verifier's report in the same turn before allowing settlement; current fixture does not establish that assertion.

## Not checked

- Full result-card admission, all comparison and planned-verification batch/seal/mark-delivered paths, and precise queue IDs and retry semantics.
- Provider CLI internals and actual tool-boundary behavior for Codex, Claude and Pi; whether Kimi or agy ACP provides any separate mid-turn input. The installed Kimi binary was unavailable.
- All visibility and transcript ordering, follow-through dispositions, question holds, succession, replacement, restart and compaction races, and end-to-end loss/duplicate cases.
- All relevant fixtures and the exact synchronization and assertions needed for a runnable proof.
- Existing area maps were not refreshed: their covered files changed since their checked commits, and the instructed fetch is a repository write while this session's CLI is read-only and no fetch tool is available. The full per-map comparison was not completed.
