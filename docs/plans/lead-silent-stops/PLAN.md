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

## Spec

### Scope

Recognize a missed turn end after an acknowledged normal user chat message to an idle lead in an already-linked Claude or Codex project thread. The thread-page composer marks ordinary sends explicitly. Persist the origin with the queue entry; the New thread attachment flow and assistant-originated, startup, and internal messages do not opt in. Recovery requires both services to remain on the same running instances from acceptance through the recovery decision. Recovery for Send now, browser-terminal input, startup, reports and other connectors keeps its current behavior. Automatic lead follow-through is in the separate stub. The prior restart-capable design is preserved at `3598ea221`.

### Detect and apply a live completion

1. On an eligible normal submit, capture the bound transcript file identity and complete-row boundary before sending input from an idle pane. Arm recovery on the successful submit response, with an opaque generation tied to that input and the machine-service run. The hub records the expected inference candidate in memory only after it durably records the accepted delivery. Store the accepted input's generation with its delivery state. This durable identity lets a reserved real hook match its own turn after restart without restoring inference. Missing, failed or ambiguous submit acknowledgement does not arm recovery. No new input journal, paste retries, key operation journal, or uncertain-message UI is part of this release.
2. Require established correlation between a real hook and transcript for the current provider session. Codex needs the same turn ID in notify and rollout records. Claude needs a main-input UUID, tied to a matching normal `turn_duration` record and completed assistant or tool activity. Capture the main input identity at the synchronous Stop and StopFailure boundary. Read only complete records appended after the saved boundary. Infer completion only for the matching turn after the existing ready-pane grace with an empty prompt. File replacement, missing identity, incomplete evidence, failure, interruption, permission, a split turn or a different provider session disqualifies inference. Matching real failures and limits still use normal handling.
3. Persist a small machine record of the proposed provider key and generation before sending it as a candidate to the hub. This record exists only to reconcile duplicate handling if the response is lost. It does not restore a candidate for inference after a restart. Send the candidate on a bounded direct machine-authenticated request outside the shared ordered event spool. The hub still serializes its decision with ordinary handling under the thread lock. A proposal timeout never stops the ordinary spool drain. Use a shorter deadline for the reverse instance check than for the outbound request. A temporary reverse-check failure returns a typed `retryable` result without applying or reserving a completion. Retry on the existing live polling interval while the same candidate remains eligible, with at most one in-flight check per candidate. A definite mismatch or superseded generation is `discarded`. Continue normal hook and permission event delivery throughout. If the proposal response is lost, retain the same candidate and proposal ID for bounded retries while still eligible in the same live runs. Revalidate on retry and let a durable applied receipt return the earlier result without reapplying it. After restart or invalidation, discard the volatile candidate and retain only the small receipt lookup marker for genuine hooks.

   Never hold the machine session lock while waiting for a proposal response, step receipt, or hub winner decision. Capture the required local state under the lock, release it before making the call and recheck the relevant generation and operation when applying the response. The hub can submit the next message to this same session before returning, so it must be able to acquire the machine lock. A candidate must not clear machine turn state, consume another turn's usage, or suppress a real hook before the hub accepts it.

   For Codex, flush the matched turn's transcript steps through its completion boundary, then wait for positive hub acceptance of those step events before sending the proposal. Include all pending step event IDs from the matching turn, including earlier periodic batches. An empty final flush does not mean earlier batches were accepted. Enforce this delivery barrier explicitly, independent of spool filename order. If delivery cannot yet be confirmed, leave the candidate pending. Test step files and a candidate produced within the same millisecond. Do not flush past that boundary or reset parser state for a discarded or newer turn.

   The hub checks the current process nonce and candidate through a fresh, authenticated machine status request without holding the hub thread lock or any machine lock that waits on a hub call. The machine creates a new nonce on every process start, including same-build restarts. After the response, enter the hub thread lock without queueing behind other work. If the lock is busy or the response is no longer fresh, return `retryable` and do another fresh check on retry. Under the acquired lock, recheck the live candidate and generation against hub state before committing. The fresh check is the live decision point. A proposal cannot spend a restart interval queued behind an operation and then reuse the old check. Never substitute a cached build version or the proposal's own run ID. If the hub or machine restarts, discard unfinished live candidates. An event replay from an old run or invalidated candidate has no turn-end effects.

   A matching real hook that arrives before any proposal is recorded disarms the matching candidate under machine session serialization before any sequence, usage, or step preparation. That real hook can then follow the normal path. For a matching real hook that races a proposal or an unknown response, use the machine-authenticated hub path under the thread lock to decide once which event applies. If recovery already applied, tell the machine to skip the real duplicate. Otherwise reserve the real hook as the winner before preparing it. The hook bridge assigns the delivery ID before attempting HTTP and uses the same ID in the offline copy. Check the local committed receipt and any already-known exact hub receipt read-only before reserving. A known duplicate is ignored without allocating a sequence. If the proposal's outcome is unknown, under machine session serialization persist the real delivery ID, original generation and one ordering slot before the winner call. The slot can remain unused if the hub confirms recovery already won. An unused slot does not emit an end or authorize a turn-state change. A retry reuses that slot. Releasing the lock for arbitration lets a subsequent submit observe the reserved sequence as its cutoff. A reservation alone is not completion. Before arbitration, snapshot the original provider account, transcript file identity and matched turn interval. Extract any Codex usage reading from that immutable interval without moving the shared cursor. Persist the reading or explicit absence and source boundary with the reservation so a newer turn or account switch cannot change the data attached to the old hook. Reusing the reservation reuses its sequence, even if another submit started after restart. Resume old preparation only for the saved generation and never clear newer machine activity or steps. An old real completion reaches the hub with its original sequence. The hub must not let a stale reserved winner close the current turn, change its activity or permission and needs state, release its queue, apply a session rate-limit hold, or trigger a switch. It can contribute usage to the original account only under normal observation-time ordering. Session effects require a matching current generation and sequence. Resolve a reserved real winner after hub restart against the durable accepted input generation, even though the live inference candidate is gone. If the same turn is active, allow its real end to release the queue. When a later submit or accepted turn-producing terminal Enter advances the session, retain its generation and cutoff in the hub state. Have the terminal key response carry the machine's sequence boundary for that case. At replay, use the newer bound generation and cutoff, including a machine status check when an input acknowledgement was lost. The old winner cannot close the newer turn. This protects the reserved real hook without recovering terminal input itself.

   On live retry and raw-spool preparation, look up that delivery ID under session serialization before running any hook preparation. If a matching prepared event already exists, reuse it and consume the redundant raw copy without allocating another sequence, reading usage, or changing turn state. Check matching prepared entries before preparing raw files on startup, regardless of filename order. If only the reservation exists, resume the same preparation. For a real-winner preparation that advances the Codex usage cursor, persist its matched reading or explicit empty result with the cursor advance on that reservation, or persist both with the prepared event. A restart before the spool write must reuse that reading and preserve its account and limit fields. After the hub accepts the normal event, durably mark its reservation complete before unlinking the prepared spool file. Retain the completed marker for late live or raw copies. Return the completed response or drop the redundant raw entry without redoing preparation even if the prepared file has been removed. Preserve the reservation while its raw hook is unresolved.

   A rejected or invalidated proposal never suppresses the genuine hook. An exactly matching durable applied receipt takes precedence over a missing live candidate or older run when answering a replay, so it returns `already_applied` even after both services restart. It never replays turn-end effects. Only an old or invalid candidate without that committed receipt is `discarded`.
