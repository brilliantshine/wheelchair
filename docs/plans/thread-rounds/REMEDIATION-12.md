# Remediation 12

Attempt 12 checked `953387ae6b3feda8f35284fa3babef333c125bc6`. The GPT verifier reported FAIL with two gaps and the Claude verifier (without a browser or git history) FAIL with one. All three are fixed. None is left over from an earlier remediation, and both verifiers found the two fixes of Remediation 11 in place.

## Gaps

1. `doc-link-round` — S7: in round 2, **Open PLAN.md** on a round 1 question opened round 2's plan, and so did refreshing a Files link opened in round 1. — `viewer/pages/thread.js`, `viewer/app/routes.js`
2. `merge-choices-guide` — repo law `CONTRIBUTING.md`: the pull request guide listed the three choices after a merge and then said approving creates a stub, which only one of them does. — `docs/guide/pull-requests.md`
3. `done-row-parent-round` — S8: a follow-up started from a row of round 1's Done was saved with round 2 as its parent round, so it waited on, and named, round 2's pull request. — `viewer/app/threads.js`, `viewer/app/cards.js`

## Task R12 (T39): the three fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `doc-link-round` | the links named the thread but not the plan, so the hub served whichever plan was current | every link the app builds names its plan. A question's plan is its own round's, decided in `rounds.js`. The lead, assistant and project lead rules say to name it too |
| `merge-choices-guide` | the sentence about a stub was written when approving meant only that | it says what each choice does |
| `done-row-parent-round` | the hub knew which card a follow-up came from but did not pass on its round, so the parent's current round was used | the round of that card is saved: a Done row's, or the one behind a choice question, such as an earlier round's Check |

The third fix also covers a follow-up opened through the choice question on an earlier round's Check, which had the same fault.

Validation: every Spec command, the five browser suites, all follow-through, follow-up, hub, project lead, package, remote plan and chat tests, and the assistant popup's browser tests.
