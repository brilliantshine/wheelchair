'use strict';

const rounds = require('./rounds.js');
const { currentDone } = require('./cards.js');
const { special } = require('./assistant.js');
const { POLLING_FACTS } = require('./polling.js');

function collectNeeds(thread) {
  if (thread[POLLING_FACTS]) return thread[POLLING_FACTS].needs;
  return rounds.currentCards(thread).filter((card) => {
    if (card.replaced || card.answered || card.retracted_at) return false;
    if (['question', 'needs', 'approval', 'reach', 'permit', 'linear_create'].includes(card.kind)) return true;
    if (card.kind === 'command') return ['waiting', 'starting'].includes(card.state);
    return card.kind === 'sudo' && card.state === 'waiting';
  }).map((card) => ({
    thread_id: thread.id, card_id: card.id, kind: card.kind,
    title: card.kind === 'command' ? 'Run a command?'
      : card.kind === 'sudo' ? 'Run as root?'
        : card.kind === 'permit' ? `Push to #${card.pr_number}?`
          : card.kind === 'linear_create' ? 'Create in Linear?'
            : card.kind === 'reach' ? card.title || 'Allow cross-project message?'
              : card.title || card.question || 'Approval',
  }));
}

function cardIndex(cards, card) {
  if (!card) return -1;
  return card.id ? cards.findIndex((c) => c.id === card.id) : cards.indexOf(card);
}

function isNewerThanBoundary(thread, card, boundary = doneBoundary(thread)) {
  if (!card) return false;
  if (!boundary) return true;
  const at = Date.parse(card.created_at || card.at) || 0;
  if (at !== boundary.at) return at > boundary.at;
  if (!boundary.card) return false;
  const cards = thread.cards || [];
  const idx = cardIndex(cards, card);
  const bIdx = cardIndex(cards, boundary.card);
  return idx !== -1 && bIdx !== -1 && idx > bIdx;
}

function activePostVerify(thread) {
  if (thread[POLLING_FACTS]) return thread[POLLING_FACTS].postVerify;
  const boundary = doneBoundary(thread);
  return rounds.currentCards(thread).some((c) => c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at && isNewerThanBoundary(thread, c, boundary));
}

function isWorking(thread) {
  if (thread[POLLING_FACTS]) return thread[POLLING_FACTS].working;
  return !thread.archived && !thread.handed_off
    && (activePostVerify(thread) || (thread.sessions || []).some((s) => (s.role === 'lead' || rounds.currentSessions(thread).includes(s)) && s.live && s.ready && s.turn_ended === false));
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
  if (rounds.imported(thread)?.stage === 'done') {
    const imported = rounds.imported(thread);
    return { card: null, at: Date.parse(imported.at) || 0, pr_url: typeof imported.pr_url === 'string' && imported.pr_url.trim() ? imported.pr_url : null, prs: null, head: null, imported: true };
  }
  return null;
}

function isMerged(thread) { return require('./completion-merges.js').isMerged(thread); }

function activeProgress(thread, boundary = doneBoundary(thread)) {
  const pinned = thread.pinned?.progress;
  const progress = pinned && (!thread.round || rounds.currentCards(thread).some(c => c.id === pinned.id)) && !pinned.replaced && !pinned.retracted_at ? pinned
    : [...rounds.currentCards(thread)].reverse().find((c) => c.kind === 'progress' && !c.replaced && !c.retracted_at);
  if (!progress) return null;
  return isNewerThanBoundary(thread, progress, boundary) ? progress : null;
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
  const facts = thread[POLLING_FACTS];
  const boundary = facts ? facts.done : doneBoundary(thread);
  const merged = facts ? facts.merged : isMerged(thread, boundary);
  const pStage = facts ? facts.progress : progressStage(activeProgress(thread, boundary));
  let key = null;
  let label = null;
  if (activePostVerify(thread)) { key = 'verifying'; label = 'Verifying'; }
  else if (boundary && pStage) ({ key, label } = pStage);
  else if (merged) { key = 'merged'; label = 'Merged'; }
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
  else if (thread.round?.work === 'fix') { key = 'building'; label = 'Building'; }
  else if (thread.slug || thread.round) { key = 'idea'; label = 'Idea'; }
  const tone = needs_you ? 'amber' : ['done', 'merged'].includes(key) ? 'green' : key ? 'blue' : '';
  return { key, label, group: key, tone, needs_you, needs_count, working, merged, done: Boolean(boundary), plan_status: normalizedPlan };
}

module.exports = { collectNeeds, activePostVerify, isWorking, doneBoundary, isNewerThanBoundary, isMerged, activeProgress, progressStage, resolveThreadStatus };
