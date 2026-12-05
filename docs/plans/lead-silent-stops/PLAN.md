---
slug: lead-silent-stops
status: ready-for-review
created: 2026-12-05
---

# Keep leads moving when work is still waiting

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

## Spec

### Follow-through in the normal lead workflow

- Make the lead role instructions explicit. A direct action request, a go-ahead in context, or a correction to active work means take the next in-scope step. When the user reports a concrete problem with an obvious read-only check, do that check and report evidence. A completed answer, a clear request to stop or pause, and a genuine decision, permission, or dependency can end the turn. A suggested next step or interim status leaves work open if the lead can take the next step under existing authorization. Investigation alone authorizes no repository edits or side effects. Include that current policy before each eligible user input is submitted to the lead, including a session already running when the feature was installed. Use the same trusted, hidden instruction trailer as the receipt. Work already delivered before the upgrade is outside this input contract.
- When a report-only read-only investigation identifies a plausible fix, report the evidence and ask through an existing question card. Give it an affirmative choice matching the next action, **Fix it** for a small fix, **Plan the fix** for a new feature-sized change, or **Open a follow-up** if the thread's PR state requires a stub. Offer **Leave it** as the other choice. A clear yes to that action, by button or explicit words, follows the relevant small-fix, planning, or after-done path. The question is the planning opt-in for this route, so asking a follow-up question never starts planning and declining or leaving the card open authorizes no edits. If the user asks a question in the card's text box, answer and reissue the consent question when it remains applicable, because that submission answers the original card. After done, read current PR state and apply step 9, including its multi-repo rules. Offer an in-place fix for eligible open PRs and a stub for merged or closed PRs as prescribed there. Recheck PR state after approval. If the correct route would change the action described on the accepted card, stop and ask again with the newly applicable choice. In-place fix consent never creates a follow-up by itself. If no plausible fix is available, report what was checked and what remains unknown. A suggestion in prose leaves the investigation open when the consent card is owed.
- Track an obligation on acknowledged delivery to a normal thread lead for user chat, the first user-authored message in a saved New thread idea, actionable card answers, accepted Start building, and expected child results. Tag the saved user idea in openStub and use trusted enqueue metadata for it, workflow actions, and result delivery. A parent-provided stub summary, restart or import context, and role-only startup do not by themselves create a user-chat receipt. Exclude special, package coordinator, archived, and handed-off threads, role-only startup, passive app notices, and technical retry messages. Scope the task to the received instruction and existing approvals. Ordinary chat has no new control or visible marker.
- Give each ordinary chat input, saved user idea, actionable answer to a question, offer, or needs card, a **Fix it now** press on a current broken check card, and child report outside the structured cases below an opaque receipt ID derived from the queued message ID. Add it and short completion instructions to the text submitted to the agent, outside user-authored text. Preserve the original user message in hub history, public chat, and exports. Remove the app-added trailer before rendering transcript-derived human bubbles, using the saved input and exact generated trailer to avoid stripping user-authored text. Cover each connector whose parser can include the submitted trailer. Reuse the ID when retrying delivery. Only a successful submit opens the obligation, and queued messages removed before delivery create none. Authenticate an internal lead-only disposition card through the existing machine and hub card path. It acknowledges a current receipt as answered, paused on explicit user instruction, or blocked with a concise reason. The lead records its disposition after preparing the outcome and sends its normal reply. For an answered or terminal-blocker disposition whose outcome is a reply, supply the exact public outcome text to the local command, which sends only a SHA-256 digest of its normalized UTF-8 text. Normalize line endings and trim outer whitespace in both the CLI and the transcript-backed verifier. A reply must match the digest and be attributed to the receipt's input or its recovery turn. An earlier or interim update with different text cannot settle it. During reconciliation, the lead can take the digest from the already-visible exact reply associated with the pending receipt without publishing it again. A single reply can satisfy multiple receipts only when the disposition explicitly names them and the reply answers them. A blocked disposition with a decision or permission dependency names the related open card and suspends the obligation. A permanent blocker requires the matching public explanation. A missing transcript or missing reply stays pending through grace; a late visible answer cancels a queued reminder. Reconciliation can settle against the same reply's already-visible record without asking the lead to repeat it. The card is stored as state, hidden from public cards and press routes. Define the lead-only card and fields in `protocol/app/cards-lead.md`, add the command to `protocol/app/lead.md`, and inspect rendered starting instructions for the updated contract. Cross-thread, wrong-role, unknown, stale, and superseded receipts cannot settle current work. Repeat submissions of the same valid disposition are idempotent.
- Settle the two structured obligations using concrete workflow evidence. An accepted **Start building** is acted on when the matching build's sub-lead start succeeds and is recorded for that build, or the user ends that work. The lead uses a stable attempt ID tied to the accepted approval card for the first sub-lead start. Persist the approval link and complete replayable machine request with the initial session row before dispatch, preserving the session name, token, worktree, and attempt. Clear the pending request only after storing the confirmed machine response or a definitive refusal. A live starting row with a pending request is neither a successful start nor a normal duplicate response; the timer and same-attempt command must route through reconciliation. A start with unknown acceptance suspends the obligation. On queue retry, under the thread lock, reconcile that saved unanswered attempt through the existing same-attempt start-resume helper. Never create a different attempt from the timer. A recorded matching sub-lead settles the step, an account wait suspends it, and a definitive refusal wakes the lead's recovery check. Recheck approval, cancellation, handoff, archive, and current session status before retrying. For a successful sub-lead **build result**, require the matching `done` card after PR readiness, plus the corresponding dependent follow-up stub when Two-part has nonempty Deferred rows and the required `check` card for the current done head in Full mode. This includes the all-`not-tried` card required when the local checkout cannot be made to match and no steps cycle ran. A recorded Skip waives that card only for the matching head or multi-repo heads; Quick and Skip verification have no steps obligation. Use the prescribed follow-up summary prefix and matching plan to identify the Two-part stub. If the work missed the merge, the existing dependent stub identifying the unmerged change's commits is the terminal handoff and no Done or Check card is due. A running post-verification is a wait. A card seeking a decision or permission suspends the original work. It remains pending until the linked answer is delivered and handled. A recorded cancellation ends the work it identifies. For a permanent blocker without a normal terminal card, such as a confirmed closed PR, the structured receipt ID may carry a terminal-only disposition with a reason and the exact public outcome digest. Require matching public reply evidence and the terminal workflow condition before closing. A decision wait cannot be submitted as terminal. A returned authorization wakes the original work. Committing a phase change, pushing, or creating the PR individually leaves the latter obligation open. If resumed, inspect the current branch, PR, checks, and cards and take only the next missing step. Include the structured receipt ID in its trusted input metadata so a terminal-only disposition can name it. Neither structured case uses the hidden receipt to claim successful completion.
- An open question, offer, or needs card about the same work suspends its obligation. Persist the relationship using the saved card ID. On a tap or typed resolution, enqueue the answer with trusted linkage to the original obligation, then recheck after that input is delivered. Keep a separate receipt for acting on that decision. An answer that grants authority wakes the original step rather than granting completion. A cancellation closes only the work it identifies. Unrelated cards do not erase it.
- Use the existing queue retry timer, thread lock, delivery path, and 30-second quiet grace to reconcile receipts with a normal turn end. Use one automatic recovery turn for a still-open obligation. Prefer queued user input and valid pending child results over a reminder. Temporarily suspend recovery during permission, limit, compact or switch holds, open user decisions, running commands, and delegated work still expected to report. Sub-lead and reviewer result delivery can wake the same pending work. Resume from the new authoritative state after the wait resolves. An interrupted or stale end does not arm recovery.
- Correlate early or late receipts with the originating input, including acknowledged submit retries and Send now. A later status question or compatible instruction gets its own receipt and leaves the earlier obligation and budget in place. A stop or change of scope settles only the affected receipt IDs. Require the lead disposition to name those IDs explicitly for a typed stop or scope change, or use trusted card linkage for a decline. A newer turn temporarily holds recovery until its instructions are processed. A disposition for that turn cannot claim completion of other work. Keep at most one scheduled or submitted recovery for the same unresolved work. Revalidate before submitting a queued reminder and cancel it on resolution, handoff, archive, or replacement of the lead. Persist its budget and submission identity before dispatch. For recovery submits only, write a durable machine claim for that session and submit ID before touching tmux. Persist definitive acceptance with the active-turn state before acknowledging. A retried accepted claim returns its saved response without pasting; a reserved or ambiguous claim returns an explicit uncertain result without pasting. A definitively rejected pre-paste claim may retry under the original budget. On uncertainty, do not submit another recovery paste. Reconcile from observed turn activity or hook/transcript completion, then allow ordinary delivery when the pane is verifiably ready. Retain claims until hub acknowledgement or session end and ensure lost transport responses cannot reset the budget. After machine restart, exercise both a completed claim and the potentially pasted state.
- Give recovery prompts a trusted internal transcript marker that hides the input but preserves any assistant replies produced for the user, using the existing context-turn rendering as a precedent (`connectors/hub-common.js:103–106`). Do not reuse a hidden system-message prefix that drops the entire turn. Quiet reconciliation of an already answered chat produces no public reply. Add chat tests for an actual recovery reply and a blocker appearing without the internal prompt.
- After automatic recovery is spent, an actual blocker belongs in the normal reply or a decision card required by the existing workflow. An ordinary answer with a missing receipt can get the same one internal reconciliation turn. Ask the lead to acknowledge the finished answer silently when no work remains. Ending a turn alone adds no banner, recovery card, or user confirmation step. Retain the unfinished state for diagnostics and clear it when the obligation is completed or superseded. A lead that falsely reports completion of an ordinary chat request remains a limit of this design. Do not perform additional model calls to guess intent, change model selection, or automatically replace the lead.
- Add coverage to `viewer/test/app-quiet.test.js` or a focused neighboring integration suite for acknowledged delivery, absent versus valid disposition, late disposition, Start building still owed versus claimed in prose, child result, genuine dependency, hold, explicit pause, duplicate submit or turn end, Send now supersession, an investigation waiting on its fix-offer card, a simple answered chat with a missing disposition, disposition without a public answer, intact user transcript text, a ready PR with its two-part follow-up still due, a full-mode check still due with or without a completed steps cycle, an exact-head Skip, a missed-merge handoff stub, an interrupted start dispatch reconciled under the same approval, an interim update before the final reply, a terminal structured blocker with and without a matching public outcome, and recovery without a new user-visible card. Keep child quiet detection intact. Cover investigation consent for existing and new sessions, follow-up questions that do not grant consent, an old approval after a PR state change, open and merged or closed PR routing, saved New thread ideas, broken-check confirmation, and the no-fix outcome. Verify the prompt rule with `node --test viewer/test/protocol-rules.test.js`. Update the thread behavior in the relevant guide entry and `docs/guide/README.md`.

