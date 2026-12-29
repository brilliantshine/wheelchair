// Plan and approval cards
import { id, el, button, icon, ICON, prose, sentence, things } from './page.js';
import { data, sigs, thread, frozen, live } from './thread-data.js';
import { docHref } from './files.js';
import { pressing, press, ownWords, head, seal } from './card-actions.js';
import { roundName } from './cards-progress.js';
import { approvalClosed, renderApprovalGroup } from './mockups.js';
import { render } from './refresh.js';

// The offer's buttons press these fixed values; one map renders the buttons and marks the picked one.
const OFFER_CHOICES = [
  ['take it into planning', 'Take it into planning', 'primary small'],
  ['keep talking first', 'Keep talking first', 'small'],
];

export const choices = card => card.package ? [['take it on as a package', 'Take it on as a package', 'primary small'], OFFER_CHOICES[1]] : OFFER_CHOICES;

export let ideaOpen = false;
export let deferredOpen = false;

const followUpOpen = {};
function scopeKey(threadId, cardId) { return 'wc-follow-up:' + JSON.stringify([threadId, cardId]); }
// A scope shows only when it is well-formed, names one of this card's own choices and has text to read.
function usableFollowUpScope(card, scope) {
  const text = (v) => typeof v === 'string' && v.trim() !== '';
  if (!scope || typeof scope !== 'object' || !['open', 'add', 'prose'].includes(scope.kind)) return false;
  if (scope.short != null && typeof scope.short !== 'string') return false;
  if (!Array.isArray(card.options) || !card.options.some((o) => o && o.id === scope.option)) return false;
  if (scope.kind === 'prose') return text(scope.summary);
  if (scope.kind === 'add') return text(scope.target_title) && text(scope.summary);
  if (!text(scope.title) || !text(scope.summary) || typeof scope.depends_on_parent !== 'boolean') return false;
  if (scope.commits != null && !(Array.isArray(scope.commits) && scope.commits.every(text))) return false;
  if (scope.group != null && !text(scope.group)) return false;
  return scope.reuse == null || ['existing', 'conditional'].includes(scope.reuse);
}
const REUSE_NOTE = { existing: 'The app will reuse the follow-up that already exists, in its current place.', conditional: "Approving opens this follow-up if it doesn't exist yet, and reuses it if another approval opens it first." };
// The up-front consequence of an option: a scoped option shows the hub's short copy; a legacy one with no short copy shows its label alone.
function followUpConsequence(card, o) {
  const scope = card.follow_up_scope;
  if (!scope || scope.option !== o.id || !usableFollowUpScope(card, scope)) return o.consequence || '';
  if (typeof scope.short === 'string' && scope.short.trim()) return scope.short;
  return scope.legacy === true ? '' : (o.consequence || '');
}
function followUpReuseNote(card) {
  const scope = card.follow_up_scope;
  return usableFollowUpScope(card, scope) && scope.kind === 'open' && REUSE_NOTE[scope.reuse] ? REUSE_NOTE[scope.reuse] : null;
}
function followUpDisclosure(card, threadId) {
  const scope = card.follow_up_scope;
  if (!usableFollowUpScope(card, scope)) return null;
  const details = el('details', 'follow-up-scope');
  const key = scopeKey(threadId, card.id);
  try { details.open = followUpOpen[key] ?? (sessionStorage.getItem(key) === 'open'); } catch (_) { details.open = !!followUpOpen[key]; }
  details.addEventListener('toggle', () => {
    followUpOpen[key] = details.open;
    try { sessionStorage.setItem(key, details.open ? 'open' : 'closed'); } catch (_) {}
  });
  const label = { open: 'View exact follow-up scope', add: 'View exact text to add', prose: 'View full follow-up brief' }[scope.kind];
  details.append(el('summary', '', label));
  const body = el('div', 'follow-up-scope-body');
  if (scope.kind === 'open') {
    body.append(el('h4', '', scope.title), el('p', '', scope.summary));
    const list = el('dl');
    const field = (name, value) => list.append(el('dt', '', name), el('dd', '', value));
    field('Dependency', scope.depends_on_parent ? 'Depends on this thread.' : "Doesn't depend on this thread.");
    if (scope.commits && scope.commits.length) field('Commits', scope.commits.join('\n'));
    if (scope.group != null) field(scope.reuse ? 'Group (original scope)' : 'Group', scope.group);
    body.append(list);
  } else if (scope.kind === 'add') {
    body.append(el('p', '', 'Adds to: ' + scope.target_title), el('p', '', scope.summary));
  } else body.append(el('p', '', scope.summary));
  details.append(body);
  return details;
}

