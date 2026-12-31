// Saved idea and failed start forms
import { T, $, el, button, post, put } from './page.js';
import { sigs, thread, isMulti, frozen } from './thread-data.js';
import { showError } from './layout.js';
import { hasCredential, stripCredentials, makeDraftWarn } from './composer.js';
import { poll } from './refresh.js';

export const stubEl = $('stub-open');
const baseEl = $('base-problem');

export let stubEditing = false, stubSaving = false, stubEditError = '', stubEditGen = 0;
export let stubBase = null, stubDraft = null, stubConflict = null, stubRecovery = null;
// The idea's Linear issue, read apart from the chat: undefined until the first answer, null without one.
let ideaIssue;
let issueTimer = null;
const ISSUE_MS = 5000;
const issueLine = el('p', 'dim stub-issue');
let stubFields = []; // the saved idea form's branch fields
export let baseCard = null, baseRetrying = false, baseRetryError = ''; // the failed-start card

// ---- stub opening, dead lead ----
export function prLink(url, cls) {
  const number = (String(url).match(/\/pull\/(\d+)/) || [])[1];
  const a = el('a', cls || '', number ? 'Pull request #' + number : 'Pull request');
  a.href = url; a.target = '_blank'; a.rel = 'noopener';
  return a;
}

// ---- the starting branch: the failed-start card, and the fields it shares with the saved idea form ----
const machineOf = (t) => t.machine_key || t.machine;
// Each repository with the base the hub holds for it; a single repository is `primary`.
const baseMembers = (t) => (isMulti(t) ? t.multi_repo.repos : [{ alias: 'primary', path: t.project, default_branch: t.default_branch }])
  .map((r) => ({ alias: r.alias, path: r.path, base: r.default_branch || null }));
function branchFields(into, t, prefix, optionsFor) {
  const members = baseMembers(t);
  return members.map((member, i) => {
    const field = el('div', 'branch-row');
    const label = el('div', 'branch-label', members.length > 1 ? 'Start from ' + member.alias : 'Start from');
    label.id = prefix + '-' + i;
    field.appendChild(label); into.appendChild(field);
    const row = { alias: member.alias, field, data: null };
    row.picker = window.BranchPicker.create(field, { labelledby: label.id, ...optionsFor(member), onLoad: (read) => { row.data = read; } });
    row.picker.load(machineOf(t), member.path);
    return row;
  });
}
const dropFields = (rows) => rows.forEach((row) => row.picker.destroy());

