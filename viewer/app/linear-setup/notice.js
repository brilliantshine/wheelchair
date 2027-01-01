'use strict';

function description(job) {
  if (!job) return null;
  if (job.state === 'ready') return { state: 'ready', title: 'Your board is ready to move to Linear',
    body: `Review ${job.rows.length} suggestions. Nothing changes until you approve.` };
  if (job.state === 'stopped') return { state: 'stopped', title: 'Moving your board to Linear stopped', body: job.reason };
  if (job.state === 'comparing' && job.wake?.problem === 'stopped') return { state: 'comparing-stopped',
    title: 'Your project lead stopped before finishing', body: 'Open the setup to restart it and ask again.' };
  return null;
}
async function changed(owner, key) {
  const [machine, project] = JSON.parse(key), hub = owner.hub;
  const lead = require('../project-lead');
  const registry = await hub.machines();
  const projectKey = await lead.identity(hub, registry, machine, project);
  const threads = (await hub.allThreads()).filter(thread => !thread.archived && !thread.handed_off);
  const found = await lead.find(hub, registry, threads, projectKey);
  if (!found) return;
  await hub.withThread(found.id, async () => {
    const job = await owner.store.get(key), wanted = description(job), thread = await hub.thread(found.id);
    const cards = (thread.cards || []).filter(card => card.kind === 'needs' && card.reason === 'linear_setup');
    const { addCard, resolveCard } = require('../cards');
    let changed = false;
    for (const card of cards) {
      if (!card.setup_active || wanted && card.setup_job === job.id && card.setup_state === wanted.state) continue;
      card.setup_active = false;
      if (!card.answered && !card.retracted_at && !card.replaced) resolveCard(card, 'app', 'Setup changed');
      changed = true;
    }
    const current = wanted && cards.find(card => card.setup_active && card.setup_job === job.id && card.setup_state === wanted.state);
    if (wanted && !current) {
      addCard(thread, { kind: 'needs', reason: 'linear_setup', title: wanted.title, body: wanted.body,
        setup_job: job.id, setup_state: wanted.state, setup_active: true }, { system: true });
      changed = true;
    } else if (current && !current.answered && (current.title !== wanted.title || current.body !== wanted.body)) {
      current.title = wanted.title; current.body = wanted.body; changed = true;
    }
    if (changed) await hub.save(thread);
  });
}
async function tick(owner) {
  for (const [key] of await owner.store.all()) await changed(owner, key);
}
module.exports = { changed, tick };
