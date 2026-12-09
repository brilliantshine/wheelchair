---
slug: mockup-replies
status: verifying
created: 2026-12-09
---

# Mockup replies and approval groups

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
| 19 | Move build and verification comparison groups to the dependent follow-up approved on card `181a6be1-8653-4bb4-a9cd-24ee0ea59f28` | Designer replies, the Mockups overlay, and approval can move ahead in this thread. | idea-change |
| 20 | Confirm the post-split scope for the eight mockups in this plan | Decision 19 carries the two comparison mockups from Decision 6 and the comparison portions of Decisions 8, 11, 13 and 16 into the follow-up. | review-round-5 |

## Spec

Implement the eight approved parent mockups listed below from gallery version `gv-bbfe8ee5-871e-4fb0-a2f8-f7721d9f979f`. Use the screen-name list from Decision 5 wherever a group has multiple screens. The two 12-screen mockups define list behavior for large sets. The other approved views define the reply, current-design overlay and selected set. Keep the existing planning agreement, review, Start building, build acceptance and verification decisions.

```mermaid
flowchart TD
  Feedback[You ask for a phone-only change] --> Revise[The designer revises the phone mockup]
  Revise --> Publish[The lead publishes the update]
  Publish --> Reply[Chat shows the phone mockup in one reply group]
  Publish --> Current[Mockups opens the full current set over the thread]
  Current --> Return[Close the overlay to return to the same place in chat]
  Reply --> Propose[The lead presents the selected screens for approval]
  Propose --> Choose{Approve these screens?}
  Choose -- Swap a screen --> Swap[Ask to swap a screen]
  Swap --> Propose
  Choose -- Approve --> Approved[The agreed screens become the current set]
```

### Design replies and current mockups

- Each designer update that changes the current set and that the lead explicitly publishes appears once as a compact reply in the conversation. Its position is the app's first acceptance of that publication, relative to the user and lead messages, including when a result was received earlier or its publication was retried. A result awaiting publication is private. The published designer update provides the group identity. Allow a short public caption supplied explicitly by the lead on publication, with a default label for publication without a caption. Use the public human-row ID from `wc.js session history` for reply targets. The lead identifies the feedback in history by its place in the conversation and preserves its ID with the design context. Where the intended entry cannot be determined, publish the update without a link. Forward the user's words and attachments verbatim. The lead can publish a reply against that ID and include a short public note for each changed screen. Show the Designer byline, public caption and notes in the group and show “Reply to your message” only with a validated same-thread user message ID. Resolve the validated target ID to its public human row before pagination, then open that row even when it is outside the loaded window. Match IDs independently of message text. If the source is unavailable or an older result has no reply context, keep the readable Designer byline and available notes. Keep private designer result fields out of the reply. The existing lead chat remains available.
- Show newly present screen versions in their order in that update. This includes a revised screen at a new file and an earlier screen version brought back into the set. An unchanged phone or desktop screen remains in the complete set and keeps its original file, card and links. On the first publication with no established current set, show the entire published set. When a current set was recovered, use it as the baseline.
- Publish an ordered-set change even when it has no new preview. For a pure removal give the removed screen names. For a reorder say the screen order changed and provide the new order. For a mixed change show the changed previews and describe a set or order change generically where useful. Keep named removal summaries for removal-only updates. The current format has no stable screen identity across replacement files. An identical ordered set uses the existing full-version publication receipt without adding a visible reply. The removal and reorder rows can open the corresponding complete version in the overlay. An empty complete set remains outside the existing 1–50 member publication contract.
- Keep one Mockups button in the thread header. It opens the full current set over the thread, including unchanged screens, and opens directly even when the reply is outside the loaded pages. Opening starts at the current set. Version history, “Earlier mockups,” the return-to-current action, the recovery warning and Files access stay available. History can open a specific saved version and member. Show the source version and mark a member “changed” when its exact card ID was absent from the stored preceding current set, including a restored member, or “unchanged” when that ID was retained. A known initial publication has all new members. Use a version label alone when prior membership is unavailable. Show “Agreed mockups” when there is a recorded agreement and “Recovered mockups” for a provisional recovered set. Omit revision-change markers for both. Show the approved return marker for the captured chat row when that row is visible behind the overlay. If only legacy standalone mockups exist, show them; an unavailable member or a recoverable read failure gets an explanation and leaves the remaining selections usable. Closing restores the previous reading position and keyboard focus. Opening a particular historic version from a reply or old link applies only to that opening.

### Selected mockups at planning agreement

