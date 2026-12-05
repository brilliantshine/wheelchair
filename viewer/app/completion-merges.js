'use strict';

const { createHash } = require('node:crypto');
const valid = url => typeof url === 'string' && /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+$/.test(url);
const time = item => Date.parse(item?.created_at || item?.at) || 0;
function snapshot(thread, card, index, imported = false) {
  const raw = imported ? [{ pr_url: card.pr_url }] : Array.isArray(card.prs) ? card.prs : [{ pr_url: card.pr_url, head: card.head }];
  const prs = raw.map(p => ({ pr_url: p?.pr_url, ...(p?.repo ? { repo: p.repo } : {}), ...(p?.head ? { head: p.head } : {}) }));
  const identity = imported ? `import:${card.at || ''}:${card.pr_url || ''}` : card.id ? `done:${card.id}` : `legacy:${index}:${card.created_at || card.at || ''}:${createHash('sha256').update(JSON.stringify(prs)).digest('hex')}`;
  return { identity, source: imported ? 'import' : 'done', at: time(card), prs, usable: prs.length > 0 && prs.every(p => valid(p.pr_url)) };
}
function canonical(thread) {
  const cards = thread.cards || [];
  for (let i = cards.length - 1; i >= 0; i--) {
    const c = cards[i];
    if (c.kind === 'done' && !c.retracted_at && !c.replaced && (!thread.imported?.at || time(c) > time(thread.imported))) return snapshot(thread, c, i);
  }
  return thread.imported?.stage === 'done' ? snapshot(thread, thread.imported, -1, true) : null;
}
function watchers(thread) {
  const current = canonical(thread);
  if (current?.usable) return [current];
  const cards = thread.cards || [];
  for (let i = cards.length - 1; i >= 0; i--) if (cards[i].kind === 'done' && !cards[i].retracted_at) {
    const candidate = snapshot(thread, cards[i], i);
    if (candidate.usable && candidate.identity !== current?.identity) return [candidate];
  }
  if (!current && thread.imported?.pr_url) return [snapshot(thread, thread.imported, -1, true)].filter(s => s.usable);
  return [];
}
function pending(thread) { return thread._completion_pending || []; }
function sameSnapshot(a, b) { return Boolean(a && b && a.identity === b.identity && JSON.stringify(a.prs) === JSON.stringify(b.prs)); }
function match(s, observations = []) {
  const results = s.prs.map(p => { const o = observations.find(x => x.pr_url === p.pr_url); return { p, o }; });
  const anyMismatch = results.some(({p,o}) => o?.state === 'MERGED' && p.head && o.head && p.head !== o.head);
  const allRawMerged = results.length > 0 && results.every(({o}) => o?.state === 'MERGED');
  const merged = s.usable && allRawMerged && results.every(({p,o}) => !p.head || (o.head && p.head === o.head));
  return { merged: Boolean(merged), conflict: Boolean(allRawMerged && anyMismatch), pending: !merged && !(allRawMerged && anyMismatch), allRawMerged, anyMismatch: Boolean(anyMismatch) };
}
function historicalCard(thread, s) {
  const boundaries = (thread.cards || []).flatMap((c, i) => c.kind === 'done' && !c.retracted_at ? [snapshot(thread, c, i)] : []);
  if (thread.imported?.pr_url) boundaries.push(snapshot(thread, thread.imported, -1, true));
  return (thread.cards || []).some(c => {
    if (c.kind !== 'merged' || c.retracted_at || c.replaced) return false;
    const urls = Array.isArray(c.prs) ? c.prs.map(p => p.pr_url) : [c.pr_url];
    if (!s.prs.every(p => urls.includes(p.pr_url))) return false;
    if (c.completion_identity) return c.completion_identity === s.identity;
    const at = time(c);
    const candidates = boundaries.filter(b => (!at || b.at <= at));
    if (!at) return candidates.length === 1 && sameSnapshot(candidates[0], s);
    candidates.sort ( (a,b) => b.at - a.at );
    return sameSnapshot(candidates[0], s);
  });
}
function evidence(thread, s) { return thread._completion_evidence?.[s?.identity]; }
function isMerged(thread, s = canonical(thread)) {
  if (!s?.usable) return false;
  const e = evidence(thread, s);
  if (e && sameSnapshot(e.snapshot, s)) return !!e.merged;
  if (s.prs.some(p => p.head)) return false;
  if (historicalCard(thread, s)) return true;
  const boundaries = (thread.cards || []).filter(c => c.kind === 'done' && !c.retracted_at && (c.pr_url === s.prs[0].pr_url || c.prs?.some(p => p.pr_url === s.prs[0].pr_url)));
  return s.prs.length === 1 && thread.merge_noticed_url === s.prs[0].pr_url && (thread.merge_noticed_at ? (Date.parse(thread.merge_noticed_at) || 0) >= s.at : boundaries.length <= 1);
}
function record(thread, s, observations) {
  const current = canonical(thread), queued = pending(thread).find(p => sameSnapshot(p, s));
  if (!sameSnapshot(current, s) && !queued) return null;
  const result = match(s, observations);
  const prior = evidence(thread, s);
  if (prior?.merged && sameSnapshot(prior.snapshot, s)) return prior;
  thread._completion_evidence ||= {};
  thread._completion_evidence[s.identity] = { snapshot: s, ...result, historical: result.merged && historicalCard(thread, s) };
  if (queued && (result.merged || result.anyMismatch)) thread._completion_pending = pending(thread).filter(p => !sameSnapshot(p, s));
  return result;
}
module.exports = { snapshot, canonical, watchers, pending, sameSnapshot, match, record, historicalCard, evidence, isMerged };
