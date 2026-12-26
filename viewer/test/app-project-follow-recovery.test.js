'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { api, close, setup } = require('./helpers/app.js');
const { makeDir } = require('./helpers/server.js');
const { startMachine } = require('./helpers/app-machine.js');
const { fetchTextWithTimeout } = require('../../test-support/http-teardown.js');
const { Hub } = require('../app/hub.js');
const routes = require('../app/routes.js');
const settings = require('../app/settings.js');
const sessions = require('../app/sessions.js');
const projectLead = require('../app/project-lead.js');
const projectFollow = require('../app/project-follow.js');
const recovery = require('../app/project-follow-recovery.js');
const { emptyThread } = require('../app/threads.js');
const { renderTurn, cardBubble, splitFollowTrailer } = require('../../connectors/hub-common.js');

const project = '/tmp/project';
const RESTART_ATTEMPT_RE = /^[A-Za-z0-9._-]{1,128}$/;

function wireTruthfulMachine(hub, machine, hooks = {}) {
  const origCall = hub.call.bind(hub);
  const wire = {
    origCall,
    calls: [],
    genericDeletes: [],
    recoveryDeletes: [],
    settledDeletes: [],
    actualStops: [],
    starts: [],
  };

  hub.call = async (machineName, endpoint, method = 'GET', body, timeout) => {
    wire.calls.push({ machineName, endpoint, method, body: body ? structuredClone(body) : body });
    if (endpoint === '/v1/sessions' && method === 'POST') {
      wire.starts.push(structuredClone(body));
    }
    if (hooks.interceptCall) {
      const intercepted = await hooks.interceptCall({ machineName, endpoint, method, body, timeout, origCall, wire });
      if (intercepted !== undefined) return intercepted;
    }

    if (endpoint === '/v1/sessions' && method === 'POST') {
      const ra = body?.restart_attempt;
      if (ra !== undefined && ra !== null) {
        if (typeof ra !== 'string' || !RESTART_ATTEMPT_RE.test(ra)) {
          throw Object.assign(new Error('invalid restart_attempt'), { status: 400 });
        }
        if (body.role !== 'lead') {
          throw Object.assign(new Error('restart_attempt is only valid for lead sessions'), { status: 400 });
        }
      }
      if (body?.name && machine.sessions.has(body.name)) {
        const existing = machine.sessions.get(body.name);
        if (ra && existing.restart_attempt === ra && existing.running !== false) {
          const replay = {
            ...existing,
            role: existing.role || 'lead',
            thread_id: existing.thread_id,
          };
          return hooks.mutateStartResponse ? hooks.mutateStartResponse(replay, body) : replay;
        }
        throw Object.assign(new Error('session already exists'), { status: 409 });
      }
      let res;
      try {
        res = await origCall(machineName, endpoint, method, body, timeout);
      } finally {
        const sess = body?.name ? machine.sessions.get(body.name) : null;
        if (sess && !sess.session_instance) {
          const inst = hooks.nextSessionInstance ? hooks.nextSessionInstance(body, sess) : `inst-${crypto.randomUUID()}`;
          sess.thread_id = body.thread_id ?? sess.thread_id;
          sess.restart_attempt = ra ?? sess.restart_attempt;
          sess.session_instance = inst;
          sess.pane_generation = sess.pane_generation || 1;
          sess.project_lead = Boolean(body.project_lead);
          if (body.project_lead) sess.follow_update_protocol = 1;
        }
      }
      const sess = machine.sessions.get(res.name);
      const enriched = {
        ...res,
        thread_id: body.thread_id ?? res.thread_id,
        role: body.role || res.role || 'lead',
        restart_attempt: ra ?? res.restart_attempt,
        session_instance: sess?.session_instance,
        pane_generation: sess?.pane_generation || 1,
        project_lead: Boolean(body.project_lead),
      };
      return hooks.mutateStartResponse ? hooks.mutateStartResponse(enriched, body) : enriched;
    }

    if (endpoint.startsWith('/v1/sessions/') && method === 'DELETE') {
      const parts = endpoint.split('/');
      const targetName = decodeURIComponent(parts[3]);
      if (parts[4] !== 'follow-update-recovery') {
        wire.genericDeletes.push({ targetName, endpoint, body });
        return origCall(machineName, endpoint, method, body, timeout);
      }

      wire.recoveryDeletes.push({ targetName, body: structuredClone(body) });
      if (!body || typeof body !== 'object') {
        throw Object.assign(new Error('follow update recovery body required'), { status: 400 });
      }
      if (typeof body.operation_id !== 'string' || !body.operation_id) {
        throw Object.assign(new Error('invalid operation_id'), { status: 400 });
      }
      if (typeof body.session_instance !== 'string' || !body.session_instance.trim()) {
        throw Object.assign(new Error('invalid session_instance'), { status: 400 });
      }
      if (!Number.isInteger(body.pane_generation) || body.pane_generation < 1) {
        throw Object.assign(new Error('invalid pane_generation'), { status: 400 });
      }
      if (typeof body.submit_id !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(body.submit_id)) {
        throw Object.assign(new Error('invalid submit_id'), { status: 400 });
      }
      if (!['enrolled', 'legacy'].includes(body.protocol)) {
        throw Object.assign(new Error('invalid protocol'), { status: 400 });
      }

      const sess = machine.sessions.get(targetName);
      if (!sess) {
        throw Object.assign(new Error('session not found'), { status: 404 });
      }
      if (
        sess.role !== 'lead'
        || !sess.project_lead
        || sess.follow_update_protocol !== 1
        || sess.thread_id !== body.thread_id
        || sess.session_instance !== body.session_instance
        || (sess.pane_generation || 1) !== body.pane_generation
      ) {
        throw Object.assign(new Error('follow update recovery target changed'), { status: 409 });
      }

      if (hooks.failStop) {
        const err = await hooks.failStop(targetName, body, sess);
        if (err) throw err;
      }

      if (!sess.follow_update_recovery_stop && hooks.settledForStop) {
        const outcome = await hooks.settledForStop(targetName, body, sess);
        if (outcome === 'consumed' || outcome === 'no_effect') {
          const reply = { ...body, state: 'settled', outcome };
          wire.settledDeletes.push(structuredClone(reply));
          return hooks.mutateSettledReply ? hooks.mutateSettledReply(reply, body) : reply;
        }
      }

      sess.follow_update_recovery_stop = structuredClone(body);
      if (hooks.pendingStop && await hooks.pendingStop(targetName, body, sess)) {
        return { pending: true, state: 'running', operation_id: body.operation_id, session_instance: body.session_instance };
      }

      wire.actualStops.push({ targetName, body: structuredClone(body) });
      await origCall(machineName, `/v1/sessions/${encodeURIComponent(targetName)}`, 'DELETE');
      return {
        state: 'stopped',
        operation_id: body.operation_id,
        session_instance: body.session_instance,
      };
    }

    return origCall(machineName, endpoint, method, body, timeout);
  };

  return wire;
}

async function waitForBackground(hub) {
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setImmediate(r));
    if (hub?._projectFollowOps?.size) {
      await Promise.allSettled([...hub._projectFollowOps]);
    }
    await recovery.whenIdle(hub);
  }
}

