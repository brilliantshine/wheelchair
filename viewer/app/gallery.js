'use strict';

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
  return { anchor: cards[0]?.id || versions[0]?.members[0] || null, current: t.gallery?.current || null, versions, earlier: earlier.length ? {label: versions.length ? 'Earlier mockups' : null, members: earlier} : null, members: byId, aliases, warning: t.gallery?.warning || null };
}
function selectionFor(v, cardId) {
  const id = v.aliases[cardId] || cardId;
  for (const version of [...v.versions].reverse()) { const index = version.members.indexOf(id); if (index !== -1) return {version: version.id, index}; }
  const index = v.earlier?.members.indexOf(id) ?? -1;
  return index < 0 ? null : {version: 'earlier', index};
}
function receipt(t, map, key) { const id = t.gallery?.[map]?.[key]; const v = t.gallery?.versions.find(x => x.id === id); return v ? {version_id:id, members:[...v.members], replay:true} : null; }
function create(t, entries, origin, key, now) {
  t.gallery ||= {versions:[], current:null, publications:{}, recoveries:{}, warning:null};
  const members = entries.map(entry => {
    if (entry.card) return entry.card.id;
    const c = { ...entry.newCard, id: crypto.randomUUID(), session:null, at:now, created_at:now, answered:false, system:true };
    t.cards.push(c); return c.id;
  });
  const v = {id:`gv-${crypto.randomUUID()}`, label:origin === 'recovery' ? 'Agreed mockups' : null, origin, ...(origin === 'recovery' ? {set_key:key} : {result_id:key}), members, created_at:now};
  t.gallery.versions.push(v);
  if (origin === 'publication' || !t.gallery.current) t.gallery.current = v.id;
  t.gallery[origin === 'publication' ? 'publications' : 'recoveries'][key] = v.id;
  t.gallery.warning = null;
  return {version_id:v.id, members:[...members], replay:false};
}
function publish(t, {result, checked}, now) { return receipt(t,'publications',result.id) || create(t,checked,'publication',result.id,now); }
function recover(t, {set, cards}, now) { const key = setKey(set); return receipt(t,'recoveries',key) || create(t,cards,'recovery',key,now); }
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
async function accept(hub, t, payload) {
  const fail = reason => { throw appError(422,reason); };
  const session = (t.sessions || []).find(s => s.name === payload.session);
  if (!session || session.role !== 'lead' || !session.live || t.sessions.findLast(s => s.role === 'lead' && s.live) !== session) throw appError(403,'live lead required');
  if (!t.slug) fail('thread has no plan slug');
  let entries, key, result;
  if (payload.op === 'publish') {
    result = t.cards.find(c => c.id === payload.result_id && c.kind === 'result');
    const author = t.sessions.find(s => s.name === result?.session), starter = t.sessions.find(s => s.name === author?.started_by);
    if (!result || result.task !== 'mockups' || result.outcome !== 'done' || author?.role !== 'designer' || starter?.role !== 'lead' || !Array.isArray(result.manifest) || !result.manifest.length || result.manifest.length > 50) fail('invalid mockup result');
    const replay = receipt(t,'publications',result.id); if (replay) return replay;
    entries = result.manifest.map(e => {
      if (e && Object.keys(e).length === 1 && typeof e.card === 'string') { const card = t.cards.find(c => c.id === e.card && isMockupCard(c)); if (!card) fail('invalid mockup card'); return {key:fileKey(card), card}; }
      if (!validEntry(e)) fail('invalid manifest entry');
      const k = `${t.slug}/artifacts/${e.artifact}.html`;
      const publishedIds = new Set((t.gallery?.versions || []).flatMap(v => v.members));
      const existing = t.cards.find(c => publishedIds.has(c.id) && fileKey(c) === k);
      if (existing && (existing.title !== e.title || existing.width !== e.width || existing.height !== e.height)) fail('published file metadata conflicts');
      return {key:k, ...(existing ? {card:existing} : {newCard:{kind:'artifact',plan:t.slug,artifact:e.artifact,title:e.title,format:'mockup',width:e.width,height:e.height}})};
    });
  } else if (payload.op === 'recover') {
    entries = recoveryEntries(t, payload.set);
    key = setKey(entries); const replay = receipt(t,'recoveries',key); if (replay) return replay;
  } else fail('invalid gallery operation');
  if (new Set(entries.map(e => e.key)).size !== entries.length) fail('duplicate mockup file');
  const primary = require('./multi-repo.js').primaryRepo(t);
  for (const entry of entries.filter(e => e.newCard)) {
    let check;
    try {
      check = await hub.client.call(t.machine, '/v1/plan-files', 'POST', {thread_id:t.id, project:primary.path, worktree:primary.worktree, slug:t.slug, action:'check-mockups', files:[entry.key.slice(t.slug.length + 1)]});
    } catch (error) {
      if (error.status === 400 || error.status === 404) fail(`mockup file check failed: ${error.message}`);
      throw appError(503, 'could not confirm mockup file check');
    }
    if (!check?.ok) fail('mockup file check failed');
  }
  const now = new Date().toISOString();
  return result ? publish(t,{result,checked:entries},now) : recover(t,{set:entries,cards:entries},now);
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
  gallery.versions = [...gallery.versions.filter(v => !ids.has(v.id)), ...structuredClone(payload.versions)];
  if (payload.current !== null) { gallery.current = payload.current; gallery.warning = null; }
}
module.exports = {isMockupCard,fileKey,eligible,view,selectionFor,publish,recover,recoverAt,accept,install,mergeIncoming};
