(function () {
  'use strict';
  if (window.WCLinearCreateCard) return;

  const RESOURCE_LABEL = { label: 'Label', team: 'Team', state: 'Workflow state', project: 'Project' };
  const STATE_TYPE = { backlog: 'Backlog', unstarted: 'Todo', started: 'In progress', completed: 'Done', canceled: 'Canceled' };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function kindLabel(item) {
    const base = RESOURCE_LABEL[item.resource] || item.resource || 'Item';
    if (item.resource === 'state' && item.type) return base + ' · ' + (STATE_TYPE[item.type] || item.type);
    return base;
  }

  function scopeText(card) {
    const parts = [];
    if (card.workspace) parts.push(card.workspace + ' workspace');
    if (card.team) parts.push(card.team + ' team');
    return parts.join(' · ');
  }

  function summaryHeading(results) {
    const created = results.filter((r) => r && r.status === 'created').length;
    const already = results.filter((r) => r && r.status === 'already').length;
    const refused = results.filter((r) => r && r.status === 'refused').length;
    const parts = [];
    if (created) parts.push(created + ' created');
    if (already) parts.push(already + ' already there');
    if (refused) parts.push(refused + ' not created');
    return parts.length ? parts.join(', ') : 'Creating in Linear…';
  }

  function setupHref(thread) {
    if (!thread || !thread.machine || !thread.project) return null;
    const query = new URLSearchParams({ machine: thread.machine, project: thread.project, tab: 'settings' });
    return '/wheelchair/app/projects?' + query.toString() + '#linear-setup';
  }

  function addSetupLink(box, thread, actions) {
    const href = setupHref(thread);
    if (!href || !box || box.querySelector('.wc-setup-open-link')) return;
    const link = el('a', 'btn primary wc-setup-open-link', 'Open setup');
    link.href = href;
    if (actions) {
      actions.prepend(link);
      return;
    }
    const existing = box.querySelector('.actions');
    if (existing) {
      existing.prepend(link);
      return;
    }
    const dismiss = [...box.querySelectorAll('button')].find((btn) => btn.textContent === 'Dismiss');
    if (dismiss) box.insertBefore(link, dismiss);
    else box.appendChild(link);
  }

  function draw(card, box, { off = false, onPick } = {}) {
    const items = Array.isArray(card.items) ? card.items : [];
    const results = Array.isArray(card.results) ? card.results : [];
    const approved = Boolean(card.approved);
    const declined = card.answered && card.answered_value === "don't create";
    const after = approved || declined || Boolean(card.retracted_at);

    box.appendChild(el('div', 'lc-eyebrow', after ? 'Linear creation' : 'Approval needed'));
    box.appendChild(el('h3', '', approved ? summaryHeading(results) : declined ? 'Not created' : 'Create in Linear?'));
    if (!after && card.why) box.appendChild(el('p', 'lc-why', card.why));

    const scope = scopeText(card);
    if (scope) box.appendChild(el('div', 'lc-scope', scope));

    const list = el('ul', 'lc-list');
    items.forEach((item, index) => {
      const li = el('li');
      li.appendChild(el('b', '', item.name || ''));
      const res = results[index];
      const base = kindLabel(item);
      const resBase = RESOURCE_LABEL[item.resource] || item.resource || 'Item';
      if (res && res.status === 'created') li.appendChild(el('span', 'lc-kind good', resBase + ' · Created'));
      else if (res && res.status === 'already') li.appendChild(el('span', 'lc-kind good', resBase + ' · Already there'));
      else if (res && res.status === 'refused') li.appendChild(el('span', 'lc-kind warn', resBase + ' · Not created'));
      else li.appendChild(el('span', 'lc-kind', base));
      list.appendChild(li);
    });
    box.appendChild(list);

    if (approved) {
      const seen = new Set();
      for (const res of results) {
        if (!res || res.status !== 'refused' || !res.text || seen.has(res.text)) continue;
        seen.add(res.text);
        box.appendChild(el('p', 'lc-reason', res.text));
      }
      box.appendChild(el('span', 'lc-tag', 'Create approved'));
      return;
    }

    if (declined) {
      box.appendChild(el('span', 'lc-tag declined', "Don't create"));
      return;
    }

    if (!card.retracted_at) {
      const actions = el('div', 'lc-actions');
      for (const [value, label, cls] of [['create', 'Create', 'primary'], ["don't create", "Don't create", '']]) {
        const btn = el('button', cls, label);
        btn.type = 'button';
        btn.disabled = Boolean(off);
        btn.dataset.option = value;
        if (onPick) btn.addEventListener('click', () => onPick(value));
        actions.appendChild(btn);
      }
      box.appendChild(actions);
    }
  }

  window.WCLinearCreateCard = { draw, setupHref, addSetupLink };
})();
