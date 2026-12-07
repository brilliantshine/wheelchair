---
slug: cap-plan-review
status: verifying
created: 2026-12-06
---

# Cap plan review rounds

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Allow at most eight numbered rounds per thread. Keep the three-round check-in while rounds remain. | Eight is in the requested range and keeps an early chance to simplify a stalled plan. | defaulted |
| 2 | Scope round 2 onward to the change from the last reviewed Spec, including a direct conflict caused by that change. | One full review gives a baseline. Later rounds finish checking the edits. | defaulted |
| 3 | Use the existing question and approval cards. | The lead can enforce the workflow in its role rules. The normal Ready check and Start building press already have app support. | defaulted |
| 4 | Give each new Check Once Built row an owner and observable build check. | The build can produce evidence even when the user skips independent verification. | defaulted |

## Spec

The role protocol owns this behavior. Use existing card types and fields. No hub, machine, viewer runtime, card schema, or historical plan migration is required.

```mermaid
flowchart TD
  First[Review the whole plan once] --> More{Is another review needed?}
  More -->|No| Ready[Run the Ready check and ask to start building]
  More -->|Yes| Limit{Any review rounds left?}
  Limit -->|Yes| Diff[Review what changed]
  Diff --> More
  Limit -->|No| Design{Is the design settled?}
  Design -->|No| Resolve[Resolve, split, or pause]
  Design -->|Yes| Carry[Choose whether to move to build with checks]
  Carry -->|Move to build| Ready
  Ready -->|Start building| Build[Build and run the recorded checks]
```

### S1. Eight rounds total

- In `protocol/app/lead.md`, give each thread at most eight distinct numbered plan-review rounds. Before dispatching the first reviewer, commit a reservation for its number and a fixed input Spec revision in PLAN.md. The reservation counts toward the cap even if the lead restarts between that commit and dispatch. In legacy history, a template example or a dated entry with lanes marked pending is preparation only unless progress, session history or recorded findings establish that it started. A dated entry recording the reviewers actually used also counts. Recover the highest reserved or started number from those sources. A plan already at or above eight can finish existing triage and starts no new round.
- Persist the completed outcome (clean or unclean) with triage before posting its outcome or approving. Persist an abandoned marker when discarding a round's reports for a reopened plan. A restart uses the saved outcome, resumes an unfinished reservation within the cap against its fixed input, or applies the cap if no round remains. Keep round numbers through user decisions, splits in the parent, plan changes, return from approval, and lead restarts. A new thread has its own count. Replace a reviewer for an unfinished round under the same number and input, preserving the existing repo-law exception and hub retry rules. Completed or abandoned rounds cannot be reopened. Preserve pending changes for the next numbered round or, at the cap, the cap path.
- Keep the existing soft check-in after three unclean triaged rounds since the last user decision, and its split precedence, while another numbered round is available. A user response resets only the check-in interval. At the cap, the cap path takes precedence over any soft check-in, including an already open opt-in to another round. Apply the cap before reviewer starts from every path, including after an approval reopened the Spec and on restart.

### S2. Review the changes after round one

- Update `protocol/app/lead.md`, `reviewer.md`, and the PLAN template. Review the whole Spec in round one. Thereafter give reviewers a saved before/after Spec reference or an explicit diff and identify the changes in the round entry. Base the diff on the input of the last completed review. Include changes in abandoned briefs and edits made after approval. If no round has completed, the next available round is still the initial whole-Spec review. Where a legacy plan lacks recorded refs, recover the prior snapshot from saved history and use an explicit changed-sections diff if Git refs cannot be used.
- Reviewers can read unchanged text and source for context and evidence. Later findings must be caused by a change in scope, such as a changed rule contradicting an unchanged one, or be a check that a previous round's requested edit landed where the change said it did. No pass over unrelated settled sections. The lead records and dismisses out-of-scope findings. Preserve the standing duty to surface concrete always-fixed problems if directly encountered, without widening the next brief or using this as a reason to search unrelated areas.

### S3. Route implementation questions to build

