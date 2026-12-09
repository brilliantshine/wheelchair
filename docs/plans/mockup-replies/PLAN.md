---
slug: mockup-replies
status: ready-for-review
created: 2026-12-09
---

# Mockup replies and comparison groups

**Idea:** `IDEA.md`

## Open Questions

None.

## Watch List

| # | Noticed | What needs looking into | Raised to user? | Outcome |
|---|---------|-------------------------|-----------------|---------|

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| 1 | Plan in Thorough mode | The user selected Thorough | user |
| 2 | Keep the Mockups button and open the full current design over the thread | A reply can show only the screens that changed. The button gives people access to the full set from wherever they are in chat. | user |
| 3 | Use a thumbnail strip with one large preview | After seeing 12-screen examples, the user chose a strip with direct selection and horizontal overflow. | user |
| 4 | Use one Mockups button in the header | The revised replies retain the header entry point and show just the updated screen and its actions. | defaulted |
| 5 | Use a screen-name list with one large preview, superseding Decision 3 | Collin chose the list after comparing how long and similar names read on phone and desktop. | user |
| 6 | Approve gallery version `gv-bbfe8ee5-871e-4fb0-a2f8-f7721d9f979f` and all ten files listed under Mockups | The user approved the phone and desktop design set. | user |
| 7 | Retain original card and picture identities and add stable group targets | Older links and comments still find their original screen after paging and reuse. | defaulted |
| 8 | Carry group history and committed mockup references across handoff using the existing local screenshot policy | Group history remains readable on the receiving machine. Existing screenshot upload retention determines whether the built half is available. | defaulted |
| 9 | Use one existing mockup-agreement question with a fixed gallery version | This keeps the exact selected set tied to the decision while preserving how the lead handles approval and changes. | defaulted |
| 10 | Publish a public caption and optional per-screen notes with an explicit chat reply target | A design update can appear as a recognizable reply and preserve its context. | review-round-1 |
| 11 | Use a single batch per comparison report and give each screen the status the report explicitly states | The batch keeps the thread compact and preserves evidence when publication is interrupted. | review-round-1 |
| 12 | Allow exact earlier cards in the approval question without an extra chat reply | The selected design appears once for agreement. | review-round-1 |
| 13 | Recover comparison evidence separately from verification decisions | Already received screenshots keep their attempt label while verification follows its existing restart rule. | review-round-2 |
| 14 | Start a reopened revision from the last agreed cards | Approving an earlier screen is preserved through the next revision of another screen. | review-round-2 |
| 15 | Make the agreed design the current set at agreement | The header, the designer's next revision and the stored delta then use the same design. Agreement alone adds no chat reply. | review-round-3 |
| 16 | Recover comparison batches from the existing screenshot sharing step | Retain captures before cleanup and let the machine deliver a batch already submitted even if build work has finished. | review-round-3 |
| 17 | Use the chat history identity for optional reply links | Use one public ID for validation and navigation. A reply still works when the exact source message is unclear. | review-round-3 |
| 18 | Continue plan review after the Round 3 check-in, card `0c954590-fa2e-424d-8795-7c6f76bbf793` | The user chose Keep going. | user |

## Spec

Implement the ten approved mockups listed below from gallery version `gv-bbfe8ee5-871e-4fb0-a2f8-f7721d9f979f`. Use the screen-name list from Decision 5 wherever a group has multiple screens. The two 12-screen mockups define list behavior for large sets. The other approved views define the reply, current-design overlay, selected set and comparison states. Keep the existing planning agreement, review, Start building, build acceptance and verification decisions.

### Design replies and current mockups