### Wheelchair misses a turn end

For a Codex session with a bound rollout, take a file identity and complete-row position before sending an ordinary turn through Wheelchair. Tie that position to the accepted submission. Look only at newly appended complete records for the current turn. Require matching start and successful completion evidence and a ready pane that stays ready through the existing recovery grace period. A missing or replaced file, a partial row, conflicting turns, interrupted work, a permission prompt, or an unbound session supplies insufficient evidence.

A late real hook and the inferred completion must be correlated before either mutates the current turn, advances its end sequence, copies steps as final, or releases queued input. Confirm that the supported Codex notify payload and rollout expose the same stable turn identity, using metadata only. Use that identity together with the bound session and the local submission generation. If stable identity or successful completion cannot be established for a given turn, leave transcript recovery disabled for it. An arrival-order sequence or unchanged file length alone cannot establish that a late hook belongs to the previous turn. Persist the accepted identity and completion state as needed to survive restart; recheck the active generation at the point of recovery. Pass accepted recovery through the normal machine and hub turn-end handling, including transcript flush and delivery. Keep normal hook behavior for older payloads outside recovery eligibility.

For Claude, the configured CLI session ID is known before launch. Establish the main transcript identity and position before an eligible accepted submission, checking that it belongs to the configured session. A newly created transcript may use a zero baseline only after proving that it belongs uniquely to the just-launched session. A recovery candidate needs a fresh main-chain `turn_duration` row belonging to that submission's user-message UUID, a completed assistant reply in the same chain, and the ready-pane grace. A stop-hook summary or intermediate assistant row alone is insufficient. Do not count side-chain, compaction, canceled or failed work as a normal completion. Check only metadata and keep fixture message content synthetic.

