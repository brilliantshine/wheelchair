// Pressing and answering cards
import { T, chatEl, el, button, icon, ICON, post } from './page.js';
import { data, sigs, agentName, live } from './thread-data.js';
import { chatPlace, restorePlace, markVisibleNotices, syncJump } from './layout.js';
import { hasCredential, stripCredentials, makeDraftWarn } from './composer.js';
import { pinnedIds, placeIds, cardSig } from './chat.js';
import { renderCard } from './cards.js';
import { choices } from './cards-plan.js';
import { render, poll } from './refresh.js';

export const cardErrors = {};
export const declining = {};      // card id -> true while a sudo Decline call is pending
export const commandAsk = {};     // card id -> true while a command card asks "Run it now?"
export const commandSending = {}; // card id -> 'run' | 'decline' | 'talk' while that press is pending
export let commandRefreshSeq = 0;
const commandRefreshTokens = {};
export function clearCoveredCommandRefreshes(startSeq) {
  const cleared = [];
  for (const k of Object.keys(commandSending)) {
    if ((commandSending[k] === 'refreshing' || commandSending[k] === 'refreshing-stop') && (commandRefreshTokens[k] || 0) <= startSeq) {
      delete commandSending[k];
      delete commandRefreshTokens[k];
      cleared.push(k);
    }
  }
  return cleared;
}
export function refreshCommandCards(cardIds) {
  if (!data || !cardIds.length) return;
  const place = chatPlace();
  const pinned = pinnedIds();
  let changed = false;
  for (const cardId of cardIds) {
    const node = chatEl.querySelector('[data-key="card:' + CSS.escape(cardId) + '"]');
    const card = data.cards.find((c) => c.id === cardId);
    if (!node || !card) continue;
    const focused = node.dataset.kind === 'command' && node.querySelector('.actions button');
    const hadFocus = focused && focused.contains(document.activeElement);
    const output = node.dataset.kind === 'command' && node.querySelector('.sudo-output');
    const savedOutput = output ? { bottom: output.scrollHeight - output.scrollTop - output.clientHeight <= 8, top: output.scrollTop } : null;
    const next = renderCard(card);
    if (!next) continue;
    if (pinned.has(card.id)) for (const elNode of [next, ...next.querySelectorAll('[id]')]) { elNode.dataset.chatId = elNode.id; elNode.removeAttribute('id'); }
    next.dataset.key = node.dataset.key;
    next._sig = cardSig(card, pinned);
    node.replaceWith(next);
    changed = true;
    if (savedOutput) {
      const nextOutput = next.querySelector('.sudo-output');
      if (nextOutput) nextOutput.scrollTop = savedOutput.bottom ? nextOutput.scrollHeight : savedOutput.top;
    }
    if (hadFocus) {
      const btn = next.querySelector('.actions button');
      if (btn && !btn.disabled) btn.focus();
    }
  }
  if (changed) {
    placeIds();
    restorePlace(place);
    markVisibleNotices();
    syncJump();
  }
}
let answerFocus = null;    // card id whose own-words box has focus
export function setAnswerFocus(value) { return answerFocus = value; }
const answerDrafts = {};
const answerCaret = {};    // card id -> [selectionStart, selectionEnd, selectionDirection] in that box    // card id -> text typed into a question card's own-words box

