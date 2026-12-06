---
slug: lead-silent-stops
status: implementing
created: 2026-12-05
---

# Trace delayed turn-end notifications

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

Empty.

## Watch List

Empty. W1 settled in D6.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Use Thorough mode and cover early lead stops and missed turn ends. | Both can leave the thread waiting for the user to prompt it again. | user |
| D2 | Use evidence from the current turn before recovering it. Recognize user and agent waits, queued input, and holds. | Recovery must respect the activity already underway. | defaulted |
| D3 | Give the lead one automatic reminder before showing that it stopped. | One attempt can resume the work without leaving the user waiting through repeated nudges. | defaulted |
| D4 | Let the user mark a chat request for follow-through. | Work can begin in chat. An explicit choice gives Wheelchair a reliable signal and keeps ordinary chat natural. | user |
| D5 | Apply the mark to the message being composed and keep regular Send as the default. | The user can ask a question in the same thread without turning it into a task. | defaulted |
| D6 | Add missed turn-end recovery first for Codex sessions with an already bound rollout. Preserve Antigravity and Kimi behavior. | Codex records a completion event. The first Codex turn has no bound rollout, and the checked Claude and Pi records do not establish a comparable completion signal. | defaulted |
| D7 | Follow through automatically, including for chat. Remove the per-message mark and the idle-lead recovery card from the proposed behavior. Supersedes D3–D5. | Stopping early should not turn into another click the user has to make. | idea-change |
| D8 | Investigate a problem report when there is an obvious read-only first check. | A lead can bring back concrete evidence before asking about a fix. | user |
| D9 | Use one automatic recovery turn and require thread evidence for structured workflow steps. | A missed report should get another chance without repeating already completed work or spending turns in a loop. | defaulted |
| D10 | After an investigation prompted by a problem report alone, show the findings and ask in a card whether to continue with a fix. | The lead can do the first check on its own, and Collin decides whether to change anything. | idea-change |
| D11 | Plan Claude recovery alongside Codex where the active turn can be identified. Supersedes D6's Claude exclusion. | A local Claude transcript confirms a main-thread turn-duration record after a completed assistant reply. Matching it to the right turn is still required. | review-round-1 |
| D12 | Use the hidden disposition for chat, and use durable thread evidence for recognized workflow actions. An answered chat missing its receipt may get one internal reconciliation turn. | The lead's judgment is needed for chat. Workflow actions already leave evidence, and the repair prompt must avoid repeating an answer. | review-round-1 |
| D13 | Keep pending work tied to its own input and settle workflow steps only from matching durable outcomes. | A newer question, a partial build milestone and a user decision have different effects on the original work. | review-round-1 |
| D14 | Save a recovery submit claim before pasting and keep a connector's recovery boundary per accepted active turn. | A lost response, restart, or Send now must not repeat a recovery prompt or close the wrong turn. | review-round-1 |
| D15 | Use the existing question card for explicit consent after an investigation. Feed broken-check decisions through the same follow-through contract and keep required work after done in scope. | An unrelated reply cannot authorize a fix and a finished PR can still have a required handoff step. | review-round-2 |
| D16 | Require public answer evidence alongside a chat disposition that promises an answer. | Finishing a tool call immediately before replying can leave the user waiting. | review-round-2 |
| D17 | Treat visible terminal blockers, waits, and unknown starts as distinct states. Resume an unknown start only under its original approval-linked attempt. | Waiting on a decision cannot erase the work, and an ambiguous response cannot authorize launching another sub-lead. | review-round-2 |
| D18 | Save the completed turn event before handing it to the normal spool. | Restart between local completion and event delivery must still release the queue exactly once. | review-round-2 |
| D19 | Give already-running leads the investigation consent rule with eligible input and require fresh consent if the next action changes. | An older session or a PR changing state must not turn an investigation into unapproved work. | review-round-3 |
| D20 | Follow through on user-authored saved ideas and account for the existing terminal paths after PR readiness. | The entry point or verification outcome should not make the app forget actionable work. | review-round-3 |
| D21 | Match visible outcomes to their exact reply and require terminal evidence for structured work that ends without a normal completion card. | Progress alone can neither complete a reply nor end the workflow. | review-round-3 |
| D22 | Persist the full approved start request before dispatch and prepare an already-spooled hook under its existing identity. | The process can restart before either live call returns. | review-round-3 |
| D23 | Keep automatic chat follow-through, build and PR follow-through, and Claude/Codex missed-hook recovery in one release. | Collin chose the full plan over shipping chat follow-through first. | user |
| D24 | Follow trusted action and outcome metadata from existing cards, including tools, approvals and deferred work. | A user can give the lead a decision without typing a message in the composer. | review-round-4 |
| D25 | Publish the intended result of a private continuation and recognize fully completed tool-only Claude turns. | A private report can require a public outcome, and a quiet recovery must still release later messages. | review-round-4 |
| D26 | Store first-input and unresolved-start state before launch; bind typed consent to the delivered message and the waiting card. | Restart must recover the same intent without creating a new session, losing the message, or delivering the approval twice. | review-round-4 |
| D27 | Assign the machine hook delivery identity at the bridge before sending it. | A lost live response and its offline replay are the same notification. | review-round-4 |
| D28 | Give tracked inputs and their reminders the same restart-safe submission path. | Restoring an input after a crash must not repeat the user's instruction. | review-round-5 |
| D29 | Track child inputs the lead must act on and apply work-specific waits only to linked obligations. | A child waiting on the lead and a separate user request both need a next step when the lead can act. | review-round-5 |
| D30 | Keep accepted build approval in thread state and recheck it before either form of pending launch. | A new lead can resume a still-current approval, and a canceled build cannot launch when a provider becomes available. | review-round-5 |
| D31 | Link typed answers to existing lead needs cards as well as questions, and carry child asks through forwarding and answer delivery. | Closing a wait should preserve the authorized continuation. | review-round-5 |
| D32 | Reconcile delivery against the accepted generation and distinguish reservation from uncertain dispatch. | The hub must not reopen a completed turn, paste twice, or hold the rest of the queue indefinitely. | review-round-6 |
| D33 | Preserve the approval obligation and its delivery ownership across lead replacement. | The replacement needs both the approved action and the child's later replies, while the original launch identity prevents a duplicate. | review-round-6 |
| D34 | Settle a child's ask through a matching answer's acknowledged delivery. | Queuing an answer, or answering another ask from the same child, does not unblock this ask. | review-round-6 |
| D35 | Track a user's open action for both saved ideas and lead-created follow-ups, and resume the same first input through restart. | A newly opened thread should act on its scope once. A completed request remains history. | review-round-6 |
| D36 | Track trusted peer asks only on the receiving lead. | An explicit peer question can require action without blocking the sender's own work. | review-round-6 |
| D37 | Split automatic lead follow-through into its own thread. Keep Claude and Codex missed turn-end recovery here. | Collin chose to split the independently buildable features. | idea-change |
| D38 | Correlate a completed turn's acknowledgement and protect newer turns started in the browser terminal. | Repairing an old completion should neither stall the queue again nor feed it into the wrong turn. | review-round-7 |
| D39 | Fence active hub state by the matched generation and make input and completion preparation restart-safe. | A turn may start or finish before an acknowledgement is observed, and an older end must never release a newer turn. | review-round-7 |
| D40 | Recover a report only from the confirmed completed turn. | A tool-only completion cannot turn a stale assistant reply into a current report. | review-round-7 |
| D41 | Retire a disproven or safely idle pending boundary and identify Claude's machine-submitted first turn. | A non-submitting key should not hold the queue, and startup work should recover where the transcript proves it finished. | review-round-8 |
| D42 | Reconcile held boundaries independently of queue delivery. Persist terminal key operations and preserve usage evidence during turn-end preparation. | A delayed response or restart must not strand input, press Enter twice, or lose the limit that tells the hub to wait. | review-round-8 |
| D43 | Make cancellation and startup readiness replayable, and read each Codex turn's own usage evidence. | The hub must know the right terminal, ready and limit state even when messages arrive out of order. | review-round-9 |
| D44 | Keep uncertain input visible in its existing chat bubble after reload. Skip a separate mockup for this reuse of the existing delivery-status bubble and copy control. | The user can recover the original text without a new workflow for an idle lead. | defaulted |
| D45 | Recover ordinary chat turns first. Keep startup briefs, Send now, browser-terminal turns, and agent-only input on their existing paths. This supersedes the scope extensions in D38–D43. | Collin chose to recover the common queued-chat case first. | idea-change |
| D46 | Key recovery eligibility to composer origin, preserve real failures, and carry the superseded turn's identity through excluded input. | An ordinary candidate survives a non-submitting key, and a delayed real or synthesized end cannot close a newer turn. | review-round-10 |
| D47 | Resume an unchanged pre-Enter draft as the same submit and keep dispatch ownership through lead replacement. | The original input can finish once without another paste, and a new lead does not inherit an ambiguous paste as a fresh request. | review-round-10 |
| D48 | Reuse the original verified draft after definite key failure and honor its claim in Send now. | An expedite action or a failed Enter cannot send the same user instruction twice. | review-round-11 |
| D49 | Keep the real completion for a steered turn, persist the overlap guard, and retire only machine drafts that can be verified and safely cleared. | Excluded input must not lose a real hook, release queued chat early, or alter a user's draft. | review-round-11 |
| D50 | Guard the entire pane while a draft is unresolved, cancel undispatched overlap operations durably, and require demonstrated real-hook identity before recovery. | A second message cannot mix with a draft, and legacy or delayed hooks cannot close the wrong turn. | review-round-12 |
| D51 | Recover a missed hook while both services stay running, after an acknowledged ordinary chat send. Do not resume unfinished recovery after restart. | Collin chose the smaller live recovery release. Retain only the duplicate protection needed for recovery already applied. | idea-change |
| D52 | Check already-applied recovery before a matching real hook changes machine state. | A lost acknowledgement or restart cannot make a duplicate clear a newer turn or consume its usage. | review-round-13 |
| D53 | Carry the prior completion into the next submit and finish Codex steps before closing the recovered turn. | Recovery should still work on the next chat turn and should leave no old activity showing. | review-round-14 |
| D54 | Recognize committed recovery before checking live eligibility, and accept recovery decisions only from machine-owned code. | A replay after restart needs its original answer, and ordinary hook input cannot authorize recovery. | review-round-14 |
| D55 | Keep a receipt for each recovered provider turn until its session and residual hooks are retired. | A newer recovery cannot erase duplicate protection for an earlier turn. | review-round-15 |
| D56 | Release machine locks before hub calls, resume the same real-hook reservation, and confirm final step delivery before a proposal. | The live response path must finish without blocking the next send or dropping the only valid completion. | review-round-15 |
| D57 | Keep reviewing the live-only ordinary-chat plan. | Collin chose Keep going after the review budget paused the thread. | user |
| D58 | Retain a completed real-hook marker after removing its spool file and recheck the process instance at acceptance. | A late raw copy cannot reapply the hook, and an old request cannot become valid merely by waiting for the hub lock. | review-round-17 |
| D59 | Keep optional recovery proposals off the ordered event spool and bound the reverse check. | Failure to verify a proposal cannot block real hooks and permission events. | review-round-18 |
| D60 | Disarm inference when its real hook starts, and preserve that hook's usage evidence during preparation. | The normal completion should win a race it started first and still report its limit after interrupted preparation. | review-round-18 |
| D61 | Continue reviewing live ordinary-chat recovery. | Collin chose Keep going after the next budget pause. | user |
| D62 | Verify the live machine outside the hub thread lock, retry temporary verification failures, and keep proposed usage reads non-mutating. | Optional recovery must leave normal event delivery and the genuine hook's account reading available. | review-round-19 |
| D63 | Persist the real winner's original sequence with its delivery reservation before preparation. | A replayed older hook must still look older even after a newer input was accepted. | review-round-19 |
| D64 | Reserve the real hook's sequence before arbitration, fence stale session effects, and retry a live proposal when its response is lost. | Delayed replies must not change a newer turn or make the app abandon eligible recovery. | review-round-20 |
| D65 | Differentiate known duplicates from uncertain ordering reservations and keep real-winner identity and usage through restart. | A saved real hook can still finish its own turn or be recognized as older after input or account changes. | review-round-21 |
| D66 | Pause design review and check existing records for an actual delayed turn end. | Collin chose to verify what was happening on a real session before spending more time on the design. | user |
| D67 | Switch this thread from automatic recovery to tracing the notification path. | Collin chose to trace the confirmed delay before deciding what to fix. | idea-change |
| D68 | Join the provider completion to the exact hook, time outbound relay and hub lock entry, and isolate logging from delivery. | The next trace should locate the delay without adding to it. | review-round-22 |
| D69 | Separate initial wait, individual relay requests, and retry gaps. Pair preparation with its own receipt. | The trace should identify time in a request without calling it spool wait. | review-round-23 |
| D70 | Group attempts by the prepared delivery and derive intervals only from matched records. | An offline copy, a missing line, or a slow upload should not be reported as queue or lock wait. | review-round-24 |
| D71 | Start with hook start, machine receipt and hub application timestamps. Defer detailed retry and lock timing. | Collin chose the smaller trace first. | idea-change |

