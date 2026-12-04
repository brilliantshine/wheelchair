# Map: Save for later auto-grouping

Checked against `46cf752a2251cb7f2ec26aaaaaaf643ad07c2ea1` (origin/main and HEAD). The current code and protocol flow, with detailed pointers, is in [saved ideas and background grouping](../../maps/saved-idea-background-grouping.md).

```text
Save for later -> create stub -> optional uploads -> attachment finalization
                 -> ungrouped and auto-eligible -> open later -> thread lead places
Background request -> Project lead queue -> ready turn -> scoped board action
```

1. No background request is sent by the current stub creation or finalization paths; attachment-only stubs can exist before their paths are saved (`viewer/app/threads.js:100`, `viewer/app/threads.js:113`, `viewer/app/routes.js:1145`, `viewer/pages/new.js:934`). Explicit group and explicit Ungrouped must survive any delayed placement; the existing atomic auto-placement primitive checks both, but Project lead's `board-move` uses a different path that marks any supplied group explicit (`viewer/app/boards.js:144`, `viewer/app/boards.js:157`, `viewer/app/project-lead-actions.js:90`).
2. The Project lead is optional and may need creating, starting or restarting; restart carries queues but retracts open question/needs cards and emits visible restart context. `[wc:from app]` hides its turn and reply, whereas queue count uses the entry's source, so both behaviors matter (`viewer/app/project-lead.js:65`, `viewer/app/project-lead.js:118`, `viewer/app/threads.js:335`, `connectors/hub-common.js:91`, `viewer/app/chat.js:176`). The current role rules allow only user-directed actions and forbid unprompted board work (`protocol/app/project-lead.md:5`, `protocol/app/project-lead.md:44`).
3. The existing scoped `thread` action does not return saved stub context, and its cross-project redaction applies to its result (`viewer/app/assistant-actions.js:46`, `viewer/app/assistant-actions.js:64`, `viewer/app/project-lead-actions.js:47`). The CLI, screen hint, protocol command descriptions and indexed guide answers describe current behavior and are change touchpoints (`viewer/app/wc.js:145`, `viewer/pages/new.html:50`, `protocol/app/project-lead.md:75`, `protocol/app/assistant.md:90`, `docs/guide/README.md:56`, `docs/guide/README.md:69`, `docs/guide/README.md:87`).

The earlier plan explicitly split this work off; its hidden request and attachment timing decisions were superseded, so they are useful history rather than settled requirements for this follow-up (`docs/plans/auto-group-threads/PLAN.md:32`, `docs/plans/auto-group-threads/PLAN.md:39`).

Not checked: other UI surfaces, each connector parser, machine-side transport internals, and tests or their execution.
