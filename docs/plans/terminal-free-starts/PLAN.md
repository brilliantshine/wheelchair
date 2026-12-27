---
slug: terminal-free-starts
status: ready-for-review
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

## Evidence

Checked at `6679d1135` by research and a probe, beyond MAP.md. Line numbers are from that commit.

- **Proves nothing started:** a machine 422 for the program version or configuration comes before the launch is reserved (`machine/lib/native/lead.js:548-556`), as do pre-admission 4xx refusals. No status, a 5xx, a runner that never became idle and a missing role receipt prove nothing (`viewer/app/sessions.js:730-795,1416-1459`).
- **Choosing an AI:** `viewer/app/balancer.js:43-69,201-331` holds the orders, pins and reviewer family rules. The only existing second try is after a failed Codex preflight, before the launch request (`viewer/app/sessions.js:948-977`).
- **Terminals:** a child of a parent whose `native_runtime.required` is true cannot be a terminal (`machine/lib/native/selection.js:289-330`).
- **What agents see:** Claude, Antigravity and Kimi get `Wheelchair tool unavailable` for every thrown failure (`machine/lib/native/tool-client.js:35-40`, after `runner.js:246-256` flattens it). Codex gets its own fixed text (`connectors/codex/native.js:78-92`). Many 4xx refusals already return as `{ok:false,status:"refused",reason}`; `wheelchair_disposition` and local validation do not (`machine/lib/native/tools.js:769-836`).
- **Kimi:** version 2.11.0 answers `initialize` with `_meta.steering.supported: true` (probed 2026-12-27, no prompt sent). `_session/steering` returns `injected` or `promptRequired`/`noRunningTurn`. A lost reply may still have been injected, so it must never be resent blindly.

## Spec

"Native" means an agent without a terminal. Unprefixed files are in `viewer/app/`; `service.js` is `machine/service.js`; `native/` is `machine/lib/native/`.

1. The machine says, with a code, when a native start **proved that no agent ran**. Only that code allows another AI to be tried.
2. The hub marks that AI as unusable on that machine and runs its normal placement again for the same session. Existing orders, pins and family rules decide what comes next.
3. When every allowed AI has such a problem, the session **waits**, using today's waiting state, and the thread gets one card. Once the problem clears, the existing 60-second retry starts it.

```mermaid
flowchart TD
  A[Placement leaves out AIs with known problems] --> B{Any AI left?}
  B -- yes --> C[Machine start]
  C -- started --> D[Agent works; note names skipped AIs]
  C -- native_not_started --> E[Record problem] --> A
  C -- no answer or 5xx --> F[Unknown: check the same request, try nothing else]
  C -- other refusal --> G[Fails as today]
  B -- no --> H[Session waits; one card in the thread]
  H -- fixed or Try again --> A
```

### Machine: proving nothing started

A definite failure is HTTP 422 with `code: "native_not_started"` and `not_started: {cause, cli, version, minimum}`. The final error handler (`service.js`, from 9140) drops unknown codes today and must pass both fields; `machine-client.js` `prepareCall` copies them onto the error. **The hub never infers this from a status alone:** repeating a start whose runner may be alive gets a plain 400 today, `name belongs to a native session` (`service.js:2605`).

| Cause | Proof |
|---|---|
| `missing`, `too_old`, `unsupported` (different major or unreadable version) | program check before a launch is reserved |
| `not_enabled` | this AI is not in the machine's native list (only that condition in `selection.preflight`) |
| `settings` | the adapter refuses the model, effort or profile before reservation (`native/lead.js:553-556`) |
| `model`, `stopped` | the runner's closed journal, below |

- **Program check:** when native is required, it runs in `startNamed` right after `selection.preflight`, before a checkout is made. It runs again in `lead.start`, for projects that allow native without requiring it.
- **Journal proof:** `owners.start` already accepts a closed journal holding only `launched`, `fault` and `stopped` as proof of a model fault (`native/owners.js:70-79`). Extend it to every startup failure: stop the runner, wait up to 5 seconds for `stopped`, and require no `reserved` (input) event. `ready` is allowed, because an agent given no input did nothing. `exit_unconfirmed` or a missing or unreadable journal is not proof.
- **After proof:** `owners.release(name)` renames the journal folder so `load()` ignores it, and forgets the owner. For a build it also removes the unstarted `comparison_launch: "starting"` record. Otherwise the name stays reserved, checkout cleanup is skipped and the session cannot be retried.
- **Without proof:** 503 with `code: "native_start_unconfirmed"`.
- **A repeated request for a reserved name** with no saved session runs the same proof, after checking thread and role. It answers `native_not_started` (`stopped`) or 503, never 400.

