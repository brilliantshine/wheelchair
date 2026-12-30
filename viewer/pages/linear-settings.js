'use strict';
(() => {
  const base = '/wheelchair/api/settings/linear';
  let status = null, host = null, h = null, editing = false, confirming = false;
  let busy = false, error = '', message = '', shownWaiting = 0, timer = null, draft = '';
  let previousFocus = null, generation = 0;
  async function request(path = '', method = 'GET', body) {
    let response;
    try { response = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    catch { throw new Error('Could not reach the hub.'); }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) { const e = new Error(result.detail || 'Could not complete the request.'); e.status = response.status; e.body = result; throw e; }
    return result;
  }
  async function refresh() {
    const before = generation;
    try { const result = await request(); if (before === generation) { status = result; draw(); } return true; }
    catch (e) { if (before === generation && !status) { error = e.message; draw(); } return false; }
  }
  async function action(path, method, body, done) {
    generation += 1; busy = true; error = ''; draw();
    try { const result = await request(path, method, body); if (done) done(result); else status = result; }
    catch (e) {
      if (path === '/sign-out' && e.status === 409 && Number.isSafeInteger(e.body.waiting)) { shownWaiting = e.body.waiting; error = 'The number of waiting posts changed. Please confirm again.'; }
      else error = e.message;
    }
    generation += 1; busy = false; draw();
  }
  function button(text, click, cls = '') { return h('button', { type: 'button', class: cls, text, disabled: busy, onclick: click }); }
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
    const input = h('input', { id: 'linear-client-id', placeholder: 'Paste client ID', autocomplete: 'off', value: draft, oninput: event => { draft = event.target.value; } });
    return [h('h2', { text: status.state === 'setup' ? 'Set up Linear' : 'Change client ID' }),
      h('p', { text: 'Register wheelchair with your Linear workspace once, then sign in.' }),
      h('ol', { class: 'linear-steps' }, h('li', {}, h('a', { href: status.registration_url, target: '_blank', rel: 'noopener noreferrer', text: 'Open the prefilled Linear app form ↗' }), ' and save it in Linear.'), h('li', { text: 'Copy the client ID from Linear and paste it here.' })),
      h('p', { class: 'hint', text: 'Only a workspace admin can register the app. If you’re not an admin, ask one to save the form and send you the client ID.' }),
      h('p', { class: 'hint', text: 'Return addresses:' }), h('ul', { class: 'linear-addresses' }, (status.addresses || []).map(address => h('li', { text: address }))),
      h('label', { for: 'linear-client-id', text: 'Client ID' }), input,
      h('div', { class: 'linear-actions' }, button('Save', () => { const value = input.value; draft = ''; input.value = ''; action('/registration', 'PUT', { client_id: value }, result => { status = result; editing = false; }); }, 'primary'), editing && button('Cancel', () => { editing = false; draw(); }))];
  }
  function account() {
    const state = status.state;
    const text = state === 'connected' ? '● Connected' : state === 'trouble' ? '● Linear is unreachable' : '● Sign-in ended';
    return [h('h2', { text: state === 'signed-out' ? 'Sign in to Linear' : 'Linear account' }), state === 'signed-out' ? h('p', { text: 'Agent posts appear from your Linear account, with a short line saying an agent wrote them.' }) : h('p', { class: state === 'connected' ? 'linear-status' : 'linear-status warn', text }),
      (state === 'signed-out' || state === 'ended') && notice(status.notice),
      state === 'signed-out' && !status.notice && h('p', { class: 'hint linear-muted', text: 'One workspace can be connected to this wheelchair install. Sign in opens Linear in your browser and brings you back here.' }),
      status.person && h('div', { class: 'linear-identity' }, h('strong', { text: status.person.name }), h('span', { text: `${status.workspace?.name || ''} · Linear workspace` })),
      state === 'connected' && !confirming && h('p', { class: 'hint linear-muted', text: 'Your sign-in renews itself. Agent posts appear from your account with a short line saying an agent wrote them.' }),
      state === 'trouble' && h('p', { class: 'hint linear-muted', text: 'Nothing you need to do. wheelchair will keep trying.' }),
      state === 'ended' && h('p', { class: 'hint linear-muted', text: 'Reconnect to let wheelchair use Linear again.' }),
      !confirming && h('div', { class: 'linear-actions' }, (state === 'signed-out' || state === 'ended') && status.client_id && button(state === 'ended' ? 'Reconnect' : 'Sign in', () => action('/sign-in', 'POST', {}, result => location.assign(result.url)), 'primary'),
        (state === 'signed-out' || state === 'ended') && button('Change client ID', () => { editing = true; draw(); }, 'linear-link'),
        (state === 'connected' || state === 'trouble' || state === 'ended') && !confirming && button('Sign out', () => { confirming = true; shownWaiting = status.waiting_writes; draw(); })),
      confirming && h('div', { class: 'linear-confirm' }, h('h2', { text: 'Sign out of Linear?' }), h('p', { text: 'wheelchair will lose access to this workspace and stop reading and posting to Linear.' }), shownWaiting > 0 && h('p', { text: count(shownWaiting) + '. Signing out will drop waiting posts.' }), h('div', { class: 'linear-actions' }, button('Sign out', () => action('/sign-out', 'POST', { waiting: shownWaiting }, result => { status = result.status; confirming = false; if (!result.revoked) message = 'Wheelchair no longer has access, but Linear could not be told. You can remove Wheelchair in Linear’s settings.'; }), 'danger'), button('Cancel', () => { confirming = false; draw(); })))];
  }
  function draw() {
    if (!host || !host.isConnected || !h) return;
    const active = host.contains(document.activeElement) ? document.activeElement : null;
    const focus = active?.id === 'linear-client-id' ? { start: active.selectionStart, end: active.selectionEnd } : null;
    if (active && !focus) previousFocus = active.textContent;
    const box = h('div', { class: 'linear-box' });
    if (!status) box.append(h('p', { text: 'Loading Linear settings…' }));
    else {
      box.append(...(status.state === 'setup' || editing ? registration() : account()).filter(Boolean));
      if (status.address_changed) box.append(h('p', { class: 'linear-notice', text: `Add this return address in Linear: ${status.address_changed.missing.join(', ')}` }), button('I added it', () => action('/registration', 'PUT', { addresses_added: true })));
      if (message) box.append(h('p', { role: 'status', text: message }));
    }
    if (error) box.append(h('p', { class: 'v-error', role: 'status', text: error }));
    host.replaceChildren(box);
    const field = focus && host.querySelector('#linear-client-id');
    if (field) { field.focus(); field.setSelectionRange(focus.start, focus.end); }
    else if (previousFocus) { const control = [...host.querySelectorAll('button')].find(node => node.textContent === previousFocus && !node.disabled); if (control) control.focus(); previousFocus = null; }
  }
  function check() { if (location.hash === '#linear' && document.visibilityState === 'visible') request('/check', 'POST', {}).catch(() => {}); }
  function sync() {
    if (location.hash === '#linear') { if (!timer) { check(); timer = window.wcPoller(check, 60000); } }
    else if (timer) { timer.stop(); timer = null; }
  }
  window.addEventListener('hashchange', sync);
  window.wcLinear = { render(helper) { h = helper; host = h('div', {}); queueMicrotask(() => { draw(); sync(); refresh(); }); return host; }, refresh };
})();
