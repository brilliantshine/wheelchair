# Thread page state and split inventory

Checked against: `5083936befc89a19a4137e219c7745f2e13da4cb` (origin/main)
Files covered: `viewer/pages/thread.js`; targeted alias and poller checks in `viewer/pages/diagram.js` and `viewer/pages/nav.js`

The script initializes page state and handlers, then starts polling (viewer/pages/thread.js:1-33, 7658-7660). The groups below are **suggestions**, defined by source ranges, not existing files. Line counts include whitespace; a group can be divided further only after extracting the long function within it.

`initialization → listeners → poll → render → user actions / next poll`

## Ordered source groups and declarations

| Group | Lines | Count | Top-level declarations (including functions) |
|---|---:|---:|---|
| G01 | 1–475 | 475 | LESSON_ROLE_PLURAL, tools, PROVIDER_LABEL, splitProviders, API, id, T, POLL_MS, PINNED_KINDS, OFFER_CHOICES, packageSummaries, packageSummariesLoaded, packageSummariesLoading, packageStages, choices, $, errorEl, headEl, stubEl, baseEl, deadEl, pinnedEl, waitEl, delegationBarEl, filesEl, filesPanel, chatEl, queuedNote, msgEl, sendBtn, filesSheet, filesClose, asidePanel, DRAFT_KEY, PAUSED_DRAFT_KEY, readDraft, writeDraft, mergeScrubbedDraft, readPausedDraft, writePausedDraft, nearBottom, sizeMsg, data, gallerySelection, compactView, compactLatest, compactBehind, viewEpoch, navigationToken, olderRequest, timelineVersion, olderError, sourceNotices, sourceNoticeRevealed, sourceNoticeLimit, sourceNoticeRevision, sourceNoticeNext, sourceNoticeRequest, sourceNoticeVersion, olderButton, cutoffOf, searchPanel, searchOpen, searchInput, searchStatus, searchResults, searchGeneration, searchAction, searchSnapshot, invalidateSearch, searchMessage, searchTools, searchJumps, searchForeground, closeSearch, openSearch, runSearch, openSearchHit, projectedNotices, comparisonOf, comparisonCard, compactData, withArchiveFloor, pageView, joinLatest, updateOlderButton, compactPage, installView, supersedeView, loadOlder, chatTarget, localMockupTarget, selectInGroup, focusChatTarget, initialHash, followChatHash, refreshInterval, uploading, guardApi, hasCredential, stripCredentials |
| G02 | 476–955 | 480 | makeDraftWarn, composerBoxEl, composerWarnEl, composerPaused, pausedSafeDraft, pausedLiveDraft, persistPausedState, syncComposerGuard, draftReady, plStore, plUnsub, plSnap, plBaseText, plInitPromise, plFlushPromise, plFlushNeeded, plSignalPromise, plSignalNeeded, plReconcilePromise, plReconcileNeeded, plUploadingId, plFailedIds, composerConflictEl, newEntryId, applyPlSnapshot, closePlDraft, flushPlDraft, onPlSignal, acknowledgePlTakeBack, reconcilePlPending, initLegacyDraft, initDraftForThread, seenCutoffKey, seenCutoff, pending, sigs, stubEditing, stubSaving, stubEditError, stubEditGen, stubBase, stubDraft, stubConflict, stubRecovery, stubFields, baseCard, baseRetrying, baseRetryError, ideaOpen, deferredOpen, nextAsk, roundFolds, progressOpen, chatProgressOpen, gapProgressOpen, chatGapProgressOpen, pinnedGapDetails, chatGapDetails, PINS_KEY, pinsFolded |
| G03 | 956–1432 | 477 | shellEl, clearEdgeReveal, cachedThread, isPersonalAssistant, listCollapsed, applyListCollapsed, applySideCollapsed, archiveAsk, exportAsk, ARCHIVE_REQUEST_KEY, readArchiveRequest, archiveRequest, archiveSending, archiveEpoch, delegationEpoch, archiveFocusHead, groupSaving, groupSeq, groupError, verifySaving, verifySeq, verifyError, menuOpen, stoppingTurn, stopError, headDirty, pointerDownInHead, pressedMenuAction, verifyRefocus, handoffState, handoffKey, mergedArchiveAsk, accountNames, startError, cardErrors, takingBack, restoredTakeBacks, pendingRecoveries, sendingNow, declining, privateSecretSending, privateSecretCopied, privateSecretForms, dismissedExposedWarnings, privateEntryStorageRev, privateEntryExpiryTick, privateEntryExpiryTimer, commandAsk, commandSending, commandRefreshSeq, commandRefreshTokens, clearCoveredCommandRefreshes, refreshCommandCards, formCache, attachments, answerFocus, answerDrafts, answerCaret, el, button, threadLinkRow, filesToggle, SVG, icon, ICON, prose, base, showError, chatPlace, restorePlace, safeUrl, sendAsUser, spotButton, post, put, sync, thread, special, isMulti, projectName, planRoot, TRY_MULTI, EXPORT_MULTI, titleOf, isArtifact, slug, leads, isAgentCardQueueEntry, waitingEntries, frozen, liveLead, heldQueueOpen, leadReachable, canSendNow, cantSendWhy, activeTurn, stopTurn, leadWorking, LEVELS, verificationControl, setVerification, setGroup, leadStep, workingLabel, leadSession, focusHead, groupFocused, setMenuOpen, flushHead |
| G04 | 1433–1722 | 290 | holdingMenuAction, pointerReleased, closeMenuSoon, menuDot, headControl, menuToggle, updateMenuIndicator, ARCHIVE_TITLES, archiveReasons, archiveStatusNode, followUpdateOf, follows, followsLoaded, followsLoading, followsError, followsOpen, followsLoadedThread, followListSig, followStopping, followsSeq, delegationStopping, delegationStopError, followWrap, followBtn, followList, scheduleWrap, schedules, loadFollows, closeFollows, captureFollowFocus, restoreFollowFocus, stopFollowDelegation, renderFollowControls |
| G05 | 1723–2194 | 472 | renderHead, download, handoffAction, renderHandoff, copyEl, wideScreen, copy, plural, canFinish, copyLines, copyNeedsYou, copyShown, mountCopy, renderCopy, drawCopy, copyTake, copyButton, copyErrorText, copyLoad, copyFresh, copySchedule |
| G06 | 2195–2615 | 421 | copyWrite, imageHref, pictureHref, asideTitle, pictureList, slugQuery, docHref, docDownload, REMOVED, humanSize, sentList, sentName, sentUrl, sentImageLink, SAFE_STORED, storedNames, archiveFileState, sentAvailable, previewAvailable, AVAILABLE_NOTE, sentPreview, earlierRounds, filesCount, fillFiles, renderFiles, sheetFocusKey, keepSheetFocus, behindSheet, setPanel, trapTab, archiveBusy, saveArchiveRequest, newConfirmationId, archiveWarnings, archiveWarningsNode, archiveRefused, archiveReceipt, ARCHIVE_NOTE, redrawArchive, doArchive, sendArchive, acceptArchive, reconcileArchiveRequest, moveMergedConfirmToHeader, prLink, machineOf, baseMembers, branchFields, dropFields, buildBaseCard, renderBaseProblem, retryBase, canEditStub, stubDirty, stubField |
| G07 | 2616–3094 | 479 | renderStubEditor, renderStub, openStub, renderDead, fallbackTimeline, fallbackGallery, sinceImport, pinnedIds, placeIds, followUpOpen, scopeKey, usableFollowUpScope, REUSE_NOTE, followUpConsequence, followUpReuseNote, followUpDisclosure, CARD_KINDS, cardHasTerminal, cardSig, reconcile, agentName, pendingText, humanMatchesText, findWaitingIndex, matchedLegacyRows, reconcilePending, humanDetails, itemSigs, humanParts, itemSig, chatRenderSeq, voiceDrawnKeys, voiceHighWater |
| G08 | 3095–3562 | 468 | renderChat, processVoiceEntries, timelineEntryTimes, newestEntryTime, timeForEntry, speakVoiceCandidate, voiceAnchor, buildPendingEntries, archivedQueueEntries, refreshPendingBubbles, splitAttached |
| G09 | 3563–4028 | 466 | attachedRow, humanCount, sendNow, showTakeBackNote, removePending, restoreTakenBack, takeBack, sudoPress, privateSecretPress, copyPrivateSecretCode, formatPrivateExpiry, privateSecretData, currentPrivateSecretCard, isEligiblePrivateRequest, readPrivateEntry, privateEntryCardSig, prunePrivateSecretForms, syncDeferredPrivateSecretCards, schedulePrivateEntryExpiry, openPrivateSecretForm, closePrivateSecretForm, savePrivateSecretForm, removePrivateSecretForm, openPrivateEntry |
| G10 | 4029–4506 | 478 | buildPrivateEntryPanel, commandPress, askToRun, pressing, copied, press, dismissCard, pickedLabel, answeredTag, ownWords, head, seal, prNumber, prLabel, mergedRepos, prRows, groupNames, groupNamesRead, keyName, live, galleryDefault, gallerySet, galleryMember, gallerySignature, galleryShortcut, selectGallery, renderGallery, historyDate, updateGalleryHistorySummary, populateGallery, updateGallery, groupPicks, LABELLED_SETS, setLabel, changedOf, memberOf, versionAt, versionName |
| G11 | 4507–4974 | 468 | sourceVersion, cap, screenRows, screenLabels, chip, buildGroup, comparisonFile, comparisonStatus, renderComparison, replyEyebrow, replyScope, replyByline |
| G12 | 4975–5452 | 478 | renderMockupReply, approvalLabel, approvalStatus, approvalClosed, renderApprovalGroup, overlay, overlayVersions, overlaySet, overlayVersion, overlayDefault, draftScreens, heldCard, popupGone, popupResolve, popupClick, popupOpenerKey, filesEntry, openMockups, stepScreen, closeMockups, popupDeps, paintTool, updateOverlay |
| G13 | 5453–5464 | 12 | approvalAnswers |
| G14 | 5465–6395 | 931 | renderCard |
| G15 | 6396–6873 | 478 | progressWords, roundName, sentence, nextRoundWords, deferredLabel, things, pinnedCard, savedLists, openMerged, savedListTitle, savedListWords, choosable, savedListActions, pinLabel, renderPinned, composerEl, syncStickyHeights, stopDelegationFromBanner, renderDelegationBar, clock, waitingLine, loadAccountNames, renderWait, selectingInChat, headSignature, noticeOpening, resetCompactNotices, syncCompactNotices, noticeViewportTop, markVisibleNotices, syncComposerControls, syncQueuedNote, refreshLocalDisplays, render |
| G16 | 6874–7261 | 388 | rememberSeen, chatEtags, relatedPackageIds, pickRelatedStages, refreshPackageInfo, pollInFlight, reviewing, deciding, reviewKey, reviewHelper, reviewingLead, clearReview, refreshReview, poll, fetchChat, fileInput, chips, attachmentError, DRAFT_FILES_KEY, saveDraftFiles, loadDraftFiles, renderAttachments, addFiles, enterSends |
| G17 | 7262–7695 | 434 | submitVoiceMessage, threadPageOpen, decisionId, decisionJump, latestJump, isOpenDecision, decisionInChat, cardInView, syncJump, colSideEl, helpersEl, helpersToggle, helpersSummary, helpersList, HELPERS_KEY, helpers, helpersSig, helpersFetching, helpersSeq, helpersOpen, LAUNCH_STEP, ACCOUNT_STEP, helperElapsed, helperSummary, helperHref, helpersEligible, dropHelpers, renderHelpers, syncHelpers, pollHelpers, tick, deliveryRetrying, resumingChat, queuedNoteSig, retryDelivery, resumeChat, renderDeliveryNote |

## IIFE binding inventory

Reference analysis uses espree and eslint-scope. A let write is an isWrite reference; a const mutation is a direct assigned, updated or deleted member or one of the specified mutator calls. Let initializer references are included as writes; const initialization is recorded in the initial-value column. Reads include read/write references. Callback references without a named top-level function are called load time; this label does not mean callbacks execute at load time. Groups are where references occur. Suggested owner is the declaration group, not a claim of exclusive writes. Initial values are source expressions. Function declarations are included as function bindings; their executable bodies are represented by their declaration, not duplicated as initial values. All line numbers refer to viewer/pages/thread.js.