### Hub: the second try

**Owner: `finishStart` in `sessions.js`, with placement in `balancer.js`.**

| Option | Verdict |
|---|---|
| `finishStart` plus placement | **Chosen.** Ordinary starts all pass through it, and it holds the saved session and its bindings. `resumeSplitStart` already re-places the same session this way (`sessions.js:679-688`) |
| Each caller | Rejected: seven start types would copy the rule, and agents would need new attempt IDs |
| The machine | Rejected: it has no orders, pins, family rules or quota |

On `native_not_started`, `finishStart`:

1. Records the problem in `start-problems.js` and appends `{provider, quota_pool, cause}` to `session.skipped`.
2. Undoes `thread.provider` and `thread.cli` if this request set them. Placement writes them before the start succeeds (`sessions.js:982`), so a failed first AI would otherwise pin the thread.
3. Sets `session.pending_start` to the original input, deletes `unanswered_start`, saves, and calls `startSession` with `_waiting: session` and the same `backgroundLead`.

Name, token, attempt ID, caller, queue, task, report binding, document assignment and capture grant stay with the session. An Antigravity start first uses its existing retire step at once, then gets a new dispatch ID as today.

**It stops** because each failure removes a choice, and entries in `session.skipped` are never picked again in that pass, even if their problem closes meanwhile. The list clears when the session goes to waiting.

**Placement:** `choose()` treats an AI with an open problem as having no usable account on that machine, as a failed Codex preflight does today (`sessions.js:958`). So:

- A **lead's saved AI** (`thread.provider`) is kept while it has no problem. When it has one, placement ignores that pin for this start and uses the lead order. The AI that starts becomes the thread's saved AI, in the save that records the started lead; if none starts, the saved AI is unchanged.
- An explicit quota pool named in the request waits, and the card names that AI.
- A worker asked for on a blocked AI uses the worker order, with today's "Could not use X" note.
- Reviewers set to one family use another, with today's note. "Avoid this AI" returns to it only when nothing else is left, as today.
- `settings` and `model` problems block only that tier and, for Antigravity, that quota pool.

**Known problems are skipped before a launch.** Machine status gains `native_starts: {required, special, projects}`. `startProblems.expectsNative(status, thread, startedBy)` is true when the parent session requires native, or native is required for this project or special lead. Only then are version problems read from status.

### Unknown outcomes (hard rule)

A start with no status, a 5xx or `native_role_pending` may have started an agent. No other AI, name or attempt is tried until the same request is adopted or returns `native_not_started`. Two gaps must close:

- `resumeUnanswered` drops the saved request on almost any status (`sessions.js:798`). Keep it for 500 and above.
- `restartLead` (`threads.js:827`) does not check for an unanswered lead. It must call `resumeUnanswered` for that lead first, and stop if the answer is still unknown.

### Failures

| Failure | What happens | What the user sees |
|---|---|---|
| Program missing, too old, unsupported or not enabled; settings or model refused; stopped before ready | next allowed AI | a note on the agent; no card if one starts |
| Signed out | placement already skips it; if noticed only at launch it is `stopped` | as above |
| Every allowed AI has a problem | session waits | the card |
| At least one allowed AI is only out of quota | waits as today | today's waiting text, no card |
| Unknown outcome | same request checked again | "Couldn't confirm the lead started", with Restart lead |
| Other refusals (service out of date, missing branch, plan not created) | fail as today; no other AI | today's message |

### Start types

| Start | Second try | When none can start |
|---|---|---|
| First lead | yes, not pinned yet | waits; the thread opens with its message queued |
| Restart lead | yes: the thread's own AI first, then the lead order (D10). The Antigravity pool check in `restartLead` runs only while Antigravity is still the choice | waits; card |
| Limit handover, live restart | known problems are left out before the old lead stops; a refusal after launch fails as today and is recorded | today's Restart lead card, naming the cause; pressing it follows the row above |
| Helper, worker, reviewer, verifier, researcher | yes | waits; the starter sees `waiting` and the reason; card in the thread |
| Planning drafter | yes, in the loop in `planning.js` `launch`, which sends its own requests | waits; card |
| Assistant, project lead | yes, in their own orders | waits; card in their thread and popup |

