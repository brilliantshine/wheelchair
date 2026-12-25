# Remediation 1

Verification attempt 1 checked 192d2696d and failed. The gaps, as reported:

- GAP g1: S10 rule 2 — JSON object values after secret keys (`token`, `secret`, `password`, `passwd`, `api_key`/`api-key`/`apikey`, `authorization`, `cookie`) are not consumed as a whole JSON value; `secretValue` only handles quoted strings and JSON arrays (`rest[0] === '['`) and falls back to `/^[^,}\]\s]*/`, leaving inner secret values exposed — `viewer/app/report-filter.js:72-98`; `filterText('{"token": {"value": "supersecret999"}, "ok": true}', {})` returns `'{"token": [filtered secret] "supersecret999"}, "ok": true}'`.
- GAP g2: S10 rules 1–7 — `filterText` protects any `<wheelchair>/[^\s"'<>]*` token as a finished slot before Rules 1–7 run and without checking the seven allowed repo code directories, so an input containing `<wheelchair>/...` bypasses known-secret, credential, email, path, address, and name filtering — `viewer/app/report-filter.js:44`; `filterText('<wheelchair>/viewer/token=my-secret-val', { secrets: ['my-secret-val'] })` returns `'<wheelchair>/viewer/token=my-secret-val'` and `filterText('<wheelchair>/viewer/bob@example.com', {})` returns `'<wheelchair>/viewer/bob@example.com'`.
- GAP g3: S10 rules 5 and 7 — The `/wheelchair/assets/` exemption has no path-start lookbehind and runs before the generic absolute-path rule, so a non-app absolute path ending in `/wheelchair/assets/...` is split into a single-slash prefix plus a protected slot and leaks both the prefix path and any known name inside it — `viewer/app/report-filter.js:127-129`; `filterText('/secretclient/wheelchair/assets/app.js', {})` returns `'/secretclient/wheelchair/assets/app.js'` and `filterText('/foo/wheelchair/assets/alice.js', { usernames: ['alice'] })` returns `'/foo/wheelchair/assets/alice.js'`.
- GAP g4: S10 rule 6 — Rare path: An unbracketed IPv6 address with a zone identifier followed by a colon (standard `addr: message` log format) backtracks out of the optional `%zone` group due to `(?![a-zA-Z0-9:])` and leaves the zone identifier unfiltered — `viewer/app/report-filter.js:132`; `filterText('fe80::1%eth0: connection refused', {})` returns `'[filtered address]%eth0: connection refused'`.

g1 to g3 are fixed in one task because they sit in one function of one file and would otherwise run one after another. My own probes widened g1 to the other value forms Node and JSON print.
g4 is a rare path and is in Accepted Risks.

The verifier's sandbox had no browser, no Playwright and no history, so it did not run the picker, the browser specs or the picture comparison. The sub-lead ran those specs on a708eb766 and compared the pictures.

## Task R1 (g1, g2, g3)

You own only `viewer/app/report-filter.js` and `viewer/test/report-filter.test.js`. Extend the existing table; no new test file.
The independent check found three leaks (attempt 1). They are confirmed. Write the cause note first (see "Fixing the cause"), put it in the commit
message after `Cause:` and in a **Cause** section of the report, and change what the note blames.

### Gap g1: structured secret values are only partly removed (S10 rule 2)

`secretValue()` understands a quoted string, and an array only after a quoted key on one line. Everything else is cut at the first space, so the secret after it stays.
Give it one reader for a whole value, used for every key, header names included, whether or not the key is quoted:
- separators: `=`, `:`, and also `=>`, `==`, `===`, `:=` as one separator;
- quoted: `"`, `'` and backtick, with escaped quotes as today, and a Python prefix (`u'..'`, `b'..'`, `r'..'`);
- `{...}` and `[...]`, nested in each other to any depth, quotes inside respected, across line breaks when the brackets balance. If they never balance, take to the
  end of that line, and never less than today;
