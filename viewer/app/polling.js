'use strict';

const POLLING_FACTS = Symbol('polling facts');

// Only public list data and derived facts survive projection. State freezes the result.
function projectThread(record) {
  const status = require('./status.js');
  const { publicSession } = require('./sessions.js');
  const { publicAside } = require('./asides.js');
  const omitted = new Set(['cards', 'sent', 'delivered_ids', 'context', 'pinned', 'archive', 'queues', 'sudo_index', 'uploaded_files', 'sessions', 'asides', '_assistant_notices', '_assistant_notice_episodes', '_live_restart', '_live_restart_history', '_ended_restart_identities', 'local_run_id', 'private_secret_admissions', 'private_secret_admissions_by_delivery', 'private_secret_notice_keys', ...require('./completion-merges.js').privateFields, ...require('./packages.js').privateFields]);
  for (const field of require('./lead-input.js').PRIVATE_THREAD_FIELDS) omitted.add(field);
  const projection = Object.fromEntries(Object.entries(record).filter(([key]) => !omitted.has(key)));
  projection.sessions = (record.sessions || []).map(s => s.live ? publicSession(s) : ({ name: s.name, role: s.role, live: s.live, ready: s.ready, turn_ended: s.turn_ended, created_at: s.created_at }));
  if (Object.hasOwn(record, 'asides')) projection.asides = Array.isArray(record.asides) ? record.asides.map(publicAside) : record.asides;
  const boundary = status.doneBoundary(record);
  const progress = status.progressStage(status.activeProgress(record, boundary));
  const agent = require('./agents.js').buildAgents([record], {}, [], {})[0] || null;
  if (agent) delete agent.package_items;
  const facts = {
    needs: status.collectNeeds(record), working: status.isWorking(record), done: Boolean(boundary),
    merged: status.isMerged(record), progress, postVerify: status.activePostVerify(record),
    memberCompletion: require('./package-completion.js').memberCompletion(record), agent,
    accounts: Object.fromEntries((record.sessions || []).map(s => [s.name, { account: s.account, moved_from: s.switches?.at(-1)?.from }])),
    restartLead: (record.sessions || []).filter(s => s.role === 'lead').sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).map(s => ({ name: s.name, eligible: require('./live-restart.js').isEligibleLead(record, s, { hub: { runningHandoffOps: new Set([record.id]) } }) }))[0] || null,
    handoff_op: Boolean(record.handoff_op),
    leadStopCheck: Boolean((record.assistant || record.project_lead) && (record.sessions || []).some(
      s => s.role === 'lead' && (s.queue?.length || record.queues?.[s.name]?.length || s._permission_stop_requested),
    )),
  };
  if (Object.isFrozen(record)) return { ...projection, [POLLING_FACTS]: facts };
  const detached = structuredClone({ projection, facts });
  return { ...detached.projection, [POLLING_FACTS]: detached.facts };
}
module.exports = { POLLING_FACTS, projectThread };
