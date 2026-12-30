---
slug: split-thread-page
status: verifying
created: 2026-12-29
---

# Split the thread page script into smaller files

**Idea:** `IDEA.md`. Map: `MAP.md`, `docs/maps/thread-page-state.md`, `docs/maps/thread-page-environment.md`.

## Open Questions

None.

## Watch List

Empty. W1 (older browsers), W2 (package-fetch test) and W3 (test picker) are settled in S1 and S8.

## Decision Log

| # | Decision | Rationale | Source |
|---|----------|-----------|--------|
| D1 | Plan mode is two-part | Collin's choice | user |
| D2 | The idea is confirmed: the page stays the same; unrelated bugs are reported, not fixed here | Collin's choice | user |
| D3 | Start from main with "Mockups side by side" merged | Collin said it merged and asked to pull it in; PR 454, `5083936be` | user |
| D4 | No "recorded size limits" to update | The check compares with main; there is no list. Correction from the package lead | adopted |
| D5 | The new files are native browser modules; only a value's owner can assign it (Q1) | Alternatives: one shared page object, where nearly every shared read and write changes, a misspelling is silently empty and ownership is only a convention; or passing values and callbacks in, which needs wrappers everywhere because every group calls every other. Modules change 46 writes and let lint and the browser catch mistakes. Trade-off: one large import loop stays. Changing this reopens the files, setters, start order and proof | defaulted |
| D6 | 30 feature files plus the entry file, all under 500 lines (Q2) | Slightly over the first guess of 20-28. Merging more mixes features or passes 500 lines, and the load cost is small | defaulted |
| D7 | Accept about 32 ms more on a simulated phone connection (1426 to 1458 ms) and 15-20 ms on desktop (Q3) | Too small to notice; listing every file in the page is the fastest of the three ways measured. Collin is told at approval | defaulted |
| D8 | `renderCard` becomes a picker plus one function per card kind; `renderHead` (202 lines) and `drawPrivateSecret` (135) stay whole | Cutting those two further is cleanup, not needed for any file size | defaulted |
| D9 | One pull request, made by a repeatable script and checked by a separately written comparison | Worked for the two earlier splits; several pull requests would each conflict in the same file | defaulted |
| D10 | A message when part of the page fails to download is saved for later | The page already goes blank if its script fails today; a new message would be a visible change | defaulted |
| D11 | MAP.md's Not checked items (indirect calls, values passed under another name, re-entry through helpers) are not relied on | Function bodies and call order stay identical, so those effects stay identical. The one order change, setting first values before any effect, was checked by the lead: each is a constant, a lookup of an element fixed in `thread.html`, or a storage read that nothing has written yet | defaulted |
| D12 | `nav.js` waits for the page's own scripts before it loads missing helpers for the assistant popup | The split widens an existing race: `loadPopup` loads its own copy of `voice.js` while the page's deferred tag for it is still coming. The voice shortcut test fails 8 of 60 on the split and 0 of 60 on the base. Loading slowly is normal use, so it is fixed at its cause. `fetchpriority` on the tags was not chosen, because it would only make the race rarer | defaulted (lead, during the build) |

## Spec

Base: `5083936be`. Bare line numbers are `viewer/pages/thread.js` at that commit. A throwaway trial of this exact layout passed the size and lint checks and the whole browser suite (2,709 passed, 0 failed, 49 skipped as before). The trial is gone; its script must be written again.

```mermaid
flowchart TD
  A[Thread page opens] --> B[Browser fetches the entry file and all 30 feature files together]
  B --> C[Each file sets its own first values]
  C --> D[Entry file starts each feature in the same order as today]
  D --> E[Fetch the thread and draw it]
  E --> F{Something changes: a tap, typing, or new chat}
  F --> G[The file that owns the value changes it]
  G --> E
```

### S1. How the files work together (Q1)

`viewer/pages/thread.js` stays as a short entry file. It imports the 30 files in `viewer/pages/thread/` and makes the start calls in S4. Files are native browser modules: a file imports a name from the file that owns it and always sees the current value; only the owner can assign it.

- `thread.html`: the old tag becomes `<script type="module" src="/wheelchair/assets/pages/thread.js"></script>` in the same place, followed by one module tag for each of the 30 files, before `aside.js`. The extra tags only make the browser fetch the files together; `thread.js` runs first and loads them all.
- Module scripts and `defer` scripts run in one shared order, so `thread.js` still runs after `branch-picker.js` and before `aside.js`.
- `eslint.config.js`, directly after the `viewer/pages/**` entry: `{ files: ['viewer/pages/thread.js', 'viewer/pages/thread/**'], languageOptions: { sourceType: 'module' } }`. This must land with the split: a write to an imported name can be swallowed by an existing `try/catch`, and lint is what catches it.
- `window.WCChatFocus` and `window.wcThreadSchedules` stay as they are. No other new globals.
- No server, security-policy or caching change.
- **Limit:** 28 of the 30 files are in one import loop. The files become findable and own their values; they do not become independent.

### S2. Files, their jobs and every name (Q2)

All in `viewer/pages/thread/`, `.js` left out, with the trial's line count. All must stay under 500 lines.

