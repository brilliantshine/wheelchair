---
slug: repair-worker-admission
status: ready-for-review
created: 2026-12-12
---

# Let repair workers start during Full verification

**Idea** is in [IDEA.md](IDEA.md). The [map](MAP.md) traces the refusal before machine dispatch.

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough planning. | Keep the repair, rejection checks and Mockups resume steps together. | user |
| 2 | Use the committed task table during verification. | The sub-lead already commits it before dispatch. A pinned Verify card carries only verification progress. | defaulted |
| 3 | Commit each repair task before its first launch. | The failed-verification step creates repair briefs. Admission also needs the corresponding task rows in the plan. | review-round-1 |
| 4 | Recheck eligibility before a delayed first dispatch. | A quota wait or definitive receipt miss can outlast the task that authorized the reservation. An exact existing launch still reconciles under its original identity. | review-round-1 |
| 5 | Require exact predecessor task and build evidence for comparison replacements. | A dead checkout for another task cannot supply the new task's report. | review-round-1 |

## Spec

### 1. Prove repair eligibility from the current build

- Preserve ordinary comparison worker admission during Build and the existing standalone path. Once Verify progress is pinned for a comparison build, authorize fresh worker launches from the committed `Implementation Tasks` table in the active build's primary `PLAN.md` with `status: verifying`. Check the exact requested task ID and require `pending` or `in_progress`. Missing, ambiguous, malformed, unknown, completed and blocked task evidence refuses the start. An older Build card, a stale commit, a dirty file, or task data supplied in the launch request cannot authorize a repair.
- Obtain evidence from the authenticated owning machine against the current build sub-lead's registered primary checkout and committed HEAD. Use the existing comparison authority and plan-revision mechanisms where applicable. Reuse the task-table parser in `machine/lib/build-progress.js`, separating parsing from the Implementing-only progress publication and its display limits. Stay compatible with valid saved task tables, remote machines, and multi-repo builds whose plan lives in the primary checkout. Verify ownership and plan path before reading, and take the plan status and task lookup from one commit. Bound the read and distinguish temporary evidence unavailability from an ineligible task. Before reserving a new launch, check the same run, build approval and live starter still own it. Preserve the existing archive, freeze and launch fences.
- Keep exact replay and reconciliation tied to the saved request, starter, task and acceptance ID. Adopt an exact machine-confirmed start even if the task later changes. Before dispatch from a quota wait, or redispatch after the existing authenticated definitive receipt-miss checks, recheck the current build and task eligibility using the gate for the current stage. Use the existing Build task check while the build is still in Build and the committed task row once Verify is pinned, including for reservations made during Build. If they no longer authorize a start, settle the undispatched reservation as stopped with a durable refusal and clear its pending state so exact replay returns the same refusal. If evidence is temporarily unavailable, keep the existing reservation and identity retryable. An ambiguous receipt does not authorize dispatch or retirement.
- A fresh comparison replacement must pass current task eligibility and the existing stopped-worker, checkout and running-session checks. Before reusing a checkout, require the predecessor's saved comparison task and build to match the requested task and current build, in the same run and on the same machine. Use the saved evidence to support a legitimate replacement by the active successor sub-lead in that build. Refuse missing or mismatched predecessor identity. Keep the report binding between machine dispatch, worker result and checkpoint evidence intact. Verify progress stays pinned and carries no task rows.
- Update the FAIL step in `protocol/app/sub-lead.md` to add a `pending` row for each newly assigned remediation task and commit `PLAN.md` before its first dispatch. Use the same ID in the remediation brief, committed task row and `--task` argument. Retain the task ID on retry or replacement and commit the eligible state as required by the existing task lifecycle. Update the general comparison dispatch instructions to point to the committed row during verification.

### 2. Reproduce the refusal and verify the repair

- Extend the isolated HTTP launch fixture through accepted build, ordinary Build progress, Full verifier launch, and Verify fixing progress. Add and commit a new `pending` repair row as the FAIL step prescribes, then dispatch it by the same task ID. Show the refusal on the old gate and demonstrate launch through the same entry point with the fix. Keep Verify pinned across dispatch and acceptance. Exercise a blocked or completed task and a task absent from the current committed plan, including one that appeared pending in earlier evidence. Assert rejected fresh starts create no machine launch or worker reservation. Cover a valid already-verifying build after restart or upgrade without requiring a fresh Build card.
- Exercise exact replay after an unconfirmed receipt and a conflicting task on the same attempt. Show that a confirmed prior start still adopts its saved task and acceptance ID and that a definitive receipt miss rechecks eligibility before resending. Show a quota wait starts an eligible task and settles an ineligible one, with no machine start on a refused replay. Exercise rejection for a mismatched run, build, starter or predecessor task, plus a valid same-task replacement and its report provenance. Cover malformed or missing committed evidence and a temporary read failure. Put machine-side evidence tests at the authenticated boundary and fixture tests on the normal hub route.

