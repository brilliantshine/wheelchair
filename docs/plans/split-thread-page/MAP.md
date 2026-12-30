# Thread page split map

Checked against `5083936befc89a19a4137e219c7745f2e13da4cb` (origin/main), covering `viewer/pages/thread.js`. See [state and call inventory](../../maps/thread-page-state.md) for the full source ranges, proposed owners, writer and reader table, matrix, branch handoffs and ordered load-time statements. See [thread-page environment](../../maps/thread-page-environment.md) for script loading, serving, caching, earlier splits, tests, lint and docs.

The IIFE creates its DOM and state, installs handlers and observers, starts chat polling, and renders the response; subsequent events and polls use the same shared bindings (`viewer/pages/thread.js:1-33,6527-6531,7019-7040,7658-7661`).

```text
initialize state and DOM -> install handlers -> poll chat -> render -> user actions / next poll
```

## Findings for the split

The inventory proposes 17 contiguous source groups covering all 7,695 lines and assigns every top-level declaration to one group. Sixteen are at most 480 lines; G14 is 931 lines because `renderCard` alone spans 5465–6395. These are suggestions for sizing and tracing, not final file interfaces. `renderCard` has 836 own lines; `renderHead` spans 1724–1928 and has 202 own lines; both exceed the new-function limit; existing oversized functions can be moved unchanged under the frozen-size rule, while newly extracted functions must satisfy that limit. No other top-level function spans more than 250 lines (`viewer/pages/thread.js:1724-1928,5465-6395`; `CONTRIBUTING.md`, Code size and linting). Branch-level inputs, outputs and local references are in the state map.

The parser found 617 IIFE bindings: 306 variable bindings, including 136 `let` bindings, and 311 function declarations. Under the requested direct-write definition, **89 values have writers in more than one proposed group**. A declaration-group owner is only a suggestion; several DOM nodes and objects have cross-group writers. This exact list includes all detected writer sites (line numbers are in `viewer/pages/thread.js`):

