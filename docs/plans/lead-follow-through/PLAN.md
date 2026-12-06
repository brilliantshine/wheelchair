---
slug: lead-follow-through
status: ready-for-review
created: 2026-12-05
---

# Automatic lead follow-through

**Idea:** [IDEA.md](IDEA.md). **Current behavior:** [MAP.md](MAP.md).

## Open Questions

### Q2. Simplify the plan before another review, or review it as written?

- **Context:** Several findings came from different restart and delivery paths having to preserve the
  same unfinished work. The agreed behavior, including peer questions, stays in scope.
- **Options:** Rewrite the overlapping rules around a single record for each unfinished request or
  workflow step, or review the current draft with its latest fixes.
- **Recommendation:** Simplify first. Give the build a single place to establish what was received,
  what is waiting, and what can continue. Keep public reply rules tied to the transcript.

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

The retained D numbers refer to the pre-split plan at
`e3b65be0218a89c153ffb7a6c0349beabc390777:docs/plans/lead-silent-stops/PLAN.md`.
D11, D18, and D27 concern missed-hook recovery and hook delivery. F1 supersedes D23's combined
release. Mixed decisions D14, D22, and D25 are scoped to the follow-through part of the split.

## Spec

Follow-through consumes Wheelchair's existing accepted turn-end events. PR #328 added timing
diagnostics and did not add transcript-based Codex or Claude fallback. A missing signal is
outside this PR. Use the existing queue, session, card, and PR rules and keep the normal
connector, package, and child quiet behavior. Shipped behavior is recorded in MAP.md.
There is no settings switch, composer control, or user-facing recovery card.

### Lead behavior and explicit consent

Make the lead role instructions explicit. A direct action request, a go-ahead in context, or a correction
to active work means take the next in-scope step. When the user reports a concrete problem with an
obvious read-only check, do that check and report evidence. A completed answer, a clear request to stop
or pause, and a genuine decision, permission, or dependency can end the turn. A suggested next step or
interim status leaves work open if the lead can take the next step under existing authorization.
Investigation alone authorizes no repository edits or side effects. Include that current policy before
each eligible user input is submitted to the lead, including a session already running when the feature
was installed. Use the same trusted, hidden instruction trailer as the receipt. Work already delivered
before the upgrade is outside this input contract.

When a report-only read-only investigation identifies a plausible fix, report the evidence and ask
through an existing question card. Give it an affirmative choice matching the next action, **Fix it** for
a small fix, **Plan the fix** for a new feature-sized change, or **Open a follow-up** if the thread's PR
state requires a stub. Offer **Leave it** as the other choice. A clear yes to that action, by button or
explicit words, follows the relevant small-fix, planning, or after-done path. The question is the
planning opt-in for this route, so asking a follow-up question never starts planning and declining or
leaving the card open authorizes no edits. If the user asks a question in the card's text box, answer and
reissue the consent question when it remains applicable, because that submission answers the original
card. After done, read current PR state and apply step 9, including its multi-repo rules. Offer an
in-place fix for eligible open PRs and a stub for merged or closed PRs as prescribed there. Recheck PR
state after approval. If the correct route would change the action described on the accepted card, stop
and ask again with the newly applicable choice. In-place fix consent never creates a follow-up by itself.
If no plausible fix is available, report what was checked and what remains unknown. A suggestion in prose
leaves the investigation open when the consent card is owed.

### Tracked input and restart

Track an obligation on acknowledged delivery to a normal thread lead for user chat, the first input from
an opened saved New thread idea or lead-created follow-up, actionable card answers, accepted Start
building, explicit same-thread child and peer-lead questions, and child results or notices that require
action. When the user opens a saved idea or lead-created follow-up, save its initial input, stable queue
ID and replayable lead-start request before dispatch. A follow-up uses the existing stub summary and
branch or parent constraints; opening it does not widen that scope. Reopen and startup reconciliation
resume the same start or deliver the missing input to the recovered lead. Preserve its attachments. The
presence of a session row alone does not mean the idea was delivered. Remove the pending first input only
once its delivery is recorded, and use its stable ID to avoid appending it to the queue twice. Tag the
user's open action in openStub and use trusted enqueue metadata for it, workflow actions, and result
delivery. Restart uses the first input's saved state: deliver an undelivered input with its existing
identity; transfer the original pending obligation when delivered but unfinished; describe completed
input as history. Do not reissue a handled saved idea or follow-up as a fresh user instruction. A stub
summary in passive restart or import context and role-only startup do not create another receipt. Exclude
special, package coordinator, archived, and handed-off threads, role-only startup, passive app notices,
and technical retry messages. Scope the task to the received instruction and existing approvals. Ordinary
chat has no new control or visible marker.

