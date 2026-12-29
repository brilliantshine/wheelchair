'use strict';
// Prompts, bookkeeping, save and deliver
module.exports = { requestCompact };
const { deliver } = require('./deliver');

async function requestCompact(hub, threadId, name, turnEndedAt, machine) {
  let accepted = false;
  try {
    await hub.call(machine, `/v1/sessions/${encodeURIComponent(name)}/compact`, 'POST', {}, 15_000);
    accepted = true;
  } catch (error) {
    accepted = error.status === 409 && error.message?.includes('session is compacting');
  }
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const target = thread.sessions.find(s => s.name === name);
    if (!target) return;
    if (accepted) {
      target.last_compacted_turn_at = turnEndedAt;
      delete target.managed_turn_generation;
    } else {
      target.compacting = false;
      delete target.compacting_since;
    }
    await hub.save(thread);
    if (!accepted) await deliver(hub, thread, target);
  });
}
