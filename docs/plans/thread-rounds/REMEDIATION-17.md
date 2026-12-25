# Remediation 17

Attempt 17 checked `96080eed378b5ef56b3034c7164c733238e26e02`. The Claude verifier, without a browser or git history, reported PASS. The GPT verifier reported FAIL with three gaps: two are fixed and one led to no change. All are new, and both verifiers found the fix of Remediation 16 in place.

## Gaps

1. `handoff-divider` — S9: the exported history left out round dividers, so nothing in it said where a round began. — `viewer/app/handoff.js`
2. `round-plan-guide` — repo law `CONTRIBUTING.md`: the thread guide said each round has its own plan, but a small fix can be a round without one. — `docs/guide/threads.md`

## No change

- `import-hides-rounds` — S7: after a handoff comes back into round 2, the chat no longer shows the round 2 divider or round 1's cards. That is what every import does, before this plan too: whatever came before it moves out of the chat into **Before the handoff**, as text. Earlier rounds follow the same rule, as S9 says ("Earlier rounds travel as chat history"), and with the first fix that section shows where each round began.

## Task R17 (T44): the two fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `handoff-divider` | the text a card has in the history is written per kind, and the round's divider was given none | it has one, "Round 2: title". It travels as a message from the app, because an app without rounds refuses a file with a kind it does not know |
| `round-plan-guide` | the sentence described a planned feature only | a round has its own branch, and its own plan when the work needs one |

Validation: every Spec command, the five browser suites, and all handoff tests, in Node and in the browser.
