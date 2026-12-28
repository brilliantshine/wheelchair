'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const button = (text, fn, cls = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; };
  let data = { leads: [], machines: [] }, threads = [], term = null, termName = null, archivedOpen = false, showFinished = false, pathObserver = null, redrawPaths = null, pop = null, infoOpen = false, redrawPop = null, popKeep = null, placePopNow = null, deckNow = [], lastLead = null, popTop = null, selectedPackageItem = null;
  const restartStates = new Map(), successionPage = new Map();
  const RESTART_STORAGE_KEY = 'wheelchair.agents.restartStates';
  function saveRestartStates() {
    const out = {};
    for (const [threadId, s] of restartStates.entries()) {
      if ((s.phase !== 'pending' && s.phase !== 'failed') || !s.attemptId || !s.expectedLead) continue;
      out[threadId] = {
        phase: s.phase,
        expectedLead: s.expectedLead,
        selectedReplacement: s.selectedReplacement || null,
        attemptId: s.attemptId,
        error: s.error || '',
        recovery: Boolean(s.recovery),
      };
    }
    try {
      if (Object.keys(out).length) sessionStorage.setItem(RESTART_STORAGE_KEY, JSON.stringify(out));
      else sessionStorage.removeItem(RESTART_STORAGE_KEY);
    } catch (_) {}
  }
  function loadRestartStates() {
    let raw = null;
    try { raw = JSON.parse(sessionStorage.getItem(RESTART_STORAGE_KEY) || 'null'); } catch (_) { raw = null; }
    if (!raw || typeof raw !== 'object') return;
    for (const [threadId, s] of Object.entries(raw)) {
      if (!s || typeof s !== 'object') continue;
      if (s.phase !== 'pending' && s.phase !== 'failed') continue;
      if (typeof s.attemptId !== 'string' || !s.attemptId || typeof s.expectedLead !== 'string' || !s.expectedLead) continue;
      restartStates.set(threadId, {
        phase: s.phase,
        expectedLead: s.expectedLead,
        selectedReplacement: typeof s.selectedReplacement === 'string' && s.selectedReplacement ? s.selectedReplacement : null,
        attemptId: s.attemptId,
        error: typeof s.error === 'string' ? s.error : '',
        recovery: Boolean(s.recovery),
        inFlight: false,
        needsRetry: s.phase === 'pending',
        retryTimer: null,
      });
    }
  }
  loadRestartStates();
  const newAttemptId = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `att-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const isSameSelection = (threadId, expectedLead, replacement = null) => {
    const u = new URL(location.href);
    const agent = u.searchParams.get('agent');
    return u.searchParams.get('lead') === threadId
      && (agent === expectedLead || (replacement && agent === replacement))
      && !u.searchParams.get('internal')
      && !selectedPackageItem;
  };
  window.addEventListener('resize', () => redrawPaths?.());
  const agentsView = document.querySelector('.agents-view');
  window.WCEdgeTabs.bind({ button: 'agents-list-collapse', target: agentsView, collapsedClass: 'list-collapsed', storageKey: 'wheelchair.agents.listCollapsed', label: 'the leads list' });
  window.WCEdgeTabs.bind({ button: 'agents-side-collapse', target: agentsView, collapsedClass: 'side-collapsed', storageKey: 'wheelchair.agents.sideCollapsed', label: 'the agent details panel' });
  const panel = $('agents-terminal');
  const wideQuery = matchMedia('(min-width: 900px)');
  const phone = () => !wideQuery.matches;
  let view = null, active = new Map(), pending = false, gesture = null, syncTreeMode = null;
  wideQuery.addEventListener('change', () => { syncTreeMode?.(); render(); });
  function terminalSpace() { document.documentElement.style.setProperty('--agents-terminal-height', !panel.hidden && !panel.classList.contains('full') ? `${panel.getBoundingClientRect().height}px` : '0px'); }
  new ResizeObserver(terminalSpace).observe(panel);
  new MutationObserver(terminalSpace).observe(panel, { attributes: true, attributeFilter: ['hidden', 'class'] });
  const end = e => { if (!active.has(e.pointerId)) return; active.delete(e.pointerId); if (!active.size) { document.querySelector('.agents-tree')?.classList.remove('dragging'); const g = gesture; setTimeout(() => { if (gesture === g) gesture = null; if (pending && !active.size) { pending=false; render(); } }, 0); } };
  window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  function treeView(tree, main, lead, content, sizer, label) {
    let zoom = view?.lead === lead ? view.zoom : 1;
    const measure = () => { sizer.style.width = `${content.offsetWidth * zoom}px`; sizer.style.height = `${content.offsetHeight * zoom}px`; content.style.transform = `scale(${zoom})`; label.textContent = `${Math.round(zoom * 100)}%`; };
    const save = () => { view = { lead, zoom, left: tree.scrollLeft, top: tree.scrollTop, mainTop: main.scrollTop }; };
    const setZoom = (next, x, y) => { const old = zoom, oldOffset = Math.max(0, (tree.clientWidth - content.offsetWidth * old) / 2); const padTop = parseFloat(getComputedStyle(tree).paddingTop) || 0; const tx = (tree.scrollLeft + x - oldOffset) / old, ty = (tree.scrollTop + y - padTop) / old; zoom = Math.max(.2, Math.min(2, next)); measure(); const offset = Math.max(0, (tree.clientWidth - content.offsetWidth * zoom) / 2); tree.scrollLeft = tx * zoom + offset - x; tree.scrollTop = ty * zoom + padTop - y; save(); };
    const full = () => { zoom = 1; measure(); tree.scrollTop = 0; const box = content.querySelector('.agents-box'); tree.scrollLeft = content.classList.contains('agents-succession-content') ? Math.max(0, (content.offsetWidth - tree.clientWidth) / 2) : Math.max(0, (box.getBoundingClientRect().left - content.getBoundingClientRect().left) + box.offsetWidth / 2 - tree.clientWidth / 2); save(); };
    const fit = () => { zoom = Math.max(.2, Math.min(1, (tree.clientWidth - 16) / content.offsetWidth, (tree.clientHeight - 16) / content.offsetHeight)); measure(); tree.scrollTop = 0; tree.scrollLeft = Math.max(0, (content.offsetWidth * zoom - tree.clientWidth) / 2); save(); };
    const restore = () => { measure(); if (view?.lead === lead) { tree.scrollLeft = view.left; tree.scrollTop = view.top; main.scrollTop = view.mainTop; } else full(); };
    restore();
    tree.addEventListener('scroll', save); main.addEventListener('scroll', save);
    tree.addEventListener('wheel', e => { if (phone() || !e.ctrlKey) return; e.preventDefault(); const r = tree.getBoundingClientRect(); setZoom(zoom * Math.exp(-e.deltaY * .01), e.clientX-r.left, e.clientY-r.top); }, { passive: false });
    tree.addEventListener('pointerdown', e => { if (phone() || (e.pointerType === 'mouse' && e.button !== 0)) return; active.set(e.pointerId, { x:e.clientX, y:e.clientY }); if (active.size === 1) gesture = { x:e.clientX, y:e.clientY, left:tree.scrollLeft, top:tree.scrollTop, dragged:false, pinch:false }; else if (active.size === 2) { gesture.pinch = gesture.dragged = true; const [a,b] = [...active.values()]; gesture.distance = Math.hypot(a.x-b.x,a.y-b.y); } });
    tree.addEventListener('pointermove', e => { if (!active.has(e.pointerId) || !gesture) return; active.set(e.pointerId, { x:e.clientX, y:e.clientY }); if (gesture.pinch && active.size >= 2) { const [a,b] = [...active.values()], distance = Math.hypot(a.x-b.x,a.y-b.y), r = tree.getBoundingClientRect(); if (gesture.distance) setZoom(zoom * distance / gesture.distance, (a.x+b.x)/2-r.left, (a.y+b.y)/2-r.top); gesture.distance = distance; } else if (!gesture.pinch) { const dx=e.clientX-gesture.x, dy=e.clientY-gesture.y; if (!gesture.dragged && Math.hypot(dx,dy)>5) { gesture.dragged=true; tree.setPointerCapture(e.pointerId); tree.classList.add('dragging'); } if (gesture.dragged) { tree.scrollLeft=gesture.left-dx; tree.scrollTop=gesture.top-dy; } } });
    tree.addEventListener('click', e => { if (gesture?.dragged) { e.preventDefault(); e.stopPropagation(); } }, true);
    return { step: factor => setZoom(zoom * factor, tree.clientWidth/2, tree.clientHeight/2), fit, full, restore };
  }
  function options(node) { return { base: `/wheelchair/api/sessions/${encodeURIComponent(node.name)}`, paneField: 'pane', history: 2000, label: node.display_title || node.role, onStatus: (text) => { $('agents-terminal-status').textContent = text; } }; }
  function closeTerm() { if (term) term.destroy(); term = null; termName = null; window.agentsTermView = null; panel.hidden = true; panel.classList.remove('full'); requestAnimationFrame(() => redrawPaths?.()); }
  function openTerm(node) { closeTerm(); panel.hidden = false; $('agents-terminal-title').textContent = node.display_title || node.role; term = window.TermView.mount($('agents-terminal-view'), options(node)); window.agentsTermView = term; termName = node.name; $('agents-terminal-switch').replaceChildren(term.switchEl); requestAnimationFrame(() => redrawPaths?.()); }
  $('agents-close').onclick = closeTerm;
  $('agents-full').onclick = () => panel.classList.toggle('full');
  $('agents-pop').onclick = () => { if (termName) window.open(`/wheelchair/app/terminal?name=${encodeURIComponent(termName)}`, '_blank'); closeTerm(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && panel.classList.contains('full')) panel.classList.remove('full'); requestAnimationFrame(() => redrawPaths?.()); });
  const maxTerminalHeight = () => {
    const cap = parseFloat(getComputedStyle(panel).maxHeight);
    return Number.isFinite(cap) && cap > 0 ? cap : Math.max(0, innerHeight - 212);
  };
  try { const h = Number(localStorage.getItem('agents-terminal-height')); if (h >= 150) panel.style.height = `${h}px`; } catch (_) {}
  $('agents-resize').onpointerdown = e => { if (maxTerminalHeight() < 150) return; const y = e.clientY, h = panel.getBoundingClientRect().height; e.target.setPointerCapture(e.pointerId); e.target.onpointermove = ev => { panel.style.height = `${Math.max(150, Math.min(maxTerminalHeight(), h + y - ev.clientY))}px`; }; e.target.onpointerup = ev => { e.target.onpointermove = null; try { localStorage.setItem('agents-terminal-height', String(parseInt(panel.style.height, 10))); } catch (_) {} }; };
  $('brief-close').onclick = () => $('brief-dialog').close();
  const packageItemKey = item => item?.item_id ?? item?.thread_id ?? item?.title ?? null;
  function go(lead, agent, internal) { selectedPackageItem = null; pending = false; const u = new URL(location.href); u.hash = ''; if (lead) u.searchParams.set('lead', lead); else u.searchParams.delete('lead'); if (agent) u.searchParams.set('agent', agent); else u.searchParams.delete('agent'); if (internal) u.searchParams.set('internal', internal); else u.searchParams.delete('internal'); history.pushState(null, '', u); render(); }
  function renderPackageDetails(side, item) {
    side.dataset.packageItem = packageItemKey(item) ?? '';
    delete side.dataset.agent;
    delete side.dataset.internal;
    side.replaceChildren(
      el('div', 'agents-role', 'Package item'),
      el('h2', '', item.title),
      el('p', 'agents-side-status', itemLabel(item))
    );
  }
  function selectPackageItem(leadId, tree, root, card, item) {
    const itemId = packageItemKey(item);
    if (itemId == null) return;
    selectedPackageItem = { leadId, itemId };
    pending = false;
    const u = new URL(location.href);
    u.hash = '';
    if (u.searchParams.has('agent') || u.searchParams.has('internal')) {
      u.searchParams.delete('agent');
      u.searchParams.delete('internal');
      history.replaceState(null, '', u);
    }
    if (term) closeTerm();
    tree.querySelectorAll('.agents-box.selected').forEach(n => n.classList.remove('selected'));
    card.classList.add('selected');
    root.className = 'agents-layout has-lead package-item-selected';
    const side = root.querySelector('.agents-side');
    if (side) renderPackageDetails(side, item);
  }
  window.addEventListener('popstate', () => { if (window.WCImagePopup?.active()) return; selectedPackageItem = null; render(); });
  window.addEventListener('scroll', e => { if (e.target?.closest?.('.deck-pop')) return; placePopNow?.(); }, true); window.addEventListener('resize', () => placePopNow?.());
  document.addEventListener('click', e => {
    const inside = sel => e.composedPath().some(n => n.matches?.(sel));
    if (pop && !inside('.deck-pop, .agents-deck')) { pop = null; redrawPop?.(); }
    if (infoOpen && !inside('.agents-info, .agents-info-btn')) { infoOpen = false; const box = document.querySelector('.agents-info'); if (box) box.hidden = true; document.querySelector('.agents-info-btn')?.setAttribute('aria-expanded', 'false'); }
  });
  document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if (pop) { pop = null; redrawPop?.(); } if (infoOpen) { infoOpen = false; const box = document.querySelector('.agents-info'); if (box) box.hidden = true; document.querySelector('.agents-info-btn')?.setAttribute('aria-expanded', 'false'); } });
  function nodes(node) { return node ? [node, ...(node.children || []).flatMap(nodes)] : []; }
  function itemLabel(item) { return item.state === 'waiting' ? 'Waiting on #' + item.waiting_on : ({not_started:'Not started', stopped:'Stopped', merged:'Merged', archived:'Archived', away:'On another machine', open: ({idea:'Idea', planning:'Planning', review:'Review', ready:'Ready to build', building:'Building', verifying:'Verifying', verified:'Verified', awaiting_done:'Awaiting Done', done:'Done', merged:'Merged'})[item.stage] || item.stage || 'Not started'})[item.state] || item.state; }
  function status(node) { if (node.status === 'waiting' && node.waiting_kind === 'start_problem' && node.waiting_reason) return node.waiting_reason; return ({ working: node.activity?.current?.native ? node.activity.current.label.split(' · ')[0] : 'Working', waiting: node.waiting_on?.label || 'Waiting', 'not-started': 'Not started', finished: 'Finished', superseded: 'Superseded', idle: 'Idle', 'needs-you': 'Needs you' })[node.state] || 'Idle'; }
  function duration(node) { let start, end = Date.now(), word; if (node.state === 'finished') { start = node.created_at; end = Date.parse(node.ended_at); word = 'Ran'; } else if (node.state === 'working') { start = node.turn_started_at || node.created_at; word = 'Working for'; } else { start = node.turn_ended_at; word = 'Idle for'; } const t = Date.parse(start); if (!Number.isFinite(t) || !Number.isFinite(end)) return ''; const mins = Math.max(0, Math.floor((end - t) / 60000)); return `${word} ${mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`}`; }
  function agentCount(n) { return `${n} ${n === 1 ? 'agent' : 'agents'}`; }
  const isInternal = n => n?.kind === 'internal';
  const deckMember = node => isInternal(node) ? `internal:${node.key}` : node.name;
  const INTERNAL_STATUS = { working: 'Working', finished: 'Finished', unknown: 'No status reported' };
  const internalStatus = node => Object.hasOwn(INTERNAL_STATUS, node.status) ? node.status : 'unknown';
  function internalTile(node, lead, selected) {
    const state = internalStatus(node);
    const tile = button('', () => go(lead.thread_id, null, node.key),
      `agents-box agents-internal${selected ? ' selected' : ''} state-${state}`);
    tile.dataset.internal = node.key;
    const statusLine = el('div', 'agents-status');
    statusLine.append(el('span', 'agents-dot'), document.createTextNode(INTERNAL_STATUS[state]));
    tile.append(el('div', 'agents-role', 'Internal'),
      el('strong', 'agents-box-title', node.title || 'Internal agent'), statusLine);
    return tile;
  }
  function internalDetails(side, child, lead) {
    side.dataset.internal = child.key;
    side.append(button(`‹ ${lead.lead_name || 'Lead'}`, () => go(lead.thread_id), 'agents-back'),
      el('div', 'agents-role', 'Internal'), el('h2', '', child.title || 'Internal agent'),
      el('p', 'agents-muted', lead.machine || ''));
    const started = Date.parse(child.started_at);
    if (child.status === 'working' && Number.isFinite(started)) {
      const mins = Math.max(0, Math.floor((Date.now() - started) / 60000));
      const elapsed = mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
      side.append(el('p', 'agents-muted', `Working for ${elapsed}`));
    }
    const owner = nodes(lead.session).find(n => (n.children || []).includes(child));
    const label = owner?.name === lead.session.name ? 'Lead' : owner?.display_title || owner?.role || 'its parent';
    side.append(el('p', 'agents-side-status', INTERNAL_STATUS[internalStatus(child)]),
      el('p', 'agents-internal-note', `Started by ${label} and runs inside its session. There is no terminal to open.`));
  }
  function leadAgentCount(c = {}, session) { const total = c.total || 0, unknown = nodes(session).filter(n => isInternal(n) && n.status === 'unknown').length, active = Math.max(0, total - (c.finished || 0) - unknown); return `${active}/${total} ${total === 1 ? 'agent' : 'agents'}`; }
  function counts(lead) { const c = lead.counts || {}; const parts = [agentCount(c.total || 0)]; for (const [k, label] of [['working','working'], ['waiting', lead.session?.state === 'needs-you' ? 'waiting on another agent or you' : 'waiting on another agent'], ['not_started','not started'], ['finished','finished'], ['superseded','superseded'], ['idle','idle']]) if (k === 'finished' ? c[k] - (c.superseded || 0) > 0 : c[k]) parts.push(`${k === 'finished' ? c[k] - (c.superseded || 0) : c[k]} ${label}`); return parts.join(' · '); }
  const svgNS = 'http://www.w3.org/2000/svg';
  function roleShort(role) { const short = { lead: 'L', 'sub-lead': 'SL', worker: 'W', mapper: 'M', designer: 'D', verifier: 'V', reviewer: 'R', researcher: 'RS' }; return Object.hasOwn(short, role) ? short[role] : (typeof role === 'string' && role ? role[0].toUpperCase() : 'A'); }
  function svg(tag, attrs = {}, text) { const n = document.createElementNS(svgNS, tag); for (const [k,v] of Object.entries(attrs)) n.setAttribute(k, v); if (text !== undefined) n.textContent = text; return n; }
  function clock(at) { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; }
  function seconds(since) { const t = Date.parse(since); return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now()-t)/1000)) : 0; }
  function timer(n) { return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`; }
  function questionPanel(q, lead, all, asker) {
    const box = el('div','agents-insight agents-question'); const find = name => all.find(n => n.name === name); const describe = name => name === lead.session.name ? (lead.lead_name || 'Lead') : (find(name)?.role ? `the ${find(name).role}` : name);
    box.append(el('strong','',`Asked ${describe(q.to)} at ${clock(q.asked_at)}`));
    for (let i = 0; i < (q.trail || []).length; i++) { const hop = q.trail[i]; const to = q.trail[i+1]?.who || lead.session.name; if (hop.who === asker || hop.who === lead.session.name || i === 0) continue; box.append(el('span','',`${describe(hop.who).replace(/^./, c => c.toUpperCase())} passed it to ${describe(to)}: ${hop.text}`)); }
    if (q.card_id) { box.append(el('span','',`${lead.lead_name || 'Lead'} is asking you in the thread`)); const a = el('a','','Go to the question'); a.href = `/wheelchair/app/thread?id=${encodeURIComponent(lead.thread_id)}#card-${encodeURIComponent(q.card_id)}`; box.append(a); } return box;
  }
  function activityPanel(node, lead, all) {
    const activity = node.activity || {}, counts = activity.counts || {}, current = activity.current;
    const insight = node.question ? questionPanel(node.question, lead, all, node.name) : null; const fragment = document.createDocumentFragment();
    if (current?.native) fragment.append(el('p', 'agents-current', current.label));
    const figure = el('figure','agents-activity'); const map = svg('svg',{viewBox:'0 0 320 275',role:'img','aria-label':'Activity map'}); const parent = all.find(n => (n.children || []).includes(node)); const starter = node.name === lead.session.name ? 'You' : (parent?.role || 'Lead').replace(/^./, c => c.toUpperCase());
    const spots = [{kind:'starter',label:starter,x:160,y:27,tx:160,ty:11,anchor:'middle'}, {kind:'files',label:'Files',x:242,y:75,tx:258,ty:71,anchor:'start'}, {kind:'shell',label:'Shell',x:242,y:170,tx:258,ty:166,anchor:'start'}, {kind:'web',label:'Web',x:160,y:217,tx:160,ty:242,anchor:'middle'}, {kind:'helpers',label:'Helpers',x:78,y:170,tx:62,ty:166,anchor:'end'}, {kind:'thinking',label:'Thinking',x:78,y:75,tx:62,ty:71,anchor:'end'}]; const max = Math.max(0,...spots.map(s => Number(counts[s.kind]) || 0));
    for (const spot of spots) { const width = 1 + (max ? 5 * (Number(counts[spot.kind]) || 0)/max : 0); map.append(svg('line',{x1:160,y1:122,x2:spot.x,y2:spot.y,'stroke-width':width,class:'activity-line','data-kind':spot.kind})); if (current?.kind === spot.kind) map.append(svg('line',{x1:160,y1:122,x2:spot.x,y2:spot.y,'stroke-width':Math.max(2,width),class:'activity-flow',style:`animation-delay:-${Date.now() % 8000}ms`})); }
    const trail = (activity.trail || []).map(k => spots.find(s => s.kind === k)).filter(Boolean); if (trail.length > 1) map.append(svg('polyline',{points:trail.map(s => `${s.x},${s.y}`).join(' '),class:'activity-trail'}));
    const ringGroup = svg('g',{class:'activity-ring-group'}), percent = node.context?.percent; ringGroup.append(svg('circle',{cx:160,cy:122,r:30,class:'activity-ring-base'})); if (typeof percent === 'number') { ringGroup.append(svg('title',{},`Memory ${Math.round(percent)}% full`)); ringGroup.append(svg('circle',{cx:160,cy:122,r:30,pathLength:100,'stroke-dasharray':`${Math.max(0,Math.min(100,percent))} 100`,transform:'rotate(-90 160 122)',class:`activity-ring ${percent >= 90 ? 'high' : percent >= 70 ? 'warn' : ''}`})); } map.append(ringGroup);
    map.append(svg('circle',{cx:160,cy:122,r:18,class:'activity-center'}),svg('text',{x:160,y:126,'text-anchor':'middle',class:'activity-center-text'},roleShort(node.role)));
    for (const spot of spots) { map.append(svg('circle',{cx:spot.x,cy:spot.y,r:10,class:`activity-spot${current?.kind === spot.kind ? ' current' : ''}`})); map.append(svg('text',{x:spot.tx,y:spot.ty,'text-anchor':spot.anchor,class:'activity-label'},spot.label)); if ((Number(counts[spot.kind]) || 0) >= 5) map.append(svg('text',{x:spot.tx,y:spot.ty+12,'text-anchor':spot.anchor,class:'activity-count'},String(counts[spot.kind]))); if (current?.kind === spot.kind) { const now = svg('text',{x:spot.tx,y:spot.ty+((Number(counts[spot.kind]) || 0)>=5 ? 24 : 12),'text-anchor':spot.anchor,class:'activity-now','data-since':current.since},`now · ${timer(seconds(current.since))}`); map.append(now); } }
    figure.append(map,el('figcaption','',`Thicker line: used more · Ring around the middle: how full its memory is${typeof percent === 'number' ? ` (${percent}%)` : ''} · Dotted line: its last few moves`)); fragment.append(figure); if (insight) fragment.append(insight); const latest = el('div','agents-latest'); latest.append(el('strong','','Latest')); const positionIndex = (lead.succession || []).findIndex(p => p.session.name === node.name); const edge = lead.succession?.[positionIndex]?.edge_from_previous; const items = [...(activity.latest || [])]; if (edge) items.push({ state: 'done', at: edge.at, label: `Took over from Lead ${positionIndex} (${edge.from_account_name})` }); items.sort((a, b) => String(b.at || '').localeCompare(String(a.at || ''))); if (!items.length) latest.append(el('p','agents-muted','Nothing yet.')); else for (const item of items.slice(0,4)) { const row = el('div','agents-latest-row'); row.append(el('span',`latest-${item.state}`,({running:'●',done:'✓',failed:'✕'})[item.state] || ''),el('time','',clock(item.at)),el('span','',item.label)); latest.append(row); } fragment.append(latest); return fragment;
  }

  // The "no objections" and "not counted" squares follow the theme's status colours; the
  // yellow-to-red steps are the same in every theme.
  const cssColor = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const TONES = { high: () => '#d9645a', middle: () => '#e0904a', low: () => '#d9c45a', none: () => cssColor('--good', '#4ea87b'), uncounted: () => cssColor('--idle', '#6b7280') };
  const tone = n => n === undefined ? 'uncounted' : n >= 5 ? 'high' : n >= 3 ? 'middle' : n >= 1 ? 'low' : 'none';
  const paint = q => { q.style.background = TONES[q.dataset.tone](); };
  window.addEventListener('wc-theme-change', () => document.querySelectorAll('.agents-sq[data-tone]').forEach(paint));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const finishedAt = n => n.finished_at || '';
  const roundOf = n => Number.isInteger(n.round) && n.round >= 1 ? n.round : null;
  const memberRounds = members => [...new Set(members.map(roundOf).filter(r => r !== null))].sort((a, b) => a - b);
  function square(found, cls = '') { const q = el('span', `agents-sq ${cls}`.trim()); q.dataset.tone = tone(found); paint(q); return q; }
  // Passes start again in each round of work; a helper of a finished one says which.
  const reviewsFor = (lead, members) => { const n = members[members.length - 1].work_round; return (n ? lead.rounds?.earlier?.[String(n)] : lead.rounds?.review) || {}; };
  function squares(entries, rounds) {
    const row = el('span', 'agents-squares'); row.setAttribute('role', 'img');
    const counted = rounds.map(r => entries[String(r)]?.found).filter(f => Number.isInteger(f));
    row.setAttribute('aria-label', counted.length >= 2 ? `${rounds.length} rounds; objections went from ${counted[0]} to ${counted[counted.length - 1]}` : `${rounds.length} rounds`);
    for (const r of rounds) row.append(square(entries[String(r)]?.found));
    return row;
  }
  function deckTitle(lead, members) {
    const newest = members[members.length - 1], past = newest.work_round ? `Round ${newest.work_round} · ` : '';
    if (newest.role === 'reviewer') { const rounds = memberRounds(members); if (rounds.length) { const clean = reviewsFor(lead, members)[String(rounds[rounds.length - 1])]?.clean === true; return `${past}Plan review · ${plural(rounds.length, 'round', 'rounds')}${clean ? ', last round clean' : ''}`; } }
    return past + (newest.display_title || newest.role || 'Agent');
  }
  function roundText(lead, r, members) {
    const entry = reviewsFor(lead, members)[String(r)]; if (!entry) return 'not counted';
    const found = Number(entry.found) || 0; let text;
    if (found === 0) text = 'no objections';
    else { const total = members.reduce((t, m) => t + (m.report?.findings || 0), 0), first = members.map(m => m.report?.first).find(Boolean); text = found === 1 && total === 1 && first ? `1 objection: ${first}` : plural(found, 'objection', 'objections'); }
    return entry.clean && found > 0 ? `${text} · round clean` : text;
  }

  function infoButton() { const b = button('?', () => { infoOpen = !infoOpen; const box = document.querySelector('.agents-info'); if (box) box.hidden = !infoOpen; b.setAttribute('aria-expanded', String(infoOpen)); }, 'agents-info-btn'); b.setAttribute('aria-label', 'How to read this tree'); b.setAttribute('aria-expanded', String(infoOpen)); return b; }
  function infoPopout() {
    const box = el('div', 'agents-info'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'How to read this tree'); box.hidden = !infoOpen;
    const head = el('div', 'agents-pop-head'); head.append(el('strong', '', 'How to read this tree'), button('✕', () => { infoOpen = false; box.hidden = true; document.querySelector('.agents-info-btn')?.setAttribute('aria-expanded', 'false'); }, 'agents-pop-close')); head.lastChild.setAttribute('aria-label', 'Close');
    const key = el('div', 'agents-key'); for (const [n, t] of [[5, '5+'], [3, '3–4'], [1, '1–2'], [0, 'none'], [undefined, 'not counted']]) { const k = el('span', 'agents-key-item'); k.append(square(n), t); key.append(k); }
    const example = (label, seq) => { const row = el('div', 'agents-example'); const sq = el('span', 'agents-squares'); for (const n of seq) sq.append(square(n)); row.append(el('span', '', label), sq); return row; };
    box.append(head, el('p', '', 'Internal agents on a branch share a stack. Finished agents with the same role and parent also stack. Open a stack to see its agents.'), el('p', '', 'Squares are rounds of review, colored by how many objections each round found:'), key, example('Settling down', [6, 6, 6, 4, 4, 2, 2, 2, 0]), example('Going in circles', [4, 6, 4, 6, 4, 6, 4, 6, 4]));
    return box;
  }
  function drawQuestionPaths(tree, paths, parentByName) {
    if (!tree.isConnected) return;
    tree.querySelector('.agents-path-overlay')?.remove();
    const overlay = svg('svg',{class:'agents-path-overlay','aria-hidden':'true'}); tree.firstElementChild.append(overlay); const base = tree.firstElementChild.getBoundingClientRect(); overlay.setAttribute('width',base.width); overlay.setAttribute('height',base.height); const drawn = new Set();
    const boxes = new Map(); for (const e of tree.querySelectorAll('[data-session]')) { boxes.set(e.dataset.session,e); for (const m of (e.dataset.members || '').split(' ')) if (m) boxes.set(m,e); }
    for (const path of paths) for (let i=0; i<path.length-1; i++) {
      const hops = []; let child = path[i];
      while (child && child !== path[i+1]) { const parent = parentByName.get(child); if (!parent) break; hops.push([child,parent]); child = parent; }
      if (child !== path[i+1]) continue;
      for (const [child,parent] of hops) { const key = `${boxes.get(child)?.dataset.session}|${boxes.get(parent)?.dataset.session}`; if (drawn.has(key)) continue; const box = boxes.get(child), parentBox = boxes.get(parent); if (!box || !parentBox || box === parentBox) continue; const a = box.getBoundingClientRect(), b = parentBox.getBoundingClientRect(); let d;
        if (phone()) { const list = box.parentElement.parentElement.getBoundingClientRect(); const x = list.left-base.left; d = `M ${x} ${list.top-base.top} V ${a.bottom-base.top}`; }
        else { const x1 = a.left+a.width/2-base.left, x2 = b.left+b.width/2-base.left, y1 = a.top-base.top, y2 = b.bottom-base.top, mid = (y1+y2)/2; d = `M ${x1} ${y1} V ${mid} H ${x2} V ${y2}`; }
        overlay.append(svg('path',{d})); drawn.add(key);
      }
    }
  }
  function render() {
    pathObserver?.disconnect(); pathObserver = null; redrawPaths = null; syncTreeMode = null;
    const root = $('agents'), banners = $('unreachable'), oldSide = root.querySelector('.agents-side');
    // A refresh re-renders the whole page; keep the reader where they were if they are still on the same agent.
    const kept = { agent: oldSide?.dataset.agent, internal: oldSide?.dataset.internal, packageItem: oldSide?.dataset.packageItem, side: oldSide?.scrollTop || 0, page: scrollY, toggle: document.activeElement?.classList.contains('agents-finished-toggle') };
    root.replaceChildren(); banners.replaceChildren(); { const o = document.querySelector('.deck-pop'); if (o) { popKeep = { member: o.dataset.member, top: o.scrollTop }; o.remove(); } }
    for (const m of data.machines || []) if (!m.reachable) { const d = new Date(m.last_seen); banners.append(el('p', 'agent-unreachable', `${m.machine} unreachable, last seen ${m.last_seen && !isNaN(d) ? d.toLocaleString() : 'never'}`)); }
    for (const check of data.stop_checks || []) {
      const status = check.confirmed ? 'Stop confirmed' : 'Waiting for stop confirmation';
      banners.append(el('p', 'agents-muted', `${check.name} (${check.machine}) · ${status}`));
    }
    const timestamps = new Map(threads.map(t => [t.id, t.user_at || t.created_at || '']));
    const leads = [...(data.leads || [])].sort((a,b) => String(timestamps.get(b.thread_id) || '').localeCompare(String(timestamps.get(a.thread_id) || '')));
    const live = leads.filter(l => !l.archived && !l.finished);
    const archived = leads.filter(l => l.archived).sort((a,b) => String(b.archived_at || b.updated_at || '').localeCompare(String(a.archived_at || a.updated_at || '')) || String(a.thread_id).localeCompare(String(b.thread_id)));
    let u = new URL(location.href), requested = u.searchParams.get('lead');
    if (u.hash.startsWith('#lead-')) { try { requested = decodeURIComponent(u.hash.slice(6)); } catch (_) {} u.hash = ''; if (requested) u.searchParams.set('lead', requested); history.replaceState(null, '', u); }
    let lead = leads.find(l => l.thread_id === requested);
    if (requested && !lead) { lead = live[0]; u.searchParams.delete('agent'); u.searchParams.delete('internal'); if (lead) u.searchParams.set('lead', lead.thread_id); else u.searchParams.delete('lead'); history.replaceState(null, '', u); requested = lead?.thread_id; }
    if (!lead && !requested) lead = live[0];
    const allNodes = lead ? (lead.succession?.length > 1 ? lead.succession.flatMap(p => nodes(p.session)) : nodes(lead.session)) : [];
    const selectedKey = u.searchParams.get('internal'), selectedInternal = lead && selectedKey ? allNodes.find(n => isInternal(n) && n.key === selectedKey) : null;
    const selected = lead && !selectedInternal && allNodes.find(n => !isInternal(n) && n.name === u.searchParams.get('agent'));
    if (selectedPackageItem && (!lead || lead.thread_id !== selectedPackageItem.leadId || !Array.isArray(lead.package_items) || selected || selectedInternal)) selectedPackageItem = null;
    const selectedPackage = lead && selectedPackageItem ? lead.package_items.find(item => packageItemKey(item) === selectedPackageItem.itemId) || null : null;
    if (selectedPackageItem && !selectedPackage) selectedPackageItem = null;
    const ghostRestart = !selected && !selectedInternal && !selectedPackage && lead && (() => {
      const rs = restartStates.get(lead.thread_id);
      const agentParam = u.searchParams.get('agent');
      return rs && (rs.phase === 'pending' || rs.phase === 'failed') && agentParam && (rs.expectedLead === agentParam || rs.selectedReplacement === agentParam) ? rs : null;
    })();
    const canOpenTerminal = selected?.live && selected.transport !== 'native' && !lead?.archived;
    if (term && !canOpenTerminal) closeTerm();
    else if (term && selected.name !== termName) {
      term.retarget(options(selected));
      termName = selected.name;
      $('agents-terminal-title').textContent = selected.display_title || selected.role;
    }
    root.className = `agents-layout${requested || selected || selectedInternal || selectedPackage ? ' has-lead' : ''}${selected || selectedInternal || ghostRestart ? ' has-agent' : ''}${selectedPackage ? ' package-item-selected' : ''}`;
    const sidebar = el('aside','agents-sidebar'); sidebar.id = 'agents-list'; sidebar.append(el('h1','','Agents'));
    function entry(l) { const b = button('', () => go(l.thread_id), `agents-entry${lead === l ? ' selected' : ''}`); const top = el('div','agents-entry-top'); const isPackage = Array.isArray(l.package_items); top.append(el('strong','',isPackage ? 'Coordinator' : l.lead_name || 'Lead'), el('span','agents-tag',isPackage ? 'Package' : l.project || '')); b.append(top, el('div','agents-entry-title',l.thread_title || ''), el('div','agents-muted',isPackage ? `Package · ${l.package_items.length} ${l.package_items.length === 1 ? 'member' : 'members'}` : [l.stage && (({idea:'Idea',planning:'Planning',review:'Review',ready:'Ready to build',building:'Building',verifying:'Verifying',verified:'Verified',done:'Done',merged:'Merged'})[String(l.stage).toLowerCase()] || l.stage), leadAgentCount(l.counts, l.session)].filter(Boolean).join(' · '))); if (l.session?.state === 'needs-you') b.append(el('div','agents-needs','Needs you')); return b; }
    live.forEach(l => sidebar.append(entry(l)));
    if (archived.length) { const section = el('details', 'agents-finished'); section.open = archivedOpen; section.append(el('summary', '', 'Archived packages (' + archived.length + ')')); archived.forEach(l => section.append(entry(l))); section.ontoggle = () => { archivedOpen = section.open; }; sidebar.append(section); } root.append(sidebar);
    $('empty').hidden = live.length + archived.length > 0;
    if (!lead) { agentsView?.classList.add('no-tree'); return; }
    agentsView?.classList.remove('no-tree');
    const main = el('section','agents-main'); main.append(button('‹ Leads', () => go(null), 'agents-back'));
    if (lead.archived && term) closeTerm();
    const heading = el('div','agents-heading'); heading.append(el('h2','',lead.package_items ? 'Coordinator' : lead.lead_name || 'Lead'),el('span','agents-tag',lead.package_items ? 'Package' : lead.project || '')); if (lead.archived) heading.append(el('span', 'agents-tag', 'Archived')); const top = el('div','agents-top'), header = el('div','agents-header'); header.append(heading,el('div','agents-thread',lead.thread_title || ''),el('p','agents-count',lead.package_items ? "Double-click a lead to open that lead’s page. Select a node for details." : counts(lead))); top.append(header); main.append(top);
    let toggle = null;
    // Finished agents are folded out of the tree unless asked for; one that still has a running agent under it, or is the selected one, stays.
    const kidsOf = node => [...(node.children || []), ...(node.name === lead.session.name ? (lead.asides || []) : [])];
    const keeps = node => isInternal(node) ? node.status !== 'finished' || node.key === selectedInternal?.key || kidsOf(node).some(keeps) : node.state !== 'finished' || node.name === selected?.name || kidsOf(node).some(keeps);
    const hidden = allNodes.concat(lead.asides || []).filter(n => n.name !== lead.session.name && !keeps(n)).length;
    const bar = el('div','agents-finished-bar'); header.append(bar);
    if (hidden || showFinished) bar.append(toggle = button(showFinished ? 'Hide finished agents' : `Show ${hidden} finished ${hidden === 1 ? 'agent' : 'agents'}`, () => { showFinished = !showFinished; view = null; render(); document.querySelector('.agents-finished-toggle')?.focus(); }, 'agents-finished-toggle'));
    bar.append(infoButton(), infoPopout());
    // A kept agent's ancestors are kept too, so a path whose asker shows is drawn whole.
    const shown = new Set(allNodes.filter(n => !isInternal(n)).filter(n => n.name === lead.session.name || showFinished || keeps(n)).map(n => n.name));
    const tree = el('div','agents-tree' + (lead.package_items ? ' agents-package-tree' : ''));
    const parents = new Map(); for (const n of allNodes) for (const c of n.children || []) if (!isInternal(c)) parents.set(c.name, n.name); const paths = []; for (const path of lead.question_paths || []) if (Array.isArray(path)) for (let i = 0; i < path.length - 1; i++) { let ancestor = parents.get(path[i]); while (ancestor && ancestor !== path[i+1]) ancestor = parents.get(ancestor); if (ancestor && shown.has(path[0])) paths.push([path[i], path[i+1]]); } const pathNames = new Set(paths.flat()); const pathChildren = new Set(); for (const [start, end] of paths) for (let child = start; child && child !== end; child = parents.get(child)) pathChildren.add(child);
    const kidsShown = node => kidsOf(node).filter(c => showFinished || keeps(c));
    const firstSeen = node => Date.parse(node.created_at || node.started_at) || 0;
    const byCreated = (a, b) => firstSeen(a) - firstSeen(b);
    const internalParents = new Map();
    for (const parent of allNodes) {
      for (const child of parent.children || []) if (isInternal(child)) internalParents.set(child, parent);
    }
    // Keep internal siblings with their original parent, even under a stack of finished sessions.
    function arrange(list) {
      const groupKey = n => isInternal(n) ? internalParents.get(n) : showFinished && n.state === 'finished' && n.name && n.kind !== 'aside' ? (n.work_round || '') + ':' + n.role : null;
      const groups = new Map();
      for (const n of list) {
        const key = groupKey(n);
        if (key == null) continue;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(n);
      }
      const out = [];
      for (const n of list) {
        const members = groups.get(groupKey(n));
        if (!members || members.length < 2) out.push({ node: n });
        else if (n === members[members.length - 1]) out.push({ deck: true, members, kids: members.flatMap(kidsShown).sort(byCreated) });
      }
      return out;
    }
    const itemNames = item => item.deck ? item.members.map(m => m.name) : [item.node.name];
    function deckCard(item) {
      const members = item.members, newest = members[members.length - 1], internal = isInternal(newest);
      const openDeck = () => {
        pop = pop && members.some(m => deckMember(m) === pop.member) ? null : { member: deckMember(newest), round: null, all: false };
        redrawPop();
      };
      if (internal) {
        const working = members.filter(m => internalStatus(m) === 'working').length;
        const state = working ? 'working' : members.some(m => internalStatus(m) === 'unknown') ? 'unknown' : 'finished';
        const active = members.some(m => m.key === selectedInternal?.key);
        const card = button('', openDeck, `agents-box agents-deck agents-internal state-${state}${active ? ' selected' : ''}`);
        card.setAttribute('aria-expanded', 'false');
        card.setAttribute('aria-label', `${members.length} internal agents`);
        const head = el('div', 'agents-deck-head'), st = el('div', 'agents-status');
        head.append(el('strong', 'agents-box-title', 'Internal agents'), el('span', 'agents-deck-count', `×${members.length}`));
        st.append(el('span', 'agents-dot'), document.createTextNode(working ? `${working} working` : INTERNAL_STATUS[state]));
        card.append(head, st);
        deckNow.push({ members, card });
        return card;
      }
      const card = button('', openDeck, `agents-box agents-deck state-finished${members.some(m => m.name === selected?.name) ? ' selected' : ''}`);
      card.dataset.session = newest.name; card.dataset.members = members.map(m => m.name).join(' '); card.setAttribute('aria-expanded', 'false'); if (members.some(m => pathNames.has(m.name))) card.classList.add('question-path');
      const head = el('div', 'agents-deck-head'); const full = deckTitle(lead, members), title = el('strong', 'agents-box-title', full); title.title = full; card.setAttribute('aria-label', `${newest.role || 'agent'} ×${members.length}: ${full}`); head.append(el('div', 'agents-role', newest.role || 'agent'), el('span', 'agents-deck-count', `×${members.length}`)); card.append(head, title);
      if (newest.role === 'reviewer') { const rounds = memberRounds(members); if (rounds.length) card.append(squares(reviewsFor(lead, members), rounds)); }
      const latest = members.map(finishedAt).filter(t => Number.isFinite(Date.parse(t))).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
      const st = el('div', 'agents-status'); st.append(el('span', 'agents-dot'), document.createTextNode(latest ? `Finished ${clock(latest)}` : 'Finished')); card.append(st);
      deckNow.push({ members, card }); return card;
    }
    function branch(item) {
      const aside = !item.deck && item.node.kind === 'aside', internal = !item.deck && isInternal(item.node), node = item.node; const wrap = el('div', item.deck ? 'agents-branch agents-deck-branch' : 'agents-branch'); let card;
      if (item.deck) card = deckCard(item);
      else if (internal) card = internalTile(node, lead, selectedInternal?.key === node.key);
      else { card = aside ? el('div','agents-box') : button('', () => go(lead.thread_id,node.name), `agents-box${selected?.name === node.name ? ' selected' : ''}`); card.classList.add(`state-${node.state || 'idle'}`); if (!aside && pathNames.has(node.name)) card.classList.add('question-path'); if (!aside) card.dataset.session = node.name; if (lead.archived && node.name === lead.session.name) card.dataset.thread = lead.thread_id; card.append(el('div','agents-role',aside ? 'Side conversation' : (node.name === lead.session.name && lead.package_items ? 'Coordinator' : node.role || 'agent')),el('strong','agents-box-title',node.display_title || node.role || 'Agent')); const st = el('div','agents-status'); st.append(el('span','agents-dot'),document.createTextNode(status(node))); card.append(st); }
      wrap.append(card); const children = arrange(item.deck ? item.kids : kidsShown(node)); if (children.length) { const list = el('div','agents-children'); if (children.some(c => itemNames(c).some(n => pathChildren.has(n)))) list.classList.add('question-path-line'); children.forEach(c => list.append(branch(c))); wrap.append(list); } return wrap; }
    deckNow = []; let content;
    if (lead.succession?.length > 1) {
      content = el('div', 'agents-succession-content');
      const positions = lead.succession, max = positions.length - 2;
      let page = Math.max(0, Math.min(max, successionPage.get(lead.thread_id) ?? max));
      const hint = el('div', 'agents-succession-hint');
      const navigate = delta => { successionPage.set(lead.thread_id, Math.max(0, Math.min(max, page + delta))); render(); };
      if (page > 0) hint.append(button(`‹ Lead ${page} (${clock(positions[page - 1].superseded_at)}) · Swipe for earlier`, () => navigate(-1)));
      if (page < max) hint.append(button('Later leads ›', () => navigate(1)));
      const steps = el('span', 'agents-succession-steps'); positions.forEach((_, i) => steps.append(el('span', `agents-succession-pip${i === page || i === page + 1 ? ' shown' : ''}`))); steps.append(document.createTextNode(`${page + 1}–${page + 2}/${positions.length}`)); hint.append(steps);
      const row = el('div', 'agents-succession'), phoneChildren = el('div', 'agents-succession-children');
      positions.forEach((position, i) => {
        if (i) { const link = el('div', 'agents-succession-link', '›'); link.setAttribute('aria-hidden', 'true'); link.dataset.position = i; link.title = `${position.edge_from_previous?.from_account_name || ''} → ${position.edge_from_previous?.to_account_name || ''}`; row.append(link); }
        const b = branch({ node: position.session }); b.dataset.position = i;
        const card = b.querySelector(':scope > .agents-box');
        if (i === positions.length - 1) card.classList.add('agents-current');
        const head = el('div', 'agents-succession-head'); head.append(card.querySelector('.agents-role'), el('span', 'agents-succession-badge', i === positions.length - 1 ? 'Current' : 'Superseded')); card.prepend(head);
        if (i < positions.length - 1) card.querySelector('.agents-status').lastChild.textContent = `Superseded ${clock(position.superseded_at)}`;
        if (phone()) { const children = b.querySelector(':scope > .agents-children'); if (children) { children.dataset.position = i; phoneChildren.append(children); } }
        card.querySelector('.agents-status').before(el('span', 'agents-account', position.account_name || ''));
        row.append(b);
      });
      const showPage = () => { for (const item of row.children) { const i = Number(item.dataset.position); item.classList.toggle('phone-hidden', item.classList.contains('agents-succession-link') ? i !== page + 1 : i < page || i > page + 1); } };
      showPage(); let startX = null;
      row.addEventListener('touchstart', e => { startX = e.touches[0]?.clientX; }, { passive: true });
      row.addEventListener('touchend', e => { const dx = e.changedTouches[0]?.clientX - startX; if (Math.abs(dx) > 40) navigate(dx > 0 ? -1 : 1); }, { passive: true });
      for (const child of phoneChildren.children) child.classList.toggle('phone-hidden', Number(child.dataset.position) < page || Number(child.dataset.position) > page + 1);
      content.append(hint, row, phoneChildren);
    } else content = branch({ node: lead.session });
    if (lead.package_items) {
      let children = content.querySelector(':scope > .agents-children');
      if (!children) { children = el('div', 'agents-children'); content.append(children); }
      for (const item of lead.package_items) {
        const itemId = packageItemKey(item);
        const wrap = el('div', 'agents-branch');
        const card = button('', () => selectPackageItem(lead.thread_id, tree, root, card, item), `agents-box package-item${selectedPackage && packageItemKey(selectedPackage) === itemId ? ' selected' : ''}`);
        card.dataset.packageItem = itemId ?? '';
        card.dataset.thread = item.thread_id || ''; card.dataset.archived = String(item.archived); card.dataset.lead = item.lead_name || '';
        const statusLine = el('div', 'agents-status'); statusLine.append(el('span', 'agents-dot'), document.createTextNode(itemLabel(item))); card.classList.add('package-state-' + item.state);
        card.append(el('div', 'agents-role', item.thread_id ? 'Lead' : 'Lead · Not started'), el('strong', 'agents-box-title', item.title), statusLine);
        wrap.append(card); children.append(wrap);
      }
      tree.addEventListener('dblclick', e => { const node = e.target.closest('[data-thread]'); if (!node || !tree.contains(node) || !node.dataset.thread) return; if (lead.archived || node.dataset.archived === 'true') location.href = '/wheelchair/app/thread?id=' + encodeURIComponent(node.dataset.thread); else if (node.dataset.lead) go(node.dataset.thread); });
    }
    const toolbar = el('div', 'agents-toolbar'), label = el('span', 'agents-zoom');
    let controls;
    for (const [text, name, action] of [['−','Zoom out',() => controls.step(1/1.25)], ['+','Zoom in',() => controls.step(1.25)], ['Fit','Fit',() => controls.fit()], ['100%','Full size',() => controls.full()]]) { const b = button(text, action); b.setAttribute('aria-label',name); toolbar.append(b); if (name === 'Zoom out') toolbar.append(label); }
    const sizer = el('div','agents-sizer'); sizer.append(content); tree.append(sizer); top.append(toolbar); main.append(tree); if (paths.length) { header.append(el('div','agents-path-legend','Where a question went')); redrawPaths = () => drawQuestionPaths(tree, paths, parents); requestAnimationFrame(redrawPaths); pathObserver = new ResizeObserver(redrawPaths); pathObserver.observe(sizer); pathObserver.observe(main); } root.append(main);
    if (kept.toggle) toggle?.focus({ preventScroll: true });
    syncTreeMode = (redraw = true) => {
      if (!tree.isConnected) return;
      if (content.classList.contains('agents-succession-content')) {
        content.style.paddingLeft = '';
        const row = content.querySelector('.agents-succession');
        const branches = [...row.querySelectorAll(':scope > .agents-branch')];
        for (const b of branches) { const c = b.querySelector(':scope > .agents-children'); if (c) { c.style.removeProperty('--agents-child-offset'); c.style.removeProperty('--agents-route-x'); c.classList.remove('agents-shifted', 'agents-routed'); } }
        content.classList.remove('agents-overlap-adjusted');
        if (!phone()) {
          const lastBranch = branches.at(-1), lastChildren = lastBranch.querySelector(':scope > .agents-children');
          if (lastChildren) content.style.paddingLeft = `${Math.max(0, lastChildren.scrollWidth - (lastBranch.offsetLeft + lastBranch.offsetWidth - row.offsetLeft))}px`;
          content.classList.add('agents-overlap-adjusted');
          const scale = content.getBoundingClientRect().width / content.offsetWidth || 1;
          const leftEdge = Math.min(...[...row.querySelectorAll('.agents-box')].map(card => card.getBoundingClientRect().left));
          const overflow = (content.getBoundingClientRect().left - leftEdge) / scale;
          if (overflow > 0) content.style.paddingLeft = `${(parseFloat(content.style.paddingLeft) || 0) + overflow}px`;
          const prior = [];
          const overlaps = (a, b, offset) => a.left < b.right && a.right > b.left && a.top < b.bottom + offset && a.bottom > b.top + offset;
          for (const b of branches) {
            const children = b.querySelector(':scope > .agents-children');
            if (!children) continue;
            const moving = [...children.querySelectorAll('.agents-box')].map(card => card.getBoundingClientRect());
            let offset = 0, changed;
            do {
              changed = false;
              for (const a of prior) for (const box of moving) if (overlaps(a, box, offset)) { offset = Math.max(offset, a.bottom - box.top + 8 * scale); changed = true; }
            } while (changed);
            if (offset) {
              const parent = b.querySelector(':scope > .agents-box').getBoundingClientRect();
              const x = parent.left + parent.width / 2;
              const childTop = Math.min(...moving.map(box => box.top));
              const childCentres = [...children.children].map(branch => {
                const rect = branch.getBoundingClientRect();
                return rect.left + rect.width / 2;
              });
              const railLeft = Math.min(x, ...childCentres), railRight = Math.max(x, ...childCentres);
              const railTop = childTop + offset - parseFloat(getComputedStyle(children).paddingTop) * scale;
              const blockers = prior.filter(a => a.bottom > parent.bottom);
              const needsRoute = blockers.some(a => a.top < childTop + offset &&
                ((a.left < x && a.right > x) || (a.bottom > railTop && a.left < railRight && a.right > railLeft)));
              if (needsRoute) {
                offset = Math.max(offset, Math.max(...blockers.map(a => a.bottom)) - childTop + 28 * scale);
                children.classList.add('agents-routed');
                const routeX = Math.max(x, ...blockers.map(a => a.right)) + 4 * scale;
                children.style.setProperty('--agents-route-x', `${(routeX - x) / scale}px`);
              }
              children.style.setProperty('--agents-child-offset', `${offset / scale}px`);
              children.classList.add('agents-shifted');
            }
            prior.push(...moving.map(box => ({ left: box.left, right: box.right, top: box.top + offset, bottom: box.bottom + offset })));
          }
        }
      }
      if (phone()) { sizer.style.width = ''; sizer.style.height = ''; content.style.transform = ''; }
      else if (!controls) controls = treeView(tree, main, lead.thread_id, content, sizer, label);
      else controls.restore();
      if (redraw) redrawPaths?.();
    };
    syncTreeMode(false);

    redrawPop = () => {
      const old = document.querySelector('.deck-pop'), prev = old ? { member: old.dataset.member, top: old.scrollTop } : popKeep; popKeep = null; old?.remove();
      const hit = pop && deckNow.find(d => d.members.some(m => deckMember(m) === pop.member)); if (!hit) pop = null;
      for (const d of deckNow) d.card.setAttribute('aria-expanded', String(d === hit)); if (!hit) return;
      const members = hit.members, newest = members[members.length - 1], box = el('div', 'deck-pop'); box.setAttribute('role', 'dialog'); box.dataset.member = pop.member;
      const internal = isInternal(newest), reviewer = newest.role === 'reviewer', rounds = reviewer ? memberRounds(members) : [];
      const agentRow = m => {
        if (internal) {
          const b = button('', () => { pop = null; go(lead.thread_id, null, m.key); }, 'deck-agent');
          b.dataset.internal = m.key;
          b.append(el('span', 'deck-agent-title', m.title || 'Internal agent'), el('span', 'agents-muted', INTERNAL_STATUS[internalStatus(m)]));
          return b;
        }
        const b = button('', () => { pop = null; go(lead.thread_id, m.name); }, 'deck-agent');
        b.dataset.agent = m.name;
        b.append(el('span', 'deck-agent-title', m.display_title || m.role || 'Agent'), el('span', 'agents-muted', finishedAt(m) ? `Finished ${clock(finishedAt(m))}` : 'Finished'));
        return b;
      };
      const newestFirst = list => [...list].reverse(), CUT = 5;
      const head = el('div', 'agents-pop-head'); const x = button('✕', () => { pop = null; redrawPop(); }, 'agents-pop-close'); x.setAttribute('aria-label', 'Close');
      if (rounds.length) {
        box.setAttribute('aria-label', `${members.length} reviewers by round`); head.append(el('strong', '', `${newest.work_round ? `Round ${newest.work_round} · ` : ''}Plan review · ${plural(members.length, 'reviewer', 'reviewers')}`), x);
        box.append(head, el('p', 'agents-muted', 'Grouped by round, newest first. Open a round to see its reviewers.'));
        const order = newestFirst(rounds); if (pop.round !== null && pop.round !== 'other') { const at = order.indexOf(pop.round); if (at < 0) pop.round = null; else if (at >= CUT) pop.all = true; }
        const list = el('ul', 'deck-rows'); const shownRounds = pop.all ? order : order.slice(0, CUT);
        const roundRow = (key, sq, name, text, ms) => { const li = el('li', 'deck-round'); const b = button('', () => { pop.round = pop.round === key ? null : key; redrawPop(); }, 'deck-round-btn'); b.dataset.round = String(key); b.setAttribute('aria-expanded', String(pop.round === key)); b.append(sq, el('span', 'deck-round-name', name), el('span', 'deck-round-text', text), el('span', 'agents-muted', pop.round === key ? '⌄' : '›')); li.append(b); if (pop.round === key) { const inner = el('div', 'deck-agents'); newestFirst(ms).forEach(m => inner.append(agentRow(m))); li.append(inner); } return li; };
        for (const r of shownRounds) { const ms = members.filter(m => roundOf(m) === r); list.append(roundRow(r, square(reviewsFor(lead, members)[String(r)]?.found), `Round ${r}`, `${plural(ms.length, 'reviewer', 'reviewers')} · ${roundText(lead, r, ms)}`, ms)); }
        const other = members.filter(m => roundOf(m) === null); if (other.length) list.append(roundRow('other', el('span', 'agents-sq none'), 'Other', plural(other.length, 'agent', 'agents'), other));
        box.append(list); if (!pop.all && order.length > CUT) box.append(button(`Show all ${order.length} rounds`, () => { pop.all = true; redrawPop(); }, 'deck-more'));
      } else {
        box.setAttribute('aria-label', internal ? `${members.length} internal agents` : `${members.length} ${newest.role || 'agent'}s`);
        head.append(el('strong', '', internal ? 'Internal agents' : deckTitle(lead, members)), x);
        box.append(head); const order = newestFirst(members); const list = el('div', 'deck-agents'); (pop.all ? order : order.slice(0, CUT)).forEach(m => list.append(agentRow(m))); box.append(list);
        if (!pop.all && order.length > CUT) box.append(button(`Show all ${order.length} agents`, () => { pop.all = true; redrawPop(); }, 'deck-more'));
      }
      document.body.append(box); popTop = prev && prev.member === pop.member ? prev.top : null; placePop(popTop);
    };
    const placePop = (want) => {
      const box = document.querySelector('.deck-pop'), hit = box && deckNow.find(d => d.members.some(m => deckMember(m) === pop?.member)); if (!hit) return;
      const r = hit.card.getBoundingClientRect(), w = Math.min(360, innerWidth - 16), M = 8, GAP = 6, maxH = Math.max(40, innerHeight - 2 * M);
      box.style.width = `${w}px`; box.style.left = `${Math.max(M, Math.min(r.left, innerWidth - w - M))}px`;
      const saved = want ?? box.scrollTop, h = Math.min(maxH, box.scrollHeight + (box.offsetHeight - box.clientHeight));
      // Room actually visible on each side of the deck; never more than the viewport, never negative.
      const below = Math.max(0, innerHeight - M - Math.max(r.bottom + GAP, M)), above = Math.max(0, Math.min(r.top - GAP, innerHeight - M) - M);
      let height = h, top;
      if (h <= below) top = r.bottom + GAP;
      else if (h <= above) top = Math.min(r.top - GAP, innerHeight - M) - h;
      else if (Math.max(below, above) >= 160) { height = Math.max(below, above); top = below >= above ? r.bottom + GAP : Math.min(r.top - GAP, innerHeight - M) - height; }
      else top = M;
      top = Math.max(M, Math.min(top, innerHeight - M - height));
      box.style.maxHeight = `${height}px`; box.style.top = `${top}px`; box.scrollTop = saved;
    };
    placePopNow = placePop; redrawPop();
    const side = el('aside','agents-side'); side.id = 'agents-side';
    if (selectedInternal) {
      internalDetails(side, selectedInternal, lead);
      if (kept.internal === selectedInternal.key) side.scrollTop = kept.side;
    } else if (selectedPackage) {
      const pkgKey = packageItemKey(selectedPackage);
      renderPackageDetails(side, selectedPackage);
      if (kept.packageItem === pkgKey) side.scrollTop = kept.side;
    } else if (selected) {
      const positionIndex = (lead.succession || []).findIndex(p => p.session.name === selected.name);
      const position = lead.succession?.[positionIndex];
      const role = el('div', 'agents-role', selected.role || 'agent');
      if (position) role.append(' ', el('span', `lead-badge ${positionIndex === lead.succession.length - 1 ? 'current' : 'past'}`, positionIndex === lead.succession.length - 1 ? 'Current' : 'Superseded'));
      const accountName = position && positionIndex < lead.succession.length - 1 ? position.account_name : selected.account_name;
      side.append(button(`‹ ${lead.lead_name || 'Lead'}`, () => go(lead.thread_id), 'agents-back'),role,el('h2','',selected.display_title || selected.role || 'Agent'),el('p','agents-muted',[selected.model,selected.effort].filter(Boolean).join(' · ')),...(accountName ? [el('p','agents-muted',`Account: ${accountName}${position?.edge_from_previous ? ` · took over from ${position.edge_from_previous.from_account_name}` : ''}${selected.moved_from ? ` · moved from ${selected.moved_from}` : ''}`)] : []),el('p','agents-muted',lead.machine || ''),el('p','agents-muted',duration(selected)),el('p','agents-side-status',detailStatus(selected)));
      if (selected.note) side.append(el('p', 'agents-muted', selected.note));
      if (selected.error) side.append(el('p', 'agents-muted', selected.error));
      if (selected.result_summary) side.append(el('h3','agents-report-head','Report'),window.WCMarkdown.renderReport(selected.result_summary, el('div','agents-report md'), lead.thread_id));
      if (canOpenTerminal) side.append(button('Open terminal', () => openTerm(selected), 'primary'));
      const rs = restartStates.get(lead.thread_id);
      const pendingRestart = Boolean(lead.restart_start_wait) || (rs && rs.phase === 'pending') || lead.restart?.state === 'pending';
      if (selected.name === lead.session.name && selected.live && !lead.archived && lead.restart_eligible === true) {
        const restartBtn = button(pendingRestart ? 'Restarting…' : 'Restart lead', () => {
          if (pendingRestart) return;
          restartStates.set(lead.thread_id, { phase: 'confirming', expectedLead: selected.name, attemptId: null, error: '', recovery: false, inFlight: false, needsRetry: false });
          saveRestartStates();
          render();
        }, 'danger');
        restartBtn.disabled = pendingRestart;
        side.append(restartBtn);
      }
      if (selected.has_brief) side.append(button('Read its brief', async () => { try { const res = await fetch(`/wheelchair/api/sessions/${encodeURIComponent(selected.name)}/brief`); if (!res.ok) throw new Error(`HTTP ${res.status}`); $('brief-text').textContent = (await res.json()).brief; } catch (e) { $('brief-text').textContent = `Could not load brief: ${e.message}`; } $('brief-dialog').showModal(); }));
      if (selected.name === lead.session.name) renderRestartPanel(side, lead, selected, rs);
      side.append(activityPanel(selected, lead, allNodes));
    } else if (ghostRestart) {
      side.append(button(`‹ ${lead.lead_name || 'Lead'}`, () => go(lead.thread_id), 'agents-back'), el('div', 'agents-role', 'lead'), el('h2', '', lead.thread_title || lead.lead_name || 'Lead'));
      renderRestartPanel(side, lead, null, ghostRestart);
      side.dataset.agent = ghostRestart.expectedLead;
      if (kept.agent === ghostRestart.expectedLead) side.scrollTop = kept.side;
    } else side.append(el('p','agents-muted','Select an agent to see details.')); root.append(side);
    if (selected) { side.dataset.agent = selected.name; if (kept.agent === selected.name) side.scrollTop = kept.side; }
    const sameSelection = selectedInternal ? selectedInternal.key === kept.internal : selectedPackage ? packageItemKey(selectedPackage) === kept.packageItem : selected ? selected.name === kept.agent : !kept.internal && !kept.packageItem && !kept.agent;
    if (lead.thread_id === lastLead && sameSelection) scrollTo(scrollX, kept.page);
    lastLead = lead.thread_id; placePopNow?.(popTop); popTop = null;
  }
  function renderRestartPanel(side, lead, selected, rs) {
    const active = rs && (!selected || rs.expectedLead === selected.name || rs.selectedReplacement === selected.name);
    if (lead.restart_start_wait) {
      const note = el('p', 'agents-restart-status', lead.restart_start_wait);
      note.setAttribute('role', 'status'); side.append(note); return;
    }
    if (active && rs.phase === 'confirming' && selected) {
      const box = el('div', 'agents-restart-confirm');
      box.setAttribute('role', 'region');
      box.setAttribute('aria-label', 'Confirm lead restart');
      const actions = el('div', 'agents-restart-actions');
      actions.append(
        button('Confirm restart', () => startRestart(lead, selected), 'danger'),
        button('Cancel', () => { restartStates.delete(lead.thread_id); saveRestartStates(); render(); })
      );
      box.append(el('p', '', 'Restarting ends the current turn and starts a new lead. The thread, conversation, and saved work are kept.'), actions);
      side.append(box);
      return;
    }
    if ((active && rs.phase === 'pending') || (!rs && lead.restart?.state === 'pending')) {
      const reason = rs ? rs.waitingReason : lead.restart?.waiting_reason;
      const note = el('p', 'agents-restart-status', reason || 'Restarting lead…');
      note.setAttribute('role', 'status');
      side.append(note);
      return;
    }
    if (active && rs.phase === 'failed' && rs.error) {
      const box = el('div', 'agents-restart-feedback');
      box.setAttribute('role', 'alert');
      box.append(el('p', 'agents-restart-error', rs.error));
      if (rs.recovery && !lead.session?.live) {
        const link = el('a', 'agents-restart-recovery', 'Open thread to restart');
        link.href = `/wheelchair/app/thread?id=${encodeURIComponent(lead.thread_id)}`;
        box.append(link);
      }
      side.append(box);
    }
  }
  function clearRetryTimer(state) {
    if (state?.retryTimer) {
      clearTimeout(state.retryTimer);
      state.retryTimer = null;
    }
  }
  function scheduleRetryAttempt(threadId, state) {
    if (restartStates.get(threadId) !== state || state.phase !== 'pending' || !state.needsRetry || state.inFlight || state.retryTimer) return;
    state.retryTimer = setTimeout(() => {
      state.retryTimer = null;
      if (restartStates.get(threadId) !== state || state.phase !== 'pending' || !state.needsRetry || state.inFlight) return;
      state.needsRetry = false;
      void submitRestartAttempt(threadId, state);
    }, 1000);
  }
  async function applyRestartOutcome(threadId, state, out, { skipRefresh = false } = {}) {
    if (restartStates.get(threadId) !== state) return false;
    if (!out || (out.attempt_id && out.attempt_id !== state.attemptId)) return false;
    if (out.state === 'pending') {
      state.phase = 'pending';
      state.waitingReason = out.waiting_reason;
      state.needsRetry = false;
      clearRetryTimer(state);
      if (out.replacement && isSameSelection(threadId, state.expectedLead, state.selectedReplacement)) {
        const u = new URL(location.href);
        if (u.searchParams.get('agent') !== out.replacement) {
          u.searchParams.set('agent', out.replacement);
          history.replaceState(null, '', u);
        }
        state.selectedReplacement = out.replacement;
      }
      saveRestartStates();
      if (!skipRefresh) await refresh();
      return true;
    }
    if (out.state === 'succeeded') {
      clearRetryTimer(state);
      if (out.replacement && isSameSelection(threadId, state.expectedLead, state.selectedReplacement)) {
        const u = new URL(location.href);
        u.searchParams.set('agent', out.replacement);
        history.replaceState(null, '', u);
      }
      restartStates.delete(threadId);
      saveRestartStates();
      if (!skipRefresh) await refresh();
      return true;
    }
    if (out.state === 'failed') {
      clearRetryTimer(state);
      state.phase = 'failed';
      state.error = out.error || 'Could not restart the lead.';
      state.recovery = Boolean(out.recovery);
      state.needsRetry = false;
      saveRestartStates();
      if (!skipRefresh) await refresh();
      return true;
    }
    return false;
  }
  async function reconcilePendingAttempt(threadId, state) {
    state.needsRetry = true;
    await refresh();
    scheduleRetryAttempt(threadId, state);
  }
  async function submitRestartAttempt(threadId, state) {
    if (restartStates.get(threadId) !== state || state.inFlight) return;
    clearRetryTimer(state);
    state.inFlight = true;
    try {
      const res = await fetch(`/wheelchair/api/threads/${encodeURIComponent(threadId)}/restart`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ expected_lead: state.expectedLead, attempt_id: state.attemptId }),
      });
      const out = await res.json().catch(() => ({}));
      if (restartStates.get(threadId) !== state) return;
      state.inFlight = false;
      if (res.status >= 400 && res.status < 500) {
        clearRetryTimer(state);
        state.phase = 'failed';
        state.error = out.detail || out.error || `Could not restart the lead (HTTP ${res.status}).`;
        state.recovery = Boolean(out.recovery);
        state.needsRetry = false;
        saveRestartStates();
        await refresh();
        return;
      }
      if (!res.ok) {
        await reconcilePendingAttempt(threadId, state);
        return;
      }
      await applyRestartOutcome(threadId, state, out);
    } catch (_) {
      if (restartStates.get(threadId) !== state) return;
      state.inFlight = false;
      await reconcilePendingAttempt(threadId, state);
    }
  }
  function startRestart(lead, selected) {
    const existing = restartStates.get(lead.thread_id);
    if (existing?.phase === 'pending' || lead.restart?.state === 'pending') return;
    clearRetryTimer(existing);
    const state = {
      phase: 'pending',
      expectedLead: selected.name,
      selectedReplacement: null,
      attemptId: newAttemptId(),
      error: '',
      recovery: false,
      inFlight: false,
      needsRetry: false,
      retryTimer: null,
    };
    restartStates.set(lead.thread_id, state);
    saveRestartStates();
    render();
    void submitRestartAttempt(lead.thread_id, state);
  }
  async function reconcileRestartStatesFromData() {
    for (const [threadId, state] of [...restartStates.entries()]) {
      if (state.phase !== 'pending') continue;
      const lead = (data.leads || []).find(l => l.thread_id === threadId);
      if (!lead) continue;
      const match = lead.restart?.attempt_id === state.attemptId
        ? lead.restart
        : (Array.isArray(lead.restart_history) ? lead.restart_history.find(item => item && item.attempt_id === state.attemptId) : null);
      if (match) {
        await applyRestartOutcome(threadId, state, match, { skipRefresh: true });
      } else if (state.needsRetry && !state.inFlight && !state.retryTimer) {
        scheduleRetryAttempt(threadId, state);
      }
    }
  }
  async function refresh() { try { const [a,t] = await Promise.all([fetch('/wheelchair/api/agents'),fetch('/wheelchair/api/threads?view=list')]); if (!a.ok) throw new Error(`agents ${a.status}`); data = await a.json(); threads = t.ok ? (await t.json()).threads || [] : []; await reconcileRestartStatesFromData(); if (active.size) pending = true; else render(); $('error').hidden = true; } catch (e) { $('error').textContent = `Could not load agents: ${e.message}`; $('error').hidden = false; } }
  function detailStatus(node) {
    const recovery = node.helper_recovery;
    if (!recovery) return status(node);
    const items = recovery.pending === 1 ? 'item' : 'items';
    const waiting = recovery.state === 'waiting' ? ' (waiting for a lead)' : '';
    return `${status(node)} · ${recovery.pending} ${items} pending private recovery${waiting}`;
  }
  refresh(); window.wcPoller(refresh,5000); setInterval(() => { for (const n of document.querySelectorAll('.activity-now')) n.textContent = `now · ${timer(seconds(n.dataset.since))}`; },1000);
})();
