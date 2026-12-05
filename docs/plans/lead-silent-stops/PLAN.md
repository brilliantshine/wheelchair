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

## Spec

### Scope

Recover automatic turn ends only for a normal user chat message that the hub submits to its idle lead in an already-linked Claude or Codex session. Set eligibility when the thread-page composer submits ordinary chat to a project thread lead. Pass an explicit composer-origin field from that submit action and validate it at enqueue for an eligible non-special thread. The New thread form's attachment path calls the same messages route and must not supply the composer origin. Calls without that origin remain on the existing delivery path. Persist the mark with the queued entry and carry it on the hub-authenticated submit. Do not infer eligibility from the shared user-message source label or from text; new-thread inputs, assistant-originated inputs, and special threads do not receive the mark. Require an existing, bound transcript, demonstrated real-hook correlation for that provider session, and a pane showing an idle prompt before input. In particular, a Codex session whose notifications have no per-turn ID stays on normal handling until a real hook has demonstrated an ID shared by its rollout completion. Do not mix identity-less and identified events in a tracked generation; reestablish capability after connector, account, or session relaunch. Startup, Send now, browser-terminal input, system or agent-only messages, and other connectors retain their existing delivery paths. In particular, the existing Antigravity fallback and Kimi polling remain outside this change. The independent **Automatic lead follow-through** stub owns decisions after a turn whose end is already recognized. The previous broader hook proposal is preserved in the history through `cafc27765`.

### Recover one ordinary turn

1. Save the hub's submit ID before dispatch. On the machine, journal this eligible submission with the local generation, bound transcript file identity, pre-submit complete-row boundary, and dispatch intent before touching tmux. Store known acceptance with its generation before acknowledging it. The same ID can retry a reservation that never entered dispatch. Once dispatch may have reached tmux, reconcile from provider evidence and never paste the same input automatically again. Save Enter intent separately before sending that key. If a restart leaves a verified, unchanged machine-pasted draft with the exact original input, no matching provider acceptance and no Enter intent, finish the same operation by recording Enter intent and sending only Enter. A provable failure before tmux delivered Enter can return the same operation to the verified-draft phase and retry Enter only, after checking the unchanged input again. A missing response or unclassified error is not proof of failure. If Enter may already have been sent, require positive acceptance evidence or the idle retirement path. If the exact draft remains after an ambiguous Enter, expose that real delivery uncertainty in the existing message status and keep the text available to copy. When the machine can verify after the grace that its exact draft is still unsubmitted and unchanged, it may clear that draft with a connector-supported clearing action that leaves the terminal ready. Preserve the original text and delivery uncertainty in the chat bubble before letting later input through. If safe clearing cannot be established or the user edited the draft, leave it intact. The user can use the existing browser terminal to submit or clear it. While an unresolved draft may occupy a pane, both the hub and machine hold all app-driven pastes into that session, including Send now for a different queue item. Manual terminal input used to handle the draft remains available. Monitor for acceptance or a stable empty pane afterward and never repaste automatically. Do not modify user-edited or unverified drafts. Keep the original queued text associated with the same operation throughout.
2. Compare only complete records after the saved boundary. Require independent evidence of successful completion for the matching turn and a ready, empty pane through the existing recovery grace. Codex uses the matched start and completion identity shared by its bound rollout and real hook. Claude uses the main input UUID and a matching main-chain `turn_duration` plus completed normal assistant or tool activity. Capture Claude's main input UUID at its synchronous Stop and StopFailure boundaries. Preserve the original classification of matching failures and rate limits, including the account hold and switch paths. A matched real failure or limit ends that generation normally and cancels successful transcript recovery. Prefer confirmed evidence over ambiguous, partial, replaced, unrelated, interrupted, or failed records. An unbound session does not qualify.
3. For both providers, correlate a real hook with any pending or recovered completion before allocating a sequence or updating turn state. A hook without the needed identity uses the existing path only outside a claimed recovered turn. A tracked generation cannot be superseded by an older event. Assign bridge delivery IDs before the first HTTP request and reuse them for offline spooling. Journal the selected completion's sequence and generation by that ID before transcript preparation, and persist the prepared event before marking the turn inactive. Reuse the reservation and prepared record on restart. If a matching raw hook already occupies the spool, replace that entry in place. Replaying a recognized delivery ID cannot mutate the active generation, even if the original HTTP response was lost. Bound a Codex usage reading to the matched rollout interval and save it atomically with the cursor update so a preparation restart or older end cannot consume later usage.
4. Use the normal hub turn-end path once for the eligible generation. Confirm the generation before clearing its permission state, changing session state for a limit, or releasing its queue. If the completion reaches the hub before the submit acknowledgement, associate the accepted message with that already-completed generation instead of marking it busy again. Suppress the late real hook for a synthesized completion and resume queued delivery once. No review, verifier, or researcher report recovery is introduced here.
5. Before Send now or browser-terminal Enter or C-m can overlap an eligible ordinary turn, persist the suspension under the hub thread lock before the machine call and under the machine session lock before issuing input. Scope it to the outstanding ordinary generation, and use one operation ID shared by the saved hub suspension and machine dispatch. Keep it through an ambiguous response or restart until evidence resolves the overlap. If the machine has no dispatch intent for that ID, cancel it atomically under the session lock, persisting a terminal cancellation before restoring the ordinary candidate. Reject a later request that carries the canceled ID. If dispatch intent already exists, reconcile the existing operation without repeating it. Hold any completion that could release the queue until the suspension is reconciled. If the operation fails, only answers permission, or submits nothing, restore ordinary inference. If it steers the same provider turn, disable transcript inference for that turn and retain its identity for the matching real completion or failure. If it starts a different turn, retire the old candidate and retain its identity so a late real or inferred completion for it cannot change the newer turn. Do not let an uncorrelated completion mutate active state while overlap is unresolved. This safeguards ordinary recovery without adding automatic recovery to the excluded turn. Do not open a new candidate until an ordinary eligible send from a confirmed idle state. Before Send now can move or submit a queued message, reconcile any existing dispatch claim on that exact entry. An accepted or uncertain claim cannot cross into the excluded path as a fresh paste. Suppress Send now in the existing bubble while delivery is unresolved, and enforce the same rule on the server. A known unsent entry can use the normal Send now path after the original claim is safely released.
6. Reconcile uncertain eligible ordinary submits on the periodic tick even if normal delivery is held. Query by saved submit ID and match the input or result when there is positive evidence. A definitive rejection leaves the message safely retryable. If acceptance remains unknown and the pane is verifiably idle, empty, and unchanged through the grace period, retire the fence without resubmitting the original. Preserve its original text and status in the existing chat bubble after reload, with **may already be sent** and Copy. If delivery is confirmed later, update that same message. Allow later queued messages to move as soon as the recovered state permits. Keep the original session as the dispatch owner through lead replacement. Resolve against the original machine claim before moving an attempted entry. Migrate only entries never dispatched or definitively refused before acceptance, after canceling the original operation. Record accepted entries in history. For unresolved entries from an ended session, preserve their uncertain status and text while letting independently safe messages reach the replacement. Do not add attempted input to the replacement's queue as a new command.