## Spec

### Three timestamps

- Trace Codex agent-turn-complete and Claude Stop and StopFailure on their current hook paths for lead and child sessions, including workflow input. Capture the bridge start at entry to `hook-in.js` before reading the payload. After translation in `hook-post.js`, generate a trace UUID. Carry the start time and trace ID through the existing live post or raw offline spool. On Linux, the standalone bridge also emits an independent metadata-only breadcrumb through best-effort, nonblocking system logging. A missing local breadcrumb does not prevent a delivered event from carrying the timestamp.
- For a live hook, capture machine receipt after successful agent authentication and before buffering or decoding its request body. For a raw offline hook, capture receipt when the machine first picks up the managed spool entry, including during startup replay. Emit the receipt before processing the hook. Forward that receipt time with the start time and stable trace UUID. A trace can have a live receipt and a later raw receipt. The earliest observed record shows first observed contact; a direct receipt establishes first contact for that bridge post. If only a raw receipt survives, there may have been an earlier unrecorded live receipt. Mark first contact and the bridge-to-first-contact interval unknown in that case. Use only the receipt carried by the exact matching delivery to measure receipt-to-application. An independent machine record can still show an event that never reached the hub. Keep existing delivery IDs and semantics.
- When the hub applies a turn end, failure, or limit event and saves the thread state, capture the applied time before attempting a queued submit. An applied line means the event passed the existing hub's acceptance checks and its turn state was saved. Correlate that line by trace UUID and existing prepared delivery ID, with its own carried machine receipt. A live copy and raw fallback can have different delivery IDs and may each be accepted under existing rules. Do not join them or add semantic deduplication. A stale, ignored, or duplicate event under the existing checks must never produce an applied timestamp. Keep the routes, turn state, queue, and deduplication unchanged.
- Timing output contains only a trace UUID, valid managed session and native provider identifiers, provider and event labels, existing delivery ID if available, the three timestamps, and a direct or raw-spool label for machine receipt. Place diagnostics under a dedicated `hook_timing` metadata field. Keep native provider IDs inside it, separate from top-level `turn_id`, `delivery_id`, and other lifecycle fields. Bound and validate metadata, build the output from an explicit field allowlist, and omit invalid optional IDs. The Codex provider thread and turn IDs can be joined to the exact matching rollout `task_complete` timestamp with an existing read-only file. Document a lookup that prints only the matched timestamp and IDs. A matching applied line can supply the carried bridge start and its machine receipt even when the independent breadcrumbs were dropped. A carried direct receipt also establishes first contact. Report an interval as unknown only when its required evidence is unavailable. Compare wall times across stages directly on the same host and treat cross-host differences as approximate if clocks aren't synchronized.
- Emit only to existing local host or service logs, with their existing retention. On Linux the bridge may use a detached best-effort `logger` invocation. For machine and hub output use bounded deferred asynchronous logging, with no synchronous stderr calls on the delivery path and no change to responses if writing fails or falls behind. Add no diagnostic transcript reads on the hook path and record no transcript text. Existing transcript copies, usage reads, and step flushing continue. Document that machine receipt to hub application can include those operations and the live Codex step flush's spool drain. No extra relay checkpoints, retry accounting, lock timing, new controls, or recovery behavior.

