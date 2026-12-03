# Map: board lane visibility

```text
Board priority header -> lane setting -> per-project board state
                                                |
thread summaries -> Threads list -> visibility decision -> project and package rows
```

The current flow and pointers are in `docs/maps/board-lane-visibility.md`. Priority lanes are fixed and separate from user-defined topic groups (`viewer/app/boards.js:15`, `viewer/pages/project-board.js:150`). Board data is not joined into the thread list today (`viewer/app/routes.js:907`, `viewer/app/routes.js:938`); existing boards have no visibility settings, and unopened stubs default to Backlog (`viewer/app/boards.js:18`, `viewer/app/boards.js:20`).

The list renders package members from the full thread collection and derives project lead rows from projects with shown top-level threads; a visibility rule needs defined behavior for those rows, Needs you, search and archived view (`viewer/pages/threads.js:163`, `viewer/pages/threads.js:220`, `viewer/pages/threads.js:259`, `viewer/pages/threads.js:294`, `viewer/pages/threads.js:324`). The list is also the thread-page sidebar and renders cached data before polling (`viewer/pages/threads.js:3`, `viewer/pages/threads.js:352`). Board refresh and phone quick-manage gestures affect header controls (`viewer/pages/project-board.js:14`, `viewer/pages/project-board.js:159`).

Not checked: all other `/threads` consumers, complete lifecycle paths, and runtime accessibility or visual behavior.