function buildBaseCard(t, key) {
  baseEl.appendChild(el('h3', '', 'This thread has not started'));
  const message = el('p', 'base-message'); message.setAttribute('role', 'alert');
  const hint = el('p', 'base-hint dim');
  const fields = el('div', 'branch-rows');
  const error = el('p', 'card-error'); error.setAttribute('role', 'alert'); error.hidden = true;
  const actions = el('div', 'actions');
  const go = button('', 'primary base-go', retryBase);
  actions.appendChild(go);
  baseEl.append(message, hint, fields, error, actions);
  // Each picker opens on the base that was tried.
  const rows = branchFields(fields, t, 'base-field', (member) => ({ value: member.base }));
  return { key, message, hint, error, go, rows };
}
// Built once and updated in place, so a redraw never closes a picker or loses a pick.
export function renderBaseProblem() {
  const t = thread();
  // The hub clears the failure while it retries: the card stays until the answer is in.
  if (baseRetrying) return;
  const problem = !t.archived && !frozen() ? t.base_problem : null;
  baseEl.hidden = !problem;
  const key = problem ? JSON.stringify([machineOf(t), baseMembers(t).map((m) => [m.alias, m.path])]) : '';
  if (key !== (baseCard?.key || '')) {
    if (baseCard) dropFields(baseCard.rows);
    baseEl.textContent = ''; baseCard = null; baseRetryError = '';
    if (problem) baseCard = buildBaseCard(t, key);
  }
  if (!problem) return;
  const say = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const unreachable = problem.code === 'unreachable';
  say(baseCard.message, problem.message);
  // The machine's words for a missing branch already say what to do.
  say(baseCard.hint, 'Try again with the same branch, or choose another one.'); baseCard.hint.hidden = !unreachable;
  // A retry that failed on its branch is already the message above.
  const error = baseRetryError === problem.message ? '' : baseRetryError;
  say(baseCard.error, error); baseCard.error.hidden = !error;
  say(baseCard.go, unreachable ? 'Try again' : baseCard.rows.length > 1 ? 'Start on these branches' : 'Start on this branch');
  baseCard.go.disabled = false;
  for (const row of baseCard.rows) row.field.classList.toggle('in-trouble', baseCard.rows.length > 1 && row.alias === problem.alias);
}
async function retryBase() {
  if (baseRetrying || !baseCard) return;
  const current = Object.fromEntries(baseMembers(thread()).map((m) => [m.alias, m.base]));
  const choice = {};
  for (const row of baseCard.rows) {
    const value = row.picker.value;
    if (value === current[row.alias]) continue;
    // The default entry is sent by name, so it overrides whatever was saved before.
    const pick = value || row.data?.setting || row.data?.default;
    if (pick) choice[row.alias] = pick;
  }
  baseRetrying = true; baseRetryError = '';
  baseCard.go.disabled = true; baseCard.go.textContent = 'Starting\u2026'; baseCard.error.hidden = true;
  try {
    await post(T + '/base', { base_choice: choice });
    sigs.stub = null; sigs.head = null;
    window.dispatchEvent(new Event('wc-threads-refresh'));
  } catch (e) { baseRetryError = e.message; }
  await poll(true);
  baseRetrying = false;
  renderBaseProblem();
}

