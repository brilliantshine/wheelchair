# Map: Better threads sidebar

Checked against: `1954d23b63506510e9392cb692b10ad3dae3c185` (origin/main)

```text
thread records + plan status + project settings
  -> list and features polls -> group and order -> desktop sidebar / mobile Threads page
  -> select row -> thread page
```

The shared list, endpoint projection, grouping, special rows, status derivation, timestamps and refresh/storage behavior are mapped in [the Threads list](../../maps/app-threads-list.md). The same script runs on the standalone Threads page and desktop thread page; mobile hides the embedded list, so both entry points need the same controls (`viewer/pages/threads.html:13`, `viewer/pages/thread.html:15`, `viewer/pages/app.css:173`).

Default order already uses `user_at` with creation fallback, both within and between project groups; it counts user-source messages and card actions rather than only typed turns (`viewer/pages/threads.js:47`, `viewer/pages/threads.js:160`, `viewer/app/sessions.js:583`, `viewer/app/threads.js:549`). Project headings derive from machine and path, or a multi-repo name; package children and pinned conversations have distinct rendering, so search and sort need explicit behavior for each (`viewer/pages/threads.js:49`, `viewer/pages/threads.js:102`, `viewer/pages/threads.js:125`, `viewer/pages/threads.js:201`). Stage labels are assembled from `/features` plus no-plan progress and package states; archived threads are absent from the stage feed (`viewer/app/views.js:35`, `viewer/app/views.js:44`, `viewer/pages/threads.js:62`, `viewer/pages/threads.js:102`, `viewer/pages/threads.js:246`). The list is rebuilt on each poll and asynchronous preview/onboarding updates; controls placed inside it would lose DOM state unless explicitly retained (`viewer/pages/threads.js:160`, `viewer/pages/threads.js:260`, `viewer/pages/threads.js:293`, `viewer/pages/threads.js:308`).

Existing coverage includes last-user ordering, stubs and archive (`viewer/test/app-threads.spec.js:117`); desktop/mobile layout and width (`viewer/test/app-ui.spec.js:43`, `viewer/test/app-ui.spec.js:78`, `viewer/test/app-ui.spec.js:152`); project-lead grouping and same-name paths (`viewer/test/app-project-lead.spec.js:47`, `viewer/test/app-project-lead.spec.js:82`); multi-repo grouping (`viewer/test/app-multi-repo.spec.js:393`); message/card timestamps and stage/needs response (`viewer/test/app-hub.test.js:445`, `viewer/test/app-hub.test.js:459`, `viewer/test/app-hub.test.js:946`). The guide currently describes navigation, package collapse and archive in `docs/guide/threads.md:23`, `docs/guide/threads.md:35`, `docs/guide/threads.md:57`; its Threads index is `docs/guide/README.md:5`.

## What I did not look at

- All card press variants, imported thread histories, and all browser storage keys across every page.
- Actual browser scroll and focus behavior during a refresh; the map describes the source and existing test locations.
