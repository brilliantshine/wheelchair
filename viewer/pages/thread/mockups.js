// Versions, groups, replies, approvals
import { chatEl, el, button, cap } from './page.js';
import { data, isArtifact } from './thread-data.js';
import { focusChatTarget } from './navigation.js';
import { renderCard } from './cards.js';
import { popupClick, openMockups } from './mockup-overlay.js';

// ---- design groups: a reply's screens, the screens proposed for approval, and the Mockups overlay ----
// One preview per group, a list of screen names beside or beneath it. A pick is kept by occurrence and member id,
// outside the node, so polling, paging and redraws keep it. Spot drafts are owned by occurrence + card + file.
export const groupPicks = new Map();
export const LABELLED_SETS = new Set(['Agreed mockups', 'Recovered mockups']);
export const setLabel = (v) => v.display_label || v.label || null;
// The ordered ids a version added to the set before it; null when that is not known (agreed, recovered or older sets).
export const changedOf = (v) => v.changed_members || (v.baseline === 'known' || v.baseline === 'initial' ? v.changed : null) || null;
export const memberOf = (id) => data?.gallery?.members?.[id] || (data?.cards || []).find((c) => c.id === id && isArtifact(c) && c.format === 'mockup' && !c.retracted_at) || null;
export const versionAt = (vid) => data?.gallery?.versions.findIndex((v) => v.id === vid) ?? -1;
export function versionName(v) {
  if (!v) return '';
  return v.display_label || v.label || 'Version ' + (versionAt(v.id) + 1);
}
// The version a screen first appeared in, walking back from `index` while the screen stays in every set.
export function sourceVersion(id, index) {
  const versions = data.gallery.versions;
  // The server names the version that first introduced each exact card; it wins over any inference.
  const known = data.gallery.sources?.[id], at0 = known ? versions.findIndex((v) => v.id === known) : -1;
  if (at0 >= 0) return at0 + 1;
  let at = index;
  while (at >= 0 && (LABELLED_SETS.has(setLabel(versions[at])) || !versions[at].members.includes(id))) at--;
  if (at < 0) return null;
  while (at > 0 && !LABELLED_SETS.has(setLabel(versions[at - 1])) && versions[at - 1].members.includes(id)) at--;
  return at + 1;
}
// "Today · phone" names the screen Today with a phone label. Names that still match get their size, then their file.
export function screenRows(ids, resolve = memberOf) {
  const rows = ids.map((id) => {
    const card = resolve(id);
    const parts = card ? String(card.title || '').split(' · ').map((x) => x.trim()).filter(Boolean) : [];
    return { id, card, name: card ? (parts[0] || card.title || window.WCDiagram.artifactName(card)) : 'Unavailable screen', chips: parts.slice(1).map(cap) };
  });
  return screenLabels(rows, [
    (row) => row.card && row.card.width + '×' + row.card.height,
    (row) => row.card && window.WCDiagram.artifactName(row.card),
  ]);
}
export function screenLabels(rows, extras) {
  for (const extra of extras) {
    const counts = new Map();
    const key = (row) => row.name + '|' + row.chips.join('|');
    for (const row of rows) counts.set(key(row), (counts.get(key(row)) || 0) + 1);
    for (const row of rows) {
      const value = counts.get(key(row)) > 1 && extra(row);
      if (value) row.chips.push(value);
    }
  }
  return rows;
}
export function chip(text, cls) { return el('span', 'mg-chip' + (cls ? ' ' + cls : ''), text); }

