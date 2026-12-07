---
slug: cap-plan-review
date: 2026-12-06
implemented-by: standard (Gemini 4 Hydrogen)
verified-by:
  - round: 4
    lane: GPT 6.2 Sol
    checks: Gemini 4 Hydrogen and sub-lead integration
---

# Completion Report — Cap plan review rounds

## Spec coverage

| Spec item | Origin | Implemented at (file:line) | Validated by |
|-----------|--------|----------------------------|--------------|
| S1. Eight rounds total | this run | `protocol/app/lead.md:382-408`, `protocol/app/lead.md:562-585`, `protocol/app/lead.md:1443-1514` | Protocol tripwires and interrupted, legacy, and eighth-round walkthroughs. |
| S2. Review what changed | this run | `protocol/app/lead.md:433-447`, `protocol/app/reviewer.md:39-50`, `protocol/templates/PLAN.md:102-104` | Protocol tripwires and template render with the last-completed input across an abandoned round. |
| S3. Route implementation checks to build | this run | `protocol/app/realism.md:30-40`, `protocol/app/lead.md:473`, `protocol/app/sub-lead.md:78-89`, `protocol/app/sub-lead.md:279-290`, `protocol/templates/PLAN.md:72-81` | Realism boundary and Skip walkthroughs, render, and protocol tripwires. |
| S4. Finish review at the cap | this run | `protocol/app/lead.md:492-513`, `protocol/app/lead.md:587-685`, `protocol/app/lead.md:1368-1514` | Normal and capped walkthroughs, isolated Ready and card-replay checks, and protocol tripwires. |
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

## Remediation 1

The first independent verification reported five restart gaps at `47ed996fc`. [REMEDIATION-1.md](REMEDIATION-1.md) records the findings and worker boundaries. The integrated repair retains the split or soft check-in on restart, recovers unfinished legacy rounds at their original number and input, and waits for current candidate messages to arrive after restart context. Skip confirms or completes task decomposition before finishing. The guide source locations follow the repaired protocol.

| Case | Controlled result |
|------|-------------------|
| Three saved unclean outcomes below the cap | Restart preserves an open decision. With no open card it applies split precedence, then the soft check-in if due, before allocating another number. |
| Proven unfinished legacy round five | Restart persists its existing number and recovered fixed input, uses the last completed baseline, and resumes five when the Spec is unchanged. |
| Skip restart before decomposition | Empty task table sends remaining approved Spec to decomposition. A documented pre-existing build with no tasks still runs its applicable integrated build checks. |
| Current approval marked answered ahead of delivery | Restart retains the current approval and waits for the actual press. Earlier plan changes still apply before acceptance and can retire the approval. |
| Current cap question still open across restart | The existing question is reused. An unanswered stale question is retracted before replacement. |

Isolated hub and fake machine output after the repair (exit 0).

```text
Question records the choice without starting a build.
Ready failed closed, then passed. Restart context preceded pull-back and already-answered approval replay; pull-back preceded press; answered-card retraction returned 422.
Unanswered cap question survived restart and remained actionable under its original ID.
Current approval was already answered in context but its press was still queued behind context. The protocol walkthrough retained the card for normal acceptance.
Current approval after simulated accepted-record restart: one sub-lead; same-caller retry reused it; next lead could see it and hub rejected a second live start.
Normal approval closure: clean eighth-round progress and Ready approval accepted without a cap question. The separate Start building press queued.
```

Targeted protocol tests after the repair (exit 0).

```text
1..63
# tests 63
# suites 0
# pass 63
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 101.124102
```

The final render of all changed role documents and populated PLAN examples also passed. The role decisions in these scenarios were walked through without live agent sessions.

## Remediation 2

The second independent verification passed four repairs and reproduced the same restart race for an already-answered below-cap **Keep going** or **Keep it here** card. The lead now records the review decision intent and receipt, preserves a current card while its response is queued, and commits the delivered decision by card ID before allocating another round. On replay, that record prevents another reset or allocation. An unsettled **Talk about it** follow-up stays pending. At the cap an earlier soft check-in cannot allocate any round.

