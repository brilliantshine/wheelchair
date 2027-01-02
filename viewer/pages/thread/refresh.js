// Fetching and drawing the page, and the agent permission prompt
import { id, T, $, chatEl, post } from './page.js';
import { data, sigs, sync, thread, special, isMulti, planRoot, titleOf, isArtifact, slug, leads, waitingEntries, frozen, leadWorking, leadSession, followUpdateOf, setData } from './thread-data.js';
import { timelineVersion, compactView, compactBehind, navigationToken, viewEpoch, sourceNoticeVersion, withArchiveFloor, pageView, joinLatest, updateOlderButton, installView, supersedeView, refreshInterval, noticeOpening, resetCompactNotices, syncCompactNotices, setNoticeOpening, setCompactLatest, setNavigationToken, setCompactView, setCompactBehind } from './chat-view.js';
import { searchResults, invalidateSearch, searchMessage, initialHash, followChatHash, setInitialHash } from './navigation.js';
import { isPersonalAssistant, listCollapsed, applyListCollapsed, showError, chatPlace, restorePlace, syncStickyHeights, noticeViewportTop, markVisibleNotices, isOpenDecision, syncJump, setDecisionId, setIsPersonalAssistant } from './layout.js';
import { sizeMsg, syncComposerControls } from './composer.js';
import { draftReady, reconcilePlPending, initDraftForThread } from './drafts.js';
import { pending, startError, takingBack, pendingRecoveries, sendingNow, showTakeBackNote, removePending, restoreTakenBack, setPending } from './messages.js';
import { syncQueuedNote } from './waiting-bubbles.js';
import { groupSaving, groupSeq, verifySaving, verifySeq, pointerDownInHead, groupFocused, holdingMenuAction, setHeadDirty } from './head-menu.js';
import { handoffKey, renderHead, renderHandoff, headSignature, setHandoffState, setHandoffKey } from './head.js';
import { archiveRequest, archiveEpoch, archiveBusy, sendArchive, reconcileArchiveRequest, moveMergedConfirmToHeader } from './archive.js';
import { delegationEpoch, followsOpen, followsLoaded, delegationStopping, delegationStopError, loadFollows, renderDelegationBar } from './follows.js';
import { copy, renderCopy, copyLoad, copyFresh, filesCount, renderFiles } from './files.js';
import { stubEl, stubEditing, stubRecovery, baseRetrying, renderBaseProblem, renderStub, endStaleStubEdit } from './stub.js';
import { accountNames, workingLabel, renderDead, waitingLine, loadAccountNames, renderWait, syncHelpers, pollHelpers } from './lead-status.js';
import { placeIds, renderChat, selectingInChat } from './chat.js';
import { privateSecretForms, privateEntryStorageRev, privateEntryExpiryTick, isEligiblePrivateRequest, prunePrivateSecretForms, syncDeferredPrivateSecretCards, schedulePrivateEntryExpiry } from './private-entry.js';
import { cardErrors, declining, commandAsk, commandSending, commandRefreshSeq, clearCoveredCommandRefreshes, refreshCommandCards, pressing } from './card-actions.js';
import { groupNamesRead } from './cards.js';
import { ideaOpen, deferredOpen } from './cards-plan.js';
import { progressOpen, gapProgressOpen, pinnedGapDetails, chatProgressOpen, chatGapProgressOpen, chatGapDetails } from './cards-progress.js';
import { mergedRepos } from './cards-finish.js';
import { pinsFolded, openMerged, renderPinned, refreshPackageInfo } from './pins.js';
import { gallerySignature, updateGallery } from './gallery.js';
import { updateOverlay } from './mockup-overlay.js';

import { linearHandoffFrozen, refreshLinearHandoff } from './linear-handoff.js';

const POLL_MS = 2000;

function pollLinearHandoff() {
  if (data && !special(thread())) void refreshLinearHandoff(() => render({ keepPlace: true, skipChat: true }), () => poll(true));
}

