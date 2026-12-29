// Used once for this split; the thread modules own these names now.
'use strict';
const words = (text) => text.split(' ').filter(Boolean);
// File, job comment, every old top-level name it takes, its start functions, and each changing value it
// owns: a let, or an object, map, set or array whose contents change after creation (page elements aside).
const file = (job, names, starts = '', changing = '') => ({ job, names: words(names), starts: words(starts), changing: words(changing) });

module.exports = {
  'page.js': file('Ids, elements, requests, small builders; imports nothing',
    'tools PROVIDER_LABEL splitProviders API id T $ errorEl headEl deadEl pinnedEl delegationBarEl filesEl filesPanel chatEl queuedNote msgEl sendBtn '
      + 'filesSheet filesClose asidePanel composerEl shellEl wideScreen el button SVG icon ICON prose base safeUrl post put cap sentence things'),
  'thread-data.js': file('What the loaded thread says',
    'data sigs sync thread special isMulti projectName planRoot titleOf isArtifact slug leads isAgentCardQueueEntry waitingEntries frozen liveLead '
      + 'heldQueueOpen leadReachable canSendNow cantSendWhy activeTurn leadWorking leadSession live sinceImport agentName followUpdateOf',
    '',
    'data sigs'),
  'chat-view.js': file('Which part of the chat is loaded',
    'compactView compactLatest compactBehind viewEpoch navigationToken olderRequest timelineVersion olderError sourceNotices sourceNoticeRevealed '
      + 'sourceNoticeLimit sourceNoticeRevision sourceNoticeNext sourceNoticeRequest sourceNoticeVersion olderButton cutoffOf projectedNotices comparisonOf '
      + 'comparisonCard compactData withArchiveFloor pageView joinLatest updateOlderButton compactPage installView supersedeView loadOlder refreshInterval '
      + 'noticeOpening resetCompactNotices syncCompactNotices',
    'startOlderButton',
    'compactView compactLatest compactBehind viewEpoch navigationToken olderRequest timelineVersion olderError sourceNotices sourceNoticeRevealed '
      + 'sourceNoticeLimit sourceNoticeRevision sourceNoticeNext sourceNoticeRequest sourceNoticeVersion noticeOpening'),
  'navigation.js': file('Search, jumping to an entry',
    'searchPanel searchOpen searchInput searchStatus searchResults searchGeneration searchAction searchSnapshot invalidateSearch searchMessage searchTools '
      + 'searchJumps searchForeground closeSearch openSearch runSearch openSearchHit chatTarget localMockupTarget selectInGroup focusChatTarget initialHash '
      + 'followChatHash',
    'startSearch startChatFocus',
    'searchGeneration searchAction searchSnapshot initialHash'),
  'layout.js': file('Scroll place, sticky heights, jump buttons, side columns',
    'nearBottom chatPlace restorePlace showError syncStickyHeights noticeViewportTop markVisibleNotices decisionId decisionJump latestJump isOpenDecision '
      + 'decisionInChat cardInView syncJump clearEdgeReveal cachedThread isPersonalAssistant listCollapsed applyListCollapsed applySideCollapsed colSideEl',
    'startColumns startStickyHeights startNoticeMarks startJumps',
    'decisionId cachedThread isPersonalAssistant listCollapsed applySideCollapsed'),
  'composer.js': file('Message box, files, sending',
    'DRAFT_KEY PAUSED_DRAFT_KEY readDraft writeDraft mergeScrubbedDraft readPausedDraft writePausedDraft sizeMsg uploading guardApi hasCredential '
      + 'stripCredentials makeDraftWarn plUploadingId plFailedIds attachments fileInput chips attachmentError DRAFT_FILES_KEY saveDraftFiles loadDraftFiles '
      + 'renderAttachments addFiles enterSends syncComposerControls',
    'startComposer',
    'uploading plUploadingId plFailedIds attachments'),
  'drafts.js': file('Paused and shared drafts',
    'composerBoxEl composerWarnEl composerPaused pausedSafeDraft pausedLiveDraft persistPausedState syncComposerGuard draftReady plStore plUnsub plSnap '
      + 'plBaseText plInitPromise plFlushPromise plFlushNeeded plSignalPromise plSignalNeeded plReconcilePromise plReconcileNeeded composerConflictEl '
      + 'newEntryId applyPlSnapshot closePlDraft flushPlDraft onPlSignal acknowledgePlTakeBack reconcilePlPending initLegacyDraft initDraftForThread',
    'startDrafts',
    'composerWarnEl composerPaused pausedSafeDraft pausedLiveDraft draftReady plStore plUnsub plSnap plBaseText plInitPromise plFlushPromise plFlushNeeded '
      + 'plSignalPromise plSignalNeeded plReconcilePromise plReconcileNeeded composerConflictEl'),
  'messages.js': file('Pending, send now, take back',
    'pending startError takingBack restoredTakeBacks pendingRecoveries sendingNow sendAsUser humanMatchesText findWaitingIndex pendingText '
      + 'matchedLegacyRows reconcilePending humanCount sendNow showTakeBackNote removePending restoreTakenBack takeBack',
    'startTakeBackNote',
    'pending startError takingBack restoredTakeBacks pendingRecoveries sendingNow matchedLegacyRows'),
  'waiting-bubbles.js': file('Messages not yet delivered, the delivery note, Retry and Resume chat',
    'buildPendingEntries archivedQueueEntries refreshPendingBubbles splitAttached attachedRow syncQueuedNote deliveryRetrying resumingChat queuedNoteSig '
      + 'retryDelivery resumeChat renderDeliveryNote',
    '',
    'deliveryRetrying resumingChat queuedNoteSig'),
  'head-menu.js': file('Menu, Stop, verification, group',
    'groupSaving groupSeq groupError verifySaving verifySeq verifyError menuOpen stoppingTurn stopError headDirty pointerDownInHead pressedMenuAction '
      + 'verifyRefocus stopTurn LEVELS verificationControl setVerification setGroup focusHead groupFocused setMenuOpen flushHead holdingMenuAction '
      + 'pointerReleased closeMenuSoon menuDot headControl menuToggle updateMenuIndicator',
    'startHeadMenu',
    'groupSaving groupSeq groupError verifySaving verifySeq verifyError menuOpen stoppingTurn stopError headDirty pointerDownInHead pressedMenuAction '
      + 'verifyRefocus'),
  'head.js': file('Header, handoff card',
    'TRY_MULTI EXPORT_MULTI handoffState handoffKey renderHead download handoffAction renderHandoff headSignature',
    '',
    'handoffState handoffKey'),
  'archive.js': file('Archive confirmations and requests',
    'archiveAsk exportAsk ARCHIVE_REQUEST_KEY readArchiveRequest archiveRequest archiveSending archiveEpoch archiveFocusHead mergedArchiveAsk '
      + 'ARCHIVE_TITLES archiveReasons archiveStatusNode archiveBusy saveArchiveRequest newConfirmationId archiveWarnings archiveWarningsNode archiveRefused '
      + 'archiveReceipt ARCHIVE_NOTE redrawArchive doArchive sendArchive acceptArchive reconcileArchiveRequest moveMergedConfirmToHeader',
    '',
    'archiveAsk exportAsk archiveRequest archiveSending archiveEpoch archiveFocusHead mergedArchiveAsk'),
  'follows.js': file('Followed threads, schedules, delegation bar',
    'follows followsLoaded followsLoading followsError followsOpen followsLoadedThread followListSig followStopping followsSeq followWrap followBtn '
      + 'followList scheduleWrap schedules loadFollows closeFollows captureFollowFocus restoreFollowFocus stopFollowDelegation renderFollowControls '
      + 'delegationEpoch delegationStopping delegationStopError stopDelegationFromBanner renderDelegationBar',
    'startDelegationBar startFollows',
    'follows followsLoaded followsLoading followsError followsOpen followsLoadedThread followListSig followStopping followsSeq schedules delegationEpoch '
      + 'delegationStopping delegationStopError'),
  'files.js': file('Files panel, file links, Your copy',
    'copyEl copy plural canFinish copyLines copyNeedsYou copyShown mountCopy renderCopy drawCopy copyTake copyButton copyErrorText copyLoad copyFresh '
      + 'copySchedule copyWrite filesToggle imageHref pictureHref asideTitle pictureList slugQuery docHref docDownload REMOVED humanSize sentList sentName '
      + 'sentUrl sentImageLink SAFE_STORED storedNames archiveFileState sentAvailable previewAvailable AVAILABLE_NOTE sentPreview earlierRounds filesCount '
      + 'fillFiles renderFiles sheetFocusKey keepSheetFocus behindSheet setPanel trapTab',
    'startFilesToggle startCopy startFilesPanel startFilesKeys',
    'copy'),
  'stub.js': file('Saved idea and failed start forms',
    'stubEl baseEl stubEditing stubSaving stubEditError stubEditGen stubBase stubDraft stubConflict stubRecovery stubFields baseCard baseRetrying '
      + 'baseRetryError prLink machineOf baseMembers branchFields dropFields buildBaseCard renderBaseProblem retryBase canEditStub stubDirty stubField '
      + 'renderStubEditor renderStub openStub',
    '',
    'stubEditing stubSaving stubEditError stubEditGen stubBase stubDraft stubConflict stubRecovery stubFields baseCard baseRetrying baseRetryError'),
  'lead-status.js': file('Lead waiting or gone, helper strip',
    'waitEl renderDead clock waitingLine accountNames loadAccountNames renderWait leadStep workingLabel helpersEl helpersToggle helpersSummary helpersList '
      + 'HELPERS_KEY helpers helpersSig helpersFetching helpersSeq helpersOpen LAUNCH_STEP ACCOUNT_STEP helperElapsed helperSummary helperHref helpersEligible '
      + 'dropHelpers renderHelpers syncHelpers pollHelpers',
    'startHelpers',
    'accountNames leadStep helpers helpersSig helpersFetching helpersSeq helpersOpen'),
  'chat.js': file('Drawing chat rows',
    'seenCutoffKey seenCutoff fallbackTimeline fallbackGallery pinnedIds placeIds CARD_KINDS cardHasTerminal cardSig reconcile humanDetails itemSigs '
      + 'humanParts itemSig chatRenderSeq renderChat selectingInChat',
    'startSelection',
    'seenCutoffKey seenCutoff humanDetails itemSigs chatRenderSeq'),
  'voice-replies.js': file('Voice playback and submission',
    'voiceDrawnKeys voiceHighWater processVoiceEntries timelineEntryTimes newestEntryTime timeForEntry speakVoiceCandidate voiceAnchor submitVoiceMessage '
      + 'threadPageOpen',
    'startVoice',
    'voiceDrawnKeys voiceHighWater'),
  'private-entry.js': file('Private credential entry',
    'privateSecretSending privateSecretCopied privateSecretForms dismissedExposedWarnings privateEntryStorageRev privateEntryExpiryTick '
      + 'privateEntryExpiryTimer privateSecretPress copyPrivateSecretCode formatPrivateExpiry privateSecretData currentPrivateSecretCard '
      + 'isEligiblePrivateRequest readPrivateEntry privateEntryCardSig prunePrivateSecretForms syncDeferredPrivateSecretCards schedulePrivateEntryExpiry '
      + 'openPrivateSecretForm closePrivateSecretForm savePrivateSecretForm removePrivateSecretForm openPrivateEntry buildPrivateEntryPanel',
    'startPrivateEntry',
    'privateSecretSending privateSecretCopied privateSecretForms dismissedExposedWarnings privateEntryStorageRev privateEntryExpiryTick '
      + 'privateEntryExpiryTimer'),
  'card-actions.js': file('Pressing and answering cards',
    'cardErrors pressing copied declining commandAsk commandSending commandRefreshSeq commandRefreshTokens clearCoveredCommandRefreshes refreshCommandCards '
      + 'answerFocus answerDrafts answerCaret sudoPress commandPress askToRun press dismissCard pickedLabel answeredTag ownWords head seal',
    '',
    'cardErrors pressing copied declining commandAsk commandSending commandRefreshSeq commandRefreshTokens answerFocus answerDrafts answerCaret'),
  'cards.js': file('Picks the drawing function; pictures, files, small cards',
    'LESSON_ROLE_PLURAL formCache spotButton groupNames groupNamesRead keyName renderCard',
    '',
    'formCache groupNames groupNamesRead'),
  'cards-plan.js': file('Plan and approval cards',
    'OFFER_CHOICES choices ideaOpen deferredOpen followUpOpen scopeKey usableFollowUpScope REUSE_NOTE followUpConsequence followUpReuseNote '
      + 'followUpDisclosure approvalAnswers deferredLabel savedLists savedListTitle savedListWords choosable savedListActions pinnedCard',
    '',
    'ideaOpen deferredOpen followUpOpen'),
  'cards-progress.js': file('Round and progress cards',
    'roundFolds progressOpen chatProgressOpen gapProgressOpen chatGapProgressOpen pinnedGapDetails chatGapDetails progressWords roundName nextRoundWords',
    '',
    'roundFolds progressOpen chatProgressOpen gapProgressOpen chatGapProgressOpen pinnedGapDetails chatGapDetails'),
  'cards-finish.js': file('Completion and check cards',
    'nextAsk threadLinkRow prNumber prLabel mergedRepos prRows',
    '',
    'nextAsk'),
  'cards-requests.js': file('Permission and command cards',
    ''),
  'pins.js': file('Pinned strip, package data',
    'PINNED_KINDS packageSummaries packageSummariesLoaded packageSummariesLoading packageStages PINS_KEY pinsFolded openMerged pinLabel renderPinned '
      + 'relatedPackageIds pickRelatedStages refreshPackageInfo',
    'startPins',
    'packageSummaries packageSummariesLoaded packageSummariesLoading packageStages pinsFolded'),
  'gallery.js': file('Gallery row, comparison groups',
    'gallerySelection galleryDefault gallerySet galleryMember gallerySignature galleryShortcut selectGallery renderGallery historyDate '
      + 'updateGalleryHistorySummary populateGallery updateGallery comparisonFile comparisonStatus renderComparison',
    '',
    'gallerySelection'),
  'mockups.js': file('Versions, groups, replies, approvals',
    'groupPicks LABELLED_SETS setLabel changedOf memberOf versionAt versionName sourceVersion screenRows screenLabels chip buildGroup replyEyebrow '
      + 'replyScope replyByline renderMockupReply approvalLabel approvalStatus approvalClosed renderApprovalGroup',
    '',
    'groupPicks'),
  'mockup-overlay.js': file('Mockups popup',
    'overlay overlayVersions overlaySet overlayVersion overlayDefault draftScreens heldCard popupGone popupResolve popupClick popupOpenerKey filesEntry '
      + 'openMockups stepScreen closeMockups popupDeps paintTool updateOverlay',
    'startOverlayKeys',
    'overlay draftScreens'),
  'refresh.js': file('Fetching and drawing the page, and the agent permission prompt',
    'POLL_MS render refreshLocalDisplays rememberSeen chatEtags pollInFlight poll fetchChat reviewing deciding reviewKey reviewHelper reviewingLead '
      + 'clearReview refreshReview tick',
    'startReview startPolling',
    'chatEtags pollInFlight reviewing deciding reviewKey reviewHelper'),
};
