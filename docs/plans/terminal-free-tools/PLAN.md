---
slug: terminal-free-tools
status: verifying
created: 2026-12-27
---

# Agents without terminals get their tools

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

None yet.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Whether Codex applies tool server settings when a thread resumes is unproven | Probe before the Spec relies on it | no | Settled: probed on Codex 0.180.0. Resume applies the settings sent and forgets the old ones. The runner resends them every time |
| W2 | A project server named `wheelchair` collides with Wheelchair's own tools | Settle the rule in the Spec | no | Settled: loads as `project_wheelchair` (D8) |
| W3 | Nothing owns a terminal-free agent's server settings across resume, stop and restart | Name one owner in the Spec | no | Settled: the runner, with `owners.js` cleaning up after a killed one (D7) |
| W4 | A Codex mapper's `wheelchair_result` failed twice with only `could not confirm this operation`; the cause is unknown. `connectors/codex/native.js:90` gives that same text for every failure, including a refused or invalid request | Find the cause and give the agent the real reason. Belongs with the cannot-start messages | no | Moved to round 4 (D4) |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | The plan is thorough (card 98021bcf-f305-7a9a-755a-e47366e3cf3f) | Round 4 puts every project on this | user |
| D2 | The idea is confirmed (card 89537535-3acc-8d68-870f-997e18435c3a) | | user |
| D3 | The live thread fe85c7628f70 (splitting large files) was asked about in round 1 and the answer was to keep the plan as it is. It still has no plan | An overlap already asked is not asked again | defaulted |
| D4 | This round is split in two (card 5dd9eace-d62d-4074-5c33-826abacd242b). This round: project tool servers, folder servers, shared tools and the Windows half of a launch. Round 4: agents that cannot start (fallback, version messages, the "lead must create the plan first" hint) and Kimi mid-turn reports. Round 5: the switch, with everything agreed for it. IDEA.md is changed to match | The halves mostly touch different code, and each is easier to check alone | idea-change |
| D5 | One module, `machine/lib/tool-preparation.js`, prepares tools for terminal and native launches (planning result 8f397d0a-2419-c1ae-d7f7-e311ad15cdae). Alternative: leave terminal code alone and give native a narrower copy | A copy means two edits for every later rule and two chances to differ. The risk is changing terminal launches, held by before-and-after fixtures. Carries round 2's D10 | defaulted |
| D6 | A native session gets tools when its role has them in a terminal and it holds the full command grant from round 2 | Same rule as its command line, so access stays at terminal level | defaulted |
| D7 | Each AI gets servers its own way: a private file for Claude, the app-server's input for Codex, session setup for Antigravity. The runner holds them in memory | Program arguments would show literal values to other users. All three were probed | defaulted |
| D8 | A project server named `wheelchair` loads as `project_wheelchair` on Claude and Antigravity. Collin is told at approval | It would otherwise replace Wheelchair's own tools | defaulted |
| D9 | When a project server loads, the AI's program starts with the machine's environment minus the session token and unreferenced AI sign-in names. Alternative: pass only the names a server mentions | Terminal servers inherit it today, and some need names such as `DISPLAY` or a proxy. Removing sign-in names keeps a tool from changing which account pays | defaulted |
| D10 | A native launch waits up to 30 seconds for the Windows copy, where a terminal waits 45 | The hub gives up on a start after 60 seconds | defaulted |
| D11 | `wheelchair_win` does not gain `editor` | Every agent that gets Windows tools can run `wc.js win editor` | defaulted |
| D12 | Pi's own `.pi/mcp.json` is treated like user-level servers: out of this round, settled before round 5 | It is Pi's own setup, and Wheelchair loads no project servers for Pi in terminals | defaulted |
| D13 | Claude's servers go through an open file with no name. Supersedes D7's private file | Removes the cleanup of key-bearing files, including after a killed runner. Probed | review-round-1 |
| D14 | Only the AI's own sign-in names are removed from the environment, and a server that needs one is left out with a warning. Narrows D9 | A name such as `OPENAI_API_KEY` is harmless to Claude and useful to a tool | review-round-1 |
| D15 | Project servers load only from the probed version of each AI upwards; older supported versions start as today with a warning | Nothing shows older versions accept the new settings, and a start that works today must keep working | review-round-1 |
| D16 | Claude and Antigravity may read resources from loaded servers | Terminals can, and Unity guidance depends on it. Probed on both | review-round-1 |

## Spec

Checked at `7f700d70f`. "Probed" means run against the installed programs. `service.js` alone means `machine/service.js`. "Native" means an agent without a terminal.

```mermaid
flowchart TD
  A[Native launch] --> B{Tool role and full command grant?}
  B -- no --> Z[Start as today]
  B -- yes --> C[prepare: find servers, shared tools, scripts, Windows ports]
  C --> D[Build environment and list removed sign-in names]
  D --> E[nativeServers: apply this AI's skips and version floor]
  E --> F[record: names and warnings of surviving servers]
  F --> G[keyEnv: stored keys for surviving servers]
  G --> H[ready: Windows copy, up to 30 s]
  H --> I{Which AI?}
  I -- Claude --> J[Unnamed open file, fd 3]
  I -- Codex --> K[thread start and resume settings]
  I -- Antigravity --> L[ACP session setup]
  I -- Kimi, Pi --> M[No servers; scripts through wc.js tool]
  J & K & L & M --> N[Agent starts and is told its server names]
```

### Behaviour

Native sessions with the full command grant (`commandAccess`, `machine/lib/native/selection.js:16-24`) and a role in `TOOL_ROLES` (`machine/lib/project-mcp.js:9`) get their terminal's tools.

| AI | Terminal today | Native after this round |
|---|---|---|
| Claude | valid `.mcp.json` servers, folder servers, script bridge, Linux private server (`connectors/claude/machine.js:388-403`) | the same |
| Codex | the same, minus names, `sse` and `${...}` forms it cannot take (`connectors/codex/machine.js:158-180, 594-636`) | the same, with the same skips; no 64 KiB limit, which exists only for argv (`:146-153`) |
| Antigravity | the same, with its own skips (`connectors/agy/machine.js:399-444`) | the same skips |
| Kimi, Pi | no servers, only warnings (`connectors/kimi/machine.js:551-559`, `connectors/pi/machine.js:214-224`); scripts through `wc.js tool` | the same; now includes shared scripts |

