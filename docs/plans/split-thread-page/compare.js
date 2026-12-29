// Used once for the thread page split; viewer/AGENTS.md says where things live now.
'use strict';

// node docs/plans/split-thread-page/compare.js --base <commit> [--root <dir>]
// From the old thread.js and the Spec's tables (PLAN.md S2-S7) it works out every statement each new
// file must hold, as token lists with comments, and requires the new files to hold exactly those.

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '../../..');
const MODULES = process.env.WHEELCHAIR_LINT_MODULES || path.join(REPO, 'viewer/node_modules');
const espree = require(path.join(MODULES, 'espree'));
const eslintScope = require(path.join(MODULES, 'eslint-scope'));

const ENTRY = 'viewer/pages/thread.js';
const DIR = 'viewer/pages/thread';
const HTML = 'viewer/pages/thread.html';

// Spec S2, in its order: each file and the old names it owns.
const S2 = {
  page: 'tools PROVIDER_LABEL splitProviders API id T $ errorEl headEl deadEl pinnedEl delegationBarEl filesEl filesPanel chatEl queuedNote msgEl sendBtn filesSheet filesClose asidePanel composerEl shellEl wideScreen el button SVG icon ICON prose base safeUrl post put cap sentence things',
  'thread-data': 'data sigs sync thread special isMulti projectName planRoot titleOf isArtifact slug leads isAgentCardQueueEntry waitingEntries frozen liveLead heldQueueOpen leadReachable canSendNow cantSendWhy activeTurn leadWorking leadSession live sinceImport agentName followUpdateOf',
  'chat-view': 'compactView compactLatest compactBehind viewEpoch navigationToken olderRequest timelineVersion olderError sourceNotices sourceNoticeRevealed sourceNoticeLimit sourceNoticeRevision sourceNoticeNext sourceNoticeRequest sourceNoticeVersion olderButton cutoffOf projectedNotices comparisonOf comparisonCard compactData withArchiveFloor pageView joinLatest updateOlderButton compactPage installView supersedeView loadOlder refreshInterval noticeOpening resetCompactNotices syncCompactNotices',
  navigation: 'searchPanel searchOpen searchInput searchStatus searchResults searchGeneration searchAction searchSnapshot invalidateSearch searchMessage searchTools searchJumps searchForeground closeSearch openSearch runSearch openSearchHit chatTarget localMockupTarget selectInGroup focusChatTarget initialHash followChatHash',
  layout: 'nearBottom chatPlace restorePlace showError syncStickyHeights noticeViewportTop markVisibleNotices decisionId decisionJump latestJump isOpenDecision decisionInChat cardInView syncJump clearEdgeReveal cachedThread isPersonalAssistant listCollapsed applyListCollapsed applySideCollapsed colSideEl',
  composer: 'DRAFT_KEY PAUSED_DRAFT_KEY readDraft writeDraft mergeScrubbedDraft readPausedDraft writePausedDraft sizeMsg uploading guardApi hasCredential stripCredentials makeDraftWarn plUploadingId plFailedIds attachments fileInput chips attachmentError DRAFT_FILES_KEY saveDraftFiles loadDraftFiles renderAttachments addFiles enterSends syncComposerControls',
  drafts: 'composerBoxEl composerWarnEl composerPaused pausedSafeDraft pausedLiveDraft persistPausedState syncComposerGuard draftReady plStore plUnsub plSnap plBaseText plInitPromise plFlushPromise plFlushNeeded plSignalPromise plSignalNeeded plReconcilePromise plReconcileNeeded composerConflictEl newEntryId applyPlSnapshot closePlDraft flushPlDraft onPlSignal acknowledgePlTakeBack reconcilePlPending initLegacyDraft initDraftForThread',
  messages: 'pending startError takingBack restoredTakeBacks pendingRecoveries sendingNow sendAsUser humanMatchesText findWaitingIndex pendingText matchedLegacyRows reconcilePending humanCount sendNow showTakeBackNote removePending restoreTakenBack takeBack',
  'waiting-bubbles': 'buildPendingEntries archivedQueueEntries refreshPendingBubbles splitAttached attachedRow syncQueuedNote deliveryRetrying resumingChat queuedNoteSig retryDelivery resumeChat renderDeliveryNote',
  'head-menu': 'groupSaving groupSeq groupError verifySaving verifySeq verifyError menuOpen stoppingTurn stopError headDirty pointerDownInHead pressedMenuAction verifyRefocus stopTurn LEVELS verificationControl setVerification setGroup focusHead groupFocused setMenuOpen flushHead holdingMenuAction pointerReleased closeMenuSoon menuDot headControl menuToggle updateMenuIndicator',
  head: 'TRY_MULTI EXPORT_MULTI handoffState handoffKey renderHead download handoffAction renderHandoff headSignature',
  archive: 'archiveAsk exportAsk ARCHIVE_REQUEST_KEY readArchiveRequest archiveRequest archiveSending archiveEpoch archiveFocusHead mergedArchiveAsk ARCHIVE_TITLES archiveReasons archiveStatusNode archiveBusy saveArchiveRequest newConfirmationId archiveWarnings archiveWarningsNode archiveRefused archiveReceipt ARCHIVE_NOTE redrawArchive doArchive sendArchive acceptArchive reconcileArchiveRequest moveMergedConfirmToHeader',
  follows: 'follows followsLoaded followsLoading followsError followsOpen followsLoadedThread followListSig followStopping followsSeq followWrap followBtn followList scheduleWrap schedules loadFollows closeFollows captureFollowFocus restoreFollowFocus stopFollowDelegation renderFollowControls delegationEpoch delegationStopping delegationStopError stopDelegationFromBanner renderDelegationBar',
  files: 'copyEl copy plural canFinish copyLines copyNeedsYou copyShown mountCopy renderCopy drawCopy copyTake copyButton copyErrorText copyLoad copyFresh copySchedule copyWrite filesToggle imageHref pictureHref asideTitle pictureList slugQuery docHref docDownload REMOVED humanSize sentList sentName sentUrl sentImageLink SAFE_STORED storedNames archiveFileState sentAvailable previewAvailable AVAILABLE_NOTE sentPreview earlierRounds filesCount fillFiles renderFiles sheetFocusKey keepSheetFocus behindSheet setPanel trapTab',
  stub: 'stubEl baseEl stubEditing stubSaving stubEditError stubEditGen stubBase stubDraft stubConflict stubRecovery stubFields baseCard baseRetrying baseRetryError prLink machineOf baseMembers branchFields dropFields buildBaseCard renderBaseProblem retryBase canEditStub stubDirty stubField renderStubEditor renderStub openStub',
  'lead-status': 'waitEl renderDead clock waitingLine accountNames loadAccountNames renderWait leadStep workingLabel helpersEl helpersToggle helpersSummary helpersList HELPERS_KEY helpers helpersSig helpersFetching helpersSeq helpersOpen LAUNCH_STEP ACCOUNT_STEP helperElapsed helperSummary helperHref helpersEligible dropHelpers renderHelpers syncHelpers pollHelpers',
  chat: 'seenCutoffKey seenCutoff fallbackTimeline fallbackGallery pinnedIds placeIds CARD_KINDS cardHasTerminal cardSig reconcile humanDetails itemSigs humanParts itemSig chatRenderSeq renderChat selectingInChat',
  'voice-replies': 'voiceDrawnKeys voiceHighWater processVoiceEntries timelineEntryTimes newestEntryTime timeForEntry speakVoiceCandidate voiceAnchor submitVoiceMessage threadPageOpen',
  'private-entry': 'privateSecretSending privateSecretCopied privateSecretForms dismissedExposedWarnings privateEntryStorageRev privateEntryExpiryTick privateEntryExpiryTimer privateSecretPress copyPrivateSecretCode formatPrivateExpiry privateSecretData currentPrivateSecretCard isEligiblePrivateRequest readPrivateEntry privateEntryCardSig prunePrivateSecretForms syncDeferredPrivateSecretCards schedulePrivateEntryExpiry openPrivateSecretForm closePrivateSecretForm savePrivateSecretForm removePrivateSecretForm openPrivateEntry buildPrivateEntryPanel',
  'card-actions': 'cardErrors pressing copied declining commandAsk commandSending commandRefreshSeq commandRefreshTokens clearCoveredCommandRefreshes refreshCommandCards answerFocus answerDrafts answerCaret sudoPress commandPress askToRun press dismissCard pickedLabel answeredTag ownWords head seal',
  cards: 'LESSON_ROLE_PLURAL formCache spotButton groupNames groupNamesRead keyName renderCard',
  'cards-plan': 'OFFER_CHOICES choices ideaOpen deferredOpen followUpOpen scopeKey usableFollowUpScope REUSE_NOTE followUpConsequence followUpReuseNote followUpDisclosure approvalAnswers deferredLabel savedLists savedListTitle savedListWords choosable savedListActions pinnedCard',
  'cards-progress': 'roundFolds progressOpen chatProgressOpen gapProgressOpen chatGapProgressOpen pinnedGapDetails chatGapDetails progressWords roundName nextRoundWords',
  'cards-finish': 'nextAsk threadLinkRow prNumber prLabel mergedRepos prRows',
  'cards-requests': '',
  pins: 'PINNED_KINDS packageSummaries packageSummariesLoaded packageSummariesLoading packageStages PINS_KEY pinsFolded openMerged pinLabel renderPinned relatedPackageIds pickRelatedStages refreshPackageInfo',
  gallery: 'gallerySelection galleryDefault gallerySet galleryMember gallerySignature galleryShortcut selectGallery renderGallery historyDate updateGalleryHistorySummary populateGallery updateGallery comparisonFile comparisonStatus renderComparison',
  mockups: 'groupPicks LABELLED_SETS setLabel changedOf memberOf versionAt versionName sourceVersion screenRows screenLabels chip buildGroup replyEyebrow replyScope replyByline renderMockupReply approvalLabel approvalStatus approvalClosed renderApprovalGroup',
  'mockup-overlay': 'overlay overlayVersions overlaySet overlayVersion overlayDefault draftScreens heldCard popupGone popupResolve popupClick popupOpenerKey filesEntry openMockups stepScreen closeMockups popupDeps paintTool updateOverlay',
  refresh: 'POLL_MS render refreshLocalDisplays rememberSeen chatEtags pollInFlight poll fetchChat reviewing deciding reviewKey reviewHelper reviewingLead clearReview refreshReview tick',
};

