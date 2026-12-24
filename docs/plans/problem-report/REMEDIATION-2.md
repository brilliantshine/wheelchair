# Remediation 2 — after verification attempt 2 on ff89ceedd

## Gap list (verbatim)

GAP: [g5-marker-prefix] S10 rule 2 / S7 Saved keys — When an unquoted secret value or header starts with a saved project key, the rest of the secret stays in the report. The hub replaces saved-key ranges with `[filtered secret]` before it runs the filter (`viewer/app/problem-report.js:188`). The filter then treats a value starting with any existing marker as finished and leaves the rest alone (`viewer/app/report-filter.js:51` and `:184`). S10 rule 2 says an unquoted `authorization` or `cookie` value runs to the end of the line. — I ran `noteReport` with the real `reportLogs` and a real key store holding the invented key `invented-key-id-77`:
- `Authorization: invented-key-id-77:TAILPASS` → `Authorization: [filtered secret]:TAILPASS`
- `Cookie: invented-key-id-77=1; session=TAILPASS` → `Cookie: [filtered secret]=1; session=TAILPASS`
- `token=invented-key-id-77.TAILPASS` → `token=[filtered secret].TAILPASS`
- `password: invented-key-id-77TAILPASS` → `password: [filtered secret]TAILPASS`

All four replies had `unchecked: []`, so the user gets no warning.

## R3 — g5

Cause: order. The hub swaps saved-key ranges for a marker first, so the secret rules (S10 rules 1 and 2) then read text where the start of a secret is
already gone, and stop there. R2 widened the "a marker is a finished value" rule from headers to every key, which widened the leak.
Fix (lead's decision): find every secret on the original text, join those ranges with the machines' ranges, and replace once. A saved key at the
start, middle or end of a longer secret then takes the whole secret with it, in every header, assignment, JSON form and unnamed credential.
