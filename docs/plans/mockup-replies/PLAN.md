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

## Spec

Implement the ten approved mockups listed below from gallery version `gv-bbfe8ee5-871e-4fb0-a2f8-f7721d9f979f`. Use the screen-name list from Decision 5 wherever a group has multiple screens. The two 12-screen mockups define list behavior for large sets. The other approved views define the reply, current-design overlay, selected set and comparison states. Keep the existing planning agreement, review, Start building, build acceptance and verification decisions.

### Design replies and current mockups

- Each designer update that changes the current set and that the lead explicitly publishes appears once as a compact reply in the conversation. Its position is the app's first acceptance of that publication, relative to the user and lead messages, including when a result was received earlier or its publication was retried. A result awaiting publication is private. The published designer update provides the group identity. Allow a short public caption supplied explicitly by the lead on publication, with a default label for publication without a caption. Private designer reports stay private. Keep the lead's existing ability to explain the change in chat.
- Show newly present screen versions in their order in that update. This includes a revised screen at a new file and an earlier screen version brought back into the set. An unchanged phone or desktop screen remains in the complete set and keeps its original file, card and links. On the first publication with no established current set, show the entire published set. When a current set was recovered, use it as the baseline.
- Publish an ordered-set change even when it has no new preview. For a pure removal give the removed screen names. For a reorder say the screen order changed and provide the new order. For a mixed change show the changed previews and indicate a set/order change where applicable, without labeling a replaced version as a deleted screen. An identical ordered set uses the existing full-version publication receipt without adding a visible reply. The removal and reorder rows can open the corresponding complete version in the overlay. An empty complete set remains outside the existing 1–50 member publication contract.
- Keep one Mockups button in the thread header. It opens the full current set over the thread, including unchanged screens, and opens directly even when the reply is outside the loaded pages. Opening starts at the current set. Version history, “Earlier mockups,” the return-to-current action, the recovery warning and Files access stay available. History can open a specific saved version and member. If only legacy standalone mockups exist, show them; an unavailable member or a recoverable read failure gets an explanation and leaves the remaining selections usable. Closing restores the previous reading position and keyboard focus. Opening a particular historic version from a reply or old link applies only to that opening.

### Selected mockups at planning agreement

- At the existing “Agree the mockups” question, show one “Approve mockups” group with the exact ordered proposed set. The lead explicitly chooses a saved complete gallery version for it, using the current gallery version for the set being agreed. To offer a mix of earlier and newer versions, publish the intended complete current set with exact member-card reuse first. The selected group can preview any member, including those unchanged in the last reply. Selection in the list changes the preview.
- “Approve these mockups” and “Swap a screen” use the existing lead-facing planning question/feedback path. Approval speaks for the whole displayed set. Swap asks for feedback and stays in planning; a request to swap a specific screen can also arrive in chat. Ordinary explicit agreement in chat still counts against the identified set. The lead records the selected version, group ID and agreed files in the Decision and matches the ordered paths and dimensions in the Spec before advancing. Keep the original mockup agreement and stop/rebrief/reopen behavior. This is the design decision in planning. The later Plan approved, Ready and Start building card retains its current behavior.
- The proposed group is an immutable snapshot of members. Display its pending or historical/settled state through the existing question's lifecycle. If another version is proposed, the lead retires the old question and presents the new set. The app must not route a press on the old group as acceptance of a later group; a racing press either carries the exact old question/set to the lead or gets the existing closed/stale response. When the design agreement is reopened under the existing rule, keep the older group readable. Retrying presentation of the same question returns the same group, including across restarts; a later genuine agreement on the same version has its own question identity. A different publication or overlay selection never retargets an already displayed group.

### Build and verification comparisons

