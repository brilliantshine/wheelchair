(function () {
  'use strict';
  // The "multi-repo project" sheet, shared by the New thread screen and the Projects page: window.MultiRepoSheet.open({ project?, machine?, onSaved(project) }).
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
    if (!res.ok) throw new Error(data.detail || data.error || data.message || 'http ' + res.status);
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