- **Roles:** lead, sub-lead, worker, verifier and researcher are identical within an AI. Planning drafters are sub-leads, so they are included. Build, comparison, document and reader profiles do not change the answer; role and grant do.
- **None:** reviewer, mapper, designer, assistant, project lead and its helper (`service.js:3176-3179`), and any session without the full grant, including isolated `sandbox-*` profiles. The hub always asks for `bypass` and `unrestricted` (`viewer/app/sessions.js:1061-1062`), so its thread agents are not affected by that last rule.
- **Groups:** only the primary repository's tools load, and stdio servers run in the primary checkout. Marked Windows servers, Windows folder servers and Godot-on-WSL entries are left out with today's messages (`service.js:3216-3219, 3243, 3319-3325`).
- **Shared tools:** native launch pins the shared copy on the session, as `service.js:3193-3212` does. `/v1/agent/tools` then reports it (`service.js:9117`), so `wc.js tool list` and `run` see shared scripts on every AI.
- Terminal launches, and projects without native enrollment, are unchanged.

### Preparation

`tool-preparation.js` exports four steps, moved from `prepareLaunch` in today's order:

1. `prepare(service, {input, session, adapter, worktree, promptPath, rolePrompt, resume, launchExtras})`: lines 3173-3325, except the `launchContext` call at 3186. Reads `.mcp.json`, pins shared tools, discovers folder tools, checks keys, adds the bridge and private server, wraps Windows commands, opens HTTP forwards and applies group rules. Returns the lists used below, the two prompt values, and the full connector `context`: everything `commandFor` assembles today (`service.js:2014-2018`), including `mcp`, `tools`, `accountDir`, `stateDir` and `extraServers`. `commandFor` passes it to `command`, and native passes the same object to `nativeServers`.
2. `record(service, prepared, built)`: lines 3327-3332. Sets `session.editor_tools` and `session.project_tools`, logs warnings by name, and returns `{loaded, windowsTools, wrappedTools}`. It passes `promptPath` and `rolePrompt` on to `updateProjectTools`.
3. `keyEnv(service, prepared, names)`: the lookup in 3361-3367 and 3375. Returns an in-memory map. Native passes the `.mcp.json` names that survived `nativeServers`, and only their references are injected. The check that holds a key back because some entry puts it in a command, argument or URL still scans every raw entry, as in a terminal (`project-keys.js:96-99`). The terminal passes none and looks up all, as today. Only the terminal caller writes it to `session-env`.
4. `ready(service, prepared, loaded, {baseEnv, timeoutMs})`: lines 3380-3395. Returns `{env, lines}`. Only the terminal caller appends the lines to the prompt file.

Terminal-only work stays in `prepareLaunch`: calling `launchContext` (Codex stop hooks, Antigravity model choice) and passing its result as `launchExtras`, `disableProjectServers`, and every settings, plugin, key and prompt file write. Native passes no `launchExtras`.

`updateProjectTools` rebuilds other AIs' warnings by calling their `command` (`service.js:2036-2064`). A row saved by a native session carries `native: {version}` with the program version it launched on. It is rebuilt with `nativeServers` and that version, so another AI's start neither adds a terminal-only warning nor loses an "update" one. The rebuilt row keeps `native: {version}`. Rebuilds use the names removed for that row's AI (below). `validProjectToolsState` accepts the field, and rows without it work as today.

Whether keyed scripts go through the machine must come from the adapter (`shellToolsOnly` and `keyedToolsByMachine`), not from `machineKeyedTools(session)`, which is true for every native session (`service.js:66-71`) and would drop keyed scripts from Claude's bridge (`:3224-3239`). `machineKeyedTools` keeps its other callers.

### Native launch order (`machine/lib/native/lead.js` `start`)

After `config.commandAccess` is set and before `describeSession`, for eligible sessions:

1. `prepare`. Then build the inherited environment and its list of removed names (Server environment, steps 1 and 2). Then `nativeServers(session, context, {version: versionString, removed})`, which applies every skip. Then `record`. Only servers that survive are recorded, named in instructions, approved, or counted as Windows tools.
2. `keyEnv` for the surviving `.mcp.json` servers, when the manifest has `injectProjectKeys`.
3. `ready` with `timeoutMs: 30000`. The hub waits 60 seconds for a start (`viewer/app/sessions.js:474`) and native also waits up to 20 for its role message (`lead.js:552`), so the terminal's 45 does not fit.
4. Set `config.projectServers`, `config.env`, and the Windows values in `config.shellEnv`; add the lines and server names to `config.sessionInstructions`.
5. Existing checks and `owners.start`. The existing cancellation check after it covers a stop or archive during steps 1-3.
6. If a Windows tool loaded, call `win.afterLaunch(session)` once the runner is confirmed, before the role message. Native returns before the terminal's call (`service.js:2755, 2829`).

Lines go in `sessionInstructions`, not the prompt file: delayed starts compare that file with a saved digest and refuse a change (`lead.js:193`), and they already append `sessionInstructions`. The instructions name each loaded server as the agent sees it. They describe `wc.js tool` once. When `ready` returns its "Folder tools" line (`service.js:3395`), that line replaces the shorter sentence in `describeSession`, so Kimi and Pi keep the `--input` form, the timeout advice and the note about keys.

For Antigravity they also say that `call_mcp_tool`, `read_resource` and `list_resources` may be used with the named servers, since the current text says any unlisted tool ends the turn. Add those three names to the saved `agyTools` (`runner.js:86-88`) when a server loads. When an Antigravity server call is refused, `refusalLabel` returns `<ServerName>.<ToolName>` if that fits its existing pattern, otherwise `a tool`. The hub's follow-up then names the refused call and still lists `call_mcp_tool` as usable (`viewer/app/sessions.js:313-326`).

### Delivery and keys

Every connector with native support implements `nativeServers(session, context, {version, removed})`, returning `{servers, names, loaded, warnings}`. It shares translation with that connector's terminal `command`. Results differ from the terminal's in only four ways: the `project_wheelchair` name, no Codex 64 KiB limit, the version rule below, and servers that need a removed sign-in name. Kimi and Pi return no servers and today's "aren't supported" warnings.

**Program version.** Each AI's servers were probed on one version: Claude 2.1.358, Codex 0.180.0, Antigravity 1.6.4. These are the lowest versions that get servers, kept as `serverMinVersion` in each manifest. On an older version that native still supports, `nativeServers` returns no servers and one warning, such as "project tool servers need Codex 0.180.0 or newer". The agent starts exactly as it does today. This is decided from the version `lead.start` already reads (`versionString`), before anything is recorded or written into instructions, so what the agent is told always matches what it gets.

