---
slug: lead-follow-through
status: done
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
| F36 | Ship chat and card follow-through first. Move automatic build and PR handoffs to **Resume build and PR handoffs**, and normal limit continuation to **Recover interrupted usage-limit account switches**. | The first release can address unfinished requests, consent and ordinary restarts while the existing workflows handle builds, PRs and usage limits. | idea-change |
| F37 | Preserve consent through workflow entry and keep each wait or export hold tied to the event that can release it. | A restarted lead can recover a decision without replaying a workflow that already began. | review-round-25 |
| F38 | Record the intended destination before sending work across a workflow or service boundary. | Existing continuations can still run, and an interrupted handoff cannot repeat or release the wrong work. | review-round-26 |
| F39 | Require proof that the existing workflow can resume before transferring consent, and reconcile pending boundary actions by identity. | Partial edits, limit continuations and cancellation decisions need to survive a lost response or restart. | review-round-27 |
| F40 | Switch to Two-part and review confirmed chat and consent decisions in the first release. | Collin wants everyday silent stops and ordinary restarts handled first, with service interruption and uncertain delivery hardening saved for later. | user |
| F41 | Require positive delivery evidence, honor queued corrections on restart, and preserve consent and visibility across ordinary input paths. | Normal delivery and concurrency must not lose user decisions or expose private output. | review-round-28 |
| F42 | Let the receiving lead acknowledge a trusted input during its turn and keep restart context informational. | Consent cards can appear during normal operation and queued user input takes priority even when it arrives during startup. | review-round-29 |
| F43 | Use the same receipt proof across connectors, settle typed consent against the open card, and treat a settled saved idea as history. | Ordinary Send now, card presses and restarts must preserve the user's latest decision. | review-round-30 |
| F44 | Move the capped review candidate `ffbd3bb21` to build approval with Check Once Built C1–C3. | The first release specifies how to confirm the exact message, honor the winning consent decision, and keep settled work from replaying. Check these outcomes in the build. | user, card `5b3e3978-a29e-49e3-9831-586d3a9e7736` |
| F45 | Approve offered fixes, plans, and follow-ups on the exact card by button or affirmative card-box answer. Regular chat routes the user to the offer or asks for clarification. Clear independent requests continue in chat. | Preserve the winning card decision even when similar go-aheads arrive in chat or after restart. Supersedes regular-chat approval in F43. | user, card `c131a234-581a-48bc-9afc-d2ab5ab86730` |
| F46 | Confirm every fix, plan or follow-up started from regular chat on its exact consent card. Replies and read-only investigations can proceed from chat. | The hub uses accepted card provenance, so regular chat cannot accidentally override Leave it or be treated as an independent authorization. Supersedes F45’s direct-request exception. | user, card `b1626e5b-0d50-4a76-a3cd-96827a1a28aa` |

F40, F45 as amended and F46 set the current first-release boundary. Earlier decisions record the full design for the
follow-ups where their scope was moved.

The retained D numbers refer to the pre-split plan at
`e3b65be0218a89c153ffb7a6c0349beabc390777:docs/plans/lead-silent-stops/PLAN.md`.
D11, D18, and D27 concern missed-hook recovery and hook delivery. F1 supersedes D23's combined
release. Mixed decisions D14, D22, and D25 are scoped to the follow-through part of the split.

## Spec

Work from the existing hub-accepted turn end and queue retry timer. The first release covers
ordinary lead threads, confirmed chat, confirmed consent decisions, and ordinary lead restart
when saved evidence identifies the step still due. It uses existing message delivery, machine
start and account-limit workflows. Special threads, package coordinators and archived or
handed-off threads are ineligible. There is no new composer setting or idle-lead card.

```mermaid
flowchart TD
  saved[Save one record for each confirmed request or consent decision] --> due{What does the record say is still due?}
  boundary[The lead ends a turn or is restarted] --> due
  due -->|The work is settled| settled[Leave the work settled]
  due -->|A decision or dependency is pending| wait[Wait for the linked answer or result]
  due -->|A step is still authorized| queue[Give queued user messages priority]
  queue --> resume[Give the lead one chance to pick up]
  resume --> next[Check what already happened and take the next authorized step]
```

### Authorization

Regular chat can authorize a reply or read-only investigation. A correction or stop applies
to work it names. A fix, plan or follow-up requires approval on its exact consent card,
including a clearly separate direct request. An interim reply leaves work open. A completed
conversation or a real dependency can end normally.

A concrete report authorizes an obvious read-only check and an evidence-based reply. If a
plausible change is available, use the existing question card to offer **Fix it**, **Plan the
fix**, or **Open a follow-up**, as applicable, and **Leave it**. An accepted affirmative button or
clear affirmative answer in that exact card’s text box authorizes that action. If the card box
closes on a question, answer it and reissue the card only if the decision is still needed.
On a done thread, use the existing PR-state lookup. Recheck before acting on consent and ask
again if going from an in-place fix to a follow-up, or another change of action, would be
required. Use the existing workflow for the authorized action.

### Confirmed requests and decisions

Reserve a stable ID in the existing queue entry before submitting eligible input. Save one
thread-owned record with its request or card, accepted session and turn association, linked
waits, disposition, and budget. Activate it only on positive connector evidence tied to that
submission or positively attributed transcript evidence. Carry the connector evidence on
the existing submit response. Preserve its delivery behavior when verification is inconclusive.
A bare success response, changed end sequence, or shared turn number cannot activate
follow-through. Preserve the input and delivery history while evidence is unclear.
This release does not retry an uncertain paste.

Deliver the consent policy, record ID and a fresh receipt proof through a trusted hidden trailer.
The hub saves the proof bound to the exact input, submit attempt and current lead before delivery.
Whenever the exact submission lacks positive evidence, the authenticated receiving lead can
return that proof with its first linked disposition or card, including on a connector that
has a submit check. A new transcript row without matching text or a busy pane is insufficient.
Verify the proof when activating the record and applying that operation together. Keep it
out of public responses and restart context.
A user-authored marker, stale lead or proof for another submit cannot activate the record.
Track normal chat and explicit consent cards linked to the exact chat request by the producer.
Save a pressed choice or card-box answer with the card ID and notification identity together.
After confirmed delivery, classify the saved card-box text as consent only when it clearly
accepts the specified action. A question receives an answer and a fresh card if needed.
The card-box route closes the exact card and accepts one outcome. Before any workflow
entry and when accepting a linked card that carries out the decision, enforce positive
authority from the accepted affirmative button or box answer on its exact consent card.
Regular chat cannot provide that authority, regardless of wording, timing or inferred
offer association. Apply the same check before a lead creates or adds to an ordinary
after-Done follow-up stub. Preserve workflow-owned Deferred and package paths using
their recorded workflow evidence. A bare workflow-effect card cannot settle a chat
record afterward. Direct the user to the exact card when identifiable or ask which offer
they mean. Honor Leave it after queue delivery or restart. A fresh independent request
for a change can receive its own confirmation card. Replies and read-only work can proceed.
Use the existing resolve path for ordinary questions. A chat resolve cannot set a consent
outcome or close a consent offer. Respect exact card and notification identity when multiple
offers exist.
Workflow decisions such as Start building, push or drop, and post-verification
Skip remain with their existing handlers. Passive input and notices create no record.
A saved idea or stub follows the existing start path. If its first message is confirmed and
eligible, track it once using its saved identity. Use that record as the authority on restart.
The saved summary is history once tracked, including when the first message has settled.
The legacy first-message rule applies only where no tracked first-message record exists.

