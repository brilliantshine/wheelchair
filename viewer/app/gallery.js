'use strict';
const rounds = require('./rounds.js');
const { branchField } = require('./branch-name.js');

const crypto = require('node:crypto');
const { appError } = require('./state.js');
const isMockupCard = c => !!c && ['artifact', 'diagram'].includes(c.kind) && c.format === 'mockup' && !c.retracted_at;
const fileKey = c => isMockupCard(c) ? `${c.plan}/${c.kind === 'artifact' ? 'artifacts' : 'graphs'}/${c.kind === 'artifact' ? c.artifact : c.graph}.html` : null;
const eligible = t => (t.cards || []).some(isMockupCard) || !!t.gallery?.versions?.length;
function view(t) {
  if (!eligible(t)) return null;
  const cards = (t.cards || []).filter(isMockupCard).sort ( (a,b) => (a.at || '').localeCompare(b.at || '') );
  const versions = (t.gallery?.versions || []).map(({id,label,created_at,members}) => ({id,label,created_at,members}));
  const used = new Set(versions.flatMap(v => v.members));
  const byId = Object.fromEntries(cards.map(c => [c.id,c]));
  const agreed = new Map();
  for (const v of versions.filter(v => v.label === 'Agreed mockups')) for (const id of v.members) if (byId[id]) agreed.set(fileKey(byId[id]), id);
  const aliases = {}, earlier = [];
  for (const c of cards) if (!used.has(c.id)) { const alias = agreed.get(fileKey(c)); if (alias) aliases[c.id] = alias; else earlier.push(c.id); }
  const rich = (t.gallery?.versions || []).map(v => {
    const agreed = Object.values(t.gallery?.agreements || {}).some(a => a.version_id === v.id);
    const known = v.baseline === 'known' || v.baseline === 'initial';
    return {
      origin: v.origin || 'publication', display_label: agreed ? 'Agreed mockups' : v.origin === 'recovery' && v.provisional ? 'Recovered mockups' : v.origin === 'recovery' ? 'Agreed mockups' : null, agreed,
      baseline: v.origin === 'publication' || !v.origin ? (v.baseline || 'unavailable') : null, prev_version_id: v.prev_version_id || null,
      changed: known && v.delta ? [...v.delta.added] : [], reply_id: v.reply_id || null,
    };
  });
  const sources = {};
  for (const v of t.gallery?.versions || []) for (const id of v.members) if (!sources[id]) sources[id] = v.id;
  const titles = Object.fromEntries((t.cards || []).map(c => [c.id, c.title]));
  const replies = replyList(t).map(r => {
    const d = (t.gallery.versions.find(v => v.id === r.version_id) || {}).delta || {added:[], removed:[], reordered:false, order:[]};
    return {id:r.id, key:`reply:${r.id}`, version_id:r.version_id, accepted_at:r.accepted_at, seq:r.seq, kind:r.kind, caption:r.caption || DEFAULT_CAPTION, byline:'Designer', reply_to:r.reply_to || null, notes:{...r.notes}, added:[...d.added], removed:d.removed.map(id => ({id, title:titles[id] ?? null})), reordered:d.reordered, order:[...d.order]};
  });
  const agreements = t.gallery?.agreements || {};
  const approvals = (t.cards || []).filter(c => c.kind === 'question' && c.mockups).map(c => ({question_id:c.id, group_id:c.mockups.group_id, key:`approval:${c.mockups.group_id}`, version_id:c.mockups.version_id || null, members:c.mockups.members.map(m => ({...m})), state:c.retracted_at ? 'withdrawn' : c.replaced ? 'replaced' : c.answered ? 'settled' : 'pending', agreement:agreements[c.id] ? {version_id:agreements[c.id].version_id, at:agreements[c.id].at} : null}));
  versions.forEach((v, i) => Object.assign(v, rich[i]));
  return { anchor: cards[0]?.id || versions[0]?.members[0] || null, current: t.gallery?.current || null, versions, earlier: earlier.length ? {label: versions.length ? 'Earlier mockups' : null, members: earlier} : null, members: byId, aliases, warning: t.gallery?.warning || null, sources, replies, approvals };
}
const DEFAULT_CAPTION = 'Design update';
const replyList = t => [...(t.gallery?.replies || [])].sort((a, b) => a.accepted_at < b.accepted_at ? -1 : a.accepted_at > b.accepted_at ? 1 : a.seq - b.seq);
function selectionFor(v, cardId) {
  const id = v.aliases[cardId] || cardId;
  for (const version of [...v.versions].reverse()) { const index = version.members.indexOf(id); if (index !== -1) return {version: version.id, index}; }
  const index = v.earlier?.members.indexOf(id) ?? -1;
  return index < 0 ? null : {version: 'earlier', index};
}
function receipt(t, map, key) { const id = t.gallery?.[map]?.[key]; const v = t.gallery?.versions.find(x => x.id === id); return v ? {version_id:id, members:[...v.members], replay:true} : null; }
function replyFields(t, versionId) { const v = t.gallery?.versions.find(x => x.id === versionId), r = v?.reply_id && t.gallery.replies?.find(x => x.id === v.reply_id); return {reply_id:r ? r.id : null, reply_key:r ? `reply:${r.id}` : null}; }
function diff(prev, next) {
  if (!prev) return {added:[...next], removed:[], reordered:false, order:[...next]};
  const had = new Set(prev), has = new Set(next), keptPrev = prev.filter(id => has.has(id)), keptNext = next.filter(id => had.has(id));
  return {added:next.filter(id => !had.has(id)), removed:prev.filter(id => !has.has(id)), reordered:keptPrev.some((id, i) => id !== keptNext[i]), order:[...next]};
}
// A revised file replaces its old card, so a replacement is a revision; extra removals or a reorder make it mixed.
const replyKind = (d, initial) => initial ? 'initial' : d.added.length ? (d.reordered || d.removed.length > d.added.length ? 'mixed' : 'revision') : d.removed.length ? (d.reordered ? 'mixed' : 'removal') : d.reordered ? 'reorder' : null;
const line = (v, max) => typeof v === 'string' && !!v.trim() && v.length <= max && !/[\r\n\v\f\u0085\u2028\u2029]/.test(v);
function normalizeMeta(p, fail) {
  const meta = {};
  if (p.caption !== undefined) { if (!line(p.caption, 140)) fail('invalid caption'); meta.caption = p.caption; }
  if (p.reply_to !== undefined) { if (!line(p.reply_to, 200)) fail('invalid reply_to'); meta.reply_to = p.reply_to; }
  if (p.notes !== undefined) {
    if (!p.notes || typeof p.notes !== 'object' || Array.isArray(p.notes) || Object.keys(p.notes).length > 50 || !Object.entries(p.notes).every(([k, v]) => line(k, 200) && line(v, 200))) fail('invalid notes');
    meta.notes = Object.fromEntries(Object.entries(p.notes).sort(([a], [b]) => a < b ? -1 : 1));
  }
  return meta;
}
function create(t, entries, origin, key, now, meta = {}) {
  t.gallery ||= {versions:[], current:null, publications:{}, recoveries:{}, warning:null};
  const prev = origin === 'publication' ? t.gallery.versions.find(v => v.id === t.gallery.current) || null : null;
  const refs = {};
  const members = entries.map(entry => {
    const id = entry.card ? entry.card.id : crypto.randomUUID();
    if (!entry.card) {
      const c = { ...entry.newCard, id, session:null, at:now, created_at:now, answered:false, system:true };
      t.cards.push(c);
    }
    if (entry.ref) refs[entry.ref] = id;
    if (entry.rawRef) refs[entry.rawRef] = id;
    return id;
  });
  const v = {id:`gv-${crypto.randomUUID()}`, label:origin === 'recovery' ? 'Agreed mockups' : null, origin, ...(origin === 'recovery' ? {set_key:key} : {result_id:key}), members, created_at:now};
  if (origin === 'publication') {
    const baseline = prev ? 'known' : (rounds.number(t) === 1 ? t.gallery.versions.length : t.gallery.versions.some(v => v.members.some(id => rounds.currentCards(t).some(c => c.id === id)))) ? 'unavailable' : 'initial', d = diff(prev?.members ?? null, members), kind = replyKind(d, baseline === 'initial');
    Object.assign(v, {prev_version_id:prev?.id || null, baseline, delta:d, reply_id:null, publication_meta:{caption:meta.caption ?? null, reply_to:meta.reply_to ?? null, notes:meta.notes || {}}});
    if (kind) {
      const reply = {id:`gr-${crypto.randomUUID()}`, version_id:v.id, result_id:key, accepted_at:now, seq:(t.gallery.seq = (t.gallery.seq || 0) + 1), kind, caption:meta.caption ?? null, reply_to:meta.reply_to ?? null, notes:Object.fromEntries(Object.entries(meta.notes || {}).map(([k, text]) => [refs[k], text]))};
      (t.gallery.replies ||= []).push(reply); v.reply_id = reply.id;
    }
  }
  if (origin === 'recovery' && meta.provisional) v.provisional = true;
  t.gallery.versions.push(v);
  if (origin === 'publication' || !t.gallery.current) t.gallery.current = v.id;
  t.gallery[origin === 'publication' ? 'publications' : 'recoveries'][key] = v.id;
  t.gallery.warning = null;
  return {version_id:v.id, members:[...members], replay:false, ...(origin === 'publication' ? replyFields(t, v.id) : {})};
}
function publish(t, {result, checked, meta}, now) { return publicationReceipt(t, result.id) || create(t,checked,'publication',result.id,now,meta); }
function publicationReceipt(t, id) { const r = receipt(t, 'publications', id); return r && {...r, ...replyFields(t, r.version_id)}; }
function recover(t, {set, cards, provisional}, now) { const key = setKey(set); return receipt(t,'recoveries',key) || create(t,cards,'recovery',key,now,{provisional}); }
function setKey(set) { return crypto.createHash('sha256').update(JSON.stringify(set.map(x => [x.key,x.title,x.width,x.height]))).digest('hex'); }
function validEntry(e) { return e && typeof e === 'object' && !Array.isArray(e) && Object.keys(e).sort().join(',') === 'artifact,height,title,width' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(e.artifact || '') && !e.artifact.includes('..') && !e.artifact.endsWith('.') && typeof e.title === 'string' && !!e.title.trim() && !/[\r\n]/.test(e.title) && [e.width,e.height].every(n => Number.isInteger(n) && n >= 200 && n <= 2560); }
function recoveryEntries(t, set) {
  const fail = reason => { throw appError(422, reason); };
  if (!Array.isArray(set) || !set.length || set.length > 50) fail('invalid recovery set');
  return set.map(e => {
      const match = typeof e?.path === 'string' && e.path.match(/^docs\/plans\/([^/]+)\/(artifacts|graphs)\/([^/]+)\.html$/);
      if (!match || match[1] !== t.slug || Object.keys(e).sort().join(',') !== 'height,path,title,width' || !validEntry({artifact:match[3],title:e.title,width:e.width,height:e.height})) fail('invalid recovery entry');
      const k = `${match[1]}/${match[2]}/${match[3]}.html`, card = [...t.cards].reverse().find(c => fileKey(c) === k);
      return {key:k,title:e.title,width:e.width,height:e.height,...(card ? {card} : {newCard:{kind:match[2] === 'graphs' ? 'diagram' : 'artifact',plan:t.slug,[match[2] === 'graphs' ? 'graph' : 'artifact']:match[3],title:e.title,format:'mockup',width:e.width,height:e.height}})};
    });
}
function matchingVersion(t, entries) {
  const cards = new Map((t.cards || []).map(c => [c.id, c]));
  return [...(t.gallery?.versions || [])].reverse().find(v => v.members.length === entries.length && v.members.every((id, i) => {
    const card = cards.get(id), entry = entries[i];
    return fileKey(card) === entry.key && card.title === entry.title && card.width === entry.width && card.height === entry.height;
  }));
}
async function recoverAt(hub, t, set, {commit, makeCurrent}) {
  const entries = recoveryEntries(t, set);
  if (new Set(entries.map(e => e.key)).size !== entries.length) throw appError(422, 'duplicate mockup file');
  const key = setKey(entries);
  if (commit) {
    const check = await require('./remote-plan.js').call(hub, t, 'check-mockups', {slug:t.slug, commit, files:entries.map(e => e.key.slice(t.slug.length + 1))});
    if (!check?.ok) throw appError(400, 'mockup file check failed');
  }
  const saved = matchingVersion(t, entries) || t.gallery?.versions?.find(v => v.set_key === key);
  const replay = receipt(t, 'recoveries', key) || (saved && {version_id:saved.id, members:[...saved.members], replay:true});
  if (!commit && !replay) for (const entry of entries.filter(e => e.newCard)) {
    const check = await require('./remote-plan.js').call(hub, t, 'check-mockups', {slug:t.slug, commit, files:[entry.key.slice(t.slug.length + 1)]});
    if (!check?.ok) throw appError(400, 'mockup file check failed');
  }
  const current = t.gallery?.current || null;
  if (replay) t.gallery.recoveries[key] = replay.version_id;
  const result = replay || recover(t, {set:entries, cards:entries}, new Date().toISOString());
  t.gallery.current = makeCurrent ? result.version_id : current;
  t.gallery.warning = null;
  return result;
}
async function userMessages(hub, t) {
  const history = require('./history.js'), rows = new Map();
  let before;
  for (let page = 0; page < 200; page++) {
    const result = await history.threadHistory(hub, t, {before, limit:200});
    for (const item of result.items) if (item.who === 'user') rows.set(item.id, item.at);
    if (!result.next_before) break;
    before = result.next_before;
  }
  return rows;
}
async function userIds(hub, t) { return new Set((await userMessages(hub, t)).keys()); }
const META_KEYS = ['caption', 'reply_to', 'notes'];
async function accept(hub, t, payload, ctx = {}) {
  const fail = reason => { throw appError(422,reason); };
  const session = (t.sessions || []).find(s => s.name === payload.session);
  if (!session || session.role !== 'lead' || !session.live || t.sessions.findLast(s => s.role === 'lead' && s.live) !== session) throw appError(403,'live lead required');
  if (!t.slug) fail('thread has no plan slug');
  let entries, key, result, meta = {};
  if (payload.op !== 'publish' && META_KEYS.some(k => payload[k] !== undefined)) fail('caption, reply_to and notes belong to publication only');
  if (payload.op === 'agree' || payload.op === 'restore-agreed' || payload.op === 'restore-baseline') return require('./gallery-approval.js').transition(hub, t, payload, ctx, userMessages);
  if (payload.op === 'publish') {
    meta = normalizeMeta(payload, fail);
    result = rounds.currentCards(t).find(c => c.id === payload.result_id && c.kind === 'result');
    const author = rounds.currentSessions(t).find(s => s.name === result?.session), starter = t.sessions.find(s => s.name === author?.started_by);
    if (!result || result.task !== 'mockups' || result.outcome !== 'done' || author?.role !== 'designer' || starter?.role !== 'lead' || !Array.isArray(result.manifest) || !result.manifest.length || result.manifest.length > 50) fail('invalid mockup result');
    const replay = publicationReceipt(t,result.id);
    if (replay) {
      const stored = t.gallery.versions.find(v => v.id === replay.version_id)?.publication_meta;
      if (stored && Object.entries(meta).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(stored[k]))) throw appError(409, 'publication metadata conflicts with the saved publication');
      return replay;
    }
    if (meta.reply_to !== undefined && !(ctx.userIds || await userIds(hub, t)).has(meta.reply_to)) fail('reply_to names no user message in this thread');
    entries = result.manifest.map(e => {
      if (e && Object.keys(e).length === 1 && typeof e.card === 'string') { const card = t.cards.find(c => c.id === e.card && isMockupCard(c)); if (!card) fail('invalid mockup card'); return {key:fileKey(card), card, ref:card.id}; }
      if (!validEntry(e)) fail('invalid manifest entry');
      const artifact = e.artifact.replace(/\.html$/i, '');
      if (!artifact || !validEntry({ ...e, artifact })) fail('invalid manifest entry');
      const k = `${t.slug}/artifacts/${artifact}.html`;
      const publishedIds = new Set((t.gallery?.versions || []).flatMap(v => v.members));
      const existing = t.cards.find(c => publishedIds.has(c.id) && fileKey(c) === k);
      if (existing && (existing.title !== e.title || existing.width !== e.width || existing.height !== e.height)) fail('published file metadata conflicts');
      return {key:k, ref:artifact, rawRef:e.artifact, ...(existing ? {card:existing} : {newCard:{kind:'artifact',plan:t.slug,artifact,title:e.title,format:'mockup',width:e.width,height:e.height}})};
    });
  } else if (payload.op === 'recover') {
    entries = recoveryEntries(t, payload.set);
    key = setKey(entries); const replay = receipt(t,'recoveries',key); if (replay) return replay;
  } else fail('invalid gallery operation');
  if (new Set(entries.map(e => e.key)).size !== entries.length) fail('duplicate mockup file');
  if (result && meta.notes) {
    const prev = t.gallery?.versions.find(v => v.id === t.gallery.current)?.members, had = new Set(prev || []);
    const changed = new Set(entries.filter(e => !e.card || !had.has(e.card.id)).flatMap(e => [e.ref, e.rawRef].filter(Boolean)));
    for (const ref of Object.keys(meta.notes)) if (!changed.has(ref)) fail('a note names a screen that is not a changed preview');
  }
  const primary = require('./multi-repo.js').primaryRepo(t);
  for (const entry of entries.filter(e => e.newCard)) {
    let check;
    try {
      check = await hub.client.call(t.machine, '/v1/plan-files', 'POST', {thread_id:t.id, ...branchField(t), project:primary.path, worktree:primary.worktree, slug:t.slug, action:'check-mockups', files:[entry.key.slice(t.slug.length + 1)]});
    } catch (error) {
      if (error.status === 400 || error.status === 404) fail(`mockup file check failed: ${error.message}`);
      throw appError(503, 'could not confirm mockup file check');
    }
    if (!check?.ok) fail('mockup file check failed');
  }
  const now = new Date().toISOString();
  return result ? publish(t,{result,checked:entries,meta},now) : recover(t,{set:entries,cards:entries,provisional:true},now);
}
function addMembers(thread, payload) {
  thread.cards ||= [];
  for (const member of payload.members) if (!thread.cards.some(c => c.id === member.id)) thread.cards.push({ ...member, session:null, created_at:member.at, answered:false, system:true });
}
function install(thread, payload) {
  addMembers(thread, payload);
  thread.gallery = { versions:structuredClone(payload.versions), current:payload.current, publications:{}, recoveries:{}, warning:null };
}
function mergeIncoming(thread, payload) {
  for (const member of payload.members) {
    const existing = (thread.cards || []).find(c => c.id === member.id);
    if (existing && ['kind','plan','artifact','graph','title','width','height'].some(k => existing[k] !== member[k])) throw appError(409, 'handoff gallery conflicts with this thread');
  }
  for (const version of payload.versions) {
    const existing = thread.gallery?.versions?.find(v => v.id === version.id);
    if (existing && JSON.stringify(existing.members) !== JSON.stringify(version.members)) throw appError(409, 'handoff gallery conflicts with this thread');
  }
  addMembers(thread, payload);
  const gallery = thread.gallery ||= {versions:[], current:null, publications:{}, recoveries:{}, warning:null};
  const ids = new Set(payload.versions.map(v => v.id));
  // A version this thread already holds keeps its local-only fields (result link, receipt-bound publication metadata).
  const local = new Map(gallery.versions.map(v => [v.id, v]));
  const merged = payload.versions.map(v => {
    const out = structuredClone(v), have = local.get(v.id);
    if (have) for (const k of Object.keys(have)) if (!Object.hasOwn(out, k)) out[k] = have[k];
    return out;
  });
  // Chronological over the union (stable: local-only first on a tie), so a screen's introducing version stays its source.
  gallery.versions = [...gallery.versions.filter(v => !ids.has(v.id)), ...merged].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  if (payload.current !== null) { gallery.current = payload.current; gallery.warning = null; }
}
module.exports = {replyList,userIds,userMessages,diff,isMockupCard,fileKey,eligible,view,selectionFor,publish,recover,recoverAt,accept,install,mergeIncoming};
