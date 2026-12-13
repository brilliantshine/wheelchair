---
slug: engineering-design-guidance
status: confirmed
mode: thorough
created: 2026-12-13
---

# Compare designs when ownership is in question

## What we're building

Update Wheelchair’s protocol and guide to help leads decide when a planned feature needs a comparison of designs. Use the existing planning assignment when there is a meaningful choice about where a rule or state belongs or how modules should share responsibility.

## Why — the problem

The pilot playbook explains how to run a full trial on one feature. Leads need shorter guidance for deciding when design advice is useful in ordinary planning and for checking whether the chosen design made it into the patch.

## What good looks like

- A lead can tell when a design comparison is worth asking for and keep an ordinary fix lightweight.
- The feature plan records the recommendation, its trade-offs and where the behavior or state should live.
- Existing independent plan review can assess that promise, and existing verification can check it against the finished diff.
- The disposable follow-up exercise remains available when stronger evidence would help. Both pilots passed its three checks. Their initial designs were estimates, so the results establish no time savings.

## Not doing

New runtime roles, settings or a broad codebase audit.

## Constraints

Keep this to a small protocol and guide patch. Build on the [pilot playbook](https://github.com/brilliantshine/wheelchair/pull/371) and the engineering pilot results for [thread history search](../thread-history-search/COMPLETION.md#engineering-pilot) and [message start confirmation](../confirm-agent-message-start/COMPLETION.md#engineering-pilot).
