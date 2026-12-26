---
slug: godot-connector
status: verifying
created: 2026-12-25
---

# Optional Godot connector

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

None.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | Godot AI only talks to an editor someone else opened | Wheelchair must open, reuse, identify by `--path` and close the session's editor | yes | Settled: D5, D6 |
| W2 | The chosen server was unproven here | Live trial | yes | Passed 2026-12-25, see Log |
| W3 | Built-in matcher needs exact args | Matching a pinned package | no | Settled: `godot-ai` and `attach` are separate args beside `--from godot-ai==X`, so `args_include` works across pins |
| W4 | How the server starts on Windows | Launch form and project variable | no | Settled: `uvx.exe`, same as Unity; no project variable, agents pick by `session_id` |
| W5 | Map left Unity branches, `unity_open` UI text and per-CLI env passing untraced | Trace each one the Spec relies on | no | Settled: traced in the Spec, sections 1, 3 and 8 |
| W6 | Godot AI's `editor_manage` `quit` calls `get_tree().quit()` with no save check in its handler | Keep agents off it: instruction only, or a way to block it | no | Settled: D12 |
| W7 | `session_activate` changes the active editor for every connected agent | Agents must pass `session_id` on every call | no | Settled: D12 |
| W8 | The very first run on this PC never connected until both editors were reopened; four later cold-start variants connected | What wheelchair or the agent does when an open editor does not appear in the session list | no | Settled: D11 |
| W9 | Opening the project adds an autoload to `project.godot` and creates `.uid` files | Setup steps: open once, commit the add-on and those changes, ignore `.godot/` | no | Settled: Spec sections 2, 4 and 11 |
| W10 | Telemetry is on by default in both the server and the editor add-on | `--disable-telemetry` on the server entry and `GODOT_AI_DISABLE_TELEMETRY=true` in the opened editor's environment | yes | Settled: Spec sections 2 and 7; an editor the user opens by hand needs the setting in its add-on |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Mode is thorough | Collin's choice | user |
| D2 | No designer or mockups | The visible change is one more row in the existing Browse wheelchair tools list, in its existing style | defaulted |
| D3 | Build on hi-godot/godot-ai, telemetry off | Collin's choice after the first card's questions; live trial passed | user |
| D4 | An unsaved editor pauses the merge or cleanup at Godot's own save prompt; never force-quit, never auto-save | Same as Unity today. The trial confirmed a normal close request leaves a changed editor open with nothing lost | defaulted |
| D5 | Wheelchair opens, reuses and closes the session's Godot | Godot AI has no way to open one, and Unity already works this way | defaulted |
| D6 | Wheelchair searches the usual places for the Godot version the project uses; a saved per-PC location overrides it | Collin's choice | user |
| D7 | `win.js` and `AppTracker` keep owning the editor lifecycle; `win-engines.js` picks between `win-unity.js` and a new `win-godot.js` | One owner for the never-lose-work rule and copy lock. Alternatives: a separate Godot owner beside Unity's (Unity code barely touched, but the rule would exist twice and four gates would consult two owners); a new module owning both (moves locks and sync ordering, risking Unity for no user benefit) | defaulted |
| D8 | A saved Godot location is used only when its major.minor matches the project; otherwise search | Opening a game in a different Godot version can convert it. Refines D6 | defaulted |
| D9 | The added Godot card also shows a location line with a Change box, in the page's existing style, without mockups | Needed for D6's override. Amends D2 | defaulted |
| D10 | An editor that restarts itself keeps Wheelchair's ownership | Godot restarts after some settings changes; otherwise Wheelchair would treat its own editor as Collin's | defaulted |
| D11 | An open editor that never appears in the list is closed normally and reopened once, then reported | The only remedy the live trial showed; the cause is unknown | defaulted |
| D12 | Wheelchair blocks the Godot AI calls that quit without saving or do not name an editor | Collin's choice | user |
| D13 | MAP.md's Not checked items are closed for this Spec: `unity_open` display and the remaining Unity branches are traced in section 8; the server entry has no env or `${}`, so per-CLI interpolation is not relied on; `cmd.exe` quoting is not used; its gdharness items no longer apply; locked files keep today's Unity handling; live Godot behavior is covered by the trial, the live check and C1-C5 | Closing check before review | defaulted |
| D14 | A running editor's recorded engine beats fresh detection; merge gates use `usesEditor`; a replacement editor found during a quit wait blocks cleanup | Otherwise removing the tool, a hand-opened copy or a Godot restart could skip the save check | review-round-1 |
| D15 | The wait before D11's reopen is ten minutes, as for Unity | A real game's first import takes minutes | review-round-1 |
| D16 | The guard also refuses a game add-on's promoted `custom_` tools | They ignore `session_id` | review-round-1 |
| D17 | Gates check every engine the copy may have open; Unity's merge condition stays `unity_used`. Supersedes D14's merge-gate clause | Unity must behave as today, and a Unity marker must not hide an open Godot | review-round-2 |

## Spec

"GAI" is the Godot AI source (hi-godot/godot-ai, checked at 4.6.4 main; the release used is 4.6.3). Facts marked † are general Godot or Codex knowledge: the worker who relies on one confirms it first, against live Godot or the CLI's own config reference, and reports a mismatch to the lead.

In short: with the tool added, an agent asks Wheelchair to open Godot on its own copy, finds that copy in Godot AI's list and names it on every call. Wheelchair refuses calls that name no copy or would quit without saving. When the work is merged or cleaned up, Godot is asked to close normally, and the copy is kept if it stays open.

```mermaid
flowchart TD
  A[Agent starts in a game with the Godot tool added] --> B{Is Godot open on its own copy?}
  B -- no --> C[Wheelchair finds the matching Godot and opens the copy]
  B -- yes --> D[Use the open one]
  C --> E[Agent finds its copy in Godot AI's list]
  D --> E
  E --> F{Does the call name a copy, and is it safe?}
  F -- no --> G[Refused, with what to do instead]
  G --> E
  F -- yes --> H[Godot does it: edit, run, screenshot, errors]
  H --> I[Work is merged or cleaned up]
  I --> J{Does Godot close normally?}
  J -- yes --> K[Sync and finish]
  J -- no, unsaved work or opened by the user --> L[Keep the copy and say why]
```

### 1. Engine rules (`machine/lib/win-engines.js`, new)
- `toolEngine(args)`: `unity` if args include `mcp-for-unity`; `godot` if they include both `godot-ai` and `attach`; else null. It replaces the literals at `win-tool-wrap.js:11`, `folder-tools.js:79`, `service.js:3106` and `win-prompt.js:8`.
- `engineFor(worktree, session)`: Unity if root `ProjectSettings/ProjectVersion.txt` exists. Else Godot if `session.editor_tools` includes `godot` and a Godot project is found. Else null, returning today's "This checkout is not a Unity project." A repo that is both is Unity only. This chooses the engine for a new launch only. For status, close, reopening and every gate, a running editor record's own `engine` wins (none recorded = Unity), even if the tool was removed or a Unity marker appeared since. Opening one engine while the other's editor is still running on the copy is blocked: "<Engine> is still open on this copy; close it first."
- `prepareLaunch` (`service.js:3163`) sets the persisted `session.editor_tools` from loaded entries: `.mcp.json` args by name, and an `engine` field that `serverEntry` puts on folder entries. Connectors drop unknown fields from `loaded`, so the service joins each loaded name back to `projectExtraServers` (in scope there, `service.js:3167`) and passes `engine` on to `promptLines`. Connectors need no change for this. It is recomputed on every launch, resume and account switch.
- **Off unless added:** with no Godot tool loaded, no Godot scan, gate, prompt line or launch redirect runs. `win start -- Godot.exe` stays an ordinary tracked app.
- `register()` (`win.js:77`) sets `state.godot_tool` when the session has the tool. `gateEngines(copy, {marker})` returns every engine a gate must check, whichever one a new launch would pick:
  - Godot: `godot_tool`, `godot_used` or a running Godot record.
  - Unity: `unity_used` or a running Unity record; with `marker: true`, also a ProjectVersion file.

