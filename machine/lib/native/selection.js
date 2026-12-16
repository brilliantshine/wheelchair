'use strict';

const { roles: reporters } = require('./report');
const children = ['sub-lead', 'worker', 'mapper', 'designer', ...reporters];

// Only local machine configuration can expand the scratch cohort. A thread
// cannot request a wider tool profile or override a read-only test.
function select(service, input, adapter, session, { guarded, recovery, planning, restartAttempt }) {
  const options = service.options || {};
  const { role, cli } = input;
  if (!adapter.native || input.multi_repo || guarded || recovery || planning) return null;
  const project = options.nativePilotProject && input.project_dir === options.nativePilotProject;
  const parent = service.sessions[input.started_by];
  const child = options.nativePilotChildren && children.includes(role) && parent?.transport === 'native'
    && parent.thread_id === input.thread_id;
  const direct = adapter.native.pilotLead;
  if (input.assistant || input.project_lead || input.project_lead_helper) {
    if (options.nativePilotSpecial !== true || options.nativeReadOnlyTools || !direct || restartAttempt
        || (!input.assistant && !project)) return null;
    if (input.project_lead_helper) return child && role === 'researcher' ? role : null;
    if (role !== 'lead') return null;
    return input.assistant ? 'assistant' : 'project-lead';
  }
  if (!project || !(child || (role === 'lead' && (!input.worktree || restartAttempt)))) return null;
  if (restartAttempt && (options.nativeReadOnlyTools || (!direct && options.nativeMessagingProvider === cli))) return null;
  if (options.nativeReadOnlyTools) {
    if (!direct && (options.nativeHistoryProvider !== cli || !(role === 'lead' || reporters.includes(role)))) return null;
    return reporters.includes(role) ? role : 'read';
  }
  if (!direct) {
    if (options.nativeMessagingProvider === cli && role === 'lead') return 'messaging';
    if (!Array.isArray(options.nativePilotProviders) || !options.nativePilotProviders.includes(cli)) return null;
  }
  if (direct && options.nativePilotWorkerWrites === true && role === 'worker'
      && session.created_worktree && session.codex_mode === 'sandboxed') return 'worker-write';
  return role;
}

function discovery(service) {
  const project = service.options?.nativePilotProject;
  if (!project) return {};
  if (service.options.nativeReadOnlyTools) return { native_runtime_protocol: 1 };
  const restartable = [];
  for (const owner of service.nativeOwners.owners.values()) {
    const session = service.sessions[owner.launch.name];
    if (!service.nativeOwners.matches(owner, session) || owner.restartProject !== project
        || owner.stopped || session.status !== 'ready') continue;
    const profile = select(service, { project_dir: project, role: session.role, cli: session.cli },
      require('../../../connectors').machine(session.cli), session, { restartAttempt: true });
    if (profile !== 'lead') continue;
    restartable.push({ name: session.name, instance: session.session_instance });
  }
  return { native_runtime_protocol: 1, native_restart_protocol: 1, native_restart_sessions: restartable };
}

module.exports = { select, discovery };
