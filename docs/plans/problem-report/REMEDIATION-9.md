# Remediation 9 — after verification attempt 9 on 30eb1c193

Nothing started at first: under Decision 15 a failure goes to the lead first. The fix below followed Collin's answer. The sub-lead ran each input on df1a33a3e, 17ee92553, 4755db956, c18f49462 and 30eb1c193, and all three gaps are confirmed.

## Gap list

- **g20, useful text newly removed after an empty pair of backticks**: ``let token = ``;`` followed by other lines loses those lines, up to the next two backticks. The closing fence of the same code block counts as those two. Unchanged on every earlier commit; new in the g19 fix. Cause: `codeValue` in `viewer/app/report-filter.js` reads the empty pair as the opening of a two-backtick run, which can now span lines, and the added second search also matches inside a longer run. On one line, ``token: ``, user: ``, state: `` `` loses `, user:` since c18f49462, with the same cause.
- **g19, still open for an escaped backtick**: a backtick value on the indented line below its name that contains ``\` `` keeps what comes after it. Removed whole on df1a33a3e and 17ee92553; open since the g14 fix (4755db956). Cause: `codeValue` closes at the escaped backtick, while the older quote reader skips escapes. The same value on the name's own line is removed whole.
- **g21, a secret typed straight after an existing filter marker**, in one backtick below its name: the rest stays. Removed on every earlier commit; new in the g19 fix. Cause: the early return on `markerStarts` in `codeValue`. The verifier called it a rare path; the lead decides, because it is also an earlier leak coming back.

## Why the sub-lead's own checks missed them

The comparison had no escaped backticks, and it looked only for secrets that stay, not for useful text that newly goes. The claim that filtering twice changes nothing was too strong as well: 24 of the verifier's 232,800 random inputs changed on a second pass. In the six it looked at, the second pass only removed more.

## Also seen, not part of the verdict

- `Password: ~~~hunter-Qx7`, then lines and a closing `~~~`, keeps `hunter-Qx7`, which 17ee92553 and c18f49462 removed. The filter cannot tell it from a language name on the opening line of a fence.
- A backtick that never closes, on the line below its label, now takes the text up to the next backtick. On c18f49462 it took one line, on 17ee92553 nothing.

## Closed

g17; g18 for tilde and backtick fences; g19 for one and two backticks over several lines without an escaped backtick; the text that must stay, apart from g20; 691 of 691 filter tests.

## Fix, made by the sub-lead after Collin's answer (Decision 16)

**Cause:** the code reader added for g14 ran before the older quote reader and took over values that one already handled. Every fix to it broke another case. So it is taken out, not corrected again.

- Filter: 17ee92553, plus g15, plus one rule for inline code. The rule adds a removal only where the older reader found nothing, stays on one line and skips an empty pair.
- Chat: `problem-report.js` replaces each code block with "[code block left out]" before the machines, the filter and the 4,000 character cut. A block that never closes, or closes in a way Markdown does not accept, takes the rest of its message.
- Note: code blocks stay, with the known limit Collin accepted.
- While testing, the sub-lead found and fixed a crash in the new cut: a run of about 100,000 backticks made the whole report fail.

The comparison now looks both ways, for secrets that stay and for useful text that goes, and its inputs include escapes, empty pairs and markers. Results are in COMPLETION.md.
