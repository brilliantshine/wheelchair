---
slug: repair-worker-admission
status: verifying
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
| 6 | Use the split-quota machine's exact receipt and retirement contract for repair recovery. | An unavailable or in-flight receipt cannot prove a frozen dispatch is safe to resend or close. | review-round-2 |
| 7 | Establish older worker ownership from the owning machine's exact receipt. | Saved comparison workers can lack a per-session machine field while still having a valid checkout and launch record. | review-round-2 |
| 8 | Use the exact current run and build to resolve an absent worker machine field. | Handoff creates a new run. The existing owning-machine check still verifies whether the saved checkout is occupied. | review-round-3 |
| 9 | Split recovery of saved, unresolved machine dispatches and their prepared checkouts into the dependent follow-up. | The Mockups attempts ended before dispatch. This plan still covers admission for new and undispatched waiting starts, exact confirmed replay, and checkout ownership on replacement. Cards `a6154361-f903-493e-b6c6-a791edde49d1` and `d26e3da2-9385-4dd1-a11f-938e461baf65`, Round 3. | user |
| 10 | Apply decision 4 only to waits without a saved dispatch. Decisions 6 and 7 are superseded by decisions 9 and 8, respectively. | The follow-up owns definitive receipt-miss resends and split-quota retirement. Current-run evidence and the occupancy check establish older worker ownership here. | review-round-4 |

## Spec

```mermaid
flowchart TD
    Request["The build requests a worker during Verify"] --> Plan["Read the current build's saved tasks"]
    Plan --> Check{"Does the active build own an eligible repair task?"}
    Check -->|Eligible| Launch["Start the worker and bind its report to the task"]
    Check -->|Ineligible| Refuse["Refuse the launch before starting a worker"]
```

### 1. Prove repair eligibility from the current build

- Preserve ordinary comparison worker admission during Build and the existing standalone path. Once Verify progress is pinned for a comparison build, authorize fresh worker launches from the committed `Implementation Tasks` table in the active build's primary `PLAN.md` with `status: verifying`. Check the exact requested task ID and require `pending` or `in_progress`. Missing, ambiguous, malformed, unknown, completed and blocked task evidence refuses the start. An older Build card, a stale commit, a dirty file, or task data supplied in the launch request cannot authorize a repair.
- Obtain evidence from the authenticated owning machine against the current build sub-lead's registered primary checkout and committed HEAD. Use the existing comparison authority and plan-revision mechanisms where applicable. Reuse the task-table parser in `machine/lib/build-progress.js`, separating parsing from the Implementing-only progress publication and its display limits. Stay compatible with valid saved task tables, remote machines, and multi-repo builds whose plan lives in the primary checkout. Verify ownership and plan path before reading, and take the plan status and task lookup from one commit. Bound the read and distinguish temporary evidence unavailability from an ineligible task. Before reserving a new launch, check the same run, build approval and live starter still own it. Preserve the existing archive, freeze and launch fences.
- Before the first dispatch from a quota wait with no saved machine dispatch, recheck the current build and task eligibility using the gate for the current stage. Use the existing Build task check while in Build and the committed task row once Verify is pinned, including for a reservation made during Build. An undispatched wait that is no longer eligible settles as stopped with a durable refusal and cleared pending state. Temporary evidence unavailability keeps the reservation and its identity retryable.
- Preserve the existing exact replay path. An exact machine-confirmed start is adopted with its original request, starter, task and acceptance ID even if the task later changes. The dependent follow-up owns recovery of saved dispatches whose start has not been confirmed, including resends after a definitive receipt miss, retirement, split-quota re-placement and prepared checkout custody.
- A fresh comparison replacement must pass current task eligibility and the existing stopped-worker, checkout and running-session checks. Match the predecessor's saved task, build and local run to the current build. For these exact matches, treat an omitted per-session machine as the thread's owning machine, as for older sub-lead records. Refuse a conflicting explicit machine. The existing authenticated occupancy check still runs on that machine. This allows the active successor sub-lead to replace a same-task worker in the same build. Keep the report binding between machine dispatch, worker result and checkpoint evidence intact. Verify progress stays pinned and carries no task rows.
- Update the FAIL step in `protocol/app/sub-lead.md` to add a `pending` row for each newly assigned remediation task and commit `PLAN.md` before its first dispatch. Use the same ID in the remediation brief, committed task row and `--task` argument. Retain the task ID on retry or replacement and commit the eligible state as required by the existing task lifecycle. Update the general comparison dispatch instructions to point to the committed row during verification.