- At the existing “Agree the mockups” question, show one “Approve mockups” group with the exact ordered proposed set. The lead explicitly chooses the saved current gallery version or supplies a complete ordered selection of existing published member cards. Freeze the selection with the question in one write. A selection assembled only for approval has no separate chat reply. While the question is open, the header uses the current design as usual. If agreement follows a standalone legacy result without a saved version, first use the existing recovery command to establish the exact proposed set from the designer result and feedback. Confirm ambiguous screens and match existing files and cards as in the existing recovery rule. The selected group can preview any member, including those unchanged in the last reply. Selection in the list changes the preview.
- “Approve these mockups” and “Swap a screen” use the existing lead-facing planning question/feedback path. Approval speaks for the whole displayed set. Swap asks for feedback and stays in planning; a request to swap a specific screen can also arrive in chat. Ordinary explicit agreement in chat still counts against the identified set. The lead records the selected version or ordered member IDs, the group ID and agreed files in the Decision and matches the ordered paths and dimensions in the Spec before advancing. Keep the existing mockup-agreement and stop/rebrief/reopen decisions. When the lead records agreement, make that exact ordered set current, even when some screens came from earlier iterations. Reopen from the recorded agreed IDs and restore that set as the current baseline if needed before briefing the designer. This explicit transition creates no reply. The first reopened publication uses that same preceding current set for its reply delta and overlay labels. Later revisions use the current set from the previous accepted publication. This is the design decision in planning. The later Plan approved, Ready and Start building card retains its current behavior.
- The proposed group is an immutable snapshot of members. Display its pending or historical/settled state through the existing question's lifecycle. If another version is proposed, the lead retires the old question and presents the new set. The app must not route a press on the old group as acceptance of a later group; a racing press either carries the exact old question/set to the lead or gets the existing closed/stale response. When the design agreement is reopened under the existing rule, keep the older group readable. Retrying presentation of the same question returns the same group, including across restarts; a later genuine agreement on the same version has its own question identity. A different publication or overlay selection never retargets an already displayed group.

### Reading, navigation and comments

- Mount one preview per design group. Place the names list beside it on desktop and beneath it on phone. Wrap long names, use device/state labels to distinguish similar names, and visibly and programmatically identify the selection. For older indistinguishable entries use dimensions or file identity. Bound long lists, scroll them internally and support direct selection. A one-screen group keeps the preview/actions and omits the list.
- Use labeled native controls, visible focus, Tab/Shift+Tab, Enter/Space and a concise selection announcement. Selection focuses the selected control and scrolls inside its own list. Preserve selection by member ID and the mounted preview through ordinary polling and paging. Reserve space from known dimensions and retain the reading anchor if media changes height. Trap modal focus, block background interaction/scroll, close with Escape or Back to chat, and restore focus to the opener or thread header. Restore the reading anchor even if messages arrived. Coordinate with the Files sheet and aside.
- Keep original card/picture IDs, links, paths, dimensions and aliases. An old design card target retains its legacy history home. A new design card targets its first presenting reply or history if it was never previewed in one. Use stable group keys for direct row targets. Reuse in approval doesn't claim earlier targets. Files/full-size actions still use original IDs. An unavailable or retracted target reports its state.
- Send spot comments in the existing format with the exact selected file, recorded size and point/rectangle in its own CSS pixels. Keep older sent comments and verbatim forwarding. Use a stable group/overlay occurrence plus original card/file as the draft owner so concurrent controls don't take over the same draft. Preserve the original legacy and full-size draft owners, cancel gestures on unmount, and preserve existing send restrictions. Drafts remain local UI state; sent comments follow the existing readable history.

### Publication and projection

1. Keep the complete manifest and synchronous `publish-mockups`/`recover-mockups`. Compute and store ordered delta IDs and summary inputs against the current version in the same hub write as the new full version. Return the original receipt plus the stable reply row key. Check result-ID replay before computing a delta; older receipts have no new group. Use first hub acceptance time and persisted ordering for ties. Bind optional reply context, public caption, per-screen notes, the preceding current version and the resulting delta to the publication receipt. Overlay status labels and chat previews use that same stored delta. Retry uses the original metadata and conflicting reuse is rejected. Keep recovery matching, warnings, promotion, no partial writes, immutable names, full history and the current pointer. Recovery creates no reply.
2. Extend the existing question card with a lead-only ordered selection, supplied by current version or by exact member IDs, and a durable retry key. In one write validate thread membership and snapshot the ordered card IDs and their source-version metadata. Exact older members can be selected for a mixed-version proposal. A current-version request fences against a later publication before question admission. Return the same question/group ID and version on exact replay, including after settlement; reject conflicting reuse. Restart context exposes the pending question, version and exact member IDs. Existing presses and resolution carry the decision; the lead records the agreed question/version and files in the plan. Imported former questions are read-only. Add a lead-only agreement transition tied to the exact accepted question and its recorded design decision. Accept button approval and ordinary chat agreement through that same transition. Resolve an open question on exact chat agreement using the existing lifecycle. If Swap already answered the question and its snapshot still stands, the lead may record the later explicit chat approval against that exact snapshot and message ID. In that case the existing Swap answer stays in history, and the newer agreement settles the choice without a second question. Promote the approved snapshot to current using its immutable ordered IDs. Save an agreement version without a separate chat row when the selection differs from current. A retry for the same question returns its receipt without changing a newer current version. Reject a superseded or withdrawn question. Require explicit saved evidence of approval for every promoted snapshot. Preserve legacy readers and carry agreement versions through the updated handoff format.
3. Assemble groups before sorting and slicing. Each occupies one of the 50 rows. Publish the exact target row and selected member for a card ID, and keep current/history and public card bodies independently available when needed by Files and picture routes. Track per-row presentation changes in revision proof without making a current-pointer-only change a rewrite of old reply rows. A true append keeps its revision; backfill and prefix changes reconcile the window around a surviving row. Discard stale page/navigation responses. Ensure compact and full chat fallback agree. Keep legacy `gallery` row/lookup where applicable and don't synthesize old designer replies.
4. Extend handoff with bounded, strictly validated group metadata: stable reply and approval group IDs, publication times and order, version and member IDs, labels, reply context and committed mockup references. Merge once with the existing journaled apply, validate conflicts before claim and preserve original historical order ahead of current activity despite the import cutoff. Preserve the old gallery/recovery behavior. Export prior approval groups as read-only, with their selected members and existing settlement state. Preserve matching trusted cards on Advance and Undo. Authenticate imported member references through the existing mockup file resolver. Read old v1–v4 files; use a new version for exports carrying the added section. Preflight bounds before freezing/export; preserve referential integrity if text history is trimmed, and refuse visibly if structured data cannot fit.

