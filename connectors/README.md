# `connectors/` — one folder per agent tool

A connector holds everything wheelchair knows about one agent CLI: how to start it, how to
tell when it is ready and when a turn has ended, how to read its transcript, how to log it
in, and the text and defaults the Settings page shows for it. Nothing outside this folder
may compare a tool name to a literal; the rest of the code asks the registry
(`connectors/index.js`) for a manifest, a capability flag or a member instead. This file is
the guide for adding or changing a connector. Every claim here is checked against
`connectors/contract.js`, so when the two disagree, `contract.js` wins; fix this file.

The five connectors are `claude`, `codex`, `agy` (Antigravity), `kimi` and `pi`. Folders are
named by CLI; the manifest carries the provider id (`claude`, `gpt`, `gemini`, `kimi`,
`openrouter`). Stored ids (settings, accounts, session records, `only_ai`, `--provider`) are
provider ids and never change.

## What is in the folder

| Path | What it is |
|---|---|
| `index.js` | The registry. `list()` returns every manifest in listing order (`claude, codex, agy, kimi, pi`); `manifest(cli)` and `byProvider(id)` find one; `machine(cli)` and `hub(cli)` load and validate that half the first time it is asked for. Adding a tool means adding its name to the `names` array here. It writes nothing at load. |
| `contract.js` | The required and optional members, the capability names, `validate(manifest, half, mod)` for a half, and `validateManifest` / `validateRegistry` for the manifests. Its header comment lists the manifest fields. |
| `common.js` | Helpers the machine halves share: login folder seeding, login status, config folder lookup, the output scrub. |
| `hub-common.js` | Transcript-parsing helpers the hub halves share. |
| `export.js` | Writes or checks `registry.json` (see below). |
| `registry.json` | Generated from the manifests and committed. For callers that are not JavaScript. |
| `<cli>/manifest.js` | Plain data, safe to load anywhere: no functions, no requires. |
| `<cli>/machine.js` | The machine half. Only the machine service, its libraries and tests load it. The hub never does. |
| `codex/native.js` | App Server adapter with a read-only default, an isolated writable worker option, a separate approved worker profile bound to its launch and explicit one-time command review, exposed by the machine half's optional `native(config)` factory. The machine half maps the provider conversation ID to session fields with `nativeIdentity(conversation)`. A native adapter supplies `argv`, `versionString`, `capabilities`, `start(send)`, `encode(command)` and `receive(frame, send, emit)`. The runner owns process I/O and durability. The adapter advertises the allowed machine tools through App Server dynamic tools. Calls must match the active conversation and turn. The optional fourth argument to `receive` handles scoped tool requests asynchronously. |
| `native-stream.js`, `native-acp.js`, `{claude,pi,kimi,agy}/native.js` | Runner-only provider checks, including provider-event activity used by the native roster. Claude correlates stream echoes by UUID, Pi preserves the CLI thinking default, verifies explicit effort and waits for RPC settlement, and Kimi and Antigravity serialize ACP prompts. Antigravity combines the requested model and effort into one ACP model ID. A conflicting suffix or unavailable ID blocks launch. Kimi verifies the model selection returned in ACP configuration options. Antigravity uses the ACP conversation UUID to find the local transcript without a Stop hook. Run `node test-support/smoke/native-provider-thread-live.js --live kimi` or use `agy` or `pi` to check one disposable thread through archive. Pi offers private context tools only for a handoff prompt and keeps its other scoped tools available. Each run uses up to three paid inputs. Add `--documents` for an isolated document commit or `--draft` for a planning helper reading a pinned snapshot and returning a private report to a scripted lead. Machine-selected roles use the scoped stdio server or `pi/native-extension.mjs`. Full profiles require matching role and prompt data. Assistant and project lead tools also require an explicit machine-issued special role on a lead launch. An enrolled worker can also request a machine-validated single-file commit when worker writes are enabled. ACP permission requests must match the original call ID, tool and argument fingerprint. Set `WHEELCHAIR_TEST_TOOLS=1` to require fresh history calls. Use `WHEELCHAIR_TEST_MESSAGE=1` for an isolated message with a synthetic local recipient and a returned receipt ID. A report-only launch limits tools to the current handoff. A comparison worker or verifier on a single repository or an enrolled group can receive the isolated `wheelchair_check` tool when the machine operator enables the [Linux sandbox option](../machine/API.md#local-startup-for-testing-and-smoke-scripts). Only terminal success can publish an answer. Codex requires a matching final_answer item, Claude a successful result, Pi a stop message followed by settlement, and ACP text after the last tool call. ACP selects a bound one-time permission automatically for routine reads and receipts in Auto and all role-granted Wheelchair tools in Bypass. ACP factories supply `roleInput(input, name, rolePrompt)` to send the composed instructions through the scoped handoff instead of asking for filesystem access. Run `node test-support/smoke/native-providers-live.js --live codex claude pi kimi agy` for up to three paid synthetic inputs each on the configured profiles. |
| `<cli>/hub.js` | The app half: chat parsing and report picking. Loaded only by the hub. |
| `agy/input.js` | Shared Antigravity transcript envelope parser for chat, receipt matching and delivery evidence. Quoted closing tags remain part of the message. |
| `agy/machine.js` | Optional `auditStoppedInput` reports Stop evidence for inventory. A stopped initialization also requires a unique staged event, the original launch and a matching completed transcript. `archivedResultEvidence` checks the last result against the exact recorded boundary on a stopped archived lead. |
| `agy/selection.js` | Shared Antigravity model family and quota pool mapping, exposed through `index.js` as `antigravitySelection`. |
| `<cli>/…` | Any helper the tool needs, such as `codex/steps.js`, or Pi's `extension.js` and `guard.js`. |

A `machine.js` may require `machine/lib/*` and `connectors/common.js`. Nothing in
`connectors/` may require anything under `viewer/`.

## How the app calls a connector

Callers never reach a half any other way than `connectors.machine(cli)` and
`connectors.hub(cli)`, and they decide what to do from the manifest:

1. A capability flag, for "does this tool support X" (`manifest.capabilities.liveSwitch`).
2. An optional member, for tool-specific behaviour, called only if it exists
   (`adapter.loginPrompt?.(pane)`).
3. A manifest field, for data such as labels, defaults and install recipes.

If you find yourself wanting a `cli === 'name'` test outside `connectors/`, add a capability,
an optional member or a manifest field with a plain name, and list it in `contract.js` and
here. `machine/test/name-guard.test.js` scans for such tests and fails on each hit; see "Adding a tool" for what it detects.

## Machine half (`machine.js`)

### Required members

`contract.js` (`REQUIRED.machine`) makes `validate` throw, naming the tool and member, when
any of these is missing or not a function. `command` and `seed` are the ones people forget.

| Member | Signature | When the service calls it |
|---|---|---|
| `command` | `command(input, session, worktree, context)` returns `{ argv, loaded, settingsPath?, settings?, mcpConfig? }` | Building the launch for a new or resumed session. `launchContext` keys reach `command` unless the service sets that key itself; the service's values win for `stateDir`, `promptPath`, `rolePrompt`, `mcp`, `tools`, `accountDir`, `wsl`, `mount`, `replaceEntries`, `engines` (which game engine each project entry serves, by name), `extraServers` and `resume`. Folder entries in `extraServers` are ordered bridge first, then server tools by name, and return loaded entries and warnings alongside project MCP servers. |
| `firstMessage` | `firstMessage(input, promptPath, name)` returns the text typed once the tool is ready | Session start; the result becomes the session's pending first message. |
| `readyText` | `readyText(session, pane)` returns a boolean | Each readiness poll of a starting session's tmux pane. |
| `answerPrompts` | `answerPrompts(session, pane)` returns `{ step, keys }` or `null` | While a session is starting, to answer first-run screens (theme, trust, terms) with keystrokes. Return a move as step `trust-select` and confirm with step `trust` on a later poll, once the pane shows the choice selected. |
| `findTranscript` | `async findTranscript(session, accountDir)` returns a file path or `null` | Binding a session to the tool's own transcript file, and re-checking it. |
| `loginEnv` | `loginEnv(dir)` returns an environment object | Any spawn that must use an account folder: launches, logins, usage probes, asides. `dir` may be empty for the usual account. |
| `seed` | `seed(dir, accountId)` | Creating or reusing an account folder; links the tool's instruction file and writes `wheelchair-account.json`. |
| `loginCommand` | `loginCommand(dir)` returns the argv for the sign-in command; `dir` is the account directory | Starting a login in tmux. May throw "… is not installed". |
| `parseLogin` | `parseLogin(pane)` returns `{ url, code, wantsCode }` or `null` | Each poll of a login pane, to find the sign-in link or code. |
| `loginStatus` | `loginStatus(dir)` returns `{ logged_in, login_observation? }` | Status checks of an account and after a login finishes. Adapters running CLI probes take an optional second argument, the status command runner. HTTP polling supplies `asyncStatus` and awaits the same parser result. Interactive login retains the synchronous default. `login_observation` is `"signed_in"` or `"signed_out"`, omitted when unknown. |

Plus exactly one turn-end member: `hookEvent` or `turnPoller` (see "How a turn ends").

### Optional members with no capability flag

These are called only when present; they need no flag in the manifest.

| Member | Signature | Purpose |
|---|---|---|
| `submitBaseline` | `submitBaseline(session, pane, options)` returns `{ bound, transcriptSize, wasBusy, wasIdle, inputBox, hasPendingText }` | Captures pre-submit state before pasting into tmux; optional `options` contains `{ midTurn }`. |
| `submitCheck` | `submitCheck(session, pane, baseline, text, options)` returns `'accepted'`, `'pending-enter'`, `'dropped'`, or `'inconclusive'` | Checks whether the message was accepted, remains in the input box, was dropped, or cannot be determined; optional `options` contains `{ midTurn }`. |
| `submitEvidence` | `submitEvidence(session, baseline, text)` returns boolean | Optional, used only with `submitBaseline`/`submitCheck`. `true` only when the tool's bound transcript, past the baseline, records exactly `text` as input (line endings and outer whitespace aside). It never changes the delivery verdict. A busy pane, another input or a turn end is not evidence. Leave it out when the tool offers no such record. |
| `followUpdateEvidence` | `async followUpdateEvidence(session, record, event?)` returns `{ consumed, turn_ended, turn_number?, transcript_path? }` | Optional legacy follow-update verification against the bound transcript (and optional terminal hook event). Correlates exact input past the attempt baseline and requires matching turn-end evidence rather than unrelated `turn_end_seq` increments. |
| `messageStartBoundary`, `messageStartEvidence` | `await messageStartBoundary(scope, pane)` returns a serializable boundary or null; `await messageStartEvidence(scope, boundary, text, pane)` returns `{ disposition, boundary?, turn_id?, turn_state?, transcript_record? }` | Optional pair for ordinary message watches. Persist the original scoped session identity, text and boundary before keys, then pass that same scope for every read, including after pane replacement. Dispositions are `started`, `provider_queued`, `no_match`, and `unavailable`; save any returned boundary before the next scan. Evidence is exact input only, and a complete intact scan is required for `no_match`. Pi does not supply the pair. Whole transcript scans are capped at 16 MiB; malformed or incomplete UTF-8 JSONL, truncation, changed saved prefix, file replacement, or concurrent mutation makes evidence unavailable. Claude can bind a strictly checked absent transcript. |
| `messageStartRecoverDraftMismatch` | Optional boolean for connectors with message-start evidence. | Scan the original live pane's bound transcript after an attempt may have pasted, even when the watcher did not reach Enter. Hold retries when the earlier attempt cannot be checked reliably. |
| `idleTurnState` | `idleTurnState(session, pane)` returns, or resolves to, `{ state: 'idle-finished', event }`, `{ state: 'busy' }`, or `{ state: 'unknown' }` | Checks for a finished turn during readiness polling. An exact turn ID and transcript snapshot can recover a receipt still awaiting completion after the turn is marked ended. |
| `leadInputComposer`, `leadInputBoundary`, `leadInputEvidence`, `leadInputTurn`, `leadInputCompletion` | The connector supplies focused composer evidence, an original transcript boundary, receipt disposition, current or retained turn state, and ownership of a completion candidate. Export all five together. | Uses bound provider records for enrolled lead input. A buffered draft is eligible for Enter-only retry when the connector can verify its complete text. Uncertain acceptance or completion remains pending. |
| `leadInputEnterEvidenceOnly` | Optional boolean for enrolled lead input. | Recheck live composer ownership or focus immediately before Enter. On a failed or interrupted Enter, preserve the write-ahead intent and wait for transcript evidence. |
| `manualResumeComposer` | `manualResumeComposer(session, pane, { cursorX, cursorY, paneHeight, inMode })` returns `{ focused, empty }` (or `null` when unknown) | Optional evidence for legacy chat resumption after manual typing. Supply a fresh, unjoined plain current-viewport capture (no history or `-J`) and cursor coordinates from that same pane state: zero-based screen columns and rows, the current viewport height, and a boolean tmux copy-mode flag. Only `focused: true, empty: true` permits resumption; unknown, absent or incomplete evidence fails closed. The caller must obtain a consistent pane and cursor observation at its mutation boundary and recheck before writing. |
| `observeTerminalState` | `observeTerminalState(session, pane)` returns the focused surface and available composer, prompt, and run evidence. A recognized prompt carries the selected action, its zero-based pane line, the keys permitted for it, and a provider request ID when available. | Shares the same capture for permission identity and terminal focus. The machine uses opaque prompt identities in the authenticated terminal snapshot. A blocking overlay that is not a permission prompt returns `overlay: 'model_picker'` (Codex rate-limit `Keep current model` picker, official snapshot `rust-v0.172.0 codex-rs/tui/src/chatwidget/snapshots/codex_tui__chatwidget__tests__rate_limit_switch_prompt_popup.snap`): `focus: 'modal'`, no action and no keys when only part of it is drawn or its Back row cannot be proven, or `focus: 'prompt'` with a recognized `model_picker` scope, action `cancel`, keys `['Escape']`, and `action_line` on the visible row that exposes `esc back` (the row that completes the label when the footer wraps onto adjacent rows, never the `enter select` row) when complete. The picker has no composer focus. Its terminal snapshot action is never relayed as a permission card, a picker covering a permission prompt leaves that prompt's card and hold to its own clear, and the idle monitor first tries the connector’s safe cancel for a complete picker. |
| `dismissOverlayKeys` | `dismissOverlayKeys(session, pane)` returns an array of tmux key names or `null` | Optional auto-dismiss before `settled` and during idle sampling for a known non-permission overlay (Antigravity’s exact feedback survey returns `['0']`; a complete Codex picker returns `['Escape']`). Must return `null` whenever anything else is on screen, leaving other overlays as `not_ready`. |
| `stopIsFromEarlierTurn` | `async stopIsFromEarlierTurn(session, event)` returns a boolean | Used by the machine's late-Stop check after an idle end in place of the working-screen check (Claude). `true` only when the Stop's own turn identity is found exactly once among the bound transcript's human turns and a different, newer human turn follows it; a missing identity, a transcript that cannot be bound or read, or an ambiguous match returns `false` and the Stop is forwarded. |
| `managedTurnBaseline`, `managedTurnPreSubmitCheck`, `managedTurnScan`, `managedTurnClassifyKey`, `managedTurnMatchHook` | `managedTurnBaseline(session, pane, text, key)` returns `{ file, dev, ino, boundary_offset, text_digest } \| null`; `managedTurnPreSubmitCheck(session, pane, state, key, options)` returns `{ status: 'ok' \| 'temporarily-blocked' \| 'superseded', reason? }`; `managedTurnScan(session, pane, state, key, options)` returns `{ outcome: 'complete' \| 'pending' \| 'superseded', turn_id?, reading?, usage_offset?, reason? }`; `managedTurnClassifyKey(session, pane, keys)` returns `'noop' \| 'submit' \| 'unknown' \| 'other'`; `managedTurnMatchHook(session, event, state, key)` returns boolean | Optional managed-turn recovery group (all five functions must be exported together when any is present): captures rollout/pane baseline and keyed digest, checks guard state before paste, incrementally scans bound rollout records for completed turns, classifies browser `Enter`/`C-m` no-ops, and correlates genuine hooks with enrolled turns. |
| `sandboxWrapTool` | `sandboxWrapTool(command, { worktree, toolDir })` returns an argv array | Runs a folder tool inside the tool's sandbox confined to `worktree`, with `toolDir` as its working directory. |
| `shellToolsOnly` | `shellToolsOnly(session)` returns a boolean | Whether folder scripts require shell calls. |
| `keyedToolsReason` | `keyedToolsReason(session)` returns text or `null` | Why keyed folder tools cannot run in this session. |
| `keyedToolsByMachine` | `keyedToolsByMachine(session)` returns a boolean | Whether keyed folder tools in a shell-only session run through the machine (`wc.js tool run` posts them to `/v1/agent/tools/run`). |
| `prepare` | `prepare(dir)` | Extra account-folder or config setup after `seed`, before launch or login (Antigravity merges its Stop hook into its config here). |
| `sessionNameEnv` | boolean | Set `WHEELCHAIR_SESSION_NAME` in the launch environment, for hooks that take the session from it. |
| `promptText` | `promptText(pane)` returns boolean | Watch a ready pane for a permission prompt the tool has no hook for; the service then posts a `prompt` event. |
| `retryStartupEnter` | boolean | Retry an Enter press while a session is starting (Pi). |
| `onTurnEnded` | `async onTurnEnded(session, event)` returns `{ ignored?, reading?, model_evidence?, submission?, … }` | Tool-specific work when a `turn-ended` event arrives; `ignored: true` drops the event (Codex binds its thread id, extracts `model_evidence`, and correlates `protected_submit` here). |
| `originalTurnObservation`, `readOriginalTurn` | `originalTurnObservation(session, event)` returns source evidence or null. `readOriginalTurn({ ...source, evidence: true })` returns `{state, reason?, text?, source?, proof?}`. | Optional pair for exact private report lookup. Capture launch-owned provider identity without I/O, then prove the reserved turn from raw records. An unavailable source is pending. An identity or turn conflict is unresolved. The reader can prove a terminal boundary while the answer is unavailable. |
| `submissionBoundary` | `async submissionBoundary(session, text, id)` returns boundary object | Captures and stores `session.protected_submit` (rollout identity, pane generation, and last complete record offset, or an unbound boundary before first-turn binding) immediately before managed submission. |
| `submissionOutcome` | `async submissionOutcome(session)` returns `{ id, state } \| null` | Checks `session.protected_submit` against the tool's rollout to report `'running'`, `'done'`, or `'aborted'` when a terminal record is observed. |
| `beforeTurnEvent` | `async beforeTurnEvent(service, session, event)` returns the event | Runs before a turn event is handled; may copy the transcript or rewrite the event (Pi). |
| `structuredStopObservation`, `verifyStructuredStop`, `structuredStopGuard` | `structuredStopObservation(raw)` returns normalized observation identity or null. `async verifyStructuredStop(pane, observation, cursor?, session?)` returns pending with a cursor, discard, or verified terminal evidence. The live session object allows reuse of a verified rollout boundary across Stop observations. `structuredStopGuard(evidence)` produces a next-submit scan baseline when a verified interruption has no enrolled generation. | Required together when the manifest declares structured Stop. The connector verifies account rollout containment, pane and turn identity, outcome, and original answer, model and quota evidence. Structured managed recovery uses the same verifier. |
| `internalAgentHook` | `internalAgentHook(payload)` returns a sanitized payload or null | Validates provider-native child lifecycle evidence received through the agent hook bridge. |
| `internalAgentSource` | `internalAgentSource(session)` returns a source descriptor or null | Reads child evidence under an existing parent binding. The descriptor gives the directory `root`, account `scope`, binding `key`, maximum `depth`, and optionally a bound main file `anchor` with device and inode. `candidate(parts)` selects file paths, and optional `descend(parts)` prunes directories. `identify(firstRow, parts)` returns minimal identity or null. `evidence(row, child)` returns minimal lifecycle evidence or null. The shared reader bounds directory and file work, checks containment, persists a private cursor and spools authenticated events. |
| `loginCwd` | `loginCwd(stateDir)` returns a folder | Where the login pane starts. |
| `loginPrompt` | `loginPrompt(pane)` returns keys or `null` | Answer a prompt inside a login pane. |
| `loginDone` | `loginDone(pane)` returns boolean | Recognise a finished login from the pane. |
| `loginResult` | `loginResult(record)` | A login outcome known without reading the pane. |
| `loginState` | `loginState(record, pane, captured, { liveTmux, account, kill })` | Replace the generic login state logic (Kimi and Pi). |
| `tmpEnv` | `tmpEnv(dir)` returns an object of extra environment variables | Add tool-specific temp environment variables alongside `TMPDIR` for a managed session temp directory; Claude returns `{ CLAUDE_CODE_TMPDIR: path.join(dir, 'claude-tmp') }`. |
| `versionObservation` | `versionObservation(result)` returns `'ready' \| null` | Recognizes a completed `--version` result (`{ status, stdout, stderr }`) for tools without `versionCheck`. |
| `codeNeedsPrompt` | boolean | A login code is typed after checking the pane for the prompt (Pi). |
| `resolveCli` | `resolveCli()` returns an executable path or `null` | Find the executable; the service refuses to start sign-in when it is missing. Session launch is gated by `versionCheck`. |
| `redact` | `redact(value)` | The tool's own redaction of transcript lines, events and aside output (Pi). The shared output scrub in `common.js` applies to every tool regardless. |
| `stylePreviewArgv` | `stylePreviewArgv(model)` returns argv | The tool that runs the writing-style preview. Required when `stylePreview: true` (one manifest at most); forbidden otherwise. |
| `disableProjectServers` | `disableProjectServers(built, dropped)` | Record project tools that were dropped into the built launch settings. |
| `nativeServers` | `nativeServers(session, context, {version, removed})` returns `{servers, names, loaded, warnings}` | Required on each machine half with `native`. The context is the service-owned command context without `launchExtras`; `version` is a string or undefined and `removed` is an iterable of removed environment names. `servers` is null or ready to send: Claude name-to-entry object, Codex object keyed `project_<name>`, Antigravity ACP array. `loaded` uses command's row shape, order and original names; corresponding `names` are agent-visible names. `warnings` is always an array of `{names, text}`. Translation shares terminal skips, adds the version floor and skips references to removed names; Claude and Antigravity alias a project `wheelchair` server. Kimi and Pi return no servers and unsupported warnings. |
| `signInEnv` | optional array of nonempty name prefixes | Claude removes `ANTHROPIC_`, `CLAUDE_`; Codex `CODEX_`, `OPENAI_`; Antigravity `GEMINI_`, `GOOGLE_`, `ANTIGRAVITY_`; Kimi `KIMI_`, `MOONSHOT_`; Pi `OPENROUTER_`, `PI_`. |
| `launchContext` | `async launchContext(service, input, session)` returns an object | Returned keys reach `command` except service-owned keys (`stateDir`, `promptPath`, `rolePrompt`, `mcp`, `tools`, `accountDir`, `wsl`, `mount`, `replaceEntries`, `engines`, `extraServers`, `resume`), whose service values override them. |
| `launchPath` | `launchPath(service)` | Kimi's resolution of its launch executable and version. |
| `recordLaunch` | `recordLaunch(session, status)` | Store the version check result on the session at launch (Pi). |
| `startupCheck` | `startupCheck(session)` returns a reason or `null` | Why a session that never became ready ended, so the stop reason says more than "exited". |
| `failureNote` | `failureNote(session)` returns text | Extra note on a "stuck" event and failed-turn messages (Pi version warning). |
| `bindTranscript` | `bindTranscript(session)`; called as `.call(service, session)` | Poll-based binding; returns the transcript file path or `null`. |
| `findArchiveTranscript` | `async findArchiveTranscript(session, accountDir)` | Finds a transcript after the Archive fence confirms stop. Returns the file path or verified absence as `null`. Throws if discovery cannot rule out a transcript. |
| `spoolWaiting` | `spoolWaiting(session)`; called as `.call(service, session)` | Poller check; returns `true` when this session has a waiting spooled event, otherwise `false`. |
| `validTranscript` | `validTranscript(session, stat, begin)`; called directly | Returns whether the opened transcript still matches the session's recorded file and is valid to read from `begin`. |
| `stepVocabulary` | object | Tool names grouped by kind (`card`, `agents`, `web`, `files`, plus `fileSubstring` and `shellDescription`) used to classify tool calls into steps. |
| `asideNewId`, `asideModel`, `asidePrepare`, `asideMessage`, `asideResult`, `asideProblem` | see "Aside members" | Extra parts of an aside turn. |
| `checkPiVersion`, `piVersionStatus`, `checkKimiVersion`, `kimiLaunchPath`, `kimiVersionStatus` | tool-specific helpers | Named in `OPTIONAL.machine` because the service reaches them through the `versionCheck` and launch members; they are the tool's own business. |

### Capabilities and their members

A capability is a boolean in `manifest.capabilities`. `validate` checks both directions (and for `aside`, the RegExp type of `asideModel`): a
flag set to true needs every listed member to be a function, and a flag set to false must
have none of them. The registry validation also limits `preflight` to one tool.

| Capability | Members | What it enables | Without it |
|---|---|---|---|
| `usageProbe` | `usageProbe(dir, options)` returns a parsed usage reading | `POST /v1/usage` and the hub's usage polling run the tool's own usage query. The manifest `usage.probeWhileLive`, `usage.tryEveryMachine` and `usage.defaultProblem` tune how polling treats it. | The app never polls the tool's usage; the account shows no reading. |
| `usageEvents` | `usageFrom(raw)` returns `{ at, five_hour, week }` or `null` | Usage carried in hook or statusline payloads becomes a reading on the event. | Usage in that tool's events is ignored. |
| `preflight` | `preflightCommand(dir)` returns `{ file, args, env }` | `POST /v1/preflight` runs it; the hub's Ready check and balancer call it. At most one connector may have it (today Codex). | No preflight; the hub does not call it for that tool. |
| `sandbox` | `sandboxed(session)`, `sandboxWrap(command)` | Sessions that run sandboxed get screen commands wrapped, Windows launches denied, and the matching status text. See optional `sandboxWrapTool` for folder tools. | Sessions are treated as unsandboxed. |
| `restartLoss` | `restartLossReason()` returns the end-reason text | A session adopted from tmux after a machine restart gets this reason. The manifest `stopWhenEnded` flag goes with it: an ended session of the tool is stopped on the next poll. | Adopted sessions get no reason. |
| `projectTools` | `projectToolReason(name, entry)`, `projectToolFileWarning(servers)` | Project-tool checks ask the connector why an entry is skipped or whether the whole file is too large. `lib/project-tools.js` asks every connector with this flag. | Project tools are never skipped for this tool. |
| `recover` | `recognizePane(text)` returns boolean | After a machine restart the service identifies adopted tmux panes by asking connectors in manifest `recoverRank` order; the first match sets the session's `cli`. A pane matching none gets the tool with `recoverFallback: true`. | The tool's panes are not recognised and fall to the fallback tool. |
| `spend` | `spend(dir, now)` | `GET /v1/spend` reports offline spend (Pi reads OpenRouter usage logs). At most one connector may have this capability. | No spend report. |
| `liveSwitch` | `usual()` | A running session can be switched to another account (`POST /v1/sessions/:name/switch`); `usual()` names the folder copied from. | A switch request for the tool is refused. |
| `aside` | `asideArgv(input, context)` returns argv; `asideResult(input, result)`; `asideModel`, a RegExp (not a function) | The tool can run headless aside turns. All three are required, and `validate` rejects an `asideModel` that is not a RegExp. Also set manifest `asideParentField` (the session field holding the conversation id to fork from, for example `cli_session_id`). | Aside output is redacted by the service before it is saved. The app never offers asides for the tool. |
| `versionCheck` | `checkVersion(service, executable)`, `versionStatus(service, login)` | The service checks the installed version at launch and in status, and the hub shows the result. | No version gating. |
| `steps` | `readSteps(state, lines, ctx)` returns step events; `stepsReady(session)` returns boolean | Both are required. The service calls `stepsReady` before polling and reading steps to check whether tailing may start (Codex needs its thread id). The service tails the tool's transcript for tool-call steps (Codex) and flushes steps and resets step state at every turn end, after any `onTurnEnded` ignored check. Hook-driven step events (Claude) do not need this flag. | The tool shows no steps from tailing. |

| `runtimeCompact` | `contextTokens(session)`, `compactCommand()`, `compactReady(session, pane)`, `compactAccepted(session, pane, baseline)`, `compactState(session, pane, baseline)` | Supports runtime compaction; also requires `submitBaseline`. | Runtime compaction is unavailable. |

#### Aside members

An aside turn is a headless one-off run (`machine/lib/aside-turns.js`). With the `aside`
capability a tool also supplies: `asideModel`, a RegExp the requested model must match;
`asideNewId` (true when a fork needs a fresh session id); `asideResult(input, result)` to
turn the child's output into `{ state, reply, conversation_id, limit }` or a failure;
and optionally `asidePrepare(runChild, onSpawn, input)`, `asideMessage(input, prompt, message)` and
`asideProblem(problem, cli)`. `asideArgv(input, context)` receives `context.prompt`, `context.message`, `context.servers` and `context.prepared`. The third `asidePrepare` argument is the turn input; its returned object is available as `context.prepared` in `asideArgv(input, context)`. Manifest flags `asideRequiresFullAccess` and `asideSeedContext` default to false: the former requires Full access, and the latter requests main-thread context for a fresh aside. Both are allowed only with the aside capability. Replies, stderr and failures pass through the tool's `redact`
when it has one.

### How a turn ends

The service must learn when a turn finishes. A machine half provides exactly one of:

- **`hookEvent(raw)`** for tools that run a command at the end of a turn. Return one event
  object, an array of them, or `null` to ignore the payload. Types the service understands
  include `turn-ended` (with `transcript_path`), `turn-failed`, `limit-hit`, `prompt`,
  `step`, `usage-source` and `context`.
- **`turnPoller(cli)`** for tools with no hook. The service calls it (with the service as
  `this`) on a timer. Terminal Kimi sessions read the wire log and post events. Native Kimi sessions use the ACP session ID for transcript lookup and skip the terminal poller. It requires
  `bindTranscript`, `spoolWaiting` and `validTranscript`; hook-driven tools must not export them.

`validate` throws `hookEvent/turnPoller` unless there is exactly one. Two more rules follow:
a half with `hookEvent` requires the manifest's `hook.payload` (`stdin` or `last-arg`), and a
`turnPoller` tool must have no `hook` field at all.

The tool's own config (or a launch
settings file) runs `machine/hook.sh <cli> <session>`. `hook.sh` needs `WHEELCHAIR_SESSION_TOKEN`
(it exits 0 without one) and execs `machine/lib/hook-in.js` with its arguments. `hook-in.js`
loads only the manifest and follows the manifest `hook` field:

