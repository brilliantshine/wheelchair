# Map: project board surfaces

Checked against: `c8284d198705c21d411f8c972d9bbf908853ceca` (origin/main). Files covered: `viewer/pages/projects.js`, `viewer/pages/project-board.js`, `viewer/app/boards.js`, `viewer/app/routes.js`, `viewer/test/project-board.test.js`, `viewer/test/app-project-board.spec.js`.

```text
select project and Board -> GET board -> render lanes and groups -> move item -> PUT -> refresh
                                      -> quick manage -> pointer gesture -> PUT
```

Projects mounts the board for the selected project and Board tab, and the project poll refreshes it (`viewer/pages/projects.js:497`, `:1292`). Board GET reads threads and stored board placement, filters archived, special, unpublished and unlinked package items, then returns sorted thread-derived cards (`viewer/app/boards.js:52`). Fixed lanes and group filters drive priority and topic views (`viewer/pages/project-board.js:3`, `:141`). Card links and placement mutations use thread IDs (`viewer/pages/project-board.js:31`, `:222`, `viewer/app/boards.js:135`).

Quick manage supports desktop pointer dragging after six pixels and phone long-press selection and placement; pending optimistic moves roll back on failure (`viewer/pages/project-board.js:31`, `:98`, `:116`). Poll responses are sequenced, and redraw is deferred during a gesture (`viewer/pages/project-board.js:15`, `:26`). Routes expose board read, lane visibility, group management and item moves (`viewer/app/routes.js:198`). The backend and browser suites are `viewer/test/project-board.test.js:1` and `viewer/test/app-project-board.spec.js:1`.

Not checked: every board browser assertion, styling breakpoints, and unrelated page gesture implementations. See `docs/plans/linear-board/MAP.md` for the integration-specific trace.