- page 83 (ids, elements, requests, small builders; imports nothing): tools PROVIDER_LABEL splitProviders API id T $ errorEl headEl deadEl pinnedEl delegationBarEl filesEl filesPanel chatEl queuedNote msgEl sendBtn filesSheet filesClose asidePanel composerEl shellEl wideScreen el button SVG icon ICON prose base safeUrl post put cap sentence things
- thread-data 81 (what the loaded thread says): data sigs sync thread special isMulti projectName planRoot titleOf isArtifact slug leads isAgentCardQueueEntry waitingEntries frozen liveLead heldQueueOpen leadReachable canSendNow cantSendWhy activeTurn leadWorking leadSession live sinceImport agentName followUpdateOf
- chat-view 261 (which part of the chat is loaded): compactView compactLatest compactBehind viewEpoch navigationToken olderRequest timelineVersion olderError sourceNotices sourceNoticeRevealed sourceNoticeLimit sourceNoticeRevision sourceNoticeNext sourceNoticeRequest sourceNoticeVersion olderButton cutoffOf projectedNotices comparisonOf comparisonCard compactData withArchiveFloor pageView joinLatest updateOlderButton compactPage installView supersedeView loadOlder refreshInterval noticeOpening resetCompactNotices syncCompactNotices
- navigation 230 (search, jumping to an entry): searchPanel searchOpen searchInput searchStatus searchResults searchGeneration searchAction searchSnapshot invalidateSearch searchMessage searchTools searchJumps searchForeground closeSearch openSearch runSearch openSearchHit chatTarget localMockupTarget selectInGroup focusChatTarget initialHash followChatHash
- layout 283 (scroll place, sticky heights, jump buttons, side columns): nearBottom chatPlace restorePlace showError syncStickyHeights noticeViewportTop markVisibleNotices decisionId decisionJump latestJump isOpenDecision decisionInChat cardInView syncJump clearEdgeReveal cachedThread isPersonalAssistant listCollapsed applyListCollapsed applySideCollapsed colSideEl
- composer 338 (message box, files, sending): DRAFT_KEY PAUSED_DRAFT_KEY readDraft writeDraft mergeScrubbedDraft readPausedDraft writePausedDraft sizeMsg uploading guardApi hasCredential stripCredentials makeDraftWarn plUploadingId plFailedIds attachments fileInput chips attachmentError DRAFT_FILES_KEY saveDraftFiles loadDraftFiles renderAttachments addFiles enterSends syncComposerControls
- drafts 453 (paused and shared drafts): composerBoxEl composerWarnEl composerPaused pausedSafeDraft pausedLiveDraft persistPausedState syncComposerGuard draftReady plStore plUnsub plSnap plBaseText plInitPromise plFlushPromise plFlushNeeded plSignalPromise plSignalNeeded plReconcilePromise plReconcileNeeded composerConflictEl newEntryId applyPlSnapshot closePlDraft flushPlDraft onPlSignal acknowledgePlTakeBack reconcilePlPending initLegacyDraft initDraftForThread
- messages 304 (pending, send now, take back): pending startError takingBack restoredTakeBacks pendingRecoveries sendingNow sendAsUser humanMatchesText findWaitingIndex pendingText matchedLegacyRows reconcilePending humanCount sendNow showTakeBackNote removePending restoreTakenBack takeBack
- waiting-bubbles 230 (messages not yet delivered, the delivery note, Retry and Resume chat): buildPendingEntries archivedQueueEntries refreshPendingBubbles splitAttached attachedRow syncQueuedNote deliveryRetrying resumingChat queuedNoteSig retryDelivery resumeChat renderDeliveryNote
- head-menu 172 (menu, Stop, verification, group): groupSaving groupSeq groupError verifySaving verifySeq verifyError menuOpen stoppingTurn stopError headDirty pointerDownInHead pressedMenuAction verifyRefocus stopTurn LEVELS verificationControl setVerification setGroup focusHead groupFocused setMenuOpen flushHead holdingMenuAction pointerReleased closeMenuSoon menuDot headControl menuToggle updateMenuIndicator
- head 293 (header, handoff card): TRY_MULTI EXPORT_MULTI handoffState handoffKey renderHead download handoffAction renderHandoff headSignature
- archive 168: archiveAsk exportAsk ARCHIVE_REQUEST_KEY readArchiveRequest archiveRequest archiveSending archiveEpoch archiveFocusHead mergedArchiveAsk ARCHIVE_TITLES archiveReasons archiveStatusNode archiveBusy saveArchiveRequest newConfirmationId archiveWarnings archiveWarningsNode archiveRefused archiveReceipt ARCHIVE_NOTE redrawArchive doArchive sendArchive acceptArchive reconcileArchiveRequest moveMergedConfirmToHeader
- follows 293 (followed threads, schedules, delegation bar): follows followsLoaded followsLoading followsError followsOpen followsLoadedThread followListSig followStopping followsSeq followWrap followBtn followList scheduleWrap schedules loadFollows closeFollows captureFollowFocus restoreFollowFocus stopFollowDelegation renderFollowControls delegationEpoch delegationStopping delegationStopError stopDelegationFromBanner renderDelegationBar
- files 438 (Files panel, file links, Your copy): copyEl copy plural canFinish copyLines copyNeedsYou copyShown mountCopy renderCopy drawCopy copyTake copyButton copyErrorText copyLoad copyFresh copySchedule copyWrite filesToggle imageHref pictureHref asideTitle pictureList slugQuery docHref docDownload REMOVED humanSize sentList sentName sentUrl sentImageLink SAFE_STORED storedNames archiveFileState sentAvailable previewAvailable AVAILABLE_NOTE sentPreview earlierRounds filesCount fillFiles renderFiles sheetFocusKey keepSheetFocus behindSheet setPanel trapTab
- stub 279 (saved idea and failed start forms): stubEl baseEl stubEditing stubSaving stubEditError stubEditGen stubBase stubDraft stubConflict stubRecovery stubFields baseCard baseRetrying baseRetryError prLink machineOf baseMembers branchFields dropFields buildBaseCard renderBaseProblem retryBase canEditStub stubDirty stubField renderStubEditor renderStub openStub
- lead-status 231 (lead waiting or gone, helper strip): waitEl renderDead clock waitingLine accountNames loadAccountNames renderWait leadStep workingLabel helpersEl helpersToggle helpersSummary helpersList HELPERS_KEY helpers helpersSig helpersFetching helpersSeq helpersOpen LAUNCH_STEP ACCOUNT_STEP helperElapsed helperSummary helperHref helpersEligible dropHelpers renderHelpers syncHelpers pollHelpers
- chat 418 (drawing chat rows): seenCutoffKey seenCutoff fallbackTimeline fallbackGallery pinnedIds placeIds CARD_KINDS cardHasTerminal cardSig reconcile humanDetails itemSigs humanParts itemSig chatRenderSeq renderChat selectingInChat
- voice-replies 93: voiceDrawnKeys voiceHighWater processVoiceEntries timelineEntryTimes newestEntryTime timeForEntry speakVoiceCandidate voiceAnchor submitVoiceMessage threadPageOpen
- private-entry 370: privateSecretSending privateSecretCopied privateSecretForms dismissedExposedWarnings privateEntryStorageRev privateEntryExpiryTick privateEntryExpiryTimer privateSecretPress copyPrivateSecretCode formatPrivateExpiry privateSecretData currentPrivateSecretCard isEligiblePrivateRequest readPrivateEntry privateEntryCardSig prunePrivateSecretForms syncDeferredPrivateSecretCards schedulePrivateEntryExpiry openPrivateSecretForm closePrivateSecretForm savePrivateSecretForm removePrivateSecretForm openPrivateEntry buildPrivateEntryPanel
- card-actions 275 (pressing and answering cards): cardErrors pressing copied declining commandAsk commandSending commandRefreshSeq commandRefreshTokens clearCoveredCommandRefreshes refreshCommandCards answerFocus answerDrafts answerCaret sudoPress commandPress askToRun press dismissCard pickedLabel answeredTag ownWords head seal
- cards 207 (picks the drawing function; pictures, files, small cards): LESSON_ROLE_PLURAL formCache spotButton groupNames groupNamesRead keyName renderCard
- cards-plan 263: OFFER_CHOICES choices ideaOpen deferredOpen followUpOpen scopeKey usableFollowUpScope REUSE_NOTE followUpConsequence followUpReuseNote followUpDisclosure approvalAnswers deferredLabel savedLists savedListTitle savedListWords choosable savedListActions pinnedCard
- cards-progress 156: roundFolds progressOpen chatProgressOpen gapProgressOpen chatGapProgressOpen pinnedGapDetails chatGapDetails progressWords roundName nextRoundWords
- cards-finish 288: nextAsk threadLinkRow prNumber prLabel mergedRepos prRows
- cards-requests 311: only the functions in section 5
- pins 147 (pinned strip, package data): PINNED_KINDS packageSummaries packageSummariesLoaded packageSummariesLoading packageStages PINS_KEY pinsFolded openMerged pinLabel renderPinned relatedPackageIds pickRelatedStages refreshPackageInfo
- gallery 388 (gallery row, comparison groups): gallerySelection galleryDefault gallerySet galleryMember gallerySignature galleryShortcut selectGallery renderGallery historyDate updateGalleryHistorySummary populateGallery updateGallery comparisonFile comparisonStatus renderComparison
- mockups 330 (versions, groups, replies, approvals): groupPicks LABELLED_SETS setLabel changedOf memberOf versionAt versionName sourceVersion screenRows screenLabels chip buildGroup replyEyebrow replyScope replyByline renderMockupReply approvalLabel approvalStatus approvalClosed renderApprovalGroup
- mockup-overlay 422 (Mockups popup): overlay overlayVersions overlaySet overlayVersion overlayDefault draftScreens heldCard popupGone popupResolve popupClick popupOpenerKey filesEntry openMockups stepScreen closeMockups popupDeps paintTool updateOverlay
- refresh 368 (fetching and drawing the page, and the agent permission prompt): POLL_MS render refreshLocalDisplays rememberSeen chatEtags pollInFlight poll fetchChat reviewing deciding reviewKey reviewHelper reviewingLead clearReview refreshReview tick