The installed Claude Stop and StopFailure bridges are synchronous. Capture the most recent main input's UUID from the specific session transcript at the hook boundary, before relay or spooling, and carry that identity through delivery. Use the same main-input UUID for the transcript candidate and correlate both with the active generation. Require this identity for transcript recovery eligibility. A hook without an identity remains on the existing compatibility path when recovery is not armed. A malformed, late, or duplicate event must not end a newer eligible turn. Confirm in the paired fixture that valid hooks still settle before the recovery marker becomes available, and that the marker is written independently when the usual hook does not report.

Before persisting the turn as inactive, persist the prepared completion event, its stable delivery ID, the active generation it closes, and its sequence together. Use the normal event spool after that write. If the service restarts before the spool write, replay the saved prepared event under the same delivery ID before processing later events for that session. A replay must send the saved payload, without repeating transcript preparation, generating another sequence, or ending a newer turn. For a raw hook already in the spool, reuse that raw entry's delivery ID in the durable record and atomically replace the matched raw entry with the saved prepared event, at its existing position in spool order. On startup reconcile saved completions before preparing raw hooks. If the matching entry is already prepared, retire the saved record without reapplying it. If the raw entry is still present, replace it without running the hook again. Clear the saved event once the spool durably owns it. Cover a restart after committing local completion but before spooling, another after spooling but before clearing the record, and a raw-hook preparation crash before the original spool entry is replaced. Assert one sequence allocation and one hub transition on the compatibility path too.

