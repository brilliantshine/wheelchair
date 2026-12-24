# Remediation 10 — after verification attempt 10 on f78b3e8fd

Nothing started at first: the lead asked to hear of a failure first. The lead then accepted g22 to g25 as rare paths, unfixed, and asked for the timing check to be fixed. The filter passed: it equals 17ee92553 except for g15 and the inline code rule. All four gaps are in the chat cut, `leaveOutCode` in `viewer/app/problem-report.js`. The verifier marked each as a rare path; the sub-lead confirmed each.

## Gap list

- **g22**: a tilde block whose quote starts on the list marker's own line (`1. > ~~~`) is not cut, so its content shows and reaches the machines; the text after it is lost. Cause: `fenceStart` allows quote marks before a list marker, not after.
- **g23**: a backtick block in the same place is cut, but its closing fence is not recognized, so the rest of the message is lost. Cause: `linePrefix` counts no quote mark on the opening line and one on the closing line.
- **g24**: when the opening fence is indented by 1 to 3 spaces, a fence inside the block that is indented by 4 to 6 closes it early, and later block content shows. Cause: the closing fence may be indented 3 more than the opening one; CommonMark allows 3 in all. The app's own chat view closes the block at the same place.
- **g25**: a tilde block in a message whose line breaks are bare carriage returns is not cut. Cause: the message is split only at `\n`. No real source is known.

The filter still reads any block content that shows.

## Also found

- **The timing check can fail by chance.** `growsInStep` in `viewer/test/report-filter.test.js`, written by the sub-lead for Remediation 8, compares the smallest CPU reading for a small input with the smallest for a large one. In the verifier's sandbox the small one once read 0.9 ms, where about 13 ms is normal, and the test failed; a second timing test failed once as well. Both passed on every rerun.
- `if (row["token"] === undefined)` loses `undefined)`, since g15. `if (token === undefined)` already did on 17ee92553. A known limit: harmless text that goes.

## Fix

**Cause:** the check took the smallest of three CPU readings as the time for the small input, and such a reading can be far too low, so an ordinary time for the large input looked like a jump. The fix is in how `growsInStep` measures, not in its limit. Proofs are in COMPLETION.md, Remediation 10.