```mermaid
flowchart LR
  A["Hook starts"] --> B["Machine records receipt"]
  B --> C["Wheelchair saves the turn end"]
```

### Validation

- `node --test machine/test/char-hook.test.js machine/test/service.test.js machine/test/name-guard.test.js`. Use isolated fixtures for Codex and Claude bridge translation, live receipt captured before body buffering, raw offline receipt after a lost live reply, raw startup replay with timing metadata retained, carried timestamps under the same trace ID but different delivery IDs, absent optional metadata, privacy, and a slow or failing trace sink. In the standalone Linux bridge fixture, hold the logger open and assert that live delivery or raw spooling still completes before releasing the logger. Existing transport behavior must still pass.
- `node --test viewer/test/app-hub.test.js viewer/test/app-chat.test.js`. Assert an accepted event is traced after save and releases the next message even if logging stalls or fails. Assert stale and duplicate events get no applied timestamp. Exercise a fake arbitrary log field and verify it is excluded.
- Document how to read the three local breadcrumbs and join by trace, exact delivery ID, and native provider turn ID in the machine and viewer API docs. The detailed measurement design is preserved at `3d6c15178`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-05

**Lanes:** intent (Claude, claude-opus-5-5) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round N-1:** n/a (first round, whole Spec).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Claude emits a completion marker and is part of the normal workflow. | upheld | Confirmed in local Claude metadata. Added eligible Claude recovery and explicit turn correlation in D11. |
| Intent | minor | A finished ordinary chat with a missing receipt can get a redundant reminder. | upheld | Documented the bounded reconciliation behavior and required that it avoid a duplicate visible answer. |
| Intent | minor | Durable workflow actions do not need a hidden disposition. | upheld | Scoped the hidden card to chat. |
| Intent | minor | The app-added receipt trailer can appear in rendered chat. | upheld | Required exact removal in connector display and preservation of original input. |
| Mechanics | major | Recovery input could hide its public answer and blocker along with itself. | upheld | Use a distinct context marker and validate chat rendering and silent reconciliation. |
| Mechanics | major | A phase change can clear follow-through before the workflow step finishes. | upheld | Require the matching sub-lead start or the ready PR's done card. |
| Mechanics | major | User card answers could go untracked after a legitimate wait. | upheld | Link waiting work to the card and track its delivered answer. |
| Mechanics | major | Send now could clear unrelated earlier work. | upheld | Track receipts separately and name only the work the user supersedes. |
| Mechanics | major | A restart can erase submit deduplication after an ambiguous recovery paste. | upheld | Persist the recovery submit claim and accepted response on the machine. |
| Mechanics | major | Send now can start a turn when a previous turn-end signal was missed. | upheld | Snapshot both boundaries and bind the newly identified active generation. |
| Mechanics | minor | New card needs a canonical contract and rendered role checks. | upheld | Added card and role paths and rendered-prompt validation. |

### Round 2 — 2026-12-05

**Lanes:** Intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. The hub could not place the preferred alternate provider.

**Changed since Round 1:** Investigation ends in a fix offer when appropriate. Claude turn-end recovery is included with independently correlated transcript evidence. Hidden receipts are limited to inputs requiring lead judgment, and recovery rendering, exact workflow evidence, card-answer linkage, concurrent instructions, and durable machine submit deduplication are specified. Send now can bind a new active generation after a missed hook.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | An existing planning offer treats ordinary typed replies as acceptance. | upheld | Use the question card and require an explicit go-ahead. |
| Intent | major | A finished feature may be unable to post a second planning offer. | upheld | Ask within the existing after-done PR-state route. |
| Intent | major | A chat receipt can arrive before the public reply. | upheld | An answered receipt remains provisional until the matching reply appears in public chat. |
| Intent | major | The broken-check Fix it now press goes untracked. | upheld | Add it as a trusted actionable card press. |
| Intent | major | A Two-part build can still owe its follow-up stub after done. | upheld | Require the matching stub when Deferred has rows, and honor any required check card. |
| Mechanics | major | An ordinary typed reply can advance a larger-fix planning offer. | upheld | Same issue as the intent finding. The existing question card requires affirmative consent. |
| Mechanics | major | Existing features can refuse a second planning offer. | upheld | Same issue as the intent finding. Apply the after-done PR-state rules inside the question path. |
| Mechanics | major | A disposition can close work before the user sees the answer or blocker. | upheld | Require matching public answer or blocker evidence. |
| Mechanics | major | Full steps-only verification may still owe a check card after done. | upheld | Require the same-head check unless that cycle was skipped at the exact head. |
| Mechanics | major | A blocker card could close decision-gated work early. | upheld | Persist the wait until the linked decision is delivered and handled. Require a visible terminal outcome to close. |
| Mechanics | major | An unanswered Start building session start has no retry owner. | upheld | The queue check resumes the same approved attempt through the saved-start, session-lock path. |
| Mechanics | major | A restart between local turn end and spooling can lose the event. | upheld | Persist the prepared event with its identity and replay across the gap. |
| Mechanics | minor | The targeted test list omits name-guard. | upheld | Added the picker-selected command. |

