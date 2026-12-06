# MAP: internal subagents on the Agents screen

Checked against: `816d4642a2308738e718f5247bfe1638819355b8` (origin/main). Built from [app-agents-screen](../../maps/app-agents-screen.md) and [model-roles-scout](../../maps/model-roles-scout.md) (both rechecked at that commit) plus the machine/hub sources cited below.

## The flow today

1. A Wheelchair session is a `wc-*` tmux session running a CLI on a machine. When the model inside it calls an internal subagent (Claude `Agent`/`Task`, Codex `spawn_agent`), that call is only a tool call in the parent's own evidence stream. It never creates a tmux session, a session token, or a machine session record.
2. The machine learns of the call two ways. Claude: `PreToolUse`/`PostToolUse`/`PostToolUseFailure` hooks (matcher `*`, configured at launch, `connectors/claude/machine.js:74`) post to `/v1/agent/hooks` and become step start/end events (`connectors/claude/machine.js:105-111`). Codex: the service tails the bound session's rollout file every two seconds and parses `response_item` tool calls into the same step events (`machine/service.js:1389-1425`; `connectors/codex/steps.js:53-85`; `machine/API.md:127`).
3. Both classifiers put subagent calls in one bucket: `helpers`. Claude's `Agent`/`Task` and Codex's `spawn_agent`/`send_input`/`wait_agent`/`close_agent` all map to `kind: 'helpers'`, label `Asked a helper: <description or first line of prompt>` (`connectors/common.js:28`; `machine/lib/steps.js:29-30`). The step id is the tool-call id (`tool_use_id` / `call_id`); start carries the label, end carries `ended_at` and `failed`.
4. Step events travel the event spool to `POST /api/machine/events` on the hub (`machine/API.md:94-101`; `viewer/app/routes.js:876-879`; `viewer/app/hub.js:251`), are deduplicated by delivery id and step id, and land on the parent session's hub record: `steps` (bounded to 30 finished, 50 running) plus `step_counts` (`viewer/app/sessions.js:62-102,792-801,23-31`). A turn end closes any still-open steps (`viewer/app/sessions.js:49-61`; `machine/service.js:2107-2110`).
5. `GET /wheelchair/api/agents` builds the tree from thread session records: parentage comes only from `started_by` between `wc-*` sessions, and each node gets an `activity` summary (`counts`, `trail`, `current`, `latest`) computed from steps; the raw steps are then stripped (`viewer/app/agents.js:70-138,15-31,92`; `viewer/app/routes.js:239`).
6. The browser page polls every five seconds and draws the tree. The only place subagent evidence surfaces is the selected agent's side panel: the "Helpers" spot on the activity map and rows in "Latest" (`viewer/pages/agents.js:74-80,272,275-276`). There is no per-subagent node, name, or status anywhere.

```text
model in a wc-* session calls Agent/Task (Claude) or spawn_agent (Codex)
  -> hook event / rollout tail -> step {id, kind 'helpers', label} start...end
  -> spool -> POST /api/machine/events -> hub session record (steps, step_counts)
  -> /wheelchair/api/agents -> node.activity (raw steps stripped)
  -> side panel "Helpers" spot + Latest rows        [no tree node, no name, no status]

thread.sessions (wc-* names, started_by links) -> tree nodes with terminals
thread.asides   (kind 'aside', no name)        -> non-button boxes under the lead
internal subagents (tool-call steps only)      -> nothing of their own
```

## What each provider's evidence contains