**Existing hidden names.** Some functions already have a parameter or local with the same name as a page-wide value (`attachedRow` takes its own `pending`, 3565). These stay unrenamed, and the file may import the page-wide value too. It is allowed only when the same local in the same function already hid that name in the old file and every use still means the same thing as before. The split must not create a new case.

**Owners:** each file above owns the values listed for it. Callers import them. No other new rule or saved state.

### S3. Values changed from outside their owner

89 falls to **22 values, 46 writes**. A setter is exactly `export function setX(value) { return x = value; }`, because callers use the returned value (359); `x++` becomes `setX(x + 1)`.

| Setter (owner) | Callers |
|---|---|
| setData (thread-data) | installView, acceptArchive, fetchChat |
| setCompactView, setCompactBehind (chat-view) | fetchChat |
| setCompactLatest (chat-view) | acceptArchive, fetchChat x2 |
| setNavigationToken (chat-view) | focusChatTarget, startChatFocus, fetchChat x2, startJumps |
| setNoticeOpening (chat-view) | render, fetchChat |
| setInitialHash (navigation) | fetchChat |
| setGallerySelection (gallery) | focusChatTarget x4 |
| setPending (messages) | renderChat, fetchChat |
| setStartError (messages) | renderDead |
| setIsPersonalAssistant, setDecisionId (layout) | render |
| setArchiveAsk (archive) | setMenuOpen, renderHead x2 |
| setExportAsk (archive) | setMenuOpen, renderHead x3 |
| setArchiveFocusHead (archive), setFollowsLoadedThread (follows) | renderHead |
| writeMenuOpen (head-menu); `setMenuOpen` already exists | acceptArchive |
| setHeadDirty (head-menu) | renderHead x2, render |
| setHandoffState, setHandoffKey (head) | fetchChat x3 each |
| setAttachments (composer) | applyPlSnapshot |
| setAnswerFocus (card-actions) | drawMerged |

Six more disappeared by moving one whole statement of `render` (6819-6823) into `stub.js` as `endStaleStubEdit(t)`. Objects, maps and page elements are still changed in place by other files (`sigs`, `cardErrors`, `pressing`, `copy`). Modules do not prevent that; the router should say so.

### S4. Load rules and start order

1. A file's top level only declares functions and initialises values, in the old source order within that file (`tools` before `PROVIDER_LABEL`, for example).
2. While loading, a file may read another file's value or call its function only if that file is `page.js`, which imports nothing. It is therefore always ready first, whatever the loop order. The script must refuse anything else.
3. Everything with an effect is in an exported start function, called once from `thread.js`.

**Every load-time read across files (all to `page`):** `id` for DRAFT_KEY, PAUSED_DRAFT_KEY, DRAFT_FILES_KEY, ARCHIVE_REQUEST_KEY, HELPERS_KEY; `$` for stubEl, baseEl, waitEl, olderButton, the five search elements, fileInput, chips, attachmentError, decisionJump, latestJump, the four helper elements; `shellEl` for colSideEl; `el` for followWrap, followBtn, followList, scheduleWrap, copyEl; `button` for filesToggle.

**Two values assigned in a start function**
- `WCSchedules.create` (1521) adds document and window listeners (`project-schedule.js:490-509`), so it cannot run at load. `schedules` becomes `let`, assigned in `startFollows`.
- `isPersonalAssistant` (966) depends on the storage read at 962; assigned in `startColumns`.

All initialisers now run before all effects. By reading, none depends on an earlier effect: they look up fixed page elements, `searchTools` was already read before its element moves, and `archiveRequest` reads a key nothing has written yet.

