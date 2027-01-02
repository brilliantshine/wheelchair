---
slug: linear-reassignment-handoff
status: verifying
created: 2027-01-01
---

# Hand off a thread when its Linear issue is reassigned

**Idea** · [IDEA.md](IDEA.md)

**Current behavior** · [MAP.md](MAP.md)

## Open Questions

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---|---|---|---|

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

| D10 | Wait until the thread reaches a supported handoff point. | The existing handoff can carry a confirmed idea, an approved plan before building, a completed thread with an open PR, or a quiet package coordinator. A busy build has to finish building and checking before it can be handed over. | review-round-1 |
| D11 | Follow the current assignee while the sender's thread still holds the work. | An unassigned issue can be assigned directly to a teammate, and an issue can move again before pickup. Every new recipient needs a new approval. | review-round-1 |
| D12 | A return transfer advances the existing handed-off thread for that same issue. | The original thread's saved link is the correct one to keep. | review-round-1 |

| D13 | Approve the revised busy and return mockups in the recorded seven-screen set. | The busy screen shows the supported stopping point and the board shows pickup on the original linked thread. | user, card `642f8bdc-8eef-40d5-874b-1ca1631b8985` |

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

Approved screen set for D13, gallery version `gv-5c7b94f8-f857-4c94-8974-e7fe5874a237`, approval group `ga-1a6c1446-c022-4fd9-80eb-824a9bbff9b5`.

| Card | Exact file | Screen | Size |
|---|---|---|---|
| `da229114-716c-4c8a-80d0-ec4e09f342eb` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-offer-busy-phone-v2.html` | Sender thread — handoff offer while work is busy | 390 × 844 |
| `173041f9-bd72-40b8-b064-959213e32244` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-review-approval-phone-v2.html` | Sender — exact-file review and approval | 390 × 844 |
| `12adc394-001a-4da0-8a1c-5bcef28059b3` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-shared-phone-v2.html` | Sender thread — shared, waiting for pickup | 390 × 844 |
| `dffcc420-23d3-4614-9a62-96a904deae08` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-picked-up-phone-v2.html` | Sender thread — picked up elsewhere | 390 × 844 |
| `3e18b480-ce9a-4dc0-8688-4dc39f365cd5` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-pickup-phone.html` | Recipient board — one-step handoff pickup | 390 × 844 |
| `eaa5e854-efc8-419c-a72d-92a1b8563a24` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-blocked-phone.html` | Recipient board — access blocker | 390 × 844 |
| `aa4fa23f-932b-4f28-acf4-0e3978f0a52b` | `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-board-desktop-v2.html` | Recipient board — desktop context | 1280 × 800 |

## Spec

### Mockups

| Exact file | Screen | Size |
|---|---|---|
| `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-offer-busy-phone-v2.html` | Sender thread — handoff offer while work is busy | 390 × 844 |
| `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-review-approval-phone-v2.html` | Sender — exact-file review and approval | 390 × 844 |
| `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-shared-phone-v2.html` | Sender thread — shared, waiting for pickup | 390 × 844 |
| `docs/plans/linear-reassignment-handoff/artifacts/mockup-sender-picked-up-phone-v2.html` | Sender thread — picked up elsewhere | 390 × 844 |
| `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-pickup-phone.html` | Recipient board — one-step handoff pickup | 390 × 844 |
| `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-blocked-phone.html` | Recipient board — access blocker | 390 × 844 |
| `docs/plans/linear-reassignment-handoff/artifacts/mockup-recipient-board-desktop-v2.html` | Recipient board — desktop context | 1280 × 800 |

### Owners

- `viewer/app/linear-board/sync.js` owns confirmed issue assignment observations shared by board-write settlement and the workspace issue feed. It passes the confirmed transition to the transfer owner.
- `viewer/app/linear-handoffs.js` (new) owns the Linear transfer record and orchestration per workspace, issue and export. Sender actions, board discovery, recipient pickup and receipt reconciliation enter through this module.
- `viewer/app/handoff.js` owns export gates, the file format and validation, exact-byte staging and source freeze. Manual export and Linear transfer reuse it.
- `viewer/app/handoff-import.js` and existing `handoff-ops.js` own import admission and durable Git claim/application respectively. The Linear pickup calls them, and application cannot resume the lead until its local issue binding succeeds.
- `viewer/app/linear-board/actions.js` owns admitting and committing an issue-link reservation, including collisions with normal board starts or links. Existing board actions and the import use this boundary.
- `viewer/app/linear/files.js` (new) owns Linear upload negotiation, byte transfer, file limits, downloads and asset URL validation, through the workspace handle. Use the existing shared client and write receipt model for authenticated requests and attachment mutations, including guards during project/account switches.
- Keep HTTP handlers in the existing Linear board route module or delegate from it to a focused module. The frozen central router must stay within its existing size. The existing thread header and board views render server-provided handoff status and send user actions. Screens never decide whether the file can be shared, the issue can be claimed, or a pickup succeeded.

### User flow

```mermaid
flowchart TD
  A[Assign the issue to someone else] --> B[Show the sender a handoff offer]
  B --> C{Thread ready to export?}
  C -- Still working --> D[Wait for a supported stopping point]
  D --> E[Review the exact file and who can open it]
  C -- Ready --> E
  E --> F{Sender approves?}
  F -- Cancel --> G[Keep work in the sender's thread]
  F -- Approve --> H[Attach the handoff to the issue]
  H --> I[Assignee picks up from their board]
```

