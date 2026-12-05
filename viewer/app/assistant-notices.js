'use strict';

const { createHash } = require('node:crypto');
const { collectNeeds, doneBoundary } = require('./status.js');

const reasons = {
  startup_stuck: 'Session stuck at startup', permission_prompt: 'Permission needed',
  lead_turn_failure: 'Lead turn failed', sessions_ended: 'Sessions ended', quiet_agent: 'Agent needs attention',
};
function waitCategory(reason) {
  if (/left out in Settings/i.test(reason || '')) return 'provider';
  if (/Settings → Models/i.test(reason || '')) return 'models';
  return 'other';
}
function waitText(category) {
  return category === 'provider' ? 'Provider is left out in Settings' : category === 'models' ? 'Check provider settings in Models' : 'Lead is waiting to start';
}
function derive(before, after, enabled, now) {
  const old = before || {};
  const saved = Array.isArray(old._assistant_notices) ? old._assistant_notices : [];
  const entries = saved.slice();
  const ids = new Set(entries.map(n => n.id));
  const episode = { ...(old._assistant_notice_episodes || {}) };
  const add = (key, text) => {
    const id = createHash('sha256').update(JSON.stringify([after.id, key])).digest('hex');
    if (!enabled || ids.has(id)) return;
    ids.add(id); entries.push({ type: 'notice', id, at: new Date(now).toISOString(), text, thread: after.id, title: after.title || 'Untitled thread', project: after.project || null });
  };
  if (before && !after.assistant && !after.project_lead && !after.archived && !after.handed_off && !old.handed_off && !old.handoff_op && !after.handoff_op && !(after.stub && !(after.sessions || []).length)) {
    const priorCards = new Set((old.cards || []).map(c => c.id));
    const done = !after.package && doneBoundary(after)?.card;
    if (done?.id && !priorCards.has(done.id)) add(`done:${done.id}`, 'Lead posted Done');
    const previousNeeds = new Set(collectNeeds(old).map(n => n.card_id));
    const newNeeds = collectNeeds(after).filter(n => n.card_id && !previousNeeds.has(n.card_id));
    const unique = newNeeds.filter(n => {
      if (episode[`need:${n.card_id}`]) return false;
      const card = (after.cards || []).find(c => c.id === n.card_id);
      if (!card?.waiting_session || !card?.blocker_type || card.blocker_type === 'sign_in') return true;
      const key = `blocker:${card.waiting_session}:${card.blocker_type}`;
      if (episode[key]) return false;
      if (enabled) episode[key] = true; return true;
    });
    const signInWaitSessions = new Set();
    if (unique.length) {
      if (enabled) for (const need of unique) episode[`need:${need.card_id}`] = true;
      for (const need of unique) {
        const card = (after.cards || []).find(c => c.id === need.card_id);
        if (card?.blocker_type === 'sign_in' && card.waiting_session) signInWaitSessions.add(card.waiting_session);
      }
      const first = unique[0], card = (after.cards || []).find(c => c.id === first.card_id);
      const label = card?.blocker_type === 'sign_in' && card.body ? card.body : (reasons[card?.reason] || first.title);
      add(`needs:${unique.map(n => n.card_id).sort().join(':')}`, `${label}${unique.length > 1 ? ` and ${unique.length - 1} more` : ''}`);
    }
    const previous = new Map((old.sessions || []).map(s => [s.name, s]));
    for (const session of after.sessions || []) {
      if (session.role !== 'lead' || !session.name) continue;
      const prior = previous.get(session.name);
      if (session.status === 'waiting') {
        const category = waitCategory(session.waiting_reason);
        if (prior?.status !== 'waiting') {
          if (!(category === 'other' && signInWaitSessions.has(session.name))) add(`wait:${session.name}:${category}`, waitText(category));
        } else if (category !== 'other' && category !== waitCategory(prior.waiting_reason)) add(`wait:${session.name}:${category}`, waitText(category));
      }
      if (session.status === 'failed' && !session.live && (prior?.status !== 'failed' || prior?.live)) add(`failed:${session.name}`, session.unanswered_start ? "Couldn't confirm the lead started" : "Lead couldn't start");
      const paused = session.live && !!session.limited_until && Date.parse(session.limited_until) > now;
      const deadline = Date.parse(prior?.limited_until);
      const resumed = deadline <= now && (old.sent || []).some(message => message.to === session.name && Date.parse(message.at) >= deadline);
      const wasPaused = !!prior?.limited_until && !resumed;
      if (paused && !wasPaused) { episode[session.name] = (episode[session.name] || 0) + 1; add(`pause:${session.name}:${episode[session.name]}`, 'Lead paused at a usage limit'); }
    }
  }
  after._assistant_notices = entries;
  after._assistant_notice_episodes = episode;
}
module.exports = { derive };