| Field | Meaning |
|---|---|
| `hook.payload` | `stdin` reads stdin to the end; `last-arg` takes the last argument and never reads stdin (a Codex-style notify). Required for a hook-driven tool. |
| `hook.structuredStop` | Enables `machine/hook.sh <cli> <session> --structured-stop` as a distinct stdin and local-spool invocation. Defaults to false. |
| `hook.sessionFromEnv` | If true, a missing session argument falls back to `WHEELCHAIR_SESSION_NAME`, and with neither the hook exits 0. Defaults to false. |
| `nativeAcp` | Optional boolean for native ACP sessions. Enables ACP receipt timing, paged handoff deadlines and scoped tool decisions. |
| `hook.timing` | Optional `{ eventField, events }` for hook timing diagnostics: `eventField` names the raw payload field holding the native event label, and `events` maps each instrumented native event label to the array of valid translated event types. |

It then posts through `machine/lib/hook-post.js`, which runs the connector's `hookEvent`. `hook.sh` exits 0 without a token before invoking `hook-in.js`. Without a session it exits 0 when `sessionFromEnv` is true and 1 otherwise. A tool without a manifest or without a `hook` field exits 64. A poller tool has no `hook` field. `hook.sh` keeps its path and
arguments because account folders and tool config files of running sessions point at it, and
it must stay bash 3.2 compatible.