Use an authenticated lead disposition for the exact record. A correctly proved operation
can apply during the original turn. When no positive evidence is available, return a retryable
status and preserve the input. A completed public reply must
match the attributed output, and a completed action must match its persisted evidence.
A logical wait names the precise consent card or existing dependency. Closing, retracting or
replacing a linked card releases or updates that wait without authorizing any new action.
Permission, command, sudo and account holds use their established delivery checks. No wait
on one request suspends unrelated eligible work unless an existing session-wide hold applies.

For a plan, fix or follow-up approved on its card, record the intended target and starting state
before the first effect. Confirm workflow entry from evidence linked to this decision and
relative to that state, such as its accepted mode question, newly saved plan or follow-up,
or a PR with the changes made under this decision. A pre-existing open PR or Done is only
starting evidence. Preserve a partial edit, commit or uncertain creation
without treating it as proof of completion or repeating it. If the next action cannot be
verified read-only, use the existing decision card to explain the evidence and ask. This
release recovers the original consent; it does not run automatic build or PR handoffs.

### Turn end and ordinary restart

After an accepted normal turn end, wait through the existing quiet grace. Prioritize regular
queued user input. Under the thread lock recheck current authority, ownership, evidence, waits
and session-wide holds before enqueueing and again before dispatch. Send at most one trusted
continuation for still-actionable confirmed work, using a stable queue identity and saved
budget across retries. The prompt names the saved request and tells the lead to inspect any
completed work before taking the next authorized step. It must not replay a press or repeat an
effect. An interim reply does not settle the record. A confirmed answer, valid wait, explicit
stop or verified completed workflow step suppresses recovery.

For Send now, keep separate records for positively identified inputs. Apply a reply, wait or
decision only to the exact input that has evidence for it. Shared generation and recency do
not settle an input or authorize retrying it. When a confirmed request from a shared turn
still has a clear read-only next step, its one recovery attempt can use a separate,
attributable turn to inspect prior work and complete what's due. If a possible side effect
cannot be ruled out, retain the request for reconciliation without repeating it.

In an ordinary lead restart, give the replacement the exact confirmed unfinished records,
their dispositions, and remaining budgets in informational restart context. The context cannot
authorize effects. Resume through the same guarded queue path as ordinary recovery. Recheck
queued user input under the thread lock immediately before dispatch, including messages that
arrived while the replacement was starting. The replacement must handle a queued stop or
correction before a recovery can act.
Confirm prior delivery and any action evidence before resuming. Already answered or settled
records appear only as history. Undispatched input, uncertain submits or unknown external effects follow existing
delivery and user decision paths. Recheck the current owner before delivery so a stale lead
cannot post dispositions or spend a new attempt. A limit or failure is not a normal accepted
end. Let existing switch and refill continuations carry on the interrupted turn without
starting a second recovery for that interruption. Keep explicit stops and withdrawals in
force. Apply the current archive and handoff guards before dispatching recovery. Existing
export safety checks still apply; treat an outstanding confirmed request or consent effort
as busy while follow-through can still act, including its quiet grace.

### Publication

Keep original chat and card text in history. Hide internal prompts, bindings, disposition
tool steps and records from public thread, chat and export projections. Preserve the current
visibility of private child, peer and account messages. Where the existing switch or refill
producer creates a normal continuation, bind its visibility to the trusted interrupted input
before submitting it. Carry private visibility through the output and tool steps. If the source
is ambiguous, keep the output private until it can be attributed. Attributes used to settle
confirmed work must come from trusted evidence. A shared turn cannot make private output public.
Use the existing
connector transcript readers and verify that the trailer, continuation and disposition do not
appear in public chat, including after restart. Update the lead role, card contract and
thread guide and its index for the first-release behavior.

### Targeted validation

Cover a direct request receiving a confirmation card, a read-only correction, answered chat and a lead ending after
an interim reply. Exercise a read-only report, pressed and typed consent, a question typed
into the card, PR state changing the offered action, and a follow-up already created before
restart. Check a real wait while another request can proceed, overlapping Send now requests,
a stale lead and ordinary restart after confirmed delivery, uncertain input staying out of
automatic recovery, private or ambiguous output, and account-limit continuation without a
second automated attempt.
Test inconclusive submit success, affirmative and non-affirmative card-box answers, a queued stop
before actionable restart context, and a prior Done on a PR that has yet to receive the
authorized edit. Cover a separately attributable read-only reconciliation after Send now
and private output on both normal limit continuation paths.
Cover a connector that cannot confirm submission before turn end, its authenticated
same-input card or disposition with the receipt proof, and a correction queued after the
replacement's context was generated but before recovery dispatch.
Test an Antigravity submit check with unmatched evidence, a settled saved idea in ordinary
restart context, and targetless or referential chat go-aheads before and after Leave it. With
two offers open, a chat go-ahead cannot approve either. Verify an affirmative button or
card-box answer acts on its exact offer. A clearly separate direct chat request can receive
its own card but cannot enter the workflow before its affirmative decision.

- Chat, consent, restart, and queue: `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js viewer/test/app-handoff-restart.test.js`.
- Public transcript and role contract: `node --test viewer/test/app-chat.test.js viewer/test/protocol-rules.test.js`. Check the lead prompt rendered by the machine.
- Existing limit continuation and export guard: `node --test viewer/test/app-switch.test.js viewer/test/app-handoff.test.js`.
- Machine submit evidence and app boundary: `node --test machine/test/service.test.js machine/test/name-guard.test.js`.
- Send now and Take back controls: `npm --prefix viewer run test:browser -- app-send-now.spec.js app-take-back.spec.js`.
- Add any dedicated fixtures to the corresponding targeted command and confirm the test picker covers them. Use isolated test state.

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| H1 | Recover delivery after a lost acknowledgement or interrupted paste | Confirmed delivery is enough for the first release. | planning | Preserve machine-side dispatch claims, composer evidence, early card or disposition staging, and exact acceptance after crash. Pre-Two-part Spec at `118f58aa1`, One delivery and restart path; Review Rounds 1–12. |
| H2 | Resume saved starts interrupted before first delivery | An ordinary restart can resume a confirmed input. | planning | Unresolved first and replacement launches, same-attempt retries, and archive fencing. Preserve pending first inputs and notices across hub and machine restarts. Pre-Two-part Spec at `118f58aa1`, One delivery and restart path; Review Rounds 12–15. |
| H3 | Recover linked child and peer questions and answers | Chat and consent cover the first-release workflow. | planning | Durable transfers across two thread saves, held and uncertain answers, private publication, and delivery to a replaced lead. Pre-Two-part Spec at `118f58aa1`, Child and peer answers; Review Rounds 2–11. |
| H4 | Recover command and sudo decisions after interrupted cancellation | Existing command and sudo controls still handle normal use. | review-round-27 | Preserve lead retraction versus user Decline across lost responses, retry the exact pending cancellation, and keep existing privilege boundaries. Pre-Two-part Spec at `118f58aa1`, Links, evidence, and public replies; Review Rounds 25–27. |
| H5 | Reconcile export when delivery or a continuation is uncertain | Normal export uses the existing safety checks. | review-round-27 | Detached-input withdrawal, claim fencing, export eligibility for pending limit work, legacy continuation privacy, and recovery at service interruption. Coordinate the limit paths with **Recover interrupted usage-limit account switches**. Pre-Two-part Spec at `118f58aa1`, Export and withdrawal; Review Rounds 25–27. |
| H6 | Recover recorded workflow entry and follow-up creation after a partial save | Known effects can be verified through the current workflow. | review-round-27 | Reconcile consent with partial fixes, unknown effects, lost parent card saves and updates to existing stubs. Preserve evidence and avoid duplicate actions. Coordinate build and PR steps with **Resume build and PR handoffs**. Pre-Two-part Spec at `118f58aa1`, One record for each piece of work; Review Rounds 25–27. |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | An Antigravity submit check that sees unrelated activity leaves the exact input unconfirmed. The receiving lead can activate that input with its own trusted proof and post its linked consent card during the same turn. | 30 |
| C2 | Regular chat can support a reply or investigation and ask for confirmation. Targetless, referential, distinct, legacy and already-queued chat cannot start a fix, plan or follow-up. Check Leave it and restart, two offers, exact positive button and card-box outcomes, and a merged-PR follow-up rejected before any child exists until its exact approval. | user, F46 |
| C3 | Restart shows an already settled saved idea as history and gives any queued correction priority over resuming unfinished work. | 30 |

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