### Evidence and required surfaces

- `protocol/app/designer.md:29–45` sets immutable names and the complete manifest. `protocol/app/lead.md:1512–1524,1526–1550` governs recovery, feedback, agreement and reopening. `protocol/app/cards-lead.md:111–124` is the separate Start building card. `viewer/app/gallery.js:27–43,62–80,83–120` defines receipts, recovery and publish checks. `viewer/app/threads.js:342–344` is restart context. `viewer/app/state.js:527–547` supplies the durable update.
- Document the updated gallery relay and related machine, CLI and hub contracts in `machine/API.md` and `viewer/app/API.md`. The existing synchronous gallery relay starts at `viewer/app/card.js:516–526`.
- Update canonical lead and designer rules and the relevant card formats. Cover publication, legacy recovery, proposal, chat agreement, and the order in which an agreed snapshot becomes current.
- `viewer/app/compact.js:69–79,98–139,153–158` owns pagination. `viewer/pages/thread.js:205–255,645–660,1651–1660,4280–4310` owns navigation, scroll anchors, fallback and reconcile. Touch public chat/cache as needed. `viewer/pages/thread.js:2951–2956,1429–1462` shows the old header jump and Files sheet. `viewer/pages/thread.js:1332–1340,677–688`, `viewer/pages/diagram.js:97–109` and `viewer/pages/picture.js:91–113,118–143` define link and spot behavior. Reuse the browser picture/spot helpers.
- `viewer/app/routes.js:1044–1049`, `viewer/app/mockup-files.js:11–57` and `machine/service.js:97–107,125–166` own member HTML access.
- `viewer/app/handoff.js:13–20,49–63,118–124,138–148` sets strict envelope, gallery export and trimming. `viewer/app/gallery.js:122–144` and `viewer/app/handoff-ops.js:78–94,133–161,191–206` handle installation, legacy recovery and Advance with cutoff and pre-claim checks.
- Per `CONTRIBUTING.md:30–38`, update the mockups, threads and handoffs answers in `docs/guide/` and its index. Remap displaced Source lines from baseline. Update the viewer gallery/compact/handoff router entries and any other router whose ownership changes.

### Validation

1. Gallery and ingress tests. Publish an initial mixed-device set, a phone-only revision, a pure removal, a pure retained-member reorder and an unchanged manifest. For two identical user messages, publish against the second ID and check the paged target. Assert one result-bound row per visible revision, no row for the unchanged manifest, correct accepted-time order including tied timestamps and a late publish, exact delta, no duplicate cards, complete version order and unchanged file IDs. Reintroduce a previously removed member using its ID. Inject a failed file check and a lost receipt after durable write, restart, retry the same old result after a later publish, and prove no mutation/reordering on replay. Assert old receipts, manually posted members, legacy recovery/aliases, malformed/duplicate/foreign/retracted refs, and warning/current semantics.
2. Planning selected-set tests. Propose a complete current set mixing earlier and new IDs. Retry after a dropped receipt, browse a later publication and reload, then approve the originally presented set by the correct question. Test swap, ordinary explicit agreement, replacement/stale question press, reopen and publish a one-screen change after a mixed-version approval while the header and reply use the same saved baseline, and rejection of a noncurrent/missing set at admission. Cover legacy recovery immediately before agreement and verify a mixed-member proposal produces one visible agreement row. Assert the saved Decision and Spec use the selected set in a focused protocol review, and assert no new Ready/Start building effect or exposure of a hidden designer result.
3. Projection and browser tests. Seed more than 50 rows on either side of grouped and legacy entries. Assert latest, older, newer, item, row and old-card targeting with no duplicate/split groups, ordinary append versus backfill and discarded stale requests. In Chromium and Firefox exercise an off-page direct target and overlay opening from deep chat, latest/history, combined Files links, noncompact fallback, one preview per open group, 12 similar wrapping labels, phone list overflow and desktop layout, selection/focus persistence, Tab/Shift+Tab/Enter/Space, Escape and restored chat anchor across polls and overlay/history changes. Send a point and rectangle from scaled previews including a reused mockup and confirm unchanged coordinates, path and composer draft separation. Exercise full-size returns and unavailable-media states. Include a standalone Built | Mockup image card in that mixed timeline. Its original card link still targets its own row and both full-size links still resolve.
4. Handoff tests. Round-trip and re-export a mixed legacy/new gallery, reply groups and selected approval snapshots through Create and Advance. Retry after apply and Undo on the posting machine. Verify old IDs, targets, ordering and current membership survive and imported approval snapshots are read-only. Keep old v1–v4 recovery/partial warning tests and strict envelope bounds. Advance must refuse an incoming reply or approval group whose ID matches a local group with different members before claiming the branch.

