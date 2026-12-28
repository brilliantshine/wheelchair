---
slug: terminal-free-starts
status: verifying
created: 2026-12-27
---

# When an agent without a terminal cannot start

**Idea:** `IDEA.md` — what this is for and why, in plain language. Read it first; it is
the north star this plan serves. Goal and Constraints live there, not here, so they don't
get buried as this file grows.

## Open Questions

Ordered by leverage; discussed one at a time. A settled question moves to the Decision
Log and is deleted from here.

None open.

## Watch List

Things noticed that need looking into — not yet decisions for the user. Written down the
moment they're spotted so they can't be forgotten, surfaced to the user one line at a
time as they appear, and emptied before Stage 1 exits.

Each item ends up settled by the agent (noted in the Log), promoted to an Open Question,
promoted to a Constraint or Accepted Risk, or waved off by the user.

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|
| W1 | A new thread whose first lead fails is saved without the user's first message, and the form does not link to it | Decide in the Spec what the thread shows and where the message goes | no | Settled: First message (D6, D9) |
| W2 | The Ready check and Settings do not know the minimum program versions for starting without a terminal | One owner for the minimums | no | Settled: Minimum versions |
| W3 | `wheelchair_disposition` hides even a definite refusal, which this lead hit on 2026-12-27 | Pass the reason on safely | no | Settled: Reasons for agents |
| W4 | An ordinary helper or worker that is refused leaves the user no message anywhere; only its starter hears | One card, not one per helper | no | Settled: The card (one per thread) |
| W5 | A start whose outcome is unknown may have started an agent. It must be reconciled or retired before another try | State it as a hard rule in the Spec | no | Settled: Unknown outcomes |
| W6 | Model faults, dead runners and missing role receipts are different failures from a missing, old or signed-out program | Decide which ones try again | no | Settled: the cause table |

## Decision Log

Append-only. A reversal is a new entry superseding the old, never an edit.

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | The plan is thorough (card 77f03a35-95c7-28e9-b589-c568f6c4d287) | This is the safety net before every project switches over | user |
| D2 | No designer is used unless a decision adds a new screen (planned visible parts are messages and buttons on existing cards) | The look is already set | defaulted |
| D3 | When an agent cannot start without a terminal, Wheelchair tries the next AI in the user's order for that kind of agent and notes what it skipped and why. When none can start, the user gets one card saying what to fix. No terminal is opened as a fallback (card 1bfeba8b-a547-6ee1-9d9c-4444845076c5) | Work keeps moving, and it also covers a missing or signed-out program | user |
| D4 | The card lets the user fix it: Update for an old program Wheelchair can update, once that AI's agents are idle, then the start is tried again; for a sign-in or a program the user installed, words saying what to do and Try again. Nothing is updated without the press, apart from today's daily updates (card 73f4d0e8-18f2-6ccb-3f88-3f2e755488f5) | One tap, and nothing changes unasked | user |
| D5 | Keep this a small safety net that reuses the existing AI orders, update job and cards. Failed starts should be uncommon, since Wheelchair already updates its own programs daily | Collin asked why a start would fail at all; most causes also stop a terminal | defaulted |
| D6 | When a new thread's first lead cannot start, the thread keeps the user's first message and delivers it once a lead starts | Losing it would lose the user's work | defaulted |
| D7 | Adopted the drafted design: the hub's `finishStart` owns the second try through existing placement, and a session no AI can start waits on one card. Rejected: each caller retrying (seven copies, new attempt IDs) and the machine retrying (it has no orders, pins or family rules). Checked against source | Waiting sessions already survive a hub restart, hold messages and retry every minute | adopted |
| D8 | When another AI starts, the user gets a note, not a card | D3 says one card only when none can start | defaulted |
| D9 | A new thread whose first lead fails opens with the message kept, also in projects that still use terminals | It is the same lost message there, and one behavior is simpler | defaulted |
| D10 | Restart lead moves to the next AI when the thread's own AI cannot start, with a note, as limit handover already does. The thread then keeps the AI that started (card d7ab251a-7336-e6f3-2d1f-a4d68d9c992e) | It matches D3, and threads do not wait on the user | user |
| D11 | Wheelchair skips an AI only for a problem it can see before launching: program missing, too old or unsupported, not enabled, or signed out. It does not switch AI after a launch was sent. A crash or a refused model ends that start as today, with the reason and a next step. This drops the proof journal, name reuse, saved problems and re-entry of D7 | Those are the causes card 1bfeba8b asked about. Nearly every blocking review finding came from switching after a launch, which D5 does not justify | review-round-1 |
| D12 | Adopted the shorter design: problems are read from live status each time, and a failed lead's own message queue holds the first message. When no AI can start, Restart on a live lead is refused and the old lead keeps running | It needs no new saved state, and stopping a working lead first would leave the user with none | adopted |
| D13 | A helper's report whose mid-turn delivery cannot be confirmed is sent once more after that turn, marked as possibly seen | Dropping it could leave a lead waiting for a finished helper; a repeat is harmless | review-round-3 |
| D14 | Keep reviewing after round 3: run round 4 on the latest fixes (card 6963f2bc-c196-52eb-a6d6-020f9c562e5b) | The user pressed Keep going; the check-in interval restarts, the eight-round cap does not | user |

## Evidence

Checked at `6679d1135` by research and a probe, beyond MAP.md. Line numbers are from that commit.

- **Proves nothing started:** a machine 422 for the program version or configuration comes before the launch is reserved (`machine/lib/native/lead.js:548-556`), as do pre-admission 4xx refusals. No status, a 5xx, a runner that never became idle and a missing role receipt prove nothing (`viewer/app/sessions.js:730-795,1416-1459`).
- **Choosing an AI:** `viewer/app/balancer.js:43-69,201-331` holds the orders, pins and reviewer family rules. The only existing second try is after a failed Codex preflight, before the launch request (`viewer/app/sessions.js:948-977`).
- **Terminals:** a child of a parent whose `native_runtime.required` is true cannot be a terminal (`machine/lib/native/selection.js:289-330`).
- **What agents see:** Claude, Antigravity and Kimi get `Wheelchair tool unavailable` for every thrown failure (`machine/lib/native/tool-client.js:35-40`, after `runner.js:246-256` flattens it). Codex gets its own fixed text (`connectors/codex/native.js:78-92`). Many 4xx refusals already return as `{ok:false,status:"refused",reason}`; `wheelchair_disposition` and local validation do not (`machine/lib/native/tools.js:769-836`).
- **Kimi:** version 2.11.0 answers `initialize` with `_meta.steering.supported: true` (probed 2026-12-27, no prompt sent). `_session/steering` returns `injected` or `promptRequired`/`noRunningTurn`. A lost reply may still have been injected, so it must never be resent blindly.

## Spec

"Native" means an agent without a terminal. Unprefixed files are in `viewer/app/`; `service.js` is `machine/service.js`; `native/` is `machine/lib/native/`.

1. **Before a launch,** the hub reads live machine status and leaves out every AI that cannot start a native agent there. The existing orders, pins and family rules then choose among the rest.
2. **If nothing can start** and at least one AI has a problem someone can fix, the session waits and the thread gets one card.
3. **After a launch there is no second try.** A failure ends that start as today, but with a true reason and a next step.

```mermaid
flowchart TD
  A[Live machine status] --> B[Leave out AIs with a problem]
  B --> C{Any AI left with quota?}
  C -- yes --> D[Launch once; note names skipped AIs]
  C -- no, a problem is fixable --> E[Wait; one card]
  C -- no, only quota --> F[Wait as today]
  E -- fixed or Try again --> A
  D -- refused or stopped --> G[This start ends with its reason]
  D -- no answer --> H[Check the same request; start nothing else]
```

### What the machine reports (F5, F19)

`native/selection.js` gets one pure function, `availability(options, {project, kind, cli})`, taken out of `preflight` (310-332). `preflight` and `status()` both use it. It answers only from machine settings: which AIs may start this kind at all. Two existing rules differ by AI and by build mode (`selection.js:325-329`): only Codex starts a build agent without more settings; another AI's sub-lead needs `canCoordinate`, plus full command access in a `standalone` build, and its worker or verifier needs `canCheck` or full command access. The conditions move unchanged; only the parts about one request stay behind. `availability` answers these with the permission mode the hub always sends, `bypass` (`sessions.js:1061`). Checks about one request (its checkout, parent, branch, saved grants or repo set) stay where they are, and a refusal there ends the start with its reason. Status gains `native_starts`: for each enrolled project, the assistant and project leads, and for each start kind, `{required, clis}`. The kinds are lead, helper, planning, build sub-lead, build worker and build verifier (each once per build mode, `comparison` and `standalone`), project lead and project-lead helper.

The hub treats a start as native-only when any of these holds, through one helper shared with `buildStartBody` (`sessions.js:1045`):

- the machine says `required` for that project and kind;
- the session starting it is itself a required native session;
- it restarts a required native lead.

If the project is no longer enrolled but the parent requires native, every AI is "not enabled".

A helper of a **terminal** lead in an enrolled project is refused today for every AI. That is not an AI problem. It still ends, now with "This thread's lead still runs in a terminal. Restart the lead first."

### What counts as a problem (F2)

`start-problems.js` (new) has one pure function, `startProblem(status, start, provider)`. It returns nothing for a start that may use a terminal, and nothing when the machine is unreachable or the reading is not certain. A sign-in or version check that timed out or has not finished is not certain; placement already tells these apart (`balancer.js:80-93`, `loginObservations`, `toolObservations`). Otherwise it returns `{cause, version, minimum}`:

| Cause | Read from |
|---|---|
| `missing` | program not installed |
| `not_enabled` | AI absent from `native_starts` for this kind |
| `too_old` | version below the native minimum |
| `unsupported` | a version that was read and is a higher major or a prerelease |
| `signed_out` | no signed-in account for that AI on that machine |

Nothing is saved: the answer is computed from status each time (cached 15 seconds, as today).

### Placement (F1, F16, F17)

`balancer.choose` works out the blocked AIs right after it loads status, **before** the account kept back for leads is chosen (214-224), review families are narrowed (221-231), a requested worker AI is dropped (232-236) and the thread's AI is pinned (238-248).

- **Thread's own AI blocked:** use the lead order (D10). The AI placement picks becomes the thread's saved AI, saved where placement saves it today (`sessions.js:982`). If none can be picked, or that launch then definitely fails, the thread goes back to the AI it had saved.
- **Requested worker AI blocked:** use the worker order, with today's "Could not use X" note.
- **Review families:** a blocked AI does not count as signed in, so a one-family reviewer uses another family with today's note.
- **Antigravity pool:** a pool the user asked for waits. A pool inherited from the previous lead is marked `inherited_pool` by `restartLead` and live restart, kept in `pending_start`, and dropped when Antigravity is blocked. When Antigravity is blocked, every check of an inherited pool's model is skipped, since each would otherwise throw 409: in `restartLead` (`threads.js`, about 783-825), in both live restart calls (`live-restart.js` 1294 and 2046), and in `gatedQuotaPool` (`succession.js`) for a stopped lead, where the check is also skipped for an asked-for pool, which then waits. `requestGatedRestart` saves `inherited_pool: true` on the gated restart only when the lead was already stopped at the request and the user asked for no pool; placement reads that mark, because by then every source has stopped.

