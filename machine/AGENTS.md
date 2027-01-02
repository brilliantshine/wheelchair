# `machine/` — per-machine agent session service

Owned by the repo root. The service is the only component that starts, reads, types into,
stops, or writes git for agent sessions. The hub owns thread policy and token minting;
agents own neither tmux nor the machine secret.

| File | Role |
|---|---|
| `service.js` | Service entrypoint, argument parsing, initial state, listener, method installation and exports. Add each new method file to its install list. |
| `lib/service/constants.js` | Shared service constants, limits and paths. |
| `lib/service/values.js` | Small validation, naming, quoting and formatting helpers. |
| `lib/service/files.js` | Create directories and read or atomically write JSON files. |
| `lib/service/http.js` | Read request bodies, send responses and make HTTP requests. |
| `lib/service/run-command.js` | Run commands and prepare Git identity arguments. |
| `lib/service/adapters.js` | Build the shared connector adapters, name the default account and check effort values. |
| `lib/service/repositories.js` | Normalize GitHub origins, prepare pull request bases and link installed packages. |
| `lib/service/plan-files.js` | Read plan files and archived artifacts from Git. |
| `lib/service/submissions.js` | Recognize and record structured and legacy submissions. |
| `lib/service/session-view.js` | Build public session and pane snapshots. |
| `lib/service/start-options.js` | Start options and role prompt composition, including the package coordinator layer. |
| `lib/service/install.js` | Install method classes on the service prototype and reject invalid or duplicate members. |
| `lib/service/state.js` | Locks, saved state including durable archive markers, credentials, request permission and shared lookups. |
| `lib/service/tmux.js` | Panes, liveness including held native names, and raw keys. |
| `lib/service/startup.js` | Load state and recover sessions at startup. |
| `lib/service/cleanup.js` | Remove leftovers from ended sessions and retry deferred cleanup. |
| `lib/service/uploads.js` | Validate and store uploads and attachments, including staged handoff copies. |
| `lib/service/succession.js` | Lead succession: idle candidate starts and the fence, release, activate and abort routes. |
| `lib/service/worktrees.js` | Checkouts and bases; new worktrees link installed node_modules and list links in Git excludes; from_remote_branch uses an exact pushed commit. |
| `lib/service/tool-prep-runs.js` | Prepare tools and manage preparation runs. |
| `lib/service/comparison-launch.js` | Check and record comparison and verifier launches. |
| `lib/service/start.js` | Admit, settle and cancel starts, including unconfirmed lead starts. |
| `lib/service/launch.js` | Build commands and environments and launch sessions. |
| `lib/service/switch.js` | Switch accounts and models and recover protected switches. |
| `lib/service/accounts.js` | Manage sign-in, quotas and model availability. |
| `lib/service/status.js` | Report session status, versions, previews and projects. |
| `lib/service/readiness.js` | Detect readiness, prompts and fatal exits. |
| `lib/service/turn-activity.js` | Observe steps, turns and idle activity. |
| `lib/service/compaction.js` | Watch and recover session compaction. |
| `lib/service/message-start-records.js` | Record whether a sent message started a turn. |
| `lib/service/submit.js` | Staged legacy submission and structured turn completion. |
| `lib/service/submit-records.js` | Submission records and private attempt custody after Stop. |
| `lib/service/follow-updates.js` | Track, submit and stop retained follow-up updates. |
| `lib/service/stop.js` | Stop and restart. |
| `lib/service/archive.js` | Archive sessions, cancel their gated launches, fence and commit archive state, and tear down worktrees. |
| `lib/service/transcripts.js` | Serialized transcript copies and append-proven range reads. |
| `lib/service/spool.js` | Durable spools: deliver events to the hub and relay agent session requests. |
| `lib/service/verifier-stops.js` | Admit and settle verifier report stops and raw stop events. |
| `lib/service/hooks.js` | Handle connector hook events. |
| `lib/service/git.js` | Run Git operations, track busy state and publish committed progress. |
| `lib/service/handoff.js` | Hub handoff actions including claims, branch inspection, kill and running. Owns read-only evidence for a Linear pickup claim and an interrupted export push. |
| `lib/service/update.js` | Check, apply and track service updates. |
| `lib/service/routes.js` | Request dispatch order, agent gate, errors and final 404. |
| `lib/service/routes-machine.js` | Machine, project tools, account and hub service routes. |
| `lib/service/routes-threads.js` | Thread, session and lead input routes. |
| `lib/service/routes-agent.js` | Agent files, cards, tools, and assistant, project lead, package, board, gallery and Linear comment relays. |
| `lib/branches.js` | Lists and creates remote branches and fetches a named base. |
| `lib/thread-branch.js` | The single owner of thread branch format and identity. |
| `lib/branch-rename.js` | Checked rename of every member checkout. |
| `lib/base-switch.js` | Journaled Git half of switching a running thread to another base: replay, conflicts, push, abort and the pending mark. Tests in `test/base-switch.test.js`. |
| `lib/thread-round.js` | Journaled move of a thread’s checkouts to a new round. |
| `lib/archive-confirmed.js` | Confirmed Archive: durable fence, drain for legacy handlers and scoped cleanup admitted before the fence, stop and preserve steps (preserve needs durable stop evidence), cumulative receipt, custody manifest, reopen preflight and exact reopen retirement. Tests live in `test/service.test.js`, `sudo.test.js`, `commands.test.js`, `lead-input.test.js`, `planning-sub-lead.test.js` and `multi-repo-workspace.test.js`. |
| `lib/writer-ledger.js` | Durable ownership of legacy Archive handlers and handoff pushes (`writer-ledger.json`), and the process-table scanner that decides whether a previous run's Git child still writes. |
| `lib/comparison-report.js`, `lib/comparison-custody.js` | Normalize worker and verifier evidence, retain captures privately, journal ordered checkpoint and independent delivery receipts. |
| `lib/comparison-authority.js`, `lib/comparison-worker-results.js`, `lib/comparison-service.js` | Trusted session and cohort authority, worker result identity and checkpoint proof, and authenticated intake, preparation, status and checkpoint policy. |
| `lib/comparison-runtime.js`, `lib/comparison-cleanup.js` | Machine-authenticated comparison HTTP and relay adapters, scoped capture sources, and restart-safe deferred worker retirement. |
| `lib/verifier-report-lookup.js`, `lib/verifier-recovery-custody.js`, `lib/verifier-replacement.js`, `lib/verifier-launch-gate.js` | Durable original verifier Stop reservation and private lookup, historical source custody, and the replacement launch fence shared by terminal and native runners. |
| `lib/upload-source.js`, `lib/upload-scope.js` | Shared opened-source and protected-identity checks, and capture scope for ordinary and comparison uploads. `lib/service/uploads.js` resolves thread uploads and journals staged, restart-safe handoff copies under the upload and archive locks. |
| `test/comparison-{authority,custody,exact-entrypoint,fallback,launch,runtime,service,worker-cleanup,worker-results}.test.js`, `test/upload-{scope,source,source-integration}.test.js` | Focused comparison authority, custody, launch, provider fallback, HTTP, cleanup, exact mockup read and upload guard fixtures. |
| `update-runner.js` | Detached self-update runner and shared Git safety checks; records update results and scrubs tokens from logs. |
| `test/update.test.js` | Update endpoints and detached runner tests against isolated repositories. |
| `../connectors/` (see its [README](../connectors/README.md)) | Every tool's commands, login folders, hook translation and usage parsing live in `connectors/<cli>/machine.js`; the service loads them through `connectors/index.js`. |
| `hook.sh`, `lib/hook-in.js`, `lib/hook-post.js` | CLI hook bridge. `hook-in.js` follows the manifest to route legacy events through `hook-post.js` or save a structured Stop observation to local intake. |
| `statusline.sh`, `lib/statusline.js` | Claude status display and throttled usage delivery. |
| `lib/harness-recipes.js`, `lib/harness-install.js` | Harness install recipes and detached jobs, persisted state, setup and validation. |
| `test/harness-install.test.js` | Harness install job and route coverage. |
| `sensitivity/` ([router](sensitivity/AGENTS.md)) | The diagram-sensitivity dial's block writer, run by the service's `/v1/diagram-sensitivity` routes, `lib/harness-install.js` and `install.sh`; has its own suite, `bash machine/sensitivity/test/run.sh`. |
| `lib/projects.js` | Project discovery, duplicate checks, browsing, cloning and initialization. |
| `lib/multi-repo.js` | Multi-repo validation, discovery, workspace helpers and changed-repo inspection. |
| `lib/plan-revision.js` | Reads the committed primary PLAN.md status and revision from the same Git commit for approval checks. |
| `test/projects-setup.test.js` | Project setup and discovery tests. |
| `lib/project-lead.js` | Project lead clone creation and serialized refresh from the project repository. |
| `lib/try.js` | Folder-local Try records, checks, Git switches and metadata-only status. |
| `test/try.test.js` | Try endpoint, record, switching and status tests against isolated repositories. |
| `lib/personal-tools.js` | Reads and filters personal tool-server entries for native sessions. |
| `lib/native/tool-client.js` | MCP stdio server and Pi extension client. Per-launch permissions cover the current handoff, optional history and list, and optional messaging. |
| `native-control.js`, `native-inventory.js` | Local inspection, Linux Codex terminal takeover, explicit return and read-only checks of process drain, hub session and completion holds, unresolved delivery, saved stop evidence and live fleet compatibility. |
| `lib/native/report.js` | Private final reports for reviewers, verifiers and researchers, verified against the launch and completed turn on replay. |
| `lib/native/context.js` | Private per-attempt initialization and restart files, tail-marker acknowledgment and cleanup. |
| `lib/native/special.js` | Assistant and project lead tool schemas, fixed endpoint mapping, read operations and scoped Linear comment requests. |
| `lib/native/reply-due.js` | In-memory per-turn reply reminders and text matching for native agent tools. |
| `lib/native/tools.js` | Native tool profiles and launch descriptions, including loaded server names, long Antigravity scripts, shell grants, image reading, role-scoped calls and results. Uses fixed machine agent routes, bounds output and deduplicates effects within a turn. |
| `lib/native/card-result.js` | Shapes project lead card tool results from server answers without claiming unconfirmed or queued closes. |
| `lib/native/edit.js` | Authenticates a live sandbox worker and its builder, checks a clean branch and base, and commits a single named file before report acceptance. |
| `lib/native/shell.js` | Authorizes every shell command against the saved and current grant, session, group, build and checkout bindings; returns verifier and drafter pins and HEADs. Runs Bash jobs, waits and cancellation per turn. |
| `lib/native/check.js` | Validates the pinned checkouts, exports one Git revision per repository into a disposable Linux Bubblewrap environment, and bounds command lifetime and output. |
| `lib/native/snapshot.js` | Pins and reads committed files for drafters, reviewers, researchers, mappers and designers without shell access. Checks the selected repository, checkout, revision and alias. |
| `lib/native/documents.js` | Pins per-thread plan assignments and checks lead, builder, mapper and designer scope, checkout and revision before writing one document. |
| `lib/native/integration.js` | Checks accepted worker revisions and build checkout identity before native report reads, merge or cleanup. |
| `lib/native/build.js` | Recovers role receipts for ordinary and approved launches. Binds approved builds to their runner and verifies live comparison authority. Reads the original verifier turn and its settled report for recovery. |
| `lib/native/selection.js` | Installed machine.json enrollment and startup validation; owns commandAccess grants and groupBinding for admission, command authorization and workspace identity on restart. |
| `lib/native/lifecycle.js` | Native restart inspection, retirement and idle checks for lead succession. |
| `lib/native/lead.js` | Scratch lead and child launch, native tool eligibility, prepared server environment and instructions, provider role input, authenticated inputs, one-time command decisions, interruptions and delivery of native completions through the machine event spool. |
| `lib/native/owners.js`, `lib/native/runner.js` | Private launch ownership and detached CLI process, socket controls, provider activity timestamps, replay cursor, archive fencing and exit evidence. Both use the launch startup limit; the runner holds server settings in memory and passes Claude an unnamed file on fd 3. |
| `lib/native/protocol.js`, `lib/native/journal.js` | Native control and event state, durable reservations, receipts and ordered replay. `test/native-runner.test.js` exercises them with a fake CLI. |
| `lib/aside-turns.js` | Durable headless aside turns, CLI spawning, parsing and restart recovery. |
| `lib/sudo.js` | Durable sudo request registration, polling, outcome delivery and cancellation. |
| `lib/commands.js` | Run a command card: hub-started user commands in their own process group, durable tracking, restart cleanup and outcome delivery. Owns `signalGroup`, which native runners and shell jobs also use. |
| `lib/win.js` | Windows bridge lifecycle, session routing, readying, merge readiness and copy retirement gates for Unity and Godot, final sync and native checkout ownership, Windows tool tracking across restarts using `service.heldNativeNames()` alongside tmux liveness, cached bridge health (background probe), and the per-session ready file (`win-ready/<session>`) the Windows tool go-between polls. |
| `lib/win-env.js` | WSL detection (kernel, enabled interop), Windows paths, interop and PowerShell environment, the health probe. |
| `lib/win-disk.js` | `win info` disk report: cached background copy-size walks, Git object size, conflict ref count, Windows free space and warnings. |
| `lib/win-prompt.js` | Pure builder for the bridge-broken, MCP for Unity and Godot AI lines added to a tool-role session's prompt file. |
| `lib/uvx-prep.js` | Shared Windows `uvx.exe` lookup and background fetch preparation for MCP for Unity and Godot AI, used by `POST /v1/project-tools/unity-prep` and `POST /v1/project-tools/builtin-prep`. |
| `lib/win-sync.js` | Windows worktree copies and Git reconciliation. |
| `lib/win-mark.js` | The "Runs on Windows" eligibility rule for localhost HTTP tools and the textual URL rewrite to a private port. |
| `lib/win-forward.js` | Forwards for Windows localhost tools: private Linux ports, `win/forwards.json` record and restore, one relay per connection, status checks. |
| `lib/win-relay.ps1` | The Windows relay a forward runs per connection (`connect`) or per status check (`check`): dials the tool port, refuses ports that lead back to Linux, then pipes bytes. |
| `lib/win-args.js` | Windows bridge argument validation. |
| `lib/win-engines.js` | Engine selection, editor launch details and gate selection for Unity and Godot. |
| `lib/win-godot.js` | Godot project and editor discovery, process identity, normal quit and saved location. |
| `lib/godot-guard.js` | Guards Godot AI calls that lack a session or can affect other editors or quit without saving. |
| `lib/win-unity.js` | Unity process discovery, identity, normal quit and project editor resolution. |
| `lib/win-apps.js` | Windows app tracking for the bridge: PowerShell wrapper in a named Job Object, run/start/status/stop, window listing and screenshots, `apps.json`, restart cleanup and sweep. |
| `lib/win-tool-wrap.js` | Pure builder of the per-session `replaceEntries` map that launches WSL tool roles' Windows stdio MCP entries through the go-between, and the tool-list cache key. |
| `lib/win-tool-proxy.js` | The Windows tool go-between: stands in for a Windows stdio MCP server until the copy's ready file says `ready`, then starts the real tool, hands off and keeps its last tool list in `win-tool-lists/`. |
| `test/windows-live.sh`, `test/windows-live.js`, `test/windows-live-scenarios.js` | Live Windows bridge check through the real service on a WSL machine. `WHEELCHAIR_UNITY_ONLY` picks reusable-editor scenarios (`slow-startup`, `shared`, `restart`, `clean-quit`, `dirty-quit`, `cancel`, `worker-merge`, or `all`) on disposable projects; the default `classic` has an optional Unity part (`WHEELCHAIR_UNITY`, fixture `test/fixtures/unity-min/`) that also checks the MCP for Unity stdio server when Windows has `uvx.exe`; exit 77 when not WSL or Unity is skipped. `WHEELCHAIR_GODOT_ONLY` picks `open-reuse`, `two-copies`, `clean-quit`, `dirty-quit`, `guard`, `worker-merge` or `game-running`; `WHEELCHAIR_GODOT` names the editor and `WHEELCHAIR_GODOT_ADDON` the unzipped add-on. Without the add-on the tool part is skipped; without Godot it exits 77. |
| `lib/screen.js` | Per-session invisible X screens for `POST /v1/agent/screen`: Xvfb with a per-screen cookie, app launch (sandboxed for Codex), screenshots, validated xdotool input, one systemd user slice per screen for teardown, the 60 s sweep and startup cleanup. `test/screen-live.sh` drives it against real Xvfb. |
| `lib/screen-input.js` | X-tool layer for screens: window listing, screenshots, pointer, typing, key deadlines and releases, auto-focus. |
| `lib/screen-args.js` | Pure validation of `wc.js screen` arguments (fixed key list, limits) and `xwininfo` output parsing. |
| `lib/agy-sign-in.js` | Durable nonsecret Antigravity sign-in generation and login challenge evidence. |
| `lib/usage-probe.js` | Asynchronous, timed CLI usage probe runner. |
| `lib/tool-preparation.js` | Shared terminal and native tool preparation, shared-copy pin, key selection, recording and Windows readiness. |
| `lib/folder-tools.js` | Discovers and validates folder tools and builds MCP entries. |
| `lib/tool-run.js` | Runs script tools and manages their process groups. |
| `lib/mcp-stdio.js` | Standalone stdio MCP server and handshake helper. |
| `lib/tool-bridge.js` | Exposes script tools through MCP. |
| `lib/private-secret.js` | Machine UID socket client, Proposal v1 and `private_secret` card validation, and `/v1/private-secret` allowlisted hub relay. |
| `lib/private-tool-bridge.js` | Exposes fixed `list` and `call` private tools through MCP (`wheelchair-private-tools`). |
| `lib/tool-launch.js` | Launches a folder tool MCP server. |
| `lib/server-relay.js` | Relays a keyed folder tool server's stdin, stdout and stderr, holding back key-bearing output. |
| `lib/server-lines.js` | Checks one line of keyed server output for keys and decides to pass, replace or hold it back. |
| `lib/shared-tools.js` | Refreshes, pins and cleans shared tool copies. |
| `templates/tools/` | Script and server tool templates. |
| `lib/project-mcp.js` | Reads project MCP servers (including the `wheelchair.windows` marks), owns TOOL_ROLES for keyed scripts, and exposes shared document and entry validation. |
| `lib/builtin-tools.js` | Built-in wheelchair tools catalog and `POST /v1/project-tools/builtin-prep` dispatch. |
| `lib/project-tools.js` | Reads and saves project tools, returns `builtin_tools`, and manages stored keys through GitHub PRs. |
| `lib/project-keys.js` | Shared project key references, identity, storage and launch selection. |
| `lib/shared-keys.js` | Machine-local shared key storage. |
| `lib/shared-keys-page.js` | Shared key listing, validation and changes. |
| `lib/report-logs.js`, `test/report-logs.test.js` | Bounded report log readers and saved-key filtering for `POST /v1/report-logs`. |
| `lib/key-redact.js` | Redacts tool key values from output. |
| `lib/key-spell.js` | Finds escaped tool key spellings and cut-edge fragments within a shared work budget. |
| `lib/env-launch.js` | Session key launcher: reads and deletes the mode-600 JSON env file, then execs the CLI; never prints values. |
| `lib/project-programs.js` | Synchronous check that each project stdio server's program exists, for the thread's project-tools lines. |
| `lib/tmp-cleanup.js` | Isolates session temp directories and safely sweeps dead sessions and stale leftovers. |
| `lib/limits.js` | Pure exhausted-window reset calculation. |
| `lib/activity.js` | Process-local pane and transcript observation for idle verdicts and roster activity and progress timestamps; Wheelchair input and redraws do not count as activity. |
| `test/runtime-stability.test.js` | Idle write suppression, archive retries, missing workers, transcript offsets, Stop size and timer overlap. |
| `test/idle-backstop.test.js` | Idle backstop activity and event spool fixtures. |
| `lib/message-start.js`, `test/message-start.test.js` | Durable ordinary-message watch, paste evidence, verdict and acknowledgement state; authenticated service route and transport integration coverage. |
| `lib/own-paste.js`, `test/own-paste.test.js` | Shared own-paste Enter authority and typing-continuity rule (`settled`, `pasteLanded`, `continuity`, `contradicts`, `mayEnter`, `normalize`) used by `message-start.js`, `lead-input.js`, and legacy `runSubmit`. |
| `lib/managed-turns.js` | Managed-turn guard and baseline preparation in the shared legacy submission window, exact settlement, recovery, hook correlation and suppression, and metadata-only diagnostics. |
| `lib/lead-input.js` | Durable lead-input enrollment, receipt persistence and finalization, safe paste/Enter and buffered draft retry, private consultation admission, stop/loss settlement, and atomic completion preparation/replay. |
| `lib/terminal-typing.js` | Manual terminal ownership, per-pane generation and expiry fencing, pinned tmux pane targeting, bounded literal/key batches, and scoped action dispatch under the shared mutation locks. The focused lead-terminal tests exercise literal bytes on a detached, unique tmux socket. |
| `lib/lead-terminal.js` | Guarded terminal controller for enrolled lead sessions: prompt epoch observation and durable open/clear replay, scoped permission-response and runtime-interrupt validation, owned-draft and Claude recall protection, and compaction approval gating. |
| `lib/structured-turns.js` | Private structured Stop intake, deferred provider verification, durable completion preparation, and receipt acknowledgement. |
| `lib/planning.js` | Planning drafts: input admission for `POST /v1/planning-input`, start identity, the drafter's agent-route limit, and the disposable checkout's durable record (`<stateDir>/planning/`) and removal. `test/planning-sub-lead.test.js` runs the real service over HTTP against real git. |
| `lib/build-progress.js` | Reads the committed Implementation Tasks table for the build progress card. |
| `lib/internal-agent-files.js` | Bounded child log discovery and tailing for connector-provided sources, with private cursors and tracking-loss evidence. |
| `hook.sh` | CLI hook entry point that hands payloads to `lib/hook-in.js` according to the tool's manifest. |
| `lib/hook-post.js` | Dependency-free HTTP/spool helper used by `lib/hook-in.js`. |
| `lib/hook-timing.js` | Shared `hook_timing` allowlist/sanitizer, Linux detached `logger` breadcrumb emitter, and bounded deferred async trace logger used by `machine` and `viewer`. |
| `API.md` | The hub-to-machine and agent-to-machine route contract. |
| `lib/mcp-http.js`, `lib/http-tool-proxy.js` | HTTP MCP transport and keyed folder-tool proxy. |
| `test/` | Isolated fakes and service tests; never uses live tmux or service state. The focused lead-terminal regression uses real tmux on a detached, unique socket. `test/folder-tools-codex-sandbox.test.js` runs against real Codex when installed, using isolated `run-dir.js` directories outside `/tmp`; otherwise it skips. `fixtures/agy/` holds live captures from `agy` 1.5.9. `fixtures/win/wslpath-standin.js` puts a pass-through `wslpath` on PATH when the real one is missing (plain Linux). |

