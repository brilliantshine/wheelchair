// Drawing chat rows
import { id, pinnedEl, chatEl, el, button } from './page.js';
import { data, sigs, thread, planRoot, isArtifact, slug, frozen, sinceImport, agentName, live } from './thread-data.js';
import { compactView, comparisonOf, comparisonCard, installView } from './chat-view.js';
import { hasCredential } from './composer.js';
import { matchedLegacyRows, reconcilePending, setPending } from './messages.js';
import { buildPendingEntries, splitAttached, attachedRow } from './waiting-bubbles.js';
import { mergedArchiveAsk, archiveBusy } from './archive.js';
import { schedules } from './follows.js';
import { sentAvailable } from './files.js';
import { processVoiceEntries } from './voice-replies.js';
import { privateSecretSending, privateSecretCopied, dismissedExposedWarnings, copyPrivateSecretCode, formatPrivateExpiry, isEligiblePrivateRequest, privateEntryCardSig, openPrivateSecretForm, openPrivateEntry, buildPrivateEntryPanel } from './private-entry.js';
import { cardErrors, declining, commandAsk, commandSending, pressing, copied } from './card-actions.js';
import { groupNamesRead, renderCard } from './cards.js';
import { ideaOpen, deferredOpen, savedLists } from './cards-plan.js';
import { chatProgressOpen, chatGapProgressOpen, chatGapDetails } from './cards-progress.js';
import { nextAsk, mergedRepos } from './cards-finish.js';
import { gallerySignature, renderGallery, renderComparison } from './gallery.js';
import { memberOf, renderMockupReply } from './mockups.js';
import { render } from './refresh.js';

let seenCutoffKey;         // the cutoff and hand-off state the chat last drew with
let seenCutoff;            // the import cutoff the chat last drew with (undefined before the first draw)

// ---- chat ----
// Without compact rows, show the same single gallery row: mockup cards give way to one entry at the anchor's place.
export function fallbackTimeline(d) {
  const comparisons = (d.comparison_rows || (d.items || []).filter(comparisonOf)).map(comparisonCard);
  const grouped = new Set(d.comparison_card_ids || []);
  for (const row of comparisons) {
    for (const entry of row.comparison.entries) if (entry.built?.card?.id) grouped.add(entry.built.card.id);
  }
  const timeline = fallbackGallery(d).filter((card) => !grouped.has(card.id));
  const replies = (d.mockup_replies || []).map((row) => ({ id: row.key, kind: 'mockup_reply', reply: row.mockup_reply, at: row.at }));
  for (const row of [...replies, ...comparisons]) {
    const at = timeline.findIndex((card) => Date.parse(card.at) > Date.parse(row.at));
    timeline.splice(at < 0 ? timeline.length : at, 0, row);
  }
  return timeline;
}
function fallbackGallery(d) {
  if (!d.gallery) return d.cards;
  const isMockup = (c) => (c.kind === 'artifact' || c.kind === 'diagram') && c.format === 'mockup';
  const anchor = d.gallery.members[d.gallery.anchor];
  const row = { id: 'gallery', kind: 'gallery', at: anchor?.gallery_at || anchor?.at };
  const out = []; let placed = false;
  for (const c of d.cards) { if (!isMockup(c)) out.push(c); else if (!placed) { out.push(row); placed = true; } }
  if (!placed) out.push(row);
  return out;
}
// Every card shows in the conversation at its time, pinned or not. While the pins are open, a
// pinned card's copy here drops its element ids, so links and lookups land on the pinned copy.
export function pinnedIds() { return new Set(data.pinned.map((c) => c.id)); }
// Ids stay unique: a chat copy holds them only while its card is not drawn in the pins (pins
// folded, or the card unpinned before the chat redrew). Runs after every render, because the
// pins and the chat redraw separately (the chat waits while text in it is selected).
export function placeIds() {
  for (const node of chatEl.querySelectorAll('[data-chat-id]')) {
    const inPins = pinnedEl.querySelector('#' + CSS.escape(node.dataset.chatId));
    if (inPins && node.id) node.removeAttribute('id');
    else if (!inPins && !node.id) node.id = node.dataset.chatId;
  }
}

