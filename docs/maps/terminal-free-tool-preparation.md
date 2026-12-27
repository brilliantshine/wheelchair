# Map: terminal-free tool preparation

Checked against source commit `7f19846cbabc41aacb24b3c46ed25fe347688715`. Files covered: `machine/service.js`, `machine/lib/{project-mcp,folder-tools,project-keys,shared-tools,private-secret,env-launch}.js`, `connectors/{claude,codex,agy,kimi,pi}/{machine,native}.js`, `connectors/native-{acp,stream}.js` and tests cited below.

```text
terminal start or resume -> primary folder -> project and folder discovery -> keys and server entries
  -> provider filtering and config -> readiness and prompt -> command
native start -> native adapter
```

## 1. Terminal preparation

`prepareLaunch` uses the group's primary worktree for tool discovery, while retaining the workspace for thread detection; assistant and project-lead sessions skip project MCP, and only lead, sub-lead, worker, verifier and researcher roles get project tools (`machine/service.js:3172-3185`, `machine/lib/project-mcp.js:9`). `readProjectMcp` reads and validates the primary folder's `.mcp.json`, returning servers, original names, dropped entries, hash and warnings; missing file is normal, while invalid or unreadable content produces warnings and no MCP (`machine/lib/project-mcp.js:69-79,86-142`).

For tool roles, `prepareLaunch` pins the session's shared-tools selection, optionally refreshes its copy, and calls `folderTools.discover` with primary worktree, copy and executable path; missing shared project or fetch failure is reported, with an older copy used when available. Secondary repositories' tools are explicitly warned about and not loaded (`machine/service.js:3192-3221`, `machine/lib/shared-tools.js:104-176`, `machine/lib/folder-tools.js:81-110`). It chooses project or shared key stores per row, omits unusable and missing-key entries with warnings, groups scripts into a bridge and builds each server entry; Windows forwarding failure omits the affected server. A project MCP name hides the corresponding folder entry (`machine/service.js:3221-3270`, `machine/lib/folder-tools.js:117-125`).

On Linux `privateToolsEntry` adds the reserved private-tools server and removes a colliding project declaration with a warning (`machine/service.js:3271-3282`, `machine/lib/private-secret.js:365-383`). Windows wrappers and HTTP forwards are selected before `commandFor` invokes the provider; failed HTTP forwarding nulls that replacement and logs it, and multi-repo Windows servers are skipped (`machine/service.js:3284-3326`). `updateProjectTools` records readiness and warnings; provider dropped-server filtering follows. Settings use `atomicWrite`; MCP config is written via a temporary file mode 0600 and rename; Antigravity tool directories are chmod 0700 and files 0600 (`machine/service.js:3327-3359`). Project keys eligible for injection go into a 0600 session environment file used by `env-launch`; keys also referenced in arguments or URLs are held back, and store read failure is logged without the value (`machine/service.js:3360-3375`, `machine/lib/project-keys.js:22-47,96-99`).

`beforeLaunch` prepares Windows tools and session environment with a bounded readiness wait; prompt lines describe availability, with shell-only script instructions only on initial launch. Finally the command and redacted journal command are built; config-write failures propagate, while temporary MCP files are removed in a finally block (`machine/service.js:3377-3409,3335-3340`). Terminal-specific cleanup is traced in section 5.
