'use strict';

const connectors = require('../../connectors');
const { nativeProgram } = require('../../connectors/common');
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
  const mode = input.comparison_build?.mode;
  const kind = thread.assistant ? 'assistant'
    : thread.project_lead ? (role === 'lead' ? 'project-lead' : 'project-lead-helper')
    : input.purpose === 'planning' ? 'planning'
    : ['sub-lead', 'worker', 'verifier'].includes(role) && ['standalone', 'comparison'].includes(mode) ? `${role}:${mode}`
    : role === 'lead' ? 'lead' : 'helper';
  const starts = state?.status?.native_starts;
  const available = kind === 'assistant' ? starts?.assistant : starts?.default?.[kind];
  const inherited = role !== 'lead' && parent?.transport === 'native';
  const required = role === 'lead' ? available?.required === true : inherited;
  return { kind, required, clis: Array.isArray(available?.clis) ? available.clis : [], known: Boolean(available) || (inherited && state?.reachable === true) };
}

function replacementProtocol(status, lead) {
  // A status that does not say, or no status, keeps the checks a lead without a terminal needs.
  return lead?.transport === 'native' && status?.agent_transport !== 'terminal' ? 1 : null;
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

function closeIfEnded(thread) {
  const waiting = (thread.sessions || []).filter(s => s.live && s.status === 'waiting' && s.waiting_kind === 'start_problem');
  const gated = require('./succession.js').gatedPending(thread) ? thread._gated_restart.waiting_problems || [] : [];
  const rows = [...waiting.flatMap(s => s.waiting_problems || []), ...gated];
  const cards = (thread.cards || []).filter(c => c.reason === 'start_problem' && !c.replaced && !c.retracted_at);
  const open = cards.filter(c => !c.answered);
  if (!rows.length || thread.archived) {
    for (const card of open) require('./cards').resolveCard(card, 'app', 'Wait ended');
    if (cards.at(-1)?.resolved_note === 'Dismissed') cards.at(-1).problem_signature = null;
    return null;
  }
  return { waiting, gated, rows, cards, open };
}

// Cards hold their own problem signature so a dismissal remains effective until it changes.
async function syncCard(hub, thread) {
  const state = closeIfEnded(thread);
  if (!state) return;
  const { waiting, gated, rows, cards, open } = state;
  const { addCard, resolveCard } = require('./cards');
  const unique = [...new Map(rows.map(row => [`${row.provider}\0${row.machine}`, row])).values()];
  for (const session of thread.sessions || []) if (session.waiting_kind === 'start_problem' && session.sign_in_request) require('./signin-requests').closeRequest(thread, session);
  const signature = JSON.stringify([...new Set(rows.map(r => JSON.stringify([r.provider, r.machine, r.cause])))].sort());
  if (!open.length && cards.at(-1)?.resolved_note === 'Dismissed' && cards.at(-1).problem_signature === signature) return;
  const updates = await require('./harness-update').describe(hub);
  const lastOld = unique.findLastIndex(row => row.cause === 'too_old');
  const lines = unique.map((row, index) => {
    const update = updates[`${row.machine}/${row.provider}`];
    if (update?.unmanaged) row = { ...row, managed: false };
    const name = DISPLAY_NAMES[row.provider] || row.provider;
    const prefix = `${name} on ${row.machine}`;
    const text = {
      too_old: `${prefix} is ${row.version}. Agents need ${row.minimum} or newer.${row.managed === true ? '' : ` Update ${name} on ${row.machine} yourself, then press Try again.`}`,
      missing: `${prefix} is not installed. Install it in Settings → AI providers.`,
      signed_out: `${prefix} is signed out. Sign in under Settings → AI providers → Accounts.`,
      unsupported: `Wheelchair does not support ${name} ${row.version} yet. Update Wheelchair.`,
      not_enabled: `${name} is not turned on for agents without a terminal on ${row.machine}. Choose another AI in Settings → Models.`,
    }[row.cause];
    const state = update?.request ? (update.waiting ? 'waiting' : 'updating') : update?.request_result && update?.status === 'failed' ? 'failed' : null;
    const detail = state === 'waiting' ? 'Waiting for its agents to finish' : state === 'updating' ? 'Updating…' : state === 'failed' ? update.error : null;
    const message = index === lastOld ? `${text} Or turn off Run agents without terminals in Settings → AI providers.` : text;
    return { id: Buffer.from(JSON.stringify([row.machine, row.provider])).toString('base64url'), provider: row.provider, cause: row.cause, machine: row.machine, text: message, action: row.cause === 'too_old' && row.managed === true ? 'update' : null, state, detail };
  });
  const roles = [...waiting.map(s => s.role), ...(gated.length ? ['lead'] : [])];
  const title = roles.length === 1 && roles[0] === 'lead' ? 'No AI can start the lead' : roles.length === 1 && roles[0] === 'worker' ? 'No AI can start a worker' : 'No AI can start agents';
  const fields = { title, body: lines.map(line => [line.text, line.detail].filter(Boolean).join(' ')).join('\n'), lines, problem_signature: signature };
  const card = open.shift() || addCard(thread, { kind: 'needs', reason: 'start_problem', ...fields }, { system: true });
  Object.assign(card, fields);
  for (const duplicate of open) resolveCard(duplicate, 'app', 'Replaced');
}

// A retry can end a wait without starting anything. The caller holds the thread lock.
async function closeEnded(hub, threadId) {
  const thread = await hub.thread(threadId);
  if (!(thread.cards || []).some(c => c.reason === 'start_problem' && !c.answered && !c.replaced && !c.retracted_at)) return;
  await syncCard(hub, thread);
  await hub.save(thread);
}

function press(card, input) {
  const { refusal } = require('./state');
  if (input.action === 'try-again' && (input.value === undefined || input.value === null)) return { action: 'try-again' };
  if (input.action === 'update') {
    const line = card.lines?.find(item => item.id === input.value && item.action === 'update');
    if (!line) throw refusal(422, 'That update is no longer available.');
    return { action: 'update', machine: line.machine, provider: line.provider };
  }
  throw refusal(400, 'This card takes Try again or Update.');
}

function closeForArchive(thread) {
  const { resolveCard } = require('./cards');
  for (const card of thread.cards || []) if (card.reason === 'start_problem' && !card.answered && !card.retracted_at && !card.replaced) resolveCard(card, 'app', 'Thread archived');
}

module.exports = { loginState, nativeStart, replacementProtocol, startProblem, skipNote, problemWait, syncCard, closeIfEnded, closeEnded, closeForArchive, press };