Persist every unfinished acknowledged obligation in thread state with its original receipt,
authorization, evidence, waits and remaining budget. On lead replacement, rebind the still-authorized
obligations on acknowledgement of the trusted restart input, including ordinary chat, card actions,
and child or peer asks. Restart context carries instructions only for pending work. If reconciliation
confirms an old lead's input after the replacement's context has been sent, deliver a trusted
continuation with the same identity once it is known to be unfinished. Do not replay the original input
or grant new authority. A resolved obligation remains history.

Save the replacement's replayable lead-start request, stable restart input, and exact receipt
bindings in one thread write before dispatch. Reconcile startup under that same name, attempt and
input ID, even if a live replacement row already exists. Move queue ownership once, preserving the
original in-flight submit reconciliation rules. Rebind on acknowledgement of the saved restart
input. A restart's display marker and existing user-visible history remain unchanged.

### Receipts and evidence of a reply

Give an opaque receipt ID to each input requiring the lead to respond or act: ordinary user chat, an
opened saved idea or follow-up, actionable answers, presses, or terminal outcomes of existing cards, and
child reports outside the structured cases below. Annotate enqueue sources where the hub knows the action
and card identity, including normal question, offer, and needs replies, approval decisions, permit
outcomes, **Fix it now**, Deferred pull-backs, post-verification Skip, and delivered terminal command and
sudo outcomes. Track same-thread child messages marked asks, starter escalations for a quiet child, and
child turn failure or death notices with trusted producer metadata and the child or question identity.
Follow the lead role’s prescribed reply, forwarding, checking, or replacement step. Add an optional
`answers` field to the existing message card contract in `protocol/app/cards.md`. It names the unanswered
same-thread question ID, must target its author, and becomes trusted queued metadata. A matching answer
settles that ask only after acknowledged delivery to the child. A valid `passes_on` question suspends the
child obligation until the linked user answer is handled and the matching answer is delivered to that
child. Different asks from the same child remain independent. A trusted peer-lead ask similarly opens a
receiving-lead obligation using the existing sender thread and question ID. Allow an exact reply link
only over the existing permitted peer route, or suspend on a linked user decision. Resolve on
acknowledged delivery of the matching answer, honor the existing held peer queue if the sender is
offline, and do not pause or add obligations to the sending lead merely for asking. Do not extend peer
reach or consultation permissions. Waiting on that response does not block other work.

For a trusted peer ask or linked answer, save a pending transfer with the sender card in the same sender
thread write. Deliver under the recipient lock using the sender thread and original card ID as the
stable transfer key. Save recipient deduplication with its queue write, including a held queue for an
offline peer. Retire the sender's pending transfer only after recipient persistence. The retry timer
reconciles a pending transfer even when the machine already received the card acknowledgement. Avoid
holding one thread lock while acquiring the other. Under the recipient lock, look up the transfer
key before checking route eligibility. Return the saved outcome for an existing transfer, including
later held removal or acknowledgement, even if the route no longer accepts new entries. Recheck the
route only for a new delivery.
An outbound linked answer to a child or peer uses the durable submit path even when its recipient
would not otherwise open a lead receipt. A replayed acceptance settles only the linked ask.
For a peer answer, save pending settlement atomically with the destination's acknowledged queue
removal. Reconcile it into the thread that owes the answer, matching the original question and
answer delivery IDs. Clear the pending settlement only after that thread durably closes the ask.
Replaying a settlement is idempotent and cannot close another ask or submit another answer.
A saved matching answer suspends reminder delivery for that ask while its delivery or settlement
is pending. A definitive failure releases that specific wait.
If a linked answer leaves the active queue with uncertain delivery, save an exact uncertainty
settlement alongside its outbox entry and route it to the lead owed that ask. It releases the
delivery wait but requires reconciliation with the preserved original answer before further action.
Do not close the ask as delivered or automatically submit another answer. If evidence confirms
acceptance, settle the exact ask. If evidence definitively rules out delivery, allow the lead to
send an answer through the normal route. Otherwise let the lead report the uncertainty or retain a
real dependency without repeating the answer.
If a peer route is definitively refused before recipient persistence, save a failure settlement with
the pending transfer's terminal outcome. If archive or handoff removes a held linked answer after
recipient persistence, save the failure settlement with that removal before completing the transition.
In both cases reconcile the failure back to the answering lead using the same question and answer
delivery identities. Failure clears the wait and preserves the unsent outcome for handling.
It cannot count as acknowledgement or reopen a settled ask. A temporary route error is retried.

