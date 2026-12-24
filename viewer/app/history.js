'use strict';

const { appError } = require('./state.js');

function decisionText(card, entry) {
  if (entry?.source !== 'card' || typeof entry.text !== 'string') return false;
  const text = entry.text.replace(/^\[wc:(?:assistant|project-lead)\] /, '');
  const prefix = `[card ${card.id}] `;
  if (!text.startsWith(prefix)) return false;
  const action = card.answered_action;
  const forms = {
    picked: 'picked:', answered: 'answered:', removed: 'removed:',
    skip: 'skipped post-verification', fix: 'fix what the check found', leave: 'leave it',
    'keep-going': 'keep going', 'start-building': 'start building', 'start-thread': 'start thread about:',
  };
  const expected = forms[action] || action;
  return typeof expected === 'string' && text.slice(prefix.length).startsWith(expected);
}

function visibleRows(result, thread) {
  const leads = new Set((thread.sessions || []).filter(session => session.role === 'lead').map(session => session.name));
  return result.items.filter(item => leads.has(item.session || item.to) && ['human', 'assistant'].includes(item.type));
}

async function recentMessages(hub, thread, { limit = 20 } = {}) {
  const chat = require('./chat.js');
  const deps = await chat.gatherDependencies(hub, thread.id);
  const { result } = chat.assembleChatFromDeps(hub, deps);
  const compareString = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const messageId = require('./chat-mockups.js').publicMessageId;
  const messages = visibleRows(result, deps.thread).filter(item => !item.card)
    .sort((a, b) => compareString(String(a.at), String(b.at)) || compareString(String(messageId(a)), String(messageId(b))))
    .map(item => ({ at: item.at, who: item.type === 'human' ? 'user' : 'lead',
      text: (item.text || '').replace(/^[ \t]*\[attached: [^\r\n]*\]\r?$/gm, '[attachment]'),
    })).filter(item => item.text.trim()).slice(-limit);
  return { messages, incomplete: !deps.sessionProved.every(Boolean) };
}

async function threadHistory(hub, thread, { before, limit } = {}) {
  let boundary;
  if (before !== undefined && before !== null) {
    if (typeof before !== 'string' || before.indexOf('|') <= 0 || before.endsWith('|')) throw appError(400, 'invalid cursor');
    const split = before.indexOf('|');
    boundary = { order_at: before.slice(0, split), id: before.slice(split + 1) };
  }
  if (limit === undefined) limit = 50;
  if (!/^[0-9]+$/.test(String(limit)) || !Number.isSafeInteger(Number(limit)) || Number(limit) < 1) throw appError(400, 'invalid limit');
  limit = Math.min(Number(limit), 200);
  const leads = new Set((thread.sessions || []).filter(session => session.role === 'lead').map(session => session.name));
  const { result } = await require('./chat.js').chatWithSnapshot(hub, thread.id);
  const items = visibleRows(result, thread).map(item => {
    const text = item.text || '';
    const session = item.session || item.to;
    const id = require('./chat-mockups.js').publicMessageId(item);
    return { id, who: item.type === 'human' ? 'user' : 'lead', text: text.slice(0, 4000), ...(text.length > 4000 ? { truncated: true } : {}), at: item.at, order_at: item.at };
  });
  const queues = [...Object.entries(thread.queues || {}).filter(([name]) => leads.has(name)).flatMap(([, queue]) => queue),
    ...(thread.sessions || []).filter(session => leads.has(session.name)).flatMap(session => session.queue || [])];
  const spilled = typeof hub?.state?.readSent === 'function' ? await hub.state.readSent(thread.id).catch(() => []) : [];
  const sent = [...spilled, ...(thread.sent || [])];
  for (const card of thread.cards || []) {
    const action = card.answered_action;
    if ((!action && !card.resolved_at && !card.retracted_at) || action === 'recheck' || (typeof action === 'string' && action.startsWith('talk'))) continue;
    const at = card.answered_at || card.resolved_at || card.retracted_at
      || queues.find(entry => decisionText(card, entry))?.at || sent.find(entry => decisionText(card, entry))?.at || null;
    items.push({ id: `card:${card.id}`, who: 'card', kind: card.kind, title: card.title || card.text, answer: card.answered_value ?? action, at, order_at: at || card.created_at || card.at });
  }
  const compareString = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const compare = (a, b) => compareString(String(a.order_at), String(b.order_at)) || compareString(String(a.id), String(b.id));
  items.sort(compare);
  const eligible = boundary ? items.filter(item => compare(item, boundary) < 0) : items;
  const page = eligible.slice(-limit).map(item => ({ ...item, cursor: `${item.order_at}|${item.id}` }));
  return { items: page, next_before: eligible.length > page.length ? page[0].cursor : null };
}

module.exports = { threadHistory, recentMessages };
