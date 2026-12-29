// Private credential entry
import { T, chatEl, el, button, post } from './page.js';
import { data, sigs, thread, frozen, sinceImport } from './thread-data.js';
import { cardErrors } from './card-actions.js';
import { render, poll } from './refresh.js';

export const privateSecretSending = {}; // card id -> 'decline' | 'talk' while that press is pending
export const privateSecretCopied = {};  // card id -> true briefly after Copy request code
export const privateSecretForms = {};   // card id -> { mode, machine, code, openedRaw, value, error, focusInput }
export const dismissedExposedWarnings = {}; // chat entry key -> true once user dismisses post-exposure warning
export let privateEntryStorageRev = 0;
export let privateEntryExpiryTick = 0;
let privateEntryExpiryTimer = null;

// A private_secret card's Decline and Talk about it. State updates when the hub reports it.
export async function privateSecretPress(card, action) {
  if (privateSecretSending[card.id]) return;
  privateSecretSending[card.id] = action;
  if (action === 'decline') delete privateSecretForms[card.id];
  delete cardErrors[card.id];
  sigs.chat = null; render();
  try {
    await post(T + '/cards/' + encodeURIComponent(card.id) + '/press', { action });
    delete privateSecretSending[card.id];
    await poll(true);
  } catch (e) {
    delete privateSecretSending[card.id];
    cardErrors[card.id] = e.message;
  }
  prunePrivateSecretForms();
  sigs.chat = null; render();
}
export async function copyPrivateSecretCode(card, code) {
  if (!code) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(code);
    }
    privateSecretCopied[card.id] = true;
    delete cardErrors[card.id];
    sigs.chat = null; render();
    setTimeout(() => {
      delete privateSecretCopied[card.id];
      sigs.chat = null; render();
    }, 2000);
  } catch (e) {
    cardErrors[card.id] = 'Could not copy code automatically.';
    sigs.chat = null; render();
  }
}
export function formatPrivateExpiry(epochMs) {
  if (!Number.isFinite(Number(epochMs))) return 'Expires in 1h';
  const diffMs = Number(epochMs) - Date.now();
  if (diffMs <= 0) return 'Expired';
  const mins = Math.ceil(diffMs / 60000);
  if (mins >= 60) return 'Expires in ' + Math.round(mins / 60) + 'h';
  return 'Expires in ' + mins + 'm';
}
function privateSecretData(card) {
  return (card && card.data && typeof card.data === 'object') ? card.data : (card || {});
}
function currentPrivateSecretCard(cardId) {
  if (!data || !Array.isArray(data.cards) || !cardId) return null;
  const c = data.cards.find((x) => x.id === cardId);
  if (!c || c.kind !== 'private_secret') return null;
  if (!sinceImport(c.created_at || c.at)) return null;
  return c;
}
export function isEligiblePrivateRequest(card) {
  if (!card || card.kind !== 'private_secret' || card.retracted_at) return false;
  if (!data || !data.thread || thread().archived || frozen()) return false;
  if (!sinceImport(card.created_at || card.at)) return false;
  const d = privateSecretData(card);
  const state = d.state || card.state || 'unavailable';
  if (state !== 'waiting') return false;
  if (privateSecretSending[card.id] === 'decline') return false;
  if (typeof d.code !== 'string' || !d.code) return false;
  if (typeof d.machine !== 'string' || !d.machine) return false;
  if (d.expires_at === null || d.expires_at === undefined || d.expires_at === '') return false;
  const exp = Number(d.expires_at);
  return Number.isFinite(exp) && exp > Date.now();
}
function readPrivateEntry(machine) {
  const pe = window.wcPrivateEntry;
  if (!pe || typeof machine !== 'string' || !machine) return { ok: true, raw: null, origin: null };
  return pe.readEntry(machine);
}
export function privateEntryCardSig(card) {
  if (!card || card.kind !== 'private_secret') return null;
  const d = privateSecretData(card);
  const eligible = isEligiblePrivateRequest(card);
  const form = eligible ? privateSecretForms[card.id] : null;
  const activeForm = (form && form.machine === d.machine && form.code === d.code) ? form : null;
  const entry = eligible ? readPrivateEntry(d.machine) : null;
  return [
    eligible,
    entry ? entry.raw : null,
    activeForm ? [activeForm.mode, activeForm.error, activeForm.openedRaw, activeForm.machine, activeForm.code] : null,
    privateEntryStorageRev,
  ];
}
export function prunePrivateSecretForms() {
  let changed = false;
  for (const cid of Object.keys(privateSecretForms)) {
    const form = privateSecretForms[cid];
    const current = currentPrivateSecretCard(cid);
    const cd = current ? privateSecretData(current) : null;
    if (!isEligiblePrivateRequest(current) || cd.machine !== form.machine || cd.code !== form.code) {
      delete privateSecretForms[cid];
      changed = true;
    }
  }
  return changed;
}
export function syncDeferredPrivateSecretCards() {
  if (!chatEl) return;
  for (const node of [...chatEl.querySelectorAll('[data-private-entry-card]')]) {
    const cid = node.dataset.privateEntryCard;
    const current = currentPrivateSecretCard(cid);
    if (!current || !isEligiblePrivateRequest(current)) {
      const panel = node.querySelector('.setup-panel');
      if (panel) panel.remove();
      for (const btn of node.querySelectorAll('[data-private-entry-control]')) {
        btn.disabled = true;
        btn.hidden = true;
      }
    } else {
      const entry = readPrivateEntry(privateSecretData(current).machine);
      const urlEl = node.querySelector('.entry-url');
      const openBtn = node.querySelector('[data-private-entry-control="open"]');
      if (urlEl && openBtn && (!entry.ok || !entry.origin || entry.origin !== urlEl.textContent)) {
        openBtn.disabled = true;
      }
    }
  }
}
export function schedulePrivateEntryExpiry() {
  if (privateEntryExpiryTimer) {
    clearTimeout(privateEntryExpiryTimer);
    privateEntryExpiryTimer = null;
  }
  if (!data || !data.cards || !data.thread || thread().archived || frozen()) return;
  const now = Date.now();
  let earliest = Infinity;
  for (const c of data.cards) {
    if (!isEligiblePrivateRequest(c)) continue;
    const exp = Number(privateSecretData(c).expires_at);
    if (exp > now && exp < earliest) earliest = exp;
  }
  if (!Number.isFinite(earliest)) return;
  const delay = Math.min(Math.max(10, earliest - now + 15), 2147483647);
  privateEntryExpiryTimer = setTimeout(() => {
    privateEntryExpiryTimer = null;
    privateEntryExpiryTick++;
    prunePrivateSecretForms();
    syncDeferredPrivateSecretCards();
    sigs.chat = null;
    render();
  }, delay);
}
export function openPrivateSecretForm(rendered, mode) {
  if (!rendered || !rendered.cardId) return;
  const current = currentPrivateSecretCard(rendered.cardId);
  if (!isEligiblePrivateRequest(current)) {
    delete privateSecretForms[rendered.cardId];
    sigs.chat = null; render();
    return;
  }
  const d = privateSecretData(current);
  if (d.machine !== rendered.machine || d.code !== rendered.code) {
    delete privateSecretForms[rendered.cardId];
    sigs.chat = null; render();
    return;
  }
  const entry = readPrivateEntry(d.machine);
  const isEdit = mode === 'edit' && Boolean(entry.origin);
  privateSecretForms[current.id] = {
    mode: isEdit ? 'edit' : 'setup',
    machine: d.machine,
    code: d.code,
    openedRaw: entry.raw,
    value: isEdit ? entry.origin : '',
    error: '',
    focusInput: true,
  };
  sigs.chat = null;
  render();
}
function closePrivateSecretForm(cardId) {
  if (!privateSecretForms[cardId]) return;
  delete privateSecretForms[cardId];
  sigs.chat = null;
  render();
}
function savePrivateSecretForm(rendered) {
  if (!rendered || !rendered.cardId) return;
  const current = currentPrivateSecretCard(rendered.cardId);
  const form = privateSecretForms[rendered.cardId];
  if (!form || !isEligiblePrivateRequest(current)) {
    delete privateSecretForms[rendered.cardId];
    sigs.chat = null; render();
    return;
  }
  const d = privateSecretData(current);
  if (d.machine !== form.machine || d.code !== form.code || d.machine !== rendered.machine || d.code !== rendered.code) {
    delete privateSecretForms[rendered.cardId];
    sigs.chat = null; render();
    return;
  }
  const pe = window.wcPrivateEntry;
  const res = pe ? pe.saveEntry(d.machine, form.value, form.openedRaw) : { ok: false, error: 'Private entry helper unavailable.' };
  if (!res.ok) {
    form.error = res.error;
    form.focusInput = false;
    sigs.chat = null; render();
    return;
  }
  delete privateSecretForms[rendered.cardId];
  privateEntryStorageRev++;
  sigs.chat = null;
  render();
}
function removePrivateSecretForm(rendered) {
  if (!rendered || !rendered.cardId) return;
  const current = currentPrivateSecretCard(rendered.cardId);
  const form = privateSecretForms[rendered.cardId];
  if (!form || !isEligiblePrivateRequest(current)) {
    delete privateSecretForms[rendered.cardId];
    sigs.chat = null; render();
    return;
  }
  const d = privateSecretData(current);
  if (d.machine !== form.machine || d.code !== form.code || d.machine !== rendered.machine || d.code !== rendered.code) {
    delete privateSecretForms[rendered.cardId];
    sigs.chat = null; render();
    return;
  }
  const pe = window.wcPrivateEntry;
  const res = pe ? pe.removeEntry(d.machine, form.openedRaw) : { ok: false, error: 'Private entry helper unavailable.' };
  if (!res.ok) {
    form.error = res.error;
    form.focusInput = false;
    sigs.chat = null; render();
    return;
  }
  delete privateSecretForms[rendered.cardId];
  privateEntryStorageRev++;
  sigs.chat = null;
  render();
}
export function openPrivateEntry(rendered) {
  if (!rendered || !rendered.cardId) return;
  const current = currentPrivateSecretCard(rendered.cardId);
  if (!isEligiblePrivateRequest(current)) {
    delete privateSecretForms[rendered.cardId];
    sigs.chat = null; render();
    return;
  }
  const d = privateSecretData(current);
  if (d.machine !== rendered.machine || d.code !== rendered.code) {
    delete privateSecretForms[rendered.cardId];
    sigs.chat = null; render();
    return;
  }
  const entry = readPrivateEntry(d.machine);
  const pe = window.wcPrivateEntry;
  const target = (pe && entry.ok && entry.origin && entry.origin === rendered.origin && entry.raw === rendered.raw)
    ? pe.openUrlForOrigin(entry.origin)
    : null;
  if (!target) {
    privateEntryStorageRev++;
    sigs.chat = null; render();
    return;
  }
  window.open(target, '_blank', 'noopener,noreferrer');
}
export function buildPrivateEntryPanel(card, idPrefix) {
  const eligible = isEligiblePrivateRequest(card);
  if (!eligible) return { eligible: false, box: null, savedOrigin: null, savedRaw: null, formOpen: false };
  const d = privateSecretData(card);
  const machine = d.machine;
  const code = d.code;
  const hostName = d.origin || d.host || '';
  const renderedRef = { cardId: card.id, machine, code };
  const storedForm = privateSecretForms[card.id];
  const form = (storedForm && storedForm.machine === machine && storedForm.code === code) ? storedForm : null;
  if (form) {
    const formEl = el('form', 'setup-panel');
    formEl.noValidate = true;
    formEl.setAttribute('aria-label', 'Private-entry sign-in address for ' + machine);
    const head = el('div', 'setup-head');
    head.append(
      el('span', 'setup-title', 'Sign-in address for ' + machine),
      el('span', 'scope-chip', 'This browser only')
    );
    formEl.appendChild(head);
    const help = el('p', 'setup-help');
    help.append('Enter the exact HTTPS address from administrator setup. Saved only in this browser for ', el('strong', '', machine));
    if (hostName) help.append(' — separate from the API destination (', el('code', '', hostName), ')');
    help.append('.');
    formEl.appendChild(help);
    const inputId = idPrefix + '-url-' + String(card.id).replace(/[^A-Za-z0-9_-]/g, '_');
    const label = el('label', 'field-label', 'Exact HTTPS address');
    label.setAttribute('for', inputId);
    const input = el('input', 'url-input');
    input.id = inputId;
    input.type = 'text';
    input.inputMode = 'url';
    input.placeholder = 'https://machine.tailnet.ts.net:8444';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = form.value || '';
    if (form.focusInput) {
      input.dataset.autofocus = '1';
      form.focusInput = false;
    }
    input.addEventListener('input', () => { form.value = input.value; });
    formEl.append(label, input);
    if (form.error) {
      const err = el('div', 'card-error', form.error);
      err.setAttribute('role', 'status');
      formEl.appendChild(err);
    }
    formEl.appendChild(el('p', 'setup-fallback', 'Your existing trusted bookmark still works as a fallback if you prefer not to save an address here.'));
    const actions = el('div', 'setup-actions');
    const saveBtn = button('Save address', 'primary', null, false);
    saveBtn.type = 'submit';
    actions.append(saveBtn, button('Cancel', '', () => closePrivateSecretForm(card.id), false));
    if (form.mode === 'edit') {
      actions.append(el('span', 'spacer'), button('Remove', 'danger', () => removePrivateSecretForm(renderedRef), false));
    }
    formEl.appendChild(actions);
    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      savePrivateSecretForm(renderedRef);
    });
    return { eligible: true, box: formEl, savedOrigin: null, savedRaw: null, formOpen: true };
  }
  const entry = readPrivateEntry(machine);
  if (entry.ok && entry.origin) {
    const entryBox = el('div', 'entry-box');
    const info = el('div', 'entry-info');
    info.append(
      el('div', 'fact-label', 'Sign-in address (this browser)'),
      el('div', 'entry-url', entry.origin),
      el('div', 'entry-scope', 'Saved in this browser for ' + machine)
    );
    const editBtn = button('Edit', 'small', () => openPrivateSecretForm(renderedRef, 'edit'), false);
    editBtn.setAttribute('aria-label', 'Edit or remove sign-in address for ' + machine);
    editBtn.dataset.privateEntryControl = 'edit';
    entryBox.append(info, editBtn);
    return { eligible: true, box: entryBox, savedOrigin: entry.origin, savedRaw: entry.raw, formOpen: false };
  }
  const missing = el('div', 'entry-missing');
  missing.appendChild(el('div', 'entry-missing-title', 'No sign-in address saved in this browser'));
  const note = el('div', 'entry-missing-note');
  note.append('Enter the exact HTTPS address from administrator setup for ', el('strong', '', machine), ' to open it from here (saved only in this browser), or open your existing trusted bookmark as a fallback.');
  missing.appendChild(note);
  return { eligible: true, box: missing, savedOrigin: null, savedRaw: null, formOpen: false };
}

export function startPrivateEntry() {
  window.addEventListener('storage', (ev) => {
    if (ev.storageArea && ev.storageArea !== localStorage) return;
    const prefix = window.wcPrivateEntry ? window.wcPrivateEntry.STORAGE_PREFIX : 'wc-private-entry:';
    if (ev.key && !ev.key.startsWith(prefix)) return;
    privateEntryStorageRev++;
    syncDeferredPrivateSecretCards();
    if (data) { sigs.chat = null; render(); }
  });
}
