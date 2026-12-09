# Thread agent activity map

Checked in worktree at `9766b0a68989c206a4ec925ff8902889c12b3193`; fetched `origin/main` at `ea3dd275ca8c55b87f94978ceb4976a59822085e`. The unchanged [Agents screen map](../../maps/app-agents-screen.md) was compared against origin/main for its listed files. The session, thread, progress, quiet and finished-tree maps have changes in their listed files since their checked commits; the relevant paths below were checked afresh in this worktree, so their old line references should not be assumed current.

```text
lead starts child -> hub records parent and title -> machine starts session
                       -> turn starts / Stop arrives -> hub records activity and liveness
                       -> Agents API builds family and states -> Agents page polls
                       -> compact chat exposes public sessions -> thread polls and shows lead
PLAN commit -> machine parses build tasks -> progress card spool -> hub pin -> thread
```

## Sessions, liveness and quiet turns

A caller's session start is authorized by role, deduplicated by attempt and records `started_by`, title, role and brief; waiting for placement is represented by a live but not-ready session (`viewer/app/sessions.js:545`, `viewer/app/sessions.js:567`, `viewer/app/sessions.js:2431`, `viewer/app/sessions.js:2453`). Session list and stop are handled by the same action route (`viewer/app/sessions.js:2417`); stopping calls the machine and sets `live = false`, `status = stopped` and an end time (`viewer/app/sessions.js:2538`). The machine's `/v1/sessions` list reports managed records and tmux `running` where available; an unavailable tmux check is not the same as an empty list (`machine/service.js:897`, `machine/service.js:4256`, `machine/service.js:4874`). The hub rechecks a missing session under the thread lock before marking it ended; failed machine polling leaves it alone (`viewer/app/sessions.js:2700`, `viewer/app/sessions.js:2728`, `viewer/app/sessions.js:2749`). An ended child sends its starter an app message; a known end reason also produces a visible system needs card (`viewer/app/sessions.js:2585`).

Delivery starts a turn by setting `turn_ended = false` and a timestamp (`viewer/app/sessions.js:1657`). Claude's Stop hook and Codex's turn-complete event translate to `turn-ended` (`connectors/claude/machine.js:319`, `connectors/claude/machine.js:367`, `connectors/codex/machine.js:572`); hub hook processing sets the end state and arms quiet detection (`viewer/app/sessions.js:1922`, `viewer/app/sessions.js:2210`, `viewer/app/sessions.js:2228`). Reviewer, verifier and researcher reports can mark a session finished even before its process is stopped (`viewer/app/sessions.js:690`). Thus process liveness, turn activity and task completion are distinct.

Quiet detection watches eligible live child roles owing a reply after a turn ends, excluding sessions awaiting children, permissions or other holds; it reminds the child, then its starter, then raises a system needs card (`viewer/app/quiet.js:7`, `viewer/app/quiet.js:67`). Defaults are 30 seconds grace and 10 minutes escalation; the queue retry timer runs the check (`viewer/app/hub.js:91`, `viewer/app/hub.js:171`). This is a missing-report safeguard, not a feed of active work.

## Agents screen and available data

`GET /agents` builds the tree from `started_by`, attaching orphaned or cyclic links safely to the lead; each public node gains a display title (explicit title, brief fallback, then role), activity, and a derived state (`viewer/app/routes.js:260`, `viewer/app/agents.js:14`, `viewer/app/agents.js:120`, `viewer/app/agents.js:128`). States include working, waiting on a starter or children, not started, idle and finished; `turn_ended !== true` is the working fallback after higher-priority states (`viewer/app/agents.js:149`). Activity includes current step or thinking, recent step labels and counts (`viewer/app/agents.js:21`). The page shows titles and status, hides finished entries by default, and polls Agents and Threads every five seconds (`viewer/pages/agents.js:143`, `viewer/pages/agents.js:303`, `viewer/pages/agents.js:307`, `viewer/pages/agents.js:746`).