### Round 25 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 24:** Narrow the first release to chat, consent and ordinary lead restarts.
Keep read-only PR checks and consent, and hand authorized build or PR actions to the existing
workflow. Move automatic build and PR handoffs and account-limit continuity to their follow-ups.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | blocking | Pausing tracked work until explicit user input interrupts the existing switch and refill behavior (`viewer/app/sessions.js:789,895,921,1279`). | upheld | Hand recovery of the exact interrupted work to the existing account-limit workflow. |
| Mechanics | major | A prepared handoff can retire consent before the workflow begins (`protocol/app/lead.md:602–614,818`). | upheld | Keep consent outstanding until durable entry evidence exists. |
| Mechanics | major | Workflow questions can be mistaken for tracked dialogue (`protocol/app/lead.md:621–624,975–982`). | upheld | Classify by trusted producer and an explicit validated dialogue receipt. |
| Mechanics | major | An accepted limit end can keep withdrawal export blocked forever (`viewer/app/sessions.js:869–895`). | upheld | Accept the exact limit end once any existing continuation is safe. |
| Mechanics | major | A retracted linked request can leave its wait open (`viewer/app/cards.js:247–266`). | upheld | Save exact wait release or replacement with the retraction. |
| Mechanics | minor | A saved target addition can replay after a lost parent save (`viewer/app/cards.js:343–355`). | upheld | Deduplicate existing-stub updates with the saved decision identity. |
| Mechanics | minor | Targeted checks omit terminal command and sudo fixtures (`CONTRIBUTING.md:79–82`). | upheld | Add both existing suites. |

### Round 26 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 25:** Keep existing limit continuations available, preserve consent
until workflow entry is confirmed, and make linked retraction, export and stub updates
recoverable without repeating a decision.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A normal limit continuation can pick up withdrawn or private work without the binding (`viewer/app/sessions.js:789,889–895,918–923,1273–1279`). | upheld | Bind existing enqueue sites to exact interrupted input claims and apply consent and visibility before use. |
| Mechanics | major | Export can freeze before a pending switch or refill produces its continuation (`viewer/app/handoff.js:129–138,202–222`). | upheld | Include that pending producer in both export checks. |
| Mechanics | major | An accepted mode question or permit can begin the existing workflow before the first edit (`protocol/app/lead.md:243–252,972–974,1194–1200`). | upheld | Use accepted linked workflow cards as entry evidence when the existing restart path owns them. |
| Mechanics | major | Sudo cancellation can succeed before the retraction save (`viewer/app/cards.js:247–266`, `machine/lib/sudo.js:77–109`). | upheld | Persist intent before canceling and reconcile the terminal result under that intent. |
| Mechanics | major | An addition can be applied before the destination opens, then replay as a refusal (`viewer/app/cards.js:343–355`). | upheld | Save source destination identity before append and reconcile the destination outcome first. |
| Mechanics | minor | Targeted checks omit browser controls for pending messages (`viewer/test/app-send-now.spec.js:79–84`, `viewer/test/app-take-back.spec.js:209–216`). | upheld | Run those specs and cover detached withdrawal from the thread page. |

### Round 27 — 2026-12-05

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 26:** Bind existing limit continuations to interrupted work and count their
pending producers for export. Use accepted workflow cards as entry evidence. Record the intent
before sudo cancellation or an existing-stub addition, and test detached withdrawal in the browser.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A pending switch can lose its hub dispatch callback and hold export indefinitely (`viewer/app/sessions.js:985–994`). | upheld | Require a live producer or possible dispatch before holding export for that switch. |
| Mechanics | major | A continuation queued before upgrade can bypass visibility binding (`connectors/hub-common.js:103–106,139–143`). | upheld | Check legacy delivery and first render using trusted evidence and the same privacy rule. |
| Mechanics | major | User Decline can win before a retraction takes ownership in the hub (`viewer/app/threads.js:571–589`). | upheld | Save the first cancellation intent for both producers and reconcile that exact action. |
| Mechanics | major | A saved sudo intent can be left without a cancellation dispatch (`machine/lib/sudo.js:77–109`). | upheld | Retry cancellation for the saved request while it is still waiting. |
| Mechanics | major | A partial small fix can retire consent before any existing restart path can recover it (`protocol/app/lead.md:203–223,918–936`). | upheld | Preserve the partial work and consent until a recoverable owner exists. |
| Mechanics | minor | Targeted commands omit machine sudo recovery and stub editing (`CONTRIBUTING.md:79–82`). | upheld | Add the existing suites. |

### Round 28 — 2026-12-06

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 27:** Switch to Two-part. Review normal confirmed chat, explicit
consent, Send now and verifiable ordinary restart. Move interrupted delivery, launch,
external outcomes and export recovery to Deferred. Keep existing build, PR and account
workflows at the release boundary.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | An inconclusive connector check can return submit success (`machine/service.js:1758–1771`). | upheld | Require positive evidence for the exact eligible input. |
| Mechanics | major | The card box closes before regular chat resolve can apply (`viewer/app/threads.js:791–799,820–837`). | upheld | Bind and classify the saved card-box answer independently. |
| Mechanics | major | Actionable restart context can run before a queued correction (`viewer/app/threads.js:363–386`). | upheld | Handle queued user input first. |
| Mechanics | major | A pre-existing PR can look like entry into a new fix (`protocol/app/lead.md:602–614,918–929`). | upheld | Judge entry relative to the saved starting state. |
| Mechanics | major | A shared turn can leave read-only follow-through without an attribution path (`connectors/codex/hub.js:48–56`). | upheld | Use a separate attributable attempt for a clear read-only next step. |
| Mechanics | major | A normal limit continuation can reveal private output (`connectors/hub-common.js:103–106,139–143`). | upheld | Preserve interrupted-input visibility through the continuation. |
| Mechanics | minor | The guide index and selected machine check are missing (`CONTRIBUTING.md:43,79–82`, `test-support/test-map.json:143–148`). | upheld | Restore the guide index and machine name-guard check. |

### Round 29 — 2026-12-06

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (Gemini, gemini-4-neon). Cross-family: no.

