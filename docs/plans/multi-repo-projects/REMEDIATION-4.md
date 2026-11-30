# Remediation 4 — `multi-repo-projects` (Full-run failure)

- **Failed commit:** `0d7fef4860bec6ab555ddec2a0ac72133ff10d33`
- **Failing test file:** `viewer/test/app-done-gate.test.js`
- **Retry command:** `node --test viewer/test/app-done-gate.test.js`

## Failure

In `bash test-support/full-run.sh` on `0d7fef4860bec6ab555ddec2a0ac72133ff10d33`, 7 of 8 suites exited 0 (`viewer-browser`, `machine`, `test-support`, `sensitivity`, `codex`, `install`, `sudo-helper`), and `viewer-node` failed one test in `viewer/test/app-done-gate.test.js:49` (`invalid schema and URL skip gh, and refusal never writes the thread`):

- Expected error matching `/invalid or missing field: head/` when `done` has `pr_url` and missing `head` (`head: undefined`).
- Received `'provide either pr_url and head or prs'` from `viewer/app/card.js:230`.

## Fix

Updated `viewer/app/card.js:230` so when `card.prs === undefined`, missing `pr_url` returns `'invalid or missing field: pr_url'` and missing `head` returns `'invalid or missing field: head'`, while combining `prs` with `pr_url`/`head` still returns `'provide either pr_url and head or prs'`.
