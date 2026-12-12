---
slug: engineering-agent-pilot
status: ready-for-review
created: 2026-12-11
---

# Engineering advice in planning

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

None.

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| 1 | Try engineering advice on one ordinary planned feature. Keep the workflow and leave a wider audit for separate work. | A concrete change gives us a way to judge whether the advice pays off. | user |
| 2 | Use Thorough for this plan. | Planning continued without a mode selection. | defaulted |
| 3 | Publish a manual, opt-in playbook using existing roles. | One pilot can test the engineering brief before adding role, settings or runtime code. | defaulted |
| 4 | Use a planning assignment for the recommendation and a fresh worker for the follow-up exercise. | The planning assignment has a recorded input and result. A worker can make a disposable change without asking the independent verifier to edit the project. | defaulted |

## Spec

### 1. Publish an opt-in playbook

- Add `protocol/app/engineering-pilot.md` as the single source for this one-feature pilot. Register it in `protocol/app/AGENTS.md` as an optional playbook read by a feature lead when the user asks to try it.
- Add a short entry in `docs/guide/recipes.md` and index it in `docs/guide/README.md`. Give the user one line they can put in an ordinary feature request: “Use the engineering pilot for this feature and save the result with the plan.” Point the feature lead to the playbook by repository-relative path and explain where the result will appear.
- The branch adds documentation and plan records only. Keep role IDs, Settings, stage transitions, review independence, verification levels and default behavior as they work today. A new role, broad audit, or general refactor requires a separate decision.

### 2. Compare designs inside planning

- Use the pilot for one planned feature with a real design choice, such as where a rule shared by several entry points belongs. If the feature has no meaningful choice or no plausible small follow-up, explain that it is a poor trial and keep its normal workflow.
- After idea confirmation and mapping, and before asking for engineering advice, commit the lead's initial approach to the feature's plan. Record the expected owners and affected paths or modules, and one realistic follow-up request with expected behavior and behavior to preserve. Label the initial approach an estimate. Use the same follow-up and scope for the rest of the trial. If scope changes enough to invalidate that comparison, report it as inconclusive.
- Include a copyable planning assignment brief. Use the existing lead instructions for starting a planning sub-lead on the saved commit, receiving and closing the result, including any failure or restart handling. Ask the specialist to compare the initial approach with at least one credible alternative, recommend an owner for the behavior and clear module boundaries, and explain the near-term trade-offs with source evidence. Compare direct reuse, a small local restructuring, or separate restructuring work where those are credible. Tie extensibility claims to the named follow-up or another concrete requirement.
- The lead checks the evidence, records what changed or why the initial approach still stands, closes the assignment before approval, and owns the Spec. Put the promised boundaries in the Spec where the normal plan reviewer and verifier can assess them. A specialist recommendation grants no approval and never reaches the verifier as authority.

### 3. Test one future change on the built feature

- Plan the exercise before build approval. After the feature code is integrated, the build sub-lead starts a fresh worker from that integrated revision with only the follow-up request, its expected behavior and preservation cases, an isolated exercise boundary, the report path, and normal project instructions. Do not pass the engineering recommendation, its source hints, or the initial design.
- The worker first records where it thinks the rule lives and which routes call it, with source references. It then tries the narrow change and runs focused checks on a disposable copy inside its session scratch area. Name the integrated commit, exact files the trial patch touched and executable check results. Only the normal reports file can be committed and merged into the feature branch. The trial patch and temporary data stay out of the feature, its PR and the user's live environment.
- Score **find it**, **change it**, and **check it** as pass, fail or could not try. Find passes if the worker identifies the actual owner and affected paths without hints. Change passes if the trial changes the intended behavior without repeating the rule across callers or altering unrelated behavior. Check passes if focused checks cover the changed behavior, relevant callers and expected cases that must stay the same. Record supporting evidence for each mark. If the worker cannot run or the evidence is incomplete, record what happened and call the trial inconclusive.
- The existing build sub-lead reviews the report. Normal verification checks the feature at the chosen verification level and checks any design claims the verified Spec makes. Treat the trial result as evidence about the design and cost of the pilot. Follow the existing gates for actual feature defects.

### 4. Report the result and leave adoption open

- Keep the lead's initial approach, the specialist's recommendation and the adopted design in the feature's plan. Add a short pilot result to the feature's completion record and summarize it in that thread ahead of merge. Name the follow-up, the three checks and their evidence, a concrete difference from the estimated initial approach, and the extra work the trial required.
- A successful trial has three passes and a concrete improvement attributable to the advice. An equally workable initial approach, a missing comparison, or an incomplete trial gives no positive evidence. A complete trial with a failed check reports which property fell short. The report distinguishes observations of the built code from estimates about the initial design.
- The current PR delivers the playbook. The result comes from the later feature trial. If the user wants to adopt it more widely, the evidence can guide a separate decision on a durable brief, broader verification guidance, or a named role.

### Validation for this change

- Run `npm --prefix viewer test -- test/protocol-rules.test.js`.
- Run `git diff --check <comparison-commit> HEAD`.
- Read the guide from its index and follow its opt-in line to the playbook. Walk the playbook with a small example of one rule shared by several callers. Confirm there is a saved initial design, a sourced comparison, a blind trial from an integrated revision, three reportable checks, and a report-only merge. Walk an ordinary feature without the opt-in and a requested trial that cannot run. Confirm the standard planning, review, build and verification rules still apply. Use the walkthrough to validate the instructions. The actual feature trial is later.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-11

**Lanes:** intent Claude Opus 5.5 and mechanics GPT-6.2 Sol. Cross-family: yes.

**Input:** `663e54f21fe58a188765d5963f754a77de774c0c`. **State:** reserved.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Guide could read as a standing invitation after the one-feature trial. | upheld | Mark the invitation as a one-feature pilot and describe its completion and separate adoption decision. |
| Intent | minor | Trial edit and checks go beyond the trace stated in IDEA.md. | declined | IDEA.md sets the outcome, and the later user discussion about how to score ease established the find, change and check exercise. The trial is narrow and its extra effort is reported. |
| Intent | minor | The pilot path is ambiguous in a feature checkout for another project. | upheld | Give the lead a path relative to the canonical Wheelchair checkout. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|

## Log
