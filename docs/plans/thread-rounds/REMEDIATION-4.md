# Remediation 4

Attempt 4 checked `ca05c1655bb7a6de94c9fbfd1e75d5f2c1e0228c`, the first build of D21. Two verifiers reported 12 gaps; one was reported by both, so 11 remain. One is a rare path, now in the plan's Accepted Risks. Two led to no change.

## Gaps

1. `older-typed-wins` (both) — D21: a typed answer took its place when the lead accepted it, not when it was sent, so an older answer replaced a newer press. — `viewer/app/follow-through-consent.js`, `applyDisposition`; `viewer/app/round-start.js`, `choose`
2. `dead-lead-next` — S5b: a saved round whose lead died before its receipt was confirmed said "starting" for good. — `viewer/app/round-start.js`, `due`, `nextState`
3. `declined-still-starts` — S5: after **Leave it** on the question about a request, the original request could still start a round until the lead's turn ended. — `viewer/app/follow-through-consent.js`, `pressConsent`
4. `stopped-next-starts` — S5b: a saved round the user stopped could still start on the same merge. — `viewer/app/round-start.js`, `syncChoices`
5. `next-hides-button` — S5b: a saved round hid **Keep going here** before its decision was delivered. — `viewer/pages/thread.js`, merged card
6. `merged-redraw` — S5: the merged card kept **Keep going here** after a start was pending. — `viewer/pages/thread.js`, chat signature
7. `move-repeat` — S5c: repeating **Move to a new thread** returned an error instead of the same thread. — `viewer/app/round-start.js`, `pressList`
8. `files-round` — S1: Files worked out each picture's round from the loaded part of the chat, so a long chat put round 2 pictures under round 1. — `viewer/pages/thread.js`, `artifactRounds`
9. `next-list-used` — rare path, accepted.
10. `question-composer` — the phone question mockups hide the message box. No change, below.
11. `saved-round-duplicate` — the chat shows a "Next round · Saved" card besides the pin. No change, below.

## Judged, no change

- `question-composer`: the mockup file hides the message box, and the search row, with a style that applies only to its question screens, so the whole card fits the frame. In the app every question card leaves the box in place. Hiding it would stop the user from writing to the lead while a question is open, and the Spec does not ask for that. Logged as a choice.
- `saved-round-duplicate`: the T10 choice in the Log. Every pinned card also has its place in the chat; this one keeps a plain record there, and only the pin says where the round stands.

## Task R4 (T31): the eight fixes

Owner: the sub-lead, who wrote this code.

| Gap | Cause | Fix |
|---|---|---|
| `older-typed-wins` | the stored choice had no time, so the last one accepted won | the choice and the saved round keep when the user made them; an older answer is refused by `assertNewest` |
| `dead-lead-next` | a saved round with a decision was never looked at again, whoever held that decision | a decision whose lead is gone and that no queue holds counts as not given; the usual check sends a new one |
| `declined-still-starts` | the answer closed the request, but the stored choice was tidied only later | the press tidies it in the same save |
| `stopped-next-starts` | only a closed request sent the saved round back to waiting; a user's stop leaves the request open | a user's stop does too, and withdraws the decision. A usage limit does not: the lead may go on |
| `next-hides-button` | the page asked whether a saved round exists, not whether the lead has it | it asks for the "starting" state |
| `merged-redraw` | the chat's redraw signature lacked the round facts its merged card reads | added |
| `move-repeat` | a moved list was treated like any other finished list | the repeat returns the thread it was moved to |
| `files-round` | the page had its own rule for a card's round | the hub sends the round from `rounds.js`; the page's rule is gone |

Validation: every Spec command, the five browser suites, all follow-through tests.
