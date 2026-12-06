# Map: lead silent stops and turn-end recovery

Reuses `docs/maps/system-needs-quiet.md` and `docs/maps/session-submit-turns.md` (both predate `origin/main` `816d4642a2308738e718f5247bfe1638819355b8`; every pointer below was re-checked against the current worktree).

## Flow

```text
message delivered -> turn_active = true (machine), turn_ended = false (hub)
   |
   +--> hook fires (or kimi turnPoller) -> turn-ended event -> turn_ended = true
   |       |
   |       +--> child/report role -> quiet.arm -> grace -> agent -> starter -> needs card
   |       +--> lead (no started_by, not in quiet roles) -> quiet.arm no-ops -> idle
   |
   +--> hook missed by CLI/model -> turn_active stays true, turn_ended stays false
           |
           +--> agy only: pollReadiness -> idleTurnState idle-finished (20s) -> synthetic turn-ended
           +--> claude, codex, pi: no idleTurnState -> queue/quiet/isWorking stay blocked
```

## 1. Quiet detection excludes leads

`hub.js` runs `retryQueues()` then `quiet.checkQuiet(this)` every 5 seconds by default (`viewer/app/hub.js:65-70,121`). `quiet.watched(s)` only watches live sessions with a `started_by` and a role in `['worker', 'mapper', 'designer', 'sub-lead', 'reviewer', 'verifier', 'researcher']` (`viewer/app/quiet.js:3-5`). A lead has `role === 'lead'` and `started_by === null` (`viewer/app/sessions.js:447`, `viewer/app/threads.js:323`), so:
- `quiet.arm(hub, target)` at `turn-ended` (`viewer/app/sessions.js:888`) is a no-op for leads (`viewer/app/quiet.js:12`).
- `deliverReport` (`viewer/app/sessions.js:531,886`) skips leads.
- `viewer/test/app-quiet.test.js:80` (`9 lead is never watched`) explicitly pins that `turn-ended` on a lead leaves `turn_ended: true` with zero nudges and no `needs` card.

When a lead's turn ends (`viewer/app/sessions.js:877-889`), `target.turn_ended = true` is saved and `deliver()` only sends the next queued message if `target.queue?.length` is non-empty (`viewer/app/sessions.js:624-626,939-940`). With an empty queue, the lead sits idle and `isWorking(thread)` becomes `false` (`viewer/app/status.js:27-30`).

## 2. Missing turn-end signal vs. lead stopping with work left

At the machine/connector boundary:
- **Hook-driven connectors** (`claude`, `codex`, `agy`, `pi`) export `hookEvent(raw)` (`connectors/claude/machine.js:105-119`, `connectors/codex/machine.js:196`, `connectors/agy/machine.js:176-181`, `connectors/pi/machine.js:160-173`). `kimi` polls its wire log via `turnPoller` every 1 second (`machine/service.js:1384`, `connectors/kimi/machine.js:188-230`).
- **Spooling vs. hook miss**: `machine/lib/hook-post.js` and `machine/service.js` spool events if the machine or hub is unreachable *after* the CLI runs `machine/hook.sh`. If the CLI never invokes `hook.sh`, no event enters the spool.
- **What a hook miss blocks**: `submit()` sets `session.turn_active = true` (`machine/service.js:1697,1722`) and `deliver()` sets `target.turn_ended = false` (`viewer/app/sessions.js:681`). While `turn_ended` is `false`:
  - `isWorking(thread)` stays `true` (`viewer/app/status.js:29`).
  - `retryQueues()` / `canDeliver()` cannot deliver queued user, card, or child-result messages (`viewer/app/sessions.js:624-626,1225`); only user "Send now" (`midTurn: true`, `viewer/app/sessions.js:722-743`) bypasses `turn_ended`.
  - `quiet.isQuiet()` requires `s.turn_ended` (`viewer/app/quiet.js:7`), so missed hooks also suppress quiet escalation for watched roles.
- **Existing fallback**: `pollReadiness()` runs every 2 seconds and calls `idleTurnState(s, pane)` for sessions with `s.turn_active === true` (`machine/service.js:1479-1490`). If `idleTurnState` returns `{ state: 'idle-finished', event }` continuously for `idleTurnGraceMs` (default `20_000` ms, `machine/service.js:343,1486`), the service clears `s.turn_active` and calls `this.hook(s.name, check.event)`. **Only `connectors/agy/machine.js:272-294` implements `idleTurnState`** (`claude`, `codex`, `pi` have no pane/transcript fallback).