Focused commands (extend these existing fixtures):
- `npm --prefix viewer test -- test/app-gallery.test.js test/app-gallery-recovery.test.js test/app-mockup-cards.test.js test/app-mockup-access.test.js test/app-chat.test.js test/app-handoff.test.js test/app-handoff-ops.test.js test/protocol-rules.test.js`
- `bash machine/test/run.sh machine/test/service.test.js machine/test/plan-files.test.js machine/test/hook-timing-lookup.test.js machine/test/package.test.js machine/test/assistant.test.js`
- `npm --prefix viewer run test:browser -- test/app-mockups.spec.js test/app-chat-stability.spec.js test/app-spot-comment.spec.js`
- Review the changed lead and designer instructions against one revision, one planning agreement, and a reopened revision from the agreed set. Use the existing Firefox-covered mockup spec for scroll and geometry; update the Firefox list only if those cases move to a new spec. Ensure any new test file/route is covered by the test picker. Whole-suite push coverage follows repo law outside this Spec.

### Mockups

| Screen or state | File | Size |
|-----------------|------|------|
| Phone-only reply on phone | `artifacts/mockup-reply-phone-v3.html` | 390 × 844 |
| Phone-only reply on desktop | `artifacts/mockup-reply-desktop-v3.html` | 1440 × 900 |
| Current design overlay on phone | `artifacts/mockup-view-phone-v3.html` | 390 × 844 |
| Current design overlay on desktop | `artifacts/mockup-view-desktop-v3.html` | 1440 × 900 |
| Selected mockups for approval on phone | `artifacts/mockup-approval-phone-v3.html` | 390 × 844 |
| Selected mockups for approval on desktop | `artifacts/mockup-approval-desktop-v3.html` | 1440 × 900 |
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

### Round 5 — 2026-12-09

**Lanes:** Intent claude / claude-opus-5-5. Mechanics gpt / gpt-6.2-sol. Cross-family: yes.

**Input:** `9caca13a694892b4ab786c5451c5a6e2a8f939e5`. **Outcome:** clean.

**Changed since Round 4:** Spec from `3716c9c05b00480c3b8ef8920f5a5fe6a117c8c6` to `9caca13a694892b4ab786c5451c5a6e2a8f939e5`. Move comparison groups and their delivery lifecycle to the approved follow-up. Retain designer replies, the current design overlay and approval. Clarify the agreed overlay label and chat agreement after Swap.

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| Intent | minor | Historical approval and comparison decisions can be read as active parent scope | upheld | Append a scope clarification identifying the eight active mockups and the historical comparison decisions carried into the follow-up. Keep the append-only decision records. |
| Intent | minor | A recovered proposal can appear as agreed before approval | upheld | Use a neutral recovery label until there is explicit evidence of agreement. The existing recovery CLI can run while agreement remains open. |
| Intent | minor | The design-reply privacy statement names a generic report | upheld | Name the private designer result fields, the actual source for a designer update. |
| Intent | minor | The saved child summary uses the parent title from before the split | declined | The child has already been created from the exact accepted description. Its branch and plan path still identify the parent, and changing the saved approved text would break that match. |
| Mechanics | minor | Mixed-timeline regression coverage misses standalone comparison cards | upheld | Assert the old card target and both full-size links in the paged fixture. |
| Mechanics | minor | Handoff conflict coverage does not exercise new group member identities | upheld | Assert Advance refuses a group ID collision before branch claim. |

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky — Persist published design replies and exact planning agreement through existing ingress | Gallery and agreement state, CLI/relay/routes, question lifecycle, lead restart context, canonical role/card/API rules and related fixtures | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker | Gallery, mockup access/cards, protocol rules and five machine fixtures | done |
| T2 | tricky — Project stable design rows and resolve paged targets | Chat/compact projection and cache plus app-chat fixtures | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-3 | Node app-chat, gallery and mockup-cards fixtures | done |
| T3 | tricky — Render replies, selected approvals and the current design overlay | Browser thread and picture/spot helpers and Playwright fixtures | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-2 | Mockups, chat stability and spot-comment Playwright specs in configured browsers. Check Once Built row 1 | done |
| T4 | tricky — Carry design groups through versioned handoff, Advance and Undo | Handoff modules and separate gallery handoff adapter as needed plus handoff fixtures | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-4 | Node handoff, handoff-ops, gallery-recovery and mockup-access fixtures | done |
| T5 | Update ownership routers and user guide | Viewer router and docs/guide | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-5 | Guide source audit, git diff --check and test picker | done |
| T6 | tricky — Fix handoff reply ordering, settlement, agreement validation and local receipt retention | Gallery and handoff server modules and focused Node fixtures | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-6 | Nine focused gallery, chat and handoff fixtures | done |
| T7 | tricky — Match the eight approved screen layouts and keep controls visible | Thread JS/CSS and mockups Playwright fixture | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-7 | Three focused Playwright specs, eight dimensions, Check Once Built row 1 | done |
| T8 | tricky — Fence superseded approvals, restore imported baseline and expose exact files | Gallery/approval CLI and relay, canonical protocol and focused fixtures | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-8 | Spec Node and machine commands plus handoff reopening reproduction | done |
| T9 | tricky — Resolve second-pass approval, reply and overlay visual findings | Thread JS/CSS and mockups Playwright fixture | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-9 | Three browser specs, eight exact captures, and four anchor cases | done |
| T10 | tricky — Refresh the exact history return for a shared member and fit the entire preview | Thread JS/CSS and mockups Playwright fixture | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-10 | Three browser specs, same-card four browser/viewport cases and eight complete-stage captures | done |
| T11 | tricky — Restore nested public gallery version compatibility | Shared full and compact chat projection and focused Node fixture | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-11 | Handoff browser spec and five Node fixtures | done |
| T12 | tricky — Match the twelve-screen desktop list and phone scrolling guidance | Shared group renderer, styles and mockups Playwright fixture | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-12 | Three browser specs, matched captures, four real row and focus cases | done |
| T13 | routine — Correct mockup reply placement and legacy receipt descriptions | Canonical cards-lead.md | Standard / claude-sonnet-5-5 | wc-eddd9bc09298-worker-13 | Protocol rules fixture and exact legacy receipt | done |

