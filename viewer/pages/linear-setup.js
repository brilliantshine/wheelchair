'use strict';
(() => {
  const { apiRequest } = window.wcLinearCommon;
  const node = (tag, text, cls) => {
    const element = document.createElement(tag);
    if (text != null) element.textContent = text;
    if (cls) element.className = cls;
    return element;
  };
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  function mount(host, project) {
    const row = node('div', null, 'linear-setup-entry');
    const input = { machine: project.machine, project: project.path };
    const errors = new Map();
    let data = null, alive = true, open = false, timer = null, busy = false, inFlight = null, loadError = '';
    const header = node('div'), back = node('a', '← Linear settings'), title = node('h2', 'Move board to Linear'), meta = node('p', '', 'linear-setup-meta'), body = node('div');
    back.href = '#linear'; meta.hidden = true; header.append(back, title, meta);
    const request = (action, bodyPayload) => apiRequest('/linear-setup' + (action ? '/' + action : '?' + new URLSearchParams(input)),
      bodyPayload ? 'POST' : 'GET', bodyPayload ? { ...input, ...bodyPayload } : undefined);
    const issues = query => apiRequest('/linear-setup/issues?' + query);
    const ideaText = async id => {
      const answer = await apiRequest('/threads/' + encodeURIComponent(id) + '/chat');
      return (answer.thread.stub_text ?? answer.thread.context ?? '').slice(0, 4000);
    };
    function schedule() {
      clearTimeout(timer); timer = null;
      if (alive && open && document.visibilityState === 'visible') {
        timer = setTimeout(() => { timer = null; refresh(); }, ['comparing', 'running'].includes(data?.job?.state) ? 2000 : 10000);
      }
    }
    async function refresh({ force = false } = {}) {
      if (!alive) return;
      if (inFlight) {
        if (!force) return inFlight;
        await inFlight.catch(() => {});
        if (!alive) return;
      }
      const run = (async () => {
        try {
          const next = await request('');
          if (!alive) return;
          data = next; loadError = '';
          proposal.pruneEditor(data.job);
        } catch (failure) {
          if (!alive) return;
          if (!data) loadError = failure.message;
        }
        draw();
      })().finally(() => { if (inFlight === run) inFlight = null; schedule(); });
      inFlight = run;
      return run;
    }
    function setError(slot, text) {
      if (text) errors.set(slot, { text }); else errors.delete(slot);
      draw();
    }
    function errorNode(slot) {
      const entry = errors.get(slot);
      if (!entry) return null;
      const box = node('div', null, 'linear-setup-err');
      box.append(node('span', entry.text, 'v-error'));
      if (entry.retry) box.append(button('Try again', entry.retry, 'link'));
      const dismiss = node('button', 'Dismiss', 'link');
      dismiss.type = 'button';
      dismiss.onclick = () => { errors.delete(slot); draw(); };
      box.append(dismiss);
      return box;
    }
    async function act(action, fields = {}, slot = action) {
      if (['approve', 'resume', 'pause'].includes(action) && proposal.editing() && !proposal.dirty()) proposal.closeEditor();
      busy = true; errors.clear(); draw();
      let ok = false;
      try {
        await request(action, { ...(action === 'start' ? {} : { id: data.job.id }), ...fields });
        if (action === 'approve') proposal.clearChanged();
        await refresh({ force: true });
        ok = true;
      } catch (failure) {
        if (failure.status === 409) {
          const beforeRows = data?.job?.rows || [], beforeLabels = data?.job?.labels || [], top = window.scrollY;
          await refresh({ force: true });
          if (action === 'approve' && data?.job) proposal.markChanged(beforeRows, data.job.rows, beforeLabels, data.job.labels);
          window.scrollTo(0, top);
        }
        errors.set(slot, action === 'row' && failure.status !== 409
          ? { text: failure.message, retry: () => act(action, fields, slot) }
          : { text: failure.message });
      }
      busy = false; draw();
      return ok;
    }
    function button(text, fn, cls) {
      const value = node('button', text, cls); value.type = 'button'; value.disabled = busy; value.onclick = fn; return value;
    }
    function summary() {
      const job = data?.job;
      if (!data?.project_leads && (!job || job.state === 'comparing')) return 'Project leads are off. Turn them on in Settings.';
      if (job?.wake?.problem === 'stopped' || job?.wake?.problem?.kind === 'restart-failed') return 'Your project lead stopped before finishing.';
      if (!job) return 'Compare this board with Linear and choose what to move.';
      const total = job.rows.length, settled = job.rows.filter(item => item.result).length;
      return ({
        comparing: `Comparing: ${total - job.counts.missing} of ${total}.`,
        ready: `Review the proposed changes for ${plural(total, 'board item')}.`,
        running: `Moving: ${settled} of ${total}.`,
        stopped: 'Setup stopped.',
        paused: 'Setup paused.',
        finished: 'Board moved to Linear.'
      })[job.state];
    }
    const api = {
      data: () => data, input: () => input, busy: () => busy, issues, ideaText, act, button, request, refresh,
      redraw: () => draw(), setError, errorText: slot => errors.get(slot)?.text || '', errorNode
    };
    const proposal = window.LinearSetupProposal.create(api);
    const progress = window.LinearSetupProgress.create({ ...api, proposal });
    function drawRow() {
      const text = data ? summary() : '', hasJob = Boolean(data?.job), startErr = errors.get('start')?.text || '';
      const sig = JSON.stringify([Boolean(data), text, hasJob, startErr, busy]);
      if (row._sig === sig) return;
      row._sig = sig;
      row.replaceChildren();
      if (!data) return;
      const copy = node('div'); copy.append(node('strong', 'Move board to Linear'), node('p', text, 'hint'));
      const err = errorNode('start'); if (err) copy.append(err);
      const action = hasJob
        ? button('Open setup', () => { location.hash = 'linear-setup'; }, 'primary')
        : button('Start setup', async () => { await act('start', {}, 'start'); if (!errors.has('start')) location.hash = 'linear-setup'; }, 'primary');
      row.append(copy, action);
    }
    function drawNoJob() {
      const sig = JSON.stringify(['no-job', data.on, data.hold, data.project_leads, errors.get('start')?.text || '', busy]);
      if (body._sig === sig) return;
      body._sig = sig;
      const box = node('section', null, 'linear-setup-card');
      box.append(node('p', 'Compare this board with Linear and choose what to move.'));
      if (data.hold === 'signed-out') box.append(node('p', 'Sign in to Linear again first.', 'linear-setup-warning'));
      else if (data.hold === 'linear-off' || !data.on) box.append(node('p', 'Turn Linear on for this project first.', 'linear-setup-warning'));
      else if (!data.project_leads) box.append(node('p', 'Project leads are off. Turn them on in Settings to compare your board.', 'linear-setup-warning'));
      if (data.on && !data.hold) {
        const actions = node('div', null, 'linear-setup-actions');
        actions.append(button('Start setup', () => act('start', {}, 'start'), 'primary'));
        box.append(actions);
      }
      const err = errorNode('start'); if (err) box.append(err);
      body.replaceChildren(box);
    }
    function draw() {
      if (!alive) return;
      drawRow();
      const selected = open && location.hash === '#linear-setup';
      host.hidden = !selected;
      host.parentElement.classList.toggle('linear-setup-open', selected);
      if (!selected) return;
      if (header.parentNode !== host) host.replaceChildren(header, body);
      const metaText = [data?.workspace?.name, data?.followed?.name].filter(Boolean).join(' · ');
      meta.textContent = metaText; meta.hidden = !metaText;
      if (!data) {
        const sig = JSON.stringify(['empty', loadError, busy]);
        if (body._sig !== sig) {
          body._sig = sig;
          body.replaceChildren();
          if (loadError) body.append(node('p', loadError, 'v-error'), button('Try again', () => refresh({ force: true })));
          else body.append(node('p', 'Loading setup…'));
        }
        return;
      }
      if (!data.job) { drawNoJob(); return; }
      body._sig = '';
      if (data.job.state === 'ready') proposal.renderReady(body);
      else progress.render(body);
    }
    function visibility() { if (document.visibilityState === 'visible' && open) refresh(); else schedule(); }
    function hash() { draw(); if (open && location.hash === '#linear-setup') refresh(); }
    document.addEventListener('visibilitychange', visibility); window.addEventListener('hashchange', hash);
    return {
      row, refresh,
      setOpen(value) {
        const next = Boolean(value);
        if (next === open) return;
        open = next; draw();
        if (open) refresh(); else schedule();
      },
      destroy() {
        alive = false; clearTimeout(timer); timer = null;
        document.removeEventListener('visibilitychange', visibility); window.removeEventListener('hashchange', hash);
        host.parentElement.classList.remove('linear-setup-open'); host.hidden = true; host.replaceChildren();
      }
    };
  }
  window.LinearSetup = { mount };
})();
