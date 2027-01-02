---
slug: linear-reassignment-handoff
status: confirmed
mode: thorough
created: 2027-01-01
---

# Hand off a thread when its Linear issue is reassigned

## What we're building

When someone else is assigned a Linear issue linked to a Wheelchair thread with work in progress, Wheelchair offers the sender a handoff. The sender can review what will be shared, including chat history, and approve attaching the handoff file to the issue. The new assignee can pick up the work from their Wheelchair board and continue on the same Linear issue.

## Why — the problem

Reassigning the issue changes who owns it in Linear, but the thread and its work history stay with the sender. The new assignee needs that context to continue, and the sender needs to know when the work has been picked up.

## What good looks like

- Reassignment from Wheelchair or Linear can surface an offer even while the thread is busy.
- The sender sees where the handoff file will go and what it shares before choosing whether to upload it.
- The assignee can pick up the handoff from their board in one step, and the sender's thread shows when it was picked up.
- The imported thread uses the existing Linear issue.
- Each person can tell what happened if the issue is assigned back or the assignee lacks Wheelchair or repository access.

## Constraints

- Reuse Wheelchair's existing handoff export and import.
- Require the sender's approval before uploading the handoff to Linear.
- Use the project's connected Linear workspace and add file upload to the shared Linear service.
