# Map: terminal tool preparation (partial)

Checked against `6e8bc8e52962489a2d3cfd5d64a0f07e22f0fef2`. Files covered: `machine/service.js`, `machine/lib/native/lead.js`, `machine/lib/native/documents.js`, `connectors/native-acp.js`, `connectors/{claude,codex,kimi,agy,pi}/native.js`, `viewer/app/turn-input.js`.

```text
start -> select native profile -> native runner
                    | no profile, native required -> 409
                    | terminal permitted -> prepareLaunch -> provider command
```

Selection happens before terminal preparation: an admitted native profile returns through `native/lead.start`, while a required native launch without a profile refuses with 409; only the terminal branch calls `prepareLaunch` (`machine/service.js:2741-2756`). The terminal launch substitutes a group's primary worktree before reading `.mcp.json`, excludes special roles from project MCP and restricts folder discovery to tool roles (`machine/service.js:3172-3183`).

Terminal preparation pins or refreshes the shared-tools copy, discovers folder entries, warns about secondary repositories, chooses key stores, checks missing keys, creates script bridge and server entries, and removes names hidden by `.mcp.json`. On Linux it reserves and inserts the private-tools entry (`machine/service.js:3192-3282`). It then constructs WSL replacements, calls the provider, reports warnings, writes provider settings and configuration, writes the key environment file at mode 0600 when needed, prepares the Windows bridge/environment, appends prompt guidance and builds the command (`machine/service.js:3284-3409`). Windows folder server forwarding failures leave that server out; project HTTP forwarding failures likewise replace the server with null and log the failure (`machine/service.js:3252-3261,3291-3308`).

The native Claude adapter passes only the Wheelchair server in strict MCP configuration and explicitly allowlists its tool names (`connectors/claude/native.js:11-15`). ACP passes only the Wheelchair server on session creation or load and exposes no steering capability in its adapter (`connectors/native-acp.js:40-42,150-153`). Pi, Claude, Codex, Kimi and Antigravity specify minimum native versions respectively of 1.10.0, 2.1.348, 0.178.0, 2.10.1 and 1.5.31 (`connectors/pi/native.js:4`, `connectors/claude/native.js:6`, `connectors/codex/native.js:9`, `connectors/kimi/native.js:3`, `connectors/agy/native.js:14`). Adapter configuration errors are converted to 422 and unconfirmed first role input to 503 (`machine/lib/native/lead.js:521-522,547-553`). The native document binding requires a plan assignment and rejects a missing one with `lead must create the plan first` (`machine/lib/native/documents.js:170-181`); the lead startup text instructs the first IDEA commit through the document tool (`machine/lib/native/lead.js:412-416`).

## Not checked

This is a partial trace: provider-specific terminal arguments, key propagation and all sinks, server approval and naming, provider protocol capabilities, lifecycle, shared tool execution, WSL cleanup and live checks, hub failure routing, installation and updates, Kimi's installed ACP capabilities, tests and overlap remain untraced. These need source and local CLI inspection before this map can support planning.
