---
slug: verifier-report-recovery
status: confirmed
mode: thorough
created: 2026-12-12
---

# Recover missing verifier reports

## What we're building

Recover a verifier's report when the app learns the verifier finished before it can read the report. Show the build owners when the app cannot match a report to its original completion, and give them a way to authorize a replacement check while preserving the evidence.

## Why — the problem

The Mockups verifier returned two FAIL reports on resend, but neither appeared in the build's verification record. The verifier's saved record lacked the transcript identifiers needed to match those reports back to the completion. A temporary read failure can also leave a finished check without a report, even if its transcript becomes readable later.

## What good looks like

- A legacy Codex completion survives a service restart while its transcript is unreadable. When the source becomes readable, the app delivers one report for the original verifier and turn, even if the transcript contains a later answer.
- The build shows an unresolved report when the match cannot be proven. An authorized replacement check preserves the original evidence, and the build still needs a valid verification result.
- The Mockups build owners have a runbook for inspecting their existing evidence and choosing the appropriate recovery path.

## Not doing

- Changing the Mockups feature or taking over the owning build's remediation.
- Moving ordinary transcript-backed report reads out of event intake, which the parent assigned to thread `bf57f249f56e`.

## Constraints

- Reuse the parent feature's durable event intake.
- Keep the Mockups worktree and authorization with its owners. A shared checkout alone cannot prove transcript ownership.
