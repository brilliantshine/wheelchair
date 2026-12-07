---
slug: cap-plan-review
status: ready-for-review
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

### S1. Eight rounds total

- In `protocol/app/lead.md`, give each thread at most eight distinct numbered plan-review rounds. Use the highest round that has started, restored from the saved Review Rounds history and available review progress/session evidence. Persist a started-round entry and the reviewed Spec revision in PLAN.md before launching the first reviewer for that round. A commit identifier for the input Spec may predate the commit that stores the round entry. A legacy template's unfilled example heading alone does not establish a started round. A plan already at or above eight may finish triage for a recorded result, but starts no new round.
- Keep round numbers through user decisions, splits in the parent, plan changes, return from approval, and lead restarts. A new thread has its own count. Replacing a dead or setup-blocked reviewer for an unfinished round within the cap uses that same number and same review input. Keep the existing repo-law exception and hub retry rules. A completed round cannot be reopened or rerun to review fresh edits. Preserve pending changes for the next numbered round or, at the cap, the cap path.
- Keep the existing soft check-in after three unclean triaged rounds since the last user decision, and its split precedence, while another numbered round is available. A user response resets only the check-in interval. At the cap, the cap path takes precedence over any soft check-in, including an already open opt-in to another round. Apply the cap before reviewer starts from every path, including after an approval reopened the Spec and on restart.

### S2. Review the changes after round one

- Update `protocol/app/lead.md`, `reviewer.md`, and the PLAN template. Review the whole Spec in round one. Thereafter give reviewers a saved before/after Spec reference or an explicit diff and identify the changes in the round entry. Use the actual last reviewed Spec, including edits made after approval. Where a legacy plan lacks recorded refs, recover the prior snapshot from its saved history and use an explicit changed-sections diff if Git refs cannot be used.
- Reviewers can read unchanged text and source for context and evidence. Later findings must be caused by a change in scope, such as a changed rule contradicting an unchanged one, or be a check that a previous round's requested edit landed where the change said it did. No pass over unrelated settled sections. The lead records and dismisses out-of-scope findings. Preserve the standing duty to surface concrete always-fixed problems if directly encountered, without widening the next brief or using this as a reason to search unrelated areas.

### S3. Route implementation questions to build

- In `protocol/app/realism.md`, define the boundary. When the Spec gives an implementable expected behavior, use Check Once Built for plausible timing, event-ordering, and provider interactions whose outcome depends on the implementation. Write each row as a scenario and observable expected outcome drawn from the Spec. A real missing or contradictory design rule stays a Spec finding. The number of events alone does not make a race rare or serious. Use Accepted Risks for genuinely rare cases under the existing realism bar, including unlikely chained races, and minor for concrete issues with small outcomes. A blocking or major finding must show how the Spec itself permits a serious failing outcome under current severity and realism rules. Preserve the existing always-fixed and pulled-back rules, including concrete serious design failures and required validation.
- Update lead and reviewer triage, the PLAN template, and the sub-lead's task briefing. Use the existing table shape and existing `Check once built:` finding prefix and verdict. Record the scenario and expected outcome in the existing text field. Keep those rows uncounted for clean review and deduplicate them on re-review. Assign every applicable row to a build task as a concrete check, using the worker's task checks and completion evidence. Existing rows already superseded by Accepted Risks or Deferred follow the current verifier exclusions, with current mandatory checks preserved. Full and Quick still ask verifiers to check the rows on the finished code, and Skip still runs the task checks without starting a verifier. The sub-lead follows existing remediation or escalation if a required task check cannot pass.

### S4. Finish review at the cap

- A clean round goes to normal approval, including round eight. If review would need another round once the cap is reached, triage available findings and resolve concrete Spec defects with focused edits. Settled behavior and explicit acceptance criteria are required. Get one user decision at a time for true design forks. For unresolved blocking or major defects, a mandatory fix, or a material redesign that would require fresh design review, keep the thread at review and offer a concrete resolution, a narrower split where applicable, or pausing. The option to move to build is unavailable while any such issue remains. Closing a card, typing to keep going or returning from approval cannot open a ninth round.
- Once the final Spec can be implemented safely, post an existing question card with **Move to build** as the option label. Its consequence says that open implementation checks go to Check Once Built and Start building still needs the Ready check and a separate press. List the remaining checks plainly, with a link to PLAN.md. Offer a pause option. If no implementation checks remain after resolving the design, the same choice proceeds with none carried. Use this cap choice only for a path that would otherwise require an additional review round.
- On a current, explicit answer to proceed, save a Decision Log entry recording capped review, the final reviewed/target Spec revision, and any carried row IDs. Commit the carry rows and decision with the final plan, then use the existing approval step with the closing record; do not post a clean-round result for an unclean round. If a review progress card is still pinned, retract it when entering approval rather than relabeling the result. A pause keeps work in review and clears its waiting flag. Save enough state for restart to reuse the open card or apply its answer once. A changed scope, expected result, or list of carry items invalidates the earlier cap choice before build; withdraw a stale question or approval, apply the cap again to the current candidate, and avoid replaying the old answer. Approval and normal Ready and Start building rules still apply.
- Keep the lead's split, approval, `status:`, and restart rules aligned with the cap. The same or higher round shown in a legacy plan has the same no-new-round treatment. Preserve the existing handling of approval presses when no cap choice is involved.

### S5. Keep the guide and checks current

- Update the review answer in `docs/guide/review-and-verification.md` and its index entry in `docs/guide/README.md` per CONTRIBUTING.md. Explain the hard total, diff scope, and conditional move-to-build choice. Update affected guide source locations.
- Update `viewer/test/protocol-rules.test.js` with focused regression tripwires that check the budget and re-entry rule, absence of the later whole-Spec pass, approval and Check Once Built handoff, and template alignment. These assertions guard the protocol text. In build verification, trace the two closure paths through the current card and role contracts, including an unclean eighth round, a legacy or restarted at-cap plan, and a real design blocker that must remain open.
- Targeted validation: `node --test viewer/test/protocol-rules.test.js` and `git diff --check origin/main...HEAD`.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-06

**Lanes:** gemini / gemini-4-neon (intent), gpt / gpt-6.2-sol (mechanics), cross-family: yes.

**Changed since the last round:** n/a (first round, whole Spec).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
