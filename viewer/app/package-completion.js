'use strict';

const rounds = require('./rounds.js');
const { createHash } = require('node:crypto');
const { canonical, isMerged } = require('./completion-merges.js');
const { doneBoundary, isNewerThanBoundary, activeProgress, progressStage } = require('./status.js');
const { isMultiRepoThread } = require('./multi-repo.js');
const { POLLING_FACTS } = require('./polling.js');

function completionSignature(snap) {
  if (!snap?.usable) return null;
  const entries = snap.prs
    .map((p) => JSON.stringify([p.repo || '', p.pr_url || '', p.head || '']))
    .sort();
  return createHash('sha256').update(entries.join('\n')).digest('hex');
}

function isSameHeadMatch(thread, boundary, pv) {
  if (!boundary || !pv || !['running', 'finished', 'skipped'].includes(pv.state)) return false;
  const multi = isMultiRepoThread(thread) || Array.isArray(boundary.prs);
  if (!multi) {
    return Boolean(pv.head && boundary.head && pv.head === boundary.head);
  }
  if (!pv.commits || typeof pv.commits !== 'object') return false;
  const attachedPv = boundary.card?.post_verify_card
    ? rounds.currentCards(thread).find((c) => c.id === boundary.card.post_verify_card && c.kind === 'post_verify' && !c.retracted_at)
    : null;
  const baselineCommits = attachedPv && ['finished', 'skipped'].includes(attachedPv.state) && attachedPv.commits
    ? attachedPv.commits
    : null;
  const aliases = new Set([
    ...(thread.multi_repo?.repos || []).map((r) => r.alias),
    ...Object.keys(pv.commits),
  ]);
  if (!aliases.size) return false;
  for (const alias of aliases) {
    const expected = baselineCommits?.[alias] || boundary.prs?.find((p) => p.repo === alias)?.head || null;
    if (!expected || pv.commits[alias] !== expected) return false;
  }
  return true;
}

function isReopenedForDone(thread, postVerifyCardId) {
  const boundary = doneBoundary(thread);
  if (activeProgress(thread, boundary)) return true;
  const pv = rounds.currentCards(thread).find((c) => c.id === postVerifyCardId && c.kind === 'post_verify' && !c.retracted_at);
  if (!pv) return false;
  return !isSameHeadMatch(thread, boundary, pv);
}

function memberCompletion(thread) {
  if (thread[POLLING_FACTS]) return thread[POLLING_FACTS].memberCompletion;
  const boundary = doneBoundary(thread);
  const snap = canonical(thread);
  const signature = completionSignature(snap);
  const underlyingMerged = isMerged(thread, snap);
  const progress = activeProgress(thread, boundary);
  const pStage = progressStage(progress);
  const postVerifies = rounds.currentCards(thread).filter((c) => (
    c.kind === 'post_verify' && !c.retracted_at && !c.replaced && isNewerThanBoundary(thread, c, boundary)
  ));
  const hasRunningPv = postVerifies.some((c) => (
    c.state === 'running' && !c.answered && (Boolean(progress) || !isSameHeadMatch(thread, boundary, c))
  ));
  const hasOpenSettledPv = postVerifies.some((c) => (
    ['finished', 'skipped'].includes(c.state) && (Boolean(progress) || !isSameHeadMatch(thread, boundary, c))
  ));
  const hasOpenWork = Boolean(progress || hasRunningPv || hasOpenSettledPv);
  const reopened = Boolean(boundary && hasOpenWork);
  const merged = Boolean(underlyingMerged && !hasOpenWork);
  let stage = null;
  if (hasRunningPv) stage = 'verifying';
  else if (pStage) stage = pStage.key;
  else if (hasOpenSettledPv) stage = 'awaiting_done';
  else if (underlyingMerged) stage = 'merged';
  else if (boundary) stage = 'done';
  return { merged, reopened, stage, signature };
}

module.exports = { memberCompletion, completionSignature, isSameHeadMatch, isReopenedForDone };
