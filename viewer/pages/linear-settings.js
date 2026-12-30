'use strict';
(() => {
  const common = window.wcLinearCommon, { request, signoutNotice, notice, state } = common;
  let host, h, workspaces = null, timer = null, sequence = 0, returnNotice = false, readError = '', focusKey = null;
  const rows = new Map();
  const row = id => { if (!rows.has(id)) rows.set(id, { busy: false, confirm: false, error: '', message: '', draft: '', editing: false }); return rows.get(id); };
  async function refresh() {
    const seq = ++sequence;
    try { const result = await request(); if (seq !== sequence) return false; for (const item of result.workspaces) if (workspaces && !workspaces.some(previous => previous.id === item.id)) row(item.id).message = ''; workspaces = result.workspaces; readError = ''; draw(); return true; }
    catch (error) { if (!workspaces) { readError = error.message; draw(); } return false; }
  }
  function check() { if (location.hash !== '#linear' || document.visibilityState !== 'visible') return; if (!workspaces) { if (readError) refresh(); return; } for (const w of workspaces) request('/check', 'POST', { workspace_id: w.id }).catch(() => {}); }
  function sync() {
    if (location.hash === '#linear') { if (!timer) timer = common.timer(check); }
    else if (timer) { timer.stop(); timer = null; focusKey = null; for (const r of rows.values()) { r.confirm = false; r.error = ''; r.message = ''; r.editing = false; r.draft = ''; } }
  }
  function button(label, fn, r, cls = '', key = label) { return h('button', { type: 'button', text: label, class: cls, disabled: r.busy, 'data-key': key, onclick: fn }); }
  async function action(w, path, body, done) {
    const r = row(w.id); ++sequence; focusKey = document.activeElement?.dataset.key || null; r.busy = true; r.error = ''; draw();
    try { const result = await request(path, 'POST', body); ++sequence; await done(result); if (path === '/sign-in') return; }
    catch (error) { ++sequence; r.error = error.status === 409 ? 'This changed while you were looking. Check it and confirm again.' : error.message; if (error.status === 409) { await refresh(); const current = workspaces?.find(item => item.id === w.id); if (current && current.state !== 'ended') r.editing = false; if (current) { r.waiting = current.waiting; r.projects = current.projects.map(p => p.key); r.projectViews = current.projects; } } }
    r.busy = false; draw();
  }
  function projectNames(projects, conjunction = false) {
    const counts = new Map(); for (const p of projects) counts.set(p.name, (counts.get(p.name) || 0) + 1);
    const names = projects.map(p => `${p.name}${counts.get(p.name) > 1 ? ` (${p.machine})` : ''}${p.disconnected ? ' (disconnected)' : ''}`);
    return conjunction && names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(', ');
  }
  function drawRow(w) {
    const r = row(w.id), connected = w.projects.filter(p => !p.disconnected), text = notice(w.notice);
    const parts = [h('strong', { text: w.name }), h('div', { text: w.person?.name || 'Sign-in unreadable' }), h('div', { class: `linear-status${w.state === 'connected' ? '' : ' warn'}`, text: state(w) }), h('div', { class: 'hint', text: connected.length ? `Projects: ${projectNames(connected)}` : 'Not used by any project' })];
    if (text) parts.push(h('p', { class: 'linear-notice', role: 'status', text }));
    if (w.state === 'trouble') parts.push(h('p', { text: 'Nothing you need to do. Wheelchair will keep trying.' }));
    if (w.state === 'signing-out') return h('div', { class: 'linear-row' }, ...parts);
    if (r.editing) parts.push(h('label', { for: `client-${w.id}`, text: 'Client ID' }), h('input', { id: `client-${w.id}`, 'data-key': `${w.id}:client`, value: r.draft, oninput: event => { r.draft = event.target.value; } }));
    const reconnect = () => {
      if (w.needs_client_id && !r.editing) { r.editing = true; draw(); return; }
      action(w, '/sign-in', { workspace_id: w.id, ...(r.editing ? { client_id: r.draft } : {}) }, result => { location.assign(result.url); });
    };
    parts.push(h('div', { class: 'linear-actions' }, w.state === 'ended' && button('Reconnect', reconnect, r, 'primary', `${w.id}:reconnect`), button('Sign out', () => { r.confirm = true; focusKey = `${w.id}:cancel`; r.waiting = w.waiting; r.projects = w.projects.map(p => p.key); r.projectViews = w.projects; r.error = ''; draw(); }, r, '', `${w.id}:signout`)));
    if (r.confirm) parts.push(h('div', { class: 'linear-confirm' }, h('h2', { text: `Sign out of ${w.name}?` }), r.projectViews.length > 0 && h('p', { text: `${projectNames(r.projectViews, true)} will lose their connection to this workspace.` }), r.waiting > 0 && h('p', { class: 'linear-notice', text: signoutNotice(w.name, r.waiting) }), h('div', { class: 'linear-actions' }, button('Sign out', () => action(w, '/sign-out', { workspace_id: w.id, waiting: r.waiting, projects: r.projects }, async result => { r.confirm = false; if (!result.revoked) r.message = `Wheelchair no longer has access to ${w.name}, but Linear could not be told. You can remove Wheelchair in Linear’s settings.`; await refresh(); }), r, 'danger', `${w.id}:confirm`), button('Cancel', () => { r.confirm = false; r.error = ''; focusKey = `${w.id}:signout`; draw(); }, r, '', `${w.id}:cancel`))));
    if (w.address_changed) parts.push(h('p', { class: 'linear-notice', text: `Add this return address in Linear: ${w.address_changed.missing.join(', ')}` }), button('I added it', () => action(w, '/addresses', { workspace_id: w.id }, refresh), r));
    if (r.error) parts.push(h('p', { class: 'v-error', role: 'status', text: r.error }));
    if (r.message) parts.push(h('p', { role: 'status', text: r.message }));
    return h('div', { class: 'linear-row' }, ...parts);
  }
  function draw() {
    if (!host?.isConnected) return;
    const active = host.contains(document.activeElement) ? document.activeElement : null, key = focusKey || active?.dataset.key, start = active?.selectionStart, end = active?.selectionEnd;
    const box = h('div', { class: 'linear-box' }, h('h2', { text: 'Signed-in workspaces' }), readError ? h('p', { class: 'v-error', role: 'status', text: readError }) : workspaces?.length ? h('p', { class: 'hint', text: "To sign in to another workspace, open a project's settings." }) : h('p', { text: "No workspaces yet. To sign in, open a project's settings." }));
    if (returnNotice && !workspaces?.some(w => w.notice?.kind === 'start-again')) box.append(h('p', { class: 'linear-notice', role: 'status', text: notice({ kind: 'start-again' }) }));
    for (const w of workspaces || []) box.append(drawRow(w));
    for (const [id, r] of rows) if (r.message && !workspaces?.some(w => w.id === id)) box.append(h('p', { role: 'status', text: r.message }));
    host.replaceChildren(box);
    const target = key && [...host.querySelectorAll('[data-key]')].find(el => el.dataset.key === key && !el.disabled);
    if (target) { target.focus(); if (start != null) target.setSelectionRange(start, end); focusKey = null; }
  }
  document.addEventListener('focusin', event => { if (focusKey && event.target.dataset.key !== focusKey) focusKey = null; });
  window.addEventListener('pageshow', event => { if (event.persisted) { for (const r of rows.values()) r.busy = false; focusKey = null; draw(); } });
  window.addEventListener('hashchange', sync);
  window.wcLinear = { render(helper) { h = helper; host = h('div', {}); returnNotice = sessionStorage.getItem('wc-linear-return') === 'start-again'; sessionStorage.removeItem('wc-linear-return'); queueMicrotask(async () => { await refresh(); sync(); }); return host; }, refresh };
})();
