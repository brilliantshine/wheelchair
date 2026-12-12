---
slug: engineering-agent-pilot
status: verifying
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
| 5 | Keep the three checks discussed with the user: find the owner, try the change, and run targeted tests. | A trial edit tests the claim that the design makes a real follow-up easier. The evidence and extra effort both go in the result. | user |
| 6 | Make discovery source-only and verify trial evidence before worker cleanup. | An answer in the plan or an unrepeatable test run would make the score unreliable. | review-round-1 |
| 7 | Record an unavailable trial as a completed evaluation with an inconclusive outcome. | Optional evaluation should not block normal feature verification. | review-round-1 |
| 8 | Accept a fully recorded evaluation at any score. | The report is the deliverable. Failure or incomplete evidence is a result, while the normal feature checks stay required. | review-round-2 |

## Spec

```mermaid
flowchart TD
  A[Save the initial design and one follow-up request] --> B[Ask the specialist to compare designs]
  B --> C[Review and build the chosen design]
  C --> D[Give a fresh agent the follow-up to try]
  D --> E[Report what was easy and what the advice changed]
```

### 1. Publish an opt-in playbook

- Add `protocol/app/engineering-pilot.md` as the single source for this one-feature pilot. Register it in `protocol/app/AGENTS.md` as an optional playbook for this one feature trial, read by its lead when the user asks to try it.
- Add a short entry in `docs/guide/recipes.md` and index it in `docs/guide/README.md`. Give the user one line they can put in an ordinary feature request: “Use the engineering pilot for this feature and save the result with the plan.” Point the feature lead to `<Wheelchair checkout>/protocol/app/engineering-pilot.md`, which resolves from the lead role’s named Wheelchair root even in another project. Label the recipe as an invitation to one trial. Explain where the result will appear and that once this trial has a result, the recipe describes how it was run. Wider adoption is a separate decision.
- The branch adds documentation and plan records only. Keep role IDs, Settings, stage transitions, review independence, verification levels and default behavior as they work today. A new role, broad audit, or general refactor requires a separate decision.

### 2. Compare designs inside planning

- Use the pilot for one planned feature with a real design choice, such as where a rule shared by several entry points belongs. If the feature has no meaningful choice or no plausible small follow-up, explain that it is a poor trial and keep its normal workflow.
- After idea confirmation and mapping, and before asking for engineering advice, commit the lead's initial approach to the feature's plan. Record the expected owners and affected paths or modules, and one realistic follow-up request with expected behavior and behavior to preserve. Label the initial approach an estimate. Use the same follow-up and scope for the rest of the trial. If scope changes enough to invalidate that comparison, report it as inconclusive.
- Include a copyable planning assignment brief. Use the existing lead instructions for starting a planning sub-lead on the saved commit, receiving and closing the result, including any failure or restart handling. Ask the specialist to compare the initial approach with at least one credible alternative, recommend an owner for the behavior and clear module boundaries, and explain the near-term trade-offs with source evidence. Compare direct reuse, a small local restructuring, or separate restructuring work where those are credible. Tie extensibility claims to the named follow-up or another concrete requirement.
- The lead checks the evidence, records what changed or why the initial approach still stands, closes the assignment before approval, and owns the Spec. Put the promised boundaries in the Spec where the normal plan reviewer and verifier can assess them. A specialist recommendation grants no approval and never reaches the verifier as authority.

### 3. Test one future change on the built feature

