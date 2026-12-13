# Repair worker admission remediation 1

Verified revision 880885bec3697b66437abafff5308bc32a664c3e. Gemini 4 Neon independently passed the 158 viewer and 270 machine Spec tests.

GAP: repo law CONTRIBUTING.md:45 — Edits to `viewer/app/sessions.js` shifted lines after line 868 (+41 lines across lines 869–1080 and +9 lines at lines 3517–3535), leaving existing `docs/guide/` `Source:` references pointing at the wrong lines — `docs/guide/asides-diagrams-mockups.md:61` (`viewer/app/sessions.js:924-946`), `docs/guide/threads.md:60` (`viewer/app/sessions.js:1320-1329`, `1382-1425`), `docs/guide/threads.md:90` (`viewer/app/sessions.js:1354-1355`, `1396`, `1413`, `2654-2655`), `docs/guide/threads.md:215` (`viewer/app/sessions.js:1427`, `1474`), and `docs/guide/agents-and-models.md:45` (`viewer/app/sessions.js:3939-3949`).

## T5

Plan repair-worker-admission, task T5, verification remediation 1. Lead wc-d1a189c43e82-lead. Own only docs/guide/ Source citations tied to files already shifted by this branch, and docs/plans/repair-worker-admission/reports/T5.md. The independent verifier on 880885bec passed all behavior checks, but cited repo law CONTRIBUTING.md:45 for viewer/app/sessions.js Source citations that now point at the wrong lines. Use a scratch Python difflib.SequenceMatcher line map from the merge-base 817b2a06172ddcd3dc5cc12c97fcacbe142345cd for viewer/app/sessions.js to map each existing Source reference in docs/guide/ to the corresponding HEAD line(s). Audit other changed source files for shifted citations too, and preserve unrelated references, including the already remapped sub-lead.md references. Confirm each updated citation against the actual source. Do not change guide prose or production code. Report the remap method and check output. Validation: git diff --check and read back each mapped source reference. No real Mockups or Archive launches. If the same gate fails twice, stop and report rather than iterating. List each decision you made that this brief did not settle, one line each, naming the file or piece of the design it affected. Write 'none' if there were none.

## Integration

The deployed hub on `3d1468b56` refused the exact T5 request with `worker task is not active`. The authorized roster confirmed no T5 reservation. The lead authorized the sub-lead to integrate this citation-only remap directly after that refusal. Verify and Full stayed active.

A Python `difflib.SequenceMatcher` map compared each referenced line with the same source at `817b2a06172ddcd3dc5cc12c97fcacbe142345cd`. Every old endpoint matched a current source line. 19 references moved in five guide files. The resulting files matched the independently validated scratch copy. `git diff --check` exited 0.

```text
docs/guide/agents-and-models.md:45 `viewer/app/sessions.js:3939-3949` -> `viewer/app/sessions.js:3989-3999`
docs/guide/agents-and-models.md:64 `viewer/app/sessions.js:2913-2924` -> `viewer/app/sessions.js:2954-2965`
docs/guide/asides-diagrams-mockups.md:61 `viewer/app/sessions.js:924-946` -> `viewer/app/sessions.js:947-980`
docs/guide/assistant-and-project-lead.md:103 `viewer/app/sessions.js:2427-2428` -> `viewer/app/sessions.js:2468-2469`
docs/guide/assistant-and-project-lead.md:113 `viewer/app/sessions.js:3857` -> `viewer/app/sessions.js:3907`
docs/guide/projects-and-tools.md:61 `viewer/app/sessions.js:3382` -> `viewer/app/sessions.js:3423`
docs/guide/projects-and-tools.md:61 `viewer/app/sessions.js:3380` -> `viewer/app/sessions.js:3421`
docs/guide/threads.md:60 `viewer/app/sessions.js:1320-1329` -> `viewer/app/sessions.js:1361-1370`
docs/guide/threads.md:60 `viewer/app/sessions.js:1382-1425` -> `viewer/app/sessions.js:1423-1466`
docs/guide/threads.md:60 `viewer/app/sessions.js:1528-1551` -> `viewer/app/sessions.js:1569-1592`
docs/guide/threads.md:60 `viewer/app/sessions.js:2485-2540` -> `viewer/app/sessions.js:2526-2581`
docs/guide/threads.md:76 `viewer/app/sessions.js:2469` -> `viewer/app/sessions.js:2510`
docs/guide/threads.md:76 `viewer/app/sessions.js:2474` -> `viewer/app/sessions.js:2515`
docs/guide/threads.md:90 `viewer/app/sessions.js:2654-2655` -> `viewer/app/sessions.js:2695-2696`
docs/guide/threads.md:90 `viewer/app/sessions.js:1354-1355` -> `viewer/app/sessions.js:1395-1396`
docs/guide/threads.md:90 `viewer/app/sessions.js:1396` -> `viewer/app/sessions.js:1437`
docs/guide/threads.md:90 `viewer/app/sessions.js:1413` -> `viewer/app/sessions.js:1454`
docs/guide/threads.md:215 `viewer/app/sessions.js:1427` -> `viewer/app/sessions.js:1468`
docs/guide/threads.md:215 `viewer/app/sessions.js:1474` -> `viewer/app/sessions.js:1515`
39 references checked, 19 moved in 5 files.
```