// Spec S5: each renderCard function, its file, its card kinds and its inputs after card and box.
const DRAW = [
  ['drawRound', 'cards-progress', 'round'],
  ['drawNextRound', 'cards-progress', 'next_round', 'off', 'inPinned'],
  ['drawProgress', 'cards-progress', 'progress', 'inPinned'],
  ['drawOffer', 'cards-plan', 'offer', 'off'],
  ['drawPoints', 'cards-plan', 'idea deferred', 'inPinned'],
  ['drawQuestion', 'cards-plan', 'question', 'off', 'inPinned'],
  ['drawApproval', 'cards-plan', 'approval', 'off'],
  ['drawReach', 'cards-requests', 'reach', 'off'],
  ['drawPermit', 'cards-requests', 'permit', 'off'],
  ['drawSudo', 'cards-requests', 'sudo'],
  ['drawCommand', 'cards-requests', 'command'],
  ['drawPrivateSecret', 'cards-requests', 'private_secret'],
  ['drawNeeds', 'cards-finish', 'needs'],
  ['drawMerged', 'cards-finish', 'merged', 'off'],
  ['drawCheck', 'cards-finish', 'check', 'off'],
  ['drawPackageDone', 'cards-finish', 'package_done'],
  ['drawDone', 'cards-finish', 'done'],
  ['drawPostVerify', 'cards-finish', 'post_verify'],
  ['drawArtifact', 'cards', 'artifact diagram', 'owner', 'popupFor'],
  ['drawImage', 'cards', 'image'],
  ['drawFile', 'cards', 'file'],
  ['drawStub', 'cards', 'stub'],
  ['drawLesson', 'cards', 'lesson'],
].map(([name, file, kinds, ...extras]) => ({ name, file, kinds: kinds.split(' '), params: ['card', 'box', ...extras] }));

// Spec S4, in call order: start function, its file, the first and last old line of its effects.
const STARTS = [
  ['startDelegationBar', 'follows', 28, 32], ['startSearch', 'navigation', 108, 116], ['startOlderButton', 'chat-view', 304, 304],
  ['startChatFocus', 'navigation', 419, 443], ['startDrafts', 'drafts', 907, 937], ['startPins', 'pins', 956, 956],
  ['startColumns', 'layout', 962, 1003], ['startFilesToggle', 'files', 1135, 1137], ['startHeadMenu', 'head-menu', 1433, 1448],
  ['startFollows', 'follows', 1515, 1722], ['startCopy', 'files', 1983, 2187], ['startFilesPanel', 'files', 2370, 2373],
  ['startOverlayKeys', 'mockup-overlay', 2384, 2400], ['startFilesKeys', 'files', 2401, 2407], ['startTakeBackNote', 'messages', 3649, 3649],
  ['startPrivateEntry', 'private-entry', 4113, 4120], ['startStickyHeights', 'layout', 6527, 6531], ['startSelection', 'chat', 6654, 6654],
  ['startNoticeMarks', 'layout', 6739, 6741], ['startReview', 'refresh', 7009, 7018], ['startComposer', 'composer', 7238, 7371],
  ['startVoice', 'voice-replies', 7373, 7379], ['startJumps', 'layout', 7417, 7527], ['startHelpers', 'lead-status', 7536, 7628],
  ['startPolling', 'refresh', 7658, 7660],
].map(([name, file, from, to]) => ({ name, file, from, to }));

