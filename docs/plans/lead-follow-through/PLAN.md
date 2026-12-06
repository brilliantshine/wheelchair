---
slug: lead-follow-through
status: ready-for-review
created: 2026-12-05
---

# Automatic lead follow-through

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

None.

## Watch List

Empty.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| F1 | Use Thorough mode and split automatic lead follow-through into its own PR. Use Wheelchair's existing turn-end signal as the boundary. | The user confirmed Thorough and split what the lead does after a turn end from how the app detects a missed signal. | user |
| D7 | Follow through automatically, including for chat. Remove the per-message mark and the idle-lead recovery card from the proposed behavior. Supersedes D3–D5. | Stopping early should not turn into another click the user has to make. | idea-change |
| D8 | Investigate a problem report when there is an obvious read-only first check. | A lead can bring back concrete evidence before asking about a fix. | user |
| D9 | Use one automatic recovery turn and require thread evidence for structured workflow steps. | A missed report should get another chance without repeating already completed work or spending turns in a loop. | defaulted |
| D10 | After an investigation prompted by a problem report alone, show the findings and ask in a card whether to continue with a fix. | The lead can do the first check on its own, and Collin decides whether to change anything. | idea-change |
| D12 | Use the hidden disposition for chat, and use durable thread evidence for recognized workflow actions. An answered chat missing its receipt may get one internal reconciliation turn. | The lead's judgment is needed for chat. Workflow actions already leave evidence, and the repair prompt must avoid repeating an answer. | review-round-1 |
| D13 | Keep pending work tied to its own input and settle workflow steps only from matching durable outcomes. | A newer question, a partial build milestone and a user decision have different effects on the original work. | review-round-1 |
| D14 | Save the submit claim before pasting and keep the lead receipt tied to its accepted turn. Provider recovery boundaries are outside this split. | Retain the part of the original decision needed for follow-through. | review-round-1 |
| D15 | Use the existing question card for explicit consent after an investigation. Feed broken-check decisions through the same follow-through contract and keep required work after done in scope. | An unrelated reply cannot authorize a fix and a finished PR can still have a required handoff step. | review-round-2 |
| D16 | Require public answer evidence alongside a chat disposition that promises an answer. | Finishing a tool call immediately before replying can leave the user waiting. | review-round-2 |
| D17 | Treat visible terminal blockers, waits, and unknown starts as distinct states. Resume an unknown start only under its original approval-linked attempt. | Waiting on a decision cannot erase the work, and an ambiguous response cannot authorize launching another sub-lead. | review-round-2 |
| D19 | Give already-running leads the investigation consent rule with eligible input and require fresh consent if the next action changes. | An older session or a PR changing state must not turn an investigation into unapproved work. | review-round-3 |
| D20 | Follow through on user-authored saved ideas and account for the existing terminal paths after PR readiness. | The entry point or verification outcome should not make the app forget actionable work. | review-round-3 |
| D21 | Match visible outcomes to their exact reply and require terminal evidence for structured work that ends without a normal completion card. | Progress alone can neither complete a reply nor end the workflow. | review-round-3 |
| D22 | Persist the full approved start request before dispatch. Preparing and replaying raw hooks is outside this split. | Retain the part of the original decision needed for follow-through. | review-round-3 |
| D24 | Follow trusted action and outcome metadata from existing cards, including tools, approvals and deferred work. | A user can give the lead a decision without typing a message in the composer. | review-round-4 |
| D25 | Publish the exact registered public outcome of a private continuation. Detecting Claude tool-only turn completion is outside this split. | Retain the part of the original decision needed for follow-through. | review-round-4 |
| D26 | Store first-input and unresolved-start state before launch; bind typed consent to the delivered message and the waiting card. | Restart must recover the same intent without creating a new session, losing the message, or delivering the approval twice. | review-round-4 |
| D28 | Give tracked inputs and their reminders the same restart-safe submission path. | Restoring an input after a crash must not repeat the user's instruction. | review-round-5 |
| D29 | Track child inputs the lead must act on and apply work-specific waits only to linked obligations. | A child waiting on the lead and a separate user request both need a next step when the lead can act. | review-round-5 |
| D30 | Keep accepted build approval in thread state and recheck it before either form of pending launch. | A new lead can resume a still-current approval, and a canceled build cannot launch when a provider becomes available. | review-round-5 |
| D31 | Link typed answers to existing lead needs cards as well as questions, and carry child asks through forwarding and answer delivery. | Closing a wait should preserve the authorized continuation. | review-round-5 |
| D32 | Reconcile delivery against the accepted generation and distinguish reservation from uncertain dispatch. | The hub must not reopen a completed turn, paste twice, or hold the rest of the queue indefinitely. | review-round-6 |
| D33 | Preserve the approval obligation and its delivery ownership across lead replacement. | The replacement needs both the approved action and the child's later replies, while the original launch identity prevents a duplicate. | review-round-6 |
| D34 | Settle a child's ask through a matching answer's acknowledged delivery. | Queuing an answer, or answering another ask from the same child, does not unblock this ask. | review-round-6 |
| D35 | Track a user's open action for both saved ideas and lead-created follow-ups, and resume the same first input through restart. | A newly opened thread should act on its scope once. A completed request remains history. | review-round-6 |
| D36 | Track trusted peer asks only on the receiving lead. | An explicit peer question can require action without blocking the sender's own work. | review-round-6 |
| F2 | Preserve a build's unfinished PR handoff in thread state from acceptance of its result through the final required outcome. | A new lead must be able to continue after the build result has already left the old lead's queue. | review-round-1 |
| F3 | Reconcile linked input, answer, and start claims under their original identities before transferring work. | A restart or lost reply must preserve the user's decision without dispatching it twice. | review-round-1 |
| F4 | Require exact links for waits and distinguish a pending verifier from a verifier step the lead still owes. | A wait should only suppress work the lead cannot currently advance. | review-round-1 |
| F5 | Keep the current open approval usable after lead replacement when the approved plan is still current. | Keep the existing Start building button working through a restart while refusing stale or duplicate presses. | review-round-2 |
| F6 | Preserve all unfinished acknowledged work and exact-head verifier findings through lead replacement. | A restart should preserve an outstanding correction and any broken check already found. | review-round-2 |
| F7 | Resolve submit and dependent operations using proof for the individual input. | A shared turn ending or an operation still pending cannot establish delivery or consent. | review-round-2 |
| F8 | Use the reviewed plan content as the approval revision and store restart inputs before launching a replacement. | Normal workflow bookkeeping must preserve approval, and an interrupted start must preserve the work the replacement needs. | review-round-3 |
| F9 | Carry valid waits, results, and receipt links through account changes and replacement. Require exact output attribution when a turn combines private and ordinary work. | A change of session or account must preserve outstanding work and the privacy of internal messages. | review-round-3 |
| F10 | Keep the agreed scope, including peer-lead questions. Continue reviewing the revised plan. | Collin chose to keep the behavior together after discussing a separate plan for peer questions. | user |
| F11 | Apply the same continuation rules at each existing restart, limit, and peer delivery boundary. | The user's work and privacy need the same treatment whichever existing path resumes or ends a turn. | review-round-4 |
| F12 | Persist delivery and visibility outcomes independently of active queues and unfinished work. | A queue exit, completed receipt, or restart must not change what was delivered or what can appear in chat. | review-round-5 |
| F13 | Reconcile work and visibility from the saved input even before submit acknowledgement. Preserve reviewed authority and owed handoff steps across upgrade and export. | Upgrading, reading chat during a submit, or exporting just after Done should preserve privacy, decisions and unfinished work. | review-round-6 |
| F14 | Consolidate the Spec around one record for each unfinished request or workflow step, with separate transport and publication evidence. | Preserve the agreed scope while giving the implementation one way to track and resume work. | user |
| F15 | Keep each wait through its matching decision or delivery and use the existing terminal outcomes. | A closed card, stopped lead, or interrupted paste can still leave a step due. | review-round-7 |
| F16 | Retain durable decisions through uncertain delivery, clear only verified application-owned paste residue, and reconcile pending starts before archive. | Uncertainty should not repeat a decision, send an unknown draft, or leave a child working on an archived thread. | review-round-8 |
| F17 | Apply those rules to all saved starts, all unfinished work on export, and the verification cycle for the current PR head. | Archive, export and repair should not bypass the same evidence used in ordinary follow-through. | review-round-9 |
| F18 | Continue reviewing the simplified plan with the agreed scope. | Collin chose Keep going after the review pause. | user |
| F19 | Let an inconclusive, exhausted ordinary chat remain diagnostic history for export. | A missing receipt should not permanently block export when no actionable step or wait is recorded. | review-round-10 |
| F20 | Persist verification evidence before pushing and keep decisions and dependency delivery bound across restart. | A successful push, pending submit, or late child result must stay actionable under the correct workflow. | review-round-10 |
| F21 | Treat saved input, dependency outcomes and remote ancestry as authoritative through restart and export. | Keep a completed idea historical and distinguish pending delivery from active turns. | review-round-11 |
| F22 | Use confirmed lifecycle and completion evidence even when a normal turn end or a public verification label is absent. | A stopped session or settled PR should not keep recovery work open. | review-round-12 |
| F23 | Continue reviewing the agreed plan. | Collin chose Keep going after the latest review pause. | user |
| F24 | Apply saved-start and exact completion rules across entry points and fix cycles. | First launch, a failed turn, and an after-Done fix need the same restart handling as a planned build. | review-round-13 |
| F25 | Keep saved cancellation and workflow outcomes authoritative in every restart path. | Later notifications or changed settings should not launch stopped work or repeat settled decisions. | review-round-14 |
| F26 | Record switch intent, member push outcomes and the actual verification and terminal results at their source. | A restart or settings change should preserve the outcome the lead already observed or committed to report. | review-round-15 |
| F27 | Resume saved switch and PR work from the evidence of the step already reached. | Machine and lead restarts need the same evidence as uninterrupted work. | review-round-16 |
| F28 | Commit a switch when its matching readiness arrives and reconcile a saved follow-up by identity. | Lost responses must preserve the chosen account and the original follow-up thread. | review-round-17 |
| F29 | Move interrupted usage-limit account-switch recovery to **Recover interrupted usage-limit account switches**. | Chat, cards, builds, PRs and ordinary lead restarts can proceed using the existing account-switch lifecycle. | idea-change |
| F30 | Scope a normal limit continuation to the exact interrupted work and apply the closed-PR checkpoint to every tracked handoff. | New input, withdrawal and restart must preserve the original authority and visibility. | review-round-19 |
| F31 | Preserve legacy limits at upgrade and finish a closed PR handoff through its last cleanup step. | Existing conversations can resume, and a stopped lead leaves a clear next step. | review-round-20 |
| F32 | Apply legacy privacy at first render and distinguish PR closure before Done from work still owed after Done. | Upgrade and restart preserve private output, accepted completion, and the cards it still needs. | review-round-21 |
| F33 | Bind the latest Done, fix instructions and account-limit handling to their exact work. | New work can proceed without reviving an older Check, missing the closure checkpoint or interrupting a newer turn. | review-round-22 |
| F34 | Use the persisted limit boundary and the Check gate's Done identity. | Legacy holds stay separate from continuation authority, and Check remains actionable for the current Done. | review-round-23 |
| F35 | Separate switch readiness from interruption evidence, and use the current Done identity for post-verification Skip. | Delayed limit events and old Skip decisions must not change the current work. | review-round-24 |

