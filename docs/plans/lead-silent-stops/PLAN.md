---
slug: lead-silent-stops
status: ready-for-review
created: 2026-12-05
---

# Recover missed turn-end hooks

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

## Spec

Automatic lead follow-through moved to the independent **Automatic lead follow-through** stub on Collin's decision. The pre-split Spec and review record are preserved at commit `e3b65be0218a89c153ffb7a6c0349beabc390777`. The remaining feature ends at Wheelchair recognizing the missed turn end and allowing normal queue delivery.

### Wheelchair misses a turn end

For a Codex session with a bound rollout, take a file identity and complete-row position before sending an ordinary turn through Wheelchair. Tie that position to the accepted submission. Look only at newly appended complete records for the current turn. Require matching start and successful completion evidence and a ready pane that stays ready through the existing recovery grace period. A missing or replaced file, a partial row, conflicting turns, interrupted work, a permission prompt, or an unbound session supplies insufficient evidence.

A late real hook and the inferred completion must be correlated before either mutates the current turn, advances its end sequence, copies steps as final, or releases queued input. Confirm that the supported Codex notify payload and rollout expose the same stable turn identity, using metadata only. Use that identity together with the bound session and the local submission generation. If stable identity or successful completion cannot be established for a given turn, leave transcript recovery disabled for it. An arrival-order sequence or unchanged file length alone cannot establish that a late hook belongs to the previous turn. Persist the accepted identity and completion state as needed to survive restart; recheck the active generation at the point of recovery. Pass accepted recovery through the normal machine and hub turn-end handling, including transcript flush and delivery. Keep normal hook behavior for older payloads outside recovery eligibility.

Correlate machine submit acknowledgements and turn-end events for eligible turns by local generation and stable submission ID. Persist the hub submission ID before dispatch. On the machine, persist the corresponding session, candidate generation, file identity, row boundary, and accepted state before returning success. Reserve the generation and boundary before any paste or Enter. Mark dispatch intent durably before touching tmux; before intent the same ID may safely dispatch, afterward a crash with unknown acceptance must reconcile through current provider input or terminal evidence instead of pasting again. A genuinely unresolved attempt must not be reported as accepted. A lost acknowledgement may be retried after the machine already finished and the hub processed its completion. Return the saved acceptance and end state for that generation without pasting again. When the hub reconciles that reply, clear the accepted queue entry and preserve the already ended state. If the completion is still in transit, apply the accepted generation once and let its completion close it. Never reopen the finished generation or alter a newer active generation. Test completion-first and acknowledgement-first ordering at the hub, with at least one more queued message available for delivery. Restart the machine after sending Enter and before persisting acceptance, then verify the saved candidate can recover the same turn without a second paste.

For Claude, the configured CLI session ID is known before launch. Establish the main transcript identity and position before an eligible accepted submission, checking that it belongs to the configured session. A newly created transcript may use a zero baseline only after proving that it belongs uniquely to the just-launched session. For a Claude startup brief that the machine itself types, create and persist a launch-derived submission ID and candidate before the allow-starting submit. Associate it with the configured Claude session and reconcile it on readiness and service restart. Carry the accepted generation through readiness reporting so the hub can join it with completion in either order. Make that ready event replayable: save its ID and payload atomically with the local ready transition, then use the existing durable spool. Startup replays an unspooled ready record with the same ID even when readiness polling would skip the already-ready session. Applying ready after a saved completion enables delivery without reopening that turn. Do not require a composer queue entry for this first turn. Test a missed first-turn Stop with a reviewer report or message queued behind the brief, including a service restart during startup dispatch and a restart after recording ready but before the ready event reaches the spool. A recovery candidate needs a fresh main-chain `turn_duration` row belonging to that submission's user-message UUID, completed main-chain assistant activity, and the ready-pane grace. An ordinary Claude turn that ends after a tool call can qualify with matched completed tool activity and the same independent end marker, even when it has no public text. A stop-hook summary or intermediate assistant row alone is insufficient. Do not count side-chain, compaction, canceled or failed work as a normal completion. Check only metadata and keep fixture message content synthetic.

The installed Claude Stop and StopFailure bridges are synchronous. Capture the most recent main input's UUID from the specific session transcript at the hook boundary, before relay or spooling, and carry that identity through delivery. Use the same main-input UUID for the transcript candidate and correlate both with the active generation. Require this identity for transcript recovery eligibility. A hook without an identity remains on the existing compatibility path when recovery is not armed. A malformed, late, or duplicate event must not end a newer eligible turn. Confirm in the paired fixture that valid hooks still settle before the recovery marker becomes available, and that the marker is written independently when the usual hook does not report.