- At the point where the sub-lead would publish screenshots from a passing task report, publish one comparison group for that report. In planned verification, after the existing point when all reports for that attempt have returned, publish a distinct group for each verifier report with screenshot evidence. Separate verifiers and follow-up attempts stay distinct, including adjacent reports, delayed uploads and reports from the same commit. Use a task or verifier/attempt label that identifies the report. The group's position is the explicit publication at that report's existing sharing step. Explicit report and entry identities determine membership. Zero screenshots means no empty group. Keep loose plain images, existing standalone comparison cards, other screenshot paths and the acceptance, remediation and verification timing rules as today.
- For the selected entry, show Built and Mockup side by side on desktop and stacked Built first on phone. Use the actual screenshot and the exact artifact the report identifies, preferably the agreed member by card ID. If there is no named comparison, show the screenshot alone. Reported findings can be shown as report text for that entry when provided; screenshot publication supplies no inferred “Matches” verdict. A missing half gets a concise unavailable/retry state while the available half and other entries work. If a report could only capture a subset, publish the available items and identify omitted evidence in the report or explicitly as unavailable, without claiming it passed. A merely delayed upload must not be silently omitted as if there were no screenshot.
- Built opens the existing full-size screenshot/zoom surface. Mockup opens the existing sandboxed full-size mockup surface with download and spot-comment behavior when available. Historic combined image links with and without `view=image` continue to resolve exactly as before where the file is available. A newly grouped screenshot with only old-style `{artifact|graph,width,height}` metadata uses that exact file/directory. A new card reference resolves through the authenticated gallery member reader. Neither case falls back to the current version or a similarly named file. Give an explicit unavailable state on missing media, including a purged upload, remote failure, missing plan or incomplete historical record; an unavailable half doesn't disable the other half. Plain standalone image behavior remains intact.

### Reading, navigation and comments

- Mount one preview per design group, or one Built/Mockup pair per comparison group. Place the names list beside it on desktop and beneath it on phone. Wrap long names, use device/state labels to distinguish similar names, and visibly and programmatically identify the selection. For older indistinguishable entries use dimensions or file identity. Bound long lists, scroll them internally and support direct selection. A one-screen group keeps the preview/actions and omits the list.
- Use labeled native controls, visible focus, Tab/Shift+Tab, Enter/Space and a concise selection announcement. Selection focuses the selected control and scrolls inside its own list. Preserve selection by member ID and the mounted preview through ordinary polling and paging. Reserve space from known dimensions and retain the reading anchor if media changes height. Trap modal focus, block background interaction/scroll, close with Escape or Back to chat, and restore focus to the opener or thread header. Restore the reading anchor even if messages arrived. Coordinate with the Files sheet and aside.
- Keep original card/picture IDs, links, paths, dimensions and aliases. An old design card target retains its legacy history home. A new design card targets its first presenting reply or history if it was never previewed in one. A comparison image's old card target pages to the group with that entry selected. Use stable group keys for direct row targets. Reuse in approval doesn't claim earlier targets. Files/full-size actions still use original IDs. An unavailable or retracted target reports its state.
- Send spot comments in the existing format with the exact selected file, recorded size and point/rectangle in its own CSS pixels. Keep older sent comments and verbatim forwarding. Use a stable group/overlay occurrence plus original card/file as the draft owner so concurrent controls don't take over the same draft. Preserve the original legacy and full-size draft owners, cancel gestures on unmount, and preserve existing send restrictions. Drafts remain local UI state; sent comments follow the existing readable history.

### Publication and projection

