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

## Spec

### Follow-through in the normal lead workflow

- Make the lead role instructions explicit. A direct action request, a go-ahead in context, or a correction to active work means take the next in-scope step. When the user reports a concrete problem with an obvious read-only check, do that check and report evidence. A completed answer, a clear request to stop or pause, and a genuine decision, permission, or dependency can end the turn. A suggested next step or interim status leaves work open if the lead can take the next step under existing authorization. Investigation alone authorizes no repository edits or side effects.
- When that read-only investigation identifies a plausible fix and the user only reported the problem, give them the evidence and post a card before starting the fix. For a small fix, use the existing question card with **Fix it** and **Leave it**. For a larger fix, use the existing planning offer and make clear that accepting begins planning the proposed fix. Accept a clear typed go-ahead through the existing card handling. A declined or unanswered card does not authorize implementation. Treat the open card as a legitimate wait for the same obligation. If the investigation finds no actionable fix, explain what was checked and what remains unknown. A recommendation in prose alone does not finish an investigation that has an actionable fix to offer. Teach this as a specific branch of the lead's starting rules, before the small-fix and planning flows.
- Track an obligation on acknowledged delivery to a normal thread lead for user chat, actionable card answers, accepted Start building, and expected child results. Use trusted enqueue metadata for workflow actions and result delivery, rather than matching text that a user could type. Exclude special, package coordinator, archived, and handed-off threads, role-only startup, passive app notices, and technical retry messages. Scope the task to the received instruction and existing approvals. Ordinary chat has no new control or visible marker.
- Give each ordinary chat input, actionable answer to a question, offer, or needs card, and child report outside the structured cases below an opaque receipt ID derived from the queued message ID. Add it and short completion instructions to the text submitted to the agent, outside user-authored text. Preserve the original user message in hub history, public chat, and exports. Remove the app-added trailer before rendering transcript-derived human bubbles, using the saved input and exact generated trailer to avoid stripping user-authored text. Cover each connector whose parser can include the submitted trailer. Reuse the ID when retrying delivery. Only a successful submit opens the obligation, and queued messages removed before delivery create none. Authenticate an internal lead-only disposition card through the existing machine and hub card path. It acknowledges a current receipt as answered, paused on explicit user instruction, or blocked with a concise reason. The lead records it after the requested work or answer is ready, then sends its normal reply. The card is stored as state, hidden from public cards and press routes. Define the lead-only card and fields in `protocol/app/cards-lead.md`, add the command to `protocol/app/lead.md`, and inspect rendered starting instructions for the updated contract. Cross-thread, wrong-role, unknown, stale, and superseded receipts cannot settle current work. Repeat submissions of the same valid disposition are idempotent.
- Settle the two structured obligations using concrete workflow evidence. An accepted **Start building** is acted on when the matching build's sub-lead start succeeds and is recorded for that build, or an actual blocker is recorded through an existing card. A start with unknown acceptance parks the obligation while the app checks it. A successful sub-lead **build result** is acted on when the matching `done` card records the PR after readiness, or a genuine feasibility or authorization blocker is raised for that build. Committing a phase change, pushing, or creating the PR individually leaves the latter obligation open. If resumed, inspect the current branch, PR, checks, and cards and take only the next missing step. Neither structured case uses the hidden receipt to claim completion.
- An open question, offer, or needs card about the same work suspends its obligation. Persist the relationship using the saved card ID. On a tap or typed resolution, enqueue the answer with trusted linkage to the original obligation, then recheck after that input is delivered. Keep a separate receipt for acting on that decision. An answer that grants authority wakes the original step rather than granting completion. A cancellation closes only the work it identifies. Unrelated cards do not erase it.
- Use the existing queue retry timer, thread lock, delivery path, and 30-second quiet grace to reconcile receipts with a normal turn end. Use one automatic recovery turn for a still-open obligation. Prefer queued user input and valid pending child results over a reminder. Temporarily suspend recovery during permission, limit, compact or switch holds, open user decisions, running commands, and delegated work still expected to report. Sub-lead and reviewer result delivery can wake the same pending work. Resume from the new authoritative state after the wait resolves. An interrupted or stale end does not arm recovery.
- Correlate early or late receipts with the originating input, including acknowledged submit retries and Send now. A later status question or compatible instruction gets its own receipt and leaves the earlier obligation and budget in place. A stop or change of scope settles only the affected receipt IDs. Require the lead disposition to name those IDs explicitly for a typed stop or scope change, or use trusted card linkage for a decline. A newer turn temporarily holds recovery until its instructions are processed. A disposition for that turn cannot claim completion of other work. Keep at most one scheduled or submitted recovery for the same unresolved work. Revalidate before submitting a queued reminder and cancel it on resolution, handoff, archive, or replacement of the lead. Persist its budget and submission identity before dispatch. For recovery submits only, write a durable machine claim for that session and submit ID before touching tmux. Persist definitive acceptance with the active-turn state before acknowledging. A retried accepted claim returns its saved response without pasting; a reserved or ambiguous claim returns an explicit uncertain result without pasting. A definitively rejected pre-paste claim may retry under the original budget. On uncertainty, do not submit another recovery paste. Reconcile from observed turn activity or hook/transcript completion, then allow ordinary delivery when the pane is verifiably ready. Retain claims until hub acknowledgement or session end and ensure lost transport responses cannot reset the budget. After machine restart, exercise both a completed claim and the potentially pasted state.
- Give recovery prompts a trusted internal transcript marker that hides the input but preserves any assistant replies produced for the user, using the existing context-turn rendering as a precedent (`connectors/hub-common.js:103–106`). Do not reuse a hidden system-message prefix that drops the entire turn. Quiet reconciliation of an already answered chat produces no public reply. Add chat tests for an actual recovery reply and a blocker appearing without the internal prompt.
- After automatic recovery is spent, an actual blocker belongs in the normal reply or a decision card required by the existing workflow. An ordinary answer with a missing receipt can get the same one internal reconciliation turn. Ask the lead to acknowledge the finished answer silently when no work remains. Ending a turn alone adds no banner, recovery card, or user confirmation step. Retain the unfinished state for diagnostics and clear it when the obligation is completed or superseded. A lead that falsely reports completion of an ordinary chat request remains a limit of this design. Do not perform additional model calls to guess intent, change model selection, or automatically replace the lead.
- Add coverage to `viewer/test/app-quiet.test.js` or a focused neighboring integration suite for acknowledged delivery, absent versus valid disposition, late disposition, Start building still owed versus claimed in prose, child result, genuine dependency, hold, explicit pause, duplicate submit or turn end, Send now supersession, an investigation waiting on its fix-offer card, a simple answered chat with a missing disposition, intact user transcript text, and recovery without a new user-visible card. Keep child quiet detection intact. Cover both kinds of investigation fix offer and the no-fix outcome in the lead protocol checks. Verify the prompt rule with `node --test viewer/test/protocol-rules.test.js`. Update the thread behavior in the relevant guide entry and `docs/guide/README.md`.