- Show an offer on an eligible linked thread when its issue gains or changes to a nonempty assignee other than the signed-in sender while that instance holds the linked thread's work, whether the reassignment starts in Wheelchair or Linear. Observe the transition from admissible saved issue records at the shared board application step, including successful own writes. Baseline loads, pending local wishes and rejected writes do not trigger it. Treat repeated observations as the same offer. A confirmed transition from unassigned to a teammate counts. A later transition to another teammate replaces any unapproved offer and erases its preview. Reassignment to the sender or unassignment closes the offer. Not now hides the prominent offer for that observed assignment and leaves it reopenable from the thread's handoff menu. The board and thread Take it back actions use the same existing assignment operation. Show the pending offer while the thread is busy and give the actual reason. The existing export points are a confirmed idea with mapping complete, an approved plan before building, a completed build with its pull request still open, or a quiet package coordinator. A build already in progress has to finish building and checking before review opens. Close the offer if its pull request closes or merges first. At a supported export point, an active turn or helper delays review until the existing quiet checks pass. Recheck the existing export gates before opening the review. The sender must still review and approve the upload once the file is ready.
- Stage a bounded export snapshot using the existing format builder, history filters and export digest. Bind approval to the saved export ID and digest, source thread and head, selected workspace, issue, and current assignee. Show the intended assignee, workspace, issue, and what the exact handoff file contains. Explain Linear's workspace-level file access and require a separate affirmative upload action. Require fresh review for changed assignment or workspace, branch or stage, or changes to the exportable content. On approval, recheck the live assignment and existing export gates and use the approved bytes. A retry after uncertain push or upload reuses the saved attempt, bytes and attachment identifier. Preserve the source export and a clear retry or take-back path when publication fails. [Linear file storage authentication](https://linear.app/developers/file-storage-authentication)
- Use the project's workspace through the shared Linear service for file upload, issue attachment and authenticated download. Linear documents a signed PUT followed by use of the resulting asset URL. The same asset URL on the same issue identifies an attachment on retry. [Linear upload API](https://linear.app/developers/how-to-upload-a-file-to-linear) · [Linear attachments API](https://linear.app/developers/attachments)
- Give the current assignee a pickup action on their board. Refresh attachment summaries in bounded batches for eligible assigned issues while relevant boards are open. Invalidate the cache when the selected workspace or person changes and refresh when an assigned issue first appears. Attachment discovery has its own refresh schedule. Expose only the attachment's display status or an opaque pickup ID in the board response. Before claiming, check the live assignee, workspace, issue, matching project and repository access, and reserve the active issue link through the same board boundary used by normal board starts. Put the return-pickup action on the existing handed-off thread row if it links the same issue and the newer export carries that thread ID. Advance that thread and keep its link. Reuse the Git claim to arbitrate competing imports. Link the issue before restarting the imported lead. The same successful pickup reopens the imported thread on retry. A recipient without Wheelchair can see the issue attachment in Linear. A recipient with Wheelchair and missing repository access sees the blocker before Wheelchair claims the branch.
- Save a durable receipt to publish against the same attachment after the recipient has applied the import and linked the issue. Bind it to the workspace, issue, attachment or export, expected assignee and Git claim. Reconcile and retry a lost receipt without importing again. The sender checks this receipt and matching claim evidence before showing a pickup. Refresh on opening the handed-off thread and periodically while it remains visible and pending, independently of board eligibility and the issue change feed. Preserve the issue/comment change feed and comment routing interfaces. [Linear attachments API](https://linear.app/developers/attachments)
- Invalidate obsolete offers when assignment changes. Before pickup, invalidate the old handoff and remove its attachment from the Linear issue after reconciling the outstanding operation. While cancellation settles, show that the old offer is unavailable. If the thread was frozen and nobody claimed it, expose Undo hand-off using the existing take-back path. Any successful Undo invalidates the old handoff and queues removal of its Linear attachment, including when the assignee stays the same. Hide actionable pickup for that export while removal settles. After Undo, offer a fresh handoff for the current teammate without requiring another Linear assignment change. When pickup already claimed the branch, reconcile that ownership and require an updated handoff from the new holder. After pickup, a return transfer starts from the recipient's current thread. Show when a previously shared file could still be opened by someone with its URL.

### Transfer boundaries

- Keep every existing manual handoff file readable. Extend the format for Linear exports with an explicit version, approved export ID, connected workspace and issue IDs, expected Linear assignee ID, and a way to verify the file against its attachment. Preserve the existing history redactions and file-size cap. A manually downloaded Linear handoff follows the same live workspace, issue, assignment and attachment checks before claim as a board pickup. If the matching project lacks its Linear connection, keep the file import available for retry and point to that project's Linear settings. Connecting the matching workspace enables a retry.
- Keep unapproved preview bytes separate from publication markers and their staging directory. They do not freeze the thread or hold Archive. Discard abandoned preview bytes on cleanup and rebuild a preview for fresh review if it is gone. Preview the export locally. Show the readable history and the option to inspect the full file. Display the issue and who can see its attachment, including the workspace member who gets a copy of the file link. Recheck the approved snapshot immediately before publication. A change that would produce different user-visible approved content or point at a different recipient invalidates an approval that has not started publication.
- Freeze the source through the existing handoff export machinery before making the attachment discoverable. If upload or attachment publication is uncertain, surface a pending state and keep the durable attempt available for reconciliation. Reuse the staged bytes and the same asset URL once assigned. Do not let possibly published bytes fall back into a state that presents both threads as active.
- Treat assignment and attachment publication as separate remote writes. Recheck the signed-in workspace and assignment before each stage that writes or claims, and reconcile a conflicting reassignment after any in-flight write settles. A stale attachment cannot qualify for board pickup. Revoking an attachment or taking back work cannot recall its downloaded copies or guarantee the uploaded asset is inaccessible to people who already have the link.
- Distinguish a missing repository match or access from a temporary provider failure on pickup. Keep the downloadable Linear attachment available to people with access to the issue. Where an import has already claimed Git but has work left, offer recovery of that same import and keep the sender's pickup status pending until the receipt exists.
- Link the issue as part of local import application, and keep the existing verified-project, one-active-link and branch checks in the same flow. Reject another active thread linked to this issue, or the same thread linked to another issue, before Git claim. The exact matching handed-off thread and issue may advance with a newer export. Release the reservation after a confirmed pre-claim cancellation or Archive settlement. After Git claim lands, retain the reservation and recover the same import and link before resuming the lead. Keep import and issue-link repair recoverable together across restart before resuming the lead.
- Reuse the existing Linear client queueing and workspace fences. Keep signed upload URLs and credentials inside the shared service, send the bytes to the signed destination with only the required upload headers, and bound authenticated downloads from the Linear storage host. Resolve retries by stable attachment identity and the latest saved stage. Never accept an asset URL or transfer receipt from browser input as its own proof.

### Planned verification

- Add `viewer/test/app-handoff-linear.test.js` for staged bytes, changed approvals, prior file versions, interrupted export, and import/link ordering, using the handoff suites' existing helpers. Cover taking back before a claim and a later return from a newer export.
- Extend the Linear board sync and take-on suites within size limits for confirmed reassignment from the board and Linear, repeated changes, wrong account or workspace, attachment discovery after assignment, one active link and competing pickups.
- Extend the Linear workspace, writes and privacy suites with a local fake for upload negotiation, byte transfer, attachment publication and status receipts. Check lost responses, assignment or account change in flight, authentication boundaries, and duplicate operations.
- Extend the existing handoff and Linear board browser specs for the sender's preview and approval and the recipient's pickup and matching access error. Cover user-visible rendering and wiring in the browser, with recovery paths exercised by Node tests.
- Update the matching Linear and handoffs guide entries and their index. Use the repo's code checks and focused validation commands in the final Spec.


### Validation commands

```bash
node test-support/code-checks.js
npm --prefix viewer test -- test/app-handoff-linear.test.js test/app-handoff.test.js test/app-handoff-import.test.js test/app-handoff-ops.test.js test/app-handoff-restart.test.js test/linear-handoffs.test.js test/linear-handoff-discovery.test.js
npm --prefix viewer test -- test/linear-board-sync.test.js test/linear-board-changes.test.js test/linear-board-take-on.test.js test/linear-updates.test.js
npm --prefix viewer test -- test/linear-client.test.js test/linear-writes.test.js test/linear-workspaces.test.js test/linear-privacy.test.js
npm --prefix viewer run test:browser -- test/app-handoff.spec.js test/app-board-linear.spec.js test/app-new-thread-linear.spec.js
```

Tests use local fake Linear accounts and synthetic history. Verify real API compatibility when a test workspace and its authorized users are available; until then, report the live check as unverified. A provider refusal leaves the approved export local and recoverable, with a retry option if the error can clear.

## Accepted Risks

| Risk | Why accepted | Round |
|---|---|---|
| After repeated transfers to the same person on one issue, a separate hub with no matching receipt journal may have too many unresolved attachments to verify. | This requires more than four historical transfers and switching to a hub without their recipient records. Keep the candidate cap and require trusted local settlement for exclusion. The integrated fixture covers six consecutive transfers with the existing hub and workspace. | verification-1 |

## Check Once Built

| # | What to check | Round |
|---|---|---|
| 1 | In an authorized Linear test workspace, use the existing read/write OAuth connection with synthetic JSON handoff data. The nominated account can retrieve the issue attachment and download the exact bytes, and the sender can read a matching pickup status after the recipient applies it. Record if this live check remains unavailable. | planning |
| 2 | Deliver the confirmed board reassignment through the issue feed before the local write receipt settles. An offer appears once for the confirmed assignee. | review-round-1 |
| 3 | Cancel or archive the recipient before the Git claim lands. The issue link is available again after settlement. Restart after the claim lands and before the link commits. Retry links the issue and then resumes the existing thread once. | review-round-1 |

## Review Rounds

### Round 1 — 2027-01-01

**Lanes:** intent (Claude Opus), mechanics (Gemini 4 Neon). Cross-family: yes.

**Input:** `51dfd392305c18a311b2f14b44bb71f514ee9a52`. **Outcome:** unclean.

**Changed since Round 0:** n/a (initial whole-Spec review).

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | major | A mid-build thread cannot export at the end of its current task. | upheld | D10 states the existing stopping point and screen update approved in D13. |
| Intent | major | Moving from one teammate to another before pickup can strand the handoff. | upheld | D11 follows assignment changes and re-offers after a successful take-back. |
| Intent | major | A linked, unassigned issue can be assigned directly to a teammate. | upheld | Confirmed assignment of an unassigned linked issue also creates the offer. |
| Intent | minor | The sender needs an independent refresh point for the pickup receipt. | upheld | Refresh on opening the handed-off thread and while its pending status is visible. |
| Intent | minor | Not now and Take it back need defined effects. | upheld | Specify dismissal and reopening, and reuse the board reassignment action. |
| Intent | minor | Manual pickup needs a path when the project lacks a matching workspace connection. | upheld | Show where to connect the workspace and allow retry of the file. |
| Mechanics | major | Return pickup collides with the original thread's saved issue link. | upheld | Advance the same handed-off thread and keep its link. Surface pickup on its board row, approved in D13. |
| Mechanics | major | Frozen route and test files cannot grow. | upheld | Use the board route module and a new scoped handoff test file. |
| Mechanics | minor | Linear attachment revocation requires a visible outcome. | upheld | Remove the obsolete issue attachment and explain retained access to earlier copies. |
| Mechanics | minor | Preview staging cannot use the publication markers or their sweep. | upheld | Store unapproved previews separately and expire them without blocking Archive. |
| Mechanics | minor | Feed-first settlement must produce exactly one reassignment offer. | check-once-built | Row 2. |
| Mechanics | minor | Import cancellation and recovery must settle the issue-link reservation. | check-once-built | Row 3. |

### Round 2 — 2027-01-01

**Lanes:** intent (Claude Opus), mechanics (Gemini 4 Neon). Cross-family: yes.

**Input:** `b45e64547cd0bf7395999f38d29393594ab18d34`. **Outcome:** clean.

**Changed since Round 1:** The busy offer waits for a supported export point. A confirmed assignment from no owner or another teammate can show a new offer, and the sender can dismiss, reopen or take back. The original linked thread can accept a newer return handoff. Clarified sender status refresh, manual import when the workspace is disconnected, removal of stale attachments, separation of preview and publication, and reservation release or recovery. Replaced two mockups and named test and route boundaries that respect the repo size limits.

| Lane | Reported | Finding | Lead verdict | Resolution |
|---|---|---|---|---|
| Intent | minor | The open pull request condition could hide pre-build export points. | upheld | Name each supported point and limit the condition to a completed build. |
| Intent | minor | A closed or merged pull request could leave an offer pending forever. | upheld | Close its offer. |
| Intent | minor | Undo without a change of assignee could leave the old attachment actionable. | upheld | Invalidate and remove the attachment after any successful Undo. |
| Intent | minor | Existing handoff and board write suites cover modified paths even if they cannot grow. | upheld | Restore all three suites to validation. |

## Prior Work

## Implementation Tasks

| ID | Objective | Ownership | Validation | Lane | Session | Status |
| --- | --- | --- | --- | --- | --- | --- |
| T1 | Implement Linear file and attachment operations (tricky) | Linear service, local Linear fixture, service suites | Linear service validation | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-4 | done |
| T2 | Stage and freeze approved handoff bytes (tricky) | handoff.js, focused export modules and app-handoff-linear.test.js | Native/manual handoff regression and staged export | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-12 | done |
| T3 | Reserve and commit the Linear issue link with Git import (tricky) | handoff-import.js, handoff-ops.js, board actions/store, import/restart/take-on tests | Check Once Built #3 and Git handoff regression | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-15 | done |
| T4 | Track confirmed assignment and sender publication | linear-handoffs.js, sender routes, hub and focused integration tests | Check Once Built #2 and publication recovery | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-10 | done |
| T5 | Discover, claim and acknowledge Linear handoffs (tricky) | linear-handoffs.js, board index and routes, manual import wiring and focused tests | Pickup, retry, return, stale rejection and receipt | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-17 | done |
| T6 | Build the sender’s handoff screens | Thread header and handoff UI, app-handoff.spec.js | Four approved phone mockups | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-14 | done |
| T7 | Build the recipient’s board and import screens | Board and import UI, app-board-linear.spec.js | Two approved phone mockups and revised desktop mockup | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-13 | done |
| T8 | Update the Linear and handoff guide and source references | Guide and viewer router | Guide index and verified source references | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-19 | done |
| T9 | Observe confirmed Linear assignments for handoff | Board sync and write settlement, board sync and changes tests | Feed-first convergence and one saved transition | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-11 | done |
| T10 | Verify Linear pickup claims and settle interrupted export pushes (tricky) | `machine/lib/service/handoff.js`, native handoff export recovery and focused tests | `bash machine/test/run.sh --test-name-pattern=handoff machine/test/service-confirmed-archive.test.js machine/test/service.test.js` and focused viewer handoff tests | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-16 | done |
| T11 | Connect durable import completion to the pickup receipt | Native handoff operation, private receipt projection, claim marker and integrated fixtures | Applied link then durable receipt then resume | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-20 | done |
| T12 | Retry an interrupted upload using the original signed asset (tricky) | Private Linear file service and focused service tests | Same URL and bytes with live assignment and workspace checks | Native top (gpt gpt-6.2-sol) | wc-d185cb4c581c-worker-18 | done |
| R1-1 | Clear completed pickup from the active board row | viewer/app/linear-handoff-recipient.js target and viewer/test/linear-handoffs.test.js native pickup fixture | Verification pass 1 regression and relevant Spec checks | Native top (GPT) | wc-d185cb4c581c-worker-21 | done |
| R1-2 | Keep verified pickup visible during refresh | viewer/app/linear-handoff-recipient.js discovery scheduling and dedicated synthetic discovery tests | Verification pass 1 regression and relevant Spec checks | Native top (GPT) | wc-d185cb4c581c-worker-22 | done |
| R1-3 | Show mockup and lesson counts in exact-file review | viewer/pages/thread/linear-handoff.js and sender handoff browser tests | Verification pass 1 regression and relevant Spec checks | Native top (GPT) | wc-d185cb4c581c-worker-23 | done |
| R1-4 | Display the exact handoff file size and share time | Recipient display projection and pickup browser test | Verification pass 1 regression and relevant Spec checks | Native top (GPT) | wc-d185cb4c581c-worker-25 | done |
| R1-5 | Show repository access details and Linear fallback link | Recipient blocker UI and browser test | Verification pass 1 regression and relevant Spec checks | Native top (GPT) | wc-d185cb4c581c-worker-26 | done |
| R1-6 | Show handed-off status on the desktop return row | Recipient return UI and desktop browser test | Verification pass 1 regression and relevant Spec checks | Native top (GPT) | wc-d185cb4c581c-worker-27 | done |
| R1-7 | Ignore completed handoff history when selecting an actionable export | Recipient attachment discovery and local fixture regression | Verification pass 1 regression and relevant Spec checks | Native top (GPT) | wc-d185cb4c581c-worker-28 | done |
| R1-8 | Verify the exact Linear attachment before local claim creation | viewer/app/handoff-ops.js and viewer/test/app-handoff-restart.test.js | Verification pass 1 regression and relevant Spec checks | Native top (GPT) | wc-d185cb4c581c-worker-24 | done |
| R2-1 | Restore the ordered thread module list and recheck full-suite failures | `viewer/pages/thread.html`, popup loader and sender browser validation | Full-run remediation on the pinned revision and targeted retry commands | Native top (GPT) | wc-d185cb4c581c-worker-29 | done |
| R3-1 | Match the blocked phone actions and fallback layout | viewer/pages/board-linear.css, viewer/pages/project-board.js and the blocked-phone browser fixture | Approved visual comparison and focused browser test | Native top (GPT) | wc-d185cb4c581c-worker-30 | done |
| R3-2 | Match the blocked banner and its no-changes reassurance | viewer/pages/board-linear.js handoffBanner and its focused browser assertion | Approved visual comparison and focused browser test | Native top (GPT) | wc-d185cb4c581c-worker-31 | done |
| R3-3 | Show the original thread identifier on the desktop return card | viewer/pages/board-linear.js, viewer/pages/board-linear.css and desktop return browser test | Approved visual comparison and focused browser test | Native top (GPT) | wc-d185cb4c581c-worker-32 | done |
| R3-4 | Restore the picked-up screen’s Undo wording | viewer/pages/thread/linear-handoff.js and its focused sender browser test | Approved visual comparison and focused browser test | Native top (GPT) | wc-d185cb4c581c-worker-33 | done |

## Log

- 2027-01-01 — R3-1 through R3-4 accepted (band: scout) at `79e08c866`, `2dd7f0b10`, `e1be66a3e` and `0a011480b`. The merged browser test preserves both the approved banner assertion and layout checks. A fractional pixel of outer-border clipping after scroll was isolated in the original combined fixture. `7cafb8fe0` checks the fallback link's full viewport intersection instead. All six final focused tests passed, including both tagged Firefox cases, and code checks passed on the combined implementation.
- 2027-01-01 — Choice: R3-1, layout: use two stacked full-width controls and put the fallback immediately after the Active section. Use the existing lane collapse behavior and normal page scroll. The fixture checks control geometry, links and the unchanged read-only access action.
- 2027-01-01 — Choice: R3-2, banner: use the approved access sentence and separate context for mismatch and temporary repository checks, retaining the no-changes reassurance.
- 2027-01-01 — Choice: R3-3, identifier: derive the desktop chip from the first four characters of the actual linked thread ID and the existing phone breakpoint.
- 2027-01-01 — Choice: R3-4, copy: place the approved Undo sentence before the return instruction and keep the existing file-access warning and actions.


- 2027-01-01 — Full verification pass 3 confirmed the loader fix and the previously failing commands. It found four additional differences from the approved screens. See `REMEDIATION-3.md` for the exact comparisons and tasks.

- 2027-01-01 — R2-1 accepted (band: scout) at `0e0315e2d69032b3bfa75bc9231606a7ee08ca8a`. Re-ran both loader cases and six sender/recovery cases on the merge, all passing. Refreshed eight affected thread guide references. The exact traced machine service and succession checks also passed in isolation. The full run remains open pending recheck.
- 2027-01-01 — Choice: R2-1, placement: register Linear handoff before its first listed thread consumer and keep the established module order and loader assertions. Reuse the existing Chromium and tagged Firefox sender regressions.


- 2027-01-01 — Independent Full verification pass 2 passed at `4fbd37e49108129214be8ad37de414025979bea2`. The subsequent full repository run found a deterministic thread popup loader regression and runtime failures in the broader machine service and succession fixtures. The mockup split timeout reproduced on the comparison revision. See `REMEDIATION-2.md` for the exact suite output and retry commands.

- 2027-01-01 — The integrated Chromium and tagged Firefox verification command passed all 97 browser tests. Ready for Full verification pass 2 with the prior verified revision as picker base.

- 2027-01-01 — R1-2 accepted (band: bigger-scout) at `0b5bc39eb`, with real offline-board coverage in `5f978a60d`. R1-3 accepted (band: scout) at `c19e85829`. R1-4, R1-5 and R1-6 accepted (band: scout) at `c787eba9a`, `39bfbcbc3` and `58362a43f`. Their overlap was resolved in merge `991fe29ba`, with both phone regressions and exact return size in the desktop regression. R1-7 accepted (band: scout) at `c900a9141`, preserving completed replay outside ranking in merge `f2c2d05b4`. Worker comparisons and no-evidence dispositions were checkpointed.
- 2027-01-01 — Integrated remediation `5f978a60d` passed code checks and all 588 focused local Node tests. The guide's final citation remap verified 31 anchors and 92 source ranges on 13 changed references.


- 2027-01-01 — R1-1 and R1-8 received independent scout review. R1-1's merge was followed by integration `5f978a60d`, which confirms completed pickup through a persisted lead launch from the exact import run if the separate resume marker save was interrupted. The same native save updates the board row revision after a manual return.
- 2027-01-01 — Choice: R1-1, replay: exact successful board retries bypass discovery ranking, recheck the exact attachment and current scope, and reopen the existing thread. A completed access-only check projects no remaining pickup.
- 2027-01-01 — Choice: R1-2, discovery: keep the last verified view while checking bounded batches or encountering typed busy/offline errors. Use the board row timestamp, issue revision, account and workspace as fences. The production board join retains its current watch during workspace trouble and admission still requires live data.
- 2027-01-01 — Choice: R1-3, review: count gallery members and lessons from the exact preview. Show counts separately from Read all and omit the line when both counts are zero.
- 2027-01-01 — Choice: R1-4, display: use verified byte length and the file's export time. The browser shows size and localized time for pickup and size for return.
- 2027-01-01 — Choice: R1-5, blocker: use the existing typed repository failure to choose the heading and show the verified branch, short SHA and Linear issue fallback. Preserve the existing reason and pickup fence.
- 2027-01-01 — Choice: R1-6, return: label the original linked row Handed off when the server identifies a return. Keep its existing Open action and verify the merged file size.
- 2027-01-01 — Choice: R1-7, settled history: only exclude confirmed history when the durable local receipt exactly matches the attachment identity. Preserve the bounded active proofs, unresolved recovery, and separate exact completed replay. A different hub without those receipts conservatively counts the historical attachments.
- 2027-01-01 — Choice: R1-8, preflight: run the existing exact-file proof both before creating a local claim and before dispatching its push. Landed recovery uses the same settled claim without rerunning assignment proof.


- 2027-01-01 — R1-1 and R1-8 accepted after review. `58a3d980d` restores normal controls on completed pickups and keeps exact replay and true recovery. `20056cb0d` checks exact v7 proof before making a local claim and again before pushing. The merged revision `8b4c96256` passed all 254 focused handoff tests.

- 2027-01-01 — Full verification pass 1 on `23b5a80d2fb97eae3114b2a5742bf43b922ddb45` found recipient discovery, completion and comparison gaps. The focused validation commands passed. Remediation is recorded in `REMEDIATION-1.md`.

- 2027-01-01 — The integrated feature passed all 569 focused Node tests and 96 Chromium tests with synthetic data. All seven approved mockup comparisons were published. Check Once Built rows 2 and 3 passed with local fixtures. Live Linear validation for row 1 remains unverified. Started Full verification.

- 2027-01-01 — T5 accepted (band: self) at `b47067fcd7b1370c06051d2b299e39d2eeac0f5e`. T11 accepted (band: self) at `849c327c2037ad81e309446d63c5335109528d00`; `9a5d85d86` applies the approved exact-file SHA-256 marker. `1ad7d0c3d` preserves attachment recovery across workspace resets, accepts newer Linear returns after a manual export, and settles already-removed attachments. All 44 focused sender, recipient and native restart tests passed, including receipt-before-resume and one update to the same attachment. Code checks passed with pyflakes unavailable.
- 2027-01-01 — T8 accepted (band: self) at `063649cc45bd69741d9d214460c9d08246b41d1f`. Final guide and viewer router integration at `dc0dce4ba`; verified 31 index and cross-guide anchors and 124 source ranges on 17 final changed reference lines, in addition to the 563 ranges checked at the original docs revision.

- 2027-01-01 — Combined local regression check passed all 555 focused Node tests at `81e704aa4248d955d806752c409de95edfb7cbca`, before recipient and receipt integration. Earlier runs exposed two fixture ordering races. `e4481f293` waits for the saved uncertain board-write receipt before advancing the clock. `81e704aa4` waits for the settings revision notification after observing write settlement. The tests retain their original assertions.
- 2027-01-01 — T12 accepted (band: self) at `4552730e3ff639d74e2eb3b0dd10a753474e09e7`. Re-ran 132 focused service tests and code checks. Pyflakes was unavailable.
- 2027-01-01 — Choice: T12, upload window: start a conservative 60-second clock before negotiation, and recheck it after the live assignment guard immediately before a resend.
- 2027-01-01 — Choice: T12, exact asset recovery: compare authenticated bytes first. Only a confirmed missing object plus valid saved instructions permits another PUT. Otherwise preserve the asset and the sender's pending or Undo path.
- 2027-01-01 — Choice: T12, private recovery: store one atomic plan per hashed asset in the workspace and sweep expired plans at startup and during workspace upkeep.
- 2027-01-01 — Choice: T12, fixture: reuse the signed-in local workspace across lost responses, deadline and scope changes.

- 2027-01-01 — T7 accepted (band: bigger-scout) at `db84d8395d2c8c3a0ff92408dd7a72ef9472d2be`. Re-ran 67 Chromium tests and code checks with Pyflakes unavailable. Published both approved phone comparisons and the revised 1280 × 800 desktop return comparison.
- 2027-01-01 — Choice: T7, board context: use a single active dialog disposer and preserve Board options focus by stable control class across refresh.
- 2027-01-01 — Choice: T7, layout: keep both blocked actions on one phone row and the Linear fallback beneath it. Keep the return card's usual menu in the title row and place the original Open link beside pickup.
- 2027-01-01 — Choice: T7, fixtures: exercise project switch through the sidebar and actual Board tab, simulate the single blocked card from the approved screen, use the real visibility refresh, and share existing link setup to stay within the file's size limit.

- 2027-01-01 — T10 accepted (band: self) at `3f09dc74d64a29dc43eea9ed3d3a0487f3b4acef`. Re-ran 17 focused machine handoff tests, 153 viewer handoff tests and code checks. Pyflakes was unavailable.
- 2027-01-01 — Choice: T10, dispatch evidence: record a two-minute cutoff for new versioned export dispatches. A legacy attempt without that cutoff can use verified head availability and remains pending when only its prior baseline is visible.
- 2027-01-01 — Choice: T10, repository and claim proof: require matching fetch and push destinations for export evidence and check the exact pickup subject, trailer, unchanged tree and sole parent without Git replacement objects.
- 2027-01-01 — Choice: T10, local recovery: save head availability separately from an actual push receipt and retire only the selected export on either terminal outcome.
- 2027-01-01 — Choice: T10, fixtures: use a scratch SSH transport with a write sentinel and native viewer fixtures with a held or interrupted freeze.

- 2027-01-01 — T3 accepted (band: self) at `84f987fc6a9af2886a458f1bc5586f69e652e801`. A Git-backed scratch checkout with accepted T2 and the exact T3 files passed 323 focused and legacy tests. Check Once Built #3 verified pre-claim cancellation releases the issue and landed claim recovery links before resuming once. The plain archive trial lacked Git metadata needed by the HTTP fixtures and was replaced by the Git-backed run.
- 2027-01-01 — Choice: T3, replay and cancellation: use the exact-byte digest and keep local pickup evidence. Persist confirmed cancellation before releasing the board reservation.
- 2027-01-01 — Choice: T3, native recovery: reuse reopen preflight on a retry with an existing local SHA and await the same Undo notification before clearing the original export on either settlement path.
- 2027-01-01 — Choice: T3, public response: serialize the workspace-required code explicitly and omit the internal claim SHA.
- 2027-01-01 — Choice: T3, fixtures: exercise real HTTP replay and an actual held Undo callback, model a lost Git push receipt and restart, and prove downloaded import can use a matching workspace outside the board's followed team while normal Link retains its scope.
- 2027-01-01 — T11 will also keep internal pickup evidence and operation binding fields out of public thread projections. The current T3 HTTP import response already omits the claim SHA.

- 2027-01-01 — T6 accepted (band: self) at `9dc8da380392d491712de707e2a174e9b0f34903`. Re-ran 29 Chromium tests and code checks with Pyflakes unavailable, and published four exact 390 × 844 comparisons against the approved sender artifacts.
- 2027-01-01 — Choice: T6, native controls: render from durable thread fields. A Linear freeze without status presents receipt confirmation as pending and keeps the saved copy available outside an unfinished operation.
- 2027-01-01 — Choice: T6, review: use the staged response's issue link, destination and filename, give a named retry after preview failure, and retain review until the visible offer or the bound destination is superseded.
- 2027-01-01 — Choice: T6, shared state: omit an unavailable filename and hide Linear Undo while the native operation's own controls are shown.
- 2027-01-01 — Choice: T6, fixtures: use the real native export and Undo recovery during a held Linear read, and use distinct staging metadata and non-regenerated filename for the preview race.

- 2027-01-01 — The lead confirmed the additive machine boundary. When requested, machine handoff evidence checks the exact claim SHA on the remote branch, the approved source head as its sole parent, an unchanged tree and the matching v7 pickup marker. The marker contains only the SHA-256 of the exact approved v7 file. Those bytes already bind the Linear identities, export ID and source head. Claim creation and sender verification reuse that digest. Raw Linear IDs stay out of Git. The sender still requires the applied-import receipt bound to the actual attachment and claim. Unsupported or unavailable evidence leaves pickup pending. Requests without the new evidence option retain the old response shape, and native claims and Undo retain their behavior. T10 verifies the machine owner with the focused service and Archive suites, including ordinary commits, Undo, mismatches, retry and old requests.

- 2027-01-01 — T12 covers original signed PUT retry while it is still valid. T1 and T4 stopped checkouts contain newer work beyond their merged results, so cleanup is deferred. The extra commits remain outside the build until independently reviewed and submitted. T5 already owns verifying workspace reassignment before removal.
- 2027-01-01 — T4 accepted (band: self) at `32e1f9c83e0be9c1e22bfe89971bd0d182a1107b`. Re-ran 90 tests against the exact sender files and merged T1, T2 and T9. The actual board change feed beat the held assignment receipt and the sender kept the same single preview. Published fixture bytes matched the approved JSON and SHA-256.
- 2027-01-01 — Choice: T4, journaling: store private attempts by thread and exact export. Separate the per-thread operation queue from short journal updates so native Undo can save invalidation under its own lock.
- 2027-01-01 — Choice: T4, preview: reuse its opaque key until the assignment, scope or native preview changes. Send the bound destination display with the approved file preview.
- 2027-01-01 — Choice: T4, upkeep: visit at most four threads per pass and four transfers per thread, with a five-second refresh limit for an opened sender thread.
- 2027-01-01 — Choice: T4, private display: use only issue label, title and URL and the account-bound workspace and assignee names. Preserve native Undo after disconnect without revealing the saved account's display details.
- 2027-01-01 — Choice: T4, publication recovery: complete a proven native freeze during cancellation without another push. Reconcile the actual attachment ID before deletion and key removal by the current assignment fence.
- 2027-01-01 — Choice: T4, fixtures: use shared synthetic Linear feed and held-write fixtures, plus local operation doubles for deterministic interrupted phases.
- 2027-01-01 — T11 wires the T10 digest proof and the T5 receipt journal into the native operation after T3 is integrated. It preserves the native claim mechanism and checks receipt recovery before lead resume.

- 2027-01-01 — T2 accepted (band: self) at `dc6a4918f5726778c491bc696883de69d0a27aab`. Verified restored source and test blobs and re-ran 216 focused tests and code checks. Pyflakes was unavailable.
- 2027-01-01 — Choice: T2, file format: use a UUID export ID and bounded opaque Linear IDs.
- 2027-01-01 — Choice: T2, preview: keep one isolated preview per thread, bind it to checkout and Archive incarnation, drop it at startup, and check readiness before taking the final local admission lock.
- 2027-01-01 — Choice: T2, error and recovery: distinguish stale review from pending export, keep approved bytes and native push evidence through restart, and use the existing handoff fence for unresolved attempts.
- 2027-01-01 — Choice: T2, fixture: use temporary Hub state and a holdable machine double for native concurrency and restart.
- 2027-01-01 — T10 adds read-only Git evidence for the existing handoff ownership boundary. It settles the original lost push without writing after a changed assignment, and verifies receipt-bound pickup evidence before it is shown. Notified the lead before assignment. The shared Linear feed and linked-issue lookup remain unchanged.

- 2027-01-01 — T9 accepted (band: bigger-scout) at `1f9744b6f60222e60adc6b1d8257798e4aafdcd5`. Re-ran 80 focused tests and code checks with Pyflakes unavailable. The integrated sender still needs the single-offer assertion.
- 2027-01-01 — Choice: T9, observation identity: keep the provider timestamp when an observation repeats, and use null for baseline or invalidated assignments.
- 2027-01-01 — Choice: T9, migration: mark the modern issue-cache envelope so a deliberate missing row cannot be interpreted as a legacy predecessor. A first rejected write can seed an existing legacy predecessor.
- 2027-01-01 — Choice: T9, board application: preserve the last admissible assignment through refused and display-only snapshots.
- 2027-01-01 — Choice: T9, fixtures: restore the serialized legacy shape, use the real watcher after refusal, and keep the shared held-write fixture with on-disk comparison.

- 2027-01-01 — T7 review found that a dialog could read the next project then post to the previous one and that background refresh dropped focus from Board options. The replacement will also keep Check access again read-only. T3 owns the existing import route's missing-workspace error response, which the retained-file UI needs.
- 2027-01-01 — T3 first attempt passed its restart fixtures, but review found that it checks receiver authorization before building the local claim commit, omits the durable native Undo notification, and applies display-only board follow scope to downloaded imports. A fresh attempt corrects these before integration.
- 2027-01-01 — T6 first attempt passed 27 browser tests on re-run. Review found that unavailable Linear status hides native recovery controls and a review may describe the previous assignee while the server staged the current one. A fresh attempt will preserve native controls and render metadata returned with the exact preview.
- 2027-01-01 — T2 has two results under one attempt. The accepted-report tool refuses the attempt. Replace it using the latest submitted code as the draft, with a single new report. Keep the uncertain push after reassignment as an open integration check.
- 2027-01-01 — T1 accepted (band: self) at `51c11c8ddbeef04ff12b3508faf1bfc9c4896fe6`. Re-ran 130 focused service tests and code checks. Pyflakes was unavailable. The suite used local synthetic data.
- 2027-01-01 — Choice: T1, workspace handle: group operations under `files` and fence them to the account and workspace captured by the handle.
- 2027-01-01 — Choice: T1, file transport: require JSON and the existing 10 MiB limit, copy the input buffer, allow only the Linear file origin and the specified signed storage origin, and refuse redirects.
- 2027-01-01 — Choice: T1, upload recovery: checkpoint the asset before PUT and compare downloaded bytes for a saved asset. A missing or unverifiable asset leaves the attempt available for reconciliation or take-back.
- 2027-01-01 — Choice: T1, client queue: perform guard reads inside the held request slot and repeat guards after OAuth renewal.
- 2027-01-01 — Choice: T1, attachment identity: list at most 25 rows per page and reconcile the exact issue and asset or actual Linear ID.
- 2027-01-01 — Choice: T1, validation: cap display values at 2,048 characters and metadata at 16 KiB.
- 2027-01-01 — Choice: T1, write queue: persist a canonical intent digest and keep the attachment record through ordinary receipt retention.
- 2027-01-01 — Choice: T1, fixture: use synthetic storage controls and a provider-generated attachment ID override with the existing fake clock and held or dropped responses.
- 2027-01-01 — Restarted T9 with a second regression case for a rejected local write snapshot arriving before the real workspace feed reports that assignment.

- 2027-01-01 — T9 first attempt returned 79 passing focused tests but required a new observation-map row before admitting a real assignment transition. A linked board upgraded with an existing saved issue record could silently miss its first confirmed reassignment. Retain T9 and replace the attempt with a legacy-state regression check.
- 2027-01-01 — T2–T5 contract: v7 `linear` contains `export_id`, `workspace_id`, `issue_id` and `assignee_id`. Compute the digest from exact file bytes outside the payload and use Linear's returned attachment ID. Recheck live assignment and attachment before an unlanded claim. Once the claim has landed, recover the same import and issue link, and persist the pickup receipt intent before resuming the existing lead.
- 2027-01-01 — Check Once Built #1 remains unverified for live upload, exact-byte download, and pickup status. The lead confirmed the prior synthetic setup was removed and no authorized replacement is available. All automated checks use the local Linear fixture.
- 2027-01-01 — Split confirmed assignment observation into T9 so it can land ahead of T4. T9 proves the board feed and write acknowledgement converge on one saved assignment transition. T4 still proves the resulting thread offer appears once.
- 2027-01-01 — Check Once Built #1 is owned by the sub-lead. #2 is owned by T4, and #3 by T3. Re-run #2 and #3 on the integrated revision.
- 2027-01-01 — T1–T3 moved to Codex after the machine queued the initial Antigravity attempts until January 4. The queued attempts were stopped before the replacements started.
- Ready check: the hub and machine answered, the Codex preflight passed, and the thread has no planning or build sub-lead running. Wheelchair rechecks service compatibility and login before Start building.
