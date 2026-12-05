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

## Spec

### Follow-through in the normal lead workflow

- Make the lead role instructions explicit. A direct action request, a go-ahead in context, or a correction to active work means take the next in-scope step. When the user reports a concrete problem with an obvious read-only check, do that check and report evidence. A completed answer, a clear request to stop or pause, and a genuine decision, permission, or dependency can end the turn. A suggested next step or interim status leaves work open if the lead can take the next step under existing authorization. Investigation alone authorizes no repository edits or side effects.
- When that read-only investigation identifies a plausible fix and the user only reported the problem, give them the evidence and post a card before starting the fix. For a small fix, use the existing question card with **Fix it** and **Leave it**. For a larger fix, use the existing planning offer and make clear that accepting begins planning the proposed fix. Accept a clear typed go-ahead through the existing card handling. A declined or unanswered card does not authorize implementation. Treat the open card as a legitimate wait for the same obligation. If the investigation finds no actionable fix, explain what was checked and what remains unknown. A recommendation in prose alone does not finish an investigation that has an actionable fix to offer. Teach this as a specific branch of the lead's starting rules, before the small-fix and planning flows.
- Track an obligation on acknowledged delivery to a normal thread lead for user chat, accepted Start building, and an expected child result. Use trusted enqueue metadata for workflow actions and result delivery, rather than matching text that a user could type. Exclude special, package coordinator, archived, and handed-off threads, role-only startup, passive app notices, and technical retry messages. Scope the task to the received instruction and existing approvals. Ordinary chat has no new control or visible marker.
- Give each tracked input an opaque receipt ID derived from the queued message ID. Add it and short completion instructions to the text submitted to the agent, outside user-authored text. Preserve the original user message in hub history and exports. Reuse the ID when retrying delivery. Only a successful submit opens the obligation, and queued messages removed before delivery create none. Authenticate an internal lead-only disposition card through the existing machine and hub card path. It acknowledges a current receipt as answered, paused on explicit user instruction, or blocked with a concise reason. The lead records it after the requested work or answer is ready, then sends its normal reply. The card is stored as state, hidden from public cards and press routes. Cross-thread, wrong-role, unknown, stale, and superseded receipts cannot settle current work. Repeat submissions of the same valid disposition are idempotent.
- A chat disposition can complete a request or honor an explicit pause. For Start building and child results, check the associated workflow action or phase changed through its normal durable hub or repository evidence, or posted a real user decision or blocker. A bare disposition that claims completion cannot waive that evidence. Before retrying Start building, check the approved plan and whether a sub-lead is already starting or live. Retry reminders refer to the current unanswered input and require checking the current thread state before taking any action, so a late action does not start another build or open another PR.
- Use the existing queue retry timer, thread lock, delivery path, and 30-second quiet grace to reconcile receipts with a normal turn end. Use one automatic recovery turn for a still-open obligation. Prefer queued user input and valid pending child results over a reminder. Temporarily suspend recovery during permission, limit, compact or switch holds, open user decisions, running commands, and delegated work still expected to report. Sub-lead and reviewer result delivery can wake the same pending work. Resume from the new authoritative state after the wait resolves. An interrupted or stale end does not arm recovery.
- Correlate early or late receipts with the originating input, including acknowledged submit retries and Send now. If a newer instruction is delivered before recovery, merge it into the lead's current context and let that turn settle before checking pending work, so a stop or scope change takes precedence. Keep at most one scheduled or submitted recovery for the same unresolved work. Revalidate before submitting a queued reminder and cancel it on resolution, handoff, archive, or replacement of the lead. Persist its consumed budget with the stable submission identity, including across service restart and submit retry.
- After automatic recovery is spent, an actual blocker belongs in the normal reply or a decision card required by the existing workflow. Ending a turn alone adds no banner, recovery card, or user confirmation step. Retain the unfinished state for diagnostics and clear it when the obligation is completed or superseded. A lead that falsely reports completion of an ordinary chat request remains a limit of this design. Do not perform additional model calls to guess intent, change model selection, or automatically replace the lead.
- Add coverage to `viewer/test/app-quiet.test.js` or a focused neighboring integration suite for acknowledged delivery, absent versus valid disposition, late disposition, Start building still owed versus claimed in prose, child result, genuine dependency, hold, explicit pause, duplicate submit or turn end, Send now supersession, an investigation waiting on its fix-offer card, and recovery without a new user-visible card. Keep child quiet detection intact. Cover both kinds of investigation fix offer and the no-fix outcome in the lead protocol checks. Verify the prompt rule with `node --test viewer/test/protocol-rules.test.js`. Update the thread behavior in the relevant guide entry and `docs/guide/README.md`.

### Wheelchair misses a turn end

For a Codex session with a bound rollout, take a file identity and complete-row position before sending an ordinary turn through Wheelchair. Tie that position to the accepted submission. Look only at newly appended complete records for the current turn. Require matching start and successful completion evidence and a ready pane that stays ready through the existing recovery grace period. A missing or replaced file, a partial row, conflicting turns, interrupted work, a permission prompt, or an unbound session supplies insufficient evidence.

A late real hook and the inferred completion must be correlated before either mutates the current turn, advances its end sequence, copies steps as final, or releases queued input. Confirm that the supported Codex notify payload and rollout expose the same stable turn identity, using metadata only. Use that identity together with the bound session and the local submission generation. If stable identity or successful completion cannot be established for a given turn, leave transcript recovery disabled for it. An arrival-order sequence or unchanged file length alone cannot establish that a late hook belongs to the previous turn. Persist the accepted identity and completion state as needed to survive restart; recheck the active generation at the point of recovery. Pass accepted recovery through the normal machine and hub turn-end handling, including transcript flush and delivery. Keep normal hook behavior for older payloads outside recovery eligibility.

Keep the existing Antigravity pane/transcript fallback and Kimi wire polling. First Codex turns without a bound rollout and Claude/Pi misses have no new automatic recovery path in this plan. Evidence: `connectors/codex/machine.js:140-148,190-196`, `connectors/codex/hub.js:48`, `machine/test/aside-probe.sh:91`, `connectors/agy/machine.js:272-294`, `connectors/kimi/machine.js:188-230`.

Use the isolated service test pattern in `machine/test/agy-submit-recovery.test.js`. Cover a missed hook with queued input, real-before-recovery and real-after-recovery, including after the next delivery starts, and recovery across restart. Exercise unbound, ambiguous, interrupted, partial, and replaced file cases. Include a focused fixture for the paired Codex notification and rollout evidence, with all message text synthetic.

Targeted validation before handoff: `node --test viewer/test/app-quiet.test.js viewer/test/app-hub.test.js viewer/test/protocol-rules.test.js` and `node --test machine/test/agy-submit-recovery.test.js machine/test/codex-submit-recovery.test.js`. The latter Codex file is new.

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