Purely browser-local presses, passive notices and retries of delivery itself do not create obligations. The ID
is derived from the queued message ID. Add it and short completion instructions to the text submitted to
the agent, outside user-authored text. Preserve the original user message in hub history, public chat,
and exports. Remove the app-added trailer before rendering transcript-derived human bubbles, using the
saved input and exact generated trailer to avoid stripping user-authored text. Cover each connector whose
parser can include the submitted trailer. Reuse the ID when retrying delivery. Only a successful submit
opens the obligation, and queued messages removed before delivery create none. Authenticate an internal
lead-only disposition card through the existing machine and hub card path. It acknowledges a current
receipt as answered, paused on explicit user instruction, or blocked with a concise reason. The lead
records its disposition after preparing the outcome and sends its normal reply when the work calls for
one. A private child report handled entirely in workflow state can settle with a disposition naming the
corresponding persisted workflow evidence, such as saved plan triage or the next authorized stage action.
Validate the linked state before closing; a plain status reply does not count. For an answered or
terminal-blocker disposition whose outcome is a reply, supply the exact public outcome text to the local
command, which sends only a SHA-256 digest of its normalized UTF-8 text. Normalize line endings and trim
outer whitespace in both the CLI and the transcript-backed verifier. A reply must match the digest and be
attributed to the receipt's input or its trusted linked continuation or recovery turn. An earlier or
interim update with different text cannot settle it. During reconciliation, the lead can take the digest
from the already-visible exact reply associated with the pending receipt without publishing it again. A
single reply can satisfy multiple receipts only when the disposition explicitly names them and the reply
answers them. A blocked disposition with a decision or permission dependency names the related open card
and suspends the obligation. A permanent blocker requires the matching public explanation. A missing
transcript or missing reply stays pending through grace; a late visible answer cancels a queued reminder.
Reconciliation can settle against the same reply's already-visible record without asking the lead to
repeat it. The card is stored as state, hidden from public cards and press routes. Hide the disposition
command and its draft text, receipt ID, and result from public tool-step rendering as well. Define the
lead-only card and fields in `protocol/app/cards-lead.md`, add the command to `protocol/app/lead.md`, and
inspect rendered starting instructions for the updated contract. Cross-thread, wrong-role, unknown,
stale, and superseded receipts cannot settle current work. Repeat submissions of the same valid
disposition are idempotent.

If a disposition, typed resolve, or explicitly receipt-linked card or session start arrives before
acknowledged delivery, the hub can durably stage it
against a known in-flight submit for that receipt. Validate the authenticated session, delivery
identity and thread, and any target card, then store it under its original operation ID. A staged
operation reports pending acceptance, with the card and obligation still unchanged. Apply it once
only after verifying the original submit's acceptance, rechecking the normal role, receipt, card and
authorization rules. Refuse unknown, canceled, mismatched and superseded operations. A definitively
unaccepted input retires its staged operations without applying them. Use the existing machine card
and session routes and ensure retry of a lost response reports the saved pending or final result.
While staged, do not publish the proposed card, change an existing card or launch a session.
Document the pending response in the lead role: pending confers no authority and cannot advance
a dependent step. Save the final applied or refused outcome and a trusted continuation in one
thread write, carrying the original operation identity and exact result to the current lead or its
replacement. This continuation wakes the linked work without opening another unrelated obligation.
If a card answer or cancellation wins first, refuse the stale operation and let the lead act only
on the recorded outcome.

