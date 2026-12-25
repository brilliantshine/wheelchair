# Remediation 5

Attempt 5 checked `2465b85f5ebc7c3a2262ac2dc300f637b4008f0c`. The Claude verifier reported PASS, without a browser or git history. The GPT verifier reported FAIL with four gaps. Three are fixed; one is a rare path, now in the plan's Accepted Risks.

## Gaps

1. `next-hides-button` — S5b: a decision that was reserved but not delivered already read "starting" and hid **Keep going here**. — `viewer/app/round-start.js`, `nextState`
2. `dead-lead-next` — S5b: a lead reached its usage limit with a saved round's confirmed decision and died. The ordinary handover gave the decision to the new lead with no proof and no turns left, so nothing carried it on. — `viewer/app/round-start.js`, `orphaned`
3. `removed-brings-back` — D21: after **Remove** on a newer saved round, an older typed answer that it had replaced was accepted and saved its own scope again. — `viewer/app/round-start.js`, `assertNewest`
4. `typed-while-starting` — D21: while a start is pending a button is refused, but an answer typed in the question's box closes the question and reaches the lead. Rare path, accepted.

## Judged

`typed-while-starting` needs an answer typed in the moments between a round's start being saved and finishing. The words may be about anything, so the app cannot refuse them as a round choice without losing the user's message. The app refuses it when the lead classifies it as a round, so it starts and saves nothing, and the finishing round closes the old question anyway.

## Task R5 (T32): the three fixes

Owner: the sub-lead, who wrote this code. The first two gaps had one fix in Remediation 4 that closed only part of the cause. This is their second.

| Gap | Cause | Fix |
|---|---|---|
| `next-hides-button` | "starting" asked whether a decision record exists, not whether a lead received it | `withLead` in `follow-through.js`, which owns delivery, answers that; "starting" uses it |
| `dead-lead-next` | whether a decision was stranded was judged by the lead's name on the record, and the handover puts the new lead's name there without reaching that lead | a handed-over record counts as stranded until a submission of its own reaches the new lead |
| `removed-brings-back` | the time of the newest choice was kept on the choice itself, so it went when the choice was removed or stopped | the thread keeps the time of the newest choice of each kind |

Validation: every Spec command, the five browser suites, all follow-through tests.
