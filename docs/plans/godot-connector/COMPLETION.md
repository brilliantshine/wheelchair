---
slug: godot-connector
date: 2026-12-25
implemented-by: standard (gpt-6.1-terra, later tasks at effort xhigh); fixes and extra tests by the sub-lead (claude-opus-5-6)
verified-by:
  - round: 1
    lane: top (gemini-4-neon)
    checks: standard (gpt-6.1-terra)
  - round: 2
    lane: top (gemini-4-neon)
    checks: standard (gpt-6.1-terra), light (gpt-6-luna)
---

# Completion Report — Optional Godot connector

All tasks T1-T11 are merged. Spec coverage, live evidence and known limits follow. Line numbers are at fbdfde030.

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|---|---|---|---|
| 1 `toolEngine`: unity if `mcp-for-unity`; godot if `godot-ai`+`attach` | this run | machine/lib/win-engines.js:33-36 | machine/test/win-godot.test.js:57 |
| 1 `toolEngine` replaces the four literals | this run | machine/lib/win-tool-wrap.js:13; machine/lib/folder-tools.js:80; machine/service.js:3112; machine/lib/win-prompt.js:9 | machine/test/win-tool-wrap.test.js:73 |
| 1 `engineFor`: Unity marker wins | this run | machine/lib/win-engines.js:39 | machine/test/win-godot.test.js:58, 60 |
| 1 `engineFor`: Godot if tool and project found, else null | this run | machine/lib/win-engines.js:40 | machine/test/win-godot.test.js:58 |
| 1 `engineFor` null gives "This checkout is not a Unity project." | this run | machine/lib/win.js:252, 281 | `machine/test/win.test.js:814` (blocked), `machine/test/win-service.test.js:1000` |
| 1 Running record's engine wins for status/close/reopen/gates | this run | machine/lib/win.js:251, 222, 226; machine/lib/win-engines.js:42 | machine/test/win.test.js:669-712; machine/test/win-godot.test.js:162-170 |
| 1 Opening one engine while the other's editor runs is blocked, "<Engine> is still open on this copy; close it first." | this run | machine/lib/win.js:277, 279, 296 | `machine/test/win.test.js:669`, `:886` (Unity blocked while Godot runs) |
| 1 Gate: Godot = `godot_tool` / `godot_used` / running record | this run | machine/lib/win-engines.js:50 | machine/test/win-godot.test.js:59, 168-169 |
| 1 Gate: Unity = `unity_used` / running record; `marker:true` adds ProjectVersion | this run | machine/lib/win-engines.js:49 | machine/test/win-godot.test.js:60, 170 |
| 1 Off unless added: no scan, gate, prompt line or redirect | this run | machine/lib/win.js:84, 874; machine/service.js:3167; machine/lib/win-prompt.js:10 | `machine/test/win.test.js:814`, `machine/test/win-service.test.js:1000` |
| 1 `register()` sets `state.godot_tool` | this run | machine/lib/win.js:79, 84 | machine/test/win.test.js:754-766 (sets it at 759; test is about status) |
| 1 `prepareLaunch` sets `session.editor_tools` | this run | machine/service.js:3183 (called at 2612 and 2974) | machine/test/win-tool-service.test.js:187; machine/test/folder-tools-launch.test.js:907, 943 |
| 1 Loaded names joined back to `projectExtraServers` for `engine` | this run | machine/service.js:3182 | machine/test/folder-tools-launch.test.js:943 |
| 1 Recomputed on every launch, resume and account switch | this run | machine/service.js:2612 (launch), 2974 (resume flag); account switch not checked | `machine/test/win-service.test.js:1018`; every start and resume goes through `prepareLaunch` |
| 2 Catalog id, name, server name, description, `prep`, `machine_location` | this run | machine/lib/builtin-tools.js:33-43 | machine/test/builtin-tools.test.js:40-46 |
| 2 Match `args_include: ['godot-ai','attach']` | this run | machine/lib/builtin-tools.js:45 | viewer/test/app-project-tools.spec.js:1815-1822 |
| 2 Args `--from godot-ai==4.6.3 godot-ai attach --disable-telemetry` | this run | machine/lib/builtin-tools.js:3-4, 54 | machine/test/builtin-tools.test.js:40-49; machine/test/project-tools-service.test.js:175 |
| 2 Link URL | this run | machine/lib/builtin-tools.js:40 | machine/test/builtin-tools.test.js:40-46 (deepEqual on whole descriptor) |
| 2 Setup text (verbatim) | this run | machine/lib/builtin-tools.js:38 | machine/test/builtin-tools.test.js:40-46 |
| 2 Rename `unity-prep.js` to `uvx-prep.js` | this run | machine/lib/uvx-prep.js (exists); no unity-prep.js in machine/lib | machine/test/unity-prep.test.js:7, 48-66 |
| 2 `createUvxPrep({detected, winEnv, fetchArgs, label})` | this run | machine/lib/uvx-prep.js:9 | machine/test/unity-prep.test.js:48-66 |
| 2 One `uvx.exe` lookup, 10-minute cache, shared | this run | machine/lib/uvx-prep.js:12-22 | machine/test/unity-prep.test.js:48-66 |
| 2 Fetch state per tool | this run | machine/lib/uvx-prep.js:10; machine/service.js:760-762 | machine/test/unity-prep.test.js:48-66 |
| 2 `createUnityPrep` and `/unity-prep` keep exact results | this run | machine/lib/uvx-prep.js:37-39; machine/service.js:8224 | machine/test/unity-prep.test.js:9-29 |
| 2 Godot prefetch uses `--help` in place of telemetry flag | this run | machine/lib/builtin-tools.js:47 | machine/test/builtin-tools.test.js:40-49 |
| 2 Outside WSL: command `uvx`, no fetch | this run | machine/lib/uvx-prep.js:25 | machine/test/project-tools-service.test.js:166-176 |
| 2 Existing other-pin entry shows "Added", never rewritten | this run | viewer/pages/project-tools.js:445-446 (Added label) | `viewer/test/app-project-tools.spec.js:1815`; no code path rewrites an entry |
| 3 Guarded entry, no ready-file proxy | this run | machine/lib/win-tool-wrap.js:6, 13; machine/service.js:3171 | machine/test/win-tool-wrap.test.js:73-83 |
| 3 Entry still counts as Windows tool; copy prepared | this run | machine/lib/win-tool-wrap.js; connectors/common.js:57-61 (`windows` from original entry) | machine/test/win-tool-service.test.js:178-190 |
| 3 Claude: guarded entry replaces `.mcp.json` entry | this run | connectors/claude/machine.js:371 | machine/test/folder-tools-launch.test.js:921-961 (claude loop) |
| 3 Codex: `project_godot` override | this run | connectors/codex/machine.js:176-180 | machine/test/folder-tools-launch.test.js:951-953 |
| 3 Antigravity: private config | this run | connectors/agy/machine.js:410, 444 | machine/test/folder-tools-launch.test.js:921 (agy loop) |
| 3 Entry has no `${}`/env, so all three accept it | this run | service.js:3171 passes env through | machine/test/folder-tools-launch.test.js:958-959 (env kept; "no `${}`" not checked) |
| 3 Codex `startup_timeout_sec=60` for Godot only (project and folder) | this run | connectors/codex/machine.js:219, 611 | machine/test/project-mcp-codex.test.js:248-253; machine/test/folder-tools-launch.test.js:1022 |
| 3 Kimi/Pi: no Godot features | this run | connectors/kimi/manifest.js:115, pi/manifest.js:109 (`wrapProjectTools:false`); service.js:3167 | read; `wrapProjectTools: false` gates every Godot branch |
| 3 Multi-repo WSL withholds Godot project entries (`replaceEntries[name]=null`) with the line | this run | machine/service.js:3176-3179 | machine/test/folder-tools-launch.test.js:982-993 |
| 3 Multi-repo WSL withholds Godot folder tools | this run | machine/service.js:3098 | machine/test/folder-tools-launch.test.js:982-993 |
| 3 Sandboxed Codex: `win editor` open and close refused | this run | machine/lib/win.js:841 (also refuses run/start) | `machine/test/win-service.test.js` sandboxed preparation case; the same check covers every start and is engine-blind |
| 3 `--for-worker` lets the starter open and close | this run | machine/lib/win.js:843-845; machine/lib/win-args.js:18 | machine/test/win-args.test.js:18; machine/test/win-service.test.js:369-372 (Unity only) |
| 3 Sandboxed starter rule | this run | protocol/app/sub-lead.md:223 | read by the sub-lead |
| 3 Sandboxed verifier: COULD NOT TRY | this run | machine/lib/win-prompt.js:23, 25 | machine/test/win-launch.test.js:68 |
| 3 Folder tool skipped when sandboxed, as today | this run | machine/service.js:3099 | existing engine-blind rule, unchanged |
| 4 Root `project.godot` wins | this run | machine/lib/win-godot.js:15 | machine/test/win-godot.test.js:23 |
| 4 Else the only `project.godot` from `git ls-files`, ignoring `addons/` | this run | machine/lib/win-godot.js:17-21 | machine/test/win-godot.test.js:19-20 |
| 4 Several: blocked, message | this run | machine/lib/win-godot.js:20 | machine/test/win-godot.test.js:22; machine/test/win.test.js:702 |
| 4 Version: first `N.N` in `config/features` | this run | machine/lib/win-godot.js:25-26 | machine/test/win-godot.test.js:20 |
| 4 `"C#"` means .NET build | this run | machine/lib/win-godot.js:29 | machine/test/win-godot.test.js:20 |
| 4 No version: blocked, message | this run | machine/lib/win-godot.js:27 | machine/test/win-godot.test.js:24 |
| 4 Below 4.7: blocked, message | this run | machine/lib/win-godot.js:28 | machine/test/win-godot.test.js:23 |
| 4 `.godot/` must be git-ignored; "Add .godot/ to .gitignore first." | this run | machine/lib/win-godot.js:34-36 | machine/test/win-godot.test.js:21 |
| 4 Missing add-on: open anyway, with note | this run | machine/lib/win-godot.js:37 | machine/test/win-godot.test.js:21 |
| 5 Scan is one PowerShell call `# wc:godotfind` | this run | machine/lib/win-godot.js:94-116 | machine/test/win-godot.test.js:102 (script prefix only); live: machine/test/windows-live-godot.js:99 |
| 5 Source 1: running Godot processes' executables | this run | machine/lib/win-godot.js:104 | sub-lead, real Windows run (PLAN Log) |
| 5 Source 2: `godot*.exe` on PATH, symlinks resolved, skip `\scoop\shims\` | this run | machine/lib/win-godot.js:99, 105 | sub-lead, real Windows run |
| 5 Source 3: WinGet `GodotEngine.*` | this run | machine/lib/win-godot.js:106-107 | sub-lead, real Windows run |
| 5 Source 4: scoop `godot*\current\` | this run | machine/lib/win-godot.js:108-109 | sub-lead, real Windows run |
| 5 Source 5: Steam `libraryfolders.vdf` and `steamapps\common\Godot Engine` | this run | machine/lib/win-godot.js:110-111 | sub-lead, real Windows run |
| 5 Source 6: `Godot*\` under Program Files, LocalAppData\Programs, `C:\` | this run | machine/lib/win-godot.js:112 | sub-lead, real Windows run |
| 5 Source 7: Desktop and Downloads, folder itself and `Godot*\` inside | this run | machine/lib/win-godot.js:113 | sub-lead, real Windows run |
| 5 Never pick `*console.exe` | this run | machine/lib/win-godot.js:11, 67, 85 | machine/test/win-godot.test.js:71-73; machine/test/win-godot.test.js:160 |
| 5 Major.minor must equal project; C# needs .NET | this run | machine/lib/win-godot.js:12, 121 | machine/test/win-godot.test.js:73-75 |
| 5 Standard build preferred for non-C# | this run | machine/lib/win-godot.js:121 | machine/test/win-godot.test.js:73 |
| 5 Stable over preview | this run | machine/lib/win-godot.js:91, 121 | machine/test/win-godot.test.js:71-73 |
| 5 Highest patch | this run | machine/lib/win-godot.js:91, 121 | machine/test/win-godot.test.js:73 |
| 5 Search order preserved | this run | machine/lib/win-godot.js:121 (stable sort) | machine/test/win-godot.test.js:71-73 |
| 5 Version and .NET from file info, fallback file name | this run | machine/lib/win-godot.js:88 | machine/test/win-godot.test.js:102 |
| 5 Drop unreadable files | this run | machine/lib/win-godot.js:85, 114 | machine/test/win-godot.test.js:71 (`Godot_bad.exe`) |
| 5 None found: message | this run | machine/lib/win-godot.js:138 | machine/test/win-godot.test.js:84 |
| 5 `godot.json` fields, mode 0600, atomic write | this run | machine/lib/win-godot.js:163-165 | `machine/test/win-godot.test.js:50`; write-then-rename read |
| 5 Only `win-godot.js` writes `godot.json` | this run | machine/lib/win-godot.js:165 (only writer in machine/lib, grep) | read (one writer) |
| 5 Version and .NET re-read at each launch | this run | machine/lib/win-godot.js:131, 142, 168 | machine/test/win-godot.test.js:44-54 |
| 5 Saved location used first when it fits | this run | machine/lib/win-godot.js:133 | machine/test/win-godot.test.js:48, 51 |
| 5 Saved executable gone: blocked, naming the path | this run | machine/lib/win-godot.js:132 | machine/test/win-godot.test.js:53, 91, 120 |
| 5 Saved does not fit: search, with messages | this run | machine/lib/win-godot.js:136-137 | machine/test/win-godot.test.js:84-90, 117-118 |
| 5 Upgraded in place does not silently upgrade | this run | machine/lib/win-godot.js:133-137 | machine/test/win-godot.test.js:119 |
| 5 API `POST /v1/project-tools/godot-location` (hub auth) | this run | machine/service.js:8229; viewer/app/routes.js:209 | viewer/test/app-project-tools.test.js:186-193; machine/test/win-service.test.js:967-983 |
| 5 Body `{path, action, location?}` | this run | machine/lib/win-godot.js:144; machine/service.js:8229 | machine/test/win-service.test.js:967-983 |
| 5 200 response fields | this run | machine/lib/win-godot.js:171 | machine/test/win-godot.test.js:135-138 |
| 5 `supported:false` outside WSL | this run | machine/lib/win-godot.js:145 | machine/test/project-tools-service.test.js:178-186; machine/test/win-godot.test.js:139 |
| 5 `save` accepts `C:\` or `/mnt/` | this run | machine/lib/win-godot.js:156 | machine/test/win-godot.test.js:136 |
| 5 400 with sentence for each bad input | this run | machine/lib/win-godot.js:148, 153, 155, 157, 158, 161, 162, 173 | machine/test/win-godot.test.js:95-96 |
| 5 UI: one line on Godot card, when `machine_location` and supported | this run | viewer/pages/project-tools.js:674, 677, 755 | viewer/test/app-project-tools.spec.js:1828-1894 (1876 asserts "found automatically") |
| 5 UI: Change button, one box, Save, Use automatic | this run | viewer/pages/project-tools.js:680, 685, 691-692 | viewer/test/app-project-tools.spec.js:1844-1864, 1889 |
| 5 UI: applies at once, not part of Save PR flow | this run | viewer/pages/project-tools.js:704 (posts directly) | partial: viewer/test/app-project-tools.spec.js:1860 (Enter saves); "not part of Save PR" not asserted |
| 6 `discover` returns Unity's shape plus `games` | this run | machine/lib/win-godot.js:79-82; machine/lib/win-engines.js:22 | machine/test/win-godot.test.js:26-36, 148-160 |
| 6 Scan names: `*godot*` plus saved and live record names | this run | machine/lib/win-godot.js:63, 67, 69; callers machine/lib/win.js:222, machine/lib/win-apps.js:358 | machine/test/win-godot.test.js:148-155 |
| 6 Skip `*console.exe` | this run | machine/lib/win-godot.js:67 | machine/test/win-godot.test.js:26-36 |
| 6 Parse with shared `commandLineArgs`; stop at `--` or `++` | this run | machine/lib/win-godot.js:8, 42 | machine/test/win-godot.test.js:30, 64 |
| 6 `--path` or folder of `project.godot` argument | this run | machine/lib/win-godot.js:45-47 | machine/test/win-godot.test.js:28-29 |
| 6 Normalise slashes and case; match equal or inside copy | this run | machine/lib/win-godot.js:54; machine/lib/win-unity.js:26 | machine/test/win-godot.test.js:32, 35 |
| 6 Kind `editor` (`--editor`/`-e` or `project.godot`) | this run | machine/lib/win-godot.js:51 | machine/test/win-godot.test.js:28, 35 |
| 6 Kind `batch` (`--headless`, `--import`, `--export-*`, `--build-solutions`, `--script`/`-s`) | this run | machine/lib/win-godot.js:50 | machine/test/win-godot.test.js:31, 66 |
| 6 Kind `game` (any other match) | this run | machine/lib/win-godot.js:51 | machine/test/win-godot.test.js:35 |
| 6 Project manager ignored | this run | machine/lib/win-godot.js:44, 48 | machine/test/win-godot.test.js:32, 35 |
| 6 Relative `--path` in a process Wheelchair did not start does not match | this run | machine/lib/win-godot.js:49 | machine/test/win-godot.test.js:32 (indirect) |
| 6 State `open` with ` - Godot Engine` title, else `starting`; `(*)` = unsaved | this run | machine/lib/win-godot.js:81 | machine/test/win-godot.test.js:36, 66 |
| 7 Result fields `program`, `unsaved`, `project_windows` | this run | machine/lib/win-engines.js:20; machine/lib/win.js:291, 324 | machine/test/win.test.js:669-712 (not field-by-field) |
| 7 Status returns `project_windows` with no editor open | this run | machine/lib/win.js:289-291, 326 | `machine/test/win.test.js:754` |
| 7 Open order: copy lock, sync, scan, record, launch | this run | machine/lib/win.js:256-261, 327, 330 | machine/test/win.test.js:715-748 |
| 7 Open args `--editor --path <project dir>` | this run | machine/lib/win-engines.js:27 | machine/test/win-godot.test.js:108 |
| 7 Open env `GODOT_AI_DISABLE_TELEMETRY=true` | this run | machine/lib/win-engines.js:27 | `machine/test/win-godot.test.js:108` |
| 7 Record `engine:'godot'`, `projectPath` = copy root | this run | machine/lib/win-engines.js:19; machine/lib/win.js:303, 330 | machine/test/win-godot.test.js:108; machine/test/win.test.js:787 |
| 7 Reuse editor on selected project folder | this run | machine/lib/win.js:301-307 | machine/test/win.test.js:696-707 |
| 7 Other folder in copy: blocked, exact message | this run | machine/lib/win.js:299 | machine/test/win.test.js:696-697 |
| 7 Status returns the same blocked result | this run | machine/lib/win.js:299 (not gated on status) | machine/test/win.test.js:697 |
| 7 `--close` still acts on Wheelchair's own editor | this run | machine/lib/win.js:299 (`!args.close`), 311-320 | `machine/test/win.test.js:669` |
| 7 Gates count any editor inside the copy | this run | machine/lib/win.js:294-296; machine/lib/win-godot.js:79 | machine/test/win.test.js:656 |
| 7 Editor not opened by Wheelchair: `owned:false`, never asked to quit | this run | machine/lib/win-apps.js:441; machine/lib/win.js:310 | `machine/test/win.test.js:863` |
| 7 Restart: keep record and ownership with new PID | this run | machine/lib/win-apps.js:362-371 | `machine/test/win.test.js:913`, `machine/test/win-apps.test.js:268` |
| 7 Restart helper used by reconcile, close-returns-gone, waitForExit | this run | machine/lib/win-apps.js:389, 397 (reconcile), 451 (quit), 461 (wait) | machine/test/win-apps.test.js:289-308 |
| 7 Replacement must have old PID as parent and start later | this run | machine/lib/win-apps.js:366 | machine/test/win-apps.test.js:268 (partial) |
| 7 Old quit request cleared on replacement | this run | machine/lib/win-apps.js:367 | `machine/test/win.test.js:913`, `:1061` |
| 7 Unrelated editor, game or batch not adopted but still blocks | this run | machine/lib/win-apps.js:369; machine/lib/win.js:508-510 | `machine/test/win.test.js` "an unrelated editor found after a quit stays open and keeps the copy" |
| 7 Godot only (not Unity) | this run | machine/lib/win-apps.js:363 | existing Unity restart and exit cases, unedited |
| 7 Redirect: `win start` of interactive editor on selected folder = `win editor` | this run | machine/lib/win.js:874-884, 36 | machine/test/win.test.js:715-748; machine/test/win-service.test.js:987 |
| 7 Redirect refused on other folder, naming both | this run | machine/lib/win.js:885 | machine/test/win.test.js:745-746 |
| 7 `win run` returns "Use win editor for an interactive Godot editor." | this run | machine/lib/win.js:886 | machine/test/win.test.js:747 |
| 7 Headless and game runs stay ordinary | this run | machine/lib/win-godot.js:50, 53 | machine/test/win-godot.test.js:31, 42 |
| 7 Close: normal window close, wait, never force | this run | machine/lib/win-apps.js:439-453, 454-468; machine/lib/win-unity.js:74-85 (`CloseMainWindow`) | `machine/test/win.test.js:961`, `:1046`; live `dirty-quit` |
| 7 Shared messages take engine label; Unity text unchanged | this run | machine/lib/win-apps.js:213-218 | machine/test/win.test.js:651 (Godot); machine/test/win-service.test.js:352-353 (Unity) |
| 8 Merge preparation: gate with `marker:false` | this run | machine/lib/win.js:530, 471 | `machine/test/win.test.js:838`, `:863`, `:976` |
| 8 Merge check: gate with `marker:false` | this run | machine/lib/win.js:552, 563 | `machine/test/win.test.js:814`, `:838`, `:863` |
| 8 Unity merge condition stays `unity_used` | this run | machine/lib/win.js:530, 563 via machine/lib/win-engines.js:49 (also counts a running Unity record, which the Spec says already implies it) | `machine/test/win.test.js:838`; existing Unity merge cases, unedited |
| 8 Retirement: gate with `marker:true` | this run | machine/lib/win.js:619-623 | machine/test/win-service.test.js:1018-1031, 1035-1050 |
| 8 Archive pre-sync skip: gate with `marker:true` | this run | machine/lib/win.js:703, 619 | machine/test/win-service.test.js:656-677 |
| 8 Quit gate scans every engine in the set | this run | machine/lib/win.js:471-511 | machine/test/win.test.js:630-666 |
| 8 Surviving game or batch after editor gone blocks | this run | machine/lib/win.js:505-509 (hazards 477-478) | machine/test/win.test.js:656 |
| 8 Sweep unchanged; retries kept verifier/planning copies | this run | machine/lib/win.js:753-754 | `machine/test/win.test.js:1061` |
| 8 No second quit request while outstanding | this run | machine/lib/win-apps.js:445 | machine/test/win-apps.test.js:256-267 |
| 8 `retire()` returns engine; stored in `state.retire` | this run | machine/lib/win.js:612-614, 623 | machine/test/win-service.test.js:656-677 |
| 8 `archiveFailed` passes engine on | this run | machine/lib/win.js:715 | machine/test/win-service.test.js:677 (indirect) |
| 8 `godot_open` for Godot, `unity_open` otherwise | this run | machine/service.js:6037; machine/lib/archive-confirmed.js:516 | machine/test/win-service.test.js:677 (`godot_open`); machine/test/service-confirmed-archive.test.js:249 (`unity_open`) |
| 8 Thread page shows only the message, no UI change | this run | viewer/pages/thread.js:1478-1481 (generic renderer) | read (generic renderer) |
| 8 Six user messages (still open, external, multiple, game running, command, window missing) | this run | machine/lib/win.js:476, 477, 479, 494; machine/lib/win-engines.js:21; machine/lib/win-apps.js:215 | machine/test/win.test.js:651, 656; machine/test/win-service.test.js:677 |
| 8 Retirement text inside "Windows copy <path>: … Cleanup finishes on its next retry." | this run | machine/lib/win.js:612 | machine/test/win-service.test.js:1030-1031 (partial) |
| 9.1 "Godot: your project copy on Windows is `<copy>`." (or `win info` form) | this run | machine/lib/win-prompt.js:24 | `machine/test/win-launch.test.js:73` (whole text, every role) |
| 9.2 "Check `win editor --status` first. If absent, run `win editor`. If starting, wait. Never open Godot another way." | this run | machine/lib/win-prompt.js:25 | `machine/test/win-launch.test.js:73` (whole text, every role) |
| 9.3 `session_manage` list, match `project_windows`, pass `session_id`, list again after reopen | this run | machine/lib/win-prompt.js:26 | `machine/test/win-launch.test.js:73` (whole text, every role) |
| 9.4 Wheelchair blocks list; "Close only with `win editor --close`…" | this run | machine/lib/win-prompt.js:27 | `machine/test/win-launch.test.js:73` (whole text, every role) |
| 9.5 Ten-minute first-open rule and role action | this run | machine/lib/win-prompt.js:28 | `machine/test/win-launch.test.js:73` (whole text, every role) |
| 9.6 "Save your scenes before closing or finishing…" (Spec text) | this run | machine/lib/win-prompt.js:29 (text per Log clarification) | `machine/test/win-launch.test.js:73` (whole text, every role) |
| 9 Role actions: worker asks starter and pauses; verifier COULD NOT TRY; lead/sub-lead report and stop | this run | machine/lib/win-prompt.js:23 | `machine/test/win-launch.test.js:58`, `:73` |
| 9 Researcher line: "Godot can't be opened from this session; don't use its tools." | this run | machine/lib/win-prompt.js:21; bridge refusal machine/lib/win.js:835 | machine/test/win-launch.test.js:65 |
| 9 Mac/Linux lines 3 and 4 with checkout path, no `win` commands, plus "ask the user to open it" | this run | machine/lib/win-prompt.js:14-20 | machine/test/folder-tools-launch.test.js:975-979; machine/test/win-launch.test.js:66 |
| 9 Lines only when the Godot tool is loaded | this run | machine/lib/win-prompt.js:10-11 | machine/test/win-launch.test.js:69; machine/test/win-service.test.js:1004 |
| 9a Guarded copy inserted for `.mcp.json` entries, before `commandFor` | this run | machine/service.js:3167-3173 (before commandFor at 3181) | machine/test/folder-tools-launch.test.js:921-961; machine/test/win-tool-service.test.js:178-190 |
| 9a Guard inserted for folder tools | this run | machine/lib/tool-launch.js:44 | machine/test/folder-tools-launch.test.js:996-1020 |
| 9a Inserted on every OS, outside WSL too | this run | machine/service.js:3167 (no WSL test) | `machine/test/folder-tools-launch.test.js` "non-WSL launch survives multiple projects and guards the server" |
| 9a Guarded entry not `wrapped`; `windows` kept | this run | machine/lib/win-tool-wrap.js:6; machine/lib/win-tool-wrap.js:13; connectors/common.js:57-61 | machine/test/win-tool-wrap.test.js:73-83; machine/test/folder-tools-launch.test.js:942 |
| 9a Refuse `session_activate` and `client_manage` always | this run | machine/lib/godot-guard.js:23 | machine/test/godot-guard.test.js:17-33 |
| 9a Refuse `editor_manage` op `quit` | this run | machine/lib/godot-guard.js:24 | machine/test/godot-guard.test.js:17-33 |
| 9a Refuse `batch_execute` with `quit_editor`; string form; refuse non-list | this run | machine/lib/godot-guard.js:25-29 | machine/test/godot-guard.test.js:17-33 |
| 9a Refuse other tools without non-empty `session_id` (incl. `editor_manage`, `batch_execute`) | this run | machine/lib/godot-guard.js:32 | machine/test/godot-guard.test.js:17-33 |
| 9a Refuse `custom_*` except `custom_manage`, even with `session_id` | this run | machine/lib/godot-guard.js:31 | machine/test/godot-guard.test.js:17-33 |
| 9a Refuse `resources/read` except `godot://sessions` | this run | machine/lib/godot-guard.js:20 | machine/test/godot-guard.test.js:17-33 |
| 9a JSON-RPC array: error for each request | this run | machine/lib/godot-guard.js:102 | `machine/test/godot-guard.test.js:35` |
| 9a Refused call answered with `isError:true` and one sentence | this run | machine/lib/godot-guard.js:94 | machine/test/godot-guard.test.js:17-33 |
| 9a Refusal texts (WSL and non-WSL) | this run | machine/lib/godot-guard.js:8-16, 23 | `machine/test/godot-guard.test.js:17` |
| 9a Unparseable line dropped and logged | this run | machine/lib/godot-guard.js:101 | machine/test/godot-guard.test.js:35-49 |
| 9a Everything else passes unchanged | this run | machine/lib/godot-guard.js:103-105 | machine/test/godot-guard.test.js:17-33, 35-49 |
| 9a Removes `WHEELCHAIR_SESSION_TOKEN` from child env | this run | machine/lib/godot-guard.js:42 | machine/test/godot-guard.test.js:35-49 (`doesNotMatch token`) |
| 9a Child input closes or signal: stop sequence | this run | machine/lib/godot-guard.js:88-89, 112 | machine/test/godot-guard.test.js:78, 108, 120 |
| 9a Exit with child's code | this run | machine/lib/godot-guard.js:87 | machine/test/godot-guard.test.js:50 |
| 9a Start failure: says so, exits non-zero | this run | machine/lib/godot-guard.js:46, 49, 87 | machine/test/godot-guard.test.js:50 |
| 9a Limit: does not check the editor is the agent's own | this run | by design | accepted risk |
| 10 One shared server, never started, stopped or tracked by Wheelchair | this run | no code (machine/lib/native/tools.js has no 8642/9500 use) | read; live `guard` |
| 10 Server exits after 120 s with no editors or agents | this run | external (Godot AI) | live `guard` |
| 10 Pin change: Wheelchair does not automate it | this run | no code | documented limit |
| 10 Ports in use: Wheelchair does not change ports | this run | no code | documented limit |
| 11 Mac/Linux: no open, find, close or gate on Godot | this run | machine/lib/win.js:834 (NOT_WSL), and WSL early returns at 552, 595, 664, 679 | `machine/test/folder-tools-launch.test.js` non-WSL case; WSL checks unchanged |
| 11 Windows Godot only when WSL | this run | machine/lib/win-godot.js:145 | machine/test/project-tools-service.test.js:178-186 |
| 11 C# setup and exporting out of scope | this run | no code (export classed as batch, machine/lib/win-godot.js:50) | documented limit |
| 11 First open adds autoload and `.uid`; dirty until committed | this run | existing dirty path machine/lib/win.js:540 | live `worker-merge` |
| Owners: engine choice `gateEngines` in win-engines.js | this run | machine/lib/win-engines.js:43-52 | machine/test/win-godot.test.js:56-61 |
| Owners: Godot facts, search, `godot.json` in win-godot.js | this run | machine/lib/win-godot.js:123-174 | machine/test/win-godot.test.js:44-161 |
| Owners: lifecycle, gates, `godot_used`, `godot_tool`, `state.retire.engine` in win.js | this run | machine/lib/win.js:84, 231, 471, 614 | machine/test/win.test.js:610-770 |
| Owners: refused calls in godot-guard.js, inserted by service.js and tool-launch.js | this run | machine/service.js:3171; machine/lib/tool-launch.js:44 | machine/test/godot-guard.test.js:17 |
| Owners: App record engine, quit, exit in win-apps.js | this run | machine/lib/win-apps.js:362-453 | machine/test/win-apps.test.js:256-330 |
| Owners: `session.editor_tools` set in prepareLaunch, read by win.js | this run | machine/service.js:3183; machine/lib/win.js:84, 874 | machine/test/win-tool-service.test.js:187 |
| Owners: uvx lookup in uvx-prep.js; caller builtin-tools.js | this run | machine/lib/uvx-prep.js; machine/lib/builtin-tools.js:47 | machine/test/unity-prep.test.js:48-66 |
| Owners: catalog entry and pin in builtin-tools.js | this run | machine/lib/builtin-tools.js:33-54 | machine/test/builtin-tools.test.js:40-49 |
| Owners: Codex start limit in connectors/codex/machine.js | this run | connectors/codex/machine.js:219, 611 | machine/test/project-mcp-codex.test.js:248-253 |
| Owners: location line in viewer/pages/project-tools.js | this run | viewer/pages/project-tools.js:660-720, 755 | viewer/test/app-project-tools.spec.js:1828-1894 |
| Owners: agent instructions in win-prompt.js; role files only point to them | this run | machine/lib/win-prompt.js:6-48 | machine/test/win-launch.test.js:58-70 (role files: see differences) |
| Documents: projects-and-tools.md (add Godot, set location) | this run | docs/guide/projects-and-tools.md:69-73 | read by the sub-lead |
| Documents: machines.md "cover both editors" | this run | docs/guide/machines.md:49 (Spec said :47; line moved) | read by the sub-lead |
| Documents: docs/guide/README.md index | this run | docs/guide/README.md:205 | read by the sub-lead |
| Documents: Source lines updated | this run | docs/guide/projects-and-tools.md:75 (builtin-tools.js:33, win-godot.js:130, project-tools.js:677 all valid) | read by the sub-lead |
| Documents: README.md Godot paragraph | this run | README.md:141 (Spec said :139) | read by the sub-lead |
| Documents: machine/API.md `/agent/win` | this run | machine/API.md:77 | read by the sub-lead |
| Documents: machine/API.md merge 409 text | this run | machine/API.md:76 | read |
| Documents: machine/API.md new route | this run | machine/API.md:223 | read by the sub-lead |
| Documents: machine/AGENTS.md new/renamed files, live check | this run | machine/AGENTS.md:58-70, 75 | read by the sub-lead |
| Documents: viewer/AGENTS.md location line | this run | viewer/AGENTS.md:141 | read by the sub-lead |
| Documents: worker.md:75,77 extend Unity wording | this run | protocol/app/worker.md:75, 77 | read by the sub-lead |
| Documents: sub-lead.md:223 | this run | protocol/app/sub-lead.md:223 | read by the sub-lead |
| Documents: verifier.md:168 | this run | protocol/app/verifier.md:168 ("Godot editors follow…") | read by the sub-lead |
| Documents: win-launch.test.js phrase kept, Godot appended | this run | machine/test/win-launch.test.js:52 (phrase kept); protocol/app/worker.md and verifier.md carry "and Godot editors follow the injected Godot instructions" | machine/test/win-launch.test.js:46-53 |