- In `protocol/app/realism.md`, define the boundary. When the Spec gives an implementable expected behavior, use Check Once Built for plausible timing, event-ordering, and provider interactions whose outcome depends on the implementation. Write each row as a scenario and observable expected outcome drawn from the Spec. A real missing or contradictory design rule stays a Spec finding. The number of events alone does not make a race rare or serious. Use Accepted Risks for genuinely rare cases under the existing realism bar, including unlikely chained races, and minor for concrete issues with small outcomes. A blocking or major finding must show how the Spec itself permits a serious failing outcome under current severity and realism rules. Preserve the existing always-fixed and pulled-back rules, including concrete serious design failures and required validation.
- Update lead and reviewer triage, the PLAN template, and the sub-lead's task briefing. Use the existing table shape and existing `Check once built:` finding prefix and verdict. Record the scenario and expected outcome in the existing text field. Keep those rows uncounted for clean review and deduplicate them on re-review. Give each applicable row a validation owner. Checks scoped to one active task go in its brief and completion evidence. The sub-lead owns checks with no such task, including pre-existing work and checks that need merged tasks. Run those on the integrated build and record the result in COMPLETION.md before closing or starting independent verification. Existing rows already superseded by Accepted Risks or Deferred follow the current verifier exclusions, with current mandatory checks preserved. Full and Quick still ask verifiers to check the rows on the finished code, and Skip still runs the build checks without starting a verifier. The sub-lead follows existing remediation or escalation if a required build check cannot pass.

### S4. Finish review at the cap

- A clean round goes to normal approval, including round eight, only while the candidate preserves the reviewed scope and expected results. Apply any pending plan changes after triage and before choosing the route. A change that requires more review goes into the next numbered round if available or the cap path otherwise. At the cap, triage available findings and resolve concrete Spec defects with focused edits. Settled behavior and explicit acceptance criteria are required. Get one user decision at a time for true design forks. While a blocking or major defect or mandatory fix remains unresolved, offer a concrete resolution, a narrower split where applicable, or pausing. A settled resolution can then take the capped approval path. If the only viable resolution materially redesigns the plan and needs a fresh design review, offer a narrower split or, with the user's agreement, a replacement thread for the redesigned scope. Record the replacement and stop review in this thread. The option to move to build is unavailable while any such issue remains. Closing a card, typing to keep going or returning from approval cannot open a ninth round.
- Once the final Spec can be implemented safely, post an existing question card with **Move to build** as the option label. Its consequence says that open implementation checks go to Check Once Built and Start building still needs the Ready check and a separate press. List the remaining checks plainly, with a link to PLAN.md. Offer a pause option. If no implementation checks remain after resolving the design, the same choice proceeds with none carried. Use this cap choice only for a path that would otherwise require an additional review round.
- On a current, explicit answer to proceed, save a Decision Log entry recording capped review, the final target Spec, and any carried row IDs. Commit the carry rows and decision with the final plan, then use the existing approval step with the closing record. Retract any still-pinned review progress on capped approval and leave the recorded outcome intact. A pause keeps work in review and clears its waiting flag. Save the question and approval IDs with their candidate revision in PLAN.md, and recover issued cards from restart context if the lead stopped before recording a receipt. Tie each candidate to the current scope, expected results, and carried checks.
- Before accepting Start building for a capped candidate, apply any earlier pending plan changes in delivery order. On restart process known earlier changes from the plan log and restart context before replaying a press from that context. If a change affects scope, expected results or carried checks, retire the stale candidate, withdraw any unanswered stale card, and go back through the cap path. Apply the earlier change even if the hub refuses to retract an approval it already marked answered. Only accept the latest approval for the current candidate while PLAN.md remains approved for that candidate. Preserve the normal Ready and Start building rules. Record `Build accepted: approval <card id>` before dispatch. Resume that recorded acceptance on restart under the existing no-duplicate-sub-lead rule. Changes received after the accepted press follow the usual after-acceptance rules.
- Keep the lead's split, approval, `status:`, and restart rules aligned with the cap. The same or higher round shown in a legacy plan has the same no-new-round treatment. Preserve the existing handling of approval presses when no cap choice is involved.

### S5. Keep the guide and checks current

- Update the review answer in `docs/guide/review-and-verification.md` and its index entry in `docs/guide/README.md` per CONTRIBUTING.md. Explain the hard total, diff scope, and conditional move-to-build choice. Update affected guide source locations.
- Update `viewer/test/protocol-rules.test.js` with focused regression tripwires that check the budget and re-entry rule, absence of the later whole-Spec pass, approval and Check Once Built handoff, and template alignment. These assertions guard the protocol text. In build verification, trace the two closure paths through the current card and role contracts, including an unclean eighth round, a legacy or restarted at-cap plan, and a real design blocker that must remain open.
- Inspect the rendered changed protocol content and a populated PLAN template example, covering round completion and carried checks.
- Targeted validation: `node --test viewer/test/protocol-rules.test.js` and `git diff --check origin/main...HEAD`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | Replay a capped approval with a Deferred pull-back queued ahead of Start building and the hub already showing the approval as answered. The lead applies the pull-back and dispatches no build for that approval. A current approval dispatches exactly once even if the lead restarts after committing acceptance. | review-round-3 |
| 2 | Resume a Skip build of pre-existing work with a carried check and no worker task. The sub-lead runs the check on the integrated build and records its result in COMPLETION.md before reporting completion. | review-round-3 |

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics), cross-family: yes.

