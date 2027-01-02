'use strict';

const rounds = require('./rounds.js');
const { containsCredential } = require('../pages/credential-guard.js');
const text = (v) => typeof v === 'string' && v.length <= 4000 && !containsCredential(v) ? v : undefined;
const fields = (source, names) => Object.fromEntries(names.flatMap((name) => {
  const value = source?.[name];
  return typeof value === 'string' ? (text(value) === undefined ? [] : [[name, value]])
    : typeof value === 'number' && Number.isFinite(value) ? [[name, value]] : [];
}));
const publicCard = (card) => {
  const out = fields(card, ['id', 'kind', 'title', 'file', 'at', 'created_at', 'width', 'height', 'retracted_at']);
  if (out.file && (out.file.includes('/') || out.file.includes('\\'))) delete out.file;
  return out;
};
const PRIVATE_KEYS = new Set(['_project_lead_memory', 'comparison_groups', 'comparison_receipts', 'comparison_receipt_index', 'comparison_build', 'comparison_report', 'comparison_rounds', 'comparison_launch', 'comparison_instance', 'comparison_capture_grant', 'comparison_capture_sources', 'comparison_source_exit_ms', '_comparison_build', '_comparison_results', '_comparison_group', '_comparison_plan', '_report_lookup_work', '_report_recovery', '_archive_operation', '_archive_incarnation', '_archived_queue', '_handoff_exports', '_handoff_export_revision', '_handed_off_export', '_linear_handoff_pickup', 'linear_pickup']);
for (const field of ['_placement', '_previous_lead', '_helper_recovery', '_helper_recovery_draft', '_stall', '_stall_log', '_idle_check_at', '_idle_nudged']) PRIVATE_KEYS.add(field);
function publicRecord(record) {
  const seen = new WeakMap();
  function filter(value) {
    if (!value || typeof value !== 'object') return value;
    if (seen.has(value)) return seen.get(value);
    const copy = Array.isArray(value)
      ? value.map(filter)
      : Object.fromEntries(Object.entries(value)
        .filter(([key]) => !PRIVATE_KEYS.has(key))
        .map(([key, item]) => [key, filter(item)]));
    seen.set(value, copy);
    return copy;
  }
  return filter(record);
}
const since = (at, cutoff) => !Number.isFinite(Date.parse(cutoff)) || (Number.isFinite(Date.parse(at)) && Date.parse(at) >= Date.parse(cutoff));

// The stored group is private. Build every nested value from a closed list of public fields.
function rows(thread, cards = thread.cards || []) {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const cutoff = thread.imported?.at;
  const seen = new Set();
  return (Array.isArray(thread.comparison_groups) ? thread.comparison_groups : []).flatMap((group, order) => {
    const at = group?.shared_at;
    if (!text(group?.id) || seen.has(group.id) || !since(at, cutoff) || group.retracted_at || group.replaced || (group.local_run_id && group.local_run_id !== thread.local_run_id && !rounds.earlier(thread).some(r => r.local_run_id === group.local_run_id))) return [];
    seen.add(group.id);
    const entries = (Array.isArray(group.entries) ? group.entries : []).flatMap((entry) => {
      if (!text(entry?.id) || !text(entry?.name) || entry.retracted_at || entry.replaced) return [];
      const built = entry.built || {};
      const cardId = typeof built.card === 'string' ? built.card : built.card?.id;
      const card = byId.get(cardId);
      const available = built.availability === 'available' && card && card.kind === 'image' && !card.retracted_at && !card.replaced && since(card.created_at || card.at, cutoff);
      const projection = fields(entry, ['id', 'name', 'device', 'state', 'note', 'status', 'gap_count']);
      if (!['gaps', 'difference', 'matches', 'unreported'].includes(projection.status)) delete projection.status;
      projection.built = { ...fields(built, ['width', 'height', 'reason']), availability: available ? 'available' : (built.availability === 'retryable' ? 'retryable' : 'unavailable'), ...(available ? { card: publicCard(card) } : {}) };
      if (entry.mockup && typeof entry.mockup === 'object') {
        projection.mockup = fields(entry.mockup, ['member', 'file', 'width', 'height', 'reason']);
        if (projection.mockup.file && (!/^docs\/plans\/[^/]+\/(?:artifacts|graphs)\/[^\\]+$/.test(projection.mockup.file) || projection.mockup.file.split('/').some((part) => !part || part === '.' || part === '..'))) delete projection.mockup.file;
        projection.mockup.availability = ['available', 'unavailable', 'retryable'].includes(entry.mockup.availability) ? entry.mockup.availability : 'unavailable';
      }
      return [projection];
    });
    return [{ key: `comparison:${group.id}`, kind: 'comparison', comparison: { ...fields(group, ['id', 'byline', 'summary']), entries }, at, seq: Number.isFinite(group.seq) ? group.seq : 0, order: Number.isFinite(group.order) ? group.order : order }];
  });
}
function groupedIds(thread) {
  return new Set((thread.comparison_groups || []).flatMap((group) => (group.entries || []).map((entry) => typeof entry.built?.card === 'string' ? entry.built.card : entry.built?.card?.id).filter(Boolean)));
}
function stripPrivateFields(snapshot) {
  for (const key of PRIVATE_KEYS) delete snapshot[key];
  if (snapshot.handoff_op?.linear_pickup) {
    const { linear_pickup, claim_sha, ...operation } = snapshot.handoff_op;
    snapshot.handoff_op = operation;
  }
}

function publicSnapshot(thread) {
  const grouped = groupedIds(thread);
  const reports = new Set((thread._comparison_results || []).map(result => result.id));
  const snapshot = { ...thread };
  stripPrivateFields(snapshot);
  if (Array.isArray(snapshot.cards)) snapshot.cards = snapshot.cards.filter(card => card.kind !== 'result' || (!reports.has(card.id) && !card._comparison_private_report)).map(card => grouped.has(card.id) ? publicCard(card) : publicRecord(card));
  if (snapshot.pinned) snapshot.pinned = Object.fromEntries(Object.entries(snapshot.pinned).map(([key, card]) => [key, grouped.has(card?.id) ? publicCard(card) : publicRecord(card)]));
  return snapshot;
}
module.exports = { rows, groupedIds, publicCard, publicRecord, publicSnapshot, stripPrivateFields, PRIVATE_KEYS };