// Spec S3: each setter and the value it assigns; it lives in that value's S2 file.
const SETTERS = new Map(Object.entries({
  setData: 'data', setCompactView: 'compactView', setCompactBehind: 'compactBehind', setCompactLatest: 'compactLatest',
  setNavigationToken: 'navigationToken', setNoticeOpening: 'noticeOpening', setInitialHash: 'initialHash',
  setGallerySelection: 'gallerySelection', setPending: 'pending', setStartError: 'startError',
  setIsPersonalAssistant: 'isPersonalAssistant', setDecisionId: 'decisionId', setArchiveAsk: 'archiveAsk', setExportAsk: 'exportAsk',
  setArchiveFocusHead: 'archiveFocusHead', setFollowsLoadedThread: 'followsLoadedThread', writeMenuOpen: 'menuOpen',
  setHeadDirty: 'headDirty', setHandoffState: 'handoffState', setHandoffKey: 'handoffKey', setAttachments: 'attachments',
  setAnswerFocus: 'answerFocus',
}));
const S3_WRITES = 46;
// Spec S6.5: declared empty at the top, assigned at the old place inside a start function.
const LATE = ['schedules', 'isPersonalAssistant'];
const STALE = 'endStaleStubEdit';
// Methods that run the function they are given at once.
const RUNS_CALLBACK = new Set(['map', 'filter', 'forEach', 'reduce', 'reduceRight', 'find', 'findIndex', 'findLast', 'findLastIndex', 'some', 'every', 'flatMap', 'sort', 'toSorted', 'replace', 'replaceAll', 'from']);

const FILES = Object.keys(S2);
const OWNER = new Map();
for (const file of FILES) for (const name of S2[file].split(' ').filter(Boolean)) OWNER.set(name, file);
const NEW_FUNCTIONS = new Map([
  ...[...SETTERS].map(([name, value]) => [name, OWNER.get(value)]),
  ...STARTS.map((s) => [s.name, s.file]), ...DRAW.map((d) => [d.name, d.file]), [STALE, 'stub'],
]);
const pathOf = (file) => (file === 'entry' ? ENTRY : `${DIR}/${file}.js`);

const errors = [];
const fail = (where, line, why) => errors.push(`${where}${line ? ':' + line : ''}: ${why}`);

// ---- parsing, tokens and comments ----

function parse(source, sourceType) {
  const ast = espree.parse(source, { ecmaVersion: 'latest', sourceType, range: true, loc: true, comment: true, tokens: true });
  const manager = eslintScope.analyze(ast, { ecmaVersion: 2026, sourceType, childVisitorKeys: espree.VisitorKeys, fallback: 'iteration' });
  return { source, ast, manager };
}

// Tokens and comments in source order. `nl` says a line break comes before one.
function atomsOf(unit) {
  let previous = 0;
  return [...unit.ast.tokens, ...unit.ast.comments].sort((a, b) => a.range[0] - b.range[0]).map((t) => {
    const comment = t.type === 'Line' || t.type === 'Block';
    const nl = unit.source.slice(previous, t.range[0]).includes('\n');
    previous = t.range[1];
    // A block comment's inner lines lose indentation with the code; a template's text must not change.
    const text = comment ? `${t.type === 'Line' ? '//' : '/*'}${t.value.replace(/\n[ \t]+/g, '\n').replace(/[ \t]+$/, '')}` : unit.source.slice(...t.range);
    return { text, nl, at: t.range[0], end: t.range[1], line: t.loc.start.line, comment };
  });
}

// Gives each statement its atoms. A comment that starts on the statement's last line, after it, is its
// own; any other comment belongs to the statement that follows. `rest` follows the last statement.
function spans(atoms, nodes, from, to) {
  let next = atoms.findIndex((t) => t.at >= from);
  if (next < 0) next = atoms.length;
  const out = nodes.map((node) => {
    const first = next;
    let i = first;
    while (i < atoms.length && atoms[i].at < node.range[1]) i += 1;
    while (i < atoms.length && atoms[i].comment && atoms[i].line === node.loc.end.line && atoms[i].at < to) i += 1;
    next = i;
    return atoms.slice(first, i);
  });
  return { out, rest: atoms.slice(next).filter((t) => t.at < to) };
}

const declaredNames = (node) => {
  if (node?.type === 'FunctionDeclaration' || node?.type === 'ClassDeclaration') return [node.id.name];
  if (node?.type === 'VariableDeclaration') return node.declarations.map((d) => (d.id.type === 'Identifier' ? d.id.name : '(pattern)'));
  return [];
};

function walk(node, visit, parent = null) {
  if (!node || typeof node.type !== 'string') return;
  if (visit(node, parent) === false) return;
  for (const key of espree.VisitorKeys[node.type] || []) for (const child of [].concat(node[key])) walk(child, visit, node);
}

const allScopes = (scope) => [scope, ...scope.childScopes.flatMap(allScopes)];

// ---- the old file ----

