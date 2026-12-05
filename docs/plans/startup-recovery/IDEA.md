---
slug: startup-recovery
status: confirmed
mode: thorough
created: 2026-12-04
---

# Sign-in instructions for waiting leads

## What we're building

When the login check confirms that a waiting lead needs sign-in, the assistant names the provider, account and machine.

## Why — the problem

A startup notice can tell you a lead is waiting without telling you where to sign in.

## What good looks like

- When sign-in is needed, the notice gives a specific next step in Settings and names the account and machine.
- While the same sign-in issue persists, retries keep one request. It closes when it stops blocking the start.

## Not doing

- Changes to sign-in itself, usage-limit behavior, or general assistant notices.
- Keeping an accepted start through a pre-launch disconnect. That goes into its own follow-up.
- Diagnosing Codex refresh refusals when Settings shows the account signed in. That and the longer checks go into a follow-up.

## Constraints

- Sign-in instructions require evidence that the account needs sign-in.
- For Kimi, only confirmed absence of the configured managed account slot can establish sign-out. Existing Kimi setups keep the ordinary wait when credential evidence is unknown.
- The recovery applies to an accepted lead start that is still waiting.
