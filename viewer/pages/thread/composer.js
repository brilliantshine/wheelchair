// Message box, files, sending
import { id, T, $, msgEl, sendBtn, el, button, post, composerEl } from './page.js';
import { data, sigs, thread, special, leads, canSendNow } from './thread-data.js';
import { nearBottom, showError } from './layout.js';
import { syncComposerGuard, draftReady, plStore, plSnap, newEntryId, applyPlSnapshot, flushPlDraft } from './drafts.js';
import { sendAsUser, showTakeBackNote } from './messages.js';
import { render, reviewingLead, clearReview, poll } from './refresh.js';

const DRAFT_KEY = id ? 'wc-draft:thread:' + id : '';
const PAUSED_DRAFT_KEY = id ? 'wc-draft-paused:thread:' + id : '';
export function readDraft() {
  if (!DRAFT_KEY) return '';
  try { return localStorage.getItem(DRAFT_KEY) || ''; } catch (e) { return ''; }
}
export function writeDraft(text) {
  if (!DRAFT_KEY) return;
  text = stripCredentials(text);
  try { if (text) localStorage.setItem(DRAFT_KEY, text); else localStorage.removeItem(DRAFT_KEY); }
  catch (e) { /* this page only */ }
}
export function mergeScrubbedDraft(...chunks) {
  return chunks.filter(Boolean).join('\n\n');
}
export function readPausedDraft() {
  if (!PAUSED_DRAFT_KEY) return null;
  try {
    const raw = localStorage.getItem(PAUSED_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      base: stripCredentials(typeof parsed.base === 'string' ? parsed.base : ''),
      live: stripCredentials(typeof parsed.live === 'string' ? parsed.live : ''),
    };
  } catch (e) { return null; }
}
export function writePausedDraft(state) {
  if (!PAUSED_DRAFT_KEY) return;
  try {
    if (!state) localStorage.removeItem(PAUSED_DRAFT_KEY);
    else localStorage.setItem(PAUSED_DRAFT_KEY, JSON.stringify({
      base: stripCredentials(state.base || ''),
      live: stripCredentials(state.live || ''),
    }));
  } catch (e) { /* this page only */ }
}
// Fits the box to its text, up to the CSS max-height. Following the chat, the page moves with the box; further up it stays put.
export function sizeMsg() {
  const cs = getComputedStyle(msgEl), max = parseFloat(cs.maxHeight);
  const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
  if (msgEl.offsetHeight + 1 >= max && msgEl.scrollHeight + border > max) { msgEl.style.overflowY = 'auto'; return; } // already full: a resize here stops Firefox scrolling to the caret
  const top = window.scrollY, below = nearBottom() ? document.body.scrollHeight - top : null;
  msgEl.style.height = msgEl.style.overflowY = '';
  const content = msgEl.value && max ? msgEl.scrollHeight + border : 0;
  if (content > msgEl.offsetHeight) msgEl.style.height = Math.min(max, content) + 'px';
  if (content > max) msgEl.style.overflowY = 'auto';
  const want = below === null ? top : document.body.scrollHeight - below;
  if (Math.abs(window.scrollY - want) >= 1) window.scrollTo(0, want);
}
export let uploading = false;
function guardApi() { return window.wcCredentialGuard || { containsCredential: () => false, stripCredentials: (s) => String(s || '') }; }
export function hasCredential(text) { return guardApi().containsCredential(text); }
export function stripCredentials(text) { return guardApi().stripCredentials(text); }
export function makeDraftWarn({ onClear, onStrip, clearLabel = 'Clear box', stripLabel = 'Request private entry', bodyText = 'Clear the box and request private entry for an approved tool instead.' } = {}) {
  const box = el('div', 'draft-warn');
  box.setAttribute('role', 'alert');
  const headRow = el('div', 'draft-warn-head');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '14'); svg.setAttribute('height', '14'); svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('aria-hidden', 'true');
  const p1 = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p1.setAttribute('d', 'M8 2L1.5 13.5h13L8 2z');
  const p2 = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p2.setAttribute('d', 'M8 6.5v3.5M8 11.8v.2');
  svg.append(p1, p2);
  headRow.append(svg, el('span', '', 'Looks like an API key — not saved as draft'));
  const body = el('div', 'draft-warn-body', bodyText);
  const actions = el('div', 'draft-warn-actions');
  if (onClear) actions.appendChild(button(clearLabel, 'warn-action', onClear));
  if (onStrip) actions.appendChild(button(stripLabel, 'warn-action', onStrip));
  box.append(headRow, body);
  if (actions.childNodes.length) box.appendChild(actions);
  return box;
}
let plUploadingId = null;
const plFailedIds = new Set();