**Changed since Round 28:** Require positive submit evidence, cover both typed consent
routes, prioritize queued corrections on restart, verify workflow entry against the
starting state, and preserve attribution on Send now and normal limit continuations.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | Connectors without submit checks cannot establish delivery for a linked operation before turn end (`machine/service.js:1740–1746,2182`). | upheld | Verify exact receipt proof from the authenticated receiving lead. |
| Mechanics | major | A correction can arrive during startup after restart context was generated (`viewer/app/threads.js:381–386`, `viewer/app/sessions.js:683–700`). | upheld | Keep the context informational and give user input priority at recovery dispatch. |

### Round 30 — 2026-12-06

**Input:** `a98e525ec`. **Outcome:** unclean. The three upheld findings were resolved in `ffbd3bb21`; the revised behavior is carried into Check Once Built (C1–C3).

**Lanes:** Intent (Gemini, gemini-4-neon) and mechanics (GPT, gpt-6.2-sol). Cross-family: yes.

**Changed since Round 29:** Allow an authenticated receipt acknowledgement during the original turn
and make restart context informational so queued corrections take priority before dispatch.

Intent review reported no findings.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | major | A connector can accept a submit without evidence of its exact text (`connectors/agy/machine.js:189–215`). | upheld | Allow the receiving lead's proof whenever exact connector evidence is missing. |
| Mechanics | major | A regular-chat answer can lose a race with Leave it (`viewer/app/threads.js:791–794,820–837`, `viewer/app/cards.js:238–244`). | upheld | Require an accepted linked resolve before acting on typed consent. |
| Mechanics | major | Restart can repeat a settled saved idea from its summary (`viewer/app/threads.js:316–324`, `protocol/app/lead.md:1112–1119`). | upheld | Make tracked first-message state authoritative and keep the summary as history. |

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|
| Recover missed Codex turn ends | Merged upstream. Follow-through consumes the existing accepted boundary. | PR #335 (`3723db81a`); structured Stop hook in PR #342 (`b5a18f17a`). The build branch predates both, so check the current hooks and queue paths against main before implementation. | Confirmed on main |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Exact machine submit evidence | machine/service.js, machine submit tests, connector machine halves and contract docs | Standard / claude / claude-sonnet-5-5 | wc-bb4dfa1a4674-worker-4 | machine service, name guard, Antigravity and structured Stop suites | done |
| T2 | tricky: Persist confirmed work, integrate accepted boundaries and schedule guarded continuations | viewer/app/sessions.js, follow-through.js, thread-work.js, handoff busy guard, fake-machine submit fixture and related exact-text assertions | Standard / claude / claude-sonnet-5-5 | wc-bb4dfa1a4674-worker | app-hub, app-quiet, app-handoff, app-switch, dedicated core fixtures | done |
| T3 | tricky: Preserve public transcript and export visibility | connector hub halves, viewer/app/chat.js, public view and export projections excluding handoff busy guard, dedicated publication tests | Standard / claude / claude-sonnet-5-5 | wc-bb4dfa1a4674-worker-3 | app-chat, app-handoff, dedicated publication fixtures | done |
| T4 | tricky: Consent and ordinary restart, card and lead contract | viewer/app/cards.js, card.js, threads.js, follow-through-consent.js, protocol/app, guide and dedicated consent/restart fixtures | Standard / claude / claude-sonnet-5-5 | wc-bb4dfa1a4674-worker-2 | app-hub, app-handoff-restart, protocol-rules, dedicated consent/restart fixtures | done |
| T5 | Integrate the lanes and verify private projections and the carried checks | Compact polling projection, worker interface integration, guide citations and integrated validation | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | Spec targeted commands, C1–C3, test picker | done |
| R1 | tricky: Preserve restart authority and settle outgoing replies | threads restart, record transfer and evidence, restart rule and fixtures | Standard / claude / claude-sonnet-5-5 | wc-bb4dfa1a4674-worker-5 | restart, handoff restart and consent suites | done |
| R2 | tricky: Fence typed consent and bind workflow entry evidence | cards and consent, enqueue and reserve candidate link, card and consent protocol and fixtures | Standard / claude / claude-sonnet-5-5 | wc-bb4dfa1a4674-worker-6 | consent, hub and protocol suites | done |
| R3 | tricky: Hide private context and activity from all projections | public session steps and projections, step classification and fixtures | Standard / claude / claude-sonnet-5-5 | wc-bb4dfa1a4674-worker-7 | publication, chat, polling, agents, handoff and machine classifier suites | done |
| R4 | Correct quota expiry and the upstream boundary test | quota expiry, record wake, structured Stop and switch fixtures | Standard / claude / claude-sonnet-5-5 | wc-bb4dfa1a4674-worker-8 | structured Stop, missed turn end, switch and follow-through suites | done |
| R5 | tricky: Bind referential consent and decision-specific PR evidence | consent and workflow evidence, associated fixtures | Standard / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-10 | consent, hub and protocol suites | done |
| R6 | tricky: Reconcile an outgoing answer before live replacement context | live restart, restart context and evidence fixtures | Standard / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-11 | live restart, handoff restart and follow-through restart suites | done |
| R7 | Hide activity for ambiguous Send now output | delivery visibility and publication fixtures | Standard / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-12 | publication, core, agents, switch and polling suites | done |
| U1 | Verify machine receipt compatibility with #344 | legacy machine submit evidence, Antigravity connector and transport tests | Standard / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-13 | legacy exact proof and durable machine transport fixtures | done |
| U2 | tricky: Connect follow-through to durable lead delivery | hub receipt acceptance, dispatch and accepted turn boundaries | Standard xhigh / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-16 | enrolled and legacy delivery, Send now, queue and Codex fixtures | done |
| U3 | tricky: Preserve restart behavior and public privacy with durable receipts | restart, chat and public projections | Standard xhigh / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-16 | restart, receipt attribution, polling, chat and export fixtures | done |

| R8 | Bind consent by reply shape and require decision-specific plan entry evidence | consent and workflow detection, dedicated fixtures | Standard xhigh / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-19 | consent, hub and protocol regression suites | done |
| R9 | Keep enrolled private refill activity private while the receipt is pending | step visibility and publication fixtures | Standard / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-18 | publication, quota, Agents, polling, Stop and durable delivery tests | done |
| R10 | tricky: Enforce consent on the exact card | viewer consent, resolve, receipt metadata and related fixtures | Standard xhigh / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-21 | expanded C2, card/hub/protocol tests | done |
| R11 | Update the approved consent and public guidance | lead and card protocol, guide, plan and integration verification | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | rendered lead role, guide references, Spec and full verification | done |

| R12 | tricky: Require exact card confirmation before an ordinary workflow action | ordinary lead authority gates, trusted instructions and C2 fixtures | Standard / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-22 | workflow, hub, transport, restart and consent suites | done |
| R13 | Update release scope, card contract and guide for Confirm chat changes | IDEA, PLAN, protocol and guide, integrated verification | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | rendered role, guide references, Spec and full verification | done |

