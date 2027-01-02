// Header, handoff card
import { PROVIDER_LABEL, API, id, T, $, errorEl, headEl, el, button, icon, ICON, post, wideScreen, composerEl } from './page.js';
import { data, sigs, thread, special, isMulti, projectName, titleOf, slug, leads, frozen, canSendNow, activeTurn, leadSession } from './thread-data.js';
import { openSearch } from './navigation.js';
import { showError } from './layout.js';
import { groupSaving, groupError, verifySaving, verifyError, menuOpen, stoppingTurn, stopError, pointerDownInHead, stopTurn, verificationControl, setGroup, focusHead, groupFocused, setMenuOpen, flushHead, closeMenuSoon, headControl, menuToggle, setHeadDirty, linearHandoffMenuAction } from './head-menu.js';
import { archiveAsk, exportAsk, archiveSending, archiveFocusHead, archiveStatusNode, archiveBusy, archiveWarningsNode, ARCHIVE_NOTE, doArchive, setExportAsk, setArchiveAsk, setArchiveFocusHead } from './archive.js';
import { followsLoadedThread, followWrap, scheduleWrap, schedules, loadFollows, captureFollowFocus, restoreFollowFocus, renderFollowControls, setFollowsLoadedThread } from './follows.js';
import { filesToggle } from './files.js';
import { prLink } from './stub.js';
import { roundName } from './cards-progress.js';
import { packageSummaries, packageSummariesLoaded } from './pins.js';
import { galleryShortcut } from './gallery.js';
import { poll } from './refresh.js';
import { linearHandoffLabel, linearHandoffDismissed, linearHandoffFrozen, renderLinearHandoff } from './linear-handoff.js';

let handoffState = null;
export function setHandoffState(value) { return handoffState = value; }
export let handoffKey = null;
export function setHandoffKey(value) { return handoffKey = value; }

export const TRY_MULTI = 'Try is not supported for multi-repo threads yet';
const EXPORT_MULTI = 'Handoff is not supported for multi-repo threads yet';

function statusBadge(t) {
  const label = linearHandoffLabel();
  if (label) return el('span', 'badge status-badge ' + (label === 'Picked up' ? 'good' : 'accent'), label);
  if (special(t) || t.package || t.status?.label == null) return null;
  const tone = t.status.needs_you ? 'warn' : ['done', 'merged'].includes(t.status.key) ? 'good' : 'accent';
  return el('span', 'badge status-badge ' + tone, t.status.label);
}