Evidence: `connectors/claude/machine.js:70-74,90-93,104-114`, `connectors/codex/machine.js:140-157,190-196`, `connectors/codex/hub.js:48`, `machine/test/aside-probe.sh:91`, and [MAP.md](MAP.md).

### Validation

- `node --test machine/test/agy-submit-recovery.test.js machine/test/codex-submit-recovery.test.js machine/test/claude-submit-recovery.test.js machine/test/service.test.js machine/test/char-hook.test.js machine/test/name-guard.test.js`. The Codex and Claude fixtures are new. Cover ordinary recovery in both, generic Claude tool-only completion, ineligible partial or interrupted evidence, delayed hook and raw-spool dedupe, restart during completion preparation with Codex usage, and restart around input acknowledgement and between paste and Enter, a definite unsent Enter failure, and an ambiguous Enter with its original draft still visible, covering exact safe clearing and an edited draft left alone. Include exclusion of startup, Send now and terminal supersession, permission Enter that preserves an ordinary candidate, steering with its matching real completion, terminal Enter followed by a lost response and hub restart, hub restart before machine dispatch with delayed arrival of the canceled ID, Codex hooks lacking turn IDs on a compatibility session, and real Claude failure and rate-limit outcomes.
- `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js viewer/test/app-chat.test.js`. Assert the subsequent queued input is delivered once after a recovered end, both submit/event arrival orders converge, an invalidated real or synthesized end leaves the newer turn alone, a replacement lead never pastes an unresolved message owned by its predecessor, only normal composer input is eligible and New thread attachments remain excluded, Send now cannot repaste a queued input with unresolved ordinary acceptance or paste a different message into a pane with an unresolved draft, and uncertain input stays available after reload without triggering another send.
- `npm --prefix viewer run test:browser -- test/app-take-back.spec.js`. Extend the existing browser fixture to check that the old bubble retains text, **may already be sent**, and Copy after reload, and the next queued message can send.
- Document the scope in the machine and viewer APIs and in the thread guide and index. Use the existing chat treatment for an uncertain send.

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