The retained D numbers refer to the pre-split plan at
`e3b65be0218a89c153ffb7a6c0349beabc390777:docs/plans/lead-silent-stops/PLAN.md`.
D11, D18, and D27 concern missed-hook recovery and hook delivery. F1 supersedes D23's combined
release. Mixed decisions D14, D22, and D25 are scoped to the follow-through part of the split.

## Spec

Use the existing accepted turn-end signal, queue retry timer, and workflow. Missing-hook detection,
provider eligibility, model selection, and child quiet detection are outside this change. There is no
composer toggle, new idle-lead banner, or card asking Collin to restart a stopped lead.

### Authorization and consent

Put the following policy in the lead role and in a trusted hidden trailer on newly delivered eligible
user inputs. This includes sessions already running at upgrade. Previously delivered inputs do not
gain receipts retroactively.

- A direct request, contextual go-ahead, or correction to active work authorizes the next in-scope
  step. An interim update or prose suggestion leaves the work open when that step is still due.
  A completed answer, explicit stop, or valid dependency can end the turn.
- A concrete report with an obvious read-only check authorizes the check and an evidence-based reply.
  It authorizes no repository edits or side effects. Without a plausible fix, report what was
  checked and what remains unknown. With one, report the evidence and use an existing question card
  with **Fix it**, **Plan the fix**, or **Open a follow-up**, as applicable, and **Leave it**.
- Only an affirmative press or explicit words consenting to that action authorize it. The question
  serves as planning opt-in when applicable. A question typed into the card's box closes that card
  in the existing UI. Answer it and reissue the consent question if still needed. A discussion or
  silence grants no approval. For a done thread, check current PR state using Step 9 including
  multi-repo rules. Use an eligible open PR for an in-place fix and offer the prescribed stub for a
  merged or closed PR. Recheck after consent and ask again if the authorized action would change.
  In-place consent cannot authorize creating a stub.

### One record for each piece of work

The hub keeps one thread-owned record per tracked input or structured workflow step. The record
carries the stable receipt ID, source and originating action, current lead and accepted delivery,
explicit dependency links, evidence still due, status, and remaining recovery budget. Keep transport
claims and transcript publication metadata separately because they outlive the active work. Queue
entries, cards, session requests, and continuations reference the record through trusted metadata.
The authenticated producer sets those links. Never infer a link from prose, recency, or a shared turn.

- **Pending delivery.** A trusted producer records the original input and a stable queue identity
  before submitting it. This is a candidate record and cannot trigger recovery or authorize
  follow-on work before verified acceptance. A removed undelivered input opens no obligation.
- **Outstanding.** Acknowledgement activates the same record against the exact accepted submit and
  generation. A dependency suspends only the records it names. Keep each record outstanding until
  its exact completion, explicit cancellation, or supersession. Durable structured decisions, such
  as accepted Start building, are recorded with their user action and remain valid even before the
  notification turn is accepted.
- **Settled.** A matched reply, matching completed workflow action, explicit stop, or confirmed
  terminal blocker settles the named work. Historical outcomes, published replies and deduplication
  evidence remain available independently of the live record. Retain exhausted outstanding work
  for diagnosis. A newer input does not silently reset, complete or supersede older work.

Track normal lead chat, the first input when a user opens a saved New thread idea or a lead-created
follow-up, accepted Start building, actionable card answers, and actionable child and peer inputs.
Card producers include question, offer, approval, lead-owned needs answers and dismissal, permit,
Fix it now, Deferred pull-back, post-verification Skip, and terminal command and sudo outcomes.
Child producers include actionable results, explicit asks, quiet escalations, failure and death.
Only the receiving lead tracks an explicit peer ask on an already permitted route. Exclude special,
package coordinator, archived and handed-off threads, role-only startup, passive context or notices,
browser-local actions and technical retries as new inputs. A passive context can carry existing work.

### One delivery and restart path

1. Before dispatch, save each tracked input and linked outgoing answer with its stable submit ID,
   receipt or answer link, target session, and visibility. Keep original user text in public history
   and exports. Append the hidden policy and receipt to submitted text outside what the user wrote.
   A recovery uses the same durable delivery path with its own stable submit ID and the original
   record. Reserve the one recovery attempt with the dispatch and keep that budget on retry.
2. At the machine, persist a reservation before tmux and a dispatch-intent marker before the first
   tmux action. A reservation can retry safely under the same ID. Persist known acceptance with
   active-turn state before replying. After dispatch intent with unknown outcome, never paste a second
   time automatically. A definitively rejected pre-paste claim may retry under the original budget.
   Keep unsettled claims addressable under the original session even after it ends, until the hub
   durably acknowledges the outcome. If the connector positively identifies the exact saved paste
   still waiting in the same composer, resume its existing Enter-only path under the original
   submit ID. Record that attempt before pressing Enter. Do not paste or press Enter on unverified
   composer contents.
   A nonempty composer without an exact match is a delivery hold. Show the hold and preserve the
   original input in the existing delivery state. Clear residue automatically only with positive
   evidence that the whole composer belongs to the saved paste and a safe connector clear action.
   Otherwise leave the draft available in the session and explain the hold in the existing queue
   status. Detect when the composer becomes empty and reconcile the original claim and turn
   boundary in step 3 before releasing later inputs. The composer can become empty because someone
   pressed Enter. Clearance alone establishes neither acceptance nor idle.
3. Verify acceptance per input from the saved claim or positive evidence of that exact submitted
   input. A ready pane, missing transcript, raw sequence advance, or a turn end shared with an
   earlier Send now input is insufficient. Use normal connector and hub acceptance checks for the
   end, with the accepted session identity, generation and existing sequence or delivery identity.
   Persist the accepted boundary. If that generation already ended, bind the receipt to its saved
   end without marking the lead busy again. Handle either acknowledgement and end arrival order.
   If still uncertain while the pane is verifiably idle with no pending paste, move the original
   input to existing delivery error/outbox state and continue later inputs. Keep a recovery attempt
   within its original budget. Surface the uncertainty without claiming delivery or replaying it.
   A saved-decision continuation follows the same release gate. Any newly accepted work must finish
   through the existing turn-end signal before another normal input can dispatch.
4. Use the same pre-dispatch persistence for first-input and replacement starts. Save the full
   replayable lead-start request, stable input identity, attachments and, for replacement, exact
   receipt bindings before launching. Reconcile a live starting row under the saved name, token
   and attempt, including if the machine started before the hub could enqueue the input. Opening a
   follow-up uses its existing summary and branch/parent constraints. Only acknowledged delivery
   retires its pending first input. A restart checks old in-flight submits in their original
   session. Transfer only confirmed undispatched queue entries. For accepted unfinished work,
   rebind that same record to the acknowledged trusted restart context. If resolved later,
   deliver a trusted continuation with the same receipt to the already-running replacement.
   Unknown delivery stays in the original outbox. Update the restart role so tracked first-input
   state is authoritative. Omitting an actionable replay for completed work also means that any
   saved idea or follow-up summary appears only as history. Keep the existing saved-idea restart
   behavior only for legacy threads where a lead previously started and no tracked first-input
   state exists. A first launch from either Open or Restart, including an authorized assistant
   action, uses the same tracked first-input start path.
   Open and Restart use the saved attempt when it is pending, before checking for a live lead or
   treating a session row as delivery. The existing retry timer reconciles every unresolved
   saved start under the thread lock without another user action. On confirmed non-dispatch it can
   retry the same request after checking current authority, including archive and parent constraints.
   On confirmed launch it delivers the saved input once. Exempt unresolved rows from the dead
   sweep until definitive launch or refusal. This also applies to saved replacements and verifiers.
   For each retained linked dependency, persist the new current lead as the recipient of future
   results, asks, failure, death and quiet escalation, regardless of the child's role. Move
   queued matching notices once using original event identities. Keep original starter and
   launch identity for audit and replay. When the existing restart rules replace a dependency,
   release the ended wait or rebind it to the new attempt, according to the exact work still due.
   If a linked dependency reaches starter quiet escalation while the lead is offline, persist the
   exact notice even when the system already shows a needs card. Deliver it once after replacement
   if that dependency still owes a result. Supersede it on matching result or terminal outcome.