| Binding | Declaration | Initial value | Kind | Writers function:line | Reader functions | Groups writing | Groups reading | Suggested owner |
|---|---:|---|---|---|---|---|---|---|
| LESSON_ROLE_PLURAL | 3 | { lead: 'leads', 'sub-lead': 'sub-leads', worker: 'workers', reviewer: 'reviewers', verifier: 'verifiers', mapper: 'mappers', designer: 'designers', researcher: 'researchers' } | const | — | renderCard | — | G14 | G01 |
| tools | 4 | window.WHEELCHAIR_TOOLS \|\| [] | const | — | load time, renderCard | — | G01, G14 | G01 |
| PROVIDER_LABEL | 5 | Object.fromEntries(tools.map((t) => [t.provider, t.label])) | const | — | renderCard, renderHead, waitingLine | — | G05, G14, G15 | G01 |
| splitProviders | 6 | new Set(tools.filter(tool => tool.usage?.splitQuotas).map(tool => tool.provider)) | const | — | waitingLine | — | G15 | G01 |
| API | 7 | '/wheelchair/api' | const | — | load time, loadAccountNames, refreshPackageInfo, renderHead, setGroup | — | G01, G03, G05, G15, G16 | G01 |
| id | 8 | new URLSearchParams(location.search).get('id') \|\| '' | const | — | acceptArchive, copyLines, docHref, fetchChat, fillFiles, helperHref, initDraftForThread, load time, loadFollows, markVisibleNotices, pictureHref, pictureList, popupDeps, prose, relatedPackageIds, rememberSeen, render, renderCard, renderChat, renderComparison, renderFollowControls, renderHead, renderPinned, stopDelegationFromBanner, stopFollowDelegation, syncCompactNotices | — | G01, G02, G03, G04, G05, G06, G08, G11, G12, G14, G15, G16, G17 | G01 |
| T | 9 | API + '/threads/' + encodeURIComponent(id) | const | — | acknowledgePlTakeBack, attachedRow, commandPress, compactPage, copyLoad, copyWrite, dismissCard, docDownload, fetchChat, fillFiles, handoffAction, load time, loadFollows, openStub, pollHelpers, popupDeps, press, privateSecretPress, reconcilePlPending, refreshReview, renderAttachments, renderComparison, renderDead, renderHandoff, renderHead, renderStubEditor, resumeChat, retryBase, retryDelivery, runSearch, sendArchive, sendAsUser, sendNow, sentUrl, setVerification, stopDelegationFromBanner, stopFollowDelegation, stopTurn, sudoPress, takeBack | — | G01, G02, G03, G04, G05, G06, G07, G09, G10, G11, G12, G15, G16, G17 | G01 |
| POLL_MS | 10 | 2000 | const | — | load time | — | G17 | G01 |
| PINNED_KINDS | 11 | ['offer', 'idea', 'next_round', 'deferred', 'approval', 'progress'] | const | — | renderPinned | — | G15 | G01 |
| OFFER_CHOICES | 13 | [ ['take it into planning', 'Take it into planning', 'primary small'], ['keep talking first', 'Keep talking first', 'small'], ] | const | — | choices | — | G01 | G01 |
| packageSummaries | 18 | [] | let | load time:18, refreshPackageInfo:6922 | refreshPackageInfo, renderHead, renderPinned | G01, G16 | G05, G15, G16 | G01 |
| packageSummariesLoaded | 19 | false | let | load time:19, refreshPackageInfo:6923 | headSignature, refreshPackageInfo, renderHead | G01, G16 | G05, G15, G16 | G01 |
| packageSummariesLoading | 20 | false | let | load time:20, refreshPackageInfo:6915, refreshPackageInfo:6917, refreshPackageInfo:6924, refreshPackageInfo:6929 | refreshPackageInfo | G01, G16 | G16 | G01 |
| packageStages | 21 | {} | let | load time:21, refreshPackageInfo:6941 | refreshPackageInfo, renderPinned | G01, G16 | G15, G16 | G01 |
| choices | 22 | card => card.package ? [['take it on as a package', 'Take it on as a package', 'primary small'], OFFER_CHOICES[1]] : OFFER_CHOICES | const | — | pickedLabel, renderCard | — | G10, G14 | G01 |
| $ | 23 | (x) => document.getElementById(x) | const | — | applyListCollapsed, behindSheet, chatPlace, clearReview, load time, markVisibleNotices, openMockups, pollHelpers, refreshReview, render, renderHandoff, renderHead, setGroup, setMenuOpen, setVerification, showTakeBackNote, syncComposerControls | — | G01, G03, G05, G06, G09, G12, G15, G16, G17 | G01 |
| errorEl | 24 | $('error') | const | renderHead:1799, showError:1169 | renderHead, sendArchive, showError | G03, G05 | G03, G05, G06 | G01 |
| headEl | 24 | $('head') | const | closeMockups:5281, closeMockups:5289, openMockups:5199, renderHead:1738 | chatPlace, closeMockups, focusHead, load time, noticeViewportTop, openMockups, renderHead, setVerification, syncStickyHeights | G05, G12 | G01, G03, G04, G05, G12, G15 | G01 |
| stubEl | 24 | $('stub-open') | const | renderStub:2718, renderStub:2720 | render, renderStub, renderStubEditor | G07 | G07, G15 | G01 |
| baseEl | 25 | $('base-problem') | const | renderBaseProblem:2563, renderBaseProblem:2567 | buildBaseCard, renderBaseProblem | G06 | G06 | G01 |
| deadEl | 26 | $('dead') | const | renderDead:2783, renderDead:2785 | chatPlace, load time, noticeViewportTop, renderDead, syncStickyHeights | G07 | G03, G07, G15 | G01 |
| pinnedEl | 26 | $('pinned') | const | renderPinned:6477 | chatPlace, load time, noticeViewportTop, placeIds, renderCard, renderPinned, syncJump, syncStickyHeights | G15 | G03, G07, G14, G15, G17 | G01 |
| waitEl | 26 | $('lead-wait') | const | renderWait:6642, renderWait:6643 | renderWait | G15 | G15 | G01 |
| delegationBarEl | 27 | el('section', 'delegation-bar') | const | load time:28, load time:31, renderDelegationBar:6563, renderDelegationBar:6564 | chatPlace, load time, noticeViewportTop, renderDelegationBar, syncStickyHeights | G01, G15 | G01, G03, G15 | G01 |
| filesEl | 33 | $('files') | const | mountCopy:2058 | filesEntry, mountCopy, openMockups, renderFiles | G05 | G05, G06, G12 | G01 |
| filesPanel | 33 | $('files-panel') | const | — | filesEntry, keepSheetFocus, load time, mountCopy, renderFiles, setPanel | — | G05, G06, G12 | G01 |
| chatEl | 33 | $('chat') | const | renderChat:3105 | chatPlace, chatTarget, closeMockups, decisionInChat, focusChatTarget, markVisibleNotices, moveMergedConfirmToHeader, openMockups, placeIds, populateGallery, reconcile, refreshCommandCards, refreshPendingBubbles, render, renderApprovalGroup, renderCard, renderChat, renderComparison, renderMockupReply, restorePlace, selectingInChat, syncCompactNotices, syncDeferredPrivateSecretCards, updateGallery, voiceAnchor | G08 | G01, G03, G06, G07, G08, G09, G10, G11, G12, G14, G15, G17 | G01 |
| queuedNote | 33 | $('queued-note') | const | renderDeliveryNote:7685, syncQueuedNote:6773 | renderDeliveryNote, syncQueuedNote | G15, G17 | G15, G17 | G01 |
| msgEl | 34 | $('msg') | const | applyPlSnapshot:686, applyPlSnapshot:690, initLegacyDraft:860, initLegacyDraft:864, load time:7367, restoreTakenBack:3660, syncComposerControls:6747, syncComposerControls:6760, syncComposerGuard:590, syncComposerGuard:602, syncComposerGuard:620, syncComposerGuard:632, syncComposerGuard:650, syncComposerGuard:653 | applyPlSnapshot, flushPlDraft, initLegacyDraft, load time, onPlSignal, restoreTakenBack, sizeMsg, syncComposerControls, syncComposerGuard, takeBack | G02, G09, G15, G17 | G01, G02, G09, G15, G16, G17 | G01 |
| sendBtn | 34 | $('send') | const | load time:913, syncComposerControls:6748, syncComposerGuard:591, syncComposerGuard:651, syncComposerGuard:654 | load time, syncComposerControls, syncComposerGuard | G02, G15 | G02, G15 | G01 |
| filesSheet | 35 | $('files-sheet') | const | openMockups:5165, setPanel:2363 | closeMockups, keepSheetFocus, load time, openMockups, searchForeground, setPanel, trapTab | G06, G12 | G01, G06, G12 | G01 |
| filesClose | 35 | $('files-close') | const | — | closeMockups, keepSheetFocus, load time, setPanel | — | G06, G12 | G01 |
| asidePanel | 35 | $('aside-panel') | const | — | openMockups, searchForeground, setPanel | — | G01, G06, G12 | G01 |
| DRAFT_KEY | 36 | id ? 'wc-draft:thread:' + id : '' | const | — | readDraft, writeDraft | — | G01 | G01 |
| PAUSED_DRAFT_KEY | 37 | id ? 'wc-draft-paused:thread:' + id : '' | const | — | readPausedDraft, writePausedDraft | — | G01 | G01 |
| readDraft | 38 | function declaration | function | — | initLegacyDraft, load time | — | G02, G17 | G01 |
| writeDraft | 42 | function declaration | function | — | initLegacyDraft, load time, persistPausedState, restoreTakenBack, syncComposerGuard | — | G02, G09, G17 | G01 |
| mergeScrubbedDraft | 48 | function declaration | function | — | initLegacyDraft, persistPausedState, syncComposerGuard | — | G02 | G01 |
| readPausedDraft | 51 | function declaration | function | — | initLegacyDraft | — | G02 | G01 |
| writePausedDraft | 64 | function declaration | function | — | initLegacyDraft, persistPausedState, syncComposerGuard | — | G02 | G01 |
| nearBottom | 74 | () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 80 | const | — | chatPlace, sizeMsg | — | G01, G03 | G01 |
| sizeMsg | 76 | function declaration | function | — | applyPlSnapshot, initLegacyDraft, load time, render, restoreTakenBack, syncComposerGuard | — | G02, G09, G15, G17 | G01 |
| data | 88 | null | let | acceptArchive:2488, fetchChat:7110, installView:259, load time:88 | acceptArchive, addFiles, approvalLabel, approvalStatus, archiveWarnings, cardSig, copyFresh, currentPrivateSecretCard, doArchive, earlierRounds, fetchChat, filesCount, fillFiles, focusChatTarget, followChatHash, followUpdateOf, galleryMember, headSignature, heldCard, helpersEligible, humanCount, initDraftForThread, isEligiblePrivateRequest, live, load time, localMockupTarget, markVisibleNotices, memberOf, mergedRepos, moveMergedConfirmToHeader, openMerged, openMockups, overlayDefault, overlaySet, overlayVersions, paintTool, pictureList, pinnedCard, pinnedIds, pollHelpers, populateGallery, popupDeps, popupGone, press, reconcileArchiveRequest, reconcilePending, redrawArchive, refreshCommandCards, refreshLocalDisplays, refreshPackageInfo, refreshPendingBubbles, rememberSeen, render, renderAttachments, renderCard, renderChat, renderCopy, renderDead, renderDelegationBar, renderHandoff, renderHead, renderMockupReply, renderPinned, replyEyebrow, replyScope, reviewingLead, savedLists, schedulePrivateEntryExpiry, sentList, showError, slug, sourceVersion, stopDelegationFromBanner, syncComposerGuard, syncQueuedNote, takeBack, thread, updateGallery, updateGalleryHistorySummary, updateOlderButton, updateOverlay, versionAt | G01, G06, G16 | G01, G02, G03, G04, G05, G06, G07, G08, G09, G10, G11, G12, G14, G15, G16, G17 | G01 |
| gallerySelection | 89 | null | let | focusChatTarget:351, focusChatTarget:352, focusChatTarget:353, focusChatTarget:384, gallerySet:4371, load time:89, selectGallery:4386 | galleryMember, gallerySet, populateGallery, renderGallery | G01, G10 | G10 | G01 |
| compactView | 91 | null | let | fetchChat:7102, installView:257, load time:91 | fetchChat, focusChatTarget, installView, load time, loadOlder, openSearchHit, renderChat, runSearch, syncCompactNotices, updateOlderButton | G01, G16 | G01, G08, G15, G16, G17 | G01 |
| compactLatest | 91 | null | let | acceptArchive:2488, fetchChat:7076, fetchChat:7102, load time:91 | acceptArchive, focusChatTarget, installView, load time, openSearchHit, syncCompactNotices, updateOlderButton | G01, G06, G16 | G01, G06, G15, G17 | G01 |
| compactBehind | 91 | false | let | fetchChat:7103, installView:258, load time:91 | fetchChat, load time, projectedNotices, syncJump | G01, G16 | G01, G16, G17 | G01 |
| viewEpoch | 91 | 0 | let | load time:91, supersedeView:265 | fetchChat, loadOlder, refreshInterval, supersedeView | G01 | G01, G16 | G01 |
| navigationToken | 91 | 0 | let | fetchChat:7078, fetchChat:7099, focusChatTarget:359, load time:443, load time:7418, load time:91, loadOlder:269 | fetchChat, focusChatTarget, load time, loadOlder | G01, G16, G17 | G01, G16, G17 | G01 |
| olderRequest | 91 | null | let | load time:91, loadOlder:289, loadOlder:302, supersedeView:263 | loadOlder, updateOlderButton | G01 | G01 | G01 |
| timelineVersion | 91 | 0 | let | installView:256, load time:91 | installView, render | G01 | G01, G15 | G01 |
| olderError | 92 | '' | let | load time:92, updateOlderButton:236 | updateOlderButton | G01 | G01 | G01 |
| sourceNotices | 93 | new Map() | let | load time:93, resetCompactNotices:6663 | compactData, projectedNotices, syncCompactNotices | G01, G15 | G01, G15 | G01 |
| sourceNoticeRevealed | 93 | new Set() | let | load time:93, resetCompactNotices:6664 | projectedNotices, syncCompactNotices | G01, G15 | G01, G15 | G01 |
| sourceNoticeLimit | 93 | 50 | let | load time:93, loadOlder:273, loadOlder:278, resetCompactNotices:6665 | loadOlder, projectedNotices | G01, G15 | G01 | G01 |
| sourceNoticeRevision | 93 | null | let | load time:93, resetCompactNotices:6666, syncCompactNotices:6697, syncCompactNotices:6704 | syncCompactNotices | G01, G15 | G15 | G01 |
| sourceNoticeNext | 93 | 'start' | let | load time:93, resetCompactNotices:6667, syncCompactNotices:6690, syncCompactNotices:6695, syncCompactNotices:6702, syncCompactNotices:6703 | syncCompactNotices, updateOlderButton | G01, G15 | G01, G15 | G01 |
| sourceNoticeRequest | 93 | null | let | load time:93, resetCompactNotices:6668, syncCompactNotices:6680, syncCompactNotices:6726 | loadOlder, syncCompactNotices, updateOlderButton | G01, G15 | G01, G15 | G01 |
| sourceNoticeVersion | 93 | 0 | let | load time:93, loadOlder:284, resetCompactNotices:6669, syncCompactNotices:6712 | loadOlder, render, resetCompactNotices, syncCompactNotices | G01, G15 | G01, G15 | G01 |
| olderButton | 94 | $('load-older') | const | updateOlderButton:238, updateOlderButton:239, updateOlderButton:240, updateOlderButton:241 | load time, updateOlderButton | G01 | G01 | G01 |
| cutoffOf | 95 | (out) => JSON.stringify(out.thread.imported \|\| null) | const | — | focusChatTarget, loadOlder, pageView, refreshInterval | — | G01 | G01 |
| searchPanel | 96 | $('thread-search') | const | closeSearch:110, openSearch:111 | closeSearch, load time, openSearch, openSearchHit, runSearch | G01 | G01 | G01 |
| searchOpen | 96 | $('thread-search-open') | const | — | closeSearch, load time, openSearch | — | G01 | G01 |
| searchInput | 96 | $('thread-search-query') | const | — | load time, openSearch, runSearch | — | G01 | G01 |
| searchStatus | 97 | $('thread-search-status') | const | — | searchMessage | — | G01 | G01 |
| searchResults | 97 | $('thread-search-results') | const | — | closeSearch, fetchChat, load time, runSearch | — | G01, G16 | G01 |
| searchGeneration | 98 | 0 | let | invalidateSearch:99, load time:98 | invalidateSearch, openSearchHit, runSearch | G01 | G01 | G01 |
| searchAction | 98 | 0 | let | invalidateSearch:99, load time:98, openSearchHit:144 | invalidateSearch, openSearchHit | G01 | G01 | G01 |
| searchSnapshot | 98 | null | let | invalidateSearch:99, load time:98, runSearch:130 | openSearchHit | G01 | G01 | G01 |
| invalidateSearch | 99 | function declaration | function | — | closeSearch, fetchChat, load time, runSearch | — | G01, G16 | G01 |
| searchMessage | 100 | function declaration | function | — | closeSearch, fetchChat, load time, openSearchHit, runSearch | — | G01, G16 | G01 |
| searchTools | 107 | searchOpen.parentElement | const | — | openSearch | — | G01 | G01 |
| searchJumps | 107 | document.querySelector('.thread-jumps') | const | — | closeSearch, load time | — | G01 | G01 |
| searchForeground | 109 | function declaration | function | — | load time, openSearchHit | — | G01 | G01 |
| closeSearch | 110 | function declaration | function | — | load time | — | G01 | G01 |
| openSearch | 111 | function declaration | function | — | load time, renderHead | — | G01, G05 | G01 |
| runSearch | 117 | function declaration | function | — | load time, searchMessage | — | G01 | G01 |
| openSearchHit | 143 | function declaration | function | — | runSearch | — | G01 | G01 |
| projectedNotices | 164 | function declaration | function | — | compactData, syncCompactNotices | — | G01, G15 | G01 |
| comparisonOf | 176 | (row) => row.comparison \|\| row.item?.comparison | const | — | compactData, comparisonCard, fallbackTimeline, renderChat | — | G01, G07, G08 | G01 |
| comparisonCard | 177 | (row) => ({ id: row.key \|\| 'comparison:' + comparisonOf(row).id, kind: 'comparison', comparison: comparisonOf(row), at: row.at \|\| row.item?.at \|\| comparisonOf(row).at, }) | const | — | compactData, fallbackTimeline | — | G01, G07 | G01 |
| compactData | 183 | function declaration | function | — | installView | — | G01 | G01 |
| withArchiveFloor | 218 | function declaration | function | — | acceptArchive, compactData, fetchChat | — | G01, G06, G16 | G01 |
| pageView | 227 | function declaration | function | — | fetchChat, focusChatTarget, load time, loadOlder, refreshInterval | — | G01, G16, G17 | G01 |
| joinLatest | 228 | function declaration | function | — | fetchChat | — | G16 | G01 |
| updateOlderButton | 235 | function declaration | function | — | fetchChat, installView, loadOlder, supersedeView, syncCompactNotices | — | G01, G15, G16 | G01 |
| compactPage | 243 | function declaration | function | — | focusChatTarget, loadOlder, refreshInterval, syncCompactNotices | — | G01, G15 | G01 |
| installView | 250 | function declaration | function | — | fetchChat, focusChatTarget, load time, loadOlder, renderChat, syncCompactNotices | — | G01, G08, G15, G16, G17 | G01 |
| supersedeView | 262 | function declaration | function | — | fetchChat, focusChatTarget, load time | — | G01, G16, G17 | G01 |
| loadOlder | 267 | function declaration | function | — | load time | — | G01 | G01 |
| chatTarget | 305 | function declaration | function | — | focusChatTarget | — | G01 | G01 |
| localMockupTarget | 312 | function declaration | function | — | focusChatTarget | — | G01 | G01 |
| selectInGroup | 320 | function declaration | function | — | focusChatTarget, followChatHash | — | G01 | G01 |
| focusChatTarget | 327 | function declaration | function | — | followChatHash, load time, openSearchHit, replyByline | — | G01, G11, G17 | G01 |
| initialHash | 420 | true | let | fetchChat:7141, load time:420 | fetchChat | G01, G16 | G16 | G01 |
| followChatHash | 421 | function declaration | function | — | fetchChat, load time | — | G01, G16 | G01 |
| refreshInterval | 444 | function declaration | function | — | fetchChat | — | G16 | G01 |
| uploading | 472 | false | let | load time:472, load time:7288, load time:7334, load time:7344, load time:7370 | addFiles, load time, renderAttachments, syncComposerControls, syncComposerGuard | G01, G17 | G02, G15, G16, G17 | G01 |
| guardApi | 473 | function declaration | function | — | hasCredential, stripCredentials | — | G01 | G01 |
| hasCredential | 474 | function declaration | function | — | addFiles, flushPlDraft, humanParts, load time, onPlSignal, ownWords, renderStubEditor, syncComposerGuard | — | G02, G07, G10, G16 | G01 |
| stripCredentials | 475 | function declaration | function | — | initLegacyDraft, ownWords, readPausedDraft, renderStubEditor, syncComposerGuard, writeDraft, writePausedDraft | — | G01, G02, G07, G10 | G01 |
| makeDraftWarn | 476 | function declaration | function | — | ownWords, renderStubEditor, syncComposerGuard | — | G02, G07, G10 | G02 |
| composerBoxEl | 496 | document.querySelector('.composer-box') | const | — | syncComposerGuard | — | G02 | G02 |
| composerWarnEl | 497 | null | let | load time:497, syncComposerGuard:514, syncComposerGuard:516, syncComposerGuard:540, syncComposerGuard:614, syncComposerGuard:644 | syncComposerGuard | G02 | G02 | G02 |
| composerPaused | 498 | false | let | initLegacyDraft:857, load time:498, syncComposerGuard:600, syncComposerGuard:616, syncComposerGuard:628 | syncComposerGuard | G02 | G02 | G02 |
| pausedSafeDraft | 499 | '' | let | initLegacyDraft:858, load time:499, syncComposerGuard:598, syncComposerGuard:617, syncComposerGuard:629 | persistPausedState, syncComposerGuard | G02 | G02 | G02 |
| pausedLiveDraft | 500 | '' | let | initLegacyDraft:859, load time:500, syncComposerGuard:599, syncComposerGuard:607, syncComposerGuard:618, syncComposerGuard:630 | initLegacyDraft, persistPausedState, syncComposerGuard | G02 | G02 | G02 |
| persistPausedState | 501 | function declaration | function | — | initLegacyDraft, syncComposerGuard | — | G02 | G02 |
| syncComposerGuard | 505 | function declaration | function | — | load time, restoreTakenBack, syncComposerControls, syncComposerGuard | — | G02, G09, G15, G17 | G02 |
| draftReady | 658 | false | let | closePlDraft:709, initDraftForThread:889, initLegacyDraft:868, load time:658 | addFiles, fetchChat, initDraftForThread, load time, syncComposerControls, syncComposerGuard | G02 | G02, G15, G16, G17 | G02 |
| plStore | 659 | null | let | closePlDraft:708, initDraftForThread:885, initDraftForThread:895, load time:659 | acknowledgePlTakeBack, addFiles, closePlDraft, flushPlDraft, initDraftForThread, load time, onPlSignal, reconcilePlPending, renderAttachments, syncComposerGuard, takeBack | G02 | G02, G09, G16, G17 | G02 |
| plUnsub | 660 | null | let | closePlDraft:707, initDraftForThread:886, initDraftForThread:894, load time:660 | closePlDraft, initDraftForThread | G02 | G02 | G02 |
| plSnap | 661 | null | let | applyPlSnapshot:684, load time:661 | addFiles, applyPlSnapshot, flushPlDraft, onPlSignal, reconcilePlPending, syncComposerGuard, takeBack | G02 | G02, G09, G16 | G02 |
| plBaseText | 662 | '' | let | applyPlSnapshot:687, applyPlSnapshot:691, applyPlSnapshot:695, applyPlSnapshot:698, load time:662 | applyPlSnapshot, flushPlDraft, load time, onPlSignal | G02 | G02 | G02 |
| plInitPromise | 663 | null | let | closePlDraft:710, initDraftForThread:901, initDraftForThread:904, load time:663 | closePlDraft, initDraftForThread | G02 | G02 | G02 |
| plFlushPromise | 664 | null | let | closePlDraft:712, flushPlDraft:740, flushPlDraft:743, load time:664 | flushPlDraft, onPlSignal | G02 | G02 | G02 |
| plFlushNeeded | 665 | false | let | applyPlSnapshot:688, applyPlSnapshot:692, closePlDraft:711, flushPlDraft:721, flushPlDraft:728, load time:665 | flushPlDraft | G02 | G02 | G02 |
| plSignalPromise | 666 | null | let | closePlDraft:714, load time:666, onPlSignal:774, onPlSignal:777 | onPlSignal, reconcilePlPending | G02 | G02 | G02 |
| plSignalNeeded | 667 | false | let | closePlDraft:713, load time:667, onPlSignal:750, onPlSignal:757 | onPlSignal | G02 | G02 | G02 |
| plReconcilePromise | 668 | null | let | closePlDraft:716, load time:668, reconcilePlPending:847, reconcilePlPending:850 | onPlSignal, reconcilePlPending | G02 | G02 | G02 |
| plReconcileNeeded | 669 | false | let | closePlDraft:715, load time:669, onPlSignal:768, reconcilePlPending:798, reconcilePlPending:805 | reconcilePlPending | G02 | G02 | G02 |
| plUploadingId | 670 | null | let | load time:670, load time:7288, load time:7293, load time:7317, load time:7334 | renderAttachments | G02, G17 | G16 | G02 |
| plFailedIds | 671 | new Set() | const | load time:7288, load time:7313, load time:7321, renderAttachments:7186 | load time, renderAttachments | G16, G17 | G16, G17 | G02 |
| composerConflictEl | 672 | null | let | load time:672, syncComposerGuard:544, syncComposerGuard:584 | syncComposerGuard | G02 | G02 | G02 |
| newEntryId | 673 | function declaration | function | — | addFiles, reconcilePlPending, takeBack | — | G02, G09, G16 | G02 |
| applyPlSnapshot | 678 | function declaration | function | — | acknowledgePlTakeBack, addFiles, flushPlDraft, initDraftForThread, load time, onPlSignal, reconcilePlPending, renderAttachments, syncComposerGuard, takeBack | — | G02, G09, G16, G17 | G02 |
| closePlDraft | 705 | function declaration | function | — | load time | — | G02 | G02 |
| flushPlDraft | 718 | function declaration | function | — | load time, onPlSignal | — | G02, G17 | G02 |
| onPlSignal | 746 | function declaration | function | — | initDraftForThread, load time | — | G02 | G02 |
| acknowledgePlTakeBack | 780 | function declaration | function | — | reconcilePlPending, takeBack | — | G02, G09 | G02 |
| reconcilePlPending | 795 | function declaration | function | — | fetchChat, initDraftForThread, load time | — | G02, G16 | G02 |
| initLegacyDraft | 853 | function declaration | function | — | initDraftForThread | — | G02 | G02 |
| initDraftForThread | 872 | function declaration | function | — | fetchChat, load time | — | G02, G16 | G02 |
| seenCutoffKey | 939 | uninitialized | let | renderChat:3106 | renderChat | G08 | G08 | G02 |
| seenCutoff | 940 | uninitialized | let | renderChat:3106 | renderChat | G08 | G08 | G02 |
| pending | 941 | [] | let | fetchChat:7126, load time:941, reconcilePending:3015, reconcilePending:3063, renderChat:3104 | buildPendingEntries, fetchChat, reconcilePending, removePending, render, sendAsUser, sendNow, syncQueuedNote | G02, G07, G08, G16 | G03, G07, G08, G09, G15, G16 | G02 |
| sigs | 942 | {} | let | load time:942 | askToRun, closePrivateSecretForm, copyPrivateSecretCode, dismissCard, flushHead, load time, loadAccountNames, loadOlder, moveMergedConfirmToHeader, openPrivateEntry, openPrivateSecretForm, openSearchHit, openStub, popupDeps, press, privateSecretPress, reconcilePlPending, redrawArchive, refreshPackageInfo, removePrivateSecretForm, render, renderCard, renderChat, renderHead, renderPinned, renderStubEditor, retryBase, savePrivateSecretForm, schedulePrivateEntryExpiry, sendAsUser, sendNow, setMenuOpen, spotButton, sudoPress, sync, takeBack | G02 | G01, G02, G03, G05, G06, G07, G08, G09, G10, G12, G14, G15, G16, G17 | G02 |
| stubEditing | 943 | false | let | load time:943, render:6822, renderStub:2754, renderStubEditor:2671, renderStubEditor:2690, renderStubEditor:2702 | render, renderStub | G02, G07, G15 | G07, G15 | G02 |
| stubSaving | 943 | false | let | load time:943, render:6822, renderStubEditor:2682, renderStubEditor:2690, renderStubEditor:2693 | renderStubEditor | G02, G07, G15 | G07 | G02 |
| stubEditError | 943 | '' | let | load time:943, render:6822, renderStub:2754, renderStubEditor:2671, renderStubEditor:2681, renderStubEditor:2690, renderStubEditor:2700, renderStubEditor:2706 | renderStubEditor | G02, G07, G15 | G07 | G02 |
| stubEditGen | 943 | 0 | let | load time:943, render:6820, renderStub:2754, renderStubEditor:2668, renderStubEditor:2671 | render, renderStub, renderStubEditor | G02, G07, G15 | G07, G15 | G02 |
| stubBase | 944 | null | let | load time:944, renderStub:2755, renderStubEditor:2671, renderStubEditor:2690, renderStubEditor:2699 | renderStub, renderStubEditor, stubDirty | G02, G07 | G06, G07 | G02 |
| stubDraft | 944 | null | let | load time:944, renderStub:2757, renderStubEditor:2671, renderStubEditor:2690 | render, renderStubEditor, stubDirty | G02, G07 | G06, G07, G15 | G02 |
| stubConflict | 944 | null | let | load time:944, render:6822, renderStub:2754, renderStubEditor:2671, renderStubEditor:2690, renderStubEditor:2698, renderStubEditor:2702 | renderStubEditor | G02, G07, G15 | G07 | G02 |
| stubRecovery | 944 | null | let | load time:944, render:6821, renderStub:2754, renderStubEditor:2668, renderStubEditor:2690, renderStubEditor:2703 | render, renderStub, renderStubEditor | G02, G07, G15 | G07, G15 | G02 |
| stubFields | 945 | [] | let | load time:945, renderStub:2717, renderStubEditor:2631 | renderStub | G02, G07 | G07 | G02 |
| baseCard | 946 | null | let | load time:946, renderBaseProblem:2567, renderBaseProblem:2568 | renderBaseProblem, retryBase | G02, G06 | G06 | G02 |
| baseRetrying | 946 | false | let | load time:946, retryBase:2594, retryBase:2602 | render, renderBaseProblem, renderDead, retryBase | G02, G06 | G06, G07, G15 | G02 |
| baseRetryError | 946 | '' | let | load time:946, renderBaseProblem:2567, retryBase:2594, retryBase:2600 | renderBaseProblem | G02, G06 | G06 | G02 |
| ideaOpen | 947 | false | let | load time:947, renderCard:5560 | cardSig, render, renderCard | G02, G14 | G07, G14, G15 | G02 |
| deferredOpen | 948 | false | let | load time:948, renderCard:5559 | cardSig, render, renderCard | G02, G14 | G07, G14, G15 | G02 |
| nextAsk | 949 | {} | const | renderCard:5863, renderCard:5864 | cardSig, renderCard | G14 | G07, G14 | G02 |
| roundFolds | 950 | {} | const | fillFiles:2304, renderCard:5481, renderCard:5887 | fillFiles, renderCard | G06, G14 | G06, G14 | G02 |
| progressOpen | 951 | false | let | load time:951, renderCard:5731 | render, renderCard | G02, G14 | G14, G15 | G02 |
| chatProgressOpen | 951 | {} | let | load time:951 | cardSig, render, renderCard | G02 | G07, G14, G15 | G02 |
| gapProgressOpen | 951 | false | let | load time:951, renderCard:5730 | render, renderCard | G02, G14 | G14, G15 | G02 |
| chatGapProgressOpen | 951 | {} | let | load time:951 | cardSig, render, renderCard | G02 | G07, G14, G15 | G02 |
| pinnedGapDetails | 951 | {} | let | load time:951 | render, renderCard | G02 | G14, G15 | G02 |
| chatGapDetails | 951 | {} | let | load time:951 | cardSig, render, renderCard | G02 | G07, G14, G15 | G02 |
| PINS_KEY | 954 | 'wheelchair.pinsFolded' | const | — | load time, renderPinned | — | G03, G15 | G02 |
| pinsFolded | 955 | false | let | load time:955, load time:956, renderPinned:6500 | render, renderPinned | G02, G03, G15 | G15 | G02 |
| shellEl | 959 | document.querySelector('.shell') | const | — | applyListCollapsed, behindSheet, load time, openMockups | — | G03, G06, G12, G17 | G03 |
| clearEdgeReveal | 960 | () => window.WCEdgeTabs.clearReveal() | const | — | load time | — | G03 | G03 |
| cachedThread | 961 | null | let | load time:961, load time:964 | load time | G03 | G03 | G03 |
| isPersonalAssistant | 966 | Boolean(cachedThread && cachedThread.assistant) | let | load time:966, render:6806 | load time, render | G03, G15 | G03, G15 | G03 |
| listCollapsed | 968 | false | let | load time:968, load time:969, load time:979 | load time, render | G03 | G03, G15 | G03 |
| applyListCollapsed | 970 | (shut) => { const btn = $('list-collapse'); shellEl.classList.toggle('list-collapsed', shut); btn.setAttribute('aria-expanded', String(!shut)); btn.title = (shut ? 'Show ' : 'Hide ') + 'the thread list'; btn.setAttribute('aria-label', btn.title); } | const | — | load time, render | — | G03, G15 | G03 |
| applySideCollapsed | 986 | () => {} | let | load time:986, load time:994 | openMockups | G03 | G12 | G03 |
| archiveAsk | 1004 | false | let | acceptArchive:2487, load time:1004, moveMergedConfirmToHeader:2511, renderHead:1896, renderHead:1902, sendArchive:2456, setMenuOpen:1422 | headSignature, renderHead, setMenuOpen | G03, G05, G06 | G03, G05, G15 | G03 |
| exportAsk | 1005 | false | let | acceptArchive:2487, load time:1005, renderHead:1872, renderHead:1875, renderHead:1877, sendArchive:2456, setMenuOpen:1422 | headSignature, renderHead, setMenuOpen | G03, G05, G06 | G03, G05, G15 | G03 |
| ARCHIVE_REQUEST_KEY | 1008 | 'wheelchair.archiveConfirm:' + id | const | — | readArchiveRequest, saveArchiveRequest | — | G03, G06 | G03 |
| readArchiveRequest | 1009 | () => { try { const v = JSON.parse(sessionStorage.getItem(ARCHIVE_REQUEST_KEY) \|\| 'null'); return v && typeof v.confirmation_id === 'string' ? v : null; } catch (e) { return null; } } | const | — | load time | — | G03 | G03 |
| archiveRequest | 1012 | readArchiveRequest() | let | load time:1012, saveArchiveRequest:2412 | archiveBusy, doArchive, fetchChat, reconcileArchiveRequest | G03, G06 | G06, G16 | G03 |
| archiveSending | 1013 | false | let | load time:1013, sendArchive:2456, sendArchive:2472 | archiveBusy, archiveStatusNode, doArchive, reconcileArchiveRequest, renderHead, sendArchive | G03, G06 | G04, G05, G06 | G03 |
| archiveEpoch | 1014 | 0 | let | acceptArchive:2478, load time:1014 | acceptArchive, fetchChat | G03, G06 | G06, G16 | G03 |
| delegationEpoch | 1015 | 0 | let | load time:1015, stopDelegationFromBanner:6546 | fetchChat, stopDelegationFromBanner | G03, G15 | G15, G16 | G03 |
| archiveFocusHead | 1016 | false | let | load time:1016, moveMergedConfirmToHeader:2509, renderHead:1924 | renderHead | G03, G05, G06 | G05 | G03 |
| groupSaving | 1017 | false | let | load time:1017, setGroup:1381, setGroup:1389 | fetchChat, headSignature, renderHead | G03 | G05, G15, G16 | G03 |
| groupSeq | 1018 | 0 | let | load time:1018, setGroup:1381, setGroup:1389 | fetchChat, setGroup | G03 | G03, G16 | G03 |
| groupError | 1019 | '' | let | load time:1019, setGroup:1381, setGroup:1388 | headSignature, renderHead | G03 | G05, G15 | G03 |
| verifySaving | 1020 | false | let | load time:1020, setVerification:1344, setVerification:1366 | fetchChat, headSignature, render, verificationControl | G03 | G03, G15, G16 | G03 |
| verifySeq | 1021 | 0 | let | load time:1021, setVerification:1344, setVerification:1366 | fetchChat, setVerification | G03 | G03, G16 | G03 |
| verifyError | 1022 | '' | let | load time:1022, setVerification:1344, setVerification:1364 | headSignature, renderHead | G03 | G05, G15 | G03 |
| menuOpen | 1023 | false | let | acceptArchive:2487, load time:1023, setMenuOpen:1418 | load time, menuToggle, renderHead, searchForeground, setMenuOpen, setVerification | G03, G06 | G01, G03, G04, G05, G06 | G03 |
| stoppingTurn | 1024 | '' | let | load time:1024, stopTurn:1312, stopTurn:1316 | headSignature, renderHead, stopTurn | G03 | G03, G05, G15 | G03 |
| stopError | 1025 | null | let | load time:1025, stopTurn:1312, stopTurn:1314 | headSignature, renderHead | G03 | G05, G15 | G03 |
| headDirty | 1026 | false | let | load time:1026, render:6815, renderHead:1731, renderHead:1872, setGroup:1390, setMenuOpen:1423, setVerification:1367 | flushHead | G03, G05, G15 | G03 | G03 |
| pointerDownInHead | 1027 | false | let | load time:1027, load time:1434, pointerReleased:1440 | flushHead, holdingMenuAction, pointerReleased, render, renderHead, verificationControl | G03, G04 | G03, G04, G05, G15 | G03 |
| pressedMenuAction | 1028 | false | let | load time:1028, load time:1435 | holdingMenuAction | G03, G04 | G04 | G03 |
| verifyRefocus | 1029 | false | let | load time:1029, setVerification:1343, setVerification:1372 | setVerification | G03 | G03 | G03 |
| handoffState | 1030 | null | let | fetchChat:7135, fetchChat:7136, load time:1030 | renderHandoff | G03, G16 | G05 | G03 |
| handoffKey | 1031 | null | let | fetchChat:7135, fetchChat:7136, handoffAction:1944, load time:1031 | fetchChat | G03, G05, G16 | G16 | G03 |
| mergedArchiveAsk | 1032 | {} | const | moveMergedConfirmToHeader:2510, renderCard:5855, renderCard:5872, sendArchive:2457 | cardSig, moveMergedConfirmToHeader, renderCard, sendArchive | G06, G14 | G06, G07, G14 | G03 |
| accountNames | 1033 | null | let | load time:1033, loadAccountNames:6635, loadAccountNames:6637 | refreshLocalDisplays, render, waitingLine | G03, G15 | G15 | G03 |
| startError | 1034 | '' | let | load time:1034, renderDead:2775, sendAsUser:1225 | render, renderDead | G03, G07 | G07, G15 | G03 |
| cardErrors | 1035 | {} | const | askToRun:4149, commandPress:4126, commandPress:4135, copyPrivateSecretCode:3792, copyPrivateSecretCode:3799, dismissCard:4201, dismissCard:4203, fetchChat:7128, fetchChat:7132, press:4162, press:4167, press:4168, press:4184, press:4188, privateSecretPress:3772, privateSecretPress:3780, sudoPress:3754, sudoPress:3763 | askToRun, cardSig, commandPress, copyPrivateSecretCode, dismissCard, fetchChat, press, privateSecretPress, render, renderCard, renderChat, sudoPress | G09, G10, G16 | G07, G08, G09, G10, G14, G15, G16 | G03 |
| takingBack | 1036 | {} | const | takeBack:3677, takeBack:3706, takeBack:3724, takeBack:3735 | buildPendingEntries, fetchChat, reconcilePlPending, render, takeBack | G09 | G02, G08, G09, G15, G16 | G03 |
| restoredTakeBacks | 1037 | new Set() | const | restoreTakenBack:3656 | restoreTakenBack, takeBack | G09 | G09 | G03 |
| pendingRecoveries | 1038 | new Map() | const | fetchChat:7120, fetchChat:7123, takeBack:3723, takeBack:3730, takeBack:3733 | fetchChat, takeBack | G09, G16 | G09, G16 | G03 |
| sendingNow | 1039 | {} | const | sendNow:3611, sendNow:3635 | buildPendingEntries, render, sendNow | G09 | G08, G09, G15 | G03 |
| declining | 1040 | {} | const | sudoPress:3753, sudoPress:3759, sudoPress:3762 | cardSig, render, renderCard, sudoPress | G09 | G07, G09, G14, G15 | G03 |
| privateSecretSending | 1041 | {} | const | privateSecretPress:3770, privateSecretPress:3776, privateSecretPress:3779 | cardSig, isEligiblePrivateRequest, privateSecretPress, renderCard | G09 | G07, G09, G14 | G03 |
| privateSecretCopied | 1042 | {} | const | copyPrivateSecretCode:3791, copyPrivateSecretCode:3795 | cardSig, copyPrivateSecretCode, renderCard, renderChat | G09 | G07, G08, G09, G14 | G03 |
| privateSecretForms | 1043 | {} | const | closePrivateSecretForm:3943, openPrivateEntry:4007, openPrivateEntry:4013, openPrivateSecretForm:3917, openPrivateSecretForm:3923, openPrivateSecretForm:3929, privateSecretPress:3771, prunePrivateSecretForms:3861, removePrivateSecretForm:3980, removePrivateSecretForm:3986, removePrivateSecretForm:3998, savePrivateSecretForm:3952, savePrivateSecretForm:3958, savePrivateSecretForm:3970 | buildPrivateEntryPanel, closePrivateSecretForm, openPrivateEntry, openPrivateSecretForm, privateEntryCardSig, privateSecretPress, prunePrivateSecretForms, removePrivateSecretForm, render, savePrivateSecretForm | G09 | G09, G10, G15 | G03 |
| dismissedExposedWarnings | 1044 | {} | const | renderChat:3272 | compactData, renderChat | G08 | G01, G08 | G03 |
| privateEntryStorageRev | 1045 | 0 | let | load time:1045, load time:4117, openPrivateEntry:4023, removePrivateSecretForm:3999, savePrivateSecretForm:3971 | load time, openPrivateEntry, privateEntryCardSig, removePrivateSecretForm, render, savePrivateSecretForm | G03, G09, G10 | G09, G10, G15 | G03 |
| privateEntryExpiryTick | 1046 | 0 | let | load time:1046, schedulePrivateEntryExpiry:3906 | render, schedulePrivateEntryExpiry | G03, G09 | G09, G15 | G03 |
| privateEntryExpiryTimer | 1047 | null | let | load time:1047, schedulePrivateEntryExpiry:3892, schedulePrivateEntryExpiry:3904, schedulePrivateEntryExpiry:3905 | schedulePrivateEntryExpiry | G03, G09 | G09 | G03 |
| commandAsk | 1048 | {} | const | askToRun:4149, commandPress:4126 | askToRun, cardSig, commandPress, render, renderCard | G10 | G07, G10, G14, G15 | G03 |
| commandSending | 1049 | {} | const | clearCoveredCommandRefreshes:1056, commandPress:4124, commandPress:4139, commandPress:4142 | cardSig, clearCoveredCommandRefreshes, commandPress, render, renderCard | G03, G10 | G03, G07, G10, G14, G15 | G03 |
| commandRefreshSeq | 1050 | 0 | let | commandPress:4143, load time:1050 | commandPress, fetchChat | G03, G10 | G10, G16 | G03 |
| commandRefreshTokens | 1051 | {} | const | clearCoveredCommandRefreshes:1057, commandPress:4125, commandPress:4140, commandPress:4143 | clearCoveredCommandRefreshes, commandPress | G03, G10 | G03, G10 | G03 |
| clearCoveredCommandRefreshes | 1052 | function declaration | function | — | fetchChat | — | G16 | G03 |
| refreshCommandCards | 1063 | function declaration | function | — | commandPress, fetchChat | — | G10, G16 | G03 |
| formCache | 1099 | new Map() | const | — | renderCard | — | G14 | G03 |
| attachments | 1100 | [] | let | applyPlSnapshot:700, load time:1100, load time:7367, loadDraftFiles:7159 | addFiles, load time, renderAttachments, restoreTakenBack, saveDraftFiles | G02, G03, G16, G17 | G09, G16, G17 | G03 |
| answerFocus | 1101 | null | let | load time:1101, ownWords:4290, ownWords:4291, renderCard:5864 | ownWords | G03, G10, G14 | G10 | G03 |
| answerDrafts | 1102 | {} | const | ownWords:4260, ownWords:4272, ownWords:4286 | ownWords | G10 | G10 | G03 |
| answerCaret | 1103 | {} | const | ownWords:4292 | ownWords | G10 | G10 | G03 |
| el | 1105 | function declaration | function | — | answeredTag, archiveReasons, archiveStatusNode, archiveWarningsNode, archivedQueueEntries, attachedRow, branchFields, buildBaseCard, buildGroup, buildPendingEntries, buildPrivateEntryPanel, button, chip, copyLines, download, drawCopy, fillFiles, followUpDisclosure, head, load time, makeDraftWarn, menuDot, openMockups, ownWords, paintTool, plural, populateGallery, prLink, prRows, prose, renderAttachments, renderCard, renderChat, renderComparison, renderDead, renderDelegationBar, renderDeliveryNote, renderFollowControls, renderGallery, renderHandoff, renderHead, renderHelpers, renderMockupReply, renderPinned, renderStub, renderStubEditor, renderWait, replyByline, savedListActions, seal, stubField, syncComposerGuard, threadLinkRow, updateOverlay, verificationControl | — | G01, G02, G03, G04, G05, G06, G07, G08, G09, G10, G11, G12, G14, G15, G16, G17 | G03 |
| button | 1111 | function declaration | function | — | approvalAnswers, buildBaseCard, buildGroup, buildPendingEntries, buildPrivateEntryPanel, copyButton, drawCopy, galleryShortcut, load time, makeDraftWarn, menuToggle, openMockups, ownWords, populateGallery, renderAttachments, renderCard, renderChat, renderComparison, renderDead, renderDeliveryNote, renderGallery, renderHandoff, renderHead, renderMockupReply, renderPinned, renderStub, renderStubEditor, replyByline, savedListActions, syncComposerGuard, threadLinkRow, updateOverlay | — | G02, G03, G04, G05, G06, G07, G08, G10, G11, G12, G13, G14, G15, G16, G17 | G03 |
| threadLinkRow | 1121 | function declaration | function | — | renderCard | — | G14 | G03 |
| filesToggle | 1134 | button('Files', 'btn small') | const | load time:1135, mountCopy:2062, mountCopy:2063, mountCopy:2068 | load time, mountCopy, openMockups, renderHead, setPanel | G03, G05 | G03, G05, G06, G12 | G03 |
| SVG | 1138 | 'http://www.w3.org/2000/svg' | const | — | icon | — | G03 | G03 |
| icon | 1140 | function declaration | function | — | answeredTag, approvalAnswers, renderCard, renderHead, renderPinned, seal | — | G05, G10, G13, G14, G15 | G03 |
| ICON | 1152 | { check: 'M5 12.5l4.5 4.5L19 7.5', pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6z\|M12 13v7', pr: 'M6 3v12\|M18 9v12\|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z\|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z\|M15 6h-3a3 3 0 0 0-3 3', } | const | — | answeredTag, approvalAnswers, renderCard, renderHead, renderPinned, seal | — | G05, G10, G13, G14, G15 | G03 |
| prose | 1158 | function declaration | function | — | renderCard | — | G14 | G03 |
| base | 1163 | function declaration | function | — | projectName | — | G03 | G03 |
| showError | 1166 | function declaration | function | — | acceptArchive, fetchChat, focusChatTarget, handoffAction, load time, openStub, renderDead, renderHandoff, renderHead, resumeChat, retryDelivery, sendArchive, sendNow | — | G01, G05, G06, G07, G09, G16, G17 | G03 |
| chatPlace | 1176 | function declaration | function | — | dropHelpers, fetchChat, loadOlder, openMockups, refreshCommandCards, refreshLocalDisplays, refreshPendingBubbles, render, renderHelpers, showError | — | G01, G03, G08, G12, G15, G16, G17 | G03 |
| restorePlace | 1193 | function declaration | function | — | closeMockups, dropHelpers, loadOlder, refreshCommandCards, refreshLocalDisplays, refreshPendingBubbles, render, renderHelpers, showError | — | G01, G03, G08, G12, G15, G17 | G03 |
| safeUrl | 1203 | function declaration | function | — | prRows, renderCard | — | G10, G14 | G03 |
| sendAsUser | 1207 | function declaration | function | — | load time, popupDeps, spotButton | — | G03, G12, G17 | G03 |
| spotButton | 1231 | function declaration | function | — | renderCard, renderComparison | — | G11, G14 | G03 |
| post | 1245 | function declaration | function | — | acknowledgePlTakeBack, commandPress, dismissCard, handoffAction, load time, openStub, press, privateSecretPress, reconcilePlPending, renderDead, renderHead, resumeChat, retryBase, retryDelivery, sendArchive, sendAsUser, sendNow, stopTurn, sudoPress, takeBack | — | G02, G03, G05, G06, G07, G09, G10, G16, G17 | G03 |
| put | 1255 | function declaration | function | — | renderStubEditor | — | G07 | G03 |
| sync | 1262 | function declaration | function | — | refreshLocalDisplays, render | — | G15 | G03 |
| thread | 1271 | function declaration | function | — | addFiles, archiveFileState, archiveWarnings, archivedQueueEntries, buildPendingEntries, canSendNow, cantSendWhy, cardHasTerminal, cardSig, choosable, copyFresh, copyShown, deferredLabel, doArchive, drawCopy, fetchChat, fillFiles, findWaitingIndex, frozen, handoffAction, headSignature, heldQueueOpen, humanCount, humanMatchesText, humanParts, initDraftForThread, isEligiblePrivateRequest, keyName, leadReachable, leads, load time, loadDraftFiles, markVisibleNotices, mergedRepos, mountCopy, moveMergedConfirmToHeader, openMerged, openStub, pictureList, pollHelpers, popupDeps, prRows, reconcileArchiveRequest, reconcilePending, refreshLocalDisplays, refreshReview, rememberSeen, render, renderAttachments, renderBaseProblem, renderCard, renderChat, renderComparison, renderDead, renderHandoff, renderHead, renderPinned, renderStub, renderStubEditor, renderWait, restoreTakenBack, retryBase, reviewingLead, savedListActions, savedListTitle, schedulePrivateEntryExpiry, setGroup, setVerification, sinceImport, slug, syncComposerControls, syncComposerGuard, syncQueuedNote, takeBack, threadLinkRow, waitingLine | — | G02, G03, G05, G06, G07, G08, G09, G10, G11, G12, G14, G15, G16, G17 | G03 |
| special | 1273 | function declaration | function | — | archiveStatusNode, drawCopy, loadDraftFiles, menuToggle, mountCopy, moveMergedConfirmToHeader, render, renderHead, restoreTakenBack | — | G04, G05, G06, G09, G15, G16 | G03 |
| isMulti | 1275 | (t) => !!(t.multi_repo && t.multi_repo.repos && t.multi_repo.repos.length >= 2) | const | — | baseMembers, copyFresh, copyShown, drawCopy, keyName, projectName, render, renderHead | — | G03, G05, G06, G10, G15 | G03 |
| projectName | 1276 | (t) => (isMulti(t) ? t.multi_repo.name : base(t.project)) | const | — | drawCopy, renderHead, titleOf | — | G03, G05 | G03 |
| planRoot | 1278 | (t) => t.primary_worktree \|\| t.worktree | const | — | cardSig, popupDeps, render, renderCard, renderComparison | — | G07, G11, G12, G14, G15 | G03 |
| TRY_MULTI | 1279 | 'Try is not supported for multi-repo threads yet' | const | — | drawCopy | — | G05 | G03 |
| EXPORT_MULTI | 1280 | 'Handoff is not supported for multi-repo threads yet' | const | — | renderHead | — | G05 | G03 |
| titleOf | 1281 | function declaration | function | — | render, renderHead | — | G05, G15 | G03 |
| isArtifact | 1282 | (c) => c.kind === 'artifact' \|\| c.kind === 'diagram' | const | — | cardSig, heldCard, memberOf, pictureList, render, renderCard, slug | — | G03, G06, G07, G10, G12, G14, G15 | G03 |
| slug | 1283 | function declaration | function | — | cardSig, headSignature, render, renderHead, titleOf | — | G03, G05, G07, G15 | G03 |
| leads | 1289 | function declaration | function | — | activeTurn, leadSession, leadWorking, liveLead, render, renderDead, renderHead, renderWait, reviewingLead, syncComposerControls, waitingEntries, waitingLine | — | G03, G05, G07, G15, G16 | G03 |
| isAgentCardQueueEntry | 1290 | function declaration | function | — | waitingEntries | — | G03 | G03 |
| waitingEntries | 1293 | function declaration | function | — | buildPendingEntries, fetchChat, reconcilePending | — | G07, G08, G16 | G03 |
| frozen | 1298 | function declaration | function | — | canEditStub, canSendNow, cantSendWhy, cardSig, isEligiblePrivateRequest, moveMergedConfirmToHeader, render, renderBaseProblem, renderCard, renderChat, renderDead, renderHead, savedListActions, schedulePrivateEntryExpiry, verificationControl | — | G03, G05, G06, G07, G08, G09, G14, G15 | G03 |
| liveLead | 1299 | function declaration | function | — | cantSendWhy, leadReachable, renderDead, renderDeliveryNote | — | G03, G07, G17 | G03 |
| heldQueueOpen | 1302 | () => Boolean(thread().restart_can_queue \|\| thread().first_start_waiting) | const | — | leadReachable | — | G03 | G03 |
| leadReachable | 1303 | () => liveLead() \|\| !!thread().project_lead \|\| heldQueueOpen() \|\| !!thread().base_problem | const | — | canSendNow, cantSendWhy | — | G03 | G03 |
| canSendNow | 1304 | function declaration | function | — | headSignature, popupDeps, renderHead, spotButton, syncComposerControls, syncComposerGuard | — | G02, G03, G05, G12, G15 | G03 |
| cantSendWhy | 1305 | function declaration | function | — | popupDeps, spotButton | — | G03, G12 | G03 |
| activeTurn | 1310 | function declaration | function | — | headSignature, renderHead | — | G05, G15 | G03 |
| stopTurn | 1311 | function declaration | function | — | renderHead | — | G05 | G03 |
| leadWorking | 1319 | function declaration | function | — | render | — | G15 | G03 |
| LEVELS | 1322 | { full: 'Full', quick: 'Quick', skip: 'Skip' } | const | — | updateMenuIndicator, verificationControl | — | G03, G04 | G03 |
| verificationControl | 1324 | function declaration | function | — | renderHead | — | G05 | G03 |
| setVerification | 1342 | function declaration | function | — | verificationControl | — | G03 | G03 |
| setGroup | 1377 | function declaration | function | — | renderHead | — | G05 | G03 |
| leadStep | 1398 | null | let | load time:1398, pollHelpers:7633, pollHelpers:7641 | workingLabel | G03, G17 | G03 | G03 |
| workingLabel | 1399 | function declaration | function | — | pollHelpers, render | — | G15, G17 | G03 |
| leadSession | 1405 | function declaration | function | — | buildPendingEntries, pollHelpers, render, renderDeliveryNote, renderHead, sendNow, syncQueuedNote, workingLabel | — | G03, G05, G08, G09, G15, G17 | G03 |
| focusHead | 1410 | function declaration | function | — | closeMockups, closeSearch, load time, openMockups, renderHead, setMenuOpen, setPanel, setVerification | — | G01, G03, G05, G06, G12 | G03 |
| groupFocused | 1415 | function declaration | function | — | flushHead, render, renderHead, setGroup, setMenuOpen, setVerification | — | G03, G05, G15 | G03 |
| setMenuOpen | 1416 | function declaration | function | — | closeMenuSoon, load time, menuToggle, moveMergedConfirmToHeader, openSearch, renderHead, sendArchive, setGroup, setPanel, setVerification, stopTurn | — | G01, G03, G04, G05, G06 | G03 |
| flushHead | 1429 | function declaration | function | — | pointerReleased, renderHead, verificationControl | — | G03, G04, G05 | G03 |
| holdingMenuAction | 1438 | function declaration | function | — | render, setGroup, setVerification | — | G03, G15 | G04 |
| pointerReleased | 1440 | () => { if (pointerDownInHead) setTimeout(() => { pointerDownInHead = false; flushHead(); }, 0); } | const | — | load time | — | G04 | G04 |
| closeMenuSoon | 1450 | () => setTimeout(() => setMenuOpen(false), 0) | const | — | renderHead | — | G05 | G04 |
| menuDot | 1451 | function declaration | function | — | mountCopy, updateMenuIndicator | — | G04, G05 | G04 |
| headControl | 1452 | function declaration | function | — | galleryShortcut, menuToggle, renderHead | — | G04, G05, G10 | G04 |
| menuToggle | 1453 | function declaration | function | — | renderHead | — | G05 | G04 |
| updateMenuIndicator | 1461 | function declaration | function | — | menuToggle | — | G04 | G04 |
| ARCHIVE_TITLES | 1471 | { pending: 'Archive cleanup in progress', attention: 'Archive needs attention', complete: 'Archive complete' } | const | — | archiveStatusNode | — | G04 | G04 |
| archiveReasons | 1472 | function declaration | function | — | archiveStatusNode | — | G04 | G04 |
| archiveStatusNode | 1487 | function declaration | function | — | renderHead | — | G05 | G04 |
| followUpdateOf | 1506 | function declaration | function | — | buildPendingEntries, render, renderDead, syncQueuedNote | — | G07, G08, G15 | G04 |
| follows | 1512 | [] | let | load time:1512, loadFollows:1537 | renderFollowControls | G04 | G04 | G04 |
| followsLoaded | 1512 | false | let | load time:1512, loadFollows:1538 | fetchChat, load time, renderFollowControls | G04 | G04, G16 | G04 |
| followsLoading | 1512 | false | let | load time:1512, loadFollows:1529, loadFollows:1545 | loadFollows, renderFollowControls | G04 | G04 | G04 |
| followsError | 1512 | '' | let | load time:1512, loadFollows:1530, loadFollows:1539, loadFollows:1542, stopFollowDelegation:1594, stopFollowDelegation:1608 | renderFollowControls | G04 | G04 | G04 |
| followsOpen | 1512 | false | let | closeFollows:1552, load time:1512, load time:1700 | closeFollows, fetchChat, load time, renderFollowControls, restoreFollowFocus | G04 | G04, G16 | G04 |
| followsLoadedThread | 1512 | null | let | load time:1512, renderHead:1919 | renderHead | G04, G05 | G05 | G04 |
| followListSig | 1512 | '' | let | load time:1512, load time:1701, renderFollowControls:1621, renderFollowControls:1627 | renderFollowControls | G04 | G04 | G04 |
| followStopping | 1512 | {} | let | load time:1512 | renderFollowControls, stopFollowDelegation | G04 | G04 | G04 |
| followsSeq | 1512 | 0 | let | load time:1512, loadFollows:1528 | loadFollows | G04 | G04 | G04 |
| delegationStopping | 1513 | false | let | load time:1513, stopDelegationFromBanner:6535, stopDelegationFromBanner:6548, stopDelegationFromBanner:6553 | render, renderDelegationBar, stopDelegationFromBanner | G04, G15 | G15 | G04 |
| delegationStopError | 1513 | '' | let | load time:1513, renderDelegationBar:6566, stopDelegationFromBanner:6536, stopDelegationFromBanner:6554 | render, renderDelegationBar | G04, G15 | G15 | G04 |
| followWrap | 1514 | el('div', 'follow-wrap') | const | — | captureFollowFocus, load time, renderFollowControls, renderHead, restoreFollowFocus | — | G04, G05 | G04 |
| followBtn | 1515 | el('button', 'follow-toggle') | const | load time:1515, renderFollowControls:1613 | captureFollowFocus, closeFollows, load time, renderFollowControls, restoreFollowFocus | G04 | G04 | G04 |
| followList | 1517 | el('div', 'follow-list') | const | load time:1517, renderFollowControls:1618, renderFollowControls:1620, renderFollowControls:1628 | load time, renderFollowControls, restoreFollowFocus | G04 | G04 | G04 |
| scheduleWrap | 1520 | el('div', 'schedule-wrap') | const | — | load time, renderHead | — | G04, G05 | G04 |
| schedules | 1521 | window.WCSchedules.create({ threadId: id, onOpen: () => closeFollows(false), onChange: () => queueMicrotask(() => { if (data) renderChat(); }) }) | const | — | load time, renderChat, renderHead | — | G04, G05, G08 | G04 |
| loadFollows | 1525 | function declaration | function | — | fetchChat, load time, renderFollowControls, renderHead, stopFollowDelegation | — | G04, G05, G16 | G04 |
| closeFollows | 1550 | function declaration | function | — | load time, renderFollowControls | — | G04 | G04 |
| captureFollowFocus | 1556 | function declaration | function | — | renderFollowControls, renderHead | — | G04, G05 | G04 |
| restoreFollowFocus | 1566 | function declaration | function | — | renderFollowControls, renderHead | — | G04, G05 | G04 |
| stopFollowDelegation | 1591 | function declaration | function | — | renderFollowControls | — | G04 | G04 |
| renderFollowControls | 1612 | function declaration | function | — | closeFollows, load time, loadFollows, renderHead, stopFollowDelegation | — | G04, G05 | G04 |
| renderHead | 1724 | function declaration | function | — | flushHead, load time, redrawArchive, render, renderHead, setGroup, setMenuOpen, setVerification, stopTurn | — | G03, G05, G06, G15 | G05 |
| download | 1930 | function declaration | function | — | renderHandoff, renderHead | — | G05 | G05 |
| handoffAction | 1940 | function declaration | function | — | renderHandoff | — | G05 | G05 |
| renderHandoff | 1947 | function declaration | function | — | render | — | G15 | G05 |
| copyEl | 1983 | el('section', 'files-section copy-panel') | const | drawCopy:2086, drawCopy:2087, drawCopy:2089, load time:1983 | drawCopy, load time, mountCopy | G05 | G05 | G05 |
| wideScreen | 1984 | window.matchMedia('(min-width: 900px)') | const | — | closeMockups, closeSearch, copyShown, filesEntry, load time, mountCopy, openMockups, renderHead, setMenuOpen, setPanel | — | G01, G03, G05, G06, G12 | G05 |
| copy | 1985 | { status: null, error: '', ask: null, sending: false, waiting: false, loading: false, started: false, timer: null, seq: 0, touched: false, lastCard: null } | const | copyLoad:2175, copyLoad:2176, copyLoad:2181, copyLoad:2182, copyLoad:2183, copySchedule:2190, copySchedule:2192, copySchedule:2193, copyTake:2165, copyWrite:2197, copyWrite:2198, copyWrite:2206, copyWrite:2207, copyWrite:2208, copyWrite:2209, copyWrite:2210, drawCopy:2083, drawCopy:2084, drawCopy:2116, drawCopy:2117, drawCopy:2118, drawCopy:2119, drawCopy:2120, drawCopy:2121, drawCopy:2137, drawCopy:2138, drawCopy:2155, drawCopy:2156, drawCopy:2158, render:6797, render:6798 | copyFresh, copyLoad, copyNeedsYou, copySchedule, copyShown, copyTake, copyWrite, drawCopy, render | G05, G06, G15 | G05, G06, G15 | G05 |
| plural | 1986 | (list, total) => { const ul = el('ul', 'copy-files'); for (const f of list) ul.appendChild(el('li', '', f)); if (total > list.length) ul.appendChild(el('li', 'dim', 'and ' + (total - list.length) + ' more')); return ul; } | const | — | copyLines, drawCopy | — | G05 | G05 |
| canFinish | 1992 | (S) => ['interrupted', 'half'].includes(S.state) && !S.unrecoverable && !S.refused && !S.index_lock | const | — | copyLines, drawCopy | — | G05 | G05 |
| copyLines | 1993 | function declaration | function | — | drawCopy | — | G05 | G05 |
| copyNeedsYou | 2039 | function declaration | function | — | copyShown, mountCopy | — | G05 | G05 |
| copyShown | 2043 | function declaration | function | — | mountCopy | — | G05 | G05 |
| mountCopy | 2054 | function declaration | function | — | drawCopy, load time, renderFiles | — | G05, G06 | G05 |
| renderCopy | 2078 | function declaration | function | — | copyLoad, copySchedule, copyWrite, drawCopy, render | — | G05, G06, G15 | G05 |
| drawCopy | 2081 | function declaration | function | — | renderCopy | — | G05 | G05 |
| copyTake | 2165 | function declaration | function | — | copyWrite | — | G06 | G05 |
| copyButton | 2167 | function declaration | function | — | drawCopy | — | G05 | G05 |
| copyErrorText | 2173 | function declaration | function | — | copyLoad, copyWrite | — | G05, G06 | G05 |
| copyLoad | 2174 | function declaration | function | — | copyFresh, copySchedule, copyWrite, drawCopy, render | — | G05, G06, G15 | G05 |
| copyFresh | 2186 | function declaration | function | — | load time, render, setPanel | — | G05, G06, G15 | G05 |
| copySchedule | 2189 | function declaration | function | — | copyLoad, copyWrite | — | G05, G06 | G05 |
| copyWrite | 2195 | function declaration | function | — | drawCopy | — | G05 | G06 |
| imageHref | 2214 | (card) => pictureHref(card) + '&view=image' | const | — | renderCard | — | G14 | G06 |
| pictureHref | 2215 | (card) => '/wheelchair/app/picture?thread=' + encodeURIComponent(id) + '&card=' + encodeURIComponent(card.id) | const | — | imageHref, pictureList, renderCard | — | G06, G14 | G06 |
| asideTitle | 2216 | (a) => 'Aside: ' + String((a.anchor && a.anchor.quote) \|\| '').slice(0, 40) | const | — | pictureList | — | G06 | G06 |
| pictureList | 2219 | function declaration | function | — | filesCount, fillFiles | — | G06 | G06 |
| slugQuery | 2231 | (roundSlug) => (roundSlug ? '&slug=' + encodeURIComponent(roundSlug) : '') | const | — | docDownload, docHref | — | G06 | G06 |
| docHref | 2232 | (f, roundSlug) => '/wheelchair/app/doc?thread=' + encodeURIComponent(id) + '&file=' + encodeURIComponent(f) + slugQuery(roundSlug) | const | — | fillFiles, renderCard | — | G06, G14 | G06 |
| docDownload | 2233 | (f, roundSlug) => T + '/doc?file=' + encodeURIComponent(f) + '&download=1' + slugQuery(roundSlug) | const | — | fillFiles | — | G06 | G06 |
| REMOVED | 2234 | 'Removed when the thread was archived' | const | — | fillFiles, renderCard | — | G06, G14 | G06 |
| humanSize | 2235 | function declaration | function | — | fillFiles, renderCard | — | G06, G14 | G06 |
| sentList | 2242 | function declaration | function | — | filesCount, fillFiles | — | G06 | G06 |
| sentName | 2247 | (c) => c.kind === 'file' ? (c.name \|\| c.file) : String(c.file).replace(/^\d+-/, '') | const | — | fillFiles, renderComparison, sentImageLink | — | G06, G11 | G06 |
| sentUrl | 2248 | (c) => T + '/files/' + encodeURIComponent(c.file) | const | — | fillFiles, popupDeps, renderCard, sentImageLink | — | G06, G12, G14 | G06 |
| sentImageLink | 2248 | (link, c) => window.WCImagePopup.attach(link, { src: sentUrl(c), title: c.title, name: sentName(c) }) | const | — | fillFiles, renderCard | — | G06, G14 | G06 |
| SAFE_STORED | 2252 | /^[0-9]+-[A-Za-z0-9._-]+$/ | const | — | attachedRow, storedNames | — | G06, G09 | G06 |
| storedNames | 2253 | (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string' && SAFE_STORED.test(n)) : []) | const | — | archiveFileState | — | G06 | G06 |
| archiveFileState | 2254 | function declaration | function | — | attachedRow, fillFiles, sentAvailable | — | G06, G09 | G06 |
| sentAvailable | 2261 | (c) => Boolean(archiveFileState(c.file)) | const | — | fillFiles, popupDeps, renderCard, renderChat, renderComparison | — | G06, G08, G11, G12, G14 | G06 |
| previewAvailable | 2262 | (img) => Boolean(img && (!img.complete \|\| img.naturalWidth)) | const | — | renderCard | — | G14 | G06 |
| AVAILABLE_NOTE | 2263 | 'Available now; cleanup is still checking it' | const | — | attachedRow, fillFiles | — | G06, G09 | G06 |
| sentPreview | 2264 | (c) => c.kind === 'file' && window.WCFilePreview && window.WCFilePreview.previewable(c.name \|\| c.file, c.size) | const | — | fillFiles, renderCard | — | G06, G14 | G06 |
| earlierRounds | 2265 | () => data.earlier_rounds \|\| [] | const | — | filesCount, fillFiles | — | G06 | G06 |
| filesCount | 2266 | function declaration | function | — | copyShown, mountCopy, render | — | G05, G15 | G06 |
| fillFiles | 2268 | function declaration | function | — | renderFiles | — | G06 | G06 |
| renderFiles | 2335 | function declaration | function | — | render | — | G15 | G06 |
| sheetFocusKey | 2344 | (n) => (n.dataset.copyKey ? 'copy ' + n.dataset.copyKey : n.tagName === 'A' ? 'link ' + n.className + ' ' + n.getAttribute('href') : '') | const | — | keepSheetFocus | — | G06 | G06 |
| keepSheetFocus | 2346 | function declaration | function | — | renderCopy, renderFiles | — | G05, G06 | G06 |
| behindSheet | 2355 | () => [$('app-nav'), shellEl, ...document.querySelectorAll('.wc-asst-float')] | const | — | openMockups, setPanel | — | G06, G12 | G06 |
| setPanel | 2356 | function declaration | function | — | closeMockups, load time, mountCopy, openMockups, setMenuOpen | — | G03, G05, G06, G12 | G06 |
| trapTab | 2375 | function declaration | function | — | load time | — | G06 | G06 |
| archiveBusy | 2410 | () => archiveSending \|\| Boolean(archiveRequest) | const | — | archiveStatusNode, cardSig, headSignature, moveMergedConfirmToHeader, render, renderCard, renderDead, renderHead | — | G04, G05, G06, G07, G14, G15 | G06 |
| saveArchiveRequest | 2411 | function declaration | function | — | acceptArchive, doArchive, reconcileArchiveRequest, sendArchive | — | G06 | G06 |
| newConfirmationId | 2415 | function declaration | function | — | doArchive | — | G06 | G06 |
| archiveWarnings | 2419 | function declaration | function | — | archiveWarningsNode | — | G06 | G06 |
| archiveWarningsNode | 2424 | function declaration | function | — | renderCard, renderHead | — | G05, G14 | G06 |
| archiveRefused | 2433 | (e) => e.definitive === true \|\| (typeof e.status === 'number' && e.status < 500 && ![408, 425, 429].includes(e.status)) | const | — | sendArchive | — | G06 | G06 |
| archiveReceipt | 2436 | (out, request) => Boolean(out && typeof out.operation_id === 'string' && out.operation_id && typeof out.archived_at === 'string' && out.archived_at && out.status && typeof out.status === 'object' && ['pending', 'attention', 'complete'].includes(out.status.phase) && Number.isInteger(out.status.revision) && (out.status.pending === undefined \|\| Array.isArray(out.status.pending)) && (out.status.attention === undefined \|\| Array.isArray(out.status.attention)) && (out.incarnation ?? null) === (request.incarnation ?? null)) | const | — | sendArchive | — | G06 | G06 |
| ARCHIVE_NOTE | 2444 | 'Stops its sessions and preserves its work. A checkout that cannot be removed safely is kept.' | const | — | renderCard, renderHead | — | G05, G14 | G06 |
| redrawArchive | 2445 | function declaration | function | — | acceptArchive, sendArchive | — | G06 | G06 |
| doArchive | 2449 | function declaration | function | — | renderCard, renderHead | — | G05, G14 | G06 |
| sendArchive | 2454 | function declaration | function | — | doArchive, fetchChat | — | G06, G16 | G06 |
| acceptArchive | 2477 | function declaration | function | — | sendArchive | — | G06 | G06 |
| reconcileArchiveRequest | 2494 | function declaration | function | — | fetchChat | — | G16 | G06 |
| moveMergedConfirmToHeader | 2503 | function declaration | function | — | render | — | G15 | G06 |
| prLink | 2516 | function declaration | function | — | renderHead, renderStub | — | G05, G07 | G06 |
| machineOf | 2524 | (t) => t.machine_key \|\| t.machine | const | — | branchFields, renderBaseProblem | — | G06 | G06 |
| baseMembers | 2526 | (t) => (isMulti(t) ? t.multi_repo.repos : [{ alias: 'primary', path: t.project, default_branch: t.default_branch }]) .map((r) => ({ alias: r.alias, path: r.path, base: r.default_branch \|\| null })) | const | — | branchFields, renderBaseProblem, renderStub, retryBase | — | G06, G07 | G06 |
| branchFields | 2528 | function declaration | function | — | buildBaseCard, renderStubEditor | — | G06, G07 | G06 |
| dropFields | 2541 | (rows) => rows.forEach((row) => row.picker.destroy()) | const | — | renderBaseProblem, renderStub | — | G06, G07 | G06 |
| buildBaseCard | 2543 | function declaration | function | — | renderBaseProblem | — | G06 | G06 |
| renderBaseProblem | 2558 | function declaration | function | — | render, retryBase | — | G06, G15 | G06 |
| retryBase | 2583 | function declaration | function | — | buildBaseCard | — | G06 | G06 |
| canEditStub | 2606 | function declaration | function | — | render, renderStub | — | G07, G15 | G06 |
| stubDirty | 2607 | function declaration | function | — | render, renderStubEditor | — | G07, G15 | G06 |
| stubField | 2608 | function declaration | function | — | renderStubEditor | — | G07 | G06 |
| renderStubEditor | 2616 | function declaration | function | — | renderStub | — | G07 | G07 |
| renderStub | 2714 | function declaration | function | — | render, renderStub, renderStubEditor | — | G07, G15 | G07 |
| openStub | 2761 | function declaration | function | — | renderStub | — | G07 | G07 |
| renderDead | 2771 | function declaration | function | — | render | — | G15 | G07 |
| fallbackTimeline | 2803 | function declaration | function | — | focusChatTarget, popupGone, renderChat | — | G01, G08, G12 | G07 |
| fallbackGallery | 2817 | function declaration | function | — | fallbackTimeline | — | G07 | G07 |
| sinceImport | 2827 | function declaration | function | — | currentPrivateSecretCard, humanCount, isEligiblePrivateRequest, isOpenDecision, reconcilePending, renderChat, renderPinned, sentList | — | G06, G07, G08, G09, G15, G17 | G07 |
| pinnedIds | 2834 | function declaration | function | — | refreshCommandCards, renderChat | — | G03, G08 | G07 |
| placeIds | 2838 | function declaration | function | — | refreshCommandCards, render | — | G03, G15 | G07 |
| followUpOpen | 2846 | {} | const | followUpDisclosure:2880 | followUpDisclosure | G07 | G07 | G07 |
| scopeKey | 2847 | function declaration | function | — | followUpDisclosure | — | G07 | G07 |
| usableFollowUpScope | 2849 | function declaration | function | — | followUpConsequence, followUpDisclosure, followUpReuseNote | — | G07 | G07 |
| REUSE_NOTE | 2861 | { existing: 'The app will reuse the follow-up that already exists, in its current place.', conditional: "Approving opens this follow-up if it doesn't exist yet, and reuses it if another approval opens it first." } | const | — | followUpReuseNote | — | G07 | G07 |
| followUpConsequence | 2863 | function declaration | function | — | renderCard | — | G14 | G07 |
| followUpReuseNote | 2869 | function declaration | function | — | renderCard | — | G14 | G07 |
| followUpDisclosure | 2873 | function declaration | function | — | renderCard | — | G14 | G07 |
| CARD_KINDS | 2900 | new Set(['offer', 'idea', 'deferred', 'question', 'reach', 'approval', 'progress', 'needs', 'merged', 'done', 'round', 'next_round', 'package_done', 'check', 'post_verify', 'artifact', 'diagram', 'image', 'file', 'stub', 'sudo', 'command', 'lesson', 'permit', 'private_secret']) | const | — | renderChat | — | G08 | G07 |
| cardHasTerminal | 2902 | function declaration | function | — | cardSig, renderCard | — | G07, G14 | G07 |
| cardSig | 2905 | function declaration | function | — | refreshCommandCards, renderChat | — | G03, G08 | G07 |
| reconcile | 2920 | function declaration | function | — | renderChat | — | G08 | G07 |
| agentName | 2973 | function declaration | function | — | answeredTag, archivedQueueEntries, buildPendingEntries, renderCard, renderChat | — | G08, G10, G14 | G07 |
| pendingText | 2977 | function declaration | function | — | archivedQueueEntries, buildPendingEntries, humanCount, isAgentCardQueueEntry, reconcilePending | — | G03, G07, G08, G09 | G07 |
| humanMatchesText | 2990 | function declaration | function | — | humanCount, reconcilePending | — | G07, G09 | G07 |
| findWaitingIndex | 2997 | function declaration | function | — | buildPendingEntries, reconcilePending | — | G07, G08 | G07 |
| matchedLegacyRows | 3008 | new Set() | const | reconcilePending:3027, renderChat:3104 | reconcilePending, renderChat | G07, G08 | G07, G08 | G07 |
| reconcilePending | 3009 | function declaration | function | — | renderChat, sendNow | — | G08, G09 | G07 |
| humanDetails | 3073 | new WeakMap() | const | humanParts:3083 | humanParts | G07 | G07 | G07 |
| itemSigs | 3074 | new WeakMap() | const | itemSig:3089 | itemSig | G07 | G07 | G07 |
| humanParts | 3075 | function declaration | function | — | renderChat | — | G08 | G07 |
| itemSig | 3087 | function declaration | function | — | renderChat | — | G08 | G07 |
| chatRenderSeq | 3092 | 0 | let | load time:3092, renderChat:3096 | renderChat, sendNow | G07, G08 | G08, G09 | G07 |
| voiceDrawnKeys | 3093 | null | let | load time:3093, processVoiceEntries:3347 | processVoiceEntries | G07, G08 | G08 | G07 |
| voiceHighWater | 3094 | -Infinity | let | load time:3094, processVoiceEntries:3348, processVoiceEntries:3357 | processVoiceEntries | G07, G08 | G08 | G07 |
| renderChat | 3095 | function declaration | function | — | load time, render | — | G04, G15 | G08 |
| processVoiceEntries | 3343 | function declaration | function | — | renderChat | — | G08 | G08 |
| timelineEntryTimes | 3361 | function declaration | function | — | processVoiceEntries | — | G08 | G08 |
| newestEntryTime | 3373 | function declaration | function | — | processVoiceEntries | — | G08 | G08 |
| timeForEntry | 3382 | function declaration | function | — | newestEntryTime, processVoiceEntries | — | G08 | G08 |
| speakVoiceCandidate | 3390 | function declaration | function | — | processVoiceEntries | — | G08 | G08 |
| voiceAnchor | 3401 | function declaration | function | — | speakVoiceCandidate | — | G08 | G08 |
| buildPendingEntries | 3414 | function declaration | function | — | refreshPendingBubbles, renderChat | — | G08 | G08 |
| archivedQueueEntries | 3475 | function declaration | function | — | buildPendingEntries | — | G08 | G08 |
| refreshPendingBubbles | 3507 | function declaration | function | — | sendNow | — | G09 | G08 |
| splitAttached | 3562 | window.WCAttachmentBody.splitAttached | const | — | archivedQueueEntries, buildPendingEntries, humanParts, restoreTakenBack | — | G07, G08, G09 | G08 |
| attachedRow | 3565 | function declaration | function | — | archivedQueueEntries, buildPendingEntries, renderChat | — | G08 | G09 |
| humanCount | 3589 | function declaration | function | — | sendAsUser, sendNow | — | G03, G09 | G09 |
| sendNow | 3595 | function declaration | function | — | buildPendingEntries | — | G08 | G09 |
| showTakeBackNote | 3645 | function declaration | function | — | fetchChat, load time, reconcilePlPending, takeBack | — | G02, G09, G16, G17 | G09 |
| removePending | 3650 | function declaration | function | — | fetchChat, reconcilePlPending, takeBack | — | G02, G09, G16 | G09 |
| restoreTakenBack | 3654 | function declaration | function | — | fetchChat, takeBack | — | G09, G16 | G09 |
| takeBack | 3673 | function declaration | function | — | buildPendingEntries | — | G08 | G09 |
| sudoPress | 3752 | function declaration | function | — | renderCard | — | G14 | G09 |
| privateSecretPress | 3768 | function declaration | function | — | renderCard | — | G14 | G09 |
| copyPrivateSecretCode | 3785 | function declaration | function | — | renderCard, renderChat | — | G08, G14 | G09 |
| formatPrivateExpiry | 3803 | function declaration | function | — | renderCard, renderChat | — | G08, G14 | G09 |
| privateSecretData | 3811 | function declaration | function | — | buildPrivateEntryPanel, isEligiblePrivateRequest, openPrivateEntry, openPrivateSecretForm, privateEntryCardSig, prunePrivateSecretForms, removePrivateSecretForm, savePrivateSecretForm, schedulePrivateEntryExpiry, syncDeferredPrivateSecretCards | — | G09, G10 | G09 |
| currentPrivateSecretCard | 3814 | function declaration | function | — | openPrivateEntry, openPrivateSecretForm, prunePrivateSecretForms, removePrivateSecretForm, savePrivateSecretForm, syncDeferredPrivateSecretCards | — | G09 | G09 |
| isEligiblePrivateRequest | 3821 | function declaration | function | — | buildPrivateEntryPanel, openPrivateEntry, openPrivateSecretForm, privateEntryCardSig, prunePrivateSecretForms, removePrivateSecretForm, render, renderChat, savePrivateSecretForm, schedulePrivateEntryExpiry, syncDeferredPrivateSecretCards | — | G08, G09, G10, G15 | G09 |
| readPrivateEntry | 3835 | function declaration | function | — | buildPrivateEntryPanel, openPrivateEntry, openPrivateSecretForm, privateEntryCardSig, syncDeferredPrivateSecretCards | — | G09, G10 | G09 |
| privateEntryCardSig | 3840 | function declaration | function | — | cardSig, renderChat | — | G07, G08 | G09 |
| prunePrivateSecretForms | 3854 | function declaration | function | — | privateSecretPress, render, schedulePrivateEntryExpiry | — | G09, G15 | G09 |
| syncDeferredPrivateSecretCards | 3867 | function declaration | function | — | load time, render, schedulePrivateEntryExpiry | — | G09, G10, G15 | G09 |
| schedulePrivateEntryExpiry | 3889 | function declaration | function | — | render | — | G15 | G09 |
| openPrivateSecretForm | 3913 | function declaration | function | — | buildPrivateEntryPanel, renderCard, renderChat | — | G08, G10, G14 | G09 |
| closePrivateSecretForm | 3941 | function declaration | function | — | buildPrivateEntryPanel | — | G10 | G09 |
| savePrivateSecretForm | 3947 | function declaration | function | — | buildPrivateEntryPanel | — | G10 | G09 |
| removePrivateSecretForm | 3975 | function declaration | function | — | buildPrivateEntryPanel | — | G10 | G09 |
| openPrivateEntry | 4003 | function declaration | function | — | renderCard, renderChat | — | G08, G14 | G09 |
| buildPrivateEntryPanel | 4029 | function declaration | function | — | renderCard, renderChat | — | G08, G14 | G10 |
| commandPress | 4122 | function declaration | function | — | renderCard | — | G14 | G10 |
| askToRun | 4148 | function declaration | function | — | renderCard | — | G14 | G10 |
| pressing | 4154 | {} | const | dismissCard:4198, dismissCard:4205, fetchChat:7128, press:4159, press:4165, press:4174, press:4179, press:4180, press:4190 | cardSig, dismissCard, fetchChat, press, render, renderCard, renderDead, savedListActions | G10, G16 | G07, G10, G14, G15, G16 | G10 |
| copied | 4155 | {} | const | renderCard:5983, renderCard:5984 | cardSig, renderCard | G14 | G07, G14 | G10 |
| press | 4156 | function declaration | function | — | approvalAnswers, ownWords, renderCard, renderDead, savedListActions, threadLinkRow | — | G03, G07, G10, G13, G14, G15 | G10 |
| dismissCard | 4196 | function declaration | function | — | renderCard | — | G14 | G10 |
| pickedLabel | 4212 | function declaration | function | — | answeredTag | — | G10 | G10 |
| answeredTag | 4219 | function declaration | function | — | renderCard | — | G14 | G10 |
| ownWords | 4248 | function declaration | function | — | renderCard | — | G14 | G10 |
| head | 4303 | function declaration | function | — | renderCard | — | G14 | G10 |
| seal | 4307 | function declaration | function | — | renderCard | — | G14 | G10 |
| prNumber | 4310 | (url) => (String(url).match(/\/pull\/(\d+)/) \|\| [])[1] \|\| '' | const | — | prLabel, prRows, renderCard | — | G10, G14 | G10 |
| prLabel | 4311 | (pr) => pr.repo + ' #' + prNumber(pr.pr_url) | const | — | renderCard | — | G14 | G10 |
| mergedRepos | 4314 | function declaration | function | — | cardSig, prRows, render | — | G07, G10, G15 | G10 |
| prRows | 4322 | function declaration | function | — | renderCard | — | G14 | G10 |
| groupNames | 4347 | null | let | keyName:4355, keyName:4360, load time:4347 | keyName | G10 | G10 | G10 |
| groupNamesRead | 4348 | false | let | keyName:4358, load time:4348 | cardSig, render | G10 | G07, G15 | G10 |
| keyName | 4349 | function declaration | function | — | renderCard | — | G14 | G10 |
| live | 4366 | (c) => data.cards.find((x) => x.id === c.id) \|\| c | const | — | approvalAnswers, ownWords, renderCard, renderChat, savedListActions, threadLinkRow | — | G03, G08, G10, G13, G14, G15 | G10 |
| galleryDefault | 4367 | function declaration | function | — | focusChatTarget, gallerySet | — | G01, G10 | G10 |
| gallerySet | 4370 | function declaration | function | — | galleryMember, populateGallery | — | G10 | G10 |
| galleryMember | 4374 | function declaration | function | — | gallerySignature, populateGallery, updateGalleryHistorySummary | — | G10 | G10 |
| gallerySignature | 4380 | function declaration | function | — | populateGallery, render, renderChat, updateGallery | — | G08, G10, G15 | G10 |
| galleryShortcut | 4381 | function declaration | function | — | renderHead | — | G05 | G10 |
| selectGallery | 4385 | function declaration | function | — | populateGallery, renderGallery | — | G10 | G10 |
| renderGallery | 4389 | function declaration | function | — | renderChat | — | G08 | G10 |
| historyDate | 4411 | function declaration | function | — | populateGallery, updateOverlay | — | G10, G12 | G10 |
| updateGalleryHistorySummary | 4420 | function declaration | function | — | populateGallery, renderGallery | — | G10 | G10 |
| populateGallery | 4425 | function declaration | function | — | renderGallery, updateGallery | — | G10 | G10 |
| updateGallery | 4488 | function declaration | function | — | focusChatTarget, render, selectGallery | — | G01, G10, G15 | G10 |
| groupPicks | 4496 | new Map() | const | buildGroup:4676, renderComparison:4909, selectInGroup:324, updateOverlay:5396, updateOverlay:5434, updateOverlay:5443 | buildGroup, renderComparison, selectInGroup, updateOverlay | G01, G11, G12 | G01, G11, G12 | G10 |
| LABELLED_SETS | 4497 | new Set(['Agreed mockups', 'Recovered mockups']) | const | — | sourceVersion, updateOverlay | — | G11, G12 | G10 |
| setLabel | 4498 | (v) => v.display_label \|\| v.label \|\| null | const | — | sourceVersion, updateOverlay | — | G11, G12 | G10 |
| changedOf | 4500 | (v) => v.changed_members \|\| (v.baseline === 'known' \|\| v.baseline === 'initial' ? v.changed : null) \|\| null | const | — | updateOverlay | — | G12 | G10 |
| memberOf | 4501 | (id) => data?.gallery?.members?.[id] \|\| (data?.cards \|\| []).find((c) => c.id === id && isArtifact(c) && c.format === 'mockup' && !c.retracted_at) \|\| null | const | — | buildGroup, popupResolve, renderApprovalGroup, renderChat, renderMockupReply, screenRows, updateOverlay | — | G08, G11, G12 | G10 |
| versionAt | 4502 | (vid) => data?.gallery?.versions.findIndex((v) => v.id === vid) ?? -1 | const | — | paintTool, versionName | — | G10, G12 | G10 |
| versionName | 4503 | function declaration | function | — | approvalLabel, approvalStatus, renderMockupReply, replyEyebrow, updateOverlay | — | G11, G12 | G10 |
| sourceVersion | 4508 | function declaration | function | — | paintTool, updateOverlay | — | G12 | G11 |
| cap | 4519 | (s) => s ? s[0].toUpperCase() + s.slice(1) : s | const | — | screenRows | — | G11 | G11 |
| screenRows | 4521 | function declaration | function | — | buildGroup, paintTool, renderMockupReply, replyScope | — | G11, G12 | G11 |
| screenLabels | 4532 | function declaration | function | — | renderComparison, screenRows | — | G11 | G11 |
| chip | 4544 | function declaration | function | — | buildGroup, comparisonStatus, renderApprovalGroup, renderComparison, renderMockupReply, updateOverlay | — | G11, G12 | G11 |
| buildGroup | 4548 | function declaration | function | — | renderApprovalGroup, renderMockupReply, updateOverlay | — | G12 | G11 |
| comparisonFile | 4697 | function declaration | function | — | renderComparison | — | G11 | G11 |
| comparisonStatus | 4703 | function declaration | function | — | renderComparison | — | G11 | G11 |
| renderComparison | 4711 | function declaration | function | — | renderChat | — | G08 | G11 |
| replyEyebrow | 4949 | function declaration | function | — | renderMockupReply | — | G12 | G11 |
| replyScope | 4956 | function declaration | function | — | renderMockupReply | — | G12 | G11 |
| replyByline | 4964 | function declaration | function | — | renderMockupReply | — | G12 | G11 |
| renderMockupReply | 4975 | function declaration | function | — | renderChat | — | G08 | G12 |
| approvalLabel | 5029 | function declaration | function | — | renderApprovalGroup | — | G12 | G12 |
| approvalStatus | 5039 | function declaration | function | — | renderApprovalGroup | — | G12 | G12 |
| approvalClosed | 5049 | (card) => { const a = card.mockup_approval; return Boolean(a.read_only) \|\| (a.state ? a.state !== 'pending' : false); } | const | — | approvalAnswers, renderCard | — | G13, G14 | G12 |
| renderApprovalGroup | 5050 | function declaration | function | — | renderCard | — | G14 | G12 |
| overlay | 5069 | null | let | closeMockups:5265, load time:5069, openMockups:5249 | closeMockups, focusChatTarget, load time, openMockups, popupDeps, searchForeground, stepScreen, updateOverlay | G12 | G01, G06, G12 | G12 |
| overlayVersions | 5070 | function declaration | function | — | updateOverlay | — | G12 | G12 |
| overlaySet | 5076 | (vid) => !data?.gallery ? undefined : vid === 'earlier' ? data.gallery.earlier : data.gallery.versions.find((v) => v.id === vid) | const | — | openMockups, overlayDefault, overlayVersion, updateOverlay | — | G12 | G12 |
| overlayVersion | 5077 | (g) => g.current && overlaySet(g.current) ? g.current : g.versions.at(-1)?.id \|\| 'earlier' | const | — | openMockups, overlayDefault | — | G12 | G12 |
| overlayDefault | 5078 | function declaration | function | — | openMockups, updateOverlay | — | G12 | G12 |
| draftScreens | 5087 | new Map() | const | — | popupDeps, popupResolve | — | G12 | G12 |
| heldCard | 5089 | (cardId) => (data?.cards \|\| []).find((c) => c.id === cardId && isArtifact(c) && c.format === 'mockup') \|\| null | const | — | popupResolve | — | G12 | G12 |
| popupGone | 5092 | function declaration | function | — | popupDeps, popupResolve | — | G12 | G12 |
| popupResolve | 5115 | function declaration | function | — | paintTool, popupDeps, updateOverlay | — | G12 | G12 |
| popupClick | 5126 | function declaration | function | — | buildGroup, fillFiles, renderCard, renderComparison | — | G06, G11, G14 | G12 |
| popupOpenerKey | 5133 | (n) => n && n.getAttribute && n.getAttribute('href') \|\| '' | const | — | filesEntry | — | G12 | G12 |
| filesEntry | 5135 | function declaration | function | — | closeMockups | — | G12 | G12 |
| openMockups | 5139 | function declaration | function | — | focusChatTarget, followChatHash, galleryShortcut, popupClick, renderMockupReply | — | G01, G10, G12 | G12 |
| stepScreen | 5258 | function declaration | function | — | openMockups | — | G12 | G12 |
| closeMockups | 5263 | function declaration | function | — | load time, openMockups | — | G06, G12 | G12 |
| popupDeps | 5298 | function declaration | function | — | updateOverlay | — | G12 | G12 |
| paintTool | 5314 | function declaration | function | — | updateOverlay | — | G12 | G12 |
| updateOverlay | 5337 | function declaration | function | — | openMockups, render, updateOverlay | — | G12, G15 | G12 |
| approvalAnswers | 5453 | function declaration | function | — | renderCard | — | G14 | G13 |
| renderCard | 5465 | function declaration | function | — | buildGroup, populateGallery, refreshCommandCards, renderChat, renderPinned | — | G03, G08, G10, G11, G15 | G14 |
| progressWords | 6397 | function declaration | function | — | pinLabel, renderCard | — | G14, G15 | G15 |
| roundName | 6412 | (round) => 'Round ' + round.n + (round.title ? ': ' + round.title : '') | const | — | fillFiles, renderCard, renderHead, renderPinned, savedListTitle | — | G05, G06, G14, G15 | G15 |
| sentence | 6413 | (text) => text.charAt(0).toUpperCase() + text.slice(1) | const | — | nextRoundWords, renderCard, savedListActions | — | G14, G15 | G15 |
| nextRoundWords | 6414 | function declaration | function | — | renderCard | — | G14 | G15 |
| deferredLabel | 6419 | (card) => (card.mode !== 'two-part' ? 'Skipped for this proof of concept' : thread().package_of ? 'Saved for the follow-up' : 'Saved for later') | const | — | pinLabel, renderCard | — | G14, G15 | G15 |
| things | 6420 | (n) => n + (n === 1 ? ' thing' : ' things') | const | — | renderCard, savedListTitle | — | G14, G15 | G15 |
| pinnedCard | 6422 | (pin) => ({ ...pin, ...(data.cards.find((c) => c.id === pin.id) \|\| {}) }) | const | — | renderPinned, savedLists | — | G15 | G15 |
| savedLists | 6424 | () => (data.pinned \|\| []).filter((c) => c.kind === 'deferred' && c.saved).map(pinnedCard) | const | — | cardSig, renderCard | — | G07, G14 | G15 |
| openMerged | 6425 | () => !thread().archived && data.cards.some((c) => c.kind === 'merged' && !c.answered && !c.retracted_at) | const | — | render, renderPinned | — | G15 | G15 |
| savedListTitle | 6426 | function declaration | function | — | pinLabel, renderCard | — | G14, G15 | G15 |
| savedListWords | 6430 | function declaration | function | — | renderCard | — | G14 | G15 |
| choosable | 6435 | (card) => card.saved === 'starting' && thread().round_start?.allowed && thread().next_round?.list !== card.id | const | — | savedListActions | — | G15 | G15 |
| savedListActions | 6436 | function declaration | function | — | renderCard | — | G14 | G15 |
| pinLabel | 6454 | function declaration | function | — | renderPinned | — | G15 | G15 |
| renderPinned | 6474 | function declaration | function | — | render | — | G15 | G15 |
| composerEl | 6518 | $('composer') | const | renderHandoff:1972 | load time, renderHandoff, syncJump, syncStickyHeights | G05 | G05, G15, G16, G17 | G15 |
| syncStickyHeights | 6519 | function declaration | function | — | load time, render, renderDelegationBar, stopDelegationFromBanner | — | G15 | G15 |
| stopDelegationFromBanner | 6533 | function declaration | function | — | renderDelegationBar | — | G15 | G15 |
| renderDelegationBar | 6558 | function declaration | function | — | render, stopDelegationFromBanner | — | G15 | G15 |
| clock | 6598 | function declaration | function | — | waitingLine | — | G15 | G15 |
| waitingLine | 6604 | function declaration | function | — | refreshLocalDisplays, render, renderWait | — | G15 | G15 |
| loadAccountNames | 6630 | function declaration | function | — | load time | — | G17 | G15 |
| renderWait | 6639 | function declaration | function | — | refreshLocalDisplays, render | — | G15 | G15 |
| selectingInChat | 6647 | function declaration | function | — | load time, openSearchHit, render | — | G01, G15 | G15 |
| headSignature | 6656 | function declaration | function | — | render, renderHead | — | G05, G15 | G15 |
| noticeOpening | 6661 | true | let | fetchChat:7081, load time:6661, render:6865, syncCompactNotices:6717 | render, syncCompactNotices | G15, G16 | G15 | G15 |
| resetCompactNotices | 6662 | function declaration | function | — | fetchChat | — | G16 | G15 |
| syncCompactNotices | 6671 | function declaration | function | — | fetchChat, loadOlder | — | G01, G16 | G15 |
| noticeViewportTop | 6729 | function declaration | function | — | markVisibleNotices, render, syncJump | — | G15, G17 | G15 |
| markVisibleNotices | 6734 | function declaration | function | — | load time, refreshCommandCards, refreshLocalDisplays, refreshPendingBubbles, render, showError, syncCompactNotices | — | G03, G08, G15 | G15 |
| syncComposerControls | 6742 | function declaration | function | — | applyPlSnapshot, initLegacyDraft, load time, refreshLocalDisplays, render | — | G02, G15, G17 | G15 |
| syncQueuedNote | 6762 | function declaration | function | — | refreshPendingBubbles, render, resumeChat, retryDelivery | — | G08, G15, G17 | G15 |
| refreshLocalDisplays | 6776 | function declaration | function | — | fetchChat, loadAccountNames | — | G15, G16 | G15 |
| render | 6785 | function declaration | function | — | askToRun, closePrivateSecretForm, copyPrivateSecretCode, dismissCard, fetchChat, focusChatTarget, keyName, load time, loadOlder, openPrivateEntry, openPrivateSecretForm, openSearchHit, popupDeps, press, privateSecretPress, reconcilePlPending, redrawArchive, refreshPackageInfo, removePrivateSecretForm, renderCard, renderChat, renderPinned, savePrivateSecretForm, schedulePrivateEntryExpiry, sendNow, spotButton, stopTurn, sudoPress, syncCompactNotices, takeBack | — | G01, G02, G03, G06, G08, G09, G10, G12, G14, G15, G16, G17 | G15 |
| rememberSeen | 6876 | function declaration | function | — | render | — | G15 | G16 |
| chatEtags | 6886 | {} | const | acceptArchive:2481, fetchChat:7047, fetchChat:7113 | acceptArchive, fetchChat | G06, G16 | G06, G16 | G16 |
| relatedPackageIds | 6887 | function declaration | function | — | refreshPackageInfo | — | G16 | G16 |
| pickRelatedStages | 6907 | function declaration | function | — | refreshPackageInfo | — | G16 | G16 |
| refreshPackageInfo | 6912 | function declaration | function | — | fetchChat | — | G16 | G16 |
| pollInFlight | 6949 | null | let | load time:6949, poll:7026, poll:7027 | poll | G16 | G16 | G16 |
| reviewing | 6950 | false | let | load time:6950, refreshReview:6970, refreshReview:7007 | refreshReview | G16 | G16 | G16 |
| deciding | 6950 | false | let | load time:6950, load time:7012, load time:7016 | load time, refreshReview | G16 | G16 | G16 |
| reviewKey | 6950 | null | let | clearReview:6958, load time:6950, refreshReview:6985 | load time, refreshReview | G16 | G16 | G16 |
| reviewHelper | 6950 | null | let | clearReview:6958, load time:6950, refreshReview:6986 | load time | G16 | G16 | G16 |
| reviewingLead | 6951 | function declaration | function | — | load time, refreshReview, syncComposerControls | — | G15, G16 | G16 |
| clearReview | 6957 | function declaration | function | — | load time, refreshReview, syncComposerControls | — | G15, G16 | G16 |
| refreshReview | 6962 | function declaration | function | — | poll | — | G16 | G16 |
| poll | 7019 | function declaration | function | — | acceptArchive, commandPress, dismissCard, focusChatTarget, handoffAction, load time, openStub, poll, popupDeps, press, privateSecretPress, renderDead, renderHead, renderStubEditor, resumeChat, retryBase, retryDelivery, sendNow, setVerification, spotButton, stopDelegationFromBanner, stopTurn, sudoPress, takeBack, tick | — | G01, G02, G03, G05, G06, G07, G09, G10, G12, G15, G16, G17 | G16 |
| fetchChat | 7029 | function declaration | function | — | poll | — | G16 | G16 |
| fileInput | 7147 | $('attachment-input') | const | load time:7239 | load time | G16 | G16 | G16 |
| chips | 7148 | $('attachments') | const | renderAttachments:7164 | renderAttachments | G16 | G16 | G16 |
| attachmentError | 7149 | $('attachment-error') | const | addFiles:7231, addFiles:7236, load time:7288, load time:7329, load time:7367 | addFiles, load time | G16, G17 | G16, G17 | G16 |
| DRAFT_FILES_KEY | 7150 | id ? 'wc-draft-files:thread:' + id : '' | const | — | loadDraftFiles, saveDraftFiles | — | G16 | G16 |
| saveDraftFiles | 7151 | function declaration | function | — | load time, renderAttachments, restoreTakenBack | — | G09, G16, G17 | G16 |
| loadDraftFiles | 7155 | function declaration | function | — | initLegacyDraft | — | G02 | G16 |
| renderAttachments | 7163 | function declaration | function | — | addFiles, applyPlSnapshot, load time, loadDraftFiles, renderAttachments, restoreTakenBack | — | G02, G09, G16, G17 | G16 |
| addFiles | 7210 | function declaration | function | — | load time | — | G16 | G16 |
| enterSends | 7242 | function declaration | function | — | load time | — | G16 | G16 |
| submitVoiceMessage | 7381 | function declaration | function | — | load time | — | G17 | G17 |
| threadPageOpen | 7385 | function declaration | function | — | load time | — | G17 | G17 |
| decisionId | 7389 | uninitialized | let | render:6870 | decisionInChat, load time, syncJump | G15 | G17 | G17 |
| decisionJump | 7390 | $('jump-decision') | const | syncJump:7410, syncJump:7414 | load time, syncJump | G17 | G17 | G17 |
| latestJump | 7391 | $('jump-bottom') | const | syncJump:7408 | load time, syncJump | G17 | G17 | G17 |
| isOpenDecision | 7392 | function declaration | function | — | render | — | G15 | G17 |
| decisionInChat | 7398 | function declaration | function | — | syncJump | — | G17 | G17 |
| cardInView | 7401 | function declaration | function | — | syncJump | — | G17 | G17 |
| syncJump | 7406 | function declaration | function | — | focusChatTarget, load time, refreshCommandCards, refreshLocalDisplays, refreshPendingBubbles, render, showError | — | G01, G03, G08, G15, G17 | G17 |
| colSideEl | 7426 | shellEl && shellEl.querySelector('.col-side') | const | — | load time | — | G17 | G17 |
| helpersEl | 7532 | $('helpers') | const | dropHelpers:7580, renderHelpers:7592 | dropHelpers, renderHelpers | G17 | G17 | G17 |
| helpersToggle | 7532 | $('helpers-toggle') | const | — | load time, renderHelpers | — | G17 | G17 |
| helpersSummary | 7532 | $('helpers-summary') | const | dropHelpers:7580, renderHelpers:7595 | dropHelpers, renderHelpers | G17 | G17 | G17 |
| helpersList | 7532 | $('helpers-list') | const | dropHelpers:7580, renderHelpers:7602, renderHelpers:7603, renderHelpers:7617 | dropHelpers, renderHelpers | G17 | G17 | G17 |
| HELPERS_KEY | 7533 | 'wc-helpers-open:' + id | const | — | load time | — | G17 | G17 |
| helpers | 7534 | [] | let | dropHelpers:7577, load time:7534, pollHelpers:7651 | helperSummary, renderHelpers | G17 | G17 | G17 |
| helpersSig | 7534 | null | let | dropHelpers:7577, load time:7534, renderHelpers:7591 | renderHelpers | G17 | G17 | G17 |
| helpersFetching | 7534 | false | let | load time:7534, pollHelpers:7635, pollHelpers:7654 | pollHelpers | G17 | G17 | G17 |
| helpersSeq | 7534 | 0 | let | dropHelpers:7577, load time:7534, pollHelpers:7635 | dropHelpers, pollHelpers | G17 | G17 | G17 |
| helpersOpen | 7535 | false | let | load time:7535, load time:7536, load time:7625 | load time, renderHelpers | G17 | G17 | G17 |
| LAUNCH_STEP | 7537 | 'Waiting for launch confirmation' | const | — | helperSummary | — | G17 | G17 |
| ACCOUNT_STEP | 7538 | 'Waiting for an account' | const | — | helperSummary | — | G17 | G17 |
| helperElapsed | 7539 | function declaration | function | — | renderHelpers | — | G17 | G17 |
| helperSummary | 7546 | function declaration | function | — | renderHelpers | — | G17 | G17 |
| helperHref | 7568 | function declaration | function | — | renderHelpers | — | G17 | G17 |
| helpersEligible | 7571 | function declaration | function | — | pollHelpers, renderHelpers, syncHelpers | — | G17 | G17 |
| dropHelpers | 7576 | function declaration | function | — | pollHelpers, renderHelpers, syncHelpers | — | G17 | G17 |
| renderHelpers | 7583 | function declaration | function | — | load time, pollHelpers | — | G17 | G17 |
| syncHelpers | 7623 | function declaration | function | — | render | — | G15 | G17 |
| pollHelpers | 7629 | function declaration | function | — | tick | — | G17 | G17 |
| tick | 7656 | function declaration | function | — | load time | — | G17 | G17 |
| deliveryRetrying | 7661 | false | let | load time:7661, retryDelivery:7664, retryDelivery:7667 | renderDeliveryNote, retryDelivery | G17 | G17 | G17 |
| resumingChat | 7661 | false | let | load time:7661, resumeChat:7671, resumeChat:7674 | renderDeliveryNote, resumeChat | G17 | G17 | G17 |
| queuedNoteSig | 7661 | '' | let | load time:7661, renderDeliveryNote:7685 | renderDeliveryNote | G17 | G17 | G17 |
| retryDelivery | 7662 | function declaration | function | — | renderDeliveryNote | — | G17 | G17 |
| resumeChat | 7669 | function declaration | function | — | renderDeliveryNote | — | G17 | G17 |
| renderDeliveryNote | 7676 | function declaration | function | — | syncQueuedNote | — | G15 | G17 |

## Direct mutable-const escapes

All const bindings passed or returned directly are listed, including values with no detected direct mutations. Inspect each callee before treating it as immutable; the scope pass does not trace aliases.
- id: load time:9 (`encodeURIComponent(id)`); initDraftForThread:884 (`window.WCProjectLeadDraft.open(id)`); prose:1160 (`window.WCMarkdown.render(text, n, id)`); renderHead:1756 (`encodeURIComponent(id)`); renderHead:1794 (`window.WCProjectMemory.open(id, projectName(t), t.machine)`); renderHead:1857 (`encodeURIComponent(id)`); renderHead:1867 (`encodeURIComponent(id)`); renderHead:1915 (`schedules.setThread(id)`); pictureHref:2215 (`encodeURIComponent(id)`); pictureList:2226 (`encodeURIComponent(id)`); docHref:2232 (`encodeURIComponent(id)`); fillFiles:2324 (`window.WCFilePreview.href(id, c.file)`); acceptArchive:2480 (`window.WCArchiveFloor?.set(id, { incarnation: request.incarnation, receipt_incarnation: out.incarnation ?? request.incarnation, archived_at: out.archived_at, st`); renderChat:3289 (`window.WCMarkdown.render(it.text, lead, id)`); renderCard:5601 (`window.WCMarkdown.inline(followUpConsequence(card, o), cons, id)`); renderCard:5607 (`followUpDisclosure(card, id)`); renderCard:5817 (`encodeURIComponent(id)`); renderCard:6085 (`window.WCFilePreview.href(id, card.file)`); syncCompactNotices:6675 (`window.WCNotices.seen(id)`); syncCompactNotices:6718 (`window.WCNotices.first(id, chatEl)`); markVisibleNotices:6737 (`window.WCNotices.mark(id, chatEl, noticeViewportTop(), r && r.height ? Math.min(window.innerHeight, r.top) : window.innerHeight)`); render:6865 (`window.WCNotices.first(id, chatEl)`); helperHref:7568 (`encodeURIComponent(id)`)
- POLL_MS: load time:7660 (`window.wcPoller(tick, POLL_MS)`)
- delegationBarEl: load time:32 (`headEl.insertAdjacentElement('afterend', delegationBarEl)`)
- filesEl: renderFiles:2337 (`fillFiles(filesEl)`)
- filesPanel: renderFiles:2338 (`fillFiles(filesPanel)`)
- chatEl: syncCompactNotices:6718 (`window.WCNotices.first(id, chatEl)`); markVisibleNotices:6737 (`window.WCNotices.mark(id, chatEl, noticeViewportTop(), r && r.height ? Math.min(window.innerHeight, r.top) : window.innerHeight)`); render:6865 (`window.WCNotices.first(id, chatEl)`)
- msgEl: sizeMsg:77 (`getComputedStyle(msgEl)`)
- DRAFT_KEY: readDraft:40 (`localStorage.getItem(DRAFT_KEY)`); writeDraft:45 (`localStorage.setItem(DRAFT_KEY, text)`); writeDraft:45 (`localStorage.removeItem(DRAFT_KEY)`)
- PAUSED_DRAFT_KEY: readPausedDraft:54 (`localStorage.getItem(PAUSED_DRAFT_KEY)`); writePausedDraft:67 (`localStorage.removeItem(PAUSED_DRAFT_KEY)`); writePausedDraft:68 (`localStorage.setItem(PAUSED_DRAFT_KEY, JSON.stringify({ base: stripCredentials(state.base \|\| ''), live: stripCredentials(state.live \|\| ''), }))`)
- searchOpen: load time:108 (`searchJumps.prepend(searchOpen)`); closeSearch:110 (`searchJumps.prepend(searchOpen)`); openSearch:111 (`searchTools.append(searchOpen)`)
- comparisonOf: fallbackTimeline:2804 (`(d.items \|\| []).filter(comparisonOf)`)
- comparisonCard: fallbackTimeline:2804 (`(d.comparison_rows \|\| (d.items \|\| []).filter(comparisonOf)).map(comparisonCard)`)
- PINS_KEY: load time:956 (`localStorage.getItem(PINS_KEY)`); renderPinned:6501 (`localStorage.setItem(PINS_KEY, pinsFolded ? '1' : '0')`)
- ARCHIVE_REQUEST_KEY: readArchiveRequest:1010 (`sessionStorage.getItem(ARCHIVE_REQUEST_KEY)`); saveArchiveRequest:2413 (`sessionStorage.setItem(ARCHIVE_REQUEST_KEY, JSON.stringify(request))`); saveArchiveRequest:2413 (`sessionStorage.removeItem(ARCHIVE_REQUEST_KEY)`)
- mergedArchiveAsk: sendArchive:2457 (`Object.keys(mergedArchiveAsk)`); moveMergedConfirmToHeader:2505 (`Object.keys(mergedArchiveAsk)`)
- privateSecretForms: prunePrivateSecretForms:3856 (`Object.keys(privateSecretForms)`); render:6844 (`Object.entries(privateSecretForms)`)
- commandSending: clearCoveredCommandRefreshes:1054 (`Object.keys(commandSending)`)
- formCache: renderCard:6027 (`window.WCDiagram.draw(card, box, { id: id, archived: thread().archived, worktree: planRoot(thread()) }, formCache)`)
- filesToggle: renderHead:1792 (`barControls.appendChild(filesToggle)`)
- SVG: icon:1141 (`document.createElementNS(SVG, 'svg')`); icon:1148 (`document.createElementNS(SVG, 'path')`)
- TRY_MULTI: drawCopy:2098 (`el('p', 'dim copy-reason', TRY_MULTI)`)
- isArtifact: slug:1286 (`data.cards.find(isArtifact)`); render:6818 (`data.cards.filter(isArtifact)`)
- LEVELS: verificationControl:1331 (`Object.entries(LEVELS)`)
- pointerReleased: load time:1441 (`window.addEventListener('pointerup', pointerReleased, true)`); load time:1442 (`window.addEventListener('pointercancel', pointerReleased, true)`)
- closeMenuSoon: renderHead:1852 (`headControl(pr, 'pr').addEventListener('click', closeMenuSoon)`); renderHead:1858 (`term.addEventListener('click', closeMenuSoon)`); renderHead:1868 (`agents.addEventListener('click', closeMenuSoon)`)
- followWrap: load time:1711 (`path.includes(followWrap)`); renderHead:1914 (`headEl.appendChild(followWrap)`)
- followBtn: load time:1518 (`followWrap.append(followBtn, followList)`)
- followList: load time:1518 (`followWrap.append(followBtn, followList)`)
- scheduleWrap: renderHead:1916 (`headEl.appendChild(scheduleWrap)`)
- schedules: renderChat:3314 (`window.WCNotices.scheduledRow(it, 'ctx', schedules)`)
- copyEl: mountCopy:2056 (`into.appendChild(copyEl)`)
- REMOVED: fillFiles:2327 (`el('span', 'file-meta dim', REMOVED)`); renderCard:6083 (`el('p', 'dim', REMOVED)`)
- AVAILABLE_NOTE: fillFiles:2328 (`el('span', 'file-meta dim', AVAILABLE_NOTE)`)
- ARCHIVE_NOTE: renderHead:1899 (`el('span', 'dim confirm-note archive', ARCHIVE_NOTE)`); renderCard:5849 (`el('span', 'dim confirm-note', ARCHIVE_NOTE)`)
- cap: screenRows:4525 (`parts.slice(1).map(cap)`)
- pinnedCard: savedLists:6424 (`(data.pinned \|\| []).filter((c) => c.kind === 'deferred' && c.saved).map(pinnedCard)`); renderPinned:6479 (`data.pinned.map(pinnedCard)`)
- DRAFT_FILES_KEY: saveDraftFiles:7153 (`localStorage.setItem(DRAFT_FILES_KEY, JSON.stringify(saved))`); saveDraftFiles:7153 (`localStorage.removeItem(DRAFT_FILES_KEY)`); loadDraftFiles:7158 (`localStorage.getItem(DRAFT_FILES_KEY)`)
- HELPERS_KEY: load time:7536 (`sessionStorage.getItem(HELPERS_KEY)`); load time:7626 (`sessionStorage.setItem(HELPERS_KEY, helpersOpen ? '1' : '0')`)

## Cross-group calls

Direct identifier calls only; nested callbacks are attributed to their enclosing top-level function, otherwise load time. Indirect calls, callbacks passed as values, member calls and dynamic dispatch are not in this matrix.

| From → to | Count | Call sites (function:line → callee) |
|---|---:|---|
| G01 → G03 | 9 | load time:27 → el, focusChatTarget:395 → showError, loadOlder:271 → chatPlace, loadOlder:297 → chatPlace, loadOlder:285 → restorePlace, loadOlder:300 → restorePlace, closeSearch:110 → focusHead, closeSearch:110 → focusHead, openSearch:111 → setMenuOpen |
| G01 → G07 | 1 | focusChatTarget:333 → fallbackTimeline |
| G01 → G10 | 3 | focusChatTarget:351 → galleryDefault, focusChatTarget:355 → updateGallery, focusChatTarget:386 → updateGallery |
| G01 → G12 | 2 | focusChatTarget:402 → openMockups, followChatHash:429 → openMockups |
| G01 → G15 | 6 | openSearchHit:155 → selectingInChat, loadOlder:275 → syncCompactNotices, openSearchHit:156 → render, loadOlder:285 → render, loadOlder:300 → render, focusChatTarget:375 → render |
| G01 → G16 | 1 | focusChatTarget:391 → poll |
| G01 → G17 | 1 | focusChatTarget:416 → syncJump |
| G02 → G01 | 35 | initLegacyDraft:854 → readDraft, persistPausedState:503 → writeDraft, syncComposerGuard:621 → writeDraft, syncComposerGuard:633 → writeDraft, initLegacyDraft:865 → writeDraft, load time:920 → writeDraft, persistPausedState:503 → mergeScrubbedDraft, syncComposerGuard:528 → mergeScrubbedDraft, syncComposerGuard:598 → mergeScrubbedDraft, syncComposerGuard:627 → mergeScrubbedDraft, initLegacyDraft:856 → mergeScrubbedDraft, initLegacyDraft:855 → readPausedDraft, persistPausedState:502 → writePausedDraft, syncComposerGuard:619 → writePausedDraft, syncComposerGuard:631 → writePausedDraft, initLegacyDraft:863 → writePausedDraft, syncComposerGuard:603 → sizeMsg, syncComposerGuard:622 → sizeMsg, syncComposerGuard:634 → sizeMsg, applyPlSnapshot:701 → sizeMsg, initLegacyDraft:869 → sizeMsg, load time:916 → sizeMsg, load time:921 → sizeMsg, syncComposerGuard:509 → hasCredential, syncComposerGuard:596 → hasCredential, syncComposerGuard:611 → hasCredential, flushPlDraft:731 → hasCredential, onPlSignal:761 → hasCredential, load time:911 → hasCredential, load time:924 → hasCredential, syncComposerGuard:528 → stripCredentials, syncComposerGuard:597 → stripCredentials, syncComposerGuard:605 → stripCredentials, syncComposerGuard:627 → stripCredentials, initLegacyDraft:864 → stripCredentials |
| G02 → G03 | 28 | makeDraftWarn:477 → el, makeDraftWarn:479 → el, makeDraftWarn:487 → el, makeDraftWarn:488 → el, makeDraftWarn:489 → el, syncComposerGuard:544 → el, syncComposerGuard:551 → el, syncComposerGuard:552 → el, syncComposerGuard:553 → el, syncComposerGuard:554 → el, syncComposerGuard:556 → el, syncComposerGuard:558 → el, makeDraftWarn:490 → button, makeDraftWarn:491 → button, syncComposerGuard:559 → button, syncComposerGuard:567 → button, syncComposerGuard:574 → button, acknowledgePlTakeBack:784 → post, reconcilePlPending:813 → post, syncComposerGuard:506 → thread, syncComposerGuard:588 → thread, syncComposerGuard:648 → thread, initDraftForThread:875 → thread, load time:910 → thread, load time:924 → thread, load time:928 → thread, syncComposerGuard:587 → canSendNow, syncComposerGuard:647 → canSendNow |
| G02 → G09 | 4 | reconcilePlPending:824 → showTakeBackNote, reconcilePlPending:834 → showTakeBackNote, load time:909 → showTakeBackNote, reconcilePlPending:823 → removePending |
| G02 → G15 | 3 | applyPlSnapshot:703 → syncComposerControls, initLegacyDraft:870 → syncComposerControls, reconcilePlPending:829 → render |
| G02 → G16 | 3 | load time:935 → poll, initLegacyDraft:867 → loadDraftFiles, applyPlSnapshot:702 → renderAttachments |
| G03 → G01 | 9 | applyListCollapsed:971 → $, load time:977 → $, load time:988 → $, chatPlace:1182 → $, setVerification:1369 → $, setGroup:1392 → $, setMenuOpen:1425 → $, setMenuOpen:1426 → $, chatPlace:1177 → nearBottom |
| G03 → G04 | 2 | setVerification:1367 → holdingMenuAction, setGroup:1390 → holdingMenuAction |
| G03 → G05 | 7 | stopTurn:1312 → renderHead, setVerification:1348 → renderHead, setVerification:1367 → renderHead, setGroup:1383 → renderHead, setGroup:1390 → renderHead, setMenuOpen:1423 → renderHead, flushHead:1431 → renderHead |
| G03 → G06 | 1 | setMenuOpen:1419 → setPanel |
| G03 → G07 | 4 | refreshCommandCards:1066 → pinnedIds, refreshCommandCards:1093 → placeIds, refreshCommandCards:1080 → cardSig, isAgentCardQueueEntry:1291 → pendingText |
| G03 → G09 | 1 | sendAsUser:1208 → humanCount |
| G03 → G10 | 2 | threadLinkRow:1127 → press, threadLinkRow:1127 → live |
| G03 → G14 | 1 | refreshCommandCards:1076 → renderCard |
| G03 → G15 | 4 | refreshCommandCards:1095 → markVisibleNotices, showError:1171 → markVisibleNotices, spotButton:1239 → render, stopTurn:1316 → render |
| G03 → G16 | 3 | spotButton:1240 → poll, stopTurn:1315 → poll, setVerification:1374 → poll |
| G03 → G17 | 2 | refreshCommandCards:1096 → syncJump, showError:1172 → syncJump |
| G04 → G03 | 51 | menuDot:1451 → el, archiveReasons:1474 → el, archiveReasons:1475 → el, archiveReasons:1476 → el, archiveReasons:1479 → el, archiveReasons:1480 → el, archiveStatusNode:1491 → el, archiveStatusNode:1492 → el, archiveStatusNode:1497 → el, archiveStatusNode:1499 → el, archiveStatusNode:1502 → el, load time:1514 → el, load time:1515 → el, load time:1517 → el, load time:1520 → el, renderFollowControls:1615 → el, renderFollowControls:1616 → el, renderFollowControls:1630 → el, renderFollowControls:1631 → el, renderFollowControls:1632 → el, renderFollowControls:1635 → el, renderFollowControls:1637 → el, renderFollowControls:1641 → el, renderFollowControls:1648 → el, renderFollowControls:1650 → el, renderFollowControls:1652 → el, renderFollowControls:1653 → el, renderFollowControls:1658 → el, renderFollowControls:1659 → el, renderFollowControls:1659 → el, renderFollowControls:1665 → el, renderFollowControls:1666 → el, renderFollowControls:1668 → el, renderFollowControls:1669 → el, renderFollowControls:1670 → el, renderFollowControls:1671 → el, renderFollowControls:1673 → el, renderFollowControls:1674 → el, renderFollowControls:1676 → el, renderFollowControls:1685 → el, renderFollowControls:1686 → el, renderFollowControls:1688 → el, renderFollowControls:1688 → el, renderFollowControls:1689 → el, menuToggle:1454 → button, menuToggle:1458 → special, archiveStatusNode:1488 → special, load time:1447 → setMenuOpen, closeMenuSoon:1450 → setMenuOpen, menuToggle:1454 → setMenuOpen, pointerReleased:1440 → flushHead |
| G04 → G06 | 1 | archiveStatusNode:1490 → archiveBusy |
| G04 → G08 | 1 | load time:1521 → renderChat |
| G05 → G01 | 8 | renderHead:1738 → $, renderHead:1885 → $, renderHead:1925 → $, renderHandoff:1948 → $, renderHandoff:1948 → $, renderHandoff:1949 → $, renderHandoff:1973 → $, renderHandoff:1974 → $ |
| G05 → G03 | 164 | renderHead:1739 → el, renderHead:1742 → el, renderHead:1743 → el, renderHead:1744 → el, renderHead:1747 → el, renderHead:1751 → el, renderHead:1755 → el, renderHead:1759 → el, renderHead:1760 → el, renderHead:1762 → el, renderHead:1763 → el, renderHead:1771 → el, renderHead:1772 → el, renderHead:1773 → el, renderHead:1779 → el, renderHead:1783 → el, renderHead:1791 → el, renderHead:1797 → el, renderHead:1812 → el, renderHead:1822 → el, renderHead:1833 → el, renderHead:1834 → el, renderHead:1835 → el, renderHead:1836 → el, renderHead:1845 → el, renderHead:1856 → el, renderHead:1862 → el, renderHead:1863 → el, renderHead:1865 → el, renderHead:1866 → el, renderHead:1870 → el, renderHead:1873 → el, renderHead:1882 → el, renderHead:1898 → el, renderHead:1899 → el, renderHead:1906 → el, download:1937 → el, renderHandoff:1950 → el, renderHandoff:1959 → el, renderHandoff:1966 → el, renderHandoff:1967 → el, renderHandoff:1975 → el, load time:1983 → el, plural:1987 → el, plural:1988 → el, plural:1989 → el, copyLines:1996 → el, drawCopy:2090 → el, drawCopy:2091 → el, drawCopy:2093 → el, drawCopy:2094 → el, drawCopy:2098 → el, drawCopy:2101 → el, drawCopy:2102 → el, drawCopy:2105 → el, drawCopy:2106 → el, drawCopy:2111 → el, drawCopy:2113 → el, drawCopy:2125 → el, drawCopy:2127 → el, drawCopy:2128 → el, drawCopy:2129 → el, drawCopy:2131 → el, drawCopy:2132 → el, drawCopy:2134 → el, drawCopy:2136 → el, drawCopy:2142 → el, drawCopy:2143 → el, drawCopy:2145 → el, drawCopy:2146 → el, drawCopy:2147 → el, drawCopy:2149 → el, drawCopy:2153 → el, drawCopy:2154 → el, drawCopy:2163 → el, renderHead:1794 → button, renderHead:1798 → button, renderHead:1807 → button, renderHead:1818 → button, renderHead:1828 → button, renderHead:1874 → button, renderHead:1875 → button, renderHead:1877 → button, renderHead:1885 → button, renderHead:1892 → button, renderHead:1896 → button, renderHead:1901 → button, renderHead:1902 → button, renderHandoff:1960 → button, renderHandoff:1962 → button, renderHandoff:1968 → button, renderHandoff:1969 → button, renderHandoff:1970 → button, drawCopy:2095 → button, copyButton:2168 → button, renderHead:1851 → icon, renderHead:1874 → showError, handoffAction:1945 → showError, renderHandoff:1962 → showError, renderHandoff:1970 → showError, renderHead:1885 → post, handoffAction:1942 → post, renderHead:1725 → thread, handoffAction:1943 → thread, handoffAction:1943 → thread, renderHandoff:1948 → thread, copyShown:2044 → thread, mountCopy:2062 → thread, drawCopy:2082 → thread, drawCopy:2137 → thread, copyFresh:2186 → thread, renderHead:1734 → special, renderHead:1749 → special, renderHead:1753 → special, renderHead:1792 → special, renderHead:1806 → special, renderHead:1817 → special, renderHead:1827 → special, renderHead:1832 → special, renderHead:1850 → special, renderHead:1855 → special, renderHead:1861 → special, renderHead:1890 → special, renderHead:1905 → special, renderHead:1927 → special, mountCopy:2062 → special, drawCopy:2087 → special, renderHead:1768 → isMulti, renderHead:1770 → isMulti, renderHead:1778 → isMulti, renderHead:1850 → isMulti, renderHead:1877 → isMulti, renderHead:1878 → isMulti, renderHead:1879 → isMulti, renderHead:1926 → isMulti, renderHead:1927 → isMulti, copyShown:2046 → isMulti, drawCopy:2088 → isMulti, copyFresh:2186 → isMulti, renderHead:1766 → projectName, renderHead:1766 → projectName, renderHead:1772 → projectName, renderHead:1794 → projectName, drawCopy:2093 → projectName, renderHead:1744 → titleOf, renderHead:1745 → titleOf, renderHead:1766 → slug, renderHead:1766 → slug, renderHead:1754 → leads, renderHead:1877 → frozen, renderHead:1927 → frozen, renderHead:1814 → canSendNow, renderHead:1814 → activeTurn, renderHead:1818 → stopTurn, renderHead:1864 → verificationControl, renderHead:1843 → setGroup, renderHead:1726 → leadSession, renderHead:1923 → focusHead, renderHead:1923 → focusHead, renderHead:1923 → focusHead, renderHead:1924 → focusHead, renderHead:1872 → groupFocused, renderHead:1872 → setMenuOpen, load time:2074 → setMenuOpen |
| G05 → G04 | 23 | mountCopy:2066 → menuDot, renderHead:1794 → headControl, renderHead:1807 → headControl, renderHead:1818 → headControl, renderHead:1828 → headControl, renderHead:1852 → headControl, renderHead:1856 → headControl, renderHead:1866 → headControl, renderHead:1874 → headControl, renderHead:1875 → headControl, renderHead:1877 → headControl, renderHead:1885 → headControl, renderHead:1888 → headControl, renderHead:1894 → headControl, renderHead:1896 → headControl, renderHead:1901 → headControl, renderHead:1902 → headControl, renderHead:1910 → menuToggle, renderHead:1789 → archiveStatusNode, renderHead:1919 → loadFollows, renderHead:1729 → captureFollowFocus, renderHead:1918 → restoreFollowFocus, renderHead:1913 → renderFollowControls |
| G05 → G06 | 10 | drawCopy:2137 → copyWrite, drawCopy:2155 → copyWrite, copyShown:2046 → filesCount, mountCopy:2059 → filesCount, renderCopy:2079 → keepSheetFocus, mountCopy:2070 → setPanel, load time:2074 → setPanel, renderHead:1891 → archiveBusy, renderHead:1900 → archiveWarningsNode, renderHead:1851 → prLink |
| G05 → G10 | 1 | renderHead:1793 → galleryShortcut |
| G05 → G15 | 2 | renderHead:1775 → roundName, renderHead:1731 → headSignature |
| G05 → G16 | 2 | renderHead:1874 → poll, handoffAction:1944 → poll |
| G06 → G01 | 3 | behindSheet:2355 → $, acceptArchive:2488 → withArchiveFloor, acceptArchive:2488 → withArchiveFloor |
| G06 → G03 | 75 | fillFiles:2273 → el, fillFiles:2274 → el, fillFiles:2275 → el, fillFiles:2279 → el, fillFiles:2279 → el, fillFiles:2280 → el, fillFiles:2281 → el, fillFiles:2283 → el, fillFiles:2284 → el, fillFiles:2285 → el, fillFiles:2291 → el, fillFiles:2293 → el, fillFiles:2301 → el, fillFiles:2305 → el, fillFiles:2306 → el, fillFiles:2307 → el, fillFiles:2308 → el, fillFiles:2317 → el, fillFiles:2317 → el, fillFiles:2318 → el, fillFiles:2320 → el, fillFiles:2323 → el, fillFiles:2324 → el, fillFiles:2325 → el, fillFiles:2326 → el, fillFiles:2327 → el, fillFiles:2328 → el, fillFiles:2329 → el, archiveWarningsNode:2427 → el, archiveWarningsNode:2429 → el, prLink:2518 → el, branchFields:2531 → el, branchFields:2532 → el, buildBaseCard:2544 → el, buildBaseCard:2545 → el, buildBaseCard:2546 → el, buildBaseCard:2547 → el, buildBaseCard:2548 → el, buildBaseCard:2549 → el, stubField:2609 → el, stubField:2610 → el, buildBaseCard:2550 → button, sendArchive:2468 → showError, sendArchive:2470 → showError, acceptArchive:2489 → showError, sendArchive:2461 → post, retryBase:2597 → post, pictureList:2223 → thread, archiveFileState:2255 → thread, fillFiles:2271 → thread, fillFiles:2283 → thread, fillFiles:2288 → thread, fillFiles:2307 → thread, archiveWarnings:2420 → thread, doArchive:2450 → thread, doArchive:2451 → thread, reconcileArchiveRequest:2496 → thread, moveMergedConfirmToHeader:2507 → thread, moveMergedConfirmToHeader:2511 → thread, moveMergedConfirmToHeader:2511 → thread, renderBaseProblem:2559 → thread, retryBase:2585 → thread, moveMergedConfirmToHeader:2511 → special, baseMembers:2526 → isMulti, pictureList:2221 → isArtifact, moveMergedConfirmToHeader:2507 → frozen, renderBaseProblem:2562 → frozen, canEditStub:2606 → frozen, setPanel:2368 → focusHead, setPanel:2368 → focusHead, load time:2406 → focusHead, setPanel:2361 → setMenuOpen, load time:2406 → setMenuOpen, sendArchive:2468 → setMenuOpen, moveMergedConfirmToHeader:2511 → setMenuOpen |
| G06 → G05 | 9 | redrawArchive:2447 → renderHead, renderFiles:2339 → mountCopy, copyWrite:2198 → renderCopy, copyWrite:2209 → renderCopy, copyWrite:2205 → copyTake, copyWrite:2208 → copyErrorText, copyWrite:2210 → copyLoad, setPanel:2367 → copyFresh, copyWrite:2210 → copySchedule |
| G06 → G07 | 1 | sentList:2243 → sinceImport |
| G06 → G12 | 2 | fillFiles:2295 → popupClick, load time:2391 → closeMockups |
| G06 → G15 | 3 | fillFiles:2283 → roundName, fillFiles:2305 → roundName, redrawArchive:2447 → render |
| G06 → G16 | 2 | acceptArchive:2491 → poll, retryBase:2601 → poll |
| G07 → G01 | 8 | renderStubEditor:2639 → hasCredential, renderStubEditor:2639 → hasCredential, renderStubEditor:2680 → hasCredential, renderStubEditor:2680 → hasCredential, renderStubEditor:2680 → hasCredential, humanParts:3082 → hasCredential, renderStubEditor:2645 → stripCredentials, renderStubEditor:2646 → stripCredentials |
| G07 → G02 | 1 | renderStubEditor:2641 → makeDraftWarn |
| G07 → G03 | 74 | renderStubEditor:2617 → el, renderStubEditor:2618 → el, renderStubEditor:2620 → el, renderStubEditor:2621 → el, renderStubEditor:2622 → el, renderStubEditor:2623 → el, renderStubEditor:2629 → el, renderStubEditor:2662 → el, renderStubEditor:2663 → el, renderStubEditor:2666 → el, renderStubEditor:2670 → el, renderStub:2721 → el, renderStub:2725 → el, renderStub:2726 → el, renderStub:2730 → el, renderStub:2731 → el, renderStub:2740 → el, renderStub:2741 → el, renderStub:2742 → el, renderStub:2746 → el, renderStub:2750 → el, renderDead:2786 → el, renderDead:2787 → el, followUpDisclosure:2876 → el, followUpDisclosure:2884 → el, followUpDisclosure:2885 → el, followUpDisclosure:2887 → el, followUpDisclosure:2887 → el, followUpDisclosure:2888 → el, followUpDisclosure:2889 → el, followUpDisclosure:2889 → el, followUpDisclosure:2895 → el, followUpDisclosure:2895 → el, followUpDisclosure:2896 → el, renderStubEditor:2668 → button, renderStubEditor:2671 → button, renderStub:2748 → button, renderStub:2751 → button, renderStub:2753 → button, renderDead:2789 → button, openStub:2768 → showError, renderDead:2795 → showError, openStub:2763 → post, renderDead:2793 → post, renderStubEditor:2688 → put, renderStubEditor:2630 → thread, renderStubEditor:2631 → thread, renderStubEditor:2679 → thread, renderStub:2715 → thread, renderStub:2756 → thread, openStub:2768 → thread, renderDead:2772 → thread, sinceImport:2828 → thread, sinceImport:2829 → thread, cardHasTerminal:2903 → thread, cardSig:2906 → thread, humanMatchesText:2994 → thread, findWaitingIndex:3003 → thread, reconcilePending:3023 → thread, reconcilePending:3053 → thread, reconcilePending:3058 → thread, reconcilePending:3066 → thread, humanParts:3079 → thread, cardSig:2908 → planRoot, cardSig:2908 → isArtifact, cardSig:2908 → slug, renderDead:2778 → leads, renderDead:2782 → leads, reconcilePending:3014 → waitingEntries, reconcilePending:3040 → waitingEntries, renderDead:2781 → frozen, cardSig:2908 → frozen, renderDead:2775 → liveLead, renderDead:2782 → liveLead |
| G07 → G04 | 1 | renderDead:2773 → followUpdateOf |
| G07 → G06 | 12 | renderDead:2797 → archiveBusy, cardSig:2909 → archiveBusy, cardSig:2911 → archiveBusy, renderStub:2735 → prLink, renderStub:2756 → baseMembers, renderStubEditor:2631 → branchFields, renderStub:2717 → dropFields, renderStub:2723 → canEditStub, renderStub:2753 → canEditStub, renderStubEditor:2703 → stubDirty, renderStubEditor:2626 → stubField, renderStubEditor:2627 → stubField |
| G07 → G09 | 1 | cardSig:2913 → privateEntryCardSig |
| G07 → G10 | 2 | renderDead:2792 → press, cardSig:2908 → mergedRepos |
| G07 → G15 | 1 | cardSig:2909 → savedLists |
| G07 → G16 | 6 | renderStubEditor:2671 → poll, renderStubEditor:2691 → poll, renderStubEditor:2704 → poll, openStub:2765 → poll, openStub:2767 → poll, renderDead:2793 → poll |
| G08 → G01 | 3 | renderChat:3097 → comparisonOf, renderChat:3115 → comparisonOf, renderChat:3273 → installView |
| G08 → G03 | 92 | renderChat:3122 → el, renderChat:3123 → el, renderChat:3123 → el, renderChat:3197 → el, renderChat:3199 → el, renderChat:3220 → el, renderChat:3222 → el, renderChat:3223 → el, renderChat:3228 → el, renderChat:3229 → el, renderChat:3235 → el, renderChat:3236 → el, renderChat:3241 → el, renderChat:3243 → el, renderChat:3245 → el, renderChat:3248 → el, renderChat:3250 → el, renderChat:3278 → el, renderChat:3287 → el, renderChat:3296 → el, renderChat:3296 → el, renderChat:3297 → el, renderChat:3302 → el, renderChat:3303 → el, renderChat:3304 → el, renderChat:3319 → el, renderChat:3320 → el, renderChat:3325 → el, renderChat:3327 → el, renderChat:3327 → el, renderChat:3328 → el, renderChat:3330 → el, buildPendingEntries:3455 → el, buildPendingEntries:3457 → el, buildPendingEntries:3458 → el, buildPendingEntries:3459 → el, buildPendingEntries:3460 → el, buildPendingEntries:3465 → el, archivedQueueEntries:3495 → el, archivedQueueEntries:3497 → el, archivedQueueEntries:3498 → el, renderChat:3256 → button, renderChat:3259 → button, renderChat:3261 → button, renderChat:3264 → button, renderChat:3271 → button, buildPendingEntries:3462 → button, buildPendingEntries:3463 → button, refreshPendingBubbles:3509 → chatPlace, refreshPendingBubbles:3555 → restorePlace, renderChat:3098 → thread, renderChat:3102 → thread, renderChat:3102 → thread, renderChat:3103 → thread, renderChat:3117 → thread, renderChat:3117 → thread, renderChat:3117 → thread, renderChat:3117 → thread, renderChat:3123 → thread, renderChat:3216 → thread, renderChat:3227 → thread, renderChat:3227 → thread, renderChat:3227 → thread, renderChat:3253 → thread, renderChat:3282 → thread, renderChat:3282 → thread, renderChat:3282 → thread, renderChat:3311 → thread, renderChat:3313 → thread, renderChat:3315 → thread, renderChat:3317 → thread, renderChat:3324 → thread, renderChat:3324 → thread, renderChat:3328 → thread, renderChat:3328 → thread, renderChat:3328 → thread, buildPendingEntries:3438 → thread, buildPendingEntries:3439 → thread, buildPendingEntries:3439 → thread, buildPendingEntries:3441 → thread, buildPendingEntries:3444 → thread, buildPendingEntries:3445 → thread, buildPendingEntries:3453 → thread, buildPendingEntries:3453 → thread, buildPendingEntries:3468 → thread, buildPendingEntries:3468 → thread, buildPendingEntries:3468 → thread, archivedQueueEntries:3476 → thread, buildPendingEntries:3423 → waitingEntries, renderChat:3217 → frozen, renderChat:3253 → frozen, buildPendingEntries:3422 → leadSession |
| G08 → G04 | 1 | buildPendingEntries:3437 → followUpdateOf |
| G08 → G06 | 1 | renderChat:3142 → sentAvailable |
| G08 → G07 | 23 | renderChat:3108 → fallbackTimeline, renderChat:3097 → sinceImport, renderChat:3108 → sinceImport, renderChat:3109 → pinnedIds, renderChat:3159 → cardSig, renderChat:3337 → reconcile, renderChat:3198 → agentName, buildPendingEntries:3456 → agentName, archivedQueueEntries:3496 → agentName, buildPendingEntries:3444 → pendingText, archivedQueueEntries:3485 → pendingText, buildPendingEntries:3430 → findWaitingIndex, renderChat:3107 → reconcilePending, renderChat:3167 → humanParts, renderChat:3195 → humanParts, renderChat:3196 → itemSig, renderChat:3286 → itemSig, renderChat:3295 → itemSig, renderChat:3301 → itemSig, renderChat:3312 → itemSig, renderChat:3314 → itemSig, renderChat:3316 → itemSig, renderChat:3318 → itemSig |
| G08 → G09 | 14 | renderChat:3282 → attachedRow, buildPendingEntries:3468 → attachedRow, archivedQueueEntries:3502 → attachedRow, buildPendingEntries:3462 → sendNow, buildPendingEntries:3463 → takeBack, renderChat:3259 → copyPrivateSecretCode, renderChat:3261 → copyPrivateSecretCode, renderChat:3241 → formatPrivateExpiry, renderChat:3243 → formatPrivateExpiry, renderChat:3245 → formatPrivateExpiry, renderChat:3242 → isEligiblePrivateRequest, renderChat:3214 → privateEntryCardSig, renderChat:3264 → openPrivateSecretForm, renderChat:3256 → openPrivateEntry |
| G08 → G10 | 6 | renderChat:3238 → buildPrivateEntryPanel, renderChat:3259 → live, renderChat:3261 → live, renderChat:3137 → gallerySignature, renderChat:3137 → renderGallery, renderChat:3148 → memberOf |
| G08 → G11 | 1 | renderChat:3143 → renderComparison |
| G08 → G12 | 1 | renderChat:3148 → renderMockupReply |
| G08 → G14 | 1 | renderChat:3154 → renderCard |
| G08 → G15 | 3 | refreshPendingBubbles:3556 → markVisibleNotices, refreshPendingBubbles:3559 → syncQueuedNote, renderChat:3275 → render |
| G08 → G17 | 1 | refreshPendingBubbles:3557 → syncJump |
| G09 → G01 | 5 | showTakeBackNote:3646 → $, showTakeBackNote:3647 → $, load time:3649 → $, restoreTakenBack:3662 → writeDraft, restoreTakenBack:3661 → sizeMsg |
| G09 → G02 | 6 | restoreTakenBack:3662 → syncComposerGuard, takeBack:3689 → newEntryId, takeBack:3683 → applyPlSnapshot, takeBack:3694 → applyPlSnapshot, takeBack:3700 → applyPlSnapshot, takeBack:3696 → acknowledgePlTakeBack |
| G09 → G03 | 23 | attachedRow:3566 → el, attachedRow:3575 → el, attachedRow:3577 → el, attachedRow:3579 → el, sendNow:3618 → showError, sendNow:3621 → showError, sendNow:3631 → showError, sendNow:3613 → post, takeBack:3684 → post, takeBack:3727 → post, sudoPress:3757 → post, privateSecretPress:3775 → post, humanCount:3590 → thread, restoreTakenBack:3657 → thread, restoreTakenBack:3663 → thread, takeBack:3675 → thread, isEligiblePrivateRequest:3823 → thread, schedulePrivateEntryExpiry:3894 → thread, restoreTakenBack:3657 → special, restoreTakenBack:3663 → special, isEligiblePrivateRequest:3823 → frozen, schedulePrivateEntryExpiry:3894 → frozen, sendNow:3596 → leadSession |
| G09 → G06 | 1 | attachedRow:3571 → archiveFileState |
| G09 → G07 | 7 | humanCount:3591 → sinceImport, currentPrivateSecretCard:3818 → sinceImport, isEligiblePrivateRequest:3824 → sinceImport, humanCount:3590 → pendingText, humanCount:3591 → humanMatchesText, sendNow:3626 → reconcilePending, sendNow:3639 → reconcilePending |
| G09 → G08 | 1 | sendNow:3640 → refreshPendingBubbles |
| G09 → G15 | 28 | sendNow:3611 → render, takeBack:3677 → render, takeBack:3719 → render, takeBack:3724 → render, takeBack:3745 → render, sudoPress:3755 → render, sudoPress:3765 → render, privateSecretPress:3773 → render, privateSecretPress:3783 → render, copyPrivateSecretCode:3793 → render, copyPrivateSecretCode:3796 → render, copyPrivateSecretCode:3800 → render, schedulePrivateEntryExpiry:3910 → render, openPrivateSecretForm:3918 → render, openPrivateSecretForm:3924 → render, openPrivateSecretForm:3939 → render, closePrivateSecretForm:3945 → render, savePrivateSecretForm:3953 → render, savePrivateSecretForm:3959 → render, savePrivateSecretForm:3967 → render, savePrivateSecretForm:3973 → render, removePrivateSecretForm:3981 → render, removePrivateSecretForm:3987 → render, removePrivateSecretForm:3995 → render, removePrivateSecretForm:4001 → render, openPrivateEntry:4008 → render, openPrivateEntry:4014 → render, openPrivateEntry:4024 → render |
| G09 → G16 | 7 | sendNow:3637 → poll, takeBack:3707 → poll, takeBack:3736 → poll, sudoPress:3760 → poll, privateSecretPress:3777 → poll, restoreTakenBack:3669 → saveDraftFiles, restoreTakenBack:3669 → renderAttachments |
| G10 → G01 | 6 | pickedLabel:4214 → choices, ownWords:4258 → hasCredential, ownWords:4261 → hasCredential, ownWords:4263 → hasCredential, ownWords:4254 → stripCredentials, ownWords:4286 → stripCredentials |
| G10 → G02 | 1 | ownWords:4267 → makeDraftWarn |
| G10 → G03 | 82 | commandPress:4127 → refreshCommandCards, commandPress:4145 → refreshCommandCards, buildPrivateEntryPanel:4040 → el, buildPrivateEntryPanel:4043 → el, buildPrivateEntryPanel:4045 → el, buildPrivateEntryPanel:4046 → el, buildPrivateEntryPanel:4049 → el, buildPrivateEntryPanel:4050 → el, buildPrivateEntryPanel:4051 → el, buildPrivateEntryPanel:4055 → el, buildPrivateEntryPanel:4057 → el, buildPrivateEntryPanel:4072 → el, buildPrivateEntryPanel:4076 → el, buildPrivateEntryPanel:4077 → el, buildPrivateEntryPanel:4082 → el, buildPrivateEntryPanel:4093 → el, buildPrivateEntryPanel:4094 → el, buildPrivateEntryPanel:4096 → el, buildPrivateEntryPanel:4097 → el, buildPrivateEntryPanel:4098 → el, buildPrivateEntryPanel:4106 → el, buildPrivateEntryPanel:4107 → el, buildPrivateEntryPanel:4108 → el, buildPrivateEntryPanel:4109 → el, answeredTag:4221 → el, ownWords:4249 → el, ownWords:4250 → el, head:4304 → el, head:4305 → el, seal:4307 → el, prRows:4325 → el, prRows:4329 → el, prRows:4330 → el, prRows:4331 → el, prRows:4332 → el, prRows:4335 → el, prRows:4341 → el, renderGallery:4390 → el, renderGallery:4392 → el, renderGallery:4393 → el, renderGallery:4394 → el, renderGallery:4395 → el, renderGallery:4396 → el, renderGallery:4397 → el, renderGallery:4398 → el, renderGallery:4399 → el, renderGallery:4402 → el, renderGallery:4402 → el, renderGallery:4403 → el, renderGallery:4404 → el, renderGallery:4404 → el, renderGallery:4404 → el, renderGallery:4406 → el, populateGallery:4452 → el, populateGallery:4455 → el, populateGallery:4456 → el, populateGallery:4457 → el, populateGallery:4459 → el, populateGallery:4461 → el, buildPrivateEntryPanel:4078 → button, buildPrivateEntryPanel:4080 → button, buildPrivateEntryPanel:4082 → button, buildPrivateEntryPanel:4100 → button, ownWords:4256 → button, galleryShortcut:4382 → button, renderGallery:4400 → button, renderGallery:4401 → button, populateGallery:4453 → button, populateGallery:4463 → button, answeredTag:4244 → icon, seal:4307 → icon, prRows:4333 → safeUrl, commandPress:4131 → post, press:4161 → post, press:4182 → post, dismissCard:4200 → post, mergedRepos:4316 → thread, mergedRepos:4318 → thread, prRows:4328 → thread, keyName:4352 → thread, keyName:4353 → isMulti, memberOf:4501 → isArtifact |
| G10 → G04 | 1 | galleryShortcut:4382 → headControl |
| G10 → G07 | 1 | answeredTag:4242 → agentName |
| G10 → G09 | 8 | buildPrivateEntryPanel:4032 → privateSecretData, buildPrivateEntryPanel:4030 → isEligiblePrivateRequest, buildPrivateEntryPanel:4091 → readPrivateEntry, load time:4118 → syncDeferredPrivateSecretCards, buildPrivateEntryPanel:4100 → openPrivateSecretForm, buildPrivateEntryPanel:4080 → closePrivateSecretForm, buildPrivateEntryPanel:4087 → savePrivateSecretForm, buildPrivateEntryPanel:4082 → removePrivateSecretForm |
| G10 → G12 | 1 | galleryShortcut:4382 → openMockups |
| G10 → G14 | 1 | populateGallery:4478 → renderCard |
| G10 → G15 | 10 | load time:4119 → render, askToRun:4150 → render, press:4159 → render, press:4169 → render, press:4175 → render, press:4179 → render, press:4180 → render, press:4194 → render, dismissCard:4209 → render, keyName:4359 → render |
| G10 → G16 | 5 | commandPress:4132 → poll, commandPress:4136 → poll, press:4173 → poll, press:4193 → poll, dismissCard:4208 → poll |
| G11 → G01 | 1 | replyByline:4969 → focusChatTarget |
| G11 → G03 | 63 | chip:4544 → el, buildGroup:4552 → el, buildGroup:4555 → el, buildGroup:4555 → el, buildGroup:4555 → el, buildGroup:4555 → el, buildGroup:4556 → el, buildGroup:4558 → el, buildGroup:4559 → el, buildGroup:4560 → el, buildGroup:4562 → el, buildGroup:4563 → el, buildGroup:4564 → el, buildGroup:4565 → el, buildGroup:4566 → el, buildGroup:4567 → el, buildGroup:4603 → el, buildGroup:4606 → el, buildGroup:4607 → el, buildGroup:4607 → el, buildGroup:4645 → el, buildGroup:4647 → el, renderComparison:4714 → el, renderComparison:4715 → el, renderComparison:4715 → el, renderComparison:4715 → el, renderComparison:4717 → el, renderComparison:4719 → el, renderComparison:4722 → el, renderComparison:4722 → el, renderComparison:4723 → el, renderComparison:4724 → el, renderComparison:4725 → el, renderComparison:4727 → el, renderComparison:4727 → el, renderComparison:4728 → el, renderComparison:4728 → el, renderComparison:4728 → el, renderComparison:4730 → el, renderComparison:4761 → el, renderComparison:4761 → el, renderComparison:4762 → el, renderComparison:4762 → el, renderComparison:4763 → el, renderComparison:4773 → el, renderComparison:4825 → el, renderComparison:4833 → el, renderComparison:4837 → el, renderComparison:4845 → el, renderComparison:4907 → el, renderComparison:4916 → el, renderComparison:4917 → el, renderComparison:4917 → el, replyByline:4965 → el, replyByline:4966 → el, replyByline:4966 → el, buildGroup:4604 → button, renderComparison:4777 → button, renderComparison:4908 → button, replyByline:4969 → button, renderComparison:4849 → spotButton, renderComparison:4842 → thread, renderComparison:4842 → planRoot |
| G11 → G06 | 2 | renderComparison:4828 → sentName, renderComparison:4871 → sentAvailable |
| G11 → G10 | 3 | sourceVersion:4514 → setLabel, sourceVersion:4516 → setLabel, replyEyebrow:4950 → versionName |
| G11 → G12 | 4 | buildGroup:4659 → popupClick, renderComparison:4830 → popupClick, renderComparison:4838 → popupClick, renderComparison:4847 → popupClick |
| G11 → G14 | 1 | buildGroup:4650 → renderCard |
| G12 → G01 | 1 | openMockups:5197 → $ |
| G12 → G03 | 72 | openMockups:5196 → applySideCollapsed, renderMockupReply:4976 → el, renderMockupReply:4978 → el, renderMockupReply:4985 → el, renderMockupReply:4988 → el, renderMockupReply:4988 → el, renderMockupReply:4989 → el, renderMockupReply:4990 → el, renderMockupReply:4992 → el, renderMockupReply:4993 → el, renderMockupReply:4995 → el, renderMockupReply:4996 → el, renderMockupReply:4997 → el, renderMockupReply:5012 → el, renderMockupReply:5014 → el, renderMockupReply:5021 → el, openMockups:5170 → el, openMockups:5171 → el, openMockups:5172 → el, openMockups:5173 → el, openMockups:5174 → el, openMockups:5175 → el, openMockups:5176 → el, openMockups:5183 → el, openMockups:5183 → el, openMockups:5186 → el, openMockups:5187 → el, openMockups:5189 → el, openMockups:5190 → el, openMockups:5201 → el, openMockups:5202 → el, openMockups:5205 → el, openMockups:5207 → el, openMockups:5211 → el, openMockups:5212 → el, openMockups:5213 → el, openMockups:5215 → el, openMockups:5216 → el, openMockups:5218 → el, paintTool:5320 → el, paintTool:5320 → el, updateOverlay:5411 → el, updateOverlay:5412 → el, updateOverlay:5433 → el, updateOverlay:5436 → el, updateOverlay:5436 → el, updateOverlay:5437 → el, updateOverlay:5439 → el, updateOverlay:5441 → el, renderMockupReply:4981 → button, openMockups:5178 → button, openMockups:5180 → button, openMockups:5182 → button, openMockups:5191 → button, openMockups:5192 → button, openMockups:5206 → button, openMockups:5208 → button, openMockups:5209 → button, updateOverlay:5434 → button, updateOverlay:5443 → button, openMockups:5168 → chatPlace, closeMockups:5273 → restorePlace, popupDeps:5307 → sendAsUser, popupDeps:5302 → thread, popupDeps:5302 → thread, popupDeps:5302 → planRoot, heldCard:5089 → isArtifact, popupDeps:5305 → cantSendWhy, openMockups:5199 → focusHead, closeMockups:5281 → focusHead, closeMockups:5289 → focusHead, closeMockups:5296 → focusHead |
| G12 → G06 | 4 | openMockups:5166 → behindSheet, openMockups:5228 → behindSheet, openMockups:5194 → setPanel, closeMockups:5285 → setPanel |
| G12 → G07 | 1 | popupGone:5096 → fallbackTimeline |
| G12 → G10 | 18 | updateOverlay:5439 → historyDate, updateOverlay:5352 → setLabel, updateOverlay:5355 → setLabel, updateOverlay:5397 → setLabel, updateOverlay:5383 → changedOf, updateOverlay:5397 → changedOf, renderMockupReply:5006 → memberOf, renderApprovalGroup:5057 → memberOf, popupResolve:5119 → memberOf, updateOverlay:5400 → memberOf, paintTool:5330 → versionAt, renderMockupReply:4989 → versionName, approvalLabel:5032 → versionName, approvalLabel:5036 → versionName, approvalStatus:5045 → versionName, updateOverlay:5355 → versionName, updateOverlay:5355 → versionName, updateOverlay:5432 → versionName |
| G12 → G11 | 17 | paintTool:5321 → sourceVersion, updateOverlay:5385 → sourceVersion, updateOverlay:5388 → sourceVersion, renderMockupReply:4996 → screenRows, renderMockupReply:5006 → screenRows, paintTool:5317 → screenRows, renderMockupReply:5013 → chip, renderMockupReply:5017 → chip, renderApprovalGroup:5063 → chip, updateOverlay:5386 → chip, updateOverlay:5390 → chip, renderMockupReply:5003 → buildGroup, renderApprovalGroup:5052 → buildGroup, updateOverlay:5399 → buildGroup, renderMockupReply:5006 → replyEyebrow, renderMockupReply:5007 → replyScope, renderMockupReply:4977 → replyByline |
| G12 → G15 | 1 | popupDeps:5309 → render |
| G12 → G16 | 1 | popupDeps:5310 → poll |
| G13 → G03 | 2 | approvalAnswers:5457 → button, approvalAnswers:5459 → icon |
| G13 → G10 | 2 | approvalAnswers:5457 → press, approvalAnswers:5457 → live |
| G13 → G12 | 1 | approvalAnswers:5457 → approvalClosed |
| G14 → G01 | 1 | renderCard:5523 → choices |
| G14 → G03 | 379 | renderCard:5466 → el, renderCard:5476 → el, renderCard:5479 → el, renderCard:5482 → el, renderCard:5484 → el, renderCard:5486 → el, renderCard:5487 → el, renderCard:5492 → el, renderCard:5502 → el, renderCard:5504 → el, renderCard:5506 → el, renderCard:5508 → el, renderCard:5509 → el, renderCard:5512 → el, renderCard:5518 → el, renderCard:5519 → el, renderCard:5520 → el, renderCard:5522 → el, renderCard:5540 → el, renderCard:5541 → el, renderCard:5545 → el, renderCard:5547 → el, renderCard:5548 → el, renderCard:5557 → el, renderCard:5570 → el, renderCard:5571 → el, renderCard:5573 → el, renderCard:5581 → el, renderCard:5586 → el, renderCard:5595 → el, renderCard:5597 → el, renderCard:5599 → el, renderCard:5601 → el, renderCard:5606 → el, renderCard:5609 → el, renderCard:5615 → el, renderCard:5618 → el, renderCard:5620 → el, renderCard:5621 → el, renderCard:5634 → el, renderCard:5635 → el, renderCard:5638 → el, renderCard:5639 → el, renderCard:5640 → el, renderCard:5653 → el, renderCard:5655 → el, renderCard:5658 → el, renderCard:5662 → el, renderCard:5663 → el, renderCard:5664 → el, renderCard:5665 → el, renderCard:5665 → el, renderCard:5671 → el, renderCard:5672 → el, renderCard:5677 → el, renderCard:5679 → el, renderCard:5680 → el, renderCard:5681 → el, renderCard:5682 → el, renderCard:5684 → el, renderCard:5685 → el, renderCard:5685 → el, renderCard:5691 → el, renderCard:5692 → el, renderCard:5693 → el, renderCard:5694 → el, renderCard:5695 → el, renderCard:5696 → el, renderCard:5710 → el, renderCard:5712 → el, renderCard:5714 → el, renderCard:5718 → el, renderCard:5719 → el, renderCard:5722 → el, renderCard:5724 → el, renderCard:5725 → el, renderCard:5741 → el, renderCard:5748 → el, renderCard:5749 → el, renderCard:5750 → el, renderCard:5751 → el, renderCard:5751 → el, renderCard:5765 → el, renderCard:5774 → el, renderCard:5775 → el, renderCard:5776 → el, renderCard:5776 → el, renderCard:5777 → el, renderCard:5780 → el, renderCard:5791 → el, renderCard:5792 → el, renderCard:5796 → el, renderCard:5797 → el, renderCard:5803 → el, renderCard:5803 → el, renderCard:5808 → el, renderCard:5816 → el, renderCard:5826 → el, renderCard:5835 → el, renderCard:5838 → el, renderCard:5849 → el, renderCard:5849 → el, renderCard:5860 → el, renderCard:5881 → el, renderCard:5885 → el, renderCard:5888 → el, renderCard:5889 → el, renderCard:5890 → el, renderCard:5890 → el, renderCard:5893 → el, renderCard:5901 → el, renderCard:5901 → el, renderCard:5909 → el, renderCard:5909 → el, renderCard:5911 → el, renderCard:5913 → el, renderCard:5916 → el, renderCard:5922 → el, renderCard:5923 → el, renderCard:5923 → el, renderCard:5927 → el, renderCard:5932 → el, renderCard:5933 → el, renderCard:5940 → el, renderCard:5941 → el, renderCard:5952 → el, renderCard:5953 → el, renderCard:5956 → el, renderCard:5958 → el, renderCard:5959 → el, renderCard:5961 → el, renderCard:5967 → el, renderCard:5968 → el, renderCard:5970 → el, renderCard:5972 → el, renderCard:5973 → el, renderCard:5974 → el, renderCard:5976 → el, renderCard:5977 → el, renderCard:5989 → el, renderCard:5990 → el, renderCard:5993 → el, renderCard:5994 → el, renderCard:6003 → el, renderCard:6012 → el, renderCard:6013 → el, renderCard:6014 → el, renderCard:6023 → el, renderCard:6024 → el, renderCard:6040 → el, renderCard:6051 → el, renderCard:6052 → el, renderCard:6053 → el, renderCard:6058 → el, renderCard:6062 → el, renderCard:6063 → el, renderCard:6063 → el, renderCard:6065 → el, renderCard:6066 → el, renderCard:6066 → el, renderCard:6067 → el, renderCard:6077 → el, renderCard:6081 → el, renderCard:6082 → el, renderCard:6083 → el, renderCard:6085 → el, renderCard:6086 → el, renderCard:6094 → el, renderCard:6095 → el, renderCard:6105 → el, renderCard:6106 → el, renderCard:6107 → el, renderCard:6108 → el, renderCard:6111 → el, renderCard:6112 → el, renderCard:6113 → el, renderCard:6114 → el, renderCard:6115 → el, renderCard:6116 → el, renderCard:6121 → el, renderCard:6123 → el, renderCard:6132 → el, renderCard:6134 → el, renderCard:6136 → el, renderCard:6137 → el, renderCard:6138 → el, renderCard:6140 → el, renderCard:6142 → el, renderCard:6144 → el, renderCard:6146 → el, renderCard:6156 → el, renderCard:6157 → el, renderCard:6158 → el, renderCard:6159 → el, renderCard:6160 → el, renderCard:6161 → el, renderCard:6166 → el, renderCard:6170 → el, renderCard:6180 → el, renderCard:6181 → el, renderCard:6192 → el, renderCard:6193 → el, renderCard:6196 → el, renderCard:6197 → el, renderCard:6199 → el, renderCard:6201 → el, renderCard:6203 → el, renderCard:6205 → el, renderCard:6207 → el, renderCard:6209 → el, renderCard:6211 → el, renderCard:6212 → el, renderCard:6228 → el, renderCard:6229 → el, renderCard:6235 → el, renderCard:6239 → el, renderCard:6240 → el, renderCard:6244 → el, renderCard:6250 → el, renderCard:6251 → el, renderCard:6257 → el, renderCard:6260 → el, renderCard:6264 → el, renderCard:6270 → el, renderCard:6271 → el, renderCard:6272 → el, renderCard:6274 → el, renderCard:6275 → el, renderCard:6279 → el, renderCard:6291 → el, renderCard:6292 → el, renderCard:6293 → el, renderCard:6295 → el, renderCard:6297 → el, renderCard:6300 → el, renderCard:6301 → el, renderCard:6302 → el, renderCard:6313 → el, renderCard:6314 → el, renderCard:6315 → el, renderCard:6316 → el, renderCard:6317 → el, renderCard:6318 → el, renderCard:6323 → el, renderCard:6324 → el, renderCard:6325 → el, renderCard:6326 → el, renderCard:6327 → el, renderCard:6334 → el, renderCard:6336 → el, renderCard:6339 → el, renderCard:6371 → el, renderCard:6372 → el, renderCard:6373 → el, renderCard:6374 → el, renderCard:6375 → el, renderCard:6387 → el, renderCard:5513 → button, renderCard:5524 → button, renderCard:5550 → button, renderCard:5558 → button, renderCard:5593 → button, renderCard:5624 → button, renderCard:5643 → button, renderCard:5667 → button, renderCard:5673 → button, renderCard:5676 → button, renderCard:5734 → button, renderCard:5756 → button, renderCard:5793 → button, renderCard:5810 → button, renderCard:5812 → button, renderCard:5814 → button, renderCard:5820 → button, renderCard:5827 → button, renderCard:5828 → button, renderCard:5845 → button, renderCard:5846 → button, renderCard:5852 → button, renderCard:5854 → button, renderCard:5862 → button, renderCard:5870 → button, renderCard:5871 → button, renderCard:5960 → button, renderCard:5981 → button, renderCard:6004 → button, renderCard:6005 → button, renderCard:6128 → button, renderCard:6129 → button, renderCard:6171 → button, renderCard:6172 → button, renderCard:6174 → button, renderCard:6175 → button, renderCard:6176 → button, renderCard:6184 → button, renderCard:6185 → button, renderCard:6186 → button, renderCard:6194 → button, renderCard:6345 → button, renderCard:6348 → button, renderCard:6350 → button, renderCard:6353 → button, renderCard:6359 → button, renderCard:6360 → button, renderCard:5929 → threadLinkRow, renderCard:5935 → threadLinkRow, renderCard:5518 → icon, renderCard:5526 → icon, renderCard:5596 → icon, renderCard:5626 → icon, renderCard:5645 → icon, renderCard:5738 → icon, renderCard:5764 → icon, renderCard:5839 → icon, renderCard:5942 → icon, renderCard:5487 → prose, renderCard:5490 → prose, renderCard:5521 → prose, renderCard:5800 → prose, renderCard:5902 → prose, renderCard:5917 → prose, renderCard:6093 → prose, renderCard:5493 → safeUrl, renderCard:5840 → safeUrl, renderCard:5943 → safeUrl, renderCard:6035 → spotButton, renderCard:6074 → spotButton, renderCard:5470 → thread, renderCard:5501 → thread, renderCard:5540 → thread, renderCard:5549 → thread, renderCard:5550 → thread, renderCard:5667 → thread, renderCard:5676 → thread, renderCard:5812 → thread, renderCard:5814 → thread, renderCard:5820 → thread, renderCard:5827 → thread, renderCard:5828 → thread, renderCard:5859 → thread, renderCard:5861 → thread, renderCard:5861 → thread, renderCard:5880 → thread, renderCard:5881 → thread, renderCard:5881 → thread, renderCard:5960 → thread, renderCard:5999 → thread, renderCard:5999 → thread, renderCard:6019 → thread, renderCard:6022 → thread, renderCard:6022 → thread, renderCard:6022 → thread, renderCard:6023 → thread, renderCard:6024 → thread, renderCard:6024 → thread, renderCard:6027 → thread, renderCard:6027 → thread, renderCard:6043 → thread, renderCard:6048 → thread, renderCard:6054 → thread, renderCard:6067 → thread, renderCard:6069 → thread, renderCard:6070 → thread, renderCard:6070 → thread, renderCard:6074 → thread, renderCard:6128 → thread, renderCard:6129 → thread, renderCard:6168 → thread, renderCard:6183 → thread, renderCard:6191 → thread, renderCard:6341 → thread, renderCard:6027 → planRoot, renderCard:6070 → planRoot, renderCard:6393 → isArtifact, renderCard:5470 → frozen, renderCard:5812 → frozen, renderCard:5814 → frozen, renderCard:6341 → frozen, renderCard:6393 → frozen |
| G14 → G06 | 19 | renderCard:6058 → imageHref, renderCard:6065 → imageHref, renderCard:6014 → pictureHref, renderCard:6072 → pictureHref, renderCard:5574 → docHref, renderCard:6082 → humanSize, renderCard:6058 → sentUrl, renderCard:6086 → sentUrl, renderCard:6058 → sentImageLink, renderCard:6065 → sentImageLink, renderCard:6052 → sentAvailable, renderCard:6065 → sentAvailable, renderCard:6083 → sentAvailable, renderCard:6049 → previewAvailable, renderCard:6085 → sentPreview, renderCard:5812 → archiveBusy, renderCard:5844 → archiveBusy, renderCard:5878 → archiveBusy, renderCard:5850 → archiveWarningsNode |
| G14 → G07 | 5 | renderCard:5601 → followUpConsequence, renderCard:5605 → followUpReuseNote, renderCard:5607 → followUpDisclosure, renderCard:5815 → cardHasTerminal, renderCard:6384 → agentName |
| G14 → G09 | 10 | renderCard:6128 → sudoPress, renderCard:6129 → sudoPress, renderCard:6359 → privateSecretPress, renderCard:6360 → privateSecretPress, renderCard:6348 → copyPrivateSecretCode, renderCard:6350 → copyPrivateSecretCode, renderCard:6318 → formatPrivateExpiry, renderCard:6327 → formatPrivateExpiry, renderCard:6353 → openPrivateSecretForm, renderCard:6345 → openPrivateEntry |
| G14 → G10 | 87 | renderCard:6311 → buildPrivateEntryPanel, renderCard:6171 → commandPress, renderCard:6175 → commandPress, renderCard:6176 → commandPress, renderCard:6184 → commandPress, renderCard:6185 → commandPress, renderCard:6186 → commandPress, renderCard:6194 → commandPress, renderCard:6172 → askToRun, renderCard:6174 → askToRun, renderCard:5513 → press, renderCard:5525 → press, renderCard:5550 → press, renderCard:5593 → press, renderCard:5624 → press, renderCard:5643 → press, renderCard:5667 → press, renderCard:5673 → press, renderCard:5676 → press, renderCard:5793 → press, renderCard:5810 → press, renderCard:5812 → press, renderCard:5814 → press, renderCard:5827 → press, renderCard:5828 → press, renderCard:5870 → press, renderCard:5960 → press, renderCard:6004 → press, renderCard:6005 → press, renderCard:5820 → dismissCard, renderCard:6385 → answeredTag, renderCard:5587 → ownWords, renderCard:5610 → ownWords, renderCard:5882 → ownWords, renderCard:5537 → head, renderCard:5569 → head, renderCard:5614 → head, renderCard:5633 → head, renderCard:5788 → head, renderCard:5834 → head, renderCard:5900 → head, renderCard:6091 → head, renderCard:6092 → head, renderCard:6103 → head, renderCard:6155 → head, renderCard:5654 → seal, renderCard:5912 → seal, renderCard:5483 → prNumber, renderCard:5492 → prNumber, renderCard:5483 → prLabel, renderCard:5838 → prLabel, renderCard:5926 → prRows, renderCard:5616 → keyName, renderCard:6370 → keyName, renderCard:5513 → live, renderCard:5525 → live, renderCard:5550 → live, renderCard:5593 → live, renderCard:5624 → live, renderCard:5643 → live, renderCard:5667 → live, renderCard:5673 → live, renderCard:5676 → live, renderCard:5793 → live, renderCard:5810 → live, renderCard:5812 → live, renderCard:5814 → live, renderCard:5820 → live, renderCard:5827 → live, renderCard:5828 → live, renderCard:5870 → live, renderCard:5960 → live, renderCard:6004 → live, renderCard:6005 → live, renderCard:6128 → live, renderCard:6129 → live, renderCard:6171 → live, renderCard:6175 → live, renderCard:6176 → live, renderCard:6184 → live, renderCard:6185 → live, renderCard:6186 → live, renderCard:6194 → live, renderCard:6348 → live, renderCard:6350 → live, renderCard:6359 → live, renderCard:6360 → live |
| G14 → G12 | 5 | renderCard:5587 → approvalClosed, renderCard:5580 → renderApprovalGroup, renderCard:6016 → popupClick, renderCard:6054 → popupClick, renderCard:6073 → popupClick |
| G14 → G13 | 1 | renderCard:5582 → approvalAnswers |
| G14 → G15 | 25 | renderCard:5713 → progressWords, renderCard:5476 → roundName, renderCard:5482 → roundName, renderCard:5881 → sentence, renderCard:5506 → nextRoundWords, renderCard:5860 → nextRoundWords, renderCard:5536 → deferredLabel, renderCard:5745 → deferredLabel, renderCard:5537 → things, renderCard:5862 → savedLists, renderCard:5884 → savedLists, renderCard:5537 → savedListTitle, renderCard:5888 → savedListTitle, renderCard:5540 → savedListWords, renderCard:5889 → savedListWords, renderCard:5565 → savedListActions, renderCard:5892 → savedListActions, renderCard:5561 → render, renderCard:5732 → render, renderCard:5759 → render, renderCard:5855 → render, renderCard:5865 → render, renderCard:5872 → render, renderCard:5983 → render, renderCard:5984 → render |
| G15 → G01 | 18 | load time:6518 → $, markVisibleNotices:6736 → $, syncComposerControls:6749 → $, syncComposerControls:6751 → $, syncComposerControls:6752 → $, syncComposerControls:6755 → $, syncComposerControls:6756 → $, syncComposerControls:6757 → $, render:6851 → $, render:6855 → $, render:6855 → $, render:6809 → sizeMsg, syncCompactNotices:6676 → projectedNotices, syncCompactNotices:6681 → updateOlderButton, syncCompactNotices:6726 → updateOlderButton, syncCompactNotices:6685 → compactPage, syncCompactNotices:6700 → compactPage, syncCompactNotices:6713 → installView |
| G15 → G02 | 1 | syncComposerControls:6746 → syncComposerGuard |
| G15 → G03 | 104 | render:6807 → applyListCollapsed, savedListActions:6437 → el, savedListActions:6439 → el, savedListActions:6443 → el, savedListActions:6444 → el, savedListActions:6446 → el, renderPinned:6485 → el, renderPinned:6485 → el, renderPinned:6485 → el, renderPinned:6485 → el, renderPinned:6485 → el, renderPinned:6489 → el, renderPinned:6489 → el, renderPinned:6489 → el, renderPinned:6489 → el, renderPinned:6490 → el, renderPinned:6494 → el, renderPinned:6495 → el, renderPinned:6509 → el, renderDelegationBar:6570 → el, renderDelegationBar:6571 → el, renderDelegationBar:6572 → el, renderDelegationBar:6573 → el, renderDelegationBar:6575 → el, renderDelegationBar:6576 → el, renderDelegationBar:6577 → el, renderDelegationBar:6578 → el, renderDelegationBar:6579 → el, renderDelegationBar:6580 → el, renderDelegationBar:6582 → el, renderDelegationBar:6585 → el, renderDelegationBar:6588 → el, renderWait:6644 → el, savedListActions:6445 → button, savedListActions:6447 → button, savedListActions:6448 → button, renderPinned:6499 → button, renderPinned:6496 → icon, refreshLocalDisplays:6778 → chatPlace, render:6789 → chatPlace, refreshLocalDisplays:6781 → restorePlace, render:6864 → restorePlace, refreshLocalDisplays:6779 → sync, render:6799 → sync, render:6818 → sync, render:6825 → sync, render:6828 → sync, render:6830 → sync, render:6831 → sync, render:6832 → sync, deferredLabel:6419 → thread, openMerged:6425 → thread, savedListTitle:6427 → thread, savedListTitle:6427 → thread, choosable:6435 → thread, choosable:6435 → thread, savedListActions:6440 → thread, savedListActions:6441 → thread, renderPinned:6497 → thread, renderPinned:6497 → thread, renderPinned:6498 → thread, waitingLine:6606 → thread, waitingLine:6606 → thread, waitingLine:6607 → thread, waitingLine:6607 → thread, waitingLine:6607 → thread, waitingLine:6615 → thread, renderWait:6641 → thread, headSignature:6657 → thread, markVisibleNotices:6735 → thread, syncComposerControls:6743 → thread, syncQueuedNote:6764 → thread, refreshLocalDisplays:6779 → thread, refreshLocalDisplays:6779 → thread, render:6790 → thread, render:6828 → thread, render:6828 → thread, render:6795 → special, render:6801 → special, render:6858 → special, render:6859 → special, render:6796 → isMulti, render:6799 → isMulti, render:6818 → planRoot, render:6810 → titleOf, headSignature:6658 → slug, render:6818 → slug, render:6844 → slug, waitingLine:6605 → leads, renderWait:6640 → leads, syncComposerControls:6750 → leads, render:6844 → leads, savedListActions:6440 → frozen, render:6825 → frozen, render:6869 → frozen, headSignature:6658 → canSendNow, syncComposerControls:6744 → canSendNow, headSignature:6658 → activeTurn, render:6853 → leadWorking, render:6854 → workingLabel, syncQueuedNote:6767 → leadSession, render:6838 → leadSession, render:6852 → leadSession, render:6815 → groupFocused |
| G15 → G04 | 4 | render:6815 → holdingMenuAction, syncQueuedNote:6771 → followUpdateOf, render:6829 → followUpdateOf, render:6844 → followUpdateOf |
| G15 → G05 | 4 | render:6816 → renderHead, render:6791 → renderHandoff, render:6797 → copyLoad, render:6798 → copyFresh |
| G15 → G06 | 8 | render:6799 → filesCount, headSignature:6658 → archiveBusy, render:6831 → archiveBusy, render:6844 → archiveBusy, render:6811 → moveMergedConfirmToHeader, render:6827 → renderBaseProblem, render:6819 → canEditStub, render:6821 → stubDirty |
| G15 → G07 | 2 | renderPinned:6480 → sinceImport, render:6857 → placeIds |
| G15 → G08 | 1 | render:6848 → renderChat |
| G15 → G09 | 4 | render:6844 → isEligiblePrivateRequest, render:6841 → prunePrivateSecretForms, render:6849 → syncDeferredPrivateSecretCards, render:6842 → schedulePrivateEntryExpiry |
| G15 → G10 | 5 | savedListActions:6442 → press, render:6844 → mergedRepos, savedListActions:6442 → live, render:6844 → gallerySignature, render:6836 → updateGallery |
| G15 → G12 | 1 | render:6837 → updateOverlay |
| G15 → G14 | 1 | renderPinned:6510 → renderCard |
| G15 → G16 | 4 | render:6858 → rememberSeen, syncComposerControls:6757 → reviewingLead, syncComposerControls:6757 → clearReview, stopDelegationFromBanner:6551 → poll |
| G15 → G17 | 4 | refreshLocalDisplays:6783 → syncJump, render:6871 → syncJump, render:6792 → syncHelpers, syncQueuedNote:6774 → renderDeliveryNote |
| G16 → G01 | 43 | clearReview:6959 → $, clearReview:6960 → $, refreshReview:6965 → $, refreshReview:6976 → $, refreshReview:6981 → $, refreshReview:6982 → $, refreshReview:6997 → $, refreshReview:6998 → $, refreshReview:6999 → $, refreshReview:7000 → $, refreshReview:7001 → $, refreshReview:7001 → $, refreshReview:7006 → $, load time:7010 → $, load time:7013 → $, load time:7013 → $, load time:7147 → $, load time:7148 → $, load time:7149 → $, load time:7238 → $, load time:7254 → $, load time:7255 → $, fetchChat:7078 → invalidateSearch, fetchChat:7078 → searchMessage, fetchChat:7110 → withArchiveFloor, fetchChat:7074 → pageView, fetchChat:7086 → joinLatest, fetchChat:7090 → joinLatest, fetchChat:7093 → joinLatest, fetchChat:7111 → updateOlderButton, fetchChat:7082 → installView, fetchChat:7086 → installView, fetchChat:7090 → installView, fetchChat:7094 → installView, fetchChat:7095 → installView, fetchChat:7096 → installView, fetchChat:7079 → supersedeView, fetchChat:7085 → supersedeView, fetchChat:7095 → supersedeView, fetchChat:7100 → supersedeView, fetchChat:7141 → followChatHash, fetchChat:7088 → refreshInterval, addFiles:7216 → hasCredential |
| G16 → G02 | 7 | addFiles:7230 → newEntryId, renderAttachments:7187 → applyPlSnapshot, addFiles:7232 → applyPlSnapshot, fetchChat:7058 → reconcilePlPending, fetchChat:7115 → reconcilePlPending, fetchChat:7057 → initDraftForThread, fetchChat:7114 → initDraftForThread |
| G16 → G03 | 40 | fetchChat:7053 → clearCoveredCommandRefreshes, fetchChat:7131 → clearCoveredCommandRefreshes, fetchChat:7054 → refreshCommandCards, renderAttachments:7171 → el, renderAttachments:7175 → el, renderAttachments:7177 → el, renderAttachments:7181 → el, renderAttachments:7182 → el, renderAttachments:7183 → el, renderAttachments:7195 → el, renderAttachments:7197 → el, renderAttachments:7200 → el, renderAttachments:7204 → el, renderAttachments:7184 → button, renderAttachments:7205 → button, load time:7015 → showError, fetchChat:7052 → showError, fetchChat:7130 → showError, fetchChat:7144 → showError, load time:7259 → showError, fetchChat:7075 → chatPlace, load time:7014 → post, load time:7258 → post, rememberSeen:6877 → thread, reviewingLead:6952 → thread, reviewingLead:6953 → thread, refreshReview:6980 → thread, fetchChat:7056 → thread, fetchChat:7115 → thread, loadDraftFiles:7156 → thread, loadDraftFiles:7156 → thread, renderAttachments:7165 → thread, renderAttachments:7174 → thread, renderAttachments:7196 → thread, addFiles:7211 → thread, addFiles:7228 → thread, load time:7238 → thread, loadDraftFiles:7156 → special, reviewingLead:6952 → leads, fetchChat:7116 → waitingEntries |
| G16 → G04 | 1 | fetchChat:7139 → loadFollows |
| G16 → G06 | 4 | fetchChat:7061 → sendArchive, fetchChat:7140 → sendArchive, fetchChat:7061 → reconcileArchiveRequest, fetchChat:7137 → reconcileArchiveRequest |
| G16 → G09 | 5 | fetchChat:7121 → showTakeBackNote, fetchChat:7123 → showTakeBackNote, fetchChat:7124 → showTakeBackNote, fetchChat:7120 → removePending, fetchChat:7120 → restoreTakenBack |
| G16 → G15 | 8 | fetchChat:7080 → resetCompactNotices, fetchChat:7101 → resetCompactNotices, fetchChat:7060 → syncCompactNotices, fetchChat:7142 → syncCompactNotices, fetchChat:7055 → refreshLocalDisplays, refreshPackageInfo:6927 → render, refreshPackageInfo:6944 → render, fetchChat:7138 → render |
| G17 → G01 | 17 | load time:7390 → $, load time:7391 → $, load time:7524 → $, load time:7532 → $, load time:7532 → $, load time:7532 → $, load time:7532 → $, pollHelpers:7643 → $, pollHelpers:7644 → $, pollHelpers:7645 → $, load time:7367 → readDraft, load time:7367 → writeDraft, load time:7367 → sizeMsg, load time:7418 → pageView, load time:7418 → installView, load time:7418 → supersedeView, load time:7417 → focusChatTarget |
| G17 → G02 | 8 | load time:7270 → syncComposerGuard, load time:7272 → syncComposerGuard, load time:7340 → syncComposerGuard, load time:7277 → applyPlSnapshot, load time:7283 → applyPlSnapshot, load time:7311 → applyPlSnapshot, load time:7328 → applyPlSnapshot, load time:7271 → flushPlDraft |
| G17 → G03 | 39 | load time:7434 → el, renderHelpers:7596 → el, renderHelpers:7597 → el, renderHelpers:7605 → el, renderHelpers:7607 → el, renderHelpers:7608 → el, renderHelpers:7608 → el, renderHelpers:7609 → el, renderHelpers:7611 → el, renderHelpers:7612 → el, renderHelpers:7613 → el, renderHelpers:7614 → el, renderDeliveryNote:7689 → el, renderDeliveryNote:7687 → button, renderDeliveryNote:7691 → button, load time:7332 → showError, load time:7369 → showError, retryDelivery:7665 → showError, retryDelivery:7666 → showError, resumeChat:7672 → showError, resumeChat:7673 → showError, dropHelpers:7579 → chatPlace, renderHelpers:7588 → chatPlace, dropHelpers:7581 → restorePlace, renderHelpers:7619 → restorePlace, load time:7326 → sendAsUser, load time:7366 → sendAsUser, retryDelivery:7665 → post, resumeChat:7672 → post, load time:7266 → thread, pollHelpers:7632 → thread, pollHelpers:7642 → thread, renderDeliveryNote:7679 → liveLead, pollHelpers:7642 → workingLabel, pollHelpers:7631 → leadSession, pollHelpers:7640 → leadSession, pollHelpers:7640 → leadSession, renderDeliveryNote:7677 → leadSession, renderDeliveryNote:7679 → leadSession |
| G17 → G07 | 1 | isOpenDecision:7393 → sinceImport |
| G17 → G09 | 3 | load time:7265 → showTakeBackNote, load time:7278 → showTakeBackNote, load time:7284 → showTakeBackNote |
| G17 → G15 | 15 | load time:7659 → loadAccountNames, syncJump:7414 → noticeViewportTop, load time:7289 → syncComposerControls, load time:7335 → syncComposerControls, retryDelivery:7664 → syncQueuedNote, retryDelivery:7667 → syncQueuedNote, resumeChat:7671 → syncQueuedNote, resumeChat:7674 → syncQueuedNote, load time:7289 → render, load time:7330 → render, load time:7335 → render, load time:7344 → render, load time:7368 → render, load time:7370 → render, load time:7418 → render |
| G17 → G16 | 15 | load time:7330 → poll, load time:7368 → poll, tick:7656 → poll, load time:7658 → poll, retryDelivery:7667 → poll, resumeChat:7674 → poll, load time:7361 → saveDraftFiles, load time:7367 → saveDraftFiles, load time:7289 → renderAttachments, load time:7294 → renderAttachments, load time:7318 → renderAttachments, load time:7335 → renderAttachments, load time:7344 → renderAttachments, load time:7367 → renderAttachments, load time:7370 → renderAttachments |

Strongly connected components (each set represents all mutual-reachability cycles, not an enumeration of individual cycles): G01, G02, G03, G04, G05, G06, G07, G08, G09, G10, G11, G12, G13, G14, G15, G16, G17.

| Callee | Declaration | Distinct external caller functions | Call sites | Callers |
|---|---:|---:|---:|---|
| thread | 1271 | 66 | 188 | addFiles, archiveFileState, archiveWarnings, archivedQueueEntries, buildPendingEntries, cardHasTerminal, cardSig, choosable, copyFresh, copyShown, deferredLabel, doArchive, drawCopy, fetchChat, fillFiles, findWaitingIndex, handoffAction, headSignature, humanCount, humanMatchesText, humanParts, initDraftForThread, isEligiblePrivateRequest, keyName, load time, loadDraftFiles, markVisibleNotices, mergedRepos, mountCopy, moveMergedConfirmToHeader, openMerged, openStub, pictureList, pollHelpers, popupDeps, prRows, reconcileArchiveRequest, reconcilePending, refreshLocalDisplays, refreshReview, rememberSeen, render, renderAttachments, renderBaseProblem, renderCard, renderChat, renderComparison, renderDead, renderHandoff, renderHead, renderPinned, renderStub, renderStubEditor, renderWait, restoreTakenBack, retryBase, reviewingLead, savedListActions, savedListTitle, schedulePrivateEntryExpiry, sinceImport, syncComposerControls, syncComposerGuard, syncQueuedNote, takeBack, waitingLine |
| el | 1105 | 51 | 725 | answeredTag, archiveReasons, archiveStatusNode, archiveWarningsNode, archivedQueueEntries, attachedRow, branchFields, buildBaseCard, buildGroup, buildPendingEntries, buildPrivateEntryPanel, chip, copyLines, download, drawCopy, fillFiles, followUpDisclosure, head, load time, makeDraftWarn, menuDot, openMockups, ownWords, paintTool, plural, populateGallery, prLink, prRows, renderAttachments, renderCard, renderChat, renderComparison, renderDead, renderDelegationBar, renderDeliveryNote, renderFollowControls, renderGallery, renderHandoff, renderHead, renderHelpers, renderMockupReply, renderPinned, renderStub, renderStubEditor, renderWait, replyByline, savedListActions, seal, stubField, syncComposerGuard, updateOverlay |
| button | 1111 | 30 | 121 | approvalAnswers, buildBaseCard, buildGroup, buildPendingEntries, buildPrivateEntryPanel, copyButton, drawCopy, galleryShortcut, makeDraftWarn, menuToggle, openMockups, ownWords, populateGallery, renderAttachments, renderCard, renderChat, renderComparison, renderDead, renderDeliveryNote, renderGallery, renderHandoff, renderHead, renderMockupReply, renderPinned, renderStub, renderStubEditor, replyByline, savedListActions, syncComposerGuard, updateOverlay |
| render | 6785 | 28 | 66 | askToRun, closePrivateSecretForm, copyPrivateSecretCode, dismissCard, fetchChat, focusChatTarget, keyName, load time, loadOlder, openPrivateEntry, openPrivateSecretForm, openSearchHit, popupDeps, press, privateSecretPress, reconcilePlPending, redrawArchive, refreshPackageInfo, removePrivateSecretForm, renderCard, renderChat, savePrivateSecretForm, schedulePrivateEntryExpiry, sendNow, spotButton, stopTurn, sudoPress, takeBack |
| poll | 7019 | 24 | 33 | acceptArchive, commandPress, dismissCard, focusChatTarget, handoffAction, load time, openStub, popupDeps, press, privateSecretPress, renderDead, renderHead, renderStubEditor, resumeChat, retryBase, retryDelivery, sendNow, setVerification, spotButton, stopDelegationFromBanner, stopTurn, sudoPress, takeBack, tick |
| post | 1245 | 18 | 21 | acknowledgePlTakeBack, commandPress, dismissCard, handoffAction, load time, openStub, press, privateSecretPress, reconcilePlPending, renderDead, renderHead, resumeChat, retryBase, retryDelivery, sendArchive, sendNow, sudoPress, takeBack |
| $ | 23 | 17 | 64 | applyListCollapsed, behindSheet, chatPlace, clearReview, load time, markVisibleNotices, openMockups, pollHelpers, refreshReview, render, renderHandoff, renderHead, setGroup, setMenuOpen, setVerification, showTakeBackNote, syncComposerControls |
| showError | 1166 | 13 | 24 | acceptArchive, fetchChat, focusChatTarget, handoffAction, load time, openStub, renderDead, renderHandoff, renderHead, resumeChat, retryDelivery, sendArchive, sendNow |
| frozen | 1298 | 12 | 19 | canEditStub, cardSig, isEligiblePrivateRequest, moveMergedConfirmToHeader, render, renderBaseProblem, renderCard, renderChat, renderDead, renderHead, savedListActions, schedulePrivateEntryExpiry |
| special | 1273 | 9 | 26 | archiveStatusNode, drawCopy, loadDraftFiles, menuToggle, mountCopy, moveMergedConfirmToHeader, render, renderHead, restoreTakenBack |
| hasCredential | 474 | 8 | 17 | addFiles, flushPlDraft, humanParts, load time, onPlSignal, ownWords, renderStubEditor, syncComposerGuard |
| setMenuOpen | 1416 | 8 | 10 | closeMenuSoon, load time, menuToggle, moveMergedConfirmToHeader, openSearch, renderHead, sendArchive, setPanel |
| chatPlace | 1176 | 8 | 9 | dropHelpers, fetchChat, loadOlder, openMockups, refreshLocalDisplays, refreshPendingBubbles, render, renderHelpers |
| isMulti | 1275 | 7 | 16 | baseMembers, copyFresh, copyShown, drawCopy, keyName, render, renderHead |
| leadSession | 1405 | 7 | 11 | buildPendingEntries, pollHelpers, render, renderDeliveryNote, renderHead, sendNow, syncQueuedNote |
| archiveBusy | 2410 | 7 | 11 | archiveStatusNode, cardSig, headSignature, render, renderCard, renderDead, renderHead |
| renderHead | 1724 | 7 | 9 | flushHead, redrawArchive, render, setGroup, setMenuOpen, setVerification, stopTurn |
| restorePlace | 1193 | 7 | 8 | closeMockups, dropHelpers, loadOlder, refreshLocalDisplays, refreshPendingBubbles, render, renderHelpers |
| leads | 1289 | 7 | 8 | render, renderDead, renderHead, renderWait, reviewingLead, syncComposerControls, waitingLine |
| sinceImport | 2827 | 7 | 8 | currentPrivateSecretCard, humanCount, isEligiblePrivateRequest, isOpenDecision, renderChat, renderPinned, sentList |
| icon | 1140 | 6 | 14 | answeredTag, approvalAnswers, renderCard, renderHead, renderPinned, seal |
| focusHead | 1410 | 6 | 13 | closeMockups, closeSearch, load time, openMockups, renderHead, setPanel |
| sizeMsg | 76 | 6 | 10 | applyPlSnapshot, initLegacyDraft, load time, render, restoreTakenBack, syncComposerGuard |
| syncJump | 7406 | 6 | 6 | focusChatTarget, refreshCommandCards, refreshLocalDisplays, refreshPendingBubbles, render, showError |
| live | 4366 | 5 | 38 | approvalAnswers, renderCard, renderChat, savedListActions, threadLinkRow |
| press | 4156 | 5 | 23 | approvalAnswers, renderCard, renderDead, savedListActions, threadLinkRow |
| versionName | 4503 | 5 | 8 | approvalLabel, approvalStatus, renderMockupReply, replyEyebrow, updateOverlay |
| writeDraft | 42 | 5 | 7 | initLegacyDraft, load time, persistPausedState, restoreTakenBack, syncComposerGuard |
| planRoot | 1278 | 5 | 6 | cardSig, popupDeps, render, renderCard, renderComparison |
| isArtifact | 1282 | 5 | 5 | cardSig, heldCard, memberOf, pictureList, renderCard |

## Long functions: extraction boundaries

The tables list each top-level statement or switch case; consecutive small statements can be combined. Reads and writes list local bindings declared in the function (including parameters and nested block locals), using scope references; mutations through members are also writes. A piece must receive any local read that it did not declare, return any local write needed by a later piece, and preserve order, DOM mutations, closures and early exits. Shared IIFE bindings remain in the inventory above. Ranges and names refer to viewer/pages/thread.js.

### renderHead (1724–1928)

| Lines | Branch / block | Local reads | Local writes or declarations | Inputs / outputs across boundary |
|---|---|---|---|---|
| 1725–1725 | const t = thread(); | — | t | in: —; out: t |
| 1726–1726 | const lead = leadSession(); | — | lead | in: —; out: lead |
| 1727–1727 | const active = document.activeElement; | — | active | in: —; out: active |
| 1728–1728 | const focusKey = active && headEl.contains(active) ? active.dataset.headFocus : ''; | active | focusKey | in: active; out: focusKey |
| 1729–1729 | const followFocus = captureFollowFocus(active); | active | followFocus | in: active; out: followFocus |
| 1730–1730 | const scheduleFocus = scheduleWrap.contains(active) ? active : null; | active | scheduleFocus | in: active; out: scheduleFocus |
| 1731–1731 | headDirty = false; | — | — | in: —; out: — |
| 1731–1731 | sigs.head = headSignature(); | — | — | in: —; out: — |
| 1733–1733 | const wide = wideScreen.matches; | — | wide | in: —; out: wide |
| 1734–1734 | const compact = wide && !special(t); | t, wide | compact | in: t, wide; out: compact |
| 1735–1735 | headEl.classList.toggle('compact', compact); | compact | — | in: compact; out: — |
| 1737–1737 | const asideChip = wide ? headEl.querySelector('.aside-chip-wrap') : null; | wide | asideChip | in: wide; out: asideChip |
| 1738–1738 | const menuScrollTop = $('head-menu')?.scrollTop \|\| 0; | — | menuScrollTop | in: —; out: menuScrollTop |
| 1738–1738 | headEl.textContent = ''; | — | — | in: —; out: — |
| 1739–1739 | const back = el('a', 'back', '\u2039'); | — | back | in: —; out: back |
| 1740–1740 | back.href = '/wheelchair/app/threads'; | back | back | in: back; out: back |
| 1740–1740 | back.setAttribute('aria-label', 'Back to threads'); | back | — | in: back; out: — |
| 1741–1741 | headEl.appendChild(back); | back | — | in: back; out: — |
| 1742–1742 | const block = el('div', 'title-block'); | — | block | in: —; out: block |
| 1743–1743 | const titleLine = el('div', 'thread-title-line'); | — | titleLine | in: —; out: titleLine |
| 1744–1744 | const heading = el('h1', '', titleOf(t)); | t | heading | in: t; out: heading |
| 1745–1745 | if (compact) heading.title = titleOf(t); | compact, heading, t | heading | in: compact, heading, t; out: heading |
| 1746–1746 | titleLine.appendChild(heading); | heading, titleLine | titleLine | in: heading, titleLine; out: titleLine |
| 1747–1747 | const subLine = compact ? el('div', 'thread-sub-line') : null; | compact | subLine | in: compact; out: subLine |
| 1748–1748 | const chipLine = subLine \|\| titleLine; | subLine, titleLine | chipLine | in: subLine, titleLine; out: chipLine |
| 1749–1752 | if (!special(t) && !t.package && t.status?.label != null) { const tone = t.status.needs_you ? 'warn' | chipLine, t, tone | chipLine, tone | in: chipLine, t; out: chipLine |
| 1753–1758 | if (t.lead_name && !special(t)) { const newest = leads().reduce((a, b) => !a \|\| (b.created_at \|\| | a, b, chip, chipLine, newest, t | a, b, chip, chipLine, newest | in: chipLine, t; out: chip, chipLine |
| 1759–1759 | if (t.package) chipLine.appendChild(el('span', 'badge package-badge', 'Package')); | chipLine, t | chipLine | in: chipLine, t; out: chipLine |
| 1760–1760 | if (t.package_of) { const parent = packageSummaries.find(x => x.id === t.package_of); const linked = | away, chip, chipLine, linked, parent, t, x | away, chip, chipLine, linked, parent, x | in: chipLine, t; out: chip, chipLine |
| 1762–1762 | if (t.stub && !t.sessions.length) chipLine.appendChild(el('span', 'badge', 'stub')); | chipLine, t | chipLine | in: chipLine, t; out: chipLine |
| 1763–1763 | if (t.archived) chipLine.appendChild(el('span', 'badge', t.archived_by === 'assistant' ? 'Archived b | chipLine, t | chipLine | in: chipLine, t; out: — |
| 1764–1764 | block.appendChild(titleLine); | block, titleLine | block | in: block, titleLine; out: block |
| 1765–1765 | if (subLine) block.appendChild(subLine); | block, subLine | block | in: block, subLine; out: block |
| 1766–1766 | const where = slug() ? projectName(t) + ' / ' + slug() : projectName(t); | t | where | in: t; out: where |
| 1768–1770 | const onBranches = (isMulti(t) ? t.multi_repo.repos : [t]) .filter((r) => r.default_branch && r.repo | r, t | onBranches, r | in: t; out: onBranches, r |
| 1771–1777 | if (t.assistant) block.appendChild(el('div', 'meta', 'Across your projects')); else if (t.project_le | block, compact, lead, onBranches, subLine, t, where, wide | block | in: block, compact, lead, onBranches, subLine, t, where, wide; out: block |
| 1778–1788 | if (isMulti(t)) { const chips = el('ul', 'mr-chips'); chips.setAttribute('aria-label', 'Repositories | block, chip, chips, primary, repo, t | block, chip, chips, primary, repo | in: block, t; out: block |
| 1789–1789 | const archiveStatus = archiveStatusNode(t); | t | archiveStatus | in: t; out: archiveStatus |
| 1789–1789 | if (archiveStatus) block.appendChild(archiveStatus); | archiveStatus, block | block | in: archiveStatus, block; out: block |
| 1790–1790 | headEl.appendChild(block); | block | — | in: block; out: — |
| 1791–1791 | const barControls = el('div', 'head-phone-controls'); | — | barControls | in: —; out: barControls |
| 1792–1792 | if (!wide && !special(t)) barControls.appendChild(filesToggle); | barControls, t, wide | barControls | in: barControls, t, wide; out: barControls |
| 1793–1793 | if (data.gallery) barControls.appendChild(galleryShortcut()); | barControls | barControls | in: barControls; out: barControls |
| 1794–1794 | if (t.project_lead && !t.project_lead_retired) barControls.appendChild(headControl(button('Memory',  | barControls, t | barControls | in: barControls, t; out: barControls |
| 1795–1802 | if (t.project_lead_retired) { window.WCProjectMemory.close(); block.appendChild(el('div', 'meta', 'P | barControls, block, current, e, out, r, t | barControls, block, current, e, out, r | in: barControls, block, t; out: barControls, e |
| 1803–1803 | headEl.appendChild(barControls); | barControls | — | in: barControls; out: — |
| 1805–1805 | const searchIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor | — | searchIcon | in: —; out: searchIcon |
| 1806–1811 | if (!wide && special(t)) { const direct = headControl(button('', 'btn small head-search-direct', ope | barControls, direct, searchIcon, t, wide | barControls, direct | in: barControls, searchIcon, t, wide; out: barControls |
| 1812–1812 | const line = el('div', 'head-actions' + (archiveAsk ? ' asking' : '') + (menuOpen ? ' menu-open' : ' | — | line | in: —; out: line |
| 1812–1812 | let verifyGroup; | — | verifyGroup | in: —; out: verifyGroup |
| 1813–1813 | line.id = 'head-menu'; | line | line | in: line; out: line |
| 1813–1813 | line.tabIndex = -1; | line | line | in: line; out: line |
| 1813–1813 | line.dataset.headFocus = 'head-menu'; | line | — | in: line; out: — |
| 1814–1814 | const turn = canSendNow() ? activeTurn() : null; | — | turn | in: —; out: turn |
| 1815–1826 | if (turn) { const stopping = turn.stopping \|\| stoppingTurn === turn.key; const label = stopping ?  | error, label, line, stop, stopping, t, turn | error, label, line, stop, stopping | in: line, t, turn; out: error, label, line |
| 1827–1831 | if (!wide && !special(t)) { const action = headControl(button('Search this thread', 'small head-sear | action, line, searchIcon, t, wide | action, line | in: line, searchIcon, t, wide; out: line |
| 1832–1847 | if (!t.archived && !special(t) && t.board?.groups?.length) { const group = el('div', 'thread-group-c | error, g, group, label, line, name, o, option, select, t, value | error, g, group, label, line, name, o, option, select, value | in: line, t; out: group, label, line, select |
| 1848–1848 | const wideSep = wide ? ' menu-sep' : ''; | wide | wideSep | in: wide; out: wideSep |
| 1850–1854 | if (t.pr_url && !special(t) && !isMulti(t)) { const pr = prLink(t.pr_url, 'btn small menu-link menu- | line, pr, t | line, pr | in: line, t; out: line |
| 1855–1860 | if (lead && lead.transport !== 'native' && !t.archived && !special(t)) { const term = headControl(el | lead, line, t, term, wideSep | line, term | in: lead, line, t, wideSep; out: line |
| 1861–1886 | if (!special(t)) { const group = el('div', 'verify-menu-group menu-sep'); verifyGroup = group; const | agents, body, done, e, exportButton, group, label, line, select, t, why, wideSep, wrap | agents, body, done, e, exportButton, group, label, line, select, verifyGroup, why, wrap | in: line, t, wideSep; out: line, verifyGroup |
| 1887–1887 | const spoken = !t.archived && !t.project_lead_retired && window.WCVoice && window.WCVoice.makeSpoken | t | spoken | in: t; out: spoken |
| 1888–1888 | if (spoken) { spoken.classList.add('small', 'menu-sep'); line.appendChild(headControl(spoken, 'voice | line, spoken | line | in: line, spoken; out: line |
| 1889–1889 | const stubless = t.stub && !t.sessions.length; | t | stubless | in: t; out: stubless |
| 1890–1904 | if (!t.archived && !special(t)) { if (archiveBusy()) { const busy = button('Archiving\u2026', 'dange | busy, line, stubless, t, warnings | busy, line, warnings | in: line, stubless, t; out: line |
| 1905–1909 | if (verifyError && !special(t)) { const err = el('span', 'verify-error', verifyError); err.setAttrib | err, t, verifyGroup | err, verifyGroup | in: t, verifyGroup; out: — |
| 1910–1910 | if (line.querySelector('a, button, select')) barControls.appendChild(menuToggle(t)); | barControls, line, t | barControls | in: barControls, line, t; out: — |
| 1911–1911 | headEl.appendChild(line); | line | — | in: line; out: — |
| 1912–1920 | if (t.project_lead) { renderFollowControls(followFocus); headEl.appendChild(followWrap); schedules.s | followFocus, scheduleFocus, t | — | in: followFocus, scheduleFocus, t; out: — |
| 1921–1921 | if (asideChip) headEl.appendChild(asideChip); | asideChip | — | in: asideChip; out: — |
| 1923–1923 | if (focusKey && !focusHead(focusKey) && menuOpen) { if (!focusHead('head-menu')) focusHead('menu-tog | focusKey | — | in: focusKey; out: — |
| 1923–1923 | if (menuOpen && menuScrollTop) line.scrollTop = menuScrollTop; | line, menuScrollTop | line | in: line, menuScrollTop; out: — |
| 1924–1924 | if (archiveFocusHead) { if (archiveAsk) focusHead('archive-confirm'); archiveFocusHead = false; } | — | — | in: —; out: — |
| 1925–1925 | const reason = $('export-reason'); | — | reason | in: —; out: reason |
| 1926–1926 | reason.textContent = isMulti(t) ? EXPORT_MULTI : t.export && t.export.reason \|\| ''; | reason, t | reason | in: reason, t; out: reason |
| 1927–1927 | reason.hidden = !!(special(t) \|\| t.archived \|\| frozen() \|\| (!isMulti(t) && (!t.export \|\| t.e | reason, t | reason | in: reason, t; out: — |

### renderCard (5465–6395)

| Lines | Branch / block | Local reads | Local writes or declarations | Inputs / outputs across boundary |
|---|---|---|---|---|
| 5466–5466 | const box = el('div', 'card card-' + card.kind); | card | box | in: card; out: box |
| 5468–5468 | if (!owner && !popupFor) box.id = 'card-' + card.id; | box, card, owner, popupFor | box | in: box, card, owner, popupFor; out: box |
| 5469–5469 | box.dataset.card = card.id; | box, card | — | in: box, card; out: — |
| 5469–5469 | box.dataset.kind = card.kind; | box, card | — | in: box, card; out: — |
| 5470–5470 | const off = card.answered \|\| card.retracted_at \|\| thread().archived \|\| frozen(); | card | off | in: card; out: off |
| 5471–5471 | if (card.answered) box.classList.add('is-answered'); | box, card | — | in: box, card; out: — |
| 5472–5472 | if (card.retracted_at) box.classList.add('is-retracted'); | box, card | — | in: box, card; out: — |
| 5473–5473 | if (card.kind === 'question' && card.resolved_by) box.classList.add('is-resolved'); | box, card | — | in: box, card; out: — |
| 5475–5498 | case 'round' | a, body, box, card, item, li, line, list, pr, was | a, body, box, item, li, line, list, pr, was | in: box, card; out: a, body, box, item, li, line, list, pr |
| 5499–5516 | case 'next_round' | box, branch, card, from, i, inPinned, next, off | box, branch, from, i, next | in: box, card, inPinned, off; out: box, i, next |
| 5517–5531 | case 'offer' | a, b, box, card, cls, label, off, pin, text, value | a, b, box, cls, label, pin, text, value | in: box, card, off; out: a, b, box, label, value |
| 5532–5532 | case 'idea' | — | — | in: —; out: — |
| 5533–5567 | case 'deferred' | a, all, b, box, card, deferred, fold, inPinned, label, open, record, rm, row, shown | a, all, b, box, deferred, fold, label, open, record, rm, row, shown | in: box, card, inPinned; out: a, b, box, label, open, row |
| 5568–5612 | case 'question' | b, box, card, cons, ctl, doc, group, inPinned, lean, line, n, o, off, picked, reuse, scope | b, box, cons, ctl, doc, group, lean, line, n, o, picked, reuse, scope | in: box, card, inPinned, off; out: b, box, line, n, o |
| 5613–5631 | case 'reach' | a, b, box, card, h, label, off, pk, seg, value | a, b, box, h, label, pk, seg, value | in: box, card, off; out: a, b, box, h, label, pk, value |
| 5632–5650 | case 'permit' | a, b, box, card, h, label, off, pk, value | a, b, box, h, label, pk, value | in: box, card, off; out: a, b, box, label |
| 5651–5703 | case 'approval' | a, box, card, i, list, m, notice, o, objs, off, r, ready, row, sb, status, top, ul, warning, warningWords, why, words | a, box, i, list, m, notice, o, objs, r, ready, row, sb, status, top, ul, warning, warningWords, why, words | in: box, card, off; out: a, box, i, list, m, row, status, top, ul, words |
| 5704–5785 | case 'progress' | bar, box, card, detail, detailId, detailOpen, disclosure, done, e, expandable, find, focused, gap, hasGaps, hasTasks, i, inPinned, labels, list, listId, mark, marks, note, open, row, staged, state, summary, task, toggle, toggleProgress, top, total, words | bar, box, detail, detailId, detailOpen, disclosure, done, e, expandable, find, focused, gap, hasGaps, hasTasks, i, labels, list, listId, mark, marks, note, open, row, staged, state, summary, task, toggle, toggleProgress, top, total, words | in: box, card, inPinned; out: bar, box, i, list, marks, note, open, row, state, top |
| 5786–5832 | case 'needs' | a, actions, body, box, card, i, line, t, ul | a, actions, body, box, i, line, t, ul | in: box, card; out: a, actions, box, i, line, t, ul |
| 5833–5898 | case 'merged' | actions, ask, b, box, card, first, go, going, items, key, link, list, next, no, off, pr, sec, warnings | actions, ask, b, box, first, go, going, items, key, link, list, next, no, pr, sec, warnings | in: box, card, off; out: actions, box, key, link, list |
| 5899–5904 | case 'package_done' | box, card, item, list | box, item, list | in: box, card; out: box |
| 5905–5948 | case 'done' | a, box, c, card, checked, inset, l, left, link, multi, status, top | a, box, c, checked, inset, l, left, link, multi, status, top | in: box, card; out: a, box, c, l, left, link, status |
| 5949–5965 | case 'post_verify' | actions, box, card, dot, eyebrow, running | actions, box, dot, eyebrow, running | in: box, card; out: actions, box |
| 5966–6009 | case 'check' | a, box, c, card, clip, curDone, cutoff, i, key, li, off, ol, s, see, steps, wrap | a, box, c, clip, curDone, cutoff, e, i, key, li, ol, s, see, steps, wrap | in: box, card, off; out: a, box |
| 6010–6010 | case 'artifact' | — | — | in: —; out: — |
| 6011–6038 | case 'diagram' | bar, box, card, ev, link, m, note, owner, popupFor, retained | bar, box, ev, link, m, note, retained | in: box, card, owner, popupFor; out: box, ev, link, m, note |
| 6039–6079 | case 'image' | a, available, box, bshot, built, card, context, ev, frame, halves, img, l, link, mock, mockupAvailable, pair, part, picture, previewBuilt, screen, shot, spec, target, url, view, x | a, available, box, bshot, built, context, ev, frame, halves, img, l, link, mock, mockupAvailable, pair, part, picture, previewBuilt, screen, shot, spec, target, url, view, x | in: box, card; out: a, box, link, part |
| 6080–6088 | case 'file' | box, card, d, p | box, d, p | in: box, card; out: box, d |
| 6089–6099 | case 'stub' | a, box, card, link | a, box, link | in: box, card; out: box, link |
| 6100–6151 | case 'sudo' | actions, box, card, f, facts, open, pending, result, state, ul, warn | actions, box, f, facts, open, pending, result, state, ul, warn | in: box, card; out: actions, box, facts, result, state |
| 6152–6216 | case 'command' | actions, box, card, closed, facts, result, sending, state, stopping | actions, box, closed, facts, result, sending, state, stopping | in: box, card; out: actions, box, closed, sending, state |
| 6217–6363 | case 'private_secret' | actions, addFact, badgeText, box, card, cell, closed, codeBox, codeParts, copyLabel, d, destParts, grid, hasKnownGrant, hostName, idx, label, left, machineName, meta, metaParts, note, opName, openBtn, openTarget, pairRow, part, pePanel, row, sending, setupBtn, setupTarget, state, status, sub, toolName, val | actions, addFact, badgeText, box, cell, closed, codeBox, codeParts, copyLabel, d, destParts, grid, hasKnownGrant, hostName, idx, label, left, machineName, meta, metaParts, note, opName, openBtn, openTarget, pairRow, part, pePanel, row, sending, setupBtn, setupTarget, state, status, sub, toolName, val | in: box, card; out: actions, box |
| 6364–6380 | case 'lesson' | box, card, line, link, m, marks, plural, snap, verb | box, line, link, m, marks, plural, snap, verb | in: box, card; out: box |
| 6381–6382 | default | — | — | in: —; out: — |
| 6384–6386 | if (card.retracted_at \|\| ['offer', 'question', 'reach', 'permit', 'approval'].includes(card.kind)  | box, card, t | box, t | in: box, card; out: box |
| 6387–6387 | if (cardErrors[card.id]) box.appendChild(el('div', 'card-error', (card.kind === 'sudo' \|\| card.kin | box, card | box | in: box, card; out: box |
| 6388–6392 | if (card.kind === 'command') { const error = box.querySelector(':scope > .card-error'); const action | actions, box, card, error | actions, error | in: box, card; out: — |
| 6393–6393 | if (frozen() && !isArtifact(card) && card.kind !== 'image') box.querySelectorAll('button, input, tex | box, card, n | n | in: box, card; out: — |
| 6394–6394 | return box; | box | — | in: box; out: — |

## Load-time order

Each row is one IIFE-level executable statement or initializer. Function declarations are instantiated before execution and omitted here. Initializers may call functions; callbacks passed to listeners, timers and helpers are deferred unless the callee invokes them synchronously. The source expression is abbreviated and is a pointer, not a substitute for tracing the callee.

| Line(s) | Immediate statement / initializer |
|---|---|
| 2–2 | 'use strict'; |
| 3–3 | const LESSON_ROLE_PLURAL = { lead: 'leads', 'sub-lead': 'sub-leads', worker: 'workers', reviewer: 'reviewers', verifier: 'verifiers', mapper: 'mappers', designer: 'designers', researcher: 'researchers' }; |
| 4–4 | const tools = window.WHEELCHAIR_TOOLS \|\| []; |
| 5–5 | const PROVIDER_LABEL = Object.fromEntries(tools.map((t) => [t.provider, t.label])); |
| 6–6 | const splitProviders = new Set(tools.filter(tool => tool.usage?.splitQuotas).map(tool => tool.provider)); |
| 7–7 | const API = '/wheelchair/api'; |
| 8–8 | const id = new URLSearchParams(location.search).get('id') \|\| ''; |
| 9–9 | const T = API + '/threads/' + encodeURIComponent(id); |
| 10–10 | const POLL_MS = 2000; |
| 11–11 | const PINNED_KINDS = ['offer', 'idea', 'next_round', 'deferred', 'approval', 'progress']; |
| 13–16 | const OFFER_CHOICES = [ ['take it into planning', 'Take it into planning', 'primary small'], ['keep talking first', 'Keep talking first', 'small'], ]; |
| 18–18 | let packageSummaries = []; |
| 19–19 | let packageSummariesLoaded = false; |
| 20–20 | let packageSummariesLoading = false; |
| 21–21 | let packageStages = {}; |
| 22–22 | const choices = card => card.package ? [['take it on as a package', 'Take it on as a package', 'primary small'], OFFER_CHOICES[1]] : OFFER_CHOICES; |
| 23–23 | const $ = (x) => document.getElementById(x); |
| 24–24 | const errorEl = $('error'); |
| 24–24 | const headEl = $('head'); |
| 24–24 | const stubEl = $('stub-open'); |
| 25–25 | const baseEl = $('base-problem'); |
| 26–26 | const deadEl = $('dead'); |
| 26–26 | const pinnedEl = $('pinned'); |
| 26–26 | const waitEl = $('lead-wait'); |
| 27–27 | const delegationBarEl = el('section', 'delegation-bar'); |
| 28–28 | delegationBarEl.id = 'delegation-bar'; |
| 29–29 | delegationBarEl.setAttribute('role', 'status'); |
| 30–30 | delegationBarEl.setAttribute('aria-label', 'Active project lead handoff'); |
| 31–31 | delegationBarEl.hidden = true; |
| 32–32 | headEl.insertAdjacentElement('afterend', delegationBarEl); |
| 33–33 | const filesEl = $('files'); |
| 33–33 | const filesPanel = $('files-panel'); |
| 33–33 | const chatEl = $('chat'); |
| 33–33 | const queuedNote = $('queued-note'); |
| 34–34 | const msgEl = $('msg'); |
| 34–34 | const sendBtn = $('send'); |
| 35–35 | const filesSheet = $('files-sheet'); |
| 35–35 | const filesClose = $('files-close'); |
| 35–35 | const asidePanel = $('aside-panel'); |
| 36–36 | const DRAFT_KEY = id ? 'wc-draft:thread:' + id : ''; |
| 37–37 | const PAUSED_DRAFT_KEY = id ? 'wc-draft-paused:thread:' + id : ''; |
| 74–74 | const nearBottom = () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 80; |
| 88–88 | let data = null; |
| 89–89 | let gallerySelection = null; |
| 91–91 | let compactView = null, compactLatest = null, compactBehind = false, viewEpoch = 0, navigationToken = 0, olderRequest = null, timelineVersion = 0; |
| 92–92 | let olderError = ''; |
| 93–93 | let sourceNotices = new Map(), sourceNoticeRevealed = new Set(), sourceNoticeLimit = 50, sourceNoticeRevision = null, sourceNoticeNext = 'start', sourceNoticeRequest = null, sourceNoticeVersion = 0; |
| 94–94 | const olderButton = $('load-older'); |
| 95–95 | const cutoffOf = (out) => JSON.stringify(out.thread.imported \|\| null); |
| 96–96 | const searchPanel = $('thread-search'), searchOpen = $('thread-search-open'), searchInput = $('thread-search-query'); |
| 97–97 | const searchStatus = $('thread-search-status'), searchResults = $('thread-search-results'); |
| 98–98 | let searchGeneration = 0, searchAction = 0, searchSnapshot = null; |
| 107–107 | const searchTools = searchOpen.parentElement, searchJumps = document.querySelector('.thread-jumps'); |
| 108–108 | searchJumps.prepend(searchOpen); |
| 112–112 | searchOpen.addEventListener('click', openSearch); |
| 113–113 | $('thread-search-close').addEventListener('click', closeSearch); |
| 114–114 | searchPanel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); if (!searchForeground()) closeSearch(); } }); |
| 115–115 | searchInput.addEventListener('input', () => { invalidateSearch(); searchResults.replaceChildren(); searchMessage(''); }); |
| 116–116 | $('thread-search-form').addEventListener('submit', (event) => { event.preventDefault(); void runSearch(); }); |
| 176–176 | const comparisonOf = (row) => row.comparison \|\| row.item?.comparison; |
| 177–182 | const comparisonCard = (row) => ({ id: row.key \|\| 'comparison:' + comparisonOf(row).id, kind: 'comparison', comparison: comparisonOf(row), at: row.at \|\| row.item?.at \|\| comparisonOf(row).at, }); |
| 304–304 | olderButton.addEventListener('click', loadOlder); |
| 419–419 | window.WCChatFocus = focusChatTarget; |
| 420–420 | let initialHash = true; |
| 443–443 | window.addEventListener('hashchange', () => { navigationToken++; followChatHash(); }); |
| 472–472 | let uploading = false; |
| 496–496 | const composerBoxEl = document.querySelector('.composer-box'); |
| 497–497 | let composerWarnEl = null; |
| 498–498 | let composerPaused = false; |
| 499–499 | let pausedSafeDraft = ''; |
| 500–500 | let pausedLiveDraft = ''; |
| 658–658 | let draftReady = false; |
| 659–659 | let plStore = null; |
| 660–660 | let plUnsub = null; |
| 661–661 | let plSnap = null; |
| 662–662 | let plBaseText = ''; |
| 663–663 | let plInitPromise = null; |
| 664–664 | let plFlushPromise = null; |
| 665–665 | let plFlushNeeded = false; |
| 666–666 | let plSignalPromise = null; |
| 667–667 | let plSignalNeeded = false; |
| 668–668 | let plReconcilePromise = null; |
| 669–669 | let plReconcileNeeded = false; |
| 670–670 | let plUploadingId = null; |
| 671–671 | const plFailedIds = new Set(); |
| 672–672 | let composerConflictEl = null; |
| 907–922 | msgEl.addEventListener('input', () => { if (!draftReady) return; showTakeBackNote(''); if (data && thread().project_lead) { if (hasCredential(msgEl.value)) { msgEl.classList.add('has-cred-warn'); sendBtn.disabled = true; } void flushPlDraft(); sizeMsg(); return; } const blocked = syncComposerGuard()… |
| 923–926 | window.addEventListener('pagehide', () => { if (data && thread().project_lead && draftReady && plStore && (msgEl.value !== plBaseText \|\| hasCredential(msgEl.value))) void flushPlDraft(); closePlDraft(); }); |
| 927–936 | window.addEventListener('pageshow', (ev) => { if (data && thread().project_lead) { if (!draftReady) void initDraftForThread(); else { void onPlSignal(); void reconcilePlPending(); } } if (ev && ev.persisted) void poll(); }); |
| 937–937 | window.addEventListener('resize', sizeMsg); |
| 939–939 | let seenCutoffKey; |
| 940–940 | let seenCutoff; |
| 941–941 | let pending = []; |
| 942–942 | let sigs = {}; |
| 943–943 | let stubEditing = false, stubSaving = false, stubEditError = '', stubEditGen = 0; |
| 944–944 | let stubBase = null, stubDraft = null, stubConflict = null, stubRecovery = null; |
| 945–945 | let stubFields = []; |
| 946–946 | let baseCard = null, baseRetrying = false, baseRetryError = ''; |
| 947–947 | let ideaOpen = false; |
| 948–948 | let deferredOpen = false; |
| 949–949 | const nextAsk = {}; |
| 950–950 | const roundFolds = {}; |
| 951–951 | let progressOpen = false, chatProgressOpen = {}, gapProgressOpen = false, chatGapProgressOpen = {}, pinnedGapDetails = {}, chatGapDetails = {}; |
| 954–954 | const PINS_KEY = 'wheelchair.pinsFolded'; |
| 955–955 | let pinsFolded = false; |
| 956–956 | try { pinsFolded = localStorage.getItem(PINS_KEY) === '1'; } catch (e) { /* stays open */ } |
| 959–959 | const shellEl = document.querySelector('.shell'); |
| 960–960 | const clearEdgeReveal = () => window.WCEdgeTabs.clearReveal(); |
| 961–961 | let cachedThread = null; |
| 962–965 | try { const cached = JSON.parse(sessionStorage.getItem('wheelchair.threadList') \|\| 'null'); if (cached && Array.isArray(cached.threads)) cachedThread = cached.threads.find((t) => t.id === id) \|\| null; } catch (e) { /* no cache */ } |
| 966–966 | let isPersonalAssistant = Boolean(cachedThread && cachedThread.assistant); |
| 967–967 | if (isPersonalAssistant) document.body.classList.add('personal-assistant-thread', 'assistant-thread'); |
| 968–968 | let listCollapsed = false; |
| 969–969 | try { listCollapsed = localStorage.getItem('wheelchair.listCollapsed') === '1'; } catch (e) { /* stays open */ } |
| 970–975 | const applyListCollapsed = (shut) => { const btn = $('list-collapse'); shellEl.classList.toggle('list-collapsed', shut); btn.setAttribute('aria-expanded', String(!shut)); btn.title = (shut ? 'Show ' : 'Hide ') + 'the thread list'; btn.setAttribute('aria-label', btn.title); }; |
| 976–976 | applyListCollapsed(isPersonalAssistant ? false : listCollapsed); |
| 977–984 | $('list-collapse').addEventListener('click', () => { if (isPersonalAssistant) return; listCollapsed = !shellEl.classList.contains('list-collapsed'); applyListCollapsed(listCollapsed); try { localStorage.setItem('wheelchair.listCollapsed', listCollapsed ? '1' : '0'); } catch (e) { /* this page only *… |
| 986–986 | let applySideCollapsed = () => {}; |
| 987–1003 | { const btn = $('side-collapse'); const apply = (shut) => { shellEl.classList.toggle('side-collapsed', shut); btn.setAttribute('aria-expanded', String(!shut)); btn.title = (shut ? 'Show ' : 'Hide ') + 'the files panel'; btn.setAttribute('aria-label', btn.title); }; applySideCollapsed = apply; let sh… |
| 1004–1004 | let archiveAsk = false; |
| 1005–1005 | let exportAsk = false; |
| 1008–1008 | const ARCHIVE_REQUEST_KEY = 'wheelchair.archiveConfirm:' + id; |
| 1009–1011 | const readArchiveRequest = () => { try { const v = JSON.parse(sessionStorage.getItem(ARCHIVE_REQUEST_KEY) \|\| 'null'); return v && typeof v.confirmation_id === 'string' ? v : null; } catch (e) { return null; } }; |
| 1012–1012 | let archiveRequest = readArchiveRequest(); |
| 1013–1013 | let archiveSending = false; |
| 1014–1014 | let archiveEpoch = 0; |
| 1015–1015 | let delegationEpoch = 0; |
| 1016–1016 | let archiveFocusHead = false; |
| 1017–1017 | let groupSaving = false; |
| 1018–1018 | let groupSeq = 0; |
| 1019–1019 | let groupError = ''; |
| 1020–1020 | let verifySaving = false; |
| 1021–1021 | let verifySeq = 0; |
| 1022–1022 | let verifyError = ''; |
| 1023–1023 | let menuOpen = false; |
| 1024–1024 | let stoppingTurn = ''; |
| 1025–1025 | let stopError = null; |
| 1026–1026 | let headDirty = false; |
| 1027–1027 | let pointerDownInHead = false; |
| 1028–1028 | let pressedMenuAction = false; |
| 1029–1029 | let verifyRefocus = false; |
| 1030–1030 | let handoffState = null; |
| 1031–1031 | let handoffKey = null; |
| 1032–1032 | const mergedArchiveAsk = {}; |
| 1033–1033 | let accountNames = null; |
| 1034–1034 | let startError = ''; |
| 1035–1035 | const cardErrors = {}; |
| 1036–1036 | const takingBack = {}; |
| 1037–1037 | const restoredTakeBacks = new Set(); |
| 1038–1038 | const pendingRecoveries = new Map(); |
| 1039–1039 | const sendingNow = {}; |
| 1040–1040 | const declining = {}; |
| 1041–1041 | const privateSecretSending = {}; |
| 1042–1042 | const privateSecretCopied = {}; |
| 1043–1043 | const privateSecretForms = {}; |
| 1044–1044 | const dismissedExposedWarnings = {}; |
| 1045–1045 | let privateEntryStorageRev = 0; |
| 1046–1046 | let privateEntryExpiryTick = 0; |
| 1047–1047 | let privateEntryExpiryTimer = null; |
| 1048–1048 | const commandAsk = {}; |
| 1049–1049 | const commandSending = {}; |
| 1050–1050 | let commandRefreshSeq = 0; |
| 1051–1051 | const commandRefreshTokens = {}; |
| 1099–1099 | const formCache = new Map(); |
| 1100–1100 | let attachments = []; |
| 1101–1101 | let answerFocus = null; |
| 1102–1102 | const answerDrafts = {}; |
| 1103–1103 | const answerCaret = {}; |
| 1134–1134 | const filesToggle = button('Files', 'btn small'); |
| 1135–1135 | filesToggle.id = 'files-toggle'; |
| 1135–1135 | filesToggle.hidden = true; |
| 1136–1136 | filesToggle.dataset.headFocus = 'files-toggle'; |
| 1137–1137 | filesToggle.setAttribute('aria-controls', 'files-sheet'); |
| 1137–1137 | filesToggle.setAttribute('aria-expanded', 'false'); |
| 1138–1138 | const SVG = 'http://www.w3.org/2000/svg'; |
| 1152–1156 | const ICON = { check: 'M5 12.5l4.5 4.5L19 7.5', pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6z\|M12 13v7', pr: 'M6 3v12\|M18 9v12\|M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z\|M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z\|M15 6h-3a3 3 0 0 0-3 3', }; |
| 1275–1275 | const isMulti = (t) => !!(t.multi_repo && t.multi_repo.repos && t.multi_repo.repos.length >= 2); |
| 1276–1276 | const projectName = (t) => (isMulti(t) ? t.multi_repo.name : base(t.project)); |
| 1278–1278 | const planRoot = (t) => t.primary_worktree \|\| t.worktree; |
| 1279–1279 | const TRY_MULTI = 'Try is not supported for multi-repo threads yet'; |
| 1280–1280 | const EXPORT_MULTI = 'Handoff is not supported for multi-repo threads yet'; |
| 1282–1282 | const isArtifact = (c) => c.kind === 'artifact' \|\| c.kind === 'diagram'; |
| 1302–1302 | const heldQueueOpen = () => Boolean(thread().restart_can_queue \|\| thread().first_start_waiting); |
| 1303–1303 | const leadReachable = () => liveLead() \|\| !!thread().project_lead \|\| heldQueueOpen() \|\| !!thread().base_problem; |
| 1322–1322 | const LEVELS = { full: 'Full', quick: 'Quick', skip: 'Skip' }; |
| 1398–1398 | let leadStep = null; |
| 1433–1436 | headEl.addEventListener('pointerdown', (e) => { pointerDownInHead = true; pressedMenuAction = !!e.target.closest('#head-menu-toggle, #head-menu button:not(:disabled), #head-menu a[href]') \|\| (menuOpen && !e.target.closest('#head-menu')); }); |
| 1440–1440 | const pointerReleased = () => { if (pointerDownInHead) setTimeout(() => { pointerDownInHead = false; flushHead(); }, 0); }; |
| 1441–1441 | window.addEventListener('pointerup', pointerReleased, true); |
| 1442–1442 | window.addEventListener('pointercancel', pointerReleased, true); |
| 1444–1448 | document.addEventListener('click', (e) => { if (!menuOpen) return; if (e.composedPath().some((n) => n.id === 'head-menu' \|\| n.id === 'head-menu-toggle')) return; setMenuOpen(false); }); |
| 1450–1450 | const closeMenuSoon = () => setTimeout(() => setMenuOpen(false), 0); |
| 1471–1471 | const ARCHIVE_TITLES = { pending: 'Archive cleanup in progress', attention: 'Archive needs attention', complete: 'Archive complete' }; |
| 1512–1512 | let follows = [], followsLoaded = false, followsLoading = false, followsError = '', followsOpen = false, followsLoadedThread = null, followListSig = '', followStopping = {}, followsSeq = 0; |
| 1513–1513 | let delegationStopping = false, delegationStopError = ''; |
| 1514–1514 | const followWrap = el('div', 'follow-wrap'); |
| 1515–1515 | const followBtn = el('button', 'follow-toggle'); |
| 1515–1515 | followBtn.type = 'button'; |
| 1516–1516 | followBtn.setAttribute('aria-expanded', 'false'); |
| 1516–1516 | followBtn.setAttribute('aria-controls', 'thread-follow-list'); |
| 1517–1517 | const followList = el('div', 'follow-list'); |
| 1517–1517 | followList.id = 'thread-follow-list'; |
| 1517–1517 | followList.hidden = true; |
| 1518–1518 | followWrap.append(followBtn, followList); |
| 1520–1520 | const scheduleWrap = el('div', 'schedule-wrap'); |
| 1521–1521 | const schedules = window.WCSchedules.create({ threadId: id, onOpen: () => closeFollows(false), onChange: () => queueMicrotask(() => { if (data) renderChat(); }) }); |
| 1522–1522 | window.wcThreadSchedules = schedules; |
| 1523–1523 | scheduleWrap.append(schedules.button, schedules.panel); |
| 1696–1707 | followBtn.addEventListener('click', () => { if (followsOpen) closeFollows(false); else { schedules.close(false); followsOpen = true; followListSig = ''; renderFollowControls(); loadFollows(); const firstTarget = followList.querySelector('button:not([disabled]), a[href]'); if (firstTarget) firstTarge… |
| 1708–1713 | document.addEventListener('click', (ev) => { if (!followsOpen) return; const path = ev.composedPath ? ev.composedPath() : []; if (path.includes(followWrap) \|\| followWrap.contains(ev.target)) return; closeFollows(false); }); |
| 1714–1716 | document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && followsOpen && followWrap.isConnected && !followList.hidden) { ev.preventDefault(); closeFollows(true); } }); |
| 1717–1719 | window.addEventListener('focus', () => { if (data?.thread?.project_lead && (followsOpen \|\| followsLoaded)) void loadFollows(); }); |
| 1720–1722 | document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && data?.thread?.project_lead && (followsOpen \|\| followsLoaded)) void loadFollows(); }); |
| 1983–1983 | const copyEl = el('section', 'files-section copy-panel'); |
| 1983–1983 | copyEl.id = 'copy'; |
| 1983–1983 | copyEl.setAttribute('aria-label', 'Your copy'); |
| 1984–1984 | const wideScreen = window.matchMedia('(min-width: 900px)'); |
| 1985–1985 | const copy = { status: null, error: '', ask: null, sending: false, waiting: false, loading: false, started: false, timer: null, seq: 0, touched: false, lastCard: null }; |
| 1986–1991 | const plural = (list, total) => { const ul = el('ul', 'copy-files'); for (const f of list) ul.appendChild(el('li', '', f)); if (total > list.length) ul.appendChild(el('li', 'dim', 'and ' + (total - list.length) + ' more')); return ul; }; |
| 1992–1992 | const canFinish = (S) => ['interrupted', 'half'].includes(S.state) && !S.unrecoverable && !S.refused && !S.index_lock; |
| 2072–2077 | wideScreen.addEventListener('change', () => { if (!data) return; setMenuOpen(false); setPanel(false); sigs.head = null; renderHead(); mountCopy(); }); |
| 2187–2187 | document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && data) copyFresh(); }); |
| 2214–2214 | const imageHref = (card) => pictureHref(card) + '&view=image'; |
| 2215–2215 | const pictureHref = (card) => '/wheelchair/app/picture?thread=' + encodeURIComponent(id) + '&card=' + encodeURIComponent(card.id); |
| 2216–2216 | const asideTitle = (a) => 'Aside: ' + String((a.anchor && a.anchor.quote) \|\| '').slice(0, 40); |
| 2231–2231 | const slugQuery = (roundSlug) => (roundSlug ? '&slug=' + encodeURIComponent(roundSlug) : ''); |
| 2232–2232 | const docHref = (f, roundSlug) => '/wheelchair/app/doc?thread=' + encodeURIComponent(id) + '&file=' + encodeURIComponent(f) + slugQuery(roundSlug); |
| 2233–2233 | const docDownload = (f, roundSlug) => T + '/doc?file=' + encodeURIComponent(f) + '&download=1' + slugQuery(roundSlug); |
| 2234–2234 | const REMOVED = 'Removed when the thread was archived'; |
| 2247–2247 | const sentName = (c) => c.kind === 'file' ? (c.name \|\| c.file) : String(c.file).replace(/^\d+-/, ''); |
| 2248–2248 | const sentUrl = (c) => T + '/files/' + encodeURIComponent(c.file), sentImageLink = (link, c) => window.WCImagePopup.attach(link, { src: sentUrl(c), title: c.title, name: sentName(c) }); |
| 2252–2252 | const SAFE_STORED = /^[0-9]+-[A-Za-z0-9._-]+$/; |
| 2253–2253 | const storedNames = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string' && SAFE_STORED.test(n)) : []); |
| 2261–2261 | const sentAvailable = (c) => Boolean(archiveFileState(c.file)); |
| 2262–2262 | const previewAvailable = (img) => Boolean(img && (!img.complete \|\| img.naturalWidth)); |
| 2263–2263 | const AVAILABLE_NOTE = 'Available now; cleanup is still checking it'; |
| 2264–2264 | const sentPreview = (c) => c.kind === 'file' && window.WCFilePreview && window.WCFilePreview.previewable(c.name \|\| c.file, c.size); |
| 2265–2265 | const earlierRounds = () => data.earlier_rounds \|\| []; |
| 2344–2344 | const sheetFocusKey = (n) => (n.dataset.copyKey ? 'copy ' + n.dataset.copyKey : n.tagName === 'A' ? 'link ' + n.className + ' ' + n.getAttribute('href') : ''); |
| 2355–2355 | const behindSheet = () => [$('app-nav'), shellEl, ...document.querySelectorAll('.wc-asst-float')]; |
| 2370–2370 | filesToggle.addEventListener('click', () => setPanel(filesSheet.hidden)); |
| 2371–2371 | filesClose.addEventListener('click', () => setPanel(false)); |
| 2372–2372 | filesSheet.querySelector('.files-sheet-backdrop').addEventListener('click', () => setPanel(false)); |
| 2373–2373 | filesPanel.addEventListener('click', (e) => { if (e.target.closest('a')) setPanel(false); }); |
| 2384–2400 | document.addEventListener('keydown', (ev) => { if (!overlay \|\| !filesSheet.hidden) return; // The popup is modal over an open desktop aside; only the assistant panel can still be above it. if (document.querySelector('.wc-asst-panel:not([hidden])')) return; if (ev.key === 'Escape') { ev.preventDefa… |
| 2401–2407 | document.addEventListener('keydown', (ev) => { if (!filesSheet.hidden) { if (document.querySelector('.wc-asst-panel:not([hidden]), #aside-panel:not([hidden])')) return; if (ev.key === 'Escape') { ev.stopPropagation(); setPanel(false); } else if (ev.key === 'Tab') trapTab(ev); } else if (ev.key === '… |
| 2410–2410 | const archiveBusy = () => archiveSending \|\| Boolean(archiveRequest); |
| 2433–2433 | const archiveRefused = (e) => e.definitive === true \|\| (typeof e.status === 'number' && e.status < 500 && ![408, 425, 429].includes(e.status)); |
| 2436–2442 | const archiveReceipt = (out, request) => Boolean(out && typeof out.operation_id === 'string' && out.operation_id && typeof out.archived_at === 'string' && out.archived_at && out.status && typeof out.status === 'object' && ['pending', 'attention', 'complete'].includes(out.status.phase) && Number.isIn… |
| 2444–2444 | const ARCHIVE_NOTE = 'Stops its sessions and preserves its work. A checkout that cannot be removed safely is kept.'; |
| 2524–2524 | const machineOf = (t) => t.machine_key \|\| t.machine; |
| 2526–2527 | const baseMembers = (t) => (isMulti(t) ? t.multi_repo.repos : [{ alias: 'primary', path: t.project, default_branch: t.default_branch }]) .map((r) => ({ alias: r.alias, path: r.path, base: r.default_branch \|\| null })); |
| 2541–2541 | const dropFields = (rows) => rows.forEach((row) => row.picker.destroy()); |
| 2846–2846 | const followUpOpen = {}; |
| 2861–2861 | const REUSE_NOTE = { existing: 'The app will reuse the follow-up that already exists, in its current place.', conditional: "Approving opens this follow-up if it doesn't exist yet, and reuses it if another approval opens it first." }; |
| 2900–2900 | const CARD_KINDS = new Set(['offer', 'idea', 'deferred', 'question', 'reach', 'approval', 'progress', 'needs', 'merged', 'done', 'round', 'next_round', 'package_done', 'check', 'post_verify', 'artifact', 'diagram', 'image', 'file', 'stub', 'sudo', 'command', 'lesson', 'permit', 'private_secret']); |
| 3008–3008 | const matchedLegacyRows = new Set(); |
| 3073–3073 | const humanDetails = new WeakMap(); |
| 3074–3074 | const itemSigs = new WeakMap(); |
| 3092–3092 | let chatRenderSeq = 0; |
| 3093–3093 | let voiceDrawnKeys = null; |
| 3094–3094 | let voiceHighWater = -Infinity; |
| 3562–3562 | const splitAttached = window.WCAttachmentBody.splitAttached; |
| 3649–3649 | $('take-back-dismiss').addEventListener('click', () => showTakeBackNote('')); |
| 4113–4120 | window.addEventListener('storage', (ev) => { if (ev.storageArea && ev.storageArea !== localStorage) return; const prefix = window.wcPrivateEntry ? window.wcPrivateEntry.STORAGE_PREFIX : 'wc-private-entry:'; if (ev.key && !ev.key.startsWith(prefix)) return; privateEntryStorageRev++; syncDeferredPriva… |
| 4154–4154 | const pressing = {}; |
| 4155–4155 | const copied = {}; |
| 4310–4310 | const prNumber = (url) => (String(url).match(/\/pull\/(\d+)/) \|\| [])[1] \|\| ''; |
| 4311–4311 | const prLabel = (pr) => pr.repo + ' #' + prNumber(pr.pr_url); |
| 4347–4347 | let groupNames = null; |
| 4348–4348 | let groupNamesRead = false; |
| 4366–4366 | const live = (c) => data.cards.find((x) => x.id === c.id) \|\| c; |
| 4496–4496 | const groupPicks = new Map(); |
| 4497–4497 | const LABELLED_SETS = new Set(['Agreed mockups', 'Recovered mockups']); |
| 4498–4498 | const setLabel = (v) => v.display_label \|\| v.label \|\| null; |
| 4500–4500 | const changedOf = (v) => v.changed_members \|\| (v.baseline === 'known' \|\| v.baseline === 'initial' ? v.changed : null) \|\| null; |
| 4501–4501 | const memberOf = (id) => data?.gallery?.members?.[id] \|\| (data?.cards \|\| []).find((c) => c.id === id && isArtifact(c) && c.format === 'mockup' && !c.retracted_at) \|\| null; |
| 4502–4502 | const versionAt = (vid) => data?.gallery?.versions.findIndex((v) => v.id === vid) ?? -1; |
| 4519–4519 | const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s; |
| 5049–5049 | const approvalClosed = (card) => { const a = card.mockup_approval; return Boolean(a.read_only) \|\| (a.state ? a.state !== 'pending' : false); }; |
| 5069–5069 | let overlay = null; |
| 5076–5076 | const overlaySet = (vid) => !data?.gallery ? undefined : vid === 'earlier' ? data.gallery.earlier : data.gallery.versions.find((v) => v.id === vid); |
| 5077–5077 | const overlayVersion = (g) => g.current && overlaySet(g.current) ? g.current : g.versions.at(-1)?.id \|\| 'earlier'; |
| 5087–5087 | const draftScreens = new Map(); |
| 5089–5089 | const heldCard = (cardId) => (data?.cards \|\| []).find((c) => c.id === cardId && isArtifact(c) && c.format === 'mockup') \|\| null; |
| 5133–5133 | const popupOpenerKey = (n) => n && n.getAttribute && n.getAttribute('href') \|\| ''; |
| 6412–6412 | const roundName = (round) => 'Round ' + round.n + (round.title ? ': ' + round.title : ''); |
| 6413–6413 | const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1); |
| 6419–6419 | const deferredLabel = (card) => (card.mode !== 'two-part' ? 'Skipped for this proof of concept' : thread().package_of ? 'Saved for the follow-up' : 'Saved for later'); |
| 6420–6420 | const things = (n) => n + (n === 1 ? ' thing' : ' things'); |
| 6422–6422 | const pinnedCard = (pin) => ({ ...pin, ...(data.cards.find((c) => c.id === pin.id) \|\| {}) }); |
| 6424–6424 | const savedLists = () => (data.pinned \|\| []).filter((c) => c.kind === 'deferred' && c.saved).map(pinnedCard); |
| 6425–6425 | const openMerged = () => !thread().archived && data.cards.some((c) => c.kind === 'merged' && !c.answered && !c.retracted_at); |
| 6435–6435 | const choosable = (card) => card.saved === 'starting' && thread().round_start?.allowed && thread().next_round?.list !== card.id; |
| 6518–6518 | const composerEl = $('composer'); |
| 6527–6527 | syncStickyHeights(); |
| 6528–6531 | if (window.ResizeObserver) { const ro = new ResizeObserver(syncStickyHeights); for (const n of [headEl, delegationBarEl, deadEl, pinnedEl, composerEl]) ro.observe(n); } else window.addEventListener('resize', syncStickyHeights); |
| 6654–6654 | document.addEventListener('selectionchange', () => { if (data && !selectingInChat()) render(); }); |
| 6661–6661 | let noticeOpening = true; |
| 6739–6739 | window.addEventListener('scroll', markVisibleNotices, { passive: true }); |
| 6740–6740 | window.addEventListener('resize', markVisibleNotices); |
| 6741–6741 | document.addEventListener('visibilitychange', markVisibleNotices); |
| 6886–6886 | const chatEtags = {}; |
| 6949–6949 | let pollInFlight = null; |
| 6950–6950 | let reviewing = false, deciding = false, reviewKey = null, reviewHelper = null; |
| 7009–7018 | for (const decision of ['deny', 'allow']) { $('native-' + decision).addEventListener('click', async () => { if (!reviewKey \|\| deciding \|\| !reviewingLead()) return; deciding = true; $('native-deny').disabled = $('native-allow').disabled = true; try { await post(T + '/native-review', { key: review… |
| 7147–7147 | const fileInput = $('attachment-input'); |
| 7148–7148 | const chips = $('attachments'); |
| 7149–7149 | const attachmentError = $('attachment-error'); |
| 7150–7150 | const DRAFT_FILES_KEY = id ? 'wc-draft-files:thread:' + id : ''; |
| 7238–7238 | $('attach').addEventListener('click', () => { if (draftReady && !uploading && !(data && thread().assistant)) fileInput.click(); }); |
| 7239–7239 | fileInput.addEventListener('change', () => { void addFiles(fileInput.files, false); fileInput.value = ''; }); |
| 7247–7250 | msgEl.addEventListener('keydown', (ev) => { if (ev.key !== 'Enter' \|\| ev.shiftKey \|\| ev.isComposing \|\| ev.keyCode === 229 \|\| !enterSends()) return; ev.preventDefault(); composerEl.requestSubmit(); }); |
| 7251–7251 | msgEl.addEventListener('paste', (ev) => { if (draftReady && data && data.thread && !data.thread.assistant && ev.clipboardData && ev.clipboardData.files.length) { ev.preventDefault(); void addFiles(ev.clipboardData.files, true); } }); |
| 7252–7252 | composerEl.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('Files')) ev.preventDefault(); }); |
| 7253–7253 | composerEl.addEventListener('drop', (ev) => { if (ev.dataTransfer.files.length) { ev.preventDefault(); if (draftReady && data && data.thread && !data.thread.assistant) void addFiles(ev.dataTransfer.files, false); } }); |
| 7254–7261 | $('native-resume').addEventListener('click', async () => { const button = $('native-resume'); if (!button.dataset.key \|\| button.disabled) return; button.disabled = true; try { await post(T + '/resume-native-queue', { key: button.dataset.key }); } catch (error) { showError(error.message); } finally… |
| 7262–7371 | composerEl.addEventListener('submit', async (ev) => { ev.preventDefault(); if (!draftReady) return; showTakeBackNote(''); if (data && thread().project_lead && plStore) { const displayedText = msgEl.value; const orderedIds = attachments.map((e) => e.id); if (uploading \|\| (!displayedText.trim() && !… |
| 7373–7379 | window.WCVoice.attachComposer({ textarea: msgEl, controlsHost: composerEl, conversationRoot: document.querySelector('.col-main'), submit: submitVoiceMessage, isOpen: threadPageOpen, }); |
| 7389–7389 | let decisionId; |
| 7390–7390 | const decisionJump = $('jump-decision'); |
| 7391–7391 | const latestJump = $('jump-bottom'); |
| 7417–7417 | decisionJump.addEventListener('click', () => { if (decisionId) void focusChatTarget('card', decisionId); }); |
| 7418–7418 | latestJump.addEventListener('click', () => { navigationToken++; if (compactLatest && compactView && compactBehind) { supersedeView(); installView(pageView(compactLatest)); render(); } window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }); }); |
| 7419–7419 | window.addEventListener('scroll', syncJump, { passive: true }); |
| 7420–7420 | window.addEventListener('resize', syncJump); |
| 7421–7421 | pinnedEl.addEventListener('scroll', syncJump, { capture: true, passive: true }); |
| 7423–7423 | if (window.ResizeObserver) new ResizeObserver(syncJump).observe(document.body); |
| 7426–7426 | const colSideEl = shellEl && shellEl.querySelector('.col-side'); |
| 7427–7527 | if (shellEl && colSideEl) { const WIDTH_KEY = 'wheelchair.sideWidth'; const MIN_W = 250; const MAX_W = 400; const MID_MAX_W = 320; const maxForViewport = () => (window.innerWidth < 1100 ? MID_MAX_W : MAX_W); const clampW = (w) => Math.min(maxForViewport(), Math.max(MIN_W, Math.round(w))); const hand… |
| 7532–7532 | const helpersEl = $('helpers'), helpersToggle = $('helpers-toggle'), helpersSummary = $('helpers-summary'), helpersList = $('helpers-list'); |
| 7533–7533 | const HELPERS_KEY = 'wc-helpers-open:' + id; |
| 7534–7534 | let helpers = [], helpersSig = null, helpersFetching = false, helpersSeq = 0; |
| 7535–7535 | let helpersOpen = false; |
| 7536–7536 | try { helpersOpen = sessionStorage.getItem(HELPERS_KEY) === '1'; } catch (e) { /* storage blocked */ } |
| 7537–7537 | const LAUNCH_STEP = 'Waiting for launch confirmation'; |
| 7538–7538 | const ACCOUNT_STEP = 'Waiting for an account'; |
| 7624–7628 | helpersToggle.addEventListener('click', () => { helpersOpen = !helpersOpen; try { sessionStorage.setItem(HELPERS_KEY, helpersOpen ? '1' : '0'); } catch (e) { /* storage blocked */ } renderHelpers(); }); |
| 7658–7658 | poll(); |
| 7659–7659 | loadAccountNames(); |
| 7660–7660 | window.wcPoller(tick, POLL_MS); |
| 7661–7661 | let deliveryRetrying = false, resumingChat = false, queuedNoteSig = ''; |

### Repeated immediate registrations on the same syntactic target and event

Registration order is preserved below; listeners run in registration order within the same event phase unless propagation or options intervene. The list is a conservative order constraint, not proof every pair affects behavior. Dynamic targets and listeners installed inside called helpers are not equated by this syntactic pass.

- window / 'resize': 937 → 6740 → 7420
- document / 'click': 1444 → 1708
- document / 'keydown': 1714 → 2384 → 2401
- document / 'visibilitychange': 1720 → 2187 → 6741
- window / 'scroll': 6739 → 7419

### Direct early references

The following references occur directly in an IIFE-level expression before the binding declaration; function declarations are hoisted in the present IIFE. This static check excludes calls through functions, which must be traced separately when choosing script load order.

- el: reference 27, declaration 1105 (FunctionName)
- submitVoiceMessage: reference 7377, declaration 7381 (FunctionName)
- threadPageOpen: reference 7378, declaration 7385 (FunctionName)

### Nested branches in the long functions

Each if branch and switch case is listed, including nested callbacks; overlapping ranges are intentional. Local reads and writes are lexical references, including direct member assignments and common mutator calls; pass external locals in and preserve writes and captured references for later pieces. `in` and `out` are conservative lexical handoffs, not a control-flow proof. Lines refer to viewer/pages/thread.js.

| Function and lines | Condition / branch | Locals read | Locals written or declared | Handoffs |
|---|---|---|---|---|
| renderHead 1745–1745 | if compact | heading, t | heading | in: heading, t; out: heading |
| renderHead 1749–1752 | if !special(t) && !t.package && t.status?.label != null | chipLine, t, tone | chipLine, tone | in: chipLine, t; out: chipLine |
| renderHead 1753–1758 | if t.lead_name && !special(t) | a, b, chip, chipLine, newest, t | a, b, chip, chipLine, newest | in: chipLine, t; out: chip, chipLine |
| renderHead 1756–1756 | if newest && newest.live | chip | chip | in: chip; out: chip |
| renderHead 1759–1759 | if t.package | chipLine | chipLine | in: chipLine; out: chipLine |
| renderHead 1760–1760 | if t.package_of | away, chip, chipLine, linked, parent, t, x | away, chip, chipLine, linked, parent, x | in: chipLine, t; out: chip, chipLine |
| renderHead 1760–1760 | if linked | chip, t | chip | in: chip, t; out: chip |
| renderHead 1762–1762 | if t.stub && !t.sessions.length | chipLine | chipLine | in: chipLine; out: chipLine |
| renderHead 1763–1763 | if t.archived | chipLine, t | chipLine | in: chipLine, t; out: — |
| renderHead 1765–1765 | if subLine | block, subLine | block | in: block, subLine; out: block |
| renderHead 1771–1771 | if t.assistant | block | block | in: block; out: block |
| renderHead 1772–1777 | else t.assistant | block, compact, lead, onBranches, subLine, t, where, wide | block | in: block, compact, lead, onBranches, subLine, t, where, wide; out: block |
| renderHead 1772–1772 | if t.project_lead | block, t | block | in: block, t; out: block |
| renderHead 1773–1777 | else t.project_lead | block, compact, lead, onBranches, subLine, t, where, wide | — | in: block, compact, lead, onBranches, subLine, t, where, wide; out: — |
| renderHead 1778–1788 | if isMulti(t) | block, chip, chips, primary, repo, t | block, chip, chips, primary, repo | in: block, t; out: block |
| renderHead 1789–1789 | if archiveStatus | archiveStatus, block | block | in: archiveStatus, block; out: block |
| renderHead 1792–1792 | if !wide && !special(t) | barControls | barControls | in: barControls; out: barControls |
| renderHead 1793–1793 | if data.gallery | barControls | barControls | in: barControls; out: barControls |
| renderHead 1794–1794 | if t.project_lead && !t.project_lead_retired | barControls, t | barControls | in: barControls, t; out: barControls |
| renderHead 1795–1802 | if t.project_lead_retired | barControls, block, current, e, out, r, t | barControls, block, current, e, out, r | in: barControls, block, t; out: barControls, e |
| renderHead 1799–1799 | if !r.ok | out | — | in: out; out: — |
| renderHead 1806–1811 | if !wide && special(t) | barControls, direct, searchIcon | barControls, direct | in: barControls, searchIcon; out: barControls |
| renderHead 1815–1826 | if turn | error, label, line, stop, stopping, t, turn | error, label, line, stop, stopping | in: line, t, turn; out: error, label, line |
| renderHead 1821–1825 | if stopError?.key === turn.key | error, line | error, line | in: line; out: error, line |
| renderHead 1827–1831 | if !wide && !special(t) | action, line, searchIcon | action, line | in: line, searchIcon; out: line |
| renderHead 1832–1847 | if !t.archived && !special(t) && t.board?.groups?.length | error, g, group, label, line, name, o, option, select, t, value | error, g, group, label, line, name, o, option, select, value | in: line, t; out: group, label, line, select |
| renderHead 1837–1837 | if t.board.group === null && !t.board.group_explicit | option | — | in: option; out: — |
| renderHead 1842–1842 | if !pointerDownInHead | — | — | in: —; out: — |
| renderHead 1845–1845 | if groupError | error, group | error, group | in: group; out: group |
| renderHead 1850–1854 | if t.pr_url && !special(t) && !isMulti(t) | line, pr, t | line, pr | in: line, t; out: line |
| renderHead 1855–1860 | if lead && lead.transport !== 'native' && !t.archived && !special(t) | lead, line, term, wideSep | line, term | in: lead, line, wideSep; out: line |
| renderHead 1861–1886 | if !special(t) | agents, body, done, e, exportButton, group, label, line, select, t, why, wideSep, wrap | agents, body, done, e, exportButton, group, label, line, select, verifyGroup, why, wrap | in: line, t, wideSep; out: line, verifyGroup |
| renderHead 1871–1876 | if exportAsk | done, e, wrap | done, e, wrap | in: wrap; out: wrap |
| renderHead 1876–1883 | else exportAsk | exportButton, t, why, wrap | exportButton, why, wrap | in: t, wrap; out: wrap |
| renderHead 1872–1872 | if groupFocused() | — | — | in: —; out: — |
| renderHead 1872–1872 | else groupFocused() | — | — | in: —; out: — |
| renderHead 1879–1879 | if isMulti(t) | exportButton | exportButton | in: exportButton; out: exportButton |
| renderHead 1880–1880 | else isMulti(t) | exportButton, why | exportButton | in: exportButton, why; out: exportButton |
| renderHead 1880–1880 | if exportButton.disabled && why | exportButton, why | exportButton | in: exportButton, why; out: exportButton |
| renderHead 1882–1882 | if exportButton.disabled && why | why, wrap | wrap | in: why, wrap; out: wrap |
| renderHead 1888–1888 | if spoken | line, spoken | line | in: line, spoken; out: line |
| renderHead 1890–1904 | if !t.archived && !special(t) | busy, line, stubless, warnings | busy, line, warnings | in: line, stubless; out: line |
| renderHead 1891–1895 | if archiveBusy() | busy, line | busy, line | in: line; out: line |
| renderHead 1895–1903 | else archiveBusy() | line, stubless, warnings | line, warnings | in: line, stubless; out: line |
| renderHead 1895–1897 | if !archiveAsk | line | line | in: line; out: line |
| renderHead 1897–1903 | else !archiveAsk | line, stubless, warnings | line, warnings | in: line, stubless; out: line |
| renderHead 1899–1899 | if !stubless | line | line | in: line; out: line |
| renderHead 1900–1900 | if warnings | line, warnings | line | in: line, warnings; out: line |
| renderHead 1905–1909 | if verifyError && !special(t) | err, verifyGroup | err, verifyGroup | in: verifyGroup; out: — |
| renderHead 1910–1910 | if line.querySelector('a, button, select') | barControls, t | barControls | in: barControls, t; out: — |
| renderHead 1912–1920 | if t.project_lead | followFocus, scheduleFocus | — | in: followFocus, scheduleFocus; out: — |
| renderHead 1917–1917 | if scheduleFocus && scheduleFocus.isConnected | scheduleFocus | — | in: scheduleFocus; out: — |
| renderHead 1918–1918 | if followFocus | followFocus | — | in: followFocus; out: — |
| renderHead 1919–1919 | if followsLoadedThread !== id | — | — | in: —; out: — |
| renderHead 1921–1921 | if asideChip | asideChip | — | in: asideChip; out: — |
| renderHead 1923–1923 | if focusKey && !focusHead(focusKey) && menuOpen | — | — | in: —; out: — |
| renderHead 1923–1923 | if !focusHead('head-menu') | — | — | in: —; out: — |
| renderHead 1923–1923 | if menuOpen && menuScrollTop | line, menuScrollTop | line | in: line, menuScrollTop; out: — |
| renderHead 1924–1924 | if archiveFocusHead | — | — | in: —; out: — |
| renderHead 1924–1924 | if archiveAsk | — | — | in: —; out: — |
| renderCard 5468–5468 | if !owner && !popupFor | box, card | box | in: box, card; out: box |
| renderCard 5471–5471 | if card.answered | box | — | in: box; out: — |
| renderCard 5472–5472 | if card.retracted_at | box | — | in: box; out: — |
| renderCard 5473–5473 | if card.kind === 'question' && card.resolved_by | box | — | in: box; out: — |
| renderCard 5475–5498 | case 'round' | a, body, box, card, item, li, line, list, pr, was | a, body, box, item, li, line, list, pr, was | in: box, card; out: a, body, box, item, li, line, list, pr |
| renderCard 5478–5496 | if was | a, body, box, card, item, li, line, list, pr, was | a, body, box, item, li, line, list, pr | in: box, card, was; out: a, body, box, item, li, line, list, pr |
| renderCard 5485–5489 | if was.done && was.done.can_do.length | body, item, li, list, was | body, item, li, list | in: body, was; out: body, item, li, list |
| renderCard 5490–5490 | if was.done && was.done.note | body, was | body | in: body, was; out: body |
| renderCard 5499–5516 | case 'next_round' | box, branch, card, from, i, inPinned, next, off | box, branch, from, i, next | in: box, card, inPinned, off; out: box, i, next |
| renderCard 5504–5504 | if !inPinned | box, off | box | in: box, off; out: box |
| renderCard 5504–5504 | if !off | box | box | in: box; out: box |
| renderCard 5505–5514 | if !off && next && next.card === card.id | box, branch, card, from, i, next | box, branch, from, i | in: box, card, next; out: box, i |
| renderCard 5507–5511 | if next.base?.length | box, branch, from, i, next | box, branch, from, i | in: box, next; out: box, i |
| renderCard 5509–5509 | if i | from | from | in: from; out: from |
| renderCard 5513–5513 | if next.removable | box, card | box | in: box, card; out: box |
| renderCard 5517–5531 | case 'offer' | a, b, box, card, cls, label, off, pin, text, value | a, b, box, cls, label, pin, text, value | in: box, card, off; out: a, b, box, label, value |
| renderCard 5526–5526 | if b.classList.contains('picked') | b | — | in: b; out: — |
| renderCard 5532–5532 | case 'idea' | — | — | in: —; out: — |
| renderCard 5533–5567 | case 'deferred' | a, all, b, box, card, deferred, fold, inPinned, label, open, record, rm, row, shown | a, all, b, box, deferred, fold, label, open, record, rm, row, shown | in: box, card, inPinned; out: a, b, box, label, open, row |
| renderCard 5540–5540 | if !(record && card.saved === 'open') | box, card, deferred | box | in: box, card, deferred; out: box |
| renderCard 5541–5541 | if deferred && !all.length | box | box | in: box; out: box |
| renderCard 5545–5545 | if fold | all, box | box | in: all, box; out: box |
| renderCard 5549–5553 | if !deferred \|\| !(card.locked \|\| thread().archived \|\| card.retracted_at) | b, card, deferred, rm, row | rm, row | in: b, card, deferred, row; out: row |
| renderCard 5556–5564 | if all.length > 3 | a, all, box, deferred, open | a, box | in: all, box, deferred, open; out: a, box |
| renderCard 5559–5559 | if deferred | — | — | in: —; out: — |
| renderCard 5560–5560 | else deferred | — | — | in: —; out: — |
| renderCard 5565–5565 | if deferred && card.saved && (!record \|\| card.saved === 'moved') | box, card | — | in: box, card; out: — |
| renderCard 5568–5612 | case 'question' | b, box, card, cons, ctl, doc, group, inPinned, lean, line, n, o, off, picked, reuse, scope | b, box, cons, ctl, doc, group, lean, line, n, o, picked, reuse, scope | in: box, card, inPinned, off; out: b, box, line, n, o |
| renderCard 5571–5571 | if card.fits | box, card | box | in: box, card; out: box |
| renderCard 5572–5576 | if card.doc && card.doc_slug | box, card, doc | box, doc | in: box, card; out: box |
| renderCard 5578–5589 | if card.mockup_approval | box, card, ctl, group, inPinned, off | box, ctl, group | in: box, card, inPinned, off; out: box |
| renderCard 5586–5586 | if card.why | box, card | box | in: box, card; out: box |
| renderCard 5587–5587 | if !off && !approvalClosed(card) | box, card | box | in: box, card; out: box |
| renderCard 5596–5596 | if picked | line | line | in: line; out: line |
| renderCard 5599–5599 | if lean | line | line | in: line; out: line |
| renderCard 5606–5606 | if reuse | box, reuse | box | in: box, reuse; out: box |
| renderCard 5608–5608 | if scope | box, scope | box | in: box, scope; out: box |
| renderCard 5609–5609 | if card.why | box, card | box | in: box, card; out: box |
| renderCard 5610–5610 | if !off | box, card | box | in: box, card; out: box |
| renderCard 5613–5631 | case 'reach' | a, b, box, card, h, label, off, pk, seg, value | a, b, box, h, label, pk, seg, value | in: box, card, off; out: a, b, box, h, label, pk, value |
| renderCard 5620–5620 | if card.why | box, card | box | in: box, card; out: box |
| renderCard 5626–5626 | if pk | b | — | in: b; out: — |
| renderCard 5632–5650 | case 'permit' | a, b, box, card, h, label, off, pk, value | a, b, box, h, label, pk, value | in: box, card, off; out: a, b, box, label |
| renderCard 5638–5638 | if card.why | box, card | box | in: box, card; out: box |
| renderCard 5639–5639 | if card.head_branch | box, card | box | in: box, card; out: box |
| renderCard 5645–5645 | if pk | b | — | in: b; out: — |
| renderCard 5651–5703 | case 'approval' | a, box, card, i, list, m, notice, o, objs, off, r, ready, row, sb, status, top, ul, warning, warningWords, why, words | a, box, i, list, m, notice, o, objs, r, ready, row, sb, status, top, ul, warning, warningWords, why, words | in: box, card, off; out: a, box, i, list, m, row, status, top, ul, words |
| renderCard 5657–5660 | if objs.length | box | box | in: box; out: box |
| renderCard 5676–5676 | if !ready.ok | a, card | a | in: a, card; out: a |
| renderCard 5682–5682 | if ready.ok | words | words | in: words; out: words |
| renderCard 5683–5687 | else ready.ok | m, ready, ul, words | m, ul, words | in: ready, words; out: m, ul, words |
| renderCard 5690–5700 | if Array.isArray(card.warnings) && card.warnings.length | card, list, notice, r, warning, warningWords | list, notice, r, warning, warningWords | in: card, r; out: list, r |
| renderCard 5704–5785 | case 'progress' | bar, box, card, detail, detailId, detailOpen, disclosure, done, e, expandable, find, focused, gap, hasGaps, hasTasks, i, inPinned, labels, list, listId, mark, marks, note, open, row, staged, state, summary, task, toggle, toggleProgress, top, total, words | bar, box, detail, detailId, detailOpen, disclosure, done, e, expandable, find, focused, gap, hasGaps, hasTasks, i, labels, list, listId, mark, marks, note, open, row, staged, state, summary, task, toggle, toggleProgress, top, total, words | in: box, card, inPinned; out: bar, box, i, list, marks, note, open, row, state, top |
| renderCard 5711–5711 | if expandable | box, open | — | in: box, open; out: — |
| renderCard 5717–5721 | if !staged && total && total <= 24 | bar, done, i, summary, total | bar, i, summary | in: done, summary, total; out: bar, i, summary |
| renderCard 5725–5725 | if card.choice_waiting | summary | summary | in: summary; out: summary |
| renderCard 5726–5783 | if expandable | box, card, detail, detailId, detailOpen, disclosure, e, find, focused, gap, hasGaps, inPinned, labels, list, listId, mark, marks, note, open, row, state, summary, task, toggle, toggleProgress, top | box, detail, detailId, detailOpen, disclosure, e, find, focused, gap, labels, list, listId, mark, marks, note, row, state, summary, task, toggle, toggleProgress, top | in: box, card, hasGaps, inPinned, open, summary; out: box, list, marks, note, row, state, top |
| renderCard 5730–5730 | if hasGaps | card, inPinned | — | in: card, inPinned; out: — |
| renderCard 5731–5731 | else hasGaps | card, inPinned | — | in: card, inPinned; out: — |
| renderCard 5730–5730 | if inPinned | — | — | in: —; out: — |
| renderCard 5730–5730 | else inPinned | card | — | in: card; out: — |
| renderCard 5731–5731 | if inPinned | — | — | in: —; out: — |
| renderCard 5731–5731 | else inPinned | card | — | in: card; out: — |
| renderCard 5732–5732 | if focused | find | — | in: find; out: — |
| renderCard 5740–5740 | if !e.target.closest('button') | toggleProgress | — | in: toggleProgress; out: — |
| renderCard 5743–5770 | if hasGaps | box, card, detail, detailId, detailOpen, disclosure, focused, gap, inPinned, labels, list, listId, mark, marks, row, state, top | box, detail, detailId, detailOpen, disclosure, focused, gap, labels, list, mark, marks, row, state, top | in: box, card, inPinned, list, listId; out: box, labels, list, mark, marks, row, state, top |
| renderCard 5760–5760 | if focused | detailId | — | in: detailId; out: — |
| renderCard 5786–5832 | case 'needs' | a, actions, body, box, card, i, line, t, ul | a, actions, body, box, i, line, t, ul | in: box, card; out: a, actions, box, i, line, t, ul |
| renderCard 5789–5795 | if card.reason === 'start_problem' | box, card, line, t | box, line, t | in: box, card; out: box, line, t |
| renderCard 5795–5801 | else card.reason === 'start_problem' | body, box, card | body, box | in: box, card; out: box |
| renderCard 5792–5792 | if line.detail | box, line | box | in: box, line; out: box |
| renderCard 5793–5793 | if line.action === 'update' && !card.answered | box, card, line, t | box, t | in: box, card, line; out: box, t |
| renderCard 5795–5799 | if card.blocker_type === 'sign_in' | body, box, card | body, box | in: box, card; out: box |
| renderCard 5799–5801 | else card.blocker_type === 'sign_in' | box, card | box | in: box, card; out: box |
| renderCard 5802–5804 | if (card.items \|\| []).length | box, card, i, ul | box, i, ul | in: box, card; out: box, i, ul |
| renderCard 5807–5822 | if card.system && !card.answered && (card.session \|\| !card.blocking \|\| card.auto_merge) | a, actions, box, card | a, actions, box | in: box, card; out: a, actions, box |
| renderCard 5809–5811 | if card.reason === 'start_problem' | actions, card | actions | in: actions, card; out: actions |
| renderCard 5811–5819 | else card.reason === 'start_problem' | a, actions, card | a, actions | in: actions, card; out: a, actions |
| renderCard 5811–5813 | if card.reason === 'lead_restart' | actions, card | actions | in: actions, card; out: actions |
| renderCard 5813–5819 | else card.reason === 'lead_restart' | a, actions, card | a, actions | in: actions, card; out: a, actions |
| renderCard 5813–5815 | if card.init_submit_id | actions, card | actions | in: actions, card; out: actions |
| renderCard 5815–5819 | else card.init_submit_id | a, actions, card | a, actions | in: actions, card; out: a, actions |
| renderCard 5815–5819 | if cardHasTerminal(card) | a, actions, card | a, actions | in: actions, card; out: a, actions |
| renderCard 5820–5820 | if !card.init_submit_id && (!card.blocking \|\| card.auto_merge) | actions, card | actions | in: actions, card; out: actions |
| renderCard 5821–5821 | if actions.childNodes.length | actions, box | box | in: actions, box; out: box |
| renderCard 5825–5830 | if !card.system && !card.answered | actions, box, card | actions, box | in: box, card; out: actions, box |
| renderCard 5833–5898 | case 'merged' | actions, ask, b, box, card, first, go, going, items, key, link, list, next, no, off, pr, sec, warnings | actions, ask, b, box, first, go, going, items, key, link, list, next, no, pr, sec, warnings | in: box, card, off; out: actions, box, key, link, list |
| renderCard 5843–5876 | if !off | actions, ask, box, card, first, go, going, list, next, no, warnings | actions, ask, box, first, go, going, list, next, no, warnings | in: actions, box, card; out: actions, box, list |
| renderCard 5844–5847 | if archiveBusy() | actions | actions | in: actions; out: actions |
| renderCard 5847–5875 | else archiveBusy() | actions, ask, box, card, first, go, going, list, next, no, warnings | actions, ask, box, first, go, going, list, next, no, warnings | in: actions, box, card; out: actions, box, list |
| renderCard 5847–5858 | if mergedArchiveAsk[card.id] | actions, ask, box, card, go, no, warnings | actions, ask, box, go, no, warnings | in: actions, box, card; out: actions, box |
| renderCard 5858–5875 | else mergedArchiveAsk[card.id] | actions, card, first, going, list, next | actions, first, going, list, next | in: actions, card; out: actions, list |
| renderCard 5850–5850 | if warnings | ask, warnings | ask | in: ask, warnings; out: ask |
| renderCard 5860–5860 | if next | actions, next | actions | in: actions, next; out: actions |
| renderCard 5861–5869 | if next?.state !== 'starting' && thread().round_start && thread().round_start.allowed | actions, card, going, list | actions, going, list | in: actions, card; out: actions, list |
| renderCard 5863–5863 | if nextAsk[card.id] | card | — | in: card; out: — |
| renderCard 5864–5864 | else nextAsk[card.id] | card | — | in: card; out: — |
| renderCard 5878–5896 | if !off && !archiveBusy() && !mergedArchiveAsk[card.id] | b, box, card, items, key, list, sec | b, box, items, key, list, sec | in: box, card; out: box, key, list |
| renderCard 5880–5883 | if thread().round_start?.allowed && (nextAsk[card.id] \|\| card.next_text) | box, card | box | in: box, card; out: box |
| renderCard 5881–5881 | if thread().round_start.restart | box | box | in: box; out: box |
| renderCard 5893–5893 | if cardErrors[list.id] | list, sec | sec | in: list, sec; out: sec |
| renderCard 5899–5904 | case 'package_done' | box, card, item, list | box, item, list | in: box, card; out: box |
| renderCard 5902–5902 | if card.note | box, card | box | in: box, card; out: box |
| renderCard 5905–5948 | case 'done' | a, box, c, card, checked, inset, l, left, link, multi, status, top | a, box, c, checked, inset, l, left, link, multi, status, top | in: box, card; out: a, box, c, l, left, link, status |
| renderCard 5907–5910 | if multi | box, card | box | in: box, card; out: box |
| renderCard 5910–5915 | else multi | box, card, top | box, top | in: box, card; out: box |
| renderCard 5917–5917 | if card.note | card, inset | inset | in: card, inset; out: inset |
| renderCard 5921–5925 | if checked | checked, inset, status | inset, status | in: checked, inset; out: inset, status |
| renderCard 5926–5926 | if multi | card, inset | inset | in: card, inset; out: inset |
| renderCard 5931–5938 | if (card.left_as_is \|\| []).length | card, inset, l, left, multi | inset, l, left | in: card, inset, multi; out: inset, l, left |
| renderCard 5939–5945 | if !multi | a, card, inset, link | a, inset, link | in: card, inset; out: a, inset, link |
| renderCard 5949–5965 | case 'post_verify' | actions, box, card, dot, eyebrow, running | actions, box, dot, eyebrow, running | in: box, card; out: actions, box |
| renderCard 5953–5953 | if running | dot, eyebrow | dot, eyebrow | in: eyebrow; out: eyebrow |
| renderCard 5956–5956 | if !card.retracted_at \|\| card.state === 'finished' \|\| card.state === 'skipped' | box, card, running | box | in: box, card, running; out: box |
| renderCard 5957–5963 | if running | actions, box, card | actions, box | in: box, card; out: actions, box |
| renderCard 5966–6009 | case 'check' | a, box, c, card, clip, curDone, cutoff, i, key, li, off, ol, s, see, steps, wrap | a, box, c, clip, curDone, cutoff, e, i, key, li, ol, s, see, steps, wrap | in: box, card, off; out: a, box |
| renderCard 5975–5988 | if s.command | card, clip, i, key, li, s, wrap | clip, e, key, li, wrap | in: card, i, li, s; out: li |
| renderCard 5979–5986 | if clip && typeof clip.writeText === 'function' | card, i, key, s, wrap | e, key, wrap | in: card, i, s, wrap; out: wrap |
| renderCard 5993–5993 | if s.agent === 'not-tried' | li, s | li | in: li, s; out: li |
| renderCard 5994–5994 | else s.agent === 'not-tried' | li, s | li | in: li, s; out: li |
| renderCard 5994–5994 | if s.agent === 'broken' | li, s | li | in: li, s; out: li |
| renderCard 6002–6007 | if steps.some((s) => s.agent === 'broken') && !off && (typeof card.check_current === 'boolean' ? card.check_current : curDone && curDone.head === card.head) | a, box, card | a, box | in: box, card; out: a, box |
| renderCard 6010–6010 | case 'artifact' | — | — | in: —; out: — |
| renderCard 6011–6038 | case 'diagram' | bar, box, card, ev, link, m, note, owner, popupFor, retained | bar, box, ev, link, m, note, retained | in: box, card, owner, popupFor; out: box, ev, link, m, note |
| renderCard 6016–6016 | if card.format === 'mockup' && (popupFor \|\| !owner) | card, ev, link, popupFor | ev | in: card, link, popupFor; out: ev |
| renderCard 6019–6026 | if thread().archived | box, note, retained | box, note, retained | in: box; out: box, note |
| renderCard 6024–6024 | if retained | note, retained | note | in: note, retained; out: note |
| renderCard 6024–6024 | if thread().branch | note | note | in: note; out: note |
| renderCard 6028–6036 | if card.format === 'mockup' | bar, box, card, link, m, owner | bar, m | in: bar, box, card, link, owner; out: m |
| renderCard 6029–6032 | if Number.isFinite(card.width) && card.width > 0 | box, card | — | in: box, card; out: — |
| renderCard 6034–6034 | if m && !owner | link, m | — | in: link, m; out: — |
| renderCard 6035–6035 | if m | bar, card, m, owner | bar | in: bar, card, m, owner; out: — |
| renderCard 6039–6079 | case 'image' | a, available, box, bshot, built, card, context, ev, frame, halves, img, l, link, mock, mockupAvailable, pair, part, picture, previewBuilt, screen, shot, spec, target, url, view, x | a, available, box, bshot, built, context, ev, frame, halves, img, l, link, mock, mockupAvailable, pair, part, picture, previewBuilt, screen, shot, spec, target, url, view, x | in: box, card; out: a, box, link, part |
| renderCard 6052–6052 | if !sentAvailable(card) | part | part | in: part; out: part |
| renderCard 6054–6057 | if card.mockup && thread().slug | a, ev, mockupAvailable, previewBuilt, target, view | ev, view | in: a, mockupAvailable, previewBuilt, target; out: ev |
| renderCard 6061–6061 | if !card.mockup | box, shot | box | in: box, shot; out: box |
| renderCard 6065–6065 | if sentAvailable(card) | built, card, l | built, l | in: built, card; out: built |
| renderCard 6067–6067 | if !thread().slug | mock | mock | in: mock; out: mock |
| renderCard 6068–6076 | else !thread().slug | available, card, context, ev, frame, link, mock, mockupAvailable, picture, previewBuilt, spec, target, url | available, context, ev, frame, link, mockupAvailable, picture, spec, url | in: card, mock, mockupAvailable, previewBuilt, target; out: link |
| renderCard 6080–6088 | case 'file' | box, card, d, p | box, d, p | in: box, card; out: box, d |
| renderCard 6083–6083 | if !sentAvailable(card) | box | box | in: box; out: box |
| renderCard 6084–6086 | else !sentAvailable(card) | box, card, d, p | box, d, p | in: box, card; out: box, d |
| renderCard 6085–6085 | if sentPreview(card) | box, card, p | box, p | in: box, card; out: box |
| renderCard 6089–6099 | case 'stub' | a, box, card, link | a, box, link | in: box, card; out: box, link |
| renderCard 6090–6092 | if card.adds_to | box, card | — | in: box, card; out: — |
| renderCard 6092–6092 | else card.adds_to | box, card | — | in: box, card; out: — |
| renderCard 6100–6151 | case 'sudo' | actions, box, card, f, facts, open, pending, result, state, ul, warn | actions, box, f, facts, open, pending, result, state, ul, warn | in: box, card; out: actions, box, facts, result, state |
| renderCard 6104–6110 | if (card.editable \|\| []).length | box, card, f, ul, warn | box, f, ul, warn | in: box, card; out: box |
| renderCard 6118–6120 | if card.retracted_at | — | — | in: —; out: — |
| renderCard 6120–6149 | else card.retracted_at | actions, box, card, open, pending, result, state | actions, box, open, pending, result | in: box, card, state; out: actions, box, result |
| renderCard 6120–6131 | if state === 'waiting' | actions, box, card, open, pending | actions, box, open, pending | in: box, card; out: actions, box |
| renderCard 6131–6149 | else state === 'waiting' | box, card, result, state | box, result | in: box, card, state; out: box, result |
| renderCard 6122–6126 | if /^https:\/\//.test(String(card.url)) | actions, card, open | actions, open | in: actions, card; out: actions |
| renderCard 6131–6133 | if state === 'running' | box | box | in: box; out: box |
| renderCard 6133–6149 | else state === 'running' | box, card, result, state | box, result | in: box, card, state; out: box, result |
| renderCard 6135–6139 | if state === 'ran' | card, result | result | in: card, result; out: result |
| renderCard 6139–6147 | else state === 'ran' | card, result, state | result | in: card, result, state; out: result |
| renderCard 6137–6137 | if card.output | card, result | result | in: card, result; out: result |
| renderCard 6138–6138 | if card.truncated | result | result | in: result; out: result |
| renderCard 6139–6141 | if state === 'declined' | result | result | in: result; out: result |
| renderCard 6141–6147 | else state === 'declined' | card, result, state | result | in: card, result, state; out: result |
| renderCard 6141–6143 | if state === 'expired' | result | result | in: result; out: result |
| renderCard 6143–6147 | else state === 'expired' | card, result, state | result | in: card, result, state; out: result |
| renderCard 6143–6145 | if state === 'cancelled' | result | result | in: result; out: result |
| renderCard 6145–6147 | else state === 'cancelled' | card, result | result | in: card, result; out: result |
| renderCard 6152–6216 | case 'command' | actions, box, card, closed, facts, result, sending, state, stopping | actions, box, closed, facts, result, sending, state, stopping | in: box, card; out: actions, box, closed, sending, state |
| renderCard 6163–6165 | if card.retracted_at | — | — | in: —; out: — |
| renderCard 6165–6214 | else card.retracted_at | actions, box, card, closed, result, sending, state, stopping | actions, box, closed, result, sending, stopping | in: box, card, state; out: actions, box, closed, sending |
| renderCard 6165–6179 | if state === 'waiting' | actions, box, card, closed, sending | actions, box, closed, sending | in: box, card; out: actions, box, closed, sending |
| renderCard 6179–6214 | else state === 'waiting' | actions, box, card, closed, result, sending, state, stopping | actions, box, closed, result, sending, stopping | in: box, card, state; out: actions, box, closed, sending |
| renderCard 6169–6173 | if commandAsk[card.id] && !sending | actions, card, closed | actions | in: actions, card, closed; out: actions |
| renderCard 6173–6177 | else commandAsk[card.id] && !sending | actions, card, closed, sending | actions | in: actions, card, closed, sending; out: actions |
| renderCard 6179–6188 | if state === 'starting' | actions, box, card, closed, sending | actions, box, closed, sending | in: box, card; out: actions, box, closed, sending |
| renderCard 6188–6214 | else state === 'starting' | actions, box, card, closed, result, sending, state, stopping | actions, box, closed, result, sending, stopping | in: box, card, state; out: actions, box, closed, sending |
| renderCard 6188–6198 | if state === 'running' | actions, box, card, closed, sending, stopping | actions, box, closed, sending, stopping | in: box, card; out: actions, box, closed, sending |
| renderCard 6198–6214 | else state === 'running' | box, card, result, state | box, result | in: box, card, state; out: box |
| renderCard 6196–6196 | if card.output | box, card | box | in: box, card; out: box |
| renderCard 6197–6197 | if card.truncated | box | box | in: box; out: box |
| renderCard 6200–6202 | if state === 'ran' | card, result | result | in: card, result; out: result |
| renderCard 6202–6210 | else state === 'ran' | card, result, state | result | in: card, result, state; out: result |
| renderCard 6202–6204 | if state === 'declined' | result | result | in: result; out: result |
| renderCard 6204–6210 | else state === 'declined' | card, result, state | result | in: card, result, state; out: result |
| renderCard 6204–6206 | if state === 'expired' | result | result | in: result; out: result |
| renderCard 6206–6210 | else state === 'expired' | card, result, state | result | in: card, result, state; out: result |
| renderCard 6206–6208 | if state === 'cancelled' | result | result | in: result; out: result |
| renderCard 6208–6210 | else state === 'cancelled' | card, result | result | in: card, result; out: result |
| renderCard 6211–6211 | if state !== 'declined' && state !== 'expired' && card.output | card, result | result | in: card, result; out: result |
| renderCard 6212–6212 | if state !== 'declined' && state !== 'expired' && card.truncated | result | result | in: result; out: result |
| renderCard 6217–6363 | case 'private_secret' | actions, addFact, badgeText, box, card, cell, closed, codeBox, codeParts, copyLabel, d, destParts, grid, hasKnownGrant, hostName, idx, label, left, machineName, meta, metaParts, note, opName, openBtn, openTarget, pairRow, part, pePanel, row, sending, setupBtn, setupTarget, state, status, sub, toolName, val | actions, addFact, badgeText, box, cell, closed, codeBox, codeParts, copyLabel, d, destParts, grid, hasKnownGrant, hostName, idx, label, left, machineName, meta, metaParts, note, opName, openBtn, openTarget, pairRow, part, pePanel, row, sending, setupBtn, setupTarget, state, status, sub, toolName, val | in: box, card; out: actions, box |
| renderCard 6226–6246 | if card.retracted_at \|\| state === 'expired' \|\| state === 'cancelled' \|\| state === 'unconfirmed' \|\| state === 'cancelling' | badgeText, box, card, d, hostName, machineName, meta, metaParts, row, state, toolName | badgeText, box, meta, metaParts, row | in: box, card, d, hostName, machineName, state, toolName; out: box, row |
| renderCard 6238–6243 | if metaParts.length | box, meta, metaParts | box, meta | in: box, metaParts; out: box |
| renderCard 6241–6241 | if metaParts.length > 1 | meta, metaParts | meta | in: meta, metaParts; out: meta |
| renderCard 6244–6244 | if d.reason | box, d | box | in: box, d; out: box |
| renderCard 6248–6266 | if state === 'unavailable' \|\| state === 'blocked' \|\| state === 'refused' | box, d, destParts, hostName, machineName, note, opName, row, state, status, toolName | box, destParts, note, row, status | in: box, d, hostName, machineName, opName, state, toolName; out: box, row |
| renderCard 6260–6260 | if destParts.length | box, destParts | box | in: box, destParts; out: box |
| renderCard 6268–6287 | if state === 'supplied' | box, codeParts, d, hasKnownGrant, hostName, idx, machineName, opName, part, row, sub, toolName | box, codeParts, hasKnownGrant, idx, part, row, sub | in: box, d, hostName, machineName, opName, toolName; out: box, row |
| renderCard 6278–6278 | if idx > 0 | sub | sub | in: sub; out: sub |
| renderCard 6282–6284 | if hasKnownGrant | sub | sub | in: sub; out: sub |
| renderCard 6299–6299 | if !val | — | — | in: —; out: — |
| renderCard 6307–6307 | if hostName | addFact, hostName | — | in: addFact, hostName; out: — |
| renderCard 6308–6308 | if opName | addFact, opName | — | in: addFact, opName; out: — |
| renderCard 6309–6309 | if grid.childNodes.length | box, grid | box | in: box, grid; out: box |
| renderCard 6312–6321 | if d.code && pePanel.savedOrigin && !pePanel.formOpen && pePanel.box | box, codeBox, d, left, pairRow, pePanel | box, codeBox, left, pairRow | in: box, d, pePanel; out: box, codeBox, left |
| renderCard 6321–6331 | else d.code && pePanel.savedOrigin && !pePanel.formOpen && pePanel.box | box, codeBox, d, left, pePanel | box, codeBox, left | in: box, d, pePanel; out: box |
| renderCard 6322–6329 | if d.code | box, codeBox, d, left | box, codeBox, left | in: box, d; out: box |
| renderCard 6330–6330 | if pePanel.box | box, pePanel | box | in: box, pePanel; out: box |
| renderCard 6333–6335 | if pePanel.savedOrigin && !pePanel.formOpen | box | box | in: box; out: box |
| renderCard 6335–6337 | else pePanel.savedOrigin && !pePanel.formOpen | box, pePanel | box | in: box, pePanel; out: box |
| renderCard 6335–6337 | if !pePanel.eligible | box | box | in: box; out: box |
| renderCard 6343–6349 | if pePanel.savedOrigin && !pePanel.formOpen | actions, card, closed, copyLabel, d, openBtn, openTarget, pePanel | actions, openBtn, openTarget | in: actions, card, closed, copyLabel, d, pePanel; out: actions |
| renderCard 6349–6357 | else pePanel.savedOrigin && !pePanel.formOpen | actions, card, closed, copyLabel, d, pePanel, setupBtn, setupTarget | actions, setupBtn, setupTarget | in: actions, card, closed, copyLabel, d, pePanel; out: actions |
| renderCard 6351–6356 | if pePanel.eligible && !pePanel.formOpen | actions, card, closed, d, setupBtn, setupTarget | actions, setupBtn, setupTarget | in: actions, card, closed, d; out: actions |
| renderCard 6358–6358 | if pePanel.eligible | box, card | — | in: box, card; out: — |
| renderCard 6364–6380 | case 'lesson' | box, card, line, link, m, marks, plural, snap, verb | box, line, link, m, marks, plural, snap, verb | in: box, card; out: box |
| renderCard 6369–6369 | if snap.provider | marks, snap | marks | in: marks, snap; out: marks |
| renderCard 6370–6370 | if snap.project | marks, snap | marks | in: marks, snap; out: marks |
| renderCard 6373–6373 | if card.why | card, line | line | in: card, line; out: line |
| renderCard 6381–6382 | default | — | — | in: —; out: — |
| renderCard 6384–6386 | if card.retracted_at \|\| ['offer', 'question', 'reach', 'permit', 'approval'].includes(card.kind) \|\| (card.kind === 'check' && Boolean(agentName(card.answere | box, card, t | box, t | in: box, card; out: box |
| renderCard 6385–6385 | if t | box, t | box | in: box, t; out: box |
| renderCard 6387–6387 | if cardErrors[card.id] | box, card | box | in: box, card; out: box |
| renderCard 6388–6392 | if card.kind === 'command' | actions, box, error | actions, error | in: box; out: — |
| renderCard 6391–6391 | if error && actions | actions, box, error | — | in: actions, box, error; out: — |
| renderCard 6393–6393 | if frozen() && !isArtifact(card) && card.kind !== 'image' | box, n | n | in: box; out: — |

## Alias checks and order consequences

`fillFiles` clears and fills its argument, so both `filesEl` and `filesPanel` are written through aliases at `renderFiles` (`viewer/pages/thread.js:2268-2269,2335-2339`); the direct-reference table does not count those writes. `renderCard` passes `formCache` into `WCDiagram.draw`; the form path calls `formInto`, which writes the Map with `cache.set` (`viewer/pages/thread.js:1099,6027`; `viewer/pages/diagram.js:64-74,281-284`). Treat that as a write from G14 in any ownership plan. `WCNotices.first` and `mark` query the passed `chatEl`, and `mark` writes notice storage rather than the element (`viewer/pages/nav.js:73-79`). `delegationBarEl`, `filesToggle`, `followBtn`, `followList`, `copyEl` and `searchOpen` are DOM nodes moved into their receivers at the listed call sites; identity matters when moved. `Object.keys`/`entries` inspect the listed records; `getComputedStyle` inspects `msgEl`. The remaining direct escapes in the preceding list include primitive strings, constants and function values; they are included to make the conservative filter auditable.

At load, `el` is called at line 27 before its declaration at 1105; its body only creates and configures a DOM element (`viewer/pages/thread.js:27-32,1105-1110`). Voice setup receives `submitVoiceMessage` and `threadPageOpen` before their declarations (`viewer/pages/thread.js:7373-7387`). Any proposed separate closure/export must make these functions available before the respective call. Cross-group function calls in the matrix also require a shared interface available before callbacks invoke them; moving declarations into isolated IIFEs removes the original IIFE's hoisting.

`poll()` starts `refreshReview()` and `fetchChat()` at 7658; initially `data` is null so the review path returns, and `fetchChat()` starts the chat fetch at 7040 before yielding (`viewer/pages/thread.js:88,6955-6972,7019-7040,7658`). `loadAccountNames()` immediately starts the second request at 7659 (`viewer/pages/thread.js:6630-6632,7659`). `wcPoller` installs an interval and a visibility listener at 7660; visibility can call the tick early (`viewer/pages/nav.js:3-15`). `deliveryRetrying`, `resumingChat` and `queuedNoteSig` initialize after these calls at 7661; preserve their initialization before any asynchronous render continuation or event can read them (`viewer/pages/thread.js:7661-7684`). The synchronous source table reports no direct pre-declaration let/const reference, but it is not an interprocedural proof against helper callbacks or a new script boundary.

For repeated events, preserve phase as well as registration order. The mockup keydown listener is capture phase and can stop propagation (2384-2400), while the follow and files/menu keydown listeners are bubble phase (1714-1716,2401-2407); splitting must preserve their modal precedence. The two document click handlers close the header menu and follow menu respectively (1444-1448,1708-1713). The three visibility handlers refresh follow, copy, and notices (1720-1722,2187,6741), followed by the poller's own visibility listener (7660; viewer/pages/nav.js:9-13). The repeated resize and scroll registrations shown above should remain ordered; no stronger dependency between those particular handlers was established.

## Not checked

- General alias, indirect call and dynamic target equivalence: the analysis intentionally does not follow arbitrary aliases or infer indirect callbacks, so the inventory and call matrix are a conservative starting point for the eventual interfaces. In particular, synchronous re-entry by every external helper during initialization was not proven; preserve original sequencing and check helper contracts when implementing.
