# Remediation 10

Attempt 10 checked `f65dad7ca4c92aa02e7b81435b8150dfbb9764a8`. Both verifiers reported FAIL with three gaps each, one of them shared: five after merging, all fixed. `package-in-round-2` is the only one left over from an earlier remediation (Remediation 9); this is its second fix.

## Gaps

1. `secret-refused-after-round` — S1, S3 step 3: after a round started, the same live lead could no longer ask for a private credential. — `viewer/app/round-start.js`, `finish`
2. `open-secret-orphaned` — S3 step 3: a credential request still open when a round started was neither refused as pending work nor withdrawn, and the lead was never told its outcome. — `viewer/app/round-start.js`, `refusal`
3. `package-in-round-2` (both) — S9: an imported thread whose round 1 shipped on another machine could still become a package in round 2. The Claude verifier called it a rare path; it is fixed. — `viewer/app/packages.js`, `canConvert`
4. `saved-list-duplicate` — S5c, mockup: with the merged card open, a saved list showed its three buttons twice. — `viewer/pages/thread.js`
5. `merged-firefox` — repo law, `CONTRIBUTING.md`, Test hygiene: layout checks in `viewer/test/app-merged.spec.js` lacked the `@firefox` tag.

## Task R10 (T37): the five fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `secret-refused-after-round` | the round's finishing save cleared the thread's run id and left the live lead with the old one | it gives the thread a new run id and the live lead the same one |
| `open-secret-orphaned` | the list of open work that holds a round back did not name credential requests | it asks `private-secrets.js`, as Archive and handoff do; a new request is refused while a start is pending, as a command is |
| `package-in-round-2` | the check looked for cards that show a thread was built in, and an imported round 1 has none | a thread past round 1 is refused by its round |
| `saved-list-duplicate` | the list's own card was drawn the same in the chat as on its pin | the chat copy is a record; a moved list keeps its link |
| `merged-firefox` | the tests were added without the tag the repo law asks for on layout checks | both are tagged and pass in Firefox |

Validation: every Spec command, the five browser suites, all private credential, package, handoff and follow-through tests.