### 2. Browse entry
In `builtin-tools.js`:
- id `godot`, name "Godot AI", server name `godot`, `prep: true`, `machine_location: true`
- description: "Connect agents to the Godot editor to work with your game."
- match: `{kind:'stdio', args_include:['godot-ai','attach']}`
- args: `['--from','godot-ai==4.6.3','godot-ai','attach','--disable-telemetry']`
- link: https://github.com/hi-godot/godot-ai#readme
- setup text: "Needs Godot 4.7 or newer, and uv. Install the Godot AI 4.6.3 add-on in your game, enable it, and turn off Telemetry in its settings. Skip its Configure step. Open the game once, then commit the add-on and the changes Godot made, and keep `.godot/` out of git. With Wheelchair in WSL, each agent opens Godot on its own copy; on Mac and Linux, you open each agent's checkout yourself."

Prep:
- Rename `unity-prep.js` to `uvx-prep.js`, exporting `createUvxPrep({detected, winEnv, fetchArgs, label})`. One `uvx.exe` lookup and 10-minute cache is shared; fetch state is per tool. `createUnityPrep` and the `/unity-prep` route keep their exact results.
- Godot prefetches its args with `--help` in place of the telemetry flag. Outside WSL the command is `uvx`, with no fetch.
- An existing entry with another pin still shows as Added and is never rewritten.

### 3. Server launch
- **Guarded (section 9a), but no ready-file proxy, same as Unity.** The server takes no project path: `attach` accepts only ports, excluded domains and telemetry (GAI `attach/main.py:25-47`), and agents choose an editor by `session_id`. The proxy would tie it to copy readiness for no gain. The entry still counts as a Windows tool, so the copy is prepared (`connectors/common.js:57`, `win.js:315`).
- **Claude:** the guarded entry replaces the `.mcp.json` one through the existing replacement path (`connectors/claude/machine.js:371-385`). **Codex:** `-c` overrides as `project_godot` (`codex/machine.js:176`). **Antigravity:** private config (`agy/machine.js:396-440`). The entry has no `${}` or env, so all three accept it.
- **Codex start limit:** the trial's first server start took 10.9 s and Codex's default limit is about 10 s†. For Godot entries only, add `startup_timeout_sec=60`†.
- **Kimi/Pi:** no server tools, so no Godot features.
- **Multi-repo:** on WSL, withhold the entry (`replaceEntries[name]=null`) with the existing "Windows tools are not supported on multi-repo threads yet" line. Today only marked HTTP entries are withheld (`service.js:3161`).
- **Sandboxed Codex:** a `.mcp.json` entry loads, but `win editor` open and close are refused (`win.js:755`); a worker's starter does both with `--for-worker`. If the starter is sandboxed too, the existing rule applies (`sub-lead.md:223`): it tells the lead, who asks the user to open or close that copy by hand. A sandboxed verifier has no such helper and reports COULD NOT TRY. A folder tool is skipped, as today.

### 4. Finding the project
- Root `project.godot` wins. Otherwise use the only `project.godot` from `git ls-files -co --exclude-standard`, ignoring `addons/`. Several: blocked, "Several Godot projects found: <paths>. Wheelchair needs one, or one at the top of the repository."
- Version: first `"N.N"` in `config/features`; `"C#"` there means a .NET build is needed. No version: blocked, "Open and save this project once in Godot so it records its version." Below 4.7: blocked, "Godot AI needs Godot 4.7 or newer; this project uses X."
- Before opening, `.godot/` must be ignored (`git check-ignore`), or the sync's `git add -A` (`win-sync.js:163`) would import the cache. Blocked: "Add .godot/ to .gitignore first."
- If `addons/godot_ai/plugin.cfg` is missing, open anyway and add `note: "The Godot AI add-on is not in this copy; its tools will not connect."`

### 5. Finding Godot (`win-godot.js`)
One PowerShell scan (`# wc:godotfind`), no recursion beyond what is listed. Candidates are `*.exe` with "godot" in the name:
1. running Godot processes' executables
2. `godot*.exe` on PATH, symlinks resolved, skipping `\scoop\shims\`
3. `%LOCALAPPDATA%\Microsoft\WinGet\Packages\GodotEngine.*\`
4. `%USERPROFILE%\scoop\apps\godot*\current\`
5. Steam: `SteamPath` from the registry plus `libraryfolders.vdf`, then `steamapps\common\Godot Engine\`
6. `Godot*\` under Program Files (both), `%LOCALAPPDATA%\Programs` and `C:\`
7. Desktop and Downloads: the folder itself and `Godot*\` inside it

Choosing:
- Read version and .NET from file version info†, falling back to the file name. Drop unreadable files.
- **Never pick `*console.exe`:** it starts the real editor with the same arguments†, so the scan would see two.
- Major.minor must equal the project's. C# requires .NET; otherwise prefer the standard build. Then stable over preview, highest patch, search order.
- None: "Godot X was not found on this PC. Install it, or set its location under Projects → Settings → Tools."

**Saved location:** `<stateDir>/godot.json` `{path, version, dotnet, saved_at}`, mode 0600, written atomically by `win-godot.js` only. At each launch the file's version and .NET are read again (the stored ones are only for display). It is used first when its major.minor matches the project and, for a C# project, it is a .NET build. If the file is gone: blocked, naming the path. If it does not fit: search instead, and if nothing matches say "The saved Godot is X, but this project uses Y, and Y was not found." (or "The saved Godot has no .NET support, which this C# project needs, and no .NET build was found.") This avoids silently upgrading a game.

**API:** `POST /v1/project-tools/godot-location` (hub auth), added to the hub allowlist (`viewer/app/routes.js:209`).
- Body `{path, action: 'read'|'save'|'clear', location?}`; `path` is the project.
- 200: `{supported, project_version, saved: {path,version}|null, found: {path,version}|null, message?}`. `supported:false` outside WSL.
- `save` accepts `C:\...` or `/mnt/...`. 400 with a sentence if it is missing, not an `.exe`, a console build, unreadable or below 4.7.

**UI:** one line on the added Godot card (`project-tools.js:653`), shown when the descriptor has `machine_location` and `supported` is true: "Godot on this PC: 4.8, C:\...\Godot.exe (found automatically)" or "(saved)", or the not-found message. A **Change** button opens one text box with **Save** and **Use automatic**. It applies at once and is not part of the Save PR flow.

### 6. Recognising the editor
`discover(winEnv, copyRoot)` (`# wc:godotscan`) returns Unity's shape (`win-unity.js:36-73`) plus `games`.
- Scan processes named like `*godot*`, plus the base names of the saved location and any live Godot record. Skip `*console.exe`.
- Parse with the shared `commandLineArgs`; stop at `--` or `++`. The path is `--path <p>`, or the folder of an argument ending in `project.godot`†. Normalise slashes and case. It matches when equal to or inside the copy root.
- **editor:** has `--editor`/`-e` or a `project.godot` argument. **batch:** `--headless`, `--import`, `--export-*`, `--build-solutions` or `--script`/`-s`. **game:** any other match. **Project manager:** `--project-manager`/`-p`, or no path; ignored.
- A relative `--path` in a process Wheelchair did not start cannot be resolved, so it does not match.
- State is `open` when there is a window and the title ends in ` - Godot Engine`†, else `starting`. A leading `(*)` sets `unsaved: true`. That is information only, never permission to close: it may not cover every unsaved file.