- Each designer update that changes the current set and that the lead explicitly publishes appears once as a compact reply in the conversation. Its position is the app's first acceptance of that publication, relative to the user and lead messages, including when a result was received earlier or its publication was retried. A result awaiting publication is private. The published designer update provides the group identity. Allow a short public caption supplied explicitly by the lead on publication, with a default label for publication without a caption. Use the public human-row ID from `wc.js session history` for reply targets. The lead identifies the feedback in history by its place in the conversation and preserves its ID with the design context. Where the intended entry cannot be determined, publish the update without a link. Forward the user's words and attachments verbatim. The lead can publish a reply against that ID and include a short public note for each changed screen. Show the Designer byline, public caption and notes in the group and show “Reply to your message” only with a validated same-thread user message ID. Resolve the validated target ID to its public human row before pagination, then open that row even when it is outside the loaded window. Match IDs independently of message text. If the source is unavailable or an older result has no reply context, keep the readable Designer byline and available notes. Keep private report fields out of the reply. The existing lead chat remains available.
- Show newly present screen versions in their order in that update. This includes a revised screen at a new file and an earlier screen version brought back into the set. An unchanged phone or desktop screen remains in the complete set and keeps its original file, card and links. On the first publication with no established current set, show the entire published set. When a current set was recovered, use it as the baseline.
- Publish an ordered-set change even when it has no new preview. For a pure removal give the removed screen names. For a reorder say the screen order changed and provide the new order. For a mixed change show the changed previews and describe a set or order change generically where useful. Keep named removal summaries for removal-only updates. The current format has no stable screen identity across replacement files. An identical ordered set uses the existing full-version publication receipt without adding a visible reply. The removal and reorder rows can open the corresponding complete version in the overlay. An empty complete set remains outside the existing 1–50 member publication contract.
- Keep one Mockups button in the thread header. It opens the full current set over the thread, including unchanged screens, and opens directly even when the reply is outside the loaded pages. Opening starts at the current set. Version history, “Earlier mockups,” the return-to-current action, the recovery warning and Files access stay available. History can open a specific saved version and member. Show the source version and mark a member “changed” when its exact card ID was absent from the stored preceding current set, including a restored member, or “unchanged” when that ID was retained. A known initial publication has all new members. Use a version label alone when prior membership is unavailable. Show “Agreed mockups” for agreement and recovered sets and omit revision-change markers on those versions. Show the approved return marker for the captured chat row when that row is visible behind the overlay. If only legacy standalone mockups exist, show them; an unavailable member or a recoverable read failure gets an explanation and leaves the remaining selections usable. Closing restores the previous reading position and keyboard focus. Opening a particular historic version from a reply or old link applies only to that opening.

### Selected mockups at planning agreement

- At the existing “Agree the mockups” question, show one “Approve mockups” group with the exact ordered proposed set. The lead explicitly chooses the saved current gallery version or supplies a complete ordered selection of existing published member cards. Freeze the selection with the question in one write. A selection assembled only for approval has no separate chat reply. While the question is open, the header uses the current design as usual. If agreement follows a standalone legacy result without a saved version, first use the existing recovery command to establish the exact proposed set from the designer result and feedback. Confirm ambiguous screens and match existing files and cards as in the existing recovery rule. The selected group can preview any member, including those unchanged in the last reply. Selection in the list changes the preview.
- “Approve these mockups” and “Swap a screen” use the existing lead-facing planning question/feedback path. Approval speaks for the whole displayed set. Swap asks for feedback and stays in planning; a request to swap a specific screen can also arrive in chat. Ordinary explicit agreement in chat still counts against the identified set. The lead records the selected version or ordered member IDs, the group ID and agreed files in the Decision and matches the ordered paths and dimensions in the Spec before advancing. Keep the existing mockup-agreement and stop/rebrief/reopen decisions. When the lead records agreement, make that exact ordered set current, even when some screens came from earlier iterations. Reopen from the recorded agreed IDs and restore that set as the current baseline if needed before briefing the designer. This explicit transition creates no reply. The first reopened publication uses that same preceding current set for its reply delta and overlay labels. Later revisions use the current set from the previous accepted publication. This is the design decision in planning. The later Plan approved, Ready and Start building card retains its current behavior.
- The proposed group is an immutable snapshot of members. Display its pending or historical/settled state through the existing question's lifecycle. If another version is proposed, the lead retires the old question and presents the new set. The app must not route a press on the old group as acceptance of a later group; a racing press either carries the exact old question/set to the lead or gets the existing closed/stale response. When the design agreement is reopened under the existing rule, keep the older group readable. Retrying presentation of the same question returns the same group, including across restarts; a later genuine agreement on the same version has its own question identity. A different publication or overlay selection never retargets an already displayed group.

### Build and verification comparisons