5. When accepting a limit, save the interrupted generation's exact work and in-flight submit
   identities with that limit, including privacy and budgets. The switch and limit-clear
   producers use that saved association. Work that arrives afterwards cannot join it.
   A limit event closes no obligation and arms no recovery. Once the original input is
   confirmed, either delivery order associates the continuation and its accepted end with the
   same work. For legacy input without a receipt, derive visibility from the original trusted
   input class when available. Keep output and tool steps private when the original class
   or association is uncertain.
   For a limit saved before upgrade, `limited_until` supplies only a delivery hold. Resume the
   existing normal continuation only if trusted evidence confirms an accepted, matching
   interruption. Apply matching readiness for an already-issued switch through the existing
   lifecycle. That confirms readiness alone and does not establish what work was interrupted.
   If the boundary is stale or cannot be
   confirmed, let the hold expire without enqueueing a continuation. Use the same evidence
   before dispatching a legacy continuation already queued. If dispatch may already have
   happened, reconcile its saved identity and apply the legacy privacy rule on first render,
   even when the pending marker was cleared. Do not attach a legacy continuation to newer work
   or create an original receipt for it. Keep its output private when the original visibility
   cannot be confirmed.
   Use the existing switch lifecycle as the producer of the normal readiness continuation.
   The follow-up owns interrupted switch dispatch, machine respawn reconciliation and replay
   of switch outcomes. Check saved work and withdrawal before enqueueing and before dispatch.
   Use a stable queue identity. The trusted prompt names only the authorized work still due and
   expressly excludes withdrawn work. Retire a continuation solely for withdrawn work and
   preserve unrelated eligible work. Keep the same restriction when reconciling a late submit.
   Keep usage readings separate from session hold state. Key a session hold to the account and
   accepted limit episode. Only the current matching episode can release its hold or authorize
   its continuation. A stale event can update usage readings and preserve a delivery-only hold
   for the same account if no current episode owns the hold. It cannot overwrite or clear an
   accepted hold, end the active turn, or start a switch. When a delivery-only hold expires,
   release it without producing a continuation.

On restart, tracked decisions use their saved state rather than the recent-message replay
heuristic. This includes Fix it now, even when its only terminal evidence is the recorded public
reply that the PR was closed. A settled press remains history if the PR later reopens. Resume
only an outstanding decision after revalidating its exact card and current authority.
Keep the recent-message heuristic for legacy presses with no tracked state.

After a normal accepted end, the retry timer checks outstanding work under the thread lock after
the existing 30-second quiet grace. Prefer queued user input and valid child results. Respect all
session-wide delivery holds. Schedule at most one recovery per remaining budget, with an ordinary
recovery sent only from idle with ordinary receipts and an attributable output binding. A mixed
initial, restart or account-switch turn does not spend that attempt. Revalidate before dispatch,
including late completion, newer input, dependency changes, replacement, archive and handoff.
A replacement retires old queued reminders and carries the live record and budget forward.
Recovery tells the lead to check what already happened and take only the next authorized step.
An ordinary answered chat missing its receipt can get one internal reconciliation and settle
silently. No further model calls, idle card or automatic lead replacement follow an exhausted attempt.

Archive records a pending archive fence under the thread lock before inspecting sessions. All
saved starts for the thread, including first and replacement leads, sub-leads, and verifiers,
are fenced and reconciled under their original names. Pending archive blocks new starts,
same-attempt re-dispatch and account placement retries. Confirm stopped or absent at the machine
before taking the final archive snapshot and completing archive. Keep transient failures on
the existing Archive retry path and do not rely on the active-thread timer after archive.
Whenever a saved start loses its authority, fence and reconcile that exact attempt before treating
it as stopped. A post-verification Skip atomically revokes the bound attempt, blocks placement
and retry, and uses the same stop-or-absence reconciliation even if initial registration or its
response is pending. A stale verifier result cannot change a skipped cycle.

### Links, evidence, and public replies

A lead-only authenticated disposition uses the existing card path. It may name an answered receipt,
explicitly identify work paused or superseded by the user, or register a blocker. Validate current
lead, thread, exact receipt and action. For work completed privately, require the linked persisted
workflow outcome. For a reply or terminal blocker, hash the exact normalized UTF-8 public text
locally (SHA-256, normalize line endings, trim outer whitespace). Require the matching attributed
reply in the originating input or a trusted continuation. A later linked decision can supply it.
Earlier updates cannot satisfy it. Keep the disposition provisional until its evidence is visible,
and cancel a queued reminder on late settlement. One reply can settle several authorized receipts
only when explicitly named and answered. Repeat submissions are idempotent.
Before publishing a terminal reply that a tracked PR handoff ended because the PR was closed,
including an initial build handoff and a tracked fix,
register the intended public text and observed closed-PR evidence using the authenticated path.
Bind the digest to that text and exact handoff. If registration is pending or refused, reconcile
its outcome before publishing. A replacement that first confirms a terminal closure for outstanding
tracked work registers it and reports it under this same rule. This takes precedence over the
single-repo and multi-repo restart shortcuts before a matching Done. In multi-repo work, any
confirmed closed member ends the outstanding readiness wait under the existing live rule,
including when siblings are still open or merged. The terminal reply names the closed member
or members. After a matching Done, finish the exact Check and any required Two-part stub
from that Done's evidence, even if a PR closed. A later after-Done fix still uses its own
closure rules. On restart after registration,
send the registered text in a trusted continuation only if its attributed reply is missing.
Complete the applicable cleanup from the existing closure rules, including stopping or fencing
the bound verifier and retracting the related post-verification and progress cards when required.
Save closure and revocation of new starts and retries for its bound verifier cycle together.
Use the common saved-start fence for dispatch already in flight.
Retain each unfinished step until the exact reply and all required cleanup evidence are recorded.
A later reopening does not revive the terminal handoff.

Persist wait links with their cards or session requests. Use trusted associations or validated explicit
receipt IDs. An unlinked action keeps its existing behavior and cannot suspend unrelated tracked work.
An active question, offer, approval, linked needs, permit, command, sudo, permission, or delegated
dependency can suspend its own work. Save a card decision or linked dismissal with its continuation
even if no lead is live. Retain the original wait until the linked answer is delivered and handled.
The answer has its own receipt. Its recorded outcome resumes or settles only the authorized work.
A closed card alone cannot make an old reminder eligible. When the original answer submit leaves
the queue with uncertain delivery, transition the exact wait to decision reconciliation. Keep the
original attempt in the outbox and use the saved card decision as authority, not the possibly
delivered input. If the work is still outstanding, send a trusted state continuation once under a
distinct stable submit identity for that decision. It tells the lead to check current state and
perform only the step still owed. Reconcile late acknowledgement and already completed work
against the original decision. When linked to that same decision, a confirmed continuation can
satisfy its delivery requirement, and its matching handled outcome satisfies the wait even if
the original claim stays uncertain. Record the outcome once. The continuation cannot replay the
press or create new authority
or another recovery budget. A typed consent or needs answer uses an authenticated resolve linking the
exact accepted input and existing wait card. Save the resolution and linkage atomically. A dismissal
does not grant edit authority. Declines and pauses settle only their identified work. Keep system
needs and holds on existing routes.

Use a single early-operation path for dispositions, linked typed resolves, linked cards, and linked
starts received before input acknowledgement. Durably stage the operation against its known in-flight
identity after checking authentication and links. Pending grants no authority and publishes no card
or launch. On confirmed acceptance revalidate current authority and any competing card decision,
then apply once or refuse. Retire operations for definitively unaccepted inputs. Save the final
outcome with a trusted continuation for the current lead when needed. Retries return the saved status.

Use the same publication rules for the original input and all of its continuations. Existing hidden
inputs, including child results and asks, peer asks, quiet escalations and failure/death notices, are
private. For private work publish only the exact attributed reply the lead explicitly registered.
Hide the input, other replies and tool steps, including disposition arguments and results. Ordinary
recovery hides its prompt while allowing attributed public replies. A mixed context or Send now
generation requires positive per-output attribution. Keep ambiguous output private and the ordinary
answer owed, with its separately attributable recovery opportunity intact. Timing or a common
generation is insufficient.

Persist the visibility binding before submit and retain authorized output associations for the life of
the renderable transcript even after settlement. Validate a saved visibility revision against fresh
state after fetching transcript bytes, before parsing or returning a cache hit. Reparse with the
current bindings or retry when they changed. Do not return a projection whose consistency cannot be
established. Apply this even on cold and fallback reads. Strip trailers using exact saved input
and generated trailer evidence across all connector parsers. Keep internal records, start requests,
tokens, bindings and prompt text out of all public thread/session, queue, sent, chat and export
projections. Preserve user-authored text even if it resembles an internal marker.

