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
  let activeDialog;
  function dismissDialog() { activeDialog?.(); }
  function dialog(title, opener) {
    dismissDialog();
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
    function dismiss() {
      overlay.remove();
      document.removeEventListener('keydown', keys, true);
      activeDialog = null;
    }
    activeDialog = dismiss;
    const close = () => {
      if (activeDialog !== dismiss) return;
      dismiss();
      if (opener?.isConnected) opener.focus();
      else if (opener?.dataset.itemId) document.querySelector(`[data-item-id="${CSS.escape(opener.dataset.itemId)}"] ${opener.dataset.focusSelector || '.board-linear-menu-button'}`)?.focus();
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
  function problemText(problem, owner, identifier) {
    if (!problem) return '';
    const about = problem.about || problem.field;
    let text;
    if (problem.kind === 'refused') {
      text = identifier ? `Linear refused this change for ${identifier}.` : 'Linear refused this change.';
      if (identifier && about === 'owner') {
        text += owner ? ` It still belongs to ${owner.me ? 'you' : owner.name}.` : ' Nobody has it.';
      }
    }
    else if (problem.kind === 'taken') text = `${problem.name} has this now.`;
    else if (about === 'lane') text = `${identifier || 'This'} moved in Linear. Your change wasn't sent.`;
    else if (about === 'category') text = `${identifier ? identifier + "'s" : 'Its'} labels changed in Linear. Your change wasn't sent.`;
    else text = `${problem.name ? problem.name + ' has' : 'Nobody has'} ${identifier || 'this'} now. Your change wasn't sent.`;
    if (problem.field === 'take-on' && !owner?.me) text += " This issue wasn't assigned to you.";
    return text;
  }
  function noteActions(first, second) {
    const actions = el('span', 'board-linear-note-actions');
    actions.append(first, ' · ', second);
    return actions;
  }
  function statusText({ status }) {
    return { done: 'Done in Linear', cancelled: 'Cancelled in Linear', deleted: 'Deleted in Linear, or you no longer have access' }[status] || '';
  }
  function ownerName(owner) { return owner ? (owner.me ? 'You' : owner.name) : 'Nobody'; }
  function issueLink(issue, label) {
    const link = el('a', '', label);
    link.href = issue.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }
  function issuePart(item, openUnlink, context) {
    const issue = item.issue;
    if (!issue) return null;
    const row = el('div', 'board-linear-issue');
    if (issue.identifier && issue.url) {
      row.append(issueLink(issue, issue.identifier));
    } else row.append(el('span', '', issue.identifier || 'Creating issue…'));
    if (issue.status !== 'deleted' && issue.status !== 'creating') {
      const owner = el('span', 'board-linear-owner');
      const avatar = el('span', 'board-linear-avatar' + (issue.assignee?.me ? ' me' : !issue.assignee ? ' empty' : ''), issue.assignee?.me ? 'ME' : issue.assignee ? issue.assignee.name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase() : '—');
      avatar.setAttribute('aria-hidden', 'true');
      owner.append(avatar, document.createTextNode(ownerName(issue.assignee)));
      if (context) {
        owner.dataset.itemId = item.id;
        owner.dataset.focusSelector = '.board-linear-owner';
        owner.tabIndex = 0;
        owner.setAttribute('role', 'button');
        owner.setAttribute('aria-label', 'Reassign ' + item.title);
        owner.addEventListener('click', () => assign(item, context, owner));
        owner.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            owner.click();
          }
        });
      }
      row.append(owner);
    }
    if (issue.handoff?.state === 'return' && !item.is_issue) {
      row.append(el('span', 'board-linear-thread-id', 'wc-' + item.id.slice(0, 4)));
    }
    const note = statusText(issue);
    if (note) {
      const text = el('div', 'board-linear-note' + (issue.status === 'deleted' ? ' attention' : ''), note);
      if (issue.status === 'deleted' && !item.is_issue) {
        const action = button('Unlink issue', () => openUnlink(action));
        action.dataset.itemId = item.id;
        action.dataset.focusSelector = '.board-linear-note button';
        text.append(' ', action);
      }
      row.append(text);
    }
    if (issue.problem) {
      const problem = issue.problem;
      const text = el('div', 'board-linear-note attention', problemText(problem, issue.assignee));
      if (context) {
        const taken = problem.kind === 'taken';
        const retry = button(taken ? 'Take it back' : 'Try again', () => taken
          ? context.act('assign', { issue: issue.id, assignee_id: context.me.id, seen: issue.seen })
          : context.act('retry', { issue: issue.id, field: problem.field }));
        const dismiss = button('Dismiss', () => context.act('dismiss', { issue: issue.id, field: problem.field }));
        text.append(' ', noteActions(retry, dismiss));
      }
      row.append(text);
    }
    if (issue.waiting && issue.status !== 'creating') row.append(el('div', 'board-linear-note attention', '◷ Change waiting'));
    return row;
  }
  function banner(linear, identity, items, context) {
    if (!linear?.on) return null;
    if (linear.state === 'ok') {
      const problems = items.filter(item => item.issue?.problem && item.issue.problem.kind !== 'taken');
      if (problems.length) {
        const item = problems[0];
        const problem = item.issue.problem;
        const node = el('div', 'board-linear-banner board-linear-problem');
        node.append(document.createTextNode(problemText(problem, item.issue.assignee, item.issue.identifier)));
        if (problems.length > 1) {
          const count = problems.length - 1;
          node.append(document.createTextNode(` ${count} more ${count === 1 ? 'change needs' : 'changes need'} a look.`));
        }
        if (problem.kind === 'refused' && context) {
          const retry = button('Try again', () => context.act('retry', { issue: item.issue.id, field: problem.field }));
          retry.dataset.itemId = item.id;
          retry.dataset.focusSelector = '.board-linear-banner button';
          node.append(' ', retry);
        }
        return node;
      }
      const deleted = items.find(item => !item.is_issue && item.issue?.status === 'deleted');
      return deleted ? el('div', 'board-linear-banner', `${deleted.issue.identifier} was deleted in Linear. The thread is still here.`) : null;
    }
    const node = el('div', 'board-linear-banner');
    if (linear.state === 'ended') {
      node.append(document.createTextNode('You’re signed out of Linear. '));
      const link = el('a', '', 'Reconnect in settings →');
      link.href = '/wheelchair/app/projects?' + new URLSearchParams({ ...identity, tab: 'settings' }) + '#linear';
      node.append(link);
    } else node.textContent = `Can’t reach Linear. The board still works. ${linear.waiting ? `${linear.waiting} ${linear.waiting === 1 ? 'change is' : 'changes are'} waiting to be sent. ` : ''}We’ll keep trying.`;
    return node;
  }
  function menu(item, context) {
    const trigger = button('⋯', () => {
      const view = dialog(item.title, trigger);
      if (item.issue && item.issue.status !== 'creating' && item.issue.status !== 'deleted') {
        const reassign = button('Reassign issue', () => { view.close(); assign(item, context, trigger); });
        reassign.className = 'board-linear-result';
        view.box.append(reassign);
      }
      if (!item.is_issue) {
        const action = button(item.issue ? `Unlink ${item.issue.identifier || 'issue'}` : 'Link an existing issue', () => {
          view.close();
          if (item.issue) unlink(item, context, trigger); else link(item, context, trigger);
        });
        action.className = 'board-linear-result';
        view.box.append(action);
        if (!item.issue) {
          const createAction = button('Create an issue', () => { view.close(); create(item, context, trigger); });
          createAction.className = 'board-linear-result';
          view.box.append(createAction);
        }
      }
      const actions = el('div', 'board-linear-actions');
      actions.append(button('Close', view.close));
      view.box.append(actions);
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
      catch (error) { confirm.disabled = false; message.textContent = words(error); }
    });
    confirm.className = 'primary';
    const message = el('p', 'board-linear-error');
    message.setAttribute('role', 'alert');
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
      if (!view.box.isConnected) return;
      const ticket = ++sequence;
      results.textContent = 'Searching…';
      try {
        const answer = await context.search(input.value);
        if (ticket !== sequence || !view.box.isConnected) return;
        results.replaceChildren();
        if (!answer.items.length) results.textContent = 'No issues found.';
        if (answer.more) results.append(el('p', 'board-linear-note', 'Keep typing to narrow this down.'));
        for (const issue of answer.items) {
          const choice = button('', async () => {
            choice.disabled = true;
            try { await context.post('link', { thread: item.id, issue: issue.id }); await context.refresh(); view.close(); }
            catch (error) { choice.disabled = false; results.append(el('p', 'board-linear-error', words(error))); }
          });
          choice.className = 'board-linear-result'; choice.disabled = Boolean(issue.linked_to);
          choice.append(el('strong', '', `${issue.identifier} · ${issue.title}`), el('span', '', ownerName(issue.assignee)));
          if (statusText(issue)) choice.append(el('span', '', statusText(issue)));
          if (issue.linked_to) choice.append(el('span', '', `Already linked to ${issue.linked_to.title}.`));
          results.append(choice);
        }
      } catch (error) { if (ticket === sequence && view.box.isConnected) results.textContent = words(error); }
    }
    input.addEventListener('input', () => { clearTimeout(timer); sequence++; timer = setTimeout(search, 200); });
    search(); view.focus();
  }
  function words(error) {
    return error.detail || (error.message === 'linear-offline' ? 'Linear can’t be reached. Try again when it is available.' : error.message === 'linear-ended' ? 'You’re signed out of Linear. Reconnect in project settings.' : error.message);
  }
  const handoffLabels = {
    ready: ['Handoff attached', 'Pick up handoff →'],
    return: ['Newer handoff', 'Pick up return →'],
    blocked: ['Access needed', 'Check access again'],
    recover: ['Pickup incomplete', 'Resume pickup →']
  };
  function handoffSize(bytes) {
    if (!Number.isSafeInteger(bytes) || bytes < 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1000 * 1024) return Math.round(bytes / 1024) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }
  function handoffFileFacts(handoff, returning) {
    const size = handoffSize(handoff.size_bytes);
    const shared = Date.parse(handoff.shared_at);
    const time = !returning && Number.isFinite(shared)
      ? new Date(shared).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
    if (!handoff.from && !size && !time) return null;
    const row = el('div');
    Object.assign(row.style, { display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '3px 8px' });
    if (handoff.from) {
      const sender = el('span', '', returning ? 'Returned by ' : 'From ');
      sender.append(el('strong', '', handoff.from));
      row.append(sender);
    }
    if (size || time) row.append(el('span', '', [size, time].filter(Boolean).join(' · ')));
    return row;
  }
  function handoffBlocker(summary, handoff) {
    const headings = {
      'repository-access': 'Missing GitHub repository access',
      'repository-mismatch': 'GitHub repository does not match',
      'repository-unavailable': 'Could not check the GitHub repository'
    };
    const missingAccess = handoff.reason_kind === 'repository-access';
    summary.append(el('strong', '', headings[handoff.reason_kind] || 'Handoff access'));
    if (!missingAccess || !handoff.branch || !handoff.head) summary.append(el('div', '', handoff.reason));
    if (!handoff.repository || !handoff.branch || !handoff.head) return;
    const location = el('div', '', missingAccess ? 'Your machine can’t read ' : 'Handoff repository ');
    location.append(el('code', '', handoff.repository), missingAccess ? ' to verify branch ' : ' · branch ',
      el('code', '', `${handoff.branch} @ ${handoff.head}`), '.');
    summary.append(location);
  }
  function handoffPart(card, meta, item, context, open) {
    const issue = item.issue;
    const handoff = issue?.handoff;
    if (!handoff || !Object.hasOwn(handoffLabels, handoff.state)) return false;
    const [state, action] = handoffLabels[handoff.state];
    const blocked = handoff.state === 'blocked';
    const returning = handoff.state === 'return';
    card.classList.add('board-linear-handoff');
    if (blocked) card.classList.add('board-linear-handoff-blocked');
    if (returning) card.classList.add('board-linear-handoff-return');
    if (item.is_issue) meta.firstElementChild.remove();
    else if (returning) meta.firstElementChild.textContent = 'Handed off';
    meta.prepend(el('span', 'board-pill ' + (blocked ? 'warn' : 'blue'), state));
    if (blocked) meta.insertBefore(el('span', 'board-pill', 'Handoff attached'), meta.children[1]);
    const summary = el('div', 'board-linear-handoff-summary');
    if (blocked) handoffBlocker(summary, handoff);
    else {
      if (handoff.reason) summary.append(el('div', '', handoff.reason));
      const facts = handoffFileFacts(handoff, returning);
      if (facts) summary.append(facts);
      if (handoff.filename) summary.append(el('code', '', handoff.filename));
    }
    if (returning && !item.is_issue) summary.append(el('div', 'board-linear-handoff-hint', `Updates handed-off thread · keeps ${issue.identifier}`));
    if (summary.childNodes.length) card.append(summary);
    const foot = el('div', 'board-foot board-linear-handoff-actions');
    const pickup = button(action, context.pickup);
    pickup.className = blocked ? '' : 'primary';
    if (context.pickupPending) pickup.setAttribute('aria-disabled', 'true');
    if (blocked && issue.url) {
      const link = issueLink(issue, 'View attachment in Linear ↗');
      link.className = 'btn board-linear-handoff-file';
      foot.append(link);
    }
    foot.append(pickup);
    if (!item.is_issue) foot.append(open);
    if (returning) card.firstElementChild.append(menu(item, context));
    else if (!blocked) foot.append(menu(item, context));
    card.append(foot);
    if (handoff.state === 'ready' && handoff.repository) {
      card.append(el('div', 'board-linear-handoff-hint', `Matches ${handoff.repository} · continues on ${issue.identifier}.`));
    }
    return true;
  }
  function handoffBanner(items) {
    const item = items.find(item => item.issue?.handoff?.state === 'blocked');
    if (!item) return null;
    const banner = el('div', 'board-linear-banner board-linear-handoff-banner');
    const reasons = {
      'repository-access': 'Repository access is missing for this handoff.',
      'repository-mismatch': 'This project’s repository does not match the handoff.'
    };
    const reason = reasons[item.issue.handoff.reason_kind] || 'Could not check the handoff repository right now.';
    banner.append(el('strong', '', `Can’t resume ${item.issue.identifier} yet`),
      el('div', '', `${reason} Nothing has been changed in Linear or on your branch.`));
    return banner;
  }
  function handoffFallback(issue) {
    if (issue?.handoff?.state !== 'blocked' || !issue.url) return null;
    const box = el('aside', 'board-linear-handoff-fallback');
    const file = issue.handoff.filename;
    box.append(el('strong', '', 'No matching Wheelchair project?'),
      el('div', '', `Download ${file || 'the handoff file'} in Linear, or ask the sender to reassign the issue.`),
      issueLink(issue, `Open ${issue.identifier} in Linear ↗`));
    return box;
  }
  // Ask before work on a teammate's issue. `proceed` runs on confirmation only.
  function takeOn({ title, text, opener, proceed, confirmText = 'Continue', cancelText = 'Cancel' }) {
    const view = dialog(title, opener);
    view.box.append(el('p', '', text));
    const actions = el('div', 'board-linear-actions');
    const confirm = button(confirmText, () => { view.close(); proceed(); });
    confirm.className = 'primary';
    actions.append(button(cancelText, view.close), confirm);
    view.box.append(actions);
    view.focus();
  }
  async function assign(item, context, opener) {
    const seen = item.issue.seen;
    const view = dialog(`Assign ${item.issue.identifier}`, opener);
    const input = el('input');
    input.placeholder = 'Search people';
    input.setAttribute('aria-label', 'Search people');
    const results = el('div', 'board-linear-results');
    view.box.append(input, results);
    const actions = el('div', 'board-linear-actions');
    actions.append(button('Cancel', view.close));
    view.box.append(actions);
    view.focus();
    try {
      const answer = await context.people(item.issue.id);
      const people = [null, ...answer.items.filter(person => person.me), ...answer.items.filter(person => !person.me).sort((a, b) => a.name.localeCompare(b.name))];
      const draw = () => {
        results.replaceChildren();
        for (const person of people) {
          const name = person?.me ? `Me · ${person.name}` : ownerName(person);
          if (!name.toLowerCase().includes(input.value.toLowerCase()) && !person?.name.toLowerCase().includes(input.value.toLowerCase())) continue;
          const choice = button(name + ((person?.id || null) === (item.issue.assignee?.id || null) ? ' ✓' : ''), async () => {
            choice.disabled = true;
            try {
              await context.post('assign', { issue: item.issue.id, assignee_id: person?.id || null, seen });
              await context.refresh();
              view.close();
            }
            catch (error) { choice.disabled = false; results.append(el('p', 'board-linear-error', words(error))); }
          });
          choice.className = 'board-linear-result';
          results.append(choice);
        }
      };
      input.addEventListener('input', draw);
      draw();
    } catch (error) { results.textContent = words(error); }
  }
  async function create(item, context, opener) {
    const view = dialog('Create issue in Linear', opener);
    const titleLabel = el('label', '', 'Title');
    const title = el('input');
    title.value = item.create_failed?.title || item.title;
    titleLabel.append(title);
    const descLabel = el('label', '', 'Description');
    const description = el('textarea');
    description.value = item.create_failed?.description || '';
    descLabel.append(description);
    const teamLabel = el('label', '', 'Team');
    const team = el('select');
    teamLabel.append(team);
    const message = el('p', 'board-linear-error');
    message.setAttribute('role', 'alert');
    const actions = el('div', 'board-linear-actions');
    const submit = button('Create issue', async () => {
      submit.disabled = true;
      try {
        await context.post('create', { thread: item.id, title: title.value, description: description.value, ...(team.value ? { team_id: team.value } : {}) });
        await context.refresh();
        view.close();
      }
      catch (error) { submit.disabled = false; message.textContent = words(error); }
    });
    submit.className = 'primary';
    submit.disabled = true;
    const loadsText = item.is_stub && !item.create_failed;
    description.disabled = Boolean(loadsText);
    actions.append(button('Cancel', view.close), submit);
    view.box.append(el('p', '', 'Teammates will see this issue in Linear.'), titleLabel, descLabel, message, actions);
    view.focus();
    try {
      const settings = await context.settings();
      const needsConnection = settings.teams.length > 1 && settings.state !== 'ok';
      if (needsConnection) message.textContent = words({ message: `linear-${settings.state}` });
      if (settings.teams.length > 1 && !needsConnection) {
        for (const option of settings.teams) {
          const node = el('option', '', option.name);
          node.value = option.id;
          team.append(node);
        }
        if (item.create_failed?.team_id) team.value = item.create_failed.team_id;
        view.box.insertBefore(teamLabel, titleLabel);
      }
      if (loadsText) {
        description.value = await context.description(item.id);
        description.disabled = false;
      }
      submit.disabled = needsConnection;
    } catch (error) { message.textContent = words(error); }
  }
  function failed(item, context) {
    const note = el('div', 'board-linear-note board-linear-failed attention', 'Linear refused to create this issue. ');
    const retry = button('Try again', () => create(item, context, retry));
    retry.dataset.itemId = item.id;
    retry.dataset.focusSelector = '.board-linear-failed button';
    note.append(noteActions(retry, button('Dismiss', () => context.act('dismiss', { issue: item.create_failed.id, field: 'create' }))));
    return note;
  }
  window.WCBoardLinear = { dialog, dismissDialog, problemText, ownerName, statusText, issuePart, banner, menu, unlink, takeOn, failed, words, handoffPart, handoffBanner, handoffFallback };

})();