- At the point where the sub-lead would publish screenshots from a passing task report, publish one comparison group for that report. In planned verification, after the existing point when all reports for that attempt have returned, publish a distinct group for each verifier report with screenshot evidence. Separate verifiers and follow-up attempts stay distinct, including adjacent reports, delayed uploads and reports from the same commit. Use the report role for the byline, plus a task or verifier-attempt label to identify the report. The publishing sub-lead may write a short public summary for the group. Keep private report fields and transport data out of the public group. The group's position is the explicit publication at that report's existing sharing step. Explicit report and entry identities determine membership. Zero screenshots means no empty group. Keep loose plain images, existing standalone comparison cards, other screenshot paths and the acceptance, remediation and verification timing rules as today.
- For the selected entry, show Built and Mockup side by side on desktop and stacked Built first on phone. Use the actual screenshot and the exact artifact the report identifies, preferably the agreed member by card ID. If there is no named comparison, show the screenshot alone. Include explicit per-entry comparison evidence in reports. Each named pair may carry a reporter-confirmed match or identified report observations for that screen. A verifier can tag an existing GAP entry with the screen's evidence ID, preserving one record for that finding and the established triage format. Count each tagged gap ID once. Show a public difference caption supplied explicitly by the sub-lead for that entry when present. Keep the private GAP text in the report. Other observed differences may have a separate public note. An explicit match displays “Matches” only when the report has no contrary evidence for that screen. Comparison badges describe that report's evidence. The existing triage continues to decide what counts against the overall verification result. Use “Unreported” for a pair without a conclusive entry, including older reports. A built-only entry needs no comparison verdict. Adding evidence leaves the existing verdict and gap-triage rules in force. A missing half gets a concise unavailable/retry state while the available half and other entries work. If a report could only capture a subset, publish the available items and identify omitted evidence in the report or explicitly as unavailable, without claiming it passed. A merely delayed upload must not be silently omitted as if there were no screenshot.
- Built opens the existing full-size screenshot/zoom surface. Mockup opens the existing sandboxed full-size mockup surface with download and spot-comment behavior when available. Historic combined image links with and without `view=image` continue to resolve exactly as before where the file is available. A newly grouped screenshot with only old-style `{artifact|graph,width,height}` metadata uses that exact file/directory. A new card reference resolves through the authenticated gallery member reader. Neither case falls back to the current version or a similarly named file. Give an explicit unavailable state on missing media, including a purged upload, remote failure, missing plan or incomplete historical record; an unavailable half doesn't disable the other half. Plain standalone image behavior remains intact.

### Reading, navigation and comments

- Mount one preview per design group, or one Built/Mockup pair per comparison group. Place the names list beside it on desktop and beneath it on phone. Wrap long names, use device/state labels to distinguish similar names, and visibly and programmatically identify the selection. For older indistinguishable entries use dimensions or file identity. Bound long lists, scroll them internally and support direct selection. A one-screen group keeps the preview/actions and omits the list.
- Use labeled native controls, visible focus, Tab/Shift+Tab, Enter/Space and a concise selection announcement. Selection focuses the selected control and scrolls inside its own list. Preserve selection by member ID and the mounted preview through ordinary polling and paging. Reserve space from known dimensions and retain the reading anchor if media changes height. Trap modal focus, block background interaction/scroll, close with Escape or Back to chat, and restore focus to the opener or thread header. Restore the reading anchor even if messages arrived. Coordinate with the Files sheet and aside.
- Keep original card/picture IDs, links, paths, dimensions and aliases. An old design card target retains its legacy history home. A new design card targets its first presenting reply or history if it was never previewed in one. A comparison image's old card target pages to the group with that entry selected. Use stable group keys for direct row targets. Reuse in approval doesn't claim earlier targets. Files/full-size actions still use original IDs. An unavailable or retracted target reports its state.
- Send spot comments in the existing format with the exact selected file, recorded size and point/rectangle in its own CSS pixels. Keep older sent comments and verbatim forwarding. Use a stable group/overlay occurrence plus original card/file as the draft owner so concurrent controls don't take over the same draft. Preserve the original legacy and full-size draft owners, cancel gestures on unmount, and preserve existing send restrictions. Drafts remain local UI state; sent comments follow the existing readable history.

### Publication and projection

