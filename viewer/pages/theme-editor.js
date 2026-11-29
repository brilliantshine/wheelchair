'use strict';
// Settings → You → Theme. A visit owns the unsaved draft and the preview token; the block's DOM
// is built once and updated in place, so typing and the native color picker keep their focus.
// A visit also holds at most one flow on top of the saved theme: the custom theme creator
// (`creator`) or a pending delete confirmation (`deleteConfirm`).
(() => {
  const palette = window.wcThemePalette, theme = window.wcTheme;
  const ENDPOINT = '/wheelchair/api/settings/theme';
  const MODES = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']];
  const FALLBACK = { mode: 'dark', preset: 'default', accent: null, custom: [] };
  const CONFLICT = 'Theme changed elsewhere. Click Reset to load the latest settings.';
  const CREATOR_CONFLICT = 'Theme changed elsewhere. Click Load latest & retry to keep your draft, or Reset to discard.';
  const DELETED_ELSEWHERE = 'This theme was deleted elsewhere; saving will create a new copy.';
  const EDITED_ELSEWHERE = 'This theme was also edited elsewhere; saving will replace it with your draft.';
  const SINGLE_FLOW = 'Save or reset your preview first.';
  const FULL = 'Maximum of ' + palette.MAX_CUSTOM_THEMES + ' custom themes reached.';
  const CORES = [['bg', 'Background'], ['panel', 'Surface'], ['ink', 'Text'], ['line', 'Border'], ['accent', 'Accent']];
  const VARIANTS = [['dark', 'Dark'], ['light', 'Light']];
  const PREVIEW_VARS = ['--bg', '--panel', '--line', '--ink', '--dim', '--accent', '--accent-ink'];
  // Only ever shown on the page, so it cannot collide with a saved theme.
  const PREVIEW_ID = 'custom-preview';
  let visit = null, generation = 0, view = null;

  function h(tag, props, ...kids) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    node.append(...kids.flat());
    return node;
  }

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const pick = (m) => (m ? { mode: m.mode, preset: m.preset, accent: m.accent, custom: clone(m.custom || []) } : null);
  const isClean = (v) => !v.dirty && !v.deleteConfirm && !v.conflict;
  const prefersLight = () => theme.current().prefersLight;
  const resolvedMode = (draft) => (draft.mode === 'system' ? (prefersLight() ? 'light' : 'dark') : draft.mode);

  function ensureVisit() {
    if (!visit) visit = { generation: ++generation, dirty: false, baseRevision: null, baseSaved: null, op: 0, saving: false, token: null, draft: null, hexText: null, hexError: false, conflict: false, error: '', status: '', creator: null, deleteConfirm: null, shownLight: false };
    return visit;
  }

  // A clean visit mirrors the saved theme: draft and revision always from the same snapshot.
  function adopt(v) {
    if (!isClean(v)) return;
    const m = theme.current().metadata;
    if (!m) return;
    if (v.draft && v.baseRevision !== m.revision) v.status = '';
    v.draft = pick(m);
    v.baseSaved = pick(m);
    v.baseRevision = m.revision;
  }

  function discard() {
    const v = visit;
    visit = null;
    if (!v) return;
    v.op++;
    v.creator = null;
    v.deleteConfirm = null;
    if (v.token) theme.release(v.token);
  }

  // Every control goes through here. `hex` is the typed text, when the hex field made the change.
  function edit(change, { hex, keepHex = false } = {}) {
    const v = ensureVisit();
    adopt(v);
    if (v.saving || v.creator || v.deleteConfirm || !v.draft) return;
    const next = { ...v.draft, ...change };
    const same = ['mode', 'preset', 'accent'].every((key) => next[key] === v.draft[key]);
    // Choosing what is already saved is not an edit; typing in the hex field always is.
    if (!v.dirty && same && hex === undefined) return;
    if (!v.dirty) { v.dirty = true; v.token = theme.acquire(); }
    v.draft = next;
    if (hex !== undefined) { v.hexText = hex; v.hexError = !palette.parseHexColor(hex); }
    else if (!keepHex) { v.hexText = null; v.hexError = false; }
    v.status = '';
    v.error = '';
    theme.preview(v.token, clone(next));
    update();
  }

  function reset() {
    discard();
    theme.refresh();
    update();
  }

  // One write at a time per visit. Returns null when the visit that asked is gone: a saved
  // theme still applies everywhere, and no editor is touched.
  async function put(v, payload) {
    const op = ++v.op;
    v.saving = true; v.error = ''; v.status = '';
    update();
    let response = null, body = null;
    try {
      response = await fetch(ENDPOINT, { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
      body = await response.json();
    } catch {}
    const saved = response?.status === 200 && Boolean(body);
    if (visit !== v || op !== v.op) { if (saved) theme.applySaved(body); return null; }
    v.saving = false;
    return { saved, conflict: response?.status === 409, body, reason: body?.error || body?.detail };
  }

  // The visit is clean again: drop its preview and mirror the saved theme.
  function settle(v, status) {
    if (v.token) theme.release(v.token);
    Object.assign(v, { dirty: false, token: null, draft: null, hexText: null, hexError: false, conflict: false, error: '', creator: null, deleteConfirm: null });
    adopt(v);
    v.status = status;
  }

  async function save() {
    const v = visit;
    if (!v || !v.dirty || v.creator || v.saving || v.hexError || v.conflict) return;
    // The outer card never changes `custom`; leaving it out keeps whatever the hub holds.
    const { mode, preset, accent } = v.draft;
    const result = await put(v, { mode, preset, accent, revision: v.baseRevision });
    if (!result) return;
    if (result.saved) {
      theme.applySaved(result.body);
      settle(v, 'Saved');
    } else if (result.conflict) {
      if (result.body) theme.applySaved(result.body);
      v.conflict = true;
    } else {
      v.error = result.reason || "Couldn't save theme";
    }
    update();
  }

  // ---- delete ----

  function askDelete(id) {
    const v = ensureVisit();
    adopt(v);
    if (v.saving || v.creator || !isClean(v) || !v.draft) return;
    const item = v.baseSaved.custom.find((entry) => entry.id === id);
    if (!item) return;
    v.deleteConfirm = { id, name: item.name, baseRevision: v.baseRevision, baseSaved: clone(v.baseSaved) };
    v.error = ''; v.status = '';
    update();
  }

  function cancelDelete() {
    const v = visit;
    if (!v || !v.deleteConfirm || v.saving) return;
    v.deleteConfirm = null;
    v.error = '';
    adopt(v);
    update();
  }

  async function confirmDelete() {
    const v = visit;
    if (!v || !v.deleteConfirm || v.saving) return;
    const { id, baseSaved, baseRevision } = v.deleteConfirm;
    const active = baseSaved.preset === id;
    const result = await put(v, { mode: baseSaved.mode, preset: active ? 'default' : baseSaved.preset, accent: active ? null : baseSaved.accent, custom: baseSaved.custom.filter((entry) => entry.id !== id), revision: baseRevision });
    if (!result) return;
    if (result.saved) {
      theme.applySaved(result.body);
      settle(v, 'Deleted');
    } else if (result.conflict) {
      if (result.body) theme.applySaved(result.body);
      v.deleteConfirm = null;
      v.conflict = true;
    } else {
      v.error = result.reason || "Couldn't delete theme";
    }
    update();
  }

  // ---- creator ----

  const nameProblem = (name) => (/[\u0000-\u001f\u007f]/.test(name) ? 'Remove control characters from the name.'
    : !name.trim() ? 'Enter a theme name.' : name.trim().length > 40 ? 'Use 40 characters or fewer.' : '');
  const hasHexError = (c) => VARIANTS.some(([variant]) => Object.values(c.hexError[variant]).some(Boolean));

  function uniqueId(name, custom) {
    const slug = (name.toLowerCase().match(/[a-z0-9]+/g) || []).join('-').slice(0, 22).replace(/-+$/, '') || 'theme';
    const taken = new Set(custom.map((entry) => entry.id));
    let id = 'custom-' + slug;
    for (let n = 2; taken.has(id); n++) {
      const suffix = '-' + n;
      // CUSTOM_ID_RE allows 25 characters after the prefix.
      id = 'custom-' + slug.slice(0, 25 - suffix.length).replace(/-+$/, '') + suffix;
    }
    return id;
  }

  // The creator's palette as a one-theme setting, so only the page preview ever sees it.
  function creatorTheme(c) {
    const id = c.editingId || PREVIEW_ID;
    return { mode: c.variant, preset: id, accent: null, custom: [{ id, name: c.name.trim() || 'Preview', dark: { ...c.dark }, light: { ...c.light } }] };
  }

  function fillFrom(c, presetId, custom) {
    c.basePreset = presetId;
    for (const [variant] of VARIANTS) {
      c[variant] = palette.extractCoreColors(presetId, custom, variant);
      c.hexText[variant] = {};
      c.hexError[variant] = {};
    }
  }

  function openCreator(editingId) {
    const v = ensureVisit();
    adopt(v);
    if (v.saving || v.creator || !isClean(v) || !v.draft) return;
    const entry = editingId === null ? null : v.baseSaved.custom.find((item) => item.id === editingId);
    if (entry === undefined) return;
    if (!entry && v.baseSaved.custom.length >= palette.MAX_CUSTOM_THEMES) return;
    const c = { mode: entry ? 'edit' : 'create', editingId, name: entry ? entry.name : '', basePreset: '', variant: resolvedMode(v.draft), dark: null, light: null,
      hexText: { dark: {}, light: {} }, hexError: { dark: {}, light: {} }, conflictNotice: '', nameTouched: false, opened: entry ? clone(entry) : null };
    if (entry) { c.dark = { ...entry.dark }; c.light = { ...entry.light }; }
    else fillFrom(c, v.baseSaved.preset, v.baseSaved.custom);
    v.dirty = true;
    v.deleteConfirm = null;
    v.token = theme.acquire();
    v.creator = c;
    v.error = ''; v.status = '';
    theme.preview(v.token, creatorTheme(c));
    update();
    // On a phone the creator moves to the top of the card, far from the button that opened it.
    view.creator?.row.scrollIntoView({ block: 'nearest' });
  }

  // Every creator control goes through here.
  function change(apply) {
    const v = visit;
    if (!v?.creator || v.saving) return;
    apply(v.creator, v);
    if (!v.conflict) v.error = '';
    theme.preview(v.token, creatorTheme(v.creator));
    update();
  }

  function cancelCreator() {
    const v = visit;
    if (!v?.creator || v.saving) return;
    settle(v, '');
    update();
  }

  // After a 409: keep the draft, move it onto the revision that beat it.
  function retryLatest() {
    const v = visit;
    const m = theme.current().metadata;
    if (!v?.creator || v.saving || !v.conflict || !m) return;
    const c = v.creator;
    v.baseRevision = m.revision;
    v.baseSaved = pick(m);
    v.draft = pick(m);
    v.conflict = false;
    v.error = '';
    if (c.mode === 'edit') {
      const latest = v.baseSaved.custom.find((entry) => entry.id === c.editingId);
      if (!latest) {
        c.mode = 'create';
        c.editingId = null;
        c.basePreset = '';
        c.conflictNotice = DELETED_ELSEWHERE;
      } else {
        const same = latest.name === c.opened.name && VARIANTS.every(([variant]) => CORES.every(([key]) => latest[variant][key] === c.opened[variant][key]));
        c.conflictNotice = same ? '' : EDITED_ELSEWHERE;
      }
    }
    theme.preview(v.token, creatorTheme(c));
    update();
  }

  async function saveCreator() {
    const v = visit;
    if (!v?.creator || v.saving || v.conflict) return;
    const c = v.creator;
    if (nameProblem(c.name)) { c.nameTouched = true; update(); return; }
    if (hasHexError(c)) return;
    const base = v.baseSaved;
    const name = c.name.trim();
    const id = c.mode === 'edit' ? c.editingId : uniqueId(name, base.custom);
    const entry = { id, name, dark: { ...c.dark }, light: { ...c.light } };
    let payload;
    if (c.mode === 'edit') {
      const old = base.custom.find((item) => item.id === id);
      // A new accent on the active theme must not stay hidden behind the quick override.
      const accentChanged = VARIANTS.some(([variant]) => old[variant].accent !== entry[variant].accent);
      payload = { mode: base.mode, preset: base.preset, accent: base.preset === id && accentChanged ? null : base.accent, custom: base.custom.map((item) => (item.id === id ? entry : item)) };
    } else {
      payload = { mode: base.mode, preset: id, accent: null, custom: [...base.custom, entry] };
    }
    const result = await put(v, { ...payload, revision: v.baseRevision });
    if (!result) return;
    if (result.saved) {
      theme.applySaved(result.body);
      settle(v, 'Saved');
    } else if (result.conflict) {
      if (result.body) theme.applySaved(result.body);
      v.conflict = true;
    } else {
      v.error = result.reason || "Couldn't save theme";
    }
    update();
  }

  function buildCreator(c) {
    const title = h('h3');
    const name = h('input', { type: 'text', class: 'theme-name', maxlength: '40', autocomplete: 'off', 'aria-label': 'Theme name' });
    name.addEventListener('input', () => change((draft) => { draft.name = name.value; draft.nameTouched = true; }));
    name.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); saveCreator(); } });
    const nameError = h('p', { class: 'inline-err', role: 'alert' });
    const start = h('select', { class: 'theme-start', 'aria-label': 'Start from preset' });
    start.addEventListener('change', () => change((draft, v) => fillFrom(draft, start.value, v.draft.custom)));
    const startField = h('div', { class: 'theme-field' }, h('span', { class: 'theme-field-label', text: 'Start from preset' }), start);
    const variants = VARIANTS.map(([id, label]) => h('button', { type: 'button', 'data-variant': id, text: label, onclick: () => change((draft) => { draft.variant = id; }) }));
    const pickers = CORES.map(([key, label]) => {
      const color = h('input', { type: 'color', class: 'theme-color', 'aria-label': 'Choose ' + label + ' color' });
      color.addEventListener('input', () => change((draft) => {
        draft[draft.variant][key] = color.value.toLowerCase();
        delete draft.hexText[draft.variant][key];
        delete draft.hexError[draft.variant][key];
      }));
      const text = h('input', { type: 'text', class: 'theme-hex', 'aria-label': label + ' hex', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: '9' });
      text.addEventListener('input', () => change((draft) => {
        const parsed = palette.parseHexColor(text.value);
        draft.hexText[draft.variant][key] = text.value;
        draft.hexError[draft.variant][key] = !parsed;
        // An unfinished value keeps the last valid color on the page.
        if (parsed) draft[draft.variant][key] = parsed;
      }));
      const contrast = h('p', { class: 'theme-contrast' });
      const error = h('p', { class: 'inline-err', role: 'alert', text: 'Enter a 3- or 6-digit hex color.' });
      const root = h('div', { class: 'theme-picker', 'data-core': key },
        h('span', { class: 'theme-field-label', text: label }), h('div', { class: 'theme-picker-controls' }, color, text), contrast, error);
      return { key, root, color, text, contrast, error };
    });
    const preview = h('div', { class: 'theme-creator-preview' },
      h('div', { class: 'theme-preview-card' }, h('strong', { text: 'Preview card' }), h('span', { text: 'Muted text and border' })),
      h('span', { class: 'theme-preview-button', text: 'Accent button' }));
    const notice = h('p', { class: 'theme-notice', role: 'note' });
    const error = h('p', { class: 'inline-err', role: 'alert' });
    const cancel = h('button', { type: 'button', text: 'Cancel', onclick: cancelCreator });
    const retry = h('button', { type: 'button', text: 'Load latest & retry', onclick: retryLatest });
    const submit = h('button', { type: 'button', class: 'primary', text: 'Save theme', onclick: saveCreator });

    const row = h('div', { class: 'theme-creator-row' },
      h('div', { class: 'theme-creator', role: 'group', 'aria-label': 'Custom theme creator' },
        h('div', { class: 'theme-creator-head' }, title, h('span', { class: 'hint', text: 'Previewing on this page' })),
        h('div', { class: 'theme-fields' },
          h('div', { class: 'theme-field' }, h('span', { class: 'theme-field-label', text: 'Theme name' }), name, nameError),
          startField),
        h('div', { class: 'theme-palette-head' },
          h('div', {}, h('h3', { text: 'Palette' }), h('span', { class: 'hint', text: 'Edit each variant separately.' })),
          h('div', { class: 'theme-modes theme-variants', role: 'group', 'aria-label': 'Palette variant' }, variants)),
        h('div', { class: 'theme-pickers' }, pickers.map((picker) => picker.root)),
        preview, notice, error,
        h('div', { class: 'theme-creator-actions' }, h('span', { class: 'hint', text: 'Other colors are derived automatically.' }), cancel, retry, submit)));
    return { of: c, row, title, name, nameError, start, startField, startOptions: '', variants, pickers, preview, notice, error, cancel, retry, submit };
  }

  function updateCreator(v, problem) {
    const c = v.creator;
    if (view.creator && view.creator.of !== c) { view.creator.row.remove(); view.creator = null; }
    if (!c) return;
    if (!view.creator) {
      view.creator = buildCreator(c);
      view.actions.before(view.creator.row);
    }
    const ui = view.creator;
    const saving = v.saving;
    ui.title.textContent = c.mode === 'edit' ? 'Edit custom theme' : 'New custom theme';
    if (ui.name.value !== c.name) ui.name.value = c.name;
    const badName = nameProblem(c.name);
    ui.nameError.textContent = badName;
    ui.nameError.hidden = !(badName && c.nameTouched);
    ui.name.setAttribute('aria-invalid', String(!ui.nameError.hidden));

    ui.startField.hidden = c.mode !== 'create';
    const options = [...(c.basePreset ? [] : [['', 'Keep current colors']]), ...palette.PRESETS.map((p) => [p.id, p.label]), ...v.draft.custom.map((item) => [item.id, item.name])];
    const signature = JSON.stringify(options);
    if (signature !== ui.startOptions) {
      ui.startOptions = signature;
      ui.start.replaceChildren(...options.map(([value, label]) => h('option', { value, text: label })));
    }
    ui.start.value = c.basePreset;

    for (const button of ui.variants) button.setAttribute('aria-pressed', String(button.dataset.variant === c.variant));
    const core = c[c.variant];
    const { bgInk, panelInk, warnings } = palette.evaluateCustomContrast(core);
    // Rounded down, so a failing ratio never reads as the passing one.
    const low = (ratio) => '△ Low contrast (' + (Math.floor(ratio * 10) / 10).toFixed(1) + ':1)';
    const lines = {
      bg: [warnings.bg, warnings.bg ? low(bgInk) : '✓ Good contrast'],
      panel: [warnings.panel, warnings.panel ? low(panelInk) : '✓ Good contrast'],
      ink: [warnings.ink, warnings.ink ? '△ Low contrast' : '✓ Readable'],
      line: [warnings.line, warnings.line ? '△ Subtle border' : '✓ Good contrast'],
      accent: [false, '✓ Readable'],
    };
    for (const picker of ui.pickers) {
      const { key } = picker;
      if (picker.color.value !== core[key]) picker.color.value = core[key];
      const text = c.hexText[c.variant][key] ?? core[key];
      if (picker.text.value !== text) picker.text.value = text;
      const bad = Boolean(c.hexError[c.variant][key]);
      picker.text.setAttribute('aria-invalid', String(bad));
      picker.error.hidden = !bad;
      picker.contrast.textContent = lines[key][1];
      picker.contrast.classList.toggle('low', lines[key][0]);
    }
    const { vars } = palette.resolveTheme(creatorTheme(c), false);
    for (const name of PREVIEW_VARS) ui.preview.style.setProperty(name, vars[name]);

    ui.notice.textContent = c.conflictNotice;
    ui.notice.hidden = !c.conflictNotice;
    ui.error.textContent = problem;
    ui.error.hidden = !problem;
    ui.retry.hidden = !v.conflict;
    for (const control of ui.row.querySelectorAll('button, input, select')) control.disabled = saving;
    ui.submit.disabled = saving || v.conflict || Boolean(badName) || hasHexError(c);
  }

  // ---- custom theme tiles ----

  function buildTile(item) {
    const bar = h('span', { class: 'theme-bar', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
    const select = h('button', { type: 'button', class: 'theme-custom-pick', onclick: () => edit({ preset: item.id, accent: null }) },
      bar, h('span', { class: 'theme-check', 'aria-hidden': 'true', text: '✓' }), h('span', { class: 'theme-custom-name', text: item.name }));
    const action = (label, run) => h('button', { type: 'button', class: 'theme-link', text: label, title: label + ' ' + item.name, onclick: (event) => { event.stopPropagation(); run(item.id); } });
    const modify = action('Edit', openCreator), remove = action('Delete', askDelete);
    const root = h('div', { class: 'theme-custom', 'data-theme-id': item.id }, select, h('div', { class: 'theme-custom-actions' }, modify, remove));
    return { id: item.id, root, bar, select, modify, remove };
  }

  function updateCustoms(v, draft, locked) {
    // Tiles are rebuilt only when the list or a name changes, so a click keeps its focus.
    const signature = JSON.stringify(draft.custom.map((item) => [item.id, item.name]));
    if (signature !== view.tileSignature) {
      view.tileSignature = signature;
      view.tiles = draft.custom.map(buildTile);
      view.grid.replaceChildren(...view.tiles.map((tile) => tile.root), view.add);
    }
    const mode = resolvedMode(draft);
    const flowLocked = locked || v.dirty || v.conflict;
    const full = draft.custom.length >= palette.MAX_CUSTOM_THEMES;
    view.tiles.forEach((tile, index) => {
      const core = draft.custom[index][mode];
      tile.bar.children[0].style.background = core.bg;
      tile.bar.children[1].style.background = core.accent;
      tile.bar.children[2].style.background = core.panel;
      const selected = draft.preset === tile.id;
      tile.root.classList.toggle('selected', selected);
      tile.select.setAttribute('aria-pressed', String(selected));
      tile.select.disabled = locked;
      tile.modify.disabled = flowLocked;
      tile.remove.disabled = flowLocked;
    });
    view.add.disabled = flowLocked || full;
    const hint = v.dirty && !v.creator ? SINGLE_FLOW : full ? FULL : '';
    view.customHint.textContent = hint;
    view.customHint.hidden = !hint;

    const pending = v.deleteConfirm;
    view.confirm.hidden = !pending;
    view.confirmText.textContent = pending ? 'Delete "' + pending.name + '"?' : '';
    view.confirmError.textContent = pending ? v.error : '';
    view.confirmError.hidden = !(pending && v.error);
    view.deleteConfirm.disabled = v.saving;
    view.deleteCancel.disabled = v.saving;
  }

  // Colors that make the card unreadable are replaced on the card alone (settings.css).
  function safeguard() {
    if (!view) return;
    const style = document.documentElement.style;
    const [bg, panel, ink] = ['--bg', '--panel', '--ink'].map((name) => style.getPropertyValue(name).trim());
    view.box.classList.toggle('theme-low-contrast', Boolean(bg && panel && ink) && (palette.contrast(bg, ink) < 3 || palette.contrast(panel, ink) < 3));
  }

  function build() {
    const row = (title, line, ...content) => h('div', { class: 'theme-row' },
      h('div', { class: 'theme-label' }, title, h('span', { class: 'hint', text: line })),
      h('div', { class: 'theme-content' }, content));

    const modes = MODES.map(([id, label]) => h('button', { type: 'button', 'data-mode': id, text: label, onclick: () => edit({ mode: id }, { keepHex: true }) }));
    const presets = palette.PRESETS.map((preset) => {
      const bar = h('span', { class: 'theme-bar', 'aria-hidden': 'true' }, h('i'), h('i'));
      bar.style.background = preset.swatches[0];
      bar.children[0].style.background = preset.swatches[1];
      bar.children[1].style.background = preset.swatches[2];
      return h('button', { type: 'button', class: 'theme-preset', 'data-preset': preset.id, onclick: () => edit({ preset: preset.id }, { keepHex: true }) },
        bar, h('span', { class: 'theme-check', 'aria-hidden': 'true', text: '✓' }), h('span', { class: 'theme-preset-name', text: preset.label }));
    });
    const color = h('input', { type: 'color', class: 'theme-color', 'aria-label': 'Accent color' });
    color.addEventListener('input', () => edit({ accent: color.value.toLowerCase() }));
    const hex = h('input', { type: 'text', class: 'theme-hex', 'aria-label': 'Accent hex color', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: '9' });
    hex.addEventListener('input', () => {
      const parsed = palette.parseHexColor(hex.value);
      edit(parsed ? { accent: parsed } : {}, { hex: hex.value });
    });
    const quick = palette.QUICK_ACCENTS.map((accent) => {
      const button = h('button', { type: 'button', class: 'theme-swatch', 'data-accent': accent, 'aria-label': 'Use accent ' + accent, title: accent, onclick: () => edit({ accent }) });
      button.style.background = accent;
      return button;
    });
    const hexError = h('p', { class: 'inline-err', role: 'alert', text: 'Enter a 3- or 6-digit hex color, like #10b981.' });
    const toPreset = h('button', { type: 'button', class: 'theme-link', text: 'Reset to preset', onclick: () => edit({ accent: null }) });
    const toDefault = h('button', { type: 'button', class: 'theme-link', text: 'Reset to default', onclick: () => edit({ preset: 'default', accent: null }) });
    const status = h('p', { class: 'hint theme-status', role: 'status' });
    const error = h('p', { class: 'inline-err', role: 'alert' });
    const undo = h('button', { type: 'button', text: 'Reset', onclick: reset });
    const submit = h('button', { type: 'button', class: 'primary', text: 'Save theme', onclick: save });

    const add = h('button', { type: 'button', class: 'theme-new', text: '+ New theme', onclick: () => openCreator(null) });
    const grid = h('div', { class: 'theme-customs', role: 'group', 'aria-label': 'Custom themes' }, add);
    const customHint = h('p', { class: 'hint theme-customs-hint' });
    const confirmText = h('span', { class: 'theme-confirm-text' });
    const confirmError = h('p', { class: 'inline-err', role: 'alert' });
    const deleteConfirm = h('button', { type: 'button', class: 'danger', text: 'Confirm delete', onclick: confirmDelete });
    const deleteCancel = h('button', { type: 'button', text: 'Cancel', onclick: cancelDelete });
    const confirm = h('div', { class: 'theme-confirm', role: 'group', 'aria-label': 'Confirm theme deletion' }, confirmText, deleteConfirm, deleteCancel, confirmError);
    const actions = h('div', { class: 'theme-actions' }, h('div', { class: 'theme-message' }, status, error), undo, submit);

    const box = h('div', { class: 'box theme-box' },
      row('Color mode', 'Choose light, dark, or follow your system.', h('div', { class: 'theme-modes', role: 'group', 'aria-label': 'Color mode' }, modes)),
      row('Theme preset', 'A coordinated starting palette.', h('div', { class: 'theme-presets', role: 'group', 'aria-label': 'Theme preset' }, presets)),
      row('Accent color', 'Fine-tune the active theme\'s accent.',
        h('div', { class: 'theme-accent' }, color, hex, h('div', { class: 'theme-swatches', role: 'group', 'aria-label': 'Quick accents' }, quick)),
        hexError,
        h('div', { class: 'theme-resets' }, toPreset, toDefault)),
      row('Custom themes', 'Your saved palettes.', grid, customHint, confirm),
      actions);
    const root = h('div', { class: 'theme-editor' },
      h('div', { class: 'theme-head' }, h('h2', { text: 'Theme' }), h('span', { class: 'hint', text: 'Choose colors for Wheelchair across your devices.' })),
      box);
    return { root, box, modes, presets, color, hex, quick, hexError, toPreset, toDefault, status, error, undo, submit, actions,
      add, grid, customHint, confirm, confirmText, confirmError, deleteConfirm, deleteCancel, tiles: [], tileSignature: null, creator: null };
  }

  function update() {
    if (!view) return;
    const v = ensureVisit();
    adopt(v);
    const state = theme.current();
    const draft = v.draft || FALLBACK;
    v.shownLight = state.prefersLight;
    const accent = draft.accent || palette.extractCoreColors(draft.preset, draft.custom, resolvedMode(draft)).accent;
    const locked = v.saving || !v.draft || Boolean(v.creator) || Boolean(v.deleteConfirm);
    for (const button of view.modes) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === draft.mode));
      button.disabled = locked;
    }
    for (const button of view.presets) {
      button.setAttribute('aria-pressed', String(button.dataset.preset === draft.preset));
      button.disabled = locked;
    }
    for (const button of view.quick) button.disabled = locked;
    view.color.value = accent;
    view.color.disabled = locked;
    const text = v.hexText ?? accent;
    if (view.hex.value !== text) view.hex.value = text;
    view.hex.disabled = locked;
    view.hex.setAttribute('aria-invalid', String(v.hexError));
    view.hexError.hidden = !v.hexError;
    view.toPreset.disabled = locked || draft.accent === null;
    view.toDefault.disabled = locked || (draft.preset === 'default' && draft.accent === null);
    updateCustoms(v, draft, locked);
    const problem = v.conflict ? (v.creator ? CREATOR_CONFLICT : CONFLICT) : v.error || (v.draft ? '' : state.error);
    // The open creator or delete confirmation shows its own problem next to its buttons.
    const outer = v.creator || v.deleteConfirm ? '' : problem;
    view.error.textContent = outer;
    view.error.hidden = !outer;
    view.status.textContent = outer ? '' : v.saving ? 'Saving…' : v.creator ? 'Changes preview on this page.'
      : v.dirty ? 'Previewing on this page · Save to apply across devices' : v.draft ? v.status : 'Loading theme…';
    view.undo.disabled = v.saving || !(v.dirty || v.conflict || v.deleteConfirm);
    view.submit.disabled = locked || !v.dirty || v.hexError || v.conflict;
    // Two "Save theme" buttons would read as the same action while the creator is open.
    view.submit.textContent = v.creator ? 'Save' : 'Save theme';
    updateCreator(v, v.creator ? problem : '');
    safeguard();
  }

  // One node per mount, matching the other Settings blocks.
  function render() {
    view = build();
    update();
    return view.root;
  }

  // An unchanged poll leaves a clean editor alone; unsaved work ignores every saved change, and
  // only follows the OS color scheme for what it displays.
  let seen = '';
  theme.subscribe((state) => {
    if (!view?.root.isConnected) return;
    if (visit && !isClean(visit)) {
      if (!visit.creator && visit.draft?.mode === 'system' && state.prefersLight !== visit.shownLight) update();
      return;
    }
    const signature = JSON.stringify([state.metadata, state.metadata ? '' : state.error, state.prefersLight]);
    if (signature === seen) return;
    seen = signature;
    update();
  });
  window.addEventListener('wc-theme-change', safeguard);
  // A page restored from the back-forward cache still shows the DOM of the discarded draft.
  window.addEventListener('pageshow', () => { if (view?.root.isConnected) update(); });

  window.wcThemeEditor = { render, discard };
})();