async function hubFixture(t, { projectLeads = 'on', wireHooks = {} } = {}) {
  const state = await makeDir('follow-recovery-state-');
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const prevEnv = {
    WHEELCHAIR_AGY: process.env.WHEELCHAIR_AGY,
    WHEELCHAIR_MODELS: process.env.WHEELCHAIR_MODELS,
    WHEELCHAIR_MODELS_CACHE: process.env.WHEELCHAIR_MODELS_CACHE,
  };
  process.env.WHEELCHAIR_AGY = '';
  process.env.WHEELCHAIR_MODELS = models;
  process.env.WHEELCHAIR_MODELS_CACHE = modelsCache;

  const machine = await startMachine();
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));

  const hub = new Hub({ stateDir: state });
  const wire = wireTruthfulMachine(hub, machine, wireHooks);
  const seedOrd = { ...emptyThread({ machine: 'hub', project }) };
  await hub.save(seedOrd);
  await settings.update(hub, (value) => {
    value.project_leads = projectLeads;
    value.lead_order = ['gpt', 'any'];
    value.saved_dirs ||= [];
    if (!value.saved_dirs.some((d) => d.path === project)) {
      value.saved_dirs.push({ machine: 'hub', path: project, name: 'project' });
    }
    value.accounts ||= [];
    if (!value.accounts.length) {
      value.accounts.push({ id: 'gpt-1', provider: 'gpt', email: 'gpt@example.com', paused: false });
    }
  });

  t.after(async () => {
    try { await waitForBackground(hub); } catch {}
    try { hub.close(); } catch {}
    await machine.stop().catch(() => {});
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  return { state, machine, hub, wire, ordinaryId: seedOrd.id };
}

async function routeCall(hub, method, routePath, body) {
  let status = 0;
  let raw = '';
  const response = {
    getHeader() { return undefined; },
    setHeader() {},
    writeHead(code) { status = code; },
    end(chunk) { raw = chunk ? String(chunk) : ''; },
  };
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const request = {
    method,
    url: `/wheelchair/api${routePath}`,
    headers: { 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() { for (const c of chunks) yield c; },
  };
  try {
    await routes.handle(hub, request, response, new URL(`http://localhost/wheelchair/api${routePath}`), false);
    return { status, body: raw ? JSON.parse(raw) : null };
  } catch (error) {
    return { status: error.status || 500, body: { error: error.message } };
  }
}

async function drainWithTurnEnds(hub, machineSecret, threadId, sessionName, machineSession, expectedSubmits) {
  for (let i = 0; i < expectedSubmits + 15; i++) {
    await hub.retryQueues();
    await new Promise((r) => setTimeout(r, 25));
    if ((machineSession.raw_submits || []).length >= expectedSubmits) break;
    await emitMachineEvent(hub, machineSecret, threadId, sessionName, 'turn-ended');
    await new Promise((r) => setTimeout(r, 15));
    if ((machineSession.raw_submits || []).length >= expectedSubmits) break;
  }
}

async function emitMachineEvent(hub, machineSecret, threadId, sessionName, type, extra = {}) {
  let status = 0;
  let raw = '';
  const response = {
    getHeader() { return undefined; },
    setHeader() {},
    writeHead(code) { status = code; },
    end(chunk) { raw = chunk ? String(chunk) : ''; },
  };
  const body = Buffer.from(JSON.stringify({ thread_id: threadId, session: sessionName, type, ...extra }));
  const request = {
    method: 'POST',
    url: '/wheelchair/api/machine/events',
    headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': machineSecret },
    async *[Symbol.asyncIterator]() { yield body; },
  };
  await routes.handle(hub, request, response, new URL('http://localhost/wheelchair/api/machine/events'), true);
  return { status, body: raw ? JSON.parse(raw) : null };
}

function makeFakeDelivery(overrides = {}) {
  const scheduled = [];
  const reconcileCalls = [];
  const releaseCalls = [];
  return {
    scheduled,
    reconcileCalls,
    releaseCalls,
    status(_hub, thread) {
      for (const s of thread?.sessions || []) {
        if (s.role !== 'lead') continue;
        for (const e of s.queue || []) {
          if (e.source === 'follow_update' && !e._follow_update_detached && e.submit_id && !['no_effect', 'unsent'].includes(e._lead_input?.state)) {
            if (s.live === false || ['possible_dispatch', 'uncertain'].includes(e._lead_input?.state)) {
              return { state: 'uncertain', paused_reason: 'uncertain_delivery', text: 'A thread update could not be confirmed. Resume chat to continue.', resume_chat: true, blocks_send_now: true };
            }
          }
        }
      }
      return null;
    },
    pendingFacts(thread) {
      const detached = new Set(thread._follow_update_delivery?.detached_facts || []);
      return Object.values(thread._project_follow_pending || {}).filter((f) => f && f.status === 'pending' && !detached.has(f.key || f.fact_id));
    },
    async reconcileAttempt(hub, threadId, opts) {
      reconcileCalls.push({ threadId, ...opts });
      if (overrides.reconcileAttempt) return overrides.reconcileAttempt(hub, threadId, opts);
      return { resolved: false, outcome: 'uncertain', session: opts?.sessionName, submit_id: opts?.submitId };
    },
    releaseUncertainForReplacement(thread, sessionName, submitId) {
      releaseCalls.push({ threadId: thread.id, sessionName, submitId });
      let released = false;
      thread._follow_update_delivery ||= {};
      thread._follow_update_delivery.detached_facts ||= [];
      for (const s of thread.sessions || []) {
        if (s.role !== 'lead' || s.live) continue;
        if (sessionName && s.name !== sessionName) continue;
        const nextQueue = [];
        for (const entry of s.queue || []) {
          if (entry.source === 'follow_update' && (!submitId || entry.submit_id === submitId)) {
            entry._follow_update_detached = true;
            (s._follow_update_detached ||= []).push(entry);
            for (const f of entry.follow_update_facts || []) {
              const k = f.key || f.fact_id;
              if (k && !thread._follow_update_delivery.detached_facts.includes(k)) {
                thread._follow_update_delivery.detached_facts.push(k);
              }
            }
            released = true;
          } else {
            nextQueue.push(entry);
          }
        }
        s.queue = nextQueue;
        if (nextQueue.length) thread.queues[s.name] = nextQueue;
        else delete thread.queues?.[s.name];
      }
      if (overrides.releaseUncertainForReplacement) overrides.releaseUncertainForReplacement(thread, sessionName, submitId);
      return released;
    },
    schedule(_hub, threadId) {
      scheduled.push(threadId);
      if (overrides.schedule) return overrides.schedule(_hub, threadId);
    },
  };
}

function seedMachineSession(machine, threadId, name, extra = {}) {
  const session = {
    name,
    role: 'lead',
    thread_id: threadId,
    cli: 'codex',
    provider: 'gpt',
    account: { id: 'gpt-1', dir: null },
    status: 'ready',
    running: true,
    session_instance: extra.session_instance || `inst-${name}`,
    pane_generation: extra.pane_generation || 1,
    project_lead: extra.project_lead !== undefined ? extra.project_lead : true,
    follow_update_protocol: extra.follow_update_protocol !== undefined ? extra.follow_update_protocol : 1,
    submits: [],
    raw_submits: [],
    ...extra,
  };
  machine.sessions.set(name, session);
  return session;
}

test('routes: browser auth, same-origin, project-lead guard, and projected follows without pending', async (t) => {
  const c = await setup();
  t.after(() => close(c));

  const ordRes = await api(c, '/threads', { method: 'POST', body: { project, cli: 'codex', message: 'ordinary thread' } });
  assert.equal(ordRes.status, 201);
  const ordId = ordRes.body.id;

  await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
  const leadRes = await api(c, '/project-leads', { method: 'POST', body: { machine: 'hub', path: project } });
  assert.equal(leadRes.status, 200);
  const leadId = leadRes.body.thread;

  // Unauthenticated request rejected (401)
  const unauthGet = await fetchTextWithTimeout(`${c.server.url}/api/threads/${leadId}/project-lead-follows`, { method: 'GET' }, 5000);
  assert.equal(unauthGet.response.status, 401);
  const unauthPost = await fetchTextWithTimeout(`${c.server.url}/api/threads/${leadId}/project-lead-resume-chat`, { method: 'POST', body: '{}' }, 5000);
  assert.equal(unauthPost.response.status, 401);

  // Wrong origin rejected on POST (403)
  const badOriginPost = await fetchTextWithTimeout(`${c.server.url}/api/threads/${leadId}/project-lead-resume-chat`, {
    method: 'POST',
    headers: { 'x-graph-token': c.server.token, origin: 'https://evil.example' },
    body: '{}',
  }, 5000);
  assert.equal(badOriginPost.response.status, 403);

  // Ordinary non-project-lead thread rejected (404)
  assert.equal((await api(c, `/threads/${ordId}/project-lead-follows`)).status, 404);
  assert.equal((await api(c, `/threads/${ordId}/project-lead-resume-chat`, { method: 'POST', body: {} })).status, 404);

  // Disabled project leads enforced by guard
  await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'off' } });
  assert.equal((await api(c, `/threads/${leadId}/project-lead-follows`)).status, 404);
  assert.equal((await api(c, `/threads/${leadId}/project-lead-resume-chat`, { method: 'POST', body: {} })).status, 404);

  // Projected follows shape: {follows:[{id,title}]}, never exposing pending
  const fix = await hubFixture(t);
  const pl = await projectLead.ensure(fix.hub, { machine: 'hub', path: project });
  fix.hub.followList = async () => ({
    eligible: true,
    follows: [
      { thread_id: 'src-1', title: 'First followed thread', status: 'active', secret_internal: true },
      { thread_id: 'src-2', title: 'Second followed thread', status: 'paused' },
    ],
    pending: [{ fact_id: 'f-secret', source_thread_id: 'src-1' }],
  });
  const listRes = await routeCall(fix.hub, 'GET', `/threads/${pl.id}/project-lead-follows`);
  assert.equal(listRes.status, 200);
  assert.deepEqual(listRes.body, {
    follows: [
      { id: 'src-1', title: 'First followed thread', delegation: null },
      { id: 'src-2', title: 'Second followed thread', delegation: null },
    ],
  });
  assert.equal(Object.hasOwn(listRes.body, 'pending'), false);

  // Also test real projectFollow.list projection without mock hub.followList override.
  delete fix.hub.followList;
  await fix.hub.withThread(fix.ordinaryId, async () => {
    const src = await fix.hub.thread(fix.ordinaryId);
    src.title = 'Real Source Title';
    await fix.hub.save(src);
  });
  await fix.hub.withThread(pl.id, async () => {
    const cur = await fix.hub.thread(pl.id);
    cur._project_follows = {
      [fix.ordinaryId]: { thread_id: fix.ordinaryId, status: 'active', generation: 1 },
    };
    cur._project_follow_pending = {
      [`${fix.ordinaryId}:1:f-secret`]: { key: `${fix.ordinaryId}:1:f-secret`, fact_id: 'f-secret', source_thread_id: fix.ordinaryId, seq: 1, generation: 1, status: 'pending' },
    };
    projectFollow.authorizeFollowWrite(cur);
    await fix.hub.save(cur);
  });
  const realListRes = await routeCall(fix.hub, 'GET', `/threads/${pl.id}/project-lead-follows`);
  assert.equal(realListRes.status, 200);
  assert.deepEqual(realListRes.body, {
    follows: [{ id: fix.ordinaryId, title: 'Real Source Title', delegation: null }],
  });
  assert.equal(Object.hasOwn(realListRes.body, 'pending'), false);
});