The isolated app run exited 0 and reproduced both arrival orders.

```text
Keep going: restart context showed an answered decision before the original response arrived in its queue.
Keep it here: restart context showed an answered decision before the original response arrived in its queue.
```

Controlled role walkthroughs covered both pending presses, already committed responses, a pending discussion follow-up, and a stale soft check-in at the cap. The protocol tests passed 63 of 63 and whitespace checks passed. The reviewer and lead decisions in these scenarios were not executed live.

## Remediation 3

The third independent check confirmed the repaired paths for newly issued cards. It reproduced gaps with legacy cards that lacked a receipt and with interrupted split or discussion follow-ups.

The lead uses restart card history to recover an applicable legacy review decision. An answered marker still waits for its actual press. For a split, the lead commits the decision and pending handoff before posting the stub. Restart reuses a matching stub and child already shown in context. For a discussion, the Decision Log is the single authority for the committed decision and its unsettled follow-up. Restart restores that follow-up before resuming review.

The isolated app run exited 0. Its final two lines demonstrate the restart context used to recover each side effect.

```text
Split handoff: restart before posting showed no stub. After posting and before simulated receipt save, the next restart context showed one matching stub with its existing child ID.
Discussion follow-up: restart context exposed the answered check-in and the one existing follow-up question for receipt recovery.
```

The legacy decision case used both queued presses from Remediation 2 with no plan receipt. The split and discussion traces simulated crashes on either side of posting. The actual hub supplied existing card identities, and the role decisions were walked through. All 63 protocol tests passed. The renderer and whitespace checks also passed.

## Independent verification and full run

Attempt 4 reported `VERDICT: PASS` for `af6bd186b1ebd7ade7bbbc62348e5e4c23e4225e`. The verifier checked S1–S5, both Check Once Built rows, and all remediation. Its targeted run reported 63 passes. The evidence includes an isolated hub, the populated PLAN rendered in Chromium, and controlled role walkthroughs. No rare paths were accepted.

The full run covered the same commit.

```text
commit af6bd186b1ebd7ade7bbbc62348e5e4c23e4225e
suite viewer-browser exit 1 seconds 1159
suite viewer-node exit 0 seconds 413
suite machine exit 0 seconds 217
suite test-support exit 0 seconds 59
suite sensitivity exit 0 seconds 7
suite codex exit 0 seconds 27
suite install exit 0 seconds 74
suite sudo-helper exit 0 seconds 10
suite secret-helper exit 0 seconds 40
```

Playwright reported 2,748 passed, 47 skipped, and 3 failed. All three failures reproduced at the comparison commit. The full verification meets the repository's baseline comparison rule.

The full-run command was relaunched on the same commit after its initial process exited before writing a summary. The completed run used the unchanged repository runner.

The Firefox browser suite returned exit 1 for three waiting-line tests. The same test cases reproduced the same `expect(locator).toHaveText(expected) failed` errors in an isolated checkout of comparison commit `c4fa550ddff82ebe1ac9c07138a3d6183708d784`. Each assertion expects a digit immediately after “about”, and each run produced a weekday prefix because the target time was after midnight. The minute changed with run time. The browser source and the spec file were identical between the two commits.

| Firefox test in `viewer/test/app-accounts.spec.js` | Full run text | Comparison text |
|---|---|---|
| :747 — a waiting lead shows when the provider refills | Waiting for GPT to refill, about Mon 12:01 AM | Waiting for GPT to refill, about Mon 12:02 AM |
| :755 — a waiting lead pinned to a provider names it when the lead has none | Waiting for GPT to refill, about Mon 12:01 AM | Waiting for GPT to refill, about Mon 12:02 AM |
| :762 — a waiting lead with no provider anywhere says it is waiting for room | Waiting for room, about Mon 12:02 AM | Waiting for room, about Mon 12:03 AM |

Comparison command from the isolated checkout (exit 1, 3 failed and 2 passed).

```bash
npm --prefix viewer run test:browser -- test/app-accounts.spec.js --project=firefox --grep 'lead waiting line'
```
