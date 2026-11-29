# Map: session submission and turn completion

Checked against: `17a9e42406a84b07f1c40a4f223c8900349fcbba` (origin/main; covered source matches worktree HEAD).
Files covered: `machine/service.js`, `machine/lib/hook-in.js`, `machine/lib/hook-post.js`, `connectors/agy/machine.js`, `connectors/agy/manifest.js`, `viewer/app/sessions.js`, `viewer/app/hub.js`, `machine/test/service.test.js`, `viewer/test/app-hub.test.js`, `viewer/test/app-send-now.spec.js`.

```text
message -> hub queue -> ready and idle -> machine submit -> tmux paste and Enter
                           | failure                  | success
                           -> queue timer retries     -> mark busy, record sent
CLI Stop hook -> translate -> machine event spool -> hub closes turn -> queue delivery
```

`enqueue` persists a per-session queue mirrored in `thread.queues`; `deliver` requires a live, ready, idle session with no hold, and `sendNow` moves a chosen user message to the front and skips only the idle requirement (`viewer/app/sessions.js:542`, `viewer/app/sessions.js:558`, `viewer/app/sessions.js:614`). A fresh ready session with no first message is marked idle; first-message sessions start a turn at creation (`viewer/app/sessions.js:290`, `viewer/app/sessions.js:527`, `viewer/app/sessions.js:720`). On submit error the queue stays intact and `delivery_error` is saved. Success shifts the queue, sets `turn_ended` false and `turn_started_at`, records a bounded turn and sent history, and saves (`viewer/app/sessions.js:38`, `viewer/app/sessions.js:580`). The default five-second timer retries only queues that still pass the same delivery gate (`viewer/app/hub.js:55`, `viewer/app/hub.js:105`, `viewer/app/sessions.js:1009`).

The machine rejects ended or unready sessions, loads a uniquely named tmux buffer, pastes bracketed text and sends Enter; it reports success from tmux command results, without checking that the CLI accepted the message (`machine/service.js:1334`, `machine/service.js:2357`). Enter is attempted even if paste failed, so a failed response does not prove no input reached the pane (`machine/service.js:1341`). Login-code submission uses a separate short-circuit chain and deletes the pasted buffer (`machine/service.js:2289`). The optional Pi startup retry sends further Enters only while its startup warning is visible, stopping on working, invalid session or 60 seconds (`machine/service.js:1316`, `machine/service.js:1344`).

Readiness runs every two seconds; startup/trust checks also run every 500 ms for the first 30 seconds, and ready panes are checked for permission prompts (`machine/service.js:476`, `machine/service.js:1253`, `machine/service.js:1289`, `machine/service.js:1300`). At readiness the machine clears and persists `pending_initial` before calling submit; a submit error therefore leaves that initial message cleared (`machine/service.js:1265`). The one-second turn loop calls connector `turnPoller` implementations, not all connectors (`machine/service.js:480`, `machine/service.js:1201`).

Hooks translate before posting; failed posts spool locally, and the machine processes spooled events (`machine/lib/hook-in.js:7`, `machine/lib/hook-post.js:13`, `machine/service.js:1636`). `hook` runs optional `beforeTurnEvent`, copies an explicit `transcript_path`, then calls optional `onTurnEnded`, persists and emits unless ignored (`machine/service.js:1657`). Copies serialize per session, retain complete newline-terminated records, and deduplicate kept lines (`machine/service.js:1503`, `machine/service.js:1518`). The hub closes the current turn and running steps for `turn-ended` or `turn-failed`; failures notify the starter or open a lead needs card, and event state is saved before delivery (`viewer/app/sessions.js:51`, `viewer/app/sessions.js:702`, `viewer/app/sessions.js:730`, `viewer/app/sessions.js:763`). A missing end event leaves `turn_ended` false, so the ordinary retry timer cannot release the queue (`viewer/app/sessions.js:563`, `viewer/app/sessions.js:1009`).

Tests cover tmux paste and Enter (`machine/test/service.test.js:230`), failed event submits and retained delivery errors plus timer retry (`viewer/test/app-hub.test.js:1262`, `viewer/test/app-hub.test.js:1283`, `viewer/test/app-hub.test.js:1342`), and Send now (`viewer/test/app-send-now.spec.js:28`).

Not checked: live tmux or CLI behavior, every event producer and spool failure, and all delivery callers.