- the forms Node prints: a type name before the bracket (`Map(1) {`, `Buffer(5) [`, `Headers {`, `[Object: null prototype] {`), and `<Buffer 5a 71>` to its `>`;
- a value that starts on the next, further indented line with a quote or a bracket (Node wraps long strings this way).
For an unquoted plain value nothing changes. For an unquoted header the rest of the line still goes too.
The whole value becomes `[filtered secret]`; text after it stays. `null`, `true` and numbers after a quoted key keep today's result.
It must stay linear: 1 MiB of `token:{` or of `"token":[` must finish in under a second.

Inputs (S stands for an invented secret; none of it may remain, and `kept` must):
`{"token": {"value": "S"}, "kept": true}`; `{"password":{"a":{"b":"S"}},"kept":1}`; `token: { value: 'S', x: 1 } kept`; `{"secret":{"v":"a } b S"},"kept":true}`;
the first one with every quote escaped as `\"`; the first one cut off before its closing brackets; the first one pretty-printed over six lines; `token: [ 'S two', 'b' ] kept`; `token: [\n  'S two'\n]\nkept`;
`Map(1) { 'token' => 'S two' } kept`; `token == 'S two' kept`; `token := "S two" kept`; ``token: `S two` kept``; `{'password': u'S two'} kept`; `secret: Buffer(5) [ 'S' ] kept`;
`secret: <Buffer 5a 71 39> kept`; `token:\n    'S two',\n  kept: 1`; `authorization: { scheme: "Basic", v: "S" }\nkept`; `cookie: [ 'a=S', 'b=S' ]\nkept`.

### Gap g2: any text starting `<wheelchair>/` skips the whole filter (S10 rules 1 to 7)

Line 49 protects `<wheelchair>/...` before every rule. Remove that early protection. Protect such a path at the place where install paths are written (line 138), after secrets, credentials, emails
and links, and under the same condition: the first part is one of the seven code directories. For both forms a path with a `..` part is not protected.
- `<wheelchair>/viewer/token=my-secret-val` with that known secret, `<wheelchair>/viewer/bob@example.com`, `<wheelchair>/private/alice/x`, `<wheelchair>/viewer/../../home/alice/x`: nothing private remains.
- `<wheelchair>/viewer/app/hub.js:12` stays as it is. Filtering twice still changes nothing.

### Gap g3: `/wheelchair/assets/` inside another path is protected (S10 rules 5 and 7)

Line 145 matches in the middle of a path. Require the same start as the path rule on line 147 (its lookbehind), and give no protection to a path with a `..` part.
- `/secretclient/wheelchair/assets/app.js`, `/foo/wheelchair/assets/alice.js` and `~/wheelchair/assets/alice.js` with the user name `alice` become `[filtered path]`; `./wheelchair/assets/alice.js` loses the name;
  `/wheelchair/assets/../../home/alice/f` loses the path.
- `/wheelchair/assets/app.js:3:4`, and the same behind the known origin with a query, stay as today.

Out of scope, leave as is: `--token value`, `curl -u`, and the zone name after an IPv6 address (`%eth0`), which is an accepted risk.

### Tests

One table row per input above, named `g1 ...`, `g2 ...`, `g3 ...`, with the exact output, plus one linear-time case per opening form. All 201 existing cases keep their expected output; if one must change, stop and message
`wc-45e44956359b-sub-lead` instead of editing it. Break each of the three fixes once, see its rows fail, restore, and give the table in the report.

### Validation

- `npm --prefix viewer test -- test/report-filter.test.js`
- `npm --prefix viewer test -- test/problem-report.test.js`
- `node /tmp/p4.js $PWD` and `node /tmp/p5.js $PWD` from your worktree root: more inputs of mine. Read each output line yourself, list in the report any private value that remains and why, and paste nothing else from them.

Report: `docs/plans/problem-report/reports/R1.md`. Send one result, when everything is committed.

## R2 — second part of g1 and g3

R1 closed every example the verifier gave. The sub-lead's own inputs then found the same rules failing on triple-quoted strings, strings and
blocks that run over a line break, an assets path behind a drive letter, and a second pass that dropped text after an existing marker. R2 fixes
those five rules in the same two files before attempt 2.
