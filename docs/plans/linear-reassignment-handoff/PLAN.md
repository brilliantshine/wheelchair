---
slug: linear-reassignment-handoff
status: planning
created: 2027-01-01
---

# Hand off a thread when its Linear issue is reassigned

**Idea** · [IDEA.md](IDEA.md)  
**Current behavior** · [MAP.md](MAP.md)

## Open Questions

### Q2 — Agree the mockups

Review the sender's pending offer and approval, the recipient's board, and the sender's pickup status as a set.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|
| 1 | File upload is new to the shared service | Verify OAuth read/write with JSON upload, issue attachment, authenticated download and the workspace's file limit using synthetic content in an authorized test workspace. | Workspace sharing scope raised | Linear documents the steps and workspace-level authorization. Real API behavior remains to verify. |

## Decision Log

| # | Decision | Rationale | Source |
|---|---|---|---|
| D1 | Use Thorough mode. | Covers sharing, the normal handoff, and recovery paths. | user |
| D2 | Require a separate sharing confirmation for the specific file and Linear issue. | The reassignment changes ownership. The upload shares chat history with everyone who can see the attachment and potentially any workspace member who gets the URL. | defaulted |
| D3 | Use the existing workspace issue feed and Git handoff infrastructure as starting points. | Reassignment is already observed by the board and Git already arbitrates competing claims. | defaulted |
| D4 | Let work finish before the sender reviews the handoff. | Keep the offer visible during work and show what still needs to finish. | user, card `30b5ef02-a655-64a9-3f26-7ae7310598d6` |

| D5 | Reserve and approve a specific staged export, then publish those exact bytes. | The current export already saves staged bytes and a digest before pushing, and preserves the attempt if its outcome is uncertain. Keep those properties through preview, upload and recovery. | defaulted |
| D6 | Show pickup only after the recipient's import applies and its issue link is saved. | The current banner detects any remote branch movement, which also includes an interrupted pickup or unrelated branch update. Reserve the Git claim for arbitration and use a receipt on the existing attachment for sender status. | defaulted |
| D7 | Verify Linear's file flow with synthetic files in an authorized test workspace when available. | Use local fixtures for automated validation. Linear documents presigned upload, issue attachments, and workspace-scoped download. Existing read/write sign-in is the first integration to test. | defaulted |

| D8 | Observe reassignment where the board applies the confirmed issue record. Refresh handoff attachment summaries independently on boards that show eligible issues. | Both the Linear feed and board write settlement reach the shared issue application step. Linear does not document an issue timestamp change when an attachment is added. | defaulted |

## Spec

- Show an offer on an eligible linked thread when its issue passes from the signed-in sender to a different assignee, whether the reassignment starts in Wheelchair or Linear. Observe the transition from admissible saved issue records at the shared board application step, including successful own writes. Baseline loads, pending local wishes and rejected writes do not trigger it. Treat repeated observations as the same offer. Show the pending offer while the thread is busy and explain what needs to finish. Let existing work settle and recheck the existing export gates before opening the review. The sender must still review and approve the upload once the file is ready.
- Stage a bounded export snapshot using the existing format builder, history filters and export digest. Bind approval to the saved export ID and digest, source thread and head, selected workspace, issue, and current assignee. Show the intended assignee, workspace, issue, and what the exact handoff file contains. Explain Linear's workspace-level file access and require a separate affirmative upload action. Require fresh review for changed assignment or workspace, branch or stage, or changes to the exportable content. On approval, recheck the live assignment and existing export gates and use the approved bytes. A retry after uncertain push or upload reuses the saved attempt, bytes and attachment identifier. Preserve the source export and a clear retry or take-back path when publication fails. [Linear file storage authentication](https://linear.app/developers/file-storage-authentication)
- Use the project's workspace through the shared Linear service for file upload, issue attachment and authenticated download. Linear documents a signed PUT followed by use of the resulting asset URL. The same asset URL on the same issue identifies an attachment on retry. [Linear upload API](https://linear.app/developers/how-to-upload-a-file-to-linear) · [Linear attachments API](https://linear.app/developers/attachments)
- Give the current assignee a pickup action on their board. Refresh attachment summaries in bounded batches for eligible assigned issues while relevant boards are open. Invalidate the cache when the selected workspace or person changes and refresh when an assigned issue first appears. Attachment discovery has its own refresh schedule. Expose only the attachment's display status or an opaque pickup ID in the board response. Before claiming, check the live assignee, workspace, issue, matching project and repository access, and reserve the same active issue link used by normal board starts. Reuse the Git claim to arbitrate competing imports. Link the issue before restarting the imported lead. The same successful pickup reopens the imported thread on retry. A recipient without Wheelchair can see the issue attachment in Linear. A recipient with Wheelchair and missing repository access sees the blocker before Wheelchair claims the branch.
- Save a durable receipt to publish against the same attachment after the recipient has applied the import and linked the issue. Bind it to the workspace, issue, attachment or export, expected assignee and Git claim. Reconcile and retry a lost receipt without importing again. The sender checks this receipt and matching claim evidence before showing a pickup. Preserve the issue/comment change feed and comment routing interfaces. [Linear attachments API](https://linear.app/developers/attachments)
- Invalidate obsolete offers when assignment changes. Before pickup, make the old handoff unavailable to the new or former assignee and let the sender reclaim the unchanged branch using the existing take-back path. After pickup, a return transfer starts from the recipient's current thread. Show when a previously shared file could still be opened by someone with its URL.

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
