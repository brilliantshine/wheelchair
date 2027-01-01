'use strict';
(() => {
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
  function latestSummary(row, data) {
    const box = el('div', null, 'linear-setup-conflict');
    box.append(el('strong', 'Latest version from your project lead'));
    const parts = [`Action: ${row.action || 'none'}`];
    if (row.action === 'create') {
      const team = data.teams.find(t => t.id === row.team_id)?.name;
      if (team) parts.push(`Team: ${team}`);
      if (row.title_new) parts.push(`Title: ${row.title_new}`);
      if (row.description) parts.push(`Description: ${row.description}`);
    } else if (row.action === 'link' && row.issue) {
      parts.push(`Issue: ${row.issue.identifier} · ${row.issue.title}`);
    } else if (row.action === 'merge') {
      const target = [...data.job.rows.map(r => ({ item: r.item, title: r.title })), ...data.merge_targets].find(t => t.item === row.into);
      parts.push(`Into: ${target?.title || 'This item'}`);
    }
    if (row.reason) parts.push(`Reason: ${row.reason}`);
    for (const line of parts) box.append(el('div', line));
    return box;
  }
  function create(api) {
    let current = null;
    const gates = new Set();
    function dirty() { return Boolean(current?.dirty); }
    function sync() { for (const fn of gates) fn(); }
    function cleanup() {
      if (!current) return;
      clearTimeout(current.searchTimer);
      current = null;
      sync();
    }
    function field(box, name, value, multiline = false) {
      const label = el('label', name), input = el(multiline ? 'textarea' : 'input');
      input.value = value || '';
      input.oninput = () => { if (current) { current.dirty = true; sync(); } };
      label.append(input); box.append(label); return input;
    }
    function teamField(box, item) {
      const label = el('label', 'Linear team'), select = el('select');
      for (const team of api.data().teams) { const option = el('option', team.name); option.value = team.id; select.append(option); }
      select.value = item.team_id || api.data().teams[0]?.id || '';
      select.onchange = () => { if (current) { current.dirty = true; sync(); } };
      label.append(select); box.append(label); return select;
    }
    function targetField(box, item) {
      const label = el('label', 'Board item'), select = el('select');
      const job = api.data().job;
      const targets = [...job.rows.filter(row => row.item !== item.item && row.kind === 'idea' && !row.package_part && ['create', 'link', 'leave'].includes(row.action)), ...api.data().merge_targets];
      for (const target of targets) { const option = el('option', target.title); option.value = target.item; select.append(option); }
      select.value = item.into || targets[0]?.item || '';
      select.onchange = () => { if (current) { current.dirty = true; sync(); } };
      label.append(select); box.append(label); return select;
    }
    function issueField(box, item, editor) {
      const label = el('label', 'Search Linear issues'), search = el('input'), results = el('div');
      search.type = 'search'; label.append(search); box.append(label, results);
      editor.issue = item.issue?.id || ''; let sequence = 0;
      async function load(after = '') {
        const query = new URLSearchParams({ ...api.input(), query: search.value, ...(after ? { after } : {}) });
        const order = ++sequence;
        try {
          const result = await api.issues(query);
          if (current !== editor || order !== sequence) return;
          if (!after) results.replaceChildren();
          for (const issue of result.items) {
            const choice = api.button(`${issue.identifier} · ${issue.title}`, () => {
              editor.issue = issue.id; editor.dirty = true;
              results.replaceChildren(el('p', `${issue.identifier} · ${issue.title}`)); sync();
            });
            choice.disabled = Boolean(issue.linked_to && issue.linked_to.item !== item.item); results.append(choice);
          }
          if (result.next) results.append(api.button('More issues', () => load(result.next)));
        } catch (error) { if (current === editor && order === sequence) results.replaceChildren(el('p', error.message, 'v-error')); }
      }
      search.oninput = () => {
        clearTimeout(editor.searchTimer);
        editor.searchTimer = setTimeout(() => { if (current === editor) load(); }, 250);
      };
      load();
    }
    function start(item, action, { replace = false } = {}) {
      if (current && current.item !== item.item && current.dirty && !replace) return { blocked: true };
      cleanup();
      const editor = { item: item.item, rowRev: item.rev, action, dirty: action !== item.action, box: el('div', null, 'linear-setup-editor'), searchTimer: null };
      current = editor;
      const box = editor.box;
      box.append(el('strong', action === 'create' ? 'Issue details' : action === 'link' ? 'Choose issue' : 'Choose item'));
      const message = el('p', '', 'v-error'); message.hidden = true;
      const conflictHost = el('div');
      let team, title, description, target;
      if (action === 'create') {
        team = teamField(box, item);
        title = field(box, 'Title', item.action === 'create' ? item.title_new : item.title);
        const savedDesc = item.action === 'create' ? item.description : '';
        description = field(box, 'Description', savedDesc, true);
        if (!savedDesc && item.kind === 'idea') {
          description.disabled = true; description.placeholder = 'Loading idea text…';
          api.ideaText(item.item).then(text => {
            if (current !== editor) return;
            description.value = text; description.disabled = false; description.placeholder = '';
          }).catch(error => {
            if (current !== editor) return;
            description.disabled = false; description.placeholder = '';
            message.textContent = error.message; message.hidden = false;
          });
        }
      }
      if (action === 'link') issueField(box, item, editor);
      if (action === 'merge') target = targetField(box, item);
      const save = api.button('Done', async () => {
        const fields = { item: editor.item, row_rev: editor.rowRev, action };
        if (action === 'create') Object.assign(fields, { team_id: team.value, title: title.value, description: description.value });
        if (action === 'link') fields.issue = editor.issue;
        if (action === 'merge') fields.into = target.value;
        save.disabled = true; message.textContent = ''; message.hidden = true; conflictHost.replaceChildren();
        try {
          await api.request('row', { id: api.data().job.id, ...fields });
          api.onRowEdited(editor.item);
          cleanup();
          await api.refresh({ force: true });
          api.redraw();
        } catch (error) {
          if (current !== editor) return;
          if (error.status === 409) {
            await api.refresh({ force: true });
            const latest = api.data()?.job?.rows.find(row => row.item === editor.item);
            if (latest) {
              editor.rowRev = latest.rev;
              conflictHost.replaceChildren(latestSummary(latest, api.data()));
            }
          }
          message.textContent = error.message; message.hidden = false; save.disabled = false;
        }
      });
      const cancel = api.button('Cancel', () => { cleanup(); api.redraw(); });
      box.append(message, conflictHost, save, cancel);
      api.redraw(); sync();
      return { blocked: false };
    }
    return {
      start,
      close() { if (current) { cleanup(); api.redraw(); } },
      open: () => Boolean(current),
      active: id => current?.item === id,
      item: () => current?.item || null,
      action: () => current?.action,
      element: () => current?.box,
      dirty,
      onSync(fn) { gates.add(fn); fn(); return () => gates.delete(fn); }
    };
  }
  window.LinearSetupEditor = { create };
})();
