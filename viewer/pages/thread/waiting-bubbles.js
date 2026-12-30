// Messages not yet delivered, the delivery note, Retry and Resume chat
import { T, chatEl, queuedNote, el, button, post } from './page.js';
import { data, thread, waitingEntries, liveLead, leadSession, followUpdateOf, agentName } from './thread-data.js';
import { showError, chatPlace, restorePlace, markVisibleNotices, syncJump } from './layout.js';
import { pending, takingBack, sendingNow, pendingText, findWaitingIndex, sendNow, takeBack } from './messages.js';
import { SAFE_STORED, archiveFileState, AVAILABLE_NOTE } from './files.js';
import { poll } from './refresh.js';

// Build pending/queued bubble entries for both full renderChat() and targeted 304 refreshes.
export function buildPendingEntries(uniq) {
  if (!uniq) {
    const used = new Map();
    uniq = (base) => { const n = (used.get(base) || 0) + 1; used.set(base, n); return base + '#' + n; };
  }
  const entries = [];
  // Pair each pending bubble with the user's message still in the lead's queue, so it can be
  // sent now. One queued before this page loaded has no pending bubble and gets its own.
  const lead = leadSession();
  const waiting = waitingEntries(true);
  // Pending ones already delivered (not queued) come first; the queue then shows in its own
  // order, whichever tab each message was sent from. Card queue entries derive directly from
  // the server queue and never enter the local user-send reconciliation path.
  const left = waiting.filter((q) => q.source === 'user');
  const delivered = pending.filter((p) => {
    if (p.sent) return true;
    const at = findWaitingIndex(p, left);
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
  const shown = [...delivered.map((p) => ({ text: p.text, queued: null, sent: p.sent, attachments: p.attachments })), ...waiting.map((q) => ({ text: typeof q.original_text === 'string' ? q.original_text : q.text, queued: q }))];
  entries.push(...archivedQueueEntries(uniq));
  const followUpdate = followUpdateOf();
  const retired = thread().project_lead_retired === true;
  const canSendNow = !retired && !thread().restart_pending && !thread().restart_send_now_blocked && !followUpdate?.blocks_send_now && lead && lead.live && lead.ready && !lead.native_limit && !lead.native_turn?.stopping && !lead.permission_open && !lead.needs_open
    && !['typing_paused', 'typing_draft'].includes(lead.delivery?.state)
    && !(lead.limited_until && Date.parse(lead.limited_until) > Date.now()) && !thread().archived;
  for (const p of shown) {
    const structuredBy = p.queued && typeof p.queued.by === 'string' && p.queued.by ? p.queued.by : null;
    const shownText = structuredBy || Array.isArray(p.queued?.attachments) || Array.isArray(p.attachments) ? { text: p.text, by: structuredBy, card: false } : pendingText(p.text, Boolean(thread().project_lead && (!p.queued || p.queued.source === 'user')));
    const parts = Array.isArray(p.queued?.attachments) || Array.isArray(p.attachments) || thread().project_lead || shownText.by === 'project-lead'
      ? { text: shownText.text, files: p.queued?.attachments || p.attachments || [] } : splitAttached(shownText.text);
    const pkey = uniq('pending:' + (structuredBy ? structuredBy + ':' : '') + p.text);
    const at = p.queued && p.queued.at;
    const key = p.queued && (p.queued.id || at);
    const isCardQueue = Boolean(p.queued && p.queued.source === 'card');
    const transferred = Boolean(p.queued?.terminal_transferred);
    const sending = !transferred && p.queued?.native_sending;
    const canTakeBack = Boolean(p.queued && !retired && !transferred && !isCardQueue && !thread().archived && !structuredBy && p.queued.source === 'user' && (thread().project_lead || Array.isArray(p.queued.attachments) || !/^\[wc:(?:assistant|project-lead)\](?:\s|$)/.test(String(p.queued.text || ''))));
    entries.push({ key: pkey, sig: JSON.stringify([p.sent, Boolean(p.queued), p.queued && p.queued.source, structuredBy, retired, transferred, sending, at, canSendNow, at && sendingNow[at], Boolean(key && takingBack[key]), Boolean(p.queued && p.queued.submit_id), Boolean(p.queued && p.queued.fromLiveLead), canTakeBack]), make: () => {
      const b = el('div', 'bubble human pending' + (shownText.card ? ' card' : ''), parts.text);
      const agent = agentName(shownText.by);
      if (agent) b.prepend(el('span', 'by-assistant', 'From your ' + agent));
      if (retired && !p.sent) b.appendChild(el('span', 'tag', 'Delivery unknown'));
      else if (!transferred) b.appendChild(el('span', 'tag', sending ? 'sending' : p.sent ? 'sent' : 'queued'));
      const actions = el('div', 'bubble-actions');
      const busy = Boolean(sendingNow[at] || takingBack[key]);
      if (p.queued && !sending && !transferred && !isCardQueue && p.queued.fromLiveLead && canSendNow) actions.appendChild(button(sendingNow[at] ? 'Sending…' : 'Send now', 'send-now', () => sendNow(at), busy));
      if (canTakeBack && !p.queued.submit_id) actions.appendChild(button(takingBack[key] ? 'Taking back…' : 'Take back', 'take-back', () => takeBack(p.queued), busy));
      if (actions.childNodes.length) b.appendChild(actions);
      if (!retired && !sending && (transferred || (canTakeBack && p.queued.submit_id))) b.appendChild(el('span', 'tag', 'may already be sent'));
      return b;
    } });
    if (parts.files.length) entries.push({ key: pkey + ':files', sig: JSON.stringify([parts.files, thread().archived, thread().kept_files, thread().archive_available_files]), make: () => attachedRow(parts.files, true) });
  }
  return entries;
}

// Messages that were still waiting when the thread was archived: read-only, with no way to send or take back.
// "unsent" never left the queue; "uncertain" may already have reached the lead.
function archivedQueueEntries(uniq) {
  const t = thread();
  const retired = t.project_lead_retired === true;
  const stored = retired ? t.retired_cancelled : t.archived ? t.archived_queue : null;
  const items = Array.isArray(stored) ? stored : [];
  const kept = [t.kept_files, t.archive_available_files];
  const out = [];
  for (const item of items) {
    if (!item || typeof item.text !== 'string') continue;
    const structured = Array.isArray(item.attachments);
    const shownText = structured ? { text: item.text, by: item.by } : pendingText(item.text);
    const parts = structured ? { text: item.text, files: item.attachments } : splitAttached(shownText.text);
    const files = [...parts.files];
    for (const f of Array.isArray(item.files) ? item.files : []) {
      const ref = typeof f === 'string' ? f : f && (f.file || f.path || f.name);
      if (typeof ref === 'string' && ref && !files.includes(ref)) files.push(ref);
    }
    const uncertain = item.state === 'uncertain';
    const pkey = uniq('pending:archived:' + (item.at || '') + ':' + item.text);
    out.push({ key: pkey, sig: JSON.stringify([item, kept, retired]), make: () => {
      const b = el('div', 'bubble human pending archived-queue' + (shownText.card ? ' card' : ''), parts.text);
      const agent = agentName(shownText.by);
      if (agent) b.prepend(el('span', 'by-assistant', 'From your ' + agent));
      b.appendChild(el('span', 'tag', retired ? 'Cancelled when the project was removed' : uncertain ? 'may have been sent' : 'not sent'));
      b.dataset.archiveState = uncertain ? 'uncertain' : 'unsent';
      return b;
    } });
    if (files.length) out.push({ key: pkey + ':files', sig: JSON.stringify([files, kept]), make: () => attachedRow(files, true) });
  }
  return out;
}

export function refreshPendingBubbles() {
  if (!data) return;
  const place = chatPlace();
  const nearBottom = place.near;
  const entries = buildPendingEntries();
  const want = new Map(entries.map((e) => [e.key, e]));
  const kept = new Map();
  let changed = false;
  let focusedKey = null;
  let focusedClass = null;
  for (const node of [...chatEl.children]) {
    const k = node.dataset.key || '';
    if (!k.startsWith('pending:')) continue;
    const e = want.get(k);
    if (e && node._sig === e.sig && !kept.has(k)) {
      kept.set(k, node);
    } else {
      if (e && node.contains(document.activeElement)) {
        focusedKey = k;
        focusedClass = document.activeElement.className;
      }
      node.remove();
      changed = true;
    }
  }
  let prev = null;
  for (const node of chatEl.children) {
    if (!(node.dataset.key || '').startsWith('pending:')) prev = node;
  }
  for (const e of entries) {
    let node = kept.get(e.key);
    if (!node) {
      node = e.make();
      node.dataset.key = e.key;
      node._sig = e.sig;
      changed = true;
      chatEl.insertBefore(node, prev ? prev.nextSibling : chatEl.firstChild);
      if (focusedKey === e.key && focusedClass) {
        const btn = [...node.querySelectorAll('button')].find((b) => b.className === focusedClass && !b.disabled);
        if (btn) btn.focus();
      }
    } else if (node !== (prev ? prev.nextSibling : chatEl.firstChild)) {
      chatEl.insertBefore(node, prev ? prev.nextSibling : chatEl.firstChild);
    }
    prev = node;
  }
  if (changed) {
    if (nearBottom) window.scrollTo(0, document.body.scrollHeight);
    else restorePlace(place);
    markVisibleNotices();
    syncJump();
  }
  syncQueuedNote();
}

export const splitAttached = window.WCAttachmentBody.splitAttached;
// Images as previews, anything else as a chip; each opens the upload. An archived thread's
// uploads are gone, so nothing is fetched and each shows only its name.
export function attachedRow(paths, pending) {
  const row = el('div', 'sent-attachments' + (pending ? ' pending' : ''));
  for (const full of paths) {
    const file = typeof full === 'string' ? full.split('/').pop() : full.file;
    if (typeof file !== 'string') continue;
    const name = typeof full === 'object' && typeof full.name === 'string' ? full.name : file.replace(/^[0-9]+-/, '');
    const state = archiveFileState(file);
    const servable = SAFE_STORED.test(file) && Boolean(state);
    const url = T + '/files/' + encodeURIComponent(file);
    if (servable && /\.(png|jpe?g|gif|webp)$/i.test(file)) {
      const a = window.WCImagePopup.attach(el('a', 'sent-image'), { src: url, title: name, name }); a.href = url; a.title = state === 'available' ? name + ' \u00b7 ' + AVAILABLE_NOTE : name;
      a.dataset.fileState = state;
      const img = el('img'); img.src = url; img.alt = name; img.loading = 'lazy'; a.appendChild(img); row.appendChild(a);
    } else {
      const chip = el(servable ? 'a' : 'span', 'sent-file', name);
      chip.dataset.fileState = servable ? state : 'removed';
      if (servable) { chip.href = url; chip.target = '_blank'; chip.rel = 'noopener'; chip.setAttribute('download', name); if (state === 'available') chip.title = AVAILABLE_NOTE; }
      row.appendChild(chip);
    }
  }
  return row;
}

export function syncQueuedNote() {
  if (!data) return;
  const t = thread();
  // The native message bubble already shows queued/sending. Keep actionable
  // delivery warnings and follow updates without adding a row for each send.
  const lead = leadSession();
  const quiet = lead?.transport === 'native' && !lead.delivery?.retry_token && !t.restart_pending
    && lead.live && !lead.native_limit && (!lead.delivery || lead.delivery.state === 'working');
  const queuedTotal = quiet ? 0 : Math.max(data.queued, pending.filter((p) => !p.sent).length);
  const followUpdate = followUpdateOf();
  const hasFollowStatus = Boolean(!t.archived && followUpdate && (followUpdate.text || followUpdate.resume_chat));
  queuedNote.hidden = (queuedTotal === 0 && !hasFollowStatus) || Boolean(t.archived);
  renderDeliveryNote(t, queuedTotal, followUpdate);
}

let deliveryRetrying = false, resumingChat = false, queuedNoteSig = '';
async function retryDelivery(token) {
  if (deliveryRetrying) return;
  deliveryRetrying = true; syncQueuedNote();
  try { await post(T + '/retry-delivery', { retry_token: token }); showError(''); }
  catch (e) { showError('Could not retry delivery: ' + e.message); }
  finally { await poll(true); deliveryRetrying = false; syncQueuedNote(); }
}
async function resumeChat() {
  if (resumingChat) return;
  resumingChat = true; syncQueuedNote();
  try { await post(T + '/project-lead-resume-chat', {}); showError(''); }
  catch (e) { showError('Could not resume chat: ' + e.message); }
  finally { await poll(true); resumingChat = false; syncQueuedNote(); }
}
function renderDeliveryNote(t, queuedTotal, followUpdate) {
  const delivery = leadSession()?.delivery;
  const status = { starting: 'lead starting', working: 'lead working', typing_paused: 'paused while Typing is on', typing_draft: 'waiting for the terminal draft to be cleared' }[delivery?.state];
  const message = queuedTotal > 0 ? queuedTotal + (delivery?.state === 'delayed' ? ' queued' : status ? ' queued: ' + status : t.restart_pending ? ' queued: waiting for the restarted lead' : t.first_start_waiting || t.restart_start_wait || leadSession()?.waiting_kind === 'start_problem' || (t.project_lead && !liveLead()) ? ' queued: waiting for the lead to start' : ' queued: waiting for the lead to finish its turn') : '';
  const token = queuedTotal > 0 && (status || delivery?.state === 'delayed') && !['typing_paused', 'typing_draft'].includes(delivery?.state) && delivery?.retry_token;
  const followText = followUpdate && (followUpdate.text || '');
  const showResume = Boolean(followUpdate && followUpdate.resume_chat);
  const signature = JSON.stringify([message, token, deliveryRetrying, followText, showResume, resumingChat]);
  if (signature === queuedNoteSig) return;
  queuedNoteSig = signature; queuedNote.textContent = '';
  if (message) queuedNote.appendChild(document.createTextNode(message));
  if (token) queuedNote.appendChild(button(deliveryRetrying ? 'Retrying…' : 'Retry delivery', 'retry-delivery', () => retryDelivery(token), deliveryRetrying));
  if (followText || showResume) {
    const span = el('span', 'follow-update-note' + (message ? ' has-queued' : ''));
    if (followText) span.appendChild(document.createTextNode(followText));
    if (showResume) span.appendChild(button(resumingChat ? 'Resuming…' : 'Resume chat', 'resume-chat', resumeChat, resumingChat));
    queuedNote.appendChild(span);
  }
}
