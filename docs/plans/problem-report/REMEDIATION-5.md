# Remediation 5 — after verification attempt 5 on b2bc38a7a

By the lead's rule the gaps went to the lead before any fix. The sub-lead reproduced g11, g12 and g13 with `filterText`. All three meet Decision 13's bar.

## Gap list

- **g11, next field swallowed** (S10 rule 2): with a written-out `\r\n` or `\n` between fields on one line, an unquoted secret value runs through the break and takes the next field's name with it, so that field's own value stays:
  `X-Api-Key: keyS1\r\nAuthorization: Basic dXNlcjpwYXNz\r\n` leaves the login. Real source: Python `http.client` debug output; JSON logs that hold a tool's output. Cause: an unquoted value ends only at real white space (`viewer/app/report-filter.js:182`), and the search goes on after it (`:295`).
- **g12, Markdown label** (S10 rule 2): `**Password:** hunterS2` loses the `**` and keeps the password; `**Password**: hunterS2` is unchanged. Real source: a chat message with login details under a bold label. Cause: the field pattern allows only a quote mark or backtick between name and sign, and nothing between sign and value (`:289`).
- **g13, short host name** (S10 rule 7): with the host name `Zeds-MacBook-Pro.local`, the short form in `zed@Zeds-MacBook-Pro ~ %` stays. Real source: the default Mac terminal prompt in a pasted line. Cause: only the full host name is a known value.

Rare paths, recorded in PLAN.md Accepted Risks: colour codes around a field name, YAML block values, a type annotation before the value, names and values printed as separate items.

g1, g2, g3, g5, g6, g7, g8, g9 and g10 are closed.

## Fixes, made by the sub-lead on the lead's word

- g11: the search goes on inside an unquoted value, so the next field on the line is found. The value itself is still removed up to white space, so a password that holds `\n` never leaves a rest behind.
- g12: a bold or italic mark may stand between name, sign and value. `API key`, `secret key`, `access key` and `private key` may be written with a space.
- g13: a host name is known whole and without its domain, where the known names are gathered.
- Found in real tool output (see the plan's Log): flags with a separate value, quoted list items, "is" before a quoted value, Markdown and database tables, whole quoted pairs, `_PASS`, `_auth`, `requirepass`, capital `..._KEY` names, and logins given to curl, mysql, sshpass and Go database addresses.

Each has its exact output in `viewer/test/report-filter.test.js`, next to a set of similar text that must stay.