1. Keep the complete manifest and synchronous `publish-mockups`/`recover-mockups`. Compute and store ordered delta IDs and summary inputs against the current version in the same hub write as the new full version. Return the original receipt plus the stable reply row key. Check result-ID replay before computing a delta; older receipts have no new group. Use first hub acceptance time and persisted ordering for ties. Keep recovery matching, warnings, promotion, no partial writes, immutable names, full history and the current pointer. Recovery creates no reply.
2. Use the existing question card with an explicit lead-only `mockup_version` and durable retry key. In one write check that the chosen version is current and the member references are usable before saving its immutable association. Return the same question/group ID and version on exact replay, including after settlement; reject conflicting reuse. Restart context exposes the pending question, version and exact member IDs. Existing presses and resolution carry the decision; the lead records the agreed question/version and files in the plan. Imported former questions are read-only.
3. Stage report images via existing machine copies and hub image-card admission with stable report and entry keys assigned before posting. Use the accepted worker result/attempt and task for build; use the verifier identity and attempt for verification. Reuse durable card admission keyed by entry and replay machine queued/cached copies after loss or source cleanup. A queued receipt is pending. Exclude staged entries from public chat, Files and card lookups. An explicit `card.js publish-comparisons <json-file>` command seals the report key, kind, title and ordered staged IDs under the thread lock. Validate expected run, owner, distinct and admitted members; reject cross-report references and pending entries. The original group and order survive exact replay; conflicting retries fail. Make entries visible with their group in that write. A replacement sub-lead resumes the same report. Abandoned stages remain private until cleanup. Agents can report permanent capture failures and publish available evidence without adding a verdict gate. Untagged images stay on the existing path.
4. Reuse CLI/machine/hub authentication and current-role guards, including blocking frozen/archived threads and planning-only sub-leads for new mutations. Check exact member references at admission and use the authenticated member resolver for new references. Keep the legacy path/directory lookup, upload bounds and archive policy. Keep private report/receipt/transport state out of public payloads. Return actionable errors for missing media and unconfirmed writes.
5. Assemble groups before sorting and slicing. Each occupies one of the 50 rows. Publish the exact target row and selected member for a card ID, and keep current/history and public card bodies independently available when needed by Files and picture routes. Track per-row presentation changes in revision proof without making a current-pointer-only change a rewrite of old reply rows. A true append keeps its revision; backfill and prefix changes reconcile the window around a surviving row. Discard stale page/navigation responses. Ensure compact and full chat fallback agree. Keep legacy `gallery` row/lookup where applicable and don't synthesize old designer replies.
6. Extend handoff with bounded, strictly validated group metadata: stable IDs, times/order, design versions/member IDs and report entry IDs, labels and committed mockup refs. Merge once with the existing journaled apply, validate conflicts before claim and preserve original historical order ahead of current activity despite the import cutoff. Preserve the old gallery/recovery behavior. Carry no pending entries, private reports, live question actions, local paths, machine pointers or screenshot bytes. Preserve matching trusted local card/media on Advance or Undo. Otherwise show “Screenshot unavailable on this machine” at the preserved entry/URL, with its committed mockup usable when available. Never bind by imported filename alone. Read old v1–v4 files; use a new version for exports carrying the added section. Preflight bounds before freezing/export; preserve referential integrity if text history is trimmed, and refuse visibly if structured data cannot fit.

### Evidence and required surfaces

- `protocol/app/designer.md:29–45` sets immutable names and the complete manifest. `protocol/app/lead.md:1512–1524,1526–1550` governs recovery, feedback, agreement and reopening. `protocol/app/cards-lead.md:111–124` is the separate Start building card. `viewer/app/gallery.js:27–43,62–80,83–120` defines receipts, recovery and publish checks. `viewer/app/threads.js:342–344` is restart context. `viewer/app/state.js:527–547` supplies the durable update.
- `viewer/app/card.js:516–526,550–562`, `machine/service.js:5009–5021,5060,5080–5110` and `viewer/app/hub.js:347` distinguish synchronous gallery writes from copy/spool. `viewer/app/cards.js:296–308,678–680` already has delivery-ID receipts and basename storage. `machine/service.js:770–786` owns file copy/bounds. Document new machine/CLI/hub/projection contracts in `machine/API.md` and `viewer/app/API.md`.
- `protocol/app/sub-lead.md:234–242,351–359` sets when to publish. `protocol/app/worker.md:67–77` and `protocol/app/verifier.md:92–97` describe report evidence. Update canonical lead/designer and cards/cards-lead rules and the two sub-lead publication steps. Change worker/verifier report shape only if new structured pairing/evidence is necessary. Accept inputs from already-running roles.
- `viewer/app/compact.js:69–79,98–139,153–158` owns pagination. `viewer/pages/thread.js:205–255,645–660,1651–1660,4280–4310` owns navigation, scroll anchors, fallback and reconcile. Touch public chat/cache as needed. `viewer/pages/thread.js:2951–2956,1429–1462` shows the old header jump and Files sheet. `viewer/pages/thread.js:1332–1340,677–688`, `viewer/pages/diagram.js:97–109` and `viewer/pages/picture.js:91–113,118–143` define link and spot behavior. Reuse the browser picture/spot helpers.
- `viewer/app/routes.js:1044–1049`, `viewer/app/mockup-files.js:11–57` and `machine/service.js:97–107,125–166` own member HTML access. `viewer/pages/diagram.js:16–27` and `viewer/pages/thread.js:3486–3508` show legacy image pathname behavior. `viewer/app/routes.js:1156–1170` and `viewer/app/threads.js:610–616` show machine-local retrieval and archive retention.
- `viewer/app/handoff.js:13–20,49–63,118–124,138–148` sets strict envelope, gallery export and trimming. `viewer/app/gallery.js:122–144` and `viewer/app/handoff-ops.js:78–94,133–161,191–206` handle installation, legacy recovery and Advance with cutoff and pre-claim checks.
- Per `CONTRIBUTING.md:30–38`, update the mockups, threads and handoffs answers in `docs/guide/` and its index; include comparison availability. Remap displaced Source lines from baseline. Update the viewer gallery/compact/handoff router entries and any other router whose ownership changes.