1. Keep the complete manifest and synchronous `publish-mockups`/`recover-mockups`. Compute and store ordered delta IDs and summary inputs against the current version in the same hub write as the new full version. Return the original receipt plus the stable reply row key. Check result-ID replay before computing a delta; older receipts have no new group. Use first hub acceptance time and persisted ordering for ties. Bind optional reply context, public caption, per-screen notes, the preceding current version and the resulting delta to the publication receipt. Overlay status labels and chat previews use that same stored delta. Retry uses the original metadata and conflicting reuse is rejected. Keep recovery matching, warnings, promotion, no partial writes, immutable names, full history and the current pointer. Recovery creates no reply.
2. Extend the existing question card with a lead-only ordered selection, supplied by current version or by exact member IDs, and a durable retry key. In one write validate thread membership and snapshot the ordered card IDs and their source-version metadata. Exact older members can be selected for a mixed-version proposal. A current-version request fences against a later publication before question admission. Return the same question/group ID and version on exact replay, including after settlement; reject conflicting reuse. Restart context exposes the pending question, version and exact member IDs. Existing presses and resolution carry the decision; the lead records the agreed question/version and files in the plan. Imported former questions are read-only. Add a lead-only agreement transition tied to the exact accepted question and its recorded design decision. Accept button approval and ordinary chat agreement through that same transition. Resolve an open question on exact chat agreement using the existing lifecycle. If Swap already answered the question and its snapshot still stands, the lead may record the later explicit chat approval against that exact snapshot and message ID. In that case the existing Swap answer stays in history, and the newer agreement settles the choice without a second question. Promote the approved snapshot to current using its immutable ordered IDs. Save an agreement version without a separate chat row when the selection differs from current. A retry for the same question returns its receipt without changing a newer current version. Reject a superseded or withdrawn question. Require explicit saved evidence of approval for every promoted snapshot. Preserve legacy readers and carry agreement versions through the updated handoff format.
3. Publish the full ordered screenshot list in one `card.js publish-comparisons <json-file>` batch for a task or verifier report. Use a stable report key from the accepted task result and attempt or from the verification attempt and report identity. At report intake, take durable custody of screenshot files outside disposable agent worktrees before stopping a verifier or removing a worker worktree. Copy available files once into existing controlled machine upload storage and record their stable handles or terminal unavailable state by report and entry ID. Admission and custody are private. Keep the existing sharing point: a passing task's screenshot step, or after all verifier reports arrived. Only at that step record the private publication checkpoint and submit the batch for delivery. The hub admits all available entries and explicit unavailable entries with their group in one write. The group occupies one chat row. An exact replay returns the original receipt, including after the source is cleaned up or the sub-lead is replaced. Reject conflicting reuse after acceptance and changing the screenshot source bound to an already-copied entry. Before acceptance, the active sub-lead may correct a refused pair reference or withdraw the comparison reference under the same report key. A withdrawn pair becomes Built with a concise “Mockup unavailable” state and no retained invalid reference. Preserve the existing copied image and other entries. A pending machine operation or unreachable hub allows retry of the same batch. After an authorized submission, the existing authenticated machine outbox may finish delivering that exact batch when connectivity returns, including after the build sub-lead ends. Its durable entry binds the thread, report, sharing position, submitting role and fixed media handles. The hub validates the recorded authorization and identities and accepts no new or altered batch from an ended session. The group appears at the sharing position after delivery and a replay returns the same receipt. Return the specific entry and distinguish copy pending, terminal media unavailable and pair or request refusal. If invalid pairing remains, retry the report with those entries explicitly unpaired and publish the usable evidence. Screenshot display failures leave acceptance and verification gates unchanged. Record a known permanent capture or copy failure with a concise reason and retry the batch with that entry marked unavailable. Quarantine or expire unused copies under existing machine upload policy.
   - Each batch stays tied to its original task or verification attempt and checked commit. On restart resume only batches already checkpointed at the existing sharing point. A verifier report from an interrupted attempt that never reached that point stays private even if it arrives after a replacement starts. Follow the existing restart and gap triage rules for deciding verification, including a fresh attempt when those rules call for one.
4. Reuse CLI, machine and hub authentication and current-role guards. A new batch or a correction requires the active build sub-lead and a live, unfrozen thread. A matching machine relay may finish an already-submitted batch after that sub-lead ends. Frozen or archived threads accept no new group. Validate pair references at batch admission. A malformed reference, an ID owned by another thread, a wrong card kind or an out-of-bound path is a refusal with the offending entry identified. A well-formed reference to an older deleted record or an in-scope file that is missing or temporarily unreadable preserves Built and shows Mockup unavailable. The member resolver still enforces access and path bounds at read time. Honor explicit artifact and legacy graph locations and the existing compatible graph-to-artifact lookup only where its exact old input used that rule. Keep receipt and transport state private and preserve current upload bounds and archive retention.
5. Assemble groups before sorting and slicing. Each occupies one of the 50 rows. Publish the exact target row and selected member for a card ID, and keep current/history and public card bodies independently available when needed by Files and picture routes. Track per-row presentation changes in revision proof without making a current-pointer-only change a rewrite of old reply rows. A true append keeps its revision; backfill and prefix changes reconcile the window around a surviving row. Discard stale page/navigation responses. Ensure compact and full chat fallback agree. Keep legacy `gallery` row/lookup where applicable and don't synthesize old designer replies.
6. Extend handoff with bounded, strictly validated group metadata: stable IDs, times/order, design versions/member IDs and report entry IDs, labels and committed mockup refs. Merge once with the existing journaled apply, validate conflicts before claim and preserve original historical order ahead of current activity despite the import cutoff. Preserve the old gallery/recovery behavior. Carry no pending entries, private reports, live question actions, local paths, machine pointers or screenshot bytes. Preserve matching trusted local card/media on Advance or Undo. Otherwise show “Screenshot unavailable on this machine” at the preserved entry/URL, with its committed mockup usable when available. Never bind by imported filename alone. Read old v1–v4 files; use a new version for exports carrying the added section. Preflight bounds before freezing/export; preserve referential integrity if text history is trimmed, and refuse visibly if structured data cannot fit.

