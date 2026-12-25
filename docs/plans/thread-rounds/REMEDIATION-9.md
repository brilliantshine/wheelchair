# Remediation 9

Attempt 9 checked `18f17f9f41cda3c129baae9dc593547af83dc5cd`. Both verifiers reported FAIL: the GPT verifier with four gaps, the Claude verifier (without a browser or git history) with two. Five are fixed and one led to no change. None is a gap left over from an earlier remediation.

## Gaps

1. `check-receipt-merged` — S5, S6: the receipt for **Fix it now** on a Check could still offer a fix in place, or a follow-up only, after its pull request merged. — `viewer/app/follow-through.js`, `publish`
2. `replaced-while-starting` — D21: a replaced choice used while the newer one was starting was refused without being told it was replaced. — `viewer/app/round-start.js`, `assertChosen`
3. `package-in-round-2` — S9: a thread in round 2 could be turned into a package. — `viewer/app/packages.js`, `canConvert`
4. `follow-up-parent-pr` — S8, C4: a follow-up made from round 1 showed the parent's round 2 pull request once round 2 had one. — `viewer/app/chat.js`
5. `outside-pr-filter` — S1, S2: a project lead's view stopped removing another project's round 1 pull request links once that thread was in round 2. — `viewer/app/project-lead-actions.js`, `projectPolicy`
6. `saved-next-export-banner` — mockup: a thread with a saved next round shows an extra note under the header that it can't be exported. No change, below.

## Judged, no change

- `saved-next-export-banner`: every thread that can't be exported shows this note, merged threads included, and did before this feature. Hiding it for this one case would take away the reason the Export button does nothing.

## Task R9 (T36): the five fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `check-receipt-merged` | `publish` decided whether the pull request had merged with its own copy of the rule, and its wording for a later merge predated rounds | it asks `completion-merges.js` (`landed`), the owner; the wording names the choice question |
| `replaced-while-starting` | the test for a round already starting ran before the test for which choice is the newest | the newest choice is decided first |
| `package-in-round-2` | the check asks whether a thread was ever built in, but had been narrowed to the current round's cards | it reads every round's cards |
| `follow-up-parent-pr` | the page read the parent's current pull request, while the waiting check worked out the parent's round by itself | `rounds.builtOn` decides which round a follow-up came from, for both |
| `outside-pr-filter` | the list of links to remove was built from the other thread's current round only | it includes every earlier round's links |

Validation: every Spec command, the five browser suites, all follow-through, package and project lead tests.
