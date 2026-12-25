'use strict';

const { createHash } = require('node:crypto');
const rounds = require('./rounds.js');
const privateFields = new Set(['_completion_evidence', '_completion_pending', '_completion_sweeps', '_completion_pr_reports']);
const valid = url => typeof url === 'string' && /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+$/.test(url);
const time = item => Date.parse(item?.created_at || item?.at) || 0;
function snapshot(thread, card, index, imported = false) {
  const raw = imported ? [{ pr_url: card.pr_url }] : Array.isArray(card.prs) ? card.prs : [{ pr_url: card.pr_url, head: card.head }];
  const prs = raw.map(p => ({ pr_url: p?.pr_url, ...(p?.repo ? { repo: p.repo } : {}), ...(p?.head ? { head: p.head } : {}) }));
  const identity = imported ? `import:${card.at || ''}:${card.pr_url || ''}` : card.id ? `done:${card.id}` : `legacy:${index}:${card.created_at || card.at || ''}:${createHash('sha256').update(JSON.stringify(prs)).digest('hex')}`;
  return { identity, source: imported ? 'import' : 'done', at: time(card), prs, usable: prs.length > 0 && prs.every(p => valid(p.pr_url)) };
}
function canonical(thread) {
  const cards = rounds.currentCards(thread), imported = rounds.imported(thread);
  for (let i = cards.length - 1; i >= 0; i--) {
    const c = cards[i];
    if (c.kind === 'done' && !c.retracted_at && !c.replaced && (!imported?.at || time(c) > time(imported))) return snapshot(thread, c, (thread.cards || []).indexOf(c));
  }
  return imported?.stage === 'done' ? snapshot(thread, imported, -1, true) : null;
}
function watchers(thread) {
  const current = canonical(thread);
  if (current?.usable) return [current];
  const cards = rounds.currentCards(thread), imported = rounds.imported(thread);
  for (let i = cards.length - 1; i >= 0; i--) if (cards[i].kind === 'done' && !cards[i].retracted_at && !cards[i].replaced && (!imported?.at || time(cards[i]) > time(imported))) {
    const candidate = snapshot(thread, cards[i], (thread.cards || []).indexOf(cards[i]));
    if (candidate.usable && candidate.identity !== current?.identity) return [candidate];
  }
  if (imported?.pr_url && (!current || imported.stage == null)) return [snapshot(thread, imported, -1, true)].filter(s => s.usable);
  return [];
}
function pending(thread) { return thread._completion_pending || []; }
function sameSnapshot(a, b) { return Boolean(a && b && a.identity === b.identity && JSON.stringify(a.prs) === JSON.stringify(b.prs)); }
function match(s, observations = []) {
  const results = s.prs.map(p => { const o = observations.find(x => x.pr_url === p.pr_url); return { p, o }; });
  const anyMismatch = results.some(({p,o}) => o?.state === 'MERGED' && p.head && o.head && p.head !== o.head);
  const allRawMerged = results.length > 0 && results.every(({o}) => o?.state === 'MERGED');
  const merged = s.usable && allRawMerged && results.every(({p,o}) => !p.head || (o.head && p.head === o.head));
  const completeHeads = results.every(({p,o}) => !p.head || Boolean(o?.head));
  const conflict = Boolean(allRawMerged && completeHeads && anyMismatch);
  return { merged: Boolean(merged), conflict, pending: !merged && !conflict, allRawMerged, anyMismatch: Boolean(anyMismatch) };
}
function boundaries(thread) {
  const list = [];
  if (thread.imported?.pr_url) list.push({ snapshot: snapshot(thread, thread.imported, -1, true), index: -1 });
  for (const [index, card] of (thread.cards || []).entries()) {
    if (card.kind === 'done' && !card.retracted_at && !card.replaced && (!thread.imported?.at || time(card) > time(thread.imported))) list.push({ snapshot: snapshot(thread, card, index), index });
  }
  return list;
}
function attributable(thread, s, at, index = Infinity) {
  const candidates = boundaries(thread).filter(b => !at || b.snapshot.at < at || (b.snapshot.at === at && b.index < index));
  if (!at) {
    const urls = new Set(s.prs.map(p => p.pr_url));
    const competing = candidates.filter(b => b.snapshot.prs.some(p => urls.has(p.pr_url)));
    return competing.length === 1 && sameSnapshot(competing[0].snapshot, s);
  }
  candidates.sort((a, b) => b.snapshot.at - a.snapshot.at || b.index - a.index);
  return sameSnapshot(candidates[0]?.snapshot, s);
}
function historicalCard(thread, s) {
  return (thread.cards || []).some((c, index) => {
    if (c.kind !== 'merged' || c.retracted_at || c.replaced) return false;
    const urls = Array.isArray(c.prs) ? c.prs.map(p => p.pr_url) : [c.pr_url];
    if (urls.length !== s.prs.length || !s.prs.every(p => urls.includes(p.pr_url))) return false;
    if (c.completion_identity) return c.completion_identity === s.identity;
    return attributable(thread, s, time(c), index);
  });
}
function evidence(thread, s) { return thread._completion_evidence?.[s?.identity]; }
function isMerged(thread, s = canonical(thread)) {
  if (!s?.usable) return false;
  const e = evidence(thread, s);
  if (e && sameSnapshot(e.snapshot, s)) return !!e.merged;
  if (s.prs.some(p => p.head)) return false;
  if (historicalCard(thread, s)) return true;
  return s.prs.length === 1 && thread.merge_noticed_url === s.prs[0].pr_url && attributable(thread, s, Date.parse(thread.merge_noticed_at) || 0);
}
// Every pull request merged, at the completion's commit or another one: what starting a round needs.
function landed(thread, s = canonical(thread)) {
  const e = evidence(thread, s);
  return isMerged(thread, s) || Boolean(s?.usable && e && sameSnapshot(e.snapshot, s) && e.allRawMerged);
}
function scopedObservations(thread, s, observations = []) {
  const prior = evidence(thread, s);
  const saved = sameSnapshot(prior?.snapshot, s) ? prior.observations || [] : [];
  return s.prs.flatMap(p => {
    const old = saved.find(o => o.pr_url === p.pr_url);
    const fresh = observations.find(o => o.pr_url === p.pr_url);
    if (old?.state === 'MERGED') {
      return [{ ...old, ...(fresh?.state === 'MERGED' && !old.head && fresh.head ? { head: fresh.head } : {}) }];
    }
    return fresh ? [{ pr_url: fresh.pr_url, state: fresh.state, ...(fresh.head === undefined ? {} : { head: fresh.head }) }] : [];
  });
}
function record(thread, s, observations) {
  const current = canonical(thread), queued = pending(thread).find(p => sameSnapshot(p, s));
  if (!sameSnapshot(current, s) && !queued) return null;
  observations = scopedObservations(thread, s, observations);
  const result = match(s, observations);
  const prior = evidence(thread, s);
  if (prior?.merged && sameSnapshot(prior.snapshot, s)) return prior;
  thread._completion_evidence ||= {};
  thread._completion_evidence[s.identity] = { snapshot: s, observations, ...result, historical: result.merged && historicalCard(thread, s) };
  if (queued && (result.merged || result.anyMismatch)) thread._completion_pending = pending(thread).filter(p => !sameSnapshot(p, s));
  return result;
}
module.exports = { privateFields, snapshot, canonical, watchers, pending, sameSnapshot, match, scopedObservations, record, historicalCard, evidence, isMerged, landed };