### 7. Open, reuse, status, close
`win editor` options and result states are unchanged; Godot results add `program`, `unsaved` and `project_windows`: the folder in the copy that holds `project.godot`, which is what the add-on reports as its project path. Status returns it even when no editor is open.
- **Open:** the existing order (copy lock, sync, scan, record, launch; `win.js:218-275`). Args: `--editor --path <project dir in the copy>`. Env: `GODOT_AI_DISABLE_TELEMETRY=true`. Record: `engine:'godot'`, `projectPath` = copy root.
- **Reuse:** the editor open on the selected project folder (`project_windows`). If one is open on another folder inside the copy, opening is blocked: "Godot is open on <path>, but this copy's game is at <project_windows>. Close it first." Status returns the same blocked result; `--close` still acts on Wheelchair's own editor. The gates still count any editor inside the copy. One Wheelchair did not open is `owned:false` and never asked to quit.
- **Restart:** if the recorded editor is gone and the only match has it as `parent` and started later, keep the record and ownership with the new PID. Godot restarts itself after some settings changes†. `win-apps.js` applies this in one helper that every path uses before marking a Godot record exited: `reconcileEditor`, a close request that returns `gone`, and `waitForExit`. The helper scans again and returns that fresh scan, which the caller uses from then on. A qualifying replacement keeps the record under its new PID, with the old quit request cleared so it can be asked once itself. Any other editor, game or batch process in the fresh scan is not adopted, but still blocks a launch or cleanup. Godot only.
- **Redirect:** `win start` of an interactive editor, as section 6 recognises one (`--editor`, `-e` or a `project.godot` argument, relative paths resolved against the copy), on the selected project folder does what `win editor` does; its own program and extra arguments are not used. Otherwise it would be an ordinary job, killed when the session stops. On another folder inside the copy it is refused, naming both folders. `win run` of the same returns "Use win editor for an interactive Godot editor." Headless and game runs stay ordinary.
- **Close:** existing `quitEditor`: a normal window close, wait for exit, never force. Shared messages take the engine label; Unity's text must not change.

### 8. Merge, retirement, sweep, archive
The existing gates run for Godot with the label swapped:
- **Merge preparation and check** (`win.js:446`, `:479`): when `gateEngines` with `marker: false` is not empty. Unity keeps today's condition, `unity_used` alone: a running Unity record already implies it. A Godot copy the user opened by hand is covered through `godot_tool`.
- **Retirement** (`:535`) and the archive pre-sync skip (`:617`): when `gateEngines` with `marker: true` is not empty, as Unity does today.
- **Quit gate:** every engine in that set is scanned and must be clear, so a Unity marker added later cannot hide an open Godot. For Godot, once the editor is gone, a surviving game or batch process blocks.
- **Sweep:** unchanged. It retries kept verifier and planning copies (`:668`), and a retry does not ask again while a quit request is outstanding (`win-apps.js:425`), so a cancelled save prompt is not reopened.
- **Code:** `retire()` returns its engine and stores it in `state.retire`; `archiveFailed` (`win.js:628`) passes it on; `service.js:6018` and `archive-confirmed.js:516` use `godot_open` for Godot and keep `unity_open` otherwise. The thread page shows only the message (`thread.js:1478-1481`), so no UI change.

Text the user can see, inside today's "Windows copy <path>: … Cleanup finishes on its next retry.":
- "Godot is still open. Finish or cancel the save prompt and close Godot by hand."
- "An external Godot editor is using this copy. This editor was opened outside Wheelchair; close it by hand."
- "Multiple Godot editors match this copy. Close the editors by hand and retry."
- "The game is still running from this copy. Close it and retry."
- "A Godot command is still using this copy. Wait for it to finish and retry."
- "The Godot window is missing; restore it and retry."

### 9. Prompt lines (`win-prompt.js`, only when the Godot tool loaded)
All bridge roles:
1. "Godot: your project copy on Windows is `<copy>`." (or the `win info` form)
2. "Check `win editor --status` first. If absent, run `win editor`. If starting, wait. Never open Godot another way."
3. "Then call `session_manage` with op `list` and find the session whose `project_path` is `project_windows` from `win editor --status` (ignore case, slash direction and a trailing slash). Pass its `session_id` on every Godot call; calls without it are refused. List again after any reopen."
4. "Wheelchair blocks `session_activate`, `client_manage`, Godot AI's own quit, calls without `session_id` and `godot://` resources other than `godot://sessions`. Close only with `win editor --close`; it lets Godot ask about unsaved work."
5. "A first open imports every asset and can take several minutes. If the editor is still not listed after ten minutes, run `win editor --close`, wait for absent, then `win editor` once. If the close is refused because the editor was opened outside Wheelchair, or it is still not listed ten minutes after reopening, <role action> with the status you saw."
6. "Save your scenes before closing or finishing. Leave Godot open between tasks. Close it before a headless import or export."

Role action: worker asks its starter and pauses; verifier returns COULD NOT TRY; lead and sub-lead report it and stop. Sandboxed Codex replaces "run `win editor`" and step 5 with asking the starter (worker), COULD NOT TRY (verifier) or reporting it. Researcher, which the bridge refuses (`win.js:749`): "Godot can't be opened from this session; don't use its tools." Mac and Linux: lines 3 and 4 with the path of the checkout folder that holds `project.godot` and no `win` commands, plus "If your checkout isn't listed, ask the user to open it in Godot."

### 9a. Guard (`machine/lib/godot-guard.js`, new)
A small stdio go-between, so an agent that forgets a rule in section 9 is stopped rather than trusted. Run as `node godot-guard.js -- <command> <args…>`.

**Where it is inserted.** For every session that loads a Godot tool, on every OS:
- `.mcp.json` entries: `prepareLaunch` in `service.js` puts a guarded copy of each entry whose `toolEngine` is `godot` into `context.replaceEntries` (created if absent), before `commandFor`. This runs for connectors with `wrapProjectTools`, and outside WSL too. A multi-repo WSL session still gets `null` (section 3).
- Folder server tools: `tool-launch.js` puts the guard in front of the program when `toolEngine(tool.start.slice(1))` is `godot`.
- A guarded entry is **not** `wrapped`: that flag means "waits for the ready file" and starts the readying handshake (`win.js:282`, `:309`). `loadedTools` (`connectors/common.js:57`) must report `wrapped: false` and keep `windows` from the original entry. The user's `.mcp.json` is never changed.