export let attachments = [];
export function setAttachments(value) { return attachments = value; }

export function syncComposerControls() {
  const t = thread();
  const canSend = canSendNow();
  document.querySelectorAll('#chat .spot-btn').forEach((b) => { b.style.visibility = canSend ? '' : 'hidden'; });
  const credBlocked = syncComposerGuard();
  msgEl.disabled = !draftReady || !canSend || uploading;
  sendBtn.disabled = !draftReady || !canSend || uploading || credBlocked;
  $('attach').disabled = !draftReady || !canSend || uploading;
  const limit = leads().find(s => s.live && s.transport === 'native' && s.native_limit)?.native_limit;
  $('native-limit').hidden = !limit || !!limit.context;
  if (limit && !limit.context) $('native-limit-reason').textContent = limit.authentication
    ? 'The provider rejected this sign-in. Check the account before resuming.'
    : 'The provider stopped this turn at a usage limit. Resume when capacity returns.';
  $('native-handoff').hidden = !limit?.context;
  $('native-resume').dataset.key = limit?.key || '';
  if (!reviewingLead()) { clearReview(); $('native-status').hidden = true; }
  const messageLabel = t.assistant ? 'Message the assistant' : t.project_lead ? 'Message the project lead' : 'Message the lead';
  document.querySelector('label[for=msg]').textContent = messageLabel;
  msgEl.placeholder = (canSend && credBlocked) ? 'Draft paused before sending…' : canSend ? (t.base_problem ? 'Message will be held until the thread starts' : t.restart_pending ? 'Message will queue until the new lead is ready' : messageLabel) : (t.archived ? 'Archived' : t.restart_pending ? 'Restarting lead…' : 'No live lead');
}

