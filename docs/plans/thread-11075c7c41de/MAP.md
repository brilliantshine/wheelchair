# Native project-lead reads and escalation

Source checked at `c84ae99fa9e3ae140be297b2f25e6144c6962ae1`.

```
native client -> runner and tool dispatcher -> machine agent route -> hub project policy
                                                                 -> thread chat and cards
                                                                 -> board, stub and memory controls
```

## Thread reads

The native schema accepts a thread ID only, with no cursor (`machine/lib/native/special.js:12`). The native client lists the profile and calls the runner, whose ordinary tool deadline is 15 seconds; the dispatcher's HTTP request has a 10-second deadline and a 512 KiB response limit (`machine/lib/native/tool-client.js:8`, `machine/lib/native/tools.js:598`, `machine/lib/native/tools.js:620`, `machine/lib/native/tools.js:783`). Oversize responses and transport failures throw, and the MCP client renders caught failures as the generic `Wheelchair tool unavailable` (`machine/lib/native/tools.js:618`, `machine/lib/native/tools.js:625`, `machine/lib/native/tool-client.js:38`). The authenticated machine route relays to the hub with a 120-second socket timeout, not a wall-clock deadline (`machine/service.js:523`, `machine/service.js:8865`); the earlier native deadline remains decisive.

The hub authenticates the calling project lead, derives project identity, filters other projects and cleans cross-project identifiers (`viewer/app/routes.js:1097`, `viewer/app/project-lead-actions.js:122`, `viewer/app/project-lead-actions.js:136`). The shared reader loads the target snapshot and full hub chat, then returns open cards, lead queues and up to 30 eligible recent chat items; there is no thread-read cursor and cards and queues have no equivalent count bound (`viewer/app/assistant-actions.js:110`, `viewer/app/assistant-actions.js:123`, `viewer/app/assistant-actions.js:136`, `viewer/app/assistant-actions.js:146`). Hub chat concurrently gathers all lead-session transcripts before assembling the chat (`viewer/app/chat.js:462`, `viewer/app/chat.js:471`, `viewer/app/chat.js:709`). Transcript caching uses generation and byte offsets for incremental machine fetches, not user-facing thread pagination (`viewer/app/chat.js:230`). These limits can explain a generic error but do not prove the cause of a particular report.

## Escalation cards and boundaries

The native project-lead profile returns context, file, image, session and scoped action tools; it omits both `wheelchair_question` and generic `wheelchair_card`, although ordinary lead profiles provide them (`machine/lib/native/tools.js:82`, `machine/lib/native/tools.js:197`, `machine/lib/native/tools.js:217`). This is an actual native discovery gap for all four requested escalation operations, not evidence that the machine or hub cannot accept them. The generic card dispatcher validates lead cards and routes them to cards (`machine/lib/native/tools.js:504`, `machine/lib/native/tools.js:552`).

The machine permits project-lead question, needs, resolve and retract during delegated follow updates, stamps its own submit ID, and rejects cards in read-only updates (`machine/service.js:8597`). Hub card admission independently checks current lead and follow scope; delegated turns allow those four kinds and quiet scheduled turns reject cards (`viewer/app/cards.js:292`, `viewer/app/cards.js:326`). Resolve and retract are instructions modifying an eligible existing card, not new stored cards (`viewer/app/cards.js:455`, `viewer/app/cards.js:474`, `viewer/app/card.js:447`). Public chat includes public card records (`viewer/app/chat.js:599`, `viewer/app/chat.js:624`); follow-update transcript visibility is separately handled by connector parsing (`connectors/hub-common.js:11`, `connectors/hub-common.js:351`). Delegated thread mutations are limited to authorized targets and rechecked under the source lock (`viewer/app/project-lead-actions.js:259`, `viewer/app/project-lead-actions.js:297`).

## Six project actions

All six are declared in the native project-lead profile (`machine/lib/native/special.js:60`, `machine/lib/native/special.js:69`, `machine/lib/native/special.js:82`); discovery and dispatch use that same profile (`machine/lib/native/tools.js:82`, `machine/lib/native/tools.js:433`, `machine/lib/native/special.js:110`). The hub dispatches board groups and moves through project-scoped board controls, and saves an idea by creating a stub then placing it; a placement failure returns the created thread and an error (`viewer/app/project-lead-actions.js:450`). Stub edits check the project target and delegated admission before calling updateStub with conflict preconditions (`viewer/app/project-lead-actions.js:520`). Memory actions have a separate authenticated and locked dispatch; writes are refused during fenced follow updates, and correction receives machine-derived turn proof (`viewer/app/project-lead-actions.js:129`, `viewer/app/project-lead-memory.js:268`, `machine/service.js:8822`). The presence of declarations and dispatch is not proof of a running process's version: machine status reports the process version (`machine/service.js:7537`). No installed-version observation was made.

## Focused evidence

`node --test --test-name-pattern='native project-lead and assistant tools cover full wc.js action and parameter parity' machine/test/native-runner.test.js` passed at the mapped checkout. This test asserts discovery and mocks network dispatch, including group, move, memory save and edit conflict; it is not an end-to-end test of all six (`machine/test/native-runner.test.js:2834`). Further focused coverage is in `machine/test/project-lead-delegation.test.js:429` and `machine/test/project-lead-delegation.test.js:492` for stamped follow cards and `viewer/test/app-project-delegation.test.js:1240` for hub card fences; use those fixtures and native discovery tests when changing the flow.

Not checked: a live installed process or a production history, provider-specific transport beyond the native client, and actual execution of the remaining focused suites.
