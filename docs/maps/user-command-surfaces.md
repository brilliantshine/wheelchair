# Map: user command surfaces

Checked against: `b021cdadb7587913c86f2ce205912b65e6835949` (origin/main)
Files covered: `viewer/app/card.js`, `viewer/app/cards.js`, `viewer/app/threads.js`, `viewer/app/hub.js`, `viewer/app/machine-client.js`, `viewer/app/routes.js`, `viewer/app/views.js`, `viewer/pages/thread.js`, `viewer/pages/nav.js`, `machine/service.js`, `machine/lib/commands.js`, `sudo-helper/helper.py`, `protocol/app/cards-lead.md`, `protocol/app/lead.md`, `docs/guide/sudo.md`, `machine/test/commands.test.js`, `viewer/test/app-command-card.test.js`, `viewer/test/app-command-card.spec.js`.

```text
lead posts command -> hub stores waiting card -> user confirms Run -> machine starts shell
                                      |                         -> decline or talk -> lead
                                      -> retract -> withdrawn
shell output -> terminal result -> machine retries callback -> hub saves card -> lead and page
```

The lead-only card takes command, does and why; command is bounded to 4096 UTF-8 bytes and excludes NUL (`viewer/app/card.js:57,85,198`; `protocol/app/cards-lead.md:322-330`). The hub stores it waiting, and waiting cards appear in Needs you (`viewer/app/cards.js:322`; `viewer/app/views.js:148-153`). Run requires a second tap; decline and talk are other waiting actions. Running displays only a label; terminal output is displayed after the result (`viewer/pages/thread.js:1915-1955`). The page polls chat every two seconds while visible, and refreshes immediately on becoming visible (`viewer/pages/thread.js:8,2204-2210,2330`; `viewer/pages/nav.js:3-14`).

A press runs under the per-thread lock; it sends card id, thread id, command and checkout to the machine, leaving waiting on an unreachable or invalid reply (`viewer/app/hub.js:317`; `viewer/app/threads.js:419-439`; `viewer/app/machine-client.js:128-138`). The hub-only start endpoint invokes a deduplicating runner (`machine/service.js:2899-2902`; `machine/lib/commands.js:66-80`). It persists running before spawn, then stores a process group id; the detached shell has closed stdin and merged output. First and last 32 KiB are held in memory until exit. Timeout and cleanup signal the group, and restart recovery kills it and records failure (`machine/lib/commands.js:28-56,83-105`).

Terminal outcomes are retried to the authenticated hub callback every two seconds by default; 2xx or 409 deletes the pending entry, while the last 500 finished IDs prevent repeat execution (`machine/service.js:3064`; `machine/lib/commands.js:58-71,107-118`; `viewer/app/routes.js:806-817`). Hub state ranks allow only advancing transitions; terminal fields are sanitized, and one result is queued to a live or fallback lead unless archived (`viewer/app/cards.js:439-489`). The rank rule ignores another `running` update, and machine delivery explicitly skips running entries, so neither currently carries live output (`viewer/app/cards.js:453-458`; `machine/lib/commands.js:111-113`).

Retract changes a waiting command to declined and marks it withdrawn; it does not call the machine (`viewer/app/cards.js:203-219`). Press checks archived, then withdrawn, then assistant; the waiting check happens later in `pressCommand`, so a withdrawn command receives 422 before either assistant or waiting checks (`viewer/app/threads.js:419-421,442-450,527`). The existing regression test explicitly asserts that 422 (`viewer/test/app-command-card.test.js:157-162`).

For comparison, sudo helper's default waiting TTL is 3600 seconds; its in-memory `clean` uses monotonic creation time and changes waiting to expired, invoked under its lock on requests; status polling observes the expiry (`sudo-helper/helper.py:22,91-106,270-282,295-303,316-321`). Command cards are held by the hub instead (`viewer/app/cards.js:322`; `machine/lib/commands.js:66-75`). Protocol and guide describe current command states and limitations (`protocol/app/cards-lead.md:332-340`; `protocol/app/lead.md:1006-1010`; `docs/guide/sudo.md:5-17`).

Tests cover runner validation, deduplication, output bounds, timeout, process-group cleanup, restart, retry and authorization (`machine/test/commands.test.js:24-41`); hub validation, presses, state and errors (`viewer/test/app-command-card.test.js:30-177`); and browser controls, state and output (`viewer/test/app-command-card.spec.js:47-69,145-147,208-213`).

Not checked: other maps' unrelated areas, helper installation and root execution internals, all route authentication middleware, and every browser assertion.
