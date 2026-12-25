/* The branch picker and its create form, shared by every screen that chooses a starting branch.
   It reads and creates branches itself (GET and POST /branches, viewer/app/API.md); the caller says
   which repository, and keeps or saves the choice in onChange. Styles: branch-picker.css.

   const picker = window.BranchPicker.create(container, {
     labelledby: 'label-id',  // ids naming the field, space separated
     value: null,             // the picked branch; null is the default choice
     useSetting: true,        // false where the value is itself the project setting (Projects)
     fallback: undefined,     // given: the default choice stands for this branch, not the project
                              // setting; null is the repository default (the saved idea form)
     onChange(value) {},      // the user picked or created a branch
     onLoad(data) {},         // optional: each read of the list; the GET /branches answer, or null
   });
   picker.load(machine, repositoryPath);
   picker.value, picker.setValue(value), picker.focus(), picker.destroy(), picker.trigger */
(function () {
  'use strict';
  const API = '/wheelchair/api';
  const SHOWN = 5;
  const MISSING = ' \u2014 no longer on GitHub';
  let serial = 0;

  // Drawn icons, so no arrow or mark depends on a font.
  const icon = (cls, path) => `<svg class="${cls}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
  const CHEVRON = icon('branch-chevron', 'm6 9 6 6 6-6');
  const CHECK = icon('branch-check', 'm5 12 4.5 4.5L19 7');
  const PLUS = icon('branch-plus', 'M12 5v14M5 12h14');

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(cls, text) {
    const node = el('button', cls, text);
    node.type = 'button';
    return node;
  }

  async function request(route, init) {
    const res = await fetch(API + route, init);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.error || data.message || 'http ' + res.status);
    return data;
  }

  function create(container, options = {}) {
    const id = `branch-picker-${++serial}`;
    const useSetting = options.useSetting !== false;
    const fixed = options.fallback !== undefined;
    let value = options.value || null;
    let machine = '', project = '';
    let data = null;          // the last GET /branches answer; null while unknown
    let setting = fixed ? options.fallback : null; // what the default choice names before the repository
    let shown = [];
    let active = 0;
    let creating = false;
    let busy = false;         // a create is in flight
    let listSeq = 0;          // moves on each load: older list answers are dropped
    let createSeq = 0;        // moves when the form closes: older create answers select nothing

    const root = el('div', 'branch-picker');
    const trigger = button('branch-trigger');
    trigger.id = `${id}-trigger`;
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', `${id}-panel`);
    const words = el('span', 'branch-value');
    words.id = `${id}-value`;
    trigger.setAttribute('aria-labelledby', `${options.labelledby || ''} ${words.id}`.trim());
    trigger.append(words);
    trigger.insertAdjacentHTML('beforeend', CHEVRON);

    const panel = el('div', 'branch-panel');
    panel.id = `${id}-panel`;
    panel.hidden = true;

    // Find a branch
    const finder = el('div', 'branch-finder');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Find a branch';
    search.autocomplete = 'off';
    search.spellcheck = false;
    search.setAttribute('role', 'combobox');
    search.setAttribute('aria-label', 'Find a branch');
    search.setAttribute('aria-autocomplete', 'list');
    search.setAttribute('aria-expanded', 'true');
    search.setAttribute('aria-controls', `${id}-list`);
    const list = el('div', 'branch-list');
    list.id = `${id}-list`;
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Branches');
    const count = el('div', 'branch-count');
    count.setAttribute('role', 'status');
    const createLink = button('branch-create');
    createLink.innerHTML = PLUS;
    createLink.append(el('span', '', 'Create a branch\u2026'));
    finder.append(search, list, count, createLink);

    // Create a branch. No <form>: the caller's own form may surround the picker.
    const form = el('div', 'branch-form');
    form.hidden = true;
    const field = (labelText, control, controlId) => {
      const box = el('div', 'branch-field');
      const label = el('label', '', labelText);
      label.htmlFor = controlId;
      box.append(label, control);
      return box;
    };
    const name = el('input');
    name.id = `${id}-name`;
    name.autocomplete = 'off';
    name.spellcheck = false;
    name.setAttribute('autocapitalize', 'off');
    const from = el('select', 'branch-from');
    from.id = `${id}-from`;
    const fromField = field('Create from', from, from.id);
    fromField.append(el('span', 'branch-hint', 'Choose another branch if you need to.'));
    const problem = el('div', 'branch-error');
    problem.setAttribute('role', 'alert');
    problem.hidden = true;
    const submit = button('primary', 'Create');
    const cancel = button('', 'Cancel');
    const actions = el('div', 'branch-actions');
    actions.append(submit, cancel);
    form.append(field('Branch name', name, name.id), fromField, problem, actions);
    panel.append(finder, form);

    // The list could not be read
    const offline = el('div', 'branch-offline');
    offline.hidden = true;
    const offlineText = el('span', 'branch-hint');
    offlineText.setAttribute('role', 'status');
    const retry = button('', 'Try again');
    offline.append(offlineText, retry);

    root.append(trigger, panel, offline);
    container.append(root);

    const savedName = () => (useSetting ? setting : null);
    // The branch the default choice stands for.
    const defaultName = () => savedName() || (data && data.default) || null;
    function defaultText() {
      if (savedName()) return `Project default (${savedName()})`;
      if (data) return `Repository default (${data.default})`;
      return useSetting ? 'Project default' : 'Repository default';
    }
    // Only a list that was read can say a branch is gone.
    const gone = (branch) => Boolean(data && branch && !data.branches.includes(branch));

    // The default first, then the picked branch so a cut list still shows it, then the rest.
    function entries() {
      const out = [{ value: null, text: defaultText(), missing: gone(defaultName()) }];
      if (value) out.push({ value, text: value, missing: gone(value) });
      for (const branch of data ? data.branches : []) {
        if (branch !== value && branch !== defaultName()) out.push({ value: branch, text: branch, missing: false });
      }
      return out;
    }

    function renderTrigger() {
      words.textContent = creating ? 'Create a branch\u2026'
        : (value || defaultText()) + (gone(value || defaultName()) ? MISSING : '');
      trigger.setAttribute('aria-expanded', String(!panel.hidden));
    }

    function renderList() {
      const query = search.value.trim().toLowerCase();
      const found = entries().filter((entry) => entry.text.toLowerCase().includes(query));
      shown = found.slice(0, SHOWN);
      active = Math.max(0, Math.min(active, shown.length - 1));
      list.replaceChildren(...shown.map((entry, index) => {
        const row = el('div', 'branch-option' + (index === active ? ' active' : ''));
        row.id = `${id}-option-${index}`;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(entry.value === value));
        const mark = el('span', 'branch-mark');
        if (entry.value === value) mark.innerHTML = CHECK;
        row.append(mark, el('span', 'branch-name', entry.text + (entry.missing ? MISSING : '')));
        // Focus stays in the search box.
        row.addEventListener('mousedown', (event) => event.preventDefault());
        row.addEventListener('click', () => select(entry.value));
        return row;
      }));
      if (shown.length) search.setAttribute('aria-activedescendant', `${id}-option-${active}`);
      else search.removeAttribute('aria-activedescendant');
      let text = '';
      if (!found.length) text = 'No branches match';
      else if (found.length > shown.length) text = `Showing ${shown.length} of ${found.length} branches \u00b7 Search to find more`;
      else if (query) text = `${found.length} ${found.length === 1 ? 'result' : 'results'}`;
      count.textContent = text;
    }

    function render() {
      renderTrigger();
      if (!panel.hidden && !creating) renderList();
    }

    function outside(event) {
      // The form stays open, so a typed name is not lost to a stray click.
      if (!creating && !root.contains(event.target)) close(false);
    }

    function open() {
      panel.hidden = false;
      finder.hidden = false;
      form.hidden = true;
      search.value = '';
      active = value ? 1 : 0;
      render();
      search.focus();
      document.addEventListener('pointerdown', outside, true);
    }

    function close(refocus) {
      if (panel.hidden) return;
      panel.hidden = true;
      creating = false;
      busy = false;
      createSeq++;
      document.removeEventListener('pointerdown', outside, true);
      renderTrigger();
      if (refocus) trigger.focus();
    }

    function select(next) {
      const held = root.contains(document.activeElement);
      value = next;
      close(false);
      renderTrigger();
      if (held) trigger.focus();
      if (options.onChange) options.onChange(value);
    }

    // ---- create -------------------------------------------------------------------------

    function fillSources() {
      const source = (branch, text) => { const o = el('option', '', text); o.value = branch; return o; };
      // With no list, the machine takes the repository default for an empty source.
      from.replaceChildren(...(data
        ? [source(data.default, `Repository default (${data.default})`), ...data.branches.filter((b) => b !== data.default).map((b) => source(b, b))]
        : [source('', 'Repository default')]));
    }

    function refuse(text, existing) {
      problem.replaceChildren(el('span', '', text));
      if (existing) {
        const use = button('branch-use', 'Use it');
        use.addEventListener('click', () => { add(existing); select(existing); });
        problem.append(use);
      }
      problem.hidden = false;
    }

    // A branch made or found after the list was read.
    function add(branch) {
      if (data && !data.branches.includes(branch)) data.branches.push(branch);
    }

    function setBusy(on) {
      busy = on;
      // Not `disabled`, which would drop the focus.
      submit.setAttribute('aria-disabled', String(on));
      submit.textContent = on ? 'Creating\u2026' : 'Create';
    }

    function openCreate() {
      creating = true;
      finder.hidden = true;
      form.hidden = false;
      name.value = '';
      fillSources();
      problem.hidden = true;
      setBusy(false);
      renderTrigger();
      name.focus();
    }

    async function send() {
      if (busy) return;
      const seq = ++createSeq;
      const listAt = listSeq;
      const branch = name.value.trim();
      problem.hidden = true;
      setBusy(true);
      let answer;
      try {
        answer = await request('/branches', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ machine, project, name: branch, ...(from.value ? { from: from.value } : {}) }),
        });
      } catch (error) {
        if (seq !== createSeq || listAt !== listSeq) return;
        setBusy(false);
        refuse(`Couldn\u2019t create the branch: ${error.message}`);
        return;
      }
      if (listAt !== listSeq) return;
      if (answer.outcome === 'created') add(answer.name);
      if (seq !== createSeq) return;
      setBusy(false);
      if (answer.outcome === 'created') return select(answer.name);
      refuse(answer.message + (answer.reason ? ` ${answer.reason}` : ''), answer.code === 'exists' ? branch : null);
    }

    // ---- list ---------------------------------------------------------------------------

    // The setting comes with the list; without the list, the settings still name it.
    async function readSetting() {
      try {
        const saved = (await request('/settings')).project_base_branch || {};
        return Object.hasOwn(saved, project) ? saved[project] : null;
      } catch (_) { return null; }
    }

    async function read() {
      const seq = ++listSeq;
      let answer = null, saved = null;
      retry.setAttribute('aria-disabled', 'true');
      try {
        answer = await request('/branches?' + new URLSearchParams({ machine, project }));
        if (!Array.isArray(answer.branches)) answer = null;
      } catch (_) { /* Said below, with Try again. */ }
      if (!answer && useSetting && !fixed) saved = await readSetting();
      if (seq !== listSeq) return;
      const held = document.activeElement === retry;
      data = answer;
      setting = fixed ? options.fallback : answer ? answer.setting || null : saved;
      retry.setAttribute('aria-disabled', 'false');
      offline.hidden = Boolean(answer);
      offlineText.textContent = answer ? '' : 'Other branches couldn\u2019t be loaded. The branch will be checked when you start.';
      if (creating) fillSources();
      render();
      if (held && answer) trigger.focus();
      if (options.onLoad) options.onLoad(data);
    }

    function load(nextMachine, nextProject) {
      machine = nextMachine;
      project = nextProject;
      data = null;
      setting = fixed ? options.fallback : null;
      close(false);
      offline.hidden = true;
      render();
      return read();
    }

    // ---- input --------------------------------------------------------------------------

    trigger.addEventListener('click', () => (panel.hidden ? open() : close(true)));
    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' && panel.hidden) { event.preventDefault(); open(); }
    });
    search.addEventListener('input', () => { active = 0; renderList(); });
    search.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        active += event.key === 'ArrowDown' ? 1 : -1;
        renderList();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (shown[active]) select(shown[active].value);
      }
    });
    createLink.addEventListener('click', openCreate);
    name.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); send(); } });
    submit.addEventListener('click', send);
    cancel.addEventListener('click', () => close(true));
    retry.addEventListener('click', () => { if (retry.getAttribute('aria-disabled') !== 'true') read(); });
    root.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || panel.hidden) return;
      event.preventDefault();
      event.stopPropagation();
      close(true);
    });
    root.addEventListener('focusout', (event) => {
      if (!creating && event.relatedTarget && !root.contains(event.relatedTarget)) close(false);
    });

    render();
    return {
      trigger,
      load,
      get value() { return value; },
      setValue(next) { value = next || null; render(); },
      focus() { trigger.focus(); },
      destroy() { close(false); listSeq++; root.remove(); },
    };
  }

  window.BranchPicker = { create };
})();
