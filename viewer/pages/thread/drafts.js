// Paused and shared drafts
import { id, T, msgEl, sendBtn, el, button, post } from './page.js';
import { data, sigs, thread, canSendNow } from './thread-data.js';
import { readDraft, writeDraft, mergeScrubbedDraft, readPausedDraft, writePausedDraft, sizeMsg, uploading, hasCredential, stripCredentials, makeDraftWarn, syncComposerControls, loadDraftFiles, renderAttachments, setAttachments } from './composer.js';
import { takingBack, showTakeBackNote, removePending } from './messages.js';
import { render, poll } from './refresh.js';

const composerBoxEl = document.querySelector('.composer-box');
let composerWarnEl = null;
let composerPaused = false;
let pausedSafeDraft = '';
let pausedLiveDraft = '';
function persistPausedState() {
  writePausedDraft({ base: pausedSafeDraft, live: pausedLiveDraft });
  writeDraft(mergeScrubbedDraft(pausedSafeDraft, pausedLiveDraft));
}
export function syncComposerGuard() {
  if (data && thread().project_lead) {
    const visible = plSnap;
    const paused = Boolean(plSnap && plSnap.paused);
    const hasCred = hasCredential(msgEl.value);
    const conflicts = (plSnap && Array.isArray(plSnap.conflicts)) ? plSnap.conflicts : [];
    const hasConflict = conflicts.length > 0;
    const blocked = paused || hasCred;
    msgEl.classList.toggle('has-cred-warn', blocked || hasConflict);
    if (blocked && composerWarnEl) { composerWarnEl.remove(); composerWarnEl = null; }
    if (blocked && !composerWarnEl && composerBoxEl) {
      composerWarnEl = makeDraftWarn({
        onClear: async () => {
          if (!plStore) return;
          const value = msgEl.value;
          const snap = await plStore.reconcile('', { expected: visible, clearPause: true });
          applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
          msgEl.focus();
        },
        onStrip: async () => {
          if (!plStore) return;
          const value = msgEl.value;
          const base = visible?.paused?.base || '';
          const cleaned = mergeScrubbedDraft(base, stripCredentials(msgEl.value));
          const nextText = cleaned ? cleaned + '\n\nPlease request private entry for this tool.' : 'Please request private entry for this tool.';
          const snap = await plStore.reconcile(nextText, { expected: visible, clearPause: true });
          applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
          msgEl.focus();
        },
      });
      composerWarnEl.id = 'composer-cred-warn';
      const sendRow = composerBoxEl.querySelector('.send-row');
      composerBoxEl.insertBefore(composerWarnEl, sendRow || null);
    } else if (!blocked && composerWarnEl) {
      composerWarnEl.remove();
      composerWarnEl = null;
    }
    if (hasConflict && composerBoxEl) {
      if (!composerConflictEl) {
        composerConflictEl = el('div', 'draft-warn');
        composerConflictEl.id = 'composer-conflict-warn';
        composerConflictEl.setAttribute('role', 'alert');
        const sendRow = composerBoxEl.querySelector('.send-row');
        composerBoxEl.insertBefore(composerConflictEl, sendRow || null);
      }
      composerConflictEl.textContent = '';
      const headRow = el('div', 'draft-warn-head');
      headRow.append(el('span', '', 'Draft conflict — resolve before sending'));
      const body = el('div', 'draft-warn-body');
      body.append(el('div', '', 'Saved: ' + (plSnap.text || '(empty)')));
      conflicts.forEach((alt, idx) => {
        body.append(el('div', '', (conflicts.length > 1 ? `Other (${idx + 1}): ` : 'Other: ') + (alt || '(empty)')));
      });
      const actions = el('div', 'draft-warn-actions');
      actions.appendChild(button('Keep current', 'warn-action', async () => {
        const value = msgEl.value;
        const snap = await plStore.reconcile(visible.text || '', { expected: visible });
        applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
        msgEl.focus();
      }));
      conflicts.forEach((alt, idx) => {
        const label = conflicts.length > 1 ? `Use other ${idx + 1}` : 'Use other version';
        actions.appendChild(button(label, 'warn-action', async () => {
          const value = msgEl.value;
          const snap = await plStore.reconcile(alt, { expected: visible });
          applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
          msgEl.focus();
        }));
      });
      actions.appendChild(button('Combine both', 'warn-action', async () => {
        const value = msgEl.value;
        const combined = [visible.text, ...conflicts].filter(Boolean).join('\n\n');
        const snap = await plStore.reconcile(combined, { expected: visible });
        applyPlSnapshot(snap, { forceInput: msgEl.value === value && (!plSnap || snap.revision >= plSnap.revision) });
        msgEl.focus();
      }));
      composerConflictEl.append(headRow, body, actions);
    } else if (!hasConflict && composerConflictEl) {
      composerConflictEl.remove();
      composerConflictEl = null;
    }
    if (data) {
      const canSend = canSendNow();
      const t = thread();
      const messageLabel = 'Message the project lead';
      msgEl.placeholder = (canSend && blocked) ? 'Draft paused before sending…' : (canSend && hasConflict) ? 'Resolve draft conflict before sending…' : (canSend ? messageLabel : (t.archived ? 'Archived' : 'No live lead'));
      sendBtn.disabled = !draftReady || !canSend || uploading || blocked || hasConflict;
    }
    return blocked || hasConflict;
  }
  const raw = msgEl.value;
  if (hasCredential(raw)) {
    const sanitized = stripCredentials(raw);
    pausedSafeDraft = mergeScrubbedDraft(pausedSafeDraft, sanitized);
    pausedLiveDraft = '';
    composerPaused = true;
    persistPausedState();
    msgEl.value = '';
    sizeMsg();
  } else if (composerPaused) {
    const safeLive = stripCredentials(raw);
    if (safeLive !== pausedLiveDraft) {
      pausedLiveDraft = safeLive;
      persistPausedState();
    }
  }
  const blocked = composerPaused || hasCredential(msgEl.value);
  msgEl.classList.toggle('has-cred-warn', blocked);
  if (blocked && !composerWarnEl && composerBoxEl) {
    composerWarnEl = makeDraftWarn({
      onClear: () => {
        composerPaused = false;
        pausedSafeDraft = '';
        pausedLiveDraft = '';
        writePausedDraft(null);
        msgEl.value = '';
        writeDraft('');
        sizeMsg();
        syncComposerGuard();
        msgEl.focus();
      },
      onStrip: () => {
        const cleaned = mergeScrubbedDraft(pausedSafeDraft, stripCredentials(msgEl.value));
        composerPaused = false;
        pausedSafeDraft = '';
        pausedLiveDraft = '';
        writePausedDraft(null);
        msgEl.value = cleaned ? cleaned + '\n\nPlease request private entry for this tool.' : 'Please request private entry for this tool.';
        writeDraft(msgEl.value);
        sizeMsg();
        syncComposerGuard();
        msgEl.focus();
      },
    });
    composerWarnEl.id = 'composer-cred-warn';
    const sendRow = composerBoxEl.querySelector('.send-row');
    composerBoxEl.insertBefore(composerWarnEl, sendRow || null);
  } else if (!blocked && composerWarnEl) {
    composerWarnEl.remove();
    composerWarnEl = null;
  }
  if (data) {
    const canSend = canSendNow();
    const t = thread();
    const messageLabel = t.assistant ? 'Message the assistant' : t.project_lead ? 'Message the project lead' : 'Message the lead';
    msgEl.placeholder = (canSend && blocked) ? 'Draft paused before sending…' : (canSend ? messageLabel : (t.archived ? 'Archived' : 'No live lead'));
    sendBtn.disabled = !draftReady || !canSend || uploading || blocked;
  } else {
    msgEl.placeholder = blocked ? 'Draft paused before sending…' : 'Message the lead';
    if (blocked) sendBtn.disabled = true;
  }
  return blocked;
}
export let draftReady = false;
export let plStore = null;
let plUnsub = null;
export let plSnap = null;
let plBaseText = '';
let plInitPromise = null;
let plFlushPromise = null;
let plFlushNeeded = false;
let plSignalPromise = null;
let plSignalNeeded = false;
let plReconcilePromise = null;
let plReconcileNeeded = false;
let composerConflictEl = null;
export function newEntryId() {
  return (typeof crypto === 'object' && crypto && typeof crypto.randomUUID === 'function')
    ? crypto.randomUUID()
    : 'att-' + Date.now() + '-' + Math.random().toString(36).slice(2);
}
export function applyPlSnapshot(snap, { fromEdit = false, sentValue = null, forceInput = false } = {}) {
  if (!snap) return;
  if (!forceInput && plSnap && snap.revision < plSnap.revision) return;
  const prevBase = plBaseText;
  const nextText = snap.text || '';
  const dirty = !forceInput && (fromEdit ? msgEl.value !== sentValue : msgEl.value !== prevBase);
  plSnap = snap;
  if (snap.paused && (fromEdit || forceInput)) {
    msgEl.value = nextText;
    plBaseText = nextText;
    plFlushNeeded = false;
  } else if (forceInput || !dirty) {
    msgEl.value = nextText;
    plBaseText = nextText;
    if (forceInput) plFlushNeeded = false;
  } else if (fromEdit) {
    // User typed further while edit(base, sentValue) was in flight; diff next flush against sentValue.
    plBaseText = (snap.conflicts && snap.conflicts.length) || nextText !== sentValue ? sentValue : nextText;
  } else {
    // Preserve dirty local edit and its diff base so metadata-only or remote updates never clobber it.
    plBaseText = prevBase;
  }
  setAttachments(Array.isArray(snap.entries) ? snap.entries : []);
  sizeMsg();
  renderAttachments();
  syncComposerControls();
}
function closePlDraft() {
  if (!plStore && !plInitPromise) return;
  if (plUnsub) { try { plUnsub(); } catch (_) {} plUnsub = null; }
  if (plStore) { void plStore.close(); plStore = null; }
  draftReady = false;
  plInitPromise = null;
  plFlushNeeded = false;
  plFlushPromise = null;
  plSignalNeeded = false;
  plSignalPromise = null;
  plReconcileNeeded = false;
  plReconcilePromise = null;
}
export function flushPlDraft() {
  const store = plStore;
  if (!store) return Promise.resolve(plSnap);
  plFlushNeeded = true;
  if (plFlushPromise) return plFlushPromise;
  let done = false;
  let run;
  run = (async () => {
    try {
      while (plFlushNeeded) {
        plFlushNeeded = false;
        if (plStore !== store) return plSnap;
        const current = msgEl.value;
        if (current === plBaseText && !hasCredential(current)) continue;
        const base = plBaseText;
        const snap = await store.edit(base, current);
        if (plStore !== store) return plSnap;
        applyPlSnapshot(snap, { fromEdit: true, sentValue: current });
      }
      return plSnap;
    } finally {
      done = true;
      if (plFlushPromise === run) plFlushPromise = null;
    }
  })();
  if (!done) plFlushPromise = run;
  return run;
}
function onPlSignal(rev) {
  const store = plStore;
  if (!store) return Promise.resolve();
  if (plSnap && typeof rev === 'number' && rev <= plSnap.revision) return Promise.resolve();
  plSignalNeeded = true;
  if (plSignalPromise) return plSignalPromise;
  let done = false;
  let run;
  run = (async () => {
    try {
      while (plSignalNeeded) {
        plSignalNeeded = false;
        if (plStore !== store) return;
        if (plFlushPromise) await plFlushPromise;
        if (plStore !== store) return;
        if (msgEl.value !== plBaseText || hasCredential(msgEl.value)) await flushPlDraft();
        if (plStore !== store) return;
        const snap = await store.read();
        if (plStore !== store) return;
        if (!plSnap || snap.revision > plSnap.revision) {
          applyPlSnapshot(snap);
          if (plReconcilePromise && ((snap.pending && snap.pending.length) || Object.values(snap.restored || {}).some((info) => info && !info.ack))) {
            plReconcileNeeded = true;
          }
        }
      }
    } finally {
      done = true;
      if (plSignalPromise === run) plSignalPromise = null;
    }
  })();
  if (!done) plSignalPromise = run;
  return run;
}
export async function acknowledgePlTakeBack(msgId) {
  const store = plStore;
  if (!store || !msgId) return;
  try {
    const out = await post(T + '/take-back', { id: msgId, ack: true });
    if (plStore !== store) return;
    if (out && out.acknowledged === true) {
      const snap = await store.acknowledge(msgId);
      if (plStore !== store) return;
      applyPlSnapshot(snap);
    }
  } catch (_) {
    // Non-200 (e.g. 409 fence) or transient failure stays un-ACKed until acknowledged:true settles.
  }
}
export function reconcilePlPending() {
  const store = plStore;
  if (!store || !plSnap) return Promise.resolve();
  plReconcileNeeded = true;
  if (plReconcilePromise) return plReconcilePromise;
  let done = false;
  let run;
  run = (async () => {
    try {
      while (plReconcileNeeded) {
        plReconcileNeeded = false;
        if (plSignalPromise) await plSignalPromise;
        if (plStore !== store) return;
        const attemptedAck = new Set();
        for (const pendingId of [...(plSnap?.pending || [])]) {
          if (plStore !== store) return;
          if (takingBack[pendingId]) continue;
          try {
            const out = await post(T + '/take-back', { id: pendingId });
            if (plStore !== store) return;
            if (out && out.taken_back) {
              const entries = (Array.isArray(out.attachments) ? out.attachments : []).map((a) => ({
                id: newEntryId(),
                ref: { ref: a.ref, file: a.file, name: a.name || a.file, path: a.path },
              }));
              const snap = await store.restore(pendingId, out.text || '', entries);
              if (plStore !== store) return;
              applyPlSnapshot(snap);
              removePending({ id: pendingId });
              showTakeBackNote('Taken back — draft restored.');
              attemptedAck.add(pendingId);
              await acknowledgePlTakeBack(pendingId);
              if (plStore !== store) return;
              sigs.chat = null;
              render();
            } else if (out && ['already_taken_back', 'delivered', 'missing'].includes(out.disposition)) {
              const snap = await store.abandon(pendingId);
              if (plStore !== store) return;
              applyPlSnapshot(snap);
              showTakeBackNote(out.disposition === 'delivered' ? 'That message was already sent to the lead.' : out.disposition === 'already_taken_back' ? 'That message was already taken back.' : 'No recoverable take-back was found.');
            }
          } catch (_) {
            // Retain the ID until the server proves a disposition.
          }
        }
        for (const [restoredId, info] of Object.entries(plSnap?.restored || {})) {
          if (plStore !== store) return;
          if (info && !info.ack && !attemptedAck.has(restoredId)) await acknowledgePlTakeBack(restoredId);
        }
      }
    } finally {
      done = true;
      if (plReconcilePromise === run) plReconcilePromise = null;
    }
  })();
  if (!done) plReconcilePromise = run;
  return run;
}
function initLegacyDraft() {
  const initialDraft = readDraft();
  const savedPaused = readPausedDraft();
  if (savedPaused && initialDraft === mergeScrubbedDraft(savedPaused.base, savedPaused.live)) {
    composerPaused = true;
    pausedSafeDraft = savedPaused.base;
    pausedLiveDraft = savedPaused.live;
    msgEl.value = pausedLiveDraft;
    persistPausedState();
  } else {
    if (savedPaused) writePausedDraft(null);
    msgEl.value = stripCredentials(initialDraft);
    if (msgEl.value !== initialDraft) writeDraft(msgEl.value);
  }
  loadDraftFiles();
  draftReady = true;
  sizeMsg();
  syncComposerControls();
}
export function initDraftForThread() {
  if (draftReady) return Promise.resolve();
  if (plInitPromise) return plInitPromise;
  if (!data || !thread().project_lead) {
    initLegacyDraft();
    return Promise.resolve();
  }
  let done = false;
  let run;
  run = (async () => {
    let store = null;
    try {
      store = window.WCProjectLeadDraft.open(id);
      plStore = store;
      plUnsub = store.subscribe((rev) => { void onPlSignal(rev); });
      const snap = await store.read();
      if (plStore !== store) return;
      draftReady = true;
      applyPlSnapshot(snap, { forceInput: true });
      await reconcilePlPending();
    } catch (err) {
      if (plStore === store) {
        if (plUnsub) { try { plUnsub(); } catch (_) {} plUnsub = null; }
        plStore = null;
        if (store) void store.close();
      }
      throw err;
    } finally {
      done = true;
      if (plInitPromise === run) plInitPromise = null;
    }
  })();
  if (!done && !draftReady) plInitPromise = run;
  return run;
}

export function startDrafts() {
  msgEl.addEventListener('input', () => {
    if (!draftReady) return;
    showTakeBackNote('');
    if (data && thread().project_lead) {
      if (hasCredential(msgEl.value)) {
        msgEl.classList.add('has-cred-warn');
        sendBtn.disabled = true;
      }
      void flushPlDraft();
      sizeMsg();
      return;
    }
    const blocked = syncComposerGuard();
    if (!blocked) writeDraft(msgEl.value);
    sizeMsg();
  });
  window.addEventListener('pagehide', () => {
    if (data && thread().project_lead && draftReady && plStore && (msgEl.value !== plBaseText || hasCredential(msgEl.value))) void flushPlDraft();
    closePlDraft();
  });
  window.addEventListener('pageshow', (ev) => {
    if (data && thread().project_lead) {
      if (!draftReady) void initDraftForThread();
      else {
        void onPlSignal();
        void reconcilePlPending();
      }
    }
    if (ev && ev.persisted) void poll();
  });
  window.addEventListener('resize', sizeMsg);
}
