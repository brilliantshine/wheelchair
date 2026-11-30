# Session compaction map

Checked against `bcd70f91baa76fa3e0160dd07aa571eca441c055` (origin/main and HEAD). The source-level flow and covered files are in [session compaction runtime](../../maps/session-compaction-runtime.md).

```text
session context reading -> threshold decision -> idle and unheld session
  -> connector command delivery -> completion evidence -> resume queued messages
```

This is the proposed decision shape, not an existing compaction flow. The present hub context readings carry percentages, not token counts, and Antigravity's existing `/usage` probe reports account windows (`connectors/codex/steps.js:59`, `connectors/claude/machine.js:111`, `connectors/agy/machine.js:27`, `connectors/agy/manifest.js:10`). A token threshold needs a verified session measurement source and an explicit connector contract.

The ordinary queue waits for an ended, ready and unheld session, but records each accepted submission as a new turn and may create reply obligations (`viewer/app/sessions.js:559`, `viewer/app/sessions.js:581`, `viewer/app/sessions.js:591`). Antigravity's verification expects transcript or pane evidence, and its fallback end detection requires a user input and planner response (`connectors/agy/machine.js:173`, `connectors/agy/machine.js:203`). Slash-command acceptance and completion must be established independently before relying on that path. Machine-level and hub-level state must also agree when queued messages race the command (`machine/service.js:1366`, `viewer/app/sessions.js:765`).

Settings use hub defaults, normalization, a validated preferences route, and a queued persistent update; the page polls revisions and reconciles drafts (`viewer/app/settings.js:66`, `viewer/app/settings.js:284`, `viewer/app/settings.js:488`, `viewer/app/routes.js:552`, `viewer/pages/settings.js:195`). The checked session start sends settings to machines; live propagation for a new setting is not established (`viewer/app/sessions.js:413`). Role instructions explicitly allow rereading a prompt only after it leaves context (`connectors/agy/machine.js:155`, `machine/service.js:212`).

Not checked: live CLI compaction behavior, Antigravity transcript token fields, all restart/recovery and settings synchronization paths, and tests. Older overlapping maps changed since their checked commits; the linked map rechecks the relevant paths rather than trusting their historical line references.