For **Send now**, snapshot the connector recovery boundary before sending. If it steers the same active provider turn, retain the old start boundary and associate the added input without resetting the generation. If it starts a new turn from an idle pane, take a fresh generation and use the new pre-submit boundary to bind the new provider turn. Correlate by complete newly appended main-input or start records and provider identity where present. A late completion from the prior generation can be recorded without closing the new active turn. When records cannot yet tell steering from a new turn, keep both boundaries pending and arm recovery only once the transcript identifies the active generation. Test Send now after a missed hook with a second missing hook, and Send now that steers a still-active turn.

Keep the existing Antigravity pane/transcript fallback and Kimi wire polling. First Codex turns without a bound rollout and Pi misses have no new automatic recovery path in this plan. Evidence: `connectors/claude/machine.js:70-74,90-93,104-114`, `connectors/codex/machine.js:140-148,190-196`, `connectors/codex/hub.js:48`, `machine/test/aside-probe.sh:91`, `connectors/agy/machine.js:272-294`, `connectors/kimi/machine.js:188-230`.

Use the isolated service test pattern in `machine/test/agy-submit-recovery.test.js`. Cover a missed hook with queued input, real-before-recovery and real-after-recovery, including after the next delivery starts, and recovery across restart. Exercise unbound, ambiguous, interrupted, partial, and replaced file cases, and late or missed hooks around Send now. Include focused fixtures for paired Codex and Claude notifications and transcript evidence, with all message text synthetic.

Targeted validation before handoff: `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js viewer/test/app-chat.test.js viewer/test/protocol-rules.test.js` and `node --test machine/test/agy-submit-recovery.test.js machine/test/codex-submit-recovery.test.js machine/test/claude-submit-recovery.test.js machine/test/service.test.js machine/test/name-guard.test.js`. The two connector-specific files are new.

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
