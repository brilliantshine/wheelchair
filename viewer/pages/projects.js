'use strict';

// Projects page: the project sidebar (and phone selector), All projects, and one project's Work
// and Settings tabs. A project is one machine plus one exact folder path; the hub's own machine
// is always keyed 'hub'. Only what the API gives is shown.
(() => {
  const API = '/wheelchair/api';
  const STAGES = [
    ['idea', 'Idea'],
    ['planning', 'Planning'],
    ['review', 'Review'],
    ['ready', 'Ready to build'],
    ['building', 'Building'],
    ['verifying', 'Verifying'],
    ['verified', 'Verified'],
    ['done', 'Done'],
    ['merged', 'Merged'],
  ];
  const KIND = { question: 'Question', needs: 'Needs you', approval: 'Plan approved', reach: 'Cross-project', permit: 'Pull request', command: 'Run command', sudo: 'Run as root', merged: 'Merged' };
  const PREVIEW_LIMIT = { done: 3, merged: 3 };
  const previewLimit = (key) => PREVIEW_LIMIT[key] || 4;
  const DISCOVERY_EVERY = 60000;
  const DISCOVERY_RETRY = 30000;

  const $ = (id) => document.getElementById(id);
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  // For labels only: identity strips trailing slashes (preserving '/').
  function base(p) { return String(p || '').split('/').filter(Boolean).pop() || String(p || ''); }
  const normPath = (p) => (typeof p === 'string' && p.length > 1 ? p.replace(/\/+$/, '') || '/' : p);
  const keyOf = (machine, path) => JSON.stringify([machine, normPath(path)]);
  const MR = window.MultiRepo;

  // ---- data -----------------------------------------------------------------------------

  let features = null;      // the last accepted /features
  let threads = [];
  let threadsLoaded = false;
  let groups = [];          // the last successful /sessions
  let sessionsSettled = false;
  let sessionsOk = false;
  let hubAliases = new Set();
  let hubName = '';
  let settings = null;      // the last accepted /settings/projects snapshot
  let verification = {};    // path -> level, as last saved or read
  let prCiWait = {};
  let repoLaw = {};
  let baseBranch = {};      // path -> starting branch, as last saved or read
  const repoLawDrafts = new Map();
  let repoLawDraftSeq = 0;
  let ciSeen = {};
  let lastSettingsRev = null;
  const discovery = new Map(); // machine -> { seq, found, previous, due }
  let reachable = [];
  let reachableKey = null;

  // ---- page state -----------------------------------------------------------------------

  const params = new URLSearchParams(location.search);
  const wanted = { machine: params.get('machine') || '', path: normPath(params.get('project') || '') };
  // null is All projects.
  let selection = wanted.machine && wanted.path ? { ...wanted } : null;
  let tab = ['work', 'board', 'settings'].includes(params.get('tab')) ? params.get('tab') : 'work';
  // A link naming a machine other than 'hub' may use the hub's hostname; wait for /sessions
  // before mounting Project tools under it.
  let aliasPending = Boolean(selection && selection.machine !== 'hub');
  const stageOpen = new Map(); // scopeKey -> Set<stageKey>
  const scopeKey = () => (selection ? keyOf(canon(selection.machine), selection.path) : '');
  const isStageExpanded = (scope, stage) => Boolean(stageOpen.get(scope)?.has(stage));
  function setStageExpanded(scope, stage, open) {
    let set = stageOpen.get(scope);
    if (!set) { set = new Set(); stageOpen.set(scope, set); }
    if (open) set.add(stage);
    else set.delete(stage);
  }
  let busy = false;         // a Project tools save is in flight: no project switching
  let mounted = null;       // { key, handle }
  let movedNotice = !selection && params.get('from') === 'tools';
  // The inline "Remove project" confirmation, and the key of the removal now in flight.
  let removal = { open: false, error: '' };
  let removing = '';
  let removeGen = 0;        // moves when a removal starts or ends: older settings polls are dropped
  const locked = () => busy || Boolean(removing); // no project switching
  const resetRemoval = () => { removal = { open: false, error: '' }; deletion = { open: false, error: '', busy: false }; };
  let deletion = { open: false, error: '', busy: false }; // the inline "Delete group" confirmation

  // ---- multi-repo groups ----------------------------------------------------------------
  const allGroups = () => settings?.multi_repo_projects || [];
  const groupByPath = (path) => allGroups().find((g) => MR.key(g.id) === path) || null;
  const selectedGroup = () => (selection && MR.isKey(selection.path) ? groupByPath(selection.path) : null);
  // A group's name, from the saved groups or (for a deleted one) a thread's own copy.
  const groupName = (path) => groupByPath(path)?.name
    || threads.find((t) => t.project === path && t.multi_repo)?.multi_repo.name || 'Multi-repo project';
  const folderName = (path) => (MR.isKey(path) ? groupName(path) : base(path));

  const canon = (machine) => (!machine || machine === 'hub' || hubAliases.has(machine) ? 'hub' : machine);
  const machineName = (machine) => (machine === 'hub' ? hubName || 'hub' : machine);

  let lastNotifiedProject = selection ? keyOf(selection.machine, selection.path) : '';
  function syncUrl() {
    const query = new URLSearchParams();
    if (selection) {
      query.set('machine', selection.machine);
      query.set('project', selection.path);
      query.set('tab', tab);
    }
    const text = query.toString();
    history.replaceState(history.state, '', location.pathname + (text ? `?${text}` : ''));
    const nextProject = selection ? keyOf(selection.machine, selection.path) : '';
    if (lastNotifiedProject !== nextProject) {
      repoLawDrafts.clear();
      lastNotifiedProject = nextProject;
      window.dispatchEvent(new Event('wc-project-change'));
    }
  }

  function select(next) {
    if (locked()) return;
    resetRemoval();
    selection = next;
    aliasPending = false;
    tab = selection ? tab : 'work';
    if (selection) movedNotice = false;
    syncUrl();
    refreshView();
  }

  // Switching project from the sidebar or selector opens its Work tab.
  function choose(entry) {
    if (locked()) return;
    const same = entry && selection && keyOf(entry.machine, entry.path) === keyOf(selection.machine, selection.path);
    if (!same) tab = 'work';
    select(entry ? { machine: entry.machine, path: entry.path } : null);
  }

  // ---- catalog --------------------------------------------------------------------------

  function threadIndex() {
    const byId = new Map();
    for (const t of threads) byId.set(t.id, t);
    return byId;
  }
  const threadKey = (t) => (t && t.project ? keyOf(canon(t.machine), t.project) : null);

  // Projects removed from Wheelchair. The one being removed right now stays until the hub answers.
  function disconnectedKeys() {
    const keys = new Set((settings?.disconnected_projects || []).map((d) => keyOf(canon(d.machine), d.path)));
    keys.delete(removing);
    return keys;
  }

  // The selected project was removed elsewhere (another tab): fall back to All projects.
  function dropDisconnected() {
    if (!selection || !disconnectedKeys().has(keyOf(canon(selection.machine), selection.path))) return;
    selection = null;
    aliasPending = false;
    tab = 'work';
    resetRemoval();
    syncUrl();
  }

  function buildCatalog(byId) {
    const entries = new Map();
    const disconnected = disconnectedKeys();
    const touch = (machine, rawPath) => {
      const path = normPath(rawPath);
      if (typeof path !== 'string' || !path) return null;
      const key = keyOf(machine, path);
      if (disconnected.has(keyOf(canon(machine), path))) return null;
      if (!entries.has(key)) entries.set(key, { key, machine, path, saved: '', active: 0, needs: 0 });
      return entries.get(key);
    };
    // Until the first /sessions answer the hub's hostname is not known, so nothing is listed.
    if (sessionsSettled) {
      // The assistant and project leads are conversations, not work in a project.
      // A multi-repo row comes only from the saved groups, so a deleted one never comes back.
      for (const t of threads) if (!t.assistant && !t.project_lead && !MR.isKey(t.project)) touch(canon(t.machine), t.project);
      for (const g of allGroups()) {
        const entry = touch(canon(g.machine), MR.key(g.id));
        if (entry) entry.group = g;
      }
      for (const dir of settings?.saved_dirs || []) {
        const entry = touch(canon(dir.machine), dir.path);
        if (entry && !entry.saved) entry.saved = dir.name || '';
      }
      for (const [machine, found] of discovery) {
        for (const item of found.found) touch(machine, item.path);
        for (const path of found.previous) touch(machine, path);
      }
    }
    // The selected project stays listed even when nothing else names it.
    if (selection) touch(selection.machine, selection.path);

    let active = 0;
    for (const [stage] of STAGES) {
      if (stage === 'done' || stage === 'merged') continue;
      for (const f of features?.[stage] || []) {
        active += 1;
        const entry = entries.get(threadKey(byId.get(f.id)));
        if (entry) entry.active += 1;
      }
    }
    for (const n of features?.needs || []) {
      const entry = entries.get(threadKey(byId.get(n.thread_id)));
      if (entry) entry.needs += 1;
    }

    const list = [...entries.values()];
    const labels = new Map();
    for (const entry of list) {
      if (MR.isKey(entry.path)) entry.group = entry.group || groupByPath(entry.path);
      entry.label = entry.group ? entry.group.name : entry.saved || folderName(entry.path);
      if (!labels.has(entry.label)) labels.set(entry.label, []);
      labels.get(entry.label).push(entry);
    }
    // Two rows with one label are told apart by machine, and by exact path on one machine.
    for (const entry of list) {
      const twins = labels.get(entry.label);
      if (entry.group) { entry.sub = `${MR.count(entry.group)} \u00b7 ${machineName(entry.machine)}`; continue; }
      const parts = [];
      if (twins.length > 1) {
        if (twins.some((other) => other.machine !== entry.machine)) parts.push(machineName(entry.machine));
        if (twins.some((other) => other !== entry && other.machine === entry.machine && !other.group)) parts.push(entry.path);
      }
      entry.sub = parts.join(' · ');
    }
    const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    list.sort((a, b) => compare(a.label.toLowerCase(), b.label.toLowerCase())
      || compare(a.machine, b.machine) || compare(a.path, b.path));
    return { list, active, needs: (features?.needs || []).length };
  }

  // ---- rendering ------------------------------------------------------------------------

  // Repaint a part only when what it shows changed, so a poll keeps focus and open menus.
  const painted = new Map();
  function paint(name, shown, build) {
    const signature = JSON.stringify(shown);
    if (painted.get(name) === signature) return;
    painted.set(name, signature);
    build();
  }

  function renderSideProjects(catalog) {
    const selected = selection ? keyOf(selection.machine, selection.path) : '';
    paint('projects', [catalog, selected, locked()], () => {
      const root = $('side-projects');
      const focused = root.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      const row = (entry, label, sub, active, needs) => {
        const key = entry ? entry.key : '';
        const button = el('button', `side-row${selected === key ? ' on' : ''}`);
        button.type = 'button';
        button.dataset.key = key;
        if (entry) { button.dataset.machine = entry.machine; button.dataset.path = entry.path; button.title = entry.group ? entry.group.name : entry.path; }
        button.disabled = locked();
        button.setAttribute('aria-pressed', String(selected === key));
        const name = el('span', 'side-name', label);
        if (sub) name.append(el('small', 'side-sub', sub));
        const count = el('span', 'side-count', String(active));
        if (needs) count.append(el('span', 'warn', ` · ${needs} ${needs === 1 ? 'needs' : 'need'} you`));
        button.append(name, count);
        button.addEventListener('click', () => choose(entry));
        return button;
      };
      root.replaceChildren(row(null, 'All projects', '', catalog.active, catalog.needs),
        ...catalog.list.map((e) => row(e, e.label, e.sub, e.active, e.needs)));
      if (focused !== null) [...root.children].find((n) => n.dataset.key === focused)?.focus();
    });
  }

  function renderPicker(catalog) {
    const selected = selection ? keyOf(selection.machine, selection.path) : '';
    const options = catalog.list.map((e) => [e.key, e.sub ? `${e.label} · ${e.sub}` : e.label]);
    const current = catalog.list.find((e) => e.key === selected);
    paint('picker', [options, selected, locked(), current && (current.sub || machineName(current.machine))], () => {
      const picker = $('project-picker');
      picker.replaceChildren(...[['', 'All projects'], ...options].map(([value, text]) => {
        const option = el('option', '', text);
        option.value = value;
        return option;
      }));
      picker.value = selected;
      picker.disabled = locked();
      $('picker-name').textContent = current ? current.label : 'All projects';
      $('picker-sub').textContent = current ? `· ${current.sub || machineName(current.machine)}` : '';
    });
  }

  function renderSideMachines() {
    paint('machines', groups, () => {
      const root = $('side-machines');
      root.replaceChildren();
      for (const group of groups) {
        const row = el('a', `side-row machine${group.reachable ? '' : ' down'}`);
        row.href = '/wheelchair/app/agents';
        row.append(el('span', `dotmark ${group.reachable ? 'green' : ''}`), el('span', 'side-name', group.machine));
        if (group.hub) row.append(el('span', 'pill', 'hub'));
        else {
          const n = (group.sessions || []).filter((s) => s.managed !== false).length;
          row.append(el('span', 'side-count', group.reachable ? `${n} ${n === 1 ? 'session' : 'sessions'}` : 'unreachable'));
        }
        root.append(row);
      }
    });
  }

  function threadHref(id, cardId) {
    const root = `/wheelchair/app/thread?id=${encodeURIComponent(id)}`;
    return cardId ? `${root}#card-${encodeURIComponent(cardId)}` : root;
  }
  const stageName = (key) => (STAGES.find((s) => s[0] === key) || [])[1] || '';

  // What each thread shows on a card: its folder name, slug, title and stage.
  function cardInfo(byId) {
    const info = new Map();
    for (const t of threads) info.set(t.id, { project: folderName(t.project), title: t.title || t.slug || '', slug: t.slug || '' });
    for (const [stage] of STAGES) {
      for (const f of features?.[stage] || []) {
        info.set(f.id, { ...info.get(f.id), project: folderName(f.project), slug: f.slug, stage });
      }
    }
    return info;
  }

  function renderWork(byId) {
    const selected = selection ? keyOf(selection.machine, selection.path) : '';
    const keep = (id) => !selected || threadKey(byId.get(id)) === selected;
    const info = cardInfo(byId);
    const waiting = new Set((features?.needs || []).map((n) => n.thread_id));
    const needs = (features?.needs || []).filter((n) => keep(n.thread_id)).map((item) => {
      const about = info.get(item.thread_id) || {};
      return {
        kind: item.kind,
        title: item.title,
        href: threadHref(item.thread_id, item.card_id),
        eyebrow: [KIND[item.kind] || item.kind, stageName(about.stage)].filter(Boolean).join(' · '),
        where: [about.project, about.slug].filter(Boolean).join(' / '),
      };
    });
    const scope = scopeKey();
    const scopeReady = Boolean(features) && (!selection || threadsLoaded);
    const stages = STAGES.map(([key, title]) => ({
      key,
      title,
      items: (features?.[key] || []).filter((f) => keep(f.id)).map((f) => ({
        id: f.id,
        href: threadHref(f.id),
        title: info.get(f.id)?.title || f.slug,
        meta: [[selected ? '' : folderName(f.project), f.slug].filter(Boolean).join(' / '), f.round ? `Round ${f.round.n}${f.round.title ? `: ${f.round.title}` : ''}` : ''].filter(Boolean).join(' · '),
        waiting: waiting.has(f.id),
        status: f.label || f.status || (waiting.has(f.id) ? 'Waiting on you' : key),
      })),
    }));
    const hasAny = stages.some((s) => s.items.length > 0);
    const expandedStages = stages.map((s) => isStageExpanded(scope, s.key));

    paint('needs', needs, () => {
      const list = $('needs-list');
      list.replaceChildren();
      for (const item of needs) {
        const row = el('li', 'need');
        row.dataset.kind = item.kind;
        const link = el('a', 'v-link');
        link.href = item.href;
        link.append(el('span', 'eyebrow warn', item.eyebrow), el('span', 'need-title', item.title));
        if (item.where) link.append(el('span', 'need-meta', item.where));
        row.append(link);
        list.append(row);
      }
      $('needs').hidden = needs.length === 0;
      $('needs-sub').textContent = needs.length === 1 ? '1 thing is waiting.' : `${needs.length} things are waiting.`;
    });

    const active = document.activeElement;
    const featuresSection = document.querySelector('.v-features');
    const scrollEl = $('stages-scroll');
    const prevBtn = $('stages-prev');
    const nextBtn = $('stages-next');
    const root = $('groups');
    let focusBefore = null;
    if (active && featuresSection?.contains(active)) {
      if (active === scrollEl) focusBefore = { type: 'scroll' };
      else if (active === prevBtn || active === nextBtn) focusBefore = { type: 'overflow', id: active.id };
      else if (root.contains(active)) {
        const stageKey = active.closest('[data-stage]')?.dataset.stage || '';
        if (active.matches('a.v-link')) focusBefore = { type: 'link', stageKey, threadId: active.dataset.threadId || '' };
        else if (active.matches('.show-all-btn')) focusBefore = { type: 'toggle', stageKey, pos: active.dataset.pos || '' };
        else if (active.matches('.stage-head h3')) focusBefore = { type: 'heading', stageKey };
      }
    }

    let stagesRebuilt = false;
    paint('stages', [scopeReady, stages, expandedStages], () => {
      stagesRebuilt = true;
      $('stages-wrap').hidden = !scopeReady || !hasAny;
      root.replaceChildren();
      if (!scopeReady || !hasAny) return;
      for (const stage of stages) {
        const { key, title, items } = stage;
        const hasItems = items.length > 0;
        const hasWaiting = items.some((item) => item.waiting);
        const group = el('section', `v-group stage-col ${hasItems ? 'has-items' : 'empty'}${hasWaiting ? ' has-waiting' : ''}`);
        group.dataset.stage = key;

        const stop = el('div', 'stage-stop');
        const node = el('div', 'stage-node');
        node.append(el('span', 'stage-dot'));
        const head = el('div', 'stage-head');
        const heading = el('h3', '', title);
        heading.tabIndex = -1;
        head.append(heading, el('span', 'stage-count', String(items.length)));
        stop.append(node, head);
        group.append(stop);

        if (hasItems) {
          const limit = previewLimit(key);
          const canToggle = items.length > limit;
          const expanded = canToggle && isStageExpanded(scope, key);
          const listId = `stage-list-${key}`;
          const makeToggle = (pos) => {
            const btn = el('button', `show-all-btn${expanded ? ' open' : ''}`, expanded ? 'Show fewer' : `Show all ${items.length}`);
            btn.type = 'button';
            btn.dataset.pos = pos;
            btn.setAttribute('aria-expanded', String(expanded));
            btn.setAttribute('aria-controls', listId);
            btn.setAttribute('aria-label', expanded ? `Show fewer in ${title}` : `Show all ${items.length} in ${title}`);
            btn.addEventListener('click', () => {
              const nextOpen = !expanded;
              setStageExpanded(scope, key, nextOpen);
              refreshView();
              const target = nextOpen
                ? root.querySelector(`[data-stage="${key}"] .show-all-btn[data-pos="top"]`)
                : root.querySelector(`[data-stage="${key}"] .show-all-btn`);
              if (target) {
                target.focus();
                if (!nextOpen) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              }
            });
            return btn;
          };

          if (expanded) group.append(makeToggle('top'));
          const list = el('ul', 'v-list');
          list.id = listId;
          for (const item of expanded ? items : items.slice(0, limit)) {
            const row = el('li', `v-card feature${item.waiting ? ' waiting' : ''}`);
            const link = el('a', 'v-link');
            link.href = item.href;
            link.dataset.threadId = item.id;
            link.append(el('span', 'feature-title', item.title),
              el('span', 'feature-state' + (item.waiting ? ' warn' : ''), item.status),
              el('span', 'feature-meta', item.meta));
            row.append(link);
            list.append(row);
          }
          group.append(list);
          if (canToggle) group.append(makeToggle(expanded ? 'bottom' : 'preview'));
        }
        root.append(group);
      }
    });
    $('empty').hidden = !scopeReady || hasAny;
    updateOverflowControls();

    if (stagesRebuilt && focusBefore) {
      if ($('stages-wrap').hidden) {
        $('features-heading')?.focus();
      } else if (focusBefore.type === 'link') {
        const found = root.querySelector(`[data-stage="${focusBefore.stageKey}"] a.v-link[data-thread-id="${CSS.escape(focusBefore.threadId)}"]`);
        if (found) found.focus();
        else (root.querySelector(`[data-stage="${focusBefore.stageKey}"] .stage-head h3`) || $('features-heading'))?.focus();
      } else if (focusBefore.type === 'toggle') {
        const found = root.querySelector(`[data-stage="${focusBefore.stageKey}"] .show-all-btn[data-pos="${focusBefore.pos}"]`)
          || root.querySelector(`[data-stage="${focusBefore.stageKey}"] .show-all-btn`);
        if (found) found.focus();
        else (root.querySelector(`[data-stage="${focusBefore.stageKey}"] .stage-head h3`) || $('features-heading'))?.focus();
      } else if (focusBefore.type === 'heading') {
        (root.querySelector(`[data-stage="${focusBefore.stageKey}"] .stage-head h3`) || $('features-heading'))?.focus();
      } else if (focusBefore.type === 'scroll') {
        scrollEl.focus();
      }
    }
  }

  function renderHead(catalog) {
    $('project-head').hidden = !selection;
    $('all-projects-title').hidden = Boolean(selection);
    $('proj-top').classList.toggle('has-project', Boolean(selection));
    $('moved-notice').hidden = !movedNotice;
    const work = $('panel-work');
    const settingsPanel = $('panel-settings');
    $('panel-board').hidden = !selection || tab !== 'board';
    if (selection && tab === 'board') window.WCProjectBoard.mount($('panel-board'), { machine: selection.machine, project: selection.path });
    else window.WCProjectBoard.unmount();
    work.hidden = Boolean(selection) && tab !== 'work';
    settingsPanel.hidden = !selection || tab !== 'settings';
    if (selection) {
      work.setAttribute('role', 'tabpanel');
      work.setAttribute('aria-labelledby', 'tab-work');
    } else {
      work.removeAttribute('role');
      work.removeAttribute('aria-labelledby');
      return;
    }
    const entry = catalog.list.find((e) => e.key === keyOf(selection.machine, selection.path));
    $('project-name').textContent = entry.label;
    const group = selectedGroup();
    $('project-path').textContent = MR.isKey(selection.path)
      ? (group ? `${group.repos.length} repositories` : 'Multi-repo project') : selection.path;
    $('project-machine').textContent = machineName(selection.machine);
    for (const button of document.querySelectorAll('.proj-tabs [role="tab"]')) {
      button.setAttribute('aria-selected', String(button.dataset.tab === tab));
      button.disabled = Boolean(removing);
    }
  }

  // ---- a multi-repo project's repos -----------------------------------------------------

  function renderGroup() {
    const group = selectedGroup();
    $('group-repos').hidden = !group;
    if (!group) return;
    $('group-on').textContent = `All on ${machineName(canon(group.machine))}`;
    paint('group', group, () => $('group-list').replaceChildren(...group.repos.map((repo) => {
      const item = el('li', 'box mr-card');
      const top = el('div', 'mr-card-top');
      top.append(el('strong', '', repo.alias));
      if (repo.alias === group.primary) top.append(el('span', 'badge good', 'Primary'));
      const path = el('span', 'mr-path', MR.shortHome(repo.path));
      path.title = repo.path;
      item.append(top, path);
      return item;
    })));
    $('group-edit').disabled = deletion.busy;
    $('group-delete').disabled = deletion.busy || deletion.open;
    $('group-confirm').hidden = !deletion.open;
    $('group-confirm-title').textContent = `Delete the group \u201c${group.name}\u201d?`;
    $('group-cancel').disabled = deletion.busy;
    $('group-go').disabled = deletion.busy;
    $('group-go').textContent = deletion.busy ? 'Deleting\u2026' : 'Delete group';
    $('group-error').hidden = !deletion.error;
    $('group-error').textContent = deletion.error;
  }

  // A saved group shows at once; the reread confirms it, and older polls are dropped.
  function keepGroup(project) {
    if (settings) {
      const rest = allGroups().filter((g) => g.id !== project.id);
      settings = { ...settings, multi_repo_projects: [...rest, project] };
    }
    removeGen += 1;
    lastSettingsRev = null;
    choose({ machine: canon(project.machine), path: MR.key(project.id) });
    refreshView();
    loadSettings();
  }

  async function deleteGroup() {
    const group = selectedGroup();
    if (!group || deletion.busy) return;
    deletion = { open: true, error: '', busy: true };
    refreshView();
    try {
      const response = await fetch(`${API}/multi-repo-projects/${encodeURIComponent(group.id)}`, { method: 'DELETE' })
        .catch(() => { throw new Error('Could not reach the hub.'); });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || body.error || `http ${response.status}`);
      if (settings) settings = { ...settings, multi_repo_projects: allGroups().filter((g) => g.id !== group.id) };
      removeGen += 1;
      if (selection?.path === MR.key(group.id)) { selection = null; tab = 'work'; resetRemoval(); syncUrl(); }
      else deletion = { open: false, error: '', busy: false };
    } catch (e) {
      deletion = { open: true, error: e.message, busy: false };
    }
    lastSettingsRev = null;
    refreshView();
    loadSettings();
    loadThreads();
  }

  // A selected group deleted elsewhere (another tab) falls back to All projects.
  function dropDeletedGroup() {
    if (!settings || !selection || !MR.isKey(selection.path) || selectedGroup()) return;
    selection = null;
    aliasPending = false;
    tab = 'work';
    resetRemoval();
    syncUrl();
  }

  // ---- verification default -------------------------------------------------------------

  const saves = new Map(); // path -> { queue, ticket, pending, text, bad }
  let inFlightProjectWrites = 0;
  let writeGen = 0;
  const saveOf = (path) => {
    if (!saves.has(path)) saves.set(path, { queue: Promise.resolve(), ticket: 0, pending: null, text: '', bad: false });
    return saves.get(path);
  };
  const savedLevel = (path) => (Object.hasOwn(verification, path) ? verification[path] : 'full');

  function renderVerification(catalog) {
    if (!selection) return;
    const { path, machine } = selection;
    const save = saveOf(path);
    const level = save.pending || (settings ? savedLevel(path) : '');
    for (const button of $('verify-levels').children) {
      button.disabled = !settings;
      button.setAttribute('aria-checked', String(button.dataset.value === level));
    }
    const status = $('verify-status');
    status.className = `note${save.bad ? ' bad' : ''}`;
    if (status.textContent !== save.text) status.textContent = save.text;
    const others = [...new Set(catalog.list.filter((e) => e.path === path && e.machine !== machine).map((e) => machineName(e.machine)))];
    $('verify-shared').hidden = others.length === 0;
    $('verify-shared').textContent = others.length ? `Shared with ${others.join(', ')} (same path).` : '';
  }

  function saveVerification(path, level) {
    const save = saveOf(path);
    const ticket = ++save.ticket;
    save.pending = level;
    save.text = '';
    save.bad = false;
    refreshView();
    save.queue = save.queue.then(async () => {
      // A later click replaces this one.
      if (ticket !== save.ticket) return;
      let failure = '';
      if (savedLevel(path) !== level) {
        inFlightProjectWrites += 1;
        writeGen += 1;
        try {
          const response = await fetch(`${API}/settings/project-verification`, {
            method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: path, verification: level }),
          }).catch(() => { throw new Error('Could not reach the hub.'); });
          const body = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(body.detail || body.error || body.message || `http ${response.status}`);
          const next = { ...verification };
          if (level === 'full') delete next[path];
          else Object.defineProperty(next, path, { value: level, writable: true, enumerable: true, configurable: true });
          verification = next;
          if (ticket === save.ticket) save.text = 'Saved';
        } catch (e) {
          failure = e.message;
          // The hub may have committed before the answer was lost: reread on the next poll.
          lastSettingsRev = null;
        } finally {
          writeGen += 1;
          inFlightProjectWrites -= 1;
        }
      }
      if (ticket === save.ticket) {
        save.pending = null;
        if (failure) { save.text = failure; save.bad = true; }
      }
      refreshView();
    });
  }

  // ---- PR checks wait -------------------------------------------------------------------

  const prCiWaitSaves = new Map();
  const prCiWaitSaveOf = (path) => {
    if (!prCiWaitSaves.has(path)) prCiWaitSaves.set(path, { queue: Promise.resolve(), ticket: 0, pending: null, text: '', bad: false });
    return prCiWaitSaves.get(path);
  };
  const savedPrCiWait = (path) => (Object.hasOwn(prCiWait, path) ? prCiWait[path] : 'auto');

  function renderPrCiWait(catalog) {
    if (!selection) return;
    const { path, machine } = selection;
    const save = prCiWaitSaveOf(path);
    const mode = save.pending || (settings ? savedPrCiWait(path) : '');
    for (const button of $('pr-ci-wait-modes').children) {
      button.disabled = !settings;
      button.setAttribute('aria-checked', String(button.dataset.value === mode));
    }
    const status = $('pr-ci-wait-status');
    status.className = `note${save.bad ? ' bad' : ''}`;
    status.textContent = save.text;
    const others = [...new Set(catalog.list.filter((e) => e.path === path && e.machine !== machine).map((e) => machineName(e.machine)))];
    $('pr-ci-wait-shared').hidden = others.length === 0;
    $('pr-ci-wait-shared').textContent = others.length ? `Shared with ${others.join(', ')} (same path).` : '';
    const group = selectedGroup();
    const aliases = group ? group.repos.filter((repo) => Object.hasOwn(ciSeen, normPath(repo.path)) && ciSeen[normPath(repo.path)] === true).map((repo) => repo.alias) : [];
    const seen = group ? (aliases.length ? `CI checks were seen on: ${aliases.join(', ')}.` : '')
      : (Object.hasOwn(ciSeen, path) && ciSeen[path] === true ? 'CI checks were seen on this repo.' : '');
    $('pr-ci-wait-seen').hidden = !seen;
    $('pr-ci-wait-seen').textContent = seen;
  }

  function savePrCiWait(path, mode) {
    const save = prCiWaitSaveOf(path);
    const ticket = ++save.ticket;
    save.pending = mode;
    save.text = '';
    save.bad = false;
    refreshView();
    save.queue = save.queue.then(async () => {
      // A later click replaces this one.
      if (ticket !== save.ticket) return;
      let failure = '';
      if (savedPrCiWait(path) !== mode) {
        inFlightProjectWrites += 1;
        writeGen += 1;
        try {
          const response = await fetch(`${API}/settings/project-pr-ci-wait`, {
            method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: path, mode }),
          }).catch(() => { throw new Error('Could not reach the hub.'); });
          const body = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(body.detail || body.error || body.message || `http ${response.status}`);
          const next = { ...prCiWait };
          if (mode === 'auto') delete next[path];
          else Object.defineProperty(next, path, { value: mode, writable: true, enumerable: true, configurable: true });
          prCiWait = next;
          if (ticket === save.ticket) save.text = 'Saved';
        } catch (e) {
          failure = e.message;
          // The hub may have committed before the answer was lost: reread on the next poll.
          lastSettingsRev = null;
        } finally {
          writeGen += 1;
          inFlightProjectWrites -= 1;
        }
      }
      if (ticket === save.ticket) {
        save.pending = null;
        if (failure) { save.text = failure; save.bad = true; }
      }
      refreshView();
    });
  }


  // ---- repo law file --------------------------------------------------------------------

  const repoLawSaves = new Map();
  function repoLawSaveOf(path) {
    if (!repoLawSaves.has(path)) repoLawSaves.set(path, { queue: Promise.resolve(), ticket: 0, pending: null, text: '', bad: false });
    return repoLawSaves.get(path);
  }

  function saveRepoLaw(key, value, submittedDraftId) {
    const save = repoLawSaveOf(key);
    const ticket = ++save.ticket;
    save.pending = value;
    save.text = '';
    save.bad = false;
    renderRepoLaw(buildCatalog(threadIndex()));
    save.queue = save.queue.then(async () => {
      if (ticket !== save.ticket) return;
      inFlightProjectWrites += 1;
      writeGen += 1;
      try {
        const response = await fetch(`${API}/settings/project-repo-law`, {
          method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: key, path: value }),
        }).catch(() => { throw new Error('Could not reach the hub.'); });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.detail || body.error || body.message || `http ${response.status}`);
        if (body.project_repo_law) repoLaw = body.project_repo_law;
        else {
          const next = { ...repoLaw };
          if (value === null || value === '') delete next[key];
          else Object.defineProperty(next, key, { value, writable: true, enumerable: true, configurable: true });
          repoLaw = next;
        }
        if (ticket === save.ticket) {
          save.text = 'Saved';
          if ((repoLawDrafts.get(key)?.id ?? null) === submittedDraftId) repoLawDrafts.delete(key);
        }
      } catch (e) {
        lastSettingsRev = null;
        if (ticket === save.ticket) { save.text = e.message; save.bad = true; }
      } finally {
        writeGen += 1;
        inFlightProjectWrites -= 1;
        if (ticket === save.ticket) save.pending = null;
      }
      refreshView();
    });
  }

  function renderRepoLaw(catalog) {
    if (!selection) return;
    const group = selectedGroup();
    const repos = group ? group.repos : [{ path: selection.path }];
    const box = $('repo-law-box');
    const signature = JSON.stringify(repos.map((r) => [normPath(r.path), r.alias, group?.primary]));
    if (box.dataset.signature !== signature) {
      box.replaceChildren();
      box.dataset.signature = signature;
      for (const repo of repos) {
        const key = normPath(repo.path);
        const row = el('div', 'proj-verify-row repo-law-row');
        if (group) {
          const title = el('div', 'proj-verify-title');
          title.append(el('strong', '', repo.alias + (repo.alias === group.primary ? ' (primary)' : '')), el('span', 'proj-hint', key));
          row.append(title);
        }
        const input = el('input', 'repo-law-input');
        input.type = 'text';
        input.placeholder = 'Default: CONTRIBUTING.md';
        input.setAttribute('aria-label', group ? `Repo law file path for ${repo.alias}` : 'Repo law file path');
        const save = el('button', '', 'Save');
        const reset = el('button', '', 'Reset');
        save.type = reset.type = 'button';
        const status = el('span', 'note');
        status.setAttribute('role', 'status');
        input.addEventListener('input', () => {
          repoLawDrafts.set(key, { value: input.value, id: ++repoLawDraftSeq });
          reset.disabled = !settings || (!repoLaw[key] && !input.value);
        });
        const submit = (value) => saveRepoLaw(key, value, repoLawDrafts.get(key)?.id ?? null);
        save.addEventListener('click', () => submit(input.value.trim()));
        reset.addEventListener('click', () => submit(null));
        input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); submit(input.value.trim()); } });
        row.append(input, save, reset, status);
        box.append(row);
      }
    }
    [...box.children].forEach((row, index) => {
      const key = normPath(repos[index].path);
      const input = row.querySelector('input');
      const value = repoLawDrafts.get(key)?.value ?? repoLaw[key] ?? '';
      if (input.value !== value) input.value = value;
      input.disabled = !settings;
      const [save, reset] = row.querySelectorAll('button');
      save.disabled = !settings;
      reset.disabled = !settings || (!repoLaw[key] && !value);
      const status = row.querySelector('[role="status"]');
      const state = repoLawSaveOf(key);
      status.className = `note${state.bad ? ' bad' : ''}`;
      status.textContent = state.text;
    });
    renderShared($('repo-law-shared'), catalog, group);
  }

  // Who else reads a setting that is kept by repository path.
  function renderShared(node, catalog, group) {
    const others = [...new Set(catalog.list.filter((e) => e.path === selection.path && e.machine !== selection.machine).map((e) => machineName(e.machine)))];
    const hint = group ? "Each repository's setting is shared with its standalone project settings." : (others.length ? `Shared with ${others.join(', ')} (same path).` : '');
    node.hidden = !hint;
    node.textContent = hint;
  }

  // ---- starting branch ------------------------------------------------------------------

  const baseBranchSaves = new Map();
  function baseBranchSaveOf(path) {
    // pending is undefined when nothing is being saved: null is a save that clears.
    if (!baseBranchSaves.has(path)) baseBranchSaves.set(path, { queue: Promise.resolve(), ticket: 0, pending: undefined, text: '', bad: false });
    return baseBranchSaves.get(path);
  }
  const savedBaseBranch = (path) => (Object.hasOwn(baseBranch, path) ? baseBranch[path] : null);
  let baseBranchRows = [];   // one { key, picker, status } per repository shown
  let baseBranchShown = '';

  function saveBaseBranch(key, branch) {
    const save = baseBranchSaveOf(key);
    const ticket = ++save.ticket;
    save.pending = branch;
    save.text = '';
    save.bad = false;
    renderBaseBranch(buildCatalog(threadIndex()));
    save.queue = save.queue.then(async () => {
      if (ticket !== save.ticket) return;
      inFlightProjectWrites += 1;
      writeGen += 1;
      try {
        const response = await fetch(`${API}/settings/project-base-branch`, {
          method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: key, branch }),
        }).catch(() => { throw new Error('Could not reach the hub.'); });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.detail || body.error || body.message || `http ${response.status}`);
        baseBranch = body.project_base_branch;
        if (ticket === save.ticket) save.text = 'Saved';
      } catch (e) {
        lastSettingsRev = null;
        if (ticket === save.ticket) { save.text = e.message; save.bad = true; }
      } finally {
        writeGen += 1;
        inFlightProjectWrites -= 1;
        if (ticket === save.ticket) save.pending = undefined;
      }
      refreshView();
    });
  }

  function baseBranchRow(repo, index, group) {
    const key = normPath(repo.path);
    const row = el('div', 'proj-verify-row base-branch-row');
    let labelledby = 'base-branch-heading';
    if (group) {
      const title = el('div', 'proj-verify-title');
      const alias = el('strong', '', repo.alias + (repo.alias === group.primary ? ' (primary)' : ''));
      alias.id = `base-branch-repo-${index}`;
      labelledby += ` ${alias.id}`;
      title.append(alias, el('span', 'proj-hint', key));
      row.append(title);
    }
    const fallback = el('p', 'proj-hint base-branch-default');
    fallback.hidden = true;
    const picker = window.BranchPicker.create(row, {
      labelledby,
      value: savedBaseBranch(key),
      useSetting: false,
      onChange: (branch) => saveBaseBranch(key, branch),
      onLoad: (data) => {
        fallback.hidden = !data;
        fallback.textContent = data ? `Repository default: ${data.default}` : '';
      },
    });
    const status = el('span', 'note');
    status.setAttribute('role', 'status');
    row.append(fallback, status);
    $('base-branch-box').append(row);
    picker.load(selection.machine, key);
    return { key, picker, status };
  }

  // The pickers live only while the Settings tab is open, so each visit reads the branches again.
  function renderBaseBranch(catalog) {
    const group = selectedGroup();
    // Which repositories a group has is not known before the settings are.
    const open = Boolean(selection) && tab === 'settings' && (!MR.isKey(selection.path) || Boolean(group));
    const repos = !open ? [] : group ? group.repos : [{ path: selection.path }];
    const shown = open ? JSON.stringify([selection.machine, group?.primary, repos.map((r) => [normPath(r.path), r.alias])]) : '';
    if (shown !== baseBranchShown) {
      baseBranchShown = shown;
      for (const { picker } of baseBranchRows) picker.destroy();
      $('base-branch-box').replaceChildren();
      baseBranchRows = repos.map((repo, index) => baseBranchRow(repo, index, group));
    }
    if (!open) return;
    for (const { key, picker, status } of baseBranchRows) {
      const save = baseBranchSaveOf(key);
      const value = save.pending === undefined ? savedBaseBranch(key) : save.pending;
      // Only on a change: setValue repaints an open list, under the user's pointer.
      if (picker.value !== value) picker.setValue(value);
      status.className = `note${save.bad ? ' bad' : ''}`;
      status.textContent = save.text;
    }
    renderShared($('base-branch-shared'), catalog, group);
  }

  // ---- remove project -------------------------------------------------------------------

  // What removing the selected project would stop and archive, as the hub counts it.
  function removalImpact() {
    const key = keyOf(canon(selection.machine), selection.path);
    const mine = threads.filter((t) => !t.assistant && threadKey(t) === key);
    const active = mine.filter((t) => !t.project_lead && !t.archived);
    const live = [...active, ...mine.filter((t) => t.project_lead)]
      .reduce((n, t) => n + (t.sessions || []).filter((s) => s.live === true).length, 0);
    return { activeThreadIds: active.map((t) => t.id).sort(), liveSessions: live };
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function renderRemove(catalog) {
    $('remove-section').hidden = Boolean(selection) && MR.isKey(selection.path);
    if (!selection || MR.isKey(selection.path)) return;
    const ready = threadsLoaded && Boolean(settings) && sessionsSettled && !aliasPending;
    $('remove-idle').hidden = removal.open;
    $('remove-confirm').hidden = !removal.open;
    $('remove-open').disabled = !ready || locked();
    $('remove-error').hidden = !removal.error;
    if ($('remove-error').textContent !== removal.error) $('remove-error').textContent = removal.error;
    $('remove-cancel').disabled = Boolean(removing);
    $('remove-go').disabled = !ready || locked();
    $('remove-go').textContent = removing ? 'Removing…' : 'Remove project';
    // While the request is in flight the copy stays as it was confirmed.
    if (!removal.open || removing) return;
    const entry = catalog.list.find((e) => e.key === keyOf(selection.machine, selection.path));
    const { activeThreadIds, liveSessions } = removalImpact();
    const count = activeThreadIds.length;
    const items = [];
    if (count) {
      if (liveSessions) items.push(`Stop ${plural(liveSessions, 'running agent')}.`);
      items.push(`Stop and archive ${plural(count, 'active thread')}.`);
      items.push('Archiving saves any uncommitted thread work to its branch and removes Wheelchair\'s thread worktrees.');
    } else if (liveSessions) {
      items.push(`Stop the project lead (${plural(liveSessions, 'running agent')}).`);
    }
    items.push('Remove the project from Projects.');
    $('remove-title').textContent = `Remove ${entry.label} from Wheelchair?`;
    $('remove-summary').textContent = `This project has ${count ? plural(count, 'active thread') : 'no active threads'}. Removing it will:`;
    paint('remove-impact', items, () => $('remove-impact').replaceChildren(...items.map((text) => el('li', '', text))));
    removal.expected = { expected_active_thread_ids: activeThreadIds, expected_live_sessions: liveSessions };
  }

  // The hub removed it: forget it here at once, then let the polls confirm.
  function forgetProject(res) {
    const machine = canon(res.machine);
    const path = normPath(res.path);
    const same = (m, p) => canon(m) === machine && normPath(p) === path;
    const gone = settings.disconnected_projects || [];
    settings = {
      ...settings,
      disconnected_projects: gone.some((d) => same(d.machine, d.path)) ? gone : [...gone, { machine: res.machine, path: res.path }],
      saved_dirs: (settings.saved_dirs || []).filter((d) => !same(d.machine, d.path)),
    };
    for (const [name, found] of discovery) {
      if (canon(name) !== machine) continue;
      found.found = found.found.filter((item) => normPath(item.path) !== path);
      found.previous = found.previous.filter((p) => normPath(p) !== path);
    }
  }

  async function removeProject() {
    if (!selection || locked() || !removal.open) return;
    const target = { machine: selection.machine, path: selection.path };
    const sent = { ...target, ...removal.expected };
    removing = keyOf(canon(target.machine), target.path);
    removal.error = '';
    writeGen += 1;
    removeGen += 1;
    refreshView();
    let result = null;
    let failure = '';
    try {
      const response = await fetch(`${API}/projects/remove`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent),
      }).catch(() => { throw new Error('Could not reach the hub.'); });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        const summary = body.error || body.detail || body.message || `http ${response.status}`;
        const blocked = (Array.isArray(body.failed) ? body.failed : [])
          .map((f) => `${f.title || f.id}: ${f.reason}`).join('; ');
        throw new Error(blocked ? `${summary} ${blocked}` : summary);
      }
      result = { machine: body.machine || target.machine, path: body.path || target.path };
    } catch (e) {
      failure = e.message;
    }
    writeGen += 1;
    removeGen += 1;
    removing = '';
    if (result) {
      forgetProject(result);
      selection = null;
      tab = 'work';
      resetRemoval();
      syncUrl();
      loadSettings();
    } else {
      removal.error = failure;
      // The hub may have committed before the answer was lost: reread on the next poll.
      lastSettingsRev = null;
    }
    refreshView();
    loadThreads();
    loadFeatures();
  }

  // ---- project tools --------------------------------------------------------------------

  // One mount per selected project, made when its Settings tab is first shown and kept (hidden)
  // while its Work tab is open, so drafts and saves survive.
  function syncTools() {
    // A group's tools are its primary repo's: changing the primary mounts again.
    const group = selectedGroup();
    const primary = group ? MR.primaryOf(group) : null;
    const key = selection ? keyOf(selection.machine, selection.path) + (primary ? JSON.stringify(primary) : '') : '';
    if (mounted && mounted.key !== key) {
      const old = mounted;
      mounted = null;
      busy = false;
      old.handle?.destroy?.();
      old.host.remove();
    }
    if (mounted || !selection || tab !== 'settings' || aliasPending || !window.ProjectTools) return;
    // Which repo a group's tools live in is not known before the settings are.
    if (MR.isKey(selection.path) && !group) return;
    const host = el('div');
    const mount = { key, host, handle: null };
    mounted = mount;
    $('project-tools').append(host);
    mount.handle = window.ProjectTools.render(host, {
      machine: selection.machine,
      path: selection.path,
      ...(group ? { group } : {}),
      onBusyChange: (value) => {
        if (mounted !== mount || busy === Boolean(value)) return;
        busy = Boolean(value);
        refreshView();
      },
    });
  }

  // The New thread screen's setup card, on the selected project's machine.
  function renderNewProjectLink() {
    $('new-project-link').href = '/wheelchair/app/new?' + new URLSearchParams(
      selection ? { setup: 'new', machine: selection.machine } : { setup: 'new' });
  }

  function refreshView() {
    // Thread history can name disconnected projects. Apply the saved exclusions
    // before showing the catalog or a project named in the URL.
    if (!settings || aliasPending) return;
    dropDisconnected();
    dropDeletedGroup();
    renderNewProjectLink();
    syncTools();
    const byId = threadIndex();
    const catalog = buildCatalog(byId);
    renderSideProjects(catalog);
    renderPicker(catalog);
    renderSideMachines();
    renderHead(catalog);
    renderGroup();
    renderWork(byId);
    renderVerification(catalog);
    renderPrCiWait(catalog);
    renderBaseBranch(catalog);
    renderRepoLaw(catalog);
    renderRemove(catalog);
  }

  // ---- loading --------------------------------------------------------------------------

  async function json(path) {
    const response = await fetch(`${API}${path}`);
    if (!response.ok) throw new Error(`${path.slice(1)} ${response.status}`);
    return response.json();
  }

  // Each endpoint orders its own answers, so a fast one never drops a slower one.
  const issued = { features: 0, threads: 0, sessions: 0 };
  const accepted = { features: 0, threads: 0, sessions: 0 };
  async function ordered(name, path, apply, fail) {
    const seq = ++issued[name];
    let body;
    try {
      body = await json(path);
    } catch (failure) {
      if (seq > accepted[name]) fail?.(failure);
      return;
    }
    if (seq <= accepted[name]) return;
    accepted[name] = seq;
    apply(body);
  }

  function loadFeatures() {
    return ordered('features', '/features', (body) => {
      features = body;
      $('error').hidden = true;
      refreshView();
    }, (failure) => {
      $('error').textContent = `Could not load features: ${failure.message}`;
      $('error').hidden = false;
    });
  }

  // A thread stored under 'hub' names the hub's hostname in machine_key.
  function learnAliases() {
    for (const t of threads) if (t.machine === 'hub' && t.machine_key) hubAliases.add(t.machine_key);
  }

  function loadThreads() {
    return ordered('threads', '/threads?view=list', (body) => {
      threads = body.threads || [];
      threadsLoaded = true;
      learnAliases();
      refreshView();
    });
  }

  // A selection made before the hub's hostname was known moves to 'hub' once /sessions has
  // answered; a Project tools save in flight puts that off to a later poll.
  function settleAlias() {
    if (sessionsOk && !locked() && selection && canon(selection.machine) !== selection.machine) {
      selection = { machine: canon(selection.machine), path: selection.path };
      syncUrl();
    }
    aliasPending = false;
  }

  function loadSessions() {
    return ordered('sessions', '/sessions', (body) => {
      if (!Array.isArray(body)) return;
      groups = body;
      sessionsSettled = true;
      sessionsOk = true;
      const hubs = groups.filter((g) => g.hub === true);
      hubName = hubs[0]?.machine || '';
      hubAliases = new Set(hubs.map((g) => g.machine));
      learnAliases();
      settleAlias();
      syncReachable();
      refreshView();
    }, () => {
      // Keep the last machine list and discovery; only stop waiting for it.
      sessionsSettled = true;
      // Keep an unresolved direct link pending until the hub's hostname is known.
      refreshView();
    });
  }

  const parseRev = (token) => {
    const found = /^([^:]+):(\d+)$/.exec(token || '');
    return found ? { boot: found[1], seq: Number(found[2]) } : null;
  };
  const isOlderRev = (incoming, current) => {
    const a = parseRev(incoming), b = parseRev(current);
    return Boolean(a && b && a.boot === b.boot && a.seq < b.seq);
  };

  async function loadSettings() {
    const pollStartGen = writeGen;
    const pollStartRemove = removeGen;
    let next;
    try { next = await json('/settings/projects'); } catch { return; }
    // A snapshot read around a removal could bring the removed project back.
    if (removeGen !== pollStartRemove) return;
    if (isOlderRev(next.settings_revision, settings?.settings_revision)) return;
    const previous = settings;
    settings = next;
    // A poll that overlaps a write leaves the revision unacknowledged, so the next one rereads.
    if (inFlightProjectWrites === 0 && writeGen === pollStartGen) {
      verification = next.project_verification || {};
      prCiWait = next.project_pr_ci_wait || {};
      repoLaw = next.project_repo_law || {};
      baseBranch = next.project_base_branch || {};
      if (next.settings_revision) lastSettingsRev = next.settings_revision;
    }
    ciSeen = next.project_ci_seen || {};
    if (previous && previous.default_project_folder !== next.default_project_folder) reachable.forEach(discover);
    refreshView();
  }

  async function checkSettings() {
    let rev;
    try { rev = await json('/settings/revision'); } catch { return; }
    if (!settings || rev.settings !== lastSettingsRev) await loadSettings();
  }

  // ---- discovery ------------------------------------------------------------------------

  const discoveryOf = (machine) => {
    if (!discovery.has(machine)) discovery.set(machine, { seq: 0, found: [], previous: [], due: 0 });
    return discovery.get(machine);
  };

  async function discover(machine) {
    const entry = discoveryOf(machine);
    const seq = ++entry.seq;
    entry.due = Date.now() + DISCOVERY_EVERY;
    let body;
    try {
      body = await json(`/new-thread?machine=${encodeURIComponent(machine)}`);
    } catch {
      if (seq === entry.seq) entry.due = Date.now() + DISCOVERY_RETRY;
      return;
    }
    if (seq !== entry.seq) return;
    entry.found = Array.isArray(body.found) ? body.found : [];
    entry.previous = Array.isArray(body.previous) ? body.previous : [];
    if (body.found_error) entry.due = Date.now() + DISCOVERY_RETRY;
    refreshView();
  }

  function syncReachable() {
    const names = groups.length ? groups.filter((g) => g.reachable === true).map((g) => canon(g.machine)) : ['hub'];
    const next = [...new Set(names)].sort();
    for (const [machine, entry] of discovery) {
      if (next.includes(machine)) continue;
      entry.seq += 1;
      entry.found = [];
      entry.previous = [];
    }
    const nextKey = JSON.stringify(next);
    const changed = nextKey !== reachableKey;
    reachable = next;
    reachableKey = nextKey;
    if (changed) reachable.forEach(discover);
  }

  function tick() {
    if (selection && tab === 'board') window.WCProjectBoard.refresh();
    loadFeatures();
    loadThreads();
    loadSessions();
    checkSettings();
    for (const machine of reachable) if (Date.now() >= discoveryOf(machine).due) discover(machine);
  }

  // ---- start ----------------------------------------------------------------------------

  $('project-picker').addEventListener('change', (event) => {
    const picker = event.target;
    if (locked()) { picker.value = selection ? keyOf(selection.machine, selection.path) : ''; return; }
    if (!picker.value) { choose(null); return; }
    const [machine, path] = JSON.parse(picker.value);
    choose({ machine, path });
  });
  for (const button of document.querySelectorAll('.proj-tabs [role="tab"]')) {
    button.addEventListener('click', () => {
      if (!selection || removing) return;
      if (tab !== button.dataset.tab) resetRemoval();
      tab = button.dataset.tab;
      syncUrl();
      refreshView();
    });
  }
  for (const button of $('verify-levels').children) {
    button.addEventListener('click', () => { if (selection) saveVerification(selection.path, button.dataset.value); });
  }
  for (const button of $('pr-ci-wait-modes').children) {
    button.addEventListener('click', () => { if (selection) savePrCiWait(selection.path, button.dataset.value); });
  }
  $('remove-open').addEventListener('click', () => {
    removal = { open: true, error: '' };
    refreshView();
    $('remove-cancel').focus();
  });
  $('remove-cancel').addEventListener('click', () => {
    resetRemoval();
    refreshView();
    $('remove-open').focus();
  });
  $('remove-go').addEventListener('click', removeProject);
  $('new-multi').addEventListener('click', () => {
    if (locked()) return;
    window.MultiRepoSheet.open({ machine: selection ? selection.machine : 'hub', onSaved: keepGroup });
  });
  $('group-edit').addEventListener('click', () => {
    const group = selectedGroup();
    if (group && !locked()) window.MultiRepoSheet.open({ project: group, onSaved: keepGroup });
  });
  $('group-delete').addEventListener('click', () => {
    deletion = { open: true, error: '', busy: false };
    refreshView();
    $('group-cancel').focus();
  });
  $('group-cancel').addEventListener('click', () => {
    deletion = { open: false, error: '', busy: false };
    refreshView();
    $('group-delete').focus();
  });
  $('group-go').addEventListener('click', deleteGroup);
  function updateOverflowControls() {
    const wrap = $('stages-wrap');
    const scrollEl = $('stages-scroll');
    const bar = $('stages-overflow');
    const prevBtn = $('stages-prev');
    const nextBtn = $('stages-next');
    const fadeLeft = $('stages-fade-left');
    const fadeRight = $('stages-fade-right');
    const active = document.activeElement;
    const wide = window.matchMedia('(min-width: 900px)').matches;
    const visible = !wrap.hidden && wide;
    const maxScroll = visible ? Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth) : 0;
    const hasOverflow = visible && maxScroll > 1;
    bar.hidden = !hasOverflow;
    const atStart = !hasOverflow || scrollEl.scrollLeft <= 1;
    const atEnd = !hasOverflow || scrollEl.scrollLeft >= maxScroll - 1;
    prevBtn.disabled = atStart;
    nextBtn.disabled = atEnd;
    fadeLeft.hidden = atStart;
    fadeRight.hidden = atEnd;
    if (active === prevBtn || active === nextBtn) {
      if (wrap.hidden) $('features-heading')?.focus();
      else if (active.disabled || bar.hidden) {
        const other = active === prevBtn ? nextBtn : prevBtn;
        if (!bar.hidden && !other.disabled) other.focus();
        else scrollEl.focus();
      }
    }
  }

  function scrollStagesBy(direction) {
    const scrollEl = $('stages-scroll');
    const step = Math.max(220, Math.round(scrollEl.clientWidth * 0.65));
    scrollEl.scrollLeft += direction * step;
    updateOverflowControls();
  }

  $('stages-prev').addEventListener('click', () => scrollStagesBy(-1));
  $('stages-next').addEventListener('click', () => scrollStagesBy(1));
  $('stages-scroll').addEventListener('scroll', updateOverflowControls, { passive: true });
  window.addEventListener('resize', updateOverflowControls);
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(updateOverflowControls);
    ro.observe($('stages-scroll'));
    ro.observe($('groups'));
  }

  $('moved-dismiss').addEventListener('click', () => { movedNotice = false; refreshView(); });

  window.WCEdgeTabs.bind({
    button: 'home-side-collapse',
    target: document.querySelector('.home'),
    collapsedClass: 'side-collapsed',
    storageKey: 'wheelchair.projects.sideCollapsed',
    label: 'the projects and machines sidebar',
  });

  if (params.has('from')) syncUrl();
  refreshView();
  loadFeatures();
  loadThreads();
  loadSessions();
  loadSettings();
  window.wcPoller(tick, 5000);
})();