**The note** is `session.note`, for example "Codex skipped: 0.170.0 is too old. Using Claude." The Agents screen shows it in the agent's box; a lead's also shows in the thread as a dim line like "Lead restarted". The start tool returns it to the starting agent (`sessionInfo` drops it today).

### The card

An app-posted `needs` card with `reason: "start_problem"`, owned by `start-problems.js`. The app writes it straight to the thread, as it does the sign-in card, so no live lead is needed.

- **At most one open per thread,** covering every session waiting there for this reason. Changes edit it in place.
- **Title:** "No AI can start the lead" (or "a worker", "agents"). **Items:** one line per AI and machine, such as "Codex on hub is 0.170.0. Agents need 0.178.0 or newer."
- It is not posted while the sign-in card is open for the same waiting lead.
- **It closes itself** when no session in the thread waits for this reason.
- **Dismiss** hides it until the set of problems changes.

| Problem | Action |
|---|---|
| Too old, managed by Wheelchair | **Update Codex** |
| Too old, installed by the user | "Update Codex on hub yourself, then press Try again" |
| Missing | "Install it in Settings → AI providers" |
| Signed out | "Sign in under Settings → AI providers → Accounts" |
| Unsupported version | "Wheelchair does not support Claude 3.0.0 yet. Update Wheelchair" |
| Not enabled, settings, model, stopped | the plain cause, with "Check the model for this role in Settings" where it applies |

Every card also has **Try again**. It clears that thread's `settings`, `model` and `stopped` problems, refreshes machine status and runs `retryWaiting`.

**Update** calls `harnessUpdate.request(hub, machine, provider)`, which saves `requested_at` in the existing `harness-updates.json` and runs `tick`. A requested entry skips only the daily switch and the 24-hour gap. It still needs a reachable machine, a managed install, no running job and none of that AI's agents busy (`harness-update.js:20-27, 46-59`). The card shows "Waiting for its agents to finish", "Updating…" or the failure text.

| Event | Result |
|---|---|
| Double press | finds `requested_at` or the running job and returns the same state |
| Hub restart | request, problems and waiting sessions are on disk; the timer continues |
| Update fails, or is still too old | card says so and keeps **Update**; sessions keep waiting |
| Second machine | problems, jobs and buttons are keyed by machine; only the named one is updated |
| Stop or Archive while waiting | the session ends as today; a later fix does not start it |

**Memory:** `start-problems.json` in hub state is keyed by machine, AI and, where needed, tier and pool, so new helpers do not repeat a doomed start. Program problems close when status shows them fixed. `settings`, `model` and `stopped` close on Try again, a changed model setting, a successful start of that AI, or after 30 minutes, when one start may test it again.

### Minimum versions

Each `connectors/<cli>/manifest.js` gets `nativeMinVersion` with today's values: Codex 0.178.0, Claude 2.1.348, Kimi 2.10.1, Antigravity 1.5.31, Pi 1.10.0. The numbers leave the `native.js` files. `connectors/common.js` `nativeProgram(manifest, status)` is the only reader and returns ok or `{cause, version, minimum}`. Ready uses it when `expectsNative`. Where native is on, the Settings row shows "Agents without a terminal need 0.178.0 or newer". `serverMinVersion` and the general Kimi and Pi floors are unchanged.

### First message (D6)

- When every AI has a problem, the first lead waits, which already counts as a created thread: the message is queued on it, attachments upload and the form opens the thread.
- For any other failure after the thread is saved, `createThread` stores the message in the existing `_base_held` list, sets `thread.first_start_failed`, publishes `lead_start_error` and returns the thread instead of an error. Attachments and later messages use the existing hold (`threads.js:158`), widened to this flag while no lead is live.
- `restartLead` calls `deliverHeld` after a lead starts and clears the flag. Each entry leaves the list in the save that queues it, so it is sent once.
- The page shows the existing "Could not start the lead: …" box with Restart lead, plus "Your message is saved and will be sent when a lead starts."
- A failure before the thread is saved keeps the draft on the form, as today. Threads opened by the assistant or project lead (`_assistant_title`) keep their error answer; the message is held too.

### Reasons for agents

One wrapper around the function returned by `tools.create` turns every outcome into a normal result, so all five AIs get the same text:

- **Refused, nothing happened:** `{"ok":false,"status":"refused","reason":"…"}`
- **Unknown:** `{"ok":false,"status":"unknown","reason":"This may have happened. Check before repeating it."}`. For a session start it adds "Repeat the same call with the same attempt to check it."