### Round 3 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 2:** Investigation consent uses a question in new and existing threads. Chat completion requires visible evidence. Broken check confirmations are tracked. Build completion includes any required deferred stub and exact-head check. Terminal blockers, decision waits, unknown starts, and the durable completion-to-spool boundary are defined.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Full mode can still owe Check when the local head cannot match. | upheld | Include the all-not-tried outcome without a steps cycle. |
| Intent | major | A PR-state change after consent can change the approved action. | upheld | Reconfirm when the offered action changes. |
| Intent | major | A running lead retains the old consent instructions. | upheld | Put the current rule on newly delivered eligible input for existing sessions too. |
| Intent | major | A user-authored saved idea can stop before any follow-through is tracked. | upheld | Tag the saved New thread user input when opening the stub. |
| Intent | minor | A missed-merge stub can end the work without Done. | upheld | Recognize the existing matching-dependent-stub terminal handoff. |
| Mechanics | major | Full mode can owe a check card without a steps cycle. | upheld | Same issue as the intent finding. Require all-not-tried when prescribed. |
| Mechanics | major | Hub can restart after saving a starting row and before recording the replayable request. | upheld | Persist the complete request with the initial row and reconcile incomplete starts. |
| Mechanics | major | An interim reply can be mistaken for the final outcome. | upheld | Match the exact public outcome digest scoped to the receipt or recovery turn. |
| Mechanics | major | Structured work needs a terminal signal for a blocker such as a closed PR. | upheld | Require a terminal-only disposition plus durable workflow and public outcome evidence. |
| Mechanics | major | A new PR state can invalidate the specific action the user approved. | upheld | Same issue as the intent finding. Require fresh consent when the offered action changes. |
| Mechanics | major | An already-spooled raw hook can replay after its prepared completion. | upheld | Reuse and replace the original raw entry using its delivery ID before processing later hooks. |

### Round 4 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. The hub could not place an alternate provider.

**Changed since Round 3:** The user kept the full scope. Consent on existing sessions and a changed PR route, saved New thread inputs, terminal workflow outcomes, exact public reply evidence, full-mode checks without a steps cycle, pre-dispatch start persistence, and raw-hook replay identity are specified.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Deferred pull-back and post-verification Skip can be lost. | upheld | Track them as delivered actions from existing cards. |
| Intent | major | Permit, command and sudo decisions can be missed. | upheld | Link the original waits and their actionable resolutions and outcomes. |
| Intent | major | Multi-repo missed merges use different handoff evidence. | upheld | Require the independent stub and the sibling PR notice when applicable. |
| Intent | major | A private child result can require a public terminal explanation. | upheld | Render only the specifically registered outcome reply. |
| Intent | major | Claude may finish a quiet tool-only turn without text. | upheld | Permit correlated tool-only completion with the same independent terminal marker and ready grace. |
| Intent | minor | A linked decision turn can supply the public outcome. | upheld | Accept the exact reply from a trusted continuation. |
| Intent | minor | The hidden disposition tool call can leak in public tool steps. | upheld | Suppress the command, result and private arguments in public rendering. |
| Mechanics | major | Live hook acceptance followed by a lost response can produce a raw copy with a different ID. | upheld | Assign the ID before HTTP and keep a durable processed-ID record. |
| Mechanics | major | Starting a saved idea can succeed before its first input is saved. | upheld | Persist the first input and starting request together and reconcile both. |
| Mechanics | major | The sweep can mark an unresolved start dead. | upheld | Exempt unresolved launch rows until reconciliation yields an outcome. |
| Mechanics | major | Plain chat consent can close a card without durable linkage to the pending work. | upheld | Attach the delivered input and original obligation atomically when resolving the card. |
| Mechanics | minor | A private child report may be handled without prose. | upheld | Let persisted workflow evidence establish handling, and publish an exact response only when warranted. |

### Round 5 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 4:** Existing actionable cards and all required handoff outcomes are covered. Private continuations can publish a matching reply or settle through workflow evidence. Claude tool-only turns can recover. Startup preserves first input and unresolved launches. Typed consent links atomically to its card, and live and offline hooks share a delivery ID.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A saved idea can be submitted twice after acceptance but before the hub records delivery. | upheld | Persist the submit ID before dispatch and use durable machine claims for tracked inputs. |
| Intent | major | A child question can be left waiting without a lead obligation. | upheld | Track same-thread asks with the question and originating work identity. |
| Intent | major | Starter escalations and child failure or death can require lead action. | upheld | Track these trusted notices with their prescribed next action. |
| Intent | major | An unrelated wait can suppress a user request. | upheld | Scope dependency waits to linked obligations and preserve delivery-wide holds. |
| Mechanics | major | Stable queue identity alone does not stop duplicate delivery of a saved first idea. | upheld | Same as the intent finding. Use a persisted submit ID with durable machine acceptance state. |
| Mechanics | major | The account-wait retry could start a canceled build. | upheld | Require current approval in the account placement retry path. |
| Mechanics | major | Typed replies that clear needs can lose their link to the original work. | upheld | Resolve the linked lead needs card and record the delivered answer atomically. |
| Mechanics | major | A child ask can go untracked or be lost after forwarding. | upheld | Track the ask until the lead answers it or the user's linked answer reaches the child. |
| Mechanics | major | Restart can forget an accepted approval before the first launch. | upheld | Persist the current approval on the thread and carry it into trusted replacement context. |

### Round 6 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 5:** Restart-safe submission applies to tracked inputs. Child asks and failure notices are actionable, dependencies hold only their own work, typed needs answers carry linkage, canceled account waits cannot start, and accepted build decisions survive replacement before launch.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Replaying a lost submit acknowledgement can reopen an already completed turn. | upheld | Record the receipt against its saved generation without setting it busy. |
| Mechanics | major | A pre-paste restart can leave an ambiguous input permanently at the queue head. | upheld | Separate safe reservation from dispatch and preserve uncertain input outside the blocking queue once ready. |
| Mechanics | major | A queued or wrong answer could finish a child's ask. | upheld | Match the question ID and settle on child delivery acknowledgement. |
| Mechanics | major | The replacement lead can stop without the previous approval's reminder being armed. | upheld | Transfer and arm the existing obligation and remaining budget. |
| Mechanics | major | A reconciled sub-lead can report to its dead starter. | upheld | Transfer actionable delivery to the current lead without changing launch identity. |
| Intent | major | The current lead may miss a reconciled child's result. | upheld | Same as the mechanics finding. Transfer actionable event delivery without changing launch identity. |
| Intent | major | Restart context can replay a saved idea already delivered or handled. | upheld | Use persisted initial-input delivery and outcome state and keep completed content historical. |
| Intent | major | Opening a lead-created follow-up has no first-turn obligation. | upheld | Track the user's open action within the existing stub scope. |
| Intent | major | A peer's explicit ask can lose follow-through. | upheld | Track the permitted receiver-side answer and preserve the sender's independence. |

