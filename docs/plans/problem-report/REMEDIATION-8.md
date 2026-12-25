# Remediation 8 — after verification attempt 8 on c18f49462

Nothing started: the lead asked to be told first if g17 or g18 is still open. The sub-lead ran each input on the commits of attempts 4 to 8.

## Gap list

- **g18, tilde fence on the label's own line**: `Password: ~~~` with the value on the next line and a closing `~~~` keeps the value; the `~~~` itself is taken for the secret. Open on every earlier commit as well. Cause: the same-line half of `codeStartAt` in `viewer/app/report-filter.js` accepts only backticks. The lead's description of the fix said "backticks or tildes", so this is the fix left incomplete.
- **g19, a value in one backtick that spans lines, on the indented line below its name**: ``const password =`` and below it ``  `abc``, then more lines up to the closing backtick. Only the first line goes. The verifier listed this as a new limit because it could not see older commits. It is not new: the value went whole on df1a33a3e, b2bc38a7a and 17ee92553, and stays since the g14 fix (4755db956). That fix took over single backticks below a name from the quote reader and stops at the end of the line. Attempt 7 did not notice it. An earlier leak coming back blocks under Decision 14.

New known limit: a fence that opens inside a list item below its label.

## Closed

g17 below the label (43,200 generated inputs), g18 for backticks (2,880 inline, 486 fences), the g14 parts that attempt 7 listed, and the text that must stay (28 samples).

## Also seen

`R4.4 1 MiB of short flags` has a limit of 1,000 ms. It takes about 500 to 700 ms here and took 1,012 to 1,299 ms in the verifier's sandbox under heavy load. On df1a33a3e it took about 350 ms; the added names and shapes made it slower. It could fail a full run on a busy machine.

## Fixes, made by the sub-lead on the lead's word

- g18: a tilde fence can open on the label's own line.
- g19: a value in one or two backticks can span lines again, below its name as well.
- When `codeValue` finds no code it now leaves the text to the older readers, instead of ending the search. A before-and-after comparison (below) showed other rare shapes that had come to remove less than on 17ee92553: a value that itself starts with `~~~`, a password that holds a backtick, and three backticks around a value of several lines.
- The timing tests check that time grows in step with the input (four times the text, less than nine times the time, best of three) on 32 and 128 KiB. With `WHEELCHAIR_PERF_TESTS=1` they run on 256 KiB and 1 MiB. Taking out the memory in `search` makes one of them fail, as it should.
- Matching the names in one pass was looked at and left out: the wider name list costs about 9 ms for 1 MiB. Nearly all of the time goes to the email, link and path rules. The rise since df1a33a3e, about 100 ms for 1 MiB of ordinary log, came mostly before the list was widened.

## Before-and-after comparison

The sub-lead ran 982,800 generated inputs (names, signs, quoting, code and values in combination) through the new filter and through 17ee92553, c18f49462 and df1a33a3e. No secret that an older version removes stays in the new one, and filtering twice changes nothing. 70,689 recorded inputs (every short input of both test files and of the sub-lead's probes) were compared with 17ee92553 as well; the six kinds of difference are all deliberate and listed in COMPLETION.md.
