'use strict';

const { currentDone } = require('./cards.js');
const { special } = require('./assistant.js');

function collectNeeds(thread) {
  return (thread.cards || []).filter((card) => {
    if (card.replaced || card.answered || card.retracted_at) return false;
    if (['question', 'needs', 'approval', 'reach', 'permit'].includes(card.kind)) return true;
    if (card.kind === 'command') return ['waiting', 'starting'].includes(card.state);
    return card.kind === 'sudo' && card.state === 'waiting';
  }).map((card) => ({
    thread_id: thread.id, card_id: card.id, kind: card.kind,
    title: card.kind === 'command' ? 'Run a command?'
      : card.kind === 'sudo' ? 'Run as root?'
        : card.kind === 'permit' ? `Push to #${card.pr_number}?`
          : card.kind === 'reach' ? card.title || 'Allow cross-project message?'
            : card.title || card.question || 'Approval',
  }));
}

function activePostVerify(thread) {
  const boundary = doneBoundary(thread);
  return (thread.cards || []).some(c => c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at && (!boundary || (Date.parse(c.created_at || c.at) || 0) > boundary.at));
}

function isWorking(thread) {
  return !thread.archived && !thread.handed_off
    && (activePostVerify(thread) || (thread.sessions || []).some((s) => s.live && s.ready && s.turn_ended === false));
}

function doneBoundary(thread) {
  const card = currentDone(thread);
  if (card) {
    const prs = Array.isArray(card.prs) ? card.prs : null;
    const valid = prs?.filter((p) => typeof p.pr_url === 'string' && p.pr_url.trim()) || [];
    const pr_url = prs?.length ? (valid.find((p) => p.repo === thread.multi_repo?.primary) || valid[0])?.pr_url || null
      : typeof card.pr_url === 'string' && card.pr_url.trim() ? card.pr_url : null;
    return { card, at: Date.parse(card.created_at || card.at) || 0, pr_url, prs, head: card.head || null, imported: false };
  }
  if (thread.imported?.stage === 'done') {
    const imported = thread.imported;
    return { card: null, at: Date.parse(imported.at) || 0, pr_url: typeof imported.pr_url === 'string' && imported.pr_url.trim() ? imported.pr_url : null, prs: null, head: null, imported: true };
  }
  return null;
}

function isMerged(thread, boundary = doneBoundary(thread)) {
  if (!boundary) return false;
  const importAt = thread.imported?.at ? Date.parse(thread.imported.at) : 0;
  const cutoff = Math.max(boundary.at, importAt);
  const multi = boundary.prs && boundary.prs.length > 0;
  const mergedCard = (thread.cards || []).some((c) => c.kind === 'merged' && !c.retracted_at && !c.replaced
    && (Date.parse(c.created_at || c.at) || 0) >= cutoff
    && (!boundary.pr_url || !c.pr_url || c.pr_url === boundary.pr_url)
    && (!multi || !c.prs || boundary.prs.filter((pr) => typeof pr.pr_url === 'string' && pr.pr_url.trim())
      .every((pr) => c.prs.some((p) => p.pr_url === pr.pr_url))));
  if (mergedCard) return true;
  if (multi) return Boolean((boundary.pr_url && thread.merge_noticed_url === boundary.pr_url && (Date.parse(thread.merge_noticed_at) || 0) >= boundary.at)
    || (boundary.head && thread.pr_states_head === boundary.head && boundary.prs.every((pr) => thread.pr_states?.[pr.pr_url] === 'MERGED')));
  return Boolean(boundary.pr_url && thread.merge_noticed_url === boundary.pr_url);
}

function activeProgress(thread, boundary = doneBoundary(thread)) {
  const pinned = thread.pinned?.progress;
  const progress = pinned && !pinned.replaced && !pinned.retracted_at ? pinned
    : [...(thread.cards || [])].reverse().find((c) => c.kind === 'progress' && !c.replaced && !c.retracted_at);
  if (!progress) return null;
  return !boundary || (Date.parse(progress.created_at || progress.at) || 0) > boundary.at ? progress : null;
}

function progressStage(progress) {
  if (!progress) return null;
  if (progress.stage === 'verify') return progress.phase === 'clean' ? { key: 'verified', label: 'Verified' } : { key: 'verifying', label: 'Verifying' };
  if (!progress.stage || progress.stage === 'build') return { key: 'building', label: 'Building' };
  if (progress.stage === 'review') return { key: 'review', label: 'Review' };
  return null;
}

function resolveThreadStatus(thread, planStatus) {
  const normalizedPlan = planStatus || null;
  const needs_count = collectNeeds(thread).length;
  const needs_you = needs_count > 0;
  const working = isWorking(thread);
  if (special(thread) || thread.package || (thread.stub && !(thread.sessions || []).length)) {
    return { key: null, label: null, group: null, tone: needs_you ? 'amber' : '', needs_you, needs_count, working, merged: false, done: false, plan_status: null };
  }
  const boundary = doneBoundary(thread);
  const merged = isMerged(thread, boundary);
  const pStage = progressStage(activeProgress(thread, boundary));
  let key = null;
  let label = null;
  if (activePostVerify(thread)) { key = 'verifying'; label = 'Verifying'; }
  else if (merged) { key = 'merged'; label = 'Merged'; }
  else if (boundary && pStage) ({ key, label } = pStage);
  else if (boundary) { key = 'done'; label = 'Done'; }
  else if (pStage?.key === 'verified') { key = 'verified'; label = 'Verified'; }
  else if (normalizedPlan === 'done') {
    if (pStage?.key === 'verifying') { key = 'verifying'; label = 'Verifying'; }
    else { key = 'building'; label = 'Building'; }
  } else if (normalizedPlan === 'verifying' || pStage?.key === 'verifying') { key = 'verifying'; label = 'Verifying'; }
  else if (normalizedPlan === 'implementing' || pStage?.key === 'building') { key = 'building'; label = 'Building'; }
  else if (normalizedPlan === 'planning') { key = 'planning'; label = 'Planning'; }
  else if (normalizedPlan === 'approved') { key = 'ready'; label = 'Ready to build'; }
  else if (normalizedPlan === 'ready-for-review' || pStage?.key === 'review') { key = 'review'; label = 'Review'; }
  else if (thread.slug) { key = 'idea'; label = 'Idea'; }
  const tone = needs_you ? 'amber' : ['done', 'merged'].includes(key) ? 'green' : key ? 'blue' : '';
  return { key, label, group: key, tone, needs_you, needs_count, working, merged, done: Boolean(boundary), plan_status: normalizedPlan };
}

module.exports = { collectNeeds, isWorking, doneBoundary, isMerged, activeProgress, progressStage, resolveThreadStatus };
