'use strict';
(() => {
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  function rowOutcome(row, pendingAction = false) {
    const status = row.result?.status;
    if (!status) return pendingAction ? row.action : 'pending';
    if (status === 'done') return row.result.text?.startsWith('Already has ') ? 'already' : row.action;
    return status;
  }
  const isCreatedLabel = label => label.result?.status === 'done' && label.result.text !== 'Already there.';
  const labelNeedsAttention = label => label.result?.status === 'refused' && label.wanted && label.result.text !== "Can't be a Linear label";
  function card(title, text, titleCls) {
    const box = el('section', null, 'linear-setup-card');
    box.append(el('h3', title, titleCls));
    if (text) box.append(el('p', text));
    return box;
  }
  function bar(box, count, total) {
    const progress = el('progress'); progress.max = Math.max(total, 1); progress.value = count;
    progress.setAttribute('aria-label', 'Setup progress'); box.append(progress);
  }
  function boldLine(count, text) {
    const p = el('p'); p.append(el('b', String(count)), document.createTextNode(' ' + text)); return p;
  }
  function create(api) {
    let detailsOpen = false, root = null, topHost = null, editableHost = null, resumeBtn = null;
    api.proposal.onEditorSync(() => {
      if (!resumeBtn) return;
      const d = api.data();
      resumeBtn.disabled = api.busy() || Boolean(d?.hold) || api.proposal.dirty();
    });
    function renderComparing(host, data) {
      const job = data.job, total = job.rows.length, count = total - job.counts.missing;
      const problem = !data.project_leads ? 'project-leads-off' : job.wake?.problem;
      const sig = JSON.stringify(['comparing', count, total, data.workspace?.name, data.hold, problem, api.errorText('wake'), api.busy()]);
      if (host._sig === sig) return;
      host._sig = sig;
      const box = card('Comparing your board with Linear', `Your project lead is checking board items against issues in ${data.workspace?.name || 'Linear'}.`);
      bar(box, count, total);
      const countLine = el('p'); countLine.append(el('b', `${count} of ${total} items compared`));
      box.append(countLine, el('p', 'You can leave this page. Nothing will change until you review and approve the proposal.', 'linear-setup-muted'));
      if (data.hold) box.append(el('p', data.hold === 'signed-out' ? 'Sign in to Linear again first.' : 'Turn Linear on for this project first.', 'linear-setup-warning'));
      if (problem === 'project-leads-off') box.append(el('p', 'Project leads are off. Turn them on in Settings to compare your board.', 'linear-setup-warning'));
      if (problem === 'restarting') box.append(el('p', 'Restarting your project lead…'));
      if (problem === 'stopped' || problem?.kind === 'restart-failed') {
        box.append(el('p', 'Your project lead stopped before finishing.', 'linear-setup-warning'));
        if (problem?.reason) box.append(el('p', problem.reason, 'v-error'));
        const actions = el('div', null, 'linear-setup-actions');
        actions.append(api.button('Restart lead and ask again', () => api.act('wake', {}, 'wake')));
        box.append(actions);
        const err = api.errorNode('wake'); if (err) box.append(err);
      }
      host.replaceChildren(box);
    }
    function renderActive(host, data) {
      const job = data.job, rows = job.rows, total = rows.length;
      const done = rows.filter(row => !['pending', 'refused'].includes(rowOutcome(row))).length;
      const moving = job.state === 'running';
      const createdLabels = job.labels.filter(isCreatedLabel).length;
      const createdIssues = rows.filter(row => rowOutcome(row) === 'create').length;
      const linked = rows.filter(row => rowOutcome(row) === 'link').length;
      const pending = rows.filter(row => rowOutcome(row) === 'pending');
      const refused = [
        ...job.labels.filter(labelNeedsAttention).map(label => ({ title: label.name, text: label.result.text })),
        ...rows.filter(row => rowOutcome(row) === 'refused').map(row => ({ title: row.title, text: row.result.text }))
      ];
      const errSlot = moving ? 'pause' : job.can_resume ? 'resume' : 'start';
      const sig = JSON.stringify([job.state, job.reason, job.waiting, job.can_resume, job.rev, done, total, data.hold, createdLabels, createdIssues, linked,
        pending.map(r => rowOutcome(r, true)), refused, api.errorText(errSlot), api.busy(), api.proposal.dirty()]);
      if (host._sig === sig) return;
      host._sig = sig;
      resumeBtn = null;
      const frag = document.createDocumentFragment();
      if (job.state === 'stopped') {
        const warning = card('Setup stopped', job.reason || 'Linear refused a change. Then resume.');
        warning.classList.add('linear-setup-stopped'); frag.append(warning);
      }
      if (job.state === 'paused' && job.reason) frag.append(card('Setup paused', job.reason));
      const box = card(moving ? 'Moving your board to Linear' : `${done} of ${total} items finished`,
        moving ? 'Creating issues and linking board items.' : '');
      bar(box, done, total);
      if (moving) {
        const countLine = el('p'); countLine.append(el('b', `${done} of ${total} items finished`));
        box.append(countLine, el('p', job.waiting || 'You can leave this page and return to see progress.', 'linear-setup-muted'));
        const actions = el('div', null, 'linear-setup-actions');
        actions.append(api.button('Pause setup', () => api.act('pause', {}, 'pause')));
        box.append(actions);
        const err = api.errorNode('pause'); if (err) box.append(err);
      } else if (job.can_resume) {
        box.append(el('p', 'Completed work is saved. Resume will continue with the remaining items.'));
        if (data.hold) box.append(el('p', data.hold === 'signed-out' ? 'Sign in to Linear again first.' : 'Turn Linear on for this project first.', 'linear-setup-warning'));
        const actions = el('div', null, 'linear-setup-actions');
        const action = api.button('Resume setup', () => api.act('resume', { rev: job.rev }, 'resume'), 'primary');
        action.disabled ||= Boolean(data.hold) || api.proposal.dirty();
        resumeBtn = action;
        actions.append(action); box.append(actions);
        const err = api.errorNode('resume'); if (err) box.append(err);
      } else {
        const actions = el('div', null, 'linear-setup-actions');
        actions.append(api.button('Start again', () => api.act('start', {}, 'start'), 'primary'));
        box.append(actions);
        const err = api.errorNode('start'); if (err) box.append(err);
      }
      frag.append(box);
      if (moving) {
        const details = card('Completed', `${plural(createdLabels, 'label')} created · ${plural(createdIssues, 'issue')} created · ${plural(linked, 'item')} linked`);
        details.classList.add('linear-setup-progress-details');
        details.append(el('hr'), el('h3', 'Up next'), el('p',
          `${plural(pending.filter(r => rowOutcome(r, true) === 'create').length, 'issue')} to create · ${plural(pending.filter(r => rowOutcome(r, true) === 'link').length, 'item')} to link · ${plural(pending.filter(r => rowOutcome(r, true) === 'merge').length, 'idea')} to merge · ${plural(pending.filter(r => rowOutcome(r, true) === 'drop').length, 'idea')} to drop · ${plural(pending.filter(r => rowOutcome(r, true) === 'leave').length, 'item')} to leave`));
        frag.append(details);
      } else if (refused.length) {
        const attention = el('section', null, 'linear-setup-group');
        const head = el('div', null, 'linear-setup-group-head');
        const h = el('h4', 'Needs attention '); h.append(el('span', String(refused.length), 'linear-setup-muted'));
        head.append(h); attention.append(head);
        for (const item of refused) {
          const row = el('div', null, 'linear-setup-row');
          const copy = el('div', null, 'linear-setup-row-copy');
          copy.append(el('strong', item.title), el('div', item.text, 'linear-setup-warning'));
          row.append(copy); attention.append(row);
        }
        frag.append(attention);
      }
      host.replaceChildren(frag);
    }
    function renderFinished(host, data) {
      const job = data.job, rows = job.rows;
      const createdLabels = job.labels.filter(isCreatedLabel);
      const created = rows.filter(row => rowOutcome(row) === 'create').length;
      const linked = rows.filter(r => rowOutcome(r) === 'link').length;
      const merged = rows.filter(r => rowOutcome(r) === 'merge').length;
      const dropped = rows.filter(r => rowOutcome(r) === 'drop').length;
      const left = rows.filter(r => rowOutcome(r) === 'leave').length;
      const already = rows.filter(r => rowOutcome(r) === 'already').length;
      const skipped = rows.filter(v => rowOutcome(v) === 'skipped');
      const handled = rows.filter(v => !['skipped', 'pending', 'refused'].includes(rowOutcome(v)));
      const sig = JSON.stringify(['finished', rows.length, created, linked, merged, dropped, left, already, createdLabels.map(l => l.name),
        skipped.map(r => [r.title, r.result.text]), handled.map(r => [r.title, r.result.text]), job.new_items, detailsOpen, api.errorText('start'), api.busy()]);
      if (host._sig === sig) return;
      host._sig = sig;
      const box = card('✓ Board moved to Linear', `All ${rows.length} items were handled.`, 'linear-setup-done');
      box.append(el('hr'),
        boldLine(created, `${created === 1 ? 'issue' : 'issues'} created`),
        boldLine(linked, `${linked === 1 ? 'item' : 'items'} linked to existing issues`),
        boldLine(merged, `${merged === 1 ? 'idea' : 'ideas'} merged and permanently removed from the board`),
        boldLine(dropped, `${dropped === 1 ? 'redundant idea' : 'redundant ideas'} permanently removed from the board`),
        boldLine(left, `${left === 1 ? 'item' : 'items'} left as ${left === 1 ? 'it was' : 'they were'}`)
      );
      if (already) box.append(boldLine(already, `${already === 1 ? 'item' : 'items'} already had an issue`));
      if (skipped.length) box.append(boldLine(skipped.length, `${skipped.length === 1 ? 'item' : 'items'} skipped`));
      if (createdLabels.length) {
        box.append(el('hr'), boldLine(createdLabels.length, `${createdLabels.length === 1 ? 'label' : 'labels'} created: ${createdLabels.map(l => l.name).join(', ')}`));
      }
      box.append(el('p', 'No existing Linear issues were closed.', 'linear-setup-muted'));
      for (const row of skipped) box.append(el('p', `${row.title}: ${row.result.text}`, 'linear-setup-warning'));
      if (job.new_items) {
        const added = job.new_items === 1
          ? '1 item was added since. Start again to include it.'
          : `${job.new_items} items were added since. Start again to include them.`;
        box.append(el('p', added));
      }
      const board = el('a', 'Go to board', 'btn primary');
      const params = new URLSearchParams(location.search); params.set('tab', 'board'); board.href = location.pathname + '?' + params;
      const detail = el('div'); detail.hidden = !detailsOpen;
      for (const row of handled) detail.append(el('p', `${row.title}: ${row.result.text}`));
      const actions = el('div', null, 'linear-setup-actions');
      actions.append(board, api.button(detailsOpen ? 'Hide details' : 'View details', () => { detailsOpen = !detailsOpen; renderFinished(host, api.data()); }),
        api.button('Start again', () => api.act('start', {}, 'start')));
      box.append(actions);
      const err = api.errorNode('start'); if (err) box.append(err);
      box.append(detail);
      host.replaceChildren(box);
    }
    function render(container) {
      const data = api.data(), state = data.job.state;
      if (!root) {
        root = el('div', null, 'linear-setup-progress');
        topHost = el('div'); editableHost = el('div');
        root.append(topHost, editableHost);
      }
      if (root.parentNode !== container) container.replaceChildren(root);
      if (state === 'comparing') { renderComparing(topHost, data); editableHost.replaceChildren(); }
      else if (state === 'finished') { renderFinished(topHost, data); editableHost.replaceChildren(); }
      else {
        renderActive(topHost, data);
        if (state === 'running') editableHost.replaceChildren();
        else api.proposal.renderEditable(editableHost);
      }
    }
    return { render };
  }
  window.LinearSetupProgress = { create };
})();