### Round 7 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 6:** Lead follow-through moved into an independent stub. Recheck the remaining Claude and Codex turn-end recovery against the narrower IDEA.md, including Send now, compatible hooks, and restart. Findings only about the moved feature are recorded in the earlier rows and carried to the stub.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A recovered turn can become busy again when a lost submit reply is retried. | upheld | Correlate acknowledgements and completions by generation without reopening a finished turn. |
| Intent | major | Browser-terminal Enter can start a newer turn while the older completion arrives. | upheld | Apply the protected generation boundary to Enter and C-m on eligible connectors. |
| Intent | minor | Tool-only fixture refers to a tool from the moved feature. | upheld | Specify and test ordinary tool-only Claude completion. |
| Mechanics | major | Late older completions can release a newer turn or clear its permission hold. | upheld | Use a durable generation fence, hold while unresolved, and apply effects only to the matching turn. |
| Mechanics | major | Crash after Enter can lose the boundary or cause another paste. | upheld | Save the input ID, dispatch intent and candidate boundary before sending. |
| Mechanics | major | Restart during transcript preparation can reserve a sequence twice. | upheld | Persist the reservation with the delivery ID and reuse it while finishing preparation. |
| Mechanics | major | A recovered tool-only turn can publish an earlier turn's reply. | upheld | Read recovered reports only within the confirmed provider turn. |

### Round 8 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 7:** Bind submit acknowledgements and completions to the same generation. Cover browser-terminal Enter, unresolved generation fencing, restart before input acknowledgement and during end preparation, and report reading bounded to the recovered turn.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | An Enter that does not submit can leave the pending fence unresolved. | upheld | Retire rejected or verifiably idle candidates, preserve uncertain text without replay, and reconcile the prior end. |
| Intent | major | Claude startup briefs have no hub submit ID even when their transcripts prove completion. | upheld | Use a durable machine-owned launch identity and test the missed first turn. |
| Mechanics | major | The held queue timer does not reconcile a pending Send now candidate. | upheld | Poll and restore pending candidates while delivery is disabled. |
| Mechanics | major | Browser Enter can be sent before the hub has durable knowledge of the key operation. | upheld | Save the fence and key operation ID before sending, then query the same operation on retry. |
| Mechanics | major | The internally submitted Claude startup brief can fall outside turn generation tracking. | upheld | Same as the intent finding. Carry the machine startup generation through ready and end handling. |
| Mechanics | major | Codex usage may be lost if its cursor persists before the prepared event. | upheld | Save the reading and cursor together and cover reached-limit replay. |

### Round 9 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 8:** Define idle or rejected candidate retirement, reconciliation while delivery is held, a durable terminal key operation, first Claude launch brief identity, and preservation of Codex usage during interrupted completion preparation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A terminal fence can survive without a corresponding machine operation. | upheld | Cancel the undispatched operation durably and reject late requests for that ID. |
| Mechanics | major | A startup ready transition can be saved without delivering its notification. | upheld | Journal readiness with its generation and replay from already-ready state. |
| Mechanics | major | Preparing an older completion can consume a newer turn's usage reading. | upheld | Bound reads to their matched turn and advance shared compatibility state monotonically. |
| Mechanics | major | An uncertain message can disappear after a reload. | upheld | Keep its original chat entry and copy action with the existing uncertainty status. |
| Intent | major | Claude's recovered startup turn can reach a hub that never learned the session was ready. | upheld | Same as the mechanics finding. Replay readiness with the saved generation. |
| Intent | major | An ordinary queued send can stay indefinitely behind its uncertain dispatch. | upheld | Apply the same independent reconciliation and idle retirement to ordinary inputs. |
| Intent | major | An older Codex end can consume the newer turn's limit reading. | upheld | Same as the mechanics finding. Bound evidence to the provider turn. |

### Round 10 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 9:** Limit the feature to normal user chat sent to an idle, already-linked Claude or Codex lead. Remove recovery for startup, Send now, terminal input, and reports. Keep the exclusion guard, durable completion and eligible-submit reconciliation needed for the smaller scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A late real hook from an invalidated chat could release a newer turn. | upheld | Retain and check the invalidated identity for both real and inferred ends. |
| Intent | major | A permission or no-op Enter can drop the original recovery candidate. | upheld | Suspend while ambiguous and preserve the candidate when the operation does not supersede it. |
| Intent | major | Claude StopFailure can lose the turn identity and skip normal failure or limit handling. | upheld | Capture identity with StopFailure and preserve the matched real hook behavior. |
| Intent | minor | Shared user source includes input that did not come from the composer. | upheld | Stamp and persist provenance at normal composer enqueue. |
| Mechanics | major | A crash after paste and before Enter can leave a draft blocking delivery. | upheld | Track Enter intent separately and finish a verified unchanged draft without repasting. |
| Mechanics | major | Claude StopFailure can lose transcript and turn identity. | upheld | Same as intent finding. Capture and correlate failures and rate limits. |
| Mechanics | major | Eager exclusion invalidation can lose a valid completion. | upheld | Same as intent finding. Retain the candidate until supersession is established. |
| Mechanics | major | A replacement lead could paste an ambiguous entry from its predecessor. | upheld | Preserve the original dispatch owner and migrate only safe entries. |
| Mechanics | minor | Reload and Copy behavior require a browser fixture. | upheld | Add targeted Playwright coverage in the existing take-back spec. |

### Round 11 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. The hub could not place an alternate provider.

**Changed since Round 10:** Eligibility is recorded at the composer route. Terminal no-ops preserve ordinary recovery, actual supersession fences late hooks, Claude failures keep normal behavior, and queued input can survive a pre-Enter interruption or replacement without a second paste. Uncertain input has browser coverage.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A saved Enter intent can strand a verified pending draft after a definite key failure. | upheld | Retry only Enter on proven failure, and use the existing terminal for resolving real uncertainty. |
| Intent | major | Send now can bypass an unresolved ordinary submit claim. | upheld | Require reconciliation at the route and suppress the action while acceptance is unresolved. |
| Mechanics | major | Steering can share the previous provider identity and still need the real end. | upheld | Disable inference without discarding the real hook for a steered turn. |
| Mechanics | major | Restart can lose an overlap suspension before its input response arrives. | upheld | Persist the suspension at both ends before dispatch and reconcile before applying a held end. |
| Mechanics | major | An unchanged draft after uncertain Enter can keep blocking later chat. | upheld | Allow guarded clearing only for a verified machine draft, retaining its original message and uncertainty. |
| Mechanics | minor | The New thread attachment path shares the message route. | upheld | Use explicit normal-composer origin and a provenance fixture for New thread attachments. |

### Round 12 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. The hub could not place an alternate provider.