| R14 | tricky: Apply exact-card approval to ordinary after-Done follow-ups | stub persistence and completion evidence, dedicated fixtures | Standard / gpt / gpt-6.1-terra | wc-bb4dfa1a4674-worker-23 | HTTP after-Done refusal and approved paths, Deferred/package compatibility | done |
| R15 | Align after-Done guidance and final verification | lead/card protocol, guide, composition and verification | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | rendered role, guide references and Spec validation | done |
| R16 | tricky: Preserve existing approved after-Done handoffs and exact completion evidence | cold slug, Done row, completion evidence and HTTP tests | Standard / GPT / gpt-6.1-terra | wc-bb4dfa1a4674-worker-24 | follow-through, hub, restart, package and protocol fixture gates | done |
| R17 | Align the role and guide with changed after-Done actions | role, card contract, guide and validation | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | machine-composed role, guide references and targeted checks | done |
| R18 | tricky: Gate pre-Done chat handoffs and preserve legacy Done-row replay | stub effects, add-to and legacy child identity | Standard xhigh / GPT / gpt-6.1-terra | wc-bb4dfa1a4674-worker-28 | pre-Done refusal or exact action, authorized build, legacy migration and viewer suites | done |
| R19 | tricky: Preserve exact current Check presses | check press tracking, consent evidence and stale checks | Standard xhigh / GPT / gpt-6.1-terra | wc-bb4dfa1a4674-worker-27 | merged and open PR, separate follow-up approval and stale check HTTP fixtures | done |
| R20 | Align composed role and saved-idea validation | lead/card contracts, guide, restart fixture and integration | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | saved-idea, role and integrated gate | done |
| R21 | tricky: Keep exact review split and replacement approvals usable | review question provenance and one linked stub | Standard xhigh / GPT / gpt-6.1-terra | wc-bb4dfa1a4674-worker-33 | real press, exact scope, restart, replay and refusal | done |
| R22 | tricky: Preserve same-head Check and first Done-row approval | full canonical Check evidence and genuine legacy press scope | Standard xhigh / GPT / gpt-6.1-terra | wc-bb4dfa1a4674-worker-34 | real HTTP cosmetic Done, stale effect, legacy replay and fresh row | done |
| R23 | tricky: Relay exact build-result identity privately | result delivery, restart and projections | Standard xhigh / GPT / gpt-6.1-terra | wc-bb4dfa1a4674-worker-32 | real notification, replacement and full/compact privacy | done |
| R24 | Align composed approvals and verify the repaired release | role, guide and integration | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | source audit, machine role and integrated gates | done |
| R25 | tricky: Accept exact affirmative typed review answers | trusted notification and bound scope, receipt and real HTTP checks | Standard xhigh / GPT / gpt-6.1-terra | wc-bb4dfa1a4674-worker-37 | affirmative, conditional, declines, wrong receipt, restart and replay | done |
| R26 | Use canonical Check equivalence in the browser | viewer card projection and real browser interaction | Standard / GPT / gpt-6.1-terra | wc-bb4dfa1a4674-worker-36 | equivalent reorder visible and stale actual change refused | done |
| R27 | Reject unlinked structured proposals and align the contract | proposal gate, composed role and integration | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | altered input repro, targeted and verifier gates | done |
| R28 | Align the existing all-cards browser fixture with the approved stub gate | fixture setup only | Sub-lead / GPT / gpt-6.2-sol | wc-bb4dfa1a4674-sub-lead | four browser and viewport combinations with original assertions | done |

## Log

- Independent verification and all nine repository suites passed on `6e38887da10e2a0d3d386291ea64ac1369ebd11b`, including C1–C3. Antigravity was checked with controlled connector and transcript fixtures. The completion report records the results.

- 2026-12-07 — R28 accepted. The full run on `b5fbf8f57` passed eight suites and found one browser fixture regression across four variants. The unchanged comparison fixture and the repaired fixture each passed all four combinations. The fixture now creates the planned stub before Done and keeps every render and press assertion. The focused retry is named in REMEDIATION-11.md.
- 2026-12-07 — R25 accepted after sub-lead integration (band: self). Six focused and 420 combined tests passed. The retry submitted a real accepted turn end, and the starter corrected the fixture to assert its HTTP 202 response. A replacement keeps the exact typed decision and needs the fresh receipt before it creates one child.
- 2026-12-07 — Choice: R25, persist the typed notification with card acceptance and classify once under the usual receipt rules. Bind both `review_approval` and `decision` to the exact saved child.
- 2026-12-07 — R27 accepted. The 25-test proposal and continuity gate refuses altered unlinked stubs and additions before a choice and after decline. The actual machine-composed instructions include all five visible fields and the exact receipt for a typed answer.
- 2026-12-07 — R26 accepted (band: scout). Re-ran the real Chromium case and all 67 Node tests. Both Check actions stay visible across equivalent reordered PRs, and a changed completion removes them and rejects a stale press.
- 2026-12-07 — Choice: R26, compatibility: use the hub's canonical comparison when the projection is present and preserve the older head-only display fallback when it is absent. The hub remains authoritative for presses.
- 2026-12-07 — R25 carried forward `55d636cb7` without acceptance after its restart receipt fixture failed twice. The Standard xhigh retry replaces repeated synthetic end events with one actual accepted boundary and the existing quiet wait.

- 2026-12-07 — Attempt 10 confirmed the previous repairs. The lead approved an unlinked standalone proposal guard, canonical current Check display, and exact affirmative text-box classification for the saved review child. The three independent findings are in REMEDIATION-10.md.

- 2026-12-07 — R21 accepted (band: self). The combined 567-test gate passed with exact split, replacement and proposal choices, replacement lead, known old-schema scope, ambiguous legacy refusal, replay and public scope projection.
- 2026-12-07 — Choice: R21, exact scope: share one card binding across review and standalone proposals. Display and compare the entire child scope, keep internal approval state private, and preserve the original accepted choice while surfacing absent legacy details.
- 2026-12-07 — R22 accepted (band: self). The 363-test combined gate passed and includes the nine focused cases for cosmetic Done, actual stale completion and fresh or legacy Done rows on the real routes.
- 2026-12-07 — Choice: R22, identity: compare the entire canonical PR/head set and only consult ambiguous older child summaries with actual evidence of an earlier row press.
- 2026-12-07 — R24 accepted. The source audit updated the documented stub producers, confirmed the known workflow approvals and ordinary chat gate, and reran the composed role. An open sibling PR does not block the independent missed-merge child for another repository.

- 2026-12-07 — R23 accepted after sub-lead integration (band: self). The 328-test public, hub and delivery gate and 17 machine step checks passed. The live private notification and a replacement each carry the saved verified result ID, which is used to create the actual authorized build handoff.
- 2026-12-07 — Choice: R23, visibility: retain the original summary and regular card data, omit the internal locator from both text projections and recognize it prior to step-label truncation. Results without verified commit evidence keep the old notification. Replacement reads the existing trusted saved sub-lead result.

- 2026-12-07 — R22 initial worker stopped after the multi-repo fixture failed in its Done mock admission. The Standard xhigh retry carries the canonical and legacy changes from `ce4e489e9` and tests the exact HTTP boundaries with valid snapshots.

- 2026-12-07 — R21 first attempt carried forward exact review question metadata from `e93948ca5` without acceptance. The lead clarified how to recover genuinely exact older approvals and preserve ambiguous ones. The Standard xhigh retry covers legacy, proposal and replacement.

- 2026-12-07 — R23 first attempt reached the real linked handoff but stopped after two failed fixture runs. The Standard xhigh retry uses the comparison behavior for public card objects and tests each private projection.

