---
slug: linear-reassignment-handoff
status: planning
created: 2027-01-01
---

# Hand off a thread when its Linear issue is reassigned

**Idea** · [IDEA.md](IDEA.md)  
**Current behavior** · [MAP.md](MAP.md)

## Open Questions

### Q1 — When work is running, should Wheelchair offer to pause it?

An issue can be reassigned while a lead or its helpers are working. Wheelchair can show the handoff as pending and tell the sender what needs to finish before sharing. An explicit pause action could also ask the thread to settle at a safe point, then open the same review. Recommend letting work settle and keeping the offer visible.

### Q2 — Agree the mockups

Review the sender's pending offer and approval, the recipient's board, and the sender's pickup status as a set.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| 1 | File upload is new to the shared service | Verify OAuth read/write with JSON upload, issue attachment, authenticated download and the workspace's file limit using synthetic content in an authorized test workspace. | Workspace sharing scope raised | Linear documents the steps and workspace-level authorization. Real API behavior remains to verify. |
| 2 | A remote branch can move for multiple reasons | Trace the existing Git claim and the sender banner to settle what counts as a pickup for this approved export, including a lost response and a failed import after claiming. | | Open |
| 3 | Wheelchair and Linear can change assignment independently | Trace how the existing board reconciles both paths and how the recipient can discover an attachment without a new change feed. | | Open |
| 4 | Approval occurs before upload | Trace which history, gallery and branch changes can invalidate a staged snapshot and which safe handoff gates already detect them. | | Open |

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| D1 | Use Thorough mode. | Covers sharing, the normal handoff, and recovery paths. | user |
| D2 | Require a separate sharing confirmation for the specific file and Linear issue. | The reassignment changes ownership. The upload shares chat history with everyone who can see the attachment and potentially any workspace member who gets the URL. | defaulted |
| D3 | Use the existing workspace issue feed and Git handoff infrastructure as starting points. | Reassignment is already observed by the board and Git already arbitrates competing claims. | defaulted |

## Spec

- Show an offer on an eligible linked thread when its issue passes from the signed-in sender to a different assignee, whether the reassignment starts in Wheelchair or Linear. Show the offer while the thread is busy, and preserve the existing checks before export.
- Show the intended assignee, workspace, issue, and what the exact handoff file contains. Explain Linear's workspace-level file access and require a separate affirmative upload action. A new destination or materially different file needs a fresh review. [Linear file storage authentication](https://linear.app/developers/file-storage-authentication)
- Use the project's workspace through the shared Linear service for file upload, issue attachment and authenticated download. Linear documents a signed PUT followed by use of the resulting asset URL. The same asset URL on the same issue identifies an attachment on retry. [Linear upload API](https://linear.app/developers/how-to-upload-a-file-to-linear) · [Linear attachments API](https://linear.app/developers/attachments)
- Give the current assignee a pickup action on their board. Reuse the existing handoff import and its repository checks. Keep the issue link on the imported thread. If Wheelchair or repository access is missing, leave a clear way to see the attachment or understand why work cannot resume.
- Invalidate obsolete offers when assignment changes. Plan recovery for reassignment before upload, after upload and after pickup. Distinguish an attached handoff from a pickup in the sender's thread.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|

## Check Once Built

| # | What to check | Round |
|---|---|---|

## Review Rounds

## Prior Work

## Implementation Tasks

## Log
