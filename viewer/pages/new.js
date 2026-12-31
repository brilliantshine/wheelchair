(function () {
  'use strict';
  // The "multi-repo project" sheet, shared by the New thread screen and the Projects page (which
  // loads this file for it): window.MultiRepoSheet.open({ project?, machine?, onSaved(project) }).
  // Also window.MultiRepo: the few names every page needs for a group.
  const API = '/wheelchair/api';
  const shortHome = (p) => String(p || '').replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, '~');
  const baseName = (p) => String(p || '').split('/').filter(Boolean).pop() || String(p || '');
  const count = (group) => `${group.repos.length} ${group.repos.length === 1 ? 'repo' : 'repos'}`;
  const primaryOf = (group) => group.repos.find((r) => r.alias === group.primary) || group.repos[0];
  window.MultiRepo = { shortHome, count, primaryOf, key: (id) => 'multi:' + id, isKey: (p) => typeof p === 'string' && p.startsWith('multi:') };
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function button(text, cls, onclick) {
    const b = el('button', cls, text);
    b.type = 'button';
    if (onclick) b.addEventListener('click', onclick);
    return b;
  }
  async function call(route, init) {
    const res = await fetch(API + route, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const error = new Error(data.detail || data.error || data.message || 'http ' + res.status); error.status = res.status; error.body = data; throw error; }
    return data;
  }
  const json = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  // The hub's own default for an unnamed repo: its folder name, suffixed on a clash.
  function aliasFor(path, taken) {
    let base = baseName(path.replace(/\/+$/, '')).replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    if (!base || base === '.' || base === '..') base = 'repo';
    const used = new Set(taken.map((a) => a.toLowerCase()));
    let alias = base;
    for (let n = 2; used.has(alias.toLowerCase()); n++) alias = base.slice(0, 64 - String(n).length - 1) + '-' + n;
    return alias;
  }
  let current = null; // the open dialog
  function open(options) {
    if (current) return;
    const editing = options.project || null;
    const state = {
      machine: editing ? editing.machine : options.machine || 'hub',
      repos: editing ? editing.repos.map((r) => ({ alias: r.alias, path: r.path })) : [],
      primary: editing ? editing.primary : '',
      folder: '', known: [], saving: false, scanning: false, seq: 0,
    };
    const dialog = el('dialog', 'mr-sheet');
    dialog.setAttribute('aria-labelledby', 'mr-title');
    const form = el('form', 'mr-form');
    form.noValidate = true;
    const title = el('h2', '', editing ? 'Edit multi-repo project' : 'Create multi-repo project');
    title.id = 'mr-title';
    const close = button('×', 'mr-close', () => finish());
    close.setAttribute('aria-label', 'Close');
    const top = el('div', 'mr-top');
    top.append(title, close);
    const nameField = el('div', 'mr-field');
    const nameLabel = el('label', '', 'Project name');
    nameLabel.htmlFor = 'mr-name';
    const name = el('input');
    name.id = 'mr-name'; name.maxLength = 80; name.autocomplete = 'off';
    name.value = editing ? editing.name : '';
    nameField.append(nameLabel, name);
    const machineField = el('div', 'mr-field mr-machine');
    const machineWords = el('div');
    const machineLabel = el('label', '', 'Machine');
    machineLabel.htmlFor = 'mr-machine';
    machineWords.append(machineLabel, el('p', 'mr-hint', 'All repos must be on this machine.'));
    const machine = el('select');
    machine.id = 'mr-machine';
    const setMachines = (names) => {
      machine.replaceChildren(...[...new Set([...names, state.machine])].map((m) => { const o = el('option', '', m); o.value = m; return o; }));
      machine.value = state.machine;
    };
    setMachines(['hub']);
    machine.disabled = Boolean(editing);
    machineField.append(machineWords, machine);
    const repoHead = el('div', 'mr-repohead');
    const scanToggle = button('Scan folder', 'small', () => {
      scanRow.hidden = !scanRow.hidden;
      scanToggle.setAttribute('aria-expanded', String(!scanRow.hidden));
      if (!scanRow.hidden) folder.focus();
    });
    scanToggle.setAttribute('aria-expanded', 'false');
    repoHead.append(el('h3', '', 'Repositories'), scanToggle);
    const scanRow = el('div', 'mr-addrow');
    scanRow.hidden = true;
    const folder = el('input');
    folder.setAttribute('aria-label', 'Folder to scan'); folder.placeholder = 'Folder, e.g. ~/projects/acme';
    folder.autocomplete = 'off'; folder.spellcheck = false;
    const scan = button('Scan', 'small', () => runScan());
    scanRow.append(folder, scan);
    const list = el('ul', 'mr-list');
    list.setAttribute('aria-label', 'Repositories in this project');
    const addRow = el('div', 'mr-addrow');
    const path = el('input');
    path.setAttribute('aria-label', 'Repository path'); path.placeholder = 'Pick a repo or enter its full path';
    path.autocomplete = 'off'; path.spellcheck = false;
    path.setAttribute('list', 'mr-known');
    const known = el('datalist');
    known.id = 'mr-known';
    const add = button('Add repo', 'small', () => addTyped());
    addRow.append(path, add, known);
    const error = el('p', 'mr-error');
    error.setAttribute('role', 'alert');
    error.hidden = true;
    const say = (text) => { error.textContent = text || ''; error.hidden = !text; if (text) error.scrollIntoView({ block: 'nearest' }); };
    const body = el('div', 'mr-body');
    body.append(
      el('p', 'mr-hint', 'Group repositories on one machine so a thread can work across them.'),
      nameField, machineField, repoHead,
      el('p', 'mr-hint', 'Choose at least 2 repos, then select one as primary.'),
      scanRow, list,
      el('p', 'mr-hint', 'The primary repo is the project’s main working location.'),
      addRow,
    );
    const cancel = button('Cancel', '', () => finish());
    const save = el('button', 'primary', editing ? 'Save changes' : 'Create project');
    save.type = 'submit';
    const foot = el('div', 'mr-foot');
    foot.append(cancel, save);
    form.append(top, body, error, foot);
    dialog.append(el('div', 'mr-grab'), form);
    function renderList() {
      list.hidden = state.repos.length === 0;
      list.replaceChildren(...state.repos.map((repo, index) => {
        const row = el('li', 'mr-repo');
        const check = el('input', 'mr-check');
        check.type = 'checkbox'; check.checked = true;
        const alias = el('input', 'mr-alias');
        alias.value = repo.alias; alias.maxLength = 64; alias.spellcheck = false; alias.autocomplete = 'off';
        const label = () => {
          check.setAttribute('aria-label', 'Include ' + repo.alias);
          alias.setAttribute('aria-label', 'Alias for ' + repo.path);
          radio.setAttribute('aria-label', 'Make ' + repo.alias + ' primary');
        };
        const words = el('div', 'mr-repo-name');
        words.append(alias, el('span', 'mr-path', shortHome(repo.path)));
        const primary = el('label', 'mr-primary');
        const radio = el('input');
        radio.type = 'radio'; radio.name = 'mr-primary'; radio.checked = state.primary === repo.alias;
        primary.append(radio, el('span', '', 'Primary'));
        // Unticking a repo takes it out of the list.
        check.addEventListener('change', () => {
          state.repos.splice(index, 1);
          if (state.primary === repo.alias) state.primary = state.repos[0]?.alias || '';
          renderList();
          path.focus();
        });
        radio.addEventListener('change', () => { state.primary = repo.alias; });
        alias.addEventListener('input', () => {
          if (state.primary === repo.alias) state.primary = alias.value;
          repo.alias = alias.value;
          label();
        });
        label();
        row.append(check, words, primary);
        return row;
      }));
    }
    function addRepo(repoPath, wanted) {
      if (state.repos.some((r) => r.path.replace(/\/+$/, '') === repoPath.replace(/\/+$/, ''))) return false;
      const taken = state.repos.map((r) => r.alias);
      const alias = wanted && !taken.some((a) => a.toLowerCase() === wanted.toLowerCase()) ? wanted : aliasFor(repoPath, taken);
      state.repos.push({ alias, path: repoPath });
      if (!state.primary) state.primary = alias;
      return true;
    }
    function addTyped() {
      const value = path.value.trim().replace(/(.)\/+$/, '$1');
      if (!value) return say('Enter a repository path.');
      if (!value.startsWith('/')) return say('Enter the repo’s full path, starting with /.');
      if (!addRepo(value)) return say('That repo is already in the list.');
      say('');
      path.value = '';
      renderList();
    }
    async function runScan() {
      const value = folder.value.trim();
      if (!value) return say('Enter a folder to scan.');
      if (state.scanning) return;
      const seq = state.seq;
      state.scanning = true; scan.disabled = true; scan.textContent = 'Scanning…';
      say('');
      try {
        const found = await call('/multi-repo-projects/scan', json('POST', { machine: state.machine, folder: value }));
        if (current !== dialog || seq !== state.seq) return;
        const added = (found.repos || []).filter((r) => addRepo(r.path, r.alias)).length;
        if (!(found.repos || []).length) say('No git repositories were found in that folder.');
        else if (!added) say('Every repo in that folder is already in the list.');
        else { scanRow.hidden = true; scanToggle.setAttribute('aria-expanded', 'false'); }
        renderList();
      } catch (e) {
        if (current === dialog && seq === state.seq) say('Could not scan: ' + e.message);
      } finally {
        state.scanning = false; scan.disabled = false; scan.textContent = 'Scan';
      }
    }
    // The machine list, and the repos already known on the picked machine.
    async function loadMachine() {
      const seq = ++state.seq;
      known.replaceChildren();
      try {
        const data = await call('/new-thread?machine=' + encodeURIComponent(state.machine));
        if (current !== dialog || seq !== state.seq) return;
        setMachines(data.machines || ['hub']);
        const paths = [...(data.saved || []).map((s) => s.path), ...(data.found || []).map((f) => f.path), ...(data.previous || [])];
        known.replaceChildren(...[...new Set(paths)].filter((p) => String(p).startsWith('/')).map((p) => { const o = el('option'); o.value = p; return o; }));
        if (!folder.value && data.default_folder) folder.value = data.default_folder;
      } catch (e) {
        if (current === dialog && seq === state.seq) say('Could not list repos on this machine: ' + e.message);
      }
    }
    machine.addEventListener('change', () => {
      state.machine = machine.value;
      state.repos = []; state.primary = ''; folder.value = ''; path.value = '';
      say('');
      renderList();
      loadMachine();
    });
    for (const [input, action] of [[path, addTyped], [folder, runScan]]) {
      input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); action(); } });
    }
    function problem() {
      if (!name.value.trim()) return 'Give the project a name.';
      if (state.repos.length < 2) return 'Add at least 2 repos.';
      const seen = new Set();
      for (const repo of state.repos) {
        const alias = repo.alias.toLowerCase();
        if (!/^[a-z0-9._-]{1,64}$/.test(alias) || alias === '.' || alias === '..') return `“${repo.alias}” is not a usable alias: use letters, numbers, dot, dash or underscore.`;
        if (seen.has(alias)) return `Two repos are called “${repo.alias}”.`;
        seen.add(alias);
      }
      if (!state.repos.some((r) => r.alias === state.primary)) return 'Choose a primary repo.';
      return '';
    }
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (state.saving) return;
      const wrong = problem();
      if (wrong) return say(wrong);
      state.saving = true; save.disabled = true; say('');
      const fields = { name: name.value.trim(), repos: state.repos, primary: state.primary };
      try {
        const out = editing
          ? await call('/multi-repo-projects/' + encodeURIComponent(editing.id), json('PUT', fields))
          : await call('/multi-repo-projects', json('POST', { machine: state.machine, ...fields }));
        finish();
        if (options.onSaved) options.onSaved(out.project);
      } catch (e) {
        say('Could not save: ' + e.message);
        state.saving = false; save.disabled = false;
      }
    });
    function finish() {
      if (current !== dialog) return;
      current = null;
      dialog.close();
      dialog.remove();
      if (options.onClose) options.onClose();
    }
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); });
    current = dialog;
    document.body.append(dialog);
    renderList();
    dialog.showModal();
    name.focus();
    loadMachine();
  }
  window.MultiRepoSheet = { open };
})();
(function () {
  'use strict';
  // The New thread screen: pick a machine and a project, start a thread, and keep the saved
  // directories for that machine. Everything comes from GET /new-thread?machine= (viewer/app/API.md),
  // and the machine's multi-repo projects from GET /multi-repo-projects.
  if (!document.getElementById('new-form')) return;
  const API = '/wheelchair/api';
  const $ = (id) => document.getElementById(id);
  const machineEl = $('nt-machine');
  const projectEl = $('nt-project');
  const goEl = $('nt-go');
  const saveEl = $('nt-save');
  const verifyEl = $('nt-verification');
  const groupEl = $('new-group');
  let boardSeq = 0;
  let loadedBoard = null;
  const LEVELS = { full: 'Full', quick: 'Quick', skip: 'Skip' };
  const LEVEL_WORDS = {
    full: 'Full: existing verification and post-verification check.',
    quick: 'Quick: one verifier checks the build, tests and main request. No post-verification.',
    skip: 'Skip: no verification or post-verification.',
  };
  let state = null;       // the last /new-thread answer
  const MR = window.MultiRepo;
  // The multi-repo group the picker has selected, when it has one.
  const pickedGroup = () => (state && (state.groups || []).find((g) => MR.key(g.id) === projectEl.value)) || null;
  let loadSeq = 0;
  let started = false;    // a thread exists: Start stays off and its error stays up
  let sending = false;    // a start is in flight
  let setupSeq = 0;       // moves on each setup request and machine change: older answers are dropped
  let browseSeq = 0;      // the same for folder browser answers
  let setupBusy = false;  // a setup, clone or save is in flight
  const params = new URLSearchParams(location.search);
  const linear = window.WCNewLinear;
  const wantedTab = ['new', 'clone', 'saved', 'multi'].includes(params.get('setup')) ? params.get('setup') : '';
  let setupOpen = null;   // null: open when the URL asks or the machine has no project
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function base(p) { return String(p || '').split('/').filter(Boolean).pop() || String(p || ''); }
  function show(node, text) { node.hidden = !text; node.textContent = text || ''; }
  async function call(route, init) {
    const res = await fetch(API + route, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const error = new Error(data.detail || data.error || data.message || 'http ' + res.status); error.status = res.status; error.body = data; throw error; }
    return data;
  }
  const json = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  function option(path, label) {
    const o = el('option', '', label);
    o.value = path;
    return o;
  }
  async function loadGroups() {
    const seq = ++boardSeq;
    loadedBoard = null;
    $('new-group-field').hidden = true;
    groupEl.replaceChildren(option('auto', 'Auto (let lead pick)'));
    const machine = machineEl.value, project = projectEl.value;
    if (!machine || !project) return;
    try {
      const board = await call('/boards?' + new URLSearchParams({ machine, project }));
      if (seq !== boardSeq || machine !== machineEl.value || project !== projectEl.value) return;
      const groups = Array.isArray(board.groups) ? board.groups : [];
      if (!groups.length) return;
      loadedBoard = { machine, project, groups };
      groupEl.append(...groups.map((g) => option(g.id, g.name)), option('none', 'Ungrouped'));
      $('new-group-field').hidden = false;
      linear?.selectCategory();
    } catch (_) { /* No picker when the board cannot be read. */ }
  }
  function addGroup(body) {
    if (!loadedBoard || loadedBoard.machine !== body.machine || loadedBoard.project !== body.project) return;
    const value = groupEl.value;
    if (value === 'none' || loadedBoard.groups.some((g) => g.id === value)) body.group = value;
  }
  // Start from: one branch picker per repository of the picked project (branch-picker.js).
  let basePickers = [];   // [{ alias, picker }]
  let baseKey = '';       // the machine and repositories the pickers are for
  // Another machine or project starts the choice again; anything else keeps it.
  function syncBase(members) {
    const machine = state && state.machine;
    const key = machine && members.length ? JSON.stringify([machine, members]) : '';
    if (key === baseKey) return;
    baseKey = key;
    for (const { picker } of basePickers) picker.destroy();
    basePickers = [];
    const list = $('nt-base-list');
    list.textContent = '';
    $('nt-base-field').hidden = !key;
    if (!key) return;
    const multi = Boolean(pickedGroup());
    $('nt-base-intro').hidden = !multi;
    basePickers = members.map(({ alias, path }, index) => {
      let labelledby = 'nt-base-label';
      let label = $('nt-base-label');
      if (multi) {
        label = el('label', '', alias);
        label.id = 'nt-base-label-' + index;
        labelledby += ' ' + label.id;
        list.append(label);
      }
      const picker = window.BranchPicker.create(list, { labelledby });
      label.htmlFor = picker.trigger.id;
      picker.load(machine, path);
      return { alias, picker };
    });
    if (multi) $('nt-base-label').removeAttribute('for');
  }
  // Only branches the user picked are sent; the hub resolves the rest.
  function addBase(body) {
    const picked = basePickers.filter(({ picker }) => picker.value);
    if (picked.length) body.base_choice = Object.fromEntries(picked.map(({ alias, picker }) => [alias, picker.value]));
  }
  // Saved, then found in the default folder, then used before; each path once.
  function fillProjects(keep) {
    projectEl.textContent = '';
    const seen = new Set();
    const group = (label, items) => {
      const g = document.createElement('optgroup');
      g.label = label;
      for (const i of items) {
        if (seen.has(i.path)) continue;
        seen.add(i.path);
        g.appendChild(option(i.path, i.label));
      }
      if (g.children.length) projectEl.appendChild(g);
    };
    group('Saved', state.saved.map((s) => ({ path: s.path, label: s.name })));
    const found = state.found.filter((f) => !seen.has(f.path));
    const twin = (f) => found.filter((g) => g.name === f.name).length > 1;
    group('In ' + state.default_folder, found.map((f) => ({ path: f.path, label: twin(f) ? underFolder(f.path) : f.name })));
    const prev = state.previous.filter((p) => !seen.has(p));
    const clash = (p) => prev.filter((q) => base(q) === base(p)).length > 1;
    group('Used before', prev.map((p) => ({ path: p, label: clash(p) ? p : base(p) })));
    group('Multi-repo projects', (state.groups || []).map((g) => ({ path: MR.key(g.id), label: g.name + ' \u00b7 ' + MR.count(g) })));
    if (keep && seen.has(keep)) projectEl.value = keep;
    else if (seen.size) projectEl.selectedIndex = 0;
    syncProject(seen.size);
    loadGroups();
  }
  // A found path relative to the default folder, which may be written with ~; else the whole path.
  function underFolder(path) {
    const folder = String(state.default_folder || '').replace(/\/+$/, '');
    const prefix = (folder.startsWith('~') ? folder.slice(1) : folder) + '/';
    if (prefix === '/') return path;
    const at = folder.startsWith('~') ? path.indexOf(prefix) : path.startsWith(prefix) ? 0 : -1;
    return at < 0 ? path : path.slice(at + prefix.length);
  }
  // The first option names the picked project's default; the hint describes what is in effect.
  function syncVerification() {
    const map = (state && state.project_verification) || {};
    const project = projectEl.value;
    const level = Object.hasOwn(map, project) && LEVELS[map[project]] ? map[project] : 'full';
    verifyEl.options[0].textContent = 'Project default (' + LEVELS[level] + ')';
    $('nt-verification-hint').textContent = linear ? LEVELS[verifyEl.value || level] + ' verification.' : LEVEL_WORDS[verifyEl.value || level];
    // state.machine is already canonical: /new-thread lists the hub only as 'hub'.
    const query = state && state.machine && project
      ? '?' + new URLSearchParams({ machine: state.machine, project, tab: 'settings' }) : '';
    $('nt-verification-link').href = '/wheelchair/app/projects' + query;
  }
  function syncProject(count) {
    const empty = count === 0;
    projectEl.disabled = empty || Boolean(linear);
    goEl.disabled = empty || started || sending || hasCredential(messageEl.value) || Boolean(linear && !linear.issue);
    const picked = empty ? null : pickedGroup();
    // A handoff file belongs to one repository.
    $('nt-import').disabled = empty || Boolean(picked) || started || sending;
    $('nt-import').title = picked ? 'Handoff is not supported for multi-repo threads yet' : '';
    syncSave();
    $('nt-empty').hidden = !empty;
    const path = empty || picked ? '' : projectEl.value;
    show($('nt-path'), path);
    syncGroup(picked);
    syncBase(picked ? picked.repos.map((r) => ({ alias: r.alias, path: r.path })) : path ? [{ alias: 'primary', path }] : []);
    show($('nt-note'), !linear && state.default_folder ? 'Only git repositories in ' + state.default_folder + ' are listed.' : '');
    show($('nt-found-error'), state.found_error || '');
    $('nt-no-folder').hidden = Boolean(linear || state.default_folder);
    syncVerification();
    syncSetup();
    syncCloneHint();
  }
  // Under the picker: the picked group's repo count and members.
  const groupInfo = el('div', 'mr-picked');
  groupInfo.id = 'nt-group';
  projectEl.closest('.field').append(groupInfo);
  function syncGroup(picked) {
    groupInfo.hidden = !picked;
    groupInfo.textContent = '';
    if (!picked) return;
    groupInfo.append(el('span', 'badge', MR.count(picked)),
      el('span', 'mr-members', picked.repos.map((r) => r.alias + (r.alias === picked.primary ? ' (primary)' : '')).join(', ')));
  }
  $('nt-new-multi').addEventListener('click', () => window.MultiRepoSheet.open({
    machine: machineEl.value || 'hub',
    onSaved: async (project) => {
      setupSeq++;
      closeBrowser(); hideDuplicate(); clearErrors();
      if (![...machineEl.options].some((o) => o.value === project.machine)) machineEl.appendChild(option(project.machine, project.machine));
      machineEl.value = project.machine;
      await load(MR.key(project.id));
    },
  }));
  function projectCount() { return projectEl.disabled && !linear ? 0 : projectEl.options.length; }
  function setupExpanded() { return !$('setup-body').hidden; }
  function showSetup(open) {
    $('setup-body').hidden = !open;
    $('setup-toggle').setAttribute('aria-expanded', String(open));
    $('setup-toggle').querySelector('.chevron').textContent = open ? '⌃' : '⌄';
    if (!open) closeBrowser();
  }
  function syncSetup() {
    // While a machine switch is loading the card stays as it is.
    if (!state || !state.machine) return;
    showSetup(setupOpen === null ? Boolean(wantedTab) || projectCount() === 0 : setupOpen);
  }
  function selectTab(name) {
    for (const tab of document.querySelectorAll('.setup-tabs [role="tab"]')) {
      const on = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(on));
      $(tab.getAttribute('aria-controls')).hidden = !on;
    }
    closeBrowser();
  }
  // The repository name in a GitHub URL, as the machine accepts them; '' when it is not one.
  function repoName(input) {
    const match = /^(?:https?:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)?([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/i.exec(input.trim());
    const name = match ? match[2] : '';
    return name === '.' || name.includes('..') ? '' : name;
  }
  function syncCloneHint() {
    const hint = $('clone-hint');
    hint.hidden = !state || !state.machine;
    if (hint.hidden) return;
    hint.textContent = '';
    if (state.default_folder) {
      const folder = state.default_folder.replace(/\/+$/, '');
      hint.append('If left blank: ', el('code', '', folder + '/' + (repoName($('clone-url').value) || '<repo>')));
    } else {
      const link = el('a', '', 'Settings'); link.href = '/wheelchair/app/settings#threads';
      hint.append('Set a default project folder in ', link, ', or enter a destination folder.');
    }
  }
  function fillSaved() {
    const list = $('saved-list');
    list.textContent = '';
    $('saved-empty').hidden = state.saved.length > 0;
    for (const s of state.saved) {
      const li = el('li');
      li.dataset.name = s.name;
      const what = el('div', 'what');
      what.append(el('span', '', s.name), el('span', 'p', s.path));
      const rm = el('button', '', 'Remove');
      rm.type = 'button';
      rm.setAttribute('aria-label', 'Remove ' + s.name);
      rm.addEventListener('click', () => removeSaved(s.name));
      li.append(what, rm);
      list.appendChild(li);
    }
  }
  function fillMachines() {
    const current = state.machine;
    machineEl.textContent = '';
    for (const m of state.machines) machineEl.appendChild(option(m, m));
    machineEl.value = current;
  }
  // Answers 'applied', 'superseded' (a later load or setup owns the screen) or 'failed'.
  async function load(keep, expectedSetupSeq) {
    const seq = ++loadSeq;
    const machine = machineEl.value || 'hub';
    const current = () => seq === loadSeq && (expectedSetupSeq == null || expectedSetupSeq === setupSeq);
    try {
      const [data, multi] = await Promise.all([
        call('/new-thread?machine=' + encodeURIComponent(machine)),
        // The single-repo picker still works when the groups cannot be read.
        call('/multi-repo-projects').catch(() => null),
      ]);
      if (!current()) return 'superseded';
      state = { saved: [], found: [], previous: [], machines: ['hub'], ...data };
      state.groups = ((multi && multi.multi_repo_projects) || []).filter((g) => g.machine === state.machine);
      fillMachines(); fillProjects(keep); fillSaved();
      if (!started) show($('form-error'), '');
      return 'applied';
    } catch (e) {
      if (!current()) return 'superseded';
      if (!started) show($('form-error'), 'Could not load this screen: ' + e.message);
      return 'failed';
    }
  }
  async function removeSaved(name) {
    if (!state || state.machine !== machineEl.value) return;
    clearErrors();
    try {
      await call('/settings/saved-dirs/' + encodeURIComponent(name) + '?machine=' + encodeURIComponent(state.machine),
        { method: 'DELETE' });
      await load(projectEl.value);
    } catch (e) {
      const li = [...$('saved-list').children].find((n) => n.dataset.name === name);
      if (!li) return;
      const line = el('div', 'row-error', 'Could not remove ' + name + ': ' + e.message);
      line.setAttribute('role', 'alert');
      li.appendChild(line);
    }
  }
  function clearErrors() {
    for (const id of ['init-error', 'clone-error', 'add-error']) show($(id), '');
    for (const n of $('saved-list').querySelectorAll('.row-error')) n.remove();
  }
  machineEl.addEventListener('change', () => {
    ++boardSeq; loadedBoard = null;
    $('new-group-field').hidden = true;
    groupEl.replaceChildren(option('auto', 'Auto (let lead pick)'));
    setupSeq++;
    closeBrowser();
    hideDuplicate();
    clearErrors();
    setupOpen = null;
    $('clone-hint').hidden = true;
    state = state && { ...state, machine: null };
    projectEl.textContent = '';
    $('saved-list').textContent = '';
    $('saved-empty').hidden = true;
    if (state) syncProject(0);
    else { projectEl.disabled = true; goEl.disabled = true; syncSave(); }
    load('');
  });
  projectEl.addEventListener('change', () => { hideDuplicate(); syncProject(projectEl.options.length); loadGroups(); });
  verifyEl.addEventListener('change', syncVerification);
  // ---- add or set up a project ----------------------------------------------------------
  function hideDuplicate() { $('nt-duplicate-notice').hidden = true; }
  function showDuplicate(machine, res) {
    $('nt-duplicate-text').textContent = res.reason === 'path'
      ? 'This folder is already a project on this machine and has been selected for you.'
      : 'This repository already exists on this machine and has been selected for you.';
    $('nt-duplicate-path').textContent = res.project.path;
    $('nt-duplicate-link').href = '/wheelchair/app/projects?' + new URLSearchParams({ machine, project: res.project.path });
    const notice = $('nt-duplicate-notice');
    notice.hidden = false;
    notice.scrollIntoView({ block: 'nearest' });
  }
  function setSetupBusy(on) {
    setupBusy = on;
    for (const id of ['init-go', 'clone-go', 'add-go']) $(id).disabled = on;
  }
  // One setup, clone or save. Everything it would show is dropped once the machine has changed.
  async function runSetup({ errorEl, button, working, send, done }) {
    if (setupBusy || !state || state.machine !== machineEl.value) return;
    const reqMachine = state.machine;
    const seq = ++setupSeq;
    const stale = () => seq !== setupSeq || machineEl.value !== reqMachine;
    const label = button.textContent;
    setupOpen = setupExpanded();
    clearErrors(); hideDuplicate(); closeBrowser();
    setSetupBusy(true);
    button.textContent = working;
    try {
      const res = await send(reqMachine);
      if (stale()) return;
      await done(res, { seq, stale, machine: reqMachine });
    } catch (e) {
      if (!stale()) show(errorEl, e.message);
    } finally {
      button.textContent = label;
      setSetupBusy(false);
    }
  }
  // Reload with `path` picked. False when stale; throws when the picker does not offer it.
  async function pick(path, { seq, stale }) {
    let outcome;
    do { outcome = await load(path, seq); } while (outcome === 'superseded' && !stale());
    if (stale()) return false;
    if (outcome !== 'applied' || projectEl.value !== path) {
      throw new Error(path + ' is on this machine, but it could not be selected. Reload this page and pick it under Project.');
    }
    return true;
  }
  // Init and Clone answer { duplicate, reason?, project }.
  async function finishProject(res, ctx, clear) {
    if (!await pick(res.project.path, ctx)) return;
    if (res.duplicate) { showDuplicate(ctx.machine, res); return; }
    clear();
    setupOpen = false;
    showSetup(false);
    projectEl.scrollIntoView({ block: 'nearest' });
  }
  $('init-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const path = $('init-path').value.trim();
    const visibility = $('init-visibility').value;
    runSetup({
      errorEl: $('init-error'), button: $('init-go'), working: 'Setting up…',
      send: (machine) => call('/projects/init', json('POST', { machine, path, visibility })),
      done: (res, ctx) => finishProject(res, ctx, () => { $('init-path').value = ''; $('init-visibility').value = 'private'; }),
    });
  });
  $('clone-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const url = $('clone-url').value.trim();
    const folder = $('clone-folder').value.trim();
    runSetup({
      errorEl: $('clone-error'), button: $('clone-go'), working: 'Cloning…',
      send: (machine) => call('/projects/clone', json('POST', { machine, url, ...(folder ? { folder } : {}) })),
      done: (res, ctx) => finishProject(res, ctx, () => { $('clone-url').value = ''; $('clone-folder').value = ''; syncCloneHint(); }),
    });
  });
  $('add-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = $('add-name').value.trim();
    const path = $('add-path').value.trim();
    runSetup({
      errorEl: $('add-error'), button: $('add-go'), working: 'Save',
      send: (machine) => call('/settings/saved-dirs', json('POST', { name, path, machine })),
      done: async (res, ctx) => {
        if (res.duplicate) {
          if (await pick(res.project.path, ctx)) showDuplicate(ctx.machine, res);
          return;
        }
        const added = (res.saved || []).find((s) => s.name === name);
        $('add-name').value = ''; $('add-path').value = '';
        const outcome = await load(added ? added.path : '', ctx.seq);
        if (outcome !== 'applied' || ctx.stale()) return;
        setupOpen = false;
        showSetup(false);
        projectEl.scrollIntoView({ block: 'nearest' });
      },
    });
  });
  $('setup-toggle').addEventListener('click', () => { setupOpen = !setupExpanded(); showSetup(setupOpen); });
  for (const tab of document.querySelectorAll('.setup-tabs [role="tab"]')) {
    tab.addEventListener('click', () => selectTab(tab.dataset.tab));
  }
  $('clone-url').addEventListener('input', syncCloneHint);
  // ---- folder browser -------------------------------------------------------------------
  const browser = $('folder-browser');
  let browseFor = '';     // the id of the input the browser fills
  let browsed = null;     // the last listing shown
  function closeBrowser() {
    browseSeq++;
    browser.hidden = true;
    browseFor = '';
    for (const b of document.querySelectorAll('.browse-btn')) b.setAttribute('aria-expanded', 'false');
  }
  async function browse(path) {
    const seq = ++browseSeq;
    const machine = machineEl.value;
    browsed = null;
    $('fb-use').disabled = true;
    $('fb-up').hidden = true;
    $('fb-list').textContent = '';
    $('fb-path').textContent = path;
    show($('fb-error'), '');
    show($('fb-status'), 'Loading…');
    let data;
    try {
      data = await call('/projects/browse?' + new URLSearchParams({ machine, path }));
    } catch (e) {
      if (seq !== browseSeq) return;
      show($('fb-status'), '');
      show($('fb-error'), e.message);
      return;
    }
    if (seq !== browseSeq) return;
    browsed = data;
    $('fb-path').textContent = data.path;
    $('fb-use').disabled = false;
    $('fb-up').hidden = !data.parent;
    show($('fb-status'), data.dirs.length ? '' : 'No folders in here.');
    for (const dir of data.dirs) {
      const li = el('li');
      const open = el('button');
      open.type = 'button';
      open.appendChild(el('span', 'fb-name', dir.name));
      if (dir.is_git) open.appendChild(el('span', 'badge', 'git'));
      open.addEventListener('click', () => browse(dir.path));
      li.appendChild(open);
      $('fb-list').appendChild(li);
    }
  }
  for (const button of document.querySelectorAll('.browse-btn')) {
    button.addEventListener('click', () => {
      const same = browseFor === button.dataset.for;
      closeBrowser();
      if (same || !state || state.machine !== machineEl.value) return;
      browseFor = button.dataset.for;
      button.setAttribute('aria-expanded', 'true');
      button.closest('.field').appendChild(browser);
      browser.hidden = false;
      browse('');
    });
  }
  $('fb-up').addEventListener('click', () => { if (browsed && browsed.parent) browse(browsed.parent); });
  $('fb-use').addEventListener('click', () => {
    if (!browsed) return;
    const input = $(browseFor);
    input.value = browsed.path;
    closeBrowser();
    input.focus();
  });
  // Attachments, as in the thread composer: picked, pasted or dropped, at most 25 MB each.
  let attachments = [];
  const chips = $('attachments');
  function renderAttachments() {
    syncSave();
    chips.textContent = '';
    attachments.forEach((file, i) => {
      const chip = el('span', 'attachment-chip');
      if (/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
        // A data: URL, since the page's content policy allows data: images and not blob: ones.
        const img = el('img', 'attachment-thumb'); img.alt = ''; chip.appendChild(img);
        const reader = new FileReader(); reader.onload = () => { img.src = reader.result; }; reader.readAsDataURL(file);
      }
      const size = file.size < 1024 ? file.size + ' B' : file.size < 1048576 ? (file.size / 1024).toFixed(1) + ' KB' : (file.size / 1048576).toFixed(1) + ' MB';
      chip.appendChild(el('span', '', file.name + ' · ' + size));
      const remove = el('button', 'attachment-remove', '×');
      remove.type = 'button'; remove.disabled = sending;
      remove.setAttribute('aria-label', 'Remove ' + file.name);
      remove.addEventListener('click', () => { if (sending) return; attachments.splice(i, 1); renderAttachments(); });
      chip.appendChild(remove); chips.appendChild(chip);
    });
  }
  function addFiles(files, pasted) {
    if (sending) return;
    const errors = [];
    for (let file of files) {
      if (hasCredential(file.name)) {
        errors.push('Remove the credential from the attachment name before uploading.');
        continue;
      }
      if (pasted && file.type.startsWith('image/') && (!file.name || /^image\.[a-z0-9]+$/i.test(file.name))) {
        const d = new Date(); const pad = (n) => String(n).padStart(2, '0');
        const stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
        const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' })[file.type] || file.type.slice(6).replace(/[^a-z0-9]/gi, '') || 'bin';
        file = new File([file], 'pasted-' + stamp + '.' + ext, { type: file.type });
      }
      if (file.size > 25 * 1024 * 1024) errors.push(file.name + ' is over 25 MB'); else attachments.push(file);
    }
    $('attachment-error').textContent = errors.join(' · '); renderAttachments();
  }
  const fileInput = $('attachment-input');
  const messageEl = $('nt-message');
  const DRAFT_KEY = 'wc-draft:new-thread';
  function guardApi() { return window.wcCredentialGuard || { containsCredential: () => false, stripCredentials: (s) => String(s || '') }; }
  function hasCredential(text) { return guardApi().containsCredential(text); }
  function stripCredentials(text) { return guardApi().stripCredentials(text); }
  function readDraft() {
    try {
      const v = localStorage.getItem(DRAFT_KEY) || '';
      const safe = stripCredentials(v);
      if (safe !== v) localStorage.setItem(DRAFT_KEY, safe);
      return safe;
    } catch (e) { return ''; }
  }
  function writeDraft(text) {
    if (linear) return;
    text = stripCredentials(text);
    try { if (text) localStorage.setItem(DRAFT_KEY, text); else localStorage.removeItem(DRAFT_KEY); }
    catch (e) { /* this page only */ }
  }
  let ntWarnEl = null;
  function syncMessageGuard() {
    const blocked = hasCredential(messageEl.value);
    messageEl.classList.toggle('has-cred-warn', blocked);
    if (blocked && !ntWarnEl) {
      ntWarnEl = el('div', 'draft-warn');
      ntWarnEl.id = 'nt-cred-warn';
      ntWarnEl.setAttribute('role', 'alert');
      ntWarnEl.appendChild(el('div', 'draft-warn-head', 'Looks like an API key — not saved as draft'));
      ntWarnEl.appendChild(el('div', 'draft-warn-body', 'Clear the box and request private entry after starting the thread instead.'));
      const actions = el('div', 'draft-warn-actions');
      const clearBtn = el('button', 'warn-action', 'Clear box'); clearBtn.type = 'button';
      clearBtn.addEventListener('click', () => {
        messageEl.value = ''; writeDraft(''); syncMessageGuard(); syncSave(); messageEl.focus();
      });
      const stripBtn = el('button', 'warn-action', 'Remove secret'); stripBtn.type = 'button';
      stripBtn.addEventListener('click', () => {
        const cleaned = stripCredentials(messageEl.value).replace(/\[credential removed\]/g, '').trim();
        messageEl.value = cleaned; writeDraft(cleaned); syncMessageGuard(); syncSave(); messageEl.focus();
      });
      actions.append(clearBtn, stripBtn);
      ntWarnEl.appendChild(actions);
      messageEl.parentNode.insertBefore(ntWarnEl, messageEl.nextSibling);
    } else if (!blocked && ntWarnEl) {
      ntWarnEl.remove(); ntWarnEl = null;
    }
    if (blocked) {
      goEl.disabled = true;
    } else if (projectEl && (!projectEl.disabled || linear)) {
      goEl.disabled = !projectEl.options.length || started || sending || Boolean(linear && !linear.issue);
    }
    return blocked;
  }
  if (!linear) messageEl.value = readDraft();
  syncMessageGuard();
  function syncSave() {
    const blocked = hasCredential(messageEl.value);
    saveEl.disabled = goEl.disabled || sending || started || blocked || (!messageEl.value.trim() && !attachments.length);
  }
  messageEl.addEventListener('input', () => {
    syncMessageGuard();
    writeDraft(messageEl.value);
    syncSave();
  });
  $('nt-attach').addEventListener('click', () => { if (!sending) fileInput.click(); });
  fileInput.addEventListener('change', () => { addFiles(fileInput.files, false); fileInput.value = ''; });
  messageEl.addEventListener('paste', (ev) => { if (ev.clipboardData && ev.clipboardData.files.length) { ev.preventDefault(); addFiles(ev.clipboardData.files, true); } });
  messageEl.addEventListener('dragover', (ev) => { if (ev.dataTransfer.types.includes('Files')) ev.preventDefault(); });
  messageEl.addEventListener('drop', (ev) => { if (ev.dataTransfer.files.length) { ev.preventDefault(); addFiles(ev.dataTransfer.files, false); } });
  // Uploads need the thread's id, so with attachments the thread starts first (named from the
  // message), the files go up, and the message carrying their paths follows.
  async function uploadFile(id, file) {
    const T = API + '/threads/' + encodeURIComponent(id);
    const res = await fetch(T + '/uploads?name=' + encodeURIComponent(file.name), { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('could not upload ' + file.name + ': ' + (out.detail || out.error || 'http ' + res.status));
    return out.path;
  }
  async function sendFirst(id, message, files) {
    const paths = [];
    for (const file of files) paths.push(await uploadFile(id, file));
    const text = [message, paths.map((path) => '[attached: ' + path + ']').join('\n')].filter(Boolean).join('\n\n');
    await call('/threads/' + encodeURIComponent(id) + '/messages', json('POST', { text }));
  }
  function setSending(on) {
    sending = on;
    $('nt-attach').disabled = on;
    renderAttachments();
  }
  $('new-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (syncMessageGuard() || linear && !linear.issue) return;
    if (goEl.disabled || sending || started) return;
    if (!state || state.machine !== machineEl.value) return;
    const body = { project: projectEl.value, machine: state.machine };
    addGroup(body);
    addBase(body);
    if (verifyEl.value) body.verification = verifyEl.value;
    const rawDraft = messageEl.value;
    const message = rawDraft.trim();
    const files = attachments.slice();
    linear?.add(body);
    if (message && !files.length) body.message = message;
    if (message && files.length) body.title = message;
    let data;
    async function create() {
      if (sending || started) return;
      goEl.disabled = true; setSending(true);
      try { data = await call('/threads', json('POST', body)); }
      catch (e) {
        goEl.disabled = false; setSending(false);
        if (!linear?.failure(e, body, goEl, create)) show($('form-error'), 'Could not start the thread: ' + e.message);
        return;
      }
      await finish();
    }
    async function finish() {
    started = true;
    const where = '/wheelchair/app/thread?id=' + encodeURIComponent(data.id);
    if (files.length) {
      try { await sendFirst(data.id, message, files); } catch (e) {
        // The thread exists, so Start stays off: pressing it again would start a second one.
        const banner = $('form-error');
        banner.textContent = 'The thread started, but the first message was not sent (' + e.message + '). Send it from the thread: ';
        const link = el('a', '', 'Open the thread'); link.href = where;
        banner.appendChild(link); banner.hidden = false;
        return;
      }
    }
    if (!linear && messageEl.value === rawDraft && readDraft() === rawDraft) writeDraft('');
    location.href = where;
    }
    await create();
  });
  saveEl.addEventListener('click', async () => {
    if (syncMessageGuard() || linear && !linear.issue) return;
    if (saveEl.disabled || !state || state.machine !== machineEl.value) return;
    const rawDraft = messageEl.value;
    const message = rawDraft.trim();
    const files = attachments.slice();
    const body = { project: projectEl.value, machine: state.machine, stub: true, message };
    addGroup(body);
    addBase(body);
    linear?.add(body);
    if (verifyEl.value) body.verification = verifyEl.value;
    if (files.length) { body.files = files.length; if (!message) body.title = files[0].name; }
    goEl.disabled = true; setSending(true);
    let data;
    try { data = await call('/threads', json('POST', body)); }
    catch (e) {
      show($('form-error'), 'Could not save the stub: ' + e.message);
      setSending(false); syncProject(projectEl.options.length);
      return;
    }
    started = true;
    if (!linear && messageEl.value === rawDraft && readDraft() === rawDraft) writeDraft('');
    const where = '/wheelchair/app/thread?id=' + encodeURIComponent(data.id);
    const route = '/threads/' + encodeURIComponent(data.id) + '/stub-attachments';
    const banner = (text) => {
      const box = $('form-error'); box.textContent = text;
      const link = el('a', '', 'Open the thread'); link.href = where;
      box.appendChild(link); box.hidden = false;
    };
    if (files.length) {
      try {
        for (const file of files) {
          const path = await uploadFile(data.id, file);
          await call(route, json('POST', { paths: [path] }));
        }
      } catch (e) {
        banner('The stub was saved, but not all files were added (' + e.message + '). Attach them after opening it: ');
        return;
      }
      try { await call(route, json('POST', { paths: [], done: true })); }
      catch (e) { banner('The stub was saved with its files, but the app did not confirm it finished: '); return; }
    }
    location.href = where;
  });
  $('nt-import').addEventListener('click', () => $('handoff-file').click());
  $('handoff-file').addEventListener('change', async (event) => {
    const file = event.target.files[0]; event.target.value = '';
    if (!file || !state || state.machine !== machineEl.value || sending) return;
    setSending(true); syncProject(projectEl.options.length); show($('form-error'), ''); show($('import-result'), '');
    try {
      const result = await call('/threads/import?machine=' + encodeURIComponent(state.machine) + '&project=' + encodeURIComponent(projectEl.value), { method: 'POST', headers: { 'content-type': 'application/json' }, body: file });
      const where = '/wheelchair/app/thread?id=' + encodeURIComponent(result.id);
      if (result.outcome === 'opened') {
        const box = $('import-result'); box.textContent = result.note || ''; box.appendChild(document.createTextNode(' '));
        const link = el('a', '', 'Open the thread'); link.href = where; box.appendChild(link); box.hidden = false;
      } else location.href = where;
    } catch (e) { show($('form-error'), e.message); }
    finally { setSending(false); syncProject(projectEl.options.length); }
  });
  syncVerification();
  if (wantedTab) { selectTab(wantedTab); showSetup(true); }
  // A link from the Projects page names a machine; one the hub does not know falls back to its own.
  const wantedMachine = params.get('machine');
  if (wantedMachine) { machineEl.appendChild(option(wantedMachine, wantedMachine)); machineEl.value = wantedMachine; }
  if (linear) machineEl.disabled = true;
  load(linear?.project || '').then((outcome) => {
    if (linear && outcome === 'applied') linear.load(call);
    if (outcome === 'failed' && wantedMachine && !state) { machineEl.textContent = ''; load(''); }
  });
})();
