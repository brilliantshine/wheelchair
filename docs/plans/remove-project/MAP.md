# Map: remove project

Checked against: `d42af89f3efc1b7a064b742f7bf345d05bd90410` (origin/main and worktree HEAD). Detailed area map: [project catalog and retained state](../../maps/project-catalog-removal.md).

```text
saved directories + machine scan + previous threads -> New Thread and Projects
thread records + selected URL -> Projects and Threads
project identity -> lead thread + path-scoped settings + machine data
```

The requested removal does not exist yet: `/projects` only lists the path-only registry; removing a saved directory only removes that one settings entry (`viewer/app/routes.js:131-138,514-526`). The Projects page instead assembles rows from ordinary threads, saved directories, discovery and its selected URL; New Thread assembles saved, found and previous paths, including archived threads (`viewer/pages/projects.js:105-128`; `viewer/app/routes.js:196-223`; `viewer/pages/new.js:46-67`). A machine scan will find an eligible repository again while it remains under the default folder (`machine/service.js:2015-2041`).

Project rows and leads use machine plus normalized path, but `projects.json`, template scopes, project lessons and verification defaults use paths without machine identity (`viewer/pages/projects.js:28-31`; `viewer/app/project-lead.js:10-18`; `viewer/app/state.js:239-241,264-272`; `viewer/app/settings.js:58-63,120-129,199-200`). A removal design must decide how to handle same-path projects on different machines, retained threads and archived history, existing lead sessions and records, and the independent settings and machine-local data; none are automatically removed by saved-directory deletion (`viewer/app/routes.js:517-526`; `viewer/app/project-lead.js:113-155`; `machine/lib/project-keys.js:49-55`). Archiving is distinct and can remove worktrees (`viewer/app/threads.js:230-256`; `viewer/app/views.js:100-106`).

The catalog retains discovery results on failure and the Threads page paints a session-storage snapshot before polling, so visibility changes also have cached representations (`viewer/pages/projects.js:540-553,590-609`; `viewer/pages/threads.js:207-222,272-287`). The detailed map records leads, templates, verification, project tools, keys, and worktrees.

Not checked: project-path consumers outside the detailed map's file list, migrations/imports beyond those paths, and live runtime behavior.
