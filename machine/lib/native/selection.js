'use strict';

const { identity, matches: matchesBranch } = require('../thread-branch');

const { roles: reporters } = require('./report');
const path = require('node:path');
const children = ['sub-lead', 'worker', 'mapper', 'designer', ...reporters];

// Each launch belongs to one exact project. A list of separate projects
// never grants permission to combine them into a multi-repository workspace.
function enrolled(options, project) {
  const scope = options?.nativePilotProject;
  return typeof project === 'string' && !!project && (options?.nativeEveryProject
    ? path.isAbsolute(project) : Array.isArray(scope) ? scope.includes(project) : scope === project);
}

function machineEnrolled(service) {
  if (service.config?.agent_transport === 'terminal') return false;
  const scope = service.options?.nativePilotProject;
  const project = service.options?.nativeEveryProject ? path.resolve('/wheelchair-project')
    : Array.isArray(scope) ? scope[0] : scope;
  return enrolled(service.options, project);
}

function commandAccess(options, facts) {
  const connectors = require('../../../connectors');
  const provider = connectors.manifest(facts.cli);
  if (!provider || facts.permission_mode !== 'bypass' || options.nativeReadOnlyTools
      || facts.assistant || facts.project_lead || facts.project_lead_helper
      || !enrolled(options, facts.project) || (!options.nativeEveryProject
        && (!Array.isArray(options.nativeShellProjects) || !options.nativeShellProjects.includes(facts.project)))
      || (provider.capabilities.sandbox && connectors.machine(facts.cli).sandboxed(facts))) return null;
  return connectors.machine(facts.cli).terminalAccess?.(facts.role) === 'read' ? 'read' : 'full';
}

function ownAccess(options, facts) {
  return facts.project_lead_helper && facts.role === 'researcher' ? 'helper' : commandAccess(options, facts);
}

function commandFacts(input) {
  const { role, cli, permission_mode, codex_mode, assistant, project_lead, project_lead_helper } = input;
  return { role, cli, permission_mode, codex_mode, assistant, project_lead, project_lead_helper, project: input.project_dir };
}

// The project this session or its saved owner recorded, never a guess from the options.
function recordedProject(service, parent) {
  if (parent.native_project) return parent.native_project;
  // Earlier leads persisted their scope on the owner. Never guess which
  // project an older unbound helper belongs to from a list.
  const owner = service.nativeOwners?.owners.get(parent.name);
  if (owner?.restartProject && service.nativeOwners.matches(owner, parent)) return owner.restartProject;
  return null;
}
function sessionProject(service, parent) {
  const recorded = recordedProject(service, parent);
  if (recorded) return recorded;
  const scope = service.options?.nativePilotProject;
  return typeof scope === 'string' ? scope : null;
}

function changedProject(service, input) {
  if (input.assistant && input.restart_attempt) return Object.values(service.sessions || {}).some(s =>
    s?.role === 'lead' && s.thread_id === input.thread_id && s.transport === 'native' && !s.assistant);
  const parent = service.sessions?.[input.started_by];
  if (parent?.transport === 'native' && parent.thread_id === input.thread_id
      && sessionProject(service, parent) !== input.project_dir) return true;
  return input.restart_attempt && Object.values(service.sessions || {}).some(s =>
    s?.role === 'lead' && s.thread_id === input.thread_id && s.transport === 'native'
    && sessionProject(service, s) !== input.project_dir);
}

function matchesSpecialSource(service, owner, session, kind, project) {
  return owner.restartSpecial === kind && service.nativeOwners.matches(owner, session)
    && session.role === 'lead' && !session.project_lead_helper
    && (kind === 'assistant' ? session.assistant && !session.project_lead
      : kind === 'project-lead' && session.project_lead && !session.assistant
        && (owner.restartProject || session.native_project) === project && session.native_project === project);
}

