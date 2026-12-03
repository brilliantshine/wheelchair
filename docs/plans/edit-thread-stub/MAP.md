# Map: editing a thread stub

The current end-to-end flow and field consumers are in [thread stub data and surfaces](../../maps/thread-stub-edit-surfaces.md), checked against origin/main `115545f9039f429b4894f4510004d8f0f09a676e`. Earlier maps of the stub lifecycle, New thread, list, thread page, board and assistant/package paths have changed covered files since their checked commits; use the new map for the paths it covers.

```text
save idea / lead card / project lead / package -> saved stub
  -> thread page, Threads list, board and peer discovery
  -> open or await parent -> lead receives saved context and commits
```

- The editable-looking summary is `context`, which also contains attachment path lines and additions from other threads; the source card holds a separate historical title and summary (`viewer/app/threads.js:125`, `viewer/app/routes.js:1092`, `viewer/app/cards.js:313`, `viewer/pages/thread.js:1913`). Replacing context can affect all three kinds of content.
- An unopened stub is identified by `stub` and no sessions; the attachment route additionally excludes archived and frozen threads. Opening starts a session and queues context and commits; package members have a coordinator-only opening path (`viewer/app/threads.js:152`, `viewer/app/threads.js:163`, `viewer/app/routes.js:1106`, `viewer/app/packages.js:128`). Existing browser routes provide attachment append, opening and verification changes, but the checked thread route has no general stub edit operation (`viewer/app/routes.js:897`, `viewer/app/routes.js:1092`, `viewer/app/routes.js:1120`).
- Project and machine determine validation, peer visibility and board identity; placement is stored separately from the thread. Parent dependency controls readiness and opening, while commits become lead instructions, including qualified multi-repo commits (`viewer/app/threads.js:65`, `viewer/app/peers.js:66`, `viewer/app/boards.js:24`, `viewer/app/threads.js:156`, `viewer/app/threads.js:791`). Verification is already independently editable with its own guards (`viewer/app/routes.js:910`).

Not checked: machine upload storage and deletion internals, handoff import/export details, all styling and tests, and consumers outside the area map's covered files.
