'use strict';
(() => {
  const lanes = [['active', 'Active'], ['up_next', 'Up next'], ['backlog', 'Backlog'], ['someday', 'Someday']];
  let root, identity, data, seq = 0, mode = 'priority', filter = 'all', expanded = {}, creating = false, managing = false, error = '';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  function button(text, cls, action) { const n = el('button', cls, text); n.type = 'button'; n.addEventListener('click', action); return n; }
  async function request(path, method = 'GET', body) {
    const response = await fetch('/wheelchair/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Request failed'); return result;
  }
  const query = () => new URLSearchParams(identity).toString();
  async function refresh() {
    if (!root) return;
    const ticket = ++seq;
    try { const next = await request('/boards?' + query()); if (!root || ticket !== seq) return; data = next; if (mode === 'priority' && filter !== 'all' && filter !== 'none' && !data.groups.some(g => g.id === filter)) filter = 'all'; render(true); }
    catch (e) { if (root && ticket === seq) { error = e.message; render(true); } }
  }
  async function mutate(path, method, payload, done) {
    const ticket = seq, current = identity;
    try { await request(path, method, { ...current, ...payload }); if (!root || current !== identity || ticket > seq) return; error = ''; if (done) done(); render(false); await refresh(); }
    catch (e) { if (root && current === identity) { error = e.message; render(false); } }
  }
  function formProtected(node) { return node && [...node.querySelectorAll('input')].some(i => document.activeElement === i || i.value !== i.defaultValue); }
  function render(background) {
    if (!root) return;
    const focused = background && root.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' ? document.activeElement : null;
    const cursor = focused ? [focused.selectionStart, focused.selectionEnd] : null;
    const oldCreate = background && formProtected(root.querySelector('.board-create')) ? root.querySelector('.board-create') : null;
    const oldManage = background && formProtected(root.querySelector('.board-manage-panel')) ? root.querySelector('.board-manage-panel') : null;
    const toolbar = el('div', 'board-toolbar'), top = el('div', 'board-toolbar-top'), toggle = el('div', 'board-toggle');
    for (const [value, label] of [['priority', 'By priority'], ['topic', 'By topic']]) {
      const b = button(label, mode === value ? 'on' : '', () => { mode = value; filter = 'all'; render(false); }); b.setAttribute('aria-pressed', String(mode === value)); toggle.append(b);
    }
    const add = button('', 'board-add', () => { creating = !creating; render(false); }); add.append(el('span', 'board-add-long', '+ New group'), el('span', 'board-add-short', '+ Group')); top.append(toggle, add); toolbar.append(top);
    if (creating) {
      const form = oldCreate || el('form', 'board-create');
      if (!oldCreate) { const input = el('input'); input.placeholder = 'Group name'; input.setAttribute('aria-label', 'New group name'); const save = el('button', '', 'Save'); save.type = 'submit'; form.append(input, save, button('Cancel', '', () => { creating = false; render(false); })); form.addEventListener('submit', e => { e.preventDefault(); mutate('/boards/groups', 'POST', { name: input.value }, () => { creating = false; }); }); }
      toolbar.append(form);
    }
    if (data) {
      const filters = el('div', 'board-filters');
      const choices = mode === 'priority' ? [['all', 'All'], ...data.groups.map(g => [g.id, `${g.name} (${data.items.filter(i => i.group === g.id).length})`]), ['none', `Ungrouped (${data.items.filter(i => !i.group).length})`]] : [['all', 'All'], ...lanes.map(([id, name]) => [id, `${name} (${data.items.filter(i => i.lane === id).length})`])];
      for (const [value, label] of choices) { const b = button(label, 'board-chip' + (filter === value ? ' on' : ''), () => { filter = value; render(false); }); b.setAttribute('aria-pressed', String(filter === value)); filters.append(b); }
      filters.append(button('Manage groups', 'board-manage', () => { managing = !managing; render(false); })); toolbar.append(filters);
      if (managing) {
        const panel = oldManage || el('div', 'board-manage-panel');
        if (!oldManage) for (const group of data.groups) {
          const form = el('form', 'board-rename'), input = el('input'); input.value = group.name; input.defaultValue = group.name; input.setAttribute('aria-label', `Rename ${group.name}`);
          const save = el('button', '', 'Save'); save.type = 'submit'; form.append(input, save, button('Delete', '', () => mutate('/boards/groups/' + encodeURIComponent(group.id), 'DELETE', {}, () => { if (filter === group.id) filter = 'all'; })));
          form.addEventListener('submit', e => { e.preventDefault(); mutate('/boards/groups/' + encodeURIComponent(group.id), 'PUT', { name: input.value }); }); panel.append(form);
        }
        toolbar.append(panel);
      }
    }
    const nodes = [toolbar];
    if (error) { const alert = el('p', 'board-error', error); alert.setAttribute('role', 'alert'); nodes.push(alert); }
    if (data) {
      if (!data.items.length) nodes.push(el('p', 'board-empty-project', 'No threads in this project yet.'));
      const grid = el('div', 'board-lanes' + (mode === 'topic' ? ' by-topic' : ''));
      const columns = mode === 'priority' ? lanes : [...data.groups.map(g => [g.id, g.name]), ['none', 'Ungrouped']];
      const firstNonempty = columns.find(([id]) => data.items.some(i => (i.group || 'none') === id))?.[0];
      for (const [id, name] of columns) {
        const all = data.items.filter(i => mode === 'priority' ? i.lane === id : (i.group || 'none') === id);
        const items = all.filter(i => filter === 'all' || (mode === 'priority' ? (i.group || 'none') === filter : i.lane === filter));
        const key = mode + ':' + id; if (!(key in expanded)) expanded[key] = mode === 'priority' ? id === 'active' : id === firstNonempty;
        const section = el('section', 'board-lane'), head = el('div', 'board-lane-head');
        const toggleLane = button(expanded[key] ? '⌄' : '›', 'board-chevron', () => { expanded[key] = !expanded[key]; render(false); }); toggleLane.setAttribute('aria-label', name); toggleLane.setAttribute('aria-expanded', String(expanded[key]));
        head.append(toggleLane, el('strong', '', name), el('span', 'board-count', String(items.length))); section.append(head);
        const content = el('div', 'board-lane-content' + (expanded[key] ? ' expanded' : ''));
        if (!items.length) content.append(el('p', 'board-empty', 'No threads'));
        for (const item of items) {
          const card = el('article', 'board-card'); card.append(el('div', 'board-title', item.title));
          const meta = el('div', 'board-meta'); const status = item.needs_you ? 'Needs you' : item.is_stub ? 'Saved for later' : item.stage;
          meta.append(el('span', 'board-pill' + (item.needs_you ? ' warn' : status === 'Building' ? ' blue' : ''), status), el('span', 'board-pill', mode === 'priority' ? (data.groups.find(g => g.id === item.group)?.name || 'Ungrouped') : (lanes.find(l => l[0] === item.lane)?.[1] || item.lane))); card.append(meta);
          const foot = el('div', 'board-foot'), href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.id);
          if (!item.is_stub || item.package_of || item.saving_files) { const a = el('a', '', 'Open →'); a.href = href; foot.append(a); }
          else foot.append(button('Start →', 'board-start', async () => { const current = identity; try { await request('/threads/' + encodeURIComponent(item.id) + '/open', 'POST', {}); if (identity === current) location.href = href; } catch (e) { error = e.message; render(false); } }));
          for (const [field, label, options, value] of [['lane', 'Move', lanes, item.lane], ['group', 'Group', [['', 'Ungrouped'], ...data.groups.map(g => [g.id, g.name])], item.group || '']]) {
            const select = el('select'); select.setAttribute('aria-label', field === 'lane' ? `Move ${item.title} to lane` : `Set group for ${item.title}`);
            const placeholder = el('option', '', label + ' ▾'); placeholder.value = '__choose'; placeholder.disabled = true; placeholder.selected = true; select.append(placeholder);
            for (const [v, t] of options) { const opt = el('option', '', t); opt.value = v; if (v === value) opt.textContent += ' ✓'; select.append(opt); }
            select.value = '__choose'; select.addEventListener('change', () => mutate('/boards/items/' + encodeURIComponent(item.id), 'PUT', { [field]: select.value || null })); foot.append(select);
          }
          card.append(foot); content.append(card);
        }
        section.append(content); grid.append(section);
      }
      nodes.push(grid);
    }
    root.replaceChildren(...nodes);
    if (focused && root.contains(focused)) { focused.focus(); focused.setSelectionRange(...cursor); }
  }
  window.WCProjectBoard = {
    mount(container, context) { const key = JSON.stringify(context); if (root === container && identity && JSON.stringify(identity) === key) return; seq++; root = container; identity = context; data = null; mode = 'priority'; filter = 'all'; expanded = {}; creating = false; managing = false; error = ''; render(false); refresh(); },
    refresh,
    unmount() { if (!root) return; seq++; root.replaceChildren(); root = null; identity = null; data = null; }
  };
})();