"Live" means a scenario of `machine/test/windows-live-godot.js` on real Windows. "Read" means no automated test covers it and the sub-lead read the code.

## Check Once Built

| # | Result | Evidence |
|---|---|---|
| C1 | Pass. `attach` starts from a checkout under the Linux home; the shared server outlives the first client and a second client finds both editors. | live `guard` |
| C2 | The row's second outcome. While the shared server runs, Windows refuses to delete the copy whose editor started it (`EACCES`); it is logged and left behind. The other copy is deleted. | live `guard`, output below |
| C3 | Pass. With an empty uv cache and no server running, real Codex 0.171.0 connected and called `session_manage` (the turn began 15.8 s after launch, limit 60 s), and real Antigravity answered from the same call 18.3 s after launch. Launch settings came from each connector's own `command()`; only `--cache-dir`, and Codex's `required=true`, were added. | output below |
| C4 | Pass. Closing Godot also ends a game it started (seen by hand). Wheelchair no longer relies on it: it sends no close request while a game runs. | sub-lead by hand; live `game-running` |
| C5 | Pass. Two close requests while the save prompt is open leave the editor open and the scene file unchanged; the saved scene then syncs back. | live `dirty-quit` |

## Deviations from plan

- **Close while a game runs.** By the lead's answer 5a42c543 (PLAN Log), `win editor --close`, merge preparation and retirement return "The game is still running from this copy. Close it and retry." and send no close request. Prompt line 6 therefore reads "Save your scenes and stop the game before closing or finishing." Opening Godot is blocked the same way (`machine/lib/win.js:276`).
- **Mac and Linux line 4** ends "Ask the user to close Godot when it must close.", because the Spec's "Close only with `win editor --close`" does not exist there.
- **Guard refusals** give the full `node .../wc.js win ...` command, so an agent can run it as shown.
- **Other choices** the workers made are "Choice" lines in the PLAN Log.

