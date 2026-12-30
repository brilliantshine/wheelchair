// Voice playback and submission
import { chatEl, msgEl, composerEl } from './page.js';

let voiceDrawnKeys = null;
let voiceHighWater = -Infinity;

export function processVoiceEntries(entries, candidates, items, cards, itemKey) {
  if (!window.WCVoice) return;
  const times = timelineEntryTimes(items, cards, itemKey);
  if (!voiceDrawnKeys) {
    voiceDrawnKeys = new Set(entries.map((entry) => entry.key));
    voiceHighWater = newestEntryTime(entries, times);
    return;
  }
  for (const entry of entries) {
    if (voiceDrawnKeys.has(entry.key)) continue;
    const time = timeForEntry(entry.key, times);
    voiceDrawnKeys.add(entry.key);
    if (!Number.isFinite(time)) continue;
    if (time >= voiceHighWater) speakVoiceCandidate(candidates.get(entry.key), entry);
    if (time > voiceHighWater) voiceHighWater = time;
  }
}

function timelineEntryTimes(items, cards, itemKey) {
  const times = new Map();
  for (const item of items) {
    const base = itemKey(item);
    times.set(base, Date.parse(item.at));
  }
  for (const card of cards) {
    times.set('card:' + card.id, Date.parse(card.created_at || card.at));
  }
  return times;
}

function newestEntryTime(entries, times) {
  let newest = -Infinity;
  for (const entry of entries) {
    const time = timeForEntry(entry.key, times);
    if (Number.isFinite(time)) newest = Math.max(newest, time);
  }
  return newest;
}

function timeForEntry(key, times) {
  if (times.has(key)) return times.get(key);
  for (const [base, time] of times) {
    if (key.startsWith(base + '#')) return time;
  }
  return NaN;
}

function speakVoiceCandidate(candidate, entry) {
  if (!candidate) return;
  if (candidate.item) {
    window.WCVoice.speakReply(candidate.item.text || '', voiceAnchor(entry.key, candidate));
    return;
  }
  const card = candidate.card;
  const anchor = voiceAnchor(entry.key, candidate);
  window.WCVoice.speakCard(card, anchor);
}

function voiceAnchor(key, candidate) {
  if (candidate.card) {
    return chatEl.querySelector('[data-card="' + CSS.escape(candidate.card.id) + '"]');
  }
  if (candidate.item.id) {
    const byId = chatEl.querySelector('[data-message-id="' +
      CSS.escape(candidate.item.id) + '"]');
    if (byId) return byId;
  }
  return chatEl.querySelector('[data-key="' + CSS.escape(key) + '"]');
}

function submitVoiceMessage() {
  document.getElementById('composer').requestSubmit();
}

function threadPageOpen() {
  return true;
}

export function startVoice() {
  window.WCVoice.attachComposer({
    textarea: msgEl,
    controlsHost: composerEl,
    conversationRoot: document.querySelector('.col-main'),
    submit: submitVoiceMessage,
    isOpen: threadPageOpen,
  });
}