test('C1: follow-update unexpected-end wake preserves decisions, accepts concurrent message once, and bounds auto retries', async (t) => {
  const { hub, machine, ordinaryId } = await hubFixture(t);
  const delivery = makeFakeDelivery();
  hub.followDelivery = delivery;

  const thread = await projectLead.ensure(hub, { machine: 'hub', path: project });
  const deadLeadName = `wc-${thread.id}-lead`;
  const openQuestion = {
    id: 'card-q-open',
    kind: 'question',
    title: 'Which rollout cadence should we use?',
    question: 'Which rollout cadence should we use?',
    options: [{ id: 'fast', label: 'Fast' }, { id: 'safe', label: 'Safe' }],
    answered: false,
    at: '2026-01-01T00:00:00.000Z',
  };
  const closedNeeds = {
    id: 'card-n-closed',
    kind: 'needs',
    title: 'Prior approval',
    answered: true,
    resolved: true,
    resolved_by: 'user',
    at: '2026-01-01T00:00:01.000Z',
  };
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current.sessions = [{
      name: deadLeadName,
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: false,
      status: 'ended',
      ended_at: '2026-01-01T00:01:00.000Z',
      queue: [],
    }];
    current.cards.push(openQuestion, closedNeeds);
    current._project_follows = {
      [ordinaryId]: { thread_id: ordinaryId, status: 'active', generation: 1 },
    };
    current._project_follow_pending = {
      [ordinaryId + ':1:f1']: { key: ordinaryId + ':1:f1', fact_id: 'f1', source_thread_id: ordinaryId, seq: 1, generation: 1, status: 'pending' },
    };
    projectFollow.authorizeFollowWrite(current);
    await hub.save(current);
  });
  await waitForBackground(hub);

  // Delay machine start slightly so a concurrent user message is sent mid-restart.
  const wrappedCall = hub.call.bind(hub);
  let notifyStartHit;
  const startHit = new Promise((resolve) => { notifyStartHit = resolve; });
  let releaseStart;
  const startGate = new Promise((resolve) => { releaseStart = resolve; });
  hub.call = async (machineName, endpoint, method, body, timeout) => {
    if (endpoint === '/v1/sessions' && method === 'POST') {
      notifyStartHit();
      await startGate;
    }
    return wrappedCall(machineName, endpoint, method, body, timeout);
  };

  const wakePromise = recovery.scheduleUnexpected(hub, thread.id);
  await startHit;

  const msgPromise = routeCall(hub, 'POST', `/threads/${thread.id}/messages`, { text: 'Message sent during update wake' });
  await new Promise((r) => setTimeout(r, 25));
  releaseStart();

  const [, msgRes] = await Promise.all([wakePromise, msgPromise]);
  await recovery.whenIdle(hub);
  await waitForBackground(hub);

  assert.equal(msgRes.status, 202);
  assert.equal(msgRes.body.queued, true);
  const saved = await hub.thread(thread.id);
  const newLead = saved.sessions.find((s) => s.role === 'lead' && s.live);
  assert.ok(newLead);
  assert.notEqual(newLead.name, deadLeadName);
  assert.equal(newLead.silent_wake, undefined);
  assert.equal(saved.unread, undefined);

  // Ready & first-message turn ends -> ordinary queue delivers user message once after ready.
  await emitMachineEvent(hub, machine.secret, thread.id, newLead.name, 'ready');
  await emitMachineEvent(hub, machine.secret, thread.id, newLead.name, 'turn-ended');
  const machineLead = machine.sessions.get(newLead.name);
  assert.ok(machineLead);
  await drainWithTurnEnds(hub, machine.secret, thread.id, newLead.name, machineLead, 1);
  const userSubmits = (machineLead.submits || []).filter((s) => s.includes('Message sent during update wake'));
  assert.equal(userSubmits.length, 1);
  assert.equal((machineLead.raw_submits || []).some((s) => s.includes('[wc:context restart]')), false);

  // Public chat has no restart divider and preserves open card still answerable.
  const chatView = await routeCall(hub, 'GET', `/threads/${thread.id}/chat`);
  assert.equal(chatView.status, 200);
  const dividerCount = chatView.body.items.filter((i) => /restarted/i.test(i.text || '')).length;
  assert.equal(dividerCount, 0);
  const keptQ = chatView.body.cards.find((c) => c.id === 'card-q-open');
  assert.equal(keptQ.answered, false);
  assert.equal(keptQ.retracted_at, undefined);
  assert.equal(chatView.body.cards.find((c) => c.id === 'card-n-closed').answered, true);

  // Open decision remains answerable after recovery ready.
  const pressRes = await routeCall(hub, 'POST', `/threads/${thread.id}/cards/card-q-open/press`, { action: 'picked', value: 'Safe' });
  assert.equal(pressRes.status, 202);
  assert.equal(pressRes.body.queued, true);
  assert.equal(delivery.scheduled.includes(thread.id), true);

  // Bounded 1-attempt recovery on unexpected end: failed recovery does not retry on later updates.
  hub.call = wrappedCall;
  await settings.update(hub, (v) => { v.saved_dirs.push({ machine: 'hub', path: '/tmp/project-bounded', name: 'project-bounded' }); });
  const source2 = emptyThread({ machine: 'hub', project: '/tmp/project-bounded' });
  await hub.save(source2);
  const thread2 = await projectLead.ensure(hub, { machine: 'hub', path: '/tmp/project-bounded' });
  await hub.withThread(thread2.id, async () => {
    const t2 = await hub.thread(thread2.id);
    t2.sessions = [{ name: `wc-${t2.id}-lead`, role: 'lead', cli: 'codex', provider: 'gpt', live: false, status: 'ended', queue: [] }];
    t2._project_follows = {
      [source2.id]: { thread_id: source2.id, status: 'active', generation: 1 },
    };
    t2._project_follow_pending = {
      [source2.id + ':1:f1']: { key: source2.id + ':1:f1', fact_id: 'f1', source_thread_id: source2.id, seq: 1, generation: 1, status: 'pending' },
    };
    projectFollow.authorizeFollowWrite(t2);
    await hub.save(t2);
  });
  await waitForBackground(hub);
  machine.startOk = false;
  const beforeCalls = machine.calls.filter((c) => c.path === '/v1/sessions' && c.method === 'POST').length;
  await recovery.scheduleUnexpected(hub, thread2.id);
  const afterFirst = machine.calls.filter((c) => c.path === '/v1/sessions' && c.method === 'POST').length;
  assert.equal(afterFirst, beforeCalls + 1);
  await require('../app/quiet.js').checkQuiet(hub);
  const t2After = await hub.thread(thread2.id);
  assert.equal(t2After.lead_start_error !== undefined, true);
  assert.equal(t2After._project_follow_recovery, undefined); // D19: no recovery op created automatically
  const failedLead = t2After.sessions.at(-1);
  assert.equal(failedLead.status, 'failed');
  assert.equal(failedLead._stall.reason, 'startup');
  const restartCards = t2After.cards.filter(card => card.reason === 'lead_restart' && !card.answered);
  assert.deepEqual(restartCards.map(card => card.session), [failedLead.name]);

  // A new follow update must NOT trigger another automatic start attempt.
  machine.startOk = true;
  await hub.withThread(thread2.id, async () => {
    const t2 = await hub.thread(thread2.id);
    t2._project_follow_pending[source2.id + ':1:f2'] = { key: source2.id + ':1:f2', fact_id: 'f2', source_thread_id: source2.id, seq: 2, generation: 1, status: 'pending' };
    projectFollow.authorizeFollowWrite(t2);
    await hub.save(t2);
  });
  await waitForBackground(hub);
  await recovery.scheduleUnexpected(hub, thread2.id);
  const afterSecond = machine.calls.filter((c) => c.path === '/v1/sessions' && c.method === 'POST').length;
  assert.equal(afterSecond, afterFirst);
});