## Routers

- `machine/AGENTS.md`: lists `win-engines.js`, `win-godot.js`, `godot-guard.js` and `uvx-prep.js` (renamed from `unity-prep.js`), and the Godot live check.
- `viewer/AGENTS.md`: the Godot location line on the tool card.
- `machine/API.md`: the `godot-location` route and the `godot_open` keep reason.

## Validation evidence

Spec validation commands on fbdfde030, grouped to run at the same time (`win-args.test.js` added):

```text
win-godot godot-guard builtin-tools unity-prep win win-apps win-launch win-args windows-live-scenarios
  exit 0   pass 128  fail 0
win-tool-wrap folder-tools folder-tools-launch connectors-char project-mcp-codex
  exit 1   pass 110  fail 3   (from the sub-lead's shell only, see below)
win-service win-tool-service project-tools-service service-confirmed-archive
  exit 0   pass 101  fail 0
viewer: app-project-tools.test.js protocol-rules.test.js
  exit 0   pass 103  fail 0
viewer browser: app-project-tools.spec.js
  exit 0   124 passed, 3 skipped (48.9s)
```

The three failures are in `machine/test/folder-tools-launch.test.js` and come from the sub-lead's shell, not from this change or main. That session's `PATH` differs from a plain one (it starts with a wrapper around `rm`). With it, the same three fail on this commit and on an export of the merge-base `1ce85a268dc078addc94199c221f3070b9ec6724`; with a plain `PATH` the whole file passes on this commit (60 of 60), and the first verifier saw the file pass on both commits:
"the shared refresh deadline kills a stalled git fetch and launch completes", "the shared refresh deadline kills a stalled git ls-remote and launch completes", "a partial copy never publishes and launch uses the newest complete copy if present".

