# Session module: external dependencies and test selection

Evidence at `420b4c516`; line numbers refer to that version. This records the current interface and loading constraints, not a proposed split.

## Module loading

`sessions.js:6191` assigns a new `module.exports` object at the end of evaluation. `threads.js:18`, `chat.js:6`, `routes.js:11`, `agents.js:7` and `assistant-actions.js:4` destructure exports at module load. `hub.js:15`, `thread-work.js:11` and `usage-poll.js:7` retain the module object; `thread-work.js:17,21` then captures two functions immediately. A CommonJS consumer that enters a cycle before the final assignment can capture an empty old object or undefined destructured properties; replacing that object later does not update the old reference. A destructured function also does not follow a later property replacement. This matters both for startup and tests which patch the object.

The direct cycles use lazy requires on one side. `sessions.js:9` loads quiet, whose calls back at `quiet.js:87,98,161,336,431,535` are inside functions. `sessions.js:16` loads planning; planning calls back lazily at `planning.js:227,253,309,327,328,413,426,431,435,467,541,548,580,582,595,615,642,671`. Similar back edges are `sessions.js:29` → `follow-through.js:531,544,551,588`, `sessions.js:32` → `lead-input.js:770`, `sessions.js:33` → `succession.js:213,327,608,787,917,959,1445,1592,1725,1802,1814`, `sessions.js:22` → `project-lead.js:209,240,284,301,393,426,496`, and `sessions.js:14` → `assistant.js:38,44`. Conversely sessions lazily loads `chat.js` at 1611, `threads.js` at 1735, 1785, 5083, 5716, 5795, and `thread-work.js` at 5685, 5760; those files eagerly load sessions. `polling.js:8` loads `publicSession` inside a function; routes and hub load sessions at top level (`routes.js:11`, `hub.js:15`). The placement of these edges delays use until exports exist; it is evidence of load-order dependence, not proof that every lazy edge has no other purpose.

## Export substitutions and source readers

`sessions.js` does not call `module.exports.*` or require itself. Tests instead replace properties observed by external module-object callers: `app-planning-split.test.js:230-238` replaces `preparePlacement`, `buildStartBody`, `startOnMachine`; `app-live-restart.test.js:2641` replaces `preparePlacement`; `app-project-lead-parity.test.js:550-551` replaces `retryRosterReadiness` and `retryOrdinaryHead`; `app-repo-law.test.js:46-47` replaces `enqueue` and `deliver`; `app-hub-runtime.test.js:1061-1066` replaces `event` and `retryWaiting`; and `app-agy-cold-restart.test.js:131` obtains the exports object and patches `startSession` before reloading dependants. `app-lead-succession-init.test.js:526` mocks `buildStartBody`; `app-succession-policy.test.js:142,215` mocks `resolveModel`; `app-durable-delivery-admission.test.js:624` mocks `retryWaiting`. These patches do not imply a same-file call routes through exports.

## Test picker

`test-support/test-map.json:26,36,99,141` contain four additive globs naming sessions explicitly, adding native/comparison, durable lead/browser, message-start/watchdog, and comparison tests respectively. `test-map.json:309-314` adds the name-guard test for all `viewer/app/**`. `test-support/pick-tests.js:165-200` also selects matching Node tests by filename or static relative import; additive maps do not themselves suppress fallback. A new app file does not match the four sessions-specific entries: depending on its name/imports and non-additive matches, it may select named tests or fall back to whole viewer Node and browser suites. The picker is not a semantic call-graph tracer. The cache's dependency tracing is a separate concern (`test-support/dep-tracer.js`).

`viewer/AGENTS.md:28,49` names this file; source-line references in `docs/guide/threads.md`, `docs/guide/asides-diagrams-mockups.md`, `docs/guide/projects-and-tools.md`, `docs/guide/agents-and-models.md`, and `docs/guide/assistant-and-project-lead.md` will need revalidation. `test-support/smoke/native-drain.js:37` imports it. `viewer/test/app-agy-cold-restart.test.js:131` uses `require.resolve` and cache-sensitive replacement. These are in addition to the test files importing the module directly.

## Concurrent changes

On 2026-12-29, `gh pr list --state open --limit 100` returned PR #437, “Give restarted leads a private handoff file instead of an oversized start-up message”, updated 2026-12-27. It changes `viewer/app/sessions.js` (+84/-20), `lead-input.js`, `succession.js`, `threads.js`, and restart/delivery tests. PR #452, the machine-service split, was merged on 2026-12-29. A local read-only comparison of all existing remote-tracking refs dated 2026-12-08 or later against `origin/main` for `sessions.js`, `lead-input.js`, `message-start.js`, and `succession.js` found only `origin/wc/ddcc3cfa3989` (PR #437). The parent fetched the remote before this comparison; this branch check covers those four paths, not every file potentially involved in delivery.

