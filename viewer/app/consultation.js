'use strict';

const crypto = require('node:crypto');
const { appError } = require('./state.js');
const settings = require('./settings.js');
const projectLead = require('./project-lead.js');
const { requestJson } = require('./machine-client.js');

const MAX_QUESTION_BYTES = 16 * 1024;

function latestLead(thread) {
  return (thread.sessions || []).map((session, index) => ({ session, index }))
    .filter(item => item.session.role === 'lead' && item.session.live && !['waiting', 'pending'].includes(item.session.status))
    .sort((a, b) => (b.session.created_at || '').localeCompare(a.session.created_at || '') || b.index - a.index)[0]?.session;
}
function finish(hub, request, result) {
  if (!hub.consultations.delete(request.id)) return false;
  clearTimeout(request.timer);
  request.resolve(result);
  return true;
}
function eligible(hub, request, value) {
  return value.assistant === 'on' && (!request.target || !projectLead.eligibility(request.target, value, request.canonical, hub.removingProjects));
}
function settingsChanged(hub, value) {
  hub.consultationSettingsEpoch = (hub.consultationSettingsEpoch || 0) + 1;
  for (const request of hub.consultations.values()) if (!request.target || !eligible(hub, request, value)) finish(hub, request, { status: 'unavailable' });
}
function projectRemoving(hub, key) {
  if (!hub.consultations) return;
  for (const request of hub.consultations.values()) {
    if (request.target && settings.projectKey(request.canonical, request.target.project) === key) finish(hub, request, { status: 'unavailable' });
  }
}
function threadChanged(hub, thread) {
  for (const request of hub.consultations.values()) {
    if (thread.id === request.target?.id && latestLead(thread)?.name !== request.lead) finish(hub, request, { status: 'unavailable' });
    if (thread.id === request.source && thread.sessions.filter(s => s.live && s.role === 'lead').at(-1)?.name !== request.assistant) finish(hub, request, { status: 'unavailable' });
  }
}
async function caller(hub, input, machine, kind) {
  if (!machine) throw appError(403, 'machine identity required');
  const threads = await hub.pollingThreads();
  const source = threads.find(t => t[kind] && (kind === 'project_lead' ? latestLead(t) : t.sessions.filter(s => s.role === 'lead' && s.live).at(-1))?.name === input.calling_session);
  const registry = await hub.machines();
  if (!source || await settings.canonicalMachine(hub, source.machine, registry) !== machine) throw appError(403, 'session machine does not match');
  return { source, threads, registry };
}
async function consult(hub, input, machine) {
  const deadline = Date.now() + (hub.consultationTimeoutMs || 30_000);
  if (typeof input.text !== 'string' || !input.text.trim()) throw appError(400, 'text is required');
  if (Buffer.byteLength(input.text) > MAX_QUESTION_BYTES) throw appError(413, 'consultation question is too long');
  const settingsEpoch = hub.consultationSettingsEpoch || 0;
  let authTimer;
  const authenticated = await Promise.race([caller(hub, input, machine, 'assistant'), new Promise(resolve => { authTimer = setTimeout(() => resolve(null), Math.max(0, deadline - Date.now())); })]).finally(() => clearTimeout(authTimer));
  if (!authenticated || Date.now() >= deadline) return { status: 'timed_out' };
  if ((hub.consultationSettingsEpoch || 0) !== settingsEpoch) return { status: 'unavailable' };
  const { source, registry } = authenticated;
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  const request = { id: crypto.randomUUID(), source: source.id, assistant: input.calling_session, deadline, resolve };
  hub.consultations.set(request.id, request);
  request.timer = setTimeout(() => finish(hub, request, { status: 'timed_out' }), Math.max(0, deadline - Date.now()));
  (async () => {
    await hub.state.withSettingsLock(async () => {
      if (!hub.consultations.has(request.id) || Date.now() >= deadline) return;
      const value = await settings.load(hub);
      const threads = await hub.allThreads();
      if (value.assistant !== 'on' || threads.find(t => t.id === source.id)?.sessions.filter(s => s.live && s.role === 'lead').at(-1)?.name !== request.assistant) return finish(hub, request, { status: 'unavailable' });
      const found = await projectLead.discoverExisting(hub, input, value, registry, threads);
      if (!hub.consultations.has(request.id) || Date.now() >= deadline) return;
      if (found.status !== 'available') return finish(hub, request, { status: 'unavailable', ...(found.status === 'restart_required' ? { reason: 'restart_required' } : {}) });
      Object.assign(request, { target: threads.find(t => t.id === found.thread), lead: found.session, canonical: found.canonical });
    });
    if (!hub.consultations.has(request.id) || !request.target) return;
    await hub.withThread(request.target.id, async () => {
      if (!hub.consultations.has(request.id) || Date.now() >= deadline) return;
      const current = await hub.thread(request.target.id);
      if (!hub.consultations.has(request.id) || Date.now() >= deadline) return;
      if (latestLead(current)?.name !== request.lead) return finish(hub, request, { status: 'unavailable' });
      await hub.enqueue(current, request.lead, `[wc:from app]\n[wc:consultation ${request.id}]\nProject: ${current.project}\nMachine: ${current.machine}\n\n${input.text}`, 'consultation', false, { save: false, deliver: false, onEnqueued: entry => { entry.request_id = request.id; entry.deadline = deadline; } });
      const saved = await hub.save(current, { shouldCommit: async () => {
        const value = await settings.load(hub);
        const source = await hub.state.thread(request.source).catch(() => null);
        const newest = await stillNewest(hub, request, value);
        const active = hub.consultations.has(request.id) && Date.now() < deadline;
        const allowed = active && newest && eligible(hub, request, value)
          && source?.sessions.filter(s => s.live && s.role === 'lead').at(-1)?.name === request.assistant
          && latestLead(current)?.name === request.lead;
        if (!allowed && active) finish(hub, request, { status: 'unavailable' });
        return allowed;
      }, shouldPublish: () => hub.consultations.has(request.id) && Date.now() < deadline });
      if (saved) await hub.deliver(current, request.lead);
    });
  })().catch(() => finish(hub, request, { status: 'unavailable' }));
  return promise;
}
async function stillNewest(hub, request, value) {
  if (!request.target) return false;
  const found = await projectLead.discoverExisting(hub, { machine: request.target.machine, project: request.target.project }, value, await hub.machines(), await hub.allThreads());
  return found.status === 'available' && found.thread === request.target.id && found.session === request.lead;
}
async function reply(hub, input, machine) {
  const { source } = await caller(hub, input, machine, 'project_lead');
  const fullSource = await hub.thread(source.id);
  if (require('./project-follow-delivery.js').followTurnScope(fullSource, input.calling_session, input.follow_update_submit_id).fenced) {
    throw appError(403, 'follow update turns cannot settle consultations');
  }
  if (typeof input.text !== 'string' || !input.text.trim()) throw appError(400, 'text is required');
  return hub.state.withSettingsLock(async () => {
    const request = hub.consultations.get(input.request_id);
    const value = await settings.load(hub);
    if (!request || request.target?.id !== source.id || request.lead !== input.calling_session || !eligible(hub, request, value)) throw appError(409, 'consultation is no longer active');
    const newest = await stillNewest(hub, request, value);
    if (Date.now() >= request.deadline) finish(hub, request, { status: 'timed_out' });
    if (!newest || !eligible(hub, request, value) || !finish(hub, request, { status: 'answered', answer: input.text })) throw appError(409, 'consultation is no longer active');
    return { ok: true };
  });
}
// Called with the target thread lock. Resolve credentials before the settings lock, then
// start the HTTP request synchronously inside it; never wait for the response there.
async function submit(hub, thread, target, entry, payload) {
  const leadInput = require('./lead-input.js');
  const gate = leadInput.canDispatchConsultation(thread, target.name);
  if (!gate.ok) throw appError(409, gate.reason || 'consultation blocked by pending delivery');
  const route = leadInput.consultationSubmitRoute(thread, target, {
    ...payload,
    request_id: entry.request_id,
    deadline: entry.deadline,
  });
  const machine = await hub.state.machine(thread.machine);
  const secret = await hub.client.secret(machine);
  let pending;
  await hub.state.withSettingsLock(async () => {
    const request = hub.consultations.get(entry.request_id);
    const value = await settings.load(hub);
    // The hub's thread read can save a provider migration under this same lock.
    const source = request && await hub.state.thread(request.source).catch(() => null);
    const newest = request && await stillNewest(hub, request, value);
    if (!newest || !hub.consultations.has(request.id) || source?.sessions.filter(s => s.live && s.role === 'lead').at(-1)?.name !== request.assistant || Date.now() >= request.deadline || request.target.id !== thread.id || request.lead !== target.name || !target.live || latestLead(thread)?.name !== target.name || !eligible(hub, request, value)) {
      if (request) finish(hub, request, { status: Date.now() >= request.deadline ? 'timed_out' : 'unavailable' });
      return;
    }
    pending = requestJson(hub.client.url(machine, route.path), 'POST', { 'x-wheelchair-machine-secret': secret }, route.body, 10_000);
  });
  if (!pending) return null;
  const result = await pending;
  if (result.status < 200 || result.status >= 300) throw appError(result.status || 502, result.body.error || 'machine refused request');
  return result.body;
}
module.exports = { consult, reply, submit, settingsChanged, threadChanged, projectRemoving };