### Wheelchair misses a turn end

For a Codex session with a bound rollout, take a file identity and complete-row position before sending an ordinary turn through Wheelchair. Tie that position to the accepted submission. Look only at newly appended complete records for the current turn. Require matching start and successful completion evidence and a ready pane that stays ready through the existing recovery grace period. A missing or replaced file, a partial row, conflicting turns, interrupted work, a permission prompt, or an unbound session supplies insufficient evidence.

A late real hook and the inferred completion must be correlated before either mutates the current turn, advances its end sequence, copies steps as final, or releases queued input. Confirm that the supported Codex notify payload and rollout expose the same stable turn identity, using metadata only. Use that identity together with the bound session and the local submission generation. If stable identity or successful completion cannot be established for a given turn, leave transcript recovery disabled for it. An arrival-order sequence or unchanged file length alone cannot establish that a late hook belongs to the previous turn. Persist the accepted identity and completion state as needed to survive restart; recheck the active generation at the point of recovery. Pass accepted recovery through the normal machine and hub turn-end handling, including transcript flush and delivery. Keep normal hook behavior for older payloads outside recovery eligibility.

For Claude, the configured CLI session ID is known before launch. Establish the main transcript identity and position before an eligible accepted submission, checking that it belongs to the configured session. A newly created transcript may use a zero baseline only after proving that it belongs uniquely to the just-launched session. A recovery candidate needs a fresh main-chain `turn_duration` row belonging to that submission's user-message UUID, a completed assistant reply in the same chain, and the ready-pane grace. A stop-hook summary or intermediate assistant row alone is insufficient. Do not count side-chain, compaction, canceled or failed work as a normal completion. Check only metadata and keep fixture message content synthetic.

The installed Claude Stop and StopFailure bridges are synchronous. Capture the most recent main input's UUID from the specific session transcript at the hook boundary, before relay or spooling, and carry that identity through delivery. Use the same main-input UUID for the transcript candidate and correlate both with the active generation. Require this identity for transcript recovery eligibility. A hook without an identity remains on the existing compatibility path when recovery is not armed. A malformed, late, or duplicate event must not end a newer eligible turn. Confirm in the paired fixture that valid hooks still settle before the recovery marker becomes available, and that the marker is written independently when the usual hook does not report.

For **Send now**, snapshot the connector recovery boundary before sending. If it steers the same active provider turn, retain the old start boundary and associate the added input without resetting the generation. If it starts a new turn from an idle pane, take a fresh generation and use the new pre-submit boundary to bind the new provider turn. Correlate by complete newly appended main-input or start records and provider identity where present. A late completion from the prior generation can be recorded without closing the new active turn. When records cannot yet tell steering from a new turn, keep both boundaries pending and arm recovery only once the transcript identifies the active generation. Test Send now after a missed hook with a second missing hook, and Send now that steers a still-active turn.

Keep the existing Antigravity pane/transcript fallback and Kimi wire polling. First Codex turns without a bound rollout and Pi misses have no new automatic recovery path in this plan. Evidence: `connectors/claude/machine.js:70-74,90-93,104-114`, `connectors/codex/machine.js:140-148,190-196`, `connectors/codex/hub.js:48`, `machine/test/aside-probe.sh:91`, `connectors/agy/machine.js:272-294`, `connectors/kimi/machine.js:188-230`.

Use the isolated service test pattern in `machine/test/agy-submit-recovery.test.js`. Cover a missed hook with queued input, real-before-recovery and real-after-recovery, including after the next delivery starts, and recovery across restart. Exercise unbound, ambiguous, interrupted, partial, and replaced file cases, and late or missed hooks around Send now. Include focused fixtures for paired Codex and Claude notifications and transcript evidence, with all message text synthetic.

Targeted validation before handoff: `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js viewer/test/app-chat.test.js viewer/test/protocol-rules.test.js` and `node --test machine/test/agy-submit-recovery.test.js machine/test/codex-submit-recovery.test.js machine/test/claude-submit-recovery.test.js machine/test/service.test.js`. The two connector-specific files are new.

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