Live on Windows, all seven Godot scenarios in one run by the sub-lead (Godot 4.8 stable, add-on and server 4.6.3):

```text
remaining run folders: none
ok - clean-quit
remaining run folders: none
ok - open-reuse
remaining run folders: none
ok - dirty-quit
remaining run folders: none
ok - game-running
remaining run folders: none
ok - two-copies
remaining run folders: none
ok - worker-merge
[36.3s] ports before archive: [{"LocalAddress":"127.0.0.1","LocalPort":9500,"OwningProcess":2480},{"LocalAddress":"127.0.0.1","LocalPort":8642,"OwningProcess":2480}]
machine: EACCES, Permission denied: '/mnt/c/Users/Collin/AppData/Local/Wheelchair/copies/godotlive105064fe7d5e/90c5819413f1'
[43.2s] ports after archive: [{"LocalAddress":"127.0.0.1","LocalPort":9500,"OwningProcess":2480},{"LocalAddress":"127.0.0.1","LocalPort":8642,"OwningProcess":2480}]
[43.2s] lead copy after archive: retained (/mnt/c/Users/Collin/AppData/Local/Wheelchair/copies/godotlive105064fe7d5e/90c5819413f1)
[43.2s] worker copy after archive: removed (/mnt/c/Users/Collin/AppData/Local/Wheelchair/copies/godotlive105064fe7d5e/9fea3de0a07a)
remaining run folders: none
ok - guard
exit 0
```

