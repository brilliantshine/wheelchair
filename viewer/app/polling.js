'use strict';

const POLLING_FACTS = Symbol('polling facts');

// Only public list data and derived facts survive projection. State freezes the result.
function projectThread(record) {
  const status = require('./status.js');
  const { publicSession } = require('./sessions.js');
  const { publicAside } = require('./asides.js');
  const { PRIVATE_KEYS, publicEntries, publicRecord } = require('./follow-through-publication.js');
  const omitted = new Set(['cards', 'sent', 'delivered_ids', 'context', 'pinned', 'archive', 'queues', 'sudo_index', 'uploaded_files', 'sessions', 'asides', '_assistant_notices', '_assistant_notice_episodes', '_live_restart', '_live_restart_history', '_ended_restart_identities', 'local_run_id', 'private_secret_admissions', 'private_secret_admissions_by_delivery', 'private_secret_notice_keys', ...PRIVATE_KEYS, ...require('./project-lead-attachments.js').PRIVATE_THREAD_FIELDS, ...require('./chat-comparisons.js').PRIVATE_KEYS, ...require('./completion-merges.js').privateFields, ...require('./packages.js').privateFields]);
  for (const field of require('./lead-input.js').PRIVATE_THREAD_FIELDS) omitted.add(field);
  omitted.add('pending_quota');
  const projection = Object.fromEntries(Object.entries(record).filter(([key]) => !omitted.has(key)));
  // The stored incarnation is private; list rows carry its opaque public value.
  projection.archive_incarnation = require('./archive-confirmed.js').incarnationOf(record);
  // Reserved children need their private witness for publication checks on list snapshots.
  if (record._proposal && typeof record._proposal === 'object') projection._proposal = record._proposal;
  if (Array.isArray(record.taken_back)) projection.taken_back = publicEntries(record.taken_back, record);
  projection.sessions = (record.sessions || []).map((session) => {
    const { name, role, live, ready, turn_ended, created_at } = session;
    if (!live) return { name, role, live, ready, turn_ended, created_at };
    const projected = publicRecord(require('./chat-comparisons.js').publicRecord(publicSession(session)));
    return Array.isArray(projected.queue) ? { ...projected, queue: publicEntries(projected.queue, record) } : projected;
  });
  if (Object.hasOwn(record, 'asides')) projection.asides = Array.isArray(record.asides) ? record.asides.map(publicAside) : record.asides;
  const boundary = status.doneBoundary(record);
  const progress = status.progressStage(status.activeProgress(record, boundary));
  const agent = require('./chat-comparisons.js').publicRecord(require('./agents.js').buildAgents([record], {}, [], {})[0] || null);
  if (agent) delete agent.package_items;
  const facts = {
    needs: status.collectNeeds(record), working: status.isWorking(record), done: Boolean(boundary),
    merged: status.isMerged(record), progress, postVerify: status.activePostVerify(record),
    memberCompletion: require('./package-completion.js').memberCompletion(record), agent,
    accounts: Object.fromEntries((record.sessions || []).map(s => [s.name, { account: s.account, moved_from: s.switches?.at(-1)?.from }])),
    restartLead: record.assistant || record.project_lead ? null : (record.sessions || []).filter(s => s.name === agent?.session?.name && s.role === 'lead').map(s => ({ name: s.name, eligible: require('./live-restart.js').isEligibleLead(record, s, { hub: { runningHandoffOps: new Set([record.id]) } }) }))[0] || null,
    handoff_op: Boolean(record.handoff_op),
    leadStopCheck: Boolean((record.assistant || record.project_lead) && (record.sessions || []).some(
      s => s.role === 'lead' && (s.queue?.length || record.queues?.[s.name]?.length || s._permission_stop_requested),
    )),
    projectLeadHandoffs: record.project_lead ? {
      drivingIds: Object.keys(record._project_delegations || {})
        .filter((sourceId) => require('./project-delegation.js').isActive(record, sourceId)),
      followingIds: Object.entries(record._project_follows || {})
        .filter(([, f]) => f && ['active', 'paused'].includes(f.status))
        .map(([sourceId]) => sourceId),
    } : null,
  };
  if (Object.isFrozen(record)) return { ...projection, [POLLING_FACTS]: facts };
  const detached = structuredClone({ projection, facts });
  return { ...detached.projection, [POLLING_FACTS]: detached.facts };
}
module.exports = { POLLING_FACTS, projectThread };
