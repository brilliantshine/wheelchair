/* Shared branch picker. The caller loads the list and persists the choice. */
(function () {
  'use strict';
  let serial = 0;
  function create(container, options = {}) {
    const id = `branch-picker-${++serial}`;
    let data = { default: null, setting: null, branches: [] };
    let choice = options.value || null;
    let active = 0;
    container.classList.add('branch-picker');
    container.innerHTML = `<button type="button" class="branch-trigger" aria-expanded="false" aria-controls="${id}-panel"><span></span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><div class="branch-panel" id="${id}-panel" hidden><input type="search" placeholder="Find a branch" aria-label="Find a branch" aria-controls="${id}-list" aria-autocomplete="list" role="combobox" aria-expanded="true"><div id="${id}-list" role="listbox"></div><div class="branch-count hint" aria-live="polite"></div><button type="button" class="branch-create">＋  Create a branch…</button></div>`;
    const trigger = container.querySelector('.branch-trigger');
    const panel = container.querySelector('.branch-panel');
    const search = panel.querySelector('input');
    const list = panel.querySelector('[role=listbox]');
    const count = panel.querySelector('.branch-count');
    let shown = [];
    function render() {
      const base = data.setting || data.default;
      trigger.querySelector('span').textContent = choice || (base ? `Project default (${base})` : 'Project default');
      const names = Array.isArray(data.branches) ? data.branches : [];
      const entries = [{ value: null, text: base ? `Project default (${base})` : 'Project default', missing: !!base && !names.includes(base) }];
      if (choice && !names.includes(choice)) entries.push({ value: choice, text: choice, missing: true });
      for (const name of names) if (name !== base) entries.push({ value: name, text: name });
      const filtered = entries.filter(e => e.text.toLowerCase().includes(search.value.trim().toLowerCase()));
      shown = filtered.slice(0, 5);
      active = Math.max(0, Math.min(active, shown.length - 1));
      list.replaceChildren();
      shown.forEach((entry, i) => {
        const el = document.createElement('div');
        el.id = `${id}-option-${i}`;
        el.setAttribute('role', 'option');
        el.setAttribute('aria-selected', String(entry.value === choice));
        el.className = 'branch-option' + (i === active ? ' active' : '');
        el.textContent = `${entry.value === choice ? '✓  ' : ''}${entry.text}${entry.missing ? ' — no longer on GitHub' : ''}`;
        el.addEventListener('mousedown', e => e.preventDefault());
        el.addEventListener('click', () => select(entry.value));
        list.append(el);
      });
      if (shown.length) search.setAttribute('aria-activedescendant', `${id}-option-${active}`);
      else search.removeAttribute('aria-activedescendant');
      count.textContent = filtered.length > shown.length ? `Showing ${shown.length} of ${filtered.length} branches · Search to find more` : `${filtered.length} results`;
    }
    function setOpen(value) {
      panel.hidden = !value; trigger.setAttribute('aria-expanded', String(value));
      if (value) { search.value = ''; active = 0; render(); search.focus(); }
      else trigger.focus();
    }
    function select(value) { choice = value; render(); setOpen(false); if (options.onChange) options.onChange(choice); }
    trigger.addEventListener('click', () => setOpen(panel.hidden));
    search.addEventListener('input', () => { active = 0; render(); });
    search.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, Math.min(shown.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))); render(); }
      else if (e.key === 'Enter' && shown[active]) { e.preventDefault(); select(shown[active].value); }
    });
    panel.querySelector('.branch-create').addEventListener('click', () => { setOpen(false); if (options.onCreate) options.onCreate(); });
    render();
    return { setData(value) { data = value; render(); }, setValue(value) { choice = value || null; render(); }, getValue() { return choice; }, focus() { trigger.focus(); } };
  }
  window.BranchPicker = { create };
})();