export function refreshLocalDisplays() {
  if (!data) return;
  const place = chatPlace();
  const waitChanged = sync('wait', [waitingLine(), accountNames, thread().sessions, thread().first_start_waiting], renderWait);
  syncComposerControls();
  if (waitChanged) restorePlace(place);
  markVisibleNotices();
  syncJump();
}
export function render({ keepPlace = false, skipChat = false } = {}) {
  if (!data) return;
  const previousSticky = [sigs.head, sigs.dead, sigs.pinned];
  // Recorded before the banners and pins above the chat change, so the chat can be put back.
  const place = chatPlace();
  const t = thread();
  renderHandoff();
  syncHelpers();
  // Re-read on load, on each new card (the thread may have gained commits) and when the page comes back into view.
  const lastCard = data.cards.length ? data.cards[data.cards.length - 1].id : null;
  if (special(t)) { /* a conversation thread has no copy panel */ }
  else if (isMulti(t)) { /* Try is off: nothing to read */ }
  else if (!copy.started) { copy.started = true; copy.lastCard = lastCard; copyLoad(); }
  else if (lastCard !== copy.lastCard) { copy.lastCard = lastCard; copyFresh(); }
  sync('copy', [t.archived, t.project, t.machine, isMulti(t) && [t.multi_repo.name, filesCount()]], renderCopy);
  const wasSpecial = document.body.classList.contains('assistant-thread');
  const isSpecial = special(t);
  const nextPersonalAssistant = Boolean(t.assistant);
  document.body.classList.toggle('assistant-thread', isSpecial);
  document.body.classList.toggle('personal-assistant-thread', nextPersonalAssistant);
  if (nextPersonalAssistant !== isPersonalAssistant) {
    setIsPersonalAssistant(nextPersonalAssistant);
    applyListCollapsed(isPersonalAssistant ? false : listCollapsed);
  }
  if (wasSpecial !== isSpecial) sizeMsg();
  document.title = titleOf(t) + ' - thread';
  moveMergedConfirmToHeader();
  const headSig = headSignature();
  if (sigs.head !== headSig) {
    // Redrawing would close an open Verification picker or cancel a click in #head: wait until pointer/focus settles.
    if (groupFocused() || holdingMenuAction() || (!verifySaving && (pointerDownInHead || (document.activeElement && document.activeElement.id === 'verification')))) setHeadDirty(true);
    else { sigs.head = headSig; renderHead(); }
  }
  if (!skipChat) sync('files', [planRoot(t), slug(), t.archived, data.cards.filter(isArtifact), data.documents, data.earlier_rounds, t.round, t.machine, t.imported && t.imported.at, data.cards.filter((c) => c.kind === 'file' || c.kind === 'image').map((c) => [c.id, c.title, c.file, c.name, c.size, c.retracted_at, c.created_at]), t.kept_files, t.archive_available_files, t.archive_retained_worktree, (data.asides || []).map((a) => [a.id, a.anchor && a.anchor.quote, a.graphs])], renderFiles);
  endStaleStubEdit(t);
  if (!stubEditing && !(stubRecovery && !stubEl.hidden && stubEl.querySelector('[readonly]'))) {
    sync('stub', [t.stub, t.sessions.length, t.archived, frozen(), Boolean(t.package_of), t.depends_on_parent, t.ready, Boolean(t.saving_files), t.title, t.context, t.parent_pr_url, Boolean(stubRecovery)], renderStub);
  }
  renderBaseProblem();
  sync('wait', [waitingLine(), accountNames, thread().sessions, thread().first_start_waiting], renderWait);
  const followUpdate = followUpdateOf();
  sync('delegation', [t.project_lead, t.assistant, t.project_lead_delegation, delegationStopping, delegationStopError], renderDelegationBar);
  sync('dead', [t.sessions.map((s) => [s.name, s.live, s.status, s.error]), t.first_start_waiting, t.restart_start_wait, t.archived, t.handed_off, t.handoff_op, Boolean(t.restart_pending), t.imported, startError, t.base_problem, baseRetrying, t.lead_start_error && t.lead_start_error.message, followUpdate?.resume_chat, followUpdate?.state, data.cards.filter(c => c.reason === 'lead_restart'), pressing, archiveBusy()], renderDead);
  sync('pinned', [openMerged(), t.round, t.round_start, t.next_round, pressing, data.pinned, data.cards.map((c) => [c.answered, c.answered_value, c.answered_by, c.retracted_at]), ideaOpen, deferredOpen, progressOpen, gapProgressOpen, pinnedGapDetails, pinsFolded, cardErrors, t.handed_off, t.handoff_op, t.imported], renderPinned);
  const nearBottom = place.near;
  let changed = false;
  if (!skipChat) {
    updateGallery();
    updateOverlay();
    const leadNow = leadSession();
    // Preserve chat text selections until they clear. A double click can select a card's
    // text while submitting it, and that card still needs to show the saved answer.
    prunePrivateSecretForms();
    schedulePrivateEntryExpiry();
    const chatContent = data._rows ? [timelineVersion, sourceNoticeVersion] : data.items;
    const chatSig = JSON.stringify([chatContent, pending, leads().map((s) => [s.name, s.queue]), takingBack, leadNow && [leadNow.queue, leadNow.ready, leadNow.permission_open, leadNow.needs_open, leadNow.limited_until, leadNow.delivery?.state], sendingNow, slug(), t.archived, t.archive_status, t.archive_warnings, t.archived_queue, t.project_lead_retired, t.retired_cancelled, archiveBusy(), t.handed_off, t.handoff_op, Boolean(t.restart_pending), Boolean(t.restart_send_now_blocked), Boolean(followUpdateOf()?.blocks_send_now), t.imported, t.round_start, t.next_round, t.kept_files, t.archive_available_files, t.archive_retained_worktree, data.cards, gallerySignature(), data.cards.filter((c) => c.kind === 'post_verify').map((c) => [c.state, c.answered, c.retracted_at, Boolean(pressing[c.id])]), data.cards.filter((c) => c.kind === 'private_secret').map((c) => [c.id, isEligiblePrivateRequest(c)]), data.pinned.map((c) => c.id), pinsFolded, ideaOpen, deferredOpen, chatProgressOpen, chatGapProgressOpen, chatGapDetails, cardErrors, declining, commandAsk, commandSending, Object.entries(privateSecretForms).map(([id, f]) => [id, f.mode, f.error, f.openedRaw]), privateEntryStorageRev, privateEntryExpiryTick, data.cards.filter((c) => c.prs).map((c) => [...mergedRepos(c)]), t.pr_states, groupNamesRead, data.comparison_rows, data.comparison_card_ids]);
    // An import moving the cutoff (or a hand-off starting) must not wait for the selection:
    // what came before the import has to leave the chat at once.
    const cutoff = JSON.stringify([t.imported && t.imported.at, Boolean(t.handed_off)]);
    if (sigs.chat !== chatSig && (!selectingInChat() || sigs.chatCutoff !== cutoff)) { sigs.chat = chatSig; sigs.chatCutoff = cutoff; changed = renderChat() || changed; }
    else if (sigs.chat !== chatSig) { syncDeferredPrivateSecretCards(); }
  }
  const workingEl = $('working');
  const deliveryState = leadSession()?.delivery?.state;
  const working = !t.archived && (deliveryState ? deliveryState === 'working' : leadWorking());
  const workingText = workingLabel(t);
  if ($('working-label').textContent !== workingText) { $('working-label').textContent = workingText; workingEl.setAttribute('aria-label', workingText); }
  if (workingEl.hidden === working) { workingEl.hidden = !working; if (working && nearBottom) changed = true; }
  placeIds();
  if (special(t)) rememberSeen();
  if (window.WCAside && !special(t)) window.WCAside.update(data, changed);
  // Measure after the chat DOM is updated, so Firefox sees one layout for the
  // sticky offsets and scroll restoration. Overlays still get this render's offsets.
  if (sigs.head !== previousSticky[0] || sigs.dead !== previousSticky[1] || sigs.pinned !== previousSticky[2]) syncStickyHeights();
  if (changed && nearBottom && !keepPlace) window.scrollTo(0, document.body.scrollHeight);
  else restorePlace(place);
  if (noticeOpening && t.assistant && !data._rows) { const first = window.WCNotices.first(id, chatEl); if (first && first.getBoundingClientRect().top < noticeViewportTop()) first.scrollIntoView({ block: 'center' }); setNoticeOpening(false); }
  markVisibleNotices();
  // Spot-comment buttons follow the composer's eligibility in place (never part of a card's signature).
  syncComposerControls();
  const decision = t.archived || frozen() ? null : (data._activeCards || data.cards).findLast(isOpenDecision);
  setDecisionId(decision?.id);
  syncJump();
  syncQueuedNote();
}