Existing Unity live check with `WHEELCHAIR_UNITY_ONLY=clean-quit,dirty-quit` on Unity 6000.5.0f1:

```text
ok - clean-quit
remaining Unity processes for this run: none
ok - dirty-quit
remaining Unity processes for this run: none
exit 0
```

C3, cold cache:

```text
codex  [15.8] turn.started
       [19.2] session_manage {"op":"list"} -> {"sessions":[],"count":0}  status completed
       [23.2] CONNECTED 0
agy    [18.3] status SUCCESS, response "CONNECTED 0"; session_manage call in its transcript
```

### Full run and later checks

- Full run on the verified commit `8fa098d3b9d631ab17638679caf7776b546cafee`, whole `summary.txt`:

```text
commit 8fa098d3b9d631ab17638679caf7776b546cafee
suite viewer-browser exit 1 seconds 103
suite viewer-node exit 1 seconds 75
suite machine exit 1 seconds 27
suite test-support exit 0 seconds 172
suite sensitivity exit 0 seconds 0
suite codex exit 0 seconds 0
suite install exit 0 seconds 0
suite sudo-helper exit 0 seconds 1
suite secret-helper exit 0 seconds 0
```

Every failure in it is confirmed on the comparison commit `1ce85a268dc078addc94199c221f3070b9ec6724` with the same test and the same error:

| Suite | Test | Error on both |
|---|---|---|
| viewer-browser | `app-thread-search.spec.js:224` | `toHaveCount` failed |
| viewer-browser | `app-project-board.spec.js:416` | `toHaveCount` failed |
| viewer-node | `pi-chat-coordinates`, `pi-project-lead-delivery` | `pi is missing from PATH` |
| viewer-node | `project-lead`, "actual Settings Off response while stop is pending" | expected undefined, actual true |
| machine | `private-secret-tools`, "sandboxed Codex MCP bridge connects to protected Unix socket fixture" | `listen EINVAL` |
| machine | `folder-tools-launch`, "shared refresh deadline" and "a partial copy never publishes" | expected `ready`, actual `starting`; only with the sub-lead's shell `PATH` |

This was the second full run on that commit; test files that had passed came from the content cache. The first one had the same failures plus two more:

- `app-assistant.spec.js:139`: intermittent on the comparison commit too, same error.
- `app-native-pilot.test.js`, "scratch thread creates a native lead with native children": hit its own 90 s limit once. It then passed 4 of 4 alone here and in the second full run, and 4 of 4 alone plus 8 of 8 side by side on the comparison commit, taking about 32 s each time. The timeout was not reproduced on either commit, so its cause is not known.

Focused checks on later commits: None.