**The note** is built here for every start type when a blocked AI ranked ahead of the chosen one, was asked for, or was the thread's own: "Codex skipped: 0.170.0 is too old. Using Claude." It is `session.note`. `wc.js session start` already prints the note; for `waiting_kind: "start_problem"` only, it prints the waiting reason instead of "waiting for room until …". The Agents screen shows the note in the agent's details, a lead's also shows as a dim line in the thread, and the start tool returns it to the starting agent (F30).

### Waiting and the card (F4, F7)

"Allowed" means left after the order, the Settings switches and the tier filter. When nothing can start and at least one allowed AI has a problem, the session uses today's waiting state with `waiting_kind: "start_problem"` and its own text, such as "Waiting: Codex on hub is too old". If another AI is only out of quota, the text also gives its reset time. The thread, Agents screen and popups show this text instead of "Waiting for Codex to refill" or "Waiting for an account". When every allowed AI is only out of quota, nothing changes from today.

The card is an app-posted `needs` card with `reason: "start_problem"`, owned by `start-problems.js`.

- **One open card per thread,** covering all its waiting sessions, recomputed at each start, retry and stop. It closes when no session waits for this reason, including after stop, archive (called beside `quiet.closeForArchive` in both `archive-confirmed.js` and `threads.js` `applyLegacyArchiveResult`) or a retry that now waits only for quota. `start-problems.js` owns posting, editing, dismissal and closing; the press route only calls it.
- **Title:** "No AI can start the lead" (or "a worker", "agents"). **One line per AI and machine:** "Codex on hub is 0.170.0. Agents need 0.178.0 or newer."
- **It replaces the sign-in card** for these waits and closes an open one. Terminal starts keep the sign-in card.
- **Dismiss** hides it until the set of problems changes.

| Problem | Action |
|---|---|
| Too old, managed by Wheelchair | **Update Codex** |
| Too old, installed by the user | "Update Codex on hub yourself, then press Try again" |
| Missing | "Install it in Settings → AI providers" |
| Signed out | "Sign in under Settings → AI providers → Accounts" |
| Unsupported | "Wheelchair does not support Claude 3.0.0 yet. Update Wheelchair" |
| Not enabled | "Codex is not turned on for agents without a terminal on hub. Choose another AI in Settings → Models" |

**Try again** is on every card (F22). The press saves under the thread lock and returns. After the lock is released (as `_postLeadRestart` does), the hub clears the status cache and runs `retryWaiting`, which takes thread locks itself.

### Update (F23)

**One press makes at most one install request.** The button calls `harnessUpdate.request(hub, machine, provider)` outside the thread lock. It saves `request: {id, at}` in `harness-updates.json`; the existing 60-second `tick` also carries it. A request skips only the daily switch and the 24-hour gap. It still needs a reachable machine, a managed install and none of that AI's agents busy.

Before the POST, the attempt is saved with the machine's current job start time.

| Event | Result |
|---|---|
| Pressed twice | same request, same state |
| A job is already running | adopted; no POST |
| Reply lost, or hub restarts after the POST | the next tick reads the machine's job: running or a new start time means adopt it; unchanged means "The update did not start" |
| Finished, failed or still too old | request consumed; the card shows the result and offers **Update** again if still needed |
| Success | status cache cleared; waiting starts retried once |
| Second machine | requests are keyed by machine; only the named one updates |
| The program is no longer managed by Wheelchair | request consumed; the card shows the "update it yourself" line |

The card shows "Waiting for its agents to finish", "Updating…" or the failure text.

### Failure after a launch

| Failure | Today | Change |
|---|---|---|
| Machine finds the version wrong (stale status) | 422 "Unsupported native configuration for…" for every adapter error (`native/lead.js:553-556`) | version sentence with code `native_program`; the hub clears its status cache, so the next start skips that AI |
| Adapter refuses the model or effort | same text | "Codex could not use these settings. Check the model for this role in Settings." |
| Model not confirmed | true sentence, 422 | none |
| Program stops during startup | HTTP 500 "native startup failed"; a helper is left "unanswered" | definite 422: "Codex stopped while starting on hub. Try again. If it repeats, check it in Settings → AI providers." Only where `owners.start` already sees `stopped` |
| No answer, or startup unconfirmed | kept as unknown for helpers; a lead is only marked failed | see the next section |

**Where the reason shows:** the start tool's answer for the starting agent; the thread's "Could not start the lead" box, which today ignores the failed session's own `error`; and the agent's details on the Agents screen, which today shows neither `error` nor `note`.

### Restart after an unconfirmed start (F12)

Today Restart lead can start a second lead while the first may be running: `restartLead` refuses only when a lead is `live`, and a lead whose start got no answer is saved as `live: false`.

`startSession` saves `start_unconfirmed` on a lead's record before the request is sent, and any definite answer clears it. After a hub restart the existing machine check (`sessions.js`, about 5464 and 5519) decides: a listed lead is running, so it stays live and the mark is cleared where `launch_confirmed` is set; an unlisted one becomes ended with the mark kept, so Restart lead is offered. Before starting a replacement, `restartLead` asks the machine to settle each such lead through one new hub-only route, `POST /v1/sessions/<name>/settle-start` with the thread ID. The machine waits for a start still in progress, then:

| Found for that name and thread | Answer |
|---|---|
| a saved session | stop it through today's `stop`; `stopped` once confirmed |
| no saved session, but a readable native owner whose saved launch has that name and thread | stop that exact launch with `owners.stop` (its own instance and generation); `stopped` once confirmed |
| neither | `absent` |
| an unreadable owner, a mismatch, or a stop not confirmed | `unknown` |

`stopped` or `absent`: the mark and any saved request (`unanswered_start`) are cleared and the restart continues. `unknown`, or no answer: it stops with "Couldn't confirm the previous lead stopped. Try again in a minute." This path never sends the old request again and never adopts that lead. Unanswered helper starts, and project leads with a saved request (`project-lead.js:437`), keep today's same-request check.

### Live restart and handover (F21)

The placement check runs **before the old lead is stopped**: in `live-restart.js` `startOrReplay` before the stop intent is saved (2049), in `succession.js` `requestGatedRestart` (1088), and in `succession-policy.js` `chooseSuccessor`, including its same-provider branch (92-95). If no AI can start and at least one has a start problem, the restart of a **live** lead is refused with the reasons and it keeps running. Waiting only for quota stays as today. Placement after the stop uses the same rule. If status changes in between, the replacement waits with the card. A gated restart of a **live** Antigravity lead never changes pool, so the same rule applies to that pool alone.

When the lead has **already stopped**, a gated restart is not refused. It stays pending as today (`succession.js:1379-1382`), and it counts as a waiting start: the thread gets the card and the waiting text, and Try again runs it. If the gated restart carries `inherited_pool` and Antigravity is blocked, that pool is dropped and the next AI is used, as for any stopped lead; otherwise the pool is kept as today. While it waits for a start problem, the thread page shows the waiting text in place of "The lead has stopped" and **Restart lead**. This covers Restart in a thread that had a limit handover, and automatic recovery of a dead lead.

### First message (F8, F25)

There is no new held list. The first message, or the saved idea's context, goes on the lead's record in the same save that marks its start unconfirmed, so a hub restart during the start keeps it. When the first start of a thread or saved idea fails after the thread is saved, `createThread` or `openStub`:

1. makes sure a failed lead record exists;
2. keeps the message on that record, queueing it only if that save never happened;
3. returns the thread instead of an error, so the form opens it. The page reads the reason from the failed lead's own `error`; ordinary threads do not set `lead_start_error`, which nothing would clear.

Until a lead has started, the messages route queues later messages there too, including the one sent after attachments upload. The upload route (`routes.js`, about 407) refuses today without a live lead and must accept this same state. **One drain rule:** `restartLead` already moves ended leads' queued messages to the new lead (`threads.js`, about 940-960). That move drops old restart notes; it must keep a saved idea's own context, which is the user's first message. If that restart cannot confirm the old lead stopped, the messages stay queued for the next one. The page adds "Your message is saved and will be sent when a lead starts.", and its composer allows Send in this state (`viewer/pages/thread.js:1306-1311`). The missing-base-branch flow is unchanged, except that `holdFailedStart` adds the message only when `finishStart` has not already moved it to `_base_held`, so it is sent once. Threads opened by the assistant or project lead keep their error answer, with the message queued. A failure before the thread is saved keeps the draft on the form.

### Start types (F9)

| Start | When its AI is blocked | When none can start |
|---|---|---|
| First lead, saved idea, package member, retry after a branch problem | next in the lead order | waits; thread opens; card |
| Restart lead | next in the lead order, saved on the thread | waits; card |
| Live restart, limit handover, gated restart of a live lead | next AI, checked before the stop | refused; the old lead keeps running |
| Gated restart of a stopped lead | next AI | stays pending; card |
| Sub-lead, mapper, designer, worker, reviewer, verifier, researcher | next in their own order | waits; starter sees the reason; card |
| Planning drafter | same, through `planning.place` and `applyPlacement`; its launch loop is unchanged | waits; card |
| Assistant, project lead and its researcher | next in their own orders | waits; card in their thread and popup |
| Replacement verifier (`recovery_replaces`) | as today | as today |

### Reasons for agents (F6, F26, F27, F29)

A status code alone never proves that nothing happened. **Only errors made with `refusal(status, text)` carry `agent_reason: true`,** and it is used only where the request had no effect or that start is definitely over. `routes.js`, `machine-client.js` `prepareCall`, `forwardSession` and the final handler in `service.js` carry the marker. The synchronous cards route (`service.js`, about 8922) carries it too. Without it, agents get today's generic text. The producers to mark: refusals in `follow-through.js` (a missing or stale proof, a round needing its linked card), card validation and permission refusals in `cards.js`, session-start checks in `sessions.js` that run before a launch, the machine's fixed start refusals in `service.js`, and the startup and model refusals from `native/owners.js` and `native/lead.js`.

| Outcome | Result the agent gets |
|---|---|
| Success, `conflict`, and refusals already returned today | unchanged |
| Local check failed before `tool_reserved` is journaled | `{"ok":false,"status":"refused","reason":"…"}` |
| Marked refusal from the hub or machine, now including `disposition` | same |
| Anything else after `tool_reserved` | `{"ok":false,"status":"unknown","reason":"This may have happened. Check before repeating it."}` |

For an unknown session start, the reason adds "Repeat the same call with the same attempt to check it."

- **One filter,** `safeReason()` in `native/tools.js`, covers every reason, old and new. It checks the **full** text with `credential-guard.js`, then strips control characters, then cuts to 512. If a credential is found it returns a generic sentence. Local reasons name schema fields, never argument values.
- **Same result for every AI:** Codex gets it as a normal tool result. MCP and Pi get it through `tool-client.js` `execute`, which gives the unknown text when the runner connection is lost. `runner.js` 246-256 returns a refusal for its own checks instead of "tool unavailable".
- `replyDue.answered` runs only on `ok: true`.

### Minimum versions

Each `connectors/<cli>/manifest.js` gets `nativeMinVersion`: Codex 0.178.0, Claude 2.1.348, Kimi 2.10.1, Antigravity 1.5.31, Pi 1.10.0. The numbers leave the `native.js` files. `connectors/common.js` `nativeProgram(manifest, versionText)` is the only reader. Where native is on, the Settings row shows "Agents without a terminal need 0.178.0 or newer". `serverMinVersion` and the general floors are unchanged.

### Kimi reports (F28)

After `initialize`, the Kimi adapter advertises `report_steer` only when `_meta.steering.supported` is `true`. `native/protocol.js` accepts `steer` with `report: true` on that capability alone. It sends `_session/steering` with `{sessionId, prompt: [{type: "text", text}]}`. User messages and Kimi leads behave as today.