### Build approval, PR readiness, and handoff

Settle the two structured obligations using concrete workflow evidence. An accepted **Start building** is
acted on when the matching build's sub-lead start succeeds and is recorded for that build, or the user
ends that work. Save an accepted Start building decision in thread state atomically with its card press
and plan identity. Under the thread lock, accept the press once on the current pinned, unanswered,
unretracted approval for the still-current approved plan. Verify the approval's plan revision
and recheck Ready before saving the acceptance and its continuation for the active lead. An
unchanged, still-valid pinned approval survives lead replacement, regardless of its original issuer.
A plan change that requires re-review invalidates the old approval and follows the normal fresh
approval flow. A repeated or stale press cannot enqueue another continuation. Update the restart
instructions in `protocol/app/lead.md` so only the app-validated continuation can authorize work
from a prior issuer. An authorized replacement lead receives any still-current unacted decision in
trusted restart context, including when its message was already delivered. When the replacement
receives its restart context, rebind and arm the existing approval obligation on its acknowledged turn
and carry over its remaining recovery budget. This does not open a fresh obligation for restart context.

Persist an immutable snapshot of the reviewed content, including IDEA scope and mode, the Spec,
Deferred items, accepted risks, and approved mockups. Use its revision and current approval identity
to validate the press, direct first dispatch, and any first-launch retry. The required Log line
`Build accepted: approval <card id>`, its commit, and later build status and task bookkeeping do
not change that revision. A reviewed-content change, a pull-back or mode change, cancellation, or
a superseding approval invalidates the prior authority under the existing workflow rules. Preserve
the Step 7 acceptance record and Deferred lock before launch wherever required.

For a legacy pinned approval with no stored revision, reuse it only if existing durable evidence
ties that card to the reviewed content and the current plan still matches. A current file read,
timestamp, or `status: approved` alone cannot establish what the card approved. If no such tie
exists, retire the legacy pin under the thread lock, grant no launch authority from its press, and
notify the lead to run the normal plan and readiness checks and post a fresh approval once review
is established. Re-review changed or unproven content before posting it. The new card records
its revision, and the user decides on that action.

After the first child is confirmed, a replacement checks the current build's binding to the original
approval and the still-authorized reviewed scope. Existing verification rules can add verification
Deferred items and Accepted Risks under that same build. Allow these documented additions without
revising the original approval snapshot or requiring another user press. A scope or mode change or
superseding approval still invalidates the prior build's authority. Use the same check for a retry
of that replacement attempt.

If an approval-linked child exists or is being reconciled, atomically transfer its actionable report,
question, failure, quiet-escalation and death destination to the current lead. Keep the original saved
launch identity and original starter for launch replay and audit. A separate current recipient determines
delivery after replacement. Move any queued matching notices once, keyed by original event IDs. The lead
uses a stable attempt ID tied to the accepted approval card for the first sub-lead start.
The first direct launch validates the same still-current accepted approval, plan revision and
cancellation guards under the thread lock before any machine dispatch. Reject unlinked or stale
first launches for tracked approvals. Keep the existing recovery authorization for a dead sub-lead:
match its original approved build, verify the old child ended and the build is still current, and
use a separate replacement attempt under that build instead of consuming the approval again.
Persist the approval link and complete replayable machine request with the initial session row before dispatch,
preserving the session name, token, worktree, and attempt. Clear the pending request only after storing
the confirmed machine response or a definitive refusal. A live starting row with a pending request is
neither a successful start nor a normal duplicate response; the timer and same-attempt command must route
through reconciliation. A start with unknown acceptance suspends the obligation. On queue retry, under
the thread lock, reconcile that saved unanswered attempt through the existing same-attempt start-resume
helper. Never create a different attempt from the timer. A recorded matching sub-lead settles the step,
an account wait suspends it, and a definitive refusal wakes the lead's recovery check. The
provider-placement retry must revalidate the same current approval, cancellation, handoff and archive
guards before starting an account-waiting sub-lead. A canceled or superseded approval retires an
account-waiting attempt without starting it. If launch acceptance is unknown when approval is canceled
or superseded, reconcile cancellation under the original named attempt without dispatching a start.
Fence any outstanding same-identity start at the machine before treating absence as terminal, and stop
an already launched child through the existing stop lifecycle. Retry only this cancellation while
the machine is unreachable. Persist the terminal outcome once the machine confirms stopped or absent.
Retire the row from the live-start guard and deliver any relevant notice using the saved outcome.
Keep rows with unresolved launch acceptance out of the
dead-session sweep before reconciliation. Recheck approval, cancellation, handoff, archive, and current
session status before retrying. A confirmed start goes back to the normal death rules, and a durable
refusal releases the hold.

