# T1 second attempt

## Cause

`machine/lib/win-godot.js` treated every search path as usable, inspected wildcard children rather than matched folders, mixed filenames with authoritative version metadata, and duplicated editor selection in the location API. Its process scan identified the executable using the command line instead of the process name. `machine/lib/win-engines.js` exported incompatible module APIs and allowed a missing copy key. These rules belong in the facts/search and engine owners rather than their callers.

## Changes

- `machine/lib/win-godot.js:8`: ignore deleted tracked projects and distinguish `git check-ignore` errors from an unignored cache.
- `machine/lib/win-godot.js:44`: redirect console editor commands; scan by process name and narrow unreadable-process failures; use version metadata and product name; search defensive folders and resolve package folders themselves.
- `machine/lib/win-godot.js:113`: share saved-editor selection between launch and location; allow location save and clear without readable project facts and return 400 errors.
- `machine/lib/win-engines.js:7`: provide common Unity and Godot adapters; default legacy records through `engineOf` and require a copy key.
- `machine/test/win-godot.test.js:17`: use one resettable repository and cover selection, location, metadata, adapters, process names and Git failures.

## Sentences worded here

- No Godot project was found.
- The Godot project files could not be read.
- git check-ignore failed: <error>.
- Copy key is required.

## Confirmed facts

The sub-lead confirmed on Windows Godot 4.8 stable on 2026-12-25: ProductName is `Godot Engine` (console is `Godot Engine (Console)`), FileVersion is `4.8`, ProductVersion distinguishes `.mono`, and the console executable starts the normal editor with the same arguments. Downloads can contain a Godot-named `.exe` directory with the binaries inside. These facts inform candidate metadata, console handling and folder search. The sub-lead also observed the editor titles and command lines described in the brief; scan classification uses those facts. PowerShell was not available here; the sub-lead must run the search on Windows.

## Choices

- `win-engines.js`: use the existing launch API's array of environment key/value pairs for both adapters.
- `win-godot.js`: report unreadable project filesystem errors with a single project-specific sentence.

## Validation

`node --test machine/test/win-godot.test.js`

```text
exit 0
✔ project search, version, ignore and add-on (107.115062ms)
✔ editor classification and boundaries (1.186797ms)
✔ candidate choice and saved location are freshly checked (17.161894ms)
✔ engine selection and gate rules (13.851892ms)
✔ scan rejects malformed identities and classifies batches and custom editor names (0.86816ms)
✔ search prefers standard, stable, then patch and preserves search order (0.382203ms)
✔ saved location decisions and API responses agree (117.208282ms)
✔ metadata, process names, console redirect, and engine adapters (26.059686ms)
✔ deleted tracked projects and git check-ignore failures (63.889122ms)
✔ saved wrong version (12.899476ms)
✔ saved standard build for C# (13.202718ms)
✔ saved executable upgraded in place (12.528541ms)
✔ saved executable missing (12.545848ms)
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 466.365795
```

`node --test machine/test/win.test.js machine/test/win-apps.test.js`

```text
exit 0
✔ run reads the done code, caps output, and does not leak the token (85.312384ms)
✔ wrapper exit without done has null code, and closure is reported (79.579714ms)
✔ job remains running until the wrapper closes; timeout terminates it (724.521844ms)
✔ four started jobs are allowed and stop returns their copy keys (127.903305ms)
✔ windows and shots are restricted to the session and reject minimized windows (270.963687ms)
✔ shots retain only the newest 50 (93.620532ms)
✔ startup kills a matching wrapper first and never kills reused PIDs (47.61111ms)
✔ sweep terminates dead sessions and returns their copy keys (194.680985ms)
✔ Unity discovery matches exact parsed paths, excludes helpers and distinguishes batch and ambiguity (127.086934ms)
✔ editor intents reconcile, survive cleanup and quit only matching identities (346.699368ms)
✔ interrupted intent never claims an external editor and clears only after launcher and editor are absent (203.493901ms)
✔ version resolution and starting state use project and mounted editor (0.87341ms)
✔ ordinary operations and startup continue through editor scan failures (187.840803ms)
✔ vanished processes and orphaned workers do not confuse discovery (50.007065ms)
✔ editor wait retries identity failures and records one observed exit with cleanup (123.750526ms)
✔ quit intent survives an uncertain request and prevents a second prompt (127.042959ms)
✔ availability, role, session and argument checks are ordered (19.55008ms)
✔ session environment applies to tool roles without creating state (1.753921ms)
✔ run timeout syncs, status syncs an exit and launch environment excludes the token (2762.737804ms)
✔ readying times out without blocking launch and does not create copies for ordinary sessions (684.661902ms)
✔ worker merge cleanup deletes its copy and stop does not reconcile (681.992792ms)
✔ verifier stop returns immediately and deletes after its apps stop (656.928068ms)
✔ failed copies survive ordinary removal and archive, but verifier and merge removal delete them (3148.318811ms)
✔ archive waits for successful final sync then deletes the copy (1124.925483ms)
✔ archive removes the thread folder when the copy went with its worktree first (1128.477806ms)
✔ archive waits once for a final sync and retains a failed copy (752.014133ms)
✔ a Windows copy waits for the exact native owner to exit even with no agent pane (1137.109054ms)
✔ sweep reconciles a dead lead with no apps (1114.75475ms)
✔ sweep marks dead app copies and reconciles a shared thread worktree after a worker registered (1547.11903ms)
✔ tracker close callback marks the copy used (590.024619ms)
✔ sessions sharing a worktree share the copy and Windows tool use triggers stop sync (1062.212228ms)
✔ archive deletes copies while retaining conflict refs (1433.108267ms)
✔ cleanup removes a vanished linked worktree copy without a reconcile (710.957433ms)
✔ info reports a PowerShell startup failure and environment names are case insensitive (0.525332ms)
✔ launch and restart mark existing copies used and recover only live copies (4.084094ms)
✔ launch marking causes a final reconcile after readying (1045.608642ms)
✔ without launch marking, readying does not cause a final reconcile (602.007724ms)
✔ restart recovery tracks a live lead and reconciles on stop (1058.820969ms)
✔ editor and interactive start serialize by copy and reuse the same editor (97.670146ms)
✔ editor worker handoff accepts only a registered live direct worker (1.235918ms)
✔ a running job releases the copy lock for status and stop (1520.41556ms)
✔ archive waits for a status lock then performs final sync (1046.715643ms)
✔ checkout refusal is not recorded as a retirement gate refusal (592.994042ms)
✔ native ownership retains a plain copy without preventing checkout removal (596.086017ms)
ℹ tests 44
ℹ suites 0
ℹ pass 44
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 25235.188853
```
