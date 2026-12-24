# Remediation 3 — after verification attempt 3 on 16607a4df

## Gap list (verbatim, shortened where a line only repeats the evidence)

GAP: [g6-quoted-header-key] S10 rule 2: an unquoted `authorization` or `cookie` value is cut at the first space when the header name is in quotes or backticks, so the credential stays in the report. S10 says such a value runs "to the end of the line when unquoted". In `secretValue`, `viewer/app/report-filter.js`, `const plain = m[2] ? /[^,}\]\s]*/y : header ? lineAt : /\S*/y;` tests for a quoted key before it tests for a header. Every reply had `unchecked: []`, so the user gets no warning:
- `` `Authorization`: Basic aW52OlRBSUxQQVNT `` → `` `Authorization`: [filtered secret] aW52OlRBSUxQQVNT ``
- `"Authorization": Basic aW52OlRBSUxQQVNT` → `"Authorization": [filtered secret] aW52OlRBSUxQQVNT`
- `"Cookie": a=1; session=TAILPASS` → `"Cookie": [filtered secret] session=TAILPASS`
- `` `Authorization`: Basic invented-key-id-77:TAILPASS ``, where the middle part is a saved key → `` `Authorization`: [filtered secret] [filtered secret]:TAILPASS ``

GAP: [g7-escaped-line-break] S10 rules 2, 5, 6 and 7: private text straight after a written-out `\n` or `\t` is not filtered. The letter of the escape counts as part of the next word, so the "no letter before" checks fail. For paths this is `pathStart` in `viewer/app/report-filter.js`; IPv4 and the credential patterns use `\b`; names use the letter/digit lookbehind. JSON text and the `cmd:` line of a printed Node error have this form.
- App log and Machine log: the `cmd:` line of a printed `execFile` error kept `\\n/opt/privclient/app/run.sh: not found\\n10.2.3.4 refused\\nmoonbase offline\\nAKIA… bad`.
- Browser errors: `Error: {"error":"failed\n/opt/privclient/x.sh missing"}`, with a written-out `\n`, came back unchanged.
- `{"level":"error","stderr":"x\n10.2.3.4 refused\n"}` was unchanged. So were the versions with a known user name, the Settings name, `~/privdir/x` and an `AKIA…` key.
- Same path check, other input: `cc -I/opt/TAIL/include -L/srv/TAIL/lib` is also unchanged.

## Causes, found with a matrix of 9,315 inputs

1. **Where a private value may start is decided separately by each rule, and only by "the character before is not a letter or digit".** After a written-out escape (`\n`, `\\n`, `\t`, `\u0000`), a colour code (`ESC[31m`, `\u001b[31m`),
   a short flag (`-I/opt/...`), an underscore (paths) or Chinese text, that character is a letter although a new word starts.
2. **A kept path (`<wheelchair>/viewer/...`, `/wheelchair/assets/...`) runs to the next space or quote**, so it carries what is glued to its end past every later rule: `<wheelchair>/viewer/a.js\n10.2.3.4`, `/opt/.../viewer/a.js,alice`.
3. **A quoted field name is taken as proof of JSON**, so an unquoted value after it is cut at the first space, comma or bracket.

## R4 — g6, g7

One worker fixes the three causes in `viewer/app/report-filter.js` and keeps a matrix of value kinds and surroundings as a test.