Validation for §§1–2: `npm --prefix viewer test -- test/app-comparisons.test.js test/app-comparison-results.test.js test/app-comparison-rounds.test.js test/app-comparison-delivery.test.js test/app-comparison-fallback.test.js test/app-comparison-launch.test.js test/app-comparison-launch-integration.test.js test/app-comparison-publication-integration.test.js test/app-comparison-verifier-delivery.test.js test/app-comparison-workflow.test.js test/app-comparison-workflow-integration.test.js test/protocol-rules.test.js`

Validation for §§1–2: `bash machine/test/run.sh machine/test/service.test.js machine/test/comparison-authority.test.js machine/test/comparison-exact-entrypoint.test.js machine/test/comparison-fallback.test.js machine/test/comparison-launch.test.js machine/test/comparison-runtime.test.js machine/test/comparison-worker-cleanup.test.js machine/test/upload-source-integration.test.js`

### 3. Record the Mockups resume steps

- Add a short runbook under this plan. Start from `wc/4d7c0ee02ff3:docs/plans/mockups-popup/REMEDIATION-1.md` and its committed `PLAN.md` without merging that branch. After deployment, the active Mockups sub-lead checks the supported roster and its task rows, keeps Full verification and Verify progress, reconciles any existing attempt first, and resumes only the still-pending T2 and T3 using their saved briefs, provider and exact attempt identities where applicable. Document how to handle an unanswered receipt or a replacement owner and when to stop for an unresolved launch. Preserve the original verifier evidence and round. Missing verifier report recovery is a separate thread.

Validation: compare the instructions with the saved Mockups plan and remediation record and the retry rules in `protocol/app/sub-lead.md`. No live Mockups launch is required to verify this PR.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-12

**Lanes:** intent, Claude Opus 5.5. Mechanics, GPT-6.2 Sol. Cross-family: yes.

**Input:** `e5e92db4b450cbde64c5e4cfbac9a1da8384de96`. **Outcome:** unclean.

**Changed since prior round:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | FAIL creates remediation briefs without requiring task rows committed before dispatch. | upheld | Specify the required row and exact task ID in the FAIL step and regression flow. `protocol/app/sub-lead.md:440-447`. |
| Intent | minor | Suggested asynchronous task snapshots as a simpler evidence source. | declined | The existing machine path queues a card after commit and drains it asynchronously. Launch can precede delivery, or a previous pending status can outlive a completed row. Exact committed reads cover already-verifying builds without a new commit. `machine/service.js:5110-5118`. |
| Mechanics | blocking | FAIL omits the committed remediation row. | declined | Duplicate of the intent finding and fixed in the same Spec change. `protocol/app/sub-lead.md:440-447`. |
| Mechanics | blocking | A replacement can reuse a different task's checkout. | upheld | Match saved predecessor task, build, run and machine before checkout reuse. `viewer/app/sessions.js:3474-3497`. |
| Mechanics | major | A quota wait can outlast eligibility or remain waiting after refusal. | upheld | Recheck and durably settle refused undispatched starts. `viewer/app/sessions.js:942-971,3898-3910`. |
| Mechanics | major | A definitive receipt miss can resend a now-ineligible attempt. | upheld | Recheck eligibility before resend, keeping the exact confirmed-receipt path. `viewer/app/sessions.js:612-643`. |
| Mechanics | minor | Targeted checks omit mapped comparison coverage. | upheld | Include mapped viewer and machine comparison commands in §§1–2. `test-support/test-map.json:37-73`. |

### Round 2 — 2026-12-12

**Lanes:** intent, Claude preferred. Mechanics, different provider preferred.

**Input:** `56bcbb28e31891e0e23e68e257f28915a8bfd567`. **State:** reserved.

**Changed since Round 1:** FAIL step commits pending rows. Exact predecessor check. Delayed or receipt-miss first dispatch rechecks eligibility and settles terminal refusals. Added corresponding scenarios and mapped focused validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A delayed launch's task source is unclear if it was reserved during Build. | upheld | Use the existing Build task check while in Build and the current committed task row after Verify is pinned, including for a Build reservation. `viewer/app/sessions.js:942-971`, `viewer/app/comparison-workflow.js:38-40`. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