const fileInput = $('attachment-input');
const chips = $('attachments');
const attachmentError = $('attachment-error');
const DRAFT_FILES_KEY = id ? 'wc-draft-files:thread:' + id : '';
export function saveDraftFiles() {
  if (!DRAFT_FILES_KEY) return;
  try { const saved = attachments.filter((a) => a.uploaded); if (saved.length) localStorage.setItem(DRAFT_FILES_KEY, JSON.stringify(saved)); else localStorage.removeItem(DRAFT_FILES_KEY); } catch (e) { /* this page only */ }
}
export function loadDraftFiles() {
  if (special(thread()) || thread().archived || !DRAFT_FILES_KEY) return;
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_FILES_KEY) || '[]');
    if (Array.isArray(saved)) attachments = saved.filter((a) => a && a.uploaded === true && typeof a.path === 'string' && a.path && typeof a.file === 'string' && a.file && typeof a.name === 'string' && a.name);
  } catch (e) { /* invalid or unavailable storage */ }
  renderAttachments();
}
export function renderAttachments() {
  chips.textContent = '';
  if (data && thread().project_lead) {
    attachments.forEach((entry) => {
      const uploaded = Boolean(entry.ref);
      const fileObj = entry.file;
      const fileName = uploaded ? (entry.ref.file || '') : (fileObj?.name || '');
      const displayName = uploaded ? (entry.ref.name || fileName) : fileName;
      const chip = el('span', 'attachment-chip');
      if (plUploadingId === entry.id) chip.classList.add('uploading');
      else if (plFailedIds.has(entry.id)) chip.classList.add('failed');
      if (uploaded && /^[0-9]+-[A-Za-z0-9._-]+$/.test(fileName) && /\.(png|jpe?g|gif|webp)$/i.test(fileName) && !thread().archived) {
        const img = el('img', 'attachment-thumb'); img.alt = ''; img.src = T + '/files/' + encodeURIComponent(fileName); chip.appendChild(img);
      } else if (!uploaded && fileObj && /^image\/(png|jpeg|gif|webp)$/.test(fileObj.type)) {
        const img = el('img', 'attachment-thumb'); img.alt = ''; chip.appendChild(img);
        const reader = new FileReader(); reader.onload = () => { img.src = reader.result; }; reader.readAsDataURL(fileObj);
      }
      const size = fileObj ? (fileObj.size < 1024 ? fileObj.size + ' B' : fileObj.size < 1048576 ? (fileObj.size / 1024).toFixed(1) + ' KB' : (fileObj.size / 1048576).toFixed(1) + ' MB') : '';
      chip.appendChild(el('span', '', uploaded ? displayName : displayName + ' · ' + size));
      if (plUploadingId === entry.id) chip.appendChild(el('span', 'attachment-status', 'Uploading…'));
      else if (plFailedIds.has(entry.id)) chip.appendChild(el('span', 'attachment-status failed', 'Failed'));
      const remove = button('×', 'attachment-remove', () => {
        if (uploading || !plStore) return;
        plFailedIds.delete(entry.id);
        void plStore.remove(entry.id).then((snap) => applyPlSnapshot(snap));
      });
      remove.disabled = uploading;
      remove.setAttribute('aria-label', 'Remove ' + displayName); chip.appendChild(remove); chips.appendChild(chip);
    });
    return;
  }
  attachments.forEach((file, i) => {
    const chip = el('span', 'attachment-chip');
    if (file.uploaded && /^[0-9]+-[A-Za-z0-9._-]+$/.test(file.file) && /\.(png|jpe?g|gif|webp)$/i.test(file.file) && !thread().archived) {
      const img = el('img', 'attachment-thumb'); img.alt = ''; img.src = T + '/files/' + encodeURIComponent(file.file); chip.appendChild(img);
    } else if (!file.uploaded && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
      // A data: URL, since the page's content policy allows data: images and not blob: ones.
      const img = el('img', 'attachment-thumb'); img.alt = ''; chip.appendChild(img);
      const reader = new FileReader(); reader.onload = () => { img.src = reader.result; }; reader.readAsDataURL(file);
    }
    const size = file.size < 1024 ? file.size + ' B' : file.size < 1048576 ? (file.size / 1024).toFixed(1) + ' KB' : (file.size / 1048576).toFixed(1) + ' MB';
    chip.appendChild(el('span', '', file.uploaded ? file.name : file.name + ' · ' + size));
    const remove = button('×', 'attachment-remove', () => { if (uploading) return; attachments.splice(i, 1); saveDraftFiles(); renderAttachments(); });
    remove.disabled = uploading;
    remove.setAttribute('aria-label', 'Remove ' + file.name); chip.appendChild(remove); chips.appendChild(chip);
  });
}
async function addFiles(files, pasted) {
  if (data && thread().assistant) return;
  if (!draftReady || uploading) return;
  const errors = [];
  const accepted = [];
  for (let file of files) {
    if (hasCredential(file.name)) {
      errors.push('Remove the credential from the attachment name before uploading.');
      continue;
    }
    if (pasted && file.type.startsWith('image/') && (!file.name || /^image\.[a-z0-9]+$/i.test(file.name))) {
      const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
      const stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
      const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' })[file.type] || file.type.slice(6).replace(/[^a-z0-9]/gi, '') || 'bin';
      file = new File([file], 'pasted-' + stamp + '.' + ext, { type: file.type });
    }
    if (file.size > 25 * 1024 * 1024) errors.push(file.name + ' is over 25 MB'); else accepted.push(file);
  }
  if (data && thread().project_lead && plStore) {
    let snap = plSnap;
    for (const file of accepted) snap = await plStore.add({ id: newEntryId(), file });
    attachmentError.textContent = errors.join(' · ');
    if (accepted.length && snap) applyPlSnapshot(snap);
    return;
  }
  attachments.push(...accepted);
  attachmentError.textContent = errors.join(' · '); renderAttachments();
}
// Enter sends and Shift+Enter starts a new line, when this browser's Settings switch is on.
// Unset, it is on for a mouse-and-keyboard device and off for a touch one (no Shift+Enter there).
function enterSends() {
  let v = null; try { v = localStorage.getItem('enter-sends'); } catch (e) { /* default below */ }
  if (v === '1' || v === '0') return v === '1';
  return !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}