### Evidence and required surfaces

- `protocol/app/designer.md:29–45` sets immutable names and the complete manifest. `protocol/app/lead.md:1512–1524,1526–1550` governs recovery, feedback, agreement and reopening. `protocol/app/cards-lead.md:111–124` is the separate Start building card. `viewer/app/gallery.js:27–43,62–80,83–120` defines receipts, recovery and publish checks. `viewer/app/threads.js:342–344` is restart context. `viewer/app/state.js:527–547` supplies the durable update.
- `viewer/app/card.js:516–526,550–562`, `machine/service.js:5009–5021,5060,5080–5110` and `viewer/app/hub.js:347` distinguish synchronous gallery writes from copy/spool. `viewer/app/cards.js:296–308,678–680` already has delivery-ID receipts and basename storage. `machine/service.js:770–786` owns file copy/bounds. Document new machine/CLI/hub/projection contracts in `machine/API.md` and `viewer/app/API.md`.
- `protocol/app/sub-lead.md:234–242,351–359` sets when to publish. `protocol/app/worker.md:67–77` and `protocol/app/verifier.md:92–97` describe report evidence. Update canonical lead/designer and cards/cards-lead rules and the two sub-lead publication steps. Add optional per-screenshot pairing and explicit public comparison evidence to both report rules. Use a screenshot tag on an existing verifier GAP when appropriate. Accept old reports without the new fields. Update verification restart rules for the persisted evidence checkpoint.
- `viewer/app/compact.js:69–79,98–139,153–158` owns pagination. `viewer/pages/thread.js:205–255,645–660,1651–1660,4280–4310` owns navigation, scroll anchors, fallback and reconcile. Touch public chat/cache as needed. `viewer/pages/thread.js:2951–2956,1429–1462` shows the old header jump and Files sheet. `viewer/pages/thread.js:1332–1340,677–688`, `viewer/pages/diagram.js:97–109` and `viewer/pages/picture.js:91–113,118–143` define link and spot behavior. Reuse the browser picture/spot helpers.
- `viewer/app/routes.js:1044–1049`, `viewer/app/mockup-files.js:11–57` and `machine/service.js:97–107,125–166` own member HTML access. `viewer/pages/diagram.js:16–27` and `viewer/pages/thread.js:3486–3508` show legacy image pathname behavior. `viewer/app/routes.js:1156–1170` and `viewer/app/threads.js:610–616` show machine-local retrieval and archive retention.
- `viewer/app/handoff.js:13–20,49–63,118–124,138–148` sets strict envelope, gallery export and trimming. `viewer/app/gallery.js:122–144` and `viewer/app/handoff-ops.js:78–94,133–161,191–206` handle installation, legacy recovery and Advance with cutoff and pre-claim checks.
- Per `CONTRIBUTING.md:30–38`, update the mockups, threads and handoffs answers in `docs/guide/` and its index; include comparison availability. Remap displaced Source lines from baseline. Update the viewer gallery/compact/handoff router entries and any other router whose ownership changes.

### Validation

