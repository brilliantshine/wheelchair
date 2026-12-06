# App API

All browser routes are below `/wheelchair/api/`, use the viewer remember cookie (or graph
token during sign-in), and require the viewer origin on writes. Responses are JSON. The
machine callback routes use `X-Wheelchair-Machine-Secret` instead, and do not accept a
browser cookie or an Origin requirement. This is the contract for the page tasks.

| Route | Request | Response |
|---|---|---|
| `GET /boards?machine=&project=` | Project and optional machine (defaults to hub) | `200 {machine,project,lanes,visible_lanes,groups,items}`; items contain board placement including boolean `group_explicit`, and thread status, excluding archived and special threads |
| `PUT /boards/lanes/:lane` | `{machine?,project,visible}` | `200 {lane,visible,visible_lanes}`; sets whether the priority lane appears in the thread list |
| `POST /boards/groups` | `{machine?,project,name}` | `201 {group,groups}`; names are unique ignoring case, 1–60 characters, and limited to 50 groups per project |
| `PUT /boards/groups/:groupId` | `{machine?,project,name}` | `200 {group,groups}`; group ID or name identifies the group |
| `DELETE /boards/groups/:groupId` | `{machine?,project}` or query parameters | `200 {ok:true,deleted,groups}`; clears the group from its items |
| `PUT /boards/items/:threadId` | `{machine?,project,lane?,group?}` | `200 {thread_id,lane,group,group_explicit}`; supplying `group` sets `group_explicit:true`, while a lane-only move preserves it; lane is `active`, `up_next`, `backlog` or `someday`; `null`, empty string or `none` clears group |
| `GET /assistant` | — | `{on:false}` when off; `{on:true,thread:<id>,lead_live:<boolean>}` when on |
| `GET /threads` | — | `{threads:[Thread]}` newest first; non-special threads include `board_lane` and boolean `show_in_threads`; `?view=list` leaves out each thread's `cards`, `sent`, `delivered_ids`, `context`, `pinned`, `archive` and `queues`, and keeps only each session's `name`, `role`, `live`, `ready`, `turn_ended` and `created_at` — what the pages poll |
| `POST /threads` | `{project,machine?,message?,title?,stub?,files?,group?}` | a `Thread`, with its lead started or waiting for room. Before anything is saved the thread's machine checks `project` (`GET /v1/projects?check=`): not a usable git repository → `400 "<path> <reason> on <machine>"`, unknown machine → `404`, no answer or an older service → `502`; nothing is saved or added to `projects.json` on any of these, and the stored `project` is the path the machine returned (`~` and `~/…` expanded there). A non-empty string `message` sets `title` from its trimmed, whitespace-collapsed first line, cut at a word boundary to 60 characters plus `…`. Without `message`, a string `title` sets it the same way: the New thread screen sends the first message after uploading its attachments. With `stub:true`, no lead starts; `files` is a nonnegative integer (default 0), and a trimmed message or at least one file is required (otherwise `400 "a stub needs a message"`). A stub uses an explicit `title` in preference to its message. `group` omitted or `auto` selects auto mode; `null`, empty string or `none` pins explicit Ungrouped; a group id or name selects that group explicitly (404 if unknown) |
| `GET /threads/:id/chat` | — | `{thread,items,cards,pinned,queued,asides,taken_back}`; stub threads include computed `thread.stub_text` and `thread.stub_attachments`; `items` leaves out the lead's tool steps when Settings has `tool_steps:"hide"`. For non-special threads, nested `thread.board` is `{group,group_explicit,groups}`; if the project or machine no longer resolves it is `{group:null,group_explicit:false,groups:[]}` |
| `POST /threads/:id/asides` | `{message_id,start,end,quote,action}` | `201` aside without history (with `graphs`, as in chat); action is `ask`, `simpler`, or `draw`; Kimi Code sessions return `400`; providers requiring Full access (Antigravity) return `400` unless Settings has `aside_access:"full"` |
| `GET /threads/:id/asides/:aside` | — | full aside including history and computed `heavy_usable` boolean (not stored); also works when archived |
| `POST /threads/:id/asides/:aside/messages` | `{text}` | `202`, queues a message and reopens the aside |
| `POST /threads/:id/asides/:aside/close` | `{outcome:"done"}` or `{outcome:"changed",line}` | `200`; changed sends the line to the lead |
| `POST /threads/:id/asides/:aside/retry` | — | `200`, retries a failed message |
| `POST /threads/:id/asides/:aside/think-harder` | — | `200`, repeats the last question on Heavy when enabled |
| `POST /threads/:id/asides/:aside/summary` | — | `200`, queues a handoff draft when enabled |
| `POST /threads/:id/messages` | `{text}` | `{queued:true,id,at}`; delivery waits for the lead turn end; a project lead with no live lead also gets `start_error` when its start failed |
| `POST /threads/:id/take-back` | `{id,at}` | `{taken_back:true,text}`; removes a queued user message by id, or by timestamp for legacy entries. Returns 400 for missing identity, 404 if no longer queued, and 409 for archived or frozen threads or uncertain delivery |
| `POST /threads/:id/send-now` | `{at}` | `{sent}`; submits the user's queued message with that `at` to the live lead mid-turn. `404` if it is no longer queued, `409` with no live lead or while the lead is unready or held (permission, needs, usage limit). `sent:false` means the submit failed and it stays first in the queue |
| `POST /threads/:id/cards/:cardId/press` | `{action,value?}` | `{queued:true,text}` for lead actions and records `answered_action` and `answered_value` on an answered card; `keep` resolves an open app `merged` card as Kept without a live lead and returns `{queued:false}`; other actions on it return 400 and repeating keep returns 422. `post_verify` accepts only `skip` (400 otherwise), settles as skipped and returns `{queued:boolean,text:"skipped post-verification"}` even with no live lead; archived threads return 409, withdrawn or answered cards return 422. `recheck` updates an approval in place, and `start-building` first re-checks Ready. A press on a retracted card returns 422 `this card was withdrawn`, except that `command` cards first check archived (409), assistant (403), and action state: `run`, `decline` and `talk` require `waiting` or `starting` (409 `this command is no longer waiting`), while `stop` requires `running` (409 `this command is not running`). Stop also returns 409 `this command is already finishing` if the machine has entered timeout or exit cleanup. A normally retracted command is `declined`, so returns 409 or 403; 422 is a fallback if a retracted command passes its state check. On an open lead `needs` card, `keep-going` and `talk` (value: the card title) also close it as `resolved_by:"user"`; a `system` or answered needs card is refused with 422. `reach` accepts `{action:"picked",value:"allow"}` or `{action:"picked",value:"don't allow"}`; `answered` (value: the user's own words, trimmed) works only on an open `question` card: 400 for another kind or empty text, 422 once answered; it reaches the lead as `[card <id>] answered: <text>` |
| `POST /threads/:id/cards/:cardId/dismiss` | — | `{ok:true}`; closes an open needs card as user. Non-blocking system needs cards resolve as Dismissed without notifying the lead; a system card held open by a live session is refused with 422. An unknown card returns 404 |
| `POST /threads/:id/stub-attachments` | `{paths:[string,...],done?:true}` | `200 {context}`; appends non-empty paths as attachment lines to an unopened stub, and `done:true` clears `saving_files`. Invalid body → `400`; a thread that is not an unopened stub → `409` |
| `PUT /threads/:id/stub` | `{title:string,context:string,expected_title?:string,expected_text?:string}` | `200 {title,context,stub_text,stub_attachments,updated_at}`; edits an unopened stub and preserves uploaded attachments. Invalid fields, empty title, changed title over 80 characters, or empty text without attachments or pending uploads → `400`; unknown thread → `404`; frozen, started, archived, non-stub or package part → `409`. A stale expected title or text → `409 {error,detail,conflict:true,title,context,stub_text,stub_attachments,updated_at}` with the latest state |
| `POST /threads/:id/open` | `{start_now?:boolean}` | a started stub, or `{waiting:true,thread}` |
| `POST /threads/:id/export` | — | `200` JSON file with attachment filename; checks eligibility, pushes and freezes the thread. An active `post_verify` blocks export. A refusal is `409` with the reason in `detail` |
| `GET /threads/:id/try` | — | Machine checkout status, including `half`, `unexpected` and `error` states, `unrecoverable`, and `head` (`{branch, sha} \| null`), with `active_thread_title`; available on archived threads |
| `POST /threads/:id/try` | `{action:"try"\|"back"\|"dismiss"\|"recover"\|"forget",version?,kept?}` | Machine write answer with `active_thread_title` in `status`. Invalid actions, including `status`, return `422 {error}`; `try` on an archived thread returns `422 {error:"This thread is archived."}`. Back, dismiss, recover and forget remain available on archived threads. Try, back and recover are refused when the folder contains the hub’s running checkout. |
| `GET /threads/:id/handoff` | — | `{state:"unchanged"|"moved"|"inspect-failed"|"own-cancelled"|"undo-unfinished",at,picked_up_at?,last_error?,can_cancel?}`; remote inspection is cached for 60 seconds |
| `GET /threads/:id/handoff-file` | — | Saved JSON file with attachment filename; `404` if no saved file matches the handed-off head |
| `POST /threads/:id/restart` | — | replacement lead session; its restart context is queued first; a project lead's `GET /threads/:id/chat` thread carries `lead_start_error: {message, at}` after an automatic recovery start fails, replaced by a later failed start and removed when a start succeeds; a start still waiting for a slot neither replaces nor clears it, and the thread and pop-up pages show this published error ahead of any older error from their own tab |
| `POST /threads/:id/archive` | — | the machine archive response |
| `GET /threads/:id/doc?file=PLAN.md` | — | `{content}` from the live worktree or archived/remote branch; `download=1` downloads it |
| `GET /threads/:id/docs.zip` | — | Downloads the listed plan documents as `<slug>-documents.zip`; 404 if none qualify, 502 if a remote read fails |
| `GET /features` | — | `{idea,planning,review,ready,building,verifying,verified,done,merged,needs}`; shown on the Projects page at `/wheelchair/app/projects` (the old `/wheelchair/app/features` page route redirects there) |
| `POST /projects/remove` | `{machine?,path,expected_active_thread_ids?,expected_live_sessions?}` | Disconnects the normalized project after stopping leads and archiving active threads; `200 {ok,machine,path,archived}`. Invalid fields give `400`; changed counts give `409 {error,active_threads,active_thread_ids,live_sessions}`; archive failures give `409 {error,archived,failed}`, or `502` when all failures are machine unreachability. Concurrent removal gives `409`. The folder and dormant project settings remain intact. |
| `GET /projects/browse?machine=&path=` | — | Browses the configured default project folder on the selected machine; `400` if no default folder is set, `404` for an unknown machine. |
| `POST /projects/init` | `{machine?,path,visibility?}` | Initializes a project on the selected machine. Returns `201 {duplicate:false,project}` or `200 {duplicate:true,reason,project}`; concurrent setup on the same machine returns `409`. |
| `POST /projects/clone` | `{machine?,url,folder?}` | Clones a project on the selected machine. Returns `201 {duplicate:false,project}` or `200 {duplicate:true,reason,project}`; concurrent setup on the same machine returns `409`. |
| `GET /projects` | — | `{projects:[path]}`, the repos in `projects.json`, added when a thread is created |
| `GET /sessions` | — | machine groups `{machine,hub,reachable,last_seen,sessions}, `hub:true` on the entry `"hub"` resolves to`; other tmux sessions appear as `{name,managed:false}` (read-only) |
| `GET /sessions/:name/pane?history=<n>` | Optional integer history, 0–2000 | `{pane}` |
| `GET /sessions/:name/brief` | — | `{brief}`; 404 if missing |
| `POST /sessions/:name/keys` | `{keys}` | `{ok:true,compacting,noop?}`; for `Enter` or `C-m`, runs under the thread lock: a confirmed empty-composer `noop:true` preserves `managed_turn_generation` and `turn_ended`, while any other outcome or error clears `managed_turn_generation` and non-compacting submits set `turn_ended:false` |
| `POST /machine/cards` | service envelope `{thread_id,session,...card}` | accepted card, `202`; cross-thread messages held for an ended lead include `held: true` |
| `POST /machine/sudo-outcome` | `{request_id,state,exit_code?,output?,truncated?,reason?,delivery_id}`; `state` is `running`, `ran` (needs an integer `exit_code`), `declined`, `expired` or `failed` | `200 {ok:true,changed}`. Finds the thread by `request_id` (its `sudo_index`) and calls `applySudoState`; a repeat, an older or equal state changes nothing and is still `200`. `409` for an unknown `request_id` (the machine retries later), `400` for a bad body, `401` without the machine secret |
| `POST /machine/events` | `{thread_id,session,type,...}` | `{ok:true}`, `202` |
| `POST /machine/board` | `{calling_session,action,group?}`; machine-secret authenticated | Only a live ordinary thread lead on an unarchived thread may call it (otherwise 403 `only a thread lead may do that`); unsupported action returns 400 `unsupported board action`. `groups` returns `{ok:true,groups,group,group_explicit,can_auto_place}`. `place` returns `{ok:true,placed:true,group,group_name}` or `{ok:true,placed:false,reason,group,group_explicit}` (`reason` is `no-groups` or `already-set`); an unknown group returns 404 |
| `POST /machine/session` | `{calling_session,action,...}` | the hub-authorized session result |
| `GET /settings` | — | `{settings_revision,command_expiry_minutes,project_verification,project_repo_law,project_pr_ci_wait,project_ci_seen,models,model_options,heads_up,permission_mode,codex_mode,shared_tools_repo,aside_access,tool_steps,review_families,reserved_provider,other_agents,provider_orders,compaction_limits,lead_tier_notice_dismissed,legacy_lead_diffs,project_leads,escalation,escalation_text,templates,in_use,style,style_version,projects,default_project_folder,saved_dirs,disconnected_projects}`; `command_expiry_minutes` is the waiting command expiry in minutes (default 60; 0 means never). `disconnected_projects` is an array of `{machine,path}` identities hidden from discovery; adding the folder again reconnects it. `project_repo_law` maps repository paths to configured relative law files; `project_verification` maps project paths to `quick` or `skip`; an omitted path defaults to `full`; `project_pr_ci_wait` maps projects to `wait` or `no-wait` (omitted means `auto`); `project_ci_seen` maps observed repository paths to `true`; `projects` is `projects.json` plus every saved directory's path; templates include `in_use`, `live_sessions`, and `scope_missing` when a saved project is no longer listed; `model_options` has `claude`, `gpt` and `kimi` lists of `{value,label}`, Kimi's read from the `[models."<alias>"]` tables of `~/.kimi-code/config.toml` on the hub's machine (`WHEELCHAIR_KIMI_CONFIG` overrides the path) plus any pinned Kimi model not in it; `gemini` entries also carry `efforts` (the model's levels, `[]` for none) when known |
| `PUT /settings/models` | `{provider:"claude"|"gpt"|"gemini"|"kimi"|"openrouter",slot,model|null,effort?}` | `{models}`; `slot` is `light`, `standard`, `heavy`, `critical`, `lead`, or `sub-lead`; model IDs are at most 64 characters except Kimi aliases (one `/`, each side at most 64) and OpenRouter; effort is by provider: GPT `low`, `medium`, `high`, `xhigh`; Claude, Antigravity (`gemini`) and OpenRouter `low`–`max`; OpenRouter IDs use `vendor/model` with an optional `:variant`, at most 128 characters; Kimi takes no effort (any `effort` returns 400); omission clears it. For Antigravity, `<base>-<level>` of a model listed in levels is saved as the base with that level (an `effort` given wins), and an effort the model is known not to have returns 400 (`<model> has no <effort> level; it has <levels>` or `<model> takes no effort`) |
| `GET /settings/projects` | — | `{settings_revision,multi_repo_projects,project_verification,project_repo_law,project_pr_ci_wait,project_ci_seen,default_project_folder,saved_dirs,disconnected_projects}`; reads the saved settings without querying model or agent account status |
| `GET /settings/revision` | — | `{settings,diagram,shared_keys}` per-boot revision tokens (`<bootId>:<sequence>`); reads in-memory state only |
| `POST /settings/models/heads-up` | `{action:"switch",tier,model}`, `{action:"skip",model}`, or `{action:"reset"}` | `{models,heads_up}` |
| `PUT /settings/project-verification` | `{project,verification}` where `project` is a non-empty string and `verification` is `full`, `quick` or `skip` | `{project,verification,project_verification}`; `400 {error:"invalid project or verification level"}` for an invalid path or level. Saving `full` removes that project override, so it uses the default. |
| `PUT /settings/project-repo-law` | `{project,path}` with a non-empty repository project path and relative file path | `{project,path,project_repo_law}`; `null` or an empty path clears the setting. Invalid project or file paths return `400 {error}`. Changes notify live leads and sub-leads on active affected threads. |
| `PUT /settings/project-pr-ci-wait` | `{project,mode}` with a non-empty project and mode `auto`, `wait`, or `no-wait` | `{project,mode,project_pr_ci_wait}`; `auto` removes the override; invalid input returns `400 {error:"invalid project or PR wait mode"}`. |
| `PUT /settings/preferences` | `{command_expiry_minutes?:number,assistant?:"off"/"on",project_leads?:"off"/"on",permission_mode?:"auto"/"bypass",codex_mode?:"sandboxed"/"unrestricted",shared_tools_repo?:string/null,aside_access?:"read-only"/"full",tool_steps?:"show"/"hide",review_families?:"both"/"claude"/"gpt"/"gemini"/"kimi"/"openrouter",lead_name_list?:"greek"/"nato"/"stars"/"people"/"custom",lead_names?:string[],other_agents?:{lead?,"sub-lead"?,assistant?,"project-lead"?,reviewer?,verifier?,mapper?,designer?,researcher?,scout?,"scout-heavy"?},provider_orders?:object,compaction_limits?:object,lead_tier_notice_dismissed?:boolean,default_project_folder?:string,escalation?:{first?,max_effort?,max_tier?,ask_before?}}` | saved preference values including `command_expiry_minutes` (`0`, `15`, `30`, `60`, `240`, or `1440`, `400` otherwise; changes apply to cards already waiting). `shared_tools_repo` is `owner/repo` or null; including `provider_orders`, `compaction_limits`, `lead_tier_notice_dismissed`, `default_project_folder`, `escalation` and `escalation_text`; `compaction_limits` merges provided compaction-capable provider keys (`null` or integer within that connector's `[min, max]`, `400` otherwise); if starting the assistant fails after saving On, the successful response also includes `assistant_error` with the reason; `default_project_folder` is trimmed, `""` clears it, otherwise it must be absolute, exactly `~`, or start with `~/` (`~user` → `400`); it is not checked against a machine |
| `GET /new-thread?machine=` | — | `{machines,machine,default_folder,saved,found,found_error?,previous}` for `machine` (default `hub`; unknown → `404`). `machines`: `hub` first, then the names in `machines.json` except the hub's own hostname entry. `saved`: `saved_dirs` entries of that machine. `found`: that machine's `/v1/projects?folder=` when a default folder is set, else `[]`; its `folder_error` becomes `found_error`, and an unreachable or older machine gives `found: []` with `found_error` `"<machine> is not reachable"` or `"<machine> needs updating"`, still `200`. `previous`: distinct `project` paths of threads on that machine (a thread stored under the hub's hostname counts as `hub`), newest first |
| `POST /settings/saved-dirs` | `{name,path,machine}` | `201 {duplicate:false,saved}` (that machine's entries), or `200 {duplicate:true,reason,project,saved}` when an existing project matches. `path` is checked on `machine` and stored as the expanded path the machine returned; this reconnects a disconnected project. `400` for a field error (a `name` of `.` or `..` is refused) or the check's reason (`"<path> <reason> on <machine>"`), `404` for an unknown machine, `409` when the name exists for that machine, `502` when the machine does not answer |
| `DELETE /settings/saved-dirs/:name?machine=` | — | `{saved}` for that machine (default `hub`); `404` for an unknown name; changes no thread |
| `POST /settings/templates` | `{name,role,scope,switches?,text}` | new template, including generated `id` and `in_use:false`; `scope` is `all`, a path in `projects.json`, or a saved directory path |
| `PUT /settings/templates/:id` | template fields and optional `in_use` | saved template; enabling one clears the other template for its role and scope |
| `DELETE /settings/templates/:id` | — | `{ok:true}` |
| `PUT /settings/style` | `{length,lists,terms,never_say,text}` | `{style,style_version}` |
| `POST /settings/style/preview` | unsaved style object | `{before,after}`; previewing never saves it |
| `GET /settings/prompt?role=&project=` | — | `{text}` with the exact composed starting instructions, using the hub root in its pointer |
| `GET /settings/diagram-sensitivity` | — | `{machines:{<machine>:{level,files}|{error}}}`; asks every configured machine's `GET /v1/diagram-sensitivity` in parallel, 5 s each. `level` is `ask`, `default`, `high` or `null` (its CLIs' files disagree or hold none); `files` is `[{harness,level|null}]`. A machine that times out, refuses the connection or fails is `{error:"did not answer"}`; a machine's own 4xx gives `{error:<its text>}`. Separate from `GET /settings` so no other caller waits on machines. The hub stores nothing |
| `POST /settings/diagram-sensitivity` | `{level:"ask"|"default"|"high"}` | `{machines:{<machine>:{level}|{error}}}`, forwarded to every machine's `POST /v1/diagram-sensitivity`; `200` when all succeeded, `502` with the same map when any failed (machines that succeeded keep the new level; posting again retries all); `400` for any other level. Same 5 s limit and error texts as the GET |

`Thread` has `id`, `project`, `cli`, `machine`, `stub`, `context`, `parent`,
`depends_on_parent`, `waiting_on_parent`, `sessions`, `cards`, `pinned`, `queues`, `sent`,
`worktree`, `branch`, `slug`, `archived`, `kept_files` (stored names retained on archive), and `handed_off` (`null` or `{at,head,stage}`); chat `thread.export` is `{ok,reason}`. It has optional `merge_noticed_url` and `merge_noticed_at` (the reported PR URL and its ISO notice time). Card records retain their card fields plus `id`,
`session`, `at`, `created_at`, `answered`, `answered_action`, `answered_value`, and `system`.
A closed `needs` card, or a question the lead resolved after an answer in chat, also has
`resolved_by` (a lead's session name, or `user` for a needs dismissal), `resolved_note` and
`resolved_at`; a lead closes one by posting a `resolve` card (`{card,note}`, never stored).
A lead can post a hidden `retract` card (`{card,note}`, never stored) for an open question,
offer, approval, lead needs or waiting sudo card. It marks the target `answered` with
`retracted_at`, `retracted_by` and `retracted_note`, removes its pin, and leaves it dimmed
in the conversation with its note. A waiting sudo request is cancelled first; a running or
finished request refuses retraction and reports its outcome as usual. An approval is pinned
until accepted Start building or retraction; a fresh approval replaces an open one. An offer
may be posted a second time after retraction, but a third is refused. The user's dismiss remains needs-only. `at` is the ISO time the hub stored the card.

A `sudo` card (lead only) is posted by an agent with `command`, `does` and `why` alone; the
machine service adds `request_id` (32 hex), `url` (`https://…`) and `editable` (array of strings)
before it reaches `POST /machine/cards`, and the hub requires all six, refusing a non-lead
poster, a repeated `request_id` or any other field (422). The stored card has `state`
(`waiting` on arrival; then `running`, `ran`, `declined`, `expired` or `failed`) and, once set,
`exit_code`, `output`, `truncated` and `reason`. The thread carries `sudo_index`, `{request_id:
card id}`, written in the same save as the card (`?view=list` leaves it out). Sudo retraction sets a cancelled card to `declined` in the card transaction without queuing a message. Other state
changes go through one function, `applySudoState` (`app/cards.js`): ranks `waiting` <
`running` < terminal, ignores `waiting` and any state not newer than the card's, and on the
first terminal state queues exactly one message to the lead in the same save (`[card <id>] sudo
ran: exit <n>` and the output, `declined`, `sudo expired`, `sudo failed: <reason>`). Presses on
a sudo card: `talk` (value `sudo request`) tells the lead `[card <id>] talk about: sudo
request` and leaves the card `waiting` and unanswered; `decline` is one synchronous call to the
thread's machine, `POST /v1/sudo/<request_id>/cancel`, ten seconds overall, whose answer (the
helper's status shape) goes to `applySudoState`: `declined` closes the card, a run result is
shown instead if Run won, `running` leaves it running. Nothing is saved before the answer; an
unreachable, timed-out, non-2xx or malformed answer is `502 "Couldn't reach <machine> to
decline. Try again."` with the card unchanged. Both presses are `409` once the card is no longer
`waiting`; any other action on a sudo card is `400`.

Accepted agent cards include a lead-only `title` card: it trims and word-cuts its `title`
field to 80 characters, renames the thread, and is never stored. `question.doc`, when
present, is one of `MAP.md`, `IDEA.md` or `PLAN.md`. The hub accepts an `offer` only when no
offer exists, or when exactly one prior offer was answered with `answered_value: "keep talking
first"`; otherwise it returns 422, `the offer was already asked`.

An aside turn records its resolved `model` and `effort` alongside `id`, `state`, and `message`; retries reuse them and history records the model actually used. Aside-changing routes return 409 when the thread is archived. Chat `asides` holds each aside without its history, plus `graphs: [{entry, path}]`, one per history entry that has a `graph`: `entry` is that entry's index in the aside's `history` (the `entry` the app's picture page takes) and `path` is the saved graph file. The create route returns the same shape. Lead assistant text items have a stable `id` of `<session name>#<index>`.

The thread record carries `pending_cancels`: aside turn ids archive cancelled that the machine hasn't confirmed yet; the hub retries them.

Chat `items` are `{type:"human"|"assistant"|"tool"|"context",text,at}`. `at` is the
ISO timestamp on that transcript line, so pages can interleave chat and cards in time order.
`human` card presses include `card:true`; context items include `context:"stub"|"restart"`.
Tool items are collapsed summaries; the transcript remains the authoritative detail.

`sent` records successful app submissions as `{to,text,source,at}`. A thread keeps its most
recent 500; older records append to `threads/<id>.sent.jsonl` in the hub state directory.

Session start resolves a provider cell through `codex/model.sh`. Lead, sub-lead, assistant, project lead, reviewer, verifier, mapper, designer and researcher use their `other_agents` tier; workers use their requested tier (`top` means Heavy). The tiers are `light`, `standard`, `heavy` and `critical`; `luna`, `terra`, `sol`, `astra`, `haiku`, `sonnet` and `opus` are accepted aliases. Every session receives the model and configured effort at its resolved tier. Regular thread leads stay pinned to their thread provider on restart; assistants, project leads and sub-leads evaluate their own provider ladder on each start.

`provider_orders` maps the nine standalone roles (lead, sub-lead, assistant, project-lead, reviewer, verifier, mapper, designer and researcher) to `lead`, `worker`, or a nonempty unique custom provider array. A custom lead-family array may end in `any`, which expands to the worker ladder. `lead_tier_notice_dismissed` records dismissal of the legacy pin notice; `legacy_lead_diffs` lists enabled providers whose legacy lead or sub-lead model or effort differs from the selected tier. Each diff has `provider`, `label`, `role`, `legacy_model`, `legacy_effort`, `tier`, `tier_model` and `tier_effort`.
Other agents `scout` and `scout-heavy` are tiers defaulting to `light` and `standard`. Lead and sub-lead role layers include the resolved scout model (Claude family alias or GPT/Gemini model ID), or say it is unavailable; sub-leads also receive the bigger-changes scout. Legacy sub-lead model cells inherit the lead cell until the next model save.

A start is a 409 ("machine service out of date") while that machine's `/v1/status` commit differs from the hub's.

Worker restart (`wc.js session start --role worker ... --replaces <session>`): the hub checks the named session is a worker in the same thread and not live, then starts the new worker in that session's `worktree` on its `branch`. A live session or a non-worker is refused with 400. The hub then asks the machine (`GET /v1/sessions`): if the old worker's tmux session is still listed as running, or running is unknown, or the machine cannot be reached, the start is refused with 409, because the hub's record can say ended while the old worker still runs and both would write one worktree.

### Accounts and usage

`GET /settings` includes `settings_revision`, captured before its settings snapshot is read, and `reserved_provider` (the provider label or null, based on accounts signed in on any machine), `review_families`, `accounts` (each entry includes `display_name`, projected as `name` or `<name> (<id>)` when another account under the same `provider` shares that `name`), `lead_order`, `worker_order`, `within`, `leave`,
`notify_below`, `save_for_leads`, `margin`, and `held_back` (an object with boolean
`worker`, `reviewer`, `verifier`, `mapper`, `designer` and `researcher` keys, all defaulting to true). `POST /settings/accounts` accepts
`{provider, name, plan}`; a second Antigravity account is refused with 400; `PUT /settings/accounts/:id` accepts `{name?, plan?, weight?, paused?}`;
`DELETE /settings/accounts/:id` removes an account, a provider's default (the CLI's own login) included; a removed default stays removed until `POST /settings/accounts/default-<provider>/restore` adds it back (400 when it is already there or Antigravity already has an account, 404 for an unknown provider). `PUT /settings/balancing`
updates the balancing keys and returns `reserved_provider`; an old saved file’s boolean `save_claude_for_leads` carries over to `save_for_leads`. `PUT /settings/preferences` accepts `review_families` as `both`, `claude`, `gpt`, `gemini`, `kimi`, or `openrouter` and returns it. Invalid values return 400.

`GET /usage` returns `{providers}` with each provider's forecast and account readings,
machine sign-in states, placement reason and live session count. The `openrouter` provider has no usage windows and is never out of room, amber or alerting; instead it carries `spend: {today,last_7_days,last_30_days,incomplete}` in US dollars, summed fresh on each call over every OpenRouter account on every known machine from `GET /v1/spend` (nothing is stored). `incomplete` is true when any machine is unreachable, answers 404 or returns a malformed body. OpenRouter sign-in is key only: its login state is `waiting` with `url: null` and `wantsCode: true`, the key goes through the code route, and that route can answer `409` ("the sign-in screen has moved on; start again"). `GET /usage/alert` returns
`{dot}`; `POST /usage/seen` marks current provider alerts seen for their refill week.
`POST /accounts/:id/signin` accepts `{machine}` and starts sign-in on that machine.
`GET /accounts/:id/signin/:machine` returns its state; `POST .../code` sends `{code}`;
`GET .../pane` and `POST .../keys` provide the login terminal. Unknown accounts or machines
return 404. Sign-in requests point to **Settings → AI providers → Accounts → Sign in** for the named account and registered machine.

Reviewer starts accept optional `round` (a positive integer), exposed in session data; `wc.js session start --round <N>` supplies it. Other roles and invalid values are refused before attempt deduplication, and a retry preserves the stored round.

Leads and sub-leads may start and stop researchers; researcher starts do not accept `provider` or `not_provider`. Session starts through `POST /machine/session` accept `role`, `tier`, `brief`, `attempt_id`, and optional `provider` or `not_provider` (`claude`, `gpt`, `gemini`, `kimi`, or `openrouter`) for workers, reviewers and verifiers. The flags are mutually exclusive; the reserve follows the first signed-in provider in lead order. A worker preference for a provider with no signed-in account is dropped with a note; a signed-in preference remains strict, subject to the reserve margin. Reviewer and verifier constraints are preferences when `review_families` is `both`. For a single-family setting, those flags are ignored and the chosen family is used or waited for; if it is signed out or its model is unused, placement falls back to the role ladder with a note. A single signed-in family under Mix families receives the same eligibility check. The obsolete `cli` field is ignored. The response has `session` and may have a `note`. Sessions carry `provider` and `account`; a waiting session has `status: "waiting"`, `waiting_until`, `waiting_reason`, `waiting_provider` (the pinned provider for a regular thread lead, the first enabled provider in the effective `provider_orders.lead` ladder for a new lead (or its assistant or project-lead ladder), the single candidate set to `Not used`, or null), optional `waiting_for_sign_in` (`true` on the waiting lead when confirmed sign-in is the waiting diagnosis). Its identity and queue survive promotion. The hub keeps the pending start input and sign-in occurrence metadata private.

For Kimi, the sign-in diagnosis requires confirmed absence of the configured named account slot. Existing Kimi setups with unknown credential evidence follow the ordinary wait when no occurrence is active. A confirmed sign-in wait creates a system `needs` card naming the provider, qualified account name and registered machine label. The hub keeps one occurrence across concurrent retries and restarts. Dismissal closes the card and leaves the occurrence and waiting reason active. At retry entry, local Settings can clear an ineligible account or refresh the card's label. Selection evidence can clear the occurrence on confirmed sign-in or other conclusive clearance, or replace it when a different account becomes the instruction. Temporary unknown evidence preserves it. Promotion, stop, cancellation and other terminal transitions close the card in the same save.

When Personal assistant is on, a request on an eligible ordinary thread records one notice per card occurrence. An initial request supplies the waiting notice, and a later diagnosis creates a specific notice. Existing notices remain in history when the request closes.

`POST /machine/session` with action `leads` and boolean `all_projects` returns `{leads}` with same-machine peer and linked-thread summaries; only leads may call it. With `all_projects`, other reachable projects also appear in a limited summary.

`POST /machine/session` with action `list` (and `wc.js session list`) returns `{sessions, review_families, verification, pr_ci_wait}`. `pr_ci_wait` contains `mode` and either `ci_seen` for a single repository or sorted `ci_seen_repos` aliases for a multi-repository thread. `wc.js session list` and `session start` print a compact view by default with name, role, provider, model, status, live, ready, started_by, attempt_id, round, title, branch, and worktree; `--full` prints the raw response.

`wc.js diff size <feature-branch> <worker-branch> [--tricky]` runs locally with read-only git and prints JSON fields `lines`, `band`, `excluded_paths`, and `scout_diff`. Bands are `scout` below 200 lines, `bigger-scout` from 200 through 800, and `self` above 800 or with `--tricky`.

Researcher reports use the last assistant message from the hook or transcript, create a result card and are delivered to the starter. If the starter lead or sub-lead is no longer live, delivery goes to the current live session of that role when available; reviewer and verifier delivery remains addressed to the original starter.

Machine events may carry a `reading`, including Codex `turn-ended` events; they include `usage` with a reading, `limit-hit` with `limited_until` and `error`, and `turn-failed` with `error`. A limit-ended turn never delivers a report: a future limit holds delivery until reset, while an already expired limit queues `Continue.` immediately, in both cases at the front of the queue. A failed turn releases the queue and informs the starter without delivering a partial reviewer, verifier or researcher report; a failed lead turn creates a needs card.

A sub-lead starting a worker may pass `--effort <e>` to `wc.js session start`; the
`POST /machine/session` start body carries it as `effort`. Other starts with effort receive
400 `effort can only be set for a worker`. Claude and Gemini accept low, medium, high, xhigh, max;
a GPT worker accepts low, medium, high, xhigh and refuses max with 400 `GPT's highest effort is xhigh`.
Other invalid values receive 400 `effort must be one of …`. Worker tiers above Settings'
`max_tier` receive 400 `tier <t> is above the highest tier in Settings (<max>)`; requested
effort above `max_effort` receives 400 `effort <e> is above the highest effort in Settings (<max>)`.
Aliases resolve before the tier check. A GPT max ceiling counts as xhigh. Pinned efforts are
not checked against the ceiling, and explicit effort overrides the pin. The tier check runs before a provider is chosen or a wait is queued; effort checks run once the provider is chosen, before preflight. The ask-before switch is guidance, not enforced.

Escalation preference values are `first: effort|model`, `max_effort: high|xhigh|max`,
`max_tier: standard|heavy|critical`, and `ask_before: never|critical|any`. Partial updates
are accepted; invalid keys, values, and non-object inputs receive 400.


The list view's thread summaries and the chat response's `thread` include canonical
`status: {key, label, group, tone, needs_you, needs_count, working, merged, done, plan_status}`.
`key`, `label`, `group`, and `plan_status` may be null; `tone` is an empty string or
`blue`, `amber`, or `green`. The list retains `done_card` and the legacy small-fix-only
`progress_stage`. Feature rows include `status`, `label`, and `plan_status`.

### Agents and lead names

`GET /wheelchair/api/agents` returns `{leads, machines}` for unarchived threads with a lead session, plus archived package coordinators with a lead session record; archived coordinator entries carry `archived: true`, `archived_at` and `updated_at`. Each lead has `thread_id`, `thread_title`, `lead_name`, `machine`, `project` (basename of the thread's project), `stage` (`idea`, `planning`, `review`, `ready`, `building`, `verifying`, `verified`, `done`, `merged`, or `null` for slugless threads with no active stage; package items can also use `awaiting_done`), `finished` (no live session), `finished_at` (latest `ended_at`, when finished), `asides` (open asides: `{kind:'aside', id, number, display_title, state}`, state `working` or `idle`), `counts` (`total`, `working`, `waiting`, `not_started`, `finished`, `idle`, over the lead and its descendants; a lead that needs the user counts as waiting), `session` (the newest lead) and `children`. Every session node keeps all sessions, finished ones included, omits `token`, `brief`, `steps`, `pending_ends`, `turns` and `step_counts`, and adds `display_title` (the start title, else the brief's first line, else the role; the thread title for a lead), `result_summary` (non-lead sessions with a result card: the newest one's summary; absent otherwise), `state` (`not-started`, `finished`, `needs-you` (lead only), `waiting`, `working`, `idle`), `waiting_on` (`{name, label}` when it messaged its starter and has had no reply, `{names, label}` for live unfinished children, else `null`), `has_brief` and `children`. Each lead also has `rounds.review`, keyed by review pass, with `found` and optional `clean: true` from the latest fixing or clean progress card for that pass, including replaced cards. Reviewer nodes with a result summary have `report: {findings, first}` parsed from finding lines. Finished nodes have `finished_at` from `ended_at`, the newest result card time, or their creation time, in that order. Machines carry `machine`, `reachable`, `last_seen`, and `hub`.

Internal agents appear only in the Agents tree, beneath the managed session that observed them. Each child has `kind: "internal"`, an opaque stable `key`, `title`, `status`, `started_at` and empty `children`. The public states are `working`, `finished` and `unknown`. A child contributes to the total and to the applicable working or finished count. `counts.unknown`, when present, counts children with no reported status. Internal children have no session name and do not affect the managed-session navigation badge.

Threads include `lead_name`, retained until and after archive; archived threads release the name for reuse. Settings `lead_name_list` picks where names come from: `greek` (the default), `nato`, `stars` (one-word proper star names), `people` (popular US first names) or `custom`, which uses `lead_names`. A saved file from before the choice existed reads as `custom` when it has names. `lead_names` is an array of up to 1000 unique case-insensitive names, trimmed to 1–40 characters, with blank entries discarded; the Settings page fills it from an uploaded text file. `custom` with no names uses Greek letters. Sending `lead_names` without `lead_name_list` keeps the older meaning: names switch to `custom`, and an empty list switches `custom` back to `greek`. A new lead gets a random free name from the list; only when every plain name is held does it draw from "<name> 2", then "<name> 3". New session records include the resolved `model` and `effort` (which may be null). Older sessions may omit them.

Artifact cards use `kind: "artifact"` and an `artifact` basename in the plan's `artifacts/` directory. They accept optional `format` (`graph`, the default, `form`, `html`, or `mockup`). Mockups require integer `width` and `height` from 200 to 2560; other formats refuse them. Image cards from leads and sub-leads contain `path` and `title` and may include `mockup: {artifact, width, height}` for the thread plan, with the same dimension limits. Legacy `diagram` cards and their `graph` field, including `image.mockup.graph`, remain accepted for compatibility with `graphs/`. Mockup files must be regular HTML files of at most 2 MiB. Stored image cards also carry `file`, the basename supplied by the machine. Form, HTML and mockup artifacts register their plan but do not enter the graph registry. Archiving keeps file and image uploads posted by leads and sub-leads.

`POST /threads/:id/uploads?name=...` streams a raw file of at most 25 MiB to the lead's
machine and returns `201 {path}`. A lead waiting for room or starting counts as live: the hub passes `vouched=1`, so the machine does not judge the lead itself. An unopened stub also accepts uploads. It returns 409 for an archived thread or when neither a live lead nor an unopened stub is present,
and 413 for a missing or excessive Content-Length. `GET /threads/:id/files/:file` streams a
machine file whose name matches `[0-9]+-[A-Za-z0-9._-]+` and preserves its content headers.
Successful image previews in open, ordinary threads can be cached for five minutes in the
signed-in browser, keyed by its cookie. Direct file opens and downloads use `no-store`.
`GET /threads/:id/artifact?file=...json[&dir=artifacts|graphs]` reads an archived artifact as JSON; `GET /threads/:id/artifact-html?file=...html[&dir=artifacts|graphs]` reads archived HTML with the static sandbox CSP. The optional `dir` selects exactly one plan directory and defaults to `graphs` for legacy bookmarks; other values return 404. `GET /threads/:id/graph` and `GET /threads/:id/diagram-html` are compatible aliases and also accept `dir`.
Outside the API prefix, `GET /wheelchair/artifact-form?path=<absolute>` reads unchanged JSON (up to 2 MiB) and `GET /wheelchair/artifact-html?path=<absolute>` serves static HTML with the same CSP. Both require a file directly inside a registered plan's `artifacts/` or legacy `graphs/` directory. `/wheelchair/diagram-form` and `/wheelchair/diagram-html` remain compatible aliases.
Archive leaves the thread open with a system needs card if the machine reports that upload
removal failed; its response includes `uploads_removed` and, on failure, `uploads_error`.

Quiet-turn detection persists `owes_reply`, `quiet_stage`, `quiet_check_at`,
`quiet_starter_at`, and `quiet_card` on sessions. The hub options `quietGraceMs` and
`quietEscalateMs` (or `WHEELCHAIR_QUIET_GRACE_MS` and `WHEELCHAIR_QUIET_ESCALATE_MS`)
set the grace and escalation intervals in milliseconds; defaults are 30000 and 600000.

### Managed-turn recovery

Regular Codex project thread leads (`!special(thread)`, `role: "lead"`, hub connector `managedTurnRecovery: true`) enroll ordinary queued deliveries via `POST /v1/managed-turns/:name/submit` with `{ text, submit_id, guard? }`. On an unguarded first send, an old machine's `404 "not found"` or `501 "managed turns unsupported"` falls back to legacy `POST /v1/sessions/:name/submit`; timeouts, ambiguous errors, and guarded sends never fall back. A response with `generation` saves `managed_turn_generation`; omitting `generation` (e.g., unavailable baseline) clears it.

When `retryQueues` finds a live, ready, non-held session with `turn_ended: false`, a saved `managed_turn_generation`, and a non-empty queue, it settles any expired `limited_until` (`Continue.` queued at front) and polls `POST /v1/managed-turns/:name/recover` with `{ generation }`. A returned `completion` is applied under the thread lock only if the session still holds the matching `managed_turn_generation` and `turn_ended === false`: it records `managed_turn_guard: { generation, delivery_id }` for the next send, enforces ordinary `limited_until` holds without starting a new automatic live account switch, and preserves existing genuine-event switching.

A guarded submit's `409 "managed turn guard temporarily blocked"` keeps the guard for retry; `409 "managed turn guard superseded"` marks it superseded until a newer genuine end or idle boundary. Definite first-attempt pre-paste refusals (`ECONNREFUSED`, `400`, `404`, `409` guard refusals) clear a newly assigned `submit_id` so **Take back** stays available; ambiguous outcomes retain `submit_id` and private `_managed_retry` (`session`, `text`, `style_version`, `ambiguous`, `managed_ambiguous`) to reuse the accepted payload and style version on retry. Genuine ends with `generation` record it in `handled_managed_generations` (last 20) so a delayed submit acknowledgment settles the queue and `sent` history once without re-marking `turn_ended: false`. `Send now` and compaction clear `managed_turn_generation`. Public queue and session projections (`publicQueues`, `publicSession`) strip `_managed_retry`, `managed_turn_generation`, `managed_turn_guard`, and `handled_managed_generations`.

### Agent activity and context

Each Agents API session node includes `context` (`{percent, at}` or null) and `activity`: `counts` for files, shell, helpers, web, starter and thinking; `trail`, the last five step kinds with adjacent repeats collapsed; `current` (`{kind, label, since, id}` for a running step, or Thinking without an id) or null; and `latest`, up to four `{label, at, state}` entries newest first. Failed labels begin with `Failed: `.

`POST /api/machine/events` accepts `step` events with `phase: start` and `step: {id, kind, label, key, started_at}`, or `phase: end` and `step: {id, ended_at, failed, clean}`; and `context` events with `context: {percent, at}`. These events do not deliver queued messages or change turn or hold state.

Each node has `question`, null or `{asked_at, to, trail, card_id}` for its latest unanswered asking message. Trail entries are `{who, at, text}` (first line, at most 80 characters); `card_id` identifies the open lead question when present. Each lead record has `question_paths`, arrays of session names from asker to lead for open passed-on question cards.

Message cards accept optional `asks` (boolean) and `passes_on` (string); question cards accept optional `passes_on` (string). A `passes_on` id must name an asking message in the same thread. Asking messages are delivered as `[wc:from <sender>] [question <id>] <text>`.

Handoff recovery: `POST /threads/:id/undo-handoff` starts or retries an undo;
`POST /threads/:id/retry-handoff` retries a saved operation; and
`POST /threads/:id/cancel-handoff` cancels before the claim is known to have landed.
They return `{outcome, id, note?}` or `409 {error}`. The thread view's `handoff_op`
is null or `{kind, last_error, can_cancel}`. A saved undo's handoff banner uses
`state: "undo-unfinished"` with `last_error` and `can_cancel`.

The threads list includes `revoke_notices: [{thread_id, sha, text}]` for failed
cancelled-claim revocations. `POST /handoff-revokes/dismiss` accepts
`{thread_id, sha}` and removes a matching failed notice.

`POST /threads/import?machine=<machine>&project=<project>` accepts a raw handoff file (at most 10 MB). It returns `{outcome, id, note?}` with outcome `created`, `advanced`, or `opened`; invalid files return 422, conflicts return 409, and oversized bodies return 413.

Handoff exports use version 4, carrying optional coordinator `package` and member `package_of` links. Stage `package` permits a null thread slug; versions 1–3 still import, and version 1 history is normalized to `who: user`.

The archived and live HTML artifact routes (including their aliases) accept `download=1` to serve an inert attachment under the HTML file’s own name.

### Assistant actions

`POST /api/machine/assistant` requires the machine secret (401 without it) and a `calling_session` naming the live personal assistant lead. The setting must be on (403 otherwise or for another caller). The body carries `action` and its arguments; refusals return their HTTP status and `{error}`. The assistant thread cannot be targeted.

- `settings` accepts optional `include_history` (boolean); lesson history is omitted by default.
- `setting` accepts `target` and `payload`. Targets: `preferences`, `style`, `diagram-sensitivity`, `background`, `harness`, `account-add`, `account-update`, `account-remove`, `account-restore`, `balancing`, `model`, `models-heads-up`, `template-create`, `template-update`, `template-delete`, `lessons-update`, `lesson-restore`, `lesson-keep`, `lesson-waiting`. Invalid targets or payloads return 400; unauthorized assistants return 403; conflicts such as a stale background revision return 409. A partial `diagram-sensitivity` failure returns HTTP 200 with `{ok:false,error,result:{machines}}`.
- `projects` returns machines and their available project paths and names.
- `threads` accepts `archived`; `thread` accepts `thread` and adds open cards, lead queue text and recent chat. For unopened stubs it also returns `context` and, when files were uploaded, hub-verified `attachments` paths; policy redaction may omit either.
- `start` accepts `machine`, `project`, `message` and optional `title`; `message` accepts `thread` and `text`.
- `press` accepts `thread`, `card`, `press_action` and optional `value`; `restart` and `archive` accept `thread`.

Writes are sent once by `wc.js assistant`; reads retry hub unavailability. Start and message return their own `ok` shapes, while press, restart and archive return `{ok:true,result}` with the browser route's public result. Assistant messages, card answers, restarts and archives carry attribution.

### Background preferences

`GET /settings/background` returns `image_id`, `media_type`, `opacity`, `revision`, `image_url`, and `missing_image`. `GET /settings/background/image/<id>` serves only the current image. `POST /settings/background/upload?revision=<n>&opacity=<n>` accepts a raw PNG, JPEG, WEBP, or GIF (at most 25 MiB) with its matching Content-Type. `PUT /settings/background` accepts `{revision,image_id,opacity}`; null image_id removes the image. Writes compare revisions and return 409 with current metadata on conflict. JSON writes are limited to 4 KiB. All routes use normal browser authentication and origin checks.

A state directory supports one running hub writer. Tests must use independent state directories except for sequential restart tests, which stop the first server before reusing its directory.

### Theme settings

`GET /wheelchair/api/settings/theme` returns `{ mode, preset, accent, custom, revision }` with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`. Mode is `system`, `light`, or `dark`; preset is `default`, `midnight`, `forest`, `amber`, `rose`, `slate`, or an ID in `custom`; accent is `null` or a six-digit lowercase hex color. `custom` contains up to 24 uniquely identified themes, each `{ id, name, dark, light }`. IDs match `^custom-[a-z0-9][a-z0-9-]{0,24}$`, names are trimmed, 1–40 characters and contain no ASCII control characters, and each palette has exactly `accent`, `bg`, `ink`, `line`, and `panel` as lowercase six-digit hex colors.

`PUT /wheelchair/api/settings/theme` accepts either the exact five-key object above or the legacy four-key object `{ mode, preset, accent, revision }`, which preserves the current custom themes. Names are trimmed and uppercase hex is accepted and stored lowercase. The request body is limited to 32 KiB. The revision must match the current revision; changes increment it, while an unchanged save leaves it alone. A conflict returns 409 with `{ error: "Theme changed elsewhere", ...current }`. Invalid input returns 400, oversized requests 413, and unreadable settings 500, each with an `error` message.

### Updates

`GET /wheelchair/api/settings/updates` returns the hub machine update status, preferences, active turns and updates revision. `POST /wheelchair/api/settings/updates/check` checks the selected channel. `POST /wheelchair/api/settings/updates/run` checks and starts an update, accepting `{ "force": true }` to confirm updating during active turns. Machine refusals retain their HTTP status and error body. Update preferences are set through `PUT /wheelchair/api/settings/preferences` as `auto_update: { enabled, channel }`, with channel `release` or `main`.

### Project lead actions

`POST /api/machine/project-lead` shares the `threads` and `thread` response fields described above, scoped to the project. Its `board-move` action accepts `moves` objects with `thread`, optional `lane`, `group`, and `if_auto`. When `if_auto` is true, a move requires a named group and no `lane`; it places only an unopened stub still ungrouped and not explicitly pinned, leaving `group_explicit` unset or false. It cannot use `group` set to `none` or `ungrouped`.

Machine `internal_agent` events use the authenticated durable envelope and `payload: {child_id, label?, state, at, run_id?}`. State is `working`, `finished` or `unknown`. The source evidence supplies the timestamp in `at`. Tracking loss uses `{state: "untracked", at, child_id?}` and the observation time. An omitted child identifies session-wide loss. Valid duplicate and stale events, and invalid payloads, receive a successful acknowledgment. Ordinary session responses omit child identities and lifecycle records.

### Hook timing diagnostics

When `POST /api/machine/events` applies a `turn-ended`, `turn-failed`, or `limit-hit` event that carries `hook_timing` metadata and saves the thread state, the hub captures `applied_at` (ISO-8601 UTC) before attempting any queued submit and logs `hook_timing applied <JSON>`. Stale, ignored, or duplicate events under existing hub checks never emit an applied timestamp.

- **Lifecycle isolation**: Provider identifiers (`provider_thread_id` as UUID, `provider_turn_id` as UUID or bounded decimal `^\d{1,32}$`, `provider_session_id` as UUID) remain inside `hook_timing` metadata and never alter or collide with top-level `turn_id`, `delivery_id`, or other lifecycle fields. Diagnostic timing output uses an explicit field allowlist (`stage`, `session`, optional `delivery_id`, `applied_at`, `trace_id`, `bridge_started_at`, `machine_received_at`, `receipt_source`, `provider`, `provider_event`, `provider_thread_id`, `provider_turn_id`, `provider_session_id`), omits invalid optional IDs, and never includes transcript text or payload content.
- **Asynchronous logging and log access**: Hub applied breadcrumbs are written through bounded, deferred asynchronous logging to the existing local viewer service log (`journalctl --user -u wheelchair-viewer.service -g 'hook_timing applied'` on Linux; `~/Library/Logs/wheelchair/viewer.log` matching `hook_timing applied` on macOS), with existing host retention. Machine receipt breadcrumbs (`hook_timing receipt <JSON>`) appear in `journalctl --user -u wheelchair-machine.service -g 'hook_timing receipt'` on Linux or `~/Library/Logs/wheelchair/machine.log` on macOS, and bridge breadcrumbs (`hook_timing bridge <JSON>`) are emitted on Linux only via `logger -t wheelchair-hook` (`journalctl -t wheelchair-hook -g 'hook_timing bridge'`). No synchronous `stderr` writes occur on the delivery path, and log drops or sink delays never delay event acknowledgement or queue release.
- **Correlating breadcrumbs**: Join early `hook_timing bridge` and `hook_timing receipt` records by `trace_id` (bridge records have no `delivery_id`, and a `direct` `receipt` record may have no `delivery_id`). A live post and a raw spool fallback can carry different `delivery_id`s under the same `trace_id` and be accepted independently under existing hub rules; to measure `machine_received_at` to `applied_at`, use the receipt carried by the `applied` record for its exact prepared `delivery_id`, or a `receipt` record with a matching exact `delivery_id` (never join across different `delivery_id`s).
- **Carried fields and contact certainty**: If independent bridge or machine breadcrumbs were dropped or aged out, a matching `applied` record still supplies the carried `bridge_started_at`, `machine_received_at`, and `receipt_source` (`"direct"` or `"raw-spool"`) for its exact prepared `delivery_id`. The earliest `machine_received_at` observed for a `trace_id` is first observed contact; a `direct` receipt (from machine logs or carried on the `applied` record) establishes direct first contact for that bridge post. If only a `raw-spool` receipt survives (raw-first-observed), an earlier unrecorded live receipt may have occurred, so first contact and `bridge_started_at`-to-first-contact remain unknown.
- **Clocks, machine work, and Codex lookup**: Compare wall-clock timestamps directly on the same host and treat cross-host differences as approximate unless clocks are synchronized. `machine_received_at` to `applied_at` includes existing transcript copies (`copyTranscript`), usage reads, step flushing, and the live Codex step flush's spool drain. See [the machine API doc](../../machine/API.md#hook-timing-diagnostics) for bridge/machine breadcrumb details and the copy-pastable read-only Codex rollout `task_complete` lookup command.