When the hub accepts a successful sub-lead **build result**, persist enough thread-level state to resume
the handoff in the same save that records the result and queues its delivery. Key it by the plan, build
result event and child session, and retain the reported commit or member commits and verification level.
Before acknowledged delivery this is a pending input, using the existing result queue identity. On
delivery it becomes the same handoff obligation with its original receipt. On lead replacement, move
an undelivered result once, or include an already delivered and unfinished handoff in trusted restart
context with the original receipt, spent recovery budget, and linked waits. Rebind the delivered
handoff on acknowledgement of that context. Old-lead queued reminders retire without discarding the
handoff. Completed results appear only as history. On restart, read the current branch, PR state and
saved cards before taking the next step, using existing evidence for partially completed handoffs.

Require the matching `done` card after PR readiness, plus the corresponding dependent follow-up stub
when Two-part has nonempty Deferred rows and
the required `check` card for the current done head in Full mode. This includes the all-`not-tried` card
required when the local checkout cannot be made to match and no steps cycle ran. A recorded Skip waives
that card only for the matching head or multi-repo heads; Quick and Skip verification have no steps
obligation. Use the prescribed follow-up summary prefix and matching plan to identify the Two-part stub.
If the work missed the merge, no Done or Check card is due after the prescribed handoff. For one repo,
require the dependent stub identifying the missed commits. For multi-repo, require the independent stub
identifying the missed member commits, and the sibling PR notice if any sibling remains open. A running
post-verification card is a wait only while the exact-head verifier or its saved launch is pending.
If the lead has posted the card but owes the verifier start, resume with that card. When the verifier
has returned, resume the prescribed retry or card resolution using its saved result. If Skip settled
the same cycle, follow the Skip path. A card seeking a decision or permission suspends the original work. It
remains pending until the linked answer is delivered and handled. A recorded cancellation ends the work
it identifies. For a permanent blocker without a normal terminal card, such as a confirmed closed PR, the
structured receipt ID may carry a terminal-only disposition with a reason and the exact public outcome
digest. Require matching public reply evidence and the terminal workflow condition before closing. A
decision wait cannot be submitted as terminal. A returned authorization wakes the original work.
Committing a phase change, pushing, or creating the PR individually leaves the latter obligation open. If
resumed, inspect the current branch, PR, checks, and cards and take only the next missing step. Include
the structured receipt ID in its trusted input metadata so a terminal-only disposition can name it.
Neither structured case uses the hidden receipt to claim successful completion.

Update multi-repo PR readiness recovery in the lead role. A current accepted Done covering all
local tips satisfies readiness, while a tracked handoff still checks its required exact-head
Check and Two-part stub. Post just the missing cards from the saved result and exact heads.
Include tracked unfinished PR handoffs in the existing export eligibility checks, even if a
single-repo thread has an accepted Done and an idle lead during its quiet grace. Refuse export
while a required Check or Two-part stub is owed. Recheck under the thread lock before freezing
the source. Settled handoffs export through the existing path. The import can rely on the
required cards having been handled at the source.

