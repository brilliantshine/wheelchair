# Remediation 18

Attempt 18 checked `344aceb43948e764aad6d9a276c02302ba97555f`. The Claude verifier, without a browser or git history, reported PASS. The GPT verifier reported FAIL with four gaps: three are fixed and one led to no change. Both verifiers found the two fixes of Remediation 17 in place.

## Gaps

1. `open-draft-starting` — S5, D21: an open **Keep going here** box, with the words typed in it, disappeared once the lead had the saved next round, before any round had begun. The hub still accepted the same text. — `viewer/pages/thread.js`
2. `fix-round-plan-rule` — S10: the lead's round rules said every new round uses a new plan and slug, while its small-fix rules say to write no plan. — `protocol/app/lead.md`
3. `handoff-source-line` — repo law `CONTRIBUTING.md`: a source reference in the handoff guide pointed at unrelated code. — `docs/guide/handoffs.md`

`open-draft-starting` is not `next-hides-button` (attempts 4 and 5) again. That gap was about hiding the button before the lead had the saved round. Here the button gives way at the right moment, as S5b says, and the open box went with it.

## No change

- `pin-fold-control` — mockup: the pinned strip shows a **Fold** button and the app has a **Hide** link. The link is the app's existing control, unchanged by this plan, and the Spec does not ask for another.

## Task R18 (T45): the three fixes

Owner: the sub-lead.

| Gap | Cause | Fix |
|---|---|---|
| `open-draft-starting` | the box had the same condition as the button that opens it, but only the button gives way to the "is starting" line | the box depends only on whether a round can still be chosen, which ends when a start is pending |
| `fix-round-plan-rule` | the sentence described a planned round only | it says a planned round has a new plan and slug, and that a small fix writes none |
| `handoff-source-line` | the reference was already wrong on the comparison commit, and moving line numbers kept it on the same wrong line | it points at the code it describes. All other references moved by this build were compared with the lines they had there: they differ only where the text itself changed or the reference was updated on purpose |

Validation: every Spec command and the five browser suites.
