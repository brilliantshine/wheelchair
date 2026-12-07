---
slug: cap-plan-review
date: 2026-12-06
implemented-by: standard (Gemini 4 Hydrogen)
verified-by: []
---

# Completion Report — Cap plan review rounds

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1. Eight rounds total | this run | `protocol/app/lead.md:382-408`, `protocol/app/lead.md:540-558`, `protocol/app/lead.md:1389-1416` | Protocol tripwires and interrupted, legacy, and eighth-round walkthroughs. |
| S2. Review what changed | this run | `protocol/app/lead.md:426-440`, `protocol/app/reviewer.md:39-50`, `protocol/templates/PLAN.md:102-104` | Protocol tripwires and template render with the last-completed input across an abandoned round. |
| S3. Route implementation checks to build | this run | `protocol/app/realism.md:30-40`, `protocol/app/lead.md:467`, `protocol/app/sub-lead.md:78-89`, `protocol/app/sub-lead.md:279-290`, `protocol/templates/PLAN.md:72-81` | Realism boundary and Skip walkthroughs, render, and protocol tripwires. |
| S4. Finish review at the cap | this run | `protocol/app/lead.md:485-506`, `protocol/app/lead.md:560-652`, `protocol/app/lead.md:1337-1416` | Normal and capped walkthroughs, isolated Ready and card-replay checks, and protocol tripwires. |
| S5. Guide and targeted checks | this run | `docs/guide/review-and-verification.md:5`, `docs/guide/README.md:32`, `viewer/test/protocol-rules.test.js:257` | Targeted tests, source citations, and rendered Markdown review. |

## Deviations from plan

None. Both Check Once Built rows were verified by controlled walkthroughs against the changed instructions and actual viewer components. The app scenarios used the existing isolated test helper. No real role sessions were started for the scenarios.

## Routers

No router edits were needed. Ownership and file roles stayed in their existing directories.

## Validation evidence

`node --test viewer/test/protocol-rules.test.js` (exit 0).

```text
1..63
# tests 63
# suites 0
# pass 63
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 99.10296
```

`git diff --check origin/main...HEAD` and `git diff --check` both exited 0 with no output.

`node test-support/pick-tests.js --base c4fa550ddff82ebe1ac9c07138a3d6183708d784` selected these commands. Whole suites run in the starter's full run after independent verification.

```text
node --test viewer/test/*.test.js
npm --prefix viewer run test:browser
bash machine/test/run.sh
node --test test-support/test/*.test.js
bash sensitivity/test/run.sh
bash codex/test/run.sh
bash install/test/run.sh
python3 -m unittest discover -s sudo-helper/test
bash sudo-helper/test/install-test.sh
python3 -m unittest discover -s secret-helper/test
bash secret-helper/test/install-test.sh
```

App card walkthrough using the isolated viewer test helper with a fake machine (exit 0).

```text
Question records the choice without starting a build.
Ready failed closed, then passed. Restart context preceded pull-back and already-answered approval replay; pull-back preceded press; answered-card retraction returned 422.
Current approval after simulated accepted-record restart: one sub-lead; same-caller retry reused it; next lead could see it and hub rejected a second live start.
Normal approval closure: clean eighth-round progress and Ready approval accepted without a cap question. The separate Start building press queued.
```

Viewer Markdown renderer inspection in headless Chromium using the changed role files, guide, PLAN template and populated scratch examples (exit 0).

```text
protocol/app/lead.md: 33 headings, 2 tables
protocol/app/reviewer.md: 6 headings, 0 tables
protocol/app/realism.md: 1 headings, 0 tables
protocol/app/sub-lead.md: 10 headings, 0 tables
protocol/templates/PLAN.md: 14 headings, 8 tables
docs/guide/review-and-verification.md: 6 headings, 0 tables
populated-PLAN.md: 20 headings, 14 tables
Populated render preserves completed and abandoned records, both carried checks, and the accepted approval.
reserved-PLAN.md: 19 headings, 13 tables
Reserved round eight renders with its fixed input and completed-round-six baseline.
skip-PLAN.md: 20 headings, 14 tables
Skip walkthrough ran the pre-existing renderer check and wrote Check Once Built #2 evidence in scratch COMPLETION.md before simulating the result.
```

## Closure walkthroughs

The following are controlled role-protocol walkthroughs. The app-side evidence comes from the isolated viewer test helper and fake machine. No real reviewer, lead, or sub-lead session executed these scenario inputs. The actual build's independent verifier and full run are reported separately.

| Scenario | Input and observed route |
|----------|--------------------------|
| Normal approval, including clean round eight | With the completed clean outcome saved and unchanged reviewed scope and expected results, the lead applies any pending work, uses normal approval, and reruns Ready before the separate Start building press. The same route follows a restart before approval is posted. A clean result with a pending outcome-changing edit cannot approve that new scope on the clean outcome. |
| Unclean eighth round, settled Spec | Triage and save the unclean outcome. Resolve the concrete Spec defect with a focused edit, identify the checks whose result depends on implementation, and give the user Move to build or pause. Carry row IDs on an explicit current choice. The separate approval follows Ready, and the old pinned review progress goes away without rewriting the outcome. |
| At-cap legacy or restarted plan | A dated entry with pending lanes alone is preparation. A committed Round 8 reservation is spent even before dispatch; a restart can use that fixed input for the same round. An abandoned or completed round cannot restart. Legacy launch evidence at eight or above blocks new rounds even after Keep going. A changed candidate after an abandoned round uses the last completed input as its baseline, so changes from the abandoned brief remain in scope. |
| Real design blocker | Conflicting outcomes for an ordinary event leave no implementable Expected Result. Keep the blocker open and offer a focused resolution, a narrower split, or pause. A necessary redesign needing fresh design review uses a replacement thread with user agreement. Move to build stays unavailable while the design defect or mandatory fix remains. |
| Realism boundary | A plausible duplicate-delivery sequence with an already specified once-only result goes in Check Once Built. An unspecified or contradictory winner of an ordinary state transition stays in Spec triage. An unlikely chained race goes in Accepted Risks only when it meets the realism bar and no always-fixed or pulled-back rule applies. |

## Check Once Built

| Row | Evidence | Result |
|-----|----------|--------|
| #1 | The isolated hub queued Deferred removal before Start building, marked the approval answered, and returned 422 on retraction. Restart context preceded the two messages and preserved their order. Walkthrough steps applied and recorded the first pull-back and invalidated the older candidate before looking at the queued press. The fresh candidate ran Ready and used a distinct approval. After simulated durable acceptance and restart, an explicit start request created one fake sub-lead. Same-caller retry reused it and a later replacement lead was refused a competing live start. | Passed in the controlled walkthrough. The hub behavior was exercised in isolation. The old and new lead decisions were traced against the role rules. |
| #2 | The scratch template was set to implementing with a pre-existing renderer, zero implementation task rows, and a carried check. The actual viewer Markdown renderer displayed both carried row IDs. The sub-lead-at-Skip walkthrough reached integrated checks through restart reconciliation, ran the render, recorded row #2 in scratch COMPLETION.md, and only then simulated the Skip result. | Passed in the controlled walkthrough. Chromium ran the pre-existing renderer. The sub-lead restart and result sequence was traced against the role rules. |

## Known gaps / residual risks

The cap, scope and handoff are enforced by the role instructions. The existing hub validates cards and session starts. The changed role decisions were walked through in controlled scenarios without a live end-to-end eight-round or Skip agent run.
