# Project board usability map

Current implementation and evidence: [project board surfaces](../../maps/project-board-surfaces.md), checked against `3f02540e9a95cda39f3850cc8237e780f60aca5f`.

```text
project Board -> GET items -> filter and render columns -> select placement -> PUT -> refresh
                                  |                                      |
                              five-second poll --------------------------> redraw
```

- Search can use the existing title, stage, placement and status fields, but summary and tags are absent from the exact GET item schema (`viewer/app/boards.js:58`, `viewer/test/project-board.test.js:30`). Filters and counts currently operate on the full fetched item set (`viewer/pages/project-board.js:41`, `viewer/pages/project-board.js:63`).
- Group and lane are independent fields, and the existing PUT can update either or both while retaining an omitted field (`viewer/app/routes.js:92`, `viewer/app/boards.js:109`). Topic columns represent groups; priority columns represent lanes, with filters on the opposite dimension (`viewer/pages/project-board.js:41`, `viewer/pages/project-board.js:60`). Mobile columns can be collapsed (`viewer/pages/views.css:428`, `viewer/pages/project-board.js:65`).
- Polling replaces card and toolbar nodes; only protected group forms are retained with their focused input and selection. A search input or active drag therefore needs its own refresh/focus handling (`viewer/pages/project-board.js:23`, `viewer/pages/project-board.js:87`, `viewer/pages/projects.js:974`). Existing selects already provide accessible placement controls (`viewer/pages/project-board.js:78`).
- Board Node and browser tests and the Firefox inclusion cover current behavior; the user guide and index identify the board instructions (`viewer/test/project-board.test.js:21`, `viewer/test/app-project-board.spec.js:8`, `viewer/test/firefox-specs.js:4`, `docs/guide/projects-and-tools.md:17`, `docs/guide/README.md:66`).

Not checked: design choices for search matching or drag interaction, every unrelated gesture implementation, and underlying status resolution internals.
