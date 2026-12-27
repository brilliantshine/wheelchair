# Map: project tools settings and discovery

> Terminal-free launch, tools and access paths were rechecked at worktree `67e9d155ef18c1473734953baa72fa16e867e0b7`; see [terminal-free-gaps MAP](../plans/terminal-free-gaps/MAP.md). This is a focused recheck, not a refresh of the other historical claims below.

> Relevant connector flows were rechecked for Godot planning at worktree `958d31ec6309ec2d028a2c04c9126e3e79434cd6`; see [Godot connector map](../plans/godot-connector/MAP.md). Other claims retain their original checked commit.


Checked against: `3a10d276493a66dbb81f0eee7b4492fb48aaf7f3` (origin/main). Files covered: `viewer/pages/projects.html`, `viewer/pages/projects.js`, `viewer/pages/project-tools.js`, `viewer/pages/settings.css`, `viewer/pages/views.css`, `viewer/pages/settings.js`, `viewer/app/routes.js`, `viewer/server.js`, `machine/service.js`, `machine/lib/project-tools.js`, `machine/lib/folder-tools.js`, `machine/lib/shared-tools.js`, `machine/lib/unity-prep.js`, `machine/lib/win-prompt.js`, `protocol/tools.md`, `docs/guide/projects-and-tools.md`, `docs/guide/README.md`.

```text
Projects Settings -> read project and shared folder rows -> display tools and keys
                  -> edit project MCP servers -> save -> GitHub pull request
agent start -> project worktree + pinned shared copy -> discovery -> agent tools
```

Projects mounts the tools UI for the selected machine and path, using the primary repository for a multi-repo project (`viewer/pages/projects.html:100`, `viewer/pages/projects.js:672`). The page reads `/project-tools/read`, renders project/shared folder rows separately from editable `.mcp.json` servers, and has local key controls (`viewer/pages/project-tools.js:266`, `viewer/pages/project-tools.js:320`, `viewer/pages/project-tools.js:1079`). Styles live in `viewer/pages/settings.css:230` and `viewer/pages/views.css:103`.

The hub forwards read, save, remove-key, key-status, unity-prep and windows-status to the selected machine; read and key-status add the configured shared repository and machine-specific saved paths (`viewer/app/routes.js:86`). Machine routes require hub authorization; save and remove-key serialize by project identity, and Windows status probes eligible ports (`machine/service.js:2702`, `machine/service.js:2708`, `machine/service.js:2732`). Shared key read/save/remove have separate hub and machine routes (`viewer/app/routes.js:104`, `machine/service.js:2746`).

Read fetches the GitHub default branch into a temporary ref and reads `.mcp.json` and project folder definitions there; without an eligible GitHub origin it enters keys-only mode, while shared rows come from the newest existing local shared copy (`machine/lib/project-tools.js:64`, `machine/lib/project-tools.js:119`, `machine/lib/project-tools.js:179`). Save checks the project/key revision and remote baseline; key-only changes write locally, while server changes write `.mcp.json` in a temporary worktree and push a branch for a PR (`machine/lib/project-tools.js:213`, `machine/lib/project-tools.js:229`, `machine/lib/project-tools.js:235`, `machine/lib/project-tools.js:257`).

The Unity button asks the machine for a command, adds a uniquely named stdio entry to the unsaved server list, and polls preparation (`viewer/pages/project-tools.js:384`, `viewer/pages/project-tools.js:395`). Outside WSL prep returns `uvx`; on WSL it finds Windows `uvx.exe`, starts a background package fetch and reports its state (`machine/lib/unity-prep.js:6`, `machine/lib/unity-prep.js:19`, `machine/lib/unity-prep.js:32`). Unity behavior also lives at launch: detected Windows Unity entries cause instructions to select the matching project copy, and sandbox restrictions affect those instructions (`machine/service.js:1279`, `machine/lib/win-prompt.js:5`).

At session start, eligible roles discover project tools in the worktree and shared tools in a pinned copy; project folder names hide shared names and `.mcp.json` names hide folder entries (`machine/service.js:1089`, `machine/service.js:1108`, `machine/lib/folder-tools.js:100`, `machine/service.js:1181`). Folder scripts use a bridge and servers use their own entries (`machine/lib/folder-tools.js:115`). The Settings shared-tools selector stores a repository choice (`viewer/pages/settings.js:3340`, `viewer/app/routes.js:629`); folder format, keys and provider limits are documented in `protocol/tools.md:3`, `protocol/tools.md:72`, `protocol/tools.md:99`, and `protocol/tools.md:127`. User guidance and its index are at `docs/guide/projects-and-tools.md:17` and `docs/guide/README.md:57`.

Not looked at: full connector launch implementations, shared-copy refresh internals, server relay and redaction internals, live Unity or Windows behavior, and exhaustive error cases.