function loadOld(base) {
  const show = (file) => execFileSync('git', ['show', `${base}:${file}`], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 });
  const unit = parse(show(ENTRY), 'script');
  const wrapper = unit.ast.body[0]?.expression?.callee?.body;
  if (unit.ast.body.length !== 1 || !wrapper) throw new Error(`${ENTRY} at ${base} is not the single wrapper function; --base must name a commit before the split`);
  const body = wrapper.body.filter((n) => n.directive !== 'use strict');
  const directive = wrapper.body.find((n) => n.directive === 'use strict');
  const atoms = atomsOf(unit);
  const { out, rest } = spans(atoms, body, directive ? directive.range[1] : wrapper.range[0] + 1, wrapper.range[1] - 1);
  if (rest.length) fail(`old ${ENTRY}`, rest[0].line, 'comment after the last statement; this script cannot place it');
  const scope = unit.manager.globalScope.childScopes[0];
  const page = new Map(scope.variables.filter((v) => v.defs.length).map((v) => [v.name, v]));
  for (const [name, v] of page) if (!OWNER.has(name)) fail(`old ${ENTRY}`, v.identifiers[0].loc.start.line, `top-level name ${name} has no file in S2`);
  for (const name of OWNER.keys()) if (!page.has(name)) fail(`old ${ENTRY}`, 0, `S2 name ${name} is not a top-level name of the old file`);

  // What every identifier of the old file means, and which ones are assigned.
  const binds = new Map();
  const declared = new Set();
  const written = new Set();
  const bindOf = (v) => (v.scope === scope && v.defs.length ? `page:${v.name}` : `local:${v.identifiers[0]?.range[0] ?? v.name}`);
  for (const s of allScopes(unit.manager.globalScope)) {
    for (const v of s.variables) {
      for (const id of v.identifiers) { binds.set(id.range[0], bindOf(v)); declared.add(id.range[0]); }
    }
    for (const r of s.references) {
      binds.set(r.identifier.range[0], r.resolved ? bindOf(r.resolved) : `global:${r.identifier.name}`);
      if (r.isWrite() && !r.init && r.resolved?.scope === scope) written.add(r.identifier.range[0]);
    }
  }
  const writes = new Map();
  walk(unit.ast, (node) => {
    const target = node.type === 'AssignmentExpression' ? node.left : node.type === 'UpdateExpression' ? node.argument : null;
    if (target?.type === 'Identifier' && written.has(target.range[0])) writes.set(target.range[0], node);
  });
  return { ...unit, html: show(HTML), body, parts: out, binds, declared, written, writes };
}

// ---- what the new files must hold ----

const made = (text, bind, extra) => ({ text, nl: null, bind, ...extra });
const words = (text) => text.split(' ').map((w) => made(w));
const nameToken = (name) => made(name, NEW_FUNCTIONS.has(name) ? `fn:${name}` : `page:${name}`);
const loosenFirst = (tokens) => tokens.map((t, i) => (i === 0 || (t.comment === false && tokens.slice(0, i).every((p) => p.comment)) ? { ...t, nl: null } : t));

function expected(old) {
  const units = [];
  const effects = new Map(STARTS.map((s) => [s.name, []]));
  const token = (a) => ({ ...a, bind: a.comment ? undefined : old.binds.get(a.at), old: a.at });
  const add = (file, names, kind, tokens, line, order) => units.push({ file, names, kind, tokens, line, order });
  const effect = (tokens, line) => {
    const start = STARTS.find((s) => line >= s.from && line <= s.to);
    if (!start) fail(`old ${ENTRY}`, line, 'effect statement outside every S4 line range');
    else effects.get(start.name).push({ tokens: loosenFirst(tokens), line });
  };
  old.body.forEach((node, order) => {
    const tokens = old.parts[order].map(token);
    const line = node.loc.start.line;
    const names = declaredNames(node);
    if (node.type === 'FunctionDeclaration') {
      const name = names[0];
      const file = OWNER.get(name);
      if (name === 'renderCard') add(file, names, 'function', renderCard(old, node, tokens, token, add), line, order);
      else if (name === 'render') add(file, names, 'function', render(old, node, tokens, add), line, order);
      else add(file, names, 'function', tokens, line, order);
    } else if (node.type === 'VariableDeclaration') {
      const late = names.find((n) => LATE.includes(n));
      const before = tokens.filter((t) => t.comment && t.at < node.range[0]);
      const after = tokens.filter((t) => t.comment && t.at >= node.range[1]);
      if (late) {
        const id = tokens.find((t) => t.at === node.declarations[0].id.range[0]);
        add(OWNER.get(late), [late], 'value', [...before, made('let'), { ...id, nl: null }, made(';'), ...after], line, order);
        const code = tokens.filter((t) => t.at >= id.at && t.at < node.range[1]);
        if (node.declarations.length !== 1) fail(`old ${ENTRY}`, line, `${late} shares its declaration; this script cannot split it`);
        effect(code, line);
        return;
      }
      const files = [...new Set(names.map((n) => OWNER.get(n)))];
      if (files.length === 1) { add(files[0], names, 'value', tokens, line, order); return; }
      const inside = (d) => tokens.filter((t) => t.at >= d.range[0] && t.at < d.range[1]);
      files.forEach((file, f) => {
        const mine = node.declarations.filter((d, i) => OWNER.get(names[i]) === file);
        const code = mine.flatMap((d, i) => [...(i ? [made(',')] : []), ...loosenFirst(inside(d))]);
        add(file, mine.map((d) => d.id.name), 'value', [...(f === 0 ? before : []), made(node.kind), ...code, made(';'), ...(f === files.length - 1 ? after : [])], line, order);
      });
    } else effect(tokens, line);
  });
  for (const start of STARTS) {
    const list = effects.get(start.name);
    if (!list.length) fail(`old ${ENTRY}`, start.from, `${start.name}: no old effect in its S4 line range`);
    add(start.file, [start.name], 'start', [made('function'), nameToken(start.name), ...words('( ) {'), ...list.flatMap((e) => e.tokens), made('}')], list[0]?.line);
  }
  for (const [setter, value] of SETTERS) {
    const param = () => made('value', `local:value-of-${setter}`);
    const code = [made('function'), nameToken(setter), made('('), param(), ...words(') { return'), made(value, `page:${value}`), made('='), param(), ...words('; }')];
    // One line: a break after `return` would make the setter return nothing.
    add(OWNER.get(value), [setter], 'setter', code.map((t) => ({ ...t, nl: false })), 0);
  }
  return { units, writes: toSetters(old, units) };
}

// Spec S6.7: one `if` of render moves to stub.js, and render calls it where it stood.
function render(old, node, tokens, add) {
  const moved = node.body.body.find((s) => s.type === 'IfStatement' && old.source.slice(...s.test.range) === 'stubEditing && !canEditStub(t)');
  if (!moved) { fail(`old ${ENTRY}`, node.loc.start.line, 'render has no stale stub statement'); return tokens; }
  const at = node.body.body.indexOf(moved);
  const from = at ? node.body.body[at - 1].range[1] : node.body.range[0] + 1;
  const { out: [part] } = spans(tokens, [moved], from, node.body.range[1]);
  const first = tokens.indexOf(part[0]);
  const code = tokens.findIndex((t) => t.at === moved.range[0]);
  // A comment trailing the statement before stays in render.
  const own = part.filter((t, i) => !(t.comment && i === 0 && !t.nl));
  const skip = part.length - own.length;
  const use = own.find((a) => a.text === 't' && old.binds.get(a.at)?.startsWith('local:'));
  if (!use) { fail(`old ${ENTRY}`, moved.loc.start.line, 'the stale stub statement does not read render\'s t'); return tokens; }
  const param = () => made('t', old.binds.get(use.at));
  add('stub', [STALE], 'stale', [made('function'), nameToken(STALE), made('('), param(), ...words(') {'), ...loosenFirst(own), made('}')], moved.loc.start.line);
  if (code < 0) return tokens;
  return [...tokens.slice(0, first + skip), made(STALE, `fn:${STALE}`), made('('), param(), ...words(') ;'), ...loosenFirst(tokens.slice(first + part.length))];
}