### Child and peer answers

Add optional `answers` to the authenticated message card. It identifies one unanswered question
and must target its author over the existing same-thread or permitted peer route. A valid
`passes_on` question suspends the child's exact ask until the linked user answer is handled and the
matching answer is acknowledged by the child. An answer queued for an offline peer remains held
through the existing route. Saving a direct linked answer also suspends its exact ask through
delivery and settlement. A queued or wrong answer never settles an ask. Other asks from the same
sender remain independent.

For peer asks and answers, save a pending transfer atomically with the sender card. Under the
recipient lock, check the stable sender-thread and card ID against the saved recipient outcome
before checking route eligibility for a new transfer. Queue and deduplication commit together.
Retire the sender transfer only after a saved recipient outcome. Retry independently without
nested thread locks. For linked answers, including child answers, apply durable submit claims even
when the recipient otherwise has no receipt. Consume the queue answer and save its exact
settlement together. Save failure atomically with a definitive transfer refusal or held removal
on archive or handoff. Record uncertainty together with outbox removal. Retry saved settlements
even after archive or freeze until the answering thread durably accepts the outcome. Use exact
question and answer IDs. Failure from definitive route refusal or held removal on archive/handoff releases
that exact wait and preserves the unsent outcome. Uncertain delivery leaving the active queue
also releases the wait and records the original outbox answer. Require evidence before considering
it delivered or available to resend. Never replay it automatically. Late confirmed acknowledgement
settles only the matching ask. Keep the original peer permissions and sender independence.

### Build approval and PR handoff

Track the Start building action and successful build-result handoff with the same records and
delivery rules above, with workflow evidence replacing ordinary reply evidence.

- **Start building.** Accept the current pinned, unanswered, unretracted approval once under the
  thread lock. Recheck Ready, approved content and active lead. Save the decision and continuation
  together. A still-current approval can survive a lead restart. Use the reviewed IDEA scope and
  mode, Spec, Deferred items, Accepted Risks and mockups as the approval revision. Bookkeeping such
  as `Build accepted: approval <card id>` and normal build task or status edits does not change it.
  For a legacy approval with no revision, reuse it only when reliable existing evidence binds the
  card to still-current reviewed content. Otherwise retire it and have the lead establish review
  and post a fresh approval with Ready. Pressing an old card cannot approve current content by
  snapshot alone. Keep the prescribed acceptance commit and Deferred lock. Replace the restart
  instruction to retract another lead's approval. Keep a valid pin, including in lighter modes,
  and treat the hub's saved acceptance as authoritative regardless of issuer.
- **Launch.** Verify current approval, plan, cancellation, archive and handoff before direct launch,
  retry or account placement. Use one stable first attempt tied to the approval and persist its full
  start request before dispatch. An uncertain launch stays pending under its original name and
  attempt, outside the dead sweep. The existing retry timer reconciles that saved start under the
  thread lock without another lead command. Unknown acceptance or account placement suspends only
  the matching approval receipt. A definitive refusal wakes that receipt. If canceled or
  superseded, fence delayed requests and stop or confirm absence under that identity without
  dispatching. Archive uses the common saved-start fence above.
  Retire the live-start guard only after a definitive outcome. A confirmed matching
  sub-lead settles that step. A replacement for an ended sub-lead uses its own attempt under the
  same still-current build and original authority. Allow documented verification-time Deferred and
  Accepted Risks additions without granting authority over changed scope or mode. Transfer linked
  child delivery (results, asks, failure, death and quiet escalation) to the current lead without
  changing the original audit or launch identity.
- **PR readiness.** Persist the successful child result and its queue entry atomically, keyed by
  plan, child and event, with commits and verification level. The sub-lead records the actual
  verification level when it starts the verification cycle and includes it in the authenticated
  build result for the produced commits. Extend the shared result contract and validate it as
  Full, Quick or Skip. Include the saved cycle in the delivered result and the tracked restart
  context, including before Done. The hub gate and lead readiness workflow both use it.
  Include the current tracked handoff contract in the trusted, hidden result delivery itself,
  including the closure checkpoint and cleanup rules. A lead already running at upgrade
  needs those instructions on receipt, independently of its starting role text or user-input
  trailer. Apply the existing private-result publication rules to the contract.
  Include the tracked handoff contract, including the pre-push checkpoint, closure and cleanup,
  in trusted inputs that authorize tracked lead-run fixes. This covers Fix it now and after-Done
  fixes with no sub-lead result. The checkpoint must be saved before pushing.
  Replace the lead protocol's pre-Done fallback to current settings for tracked work.
  Keep the existing fallbacks for legacy work without a recorded cycle. The handoff
  remains due until the governing cycle's required
  evidence exists. For an ordinary ready PR, require matching Done and
  any required exact-head Check. Full still requires Check when no verifier could try steps on the
  current head. Only an exact-head post-verification Skip waives it. Quick and Skip have no steps
  obligation. Require a dependent follow-up stub only in Two-part mode with nonempty Deferred,
  using the existing summary prefix and plan. Proof of concept records Deferred on Done. If the
  work missed the merge, the single-repo dependent stub with missed commits, or the multi-repo
  independent stub with missed member commits and any required open-sibling notice, settles the
  handoff in place of Done and Check.
  Reserve a stable child ID on the handoff before saving a required follow-up stub. A retry
  reconciles any child already saved under that identity, completes its initial board placement
  when no item exists, and completes the parent card once. Keep any later user placement.
  Pushing, changing phase, opening a PR or posting Done alone cannot clear steps still due. For a
  terminal blocker such as a confirmed closed PR, require the existing terminal workflow condition
  and exact public explanation. A card wait does not count as terminal.
  If a PR repair produces the pushed head, use the exact-head verification outcome of the latest
  repair cycle instead of inheriting the child's level. Before push, persist the repair cycle,
  its verification level and outcome, and the exact planned pushed commits and branch or member
  PR targets with the work record. Use this same pre-push checkpoint for all tracked work that
  produces a Done, including after-Done fixes and Fix it now without a sub-lead. On restart
  before the new Done exists, match the pending push record against the remote
  head or heads using the existing PR readiness checks. Use the saved cycle for the confirmed
  push even if its response was lost or the setting changed. If the push did not land, retain
  its pending evidence and follow the existing repair and push rules. Derive remaining Done and
  Check requirements from the governing cycle, including multi-repo rules and exact-head Skip.
  Reconcile and persist that outcome per changed member. Keep landed members and their evidence
  while resolving unpushed members. If a remaining member still matches the authorized local commit
  and remote preconditions, resume only that member's push. Follow existing recheck or question
  rules where a member has diverged. For authorized initial PRs, look up the saved head
  branch and base in each pushed member across all PR states. Reuse a matching PR.
  Open only a missing member PR after confirming that its pushed head and base still
  match the planned targets. Follow the existing reconciliation path for mismatches or
  incomplete lookups. PR readiness still requires the full intended set.
  A descendant remote PR head establishes that the repair landed when ancestry is confirmed for
  the relevant commits. Resume the existing open-head or merged-head change path where it
  authorizes the next step. The saved repair cycle still governs unless another repair produces
  the new pushed head. A Check, post-verification Skip or proof that requires an exact head cannot
  carry to the descendant. If the branch diverged or cannot be verified, use the existing
  reconcile-or-ask path without falling back to the current verification setting.
  For any tracked work that produces a Done, including after-Done fixes and Fix it now, save the
  governing verification level with that Done's exact head or member heads atomically and keep
  it after settlement. A fix uses its own cycle. Use the saved binding for Done-without-Check
  restart before any fallback to current settings. Keep it distinct from the public Done
  verification claim, which retains the existing exact-head evidence requirements and may be
  omitted. Apply the restart rule across these tracked completion paths.
  An owed Check stays due while its Done remains current. A queued or active after-Done fix
  does not supersede it. Save supersession of the older Check in the same transaction that
  accepts a newer Done with a different Check head. Use the current Check gate's head identity:
  the commit for single-repo work and the composite of ordered aliases, PR URLs and commits for
  multi-repo work. Retain old evidence as history, fence the older verifier cycle, and use the
  new cycle's requirements. A retry with the same Check head keeps the existing obligation.
  Keep any still-owed Two-part stub linked to its original follow-up identity.
- **Post-verification.** A running card suspends only while its exact-head bound verifier or saved
  launch is pending. Start the missing verifier on the existing card, reuse a valid active one,
  and retain its exact result through Finished, Done, and Check, including broken steps. Transfer
  its actionable notices to the current lead under the same dependency rules as other roles.
  Resume a missing result resolution, prescribed
  retry, exact-head Skip or check without discarding known findings. Keep the existing fallback
  for legacy cycles with no evidence.
  Bind the tracked post-verification cycle to the intended Check head before presenting Skip.
  For multi-repo work, retain the checkout commits for every member and bind the ordered PR
  targets that produce the composite Check head. The lead role and hub Done gate both require
  this same Check identity and the matching cycle before reusing or stamping Skip. A changed
  URL, order, or head requires its own Check or explicit Skip. A legacy multi-repo Skip
  without a saved or reconstructable exact target cannot waive Check for a tracked Done.