| Answer | Receipt | Then |
|---|---|---|
| `injected` | accepted | delivered |
| `promptRequired`, `noRunningTurn`, -32600, -32601, -32602 | refused | not tried again in that turn; the ordinary route delivers it. -32601 also ends steering for the run |
| anything else | uncertain | receipt lookup only until the turn ends, then see below |

An uncertain steer must not block the session: when its turn settles, `native/protocol.js` frees the input slot it held and keeps the receipt uncertain. This also fixes the same wait on other AIs.

The hub must let go too, because it never delivers past a reserved entry. `receipt()` in `native/lead.js` answers plain `pending` for uncertain input today; it must add `uncertain: true` and `turn_state: "ended"` once that turn has settled. The hub then acts: a **report** is taken off that reservation and queued as a new message with a new id, starting "You may already have seen this report." A report read twice does no harm; one lost leaves the lead waiting for a helper that has finished. The old submit is never resent. The user's own mid-turn messages keep today's handling.

A refused steer stamps the queued report with that turn's id (`lead-input.js`), and `turn-input.js` `select` skips it until the turn changes.

### Terminal projects

Placement and start requests are unchanged where native is off. Changes that apply everywhere: the check before Restart after an unconfirmed start, the kept first message, and true reasons.

### Non-goals

Terminal fallback; a second try after a launch; memory of past failures; updates without a press beyond the daily ones; general steering for Kimi; Antigravity mid-turn reports.

### Owners

| Rule or state | Owner |
|---|---|
| Native minimum version | `connectors/<cli>/manifest.js`, read by `common.js` `nativeProgram` |
| Whether a start is native, and which AIs are allowed | `native/selection.js` `availability` |
| What is wrong with an AI; note, waiting text and card | `start-problems.js` |
| Which AI is chosen | `balancer.js` `choose` |
| Unconfirmed lead starts | marked by `sessions.js` `startSession`; settled by `service.js` `settleStart`, called by `threads.js` `restartLead` |
| Update request | `harness-update.js` |
| First message | the lead record's queue; drained by `threads.js` `restartLead` |
| Marked refusals | `refusal()` in `state.js` (hub) and in `native/owners.js` (machine) |
| Agent results and `safeReason` | `native/tools.js` |
| Kimi steering | `connectors/native-acp.js` |

### Validation

Extend existing files. The one new test file covers the new module.

```bash
node --test machine/test/connectors-contract.test.js machine/test/native-providers.test.js machine/test/native-runner.test.js
npm --prefix viewer test -- test/start-problems.test.js test/app-balancer.test.js test/app-agy-balancer.test.js test/app-harnesses.test.js
npm --prefix viewer test -- test/app-native-pilot.test.js test/app-native-special.test.js test/app-planning-split.test.js test/app-signin-diagnosis.test.js
npm --prefix viewer test -- test/app-new-thread.test.js test/app-new-stub.test.js test/app-restart-routing.test.js test/app-restart-queue.test.js
npm --prefix viewer test -- test/app-live-restart.test.js test/app-lead-succession.test.js test/app-succession-policy.test.js test/app-durable-lead-delivery.test.js
npm --prefix viewer run test:browser -- test/app-needs.spec.js test/app-new-thread.spec.js test/app-harnesses.spec.js
node test-support/pick-tests.js --base <merge-base>
```

1. Each AI just below, at and one major above its minimum: adapter, machine refusal, status, Ready and Settings agree.
2. `availability`: each start kind, an un-enrolled project with a native parent, and a terminal parent. `preflight` and status agree.
3. **Stale status (F31), real hub and machine:** the cached status says Codex is fine and the machine refuses it. One launch; the true reason reaches the starter, thread and Agents screen; the next start skips Codex.
4. Codex too old, Claude starts: one agent, a note and no card, for each start-table row that names a next AI. An asked-for pool waits. A timed-out sign-in or version check skips nothing.
5. Blocked own AI on Restart; one-family reviewer; requested worker; asked-for and inherited Antigravity pools, including a stopped lead after a limit handover; each build role in both modes with an AI that has, and lacks, the settings it needs; an asked-for pool on a stopped lead, and a live lead's pool, are never dropped.
6. Three helpers and a lead all blocked: one card, no launch. Quota mixed with a problem posts the card; quota alone does not. The card closes once status is good, and on Archive.
7. Try again returns, does not deadlock, and starts the waiting sessions once.
8. Every row of the update table, plus busy agents.
9. Lost reply, a 500, and a hub restart while the request is out (lead running on the machine, and not), each followed by Restart lead where it is offered: one lead ends up running, and none is started while the first cannot be confirmed stopped.
10. A runner that stops at startup gives a definite reason. One that never becomes idle stays unknown.
11. Live restart and handover with a start problem and no usable AI leave the old lead running; quota alone behaves as today. A gated restart of a stopped lead shows the card and starts once fixed.
12. First message with and without attachments, a saved idea and a later composer message are each delivered once after Restart, including a Restart whose own reply is lost and a hub restart during the first start; once too after a missing base branch is replaced.
13. Reasons on Codex, MCP and Pi: bad argument, marked and unmarked 4xx, refused disposition (not counted as answered), timeout, lost runner. A planted credential crossing character 512 never appears.
14. Each Kimi receipt row, capability absent, a Kimi lead, and one refused steer per turn followed by ordinary delivery, and an uncertain steer, using the real machine receipt: after its turn ends the report arrives once more with its opening line, then an unrelated next prompt is delivered.
15. Native off with an old program: placement and start requests match today's.

**Real checks:** in a scratch enrolled project with a fake old program first on the path, see the note, then the card and Try again. A real Kimi sub-lead receives a helper's report during its turn. Any account that is already signed in may be used, including the work Claude account.

### Documents

`machine/API.md`, `viewer/app/API.md`, `machine/AGENTS.md`, `viewer/AGENTS.md`, `connectors/README.md`, `protocol/app/cards-lead.md` (`needs`), and the `docs/guide/` pages on threads and on agents and models, with the index. Remap guide `Source:` lines by script.

### Tasks

Each task also owns the tests for its files.

| # | Work | Files | After |
|---|---|---|---|
| T1 | Minimums, `availability`, status, definite startup failures, `settle-start`, machine marker | `connectors/*/{manifest,native}.js`, `connectors/{common,contract}.js`, registry; `service.js`; `native/{selection,lead,owners}.js` | none |
| T2 | Agent reasons on the machine; its tests use a stub hub reply | `native/{tools,runner,tool-client}.js`; reject text in `connectors/codex/native.js` | T1 |
| T3 | Kimi reports | `connectors/native-acp.js`; `native/{protocol,runner}.js` and `receipt()` in `native/lead.js`; `turn-input.js`, `lead-input.js` | T2 |
| T4 | Problems, placement, waiting, card, update, hub marker, unanswered requests, and the save in `startSession` that holds the first message with the unconfirmed mark | `{start-problems,balancer,agy-placement,sessions,planning,harness-update,harnesses,ready,machine-client,usage,agents,routes,hub,signin-requests,state,cards,follow-through,wc}.js` | T1 |
| T5 | Restart, live restart, handover, first message; then the end-to-end refusal check (13) with the real hub and machine | `{threads,live-restart,succession,succession-policy,archive-confirmed}.js`; messages and upload routes in `routes.js` | T2, T4 |
| T6 | Pages | `viewer/pages/{thread,agents,new,settings,assistant-popup}.js`; browser specs | T5 |
| T7 | Documents, then real checks | docs | T2, T3, T6 |

## Accepted Risks

Real issues consciously not fixed, each with the reason. Part of the spec, not review
scaffolding — an implementer should read these, and later review rounds must not
re-raise them. Rare paths per `protocol/app/realism.md` land here in every mode, with round
`review-round-N`, `verification-N` or `lead-check`.

| Risk | Why accepted | Round |
|------|--------------|-------|
| A start request that reaches the machine only after Restart has already confirmed the name is not running could still start the old lead | Needs a request delayed past its own timeout and a Restart in that window | review-round-2 |
| When Pi is signed out but the saved status still says signed in, its failed start says "The CLI could not confirm the selected model. Check the model for this role in Settings.", which points at the model and not the sign-in | Needs Pi to be signed out before the saved status catches up. The Spec keeps that sentence unchanged ("Model not confirmed"), there is one refusal, and no other AI is started | lead-check |

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| C1 | A real Kimi sub-lead gets a helper's report during its open turn, once, and a report sent as the turn ends arrives by the ordinary route | planning |
| C2 | Sign each AI out in an isolated home. Status shows it signed out and placement skips it with a note. If status misses it, that one start ends with a true reason and no other AI is launched | planning |

## Review Rounds

At most eight numbered review rounds per round of work. Commit `**Input:**` and `**State:** reserved`
before dispatching the first reviewer. Persist `**Outcome:** clean` or `**Outcome:** unclean`
with triage (superseding `**State:** reserved`), or `**State:** abandoned` when discarding
a round's reports for a reopened plan.

### Round 1 — 2026-12-27

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `2252b5e2d784d13e472427bf908c95989977ae83`. **Outcome:** unclean.

**Changed since Round N-1:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | F1: skipping an AI for a known problem leaves no note | upheld | Placement builds the note |
| intent | major | F2: recorded problems leak into terminal projects | upheld | No recorded problems; checked only where the start would be without a terminal |
| intent | major | F3: one crash blocks an AI machine-wide for 30 minutes | upheld | Cut (D11): no memory of failures |
| intent | major | F4: no card when one AI is broken and another is out of quota | upheld | Card whenever nothing can start and one problem is fixable |
| intent | major | F5: not-enabled never clears and has no next step | upheld | Read live from machine status; card names the setting |
| intent | major | F6: machine refusals still hidden for session starts | upheld | Machine marks its fixed refusals as safe to pass |
| intent | minor | F7: waiting line contradicts the card | upheld | Own waiting reason |
| intent | minor | F8: opening a saved idea is not covered | upheld | Named in the start table |
| intent | minor | F9: sub-lead, mapper and designer missing from the table | upheld | Named |
| intent | minor | F10: dismissed card returns every 30 minutes | upheld | Problems no longer expire |
| mechanics | blocking | F11: releasing a name loses the proof for its dispatch | upheld | Cut (D11): no second try after a launch, so this state no longer exists |
| mechanics | blocking | F12: unknown outcomes on first send and replay | upheld | Second-try part cut (D11); Restart lead checks an unanswered lead first |
| mechanics | blocking | F13: guarded build stuck before proof | upheld | Cut (D11): no second try after a launch, so this state no longer exists |
| mechanics | blocking | F14: waiting re-entry confuses logical and physical attempts | upheld | Cut (D11): no second try after a launch, so this state no longer exists |
| mechanics | major | F15: crash window between saves | upheld | Cut (D11): no second try after a launch, so this state no longer exists |
| mechanics | major | F16: Antigravity pool still pins a restarted lead | upheld | User-asked pool told apart from an inherited one |
| mechanics | major | F17: eligibility applied too late in placement | upheld | Applied before the order is narrowed |
| mechanics | major | F18: problem memory lacks scope | upheld | Cut (D11): no memory |
| mechanics | major | F19: no answer for when the next AI must start without a terminal | upheld | Machine status says so per project and AI |
| mechanics | major | F20: planning drafter transition unspecified | upheld | Cut (D11): no second try after a launch, so this state no longer exists |
| mechanics | major | F21: live restart and succession lack owners | upheld | Same check before the old lead stops; files assigned |
| mechanics | major | F22: Try again can deadlock | upheld | Retry runs after the locked card save |
| mechanics | major | F23: update request has no consumption rule | upheld | One press, one install attempt |
| mechanics | major | F24: daily updates can install an unsupported major version | downgraded | Minor: the AI is skipped, the next one works, and the card or Settings says to update Wheelchair. Vendor installers offer no version choice |
| mechanics | major | F25: held first message needs one drain rule | upheld | Drained wherever a lead becomes live |
| mechanics | major | F26: a 4xx alone does not prove nothing happened | upheld | Refusal needs an explicit marker |
| mechanics | major | F27: reason filter can leak a cut-off credential | upheld | Checked before shortening; only marked text passes |
| mechanics | major | F28: a refused Kimi steer repeats in the same turn | upheld | One steer per report per turn |
| mechanics | minor | F29: result envelopes per AI | upheld | Specified |
| mechanics | minor | F30: start note is dropped by the start tool | upheld | Assigned |
| mechanics | minor | F31: tests can miss the real refusal | upheld | Stale-status case added |

