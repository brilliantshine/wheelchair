---
slug: fewer-full-test-runs
status: confirmed   # draft | confirmed
mode: thorough
created: 2026-11-28
---

# Fewer full test runs during verification

## What we're building

Changes to wheelchair's verification workflow—and, if needed, its default verification level—so threads run the full test suite far less often while still catching regressions before pushing. Threads will rely on targeted checks while iterating on fixes, avoid duplicating test runs between verifiers and an active full run, and use a clear default for routine threads.

## Why — the problem

Today, a full-verification thread starts a fresh full test run on every verification pass, every fix round, every small or after-done fix, and every PR repair or conflict merge. Because full runs queue behind each other on the machine—and verifiers also run targeted tests at the same time on the same commit—threads repeatedly block each other as the test suite grows.

## What good looks like

- Intermediate fix rounds use targeted checks rather than triggering a full test run on every pass, reserving the full run for when the change is ready to push.
- Verifiers do not run overlapping targeted tests on top of an already-running full test suite for the same commit.
- Routine threads have an intentional default verification level (full vs quick) that fits how Collin works, without weakening the safety guarantee when full verification is chosen.

## Not doing

- Speeding up individual test suites or rewriting tests (covered by the earlier thread).
- Removing the pre-push full-suite check for threads running under full verification.
- Changing how `skip` verification behaves.

## Constraints

- Must follow `CONTRIBUTING.md` and keep workflow rules in their canonical `protocol/app/` files.
- A full-verification thread must still have the pushed commit covered by a passing full run before pushing (unless the user chooses to push as it is).
- Protocol edits apply to newly started sessions, not already-running ones.
