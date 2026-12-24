# Remediation 2 — after verification attempt 2 on ff89ceedd

## Gap list (verbatim)

GAP: [g5-marker-prefix] S10 rule 2 / S7 Saved keys — When an unquoted secret value or header starts with a saved project key, the rest of the secret stays in the report. The hub replaces saved-key ranges with `[filtered secret]` before it runs the filter (`viewer/app/problem-report.js:188`). The filter then treats a value starting with any existing marker as finished and leaves the rest alone (`viewer/app/report-filter.js:51` and `:184`). S10 rule 2 says an unquoted `authorization` or `cookie` value runs to the end of the line. — I ran `noteReport` with the real `reportLogs` and a real key store holding the invented key `invented-key-id-77`:
- `Authorization: invented-key-id-77:TAILPASS` → `Authorization: [filtered secret]:TAILPASS`
- `Cookie: invented-key-id-77=1; session=TAILPASS` → `Cookie: [filtered secret]=1; session=TAILPASS`
- `token=invented-key-id-77.TAILPASS` → `token=[filtered secret].TAILPASS`
- `password: invented-key-id-77TAILPASS` → `password: [filtered secret]TAILPASS`

All four replies had `unchecked: []`, so the user gets no warning.

## R3 — g5

Cause: the hub writes saved-key markers into the text before the filter sees it, so the filter cannot tell a marker placed just now (the value around it is
still unread) from one that was already in the text (a finished value). R2 widened the "finished" rule from headers to every key, which widened the leak.
Fix: the hub hands the key ranges to the filter and the filter places those markers itself, as it already does for known secrets.