4. Apply an accepted candidate through ordinary hub turn-end handling. Save its completed session and provider turn key with the hub state before releasing the queue. Use that receipt to reject later real or inferred duplicates before permission, limits, reports, activity or delivery changes. Keep every committed recovery as an independently keyed receipt on the machine and hub for the lifetime of that managed session and any residual hook spool. Key it by original session, provider turn identity, and generation. A newer recovery adds a receipt. The latest receipt carried on the next submit is only a handoff and never replaces the earlier duplicate checks.

   Recovery proposals, committed receipt queries, and the real-hook winner decision are generated by the machine service, never accepted as agent hook input. Enforce the protocol boundary before forwarding from both live agent hooks and raw offline spool entries. Allowlist public hook fields and derive correlation from verified connector source metadata. Strip or reject agent-supplied internal decision, generation, receipt, source, and prepared markers. Only the trusted machine-owned prepared record may carry them. The hub checks machine authentication and ownership of the target session before consulting a receipt or live candidate. In both live and raw-spooled real-hook preparation, check it before allocating a sequence, reading usage or changing machine activity. If the machine has only the pending proposal record after a restart, confirm whether the hub accepted it before preparing a matching real hook. If the hub is unavailable, leave that matching raw hook unprepared for the normal spool retry. Unrelated hooks stay on their usual path.

   Use a typed machine response containing the session, generation, and provider key and one of `applied`, `already_applied`, `discarded` or `retryable`. The first two confirm the same durable completion record. Because the hub can release the next queued message before returning the event response, carry the saved completion receipt on that next hub-to-machine submit. Under machine session serialization, settle the matching still-current generation and reset its finished step state before evaluating the new submit for recovery. A delayed `already_applied` response can settle the same generation after a lost acknowledgement. It cannot reset a generation started since. Clear local activity only on a matching applied result for the same current generation; never clear a newer turn. The proposal sender must read this acknowledgement before retiring its receipt lookup marker, rather than treating an arbitrary 2xx as recovery acceptance. Persist the outcome needed by the duplicate check. A discarded result retires only the candidate and preserves real-hook handling. A retryable result retains only its live, bounded retry state. If the response is lost or unreadable, keep the uncertain marker until the authenticated hub check resolves it. Extract optional proposal usage from the matched Codex interval without changing any usage cursor. If the real hook wins, it can still read that interval. Only after confirmed recovery may its cursor update advance monotonically through the matched interval, without consuming later readings. The existing provider compatibility path remains available for sessions that cannot demonstrate stable correlation.
