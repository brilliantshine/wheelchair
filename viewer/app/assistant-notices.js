'use strict';

const { createHash } = require('node:crypto');
const { collectNeeds, doneBoundary, activeProgress, progressStage } = require('./status.js');
const completion = require('./completion-merges.js');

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
    const current = completion.canonical(after);
    const mergeText = (snapshot, earlier) => {
      const refs = snapshot.prs.map(p => p.pr_url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)$/)).filter(Boolean).map(m => `${m[1]}#${m[2]}`).join(', ');
      const base = snapshot.prs.length > 1 ? 'Pull requests merged' : 'Pull request merged';
      if (!earlier) return base;
      const progress = activeProgress(after);
      const running = (after.cards || []).some(c => c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at && (Date.parse(c.created_at || c.at) || 0) > (current?.at || 0));
      const stage = running ? 'Verifying' : progressStage(progress)?.label || (current ? 'Done' : null);
      return `${base} for earlier work${refs ? ` (${refs})` : ''}${stage ? ` · ${stage} now` : ''}`;
    };
    for (const [identity, evidence] of Object.entries(after._completion_evidence || {})) {
      const beforeEvidence = old._completion_evidence?.[identity];
      if (!evidence.merged || beforeEvidence?.merged || evidence.historical) continue;
      if (current?.identity === identity && done?.id && !priorCards.has(done.id)) continue;
      add(`merge:${identity}`, mergeText(evidence.snapshot, current?.identity !== identity || Boolean(activeProgress(after))));
    }
    if (done?.id && !priorCards.has(done.id)) {
      if (current && completion.isMerged(after, current)) add(`merge:${current.identity}`, mergeText(current, false));
      else add(`done:${done.id}`, 'Lead posted Done');
    }
    const previousNeeds = new Set(collectNeeds(old).map(n => n.card_id));
    const newNeeds = collectNeeds(after).filter(n => n.card_id && !previousNeeds.has(n.card_id));
    const unique = newNeeds.filter(n => {
      if (episode[`need:${n.card_id}`]) return false;
      const card = (after.cards || []).find(c => c.id === n.card_id);
      if (!card?.waiting_session || !card?.blocker_type) return true;
      const key = `blocker:${card.waiting_session}:${card.blocker_type}`;
      if (episode[key]) return false;
      if (enabled) episode[key] = true; return true;
    });
    if (unique.length) {
      if (enabled) for (const need of unique) episode[`need:${need.card_id}`] = true;
      const first = unique[0], card = (after.cards || []).find(c => c.id === first.card_id);
      const label = reasons[card?.reason] || first.title;
      add(`needs:${unique.map(n => n.card_id).sort().join(':')}`, `${label}${unique.length > 1 ? ` and ${unique.length - 1} more` : ''}`);
    }
    const previous = new Map((old.sessions || []).map(s => [s.name, s]));
    for (const session of after.sessions || []) {
      if (session.role !== 'lead' || !session.name) continue;
      const prior = previous.get(session.name);
      if (session.status === 'waiting') {
        const category = waitCategory(session.waiting_reason);
        if (prior?.status !== 'waiting') add(`wait:${session.name}:${category}`, waitText(category));
        else if (category !== 'other' && category !== waitCategory(prior.waiting_reason)) add(`wait:${session.name}:${category}`, waitText(category));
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