## Log

- 2026-12-09 — Began the build against approval 0e5703f9-37c6-48f7-813a-20631a026f44 at `f2a1cafd4`. T3 owns Check Once Built row 1. Independent verification will repeat the check on the integrated build.

- Pending review decision, Round 3: soft check-in titled “The mockup plan needs another pass”. Keep going reviews the revised Spec at `3716c9c05`. Talk about it opens a discussion before proceeding.

- Round 3 soft check-in card: `0c954590-fa2e-424d-8795-7c6f76bbf793`.

- Pending review decision, Round 4: split build and verification comparison groups or keep them in this thread. The recommended child depends on the parent. Exact proposed child:

  Title: "Group built-versus-mockup comparisons"
  Summary: "Collin asked to group Built | Mockup comparisons during build and verification so screenshots stay together in chat. Build on the grouped mockup replies and screen-name list from Mockup replies and comparison groups, branch wc/eddd9bc09298, docs/plans/mockup-replies/PLAN.md. The parent covers designer replies, the Mockups overlay and design approval. Use the approved mockup-compare-phone-v3.html and mockup-compare-desktop-v3.html under that plan's artifacts. Show one comparison group per shared report, with readable screen names, one built/mockup pair at a time, and report-sourced comparison status. Preserve useful screenshots if a comparison file is unavailable. Carry forward publication, retry, archive and handoff cases recorded in the parent plan's Review Rounds. Keep task acceptance and verification decisions in place."
  Depends on parent: yes
  Commits: null
  Group: null

- Round 4 comparison split card: `181a6be1-8653-4bb4-a9cd-24ee0ea59f28`.

- Comparison split approved on `181a6be1-8653-4bb4-a9cd-24ee0ea59f28`. The comparison mockups stay available under `artifacts/` for the follow-up. The comparison Spec before the split is preserved at `fe4d80e22`.
- Outstanding comparison follow-up handoff: post the exact saved child with review approval `181a6be1-8653-4bb4-a9cd-24ee0ea59f28`.

- Comparison follow-up handoff complete. Stub card: `4cd242ec-4974-4406-bf79-f27bf484a4aa`.

- Ready check: Hub and machine responded. The review sessions passed version admission, Claude reported a valid login, and Codex preflight passed. No planning assignment was active.

- 2026-12-09 — Acceptance review is in progress. The first publication fixture run passed 151 viewer and 200 machine tests. An isolated CLI receipt probe showed that the machine returned the proposal group, version and member IDs but the CLI printed only the question ID and kind. T1 stays in progress. The first handoff fixture run passed 109 tests against its provisional shape. Its committed collector used gallery approval records rather than the actual question snapshots and matched reply history by timestamp. T4 stays in progress while its adapter is aligned with the native records. The shared adapter contract and validation evidence are in `/tmp/wc-eddd9bc09298-mockup-replies/`.

- 2026-12-09 — Relayed the lead’s handoff and provenance clarification to T1 through T4. Handoff carries allowlisted public group and version data. A reply retains its target only while the exact human row travels. Imported approvals show historical status without private proof or active controls. Overlay and approval label reused members with their original introduction version. Visible provisional recovery reads “Recovered mockups”.

