---
slug: engineering-design-guidance
status: implementing
created: 2026-12-13
---

# Compare designs when ownership is in question

**Idea:** [IDEA.md](IDEA.md). **Current workflow:** [MAP.md](MAP.md).

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Use Thorough mode for this patch. | The lead guidance and guide recipe can be reviewed together. | user |
| 2 | Put the trigger and plan record in the lead protocol and leave scratch evidence in the pilot playbook. | Putting both in the playbook would give a single reference but make routine advice harder to discover and blur the opt-in trial. A short rule next to the existing assignment needs cross-links but keeps each procedure with its reader. | defaulted |
| 3 | Use the existing Spec and Decision Log and check the promised design during normal review and verification. | A new plan section or gate would add steps for small fixes. The existing fields already distinguish the decision and rationale from the boundary an implementer and verifier must check. | defaulted |
| 4 | Use the plan review lenses as written and clarify the evidence for placement in verification. | The existing reviewer lenses already test simplicity and whether a promise can be verified. Behavior tests can pass even when a rule lives in the wrong module. | review-round-1 |

| 5 | Verify all callers covered by the Spec. | A caller can still enforce the old rule even when that file does not appear in the diff. | review-round-1 |

## Spec

```mermaid
flowchart TD
  choice{"Does the feature have a real ownership choice?"}
  choice -- No --> normal["Use the ordinary workflow"]
  choice -- Yes --> pilot{"Did the user opt into the scratch exercise?"}
  pilot -- Yes --> baseline["Save the initial estimate and follow-up"]
  pilot -- No --> compare["Compare credible designs"]
  baseline --> compare
  compare --> record["Record the choice and promised ownership"]
  record --> review["Review the plan independently"]
  review -- After build --> verify["Check the finished diff and covered callers"]
```

### S1. Design comparison in the lead protocol

Update `protocol/app/lead.md` alongside the existing planning assignment guidance. Teach the lead to use an existing bounded assignment when a planned feature has a consequential, credible choice about which module owns a rule or state, or how responsibilities divide across module boundaries. Use an established owner directly when the choice is clear, including fixes that touch several callers. Ordinary fixes follow their usual path. For an opted-in engineering trial, point to the playbook before assignment dispatch so the initial estimate and fixed follow-up are saved before any design advice arrives.

Brief the assignment with the question, constraints and relevant evidence. Ask for the simplest credible approach and at least one credible alternative, their ownership, caller responsibilities, near-term trade-offs and the recommendation with source evidence. Use a named requirement or realistic follow-up when a future-change claim matters. Consider keeping the current owner and moving the responsibility when both are credible. The lead checks the recommendation and records it, the alternative and trade-offs, and the reason for the adopted choice in the existing Decision Log. Put the promised owner, the caller paths or entry points covered, what those callers do and any relevant preservation constraints in the Spec, in terms an implementer can follow and a verifier can inspect. The lead owns the final choice even when it differs from the assignment's recommendation. Use the existing assignment lifecycle, approval and restart rules.

### S2. Ownership evidence in normal review and verification

The independent plan reviewer uses the existing lenses in `protocol/app/reviewer.md` to assess the lead's Spec, including whether the proposed owner suits the goal and whether the ownership promise can be checked. In `protocol/app/verifier.md`, add one clarification to the existing Spec checks: where the Spec promises ownership, cite finished diff or source evidence showing where the rule or state lives and how every caller covered by the approved boundary uses that owner, including callers with no diff. Passing behavior tests alone cannot establish placement. Use the existing checks for relevant behavior and the existing review scope, verification levels and gap handling.

### S3. Guide and optional exercise

Update the recipe in `docs/guide/recipes.md` and its entry in `docs/guide/README.md` so users can find ordinary design comparison guidance and request the stronger optional scratch exercise. Link the playbook and both Engineering pilot sections. Describe the three observed passes in each trial and the evidence limits: only the implemented designs were exercised, the initial designs were estimates, and neither pilot established time savings. A brief clarification in `protocol/app/engineering-pilot.md` should distinguish the now-documented ordinary comparison from opting into the full playbook. Keep the exercise's fixed follow-up, fresh worker, isolated scratch work, report-only output and scoring as written. Keep the `protocol/app/AGENTS.md` routing accurate if the playbook description needs adjustment. Fix affected guide source pointers. Scope ends at these protocol and guide documents plus ordinary thread records.

### Validation