New supported interactive Codex starts and account-switch resumes have a separate
structured Stop invocation on the same executable. Codex receives the declaration and
the exact hook's trust state as launch flags. The bridge reads JSON from stdin, saves
the observation to a private local spool, and exits successfully without waiting for a
request. The machine admits the observation and verifies the originating rollout’s
terminal record before it prepares a completion. Codex retains control of policy and
trust for other hooks. Legacy Codex notify and other connectors use their existing paths.

## Hub half (`hub.js`)

| Member | Signature | When the hub calls it |
|---|---|---|
| `parseChat` | `parseChat(raw, thread, sessionName)` returns chat items | Rendering a session's transcript in a thread. Turns the tool's transcript text into the shared item shape; `connectors/hub-common.js` has the helpers. |
| `createChatState`, `appendChat` | `createChatState()` returns parser state. `appendChat(state, raw, offset, thread, sessionName)` returns the same items as parsing the complete kept prefix. | Optional pair. The hub supplies complete JSONL records and their absolute byte offset after proving the kept transcript range. The adapter retains timestamp, turn and receipt state, and publishes rows that remain stable across later edits to parser state. |
| `fileDeliveryMarker`, `fileDeliveryView`, `redactFileReferences` | `fileDeliveryMarker(correlation)` formats the private reference. `fileDeliveryView(thread, session, sent, queued)` returns scoped parser evidence. `redactFileReferences(correlations)` takes a set of known correlations and returns a function that redacts their references from text. | Optional members supplied together for direct project-lead file sends and verified file handoffs over legacy submit. The hub saves the reference with the exact payload before dispatch. Chat checks that evidence before interpreting control text and redacts known references from public fields. Duplicate rows cannot claim the receipt. |
| `readReport` | `readReport(raw, payload)` returns `{ text, settled }` | Picking reviewer or verifier report text on delivery, and when the hub renders a thread. `settled: false` means the transcript has not caught up with the hook yet (Pi, when the entry named by `payload.entry_id` is absent); the delivery loop retries on its usual schedule and stops on the first settled read. |
| `nativeEcho`, `nativeEchoProvider` (optional) | `turn` or `stream`, optional transcript provider name | Merge visible native input echoes once per occurrence within a session. Turn mode also requires an exact native turn ID. The provider defaults to the manifest provider. This display rule never confirms delivery. |
| `compactReceipt` (optional) | boolean | For native transcripts that clip the middle of long inputs, send the policy before the final receipt. The registered receipt includes its digest. Chat uses the durable sent input if the transcript lost part of the policy. |
| `managedTurnRecovery` (optional) | boolean (`false` when omitted) | Enables hub-side managed-turn recovery enrollment for regular thread leads using this connector. |

