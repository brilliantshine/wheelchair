// Linear sender status, exact-file review, and user actions.
import { $, API, T, id, el, button, post, safeUrl, icon, ICON } from './page.js';
import { thread, projectName, titleOf } from './thread-data.js';

const endpoint = API + '/linear-board/handoff';
const card = $('linear-handoff');
const dialog = $('linear-handoff-review');
const footer = $('linear-handoff-footer');
const divider = $('linear-handoff-divider');
const statusLabels = { ready: 'Ready to share', publishing: 'Sharing', shared: 'Shared', picked_up: 'Picked up', cancelled: 'Handoff unavailable' };
const accessNote = 'Anyone who already has the file link may still be able to access the uploaded copy.';
let view;
let activeAction;
let request;
let nextRead = 0;
let redraw;
let refreshThread;
let notice = '';
let previewFailed = false;
let painted;
let review;

export function linearHandoffLabel() { return statusLabels[view?.state] || ''; }
export function linearHandoffDismissed() { return view?.state === 'dismissed'; }
export function linearHandoffFrozen(t) { return t.handed_off?.kind === 'linear'; }
export function reopenLinearHandoff() { void act('reopen'); }

function sameDestination(a, b) {
  const fields = v => [v?.issue?.identifier, v?.issue?.title, v?.issue?.url, v?.workspace?.name, v?.assignee?.name];
  return JSON.stringify(fields(a)) === JSON.stringify(fields(b));
}

export async function refreshLinearHandoff(onChange, onWrite) {
  redraw = onChange;
  refreshThread = onWrite;
  if (document.hidden || activeAction || request || Date.now() < nextRead) return;
  const read = new AbortController();
  request = read;
  const timeout = setTimeout(() => read.abort(), 5000);
  try {
    const res = await fetch(endpoint + '?thread=' + encodeURIComponent(id), { signal: read.signal, cache: 'no-store' });
    const next = res.ok ? await res.json() : null;
    if (request !== read || read.signal.aborted || !next || JSON.stringify(next) === JSON.stringify(view)) return;
    if (review && (next.state !== 'ready' || (!sameDestination(view, next) && !sameDestination(review, next)))) {
      closeReview();
      notice = 'The handoff changed. Review a fresh file before sharing.';
    }
    view = next;
    redraw();
  } catch {
    // Keep the last authoritative state on a failed read. The next visible poll can reconcile it.
  } finally {
    clearTimeout(timeout);
    if (request === read) { request = null; nextRead = Date.now() + 5000; }
  }
}

async function act(action, previewId) {
  if (activeAction) return;
  request?.abort();
  request = null;
  activeAction = action;
  notice = '';
  previewFailed = false;
  for (const control of dialog.querySelectorAll('button')) control.setAttribute('aria-disabled', 'true');
  redraw();
  try {
    const out = await post(endpoint, { thread: id, action, ...(action === 'approve' && { preview_id: previewId }) });
    if (action === 'preview') {
      if (!out.preview_id || !out.export || !Array.isArray(out.history)) throw new Error('The review file is unavailable.');
      const { issue, workspace, assignee, filename } = out;
      if (![issue?.identifier, issue?.title, workspace?.name, assignee?.name, filename].every(value => typeof value === 'string' && value.trim()) ||
          safeUrl(issue?.url) === '#') {
        throw new Error('The review is missing its destination or filename. Retry the review to confirm what will be shared.');
      }
      openReview(out);
    } else {
      view = out;
      void refreshThread();
    }
  } catch (error) {
    previewFailed = action === 'preview';
    notice = error.message;
  } finally {
    if (action === 'approve') closeReview();
    for (const control of dialog.querySelectorAll('button')) control.removeAttribute('aria-disabled');
    activeAction = null;
    nextRead = 0;
    redraw();
  }
}

function actionButton(label, action, cls = '', disabled = false) {
  const b = button(label, 'lh-button ' + cls, () => {
    if (!activeAction) void act(action);
  }, disabled);
  b.dataset.lhFocus = action;
  if (activeAction) b.setAttribute('aria-disabled', 'true');
  return b;
}

