'use strict';
(() => {
  const { request, conflictMessage, count, changeNotice, notice, state, timer } = window.wcLinearCommon;
  let hashScrolled = false;
  function mount(host, project, projectName) {
    const boardHost = document.createElement('div');
    const setup = window.LinearSetup.mount(document.getElementById('linear-setup'), project);
    const board = window.ProjectLinearBoard.mount(boardHost, project, setup);
    let data = null, alive = true, open = false, clock = null, seq = 0, busy = false, mode = '', draft = '', error = '', shownFrom = null, shownWaiting = 0, shownWorkspace = null, focusKey = null;
    const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
    const button = (text, fn, cls, key = text) => { const n = el('button', text, cls); n.type = 'button'; n.disabled = busy; n.dataset.key = key; n.onclick = fn; return n; };
    const add = (parent, ...children) => parent.append(...children.filter(Boolean));
    async function refresh() {
      board.refresh(); setup.refresh();
      const current = ++seq;
      try {
        const next = await request('/project?' + new URLSearchParams(project));
        if (!alive || current !== seq) return false;
        if (!data && next.setup) draft = next.setup.client_id;
        const changed = JSON.stringify(data) !== JSON.stringify(next) || error;
        data = next; error = ''; if (changed) draw(); return true;
      } catch (e) { if (alive && current === seq && !data) { error = e.message; draw(); } return false; }
    }
    function check() { if (!alive || !open || document.visibilityState !== 'visible') return; if (!data) { if (error) refresh(); return; } if (data.workspace) request('/check', 'POST', { workspace_id: data.workspace.id }).then(() => board.refresh()).catch(() => {}); }
    function setOpen(value) {
      const opening = value && !open;
      open = value; setup.setOpen(value);
      if (opening) board.refresh(true);
      if (open && !clock) clock = timer(check);
      if (!open && clock) { clock.stop(); clock = null; }
    }
    async function act(path, method, body, done) {
      focusKey = document.activeElement?.dataset.key || null; busy = true; error = ''; ++seq; draw();
      try { const result = await request(path, method, body); if (!alive) return; ++seq; if (done) done(result); else { data = result; mode = ''; } if (path === '/sign-in') return; }
      catch (e) { if (!alive) return; if (e.status === 409) { await refresh(); shownFrom = data?.workspace?.id || null; shownWaiting = data?.waiting || 0; shownWorkspace = data?.workspace || null; if (mode === 'stop' && !shownWorkspace) mode = ''; else if (path === '/project' && mode !== 'stop') mode = shownWorkspace ? 'change' : ''; if (mode === 'reconnect' && data?.workspace?.state !== 'ended') mode = ''; error = conflictMessage(e); } else { error = e.message; if (e.status === 400 && draft.startsWith('lin_')) draft = ''; } }
      ++seq; busy = false; board.refresh(); draw();
    }
    function begin(next) { shownFrom = data.workspace?.id || null; shownWaiting = data.waiting; shownWorkspace = data.workspace; mode = next; error = ''; draw(); }
    function choice(w) {
      const line = el('div', null, 'linear-row linear-choice'), name = el('div');
      add(name, el('strong', w.name), el('div', `${w.person?.name || 'Sign-in unreadable'} · ${state(w).replace('● ', '')}`, 'hint'));
      add(line, name, button('Choose', () => act('/project', 'PUT', { project, from: shownFrom, workspace_id: w.id, waiting: shownWaiting }))); return line;
    }
    function form(box) {
      add(box, el('h2', 'Set up Linear'), el('p', 'Register Wheelchair with your Linear workspace once, then sign in.'), shownWorkspace && shownWaiting > 0 && el('p', changeNotice(shownWorkspace.name, shownWaiting), 'linear-notice'));
      const steps = el('ol', null, 'linear-steps'), first = el('li'), link = el('a', 'Open the prefilled Linear app form ↗'); link.href = data.registration_url; link.target = '_blank'; link.rel = 'noopener noreferrer'; add(first, link, document.createTextNode(' and save it in Linear.')); add(steps, el('li', 'In Linear, switch to the workspace you want to use.'), first, el('li', 'Copy the client ID from Linear and paste it here.')); add(box, steps, el('p', 'Only a workspace admin can register the app. If you’re not an admin, ask one to save the form and send you the client ID.', 'hint'), el('p', 'Return addresses:', 'hint'));
      const addresses = el('ul', null, 'linear-addresses'); for (const address of data.addresses || []) add(addresses, el('li', address)); add(box, addresses);
      for (const remembered of data.remembered || []) add(box, button(remembered.name === 'From before the update' ? remembered.name : `Used before: ${remembered.name}`, () => { draft = remembered.client_id; draw(); }, 'linear-remembered'));
      const signin = () => act('/sign-in', 'POST', { project, client_id: draft, from: shownFrom, waiting: shownWaiting }, result => location.assign(result.url));
      const label = el('label', 'Client ID'); label.htmlFor = 'project-linear-client'; const input = el('input'); input.id = label.htmlFor; input.dataset.key = 'client'; input.placeholder = 'Paste client ID'; input.autocomplete = 'off'; input.value = draft; input.oninput = () => { draft = input.value; }; input.onkeydown = event => { if (event.key === 'Enter' && !busy) { event.preventDefault(); signin(); } };
      add(box, label, input);
      const actions = el('div', null, 'linear-actions'); add(actions, button('Sign in', signin, 'primary'), button('Cancel', () => { mode = ''; draft = data.setup?.client_id || ''; error = ''; focusKey = shownWorkspace ? 'Change workspace' : data.choices.length ? 'Sign in to another workspace' : 'Sign in to a workspace'; draw(); })); add(box, actions, el('p', 'Sign in opens Linear in your browser and brings you back here.', 'hint'));
    }
    function routingNotice(row) {
      const descriptions = {
        'competing-links': 'is linked in several projects. Keep one current link so its lead can receive comments.',
        'competing-scopes': 'is covered by several projects. Link it in one project or choose a narrower Linear scope to route mentions.'
      };
      if (!Object.hasOwn(descriptions, row.kind)) return null;
      const link = el('a', row.identifier);
      link.href = row.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const message = el('p', null, 'linear-notice linear-routing-notice');
      message.append(link, document.createTextNode(' ' + descriptions[row.kind]));
      return message;
    }
    function draw() {
      if (!alive || !host.isConnected) return;
      if (data && !mode) { shownFrom = data.workspace?.id || null; shownWaiting = data.waiting || 0; shownWorkspace = data.workspace || null; }
      const active = host.contains(document.activeElement) ? document.activeElement : null, boardActive = boardHost.contains(active) ? active : null, key = focusKey || active?.dataset.key, start = active?.selectionStart, end = active?.selectionEnd;
      const box = el('div', null, 'linear-box'), w = ['change', 'stop', 'form'].includes(mode) ? shownWorkspace : data?.workspace;
      if (!data) add(box, el('p', error || 'Loading Linear settings…'));
      else {
        const note = notice(data.notice, true) || notice(w?.notice); if (note) add(box, el('p', note, 'linear-notice'));
        for (const row of data.routing_notices || []) add(box, routingNotice(row));
        if (mode === 'form') form(box);
        else if (!w && !data.choices.length) {
          add(box, el('h2', 'Sign in to Linear'), el('p', 'Agent posts appear from your Linear account, with a short line saying an agent wrote them.'), el('p', 'Register Wheelchair with your Linear workspace once, then sign in.', 'hint'));
          const actions = el('div', null, 'linear-actions'); add(actions, button('Sign in to a workspace', () => begin('form'), 'primary')); add(box, actions);
        } else if (mode === 'change' || (!w && mode !== 'stop')) {
          add(box, el('h2', w ? 'Change workspace' : 'Choose a workspace'));
          if (w) add(box, el('p', `${projectName} currently uses ${w.name}.`)); else add(box, el('p', "Choose a workspace you're already signed in to."));
          if (shownWaiting > 0 && w) add(box, el('p', changeNotice(w.name, shownWaiting), 'linear-notice'));
          for (const item of data.choices.filter(item => item.id !== w?.id)) add(box, choice(item));
          if (!data.choices.length && !w) add(box, el('p', 'No workspaces are signed in yet.'));
          const actions = el('div', null, 'linear-actions'); add(actions, button('Sign in to another workspace', () => begin('form'), w ? '' : 'primary'), w && button('Cancel', () => { mode = ''; error = ''; focusKey = 'Change workspace'; draw(); })); add(box, actions);
        } else if (w && mode === 'stop') {
          add(box, el('h2', 'Stop using Linear here?'), el('p', `${projectName} will stop using ${w.name}.`), shownWaiting > 0 && el('p', `${count(shownWaiting)} to go to ${w.name}. If you stop using Linear here, ${shownWaiting === 1 ? "it won't" : "they won't"} be sent.`, 'linear-notice'), el('p', `${w.person?.name || 'This person'} stays signed in, so other projects can carry on using ${w.name}.`));
          const actions = el('div', null, 'linear-actions'); add(actions, button('Stop using Linear', () => act('/project', 'PUT', { project, from: shownFrom, workspace_id: null, waiting: shownWaiting }), 'danger'), button('Cancel', () => { mode = ''; error = ''; focusKey = 'Stop using Linear here'; draw(); })); add(box, actions);
        } else if (w) {
          const identity = el('div', null, 'linear-identity'); add(identity, el('strong', w.name), el('span', `${w.person?.name || 'Sign-in unreadable'} · ${w.state === 'connected' ? 'signed in' : 'Linear workspace'}`));
          add(box, el('h2', 'Linear workspace'), el('p', state(w), `linear-status${w.state === 'connected' ? '' : ' warn'}`), identity);
          if (w.state === 'connected') add(box, el('p', 'Your sign-in renews itself. Agent posts appear from your account with a short line saying an agent wrote them.', 'hint'));
          if (w.state === 'trouble') add(box, el('p', 'Nothing you need to do. Wheelchair will keep trying.'));
          if (w.state === 'ended') add(box, el('p', 'Reconnect to let Wheelchair use Linear again.', 'linear-notice'));
          if (w.state !== 'signing-out') {
            if (mode === 'reconnect') { const label = el('label', 'Client ID'); label.htmlFor = 'project-linear-client'; const input = el('input'); input.id = label.htmlFor; input.dataset.key = 'client'; input.value = draft; input.oninput = () => { draft = input.value; }; add(box, label, input); }
            const actions = el('div', null, 'linear-actions');
            if (w.state === 'ended') add(actions, button('Reconnect', () => { if (w.needs_client_id && mode !== 'reconnect') { mode = 'reconnect'; draw(); return; } act('/sign-in', 'POST', { workspace_id: w.id, project, ...(w.needs_client_id ? { client_id: draft } : {}) }, result => location.assign(result.url)); }, 'primary'));
            add(actions, button('Change workspace', () => begin('change')), button('Stop using Linear here', () => begin('stop'))); add(box, actions, el('p', w.state === 'ended' ? "Stopping here doesn't affect other projects." : 'Stopping here keeps you signed in to this workspace.', 'hint'));
          }

          add(box, boardHost);
        }
        if (error) add(box, el('p', error, 'v-error'));
      }
      host.replaceChildren(box);
      if (boardActive && boardActive.isConnected) { boardActive.focus(); if (start != null && boardActive.setSelectionRange) boardActive.setSelectionRange(start, end); }
      const target = key && [...host.querySelectorAll('[data-key]')].find(node => node.dataset.key === key && !node.disabled); if (target) { target.focus(); if (start != null) target.setSelectionRange(start, end); focusKey = null; }
      if (!hashScrolled && open && location.hash === '#linear') { hashScrolled = true; host.closest('section')?.scrollIntoView(); }
    }
    const focusChanged = event => { if (focusKey && event.target.dataset.key !== focusKey) focusKey = null; };
    const pageShown = event => { if (event.persisted) { busy = false; focusKey = null; draw(); } };
    document.addEventListener('focusin', focusChanged); window.addEventListener('pageshow', pageShown);
    refresh().then(() => { if (open) check(); });
    return { refresh, setOpen, destroy() { board.destroy(); setup.destroy(); alive = false; ++seq; if (clock) clock.stop(); document.removeEventListener('focusin', focusChanged); window.removeEventListener('pageshow', pageShown); host.replaceChildren(); } };
  }
  window.ProjectLinear = { mount };
})();
