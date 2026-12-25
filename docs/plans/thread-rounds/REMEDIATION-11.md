# Remediation 11

Attempt 11 checked `92e4e99282985dd7931c3a489c125c076a7acba3`. The GPT verifier reported FAIL with two gaps and the Claude verifier (without a browser or git history) FAIL with one. Two are fixed and one is a rare path. None is left over from an earlier remediation, and both verifiers found the five fixes of Remediation 10 in place.

## Gaps

1. `list-pin-round` — S5c: saved lists from different rounds lost their round names when pinned, so two read the same. — `viewer/pages/thread.js`
2. `permit-lifetime` — S9, repo law `CONTRIBUTING.md`: the lead's rules still said permission for another author's pull request holds for the life of the thread. — `protocol/app/lead.md`, `protocol/app/cards-lead.md`
3. `next-round-package` — S5b, D21: a saved next round can never start once its thread becomes a package, and its card gives no reason. Rare path, below.

## Judged a rare path

- `next-round-package`: it needs a next round saved before anything is built and then a conversion to a package in the same thread. Nothing is lost: the card stays visible and **Remove** works. Recorded in Accepted Risks.

## Task R11 (T38): the two fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `list-pin-round` | the hub sends a list's round with its pin, but the pinned strip drew the chat's copy of the card, which lacks it, and wrote its own heading | the strip and the merged card read a pinned card the same way and share one heading |
| `permit-lifetime` | the two passages were not updated when the target pull request became part of a round | both say it holds until a new round starts |

Validation: every Spec command and the five browser suites.
