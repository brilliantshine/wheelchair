'use strict';
const workRounds = require('./rounds.js');

// Adapters: authenticate(request) returns the canonical machine identity; resolve(machine,
// payload) returns trusted {machine, thread_id, local_run_id, checkpoint_id, result_id,
// sharing_session, byline, bindings}. It may do remote reads. verifyAuthority(thread,
// authority, payload) and verifyBinding(thread, authority, entry, binding) are synchronous,
// trusted checks against current hub state; the latter returns a prepared mockup or null.
const crypto = require('node:crypto');
const { containsCredential } = require('../pages/credential-guard.js');
const { frozen } = require('./handoff.js');

function fail(status, message) { const e = new Error(message); e.status = status; throw e; }
function obj(x) { return x && typeof x === 'object' && !Array.isArray(x); }
function keys(x, allowed) { return obj(x) && Object.keys(x).every(k => allowed.includes(k)); }
function text(x, max = 200) { return typeof x === 'string' && x.trim() === x && x.length > 0 && x.length <= max && !/[\x00-\x1f\x7f]/.test(x) && !containsCredential(x); }
function id(x) { return text(x, 200); }
function dimension(x) { return Number.isSafeInteger(x) && x > 0 && x <= 100000; }
function size(x) { return (x.width === undefined || dimension(x.width)) && (x.height === undefined || dimension(x.height)); }
function canonical(x) { if (Array.isArray(x)) return '[' + x.map(canonical).join(',') + ']'; if (obj(x)) return '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canonical(x[k])).join(',') + '}'; return JSON.stringify(x); }
function digest(x) { return crypto.createHash('sha256').update(canonical(x)).digest('hex'); }
function sharedTime(value) {
  if (!(Number.isSafeInteger(value) && value >= 0) && !text(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function validPayload(p) {
  if (!keys(p, ['version','thread_id','local_run_id','sharing_session','checkpoint_id','result_id','shared_at','sequence','order','entries','summary']) || p.version !== 1 || !['thread_id','local_run_id','sharing_session','checkpoint_id','result_id'].every(k => id(p[k])) || !sharedTime(p.shared_at) || !Number.isSafeInteger(p.sequence) || p.sequence < 0 || !Number.isSafeInteger(p.order) || p.order < 0 || !Array.isArray(p.entries) || p.entries.length > 100 || (p.summary !== undefined && !text(p.summary, 2000))) return false;
  const seen = new Set();
  for (const e of p.entries) {
    if (!keys(e, ['id','screen','device','state','screenshot','mockup','observations','note']) || !id(e.id) || seen.has(e.id) || !text(e.screen, 256) || ['device','state','note'].some(k => e[k] !== undefined && !text(e[k], k === 'note' ? 2000 : 256))) return false;
    seen.add(e.id);
    const s = e.screenshot;
    if (!keys(s, ['file','width','height','unavailable']) || !size(s) || !((typeof s.file === 'string' && /^0-wc-comparison-[A-Za-z0-9_-]+\.(?:png|jpe?g|gif|webp)$/i.test(s.file) && s.unavailable === undefined) || (text(s.unavailable) && Object.keys(s).length === 1))) return false;
    if (e.observations !== undefined && (!Array.isArray(e.observations) || e.observations.length > 100 || !e.observations.every(o => keys(o, ['type','id']) && (o.type === 'gap' ? id(o.id) : (o.type === 'difference' || o.type === 'match') && o.id === undefined)))) return false;
    // Pair syntax is deliberately handled by the media adapter: a bad optional pair
    // cannot discard independently valid Built evidence.
  }
  return true;
}
function status(observations) {
  const gaps = new Set((observations || []).filter(o => o.type === 'gap').map(o => o.id));
  if (gaps.size) return {status:'gaps', gap_count:gaps.size};
  if ((observations || []).some(o => o.type === 'difference')) return {status:'difference'};
  if ((observations || []).some(o => o.type === 'match')) return {status:'matches'};
  return {status:'unreported'};
}
function replay(thread, machine, p, hash) {
  const r = (thread.comparison_receipts || []).find(r => r.local_run_id === p.local_run_id && r.result_id === p.result_id);
  if (!r) return null;
  if (r.machine !== machine || r.checkpoint_id !== p.checkpoint_id || r.digest !== hash) fail(409, 'comparison replay conflicts');
  return {ok:true, receipt:structuredClone(r.receipt)};
}
function assertOpen(hub, thread, machine, runId) {
  if (thread.machine !== machine) fail(403, 'wrong machine');
  if (thread.archived || frozen(hub, thread) || thread.local_run_id !== runId) fail(409, 'comparison admission is closed');
}
async function publish(hub, request, p, adapters) {
  if (!validPayload(p)) fail(400, 'invalid comparison payload');
  const machine = await adapters.authenticate(request);
  if (!id(machine)) fail(403, 'machine authentication required');
  const hash = digest(p);
  // The first lock avoids remote reads on exact replay, including after closure.
  const existing = await hub.withThread(p.thread_id, async () => {
    const t = await hub.thread(p.thread_id);
    if (!t) fail(404, 'thread not found');
    const receipt = replay(t, machine, p, hash);
    if (!receipt) assertOpen(hub, t, machine, p.local_run_id);
    return receipt;
  });
  if (existing) return existing;
  const authority = await adapters.resolve(machine, structuredClone(p));
  return hub.withThread(p.thread_id, async () => {
    const t = await hub.thread(p.thread_id);
    if (!t) fail(404, 'thread not found');
    const prior = replay(t, machine, p, hash);
    if (prior) return prior;
    assertOpen(hub, t, machine, p.local_run_id);
    if (!obj(authority) || ['thread_id','local_run_id','checkpoint_id','result_id','sharing_session'].some(k => authority[k] !== p[k]) || authority.machine !== machine || !text(authority.byline) || adapters.verifyAuthority(t, authority, p) !== true) fail(403, 'comparison authority conflict');
    const sharer = workRounds.currentSessions(t).find(s => s.name === authority.sharing_session);
    if (!sharer || sharer.role !== 'sub-lead' || sharer.purpose === 'planning' || sharer.local_run_id !== p.local_run_id) fail(403, 'invalid sharing session');
    const groupId = p.entries.length ? crypto.randomUUID() : null;
    const group = {id:groupId, local_run_id:p.local_run_id, shared_at:sharedTime(p.shared_at), seq:p.sequence, order:p.order, byline:authority.byline, ...(p.summary ? {summary:p.summary} : {}), entries:[]};
    const cards = [], outcomes = [];
    for (const e of p.entries) {
      const cardId = e.screenshot.file ? crypto.randomUUID() : null;
      const built = cardId ? {card:cardId, availability:'available', ...(e.screenshot.width ? {width:e.screenshot.width} : {}), ...(e.screenshot.height ? {height:e.screenshot.height} : {})} : {availability:'unavailable', reason:'Screenshot unavailable'};
      const entry = {id:e.id, name:e.screen, ...(e.device ? {device:e.device} : {}), ...(e.state ? {state:e.state} : {}), ...(e.note ? {note:e.note} : {}), built};
      if (e.mockup !== undefined) {
        const prepared = adapters.verifyBinding(t, authority, e, authority.bindings?.[e.id]);
        if (prepared && typeof prepared.then === 'function') fail(500, 'binding check must be synchronous');
        // Adapter returns only a trusted, sanitized binding; null means permanent refusal.
        entry.mockup = prepared ? structuredClone(prepared) : {availability:'unavailable', reason:'Mockup unavailable'};
        Object.assign(entry, status(e.observations));
      }
      if (cardId) cards.push({id:cardId, kind:'image', session:authority.sharing_session, file:e.screenshot.file, title:e.screen, at:group.shared_at, created_at:group.shared_at, answered:false, system:false, _comparison_group:groupId, ...(e.screenshot.width ? {width:e.screenshot.width} : {}), ...(e.screenshot.height ? {height:e.screenshot.height} : {})});
      group.entries.push(entry);
      outcomes.push({id:e.id, screenshot_card_id:cardId, built_status:built.availability, mockup_status:entry.mockup?.availability || 'unpaired'});
    }
    const receipt = {id:crypto.randomUUID(), group_id:groupId, entries:outcomes};
    const saved = {machine, local_run_id:p.local_run_id, checkpoint_id:p.checkpoint_id, result_id:p.result_id, digest:hash, receipt};
    // Mutate a private copy so a failed save cannot leave the in-memory record half written.
    const next = structuredClone(t);
    if (authority.roundId) next.comparison_rounds.find(round => round.id === authority.roundId).sealed = true;
    next.cards ||= []; next.cards.push(...cards);
    next.comparison_groups ||= []; if (groupId) next.comparison_groups.push(group);
    next.comparison_receipts ||= []; next.comparison_receipts.push(saved);
    await hub.save(next);
    return {ok:true, receipt:structuredClone(receipt)};
  });
}
module.exports = { publish };