test('D19 Resume chat: pre-stop cancel, coalescing, holds, exact recovery stop wire, and non-ownership of generic paths', async (t) => {
  const { hub, machine, wire } = await hubFixture(t);
  let reconcileResult = { resolved: true, outcome: 'consumed' };
  const delivery = makeFakeDelivery({ reconcileAttempt: async () => reconcileResult });
  hub.followDelivery = delivery;

  const thread = await projectLead.ensure(hub, { machine: 'hub', path: project });
  const leadName = `wc-${thread.id}-lead`;
  seedMachineSession(machine, thread.id, leadName, {
    session_instance: 'inst-d19',
    pane_generation: 2,
    attempt_id: 'att-orig',
  });

  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current.sessions = [{
      name: leadName,
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: true,
      ready: true,
      status: 'ready',
      attempt_id: 'att-orig',
      session_instance: 'inst-d19',
      pane_generation: 2,
      queue: [
        {
          id: 'fu-1',
          source: 'follow_update',
          submit_id: 'sub-1',
          text: 'update 1',
          at: '2026-01-01T00:00:00.000Z',
          _lead_input: { state: 'possible_dispatch', protocol: 'enrolled', session_instance: 'inst-d19', pane_generation: 2 },
          follow_update_facts: [{ key: 'k:1' }],
        },
        { id: 'u-1', source: 'user', text: 'Wait during uncertain', at: '2026-01-01T00:00:01.000Z' },
      ],
    }];
    await hub.save(current);
  });

  // Generic recover() and message() must NOT take ownership or launch while uncertainty exists.
  const recBlocked = await projectLead.recover(hub, thread.id);
  assert.equal(recBlocked.started, false);
  const msgDuringUncertain = await routeCall(hub, 'POST', `/threads/${thread.id}/messages`, { text: 'Chat while uncertain' });
  assert.equal(msgDuringUncertain.status, 202);
  assert.equal(msgDuringUncertain.body.queued, true);
  assert.equal(wire.recoveryDeletes.length, 0);
  assert.equal(wire.genericDeletes.length, 0);
  assert.equal(machine.sessions.get(leadName).submits.length, 0);

  // 1. Pre-stop reconcile returning consumed cancels before DELETE.
  let res = await routeCall(hub, 'POST', `/threads/${thread.id}/project-lead-resume-chat`, {});
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { resumed: false, cancelled: true, reason: 'consumed' });
  assert.equal(wire.recoveryDeletes.length, 0);
  assert.equal((await hub.thread(thread.id))._project_follow_recovery, undefined);

  // Also test no_effect cancelling before stop.
  reconcileResult = { resolved: true, outcome: 'no_effect' };
  res = await routeCall(hub, 'POST', `/threads/${thread.id}/project-lead-resume-chat`, {});
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { resumed: false, cancelled: true, reason: 'no_effect' });
  assert.equal(wire.recoveryDeletes.length, 0);

  // 2. Explicit stop hold refuses Resume chat before creating op.
  reconcileResult = { resolved: false, outcome: 'uncertain' };
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current.stop_pending = true;
    await hub.save(current);
  });
  res = await routeCall(hub, 'POST', `/threads/${thread.id}/project-lead-resume-chat`, {});
  assert.equal(res.status, 409);
  assert.equal((await hub.thread(thread.id))._project_follow_recovery, undefined);

  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    delete current.stop_pending;
    await hub.save(current);
  });

  // 3. Exact stop identity check refuses if machine entry has mismatched thread_id; op & retry state persist.
  machine.sessions.get(leadName).thread_id = 'wrong-thread';
  res = await routeCall(hub, 'POST', `/threads/${thread.id}/project-lead-resume-chat`, {});
  assert.equal(res.status, 409);
  const persisted = await hub.thread(thread.id);
  assert.ok(persisted._project_follow_recovery);
  assert.ok(persisted.lead_start_error);
  const pubStatus = recovery.publicStatus(hub, persisted);
  assert.equal(pubStatus.resume_chat, true);
  assert.equal(pubStatus.blocks_send_now, true);
  // Queue remains usable while operation is held on retry.
  const qWhileHeld = await routeCall(hub, 'POST', `/threads/${thread.id}/messages`, { text: 'Message during held retry' });
  assert.equal(qWhileHeld.status, 202);
  assert.equal(qWhileHeld.body.queued, true);

  // Restore exact identity & test coalesced clicks + truthful DELETE ?follow_update_recovery=1 + string UUID attempt!
  machine.sessions.get(leadName).thread_id = thread.id;
  const [click1, click2] = await Promise.all([
    routeCall(hub, 'POST', `/threads/${thread.id}/project-lead-resume-chat`, {}),
    routeCall(hub, 'POST', `/threads/${thread.id}/project-lead-resume-chat`, {}),
  ]);
  assert.equal(click1.status, 200);
  assert.equal(click2.status, 200);
  assert.equal(click1.body.resumed, true);
  assert.equal(click1.body.session.name, click2.body.session.name);
  assert.equal(wire.genericDeletes.length, 0);
  assert.equal(wire.recoveryDeletes.length, 1);
  assert.deepEqual(wire.recoveryDeletes[0].body, {
    operation_id: persisted._project_follow_recovery.op_id,
    thread_id: thread.id,
    session_instance: 'inst-d19',
    pane_generation: 2,
    submit_id: 'sub-1',
    protocol: 'enrolled',
  });
  assert.equal(wire.starts.length, 1);
  assert.equal(typeof wire.starts[0].restart_attempt, 'string');
  assert.match(wire.starts[0].restart_attempt, RESTART_ATTEMPT_RE);

  // Strip internal field from listThreads/open.
  const listed = await routeCall(hub, 'GET', '/threads?view=list');
  assert.equal(listed.status, 200);
  for (const row of listed.body.threads) {
    assert.equal(Object.hasOwn(row, '_project_follow_recovery'), false);
  }
});