- **Restart and export.** Update the role so a matching multi-repo Done can satisfy readiness while
  required post-Done steps remain due. Rebind unfinished handoffs and linked waits, and inspect
  branch, PRs and cards before acting. Export uses the same work records to refuse freezing the
  source while unfinished tracked work would be discarded by the history-only export. This
  includes acknowledged chat requests, corrections, linked decisions and post-Done steps during
  quiet grace. Enforce the check in eligibility and immediately before freezing under the thread
  lock. Include unresolved dispatch claims, including outbox entries whose late acceptance
  could still activate work. Reconcile before export or let an explicit user withdrawal of
  the exact pending input retire its right to activate work. Surface a **Withdraw follow-through**
  action on the detached ordinary user entry in existing queued-message status. It is keyed to
  that entry and explicitly preserves its original text and uncertain delivery history. It
  neither takes back a paste nor cancels any work already running. Do not expose it for a saved
  workflow decision or an app or agent message.
  Withdrawal stops new follow-through for that receipt while retaining the machine claim and
  late event reconciliation. Before freezing the source, fence the original submit at the
  machine against further dispatch. If the submit reached a live lead, require the exact
  accepted generation's normal end or matching accepted terminal failure, even if acknowledgement
  arrived late. After fencing, confirmed machine stop or absence for the original session can
  clear the export hold too. Preserve interrupted outcomes as history. Neither failure nor
  session retirement can trigger normal turn-end recovery or claim completion. Keep export
  blocked when a possible running turn cannot be ruled out or confirmed ended. If the exact
  accepted generation ended at a limit, honor the existing pending switch hold and reconcile
  any switch or limit-clear continuation under its exact submit links. While the switch
  remains pending, report the existing wait as the export reason. Cancel undispatched continuation work belonging only to the withdrawn
  input. For a continuation that may have dispatched, fence or wait for its matching terminal
  boundary or confirmed stop or absence. Clear the export hold when the original limit boundary
  was accepted and no linked continuation can still dispatch or run. A mixed continuation must
  preserve its other work and holds. Withdrawal never arms recovery. Never infer withdrawal from
  an export attempt or replay the input.
  After ordinary chat has no recovery, queue entry, or active dependency left, its missing
  completion receipt alone does not block export. Treat it as diagnostic history and carry its
  original user text as usual, without implying delivery of an answer or reissuing the request.
  Continue to protect work with recorded authority for a specific step still due, a linked
  dependency, or a required handoff outcome until it settles or the user explicitly pauses or
  supersedes the relevant work. Explain what remains due using the existing export reason.
  Settled work exports through the existing path without private records.

Update the lead role, shared card contract and lead-only card contract. Check the actually rendered
starting instructions. Keep child quiet behavior for unrelated sessions. Update the thread guide
and its index, and refresh source references for moved lines.

### Regression coverage

Add coverage to `viewer/test/app-quiet.test.js` or a focused neighboring integration suite for
acknowledged delivery, absent versus valid disposition, late disposition, Start building still owed
versus claimed in prose, child result, child question, starter escalation, child failure or death, a
dependency suppressing only its own obligation, a session-wide hold, explicit pause, duplicate submit or
turn end, Send now supersession, an investigation waiting on its fix-offer card, a simple answered chat
with a missing disposition, disposition without a public answer, intact user transcript text, a ready PR
with its two-part follow-up still due, a full-mode check still due with or without a completed steps
cycle, an exact-head Skip, single- and multi-repo missed-merge handoffs including an open-sibling notice,
an interrupted start dispatch reconciled under the same approval without a false death notification, a
lead replacement after accepted approval but before the first launch, replacement stopping before launch,
a reconciled child reporting to its replacement lead, a linked queued answer still owing delivery while
another ask exists, a canceled build whose account wait becomes eligible, a saved idea launch interrupted
before first delivery, a restart after that input is already handled, an opened lead-created follow-up
stalled on its first turn, a peer ask whose receiving lead must act without blocking the sender, an
interim update before the final reply, a terminal structured blocker with and without a matching public
outcome, and recovery without a new user-visible card. Keep child quiet detection intact. Cover
investigation consent for existing and new sessions, follow-up questions that do not grant consent,
approval or a cleared needs card typed in chat linked atomically to the original receipt, an old approval
after a PR state change, open and merged or closed PR routing, saved New thread ideas, broken-check
confirmation, Deferred pull-back, post-verification Skip, permit and command or sudo outcomes, a private
child-result blocker published alone, hidden disposition tool steps, and the no-fix outcome. Verify the
prompt rule with `node --test viewer/test/protocol-rules.test.js`. Update the thread behavior in
`docs/guide/threads.md` and its index in `docs/guide/README.md`. Refresh guide source references affected
by moved lines.

### Targeted validation

Test lead replacement both before result delivery and after delivery but before Done, Check, a
required Two-part stub, or a missed-merge handoff. Confirm the replacement recovers the same
handoff, preserves its waits and remaining budget, and does not repeat completed steps or replay
a settled result.

Cover claim reconciliation before replacement with accepted, never dispatched, and uncertain
inputs. Test cancellation of an unanswered launch both when a child exists and when none started,
including delayed original start delivery. Test a current pinned approval after replacement and
reject duplicate, retracted, replaced, and stale-plan Start building presses. Test
early disposition and typed resolve after a lost submit response, and an ignored event around
submit. Exercise peer transfer failure between sender and recipient saves, delivery of linked child
and peer answers after a lost acknowledgement, exact wait links on shared generations, a linked
dismissal with the lead offline, and post-verification stops before verifier launch and after result.

Test a prior turn end during an uncertain Send now submit, the crash between peer answer queue
removal and ask settlement, and a replacement after acknowledgement of each ordinary tracked
input class. Deliver a late reconciliation to an already-started replacement. Test the tracked
post-verification restart after Finished and before Check with a saved broken step. Exercise a
direct first launch after cancellation and an authorized dead-child replacement. Cover staged
dependency cards and starts, a competing card answer before a staged resolve applies, and private
recovery and restart publication through both chat and export.

Test lighter-mode and changed-plan approval bookkeeping, a crash after replacement start but before
context delivery, a reused verifier returning after the replacement begins waiting, and mixed private
and ordinary output. Cover account-switch and limit-clear continuation, an archived or handed-off peer
dropping a held answer, and a full browser response containing internal launch and continuation state.
Cover a replacement sub-lead after allowed verification additions, a reused quiet verifier, private
output on both limit continuation routes, a definitive peer refusal before recipient queueing, and
an ordinary receipt regaining an attributable answer opportunity after a mixed turn.
Test replay after recipient persistence and archive, an ambiguous linked answer moved to outbox,
a quiet verifier escalated while the lead is offline, private non-result continuations, and
publication before acknowledged submit and after settlement with a cold chat cache. Test
multi-repo recovery after Done with its exact Check or required Two-part stub still missing.
Test a lost private submit acknowledgement across a limit continuation and a chat read racing
new transcript bytes on a cold cache. Cover a legacy pinned approval with and without reliable
review evidence, and export after Done before and after required cards settle.
Cover a saved linked card decision whose submit becomes uncertain, archive racing an in-flight
launch before machine registration, and an unverified nonempty composer that later clears.
Confirm the next authorized action proceeds without replay or loss of the preserved original input.
Test settlement from the saved-decision continuation alone, manual Enter on a held composer,
archive fencing first and replacement leads and a verifier as well as a build, and export during
the recovery grace for acknowledged ordinary work. Test a Quick build repaired under Full and
a Full build repaired under Quick or Skip.
Test an idle thread with only exhausted, inconclusive ordinary chat remains exportable, while
recorded actionable work and the existing pending checks still block export.
Test export with a detached uncertain submit and later acceptance or explicit withdrawal,
repair push success with a lost response and changed verification setting, and a mapper
reporting only after lead replacement or being replaced under its existing restart rule.
Cover the detached-input withdrawal action, export while a withdrawn submit is still in flight,
a remotely advanced head containing a recorded repair, quiet escalation for a retained non-verifier
while the lead is offline, and restart after a tracked saved idea already settled.
Test withdrawal followed by confirmed lead death before a normal end, the stored Quick level
after a descendant Done omits the public verification claim, and first launch of a saved idea
through the authorized assistant Restart action.
Test saved starts before machine registration and after launch before input acknowledgement,
matching turn failure after withdrawal, and an after-Done Quick fix whose public verification
claim is absent and whose later restart uses the saved cycle instead of the new setting.
Test Skip racing an unresolved verifier launch, export after withdrawal through account switch
or limit clear, after-Done fix restart after push and before its new Done, and a settled closed-PR
Fix it now whose PR later reopens.
Test partial multi-repo push and resume, registration before the closed-PR terminal reply,
and verification settings changing after a
sub-lead starts verification but before its result reaches the hub.
Test lead restart before Done after a Full result and a change to Skip, a closed-PR reply still
owed when the PR reopens, and a landed member push whose authorized PR is still missing.
Test an interrupted parent save after creating its required follow-up thread, and a follow-up
saved before board placement with and without a later user move.
Test a new input submitted between limit expiry and the continuation timer, a mixed continuation
after one receipt is withdrawn, a legacy private limit continuation, and initial PR closure
recorded before restart and replied to after reopening.
Test a legacy pending limit and a legacy pending switch saved before upgrade, a replacement
that first confirms PR closure, interruption after the closure reply with verifier cleanup
still due, and a tracked result delivered to a lead with pre-upgrade instructions.
Test first render after upgrade of a legacy continuation already queued or submitted, a
mixed open and closed member set first found after restart, accepted closure while the
verifier is waiting to start, and PR closure after Done with Check or the Two-part stub owed.
Test restart between Done and Check with a queued fix that later posts a new Done, a tracked
fix authorized in a pre-upgrade lead session, and a stale future-limit event after Send now
with an eligible switch account and the newer turn still active.
Test a pre-upgrade lead restarting after a tracked fix push and before Done, legacy holds
with confirmed, stale, and unavailable boundary evidence, and a multi-repo Done whose
changed PR URL or ordering changes the Check head while member commits stay the same.
Test matching legacy switch readiness after a stale limit, delayed expired and future limits
while a newer account hold is active, and a multi-repo Skip invalidated by a changed PR
URL or order with identical member commits.

