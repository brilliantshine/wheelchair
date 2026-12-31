'use strict';
(() => {
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, action) => {
    const node = el('button', '', text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  };
  function dialog(title, opener) {
    const overlay = el('div', 'board-linear-overlay');
    const box = el('div', 'board-linear-dialog');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const heading = el('h3', '', title);
    heading.id = 'board-linear-dialog-title';
    box.setAttribute('aria-labelledby', heading.id);
    box.append(heading);
    overlay.append(box);
    document.body.append(overlay);
    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', keys, true);
      if (opener?.isConnected) opener.focus();
      else if (opener?.dataset.itemId) document.querySelector(`[data-item-id="${CSS.escape(opener.dataset.itemId)}"] .board-linear-menu-button`)?.focus();
    };
    function keys(event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab') return;
      const controls = [...box.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]')];
      if (!controls.length) { event.preventDefault(); return; }
      const index = controls.indexOf(document.activeElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); controls.at(-1).focus(); }
      else if (!event.shiftKey && (index === -1 || index === controls.length - 1)) { event.preventDefault(); controls[0].focus(); }
    }
    document.addEventListener('keydown', keys, true);
    return { box, close, focus: () => box.querySelector('input, button')?.focus() };
  }
  function problemText(problem, owner) {
    if (!problem) return '';
    let text;
    if (problem.kind === 'refused') text = 'Linear refused this change.';
    else if (problem.kind === 'taken') text = `${problem.name} has this now.`;
    else if (problem.field === 'lane') text = "This moved in Linear. Your change wasn't sent.";
    else if (problem.field === 'category') text = "Its labels changed in Linear. Your change wasn't sent.";
    else text = `${problem.name ? problem.name + ' has' : 'Nobody has'} this now. Your change wasn't sent.`;
    if (problem.field === 'take-on' && !owner?.me) text += " This issue wasn't assigned to you.";
    return text;
  }
  function ownerName(owner) { return owner ? (owner.me ? 'You' : owner.name) : 'Nobody'; }
  function issuePart(item, openUnlink) {
    const issue = item.issue;
    if (!issue) return null;
    const row = el('div', 'board-linear-issue');
    if (issue.identifier && issue.url) {
      const link = el('a', '', issue.identifier);
      link.href = issue.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
      row.append(link);
    } else row.append(el('span', '', issue.identifier || 'Creating issue…'));
    if (issue.status !== 'deleted' && issue.status !== 'creating') {
      const owner = el('span', 'board-linear-owner');
      const avatar = el('span', 'board-linear-avatar' + (issue.assignee?.me ? ' me' : !issue.assignee ? ' empty' : ''), issue.assignee?.me ? 'ME' : issue.assignee ? issue.assignee.name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase() : '—');
      avatar.setAttribute('aria-hidden', 'true');
      owner.append(avatar, document.createTextNode(ownerName(issue.assignee)));
      row.append(owner);
    }
    const note = issue.status === 'done' ? 'Done in Linear' : issue.status === 'cancelled' ? 'Cancelled in Linear' : issue.status === 'deleted' ? 'Deleted in Linear, or you no longer have access' : problemText(issue.problem, issue.assignee);
    if (note) {
      const text = el('div', 'board-linear-note' + (issue.status === 'deleted' ? ' attention' : ''), note);
      if (issue.status === 'deleted' && !item.is_issue) text.append(' ', button('Unlink issue', openUnlink));
      row.append(text);
    }
    return row;
  }
  function banner(linear, identity, items) {
    if (!linear?.on) return null;
    if (linear.state === 'ok') {
      const deleted = items.find(item => !item.is_issue && item.issue?.status === 'deleted');
      return deleted ? el('div', 'board-linear-banner', `${deleted.issue.identifier} was deleted in Linear. The thread is still here.`) : null;
    }
    const node = el('div', 'board-linear-banner');
    if (linear.state === 'ended') {
      node.append(document.createTextNode('You’re signed out of Linear. '));
      const link = el('a', '', 'Reconnect in settings →');
      link.href = '/wheelchair/app/projects?' + new URLSearchParams({ ...identity, tab: 'settings' }) + '#linear';
      node.append(link);
    } else node.textContent = `Can’t reach Linear. The board still works. ${linear.waiting || 0} ${(linear.waiting || 0) === 1 ? 'change is' : 'changes are'} waiting to be sent. We’ll keep trying.`;
    return node;
  }
  function menu(item, context) {
    if (item.is_issue) return null;
    const trigger = button('⋯', () => {
      const view = dialog(item.title, trigger);
      const action = button(item.issue ? 'Unlink issue' : 'Link an existing issue', () => {
        view.close();
        if (item.issue) unlink(item, context, trigger); else link(item, context, trigger);
      });
      action.className = 'board-linear-result';
      const actions = el('div', 'board-linear-actions');
      actions.append(button('Close', view.close));
      view.box.append(action, actions);
      view.focus();
    });
    trigger.className = 'board-linear-menu-button';
    trigger.dataset.itemId = item.id;
    trigger.setAttribute('aria-label', `Actions for ${item.title}`);
    return trigger;
  }
  function unlink(item, context, opener) {
    const view = dialog(`Unlink ${item.issue.identifier || 'issue'}?`, opener);
    view.box.append(el('p', '', `${item.title} will stay on this board. The issue will stay in Linear.`));
    const actions = el('div', 'board-linear-actions');
    const confirm = button('Unlink', async () => {
      confirm.disabled = true;
      try { await context.post('unlink', { thread: item.id }); await context.refresh(); view.close(); }
      catch (error) { confirm.disabled = false; message.textContent = error.message; }
    });
    confirm.className = 'primary';
    const message = el('p', 'board-linear-error'); message.setAttribute('role', 'alert');
    actions.append(button('Cancel', view.close), confirm); view.box.append(message, actions); view.focus();
  }
  function link(item, context, opener) {
    const view = dialog('Link an issue', opener);
    const input = el('input'); input.placeholder = 'Search by title or issue number'; input.setAttribute('aria-label', 'Search issues');
    const results = el('div', 'board-linear-results');
    const actions = el('div', 'board-linear-actions'); actions.append(button('Cancel', view.close));
    view.box.append(input, results, actions);
    let timer, sequence = 0;
    async function search() {
      const ticket = ++sequence;
      results.textContent = 'Searching…';
      try {
        const answer = await context.search(input.value);
        if (ticket !== sequence || !view.box.isConnected) return;
        results.replaceChildren();
        if (!answer.items.length) results.textContent = 'No issues found.';
        for (const issue of answer.items) {
          const choice = button('', async () => {
            choice.disabled = true;
            try { await context.post('link', { thread: item.id, issue: issue.id }); await context.refresh(); view.close(); }
            catch (error) { choice.disabled = false; results.append(el('p', 'board-linear-error', error.message)); }
          });
          choice.className = 'board-linear-result'; choice.disabled = Boolean(issue.linked_to);
          choice.append(el('strong', '', `${issue.identifier} · ${issue.title}`), el('span', '', ownerName(issue.assignee)));
          if (issue.linked_to) choice.append(el('span', '', `Already linked to ${issue.linked_to.title}.`));
          results.append(choice);
        }
      } catch (error) { if (ticket === sequence && view.box.isConnected) results.textContent = error.message === 'linear-offline' ? 'Linear can’t be reached. Try again when it is available.' : error.message === 'linear-ended' ? 'You’re signed out of Linear. Reconnect in project settings.' : error.message; }
    }
    input.addEventListener('input', () => { clearTimeout(timer); sequence++; timer = setTimeout(search, 200); });
    search(); view.focus();
  }
  window.WCBoardLinear = { dialog, problemText, ownerName, issuePart, banner, menu, unlink };
})();
