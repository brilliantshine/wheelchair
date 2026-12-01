# Map: command start safety and archive

Checked against: `b021cdadb7587913c86f2ce205912b65e6835949` (origin/main). Detailed flow and covered files: `docs/maps/user-command-surfaces.md`.

```text
waiting -> Run -> machine reserves ID -> starts process -> terminal outcome
    |        |
    |        -> answer lost or non-200 -> waiting -> retry / decline / retract
    -> archive -> stop sessions -> commit and remove checkout
```

The hub persists no intermediate state before dispatch; a failed or lost answer returns 502 while the card remains waiting. Decline or retract can then record a terminal state even if the command started, and the equal-rank actual outcome is ignored. The machine's durable ID reservation makes repeat starts return existing state, with only 500 finished IDs retained (`viewer/app/threads.js:419`, `viewer/app/cards.js:215`, `viewer/app/cards.js:439`, `machine/lib/commands.js:58`, `machine/lib/commands.js:66`). Page errors and the starting indicator exist only in page memory; reload renders the saved state, ordinarily waiting until an outcome arrives (`viewer/pages/thread.js:103`, `viewer/pages/thread.js:1266`, `viewer/pages/thread.js:1915`, `viewer/pages/thread.js:2203`).

The hub serializes press, archive and outcome operations per thread, but once Run returns or fails, archive has no command guard; machine start does not use the archive thread lock. Archive may commit and remove the checkout while a command runs or might have started. An archived thread rejects later presses but accepts terminal outcomes without a lead message (`viewer/app/hub.js:163`, `viewer/app/hub.js:314`, `viewer/app/threads.js:265`, `viewer/app/threads.js:447`, `machine/service.js:1765`, `machine/service.js:1813`, `machine/service.js:1825`, `machine/service.js:2899`, `viewer/app/cards.js:460`). Pending session stops, rebase and upload removal failure already have retry/needs paths (`viewer/app/threads.js:293`).

Needs you and handoff currently recognize waiting, and handoff also recognizes running; a new state would need deliberate handling in both (`viewer/app/views.js:145`, `viewer/app/handoff.js:134`). Previous review rounds identified reload, Talk, decline after failure, non-200 answers and timing from the latest dispatch; their proposed `starting` and archive rules were explicitly split off, not implemented (`docs/plans/user-run-commands/PLAN.md:335`, `docs/plans/user-run-commands/PLAN.md:359`, `docs/plans/user-run-commands/PLAN.md:373`).

Not checked: root helper internals, process behavior outside the command process group, every archive caller, or individual test assertions.