- 2026-12-07 — Attempt 9 confirmed pre-Done and after-Done F46, the complete build commit range and C1–C3. The lead authorized preserving exact split and replacement choices, separating protocol proposals, using canonical Check freshness, scoping legacy Done-row evidence, and relaying private build-result identity. Evidence and limits are in REMEDIATION-9.md.

- 2026-12-07 — R18 accepted after integrated review (band: self). The final 527-test gate covers pre-Done and after-Done F46, independent build handoff after status chat, multiple ordered missed commits per repository, durable approval history and legacy Done-row replay across migration.
- 2026-12-07 — Choice: R18, build provenance: bind the explicit handoff to the accepted Start building and exact corresponding sub-lead result. A local read-only comparison of the verified build with the merged thread PR and base supplies the complete dependency-first non-merge range. Missing proof keeps the work available for a separately approved follow-up.
- 2026-12-07 — Choice: R18, migration: record the private approval timestamp in the accepted State save for current inputs, with exact delivered approval evidence for older inputs. Recognize older child summaries and retain distinct Done rows even when their wording overlaps.
- 2026-12-07 — R20 accepted. The upstream saved-idea fixture retains the exact possibly delivered idea without replay, and machine role composition checks the exact Check and build handoff rules. The affected guide references were updated.

- 2026-12-07 — R19 accepted (band: self). The GPT Standard xhigh retry passed 516 tests independently. Real HTTP covers the open PR's linked newer Done, a merged PR's new consent, one child, and older Check authority refused at offer, working and card acceptance.
- 2026-12-07 — Choice: R19, routing: preserve the original accepted Check notification and its Done identity through consent, and compare each PR with its saved head. The in-place workflow requires the exact decision-linked newer Done as completion evidence.
- 2026-12-07 — Choice: R19, validation: recover valid persisted cards in the isolated hub, then use the actual HTTP Check and consent presses and normal Done validation. Verify independent repo heads, wrong or stale effect and Leave it.

- 2026-12-07 — R18 carried forward `257487caf` and its exact legacy and pending chat checks. The lead confirmed an intervening unrelated question must preserve the independently approved build handoff. The GPT Standard xhigh retry binds that handoff to its actual saved build evidence. Acceptance will cover both paths in the same thread state.

- 2026-12-07 — R19 GPT Standard worker stopped at its gate limit after a fake OPEN PR failed its initial Done fixture. Its partial `d452f8b75` is carried forward without acceptance. The Standard xhigh retry must complete linked Done, per-PR heads, stale linked effect validation and real HTTP coverage.

- 2026-12-07 — Attempt 8 verified the latest after-Done repairs and reported pre-Done chat effects, replay of an old Done-row child, merged-PR Check press compatibility, the Done-row overlap instruction and the old saved-idea restart assertion. The lead confirmed exact approved behavior for each in REMEDIATION-8.md.

- 2026-12-07 — R16 accepted (band: self). The 436-test worker gate passed independently. The integrated HTTP tests cover older visible Done rows, one child across replacement, legacy replay, unlinked plan completion, cold and cached Deferred and the actions for a missed merge.
- 2026-12-07 — Choice: R16, exact input: add private optional `done_row: {card, text}` to identify an accepted press. Use the saved card and row as authority, with one use per pair. Legacy code without the field works only for a uniquely identifiable saved press and an exact matching title. Identical row text in the same card uses the same approval.
- 2026-12-07 — Choice: R16, compatibility: check discoverable Deferred plans without persisting the cold slug; use the existing exact legacy Done answer if its matching child has yet to be created. The private row state stays outside public views and compact State reads.
- 2026-12-07 — Choice: R16, validation: isolate real HTTP, fake PR state, and a real temporary checkout for committed-plan discovery. The integration replaced the lead while a row press remained pending and checked stale lead, successful replacement and replay. Missed-merge tests preserved the selected commit.
- 2026-12-07 — R17 accepted. The current composed lead/card contract covers missed merge, design changes, late overlap, exact Done-row handoffs and plan completion. The guide describes the existing button and new follow-up approval, and affected Source references were remapped.

- 2026-12-07 — Attempt 7 passed the ordinary after-Done F46 repro and Spec tests. Independent checks found blocked Done-row and cold-slug Deferred paths, unlinked approval evidence, and role instructions that disagreed with the approved action. The lead confirmed the compatibility and documentation repairs in REMEDIATION-7.md.

- 2026-12-07 — R15 accepted. The machine-composed Step 9 asks for the exact accepted action after the PR state check. The integration remapped the active guide citations and passed the focused after-Done paths, including a schema-valid adds-to attempt, legacy Deferred data and package compatibility.
- 2026-12-07 — R14 amendment independently passed 433 tests. The reconciliation retains the integrated guard's saved branch and row checks, the worker's package fixture and amended report, and the strengthened real HTTP child-count and adds-to assertions.

- 2026-12-07 — R14 accepted (band: self). Re-ran the 431-test worker gate. The HTTP fixture exercises the prior merged-PR thread, refuses an unapproved stub or addition and accepts exactly one linked child.
- 2026-12-07 — Choice: R14, Deferred authority: use the most recent locked nonempty two-part list before the current Done and bind the handoff to the canonical plan, branch and row text. The integration recognizes existing canonical children from older completions and uses the release's ordinary-lead eligibility rule.
- 2026-12-07 — Choice: R14, completion evidence: exclude unlinked stub, Done and offer cards and cards claimed by another workflow. Preserve genuine read-only check cards and ordinary approvals.
- 2026-12-07 — Choice: R14, validation: isolate GitHub as a merged PR with a local fixture. Exercise child creation, a valid adds-to input and its content, decision evidence, imported Done, legacy canonical stubs and the direct system path. Run the existing package suite for package-owned creation.

- 2026-12-07 — The lead authorized finishing the ordinary after-Done follow-up path under F46. Attempt 6 demonstrated that the tracked workflow gate held but an unlinked stub could still create a child and serve as completion evidence.

- 2026-12-07 — R12 accepted (band: self). The independent final gate passed 364 tests. Both exact verifier probes passed, with all four regular-chat statements refused before a workflow was recorded, including after Leave it and replacement.
- 2026-12-07 — Choice: R12, workflow authority: share one exact affirmative card-and-action check across entry, linked cards and workflow-backed completion. Preserve the existing receipt checks for confirmed, pending and transferred records. Use offer association only for guidance.
- 2026-12-07 — Choice: R12, validation: use the actual accepted card path for workflow-evidence fixtures, include distinct direct requests receiving confirmation, and cover older workflow records with absent or mismatched consent.
- 2026-12-07 — R13 accepted. F46, revised C2, IDEA.md, protocol, guide and machine-rendered role describe the same workflow approval requirement.

- 2026-12-07 — Collin chose Confirm chat changes on `b1626e5b-0d50-4a76-a3cd-96827a1a28aa`. F46 makes exact card approval mandatory for fixes, plans and follow-ups. Attempt 5 reproduced C2 through additional polite and referential chat after the earlier probes passed.