| Source | Result |
|---|---|
| Local checks before `tool_reserved` is journaled (arguments, role, inactive turn, conflicting call, too many calls) | refused, by throwing a `ToolRefusal` |
| Hub or machine 400, 403, 404, 409, 422, now including `disposition` | refused, with its reason |
| Timeout, 5xx, bad or oversized reply, `spooled` disposition, anything else after `tool_reserved` | unknown |

**What may pass:** `ToolRefusal` text is a fixed sentence plus schema field names, never argument values. Hub text passes as it does for cards today. For a session start, the hub marks its own errors `reason_safe`; machine text is not passed, except the sentence built from `not_started` and the four approved plan reasons, including "lead must create the plan first" (`native/tools.js:826-832`). Every reason goes through one `safeReason()`: strip control characters, cap at 512 characters, and use a generic sentence if `credential-guard.js` finds a credential. Raw program output, stack traces and unknown exceptions never pass.

- `native/runner.js:246-256` returns the same refusal for its own checks instead of `tool unavailable`.
- `tool-client.js` `execute` gives the unknown text when the runner connection is lost, covering the MCP bridge and Pi. Codex's fixed text becomes the same sentence.
- `replyDue.answered` must run only on `{"ok":true}`, so a refused disposition never counts as answered.

### Kimi reports

- After `initialize`, the Kimi adapter advertises `report_steer`, not general `steer`, only when `_meta.steering.supported` is `true`. `native/protocol.js` accepts a `steer` command with `report: true` on that capability alone. User messages to Kimi behave as today.
- It sends `_session/steering` with `{sessionId, prompt: [{type: "text", text}]}` during the open turn. The hub already chooses this path for non-lead agents (`turn-input.js:42-46`). A Kimi **lead** keeps the notice, like leads on every AI.

| Answer | Receipt | Then |
|---|---|---|
| `injected` | `accepted` | the report is marked delivered |
| `promptRequired` / `noRunningTurn` | `refused`; the hub sees `no_effect` | the reservation clears; the report stays queued for the ordinary route |
| JSON-RPC -32600, -32601, -32602 | `refused` | same; -32601 also ends steering for this run |
| other error or malformed answer | `uncertain` | stays reserved; receipt lookup only, never resent |
| hub loses the machine's reply | unchanged | existing receipt lookup settles it |

### Terminal projects

Placement, version checks and fallback are unchanged where native is off. Three changes apply to both kinds: a first lead that fails after its thread is saved opens the thread and keeps the message; Restart lead checks an unanswered start first; an unanswered start survives any 5xx.

### Non-goals

