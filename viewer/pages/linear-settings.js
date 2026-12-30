'use strict';
(() => {
  const base = '/wheelchair/api/settings/linear';
  let status = null, host = null, h = null, editing = false, confirming = false;
  let busy = false, error = '', message = '', shownWaiting = 0, timer = null, draft = '';
  let previousFocus = null, generation = 0, readSequence = 0, errorFor = '';
  function applyStatus(next) {
    status = next;
    if (!['connected', 'trouble', 'ended'].includes(next.state)) confirming = false;
    if (['connected', 'trouble'].includes(next.state)) editing = false;
    if (!['signed-out', 'setup'].includes(next.state)) message = '';
  }
  async function request(path = '', method = 'GET', body) {
    let response;
    try { response = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    catch { throw new Error('Could not reach the hub.'); }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) { const e = new Error(result?.detail || (response.status >= 500 || response.ok ? 'Could not reach the hub.' : 'Could not complete the request.')); e.status = response.status; e.body = result; throw e; }
    return result;
  }
  async function refresh() {
    const before = generation, sequence = ++readSequence;
    try {
      const result = await request();
      if (before !== generation || sequence !== readSequence) return false;
      applyStatus(result); if (errorFor === 'read') { error = ''; errorFor = ''; } draw(); return true;
    } catch (e) { if (before === generation && sequence === readSequence && !status) { error = e.message; errorFor = 'read'; draw(); } return false; }
  }
  async function action(path, method, body, done) {
    const actionGeneration = ++generation; busy = true; error = ''; errorFor = body?.addresses_added ? '/address' : path; if (path === '/sign-in') message = ''; draw();
    try { const result = await request(path, method, body); if (actionGeneration !== generation) return; if (done) done(result); else applyStatus(result); }
    catch (e) {
      if (actionGeneration !== generation) return;
      if (path === '/sign-out' && e.status === 409 && Number.isSafeInteger(e.body?.waiting)) { shownWaiting = e.body.waiting; error = 'The number of waiting posts changed. Please confirm again.'; }
      else error = e.message;
      if (path === '/registration' && body?.client_id !== undefined && e.status === 400) draft = '';
    }
    generation += 1; if (path !== '/sign-in' || error) busy = false; draw();
  }
  function button(text, click, cls = '', key = text) { return h('button', { type: 'button', class: cls, text, 'data-key': key, disabled: busy, onclick: click }); }
  function errorAt(key) { return error && errorFor === key ? h('p', { class: 'v-error', role: 'status', text: error }) : null; }
  function count(n) { return `${n} ${n === 1 ? 'post is' : 'posts are'} still waiting`; }
  function notice(n) {
    if (!n) return null;
    const words = {
      unfinished: "Sign-in isn't finished. If Linear says a workspace admin has to approve the app, ask one, then sign in again.",
      cancelled: 'Sign-in was cancelled. You can try again.',
      refused: 'Sign-in wasn’t approved. Try again, or ask a workspace admin for help.',
      'start-again': 'Sign-in could not be completed. Please start again.',
      'different-account': `${n.person?.name || 'Another person'} in ${n.workspace?.name || 'another workspace'} cannot be connected while ${count(status.waiting_writes)} for ${status.person?.name || 'the earlier person'} in ${status.workspace?.name || 'the earlier workspace'}. Sign in as the earlier person or sign out first to drop the waiting posts.`,
    };
    return h('p', { class: 'linear-notice', role: 'status', text: words[n.kind] || '' });
  }
  function registration() {
    const save = () => action('/registration', 'PUT', { client_id: draft }, result => { draft = ''; applyStatus(result); editing = false; });
    const input = h('input', { id: 'linear-client-id', 'data-key': 'client-id', placeholder: 'Paste client ID', autocomplete: 'off', value: draft, oninput: event => { draft = event.target.value; }, onkeydown: event => { if (event.key === 'Enter' && !busy) { event.preventDefault(); save(); } } });
    return [h('h2', { text: status.state === 'setup' ? 'Set up Linear' : 'Change client ID' }),
      h('p', { text: 'Register wheelchair with your Linear workspace once, then sign in.' }),
      h('ol', { class: 'linear-steps' }, h('li', {}, h('a', { href: status.registration_url, target: '_blank', rel: 'noopener noreferrer', 'data-key': 'registration-link', text: 'Open the prefilled Linear app form ↗' }), ' and save it in Linear.'), h('li', { text: 'Copy the client ID from Linear and paste it here.' })),
      h('p', { class: 'hint', text: 'Only a workspace admin can register the app. If you’re not an admin, ask one to save the form and send you the client ID.' }),
      h('p', { class: 'hint', text: 'Return addresses:' }), h('ul', { class: 'linear-addresses' }, (status.addresses || []).map(address => h('li', { text: address }))),
      h('label', { for: 'linear-client-id', text: 'Client ID' }), input,
      errorAt('/registration'), h('div', { class: 'linear-actions' }, button('Save', save, 'primary'), editing && button('Cancel', () => { editing = false; draft = ''; error = ''; draw(); }, '', 'cancel-edit'))];
  }
  function account() {
    const state = status.state;
    const text = state === 'connected' ? '● Connected' : state === 'trouble' ? '● Linear is unreachable' : '● Sign-in ended';
    return [h('h2', { text: state === 'signed-out' ? 'Sign in to Linear' : 'Linear account' }), state === 'signed-out' ? h('p', { text: 'Agent posts appear from your Linear account, with a short line saying an agent wrote them.' }) : h('p', { class: state === 'connected' ? 'linear-status' : 'linear-status warn', text }),
      (state === 'signed-out' || state === 'ended') && notice(status.notice),
      state === 'signed-out' && !status.notice && h('p', { class: 'hint', text: 'One workspace can be connected to this wheelchair install. Sign in opens Linear in your browser and brings you back here.' }),
      status.person && h('div', { class: 'linear-identity' }, h('strong', { text: status.person.name }), h('span', { text: `${status.workspace?.name || ''} · Linear workspace` })),
      state === 'connected' && !confirming && h('p', { class: 'hint', text: 'Your sign-in renews itself. Agent posts appear from your account with a short line saying an agent wrote them.' }),
      state === 'trouble' && h('p', { text: 'Nothing you need to do. wheelchair will keep trying.' }),
      state === 'ended' && status.client_id && h('p', { text: 'Reconnect to let wheelchair use Linear again.' }),
      !confirming && h('div', { class: 'linear-actions' }, (state === 'signed-out' || state === 'ended') && status.client_id && button(state === 'ended' ? 'Reconnect' : 'Sign in', () => action('/sign-in', 'POST', {}, result => location.assign(result.url)), 'primary'),
        (state === 'signed-out' || (state === 'ended' && status.client_id)) && button('Change client ID', () => { editing = true; draw(); }, 'linear-link'),
        (state === 'connected' || state === 'trouble' || state === 'ended') && !confirming && button('Sign out', () => { confirming = true; shownWaiting = status.waiting_writes; draw('cancel-signout'); }, '', 'open-signout')),
      !confirming && errorAt('/sign-in'),
      confirming && h('div', { class: 'linear-confirm' }, h('h2', { text: 'Sign out of Linear?' }), h('p', { text: 'wheelchair will lose access to this workspace and stop reading and posting to Linear.' }), shownWaiting > 0 && h('p', { text: `${count(shownWaiting)} to go to Linear. Signing out drops ${shownWaiting === 1 ? 'it' : 'them'}.` }), h('div', { class: 'linear-actions' }, button('Sign out', () => action('/sign-out', 'POST', { waiting: shownWaiting }, result => { applyStatus(result.status); confirming = false; if (!result.revoked) message = 'Wheelchair no longer has access, but Linear could not be told. You can remove Wheelchair in Linear’s settings.'; }), 'danger', 'confirm-signout'), button('Cancel', () => { confirming = false; error = ''; draw('open-signout'); }, '', 'cancel-signout')), errorAt('/sign-out'))];
  }
  function draw(focusKey) {
    if (!host || !host.isConnected || !h) return;
    const active = host.contains(document.activeElement) ? document.activeElement : null;
    const focus = active?.id === 'linear-client-id' ? { start: active.selectionStart, end: active.selectionEnd } : null;
    if (active && !focus && active.dataset.key) previousFocus = active.dataset.key;
    if (focusKey) previousFocus = focusKey;
    const box = h('div', { class: 'linear-box' });
    const add = (...parts) => box.append(...parts.filter(Boolean));
    if (!status && !error) add(h('p', { text: 'Loading Linear settings…' }));
    else if (status) {
      add(...(status.state === 'setup' || editing ? registration() : account()));
      if (status.state === 'ended' && !status.client_id && !editing && !confirming) add(...registration());
      if (status.address_changed) add(h('p', { class: 'linear-notice', text: `Add this return address in Linear: ${status.address_changed.missing.join(', ')}` }), button('I added it', () => action('/registration', 'PUT', { addresses_added: true }), '', 'address-added'), errorAt('/address'));
      if (message) add(h('p', { role: 'status', text: message }));
    }
    if (errorFor === 'read') add(errorAt('read'));
    host.replaceChildren(box);
    const field = focus && host.querySelector('#linear-client-id');
    if (field) { field.focus(); field.setSelectionRange(focus.start, focus.end); }
    else if (previousFocus) { const control = [...host.querySelectorAll('[data-key]')].find(node => node.dataset.key === previousFocus && !node.disabled); if (control) control.focus(); if (control || !busy) previousFocus = null; }
  }
  function check() { if (location.hash === '#linear' && document.visibilityState === 'visible') request('/check', 'POST', {}).catch(() => {}); }
  function sync() {
    if (location.hash === '#linear') { if (!timer) { check(); timer = window.wcPoller(check, 60000); } }
    else { if (timer) { timer.stop(); timer = null; } generation += 1; busy = false; confirming = false; editing = false; draft = ''; error = ''; errorFor = ''; message = ''; previousFocus = null; }
  }
  window.addEventListener('hashchange', sync);
  window.addEventListener('pageshow', event => { if (event.persisted) { busy = false; generation += 1; draw(); } });
  window.wcLinear = { render(helper) { h = helper; host = h('div', {}); queueMicrotask(() => { draw(); sync(); refresh(); }); return host; }, refresh };
})();