Keep the bound verifier, exact head or member commits, and its result and step evidence through
card resolution, Done, and Check. Update the role's restart rules for a tracked handoff. Reuse
a live bound verifier, and use the matching recorded outcome after it returns, including after
a finished card was saved. Start a replacement only when the normal retry rules require one.
Transfer the active bound verifier's actionable result, failure, death, and starter quiet-escalation
delivery to the replacement lead and move already queued matching notices once. Preserve original
starter and launch identity. For that verifier, the quiet detector selects the current recipient
and links its escalation to the exact handoff. On delivery wake that work, including when the
replacement already ended on the wait.
If no replacement is live when the verifier reaches starter escalation, save the exact pending
escalation in thread state even if the existing system Needs card is already shown. Deliver it
once after replacement binds the handoff if the verifier still owes a result. A later matching
result or terminal event supersedes the saved escalation. Keep the existing user-visible quiet
card lifecycle.
Preserve recorded broken steps and their Fix it now action. Use the existing fallback for legacy
cycles with no recoverable evidence and the existing stale-head and exact-head Skip handling.

### Waits and card answers

When a lead creates a wait or delegates work, link it to the exact receipt or receipts it advances.
Use an existing trusted association where one exists. Otherwise accept explicit receipt IDs on the
authenticated card or session-start request, and validate them against the current lead's
active work in that thread. Preserve unlinked cards and starts as valid existing actions, but they
cannot suspend a receipt inferred from turn order, the last input, or a shared Send now generation.
Persist the links together with the new card or session and keep them across retries.

An open question, offer, needs, approval or permission card about the same work suspends its obligation.
Link any matching permit, command or sudo card while the user's decision or outcome is pending. Use the
same linkage for the terminal action or outcome delivered from those cards. Persist the relationship
using the saved card ID. For a card tap or answer submitted through the card, enqueue the answer with
trusted linkage to the original obligation. For explicit consent or an answer that clears a lead's needs
card typed in ordinary chat, the lead closes the question or needs card through an authenticated resolve
that names the delivered chat receipt and the existing card. Validate the linked waiting card and current
delivered input in the same thread, and keep app-owned holds on their existing routes. Update the card
and persist the approval-to-original-work link atomically. Resume from that record on restart, without
queuing the same words again. A plain reply about the proposal leaves the consent card open. Keep a
separate receipt for acting on that decision. An answer that grants authority wakes the original step
rather than granting completion. A cancellation closes only the work it identifies. Unrelated cards do
not erase it.

Save the dismissal of a linked lead-owned needs card and its trusted continuation in one thread
write. If the lead is offline, retain the outcome for the replacement to receive once. A dismissal
settles the wait without granting authority to make a change. System needs retain their existing rules.

### When the lead can resume

Use the existing queue retry timer, thread lock, delivery path, and 30-second quiet grace to reconcile
receipts with a normal turn end. Use one automatic recovery turn for a still-open obligation. Prefer
queued user input and valid pending child results over a reminder. Preserve session-wide delivery holds
for permission, limit, compaction, switching, and any other condition that already blocks submitting to
the lead. An open decision, a running command, or delegated work suspends only the obligation linked to
that dependency. A different receipt may recover during the wait if the lead's session can accept input.
Use saved card/session links and the originating work identity, not the presence of any live child or
open card. Sub-lead and reviewer result delivery can wake the same pending work. Resume from the new
authoritative state after the wait resolves. An interrupted or stale end does not arm recovery.

When a usage limit interrupts tracked work, bind its unfinished receipts to the existing trusted
account-switch continuation, or the existing continuation after a limit clears. Persist the
binding and preserve each receipt's budget and waits. Acknowledgement associates the continuation
with the existing work. Its next normal accepted turn end can arm recovery, and its correctly
attributed outcome can settle the original receipt. A limit event alone supplies neither.
Both account-switch and limit-clear continuations inherit the originating receipt's publication
rules. Apply the private or mixed-output rules before the connector's ordinary switch or reply
rendering when the saved bindings identify private work.
Include the stable identities and saved visibility of relevant in-flight submits when their
acknowledgements are unresolved at the limit event. Persist those links before dispatch of the
continuation, regardless of receipt activation. When acceptance and continuation delivery or
turn end arrive in either order, attach the evidence to the same obligation after verifying the
original submit. A definitively unaccepted input opens no obligation. Keep a linked private
continuation protected even if acceptance remains uncertain.

