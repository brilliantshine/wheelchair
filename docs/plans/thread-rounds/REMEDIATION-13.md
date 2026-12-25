# Remediation 13

Attempt 13 checked `803a1f298f24be1b60ff4945f5a5968cb47ca49e`. Both verifiers reported FAIL. After merging there are three gaps, all fixed. The first and third were caused by Remediation 12's fixes of `doc-link-round` and `done-row-parent-round`, so this is the second fix of each.

## Gaps

1. `doc-link-round` — S7: a review question about a plan no longer showed **Open PLAN.md**, because the chat gave it no plan name.
2. `round-lookup-twice` — named shortcut 1: the lookup of a finished round's record was written in `rounds.js`, `follow-through-consent.js` and `round-start.js`.
3. `round-decision-parent` — S8: a thread opened in round 2, through a question asked under the choice that began round 2, was saved with round 1 as its parent round.

## Task R13 (T40): the three fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `doc-link-round` | `rounds.forCard` found a card by object identity, and the chat asks about copies of some cards, which it did not recognise | a card is also found by its id, in `rounds.forCard`, so every caller is covered |
| `round-lookup-twice` | the lookup had no shared function, so each caller wrote its own | `rounds.ofCard` and `rounds.begunBy` own the two lookups and the callers use them |
| `round-decision-parent` | the trace from a decision back to its card did not stop at the decision that began a round, which was made on the round before's card | the trace stops there and answers with the round that decision began |

Validation: every Spec command, the five browser suites, and all round, follow-through, follow-up, hub, chat, gallery and document tests.