function canEditStub(t) { return Boolean(t && t.stub && !t.sessions.length && !t.archived && !frozen() && !t.package_of); }
function stubDirty() { return stubDraft && stubBase && (stubDraft.title !== stubBase.title || stubDraft.text !== stubBase.text); }
function stubField(form, label, id, value, multiline, readonly) {
  const field = el('div', 'stub-field');
  const l = el('label', '', label); l.htmlFor = id; field.appendChild(l);
  const input = document.createElement(multiline ? 'textarea' : 'input');
  input.id = id; if (multiline) input.rows = 5; else input.type = 'text';
  input.value = value; input.readOnly = readonly; field.appendChild(input); form.appendChild(field);
  return input;
}
function renderStubEditor(recovery) {
  const form = el('form', 'stub-edit-form'); form.noValidate = true;
  if (recovery) form.appendChild(el('p', 'warn', stubRecovery.reason));
  if (!recovery && stubConflict) {
    const notice = el('div', 'stub-conflict');
    notice.appendChild(el('p', '', stubConflict.addedByPeer ? 'Another thread added to this stub while you were editing it. Saving again will discard that addition unless you copy it into your text below.' : 'This stub changed while you were editing it. Saving again will overwrite the version below.'));
    notice.appendChild(el('strong', '', stubConflict.title));
    const latest = el('p', '', stubConflict.text); latest.style.whiteSpace = 'pre-wrap'; notice.appendChild(latest); form.appendChild(notice);
  }
  const draft = recovery ? stubRecovery : stubDraft;
  const title = stubField(form, 'Title', 'stub-edit-title', draft.title, false, recovery);
  const text = stubField(form, 'Text', 'stub-edit-text', draft.text, true, recovery);
  if (!recovery) {
    const fields = el('div', 'stub-branches'); form.appendChild(fields);
    const fallback = thread().base_fallback || {};
    stubFields = branchFields(fields, thread(), 'stub-base', (member) => ({
      value: stubDraft.base[member.alias], fallback: fallback[member.alias] ?? null,
      onChange: (value) => { stubDraft.base[member.alias] = value; },
    }));
  }
  let alert;
  let stubWarn = null;
  function syncStubGuard() {
    const blocked = !recovery && (hasCredential(stubDraft.title) || hasCredential(stubDraft.text));
    if (blocked && !stubWarn) {
      stubWarn = makeDraftWarn({
        bodyText: 'Remove the secret from the title or text before saving this saved idea.',
        clearLabel: 'Strip secret',
        onClear: () => {
          stubDraft.title = stripCredentials(stubDraft.title);
          stubDraft.text = stripCredentials(stubDraft.text);
          title.value = stubDraft.title;
          text.value = stubDraft.text;
          syncStubGuard();
        },
      });
      form.insertBefore(stubWarn, alert || null);
    } else if (!blocked && stubWarn) {
      stubWarn.remove();
      stubWarn = null;
    }
    return blocked;
  }
  if (!recovery) {
    title.addEventListener('input', () => { stubDraft.title = title.value; syncStubGuard(); });
    text.addEventListener('input', () => { stubDraft.text = text.value; syncStubGuard(); });
    if (stubBase.attachments.length) form.appendChild(el('p', 'stub-attach-note dim', stubBase.attachments.length + (stubBase.attachments.length === 1 ? ' attached file will be kept' : ' attached files will be kept')));
    alert = el('p', 'card-error', stubEditError); alert.setAttribute('role', 'alert'); alert.hidden = !stubEditError; form.appendChild(alert);
    syncStubGuard();
  }
  const actions = el('div', 'actions');
  if (recovery) {
    const dismiss = button('Dismiss', '', () => { stubEditGen++; stubRecovery = null; sigs.stub = null; renderStub(); }); dismiss.type = 'button'; actions.appendChild(dismiss);
  } else {
    const save = el('button', 'primary', stubConflict ? 'Save and overwrite' : 'Save'); save.type = 'submit'; actions.appendChild(save);
    const cancel = button('Cancel', '', () => { const hadConflict = !!stubConflict; stubEditGen++; stubEditing = false; stubEditError = ''; stubConflict = null; stubBase = null; stubDraft = null; sigs.stub = null; renderStub(); if (hadConflict) poll(true); }); cancel.type = 'button'; actions.appendChild(cancel);
    form.addEventListener('submit', async (event) => {
      event.preventDefault(); if (stubSaving) return;
      const rawTitle = stubDraft.title, rawText = stubDraft.text;
      const normalized = rawTitle.replace(/\s+/g, ' ').trim();
      let error = '', focus = title;
      if (!normalized) error = 'Title is required';
      else if (rawTitle !== stubBase.title && normalized.length > 80) error = 'Title must be 80 characters or fewer';
      else if (!rawText.trim() && !stubBase.attachments.length && !thread().saving_files) { error = 'A stub needs a message'; focus = text; }
      else if (hasCredential(rawTitle) || hasCredential(rawText)) { error = 'Looks like an API key — remove it before saving.'; focus = hasCredential(rawTitle) ? title : text; }
      if (error) { stubEditError = error; alert.textContent = error; alert.hidden = false; focus.focus(); return; }
      const reqGen = stubEditGen; stubSaving = true;
      form.querySelectorAll('input, textarea, button').forEach((node) => { node.disabled = true; });
      // Sent only when a pick changed; the fallback picked again clears the saved one.
      const picked = Object.entries(stubDraft.base).filter(([, branch]) => branch);
      const repicked = Object.keys(stubDraft.base).some((alias) => stubDraft.base[alias] !== stubBase.base[alias]);
      try {
        await put(T + '/stub', { title: rawTitle, context: rawText, expected_title: stubBase.title, expected_text: stubBase.text,
          ...(repicked ? { base_choice: picked.length ? Object.fromEntries(picked) : null } : {}) });
        stubEditing = false; stubSaving = false; stubEditError = ''; stubConflict = null; stubRecovery = null; stubBase = null; stubDraft = null;
        sigs.stub = null; sigs.head = null; await poll(true); window.dispatchEvent(new Event('wc-threads-refresh'));
      } catch (e) {
        stubSaving = false; if (reqGen !== stubEditGen) return;
        const body = e.body || {};
        if (e.status === 409 && body.conflict === true) {
          const count = (value) => (value.match(/(?:^|\n\n)(?:Added from|Also came up in) "/g) || []).length;
          const latest = body.stub_text ?? (body.context || '');
          stubConflict = { title: body.title || '', text: latest, addedByPeer: count(body.stub_text || '') > count(stubBase.text || '') };
          stubBase = { title: body.title || '', text: latest, attachments: Array.isArray(body.stub_attachments) ? body.stub_attachments.slice() : [], base: stubBase.base };
          stubEditError = ''; renderStub();
        } else if (e.status === 409) {
          stubEditing = false; stubConflict = null;
          if (stubDirty()) stubRecovery = { reason: body.detail || body.error || 'This stub can no longer be edited.', title: stubDraft.title, text: stubDraft.text };
          sigs.stub = null; await poll(true);
        } else {
          stubEditError = e.message; alert.textContent = stubEditError; alert.hidden = false;
          form.querySelectorAll('input, textarea, button').forEach((node) => { node.disabled = false; });
        }
      }
    });
  }
  form.appendChild(actions); stubEl.appendChild(form);
}
export function renderStub() {
  const t = thread();
  const unopened = t.stub && !t.sessions.length && !t.archived;
  watchIssue(unopened);
  dropFields(stubFields); stubFields = [];
  stubEl.hidden = !unopened && !stubRecovery;
  if (stubEl.hidden) return;
  stubEl.textContent = '';
  stubEl.appendChild(el('h3', '', 'This thread has not started'));
  if (stubRecovery) { renderStubEditor(true); return; }
  if (stubEditing && canEditStub(t)) { renderStubEditor(false); return; }
  const content = t.stub_text ?? (t.context || '');
  if (content) { const ctxP = el('p', '', content); ctxP.style.whiteSpace = 'pre-line'; stubEl.appendChild(ctxP); }
  if (Array.isArray(t.stub_attachments) && t.stub_attachments.length) { const attachments = el('p', 'dim stub-attach-list', t.stub_attachments.map((path) => '[attached: ' + path + ']').join('\n')); stubEl.appendChild(attachments); }
  stubEl.appendChild(issueLine);
  const parent = t.parent_title || t.parent;
  if (parent) {
    // What this stub builds on: the parent thread and, when it has one, its pull request.
    const p = el('p', 'dim', (t.depends_on_parent ? 'Builds on ' : 'From '));
    const a = el('a', '', parent);
    a.href = '/wheelchair/app/thread?id=' + encodeURIComponent(t.parent); p.appendChild(a);
    if (t.parent_pr_url) {
      p.appendChild(document.createTextNode(', '));
      p.appendChild(prLink(t.parent_pr_url));
      if (t.depends_on_parent) p.appendChild(document.createTextNode(t.ready ? ' (merged)' : ' (not merged yet)'));
    }
    stubEl.appendChild(p);
  }
  if (t.saving_files) stubEl.appendChild(el('p', 'warn', 'This was still saving its attached files when the save stopped; some may be missing. You can attach them after opening it.'));
  if (t.package_of) { stubEl.appendChild(el('p', 'dim', 'Opened by the coordinator')); return; }
  const actions = el('div', 'actions');
  // Leaving a dependent stub alone is waiting: the hub watches the parent's pull request and
  // marks the stub ready when it merges, so the only choice to offer is starting early.
  if (t.depends_on_parent && !t.ready) {
    stubEl.appendChild(el('p', 'warn',
      'This builds on ' + parent + ', which has not merged yet. It will show ready here once it does.'));
    actions.appendChild(button('Start now anyway', 'primary', (event) => requestOpen(true, event.currentTarget)));
  } else {
    if (t.ready) stubEl.appendChild(el('p', 'ready-ok', 'Ready: ' + parent + ' has merged.'));
    actions.appendChild(button('Open and start', 'primary', (event) => requestOpen(t.ready, event.currentTarget)));
  }
  if (canEditStub(t)) actions.appendChild(button('Edit', '', () => {
    stubEditGen++; stubEditing = true; stubEditError = ''; stubConflict = null; stubRecovery = null;
    stubBase = { title: t.title || '', text: t.stub_text ?? (t.context || ''), attachments: Array.isArray(t.stub_attachments) ? t.stub_attachments.slice() : [] };
    stubBase.base = Object.fromEntries(baseMembers(t).map((m) => [m.alias, thread().base_choice?.[m.alias] || null]));
    stubDraft = { title: stubBase.title, text: stubBase.text, base: { ...stubBase.base } }; renderStub();
  }));
  stubEl.appendChild(actions);
}
function showIssue() {
  issueLine.hidden = !ideaIssue;
  if (!ideaIssue) return;
  const { identifier, url, assignee, status } = ideaIssue;
  const owner = assignee ? 'Assigned to ' + (assignee.me ? 'you' : assignee.name) : 'Unassigned';
  const note = window.WCBoardLinear.statusText(ideaIssue);
  if (status === 'creating') { issueLine.textContent = 'Creating issue…'; return; }
  const link = el('a', '', identifier);
  link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
  issueLine.replaceChildren(link, ' · ' + [owner, note].filter(Boolean).join(' · '));
}
// Only this line changes, so a new owner never closes a dialog or an open form.
async function readIssue() {
  const response = await fetch(T);
  if (!response.ok) throw new Error('http ' + response.status);
  ideaIssue = (await response.json()).issue || null;
  showIssue();
}
function watchIssue(unopened) {
  if (!unopened) { clearInterval(issueTimer); issueTimer = null; return; }
  if (issueTimer) return;
  showIssue();
  // A missed read is tried again on the next tick; opening reads for itself when it has none.
  const read = () => { if (!document.hidden) readIssue().catch(() => {}); };
  issueTimer = setInterval(read, ISSUE_MS);
  read();
}
let opening = false;
async function requestOpen(startNow, opener) {
  if (ideaIssue === undefined) {
    try { await readIssue(); } catch (e) { showError('Could not open: ' + e.message); return; }
  }
  const issue = ideaIssue;
  const proceed = () => openStub(startNow, opener, issue?.seen);
  if (issue?.status === 'open' && issue.assignee && !issue.assignee.me) confirmOpen(issue.identifier, issue.assignee, opener, proceed);
  else proceed();
}
function confirmOpen(identifier, owner, opener, proceed, changed = false) {
  window.WCBoardLinear.takeOn({
    title: 'Take on ' + identifier + '?',
    text: (owner?.name || 'Nobody') + ' has this. Starting it assigns it to you.',
    opener, proceed, cancelText: changed ? 'Go back' : 'Cancel', confirmText: changed ? 'Take it anyway' : 'Continue'
  });
}
async function openStub(startNow, opener, seen) {
  if (opening) return;
  opening = true;
  try {
    await post(T + '/open', { ...(startNow ? { start_now: true } : {}), ...(seen ? { linear: { seen } } : {}) });
    sigs.stub = null;
    await poll();
  } catch (e) {
    if (e.body?.error === 'owner-changed') {
      confirmOpen(e.body.identifier, e.body.owner, opener, () => openStub(startNow, opener, e.body.seen), true);
    } else {
      await poll(true);
      if (!thread().base_problem) showError('Could not open: ' + e.message);
    }
  } finally { opening = false; }
}

export function endStaleStubEdit(t) {
  if (stubEditing && !canEditStub(t)) {
    stubEditGen++;
    if (stubDirty()) stubRecovery = { reason: 'This stub can no longer be edited because it was started, archived, or handed off. Your unsaved edits are below.', title: stubDraft.title, text: stubDraft.text };
    stubEditing = false; stubSaving = false; stubEditError = ''; stubConflict = null; sigs.stub = null;
  }
}