Optional manifest `report.useHookText` (default true) says whether the reviewer/verifier delivery loop first takes the
report text from the hook payload; Pi sets it false. The hub never loads `machine.js`; code
the hub needs must be in the manifest or `hub.js`.

## The manifest (`manifest.js`)

A plain object, all values JSON. Regex fields are source strings, with a separate
`<field>Flags` string when flags are needed. A value of `null` means the option does not
apply. `validateManifest` in `contract.js` checks the types and throws `<cli>: <field>`.
"Required" means validation fails without it; "defaulted" means the field may be omitted and
the type is checked only when present. Unless a default is stated below, an omitted field is `undefined`. Readers apply the defaults named in this section; a minimal connector with every optional field omitted still loads the Settings page, routes and assets (`viewer/test/minimal-manifest.test.js`).

### Identity

| Field | Type | Required? |
|---|---|---|
| `cli` | string, the CLI and folder name | required |
| `provider` | string, the stored provider id | required |
| `leadRecoveryFallbackPattern` | anchored model pattern for the connector's usage-limit fallback. Its presence enables protected lead recovery. | optional |
| `label` | string, short name used on pages | required |
| `displayName` | string, full name used in prose | required |
| `shortName` | string, machine-message name when it differs from `displayName` | defaulted: `displayName` |
| `typesRoleMessage` | boolean | required |
| `singleAccount` | boolean | required |
| `readOnlyHelper` | boolean: the machine launches a project-chat `researcher` helper (`project_lead_helper`) in an enforced read-only mode; the hub only places those helpers on connectors with `true` | defaulted: `false` |
| `capabilities` | object with a boolean for every capability name | required |