**What it refuses.** Per newline-delimited JSON-RPC message from the agent:
1. `tools/call` for `session_activate` or `client_manage`: always.
2. `tools/call` for `editor_manage` with `op` `quit`: always.
3. `tools/call` for `batch_execute` when any item's `command` is `quit_editor`. `commands` may be a list or a JSON string of one; if it is neither, refuse.
4. `tools/call` for anything else except `session_manage`, including tools it does not know, without a non-empty string `arguments.session_id`. This applies to `editor_manage` and `batch_execute` too.
5. `tools/call` for any name starting `custom_` except `custom_manage`: always, even with a `session_id`. Those are a game add-on's own tools and run in whichever editor is active (GAI `promoted_tools.py:62`). The message says to use `custom_manage` with op `invoke` and a `session_id`.
6. `resources/read` for any URI except `godot://sessions`: resources cannot name an editor, so they read the active one.
7. A JSON-RPC array: an error for each request in it.

A refused `tools/call` is answered with a normal tool result, `isError: true`, and one sentence saying what to do instead: "Close Godot with `wc.js win editor --close` (if that is refused, ask your starter); this command would drop unsaved work." / "Pass your own copy's session_id. Run `wc.js win editor --status`; if it is absent, run `wc.js win editor`; then find the session whose project_path is its project_windows with session_manage op list." The second carries the whole procedure because an agent resumed after the tool was added keeps its old role prompt, as with Unity (`service.js:3230`). Outside WSL they say "Ask the user to close Godot." and leave out the `win` steps. A refused resource gets a JSON-RPC error naming the tool to use. Refused messages never reach the server.

**Everything else** passes unchanged in both directions, including server output and unknown methods. An unparseable line is dropped and logged to stderr. The guard removes `WHEELCHAIR_SESSION_TOKEN` from the child's environment, ends the child when its own input closes or it is signalled (the stop sequence in `win-tool-proxy.js:stopTool`), and exits with the child's code. If the child cannot start it says so on stderr and exits non-zero.

**Limit.** It checks that a call names an editor, not that the editor is the agent's own: an agent that deliberately passes another copy's id is not stopped.

### 10. The shared Godot AI server
- One detached Windows process on 8642/9500 serves every agent and editor. Wheelchair never starts, stops or tracks it, because stopping it would cut off other threads.
- **Stop and archive:** the agent's `attach` ends with its session. The server exits by itself after 120 s with no editors and no agents (GAI `orphan_reaper.py:70`, `:124-131`, `:282`).
- **Pin change:** the same major version keeps working with a running server (`ensure.py:799`). A different major is refused with a "start a new session" message (`:857`). Fix: close Godot and the agents using the old one, wait two minutes, start a new session. Wheelchair does not automate this. The add-on in the game must be updated to match.
- **Ports in use by another program:** the tool reports it; Wheelchair does not change ports.

### 11. Limits
- Mac and Linux: the tool can be added, but Wheelchair does not open, find or close Godot or gate on it. Untested.
- Windows Godot only when Wheelchair runs in WSL. C# setup and exporting are out of scope.
- The first open adds an autoload to `project.godot` (GAI `plugin.gd:1661`) and creates `.uid` files. If setup did not commit them, each worker's merge preparation reports `dirty` until one does.

### Owners
- Engine choice, `gateEngines`: `win-engines.js`; callers `win.js`, `win-apps.js`, `win-tool-wrap.js`, `folder-tools.js`, `tool-launch.js`, `win-prompt.js`, `service.js`
- Godot facts, search, `godot.json`: `win-godot.js`; callers `win-engines.js`, the location route
- Lifecycle, gates, `godot_used`, `godot_tool`, `state.retire.engine`: `win.js`
- Refused Godot AI calls: `godot-guard.js`; inserted by `service.js` and `tool-launch.js`
- App record `engine`, quit and exit: `win-apps.js`
- `session.editor_tools`: `service.js` `prepareLaunch`; reader `win.js`
- uvx lookup and fetch: `uvx-prep.js`; caller `builtin-tools.js`
- Catalog entry and pin: `builtin-tools.js`
- Codex start limit: `connectors/codex/machine.js`
- Location line: `viewer/pages/project-tools.js`
- Agent instructions: `win-prompt.js`; role files only point to them

### Documents (CONTRIBUTING.md)
- `docs/guide/projects-and-tools.md` (add Godot; set its location), `docs/guide/machines.md:47` (cover both editors), the `docs/guide/README.md` index, and `Source:` lines that move
- `README.md:139`: a Godot paragraph
- `machine/API.md`: `/agent/win`, the merge 409 text, the new route
- `machine/AGENTS.md`: new and renamed files, live check. `viewer/AGENTS.md:141`: location line
- `protocol/app/worker.md:75,77`, `sub-lead.md:223`, `verifier.md:168`: extend the Unity wording to Godot. `win-launch.test.js:46` checks the phrase "except Unity editors follow the injected Unity instructions"; keep it and append Godot.

### Validation
```bash
node --test machine/test/win-godot.test.js machine/test/godot-guard.test.js machine/test/builtin-tools.test.js machine/test/unity-prep.test.js
node --test machine/test/win.test.js machine/test/win-apps.test.js machine/test/win-launch.test.js
node --test machine/test/win-tool-wrap.test.js machine/test/folder-tools.test.js machine/test/folder-tools-launch.test.js machine/test/connectors-char.test.js machine/test/project-mcp-codex.test.js
node --test machine/test/win-service.test.js machine/test/win-tool-service.test.js machine/test/project-tools-service.test.js
node --test machine/test/service-confirmed-archive.test.js machine/test/windows-live-scenarios.test.js
npm --prefix viewer test -- test/app-project-tools.test.js test/protocol-rules.test.js
npm --prefix viewer run test:browser -- app-project-tools.spec.js
node test-support/pick-tests.js --base <merge-base>
```
- `win-godot.test.js` is the new module's own file: argument parsing (quoted, relative, inside the copy, other project), game/manager/console/batch, titles, version matching, several/none found, saved location. `godot-guard.test.js` runs the guard against a fake stdio server that records what reaches it: each refusal (including `custom_<name>` with a `session_id`), a string `commands`, an unknown tool, pass-through of a valid call and its reply, child exit code and shutdown. Everything else extends existing files, including one service test per connector that a Godot entry launches guarded, is not `wrapped`, and leaves the Unity entry as it was.
- Handoffs, each fed by the real producer:
  - Folder tool only, through each connector: `editor_tools` holds `godot` and the prompt has the Godot lines. With one connector, `win editor` then opens Godot.
  - `beforeLaunch` with guarded Godot alone, and beside a proxied Windows server: the copy is prepared both times and only the proxy waits for the ready file. Multi-repo leaves Godot out. Codex gets the start limit for project and folder entries.
  - Nested game: `project_windows` in status is the nested folder; the prompt test checks that line 3 mentions the trailing slash; `win start` with `-e` or a `project.godot` path there becomes the managed editor and survives a session stop. With a root game too, opening the nested one is refused.
  - Tool removed, or a Unity marker added, while Godot runs: status, close and retirement still act on Godot.
  - A hand-opened editor, with no `win editor` call: merge preparation and the merge itself are blocked. The same holds, and retirement is blocked, after a Unity marker is added.
  - A Unity copy that was synced but never opened Unity merges with no scan, as today (`win-service.test.js:846` stays unedited).
  - A replacement process appearing during the quit wait, or already there when the close request returns `gone`: cleanup stays blocked, ownership is kept, and the next sweep asks the replacement to close once. An unrelated editor found by that second scan stays open and the copy is kept.
  - A cancelled save prompt followed by a sweep: no second quit request.
  - A kept Godot copy through real archive attention gives `godot_open`; an old record gives `unity_open`.
  - Location: `app-project-tools.test.js` checks the hub forwards `godot-location` and its body unchanged. `win-service.test.js`, which already has the fake Windows layer, posts that body to the real machine route, opens with the saved file, clears it, and automatic search is used again. Saved standard build with a C# game, and a saved file upgraded in place, both fall back to search.
