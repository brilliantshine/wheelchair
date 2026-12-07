# Verification remediation 6 — Viewer sluggishness

Independent verification passed `518b49071f7ff9674eeea9a2f225b4e0bd0daca9`. The starter ran the complete suite on that exact commit and found one non-baseline failure across two browsers. The comparison commit is `43ff7dd6a0daf6193ac13072a083ce24caee880d`.

## Full-run finding

- GAP: `viewer/test/app-verification-options.spec.js`, Thread page, “a poll that lands while the save is pending does not undo the new level.” Chromium and Firefox both failed at `res.json()` with `Error: response.json: Response body is unavailable for redirect responses` at line 200. The fixture tried to parse an empty matching 304. Its original assertion requires stale JSON during a held verification save.
- The same case at the comparison commit passed once in Chromium and once in Firefox. It is a non-baseline branch failure. The other 2,754 executed browser tests passed, 47 were skipped, and all eight non-browser suites exited 0.

The exact retry command for the next verifier is `npm --prefix viewer run test:browser -- app-verification-options.spec.js`. Both browsers are selected for this file.

## Task

| Task | Ownership | Deliverable | Validation |
|---|---|---|---|
| R12 | Verification-level browser fixture and task report | Keep the original old JSON and header mutation assertions using unconditional reads scoped to the held-save case | Whole affected spec in Chromium and Firefox, plus dedicated chat stability suite |