## Known gaps / residual risks

- The five Accepted Risks in `PLAN.md`.
- C2: a copy left behind while the shared server runs is not deleted later by itself, as for any locked Windows copy today.
- A repository that is both a Unity and a Godot project gets the Godot prompt lines while `win editor` opens Unity. The Spec does not settle this case; it needs both project files at the root and the Godot tool added.
- When a session was handed an existing checkout, a Windows copy kept by one archive is not retried by the next. Unity behaves the same on main.
- Godot on Mac and Linux is untested, as the Spec says.
- The search in §5 has no committed test that executes its PowerShell. The sub-lead ran it once on real Windows against a temporary folder tree: it found Godot as a running process, on PATH, and under WinGet, scoop, both Steam libraries, Program Files, `Programs` and Downloads (the folder itself and a `Godot*` folder in it), and skipped the scoop shim. Desktop, `C:\` and Program Files (x86) use the same helpers but were not tried.

## Remediation rounds

### Remediation 1

Attempt 1 checked `c07242c3d854dcee2ae798b6b9ebb78d3508bcdd`. The verifier passed it with no gaps; the full run on it did not pass.

- **Gap, ours:** `machine/test/replace-entries.test.js`, three cases expecting `wrapped: true` got `false`. Cause: `loadedTools` in `connectors/common.js` had been changed to call only the ready-file proxy `wrapped`, instead of leaving the rule alone and excluding the Godot guard. Fixed by T12 and 5b2adf7e4: the original rule is back, with the guard's path (`GUARD`, `machine/lib/win-tool-wrap.js`) excluded. This file was missing from the Spec's validation list.
- `replace-entries` 22 of 22 pass; `win-tool-wrap`, `win-tool-service`, `connectors-char`, `project-mcp-codex` and `win-service` 102 of 102 pass.

Other failures of that full run, compared on the comparison commit `1ce85a268dc078addc94199c221f3070b9ec6724`:

| Test | On the comparison commit |
|---|---|
| `pi-chat-coordinates`, `pi-project-lead-delivery` (viewer) | same tests, same error: `pi` is not installed on this machine |
| `folder-tools-launch`, 3 cases | same tests, same error, from the sub-lead's shell `PATH` |
| `private-secret-tools`, "sandboxed Codex MCP bridge connects to protected Unix socket fixture" | same: `listen EINVAL` on the socket path |
| `project-lead`, "actual Settings Off response while stop is pending" | same: line 2513, expected undefined, actual true; intermittent on both |
| `app-thread-search.spec.js`, 51, 78, 184, 224 | same tests, same errors |
| `app-project-board.spec.js:416` | same test, same error |
| `app-assistant.spec.js:139` | intermittent: 7 of 15 repeats fail there with the same error, 3 of 15 here |
| `switch-http`, "protected switch refuses launch on unreadable pre-respawn PID" | intermittent on both (1 of 8 each) with a 409 instead of 202; the full run's own error (`starting` instead of `ready`) was not reproduced on either |

### Attempt 2

The verifier passed `8fa098d3b9d631ab17638679caf7776b546cafee` with no gaps, including all seven live Godot scenarios and the two Unity ones. The full run on it is above; `replace-entries` and `switch-http` pass in it.
