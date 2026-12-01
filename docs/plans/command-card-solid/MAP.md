# Map: command card hardening

Checked against: `b021cdadb7587913c86f2ce205912b65e6835949` (origin/main). Detailed flow and references: [user command surfaces](../../maps/user-command-surfaces.md).

```text
lead card -> waiting -> Run confirmation -> machine process group -> result -> hub -> lead and page
                |               |              |
             retract         start error     timeout or restart cleanup
                -> withdrawn    -> waiting     -> failed
```

- Stop: machine tracks a group after spawning and already has TERM/grace/KILL cleanup, but exposes only start; `finish` accepts only a running entry. A stop needs to account for the interval before the group id is stored, competition with exit/timeout, and retries (`machine/lib/commands.js:46-64,66-105`; `machine/service.js:2899-2902`). Hub terminal rank and lead message mapping have no cancelled state (`viewer/app/cards.js:439-465,472-478`).
- Live output: output is local buffers until finalization; running entries are skipped by callback delivery and same-rank state updates are ignored. The page polls chat every two seconds and running currently renders only a label, so a live path must update persisted hub state as well as the renderer (`machine/lib/commands.js:88-100,107-116`; `viewer/app/cards.js:450-458`; `viewer/pages/thread.js:8,1942-1943,2204-2210,2330`). Preserve output bounds and terminal-safe handling when designing partial delivery (`machine/lib/commands.js:89,99-100`; `viewer/app/cards.js:441-458`).
- Expiry: waiting cards live on the hub, not in the machine runner. Sudo's one-hour expiry is an in-memory, request-triggered monotonic check, observed through status polling; command expiry needs a hub-side time and delivery path that works across restarts and races with presses (`viewer/app/cards.js:322`; `sudo-helper/helper.py:22,97-103,279-282`; `viewer/app/hub.js:317`).
- Withdrawn press: archive is checked before withdrawal, but withdrawal precedes assistant and waiting checks; the existing test asserts 422. Retract sets state declined, so ordering assistant and waiting ahead of withdrawal changes the requested cases (`viewer/app/threads.js:419-421,442-450,527`; `viewer/app/cards.js:215-219`; `viewer/test/app-command-card.test.js:157-162`).

The command contract and user guide enumerate current controls, outcomes and limitations; their updates belong with behavior changes (`protocol/app/cards-lead.md:322-340`; `protocol/app/lead.md:1006-1010`; `protocol/app/cards.md:240`; `docs/guide/sudo.md:5-17`; `CONTRIBUTING.md:43-44`). Existing targeted tests are `machine/test/commands.test.js`, `viewer/test/app-command-card.test.js` and `viewer/test/app-command-card.spec.js` (examples: `machine/test/commands.test.js:24-41`; `viewer/test/app-command-card.test.js:126-162`; `viewer/test/app-command-card.spec.js:47-69,145-147`).

Not checked: helper installation, all authentication middleware, other command execution facilities, and every test assertion.
