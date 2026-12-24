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