// A multi-repository restart reuses the exact lead workspace. Bind the
// ordered group and branch at launch, independently of later hub settings.
function workspace(input) {
  const group = input.multi_repo;
  if (!group || !Array.isArray(group.repos) || group.repos.some(r => !r?.alias || !r.path) || !input.worktree || !input.branch) return null;
  return require('./journal').digest([group.id, group.primary, group.repos.map(r => [r.alias, r.path]),
    input.worktree, identity(input.branch, input.thread_id)]);
}

function checkRestart(service, input) {
  // Special leads use their own project identity checks, not a thread workspace.
  if (input.assistant || input.project_lead) return;
  const owners = service.nativeOwners;
  const leads = [...owners.owners.values()].filter(owner => owner.thread === input.thread_id
    && owner.role === 'lead' && owner.restartWorkspace);
  if (!leads.length && !input.multi_repo) return;
  const key = workspace(input);
  const terminal = Object.values(service.sessions || {}).some(session => session.role === 'lead'
    && session.thread_id === input.thread_id && session.transport !== 'native'
    && !session.assistant && !session.project_lead && workspace(session) === key
    && session.multi_repo?.repos?.some(repo => repo.alias === session.multi_repo.primary && repo.path === input.project_dir));
  if (!key || !(terminal || leads.some(owner => owner.restartWorkspace === key && owner.restartProject === input.project_dir
      && owners.matches(owner, service.sessions[owner.launch.name])))) {
    throw Object.assign(Error('native restart workspace changed'), { status: 409 });
  }
}

// Native grants cover a set of repositories, not the branches their work starts
// from. Compares two member lists, or two whole groups, by that identity only.
function sameRepositories(a, b) {
  const members = list => Array.isArray(list) ? list.map(m => [m?.alias, m?.path]) : list;
  const key = value => value && !Array.isArray(value)
    ? [value.id, value.primary, members(value.repos)] : members(value);
  return require('node:util').isDeepStrictEqual(key(a), key(b));
}

function groupBinding(options, session, parent) {
  const group = session?.multi_repo;
  if (!group) return !parent?.multi_repo;
  const { primary, repos } = group;
  if (!options.nativePilotPlanning || !Array.isArray(repos) || !repos.length
      || !repos.some(r => r.alias === primary && enrolled(options, r.path))
      || (options.nativePilotMembers && !sameRepositories(options.nativePilotMembers, repos))
      || (parent && !sameRepositories(group, parent.multi_repo))) return false;
  const valid = record => {
    if (!record.worktree) return !record.repos && !record.primary_worktree;
    return record.primary_worktree === path.join(record.worktree, primary)
      && Object.keys(record.repos || {}).length === repos.length
      && repos.every(r => record.repos[r.alias]?.path === r.path
        && record.repos[r.alias].worktree === path.join(record.worktree, r.alias));
  };
  return valid(session) && (!parent || valid(parent));
}

// Only the machine operator can enable execution for a stream or ACP worker or verifier.
// The complete member list is checked below before a grouped launch.
function canCheck(options, input) {
  const verifier = input.role === 'verifier' && !!input.comparison_report?.revision;
  const worker = input.role === 'worker' && options.nativePilotWorkerWrites === true
    && !!input.comparison_report?.task && !!input.comparison_report?.acceptance_id;
  return (verifier || worker) && !input.comparison_capture_grant
    && groupBinding(options, { multi_repo: input.multi_repo })
    && input.comparison_build?.mode === 'comparison'
    && require('./check').enabled(options.nativePilotSandbox);
}

function canCoordinate(options, input) {
  // Replacement grants are validated against stopped sessions in startNamed.
  // select also requires the resulting sources and exact grant before admission.
  return input.role === 'sub-lead'
    && ['comparison', 'standalone'].includes(input.comparison_build?.mode) && !!options.nativePilotDocuments
    && options.nativePilotWorkerWrites === true && options.nativePilotBuildMerges === true;
}