### Install (`install`)

| Field | Type | Required? |
|---|---|---|
| `install.command` | string, the shell recipe the install job runs | required |
| `install.managedPrefix` | string, home-relative install location used to identify managed executables | optional |
| `install.selfUpdate` | object with non-empty strings `prefix`, the home-relative location used by the tool's own installer, and `command`, the tool's update command. An executable found there counts as managed, and the install job runs `command` instead of the recipe | optional |
| `install.binary` | string, the executable name | required |
| `install.lookup` | `path`, `absolute` or `fallback`: how the install job finds the binary afterwards | required |
| `install.label` | string, the name in the install job's Node-version message | required |
| `install.node` | string, minimum Node version the recipe needs | defaulted: no Node prerequisite |
| `install.versionArgs` | array of strings, or `null` to skip the version check | omitted defaults to `['--version']` |
| `install.fallbackPath` | string, where the installer looks when the CLI is not on PATH | required and non-empty when `install.lookup` is `fallback`; otherwise defaulted: empty string in `install.sh` and `undefined` in the install job |
| `install.pathRank` | number or `null`, order the installer prepends CLI folders to the service PATH | defaulted: `null` ordering (last) |
| `install.sensitivity` | boolean, see the checklist | defaulted (false) |

### Settings page (`settings`)