function issueLink(issue, label, cls) {
  const href = safeUrl(issue?.url);
  if (href === '#') return el('span', cls, label);
  const link = el('a', cls, label);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

function group(cls, ...children) {
  const node = el('div', cls);
  node.append(...children);
  return node;
}

function heading(text) {
  const title = el('h2', '', text);
  title.tabIndex = -1;
  return title;
}

function localDate(value, date = false) {
  if (!Number.isFinite(Date.parse(value))) return '';
  return new Intl.DateTimeFormat(undefined, { ...(date && { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' }).format(new Date(value));
}

function rows(entries) {
  const details = el('dl', 'lh-details');
  for (const [name, value, mono] of entries) {
    if (!value) continue;
    const detail = el('dd', mono ? 'lh-mono' : '');
    detail.append(value);
    details.append(group('lh-detail', el('dt', '', name), detail));
  }
  return details;
}

function branchAt(branch, head) { return [branch, head?.slice(0, 7)].filter(Boolean).join(' @ '); }

function renderOffer(target, { issue, assignee, reason, state }) {
  const busy = state === 'busy';
  const name = assignee?.name || 'the new assignee';
  const label = group('lh-eyebrow-group', el('span', 'lh-eyebrow', 'Handoff offer'));
  if (busy) label.append(el('span', 'lh-pending', 'Pending'));
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const owner = group('lh-owner', el('span', 'lh-avatar lh-me', 'ME'), el('span', '', 'You'),
    el('span', 'dim', '→'), el('span', 'lh-avatar', initials), el('strong', '', name), el('span', 'lh-owner-source', 'via Linear'));
  for (const n of owner.querySelectorAll('.lh-avatar, .dim')) n.setAttribute('aria-hidden', 'true');
  target.append(group('lh-top', label, issueLink(issue, issue?.identifier, 'lh-issue')), heading('Share this thread with ' + name + '?'), owner);
  if (busy) {
    const wait = group('lh-wait', el('span', 'lh-dot'), group('', el('strong', '', 'Pending — '), document.createTextNode(reason || 'Waiting for the thread to be ready.')));
    wait.setAttribute('role', 'status');
    target.append(wait);
  }
  const reviewLabel = activeAction === 'preview' ? 'Preparing review…' : previewFailed ? 'Retry review' : 'Review & share…';
  target.append(group('lh-actions', actionButton(reviewLabel, 'preview', 'lh-primary', busy),
    actionButton('Not now', 'dismiss', 'lh-ghost')),
  group('lh-note', 'Offered when ' + (issue?.identifier || 'the issue') + ' is reassigned in Linear or Wheelchair. You’ll review the exact file and approve before upload. ', actionButton('Take it back', 'take_back', 'lh-text-button')));
}

function step(text, done) { return group('lh-step' + (done ? ' done' : ''), el('span', 'lh-dot'), el('span', '', text)); }

function renderPublished(target, { issue, workspace, assignee, shared_at, picked_up_at, can_undo, state, filename }) {
  const pickedUp = state === 'picked_up';
  const name = assignee?.name || 'The assignee';
  const issueId = issue?.identifier || 'the issue';
  const workspaceName = workspace?.name || 'the workspace';
  const t = thread();
  const branch = branchAt(t.branch, t.handed_off?.head);
  const status = group('lh-status', pickedUp ? icon(ICON.check, 12) : el('span', 'lh-dot'),
    el('span', '', pickedUp ? 'Picked up elsewhere' : 'Attached · Waiting for pickup'));
  status.setAttribute('role', 'status');
  const attached = ['Attached', localDate(shared_at)].filter(Boolean).join(' ');
  const picked = ['Picked up', pickedUp && localDate(picked_up_at)].filter(Boolean).join(' ');
  const summary = el('p');
  if (pickedUp) summary.append('Work on ', el('strong', '', issueId), ' continued in another Wheelchair instance. This thread is now a read-only record.');
  else summary.append('Shared with ', el('strong', '', name), ' in ' + workspaceName + '. Wheelchair is waiting for pickup.');
  const details = pickedUp ? [['Picked up by', name], ['Picked up at', localDate(picked_up_at, true)], ['Linked issue', issueId + ' · ' + workspaceName]] :
    [['File', filename, true], ['Branch', branch, true], ['Access', workspaceName + ' link · includes chat']];
  const actions = group('lh-actions');
  if (!pickedUp && can_undo && !t.handoff_op) actions.append(actionButton('Undo hand-off', 'undo', 'lh-outline'));
  actions.append(issueLink(issue, pickedUp ? 'Open ' + issueId + ' in Linear' : 'View in Linear', 'lh-button' + (pickedUp ? ' lh-outline' : '')));
  if (t.handed_off) {
    actions.append(downloadLink(pickedUp ? 'Download copy' : 'Download file', filename));
  }
  const note = group('lh-return');
  if (pickedUp) {
    note.append(group('', el('strong', '', 'If ' + issueId + ' returns later: '),
      'undo is no longer available here. Pick up the newer transfer from your ', el('strong', '', projectName(t)), ' board to continue.'));
  } else if (can_undo) {
    note.append(group('', el('strong', '', 'If ' + issueId + ' comes back to you before pickup: '), 'use Undo hand-off to stop a new pickup and continue here.'));
  }
  note.append(el('span', 'lh-access', accessNote));
  target.append(group('lh-top', status, issueLink(issue, issueId, 'lh-issue')),
    heading(pickedUp ? name + ' picked up this handoff' : 'Handoff file attached to ' + issueId), summary,
    group('lh-timeline', step(attached, true), el('span', 'lh-step-line'), step(picked, pickedUp)), rows(details), actions, note);
}

function renderUnsettled(target, { state, reason, retry, can_undo, issue }) {
  const cancelled = state === 'cancelled';
  target.append(group('lh-top', el('span', 'lh-eyebrow', statusLabels[state]), issueLink(issue, issue?.identifier, 'lh-issue')),
    heading(cancelled ? 'This handoff is unavailable' : 'Sharing the handoff file'),
    el('p', '', reason || (cancelled ? 'This transfer is closed to new pickups.' : 'Wheelchair is checking whether the attachment was published.')));
  const actions = group('lh-actions');
  if (retry) actions.append(actionButton('Retry sharing', 'retry'));
  if (can_undo && !thread().handoff_op) actions.append(actionButton('Undo hand-off', 'undo'));
  target.append(actions, el('p', 'lh-access', accessNote));
}

function downloadLink(label, filename = '') {
  const link = el('a', 'lh-button', label);
  link.href = T + '/handoff-file';
  link.download = filename;
  return link;
}

function renderReceiptPending(target, operation) {
  const text = el('p', '', 'Wheelchair will check Linear for the pickup receipt while this thread is open.');
  text.setAttribute('role', 'status');
  target.append(heading('Pickup confirmation pending'), text);
  if (!operation) target.append(group('lh-actions', downloadLink('Download copy')));
}

export function renderLinearHandoff() {
  const t = thread();
  const { handed_off, handoff_op, branch } = t;
  const linear = linearHandoffFrozen(t);
  const state = handed_off && !linear ? undefined : view?.state;
  const signature = JSON.stringify([view, notice, handed_off, handoff_op, branch, activeAction, previewFailed]);
  if (signature === painted) return !footer.hidden;
  painted = signature;
  const focus = card.contains(document.activeElement) && document.activeElement;
  const key = focus?.dataset?.lhFocus;
  card.replaceChildren();
  const offer = !handed_off && !handoff_op && (state === 'busy' || state === 'ready');
  const published = state === 'shared' || state === 'picked_up';
  const unsettled = state === 'publishing' || state === 'cancelled';
  const frozen = published || linear;
  const pending = linear && !published && !unsettled;
  card.hidden = !(offer || published || unsettled || pending || notice);
  const target = el('article', 'lh-card' + (offer ? ' lh-offer' : ''));
  target.dataset.state = pending ? 'receipt-pending' : state || 'none';
  if (offer) renderOffer(target, view);
  else if (published) renderPublished(target, view);
  else if (unsettled) renderUnsettled(target, view);
  else if (pending) renderReceiptPending(target, handoff_op);
  if (notice) {
    const error = el('p', 'lh-error', notice); error.setAttribute('role', 'alert');
    target.append(error);
  }
  card.append(target);
  if (focus && !dialog.open) {
    const next = (key && card.querySelector('[data-lh-focus="' + key + '"]:not(:disabled)')) || card.querySelector('h2');
    (card.hidden ? $('head-menu-toggle') : next || card).focus({ preventScroll: true });
  }
  divider.hidden = !published || !view.shared_at;
  divider.textContent = published && view.shared_at ? (state === 'picked_up' ? 'Handed off' : 'Paused here') + ' · ' + localDate(view.shared_at, true) : '';
  footer.hidden = !frozen;
  footer.textContent = state === 'picked_up' ? 'Read-only · Pick up a newer transfer from your board to continue here.' :
    state === 'shared' ? 'This thread is paused while waiting for ' + (view.assignee?.name || 'the assignee') + ' to pick up the handoff.' :
      pending ? 'This thread is paused while Wheelchair checks for pickup.' : 'This thread is paused while Wheelchair settles the handoff.';
  return frozen;
}

function closeReview() {
  if (!dialog.open) return;
  review = null;
  dialog.close();
  dialog.replaceChildren();
  (card.querySelector('[data-lh-focus="preview"]:not(:disabled)') || $('head-menu-toggle'))?.focus({ preventScroll: true });
}

dialog.addEventListener('cancel', event => {
  event.preventDefault();
  if (!activeAction) closeReview();
});

function downloadPreview(name, snapshot) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot)], { type: 'application/json' }));
  const a = el('a'); a.href = url; a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function excerpt(history, snapshot) {
  const box = group('lh-excerpt', group('lh-excerpt-head', el('span', '', 'Chat excerpt being shared'),
    el('span', '', Math.min(3, history.length) + ' of ' + history.length)));
  const entries = history.map(({ who, at, text }) => group('lh-entry' + (who === 'user' ? ' user' : ''),
    group('lh-entry-meta', el('strong', '', who === 'user' ? 'You' : who === 'lead' ? 'Lead' : 'Wheelchair'),
      el('span', '', localDate(at, true))), el('div', 'lh-entry-text', text)));
  box.append(...entries.slice(0, 3));
  if (!entries.length) box.append(el('span', 'dim', 'This file has no chat history.'));
  const mockups = snapshot.gallery?.members.length ?? 0;
  const lessons = snapshot.lessons?.length ?? 0;
  const included = [];
  if (mockups) included.push(mockups + (mockups === 1 ? ' mockup' : ' mockups'));
  if (lessons) included.push(lessons + (lessons === 1 ? ' thread lesson' : ' thread lessons'));
  if (included.length) box.append(el('div', 'lh-included dim', 'Plus ' + included.join(' & ')));
  if (entries.length > 3) {
    const all = el('details', 'lh-read-all');
    all.append(el('summary', '', 'Read all ' + entries.length + ' entries'), ...entries.slice(3));
    box.append(all);
  }
  return box;
}

function reviewFile(preview) {
  const { export: snapshot, filename } = preview;
  const full = el('pre', 'lh-full-json', JSON.stringify(snapshot, null, 2));
  full.hidden = true; full.tabIndex = 0; full.setAttribute('aria-label', 'Complete handoff JSON');
  const inspect = button('Inspect full file', 'lh-button lh-outline', () => {
    if (activeAction) return;
    full.hidden = !full.hidden;
    inspect.setAttribute('aria-expanded', String(!full.hidden));
    if (!full.hidden) full.focus();
  });
  inspect.setAttribute('aria-expanded', 'false');
  const history = preview.history;
  const size = preview.bytes < 1024 ? preview.bytes + ' B' : Math.round(preview.bytes / 1024) + ' KB';
  const box = group('lh-section', group('lh-file-head', group('', el('strong', 'lh-mono', filename),
    el('div', 'dim', size + ' · ' + history.length + (history.length === 1 ? ' message' : ' messages'))), inspect),
  group('lh-summary', el('span', '', '✓ Chat history (tokens redacted)'), el('span', '', '✓ Stage: ' + snapshot.stage),
    el('span', 'dim', '− Credentials & transcripts')), full, excerpt(history, snapshot));
  return box;
}

function openReview(preview) {
  review = preview;
  const { export: snapshot, issue, workspace, assignee, filename } = preview;
  const key = issue.identifier;
  const workspaceName = workspace.name;
  const title = heading('Attach handoff to ' + key); title.id = 'linear-handoff-review-title';
  const cancel = () => { if (!activeAction) closeReview(); };
  const close = button('×', 'lh-button lh-close', cancel); close.setAttribute('aria-label', 'Close review');
  const header = group('lh-sheet-head', group('', el('div', 'lh-eyebrow', 'Review before uploading'), title), close);
  const details = rows([['Workspace', workspaceName], ['Linear issue', issueLink(issue, key + ' · ' + issue.title)],
    ['Assignee', assignee.name], ['Git branch', branchAt(snapshot.branch, snapshot.head), true]]);
  const warning = group('lh-warning', el('span', 'lh-warning-icon', '!'),
    group('', el('strong', '', 'Includes chat history · Workspace-wide link'),
      'Anyone who can view ', el('b', '', key), ', and any member of ', el('b', '', workspaceName),
      ' who gets the file link, can download and read this handoff file.'));
  const body = group('lh-sheet-body', group('lh-section', el('div', 'lh-section-label', 'Destination'), details), warning, reviewFile(preview),
    group('lh-note', el('strong', '', 'If anything changes: '),
      'a reassignment or a change to the export requires a fresh review before upload.'));
  const approve = button('Approve & attach to ' + key, 'lh-button lh-primary', () => void act('approve', preview.preview_id));
  const download = button('Download JSON', 'lh-button', () => { if (!activeAction) downloadPreview(filename, snapshot); });
  const foot = group('lh-sheet-foot', approve, group('lh-actions', download, button('Cancel', 'lh-button', cancel)));
  const context = group('lh-sheet-context', el('strong', '', titleOf(thread())), el('span', 'badge good', 'Ready to share'));
  dialog.replaceChildren(context, header, body, foot);
  dialog.showModal();
  title.focus();
}
