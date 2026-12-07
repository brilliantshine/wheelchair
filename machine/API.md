# Machine service API

The hub calls every `/v1/*` route with `X-Wheelchair-Machine-Secret`, whose value is the
contents of `machine.json`'s `secret_file`. Agents call only `/v1/agent/*`, with
`X-Wheelchair-Session-Token`; a token is valid only for a session the service started.
The secret is never inherited by a tmux session.

| Route | Caller | Meaning |
|---|---|---|
| `POST /v1/sessions` | hub | Start a session. Body contains `role`, `cli`, `thread_id`, `token`, and either `worktree` or a project/worktree description. With `assistant: true`, no project is required: the folder is `<stateDir>/assistant`, created if missing, with no git worktree or branch; any `worktree` must resolve to that folder. `prompt_role: "assistant"` requires `role: "lead"` and `assistant: true` and substitutes the assistant role rules for lead rules without realism. Optional `model`, `brief`, `attempt_id`, `restart_attempt` (lead replacements only, fenced against durable retirement), and `name` are retained. Optional `account: {id, dir}` selects a login folder; omitted means the default account, with `dir: null`. Non-default directories must be `~/.wheelchair/accounts/<id>` and are seeded on first use. Session records and responses include the account id, `cli`, `model`, and `restart_attempt` when set. Four more optional fields are checked before anything is created, and a bad value is `400`: `permission_mode` (`auto`, the default, or `bypass`; Claude gets `--permission-mode auto` or `--permission-mode bypassPermissions`, Codex ignores it, Antigravity ignores it and always gets `--dangerously-skip-permissions` (Auto mode's terminal sandbox cannot reach `card.js`, `wc.js` or the machine service), and the session records it so readiness knows which status line to wait for; a bypass session's settings file sets `skipDangerousModePermissionPrompt`, and a "Bypass Permissions mode" confirmation that still appears is answered Down then Enter), `codex_mode` (`sandboxed`, the default, or `unrestricted`; Codex only, ignored for Claude and Antigravity: sandboxed starts `codex -s workspace-write -a never -c sandbox_workspace_write.network_access=true`, unrestricted starts `codex --dangerously-bypass-approvals-and-sandbox`, and a reviewer or researcher gets `-s read-only -a never` under either), `effort` (`low`, `medium`, `high`, `xhigh` or `max`; Claude and Antigravity get `--effort <value>` and Codex gets `-c model_reasoning_effort=<value>`; GPT values are `low`, `medium`, `high`, `xhigh` and are validated by the hub; Antigravity’s model and effort are fixed up at launch by `codex/model.sh agy-launch`), and `role_layers` (text). The starting instructions are composed once and written to `<stateDir>/prompts/<name>.md` before worktree creation; prompt files are retained. The file begins with `Role: <role>`, then the applicable header, inlined role and card files, and trimmed `role_layers`. A `role_prompt` replaces everything after the Role line and ignores layers, except for `prompt_role: "assistant"`, which always uses the assistant rules. Claude receives the file via `--append-system-prompt-file` and a `--disallowedTools` list: Artifact, Workflow, ScheduleWakeup, SendFeedback, ShareOnboardingGuide, ReportFindings, ListAgents, ArtifactComments, ArtifactData, CronCreate, CronDelete, CronList, RemoteTrigger, PushNotification, PublishPlugin, DesignSync, EnterWorktree, ExitWorktree, EnterPlanMode, ExitPlanMode, AskUserQuestion, EndConversation. Codex and Antigravity receive a first `[wc:role]` message pointing to the prompt file. After each successful start, a best-effort append to `<stateDir>/session-ledger.jsonl` records `at`, `name`, `role`, `provider`, `model`, `account_dir`, `cli_session_id`, and `thread_id`; the ledger is append-only. New worktrees discover `origin`'s default branch after fetch (with `remote show` then `main` fallbacks), and return it as `default_branch`. A replacement worker carrying both `worktree` and `branch` starts there only when that directory exists and is already on that branch, and no other worker is still in tmux there or starting there (`409`; a tmux failure counts as in use). That last check applies to any worker start that names a `worktree`, with or without `branch`. A tools-getting start (lead, sub-lead, worker, verifier, researcher) also answers with `project_tools: { boot, seq, file, programs, clis }`, the thread's whole project-tools state (skip and missing-program lines, each `{names, text}`), kept in `<stateDir>/project-tools/<thread_id>.json`; a retried start returns the same snapshot. Codex project overrides appear in the stored `command` as `mcp_servers.project_<name>.<key>=<redacted>`; Antigravity tool sessions get a private plugin dir under `<stateDir>/agy-tools/` passed with `--add-dir`, removed once the session is neither starting nor in tmux. |
| `POST /v1/sessions/:name/switch` | hub | Switch a running Claude or Codex session. Body: `{switch_id, account: {id, dir}, model, project, project_dir, effort?, protected?, from?, source_generation?}`; For a recorded assistant session, `assistant: true` may replace `project` and `project_dir`; `switch_id` is 1–64 letters, digits, underscores or hyphens, and account follows the start rules. `effort` is an optional effort string or `null`. Protected switches (`protected: true`) require `from` and integer `source_generation >= 1`, make `model` and `effort` optional (resolved from the session's recorded model/effort/source_effort), persist the request and source snapshot, and return `409` with `busy` if the session is not idle or has a pending/running submit. Returns `202 {accepted: true, switch_id, state}` with state `running`, `done`, or `failed`; a repeated id returns its existing state (and for terminal protected switches, also includes `pane_generation`, `model`, `effort`, `project_tools` on `done` or `error` on `failed`). Returns 400 for an invalid body or unsupported CLI, 404 for an unknown session, and 409 if tmux is not running, the source is stale, or another switch is underway. Completion emits `{type: "ready", session, thread_id, switch_id, pane_generation, model, effort}`. A failure before respawn restores the session and emits `{type: "switch-failed", session, thread_id, switch_id, error}`. A failed or timed-out resume ends the session. |
| `GET /v1/sessions/:name/switch/:id` | hub | Return `{switch_id, state}` for a recorded switch (`running`, `done`, or `failed`), or 404 for an unknown session or switch id. `done` includes `pane_generation`, `model`, `effort`, and `project_tools`; `failed` includes `error`. |
| `GET /v1/sessions` | hub | Managed sessions (`managed: true`) include `codex_thread_id` (null when unknown), `agy_conversation_id` when known, and `running` (whether its tmux session exists), plus every other tmux session as read-only `{ name, managed: false, running: true }`. `project_tools`, `managed_turn`, and private submit records are never included (here or in `/v1/status`). A live `wc-*` session missing from `sessions.json` is re-adopted at start with `recovered: true` and no token. When tmux cannot be asked (a failure other than "no server running"), managed sessions carry no `running` field and no unmanaged sessions are listed: unknown, not ended. |
| `POST /v1/uploads?thread_id=<id>&name=<filename>` | hub | Streams a raw file up to 25 MiB into the writable lead thread’s uploads directory; returns `201 {path}`. Refuses a closed or unwritable thread with 409, and an oversized file with 413. `&vouched=1` (always sent by the hub, which has already checked the thread is open with a live lead) admits the thread even with no lead session here yet, as when its lead is waiting for room or starting. A thread whose archive this service finished (uploads removed) is refused either way; one whose archive was cut short by a rebase or a failed removal is not. |
| `GET /v1/uploads/<thread-id>/<file>` | hub | Streams a stored file from uploads, or from kept files if absent there; refuses symlinks. Uses image MIME types for PNG, JPEG, GIF and WebP; other files are octet-stream attachments. Sends `X-Content-Type-Options: nosniff`. |
| `POST /v1/commands/cancel` | hub | `{id, thread_id}`; returns `200 {state: 'running', cancelling: true}` when cancellation is acknowledged, or `200` with the recorded terminal state for idempotent reconciliation. Invalid body returns `400`; `409` reports `command belongs to another thread`, `this command is already finishing`, or `unknown command request`. |
| `POST /v1/archive` | hub | `{ "thread_id": "…", "keep": [names], "aside_turn_ids": [ids] }` (`keep` and `aside_turn_ids` optional); refuses with 409 before mutating anything if a command is still running in the thread, then stops requested aside turns before touching sessions or worktrees, preserves requested valid regular uploads in `kept/<thread_id>/` before removal, stops the thread's sessions, locally commits or retains its service-created worktrees as appropriate, removes clean worktrees, and forgets its sessions. A session whose worktree is retained stays as a non-running `archived_pending` record so a later archive can remove it after the problem is resolved. Returns `200 { "stopped": [names], "committed": [{ "worktree", "commit" }], "removed": [paths], "kept": [{ "worktree", "reason" }], "kept_uploads": [names], "uploads_removed": true|false|null, "aside_turns_stopped"?: [ids], "uploads_error"?: "…" }`. `aside_turns_stopped` is included when at least one requested aside turn was stopped. `kept_uploads` includes requested files already kept on a retry. Preservation failures leave uploads in place and use the removal error response. Uploads are removed unless a rebase is in progress (null); false and the error indicate removal failed. If a fatal stop is still unconfirmed, the response has `pending: true` and `pending_sessions: [names]` (plus `aside_turns_stopped` when any were stopped) and omits `kept_uploads` and `uploads_removed`; uploads, session records and worktrees remain for an archive retry. |
| `POST /v1/plan-files` | hub | `{thread_id, project, default_branch, slug?, action, file?}` reads committed `wc/<thread_id>` plan documents. `discover` returns `{slug}` from newly added plan directories relative to the merge base; `list` returns `{files,status}` for MAP.md, IDEA.md and PLAN.md up to 2 MiB; `read` returns `{content}` for one of those files. Invalid input is 400; missing refs, files and oversized reads are 404. |
| `POST /v1/try` | hub | Checkout trial actions; see [Try actions](#try-actions). |
| `POST /v1/handoff` | hub | Handoff git, ownership and session operations; see [Handoff actions](#handoff-actions). |
| `DELETE /v1/sessions/:name` | hub | Stop a managed session. A confirmed fatal stop replies `200 { ok: true, end_reason }`. |
| `POST /v1/sessions/:name/restart` | hub | Live-restart lifecycle for an exact lead session (`name`, `role: "lead"`, `thread_id`, and `restart_attempt` when applicable). Body: `{ action: "stop"\|"inspect"\|"retire", thread_id, restart_attempt? }`; `restart_attempt` is forbidden for `stop` and required for `inspect`/`retire`. `inspect` is read-only; `retire` fences launches immediately in memory and durably persists the marker before confirming `retired` (and `inspect` reports `unknown` rather than `retired` while persistence is pending or unconfirmed). Replies `200 { state: "running"\|"starting"\|"stopped"\|"absent"\|"unknown"\|"retired", session? }`; a confirmed running replacement includes public start receipt fields (`restart_attempt`, `account`, `model`, `cli`). Unconfirmed `stop`/`retire` keeps pending paste/submit state and reports `starting`/`running`/`unknown`; mismatched identity or unmanaged target returns `409` without killing. |
| `GET /v1/sessions/:name/pane` | hub | Current pane text, with its color escape codes. `?history=<n>` (0–2000) adds the last n lines of scrollback (`capture-pane -S -<n>`); anything else is 400. Captures the session's own pane exactly (`=<name>:`; 409 when it is gone) and redacts `sk-or-…` keys for every CLI. |
| `POST /v1/sessions/:name/compact` | hub | Starts runtime compaction for a live, ready, idle capable session. Returns `200 {ok:true}`, `409` if unavailable or not idle, and `503` if the command was not accepted. Completion is emitted as `compact-ended` with `ok`, `context_tokens`, and an error on failure. Submissions are held while compaction or cancellation is active; keys are allowed during cancellation. |
| `POST /v1/sessions/:name/submit` | hub | `{ "text": "…", "submit_id": "…", "mid_turn": true }`; `submit_id` and boolean `mid_turn` are optional. Bracketed paste followed by Enter; responses include `turn_end_seq` when `mid_turn` is true, and `submission: {id, state}` for protected Codex leads (persisted across restarts). A response also carries `submit_evidence: {id, kind: "transcript"}`, with `id` equal to the request's `submit_id`, only when the connector finds this exact text recorded as input after the pre-paste baseline (Antigravity's bound transcript today). `ok` alone proves nothing about the input, and an absent field is not a delivery failure. A duplicate repeats the field only for the same id and text while the service still holds the receipt; a restart drops it, and a `restart_context` duplicate omits it. It invalidates active managed-turn inference. For `restart_context: true`, `submit_id` is required. The restart receipt persists `turn_start_seq` and includes `turn_end_seq` once an accepted forwarded terminal event closes that turn. |
| `GET /v1/sessions/:name/submit/:id` | hub | Return `{submission: {id, state}}` where `state` is `pending` (unaccepted intent without proven consumption), `running`, `done`, or `aborted` (checking connector `submissionOutcome` for consumption while still non-terminal). Legacy panes can report rollout aborts without a hook. A consumed submission on a structured pane continues to report `running` until the matching completion is acknowledged. The route returns `404` for an unknown session or submission id. |
| `POST /v1/managed-turns/:name/submit` | hub | `{ "text": "…", "submit_id": "…", "guard"?: { "generation": "…", "delivery_id": "…" } }`. Dedicated submit for eligible regular Codex project thread leads, with a guarded `Continue.` exception for structured panes whose verified ordinary limit interrupted the turn (returns `501 { error: "managed turns unsupported" }` otherwise; `400` for invalid body, `409` if unready, compacting or ended). Under session serialization, a same-session duplicate `submit_id` returns `{ ok: true, duplicate: true, turn_end_seq?, generation? }` before checking `guard` and never pastes again. When `guard` is present, checks durable prepared recovery state and `managedTurnPreSubmitCheck`, refusing temporary obstacles (`409 { error: "managed turn guard temporarily blocked" }`) without invalidating the guard, or supersession (`409 { error: "managed turn guard superseded" }`) while invalidating managed state; never falls back to legacy submit on guard rejection. An otherwise ineligible structured pane can send the prepared guarded `Continue.` without enrolling a scanner generation. An enrolled submit captures the bound rollout baseline and keyed text digest (`managedTurnBaseline`) before pasting. If no baseline is available (and no `guard`), invalidates prior managed state and submits normally without `generation`. Otherwise enrolls a new `generation`, pastes with Enter, persists `managed_turn`, and returns `{ ok: true, turn_end_seq?, generation }`. Protected leads also return the ordinary `submission` receipt. |
| `POST /v1/managed-turns/:name/recover` | hub | `{ "generation": "…" }` (`400` if invalid). Locally checks whether an active enrolled turn matching `generation` has completed: advances bounded incremental rollout scanning (`managedTurnScan`) for a uniquely matched `task_started`, digest-matched `UserMessage`, and a terminal row, plus an idle ready empty-composer pane through `idleTurnGraceMs` (20 s default). Legacy recovery requires `task_complete` with no superseding start or abort. Structured recovery can settle a matching abort only when the verifier finds ordinary exhaustion. Returns `{ completion: null }` when ineligible, mismatched, pending, or superseded. Once eligible, durably persists one prepared completion (with `delivery_id`, `turn_end_seq`, `provider_turn_id`, and any `reading` / `limited_until` and `usage_offset` update), suppresses late genuine hooks for `provider_turn_id`, and returns `{ completion: { type: "turn-ended", session, thread_id, generation, delivery_id, turn_end_seq, provider_turn_id?, pane_generation?, submission?, reading? } }` Legacy recovery returns through this response. Structured recovery uses the same durable preparation and event relay as Stop, and repeats return the same saved completion while its generation remains enrolled. Managed-turn diagnostics log only identifiers, timestamps, state labels, and bounded reason codes, never pane contents, transcript rows, prompts, or tool output. |
| `POST /v1/sessions/:name/keys` | hub | `{ "keys": "…" }`; raw tmux keys, never an implicit Enter. Returns `{ ok: true, compacting }`, where `compacting` is a boolean indicating whether machine compaction is active. When `keys` is `Enter` or `C-m` on a session with active managed turn state and `managedTurnClassifyKey`, serializes classification and dispatch: positively classified empty-composer presses return `{ ok: true, compacting, noop: true }` and preserve managed state; other or unknown outcomes invalidate managed state (`browser_enter`). |
| `GET /v1/sessions/:name/transcript?offset=N&known=GEN:END` | hub | Copied transcript bytes (sliced at optional byte offset) with `offset`, file generation `gen`, and byte size `end`. A matching optional `known` stamp returns `unchanged: true`, `gen`, and `end` without data; malformed stamps are ignored. A missing kept file returns empty data and offset zero without a stamp. A Claude session with no Stop payload yet is found by session id under `$CLAUDE_CONFIG_DIR` (else `~/.claude`) at `projects/*/<id>.jsonl`. |
| `POST /v1/aside-turns` | hub | Accept `{turn_id, provider, account_dir, cwd, model, effort?, mode, from, new_id?, prompt, style?, access?}`; returns `202 {turn_id,state}` or `200` for an existing id. Runs a CLI turn with a 15-minute timeout: read-only by default; `access: "full"` runs Claude with `bypassPermissions` Codex with `--dangerously-bypass-approvals-and-sandbox`, and Antigravity with `--dangerously-skip-permissions`. Providers declaring `asideRequiresFullAccess` (Antigravity) reject requests without `access: "full"` with `400`. |
| `GET /v1/aside-turns/:turn_id` | hub | Return `{state,reply,conversation_id,error,limit}`; unknown ids return 404. |
| `DELETE /v1/aside-turns/:turn_id` | hub | Kill a running turn and mark it failed; finished turns are unchanged; an unknown id is recorded as stopped, so a later POST with that id starts nothing. |
| `POST /v1/aside-turns/:turn_id/ack` | hub | Forget a turn after its result is saved; unknown ids return 404. Records survive restart, and running turns are killed and marked failed on recovery. |
| `POST /v1/preview` | hub | `{ "prompt", "model" }`; runs `claude -p --model <model> --permission-mode dontAsk` with `WHEELCHAIR_LANE=1`, the prompt on stdin, asynchronously, with a 60 s timeout. `200 { "text": <stdout, trimmed> }`. Errors use the service's usual `{ "error" }` body: `400` missing or invalid `model`/`prompt`; `503 claude is not installed`; `504 preview timed out after 60 s`; `502` with the last non-empty stderr line, or `claude exited <code>`. |
| `GET /v1/projects?folder=<path>&check=<path>` | hub | Read-only folder listing and path check; at least one param, else `400`. A path is `~`, `~/…` (expanded against the service's home directory) or absolute; `~user` is not expanded. `folder`: `400` unless absolute after expansion; `found` is `[{name,path}]` sorted by path, scanning up to three levels below the folder, confined to its real path. Hidden entries and `node_modules` are skipped; git repositories stop recursion and their leaf names must match `^[A-Za-z0-9._-]+$` without `..`. A folder that is missing or not a directory gives `found: []` and `folder_error` (`does not exist` / `is not a directory`). `check`: `checked: {path, ok, reason?}` with `path` expanded; `reason` is one of `does not exist`, `is not a directory`, `is not a git repository`, `must be an absolute path`, `has characters a thread can't use in its name` (last segment fails the name rule above). Keys appear only for what was asked. |
| `GET /v1/projects/browse?root=<path>&path=<path>` | hub | List accessible immediate directories within the real root, returning `{root,path,parent,dirs:[{name,path,is_git}]}`. Hidden entries, `node_modules`, and symlinks outside root are excluded. |
| `POST /v1/projects/check-duplicate` | hub | `{path,default_folder?,known_paths?,saved_paths?,disconnected_paths?}` checks a git folder against the accessible catalog; returns `{duplicate,reason?,project?,path?,origin?}`. |
| `POST /v1/projects/clone` | hub | `{url,folder?,default_folder?,known_paths?,disconnected_paths?}` validates an accessible nonempty GitHub repository and clones with git, or returns a catalog duplicate. Returns 201 for a clone, 200 for a duplicate, and 504 on timeout. |
| `POST /v1/projects/init` | hub | `{path,visibility?,default_folder?,known_paths?,disconnected_paths?}` initializes an empty folder, creates a GitHub repository and pushes its initial README commit. Returns 201 on creation, 200 for a duplicate, 409 for a conflict. A failure after remote creation leaves local git intact. |
| `GET /v1/diagram-sensitivity` | hub | Runs the local sensitivity writer's read-only report; returns `200 {level, files: [{harness, level}], text}`. The agreed level is null when none is installed or the files disagree; each present harness has a level or null. A report failure returns `422 {error}`. |
| `POST /v1/diagram-sensitivity` | hub | `{level}` accepts `ask`, `default`, or `high`; asynchronously runs the local writer with a 30-second timeout and returns `200 {level, text}`. Invalid levels return 400, writer failures return `422 {error}` with the last non-empty stderr line, and another concurrent update returns 409. |
| `GET /v1/harnesses/<provider>/install`, `POST /v1/harnesses/<provider>/install`, `DELETE /v1/harnesses/<provider>/install` | hub | GET returns `{state, exit_code, output_tail, started_at, finished_at, explanation}` and optional `reason`; state is idle, running, succeeded, failed or cancelled, and the tail contains up to 40 log lines. POST starts a detached install and returns 202 `{state: "running"}`; unknown providers and absent recipes return 404 (the latter with `error: "no recipe"`), and a running install returns 409. DELETE requests cancellation, returning 202 `{state: "cancelling"}` or 409 `{error: "not installing"}`; unknown providers return 404. Failed results may include reason `recipe` or `timeout`; cancelled results have reason `cancelled`. Explanation is null except for recognized failures. |
| `GET /v1/update/status`, `POST /v1/update/check`, `POST /v1/update/apply` | hub | Status returns persisted update state, boot SHA and serving flag. Check accepts `{channel, hub_boot_sha?}` and fetches the selected main or published release target; apply accepts `{channel, expected_target, target_label, target_tag?}` and starts a detached install after local safety checks. Concurrent operations and unsafe checkouts return 409. The runner writes `auto-update-state.json` and a token-scrubbed `auto-update.log` under the machine state directory. |
| `GET /v1/status`, `POST /v1/preflight` | hub | Status includes `recipes` (provider to boolean), `version`, `live_restart: 1`, CLI and liveness fields (including the `agy` and `kimi` keys). Each CLI status may include `tool_observation` with `"ready"`, `"missing"`, or `"outdated"`. An omitted observation is unknown. Status also includes `accounts: [{id, cli, logged_in, login_observation?, problem?}]` (where optional `login_observation` is `"signed_in"` or `"signed_out"`, omitted when unknown) for both defaults and seeded folders. Kimi omits `login_observation` for existing setups and retains its legacy `logged_in` field. The hub can establish Kimi sign-out from confirmed absence of the configured named slot. Status includes `account_inventory: {complete, slots}` listing valid slot names present under `~/.wheelchair/accounts` (even if the marker is missing or invalid; `complete` is true after a successful read or confirmed absent root). Preflight accepts optional `{dir}` and runs with that account as `CODEX_HOME`. An empty body uses the usual login. `version` is the commit read when this service process started. |
| `POST /v1/sudo/:request_id/cancel` | hub | Return a saved terminal sudo result, or cancel through the helper and persist its terminal answer first. Unknown requests return 404; an unreachable helper returns 503. |
| `POST /v1/private-secret` | hub | `{action,...arguments}` relays only `health`, `register`, `status`, and `cancel` to `/run/wheelchair-secret/machine.sock` with allowlisted output fields; rejects `propose`/`list`/`call` (`403`) and fails closed (`502`/`503`) on mismatch or unavailability. |
| `POST /v1/agent/cards` | agent | Lead approval cards may gain a machine-generated `warnings` array. For sudo cards, only a lead may post: register command, does and why with the local intake socket before spooling, and add the returned request_id, url and editable fields. A helper refusal is passed through; an unreachable helper returns 503. For image cards, validate and copy the image into the thread uploads directory and rewrite its path before spooling; invalid images return 422 and archived sessions return 409. Assign a durable delivery id, relay a previously validated card synchronously, and return the hub's 2xx or 4xx response. The card is spooled, and the response is `202 {ok:true,spooled:true,id:<delivery_id>}` (the id the card will have), when the hub gives no answer, answers HTTP 500, 502, 503 or 504, a backlog already waits in the spool, or no hub is configured. Cards that require synchronous acknowledgement, including `done`, `resolve` and `disposition`, get 503 in those cases. A `retract` is queued like any card. |
| `POST /v1/agent/hooks` | hook | Turn-end or permission-prompt event. A relayed permission prompt is followed by a `prompt-cleared` event once the pane shows the input screen again. Genuine `turn-ended`, `turn-failed`, and `limit-hit` events for a turn ID already suppressed by managed-turn recovery are dropped (`{ ignored: true }`); matching active managed turns attach `generation` to the relayed event, and events spool locally under `withHookLock` before draining after lock release. |
| `POST /v1/agent/tools` | agent | `{}` → `{worktree, shared_copy, keyed_unavailable, keyed_run}` for the authenticated session. `shared_copy` is its pinned shared tools copy or `null`; `keyed_unavailable` is a reason or `null`; `keyed_run` is `machine` for eligible sessions, otherwise `local`. |
| `POST /v1/agent/tools/run` | agent | `{name, input, env}` runs an eligible session's keyed script, using its worktree, pinned shared copy, caller PATH and current machine keys. `input` is an object and `env` contains strings including PATH. Checks in order: ended or dead session, or ineligible session (403); invalid body field (400); unknown tool (404), invalid tool, server tool or keyless script (422); missing keys (422) or store error (500). Project leads receive 403. Success returns `{ok, text, stderr, code, signal, timed_out, truncated}`; runner refusal returns 422. A disconnected client aborts the run without a response; stopping the session also aborts it. |
| `POST /v1/agent/git` | agent | `{operation,args,paths,message}` in that agent's worktree only. `commit` requires `paths`. A sub-lead commit of the primary plan queues build progress from its committed Implementation Tasks table while its status is `implementing`. Researchers receive `403` (`researchers cannot run git write operations`). `worktree-remove` (sub-lead only): `args[0]` names a stopped or not-running worker of the same thread whose branch is fully merged into the caller's `HEAD`; runs `git worktree remove` without `--force`; otherwise `400`. |
| `POST /v1/agent/win` | agent | `{op, args}` for the caller's Windows copy: `info`, `sync`, `run`, `start`, `status`, `windows`, `shot`, `stop`, `path`, as `wc.js win <op>`. Arguments are command-line strings; no session or thread argument is accepted. Returns `200` JSON on success, `400` for invalid arguments, `403` for reviewer, mapper or researcher roles (`researchers cannot use the Windows bridge`) or sandboxed program execution, `409` for a stopped, archived or non-running session, and `422` when not on WSL or for other bridge failures. Rules and operation responses: `docs/plans/windows-bridge/PLAN.md` Spec. |
| `POST /v1/agent/screen` | agent | `{op, args}` for the caller's own invisible X screen (Linux): `start`, `run`, `shot`, `windows`, `move`, `click`, `drag`, `type`, `key`, `focus`, `stop`, `status`, as `wc.js screen <op>`. Takes no display or session argument. `200` JSON on success; `400` bad arguments, `403` reviewer or researcher (`researchers cannot use screens`), `409` session stopped, archived or not running, `422` everything else (op failed, no screen, missing tools, non-Linux, tmux could not be asked); never `503`. Rules: `docs/plans/drive-local-app/PLAN.md` Spec. |
| `POST /v1/agent/board` | agent | Rejects `project_lead` and `assistant` with 403; overwrites `calling_session` from the authenticated token and relays once to `POST {hub_url}/api/machine/board` with `X-Wheelchair-Machine-Secret`. Passes through hub 2xx/4xx; no hub, timeout or 502–504 returns 503 `{"error":"hub unavailable"}`. |
| `POST /v1/agent/assistant` | agent | Forward once to the hub with `calling_session` set to the authenticated agent and a 120-second timeout. Hub success returns 200; hub refusals retain their status and body, while no hub, no answer, or 502–504 returns 503 `{"error":"hub unavailable"}`. |
| `POST /v1/agent/session` | agent | Forward a session start/stop/list request (including `attempt_id`) to the hub; retries for 90 seconds. |

### Handoff actions

All requests carry `action` and `thread_id` (12 lowercase hex characters). Git actions also
carry `project`, an absolute repository path accepted by `GET /v1/projects?check=`. Branches
match `wc/<12 lowercase hex characters>`, SHAs have 40 lowercase hex characters, slugs match
`^[a-z0-9][a-z0-9-]*$`, and a supplied `worktree` must be an absolute path of a worktree the
machine created for that thread. For `inspect` and `known`, the thread checkout path under
`<stateDir>/worktrees/<project-name>/wc/<thread_id>` is also accepted after its session or
folder is gone. A `status` pull request URL must match `https://github.com/<owner>/<repo>/pull/<number>`.
Invalid input returns `422 {result: "failed", error}`; all
action outcomes, including refusals and git failures, return HTTP 200. An action-level failure
is `{result: "failed", error}`. Requests take the archive's per-thread lock before the
per-repository queue.

The following request fields are in addition to `action`, `thread_id`, and, for git actions,
`project`. A `?` marks an optional field.

| Action | Request fields | Success or action-specific response |
|---|---|---|
| `status` | `worktree, slug?, pr_url?` | `{dirty, branch, head, remote_has_branch, remote_tip, idea_status, plan_status, map_committed, repository, pr_state, pr_error?}` |
| `push` | `worktree, branch, sha` | `{head, repository}`; failure includes git's last error line. |
| `inspect` | `branch, head, worktree?, slug?, fallback_head?` | `{repository, remote_has_branch, remote_tip, remote_contains_head, picked_up_at, local_head, worktree_exists, relation, idea_status, plan_status, map_committed}`; `relation` is `same`, `behind`, `ahead`, `diverged`, or null. |
| `claim-commit` | `parent, message` | `{sha}` |
| `claim-state` | `branch, parent, sha` | `{result: "landed"\|"parent"\|"moved"\|"unknown", remote_tip?, picked_up_at?, error?}` |
| `claim-push` | `branch, parent, sha` | `{result: "landed"\|"moved"\|"unknown", remote_tip?, picked_up_at?, error?}`; `unknown` may include git's last error line. |
| `claim-revoke` | `branch, parent, sha` | `{result: "revoked"\|"waiting"\|"gone"\|"failed", error?}` |
| `reopen` | none | `{ok: true}` |
| `fast-forward` | `worktree, branch, head` | `{result: "ok"\|"failed", error?}` |
| `set-branch` | `branch, sha` | `{result: "ok"\|"failed", error?}` |
| `running` | none | `{names: [...]}` |
| `kill` | `names: [...]` | `{names: [...]}` of names still starting or running; every requested name must start with `wc-<thread_id>-`. |
| `known` | `head` | `{known, local_branch, local_ancestor, checked_out}`; `checked_out` is an array of all absolute checkout paths, empty when none; `local_ancestor` is null when the local branch is absent. |

`status` and `inspect` report `remote_has_branch: false` and `remote_tip: null` when the
remote branch is absent. `repository` is the normalized GitHub origin or null. Statuses and
`map_committed` reflect committed plan files, at HEAD for `status` and at the supplied `head`
for `inspect`. A failed `gh` lookup returns `pr_state: null` and `pr_error`. `fallback_head`
is the hub's handed-off head. Claim results other than `unknown` include the observed
`remote_tip`; the revoke push uses an exact lease on the claim. `known` includes sessions,
worktrees, and durable archiving or archived markers. `reopen` clears both markers.

Every queued card and event has a `delivery_id`, the UUID in its spool filename. The service sends
queued cards and events in order, retrying every 5 seconds while either spool is non-empty, to
`POST {hub_url}/api/machine/cards` and `/api/machine/events`, and forwards agent session requests
to `POST {hub_url}/api/machine/session`. At most one drain per kind runs at a time. A successful
2xx acknowledgement removes a spool item; a hub 4xx moves it to `spool/rejected/<kind>/`, logs the
reason, and continues with later items. Preparing an offline hook event runs the normal hook handler,
rebinding it to its managed session, transcript, prompt state, and `thread_id`.
Spooled events are enriched once and rewritten before the first delivery, so retries send the identical body.

Supported interactive Codex starts and account-switch resumes register one launch-scoped
`Stop` command. Only that command receives scoped hook trust. Codex retains control of
trust for other hooks and enforces administrator policy. The command reads Stop JSON
from stdin and saves it to a private local intake spool without sending an HTTP request.
It returns neutral output with exit status zero. Running legacy panes and older supported
launches use the existing notify bridge where policy permits it.

The service admits structured Stop observations from `spool/structured-hooks/` independently of outbound delivery. It
validates the original pane and account, resolves the matching rollout, and waits for
the same provider turn’s terminal record in bounded passes. The first verified Stop can
bind a fresh pane. A verified completion has one stable delivery ID across repeated
observations and restart. The terminal record supplies the final report text and outcome. Structured events carry `structured_stop: true`, `provider_turn_id`, `turn_end_seq`, `pane_generation`, `account`, and `verified_answer`. A scanner winner also carries `recovered: true`. An ordinary limit that prevented completion carries `quota_interrupted: true`.
The existing scanner can still settle enrolled successful turns and verified ordinary
usage limits on structured panes. Other terminal errors and interruptions settle through
Stop. Protected receipt acceptance can be recovered while a matching non-success
completion is still awaiting hub application.

`machine.json` is `{ "hub_url", "secret_file", "host", "port" }` under the configured
state directory. It defaults to `~/.local/state/wheelchair/`, the machine's Tailscale IPv4,
and port 7374. Tests and the unit may override host, port and state directory on the command line.

Antigravity sessions use a per-session `--settings` file with `trustedWorkspaces` and `queuedMessages: "send-immediately"`. New sessions receive this setting; already-running Antigravity sessions need a restart. The Antigravity connector merges a `wheelchair` Stop hook into `~/.gemini/config/hooks.json`, calling `machine/hook.sh agy`; the hook takes the session name from its second argument or `WHEELCHAIR_SESSION_NAME`, which the service sets for the session. Ready Antigravity panes are watched for permission prompts.

`GET /v1/spend` requires hub authorization and returns `200 { "accounts": [ { "account": "<account id, e.g. default-openrouter or the folder account id>", "today": <number>, "last_7_days": <number>, "last_30_days": <number> } ] }`. It includes every OpenRouter (`cli: 'pi'`) account listed by status, including signed-out accounts, with zeros when sessions are absent. The unrounded US dollar totals sum assistant OpenRouter `message.usage.cost.total` from session JSONL files offline, by entry timestamp in machine-local calendar days (today and the last 7 and 30 days inclusive). Future timestamps are excluded. Invalid lines and timestamps are skipped; finite numbers and numeric strings are counted as costs, and other costs contribute zero.

`POST /v1/usage` requires hub authorization and body `{account, cli, dir}`. The CLI is `claude`, `codex`, `agy` or `kimi`; the directory follows the login account rules, including null for the matching default account. It returns `200 {reading}` in the usage event shape below, `400 {error}` for invalid input, or `502 {error}` if the 30-second probe times out, exits unsuccessfully, or produces an invalid response. For Kimi, the service reads the access token from Kimi's credential file and makes one HTTPS GET to Kimi's usage service; it never renews or writes the token and makes no request when it has expired. Claude's model endpoint is isolated to a closed local port, Codex receives only initialization and a rate-limit read, and Antigravity runs `agy -p /usage --output-format json` (reading the Gemini Models quota), so the probe sends no model message.

Claude's settings run `machine/statusline.sh claude <session>` to display the model and five-hour usage and forward status payloads at most once a minute, with the same local spool fallback as hooks. `StopFailure` forwards `limit-hit` with `error` and `limited_until`, or `turn-failed` with `error`. Usage events carry `reading: {account, at, five_hour, week, plan_type?, limited_until?, quota_bucket?, ordinary_allowed?}`; each window is null or `{used, resets_at}`, `quota_bucket` is `'ordinary' | 'reserve' | 'unknown'`, and `ordinary_allowed` is `true | false | null`. Codex readings come from appended rollout lines and travel in the `reading` field of the `turn-ended` event. `turn-ended` events also carry `pane_generation` and optional `model_evidence: {model, effort, source_effort, launch_effort?, account, generation}` and terminal `submission: {id, state}`. The effort fields describe the reported turn, the earlier assigned-model context, and the originating pane’s explicit launch override, respectively. Reset times and `at` are ISO strings.

For handoff `status` and `inspect`, omitting `slug` skips plan files and returns null idea and plan statuses and `map_committed: false`.

### Login sessions

All routes require the hub secret. `POST /v1/logins` accepts `{account, cli, dir}` and returns `201 {state: "starting"}`. The directory must match the account folder contract, or be null for the matching default account. It seeds the folder and replaces any existing `wc-login-<account>` tmux session.

`GET /v1/logins/:account` returns `{state, url, code, wantsCode, logged_in}`. State is `starting`, `waiting`, `done`, or `failed`; a login unknown to the service and absent from tmux returns 404. `POST /v1/logins/:account/code` accepts `{code}` and submits it. `GET /v1/logins/:account/pane` returns `{text}` (with color escape codes) and `POST /v1/logins/:account/keys` accepts `{keys}`. Antigravity login presents a link and asks for the pasted authorization code; when its welcome or ready prompt appears, the service ends the otherwise persistent login session. Pane and state captures target `=wc-login-<account>:` exactly and redact `sk-or-…` keys for every provider; Pi captures also use `capture-pane -J`. Pi `/code` also returns `409` once the login command has exited (the `__wc_login_exit` marker shows), and Pi reports `wantsCode` only while `Enter OpenRouter API key:` is the last non-empty line. Pi `/code` returns `409` with "the sign-in screen has moved on; start again" when the key prompt is gone or capture fails. For every provider, `/code` targets the exact pane and deletes its tmux buffer after success or failure. Login sessions are excluded from session listing, recovery, and archive.

The machine persists sudo requests in `sudo-requests.json` (atomic writes, mode 0600). It saves hub card acceptance before removing the card spool, polls non-terminal helper requests, and posts running and terminal outcomes to `/api/machine/sudo-outcome` only after acceptance. Outcomes retry with a stable delivery id; a saved terminal result is never replaced, and is removed after hub acknowledgement. Restart reloads this file. The intake socket defaults to `/run/wheelchair-sudo/intake.sock` and can be overridden by `WHEELCHAIR_SUDO_INTAKE`.

Claude tool hooks send `step` events with `phase` (`start` or `end`) and a `step` object containing the call ID and compact classification or completion fields. Statusline context events carry `context: {percent, at}`; context is throttled independently to 15 seconds, while rate limits retain their 60-second throttle. Each event travels through the existing event spool with its own delivery ID.

Claude's session hooks also send `internal_agent` for `SubagentStart` and `SubagentStop`. The bridge sends only the child ID, short agent type when present, state and hook time. Codex child rollouts and Kimi Code child wire logs use the same event from the ordinary poll cadence, independently of the parent turn. File polling uses existing account and parent bindings, checks source containment, reads bounded chunks of complete rows and persists private offsets after durable enqueue. The machine session listing omits those offsets and associated file records.

An `internal_agent` event uses the managed parent session envelope and `payload: { child_id, label?, state, at, run_id? }`. State is `working`, `finished` or `unknown`, and `at` is the provider timestamp or the Claude hook time. File readers use event `payload: { state: "untracked", at, child_id? }` when a previously bound source becomes unavailable. Without a child ID the event applies to the parent's tracked children. Read errors that leave the binding intact preserve its previous observation.

Codex steps and context are read from each bound live session’s rollout every two seconds, with the reader offset and open state persisted in `sessions.json`. Complete lines are emitted through the same spool; a turn-end notification flushes through the file size measured at the start of the flush. For a live notification, steps are delivered before `turn-ended`; when replaying a spooled notification, steps may be delivered on the next drain after `turn-ended`. Polls continue a yielded step and a new operation closes it uncleanly. The separate turn-end usage scan is unchanged.

Kimi Code uses an absolute resolved executable and an explicit `KIMI_CODE_HOME` for login and launches. Status reads the home config and reports eligibility without exposing internal authentication state. An asynchronous version check runs at startup and when the executable path or mtime changes, with a five-second timeout; status reports a checking problem until it finishes, and an unsupported or unreadable version appears as a per-CLI problem. A Kimi launch waits for the check. Sign-in uses the global region and keeps its exit result for the attempt. Launch maps permission mode to `--yolo` or `--auto`; Kimi has no effort setting, so no effort is passed (a Kimi account login ignores `KIMI_MODEL_THINKING_EFFORT`).

Kimi Code turn ends are read from the bound main wire log. Lifecycle events carry a
numeric `turn_id`; a cancelled `turn-ended` also carries `interrupted: true`. Failed
turns use `turn-failed` or `limit-hit` with `error`. Agent hook events from Kimi
sessions are ignored; permission prompts are detected from the pane.

Session listings may include `end_reason` when the service can no longer safely follow
a session. Input is refused with that reason. A DELETE for such a session returns
`202 { pending: true, end_reason }` while the tmux session's absence is unconfirmed;
repeat the request or inspect the listing for the stopped state. Archive likewise keeps
its session and worktree until the stop is confirmed.

## Project tools

`POST /v1/project-tools/read`, `/v1/project-tools/save`, and `/v1/project-tools/remove-key` use machine-secret authentication. Request and response shapes are documented in [the project tools contract](../docs/plans/project-tools-screen/API.md#machine-http-routes-machine-secret-like-the-other-v1-routes).

## Try actions

`POST /v1/try` is hub-secret only. Its body is `{action, thread_id, project, version?, kept?}`; action is `status`, `try`, `back`, `dismiss`, `recover`, or `forget`, and `thread_id` is twelve lowercase hex characters. The project must pass `/v1/projects?check=...`. Back, dismiss, recover and forget require `version`; only forget accepts and requires `kept`. Invalid input returns `422 {error}`.

Status returns `{version, state, head, active_thread_id, active_commit, target_available, nothing_new, newest, refused, unrecoverable, earlier_branch, files, files_count, index_lock, last, kept}`. `head` is `{branch, sha} | null`: `branch` is the short branch name or `null` when detached; `head` is `null` for lightweight error, busy or stale-version snapshots or an unreadable HEAD. `nothing_new` indicates the target is already contained in HEAD; `unrecoverable` is a boolean. Status reads metadata only; it never scans the working tree. States are `mismatch`, `busy`, `error`, `unexpected`, `half`, `interrupted`, `stale`, `moved`, `trying-this`, `trying-other`, and `none`. File lists are capped at 50 with a total count. Each kept entry carries its ref, label, thread ID, date, `missing`, and `old_identity`, and may include `branch`, `files`, and `files_count`. `last` may include `backed_up`.

Try, back and recover return `{accepted: true, status}` with a lightweight busy status snapshot once their folder lock is held and finish in the background; status exposes the result in `last`. Dismiss and forget return `{ok: true, status}` on success. A scan-free refusal returns `{accepted: false, reason, status}`. Back, dismiss, recover and forget check the supplied version under the folder lock; forget deletes only a recorded kept pin.

## Hook timing diagnostics

Codex `agent-turn-complete` and Claude `Stop` / `StopFailure` hooks (for lead and child sessions, including workflow input) carry passive three-timestamp diagnostics under a dedicated `hook_timing` metadata object. Native provider identifiers stay inside `hook_timing`, separate from top-level lifecycle fields such as `turn_id` and `delivery_id`.

### Three-timestamp model and breadcrumbs

Every timing log line has the prefix `hook_timing <stage> <JSON>` where `<stage>` is `bridge`, `receipt`, or `applied` and timestamps are ISO-8601 UTC strings:

1. **Bridge start (`stage: "bridge"`)**: `bridge_started_at` is captured at entry to `machine/lib/hook-in.js` before reading the payload. After translation in `machine/lib/hook-post.js`, a `trace_id` UUID is generated and carried with `bridge_started_at` through the live `POST /v1/agent/hooks` request or the raw offline spool. On Linux only, the standalone bridge also emits a best-effort, detached, nonblocking `logger -t wheelchair-hook` breadcrumb to the host journal; a missing or blocked `logger` never blocks or delays live delivery or spooling.
2. **Machine receipt (`stage: "receipt"`)**: `machine_received_at` is captured on the machine service either with `receipt_source: "direct"` (on `POST /v1/agent/hooks` after successful agent authentication and before buffering or decoding the request body) or `receipt_source: "raw-spool"` (when the machine first picks up a managed raw spool entry, including during startup replay), and emitted before hook processing. A `direct` receipt line may have no `delivery_id` (the prepared spool `delivery_id` is assigned later when emitting the event), whereas a `raw-spool` receipt carries the raw spool entry's `delivery_id`.
3. **Hub application (`stage: "applied"`)**: `applied_at` is captured on the hub after the event passes acceptance checks and thread state is saved, before attempting a queued submit (see [the viewer API doc](../viewer/app/API.md#hook-timing-diagnostics)).

### Schema and reading local logs

`hook_timing` carries an explicit allowlisted subset of: `trace_id` (UUID), `bridge_started_at`, `machine_received_at`, `receipt_source` (`"direct"` or `"raw-spool"`), `provider`, `provider_event` (fixed allowlisted event label per provider), `provider_thread_id` (UUID), `provider_turn_id` (UUID or bounded decimal string `^\d{1,32}$`), and `provider_session_id` (UUID). Log records (`hook_timing <stage> <JSON>`) also include `stage`, `session`, optional `delivery_id` (UUID; required on `applied`), and (for `applied`) `applied_at`. Invalid optional native IDs are omitted (`machine/lib/hook-timing.js`), and timing output never logs transcript text or payload content.

Machine and hub records are emitted through bounded, deferred asynchronous logging to the existing local service logs with their existing retention, with no synchronous `stderr` writes on the delivery path and no effect on responses or queue release if logging lags or fails.

- **Linux**:
  - Bridge breadcrumbs: `journalctl -t wheelchair-hook -g 'hook_timing bridge'`
  - Machine receipt breadcrumbs: `journalctl --user -u wheelchair-machine.service -g 'hook_timing receipt'`
  - Hub applied breadcrumbs: `journalctl --user -u wheelchair-viewer.service -g 'hook_timing applied'`
- **macOS**: The independent `logger` bridge breadcrumb is Linux-only; read machine and hub records from `~/Library/Logs/wheelchair/machine.log` and `~/Library/Logs/wheelchair/viewer.log` (matching `hook_timing receipt` and `hook_timing applied`).

### Correlating and interpreting traces

- **Early bridge and receipt correlation**: Join `hook_timing bridge` and `hook_timing receipt` records by `trace_id`. Bridge breadcrumbs have no `delivery_id`, and a `direct` receipt record may have no `delivery_id`.
- **Receipt-to-applied correlation**: A live post and a raw offline fallback for the same hook invocation share `trace_id` but can receive different `delivery_id`s and be accepted independently under existing hub rules. To measure `machine_received_at` to `applied_at`, use the receipt carried by the `applied` record for its exact prepared `delivery_id`, or a `receipt` record with a matching exact `delivery_id`; never join across different `delivery_id`s.
- **Direct-first-contact vs. raw-first-observed vs. unknown**: The earliest `machine_received_at` observed for a `trace_id` is the first observed contact. A `receipt_source: "direct"` record (either in machine logs or carried on an `applied` hub record) establishes direct first contact for that bridge post. If only a `raw-spool` receipt survives (raw-first-observed), an earlier unrecorded live receipt may have occurred; treat first contact and the `bridge_started_at`-to-first-contact interval as unknown.
- **Carried-field fallback**: Missing local `logger` or machine breadcrumbs do not prevent delivery. A matching `applied` hub record carries `bridge_started_at`, `machine_received_at`, and `receipt_source` for its exact prepared `delivery_id`, so `machine_received_at`-to-`applied_at` (and `bridge_started_at`-to-first-contact when `receipt_source` is `"direct"`) can still be derived from the `applied` record alone.
- **What machine-to-hub time includes**: The interval from `machine_received_at` to `applied_at` includes existing hook work on the machine path—transcript copies (`copyTranscript`), usage reads, step flushing, and the live Codex step flush's spool drain—in addition to hub relay and thread-save time.
- **Clocks and retention**: Compare wall-clock timestamps directly when bridge, machine, and hub run on the same host. Treat cross-host intervals as approximate unless host clocks are synchronized. Log retention follows the host's existing system/service log configuration, so older breadcrumbs may age out or be dropped under load.

### Read-only Codex rollout lookup

To join a Codex `hook_timing` `provider_thread_id` (a Codex thread UUID matching `session_meta.payload.id`) and `provider_turn_id` (a selected turn UUID or bounded decimal string `^\d{1,32}$` matching `event_msg` with `payload.type === "task_complete"` and `payload.turn_id`) to the exact row `timestamp` in an existing read-only rollout JSONL file (never by nearest-time fallback; see Codex's [legacy_notify.rs](https://github.com/openai/codex/blob/main/codex-rs/hooks/src/legacy_notify.rs) and [rollout_reconstruction.rs](https://github.com/openai/codex/blob/main/codex-rs/core/src/session/rollout_reconstruction.rs)), first set the shell variables:

```bash
rollout='/path/to/rollout.jsonl'
provider_thread_id='019a0000-0000-7000-8000-000000000001'
provider_turn_id='019a0000-0000-7000-8000-000000000002' # UUID or decimal string, e.g. '1'
```

Then run the streaming lookup command:

```bash
node - "$rollout" "$provider_thread_id" "$provider_turn_id" <<'NODE'
const fs = require("node:fs");
const readline = require("node:readline");

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const turnRe = /^(?:[0-9]{1,32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function validIsoUtc(ts) {
  if (typeof ts !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?Z$/.exec(ts);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], s = +m[6];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === mo - 1 &&
    dt.getUTCDate() === d &&
    dt.getUTCHours() === h &&
    dt.getUTCMinutes() === mi &&
    dt.getUTCSeconds() === s;
}

(async () => {
  if (process.argv.length !== 5) process.exit(1);
  const [file, threadId, turnId] = process.argv.slice(2);
  if (!file || !uuidRe.test(threadId) || !turnRe.test(turnId)) process.exit(1);
  let st;
  try { st = fs.statSync(file); } catch { process.exit(1); }
  if (!st.isFile()) process.exit(1);

  const wantThread = threadId.toLowerCase();
  const wantTurn = turnId.toLowerCase();
  let metaId = null;
  let match = null;

  const stream = fs.createReadStream(file, { encoding: "utf8" });
  stream.on("error", () => process.exit(1));
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  rl.on("error", () => process.exit(1));

  try {
    for await (const line of rl) {
      if (!line.trim()) continue;
      let row;
      try { row = JSON.parse(line); } catch { process.exit(1); }
      if (!row || typeof row !== "object" || Array.isArray(row)) process.exit(1);
      if (row.type === "session_meta") {
        const id = row.payload && !Array.isArray(row.payload) && typeof row.payload === "object" ? row.payload.id : null;
        if (typeof id !== "string" || !uuidRe.test(id) || id.toLowerCase() !== wantThread) process.exit(1);
        metaId ||= id;
      } else if (
        row.type === "event_msg" &&
        row.payload &&
        typeof row.payload === "object" &&
        !Array.isArray(row.payload) &&
        row.payload.type === "task_complete"
      ) {
        const tid = row.payload.turn_id;
        if (typeof tid !== "string" || !turnRe.test(tid)) continue;
        if (tid.toLowerCase() === wantTurn) {
          if (match !== null || !validIsoUtc(row.timestamp)) process.exit(1);
          match = { turn_id: tid, timestamp: row.timestamp };
        }
      }
    }
  } catch {
    process.exit(1);
  }

  if (!metaId || !match) process.exit(1);
  process.stdout.write(JSON.stringify({ thread_id: metaId, turn_id: match.turn_id, timestamp: match.timestamp }) + "\n");
})().catch(() => process.exit(1));
NODE
```

The lookup validates the requested and matched IDs (Codex thread UUID and turn UUID or decimal string), streams the JSONL file with bounded candidate state, conservatively rejects invalid JSON lines, invalid or conflicting `session_meta`, ambiguous duplicate `task_complete` matches, missing files or non-matches, and calendar-invalid timestamps (including dates `Date.parse` would otherwise normalize such as February 30), exits `1` silently with empty output on failure, and prints only `{ thread_id, turn_id, timestamp }` on `stdout` without exposing transcript content or file paths.