`settings.modelPattern`, non-empty `settings.modelError`, `settings.weights` (object with finite numeric `unknown`) and `settings.plans` are required. `settings.plans` is an array of `[key, label]` pairs of non-empty strings; it must include `unknown`, and every key must exist in `settings.weights`. Everything else is defaulted: `modelPlaceholder`,
`cliLabel`, `vendor`, `setupUrl`, `signInKind`, `roleInstructionsName` (strings; the latter names tools receiving starting instructions in the prompt caption); `permissionMode`,
`permissionName` (required when `permissionMode` is set),
`accountWarning`, `familyHint`, `accountPolicy` (string or `null`); `permissionChoices`
(array of `[value, label]`); `reportedPlans`, `oldPlanWeights` (objects);
`modelHeadsUp`, `reviewFamily`, `monoModelNames` (booleans); `scoutHelper`, `keyPrompt`
(strings; `keyPrompt` is required and non-empty when `signInKind` is `key`); `modelOptions` (object). `modelPattern` is the browser's own model-name check and
differs from `models.format` and `models.hubPattern` on purpose, so each place keeps rejecting
what it does today. `monoModelNames` controls monospace styling for model selectors; `keyPrompt`
supplies the API-key sign-in hint, input label and placeholder. `scoutHelper` supplies the
tool-specific helper name in scout instructions, followed by the selected model.