1. Gallery and ingress tests. Publish an initial mixed-device set, a phone-only revision, a pure removal, a pure retained-member reorder and an unchanged manifest. For two identical user messages, publish against the second ID and check the paged target. Assert one result-bound row per visible revision, no row for the unchanged manifest, correct accepted-time order including tied timestamps and a late publish, exact delta, no duplicate cards, complete version order and unchanged file IDs. Reintroduce a previously removed member using its ID. Inject a failed file check and a lost receipt after durable write, restart, retry the same old result after a later publish, and prove no mutation/reordering on replay. Assert old receipts, manually posted members, legacy recovery/aliases, malformed/duplicate/foreign/retracted refs, and warning/current semantics.
2. Planning selected-set tests. Propose a complete current set mixing earlier and new IDs. Retry after a dropped receipt, browse a later publication and reload, then approve the originally presented set by the correct question. Test swap, ordinary explicit agreement, replacement/stale question press, reopen and publish a one-screen change after a mixed-version approval while the header and reply use the same saved baseline, and rejection of a noncurrent/missing set at admission. Cover legacy recovery immediately before agreement and verify a mixed-member proposal produces one visible agreement row. Assert the saved Decision and Spec use the selected set in a focused protocol review, and assert no new Ready/Start building effect or exposure of a hidden designer result.
3. Report transport tests. Publish two concurrent report batches and an unrelated image, including two verifiers in one attempt and a repeated attempt. A pending copy produces no partial group. Capture into durable storage before stopping a verifier whose original screenshot is in its disposable worktree. Lose a copy or batch acknowledgment, then restart and replay after worktree removal. Complete a previously submitted batch when its sub-lead has already ended and refuse a new batch from that former sub-lead. Verify a terminal entry failure allows explicit unavailable evidence, a refused pair can be repaired or withdrawn before admission, and the restart resumes batches already submitted at the sharing step alongside a fresh verifier attempt. A late report from the interrupted attempt alone creates no comparison group. Exercise explicit match, differences and unreported pairs. Assert one report row with stable selected member/card IDs and working full-size routes for each half. Refuse conflicting keys, wrong roles/run or foreign entries. A plain image, legacy `graph`, missing screenshots/mockups, and zero evidence take their specified paths independently. Test live and kept screenshot retrieval, remote primary mockup retrieval, and archived HTML access.
4. Projection and browser tests. Seed more than 50 rows on either side of grouped and legacy entries. Assert latest, older, newer, item, row and old-card targeting with no duplicate/split groups, ordinary append versus backfill and discarded stale requests. In Chromium and Firefox exercise an off-page direct target and overlay opening from deep chat, latest/history, combined Files links, noncompact fallback, one iframe/pair, 12 similar wrapping labels, phone list overflow and desktop layout, selection/focus persistence, Tab/Shift+Tab/Enter/Space, Escape and restored chat anchor across polls and overlay/history changes. Send a point and rectangle from scaled previews including a reused mockup and confirm unchanged coordinates, path and composer draft separation. Exercise full-size returns and unavailable-media states.
5. Handoff tests. Round-trip and re-export a mixed legacy/new gallery, selected snapshot and grouped reports through Create and Advance; Retry after apply and Undo on the posting machine. Prove old IDs, targets, ordering and current membership survive, screenshot bytes aren't exported, missing remote Built doesn't conceal available Mockup, and forged or colliding references don't take over local files. Keep old v1–v4 recovery/partial warning tests and strict envelope bounds.

Focused commands (extend these existing fixtures):
- `npm --prefix viewer test -- test/app-gallery.test.js test/app-gallery-recovery.test.js test/app-mockup-cards.test.js test/app-mockup-access.test.js test/app-chat.test.js test/app-handoff.test.js test/app-handoff-ops.test.js test/protocol-rules.test.js`
- `bash machine/test/run.sh machine/test/service.test.js machine/test/plan-files.test.js machine/test/hook-timing-lookup.test.js machine/test/package.test.js machine/test/assistant.test.js`
- `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js`
- Review the changed lead/designer/sub-lead instructions against one revision, one planning agreement, one task acceptance and a verification report round. Use the existing Firefox-covered mockup spec for scroll and geometry; update the Firefox list only if those cases move to a new spec. Ensure any new test file/route is covered by the test picker. Whole-suite push coverage follows repo law outside this Spec.

### Mockups

| Screen or state | File | Size |
|-----------------|------|------|
| Phone-only reply on phone | `artifacts/mockup-reply-phone-v3.html` | 390 × 844 |
| Phone-only reply on desktop | `artifacts/mockup-reply-desktop-v3.html` | 1440 × 900 |
| Current design overlay on phone | `artifacts/mockup-view-phone-v3.html` | 390 × 844 |
| Current design overlay on desktop | `artifacts/mockup-view-desktop-v3.html` | 1440 × 900 |
| Selected mockups for approval on phone | `artifacts/mockup-approval-phone-v3.html` | 390 × 844 |
| Selected mockups for approval on desktop | `artifacts/mockup-approval-desktop-v3.html` | 1440 × 900 |
| Grouped build comparison on phone | `artifacts/mockup-compare-phone-v3.html` | 390 × 844 |
| Grouped build comparison on desktop | `artifacts/mockup-compare-desktop-v3.html` | 1440 × 900 |
| Twelve-screen reply on phone | `artifacts/mockup-labels-list-phone.html` | 390 × 844 |
| Twelve-screen reply on desktop | `artifacts/mockup-labels-list-desktop.html` | 1440 × 900 |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| 1 | From an older part of a long thread, open Mockups, switch to history, receive more messages, then close. The same chat row stays in view and the opener regains focus on phone and desktop. | planning |