### Validation

1. Gallery and ingress tests. Publish an initial mixed-device set, a phone-only revision, a pure removal, a pure retained-member reorder and an unchanged manifest. Assert one result-bound row per visible revision, no row for the unchanged manifest, correct accepted-time order including tied timestamps and a late publish, exact delta, no duplicate cards, complete version order and unchanged file IDs. Reintroduce a previously removed member using its ID. Inject a failed file check and a lost receipt after durable write, restart, retry the same old result after a later publish, and prove no mutation/reordering on replay. Assert old receipts, manually posted members, legacy recovery/aliases, malformed/duplicate/foreign/retracted refs, and warning/current semantics.
2. Planning selected-set tests. Propose a complete current set mixing earlier and new IDs. Retry after a dropped receipt, browse a later publication and reload, then approve the originally presented set by the correct question. Test swap, ordinary explicit agreement, replacement/stale question press, reopen/re-agree using the same version, and rejection of a noncurrent/missing set at admission. Assert the saved Decision and Spec use the selected set in a focused protocol review, and assert no new Ready/Start building effect or exposure of a hidden designer result.
3. Report transport tests. Stage two reports with interleaved uploads and an unrelated image, including two verifiers in one attempt and a repeated attempt. A pending entry produces no partial group. Lose an upload or seal acknowledgment, restart and replay, including after source removal and authorized replacement. Assert one report row with stable selected member/card IDs and working full-size routes for each half. Refuse conflicting keys, wrong roles/run or foreign entries. A plain image, legacy `graph`, missing screenshots/mockups, and zero evidence take their specified paths independently. Test live and kept screenshot retrieval, remote primary mockup retrieval, and archived HTML access.
4. Projection and browser tests. Seed more than 50 rows on either side of grouped and legacy entries. Assert latest, older, newer, item, row and old-card targeting with no duplicate/split groups, ordinary append versus backfill and discarded stale requests. In Chromium and Firefox exercise an off-page direct target and overlay opening from deep chat, latest/history, combined Files links, noncompact fallback, one iframe/pair, 12 similar wrapping labels, phone list overflow and desktop layout, selection/focus persistence, Tab/Shift+Tab/Enter/Space, Escape and restored chat anchor across polls and overlay/history changes. Send a point and rectangle from scaled previews including a reused mockup and confirm unchanged coordinates, path and composer draft separation. Exercise full-size returns and unavailable-media states.
5. Handoff tests. Round-trip and re-export a mixed legacy/new gallery, selected snapshot and grouped reports through Create and Advance; Retry after apply and Undo on the posting machine. Prove old IDs, targets, ordering and current membership survive, screenshot bytes aren't exported, missing remote Built doesn't conceal available Mockup, and forged or colliding references don't take over local files. Keep old v1–v4 recovery/partial warning tests and strict envelope bounds.

Focused commands (extend these existing fixtures):
- `npm --prefix viewer test -- test/app-gallery.test.js test/app-gallery-recovery.test.js test/app-mockup-cards.test.js test/app-mockup-access.test.js test/app-chat.test.js test/app-handoff.test.js test/app-handoff-ops.test.js`
- `bash machine/test/run.sh machine/test/service.test.js machine/test/plan-files.test.js`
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

## Prior Work

| Spec item | State | Evidence | Confidence |
|-----------|-------|----------|------------|

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|

## Log