- 2026-12-09 — Choice: T1, recovery: preserve the compatibility label on disk and display provisional recovery separately.
- 2026-12-09 — Choice: T1, delta summary: count a one-file replacement as a revision and use a mixed summary for reordered or larger simultaneous removals.
- 2026-12-09 — Choice: T1, ingress: key public notes by manifest artifact or reused card ID and allow them only for changed previews.
- 2026-12-09 — Choice: T1, publication: save an unchanged ordered version with a receipt and omit a visible reply.
- 2026-12-09 — Choice: T1, source: use the version introducing a card and preserve it when a later version retains the card.
- 2026-12-09 — Choice: T1, evidence: use the exact Approve press, answered question ID, or canonical chat row ID. Fence ordinary chat approval at the proposal or Swap time and against newer proposals.
- 2026-12-09 — Choice: T1, agreement: reuse the current version if its exact order matches the agreed set. Refuse an additional open proposal until the current one is retired.
- 2026-12-09 — Choice: T1, CLI: add agree/restore commands, explicit public publication flags, and an exact proposal receipt through the existing question command.
- 2026-12-09 — T1 accepted (band: self): merged `dae62c947167da5cfc43b05c2011cab3a141b880` after focused review, 155 viewer tests, 200 machine tests on the immediately preceding receipt fix, and clean diff check. The final amendment touched retry identity, its fixture and documentation. The integrated verifier will rerun the required machine and viewer commands on one commit.

- 2026-12-09 — Choice: T4, imported card: retain historical pending state for display and resolve the card to remove live actions.
- 2026-12-09 — Choice: T4, public projection: allowlist settled question, group, version and time. Exclude private evidence and retry state. The handoff keeps only exact reply target history IDs.
- 2026-12-09 — Choice: T4, collision validation: reject cross-kind stable group collisions and conflicting membership, relevant version provenance or agreement IDs before branch claim. A trimmed missing target is compatible.
- 2026-12-09 — Choice: T4, envelope: bound each group type to 200, each set to 50 members, captions to 140 characters, notes to 200 and questions to 20,000. Use v5 only when carrying new metadata. Existing v1–v4 reading remains available.
- 2026-12-09 — Choice: T4, reply history: supplement sent receipts without an exact ID from public history. In exceptional cases it repeats readable text that was already carried without an ID.
- 2026-12-09 — T4 accepted (band: self): merged `b3a3e9ac25a449bd52c061f419925972733845a6` after checking native record adaptation, allowlist, legacy and collision checks. Six focused Node fixtures passed 168 tests and the diff check was clean.

- 2026-12-09 — T1 and T4 passed 238 focused viewer tests together at `61a23c89b`. T5 started the guide and router update. Final Source references depend on the merged projection and browser files.

- 2026-12-09 — Choice: T2, timeline: keep each card’s original gallery or first reply home from its introducing version. Approval aliases target the existing question row. Standalone comparison cards retain separate rows and original link data.
- 2026-12-09 — Choice: T2, paging: retain revision on true append and current-pointer-only updates. Tied ordinary events keep their order, followed by replies in saved acceptance order.
- 2026-12-09 — Choice: T2, projection contract: share the canonical public message ID derivation with history. Expose approved public state, ordered members and per-member sources, with compact and full fallback using the same reply data.
- 2026-12-09 — Choice: T2, imported feedback: synthesize one deterministic historical human row for an exact carried target when no live row survives. Omit links for missing targets and reuse an existing live row with the same ID.
- 2026-12-09 — T2 accepted (band: self): merged `1b7b0ad36f1598bceb203a3d2d85b02a8ccfa82d` after 228 focused tests passed. The final branch includes a carried off-page reply target and mixed standalone-image fixture. T3 will verify the browser’s fallback and links.

- 2026-12-09 — T5 returned a guide and router draft at `d5bbd3506`. It awaits the browser merge before the final UI wording and source-reference pass. Its first remap used the T1/T4 code at `d27884fb1`. Use that commit as the incremental source baseline after T3 lands.

- 2026-12-09 — Choice: T3, browser ownership: extend the existing thread script and styles. The shared group renderer maintains one preview.
- 2026-12-09 — Choice: T3, labels: derive device labels from title parts, add dimensions and file name for otherwise identical names, and use 44 px list rows for touch. A single changed device supplies the device chip.
- 2026-12-09 — Choice: T3, question controls: use the existing option consequence as a tooltip and preserve the lead's leaning and typed-answer box. Imported display uses the projected public settlement state.
- 2026-12-09 — Choice: T3, overlay actions: retain phone spot commenting and Files access. Files closes the overlay and opens the phone sheet or focuses Files on desktop.
- 2026-12-09 — Choice: T3, return links: carry opaque group row/member or exact overlay version/member through the full-size viewer, while existing Files links keep original IDs.
- 2026-12-09 — Choice: T3, focus and comments: keep the preview frame out of the Tab order, mount the comment box outside the stage, and mark the chat row nearest the viewport centre on opening.
- 2026-12-09 — Choice: T3, coverage: use fixture responses for controlled UI cases and real server projection for row 1, legacy fallback and imported feedback links.
- 2026-12-09 — T3 accepted (band: self): merged `04285168cb655cb4e6d0ae62c95f4d9a16c6c01a`. The three-browser-spec command returned exit 0 with 251 passed and one existing Firefox touch case skipped. Check Once Built row 1 passed on phone and desktop in both Chromium and Firefox after a new assistant message arrived with history open. The standalone comparison target and both full-size links passed in both browsers. Published eight matching-layout screenshot cards. A previous earlier branch rerun printed 247 passes and one skip but its wrapper terminated with 143. The final rerun ended normally.

