# Map: project board

Checked against `02988e838d5ac8bb10b103b41a3d89c188ef1254` (origin/main). Detailed current flow and pointers: [project work and project-lead surfaces](../../maps/project-board-surfaces.md).

```text
project catalog -> selected project -> Work / Settings
thread records -> list summaries -> project work
project lead CLI -> authenticated hub policy -> same-project thread actions
```

- The selected project is machine plus normalized path, including `multi:<id>` for a multi-repo group; hub aliases must resolve to the same machine (`viewer/pages/projects.js:32`, `:86`; `viewer/app/project-lead.js:10`; `viewer/app/multi-repo.js:5`). Existing verification settings use path alone (`viewer/pages/projects.js:494`), so board metadata needs an explicit identity choice.
- Work gets stage rows from `/features`, which excludes unopened stubs and threads without slugs; `/threads?view=list` supplies thread summaries, including stubs, without history (`viewer/app/views.js:39`, `:48`; `viewer/app/routes.js:862`). Stubs are persisted thread records and opening one starts ordinary work (`viewer/app/threads.js:93`, `:124`, `:150`; `viewer/pages/threads.js:117`).
- A Board tab must join the selected-project URL, tab/panel accessibility and phone layout paths (`viewer/pages/projects.html:42`; `viewer/pages/projects.js:89`, `:391`, `:981`; `viewer/pages/views.css:166`, `:182`). Settings mounts its tools lazily and retains drafts (`viewer/pages/projects.js:749`).
- Project-lead actions are allowlisted at CLI and hub, authenticated as the live project lead, scoped to non-special threads of one project, and share assistant action attribution (`viewer/app/wc.js:118`; `viewer/app/project-lead-actions.js:20`, `:62`, `:74`, `:87`; `viewer/app/assistant-actions.js:92`). Its protocol currently prohibits Settings changes and names only the existing actions (`protocol/app/project-lead.md:14`, `:71`). Board management needs its own explicit action and authorization design.
- Hub state uses atomic JSON replacement and per-file transaction queues (`viewer/app/state.js:23`, `:75`, `:86`). Existing tests and user-guide integration points are listed in the detailed map; Firefox coverage is required for drawing, touch, pixels or scroll (`viewer/test/firefox-specs.js:1`; `viewer/AGENTS.md:55`).

Not checked: detailed machine authentication internals, proposed board schema or UI design, and every existing test assertion.
