# Remediation 4 — after verification attempt 4 on df1a33a3e

By the lead's rule the gaps went to the lead before any fix. The sub-lead reproduced all three with `filterText`.

## Gap list

- **g8, IPv6 address with a port** (S10 rule 6): an unbracketed IPv6 address followed by `:port` stays when address and port together are not a valid address: a full eight-group address with any port, or a shortened one with a
  five-digit port. Node writes its connection errors this way (`connect ENETUNREACH <address>:7374 - Local (:::0)`). Cause: the rule takes address and port as one run and gives up when that run is not an address. Older than R4; it was there on 16607a4df.
- **g9, escaped printable characters** (S10 rules 2, 5, 6, 7): private text right after a JSON escape such as `\u2018`, `\u201c` or `\u003c` stays, a key shape included. Python's `json.dumps` writes curly quotes this way.
  Cause: the shared start rule from R4 lists only control characters.
- **g10, shell default value** (S10 rule 5): `${ROOT:-/opt/x/y}` keeps the path. Known home and project folders are still removed. Cause: a path may not start after a `-`.

g1, g2, g3, g5 and g6 are closed. g7 is closed for the forms it reported; g9 is the rest of its cause.

## R5 — g8, g9, g10

Started on the lead's word; attempt 5 waits for the bar Collin sets. One worker fixes each gap at its shared rule: the port is split off before an IPv6 address is judged; a value may start after any written-out character escape;
a path may start after a `-` that does not itself follow a letter, digit or `-`. Curly quotes, raw or written out, count as quotes around a secret value. All of it goes into both matrices.