// ---- cards ----
// A sudo card's Decline and Talk about it. The card never becomes `answered` here: Decline
// changes it only when the hub reports the helper's answer, and Talk about it leaves it open.
export async function sudoPress(card, action, value) {
  if (action === 'decline') declining[card.id] = true;
  delete cardErrors[card.id];
  sigs.chat = null; render();
  try {
    await post(T + '/cards/' + encodeURIComponent(card.id) + '/press',
      value === undefined ? { action } : { action, value });
    delete declining[card.id];
    await poll(true);
  } catch (e) {
    delete declining[card.id];
    cardErrors[card.id] = e.message;
  }
  sigs.chat = null; render();
}
// A command card's presses. As with sudo, the card changes only when the hub reports it.
export async function commandPress(card, action) {
  if (commandSending[card.id]) return;
  commandSending[card.id] = action;
  delete commandRefreshTokens[card.id];
  delete commandAsk[card.id]; delete cardErrors[card.id];
  refreshCommandCards([card.id]);
  let refreshed = true;
  let failed = false;
  try {
    await post(T + '/cards/' + encodeURIComponent(card.id) + '/press', { action });
    refreshed = await poll(true);
  } catch (e) {
    failed = true;
    cardErrors[card.id] = e.message;
    if (action === 'run' || action === 'decline' || action === 'stop') refreshed = await poll(true);
  }
  if (refreshed || (failed && action === 'stop')) {
    delete commandSending[card.id];
    delete commandRefreshTokens[card.id];
  } else {
    commandSending[card.id] = action === 'stop' ? 'refreshing-stop' : 'refreshing';
    commandRefreshTokens[card.id] = ++commandRefreshSeq;
  }
  refreshCommandCards([card.id]);
}
// Run takes a second tap; this only shows or hides the question.
export function askToRun(card, asking) {
  if (asking) { commandAsk[card.id] = true; delete cardErrors[card.id]; } else delete commandAsk[card.id];
  sigs.chat = null; render();
}
// One press at a time per card: a question or offer greys out the moment it is tapped, so a
// double tap sends nothing twice. A card answered elsewhere (another tab) just shows as answered.
export const pressing = {};
export const copied = {};         // check card step key -> true for ~2s after a successful Copy
export async function press(card, action, value, node) {
  if (pressing[card.id]) return;
  if (card.kind === 'post_verify') {
    pressing[card.id] = true; sigs.chat = null; sigs.pinned = null; render();
    try {
      await post(T + '/cards/' + encodeURIComponent(card.id) + '/press', { action });
      delete cardErrors[card.id];
    } catch (e) {
      if (!/already answered/.test(e.message)) {
        delete pressing[card.id];
        const cur = (data?.cards || []).find((c) => c.id === card.id);
        if (cur && cur.state === 'running' && !cur.retracted_at) cardErrors[card.id] = e.message;
        else delete cardErrors[card.id];
        sigs.chat = null; sigs.pinned = null; render();
        return;
      }
    }
    const refreshed = await poll(true);
    if (refreshed) delete pressing[card.id];
    sigs.chat = null; sigs.pinned = null; render();
    return;
  }
  const once = card.kind === 'question' || card.kind === 'offer' || card.kind === 'reach' || card.kind === 'permit' || card.kind === 'linear_create';
  if (card.reason === 'lead_restart' || card.reason === 'start_problem') { pressing[card.id] = true; sigs.chat = null; sigs.pinned = null; render(); }
  if (once) { pressing[card.id] = true; card.answered = true; sigs.chat = null; sigs.pinned = null; render(); }
  try {
    await post(T + '/cards/' + encodeURIComponent(card.id) + '/press',
      value === undefined ? { action } : { action, value });
    delete cardErrors[card.id];
    if (action !== 'stop-and-restart' && card.kind !== 'deferred' && card.reason !== 'start_problem') card.answered = true;
  } catch (e) {
    if (once && /already answered/.test(e.message)) card.answered = true;
    else { if (once) card.answered = false; cardErrors[card.id] = e.message; }
  } finally {
    delete pressing[card.id];
  }
  sigs.chat = null; sigs.pinned = null;
  await poll(true);
  render();
}
export async function dismissCard(card) {
  if (pressing[card.id]) return;
  pressing[card.id] = true;
  try {
    await post(T + '/cards/' + encodeURIComponent(card.id) + '/dismiss', {});
    delete cardErrors[card.id];
  } catch (e) {
    cardErrors[card.id] = e.message;
  } finally {
    delete pressing[card.id];
  }
  sigs.chat = null; sigs.pinned = null;
  await poll(true);
  render();
}
// What a pressed question or offer shows as its pick: the offer's mapped label, else the value itself.
function pickedLabel(card) {
  if (card.kind === 'offer') {
    const hit = choices(card).find((c) => c[0] === card.answered_value);
    if (hit) return hit[1];
  }
  return String(card.answered_value);
}
export function answeredTag(card) {
  if (!card.answered && !card.retracted_at) return null;
  const tag = el('div', 'answered-tag');
  let label = ' Answered';
  if (card.retracted_at) {
    label = ' Withdrawn \u00b7 ' + card.retracted_note;
    tag.classList.add('resolved');
  } else if (card.kind === 'merged' || (card.kind === 'needs' && card.resolved_by)) {
    label = ' ' + (card.resolved_note || (card.resolved_by === 'user' ? 'Dismissed' : 'Resolved'));
    tag.classList.add('resolved');
  } else if ((card.kind === 'reach' || card.kind === 'permit') && card.allow_failed) {
    label = ' Allow failed: ' + card.allow_failed;
    tag.classList.add('resolved');
  } else if ((card.kind === 'reach' || card.kind === 'permit') && card.answered_value != null) {
    label = ' You picked ' + (card.answered_value === 'allow' ? 'Allow' : "Don't allow");
  } else if (card.kind === 'question' && card.resolved_by) {
    label = ' Answered in chat' + (card.resolved_note ? ' \u00b7 ' + card.resolved_note : '');
    tag.classList.add('resolved');
  } else if (card.kind === 'question' && card.answered_action === 'answered') {
    label = ' You answered: ' + card.answered_value;
  } else if ((card.kind === 'question' || card.kind === 'offer') && card.answered_value != null) {
    label = ' You picked ' + pickedLabel(card);
  }
  const agent = agentName(card.answered_by);
  if (agent) label += ' \u00b7 by your ' + agent;
  tag.append(icon(ICON.check, 12), document.createTextNode(label));
  return tag;
}
// The box under a question's options: the user's own answer, sent as `[card <id>] answered: <text>`.
export function ownWords(card, { placeholder = 'Or answer in your own words', label = 'Answer in your own words', sendLabel = 'Send answer', sendClass = 'small', action = 'answered', initial = '' } = {}) {
  const wrap = el('div', 'own-words');
  const ta = el('textarea');
  ta.rows = 2; ta.placeholder = placeholder;
  ta.setAttribute('aria-label', label);
  const saved = answerDrafts[card.id] ?? initial;
  ta.value = stripCredentials(saved);
  let warnEl = null;
  const send = button(sendLabel, sendClass, () => {
    const text = ta.value.trim();
    if (!text || hasCredential(ta.value)) { syncWarn(); return; }
    send.disabled = true;
    press(live(card), action, text).then(() => { if (live(card).answered) delete answerDrafts[card.id]; });
  }, !ta.value.trim() || hasCredential(ta.value));
  function syncWarn() {
    const blocked = hasCredential(ta.value);
    ta.classList.toggle('has-cred-warn', blocked);
    send.disabled = !ta.value.trim() || blocked;
    if (blocked && !warnEl) {
      warnEl = makeDraftWarn({
        bodyText: 'Clear the box and request private entry instead of answering with a secret.',
        clearLabel: 'Clear box',
        onClear: () => {
          ta.value = '';
          delete answerDrafts[card.id];
          syncWarn();
          ta.focus();
        },
      });
      wrap.insertBefore(warnEl, ta);
    } else if (!blocked && warnEl) {
      warnEl.remove();
      warnEl = null;
    }
    return blocked;
  }
  ta.addEventListener('input', () => {
    syncWarn();
    answerDrafts[card.id] = stripCredentials(ta.value);
  });
  syncWarn();
  // A poll that redraws the chat replaces this box; keep the caret where the user was typing.
  ta.addEventListener('focus', () => { answerFocus = card.id; });
  ta.addEventListener('blur', () => setTimeout(() => { if (ta.isConnected && answerFocus === card.id) answerFocus = null; }, 0));
  const keepCaret = () => { answerCaret[card.id] = [ta.selectionStart, ta.selectionEnd, ta.selectionDirection]; };
  for (const ev of ['input', 'keyup', 'mouseup', 'select']) ta.addEventListener(ev, keepCaret);
  if (answerFocus === card.id) requestAnimationFrame(() => {
    if (!ta.isConnected) return;
    ta.focus();
    const [start, end, dir] = answerCaret[card.id] || [ta.value.length, ta.value.length, 'none'];
    ta.setSelectionRange(start, end, dir);
  });
  wrap.append(ta, send);
  return wrap;
}
export function head(box, eyebrow, tone, title) {
  if (eyebrow) box.appendChild(el('div', 'eyebrow ' + (tone || ''), eyebrow));
  if (title) box.appendChild(el('h3', '', title));
}
export function seal() { const s = el('span', 'seal'); s.appendChild(icon(ICON.check, 14)); return s; }