**Input:** `61f56a73d`. **Outcome:** unclean.

**Changed since the last round:** n/a (first round, whole Spec).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | blocking | A queued Start building press could dispatch a stale capped candidate. | upheld | S4 binds the candidate and card IDs, checks validity before dispatch and on restart, and records acceptance first. |
| Mechanics | major | A saved start with no finding rows gives no evidence that an empty round completed. | upheld | S1 persists the completed outcome with triage before progress or approval. |
| Mechanics | major | Legacy dated headings with pending lanes can look started. | upheld | S1 distinguishes a reservation, launch evidence, and a prepared entry. |
| Mechanics | major | Diffing from an abandoned brief misses unreviewed edits. | upheld | S2 bases later diffs on the last completed review. |
| Mechanics | major | Some Check Once Built items need an integrated build. | upheld | S3 assigns cross-task checks to the sub-lead and requires recorded results before finishing. |
| Mechanics | minor | The validation omits rendered-output review. | upheld | S5 adds rendered protocol and populated-template inspection under CONTRIBUTING.md. |
| Intent | major | The cap could strand a design that needs material redesign when no split fits. | upheld | S4 allows a focused resolution to proceed and gives a genuine redesign a replacement thread with the user's agreement. |

### Round 2 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics), cross-family: yes.

**Input:** `3ba2e6096`. **Outcome:** unclean.

**Changed since Round 1:** S1 records reservations, round completion and preparation evidence. S2 identifies the completed-round baseline. S3 assigns integrated build checks. S4 adds current-candidate approval handling and an exit for material redesign. S5 adds rendered-output inspection.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | The scope before the first completed round was described as a hybrid review. | upheld | S2 calls it the initial whole-Spec review until a round completes. |
| Mechanics | blocking | Retracting a queued approval could fail before an earlier change is applied. | upheld | S4 applies known earlier changes before accepting a press, even after a refused retraction. |
| Mechanics | blocking | A pending change after clean triage could be approved under the old result. | upheld | S4 checks the candidate against the clean input after pending changes and routes changed behavior to review or capped closure. |
| Mechanics | major | A reserved round can be abandoned before the first brief exists. | upheld | S2's simplified initial whole-Spec review covers any candidate before a completed round, including this case. |
| Mechanics | minor | Pre-existing work can lack a task owner for a carry check. | upheld | S3 gives checks without an active task owner to the sub-lead. |

### Round 3 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics), cross-family: yes.

**Input:** `f21144c5d`. **Outcome:** clean.

**Changed since Round 2:** S2 simplifies the scope until the first completed round. S3 gives unowned checks to the sub-lead. S4 orders pending plan changes before approval and build acceptance.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | Exercise restart with an earlier pull-back and an already answered capped approval. | check-once-built | Check Once Built #1. |
| Mechanics | minor | Exercise a Skip build with a carried check and no worker task. | check-once-built | Check Once Built #2. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky. Enforce the round budget, changed scope, triage, and capped approval | `protocol/app/lead.md` | Standard (gemini-4-hydrogen) | wc-d133c54fbc52-worker-4 | `git diff --check`, targeted protocol tests, branch scope inspection | done |
| T2 | tricky. Align reviewer, realism, sub-lead, and PLAN template | `protocol/app/{reviewer,realism,sub-lead}.md`, `protocol/templates/PLAN.md` | Standard (gemini-4-hydrogen) | wc-d133c54fbc52-worker | `git diff --check`, targeted protocol tests, rendered template inspection | done |
| T3 | tricky. Update the matching guide and add focused protocol tripwires | `docs/guide/{README,review-and-verification}.md`, affected source citations under `docs/guide/`, `viewer/test/protocol-rules.test.js` | Standard (gemini-4-hydrogen) | wc-d133c54fbc52-worker-5 | `node --test viewer/test/protocol-rules.test.js`, `git diff --check` | done |
| T4 | tricky. Repair the four lead restart-route gaps | `protocol/app/lead.md` | Standard (Gemini 4 Hydrogen) | wc-d133c54fbc52-worker-7 | Targeted protocol tests, legacy and capped restart traces | done |
| T5 | tricky. Require decomposition before a zero-task restart can finish | `protocol/app/sub-lead.md` | Standard (Gemini 4 Hydrogen) | wc-d133c54fbc52-worker-6 | Targeted protocol tests and Skip restart traces | done |
| T6 | tricky. Preserve current review decisions while their press is queued | `protocol/app/lead.md` | Standard (Gemini 4 Hydrogen) | wc-d133c54fbc52-worker-8 | Targeted protocol tests and review-decision replay | done |
| T7 | tricky. Recover legacy review cards and committed split or discussion follow-ups | `protocol/app/lead.md` | Standard (Gemini 4 Hydrogen) | wc-d133c54fbc52-worker-9 | Protocol tests and controlled legacy, split and discussion traces | done |

