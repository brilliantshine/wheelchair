# Remediation 15

Attempt 15 checked `b177720851073ab093b1cf793167703a0353058d`. Both verifiers reported FAIL. After merging there are two gaps, both fixed, and one report that led to no change. Both gaps were left by Remediation 14's fixes of `earlier-plan-approval` and `one-pr-wording`, so this is the second fix of each.

## Gaps

1. `earlier-plan-remote` — S2, S4: on another machine, a round whose checkout holds its own new plan beside a restored round 1 plan got neither, and its approval was refused. Both verifiers reproduced it. — `machine/service.js`, `viewer/app/planning.js`, `viewer/app/remote-plan.js`
2. `one-pr-wording` — S9, S10: the lead's opening said each round ends in one pull request, but a round that changes several repositories ends in one for each. — `protocol/app/lead.md`

## No change

- `header-round-order` — mockup: the header names the round before the project and machine, and the mockup names it after. This is T9's recorded choice: the real line is longer than the mockup's, and a phone cuts off its end.

## Task R15 (T42): the two fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `earlier-plan-remote` | the machine chose the plan itself, answering only when it found exactly one new directory, although it does not know which plans belong to finished rounds | the machine names every new directory and `rounds.ownSlug` chooses, as it does on the hub's own machine. The two remote lookups share one function, `remote-plan.js` `discover` |
| `one-pr-wording` | the rewrite kept the old sentence's count, which was written before multi-repo work | it says one, or one per changed repository in multi-repo work |

Validation: every Spec command, the five browser suites, and the plan discovery, remote plan, planning, branch name and machine plan file tests.