Run the affected fixtures in the existing isolated viewer and machine harnesses:

- Queue, trusted input, start and restart, replies and waits: `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js`.
- Public chat, tool steps, all connector renderers and prompt contract: `node --test viewer/test/app-chat.test.js viewer/test/protocol-rules.test.js`. Also check the rendered lead prompt from the machine prompt builder.
- PR readiness, Done, check, post-verification, export and restart: `node --test viewer/test/app-done-gate.test.js viewer/test/app-check-card.test.js viewer/test/app-post-verify.test.js viewer/test/app-handoff.test.js viewer/test/app-handoff-restart.test.js`.
- Durable submit, turn-end ordering, connector and machine checks: `node --test machine/test/service.test.js machine/test/agy-submit-recovery.test.js machine/test/name-guard.test.js machine/test/connectors-contract.test.js`.
- Compatibility with the existing account-switch lifecycle: `node --test viewer/test/app-switch.test.js`.
- Required follow-up placement and restart: `node --test viewer/test/project-board.test.js`.
- Add any dedicated follow-through test files to the corresponding targeted command and confirm the test picker covers them. Keep synthetic inputs and isolated temp state.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

The source plan's rounds 1–6 are precedent for this draft. In particular, check exact public text
and attribution, receipt delivery on either side of a restart, the existing approval identity across
lead replacement, separate waits and asks, and required PR handoff cards after readiness. Prior
rounds did not review the split plan.

### Round 1 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since the prior round:** Round 1 covers the whole split Spec.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | Lead replacement can lose a delivered build result's unfinished PR handoff. | upheld | Persist the handoff by build result in thread state and rebind the same outstanding work after a restart. Test interrupted handoffs before and after result delivery. |
| Mechanics | major | A submit with a lost acknowledgement can be pasted again by the replacement lead. | upheld | Reconcile the original session's claim before transferring an input. Transfer only a confirmed unsent input. |
| Mechanics | major | A delivered build result can lose its handoff when the lead is replaced. | upheld | Same handoff finding as Intent. Persist and rebind the original incomplete work and budget. |
| Mechanics | major | An unknown launch can stay live after cancellation or start a canceled build. | upheld | Cancel and reconcile the original identity without dispatching a start. Fence outstanding requests and retire the row on confirmed stop or absence. |
| Mechanics | major | A repeat press or a former lead's approval can create build authority. | upheld | Accept only the current issuer's current approval once, under the thread lock. |
| Mechanics | major | A disposition or linked resolve can arrive before submit acknowledgement. | upheld | Stage the authenticated operation against its original in-flight claim. Apply only after confirmed acceptance. |
| Mechanics | major | An ignored event can advance the sequence used to infer submit acceptance. | upheld | Require a connector-accepted, current-generation boundary and cover an ignored event around submit. |
| Mechanics | major | A peer ask or answer can be lost between sender and recipient writes. | upheld | Save a pending transfer and persist recipient deduplication atomically with its queue entry. |
| Mechanics | major | A linked outbound answer can replay or leave its ask open after lost acknowledgement. | upheld | Apply durable submit acknowledgement to linked answers regardless of recipient role. |
| Mechanics | major | A wait can attach to unrelated work on a shared turn. | upheld | Require exact trusted links for a card or delegated session to suspend a receipt. |
| Mechanics | major | A linked Needs dismissal can close the card without saving its continuation. | upheld | Save the dismissal and its continuation together, including when no lead is live. |
| Mechanics | major | The running post-verification card can hide a verifier step still owed. | upheld | Wait only on an actual bound verifier or pending launch and resume a missing start or result resolution. |

### Round 2 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 1:** Persist and restore unfinished PR handoffs. Reconcile submit claims before
lead replacement, including early card operations and accepted turn ends. Make build approval
single-use and retire canceled unanswered starts. Save pending peer transfers, use durable linked
answer delivery, and bind waits and dismissals to the exact work. Resume missing post-verification
steps using the existing card.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | Rejecting an eligible approval because its issuer was replaced can strand the existing button. | upheld | Preserve the valid current pin and approved plan revision, recheck Ready, and send the single accepted continuation to the current lead. |
| Mechanics | major | A shared turn end can be mistaken for delivery of the uncertain Send now input. | upheld | Confirm the individual submit before using its generation's end state. |
| Mechanics | major | Restart after peer answer acknowledgement can leave the original ask open. | upheld | Save a pending exact-ask settlement with the destination queue removal and retry it independently of answer submission. |
| Mechanics | major | Replacement can lose acknowledged ordinary requests, decisions, and asks. | upheld | Store and rebind all unfinished receipts, including those whose acceptance is reconciled after replacement context. |
| Mechanics | major | Existing restart instructions can discard an exact-head verifier result. | upheld | Update the role for tracked handoffs, retain results through Check, and keep the broken-check action. |
| Mechanics | major | A direct first launch can bypass current-approval validation. | upheld | Validate before direct dispatch and distinguish a replacement of an ended sub-lead. |
| Mechanics | major | Acting on a pending typed resolve can bypass the winning card decision. | upheld | Pending grants no authority. Save and deliver the final operation outcome before dependent work. |
| Mechanics | major | Exact dependency links can arrive while the originating receipt is still pending. | upheld | Stage linked cards and launches in the same path and apply once after receipt acceptance. |
| Mechanics | major | Private recovery can expose intermediate output or internal prompt text. | upheld | Apply exact publication rules across continuations and filter public queue, sent and export data. |

### Round 3 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 2:** Preserve still-current approvals and validate the direct launch. Rebind
all unfinished receipts. Confirm Send now acceptance per input and retain a peer answer's pending
settlement. Stage early receipt-linked operations and deliver their final result. Retain exact-head
step results through restart and apply private publication rules to continuations.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | Comparing the full approved plan file would reject the required Build accepted commit. | upheld | Use a revision of reviewed content. Keep routine approval records and build bookkeeping outside that revision. |
| Mechanics | major | Crash after replacement launch can lose its restart input. | upheld | Save the start request, input and bindings together before dispatch and reconcile the same identity. |
| Mechanics | major | A reused verifier can return to its dead starter. | upheld | Transfer delivery for the exact verifier cycle and wake its pending handoff on receipt. |
| Mechanics | major | Mixed private and ordinary work can misattribute public output. | upheld | Require positive output attribution, keep ambiguous content private, and preserve the owed ordinary answer. |
| Mechanics | major | An account switch can break reply attribution or recovery. | upheld | Bind the trusted continuation to the existing unfinished receipts and use its normal accepted end. |
| Mechanics | major | Dropping a held peer answer can leave its original ask suspended. | upheld | Save and reconcile an exact failed-delivery settlement. |
| Mechanics | major | Public response passthrough can expose replayable requests or private context. | upheld | Filter internal state at the thread and session projections and test the complete payload. |

### Round 4 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 3:** Match approval to reviewed content while preserving routine acceptance
bookkeeping. Save restart context before launch and transfer verifier notices to the current lead.
Carry pending work through account switches, settle dropped peer answers, and use exact attribution
and public projections to protect private content.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Allowed verification additions can invalidate a replacement sub-lead's approval. | upheld | Verify the replacement against its original build binding and allow documented verification additions. |
| Mechanics | major | A reused quiet verifier can escalate to its dead original starter. | upheld | Route the exact cycle's starter escalation to the current lead and wake the waiting handoff. |
| Mechanics | major | Account-switch and limit-clear rendering can reveal private continuation output. | upheld | Apply saved receipt publication rules before the ordinary rendering path. |
| Mechanics | major | A peer route may refuse an answer before the recipient stores it. | upheld | Record exact failure settlement when the pending transfer is definitively refused. |
| Mechanics | major | A mixed-output turn can spend the ordinary receipt's recovery opportunity without a public answer. | upheld | Give ordinary recovery its own attributable prompt after idle and preserve its budget through mixed setup turns. |

### Round 5 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 4:** Keep the original build approval valid after allowed verification
additions. Route a reused verifier's quiet escalation to the replacement lead. Apply private
publication rules to account-limit continuations and give ordinary recovery an attributable prompt.
Settle peer answers refused before they reach the recipient queue.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Route refusal on replay can misreport an already saved peer transfer as unsent. | upheld | Look up the existing recipient outcome before checking route eligibility for a new transfer. |
| Mechanics | major | An uncertain linked answer can suspend its ask indefinitely after queue removal. | upheld | Save and deliver the uncertainty outcome, release the wait, and require evidence before treating it as delivered or safe to send again. |
| Mechanics | major | A quiet verifier can escalate while no replacement lead is live. | upheld | Save the exact starter notice for the replacement even when the system Needs card is present. |
| Mechanics | major | Hidden asks and failure notices lack a publication class for limit continuation. | upheld | Classify all tracked inputs hidden by existing rendering and carry their privacy across continuations. |
| Mechanics | major | Visibility can be lost before acknowledgement or after settlement. | upheld | Persist bindings before dispatch and retain authorized publication with transcript metadata. |
| Mechanics | major | Multi-repo Done can bypass required post-Done Check or stub. | upheld | Let Done satisfy readiness and check the required cards before ending the tracked handoff. |