- The fake `powershell.exe` gains `godotscan` and `godotfind`; its Unity cases stay unedited.
- Must be proven: Unity prompts, reasons and scripts unchanged; an old `apps.json` record without `engine` works as Unity; a Godot repo without the tool triggers no scan.

**Live check on Windows:** `WHEELCHAIR_GODOT=<Godot.exe> WHEELCHAIR_GODOT_ADDON=<unzipped 4.6.3 add-on> bash machine/test/windows-live.sh`, with a new `fixtures/godot-min/` (project, one scene, one script that prints and raises an error). `WHEELCHAIR_GODOT_ONLY` picks `open-reuse`, `two-copies`, `clean-quit`, `dirty-quit`, `guard`, `worker-merge` or `game-running`. `guard` runs the real pinned server behind the guard with two editors: a quit and a call without `session_id` are refused and both editors stay open, and a call with `session_id` reaches the right copy. Without the add-on the tool part is skipped; without Godot it exits 77. Run the existing Unity `clean-quit` and `dirty-quit` scenarios once too.

## Deferred

Optional; present only in the lighter modes.

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|

## Accepted Risks

Real issues consciously not fixed, each with the reason. Part of the spec, not review
scaffolding — an implementer should read these, and later review rounds must not
re-raise them. Rare paths per `protocol/app/realism.md` land here in every mode, with round
`review-round-N`, `verification-N` or `lead-check`.

| Risk | Why accepted | Round |
|------|--------------|-------|
| An agent deliberately passes another copy's `session_id` | Needs a wrong choice, not a forgotten step; Unity has the same limit | planning |
| A session already running with a hand-added Godot AI entry when wheelchair is updated stays unguarded, and its copy has no Godot marker, until its next launch | Rare path: needs a hand-added entry from before this feature and an update mid-session; the next launch fixes it | review-round-1 |
| The guard does not notice closed input while a hung Godot AI server has left megabytes of requests unread | Rare path: needs a hung server and a huge unread backlog together; stopping the session also signals the guard, which is handled | lead-check |
| Pressing Reload, or saving the tools page, during the second a Godot location save is running can leave the old location on screen until the next reload | Rare path: two actions inside about a second; the saved location itself is right | lead-check |
| Two Godot entries added to one project share one location box | Rare path: needs a second Godot entry made by hand; the location is one per PC anyway | lead-check |

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| C1 | From a worktree under the Linux home, `attach` starts and its server survives the session (the trial ran from a `/mnt/c` folder). | planning |
| C2 | After an editor that started the server itself closes, the copy folder can be deleted. The server may keep that folder as its working directory. Expected otherwise: logged and left behind, as for any locked file today. | planning |
| C3 | Codex and Antigravity connect on a cold first start. | planning |
| C4 | Closing Godot also ends a game it started. | planning |
| C5 | A second close request while the save prompt is open loses nothing. | planning |

## Review Rounds

At most eight numbered review rounds per round of work. Commit `**Input:**` and `**State:** reserved`
before dispatching the first reviewer. Persist `**Outcome:** clean` or `**Outcome:** unclean`
with triage (superseding `**State:** reserved`), or `**State:** abandoned` when discarding
a round's reports for a reopened plan.

### Round 1 — 2026-12-25

**Lanes:** intent: claude / opus; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `cca87ee6ed7fa3ce959a02542096f6304da49e3c`. **Outcome:** unclean.
<!-- Replace **State:** reserved with **Outcome:** clean | unclean on triage, or **State:** abandoned if discarded. -->

Written for every round, including one where the table below stays empty. The table gets a row
per finding, so a clean round would otherwise leave no record of which gate ran — which is the
round where knowing it matters most.

<!-- Before any round has completed: whole Spec in scope. After a completed round: list what changed since the last completed round's Input (saved before/after Spec reference or explicit diff, including changes in abandoned briefs and after-approval edits; for legacy plans without recorded refs, an explicit changed-sections diff from saved history). -->

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | blocking | Sandboxed starter or verifier cannot use `--close` | downgraded (minor) | `sub-lead.md:223` already covers a starter without permission; sections 3 and 9a now say it |
| mechanics | blocking | Folder tool's engine is lost before it is saved | downgraded (minor) | `projectExtraServers` is in scope at `service.js:3167`; section 1 now states the join, with a test |
| mechanics | major | Resumed agents keep old instructions | downgraded (minor) | Same as Unity today; the guard refuses and its message now carries the procedure |
| mechanics | major | `godot_used` undefined for a hand-opened copy at merge | upheld | Merge gates use `usesEditor` |
| mechanics | major | Engine choice changes while an editor runs | upheld | Recorded engine wins; conflicting open blocked |
| mechanics | major | Ownership lost when Godot restarts during close | upheld | Rescan before marking exited |
| mechanics | major | Redirect misses nested and `-e` forms | upheld | Uses section 6 matching |
| mechanics | major | Nested game cannot match the copy root | upheld | `project_windows` |
| mechanics | major | Saved build trusted without .NET or fresh version check | upheld | Read again at each launch |
| mechanics | major | Sessions running across the upgrade | accepted-risk | Rare path; see Accepted Risks |
| mechanics | minor | COULD NOT TRY spelling | declined | The plan, `win-prompt.js:13` and `verifier.md:192` use the same words |
| mechanics | minor | Sweep may ask to quit again | upheld | Wording fixed; `win-apps.js:425` already returns `outstanding` |
| mechanics | minor | Archive loses the engine | upheld | `archiveFailed` carries it |
| mechanics | minor | Mixed ready-file handoff untested | upheld | Test added |
| mechanics | minor | Location route has no end-to-end test | upheld | Test added |
| intent | major | `custom_` tools ignore `session_id` | upheld | Refused (confirmed in `promoted_tools.py:62`) |
| intent | major | 90 seconds is too short for a first import | upheld | Ten minutes |
| intent | minor | No branch when close is refused | upheld | Added to line 5 |
| intent | minor | Setup text wrong on Mac and Linux | upheld | Reworded |

### Round 2 — 2026-12-25

**Lanes:** intent: claude / opus; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `f6082c39aa34b15a98cbe0406c185b150673bf27`. **Outcome:** unclean.

**Changed since Round 1:** diff `cca87ee6ed7fa3ce959a02542096f6304da49e3c..f6082c39aa34b15a98cbe0406c185b150673bf27` of this file.
- Section 1: a running editor's recorded engine wins; the folder-tool join.
- Section 2: setup text for Mac and Linux. Section 3: sandboxed starters and verifiers.
- Section 5: the saved Godot is read again at each launch, with a .NET check.
- Section 7: `project_windows`, rescan during a quit wait, wider redirect.
- Section 8: merge gates use `usesEditor`; sweep wording; engine carried to archive.
- Section 9: ten-minute wait, refused close, matching on `project_windows`.
- Section 9a: `custom_` tools refused; longer refusal text.
- Validation: handoff tests. Decisions D14-D16, one Accepted Risk.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | blocking | `usesEditor` makes Unity's merge gates stricter | upheld | `gateEngines`; Unity merge condition stays `unity_used` |
| mechanics | major | Same finding | upheld | Same fix, with a test |
| mechanics | major | A Unity marker hides a hand-opened Godot | upheld | Gates scan every engine in the set |
| mechanics | major | Redirect opens the root game for a nested path | upheld | Must equal the selected folder; same for reuse |
| mechanics | major | A close that returns `gone` skips the rescan | upheld | One helper before any Godot record is marked exited |
| mechanics | minor | Trailing slash breaks path matching | upheld | Ignored |
| intent | minor | Location test chain too heavy | upheld | Split at the hub |
| intent | minor | Opening repeated for each connector | upheld | One connector |