// Spec S5: each case body becomes a function; renderCard only picks one.
function renderCard(old, node, tokens, token, add) {
  const chooser = node.body.body.find((s) => s.type === 'SwitchStatement');
  const scope = old.manager.acquire(node);
  const local = (name) => made(name, `local:${scope.set.get(name)?.identifiers[0]?.range[0] ?? 'none'}`);
  const swaps = [];
  let shared = [];
  for (const entry of chooser.cases) {
    if (!entry.test) continue;
    shared.push(entry.test.value);
    if (!entry.consequent.length) continue;
    const kinds = shared;
    shared = [];
    const draw = DRAW.find((d) => d.kinds.join(' ') === kinds.join(' '));
    const block = entry.consequent[0];
    const last = block.type === 'BlockStatement' ? block.body[block.body.length - 1] : null;
    if (!draw || entry.consequent.length !== 1 || last?.type !== 'BreakStatement') { fail(`old ${ENTRY}`, entry.loc.start.line, `case ${kinds.join('/')} does not have the shape S5 describes`); continue; }
    const leaving = new Set();
    walk(block, (n, parent) => {
      if (/Function|^(For|While|DoWhile|Switch)/.test(n.type)) return false;
      if (n.type === 'BreakStatement' && !n.label && !(n === last && parent === block)) leaving.add(n.range[0]);
      return true;
    });
    const body = tokens.filter((t) => t.at > block.range[0] && t.at < block.range[1] - 1 && !(t.at >= last.range[0] && t.at < last.range[1]))
      .map((t) => (leaving.has(t.at) ? { ...t, text: 'return' } : t));
    const params = draw.params.flatMap((p, i) => [...(i ? [made(',')] : []), local(p)]);
    add(draw.file, [draw.name], 'draw', [made('function'), nameToken(draw.name), made('('), ...params, ...words(') {'), ...loosenFirst(body), made('}')], block.loc.start.line);
    const args = draw.params.flatMap((p, i) => [...(i ? [made(',')] : []), local(p)]);
    swaps.push({ from: block.range[0], to: block.range[1], tokens: [nameToken(draw.name), made('('), ...args, ...words(') ; break ;')] });
  }
  for (const draw of DRAW) if (!swaps.some((s) => s.tokens[0].text === draw.name)) fail(`old ${ENTRY}`, node.loc.start.line, `renderCard has no case for ${draw.name}`);
  const out = [];
  let after = false;
  for (const t of tokens) {
    const swap = swaps.find((s) => t.at >= s.from && t.at < s.to);
    if (!swap) { out.push(after ? { ...t, nl: null } : t); after = false; continue; }
    if (t.at === swap.from) out.push(...swap.tokens);
    after = true;
  }
  return out;
}

// Spec S3: an assignment from outside the owner's file goes through the setter.
function toSetters(old, units) {
  const writes = [];
  for (const unit of units) {
    for (let i = 0; i < unit.tokens.length; i += 1) {
      const t = unit.tokens[i];
      if (t.old === undefined || !old.written.has(t.old) || !t.bind?.startsWith('page:')) continue;
      const value = t.bind.slice(5);
      if (OWNER.get(value) === unit.file) continue;
      const node = old.writes.get(t.old);
      const setter = [...SETTERS].find(([, v]) => v === value)?.[0];
      writes.push({ value, line: t.line, file: unit.file });
      if (!setter) { fail(`old ${ENTRY}`, t.line, `${unit.file} assigns ${value}, which S3 gives no setter`); continue; }
      const call = made(setter, `fn:${setter}`, { nl: t.nl, old: t.old, line: t.line });
      if (node?.type === 'AssignmentExpression' && node.operator === '=') {
        unit.tokens.splice(i, 2, call, { ...unit.tokens[i + 1], text: '(' });
        const inside = (a) => !a.comment && a.old !== undefined && a.old >= node.left.range[0] && a.old < node.range[1];
        let end = i + 2;
        for (let k = i + 2; k < unit.tokens.length; k += 1) if (inside(unit.tokens[k])) end = k + 1;
        unit.tokens.splice(end, 0, made(')', undefined, { nl: false }));
        i += 1;
      } else if (node?.type === 'UpdateExpression' && node.operator === '++') {
        // `x++` and `++x`: S3 writes both as setX(x + 1).
        const at = node.prefix ? i - 1 : i;
        const id = { ...t, nl: false };
        call.nl = unit.tokens[at].nl;
        unit.tokens.splice(at, 2, call, made('('), id, made('+'), made('1'), made(')'));
        i = at + 5;
      } else fail(`old ${ENTRY}`, t.line, `${unit.file} changes ${value} in a way no setter covers`);
    }
  }
  return writes;
}

// ---- the new files ----

function loadNew(root, file) {
  const name = pathOf(file);
  let source;
  try { source = fs.readFileSync(path.join(root, name), 'utf8'); } catch { fail(name, 0, 'file is missing'); return null; }
  let unit;
  try { unit = parse(source, 'module'); } catch (error) { fail(name, error.lineNumber, `does not parse: ${error.message}`); return null; }
  const atoms = atomsOf(unit);
  const job = atoms[0]?.comment && atoms[0].text.startsWith('//') && atoms[0].line === 1;
  if (!job) fail(name, 1, 'the first line is not a // comment naming the file\'s job');
  const { out, rest } = spans(job ? atoms.slice(1) : atoms, unit.ast.body, 0, source.length + 1);
  for (const t of rest) fail(name, t.line, 'comment or token after the last statement');
  const scope = unit.manager.globalScope.childScopes[0];
  const imports = [];
  const statements = [];
  unit.ast.body.forEach((node, i) => {
    const line = node.loc.start.line;
    if (node.type === 'ImportDeclaration') {
      for (const t of out[i].filter((a) => a.comment)) fail(name, t.line, 'new comment among the imports');
      if (statements.length) fail(name, line, 'import after the code');
      imports.push({ node, line });
    } else if (node.type === 'ExportNamedDeclaration' && node.declaration) {
      const keyword = out[i].findIndex((a) => !a.comment && a.at === node.range[0]);
      if (out[i][keyword + 1]?.comment) fail(name, line, 'comment between export and its declaration');
      const moved = out[i].map((a, k) => (k === keyword + 1 ? { ...a, nl: out[i][keyword].nl } : a)).filter((_, k) => k !== keyword);
      statements.push({ node: node.declaration, exported: true, line, atoms: moved });
    } else if (node.type.startsWith('Export')) fail(name, line, 'export list, default or re-export; export goes on the declaration');
    else statements.push({ node, exported: false, line, atoms: out[i] });
  });
  return { ...unit, file, name, scope, imports, statements };
}