**Claude** (hook-driven steps; `connectors/claude/machine.js:105-111`)
- Spawn: `PreToolUse` with `tool_name` `Agent` or `Task`; the label comes from `tool_input.description`, else the first line of `prompt` (`machine/lib/steps.js:30`).
- Completion: `PostToolUse` / `PostToolUseFailure` with the same `tool_use_id` → `ended_at`, `failed` true only on failure (`connectors/claude/machine.js:109-110`).
- Identity/title: free text only (description/prompt). No subagent id, type, or model field is read.
- Parentage: the hook command bakes in the parent session name (`connectors/claude/machine.js:71`), so every event is attributed to the parent session; nothing distinguishes the parent's own tool calls from a subagent's internal ones (see unchecked below).
- Restart/replay: ends arriving before their start wait in `pending_ends` (`viewer/app/sessions.js:92-96`); steps persist on the hub record; hook posts need the session token, so a machine-restarted (recovered) session — which has no token (`machine/service.js:675`) — stops producing events.
- Nesting: none; steps are flat per session.
- No repo fixture captures a real `Agent`/`Task` hook payload; coverage is classification-only (`machine/test/steps.test.js:10-44`).

**Codex** (rollout-tailed steps; `connectors/codex/steps.js`)
- Spawn: a `function_call`/`custom_tool_call` response item named `spawn_agent` (also `send_input`, `wait_agent`, `close_agent`) with a `call_id`; all four classify as `helpers` (`connectors/common.js:28`; `connectors/codex/steps.js:65-74`).
- Completion: the matching output item with the same `call_id` (`connectors/codex/steps.js:75-82`). Poll-style calls (`wait`, `write_stdin`) are not steps; they finish a yielded step, and a new operation cuts a yielded step uncleanly (`connectors/codex/steps.js:69-81`).
- Identity/title: free text from the call input via the same classifier; `wait_agent` and `close_agent` produce helper labels too, so lifecycle calls are indistinguishable from spawns today.
- Parentage: only the bound thread's rollout is tailed — `findTranscript` locates the file by `codex_thread_id`, which is bound from the first `[wc:role]` turn (`connectors/codex/machine.js:123,140-149,195`). A spawned agent's own rollout (if Codex writes one) is never read, so a subagent's internal activity and any nested spawns are invisible.
- Restart/replay: reader offset and open state persist in `sessions.json` (`session.steps_offset`, `session.steps_state`), resume after restart, and reset if the file shrinks (`machine/service.js:1404-1425`; `machine/API.md:127`).
- Nesting: none.
- No repo fixture contains a real `spawn_agent` line; `machine/test/fixtures/codex-steps/` covers `exec`/wait/poll chains only, and no fixture shows what a `spawn_agent` output carries (agent id? nickname?).

**Kimi** — per-agent wire logs exist on disk (`agents/<id>/wire.jsonl`), but only `agents/main/wire.jsonl` is bound (`connectors/kimi/machine.js:128`), and turn events are filtered to `agentId === 'main'` (`connectors/kimi/machine.js:232`; `connectors/kimi/hub.js:11`; tests `machine/test/kimi-turns.test.js:43`, `viewer/test/app-kimi-hub.test.js:49`). The fixture shows subagent *type* names in metadata (`subagentNames`, `profile.bind.subagents`) but no subagent events (`viewer/test/fixtures/kimi/ordinary.jsonl:3-4`). Kimi has no steps capability, so nothing subagent-related is ingested.

**Antigravity (agy)** — Stop hook only, no tool hooks and no steps (`machine/API.md:107`); no subagent signal in the connector or its fixtures. **Pi** — no subagent signal found. Both are uncovered today.

## Boundaries: telling terminal-less children from real sessions

- Machine: only `wc-*` names are managed — `managed()` 404s anything else (`machine/service.js:683-687`), adoption after restart only considers `wc-*` (`machine/service.js:646`), and `GET /v1/sessions` lists managed sessions plus read-only unmanaged tmux (`machine/service.js:2315-2316`). A terminal-less child has no tmux session, so it can never appear in any machine listing or be typed into or stopped.
- Hub: the Agents tree is built solely from hub thread records (sessions and asides); machine listings are used only for reachability (`viewer/app/agents.js:70-152`). Session actions (pane, submit, keys, stop, compact) resolve through thread records by name and then machine routes that 404 unknown names (`viewer/app/routes.js:1234-1247`; `machine/service.js:685`).
- Browser: tree actions key on `node.name` — terminal at `/wheelchair/api/sessions/<name>`, brief at `/api/sessions/<name>/brief` (`viewer/pages/agents.js:32-34,272`; `viewer/app/routes.js:1234-1247`). The existing terminal-less precedent is the aside: `kind: 'aside'`, no `name`, rendered as a non-button box with no terminal and no brief (`viewer/app/agents.js:136`; `viewer/pages/agents.js:170,204`). A subagent node that carries no `wc-` name and a marker like `kind` is distinguishable at every boundary by construction; the machine's `wc-` rule is a second, independent wall even if the browser mistakenly offered an action.

