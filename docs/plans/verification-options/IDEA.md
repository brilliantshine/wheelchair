---
slug: verification-options
status: confirmed
mode: thorough
created: 2026-11-28
---

# Shorter or skipped verification

## What we're building

Three verification levels — **Full** (the existing default), **Quick**, and **Skip** — configurable as a per-project default and overridable on individual threads. Fast-moving projects like game development can default to Quick or Skip so changes reach a pull request without waiting through full multi-pass verification, while still allowing any thread to step up to Full when needed.

## Why — the problem

Full automated verification runs up to two cross-family verifiers, full test suites, and a separate post-done agent check. On projects where the user is already running, playing, and testing every change themselves, that process slows down iteration and burns time on checks the user is about to do directly.

## What good looks like

- Each project can have a default verification level (`Full`, `Quick`, or `Skip`), defaulting to `Full` when not set.
- Any individual thread can override its project's default verification level.
- **Full** runs the existing verification process unchanged.
- **Quick** runs a single verifier focused on essentials (build/tests pass and the main request works), skipping a second cross-family verifier and the post-done agent check.
- **Skip** skips verification and the post-done agent check, going straight from build to push and pull request.
- The thread clearly shows whether work was fully verified, quick-checked, or skipped, and auto-merge never treats skipped or unverified work as fully verified without explicit policy.

## Not doing

- Changing the default `Full` verification behavior for projects that do not opt into `Quick` or `Skip`.
- Skipping plan review or changing plan modes (`thorough`, `two-part`, `proof-of-concept`); those stay separate from verification depth.

## Constraints

- Existing threads and projects with no verification level set behave identically to `Full`.
- Unverified or skipped changes must never silently masquerade as fully verified on the `done` card or bypass auto-merge safeguards unexpectedly.