### Delivery acknowledgement and machine restart

Correlate early or late receipts with the originating input, including acknowledged submit retries and
Send now. A later status question or compatible instruction gets its own receipt and leaves the earlier
obligation and budget in place. A stop or change of scope settles only the affected receipt IDs. Require
the lead disposition to name those IDs explicitly for a typed stop or scope change, or use trusted card
linkage for a decline. A newer turn temporarily holds recovery until its instructions are processed. A
disposition for that turn cannot claim completion of other work. Keep at most one scheduled or submitted
recovery for the same unresolved work. Revalidate before submitting a queued reminder and cancel it on
resolution, handoff, archive, or replacement of the lead. Canceling an old lead's queued reminder does
not cancel the still-current thread-level approval. A replacement reconciles that approval and any
pending start before starting work; it neither asks again nor resends an already accepted launch. Persist
the queue item's submission identity before dispatch for every tracked input, including a saved first
idea, and persist the budget with any recovery submission. Use the same durable machine claim path for
tracked inputs and recoveries. Write the claim for that session and submit ID before touching tmux.
Persist definitive acceptance with the active-turn state before acknowledging. An accepted claim
identifies its active generation. If its turn already ended, record the receipt against that completed
generation and use its saved end state. Never mark the lead busy again or wait for another end event.
Verify acceptance for the individual submit before applying that end state. Use a saved acceptance
or positive evidence of the exact dispatched input attributable to its submit identity, such as a
matching connector submission record. An end shared with an earlier input, including Send now
while the earlier input runs, proves neither input delivery nor acceptance of the newer submit.
If no positive evidence exists, preserve uncertainty.
Save the association so either arrival order, acknowledgement first or completion first, produces the
same result. A retry of a successful accepted claim returns that outcome without pasting. Separate the
durable reservation from a durable dispatch-intent marker written before any tmux operation. A
still-reserved claim has not touched tmux and can safely use the same ID to start dispatch. A
dispatch-intent claim with no known outcome returns explicit uncertainty and cannot paste again
automatically. A definitively rejected pre-paste claim may retry under the original budget. On
uncertainty, do not paste another copy of that message or reminder. Reconcile using observed turn
activity or hook/transcript completion. If ambiguity remains once the pane is verifiably idle with no
pending paste, preserve the exact original input in the existing delivery error or outbox state and let
later messages proceed. Surface uncertain delivery through the existing queued-message status so the user
can recover the original text without claiming it was sent or replaying it automatically. A reminder may
instead expire under its used budget. Do not infer from a missing transcript alone that it is safe to
paste again. Lost transport responses cannot reset the budget. When a lead ends with an in-flight
submit, keep the original session's
unreconciled claim until the hub durably acknowledges it, even after session retirement. Reconcile
under that session and submit ID before any queue transfer. Move only an input whose non-dispatch
is known. Acceptance attaches the input to the old session's delivery and transfers outstanding
work through trusted restart context when continuation is authorized. Uncertain delivery remains in
the original delivery error or outbox state and must never dispatch as replacement input. Use the
same rule for the saved first input and preserve the original budget for reminders. Replacement can
continue other work while reconciliation is pending. After machine restart, exercise both a completed claim and the potentially
pasted state. For a saved first idea, test a hub crash after machine acceptance but before the hub
records delivery, including simultaneous hub and machine restart. Assert one paste and one receipt. Cover
a locally completed turn before the lost acknowledgement is replayed, a crash before dispatch intent, and
ambiguous dispatch with an idle pane and no later transcript. Reuse the existing turn-end sequence and
delivery IDs. The tracked-submit acknowledgement and end event must share a machine generation or
correlate through the same saved end sequence. Only use an end that passes normal connector acceptance
and the hub's current-generation checks. A raw sequence advance, ignored event, or stale hook is
insufficient for submit acceptance or closing a generation. Persist the accepted boundary once
and reconcile in either arrival order. Target session identity and generation together, including
when Send now adds an input to an active turn. Do not add provider hook inference or transcript probing
to manufacture completion events.

### Transcript rendering