// Imports: form, a real export behind every name, every name used, nothing assigned.
function checkImports(unit, units) {
  const { name, file } = unit;
  const seen = new Set();
  unit.sources = new Map();
  for (const { node, line } of unit.imports) {
    const match = (file === 'entry' ? /^\.\/thread\/([\w-]+)\.js$/ : /^\.\/([\w-]+)\.js$/).exec(node.source.value);
    const from = match?.[1];
    if (!from || !FILES.includes(from) || from === file) { fail(name, line, `import from ${node.source.value} is not another file of the split`); continue; }
    if (seen.has(from)) fail(name, line, `${from}.js is imported twice`);
    seen.add(from);
    if (file !== 'entry' && !node.specifiers.length) fail(name, line, 'import without names');
    for (const spec of node.specifiers) {
      if (spec.type !== 'ImportSpecifier' || spec.imported.name !== spec.local.name) { fail(name, line, `default, namespace or renamed import of ${spec.local.name}`); continue; }
      const local = spec.local.name;
      unit.sources.set(local, from);
      const source = units.get(from);
      if (source && !source.statements.some((s) => s.exported && declaredNames(s.node).includes(local))) fail(name, line, `${local} is imported from ${from}.js, which does not export it`);
      const variable = unit.scope.set.get(local);
      if (!variable?.references.length) fail(name, line, `${local} is imported but not used`);
      for (const r of variable?.references || []) if (r.isWrite()) fail(name, r.identifier.loc.start.line, `assigns the imported name ${local}`);
    }
  }
  for (const r of unit.manager.globalScope.through) {
    const used = r.identifier.name;
    if (OWNER.has(used) || NEW_FUNCTIONS.has(used)) fail(name, r.identifier.loc.start.line, `${used} is used without an import or a declaration`);
  }
}

// Every expected statement exists once, in its file, and nothing else does.
function match(units, wanted) {
  const where = new Map();
  for (const unit of units.values()) {
    for (const statement of unit.statements) {
      if (unit.file === 'entry') continue;
      const names = declaredNames(statement.node);
      if (!names.length) { fail(unit.name, statement.line, 'statement with an effect at the top level of a file (S4 rule 1)'); continue; }
      for (const n of names) where.set(n, [...(where.get(n) || []), { unit, statement }]);
    }
  }
  const pairs = [];
  const taken = new Set();
  for (const want of wanted) {
    const file = pathOf(want.file);
    for (const n of want.names) {
      const found = where.get(n) || [];
      if (found.length > 1) fail(found[1].unit.name, found[1].statement.line, `${n} is declared ${found.length} times (also ${found[0].unit.name}:${found[0].statement.line})`);
    }
    const found = where.get(want.names[0]) || [];
    const here = found.find((f) => f.unit.file === want.file) || found[0];
    if (!here) { if (units.has(want.file)) fail(file, 0, `${want.names.join(', ')} is missing${want.line ? ` (old ${ENTRY}:${want.line})` : ''}`); continue; }
    for (const f of found) taken.add(f.statement);
    if (here.unit.file !== want.file) fail(here.unit.name, here.statement.line, `${want.names[0]} belongs in ${file}`);
    const names = declaredNames(here.statement.node);
    if (names.join() !== want.names.join()) fail(here.unit.name, here.statement.line, `declares ${names.join(', ')}; expected ${want.names.join(', ')} in one statement`);
    pairs.push({ want, ...here });
  }
  for (const list of where.values()) {
    for (const { unit, statement } of list) {
      if (!taken.has(statement)) { fail(unit.name, statement.line, `${declaredNames(statement.node).join(', ')} is not in the old file or the Spec`); taken.add(statement); }
    }
  }
  return pairs;
}

// A case of the new renderCard may keep the braces around its call and break.
function withoutCaseBraces(statement) {
  const drop = new Set();
  walk(statement.node, (n) => {
    const block = n.type === 'SwitchCase' && n.consequent.length === 1 && n.consequent[0];
    if (block && block.type === 'BlockStatement' && block.body.map((s) => s.type).join() === 'ExpressionStatement,BreakStatement') drop.add(block.range[0]).add(block.range[1] - 1);
  });
  return statement.atoms.filter((a) => a.comment || !drop.has(a.at));
}

function compare(pairs) {
  for (const pair of pairs) {
    const { want, unit, statement } = pair;
    const label = want.names.join(', ');
    const actual = want.names[0] === 'renderCard' ? withoutCaseBraces(statement) : statement.atoms;
    const length = Math.max(actual.length, want.tokens.length);
    let i = 0;
    while (i < length && actual[i] && want.tokens[i] && actual[i].text === want.tokens[i].text
      && (i === 0 || want.tokens[i].nl === null || want.tokens[i].nl === undefined || want.tokens[i].nl === actual[i].nl)) i += 1;
    if (i === length) { pair.actual = actual; continue; }
    const a = actual[i];
    const b = want.tokens[i];
    const oldLine = want.tokens.slice(0, i + 1).reverse().find((t) => t.line !== undefined)?.line ?? want.line;
    const show = (t) => (t ? JSON.stringify(t.text.slice(0, 60)) : 'the end of the statement');
    const what = a && b && a.text === b.text ? 'a line break differs' : a?.comment || b?.comment ? 'a comment differs' : 'the code differs';
    const found = what === 'a line break differs' ? `${show(a)} ${a.nl ? 'starts a new line and should not' : 'should start a new line'}` : `expected ${show(b)}, found ${show(a)}`;
    fail(unit.name, a?.line ?? actual[actual.length - 1]?.line ?? statement.line, `${label}: ${what}${oldLine ? ` from old ${ENTRY}:${oldLine}` : ' from the Spec form'}: ${found}`);
  }
}