### Round 6 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 5:** Resolve peer replays from saved outcomes and surface uncertain answers.
Save verifier quiet escalation while the lead is offline. Persist visibility before dispatch and
through settlement for all private input classes. Finish exact-head post-Done cards during
multi-repo restart.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A limit continuation can start before the interrupted input's receipt exists. | upheld | Save original in-flight identities and visibility on the continuation and reconcile either arrival order. |
| Mechanics | major | Chat can combine stale visibility with a newer transcript. | upheld | Validate the current persisted visibility revision after transcript fetch, including cold and fallback reads. |
| Mechanics | major | Export can freeze a thread after Done before the required Check or stub. | upheld | Check unfinished handoffs as part of export eligibility and again before freezing. |
| Mechanics | major | A pre-upgrade pinned approval has no reviewed revision. | upheld | Reuse only reliable recorded review evidence. Otherwise retire the pin and obtain fresh approval after the required review and Ready checks. |

### Round 7 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 6:** Rewrite the Spec around one thread-owned record per piece of work and
one delivery, restart and early-operation path. Consolidate publication rules and keep the agreed
scope and regression cases. Review the rewrite as a whole.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Existing lighter-mode restart instructions can retract a valid open approval. | upheld | Preserve the valid pin and use the hub's acceptance across replacement. |
| Mechanics | major | A lost launch response can leave the build waiting without a retry owner. | upheld | Assign same-attempt reconciliation to the existing timer and specify account waits and definitive refusal. |
| Mechanics | major | A closed card can resume the original work before its answer is handled. | upheld | Keep the linked wait through handling and track the answer with its own receipt. |
| Mechanics | major | A held direct answer can leave the ask eligible for another reply. | upheld | Suspend the exact ask while the saved answer is pending delivery or settlement. |
| Mechanics | major | Archive or handoff can strand a failed peer answer settlement. | upheld | Save the terminal settlement atomically and retry even after the recipient freezes. |
| Mechanics | major | Ambiguous handoff completion can demand extra Done, Check or stub cards. | upheld | State the missed-merge terminal path and require the Deferred stub only in Two-part mode. |
| Mechanics | major | A verified pending paste can wedge delivery. | upheld | Preserve the connector's Enter-only path under the original claim for the exact saved paste. |

### Round 8 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 7:** Spell out the saved-record transitions for linked answers and decisions,
same-attempt launch retry, pending paste, and valid approvals after restart. Clarify terminal
handoff evidence and delivery of settlements from archived or frozen threads.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A saved card decision can be stranded when its submit becomes uncertain. | upheld | Reconcile from the saved decision and use a once-only state continuation for outstanding work. |
| Mechanics | major | Archive can miss a start that the machine has not yet registered. | upheld | Fence and reconcile the saved attempt before the archive can complete. |
| Mechanics | major | An unverified nonempty composer can block the queue indefinitely. | upheld | Surface an exact delivery hold, safely clear only proven managed residue, and release when the composer clears. |

### Round 9 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 8:** Preserve saved decisions when notification delivery is uncertain.
Fence in-flight launches before archive and define a composer hold that releases after safe clearance.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | An accepted decision continuation can leave the original wait suspended. | upheld | Match it to the same decision and let its confirmed delivery and handling satisfy the exact wait. |
| Mechanics | major | A saved lead or verifier start can race archive. | upheld | Fence all saved starts and block new or retried dispatch while archive is pending. |
| Mechanics | major | Manual Enter can empty the composer without ending the resulting work. | upheld | Apply the claim and turn-boundary release gate after clearance, including for decision continuations. |
| Mechanics | major | Export can lose acknowledged ordinary work during quiet grace. | upheld | Check unfinished work before freezing a history-only export, including chat and card decisions. |
| Mechanics | major | A repair may require a different verification level from the child result. | upheld | Bind Done and Check requirements to the governing repair cycle and pushed head. |

### Round 10 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 9:** Let the saved decision continuation satisfy the original wait. Reconcile
the accepted turn boundary after composer clearance. Fence all saved starts during archive,
preserve ordinary outstanding work on export, and use the verification cycle for the repaired head.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Exhausted ordinary chat with a missing receipt can block export permanently. | upheld | Treat inconclusive exhausted chat as history when no recorded actionable step, queue entry, or wait remains. |
| Mechanics | major | A successful repair push can lose its governing verification cycle before state is saved. | upheld | Save exact push evidence before dispatch and reconcile against remote heads after restart. |
| Mechanics | major | An unresolved outbox submit can activate work after export freezes the source. | upheld | Include potential outstanding accepted work in the export gate and preserve a path to explicit withdrawal. |
| Mechanics | major | A retained mapper can report to a former lead and strand its wait. | upheld | Bind future actionable delivery for all linked dependencies to the current lead, and release or rebind waits when replacing a child. |

### Round 11 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 10:** Keep inconclusive exhausted chat exportable while protecting active
work and unresolved dispatches. Persist exact verification and push evidence before dispatch.
Transfer future notices and exact waits for every retained linked dependency.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | The user has no way to withdraw an exact detached outbox input. | upheld | Add withdrawal on the detached ordinary entry and preserve the original text and uncertainty. |
| Mechanics | major | Withdrawal can let export freeze a source while the submitted turn is still running. | upheld | Fence the original dispatch and require the existing end boundary if accepted. |
| Mechanics | major | A landed repair can become an ancestor of a newer PR head before restart. | upheld | Recognize ancestry and run existing head-change rules without reusing exact-head evidence. |
| Mechanics | major | A retained non-verifier can go quiet before replacement exists. | upheld | Persist and replay exact starter escalation for every linked dependency. |
| Mechanics | major | Legacy restart instructions can replay a completed tracked saved idea. | upheld | Make tracked first-input state authoritative and retain the legacy rule only for untracked history. |

### Round 12 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 11:** Add exact withdrawal and a dispatch fence before export. Recognize
landed repair ancestry without carrying stale exact-head evidence. Preserve quiet escalation
across lead replacement and make tracked first-input state authoritative.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Withdrawal can strand export after the accepted lead dies without a normal turn end. | upheld | Confirm machine stop or absence after fencing while retaining the interrupted outcome as history. |
| Mechanics | major | A settled Quick repair can get a Full Check after restart when Done omits the public Quick claim. | upheld | Retain the governing level on the exact Done binding and use it after settlement. |
| Mechanics | major | An unopened saved idea can start through Restart without ever tracking first delivery. | upheld | Share the tracked first-launch path across Open and Restart and narrow the legacy fallback. |

### Round 13 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 12:** Use confirmed stop or absence after fencing a withdrawn submit.
Retain the governing verification level after Done. Share first launch across Open and Restart.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A saved first launch can stay unresolved behind a live hub row. | upheld | Make Open, Restart and the timer reconcile the same saved attempt and exempt it from the dead sweep. |
| Mechanics | major | A withdrawn accepted turn can fail while its session stays live, leaving export held. | upheld | Accept the exact terminal failure for export safety without arming normal recovery. |
| Mechanics | major | An after-Done Quick fix can acquire an unwarranted Check after restart. | upheld | Save and honor the governing level for all tracked Done paths, including fixes after Done. |

### Round 14 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 13:** Reconcile saved starts from Open, Restart and the retry timer. Use
matching terminal failures to release export safely. Keep verification bindings for tracked fixes.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A verifier launch can race the cancellation from Skip. | upheld | Fence and reconcile the exact revoked verifier attempt even before machine registration. |
| Mechanics | major | Withdrawal can strand export when the original turn ends at a usage limit. | upheld | Reconcile its accepted limit and any linked continuation before clearing the hold. |
| Mechanics | major | An after-Done fix can lose its governing cycle between push and its next Done. | upheld | Use the same pre-push checkpoint for every tracked completion path. |
| Mechanics | major | Restart can replay a settled Fix it now when the PR later reopens. | upheld | Use tracked decision state as authority and reserve the heuristic for legacy presses. |

### Round 15 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 14:** Fence verifier starts after Skip, reconcile limit continuations before
export, persist after-Done fix evidence before push, and treat settled presses as history on restart.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A pending switch can block export before it has a continuation submit to reconcile. | upheld | Persist and reconcile the switch intent and validate withdrawal on both continuation producers. |
| Mechanics | major | A partial multi-repo push can lose the remaining authorized work. | upheld | Reconcile and persist push outcomes per member and resume only still-authorized unpushed members. |
| Mechanics | major | A closed-PR reply can be published before its terminal evidence is anchored. | upheld | Register exact outcome evidence before publishing the terminal reply and match it on restart. |
| Mechanics | major | A settings change can change how the hub classifies a build result. | upheld | Record the actual cycle in the authenticated result and preserve the legacy summary path for untracked results. |

### Round 16 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 15:** Reconcile saved account switches before export, preserve each repository's
push outcome, anchor closed-PR replies to the decision they settle, and record the verification level
used by the sub-lead.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Machine restart can leave a persisted switch running indefinitely (`machine/service.js:1078–1089`). | upheld | Reconcile the original attempt using the pane boundary and report readiness or terminal failure. |
| Mechanics | major | The lead's pre-Done fallback can use changed settings for a tracked build (`protocol/app/lead.md:916`). | upheld | Deliver and restore the saved cycle for the lead and the hub. |
| Mechanics | major | A closed-PR disposition can outlive a reply that was never sent (`protocol/app/lead.md:779–784`). | upheld | Retain the intended public text and recover the owed reply. |
| Mechanics | minor | A landed multi-repo push can still prompt for an already authorized missing PR (`protocol/app/lead.md:818`). | upheld | Look up the pushed member's PR and open only the missing authorized one. |