- For S1–S3, run `npm --prefix viewer test -- test/protocol-rules.test.js`.
- For the S1–S2 role file changes, run `bash machine/test/run.sh machine/test/service.test.js machine/test/package.test.js machine/test/assistant.test.js`.
- For S1–S3, read the finished diff from the comparison commit using `git diff --check "$(git merge-base HEAD origin/main)" HEAD` and `git diff "$(git merge-base HEAD origin/main)" HEAD -- protocol/app docs/guide`. Walk through an ordinary fix with an established owner, a planned feature with two credible owners, and a feature opted into the scratch exercise. Check that the ordinary fix needs no assignment, the consequential ownership choice gets a design comparison without requiring a trial, and the opted-in feature saves its initial estimate and fixed follow-up before dispatching for advice. Confirm that the scratch exercise remains available for a qualifying feature with a real design choice and realistic follow-up. Walk through a missed migration where the finished diff adds the new owner and updates one caller but an unchanged caller within the approved boundary still enforces its own copy. The verifier should find and report it from the source even if behavior checks pass. Confirm the Decision Log and Spec tell a reviewer what to assess and a verifier what to find in the diff. Render the edited protocol files, guide index and recipe as Markdown using the repository rendering path or GitHub-compatible Markdown preview. Inspect the rendered instructions, headings, navigation and links. Check the relative links and updated source references against their targets, and read the two completion sections to verify the results and time-savings wording. Record evidence for each walkthrough in COMPLETION.md.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-13

**Lanes:** intent Claude Opus 5.5, mechanics GPT 6.2 Sol, cross-family yes.

**Input:** `c2129836a9f978891f8fde277eee6fab6e1634a8`. **Outcome:** unclean.

**Changed since Round N-1:** Initial whole-Spec review.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | S2 duplicated the existing reviewer and verifier checks. | upheld | S2 uses the existing reviewer lenses and limits the verifier edit to source or diff evidence for ownership. |
| Mechanics | major | Checking only touched callers can miss an old copy of the rule. | upheld | S1 names the covered callers. S2 checks all of them, and validation walks through a missed migration. |
| Mechanics | minor | Validation omitted the mapped machine tests and did not include the playbook in the protocol check. | upheld | Added all three targeted machine tests and extended the protocol check to S3. |
| Mechanics | minor | The normal dispatch trigger could skip the opted-in trial baseline. | upheld | S1 routes opted-in leads to the playbook before dispatch. The walkthrough checks that order. |
| Mechanics | minor | Validation omitted rendered guide output. | upheld | Added rendered inspection of the recipe and its navigation. |

### Round 2 — 2026-12-13

**Lanes:** intent Claude Opus 5.5, mechanics GPT 6.2 Sol, cross-family yes.

**Input:** `b9b1f057e0ed5f701981744a6b9518f9b9061bdd`. **Outcome:** clean.

**Changed since Round 1:** S1 names the covered callers and routes opted-in leads to the pilot baseline before dispatch. S2 relies on normal plan review and asks for source evidence across all covered callers. Validation adds the missed-migration scenario, mapped machine tests, opted-in ordering and rendered guide inspection.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | The walkthrough could make the optional exercise's availability check read as part of the missed-migration scenario. | upheld | Named the scratch exercise and placed its check next to the opted-in walkthrough. |

| Mechanics | minor | Rendered validation omitted the protocol files. | upheld | Inspect the rendered protocol edits alongside the rendered guide. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | Implement S1–S3 documentation and preserve guide references (tricky) | Approved protocol and guide documents, affected guide source pointers, reports/T1.md | Standard, gpt-6.1-terra | wc-9486a37a72bd-worker | Approved focused tests, Markdown and source checks | done |

## Log

- Approval readiness: the hub and machine answered, no planning assignment is live, and Codex login and preflight passed. Claude reported a signed-in session. The app rechecks machine version and account readiness when Start building is pressed.

- 2026-12-13 — Choice: T1, pilot playbook: kept the caution about adopting permanent workflow changes from one trial and updated the examples that ordinary guidance now covers.
- 2026-12-13 — Choice: T1, guide: kept the existing pilot recipe heading and anchor.
- 2026-12-13 — T1 accepted (band: self): reviewed all role and guide edits; 78 protocol and 255 machine checks passed on rerun. The Markdown preview and citation mapping passed. During integration, linked the ordinary rule directly from the recipe, cited the actual pilot result rows and trimmed blank diff context markers in the task report for a clean integrated diff.