// Spec S2 "Existing hidden names": a local may share an imported name only where the same local already
// did in the old file. A statement that matched is checked token by token; otherwise by count.
function checkHidden(old, unit, pair, hidden) {
  const { want, statement, actual } = pair;
  const inside = (id) => id.range[0] >= statement.node.range[0] && id.range[1] <= statement.node.range[1];
  const locals = allScopes(unit.manager.globalScope)
    .filter((s) => s !== unit.scope && s.type !== 'global')
    .flatMap((s) => s.variables)
    .filter((v) => v.identifiers.length && inside(v.identifiers[0]) && unit.scope.set.has(v.name));
  const before = want.tokens.filter((t) => old.declared.has(t.old) && t.bind.startsWith('local:'));
  const counted = new Map();
  for (const v of locals) {
    const id = v.identifiers[0];
    const n = (counted.get(v.name) || 0) + 1;
    counted.set(v.name, n);
    const aligned = actual && want.tokens[actual.findIndex((a) => a.at === id.range[0])];
    const same = actual ? before.find((t) => t === aligned) : before.filter((t) => t.text === v.name)[n - 1];
    const imported = unit.sources.has(v.name);
    if (!same || !OWNER.has(v.name) || NEW_FUNCTIONS.has(v.name)) fail(unit.name, id.loc.start.line, `a local ${v.name} newly hides the ${imported ? 'imported' : 'top-level'} name`);
    else if (imported && actual) hidden.push(`${unit.name}:${id.loc.start.line}:${id.loc.start.column + 1} ${v.name} in ${want.names.join(', ')} (old line ${same.line})`);
  }
}

function meant(bind) {
  const [kind, name] = (bind || 'nothing:').split(':');
  return { page: `the page-wide ${name}`, fn: `the new function ${name}`, local: 'a local variable', global: `the browser's or an undeclared ${name}`, nothing: 'not a name' }[kind] || bind;
}

// With equal tokens, every identifier must also mean what it meant.
function checkMeaning(units, pairs) {
  for (const unit of units.values()) {
    const mine = pairs.filter((p) => p.unit === unit && p.actual);
    const wanted = new Map(mine.flatMap((p) => p.actual.map((a, i) => [a.at, p.want.tokens[i]])));
    const meaning = (v, name) => {
      if (!v) return `global:${name}`;
      if (v.scope !== unit.scope) return wanted.get(v.identifiers[0]?.range[0])?.bind ?? `local:${v.identifiers.length ? 'new' : v.name}`;
      const from = unit.sources.get(v.name) ?? (v.defs[0]?.type === 'ImportBinding' ? 'elsewhere' : unit.file);
      if (NEW_FUNCTIONS.get(v.name) === from) return `fn:${v.name}`;
      return OWNER.get(v.name) === from ? `page:${v.name}` : `${v.name} of ${from}`;
    };
    const found = new Map();
    for (const scope of allScopes(unit.manager.globalScope)) {
      for (const v of scope.variables) for (const id of v.identifiers) found.set(id.range[0], meaning(v, v.name));
      for (const r of scope.references) found.set(r.identifier.range[0], meaning(r.resolved, r.identifier.name));
    }
    for (const { actual, want, statement } of mine) {
      for (let i = 0; i < actual.length; i += 1) {
        const before = want.tokens[i].bind;
        const after = found.get(actual[i].at);
        if (actual[i].comment || before === after) continue;
        fail(unit.name, actual[i].line ?? statement.line, `${want.names.join(', ')}: ${actual[i].text} no longer means what it meant (was ${meant(before)}, now ${meant(after)})`);
        break;
      }
    }
  }
}

// Each exported statement is used by another file, and first values keep their old order.
function checkExportsAndOrder(units, pairs) {
  const used = new Set([...units.values()].flatMap((u) => [...u.sources].map(([n, from]) => `${from} ${n}`)));
  for (const unit of units.values()) {
    for (const s of unit.statements) {
      const names = declaredNames(s.node);
      if (s.exported && !names.some((n) => used.has(`${unit.file} ${n}`))) fail(unit.name, s.line, `exports ${names.join(', ')}, which no file imports`);
    }
    const values = pairs.filter((p) => p.unit === unit && p.want.kind === 'value').sort((a, b) => a.statement.line - b.statement.line || a.statement.node.range[0] - b.statement.node.range[0]);
    for (let i = 1; i < values.length; i += 1) {
      if (values[i].want.order < values[i - 1].want.order) fail(unit.name, values[i].statement.line, `first values out of order: ${values[i].want.names[0]} came before ${values[i - 1].want.names[0]} in the old file`);
    }
  }
}

function checkEntry(entry) {
  const { name } = entry;
  const imported = entry.imports.map((i) => ({ file: /^\.\/thread\/(.*)\.js$/.exec(i.node.source.value)?.[1], names: i.node.specifiers.map((s) => s.local.name), line: i.line }));
  if (imported[0]?.file !== 'page') fail(name, imported[0]?.line, 'page.js must be imported first');
  for (const file of FILES) {
    const own = imported.filter((i) => i.file === file);
    if (own.length !== 1) { fail(name, own[1]?.line, `${file}.js is imported ${own.length} times, not once`); continue; }
    const starts = STARTS.filter((s) => s.file === file).map((s) => s.name);
    if ([...own[0].names].sort().join() !== starts.sort().join()) fail(name, own[0].line, `import of ${file}.js must name ${starts.join(', ') || 'nothing'}`);
  }
  const calls = [];
  for (const s of entry.statements) {
    const call = s.node.type === 'ExpressionStatement' && s.node.expression;
    const callee = call && call.type === 'CallExpression' && !call.optional && !call.arguments.length && call.callee.type === 'Identifier' && call.callee.name;
    const code = s.atoms.filter((a) => !a.comment).map((a) => a.text).join(' ');
    for (const a of s.atoms.filter((x) => x.comment)) fail(name, a.line, 'comment in the entry file that is not its job comment');
    if (!callee || code !== `${callee} ( ) ;`) fail(name, s.line, 'the entry file may only call start functions');
    else if (!STARTS.some((x) => x.name === callee)) fail(name, s.line, `${callee} is not a start function of S4`);
    else calls.push({ callee, line: s.line });
  }
  for (const s of STARTS) {
    const n = calls.filter((c) => c.callee === s.name).length;
    if (n !== 1) fail(name, 0, `${s.name} is called ${n} times, not once`);
  }
  const order = calls.map((c) => STARTS.findIndex((s) => s.name === c.callee));
  const wrong = order.findIndex((at, i) => i && at < order[i - 1]);
  if (wrong > 0) fail(name, calls[wrong].line, `${calls[wrong].callee} is called after ${calls[wrong - 1].callee}; S4 has it before`);
}

