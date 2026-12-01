# Map: make feature packages solid

Current flows and evidence are in [package portability and views](../../maps/package-portability-and-views.md), checked against origin/main and this worktree.

```text
coordinator roadmap <-> member records -> sidebar and roadmap -> Agents tree
         |                    |
         -> one-thread handoff -> same-ID import, package data omitted
```

- Handoff carries one thread's bounded history and branch identity, not its package records; import keeps the thread ID. A new coordinator loses its roadmap and a new member loses its backlink. Copying links alone leaves missing members or a missing coordinator unresolved, affecting dependency checks, completion and actions (`viewer/app/handoff.js:77`, `viewer/app/handoff-import.js:15`, `viewer/app/handoff-ops.js:126`, `viewer/app/packages.js:11`, `viewer/app/packages.js:40`, `viewer/app/packages.js:60`). Archived threads cannot currently be exported and coordinators must still meet ordinary stopping-point gates (`viewer/app/handoff.js:128`, `viewer/app/handoff.js:138`).
- Sidebar groups use an in-memory Set, while list width persists in browser localStorage and archive selection uses sessionStorage (`viewer/pages/threads.js:11`, `viewer/pages/threads.js:21`, `viewer/pages/threads.js:100`, `viewer/pages/threads.js:340`).
- Agents filters archived coordinator records before building the package tree; archived members can already appear in a live coordinator's tree. The page's finished-today filter is a second visibility constraint (`viewer/app/agents.js:69`, `viewer/app/agents.js:135`, `viewer/pages/agents.js:148`, `viewer/pages/agents.js:205`). Sidebar and roadmap retain archived package records (`viewer/pages/threads.js:100`, `viewer/pages/threads.js:158`, `viewer/pages/thread.js:1777`).
- Tests and required validation commands are listed in the area map (`viewer/test/app-packages.spec.js:12`, `viewer/test/app-handoff-import.test.js:79`, `CONTRIBUTING.md:79`).

Not checked: machine-side Git internals, deployment and migration policy, and exhaustive accessibility.