Test temp folders come from `test-support/run-dir.js` (`makeTemp`/`makeTempSync`), which removes them when the test process ends; never allocate from `os.tmpdir()` directly in a test.

## Shared fields

The constructor in `service.js` creates initial state. Bare file names below are in `lib/service/`; `lib/` means `machine/lib/`.

| Fields | Owner | Other writers |
|---|---|---|
| retiredRestarts, durableRetiredRestarts | `state.js` | startup, start, stop, comparison-launch, `lib/native/lifecycle.js:21` |
| archivingThreads, archivedThreads, closingThreads | `archive.js` | startup, handoff, `lib/archive-confirmed.js:72,617,704`, `lib/commands.js:132` |
| cancelledStarts | `start.js` | stop, handoff, `lib/native/lifecycle.js:18`, `lib/archive-confirmed.js:442` |
| startingBranches, startingWorktrees | `worktrees.js` | start |
| submitting, pendingPastes, pendingPasteMeta, legacySubmitClaims | `submit.js` | submit-records; `lib/lead-input.js:1239,1554` for submitting |
| idleSince | `readiness.js` | hooks, submit, submit-records, tmux, message-start-records, verifier-stops, `lib/managed-turns.js:239-301`, `lib/lead-input.js:1240`, `lib/structured-turns.js:155` |
| copyHashes | `transcripts.js` | readiness, stop |
| successionAttempts | `succession.js` | startup |
| config | `startup.js` | `routes-machine.js` (agent transport), `listen` in `machine/service.js` (bound port) |

`sessions` has no single owner: records change through local aliases in most files, including `lib/lead-input.js` and `lib/native/lead.js`. `state.js` owns its locks and saving only.

## Boundaries

- Never put the machine secret in an agent environment. Session tokens authorize only their
  own local agent calls.
- Never accept a hub secret on an agent route, or a session token on a hub route.
- A session name must start `wc-`; unmanaged tmux sessions are observable but never typed
  into or stopped here.
- A recovered session (rebuilt from a live `wc-*` tmux session) has no token and never authorizes an agent route.
- Git subprocesses use the authenticated session's recorded worktree, never a caller path.

`lib/steps.js` classifies Claude and Codex tool calls into compact activity labels and timing keys. `connectors/codex/steps.js` (the Codex connector's `readSteps`) parses Codex rollout steps and context; the service tails bound live sessions and flushes them at turn end. Claude tool hooks emit step start/end events; its statusline emits context and rate-limit events on independent throttles.

Native start availability and allowed CLIs belong to `lib/native/selection.js`; `lib/service/start.js` settles unconfirmed lead starts through `settleStart`. Agent refusal results and sanitized reasons belong to `lib/native/tools.js`; Kimi report steering is in `connectors/native-acp.js`.