// Spec S4 rule 2: follow what runs while a file loads; it may only reach page.js outside that file.
function checkLoad(units) {
  const reads = new Set();
  for (const unit of units.values()) {
    if (unit.file === 'entry') continue;
    const visited = new Set();
    const run = (node, at) => {
      const refs = new Map(allScopes(at.manager.globalScope).flatMap((s) => s.references.map((r) => [r.identifier.range[0], r])));
      // A function this code calls: follow it into the file that declares it.
      const follow = (id) => {
        const variable = refs.get(id.range[0])?.resolved;
        if (!variable || variable.scope !== at.scope) return;
        const from = at.sources.get(variable.name);
        const home = from ? units.get(from) : at;
        const declared = home?.statements.find((s) => declaredNames(s.node).includes(variable.name))?.node;
        if (!declared || visited.has(declared)) return;
        visited.add(declared);
        if (declared.type === 'FunctionDeclaration') { run(declared.body, home); return; }
        // A value holding functions: any of them may be what gets called.
        walk(declared, (n) => { if (/Function/.test(n.type)) { run(n.body, home); return false; } return true; });
      };
      const visit = (n) => {
        walk(n, (child) => {
          if (/Function/.test(child.type)) return false;
          if (child.type === 'Identifier') {
            const variable = refs.get(child.range[0])?.resolved;
            const from = variable?.scope === at.scope ? at.sources.get(variable.name) : undefined;
            const home = from ?? at.file;
            if (variable?.scope !== at.scope) return true;
            if (home !== unit.file) reads.add(`${unit.file} reads ${variable.name} of ${home}`);
            if (home !== unit.file && home !== 'page') fail(at.name, child.loc.start.line, `${unit.file}.js reads ${variable.name} of ${home}.js while loading (S4 rule 2)`);
          }
          if (child.type === 'CallExpression' || child.type === 'NewExpression') {
            const callee = child.callee;
            const runs = callee.type === 'MemberExpression' ? RUNS_CALLBACK.has(callee.property.name) : child.type === 'NewExpression' && callee.name === 'Promise';
            if (callee.type === 'Identifier') follow(callee);
            if (callee.type === 'MemberExpression' && callee.object.type === 'Identifier') follow(callee.object);
            if (/Function/.test(callee.type)) visit(callee.body);
            if (runs) for (const arg of child.arguments) { if (/Function/.test(arg.type)) visit(arg.body); else if (arg.type === 'Identifier') follow(arg); }
          }
          return true;
        });
      };
      visit(node);
    };
    for (const s of unit.statements) if (s.node.type === 'VariableDeclaration') for (const d of s.node.declarations) if (d.init) run(d.init, unit);
  }
  return reads;
}

// Spec S1 and S6.9: the one old tag becomes a tag per file, and nothing else in the page changes.
function checkHtml(root, old) {
  let html;
  try { html = fs.readFileSync(path.join(root, HTML), 'utf8'); } catch { fail(HTML, 0, 'file is missing'); return; }
  const tag = (src) => `<script type="module" src="/wheelchair/assets/pages/${src}"></script>`;
  const parts = old.html.split('<script src="/wheelchair/assets/pages/thread.js" defer></script>');
  if (parts.length !== 2) { fail(`old ${HTML}`, 0, 'expected one thread.js tag'); return; }
  const tags = [tag('thread.js'), ...FILES.map((f) => tag(`thread/${f}.js`))];
  const middle = html.startsWith(parts[0]) && html.endsWith(parts[1]) ? html.slice(parts[0].length, html.length - parts[1].length) : null;
  if (middle !== null && middle.trim().split(/(?<=<\/script>)\s*/).join('\n') === tags.join('\n')) return;
  const want = (parts[0] + tags.join('\n') + parts[1]).split('\n');
  const got = html.split('\n');
  const at = want.findIndex((line, i) => line !== got[i]);
  const line = at < 0 ? want.length : at;
  fail(HTML, line + 1, `differs from the old page beyond the listed tags: expected ${JSON.stringify(want[line] ?? '(end)')}, found ${JSON.stringify(got[line] ?? '(end)')}`);
}

function checkFolder(root) {
  let entries;
  try { entries = fs.readdirSync(path.join(root, DIR)); } catch { throw new Error(`${DIR}/ is missing under ${root}: the page has not been split there`); }
  for (const name of entries) if (!FILES.includes(name.replace(/\.js$/, '')) || !name.endsWith('.js')) fail(`${DIR}/${name}`, 0, 'not a file S2 names');
}

function main(argv) {
  const option = (name) => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
  const base = option('--base');
  if (!base) throw new Error('usage: compare.js --base <commit> [--root <dir>]');
  const root = path.resolve(option('--root') || REPO);
  const old = loadOld(base);
  checkFolder(root);
  const { units: wanted, writes } = expected(old);
  const units = new Map(['entry', ...FILES].map((f) => [f, loadNew(root, f)]).filter(([, u]) => u));
  for (const unit of units.values()) checkImports(unit, units);
  if (units.has('entry')) checkEntry(units.get('entry'));
  const pairs = match(units, wanted);
  compare(pairs);
  const hidden = [];
  for (const pair of pairs) checkHidden(old, pair.unit, pair, hidden);
  checkMeaning(units, pairs);
  checkExportsAndOrder(units, pairs);
  const reads = checkLoad(units);
  checkHtml(root, old);
  const values = new Set(writes.map((w) => w.value));
  if (writes.length !== S3_WRITES || values.size !== SETTERS.size) fail(`old ${ENTRY}`, 0, `${writes.length} writes to ${values.size} values from outside their files; S3 says ${S3_WRITES} to ${SETTERS.size}`);
  return { old, wanted, writes, hidden, reads };
}

try {
  const { old, wanted, writes, hidden, reads } = main(process.argv.slice(2));
  if (errors.length) {
    console.log([...new Set(errors)].join('\n'));
    console.log(`\nDifferences: ${new Set(errors).size}`);
    process.exitCode = 1;
  } else {
    console.log(`Only moved code, apart from S6: ${old.body.length} old statements matched as ${wanted.length} in ${FILES.length} files and the entry file.`);
    console.log(`${SETTERS.size} setters, ${writes.length} writes through them; ${STARTS.length} start calls; ${DRAW.length} card functions.`);
    console.log(`Names read from another file while loading (${reads.size}):`);
    for (const line of [...reads].sort()) console.log('  ' + line);
    console.log(`Existing hidden names (${hidden.length}):`);
    for (const line of hidden) console.log('  ' + line);
  }
} catch (error) {
  console.log(`compare failed: ${error.message}`);
  process.exitCode = 1;
}