## Review Rounds

### Round 1 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `8b804f1f8a6261e286077c5e59ede7b978899294`. **Outcome:** unclean.

**Changed since Round 0:** Initial whole-Spec review.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Comparison mockups require per-screen status and differences with no defined report source | upheld | Define explicit per-entry evidence and an unknown state for older reports. The approved compare mockups show both match status and a selected difference. |
| Intent | major | Reply mockups show a relationship, public designer text and per-screen notes without corresponding inputs | upheld | Define explicit reply context and public copy. MAP item 1 confirms the existing publication has no message relationship. |
| Intent | minor | Current-design mockups show changed and retained screen labels and a return marker | upheld | Specify which version labels and return marker are visible in the approved overlay and what they refer to. |
| Intent | minor | Private staged image cards and sealing add unnecessary publication state | upheld | Define one batch admission and keep recoverable copies on the machine. The existing sub-lead shares one report at a time. |
| Intent | minor | Publishing a chosen approval set would add a second, near-identical chat group | upheld | Let agreement present previously published members without a separate revision reply. Both groups currently originate from the extra publication. |
| Mechanics | major | A replacement sub-lead would start fresh verification and strand existing screenshot evidence | upheld | Recover the report batch and its publication receipt before the existing fresh-attempt path. The restart rule currently goes straight to a new attempt. |
| Mechanics | major | Existing image admission rejects the Built screenshot when Mockup is missing | upheld | Validate reference identity and access independently of file availability. Preserve Built for a valid but unavailable reference. |
| Mechanics | major | An asynchronous spool refusal leaves the report with no terminal result | upheld | Use batch receipts with explicit pending, refused and unavailable outcomes. Remove the per-image spool dependency for groups. |
| Mechanics | major | A legacy designer result may reach agreement before a current version exists | upheld | Recover the lead's exact proposed legacy set before presenting agreement. |
| Mechanics | minor | Focused validation omits the role and machine documentation fixtures | upheld | Add the two picker-provided checks to the focused commands. |

### Round 2 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `c80d38edc3af9e293709de17d65a6012449a701e`. **Outcome:** unclean.

**Changed since Round 1:** Spec from `8b804f1f8a6261e286077c5e59ede7b978899294` to `c80d38edc3af9e293709de17d65a6012449a701e`. Added explicit public reply text and targets, overlay provenance and return marker, mixed-card approval and legacy recovery, report-sourced comparison status, batch publication and restart recovery, and focused validation.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | major | Restart language could reuse an interrupted verification attempt to decide the result | upheld | Make evidence recovery independent of verdicts. Preserve the existing restart rule in `protocol/app/sub-lead.md:43–62`. |
| Intent | major | The lead has no stated source for a reply target | upheld | Use the existing user IDs in `wc.js session history` and supply the target only when publishing. History projects the ID and speaker in `viewer/app/history.js:33–37`. |
| Intent | minor | Comparison byline and summary lack public inputs | upheld | Use the explicit report type and an optional author-approved public caption. Keep private report text outside the projection. |
| Intent | minor | Separate gap prose can conflict with comparison badges | upheld | Link any public gap badge to the report's identified gap evidence and distinguish reported observations from the verification decision. |
| Intent | minor | Overlay status wording differs from the approved mockup | upheld | Display “changed” and “unchanged” and define when to omit an unknown label. |
| Mechanics | major | Reopened design can start from latest published files and undo an agreed swap | upheld | Brief the designer from the recorded agreement when reopening and calculate the first revision against that set. |
| Mechanics | major | One refused pair can hold all valid screenshots and the report workflow | upheld | Allow correction or explicit withdrawal before acceptance under the same report key. Keep the Built entry when a pair is withdrawn. |
| Mechanics | major | Late verifier output can remain attached to the ended starter | upheld | Close intake for recovered evidence at a defined boundary. Read stored reports by original attempt and report identity. Keep the existing new verification attempt. |
| Mechanics | minor | Exact user-message identity and paged navigation need a defined path | upheld | Use the delivered feedback ID and public row targeting. Test duplicate message text. |
| Mechanics | minor | Existing mockup files have no stable screen key for classifying revision versus removal | upheld | Base changed/unchanged on exact member identity and use neutral copy for mixed membership changes. |
| Mechanics | minor | Focused validation omits the package and assistant fixtures mapped to role edits | upheld | Add both machine fixture files to the targeted command. |

### Round 3 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `2e68497519f31ca7b9b1765711e6d91f8e9d299b`. **Outcome:** unclean.