**Changed since Round 11:** Steered turns retain their real hook. The overlap guard survives a lost response. Verified unchanged drafts can retire safely without losing the text, and composer provenance excludes the New thread attachment path.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Send now for a different entry could paste into the unresolved draft. | upheld | Hold every app paste into that session until the draft is resolved. |
| Intent | major | An overlap suspension can have no machine operation after a hub restart. | upheld | Share the operation ID and cancel it durably before restoring inference. |
| Intent | major | Codex may accept real hooks without a turn ID. | upheld | Require previously demonstrated matching hook identity for recovery and keep legacy sessions on normal handling. |
| Mechanics | major | A saved overlap fence can outlive an undispatched machine operation. | declined | Duplicate of this round's second intent finding. Spec step 5 uses a shared ID and durable cancellation before restoring inference. |
| Mechanics | major | Send now on a different entry can paste into an unresolved draft. | declined | Duplicate of this round's first intent finding. Spec step 1 holds every app paste into the affected pane. |

### Round 13 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. The hub could not place an alternate provider.

**Changed since Round 12:** Recover only after an acknowledged ordinary chat send and while both services remain running. Remove interrupted-input and readiness recovery, durable dispatch and overlap journals, custom paste retries, and uncertain-input UI. Keep completed-turn deduplication and disarm inference around excluded input.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Machine-side preparation can change a newer turn before the hub rejects a late duplicate. | upheld | Check the correlated receipt before live or spooled effects, using hub confirmation after an uncertain acknowledgement. |
| Intent | major | The IDEA also promised safety for turns where inference never applied. | upheld | Scope the guarantee to duplicates of an accepted recovery and preserve existing handling for excluded overlap. |
| Mechanics | major | A late real hook can mutate the machine before the hub checks its duplicate key. | declined | Duplicate of the first intent finding. Spec step 4 checks both live and raw-spooled hooks first, including a lost proposal acknowledgement. |
| Mechanics | minor | Generic 2xx delivery does not authorize clearing local activity. | upheld | Define typed applied, replayed and discarded outcomes and require an exact matching response. |
| Mechanics | minor | Restart validation did not verify the surviving completed receipt. | upheld | Test both services restarting after committed recovery, then a late real hook while a newer turn is active. |

### Round 14 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. The hub could not place an alternate provider.

**Changed since Round 13:** Guard live and raw-spooled hooks before machine-side effects when the hub may have already applied recovery. Give proposals a typed outcome and test durable duplicate protection after both services restart. Narrow the guarantee to already-applied recovery.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The next send can precede the acknowledgement that cleared machine activity. | upheld | Carry the durable prior receipt on the next submit and test two consecutive missed hooks. |
| Intent | minor | Final Codex steps can arrive after the hub closes the recovered turn. | upheld | Flush through the matching completion boundary and reset only the finished generation. |
| Mechanics | major | A replayed proposal can look discarded after restart despite prior commitment. | upheld | Consult the exact durable receipt before rejecting an old run and replay it in the restart test. |
| Mechanics | major | Agent hook data can cross into the machine-owned recovery protocol. | upheld | Validate source fields and reserve proposal and winner operations for machine-owned live and spool paths. |

### Round 15 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. The hub could not place an alternate provider.

**Changed since Round 14:** Carry the prior committed receipt into the next queued send, flush only the recovered Codex turn's steps, check committed recovery before rejecting old-run replay, and keep internal decisions out of agent-originated hooks.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The latest-recovery handoff could overwrite older committed receipts. | upheld | Keep independent receipt keys and replay the first late hook after the second recovery during a third turn. |
| Mechanics | major | Waiting for the hub while holding the machine lock can deadlock a next submit. | upheld | Release before relay and recheck the local generation afterward. |
| Mechanics | major | A lost real-winner acknowledgement can strand the reserved real hook. | upheld | Use the same bridge delivery ID and resume a reservation that has not completed. |
| Mechanics | minor | Same-millisecond spool filenames can reorder final steps and the recovery proposal. | upheld | Add an explicit acknowledgement barrier and a targeted fixture. |

### Round 16 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 15:** Preserve individual committed receipts, release machine locks during hub calls, resume a real-hook reservation under its stable bridge ID, and confirm the final step events were accepted before proposing recovery. Scope unchanged.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A raw retry can prepare a real winner already present in the prepared spool. | upheld | Check by delivery ID first, reuse the prepared event, and retire the redundant raw entry. |
| Mechanics | minor | A final step flush can be empty while earlier batches still await delivery. | upheld | Require acknowledgement of all step IDs from the matched turn. |

### Round 17 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 16:** Reuse already-prepared real-hook events before replaying raw copies. Include outstanding earlier step batches in the recovery delivery barrier.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A raw duplicate can arrive after the prepared real winner is accepted and unlinked. | upheld | Persist the completed marker before unlink and cover replay after removal. |
| Mechanics | major | A queued proposal can survive a same-build machine restart. | upheld | Check the current process nonce inside the hub thread lock before applying any uncommitted proposal. |
| Intent | major | Raw replay can occur after the prepared event is removed. | declined | Duplicate of this round's first mechanics finding. Spec step 3 already persists the completed reservation before unlinking and requires the after-removal fixture. |

### Round 18 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 17:** Persist real-hook completion before unlinking its prepared spool file and require a fresh authenticated machine process-instance check inside the hub thread lock for an uncommitted proposal.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | A reverse-check timeout can block the shared ordered event spool. | upheld | Send optional proposals out of band with a bounded reverse check and verify ordinary delivery across two sessions. |
| Mechanics | major | A real hook can start before the proposal and still race it during step preparation. | upheld | Disarm the matching candidate before machine-side changes, under session serialization. |
| Mechanics | major | A real-winner preparation restart can lose its Codex reading after advancing the cursor. | upheld | Persist the reading and cursor together and test restart before spool creation. |

### Round 19 — 2026-12-05

**Lanes:** intent and mechanics (GPT, gpt-6.2-sol). Cross-family: no. Both requests landed on GPT.

**Changed since Round 18:** Send optional recovery proposals separately from the ordinary event spool with a bounded reverse check. Let a real hook disarm an unproposed recovery before preparation. Preserve its matched limit reading with its cursor during real-winner preparation. The user kept the live-only scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | The reverse check can block a normal event at the head of the shared spool. | upheld | Do the check outside the lock and require a fresh check plus uncontended lock for applying it. |
| Intent | major | Temporary reverse-check failure can abandon an eligible missed hook. | upheld | Use a live retryable outcome without changing the ordinary event path. |
| Intent | major | Reading usage for a proposal can consume the real hook's reading. | upheld | Read the matched interval without cursor side effects until acceptance. |
| Mechanics | major | A reverse check can block the shared event spool through the hub lock. | declined | Duplicate of this round's first intent finding. Check without holding the lock and exercise a same-thread event at the spool head. |
| Mechanics | major | A transient check failure can strand the eligible turn. | declined | Duplicate of this round's second intent finding. Retain a live retryable candidate. |
| Mechanics | major | Replay after a pre-spool restart can allocate a later end sequence for an older real winner. | upheld | Save its original sequence and generation before preparation and add the newer-turn restart case. |