Give recovery prompts a trusted internal transcript marker that hides the input but preserves any
assistant replies produced for the user, using the existing context-turn rendering as a precedent
(`connectors/hub-common.js:103–106`). Do not reuse a hidden system-message prefix that drops the entire
turn. Quiet reconciliation of an already answered chat produces no public reply. Classify
tracked inputs that the existing renderer hides as private, including child results and asks,
peer asks, and internal starter, failure, or death notices. For private work, publish only the
exact outcome reply the lead explicitly registers for that linked obligation, such as a terminal
blocker. Apply the same restriction to linked recovery, restart, account-switch and limit-clear
continuations. Never expose the private input, other replies, or tool steps from
those turns. Preserve regular replies on independently attributable ordinary user continuations.
In mixed restart context or a generation shared by private recovery and ordinary Send now, use
positive per-output attribution to publish ordinary replies or steps. Generation or submit
acceptance alone cannot attribute an output. Where the connector cannot distinguish them, keep
ambiguous output private and leave the ordinary answer owed. Allow the lead to register a
separately attributable exact public answer. Schedule any automatic ordinary recovery only after
idle, on a trusted prompt containing ordinary receipts alone, with a saved output binding. A mixed
initial, restart, or switch input is not that opportunity and does not spend the receipt's recovery
budget. Leave unrelated private work in its own wait or continuation. Spend the one recovery
attempt through the existing durable submit path for the separately attributable prompt, and
keep a user-initiated Send now input tracked separately. Attribute nothing by timing alone.
Exclude hidden continuation input, trusted trailers, receipt data and private tool arguments from
public queue, sent, transcript, and export payloads. Use trusted metadata, with the original text
preserved, to avoid dropping user-authored content that merely resembles a marker. Invalidate cached
chat parsing when its relevant publication metadata changes. Add chat tests
for an actual recovery reply and a blocker appearing without the internal prompt.

Save the visibility class and exact input/continuation binding with the stable submit before
dispatch. While acknowledgement is unresolved, rendering still uses that saved class and fails
closed on ambiguous private output. Store each authorized output association separately from the
live obligation and keep it with the transcript's visibility metadata through settlement, cache
invalidation, and restart for as long as that transcript can be rendered. A fresh parse can
recover the same public outcome without rendering any additional private output.
Use a persisted monotonic visibility revision for transcript reads. For example, capture the
session's revision, read the transcript, then re-read the authoritative visibility revision
after the fetch before parsing or returning a cache hit. If it changed, use the current binding
metadata or retry the read. Every binding affecting that transcript must commit before its
input is dispatched. Never render with an older snapshot or return a stale cached projection
when consistency cannot be established. Apply the same rule to a cold cache and fallback
transcript reads.

Keep all new internal thread and session records out of browser and exported responses, including
replayable start requests, tokens, private input, and pending operations or receipt bindings. Update
the public thread and session projections as well as the entry filters. Assert against the complete
public payload, not just the rendered bubbles.

### Recovery limit

After automatic recovery is spent, an actual blocker belongs in the normal reply or a decision card
required by the existing workflow. An ordinary answer with a missing receipt can get the same one
internal reconciliation turn. Ask the lead to acknowledge the finished answer silently when no work
remains. Ending a turn alone adds no banner, recovery card, or user confirmation step. Retain the
unfinished state for diagnostics and clear it when the obligation is completed or superseded. A lead that
falsely reports completion of an ordinary chat request remains a limit of this design. Do not perform
additional model calls to guess intent, change model selection, or automatically replace the lead.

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

Run the affected fixtures in the existing isolated viewer and machine harnesses:

- Queue, trusted input, start and restart, replies and waits: `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js`.
- Public chat, tool steps, all connector renderers and prompt contract: `node --test viewer/test/app-chat.test.js viewer/test/protocol-rules.test.js`. Also check the rendered lead prompt from the machine prompt builder.
- PR readiness, Done, check and post-verification: `node --test viewer/test/app-done-gate.test.js`.
- Durable submit, turn-end ordering, connector and machine checks: `node --test machine/test/service.test.js machine/test/agy-submit-recovery.test.js machine/test/name-guard.test.js machine/test/connectors-contract.test.js`.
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