function approvalAnswers(card, ctl, off) {
  const approve = (card.options || []).find((o) => o.id === card.leaning) || (card.options || []).find((o) => /^approve/i.test(o.label));
  for (const o of card.options || []) {
    const picked = card.answered && card.answered_action !== 'answered' && card.answered_value != null && o.label === card.answered_value;
    const b = button('', 'opt mg-opt' + (o === approve ? ' primary' : '') + (picked ? ' picked' : ''), () => press(live(card), 'picked', o.label), off || approvalClosed(card));
    b.dataset.option = o.id;
    if (picked) { b.appendChild(icon(ICON.check, 12)); b.appendChild(document.createTextNode(' ')); }
    b.appendChild(document.createTextNode(o.label));
    if (o.consequence) b.title = o.consequence;
    ctl.appendChild(b);
  }
}

export const deferredLabel = (card) => (card.mode !== 'two-part' ? 'Skipped for this proof of concept' : thread().package_of ? 'Saved for the follow-up' : 'Saved for later');
// The newest copy of a pinned card, with what only its pin says (a saved list's round).
export const pinnedCard = (pin) => ({ ...pin, ...(data.cards.find((c) => c.id === pin.id) || {}) });
// The open lists, shown inside an open merged card and otherwise as their own pins.
export const savedLists = () => (data.pinned || []).filter((c) => c.kind === 'deferred' && c.saved).map(pinnedCard);
export function savedListTitle(card) {
  const from = thread().round && card.round_number !== thread().round.n;
  return 'Saved for later: ' + things((card.bullets || []).length) + (from ? ' \u00b7 ' + roundName({ n: card.round_number, title: card.round_title }) : '');
}
export function savedListWords(card) {
  if (card.saved === 'open') return 'Choose what to do with this list. Nothing starts until you decide.';
  return { next: 'In the next round', starting: 'Starting', started: 'Started as its own round', moved: 'Moved to a new thread', left: 'Left as it is' }[card.saved];
}
// Chosen, but its round has not begun: it can still be chosen again, moved or left.
const choosable = (card) => card.saved === 'starting' && thread().round_start?.allowed && thread().next_round?.list !== card.id;
export function savedListActions(into, card) {
  const a = el('div', 'actions');
  if (card.saved === 'moved' && card.moved_to) {
    const link = el('a', 'btn small', 'Open the thread'); link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(card.moved_to); a.appendChild(link);
  } else if ((card.saved === 'open' || choosable(card)) && !thread().archived && !frozen() && !card.retracted_at) {
    const t = thread(); const busy = Boolean(pressing[card.id]);
    const send = (action) => press(live(card), action);
    if (t.next_round?.state === 'starting') into.appendChild(el('div', 'hint', 'This list can start after \u201c' + t.next_round.title + '\u201d.'));
    else if (t.round_start?.allowed && t.round_start.restart) into.appendChild(el('div', 'hint', sentence(t.round_start.restart)));
    else if (t.round_start?.allowed) a.appendChild(button('Start this next', 'primary', () => send('start-saved'), busy));
    else into.appendChild(el('div', 'hint', t.round_start?.busy ? 'This list can start after the round that is starting.' : 'This list can start after this round\u2019s pull request merges.'));
    a.appendChild(button('Move to a new thread', '', () => send('move-saved'), busy));
    a.appendChild(button('Leave it', '', () => send('leave-saved'), busy));
  }
  if (a.children.length) into.appendChild(a);
}