## Direct import index

This mechanically extracted index lists names used through direct imports and module-object aliases, with access or destructuring lines. Alias names are matched file-wide, so a same-named unrelated local may add a false positive; indirect hub wrappers are not attributed here. Static destructuring lines identify the import; dynamic access lines identify calls or property reads. Computed properties and passed-around module objects need manual tracing.

| File | Names (lines) |
|---|---|
| `machine/test/lead-input.test.js` | `event` (1288, 1300); `retryQueues` (1143, 1283, 1291, 1301) |
| `machine/test/session-compaction.test.js` | `event` (284); `sessionRequest` (289) |
| `machine/test/switch-http.test.js` | `retryQueues` (635) |
| `test-support/smoke/native-drain.js` | `event` (125); `pollDead` (194); `reconcileLeadThread` (190) |
| `viewer/app/agents.js` | `exactStopped` (7); `publicSession` (7) |
| `viewer/app/archive-confirmed.js` | `refreshProjectTools` (1016) |
| `viewer/app/assistant-actions.js` | `publicSession` (4) |
| `viewer/app/assistant.js` | `startSession` (38); `stopManagedSession` (44) |
| `viewer/app/chat.js` | `publicQueues` (6); `publicSession` (6) |
| `viewer/app/follow-through.js` | `deliver` (588); `isCompacting` (551); `wakeOrdinary` (531, 544) |
| `viewer/app/handoff-ops.js` | `refreshProjectTools` (238); `stopManagedSession` (235) |
| `viewer/app/handoff.js` | `stopManagedSession` (529) |
| `viewer/app/harness-update.js` | `retryWaiting` (141) |
| `viewer/app/helper-recovery.js` | `enqueue` (287, 353) |
| `viewer/app/hub.js` | `cancelPostVerifySessions` (667); `deliver` (407, 666); `dispatchRecovery` (483); `enqueue` (403); `event` (414); `pollDead` (498); `prepareRecovery` (481); `reconcileLeadThread` (603); `reconcileStartup` (219); `recoveryForStart` (474); `refreshProjectTools` (150); `releaseLimits` (201); `replayRecoveryStarts` (220); `requestSendNow` (406); `restoreUnresolvedEntriesToOriginals` (618); `retryQueues` (503); `retryWaiting` (201, 221, 423, 677); `session` (400, 407); `sessionRequest` (492, 495, 496); `settleRecovery` (484); `startSession` (401); `takeBack` (405); `verificationOmit` (449); `verificationOpen` (448); `verificationSettle` (450) |
| `viewer/app/lead-input.js` | `noteVisibility` (770) |
| `viewer/app/lead-recovery.js` | `sessionProject` (792) |
| `viewer/app/live-restart.js` | `admittedSplitReceipt` (977); `adoptLeadReceipt` (573); `applyProjectLeadCapabilities` (569); `applyProjectTools` (574); `beginTurn` (563); `buildStartBody` (1720); `clearWait` (394, 557, 918, 1642); `deliver` (791, 1402, 1468); `endTurn` (610, 1440); `markIdleIfFresh` (576); `newSessionName` (411); `preparePlacement` (960, 1541); `recordStartFailure` (391, 1828); `refreshProjectTools` (575, 612, 1448); `sessionProject` (1285); `setWaitDetail` (942, 1583); `startOnMachine` (1029) |
| `viewer/app/peer-log.js` | `wakeOrdinary` (75) |
| `viewer/app/planning.js` | `admittedSplitReceipt` (582, 595); `applyProjectTools` (479); `beginTurn` (459); `buildStartBody` (446); `clearWait` (327, 435, 615, 315, 478); `deliver` (642); `endTurn` (311); `markIdleIfFresh` (482); `newSessionName` (253); `notifyEnded` (671); `preparePlacement` (413); `publicSession` (253); `refreshProjectTools` (328, 317, 480); `sessionProject` (227); `setWaitDetail` (426, 541); `splitTargetGate` (580); `startOnMachine` (548) |
| `viewer/app/polling.js` | `publicSession` (8) |
| `viewer/app/project-follow-delivery.js` | `beginTurn` (874); `canDeliver` (1392); `endTurn` (858, 1153); `isFollowUpdateDispatching` (1044); `noteVisibility` (893, 1156); `wakeOrdinary` (1434) |
| `viewer/app/project-follow-recovery.js` | `adoptLeadReceipt` (565); `beginTurn` (562); `buildStartBody` (961); `markIdleIfFresh` (564); `newSessionName` (893); `preparePlacement` (939); `publicSession` (602); `setWaitDetail` (519); `startOnMachine` (920, 981); `wakeOrdinary` (471, 607, 1097) |
| `viewer/app/project-lead-actions.js` | `retryOrdinaryHead` (575); `retryRosterReadiness` (574) |
| `viewer/app/project-lead-handoffs.js` | `wakeOrdinary` (312) |
| `viewer/app/project-lead.js` | `clearWait` (284); `newSessionName` (210, 430); `resumeUnanswered` (438); `startSession` (240, 433); `stopManagedSession` (496); `wakeOrdinary` (301, 393) |
| `viewer/app/quiet.js` | `deliver` (535); `enqueue` (87, 98, 431, 535); `isCompacting` (336, 535); `stopManagedSession` (161) |
| `viewer/app/retry-delivery.js` | `canDeliver` (35); `event` (29); `retryHeadIdentity` (36) |
| `viewer/app/routes.js` | `deliver` (729); `enqueue` (726); `publicQueues` (11); `publicSession` (11); `retryOrdinaryHead` (1775); `retryRosterReadiness` (1774); `retryWaiting` (11); `wakeOrdinary` (1654, 1763) |
| `viewer/app/succession-policy.js` | `resolveModel` (114) |
| `viewer/app/succession.js` | `buildStartBody` (974, 1822); `deliver` (787, 610); `deliverInitialization` (1725, 1802, 609); `hasSuccessionWork` (327); `isCompacting` (215); `newSessionName` (225, 1447); `recordStartFailure` (917, 1592); `resolveScout` (962, 1816) |
| `viewer/app/thread-work.js` | `awaitingWaitingReceipt` (64); `needsPostVerifyCancel` (21); `needsQueueRetry` (17) |
| `viewer/app/threads.js` | `confirmOriginalStopped` (18); `deliver` (18, 1948); `enqueue` (1450, 1942); `newSessionName` (18); `publicSession` (18); `reconcileLeadThread` (1035); `refreshProjectTools` (1161, 1185); `startSession` (18) |
| `viewer/app/typing-transfers.js` | `releaseTransferred` (175) |
| `viewer/app/typing.js` | `wakeOrdinary` (93, 96) |
| `viewer/app/usage-poll.js` | `retryWaiting` (101) |
| `viewer/test/app-activity.test.js` | `deliver` (84); `event` (15) |
| `viewer/test/app-agy-balancer.test.js` | `replacementPlacement` (443); `resumeUnanswered` (571); `startSession` (431, 443, 556, 596) |
| `viewer/test/app-agy-succession.test.js` | `preparePlacement` (886, 888, 889) |
| `viewer/test/app-archive-confirmed-gaps.test.js` | `deliver` (573); `startSession` (622) |
| `viewer/test/app-balancer.test.js` | `preparePlacement` (833, 859); `publicSession` (903); `releaseLimits` (267, 429, 457); `replacementPlacement` (903); `resolveModel` (567); `retryQueues` (903); `retryWaiting` (508, 618, 903); `startSession` (903) |
| `viewer/test/app-codex-missed-turn-end.test.js` | `releaseLimits` (1341); `stopManagedSession` (1848) |
| `viewer/test/app-codex-stop.test.js` | `deliver` (293, 294, 360, 364); `event` (21, 57, 66, 81, 101, 102, 117, 136, 154, 165, 171, 185, 186, 203, 204, 216, 247, 255, 269, 271, 272, 337, 362, 368, 381, 398); `publicSession` (135); `releaseLimits` (230, 232, 253, 339); `retryQueues` (231, 317, 318); `settleExpiredLimit` (34, 69) |
| `viewer/test/app-compaction.test.js` | `COMPACT_HOLD_TIMEOUT_MS` (79); `deliver` (77, 212); `enqueue` (43, 49, 68, 185); `event` (29, 46, 55, 67, 119, 137, 145, 147, 184); `isCompacting` (78, 80); `sendNow` (50); `takeBack` (216, 217) |
| `viewer/test/app-comparison-fallback.test.js` | `needsQueueRetry` (431, 440); `retryQueues` (436, 525) |
| `viewer/test/app-comparison-launch-integration.test.js` | `retryWaiting` (330, 272, 279) |
| `viewer/test/app-comparison-launch.test.js` | `publicSession` (6); `sessionRequest` (31) |
| `viewer/test/app-comparison-publication-integration.test.js` | `needsQueueRetry` (250); `startSession` (506) |
| `viewer/test/app-comparison-verifier-delivery.test.js` | `event` (43, 68, 75, 96, 99, 100, 118, 124, 134, 142, 159); `publicQueues` (50); `publicSession` (49); `retryQueues` (52, 56, 59, 79, 84, 87, 104, 126, 131, 145, 163, 169) |
| `viewer/test/app-comparison-workflow-integration.test.js` | `publicSession` (8) |
| `viewer/test/app-durable-delivery-admission.test.js` | `canDeliver` (591, 598, 609); `enqueue` (639, 688); `retryQueues` (657) |
| `viewer/test/app-durable-lead-delivery.test.js` | `beginTurn` (3992); `canDeliver` (4332, 4725); `deliver` (1867, 1881, 2298, 2345, 2387, 2566, 2855, 2878, 2901); `enqueue` (2566); `notifyEnded` (4132); `publicSession` (2233, 1612, 4175); `reconcileLeadThread` (4884, 4885, 4958, 4968, 4969); `settleExpiredLimit` (927); `stopManagedSession` (1924, 2633, 3254); `wakeOrdinary` (4085) |
| `viewer/test/app-ended.test.js` | `resumeUnanswered` (601, 608, 650, 654); `sessionRequest` (573, 678); `startSession` (561) |
| `viewer/test/app-follow-through-http.test.js` | `publicQueues` (543); `publicSession` (543) |
| `viewer/test/app-follow-through-publication.test.js` | `enqueue` (611); `event` (610); `publicQueues` (550, 565); `publicSession` (550, 565, 613) |
| `viewer/test/app-follow-through-quota.test.js` | `enqueue` (36); `event` (37); `releaseLimits` (57, 68, 74) |
| `viewer/test/app-follow-through-restart.test.js` | `reconcileLeadThread` (314, 324) |
| `viewer/test/app-follow-through.test.js` | `deliver` (353); `enqueue` (57, 284, 349, 390); `event` (58, 382); `publicSession` (207); `sendNow` (173, 299, 563) |
| `viewer/test/app-follow-up-recovery.test.js` | `retryWaiting` (262) |
| `viewer/test/app-handoff-restart.test.js` | `retryWaiting` (187) |
| `viewer/test/app-handoff.test.js` | `releaseLimits` (130) |
| `viewer/test/app-hub-delivery.test.js` | `deliver` (1758, 1772); `startSession` (794); `takeBack` (1738, 1739, 1740, 1742, 1743, 1773, 1774) |
| `viewer/test/app-hub-planning-typing.test.js` | `sendNow` (1069); `takeBack` (1068); `wakeOrdinary` (1202, 1351, 1355, 1380, 1384) |
| `viewer/test/app-hub-runtime.test.js` | `event` (1058, 1061, 1066); `publicSession` (494, 502, 522, 700, 988, 995, 1036, 1043, 1044); `retryWaiting` (477, 487, 499, 506, 519, 588, 684, 697, 706, 716, 725, 729, 802, 809, 820, 937, 1058, 1062, 1066); `startSession` (473, 555, 578, 598, 670, 740, 790, 855, 882, 913, 930, 978, 984, 992, 1024, 1029); `stopManagedSession` (746) |
| `viewer/test/app-idle-backstop.test.js` | `canDeliver` (266) |
| `viewer/test/app-internal-agents.test.js` | `event` (7); `pollDead` (7); `publicSession` (7) |
| `viewer/test/app-kimi-hub.test.js` | `event` (82, 89); `notifyEnded` (200); `pollDead` (129, 149, 195); `stopManagedSession` (126, 180, 184, 187, 191) |
| `viewer/test/app-lead-messages.test.js` | `deliver` (182, 185); `needsQueueRetry` (210) |
| `viewer/test/app-lead-receipt-limits.test.js` | `event` (223); `reconcileStartup` (239, 249) |
| `viewer/test/app-lead-succession-init.test.js` | `buildStartBody` (525); `event` (182); `sessionRequest` (783, 786, 830, 831) |
| `viewer/test/app-lead-succession-routing.test.js` | `deliver` (307); `retryWaiting` (229) |
| `viewer/test/app-lead-succession.test.js` | `resolveModel` (327); `retryWaiting` (241) |
| `viewer/test/app-live-restart.test.js` | `deliver` (4104, 4134, 1939); `event` (3636); `pollDead` (1945, 1952); `preparePlacement` (2627, 2641, 2652, 3143, 3144, 3148, 3225, 3226, 3228, 3244, 3251, 3279, 3280, 3282, 3302, 3314, 3329); `publicSession` (1935); `retryQueues` (1207, 1221); `retryWaiting` (887, 2864, 3777, 3950, 4256, 4308); `sendNow` (1990); `startSession` (2864); `takeBack` (1940) |
| `viewer/test/app-message-start-recovery.test.js` | `enqueue` (64) |
| `viewer/test/app-message-start.test.js` | `deliver` (29); `enqueue` (28, 102, 539); `publicQueues` (166); `publicSession` (164, 165) |
| `viewer/test/app-native-pilot.test.js` | `buildStartBody` (636, 651); `deliver` (1545, 2368); `enqueue` (1498, 1509, 1653, 2137, 2161, 2365, 2366); `event` (1447, 1469, 1510, 1567, 1602, 1603, 1615, 1633, 1663, 1708, 1720); `preparePlacement` (915); `publicSession` (1459); `releaseLimits` (740, 748); `retryQueues` (833); `startSession` (1037, 2016, 2071, 2099, 1872, 2436, 2486) |
| `viewer/test/app-native-special.test.js` | `event` (515); `publicSession` (604) |
| `viewer/test/app-new-thread.test.js` | `adoptLeadReceipt` (367); `enqueue` (1075, 788); `publicSession` (726); `retryWaiting` (797); `sessionProject` (367); `startSession` (739, 761, 779, 841, 875, 895, 912) |
| `viewer/test/app-openrouter-hub.test.js` | `event` (19) |
| `viewer/test/app-planning-remote-single.test.js` | `event` (385) |
| `viewer/test/app-planning-split.test.js` | `buildStartBody` (227, 232); `preparePlacement` (227, 230); `startOnMachine` (227, 238) |
| `viewer/test/app-polling-index.test.js` | `canDeliver` (485, 799); `deliver` (484, 560); `event` (489, 1050); `wakeOrdinary` (625) |
| `viewer/test/app-post-verify.test.js` | `cancelPostVerifySessions` (76); `pollDead` (219); `sessionRequest` (68); `startSession` (68) |
| `viewer/test/app-project-delegation.test.js` | `deliver` (962, 1009) |
| `viewer/test/app-project-follow-delivery.test.js` | `canDeliver` (1032, 1130, 1600, 1997, 2014); `deliver` (157, 219, 442, 569, 708, 734, 1038, 1083, 1115, 1123, 1138, 1226, 1530, 1690, 1701, 1730, 1820, 1895, 1986, 1998); `enqueue` (1020, 1076, 1114, 1120, 1171, 1177, 1225, 1902); `event` (1042, 1272, 1279, 1288, 1344, 1909); `publicSession` (1264, 1354); `reconcileStartup` (1782); `sendNow` (819); `wakeOrdinary` (1173) |
| `viewer/test/app-project-follow-recovery.test.js` | `retryWaiting` (1045) |
| `viewer/test/app-project-lead-helpers.test.js` | `event` (509, 578); `sessionRequest` (88, 155, 193, 206, 234, 288, 299, 308, 325, 365, 388, 393, 405, 414, 425, 429, 453, 471, 612) |
| `viewer/test/app-project-lead-parity.test.js` | `canDeliver` (1149, 1150, 1153); `retryOrdinaryHead` (528, 532, 551, 912, 922, 926, 986, 1004); `retryRosterReadiness` (527, 531, 550, 911, 921, 925, 1003) |
| `viewer/test/app-project-schedule-delivery.test.js` | `deliver` (803, 953, 962, 993); `enqueue` (480); `event` (149, 253, 523, 1120, 1131); `isFollowUpdateDispatching` (787); `publicSession` (837); `releaseLimits` (948); `retryQueues` (949); `wakeOrdinary` (484) |
| `viewer/test/app-project-schedule-e2e.test.js` | `releaseLimits` (211) |
| `viewer/test/app-project-schedule.spec.js` | `event` (310) |
| `viewer/test/app-project-tools-card.test.js` | `applyProjectTools` (321, 324); `pollDead` (304); `retryWaiting` (144); `sessionRequest` (80, 156, 187); `startSession` (42, 292); `stopManagedSession` (253, 270, 360) |
| `viewer/test/app-queue-watchdog.test.js` | `deliver` (636); `deliveryBlockReason` (325); `enqueue` (173, 174, 398, 592, 595); `publicQueues` (377); `publicSession` (376, 579); `requestSendNow` (616); `takeBack` (620, 624) |
| `viewer/test/app-quiet.test.js` | `enqueue` (335, 694); `event` (511, 524, 532, 563, 754); `pollDead` (852, 853); `publicQueues` (634); `publicSession` (142, 632, 633, 681, 1056); `retryQueues` (1316, 1917) |
| `viewer/test/app-remove-project.test.js` | `retryQueues` (406, 436, 443); `startSession` (215) |
| `viewer/test/app-repo-law.test.js` | `deliver` (45, 47, 56); `enqueue` (45, 46, 56); `startSession` (83) |
| `viewer/test/app-report-retry.test.js` | `event` (23) |
| `viewer/test/app-restart-queue.test.js` | `deliver` (388, 458, 471, 480, 510, 933, 985, 1046, 1095, 1106, 1208, 1223); `enqueue` (314, 941, 991, 1137, 1219, 1221); `pollDead` (1695) |
| `viewer/test/app-restart-routing.test.js` | `deliver` (606, 324, 340, 357); `migrateSettledEndedLeadQueues` (591); `pollDead` (424, 833); `retryQueues` (778, 852); `startSession` (816) |
| `viewer/test/app-round-start.test.js` | `retryWaiting` (1119) |
| `viewer/test/app-rounds.test.js` | `startSession` (91) |
| `viewer/test/app-scan-hot-paths.test.js` | `releaseLimits` (198); `retryWaiting` (293, 319, 320, 321) |
| `viewer/test/app-session-history.test.js` | `sessionRequest` (40, 94, 95, 96, 101) |
| `viewer/test/app-shared-tools-setting.test.js` | `applyProjectTools` (24, 26) |
| `viewer/test/app-switch.test.js` | `enqueue` (138, 139, 168, 407, 458, 567, 720, 725, 774, 866); `event` (131, 141, 143, 144, 151, 153, 156, 163, 173, 185, 195, 218, 221, 223, 239, 267, 409, 430, 451, 499, 537, 574, 603, 630, 659, 670, 679, 688, 728, 740, 745, 759, 825, 874, 883, 911, 921, 929, 938, 949, 967, 996, 1005, 1037, 1057, 1066, 1087, 1099, 1124, 1136, 1153, 1174, 1206); `releaseLimits` (154, 242, 272, 520, 532, 794); `retryQueues` (99, 440, 481, 486, 613, 644); `sendNow` (429, 569) |
| `viewer/test/assistant.test.js` | `event` (155); `retryWaiting` (951); `startSession` (121, 923, 935, 947) |
| `viewer/test/branch-name.test.js` | `adoptLeadReceipt` (5); `startSession` (301) |
| `viewer/test/char-hub-dispatch.test.js` | `event` (177, 184); `pollDead` (180); `resolveModel` (219); `startSession` (233, 243, 398, 408, 412) |
| `viewer/test/multi-repo-projects.test.js` | `startSession` (243, 619) |
| `viewer/test/problem-report.test.js` | `startSession` (808, 815, 817, 819, 821, 823) |
| `viewer/test/project-lead-handoffs.test.js` | `enqueue` (79) |
| `viewer/test/project-lead.test.js` | `deliver` (848, 1544, 1599, 1630, 1643, 1714); `event` (323); `pollDead` (1619, 2118, 2123); `publicQueues` (3135); `publicSession` (3135); `retryWaiting` (2157, 2171, 2201, 2206, 2232, 2247, 2268, 2277, 2298, 2307, 3875); `sendNow` (859); `startSession` (137); `stopManagedSession` (1111) |
| `viewer/test/report-default.test.js` | `event` (18) |
| `viewer/test/start-problems.test.js` | `buildStartBody` (582); `preparePlacement` (577, 579); `publicSession` (323, 726); `recordStartFailure` (48); `replacementPlacement` (884); `resumeUnanswered` (873); `retryWaiting` (838, 935, 1585); `startSession` (256, 263, 269, 311, 313, 354, 391, 397, 464, 471, 526, 552, 704, 833, 863, 931, 1046, 1136, 1315, 1317, 1347, 1351, 1355, 1382, 1413, 1415, 1470, 1551, 1580); `stopManagedSession` (556, 1322, 1509) |
| `viewer/test/wc-cli.test.js` | `sessionRequest` (255) |
