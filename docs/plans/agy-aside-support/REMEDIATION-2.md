# Remediation 2

Full-run suite on verified commit `25cc69da3c17a5302865953545cc151e14364d05` failed `viewer-node` (1 failure out of 681 tests).

- **Failed commit**: `25cc69da3c17a5302865953545cc151e14364d05`
- **Failing test file**: `viewer/test/app-snapshot.test.js`
- **Retry command**: `node --test viewer/test/app-snapshot.test.js`

## Gaps (verbatim)

- GAP: Full-run `viewer-node` failure in `viewer/test/app-snapshot.test.js:76:1` (`list matches the captured response without rereading unchanged files`) — `viewer/app/routes.js:779` unconditionally added `asides: []` to threads whose stored record has no `asides` property (`(record.asides || []).map(...)`), breaking the captured thread-list snapshot. (`viewer/app/routes.js:1003` in `POST /threads/:id/open` uses the same `(thread.asides || []).map(...)` pattern.)

## Task R2

- **Objective**: In `viewer/app/routes.js:779` (`listThreads`) and `viewer/app/routes.js:1003` (`POST /threads/:id/open` `clean`), only map `asides` through `asides.publicAside` when `record.asides` / `thread.asides` is present (`Array.isArray(...)` or `record.asides ? { asides: record.asides.map(...) } : {}`) so records without `asides` do not gain a synthetic `asides: []` field.
- **Ownership boundary**: `viewer/app/routes.js`, `docs/plans/agy-aside-support/reports/R2.md`.
- **Lane**: `standard` / `--provider gpt`.
- **Validation**:
  - `node --test viewer/test/app-snapshot.test.js viewer/test/app-asides.test.js viewer/test/char-hub-dispatch.test.js viewer/test/minimal-manifest.test.js`
  - `node --test machine/test/name-guard.test.js`