export function drawOffer(card, box, off) {
  const pin = el('span', 'pin'); pin.appendChild(icon(ICON.pin, 14));
  const text = el('div', 'offer-text');
  text.appendChild(el('h3', '', card.package ? 'This looks like a package' : 'This looks like a feature'));
  text.appendChild(prose('', card.summary));
  const a = el('div', 'actions');
  for (const [value, label, cls] of choices(card)) {
    const b = button(label, cls + (card.answered && card.answered_value === value ? ' picked' : ''),
      () => press(live(card), 'picked', value), off);
    if (b.classList.contains('picked')) b.prepend(icon(ICON.check, 12), document.createTextNode(' '));
    a.appendChild(b);
  }
  box.append(pin, text, a);
}

export function drawPoints(card, box, inPinned) {
  const deferred = card.kind === 'deferred';
  const all = card.bullets || [];
  const label = deferredLabel(card);
  head(box, deferred ? (card.saved && inPinned ? savedListTitle(card) : label + ' · ' + things(all.length)) : 'Your idea so far · ' + all.length + (all.length === 1 ? ' thing' : ' things') + " you've said", 'blue');
  // The buttons of a saved list are on its pin or in the open merged card; the chat keeps the record.
  const record = deferred && card.saved && !inPinned;
  if (!(record && card.saved === 'open')) box.appendChild(el('div', 'hint', deferred ? (card.mode === 'two-part' ? (card.saved ? savedListWords(card) : thread().package_of ? 'These go into a new thread when this one is done.' : 'You choose what to do with these when this is done.') : 'These are accepted as risks; nothing will fix them later.') : 'Your words, not the idea doc. Planning writes the doc from these.'));
  if (deferred && !all.length) box.appendChild(el('div', 'dim', 'Nothing deferred yet'));
  const open = deferred ? deferredOpen : ideaOpen;
  const fold = all.length > 3 && !open;
  const shown = fold ? all.slice(-2) : all;
  if (fold) box.appendChild(el('div', 'dim fold-note', (all.length - 2) + ' earlier points folded'));
  for (const b of shown) {
    const row = el('div', 'bullet'); row.dataset.bullet = b.id;
    row.appendChild(el('span', 'bullet-text', b.text));
    if (!deferred || !(card.locked || thread().archived || card.retracted_at)) {
      const rm = button('×', 'x', () => press(live(card), 'removed', b.text), thread().archived);
      rm.setAttribute('aria-label', deferred ? 'Pull back in' : 'Remove'); rm.title = deferred ? 'Pull back in' : 'Remove';
      row.appendChild(rm);
    }
    box.appendChild(row);
  }
  if (all.length > 3) {
    const a = el('div', 'actions');
    a.appendChild(button(open ? 'Fold' : 'Show all ' + all.length, 'link', () => {
      if (deferred) deferredOpen = !deferredOpen;
      else ideaOpen = !ideaOpen;
      sigs.pinned = null; sigs.chat = null; render();
    }));
    box.appendChild(a);
  }
  if (deferred && card.saved && (!record || card.saved === 'moved')) savedListActions(box, card);
}

