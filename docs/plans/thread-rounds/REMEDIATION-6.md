# Remediation 6

Attempt 6 checked `d9c4fa913a20a29be9d0e395cfc113f26d59fff4`. Both verifiers reported FAIL, with six gaps. Two are the same gap and a third is its cause, so four remain: three are fixed and one led to no change. Neither found a gap left over from an earlier remediation.

## Gaps

1. `dead-lead-branch` — S3: with a newer, stopped replacement lead on record, the machine gave that record the new branch. The live lead kept the old one, and a native lead's next document write could fail. — `machine/lib/thread-round.js`, lead selection
2. `left-list-typed` (both) — D21, S5c: after **Leave it** on a saved list, an older typed answer to start that list was still accepted. It took the choice, sent the saved next round back to wait, and then its start was refused. The rule for whether a list can still be chosen was written in four places and missing in the fifth. — `viewer/app/follow-through-consent.js`, `applyDisposition`
3. `closed-pr-silent` — S5b: when the pull request closes without merging the lead asks what to do with the saved round, but nothing told the lead. — `viewer/app/round-start.js`, `activate`
4. `duplicate-build-card` — the building screens show the build's progress in the pinned strip and again in the chat. No change, below.

## Judged, no change

- `duplicate-build-card`: every pinned progress card has its record in the chat, in every thread, and `cards.md` says so ("both pinned and in the thread"). This build did not add that. The mockups show the top of the chat without it. Same reason as `saved-round-duplicate` in Remediation 4.

One verifier called `left-list-typed` a rare path. It is fixed anyway because the repeated rule is one of the named shortcuts, which are always fixed.

## Task R6 (T33): the three fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `dead-lead-branch` | the machine took the newest lead record, live or not | it takes the live one first, by the same test that decides whether the thread is busy |
| `left-list-typed` | each caller checked the list for itself, and the typed answer's path did not | `assertList` in `round-start.js` is the only copy; `assertOpen` runs it for every way a choice is made |
| `closed-pr-silent` | the check treated a closed pull request like an open one | it tells them apart, tells the lead once, and the card says it was closed |

Validation: every Spec command, the five browser suites, all follow-through tests.
