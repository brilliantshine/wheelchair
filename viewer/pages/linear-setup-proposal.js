'use strict';
(() => {
  const actions = [
    ['link', 'Link to existing issues', 'Link to an existing issue'],
    ['create', 'Create issues', 'Create an issue'],
    ['merge', 'Merge into another board item', 'Merge into another board item'],
    ['drop', 'Drop as redundant', 'Drop as redundant'],
    ['leave', 'Leave as it is', 'Leave as it is']
  ];
  const countOrder = ['create', 'link', 'merge', 'drop', 'leave'];
  const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  function link(issue) {
    if (!issue) return null;
    const text = `${issue.identifier} · ${issue.title}`;
    try {
      const url = new URL(issue.url);
      if (['http:', 'https:'].includes(url.protocol)) { const a = el('a', `${text} ↗`); a.href = url.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
    } catch { /* No usable link. */ }
    return el('span', text);
  }
  function create(api) {
    let search = '', filter = '', labelsOpen = false;
    const expanded = new Set(), collapsed = new Set(), changedRows = new Set(), changedLabels = new Set();
    let readyUi = null, editableUi = null;
    const editor = window.LinearSetupEditor.create({ ...api, onRowEdited: id => changedRows.delete(id) });

    function rowEditable(item) { return !item.locked && !['done', 'skipped'].includes(item.result?.status); }
    function labelEditable(label) { return !label.locked && !['done', 'skipped'].includes(label.result?.status) && label.result?.text !== "Can't be a Linear label"; }
    function rowSig(item, job, data) {
      const target = item.action === 'merge' ? [...job.rows.map(v => ({ item: v.item, title: v.title })), ...data.merge_targets].find(v => v.item === item.into)?.title : null;
      return JSON.stringify([item, target, changedRows.has(item.item), api.errorText(`row:${item.item}`), editor.active(item.item) ? editor.action() : null, api.busy()]);
    }
    function openEditor(item, action, replace = false) {
      const result = editor.start(item, action, { replace });
      if (result.blocked) { api.setError(`row:${item.item}`, 'Finish or cancel the open edit first.'); return false; }
      return true;
    }
    function buildRow(item, job, data) {
      const box = el('div', null, 'linear-setup-row');
      box.dataset.item = item.item;
      updateRow(box, item, job, data);
      return box;
    }
    function updateRow(box, item, job, data) {
      const sig = rowSig(item, job, data);
      if (box._sig === sig) return;
      box._sig = sig;
      const editable = rowEditable(item), editing = editor.active(item.item);
      const editorEl = editing ? editor.element() : null;
      let copy = box.querySelector(':scope > .linear-setup-row-copy');
      if (!copy) { copy = el('div', null, 'linear-setup-row-copy'); box.prepend(copy); }
      const content = [];
      content.push(el('strong', item.title));
      if (changedRows.has(item.item)) content.push(el('span', ' Changed', 'linear-setup-warning'));
      const parts = [item.kind === 'idea' ? 'Saved idea' : 'Open thread', item.category_name];
      if (item.original_action && item.original_action !== item.action) parts.push(`Changed from ${item.original_action} to ${item.action}`);
      content.push(el('div', parts.filter(Boolean).join(' · '), 'linear-setup-muted'));
      if (item.issue) {
        const line = el('div'); line.append(link(item.issue)); content.push(line);
      }
      if (item.action !== 'merge' && (item.reason || (editable && !editing && ['link', 'create'].includes(item.action)))) {
        const line = el('div', item.reason || '', `linear-setup-muted${item.issue ? ' linear-setup-joined' : ''}`);
        if (editable && !editing && ['link', 'create'].includes(item.action)) {
          if (item.reason) line.append(document.createTextNode(' '));
          line.append(api.button(item.action === 'link' ? 'Change issue' : 'Edit issue', () => openEditor(item, item.action, editing), 'linear-setup-inline-btn'));
        }
        content.push(line);
      }
      if (item.action === 'merge') {
        const target = [...job.rows.map(v => ({ item: v.item, title: v.title })), ...data.merge_targets].find(v => v.item === item.into);
        const into = el('div', 'Into: ', 'linear-setup-muted');
        if (target) {
          // A new tab, like the page's other links, so an open editor keeps its text.
          const open = el('a', target.title); open.href = '/wheelchair/app/thread?id=' + encodeURIComponent(target.item);
          open.target = '_blank'; open.rel = 'noopener noreferrer'; into.append(open);
        } else into.append(document.createTextNode('This item'));
        if (editable && !editing) into.append(document.createTextNode(' · '), api.button('Change item', () => openEditor(item, 'merge', editing), 'linear-setup-inline-btn'));
        content.push(into);
        if (item.reason) content.push(el('div', item.reason, 'linear-setup-muted linear-setup-joined'));
      }
      if (['merge', 'drop'].includes(item.action)) content.push(el('div', 'This idea will leave the board permanently.', `linear-setup-warning${item.action === 'merge' ? ' linear-setup-joined' : ''}`));
      if (item.action === 'drop' && item.attachments) content.push(el('div', 'Its attachments will be deleted.', 'linear-setup-warning'));
      if (item.locked) content.push(el('div', 'Being sent to Linear.', 'linear-setup-muted'));
      if (item.result?.text) content.push(el('div', item.result.text, item.result.status === 'refused' ? 'linear-setup-warning' : 'linear-setup-muted'));
      const errNode = api.errorNode(`row:${item.item}`);
      if (errNode) content.push(errNode);
      if (editorEl && editorEl.parentNode === copy) {
        for (const child of [...copy.childNodes]) if (child !== editorEl) child.remove();
        for (const node of content) copy.insertBefore(node, editorEl);
      } else {
        copy.replaceChildren(...content);
        if (editorEl) copy.append(editorEl);
      }
      let select = box.querySelector(':scope > select');
      if (!editable) {
        if (select) select.remove();
      } else {
        if (!select) { select = el('select'); box.append(select); }
        select.setAttribute('aria-label', `Action for ${item.title}`);
        const optSig = item.allowed.join(',');
        if (select._optSig !== optSig) {
          select._optSig = optSig;
          select.replaceChildren();
          for (const [id, , label] of actions) if (item.allowed.includes(id)) { const option = el('option', label); option.value = id; select.append(option); }
        }
        const wantedValue = editing ? editor.action() : item.action;
        if (document.activeElement !== select && select.value !== wantedValue) select.value = wantedValue;
        select.onchange = () => {
          const next = select.value;
          if (['create', 'link', 'merge'].includes(next)) {
            if (!openEditor(item, next, editing)) select.value = editing ? editor.action() : item.action;
          } else {
            if (editing) editor.close();
            changedRows.delete(item.item);
            api.act('row', { item: item.item, row_rev: item.rev, action: next }, `row:${item.item}`).then(ok => {
              if (!ok && select.isConnected && !editor.active(item.item)) {
                const current = api.data()?.job?.rows.find(row => row.item === item.item);
                if (current) select.value = current.action;
              }
            });
          }
        };
      }
    }
    function updateGroups(host, job, data) {
      const term = search.trim().toLowerCase();
      const editingId = editor.open() ? editor.item() : null;
      const existingGroups = new Map([...host.children].map(node => [node.dataset.action, node]));
      const activeGroups = [];
      for (const [action, title] of actions) {
        const hasEditing = Boolean(editingId && job.rows.some(item => item.action === action && item.item === editingId));
        const filteredOut = Boolean(filter && filter !== action);
        if (filteredOut && !hasEditing) continue;
        const list = job.rows.filter(item => item.action === action && (
          filteredOut
            ? item.item === editingId
            : (item.item === editingId || !term || [item.title, item.reason, item.issue?.identifier].some(v => v?.toLowerCase().includes(term)))
        ));
        if (!list.length) continue;
        let group = existingGroups.get(action);
        if (!group) {
          group = el('section', null, 'linear-setup-group'); group.dataset.action = action;
          const head = el('div', null, 'linear-setup-group-head');
          const toggle = el('button', null, 'linear-setup-group-toggle'); toggle.type = 'button';
          const chev = el('span', '⌄', 'linear-setup-chevron'), titleEl = el('span', title), countEl = el('span', '', 'linear-setup-muted');
          toggle.append(chev, titleEl, countEl);
          const more = el('button'); more.type = 'button'; more.className = 'linear-setup-more';
          head.append(toggle, more);
          const rowsHost = el('div', null, 'linear-setup-rows');
          group.append(head, rowsHost);
          group._parts = { toggle, chev, countEl, more, rowsHost };
        }
        const { toggle, chev, countEl, more, rowsHost } = group._parts;
        const isCollapsed = collapsed.has(action), isExpanded = expanded.has(action);
        chev.textContent = isCollapsed && !hasEditing ? '›' : '⌄';
        toggle.setAttribute('aria-expanded', String(!isCollapsed || hasEditing));
        countEl.textContent = String(list.length);
        toggle.onclick = () => { isCollapsed ? collapsed.delete(action) : collapsed.add(action); updateGroups(host, api.data().job, api.data()); };
        more.hidden = isCollapsed || list.length <= 5;
        more.textContent = isExpanded ? 'Show less' : `Show all ${list.length}`;
        more.onclick = () => { isExpanded ? expanded.delete(action) : expanded.add(action); updateGroups(host, api.data().job, api.data()); };
        rowsHost.hidden = isCollapsed && !hasEditing;
        if (!rowsHost.hidden) {
          const shown = isCollapsed
            ? list.filter(item => item.item === editingId)
            : isExpanded
              ? list
              : [...list.slice(0, 5), ...list.slice(5).filter(item => changedRows.has(item.item) || item.item === editingId)];
          const existingRows = new Map([...rowsHost.children].map(node => [node.dataset.item, node]));
          const nextRows = shown.map(item => {
            const node = existingRows.get(item.item) || buildRow(item, job, data);
            if (existingRows.has(item.item)) updateRow(node, item, job, data);
            return node;
          });
          syncChildren(rowsHost, nextRows);
        }
        activeGroups.push(group);
      }
      syncChildren(host, activeGroups);
    }
    function syncChildren(parent, wanted) {
      const keep = new Set(wanted);
      for (const child of [...parent.children]) if (!keep.has(child)) child.remove();
      for (let i = 0; i < wanted.length; i++) {
        if (parent.children[i] !== wanted[i]) parent.insertBefore(wanted[i], parent.children[i] || null);
      }
    }
    function updateLabels(host, job) {
      const sig = JSON.stringify([job.labels, labelsOpen, [...changedLabels], api.errorText('labels'), api.busy()]);
      if (host._sig === sig) return;
      host._sig = sig;
      if (!job.labels.length) { host.replaceChildren(); return; }
      const box = el('section', null, 'linear-setup-card');
      const heading = el('h3', 'Labels to create in Linear '); heading.append(el('span', String(job.labels.length), 'linear-setup-muted'));
      box.append(heading, el('p', 'These categories have no matching label.'));
      const anyEditable = job.labels.some(labelEditable);
      for (const label of job.labels) {
        const editable = labelEditable(label), isChanged = changedLabels.has(label.category);
        if (labelsOpen && editable) {
          const line = el('label', null, 'linear-setup-label'), input = el('input');
          input.type = 'checkbox'; input.checked = label.wanted; input.disabled = api.busy();
          input.onchange = () => { changedLabels.delete(label.category); api.act('label', { category: label.category, wanted: input.checked, rev: job.rev }, 'labels'); };
          line.append(input, document.createTextNode(label.name));
          if (isChanged) line.append(el('span', ' Changed', 'linear-setup-warning'));
          if (label.result?.text) line.append(el('span', label.result.text, 'linear-setup-warning'));
          box.append(line);
        } else if (labelsOpen) {
          const line = el('div', null, 'linear-setup-label');
          line.append(el('span', label.name));
          if (isChanged) line.append(el('span', ' Changed', 'linear-setup-warning'));
          if (label.locked) line.append(el('span', 'Being sent to Linear.', 'linear-setup-muted'));
          else if (label.result?.text) line.append(el('span', label.result.text, label.result.status === 'done' ? 'linear-setup-muted' : 'linear-setup-warning'));
          box.append(line);
        } else {
          const chip = el('span', label.name, 'linear-setup-chip');
          box.append(chip);
          if (isChanged) box.append(el('span', ' Changed', 'linear-setup-warning'));
          if (label.locked) box.append(el('span', ' Being sent to Linear.', 'linear-setup-muted'));
          else if (label.result?.text) box.append(el('span', ` ${label.result.text}`, label.result.status === 'done' ? 'linear-setup-muted' : 'linear-setup-warning'));
        }
      }
      if (anyEditable) {
        const button = api.button(labelsOpen ? 'Done' : 'Change labels', () => { labelsOpen = !labelsOpen; updateLabels(host, api.data().job); });
        if (labelsOpen) { const actionsRow = el('div', null, 'linear-setup-actions'); actionsRow.append(button); box.append(actionsRow); }
        else box.append(document.createTextNode(' '), button);
      }
      const err = api.errorNode('labels'); if (err) box.append(err);
      host.replaceChildren(box);
    }
    function buildReadyUi() {
      const root = el('div'), intro = el('p'), counts = el('div', null, 'linear-setup-counts');
      const newItems = el('div'), hold = el('div');
      const approval = el('section', null, 'linear-setup-card linear-setup-approve');
      const approveText = el('div'), approveSide = el('div', null, 'linear-setup-approve-side');
      const approveBtn = el('button', 'Approve and start', 'primary'); approveBtn.type = 'button';
      const approveErr = el('div');
      approveSide.append(approveBtn, approveErr);
      approval.append(approveText, approveSide);
      const controls = el('div', null, 'linear-setup-controls'), query = el('input'), select = el('select');
      query.type = 'search'; query.placeholder = '⌕ Search board items'; query.setAttribute('aria-label', 'Search board items'); query.value = search;
      const all = el('option', 'All actions'); all.value = ''; select.append(all);
      for (const [id, title] of actions) { const option = el('option', title); option.value = id; select.append(option); }
      select.value = filter; select.setAttribute('aria-label', 'Filter actions');
      const groupHost = el('div'), labelsHost = el('div');
      query.oninput = () => { search = query.value; updateGroups(groupHost, api.data().job, api.data()); };
      select.onchange = () => { filter = select.value; updateGroups(groupHost, api.data().job, api.data()); };
      controls.append(query, select);
      root.append(intro, counts, newItems, hold, approval, controls, groupHost, labelsHost);
      const syncApprove = () => {
        const d = api.data();
        approveBtn.disabled = api.busy() || Boolean(d?.hold) || editor.dirty();
      };
      editor.onSync(syncApprove);
      return { root, intro, counts, newItems, hold, approveText, approveBtn, approveErr, groupHost, labelsHost, syncApprove };
    }
    function renderReady(container) {
      const data = api.data(), job = data.job;
      if (!readyUi) readyUi = buildReadyUi();
      if (readyUi.root.parentNode !== container) container.replaceChildren(readyUi.root);
      readyUi.intro.textContent = `Your project lead compared all ${job.rows.length} board items with Linear. Review the suggestions and change any action.`;
      const countSig = JSON.stringify([job.rows.length, job.counts]);
      if (readyUi.counts._sig !== countSig) {
        readyUi.counts._sig = countSig;
        readyUi.counts.replaceChildren();
        for (const [name, count] of [['items', job.rows.length], ...countOrder.map(id => [id, job.counts[id]])]) {
          const chip = el('span', null, 'linear-setup-count');
          chip.append(el('b', String(count)), document.createTextNode(' ' + name));
          readyUi.counts.append(chip);
        }
      }
      const newSig = JSON.stringify([job.new_items, api.errorText('compare-new'), api.busy()]);
      if (readyUi.newItems._sig !== newSig) {
        readyUi.newItems._sig = newSig;
        readyUi.newItems.replaceChildren();
        if (job.new_items) {
          const added = job.new_items === 1 ? '1 item was added since. ' : `${job.new_items} items were added since. `;
          const note = el('div', added, 'linear-setup-notice');
          note.append(api.button('Compare them', () => api.act('compare-new', {}, 'compare-new')));
          const err = api.errorNode('compare-new'); if (err) note.append(err);
          readyUi.newItems.append(note);
        }
      }
      const holdText = data.hold === 'signed-out' ? 'Sign in to Linear again first.' : data.hold ? 'Turn Linear on for this project first.' : '';
      if (readyUi.hold._sig !== holdText) {
        readyUi.hold._sig = holdText;
        readyUi.hold.replaceChildren();
        if (holdText) readyUi.hold.append(el('p', holdText, 'linear-setup-warning'));
      }
      const wantedLabels = job.labels.filter(label => label.wanted).length;
      const appSig = JSON.stringify([job.counts, wantedLabels, job.over_limit, data.workspace?.name]);
      if (readyUi.approveText._sig !== appSig) {
        readyUi.approveText._sig = appSig;
        readyUi.approveText.replaceChildren(
          el('h3', 'Ready to approve'),
          el('p', `Create ${plural(job.counts.create, 'issue')} and ${plural(wantedLabels, 'label')}; link ${plural(job.counts.link, 'item')}; merge ${job.counts.merge} and permanently remove ${job.counts.merge === 1 ? 'it' : 'them'}; permanently remove ${plural(job.counts.drop, 'redundant idea')}. Leave ${plural(job.counts.leave, 'item')} as ${job.counts.leave === 1 ? 'it is' : 'they are'}.`),
          el('p', 'Existing Linear issues will not be closed. Nothing changes until you approve.', 'linear-setup-muted')
        );
        if (job.over_limit) readyUi.approveText.append(el('p', `This would bring ${data.workspace?.name || 'this workspace'} past 250 active issues. If it is on Linear's free plan, Linear will refuse the rest and setup will stop.`, 'linear-setup-warning'));
      }
      readyUi.approveBtn.onclick = () => api.act('approve', { rev: job.rev }, 'approve');
      readyUi.syncApprove();
      const appErrSig = api.errorText('approve');
      if (readyUi.approveErr._sig !== appErrSig) {
        readyUi.approveErr._sig = appErrSig;
        const err = api.errorNode('approve');
        readyUi.approveErr.replaceChildren(...(err ? [err] : []));
      }
      updateGroups(readyUi.groupHost, job, data);
      updateLabels(readyUi.labelsHost, job);
    }
    function renderEditable(container) {
      const data = api.data(), job = data.job;
      if (!editableUi) {
        const root = el('div'), groupHost = el('div'), labelsHost = el('div');
        root.append(groupHost, labelsHost);
        editableUi = { root, groupHost, labelsHost };
      }
      if (editableUi.root.parentNode !== container) container.replaceChildren(editableUi.root);
      updateGroups(editableUi.groupHost, job, data);
      updateLabels(editableUi.labelsHost, job);
    }
    function pruneEditor(job) {
      if (!editor.open()) return;
      if (!job || !['ready', 'paused', 'stopped'].includes(job.state)) { editor.close(); return; }
      const row = job.rows.find(r => r.item === editor.item());
      if (!row || !rowEditable(row)) editor.close();
    }
    return {
      renderReady,
      renderEditable,
      pruneEditor,
      editing: () => editor.open(),
      dirty: () => editor.dirty(),
      closeEditor: () => editor.close(),
      onEditorSync: fn => editor.onSync(fn),
      markChanged(beforeRows, afterRows, beforeLabels = [], afterLabels = []) {
        changedRows.clear(); changedLabels.clear();
        for (const item of afterRows) if (beforeRows.find(old => old.item === item.item)?.rev !== item.rev) changedRows.add(item.item);
        for (const label of afterLabels) {
          const old = beforeLabels.find(prev => prev.category === label.category);
          if (!old || old.name !== label.name || old.wanted !== label.wanted || old.result?.text !== label.result?.text) changedLabels.add(label.category);
        }
      },
      clearChanged() { changedRows.clear(); changedLabels.clear(); }
    };
  }
  window.LinearSetupProposal = { create };
})();
