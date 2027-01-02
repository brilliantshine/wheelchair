'use strict';

// The handoff is data, not a live card or session record.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const { matches } = require('../../machine/lib/thread-branch.js');
const { savedBranch, branchField } = require('./branch-name.js');
const LIMIT = 10 * 1024 * 1024;
const LINEAR_BINDING = ['workspace_id', 'issue_id', 'assignee_id'];
const LINEAR_FIELDS = [...LINEAR_BINDING, 'export_id'];
const transferId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const linearFields = (value, fields) => keys(value, fields) && fields.every(key => transferId(value[key]));
const KINDS = new Set(['message', 'press', 'offer', 'idea', 'question', 'reach', 'approval', 'progress', 'needs', 'done', 'check', 'artifact', 'diagram', 'image', 'stub', 'sudo', 'command', 'private_secret', 'title', 'resolve', 'retract', 'result', 'merged']);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, required, optional = []) => object(value)
  && required.every((key) => Object.hasOwn(value, key))
  && Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
const iso = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value) && Number.isFinite(Date.parse(value));

function validateHandoffFile(bytesOrString) {
  const bytes = Buffer.isBuffer(bytesOrString) ? bytesOrString : Buffer.from(typeof bytesOrString === 'string' ? bytesOrString : '');
  if (bytes.length > LIMIT) return { ok: false, what: 'file is over 10 MB' };
  let file;
  try { file = JSON.parse(bytes.toString('utf8')); } catch { return { ok: false, what: 'invalid JSON' }; }
  const fail = (what) => ({ ok: false, what });
  if (file?.version === 7 && !Object.hasOwn(file, 'linear')) return fail('unknown format or version');
  if (!keys(file, ['format', 'version', 'exported_at', 'thread', 'repository', 'branch', 'head', 'stage', 'history', ...(file?.version === 7 ? ['linear'] : [])], ['pr_url', ...(file?.version >= 3 ? ['lessons'] : []), ...(file?.version >= 4 ? ['package', 'package_of', 'gallery'] : [])])) return fail('invalid fields');
  if (file.format !== 'wheelchair-handoff' || ![1, 2, 3, 4, 5, 6, 7].includes(file.version)) return fail('unknown format or version');
  if (file.version === 7 && !linearFields(file.linear, LINEAR_FIELDS)) return fail('invalid Linear binding');
  if (Object.hasOwn(file, 'lessons') && !Array.isArray(file.lessons)) return fail('invalid lessons');
  if (!iso(file.exported_at)) return fail('invalid export time');
  if (!keys(file.thread, ['id', 'title', 'slug'], ['verification', ...(file.version >= 6 ? ['base_branch'] : [])]) || typeof file.thread.id !== 'string' || !/^[0-9a-f]{12}$/.test(file.thread.id)
    || (file.thread.verification != null && !['full', 'quick', 'skip'].includes(file.thread.verification))
    || typeof file.thread.title !== 'string' || file.thread.title.length > 120 || !(file.version >= 4 && file.stage === 'package' && file.thread.slug === null) && (typeof file.thread.slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(file.thread.slug))) return fail('invalid thread');
  if ((file.version === 6 || Object.hasOwn(file.thread, 'base_branch')) && require('../../machine/lib/branches.js').nameProblem(file.thread.base_branch)) return fail('invalid base branch');
  if (typeof file.repository !== 'string' || !/^github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(file.repository)) return fail('invalid repository');
  if (!matches(file.branch, file.thread.id)) return fail('invalid branch');
  if (typeof file.head !== 'string' || !/^[0-9a-f]{40}$/.test(file.head)) return fail('invalid head');
  if (!['idea-confirmed', 'approved', 'done', ...(file.version >= 4 ? ['package'] : [])].includes(file.stage)) return fail('invalid stage');
  if (file.stage === 'done' ? typeof file.pr_url !== 'string' || !file.pr_url : Object.hasOwn(file, 'pr_url')) return fail('invalid pull request');
  const str = value => typeof value === 'string';
  const nullableTime = value => value === null || iso(value);
  if (Object.hasOwn(file, 'package')) {
    const p = file.package;
    if (!keys(p, ['created_at', 'rev', 'confirmed_rev', 'items', 'finished_at'], ['stopped_at', 'repository']) || !iso(p.created_at)
      || !Number.isInteger(p.rev) || p.rev < 0 || !(p.confirmed_rev === null || Number.isInteger(p.confirmed_rev) && p.confirmed_rev >= 0)
      || !nullableTime(p.finished_at) || (Object.hasOwn(p, 'stopped_at') && !nullableTime(p.stopped_at))
      || (Object.hasOwn(p, 'repository') && !(p.repository === null || str(p.repository) && /^github\.com\/[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(p.repository)))
      || !Array.isArray(p.items) || !p.items.every(i => keys(i, ['id', 'title', 'scope', 'needs', 'thread'], ['merged_url', 'archived'])
        && str(i.id) && !!i.id && str(i.title) && str(i.scope) && Array.isArray(i.needs) && i.needs.every(str)
        && (i.thread === null || str(i.thread) && /^[0-9a-f]{12}$/.test(i.thread))
        && (!Object.hasOwn(i, 'merged_url') || str(i.merged_url) && !!i.merged_url)
        && (!Object.hasOwn(i, 'archived') || i.archived === true))) return fail('invalid package');
  }
  if (Object.hasOwn(file, 'package_of')) {
    const link = file.package_of;
    if (!keys(link, ['id', 'title', 'item', 'item_title', 'scope']) || !str(link.id) || !/^[0-9a-f]{12}$/.test(link.id) || !str(link.item) || !link.item || !str(link.title) || !str(link.item_title) || !str(link.scope)) return fail('invalid package link');
  }
  if (file.version === 5 && !Object.hasOwn(file, 'gallery')) return fail('invalid fields');
  if (Object.hasOwn(file, 'gallery')) {
    const g = file.gallery, ids = new Set(), versions = new Set();
    const validSlug = require('./documents.js').validSlug;
    if (!keys(g, ['members', 'versions', 'current', ...(file.version >= 5 ? ['groups'] : [])]) || !Array.isArray(g.members) || g.members.length > 500 || !Array.isArray(g.versions) || g.versions.length > 200) return fail('invalid gallery');
    for (const m of g.members) {
      const name = m?.kind === 'artifact' ? m.artifact : m?.graph;
      if (!keys(m, ['id', 'kind', 'plan', m?.kind === 'artifact' ? 'artifact' : 'graph', 'title', 'format', 'width', 'height', 'at']) || typeof m.id !== 'string' || !m.id.length || m.id.length > 100 || ids.has(m.id) || !['artifact', 'diagram'].includes(m.kind) || m.format !== 'mockup' || !validSlug(m.plan) || typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..') || typeof m.title !== 'string' || !m.title.trim() || /[\r\n]/.test(m.title) || ![m.width, m.height].every(n => Number.isInteger(n) && n >= 200 && n <= 2560) || !iso(m.at)) return fail('invalid gallery member');
      ids.add(m.id);
    }
    for (const v of g.versions) {
      if (!keys(v, ['id', 'label', 'origin', 'created_at', 'members'], file.version >= 5 ? ['prev_version_id', 'baseline', 'delta', 'reply_id', 'question_id', 'provisional'] : []) || typeof v.id !== 'string' || !v.id.length || versions.has(v.id) || ![null, 'Agreed mockups'].includes(v.label) || !['publication', 'recovery', ...(file.version >= 5 ? ['agreement'] : [])].includes(v.origin) || !iso(v.created_at) || !Array.isArray(v.members) || !v.members.length || v.members.length > 50 || new Set(v.members).size !== v.members.length || !v.members.every(id => ids.has(id))) return fail('invalid gallery version');
      versions.add(v.id);
    }
    if (g.current !== null && !versions.has(g.current)) return fail('invalid gallery current');
    if (file.version >= 5) {
      const bad = require('./handoff-groups.js').validate(g.groups, { members: ids, versions: new Map(g.versions.map(v => [v.id, v])) });
      if (bad) return fail(bad);
    }
  }
  if (!Array.isArray(file.history) || file.history.length > 2000 || !file.history.every((entry) => keys(entry, ['at', 'who', 'kind', 'text'], file.version >= 5 ? ['id'] : [])
    && iso(entry.at) && (file.version === 1 ? ['collin', 'lead', 'app'] : ['user', 'lead', 'app']).includes(entry.who) && KINDS.has(entry.kind)
    && typeof entry.text === 'string' && entry.text.length <= 20000)) return fail('invalid history');
  if (file.version >= 5) {
    const seenIds = new Set();
    for (const entry of file.history) if (Object.hasOwn(entry, 'id')) { if (typeof entry.id !== 'string' || !entry.id || entry.id.length > 200 || entry.who !== 'user' || seenIds.has(entry.id)) return fail('invalid history'); seenIds.add(entry.id); }
    const targets = new Set((file.gallery?.groups?.replies || []).map(r => r.reply_to).filter(Boolean));
    if (seenIds.size !== targets.size || [...targets].some(id => !seenIds.has(id))) return fail('invalid history');
  }
  if (file.version === 1) for (const entry of file.history) if (entry.who === 'collin') entry.who = 'user';
  return { ok: true, file };
}

function historyText(card) {
  const answer = card.retracted_at ? 'withdrawn' : card.answered_value || card.resolved_note || card.answered_action || (card.answered ? 'answered' : '');
  const lines = (...items) => items.flat(Infinity).filter((item) => typeof item === 'string' && item.length).join('\n');
  switch (card.kind) {
    case 'reach': return lines(`Talk to ${card.target_title} (${String(card.target_project || '').split('/').filter(Boolean).at(-1) || ''})`, card.why, card.allow_failed ? `allow failed: ${card.allow_failed}` : (answer || 'withdrawn'));
    case 'question': return lines(card.question, (card.options || []).map((option) => option.label), answer || 'withdrawn');
    case 'idea': return lines((card.bullets || []).map((bullet) => bullet.text));
    case 'approval': return lines((card.objections || []).map((item) => lines(item.finding, item.reason)), answer);
    case 'round': return `Round ${card.n}${card.title ? `: ${card.title}` : ''}`;
    case 'done': return lines(card.title, card.can_do || [], card.left_as_is || [], card.pr_url);
    case 'check': return lines(card.update, (card.steps || []).map((step, i) => lines(`${i + 1}. [${step.where}] ${step.do} — see: ${step.see}`, step.command, step.agent === 'not-tried' ? `(not tried: ${step.note})` : step.agent === 'broken' ? `(didn't work: ${step.note})` : '')));
    case 'needs': return lines(card.title, card.body, card.items || []);
    case 'offer': return lines(card.summary, answer);
    case 'stub': case 'artifact': case 'diagram': case 'image': return card.title || '';
    case 'command':
    case 'sudo': return lines(card.command, card.state, card.exit_code === undefined ? '' : `exit ${card.exit_code}`, card.reason);
    case 'private_secret': {
      const d = card.data && typeof card.data === 'object' ? card.data : card;
      return lines(d.tool_label || d.tool_id, d.why, d.state || card.state, d.reason);
    }
    default: return null;
  }
}

function handoffFileName(title) {
  const stem = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  return `${stem || 'thread'}.wheelchair.json`;
}

function buildHandoffFile(thread, { head, stage, repository, pr_url, lessons = {}, threadsById = new Map(), publicUsers = new Map(), exported_at, linear }) {
  const since = thread.imported?.at;
  const newer = (at) => !since || at > since;
  const history = (thread.imported?.history || []).map((entry) => ({ ...entry }));
  const { isLinearCommentEntry } = require('./linear-comment-delivery.js');
  for (const sent of thread.sent || []) {
    if (isLinearCommentEntry(sent)) continue;
    if (!sent.private_secret_notice && ['user', 'card'].includes(sent.source) && newer(sent.at)) history.push({ at: sent.at, who: 'user', kind: sent.source === 'card' ? 'press' : 'message', text: require('./follow-through-publication.js').publicText(sent.text, thread), ...(sent.source === 'user' && (sent.queue_id || sent.submit_id) ? { id: sent.queue_id || sent.submit_id } : {}) });
  }
  for (const card of thread.cards || []) {
    const at = card.created_at || card.at;
    if (card.replaced || !newer(at)) continue;
    const text = historyText(card);
    // An older app refuses a kind it does not know, so a round's divider travels as a message from the app.
    if (text !== null) history.push({ at, who: card.system ? 'app' : 'lead', kind: card.kind === 'round' ? 'message' : card.kind, text });
  }
  history.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const { redactTokens } = require('./follow-through-publication.js');
  for (const entry of history) entry.text = redactTokens(entry.text);
  for (const entry of history) if (typeof entry.text === 'string' && entry.text.length > 20000) entry.text = `${entry.text.slice(0, 19990)}… (cut)`;
  const carried = Object.entries(lessons).flatMap(([role, items]) => items.filter((item) => item.thread === thread.id && (!item.project || item.project === thread.project)).map((item) => ({ role, text: item.text, ...(item.provider !== undefined ? { provider: item.provider } : {}), ...(item.project ? { project: true } : {}), saved_by: item.saved_by, saved_at: item.saved_at, ...(item.kept_at !== undefined ? { kept_at: item.kept_at } : {}) })));
  const file = { format: 'wheelchair-handoff', version: 4, exported_at: exported_at ?? new Date().toISOString(), thread: { id: thread.id, title: thread.title || '', slug: thread.slug || null, ...(thread.verification != null ? { verification: thread.verification } : {}) }, repository, branch: savedBranch(thread), head, stage, ...(stage === 'done' ? { pr_url } : {}), history, lessons: carried };
  const gallery = require('./gallery.js');
  let groups = null;
  if (gallery.view(thread)) {
    const versions = thread.gallery?.versions || [], referenced = new Set(versions.flatMap(v => v.members));
    const extras = v => { const { origin, ...rest } = require('./handoff-groups.js').versionFields(v); return rest; };
    groups = require('./handoff-groups.js').collect(thread);
    for (const id of require('./handoff-groups.js').memberIds(groups)) referenced.add(id);
    if (groups) {
      // A reply target the sent receipts did not carry comes from the public thread history, by its exact id.
      const have = new Set(history.map(e => e.id).filter(Boolean));
      for (const reply of groups.replies) {
        const found = reply.reply_to !== null && !have.has(reply.reply_to) ? publicUsers.get(reply.reply_to) : null;
        if (!found) continue;
        have.add(reply.reply_to);
        history.push({ at: found.at, who: 'user', kind: 'message', id: reply.reply_to, text: redactTokens(require('./follow-through-publication.js').publicText(found.text, thread)).slice(0, 20000) });
      }
      history.sort((x, y) => String(x.at).localeCompare(String(y.at)));
    }
    file.gallery = {
      members: (thread.cards || []).filter(c => referenced.has(c.id) || gallery.isMockupCard(c)).map(c => ({ id:c.id, kind:c.kind, plan:c.plan, [c.kind === 'artifact' ? 'artifact' : 'graph']:c.kind === 'artifact' ? c.artifact : c.graph, title:c.title, format:'mockup', width:c.width, height:c.height, at:c.at })),
      versions: versions.map(v => ({id:v.id,label:v.label,origin:v.origin,created_at:v.created_at,members:[...v.members],...extras(v)})), current: thread.gallery?.current || null,
    };
  }
  if (file.gallery && (groups || require('./handoff-groups.js').upgrades(file.gallery.versions))) {
    file.version = 5; file.gallery.groups = groups || require('./handoff-groups.js').empty();
  }
  // A chosen base travels under a version older hubs refuse; a file without one keeps its shape.
  if (thread.base_branch) {
    file.version = 6; file.thread.base_branch = thread.base_branch;
    if (file.gallery) file.gallery.groups = groups || require('./handoff-groups.js').empty();
  }
  if (linear) {
    file.version = 7; file.linear = linear;
    if (file.gallery) file.gallery.groups = groups || require('./handoff-groups.js').empty();
  }
  const packages = require('./packages.js');
  if (thread.package) {
    file.package = structuredClone(thread.package);
    for (const item of file.package.items) {
      const member = threadsById.get(item.thread);
      if (!packages.ownedHere(member)) continue;
      if (member.merge_noticed_url) item.merged_url = member.merge_noticed_url; else delete item.merged_url;
      if (member.archived && !ownershipUnresolved(member)) item.archived = true; else delete item.archived;
    }
  }
  const link = packages.memberLink(thread, threadsById);
  if (link) file.package_of = link;
  let dropped = 0;
  let size = Buffer.byteLength(JSON.stringify(file));
  const omission = () => ({ at: history[0].at, who: 'app', kind: 'message', text: `${dropped} earlier entries were left out` });
  while (history.length && (history.length + (dropped ? 1 : 0) > 2000
    || size + (dropped ? Buffer.byteLength(JSON.stringify(omission())) + 1 : 0) > LIMIT)) {
    const removed = history.shift();
    size -= Buffer.byteLength(JSON.stringify(removed)) + (history.length ? 1 : 0);
    dropped++;
  }
  if (dropped && history.length) history.unshift(omission());
  if (groups) require('./handoff-groups.js').trimTargets(groups, history);
  // An id stays only on the user row a retained reply targets; any other message id would be proof, not history.
  const targets = new Set((groups?.replies || []).map(r => r.reply_to).filter(Boolean));
  for (const entry of history) if (!(file.version >= 5 && targets.has(entry.id))) delete entry.id;
  if (file.version >= 5 && file.gallery) {
    const checked = validateHandoffFile(Buffer.from(JSON.stringify(file)));
    if (!checked.ok) throw require('./state.js').appError(422, `The mockup history is too large or invalid to hand off: ${checked.what}`);
  }
  return file;
}

const NOT_POINT = 'Not at a stopping point: export after the idea is confirmed, once the plan is approved, or when it’s done'.replace('it’s', "it's");
function unfinished(hub, thread) { return Boolean(thread.handoff_op && !hub.runningHandoffOps?.has(thread.id)); }
const LINEAR_PENDING = 'The approved Linear handoff is still being published';
const PR_CLOSED = 'The pull request is merged or closed; nothing left to hand off';
function pendingLinearExport(thread) { return exportMarkers(thread).some(marker => marker.linear_scope); }
function frozen(hub, thread) { return Boolean(thread.handed_off || unfinished(hub, thread) || pendingLinearExport(thread)); }
function refuseFrozen(hub, thread) {
  if (unfinished(hub, thread)) throw require('./state.js').appError(409, 'Retry the unfinished import first');
  if (thread.handed_off) throw require('./state.js').appError(409, 'handed off');
  if (pendingLinearExport(thread)) throw require('./state.js').appError(409, LINEAR_PENDING);
}
// Private per-export evidence. Each admitted Export press keeps its own marker and staged bytes
// until its own outcome is definitive or a verified later publication supersedes it.
// `_handoff_export_revision` is a monotonic counter bumped on every keyed change to `_handoff_exports`,
// so the State write boundary can tell a stale whole-record save from a deliberate settlement
// (`protectExports`). `_handed_off_export` ({ id, sha256 }) binds the handed-off download to its export.
const exportMarkers = (thread) => Object.values(thread?._handoff_exports || {});
function hasUnresolvedExport(thread) { return exportMarkers(thread).length > 0; }
const exportRevision = (thread) => (Number.isInteger(thread?._handoff_export_revision) && thread._handoff_export_revision > 0 ? thread._handoff_export_revision : 0);
const bumpExports = (thread) => { thread._handoff_export_revision = exportRevision(thread) + 1; };
function putMarker(thread, marker) { (thread._handoff_exports ||= {})[marker.id] = marker; bumpExports(thread); }
// Removes markers by id; returns the markers removed.
function dropMarkers(thread, ids) {
  const removed = ids.map((exportId) => thread._handoff_exports?.[exportId]).filter(Boolean);
  if (!removed.length) return removed;
  for (const marker of removed) delete thread._handoff_exports[marker.id];
  if (!Object.keys(thread._handoff_exports).length) delete thread._handoff_exports;
  bumpExports(thread);
  return removed;
}
// For the State write boundary: a save that carries an older revision than the stored record never
// adds, removes or alters an export marker; a newer revision is a deliberate settlement and wins.
function protectExports(previous, thread) {
  if (!previous || !thread) return;
  const stored = exportRevision(previous);
  const incoming = exportRevision(thread);
  const markers = exportMarkers(previous);
  if ((!stored && !markers.length) || incoming > stored) return;
  if (markers.length) thread._handoff_exports = structuredClone(previous._handoff_exports); else delete thread._handoff_exports;
  if (stored) thread._handoff_export_revision = stored; else delete thread._handoff_export_revision;
  if (incoming < stored && (previous._handed_off_export || thread._handed_off_export)) {
    thread.handed_off = structuredClone(previous.handed_off);
    if (previous._handed_off_export) thread._handed_off_export = structuredClone(previous._handed_off_export);
    else delete thread._handed_off_export;
  }
}
function clearPublishedExport(thread) {
  thread.handed_off = null;
  if (!thread._handed_off_export) return;
  delete thread._handed_off_export;
  bumpExports(thread);
}
// Whether this record's ownership can still change through an export, import, advance or undo.
// A handed-off copy that still holds an export marker is a hybrid: its publication or an earlier
// attempt is unsettled, so it makes no release or away conclusion until the marker is gone.
function ownershipUnresolved(thread) {
  if (!thread) return false;
  return Boolean(thread.handoff_op) || hasUnresolvedExport(thread);
}
const stagingRoot = (hub, id) => require('node:path').join(hub.stateDir, 'handoffs', 'staging', id);
const exportDigest = (bytes) => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
// Writes the exact bytes through a fresh temporary file, flushes and reads them back before the name appears.
async function stageExport(hub, id, exportId, bytes) {
  return writeStaged(stagingRoot(hub, id), exportId, bytes);
}
async function writeStaged(dir, exportId, bytes) {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const rel = `${exportId}.json`, tmp = path.join(dir, `${rel}.tmp`);
  const handle = await fs.open(tmp, 'w', 0o600);
  try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
  if (!(await fs.readFile(tmp)).equals(bytes)) { await fs.unlink(tmp).catch(() => {}); throw new Error('staged bytes did not verify'); }
  await fs.rename(tmp, path.join(dir, rel));
  return rel;
}
async function dropStaged(hub, id, marker) {
  if (!marker?.file || marker.file !== path.basename(marker.file)) return;
  await fs.unlink(path.join(stagingRoot(hub, id), marker.file)).catch(() => {});
  await fs.rmdir(stagingRoot(hub, id)).catch(() => {});
}
function admit(hub, id, fn) {
  return require('./archive-confirmed.js').withAdmission(hub, id, fn);
}
// Removes markers by id from a fresh record and saves. The staged files go only after that save
// succeeded: a failed write throws and leaves marker and bytes together.
async function retireExports(hub, id, ids) {
  if (!ids.length) return false;
  const current = await hub.thread(id);
  const removed = dropMarkers(current, ids);
  if (!removed.length) return false;
  await hub.save(current);
  for (const marker of removed) await dropStaged(hub, id, marker);
  return true;
}
// Only a package member whose Archive just became settled tells its coordinator, once.
function announceResolved(hub, id) {
  void (async () => {
    const current = await hub.thread(id).catch(() => null);
    if (current?.archived && !ownershipUnresolved(current)) await require('./packages.js').memberEvent(hub, id, 'archived');
  })().catch(() => {});
}
// Machine answers that prove a request was refused before any push ran: authentication or validation.
const REFUSAL_STATUS = new Set([400, 401, 403, 422]);
// Settles an attempt only on explicit evidence. A reply or error that proves less is unknown and keeps staging.
// `expected` is { head, repository } of the push this request carried.
function classifyPush(reply, exportId, preTip, expected = {}) {
  if (!reply || typeof reply !== 'object') return { kind: 'unknown' };
  const versioned = reply.export_id !== undefined || reply.drained !== undefined;
  if (!versioned) {
    // The existing machine reply: a success names exactly the head and repository that were pushed.
    if (reply.result === undefined && expected.head && reply.head === expected.head && reply.repository === expected.repository) return { kind: 'pushed', versioned: false, drained: false };
    return { kind: 'unknown', detail: reply.error };
  }
  if (reply.export_id !== exportId || typeof reply.drained !== 'boolean') return { kind: 'unknown' };
  // A success names this exact push; `drained` says whether every earlier push handler had finished under the machine
  // lock. Without it this attempt still publishes its own bytes, but it supersedes nothing earlier.
  if (reply.result === 'pushed') {
    return expected.head && reply.head === expected.head && reply.repository === expected.repository ? { kind: 'pushed', versioned: true, drained: reply.drained } : { kind: 'unknown' };
  }
  if (reply.drained !== true) return { kind: 'unknown' };
  if (reply.result === 'rejected' && preTip !== undefined && Object.hasOwn(reply, 'remote_tip') && reply.remote_tip === preTip) return { kind: 'refused', detail: reply.error || 'the branch was rejected' };
  return { kind: 'unknown' };
}
function classifyError(error) {
  return Number.isInteger(error?.status) && REFUSAL_STATUS.has(error.status) ? { kind: 'refused', detail: error.message } : { kind: 'unknown', detail: error?.message };
}
function quietReason(hub, thread) {
  if (thread._typing_transferred?.length || (thread.sessions || []).some(s => require('./typing-transfers.js').active(hub, thread.id, s.name))) return 'Terminal input is being reconciled';
  if (require('./live-restart.js').isPending(thread)) return 'A lead restart is in progress';
  if (rounds.currentCards(thread).some(c => c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at)) return 'post-verification is still running';
  const sessions = [...(thread.sessions || []).filter(s => s.role === 'lead'), ...rounds.currentSessions(thread)];
  if (sessions.some((s) => s.role !== 'lead' && s.live) || (thread.asides || []).some((aside) => aside.status === 'open' || aside.turn)) return 'Agents are still working';
  const { isLinearCommentEntry } = require('./linear-comment-delivery.js');
  if (sessions.some((s) => (s.role === 'lead' && s.live && s.turn_ended !== true)
    || ((s.live || s.status === 'pending' || s.role === 'lead') && (s.queue || thread.queues?.[s.name] || []).some(entry => !isLinearCommentEntry(entry) && !require('./peer-log.js').heldEntry(s, entry))))
    || require('./follow-through.js').busy(thread)) return 'The lead is busy';
  if (rounds.currentCards(thread).some((card) => card.kind === 'command' && ['waiting', 'starting', 'running'].includes(card.state))) return 'A command is waiting';
  if (rounds.currentCards(thread).some((card) => card.kind === 'sudo' && ['waiting', 'running'].includes(card.state))) return 'A root command is waiting';
  if (require('./private-secrets.js').hasUnresolvedRequest(thread)) return 'The lead is busy';
  const deliveryBlock = require('./lead-input.js').handoffBlockReason(thread);
  if (deliveryBlock) return deliveryBlock;
  if (rounds.currentCards(thread).some((card) => card.kind === 'reach' && !card.answered && !card.retracted_at)) return 'A request to talk to another project is waiting';
  if ((hub.uploadsInFlight?.get(thread.id) || 0) > 0) return 'A file is still uploading';
  return null;
}
function answerAt(card, thread) {
  if (card.retracted_at || !card.answered) return null;
  const sent = (thread.sent || []).filter((item) => item.source === 'card' && item.text?.startsWith(`[card ${card.id}] `)).at(-1);
  return sent?.at || card.resolved_at || card.at || card.created_at;
}
const rounds = require('./rounds.js');
function donePr(thread, { includeReplaced = false, valid = (url) => Boolean(url) } = {}) {
  if (require('./multi-repo.js').isMultiRepoThread(thread)) {
    const urls = donePrs(thread, { includeReplaced, valid });
    const primary = (multiDone(thread, { includeReplaced, valid })?.prs || []).find(p => p.repo === thread.multi_repo.primary && urls.includes(p.pr_url));
    return primary?.pr_url || urls[0] || null;
  }
  return [...(rounds.currentCards(thread))].reverse().find((card) => card.kind === 'done' && !card.retracted_at && (includeReplaced && !rounds.imported(thread) || !card.replaced) && valid(card.pr_url) && (!rounds.imported(thread) || Date.parse(card.created_at || card.at) > Date.parse(rounds.imported(thread).at)))?.pr_url || rounds.imported(thread)?.pr_url || null;
}
function multiDone(thread, { includeReplaced = false, valid = url => Boolean(url) } = {}) {
  return [...(rounds.currentCards(thread))].reverse().find(c => c.kind === 'done' && !c.retracted_at && (includeReplaced && !rounds.imported(thread) || !c.replaced) && (!rounds.imported(thread) || Date.parse(c.created_at || c.at) > Date.parse(rounds.imported(thread).at)) && c.prs?.some(p => valid(p.pr_url)));
}
function donePrs(thread, opts = {}) {
  if (!require('./multi-repo.js').isMultiRepoThread(thread)) { const url = donePr(thread, opts); return url ? [url] : []; }
  return (multiDone(thread, opts)?.prs || []).map(p => p.pr_url).filter(opts.valid || (url => Boolean(url)));
}
function stageFor(thread, status) {
  if (thread.package) return 'package';
  const cards = rounds.currentCards(thread);
  if (status.plan_status === 'approved' && !cards.some((c) => c.kind === 'approval' && !c.retracted_at && c.answered_action === 'start-building')) return 'approved';
  if (status.plan_status === 'done' && donePr(thread)) return 'done';
  if (status.idea_status !== 'confirmed' || !status.map_committed || ![null, undefined, 'planning'].includes(status.plan_status)) return null;
  const questions = cards.filter((card) => card.kind === 'question' && answerAt(card, thread));
  const anchor = questions.filter((card) => card.doc === 'IDEA.md').map((card) => answerAt(card, thread)).sort().at(-1) || rounds.imported(thread)?.at;
  if (questions.some((card) => !anchor || answerAt(card, thread) > anchor)) return null;
  return 'idea-confirmed';
}
function exportReason(hub, thread, status, { pressed = false } = {}) {
  if (require('./round-start.js').pending(thread)) return 'a new round is starting';
  if (require('./base-switch.js').pendingAny(thread)) return require('./base-switch.js').refusal(thread);
  if (special(thread)) return thread.project_lead ? "a project lead can't be handed off or exported" : "the assistant can't be handed off or exported";
  const starting = (thread.cards || []).find(c => c.kind === 'deferred' && c.saved === 'starting');
  if (starting) return `The saved list "${starting.bullets.length} things" is starting: wait for its round`;
  const saved = (thread.cards || []).find(c => c.kind === 'deferred' && c.saved === 'open');
  if (saved) return `The saved list "${saved.bullets.length} things" is still open: start it, move it or leave it first`;
  if (thread.next_round) return `The next round "${thread.next_round.title}" is saved: remove it first`;
  if (thread.archived) return "Archived threads can't be exported";
  if (thread.handed_off) return 'Already handed off';
  if (unfinished(hub, thread)) return "An import or undo didn't finish";
  if (pendingLinearExport(thread)) return LINEAR_PENDING;
  if (!thread.package && ((rounds.currentCards(thread)).some((card) => card.kind === 'merged') || (pressed && status && stageFor(thread, status) === 'done' && status.pr_state != null && status.pr_state !== 'OPEN'))) return PR_CLOSED;
  if (pressed && status && stageFor(thread, status) === 'done' && (status.pr_error || status.pr_state == null)) return "Couldn't check the pull request";
  if (status && !status.repository) return "This project's origin isn't on GitHub";
  const quiet = quietReason(hub, thread);
  if (quiet) return quiet;
  if (status?.dirty) return "Some changes aren't committed yet";
  if (pressed && status && stageFor(thread, status) === 'done' && status.head !== status.remote_tip) return 'A fix is still being checked';
  if (!status || status.branch !== savedBranch(thread) || !stageFor(thread, status)) return NOT_POINT;
  return null;
}
async function statusForExport(hub, thread) {
  const { id } = thread;
  const pr_url = donePr(thread);
  try {
    const status = await hub.client.handoff(thread.machine, { action: 'status', thread_id: id, project: thread.project, worktree: thread.worktree, ...branchField(thread), ...(thread.slug ? { slug: thread.slug } : {}), ...(pr_url ? { pr_url } : {}) });
    if (status.result === 'failed') throw new Error(status.error);
    hub.handoffStatus.set(id, status);
    return status;
  } catch (error) { throw appError(409, error.message || 'Could not check the worktree'); }
}

async function exportSnapshot(hub, thread, status, identity = {}) {
  const stage = stageFor(thread, status);
  const pr_url = donePr(thread);
  const settings = await require('./settings.js').load(hub);
  const threadsById = new Map((await hub.allThreads()).map(t => [t.id, t]));
  const publicUsers = new Map();
  if ((thread.gallery?.replies || []).some(r => r.reply_to)) {
    const history = require('./history.js');
    let before;
    for (let page = 0; page < 200; page++) {
      const result = await history.threadHistory(hub, thread, { before, limit: 200 });
      for (const item of result.items) if (item.who === 'user') publicUsers.set(item.id, { at: item.at, text: item.text });
      if (!result.next_before) break;
      before = result.next_before;
    }
  }
  const file = buildHandoffFile(thread, { head: status.head, stage, repository: status.repository, pr_url, lessons: settings.lessons, threadsById, publicUsers, ...identity });
  const bytes = Buffer.from(JSON.stringify(file));
  const checked = validateHandoffFile(bytes);
  if (!checked.ok) throw appError(500, `Could not build the handoff file: ${checked.what}`);
  return { file, bytes, threadsById };
}

async function stagePublication(hub, thread, status, exportId, { file, bytes }, fields = {}) {
  const preTip = status.remote_has_branch === false ? null : typeof status.remote_tip === 'string' ? status.remote_tip : undefined;
  const staged = await stageExport(hub, thread.id, exportId, bytes).catch(() => { throw appError(500, "Could not save the handoff file; try again"); });
  return { id: exportId, at: new Date().toISOString(), head: file.head, file: staged, sha256: exportDigest(bytes), size: bytes.length, filename: handoffFileName(file.thread.title), ...(preTip !== undefined ? { pre_push_remote_tip: preTip } : {}), ...fields };
}

async function pushPublication(hub, thread, file, marker, { retry, beforePush, checkedStatus } = {}) {
  const { id } = thread;
  const { id: exportId, pre_push_remote_tip: preTip } = marker;
  const expected = { head: file.head, repository: file.repository };
  if (marker.head_available) return { kind: 'head-available', drained: true, exactOnly: true };
  if (marker.pushed) return { kind: 'pushed', drained: marker.pushed.drained };
  // Keep the last possible arrival time for this attempt with its marker. Older markers
  // without a cutoff may have an earlier request in flight that this protocol cannot expire.
  if (marker.linear_scope && preTip !== undefined && (!retry || marker.dispatch_before !== undefined)) {
    marker = { ...marker, dispatch_before: Math.max(marker.dispatch_before || 0, Date.now() + 120_000) };
  }
  const cutoff = marker.dispatch_before === undefined ? {} : { dispatch_before: marker.dispatch_before, repository: file.repository };
  let sending;
  try {
    const send = await hub.client.prepareHandoff(thread.machine, { action: 'push', thread_id: id, project: thread.project, worktree: thread.worktree, branch: savedBranch(thread), sha: file.head, export_id: exportId, ...(preTip !== undefined ? { pre_push_remote_tip: preTip } : {}), ...cutoff });
    if (beforePush) await beforePush();
    const dispatch = await require('./archive-confirmed.js').dispatchPrepared(hub, id, send, {
      beforeDispatch: async (fresh) => {
        if (fresh.archived) throw appError(409, "Archived threads can't be exported");
        if (fresh.machine !== thread.machine || fresh.project !== thread.project || fresh.worktree !== thread.worktree || savedBranch(fresh) !== savedBranch(thread)) throw appError(409, 'The checkout changed before export');
        if (retry) {
          if (fresh._handoff_exports?.[exportId]?.sha256 !== marker.sha256 || checkoutScope(fresh) !== marker.linear_scope || fresh.handed_off || fresh.handoff_op) throw appError(409, LINEAR_PENDING);
          const current = structuredClone(fresh);
          putMarker(current, marker);
          await hub.save(current);
          return;
        }
        refuseFrozen(hub, fresh);
        if (marker.linear_scope) {
          const reason = exportReason(hub, fresh, checkedStatus(), { pressed: true });
          if (reason) throw appError(409, reason);
          if (marker.linear_scope !== checkoutScope(fresh) || hasUnresolvedExport(fresh)) throw stalePreview();
        }
        const current = structuredClone(fresh);
        require('./branch-name.js').clearForExport(current);
        putMarker(current, marker);
        await hub.save(current);
      },
    });
    if (dispatch.taken) throw appError(409, "Archived threads can't be exported");
    sending = dispatch.promise;
  } catch (error) {
    // Nothing left for the machine: the reservation and its bytes go, unless the marker could not be removed.
    if (!retry && !sending && await retireExports(hub, id, [exportId]).then(() => true, () => false)) await dropStaged(hub, id, marker);
    throw error;
  }
  let outcome;
  try { outcome = classifyPush(await sending, exportId, preTip, expected); }
  catch (error) {
    // A transport refusal on retry says nothing about a push from the earlier dispatch.
    outcome = retry ? { kind: 'unknown', detail: error?.message } : classifyError(error);
  }
  if (outcome.kind !== 'pushed') {
    if (outcome.kind === 'refused') {
      // Only this attempt settles; its bytes stay if the marker cannot be removed.
      if (await retireExports(hub, id, [exportId]).then(() => true, () => false)) { await dropStaged(hub, id, marker); announceResolved(hub, id); }
      throw appError(409, `Couldn't push the branch to GitHub: ${outcome.detail || 'unknown error'}`);
    }
    throw appError(409, `Couldn't confirm the push to GitHub${outcome.detail ? `: ${outcome.detail}` : ''}; the saved export is kept until its result is known`);
  }

  if (marker.linear_scope) await admit(hub, id, async () => {
    const current = await hub.thread(id);
    putMarker(current, { ...marker, pushed: { drained: outcome.drained } });
    await hub.save(current);
  });
  return outcome;
}

async function freezePublication(hub, id, { file, bytes }, marker, outcome) {
  const { id: exportId } = marker;
  let thread;
  // Publication, proven before anything is committed. The branch is on GitHub; this attempt's exact download is written,
  // read back, and then checked the way Download will choose it (the pending copy, then the published one, each by this
  // export's digest). Without that proof the thread is not marked handed off: it keeps every marker and every staged
  // file, and Export stays available when the thread was active. A rename that fails is fine only while the exact
  // pending copy is still readable.
  const dir = path.join(hub.stateDir, 'handoffs');
  const next = path.join(dir, `${id}.json.new`), dest = path.join(dir, `${id}.json`);
  try {
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    await fs.writeFile(next, bytes, { mode: 0o600 });
    if (!(await fs.readFile(next)).equals(bytes)) throw new Error('the download did not verify');
    try { await (hub.renameHandoff || fs.rename)(next, dest); }
    catch { /* Pending: acceptable only while the exact .new below is what Download reads. */ }
    if (!(await servedDownload(hub, id, { head: file.head, sha256: marker.sha256 }))?.bytes.equals(bytes)) throw new Error('Download would not serve these bytes');
  } catch {
    throw appError(500, "The branch was pushed, but the export didn't finish; try again");
  }
  // The thread may have changed (even been archived) while the push ran: the result applies to the current record.
  // An archived record only gains the local handoff metadata; its agents, asides and queues belong to Archive.
  const archive = require('./archive-confirmed.js');
  try {
    await archive.withAdmission(hub, id, async () => {
      thread = await hub.thread(id);
      const archived = Boolean(thread.archived || archive.closed(thread));
      thread.handed_off = { at: file.exported_at, head: file.head, stage: file.stage, ...(file.version === 7 && { kind: 'linear' }) };
      thread._handed_off_export = { id: exportId, sha256: marker.sha256 };
      const own = thread._handoff_exports?.[exportId];
      if (own) {
        if (!own.head_available) own.pushed = { drained: outcome.drained };
        bumpExports(thread);
      }
      if (!archived) {
        require('./peer-log.js').dropHeld(thread);
        for (const aside of thread.asides || []) {
          if (aside.status === 'open') require('./asides.js').close(aside);
          if (aside.turn) { const pending = thread.pending_cancels ||= []; if (!pending.includes(aside.turn.id)) pending.push(aside.turn.id); }
          aside.turn = null;
        }
      }
      try { await hub.save(thread); }
      catch (error) {
        const stored = await hub.thread(id);
        if (stored._handed_off_export?.id !== exportId) throw error;
        thread = stored;
      }
    });
  } catch {
    throw appError(500, "The branch was pushed, but the export didn't finish; try again");
  }
  // This attempt's own marker retires when its exact bytes read back from where Download looks. Earlier attempts retire
  // only with a versioned reply that is also drained, which proves earlier push handlers finished under the machine lock.
  const served = await publishedBytes(hub, thread);
  if (served?.equals(bytes)) {
    const ids = outcome.drained && !outcome.exactOnly ? exportMarkers(await hub.thread(id)).map((m) => m.id) : [exportId];
    await retireExports(hub, id, ids.includes(exportId) ? ids : [...ids, exportId]).catch(() => {});
    thread = await hub.thread(id);
  }
  if (!thread.archived) {
    await require('./asides.js').sweepCancels(hub, id);
    for (const session of thread.sessions || []) if (session.live) {
      if (await archive.closedNow(hub, id)) break;
      try { await require('./sessions.js').stopManagedSession(hub, thread, session, { cleanup: true }); }
      catch { /* Frozen even if the machine could not stop it. */ }
    }
  }
  return thread;
}

async function withExport(hub, id, fn) {
  // Counted before the lock is taken, so Archive can see a publication waiting or pushing.
  const running = hub.runningExports ||= new Map();
  running.set(id, (running.get(id) || 0) + 1);
  try { return await hub.withThread(id, fn); }
  finally { if ((running.get(id) || 1) <= 1) running.delete(id); else running.set(id, running.get(id) - 1); }
}

function packageStamp(hub, thread, repository, threadsById) {
  if (!thread.package_of || thread.package_of === thread.id || !threadsById.has(thread.package_of)) return;
  const stamp = { coordinator: thread.package_of, repository };
  void (async () => { try {
    const { ownedHere } = require('./packages.js');
    await hub.withThread(stamp.coordinator, async () => {
      const coordinator = await hub.thread(stamp.coordinator);
      if (ownedHere(coordinator) && coordinator.package && !coordinator.package.repository) { coordinator.package.repository = stamp.repository; await hub.save(coordinator); }
    });
  } catch { /* the handoff already finished; the stamp is best effort */ } })();
}

async function exportThread(hub, id) {
  return withExport(hub, id, async () => {
    let thread = await hub.thread(id);
    if (require('./multi-repo.js').isMultiRepoThread(thread)) throw appError(422, 'Handoff is not supported for multi-repo threads yet');
    if (special(thread)) throw appError(409, exportReason(hub, thread));
    await require('./branch-name.js').requireSettled(hub, thread);
    const status = await statusForExport(hub, thread);
    const reason = exportReason(hub, thread, status, { pressed: true });
    if (reason) throw appError(409, reason);
    const snapshot = await exportSnapshot(hub, thread, status);
    const marker = await stagePublication(hub, thread, status, crypto.randomUUID(), snapshot);
    const outcome = await pushPublication(hub, thread, snapshot.file, marker);
    thread = await freezePublication(hub, id, snapshot, marker, outcome);
    packageStamp(hub, thread, status.repository, snapshot.threadsById);
    return { bytes: snapshot.bytes, filename: handoffFileName(thread.title) };
  });
}

const previewRoot = (hub, id) => path.join(hub.stateDir, 'handoff-previews', id);
function checkoutScope(thread) {
  const incarnation = require('./archive-confirmed.js').incarnationOf(thread);
  return exportDigest(JSON.stringify([incarnation, thread.machine, thread.project, thread.worktree, savedBranch(thread), thread.slug]));
}
function stalePreview() {
  const error = appError(409, 'The approved handoff snapshot is no longer current. Review a new export.');
  error.code = 'HANDOFF_REVIEW_REQUIRED';
  return error;
}
function approveBinding(binding, approval) {
  if (!linearFields(binding, LINEAR_BINDING) || !transferId(approval?.export_id)
    || typeof approval?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(approval.sha256)) throw appError(400, 'Invalid Linear handoff approval');
}
function checkedLinearBytes(id, bytes, binding, approval) {
  if (!bytes || exportDigest(bytes) !== approval.sha256) throw stalePreview();
  const checked = validateHandoffFile(bytes);
  if (!checked.ok || checked.file.version !== 7 || checked.file.thread.id !== id
    || checked.file.linear.export_id !== approval.export_id
    || !LINEAR_BINDING.every(key => checked.file.linear[key] === binding[key])) throw stalePreview();
  return { file: checked.file, bytes };
}
// The transfer and inspection APIs return exact JSON as a Buffer. Paths stay in this module.
function linearResult({ file, bytes }) {
  return { export_id: file.linear.export_id, sha256: exportDigest(bytes), bytes, filename: handoffFileName(file.thread.title) };
}
function previewResult(snapshot) {
  return { ...linearResult(snapshot), history: snapshot.file.history };
}
function linearReason(hub, thread, status) {
  if (require('./multi-repo.js').isMultiRepoThread(thread)) return 'Handoff is not supported for multi-repo threads yet';
  if (thread.branch_unsure) return "Couldn't confirm this thread's branch yet; try again in a minute";
  if (hasUnresolvedExport(thread) && !pendingLinearExport(thread)) return 'An earlier handoff export is still being checked';
  return exportReason(hub, thread, status, { pressed: true });
}
async function linearStatus(hub, thread, approvedFile) {
  // These local refusals can be established without a checkout or a machine connection.
  if (special(thread) || thread.archived || thread.handed_off || thread.handoff_op || hasUnresolvedExport(thread)
    || require('./multi-repo.js').isMultiRepoThread(thread) || thread.branch_unsure) {
    const reason = linearReason(hub, thread, null);
    if (reason) throw appError(409, reason);
  }
  const status = await statusForExport(hub, thread);
  if (approvedFile && (approvedFile.branch !== status.branch || approvedFile.repository !== status.repository
    || approvedFile.head !== status.head || approvedFile.stage !== stageFor(thread, status))) throw stalePreview();
  const reason = linearReason(hub, thread, status);
  if (reason) throw appError(409, reason);
  return status;
}

// Internal sender API. The Linear transfer owner supplies the selected binding and checks its live
// workspace and assignee in recheck(), which throws (or returns false) on a stale assignment.
async function linearReadiness(hub, id) {
  const thread = await require('./archive-confirmed.js').freshThread(hub, id);
  try { await linearStatus(hub, thread); }
  catch (error) {
    if (error.status !== 409) throw error;
    return { ready: false, reason: error.message, closed: error.message === PR_CLOSED };
  }
  return { ready: true, reason: null, closed: false };
}

async function prunePreviews(hub, id, keep, discard) {
  const dir = previewRoot(hub, id);
  const names = await fs.readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  for (const name of names) if (name !== keep && (!discard || name.startsWith(`${discard}.`))) {
    await fs.unlink(path.join(dir, name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  await fs.rmdir(dir).catch(error => { if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error; });
}
function previewName(thread, exportId) { return `${exportId}.${checkoutScope(thread)}`; }
async function readExactFile(file) {
  return fs.readFile(file).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
}
async function previewSnapshot(hub, thread, binding, approval) {
  const file = path.join(previewRoot(hub, thread.id), `${previewName(thread, approval.export_id)}.json`);
  return checkedLinearBytes(thread.id, await readExactFile(file), binding, approval);
}

// A preview owns one bounded local file per source thread. A new preview replaces the old one.
async function previewLinearExport(hub, id, binding) {
  if (!linearFields(binding, LINEAR_BINDING)) throw appError(400, 'Invalid Linear handoff binding');
  const archive = require('./archive-confirmed.js');
  const thread = await archive.freshThread(hub, id);
  const status = await linearStatus(hub, thread);
  const linear = { ...binding, export_id: crypto.randomUUID() };
  const snapshot = await exportSnapshot(hub, thread, status, { linear });
  return hub.withThread(id, async () => {
    const fresh = await archive.freshThread(hub, id);
    const reason = linearReason(hub, fresh, status);
    if (reason) throw appError(409, reason);
    if (checkoutScope(fresh) !== checkoutScope(thread)) throw stalePreview();
    const name = await writeStaged(previewRoot(hub, id), previewName(thread, linear.export_id), snapshot.bytes);
    await prunePreviews(hub, id, name);
    return previewResult(snapshot);
  });
}

async function readLinearPreview(hub, id, binding, approval) {
  approveBinding(binding, approval);
  return hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    if (thread.archived) throw stalePreview();
    return previewResult(await previewSnapshot(hub, thread, binding, approval));
  });
}
async function discardLinearPreview(hub, id, exportId) {
  if (!/^[a-f0-9]{12}$/.test(id) || !transferId(exportId)) throw appError(400, 'Invalid thread or Linear export ID');
  await hub.withThread(id, () => prunePreviews(hub, id, null, exportId));
}

async function stagedLinearSnapshot(hub, thread, marker, binding, approval) {
  const exportId = approval.export_id;
  if (!marker.linear_scope || marker.id !== exportId || marker.sha256 !== approval.sha256
    || marker.file !== `${exportId}.json` || (thread.handed_off && thread._handed_off_export?.id !== exportId)) throw stalePreview();
  const snapshot = checkedLinearBytes(thread.id, await readExactFile(path.join(stagingRoot(hub, thread.id), marker.file)), binding, approval);
  if (snapshot.file.head !== marker.head || snapshot.file.branch !== savedBranch(thread)) throw stalePreview();
  return snapshot;
}

async function linearExportEvidence(hub, thread, file, marker) {
  if (marker.pre_push_remote_tip === undefined) return null;
  const identity = { export_id: marker.id, head: file.head, branch: file.branch, repository: file.repository,
    pre_push_remote_tip: marker.pre_push_remote_tip, ...(marker.dispatch_before !== undefined && { dispatch_before: marker.dispatch_before }) };
  const reply = await hub.client.handoff(thread.machine, { action: 'export-state', thread_id: thread.id, project: thread.project, ...identity });
  if (reply?.drained !== true || !Object.entries(identity).every(([key, value]) => reply[key] === value)) return null;
  if (reply.result === 'head-available' && reply.remote_tip === file.head) return 'freeze';
  if (reply.result === 'unlanded' && marker.dispatch_before !== undefined && reply.remote_tip === marker.pre_push_remote_tip
    && reply.remote_tip !== file.head) return 'release';
  return null;
}

// The transfer owner invokes this after confirming the assignment changed. Keep ownership
// fenced until the exact staged publication can finish locally or the earlier push is ruled out.
async function settleLinearExport(hub, id, binding, approval) {
  approveBinding(binding, approval);
  return withExport(hub, id, async () => {
    const thread = await hub.thread(id);
    const exportId = approval.export_id;
    const marker = thread._handoff_exports?.[exportId];
    try {
      if (thread.handoff_op) return { state: 'pending' };
      if (!marker) {
        if (!thread.handed_off) return { state: 'released' };
        if (thread.handed_off.kind !== 'linear' || thread._handed_off_export?.id !== exportId
          || thread._handed_off_export.sha256 !== approval.sha256) return { state: 'pending' };
        checkedLinearBytes(id, await publishedBytes(hub, thread), binding, approval);
        return { state: 'frozen' };
      }
      if (checkoutScope(thread) !== marker.linear_scope) return { state: 'pending' };
      const snapshot = await stagedLinearSnapshot(hub, thread, marker, binding, approval);
      const available = marker.head_available || marker.pushed?.drained === true;
      const decision = available ? 'freeze' : await linearExportEvidence(hub, thread, snapshot.file, marker);
      if (!decision) return { state: 'pending' };
      const settled = await admit(hub, id, async () => {
        const fresh = await require('./archive-confirmed.js').freshThread(hub, id);
        const own = fresh._handoff_exports?.[exportId];
        if (fresh.handoff_op || checkoutScope(fresh) !== marker.linear_scope || !require('node:util').isDeepStrictEqual(own, marker)
          || (fresh.handed_off && fresh._handed_off_export?.id !== exportId)) return false;
        if (decision === 'release') return !fresh.handed_off && !own.pushed && await retireExports(hub, id, [exportId]);
        // Record evidence before native publication can write any download bytes. A later
        // recovery must finish this freeze, even if the remote changes after publication starts.
        if (!available) {
          const current = structuredClone(fresh);
          putMarker(current, { ...own, head_available: true });
          await hub.save(current);
        }
        return true;
      });
      if (!settled) return { state: 'pending' };
      if (decision === 'freeze') {
        const frozen = await freezePublication(hub, id, snapshot, marker, { drained: true, exactOnly: true });
        if (frozen.package_of) packageStamp(hub, frozen, snapshot.file.repository, new Map((await hub.allThreads()).map(t => [t.id, t])));
      }
      await prunePreviews(hub, id, null, exportId);
      announceResolved(hub, id);
      return { state: decision === 'freeze' ? 'frozen' : 'released' };
    } catch { return { state: 'pending' }; }
  });
}

// Initial approval must match a freshly rendered file. An admitted attempt instead recovers
// its staged bytes and its original push identity, even after preview cleanup or process restart.
async function publishLinearExport(hub, id, binding, approval, { recheck } = {}) {
  approveBinding(binding, approval);
  return withExport(hub, id, async () => {
    let thread = await hub.thread(id);
    const exportId = approval.export_id;
    const attempt = thread._handoff_exports?.[exportId];
    let snapshot, marker, threadsById;
    let pushOptions;
    if (thread.handoff_op) throw appError(409, 'An import or undo is in progress');
    if (thread.handed_off && !attempt) {
      if (thread._handed_off_export?.id !== exportId) throw stalePreview();
      return linearResult(checkedLinearBytes(id, await publishedBytes(hub, thread), binding, approval));
    }
    if (attempt) {
      snapshot = await stagedLinearSnapshot(hub, thread, attempt, binding, approval);
      marker = attempt;
      pushOptions = {
        retry: true,
        beforePush: async () => {
          const status = await statusForExport(hub, thread);
          if (status.repository !== snapshot.file.repository || status.branch !== snapshot.file.branch || status.head !== snapshot.file.head) throw appError(409, 'Restore the approved checkout before retrying the handoff');
          if (recheck && await recheck() === false) throw appError(409, 'The approved Linear assignment changed before the push retry');
        },
      };
    } else {
      snapshot = await previewSnapshot(hub, thread, binding, approval);
      const status = await linearStatus(hub, thread, snapshot.file);
      const identity = { exported_at: snapshot.file.exported_at, linear: snapshot.file.linear };
      const current = await exportSnapshot(hub, thread, status, identity);
      if (!snapshot.bytes.equals(current.bytes)) throw stalePreview();
      threadsById = current.threadsById;
      marker = await stagePublication(hub, thread, status, exportId, snapshot, { linear_scope: checkoutScope(thread) });
      let latestStatus;
      pushOptions = {
        beforePush: async () => {
          const fresh = await require('./archive-confirmed.js').freshThread(hub, id);
          if (checkoutScope(fresh) !== marker.linear_scope) throw stalePreview();
          latestStatus = await linearStatus(hub, fresh, snapshot.file);
          const latest = await exportSnapshot(hub, fresh, latestStatus, identity);
          if (!snapshot.bytes.equals(latest.bytes)) throw stalePreview();
          if (recheck && await recheck() === false) throw stalePreview();
        },
        checkedStatus: () => latestStatus,
      };
    }
    try {
      if (marker.linear_scope !== checkoutScope(thread)) throw appError(409, 'Restore the approved checkout before retrying the handoff');
      const outcome = await pushPublication(hub, thread, snapshot.file, marker, pushOptions);
      thread = await freezePublication(hub, id, snapshot, marker, outcome);
      await prunePreviews(hub, id, null, exportId);
      if (thread.package_of) packageStamp(hub, thread, snapshot.file.repository, threadsById || new Map((await hub.allThreads()).map(t => [t.id, t])));
      if (thread.archived) announceResolved(hub, id);
      return linearResult(snapshot);
    } catch (error) {
      const stored = await hub.thread(id).catch(() => null);
      if ([stored?._handoff_exports?.[exportId], stored?._handed_off_export].some(saved => saved?.id === exportId && saved.sha256 === approval.sha256)) {
        const pending = appError(error?.status || 500, error?.message || LINEAR_PENDING);
        pending.code = 'HANDOFF_EXPORT_PENDING';
        pending.cause = error;
        throw pending;
      }
      throw error;
    }
  });
}

// Download's one rule for what it serves. The pending copy (`.json.new`) is read first, then the published copy
// (`.json`); a candidate counts only when it validates, names this head and, when an export digest is bound, is exactly
// that export's bytes. A file for the same head with other bytes is never served by head alone, and nothing is rebuilt
// from export staging. Nothing is moved here.
const handoffFiles = (hub, id) => { const base = require('node:path').join(hub.stateDir, 'handoffs', `${id}.json`); return { base, next: `${base}.new` }; };
function exactBytes(bytes, head, digest) {
  const checked = validateHandoffFile(bytes);
  return checked.ok && checked.file.head === head && (!digest || exportDigest(bytes) === digest);
}
async function servedDownload(hub, id, { head, sha256: digest }) {
  const { base, next } = handoffFiles(hub, id);
  for (const file of [next, base]) {
    const bytes = await fs.readFile(file).catch(() => null);
    if (bytes && exactBytes(bytes, head, digest)) return { file, bytes };
  }
  return null;
}
// What a handed-off record's Download serves right now, or null.
async function publishedBytes(hub, thread) {
  if (!thread.handed_off) return null;
  return (await servedDownload(hub, thread.id, { head: thread.handed_off.head, sha256: thread._handed_off_export?.sha256 }))?.bytes || null;
}
// Download: the exact published bytes. A pending rename is finished here. When neither published copy is exact the file
// is not found; an interrupted publication is not rebuilt from export staging.
async function savedFile(hub, thread) {
  if (!thread.handed_off) throw appError(404, 'handoff file not found');
  const served = await servedDownload(hub, thread.id, { head: thread.handed_off.head, sha256: thread._handed_off_export?.sha256 });
  if (!served) throw appError(404, 'handoff file not found');
  const { base, next } = handoffFiles(hub, thread.id);
  if (served.file === next) {
    try { await (hub.renameHandoff || fs.rename)(next, base); }
    catch {
      // The complete pending copy was already verified. Keep it readable when promotion fails.
      const current = await fs.readFile(base).catch(() => null);
      if (current?.equals(served.bytes)) await fs.unlink(next).catch(() => {});
    }
  }
  return served.bytes;
}
async function sweepFiles(hub) {
  // Startup drops unapproved previews. Durable publication only uses the separate staging store.
  await fs.rm(path.join(hub.stateDir, 'handoff-previews'), { recursive: true, force: true });
  const dir = path.join(hub.stateDir, 'handoffs');
  const names = await fs.readdir(dir).catch((error) => { if (error.code === 'ENOENT') return []; throw error; });
  const threads = new Map((await hub.allThreads()).map((thread) => [thread.id, thread]));
  for (const name of names) {
    const match = name.match(/^(.*)\.json(?:\.new)?$/);
    if (!match) continue;
    const thread = threads.get(match[1]);
    // A candidate download stays while its thread is handed off, has an unfinished operation or holds an unsettled export marker.
    if (!thread?.handed_off && !thread?.handoff_op && !hasUnresolvedExport(thread)) await fs.unlink(path.join(dir, name)).catch(() => {});
  }
  // Staged export bytes live as long as their marker; anything else under staging/ is an orphan. Markers are never touched here.
  const staging = path.join(dir, 'staging');
  for (const owner of await fs.readdir(staging).catch(() => [])) {
    const kept = new Set(Object.values(threads.get(owner)?._handoff_exports || {}).map((marker) => marker.file));
    for (const name of await fs.readdir(path.join(staging, owner)).catch(() => [])) if (!kept.has(name)) await fs.unlink(path.join(staging, owner, name)).catch(() => {});
    await fs.rmdir(path.join(staging, owner)).catch(() => {});
  }
  for (const thread of threads.values()) if (thread.handed_off) await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    if (current.handed_off) await savedFile(hub, current).catch(() => {});
  });
}
async function banner(hub, thread) {
  if (!thread.handed_off) throw appError(404, 'thread has not been handed off');
  const value = { state: 'inspect-failed', at: thread.handed_off.at };
  try {
    const result = await hub.client.handoff(thread.machine, { action: 'inspect', thread_id: thread.id, project: thread.project, branch: savedBranch(thread), head: thread.handed_off.head, ...(thread.slug ? { slug: thread.slug } : {}), fallback_head: thread.handed_off.head, ...(thread.worktree ? { worktree: thread.worktree } : {}) });
    if (result.result === 'failed') throw new Error(result.error);
    if (result.remote_tip === thread.handed_off.head) value.state = 'unchanged';
    else {
      let entries = [];
      try { const parsed = JSON.parse(await fs.readFile(path.join(hub.stateDir, 'revoke.json'), 'utf8')); if (Array.isArray(parsed)) entries = parsed; } catch {}
      value.state = entries.some((entry) => entry.thread_id === thread.id && entry.sha === result.remote_tip) ? 'own-cancelled' : 'moved';
      if (result.picked_up_at) value.picked_up_at = result.picked_up_at;
    }
  } catch { /* Undo repeats the check. */ }
  return value;
}

module.exports = { linearReadiness, previewLinearExport, readLinearPreview, discardLinearPreview, publishLinearExport, settleLinearExport, exportDigest, protectExports, clearPublishedExport, exportRevision, dropMarkers, putMarker, bumpExports, classifyPush, servedDownload, publishedBytes, donePr, donePrs, historyText, buildHandoffFile, validateHandoffFile, handoffFileName, unfinished, frozen, refuseFrozen, ownershipUnresolved, hasUnresolvedExport, exportMarkers, retireExports, dropStaged, announceResolved, admit, quietReason, stageFor, exportReason, exportThread, savedFile, sweepFiles, banner };

