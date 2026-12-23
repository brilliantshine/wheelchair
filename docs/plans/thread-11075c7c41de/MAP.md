# Native project lead paths (partial)

Checked against `692981cc7d793346594ef1cd3ce15901da785ef7`.

```
native tool schema -> native dispatcher -> machine agent route -> hub project policy -> thread snapshot and chat
                                           -> card relay -> hub card admission
```

The project-lead thread schema takes only a thread ID, with no cursor (`machine/lib/native/special.js:12`). The shared hub reader selects open cards, lead queues and the last 30 eligible chat items; it reads the chat before selecting those items, and has no pagination in this action (`viewer/app/assistant-actions.js:110`, `viewer/app/assistant-actions.js:136`). The native dispatcher sets a 10 second timeout for this action and limits non-attachment responses to 512 KiB; excess throws `oversize tool response` (`machine/lib/native/tools.js:598`, `machine/lib/native/tools.js:605`, `machine/lib/native/tools.js:620`). These are concrete limits, not proof of the reported failure in a particular installation.

The machine permits project-lead question, needs, resolve and retract cards in delegated follow updates, attaching its own submit ID; it rejects cards in read-only follow updates (`machine/service.js:8597`). The hub independently checks project-lead card kinds and delegated follow scope (`viewer/app/cards.js:292`, `viewer/app/cards.js:326`). Delegated target actions are restricted to allowed targets and rechecked under the source thread lock (`viewer/app/project-lead-actions.js:259`, `viewer/app/project-lead-actions.js:297`).

All six requested actions are declared in the project-lead native profile (`machine/lib/native/special.js:60`, `machine/lib/native/special.js:69`, `machine/lib/native/special.js:82`). Native discovery and dispatch draw on that profile (`machine/lib/native/tools.js:82`, `machine/lib/native/tools.js:433`); the parity test checks discovery and exercises several dispatches with mocked fetch (`machine/test/native-runner.test.js:2840`, `machine/test/native-runner.test.js:2850`). This does not establish what version a running installation exposes.

Not yet checked: full machine-to-hub read and timeout chain, existing chat pagination, card visibility and closure authority, each action's hub dispatch and runtime behavior, installed version or focused test results. This map is incomplete and must not be treated as the finished assignment.