const CARD_KINDS = new Set(['offer', 'idea', 'deferred', 'question', 'reach', 'approval', 'progress', 'needs', 'merged', 'done', 'round', 'next_round', 'package_done', 'check', 'post_verify', 'artifact', 'diagram', 'image', 'file', 'stub', 'sudo', 'command', 'lesson', 'permit', 'linear_create', 'private_secret']);
// Everything outside the card itself that its drawing reads; a change redraws just that card.
export function cardHasTerminal(card) {
  return Boolean(card.session && thread().sessions.some(s => s.name === card.session && s.transport !== 'native'));
}
export function cardSig(card, pinned) {
  const t = thread();
  const latestDone = card.kind === 'check' ? [...data.cards].reverse().find((c) => c.kind === 'done' && !c.retracted_at) : null;
  return JSON.stringify([card, pinned.has(card.id), t.archived, isArtifact(card) || card.kind === 'image' ? null : frozen(), slug(), planRoot(t), card.prs && [[...mergedRepos(card)], t.pr_states], ['lesson', 'reach'].includes(card.kind) && groupNamesRead, t.branch, t.kept_files, t.archive_available_files, t.archive_retained_worktree, t.imported && t.imported.at,
    cardErrors[card.id], declining[card.id], commandAsk[card.id], commandSending[card.id], privateSecretSending[card.id], privateSecretCopied[card.id], mergedArchiveAsk[card.id], card.kind === 'merged' ? [archiveBusy(), t.archive_warnings, nextAsk[card.id], t.round_start, t.next_round, savedLists().map((list) => [list, cardErrors[list.id], pressing[list.id]])] : null,
    card.kind === 'next_round' ? t.next_round : card.kind === 'deferred' && card.saved ? [t.round_start, t.next_round] : null, pressing[card.id], card.kind === 'idea' ? ideaOpen : card.kind === 'deferred' ? deferredOpen : null,
    card.kind === 'needs' && [cardHasTerminal(card), archiveBusy()],
    card.kind === 'progress' ? [Boolean(chatProgressOpen[card.id]), Boolean(chatGapProgressOpen[card.id]), chatGapDetails[card.id]] : null,
    card.kind === 'private_secret' ? privateEntryCardSig(card) : null,
    card.kind === 'check' ? [(card.steps || []).map((x, i) => copied[card.id + ':' + i]), latestDone && latestDone.head] : null,
    card.kind === 'linear_create' || card.reason === 'linear_setup' ? Boolean(window.WCLinearCreateCard) : null]);
}
// Brings the chat to `entries` ({key, sig, make}) without redrawing what did not change. An
// entry with the same key and signature keeps its node; one holding an iframe is never moved
// or removed (that reloads it); the rest go after whatever comes before them. Returns whether
// anything was added, replaced or removed.
function reconcile(entries) {
  const want = new Map(entries.map((e) => [e.key, e]));
  let changed = false;
  const kept = new Map();
  const outputScroll = new Map();
  const actionFocus = new Set();
  const cardFocus = new Map();
  const setupInputFocus = new Map();
  for (const node of [...chatEl.children]) {
    const e = want.get(node.dataset.key);
    if (e && node._sig === e.sig && !kept.has(e.key)) kept.set(e.key, node);
    else if (e && e.comparison && node._updateComparison && !kept.has(e.key)) { node._updateComparison(e.comparison); node._sig = e.sig; kept.set(e.key, node); changed = true; }
    else {
      const focused = node.dataset.kind === 'command' && node.querySelector('.actions button');
      if (e && focused && focused.contains(document.activeElement)) actionFocus.add(e.key);
      if (e && node.dataset.kind === 'merged' && document.activeElement && node.contains(document.activeElement) && document.activeElement.dataset.cardFocus) cardFocus.set(e.key, document.activeElement.dataset.cardFocus);
      const setupInput = e && node.querySelector('.setup-panel .url-input');
      if (setupInput && setupInput === document.activeElement) {
        setupInputFocus.set(e.key, [setupInput.selectionStart, setupInput.selectionEnd]);
      }
      const output = node.dataset.kind === 'command' && node.querySelector('.sudo-output');
      if (e && output) outputScroll.set(e.key, { bottom: output.scrollHeight - output.scrollTop - output.clientHeight <= 8, top: output.scrollTop });
      node.remove(); changed = true;
    }
  }
  let prev = null;
  for (const e of entries) {
    let node = kept.get(e.key);
    if (!node) {
      node = e.make(); node.dataset.key = e.key; node._sig = e.sig; changed = true;
      chatEl.insertBefore(node, prev ? prev.nextSibling : chatEl.firstChild);
      const saved = outputScroll.get(e.key);
      const output = saved && node.dataset.kind === 'command' && node.querySelector('.sudo-output');
      if (output) output.scrollTop = saved.bottom ? output.scrollHeight : saved.top;
      const btn = actionFocus.has(e.key) && node.querySelector('.actions button');
      if (btn && !btn.disabled) btn.focus();
      if (cardFocus.has(e.key)) { const next = node.querySelector('[data-card-focus="' + cardFocus.get(e.key) + '"]'); if (next && !next.disabled) next.focus(); }
      const savedSel = setupInputFocus.get(e.key);
      const newSetupInput = node.querySelector('.setup-panel .url-input');
      if (newSetupInput && !newSetupInput.disabled && (savedSel || newSetupInput.dataset.autofocus === '1')) {
        newSetupInput.focus();
        if (savedSel && typeof savedSel[0] === 'number' && typeof savedSel[1] === 'number') {
          try { newSetupInput.setSelectionRange(savedSel[0], savedSel[1]); } catch (err) { /* ignore */ }
        }
      }
    } else if (node !== (prev ? prev.nextSibling : chatEl.firstChild) && !node.querySelector('iframe')) {
      chatEl.insertBefore(node, prev ? prev.nextSibling : chatEl.firstChild);
    }
    prev = node;
  }
  return changed;
}