### Round 20 — 2026-12-05

**Lanes:** intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 19:** Verify live machine instance outside the thread lock and require a nonwaiting lock acquisition afterward. Retry temporary check failures, keep tentative Codex usage reads non-mutating, and retain the real winner's original sequence through preparation and replay.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Loss of the winner reply can precede the first sequence reservation. | upheld | Persist the sequence before the hub winner call and test Send now before raw replay. |
| Mechanics | major | A stale winner can still clear permission or apply account switch effects. | upheld | Apply session effects only to the matching generation. Keep account observations ordered by time. |
| Mechanics | major | Lost retryable response can retire an otherwise eligible proposal. | upheld | Keep the same live proposal retryable and use durable acceptance to deduplicate. |
| Mechanics | minor | The restart fixture queued a proposal despite the nonwaiting lock rule. | upheld | Test the immediate retryable response and a fresh check after restart. |
| Intent | minor | Validation contradicted the nonwaiting lock rule. | declined | Duplicate of this round's mechanics finding. The revised test requires an immediate retryable result and a new process check after restart. |

### Round 21 — 2026-12-05

**Lanes:** intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 20:** Allocate a real hook's sequence before arbitration, gate session-level effects on its current generation, keep the same live proposal retryable when its reply is lost, and align the restart fixture with nonwaiting acquisition.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | The prior sequence rule conflicted with ignoring an already-committed recovery. | upheld | Check known receipts before reserving. A still-uncertain hook may reserve one unused ordering slot without applying it. |
| Mechanics | major | Restart can lose the identity needed to match a genuine real winner. | upheld | Use the accepted input's durable generation, and record a newer terminal cutoff when applicable. |
| Mechanics | major | An account switch or later cursor advance can lose the saved real hook's usage evidence before preparation. | upheld | Snapshot the original account, turn interval, and reading in the reservation before arbitration. |

### Round 22 — 2026-12-05

**Lanes:** intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 21:** Replace automatic recovery with metadata-only timing along the existing bridge, machine, and hub paths. Review the full new Spec. The old recovery design and its review record are history.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | A trace can omit the provider-to-bridge gap observed in the real cases. | upheld | Join the exact Codex provider thread and turn ID to task_complete in the bound rollout. |
| Mechanics | major | The outbound spool wait is not isolated from transport. | upheld | Timestamp each relay attempt and carry its identity to the hub arrival. |
| Mechanics | major | Hub arrival to applied time combines lock waiting and processing. | upheld | Capture entry to the locked callback and verify the interval in the fixture. |
| Mechanics | blocking | Service log writes can delay hooks or queue release. | upheld | Defer asynchronous output through a bounded sink and exercise slow and failed output. |
| Intent | minor | Outbound spool wait cannot be isolated across hosts. | declined | Duplicate of the relay timing finding in this round. The matching machine-side receipt and relay attempt distinguish local waiting. |

### Round 23 — 2026-12-05

**Lanes:** intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 22:** Join the exact provider completion to the bridge, tag each outbound relay attempt, time hub lock entry independently, and bound asynchronous service log emission. Review the passive diagnostic scope.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | The successful retry can include unrelated earlier request time. | upheld | Record each attempt end and derive initial wait, per-attempt duration, and retry gaps separately. |
| Mechanics | minor | A raw-spool preparation can be paired with the first live receipt. | upheld | Measure from the carried receipt of that preparation and test both paths. |
| Mechanics | minor | The posting process may timestamp too late to include bridge startup. | upheld | Capture entry in hook-in before reading input or spawning. |
| Mechanics | minor | Live Codex preparation can include draining earlier step events. | upheld | Document that part of the measured preparation interval. |

### Round 24 — 2026-12-05

**Lanes:** intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 23:** Identify initial spool wait, each relay request, and retry gaps. Separate first receipt from the matching preparation receipt, timestamp bridge entry, and explain live Codex step flushing.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Live and offline copies can share a trace while using separate relay attempts. | upheld | Join attempts by trace and prepared delivery ID. |
| Mechanics | minor | Missing attempts can inflate computed wait. | upheld | Require firstness or adjacency evidence, with unknown intervals across restart when necessary. |
| Mechanics | minor | Body buffering can appear as lock wait. | upheld | Time the actual lock request separately and assert it in the fixture. |
| Intent | | No findings. | | |

### Round 25 — 2026-12-05

**Lanes:** intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 24:** Cut the diagnostic to the three user-approved timestamps. Remove per-attempt relay accounting and request or lock breakdown. Retain metadata-only correlation, privacy, and nonblocking logging.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A raw retry can move the apparent first-contact timestamp. | upheld | Separate first observed contact from the receipt carried by the matching delivery. |
| Mechanics | minor | A trace can have more than one applied delivery. | upheld | Correlate by trace and exact delivery ID under existing hub rules. |
| Mechanics | minor | A native provider ID could interfere with an existing lifecycle field. | upheld | Keep provider IDs within diagnostic-only hook_timing metadata. |
| Mechanics | minor | The transcript-read wording appears to prohibit existing hook behavior. | upheld | Limit it to added diagnostics and document existing processing in the measured interval. |
| Mechanics | minor | A stalled bridge logger was not explicitly tested. | upheld | Require normal post or spool completion while the logger fixture stays blocked. |
| Intent | | No findings. | | |

### Round 26 — 2026-12-05

**Lanes:** intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 25:** Distinguish first contact from match-to-delivery receipt, preserve lifecycle fields, document the existing processing interval, and explicitly test a blocked bridge logger. Review stays within three timestamps.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | | No findings. | | |
| Mechanics | minor | A missing independent breadcrumb can hide a usable interval. | upheld | Allow a matching applied record to supply carried timestamps. |
| Mechanics | minor | Live receipt is ambiguous relative to body decoding. | upheld | Capture after authentication and before buffering or parsing. |
| Mechanics | minor | Startup replay may drop metadata before ordinary draining starts. | upheld | Assert timing through the existing machine-down startup fixture. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Trace bridge and machine receipt, tricky | Machine hook bridge, service, shared timing helper, machine fixtures and router, connector timing manifests and contract | Standard (Gemini, gemini-4-hydrogen, high) | wc-f154b9755e94-worker-5 | `node --test machine/test/char-hook.test.js machine/test/service.test.js machine/test/name-guard.test.js` | done |
| T2 | Trace saved hub application, tricky | Hub session event handling and viewer fixtures | Standard (Gemini, gemini-4-hydrogen) | wc-f154b9755e94-worker-3 | `node --test viewer/test/app-hub.test.js viewer/test/app-chat.test.js` | done |
| T3 | Document trace lookup and interpretation | Machine and viewer APIs and read-only lookup fixture | Standard (Gemini, gemini-4-hydrogen, high) | wc-f154b9755e94-worker-4 | Synthetic Codex rollout exact-match lookup and privacy check | done |

## Log