async function matchesCheckout(project, cwd, expectedBranch, { detached = false } = {}) {
  const exec = require('node:util').promisify(require('node:child_process').execFile);
  const { realpath } = require('node:fs/promises');
  const git = async (cwd, ...args) => (await exec('git', args, { cwd, timeout: 3000 })).stdout.trim();
  const common = async dir => realpath(await git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  const [root, branch, repo, source] = await Promise.all([git(cwd, 'rev-parse', '--show-toplevel'),
    git(cwd, 'branch', '--show-current'), common(cwd), common(project)]);
  return (detached || branch === expectedBranch)
    && repo === source && await realpath(root) === await realpath(cwd);
}

function isStopped(service, s) {
  if (s.status === 'stopped') return true;
  if (s.transport !== 'native') {
    const live = service.liveTmux?.();
    return live instanceof Set && !live.has(s.name);
  }
  if (!service.nativeOwners) return false;
  const owner = service.nativeOwners.owners.get(s.name);
  if (!service.nativeOwners.matches(owner, s)) return false;
  if (owner.stopped) return true;
  try { return service.nativeOwners.saved(owner).process === 'stopped'; } catch { return false; }
}

// A dead lead restarts through the ordinary session API. There is no live
// runner to fence and no succession attempt. Require the saved checkout.
async function stoppedLeadRestart(service, input, session) {
  if (input.role !== 'lead' || !input.worktree || input.restart_attempt || input.started_by
      || input.assistant || input.project_lead || input.project_lead_helper
      || !enrolled(service.options, input.project_dir) || !matchesBranch(session.branch, input.thread_id)
      || session.worktree !== input.worktree || session.branch !== input.branch) return false;
  const group = input.multi_repo;
  if (group && (!Array.isArray(group.repos) || !group.repos.some(r => r?.alias === group.primary && r.path === input.project_dir)
      || !groupBinding(service.options, session, { ...session, multi_repo: group }))) return false;
  const matches = () => {
    const leads = Object.values(service.sessions).filter(s => s.role === 'lead' && s.thread_id === input.thread_id);
    return leads.length > 0 && leads.every(s => isStopped(service, s) && (group ? groupBinding(service.options, session, s) : !s.multi_repo)
      && !s.assistant && !s.project_lead
      && (s.transport !== 'native' || sessionProject(service, s) === input.project_dir))
      && (group ? leads.includes(session) : leads.some(s => s.worktree === session.worktree && s.branch === session.branch));
  };
  if (!matches()) return false;
  if (!group) return await matchesCheckout(input.project_dir, session.worktree, session.branch).catch(() => false) && matches();
  return !session.worktree_removed && (await Promise.all(Object.values(session.repos).map(m => !m.worktree_removed && m.branch === session.branch
    && matchesCheckout(m.path, m.worktree, m.branch).catch(() => false)))).every(Boolean) && matches();
}

// Only local machine configuration can expand the scratch cohort. A thread
// cannot request a wider tool profile or override a read-only test.
function select(service, input, adapter, session, { guarded, recovery, planning, restartAttempt, stoppedRestart }) {
  const options = service.options || {};
  const { role, cli } = input;
  if (!adapter.native || (recovery && (!guarded || role !== 'verifier'))) return null;
  const project = enrolled(options, input.project_dir);
  const parent = service.sessions[input.started_by];
  const child = options.nativePilotChildren === true && children.includes(role) && parent?.transport === 'native'
    && parent.thread_id === input.thread_id;
  if (changedProject(service, input)) return null;
  const direct = adapter.native.pilotLead;
  const selected = Array.isArray(options.nativePilotProviders) && options.nativePilotProviders.includes(cli);
  const grant = commandAccess(options, commandFacts(input));
  if (grant && child && parent.status === 'stopped') return null;
  const isolated = guarded && selected && canCheck(options, input);
  const coordinator = guarded && selected && canCoordinate(options, input);
  if (grant && child && !planning && !guarded) {
    if (!session.started_by_instance || session.started_by_instance !== parent.session_instance) return null;
    if (['worker', 'verifier'].includes(role) && parent.role === 'sub-lead' && parent.comparison_build) return null;
    if (['sub-lead', 'mapper', 'designer', 'reviewer', 'researcher'].includes(role)
        && (session.worktree !== parent.worktree || session.branch !== parent.branch)) return null;
  }
  const readerMode = require('./snapshot').modes.get(role);
  const reader = !direct && selected && project && child && !guarded && !planning && !options.nativeReadOnlyTools
    && options.nativePilotPlanning === true && readerMode
    && (!readerMode.endsWith('-docs-reader') || options.nativePilotDocuments)
    && parent.role === 'lead'
    && !parent.project_lead && !parent.assistant && !input.project_lead_helper
    && !input.assistant && !input.project_lead && session.worktree && session.worktree === parent.worktree
    && session.branch && session.branch === parent.branch && session.started_by_instance
    && session.started_by_instance === parent.session_instance;
  if (input.assistant || input.project_lead || input.project_lead_helper) {
    if (guarded || planning) return null;
    if (options.nativePilotSpecial !== true || options.nativeReadOnlyTools || !(direct || selected)
        || (!input.assistant && !project)) return null;
    if (input.multi_repo && (input.assistant || !Array.isArray(input.multi_repo.repos)
        || !input.multi_repo.repos.some(repo => repo.alias === input.multi_repo.primary && repo.path === input.project_dir)
        || (input.project_lead_helper && !sameRepositories(input.multi_repo, parent?.multi_repo)))) return null;
    const kind = input.assistant ? 'assistant' : 'project-lead';
    // Replacement selection runs after the old lead's stop is confirmed.
    if (restartAttempt && (input.project_lead_helper || (input.assistant && input.project_lead)
        || !([...(service.nativeOwners?.owners.values() || [])].some(owner => {
          const source = service.sessions[owner.launch.name];
          return source?.thread_id === input.thread_id
            && matchesSpecialSource(service, owner, source, kind, input.project_dir);
        }) || Object.values(service.sessions).some(source => source.role === 'lead'
          && source.thread_id === input.thread_id && source.transport !== 'native' && !source.project_lead_helper
          && (kind === 'assistant' ? source.assistant && !source.project_lead
            : source.project_lead && !source.assistant && source.project_dir === input.project_dir))))) return null;
    if (input.project_lead_helper) return child && role === 'researcher' ? role : null;
    if (role !== 'lead') return null;
    return kind;
  }
  if (input.multi_repo) {
    const { primary, repos } = input.multi_repo;
    const helper = child && ['mapper', 'designer', 'reviewer', 'researcher'].includes(role)
      && (role !== 'researcher' || parent.role !== 'sub-lead' || grant)
      && session.worktree === parent.worktree && session.branch === parent.branch
      && session.started_by_instance && session.started_by_instance === parent.session_instance;
    if (child && !guarded && ['mapper', 'designer', 'reviewer', 'researcher'].includes(role) && !helper) return null;
    const streamLead = role === 'lead' && selected && !guarded && !planning && !options.nativeReadOnlyTools
      && !input.started_by && session.worktree && session.branch && session.multi_repo
      && groupBinding(options, session)
      && typeof session.worktree === 'string' && Array.isArray(repos) && Object.keys(session.repos || {}).length === repos.length
      && require('./documents').workspace(options, session, session);
    if ((!direct && !streamLead && !coordinator && !isolated && !grant && !reader && !(planning && selected)) || !project || !options.nativePilotPlanning
        || (restartAttempt && !workspace(input)) || input.assistant || input.project_lead || input.project_lead_helper
        || !Array.isArray(repos) || !repos.some(r => r.alias === primary && r.path === input.project_dir)
        || !groupBinding(options, { ...session, multi_repo: input.multi_repo }, child ? parent : undefined)
        || (session.multi_repo && !groupBinding(options, session, { ...session, multi_repo: input.multi_repo }))
        || (!child && role !== 'lead')) return null;
  } else if (!groupBinding(options, session, parent)) return null;
  if (reader) return readerMode;
  if (guarded) {
    if ((!direct && !coordinator && !isolated && !(selected && grant && ['worker', 'verifier'].includes(role))) || !project || !child || options.nativePilotBuilds !== true || options.nativeReadOnlyTools
        || planning || !input.comparison_build
        || !session.started_by_instance || session.started_by_instance !== parent.session_instance) return null;
    if (input.comparison_capture_grant && (role !== 'sub-lead' || !session.comparison_capture_sources?.length
        || !require('node:util').isDeepStrictEqual(input.comparison_capture_grant, session.comparison_capture_grant))) return null;
    if (role === 'verifier' && session.created_worktree && session.worktree !== parent.worktree
        && parent.role === 'sub-lead' && parent.comparison_launch === 'started'
        && (input.comparison_build.mode === 'comparison' ? input.comparison_report?.revision : input.comparison_build.mode === 'standalone' && !input.comparison_report && grant)
        && require('node:util').isDeepStrictEqual(input.comparison_build, parent.comparison_build))
      return 'verifier';
    if (role === 'worker' && options.nativePilotWorkerWrites === true && (session.created_worktree || session.replaced_checkout === true)
        && session.worktree !== parent.worktree
        && (!grant || (session.branch && (!input.branch || session.branch === input.branch)))
        && parent.role === 'sub-lead' && parent.comparison_launch === 'started'
        && (input.comparison_build.mode === 'comparison' ? input.comparison_report?.task && input.comparison_report.acceptance_id : input.comparison_build.mode === 'standalone' && !input.comparison_report && grant)
        && require('node:util').isDeepStrictEqual(input.comparison_build, parent.comparison_build)) return input.comparison_build.mode === 'comparison' ? 'build-worker' : 'worker';
    return role === 'sub-lead' && parent.role === 'lead' && !parent.assistant && !parent.project_lead
      && session.worktree === parent.worktree && (!grant || session.branch === parent.branch) && !input.comparison_report
      && (input.comparison_build.mode !== 'standalone' || grant || direct) ? role : null;
  }
  if (planning) {
    return (direct || selected) && project && child && role === 'sub-lead' && parent.role === 'lead'
      && !input.assistant && !input.project_lead && !input.project_lead_helper
      && !parent.assistant && !parent.project_lead && session.created_worktree && input.purpose === 'planning' && !options.nativeReadOnlyTools
      && options.nativePilotPlanning === true ? 'planning' : null;
  }
  if (!project || !(child || (role === 'lead' && (!input.worktree || restartAttempt || stoppedRestart)))) return null;
  if (restartAttempt && (options.nativeReadOnlyTools || (!direct && options.nativeMessagingProvider === cli))) return null;
  if (options.nativeReadOnlyTools) {
    if (!direct && (options.nativeHistoryProvider !== cli || !(role === 'lead' || reporters.includes(role)))) return null;
    return reporters.includes(role) ? role : 'read';
  }
  if (!direct) {
    if (options.nativeMessagingProvider === cli && role === 'lead') return 'messaging';
    if (!selected) return null;
  }
  if (grant && role === 'worker' && options.nativePilotWorkerWrites) return (session.created_worktree || session.replaced_checkout === true)
    && session.worktree !== parent?.worktree && session.branch && (!input.branch || session.branch === input.branch) ? 'worker' : null;
  if (grant && role === 'verifier') return session.created_worktree && session.worktree !== parent?.worktree ? 'verifier' : null;
  if (direct && options.nativePilotWorkerWrites === true && role === 'worker'
      && session.created_worktree) return 'worker-write';
  return role;
}

// Refusal narrows launch eligibility. It cannot enroll a project or grant
// a role. Keep native descendants covered even if a request loses its path.
function required(service, input) {
  const options = service.options || {};
  const parent = service.sessions?.[input.started_by];
  // Keep a native-only family pinned even after the operator has stopped
  // enrolling new projects. A pin cannot grant any launch permissions.
  if (parent?.transport === 'native' && parent.thread_id === input.thread_id
      && parent.native_runtime?.required === true) return true;
  if (options.nativeRequired !== true || (!options.nativeEveryProject && !options.nativePilotProject)) return false;
  return enrolled(options, input.project_dir)
    || (input.assistant === true && options.nativePilotSpecial === true)
    || (parent?.transport === 'native' && parent.thread_id === input.thread_id);
}

// Explicit startup options retain the pilot's optional native fallback.
function transport(service, input) {
  if (input.role === 'lead' && input.project_lead && input.multi_repo) return 'terminal';
  if (service.nativeStartupOptions) return required(service, input) ? 'native' : 'auto';
  if (input.role === 'lead') return service.config?.agent_transport === 'terminal' ? 'terminal' : 'native';
  const parent = service.sessions?.[input.started_by];
  return parent && parent.thread_id === input.thread_id && parent.transport === 'native' ? 'native' : 'terminal';
}

// Settings-only admission for a fresh start. Request identity and grants are
// checked separately by preflight and select.
function availableFor(options, { project, kind, cli, input }) {
  const connectors = require('../../../connectors');
  const manifest = connectors.manifest(cli);
  const adapter = manifest && connectors.machine(cli);
  if (!adapter?.native) return false;
  const direct = adapter.native.pilotLead;
  const selected = Array.isArray(options.nativePilotProviders) && options.nativePilotProviders.includes(cli);
  const special = ['assistant', 'project-lead', 'project-lead-helper'].includes(kind);
  const [role, mode] = kind.split(':');
  const child = ['helper', 'planning', 'project-lead-helper', 'sub-lead', 'worker', 'verifier'].includes(role);
  if ((special && !options.nativePilotSpecial) || (kind !== 'assistant' && !enrolled(options, project))
      || (!direct && !selected && options.nativeHistoryProvider !== cli && options.nativeMessagingProvider !== cli)
      || (child && options.nativePilotChildren !== true)
      || (kind === 'planning' && (!options.nativePilotPlanning || !(direct || selected)))) return false;
  if (mode) {
    const grant = commandAccess(options, commandFacts(input));
    if (!options.nativePilotBuilds || !options.nativePilotChildren || options.nativeReadOnlyTools
        || (role === 'worker' && !options.nativePilotWorkerWrites)
        || (!direct && mode === 'standalone' && role === 'sub-lead' && !grant)
        || (!direct && !(selected && (canCoordinate(options, input) || canCheck(options, input)
          || (['worker', 'verifier'].includes(role) && grant))))) return false;
  }
  return true;
}


function availability(options, { project, kind, cli }) {
  const [role, mode] = kind.split(':');
  const input = { cli, role, project_dir: project, permission_mode: 'bypass', comparison_build: mode ? { mode } : undefined,
    comparison_report: role === 'worker' ? { task: 'task', acceptance_id: 'acceptance' } : { revision: 'revision' } };
  return availableFor(options, { project, kind, cli, input });
}

function starts(service) {
  const scope = service.options?.nativePilotProject;
  const project = service.options?.nativeEveryProject ? path.resolve('/wheelchair-project')
    : Array.isArray(scope) ? scope[0] : scope;
  const kinds = ['lead', 'helper', 'planning', 'sub-lead:comparison', 'sub-lead:standalone',
    'worker:comparison', 'worker:standalone', 'verifier:comparison', 'verifier:standalone', 'project-lead', 'project-lead-helper'];
  const entry = kind => {
    const input = { project_dir: project, role: kind === 'assistant' || kind === 'project-lead' ? 'lead' : kind.split(':')[0], assistant: kind === 'assistant' };
    const requiredStart = service.nativeStartupOptions ? required(service, input)
      : service.config?.agent_transport !== 'terminal';
    return { required: requiredStart, clis: require('../../../connectors').list().map(m => m.cli).filter(cli => availability(service.options, { project, kind, cli })) };
  };
  return { native_starts: { default: Object.fromEntries(kinds.map(kind => [kind, entry(kind)])), assistant: entry('assistant') } };
}

// Reject known capability mismatches before provisioning an account, a
// branch or a detached checkout. This is only an early refusal. Selection
// still validates the actual checkout and parent immediately before launch.
function preflight(service, input, adapter, choice = transport(service, input)) {
  if (changedProject(service, input)) throw Object.assign(Error('native project changed'), { status: 409 });
  const protocol = input.required_native_protocol;
  if (choice === 'terminal' && protocol !== undefined) throw Object.assign(Error('required native launch unavailable'), { status: 409 });
  if (protocol === undefined && choice !== 'native') return;
  const options = service.options || {};
  const parent = service.sessions?.[input.started_by];
  if (parent && input.role !== 'lead' && parent.transport !== 'native')
    throw Object.assign(Error('required native launch unavailable'), { status: 409 });
  const build = input.comparison_build;
  const kind = input.assistant ? 'assistant' : input.project_lead_helper ? 'project-lead-helper' : input.project_lead ? 'project-lead'
    : input.purpose === 'planning' ? 'planning' : build ? `${input.role}:${build.mode}` : input.role === 'lead' ? 'lead' : 'helper';
  if ((protocol !== undefined && protocol !== 1) || !adapter.native
      || !availableFor(options, { project: input.project_dir, kind, cli: input.cli, input })) {
    throw Object.assign(Error('required native launch unavailable'), { status: 409 });
  }
}

function discovery(service) {
  if (!service.options?.nativeEveryProject && (!service.options?.nativePilotProject || (Array.isArray(service.options.nativePilotProject) && !service.options.nativePilotProject.length))) return {};
  if (service.options.nativeReadOnlyTools) return { ...starts(service), native_runtime_protocol: 1 };
  const restartable = [];
  for (const owner of service.nativeOwners.owners.values()) {
    const session = service.sessions[owner.launch.name];
    if (!service.nativeOwners.matches(owner, session) || owner.stopped || session.status !== 'ready'
        || session.native_initial_pending) continue;
    const kind = owner.restartSpecial;
    const project = kind === 'project-lead' ? owner.restartProject || session.native_project : owner.restartProject;
    if (kind) {
      if (!matchesSpecialSource(service, owner, session, kind, project)
          || (kind === 'project-lead' && !enrolled(service.options, project))) continue;
    } else if (!enrolled(service.options, project) || session.assistant || session.project_lead || session.project_lead_helper
        || (session.native_project && session.native_project !== project)) continue;
    if ((session.multi_repo || owner.restartWorkspace)
        && (!owner.restartWorkspace || owner.restartWorkspace !== workspace(session))) continue;
    const profile = select(service, { project_dir: project, thread_id: session.thread_id, role: session.role, cli: session.cli,
      multi_repo: session.multi_repo, worktree: session.worktree, branch: session.branch, required_native_protocol: 1,
      assistant: kind === 'assistant', project_lead: kind === 'project-lead', restart_attempt: kind ? 'discovery' : undefined,
      permission_mode: session.permission_mode, codex_mode: session.codex_mode },
      require('../../../connectors').machine(session.cli), session, { restartAttempt: true });
    if (profile !== (kind || 'lead')) continue;
    restartable.push({ name: session.name, instance: session.session_instance });
  }
  return { ...starts(service), native_runtime_protocol: 1, native_restart_protocol: 1, native_restart_sessions: restartable };
}

// Installed services enroll every project and support every native connector.
const INSTALLED = Object.freeze({
  nativeEveryProject: true, nativeRequired: true, nativePilotChildren: true,
  nativePilotPlanning: true, nativePilotSpecial: true, nativePilotBuilds: true,
  nativePilotWorkerWrites: true, nativePilotBuildMerges: true,
  nativePilotDocuments: '@thread',
  nativePilotProviders: require('../../../connectors').list()
    .filter(m => require('../../../connectors').machine(m.cli).native).map(m => m.cli),
});

function configured(_policy, options) {
  return Object.keys(options).some(key => key.startsWith('native'))
    ? options : { ...options, ...INSTALLED };
}

// Parse only local startup options. Never coerce strings with Boolean(),
// which would enable a role or write permission for the value "false".
function startup(options) {
  const flags = ['nativeRequired', 'nativePilotBuildMerges', 'nativePilotBuilds', 'nativePilotPlanning', 'nativePilotChildren', 'nativePilotSpecial', 'nativePilotWorkerWrites', 'nativeReadOnlyTools'];
  for (const [key, value] of Object.entries(options)) {
    if (!key.startsWith('native')) continue;
    if (flags.includes(key) && ['true', 'false'].includes(value)) {
      options[key] = value === 'true';
      continue;
    }
    if (key === 'nativeShellProjects' && Array.isArray(value)) continue;
    if (key === 'nativePilotSandbox' && require('./check').enabled(value)) continue;
    if (key === 'nativePilotDocuments' && typeof value === 'string' && (value === '@thread' || /^[a-z0-9][a-z0-9-]*$/.test(value))) continue;
    if (key === 'nativePilotMembers') {
      let members;
      try { members = JSON.parse(value); } catch { /* invalid option below */ }
      if (Array.isArray(members) && members.length > 1 && members.every(m =>
        typeof m?.alias === 'string' && m.alias && typeof m.path === 'string' && path.isAbsolute(m.path))) {
        options[key] = members.map(m => ({ alias: m.alias, path: path.resolve(m.path) }));
        continue;
      }
    }
    if (key === 'nativePilotProject' && typeof value === 'string' && value.startsWith('[')) {
      let projects;
      try { projects = JSON.parse(value); } catch { /* invalid option below */ }
      if (!Array.isArray(projects) || !projects.length || !projects.every(item =>
        typeof item === 'string' && path.isAbsolute(item) && !item.includes('\0'))) throw Error('Invalid machine option --' + key);
      const paths = projects.map(item => path.resolve(item));
      if (new Set(paths).size !== paths.length) throw Error('Duplicate native project');
      options[key] = paths;
      continue;
    }
    if (key === 'nativePilotProject' && value && path.isAbsolute(value)) {
      options[key] = path.resolve(value);
      continue;
    }
    if (['nativePilotProviders', 'nativeHistoryProvider', 'nativeMessagingProvider'].includes(key) && value) {
      const names = key === 'nativePilotProviders' ? value.split(',') : [value];
      const connectors = require('../../../connectors');
      if (names.every(cli => connectors.manifest(cli) && connectors.machine(cli).native)) {
        if (key === 'nativePilotProviders') options[key] = [...new Set(names)];
        continue;
      }
    }
    throw Error('Invalid machine option --' + key);
  }
  if (!options.nativePilotProject && Object.keys(options).some(key => key.startsWith('native') && options[key]))
    throw Error('Native pilot requires --nativePilotProject');
  if (options.nativePilotSandbox && (!options.nativePilotBuilds || !options.nativePilotProviders?.length))
    throw Error('Native sandbox requires builds and an explicit provider list');
  if (options.nativePilotMembers && !options.nativePilotPlanning)
    throw Error('Native pilot members require native planning');
  if ((options.nativePilotPlanning || options.nativePilotBuilds || options.nativePilotDocuments) && (!options.nativePilotChildren || options.nativeReadOnlyTools))
    throw Error('Planning, document and build pilots require native children and unrestricted lead tools');
  if (options.nativePilotBuildMerges && (!options.nativePilotBuilds || !options.nativePilotWorkerWrites))
    throw Error('Worker merges require native builds and writable workers');
  if (options.nativePilotWorkerWrites && (!options.nativePilotChildren || options.nativeReadOnlyTools))
    throw Error('Writable workers require native children and unrestricted tool profiles');
  return options;
}

module.exports = { INSTALLED, availability, starts, commandAccess, ownAccess, groupBinding, matchesCheckout, isStopped, stoppedLeadRestart, configured, enrolled, machineEnrolled, recordedProject, sessionProject, select, required, transport, preflight, discovery, startup, workspace, checkRestart, sameRepositories };