Assign each translated hook event its delivery ID in the bridge before the initial HTTP attempt, and retain the same ID in any offline copy. Before persisting the turn as inactive, persist the prepared completion event, its stable delivery ID, the active generation it closes, and its sequence together. A live request or raw spool record for a previously processed turn-end ID reuses the recorded outcome before hook preparation or sequence allocation. Retain the machine's per-session turn-end ID record after spool acknowledgement until the session is retired and its spool entries drained, so a lost live response cannot reapply the completion. Reserve any end sequence durably against the hook or recovery delivery ID before transcript copy or step flush can persist state. A restart of a preparing event reuses its reservation and processes only the preparation still needed. Preserve transcript and step deduplication during this replay. For Codex, compute the turn's usage reading and cursor advance together from the matching rollout interval. Read only records attributable to that turn, never rows from the next provider turn. Use the matched interval even if a shared usage cursor has already advanced farther, and advance the shared cursor monotonically. An older completion must not consume a later turn's usage or limit reading. Save the reading or explicit absence with the new cursor on the preparation record before step flushing or another write can persist the cursor. Replay uses the saved reading and must preserve its account, limit and expiry. The preparation-crash fixture must prove a reached limit is delivered once and still holds or switches the matching session through the existing policy. Exercise an older completion prepared after a newer turn has already recorded a limit. A stale generation may contribute its account reading but cannot apply a session-level turn or limit transition to a newer active generation. Use the normal event spool after that write. If the service restarts before the spool write, replay the saved prepared event under the same delivery ID before processing later events for that session. A replay must send the saved payload, without repeating transcript preparation, generating another sequence, or ending a newer turn. For a raw hook already in the spool, reuse that raw entry's delivery ID in the durable record and atomically replace the matched raw entry with the saved prepared event, at its existing position in spool order. On startup reconcile saved completions before preparing raw hooks. If the matching entry is already prepared, retire the saved record without reapplying it. If the raw entry is still present, replace it without running the hook again. Clear the saved event once the spool durably owns it. Cover a restart after committing local completion but before spooling, another after spooling but before clearing the record, and a raw-hook preparation crash before the original spool entry is replaced. Also cover a successful live hook whose HTTP response is lost and whose raw copy is spooled, and a crash after reserving the sequence during transcript or step preparation. Assert one sequence allocation and one hub transition on the compatibility path too.

For **Send now**, snapshot the connector recovery boundary before sending. If it steers the same active provider turn, retain the old start boundary and associate the added input without resetting the generation. If it starts a new turn from an idle pane, take a fresh generation and use the new pre-submit boundary to bind the new provider turn. Correlate by complete newly appended main-input or start records and provider identity where present. A late completion from the prior generation can be recorded without closing the new active turn. When records cannot yet tell steering from a new turn, keep both boundaries pending and arm recovery only once the transcript identifies the active generation. The hub saves the pending generation fence before it can handle a competing completion. While the boundary is unresolved, keep the queue held and retain relevant completions for reconciliation. Run reconciliation on the existing periodic tick and on startup even while canDeliver is false. Read the machine's saved outcome for the stable operation ID under the thread lock. Update the pending fence on matching machine evidence, a definitive rejection, or the verified idle retirement below. Reconciliation itself sends no input. Apply turn-ending effects only to the generation the machine confirms accepted the current input. An older generation's completion may update its own history, but cannot release the active queue, publish a report for the newer generation, or clear that generation's permission and needs hold. Do not use a larger arrival sequence as a substitute for matching identity. Test Send now after a missed hook with a second missing hook, and Send now that steers a still-active turn.

For ordinary queued submissions, Send now and terminal keys, reconcile saved candidates even when they block delivery. Retire the pending fence when dispatch is definitively rejected or the key is known not to submit input. Restore the previous generation and apply a retained completion to it if it belongs there. A dispatch-intent record with uncertain acceptance can stay pending while there are signs of a busy pane, pending input or a permission hold. If ready-with-no-pending-input and no new provider turn remains stable through the recovery grace, retire the uncertainty without treating the input as sent and without replaying it. Preserve any uncertain composer message and its delivery status outside the blocking queue. Carry it through the thread history response and render the original text in its existing chat bubble at the same position after reload, using the existing **may already be sent** status and a copy action. Do not show Send now or Take back on that historical entry. If late evidence confirms delivery, update that same entry without a duplicate bubble. Test that the text is available after reload and a later message goes through. For Enter without a composer message, there is no chat message to preserve. Apply any retained older completion only to its original generation, then use the resulting ready state. Test ignored Enter, definite failure, and restart after dispatch intent but before the key is sent. Also test an ordinary queued send with dispatch intent but no tmux input. Once the pane is proven idle, preserve its text in thread history and deliver the next queued message.

