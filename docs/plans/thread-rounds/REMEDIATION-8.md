# Remediation 8

Attempt 8 checked `eab9b3b0b78a621f6fe410818132f9375d45d7f6`. The Claude verifier reported PASS, without a browser or git history. The GPT verifier reported FAIL with three gaps: two are fixed and one led to no change. Neither found a gap left over from an earlier remediation.

## Gaps

1. `check-newer-merge` — S5, S6: **Fix it now** on a Check could not lead to the choice question when its pull request merged with newer commits than the Check saw. — `viewer/app/follow-through-consent.js`, `checkAuthority`
2. `divider-firefox` — repo law, `CONTRIBUTING.md`, Test hygiene: the round divider's layout tests lacked the `@firefox` tag. — `viewer/test/app-threads.spec.js`
3. `older-save-kept` — D21: a typed "yes, save it" sent before a newer **Keep going here** still saves its round when the lead reads it later. No change, below.

## Judged, no change

- `older-save-kept`: the two choices do not compete. The newer one starts its round, and the saved round is passed over and waits for the next merge, which is what D21 says of a saved round. Pressing **Save it as the next round** and then **Keep going here** gives the same result, so refusing the typed form would make words and buttons differ. "saving a round and then starting another keeps both, by button or in words" now holds the two together.

The Claude verifier noted that an Accepted Risks row said the next round's card names the used list. Only the list's own card does. The row is corrected; the risk is the same.

## Task R8 (T35): the two fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `check-newer-merge` | the test for new commits guards a fix inside an open pull request, but ran for every action, also after the merge | it runs only while a pull request is still open. After the merge a fix is refused for that reason, and a round or new thread can be offered |
| `divider-firefox` | the tests were added without the tag the repo law asks for on layout checks | tagged; both pass in Firefox |

Validation: every Spec command, the five browser suites, all follow-through tests.