Internal subagents are different from managed child sessions: their limited title, status and start time are projected under their owning session, with working, finished or unknown status (`viewer/app/internal-agents.js:4`, `viewer/app/internal-agents.js:153`, `viewer/app/agents.js:139`). The page explicitly says they run inside the parent and have no terminal (`viewer/pages/agents.js:146`, `viewer/pages/agents.js:161`). Previously working children become unknown when tracking is lost or the parent is no longer live (`viewer/app/internal-agents.js:153`). Raw internal records are stripped from `publicSession`, so compact thread chat does not already contain these projected nodes (`viewer/app/sessions.js:307`, `viewer/app/chat.js:445`).

## Thread and progress cards

The thread receives public sessions, cards and pins in compact chat, retaining only live sessions and leads in that projection (`viewer/app/chat.js:444`, `viewer/app/chat.js:480`). It polls `/chat?compact=1` every two seconds with conditional ETags; the shared poller pauses while hidden and refreshes when visible (`viewer/pages/thread.js:8`, `viewer/pages/thread.js:4243`, `viewer/pages/thread.js:4255`, `viewer/pages/thread.js:4601`, `viewer/pages/nav.js:3`). The thread's spinner specifically tests a live, ready lead with `turn_ended === false`, and hides for an archived thread (`viewer/pages/thread.js:760`, `viewer/pages/thread.js:4148`, `viewer/pages/thread.html:62`). It does not apply the Agents tree's derived child states or titles. A live session record can supply parent, role and turn fields, but the Agents projection supplies fallback titles, waiting derivation and internal children separately (`viewer/app/sessions.js:307`, `viewer/app/agents.js:14`, `viewer/app/agents.js:149`).

Progress is one of five pinned kinds and also appears in conversation (`viewer/pages/thread.js:9`, `viewer/pages/thread.js:1677`). Build cards render counts, segments and optional expandable task rows; review and verify render stage/phase text (`viewer/pages/thread.js:3251`, `viewer/pages/thread.js:3838`, `viewer/pages/thread.css:69`, `viewer/pages/thread.css:670`). Validation limits progress to build/review/verify, validates task shape and enforces stage-specific counts (`viewer/app/card.js:175`, `viewer/app/card.js:339`). The hub replaces the previous singleton pin, preserves build task snapshots in a particular lead update, and removes the pin on done (`viewer/app/cards.js:80`, `viewer/app/cards.js:100`).

A successful sub-lead commit naming one primary-worktree `docs/plans/<slug>/PLAN.md` reads the committed file and spools a build card (`machine/service.js:4149`). The parser publishes only while status is `implementing`, requires a valid Implementation Tasks table, and emits task rows only for 1–100 tasks (`machine/lib/build-progress.js:11`, `machine/lib/build-progress.js:26`). The hub preserves a pending choice, fills machines and deduplicates unchanged snapshots, and refuses to overwrite verify progress with a later build snapshot (`viewer/app/cards.js:307`). This snapshot describes plan tasks, not a general live session feed; its schema has no mapping, research or mockup stage (`viewer/app/card.js:175`).

## Earlier work

- [agents-screen](../agents-screen/PLAN.md:41) established the parent tree and waiting status. [agents-activity](../agents-activity/PLAN.md:42) added step activity and context to that screen; its historical provider scope is in that plan, not a substitute for checking current connectors.
- [internal-subagents](../internal-subagents/PLAN.md:33) established separate, terminal-less provider children and the unknown state, including tracking-loss semantics.
- [projects-agents-sidebars](../projects-agents-sidebars/PLAN.md:28) covers responsive and collapsible Agents side panels; it is relevant if navigating from a thread to Agents or reusing that layout.

## Not checked

I did not trace every provider's hook and internal-child implementation, all chat cache invalidation dependencies, exact session-list CLI formatting, browser accessibility behavior, or test coverage. I did not run the application or tests; this is a source map, not runtime verification.