**Calls, in order (old lines):** startDelegationBar follows 28-32; startSearch navigation 108-116; startOlderButton chat-view 304; startChatFocus navigation 419-443; startDrafts drafts 907-937; startPins pins 956; startColumns layout 962-1003; startFilesToggle files 1135-1137; startHeadMenu head-menu 1433-1448; startFollows follows 1515-1722; startCopy files 1983-2187; startFilesPanel files 2370-2373; startOverlayKeys mockup-overlay 2384-2400; startFilesKeys files 2401-2407; startTakeBackNote messages 3649; startPrivateEntry private-entry 4113-4120; startStickyHeights layout 6527-6531; startSelection chat 6654; startNoticeMarks layout 6739-6741; startReview refresh 7009-7018; startComposer composer 7238-7371; startVoice voice-replies 7373-7379; startJumps layout 7417-7527; startHelpers lead-status 7536-7628; startPolling refresh 7658-7660.

### S5. `renderCard`

It keeps its opening lines, `switch`, `default: return null` and common tail; 48 own lines. Each case calls one function, then `break`. Functions take `(card, box, ...)` plus only what they read, and return nothing. A `break` that left the switch becomes `return`. No case writes a shared local, so nothing is passed back.

| Function | Old lines | Extra inputs | Own lines |
|---|---|---|---|
| **cards-progress:** drawRound | 5475-5498 | | 23 |
| drawNextRound | 5499-5516 | off, inPinned | 17 |
| drawProgress | 5704-5785 | inPinned | 68 |
| **cards-plan:** drawOffer | 5517-5531 | off | 14 |
| drawPoints (idea, deferred) | 5532-5567 | inPinned | 29 |
| drawQuestion | 5568-5612 | off, inPinned | 44 |
| drawApproval | 5651-5703 | off | 43 |
| **cards-requests:** drawReach, drawPermit | 5613-5631, 5632-5650 | off | 18, 18 |
| drawSudo, drawCommand | 6100-6151, 6152-6216 | | 51, 64 |
| drawPrivateSecret | 6217-6363 | | 135 (warning) |
| **cards-finish:** drawNeeds | 5786-5832 | | 46 |
| drawMerged, drawCheck | 5833-5898, 5966-6009 | off | 54, 15 |
| drawPackageDone, drawDone, drawPostVerify | 5899-5904, 5905-5948, 5949-5965 | | 5, 43, 16 |
| **cards:** drawArtifact (artifact, diagram) | 6010-6038 | owner, popupFor | 27 |
| drawImage, drawFile, drawStub, drawLesson | 6039-6079, 6080-6088, 6089-6099, 6364-6380 | | 22, 8, 10, 16 |

Early exits: one each in next_round, question, progress, image; three in private_secret. The tail (answered tag, error text, command error placement, frozen disabling) stays in `renderCard`. `renderHead` moves whole at 202 own lines; the size check accepts it as moved.

### S6. Complete list of intended differences

1. The wrapper function and `'use strict'` go (modules are strict); indentation drops two spaces.
2. `import`/`export` lines and a one-line job comment per file.
3. 22 setters; 46 writes use them.
4. 25 start functions; all initialisers run before the first.
5. `schedules` and `isPersonalAssistant` are declared empty and assigned at their old place.
6. `renderCard` becomes a dispatcher plus 23 functions; leaving `break`s become `return`.
7. `endStaleStubEdit(t)` holds one statement of `render`.
8. Declarations sharing a statement are separated if their files differ.
9. `thread.html` tags; script addresses in error stacks.
10. `nav.js` waits for the page's own scripts before loading missing helpers for the assistant popup (D12).

Bugs noticed while moving code go in this plan's Log and are reported; they are not fixed.

### S7. Delivery and proof

One pull request. Two scripts in `docs/plans/split-thread-page/`, marked as used once: `split.js` with `manifest.js`, and `compare.js`, whose author must not see `split.js`, `manifest.js` or their output's construction. The split is generated; generated files are never edited by hand. If main changes `thread.js`, take main's version whole, rerun `split.js` (it stops on an unassigned name or a moved anchor), then rerun everything in S10.

`manifest.js` also marks every changing value (the S8 definition). The list starts from the map's inventory in `docs/maps/thread-page-state.md` and includes values changed through another name, such as `formCache`, which `WCDiagram.draw` fills. `split.js` also writes a map from each old line to its new file and line, for T4.

`split.js` refuses: a `let` not marked as changing, an unassigned or doubly assigned name, a load-time read of any file but `page`, an effect at a file's top level, a local name that newly hides an imported name or setter, and a write to a name owned elsewhere that has no setter.

`compare.js --base <commit>` checks:

1. Every old name exists once, with the same syntax tree after undoing setters.
2. Start bodies, joined in the real call order of `thread.js`, equal the old effect statements.
3. Every import resolves to a real export of the owner; no renames; no old name used without an import; no local hides an imported name or setter, except the existing cases described in S2, each of which it works out from the old source and prints.
4. Each setter has exactly the S3 body, in its owner. First-value lines keep their old order within each file.
5. `renderCard` joined back equals the old one, including argument order.
6. Load rules 1-2.
7. `thread.html` lists every file in the folder exactly once, after `thread.js`.
8. Anything not in section 6 fails, including comments.

It must fail for each of these made on purpose: two start calls swapped; a start call dropped; an import dropped; an import from the wrong file; a constant or first value changed; a wrong value passed to a setter; a setter assigning another value; a card kind calling another kind's function; a dropped card argument; a lost early return; a second copy of a value; an effect at a file's top level; a missing HTML tag; a changed comment; a new local hiding an imported name; two first-value lines swapped within a file (`tools` and `PROVIDER_LABEL`); a setter that returns nothing.

### S8. What else changes

