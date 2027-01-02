'use strict';
(() => {
  const lanes = [['active', 'Active'], ['up_next', 'Up next'], ['backlog', 'Backlog'], ['someday', 'Someday']];
  let root, identity, data, seq = 0, mode = 'priority', filter = 'all', expanded = {}, creating = false, managing = false, error = '';
  let searchQuery = '', searchExpanded = {}, quick = false, pickedId = null, gesture = null, deferred = null, searchNode = null, media = null, moveTicket = 0, pickRelease = null;
  const pendingMoves = new Map(), pendingVisibility = new Map(), pendingPickups = new Map();
  let visTicket = 0, refocusVisLane = null, pickedSeen = null;
  let handoffOptionsOpen = false;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  function button(text, cls, action) { const n = el('button', cls, text); n.type = 'button'; n.addEventListener('click', action); return n; }
  async function request(path, method = 'GET', body) {
    const response = await fetch('/wheelchair/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const result = await response.json(); if (!response.ok) { const error = new Error(result.error || 'Request failed'); error.detail = result.detail; throw error; } return result;
  }
  const words = problem => window.WCBoardLinear.words(problem);
  const query = () => new URLSearchParams(identity).toString();
  async function refresh() {
    if (!root) return;
    const ticket = ++seq;
    try { const next = await request('/boards?' + query()); if (!root || ticket !== seq) return; data = next; if (pickedId && !data.items.some(i => i.id === pickedId)) pickedId = null; if (mode === 'priority' && filter !== 'all' && filter !== 'none' && !data.groups.some(g => g.id === filter)) filter = 'all'; redraw(true); }
    catch (e) { if (root && ticket === seq) { error = words(e); redraw(true); } }
  }
  async function mutate(path, method, payload, done) {
    const ticket = seq, current = identity;
    try { await request(path, method, { ...current, ...payload }); if (!root || current !== identity || ticket > seq) return; error = ''; if (done) done(); redraw(false); await refresh(); }
    catch (e) { if (root && current === identity) { error = words(e); redraw(false); } }
  }
  function redraw(background) { if (gesture) { deferred = deferred === false ? false : background; return; } render(background); }
  function flush() { if (deferred !== null) { const b = deferred; deferred = null; render(b); } }
  function placement(item) { return mode === 'topic' ? (item.group || 'none') : item.lane; }
  function status(item) { return item.needs_you ? 'Needs you' : item.is_stub ? 'Saved for later' : item.stage; }
  function pill(item) { const label = status(item); return el('span', 'board-pill' + (item.needs_you ? ' warn' : label === 'Building' ? ' blue' : ''), label); }
  async function move(itemId, field, value, optimistic, seen) {
    if (pendingMoves.has(itemId)) return;
    const item = data.items.find(i => i.id === itemId); if (!item) return;
    const entry = { field, value, prevValue: item[field], ticket: ++moveTicket, optimistic }, current = identity;
    pendingMoves.set(itemId, entry); redraw(false);
    try {
      await request('/boards/items/' + encodeURIComponent(itemId), 'PUT', { ...current, [field]: value, ...(seen ? { seen } : {}) });
      if (!root || identity !== current || pendingMoves.get(itemId) !== entry) return;
      const saved = data.items.find(i => i.id === itemId); if (saved) saved[field] = value;
      pendingMoves.delete(itemId); error = ''; redraw(false); refresh();
    } catch (e) {
      if (!root || identity !== current || pendingMoves.get(itemId) !== entry) return;
      const saved = data.items.find(i => i.id === itemId); if (saved) saved[field] = entry.prevValue;
      pendingMoves.delete(itemId); error = words(e); redraw(false); refresh();
    }
  }
  function focusVisibility(id) {
    if (refocusVisLane !== id) return;
    refocusVisLane = null;
    if (document.activeElement === document.body || !document.activeElement) {
      const input = root.querySelector(`input[data-vis-lane="${id}"]`);
      if (input && !input.disabled) input.focus();
    }
  }
  function focusin(e) { if (e.target.dataset?.visLane !== refocusVisLane) refocusVisLane = null; }
  async function changeVisibility(id, input) {
    if (pendingVisibility.has(id)) return;
    if (document.activeElement === input) refocusVisLane = id;
    const current = identity, entry = { visible: input.checked, ticket: ++visTicket };
    seq++; pendingVisibility.set(id, entry); input.disabled = true; input.parentElement.classList.add('saving'); redraw(true);
    try {
      await request('/boards/lanes/' + encodeURIComponent(id), 'PUT', { ...current, visible: entry.visible });
      if (!root || identity !== current || pendingVisibility.get(id) !== entry) return;
      seq++;
      const visible = new Set(Array.isArray(data.visible_lanes) ? data.visible_lanes : ['active', 'up_next']);
      if (entry.visible) visible.add(id); else visible.delete(id);
      data.visible_lanes = lanes.map(([lane]) => lane).filter(lane => visible.has(lane));
      pendingVisibility.delete(id); error = ''; redraw(true); focusVisibility(id);
      if (!pendingVisibility.size) refresh();
    } catch (e) {
      if (!root || identity !== current || pendingVisibility.get(id) !== entry) return;
      pendingVisibility.delete(id); error = words(e); redraw(true); focusVisibility(id);
    }
  }
  function teardown(clearPicked = true) {
    if (gesture) {
      clearTimeout(gesture.timer); cancelAnimationFrame(gesture.raf); gesture.node.classList.remove('holding', 'dragging');
      gesture.ghost?.remove(); clearTarget();
      window.removeEventListener('pointermove', pointerMove); window.removeEventListener('pointerup', pointerUp); window.removeEventListener('pointercancel', pointerCancel); window.removeEventListener('scroll', updateTarget, true);
      gesture = null;
    }
    if (clearPicked) { clearPickRelease(); pickedId = null; }
  }
  function clearTarget() { root?.querySelectorAll('.drop-target').forEach(n => { n.classList.remove('drop-target'); n.querySelector('.board-drop-cue')?.remove(); }); }
  function updateTarget() {
    if (!gesture?.dragging) return;
    clearTarget(); const lane = document.elementFromPoint(gesture.x, gesture.y)?.closest('.board-lane');
    gesture.target = lane && root.contains(lane) && lane.dataset.colId !== gesture.col ? lane.dataset.colId : null;
    if (gesture.target) { lane.classList.add('drop-target'); lane.querySelector('.board-lane-content').append(el('div', 'board-drop-cue', 'Drop here to move to ' + lane.dataset.colName)); }
  }
  function autoScroll() {
    if (!gesture?.dragging) return;
    const nav = document.querySelector('#app-nav'); const top = nav ? nav.getBoundingClientRect().bottom : (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 64);
    const delta = gesture.y < top + 60 ? -12 : gesture.y > innerHeight - 60 ? 12 : 0;
    if (delta) { window.scrollBy(0, delta); updateTarget(); }
    gesture.raf = requestAnimationFrame(autoScroll);
  }
  function pointerMove(e) {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    gesture.x = e.clientX; gesture.y = e.clientY;
    const distance = Math.hypot(e.clientX - gesture.startX, e.clientY - gesture.startY);
    if (gesture.phone) { if (distance > 10) { teardown(false); flush(); } return; }
    if (!gesture.dragging && distance >= 6) {
      gesture.dragging = true; gesture.node.classList.add('dragging');
      const rect = gesture.node.getBoundingClientRect(); gesture.ghost = gesture.node.cloneNode(true); gesture.ghost.classList.remove('dragging'); gesture.ghost.classList.add('board-drag-ghost'); gesture.ghost.style.width = rect.width + 'px'; document.body.append(gesture.ghost); autoScroll();
    }
    if (gesture.dragging) { gesture.ghost.style.left = (e.clientX + 12) + 'px'; gesture.ghost.style.top = (e.clientY + 12) + 'px'; updateTarget(); }
  }
  function pointerUp(e) {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    const g = gesture; teardown(false);
    if (!g.phone && g.dragging && g.target) { const field = mode === 'topic' ? 'group' : 'lane'; move(g.itemId, field, field === 'group' && g.target === 'none' ? null : g.target, true, g.seen); }
    flush();
  }
  function pointerCancel(e) { if (gesture && e.pointerId === gesture.pointerId) { teardown(false); flush(); } }
  function beginGesture(e, node, itemId, col, phone, placing) {
    if (gesture || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (!phone) e.preventDefault();
    gesture = { node, itemId, col, phone, seen: placing ? pickedSeen : data.items.find(i => i.id === itemId)?.issue?.seen, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY };
    window.addEventListener('pointermove', pointerMove); window.addEventListener('pointerup', pointerUp); window.addEventListener('pointercancel', pointerCancel); window.addEventListener('scroll', updateTarget, true);
    if (phone) {
      node.classList.add('holding'); gesture.timer = setTimeout(() => {
        const g = gesture; if (!g) return; teardown(false);
        if (placing) { const item = data.items.find(i => i.id === g.itemId); clearPickRelease(); pickedId = null; if (item && placement(item) !== g.col) { const field = mode === 'topic' ? 'group' : 'lane'; move(g.itemId, field, field === 'group' && g.col === 'none' ? null : g.col, true, g.seen); } }
        else { pickedId = g.itemId; pickedSeen = g.seen; armPickRelease(g.pointerId); }
        deferred = null; render(true);
      }, 400);
    }
  }
  function keydown(e) { if (e.key === 'Escape' && (gesture || pickedId)) { teardown(); deferred = null; render(true); } }
  function breakpoint() { teardown(); if (quick) { deferred = null; render(true); } }
  function formProtected(node) { return node && [...node.querySelectorAll('input')].some(i => document.activeElement === i || i.value !== i.defaultValue); }
  // Send one change from a card's note. A failure shows above the board, where a refresh keeps it.
  async function act(action, payload, current) {
    if (current !== identity) return;
    try {
      await request('/linear-board/' + action, 'POST', { ...current, ...payload });
      if (current !== identity) return;
      error = '';
    } catch (e) {
      if (current !== identity) return;
      error = words(e);
    }
    redraw(true);
    await refresh();
  }
  // The same control in the redrawn board, so a refresh does not take the keyboard away.
  function refocusControl() {
    const active = document.activeElement;
    if (root.contains(active) && active.matches('.board-linear-options')) {
      return () => root.querySelector('.board-linear-options')?.focus({ preventScroll: true });
    }
    const card = root.contains(active) && active.closest('.board-card');
    const bannerButton = root.contains(active) && active.matches('.board-linear-banner button[data-item-id][data-focus-selector]');
    if (!card && !bannerButton) return null;
    if (bannerButton) {
      const { itemId, focusSelector } = active.dataset;
      return () => {
        const button = root.querySelector(focusSelector);
        if (button?.dataset.itemId === itemId) button.focus({ preventScroll: true });
      };
    }
    const name = node => node.tagName + (node.getAttribute('aria-label') || node.textContent);
    const wanted = name(active);
    return () => [...root.querySelectorAll(`.board-card[data-item-id="${CSS.escape(card.dataset.itemId)}"] :is(a, button, select, [tabindex])`)]
      .find(node => name(node) === wanted)?.focus({ preventScroll: true });
  }
  async function pickupHandoff(item, context, current) {
    if (identity !== current || pendingPickups.get(item.id) === current) return;
    const { id, handoff } = item.issue;
    const checkOnly = handoff.state === 'blocked';
    pendingPickups.set(item.id, current);
    error = '';
    redraw(true);
    try {
      const answer = await context.post('handoff-pickup', {
        issue: id, pickup_id: handoff.pickup_id, ...(checkOnly ? { check_only: true } : {})
      });
      if (identity !== current) return;
      if (!checkOnly) {
        location.href = '/wheelchair/app/thread?id=' + encodeURIComponent(answer.id);
        return;
      }
    } catch (problem) {
      if (identity !== current) return;
      error = words(problem);
    }
    pendingPickups.delete(item.id);
    if (error) redraw(true);
    await refresh();
  }
  function linearContext(item) {
    const current = identity;
    const get = (action, parameters) => request('/linear-board/' + action + '?' + new URLSearchParams({ ...current, ...parameters }));
    const context = {
      act: (action, payload) => act(action, payload, current),
      refresh: () => { if (current === identity) return refresh(); },
      me: data.linear?.me,
      post: (action, payload) => {
        if (current !== identity) throw new Error('This project board is no longer open.');
        return request('/linear-board/' + action, 'POST', { ...current, ...payload });
      },
      search: text => get('issues', { text }),
      people: issue => get('people', { issue }),
      settings: () => get('settings'),
      description: async id => {
        const answer = await request('/threads/' + encodeURIComponent(id) + '/chat');
        return answer.thread.stub_text ?? answer.thread.context ?? '';
      }
    };
    if (item) {
      context.pickupPending = pendingPickups.get(item.id) === current;
      context.pickup = () => pickupHandoff(item, context, current);
    }
    return context;
  }
  function buildCard(item, id) {
          const card = el('article', 'board-card' + (pendingMoves.has(item.id) ? ' saving' : '') + (item.issue?.status === 'deleted' || (item.issue?.waiting && item.issue.status !== 'creating') || item.create_failed || (item.issue?.problem && item.issue.problem.kind !== 'taken') ? ' board-linear-attention' : '')); card.dataset.itemId = item.id; card.dataset.colId = id;
          card.addEventListener('pointerdown', e => { if (!quick || pendingMoves.has(item.id) || (media.matches && pickedId)) return; beginGesture(e, card, item.id, id, media.matches, false); });
          if (quick) { card.append(el('span', 'board-grip', '⠿'), el('div', 'board-title', item.title), pill(item)); return card; }
          card.append(el('div', 'board-title', item.title));
          const meta = el('div', 'board-meta'); const status = item.needs_you ? 'Needs you' : item.is_stub ? 'Saved for later' : item.stage;
          meta.append(el('span', 'board-pill' + (item.needs_you ? ' warn' : status === 'Building' ? ' blue' : ''), status));
          meta.append(el('span', 'board-pill', mode === 'priority' ? (data.groups.find(g => g.id === item.group)?.name || 'Ungrouped') : (lanes.find(l => l[0] === item.lane)?.[1] || item.lane))); card.append(meta);
          const context = linearContext(item);
          if (item.issue) card.append(window.WCBoardLinear.issuePart(item, opener => window.WCBoardLinear.unlink(item, context, opener), context));
          if (item.create_failed) card.append(window.WCBoardLinear.failed(item, context));
          const href = item.is_issue ? '/wheelchair/app/new?' + new URLSearchParams({ ...identity, linear_issue: item.issue.id }) : '/wheelchair/app/thread?id=' + encodeURIComponent(item.id);
          const foot = el('div', 'board-foot');
          const a = el('a', '', item.is_issue ? 'Start →' : 'Open →');
          a.href = href;
          a.dataset.itemId = item.id;
          a.dataset.focusSelector = '.board-foot a';
          if (window.WCBoardLinear.handoffPart(card, meta, item, context, a)) return card;
          if (item.is_issue && item.issue.assignee && !item.issue.assignee.me) {
            a.addEventListener('click', event => {
              event.preventDefault();
              window.WCBoardLinear.takeOn({
                title: `Take on ${item.issue.identifier}?`,
                text: `${item.issue.assignee.name} has this issue. It becomes yours when you start the new thread. Nothing changes in Linear yet.`,
                opener: a,
                proceed: () => { location.href = href; }
              });
            });
          }
          foot.append(a);
          for (const [field, label, options, value] of [['lane', 'Move', lanes, item.lane], ['group', 'Group', [['', 'Ungrouped'], ...data.groups.map(g => [g.id, g.name])], item.group || '']]) {
            const control = el('div', 'board-select board-select-' + field);
            const select = el('select'); select.setAttribute('aria-label', field === 'lane' ? `Move ${item.title} to lane` : `Set group for ${item.title}`);
            const placeholder = el('option', '', label); placeholder.value = '__choose'; placeholder.disabled = true; placeholder.selected = true; select.append(placeholder);
            for (const [v, t] of options) { const opt = el('option', '', t); opt.value = v; if (v === value) opt.textContent += ' ✓'; select.append(opt); }
            select.value = '__choose';
            select.disabled = pendingMoves.has(item.id);
            let seen;
            select.addEventListener('pointerdown', () => { seen = item.issue?.seen; });
            select.addEventListener('focus', () => { seen = item.issue?.seen; });
            select.addEventListener('change', () => move(item.id, field, select.value || null, false, seen));
            control.append(select); foot.append(control);
          }
          if (data.linear?.on) { const menu = window.WCBoardLinear.menu(item, context); if (menu) foot.append(menu); }
          card.append(foot); return card;
  }
  function render(background) {
    if (!root) return;
    const focused = root.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' ? document.activeElement : null;
    const focusedVisLane = root.contains(document.activeElement) ? (document.activeElement.dataset?.visLane || null) : null;
    const cursor = focused && focused.type !== 'checkbox' && typeof focused.selectionStart === 'number' ? [focused.selectionStart, focused.selectionEnd] : null;
    const oldCreate = background && formProtected(root.querySelector('.board-create')) ? root.querySelector('.board-create') : null;
    const oldManage = background && formProtected(root.querySelector('.board-manage-panel')) ? root.querySelector('.board-manage-panel') : null;
    if (data) for (const [id, pending] of pendingMoves) { const item = data.items.find(i => i.id === id); if (item && pending.optimistic) item[pending.field] = pending.value; }
    const toolbar = el('div', 'board-toolbar'), top = el('div', 'board-toolbar-top'), toggle = el('div', 'board-toggle');
    for (const [value, label] of [['priority', 'By priority'], ['topic', 'By topic']]) {
      const b = button(label, mode === value ? 'on' : '', () => { teardown(); deferred = null; mode = value; filter = 'all'; render(false); }); b.setAttribute('aria-pressed', String(mode === value)); toggle.append(b);
    }
    const add = button('', 'board-add', () => { creating = !creating; render(false); }); add.append(el('span', 'board-add-long', '+ New group'), el('span', 'board-add-short', '+ Group')); if (!searchNode) {
      searchNode = el('div', 'board-search'); const icon = el('span', 'board-search-icon', '⌕'), input = el('input'); input.type = 'text'; input.placeholder = 'Search threads…'; input.setAttribute('aria-label', 'Search threads');
      const clear = button('×', 'board-search-clear', () => { searchQuery = ''; searchExpanded = {}; input.value = ''; clear.hidden = true; render(true); input.focus(); }); clear.setAttribute('aria-label', 'Clear search'); clear.hidden = true;
      input.addEventListener('input', () => { const before = searchQuery.trim(); searchQuery = input.value; if (before !== searchQuery.trim() || !searchQuery.trim()) searchExpanded = {}; clear.hidden = !searchQuery; render(true); }); searchNode.append(icon, input, clear);
    }
    const qm = button('Quick manage', 'board-quick-toggle', () => { teardown(); deferred = null; quick = !quick; if (quick) { filter = 'all'; managing = false; } render(false); }); qm.setAttribute('aria-pressed', String(quick));
    top.append(toggle, searchNode, qm, add);
    if (data?.items.some(item => item.issue?.handoff) && !quick && !managing && filter === 'all' && !searchQuery) {
      const options = button(handoffOptionsOpen ? 'Fewer options' : 'Board options', 'board-linear-options', () => {
        handoffOptionsOpen = !handoffOptionsOpen;
        render(true);
      });
      options.setAttribute('aria-expanded', String(handoffOptionsOpen));
      toolbar.classList.toggle('board-linear-compact', !handoffOptionsOpen);
      top.append(options);
    }
    toolbar.append(top);
    if (creating) {
      const form = oldCreate || el('form', 'board-create');
      if (!oldCreate) { const input = el('input'); input.placeholder = 'Group name'; input.setAttribute('aria-label', 'New group name'); const save = el('button', '', 'Save'); save.type = 'submit'; form.append(input, save, button('Cancel', '', () => { creating = false; render(false); })); form.addEventListener('submit', e => { e.preventDefault(); mutate('/boards/groups', 'POST', { name: input.value }, () => { creating = false; }); }); }
      toolbar.append(form);
    }
    if (data && !quick) {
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
    root.classList.toggle('quick-manage', quick);
    const nodes = [toolbar];
    const banner = window.WCBoardLinear.banner(data?.linear, identity, data?.items || [], data?.linear?.on ? linearContext() : null);
    if (banner) nodes.push(banner);
    const handoffBanner = !quick && window.WCBoardLinear.handoffBanner(data?.items || []);
    if (handoffBanner) nodes.push(handoffBanner);
    if (searchNode) { const input = searchNode.querySelector('input'); input.placeholder = data?.linear?.on ? 'Search threads and issues…' : 'Search threads…'; }
    const picked = data && data.items.find(i => i.id === pickedId);
    if (quick && picked) { const bar = el('div', 'board-picked-bar'); bar.append(el('div', 'board-picked-label', 'Selected to move')); const selected = button('', 'board-picked-card', e => { if (pickRelease && e.detail !== 0) return; clearPickRelease(); pickedId = null; render(true); }); selected.addEventListener('pointerdown', e => { if (pickRelease && (pickRelease.ended || e.pointerId !== pickRelease.pointerId)) clearPickRelease(); }); selected.append(el('span', 'board-title', picked.title), pill(picked), el('span', 'board-picked-cue', `Tap to cancel · Hold a ${mode === 'topic' ? 'group' : 'lane'} to place`)); bar.append(selected); nodes.push(bar); }
    if (quick) { const noun = mode === 'topic' ? 'group' : 'lane'; const hint = media.matches ? (picked ? `Hold a ${noun} to place the selected card there.` : `Hold a card to pick it, then hold a ${noun} to place it.`) : `Drag a thread to another ${noun} to move it.`; nodes.push(el('p', 'board-qm-hint', hint)); }
    if (error) { const alert = el('p', 'board-error', error); alert.setAttribute('role', 'alert'); nodes.push(alert); }
    if (data) {
      if (!data.items.length) nodes.push(el('p', 'board-empty-project', 'No threads in this project yet.'));
      const grid = el('div', 'board-lanes' + (mode === 'topic' ? ' by-topic' : ''));
      const columns = mode === 'priority' ? lanes : [...data.groups.map(g => [g.id, g.name]), ['none', 'Ungrouped']];
      const firstNonempty = columns.find(([id]) => data.items.some(i => (i.group || 'none') === id))?.[0];
      for (const [id, name] of columns) {
        const all = data.items.filter(i => mode === 'priority' ? i.lane === id : (i.group || 'none') === id);
        const q = searchQuery.trim().toLowerCase();
        const items = all.filter(i => i.id !== pickedId && (filter === 'all' || (mode === 'priority' ? (i.group || 'none') === filter : i.lane === filter)) && (!q || [i.title, data.groups.find(g => g.id === i.group)?.name || 'Ungrouped', lanes.find(l => l[0] === i.lane)?.[1] || i.lane, status(i), i.issue?.identifier, i.issue?.assignee?.name, i.issue?.assignee?.me ? 'You' : ''].some(v => String(v || '').toLowerCase().includes(q))));
        const key = mode + ':' + id; if (!(key in expanded)) expanded[key] = mode === 'priority' ? id === 'active' : id === firstNonempty;
        const open = media.matches && q ? (key in searchExpanded ? searchExpanded[key] : items.length > 0) : expanded[key];
        const section = el('section', 'board-lane'); section.dataset.colId = id; section.dataset.colName = name;
        section.addEventListener('contextmenu', e => { if (quick && media.matches) e.preventDefault(); });
        section.addEventListener('pointerdown', e => { if (quick && media.matches && pickedId && !e.target.closest('.board-chevron, .board-lane-vis')) beginGesture(e, section, pickedId, id, true, true); });
        const head = el('div', 'board-lane-head');
        const toggleLane = button('', 'board-chevron', () => {
          const next = content.classList.toggle('expanded');
          if (media.matches && q) searchExpanded[key] = next;
          else expanded[key] = next;
          toggleLane.setAttribute('aria-expanded', String(next));
        });
        const chevron = el('span', 'project-chevron');
        chevron.setAttribute('aria-hidden', 'true');
        toggleLane.append(chevron);
        toggleLane.setAttribute('aria-label', name);
        toggleLane.setAttribute('aria-expanded', String(open));
        head.append(toggleLane, el('strong', '', name)); if (picked) head.append(el('span', 'board-place-badge', 'Hold to place')); head.append(el('span', 'board-count', String(items.length)));
        if (mode === 'priority' && !quick) {
          const label = el('label', 'board-lane-vis' + (pendingVisibility.has(id) ? ' saving' : '')), input = el('input');
          input.type = 'checkbox'; input.dataset.visLane = id; input.setAttribute('aria-label', `Show ${name} in threads list`);
          input.checked = pendingVisibility.has(id) ? pendingVisibility.get(id).visible : (Array.isArray(data.visible_lanes) ? data.visible_lanes.includes(id) : (id === 'active' || id === 'up_next'));
          input.disabled = pendingVisibility.has(id); input.addEventListener('change', () => changeVisibility(id, input));
          label.append(input, document.createTextNode('Show in list')); head.append(label);
        }
        section.append(head);
        const group = mode === 'topic' && data.linear?.on && data.groups.find(g => g.id === id);
        if (group?.missing_everywhere) section.append(el('p', 'board-linear-group-note', 'On this board only · no matching Linear label'));
        else if (group?.missing_label_in?.length) section.append(el('p', 'board-linear-group-note', 'No matching Linear label in ' + group.missing_label_in.join(', '))); 
        const content = el('div', 'board-lane-content' + (open ? ' expanded' : ''));
        const afterLane = [];
        if (!items.length) content.append(el('p', 'board-empty', q ? 'No matching threads' : data.linear?.on ? 'No threads or issues' : 'No threads'));
        for (const item of items) {
          content.append(buildCard(item, id));
          const fallback = !quick && window.WCBoardLinear.handoffFallback(item.issue);
          if (!fallback) continue;
          if (mode === 'priority' && id === 'active') afterLane.push(fallback);
          else content.append(fallback);
        }
        section.append(content); grid.append(section, ...afterLane);
      }
      nodes.push(grid);
    }
    const refocus = refocusControl();
    root.replaceChildren(...nodes);
    refocus?.();
    if (focused && root.contains(focused)) { focused.focus(); if (cursor) focused.setSelectionRange(...cursor); }
    if (focusedVisLane) { const input = root.querySelector(`input[data-vis-lane="${focusedVisLane}"]`); if (input && !input.disabled) input.focus(); }
  }
  function clearPickRelease() { if (!pickRelease) return; clearTimeout(pickRelease.timer); window.removeEventListener('pointerup', pickRelease.end, true); window.removeEventListener('pointercancel', pickRelease.end, true); pickRelease = null; }
  function armPickRelease(pointerId) { clearPickRelease(); const state = { pointerId, ended: false, timer: 0, end(e) { if (e.pointerId !== pointerId) return; state.ended = true; window.removeEventListener('pointerup', state.end, true); window.removeEventListener('pointercancel', state.end, true); state.timer = setTimeout(() => { if (pickRelease === state) pickRelease = null; }, 400); } }; pickRelease = state; window.addEventListener('pointerup', state.end, true); window.addEventListener('pointercancel', state.end, true); }
  window.WCProjectBoard = {
    mount(container, context) { const key = JSON.stringify(context); if (root === container && identity && JSON.stringify(identity) === key) return; window.WCBoardLinear.dismissDialog(); teardown(); root?.removeEventListener('focusin', focusin); if (media) media.removeEventListener('change', breakpoint); window.removeEventListener('keydown', keydown); pendingMoves.clear(); pendingVisibility.clear(); pendingPickups.clear(); handoffOptionsOpen = false; visTicket = 0; refocusVisLane = null; deferred = null; searchNode = null; searchQuery = ''; searchExpanded = {}; quick = false; media = matchMedia('(max-width: 600px)'); media.addEventListener('change', breakpoint); window.addEventListener('keydown', keydown); seq++; root = container; root.addEventListener('focusin', focusin); identity = context; data = null; mode = 'priority'; filter = 'all'; expanded = {}; creating = false; managing = false; error = ''; render(false); refresh(); },
    refresh,
    unmount() { if (!root) return; window.WCBoardLinear.dismissDialog(); teardown(); root.removeEventListener('focusin', focusin); media?.removeEventListener('change', breakpoint); window.removeEventListener('keydown', keydown); pendingMoves.clear(); pendingVisibility.clear(); pendingPickups.clear(); visTicket = 0; refocusVisLane = null; deferred = null; searchNode = null; searchQuery = ''; searchExpanded = {}; quick = false; seq++; root.replaceChildren(); root.classList.remove('quick-manage'); root = null; identity = null; data = null; }
  };
})();
