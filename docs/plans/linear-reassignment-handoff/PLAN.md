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

| D9 | Approve the seven handoff mockups in the recorded order. | The sender can review the file, see when it is shared or picked up, and follow a return transfer. The assignee can pick up work or see what access is missing. | user, card `2cdd76ca-b360-a495-b162-94e97afba6b0` |

Approved screen set for D9, gallery version `gv-63aaf782-a32f-4ac3-ae12-bb9fbd37cd15`, approval group `ga-0b02f4c2-0d17-4fc4-8a55-990d37f5792c`.

| Card | Exact file | Screen | Size |
|---|---|---|---|
| `bbd1c90c-c65f-457b-b997-6f73b3114bfc` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-offer-busy-phone.html` | Sender thread — handoff offer while work is busy | 390 × 844 |
| `173041f9-bd72-40b8-b064-959213e32244` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-review-approval-phone-v2.html` | Sender — exact-file review and approval | 390 × 844 |
| `12adc394-001a-4da0-8a1c-5bcef28059b3` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-shared-phone-v2.html` | Sender thread — shared, waiting for pickup | 390 × 844 |
| `dffcc420-23d3-4614-9a62-96a904deae08` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-picked-up-phone-v2.html` | Sender thread — picked up elsewhere | 390 × 844 |
| `3e18b480-ce9a-4dc0-8688-4dc39f365cd5` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-pickup-phone.html` | Recipient board — one-step handoff pickup | 390 × 844 |
| `eaa5e854-efc8-419c-a72d-92a1b8563a24` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-blocked-phone.html` | Recipient board — access blocker | 390 × 844 |
| `be144cad-eb0d-41f8-95a4-7d094e49bf4f` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-board-desktop.html` | Recipient board — desktop context | 1280 × 800 |

## Spec

- Show an offer on an eligible linked thread when its issue passes from the signed-in sender to a different assignee, whether the reassignment starts in Wheelchair or Linear. Observe the transition from admissible saved issue records at the shared board application step, including successful own writes. Baseline loads, pending local wishes and rejected writes do not trigger it. Treat repeated observations as the same offer. Show the pending offer while the thread is busy and explain what needs to finish. Let existing work settle and recheck the existing export gates before opening the review. The sender must still review and approve the upload once the file is ready.
- Stage a bounded export snapshot using the existing format builder, history filters and export digest. Bind approval to the saved export ID and digest, source thread and head, selected workspace, issue, and current assignee. Show the intended assignee, workspace, issue, and what the exact handoff file contains. Explain Linear's workspace-level file access and require a separate affirmative upload action. Require fresh review for changed assignment or workspace, branch or stage, or changes to the exportable content. On approval, recheck the live assignment and existing export gates and use the approved bytes. A retry after uncertain push or upload reuses the saved attempt, bytes and attachment identifier. Preserve the source export and a clear retry or take-back path when publication fails. [Linear file storage authentication](https://linear.app/developers/file-storage-authentication)
- Use the project's workspace through the shared Linear service for file upload, issue attachment and authenticated download. Linear documents a signed PUT followed by use of the resulting asset URL. The same asset URL on the same issue identifies an attachment on retry. [Linear upload API](https://linear.app/developers/how-to-upload-a-file-to-linear) · [Linear attachments API](https://linear.app/developers/attachments)
- Give the current assignee a pickup action on their board. Refresh attachment summaries in bounded batches for eligible assigned issues while relevant boards are open. Invalidate the cache when the selected workspace or person changes and refresh when an assigned issue first appears. Attachment discovery has its own refresh schedule. Expose only the attachment's display status or an opaque pickup ID in the board response. Before claiming, check the live assignee, workspace, issue, matching project and repository access, and reserve the same active issue link used by normal board starts. Reuse the Git claim to arbitrate competing imports. Link the issue before restarting the imported lead. The same successful pickup reopens the imported thread on retry. A recipient without Wheelchair can see the issue attachment in Linear. A recipient with Wheelchair and missing repository access sees the blocker before Wheelchair claims the branch.
- Save a durable receipt to publish against the same attachment after the recipient has applied the import and linked the issue. Bind it to the workspace, issue, attachment or export, expected assignee and Git claim. Reconcile and retry a lost receipt without importing again. The sender checks this receipt and matching claim evidence before showing a pickup. Preserve the issue/comment change feed and comment routing interfaces. [Linear attachments API](https://linear.app/developers/attachments)
- Invalidate obsolete offers when assignment changes. Before pickup, make the old handoff unavailable to the new or former assignee and let the sender reclaim the unchanged branch using the existing take-back path. After pickup, a return transfer starts from the recipient's current thread. Show when a previously shared file could still be opened by someone with its URL.

### Transfer boundaries

- Keep every existing manual handoff file readable. Extend the format for Linear exports with an explicit version, approved export ID, connected workspace and issue IDs, expected Linear assignee ID, and a way to verify the file against its attachment. Preserve the existing history redactions and file-size cap. A manually downloaded Linear handoff follows the same live workspace, issue, assignment and attachment checks before claim as a board pickup.
- Preview the export locally. Show the readable history and the option to inspect the full file. Display the issue and who can see its attachment, including the workspace member who gets a copy of the file link. Recheck the approved snapshot immediately before publication. A change that would produce different user-visible approved content or point at a different recipient invalidates an approval that has not started publication.
- Freeze the source through the existing handoff export machinery before making the attachment discoverable. If upload or attachment publication is uncertain, surface a pending state and keep the durable attempt available for reconciliation. Reuse the staged bytes and the same asset URL once assigned. Do not let possibly published bytes fall back into a state that presents both threads as active.
- Treat assignment and attachment publication as separate remote writes. Recheck the signed-in workspace and assignment before each stage that writes or claims, and reconcile a conflicting reassignment after any in-flight write settles. A stale attachment cannot qualify for board pickup. Revoking an attachment or taking back work cannot recall its downloaded copies or guarantee the uploaded asset is inaccessible to people who already have the link.
- Distinguish a missing repository match or access from a temporary provider failure on pickup. Keep the downloadable Linear attachment available to people with access to the issue. Where an import has already claimed Git but has work left, offer recovery of that same import and keep the sender's pickup status pending until the receipt exists.
- Link the issue as part of local import application, and keep the existing verified-project, one-active-link and branch checks in the same flow. A conflicting active linked thread leaves the current work in place and does not claim the remote branch. Keep import and issue-link repair recoverable together across restart before resuming the lead.
- Reuse the existing Linear client queueing and workspace fences. Keep signed upload URLs and credentials inside the shared service, send the bytes to the signed destination with only the required upload headers, and bound authenticated downloads from the Linear storage host. Resolve retries by stable attachment identity and the latest saved stage. Never accept an asset URL or transfer receipt from browser input as its own proof.

### Planned verification

- Extend the existing handoff Node suites for staged bytes, changed approvals, prior file versions, interrupted export, and import/link ordering. Cover taking back before a claim and a later return from a newer export.
- Extend the Linear board sync and take-on suites for confirmed reassignment from the board and Linear, repeated changes, wrong account or workspace, attachment discovery after assignment, one active link and competing pickups.
- Extend the Linear workspace, writes and privacy suites with a local fake for upload negotiation, byte transfer, attachment publication and status receipts. Check lost responses, assignment or account change in flight, authentication boundaries, and duplicate operations.
- Extend the existing handoff and Linear board browser specs for the sender's preview and approval and the recipient's pickup and matching access error. Cover user-visible rendering and wiring in the browser, with recovery paths exercised by Node tests.
- Update the matching Linear and handoffs guide entries and their index. Use the repo's code checks and focused validation commands in the final Spec.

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