- 2026-12-07 — R10 accepted (band: self). All 361 consent, restart, hub and protocol checks passed independently, with expanded C2 covering multi-offer and closed/restart cases. The integration then passed 95 consent and protocol checks with strict card and notification provenance and narrower explanatory references that leave independent card design requests actionable.
- 2026-12-07 — Choice: R10, reply association: retain offer candidates across closure and restart, honor exact IDs and ask when descriptions could refer to several cards. Associate referential questions without creating approval. Treat grammatical references separately from incidental nouns and pronouns.
- 2026-12-07 — Choice: R10, compatibility: retain old saved regular-chat approvals as non-authorizing provenance. Keep existing ordinary resolve and exact affirmative press or classified box answer paths.
- 2026-12-07 — Choice: R10, test coverage: inspect the trusted instructions and full public chat for candidate metadata, directly exercise exact button and box outcomes, and use HTTP replacement for a closed offer.
- 2026-12-07 — R11 accepted. F45, IDEA.md, C2, the machine-composed lead role, card contract and indexed guide agree on card-only approval. Independent verification and the full run cover the released behavior.

- 2026-12-07 — R10 retry on GPT Standard xhigh. The first candidate still had one obsolete assertion after its two gate attempts, and the expanded ordinary restart check was incomplete. The retry preserves the valid card-only changes and completes the consent reachability and exact guidance checks.

- 2026-12-07 — Collin chose Approve on the card on `c131a234-581a-48bc-9afc-d2ab5ab86730`. F45 replaces regular-chat approval. Attempt 4 passed the previous exact cases and found a new targetless bypass and wrong-card association with multiple open offers.

- 2026-12-07 — R8 accepted (band: scout). All 258 consent, hub and protocol tests passed independently, including both precise verify-3 reproductions and the targetless-reply probe.
- 2026-12-07 — Choice: R8, reply shape: associate exact option labels, affirmative and explicit references, and objectless action replies with the original offer. Distinct direct requests no longer depend on incidental word overlap.
- 2026-12-07 — Choice: R8, plan evidence: capture a previously unattributed new slug alongside a linked plan card, and let an exact linked card settle independently when another decision already owns the visible slug.
- 2026-12-07 — Choice: R8, regression fixtures: simulate plan discovery with controlled thread state, exercise the other decision's card before completing with the exact linked card, and check both direct workflow entry and resolve after Leave it wins.

- 2026-12-07 — R8 retry on GPT Standard xhigh. The first candidate passed 257 tests and the exact verifier reproductions, but the scout and targeted probe found a targetless imperative missed by consent and an exact linked plan card rejected because another record owned the ambient slug. Retired the first session and narrowed the retry brief to these cases.

- 2026-12-07 — R9 accepted (band: scout). All 143 publication, quota, Agents, polling, structured Stop and durable delivery tests passed independently. The full, compact, Agents and chat fixtures show the private activity stays hidden before and after the exact pending receipt settles.
- 2026-12-07 — Choice: R9, test machine: opt into pending receipts specifically for Continue and exercise settlement after a public turn followed by a private app notice.

- 2026-12-07 — U2 and U3 accepted (band: self). Independent reruns passed 265 receipt, restart and follow-through tests, 414 adjacent viewer tests and 24 browser checks. The merged retry preserves upstream transport and separates trusted receipt data from public output.
- 2026-12-07 — Choice: U2, accepted boundary: keep the upstream completion-settlement result and pass a separate signal to follow-through only for an accepted boundary, including its terminal reason.
- 2026-12-07 — Choice: U2, dispatch: keep ambiguous attempted legacy continuations pinned until reconciled, withdraw definite no-effect continuations, and add an enrolled fixture for overlapping input.
- 2026-12-07 — Choice: U3, restart: keep import reservations with the original owner, refresh context after settlement, and assert that an ambiguous legacy first submit stays pinned pending its receipt.
- 2026-12-07 — Choice: U3, publication: carry pre-dispatch visibility into activity while a receipt is pending, and date settled private activity from dispatch so late activity retains its visibility.
- 2026-12-07 — Choice: U2 and U3, test transports: reuse the machine fake for enrolled Send now, update its turn identity on accepted submits, and use a 404 for intentionally unsupported legacy and quota fakes. Added direct receipt/interruption probes and real HTTP privacy cases.

- 2026-12-07 — U2 and U3 partial attempts stopped at their failed gates. A shared retry on GPT Standard xhigh owns both paths so receipt, restart and publication tests run against the same implementation. The partial commits remain available as `dc5f6a042` and `8e00e5a8b`.
- 2026-12-07 — Choice: U2, acceptance: return an explicit accepted completion boundary signal and hold attempted durable continuations for receipt reconciliation.
- 2026-12-07 — Choice: U2, validation: exercise lost-response reconciliation by restarting the isolated HTTP hub.
- 2026-12-07 — Choice: U3, publication: strip a trailer only when its hash is recorded, preserving a user-typed lookalike.
- 2026-12-07 — Choice: U3, restart: keep entries with unresolved reservations on their original lead during queue migration, while using the existing path for older unreserved entries.

- 2026-12-07 — U1 accepted (band: scout). All 248 requested machine and connector tests passed independently. The regression covers exact legacy evidence before enrollment and refusal of both new and repeated legacy IDs after enrollment.

- 2026-12-07 R5 accepted (band: self). All 253 consent, hub and protocol checks passed on rerun. Affirmative and referential replies bind to the open offer, and a head reserved by another decision cannot settle a second fix. Integration preserves distinct imperatives even when they share a generic action word.

- 2026-12-07 R7 accepted (band: scout). All 126 tests passed independently. Integration restored the special-thread trailer exclusion that the scout flagged. Both the scope fixture and the ambiguous-startup HTTP fixture passed.

- 2026-12-07 R6 accepted (band: self). All 53 restart fixtures passed independently. The live restart HTTP fixture captures the outgoing answer, replacement context and queued correction.

- 2026-12-07 Collin chose Use GPT for R5–R7 on card `8aa2dfd5-1fc2-4af9-90c7-f8ff5487600e`. Retired the held Claude R5 attempt before redispatch.

- 2026-12-07 R5 is held in Claude placement until 01:20 UTC. Asked the lead to choose between the original provider wait and a GPT repair lane.

- 2026-12-07 Verification 2 tested `1e01b3617` on GPT after the app routed the Claude request to GPT. All requested suites passed and the verifier reproduced four narrower gaps. The lead approved the second repair without deferral, including clarification for an ambiguous consent reply and decision-specific evidence for a shared PR head.

- 2026-12-07 R1 accepted (band: self): the three branch suites passed 39 checks. Integration keeps a reserved or unreserved first input behind startup corrections before dispatch. The release keeps uncertain saved ideas informational with a user decision path.
- 2026-12-07 R2 accepted (band: self): the consent, hub and protocol suites passed 251 checks in the worker overlay. Integrated C1–C3 and linked action checks passed. The existing restart fixture was corrected for the newly preserved unsent queue entry and passed on rerun.
- 2026-12-07 R3 accepted (band: self): 177 publication, adjacent and classifier checks passed in independent reruns. The integration also passed 201 adjacent cases after preserving special-thread delivery and comparing intended input separately in live-restart fixtures.
- 2026-12-07 — Choice: R1, outgoing replies: keep a claim tied to its original lead. When its transcript cannot establish the answer, show that uncertainty and withhold automatic replay.
- 2026-12-07 — Choice: R1, restart receipts: require a fresh continuation receipt after ownership transfers. An exhausted transferred record still needs new user authority for changes.
- 2026-12-07 — Choice: R1, input proof: file an unacknowledged input proven on the old transcript in sent history and remove it from the replacement queue. A previously checked pending input remains unconfirmed on restart.
- 2026-12-07 — Choice: R1, context: use separate informational state for possible first delivery and a tagged first message still in the queue.
- 2026-12-07 — Choice: R2, chat link: bind a generic affirmative or offered option label to the latest open consent card at queue insertion. A distinct request with its own subject stays actionable.
- 2026-12-07 — Choice: R2, card evidence: use `decision: {record, proof}` only on the applicable workflow card. Refuse stale proof and retain the link on the record. A linked follow-up cannot be posted twice.
- 2026-12-07 — Choice: R2, uncertain effects: show unlinked possible workflow cards in restart context for read-only inspection. A new plan slug or new PR head still provides non-card evidence. A replayed Done does not make a new link.
- 2026-12-07 — Choice: R3, restart projection: include only the marker and naming fields in public restart and import entries.
- 2026-12-07 — Choice: R3, activity: hide private lead activity at ingress, keep the most recent 20 private spans for late steps, and leave child session rules in place.
- 2026-12-07 — Choice: R3, machine classification: recognize bookkeeping before truncating and use a neutral label for mixed-version relays.
- 2026-12-07 — Choice: integration, queue tests: compare original text for live-restart delivery assertions. Keep the visibility-only Send now trailer on eligible ordinary threads.