test('C3: lost start reply + new Hub before queue transfer adopts exact replacement, preserves provenance, no second bubble, and tests slot-waiting', async (t) => {
  const { state, machine } = await hubFixture(t);
  let hub1 = new Hub({ stateDir: state });
  wireTruthfulMachine(hub1, machine);
  const delivery1 = makeFakeDelivery();
  hub1.followDelivery = delivery1;

  const thread = await projectLead.ensure(hub1, { machine: 'hub', path: project });
  const origLeadName = `wc-${thread.id}-lead`;
  seedMachineSession(machine, thread.id, origLeadName, {
    session_instance: 'inst-orig',
    pane_generation: 1,
  });

  const openDecision = {
    id: 'q-still-open',
    kind: 'question',
    title: 'Still open decision?',
    question: 'Still open decision?',
    options: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }],
    answered: false,
    at: '2026-01-01T00:00:00.000Z',
  };
  const answerBeforeCard = {
    id: 'q-answer-before',
    kind: 'question',
    title: 'Choose deploy strategy',
    question: 'Choose deploy strategy',
    options: [{ id: 'canary', label: 'Canary' }, { id: 'bluegreen', label: 'Blue-Green' }],
    answered: false,
    at: '2026-01-01T00:00:01.000Z',
  };
  const answerDuringCard = {
    id: 'n-answer-during',
    kind: 'needs',
    title: 'Database migration window',
    body: 'Save the backup before the schema migration.',
    reason: 'Needs weekend maintenance approval',
    actions: [{ label: 'Proceed' }, { label: 'Delay' }],
    answered: false,
    at: '2026-01-01T00:00:02.000Z',
  };
  const alreadyClosedCard = {
    id: 'q-already-closed',
    kind: 'question',
    title: 'Earlier settled card',
    answered: true,
    answered_action: 'picked',
    answered_value: 'Done',
    answered_at: '2026-01-01T00:00:03.000Z',
    at: '2026-01-01T00:00:03.000Z',
  };

  await hub1.withThread(thread.id, async () => {
    const current = await hub1.thread(thread.id);
    current.cards.push(openDecision, answerBeforeCard, answerDuringCard, alreadyClosedCard);
    current.sessions = [{
      name: origLeadName,
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: true,
      ready: true,
      status: 'ready',
      session_instance: 'inst-orig',
      pane_generation: 1,
      queue: [
        {
          id: 'fu-uncertain',
          source: 'follow_update',
          submit_id: 'sub-fu',
          schedule_run_id: 'run-fu',
          text: 'update payload',
          at: '2026-01-01T00:00:04.000Z',
          _lead_input: { state: 'possible_dispatch', protocol: 'enrolled', session_instance: 'inst-orig', pane_generation: 1 },
          follow_update_facts: [{ key: 'src:10' }],
        },
        { id: 'u-unresolved', source: 'user', submit_id: 'sub-user-unresolved', text: 'in-flight user message', at: '2026-01-01T00:00:05.000Z', _lead_input: { state: 'possible_dispatch' } },
        { id: 'u-before-id', source: 'user', text: '1 before interruption', at: '2026-01-01T00:00:06.000Z' },
      ],
    }];
    current._project_schedules = { s: { schedule_id: 's', status: 'active', days: null, next_at: '2026-01-01T00:00:00.000Z' } };
    current._project_schedule_runs = { 'run-fu': { run_id: 'run-fu', schedule_id: 's', submit_id: 'sub-fu', session: origLeadName, state: 'sending', due_at: '2026-01-01T00:00:00.000Z' } };
    projectFollow.authorizeFollowWrite(current);
    await hub1.save(current);
  });

  // Queue a card answer BEFORE Resume chat click (must enqueue without stopping/starting).
  const pressBefore = await routeCall(hub1, 'POST', `/threads/${thread.id}/cards/q-answer-before/press`, { action: 'picked', value: 'Canary' });
  assert.equal(pressBefore.status, 202);
  assert.equal(pressBefore.body.queued, true);
  assert.equal(machine.sessions.get(origLeadName).submits.length, 0);
  const preOpThread = await hub1.thread(thread.id);
  const answerBeforeEntryId = preOpThread.sessions[0].queue.find((e) => e.source === 'card' && e.text.includes('q-answer-before')).id;

  // Drop the machine HTTP reply AFTER machine creates replacement!
  machine.dropNextStart = true;
  await assert.rejects(() => recovery.resume(hub1, thread.id));

  // Verify machine created replacement once, original confirmed stopped, and op persisted before transfer.
  assert.equal(machine.sessions.size, 2);
  const droppedState = await hub1.thread(thread.id);
  assert.ok(droppedState._project_follow_recovery);
  assert.equal(droppedState._project_follow_recovery.stop_dispatched, true);
  assert.equal(droppedState._project_follow_recovery.stop_admitted, true);
  assert.equal(droppedState._project_follow_recovery.stop_confirmed, true);
  assert.equal(typeof droppedState._project_follow_recovery.replacement_attempt, 'string');
  assert.match(droppedState._project_follow_recovery.replacement_attempt, RESTART_ATTEMPT_RE);
  const expectedReplacementName = droppedState._project_follow_recovery.replacement_name;
  assert.ok(expectedReplacementName);
  assert.equal(machine.sessions.has(expectedReplacementName), true);
  assert.equal(droppedState.active_lead, undefined);

  // Restart hub against the SAME state directory before transferring inputs!
  hub1.close();
  const hub2 = new Hub({ stateDir: state });
  const wire2 = wireTruthfulMachine(hub2, machine);
  t.after(() => { try { hub2.close(); } catch {} });
  // Even if late evidence arrives saying old uncertain update was consumed, post-stop op must NOT retire!
  const delivery2 = makeFakeDelivery({
    reconcileAttempt: async () => ({ resolved: true, outcome: 'consumed', turn_ended: true }),
  });
  delivery2.releaseUncertainForReplacement = (...args) => {
    delivery2.releaseCalls.push({ threadId: args[0].id, sessionName: args[1], submitId: args[2] });
    return require('../app/project-follow-delivery.js').releaseUncertainForReplacement(...args);
  };
  hub2.followDelivery = delivery2;

  // Queue new chat AND card answer while NO replacement is live/committed on hub2!
  const chatDuring = await routeCall(hub2, 'POST', `/threads/${thread.id}/messages`, { text: '3 during interruption' });
  assert.equal(chatDuring.status, 202);
  assert.equal(chatDuring.body.queued, true);
  const chatDuringId = chatDuring.body.id;

  // Ensure projectLead.message and projectLead.recover do NOT steal ownership while pending recovery has no live replacement.
  const genericRec = await projectLead.recover(hub2, thread.id);
  assert.equal(genericRec.started, false);
  await hub2.withThread(thread.id, async () => {
    const th = await hub2.thread(thread.id);
    const mRes = await projectLead.message(hub2, th, '4 via projectLead.message during recovery');
    assert.equal(mRes.queued, true);
  });

  const pressDuring = await routeCall(hub2, 'POST', `/threads/${thread.id}/cards/n-answer-during/press`, { action: 'picked', value: 'Proceed' });
  assert.equal(pressDuring.status, 202);
  assert.equal(pressDuring.body.queued, true);

  // Still only the 2 sessions on machine (no duplicate start occurred during queueing).
  assert.equal(machine.sessions.size, 2);

  // Resume persisted operation via schedule(hub2, threadId): adopts SAME replacement (even with last_error set!)
  // and does NOT retire op despite late consumed evidence.
  const resumed = await recovery.schedule(hub2, thread.id);
  await recovery.whenIdle(hub2);

  assert.equal(resumed.resumed, true);
  assert.equal(resumed.session.name, expectedReplacementName);
  assert.equal(machine.sessions.size, 2); // Exact same replacement adopted!
  assert.equal(wire2.starts.length, 0); // Adopted via GET /v1/sessions without launching a second time!

  let finalThread = await hub2.thread(thread.id);
  assert.equal(finalThread._project_follow_recovery, undefined);
  assert.equal(finalThread._project_schedule_runs['run-fu'].outcome, 'unconfirmed');
  assert.equal(finalThread._project_schedules.s.next_at, null);
  assert.equal(finalThread.active_lead, expectedReplacementName);
  assert.equal(finalThread.lead_start_error, undefined);

  // Old uncertain follow_update was detached via T3 releaseUncertainForReplacement,
  // and unresolved user input stayed guarded on original ended lead.
  assert.equal(delivery2.releaseCalls.length, 1);
  assert.equal(delivery2.reconcileCalls.length, 0); // Past stop_admitted -> no pre-stop cancel check!
  const oldLead = finalThread.sessions.find((s) => s.name === origLeadName);
  assert.deepEqual((oldLead.queue || []).map((e) => e.id), ['u-unresolved']);
  assert.equal((oldLead._follow_update_detached || []).some((e) => e.id === 'fu-uncertain'), true);

  // While u-unresolved remains unresolved on origLeadName, replacement refuses to deliver queued inputs.
  await emitMachineEvent(hub2, machine.secret, thread.id, expectedReplacementName, 'ready');
  await emitMachineEvent(hub2, machine.secret, thread.id, expectedReplacementName, 'turn-ended');
  await hub2.retryQueues();
  const repMachine = machine.sessions.get(expectedReplacementName);
  assert.equal((repMachine.raw_submits || []).length, 0);

  // Once the guarded user input settles on the old lead, the transferred queue delivers in exact order.
  await hub2.withThread(thread.id, async () => {
    const th = await hub2.thread(thread.id);
    const old = th.sessions.find((s) => s.name === origLeadName);
    old.queue = [];
    delete th.queues?.[origLeadName];
    await hub2.save(th);
  });
  await drainWithTurnEnds(hub2, machine.secret, thread.id, expectedReplacementName, repMachine, 5);
  finalThread = await hub2.thread(thread.id);

  // Machine replacement received exact ordered user inputs + card answers once, with saved provenance in raw trailer.
  assert.equal((repMachine.raw_submits || []).length, 5);
  assert.deepEqual(repMachine.submits.map((s) => s.split('\n\n[wc:follow-through]')[0]), [
    '1 before interruption',
    '[card q-answer-before] picked: Canary',
    '3 during interruption',
    '4 via projectLead.message during recovery',
    '[card n-answer-during] picked: Proceed',
  ]);
  // Check preserved provenance in raw submits & original queue IDs in sent records.
  assert.match(repMachine.raw_submits[1], /\[wc:follow-through\]/);
  assert.match(repMachine.raw_submits[1], /Choose deploy strategy/);
  assert.match(repMachine.raw_submits[1], /Canary/);
  assert.match(repMachine.raw_submits[1], /Blue-Green/);
  assert.match(repMachine.raw_submits[4], /Database migration window/);
  assert.match(repMachine.raw_submits[4], /Save the backup before the schema migration/);
  assert.match(repMachine.raw_submits[4], /Proceed/);
  const repSession = finalThread.sessions.find((s) => s.name === expectedReplacementName);
  const sentIds = [...(finalThread.sent || []), ...(repSession.sent || [])].map((e) => e.queue_id || e.id);
  assert.equal(sentIds.includes('u-before-id'), true);
  assert.equal(sentIds.includes(answerBeforeEntryId), true);
  assert.equal(sentIds.includes(chatDuringId), true);

  // Verify public chat strips trailers (single card bubble, no second bubble) & preserves card state.
  const chatOut = (await routeCall(hub2, 'GET', `/threads/${thread.id}/chat`)).body;
  assert.equal(chatOut.cards.find((c) => c.id === 'q-already-closed').answered, true);
  assert.equal(chatOut.cards.find((c) => c.id === 'q-still-open').answered, false);
  assert.equal(chatOut.cards.find((c) => c.id === 'q-still-open').retracted_at, undefined);
  const publicSent = chatOut.thread.sent || [];
  for (const s of publicSent) {
    assert.equal(splitFollowTrailer(s.text).trailer, null);
  }
  const canarySent = publicSent.find((s) => s.text?.includes('q-answer-before'));
  assert.ok(canarySent);
  assert.equal(cardBubble(canarySent.text), 'Picked Canary');
  assert.equal(renderTurn({ human: repMachine.raw_submits[1], replies: [] }, finalThread)[0].text, 'Picked Canary');

  // Open decision still answerable after ready.
  const lateAnswer = await routeCall(hub2, 'POST', `/threads/${thread.id}/cards/q-still-open/press`, { action: 'picked', value: 'Yes' });
  assert.equal(lateAnswer.status, 202);
  assert.equal(lateAnswer.body.queued, true);

  // Part 2: Slot-waiting replacement preserves queued chat & card decision and drains when slot opens!
  const waitFix = await hubFixture(t);
  const wHub = waitFix.hub;
  await settings.update(wHub, (v) => { v.saved_dirs.push({ machine: 'hub', path: '/tmp/project-wait', name: 'project-wait' }); });
  const wDelivery = makeFakeDelivery();
  wHub.followDelivery = wDelivery;
  const wThread = await projectLead.ensure(wHub, { machine: 'hub', path: '/tmp/project-wait' });
  const wOrig = `wc-${wThread.id}-lead`;
  seedMachineSession(waitFix.machine, wThread.id, wOrig, { session_instance: 'inst-wait-orig', pane_generation: 1 });
  await wHub.withThread(wThread.id, async () => {
    const wt = await wHub.thread(wThread.id);
    wt.cards.push({ id: 'w-q', kind: 'question', title: 'Wait question', options: [{ id: 'a', label: 'A' }], answered: false, at: '2026-01-01T00:00:00.000Z' });
    wt.sessions = [{
      name: wOrig,
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: true,
      ready: true,
      status: 'ready',
      session_instance: 'inst-wait-orig',
      pane_generation: 1,
      queue: [
        {
          id: 'w-fu',
          source: 'follow_update',
          submit_id: 'w-sub',
          text: 'update',
          at: '2026-01-01T00:00:01.000Z',
          _lead_input: { state: 'possible_dispatch', protocol: 'enrolled', session_instance: 'inst-wait-orig', pane_generation: 1 },
          follow_update_facts: [{ key: 'wk:1' }],
        },
        { id: 'w-u1', source: 'user', text: 'wait queued chat', at: '2026-01-01T00:00:02.000Z' },
      ],
    }];
    await wHub.save(wt);
  });
  await routeCall(wHub, 'POST', `/threads/${wThread.id}/cards/w-q/press`, { action: 'picked', value: 'A' });
  // Force slot waiting by pausing all accounts.
  await settings.update(wHub, (v) => { v.lead_order = ['gpt', 'any']; v.accounts.forEach((a) => { a.paused = true; }); });

  const wRes = await routeCall(wHub, 'POST', `/threads/${wThread.id}/project-lead-resume-chat`, {});
  assert.equal(wRes.status, 200);
  assert.equal(wRes.body.resumed, true);
  assert.equal(wRes.body.waiting, true);
  assert.equal(wRes.body.session.status, 'waiting');

  const wSaved = await wHub.thread(wThread.id);
  const wWaitSession = wSaved.sessions.find((s) => s.name === wRes.body.session.name);
  assert.equal(wWaitSession.status, 'waiting');
  assert.equal(wWaitSession.restart_attempt, undefined);
  assert.equal(wWaitSession.recovery_start, true);
  assert.equal(wWaitSession.follow_update_recovery_waiting, true);
  assert.equal(wWaitSession.queue.length, 2);
  assert.match(wWaitSession.queue[1].text, /Wait question/);

  // Another user message during waiting queues onto the waiting lead.
  await routeCall(wHub, 'POST', `/threads/${wThread.id}/messages`, { text: 'wait during slot' });

  // Open slot & retryWaiting -> promotes waiting session and delivers all 3 queued messages in order!
  await settings.update(wHub, (v) => { v.accounts.forEach((a) => { a.paused = false; }); });
  await sessions.retryWaiting(wHub);
  await emitMachineEvent(wHub, waitFix.machine.secret, wThread.id, wWaitSession.name, 'ready');
  await emitMachineEvent(wHub, waitFix.machine.secret, wThread.id, wWaitSession.name, 'turn-ended');
  const wMachine = waitFix.machine.sessions.get(wWaitSession.name);
  assert.ok(wMachine);
  await drainWithTurnEnds(wHub, waitFix.machine.secret, wThread.id, wWaitSession.name, wMachine, 3);
  assert.deepEqual((wMachine.submits || []).map((s) => s.split('\n\n[wc:follow-through]')[0]), [
    'wait queued chat',
    '[card w-q] picked: A',
    'wait during slot',
  ]);
});