### 2. Reproduce the refusal and verify the repair

- Extend the isolated HTTP launch fixture through accepted build, ordinary Build progress, Full verifier launch, and Verify fixing progress. Add and commit a new `pending` repair row as the FAIL step prescribes, then dispatch it by the same task ID. Show the refusal on the old gate and demonstrate launch through the same entry point with the fix. Keep Verify pinned across dispatch and acceptance. Exercise a blocked or completed task and a task absent from the current committed plan, including one that appeared pending in earlier evidence. Assert rejected fresh starts create no machine launch or worker reservation. Cover a valid already-verifying build after restart or upgrade without requiring a fresh Build card.
- Exercise exact replay after an unconfirmed reply when the machine confirms the prior start, and reject a conflicting task on the same attempt. Verify the saved task and acceptance ID survive. Reserve undispatched quota waits during Build, then pin Verify before quota returns. A row that stays eligible dispatches with its original attempt and acceptance ID while Verify remains pinned. A row that conflicts with its prior eligible status stops durably, with no machine start on replay. Exercise rejection for a mismatched run, build, starter or predecessor task, plus a valid same-task replacement by the successor sub-lead when the saved worker record has no machine field. Check its checkout and report provenance. Cover malformed or missing committed evidence and a temporary read failure. Put machine-side evidence tests at the authenticated boundary and fixture tests on the normal hub route.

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

**Lanes:** intent, Claude Opus 5.5. Mechanics, GPT-6.2 Sol. Cross-family: yes.

**Input:** `56bcbb28e31891e0e23e68e257f28915a8bfd567`. **Outcome:** unclean.

**Changed since Round 1:** FAIL step commits pending rows. Exact predecessor check. Delayed or receipt-miss first dispatch rechecks eligibility and settles terminal refusals. Added corresponding scenarios and mapped focused validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A delayed launch's task source is unclear if it was reserved during Build. | upheld | Use the existing Build task check while in Build and the current committed task row after Verify is pinned, including for a Build reservation. `viewer/app/sessions.js:942-971`, `viewer/app/comparison-workflow.js:38-40`. |
| Mechanics | major | Split-quota recovery bypasses ordinary receipt-miss handling. | upheld | Distinguish exact, missing and unresolved receipts, recheck worker eligibility and use the atomic retire-or-adopt operation. Cover it in the launch fixture. `viewer/app/sessions.js:500-609`, `machine/service.js:1817-1857`. |
| Mechanics | major | A predecessor worker record can lack its machine field. | upheld | Verify its exact authenticated launch receipt and saved checkout on the owning machine. Exercise this record shape with a successor sub-lead. `viewer/app/sessions.js:1003-1025,3477-3497`, `machine/service.js:1747-1769`. |

### Round 3 — 2026-12-12

**Lanes:** intent, Claude Opus 5.5. Mechanics, GPT-6.2 Sol. Cross-family: yes.

**Input:** `46a0dce54d19e68ddabd94dfcba70a1c074ccc5a`. **Outcome:** unclean.

**Changed since Round 2:** Delayed launches use the task source for the current stage. Exact split-quota receipt states and shared atomic retire-or-adopt for ineligible saved dispatches. Exact machine receipt proves checkout ownership for older workers. Added corresponding tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A new receipt lookup for a worker with no machine field adds a network dependency to same-run replacement. | upheld | Use exact saved run and build as the legacy ownership proof, reject an explicit machine mismatch, and retain the existing owning-machine occupancy check. Handoff creates a new run. `viewer/app/sessions.js:1045,3477-3497`, `viewer/app/handoff-ops.js:167,414`. |
| Mechanics | major | Retiring a prepared worker after a restart can strand its checkout and block branch allocation. | upheld | Deferred to the user-approved dependent split, which owns prepared checkout recovery. `machine/service.js:1425-1434,1482-1489,1823-1846,2056-2059`. |
| Mechanics | minor | A quota-wait test entirely in Verify misses the transition from Build. | upheld | Require one Build reservation and a conflicting committed row after Verify is pinned. `viewer/app/sessions.js:947-968,3898-3908`. |

**Approved split handoff (Round 3):** interrupted repair worker launch recovery. Published by stub card `3a3d9ea7-1490-468b-85d6-fd1d40bccab7`. Exact saved question and child scope:

**Question receipt:** `a6154361-f903-493e-b6c6-a791edde49d1`.

```json
{"kind":"question","fits":"The repair can unblock new workers. Recovering a worker launch interrupted by a machine restart also needs checkout handling.","question":"Should interrupted-launch recovery ship separately?","options":[{"id":"split","label":"Split it off","consequence":"Ship repair admission here. Track recovery of interrupted starts and their prepared checkouts in a dependent thread."},{"id":"keep","label":"Keep it here","consequence":"Ship repair admission and interrupted-start recovery in the same pull request."}],"leaning":"split","why":"The Mockups retries were refused before any worker or checkout was created. They can resume once admission is fixed.","review_stub":{"type":"split","option":"split","stub":{"title":"Recover interrupted repair worker launches","summary":"Build on docs/plans/repair-worker-admission/PLAN.md. Finish recovery when Full verification repair worker dispatch was saved but its outcome is unresolved, including split-quota placement changes. Keep the exact attempt and report identity, recheck current eligibility before dispatch, and use machine retirement or adoption without losing a prepared checkout or blocking the next launch. Verify restart after preparation, preservation of predecessor-owned work, and successful fresh dispatch after retirement. Missing verifier reports remain separate.","depends_on_parent":true,"group":"4184cced"}}}
```

### Round 4 — 2026-12-12

**Lanes:** intent, Claude Opus 5.5. Mechanics, GPT-6.2 Sol. Cross-family: yes.

**Input:** `6c6519df5df403c61561e6ff42e191ab8752487e`. **Outcome:** clean.

**Changed since Round 3:** The user-approved split moves saved interrupted machine dispatch recovery and prepared checkout handling to a dependent follow-up. Ordinary admission, first dispatch from an undispatched quota wait and exact confirmed replay remain. Older worker ownership uses the exact build and local run with the existing owning-machine check. The fixture now covers quota wait across the Build-to-Verify transition.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Older decisions could lead to implementing receipt-miss resends or older worker receipt checks in this thread. | upheld | Append the scope correction and place receipt-miss resends explicitly in the follow-up. `viewer/app/sessions.js:660-663`. |
| Mechanics | minor | Only a refused Build-to-Verify quota wait was required explicitly. | upheld | Require a surviving Build reservation to dispatch with its original attempt and acceptance ID while Verify stays pinned. `viewer/app/sessions.js:947-968,3898-3908`. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: Authenticated committed repair evidence and machine boundary tests | machine/ and reports/T1.md | Standard (GPT gpt-6.1-terra, xhigh) | wc-d1a189c43e82-worker-9 | Spec machine validation | done |
| T2 | tricky: Hub admission, delayed first dispatch, replay and replacement ownership | viewer/app/ and focused viewer unit fixtures, excluding T3; reports/T2.md | Standard (GPT gpt-6.1-terra, high) | wc-d1a189c43e82-worker-6 | Spec viewer comparison commands excluding T3 and protocol | done |
| T3 | tricky: Normal HTTP Build-to-Verify regression, identity and report provenance | viewer/test/app-comparison-launch-integration.test.js and existing HTTP fixture helper if needed; reports/T3.md | Heavy (GPT gpt-6.2-sol) | wc-d1a189c43e82-worker-11 | npm --prefix viewer test -- test/app-comparison-launch-integration.test.js | done |
| T4 | tricky: Repair instructions, Mockups resume runbook and guide | protocol/app/sub-lead.md, docs/guide/ affected citations, MOCKUPS-RESUME.md and reports/T4.md | Standard (GPT gpt-6.1-terra) | wc-d1a189c43e82-worker-4 | Spec §3 source comparison and test/protocol-rules.test.js | done |
| T5 | Remap shifted guide source citations | docs/guide/ and REMEDIATION-1.md | GPT gpt-6.2-sol (sub-lead) | wc-d1a189c43e82-sub-lead | Scripted source remap and git diff --check | done |

## Log