- `viewer/test/app-packages.spec.js:58`: also match `/pages/thread/`. It expects zero matches, so left alone it would pass without checking anything. Prove it by making the page request package summaries on purpose: the test must fail.
- `test-support/test-map.json:27` and the entry with `viewer/pages/{thread.js,thread.css,picture.js}` near `:147`: also match `viewer/pages/thread/**`. Keep both additive. Add no narrow non-additive entry: it would stop the picker from running both whole viewer suites for these files, which it does for `thread.js` today.
- New `viewer/test/thread-modules.test.js` (Node, reads source only): every import names a real export; load rule 2 of S4 holds, counting the callback of any array method as run at once. A new test in `viewer/test/app-popup-loader.spec.js` reads the live page's script elements: every file in the folder has exactly one, after `thread.js` and before `aside.js`. These are the mistakes lint cannot see.
- `viewer/AGENTS.md:191,206,208`: one row per file with its job and **every changing value it owns** (each `let`, and each object, map or set that is changed after creation; page elements are left out), taken from the manifest; the setter table; the load rules; how to add a file (tag, router row); and that shared objects (`sigs`, `cardErrors`, `pressing`, `copy`) can still be changed in place by any file.
- Comments naming moved code: `viewer/app/peers.js:37`, `viewer/pages/mockup-popup.js:4`, `viewer/pages/thread.css:33,80`, `viewer/pages/aside.js:128`, `viewer/pages/settings.js:892`.
- `docs/guide/`: the eight references to `thread.html` move with the lines below the new tags. The 181 references to `thread.js` in 12 pages are remapped by a script that works from where each old line went, not from matching text. It uses the line map from `split.js` and refuses a reference it cannot place. A reference spanning code that now lives in two files (such as `asides-diagrams-mockups.md:73`) becomes one reference per file. Then each is opened.
- No change to `code-checks.js`, `cached-run.js`, `dep-tracer.js`, `server.js`, or the sample paths in `voice.test.js`, `report-filter.test.js`, `test-cache.test.js` and `app-thread-helpers.spec.js`.

### S9. Tasks

| # | Objective | Owns | After |
|---|---|---|---|
| T1 | Split script and manifest; run it; page tags and lint line; the `nav.js` wait (D12) | `docs/plans/split-thread-page/split.js`, `manifest.js`; `viewer/pages/thread.js`, `viewer/pages/thread/**`, `viewer/pages/thread.html`, `eslint.config.js`; `viewer/pages/nav.js`; `viewer/test/app-popup-loader.spec.js` (new) | - |
| T2 | Independent comparison | `docs/plans/split-thread-page/compare.js` | -, parallel with T1 |
| T3 | Module test, picker entries, package-fetch test | `viewer/test/thread-modules.test.js`, `test-support/test-map.json`, `test-support/test/pick-tests.test.js`, `viewer/test/app-packages.spec.js` | T1 |
| T4 | Guide remap, router, comments | `docs/guide/`, `docs/plans/split-thread-page/remap-guide.js`, `viewer/AGENTS.md`, the five comment files in S8 | T1, parallel with T3 |

### S10. Validation

The rows for chat, drafts, cards, popups and phone show which browser specs cover each promise. The whole-suite run in the "Whole change" row meets them; they are not run a second time.

| Item | Check |
|---|---|
| S1-S7 | `node docs/plans/split-thread-page/compare.js --base 5083936be` passes, and fails for every breakage in S7. `split.js` rerun changes nothing |
| S1, S2 | `node test-support/code-checks.js --require-all`. No new file is over 500 lines; the only functions over 200 own lines are ones moved whole. In a scratch copy, a misspelled name, an unused import and a write to an imported name each fail lint |
| S8 module test | `npm --prefix viewer test -- test/thread-modules.test.js`; it fails for a wrong import name and a load-time read of another file, also inside an array method's callback |
| S8 script tags | `npm --prefix viewer run test:browser -- app-popup-loader.spec.js`; the new test fails for a tag that is missing, commented out, doubled or after `aside.js` |
| S8 picker | `node --test test-support/test/pick-tests.test.js`, with a new case: a change only to `viewer/pages/thread/cards.js` picks everything a change only to `viewer/pages/thread.js` picks |
| Chat updates, scrolling | Browser specs `app-chat-stability`, `app-thread-search`, `app-threads` |
| Drafts, sending | `app-drafts`, `app-message-start`, `app-send-now`, `app-take-back`, `app-project-lead` |
| Cards | `app-ui`, `app-merged`, `app-command-card`, `app-sudo`, `app-needs`, `app-permit`, `app-reach`, `app-check-card`, `app-post-verify`, `app-private-secret-card`, `app-packages` |
| Popups | `app-mockups`, `app-mockup-views`, `app-mockup-split`, `app-mockup-board`, `app-mockup-opening`, `app-picture-zoom`, `app-asides`, `app-spot-comment` |
| Phone and desktop | The specs above already cover both widths where behaviour differs; run them in every browser the suite assigns them |
| S6 item 10 | The voice shortcut test in `app-voice.spec.js` passes 60 of 60 on the split; a new test, `app-popup-loader.spec.js`, holds back a page script and shows `nav.js` loads no second copy, and it fails with the `nav.js` change undone |
| Whole change | `node test-support/pick-tests.js --base <comparison commit>` on the committed split, then every command it prints |
| S8 router and guide | Every file has one router row, every router path exists, the manifest's changing values are checked against the source by scope analysis and by the map's list of values changed through another name, and the rows together name every changing value in the manifest exactly once, under its owner; `remap-guide.js` rerun changes nothing; each guide reference opens on the code it describes, including both halves of the old `4692-4699` reference in `asides-diagrams-mockups.md:73` |

## Deferred

| # | Item | Why it can wait | Source | Notes for the follow-up |
|---|------|-----------------|--------|-------------------------|
| 1 | Show a message with a reload button when part of a thread page fails to download | The page already goes blank today if its script fails; a reload fixes it | planning | 31 files instead of 1 make it slightly likelier. The shell stays empty with the message box disabled. `viewer/pages/browser-errors.js` loads first and could own it |

## Accepted Risks

| Risk | Why accepted | Round |
|------|--------------|-------|
| An app update that lands while a thread page is loading can mix old and new files; a reload fixes it | Rare path: needs an update inside a sub-second window. The page's other 30 or so scripts already have this risk | planning |
| `split.js` and `compare.js` accept a side effect hidden inside a first value | Rare path: main would have to change `thread.js` before this merges and also put an effect inside a first value; the scripts are not used after that. If main does change `thread.js`, the first values in that diff are read by hand | verification-1 |
| The module test misses a load-time read of another file inside an array callback when the method name is in brackets (`[0]["findIndex"](...)`) or the read is a callback's default parameter | Rare path: needs a new load-time read of another file and also one of two spellings nobody uses in this code; such a read usually breaks the page visibly in any browser test | verification-2 |

## Check Once Built