**Changed since Round 2:** Spec from `c80d38edc3af9e293709de17d65a6012449a701e` to `2e68497519f31ca7b9b1765711e6d91f8e9d299b`. Preserve verification restart decisions and recover screenshot evidence by original attempt. Define exact feedback targets, public comparison evidence and captions, reopened agreement membership, recoverable pair refusals, overlay terminology and focused tests.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Recovery can add comparison groups for verification that never reached the sharing step | upheld | Resume batches recorded at the existing sharing step. Keep interrupted work before that step out of chat. |
| Intent | minor | Queue and chat history IDs can differ and create competing reply targets | upheld | Use one canonical public row identity from chat history and omit optional links when feedback is ambiguous. |
| Intent | minor | The header can show a screen that was swapped out of the agreed set | upheld | Make the agreed set available as the current design without creating a second reply. Preserve the linkage from a reopened revision to its agreed base. |
| Intent | minor | Tagged gaps lack an explicit source for their public text | upheld | Require an explicit public caption for the gap text. Do not publish the private GAP line. |
| Mechanics | major | Reopened reply and overlay labels can resolve against different baselines | upheld | Make the agreed selection current without a reply. Persist one baseline and delta on a later publication and use them in both views. |
| Mechanics | major | Stopping a verifier can remove screenshots before the report is ready to share | upheld | Take durable custody of every available capture at report intake before stopping its session, with no chat publication at intake. |
| Mechanics | major | The active-sub-lead guard can strand an authorized batch when the build finishes | upheld | Let the authenticated machine finish relaying the immutable batch already submitted at the sharing step, including after ordinary build completion. |

### Round 4 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `3716c9c05b00480c3b8ef8920f5a5fe6a117c8c6`. **Outcome:** unclean.

**Changed since Round 3:** Spec from `2e68497519f31ca7b9b1765711e6d91f8e9d299b` to `3716c9c05b00480c3b8ef8920f5a5fe6a117c8c6`. Use one public reply identity, one current agreed-design baseline, explicit public difference captions, durable capture custody before cleanup and continued delivery of an admitted batch after build completion. Resume only batches submitted at the existing sharing step.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | A queued comparison refused after the sub-lead ends can leave no visible result | declined | Same failure as the mechanics finding on a late pair refusal. Count and resolve it once at the higher severity. |
| Intent | minor | A current agreement version has no defined overlay labels | upheld | Label the set “Agreed mockups” and omit revision-change markers for that version. |
| Mechanics | major | A queued pair refusal can block valid screenshots after the build sub-lead ends | upheld | Preserve the Built entries when pair data is refused and record a terminal outcome for the batch. |
| Mechanics | major | Restart during the sharing step can strand a verifier report whose batch was not yet checkpointed | upheld | Save the full set of eligible verification reports before publishing the first batch. |
| Mechanics | major | Handoff or archive can drop an already-submitted comparison | upheld | Resolve submitted evidence at the existing handoff and archive boundaries so it is accounted for and usable files are retained. |
| Mechanics | minor | Approving the exact same set in chat after Swap needs a path | upheld | Apply agreement to the unchanged, still-proposed snapshot, using the existing chat agreement and avoiding a second press. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log

- Pending review decision, Round 3: soft check-in titled “The mockup plan needs another pass”. Keep going reviews the revised Spec at `3716c9c05`. Talk about it opens a discussion before proceeding.

- Round 3 soft check-in card: `0c954590-fa2e-424d-8795-7c6f76bbf793`.

- Pending review decision, Round 4: split build and verification comparison groups or keep them in this thread. The recommended child depends on the parent. Exact proposed child:

  Title: "Group built-versus-mockup comparisons"
  Summary: "Collin asked to group Built | Mockup comparisons during build and verification so screenshots stay together in chat. Build on the grouped mockup replies and screen-name list from Mockup replies and comparison groups, branch wc/eddd9bc09298, docs/plans/mockup-replies/PLAN.md. The parent covers designer replies, the Mockups overlay and design approval. Use the approved mockup-compare-phone-v3.html and mockup-compare-desktop-v3.html under that plan's artifacts. Show one comparison group per shared report, with readable screen names, one built/mockup pair at a time, and report-sourced comparison status. Preserve useful screenshots if a comparison file is unavailable. Carry forward publication, retry, archive and handoff cases recorded in the parent plan's Review Rounds. Keep task acceptance and verification decisions in place."
  Depends on parent: yes
  Commits: null
  Group: null

- Round 4 comparison split card: `181a6be1-8653-4bb4-a9cd-24ee0ea59f28`.