### Round 2 — 2026-12-27

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `cf55cb4558644105c6cb413b76dbd15be147d358`. **Outcome:** unclean.

**Changed since Round 1:** the whole Spec was rewritten under D11 and D12: problems are read before launch only, no second try, no saved problems, new `availability` and `native_starts`, one card, one install per press, marked refusals, first message on the failed lead's queue, checks before a live lead stops. The review covers the whole Spec again.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | F32: a timed-out check counted as a known problem | upheld | Uncertain readings are not problems |
| intent | major | F33: Restart refused when AIs are only out of quota | upheld | Refused only with a start problem |
| intent | major | F34: dead end when a stopped lead goes through the gated restart | upheld | Stays pending with the card |
| intent | minor | F35: `lead_start_error` never clears | upheld | Not used for ordinary threads |
| intent | minor | F36: `wc.js` prints the wrong waiting reason | upheld | T4 |
| intent | minor | F37: composer blocked for the kept thread | upheld | Named |
| intent | minor | F38: "allowed" undefined | upheld | Defined |
| intent | minor | F39: scratch-setup sentence | upheld | Cut |
| intent | minor | F40: thread keeps an AI that never ran | upheld | Goes back after a definite failure |
| mechanics | blocking | F41: `availability` cannot match request-specific checks | downgraded | Minor: those checks do not depend on the AI. The Spec now says it answers from settings only |
| mechanics | blocking | F42: no save before sending an ordinary lead start | upheld | Marked before sending |
| mechanics | blocking | F43: stopping a reserved name without proof of ownership | upheld | Rule cut |
| mechanics | blocking | F44: what counts as a definite refusal on replay | upheld | Replay cut; Restart confirms the old lead stopped instead |
| mechanics | major | F45: first message lost to an adopted replacement | upheld | Same move on adoption |
| mechanics | major | F46: live restart keeps the old pool's model check | upheld | Skipped too |
| mechanics | major | F47: lead reserve counts a blocked AI | upheld | Checked before the reserve |
| mechanics | major | F48: refusal producers not named | upheld | Listed |
| mechanics | major | F49: an uncertain Kimi steer blocks the next prompt | upheld | Slot freed when the turn ends |
| mechanics | minor | F50: update request stuck when the install becomes unmanaged | upheld | Consumed |
| mechanics | minor | F51: card on archive, and its owner | upheld | Named |
| mechanics | minor | F52: task overlap and order | upheld | T5 runs the joint check; shared files are worked in task order |
| mechanics | minor | F53: validation 4 covers rows without fallback | upheld | Narrowed |

### Round 3 — 2026-12-27

**Lanes:** intent (Claude, opus), mechanics (GPT, gpt-6.2-sol); cross-family: yes.

**Input:** `9221540864486b1f1013ba065ec50fd2ff0f14c5`. **State:** triaged. **Outcome:** unclean (F54, F61, F62).

**Changed since Round 2:** availability answers from settings only; uncertain readings are not problems; the check also runs before the lead reserve; the saved AI goes back after a definite failure; the card's owner and closing; unconfirmed lead starts are settled by one machine route instead of being replayed; restarts of a stopped lead stay pending with the card; `lead_start_error` dropped; composer and uploads; refusal producers listed; an uncertain steer frees its slot; tasks and validation 4, 9, 11-14.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | F54: A stopped Antigravity lead after a handover waits on its pool instead of using the next AI | upheld | Pool dropped when Antigravity is blocked |
| intent | minor | F55: `gatedQuotaPool` still refuses that restart | upheld | Added to the skipped checks |
| intent | minor | F56: Restart button is a dead end while a gated restart is pending | upheld | Waiting text replaces it |
| both | major | F57: Settlement says never adopt; First message says adopt | downgraded | Minor: no code path adopts an ordinary failed lead, so the stray sentence had nothing to build on. Cut |
| intent | minor | F58: Project leads do resend a saved request | upheld | Named as unchanged |
| intent | minor | F59: `wc.js` waiting line changes for terminal projects | upheld | Limited to `start_problem` |
| mechanics | major | F60: After a hub crash the unconfirmed lead stays live and hides Restart | downgraded | Minor: the existing machine check ends an unlisted lead (`sessions.js:5519-5537`) and a listed one is running. Said so, with where the mark clears |
| mechanics | major | F61: An uncertain steer still blocks the hub queue | upheld | D13 |
| mechanics | major | F62: Full command access differs by AI, so settings alone can pick one that is refused | upheld | `full_access_only` |
| mechanics | minor | F63: Second live-restart pool check still refuses | upheld | Both calls named |
| mechanics | minor | F64: Archive close has no assigned change | upheld | Call site, task and check added |

### Round 4 — 2026-12-27

**Lanes:** intent (Claude), mechanics (another family).

**Input:** `3c35d4431b2acd6b819ed2268f79741daaa1ca96`. **State:** triaged. **Outcome:** unclean (F69, F71).

**Changed since Round 3:** `full_access_only` in `native_starts`; skipped pool checks named; a stopped Antigravity lead may leave its pool; waiting text replaces Restart while a gated restart is pending; `wc.js` waiting line limited to start problems; card closes on Archive; how a hub restart treats the unconfirmed mark, and what settling clears; project leads keep their same-request check; no adoption; an uncertain report is sent once more after its turn (D13); validation 5, 6, 9, 14; T5 files.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | F65: `full_access_only` never varies; the hub always sends `bypass` | upheld | Field and hub rule cut |
| intent | minor | F66: Hiding Restart also changes terminal and quota waits | upheld | Limited to start problems |
| intent | minor | F67: A hub restart during the first start loses the first message | upheld | Saved with the unconfirmed mark |
| intent | minor | F68: Terminal list names a change that is not there | upheld | Cut |
| mechanics | blocking | F69: Build sub-lead availability needs the build mode | upheld | Major: the start would end with a reason, or skip a usable AI. Kinds are per mode |
| mechanics | blocking | F70: The machine receipt never reports an uncertain steer's ended turn, and T3 lacks the file | downgraded | Minor: the Spec already required that answer; it did not name who produces it. Producer, task and check named |
| mechanics | major | F71: Placement cannot tell an inherited pool from an asked-for one on a gated restart | upheld | Mark saved at the request |
| mechanics | minor | F72: The other Archive path misses the card | upheld | Both paths named |

### Round 5 — 2026-12-27

**Lanes:** intent (Claude), mechanics (another family).

**Input:** `41be8d41293e0ba0605cae36106be828d0016728`. **State:** triaged. **Outcome:** clean.