Apply the same generation boundary to browser-terminal Enter and C-m on Claude and Codex. Before making the machine call, save a stable key-operation ID and pending generation fence under the hub thread lock. Capture the pre-key state under the same machine session serialization that protects submit and completion. Keep the key operation's reservation, dispatch intent, and result in the same machine journal as eligible submits. On a lost response, query or recover that durable operation by ID instead of pressing the key again. Keep the fence after hub restart until reconciliation. If the machine journal has no operation or has a reservation with no dispatch intent, cancel that ID atomically under the machine session lock and durably record a cancellation before retiring the fence. Reject any delayed dispatch for the canceled ID; if dispatch intent already exists, use the uncertain path. Leave an unsent terminal draft intact. Its presence does not prevent retiring the known unused operation, but queued input must not be merged into the draft while it is pending. Return the generation or pending generation boundary to the hub's keys route; mark busy and set the stale-end guard only for accepted active-input handling, not on every Enter. If the key just steers the active input, preserve its identity. If it starts a newer turn while an older completion is pending, that older completion cannot release the queue. Do not change how navigation, permission prompts or compaction keys are handled. Test Enter that starts or steers a turn and a late completion while a later message is queued. Also test the machine sending Enter before the reply is lost and the hub restarts, and a hub restart before the machine reserves the operation followed by a delayed dispatch for the canceled ID.

For a recovered reviewer, verifier or researcher completion, use the confirmed provider turn identity and start and end boundaries to read only that turn's final report from the copied transcript. Carry enough metadata in the prepared event to find those boundaries in the copy; do not assume the source and copy have identical byte offsets. Never fall back to earlier assistant text for a recovered event. If there is no final report in that turn, leave reporting debt in the existing quiet check. Test a recovered tool-only turn following an earlier turn that contained a report, plus recovery of a valid report.

Keep the existing Antigravity pane/transcript fallback and Kimi wire polling. First Codex turns without a bound rollout and Pi misses have no new automatic recovery path in this plan. Evidence: `connectors/claude/machine.js:70-74,90-93,104-114`, `connectors/codex/machine.js:140-148,190-196`, `connectors/codex/hub.js:48`, `machine/test/aside-probe.sh:91`, `connectors/agy/machine.js:272-294`, `connectors/kimi/machine.js:188-230`.

Use the isolated service test pattern in `machine/test/agy-submit-recovery.test.js`. Cover a missed hook with queued input, real-before-recovery and real-after-recovery, including after the next delivery starts, and recovery across restart. Exercise unbound, ambiguous, interrupted, partial, and replaced file cases, and late or missed hooks around Send now. Include focused fixtures for paired Codex and Claude notifications and transcript evidence, including a generic Claude tool-only completion from an ordinary tool call, with all message text synthetic.

Validation:

- `node --test machine/test/agy-submit-recovery.test.js machine/test/codex-submit-recovery.test.js machine/test/claude-submit-recovery.test.js machine/test/service.test.js machine/test/char-hook.test.js machine/test/name-guard.test.js`. The Codex and Claude recovery fixtures are new.
- `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js`. Exercise an inferred completion and its delayed real counterpart against a hub with queued input.
- Document supported recovery conditions alongside the existing connector lifecycle description in the machine API. Update the user guide and its index when describing what happens to queued messages.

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

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-05 Scope confirmed. Existing quiet-turn suite passed 29 tests and explicitly excludes the lead from its current rule.
- 2026-12-05 Collin replaced both proposed UI controls with automatic follow-through. The earlier mockups are superseded.
- 2026-12-05 Collin asked for a card at the end of a report-only investigation whenever it finds a fix worth offering. Added D10 after the first review started. The pre-change opinions can still inform the rest of the design. Review D10 before approval.
- 2026-12-05 Paused before further review at the review budget. The Spec contains the settled changes from Round 3.
- 2026-12-05 Collin chose to keep the full plan. Review budget reset.
- 2026-12-05 Lead follow-through remained the only area with major findings in this round, after three consecutive rounds with findings in that area. The turn-end recovery area has no new findings in this round. Offer the user a split before another review.
- 2026-12-05 Collin chose the split. Posted the independent Automatic lead follow-through stub in Agents & workflow. The stub points to the pre-split plan and review record. This thread now covers missed turn-end hooks only.
- 2026-12-05 The narrowed plan reached its review budget after the split. All fixes from Round 9 are in the Spec. Wait for the user's choice before starting a new review.
