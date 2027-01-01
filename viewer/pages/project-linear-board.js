'use strict';
(() => {
  function mount(host, project, setup) {
    const query = new URLSearchParams({ machine: project.machine, project: project.path });
    const base = '/wheelchair/api/linear-board/';
    const lanes = [['active', 'Active'], ['up_next', 'Up next'], ['backlog', 'Backlog'], ['someday', 'Someday']];
    let data = null, busy = false, alive = true, picker = false, choices = null, search = '', message = '', pickerMessage = '', sequence = 0, dirty = false;
    const node = (tag, text, cls) => {
      const element = document.createElement(tag);
      if (text != null) element.textContent = text;
      if (cls) element.className = cls;
      return element;
    };
    async function request(path, body, read = false) {
      const params = new URLSearchParams(query);
      if (read) params.set('read', '1');
      const response = await fetch(base + path + (body ? '' : '?' + params), {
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
    async function refresh(read = false) {
      const current = ++sequence;
      try {
        const result = await request('settings', null, read);
        if (alive && current === sequence && !busy) {
          const changed = JSON.stringify(data) !== JSON.stringify(result) || message;
          data = result; message = '';
          if (changed) {
            const active = document.activeElement;
            if (picker) dirty = true;
            else if (host.contains(active) && active.tagName === 'SELECT') {
              dirty = true;
              active.addEventListener('blur', () => setTimeout(() => {
                if (alive && dirty && !picker && !busy) { dirty = false; draw(); }
              }, 0), { once: true });
            }
            else draw();
          }
        }
      } catch (error) {
        if (alive && !data) { message = error.message; draw(); }
      }
    }
    async function save(on, follow, updatedLanes, updates = {}) {
      const focus = document.activeElement?.dataset.boardKey;
      busy = true; message = ''; pickerMessage = ''; ++sequence; draw(); updatePicker();
      try {
        data = await request('settings', { machine: project.machine, project: project.path, rev: data.rev, on, follow: follow && { kind: follow.kind, id: follow.id }, ...(updatedLanes ? { lanes: updatedLanes } : {}), ...updates });
        picker = false;
      } catch (error) {
        if (error.status === 409 && error.code !== 'linear-ended') {
          try {
            data = await request('settings');
            message = 'Settings changed while you were looking. Check them and try again.';
          } catch (reloadError) { message = reloadError.message; }
        } else message = error.message;
      } finally {
        // Saving can start a setup, so its row is read again before this redraws.
        await setup.refresh({ force: true });
        busy = false;
        if (picker) { pickerMessage = message; message = ''; }
        if (!picker && dialog.open) dialog.close();
        draw(picker ? focus : focus?.startsWith('team:') || focus?.startsWith('project:') ? 'follow' : focus);
        updatePicker();
        if (picker) input.focus();
      }
    }
    const dialog = node('dialog', null, 'linear-board-picker');
    dialog.setAttribute('aria-label', 'Choose what to follow');
    const heading = node('h3', 'Choose what to follow');
    const input = node('input');
    input.type = 'search'; input.placeholder = 'Search teams and projects';
    input.setAttribute('aria-label', 'Search teams and projects');
    const results = node('div');
    const cancel = node('button', 'Cancel'); cancel.type = 'button';
    cancel.onclick = () => dialog.close();
    dialog.append(heading, input, results, cancel);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      picker = false;
      if (dirty && !busy) { dirty = false; draw(); }
    });
    input.oninput = () => { search = input.value; updatePicker(); };
    function updatePicker() {
      if (!picker) return;
      results.replaceChildren();
      input.disabled = busy; cancel.disabled = busy;
      if (pickerMessage) {
        results.append(node('p', pickerMessage, 'v-error'));
        if (!choices) {
          const retry = node('button', 'Try again'); retry.type = 'button';
          retry.onclick = loadChoices; results.append(retry);
        }
      } else if (!choices) results.append(node('p', 'Loading…'));
      if (choices) for (const [kind, items] of [['team', choices.teams], ['project', choices.projects]]) {
        for (const item of items.filter(item => item.name.toLowerCase().includes(search.toLowerCase()))) {
          const option = node('button', `${kind === 'team' ? 'Team' : 'Project'}: ${item.name}`, 'linear-board-option');
          option.type = 'button'; option.disabled = busy; option.dataset.boardKey = `${kind}:${item.id}`;
          option.onclick = () => save(true, { kind, id: item.id }); results.append(option);
        }
      }
    }
    async function loadChoices() {
      choices = null; pickerMessage = ''; updatePicker();
      try { choices = await request('choices'); } catch (error) { pickerMessage = error.message; }
      if (alive && picker) updatePicker();
    }
    function choose() {
      picker = true; search = ''; input.value = '';
      dialog.showModal(); input.focus(); loadChoices();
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
      toggle.setAttribute('aria-label', 'Show Linear issues on the board'); toggle.dataset.boardKey = 'toggle'; toggle.disabled = busy || !data.on && data.state !== 'ok';
      toggle.onclick = () => data.on ? save(false, data.followed) : data.followed ? save(true, data.followed) : choose();
      row.append(title, toggle); box.append(row, node('p', 'Follow issues in a team or project on this board.', 'hint'));
      if (data.state !== 'ok') box.append(node('p', data.state === 'ended' ? 'The Linear sign-in ended. Reconnect to change these settings.' : data.on ? 'Linear is unreachable. You can turn this off, but other changes have to wait.' : 'Linear is unreachable. You can turn this on when it is back.', 'linear-notice'));
      if (data.on && data.followed) {
        const label = node('div', 'Follow', 'linear-board-follow');
        const change = node('button', `${data.followed.kind === 'team' ? 'Team' : 'Project'}: ${data.followed.name}`);
        change.type = 'button'; change.dataset.boardKey = 'follow'; change.disabled = busy || data.state !== 'ok'; change.onclick = choose;
        label.append(change); box.append(label, node('p', 'Lane moves on items with an issue appear in Linear for your teammates.', 'hint'), setup.row, node('hr'));
        if (data.teams.length > 1) box.append(node('p', 'Choose states for each team.', 'hint'));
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
      if (data.on && !data.followed) box.append(setup.row);
      if (data.on) {
        const row = node('div', null, 'linear-board-switch');
        const toggle = node('button', data.new_issues ? '● On' : '○ Off');
        toggle.type = 'button'; toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-label', 'Give new threads an issue');
        toggle.setAttribute('aria-checked', String(data.new_issues)); toggle.dataset.boardKey = 'new-issues';
        toggle.disabled = busy || !data.new_issues && data.state !== 'ok';
        toggle.onclick = () => save(true, data.followed, null, { new_issues: !data.new_issues });
        row.append(node('strong', 'Give new threads an issue'), toggle);
        box.append(row, node('p', 'Leads write the issue and keep it current. Threads you already have are left alone.', 'hint'));
        if (data.new_issues && data.teams.length > 1) {
          const label = node('label', 'New issues go to', 'linear-board-follow'), select = node('select');
          select.dataset.boardKey = 'new-issues-team'; select.disabled = busy || data.state !== 'ok';
          for (const team of data.teams) { const option = node('option', team.name); option.value = team.id; select.append(option); }
          select.value = data.new_issues_team;
          select.onchange = () => save(true, data.followed, null, { new_issues_team: select.value });
          label.append(select); box.append(label);
        }
      }
      if (message) box.append(node('p', message, 'v-error'));
      host.replaceChildren(box);
      const target = key && [...host.querySelectorAll('[data-board-key]')].find(item => item.dataset.boardKey === key && !item.disabled);
      if (target) { target.focus(); if (start != null && target.setSelectionRange) target.setSelectionRange(start, end); }
    }
    refresh();
    return { refresh, destroy() { alive = false; ++sequence; dialog.remove(); } };
  }
  window.ProjectLinearBoard = { mount };
})();
