(function () {
  'use strict';
  let panel, body, opener, threadId, entries, cursor, query, edit, selected, timer;
  let generation = 0, request = 0, saving = false, pages = 1;
  const drafts = new Map();
  const node = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  function action(text, cls, fn) { const b = node('button', cls, text); b.type = 'button'; b.onclick = fn; return b; }
  function sourceLabel(source) {
    if (!source?.label) return 'Source unavailable';
    if (!source.at || !Number.isFinite(Date.parse(source.at))) return source.label;
    const when = new Date(source.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    return source.label + ' · ' + when;
  }
  function escape(e) { if (panel && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
  function close() {
    if (!panel) return;
    if (edit) drafts.set(threadId, edit);
    generation++; request++; saving = false; clearInterval(timer);
    document.removeEventListener('keydown', escape, true);
    panel.remove(); panel = null; document.body.classList.remove('project-memory-open');
    (document.querySelector('.memory-open') || opener)?.focus();
  }
  function source(entry, title) {
    const wrap = node('div'); wrap.append(node('div', 'memory-label', title));
    const box = node('div', 'memory-evidence'); const s = entry.source || {};
    box.append(node('strong', '', sourceLabel(s)));
    if (s.excerpt) box.append(document.createElement('br'), document.createTextNode(s.excerpt));
    else if (Object.hasOwn(s, 'excerpt')) box.append(document.createElement('br'), document.createTextNode('Source text unavailable'));
    if (s.href) { const a = node('a', '', 'View conversation ↗'); a.href = s.href; box.append(document.createElement('br'), a); }
    wrap.append(box); return wrap;
  }
  async function read(append = false, quiet = false) {
    const seq = ++request, gen = generation, search = query;
    if (!quiet && !append) body.textContent = 'Loading memory…';
    try {
      let next = append ? cursor : null, result = [], remaining = append ? 1 : (quiet ? pages : 1);
      do {
        const params = new URLSearchParams(); if (search) params.set('query', search); if (next) params.set('cursor', next);
        const r = await fetch('/wheelchair/api/threads/' + encodeURIComponent(threadId) + '/memory?' + params);
        const out = await r.json(); if (!r.ok || !out.ok) throw new Error();
        result = result.concat(out.entries); next = out.next_cursor; remaining--;
      } while (next && remaining > 0);
      if (seq !== request || gen !== generation || !panel) return;
      entries = append ? entries.concat(result) : result; cursor = next;
      if (selected) selected = entries.find(entry => entry.id === selected.id) || selected;
      if (append) pages++; else if (!quiet) pages = 1;
      if (!edit) {
        const focused = document.activeElement?.classList.contains('memory-search');
        const pos = focused ? document.activeElement.selectionStart : null;
        render();
        if (focused) { const input = body.querySelector('.memory-search'); if (input) { input.focus(); try { input.setSelectionRange(pos, pos); } catch (_) {} } }
      }
      return true;
    } catch (_) {
      if (seq === request && gen === generation && panel && !quiet) { body.textContent = ''; body.append(node('p', '', 'Could not load memory.'), action('Try again', '', () => read())); }
      return false;
    }
  }
  async function save() {
    if (!edit || saving) return;
    const draft = edit, gen = generation; saving = true; draft.error = ''; render();
    try {
      const r = await fetch('/wheelchair/api/threads/' + encodeURIComponent(threadId) + '/memory', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: draft.entry.id, revision: draft.revision, text: draft.text }) });
      const out = await r.json();
      if (gen !== generation || edit !== draft || !panel) return;
      if (r.status === 409) {
        const loaded = await read(false, true);
        if (gen !== generation || edit !== draft || !panel) return;
        const current = loaded && entries.find(e => e.id === draft.entry.id);
        draft.current = current || null;
        draft.error = current ? 'This memory changed since you started editing. Review the current value before saving again.' : 'This memory changed. Could not load its current value; try again.';
        if (current) draft.revision = current.revision;
      } else if (!r.ok || !out.ok) throw new Error();
      else { entries = entries.map(e => e.id === out.entry.id ? out.entry : e); selected = out.entry; drafts.delete(threadId); edit = null; }
    } catch (_) { if (gen === generation && edit === draft && panel) draft.error = 'Could not save your correction. Try again.'; }
    finally { if (gen === generation && panel) { saving = false; render(); } }
  }
  function startEdit(entry) { selected = null; edit = { entry, revision: entry.revision, text: entry.text }; render(); body.querySelector('textarea').focus(); }
  function card(entry, saved) {
    const item = node('article', 'memory-item'), top = node('div', 'memory-top');
    const button = action('Edit', 'memory-edit', () => startEdit(entry)); button.setAttribute('aria-label', 'Edit ' + entry.category);
    top.append(node('span', 'memory-tag', entry.category), button); item.append(top, node('p', '', entry.text));
    if (entry.correction || saved) {
      item.append(node('div', 'memory-source', 'Corrected by you' + (saved ? ' · Just now' : '')));
      if (!saved) item.append(source(entry, 'Earlier source'));
    }
    else { const s = node('div', 'memory-source', 'Source: ' + sourceLabel(entry.source)); if (entry.source?.href) { const a = node('a', '', ' View source ↗'); a.href = entry.source.href; s.append(a); } item.append(s); }
    return item;
  }
  function render() {
    if (!panel) return; body.textContent = '';
    if (edit) {
      const back = action('‹  All memory', 'memory-back', () => { drafts.delete(threadId); edit = null; render(); }); back.disabled = saving;
      body.append(back, node('div', 'memory-tag', edit.entry.category), node('h2', 'memory-edit-title', 'Correct this memory'), node('p', 'memory-intro', 'Your correction replaces this entry and takes effect for this project.'));
      if (edit.error) body.append(node('p', 'memory-error', edit.error));
      if (edit.current) body.append(node('p', 'memory-current', 'Current saved value: ' + edit.current.text));
      const label = node('label', 'memory-label', 'What should the lead remember?'); label.htmlFor = 'memory-draft'; body.append(label);
      const field = node('textarea', 'memory-field'); field.id = 'memory-draft'; field.value = edit.text; field.oninput = () => { edit.text = field.value; }; body.append(field, node('p', 'memory-hint', 'The lead will use your corrected wording in later sessions.'), source(edit.entry, edit.entry.correction ? 'Earlier source' : 'Original source'));
      const actions = node('div', 'memory-actions'); const saveButton = action(saving ? 'Saving…' : 'Save correction', 'primary', save); saveButton.disabled = saving;
      const cancel = action('Cancel', '', () => { drafts.delete(threadId); edit = null; render(); }); cancel.disabled = saving;
      actions.append(saveButton, cancel); body.append(actions); return;
    }
    if (selected) {
      body.append(node('div', 'memory-notice', '✓  Correction saved. The project lead will use this wording in future sessions.'), action('‹  All memory', 'memory-back', () => { selected = null; render(); }), card(selected, true), source(selected, 'Earlier source'), node('p', 'memory-hint', 'Your correction takes precedence over this earlier source.')); return;
    }
    body.append(node('p', 'memory-intro', 'What the project lead remembers across sessions. Review an entry or edit it to make a correction.'));
    const search = node('input', 'memory-search'); search.type = 'search'; search.placeholder = '⌕   Search memory'; search.setAttribute('aria-label', 'Search memory'); search.value = query; search.oninput = () => { query = search.value; request++; pages = 1; clearTimeout(search._timer); search._timer = setTimeout(() => read(false, true), 200); }; body.append(search);
    if (!entries.length) body.append(node('p', 'memory-hint', query ? 'No matching memories.' : 'No project memory yet.'));
    for (const entry of entries) body.append(card(entry, false));
    if (cursor) body.append(action('Load more', '', () => read(true)));
  }
  function open(id, project, machine) {
    if (panel) return; generation++; threadId = id; opener = document.activeElement; entries = []; cursor = null; query = ''; edit = drafts.get(id) || null; selected = null; pages = 1; saving = false;
    panel = node('aside', 'project-memory'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Project memory');
    const head = node('div', 'memory-head'), heading = node('div'); heading.append(node('h2', '', 'Project memory'), node('p', '', project + ' · ' + machine));
    const closeButton = action('×', 'memory-close', close); closeButton.setAttribute('aria-label', 'Close project memory'); head.append(heading, closeButton);
    body = node('div', 'memory-content'); panel.append(head, body); document.querySelector('.col-main').append(panel); document.body.classList.add('project-memory-open');
    document.addEventListener('keydown', escape, true); closeButton.focus(); if (edit) render(); read(false, Boolean(edit)); timer = setInterval(() => read(false, true), 5000);
  }
  window.WCProjectMemory = { open, close };
}());