- **Claude:** the runner passes the servers through an open file that has no name. It creates a mode-0600 file in its private 0700 folder, deletes the name at once, writes the JSON at explicit offsets from 0, and gives the descriptor to Claude as fd 3 with `/dev/fd/3` as a second `--mcp-config` value. It then closes its own copy. Nothing is left on disk to protect or clean up. `--strict-mcp-config` stays, so the JSON lists every accepted server. Probed on 2.1.358 in the runner's streaming mode with a 200 KB config: both configs load, `${NAME}` expands, and the first turn waits for a server that takes 4 s to start. A plain pipe fails with `ENXIO`, because Node's pipes are sockets.
- **Claude resources:** when a server loads, add `ListMcpResourcesTool` and `ReadMcpResourceTool` to `--tools` and `--allowedTools`. Probed: without them Claude cannot read a server's resources, and Unity's guidance starts by listing instances (`machine/lib/win-prompt.js`).
- **Codex:** the same settings go as a `config.mcp_servers` object in `thread/start` and `thread/resume` over the app-server's stdin, with today's `project_<name>` keys, `env_vars`, `bearer_token_env_var`, `env_http_headers`, timeouts and `default_tools_approval_mode: "approve"`. Merge with `sandbox_workspace_write` when present (`connectors/codex/native.js:26-31`). No server setting is in argv. Refactor `codexOverrides` into an object builder plus today's TOML serializer.
- **Antigravity:** entries go in ACP `mcpServers` beside `wheelchair` (`connectors/native-acp.js:150-153`): stdio as `{name, command, args, env: [{name, value}]}`, HTTP as `{type: "http", name, url, headers: [{name, value}]}`. Probed signed in on 1.6.4: `initialize` reports HTTP support, and an ACP stdio server loads, inherits the CLI's environment and answers a real call. The permission request carries `name: "call_mcp_tool"` and `args` equal to `rawInput` with `ServerName`, `ToolName` and `Arguments`, plus one `allow_once` option. `read_resource` and `list_resources` both work without a permission request. Antigravity itself saves the entries it receives in its own mode-0600 conversation file, so only literals already in `.mcp.json` reach it. Stored keys never do.

| What | Where it goes | Terminal comparison |
|---|---|---|
| Stored key named by `.mcp.json` (Claude, Codex) | `config.env`, sent over the runner's IPC pipe (`runner.js:115-117`), then the CLI's environment | Same processes: the CLI and what it spawns. No `session-env` file |
| Folder-tool key | read by `tool-launch.js`, `http-tool-proxy.js` or the bridge; entries carry only names and store paths (`machine/lib/folder-tools.js:117-125`) | Same |
| Literal value written in `.mcp.json` | Claude's unnamed file, or stdin for Codex and Antigravity | Codex improves: today it is in argv |
| `wheelchair_shell` | never gets injected keys; its environment is separate (`lead.js:363-367`) | Narrower. Codex's own shell keeps its terminal behaviour |

Any program running as the same user can still read process environments and the key stores, as today. Never save server entries, `config.env` or keys in `owner.json`, the journal, `sessions.json`, errors or logs. Safe to save: server names, warning text, shared copy path and commit, editor engine names.

**Server environment.** Terminal servers inherit the machine's environment; the native CLI has HOME, USER, LANG, XDG_RUNTIME_DIR and `launchEnv` (`lead.js:341-345`). When a server other than Wheelchair's own `wheelchair-private-tools` loads, build `config.env` in this order:

1. Start from `process.env`.
2. Remove `WHEELCHAIR_SESSION_TOKEN` and the AI's own sign-in and settings names: `ANTHROPIC_*` and `CLAUDE_*` for Claude, `CODEX_*` and `OPENAI_*` for Codex, `GEMINI_*`, `GOOGLE_*` and `ANTIGRAVITY_*` for Antigravity. Each connector owns its list. Log removed names, never values.
3. Apply today's native values, including the chosen account's folder.
4. Add stored keys, then Windows values.

`removed` holds only names that were set in `process.env` and removed in step 2. If an entry references one, `nativeServers` leaves that server out with a warning naming the variable. An unset name is not removed, so `${CLAUDE_PROJECT_DIR:-.}` keeps working as in a terminal. Native Claude uses an API key whenever it sees one, so passing it on could change which account pays. With only the private server, or none, the environment stays as it is today.

### Names and approval

- **`wheelchair`** is reserved for Wheelchair's own server on Claude and Antigravity. A project or folder server with that exact name loads as `project_wheelchair` (then `_2`, `_3` if taken), and the instructions say so. Codex already prefixes every name, and its Wheelchair tools are functions, not a server.
- `wheelchair-private-tools` stays reserved, and `.mcp.json` still hides a folder entry of the same name (`service.js:3264-3282`).
- **Claude:** add `mcp__<name>__*` per loaded server to `--allowedTools`, replacing characters outside `[A-Za-z0-9_-]` with `_`. Claude's permission docs require the wildcard form for names containing `__` or ending in `_`. Two names that normalize alike keep Claude's own behaviour.
- **Codex:** `default_tools_approval_mode: "approve"` per loaded server. Other provider requests stay refused (`connectors/codex/native.js:109`).
- **Antigravity:** approve `call_mcp_tool` only when `ServerName` exactly equals a loaded name, `ToolName` is a non-empty string, and the existing checks pass: `args` equal `rawInput`, matching earlier call, current turn, one `allow_once` option (`native-acp.js:15-26, 78-96`). Antigravity rewrites a space in a server name to `_`; names outside `[A-Za-z0-9_-]` are already skipped (`connectors/agy/machine.js:399-444`), so accepted names arrive unchanged. Track a call by server and tool, so a project tool named `wheelchair_shell` never counts as Wheelchair's.
- No `--permission-mode` change, `--dangerously-skip-permissions` or `mcp__*` rule.

### Lifetime (W3)

The **runner** owns server settings, in memory, from launch until the CLI has exited. No file outlives the moment it is created, so a killed runner leaves nothing behind.

| Event | Result |
|---|---|
| Start, dead-lead restart, live restart, replacement on another account | A new session prepares from the current checkout, keys and shared copy |
| Return from manual Codex control | Same runner sends the same settings on `thread/resume` |
| Machine service restart | Runner and servers are untouched; nothing is prepared again |
| Stop, archive, CLI crash | The runner and its memory are gone; normal stop runs `win.onStop` (`service.js:6021`) |
| Runner killed outright | Nothing to clean up for servers |
| Failed launch | existing cleanup removes the ready file (`service.js:2823-2826`) |

In-place account switching stays refused for native sessions (`service.js:2905`). A changed `.mcp.json`, tool or key takes effect at the next start. During manual Codex control project servers are absent; they return with the agent.

### Windows (WSL)

Order: open HTTP forwards, wrap commands, write `win-ready/<session>` as waiting, prepare the copy for up to 30 seconds, read the Windows values, start the CLI, mark the copy used. `WHEELCHAIR_WINDOWS_PROJECT` and `WSLENV` go to both the CLI and `wheelchair_shell`, as a terminal's shell has them.

