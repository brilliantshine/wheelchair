# Remediation 7

Attempt 7 checked `cbd1a448f4d6838e3239c1e0d04cf2555ca916a2`. Both verifiers reported FAIL, with five gaps. Three of those are one gap, seen by both, so three remain. All three are fixed.

## Gaps

1. `closed-pr-hidden` — S5b, S9: the round check stopped at the first pull request that was not merged. In a multi-repo thread an open one hid a closed one after it, so the lead was not told and the card gave no reason. — `viewer/app/round-start.js`, `allowed`
2. `typed-list-in-next-round` (both) — S5c, D21: a typed **Keep going here** request could not name a list that the saved next round names, though a question could. `roundDecision` still had its own, stricter copy of the saved list rule. — `viewer/app/follow-through-consent.js`, `roundDecision`
3. `round-divider-layout` — the round divider had no line on either side of its name, and the finished round's fold was inset on the phone and narrow on desktop, unlike the round-start, building and desktop mockups. — `viewer/pages/thread.css`

## Task R7 (T34): the three fixes

Owner: the sub-lead. The second gap is what Remediation 6 left of `left-list-typed`: it said the rule had one copy, and one more was still there.

| Gap | Cause | Fix |
|---|---|---|
| `closed-pr-hidden` | the answer came from the first pull request that was not merged | every pull request is read, then one answer is given |
| `typed-list-in-next-round` | a second copy of the rule, checked before the owner's | the copy is gone; `begin` runs `assertList` for every start. The same test in the Archive warning, the pins and the list states now comes from the owner too (`listWaits`) |
| `round-divider-layout` | the page's rule for every chat card is stronger than `.card-round`, so its padding and width won, and the divider had its own style without the lines | the round card's rule is as strong as the general one, and the divider uses the chat's existing divider style (`ctx`), as the mockups do |

Validation: every Spec command, the five browser suites, all follow-through tests.