## Log

- Ready check: the hub and machine answered, the Codex lead is ready, and Codex preflight passed. The app rechecks the service version and login on Start building.

- 2026-12-06 — Choice: T2, PLAN template: placed the fixed Input and State record below Lanes and marked the first round as an initial whole-Spec review.
- 2026-12-06 — T2 accepted (band: self): compared c6a725b6d with the brief and S1–S4, and reran the protocol tripwires (59 passed) and whitespace check.
- 2026-12-06 — Integration clarification: one build-check gate covers every verification level, with row-ID evidence for the current build and Skip-specific handling of failed checks.
- 2026-12-06 — T1 retry after self review: the restart fallback could enter the cap path after a clean eighth round; stale mockup approval, legacy completion, and accepted-build recovery need explicit ordering.
- 2026-12-06 — T3 retry after self review: first pass used the earlier lead and sub-lead text. Align the source pointers and tripwires with the final branches and explain normal approval after a clean eighth review.
- 2026-12-06 — Choice: T1, cap question: named the second option Pause review.
- 2026-12-06 — Choice: T1, restart: a change that reopens an unfinished fixed-input round abandons its reservation and retains the spent number.
- 2026-12-06 — Choice: T1, legacy history: a started marker alone does not show completion. Use durable triage or completion evidence.
- 2026-12-06 — T1 accepted (band: self): rechecked 790be3830 against the focused retry brief and S1–S4, including retained normal approval after a clean eighth round, stale approval restart ordering and durable build acceptance. Protocol tripwires: 59 passed. Whitespace check passed.
- 2026-12-06 — Integration clarification: persisted a candidate pause across restart, separated reservation resumption from allocation, and kept Deferred findings and untriaged legacy reports from deciding clean completion.
- 2026-12-06 — Choice: T3, guide sources: updated shifted sub-lead and template pointers in the guide alongside the lead references.
- 2026-12-06 — Choice: T3, protocol tests: used whitespace-tolerant anchors to keep the regression checks focused on role contracts.
- 2026-12-06 — T3 accepted (band: self): compared e10a85589 with S5 and the final guide sources, aligned two assertion anchors with the subsequent integration clarification, and reran the combined protocol suite (63 passed) and whitespace checks.
- 2026-12-06 — Full verification attempt 1 found five reachable restart gaps on 47ed996fc. Recorded evidence and repair tasks in REMEDIATION-1.md.
- 2026-12-06 — Choice: T5, restart: placed the decomposition check in reconciliation and named completed decomposition in the Skip completion predicate while retaining guide locations.
- 2026-12-06 — T5 accepted (band: self): 63 protocol tests pass. Walked through restart before decomposition and the valid zero-task Skip path.
- 2026-12-06 — T4 accepted (band: self): checked all four restart paths with the app contracts, the preserved soft-check-in and legacy round rules, 63 passing protocol tests, and updated guide source locations.
- 2026-12-06 — Full verification attempt 2 confirmed four earlier repairs and found that a below-cap review decision could be reissued before an already-answered card press arrived. Recorded the remaining gap in REMEDIATION-2.md.
- 2026-12-06 — Choice: T6, review decisions: record intent and receipt in PLAN.md and link the committed decision to its card ID, using existing card types and the Decision Log.
- 2026-12-06 — Choice: T6, Talk about it: keep the fork pending through restart until its follow-up question is settled.
- 2026-12-06 — T6 accepted (band: self): isolated app confirmed Keep going and Keep it here replay after the answered snapshot. The role walkthrough preserves the choice and consumes its delivered response once. All 63 protocol tests and whitespace checks pass.
- 2026-12-06 — Full verification attempt 3 confirmed the continuation for newly recorded review cards and found legacy receipt recovery and split/discussion follow-up gaps. Recorded them in REMEDIATION-3.md.
- 2026-12-06 — T7 accepted (band: self): legacy card recovery uses restart history, a committed split reuses its child, and a committed discussion keeps one pending follow-up. Integration uses the available card receipt and resumes accepted follow-ups before normal review or capped closure. All 63 protocol tests and whitespace checks pass.
- 2026-12-06 — Full verification passed at af6bd186b1ebd7ade7bbbc62348e5e4c23e4225e. Attempt 4 passed, eight non-browser suites passed, and the three Firefox failures reproduced at the comparison commit. Both Check Once Built rows have controlled evidence in COMPLETION.md.