test('replacement identity guard: rejects numeric attempt and never adopts or transfers on mismatching or incomplete identity', async (t) => {
  // 1. Validate machine boundary rejects numeric restart_attempt while recovery sends string UUID.
  let mutateStartResponse = null;
  const { hub, machine } = await hubFixture(t, {
    wireHooks: {
      mutateStartResponse: (res, body) => (mutateStartResponse ? mutateStartResponse(res, body) : res),
    },
  });
  await assert.rejects(
    () => hub.call('hub', '/v1/sessions', 'POST', { name: 'num-test', role: 'lead', cli: 'codex', provider: 'gpt', restart_attempt: 1 }),
    /invalid restart_attempt/,
  );

  const delivery = makeFakeDelivery();
  hub.followDelivery = delivery;
  const thread = await projectLead.ensure(hub, { machine: 'hub', path: project });
  const origLead = `wc-${thread.id}-lead`;
  const repName = `wc-${thread.id}-lead-2`;
  seedMachineSession(machine, thread.id, origLead, { session_instance: 'inst-m1', pane_generation: 1, running: false, status: 'stopped' });
  await hub.withThread(thread.id, async () => {
    const th = await hub.thread(thread.id);
    th.sessions = [{
      name: origLead,
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: false,
      ready: false,
      status: 'stopped',
      ended_at: '2026-01-01T00:00:02.000Z',
      session_instance: 'inst-m1',
      pane_generation: 1,
      queue: [
        {
          id: 'fu-m1',
          source: 'follow_update',
          submit_id: 'sub-m1',
          text: 'update',
          at: '2026-01-01T00:00:00.000Z',
          _lead_input: { state: 'possible_dispatch', protocol: 'enrolled', session_instance: 'inst-m1', pane_generation: 1 },
        },
        { id: 'u-m1', source: 'user', text: 'do not lose me', at: '2026-01-01T00:00:01.000Z' },
      ],
    }];
    await hub.save(th);
  });

  // 2. Fake/corrupt POST /v1/sessions reply returning wrong restart_attempt or empty session_instance refuses adoption/transfer.
  const badAttemptId = crypto.randomUUID();
  await hub.withThread(thread.id, async () => {
    const th = await hub.thread(thread.id);
    th._project_follow_recovery = {
      op_id: 'op-bad-start',
      original_session: origLead,
      original_binding: { session_name: origLead, thread_id: thread.id, session_instance: 'inst-m1', pane_generation: 1, submit_id: 'sub-m1', protocol: 'enrolled' },
      submit_id: 'sub-m1',
      stop_dispatched: true,
      stop_admitted: true,
      stop_confirmed: true,
      replacement_name: repName,
      replacement_attempt: badAttemptId,
      replacement_token: 'tok-m1',
      replacement_body: null,
      replacement_placement: null,
      last_error: null,
    };
    projectFollow.authorizeFollowWrite(th);
    await hub.save(th);
  });

  // Case A: POST reply returns missing/mismatching restart_attempt.
  mutateStartResponse = (res) => ({ ...res, restart_attempt: undefined });
  await assert.rejects(() => recovery.resume(hub, thread.id), /identity mismatch/);
  let afterMismatch = await hub.thread(thread.id);
  assert.ok(afterMismatch._project_follow_recovery);
  assert.equal(afterMismatch.sessions.some((s) => s.name === repName), false);
  assert.equal((afterMismatch.sessions.find((s) => s.name === origLead).queue || []).length, 2);

  // Case B: GET /v1/sessions replay sees same-name session with mismatching restart_attempt -> must NOT adopt/transfer!
  machine.sessions.get(repName).restart_attempt = 'other-attempt-uuid';
  await assert.rejects(() => recovery.resume(hub, thread.id), /identity mismatch/);
  const schedMismatch = await recovery.schedule(hub, thread.id);
  assert.equal(schedMismatch.resumed, false);
  afterMismatch = await hub.thread(thread.id);
  assert.ok(afterMismatch._project_follow_recovery);
  assert.equal(afterMismatch.sessions.some((s) => s.name === repName), false);
  assert.equal((afterMismatch.sessions.find((s) => s.name === origLead).queue || []).length, 2);

  // Case C: GET /v1/sessions has empty session_instance -> must NOT adopt/transfer!
  machine.sessions.get(repName).restart_attempt = badAttemptId;
  machine.sessions.get(repName).session_instance = '';
  mutateStartResponse = null;
  await assert.rejects(() => recovery.resume(hub, thread.id), /identity mismatch/);
  afterMismatch = await hub.thread(thread.id);
  assert.equal(afterMismatch.sessions.some((s) => s.name === repName), false);

  // Restore exact matching identity -> now schedule/resume adopts & transfers cleanly!
  machine.sessions.get(repName).session_instance = 'inst-rep-valid';
  const adopted = await recovery.resume(hub, thread.id);
  assert.equal(adopted.resumed, true);
  assert.equal(adopted.session.name, repName);
  const doneThread = await hub.thread(thread.id);
  assert.equal(doneThread._project_follow_recovery, undefined);
  assert.equal(doneThread.sessions.find((s) => s.name === repName).queue.map((e) => e.id).join(','), 'u-m1');
});

test('recovery stop binding & settled before admission: uses original binding across session mutation and cancels after hub restart with zero stop/launch', async (t) => {
  const { state, machine } = await hubFixture(t);
  const hub1 = new Hub({ stateDir: state });
  wireTruthfulMachine(hub1, machine);

  const thread = await projectLead.ensure(hub1, { machine: 'hub', path: project });
  const origLead = `wc-${thread.id}-lead`;
  // Original attempt was enrolled at inst-orig-gen2, pane_generation: 2.
  seedMachineSession(machine, thread.id, origLead, {
    session_instance: 'inst-orig-gen2',
    pane_generation: 2,
  });

  await hub1.withThread(thread.id, async () => {
    const th = await hub1.thread(thread.id);
    th.sessions = [{
      name: origLead,
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: true,
      ready: true,
      status: 'ready',
      // Simulate mutable session fields drifting AFTER entry was queued:
      session_instance: 'inst-mutated-later',
      pane_generation: 99,
      _lead_input_enrollment: { state: 'committed' },
      queue: [
        {
          id: 'fu-bind',
          source: 'follow_update',
          submit_id: 'sub-bind',
          text: 'update text',
          at: '2026-01-01T00:00:00.000Z',
          _lead_input: {
            state: 'possible_dispatch',
            protocol: 'legacy',
            session_instance: 'inst-orig-gen2',
            pane_generation: 2,
          },
          follow_update_facts: [{ key: 'kb:1' }],
        },
        { id: 'u-bind', source: 'user', text: 'after settle wake me', at: '2026-01-01T00:00:01.000Z' },
      ],
    }];
    // Save local stop_dispatched intent BEFORE machine ever received DELETE (simulating crash mid-dispatch).
    th._project_follow_recovery = {
      op_id: 'op-stop-intent',
      created_at: '2026-01-01T00:00:02.000Z',
      updated_at: '2026-01-01T00:00:02.000Z',
      original_session: origLead,
      original_binding: {
        session_name: origLead,
        thread_id: thread.id,
        session_instance: 'inst-orig-gen2',
        pane_generation: 2,
        submit_id: 'sub-bind',
        protocol: 'legacy',
      },
      submit_id: 'sub-bind',
      stop_dispatched: true,
      stop_admitted: false,
      stop_confirmed: false,
      replacement_name: null,
      replacement_attempt: null,
      replacement_token: null,
      replacement_body: null,
      replacement_placement: null,
      last_error: null,
    };
    projectFollow.authorizeFollowWrite(th);
    await hub1.save(th);
  });
  hub1.close();

  // Machine receives matching late proof BEFORE ever admitting stop; pre-stop reconcile hasn't seen it yet
  // so DELETE ?follow_update_recovery=1 runs and returns {state:'settled'}.
  const settledOutcome = 'consumed';
  const hub2 = new Hub({ stateDir: state });
  t.after(() => { try { hub2.close(); } catch {} });
  let reconcileCalledWith = null;
  let settledMutator = null;
  const delivery2 = makeFakeDelivery({
    reconcileAttempt: async (_hub, _tid, opts) => {
      reconcileCalledWith = opts;
      // Return unresolved on pre-check so DELETE ?follow_update_recovery=1 executes on the machine wire,
      // then resolve when invoked again after machine settled reply!
      if (wire2.settledDeletes.length > 0) return { resolved: true, outcome: settledOutcome };
      return { resolved: false, outcome: 'uncertain' };
    },
  });
  hub2.followDelivery = delivery2;
  const wire2 = wireTruthfulMachine(hub2, machine, {
    settledForStop: () => settledOutcome,
    mutateSettledReply: (reply) => (settledMutator ? settledMutator(reply) : reply),
  });

  // First test: mismatched settled reply from machine must NOT cancel op!
  settledMutator = (reply) => ({ ...reply, pane_generation: 999 });
  await assert.rejects(() => recovery.resume(hub2, thread.id), /does not match operation binding/);
  assert.ok((await hub2.thread(thread.id))._project_follow_recovery);
  assert.equal(wire2.actualStops.length, 0);
  assert.equal(wire2.starts.length, 0);

  // Restore exact settled reply: DELETE uses saved original_binding (not mutated session!),
  // reconciles the exact old attempt, cancels op cleanly, and performs ZERO actual stops or launches!
  settledMutator = null;
  const res = await recovery.resume(hub2, thread.id);
  assert.equal(res.resumed, false);
  assert.equal(res.cancelled, true);
  assert.equal(res.reason, 'consumed');
  assert.equal(wire2.genericDeletes.length, 0);
  assert.equal(wire2.actualStops.length, 0);
  assert.equal(wire2.starts.length, 0);
  assert.equal(machine.sessions.get(origLead).running, true); // Pane stayed alive!
  assert.deepEqual(reconcileCalledWith, { sessionName: origLead, submitId: 'sub-bind' });
  const lastRecoveryDelete = wire2.recoveryDeletes.at(-1);
  assert.deepEqual(lastRecoveryDelete.body, {
    operation_id: 'op-stop-intent',
    thread_id: thread.id,
    session_instance: 'inst-orig-gen2',
    pane_generation: 2,
    submit_id: 'sub-bind',
    protocol: 'legacy',
  });
  assert.equal((await hub2.thread(thread.id))._project_follow_recovery, undefined);

  // Also test schedule() after saved stop_dispatched crash with late no_effect proof via DELETE ?settled:
  await hub2.withThread(thread.id, async () => {
    const th = await hub2.thread(thread.id);
    th._project_follow_recovery = {
      op_id: 'op-stop-intent-2',
      created_at: '2026-01-01T00:00:05.000Z',
      updated_at: '2026-01-01T00:00:05.000Z',
      original_session: origLead,
      original_binding: {
        session_name: origLead,
        thread_id: thread.id,
        session_instance: 'inst-orig-gen2',
        pane_generation: 2,
        submit_id: 'sub-bind',
        protocol: 'legacy',
      },
      submit_id: 'sub-bind',
      stop_dispatched: true,
      stop_admitted: false,
      stop_confirmed: false,
      last_error: null,
    };
    projectFollow.authorizeFollowWrite(th);
    await hub2.save(th);
  });
  const settledNoEffect = await recovery.schedule(hub2, thread.id);
  assert.equal(settledNoEffect.resumed, false);
  assert.equal(settledNoEffect.cancelled, true);
  assert.equal(wire2.actualStops.length, 0);
  assert.equal(wire2.starts.length, 0);
  assert.equal((await hub2.thread(thread.id))._project_follow_recovery, undefined);
});