`settings.compaction`, when present, specifies `{ mode, defaultLimit, min, max, placeholder, note }` for a token limit. `mode` is `runtime` for a connector with the `runtimeCompact` capability, or `launch` for a launch-time setting. Bounds are positive integers, the default is null or within the bounds, and placeholder and note are non-empty strings.

`settings.modelOptions` says which models the Settings page offers in the model selector for
the tool. It has one of two shapes:

- `{ fixed: [[value, label], ...] }`: a fixed list of string pairs.
- `{ listedKey, listedShape, includePins }`: the choices come from the list the settings
  store holds under `listedKey`; `listedShape` is `strings` (a list of model ids) or
  `objects` (a list of model records); `includePins` (boolean, required) adds the tool's
  `models.pins` models to that list.

A tool with no `modelOptions` gets an empty list from the settings data; the Settings page
then shows only the slot's current model plus the "Not used" and "Other…" entries. Add it
whenever the tool has choices to show.

Custom model pins must satisfy both the provider's `models.format` and the shared pin-file
rule `[a-z0-9][a-z0-9._/:-]*`; widening a provider format does not widen the pin-file syntax.
Worker effort requests must be listed in `models.efforts`; a missing effort below the highest
listed value is refused, as is a value above that highest effort.

Defaults when a field is omitted (as implemented in `viewer/app/settings.js`, `viewer/app/routes.js`
and `viewer/pages/settings.js`): boolean fields are false; `permissionChoices` is `[]` where
used; `models.slotAliases` is `{}`; `models.effortError` is `effort is invalid`; an absent
`reportedPlans` or `oldPlanWeights` table gives the tool no entry in that table; an absent `scoutHelper` means the tool adds no helper clause to scout instructions; `keyPrompt` is required for key sign-in and can fall back to the key-sign-in tool's prompt
(or an empty string if no such tool exists) in other contexts. Other omitted values are `undefined` with no
general fallback.

### Models (`models`)