- Plan the exercise before build approval. Its deliverable is a recorded evaluation, which can be inconclusive. Run it after the normal implementation tasks are accepted and their code is integrated. The build sub-lead starts one fresh worker from that integrated revision, with the follow-up request, expected behavior and preservation cases, the scratch and report boundaries, and normal project instructions. The brief leaves out the design notes and any hints about where to look.
- For discovery, the worker searches only a clean scratch export of the integrated revision with the feature's plan directory and other known answer-bearing records excluded and without Git history. Keep the source, tests and project routers needed for discovery. Read the normal role and project rules first. Do not consult the live feature checkout, plan files, previous agent output or chat for discovery. Record the first proposed owner and affected paths with source evidence in scratch before editing. Disclose what was read and any exposure to the answer. A discovery score is inconclusive if the worker saw the answer first or cannot establish what it searched.
- Try the narrow change in the scratch export. Check commands must explicitly target that patched copy and use only isolated fixtures, profiles and service endpoints where applicable. Record the base commit, changed paths, commands and output. Keep the scratch patch or patched copy accessible to the sub-lead until it inspects the changed paths and reruns the checks before stopping the worker and cleaning up. If the available tooling cannot run the patched copy safely or the evidence cannot be rerun, mark the affected checks could not try. Verify the worker branch contains only the ordinary task report before merging. Keep the trial patch, temporary data and any dependencies used by the trial out of the feature branch.
- Mark **find it**, **change it**, and **check it** pass, fail or could not try. Find passes if the worker identifies the actual owner and affected paths without hints. Change passes if the trial achieves the request without repeating the rule across callers or changing unrelated behavior. Check passes only when the focused checks cover the changed behavior, relevant callers and cases that must stay the same, and both executions pass. A reproduced failure in a behavior check that actually ran is a fail. If the fixture or runner cannot start the behavior checks, or the executions disagree and the cause remains unresolved, mark check it could not try. For any of the three scores, insufficient evidence means could not try. Record the outcomes and known reasons.
- The evaluation task validates the report and its boundary. The build sub-lead checks that the report identifies the revision and probe, records all three outcomes with evidence or reasons, and that the only changed branch path is the report. Trial commands provide evidence for scores. They are not required feature validation commands or prerequisites to closing the evaluation. Accept a complete report with a fail or could-not-try mark, including when the build sub-lead could not rerun a trial command. Record the final scores in the completion record.
- If launch is definitively refused, or ordinary recovery cannot produce a usable report, the build sub-lead records the reason and the inconclusive outcome in the feature's completion record and closes the evaluation as recorded. Do not run a substitute trial. Handle unsafe or unexpected worker edits under normal worker rules and merge no branch containing them. Normal feature and integration checks continue as required.

### 4. Report the result and leave adoption open

- Keep the lead's initial approach, the specialist's recommendation and the adopted design in the feature's plan. Add a short pilot result to the feature's completion record and summarize it in that thread ahead of merge. Name the follow-up, the three checks and their evidence, a concrete difference from the estimated initial approach, and the extra work the trial required.
- A successful trial has three passes and a concrete improvement attributable to the advice. An equally workable initial approach, a missing comparison, or an incomplete trial gives no positive evidence. A complete trial with a failed check reports which property fell short. The report distinguishes observations of the built code from estimates about the initial design. If later remediation or integration changes the exercised owner, caller paths or focused checks, mark the earlier result as applying only to its original commit and report the final outcome as inconclusive unless the evidence still applies.
- The current PR delivers the playbook. The result comes from the later feature trial. If the user wants to adopt it more widely, the evidence can guide a separate decision on a durable brief, broader verification guidance, or a named role.

### Validation for this change

- Run `npm --prefix viewer test -- test/protocol-rules.test.js`.
- Run `git diff --check <comparison-commit> HEAD`.
- Read the guide from its index and follow its opt-in line to the playbook. Walk the playbook with a small example of one rule shared by several callers. Confirm there is a saved initial design, a sourced comparison, source-only discovery on the integrated revision, checks against the isolated patched copy, and a report-only merge. Confirm the completion record handles unavailable checks, consistent test failures, worker and build-lead disagreement, and later changes to the exercised code. Walk an ordinary feature without the opt-in and a requested trial that cannot run. Confirm the standard planning, review, build and verification rules still apply. Use the walkthrough to validate the instructions. The actual feature trial is later.

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|

## Review Rounds

### Round 1 — 2026-12-11

**Lanes:** intent Claude Opus 5.5 and mechanics GPT-6.2 Sol. Cross-family: yes.

**Input:** `663e54f21fe58a188765d5963f754a77de774c0c`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Guide could read as a standing invitation after the one-feature trial. | upheld | Mark the invitation as a one-feature pilot and describe its completion and separate adoption decision. |
| Intent | minor | Trial edit and checks go beyond the trace stated in IDEA.md. | declined | IDEA.md sets the outcome, and the later user discussion about how to score ease established the find, change and check exercise. The trial is narrow and its extra effort is reported. |
| Intent | minor | The pilot path is ambiguous in a feature checkout for another project. | upheld | Give the lead a path relative to the canonical Wheelchair checkout. |
| Mechanics | blocking | The worker can see the answer in the feature plan during discovery. | upheld | Export source without answer-bearing plan records or Git history, and qualify a contaminated result. |
| Mechanics | blocking | The sub-lead cannot rerun a trial whose patch is absent from the worker branch. | upheld | Keep private trial evidence accessible until inspection and rerun, then merge only the report. |
| Mechanics | major | Default launch paths and data can exercise the wrong build or live services. | upheld | Explicitly run the patched copy with isolated state or report the check could not be tried. |
| Mechanics | major | An unavailable trial can leave an ordinary task unfinished. | upheld | Make a recorded evaluation the deliverable and let the sub-lead complete it as inconclusive when ordinary recovery cannot yield evidence. |
| Mechanics | minor | A later change can invalidate evidence from the trial commit. | upheld | Qualify the old evidence and require coverage of the final design before reporting success. |