- 2026-12-09 — Notified T5 that projection and browser work were accepted at `de0abcef1`. T5 resumed final guide and router validation against the integrated checkout.

- 2026-12-09 — Choice: T5, guide structure: add one indexed answer about what changed and keep existing gallery guidance for older threads. Describe approval through the lead’s question controls.
- 2026-12-09 — Choice: T5, guide ownership: add new server module rows and keep thread and picture ownership in the existing pages row.
- 2026-12-09 — Choice: T5, citations: use two scripted remaps with the initial source base and the T1/T4 source baseline. Correct citations intersecting edits against their current line text.
- 2026-12-09 — T5 accepted (band: scout): merged `8f965195455d41dc55e8caa1acc70a0596a5fb0d` after checking the new index anchor, Source references in changed guide files and the picker. The sub-lead tightened the wording of historical question status and previous-set availability in `1e00ab63e`. Diff check clean.

- 2026-12-09 — Independent verification attempt 1 failed at `31a374b02abb49490bd214e9a00dd4475fd5cbf4`. All specified commands passed. Check Once Built row 1 and standalone comparison links passed in both viewport sizes and browsers. The four handoff regressions and four approved visual differences are in REMEDIATION-1.md. No issue was accepted as a rare path. The pre-push Full run remains pending the independent pass.

- 2026-12-09 — Choice: T6, sequence merge: when an incoming reply collides with a local sequence, give all newly imported replies fresh sequence values in source order and retain the existing local sequence values.
- 2026-12-09 — Choice: T6, historical state: prefer a closed snapshot, a settled version and then the later settlement time when refreshing matching imported approvals. Match each settled version to its agreement and exact ordered proposal.
- 2026-12-09 — Choice: T6, version history: sort the merged version union by creation time and preserve the existing local-only priority for equal times. An ordinary Advance with a later local reuse retains the original introducing version label.
- 2026-12-09 — T6 accepted (band: self): merged `74891ecfdcdc1f58999621157cf33a8767b94024`. The nine-file Node gate passed 307 tests. The verifier reproduction now re-exports four distinct replies, shows the settled imported version, rejects reordered agreement members, and preserves both the 409 conflict and successful exact publication replay after Advance.

- 2026-12-09 — Choice: T7, preview: crop portrait stages to the approved frame and retain existing Open full size and spot actions. Use the selected list row for the Changed or New badge.
- 2026-12-09 — Choice: T7, overlay: match the 112 CSS px phone inset and put the return hint with the group controls.
- 2026-12-09 — Choice: T7, tests: use reference viewport geometry. Allow the scaled Firefox preview three design pixels of rounding in the spot fixture. The desktop twelve-screen bound uses the shorter fixture’s natural height.
- 2026-12-09 — T7 accepted (band: self): merged `62ccedd0dcdf136356709b9686d3d19c32b42fad`. The three browser specs passed 251 tests and skipped the existing Firefox touch-only case. The real transcript anchor check passed at phone and desktop sizes in both browsers. Posted eight updated layout comparisons. Remapped 56 shifted guide citations and resolved two changed references.

- 2026-12-09 — Verification attempt 2 failed at `5efa7e7dc3c05ca032ffea8de46eee744ccf2902`. The four handoff fixes passed independently. All required suites and the four anchor checks passed. REMEDIATION-2.md records three approval workflow and five visual gaps. No rare paths were accepted.

- 2026-12-09 — Choice: T8, baseline restore: add a lead-only `restore-baseline` command by agreed version ID, with optional exact group ID, for the already recorded baseline after handoff. The existing native approval restore remains available and all imported proposal actions stay read-only.
- 2026-12-09 — Choice: T8, proposal receipt: freeze the ordered member file paths, titles and dimensions with the question. The lead records the Decision first and confirms the same details after agreement. Replay returns that saved list, with a compatibility lookup for older records.
- 2026-12-09 — Choice: T8, supersession: newer accepted local proposals permanently fence older unpromoted ones, even if the newer question is later withdrawn. Replaying an already recorded agreement stays idempotent.
- 2026-12-09 — T8 accepted (band: self): merged `a929487c741d437962a4868ffa8acebf3c756b62` and preserved saved file metadata on exact retry in `cef2ad120`. The integrated viewer gate passed 334 tests. The unchanged machine relay implementation passed 200 tests during acceptance. The verifier will rerun the machine suite on the final integrated commit.