5. Under the thread and machine session serialization, drop any live candidate before Send now, browser-terminal Enter or C-m, compaction, switching, or another operation could submit or steer input outside the eligible ordinary path. An already-queued candidate for the old input cannot release messages after that. This conservatively gives up inference for the affected turn and keeps real-hook handling. The duplicate protection applies to recoveries that actually took effect. The first real hook of a turn whose inference was abandoned follows existing overlap behavior. Do not create a pending delivery hold or journal for excluded input; normal queue delivery and permissions continue to use the existing behavior.

### Validation

- `node --test machine/test/agy-submit-recovery.test.js machine/test/codex-submit-recovery.test.js machine/test/claude-submit-recovery.test.js machine/test/service.test.js machine/test/char-hook.test.js machine/test/name-guard.test.js`. Add the Codex and Claude live recovery fixtures. Cover one accepted ordinary completion, Claude tool-only completion, real StopFailure and limit behavior, legacy hook compatibility, invalid or partial evidence, and excluding overlapping input. Test a matching real hook arriving after machine restart while a newer turn is active, including when the proposal response was lost before the machine learned it was accepted. Cover Codex step flushing through the exact boundary and generation-scoped reset. Exercise a queue submit during a pending proposal response, a real winner decision whose reply is lost before a newer Send now and raw hook replay, preserving its original cutoff, and positive step delivery before recovery when records share a spool timestamp, and an empty final flush with an earlier step batch still unacknowledged. Test a real hook starting before proposal creation and waiting on a step flush, and a real-winner preparation restart after recording a reached usage limit but before spooling its event. Start a newer Send now turn before replay and assert the original sequence, unchanged newer activity, permission and account-switch state, and preserved account usage. Cover a lost winner reply before usage preparation with a newer turn advancing the cursor or an account switch changing the transcript. On the hub, replay a reserved real winner after restart both with its original turn still active and after a newer terminal Enter. Also test a proposal reading that usage without consuming it before the real hook wins. Test same-ID raw replay after the prepared real winner was spooled but before the bridge received its response, both before and after the prepared file is unlinked. Assert that recovery fields cannot enter the trusted internal path through live agent hooks or raw offline hooks. Exercise both hub and machine restart after a committed recovery with a lost response. Replay the exact already-committed request as an idempotency check and require `already_applied`, then deliver the same real hook live and from a raw spool while a newer turn is active. Assert no duplicate end event, cursor advance, step reset, permission change, or extra queue release. An uncertain arbitration can reserve an unused ordering slot once. Assert a known committed duplicate does not allocate one.
- `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js`. Test accepted acknowledgement as an eligibility requirement, duplicate real versus inferred completion in both orders, later queued delivery once, two consecutive missed hooks where the next send arrives before the first proposal acknowledgement, then the first real hook arriving after the second recovery while a third turn is active, stale candidate rejection across either service restart. Hold the hub lock during the reverse check, expect immediate retryable, restart the machine, and require the old candidate to fail the next fresh check. Also verify preservation of a newer turn and permission state, and original composer provenance including the New thread attachment path, the candidate acknowledgement outcomes, a transient reverse-check failure whose response is lost, followed by successful retry on the same live proposal, and ordinary event delivery across two sessions while a reverse check is stalled. Put an ordinary event for the proposal's own thread at the head of the shared spool and verify that both threads receive their events before the check finishes.
- Document availability and exclusions in the machine and viewer APIs and in the thread guide and index. This design adds no control or chat rendering change.

Evidence: `connectors/claude/machine.js:70-74,90-93,104-114`, `connectors/codex/machine.js:140-157,190-196`, `connectors/codex/hub.js:48`, `docs/plans/app-shell/spike-transcripts.md`, and [MAP.md](MAP.md).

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