| Field | Type | Required? |
|---|---|---|
| `models.pins` | object: exactly the five slots `light`, `standard`, `heavy`, `critical` and `lead`, each to `{ model, effort? }`; `sub-lead` follows `lead`; each model must be `none` or match both `models.format` and the shared pin-file rule `[a-z0-9][a-z0-9._/:-]*` | required |
| `models.format` | string regex that `codex/model.sh` validates pins with | required |
| `models.hubPattern` | string regex the hub checks model names with | required |
| `models.efforts` | ordered subset of `low`, `medium`, `high`, `xhigh`, `max`; may be empty (empty means the tool has no effort levels) | required |
| `models.slotAliases` | object, alias to slot (Claude's `haiku`, `sonnet`, `opus`) | defaulted: `{}` (no aliases) |
| `models.effortError` | string, the hub's error text for a bad effort | defaulted: `effort is invalid` |
| `models.familyCommand` | boolean, the tool uses `model.sh family` | defaulted: false in boolean checks |
| `models.bareTierSet` | boolean, the tool takes bare tier commands in `model.sh` | defaulted: false in boolean checks |

### Placement (`placement`)

| Field | Type | Meaning |
|---|---|---|
| `placement.workerRank` | number or `null`, required | Position in the fresh-settings default worker order; `null` leaves the tool out of it. |
| `placement.leadDefault` | boolean, defaulted: false in boolean checks | The tool named first in the fresh lead order. |
| `placement.seenByDefault` | boolean, defaulted: false in boolean checks | Counts as already seen when saved settings have no `worker_order_seen`. |
| `placement.addOnMigration` | boolean, defaulted: false in boolean checks | When false, the migration does not append the tool to a saved worker order. |
| `placement.appendWhenRequested` | boolean, defaulted: false in boolean checks | The balancer appends the tool when a worker explicitly requests it and it is not in the order. |

### Behaviour flags and the rest

| Field | Type | Meaning |
|---|---|---|
| `serverMinVersion` | optional strict `x.y.z` string | Old native versions start without project servers and receive a warning. Floors: Claude 2.1.358, Codex 0.180.0, Antigravity 1.6.4. |
| `stylePreview` | boolean | This tool runs the style preview. At most one manifest; it requires the machine half to export `stylePreviewArgv` as a function, and other halves must not export it. |
| `wrapProjectTools` | boolean | Launch wraps Windows project tools for WSL sessions. |
| `injectProjectKeys` | boolean | Stored project keys are injected into tool-role launches. |
| `joinPaneLines` | boolean | Pane capture joins wrapped lines (`-J`). |
| `report.useHookText`, `stopWhenEnded` | boolean | See above and `restartLoss`. |
| `asideParentField` | string | Required with the `aside` capability; forbidden without it. |
| `asideRequiresFullAccess` | boolean, default false | Requires Full access for aside turns; allowed only with the `aside` capability. |
| `asideSeedContext` | boolean, default false | Seeds fresh asides with main-thread context; allowed only with the `aside` capability. |
| `hook.payload`, `hook.structuredStop`, `hook.sessionFromEnv`, `hook.timing` | see "How a turn ends" | |
| `login.killTarget` | `pane`, `session` or `name` | What the service kills to end a login. |
| `login.isolatedNamedCredentials` | boolean | Whether managed named account folders isolate credentials for that connector; forbidden when `singleAccount` is true. |
| `recoverRank` | number | Match order for the `recover` capability. Required (a number) when `capabilities.recover` is true, because the restart-recovery sort in `machine/lib/service/startup.js` uses it; otherwise optional (a number or `null`). |
| `recoverFallback` | boolean | The tool new adopted panes fall back to. |
| `usage.showWarning`, `usage.probeWhileLive`, `usage.tryEveryMachine`, `usage.defaultProblem` | boolean | How the hub treats usage for the tool. |

## `registry.json` and the browser

`node connectors/export.js` writes `connectors/registry.json` from the manifests
(`{ "tools": [...] }`); `node connectors/export.js --check` exits 1 when it is stale. It is
committed because the readers are not JavaScript and the hub runs `codex/model.sh` without the
login PATH, so a bare `node` call could fail:

- `codex/model.sh` reads the tool list, default pins, model formats and effort levels from it
  (with Python's `json`). `WHEELCHAIR_REGISTRY` points it at another file for tests.
- `install.sh` reads detection, fallback paths, PATH order and the `present` list for
  `install/unseen.py` from it.

Browser pages cannot call the registry, so the hub serves `/wheelchair/assets/tools.js`
(`viewer/server.js`, `toolsAsset`). It sets `window.WHEELCHAIR_TOOLS` to the manifests with
the `install` field removed; the settings, threads and thread pages load it with a `<script>`
tag before their own script.

## Adding a tool

1. Create `connectors/<cli>/` with `manifest.js`, `machine.js` and `hub.js`. Start from the
   closest existing tool. Fill every required manifest field and every required member, and
   declare each capability you provide with its members.
2. Add the folder name to `names` in `connectors/index.js`. The order is only a listing
   order, never placement policy.
3. Fill `install` (recipe, binary, lookup, `versionArgs`, `fallbackPath` and `pathRank` as needed).
4. Fill `settings` (model pattern and placeholder, permission choices, account text, required
   `plans` and `weights`, sign-in kind, setup link). `plans` must include `unknown` and every
   plan key must exist in `weights`. Set a non-empty `modelError`; when setting `permissionMode`,
   also set `permissionName` to the short name used in grouped Settings labels. If the tool has model choices on the Settings page, add
   `settings.modelOptions`. If the tool recovers adopted panes, give it a `recoverRank`; every
   tool needs `install.label`.
5. Fill `models` (pins for exactly light, standard, heavy, critical and lead; sub-lead follows lead). Each default pin effort must be in `models.efforts`, which is an ordered subset of `low`, `medium`, `high`, `xhigh`, `max`. Anchor `models.format`, `models.hubPattern` and `settings.modelPattern` with `^` and `$`. If the tool can list its own
   models, add a discovery function to `codex/model.sh`; that script keeps all per-tool
   model code (Decision 16 of the connector plan) and allowlists those lines in the name-check
   guard as `model-script`.
6. Fill `placement`, deciding where the tool sits in the default worker order and the
   migration and request rules.
7. If the tool has a global instructions file the diagram-sensitivity block should reach, set
   `install.sensitivity: true`, teach `machine/sensitivity/set.sh` about the file, and extend the
   `install/unseen.py` call in the install job. That call passes the Claude and Codex home
   folders by hand (`machine/lib/harness-install.js`). `set.sh`'s disagreement check and
   messages and the install job's "other tool" copy assume at most two such tools, so a third
   means changing both; `validateRegistry` fails when more than two manifests set the flag.
8. Run `node connectors/export.js` and commit the new `registry.json`.
9. Tests: `machine/test/connectors-model-roundtrip-*.test.js` (sharing `machine/test/helpers/model-roundtrip.js`) run the real `codex/model.sh` against every connector and check the shared pin file round trip. `machine/test/connectors-contract.test.js` loads both halves of every registered
   connector and checks the manifests, so a missing member or a wrong type fails by name.
   `machine/test/name-guard.test.js` scans machine source, viewer app and page source, `viewer/server.js`, `install.sh`, and `codex/model.sh` for tool-name dispatch patterns outside `connectors/` (excluding tests). It scans whole files, so a comparison, `case`, call argument, ternary or `||`/`&&` operand, array element, object key (including shorthand) or `connectors.<id>` access is caught even when it spans several lines; comments and non-code text are masked first. Exact quoted IDs are checked at their literal positions, including shell case patterns, tests and for lists, Python membership and JavaScript backticks. The detector is pinned by a table of positive and negative snippets in that test (`detector recognizes name checks across lines`): change the detector only with a snippet in the table. It is a heuristic: escaped ids, computed values, ambiguous regex/division syntax, optional chaining (`adapters?.codex`), a dot on the next line (`adapters\n  .codex`), an id after a nested array element (`[[1], 'kimi']`), a backtick-delimited connector `require` path, shell `kimi )`, and `[[ codex == $cli ]]` can evade it, and unusual syntax can give a false hit. For a hit that is not tool dispatch, add an entry to the `allow` list in that test: `{ file, pattern, tag, reason }`, where `file` is the repository path, `pattern` is a regular expression tested against the hit's source line, `tag` is `not-tool` (also established: `compat`, `legacy`, `model-script`), and `reason` says why. Prefer moving the behaviour into the manifest over allowlisting.
   `machine/test/adapters-loaded.test.js` walks the registry. Add characterization tests
   for the tool's behaviour next to the machine and hub tests that cover the other tools. Run
   the suites listed in the root `AGENTS.md`, including `bash codex/test/run.sh` for
   `model.sh` and `bash install/test/run.sh` for `install.sh`.

Behaviour that no existing member or field explains is not a reason to put a name check
outside `connectors/`: add a capability or optional member, list it in `contract.js`, and
document it here.

Native runner config carries `projectServers` when servers exist and `projectServerNames` for their visible names. Claude's native adapter returns `serverFile`, JSON text with `mcpServers`, or undefined; the runner creates an unnamed file, passes it on fd 3 and Claude receives `/dev/fd/3` as a second `--mcp-config`. Claude allows each server's tools by name and enables resource tools. Codex sends `mcp_servers` in app-server thread start and resume config with per-server approval. Antigravity sends ACP `mcpServers` at session setup and approves a server call only for a loaded name with the matching call and permission checks; it also permits resource operations. Kimi and Pi receive no project servers and use `wc.js tool` for scripts.

Machine adapters may define `terminalAccess(role)` returning `read` when the role's
terminal has only read access. Native adapters may define `native.ownTools(access)`,
returning the provider's own tool names for `full` or `read` access. Both are optional. Claude and Pi offer their adapter's granted file and web tools in native launch arguments; Kimi and Antigravity approve their adapter's granted tools one call at a time by exact name. No grant adds no own tools, and provider command tools are not granted. Providers can still run a tool without asking, as in a terminal.

Connector halves must not require another connector folder. Shared step vocabularies live in `common.js` as `stepVocabularies.claudeStyle` and `stepVocabularies.codexStyle`.

Machine halves must not export `provider`; the manifest is the source of provider identity.

Consultation privacy applies to all five transcript parsers: each can surface raw tool
inputs or outputs. The shared hub helpers recognize the enclosing consultation marker and
result tag before clipping; the Codex parser additionally follows yielded cell and shell
session IDs through polling calls.

Antigravity advertises `usage.splitQuotas` and `usage.pools` on its physical connector. Its machine adapter accepts `split_quotas: 1` for a single probe returning independent pool observations, and exposes `modelCatalog(dir)` for model discovery. A malformed window appears in `invalid_windows`; a pool with a valid sibling stays present, while a pool with malformed recognized windows and no valid window is invalid. Omitted windows have no field. `modelCatalog` invokes `agy-catalog` and returns its known/unknown result, including known empty catalogs. Legacy probes retain their existing shape.

## Native program versions

Each manifest owns `nativeMinVersion`, the minimum supported native program version. `common.js` `nativeProgram` parses a reported semantic version (including an optional leading `v`), returns the version and minimum, and classifies older versions as `too_old` and prereleases or newer major versions as `unsupported`. An unreadable version is unknown, not a definite problem. Native selection owns whether a start is required and which CLIs are allowed.