A terminal as fallback; moving a thread to another AI for any reason other than a proven failed start (or today's limit handover); new screens; updates without a press beyond the daily ones; second tries for replacement verifiers (`recovery_replaces`); general steering for Kimi; Antigravity mid-turn reports; round 5.

### Owners

| Rule or state | Owner | Callers |
|---|---|---|
| Minimum version | `connectors/<cli>/manifest.js`, read by `common.js` `nativeProgram` | adapters, `native/lead.js`, `service.js`, `start-problems.js`, `ready.js`, `harnesses.js` |
| Proof nothing started, and release | `native/owners.js` | `native/lead.js`, `service.js` |
| Open problems, `expectsNative`, note and card | `start-problems.js` (new) | `balancer.js`, `sessions.js`, `planning.js`, `threads.js`, `hub.js` timer |
| Which AI is next | `balancer.js` `choose` | `preparePlacement` |
| The second try | `sessions.js` `finishStart`; `planning.js` `launch` for drafters | all starts |
| Update request and job state | `harness-update.js` | card press, timer |
| Held first message | `threads.js` | create, messages route, restart |
| Refused or unknown, `safeReason` | `native/tools.js` | runner, bridges |
| Kimi steering | `connectors/native-acp.js` | runner |

### Validation

Extend these files; the one new test file is for the new module.

```bash
node --test machine/test/connectors-contract.test.js machine/test/native-providers.test.js machine/test/native-runner.test.js
npm --prefix viewer test -- test/start-problems.test.js test/app-balancer.test.js test/app-harnesses.test.js
npm --prefix viewer test -- test/app-native-pilot.test.js test/app-planning-split.test.js test/app-comparison-launch.test.js
npm --prefix viewer test -- test/app-new-thread.test.js test/app-restart-routing.test.js test/app-live-restart.test.js
npm --prefix viewer test -- test/project-lead.test.js test/assistant.test.js test/app-durable-lead-delivery.test.js
npm --prefix viewer run test:browser -- test/app-needs.spec.js test/app-new-thread.spec.js test/app-harnesses.spec.js
node test-support/pick-tests.js --base <merge-base>
```

1. Each AI just below, at, and one major above its minimum: adapter, machine refusal, Ready and Settings agree.
2. A runner that dies before ready, and one ready but never given input, are proven, released and restartable under the same name. An open journal, `exit_unconfirmed` or a `reserved` event gives 503.
3. Real hub and machine: Codex too old, Claude starts. One agent, same name and attempt, note, no card, thread pinned to Claude.
4. A lost reply followed by Restart lead yields one agent. A 503 keeps the saved request.
5. All blocked: three helpers and a lead give one card, each AI tried at most once. A fourth helper launches nothing.
6. A Restart whose own AI has a problem starts the next AI, notes it and saves that AI; with no problem it keeps its own. A one-family reviewer, "avoid this AI" and an explicit pool follow the rules above. Quota mixed with problems posts no card.
7. A comparison worker and a sub-lead with a capture grant keep their bindings on the second AI.
8. Update: busy agents, double press, hub restart, failure, still too old, second machine. Success starts the waiting sessions once.
9. First message with and without attachments, for a waiting lead and an ordinary refusal, is delivered once.
10. Reasons on Codex, MCP and Pi: bad argument, refused disposition, plan reason, timeout. A planted credential and an argument value never appear.
11. Kimi: each receipt row, capability absent, and a Kimi lead still on the notice.
12. With native off and an old program present, placement and start requests match today's.

**Real checks:** in a scratch enrolled project with a fake old program first on the path, see the note, then the card and Try again. On Kimi, a sub-lead receives a helper's report during its turn. Use Collin's personal Claude account.

### Documents

`machine/API.md`, `viewer/app/API.md`, `machine/AGENTS.md`, `viewer/AGENTS.md`, `connectors/README.md`, `protocol/app/cards-lead.md` (`needs`), and the `docs/guide/` pages on threads and on agents and models, with the index. Remap guide `Source:` lines by script.

### Tasks

| # | Work | Files | After |
|---|---|---|---|
| T1 | Minimums, program check, proof and release, codes, `native_starts`, relay of `reason_safe` | `connectors/*/{manifest,native}.js`, `common.js`, registry; `service.js`; `native/{selection,lead,owners}.js`; the three machine tests | none |
| T2 | Agent reasons | `native/{tools,runner,tool-client}.js`, `connectors/codex/native.js`; `native-runner` test | T1 |
| T3 | Kimi reports | `connectors/native-acp.js`, `native/{protocol,runner}.js`; tests `native-providers`, `native-runner`, `app-durable-lead-delivery` | T2 |
| T4 | Problems, placement, second try, unknown outcomes, card, update request, first message, `reason_safe` | `{start-problems,balancer,sessions,planning,threads,routes,hub,harness-update,harnesses,ready,machine-client,usage,agents}.js`; the other viewer Node tests | T1 |
| T5 | Card buttons, note, saved-message line, Settings row, popups | `viewer/pages/{thread,agents,new,settings,assistant-popup}.js`; the browser specs | T4 |
| T6 | Documents, then the real checks | docs | T2-T5 |

T4 is the largest. If split, do the first message and `restartLead` as a second step after it.

## Accepted Risks

Real issues consciously not fixed, each with the reason. Part of the spec, not review
scaffolding — an implementer should read these, and later review rounds must not
re-raise them. Rare paths per `protocol/app/realism.md` land here in every mode, with round
`review-round-N`, `verification-N` or `lead-check`.

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

Review findings only the built code can settle, per `protocol/app/realism.md`. Record each
row as a scenario and observable expected outcome drawn from the Spec. Applicable rows are
validated by the assigned task or by the sub-lead on the integrated build, and verifiers
check them against the built code in Full and Quick. A listed row is settled for later
review rounds and stays as review history.

| # | What to check | Round |
|---|---------------|-------|
| C1 | A real Kimi sub-lead gets a helper's report during its open turn, once, and a report sent as the turn ends arrives by the ordinary route | planning |
| C2 | Start each AI signed out in an isolated home. It stops before it is ready and the next AI starts, or, if it becomes ready and fails on its first turn, today's sign-in handling applies | planning |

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

Session id = the `thread_id` of a `codex exec` lane, so remediation can resume it.

## Log

Free-form running notes: deviations discovered mid-implementation, scope events,
anything a future session needs that fits nowhere above.