export function renderHead() {
  const t = thread();
  const lead = leadSession();
  const active = document.activeElement;
  const focusKey = active && headEl.contains(active) ? active.dataset.headFocus : '';
  const followFocus = captureFollowFocus(active);
  const scheduleFocus = scheduleWrap.contains(active) ? active : null;
  setHeadDirty(false); sigs.head = headSignature();
  // Wide screens: a one-line title over one line of chips and details. Special threads keep theirs.
  const wide = wideScreen.matches;
  const compact = wide && !special(t);
  headEl.classList.toggle('compact', compact);
  // aside.js owns this chip; on wide screens a redraw carries it (and its open list) over.
  const asideChip = wide ? headEl.querySelector('.aside-chip-wrap') : null;
  const menuScrollTop = $('head-menu')?.scrollTop || 0; headEl.textContent = '';
  const back = el('a', 'back', '\u2039');
  back.href = '/wheelchair/app/threads'; back.setAttribute('aria-label', 'Back to threads');
  headEl.appendChild(back);
  const block = el('div', 'title-block');
  const titleLine = el('div', 'thread-title-line');
  const heading = el('h1', '', titleOf(t));
  if (compact) heading.title = titleOf(t);
  titleLine.appendChild(heading);
  const subLine = compact ? el('div', 'thread-sub-line') : null;
  const chipLine = subLine || titleLine;
  const status = statusBadge(t);
  if (status) chipLine.appendChild(status);
  if (t.lead_name && !special(t)) {
    const newest = leads().reduce((a, b) => !a || (b.created_at || '') > (a.created_at || '') ? b : a, null);
    const chip = el(newest && newest.live ? 'a' : 'span', 'lead-chip', t.lead_name);
    if (newest && newest.live) chip.href = '/wheelchair/app/agents?lead=' + encodeURIComponent(id);
    chipLine.appendChild(chip);
  }
  if (t.package) chipLine.appendChild(el('span', 'badge package-badge', 'Package'));
  if (t.package_of) { const parent = packageSummaries.find(x => x.id === t.package_of); const linked = packageSummariesLoaded && parent && !parent.handed_off; const away = packageSummariesLoaded && !linked; const chip = el(linked ? 'a' : 'span', 'lead-chip package-badge', 'Part of ' + (parent?.title || t.package_of_info?.title || 'package') + (away ? ' · on another machine' : '')); if (linked) chip.href = '/wheelchair/app/thread?id=' + encodeURIComponent(t.package_of); chipLine.appendChild(chip); }
  // Badges are state, so they sit with the chips, ahead of the details.
  if (t.stub && !t.sessions.length) chipLine.appendChild(el('span', 'badge', 'stub'));
  if (t.archived) chipLine.appendChild(el('span', 'badge', t.archived_by === 'assistant' ? 'Archived by your assistant' : 'archived'));
  block.appendChild(titleLine);
  if (subLine) block.appendChild(subLine);
  const where = slug() ? projectName(t) + ' / ' + slug() : projectName(t);
  // Named only where both are known and differ; several repositories are named one by one.
  const onBranches = (isMulti(t) ? t.multi_repo.repos : [t])
    .filter((r) => r.default_branch && r.repository_default && r.default_branch !== r.repository_default)
    .map((r) => (isMulti(t) ? r.alias + ' ' : '') + 'on ' + r.default_branch);
  if (t.assistant) block.appendChild(el('div', 'meta', 'Across your projects'));
  else if (t.project_lead) block.appendChild(el('div', 'meta', projectName(t) + ' on ' + t.machine));
  else (subLine || block).appendChild(el('div', 'meta', [
    // First, because a narrow header cuts the end of this line off.
    t.round && compact ? roundName(t.round) : t.round_number ? 'Round ' + t.round_number : '',
    ...(wide ? [where, ...onBranches] : [...onBranches, where]), lead ? 'lead' : '', PROVIDER_LABEL[t.provider] || t.cli, lead && lead.model, t.machine,
  ].filter(Boolean).join(' \u00b7 ')));
  if (isMulti(t)) {
    const chips = el('ul', 'mr-chips');
    chips.setAttribute('aria-label', 'Repositories');
    for (const repo of t.multi_repo.repos) {
      const primary = repo.alias === t.multi_repo.primary;
      const chip = el('li', 'badge' + (primary ? ' good' : ''), primary ? repo.alias + ' \u00b7 primary' : repo.alias);
      chip.title = repo.path;
      chips.appendChild(chip);
    }
    block.appendChild(chips);
  }
  const archiveStatus = archiveStatusNode(t); if (archiveStatus) block.appendChild(archiveStatus);
  headEl.appendChild(block);
  const barControls = el('div', 'head-phone-controls');
  if (!wide && !special(t)) barControls.appendChild(filesToggle);
  if (data.gallery) barControls.appendChild(galleryShortcut());
  if (t.project_lead && !t.project_lead_retired) barControls.appendChild(headControl(button('Memory', 'btn small memory-open', () => window.WCProjectMemory.open(id, projectName(t), t.machine)), 'memory-open'));
  if (t.project_lead_retired) {
    window.WCProjectMemory.close();
    block.appendChild(el('div', 'meta', 'Project removed · This conversation is retired'));
    const current = button('Open current conversation', 'btn small', async () => {
      try { const r = await fetch(API + '/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: t.machine_key || t.machine, path: t.project }) }); const out = await r.json(); if (!r.ok) throw new Error(out.detail || out.error || 'Unable to open conversation'); location.assign('/wheelchair/app/thread?id=' + encodeURIComponent(out.thread)); } catch (e) { errorEl.hidden = false; errorEl.textContent = e.message; }
    });
    barControls.appendChild(current);
  }
  headEl.appendChild(barControls);

  const searchIcon = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
  if (!wide && special(t)) {
    const direct = headControl(button('', 'btn small head-search-direct', openSearch), 'search-direct');
    direct.setAttribute('aria-label', 'Search this thread'); direct.title = 'Search this thread';
    direct.innerHTML = searchIcon;
    barControls.appendChild(direct);
  }
  const line = el('div', 'head-actions' + (archiveAsk ? ' asking' : '') + (menuOpen ? ' menu-open' : '')); let verifyGroup;
  line.id = 'head-menu'; line.tabIndex = -1; line.dataset.headFocus = 'head-menu';
  const turn = canSendNow() ? activeTurn() : null;
  if (turn) {
    const stopping = turn.stopping || stoppingTurn === turn.key;
    const label = stopping ? 'Stopping\u2026' : special(t) ? 'Stop' : 'Stop the lead';
    const stop = headControl(button(label, 'danger small', () => stopTurn(turn.key), stopping), 'stop-turn');
    stop.id = 'stop-turn';
    line.appendChild(stop);
    if (stopError?.key === turn.key) {
      const error = el('span', 'verify-error', stopError.text);
      error.setAttribute('role', 'alert');
      line.appendChild(error);
    }
  }
  if (!wide && !special(t)) {
    const action = headControl(button('Search this thread', 'small head-search-action', openSearch), 'search-action');
    action.insertAdjacentHTML('afterbegin', searchIcon);
    line.appendChild(action);
  }
  if (!t.archived && !special(t) && t.board?.groups?.length) {
    const group = el('div', 'thread-group-control');
    const label = el('label', '', 'Group'); label.htmlFor = 'thread-group';
    const select = el('select'); select.id = 'thread-group'; select.dataset.headFocus = 'thread-group';
    const option = (value, name) => { const o = el('option', '', name); o.value = value; select.appendChild(o); };
    if (t.board.group === null && !t.board.group_explicit) option('auto', 'Auto (ungrouped)');
    for (const g of t.board.groups) option(g.id, g.name);
    option('none', 'Ungrouped');
    select.value = t.board.group ?? (t.board.group_explicit ? 'none' : 'auto');
    select.disabled = groupSaving;
    select.addEventListener('blur', () => { if (!pointerDownInHead) setTimeout(flushHead, 0); });
    select.addEventListener('change', () => setGroup(select.value));
    group.append(label, select);
    if (groupError) { const error = el('span', 'group-error', groupError); error.setAttribute('role', 'alert'); group.appendChild(error); }
    line.appendChild(group);
  }
  const wideSep = wide ? ' menu-sep' : '';
  // A multi-repo thread has several pull requests: its done card lists them.
  if (t.pr_url && !special(t) && !isMulti(t)) {
    const pr = prLink(t.pr_url, 'btn small menu-link menu-sep'); pr.prepend(icon(ICON.pr, 13));
    headControl(pr, 'pr').addEventListener('click', closeMenuSoon);
    line.appendChild(pr);
  }
  if (lead && lead.transport !== 'native' && !t.archived && !special(t)) {
    const term = headControl(el('a', 'btn small menu-link' + wideSep, 'Open in terminal'), 'terminal');
    term.href = '/wheelchair/app/terminal?name=' + encodeURIComponent(lead.name) + (id ? '&thread=' + encodeURIComponent(id) : '');
    term.addEventListener('click', closeMenuSoon);
    line.appendChild(term);
  }
  if (!special(t)) {
    const group = el('div', 'verify-menu-group menu-sep'); verifyGroup = group;
    const label = el('label', 'menu-only', 'Verification'); label.htmlFor = 'verification';
    const select = verificationControl(t);
    group.append(label, select, el('div', 'menu-helper menu-only', select.title));
    const agents = headControl(el('a', 'btn small menu-link' + wideSep, 'Agents'), 'agents');
    agents.href = '/wheelchair/app/agents?lead=' + encodeURIComponent(id);
    agents.addEventListener('click', closeMenuSoon);
    line.append(group, agents);
    const wrap = el('div', 'export-action' + (exportAsk ? ' asking' : ''));
    if (exportAsk) {
      const done = () => { setExportAsk(false); setMenuOpen(false); sigs.head = null; if (groupFocused()) setHeadDirty(true); else renderHead(); };
      wrap.append(el('span', 'dim', 'Export and hand off? This thread stops taking work here.'),
        headControl(button('Confirm', 'primary small', async () => { try { await download(T + '/export', 'POST'); done(); await poll(); } catch (e) { done(); showError(e.message); errorEl.scrollIntoView({ block: 'nearest' }); } }), 'export-confirm'),
        headControl(button('Cancel', 'small', () => { setExportAsk(false); renderHead(); }), 'export-cancel'));
    } else {
      const exportButton = headControl(button('Export', 'small', () => { setExportAsk(true); renderHead(); }, isMulti(t) || !(t.export && t.export.ok) || t.archived || frozen()), 'export');
      const why = isMulti(t) ? EXPORT_MULTI : t.export && t.export.reason;
      if (isMulti(t)) exportButton.title = EXPORT_MULTI;
      else if (exportButton.disabled && why) exportButton.title = why;
      wrap.appendChild(exportButton);
      if (exportButton.disabled && why) wrap.appendChild(el('div', 'export-menu-reason menu-only', why));
    }
    line.appendChild(wrap);
    if (linearHandoffDismissed()) line.appendChild(linearHandoffMenuAction());
    line.appendChild(headControl(button('Report a problem', 'small', () => window.wcProblemReport.open({ thread: id, send: body => post(API + '/reports', body), opener: () => menuOpen ? headEl.querySelector('[data-head-focus=report]') : $('head-menu-toggle') })), 'report'));
  }
  const spoken = !t.archived && !t.project_lead_retired && window.WCVoice && window.WCVoice.makeSpokenSwitch();
  if (spoken) { spoken.classList.add('small', 'menu-sep'); line.appendChild(headControl(spoken, 'voice-spoken')); }
  const stubless = t.stub && !t.sessions.length;
  if (!t.archived && !special(t)) {
    if (archiveBusy()) {
      const busy = button('Archiving\u2026', 'danger small archive menu-sep', null, true);
      busy.title = archiveSending ? 'Archive request sent' : 'Archive confirmed; checking with the hub';
      line.appendChild(headControl(busy, 'archive'));
    } else if (!archiveAsk) {
      line.appendChild(headControl(button('Archive', 'danger small archive menu-sep', () => { setArchiveAsk(true); sigs.head = null; renderHead(); }), 'archive'));
    } else {
      line.appendChild(el('div', 'archive-title menu-only menu-sep', 'Archive thread?'));
      if (!stubless) line.appendChild(el('span', 'dim confirm-note archive', ARCHIVE_NOTE));
      const warnings = archiveWarningsNode(); if (warnings) line.appendChild(warnings);
      line.appendChild(headControl(button('Confirm archive', 'danger small archive archive-go', doArchive), 'archive-confirm'));
      line.appendChild(headControl(button('Cancel', 'small archive archive-no', () => { setArchiveAsk(false); sigs.head = null; renderHead(); }), 'archive-cancel'));
    }
  }
  if (verifyError && !special(t)) {
    const err = el('span', 'verify-error', verifyError);
    err.setAttribute('role', 'alert');
    verifyGroup.appendChild(err);
  }
  if (line.querySelector('a, button, select')) barControls.appendChild(menuToggle(t));
  headEl.appendChild(line);
  if (t.project_lead) {
    renderFollowControls(followFocus);
    headEl.appendChild(followWrap);
    schedules.setThread(id);
    headEl.appendChild(scheduleWrap);
    if (scheduleFocus && scheduleFocus.isConnected) scheduleFocus.focus();
    if (followFocus) restoreFollowFocus(followFocus);
    if (followsLoadedThread !== id) { setFollowsLoadedThread(id); loadFollows(); }
  }
  if (asideChip) headEl.appendChild(asideChip);
  // Back to the same control; in the open menu, a replaced one (Export to Confirm) leaves focus on the menu.
  if (focusKey && !focusHead(focusKey) && menuOpen) { if (!focusHead('head-menu')) focusHead('menu-toggle'); } if (menuOpen && menuScrollTop) line.scrollTop = menuScrollTop;
  if (archiveFocusHead) { if (archiveAsk) focusHead('archive-confirm'); setArchiveFocusHead(false); }
  const reason = $('export-reason');
  reason.textContent = isMulti(t) ? EXPORT_MULTI : t.export && t.export.reason || '';
  reason.hidden = !!(special(t) || t.archived || frozen() || (!isMulti(t) && (!t.export || t.export.ok || !t.export.reason)));
}

async function download(url, method) {
  const res = await fetch(url, { method: method || 'GET' });
  if (!res.ok) { const out = await res.json().catch(() => ({})); throw new Error(out.detail || out.error || 'http ' + res.status); }
  const disposition = res.headers.get('content-disposition') || '';
  if (!disposition && method === 'POST' && (await res.clone().json().catch(() => null))?.archived === true) return;
  const match = disposition.match(/filename="([^"\r\n]+)"/i);
  const urlObject = URL.createObjectURL(await res.blob());
  const a = el('a'); a.href = urlObject; a.download = match ? match[1] : 'handoff.json'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(urlObject), 1000);
}
async function handoffAction(action) {
  try {
    const result = await post(T + '/' + action);
    if (action === 'cancel-handoff' && result.outcome === 'cancelled' && thread().handoff_op && thread().handoff_op.kind === 'create') { location.href = '/wheelchair/app/threads'; return; }
    handoffKey = null; await poll();
  } catch (e) { showError(e.message); }
}
export function renderHandoff() {
  const t = thread(); const banner = $('handoff'); const retry = $('handoff-retry');
  let warning = $('gallery-warning');
  if (!warning) { warning = el('section', 'card amber'); warning.id = 'gallery-warning'; banner.after(warning); }
  warning.hidden = !data.gallery_warning;
  warning.textContent = data.gallery_warning?.text || '';
  const linearFrozen = renderLinearHandoff();
  banner.hidden = linearHandoffFrozen(t) || !t.handed_off || !handoffState || handoffState.state === 'undo-unfinished' || !!t.handoff_op;
  banner.textContent = '';
  if (!banner.hidden) {
    const state = handoffState.state;
    const date = (value) => value ? new Date(value).toLocaleString() : '';
    const message = state === 'moved' ? 'Picked up elsewhere on ' + date(handoffState.picked_up_at) + '. Import a newer file to continue here.' : state === 'own-cancelled' ? 'An earlier cancelled import or undo is still being taken back; try again in a few minutes' : 'Handed off ' + date(handoffState.at) + '. Import a newer file to continue here, or undo.';
    banner.appendChild(el('p', '', message));
    if (state !== 'moved') banner.appendChild(button('Undo hand-off', 'small', () => handoffAction('undo-handoff')));
    banner.appendChild(button('Download the file again', 'small', async () => { try { await download(T + '/handoff-file'); } catch (e) { showError(e.message); } }));
  }
  retry.hidden = !t.handoff_op; retry.textContent = '';
  if (!retry.hidden) {
    const op = t.handoff_op;
    retry.appendChild(el('p', '', op.kind === 'undo' ? "The undo didn't finish." : "The import didn't finish."));
    if (op.last_error) retry.appendChild(el('p', '', op.last_error));
    retry.appendChild(button('Retry', 'primary small', () => handoffAction('retry-handoff')));
    if (op.can_cancel) retry.appendChild(button('Cancel', 'small', () => { if (window.confirm('Cancel this handoff?')) handoffAction('cancel-handoff'); }));
    if (t.handed_off) retry.appendChild(button('Download the file again', 'small', async () => { try { await download(T + '/handoff-file'); } catch (e) { showError(e.message); } }));
  }
  composerEl.hidden = !!t.handoff_op || linearFrozen;
  const before = $('before-handoff'); before.hidden = !t.imported;
  const history = $('handoff-history'); history.textContent = '';
  if (t.imported) for (const entry of t.imported.history || []) history.appendChild(el('p', '', [entry.at, entry.who === 'user' ? 'You' : entry.who, entry.text].filter(Boolean).join(' · ')));
}

export function headSignature() {
  const t = thread();
  return JSON.stringify([t.status, linearHandoffLabel(), linearHandoffDismissed(), t.round, t.round_number, t.package, t.assistant, t.project_lead, t.project_lead_retired, t.archived_by, t.title, t.lead_name, t.stub, t.archived, t.archive_status, t.archive_warnings, archiveBusy(), t.worktree, t.branch, t.slug, slug(), archiveAsk, exportAsk, t.export, t.handed_off, t.handoff_op, t.pr_url, t.cli, t.machine, t.sessions.map((x) => [x.name, x.live, x.transport, x.model, x.role, x.created_at]), t.verification, t.project_verification, t.effective_verification, t.verification_locked, verifySaving, verifyError, t.board, groupSaving, groupError, t.multi_repo && [t.multi_repo.name, t.multi_repo.primary, t.multi_repo.repos.map((r) => r.alias)], canSendNow() && activeTurn(), stoppingTurn, stopError, packageSummariesLoaded, Boolean(data.gallery), (t.multi_repo ? t.multi_repo.repos : [t]).map((r) => [r.default_branch, r.repository_default])]);
}
