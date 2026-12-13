# Engineering pilot — an optional playbook for one feature trial

Read by the lead of a thread, only when the user asks to try the engineering pilot on that feature. It adds no role, setting, stage or gate: everything below runs through the roles and rules you already have. `<root>` is the Wheelchair root named in your starting instructions; this file is `<root>/protocol/app/engineering-pilot.md`, also from another project's checkout. Ordinary design comparison is described in `lead.md`; it does not require this exercise. A result from one feature is evidence for a later, separate adoption decision, nothing more.

## When to run it

- Run it for one planned feature that has a real design choice, such as where a rule shared by several entry points belongs, and a plausible small follow-up request.
- If the feature has no meaningful choice or no small follow-up, say it is a poor trial and keep the ordinary workflow. An ordinary feature the user did not opt in for never reads this file.
- Planning, plan review, approval, building and verification stay as `lead.md`, `reviewer.md`, `sub-lead.md` and `verifier.md` say. This file only adds the steps below.

## 1. Save the baseline

After idea confirmation and mapping, and before asking for engineering advice, commit to the feature's PLAN.md (with `wc.js git commit`):

- your initial approach, labelled an **estimate**, with the expected owners and affected paths or modules;
- one realistic follow-up request, with the expected behavior and the behavior that must be preserved.

Use that follow-up and scope for the whole trial. If later scope changes invalidate the comparison, report the trial as inconclusive.

## 2. Ask the specialist (planning assignment)

Start a planning assignment on the baseline commit and run its whole lifecycle (dispatch, end the turn, adopt or set aside, close, restart and failure handling) exactly as `lead.md` says under **Handing long planning work to a sub-lead** and **Planning assignments after a restart or succession**. Copyable brief:

```text
Slug <slug>. Read IDEA.md, MAP.md and PLAN.md at the input commit, including my saved initial approach (an estimate) and the follow-up request.
Question: where should <the behavior> live, and how should the modules be bounded?
Compare my initial approach with at least one credible alternative. Consider direct reuse, a small local restructuring and separate restructuring work, where each is credible.
Recommend an owner for the behavior and clear module boundaries. Explain the near-term trade-offs with file:line evidence. Tie every extensibility claim to the named follow-up or another concrete requirement.
Return text only, within the size limit; cut detail before reasons.
```

Then, as `lead.md` already requires, check the evidence yourself, record what changed or why the initial approach stands, close the assignment before approval, and write the Spec yourself. Put the promised boundaries in the Spec where the normal reviewers and verifier can assess them. The recommendation grants no approval and never goes to a reviewer or verifier as authority. Keep the initial approach, the recommendation and the adopted design all in the plan.

## 3. Plan the follow-up exercise

Before approval, plan the exercise as one more task in the build. Its deliverable is a recorded evaluation, which may be inconclusive. It runs after the normal implementation tasks are accepted and integrated. The build sub-lead starts one fresh worker (the ordinary worker role) from that integrated revision. The brief gives it the follow-up, expected behavior and preserved cases, the scratch and report boundaries and the normal project instructions. It leaves out the design notes and any hint where to look. The brief owns only the task report (`docs/plans/<slug>/reports/<task>.md`) on the branch.

The report-only evaluation below is what that worker does.

## 4. The evaluation (report-only)

**Discovery is source-only.** The worker exports a clean scratch copy of the integrated revision with no Git history, the feature's plan directory and other answer-bearing records removed, and source, tests and project routers kept. It reads the normal role and project rules first, and does not consult the live feature checkout, plan files, earlier agent output or chat. Before editing it records, in scratch, its first proposed owner and affected paths with source evidence, and discloses what it read and any exposure to the answer. Discovery is inconclusive if the worker saw the answer first or cannot say what it searched.

**The trial patch is isolated.** The worker makes the narrow change only in the scratch copy. Check commands must name that patched copy and use only isolated fixtures, profiles and service endpoints. It records the base commit, changed paths, commands and output. If the tooling cannot run the patched copy safely, or the evidence cannot be rerun, the affected check is **could not try**. The patch, temp data and any dependencies stay out of the feature branch.

**Preserve the evidence for review.** Give the build sub-lead the scratch evidence location and keep it accessible while they inspect the changed paths and rerun the checks. If inspection or a rerun is unavailable, the sub-lead records why. After that review, follow the normal stop and cleanup steps. Verify that the worker branch changes only the task report before merging.

**Scores.** The worker submits provisional outcomes for all three checks with its evidence or reasons. Use pass, fail or could not try. A provisional check it pass is pending the build sub-lead’s rerun.

| Check | Pass when |
|---|---|
| find it | the worker named the actual owner and affected paths without hints |
| change it | the trial achieved the request without repeating the rule across callers or changing unrelated behavior |
| check it | focused checks cover the changed behavior, the relevant callers and the cases that must stay the same, and both executions (worker's and sub-lead's) pass |

- A reproduced failure in a behavior check that actually ran is a **fail**.
- A fixture or runner that cannot start the checks, or two executions that disagree with the cause unresolved, makes check it **could not try**. Inability to execute is not a failed behavior.
- Any mark without enough evidence is **could not try**. Record the outcome and the known reason for each.

## 5. Accept the report, whatever the score

The build sub-lead checks that the report names the revision and the probe and gives all three provisional outcomes with evidence or reasons. Check that the report is the only changed branch path. Finalize the three scores after reviewing the available evidence and record them in the feature’s `COMPLETION.md`. Use trial commands as scoring evidence and close the evaluation when the report and branch boundary check out, including if a score is fail or could not try or a rerun was unavailable. Run the normal feature and integration checks as required.

- Follow the normal sub-lead recovery steps for a recoverable launch refusal. If launch is definitively refused or ordinary recovery ends without a usable report, record the reason and an inconclusive outcome in `COMPLETION.md` and close the evaluation as recorded. Run no substitute trial.
- **Unsafe or unexpected worker edits:** handle under the normal worker rules; merge no branch containing them.
- **Later remediation or integration changes the exercised owner, caller paths or focused checks:** mark the earlier result as applying only to its original commit, and report the final outcome inconclusive unless the evidence still applies.

## 6. Report and leave adoption open

Add a short pilot result to the feature's `COMPLETION.md` and summarize it in the thread ahead of merge. It names the follow-up, the three checks and their evidence, a concrete difference from the estimated initial approach, and the extra work the trial took. Separate observations of the built code from estimates about the initial design.

- **Success** is three passes plus a concrete improvement attributable to the advice.
- An equally workable initial approach, a missing comparison or an incomplete trial is no positive evidence. A complete trial with a failed check says which property fell short.
- Do not recommend a permanent role, setting or default from one feature. Further changes, such as a named role, need a separate decision.