- 2026-12-12 — Started the approved Full build from f5b06e94d and Start building card 06124f48-a834-427a-8fe7-094ed14aa9f2. Check Once Built has no additional rows.
- 2026-12-12 — T3 partial checkpoint (band: self): integrated the isolated old-gate reproduction at 14cfcb853. Fresh committed repair returned HTTP 409, worker task is not active. T3 remains pending until the complete HTTP scenarios pass with T1 and T2.
- 2026-12-12 — Choice: T3, HTTP fixture: use an isolated Git commit behind the machine evidence route double. T1 verifies the real authenticated machine boundary.
- 2026-12-12 — Choice: T4, runbook: stop for lead reconciliation when authoritative evidence cannot resolve an earlier launch.
- 2026-12-12 — Choice: T4, guide: extend the existing verification-gap answer and remap shifted protocol citations.
- 2026-12-12 — T4 accepted (band: self): verified the runbook against the saved Mockups plan and remediation record, read the protocol and guide diff, and reran 78 passing protocol checks.
- 2026-12-12 — T2 review (band: self): requested a revision to settle stale undispatched reservations durably, preserve the retired-dispatch path for the follow-up, and avoid repeated machine reads under launch admission.
- 2026-12-12 — T1 review (band: self): the partial result established the committed-read path and 270 passing tests. The retry completes boundary coverage and tightens ambiguous tables, primary checkout identity and temporary-read classification.
- 2026-12-12 — T3 review (band: self): the continuation passed 11 of 12 against initial T2. The lead confirmed the failing fixture must test a mismatched current starter. It had changed a valid predecessor's historical starter instead. Retrying T3 against revised T2.
- 2026-12-12 — Choice: T2, evidence handling: retry unproven successful responses as temporary failures and accept either Git object ID length.
- 2026-12-12 — Choice: T2, waiting state: identify a comparison wait by saved binding or report, recognize withdrawn split dispatches from retired dispatch records, and pass validated task eligibility only through an internal argument.
- 2026-12-12 — T2 accepted (band: self): reviewed the completed ownership and retry gate, and reran all 63 assigned viewer tests successfully.
- 2026-12-12 — T1 focused review (band: self): authenticated boundary coverage is complete. The remaining parser correction moves the progress card's title and ID display limits out of the evidence parser.
- 2026-12-12 — T2 cleanup: stopped the accepted replacement. A late follow-up commit based on the superseded historical-starter interpretation remains on its worker branch; it was not merged. The machine deferred that worktree's removal.
- 2026-12-12 — T3 review (band: self): retain the launch identity fence for stopped callers. Check the saved durable 409 in that case and assert 403 for an ended caller's replay. For live callers the same ineligible wait must replay the saved 409.
- 2026-12-12 — Choice: T1, machine read: enforce a shared eight-second Git deadline and preserve the 2 MiB committed blob limit. Treat a checkout resolving to an enclosing repository and a changing HEAD as unavailable.
- 2026-12-12 — Choice: T1, task table: reject additional pipe rows after the table ends and apply the progress card display limits only during Build progress publication.
- 2026-12-12 — Choice: T1, boundary fixture: use a 103-row table, a long task ID and objective, and a Git shim for read errors, HEAD movement and deadline.
- 2026-12-12 — T1 accepted (band: self): reviewed committed evidence, parser separation, and the authenticated boundary tests. The sub-lead reran all 270 requested machine tests successfully.
- 2026-12-12 — T3 retry (band: self): 16 of 17 passed, including every durable-refusal check. The fixture was comparing a complete raw session with a persisted session after unrelated normalization. The next brief narrows the restoration check to task, build, run and machine.
- 2026-12-12 — Choice: T3, HTTP fixture: use one-shot evidence responses, an isolated quota preload, a persisted Verify state without Build history and a saved successor. Compare only the relevant predecessor fields after saving.
- 2026-12-12 — T3 accepted (band: self): the worker passed all 17 HTTP checks and the sub-lead independently passed the complete 158-test viewer Spec command against the integrated production revision with the final fixture.
- 2026-12-12 — Integrated build checks passed. The requested machine suite passed 270 tests, the viewer suite passed 158 tests, and the merged HTTP fixture passed all 17 tests. Starting Full verification.
- 2026-12-12 — Full verifier 1 passed all functional checks and identified one required guide citation remap. T5 is pending for remediation 1.
- 2026-12-12 — T5 launch refused before reservation: the running hub on 3d1468b56 returned worker task is not active. The pending row was already committed and Verify is pinned. Requested lead authorization to integrate the citation-only repair directly.
- 2026-12-12 — T5 accepted: the lead authorized direct integration after the deployed gate refused the dispatch. Mapped 19 citations in five files from the comparison commit and matched the staged edits against the scratch review. The repair changes citations only.