- 2026-12-07 R4 accepted (band: scout): all 87 structured Stop, missed turn end, switch and follow-through cases passed on rerun. Gaps 9 and 10 close.
- 2026-12-07 — Choice: R4, quota expiry: wake older work on timer expiry, ready-switch release and an already lapsed hold at accepted turn end.
- 2026-12-07 — Choice: R4, boundary: an explicitly interrupted turn does not rearm on arrival.
- 2026-12-07 — Choice: R4, visibility fixture: test both private result and public user origins independently of the Continue payload.

- 2026-12-07 Verification 1 failed on `78715ff80`. The lead approved fixes for all ten gaps in REMEDIATION-1.md, with no new deferrals. An unconfirmed saved idea with possible delivery stays informational and has an explicit user decision path when read-only evidence cannot settle it.

- 2026-12-07 T5 integrated and checked C1–C3, bounded polling and public activity, same-input Codex transcript proof, machine relay acknowledgement and retained consent history. The five required targeted groups passed after correcting the new machine relay case's fake hub allowlist. The retention change passed 21 focused tests. Begin full verification.

- 2026-12-07 T2 and T4 accepted (band: self) on the integrated build. The five Spec command groups passed and the hub fixtures verified C1–C3. T5 added Codex rollout proof, synchronous disposition acknowledgement, and polling and activity projection checks.
- 2026-12-07 — Choice: T2, interruption: an interrupted turn exhausts its records' recovery budget so the existing resumption remains the only automated continuation.
- 2026-12-07 — Choice: T2, scheduling: continue the oldest due record, one per turn. All regular queued input takes priority. Dropping a continuation before its first dispatch preserves its budget.
- 2026-12-07 — Choice: T2, attribution: a public answer must match the same submission's attributed transcript. Read the transcript after quiet grace when submit itself could not prove delivery.
- 2026-12-07 — Choice: T2, upgrade and retention: keep existing uncertain retries unchanged and retain a tracked first message even when trimming settled records.
- 2026-12-07 — Choice: T2, visibility and integration: omit recovery prompts from sent history, keep unknown limit visibility private, and test against copies of the adjoining task commits.
- 2026-12-07 — Choice: T4, card format: use a hidden disposition and attach the offered action map to the request. Move consent authority from the original offered request to the input carrying the decision.
- 2026-12-07 — Choice: T4, typed outcome: a losing reply and an unlinked closure authorize no change. A withdrawn card ends its wait without creating consent.
- 2026-12-07 — Choice: T4, evidence: keep the first workflow starting state and require later evidence appropriate to the action, such as a new plan, stub or PR head. Recheck PR state under the thread lock.
- 2026-12-07 — Choice: T4, restart: treat tracked first-message text as history for user ideas and lead-created stubs.
- 2026-12-07 — Choice: T5, final integration: retain the canonical PR lookup, require a synchronous reply for disposition, and run evidence reads after existing holds and queue gates to avoid repeated State writes.

- 2026-12-07 — T3 accepted (band: self): its committed publication and handoff suites passed 122 checks. T5 filtered the compact projection and independently passed 49 publication and polling checks, including a regression that failed before that change.
- 2026-12-07 — Choice: T3, publication: record a hash before stripping a trusted trailer and retain those hashes so older private turns do not reopen.
- 2026-12-07 — Choice: T3, rendering: hide unregistered recovery prompts and follow-through tool steps. Treat unknown Send now and continuation visibility as private.
- 2026-12-07 — Choice: T3, private fields: align with the core queue and sent fields. Filter activity labels and derived polling data along with chat and export.
- 2026-12-07 — Choice: T5, compact polling: filter live sessions' queue entries and taken-back metadata with the existing projection helpers. Keep original user text.

- 2026-12-07 T3 reported a failing compact projection fixture after delivering the transcript and export code. T5 owns the compact projection and its regression check alongside the merged submit and consent contracts.

- 2026-12-07 — Choice: T2, test fixtures: retain full submitted text for receipt checks and adapt existing tests that compare original input text to account for the appended trailer.

- 2026-12-07 T1 accepted (band: scout): exact post-baseline Antigravity evidence on submit. The hardware-independent binding fixture hit an occupied ephemeral port once during the prescribed rerun and passed alone. Exact/unmatched and connector contract checks passed.
- 2026-12-07 — Choice: T1, managed submit: omit Codex evidence when its rollout match is unavailable at response time.
- 2026-12-07 — Choice: T1, Antigravity verification: read the bound transcript once at the existing delivery verdict and normalize only line endings and outer whitespace.
- 2026-12-07 — Choice: T1, evidence replay: require the same text digest for a duplicate and keep proof in memory. Restart-context duplicates omit it.
- 2026-12-07 — Choice: T1, simultaneous input: rely on the hub's unique trailer to distinguish tracked submissions even when original text is identical.

- 2026-12-07 Merged origin/main at `fe5973e8b` via the machine Git relay before dispatch. Both upstream Codex changes and the thread-work polling index are present.

- 2026-12-07 Capped review candidate `ffbd3bb21` (Spec), plus Check Once Built C1–C3. Scope is confirmed chat and consent decisions, including ordinary lead restart. Expect one guarded continuation after a confirmed turn ends early, the winning consent to govern changes, and answered or waiting work to stay quiet. The old review check-in `07d39414-914d-40ad-9c7e-5968f0410c1c` is superseded by the capped review decision.
- 2026-12-07 Move to build question `5b3e3978-a29e-49e3-9831-586d3a9e7736` issued for candidate `ffbd3bb21` and checks C1–C3.
- 2026-12-07 Approval candidate `b079419d3` contains the confirmed first-release scope and checks C1–C3. Ready passed on hearth. The hub and machine answered, the service matched the app version, and Codex login and preflight passed.
- 2026-12-07 Approval card `a48cbf23-60ce-4b08-8cec-83ea7a2c894f` issued for candidate `b079419d3` and checks C1–C3.
- 2026-12-07 Build accepted: approval a48cbf23-60ce-4b08-8cec-83ea7a2c894f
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
- 2026-12-05 Collin chose to ship chat and cards first. Review budget reset.
- 2026-12-06 Collin switched to Two-part and asked to review normal delivery first. Review budget reset.
