# Remediation 5 — research-agent

Full test suite (`bash test-support/full-run.sh`) on Attempt 5 verified commit `f5fc28a01a00bbbf1c34936b8dff4b4990a1fa5f` passed `machine`, `test-support`, `sensitivity`, `codex`, `install`, and `sudo-helper` (all exit `0`), and surfaced one non-baseline failure in `viewer-node`:

- **Failed commit:** `f5fc28a01a00bbbf1c34936b8dff4b4990a1fa5f`
- **Failing test file:** `viewer/test/app-lessons-history.test.js` (`node --test viewer/test/app-lessons-history.test.js`)

*(Note on `viewer-browser`: `test/background-network.spec.js:101` passed 10/10 on rerun; `test/app-asides.spec.js:51` and `test/app-hidden-tabs.spec.js:79` were confirmed already failing with the exact same error at comparison commit `7b9a01e818d46163fe7336e9ae1d6c5e9fbdd426`.)*

## Gaps (verbatim)

- `FULL-RUN FAILURE (must-fix): viewer/test/app-lessons-history.test.js:67:1 (line 92) — history caps, removals, merge and waiting — Expected waiting: 84, actual waiting: 96. Line 91 builds arrivals from [...s.ROLES] (12 per role = 96 after adding researcher), while line 92 hardcoded 84 (7 roles × 12).`

## Tasks

### R5-1: Update expected `waiting` count in `viewer/test/app-lessons-history.test.js:92` for the 8th role (`researcher`)

- **Provider:** `gpt` (same provider that built T1)
- **Files:** `viewer/test/app-lessons-history.test.js`
- **Changes:**
  - On `viewer/test/app-lessons-history.test.js:92`, replace hardcoded `waiting: 84` with `waiting: arrivals.length` (96 for the 8 roles in `s.ROLES`, 12 per role).
- **Done when:**
  - `node --test viewer/test/app-lessons-history.test.js` exits `0` with all tests passing.
  - Changes are committed cleanly and reported in `docs/plans/research-agent/reports/R5-1.md`.