test('D19 zero-input Resume, publicStatus privacy, failed-op background reconcile vs explicit retry, and no-live-lead durable queue', async (t) => {
  let failStopErr = Object.assign(new Error('machine offline during stop'), { status: 503 });
  let failStartOnce = false;
  let forceStartAdmittedAndDrop = false;
  const { hub, machine, wire } = await hubFixture(t, {
    wireHooks: {
      failStop: () => failStopErr,
      interceptCall: async ({ endpoint, method, body, origCall }) => {
        if (endpoint === '/v1/sessions' && method === 'POST' && forceStartAdmittedAndDrop) {
          forceStartAdmittedAndDrop = false;
          await origCall('hub', endpoint, method, body);
          const created = machine.sessions.get(body.name);
          if (created) {
            created.thread_id = body.thread_id;
            created.restart_attempt = body.restart_attempt;
            created.session_instance = `inst-${body.name}`;
            created.pane_generation = 1;
            created.project_lead = true;
            created.follow_update_protocol = 1;
          }
          throw Object.assign(new Error('start reply dropped after admission'), { status: 503 });
        }
        if (endpoint === '/v1/sessions' && method === 'POST' && failStartOnce) {
          failStartOnce = false;
          throw Object.assign(new Error('start failed cleanly'), { status: 503 });
        }
        return undefined;
      },
    },
  });
  const delivery = makeFakeDelivery();
  hub.followDelivery = delivery;

  const thread = await projectLead.ensure(hub, { machine: 'hub', path: project });
  const origLead = `wc-${thread.id}-lead`;
  seedMachineSession(machine, thread.id, origLead, { session_instance: 'inst-z', pane_generation: 1 });

  const secretCardQuestion = 'CONFIDENTIAL_CARD_QUESTION_TEXT';
  await hub.withThread(thread.id, async () => {
    const th = await hub.thread(thread.id);
    th.cards.push(
      {
        id: 'q-zero-op',
        kind: 'question',
        title: secretCardQuestion,
        question: secretCardQuestion,
        options: [{ id: 'opt1', label: 'ChoiceAlpha' }, { id: 'opt2', label: 'ChoiceBeta' }],
        answered: false,
        at: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'n-zero-op',
        kind: 'needs',
        title: 'CONFIDENTIAL_NEEDS_TITLE',
        actions: [{ label: 'Approve' }, { label: 'Deny' }],
        answered: false,
        at: '2026-01-01T00:00:00.500Z',
      },
    );
    th.sessions = [{
      name: origLead,
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: true,
      ready: true,
      status: 'ready',
      session_instance: 'inst-z',
      pane_generation: 1,
      queue: [
        {
          id: 'fu-zero',
          source: 'follow_update',
          submit_id: 'sub-zero',
          text: 'SECRET_FOLLOW_UPDATE_BODY',
          at: '2026-01-01T00:00:01.000Z',
          _lead_input: { state: 'possible_dispatch', protocol: 'enrolled', session_instance: 'inst-z', pane_generation: 1 },
          follow_update_facts: [{ key: 'kz:1' }],
        },
      ],
    }];
    await hub.save(th);
  });

  // 1. Stop failure persists op ownership & publicStatus with ZERO queued inputs and NO secret/card leaks!
  await assert.rejects(() => recovery.resume(hub, thread.id), /machine offline/);
  let saved = await hub.thread(thread.id);
  assert.ok(saved._project_follow_recovery);
  assert.equal(saved._project_follow_recovery.last_error_phase, 'stop');
  const pubFailedStop = recovery.publicStatus(hub, saved);
  assert.deepEqual(Object.keys(pubFailedStop).sort(), ['blocks_send_now', 'paused_reason', 'resume_chat', 'state', 'text']);
  assert.equal(pubFailedStop.resume_chat, true);
  assert.equal(pubFailedStop.blocks_send_now, true);
  const pubSerialized = JSON.stringify(pubFailedStop);
  assert.equal(pubSerialized.includes(secretCardQuestion), false);
  assert.equal(pubSerialized.includes(saved._project_follow_recovery.op_id), false);

  // Background schedule MUST NOT retry failed stop!
  const stopCallsBefore = wire.recoveryDeletes.length;
  const bgStopResult = await recovery.schedule(hub, thread.id);
  assert.equal(bgStopResult.resumed, false);
  assert.equal(bgStopResult.waitingForResume, true);
  assert.equal(wire.recoveryDeletes.length, stopCallsBefore);

  // 2. Allow stop, then fail start cleanly -> NO live lead exists, op owns conversation!
  failStopErr = null;
  failStartOnce = true;
  await assert.rejects(() => recovery.resume(hub, thread.id), /start failed cleanly/);
  saved = await hub.thread(thread.id);
  assert.equal(saved.sessions.some((s) => s.live), false);
  assert.ok(saved._project_follow_recovery);
  assert.equal(saved._project_follow_recovery.stop_confirmed, true);
  assert.equal(saved._project_follow_recovery.last_error_phase, 'start');
  const pubFailedStart = recovery.publicStatus(hub, saved);
  assert.equal(pubFailedStart.resume_chat, true);
  assert.equal(pubFailedStart.blocks_send_now, true);
  const pubStartStr = JSON.stringify(pubFailedStart);
  assert.equal(pubStartStr.includes(saved._project_follow_recovery.replacement_token), false);
  assert.equal(pubStartStr.includes(secretCardQuestion), false);
  assert.equal(pubStartStr.includes('ChoiceAlpha'), false);

  // Background schedule must NOT retry failed start when nothing is admitted on machine!
  const startsBefore = wire.starts.length;
  const bgStartResult = await recovery.schedule(hub, thread.id);
  assert.equal(bgStartResult.waitingForResume, true);
  assert.equal(wire.starts.length, startsBefore);

  // While op owns conversation with ZERO live leads, durable user chat & card answer enqueue without launching!
  const noLeadChat = await routeCall(hub, 'POST', `/threads/${thread.id}/messages`, { text: 'Chat with no live lead' });
  assert.equal(noLeadChat.status, 202);
  assert.equal(noLeadChat.body.queued, true);
  const noLeadCard = await routeCall(hub, 'POST', `/threads/${thread.id}/cards/q-zero-op/press`, { action: 'picked', value: 'ChoiceAlpha' });
  assert.equal(noLeadCard.status, 202);
  assert.equal(noLeadCard.body.queued, true);
  const noLeadNeeds = await routeCall(hub, 'POST', `/threads/${thread.id}/cards/n-zero-op/press`, { action: 'picked', value: 'Approve' });
  assert.equal(noLeadNeeds.status, 202);
  assert.equal(noLeadNeeds.body.queued, true);
  assert.equal(wire.starts.length, startsBefore);

  // 3. Explicit resume admits replacement on machine and drops reply -> sets last_error AND machine has replacement.
  // Background schedule() CAN reconcile that existing admitted replacement and drain queued chat + saved answer!
  forceStartAdmittedAndDrop = true;
  await assert.rejects(() => recovery.resume(hub, thread.id), /start reply dropped/);
  assert.equal(wire.starts.length, startsBefore + 1);
  const afterDropStartCount = wire.starts.length;
  const bgAdopts = await recovery.schedule(hub, thread.id);
  assert.equal(bgAdopts.resumed, true);
  assert.equal(wire.starts.length, afterDropStartCount); // Adopted via GET without re-launching!
  saved = await hub.thread(thread.id);
  assert.equal(recovery.publicStatus(hub, saved), null);
  assert.equal(saved.cards.find((c) => c.id === 'q-zero-op').answered_value, 'ChoiceAlpha');
  assert.equal(saved.cards.find((c) => c.id === 'n-zero-op').answered_value, 'Approve');
  const repName = bgAdopts.session.name;
  await emitMachineEvent(hub, machine.secret, thread.id, repName, 'ready');
  await emitMachineEvent(hub, machine.secret, thread.id, repName, 'turn-ended');
  const repM = machine.sessions.get(repName);
  await drainWithTurnEnds(hub, machine.secret, thread.id, repName, repM, 3);
  assert.deepEqual(repM.submits.map((s) => s.split('\n\n[wc:follow-through]')[0]), [
    'Chat with no live lead',
    '[card q-zero-op] picked: ChoiceAlpha',
    '[card n-zero-op] picked: Approve',
  ]);
  assert.match(repM.raw_submits[1], /CONFIDENTIAL_CARD_QUESTION_TEXT/);
  assert.match(repM.raw_submits[1], /ChoiceAlpha/);
  assert.match(repM.raw_submits[2], /CONFIDENTIAL_NEEDS_TITLE/);
  assert.match(repM.raw_submits[2], /Approve/);

  // 4. Separate D19 zero-input Resume: zero queued user/card inputs at all -> quiet replacement with zero submits!
  await settings.update(hub, (v) => { v.saved_dirs.push({ machine: 'hub', path: '/tmp/project-zero', name: 'project-zero' }); });
  const zThread = await projectLead.ensure(hub, { machine: 'hub', path: '/tmp/project-zero' });
  const zOrig = `wc-${zThread.id}-lead`;
  seedMachineSession(machine, zThread.id, zOrig, { session_instance: 'inst-z2', pane_generation: 1 });
  await hub.withThread(zThread.id, async () => {
    const th = await hub.thread(zThread.id);
    th.sessions = [{
      name: zOrig,
      role: 'lead',
      cli: 'codex',
      provider: 'gpt',
      live: true,
      ready: true,
      status: 'ready',
      session_instance: 'inst-z2',
      pane_generation: 1,
      queue: [{
        id: 'z-fu',
        source: 'follow_update',
        submit_id: 'z-sub',
        text: 'update',
        at: '2026-01-01T00:00:00.000Z',
        _lead_input: { state: 'possible_dispatch', protocol: 'enrolled', session_instance: 'inst-z2', pane_generation: 1 },
      }],
    }];
    await hub.save(th);
  });
  const zRes = await routeCall(hub, 'POST', `/threads/${zThread.id}/project-lead-resume-chat`, {});
  assert.equal(zRes.status, 200);
  assert.equal(zRes.body.resumed, true);
  await emitMachineEvent(hub, machine.secret, zThread.id, zRes.body.session.name, 'ready');
  await emitMachineEvent(hub, machine.secret, zThread.id, zRes.body.session.name, 'turn-ended');
  await hub.retryQueues();
  const zMachine = machine.sessions.get(zRes.body.session.name);
  assert.equal((zMachine.raw_submits || []).length, 0);
  const zChat = (await routeCall(hub, 'GET', `/threads/${zThread.id}/chat`)).body;
  assert.equal(zChat.items.length, 0);
  assert.equal((await hub.thread(zThread.id)).unread, undefined);
});

