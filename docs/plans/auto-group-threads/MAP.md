# Map: auto-group threads

Checked against: `3f02540e9a95cda39f3850cc8237e780f60aca5f` (origin/main). See [thread board placement and creation](../../maps/thread-board-placement.md) for the checked flows and covered files.

```text
New thread -> save -> lead starts -> user message
Save for later -> unopened stub -> optional files -> open later
stub card -> unopened child -> open later
board groups + thread -> manual move or Project lead board-move
```

Board membership lives in `boards.json`, not the thread; reads return null both for a missing placement and an explicitly cleared group (`viewer/app/boards.js:16`, `viewer/app/boards.js:50`, `viewer/app/boards.js:108`). A user can set a group on the project board, but the New thread requests do not supply one; the thread and Threads pages inspected have no board-group picker (`viewer/pages/project-board.js:78`, `viewer/pages/new.js:840`, `viewer/pages/new.js:876`, `viewer/pages/thread.js:468`, `viewer/pages/threads.js:260`). Preserving an explicit choice of Ungrouped therefore needs a distinction the current board state does not provide.

Normal creation saves and starts the lead; saved ideas return before starting one. Stub cards save a separate child and set `up_next` without inheriting a group (`viewer/app/threads.js:99`, `viewer/app/threads.js:125`, `viewer/app/cards.js:367`). With attachments, a new lead starts before the first message; saved stubs may temporarily have `saving_files` set (`viewer/pages/new.js:818`, `viewer/pages/new.js:876`, `viewer/app/threads.js:93`). These timing points matter when selecting a group based on the thread's contents.

Project leads already read and move board items, including saved ideas, through scoped actions; ordinary leads lack those board commands (`protocol/app/project-lead.md:77`, `viewer/app/project-lead-actions.js:74`, `viewer/app/wc.js:119`). Project lead enablement is global, and messaging its special conversation can create or restart its session, preserving queued text on a start failure (`viewer/app/project-lead.js:8`, `viewer/app/project-lead.js:65`, `viewer/app/project-lead.js:118`). Current policy says Project leads take messages only from the user, so an automatic placement request requires an explicit policy and delivery path (`viewer/app/project-lead.js:211`, `protocol/app/project-lead.md:8`).

Not checked: all creation callers, package and import paths, existing board-state migration, and tests. Older broad maps cover adjacent surfaces at earlier commits; this map rechecks only the paths named in its linked area map.