- packageSummaries (declaration 18; load time:18 G01, refreshPackageInfo:6922 G16)
- packageSummariesLoaded (declaration 19; load time:19 G01, refreshPackageInfo:6923 G16)
- packageSummariesLoading (declaration 20; load time:20 G01, refreshPackageInfo:6915 G16, refreshPackageInfo:6917 G16, refreshPackageInfo:6924 G16, refreshPackageInfo:6929 G16)
- packageStages (declaration 21; load time:21 G01, refreshPackageInfo:6941 G16)
- errorEl (declaration 24; showError:1169 G03, showError:1169 G03, renderHead:1799 G05, renderHead:1799 G05)
- headEl (declaration 24; renderHead:1738 G05, openMockups:5199 G12, closeMockups:5281 G12, closeMockups:5289 G12)
- delegationBarEl (declaration 27; load time:28 G01, load time:31 G01, renderDelegationBar:6563 G15, renderDelegationBar:6564 G15)
- queuedNote (declaration 33; syncQueuedNote:6773 G15, renderDeliveryNote:7685 G17)
- msgEl (declaration 34; syncComposerGuard:590 G02, syncComposerGuard:602 G02, syncComposerGuard:620 G02, syncComposerGuard:632 G02, syncComposerGuard:650 G02, syncComposerGuard:653 G02, applyPlSnapshot:686 G02, applyPlSnapshot:690 G02, initLegacyDraft:860 G02, initLegacyDraft:864 G02, restoreTakenBack:3660 G09, syncComposerControls:6747 G15, syncComposerControls:6760 G15, load time:7367 G17)
- sendBtn (declaration 34; syncComposerGuard:591 G02, syncComposerGuard:651 G02, syncComposerGuard:654 G02, load time:913 G02, syncComposerControls:6748 G15)
- filesSheet (declaration 35; setPanel:2363 G06, openMockups:5165 G12)
- data (declaration 88; load time:88 G01, installView:259 G01, acceptArchive:2488 G06, fetchChat:7110 G16)
- gallerySelection (declaration 89; load time:89 G01, focusChatTarget:351 G01, focusChatTarget:352 G01, focusChatTarget:353 G01, focusChatTarget:384 G01, gallerySet:4371 G10, selectGallery:4386 G10)
- compactView (declaration 91; load time:91 G01, installView:257 G01, fetchChat:7102 G16)
- compactLatest (declaration 91; load time:91 G01, acceptArchive:2488 G06, fetchChat:7076 G16, fetchChat:7102 G16)
- compactBehind (declaration 91; load time:91 G01, installView:258 G01, fetchChat:7103 G16)
- navigationToken (declaration 91; load time:91 G01, loadOlder:269 G01, focusChatTarget:359 G01, load time:443 G01, fetchChat:7078 G16, fetchChat:7099 G16, load time:7418 G17)
- sourceNotices (declaration 93; load time:93 G01, resetCompactNotices:6663 G15)
- sourceNoticeRevealed (declaration 93; load time:93 G01, resetCompactNotices:6664 G15)
- sourceNoticeLimit (declaration 93; load time:93 G01, loadOlder:273 G01, loadOlder:278 G01, resetCompactNotices:6665 G15)
- sourceNoticeRevision (declaration 93; load time:93 G01, resetCompactNotices:6666 G15, syncCompactNotices:6697 G15, syncCompactNotices:6704 G15)
- sourceNoticeNext (declaration 93; load time:93 G01, resetCompactNotices:6667 G15, syncCompactNotices:6690 G15, syncCompactNotices:6695 G15, syncCompactNotices:6702 G15, syncCompactNotices:6703 G15)
- sourceNoticeRequest (declaration 93; load time:93 G01, resetCompactNotices:6668 G15, syncCompactNotices:6680 G15, syncCompactNotices:6726 G15)
- sourceNoticeVersion (declaration 93; load time:93 G01, loadOlder:284 G01, resetCompactNotices:6669 G15, syncCompactNotices:6712 G15)
- initialHash (declaration 420; load time:420 G01, fetchChat:7141 G16)
- uploading (declaration 472; load time:472 G01, load time:7288 G17, load time:7334 G17, load time:7344 G17, load time:7370 G17)
- plUploadingId (declaration 670; load time:670 G02, load time:7288 G17, load time:7293 G17, load time:7317 G17, load time:7334 G17)
- plFailedIds (declaration 671; renderAttachments:7186 G16, load time:7288 G17, load time:7313 G17, load time:7321 G17)
- pending (declaration 941; load time:941 G02, reconcilePending:3015 G07, reconcilePending:3063 G07, renderChat:3104 G08, fetchChat:7126 G16)
- stubEditing (declaration 943; load time:943 G02, renderStubEditor:2671 G07, renderStubEditor:2690 G07, renderStubEditor:2702 G07, renderStub:2754 G07, render:6822 G15)
- stubSaving (declaration 943; load time:943 G02, renderStubEditor:2682 G07, renderStubEditor:2690 G07, renderStubEditor:2693 G07, render:6822 G15)
- stubEditError (declaration 943; load time:943 G02, renderStubEditor:2671 G07, renderStubEditor:2681 G07, renderStubEditor:2690 G07, renderStubEditor:2700 G07, renderStubEditor:2706 G07, renderStub:2754 G07, render:6822 G15)
- stubEditGen (declaration 943; load time:943 G02, renderStubEditor:2668 G07, renderStubEditor:2671 G07, renderStub:2754 G07, render:6820 G15)
- stubBase (declaration 944; load time:944 G02, renderStubEditor:2671 G07, renderStubEditor:2690 G07, renderStubEditor:2699 G07, renderStub:2755 G07)
- stubDraft (declaration 944; load time:944 G02, renderStubEditor:2671 G07, renderStubEditor:2690 G07, renderStub:2757 G07)
- stubConflict (declaration 944; load time:944 G02, renderStubEditor:2671 G07, renderStubEditor:2690 G07, renderStubEditor:2698 G07, renderStubEditor:2702 G07, renderStub:2754 G07, render:6822 G15)
- stubRecovery (declaration 944; load time:944 G02, renderStubEditor:2668 G07, renderStubEditor:2690 G07, renderStubEditor:2703 G07, renderStub:2754 G07, render:6821 G15)
- stubFields (declaration 945; load time:945 G02, renderStubEditor:2631 G07, renderStub:2717 G07)
- baseCard (declaration 946; load time:946 G02, renderBaseProblem:2567 G06, renderBaseProblem:2568 G06)
- baseRetrying (declaration 946; load time:946 G02, retryBase:2594 G06, retryBase:2602 G06)
- baseRetryError (declaration 946; load time:946 G02, renderBaseProblem:2567 G06, retryBase:2594 G06, retryBase:2600 G06)
- ideaOpen (declaration 947; load time:947 G02, renderCard:5560 G14)
- deferredOpen (declaration 948; load time:948 G02, renderCard:5559 G14)
- roundFolds (declaration 950; fillFiles:2304 G06, renderCard:5481 G14, renderCard:5887 G14)
- progressOpen (declaration 951; load time:951 G02, renderCard:5731 G14)
- gapProgressOpen (declaration 951; load time:951 G02, renderCard:5730 G14)
- pinsFolded (declaration 955; load time:955 G02, load time:956 G03, renderPinned:6500 G15)
- isPersonalAssistant (declaration 966; load time:966 G03, render:6806 G15)
- archiveAsk (declaration 1004; load time:1004 G03, setMenuOpen:1422 G03, renderHead:1896 G05, renderHead:1902 G05, sendArchive:2456 G06, acceptArchive:2487 G06, moveMergedConfirmToHeader:2511 G06)
- exportAsk (declaration 1005; load time:1005 G03, setMenuOpen:1422 G03, renderHead:1872 G05, renderHead:1875 G05, renderHead:1877 G05, sendArchive:2456 G06, acceptArchive:2487 G06)
- archiveRequest (declaration 1012; load time:1012 G03, saveArchiveRequest:2412 G06)
- archiveSending (declaration 1013; load time:1013 G03, sendArchive:2456 G06, sendArchive:2472 G06)
- archiveEpoch (declaration 1014; load time:1014 G03, acceptArchive:2478 G06)
- delegationEpoch (declaration 1015; load time:1015 G03, stopDelegationFromBanner:6546 G15)
- archiveFocusHead (declaration 1016; load time:1016 G03, renderHead:1924 G05, moveMergedConfirmToHeader:2509 G06)
- menuOpen (declaration 1023; load time:1023 G03, setMenuOpen:1418 G03, acceptArchive:2487 G06)
- headDirty (declaration 1026; load time:1026 G03, setVerification:1367 G03, setGroup:1390 G03, setMenuOpen:1423 G03, renderHead:1731 G05, renderHead:1872 G05, render:6815 G15)
- pointerDownInHead (declaration 1027; load time:1027 G03, load time:1434 G04, pointerReleased:1440 G04)
- pressedMenuAction (declaration 1028; load time:1028 G03, load time:1435 G04)
- handoffState (declaration 1030; load time:1030 G03, fetchChat:7135 G16, fetchChat:7135 G16, fetchChat:7136 G16)
- handoffKey (declaration 1031; load time:1031 G03, handoffAction:1944 G05, fetchChat:7135 G16, fetchChat:7135 G16, fetchChat:7136 G16)
- mergedArchiveAsk (declaration 1032; sendArchive:2457 G06, moveMergedConfirmToHeader:2510 G06, renderCard:5855 G14, renderCard:5872 G14)
- accountNames (declaration 1033; load time:1033 G03, loadAccountNames:6635 G15, loadAccountNames:6637 G15)
- startError (declaration 1034; load time:1034 G03, sendAsUser:1225 G03, renderDead:2775 G07)
- cardErrors (declaration 1035; sudoPress:3754 G09, sudoPress:3763 G09, privateSecretPress:3772 G09, privateSecretPress:3780 G09, copyPrivateSecretCode:3792 G09, copyPrivateSecretCode:3799 G09, commandPress:4126 G10, commandPress:4135 G10, askToRun:4149 G10, press:4162 G10, press:4167 G10, press:4168 G10, press:4184 G10, press:4188 G10, dismissCard:4201 G10, dismissCard:4203 G10, fetchChat:7128 G16, fetchChat:7132 G16)
- pendingRecoveries (declaration 1038; takeBack:3723 G09, takeBack:3730 G09, takeBack:3733 G09, fetchChat:7120 G16, fetchChat:7123 G16)
- privateEntryStorageRev (declaration 1045; load time:1045 G03, savePrivateSecretForm:3971 G09, removePrivateSecretForm:3999 G09, openPrivateEntry:4023 G09, load time:4117 G10)
- privateEntryExpiryTick (declaration 1046; load time:1046 G03, schedulePrivateEntryExpiry:3906 G09)
- privateEntryExpiryTimer (declaration 1047; load time:1047 G03, schedulePrivateEntryExpiry:3892 G09, schedulePrivateEntryExpiry:3904 G09, schedulePrivateEntryExpiry:3905 G09)
- commandSending (declaration 1049; clearCoveredCommandRefreshes:1056 G03, commandPress:4124 G10, commandPress:4139 G10, commandPress:4142 G10)
- commandRefreshSeq (declaration 1050; load time:1050 G03, commandPress:4143 G10)
- commandRefreshTokens (declaration 1051; clearCoveredCommandRefreshes:1057 G03, commandPress:4125 G10, commandPress:4140 G10, commandPress:4143 G10)
- attachments (declaration 1100; applyPlSnapshot:700 G02, load time:1100 G03, loadDraftFiles:7159 G16, load time:7367 G17)
- answerFocus (declaration 1101; load time:1101 G03, ownWords:4290 G10, ownWords:4291 G10, renderCard:5864 G14)
- filesToggle (declaration 1134; load time:1135 G03, load time:1135 G03, mountCopy:2062 G05, mountCopy:2063 G05, mountCopy:2068 G05)
- leadStep (declaration 1398; load time:1398 G03, pollHelpers:7633 G17, pollHelpers:7641 G17)
- followsLoadedThread (declaration 1512; load time:1512 G04, renderHead:1919 G05)
- delegationStopping (declaration 1513; load time:1513 G04, stopDelegationFromBanner:6535 G15, stopDelegationFromBanner:6548 G15, stopDelegationFromBanner:6553 G15)
- delegationStopError (declaration 1513; load time:1513 G04, stopDelegationFromBanner:6536 G15, stopDelegationFromBanner:6554 G15, renderDelegationBar:6566 G15)
- copy (declaration 1985; drawCopy:2083 G05, drawCopy:2084 G05, drawCopy:2116 G05, drawCopy:2117 G05, drawCopy:2118 G05, drawCopy:2119 G05, drawCopy:2120 G05, drawCopy:2121 G05, drawCopy:2137 G05, drawCopy:2138 G05, drawCopy:2155 G05, drawCopy:2156 G05, drawCopy:2158 G05, copyTake:2165 G05, copyLoad:2175 G05, copyLoad:2176 G05, copyLoad:2181 G05, copyLoad:2181 G05, copyLoad:2181 G05, copyLoad:2182 G05, copyLoad:2182 G05, copyLoad:2183 G05, copySchedule:2190 G05, copySchedule:2192 G05, copySchedule:2193 G05, copyWrite:2197 G06, copyWrite:2197 G06, copyWrite:2198 G06, copyWrite:2198 G06, copyWrite:2198 G06, copyWrite:2198 G06, copyWrite:2206 G06, copyWrite:2206 G06, copyWrite:2207 G06, copyWrite:2208 G06, copyWrite:2208 G06, copyWrite:2209 G06, copyWrite:2210 G06, render:6797 G15, render:6797 G15, render:6798 G15)
- matchedLegacyRows (declaration 3008; reconcilePending:3027 G07, renderChat:3104 G08)
- chatRenderSeq (declaration 3092; load time:3092 G07, renderChat:3096 G08)
- voiceDrawnKeys (declaration 3093; load time:3093 G07, processVoiceEntries:3347 G08)
- voiceHighWater (declaration 3094; load time:3094 G07, processVoiceEntries:3348 G08, processVoiceEntries:3357 G08)
- pressing (declaration 4154; press:4159 G10, press:4165 G10, press:4174 G10, press:4179 G10, press:4180 G10, press:4190 G10, dismissCard:4198 G10, dismissCard:4205 G10, fetchChat:7128 G16)
- groupPicks (declaration 4496; selectInGroup:324 G01, buildGroup:4676 G11, renderComparison:4909 G11, updateOverlay:5396 G12, updateOverlay:5434 G12, updateOverlay:5443 G12)
- noticeOpening (declaration 6661; load time:6661 G15, syncCompactNotices:6717 G15, render:6865 G15, fetchChat:7081 G16)
- chatEtags (declaration 6886; acceptArchive:2481 G06, fetchChat:7047 G16, fetchChat:7113 G16, fetchChat:7113 G16)
- attachmentError (declaration 7149; addFiles:7231 G16, addFiles:7236 G16, load time:7288 G17, load time:7329 G17, load time:7367 G17)

