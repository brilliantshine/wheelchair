# Remediation 6 — after verification attempt 6 on 17ee92553

By the lead's word nothing starts; the lead takes the choice to Collin. The sub-lead reproduced all three with `filterText`.

## Gap list

- **g14, value on the next line** (S10 rule 2): the secret stays when its label ends the line and the value follows in a fenced code block, or in backticks on a line that is not indented. Real source: a chat reply such as "Here is the new token:" with a code block under it. Cause: a value on the next line is followed only when that line is indented deeper than the label (`indentedLine` in `viewer/app/report-filter.js`). Values with a known key shape, or long mixed runs, are still removed by other rules.
- **g15, quoted index** (S10 rule 2): `os.environ["API_TOKEN"] = "x"`, `process.env['API_TOKEN'] = 'x'`, `headers["Authorization"] = "x"` and PHP's `$cfg['password'] = 'x'` stay. Real source: a settings line quoted in chat. Cause: only a quote mark and emphasis may stand between name and sign (`secretField`), not `]`. The verifier was unsure whether this is rare.
- **g16, apostrophe in a shell-quoted value**: rare path, in PLAN.md Accepted Risks.

g1 to g13 are closed. g11, g12 and g13 were tried with fresh inputs; the others through their regression tests.

## Fixes, made by the sub-lead after Collin's choice (Decision 14)

- g14: a label that ends its line takes the backticks or the code block below it as its value, with up to two blank lines between, also when the line breaks are written out.
- g15: `]` may stand between a quoted name and its sign.

Both are in `viewer/test/report-filter.test.js` with exact output, beside similar text that must stay.
