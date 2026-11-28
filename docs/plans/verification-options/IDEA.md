---
slug: verification-options
status: draft
mode: thorough
created: 2026-11-28
---

# Shorter or skipped verification

## What we're building

Options to shorten or skip the automated verification process for fast-moving projects (such as game development) where the user iterates and tests changes directly.

## Why — the problem

Full automated verification takes time and extra agent turns after a build finishes. On projects where the user is already running, playing, and testing changes themselves, waiting through a full verification cycle slows down iteration without adding enough value.

## What good looks like

- Users can choose a lighter verification process or skip verification for fast-moving projects and threads.
- Projects that keep the default still get the full verification process unchanged.
- The thread clearly reflects whether a change was fully verified, lightly verified, or skipped.

## Not doing

- Removing or weakening the default full verification process for projects that want it.

## Constraints

- Verification shortcuts must not silently make unverified changes look fully verified to the user or to auto-merge safeguards.