- 2026-12-09 — Choice: T9, desktop responsive width: fill the existing chat column and keep the app's Files panes and composer geometry. The resulting reply and approval stages are 732 and 360 CSS px wide at 1440 × 900. The approved simplified chrome leaves room for 782 and 388. The twelve-screen stage is 402 CSS px wide and 334 high, keeping both actions above the composer.
- 2026-12-09 — Choice: T9, phone controls: mirror the original preview link in the overlay footer beside Version history, leaving Files reachable. Use short selection and scrolling guidance for the name list.
- 2026-12-09 — T9 accepted (band: self): merged `3b4ce02d7`. Focused browser rerun exited 0, 251 passed and one existing skip. Phone overlay stage y=219 and action positions matched the reference. The four real transcript anchor and focus cases passed. The updated eight screenshots are posted. The independently reviewed integrated build will disclose the remaining responsive size differences.

- 2026-12-09 — Verification attempt 3 failed at `8c0232e049a8da0c5fdde680583aafaa3cbfc5ce`. All second-round approval and layout findings passed, including recorded-file receipts, imported baseline restore and measured action placement. The verifier reported two new issues documented in REMEDIATION-3.md. No rare paths were accepted.

- 2026-12-09 — Choice: T10, full-size links: recalculate the exact viewed-version destination on every selection paint from the original href, without remounting the selected iframe.
- 2026-12-09 — Choice: T10, fit: use the recorded screen aspect ratio and reserve two CSS pixels for the frame border within the approved stage height. The entire screen and its bottom navigation stay visible within the smaller phone stages.
- 2026-12-09 — T10 accepted (band: self): merged `71c7b6022b7b4d1aeee83a5acda5c68221ff192b`. The three browser specs returned 259 passed and one existing Firefox touch skip. The sub-lead removed unused crop settings and stale link references in `b3d177fb9`. The integrated recheck passed 12 focused browser cases and all four same-card version-link reproductions. Posted eight complete-preview captures and remapped 56 shifted citations.

- 2026-12-09 — Independent attempt 4 passed at `15a68887d894612049182d48fd496f29ae16c13d`. All required focused commands and all four older-row anchor, opener focus and original comparison link cases passed. The Full runner was interrupted before writing its summary. Its two legacy handoff failures reproduced independently and passed at the comparison commit. T11 (tricky, self acceptance) owns the public nested gallery compatibility repair under REMEDIATION-4.md. No rare path was accepted.

- 2026-12-09 — Choice: T11, gallery projection: keep reply-backed versions in the legacy list so the current ID still resolves. Emit a null label when stored metadata has no label. The legacy list carries only ID, label, creation time and member IDs.
- 2026-12-09 — T11 accepted (band: self): merged `c6493693f322a6b98862e0f63aa54cbd22ca3a1f`. Five Node fixtures passed 238 tests. The full handoff browser spec passed 25 tests, including both older export agreement cases. The integrated browser rerun passed all four real transcript anchor and focus cases and both mixed standalone comparison cases.

- 2026-12-09 — Independent attempt 5 failed at `3f1bf7d16a38b652a316457d8b26ff7da47f94a7`. All original suites, the picker-selected files and the full handoff browser spec passed. Legacy compatibility, exact historical return and Check Once Built row 1 passed independently. REMEDIATION-5.md assigns the two twelve-screen findings to T12 (tricky) and the two stale protocol descriptions to T13 (routine). Full remains pending.

- 2026-12-09 — Choice: T13, canonical gallery paragraph: keep the “Earlier mockups” label for older standalone members available through the overlay.
- 2026-12-09 — T13 accepted (band: scout): merged `244157b15c1a44de79a49d43494740af29a6155e` after the protocol rules fixture passed 77 tests and the diff check was clean. The scout cross-checked designer reply placement, current/history overlay, no reply for an unchanged set and the exact legacy `graphs/` receipt against the implementation.

- 2026-12-09 — Choice: T12, dense reply layout: at seven or more screens, use the 398 CSS px desktop stage and 32 CSS px rows for fine pointers. Retain 44 CSS px rows on touch, wrapping long labels and scrolling lists that need more space.
- 2026-12-09 — Choice: T12, phone hint: count names fully above the visible scrolling area, including zero. Short lists explain preview placement without the count.
- 2026-12-09 — Choice: T12, reading position: use the reply in view when measuring the list and actions. At the approved viewport, the app's existing chrome and composer leave less room than the static references. A normal scroll is needed to show both actions if earlier feedback is also in the viewport.
- 2026-12-09 — T12 accepted (band: self): merged `af31bde1c9ce458143566aa40d281c081f9a0a57`. The worker's three-browser-spec command passed 261 tests with one existing Firefox touch skip. The acceptance subset passed 12 tests, including all four real transcript anchor and focus checks. Posted both twelve-screen captures. Remapped 56 guide citations.

- Independent attempt 6 passed at `25b49bda8d6123fcd5c9e567c289f9256a8ed7e2`, including all eight approved layouts, Check Once Built row 1 in four browser/size cases, historical return and standalone comparison compatibility. The unchanged exact-commit Full retry passed all nine suites. COMPLETION.md contains both exact Full summaries and the investigation of the first run's machine cancellation assertion. No rare paths were accepted.