| # | What to check | Round |
|---|---------------|-------|
| C1 | Repeat the load timing: 30-card thread, 390x844, Chromium throttled to 60 ms and 10 Mbit/s, new context per load, base and split interleaved, 15 loads each after one warm-up. The split's median time to the first chat row is within 100 ms of the base. If not, tell the lead before finishing | planning |
| C2 | Safari's engine: install Playwright's WebKit into a temp folder (`PLAYWRIGHT_BROWSERS_PATH`), open a thread at phone size on an isolated server, and see chat, a card, the draft surviving a reload and the Mockups popup, with no page error. If WebKit cannot be installed or started here, say so; it then becomes a step for Collin on an iPhone | planning |
| C3 | An isolated server at the base commit with a thread page open; the checkout moves to the split and the server restarts. The open page keeps updating, and a reload loads the split with no page error | planning |

## Review Rounds

### Round 1 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `e0280258e`. **Outcome:** unclean

**Changed since Round 0:** n/a (initial whole-Spec review)

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | major | Router names owners for only the 22 values with setters | upheld | S8, S10: each router row names every value it owns |
| intent | minor | Three file jobs do not match their contents | upheld | S2 jobs; `startDelegationBar` moves to `follows` |
| intent | minor | Browser specs listed twice in S10 | upheld | S10 intro line |
| mechanics | blocking | S7 bans locals that already hide a page-wide name | upheld | S2 "Existing hidden names", S7 |
| mechanics | minor | Order of first values within a file unchecked | upheld | S4 rule 1, S7 |
| mechanics | minor | Setter return value unchecked | upheld | S3, S7 |
| mechanics | minor | Guide remap: ambiguous lines and references across two files | upheld | S8 |

### Round 2 — 2026-12-29

**Lanes:** claude / opus (intent); gpt / gpt-6.2-sol (mechanics); cross-family: yes.

**Input:** `b7ad08381`. **Outcome:** clean

**Changed since Round 1** (`git diff e0280258e b7ad08381 -- docs/plans/split-thread-page/PLAN.md`):
- S2: jobs for `waiting-bubbles` and `refresh`; rule for locals that already hide a page-wide name
- S3, S4, S7: exact setter body and return value; first values keep their order within a file; two more deliberate breakages
- S4: `startDelegationBar` moves from `layout` to `follows`, same place in the order
- S8, S10: router rows name every changing value each file owns; guide remap by source location; browser spec rows are met by the whole-suite run

| Lane | Reported | Finding | Lead verdict | Resolution |
|------|----------|---------|--------------|------------|
| intent | minor | Nobody marks changing values in the manifest | upheld | S7 |
| intent | minor | S10 intro points at the wrong row | upheld | S10 |
| intent | minor | Line 370 does not use a returned value | upheld | S3 |
| mechanics | minor | Manifest and router could both miss a value changed through another name | upheld | S7, S10 |
| mechanics | minor | No task produces the line map the guide remap needs | upheld | S7, S8, S10 |

## Implementation Tasks

| # | Objective | Ownership boundary | Lane | Session id | Validation | Status |
|---|-----------|--------------------|------|-----------|------------|--------|
| T1 | tricky: Split the thread page into focused files with a repeatable script | `docs/plans/split-thread-page/split.js`, `manifest.js`; `viewer/pages/thread.js`, `viewer/pages/thread/**`, `viewer/pages/thread.html`; `eslint.config.js`; `viewer/pages/nav.js`; `viewer/test/app-popup-loader.spec.js` (new) | standard (sonnet, effort high) | wc-8876012e51f6-worker-7 | S10 rows S1-S7 (rerun) and S1, S2; S6 item 10; ten browser specs | done |
| T2 | tricky: Write the independent proof that code only moved | `docs/plans/split-thread-page/compare.js` | standard (sonnet, effort high) | wc-8876012e51f6-worker-6 | passes on its own full-size sample and catches 12 breakages there | done |
| T3 | Module test, picker entries and package-fetch test | `viewer/test/thread-modules.test.js`, `test-support/test-map.json`, `test-support/test/pick-tests.test.js`, `viewer/test/app-packages.spec.js` | standard (gpt-6.1-terra) | wc-8876012e51f6-worker-9 | S10 rows S8 module test, S8 picker | done |
| T4 | Point the guide, router and comments at the new files | `docs/guide/`, `docs/plans/split-thread-page/remap-guide.js`, `viewer/AGENTS.md`, the five comment files in S8 | standard (gpt-6.1-terra, effort high) | wc-8876012e51f6-worker-12 | S10 row S8 router and guide | done |
| T5 | Write and prove the scripts for Check Once Built C1, C2 and C3 | `docs/plans/split-thread-page/checks/**` | standard (gpt-6.1-terra) | wc-8876012e51f6-worker-8 | each passes on the old code; the sub-lead runs them on the split | done |
| T6 | Make every S7 breakage on the real split and require the comparison to catch it | `docs/plans/split-thread-page/breakages.js` | standard (gpt-6.1-terra) | wc-8876012e51f6-worker-11 | all S7 breakages caught on the merged split | done |
| T7 | Point the guide's thread.html references at the moved lines (G1) | `docs/guide/`, `docs/plans/split-thread-page/remap-guide.js` | standard (gpt-6.1-terra) | wc-8876012e51f6-worker-13 | all eight open on the same text as at the base | done |
| T8 | Check the script tags on the live page and follow every array callback (G2, G3) | `viewer/test/thread-modules.test.js`, `viewer/test/app-popup-loader.spec.js` | standard (gpt-6.1-terra) | wc-8876012e51f6-worker-14 | S10 rows S8 module test, S8 script tags | done |

## Log

