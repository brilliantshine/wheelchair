# Map: multi-repository projects

Checked against `6350ecf14d5b58e701cfa31144840ce57ad739b4` (origin/main). The focused [project and repository boundaries map](../../maps/multi-repo-boundaries.md) records the source paths and current flows.

```text
machine + folder -> project -> thread -> repository worktree + branch
  -> plan + agents -> PR + done head -> merge, archive or handoff
```

A project is currently identified by one machine and path, and a thread stores that path, one worktree, branch and default branch (`viewer/app/settings.js:465`, `viewer/app/threads.js:27`, `viewer/app/sessions.js:470`). Adding a list of repositories to the UI alone cannot make a thread span them: session launch and git writes use one recorded worktree, and plan discovery reads that checkout (`viewer/app/sessions.js:303`, `machine/service.js:1836`, `viewer/app/views.js:69`).

Coordination and completion also use the existing boundary: project leads and peers group by machine and path, while the done card, PR gate and handoff each carry a single PR or repository/head (`viewer/app/project-lead.js:15`, `viewer/app/peers.js:44`, `protocol/app/cards-lead.md:133`, `viewer/app/pr-gate.js:10`, `viewer/app/handoff.js:77`). Tools, keys, Try and repo law have their own repository or folder scopes (`machine/lib/project-tools.js:45`, `machine/lib/project-keys.js:49`, `machine/lib/try.js:32`, `protocol/app/repo-law.md:3`).

Older related maps have changed covered files since their checked commits; use the focused current map for these boundaries rather than treating those historical claims as current. Not checked: exhaustive UI interactions, all migration and removal cases, connectors and Windows bridge, every failure path, and tests.