**Distinction and uncertainty**:
- Missing turn-end signal: `turn_ended === false` at the hub (`turn_active === true` at the machine) while the pane/transcript is actually idle. Without `idleTurnState` on `claude`/`codex`/`pi`, the hub cannot tell from `turn_ended === false` alone whether the model is still working or the CLI missed its hook.
- Lead silent stop: `turn_ended === true` arrived normally, `lead.queue` is empty, and the lead stopped without taking the next workflow step. Distinguishing a genuine conversational pause from a model that stopped after making a suggestion in prose cannot be resolved from `turn_ended` or card/session state alone without inspecting transcript prose or tracking explicit turn obligations.

## 3. Hub-side lead workflow evidence

**Legitimate waits (must not nudge)**:
- **Open user cards**: `collectNeeds(thread)` covers unanswered, unreplaced, unretracted `question`, `needs`, `approval`, `reach`, `permit`, `command` (`waiting`/`starting`), and `sudo` (`waiting`) (`viewer/app/status.js:6-20`). Pinned unanswered `offer` (`viewer/app/threads.js:746-750`, `viewer/app/cards.js:90-92`) and unanswered `check` cards with `steps.some(s => s.agent === 'broken')` (`viewer/app/threads.js:703-707`) also wait on user action, though `collectNeeds` omits them.
- **Live delegated work**: any non-lead session with `s.live` (or `unanswered_start`), `activePostVerify(thread)` (`viewer/app/status.js:22-25`), open `aside` (`viewer/app/handoff.js:132`), or `command`/`sudo` in `running` state (`viewer/app/handoff.js:135-136`).
- **Session holds & lifecycle**: `held(lead)` (`compacting`, `switching`, `permission_open`, `needs_open`, `limited_until` in `viewer/app/sessions.js:619-621`), non-empty `lead.queue`, `thread.archived`, or `handoff.frozen(hub, thread)` (`viewer/app/handoff.js:124`).
- **Done / merged / special / free conversation**: `assistant.special(thread)` (`assistant` and `project_lead` threads, `viewer/app/assistant.js:7`, `viewer/app/status.js:85-86`), `doneBoundary(thread)` / `isMerged(thread)` (`viewer/app/status.js:32-62`), and normal threads in free conversation (e.g. no `slug` or no active obligation) where a prose reply to `source: 'user'` is expected.

**Machine-readable signals of actionable work left behind**:
- **Unacted-on hub-delivered trigger**: `thread.sent` (`viewer/app/sessions.js:687-689`) records `source` (`'result'`, `'session'`, `'card'`, `'context'`, `'user'`, `'app'`) and `at`. When the lead's last delivered message was a child `result`, a `session` message, or an action-requiring card press (`[card <id>] start building`, `fix what the check found`, `picked: take it into planning`, `picked: allow` on `reach`/`permit`, `ran: exit ...` on `command`/`sudo` in `viewer/app/threads.js:654-791`), and the lead's turn ends (`turn_ended === true`) with no new card posted, no child session started/messaged, and no open user card or live child, the lead stopped without acting on the trigger.
- **Mid-workflow stall**: `views.currentStatus(hub, thread)` (`viewer/app/views.js:134-175`) reads `status:` from `docs/plans/<slug>/PLAN.md`. States `ready-for-review`, `approved` (after `start-building` press), `implementing`, or `verifying` with `turn_ended === true`, no live children, no open user cards, and an empty `lead.queue` indicate an active stage with nothing running.
- **Blind spot**: When a user sends free text (`source: 'user'`) and the lead replies with a suggestion in prose without posting a card or starting a child, `cards`, `sessions`, and `PLAN.md` do not change; `chat.lastAssistantText` (`viewer/app/chat.js:206`) is not read by `quiet.js` or `sessions.js`.

## 4. Regression tests and seams

- `viewer/test/app-quiet.test.js`: uses `setup()`, `event(c, t.id, s.name, 'turn-ended')`, `card(...)`, and `c.machine.sessions.get(name).submits` with `WHEELCHAIR_QUIET_GRACE_MS` / `WHEELCHAIR_QUEUE_RETRY_MS`. Passed locally (29/29) and explicitly excludes leads at `viewer/test/app-quiet.test.js:80`.
- `viewer/test/app-hub.test.js`: covers `turn-ended`, `deliver`, `retryQueues`, and `press`.
- `machine/test/agy-submit-recovery.test.js:75-96`: covers `MachineService.pollReadiness()` + `idleTurnState` + `idleTurnGraceMs` with fake tmux panes and transcript files—the existing seam for adding `idleTurnState` to other connectors.

## What I did not look at

- Live tmux/CLI behavior or `hook.sh` execution against real `claude`, `codex`, `agy`, `kimi`, or `pi` binaries.
- `connectors/claude/machine.js`, `connectors/codex/machine.js`, and `connectors/pi/machine.js` pane/transcript formats for implementing `idleTurnState`.
- `viewer/pages/thread.js` rendering of lead-specific `needs` cards beyond `docs/maps/system-needs-quiet.md`.
- `viewer/app/packages.js` coordinator-specific stopping rules.