- 2026-12-29: design trial adopted from the planning assignment (result f85bff5e). Its suggested layout, setters, start order and measurements are in the Spec; the Safari check and the download-failure item were added by the lead.
- 2026-12-29: checked other threads after creating this plan. "Mockups side by side" is done and merged; no other live thread changes the thread page. PR 437 is the only open pull request; the package's earlier plans record that Collin will not merge it.
- 2026-12-29: second look at other threads before review: no other live thread changes the thread page.
- 2026-12-29: round 2 clean; its five minor findings are fixed. Plan ready for approval.
- 2026-12-29: Ready check passed: the app and machine service answer, claude and codex are installed, Codex preflight passed. Main has nothing newer than this branch's base.
- 2026-12-29: Build started. T1, T2 and T5 run first; T3 and T4 follow T1. The exact form of the new files (exports, start functions, setters, card functions, comments) is fixed in the same words in the T1 and T2 briefs, so neither author needs the other's file.
- 2026-12-29 — Choice: decomposition: T2 also owns `breakages.js`, which makes every S7 breakage on the real split and can be rerun; T5 is added for the C1 to C3 scripts.
- 2026-12-29: The first T2 worker sent a partial result with no commit and no blocker. The brief was rewritten with a smaller method and five committed steps, and restarted fresh with effort raised one level, medium to high. The deliberate breakages became T6, which runs after T1 and T2 merge and works on the real split; this replaces the earlier choice to give them to T2.
- 2026-12-29: The first T1 worker finished the manifest (456d2bf50) but not the generator, and named no outside blocker. The brief now gives a step-by-step method for the generator, and a fresh worker starts from the finished manifest with effort raised one level, medium to high.
- 2026-12-29: The second T2 worker (gpt-6.1-terra, effort high, rewritten brief) sent a result with nothing committed and no blocker. Asked the lead whether the next attempt may use another provider instead of one more effort step.
- 2026-12-29: Provider change, agreed by the lead: the third T2 attempt runs on Claude Standard (sonnet, effort high), because two GPT Standard attempts stopped without the work and more effort did not help. T1 does the same if its second attempt stops early. If a Claude attempt also stops, the lead is asked first. With both providers building, verification uses one verifier on each.
- 2026-12-29: The second T1 worker (gpt-6.1-terra, effort high) corrected the manifest (523653a29) and stopped with an unfinished, uncommitted generator. As the lead agreed, the third attempt runs on Claude Standard (sonnet, effort high) from that manifest.
- 2026-12-29 — Choice: T2, `compare.js`: line breaks between tokens inside a statement must match too, since a moved line break can change what code does.
- 2026-12-29 — Choice: T2, `compare.js`: functions may sit anywhere in their file; only `const` and `let` statements must keep their old order.
- 2026-12-29 — Choice: T2, `compare.js`: a `renderCard` case may keep braces around its call and `break`.
- 2026-12-29 — Choice: T2, `compare.js`: a setter must be written on one line.
- 2026-12-29 — Choice: T2, `compare.js`: at load time it follows direct calls, functions called where they are written, array-method callbacks and `new Promise`; a function only passed on, such as a click handler, counts as not run.
- 2026-12-29 — Choice: T2, `compare.js`: whitespace between the new tags in `thread.html` is free; the rest of the page must be identical.
- 2026-12-29 — Choice: T2, `compare.js`: for a declaration cut across files, a leading comment belongs to the first piece and a trailing one to the last (none exists today).
- 2026-12-29 — Choice: T2, `compare.js`: the job comment must be a `//` first line; its wording is not judged.
- 2026-12-29 — Choice: T2, `compare.js`: no comment may sit between `export` and its declaration; indentation inside a block comment is ignored.
- 2026-12-29 — Choice: T2, `compare.js`: in a statement that already differs, a new hiding local is found by counting locals of that name.
- 2026-12-29 — T2 accepted (band: self): the sub-lead read `compare.js` whole and ran it on the unsplit tree, where it fails clearly. The worker's run passes on its own full-size sample and catches 21 breakages; the sample was not committed, so the sub-lead did not rerun those. The proof that counts, on the real split, follows T1, and T6 repeats the breakages there. No T2 author saw `split.js` or `manifest.js`.
- 2026-12-29: The first T5 worker finished C1 and C3 and reported C2 blocked: the brief asked for no console errors, but the unchanged page already gets a 404 from `/project-lead-schedules` and `/try` in this setup, and the browser prints each one. Decided: C2 allows only the browser's own message for those two routes, and everything else still fails. A fresh worker makes that change from the finished files at the same effort, because the fault was in the brief.
- 2026-12-29: C2: Playwright's WebKit downloads into a temp folder but does not start on this machine; 21 system libraries are missing. The Chromium run proves the script, and the lead turns the Safari check into a step for Collin.
- 2026-12-29: The T1 worker committed the generated split (50323054c) and is validating it.
- 2026-12-29 — Choice: T5, `checks/common.js`: one shared fixture helper, with the test machine's own version constant for the isolated server.
- 2026-12-29 — Choice: T5, C1: measures the first keyed chat element with a mutation observer, and prints the warm-up loads too.
- 2026-12-29 — Choice: T5, C2: seeds two mockup cards and a gallery in the existing test fixture shape, and moves the popup with touch pointer events.
- 2026-12-29 — Choice: T5, C2: matches the browser's failed-resource message by wording ("failed to load resource" or "load failed"), location and recorded 404, and counts any other answer of 400 or higher as a failure.
- 2026-12-29 — Choice: T5, C3: sends the later message through the real messages route, and requires every script address in the new page to be requested after the reload.
- 2026-12-29 — T5 accepted (band: scout; the scripts sit under `docs/plans/`, which the size count leaves out, so the sub-lead read them whole). The sub-lead reran C1 (3 loads), C2 in Chromium and C3 on the old page: all pass.
- 2026-12-29: `compare.js` run early on the T1 worker's commit 50323054c passes with no difference.
- 2026-12-29: The T1 worker found that the split widens a race in `nav.js` (D12). The lead added `nav.js` and one browser spec to T1; the sub-lead confirmed it to the worker.
- 2026-12-29: The new test for D12 goes in its own file, `viewer/test/app-popup-loader.spec.js`, because `app-voice.spec.js` is over the size limit and may not grow.
- 2026-12-29 — Choice: T1, `manifest.js`: marks `draftScreens` as changing, because `mockup-views.js` fills it.
- 2026-12-29 — Choice: T1, `manifest.js`: names are space-separated strings; job comments are capitalised.
- 2026-12-29 — Choice: T1, `thread.js`: its job comment is "Thread page: loads every feature file, then starts the features in order".
- 2026-12-29 — Choice: T1, `split.js`: finds each start function by the text of its first effect and its number of effects, not by old line numbers.
- 2026-12-29 — Choice: T1, `split.js`: in each file, start functions follow the declarations, then card functions, then `endStaleStubEdit`; each setter follows the statement that declares its value.
- 2026-12-29 — Choice: T1, `split.js`: `const token = ++navigationToken` becomes `setNavigationToken(navigationToken + 1)`; `x++` is accepted only where its value is unused.
- 2026-12-29 — Choice: T1, `split.js`: imports follow S2 file order, and names in one import follow the old declaration order.
- 2026-12-29 — Choice: T1, `split.js`, line map: a `case` line and the two late values have two entries; the moved `render` statement maps only to `stub.js`.
- 2026-12-29 — Choice: T1, `split.js`: also refuses when the folder holds a file the manifest does not list.
- 2026-12-29 — Choice: T1, `nav.js`: the wait is one shared promise made when the file loads; `load` covers the file being added after `DOMContentLoaded`.
- 2026-12-29 — Choice: T1, `app-popup-loader.spec.js`: holds back `voice.js` itself, because holding a thread module does not reliably show the double load; it counts script elements.
- 2026-12-29 — T1 accepted (band: self): the sub-lead read `split.js`, the entry file, `cards.js`, the page tags, the lint line and the `nav.js` fix. The rerun changes nothing, and `compare.js` passes on the merged branch, which proves the moved bodies the sub-lead did not read line by line. Code checks pass with `--require-all`, with pyflakes from a temp folder because this machine lacks it. The popup loader test passes 10 of 10 and the voice shortcut test 60 of 60. No bugs were noticed in the moved code.
- 2026-12-29 — Choice: T6, `breakages.js`: uses exact texts that must occur once, and parses each changed file.
- 2026-12-29 — Choice: T6, `breakages.js`: looks for the expected reason and the changed file on one line, and prints the first message.
- 2026-12-29 — Choice: T6, `breakages.js`: honours `WHEELCHAIR_LINT_MODULES`, as `compare.js` does.
- 2026-12-29 — Choice: T6, case 24: changes an ordinary string, because the split has no multi-line template literal.
- 2026-12-29 — T6 accepted (band: scout; the script sits under `docs/plans/`, which the size count leaves out, so the sub-lead read it whole): the sub-lead's rerun catches all 24 breakages on the real split.
- 2026-12-29: On the merged split at 281d98c5d: C1 median 1448 ms on the base and 1489 ms on the split, 41 ms more and within the 100 ms limit. C3 passes. The C2 script passes in Chromium.
- 2026-12-29: The first T4 result was sent back (band: bigger-scout). The router, setter table, load rules and comments are right, and no reference lost code. But `remap-guide.js` wrote one range from the first to the last moved line, so six guide lines cover far more code than before, one of them 191 lines instead of 3. A fresh worker starts from the finished files with a rewritten brief and effort raised one level, medium to high.
- 2026-12-29 — Choice: T3, module test: uses ESLint's scope analysis (`eslint-scope`, installed through the pinned `eslint`, not declared by itself in `viewer/package.json`) to tell imported names from local ones, and follows local functions, immediately run functions, synchronous array callbacks and Promise bodies during loading. Calls through object methods or parameters are not followed; `compare.js` covers the load-time reads of this split.
- 2026-12-29 — Choice: T3, module test: every entry in the folder counts as a module file; tags are checked for place between `thread.js` and `aside.js`, not for order among themselves.
- 2026-12-29 — Choice: T3, picker test: seeds the real map's readers and compares map reasons, because the whole-suite fallback would hide a missing match.
- 2026-12-29 — Choice: T3, package-fetch proof: the broken page asks for summaries after the first poll, because the first poll's stack still names the entry file.
- 2026-12-29 — T3 accepted (band: scout): module test 3 of 3 and picker test 32 of 32 rerun by the sub-lead; the scout found nothing missing.
- 2026-12-29 — Choice: T4, `remap-guide.js`: merges the remapped base pages with the current pages three ways, so other guide edits stay and a rerun changes nothing; a conflict stops it.
- 2026-12-29 — Choice: T4, `remap-guide.js`: the three `nav.js` references moved by S6 item 10 are written in the script by hand, not taken from a line map.
- 2026-12-29 — Choice: T4, `remap-guide.js`: reads the split's output to tell whether a gap holds only blank lines.
- 2026-12-29 — Choice: T4, guide: references that were already weak at the base (a lone brace or comment) stay at their moved lines and are listed in the report.
- 2026-12-29 — Choice: T4, viewer router: the `image-popup` row says `nav.js` waits for the page's scripts before it loads missing helpers.
- 2026-12-29 — Choice: T4, second attempt: did not restore the older PLAN.md its brief's restore command named, which was right; the sub-lead's brief was wrong there.
- 2026-12-29 — T4 accepted (band: bigger-scout): second attempt; all 181 old references hold exactly their moved lines; the sub-lead reran the remap twice with no change. Its report mixes output from both attempts in one block; the results were rerun here.
- 2026-12-29: Every suite the picker names passes on f8cd8461c. One viewer server test file failed once while other checks were running, then passed alone three times and in the suite rerun. Verification attempt 1 starts, one verifier on Claude and one on GPT.
- 2026-12-29: Verification attempt 1 on 49d9aa679 failed with four gaps (REMEDIATION-1.md). The lead decided: fix G1, G2 and G3; accept G4 as a rare path.
- 2026-12-29: S8 and S10 amended, as the lead allowed: the viewer declares no HTML parser, so the script tag check moves from the Node test to a browser test that reads the live page. It goes into `app-popup-loader.spec.js`, which already covers how a thread page loads its scripts and has a server to share.
- 2026-12-29 — Choice: T7, `remap-guide.js`: finds the changed place by the one `thread.js` tag, which must sit on the same line in both pages, and also accepts a shorter new tag block.
- 2026-12-29 — Choice: T7, guide: the three `nav.js` references stay as written by hand. They look different from the base only because this branch added lines inside those ranges; the sub-lead opened them and they still cover the same code.
- 2026-12-29 — T7 accepted (band: scout): the sub-lead's own check finds the same text at all eight references as at the base, and two reruns change nothing.
- 2026-12-29 — Choice: T8, `app-popup-loader.spec.js`: compares script addresses without any query string, and does not check the type of the `thread.js` tag itself, since the page does not start if that is wrong.
- 2026-12-29 — Choice: T8, `thread-modules.test.js`: a method counts as an array method by its name alone, whatever object it is called on, so it can only be too strict.
- 2026-12-29 — T8 accepted (band: scout): module test 2 of 2 and the browser spec 10 of 10 (five repeats) rerun by the sub-lead; the worker's report shows every asked breakage failing.
- 2026-12-29: Verification attempt 2 on 7f9bc384e: Claude passes it. GPT reports one gap, the rest of G3, which the lead accepted as a rare path. No gap is left, so the full run starts on that commit.
- 2026-12-29: The full run passes on 7f9bc384e. Build finished; the result goes to the lead.
