'use strict';
const PAIR_LIMIT = 20;
const PAIR_WINDOW_MS = 3600000;
function append(thread, entry) { thread.peer_log = [...(thread.peer_log || []), entry].slice(-200); }
// Record the public payload only when the recipient accepts the input.
// Both an immediate acknowledgment and a later receipt lookup reach here.
function received(thread, entry, at = new Date().toISOString()) {
  const peer = entry.peer;
  if (!peer) return;
  const prefix = `[wc:from ${peer.session}] [thread ${peer.thread}: ${peer.title}] ${peer.question ? `[question ${peer.question}] ` : ''}`;
  append(thread, { at, ...peer, direction: 'received', text: entry.text.slice(prefix.length) });
}
function heldEntry(session, entry) { return !session.live && session.status !== 'pending' && Boolean(entry.peer); }
function dropHeld(thread) {
  for (const session of thread.sessions || []) {
    if (session.live || session.status === 'pending') continue;
    if (session.queue) session.queue = session.queue.filter(entry => !heldEntry(session, entry));
    if (thread.queues?.[session.name]) thread.queues[session.name] = thread.queues[session.name].filter(entry => !heldEntry(session, entry));
  }
}

// Save the intent with the sender's card. Sequence numbers only increase.
// Holding only the destination lock avoids deadlock on mutual sends.
function reserve(thread, card, target) {
  thread._peer_sequence = (thread._peer_sequence || 0) + 1;
  (thread._peer_outbox ||= []).push({ target, id: card.id, seq: thread._peer_sequence,
    title: require('./peers.js').threadName(thread) });
}

async function forward(hub, source, target, id) {
  const peers = require('./peers.js');
  const { appError } = require('./state.js');
  const result = await hub.withThread(target, async () => {
    const sender = await hub.state.thread(source);
    const pending = sender._peer_outbox?.filter(entry => entry.target === target);
    if (!pending?.length || (id && !pending.some(entry => entry.id === id))) return;
    const through = pending.at(-1).seq;
    const chosen = await hub.updateThread(target, async thread => {
      const seen = thread._peer_received?.[source] || 0;
      if (seen >= through) return { through };
      const refuse = () => ({ through, refused: pending.filter(entry => entry.seq > seen).map(entry => entry.id) });
      if (!peers.reachable(hub, sender) || !peers.reachable(hub, thread) || thread.project_lead
          || (sender.project !== thread.project && !peers.linked(sender, thread))
          || !await peers.sameMachine(hub, await hub.machines(), sender.machine, thread.machine))
        return refuse();
      const lead = require('./lead-recipient.js').activeLead(thread)
        || thread.sessions.findLast(s => s.role === 'lead' && !s.succession_candidate && !s.succession_failed);
      if (!lead) return refuse();
      lead.queue ||= [];
      const wanted = new Set(pending.map(entry => entry.id));
      const cards = new Map();
      for (let i = sender.cards.length - 1; i >= 0 && cards.size < pending.length; i--) {
        const card = sender.cards[i];
        if (wanted.has(card.id)) cards.set(card.id, card);
      }
      for (const entry of pending) {
        if (entry.seq <= seen) continue;
        const card = cards.get(entry.id);
        if (card?.kind !== 'message') throw appError(409, 'missing peer message');
        lead.queue.push({
          text: `[wc:from ${card.session}] [thread ${source}: ${entry.title}] ${card.asks === true ? `[question ${card.id}] ` : ''}${card.text}`,
          id: require('node:crypto').randomUUID(), source: 'session', at: new Date().toISOString(),
          peer: { thread: source, title: entry.title, session: card.session, ...(card.asks === true ? { question: card.id } : {}) },
        });
      }
      (thread.queues ||= {})[lead.name] = lead.queue;
      // Commit the receipt with the queue. It survives consumption, rotation
      // of the peer log and a crash before the sender clears the pending IDs.
      (thread._peer_received ||= {})[source] = through;
      return { through, name: lead.name, held: !lead.live, native: lead.transport === 'native' };
    });
    if (chosen.name && !chosen.held) {
      // The recipient queue is durable. A busy provider must not keep either
      // lead locked or make the sender wait for an input acknowledgment.
      if (chosen.native) hub.trackDelivery(() => require('./sessions.js').wakeOrdinary(hub, target, chosen.name));
      else await hub.deliver(await hub.thread(target), chosen.name);
    }
    return chosen;
  });
  if (result) await hub.withThread(source, () => hub.updateThread(source, thread => {
    if (result.refused) {
      const denied = new Set(result.refused);
      for (const card of thread.cards) {
        if (denied.has(card.id)) card.delivery_error = 'peer is no longer reachable';
      }
    }
    thread._peer_outbox = (thread._peer_outbox || []).filter(item => item.target !== target || item.seq > result.through);
    if (!thread._peer_outbox.length) delete thread._peer_outbox;
  }));
  if (result?.refused?.includes(id)) throw appError(422, 'peer is no longer reachable');
  return result;
}

async function retry(hub, snapshot) {
  if (!snapshot._peer_outbox?.length || snapshot.archived) return;
  const targets = new Set(snapshot._peer_outbox.map(item => item.target));
  await Promise.allSettled([...targets].map(target => forward(hub, snapshot.id, target)));
}

module.exports = { PAIR_LIMIT, PAIR_WINDOW_MS, append, received, heldEntry, dropHeld, reserve, forward, retry };