A copy that finishes late publishes to the ready file; wrapped tools hold calls and then ask for a retry (`machine/lib/win-tool-proxy.js`). A failed forward leaves out that server with today's message.

Three places treat only tmux sessions as live and would break native tools. Each must also count native agents, through one new method, `heldNativeNames()` in `service.js`. It returns `liveNativeNames()` (`service.js:1371`) plus every launch name in `nativeOwners.owners` whose saved journal does not show it stopped (`saved(owner).process`, as `owners.js:105` does; the in-memory `stopped` flag is not restored after a restart). `saved` can throw while a journal is missing or being written. The method catches that for each owner and counts it as held, so it never throws into a sweep or a launch. It is needed because an agent can be starting before it is in `sessions.json`. It returns null, meaning unknown, while `nativeOwners.invalid` has entries; each caller then keeps everything, as for unknown tmux.


1. `sweepAgyTools` deletes ready files older than 60 seconds for names not in tmux (`service.js:1487, 1524-1530`).
2. `forwards.restore` erases every saved port when no `wc-` tmux session exists. Pass it the union (`machine/lib/win-forward.js:187`, called at `win.js:789`).
3. Bridge startup marks copies used only for tmux sessions (`win.js:796-804`).

`hasLiveTools` and `sweep` already count native names, but give up when tmux is unknown (`win.js:122-125, 747-749`). Keep that; it is the safe answer.

After a service restart, ports reopen on the same numbers and copies are marked again. A ready file still waiting at that moment stays waiting, because its token is only in memory; terminals do the same.

`wheelchair_win` does not need `editor`. Every session that gets Windows tools has the shell, and the prompt lines use `wc.js win editor` (`machine/lib/win-prompt.js`).

### Failures

| Case | Behaviour |
|---|---|
| Unreadable `.mcp.json`, invalid entry, failed shared fetch | Server or source left out, named in the log and the thread's existing project-tools problems. Agent starts |
| Missing program or key for a `.mcp.json` server | As in a terminal: reported in the same places, and the entry is still sent. The server fails by itself |
| Key store unreadable | Log the existing generic line; start without those keys |
| Server crashes or never answers | Agent starts without its tools. Probed: Codex `thread/start` and Claude `initialize` both answer in 0.1 s with a hung server |
| Antigravity waits on a slow server | Probed: with a server that took 15 s, `session/new` answered after 11.4 s, because it stops waiting at about 10 s. That is past today's limits. When it has project servers, raise both 10 s startup limits (`owners.js` `start`, `runner.js` `start`) to 25 s through one `config.startupMs`, whenever any server is sent. Longer fails as today. If this and a slow Windows copy together pass the hub's 60 s, the hub's existing same-attempt retry joins the start |
| Antigravity tool call over 3 minutes | Probed: over ACP it cancels a call after 180 s, where a terminal allows the script bridge 260 (`connectors/agy/machine.js`, `timeoutSeconds`). When a bridge script's `timeout_seconds` is over 170, the Antigravity instructions name it and say to run it with `wc.js tool run` instead |
| Preparation throws | The launch fails before a runner is reserved. Fallback is round 4 |

### Non-goals

Failed-start fallback and wording, Kimi mid-turn reports, default enablement, user-level servers, provider helper agents, skills, and tools during manual Codex control.

### Owners

| Rule or state | Owner | Callers |
|---|---|---|
| Which tools a launch gets, keys, Windows choices, prompt lines | `machine/lib/tool-preparation.js` | `service.js` `prepareLaunch`, `native/lead.js` |
| Translating entries, skips, names the agent sees, removed sign-in names, `serverMinVersion` | each `connectors/<cli>/machine.js` and `manifest.js` | its `command` and `nativeServers` |
| Sending and approving servers | `connectors/{claude,codex}/native.js`, `connectors/native-acp.js` | runner |
| Eligibility, environment and instructions | `machine/lib/native/lead.js` | `startIn` |
| Live server settings and Claude's unnamed file | `machine/lib/native/runner.js` | connector `native.js` |
| Which native agents count as live | `heldNativeNames()` in `machine/service.js` | `sweepAgyTools`, `win.js` startup |
| Shared copy pin | `session.shared_tools`, written by `tool-preparation.js` | launch, `/v1/agent/tools*`, copy cleanup |
| Ready file, copies, ports | `machine/lib/win.js`, `win-forward.js` | both launches, sweeps |

### Validation

```bash
node --test machine/test/folder-tools-launch.test.js machine/test/project-tools-service.test.js machine/test/char-service-branches.test.js machine/test/remediation-r5.test.js
node --test machine/test/project-mcp.test.js machine/test/project-mcp-codex.test.js machine/test/project-mcp-agy.test.js machine/test/native-providers.test.js machine/test/connectors-contract.test.js
node --test machine/test/native-runner.test.js machine/test/comparison-launch.test.js machine/test/multi-repo-workspace.test.js
node --test machine/test/win-tool-service.test.js machine/test/win-tool-sweep.test.js machine/test/win-forward.test.js machine/test/win-forward-service.test.js machine/test/win-service.test.js machine/test/win-tool-ready.test.js
npm --prefix viewer test -- test/app-native-pilot.test.js
node test-support/pick-tests.js --base <merge-base>
```

`CONTRIBUTING.md` requires the picker's commands for the areas touched; the thread's normal full run applies before pushing.

Tests to add. Only files named in Tasks are edited; the other files listed above are run unchanged:

