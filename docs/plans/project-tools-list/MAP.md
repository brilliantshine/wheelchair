# Map: project tools list

Checked against `3a10d276493a66dbb81f0eee7b4492fb48aaf7f3` (origin/main). The current flow and file coverage are in [project tools settings and discovery](../../maps/project-tools.md).

```text
Projects Settings -> machine read -> project + shared rows and project servers
                  -> Add MCP for Unity -> prepare -> unsaved server -> save PR
session start -> worktree + shared copy -> discover -> agent launch
```

The existing Unity control creates a `.mcp.json` server entry, not a folder tool; its WSL preparation and launch-time Unity instructions extend beyond the button (`viewer/pages/project-tools.js:395`, `machine/lib/unity-prep.js:19`, `machine/lib/win-prompt.js:5`). Folder rows currently come from the project's GitHub default branch and an existing shared copy, with sources `project` and `shared`; agent discovery independently reads the session worktree and pinned shared copy (`machine/lib/project-tools.js:119`, `machine/lib/project-tools.js:198`, `machine/lib/folder-tools.js:100`, `machine/service.js:1108`). These paths do not currently supply a wheelchair-shipped source to that listing or discovery (`machine/lib/project-tools.js:119`, `machine/lib/folder-tools.js:100`).

The user guide describes project and shared tools and their keys (`docs/guide/projects-and-tools.md:17`, `docs/guide/projects-and-tools.md:31`); the canonical folder tool format and launch rules are in `protocol/tools.md:3` and `protocol/tools.md:99`. Other guide references include Windows tools, multi-repo primary-only tools, and the project settings entry (`docs/guide/machines.md:29`, `docs/guide/multi-repo.md:25`, `docs/guide/threads.md:29`, `docs/guide/recipes.md:43`).

Existing maps [folder tool keys](../../maps/folder-tool-keys.md), [folder tool launch](../../maps/server-tool-launch.md), and [Windows stdio go-between](../../maps/windows-stdio-gobetween.md) cover deeper mechanisms, but their covered files changed since their recorded commits; recheck their specific claims before reuse. The project-tools map was refreshed for this flow; its earlier connector details are outside its present scope.

Not looked at: full connector launch implementations, shared-copy refresh internals, server relay and redaction internals, live Unity or Windows behavior, exhaustive tests and error cases.