### Round 2 — 2026-12-11

**Lanes:** intent Claude Opus 5.5 and mechanics GPT-6.2 Sol. Cross-family: yes.

**Input:** `74377ed268db6473ad8380b0afff520837da4355`. **Outcome:** unclean.

**Changed since Round 1:** Limit the recipe to one trial, give the feature lead the canonical Wheelchair path, isolate discovery and the trial patch, make the report reproducible, and record inconclusive outcomes when evidence is missing or stale.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | The router entry also needs the one-trial limit. | upheld | Carry the same one-feature wording into both entry points. |
| Intent | minor | “Completes the evaluation task itself” can imply the build lead performs the missing trial. | upheld | State that the build lead records and closes the inconclusive evaluation, with no substitute trial. |
| Mechanics | major | A complete, honestly inconclusive report can still stall the task when trial reruns are unavailable. | upheld | Validate report completeness and branch scope; use trial commands as evidence and close on any fully recorded outcome. |
| Mechanics | minor | A nonzero trial run or mismatched runs can be misread as a pass. | upheld | Require passing runs for a pass, record reproducible failures, and mark unresolved mismatches as could not try. |

### Round 3 — 2026-12-11

**Lanes:** intent Claude Opus 5.5 and mechanics GPT-6.2 Sol. Cross-family: yes.

**Input:** `ceed84ffcb37533620d83d2587c0c40a7cd53133`. **Outcome:** clean.

**Changed since Round 2:** Keep the one-feature limit in both entry points, accept honest incomplete reports without changing normal feature gates, and require passing executions for a passing check.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Mechanics | minor | Insufficient evidence could leave a find or change mark undefined. | upheld | Use could not try for any mark lacking evidence. |
| Mechanics | minor | Startup failures could be misreported as failed behavior checks. | upheld | Distinguish inability to execute from reproduced behavior failures. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|------------|------------|--------|
| T1 | tricky — Publish the opt-in engineering pilot and guide | `protocol/app/engineering-pilot.md`, `protocol/app/AGENTS.md`, `docs/guide/recipes.md`, `docs/guide/README.md`, task report | Standard (Claude Sonnet 5.5) | wc-b290a6881e3e-worker | Protocol rules, comparison diff check, documentation walkthrough | done |
| T2 | tricky — Clarify who finalizes trial scores | Playbook and guide citations, T2 report | GPT-6.2 Sol (build sub-lead) | wc-b290a6881e3e-sub-lead | Protocol rules, comparison diff, scoring handoff | done |
| T3 | tricky — Allow cleanup if a rerun is unavailable | Playbook and guide citations, T3 report | GPT-6.2 Sol (build sub-lead) | wc-b290a6881e3e-sub-lead | Protocol rules, comparison diff, unavailable rerun | done |
| T4 | tricky — Distinguish definitive refusal from a recoverable refusal | Playbook and guide citations, T4 report | GPT-6.2 Sol (build sub-lead) | wc-b290a6881e3e-sub-lead | Protocol rules, comparison diff, refusal walkthrough | done |

## Log

- 2026-12-11 — Choice: T1, guide: appended the recipe and index entry to the existing list and cited the playbook in the recipe.
- 2026-12-11 — Choice: T1, playbook: used six numbered sections and named the ordinary per-task report path for the later exercise.
- 2026-12-11 — Choice: T1, router: placed the entry before `aside.md`.
- 2026-12-11 — T1 accepted (band: self): read the diff and report, confirmed ownership and independently passed 78 protocol tests, the comparison diff check and the documentation walkthrough.
- 2026-12-11 — The app returned `hub unavailable` on the initial remediation launch and two retries using the same attempt ID. The build sub-lead made the three documentation clarifications in `dffa6f782` and reran the focused checks. The follow-up verifier remains independent.
