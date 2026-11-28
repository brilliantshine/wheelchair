# Map: Antigravity stuck working

Checked against: `17a9e42406a84b07f1c40a4f223c8900349fcbba` (origin/main; relevant source matches worktree HEAD).

```text
hub queue -> tmux paste + Enter -> hub marks turn working
                                      -> agy Stop hook -> matching conversation -> hub marks ended -> next message
                                      -> missing Stop -> queue remains gated
             -> submit error -> message stays queued -> retry timer
```

The reusable [session submission and turn completion map](../../maps/session-submit-turns.md) follows delivery, startup, polls, event handling and tests. The [Antigravity turn and connector map](../../maps/agy-turn-contract.md) covers hook binding, transcript copies and connector enforcement. The older broad maps `app-sessions`, `machine-session-lifecycle`, `harness-connector-dispatch`, `chat-transcript-refresh` and `lead-chat-delivery` have covered files changed since their checked commits; the relevant paths were rechecked in these narrower maps.

The machine's successful submit confirms tmux command success, not CLI consumption; the hub then removes the queue entry and sets the turn busy (`machine/service.js:1334`, `viewer/app/sessions.js:580`). If submission reports an error, the queue is retained and retried, but a paste may already have occurred before an Enter failure (`machine/service.js:1341`, `viewer/app/sessions.js:584`). A missing or ignored agy Stop leaves the hub busy and ordinary queue retries gated (`connectors/agy/machine.js:121`, `viewer/app/sessions.js:563`, `viewer/app/sessions.js:1009`). Initial submission has a separate loss window because `pending_initial` is cleared before submit (`machine/service.js:1269`).

Agy binds the transcript only on a role-marked first normal Stop; the agy transcript field is not the generic `transcript_path` that triggers copying before `onTurnEnded` (`connectors/agy/machine.js:119`, `connectors/agy/machine.js:121`, `machine/service.js:1661`). Any new recovery behavior must fit the connector contract and name-dispatch guard (`connectors/contract.js:24`, `machine/test/name-guard.test.js:143`).

Not checked: live reproduction, external CLI guarantees, every connector's implementation, and every test or consumer outside the cited maps.