The direct call graph has 2,030 cross-group call sites, with all 17 groups in one strongly connected component. The state map gives the full matrix and the 30 functions ranked by distinct callers; the count excludes indirect calls and callbacks passed as values. The declaration-location groups are therefore not an acyclic script load plan.

The requested alias check reveals writes that a direct-member pass cannot see: `fillFiles` writes both passed file containers (`viewer/pages/thread.js:2268-2269,2335-2339`), and `WCDiagram.draw` passes `formCache` to a function that calls `cache.set` (`viewer/pages/thread.js:1099,6027`; `viewer/pages/diagram.js:64-74,281-284`). Keep shared DOM identity and cache ownership explicit. The state map lists the other direct arguments and returns and the checks made.

Initialization order is a constraint: `el` is called at line 27 before its function declaration at 1105; voice setup passes functions declared later (7373–7387). The original IIFE hoists function declarations, but separate closures do not share that hoisting. Initial polling at 7658 starts the chat fetch at 7040; account names fetch follows at 7659, and the poller schedules a timer and visibility handler at 7660 (`viewer/pages/thread.js:7019-7040,6630-6632,7658-7661`; `viewer/pages/nav.js:3-15`). The last three delivery state bindings initialize at 7661, before async continuations. Reordering scripts, particularly allowing a poll to complete before later scripts initialize, needs explicit coordination.

Document keydown uses capture for the mockup overlay and bubble for follow and files/menu handling; `stopPropagation` gives these handlers observable precedence (`viewer/pages/thread.js:1714-1716,2384-2407`). The detailed map lists all repeated immediate target/event registrations, including the visibility listener installed by the poller, and all top-level initialization statements.

## Not checked

- General alias and indirect-call analysis, and synchronous re-entry through every external helper: the requested scope pass is intentionally direct-reference based, so implementers must check helper contracts and preserve sequence when establishing interfaces.
