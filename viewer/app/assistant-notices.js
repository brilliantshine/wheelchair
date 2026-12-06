'use strict';

const { createHash } = require('node:crypto');
const { collectNeeds, doneBoundary, resolveThreadStatus } = require('./status.js');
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

function mergeText(snapshot, earlier, stage) {
  const base = snapshot.prs.length > 1 ? 'Pull requests merged' : 'Pull request merged';
  if (!earlier) return base;
  const refs = snapshot.prs.map(({ pr_url }) => /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)$/.exec(pr_url))
    .filter(Boolean).map(([, repo, number]) => `${repo}#${number}`).join(', ');
  return `${base} for earlier work${refs ? ` (${refs})` : ''}${stage ? ` · ${stage} now` : ''}`;
}

function deriveCompletionNotices(before, after, add) {
  if (after.package) return;
  const current = completion.canonical(after);
  const done = doneBoundary(after)?.card;
  const accepted = done?.id && !(before.cards || []).some(c => c.id === done.id);
  const previous = completion.canonical(before);
  for (const [identity, evidence] of Object.entries(after._completion_evidence || {})) {
    if (!evidence.merged || before._completion_evidence?.[identity]?.merged || evidence.historical) continue;
    if (current?.identity === identity && accepted) continue;
    if (completion.sameSnapshot(previous, evidence.snapshot) && completion.isMerged(before, previous)) continue;
    const status = resolveThreadStatus(after);
    const earlier = current?.identity !== identity || status.key !== 'merged';
    add(`merge:${identity}`, mergeText(evidence.snapshot, earlier, status.label));
  }
  if (accepted) {
    if (current && completion.isMerged(after, current)) add(`merge:${current.identity}`, mergeText(current, false));
    else add(`done:${done.id}`, 'Lead posted Done');
  }
}

const LIVE_FINISH = Symbol.for('wheelchair.packageLiveFinish');

function derivePackageNotices(before, after, add) {
  if (!after.package) return;
  const finishedAt = after.package.finished_at;
  if (!finishedAt) return;
  if (after[LIVE_FINISH] !== finishedAt) return;
  if (before?.package?.finished_at === finishedAt) return;
  if (after._package_reconcile?.restored_finish_at === finishedAt) return;
  add(`package-finish:${finishedAt}`, after.package.stopped_at ? 'Package stopped' : 'Package finished');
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
    deriveCompletionNotices(old, after, add);
    derivePackageNotices(old, after, add);
    const previousNeeds = new Set(collectNeeds(old).map(n => n.card_id));
    const newNeeds = collectNeeds(after).filter(n => n.card_id && !previousNeeds.has(n.card_id));
    const signInWaitSessions = new Set();
    const otherNeeds = [];
    for (const need of newNeeds) {
      if (episode[`need:${need.card_id}`]) continue;
      const card = (after.cards || []).find(c => c.id === need.card_id);
      if (card?.blocker_type === 'sign_in') {
        if (enabled) episode[`need:${need.card_id}`] = true;
        if (card.waiting_session) signInWaitSessions.add(card.waiting_session);
        add(`need:${need.card_id}`, card.body || need.title);
        continue;
      }
      if (card?.waiting_session && card?.blocker_type) {
        const key = `blocker:${card.waiting_session}:${card.blocker_type}`;
        if (episode[key]) continue;
        if (enabled) episode[key] = true;
      }
      otherNeeds.push(need);
    }
    if (otherNeeds.length) {
      if (enabled) for (const need of otherNeeds) episode[`need:${need.card_id}`] = true;
      const first = otherNeeds[0], card = (after.cards || []).find(c => c.id === first.card_id);
      add(`needs:${otherNeeds.map(n => n.card_id).sort().join(':')}`, `${reasons[card?.reason] || first.title}${otherNeeds.length > 1 ? ` and ${otherNeeds.length - 1} more` : ''}`);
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