export function drawQuestion(card, box, off, inPinned) {
  head(box, card.progress || 'Question', card.answered ? '' : 'warn');
  box.appendChild(el('h3', '', card.question));
  if (card.fits) box.appendChild(el('div', 'fits', card.fits));
  if (card.doc && card.doc_slug) {
    const doc = el('a', 'doc-link', 'Open ' + card.doc);
    doc.href = docHref(card.doc, card.doc_slug);
    box.appendChild(doc);
  }
  let n = 0;
  if (card.mockup_approval) {
    box.classList.add('has-mockup-approval');
    const group = renderApprovalGroup(card, inPinned);
    const ctl = el('div', 'mg-controls');
    approvalAnswers(card, ctl, off);
    ctl.prepend(group.querySelector('.mg-actions'));
    group.append(ctl);
    box.appendChild(group);
    if (card.why) box.appendChild(el('div', 'fits', 'Why the lean: ' + card.why));
    if (!off && !approvalClosed(card)) box.appendChild(ownWords(card));
    return;
  }
  for (const o of card.options || []) {
    const lean = o.id === card.leaning;
    const picked = card.answered && card.answered_action !== 'answered' && card.answered_value != null && o.label === card.answered_value;
    const b = button('', 'opt' + (lean ? ' lean' : '') + (picked ? ' picked' : ''), () => press(live(card), 'picked', o.label), off);
    b.dataset.option = o.id;
    const line = el('span', 'opt-line');
    if (picked) { line.appendChild(icon(ICON.check, 12)); line.appendChild(document.createTextNode(' ')); }
    line.appendChild(el('span', 'opt-key', String.fromCharCode(65 + (n++ % 26)) + ' · '));
    line.appendChild(document.createTextNode(o.label));
    if (lean) line.appendChild(el('span', 'lean-tag', '· leaning'));
    b.appendChild(line);
    const cons = el('span', 'cons'); window.WCMarkdown.inline(followUpConsequence(card, o), cons, id);
    b.appendChild(cons);
    box.appendChild(b);
  }
  const reuse = followUpReuseNote(card);
  if (reuse) box.appendChild(el('div', 'follow-up-reuse', reuse));
  const scope = followUpDisclosure(card, id);
  if (scope) box.appendChild(scope);
  if (card.why) box.appendChild(el('div', 'fits', 'Why the lean: ' + card.why));
  if (!off) box.appendChild(ownWords(card));
}

export function drawApproval(card, box, off) {
  const objs = card.objections || [];
  const top = el('div', 'approval-head');
  top.appendChild(seal());
  top.appendChild(el('h3', '', 'Plan approved, ' + objs.length + (objs.length === 1 ? ' objection' : ' objections')));
  box.appendChild(top);
  if (objs.length) {
    box.appendChild(el('p', 'approval-note',
      "The reviewers raised these as serious and I disagreed. Here's each one and why. Talk any of them through before building starts."));
  }
  objs.forEach((o, i) => {
    const row = el('div', 'obj');
    row.appendChild(el('div', 'eyebrow', (i + 1) + ' · ' + o.severity + ' finding'));
    row.appendChild(el('div', 'finding', '"' + o.finding + '"'));
    const why = el('div', 'why'); why.append(el('span', 'dim', 'Why I disagreed: '), document.createTextNode(o.reason));
    row.appendChild(why);
    row.appendChild(button('Talk about this', 'small', () => press(live(card), 'talk', o.finding), card.retracted_at || thread().archived));
    box.appendChild(row);
  });
  const ready = card.ready || {};
  const r = el('div', 'ready-box');
  const a = el('div', 'actions');
  const sb = button('Start building', 'go', () => press(live(card), 'start-building'), off || !ready.ok);
  sb.id = 'start-building';
  a.appendChild(sb);
  if (!ready.ok) a.appendChild(button('Re-check', '', () => press(live(card), 'recheck'), card.retracted_at || thread().archived));
  a.appendChild(el('span', 'dim', 'Nothing is built until you press start.'));
  r.appendChild(a);
  const status = el('div', 'ready-status ' + (ready.ok ? 'ok' : 'no'));
  status.appendChild(el('span', 'dotmark ' + (ready.ok ? 'green' : 'amber')));
  const words = el('div', 'ready-words');
  if (ready.ok) words.appendChild(el('div', 'ready-ok', 'Ready'));
  else {
    words.appendChild(el('div', 'ready-no', 'Not ready yet'));
    const ul = el('ul'); for (const m of ready.missing || []) ul.appendChild(el('li', '', m));
    words.appendChild(ul);
  }
  status.appendChild(words);
  r.appendChild(status);
  if (Array.isArray(card.warnings) && card.warnings.length) {
    const notice = el('div', 'ready-status no approval-warnings');
    notice.appendChild(el('span', 'dotmark amber'));
    const warningWords = el('div');
    warningWords.appendChild(el('div', 'ready-no', 'Heads-up'));
    const list = el('ul');
    for (const warning of card.warnings) list.appendChild(el('li', '', warning));
    warningWords.appendChild(list);
    notice.appendChild(warningWords);
    r.appendChild(notice);
  }
  box.appendChild(r);
}
