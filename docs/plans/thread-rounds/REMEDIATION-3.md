# Remediation 3

Attempt 3 checked `9cb75c2c15442e2ad69abb086fc4b9bb849da215`. Two verifiers reported 5 gaps. Two are rare paths, in the plan's Accepted Risks. The other three broke the same rule for the third time, so it went to Collin as a plan question instead of a third fix. Collin picked "The newest choice wins" (D21, card 3f2a3c24-9a54-1491-c7be-df3cdf9fd206).

## Gaps

1. `dead-lead-choice` — S5 / S5c: after a lead crash, a choice Wheelchair could not prove the lead received counted as on its way for good, so every other round button was refused. — `viewer/app/follow-through.js`, `carries`
2. `stopped-next-kept` — S5b: a saved next round whose delivery was stopped kept its old decision when another round started, so it never started again, even after that round merged. — `viewer/app/round-start.js`, `finish`
3. `late-answer` — S5b: a typed answer to a round 1 question could be accepted in round 2 and replace the saved next round. — `viewer/app/follow-through-consent.js`, `applyDisposition`
4. `merge-check-race` — rare path, accepted.
5. `late-repeat` — rare path, accepted.

## Cause

Nothing stored which round choice was the current one. The app worked it out each time from the private delivery records of every choice. Those records say what happened to a message, not which choice counts: one can stay unfinished forever (gap 1), and they do not end with the round they were made in (gaps 2 and 3). The rule that one choice blocks the others turned every wrong guess into a refused button.

## Task R3 (T30): one slot for the newest choice

Owner: the sub-lead, who wrote this code. `viewer/app/round-start.js` owns the rule.

- `thread._round_choice` names the newest choice. Every way to choose a round goes through `choose`, which replaces what was there. A round that starts empties it.
- A start is accepted only for the choice in the slot. The refusal says the choice was replaced, or that its round has ended.
- `assertOpen` refuses a press or a typed answer once the round has begun, or when its question is about an earlier round.
- `hold` sends a stopped or passed-over saved round back to waiting for the next merge, and keeps the reason for its card.
- Removed: `carries`, `decisions`, `openDecisions`, `assertFree`, `replaceDropped`, the check in `activate` for another choice, the closing loop in `finish`, and the special refusals for a saved next round.

## Regression tests

In `viewer/test/app-round-start.test.js`: "a lead that dies with a choice it never proved it got leaves every button working", "a saved round that was stopped or passed over starts by itself after the next merge", "an answer to a round 1 question that arrives in round 2 changes nothing".

Validation: every Spec command, the five browser suites, all follow-through tests.
