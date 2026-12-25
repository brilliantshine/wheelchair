# Remediation 2

Attempt 2 checked `cf2c2038cfe97c106ac03fc744365aaa40f61bbe`. Two verifiers reported 7 gaps; one was reported by both, so 6 remain. No rare paths.

## Gaps

1. `staged-deletion` — S3: a file staged as deleted and then created again on disk lost the staged deletion when the round started. — `machine/lib/thread-round.js`
2. `retry-edits` — S3: after a refused or stopped start, files edited before the next try were not saved on the old branch and crossed into the new round. — `machine/lib/thread-round.js`
3. `next-while-choosing` — S5b: a saved next round activated while another round choice was on its way. When the other choice started its round, the saved one never started. — `viewer/app/round-start.js`, `activate`
4. `starting-pin` — S5b mockup: the pinned next round card still shows while the round is starting. — `viewer/pages/thread.js`
5. `stopped-choice` — S5 / S5c: a choice whose turn was stopped, or cut off by a usage limit, counted as on its way for good and blocked every other round button. — `viewer/app/round-start.js`, `openDecisions`
6. `typed-choice` — S5 / S5c: an answer in the user's own words, accepted by the lead, skipped the one-choice rule. The second choice stayed open after the first one started a round. — `viewer/app/follow-through-consent.js`, `applyDisposition`

## Judged, no change

- `starting-pin`: S5b says the pinned card always says where the next round stands, and Remove has to stay reachable until the start is really under way. Logged as a choice.

## Task R2 (T29): the five fixes

Owner: the sub-lead, who wrote this code.

| Gap | Cause | Fix |
|---|---|---|
| `staged-deletion` | the test for "a file with two versions" compared only tracked files; a deleted file created again is untracked | untracked files count too |
| `retry-edits` | the save step ran once per request and was then marked done, though a retry can come much later | every try saves again right before the checkout, and the request keeps a list of all its save commits |
| `next-while-choosing` | the automatic start was the one way to begin a round that did not ask whether another choice was on its way | `activate` asks, and waits |
| `stopped-choice` | "on its way" was read as "not settled", but a stopped or used-up request stays unsettled with nothing left to carry it | `carries` in follow-through.js says whether anything will still act on a request. One that nothing carries holds nothing back, and the next accepted choice replaces it |
| `typed-choice` | each way to accept a choice made its own check, and the typed one had none | one `assertFree` for buttons, question buttons and typed answers. Starting a round closes every other choice about the round before it |

`two-decisions` from attempt 1 is the same rule as gaps 3, 5 and 6: that fix listed the ways in by hand and missed two, and used the wrong test for "on its way". If the rule fails again, it goes to the lead as a plan question, not to a third fix.

Validation: every Spec command, the five browser suites, all follow-through tests.
