---
slug: responsive-lead-planning
status: ready-for-review
created: 2026-12-08
---

# Keep the lead responsive during planning

**Idea:** [IDEA.md](IDEA.md)

**Map:** [MAP.md](MAP.md)

## Open Questions

## Watch List

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Let the sub-lead do lengthy planning work. The lead understands the design and owns decisions with Collin. | Collin wants to be able to redirect work without losing the lead's understanding of what is being built. | user |
| D2 | Use Thorough. | Cover ordinary changes of direction and recovery in this thread. | user |
| D3 | Give the existing sub-lead an explicit planning assignment, started separately from a build assignment. | The app must distinguish drafting from approved implementation. A fresh build session preserves the approval boundary. | defaulted |
| D4 | Give the drafting sub-lead a disposable snapshot and return its draft to the lead as a private result. | The lead retains sole ownership of the plan, and a draft is based on a known version that the lead can check. | defaulted |
| D5 | Prioritize already waiting user input over an unstarted draft notification. Keep the notice short. | A result should not force Collin to wait for another full planning turn before the lead sees a question or correction. | defaulted |
| D6 | Overlap with eb389bd51e6a: Keep the plan as it is. Both threads will edit the lead and sub-lead guidance. The other thread covers verification and publication, including restart after a trusted build result and `status: done`. This thread covers planning and starting the build. (overlap card 23b1cffa-61bb-4908-90c8-f078d77ebe02) | The two changes concern different stages and can proceed in parallel. | user |

## Spec

### S1. Assign long planning work in the background

- Once IDEA.md is confirmed and PLAN.md exists, the lead can start a sub-lead for a bounded planning assignment. Use it for substantial option analysis, first drafts, or substantial revisions after decisions or review triage. The lead owns idea and scope confirmation, open questions, decisions, independent review, triage verdicts, the canonical Spec, and the decision to show it for approval. The lead directly handles quick decisions and small edits. After dispatch, it ends its turn when it has no immediate user-facing work, including while the sub-lead is still starting or running. The user can continue writing to the lead.
- Extend the sub-lead start operation with an explicit planning purpose and the committed input revision. The current lead may start it in `planning` or `ready-for-review`. During review it may investigate findings or propose edits on the reserved input, but adoption waits for the review rules to allow edits. Start from saved IDEA.md, MAP.md, PLAN.md, and the assignment's named references. Use the same role settings as a sub-lead and a purpose-specific starting protocol. Show the assignment under its descriptive title in Agents. An unsupported machine must refuse this purpose before launching anything. The lead can keep planning directly if a drafting assignment cannot run.
- Keep purpose and input with the session through admission, waiting, retry, and restart. The machine provisions a detached disposable snapshot using the existing verifier-checkout pattern, including the member repos for a multi-repo thread. It snapshots the named primary revision and records the member revisions at assignment admission. The assignment may inspect code and draft recommendations. It cannot dispatch child sessions, use workspace-changing app commands, emit build or review progress, or report build success. Drafting uses the disposable checkout, and canonical plan files remain lead-owned. Follow existing checkout cleanup after stop and cover partial setup failure.
- Reuse one live sub-lead slot per thread. Finish or stop drafting before opening an approval card. A build uses a fresh sub-lead after Start building, with the existing build rules and evidence. A planning session, queued start, result, or stop never counts as build acceptance, build ownership, or verified build evidence. Existing sub-lead starts without a planning purpose retain their existing meaning. Apply the purpose check to role prompts, readiness and resume checks, progress and result admission, and build handoff attribution.

### S2. Return a draft and keep the lead in charge

- Use a private `result` with `task: planning`, a short one-line summary, and the existing `report` field for the suggested wording, trade-offs, and file references. A successful result has a report of at most 24 KiB as UTF-8 and identifies the saved assignment through its session; a blocked result explains what stopped it. A planning session cannot submit an implementation commit through this result. Persist the result with the assignment's purpose and input before acknowledging it. Use the existing private result routing, with a short notification carrying the result ID and a lead-only same-thread lookup of the recorded report and input. A replacement lead can retrieve the same material without the draft checkout. Browser conversation and follow-through treat the report as internal material.
- Select ready user messages and user card answers ahead of an unstarted planning-result notification. Preserve their own order and the order among ordinary entries. Preserve restart context, existing priority rules, and any entry whose dispatch has already begun or is unresolved. Leave ordinary Send's active-turn admission and provider delivery unchanged. Deduplicate the notification on replay, and let the lead handle a single returned draft per notification while keeping longer research and drafting in background assignments.
- Before adopting any part of a draft, the lead reads the current idea, relevant decisions, and the report itself, and checks source evidence for design claims it relies on. The draft is advice; only the lead updates the actual Spec and Decision Log or asks a question. It should be able to explain the draft's effect on the user, why it fits the agreed idea, and what changes if the user redirects it. If the draft disagrees with the agreement, bring the conflict to the user only when a real decision is needed. Keep the draft and internal discussion out of the user's chat; the lead communicates the resulting proposal or choice in its own words through the existing workflow.

### S3. Corrections and recovery

- A correction that changes the work is recorded in the idea or decision log under the existing scope rules. Supersede an affected assignment and, if substantial drafting is still needed, request a replacement against the new input. Before accepting a result, reconcile its assignment against current plan status, relevant IDEA.md and PLAN.md content, and any pending scope decision. A result for an invalidated assignment cannot update the plan. The lead can use still-relevant factual evidence after checking it against current source. It may continue or restart an assignment for an unrelated change without discarding relevant work.
- On lead restart or succession, identify the planning assignment by its saved purpose, input, and attempt. Reattach to a live assignment, use an already saved result, or retry a lost assignment only after confirming the previous attempt ended without a usable result. A late result cannot reopen a closed or superseded assignment. Losing a draft never loses a committed decision. Resume the existing mode, review, and approval rules from canonical state. A stop, archive, or handoff uses the existing child lifecycle and cannot leave a drafting checkout attached to a finished thread.

### S4. User guide and validation

- Update the workflow and role guides and their index entries, and maintain affected role and code routers. Explain that the lead can answer while delegated planning runs, and continues to own the design and user decisions.
- Target the existing app session, role/card, restart, and build-handoff fixtures with `npm --prefix viewer test -- test/app-hub.test.js test/app-restart-routing.test.js test/app-follow-through-r18.test.js test/protocol-rules.test.js`. Add coverage for purpose admission, legacy-build separation, result replays, waiting user messages and card answers winning over unstarted notices, correction before result, restart before and after a result, and delivery guards. Add and run `node --test machine/test/planning-sub-lead.test.js` for detached snapshot launch, purpose-specific starting instructions, and cleanup. Validate both single- and multi-repo starts in those fixtures.
- Exercise the user experience in an isolated thread with an intentionally slow planning draft. While it is running, send a question and see the lead answer before the result is released. Correct a substantive requirement before releasing a draft against the old input. The lead should explain the effect of the correction, keep the old draft out of the canonical plan, and obtain a current proposal before review. Repeat across a lead restart and verify build starts only after its own approval. This checks responsiveness and understanding in addition to queue and role mechanics.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-08

**Lanes:** intent and mechanics requested. Actual providers recorded after dispatch.

**Input:** `ae7a65bdf8a9096d24df27e1bf353647a6a8ddf9`. **State:** reserved.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|

## Prior Work

| Spec item | State | Evidence (file:line) | Confidence |
|-----------|-------|----------------------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