test('late evidence after an admitted stop with a lost reply completes the same recovery', async (t) => {
  let lateEvidence = false;
  const { hub, machine, wire } = await hubFixture(t, {
    wireHooks: {
      settledForStop: () => (lateEvidence ? 'consumed' : null),
      pendingStop: () => {
        if (lateEvidence) return false;
        throw Object.assign(new Error('stop reply lost after admission'), { status: 503 });
      },
    },
  });
  const delivery = makeFakeDelivery({
    reconcileAttempt: () => ({ outcome: lateEvidence ? 'consumed' : 'uncertain' }),
  });
  hub.followDelivery = delivery;
  const conversation = await projectLead.ensure(hub, { machine: 'hub', path: project });
  const name = `wc-${conversation.id}-lead`;
  const instance = 'inst-stop-lost-reply';
  seedMachineSession(machine, conversation.id, name, { session_instance: instance, pane_generation: 1 });
  await hub.withThread(conversation.id, async () => {
    const thread = await hub.thread(conversation.id);
    thread.sessions = [{
      name, role: 'lead', live: true, status: 'ready', cli: 'codex', provider: 'gpt',
      session_instance: instance, pane_generation: 1,
      queue: [{
        id: 'lost-stop-update', source: 'follow_update', submit_id: 'lost-stop-submit',
        _lead_input: { state: 'uncertain', protocol: 'legacy', session_instance: instance, pane_generation: 1 },
      }],
    }];
    await hub.save(thread);
  });

  await assert.rejects(recovery.resume(hub, conversation.id), /stop reply lost/);
  const before = (await hub.thread(conversation.id))._project_follow_recovery;
  assert.equal(before.stop_dispatched, true);
  assert.equal(before.stop_admitted, false);
  assert.equal(machine.sessions.get(name).running, true);
  assert.equal(machine.sessions.get(name).follow_update_recovery_stop.operation_id, before.op_id);

  lateEvidence = true;
  const restored = await recovery.resume(hub, conversation.id);
  assert.equal(restored.resumed, true);
  assert.equal(wire.recoveryDeletes.length, 2);
  assert.equal(wire.recoveryDeletes[1].body.operation_id, before.op_id);
  assert.equal(wire.settledDeletes.length, 0);
  assert.equal(wire.actualStops.length, 1);
  assert.equal(wire.starts.length, 1);
  assert.equal((await hub.thread(conversation.id))._project_follow_recovery, undefined);
});

test('stopped exact start replay holds recovery and retries only on explicit Resume', async (t) => {
  for (const status of ['stopped', 'ended', 'failed']) {
    await t.test(status, async (t) => {
      let hideReplacement = false;
      let replayStopped = false;
      const { hub, machine, wire } = await hubFixture(t, {
        wireHooks: {
          interceptCall: async ({ endpoint, method, body }) => {
            if (endpoint === '/v1/sessions' && method === 'GET' && hideReplacement) return [];
            if (endpoint === '/v1/sessions' && method === 'POST' && replayStopped) {
              const existing = machine.sessions.get(body.name);
              return { ...existing, status, running: false };
            }
            return undefined;
          },
        },
      });
      const delivery = makeFakeDelivery();
      hub.followDelivery = delivery;
      const thread = await projectLead.ensure(hub, { machine: 'hub', path: project });
      const orig = `wc-${thread.id}-lead`;
      seedMachineSession(machine, thread.id, orig, { session_instance: 'inst-terminal', pane_generation: 1 });
      await hub.withThread(thread.id, async () => {
        const th = await hub.thread(thread.id);
        th.cards.push({ id: 'open', kind: 'question', title: 'Open', answered: false });
        th.sessions = [{ name: orig, role: 'lead', cli: 'codex', provider: 'gpt', live: true, status: 'ready',
          session_instance: 'inst-terminal', pane_generation: 1, queue: [
            { id: 'uncertain', source: 'follow_update', submit_id: 'sub-terminal', text: 'update',
              _lead_input: { state: 'possible_dispatch', protocol: 'enrolled', session_instance: 'inst-terminal', pane_generation: 1 } },
            { id: 'offline-chat', source: 'user', text: 'offline chat' },
            { id: 'offline-card', source: 'card', text: 'offline answer' },
          ] }];
        await hub.save(th);
      });
      machine.dropNextStart = true;
      await assert.rejects(recovery.resume(hub, thread.id));
      const before = await hub.thread(thread.id);
      const oldOp = before._project_follow_recovery;
      const originalQueue = structuredClone(before.sessions[0].queue);
      hideReplacement = true;
      replayStopped = true;
      await assert.rejects(recovery.resume(hub, thread.id), /replacement stopped/);
      const held = await hub.thread(thread.id);
      assert.equal(held._project_follow_recovery.op_id, oldOp.op_id);
      assert.equal(held.sessions.some((s) => s.live), false);
      assert.deepEqual(held.sessions[0].queue, originalQueue);
      assert.equal(held.cards.find((c) => c.id === 'open').answered, false);
      assert.equal(delivery.releaseCalls.length, 0);
      assert.equal(recovery.publicStatus(hub, held).resume_chat, true);
      const starts = wire.starts.length;
      assert.equal((await recovery.schedule(hub, thread.id)).waitingForResume, true);
      assert.equal(wire.starts.length, starts);
      hideReplacement = false;
      replayStopped = false;
      await assert.rejects(recovery.resume(hub, thread.id), /cannot confirm the replacement stopped/);
      assert.equal(wire.starts.length, starts);
      machine.sessions.get(oldOp.replacement_name).running = false;
      const result = await recovery.resume(hub, thread.id);
      assert.equal(result.resumed, true);
      assert.notEqual(result.session.name, oldOp.replacement_name);
      assert.notEqual(wire.starts.at(-1).restart_attempt, oldOp.replacement_attempt);
      assert.equal(wire.starts.length, starts + 1);
      const final = await hub.thread(thread.id);
      assert.equal(final._project_follow_recovery, undefined);
      assert.equal(final.cards.find((c) => c.id === 'open').answered, false);
      assert.equal(delivery.releaseCalls.length, 1);
    });
  }
});
