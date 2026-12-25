# Remediation 14

Attempt 14 checked `8341007bd88784447c7f5c41ebbeb619f3d29a4a`. Both verifiers reported FAIL. After merging there are two gaps, both fixed, and one report that led to no change. Both are new: neither is left over from an earlier remediation, and both verifiers found the three fixes of Remediation 13 in place.

## Gaps

1. `earlier-plan-approval` — S2, S4, named shortcut 1 and `CONTRIBUTING.md`: with round 1's plan directory restored in a checkout whose default branch does not hold it, an approval in round 2 saved round 1's plan as round 2's own. The rule that sets a finished round's plan aside was also written twice, in `viewer/app/views.js` and `viewer/app/remote-plan.js`, and `viewer/app/planning.js` used neither.
2. `one-pr-wording` — S10: `protocol/app/lead.md` opened by saying a thread is one fix or feature and ends in one pull request, against its own **Rounds of work**.

## No change

- `desktop-files` — mockup: the desktop screen shows a **Files** button in the header and the app does not. That button belongs to the phone, where Files is a sheet. On desktop Files is the side column, which the same mockup also shows. The header was like this before this plan, and the Spec does not ask for a change to it.

## Task R14 (T41): the two fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `earlier-plan-approval` | finding a round's plan did not itself set finished rounds' plans aside; only two of the places that save the answer checked afterwards | `rounds.ownSlug` decides which plan directory is the current round's, and every lookup and save uses it, on this machine and on another |
| `one-pr-wording` | the opening was not revisited when **Rounds of work** was added | it says a thread works in rounds and each round ends in one pull request; the branch sentence below it and two sentences in `README.md` had the same fault and are corrected too |

Validation: every Spec command, the five browser suites, and the plan discovery, remote plan, planning and branch name tests.
