(function () {
  'use strict';
  // The thread list (grouped by project), shared by the Threads page and the thread page.
  // `?new=1` is the old way into the New thread form and now goes to its own screen.
  const API = '/wheelchair/api';
  const { orderGroups, groupSignals, classifyPackage, isReopenedMerge, isUnopenedStub, isBlockedStub, isWorking, needsYouOf } = window.WCThreadListRules;
  const shellEl = document.querySelector('.shell');
  const listEl = document.getElementById('list');
  const indexEl = document.getElementById('project-index');
  const scrollEl = document.getElementById('list-scroll');
  const desktop = window.matchMedia('(min-width: 900px)');
  const emptyEl = document.getElementById('empty');
  const errorEl = document.getElementById('list-error');
  const archivedBtn = document.getElementById('show-archived');
  const searchEl = document.getElementById('list-search');
  const clearEl = document.getElementById('list-search-clear');
  const sortEl = document.getElementById('list-sort');
  const COLLAPSED_PROJECTS_KEY = 'wheelchair.collapsedProjects';
  const SORT_KEY = 'wheelchair.threadSort';
  const SEARCH_KEY = 'wheelchair.threadSearch';
  function readCollapsedProjects() {
    try { const value = JSON.parse(localStorage.getItem(COLLAPSED_PROJECTS_KEY)); if (Array.isArray(value)) return new Set(value.filter(x => typeof x === 'string')); } catch (_) {}
    return new Set();
  }
  function readSort() {
    try { const value = localStorage.getItem(SORT_KEY); if (['user', 'created', 'project'].includes(value)) return value; } catch (_) {}
    return 'user';
  }
  let collapsedProjects = readCollapsedProjects();
  let collapseWriteFailed = false;
  let sortMode = readSort();
  let searchQuery = '';
  try { searchQuery = sessionStorage.getItem(SEARCH_KEY) || ''; } catch (_) {}
  searchEl.value = searchQuery; clearEl.hidden = !searchQuery; sortEl.value = sortMode;
  function saveSearch() { try { sessionStorage.setItem(SEARCH_KEY, searchQuery); } catch (_) {} }
  function clearSearch() { searchQuery = ''; searchEl.value = ''; clearEl.hidden = true; saveSearch(); render({ resetScroll: true }); }
  searchEl.addEventListener('input', () => { searchQuery = searchEl.value; clearEl.hidden = !searchQuery; saveSearch(); render({ resetScroll: true }); });
  searchEl.addEventListener('keydown', (e) => { if (e.key === 'Escape' && searchQuery) { e.preventDefault(); clearSearch(); } });
  clearEl.addEventListener('click', () => { clearSearch(); searchEl.focus(); });
  sortEl.addEventListener('change', () => { sortMode = sortEl.value; try { localStorage.setItem(SORT_KEY, sortMode); } catch (_) {} render(); });
  window.addEventListener('storage', (e) => {
    if (e.key === COLLAPSED_PROJECTS_KEY || e.key === SORT_KEY || e.key === null) {
      collapsedProjects = readCollapsedProjects(); collapseWriteFailed = false; sortMode = readSort(); sortEl.value = sortMode; render();
    }
  });
  // Archived is a separate view (only archived threads), kept for this tab so opening one keeps it.
  const ARCHIVED_KEY = 'wheelchair.showArchived';
  let showArchived = false;
  try { showArchived = sessionStorage.getItem(ARCHIVED_KEY) === '1'; } catch (e) { /* off */ }
  const currentId = new URLSearchParams(location.search).get('id') || '';
  const STAGE = {
    idea: 'Idea', planning: 'Planning', review: 'Review', ready: 'Ready to build', building: 'Building', verifying: 'Verifying', done: 'Done',
  };
  const PACKAGE_STAGE = { ...STAGE, verified: 'Verified', awaiting_done: 'Awaiting Done', merged: 'Merged' };
  const QUICK_STAGE = { building: 'Building', verifying: 'Verifying', verified: 'Verified' };
  const PROVIDER_LABEL = Object.fromEntries((window.WHEELCHAIR_TOOLS || []).map((t) => [t.provider, t.label]));
  let threads = [];
  let byId = new Map();
  let jumpedProject = null;
  const disclosedPackages = new Set();
  let collapsedPackages = new Set();
  try { const saved = JSON.parse(localStorage.getItem('wheelchair.collapsedPackages')); if (Array.isArray(saved)) collapsedPackages = new Set(saved.filter(id => typeof id === 'string')); } catch (_) {}
  let archivedPackages = new Set(collapsedPackages);
  let archivedProjects = new Set(collapsedProjects);
  let notices = [];
  let titles = {};
  let stages = {};   // thread id -> stage label, from the features data
  let waiting = {};  // thread id -> number of open cards that need you
  let onboarding = null; // GET /onboarding when show is true, else null
  let currentLeads = new Map();
  let reconnectedProjects = new Map();
  let leadsOn = false;   // GET /project-lead says project leads are on
  let multiProjects = []; // GET /multi-repo-projects: the saved multi-repo groups

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function base(p) { return String(p || '').split('/').filter(Boolean).pop() || String(p || ''); }
  function ago(iso) {
    const t = Date.parse(iso);
    if (!isFinite(t)) return '';
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }
  // Your last message in the thread; agent activity does not move it. Older threads fall back to creation.
  function userStamp(t) { return Date.parse(t.user_at || t.created_at) || 0; }
  function createdStamp(t) { return Date.parse(t.created_at) || 0; }
  const isMulti = (t) => typeof t.project === 'string' && t.project.startsWith('multi:');
  const savedGroup = (t) => multiProjects.find((g) => 'multi:' + g.id === t.project) || null;
  // A folder's name, or a multi-repo project's: its saved name, else the thread's own copy.
  function projectName(t) {
    if (!isMulti(t)) return base(t.project);
    return savedGroup(t)?.name || t.multi_repo?.name || 'Multi-repo project';
  }
  function nameOf(t) { return t.title || t.slug || projectName(t); }
  // A project is one machine (resolved by the hub) plus one normalized folder path.
  const normPath = (p) => (typeof p === 'string' && p.length > 1 ? p.replace(/\/+$/, '') || '/' : p);
  const projectKey = (t) => JSON.stringify([t.machine_key || t.machine, normPath(t.project)]);
  const shortHome = (p) => String(p || '').replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, '~');

  function row(t) {
    const li = el('li', 'row' + (t.id === currentId ? ' current' : ''));
    li.dataset.id = t.id;
    const top = el('div', 'top');
    // A small fix has no plan and so no plan stage: its done card marks it Done, and until then
    // its pinned progress line says Building, Verifying or Verified.
    const stage = stageOf(t);
    const attention = needsYou(t);
    const working = isWorking(t);
    const dot = el('span', 'dotmark ' + (t.status ? t.status.tone : attention ? 'amber' : stage === 'Done' ? 'green' : stage ? 'blue' : '') + (working ? ' working' : ''));
    if (working) dot.title = 'Working';
    top.appendChild(dot);
    const a = el('a', 'row-link title', nameOf(t));
    a.href = '/wheelchair/app/thread?id=' + encodeURIComponent(t.id);
    if (t.id === currentId) a.setAttribute('aria-current', 'page');
    top.appendChild(a);
    if (t.lead_name) {
      const newest = (t.sessions || []).filter((s) => s.role === 'lead')
        .reduce((a, b) => !a || (b.created_at || '') > (a.created_at || '') ? b : a, null);
      const chip = el(newest && newest.live ? 'a' : 'span', 'lead-chip', t.lead_name);
      if (newest && newest.live) chip.href = '/wheelchair/app/agents?lead=' + encodeURIComponent(t.id);
      top.appendChild(chip);
    }
    // A stub is only a stub until it is opened: once a lead runs in it, it is ordinary work.
    if (isUnopenedStub(t)) {
      top.appendChild(el('span', 'badge', 'stub'));
      if (t.ready) top.appendChild(el('span', 'badge good', 'ready'));
      else if (t.depends_on_parent) {
        top.appendChild(el('span', 'badge warn', 'waiting for ' + (titles[t.parent] || t.parent_title || t.parent)));
      }
    }
    if (t.package_of && !byId.has(t.package_of)) top.appendChild(el('span', 'lead-chip package-badge', 'Part of ' + (t.package_of_info?.title || 'package') + ' · on another machine'));
    if (t.handed_off) top.appendChild(el('span', 'badge', 'handed off'));
    if (t.archived) top.appendChild(el('span', 'badge', 'archived'));
    li.appendChild(top);
    li.appendChild(el('div', 'sub', [
      handoffText(t), stage, t.round ? 'Round ' + t.round.n + (t.round.title ? ': ' + t.round.title : '') : '', attention ? 'needs you' : '', PROVIDER_LABEL[t.provider] || t.cli, t.machine, ago(t.user_at || t.created_at),
    ].filter(Boolean).join(' · ')));
    return li;
  }

  function handoffText(t) { return t.driven_by_project_lead ? 'Driven by project lead' : t.followed_by_project_lead ? 'Following' : ''; }
  function stageOf(t) { return t.status ? t.status.label : stages[t.id] || (t.done_card ? 'Done' : QUICK_STAGE[t.progress_stage]); }
  const needsYou = t => needsYouOf(t, waiting);
  function packageItemStatus(item, member, roadmap) {
    if (item.state === 'away') return 'On another machine';
    if (item.state === 'merged' && !isReopenedMerge(item, member)) return 'Merged';
    if (item.state === 'archived') return 'Archived';
    if (item.stage && (item.stage !== 'merged' || item.state !== 'merged')) return PACKAGE_STAGE[item.stage] || item.stage;
    if (item.state === 'waiting') return 'Waiting on #' + item.waiting_on;
    if (isBlockedStub(member)) {
      const dependency = roadmap.findIndex(part => part.thread_id === member.parent);
      if (dependency >= 0) return 'Waiting on #' + (dependency + 1);
    }
    if (member) return stageOf(member) || (member.status ? 'Not started' : 'Idea');
    return item.state === 'stopped' ? 'Stopped' : 'Not started';
  }
  function stageSearchText(stage) {
    const aliases = { Review: 'review reviewing', 'Ready to build': 'ready to build approved', Verifying: 'verifying verify', Verified: 'verified verify', Building: 'building build', Planning: 'planning plan' };
    return aliases[stage] || String(stage || '').toLowerCase();
  }
  function threadSearchText(t, groupText) {
    const stage = stageOf(t) || '';
    const stub = isUnopenedStub(t);
    return [groupText, nameOf(t), stageSearchText(stage), needsYou(t) ? 'needs you waiting' : '', isWorking(t) ? 'working' : '',
      stub ? 'stub' : '', stub && t.ready ? 'ready' : '', stub && !t.ready && t.depends_on_parent ? 'waiting' : '',
      t.package_of && !byId.has(t.package_of) ? 'part of ' + (t.package_of_info?.title || 'package') + ' on another machine' : '',
      t.handed_off ? 'handed off' : '', t.archived ? 'archived' : ''].join(' ').toLowerCase();
  }
  const sectionLabels = { waiting: 'Waiting', done: 'Done / archived', other: 'Other' };

  function packageMembers(items, roadmap) {
    const list = el('ul', 'package-members');
    for (const item of items) {
      const member = byId.get(item.thread_id);
      const status = packageItemStatus(item, member, roadmap);
      if (member) {
        const child = row(member);
        child.classList.add('package-member');
        if (member.archived) child.classList.add('package-archived');
        child.querySelector('.sub').textContent = [handoffText(member), status].filter(Boolean).join(' · ');
        list.append(child);
      } else {
        const child = el('li', 'row package-member');
        const top = el('div', 'top');
        top.append(el('span', 'dotmark package-unopened-dot'), document.createTextNode(item.title));
        child.append(top, el('div', 'sub', status));
        list.append(child);
      }
    }
    return list;
  }

  function packageDisclosure(t, hidden, items, shown) {
    const sections = Object.keys(sectionLabels).filter(key => hidden[key].length);
    if (!sections.length) return null;
    const open = disclosedPackages.has(t.id);
    const details = el('div', 'package-details');
    const button = el('button', 'package-more');
    const summary = sections.map(key => hidden[key].length + ' ' + sectionLabels[key].toLowerCase()).join(' · ');
    const hint = open ? 'Hide' : 'Show all ' + items.length;
    const arrow = el('span', 'package-more-chevron', open ? '▾' : '▸');
    arrow.setAttribute('aria-hidden', 'true');
    button.append(arrow, el('span', '', summary), el('span', 'package-more-hint', hint));
    button.type = 'button';
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', (open ? 'Hide remaining items' : 'Show all ' + items.length + ' items') + ' in ' + nameOf(t) + ' · ' + shown + ' always shown · ' + summary);
    button.onclick = () => {
      if (open) disclosedPackages.delete(t.id);
      else disclosedPackages.add(t.id);
      render();
    };
    details.append(button);
    if (open) {
      for (const key of sections) {
        details.append(el('div', 'package-section', sectionLabels[key] + ' (' + hidden[key].length + ')'), packageMembers(hidden[key], items));
      }
    }
    return details;
  }

  function packageRow(t, hasSearch, matchedItems) {
    const li = el('li', 'package-group');
    li.dataset.packageId = t.id;
    const header = el('div', 'package-header');
    const collapsed = showArchived ? archivedPackages : collapsedPackages;
    const open = hasSearch || !collapsed.has(t.id);
    const toggle = el('button', 'package-toggle', open ? '▾' : '▸');
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Toggle package');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.disabled = hasSearch;
    toggle.onclick = () => {
      if (open) collapsed.add(t.id); else collapsed.delete(t.id);
      if (!showArchived) {
        try { localStorage.setItem('wheelchair.collapsedPackages', JSON.stringify([...collapsed])); } catch (_) {}
      }
      render();
    };
    const link = el('a', 'row-link title', nameOf(t));
    link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(t.id);
    if (t.id === currentId) link.setAttribute('aria-current', 'page');
    const items = t.package.items || [];
    const { visible, hidden, counts } = classifyPackage(items, byId, currentId, waiting);
    const title = el('div', 'package-title');
    title.append(link, el('span', 'badge', 'Package'));
    const count = el('div', 'package-count');
    if (!showArchived) {
      count.append(el('strong', '', counts.active + ' active'));
      for (const key of ['waiting', 'other']) {
        if (counts[key]) count.append(' · ' + counts[key] + ' ' + key);
      }
      count.append(' · ');
    }
    count.append(counts.done + ' of ' + items.length + ' done');
    const info = el('div', 'package-info');
    info.append(title, count);
    header.append(toggle, info);
    li.append(header);
    if (!open) return li;
    if (hasSearch || showArchived) {
      li.append(packageMembers(matchedItems || items, items));
    } else {
      if (visible.length) li.append(packageMembers(visible, items));
      const disclosure = packageDisclosure(t, hidden, items, visible.length);
      if (disclosure) li.append(disclosure);
    }
    return li;
  }

  // A pinned conversation row (the assistant's, or a project lead's): never archivable, with a line
  // of its latest reply. A project lead with no record yet has no thread to link to.
  function conversationRow(t, cls, label, empty) {
    const li = el('li', 'row ' + cls + (t && t.id === currentId ? ' current' : ''));
    if (t) li.dataset.id = t.id;
    const top = el('div', 'top');
    const n = t ? (t.status ? (typeof t.status.needs_count === 'number' ? t.status.needs_count : t.status.needs_you) : waiting[t.id]) : 0;
    const preview = t ? previewOf(t.id).text : '';
    const handoffs = t && t.project_lead_handoffs && t.project_lead_handoffs.driving > 0 ? t.project_lead_handoffs : null;
    const handoffLine = handoffs
      ? 'Driving ' + handoffs.driving + (handoffs.driving === 1 ? ' thread' : ' threads') + ' · Following ' + handoffs.following
      : '';
    // The assistant's dot is always blue; a project lead's turns amber when it needs you and stays grey until it has something to say.
    const colour = cls === 'assistant-row' ? 'blue' : n ? 'amber' : (handoffLine || preview) ? 'blue' : '';
    top.appendChild(el('span', 'dotmark ' + colour));
    const a = el('a', 'row-link title', label);
    a.href = t ? '/wheelchair/app/thread?id=' + encodeURIComponent(t.id) : '#';
    if (t && t.id === currentId) a.setAttribute('aria-current', 'page');
    top.appendChild(a);
    if (n) top.appendChild(el('span', 'badge warn', (typeof n === 'number' ? n + ' ' : '') + 'needs you'));
    li.appendChild(top);
    li.appendChild(el('div', 'sub assistant-preview', handoffLine || preview || empty));
    return li;
  }

  let opening = false;
  // Opening an unstarted project lead makes its record (which starts nothing), then goes to it.
  async function openProjectLead(machine, path) {
    if (opening) return;
    opening = true;
    try {
      const res = await fetch(API + '/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine, path }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
      location.assign('/wheelchair/app/thread?id=' + encodeURIComponent(out.thread));
    } catch (e) { errorEl.hidden = false; errorEl.textContent = 'Could not open the project lead: ' + e.message; }
    finally { opening = false; }
  }

  const headings = () => [...listEl.querySelectorAll('.group-header')];
  const headingFor = key => headings().find(heading => heading.dataset.projectKey === key);

  function foldProject(key, open) {
    const next = showArchived ? archivedProjects : collapseWriteFailed ? new Set(collapsedProjects) : readCollapsedProjects();
    if (open || next.has(key)) next.delete(key); else next.add(key);
    if (showArchived) return;
    collapsedProjects = next;
    try { localStorage.setItem(COLLAPSED_PROJECTS_KEY, JSON.stringify([...next])); collapseWriteFailed = false; } catch (_) { collapseWriteFailed = true; }
  }

  function indexButton(group, selected) {
    const { key, first, where, suffix, label, signals } = group;
    const button = el('button', 'project-index-row');
    button.type = 'button';
    button.dataset.projectKey = key;
    button.setAttribute('aria-current', String(selected));
    const detail = [first.project === where ? '' : first.project, suffix ? '' : first.machine_key || first.machine].filter(Boolean);
    const meta = signals.attention ? signals.attention + ' needs you' : signals.active ? signals.active + ' active' : '';
    button.setAttribute('aria-label', [label, ...detail, meta, signals.signal === 'working' ? 'working' : ''].filter(Boolean).join(' · '));
    button.title = [label, ...detail].join(' · ');
    const dot = el('span', 'dotmark' + (signals.signal === 'attention' ? ' amber' : signals.signal === 'working' ? ' working' : ''));
    dot.setAttribute('aria-hidden', 'true');
    button.append(dot, el('span', 'project-index-name', label));
    if (meta) button.append(el('span', 'project-index-meta' + (signals.attention ? ' warn' : ''), meta));
    button.onclick = () => {
      jumpedProject = key;
      foldProject(key, true);
      render({ jump: true });
    };
    return button;
  }

  function renderIndex(groups, normal) {
    if (normal && !groups.some(group => group.key === jumpedProject)) jumpedProject = null;
    indexEl.hidden = !normal || groups.length < 2;
    indexEl.replaceChildren();
    if (indexEl.hidden) return;
    const selected = jumpedProject || groups.find(({ members, record }) => record?.id === currentId || members.some(t =>
      t.id === currentId || t.package?.items?.some(item => item.thread_id === currentId)))?.key || groups[0].key;
    for (const group of groups) indexEl.append(indexButton(group, group.key === selected));
    return selected;
  }

  function restoreListPosition({ jump, resetScroll, scroller, top }) {
    listEl.style.removeProperty('--project-jump-space');
    if (!scroller) return;
    const target = indexEl.hidden ? null : headingFor(jumpedProject);
    let offset = 0;
    if (target && scroller.clientHeight) {
      const stickyBottom = desktop.matches ? scrollEl.getBoundingClientRect().top
        : parseFloat(getComputedStyle(indexEl).top) + indexEl.offsetHeight;
      offset = target.getBoundingClientRect().top - stickyBottom;
      // Leave only the space needed to align a heading near the end at the top.
      const trailing = listEl.getBoundingClientRect().bottom - target.getBoundingClientRect().top;
      const visible = desktop.matches ? scroller.clientHeight : scroller.clientHeight - stickyBottom;
      listEl.style.setProperty('--project-jump-space', Math.max(0, Math.ceil(visible - trailing)) + 'px');
    }
    scroller.scrollTop = jump && target ? scroller.scrollTop + offset : resetScroll ? 0 : top;
  }

  function listFocus() {
    const active = document.activeElement;
    if (indexEl.contains(active)) return [indexEl, '.project-index-row', 'projectKey', active.dataset.projectKey];
    const heading = active.closest('.group-header');
    if (heading && active.matches('.group-toggle')) return [listEl, '.group-toggle', 'projectKey', heading.dataset.projectKey];
    const pkg = active.closest('.package-group');
    if (pkg && active.matches('.package-toggle, .package-more')) return [listEl, '.' + active.className, 'packageId', pkg.dataset.packageId];
    return null;
  }

  function restoreListFocus(focused) {
    if (!focused) return;
    const [root, selector, key, value] = focused;
    const controls = [...root.querySelectorAll(selector)];
    const replacement = controls.find(control => control.closest('[data-package-id], [data-project-key]')?.dataset[key] === value)
      || (root === indexEl ? controls.find(control => control.getAttribute('aria-current') === 'true') : null);
    if (replacement && !replacement.disabled) {
      replacement.focus({ preventScroll: true });
      if (root === indexEl && replacement.offsetTop < indexEl.scrollTop) indexEl.scrollTop = replacement.offsetTop;
      if (root === indexEl && replacement.offsetTop + replacement.offsetHeight > indexEl.scrollTop + indexEl.clientHeight) {
        indexEl.scrollTop = replacement.offsetTop + replacement.offsetHeight - indexEl.clientHeight;
      }
    }
  }

  function render({ jump = false, resetScroll = false } = {}) {
    const scroller = desktop.matches ? scrollEl
      : shellEl?.classList.contains('on-index') ? document.scrollingElement : null;
    const top = scroller?.scrollTop;
    const indexTop = indexEl.scrollTop;
    const focused = listFocus();
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hasSearch = tokens.length > 0;
    const matches = (text) => tokens.every(tok => text.toLowerCase().includes(tok));
    const assistant = threads.find((t) => t.assistant);
    const showAssistant = assistant && !showArchived && (!hasSearch || matches('personal assistant' + (needsYou(assistant) ? ' needs you' : '')));
    const ordinary = threads.filter((t) => !t.assistant && !t.project_lead && (!t.package_of || !byId.has(t.package_of)));
    const hasAnyOpenThreads = ordinary.some(t => !t.archived);
    const isVisibleByBoard = (t) => showArchived || hasSearch || t.show_in_threads !== false || needsYou(t) || t.id === currentId ||
      (t.package && (t.package.items || []).some(i => { const m = byId.get(i.thread_id); return m && !m.archived && (needsYou(m) || m.id === currentId); }));
    const prioritizeWorking = !showArchived && !hasSearch && sortMode === 'user';
    const workingIds = new Set(prioritizeWorking ? threads.filter(isWorking).map(t => t.id) : []);
    const workingFirst = t => Number(workingIds.has(t.id) || !!t.package?.items?.some(item => workingIds.has(item.thread_id)));
    const stubLast = t => Number(!t.package && isUnopenedStub(t));
    const shown = ordinary.filter((t) => !!t.archived === showArchived && isVisibleByBoard(t))
      .sort((a, b) => (prioritizeWorking ? workingFirst(b) - workingFirst(a) : 0)
        || (!showArchived ? stubLast(a) - stubLast(b) : 0)
        || (sortMode === 'created' ? createdStamp(b) - createdStamp(a) || userStamp(b) - userStamp(a) : userStamp(b) - userStamp(a) || createdStamp(b) - createdStamp(a))
        || String(a.id).localeCompare(String(b.id)));
    archivedBtn.setAttribute('aria-pressed', String(showArchived));
    archivedBtn.textContent = showArchived ? '\u2190 Back to threads' : 'Archived';
    listEl.textContent = '';
    emptyEl.textContent = hasSearch ? 'No matching threads.' : showArchived ? 'No archived threads.' : 'No threads yet.';
    if (showArchived) listEl.appendChild(el('li', 'group-label', 'Archived'));
    if (showAssistant) listEl.appendChild(conversationRow(assistant, 'assistant-row', 'Personal assistant', 'Ask it about your threads.'));
    if (onboarding && !showArchived && !hasSearch) {
      const li = el('li', 'card onboarding'); li.id = 'onboarding';
      li.appendChild(el('h3', '', 'Set up an agent'));
      const steps = el('ul', 'ob-steps');
      for (const step of onboarding.steps || []) {
        const item = el('li', 'ob-step' + (step.done ? ' done' : ''));
        item.dataset.step = step.id;
        item.appendChild(el('span', 'ob-tick', step.done ? '\u2713' : '\u25CB'));
        const text = el('span', 'ob-text'); text.appendChild(el('span', '', step.label));
        if (step.id === 'start' && !step.done && step.reason) text.appendChild(el('span', 'ob-reason dim', step.reason));
        item.appendChild(text); steps.appendChild(item);
      }
      li.appendChild(steps);
      li.appendChild(el('p', 'dim', "Leave out the ones you don't use."));
      const open = el('a', 'btn-link primary', 'Open Settings'); open.href = '/wheelchair/app/settings#providers';
      li.appendChild(open); listEl.appendChild(li);
    }
    for (const notice of showArchived || hasSearch ? [] : notices) {
      const li = el('li', 'card amber'); li.appendChild(el('p', '', notice.text));
      const dismiss = el('button', 'small', 'Dismiss'); dismiss.type = 'button';
      dismiss.addEventListener('click', async () => {
        dismiss.disabled = true;
        try {
          const res = await fetch(API + '/handoff-revokes/dismiss', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ thread_id: notice.thread_id, sha: notice.sha }) });
          const out = await res.json().catch(() => ({})); if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
          notices = notices.filter((n) => n.thread_id !== notice.thread_id || n.sha !== notice.sha); render();
        } catch (e) { errorEl.hidden = false; errorEl.textContent = e.message; dismiss.disabled = false; }
      });
      li.appendChild(dismiss); listEl.appendChild(li);
    }
    // Group by project after sorting the rows within each group.
    const groups = new Map();
    for (const t of shown) {
      const key = projectKey(t);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    const leads = new Map();
    for (const t of threads) {
      if (!t.project_lead) continue;
      const key = projectKey(t);
      if (currentLeads.get(key) === t.id) leads.set(key, t);
    }
    if (leadsOn && !showArchived) {
      for (const key of reconnectedProjects.keys()) {
        if (!groups.has(key)) groups.set(key, []);
      }
      if (!hasSearch) {
        for (const [key, record] of leads) {
          if (!groups.has(key) && needsYou(record) && record.machine_key && (!isMulti(record) || savedGroup(record))) groups.set(key, []);
        }
      }
    }
    if (!hasSearch) {
      emptyEl.hidden = groups.size > 0 || !!showAssistant;
      if (!showArchived && !emptyEl.hidden && hasAnyOpenThreads) emptyEl.textContent = 'No threads in shown priority groups.';
    }
    // Two shown groups with one folder name are told apart by path, and by machine when those differ.
    const sameName = new Map();
    for (const [key, members] of groups) {
      const first = members[0] || leads.get(key) || reconnectedProjects.get(key);
      const name = projectName(first);
      if (!sameName.has(name)) sameName.set(name, []);
      sameName.get(name).push(first);
    }
    const ordered = [...groups].map(([key, members]) => {
      const first = members[0] || leads.get(key) || reconnectedProjects.get(key);
      const twins = sameName.get(projectName(first));
      const shared = twins.length > 1;
      const where = shared && !isMulti(first) ? shortHome(first.project) : projectName(first);
      const machines = new Set(twins.map(t => t.machine_key || t.machine));
      const suffix = shared && machines.size > 1 ? ' · ' + (first.machine_key || first.machine) : '';
      const record = leads.get(key);
      const leadEligible = leadsOn && !showArchived && first.machine_key && (!isMulti(first) || record || savedGroup(first));
      const signals = groupSignals(members, leadEligible ? record : null, byId, waiting);
      return { key, members, first, shared, where, suffix, label: where + suffix, record: leadEligible ? record : null, leadEligible, signals };
    });
    const orderedGroups = orderGroups(ordered);
    const selectedProject = renderIndex(orderedGroups, !showArchived && !hasSearch);
    let resultCount = showAssistant ? 1 : 0;
    for (const { key, members, first, shared, where, suffix, label, record, leadEligible, signals } of orderedGroups) {
      const groupText = [label, projectName(first), first.project || ''].join(' ').toLowerCase();
      const showLead = leadEligible && (!hasSearch || matches([groupText, where + ' lead' + suffix, 'project lead', needsYou(record) ? 'needs you' : ''].join(' ')));
      const matchesByThread = new Map();
      for (const t of members) {
        if (!hasSearch) { matchesByThread.set(t, null); continue; }
        if (!t.package) { if (matches(threadSearchText(t, groupText))) matchesByThread.set(t, null); continue; }
        const items = t.package.items || [];
        if (matches([groupText, nameOf(t), 'package', t.archived ? 'archived' : ''].join(' '))) { matchesByThread.set(t, null); continue; }
        const filtered = items.filter(item => {
          const member = byId.get(item.thread_id);
          return matches([groupText, member ? nameOf(member) : (item.title || ''), stageSearchText(packageItemStatus(item, member, items)),
            member && !member.archived && needsYou(member) ? 'needs you waiting' : '', member && isWorking(member) ? 'working' : '',
            member && member.handed_off ? 'handed off' : '', member && member.archived ? 'archived' : ''].join(' '));
        });
        if (filtered.length) matchesByThread.set(t, filtered);
      }
      if (hasSearch && !showLead && !matchesByThread.size) continue;
      resultCount++;
      const collapsed = !hasSearch && (showArchived ? archivedProjects : collapsedProjects).has(key);
      const heading = el('li', 'group-label group-header' + (shared && !isMulti(first) ? ' path' : ''));
      heading.dataset.projectKey = key;
      if (key === selectedProject) heading.classList.add('indexed-current');
      const toggle = el('button', 'group-toggle'); toggle.type = 'button';
      toggle.setAttribute('aria-expanded', String(!collapsed)); toggle.disabled = hasSearch;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'group-chevron'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('viewBox', '0 0 8 8');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', 'M1 1h6L4 7z'); svg.appendChild(path);
      toggle.append(svg, el('span', 'group-name', label));
      if (collapsed) {
        toggle.appendChild(el('span', 'group-count', String(members.length)));
        if (signals.attention) { const dot = el('span', 'dotmark amber group-needs'); dot.title = 'Needs you'; dot.setAttribute('aria-label', 'Needs you'); toggle.appendChild(dot); }
      }
      toggle.addEventListener('click', () => {
        foldProject(key, false);
        render();
      });
      heading.appendChild(toggle); listEl.appendChild(heading);
      if (collapsed) continue;
      if (showLead) {
        const li = conversationRow(record, 'lead-row', where + ' lead' + suffix, 'Ask about this project');
        li.querySelector('a').addEventListener('click', (ev) => { ev.preventDefault(); openProjectLead(first.machine, first.project); });
        listEl.appendChild(li);
      }
      for (const [t, items] of matchesByThread) listEl.appendChild(t.package ? packageRow(t, hasSearch, items) : row(t));
    }
    if (hasSearch) emptyEl.hidden = resultCount > 0;
    indexEl.scrollTop = indexTop;
    restoreListPosition({ jump, resetScroll, scroller, top });
    restoreListFocus(focused);
  }

  // The last list this tab saw, drawn at once on the next page load so switching threads
  // never shows an empty sidebar while the fresh list is fetched. Storage may throw; then skip it.
  const CACHE_KEY = 'wheelchair.threadList';
  // A thread the hub just archived for this tab stays archived here until it is reopened as a new incarnation (archive-floor.js).
  const floored = (list, fresh = true) => (window.WCArchiveFloor ? window.WCArchiveFloor.applyList(list, undefined, undefined, fresh) : list);
  function apply(list, features) {
    threads = list;
    byId = new Map(list.map(t => [t.id, t]));
    stages = {}; waiting = {};
    for (const key of Object.keys(STAGE)) for (const f of features[key] || []) stages[f.id] = STAGE[key];
    for (const n of features.needs || []) waiting[n.thread_id] = (waiting[n.thread_id] || 0) + 1;
    titles = {};
    for (const t of threads) titles[t.id] = nameOf(t);
    render();
  }
  function fallbackLeads(list) {
    const groups = new Map();
    for (const t of list) {
      if (!t.project_lead) continue;
      const key = projectKey(t);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    return new Map([...groups].filter(([, rows]) => !rows.some(t => t.project_lead_retired === true))
      .map(([key, rows]) => [key, rows[0].id]));
  }
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (cached && Array.isArray(cached.threads)) {
      leadsOn = !!cached.leadsOn; multiProjects = cached.multiProjects || [];
      const list = floored(cached.threads, false);
      currentLeads = fallbackLeads(list);
      apply(list, cached.features || {});
    }
  } catch (e) { /* draw on the first fetch instead */ }

  async function pollOnboarding() {
    try {
      const res = await fetch(API + '/onboarding');
      if (!res.ok) throw new Error('http ' + res.status);
      const body = await res.json();
      onboarding = body && body.show && Array.isArray(body.steps) && body.steps.length ? body : null;
    } catch (e) { onboarding = null; }
    render();
  }

  // One line from the assistant's newest reply: its first non-empty line, minus leading Markdown block
  // markers and emphasis marks, cut at 90 characters.
  const previewStyle = document.createElement('link');
  previewStyle.rel = 'stylesheet'; previewStyle.href = '/wheelchair/assets/pages/views.css';
  document.head.appendChild(previewStyle);
  function previewLine(text) {
    const line = String(text).split('\n').map((x) => x.trim()).find(Boolean) || '';
    const plain = line.replace(/^(?:#{1,6}\s+|>\s*|[-*]\s+|\d+\.\s+)+/, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').trim();
    return plain.length > 90 ? plain.slice(0, 89) + '\u2026' : plain;
  }

  // Fetched on load and then at most once a minute, never awaited by the list; a failure keeps the last one.
  // Cached per conversation: the assistant's and each project lead's.
  const previews = {};
  const previewKey = (threadId) => 'wheelchair.preview:' + threadId;
  function previewOf(threadId) {
    if (!previews[threadId]) {
      let text = '';
      try { text = sessionStorage.getItem(previewKey(threadId)) || ''; } catch (e) { /* none yet */ }
      previews[threadId] = { text, at: 0, busy: false };
    }
    return previews[threadId];
  }
  async function loadPreview(threadId) {
    const entry = previewOf(threadId);
    if (entry.busy || Date.now() - entry.at < 60000) return;
    entry.busy = true; entry.at = Date.now();
    try {
      const res = await fetch(API + '/threads/' + encodeURIComponent(threadId) + '/chat');
      if (!res.ok) return;
      const body = await res.json();
      const last = (body.items || []).filter((i) => i.type === 'assistant' && i.text).pop();
      const next = last ? previewLine(last.text) : '';
      try { sessionStorage.setItem(previewKey(threadId), next); } catch (e) { /* no cache */ }
      if (next !== entry.text) { entry.text = next; render(); }
    } catch (e) { /* keep the last preview */ } finally { entry.busy = false; }
  }

  let pollSeq = 0;
  async function poll() {
    const seq = ++pollSeq;
    pollOnboarding();
    try {
      const [res, projectLeads, multi] = await Promise.all([
        fetch(API + '/threads?view=list'),
        fetch(API + '/project-lead').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch(API + '/multi-repo-projects').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]);
      if (!res.ok) throw new Error('http ' + res.status);
      const payload = await res.json();
      if (seq !== pollSeq) return;
      const list = floored(payload.threads || []); notices = payload.revoke_notices || [];
      errorEl.hidden = true;
      if (projectLeads) leadsOn = projectLeads.on === true;
      if (multi) multiProjects = multi.multi_repo_projects || [];
      const candidates = new Map();
      for (const t of list) {
        if (!t.project_lead || !t.project || !(t.machine_key || t.machine)) continue;
        const key = projectKey(t);
        if (!candidates.has(key)) candidates.set(key, []);
        candidates.get(key).push(t);
      }
      const statuses = leadsOn ? await Promise.all([...candidates].map(async ([key, leads]) => {
        const retired = leads.find(row => row.project_lead_retired === true);
        const current = leads.find(row => row.project_lead_retired === false);
        if (!retired) return { key, thread: leads[0].id };
        // A saved folder can be re-added before it has any ordinary threads.
        const t = current || retired || leads[0];
        try {
          const q = new URLSearchParams({ machine: t.machine_key || t.machine, project: t.project });
          const response = await fetch(API + '/project-lead?' + q);
          const status = await response.json();
          if (response.ok) return { key, thread: status.thread, project: retired && status.project ? t : null };
        } catch (_) {
          // The next poll retries the catalog read.
        }
        return { key, thread: current?.id };
      })) : [];
      if (seq !== pollSeq) return;
      currentLeads = new Map(statuses.map(({ key, thread }) => [key, thread]));
      reconnectedProjects = new Map(statuses.filter(status => status.project).map(({ key, project }) => [key, project]));
      apply(list, {});
      for (const t of list) if (t.assistant || (leadsOn && currentLeads.get(projectKey(t)) === t.id)) loadPreview(t.id);
      try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ threads: list, leadsOn, multiProjects })); } catch (e) { /* no cache */ }
    } catch (e) {
      if (seq !== pollSeq) return;
      errorEl.hidden = false;
      errorEl.textContent = 'Could not refresh threads.';
    }
  }

  window.addEventListener('wc-threads-refresh', () => {
    // The page just recorded an accepted Archive: redraw from the cached list with it laid over, then fetch.
    if (window.WCArchiveFloor && threads.length) { apply(floored(threads, false), {}); }
    poll();
  });

  archivedBtn.addEventListener('click', () => {
    showArchived = !showArchived;
    if (showArchived) {
      archivedPackages = new Set(collapsedPackages);
      archivedProjects = new Set(collapsedProjects);
    }
    render({ resetScroll: true });
    try { sessionStorage.setItem(ARCHIVED_KEY, showArchived ? '1' : '0'); } catch (e) { /* this page only */ }
  });

  // Desktop mouse drag-to-resize for the threads sidebar, bounded so it stays comfortable.
  const colListEl = shellEl && shellEl.querySelector('.col-list');
  if (shellEl && colListEl) {
    const WIDTH_KEY = 'wheelchair.listWidth';
    const MIN_W = 240;
    const MAX_W = 400;
    const MID_MAX_W = 320;
    const maxForViewport = () => (
      window.innerWidth < 1100 && !shellEl.classList.contains('no-side') && !document.body.classList.contains('assistant-thread')
        ? MID_MAX_W
        : MAX_W
    );
    const clampW = (w) => Math.min(maxForViewport(), Math.max(MIN_W, Math.round(w)));
    const handle = el('div', 'col-list-resize');
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', 'Resize thread list');
    handle.setAttribute('aria-valuemin', String(MIN_W));
    handle.setAttribute('aria-valuemax', String(MAX_W));
    handle.tabIndex = 0;
    handle.title = 'Drag to resize thread list (double-click to reset)';
    colListEl.appendChild(handle);

    const syncAria = (w) => {
      handle.setAttribute('aria-valuemax', String(maxForViewport()));
      handle.setAttribute('aria-valuenow', String(Math.round(w || colListEl.getBoundingClientRect().width)));
    };
    const applyWidth = (w, persist) => {
      const clamped = clampW(w);
      shellEl.style.setProperty('--list-w', clamped + 'px');
      syncAria(clamped);
      if (persist) {
        try { localStorage.setItem(WIDTH_KEY, String(clamped)); } catch (e) { /* this page only */ }
      }
      return clamped;
    };
    const resetWidth = () => {
      shellEl.style.removeProperty('--list-w');
      try { localStorage.removeItem(WIDTH_KEY); } catch (e) { /* this page only */ }
      syncAria();
    };

    try {
      const saved = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= MIN_W && saved <= MAX_W) {
        shellEl.style.setProperty('--list-w', Math.round(saved) + 'px');
      }
    } catch (e) { /* default width */ }
    syncAria();

    let drag = null;
    const endDrag = (e) => {
      if (!drag) return;
      const finalW = drag.last;
      const pid = drag.pointerId;
      drag = null;
      handle.classList.remove('dragging');
      document.body.classList.remove('col-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      try { if (handle.hasPointerCapture(pid)) handle.releasePointerCapture(pid); } catch (err) { /* ignore */ }
      if (finalW !== null) {
        try { localStorage.setItem(WIDTH_KEY, String(finalW)); } catch (err) { /* this page only */ }
      }
    };
    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag.last = applyWidth(drag.startW + (e.clientX - drag.startX), false);
    };
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.pointerType && e.pointerType !== 'mouse')) return;
      e.preventDefault();
      drag = { pointerId: e.pointerId, startX: e.clientX, startW: colListEl.getBoundingClientRect().width, last: null };
      handle.classList.add('dragging');
      document.body.classList.add('col-resizing');
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
    });
    handle.addEventListener('dblclick', resetWidth);
    handle.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const cur = colListEl.getBoundingClientRect().width;
        applyWidth(cur + (e.key === 'ArrowRight' ? 16 : -16), true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        resetWidth();
      }
    });
    window.addEventListener('resize', () => syncAria());
  }

  if (new URLSearchParams(location.search).get('new')) location.replace('/wheelchair/app/new');

  poll();
  window.wcPoller(poll, 5000);
})();
