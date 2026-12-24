# Remediation 7 — after verification attempt 7 on 4755db956

Nothing started. The verifier reported two gaps and was unsure whether either blocks under Decision 14. The sub-lead reproduced both with `filterText`; all ten inputs came back unchanged, on 17ee92553 as well, so neither is new damage.

## Gap list

- **g17, other code fences** (S10 rule 2; the verifier's `g14-other-fences`): under a label that ends its line, a code block keeps its secret when its fence is not plain: an info string with a space, a quote or `#`, four backticks, `~~~`, or a fence inside a `>` quote. Cause: `valueBelowAt` in `viewer/app/report-filter.js` accepts exactly three backticks and a simple language word. S10 says "code block" without a limit.
- **g18, two or three backticks on the same line** (S10 rule 2; the verifier's `same-line-backticks`): ``Password: ```x``` `` and ``Password: ``x`` `` stay. Cause: the quote reader takes the first two backticks as an empty quoted value. S10 rule 2 already covers a value directly after `password:`.

g1 to g3 and g5 to g13 are closed with fresh inputs, g15 is closed, and g14 is closed for plain fences and single backticks. Everything that must stay stayed. Nothing outside the filter was found.

## Fix, made by the sub-lead on the lead's ruling

One function, `codeValue` in `viewer/app/report-filter.js`, reads Markdown code after a secret label, on the same line or below it:

- inline code closes with an equal run of backticks;
- a fence is a run of three or more backticks or tildes with any text after it, closed by a line with a run at least as long, also inside a `>` quote and with written-out line breaks.

It replaces the g14 pattern that knew only plain fences. A backtick value below a label inside a quoted reply is now covered as well, so that example left the known limits. "Here is the token for staging:" stays a known limit. The slow case the verifier noted (written-out line breaks, 7 seconds for 1 MiB) now takes under a second and is in the timing tests.