export function startComposer() {
  $('attach').addEventListener('click', () => { if (draftReady && !uploading && !(data && thread().assistant)) fileInput.click(); });
  fileInput.addEventListener('change', () => { void addFiles(fileInput.files, false); fileInput.value = ''; });
  msgEl.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || ev.keyCode === 229 || !enterSends()) return;
    ev.preventDefault(); composerEl.requestSubmit();
  });
  msgEl.addEventListener('paste', (ev) => { if (draftReady && data && data.thread && !data.thread.assistant && ev.clipboardData && ev.clipboardData.files.length) { ev.preventDefault(); void addFiles(ev.clipboardData.files, true); } });
  composerEl.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('Files')) ev.preventDefault(); });
  composerEl.addEventListener('drop', (ev) => { if (ev.dataTransfer.files.length) { ev.preventDefault(); if (draftReady && data && data.thread && !data.thread.assistant) void addFiles(ev.dataTransfer.files, false); } });
  $('native-resume').addEventListener('click', async () => {
    const button = $('native-resume');
    if (!button.dataset.key || button.disabled) return;
    button.disabled = true;
    try { await post(T + '/resume-native-queue', { key: button.dataset.key }); }
    catch (error) { showError(error.message); }
    finally { button.disabled = false; void poll(true); }
  });
  composerEl.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!draftReady) return;
    showTakeBackNote('');
    if (data && thread().project_lead && plStore) {
      const displayedText = msgEl.value;
      const orderedIds = attachments.map((e) => e.id);
      if (uploading || (!displayedText.trim() && !orderedIds.length)) return;
      if (syncComposerGuard()) return;
      const flushed = await flushPlDraft();
      if (syncComposerGuard()) return;
      const sameIds = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
      const currentIds = attachments.map((e) => e.id);
      const flushedIds = (flushed && Array.isArray(flushed.entries) ? flushed.entries : []).map((e) => e.id);
      if (msgEl.value !== displayedText || !sameIds(currentIds, orderedIds) || !flushed || flushed.text !== displayedText || !sameIds(flushedIds, orderedIds)) {
        if (flushed) applyPlSnapshot(flushed, { forceInput: true });
        showTakeBackNote('Draft changed in another view — review and press Send again.');
        return;
      }
      const start = await plStore.startSend(displayedText, orderedIds);
      if (!start.accepted) {
        applyPlSnapshot(start.snapshot, { forceInput: true });
        showTakeBackNote('Draft changed in another view — review and press Send again.');
        return;
      }
      let capture = start;
      uploading = true; plUploadingId = null; plFailedIds.clear(); attachmentError.textContent = '';
      renderAttachments(); syncComposerControls(); render();
      try {
        for (const entry of capture.entries) {
          if (entry.ref) continue;
          plUploadingId = entry.id;
          renderAttachments();
          try {
            const res = await fetch(T + '/uploads?name=' + encodeURIComponent(entry.file.name), { method: 'POST', headers: { 'content-type': entry.file.type || 'application/octet-stream' }, body: entry.file });
            let out;
            try { out = await res.json(); } catch { out = null; }
            if (!res.ok) throw new Error((out && (out.detail || out.error)) || 'http ' + res.status);
            if (!out || typeof out !== 'object' || typeof out.ref !== 'string' || !out.ref || typeof out.file !== 'string' || !out.file || typeof out.name !== 'string' || !out.name) {
              throw new Error('incomplete upload response');
            }
            const uploadedRef = {
              ref: out.ref,
              file: out.file,
              name: out.name,
              ...(typeof out.path === 'string' && out.path ? { path: out.path } : {}),
            };
            const replaced = await plStore.replaceUploaded(capture, entry.id, uploadedRef);
            capture = replaced.capture;
            applyPlSnapshot(replaced.snapshot);
          } catch (e) {
            plFailedIds.add(entry.id);
            throw new Error('Upload failed: ' + e.message);
          }
        }
        plUploadingId = null;
        renderAttachments();
        const incomplete = capture.entries.find((e) => !e.ref || typeof e.ref.ref !== 'string' || !e.ref.ref || typeof e.ref.file !== 'string' || !e.ref.file || typeof e.ref.name !== 'string' || !e.ref.name);
        if (incomplete) {
          plFailedIds.add(incomplete.id);
          throw new Error('Upload failed: missing staged file reference');
        }
        const attachmentRefs = capture.entries.map((e) => e.ref.ref);
        const pendingAttachments = capture.entries.map((e) => ({ file: e.ref.file, name: e.ref.name }));
        await sendAsUser(capture.text, attachmentRefs, pendingAttachments);
        const doneSnap = await plStore.finishSend(capture);
        applyPlSnapshot(doneSnap);
        attachmentError.textContent = '';
        sigs.chat = null; render(); void poll();
      } catch (e) {
        showError(e.message.startsWith('Upload failed:') ? e.message : 'Message not sent: ' + e.message);
      } finally {
        uploading = false; plUploadingId = null;
        renderAttachments(); syncComposerControls(); render();
      }
      return;
    }
    const rawDraft = msgEl.value;
    if (syncComposerGuard()) return;
    const text = rawDraft.trim();
    if (uploading || (!text && !attachments.length)) return;
    const sending = attachments.slice();
    uploading = true; renderAttachments(); render();
    try {
      const paths = [];
      for (let i = 0; i < sending.length; i++) {
        const file = sending[i];
        if (file.uploaded) { paths.push(file.path); continue; }
        let res;
        try {
          res = await fetch(T + '/uploads?name=' + encodeURIComponent(file.name), { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
          const uploadedPath = out.path;
          const uploadedFile = (typeof out.file === 'string' && out.file) ? out.file : String(uploadedPath || '').split('/').pop();
          const ref = { uploaded: true, path: uploadedPath, file: uploadedFile, name: file.name || uploadedFile.replace(/^[0-9]+-/, '') };
          const atIdx = attachments.indexOf(file);
          if (atIdx >= 0) attachments[atIdx] = ref;
          sending[i] = ref;
          saveDraftFiles();
          paths.push(uploadedPath);
        } catch (e) { throw new Error('Upload failed: ' + e.message); }
      }
      const message = [text, paths.map((path) => '[attached: ' + path + ']').join('\n')].filter(Boolean).join('\n\n');
      await sendAsUser(message);
      if (msgEl.value === rawDraft) { msgEl.value = ''; sizeMsg(); if (readDraft() === rawDraft) writeDraft(''); } attachments = attachments.filter((file) => !sending.includes(file)); saveDraftFiles(); attachmentError.textContent = ''; renderAttachments();
      sigs.chat = null; render(); void poll();
    } catch (e) { showError(e.message.startsWith('Upload failed:') ? e.message : 'Message not sent: ' + e.message); }
    finally { uploading = false; renderAttachments(); render(); }
  });
}
