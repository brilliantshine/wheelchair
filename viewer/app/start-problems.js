'use strict';

const connectors = require('../../connectors');
const { nativeProgram } = require('../../connectors/common');
const { primaryRepo } = require('./multi-repo');
const { DISPLAY_NAMES, PROVIDERS } = require('./providers');

// A missing observation is unknown, not evidence that the user is signed out.
function loginState(state, account) {
  const manifest = connectors.byProvider(account.provider);
  const cli = manifest?.cli;
  const obs = state?.loginObservations?.[account.id];
  if (obs && obs.cli === cli && (obs.state === 'signed_in' || obs.state === 'signed_out')) return obs.state;
  if (manifest?.login?.isolatedNamedCredentials === true && account.id !== `default-${account.provider}`
      && state?.accountInventory?.complete === true && !state.accountInventory.slots.includes(account.id)) return 'signed_out';
  return 'unknown';
}

function nativeStart(state, thread, role, input = {}) {
  const parent = (thread.sessions || []).find(session => session.name === input.started_by);
  const requiredSession = session => session?.transport === 'native' && session.native_runtime?.required === true;
  const mode = input.comparison_build?.mode;
  const kind = thread.assistant ? 'assistant'
    : thread.project_lead ? (role === 'lead' ? 'project-lead' : 'project-lead-helper')
    : input.purpose === 'planning' ? 'planning'
    : ['sub-lead', 'worker', 'verifier'].includes(role) && ['standalone', 'comparison'].includes(mode) ? `${role}:${mode}`
    : role === 'lead' ? 'lead' : 'helper';
  const project = primaryRepo(thread).path;
  const starts = state?.status?.native_starts;
  const available = kind === 'assistant' ? starts?.assistant : starts?.projects?.[project]?.[kind];
  // A lead that is waiting or never started has no transport to go by.
  const latestLead = (thread.sessions || []).findLast(session => session.role === 'lead' && (session.launch_confirmed || session.transport));
  const inherited = requiredSession(parent) || (role === 'lead' && requiredSession(latestLead));
  return { kind, required: available?.required === true || inherited, clis: Array.isArray(available?.clis) ? available.clis : [], known: Boolean(available) || (inherited && state?.reachable === true) };
}

function startProblem(state, start, provider) {
  if (!start?.required || !state || state.reachable === false) return null;
  const manifest = connectors.byProvider(provider);
  if (!manifest) return null;
  const cli = manifest.cli;
  if (start.known && !start.clis.includes(cli)) return { cause: 'not_enabled', version: null, minimum: manifest.nativeMinVersion };
  const observation = state.toolObservations?.[cli];
  if (observation === 'missing') return { cause: 'missing', version: null, minimum: manifest.nativeMinVersion };
  if (observation !== 'ready' && observation !== 'outdated') return null;
  const program = nativeProgram(manifest, state.status?.[cli]?.version);
  if (!program.version) return null;
  if (program.problem) return { cause: program.problem, version: program.version, minimum: program.minimum };
  const accounts = (start.accounts || []).filter(account => account.provider === provider && !account.paused);
  if (accounts.length && accounts.every(account => loginState(state, account) === 'signed_out')) return { cause: 'signed_out', version: program.version, minimum: program.minimum };
  return null;
}

function skipNote(problems, order, picked, { requested, own } = {}) {
  const physical = require('./agy-placement').physicalProviderFor;
  const chosen = physical(picked);
  const at = order.indexOf(picked);
  const names = [...new Set([...order.slice(0, at < 0 ? order.length : at).map(physical), requested, own].filter(Boolean))];
  return names.filter(provider => provider !== chosen && problems[provider]).map(provider => {
    const problem = problems[provider];
    const why = { missing: 'is not installed', not_enabled: 'is not enabled for agents without a terminal', too_old: `${problem.version} is too old`, unsupported: `${problem.version} is not supported`, signed_out: 'is signed out' }[problem.cause];
    return `${DISPLAY_NAMES[provider]} skipped: ${why}. Using ${PROVIDERS[chosen].label}.`;
  }).join(' ');
}

function problemWait(problems, entries, machine, state, until, reset) {
  const physical = require('./agy-placement').physicalProviderFor;
  const rows = [...new Set(entries.map(physical))].filter(provider => problems[provider]).map(provider => ({
    provider, machine, ...problems[provider], managed: state?.harnesses?.[provider]?.managed ?? null,
  }));
  if (!rows.length) return null;
  const row = rows[0];
  const label = DISPLAY_NAMES[row.provider];
  const why = { missing: 'is not installed', not_enabled: 'is not enabled for agents without a terminal', too_old: 'is too old', unsupported: 'is not supported', signed_out: 'is signed out' }[row.cause];
  const when = reset && new Date(reset.at);
  const date = when && `${when.getDate()} ${when.toLocaleString('en-GB', { month: 'short' })}, ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
  return { kind: 'start_problem', problems: rows, provider: row.provider, until, reason: `Waiting: ${label} on ${machine} ${why}.${reset ? ` ${PROVIDERS[reset.provider].label} has room again ${date}.` : ''}` };
}

module.exports = { loginState, nativeStart, startProblem, skipNote, problemWait };