### Round 3 — 2026-12-25

**Lanes:** intent: claude / opus; mechanics: gpt / gpt-6.2-sol; cross-family: yes.

**Input:** `599a834b09b5a07f1bf3b1b75534251711c2bcd1`. **Outcome:** clean.

**Changed since Round 2:** diff `f6082c39aa34b15a98cbe0406c185b150673bf27..599a834b09b5a07f1bf3b1b75534251711c2bcd1` of this file.
- Sections 1 and 8: `gateEngines` replaces `usesEditor`; Unity's merge condition is back to today's; gates scan every engine in the set.
- Section 7: reuse and redirect only on the selected project folder; one rescan helper before a Godot record is marked exited.
- Section 9: trailing slash ignored. Validation: matching tests, two made lighter. D14 reworded.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| mechanics | major | The rescan ignores a different, hand-opened editor | downgraded (minor) | Needs someone to open that same copy by hand in the seconds while Wheelchair closes it. Fixed: the fresh scan is returned and blocks |
| mechanics | minor | A replacement inherits the old quit request | upheld | Cleared on adoption |
| intent | minor | Status is silent when another folder's game is open | upheld | Same blocked result |
| intent | minor | Path-match test has no code behind it | upheld | Moved to the prompt test |
| intent | minor | Location test named the wrong file | upheld | `win-service.test.js` |
| intent | minor | D14 was edited in place | upheld | Restored; D17 added |

Reported severity is the reviewer's opinion; the lead verdict
(`upheld`/`downgraded`/`declined`/`accepted-risk`/`check-once-built`/`user-decision`) is what gates the
exit. Downgrades and declines cite evidence.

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
| T1 | Find the Godot project, its version and a matching Godot; recognise running editors; engine rules | `machine/lib/win-godot.js`, `machine/lib/win-engines.js`, `win-godot.test.js` | Standard (gpt-6.1-terra) | wc-330997182fc0-worker-7 | `win-godot.test.js` | done |
| T2 | Guard that refuses unsafe Godot AI calls | `machine/lib/godot-guard.js`, `godot-guard.test.js` | Standard (gpt-6.1-terra) | wc-330997182fc0-worker-6 | `godot-guard.test.js`, `win-tool-proxy.test.js` | done |
| T3 | Browse entry and uv preparation | `builtin-tools.js`, `uvx-prep.js`, prep getter and routes in `service.js`, their tests | Standard (gpt-6.1-terra) | wc-330997182fc0-worker-2 | `builtin-tools`, `unity-prep`, `project-tools-service`, viewer `app-project-tools` | done |
| T4 | tricky: Open, reuse, close, restart, merge and cleanup gates for Godot | `win.js`, `win-apps.js`, `gateEngines`, cleanup reasons in `service.js` and `archive-confirmed.js`, fake `powershell.exe`, `win*.test.js` lifecycle suites | Standard (gpt-6.1-terra), effort xhigh | wc-330997182fc0-worker-14 | `win`, `win-apps`, `win-service`, `service-confirmed-archive` | done |
| T5 | Launch wiring: guard insertion, `editor_tools`, multi-repo, Codex start limit, agent instructions | `prepareLaunch` in `service.js`, `win-tool-wrap.js`, `folder-tools.js`, `tool-launch.js`, `win-prompt.js`, `connectors/`, their tests | Standard (gpt-6.1-terra) | wc-330997182fc0-worker-11 | `win-launch`, `win-tool-wrap`, `folder-tools*`, `connectors-char`, `project-mcp-codex`, `win-tool-service` | done |
| T6 | Godot location route and its line on the card | location route in `service.js`, `viewer/app/routes.js`, `viewer/pages/project-tools.js`, `app-project-tools` tests | Standard (gpt-6.1-terra) | wc-330997182fc0-worker-10 | viewer `app-project-tools` node and browser, `win-service` | done |
| T7 | Handoff tests across the merged parts | `win-service.test.js`, `win-tool-service.test.js`, `service-confirmed-archive.test.js` (new cases) | Standard (gpt-6.1-terra) | wc-330997182fc0-worker-16 | the three suites | done |
| T8 | Live Windows check: the script, the Godot fixture, `clean-quit` and `open-reuse` (C2) | `machine/test/windows-live-godot.js`, `windows-live.sh`, `fixtures/godot-min/` | Standard (gpt-6.1-terra), effort xhigh | wc-330997182fc0-worker-19 | `windows-live-scenarios.test.js`; both scenarios on real Windows | done |
| T9 | Guides, routers, API notes and role wording | files in the Spec's Documents list | Standard (gpt-6.1-terra) | wc-330997182fc0-worker-15 | `win-launch`, viewer `protocol-rules` | done |
| T10 | Lifecycle regression tests through the fake Windows layer | `win.test.js`, `win-apps.test.js`, `win-godot.test.js` (new cases) | Standard (gpt-6.1-terra), effort xhigh | wc-330997182fc0-worker-20 | the three suites | done |
| T11 | Live Windows check: `dirty-quit`, `game-running`, `two-copies`, `worker-merge`, `guard` (C1, C4, C5) | `machine/test/windows-live-godot.js`, `fixtures/godot-min/` | Standard (gpt-6.1-terra), effort xhigh | wc-330997182fc0-worker-22 | the five scenarios on real Windows | done |
| T12 | Remediation 1: `wrapped` stays as it was for every replacement except the Godot guard | `connectors/common.js`, `machine/lib/win-tool-wrap.js`, `machine/test/replace-entries.test.js` | Light (gpt-6-luna) | wc-330997182fc0-worker-23 | `replace-entries`, `win-tool-wrap`, `folder-tools-launch`, `win-tool-service` | done |

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.

### Live trial, 2026-12-25

Windows Godot 4.8 stable (self-contained copy), Godot AI 4.6.3 through Windows `uvx.exe` started from WSL, telemetry off, two copies of a two-node game, two `attach` processes.

- Passed: both editors listed with their own project path and PID; both games run at once; each agent got the screenshot, print output and planted error (file and line) of its own copy; closing one agent left the other working; server start with a warm cache took about 1 s.
- Normal close (`CloseMainWindow`): a clean editor exited; one with an unsaved node stayed open and its scene file was unchanged.
- Shared server: one detached Windows process on ports 8642 and 9500, outliving the agents that started it.
- Unexplained: on the first run (server took 10.9 s to start) neither editor connected in about a minute and a half. Reopening both fixed it. Not reproduced with warm start, cold server, a wiped `.godot`, or wiped Godot settings and server folder.
- Not tried: Mac, Linux, two different Godot AI versions at once, real wheelchair sessions.

### Build, 2026-12-25