**Changed since Round 4:** `full_access_only` cut, build kinds split by build mode; `inherited_pool` saved on a gated restart; waiting text replaces Restart only for start problems; both Archive paths close the card; first message saved with the unconfirmed mark; the machine receipt reports an uncertain steer's ended turn; terminal list; validation 5, 12, 14; T3 files.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | F73: First message is sent twice when the base branch is missing | upheld | Added once; validation 12 |
| both | major | F74: The sub-lead rule in the text is looser than `preflight` | downgraded | Minor: a paraphrase error. The function is moved out of `preflight`, which then uses it, and existing tests (`native-providers.test.js:1299`) and validation 2 fail if it is loosened. Text corrected |
| mechanics | minor | F75: An asked-for pool on a stopped lead still gets a 409 | upheld | Check skipped; the restart waits |
| mechanics | minor | F76: The first-message save belongs to T4's file | upheld | Assigned |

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
| T1 | tricky: minimum versions, `availability`, status, definite start failures, `settle-start`, machine marker | `connectors/*/{manifest,native}.js`, `connectors/{common,contract,native-stream}.js`, `machine/service.js`, `machine/lib/native/{selection,lead,owners}.js`; machine tests | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-43 | Spec Validation line 1; Spec tests 1, 2, 9, 10 (parts) | done |
| T1b | A replacement verifier's failed start keeps main's receipt | the `catch` around `owners.start` in `machine/lib/native/lead.js`; one test in `machine/test/native-runner.test.js` | standard / picked by the hub | wc-c2933bae8877-worker-49 | the three commands in the brief | done |
| T4a | Hub marker and its producers; the save that marks an unconfirmed lead start and holds the first message | `viewer/app/{state,routes,machine-client,cards,follow-through,follow-through-consent,sessions}.js`, one line of `viewer/server.js`; viewer tests | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-44 | Spec Validation lines 3-5; Spec tests 9, 12, 13 (parts) | done |
| T2 | Agent reasons on the machine, `safeReason`, the same result for every AI | `machine/lib/native/{tools,runner,tool-client}.js`, `special.js` (only marking the fixed-text throws in `request()`), reject text in `connectors/codex/native.js`; machine tests, including `project-lead-delegation.test.js` | standard (xhigh) / gpt-6.1-terra | wc-c2933bae8877-worker-46 | Spec Validation line 1; Spec test 13 (parts) | done |
| T2b | Machine refusals by role or turn reach the agent as refused; two viewer tests follow T1's and T2's results | the listed throws in `machine/service.js`, one condition in `machine/lib/native/tools.js`; `viewer/test/{app-native-special,app-planning-remote-single}.test.js`; machine tests | standard / picked by the hub | wc-c2933bae8877-worker-48 | the three commands in the brief | done |
| T4b | tricky: start problems, placement, note, waiting text, native-only helper, planning, Ready and Settings data | `viewer/app/{start-problems,balancer,agy-placement,sessions,planning,harnesses,ready,usage,agents,wc}.js`, `project-lead.js` and `project-follow-recovery.js` (only the wait fields), `launch-admission.js` (only `inherited_pool` in `PLACEMENT_REQUEST_FIELDS`), `machine/lib/native/tools.js` (only the note in the start answer), `machine/test/native-runner.test.js` (its test), `viewer/test/app-planning-remote-single.test.js`; viewer tests | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-52 | Spec Validation lines 2-3; Spec tests 1, 3-5, 15; C2 (placement part) | done |
| T3 | Kimi reports during a turn; uncertain steers let go | `connectors/native-acp.js`, `machine/lib/native/{protocol,runner}.js`, `receipt()` in `lead.js`, `viewer/app/{turn-input,lead-input}.js`; tests | standard / picked by the hub | wc-c2933bae8877-worker-47 | Spec test 14; C1 (fixture part) | done |
| T4c | The card, Try again, and one update per press | `viewer/app/{start-problems,harness-update,hub,routes,signin-requests,cards,sessions}.js`, `threads.js` (only the `start_problem` branch in `press()`), `planning.js` (only `syncCard` calls); viewer tests | standard / gpt-6.1-terra | wc-c2933bae8877-worker-53 | Spec tests 6-8 | done |
| T5 | tricky: Restart, live restart, handover, gated restart, inherited pools, archive | `viewer/app/{live-restart,succession,succession-policy,archive-confirmed}.js`, the restart, archive and post-verification parts of `threads.js` (the `start_problem` branch in `press()` is T4c's), `project-follow-recovery.js` (only the `syncCard` call), `start-problems.js` (only splitting the synchronous "no waits left, close the card" part out of `syncCard`), `machine/service.js` (only `settleStart`, the single-repository lead path of `createWorktree`, and the failed-start cleanup next to it) and their tests in `machine/test/{service,native-runner}.test.js`; viewer tests, including `app-handoff-restart.test.js` and others that fail for the same reason (only so the fake machine answers `settle-start`) | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-56 | Spec Validation lines 4-5; Spec tests 5, 9 | done |
| T5b | tricky: first message; end-to-end refusal check with the real hub and machine | `createThread`, `openStub`, `holdFailedStart`, `keepFailedFirst`, `firstStartQueueTarget` and the queue move of `restartLead` in `threads.js`; messages and upload routes in `routes.js`; `project-lead-actions.js` (only one internal underscore option at the `hub.openStub` call), `assistant-actions.js` (only if needed, the same at the `createThread` call), `viewer/test/app-hub-delivery.test.js` (only the two first-lead failure cases), `sessions.js` (only an internal `enqueue` option for a ready-made entry, used at both `_first_message` places, and `launch_confirmed: false` on new ordinary lead attempts), `machine/lib/native/tools.js` (only `relay`), `packages.js` (only the `open` action), and approved expectation changes in `viewer/test/{app-packages,app-live-restart,project-board}.test.js`; viewer and machine tests; starts after T5 | standard / gpt-6.1-terra, effort xhigh | wc-c2933bae8877-worker-57 | Spec Validation lines 4-5; Spec tests 11-13 | done |
| T6 | Pages: card, note, waiting text, kept message, Settings row, agent details | `viewer/pages/{thread,agents,new,settings,assistant-popup}.js`; `viewer/app/{hub,chat-cache}.js` (only the public chat fields `first_start_waiting` and `restart_start_wait`); `viewer/app/succession.js` (only the read-only `gatedStartWait`); `viewer/app/agents.js` (only `helpers()` and `restart_start_wait` on the lead row) and `viewer/test/app-thread-helpers.test.js`; `viewer/test/helpers/app-machine.js` (only the harness install route); browser specs | standard / gpt-6.1-terra | wc-c2933bae8877-worker-58 | Spec Validation line 6 | done |
| T7 | Documents and the guide `Source:` remap | documents named in the Spec | standard / picked by the hub | wc-c2933bae8877-worker-64 | picker, `Source:` check | done |
| T8 | Real checks, C1 and C2 | report only | standard / gpt-6.1-terra | wc-c2933bae8877-worker-62 | Spec Real checks, C1, C2 | done |
| T9 | A true reason when Codex's sign-in check fails | `/v1/preflight` in `machine/service.js`; the preflight block of `startSession` in `sessions.js`; preflight route in `viewer/test/helpers/app-machine.js`; machine and viewer tests | standard / gpt-6.1-terra | wc-c2933bae8877-worker-60 | the commands in the brief; T8 repeats "Codex only, signed out" | done |
| R1 | Three old test expectations about a failed or fresh first start | `viewer/test/{app-machines,app-hub}.test.js` | standard / gpt-6.1-terra | wc-c2933bae8877-worker-65 | both files | done |

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.

- Review closed clean at round 5 on 2026-12-27.
- Ready check 2026-12-27: hub and machine service active on main `ec1e92439`; Claude 2.1.358, Codex 0.180.0, Kimi 2.11.0, Antigravity 1.6.4 and Pi 1.10.0 installed; Codex preflight passed. Planning was delegated, so build acceptance is recorded in IDEA.md.
- 2026-12-27 — Build started. The Spec's T4 is split in three, worked in order because they share `sessions.js` and `start-problems.js`: T4a (marker and the start save, beside T1), T4b (placement), T4c (card and update). The Spec's T7 is split into T7 (documents) and T8 (real checks). The order is T1 with T4a, T2 with T4b, T3 with T4c, T5, T6, then T7 with T8.
- 2026-12-27 — Names shared by the tasks are fixed in the briefs: status `native_starts` as `{projects: {path: {kind: {required, clis}}}, assistant}` with build kinds written `worker:standalone`; `nativeProgram` returns `{version, minimum, problem}`; the marker is `agent_reason: true` in the JSON body; the first message is `input._first_message`.
- 2026-12-27 — C1 is owned by T3 (fixtures) and T8 (real Kimi). C2 is owned by T4b (placement) and T8 (isolated homes).
- 2026-12-27 — The lead added `viewer/app/follow-through-consent.js` to T4a: the refusal for a round that needs its linked card is made there, not in `follow-through.js`. T4a only marks refusals made before any effect. No other task edits that file until T4a is merged.
- 2026-12-27 — T4a attempt 1 (worker-41) stopped at the `follow-through-consent.js` boundary before the lead's answer reached it, with no new tests written. The gap was in the brief, so attempt 2 (worker-42) runs at the same effort with that file, the earlier unfinished patch and six corrections.
- 2026-12-27 — T1 attempt 1 (worker-40) stopped when its focused tests failed twice on two expectations that quote the text the Spec replaces; most tests were not written. Attempt 2 (worker-43): rewritten brief that takes over its commits and its uncommitted work, six corrections, effort raised one step to xhigh. The fails-twice rule in every brief now says that an expectation the Spec changes on purpose is updated, not a reason to stop.
- 2026-12-27 — The lead confirms: the transport retry in `startOnMachine` and `resumeSplitStart` stay as they are, because the machine joins the same request under the same name to the same launch. "Never sends the old request again" applies only to the settle step in `restartLead` (T5). T4a is accepted only if `startOnMachine` is unchanged.
- 2026-12-27 — T4a attempt 2 (worker-42) stopped on a test that expects the transport retry, which it had switched off for leads before the lead's correction. Its other work is sound; tests 7 and 8 and a real hub restart are missing. Attempt 3 (worker-44): takes over commit 96546ee79, restores the retry, six corrections, effort raised one step to xhigh.
- 2026-12-27 — T1 accepted (band: self): merged `5300f0d46`; the sub-lead reran the contract, native-providers, native-runner and service tests (410 pass, 0 fail).
- 2026-12-27 — Choice: T1, settle-start (`machine/service.js`): a terminal lead is only answered "stopped" after a live tmux listing shows it gone.
- 2026-12-27 — Choice: T1, build starts (`machine/lib/native/lead.js`): when a build start that failed cannot be confirmed stopped, the answer stays unknown rather than a definite 422.
- 2026-12-27 — Choice: T1, `nativeProgram` (`connectors/common.js`): build metadata in a version is accepted; prereleases stay unsupported.
- 2026-12-27 — Choice: T1, status (`machine/lib/native/selection.js`): an empty project list counts as no enrollment, so `native_starts` is absent.
- 2026-12-27 — Choice: T1, tests: a synthetic bubblewrap path, controlled owner state for startup edge cases and a temporary hub for marker forwarding.
- 2026-12-27 — T2 also owns `machine/test/project-lead-delegation.test.js`. The project lead's structured `unconfirmed` card answer (card, delivery_id) stays as it is; the general unknown result only replaces errors that used to be thrown (lead's review of `177ebd6ff`).
- 2026-12-27 — T2 attempt 1 (`6576ba676`, worker-45) sent back (band: self): it dropped the project lead's `unconfirmed` answer, its new test helper accepted any failure in place of the expected one, Codex had its own copy of the unknown wording, and fixed local reasons were collapsed into one generic sentence. Attempt 2 starts from its files with a rewritten brief at xhigh effort.
- 2026-12-27 — The lead gave T2 `machine/lib/native/special.js`, only to mark the fixed-text validation throws in `request()`. It must not import the marker from `tools.js` (circular) or copy it.
- 2026-12-27 — T2 accepted (band: self): merged `2900439901`; the sub-lead reran the native-runner, native-providers, contract and project-lead-delegation tests (258 pass, 0 fail).
- 2026-12-27 — Choice: T2, card reasons (`machine/lib/native/tools.js`): only the card checker's `unknown field:` reasons become "Invalid <kind> card.", because the field name comes from the agent; the other checker reasons pass through.
- 2026-12-27 — Choice: T2, session starts: `wheelchair_planning_start` also gets the "same attempt" sentence.
- 2026-12-27 — Choice: T2, lost connections (`tool-client.js`, `runner.js`): a call that never reached the runner is refused; one lost after sending, or answered with an error frame, is unknown.
- 2026-12-27 — Choice: T2, marker: `tools.js` and `special.js` use the existing `refusal()` in `machine/lib/native/owners.js`.
- 2026-12-27 — Choice: T2, tests: request timeouts are shortened through an injected `toolRequestTimeout`; a stub runner socket and hub with a real MCP process and Pi extension; Codex's lost runner is injected at the adapter.
- 2026-12-27 — Two viewer test files fail on the merged branch without T3. `app-planning-remote-single.test.js` (6 cases) expects the start sentence T1 replaced. `app-native-special.test.js` (2 cases) shows a T2 fault: the follow-update rule still holds and nothing is sent, but the machine's 403 has no marker, so the project lead is told "This may have happened". T2b marks those role and turn refusals and updates both files.
- 2026-12-27 — T2's brief asked for the `refused` flag on every session start as well as the marker. The Spec says a marked refusal is always reported as refused, so T2b corrects that.
- 2026-12-27 — T1 regression found by the lead through T2b: T1 settles every failed build start as cancelled, which hides the `retired` receipt of a replacement verifier. The Spec keeps replacement verifiers as they are, so T1b skips that step for them. The hub settles them from the receipt alone, so the new 422 does not change their path.
- 2026-12-27 — T2b accepted (band: self): merged `f9a2e130a8`. The sub-lead reran project-lead-delegation, native-runner and app-native-special (all pass). The six planning cases in `app-planning-remote-single.test.js` still fail at the `retired` receipt until T1b lands. The sub-lead updated one expected body in `machine/test/tool-machine-run.test.js`, which now carries the marker.
- 2026-12-27 — Choice: T2b, `machine/service.js`: `refusal` is imported once at the top of the file.
- 2026-12-27 — Choice: T2b, `app-native-special.test.js`: a local proxy in front of the isolated hub records project-lead requests, to show none was sent.
- 2026-12-27 — `machine/test/base-switch.test.js` is slow, not hung: 199 pass in 386 s with two browser suites running beside it.
- 2026-12-27 — T1b accepted (band: self): merged as `a26ef5b2b`. The sub-lead reran native-runner and service tests (335 pass) and `app-planning-remote-single.test.js` (35 pass).
- 2026-12-27 — The sub-lead corrected one expectation in `app-planning-remote-single.test.js`: it named Codex, but the sandbox variants run the verifier on Claude, so the sentence rightly says Claude Code.
- 2026-12-27 — Choice: T1b, `native-runner.test.js`: the two replacement cases share one test body, with a simulated live parent and the real retirement gate claimed inside the start.
- 2026-12-27 — T3 accepted (band: bigger-scout; no scout available, so the sub-lead read it): merged as `0070aa144`. The sub-lead reran the three machine files (238 pass), durable-lead-delivery with app-native-special (114 pass), and service with service-live-restart (227 pass). The failures T3 reported outside its files are gone.
- 2026-12-27 — Choice: T3, `connectors/native-acp.js`: unanswered steers are kept in a map by request ID, so a late answer keeps its original turn.
- 2026-12-27 — Choice: T3, `connectors/native-acp.js`: `promptRequired` counts as refused only together with `noRunningTurn`; any other reason is uncertain, so the report is repeated after the turn (listed by the sub-lead, not in the report).
- 2026-12-27 — Choice: T3, `lead-input.js`: a released report is replaced in place, keeping its queue position and report data.
- 2026-12-27 — Choice: T3, tests: the real runner and machine receipt function are joined to the isolated hub through its call seam, without the machine's HTTP route; waits are bounded at 900 ms.
- 2026-12-27 — T4a accepted (band: self): merged `1e12fd518` as `2189b0e0f`. The sub-lead reran eleven viewer test files (355 pass, 0 fail). `startOnMachine` and `project-follow-recovery.js` match the base.
- 2026-12-27 — The last T4a correction (mark a fixed-text start refusal whenever no launch was sent and none will be) reached the worker too late. It is now work item 0 of T4b, which owns `sessions.js` next.
- 2026-12-27 — Choice: T4a, `cards.js`: refusals of a Done card stay unmarked, because taking in a Done card can settle a branch first.
- 2026-12-27 — Choice: T4a, `follow-through-consent.js`: the refusal for a round without its linked card is marked only when the request carries no consent classification.
- 2026-12-27 — Choice: T4a, `sessions.js`: a private `_first_message_id` tells `finishStart` to wake delivery; it is never public.
- 2026-12-27 — Choice: T4a, `routes.js`: one `errorBody` helper adds the marker for every route with its own catch, and for `server.js`.
- 2026-12-27 — Collin changed a limit (through the lead): live tests may use any account that is already signed in, including the work Claude account. IDEA.md and the Spec's Real checks now say so. Still in force: only the live turns the Real checks, C1 and C2 need; no signing in or out of real accounts; no switching the active account; isolated homes for C2; never print or commit keys.
- 2026-12-27 — The lead gave T4b `viewer/app/launch-admission.js`, only to add `inherited_pool` to `PLACEMENT_REQUEST_FIELDS` so the mark survives a wait. It must not go into `REQUEST_FIELDS`, which would change the digest of saved attempts, and an agent's start request must not be able to set it. T5 sets the mark.
- 2026-12-27 — The lead gave T4b one spot in `machine/lib/native/tools.js`, the session start answer, plus a test in `machine/test/native-runner.test.js`: the native start tool dropped the placement note that the Spec gives to the starting agent (F30). The text goes through `safeReason`, and the session list stays unchanged.
- 2026-12-27 — T4b attempt 1 (worker-50, `d8392ca11`) reported blocked on file ownership with item 0 half done and items 1 to 13 not started. The brief lacked the files the lead has since added. The sub-lead also adds the wait fields in `project-lead.js` and `project-follow-recovery.js`. Attempt 2 takes over its commit with a rewritten brief that fixes the order of work, at effort xhigh.
- 2026-12-27 — Small T1 gap found through T4b and fixed by the sub-lead: `nativeProgram` (`connectors/common.js`) could not read a version with a leading "v", which Kimi's own check accepts. It now takes an optional "v" straight before the number. Contract and native-providers tests: 82 pass; the new cases failed before the fix.
- 2026-12-27 — T4b also owns `viewer/test/app-planning-remote-single.test.js`. Its fixture turns build settings on after the first lead has filled the hub's 15-second status cache, so the new placement check rightly waits with `not_enabled`. The fixture clears the cache after each such change; no assertion, the cache or the check is loosened. T4b also proves that such a wait goes ahead by itself once fresh status shows the setting is on.
- 2026-12-27 — T4b attempt 2 (worker-51, `4d74a7fce`) sent back (band: self). Most of it is right. Faults found in review: the account kept back for leads is chosen with the worker's grants; a reviewer narrowed to one family gets no note; the saved AI is given back only for some definite failures; a helper whose native starter has ended could start as a terminal; `reviewFamilies` and placement can disagree; a replacement for a limited build worker ignores its build grants; two texts are wrong or unreadable. The fixture fix for `app-planning-remote-single.test.js` did not reach the worker in time. Attempt 3 takes over its commits with a rewritten brief. The effort is already xhigh and the faults are mostly gaps in the brief, so the lane stays.
- 2026-12-27 — T4b accepted (band: self, tricky; worker-52, `e4ed37e49`). The sub-lead fixed two faults found in review, each with a test that failed first: an Antigravity lead start held back before dispatch ended as failed instead of waiting; and a replacement lead that was still waiting hid that the earlier lead ran without a terminal, so a retry could have opened one. Re-run on the merged build: fourteen viewer files 358 pass, native-runner 156 pass, remote planning 35 pass.
- 2026-12-27 — Choice: T4b, `start-problems.js`: the note names the AI chosen by its provider and the blocked program by its display name; reset times are in local time.
- 2026-12-27 — Choice: T4b, `balancer.js`: the launch keeps only whether a terminal-free start is required; the waiting text names the earliest reset.
- 2026-12-27 — Choice: T4b, `sessions.js`: the previous lead AI is kept in a private `_previous_lead` field, and the dispatch is marked right before the machine call.
- 2026-12-27 — Choice: T4b, `chat-comparisons.js`: one extra file, so the private field stays out of public data.
- 2026-12-27 — Choice: T4b, `sessions.js`: a conflicting repeat of an attempt stays unmarked unless a definite refusal is saved and nothing is pending.
- 2026-12-27 — Choice: T4b, tests: status comes from the real `MachineService.status()`; a hub restart is a second Hub on the same state; the remote planning fixture refreshes through `/harnesses?fresh=1`, and only the strict refusal case serves an old captured status.
- 2026-12-27 — The lead gave T4c one small branch in `press()` in `viewer/app/threads.js`, where card presses are dispatched: it calls `start-problems.js` for the `start_problem` card, and the slow work runs after the thread lock is released, as in `_postLeadRestart`. The rest of `threads.js` stays with T5, which starts only after T4c is merged.
- 2026-12-27 — Interface set by the lead for T4c and T6: the `start_problem` card uses the normal press shape, `{"action":"update","value":"<line id>"}`, `{"action":"try-again"}` and the existing dismiss action. Each AI-and-machine line has a stable id, its text, whether it offers Update, and its update state text. The hub takes the machine and provider from the card's own line, never from the request. The exact field names follow from T4c's report.
- 2026-12-27 — The lead gave T4c `viewer/app/planning.js`, only for `syncCard` calls where a planning drafter waits, stops, fails or launches, inside the saves already there. The launch loop and placement stay unchanged.
- 2026-12-27 — Interface set by the lead for T4c and T5: `syncCard` takes no extra list. It reads the waiting sessions and `thread._gated_restart.waiting_problems` (same shape as a session's `waiting_problems`) from the thread, so no caller can drop a waiting restart from the card. T5 saves and clears that field, and calls `closeForArchive(thread)` in both Archive paths.
- 2026-12-27 — T4c accepted (band: self; worker-53, `1d84a336b`). The sub-lead fixed three faults found in review, each with a test that failed first: a retry that ended a waiting start left its card open; the rule that these waits get no sign-in card sat in one caller, now in `reconcileSelection`; Update pressed during a running update said it was waiting for agents. Re-run on the merged build: the five required files 162 pass; 25 more viewer files 1,280 pass.
- 2026-12-27 — Card line fields from T4c for T6: `id`, `provider`, `machine`, `text`, `action` (`update` or null), `state` (null, `waiting`, `updating`, `failed`), `detail`.
- 2026-12-27 — T5 also refreshes the card where `live-restart.js`, `project-follow-recovery.js` and the post-verification skip in `press()` set or end such a wait.
- 2026-12-27 — Choice: T4c, `start-problems.js`: a line's id encodes the machine and AI; the card's body joins the lines' texts.
- 2026-12-27 — Choice: T4c, `start-problems.js`: when waiting starts report different causes for one AI and machine, the last one is shown, and Dismiss looks at all of them.
- 2026-12-27 — Choice: T4c, `start-problems.js`: a lone waiting restart gets the lead title; mixed roles get "No AI can start agents".
- 2026-12-27 — Choice: T4c, `harness-update.js`: a press updates only the named machine and AI; the regular tick carries all open requests. A saved `request_result` tells a failure from a press apart from a daily one.
- 2026-12-27 — Choice: T4c, `harness-update.js`, `hub.js`: repeated presses are joined in memory; the saved request and job state cover a hub restart. Background errors log only their type.
- 2026-12-27 — The lead gave T5 one internal underscore option at the `hub.openStub` call in `viewer/app/project-lead-actions.js` and, only if needed, at the `createThread` call in `assistant-actions.js`. With it, threads opened by the project lead or the assistant keep their error answer while the message stays queued, as the Spec says.
- 2026-12-27 — T5 also updates two cases in `viewer/test/app-hub-delivery.test.js` that expected a 409 when a new thread's first lead fails after the thread is saved (failed Codex preflight, out-of-date machine). The Spec changes that on purpose: the answer is the thread. Each case also checks that no lead was launched, the failed lead's `error` has the reason and the first message is saved once; the preflight case still checks its card. A helper's failed preflight and a failure before the thread is saved keep their 409.
- 2026-12-27 — T5 attempt 1 (worker-54, `9c34d42c7`) reported blocked and is not merged. About half of the required tests are missing, and it stopped on the `project-lead-actions.js` call that the lead has since allowed. Review (band: self) also found faults: a stopped lead's pool check is skipped even when Antigravity works; a gated quota wait changed its text and saves on every retry; a preview's answer is used as the real choice; `waiting_kind` is read but never set on a live restart; a failed lead record is added in the missing-branch flow; later messages are refused after a hub restart during the first start. The brief was too large, so the task is split: T5 finishes Restart and handover from its code, then T5b does the first message and the end-to-end refusal check. Effort goes up one step to xhigh.
- 2026-12-27 — The lead gave T5 `viewer/app/start-problems.js`, only to split the synchronous "no waits left, close the card" part out of `syncCard`. `succession.syncRecoveryNotice` calls it after the gated wait is cleared; `hub.js` stays unchanged. Two more tests: the card closes in the same save when the gated restart was the only wait, and stays open while another helper still waits.
- 2026-12-27 — T1 fault found and fixed in T5: `settleStart` in `machine/service.js` asked a running native lead to stop only once, so it answered `unknown` while the program was still exiting, and Restart lead would then refuse. The lead gave worker-55 the fix: `settleStart` repeats the same stop for up to about 4.5 seconds, for a saved session and for an owner without one, and checks the identity again each time. `owners.js` and the hub stay unchanged. Machine tests with a real runner cover it; the sub-lead checks it in T5's review.
- 2026-12-27 — The lead let T5 edit `viewer/test/app-handoff-restart.test.js`, and any other picker-selected test that fails for the same reason, only so the fake machine answers the new `settle-start` route. The lead reproduced the failure (16 of 17 pass; the fake has no such route). Existing expectations stay; a changed one goes to the lead first. The sub-lead checks this in T5's review.
- 2026-12-27 — T5 attempt 2 (worker-55, `6a64581cd`) reported blocked and is not merged. Its code fixes the faults found in attempt 1 (band: self). It stopped on two causes outside its files, the single stop in `settleStart` and the card close inside `hub.save`; the lead's three answers came after its result and were not delivered. Attempt 3 takes over its code with those answers in the brief. One more fault found in review: with Antigravity blocked, a stopped lead without a saved pool would wait forever instead of being refused as today. The lane stays: the blocks were real and the rest is small.
- 2026-12-27 — Fault found by T5's real-machine test: when a thread's first lead start loses its reply, the machine has already made the branch and folder but the hub never learned of them, so Restart runs `git worktree add -b` again and fails. The Spec covers this case (Restart after an unconfirmed start; test 12), so T5 fixes it. The lead gave worker-56 `createWorktree` in `machine/service.js` (single-repository lead path only) and the failed-start cleanup next to it: reuse the thread's own checkout after checking that it is the right worktree and branch and that nobody live uses it, leave its contents alone, and never delete a reused checkout when the replacement fails. Multi-repository threads already do this. The review looks hardest at that cleanup guard, since a mistake would delete an earlier lead's work. T5b's tests 12 and 13 may rely on the fix.
- 2026-12-27 — T5 accepted (band: self, tricky; attempt 3, worker-56, `2fa6b0aa8`). Review looked first at the checkout cleanup: a reused checkout is never removed after a failed start, whether or not the new session was saved; it is reused only after its repository, folder, branch, thread and live users are checked, and refused untouched otherwise; one lead record owns it and Archive finds it once. `settleStart` checks the identity before every repeated stop, ends after about 4.5 seconds and still answers `unknown` when a stop is not confirmed; `owners.js` and `hub.js` are unchanged. The sub-lead added the `settle-start` route to the shared fake machine (`viewer/test/helpers/app-machine.js`), since `app-packages.test.js` failed only because it lacked it; no expectation changed. Re-run on the merged build: every viewer file that restarts a lead 2,471 pass; the live restart and handover group 373 pass; native-runner 158 pass; service 193 pass.
- 2026-12-27 — Choice: T5, `succession-policy.js`: the check before a stop is a preview on a copy of the thread; the real choice is made again on the real thread.
- 2026-12-27 — Choice: T5, `machine/service.js`: a checkout with several owner records or an owner that is not a lead is refused; when no older lead record owns the reused checkout, the old lead's record is marked as its owner, or the new lead's if there is none.
- 2026-12-27 — Choice: T5, `machine/service.js`: a native session in the same thread that cannot be confirmed stopped blocks the reuse; other threads and unreadable records without a session do not.
- 2026-12-27 — Choice: T5, `start-problems.js`: the part that closes the card returns the rows it collected, so `syncCard` uses the same rule and data.
- 2026-12-27 — Choice: T5, `succession.js`: a replacement lead after a handover or gated restart also gets the note about a skipped AI.
- 2026-12-27 — Choice: T5, tests: failures are injected before and after the session is saved; the unconfirmed stop uses a short limit with a real runner alive.
- 2026-12-27 — T4a fault found and fixed in T5b: `startSession` pushes the first message straight onto the queue, so it skips what `enqueue` does on main (request tracking, consent association and `user_at`). The lead gave worker-57 `viewer/app/sessions.js` for this only: an internal `enqueue` option that takes a ready-made entry and is safe to repeat for the same id, used at both `_first_message` places (the real start and the waiting start), with no save or delivery of its own. The fallback paths in `threads.js` use the same option. It is a separate commit with a `Cause:` note. The sub-lead checks in review that a retried waiting start leaves one entry and one tracking record.
- 2026-12-27 — T2 fault found by T5b's real hub and machine test: the hub answers errors as `{error: 'app-error', detail: <reason>}`, and several machine routes forward that as it is, so agents saw "app-error" instead of the reason. The lead gave worker-57 `relay` in `machine/lib/native/tools.js`: it takes `detail` as the error, once, right after parsing. What counts as refused or unknown does not change. It is a separate commit with a `Cause:` note. The sub-lead checks in review that an unmarked refused `disposition` still answers `unknown`.
- 2026-12-27 — The lead also lets T5b set `launch_confirmed: false` on new ordinary lead attempts in `viewer/app/sessions.js`, for real and waiting starts, so `firstStartQueueTarget` can tell them from older records.
- 2026-12-27 — The lead reproduced seven failures in three files after T5b's change and gave worker-57 `viewer/app/packages.js`, `open` action only. Package parts are opened by an agent, so they keep the error answer (`_throw_start_error`). Opening a part again after a start that never happened restarts that lead instead of answering "already open"; a live lead, or one that ever started, is still refused.
- 2026-12-27 — Test expectations the lead approved for T5b, because the Spec now keeps a failed lead record with the message and returns the thread for starts from the browser: `app-packages.test.js` cases 13, R7 and R9; the first-start error case in `app-live-restart.test.js`; two cases in `project-board.test.js`. The archived-item case in `project-board.test.js` looks like a timing problem in the test; the worker confirms that before touching it, and a real fault goes to the lead. The sub-lead compares the test changes with this list and with the two cases in `app-hub-delivery.test.js`; any other changed expectation is not approved.
- 2026-12-28 — T5b accepted (band: self, tricky): worker-57 commit 8ae35c989, merged as be249c676, finished by the sub-lead because two of the lead's messages arrived after the worker had sent its result. Sub-lead fixes, each with a test: `firstStartQueueTarget` uses `launch_confirmed` alone; a failure in `resolveThreadBases` inside `createThread` also keeps the first message; opening a package part keeps its error answer and, after a start that never happened, opening it again restarts that lead. 16 viewer files: 972 pass, 0 fail.
- 2026-12-28 — T5b finding: the archived-item case in `project-board.test.js` was test timing. `open` answers before its first message is delivered, and the hub's save about 8 ms later overwrote the test's direct edit of the thread file. The test now waits for that delivery.
- 2026-12-28 — Waiting for the lead: two changed expectations outside the approved list, `app-packages` case 14 (`stub_history` plus the original message instead of `stub_summary`) and `app-new-thread` "a chosen base keeps the thread when machine status cannot be read" (201 with a failed lead instead of 503). Put back if refused.
- 2026-12-28 — Choice: T5b, `threads.js`: a start that fails before a lead record exists saves a failed lead record so the message has an owner.
- 2026-12-28 — Choice: T5b, `sessions.js`: the `_entry` enqueue option drops a repeated entry before any side effect.
- 2026-12-28 — Choice: T5b, `threads.js` and `routes.js`: one internal option, `_throw_start_error`, covers `createThread` and `openStub`; the browser route removes it from input.
- 2026-12-28 — Choice: T5b, tests: a disconnected project stands for the failure before anything is saved; a second Hub in the same process stands for a hub restart; the refusal check runs a real hub and machine through the Codex adapter, MCP and Pi with a local server that returns the faults.
- 2026-12-28 — Choice: T5b (sub-lead), `packages.js`: the restart of a reopened part runs after the coordinator's and the part's locks are released, as the assistant's restart does.
- 2026-12-28 — T6 also owns one public chat field, `first_start_waiting`, set beside `restart_can_queue` in `hub.js` and `chat-cache.js`: the hub removes `launch_confirmed` from what pages get, so a page could not tell that no lead has started yet.
- 2026-12-28 — T8 starts beside T6: it changes no product code and reads the note and card through the isolated hub's API. T6's specs cover the pages. T7 waits for T6, because page edits move the guide's `Source:` line numbers.
- 2026-12-28 — The lead approved the `app-new-thread` expectation (201 with a failed lead instead of 503) and asked for two more checks there, both added and passing: the failed lead's `error` holds the reason, and a restart still uses the chosen base. `app-packages` case 14 is still with the lead.
- 2026-12-28 — For verification: the sub-lead wrote commit 4549e290e (`packages.js` `open`, `firstStartQueueTarget`, the base failure in `createThread`) and earlier fixes 4930f7044, 3536442db and 7321cfee8, and nobody else has reviewed them. The verifier brief must name these commits for explicit review.
- 2026-12-28 — T5b expectations approved by the lead: `app-packages` case 14 (`stub_history`, `first_message_unsent`, and the request delivered exactly once); `app-new-thread` 201 with a failed lead; and in `app-live-restart` one Restart lead card for a failed first start that keeps a message, not repeated by later quiet checks and closed by a successful restart. A first start refused for a missing branch was checked too: it shows only the branch problem, with no card. No T5b question is open.
- 2026-12-28 — T6 boundary widened by the lead: `helpers()` in `viewer/app/agents.js` and `viewer/test/app-thread-helpers.test.js`. The thread page's helper strip always said "Waiting for an account", which T4b missed. A helper's row gains `waiting_kind: 'start_problem'` only in that case, and the page counts those helpers separately as "N can't start".
- 2026-12-28 — T9 added at the lead's request. T8 found that a signed-out Codex with an old saved status fails with "Codex preflight failed: machine refused request", which gives no reason. Cause: `/v1/preflight` answers without an `error`, and `sessions.js` reads a field nothing sets. The machine will send a fixed sentence chosen by exit code, never script output, and the hub will pass it on as a marked refusal when the machine answered. T8 then repeats "Codex only, signed out".
- 2026-12-28 — T9 accepted (band: scout, read by the sub-lead because no scout is available): worker-60 commit df94a34ea, merged as b3993eb87. In `codex/preflight.sh`, exit 2 comes only from a missing or rejected login. On the merged build: seven viewer files 365 pass, `service.test.js` 193 pass, 0 fail. "Codex only, signed out" still has to be repeated on the merged code; T8 stays open for it.
- 2026-12-28 — Choice: T9, `viewer/test/helpers/app-machine.js`: a preflight function that returns `drop` closes the connection, to stand for a machine that does not answer.
- 2026-12-28 — Choice: T9, `machine/test/service.test.js`: the existing subprocess fixture covers all the exit cases.
- 2026-12-28 — Choice: T9, `viewer/test/app-balancer.test.js`: the existing two-account setup covers the second failed check.
- 2026-12-28 — T6 boundary widened by the lead: `viewer/test/helpers/app-machine.js` gains the harness install route (GET and POST, plus a control that finishes a job), matching the real machine's answers, so the Update button is tested through the real hub. T9 changed the same file's preflight answer, so the T6 merge must keep both.
- 2026-12-28 — T8 attempt 1 (worker-59, 45d51b48e) merged as a report, not accepted. Done: the card when no AI can start (fake old Codex); real signed-out status for all five AIs. Not done: C1, the skip note, Try again, placement with a real second AI, and the end of a stale Claude, Kimi and OpenRouter start. The worker did not use signed-in accounts because their session folders sit in the account home.
- 2026-12-28 — The report marks the stale Antigravity start as failed; the sub-lead reads it as passing. The Spec gives exactly that text for a program that stops while starting ("stopped while starting on ... Try again. If it repeats, check it in Settings"), there was one launch, and no other AI was started.
- 2026-12-28 — T10 added. T8 found that a signed-out default Kimi account is not skipped: Kimi's `loginStatus` never returns `login_observation`, so the hub rightly reads it as unknown. Fix in the adapter, only where the login is certainly missing.
- 2026-12-28 — T6 boundary widened by the lead: a read-only `gatedStartWait` in `succession.js` and a public field `restart_start_wait` in `hub.js` `chat()`, `chat-cache.js` and the lead row in `agents.js`. A gated restart from an ordinary Restart press or automatic recovery has no attempt, so the page could not tell it was waiting on a start problem. `latestOutcome` and `publicOutcome` stay unchanged, because callers match them by `attempt_id`. Review must check that a quota wait looks as it does today.
- 2026-12-28 — Four of the lead's messages never reached worker-59 before it stopped; the sub-lead read and settled them. For T8's second attempt: credentials are never copied or linked; C1 uses the signed-in Kimi account in place (`KIMI_CODE_HOME`, everything else temporary); a general but true reason passes; Codex is checked before launch, so choosing the next AI there is right; Kimi gets a default and a named row. The lead also confirmed the stale Antigravity start as a pass.
- 2026-12-28 — Closed by the next line: those messages say a default Kimi account with no sign-in reading needs no change, while T10 makes the adapter report a login that is certainly missing. T10 is not merged until the lead decides.
- 2026-12-28 — Lead's decision: T10 is dropped, not merged, and its row removed. Collin already decided it (`docs/plans/startup-recovery/PLAN.md`, decision 22 and lines 59, 330-331): only a confirmed-absent named Kimi account counts as signed out; the default account stays unknown, because an API key or other config can sign Kimi in without the login file. C2 for Kimi: see the lead's corrected rule at the end of this Log.
- 2026-12-28 — The named-account skip had no test, so the sub-lead added one to `viewer/test/start-problems.test.js`: absent, present and unreadable folders, the default account, and the note. No product change. It needs outside review with the other sub-lead commits.
- 2026-12-28 — Lead's decision: T8 may use any account already signed in, but only in place through the program's own setting (`KIMI_CODE_HOME` for C1, `CODEX_HOME` for the skip note, Try again and placement); everything else is temporary. No linking, copying, opening or printing of login files, no sign-in, sign-out or switch. Stop and ask if Wheelchair itself would change settings, hooks, trust entries or login files there. Settings checksums before and after, reported as match or differ. A few short turns. Claude is not used as the second AI.
- 2026-12-28 — Replaced by the lead's latest decision below (the real Codex is allowed): only C1 uses a real account. A scripted fake stands for "another ready AI" in every other T8 check, and the report says which checks used it. The question about renewing the real Codex login is closed, because the real Codex is not used.
- 2026-12-28 — For verification: the verifier brief must say that a signed-out default Kimi account reading unknown is decided and is not a gap. Use the lead's corrected rule at the end of this Log.
- 2026-12-28 — Lead's latest decision, replacing the two lines above about the real Codex: T8 may run the real Codex with `CODEX_HOME=/home/collin/.codex` itself (not a link or copy) and this branch's unmodified `codex/preflight.sh`, which shares the live app's lock. Never kill or time out a start while the preflight runs; `config.toml` must match before and after; report only whether the preflight said fresh or refreshed; stop and report if it fails; two or three short turns; stop the session before the servers. The lead told worker-62 the same.
- 2026-12-28 — Lead confirmed: for the skip note, Try again and placement, T8 passes with either the real Codex inside those limits or the scripted fake, and the report says which was used. A passing fake is not rerun only to use the real one.
- 2026-12-28 — From the lead: worker-62's isolated machine listed `wc-gap-worker-2`, a session name from `machine/test/service.test.js:805-813`, and its cleanup asked to stop it. No effect on live services or real sessions was found. T8's real-account checks are on hold until worker-62 proves its machine is separate and that its cleanup stops only names it started. Until the cause is known, no machine suite runs on this machine during those checks. If product code lets one machine see another's sessions, the lead decides before a fix is assigned.
- 2026-12-28 — Cause of the stray session (from the lead): worker-62's scratch machine used the shared tmux server, so its startup recovery adopted `wc-gap-worker-2`. A test setup mistake; no product fix. T8 continues once a fake start and stop prove its own tmux, state folder and port. Machine suites may run on this machine again after that.
- 2026-12-28 — For verification and any later brief that starts a scratch machine: set `TMUX_TMPDIR` to a folder inside the scratch root, unset `TMUX` and `TMUX_PANE`, and stop only sessions the check itself started.
- 2026-12-28 — How that session reached the shared server is not proven. The test and its fixture (`machine/test/helpers/service-fixture.js`) are the same as on main. The fixture puts a fake tmux on `PATH` and restores `PATH` after waiting only for starts already in `startingNames`; a start still being read when a failed test closes could miss that wait and reach the real tmux. That is a likely path, not a reproduced one. About 60 checkouts share the tmux server, and this branch's known runs of the file passed. Same as main, so logged only.
- 2026-12-28 — Lead's decision: the stale signed-out Claude start passes C2. There was one launch and no other AI. Claude's first turn failed with `authenticationFailed` within a second, the hub set `native_limit.authentication` on the lead, and the first message stayed queued. The thread page then says "The provider rejected this sign-in. Check the account before resuming." with Resume queue, which main already does. Claude learns this only on its first turn, so its session staying ready is expected. This depends on worker-62 confirming that the chat API carries that field; if it does not, it goes back to the lead.
- 2026-12-28 — For verification: the verifier brief must name the stale Claude result above as decided, so it is not reported as a gap.
- 2026-12-28 — Lead's decision: the stale signed-out Pi start passes C2, with its wording recorded in Accepted Risks. No product change. The verifier brief must name it as decided.
- 2026-12-28 — Lead's corrected C2 rule for Kimi, replacing the earlier "one launch" wording. Use this one in the verifier brief; none of it is a gap. (1) Default account, status honestly signed out: no launch, because placement uses an account only when `logged_in` is true (`viewer/app/usage.js:858`, `874`, as on main). With another AI ready, ordinary placement uses it, without a skip note. With Kimi alone, the start waits with the ordinary "no kimi account has room" and no sign-in card, which follows Collin's decision 22 in `startup-recovery`. (2) Default account, saved status still says signed in: one launch, no second AI, a true reason. (3) Named account whose folder is confirmed absent: skipped with the note, covered by `viewer/test/start-problems.test.js`.
- 2026-12-28 — From the lead: worker-62 has been in one long turn, so its answers are still queued. A result with C1 or the real Codex check not tried is interim: it keeps running, and a second result is expected. If its session cannot continue, or the second result blocks the merge, a fresh worker does only C1, the real Codex check and stale Kimi, with every ruling in its brief.
- 2026-12-28 — T8 attempt 2, interim result (worker-62, bc130c7c1) merged as a report; the task stays open. Passed: Codex signed out with a stale status, alone and with a second AI; signed-out placement and cards for every AI; Antigravity Restart after honest status; the old-Codex note and card; Try again and placement with the real Codex (both preflights fresh, `config.toml` unchanged). The report's "fail" rows for stale Claude, stale Pi and the default Kimi wait are passes under the lead's decisions above.
- 2026-12-28 — C1 is still open. The sub-lead read the real Kimi session's journal: the first report was sent while Kimi was still reading its role handoff, before `handoff_confirmed`, and `machine/lib/native/protocol.js` refuses a mid-turn report then ("input pending"). No steering request reached Kimi. The report was then sent by the ordinary route 0.1 s after the turn ended, but the probe stopped the session 3 s later. This is probe timing, not a product fault. The rerun sends the report only after the handoff is confirmed and waits for each receipt to settle. Also open: stale Kimi whose status still says signed in.
- 2026-12-28 — C1 passes (lead, from the native events and hub thread of worker-62's run `wc-t8-c1-isolated-7o8AEE`; the sub-lead read the same events). Report 2 was steered into the real Kimi's open turn and accepted on that turn, once. Report 1 arrived before the role handoff was confirmed, waited, and was accepted once by the ordinary route after the turn ended. The queue was empty and both account checksums matched. A report landing at the exact end of a turn (`noRunningTurn`) was not staged with the real Kimi; T3's fixtures cover it. T8 still owes stale signed-in Kimi in a scratch home, and three corrected table rows.
- 2026-12-28 — T6 accepted (band: bigger-scout; no scout model was available, so the sub-lead read the diff): worker-58, 24abaf949. Rerun on the merged code: 100 browser tests in the needs, new-thread and harnesses specs, 76 in the popup spec, 313 Node tests in six files, all pass. A quota wait shows the same text as before. Five screenshots shared.
- 2026-12-28 — Choice: T6, `thread.js`: the existing lead-wait strip carries the dim note and the saved-message line.
- 2026-12-28 — Choice: T6, `thread.js` and `assistant-popup.js`: Update buttons use the connector's display name; which line and which action come only from the hub.
- 2026-12-28 — Choice: T6, `app-needs.spec.js`: the update test moves the hub's update along by repeating the authorized press, and uses a long machine name to check wrapping on a phone.
- 2026-12-28 — Choice: T6, `app-new-thread.test.js`: the automatic and attempted restart cases call `requestGatedRestart` on an isolated hub, not the browser or the exit detector.
- 2026-12-28 — Choice: T6, `helpers/app-machine.js`: install job start times always increase, so two starts in one millisecond stay distinct.
- 2026-12-28 — Sub-lead fix after T6 (0e53c9bc9): with no lead started, the composer said "waiting for the lead to finish its turn". It now says "waiting for the lead to start". It needs outside review with the other sub-lead commits.
- 2026-12-28 — T7: worker-63 was started with an older brief by mistake and stopped at once; a fresh worker gets the full brief.
- 2026-12-28 — T7 accepted (band: bigger-scout; no scout model was available, so the sub-lead read the diff): worker-64, e3d2384e1. It left its claim-by-claim citation check open. The sub-lead finished it: 1,526 spans have the same text as on main, so what they support is unchanged, and the 25 re-picked spans and the new citations were each read against their claims. The sub-lead corrected one sentence in `machine/API.md` about uncertain receipts.
- 2026-12-28 — Choice: T7, `docs/guide/threads.md` and `docs/guide/agents-and-models.md`: one new question on each page, both in the index.
- 2026-12-28 — Choice: T7, `docs/guide/threads.md`: the old sentence about Kimi reports was corrected.
- 2026-12-28 — Choice: T7, guide citations: unchanged text keeps its span at the new line numbers; changed spans were re-picked in their existing `Source:` lines.
- 2026-12-28 — T8 accepted (band: scout; report only, the sub-lead read it): worker-62, c9760ffd5. C1 passes twice in one real Kimi 2.11.0 session: report 1 was steered into the open turn after the role handoff was confirmed, and report 2, sent as that turn ended, was turned away as a stale turn and arrived by the ordinary route. Each reached Kimi once and the queue was empty. C2 passes for all five AIs under the rules in this Log. No screens, so no screenshots.
- 2026-12-28 — Choice: T8: a scratch proxy in front of the installed Kimi recorded only the steering outcome and how often each report marker appeared; the machine's turn-ended event was held for a moment to place report 2 at the end of the turn. No product code changed.
- 2026-12-28 — Choice: T8: a stale sign-in was made by changing only the captured signed-in values in a scratch machine's status, never a login file.
- 2026-12-28 — All tasks done; verification attempt 1 starts.
- 2026-12-28 — Verification attempt 1 (verifier-12, 38119ec07): one gap, an old test that expects 503. The sub-lead ran the viewer Node files and found two more old expectations in `app-hub.test.js`. All three go to R1 (`REMEDIATION-1.md`).
- 2026-12-28 — R1 accepted (band: scout; no scout model was available, so the sub-lead read the diff): worker-65, 8f3300b45. Tests only; both files pass on the merged code. The worker showed each test failing by changing what it observed, not the product.
- 2026-12-28 — Choice: R1, `app-hub.test.js`: counts the machine's sessions after the refused reviewer start and compares again after the new thread.
- 2026-12-28 — Verification attempt 2 (verifier-13) passed on 75d9f8286 with no gaps. The full run on the same commit passed all nine suites. Rare paths accepted during verification: none.