// opts: occ, ids, kind, back (return fragment for full-size links), actions, head(selectedId) -> {eyebrow, title, chip},
// rowChip(id) -> node|null, note(id) -> node|null. Returns {node, update(ids), selected()}.
export function buildGroup(opts) {
  const { occ, kind } = opts;
  const resolve = opts.resolve || memberOf;
  let ids = [...opts.ids];
  const node = el('section', 'mgroup mgroup-' + kind);
  node.dataset.group = occ;
  node.setAttribute('aria-label', opts.label || 'Mockups');
  const top = el('div', 'mg-top'), titles = el('div', 'mg-titles'), eyebrowEl = el('div', 'mg-eyebrow'), titleEl = el('div', 'mg-title');
  const chipHost = el('span', 'mg-top-chip');
  titles.append(eyebrowEl, titleEl); top.append(titles, chipHost);
  const main = el('div', 'mg-main');
  const stage = el('div', 'mg-stage');
  const list = el('ol', 'mg-list'); list.setAttribute('aria-label', 'Screens');
  // A visible "Screens" heading (the overlay on a wide screen) and a phone hint on how to use a long list.
  const listHead = el('div', 'mg-list-head', 'Screens'); listHead.setAttribute('aria-hidden', 'true');
  const listHint = el('p', 'mg-list-hint');
  const noteEl = el('div', 'mg-note');
  const actions = el('div', 'mg-actions');
  const spotHost = el('div', 'mg-spot');
  const live = el('div', 'mg-live'); live.setAttribute('aria-live', 'polite');
  main.append(stage, listHead, list, listHint, noteEl, actions, spotHost);
  node.append(top, main, live);
  let mountedSig = null, rows = [], fullBase = '';
  const selected = () => {
    const want = groupPicks.get(occ);
    return ids.includes(want) ? want : ids[0] || null;
  };
  function scrollToItem(item) {
    if (!item || list.scrollHeight <= list.clientHeight) return;
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
    paintHint();
  }
  // The phone hint: where the preview stays, and how many names are scrolled out of sight above the list.
  function paintHint() {
    if (ids.length < 2) { listHint.textContent = ''; return; }
    if (ids.length <= 4) { listHint.textContent = 'Tap a name to jump to it. The preview stays above.'; return; }
    let above = 0;
    for (const li of list.children) if (li.offsetTop + li.offsetHeight <= list.scrollTop + 2) above++;
    listHint.textContent = 'Tap a name to jump to it. The preview stays above and the list scrolls inside the group; ' + (above ? above + (above === 1 ? ' more name' : ' more names') + ' above.' : 'no names above.');
  }
  list.addEventListener('scroll', paintHint, { passive: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(paintHint).observe(list);
  // A screen that goes missing or comes back changes its row's name, so the list repaints when availability changes.
  const availOf = () => ids.map((x) => (resolve(x) ? '1' : '0')).join('');
  let availSig = '';
  function paintList() {
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.member : null;
    availSig = availOf();
    rows = screenRows(ids, resolve);
    list.textContent = '';
    list.hidden = ids.length < 2;
    node.classList.toggle('dense', ids.length > 6);
    node.classList.toggle('multi', ids.length > 1);
    rows.forEach((r, i) => {
      const li = el('li', 'mg-row');
      const b = button('', 'mg-item', () => pick(r.id, { focus: true, announce: true }));
      b.dataset.member = r.id;
      const label = el('span', 'mg-label');
      label.append(el('span', 'mg-num', String(i + 1)), el('span', 'mg-name', r.name));
      for (const c of r.chips) label.append(chip(c, 'mut'));
      b.append(label);
      const extra = opts.rowChip && opts.rowChip(r.id);
      if (extra) b.append(extra);
      // A badge that shows less than it means says the rest in the row's name and tooltip.
      if (extra && extra.dataset.full) {
        const said = [String(i + 1), r.name, ...r.chips].join(' ') + ', ' + extra.dataset.full;
        b.title = said; b.setAttribute('aria-label', said);
      }
      li.append(b); list.append(li);
    });
    if (focused) list.querySelector('.mg-item[data-member="' + CSS.escape(focused) + '"]')?.focus({ preventScroll: true });
    paintHint();
  }
  function paintSelection(announce) {
    const id = selected();
    list.querySelectorAll('.mg-item').forEach((b) => { if (b.dataset.member === id) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
    // The selected row carries its own badge (e.g. Changed), so it stays beside the name whichever row is scrolled into view.
    list.querySelectorAll('.mg-sel-chip').forEach((c) => c.remove());
    const selChip = ids.length > 1 && id && opts.selectedChip ? opts.selectedChip(id) : null;
    if (selChip) { selChip.classList.add('mg-sel-chip'); list.querySelector('.mg-item[aria-current="true"]')?.append(selChip); }
    const i = ids.indexOf(id), card = id && resolve(id);
    const head = opts.head(id, i);
    eyebrowEl.textContent = head.eyebrow || ''; titleEl.textContent = head.title || '';
    chipHost.replaceChildren(...[head.chip ? chip(head.chip, 'blue') : null].filter(Boolean));
    const n = opts.note && id ? opts.note(id) : null;
    noteEl.replaceChildren(...[n].filter(Boolean)); noteEl.hidden = !n;
    const sig = id && JSON.stringify([id, card]);
    const target = opts.popupFor && id ? () => opts.popupFor(id) : null;
    actions.hidden = !id || !card || (opts.actions === false && !(target && target()));
    if (sig !== mountedSig && opts.mountStage) {
      mountedSig = sig;
      opts.mountStage(id, id ? card : null, stage);
    } else if (sig !== mountedSig) {
      mountedSig = sig;
      const focusedAction = actions.contains(document.activeElement) ? (document.activeElement.matches('.spot-btn') ? '.spot-btn' : 'a.btn') : null;
      spotHost.replaceChildren();
      if (!id) { stage.replaceChildren(el('p', 'mg-unavailable', 'There are no screens to show.')); actions.replaceChildren(); }
      else if (!card) {
        stage.replaceChildren(el('p', 'mg-unavailable', 'This screen is no longer available. It may have been retracted or removed. The other screens still open.'));
        actions.replaceChildren();
      } else {
        const rendered = renderCard(card, { owner: occ });
        stage.replaceChildren(rendered);
        const bar = rendered.querySelector('.diagram-bar');
        const link = bar?.querySelector('a.btn'), spot = bar?.querySelector('.spot-btn');
        fullBase = link ? link.getAttribute('href') : '';
        const mb = rendered.querySelector('.mockup-box');
        if (mb && card.width > 0 && card.height > 0) { mb.style.setProperty('--mw', card.width + 'px'); mb.style.setProperty('--ar', String(card.width / card.height)); }
        actions.replaceChildren(...[link, spot].filter(Boolean));
        // Open full size opens the popup on this screen; modified clicks still reach the picture page.
        if (link && target) link.addEventListener('click', (ev) => popupClick(ev, link, target));
        if (opts.actions === false && spot) spot.hidden = true;
        if (mb) window.WCDiagram.preview(mb, actions.hidden ? null : link);
        // The comment box opens under the actions, not inside the light preview stage.
        spotHost.replaceChildren(...[rendered.querySelector('.spot-box')].filter(Boolean));
        bar?.remove();
        if (focusedAction) actions.querySelector(focusedAction)?.focus();
      }
    }
    // The return fragment names the version being viewed now, so it is rebuilt even when the same card (and iframe) stays mounted.
    const fullLink = actions.querySelector('a.btn');
    if (fullLink && opts.back) fullLink.href = fullBase + '&back=' + encodeURIComponent(opts.back) + (opts.backVersion ? '&version=' + encodeURIComponent(opts.backVersion()) : '');
    if (opts.onFullSize) opts.onFullSize(fullLink);
    if (announce && id) live.textContent = (rows[i]?.name || '') + ', ' + (i + 1) + ' of ' + ids.length;
  }
  function pick(id, how = {}) {
    if (!ids.includes(id)) return;
    groupPicks.set(occ, id);
    paintSelection(how.announce);
    const item = list.querySelector('.mg-item[data-member="' + CSS.escape(id) + '"]');
    if (how.focus && item) item.focus({ preventScroll: true });
    scrollToItem(item);
    if (opts.onPick) opts.onPick(id, how);
  }
  paintList(); paintSelection(false);
  queueMicrotask(() => scrollToItem(list.querySelector('.mg-item[aria-current="true"]')));
  return {
    node, pick, selected,
    update(next) {
      const changed = next.join('\n') !== ids.join('\n');
      ids = [...next];
      if (changed || availOf() !== availSig) paintList();
      paintSelection(false);
      scrollToItem(list.querySelector('.mg-item[aria-current="true"]'));
    },
    refresh() { paintList(); paintSelection(false); },
  };
}

// ---- a designer reply in the chat ----
function replyEyebrow(reply, n) {
  const v = data.gallery?.versions.find((x) => x.id === reply.version_id), vn = v ? versionName(v) : '';
  if (reply.change === 'initial') return 'Mockups' + (vn ? ' · ' + vn : '');
  if (n === 1) return 'Updated mockup' + (vn ? ' · ' + vn : '');
  return 'Updated mockups · ' + (v && n === v.members.length ? 'all ' + n + ' screens changed' : n + ' screens changed');
}
// "Phone only": the changed screens share one label that the rest of the set does not.
function replyScope(reply) {
  const v = data.gallery?.versions.find((x) => x.id === reply.version_id);
  if (!v || reply.members.length === v.members.length) return '';
  const labels = (ids) => new Set(screenRows(ids).flatMap((r) => r.chips.slice(0, 1)));
  const mine = labels(reply.members), rest = labels(v.members.filter((id) => !reply.members.includes(id)));
  const only = mine.size === 1 ? [...mine][0] : '';
  return only && !rest.has(only) ? only + ' only' : '';
}
function replyByline(reply, key) {
  const row = el('div', 'lead-by mg-byline');
  row.append(el('span', 'lead-avatar', 'D'), el('span', 'lead-by-name', reply.byline || 'Designer'));
  if (reply.reply_to) {
    row.append(document.createTextNode(' · '));
    const link = button('reply to your message', 'mg-reply-link', () => { void focusChatTarget('row', reply.reply_to); });
    link.title = 'Show the message this answers';
    row.append(link);
  }
  return row;
}
export function renderMockupReply(reply, key) {
  const box = el('div', 'mockup-reply');
  box.append(replyByline(reply, key));
  if (reply.caption) box.append(el('p', 'mg-caption', reply.caption));
  const ids = reply.members || [];
  const openVersion = (label) => {
    const b = button(label, 'btn small mg-open-version', () => openMockups({ version: reply.version_id, openingView: 'all', opener: b, row: key }));
    return b;
  };
  if (!ids.length) {
    const sec = el('section', 'mgroup mgroup-reply mgroup-summary');
    sec.dataset.group = 'reply:' + reply.id; sec.setAttribute('aria-label', 'Mockups');
    const v = data.gallery?.versions.find((x) => x.id === reply.version_id);
    const top = el('div', 'mg-top'), titles = el('div', 'mg-titles');
    titles.append(el('div', 'mg-eyebrow', 'Mockups updated' + (v ? ' · ' + versionName(v) : '')),
      el('div', 'mg-title', reply.change === 'removed' ? 'Screens removed' : reply.change === 'reordered' ? 'Screen order changed' : 'Set changed'));
    top.append(titles); sec.append(top);
    const body = el('div', 'mg-summary');
    if (reply.change === 'removed' && reply.removed_names?.length) body.append(el('p', '', 'Removed: ' + reply.removed_names.join(', ')));
    if (reply.change === 'reordered' && v) {
      const ol = el('ol', 'mg-order');
      for (const r of screenRows(reply.order?.length ? reply.order : v.members)) ol.append(el('li', '', [r.name, ...r.chips].join(' · ')));
      body.append(el('p', '', 'The screens are now in this order:'), ol);
    }
    body.append(openVersion('Open this version'));
    sec.append(body); box.append(sec);
    return box;
  }
  const group = buildGroup({
    occ: 'reply:' + reply.id, kind: 'reply', ids, back: 'row-' + key, label: 'Updated mockups',
    popupFor: (id) => ({ version: reply.version_id, member: id, row: key, reopen: () => chatEl.querySelector('[data-group="reply:' + CSS.escape(reply.id) + '"] .mg-actions a.btn') }),
    head: (id, i) => ({ eyebrow: replyEyebrow(reply, ids.length), title: ids.length > 1 ? (screenRows(ids)[i]?.name || '') : (memberOf(id)?.title || 'Unavailable screen'),
      chip: ids.length > 1 ? (i + 1) + ' of ' + ids.length : replyScope(reply) }),
    note: (id) => {
      const text = reply.notes?.[id];
      // With a list, the badge sits on the selected row; the note keeps only its words.
      if (ids.length > 1 && !text) return null;
      const wrap = el('div', 'mg-note-line');
      if (ids.length < 2) wrap.append(chip(reply.change === 'initial' ? 'New' : 'Changed', 'ok'));
      if (text) wrap.append(el('span', '', text));
      return wrap;
    },
    selectedChip: () => chip(reply.change === 'initial' ? 'New' : 'Changed', 'ok'),
  });
  box.append(group.node);
  if (reply.change === 'mixed' || (reply.change === 'removed' && reply.removed_names?.length)) {
    const extra = el('p', 'mg-extra dim', reply.change === 'removed' ? 'Also removed: ' + reply.removed_names.join(', ') : 'The set or its order also changed.');
    extra.append(document.createTextNode(' '), openVersion('Open this version'));
    box.append(extra);
  }
  return box;
}

// ---- the screens proposed at the "Agree the mockups" question ----
function approvalLabel(approval, id) {
  const s = approval.sources?.[id];
  if (!s) return null;
  if (typeof s === 'string') { const v = data.gallery?.versions.find((x) => x.id === s); return v ? versionName(v) : null; }
  if (s.label) return s.label;
  if (Number.isFinite(s.version)) return 'Version ' + s.version;
  const v = s.version_id && data.gallery?.versions.find((x) => x.id === s.version_id);
  return v ? versionName(v) : null;
}
// The public state and settled version come from the server's `mockup_approval`; the card's own answered flag is only a fallback.
function approvalStatus(card) {
  const a = card.mockup_approval, st = a.state;
  if (st === 'withdrawn' || (!st && card.retracted_at)) return 'Withdrawn';
  if (st === 'replaced') return 'Replaced';
  if (st === 'settled' || (!st && card.answered)) {
    const v = a.agreement?.version_id && data?.gallery?.versions.find((x) => x.id === a.agreement.version_id);
    return v ? 'Agreed · ' + versionName(v) : (card.answered_value || 'Agreed');
  }
  return a.read_only ? 'Read-only' : 'Final';
}
export const approvalClosed = (card) => { const a = card.mockup_approval; return Boolean(a.read_only) || (a.state ? a.state !== 'pending' : false); };
export function renderApprovalGroup(card, inPinned) {
  const approval = card.mockup_approval, ids = approval.members || [];
  const group = buildGroup({
    occ: 'approval:' + card.id + (inPinned ? ':pin' : ''), kind: 'approval', ids, actions: false, label: 'Approve mockups',
    // Open full size stays inside the question's frozen, ordered set; a withdrawn or replaced question keeps its plain preview.
    popupFor: (id) => {
      const status = approvalStatus(card);
      if (status === 'Withdrawn' || status === 'Replaced' || !memberOf(id)) return null;
      return { fixed: { ids: [...ids], eyebrow: 'Approve mockups', title: 'Selected set · ' + ids.length + (ids.length === 1 ? ' screen' : ' screens') }, member: id,
        reopen: () => chatEl.querySelector('[data-group="approval:' + CSS.escape(card.id) + (inPinned ? ':pin' : '') + '"] .mg-actions a.btn') };
    },
    head: () => ({ eyebrow: 'Approve mockups', title: 'Selected set · ' + ids.length + (ids.length === 1 ? ' screen' : ' screens'),
      chip: approvalStatus(card) }),
    rowChip: (id) => { const t = approvalLabel(approval, id); return t ? chip(t, 'mut') : null; },
  });
  return group.node;
}
