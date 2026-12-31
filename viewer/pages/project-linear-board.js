'use strict';
(() => {
  function mount(host, project) {
    const query = new URLSearchParams({ machine: project.machine, project: project.path });
    const base = '/wheelchair/api/linear-board/';
    const lanes = [['active', 'Active'], ['up_next', 'Up next'], ['backlog', 'Backlog'], ['someday', 'Someday']];
    let data = null, busy = false, alive = true, picker = false, choices = null, search = '', message = '', sequence = 0;
    const node = (tag, text, cls) => {
      const element = document.createElement(tag);
      if (text != null) element.textContent = text;
      if (cls) element.className = cls;
      return element;
    };
    async function request(path, body) {
      const response = await fetch(base + path + (body ? '' : '?' + query), {
        method: body ? 'PUT' : 'GET', headers: { 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      const result = await response.json();
      if (!response.ok) {
        const error = new Error(result.detail || 'Could not complete the request.');
        error.status = response.status;
        error.code = result.error;
        throw error;
      }
      return result;
    }
    async function refresh() {
      const current = ++sequence;
      try {
        const result = await request('settings');
        if (alive && current === sequence && !busy) { data = result; draw(); }
      } catch (error) {
        if (alive && !data) { message = error.message; draw(); }
      }
    }
    async function save(on, follow, updatedLanes) {
      const focus = document.activeElement?.dataset.boardKey;
      busy = true; message = ''; ++sequence; draw();
      try {
        data = await request('settings', { machine: project.machine, project: project.path, rev: data.rev, on, follow: follow && { kind: follow.kind, id: follow.id }, ...(updatedLanes ? { lanes: updatedLanes } : {}) });
        picker = false;
      } catch (error) {
        if (error.status === 409 && error.code !== 'linear-ended') {
          data = await request('settings');
          message = 'Settings changed while you were looking. Check them and try again.';
        } else message = error.message;
      }
      busy = false; draw(picker ? focus : focus?.startsWith('team:') || focus?.startsWith('project:') ? 'follow' : focus);
    }
    async function choose() {
      picker = true; choices = null; search = ''; message = ''; draw('search');
      try { choices = await request('choices'); } catch (error) { message = error.message; }
      if (alive && picker) draw();
    }
    function draw(focus) {
      if (!alive) return;
      const active = host.contains(document.activeElement) ? document.activeElement : null;
      const key = focus || active?.dataset.boardKey;
      const start = active?.selectionStart, end = active?.selectionEnd;
      const box = node('div', null, 'linear-board-settings');
      if (!data) { if (message) box.append(node('p', message, 'v-error')); host.replaceChildren(box); return; }
      if (!data.available) { host.replaceChildren(); return; }
      box.append(node('hr'));
      const row = node('div', null, 'linear-board-switch');
      const title = node('strong', 'Show Linear issues on the board');
      const toggle = node('button', data.on ? '● On' : '○ Off');
      toggle.type = 'button'; toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-checked', String(data.on));
      toggle.setAttribute('aria-label', 'Show Linear issues on the board'); toggle.dataset.boardKey = 'toggle'; toggle.disabled = busy;
      toggle.onclick = () => data.on ? save(false, data.followed) : data.followed ? save(true, data.followed) : choose();
      row.append(title, toggle); box.append(row, node('p', 'Follow issues in a team or project on this board.', 'hint'));
      if (data.state !== 'ok') box.append(node('p', data.state === 'ended' ? 'The Linear sign-in ended. Reconnect to change these settings.' : 'Linear is unreachable. Saved choices are shown; changing them is unavailable.', 'linear-notice'));
      if (data.on && data.followed) {
        const label = node('div', 'Follow', 'linear-board-follow');
        const change = node('button', `${data.followed.kind === 'team' ? 'Team' : 'Project'}: ${data.followed.name}`);
        change.type = 'button'; change.dataset.boardKey = 'follow'; change.disabled = busy || data.state !== 'ok'; change.onclick = choose;
        label.append(change); box.append(label, node('p', `Lane moves on items with an issue appear in Linear for your teammates.${data.teams.length > 1 ? ' Choose states for each team.' : ''}`, 'hint'));
        for (const team of data.teams) {
          if (data.teams.length > 1) box.append(node('strong', team.name, 'linear-board-team'));
          const grid = node('div', null, 'linear-board-mapping');
          for (const [id, name] of lanes) {
            const field = node('label', name), select = node('select');
            select.dataset.boardKey = `${team.id}:${id}`; select.disabled = busy || data.state !== 'ok';
            const none = node('option', 'Not matched'); none.value = ''; select.append(none);
            for (const state of team.states) {
              const option = node('option', state.name); option.value = state.id;
              option.disabled = Object.entries(team.lanes).some(([other, value]) => other !== id && value === state.id);
              select.append(option);
            }
            select.value = team.lanes[id] || '';
            select.onchange = () => {
              const maps = Object.fromEntries(data.teams.map(item => [item.id, { ...item.lanes }]));
              maps[team.id][id] = select.value || null;
              save(true, data.followed, maps);
            };
            field.append(select); grid.append(field);
          }
          box.append(grid);
        }
      }
      if (message) box.append(node('p', message, 'v-error'));
      if (picker) {
        const overlay = node('div', null, 'linear-board-overlay');
        const panel = node('div', null, 'linear-board-picker');
        panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Choose what to follow'); panel.setAttribute('aria-modal', 'true');
        panel.append(node('h3', 'Choose what to follow'));
        const input = node('input'); input.type = 'search'; input.placeholder = 'Search teams and projects'; input.setAttribute('aria-label', 'Search teams and projects'); input.dataset.boardKey = 'search'; input.value = search;
        input.oninput = () => { search = input.value; draw('search'); };
        input.disabled = busy;
        panel.append(input);
        if (choices) for (const [kind, items] of [['team', choices.teams], ['project', choices.projects]]) {
          for (const item of items.filter(item => item.name.toLowerCase().includes(search.toLowerCase()))) {
            const option = node('button', `${kind === 'team' ? 'Team' : 'Project'}: ${item.name}`, 'linear-board-option');
            option.type = 'button'; option.disabled = busy; option.dataset.boardKey = `${kind}:${item.id}`; option.onclick = () => save(true, { kind, id: item.id }); panel.append(option);
          }
        }
        const cancel = node('button', 'Cancel'); cancel.type = 'button'; cancel.disabled = busy; cancel.dataset.boardKey = 'cancel'; cancel.onclick = () => { picker = false; draw(data.on ? 'follow' : 'toggle'); }; panel.append(cancel);
        panel.onkeydown = event => {
          if (event.key === 'Escape') { event.preventDefault(); cancel.click(); }
          if (event.key === 'Tab') {
            const controls = [...panel.querySelectorAll('input, button:not(:disabled)')];
            if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1).focus(); }
            else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
          }
        };
        overlay.append(panel); box.append(overlay);
      }
      host.replaceChildren(box);
      const target = key && [...host.querySelectorAll('[data-board-key]')].find(item => item.dataset.boardKey === key && !item.disabled);
      if (target) { target.focus(); if (start != null && target.setSelectionRange) target.setSelectionRange(start, end); }
    }
    refresh();
    return { refresh, destroy() { alive = false; ++sequence; } };
  }
  window.ProjectLinearBoard = { mount };
})();