// The newest chat item this page has shown, for the pop-up's unread dot. Only moves forward.
function rememberSeen() {
  const newest = [...data.items.filter((i) => !window.WCNotices.isSourceNotice(i)).map((i) => (thread().assistant && i.type === 'peer' && Date.parse(i.last_at) > Date.parse(i.at) ? i.last_at : i.at)), ...data.cards.map((c) => c.at || c.created_at)].filter((x) => Number.isFinite(Date.parse(x))).sort((a, b) => Date.parse(a) - Date.parse(b)).pop();
  if (!newest) return;
  try {
    const key = 'wc-seen:' + id;   // the pop-up reads the same key
    const old = Date.parse(localStorage.getItem(key));
    if (!(old >= Date.parse(newest))) localStorage.setItem(key, new Date(newest).toISOString());
  } catch (e) { /* storage blocked */ }
}

export const chatEtags = {};
let pollInFlight = null;
let reviewing = false, deciding = false, reviewKey = null, reviewHelper = null;
export function reviewingLead() {
  return data && !thread().archived && leads().find(s => s.live && s.transport === 'native'
    && (s.native_runtime?.capabilities?.includes('answer') || thread().sessions.some(child => child.live && !child.finished && child.turn_ended === false
      && child.role !== 'lead' && child.transport === 'native' && child.native_runtime?.capabilities?.includes('answer')))
    && !s.native_turn?.stopping);
}
export function clearReview() {
  reviewKey = reviewHelper = null;
  $('native-command').textContent = '';
  $('native-review').hidden = true;
}
async function refreshReview() {
  const lead = reviewingLead();
  if (!lead) {
    $('native-status').hidden = true;
    clearReview();
    return;
  }
  if (reviewing || deciding || document.hidden) return;
  reviewing = true;
  try {
    const response = await fetch(T + '/native-review', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error();
    const { work, commands, review } = await response.json();
    if (reviewingLead()?.name !== lead.name || deciding) return;
    $('native-status').hidden = !review && !['manual', 'manual_ended', 'pausing', 'blocked'].includes(work);
    const labels = { manual: 'Manual control · messages queued', manual_ended: 'Waiting for local return · messages queued',
      pausing: 'Pausing for manual control', starting: 'Connecting', settled: 'Idle', idle: 'Idle' };
    const label = labels[work] || (review ? 'Waiting for your decision' : work === 'blocked' ? 'Waiting for command confirmation' : commands ? 'Running a command' : 'Working');
    const agent = review?.helper ? thread().sessions.find(s => s.name === review.helper && s.live && s.role !== 'lead') : lead;
    if (!agent) { $('native-status').hidden = true; return clearReview(); }
    $('native-work').textContent = review ? (review.helper ? agent.role + ' requests permission' : '') : label;
    if (!review) return clearReview();
    if (review.key !== reviewKey) {
      reviewKey = review.key;
      reviewHelper = review.helper || null;
      const tool = review.kind === 'tool';
      const titles = {
        'Wheelchair tool wheelchair_session_list()': 'Allow the agent to list sessions in this thread?',
        'Wheelchair tool wheelchair_leads()': 'Allow the agent to list thread leads on this machine, including other projects?',
        'Wheelchair tool wheelchair_session_history()': 'Allow the agent to read recent history in this thread?',
        'Wheelchair tool wheelchair_read_context()': 'Allow the agent to read a page of its handoff?',
        'Wheelchair tool wheelchair_ack_context()': 'Allow the agent to confirm it received its handoff?',
        'Wheelchair tool wheelchair_read_attachment()': 'Allow the agent to read an attached file or image in this thread?',
      };
      const title = tool && Object.hasOwn(titles, review.command) && titles[review.command];
      $('native-review-title').textContent = title || (tool ? 'Allow this Wheelchair tool once?' : 'Allow this command outside the read-only sandbox?');
      $('native-details').open = !title;
      $('native-command').textContent = (review.helper ? review.helper + '\n' : '') + 'Directory: ' + review.cwd + (tool ? '\nTool: ' : '\nCommand: ') + review.command;
      $('native-review').hidden = false;
      $('native-deny').disabled = $('native-allow').disabled = false;
    }
  } catch {
    if (reviewingLead()?.name !== lead.name || deciding) return;
    clearReview();
    $('native-status').hidden = true;
  } finally { reviewing = false; }
}
export async function poll(force = false) {
  pollLinearHandoff();
  if (pollInFlight) {
    if (!force) return false;
    await pollInFlight;
    return poll(true);
  }
  void refreshReview();
  pollInFlight = fetchChat();
  try { return await pollInFlight; } finally { pollInFlight = null; }
}
async function fetchChat() {
  const seq = verifySeq, groupStart = groupSeq, refreshAtStart = commandRefreshSeq, archiveStart = archiveEpoch, delegationStart = delegationEpoch;
  try {
    const sentEtag = data && chatEtags[id] ? chatEtags[id] : null;
    const headers = {};
    if (sentEtag) headers['If-None-Match'] = sentEtag;
    const params = new URLSearchParams({ compact: '1' });
    const pendingIds = [...new Set(pending.map((p) => p.id).filter(Boolean))].sort().slice(0, 100);
    if (pendingIds.length) params.set('pending', pendingIds.join(','));
    const pendingTimes = [...new Set(pending.filter((p) => !p.id && p.at).map((p) => p.at))].sort().slice(0, 100 - pendingIds.length);
    if (pendingTimes.length) params.set('pending_at', pendingTimes.join(','));
    const res = await fetch(T + '/chat?' + params, Object.keys(headers).length ? { headers } : undefined);
    // An Archive was accepted while this read was out: it may predate it (200, 304 or a page), so the forced poll reads again.
    if (archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
    if (res.status === 304) {
      if (data && (verifySaving || seq !== verifySeq || groupSaving || groupStart !== groupSeq)) return false;
      const etag = res.headers.get('etag');
      if (!sentEtag || !data || (etag && etag !== sentEtag)) {
        if (chatEtags[id] === sentEtag) delete chatEtags[id];
        throw new Error('http 304');
      }
      await refreshPackageInfo(data.thread, true);
      if (verifySaving || seq !== verifySeq || groupSaving || groupStart !== groupSeq || archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
      showError('');
      const cleared = clearCoveredCommandRefreshes(refreshAtStart);
      if (cleared.length) refreshCommandCards(cleared);
      refreshLocalDisplays();
      if (thread().project_lead) {
        if (!draftReady) await initDraftForThread();
        else void reconcilePlPending();
      }
      void syncCompactNotices();
      if (reconcileArchiveRequest() === 'retry') void sendArchive(archiveRequest);
      return true;
    }
    const out = await res.json().catch(() => ({}));
    if (archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
    if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
    // Read before or during a verification change: the next poll has the newer value.
    if (data && (verifySaving || seq !== verifySeq || groupSaving || groupStart !== groupSeq)) return false;
    await refreshPackageInfo(out.thread, false);
    if (data && (verifySaving || seq !== verifySeq || groupSaving || groupStart !== groupSeq)) return false;
    if (archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
    const etag = res.headers.get('etag');
    if (out.page && Array.isArray(out.page.rows)) {
      const latest = pageView(out), previous = compactView;
      const followingBottom = !compactBehind && chatPlace().near;
      setCompactLatest(out);
      if (!previous || previous.cutoff !== latest.cutoff) {
        if (previous) { setNavigationToken(navigationToken + 1); invalidateSearch(); searchResults.replaceChildren(); searchMessage('The thread changed. Search again.', true); }
        supersedeView();
        resetCompactNotices();
        setNoticeOpening(true);
        installView(latest);
      }
      else if (previous.revision !== latest.revision) {
        const reconcileEpoch = supersedeView();
        if (followingBottom && !joinLatest(previous, latest)) installView(latest);
        else {
          const refreshed = await refreshInterval(previous, out, reconcileEpoch);
          if (reconcileEpoch !== viewEpoch || refreshed === false || archiveStart !== archiveEpoch || delegationStart !== delegationEpoch) return false;
          installView(refreshed ? joinLatest(refreshed, latest) || refreshed : latest);
        }
      } else {
        const joined = joinLatest(previous, latest);
        if (joined) installView(joined);
        else if (followingBottom) { supersedeView(); installView(latest); }
        else installView(previous);
      }
    } else {
      if (compactView) setNavigationToken(navigationToken + 1);
      supersedeView();
      if (compactView) resetCompactNotices();
      setCompactView(setCompactLatest(null));
      setCompactBehind(false);
      // Exact imported messages that replies point at come beside the items by time, each under its own row key.
      if (out.mockup_history_rows?.length && Array.isArray(out.items)) {
        const have = new Set(out.items.map((i) => i.id).filter(Boolean));
        const extra = out.mockup_history_rows.filter((r) => !have.has(r.item.id)).map((r) => ({ ...r.item, _rowKey: r.key }));
        if (extra.length) out.items = [...out.items, ...extra].sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
      }
      setData(withArchiveFloor(out));
      updateOlderButton();
    }
    if (etag) chatEtags[id] = etag; else delete chatEtags[id];
    if (!draftReady) await initDraftForThread();
    if (thread().project_lead && draftReady) void reconcilePlPending();
    const waiting = waitingEntries();
    for (const [key, rec] of pendingRecoveries) {
      const matched = (data.taken_back || []).some((tb) => rec.id ? tb.id === rec.id : tb.at === rec.at);
      if (matched) {
        pendingRecoveries.delete(key); removePending(rec); restoreTakenBack(rec.text, key);
        showTakeBackNote('Taken back — text is back in the input box.');
      } else if (!waiting.some((q) => rec.id ? q.id === rec.id : q.at === rec.at)) {
        pendingRecoveries.delete(key); showTakeBackNote('That message was already sent to the lead.');
      } else if (!takingBack[key]) showTakeBackNote('Still checking whether that message was taken back…');
    }
    setPending(pending.filter((p) => p.sent || !(data.taken_back || []).some((tb) => tb.id && tb.id === p.id)));
    for (const card of data.cards) {
      if (card.kind === 'post_verify' && (card.state !== 'running' || card.retracted_at)) { delete pressing[card.id]; delete cardErrors[card.id]; }
    }
    showError('');
    clearCoveredCommandRefreshes(refreshAtStart);
    for (const c of data.cards) if (c.kind === 'command' && !['waiting', 'starting', 'running'].includes(c.state)) delete cardErrors[c.id];
    pollLinearHandoff();
    const key = !linearHandoffFrozen(out.thread) && out.thread.handed_off && JSON.stringify(out.thread.handed_off);
    if (key && key !== handoffKey) {
      try { const response = await fetch(T + '/handoff'); const state = await response.json(); if (!response.ok) throw new Error(state.detail || state.error || 'http ' + response.status); setHandoffState(state); setHandoffKey(key); } catch (e) { setHandoffState({ state: 'inspect-failed', at: out.thread.handed_off.at }); setHandoffKey(key); }
    } else if (!key) { setHandoffState(null); setHandoffKey(null); }
    const archiveNext = reconcileArchiveRequest();
    render();
    if (out.thread.project_lead && (followsOpen || followsLoaded)) void loadFollows();
    if (archiveNext === 'retry') void sendArchive(archiveRequest);
    if (initialHash) { setInitialHash(false); followChatHash(); }
    void syncCompactNotices();
    return true;
  } catch (e) { showError('Could not load the thread: ' + e.message); return false; }
}

function tick() { poll(); pollHelpers(); }

export function startReview() {
  for (const decision of ['deny', 'allow']) {
    $('native-' + decision).addEventListener('click', async () => {
      if (!reviewKey || deciding || !reviewingLead()) return;
      deciding = true;
      $('native-deny').disabled = $('native-allow').disabled = true;
      try { await post(T + '/native-review', { key: reviewKey, decision, ...(reviewHelper && { helper: reviewHelper }) }); }
      catch (error) { showError(error.message); }
      finally { clearReview(); deciding = false; void poll(true); }
    });
  }
}

export function startPolling() {
  poll();
  loadAccountNames();
  window.wcPoller(tick, POLL_MS);
}