- 2026-12-25 — Decomposed into T1-T9. First T1, T2, T3; then T4, T5, T6; then T7, T8, T9.
- 2026-12-25 — Check Once Built owners: C1, C2, C4 and C5 are live checks the sub-lead runs with T8's scenarios; C3 (Codex and Antigravity cold start) is the sub-lead's on the integrated build.
- 2026-12-25 — Confirmed the † facts on real Godot 4.8 with a throwaway self-contained copy, since removed: version info (.NET builds say `mono` in the product version), the console build starts the real editor as its child, ` - Godot Engine` titles, `(*)` for unsaved, a `project.godot` argument opens the editor, and a self-restart's new process has the old one as parent.
- 2026-12-25 — C5 observed: a second close request with the save prompt open changed nothing and lost nothing.
- 2026-12-25 — C4 observed: with its game running, a normal close makes Godot ask "Stop running project before exiting the editor?"; after Stop & Quit the editor and the game both end. Asked the lead about the wording (message 5a42c543).
- 2026-12-25 — T2 first attempt sent back (band: scout): a refusal could be written into the middle of a large server reply, and the stop sequence was copied. Second attempt on the same branch, same tier, sharper brief.
- 2026-12-25 — Clarification of sections 7-9 (lead decision, source: the C4 check above). If the scan shows a game running from the copy, `win editor --close`, merge preparation and retirement return "The game is still running from this copy. Close it and retry." and send no close request; otherwise the request would count as outstanding and cleanup would stay stuck on Godot's own dialog. The same check runs again after a request, for a game that starts in between. `observeOnly` keeps blocking as planned. Prompt line 6 reads "Save your scenes and stop the game before closing or finishing." Wheelchair never stops the game. Unity is untouched. Tests: game running means no close request and the copy is kept; once the game ends, the next retry asks once and finishes.
- 2026-12-25 — T3 accepted (band: scout): Godot AI is in the catalog and the uv lookup is shared; all its suites pass on re-run.
- 2026-12-25 — Choice: T3, `uvx-prep.js`: the uv lookup is shared per Windows environment object.
- 2026-12-25 — Choice: T3, `builtin-tools.js`: Godot reuses the "Setup instructions" link label.
- 2026-12-25 — Choice: T3 (seen in the diff, not reported), `builtin-tools.js`: the fetch arguments are the launch arguments with the last one swapped for `--help`; `service.js` keeps one preparer per tool id.
- 2026-12-25 — T1 first attempt sent back (band: bigger-scout): on real Windows the search failed on an empty PATH entry and would miss WinGet and scoop installs; the location call and the engine table did not hold their contracts. Second attempt on the same branch, same tier, sharper brief.
- 2026-12-25 — T2 second attempt fixed the garbled replies; a third, narrow pass closes what the review found (band: bigger-scout): closed input missed while the agent reads slowly, the guard outliving its stop sequence, and no test for the main fix. Same tier: no boundary or honesty problem.
- 2026-12-25 — T1 second attempt works on real Windows: the search found Godot in every planned kind of place (test folder since removed), skipped the shims folder and survived broken PATH entries. A third, narrow pass closes review points on error wording and missing tests (band: bigger-scout).
- 2026-12-25 — T1's and T2's current commits were merged early, before acceptance, so T5 and T6 could start on their settled names. Both rows stay open until their final passes are checked and merged. T4 waits for T1.
- 2026-12-25 — T2 accepted (band: bigger-scout, then scout for the final pass): the guard refuses every planned call through the real process, keeps large replies intact and always stops. Two small test fixes (a wait on the wrong stream, a temp folder outside the shared one) go to T7.
- 2026-12-25 — Choice: T2, `godot-guard.js`: refused resources and array requests get JSON-RPC error -32000; an empty array and array notifications get no reply.
- 2026-12-25 — Choice: T2, `godot-guard.js`: a notification that would be refused is dropped without a reply; a blank line is logged as unparseable.
- 2026-12-25 — Choice: T2, `godot-guard.js`: exit code is the child's, or 128 plus the signal number; after a requested stop, the child's code or 0; a failed start is nonzero; wrong usage is 2.
- 2026-12-25 — Choice: T2, `godot-guard.js`: a newline is added when the server ends mid-line and a refusal still has to go out; the child's stderr is inherited; `--stop-ms` shortens the stop times for tests.
- 2026-12-25 — Choice: T2 (sub-lead wording), `godot-guard.js`: `session_activate` and `client_manage` answer "This changes Godot for every connected agent, so Wheelchair blocks it." plus the session sentence.
- 2026-12-25 — T6 first attempt sent back (band: scout): the page rebuilds its cards often, which closed the location box and lost what was typed; a failed check showed nothing; the box was unstyled. Second attempt on the same branch, same tier, sharper brief.
- 2026-12-25 — T5 first attempt sent back (band: scout): on Mac and Linux a repo with several Godot games would have stopped every agent from starting, and an odd web tool entry could break launches without Godot. The worker itself reported missing tests. Second attempt on the same branch, same tier, sharper brief.
- 2026-12-25 — Already failing before this build, on the branch's starting commit 1ce85a268 in the sub-lead's shell: three cases in `folder-tools-launch.test.js` (two "shared refresh deadline kills a stalled git…", "a partial copy never publishes…"). They pass in the workers' environment.
- 2026-12-25 — T1 accepted (band: bigger-scout, then scout for the final pass). The sub-lead fixed one last fault found on real Windows, a dangling folder link on PATH ending the search, and re-ran the search and every location action there.
- 2026-12-25 — Choice: T1, `win-godot.js`: messages meant for the user are a small error type of their own; the location call turns only those into a 400, and any other failure stays a server failure.
- 2026-12-25 — Choice: T1, `win-godot.js`: wording not in the Spec: "Enter a Godot executable path.", "The Godot location must be an .exe file.", "Choose the Godot editor, not the console executable.", "The Godot executable is missing or unreadable: <path>.", "Godot AI needs Godot 4.7 or newer.", "The saved Godot was not found: <path>.", "Invalid Godot location action."
- 2026-12-25 — Choice: T1 (sub-lead wording): a launch with an unreadable saved location says "The saved Godot location could not be read. Set it again under Projects → Settings → Tools."
- 2026-12-25 — Choice: T1, `win-godot.js`: only programs whose version info says Godot count, so an exported game with "godot" in its name is no candidate; the file name is used only when version info has no version.
- 2026-12-25 — Choice: T1, `win-godot.js`: a process Windows will not let us read stops the scan only if its name could be a Godot editor's.
- 2026-12-25 — Choice: T1, `win-engines.js`: one table gives both engines the same functions; the gate list is Unity first, then Godot, and a missing argument throws.
- 2026-12-25 — T6 accepted (band: scout). The sub-lead fixed one keyboard fault after the merge: focus left the box when a path was refused.
- 2026-12-25 — Choice: T6, `project-tools.js`: only one location request runs at a time; the box, its text and its error survive page redraws, and Reload clears them.
- 2026-12-25 — Choice: T6, `project-tools.js`: wording not in the Spec: "Could not check where Godot is on this PC." with **Try again**, "Could not update the Godot location.", and a **Cancel** button.
- 2026-12-25 — Choice: T6, `service.js`: the location counts as supported only when the Windows bridge itself is usable, the same test `win editor` uses.
- 2026-12-25 — T8 first attempt stopped unfinished, as its worker said: the scenarios could not be tried before the code they test was in. It waits for T4 and T5, then restarts with permission to run on real Windows, one scenario at a time.
- 2026-12-25 — T4 first attempt came back unfinished, as its worker said (band: self; the sub-lead read all of it). The structure stays; nine faults and the missing tests went into a new brief. Escalation: effort raised to xhigh, because the worker could not complete the task at the tier's own effort.
- 2026-12-25 — T5 accepted (band: bigger-scout). The sub-lead moved the engine answers out of a connector's own bag and closed three test gaps after the merge.
- 2026-12-25 — Choice: T5, `service.js`: each project tool's engine is decided once per launch, only for stdio entries whose arguments are a list; other entries are left to the connector's own checks.
- 2026-12-25 — Choice: T5, `win-tool-wrap.js`: the guard takes the place of the ready-file proxy for Godot, so `wrapped` stays false for it.
- 2026-12-25 — Choice: T5, `win-prompt.js`: Godot lines come before the unchanged Unity lines; when the project cannot be determined outside WSL, the lines name the checkout folder that holds `project.godot`.
- 2026-12-25 — Choice: T5, `win-prompt.js`: a sandboxed lead or sub-lead is told to "report that opening Godot is blocked by the sandbox".
- 2026-12-25 — Choice: T5, connectors: extra fields on a project entry are passed on only where the connector passes them for any other tool (Claude yes, Codex and Antigravity no).
- 2026-12-25 — T9 started before T4 is in: its files do not overlap, and the sub-lead checks its claims and line references about opening and closing once T4 is merged.
- 2026-12-25 — T9 accepted (band: scout). The sub-lead added that Godot and uv go on Windows when using WSL. Line references into the lifecycle files are checked again after T4.
- 2026-12-25 — Choice: T9, `docs/guide/handoffs.md`: a reference that already pointed at the wrong code on main was corrected; four guide files outside the original brief had their moved line numbers corrected.
- 2026-12-25 — Choice: T9, `machine/API.md`: the `builtin-prep` route got its own sentence; `docs/maps/` keeps the old file name because each map describes the commit in its header.
- 2026-12-25 — T4 accepted (band: self; the sub-lead read the whole diff). The product code is complete and its suites pass on the merged branch. Its worker did not finish the test list, so the missing cases became T10 (the bridge's own suites) and T7 (the service suites), in separate files.
- 2026-12-25 — Choice: T4, `win-apps.js`: when a game shows up right after a close request, the request no longer counts as outstanding, so a retry after the game ends may ask again.
- 2026-12-25 — Choice: T4, `win-engines.js`: the engine table carries each engine's record fields, result fields, batch wording and whether games block.
- 2026-12-25 — T8 second attempt stopped without building a scenario. The brief asked for too much at once: it is now split, T8 for the script and two scenarios, T11 for the other five. Escalation: effort raised to xhigh after two failed tries.
- 2026-12-25 — Choice (sub-lead): Godot's live check is its own script, `windows-live-godot.js`, started by the same `windows-live.sh`, so the Unity check stays untouched.
- 2026-12-25 — T10 first attempt returned one of eight test groups. Restarted on the same branch with effort xhigh and a brief that no longer allows a partial result.
- 2026-12-25 — T7 accepted (band: scout). Its three failures were in the test setup; the sub-lead fixed them after the merge.
- 2026-12-25 — Choice: T7, `win-service.test.js`: the fake Windows layer's one identity and quit answer serves both engines; the "tool removed" case uses a second session on the same checkout instead of relaunching the first.
- 2026-12-25 — T10 accepted (band: bigger-scout). The review found two rules no test protected (merge check without extra scans, a game starting right after a close request); the sub-lead added both after the merge and saw them fail with the rule broken.
- 2026-12-25 — Choice: T10, `win.test.js`: the tests use the service's own cleanup callback to run the real sweep.
- 2026-12-25 — T8 accepted (band: bigger-scout). The sub-lead ran both scenarios on real Windows with Godot 4.8 stable: both passed, no process or folder left. C2 (the copy folder can be deleted after a clean close) is confirmed. Weak spots in the script's cleanup go first in T11.
- 2026-12-25 — Choice: T8, `windows-live-godot.js`: the check for a running Godot or Unity comes before anything else, also for scenarios it would skip; runs always live under `~/.local/state/wheelchair-windows-live`.
- 2026-12-25 — T11 starts at effort xhigh: it continues T8, which two workers could not finish below that.
- 2026-12-25 — Found live, left as it is: when a session was given an existing checkout (one Wheelchair did not create), a Windows copy kept by one archive is not retried by the next. Unity behaves the same today and must not change; checkouts Wheelchair creates are retried. T11's `game-running` uses a created checkout.
- 2026-12-25 — T11: worker-21 stopped at 0e3e73060 with a message stuck unsent in its input box. Replaced by worker-22 (`build-T11-2`) on the same branch, with both pending answers in its brief: `game-running` uses a created checkout and the script owns its cleanup; `guard` keeps a client connected until both copies are removed.
- 2026-12-25 — Choice: T11, `guard`: the two test projects get different names, so each harmless settings read proves which project it reached.
- 2026-12-25 — Choice: T11, cleanup: if a process scan fails or the shared server is still up, nothing is deleted and the paths are printed; otherwise only this run's own folders go.
- 2026-12-25 — Choice: T11, `dirty-quit`: the fixture driver hides the still-visible save prompt after saving, standing in for the user dismissing it.
- 2026-12-25 — C1, C4, C5 confirmed live. C2 confirmed live as the row's second outcome: while the shared Godot AI server runs, Windows refuses to delete the copy whose editor started it, so that copy is logged and left behind; the other copy is deleted.
- 2026-12-25 — T11 accepted (band: self): I read the whole diff and ran all seven scenarios together on real Windows with Godot 4.8 and the 4.6.3 server; all pass, no process, port or folder left.
- 2026-12-25 — C3 confirmed on the integrated build: with an empty uv cache and no server running, real Codex and real Antigravity both connected and called `session_manage`, well inside Codex's 60 s limit.
- 2026-12-25 — The Godot search ran on real Windows against a temporary folder tree and found every source tried (running process, PATH, WinGet, scoop, both Steam libraries, Program Files, Programs, Downloads); the scoop shim was skipped.
- 2026-12-25 — Unity live `clean-quit` and `dirty-quit` pass on Unity 6000.5.0f1.
- 2026-12-25 — Build complete; verification attempt 1 starts.
- 2026-12-25 — Correction: the three `folder-tools-launch.test.js` failures logged earlier as failing on main come from the sub-lead's shell `PATH`. With a plain `PATH` they pass.
- 2026-12-25 — Verification attempt 1, first verifier: BLOCKED on setup, no gaps found. The add-on folder in its brief had lost its files: the zip dates them 1980, and the machine service clears files older than a day from session scratch folders. A fresh verifier replaces it.
- 2026-12-25 — Verification attempt 1: the second verifier passed with no gaps; the full run found one break of ours, `machine/test/replace-entries.test.js` (REMEDIATION-1.md). T12 fixes it.
- 2026-12-25 — Choice: T12, `loadedTools`: the exclusion compares the replacement's first argument with the guard's path.
- 2026-12-25 — T12 accepted (band: scout). The scout found the restored rule treated an undefined or missing replacement differently from the original; the sub-lead corrected that (5b2adf7e4) with a test. Verification attempt 2 starts.
- 2026-12-25 — Verification attempt 2 passed on 8fa098d3b with no gaps. The full run on it passes: every failure is also on the comparison commit (COMPLETION.md, Full run). One timeout in `app-native-pilot` during the first of two runs was not reproduced on either commit.