const humanDetails = new WeakMap();
const itemSigs = new WeakMap();
function humanParts(item) {
  let parts = humanDetails.get(item);
  if (!parts) {
    parts = item.card ? { text: '', files: [] }
      : (Array.isArray(item.attachments) || thread().project_lead || item.by === 'project-lead')
        ? { text: typeof item.original_text === 'string' ? item.original_text : (item.text || ''), files: Array.isArray(item.attachments) ? item.attachments : [] }
        : splitAttached(item.text);
    parts.exposed = Boolean(parts.text && hasCredential(parts.text));
    humanDetails.set(item, parts);
  }
  return parts;
}
function itemSig(item) {
  let sig = itemSigs.get(item);
  if (sig === undefined) { sig = JSON.stringify(item); itemSigs.set(item, sig); }
  return sig;
}
export let chatRenderSeq = 0;
export function renderChat() {
  chatRenderSeq += 1;
  const items = data.items.filter((i) => !comparisonOf(i) && sinceImport(i.at));
  if (thread().project_lead) schedules.noteRunLines(items.filter(window.WCNotices.isScheduled).map((i) => i.id + (i.settled ? ':settled' : '')));
  // An import that moves the cutoff makes every bubble sent before it moot (Advance needs an
  // empty queue), so this tab's pending bubbles are dropped then, transcript or not; after
  // that, only messages since the import can match one. The same move redraws the chat whole.
  const cutoffNow = thread().imported ? thread().imported.at : null;
  const cutoffKey = JSON.stringify([cutoffNow, Boolean(thread().handed_off)]);
  if (seenCutoff !== undefined && seenCutoff !== cutoffNow) { setPending([]); matchedLegacyRows.clear(); }
  if (seenCutoffKey !== undefined && seenCutoffKey !== cutoffKey) chatEl.textContent = '';
  seenCutoff = cutoffNow; seenCutoffKey = cutoffKey;
  reconcilePending(items);
  const cards = (data._timelineCards || fallbackTimeline(data)).filter((c) => c.kind === 'gallery' || sinceImport(c.created_at || c.at)); // the gallery holds every version, also ones from before an import
  const pinned = pinnedIds();
  const entries = [];
  const voiceCandidates = new Map();
  const used = new Map();
  const uniq = (base) => { const n = (used.get(base) || 0) + 1; used.set(base, n); return base + '#' + n; };
  const rowKey = new Map((data._rows || []).filter((r) => r.item).map((r) => [r.item, r.key]));
  const rowOrder = new Map((data._rows || []).map((r, i) => [comparisonOf(r) ? r.key : r.item || (r.gallery ? 'gallery' : r.mockup_reply ? r.key : r.card_id), i]));
  const itemKey = (item) => rowKey.get(item) || item._rowKey || item.type + ':' + (item.id || '') + item.at + ':' + String(item.text || item.title || '').slice(0, 60);
  const leadName = () => thread().assistant ? 'Assistant' : thread().project_lead ? thread().title : thread().lead_name || 'Lead';
  // Who wrote the next message: the lead's first letter in a circle, then its name.
  // A sibling, not inside the bubble: asides measure offsets in the bubble's text.
  const leadBy = (forKey) => entries.push({ key: 'by:' + forKey, sig: leadName(), make: () => {
    const name = leadName();
    const row = el('div', 'lead-by');
    row.append(el('span', 'lead-avatar', thread().project_lead ? 'L' : Array.from(name)[0].toUpperCase()), el('span', 'lead-by-name', name));
    return row;
  } });
  let lastAssistant = false;
  const add = (key, sig, make) => { entries.push({ key, sig, make }); lastAssistant = false; };
  let next = 0;
  const inlineReplacements = new Set();
  const cardsBefore = (when) => {
    while (next < cards.length) {
      const cardAt = data._rows ? rowOrder.get(cards[next].id) : Date.parse(cards[next].at);
      if (when !== undefined && !(cardAt < when)) break;
      const card = cards[next++];
      if (card.kind === 'gallery') {
        if (!lastAssistant) leadBy('gallery:' + data.gallery.anchor);
        add('gallery', gallerySignature(), () => renderGallery());
        continue;
      }
      if (card.kind === 'comparison') {
        if (!card.comparison.entries.length) continue;
        const visibility = card.comparison.entries.map((entry) => entry.built?.card && sentAvailable(entry.built.card));
        entries.push({ key: card.id, sig: JSON.stringify([card.comparison, visibility]), comparison: card.comparison, make: () => renderComparison(card.comparison, card.id) });
        lastAssistant = false;
        continue;
      }
      if (card.kind === 'mockup_reply') {
        add(card.id, JSON.stringify([card.reply, (card.reply.members || []).map((id) => memberOf(id) || id), data.gallery?.versions.find((v) => v.id === card.reply.version_id)]), () => renderMockupReply(card.reply, card.id));
        continue;
      }
      if (!CARD_KINDS.has(card.kind) || inlineReplacements.has(card.id)) continue;
      // A pinned card's chat copy keeps its ids aside; placeIds() decides which copy holds them.
      const make = () => {
        const n = renderCard(card);
        if (pinned.has(card.id)) for (const node of [n, ...n.querySelectorAll('[id]')]) { node.dataset.chatId = node.id; node.removeAttribute('id'); }
        return n;
      };
      if (!lastAssistant && card.kind !== 'round') leadBy('card:' + card.id);
      add('card:' + card.id, cardSig(card, pinned), make);
      voiceCandidates.set('card:' + card.id, { card });
    }
  };
  const exposedHumans = [];
  for (let idx = 0; !data._rows && idx < items.length; idx++) {
    const it = items[idx];
    if (it.type !== 'human' || it.card) continue;
    if (humanParts(it).exposed) {
      exposedHumans.push({ idx, at: Date.parse(it.at) });
    }
  }
  const replacementByHumanIdx = new Map();
  for (const c of (data._rows ? data.cards : cards)) {
    if (c.kind !== 'private_secret' || c.retracted_at) continue;
    const cd = (c.data && typeof c.data === 'object') ? c.data : c;
    const cState = cd.state || c.state || 'unavailable';
    if (cd.replaces_exposed_key !== true || cState !== 'waiting' || !cd.code) continue;
    const target = data.replacement_targets && data.replacement_targets[c.id];
    if (data._rows) { const idx = items.findIndex((it) => rowKey.get(it) === target); if (idx >= 0) replacementByHumanIdx.set(idx, c); continue; }
    const cardAt = Date.parse(c.at);
    let match = null;
    for (const h of exposedHumans) {
      if (Number.isFinite(cardAt) && Number.isFinite(h.at) && h.at > cardAt) continue;
      match = h;
    }
    if (match) replacementByHumanIdx.set(match.idx, c);
  }
  for (const [index, card] of replacementByHumanIdx) {
    if (!dismissedExposedWarnings[itemKey(items[index])]) inlineReplacements.add(card.id);
  }
  for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
    const it = items[itemIdx];
    cardsBefore(data._rows ? rowOrder.get(it) : Date.parse(it.at));
    const base = itemKey(it);
    if (it.type === 'human') {
      const parts = humanParts(it);
      if (it.card || parts.text) add(uniq(base), itemSig(it), () => {
        const bubble = el('div', 'bubble human' + (it.card ? ' card' : ''), it.card ? it.text : parts.text);
        const agent = agentName(it.by);
        if (agent) bubble.prepend(el('span', 'by-assistant', 'From your ' + agent));
        return bubble;
      });
      if (parts.exposed && !dismissedExposedWarnings[base]) {
        const repCard = replacementByHumanIdx.get(itemIdx) || null;
        const repData = repCard ? ((repCard.data && typeof repCard.data === 'object') ? repCard.data : repCard) : null;
        const repSig = repCard ? [
          repCard.id,
          repData.state || repCard.state,
          repData.code || '',
          repData.tool_label || repData.tool_id || '',
          repData.origin || repData.host || '',
          repData.operation_label || repData.operation_id || '',
          repData.expires_at || '',
          Boolean(privateSecretCopied[repCard.id]),
          privateEntryCardSig(repCard),
          cardErrors[repCard.id] || '',
          thread().archived,
          frozen(),
        ] : null;
        add(uniq(base + ':cred-warn'), JSON.stringify([base, Boolean(dismissedExposedWarnings[base]), repSig]), () => {
          const w = el('section', 'warning-card');
          w.setAttribute('aria-label', repCard ? 'Post-exposure warning and replacement' : 'Secret detected in chat');
          w.appendChild(el('div', 'eyebrow warn', 'Secret detected in chat'));
          w.appendChild(el('h3', '', 'Rotate that key and replace privately'));
          let pePanel = null;
          if (repCard && repData) {
            w.id = 'card-' + repCard.id;
            const actor = thread().assistant ? 'The assistant' : thread().project_lead ? 'The project lead' : (thread().lead_name || 'The lead');
            w.appendChild(el('p', '', actor + ' left the key out of its reply, though chat history still holds what was sent — rotate it if you can.'));
            const pill = el('div', 'dest-pill');
            const destText = [
              repData.tool_label || repData.tool_id || 'Approved tool',
              repData.origin || repData.host || '',
              repData.operation_label || repData.operation_id || '',
            ].filter(Boolean).join(' · ');
            pill.appendChild(el('span', '', destText));
            pill.appendChild(el('span', 'code-tag', repData.code));
            w.appendChild(pill);
            pePanel = buildPrivateEntryPanel(repCard, 'pe-warn');
            if (pePanel.box) w.appendChild(pePanel.box);
            if (pePanel.savedOrigin) {
              w.appendChild(el('div', 'directions', 'Opens your private-entry page in a new tab. Sign in there and enter this code (' + formatPrivateExpiry(repData.expires_at).toLowerCase() + ').'));
            } else if (isEligiblePrivateRequest(repCard)) {
              w.appendChild(el('div', 'directions', 'Copy this code (' + formatPrivateExpiry(repData.expires_at).toLowerCase() + ') and enter it on your private-entry page.'));
            } else {
              w.appendChild(el('div', 'directions', 'Copy this code (' + formatPrivateExpiry(repData.expires_at).toLowerCase() + ') and enter it via your trusted private-entry bookmark.'));
            }
          } else {
            w.appendChild(el('p', '', 'Chat history still holds what was sent — rotate that key if you can, and use a private secret request instead of pasting keys in chat.'));
          }
          const actions = el('div', 'warning-actions');
          if (repCard && repData) {
            const copyLabel = privateSecretCopied[repCard.id] ? 'Copied' : 'Copy request code';
            const copyClosed = thread().archived || frozen();
            const openTarget = { cardId: repCard.id, machine: repData.machine, code: repData.code, raw: pePanel.savedRaw, origin: pePanel.savedOrigin };
            if (pePanel && pePanel.savedOrigin && !pePanel.formOpen) {
              const openBtn = button('Open private entry', 'primary', () => openPrivateEntry(openTarget), copyClosed);
              openBtn.dataset.privateEntryControl = 'open';
              actions.appendChild(openBtn);
              actions.appendChild(button(copyLabel, '', () => copyPrivateSecretCode(live(repCard), repData.code), copyClosed));
            } else {
              actions.appendChild(button(copyLabel, 'primary', () => copyPrivateSecretCode(live(repCard), repData.code), copyClosed));
              if (pePanel && pePanel.eligible && !pePanel.formOpen) {
                const setupTarget = { cardId: repCard.id, machine: repData.machine, code: repData.code };
                const setupBtn = button('Set up private entry', '', () => openPrivateSecretForm(setupTarget, 'setup'), copyClosed);
                setupBtn.dataset.privateEntryControl = 'setup';
                actions.appendChild(setupBtn);
              }
            }
            if (pePanel && pePanel.eligible) w.dataset.privateEntryCard = repCard.id;
          }
          actions.appendChild(button('Dismiss', '', () => {
            dismissedExposedWarnings[base] = true;
            if (compactView) installView(compactView);
            sigs.chat = null;
            render();
          }));
          w.appendChild(actions);
          if (repCard && cardErrors[repCard.id]) w.appendChild(el('div', 'card-error', cardErrors[repCard.id]));
          return w;
        });
      }
      if (parts.files.length) add(uniq(base + ':files'), JSON.stringify([parts.files, thread().archived, thread().kept_files, thread().archive_available_files]), () => attachedRow(parts.files));
    } else if (it.type === 'assistant') {
      const key = uniq(base);
      leadBy(key);
      add(key, itemSig(it), () => {
        const lead = el('div', 'bubble assistant md');
        if (it.id) lead.dataset.messageId = it.id;
        window.WCMarkdown.render(it.text, lead, id);
        return lead;
      });
      voiceCandidates.set(key, { item: it });
      lastAssistant = true;
    } else if (it.type === 'tool') {
      add(uniq(base), itemSig(it), () => {
        const d = el('details', 'tool'); d.appendChild(el('summary', '', it.text));
        d.appendChild(el('pre', 'tool-detail', it.detail || 'No details recorded.'));
        return d;
      });
    } else if (it.type === 'peer') {
      add(uniq(base), itemSig(it), () => {
        const c = el('div', 'ctx');
        const line = el('span', 'peer-line');
        const link = el('a', '', it.title || 'another thread');
        link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(it.thread);
        line.append(it.limit ? 'Message limit reached with ' : 'Talked with ', link);
        if (!it.limit) line.append(' · ' + it.count + (it.count === 1 ? ' message' : ' messages'));
        c.appendChild(line);
        return c;
      });
    } else if (thread().assistant && window.WCNotices.isSourceNotice(it)) {
      add(uniq(base), itemSig(it), () => window.WCNotices.row(it, 'ctx'));
    } else if (thread().project_lead && window.WCNotices.isScheduled(it)) {
      add(uniq(base), itemSig(it) + ':' + schedules.has(it.schedule_id), () => window.WCNotices.scheduledRow(it, 'ctx', schedules));
    } else if (thread().project_lead && window.WCNotices.isFinished(it)) {
      add(uniq(base), itemSig(it), () => window.WCNotices.finishedRow(it, 'ctx'));
    } else if (thread().project_lead && it.type === 'notice') {
      add(uniq(base), itemSig(it), () => {
        const c = el('div', 'ctx');
        c.appendChild(el('span', '', it.text || ''));
        return c;
      });
    } else if (it.type === 'context') {
      add(uniq(base), JSON.stringify([it, thread().title, thread().context]), () => {
        const c = el('div', 'ctx');
        if (it.context === 'stub') {
          const d = el('details'); d.appendChild(el('summary', '', it.text));
          d.appendChild(el('div', '', (thread().title ? thread().title + ': ' : '') + (thread().context || '')));
          c.appendChild(d);
        } else c.appendChild(el('span', '', it.text));
        return c;
      });
    }
  }
  cardsBefore();
  for (const e of buildPendingEntries(uniq)) add(e.key, e.sig, e.make);
  const changed = reconcile(entries);
  processVoiceEntries(entries, voiceCandidates, items, cards, itemKey);
  if (window.WCVoice) window.WCVoice.refresh();
  return changed;
}

export function selectingInChat() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  const anchor = sel.anchorNode;
  const element = anchor.nodeType === Node.ELEMENT_NODE ? anchor : anchor.parentElement;
  return chatEl.contains(anchor) && !element?.closest('.card');
}

export function startSelection() {
  document.addEventListener('selectionchange', () => { if (data && !selectingInChat()) render(); });
}