### Round 17 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 16:** Recover an interrupted machine switch from its pane identity,
give the lead the saved verification cycle before Done, resume an owed closed-PR reply,
and open an authorized member PR when its push already landed.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Matching readiness can arrive before acknowledgement and leave the old account recorded (`viewer/app/sessions.js:794–810,918–926`). | upheld | Commit the destination and exact continuation decision together at matching readiness. |
| Mechanics | major | Same-ID retry can fail an attempt with a live respawn owner (`machine/service.js:1078–1125`). | upheld | Keep retries pending while the owner can act and exclude outstanding dispatch before reconciliation. |
| Mechanics | minor | Saving a child before its parent card can duplicate a required follow-up (`viewer/app/cards.js:412–424`). | upheld | Save a stable child ID and reuse it when recovering the parent card. |
| Mechanics | minor | The targeted checks omit the existing switch suites (`CONTRIBUTING.md:79`). | upheld | Add the viewer and machine switch fixtures to targeted validation. |

### Round 18 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 17:** Apply matching switch readiness independently of acknowledgement order,
keep same-ID retries pending while the machine still owns the switch, reuse saved follow-up
threads, and run the existing switch fixtures.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Replayed switch readiness can clear a later permission hold (`viewer/app/sessions.js:858,958–966`). | upheld | Ignore settled switch events before applying generic readiness or resuming delivery. |
| Mechanics | major | A machine refusal before reservation leaves no completion event to replay (`viewer/app/sessions.js:794–810`). | upheld | Retire a confirmed refusal and restore the original limit path. Keep uncertain responses pending. |
| Mechanics | minor | Recovering a saved child can omit initial board placement (`viewer/app/threads.js:163–169`). | upheld | Finish missing initial placement and preserve a later user move. |
| Mechanics | minor | Existing fixtures wait for the account change before sending readiness (`viewer/test/app-switch.test.js:31–44`). | upheld | Update trigger ordering and assert acknowledgement alone keeps the old account. |
| Mechanics | minor | The targeted checks omit export and post-verification fixtures (`CONTRIBUTING.md:79–82`). | upheld | Add the existing handoff and post-verification suites. |

### Round 19 — 2026-12-05

**Lanes:** Intent (Gemini) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 18:** Split interrupted account-switch recovery into its own follow-up.
Keep privacy and work bindings on ordinary limit continuations, the existing pending switch
hold, and the follow-up thread's saved identity and board placement.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A newly delivered input can be mistaken for work interrupted by a limit (`viewer/app/sessions.js:663–669,1273–1280`). | upheld | Save work and submit identities at accepted limit and use that exact binding. |
| Mechanics | major | The original carry-on prompt can resume withdrawn work (`viewer/app/sessions.js:789,920–922`). | upheld | Tell the lead which work is still authorized and to leave withdrawn work alone. |
| Mechanics | major | Legacy private input may have no receipt to constrain continuation output (`connectors/hub-common.js:103–106,139–143`). | upheld | Use trusted original visibility when available and keep ambiguous output private. |
| Mechanics | major | An initial build handoff can lose a terminal closed-PR outcome (`protocol/app/lead.md:880–882`). | upheld | Require the same saved closure and attributed reply before settling that handoff. |
| Mechanics | minor | Targeted checks omit the board suite (`viewer/test/project-board.test.js:94–118,186`). | upheld | Add the existing placement and restart fixtures. |

### Round 20 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 19:** Bind normal limit continuations to the interrupted work, carry
withdrawal and legacy privacy into the continuation, and preserve early PR closure across restart.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A limit saved before upgrade can lack an association for its continuation (`viewer/app/sessions.js:874–879,1273–1280`). | upheld | Keep the normal legacy continuation and its visibility safeguards. |
| Mechanics | major | Restart shortcuts can drop a newly confirmed closed-PR outcome (`protocol/app/lead.md:818,918–929`). | upheld | Register a terminal closure when the replacement first confirms it for an outstanding handoff. |
| Mechanics | major | A closure reply can leave verifier cleanup outstanding (`protocol/app/lead.md:713–716,880–882`). | upheld | Require the exact reply and applicable cleanup before settlement. |
| Mechanics | major | A running lead can receive a tracked result with old role instructions (`CONTRIBUTING.md:69`). | upheld | Deliver the tracked handoff contract in the private result itself. |
| Mechanics | minor | Targeted checks omit restart and held-peer handoff coverage (`viewer/test/app-handoff-restart.test.js:115,238,248,267`). | upheld | Add the existing handoff restart suite. |

### Round 21 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 20:** Keep normal continuations for limits saved before upgrade. Complete
newly confirmed closure and its cleanup on restart. Deliver the tracked handoff instructions
with the result, and cover existing handoff restart fixtures.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A legacy continuation can outlive the marker that identifies its limit (`viewer/app/sessions.js:920,985,1277`). | upheld | Apply the legacy visibility rule to queued and submitted continuations before dispatch or first render. |
| Mechanics | major | Restart can ask again for a mix of closed and open PRs (`protocol/app/lead.md:814,818`). | upheld | Use the live closed-member rule for an outstanding pre-Done handoff. |
| Mechanics | major | A cycle can start a verifier after closure is accepted (`viewer/app/sessions.js:369,1248`). | upheld | Save closure and exact-cycle launch revocation together, then fence any in-flight attempt. |
| Mechanics | major | Closure after matching Done can erase Check or stub work (`viewer/app/cards.js:289`). | upheld | Keep required cards bound to the accepted Done independently of later closure. |
| Mechanics | minor | Targeted checks omit the existing Check-card suite (`viewer/test/app-check-card.test.js:32,39`). | upheld | Add the exact-head and broken-Check fixtures. |

### Round 22 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 21:** Apply upgrade privacy to continuations already queued or submitted.
Use the live closed-member rule before Done, revoke the affected verifier launch on closure,
and preserve the cards an accepted Done still requires.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A newer Done can strand the prior Check obligation (`viewer/app/cards.js:289–293`). | upheld | Retain the obligation while current and settle it as superseded atomically with a different-head Done. |
| Mechanics | major | A tracked lead-run fix can omit closure instructions at upgrade (`protocol/app/lead.md:602–607`, `CONTRIBUTING.md:69`). | upheld | Attach the closure and cleanup contract to the trusted input authorizing the fix. |
| Mechanics | major | A stale limit can request a switch that replaces a newer active pane (`viewer/app/sessions.js:856–887`, `machine/service.js:1120–1125`). | upheld | Preserve the usage reading and hold without switching or arming a continuation from the stale boundary. |

### Round 23 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 22:** Supersede an older Check only when a different-head Done is accepted,
carry closure instructions on lead-run fixes, and keep stale account-limit readings from
interrupting a newer active turn.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A pre-upgrade lead can push a fix without saving its verification cycle or targets (`protocol/app/lead.md:625`, `CONTRIBUTING.md:69`). | upheld | Include the pre-push checkpoint in trusted fix instructions. |
| Mechanics | major | A stale limit retained through upgrade can enqueue a legacy continuation (`viewer/app/sessions.js:869,1273`). | upheld | Require trusted evidence of the interrupted boundary before legacy continuation dispatch. |
| Mechanics | major | The composite Check head can change while all member commits stay the same (`viewer/app/multi-repo.js:35`, `viewer/app/cards.js:289`). | upheld | Supersede the older obligation using the same head identity as the Check gate. |

### Round 24 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 23:** Carry the pre-push checkpoint instructions on tracked lead-run fixes,
require confirmed interruption evidence for legacy limit continuations, and use the Check gate's
head identity for supersession.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | Legacy readiness can follow a switch initiated by a stale limit (`viewer/app/sessions.js:857–884,918–926`). | upheld | Apply readiness and require separate accepted interruption evidence for continuation. |
| Mechanics | major | A stale event can overwrite or clear a newer hold (`viewer/app/sessions.js:864–896`). | upheld | Tie hold mutation to the current account and accepted limit episode. |
| Mechanics | major | A multi-repo Skip can survive a changed Check identity (`protocol/app/lead.md:670–683`, `viewer/app/cards.js:178–185`). | upheld | Require the exact intended composite target in the role and the Done gate. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log

- 2026-12-05 Collin selected Thorough and confirmed the split scope.
- 2026-12-05 Mapper checked the current branch and ran 90 focused tests. The split inherits
  the normal hook-to-hub path. The new follow-through runtime is unbuilt.
- 2026-12-05 Collin chose to keep the full scope after the third review. Review budget reset.
- 2026-12-05 Collin chose to simplify the design while keeping the full scope. Review budget reset.
- 2026-12-05 Collin chose to continue reviewing the simplified plan. Review budget reset.
- 2026-12-05 Collin chose to continue after the next review pause. Review budget reset.
- 2026-12-05 Collin chose to continue after the saved switch, push, and verification changes. Review budget reset.
- 2026-12-05 Collin chose to split interrupted usage-limit account switches into a follow-up. Review budget reset.
- 2026-12-05 Collin chose to continue after the latest continuation privacy and closed-PR changes. Review budget reset.