1. Terminal argv, environment, prompt and config files for all five AIs equal a fixture captured before the move: plain, keyed script, keyed `.mcp.json`, group, WSL and resume, where the AI supports them.
2. For the same project, each AI's `nativeServers` and `command` give the same loaded names and warnings, apart from the four named differences, each asserted on its own. A version below `serverMinVersion` gives no servers, one warning and an unchanged launch, and the warning is still there after two starts of different AIs in the thread.
3. Five roles and a planning drafter load servers. Reviewer, mapper, designer, assistant, project lead and a session without the grant do not.
4. Native Claude's bridge includes a keyed script.
5. A sentinel key and a sentinel literal are absent from argv, `owner.json`, the journal, `sessions.json`, logs and shell output; a fake Claude reads its servers from fd 3 while no file with that content exists by name, including after the runner is killed.
6. Codex sends the same `mcp_servers` on start and on resume after manual control.
7. A server named `wheelchair` loads under its alias and Wheelchair's tools still work. Antigravity refuses an unknown server, changed arguments and a second use, and a project tool named `wheelchair_shell` is not treated as Wheelchair's.
8. Environment: ordinary variables arrive with servers, and the session token and the AI's own sign-in names do not. The chosen account's folder survives. A server that references a removed name is left out with a warning, and is absent from the record, the instructions and Windows copy preparation, and its stored keys are not injected. A key that one server uses in a header and a skipped server uses in an argument is held back, as in a terminal. (A port already opened for it in `prepare` may stay until normal cleanup; nothing uses it.) One that references an unset name with a default loads. With only the private server the environment is unchanged.
9. Kimi and Pi send no project servers, keep their "aren't supported" warnings and the full folder-tools line, and `wc.js tool list` shows a shared script.
10. Windows: waiting file before the CLI starts, Windows values in both environments, `afterLaunch` once, a late copy published. A native ready file over 60 seconds old survives the sweep, and ports survive a restart with no tmux session, including when the only native agent is still starting and not yet saved. When every saved native agent has stopped, old ports are not reopened. A missing or changing journal counts as held and raises nothing.
11. A group loads only the primary's servers, run from the primary checkout.
12. A delayed lead start receives the same tool lines.
13. Antigravity's instructions name a bridge script whose timeout is over 170 seconds and no shorter one.
14. With a server loaded, Claude's argv has both resource tools and Antigravity's instructions name its three server tools. Without one, neither does.
15. After one refused Antigravity server call, the hub's follow-up names that call and still offers `call_mcp_tool`.
16. With a fake ACP program and controlled time, a slow Windows copy plus a slow server passes the hub's first deadline. The real hub sends its second request to the real machine, and both settle on one runner and one role message.

### Real checks

