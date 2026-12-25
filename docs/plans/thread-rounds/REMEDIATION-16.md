# Remediation 16

Attempt 16 checked `039c2ca68129418a39483ce5280d48404824639f`. The Claude verifier, without a browser or git history, reported PASS. The GPT verifier reported FAIL with two gaps: one is fixed and one is accepted as rare. Both verifiers found the two fixes of Remediation 15 in place.

## Gaps

1. `auto-merge-wording` — repo law `CONTRIBUTING.md`: the pull request guide said an import or an unverified Done anywhere in the thread holds automatic merging. Only the current round counts. — `docs/guide/pull-requests.md`

## Accepted as rare

- `restart-lost-reply` — S3, S4: when the machine finishes a round start, its reply is lost, and the lead restarts before the app asks again, the new lead's session record on the machine keeps the old branch name, so its plan writes are refused. It needs both events within about a minute. No work is lost.

## Task R16 (T43): the fix

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `auto-merge-wording` | the hold was moved to the current round in `auto-merge.js`, and the text describing it was not revisited | the guide names the current round. The hint beside the setting on the Settings page made the same claim and is corrected too. The rest of the guide was searched for sentences that still speak of the whole thread, and none was found |

Validation: the protocol rules test, and the Settings tests in Node and in the browser. Only wording changed, so the Spec commands were not repeated; their last results are under Remediation 15.