- 2026-12-05 Scope confirmed. Existing quiet-turn suite passed 29 tests and explicitly excludes the lead from its current rule.
- 2026-12-05 Collin replaced both proposed UI controls with automatic follow-through. The earlier mockups are superseded.
- 2026-12-05 Collin asked for a card at the end of a report-only investigation whenever it finds a fix worth offering. Added D10 after the first review started. The pre-change opinions can still inform the rest of the design. Review D10 before approval.
- 2026-12-05 Paused before further review at the review budget. The Spec contains the settled changes from Round 3.
- 2026-12-05 Collin chose to keep the full plan. Review budget reset.
- 2026-12-05 Lead follow-through remained the only area with major findings in this round, after three consecutive rounds with findings in that area. The turn-end recovery area has no new findings in this round. Offer the user a split before another review.
- 2026-12-05 Collin chose the split. Posted the independent Automatic lead follow-through stub in Agents & workflow. The stub points to the pre-split plan and review record. This thread now covers missed turn-end hooks only.
- 2026-12-05 The narrowed plan reached its review budget after the split. All fixes from Round 9 are in the Spec. Wait for the user's choice before starting a new review.
- 2026-12-05 Collin chose ordinary chat turns first. The first release follows D45 and review restarts against the narrower Spec.
- 2026-12-05 The ordinary-chat plan reached its review budget. Round 12 changes are incorporated. No implementation has started.
- 2026-12-05 Collin chose Live recovery first. Review budget reset to review the smaller Spec.
- 2026-12-05 The live-only plan reached its review budget. All Round 15 changes are incorporated. Wait for the user's choice before further review.
- 2026-12-05 Collin chose Keep going. Review budget reset for the live-only scope.
- 2026-12-05 Review reached its budget since the last Keep going. Round 18 fixes are incorporated. Wait for the next choice before reviewing again.
- 2026-12-05 Collin chose Keep going again. Review budget reset.
- 2026-12-05 Review paused at its budget again. Round 21 fixes are in the Spec. No implementation has started.

- 2026-12-05 Retrospective check of recent retained turn metadata. For Codex and Claude on this machine, 319 hub turns could be unambiguously time-matched to one provider completion by the sampled timestamp rule. Three showed at least a 40-second gap. These were a card reply, a child result, and a worker startup, so none supplies a measured ordinary-composer example for the current Spec.
- 2026-12-05 Strongest case is this thread's Codex lead. Its turn started at 23:09:24.640 UTC, Codex recorded a successful `task_complete` with a final reply at 23:09:46.326, and the hub recorded end at 23:11:28.207. The hub delivered the next question-card press at 23:11:28.382. Delay from provider completion to hub end was 101.881 seconds. A separate Codex sub-lead recorded a completion at 22:51:36.476, with its hub end and next queued result at 22:52:23.494 and 22:52:23.612 UTC. The result had been recorded before this interval. Both cases occurred while the machine and hub services remained running.
- 2026-12-05 The records confirm late hub completion, but do not record when the bridge invoked or delivered either specific hook. The turn could have been delayed at the provider, bridge, or service. No live sampled Claude or Codex session was simultaneously active and had a verified finished latest turn. The historical scan was limited to retained turn history and matched timestamp windows; its counts are not an incidence estimate. Review remains paused pending the next decision.
- 2026-12-05 Collin chose Trace the delay. Replaced the recovery Spec with passive timing. Review restarts on the diagnostic scope.
- 2026-12-05 The diagnostic plan reached its review budget. The Round 24 changes are saved. Implementation remains pending.
- 2026-12-05 Collin chose Start with three timestamps. Review budget reset for the smaller diagnostic.
- 2026-12-05 Ready check passed. The hub and machine are reachable and booted from commit `816d4642a2`. The thread uses Codex and its preflight passed. Claude is installed; the planned hook fixtures use synthetic input.

Build accepted: approval a4658097-b99c-48bc-987e-a478c6203c26

- 2026-12-05 — Accepted build approval `a4658097-b99c-48bc-987e-a478c6203c26` for the current three-timestamp Spec.
- 2026-12-05 — T3 first attempt returned a passing fixture, but bigger-scout review found the literal documented shell command was invalid and the fixture exercised extracted JavaScript. It also found permissive provider IDs, calendar timestamp parsing, a malformed-row ambiguity and ambiguous advice on early breadcrumbs with no delivery ID. Rebriefed for the same ownership at Standard, one effort step up.
- 2026-12-05 — T1 ownership includes connector manifest data and its contract so hook eligibility follows explicit connector metadata under the name-dispatch rule. T2 consumes the same eligibility contract at the hub.
- 2026-12-05 — T1 first attempt introduced the intended timing and fixtures, but acceptance found that ingress defaults created partial metadata for an untraced hook and the sanitizer normalized invalid calendar dates. Rebriefed to require valid timing on the actual ingress, leave legacy payloads without a timing field, and cover the cases in fixtures. Standard, one effort step up.
- 2026-12-05 — Choice: T3, command: documented a copy-pastable shell heredoc with explicit arguments and strict UTC date round-tripping. Matches UUIDs case-insensitively and prints a three-field JSON record.
- 2026-12-05 — Choice: T3, lookup: repeated matching headers are allowed, JSON primitives and malformed records fail silently, and completion rows with invalid unrelated turn IDs are skipped.
- 2026-12-05 — Choice: T3, fixture: runs the literal Markdown shell blocks with /bin/sh and synthetic rollout paths containing spaces.
- 2026-12-05 — T3 accepted (band: bigger-scout): final branch head `8b33567d73d5d5a9a43455ca21889a6944c13034`, five lookup fixtures passed independently, and diff whitespace check passed.
- 2026-12-05 — Choice: T1, wire format: canonical ISO UTC milliseconds, environment handoff from the bridge entry process, and manifest tables for exact native-label and event-type eligibility.
- 2026-12-05 — Choice: T1, privacy validation: strict canonical calendar timestamps, UUID native thread/session IDs, and UUID or 1–32 decimal digit native turn IDs. Unknown providers and missing required metadata are omitted.
- 2026-12-05 — Choice: T1, emission: asynchronous fd 2 writer bounded to 64 pending lines and one in-flight write, with a zero-byte write treated as failure. Linux uses an unreferenced watchdog with a fixed five-second deadline.
- 2026-12-05 — Choice: T1, ingress: receipt source must agree with direct or raw-spool entry, and only managed compatible hooks with actual ingress timing carry it forward.
- 2026-12-05 — T1 accepted (band: self): final branch head `accff0fd258f0fc8d4001ece2277c570330c21da`. Independently passed 167 machine/connector tests and registry check, then reran all seven bridge tests after the fixed watchdog and attachment ordering changes.
- 2026-12-05 — Choice: T2, sink tests: injected a bounded logger through the Hub constructor and captured stderr only on the isolated fixture's child.
- 2026-12-05 — Choice: T2, hub tracing: normalized the existing accepted turn-end aliases for manifest validation and isolated synchronous logger failure from event handling. The boot-clone fixture supplies the shared helper when testing local edits.
- 2026-12-05 — T2 accepted (band: self): final branch head `aa72ef2aa8c1e61099f72d82e9f0969bd81ac43e`, independently passed 186 viewer tests and two name-guard checks in an isolated integration checkout with T1.