## Gaps and things not checked

- Whether Claude Code fires `PreToolUse`/`PostToolUse` for tools used *inside* a Task subagent, and whether those payloads carry any subagent identifier. If it fires them unmarked, a helper's internal tools already pollute the parent's step list indistinguishably. No repo evidence; needs a live capture.
- What a real Codex `spawn_agent` call and output contain (subagent thread id, nickname, prompt), whether Codex writes per-subagent rollout files that could be tailed, and whether multi-agent is even active under the app's launch flags (no explicit toggle, `connectors/codex/machine.js:159-164`). No fixture; needs a live capture.
- Whether Claude subagent activity appears in the parent transcript (e.g. sidechain rows): no `sidechain` handling exists anywhere in the repo, and `parseChat` does not filter it (`connectors/claude/hub.js:22-32`).
- Antigravity and Pi internal subagent behavior: no signals found in connectors or fixtures; not investigated beyond that.
- Live harness behavior of every provider was not invoked; all provider claims above are from source and fixtures only.

## Open technical questions

1. Identity: step ids (`tool_use_id`/`call_id`) are stable per call, but there is no tool-reported subagent name beyond free-text labels. Is a per-call node (one entry per `spawn_agent`/`Task` call, like a step promoted to the tree) the right granularity, and how should `send_input`/`wait_agent`/`close_agent` calls fold into their spawn's entry?
2. State: hub records hold steps on the parent session; asides hold terminal-less entries at thread level (`viewer/app/agents.js:136`). Which home should internal children have — promoted steps on the parent record, or thread-level records like asides — given steps are bounded (30 finished) and trimmed (`viewer/app/sessions.js:26-31`)?
3. Parent restart: if the parent session is restarted (new CLI session id), its old steps stay on the old record; should finished children follow the role's new session or stay on the dead node?
4. Kimi: is reading `agents/<id>/wire.jsonl` for non-main agents acceptable, given the wire format is version-gated only for `main` today (`connectors/kimi/machine.js:138-149`)?
5. Nesting: with no tool signal for grandchildren (Claude helper spawning its own helper, Codex subagent spawning another), do we flatten everything under the session or show direct children only?
6. Status truthfulness: a helper step's `failed` comes from the tool-call result, not from the subagent's own success; is "finished" without a reported outcome an acceptable state to show (IDEA.md allows showing status only "when the tool reports it")?

## Targeted tests

- `node --test machine/test/steps.test.js` — classifier tables including the agents vocab and Claude hook step mapping.
- `node --test machine/test/codex-steps.test.js` — rollout step parsing against `machine/test/fixtures/codex-steps/`.
- `node --test machine/test/steps-turn-end.test.js machine/test/kimi-turns.test.js` — turn-end flush; Kimi main-only binding.
- `node --test machine/test/service.test.js` — `readSteps` offsets and persistence (cases near `machine/test/service.test.js:1619-1652`).
- `node --test viewer/test/app-agents.test.js` — `buildAgents` tree, activity, asides, secret stripping.
- `node --test viewer/test/app-kimi-hub.test.js` — Kimi report ignores subagent turn ends.
- `npm --prefix viewer run test:browser` — `app-views.spec.js` (tree, activity, question paths, terminal) and `app-agents-decks.spec.js` (finished decks); both also run in Firefox (`viewer/test/firefox-specs.js:21,29`).
- Full machine suite via `bash machine/test/run.sh` before pushing, per the root router.