- **R1:** Claude (Collin's personal account), Codex and Antigravity each call one `.mcp.json` server, one folder server and one shared tool in a scratch enrolled project, with one keyed server, and Claude and Antigravity each read one server resource. Inspect argv and logs for the sentinel.
- **R2:** Kimi and Pi each run a shared script with `wc.js tool run`.
- **R3:** Codex takeover and return, then another server call.
- **R4:** Antigravity: an HTTP server, a server slow to start, a bridge script over 60 seconds, and one over 180 through `wc.js tool run`.
- **R5:** On the WSL machine, `bash machine/test/windows-live.sh` (exit 77 means its Unity part was skipped), plus a native agent calling a Windows server and a forwarded HTTP server, before and after a machine service restart with no tmux agents. That script does not launch a native agent, so it cannot prove this alone. If Unity is installed, list its instances and make one Unity call; otherwise report it untested.

### Documents

`machine/AGENTS.md` (new module, native rows), `machine/API.md` (native enrollment), `connectors/README.md` and `connectors/contract.js` (`nativeServers`), `protocol/tools.md` (AI limits: Codex's 64 KiB limit is terminal-only), `docs/guide/README.md`, `docs/guide/projects-and-tools.md` and `docs/guide/threads.md`. Remap guide `Source:` lines by script, since `service.js` lines move.

### Tasks

| # | Work | Files | After |
|---|---|---|---|
| T1 | Extract preparation, capturing the fixture first; `heldNativeNames()` and its use in `sweepAgyTools`; the native version on warning rows | `machine/service.js`, `machine/lib/tool-preparation.js`; tests `folder-tools-launch`, `project-tools-service`, `win-tool-sweep` | none |
| T2 | `nativeServers`, delivery formats, names, approval, refusal label, resource tools, version floors, sign-in names; regenerate the connector registry after the manifest change | `connectors/**` code, manifests, registry and contract; tests `project-mcp*`, `native-providers`, `connectors-contract` | none |
| T3 | Windows liveness and `timeoutMs` for `beforeLaunch` (both timers, `win.js:348-353, 412-418`) | `machine/lib/win.js`, `win-forward.js`; tests `win-forward*`, `win-service`, `win-tool-ready` | none |
| T4 | Native launch, environment, instructions, Claude's unnamed file, startup limit | `machine/lib/native/{lead,runner,owners,tools}.js`; tests `native-runner`, `comparison-launch`, `multi-repo-workspace`, `win-tool-service`; tests 15 and 16 in `viewer/test/app-native-pilot.test.js` | T1-T3 |
| T5 | Documents above except `contract.js`, then R1-R5 | docs, `connectors/README.md` | T4 |

T3 calls `heldNativeNames?.()` and falls back to tmux names when it is absent, so it can be tested before T1 merges. R1 to R5 belong to T5 alone.

## Accepted Risks

Real issues consciously not fixed, each with the reason. Part of the spec, not review
scaffolding — an implementer should read these, and later review rounds must not
re-raise them. Rare paths per `protocol/app/realism.md` land here in every mode, with round
`review-round-N`, `verification-N` or `lead-check`.

| Risk | Why accepted | Round |
|------|--------------|-------|
| A machine service restart while a Windows copy is still being prepared leaves wrapped tools asking for a retry until the agent restarts | Two unlikely things at once, and terminals do the same | planning |

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| C1 | A project server takes about 8 s to start on native Codex. The agent can call its tool during its first turn, as the instructions say it is loaded | review-round-1 |

## Review Rounds

At most eight numbered review rounds per round of work. Commit `**Input:**` and `**State:** reserved`
before dispatching the first reviewer. Persist `**Outcome:** clean` or `**Outcome:** unclean`
with triage (superseding `**State:** reserved`), or `**State:** abandoned` when discarding
a round's reports for a reopened plan.

### Round 1 — 2026-12-27

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `839de642938f9983c8cafb1fb544d3ad2a21e2d5`. **Outcome:** unclean.

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | F1: server resources unavailable on Claude and Antigravity | upheld | Resource tools added (D16) |
| intent | major | F2: a referenced sign-in name can change who pays | upheld | Server left out with a warning (D14) |
| intent | minor | F3: folder tools silently lose inherited names | upheld | List narrowed to the AI's own names, removals logged (D14) |
| intent | minor | F4: Kimi and Pi can lose their warnings | upheld | `nativeServers` required for all; test 9 |
| intent | minor | F5: the shorter script-tools line loses help | upheld | Full line kept |
| intent | minor | F6: fixture omits Kimi and Pi | upheld | Test 1 |
| intent | minor | F7: slow server during the first turn | check-once-built | C1; Claude probed |
| mechanics | blocking | F8: HTTP filter runs after names are recorded | upheld | Runtime filter removed; version decides first (D15) |
| mechanics | blocking | F9: extraction leaves inputs and terminal hooks unclear | upheld | Signatures and terminal-only list |
| mechanics | major | F10: missing program or key is not left out today | upheld | Failure table corrected to terminal behaviour |
| mechanics | major | F11: private server and filter order can drop the account | upheld | Ordered steps; private server excluded |
| mechanics | major | F12: killed-runner cleanup lacks evidence | upheld | No named file, no cleanup (D13) |
| mechanics | major | F13: ports erased while a native agent is starting | upheld | `heldNativeNames()` |
| mechanics | major | F14: refusal follow-up drops `call_mcp_tool` | upheld | Refusal label names the server call; test 15 |
| mechanics | major | F15: older program versions unproven | upheld | D15 |
| mechanics | minor | F16: combined Windows and Antigravity delay | upheld | Test 16 |
| mechanics | minor | F17: no-HTTP Antigravity display | declined | The runtime HTTP check is gone; the version rule covers it |
| mechanics | minor | F18: parity wording, test files and R4 ownership | upheld | Exceptions named; tasks fixed |
| mechanics | minor | F19: guide index missing | upheld | Added |

### Round 2 — 2026-12-27

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `5ad849f3f`. **Outcome:** unclean.

**Changed since Round 1:** (diff from `839de6429`)
- Preparation: which inputs each step takes, which work stays terminal-only, native warning rows.
- Delivery: Claude's servers through an unnamed open file; a version floor per AI; every connector implements `nativeServers`; resource tools; Antigravity refusal label.
- Environment: ordered steps, a shorter list of removed names, a server that needs one is left out.
- Lifetime: no key-bearing file to clean up.
- Windows: `heldNativeNames()`.
- Failure rows for missing programs and keys; tests 1, 2, 5, 8 to 10 and 13 to 16; tasks and documents.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | F20: servers using an unset name with a default would be left out | upheld | `removed` holds only names actually set; test 8 |
| intent | minor | F21: a fourth difference, with no step named | upheld | Named; decided in `nativeServers` |
| intent | minor | F22: `list_resources` might ask for permission | upheld | Probed: it does not |
| mechanics | blocking | F23: servers recorded before the environment rule rejects them | upheld | Removed names computed before `nativeServers` |
| mechanics | major | F24: connector context underspecified | upheld | One full `context` for both callers |
| mechanics | major | F25: native warning rows lack a version | upheld | Row saves the version; test 2 |
| mechanics | major | F26: test 16 has no owner | upheld | T4, in the hub fixture |
| mechanics | minor | F27: stopped agents counted after a restart | upheld | Uses the saved journal; test 10 |
| mechanics | minor | F28: registry regeneration missing | upheld | T2 |

### Round 3 — 2026-12-27

**Lanes:** claude / opus (intent, no findings); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `17865e622`. **Outcome:** unclean.

**Changed since Round 2:** (diff from `5ad849f3f`)
- One full connector `context`; warning rows save the native version.
- Launch step 1 computes removed names first, so only surviving servers are recorded or named.
- `removed` covers only names that were set; four named differences.
- `heldNativeNames()` reads the saved journal.
- Tests 2, 8, 10 and 16; T2 and T4 ownership; registry.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | F29: a rejected server's stored key is still injected | downgraded | Minor: a terminal injects the same key into the same program, so nothing new is exposed. Fixed: only surviving servers' keys |
| mechanics | blocking | F30: a port can open for a server later left out | downgraded | Minor: an unused local port, only when a Windows server names the AI's own sign-in variable. Test 8 now allows it |
| mechanics | major | F31: reading a missing or changing journal can throw into a launch | upheld | Counts as held; test 10 |
| mechanics | minor | F32: rebuilt rows can lose the version | upheld | Row keeps it; test 2 |

### Round 4 — 2026-12-27

**Lanes:** claude / opus (intent, no findings); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `a6bf64637`. **Outcome:** clean.

**Changed since Round 3:** (diff from `17865e622`)
- `keyEnv` takes the surviving server names on native launches.
- `heldNativeNames()` counts an unreadable journal as held.
- Rebuilt warning rows keep their version.
- Tests 2, 8 and 10 match.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | F33: filtering by surviving server skips the terminal's key holdback | downgraded | Minor: the server that would expose the key is never started, so nothing leaks. Fixed anyway: the holdback check scans every entry, as in a terminal (`project-keys.js:96-99`); test 8 |

## Prior Work

Parts of the Spec already built before this plan reached Stage 3 — adopted from outside
with work already done, or left behind by an implementation run that died partway.

Stage 3 does not re-implement `pre-existing` items and does not touch their code. Stage 4
verifies them exactly as rigorously as everything else: this code has never been through
the gate, so skipping it would leave the least-trustworthy part of the change as the only
part nobody checked.

Ambiguous evidence means **not done**. A wrong "done" is a silent hole; a wrong "not done"
costs a worker one look.

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
|           | pre-existing / partial | | high / low |

`partial` items are implemented by Stage 3 — the brief names what exists so the worker
completes it instead of restarting it.

## Implementation Tasks

Filled by Stage 3. One row per worker brief.

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: move tool preparation into one module, terminal launch fixture first; `heldNativeNames()` and the ready-file sweep; native version on warning rows | `machine/service.js`, `machine/lib/tool-preparation.js`; tests `folder-tools-launch`, `project-tools-service`, `win-tool-sweep`; launch fixture | heavy / gpt-6.2-sol (step up after attempt 2 came back wrong) | wc-c2933bae8877-worker-25 | Spec Validation lines 1 and 3; Spec tests 1, 4, 8, 10, 11 (parts) | done |
| T2 | `nativeServers`, delivery formats, names, approval, refusal label, resource tools, version floors, sign-in names, registry | `connectors/**` except `README.md`; tests `project-mcp*`, `native-providers`, `connectors-contract` | standard / gpt-6.1-terra | wc-c2933bae8877-worker-22 | Spec Validation line 2; Spec tests 2, 5-7, 14 (parts) | done |
| T3 | Windows bridge counts native agents as live; `timeoutMs` for `beforeLaunch` | `machine/lib/win.js`, `win-forward.js`; tests `win-forward*`, `win-service`, `win-tool-ready` | standard / gpt-6.1-terra | wc-c2933bae8877-worker-23 | Spec Validation line 4; Spec test 10 (parts) | done |
| T4 | tricky: native launch, environment, instructions, unnamed file for Claude, startup limit | `machine/lib/native/{lead,runner,owners,tools}.js`; tests `native-runner`, `comparison-launch`, `multi-repo-workspace`, `win-tool-service`, `viewer/test/app-native-pilot` | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-27 | Spec Validation lines 1-5; Spec tests 2-16 | done |
| T5 | Documents named in the Spec, guide `Source:` remap | docs named in the Spec, `connectors/README.md` | standard / gpt-6.1-terra | wc-c2933bae8877-worker-28 | picker, `Source:` check | done |
| T6 | Real checks R1-R4 and C1 | report only | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-31 | R1-R4, C1 | done |
| T7 | Tests for Windows, a refused server call and a slow start (Spec tests 10, 15, 16) | tests `win-tool-service`, `app-native-pilot`; small cause fixes in `machine/lib/native/` | standard / gpt-6.1-terra | wc-c2933bae8877-worker-30 | Spec Validation lines 3-5 | done |
| T8 | Real checks R5 on the Windows (WSL) machine | report only | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-33 | R5 | done |
| T9 | Verification 1, G1: the Antigravity approval test proves each rule on its own | `machine/test/native-providers.test.js` | standard / gpt-6.1-terra | wc-c2933bae8877-worker-34 | `native-providers`, `project-mcp-agy`; each rule broken once | done |
| T10 | Verification 1, G2: the refused server call test uses a server that loads | `viewer/test/app-native-pilot.test.js` | standard / gpt-6.1-terra | wc-c2933bae8877-worker-35 | `app-native-pilot`; each rule broken once | done |
| T11 | Real check R5 with native Codex on the Windows (WSL) machine | report only | standard / gpt-6.1-terra | wc-c2933bae8877-worker-36 | R5.2 with Codex 0.180.0 | done |
| T12 | Real check R5: one native Unity call through the fixture's own editor, if no setting has to change | report only | standard / gpt-6.1-terra | wc-c2933bae8877-worker-37 | R5.3 | done |
| T13 | Real check R5: one native Unity call in a fixture project, with Collin's Unity settings backed up and restored | report only | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-39 | R5.3 | done |

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

- Planning: map gaps. Codex resume is settled by W1. Pi's own server file is D12. Kimi's handling of extra servers is not relied on, because Kimi gets none. Real Windows behaviour is R5.
- Planning: a second look at other threads found no new overlap.
- Ready check 2026-12-27: hub and machine service running; Claude 2.1.358, Codex 0.180.0, Kimi 2.11.0, Antigravity 1.6.4 and Pi 1.10.0 installed; Codex preflight passed. Planning was delegated, so build acceptance is recorded in IDEA.md.
- 2026-12-27 — Build started. Interfaces shared by T1-T4 are fixed in every brief: one connector `context`; `nativeServers` returns sendable `servers` (null when none) with `names[i]` naming `loaded[i]`; connectors list `signInEnv` prefixes; the Claude adapter exposes `serverFile` and the runner puts it on fd 3.
- 2026-12-27 — An outdated AI program warns only when a project or folder server is left out, not when only Wheelchair's own private server would have loaded.
- 2026-12-27 — C1 and R1-R5 are owned by T5.
- 2026-12-27 — T1 attempt 1 (worker-21) reported early with a draft fixture and no code moved. Attempt 2 (worker-24): rewritten brief, effort raised one step to xhigh.
- 2026-12-27 — T3 accepted (band: scout, read by the sub-lead because no scout is available): 106 Windows tests re-run and passing.
- 2026-12-27 — Choice: T3, `win.js` startup: tmux names stay a separate set, so terminal copies are still recovered while native liveness is unknown.
- 2026-12-27 — Choice: T3, tests: port cases use real loopback listeners; the outer and inner deadlines are tested apart with 40-50 ms limits.
- 2026-12-27 — T2 accepted (band: bigger-scout, read by the sub-lead because no scout is available): 121 connector tests and 191 launch and runner tests re-run and passing. Two small corrections (a second copy of the `${NAME}` pattern, hardcoded display and reserved names) and a Codex Windows test go to T1 attempt 3.
- 2026-12-27 — Choice: T2, `connectors/common.js`: object keys are scanned for removed names too, not only values.
- 2026-12-27 — Choice: T2, `connectors/common.js`: whether only Wheelchair's own server would load is decided from its reserved name.
- 2026-12-27 — Choice: T2, `connectors/native-acp.js`: a project call is tracked internally as `project:<server>.<tool>`; Kimi's labels are unchanged.
- 2026-12-27 — Choice: T2, `connectors/codex/machine.js`: translated environment and header maps have no prototype, so any valid name stays data.
- 2026-12-27 — Choice: T2, tests: one shared fixture for the terminal and native comparison, plus focused tests.
- 2026-12-27 — T1 attempt 2 (worker-24) sent back: it changed a value an unchanged test reads, `ready` changed its input, a failed key file write now failed the launch, and the launch fixture depended on this host. Attempt 3 restores its files and corrects these; one step up, to the heavy tier.
- 2026-12-27 — The Spec's T5 is split in two so both halves can run at once: T5 writes the documents, T6 runs R1-R5 and C1.
- 2026-12-27 — T1 accepted (band: self): 454 tests re-run and passing. The launch fixture (30 launches, five AIs) also passes on the code from before the move (`273f89177`), run by the sub-lead.
- 2026-12-27 — Choice: T1, `machine/service.js`: a small `toolPreparationCommand` method lets the module reuse the service's own command runner.
- 2026-12-27 — Choice: T1, launch fixture: it fixes the platform, file mask, `PATH` and Git location, and replaces user ids and session folder hashes, so it does not depend on the host.
- 2026-12-27 — Choice: T1, `machine/lib/project-keys.js`: one `referenceNames` helper, with an option for closed references, now serves both key lookup and removed names.
- 2026-12-27 — Choice: T1, `connectors/common.js`: the version warning takes its name and version from the manifest, so Claude's reads "Claude Code".
- 2026-12-27 — Choice: T1, tests: a failed key file write is forced with a plain file in place of the folder; the Codex Windows test compares the native values with the terminal's.
- 2026-12-27 — T4 attempt 1 (worker-26) stopped with the code connected but only two tests written. Attempt 2: rewritten brief with named corrections and tests, effort raised one step to xhigh. Spec tests 10, 15 and 16 move to a new task, T7, which follows T4.
- 2026-12-27 — T4 accepted (band: self): 455 tests re-run and passing (241, 180 and 34).
- 2026-12-27 — A comparison launch that fails after it is recorded as starting keeps its Windows ready file, as terminals do, because the program may still be alive. The sweep removes it later.
- 2026-12-27 — Choice: T4, `lead.js`: a long script is named only when Wheelchair's own script bridge loaded, since a project server may hide it.
- 2026-12-27 — Choice: T4, `tools.js`: the three Antigravity server tool names live in one constant.
- 2026-12-27 — Choice: T4, `runner.js` and `owners.js`: a resumed conversation keeps its 100 second limit; the 25 seconds apply to first starts.
- 2026-12-27 — Choice: T4, tests: shared session fixtures and a fake ACP program; the startup test speeds up both clocks; the manual-control test changes the project's servers first, to prove the runner resends its own; the comparison and group cases extend existing fixtures.
- 2026-12-27 — T6 attempt 1 (worker-29) ran only the Windows bridge script (passed, Unity part skipped); its scratch hub was set up without the Codex account, so nothing else ran. Attempt 2: brief with the known working setup, effort raised one step to xhigh. R5 moves to its own task, T8.
- 2026-12-27 — T7 accepted (band: bigger-scout, read by the sub-lead because no scout is available): 231 machine and 36 hub tests re-run and passing. No product code changed.
- 2026-12-27 — Choice: T7, tests: a restart is simulated by closing the first service's real listeners and starting a second one on the same state; the hub's 60 second limit is scaled to 1.5 seconds with a test-only preload; a changed `rawInput` stands in for a refused call.
- 2026-12-27 — T8 attempt 1 (worker-32): Windows bridge and Unity test passed; the script's Unity instance step failed on its editor's transport setting; the native agent called neither Windows server, cause not found. It restarts once T6's working harness is known.
- 2026-12-27 — T5 accepted (band: scout, read by the sub-lead because no scout is available): the `Source:` remap was checked against an independent line map of all 1,551 references; protocol tests and the picker's nine suites passed in its worktree.
- 2026-12-27 — Choice: T5, guide: no new question was added; existing answers and one index line were extended, overlapping references were merged, and eight references that were already wrong were corrected.
- 2026-12-27 — T6 accepted (report only, read by the sub-lead): R1 on Codex, Claude and Antigravity, R2, R3, R4 and both C1 runs passed with the real programs. C1: a server that takes 8 s to start was called in Codex's first turn, twice.
- 2026-12-27 — T6 marks Antigravity's keyed `.mcp.json` server as failed because it got no key. That is the Spec's behaviour (stored keys named by `.mcp.json` go to Claude and Codex) and the same as an Antigravity terminal, so it is not a gap. T8 also checks a keyed folder tool on Antigravity.
- 2026-12-27 — Choice: T6, checks: made-up `wcfixture_` names, a local origin and HTTP server; the long script was repeated without naming the shell route; two empty scratch entries stay in Kimi's shared project list because no command removes them.
- 2026-12-27 — T8 attempt 2: rewritten brief with checks to make before each paid turn; effort raised one step to xhigh.
- 2026-12-27 — T8 accepted (report only, read by the sub-lead): on the Windows machine a native Antigravity agent called a Windows server and a forwarded HTTP server before and after a service restart with no tmux agents. The Unity instance step of `windows-live.sh` fails the same way at the merge-base, because the Unity plugin's user-wide transport setting is not Stdio; the native Unity call is untested.
- 2026-12-27 — Choice: T8, checks: Windows Node for both fixtures; the restart is made in process against the same state, with a private tmux socket holding one unrelated session; READY is read from the scratch transcript.
- 2026-12-27 — All tasks accepted; verification attempt 1 starts.
- 2026-12-27 — Verification attempt 1 (verifier-8, Claude) on `84f6c47e0`: FAIL, two test gaps, no product fault. Neither is a rare path. Tasks T9 and T10; see `REMEDIATION-1.md`.
- 2026-12-27 — The lead reports that Codex 0.180.0 is now installed on the Windows machine (`~/.local/bin/codex`; the npm 0.171.0 stays). T11 adds native Codex to R5. It changes no code, so it runs beside T9 and T10.
- 2026-12-27 — The lead asks whether the fixture's own Unity editor can be reached as a marked Windows HTTP server, with no change outside the fixture and no contact with an editor or port already in use. T12 finds out; otherwise the call stays untested with the exact reason. It does not hold up the second verification.
- 2026-12-27 — T9 accepted (band: scout, read by the sub-lead because no scout is available): 70 tests re-run and passing; the sub-lead's own break of the server name check fails the test.
- 2026-12-27 — Choice: T9, `native-providers.test.js`: small record and ask helpers with a label per case; the valid call runs first; a request with no `allow_once` option is also refused by a second guard, so only the two-option case proves the count.
- 2026-12-27 — T10 accepted (band: scout, read by the sub-lead because no scout is available): 36 tests re-run and passing. The server now loads, a matching call to it is approved and a changed one is refused in the same turn.
- 2026-12-27 — Choice: T10, `app-native-pilot.test.js`: the fake program sends the valid call first and the changed one after its answer; decisions are checked before the follow-up; the private-server-off run was made in a scratch copy by setting the platform to a Mac.
- 2026-12-27 — T12 accepted (report only, read by the sub-lead): a native Unity call is not possible within the limits, so it stays untested; COMPLETION.md has the reasons. Unity was not opened. The transport setting read as Stdio, so T8's explanation of the failed `windows-live.sh` step (setting not on Stdio) is not proved; the step still fails the same way at the merge-base.
- 2026-12-27 — Choice: T12, evidence: the server version was read from the existing Windows cache and the public index instead of running `uvx`.
- 2026-12-27 — T11 accepted (report only, read by the sub-lead): on the Windows machine a native Codex 0.180.0 agent called a Windows server and a forwarded HTTP server before and after a service restart with no tmux agents.
- 2026-12-27 — Choice: T11, checks: one Windows Node program serves both transports and logs each call; the service is replaced inside the harness process against the same state and port.
- 2026-12-27 — The lead has asked Collin whether a fixture Unity project may be opened with their settings backed up and restored. Unity stays closed until the answer; the build result waits for it. Verification attempt 2 starts now.
- 2026-12-27 — Collin approved the native Unity check (card 6ddfc98b-4586-689d-7ce3-97109a20c0de): only with no Unity editor or Hub install running, settings backed up first and restored after, the fixture project only, two attempts at most. T13 does it beside verification attempt 2; it changes no code.
- 2026-12-27 — T13 attempt 1 (worker-38) stopped before opening Unity: its own script could not read the registry values back. Nothing was changed and no Unity attempt was used. Attempt 2: rewritten brief (`reg.exe` exports compared with each other, and a rehearsal on a scratch key), effort raised one step to xhigh.
- 2026-12-27 — Verification attempt 2 (verifier-9, Claude) on `9a62c4f8c`: PASS, no gaps. It names the native Unity call as still open. The full run follows.
- 2026-12-27 — Full run on `5c035091b`: all nine suites passed (COMPLETION.md).
- 2026-12-27 — T13 accepted (report only, read by the sub-lead): with Collin's approval, a native Codex agent listed exactly one Unity instance, the fixture's, and read its active scene. One of two attempts used. The MCP for Unity settings are restored; three of Unity's own project path values still point at the deleted fixture copy, because the lead's instruction to put them back did not reach the worker and the backup is gone. Raised with the lead.
- 2026-12-27 — Choice: T13, checks: a text parser over `reg.exe` exports; the Claude cache and the Unity server log were left as they were, as the lead said; Codex used the account already signed in there.
- 2026-12-27 — The lead decided to leave Unity's three project path values as they are and will tell Collin they were not restored. The build result follows.
