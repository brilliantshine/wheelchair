'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { validate, retractable } = require('../app/card.js');
const { Hub } = require('../app/hub.js');
const handoff = require('../app/handoff.js');
const privateSecrets = require('../app/private-secrets.js');
const { api, card, close, event, machinePost, setup, thread } = require('./helpers/app.js');
const { makeDir } = require('./helpers/server.js');

const TOOL_ID = '11111111-1111-4111-8111-111111111111';
const REVISION = '22222222-2222-4222-8222-222222222222';
const OP_ID = 'op_fetch';
const FAKE_SECRET = 'sk-proj-TestSecretValueForGuard9876543210';

function readJson(request) {
  return new Promise((resolve, reject) => {
    let raw = '';
    request.setEncoding('utf8');
    request.on('data', (c) => { raw += c; });
    request.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch (e) { reject(e); }
    });
    request.on('error', reject);
  });
}

// Faithful wire-contract fake for POST /v1/private-secret + submit tracking + remote machine routing.
async function withPrivateContext(work, opts = {}) {
  const context = await setup(opts);
  const broker = {
    instance: 'broker-inst-1',
    clockOffsetMs: 0,
    unhealthy: false,
    wrongVersion: false,
    refuseRevision: false,
    loseRegisterReplyOnce: false,
    outage: false,
    origin: 'https://api.example.com',
    operation_label: 'Fetch report',
    tool_label: 'Demo API',
    admissions: new Map(),
    calls: [],
    submits: [],
    deliveredSubmits: new Set(),
    deliveries: [],
    remoteOutage: false,
    remoteCalls: [],
  };

  const handleBroker = async (request, response, machineName) => {
    const body = await readJson(request);
    if (machineName === 'tool-box') {
      broker.remoteCalls.push(body);
      if (broker.remoteOutage) {
        response.writeHead(503, { 'content-type': 'application/json' });
        return response.end(JSON.stringify({ ok: false, error: 'remote broker unavailable' }));
      }
    } else {
      broker.calls.push(body);
    }
    if (broker.outage) {
      response.writeHead(503, { 'content-type': 'application/json' });
      return response.end(JSON.stringify({ ok: false, error: 'broker unavailable' }));
    }
    if (body.action === 'health') {
      if (broker.unhealthy) {
        response.writeHead(200, { 'content-type': 'application/json' });
        return response.end(JSON.stringify({ ok: false, error: 'swap check failed' }));
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end(JSON.stringify({
        ok: true,
        version: broker.wrongVersion ? 99 : 1,
        instance: broker.instance,
        now: Date.now() + broker.clockOffsetMs,
      }));
    }
    if (body.action === 'register') {
      if (body.instance !== broker.instance) {
        response.writeHead(200, { 'content-type': 'application/json' });
        return response.end(JSON.stringify({ ok: true, instance: broker.instance, state: 'restarted' }));
      }
      const existing = broker.admissions.get(body.admission_id);
      if (!existing) {
        if (broker.refuseRevision) {
          const rec = {
            instance: broker.instance,
            state: 'refused',
            deadline: body.deadline,
            tool_label: broker.tool_label,
            origin: broker.origin,
            operation_label: broker.operation_label,
            ...(broker.refuseReasonCode ? { reason_code: broker.refuseReasonCode } : {}),
            ...(broker.refuseReason !== undefined ? { reason: broker.refuseReason } : { reason: 'Revision not approved by owner' }),
          };
          broker.admissions.set(body.admission_id, rec);
          response.writeHead(200, { 'content-type': 'application/json' });
          return response.end(JSON.stringify({ ok: true, ...rec }));
        }
        const rec = {
          instance: broker.instance,
          state: 'pending',
          code: `CODE-${body.admission_id.slice(0, 6)}`,
          tool_label: broker.tool_label,
          origin: broker.origin,
          operation_label: broker.operation_label,
          deadline: body.deadline,
        };
        broker.admissions.set(body.admission_id, rec);
      }
      if (broker.loseRegisterReplyOnce) {
        broker.loseRegisterReplyOnce = false;
        response.destroy();
        request.socket?.destroy();
        return;
      }
      const rec = broker.admissions.get(body.admission_id);
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end(JSON.stringify({ ok: true, ...rec }));
    }
    if (body.action === 'status') {
      if (body.instance !== broker.instance) {
        response.writeHead(200, { 'content-type': 'application/json' });
        return response.end(JSON.stringify({ ok: true, instance: broker.instance, state: 'restarted' }));
      }
      const rec = broker.admissions.get(body.admission_id);
      response.writeHead(200, { 'content-type': 'application/json' });
      if (!rec) return response.end(JSON.stringify({ ok: true, instance: broker.instance, state: 'missing' }));
      return response.end(JSON.stringify({ ok: true, ...rec }));
    }
    if (body.action === 'cancel') {
      if (body.instance !== broker.instance) {
        response.writeHead(200, { 'content-type': 'application/json' });
        return response.end(JSON.stringify({ ok: true, instance: broker.instance, state: 'restarted' }));
      }
      const rec = broker.admissions.get(body.admission_id) || { instance: broker.instance, deadline: body.deadline };
      if (rec.state !== 'supplied') rec.state = 'cancelled';
      broker.admissions.set(body.admission_id, rec);
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end(JSON.stringify({ ok: true, ...rec }));
    }
    response.writeHead(400, { 'content-type': 'application/json' });
    return response.end(JSON.stringify({ ok: false, error: 'unsupported action' }));
  };

  const makeFrontServer = (machineName) => http.createServer(async (request, response) => {
    if (request.url === '/v1/private-secret' && request.method === 'POST') {
      return handleBroker(request, response, machineName);
    }

    if (request.method === 'POST' && /^\/v1\/(?:sessions|managed-turns)\/[^/]+\/submit$/.test(request.url)) {
      const body = await readJson(request);
      const name = decodeURIComponent(request.url.split('/')[3]);
      const key = `${name}:${body.submit_id}`;
      const duplicate = broker.deliveredSubmits.has(key);
      if (!duplicate) {
        broker.deliveredSubmits.add(key);
        broker.deliveries.push({ name, submit_id: body.submit_id, text: body.text });
      }
      broker.submits.push({ name, submit_id: body.submit_id, text: body.text, duplicate });
      response.writeHead(200, { 'content-type': 'application/json' });
      return response.end(JSON.stringify({ ok: true, duplicate }));
    }

    const upstream = http.request({
      host: '127.0.0.1',
      port: context.machine.port,
      path: request.url,
      method: request.method,
      headers: request.headers,
    }, (reply) => {
      response.writeHead(reply.statusCode, reply.headers);
      reply.pipe(response);
    });
    request.pipe(upstream);
  });

  const server = makeFrontServer('hub');
  const remoteServer = makeFrontServer('tool-box');
  const listen = (front) => new Promise((resolve, reject) => {
    front.once('error', reject);
    front.listen(0, '127.0.0.1', () => {
      front.off('error', reject);
      resolve(front.address().port);
    });
  });
  try {
    const port = await listen(server);
    const remotePort = await listen(remoteServer);
    await fs.writeFile(path.join(context.state, 'machines.json'), JSON.stringify({
      hub: { name: 'hub', address: '127.0.0.1', port, secret: context.machine.secret },
      'tool-box': { name: 'tool-box', address: '127.0.0.1', port: remotePort, secret: context.machine.secret },
    }));
    context.broker = broker;
    context.frontPort = port;
    context.remotePort = remotePort;
    context.hub = new Hub({ stateDir: context.state });
    return await work(context);
  } finally {
    await context.hub?.close();
    server.closeAllConnections?.();
    remoteServer.closeAllConnections?.();
    await Promise.all([
      new Promise((resolve) => server.close(resolve)),
      new Promise((resolve) => remoteServer.close(resolve)),
    ]);
    await close(context);
  }
}

async function markLeadReady(context, threadId, leadName) {
  await event(context, threadId, leadName, 'ready');
  await event(context, threadId, leadName, 'turn-ended');
  await context.hub.withThread(threadId, async () => {
    const th = await context.hub.thread(threadId);
    const l = th.sessions.find((s) => s.name === leadName);
    l.ready = true;
    l.turn_ended = true;
    await context.hub.save(th);
  });
}

async function endLead(context, threadId, leadName, slug) {
  await context.hub.withThread(threadId, async () => {
    const th = await context.hub.thread(threadId);
    const l = th.sessions.find((s) => s.name === leadName);
    if (slug) th.slug = slug;
    l.live = false;
    l.status = 'stopped';
    l.ended_at = new Date().toISOString();
    await context.hub.save(th);
  });
}

async function rawApi(context, route, options = {}) {
  const method = options.method || 'GET';
  const headers = {};
  headers['x-graph-token'] = context.server.token;
  if (method !== 'GET') headers.origin = new URL(context.server.url).origin;
  if (options.contentType) headers['content-type'] = options.contentType;
  const url = new URL(`${context.server.url}/api${route}`);
  const response = await fetch(url, { method, headers, body: options.body });
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: response.status, body };
}

test('§3.1 card validation enforces strict private_secret schema, roles, no URLs and no credentials', () => {
  assert.equal(validate('private_secret', { tool_id: TOOL_ID, revision: REVISION, why: 'Call API', operation_id: OP_ID }, 'lead').ok, true);
  assert.equal(validate('private_secret', { tool_id: TOOL_ID, revision: REVISION, why: 'Call API' }, 'lead').ok, true);
  assert.equal(validate('private_secret', { tool_id: TOOL_ID, revision: REVISION, why: 'Call API' }, 'worker').ok, false);
  assert.equal(validate('private_secret', { tool_id: TOOL_ID, revision: REVISION, why: 'Call API', url: 'https://evil.example' }, 'lead').ok, false);
  assert.equal(validate('private_secret', { tool_id: TOOL_ID, revision: REVISION, why: 'Call API', origin: 'https://evil.example' }, 'lead').ok, false);
  assert.equal(validate('private_secret', { tool_id: TOOL_ID, revision: REVISION, why: 'Call API', extra: 1 }, 'lead').ok, false);
  assert.equal(validate('private_secret', { tool_id: 'https://evil.example', revision: REVISION, why: 'Call API' }, 'lead').ok, false);
  assert.equal(validate('private_secret', { tool_id: TOOL_ID, revision: REVISION, why: 'Send to https://evil.example' }, 'lead').ok, false);
  assert.equal(validate('private_secret', { tool_id: TOOL_ID, revision: REVISION, why: `Use ${FAKE_SECRET}` }, 'lead').ok, false);
});

test('§3.2-3.3 admission, clock bounds (±45s pass, ±65s fail), broker origin/operation_label, refusal vs unavailable, and conservative grant clock translation', async () => {
  await withPrivateContext(async (context) => {
    const t = await thread(context);
    const storedT = await context.hub.thread(t.id);
    const lead = storedT.sessions.find((s) => s.role === 'lead');
    assert.ok(lead.local_run_id);

    // +45s ahead succeeds and populates broker-owned origin & operation_label
    context.broker.clockOffsetMs = 45_000;
    const res1 = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Fetch report', operation_id: OP_ID,
    });
    assert.equal(res1.status, 202);
    const chat1 = await api(context, `/threads/${t.id}/chat`);
    const c1 = chat1.body.cards.find((c) => c.id === res1.body.id);
    assert.equal(c1.data.state, 'waiting');
    assert.ok(c1.data.code);
    assert.equal(c1.data.tool_label, 'Demo API');
    assert.equal(c1.data.origin, 'https://api.example.com');
    assert.equal(c1.data.operation_label, 'Fetch report');
    assert.equal(c1.data.machine, 'hub');
    assert.equal(typeof c1.data.expires_at, 'number');
    assert.equal(c1.data.url, undefined);

    // Conservative grant_expires_at clock translation: broker is +45s ahead, so translated <= brokerGrant - 45s
    const adm1Id = Object.keys((await context.hub.thread(t.id)).private_secret_admissions)[0];
    const brokerGrantExp = Date.now() + 45_000 + 8 * 3600 * 1000;
    context.broker.admissions.get(adm1Id).state = 'supplied';
    context.broker.admissions.get(adm1Id).grant_expires_at = brokerGrantExp;
    await privateSecrets.reconcileAll(context.hub);
    const chat1Supplied = await api(context, `/threads/${t.id}/chat`);
    const c1Supplied = chat1Supplied.body.cards.find((c) => c.id === res1.body.id);
    assert.equal(c1Supplied.data.state, 'supplied');
    assert.equal(c1Supplied.data.code, undefined);
    assert.ok(c1Supplied.data.grant_expires_at <= brokerGrantExp - 44_000);

    // Expired grant_expires_at is NOT claimed as active
    const resExp = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Old grant test',
    });
    const thAfterExp = await context.hub.thread(t.id);
    const admExpId = Object.values(thAfterExp.private_secret_admissions).find((a) => a.card_id === resExp.body.id).admission_id;
    context.broker.admissions.get(admExpId).state = 'supplied';
    context.broker.admissions.get(admExpId).grant_expires_at = Date.now() - 5000;
    await privateSecrets.reconcileAll(context.hub);
    const cExp = (await api(context, `/threads/${t.id}/chat`)).body.cards.find((c) => c.id === resExp.body.id);
    assert.equal(cExp.data.state, 'supplied');
    assert.equal(cExp.data.grant_expires_at, undefined);

    // -45s behind succeeds
    context.broker.clockOffsetMs = -45_000;
    const res2 = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Second fetch',
    });
    assert.equal(res2.status, 202);

    // +65s ahead fails closed locally as unavailable with no code
    context.broker.clockOffsetMs = 65_000;
    const res3 = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Clock skew too large',
    });
    assert.equal(res3.status, 202);
    const c3 = (await api(context, `/threads/${t.id}/chat`)).body.cards.find((c) => c.id === res3.body.id);
    assert.equal(c3.data.state, 'unavailable');
    assert.equal(c3.data.code, undefined);

    // Owner-approval refusal is distinct from unavailable
    context.broker.clockOffsetMs = 0;
    context.broker.refuseRevision = true;
    const res4 = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Needs approval',
    });
    assert.equal(res4.status, 202);
    const c4 = (await api(context, `/threads/${t.id}/chat`)).body.cards.find((c) => c.id === res4.body.id);
    assert.equal(c4.data.state, 'refused');
    assert.equal(c4.data.code, undefined);
    assert.notEqual(c4.data.reason, c3.data.reason);
    assert.match(c4.data.reason, /approved/i);
  });
});

test('§3.4 replay before card publication, metadata mismatch refusal, lost register reply, and remote tool-machine routing', async () => {
  await withPrivateContext(async (context) => {
    const t = await thread(context, { machine: 'tool-box' });
    const lead = t.sessions.find((s) => s.role === 'lead');
    await markLeadReady(context, t.id, lead.name);

    context.broker.loseRegisterReplyOnce = true;
    const deliveryId = crypto.randomUUID();
    const first = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: deliveryId, kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Lost reply test',
    });
    assert.equal(first.status, 503);
    assert.ok(context.broker.remoteCalls.some((c) => c.action === 'register'));

    const mismatch = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: deliveryId, kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Changed why!',
    });
    assert.equal(mismatch.status, 422);

    const replay = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: deliveryId, kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Lost reply test',
    });
    assert.equal(replay.status, 202);
    const stored = await context.hub.thread(t.id);
    assert.equal(Object.keys(stored.private_secret_admissions).length, 1);
    assert.equal(stored.cards.filter((c) => c.kind === 'private_secret').length, 1);

    // Even if thread.machine changes, reconciliation uses recorded admission target machine ('tool-box')
    const remoteBefore = context.broker.remoteCalls.length;
    await context.hub.withThread(t.id, async () => {
      const th = await context.hub.thread(t.id);
      th.machine = 'hub';
      await context.hub.save(th);
    });
    await privateSecrets.reconcileAll(context.hub);
    assert.ok(context.broker.remoteCalls.length > remoteBefore);
  });
});

test('§3.5 original-broker identity check, push endpoint removed, outage past deadline, restart -> unconfirmed, delayed original response -> supplied, no downgrade', async () => {
  await withPrivateContext(async (context) => {
    const t = await thread(context);
    const lead = t.sessions.find((s) => s.role === 'lead');
    await markLeadReady(context, t.id, lead.name);

    // Generic machine-to-hub push endpoint is removed
    const pushRemoved = await machinePost(context, '/machine/private-secret-outcome', {
      ok: true, instance: 'broker-inst-1', admission_id: 'fake', state: 'supplied',
    });
    assert.equal(pushRemoved.status, 404);

    const res = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Outage test',
    });
    assert.equal(res.status, 202);
    const admId = Object.keys((await context.hub.thread(t.id)).private_secret_admissions)[0];

    // Unit check: applyBrokerOutcomeLocked rejects purported terminal response from a DIFFERENT instance
    await context.hub.withThread(t.id, async () => {
      const th = await context.hub.thread(t.id);
      const adm = th.private_secret_admissions[admId];
      const bogus = privateSecrets.applyBrokerOutcomeLocked(context.hub, th, adm, {
        ok: true, instance: 'broker-inst-2', state: 'supplied', grant_expires_at: Date.now() + 3600_000,
      });
      assert.equal(bogus.changed, false);
      assert.equal(adm.state, 'waiting');
    });

    // Broker outage past hub_deadline -> unavailable (no code), archive & quietReason stay blocked
    context.broker.outage = true;
    await privateSecrets.reconcileAll(context.hub);
    const cardDuring = (await api(context, `/threads/${t.id}/chat`)).body.cards.find((c) => c.id === res.body.id);
    assert.equal(cardDuring.data.state, 'unavailable');
    assert.equal(cardDuring.data.code, undefined);

    await context.hub.withThread(t.id, async () => {
      const th = await context.hub.thread(t.id);
      th.private_secret_admissions[admId].hub_deadline = Date.now() - 1000;
      await context.hub.save(th);
    });
    const archBlocked = await api(context, `/threads/${t.id}/archive`, { method: 'POST', body: {} });
    assert.equal(archBlocked.status, 409);
    assert.ok(handoff.quietReason(context.hub, await context.hub.thread(t.id)));

    // Broker comes back with original instance returning 'closed' -> unconfirmed + notice
    context.broker.outage = false;
    context.broker.admissions.get(admId).state = 'closed';
    await privateSecrets.reconcileAll(context.hub);

    const cardAfterClosed = (await api(context, `/threads/${t.id}/chat`)).body.cards.find((c) => c.id === res.body.id);
    assert.equal(cardAfterClosed.data.state, 'unconfirmed');
    assert.equal(cardAfterClosed.data.code, undefined);
    assert.ok(context.broker.deliveries.some((s) => s.text.includes('supply unconfirmed')));

    // Delayed definitive outcome from original authenticated broker via bounded re-check
    await event(context, t.id, lead.name, 'turn-ended');
    await context.hub.withThread(t.id, async () => {
      const th = await context.hub.thread(t.id);
      const l = th.sessions.find((s) => s.name === lead.name);
      l.ready = true;
      l.turn_ended = true;
      await context.hub.save(th);
    });
    const grantExp = Date.now() + 8 * 3600 * 1000;
    context.broker.admissions.get(admId).state = 'supplied';
    context.broker.admissions.get(admId).grant_expires_at = grantExp;
    await privateSecrets.reconcileAdmission(context.hub, t.id, admId, { allowCreate: false, recheck: true });

    const cardLate = (await api(context, `/threads/${t.id}/chat`)).body.cards.find((c) => c.id === res.body.id);
    assert.equal(cardLate.data.state, 'supplied');
    assert.equal(cardLate.data.grant_expires_at, undefined);
    assert.equal(cardLate.data.code, undefined);
    assert.ok(context.broker.deliveries.some((s) => s.text.includes('private secret supplied')));

    // Independent deduplication: second reconcile does not enqueue duplicate definitive notice,
    // and restart response never downgrades supplied -> unconfirmed.
    const countBefore = context.broker.deliveries.length;
    await context.hub.withThread(t.id, async () => {
      const th = await context.hub.thread(t.id);
      const adm = th.private_secret_admissions[admId];
      const downgrade = privateSecrets.applyBrokerOutcomeLocked(context.hub, th, adm, {
        ok: true, instance: 'broker-inst-2', state: 'restarted',
      });
      assert.equal(downgrade.changed, false);
      assert.equal(adm.state, 'supplied');
    });
    assert.equal(context.broker.deliveries.length, countBefore);
  });
});

test('§3.6 decline press, Talk about it press, and retract cancel at broker and settle as cancelled', async () => {
  await withPrivateContext(async (context) => {
    const t = await thread(context);
    const lead = t.sessions.find((s) => s.role === 'lead');
    await markLeadReady(context, t.id, lead.name);

    const res1 = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Talk and decline me',
    });
    assert.equal(res1.status, 202);

    // Talk about it press uses ordinary queued status-only copy
    const talkRes = await api(context, `/threads/${t.id}/cards/${res1.body.id}/press`, {
      method: 'POST', body: { action: 'talk' },
    });
    assert.equal(talkRes.status, 202);
    assert.equal(talkRes.body.queued, true);
    assert.equal(talkRes.body.text, 'talk about: private secret request');
    assert.ok(context.broker.deliveries.some((d) => d.text.includes('talk about: private secret request')));

    // Decline press settles as cancelled
    const pressRes = await api(context, `/threads/${t.id}/cards/${res1.body.id}/press`, {
      method: 'POST', body: { action: 'decline' },
    });
    assert.equal(pressRes.status, 202);
    assert.equal(pressRes.body.state, 'cancelled');
    assert.ok(context.broker.calls.some((c) => c.action === 'cancel'));

    // Retract card settles as cancelled
    const res2 = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Retract me',
    });
    assert.equal(retractable(await context.hub.thread(t.id), res2.body.id).ok, true);
    const ret = await card(context, t.id, lead.name, { kind: 'retract', card: res2.body.id, note: 'No longer needed' });
    assert.equal(ret.status, 202);
    const c2 = (await api(context, `/threads/${t.id}/chat`)).body.cards.find((c) => c.id === res2.body.id);
    assert.equal(c2.data.state, 'cancelled');
    assert.ok(c2.retracted_at);
  });
});

test('§3.7 fast reconcile timer, shutdown barrier, non-blocking startup, and parallel machines', async () => {
  const dir = await makeDir('ps-timer-');
  const hub = new Hub({ stateDir: dir });
  hub.privateSecretInterval = 5000;
  await hub.state.init();
  const threadId = '0123456789ab';
  const now = Date.now();
  await hub.save({
    id: threadId,
    local_run_id: 'run-1',
    project: '/tmp/p',
    machine: 'dead-machine',
    sessions: [],
    cards: [],
    asides: [],
    pinned: {},
    queues: {},
    sent: [],
    archived: false,
    private_secret_admissions: {
      a1: {
        admission_id: 'a1', local_run_id: 'run-1', session: 's1', tool_id: TOOL_ID, revision: REVISION,
        why: 'w1', machine: 'dead-machine', hub_deadline: now + 3600_000, state: 'registering',
        dispatch: { instance: 'i1', broker_deadline: now + 3600_000, clock_offset_low: 0, clock_offset_high: 0 },
      },
      a2: {
        admission_id: 'a2', local_run_id: 'run-1', session: 's1', tool_id: TOOL_ID, revision: REVISION,
        why: 'w2', machine: 'live-machine', hub_deadline: now + 3600_000, state: 'registering',
        dispatch: { instance: 'i2', broker_deadline: now + 3600_000, clock_offset_low: 0, clock_offset_high: 0 },
      },
    },
  });

  let liveReconciled = false;
  let releaseDead;
  const deadGate = new Promise((r) => { releaseDead = r; });
  hub.client.privateSecret = async (machine) => {
    if (machine === 'dead-machine') {
      await deadGate;
      return { ok: false, error: 'unreachable' };
    }
    liveReconciled = true;
    return { ok: true, instance: 'i2', state: 'pending', code: 'C1', tool_label: 'Live' };
  };

  const tStart = Date.now();
  await hub.init();
  // Startup must not block on dead-machine!
  assert.ok(Date.now() - tStart < 500);
  assert.ok(hub.privateSecretTimer);
  // Live machine reconciles even while dead-machine is stuck
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(liveReconciled, true);
  // Shutdown barrier waits for in-flight privateSecretPromise
  let closed = false;
  const closePromise = hub.close().then(() => { closed = true; });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(closed, false);
  releaseDead();
  await closePromise;
  assert.equal(closed, true);
});

test('protected lead recovery retains private notice identity and the handoff exclusion', async () => {
  const { reconcileQueuedSubmits } = require('../app/lead-recovery.js');
  const notice = {
    submit_id: 'private-notice-submit',
    source: 'card',
    private_secret_notice: true,
    text: '[card notice] private secret supplied for Invoice lookup',
  };
  const lead = {
    name: 'lead',
    role: 'lead',
    provider: 'gpt',
    model: 'gpt-6.2-sol',
    queue: [notice],
  };
  const record = { machine: 'tool-machine', queues: { lead: lead.queue } };
  let state = 'unknown';
  const hub = {
    async call(machine, route, method) {
      assert.equal(machine, record.machine);
      assert.equal(route, '/v1/sessions/lead/submit/private-notice-submit');
      assert.equal(method, 'GET');
      return { submission: { state } };
    },
  };

  assert.deepEqual(await reconcileQueuedSubmits(hub, record, lead), { changed: false, unresolved: false });
  assert.equal(lead.queue[0].submit_id, 'private-notice-submit');

  state = 'done';
  assert.deepEqual(await reconcileQueuedSubmits(hub, record, lead), { changed: true, unresolved: false });
  assert.deepEqual(lead.queue, []);
  assert.equal(record.sent[0].submit_id, 'private-notice-submit');
  assert.equal(record.sent[0].private_secret_notice, true);
});

test('§3.7 Round 14 + HTTP handoff: older/same-head open, export/advance blocked until closure, ended-lead queued notice, successor isolation, newest same-run lead, and crash replay dedup', async () => {
  await withPrivateContext(async (context) => {
    const t = await thread(context);
    const lead = t.sessions.find((s) => s.role === 'lead');
    await markLeadReady(context, t.id, lead.name);

    // 1. Pre-dispatch / waiting admission blocks export and newer import advance, while older/same-head imports open
    const res1 = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Handoff HTTP test',
    });
    assert.equal(res1.status, 202);
    const adm1Id = Object.keys((await context.hub.thread(t.id)).private_secret_admissions)[0];

    const handoffFile = {
      format: 'wheelchair-handoff',
      version: 4,
      exported_at: '2026-01-01T00:00:00Z',
      thread: { id: t.id, title: 'T', slug: 't' },
      repository: 'github.com/a/b',
      branch: `wc/${t.id}`,
      head: 'a'.repeat(40),
      stage: 'approved',
      history: [],
      lessons: [],
    };
    const importUrl = `/threads/import?machine=hub&project=${encodeURIComponent('/tmp/project')}`;

    for (const relation of ['behind', 'same']) {
      context.machine.handoffReplies.inspect = {
        repository: 'github.com/a/b', remote_has_branch: true, remote_contains_head: true,
        remote_tip: handoffFile.head, plan_status: 'approved', relation,
      };
      const opened = await rawApi(context, importUrl, {
        method: 'POST', contentType: 'application/json', body: JSON.stringify(handoffFile),
      });
      assert.equal(opened.status, 200);
      assert.equal(opened.body.outcome, 'opened');
    }

    // Newer ('ahead') import blocked with ordinary busy message
    context.machine.handoffReplies.inspect = {
      repository: 'github.com/a/b', remote_has_branch: true, remote_contains_head: true,
      remote_tip: handoffFile.head, plan_status: 'approved', relation: 'ahead',
    };
    const blockedImport = await rawApi(context, importUrl, {
      method: 'POST', contentType: 'application/json', body: JSON.stringify(handoffFile),
    });
    assert.equal(blockedImport.status, 409);
    assert.equal(blockedImport.body.detail, 'The thread here is busy');

    // Export blocked while unresolved
    context.machine.handoffReplies.status = {
      repository: 'github.com/a/b', branch: `wc/${t.id}`, head: 'a'.repeat(40), dirty: false, plan_status: 'approved',
    };
    const blockedExport = await api(context, `/threads/${t.id}/export`, { method: 'POST', body: {} });
    assert.equal(blockedExport.status, 409);
    assert.equal(blockedExport.body.detail, 'The lead is busy');

    // 2. End lead, settle broker as supplied -> notice queued to ended lead (ordinary busy), then resume & deliver
    await endLead(context, t.id, lead.name, handoffFile.thread.slug);
    context.broker.admissions.get(adm1Id).state = 'supplied';
    context.broker.admissions.get(adm1Id).grant_expires_at = Date.now() + 3600_000;
    await privateSecrets.reconcileAdmission(context.hub, t.id, adm1Id, { allowCreate: false });

    context.machine.handoffReplies.inspect = {
      repository: 'github.com/a/b', remote_has_branch: true, remote_contains_head: true,
      remote_tip: handoffFile.head, plan_status: 'approved', relation: 'ahead',
    };
    const busyWithQueuedNotice = await rawApi(context, importUrl, {
      method: 'POST', contentType: 'application/json', body: JSON.stringify(handoffFile),
    });
    assert.equal(busyWithQueuedNotice.status, 409);
    assert.equal(busyWithQueuedNotice.body.detail, 'The thread here is busy');

    // Resume lead via HTTP and deliver the context + queued notice
    context.machine.handoffReplies.running = { names: [] };
    const resumed = await api(context, `/threads/${t.id}/restart`, { method: 'POST', body: {} });
    assert.equal(resumed.status, 201);
    const newLeadName = resumed.body.name;
    // The server owns delivery. A second Hub writing snapshots here can
    // undo a concurrent queue removal or overwrite the saved handoff slug.
    await event(context, t.id, newLeadName, 'ready');
    for (const remaining of [1, 0]) {
      await event(context, t.id, newLeadName, 'turn-ended');
      const deadline = Date.now() + 5000;
      for (;;) {
        const saved = await context.hub.thread(t.id);
        const replacement = saved.sessions.find(s => s.name === newLeadName);
        if (replacement.queue.length <= remaining) break;
        assert.ok(Date.now() < deadline, 'replacement delivery did not settle');
        await new Promise(resolve => setTimeout(resolve, 15));
      }
    }
    assert.ok(context.broker.deliveries.some((d) => d.name === newLeadName && d.text.includes('private secret supplied')));

    // Export retains the settled card status but no private notices.
    await event(context, t.id, newLeadName, 'turn-ended');
    context.machine.handoffReplies.status = {
      repository: 'github.com/a/b', branch: `wc/${t.id}`, head: 'a'.repeat(40), dirty: false, plan_status: 'approved',
    };
    context.machine.handoffReplies.push = { head: 'a'.repeat(40), repository: 'github.com/a/b' };
    const exported = await api(context, `/threads/${t.id}/export`, { method: 'POST', body: {} });
    assert.equal(exported.status, 200, exported.body.detail);
    const exportedStr = JSON.stringify(exported.body);
    assert.equal(exportedStr.includes('private_secret_admissions'), false);
    assert.equal(exportedStr.includes('private_secret_notice'), false);
    assert.equal(exportedStr.includes(`CODE-${adm1Id.slice(0, 6)}`), false);
    const psHistory = exported.body.history.find((h) => h.kind === 'private_secret');
    assert.ok(psHistory);
    assert.match(psHistory.text, /supplied/);

    // 3. Frozen thread does not enqueue notices; in-place import advance rotates local_run_id & rejects old-run first delivery
    await context.hub.withThread(t.id, async () => {
      const th = await context.hub.thread(t.id);
      const oldRunId = th.local_run_id;
      // Add an unnotified settled admission to verify frozen guard blocks notice
      th.private_secret_admissions.frozenAdm = {
        admission_id: 'frozenAdm', local_run_id: oldRunId, session: newLeadName,
        tool_id: TOOL_ID, revision: REVISION, why: 'Frozen', machine: 'hub',
        hub_deadline: Date.now() + 10000, state: 'waiting',
        dispatch: { instance: 'broker-inst-1', broker_deadline: Date.now() + 10000, clock_offset_low: 0, clock_offset_high: 0 },
      };
      const applied = privateSecrets.applyBrokerOutcomeLocked(context.hub, th, th.private_secret_admissions.frozenAdm, {
        ok: true, instance: 'broker-inst-1', state: 'expired',
      }, { allowCreate: false });
      assert.equal(applied.deliverTo, null);

      // Simulate in-place advance: rotate local_run_id, clear private_secret_notice_keys
      th.handed_off = null;
      th.local_run_id = crypto.randomUUID();
      th.private_secret_notice_keys = [];
      await context.hub.save(th);
    });

    // First spooled delivery by old-run session after advance is rejected BEFORE any broker call
    const callsBeforeOldRun = context.broker.calls.length;
    const oldRunReject = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: newLeadName, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Old run delivery',
    });
    assert.equal(oldRunReject.status, 422);
    assert.equal(context.broker.calls.length, callsBeforeOldRun);

    // 4. Crash replay: SAME stable submit_id to SAME recipient, machine dedup asserts deliveries.length === 1
    const thAfter = await context.hub.thread(t.id);
    const l2 = thAfter.sessions.find((s) => s.name === newLeadName);
    const stableSubmitId = crypto.randomUUID();
    const noticeEntry = {
      id: crypto.randomUUID(),
      submit_id: stableSubmitId,
      text: `[card ${res1.body.id}] private secret supplied for Demo API`,
      source: 'card',
      at: new Date().toISOString(),
      private_secret_notice: true,
      local_run_id: thAfter.local_run_id,
    };
    await context.hub.withThread(t.id, async () => {
      const th = await context.hub.thread(t.id);
      const s = th.sessions.find((x) => x.name === newLeadName);
      s.queue.unshift(noticeEntry);
      th.queues[newLeadName] = s.queue;
      s.live = true;
      s.ready = true;
      s.turn_ended = true;
      await context.hub.save(th);
    });
    await context.hub.deliver(await context.hub.thread(t.id), newLeadName);
    await event(context, t.id, newLeadName, 'turn-ended');
    // Simulate crash before queue removal saved -> replay same entry
    await context.hub.withThread(t.id, async () => {
      const th = await context.hub.thread(t.id);
      const s = th.sessions.find((x) => x.name === newLeadName);
      s.queue.unshift(noticeEntry);
      th.queues[newLeadName] = s.queue;
      s.turn_ended = true;
      await context.hub.save(th);
    });
    await context.hub.deliver(await context.hub.thread(t.id), newLeadName);
    const deliveriesForSubmit = context.broker.deliveries.filter((d) => d.submit_id === stableSubmitId);
    assert.equal(deliveriesForSubmit.length, 1);
    const submitsForSubmit = context.broker.submits.filter((s) => s.submit_id === stableSubmitId);
    assert.equal(submitsForSubmit.length, 2);
    assert.equal(submitsForSubmit[0].name, newLeadName);
    assert.equal(submitsForSubmit[1].name, newLeadName);
    assert.equal(submitsForSubmit[1].duplicate, true);
  });
});

test('an open request holds a new round back, and the same lead can ask again once the round begins', async (t) => {
  await withPrivateContext(async (context) => {
    const { hub, broker } = context, start = require('../app/round-start.js');
    const made = await thread(context), lead = made.sessions.find((s) => s.role === 'lead').name;
    await markLeadReady(context, made.id, lead);
    const read = () => hub.thread(made.id);
    const edit = (change) => hub.withThread(made.id, async () => { const saved = await read(); change(saved); await hub.save(saved); });
    const ask = (why) => machinePost(context, '/machine/cards', {
      thread_id: made.id, session: lead, delivery_id: crypto.randomUUID(), kind: 'private_secret', tool_id: TOOL_ID, revision: REVISION, why,
    });
    const supplied = async (cardId) => {
      const admission = Object.values((await read()).private_secret_admissions).find((a) => a.card_id === cardId);
      broker.admissions.get(admission.admission_id).state = 'supplied';
      await privateSecrets.reconcileAdmission(hub, made.id, admission.admission_id, { allowCreate: false });
      const told = `[card ${cardId}] private secret supplied`, saved = await read();
      return [...broker.deliveries, ...saved.sessions.find((s) => s.name === lead).queue].some((item) => item.text.includes(told));
    };
    const head = 'a'.repeat(40);
    await edit((saved) => saved.cards.push({ id: 'done', kind: 'done', title: 'Shipped', session: lead, pr_url: 'https://github.com/example/repo/pull/1', head, at: new Date().toISOString() }));
    t.mock.method(require('../app/pr-gate.js'), 'readPrView', async () => ({ state: 'MERGED', headRefOid: head }));
    const call = hub.call.bind(hub);
    hub.call = async (machine, route, ...rest) => {
      if (route === '/v1/status') return { thread_rounds: 1, version: (hub.codeVersion ||= 'v') };
      if (route !== '/v1/thread-round') return call(machine, route, ...rest);
      const b = rest[1];
      return { outcome: 'finished', receipt: { operation: b.operation, n: b.n, from: b.from, to: b.to, members: [{ alias: 'primary', base: head, tip: head, saved: null, left_over: [] }] } };
    };
    const begin = () => hub.withThread(made.id, async () => start.begin(hub, await read(), { id: 'decision', title: 'Second round', work: 'plan' }));

    const first = await ask('Before the round');
    assert.equal(first.status, 202);
    await assert.rejects(begin(), (error) => error.status === 422 && /private credential request is still open/.test(error.message));
    assert.equal(await supplied(first.body.id), true);

    await begin();
    const during = await ask('While it starts');
    assert.equal(during.status, 409); assert.match(during.body.detail, /a new round is starting/);
    assert.equal((await start.settle(hub, made.id)).outcome, 'finished');
    const second = await ask('In round 2');
    assert.equal(second.status, 202, JSON.stringify(second.body));
    assert.equal(privateSecrets.hasUnresolvedRequest(await read()), true);
    assert.equal(await supplied(second.body.id), true);
  });
});

test('§3.8 receipts persisted while lead stopped select newest same-run lead, not always origin session', async () => {
  await withPrivateContext(async (context) => {
    const t = await thread(context);
    const lead1 = t.sessions.find((s) => s.role === 'lead');
    await markLeadReady(context, t.id, lead1.name);
    const res = await machinePost(context, '/machine/cards', {
      thread_id: t.id, session: lead1.name, delivery_id: crypto.randomUUID(), kind: 'private_secret',
      tool_id: TOOL_ID, revision: REVISION, why: 'Stopped lead selection',
    });
    assert.equal(res.status, 202);
    const admId = Object.keys((await context.hub.thread(t.id)).private_secret_admissions)[0];

    await endLead(context, t.id, lead1.name);
    const restarted = await api(context, `/threads/${t.id}/restart`, { method: 'POST', body: {} });
    assert.equal(restarted.status, 201);
    const lead2Name = restarted.body.name;
    await endLead(context, t.id, lead2Name);

    context.broker.admissions.get(admId).state = 'expired';
    await privateSecrets.reconcileAdmission(context.hub, t.id, admId, { allowCreate: false });

    const th = await context.hub.thread(t.id);
    const l1 = th.sessions.find((s) => s.name === lead1.name);
    const l2 = th.sessions.find((s) => s.name === lead2Name);
    assert.equal(l1.queue.some((q) => q.private_secret_notice), false);
    assert.equal(l2.queue.some((q) => q.private_secret_notice), true);
  });
});

test('§4 hub ingress credential guards: raw strings, attachment-derived title, stub-attachments, structured values, press actions, and stored bullets', async () => {
  await withPrivateContext(async (context) => {
    const t = await thread(context);

    // 1. Thread creation: raw string before normalization, attachment-derived title, structured message
    const createRaw = await api(context, '/threads', {
      method: 'POST',
      body: { project: '/tmp/project', message: `   ${FAKE_SECRET}   ` },
    });
    assert.equal(createRaw.status, 400);
    assert.equal(createRaw.body.error.includes(FAKE_SECRET), false);

    const createAttachTitle = await api(context, '/threads', {
      method: 'POST',
      body: { project: '/tmp/project', stub: true, files: 1, title: `key-${FAKE_SECRET}.txt` },
    });
    assert.equal(createAttachTitle.status, 400);
    assert.equal(createAttachTitle.body.error.includes(FAKE_SECRET), false);

    const createStructured = await api(context, '/threads', {
      method: 'POST',
      body: { project: '/tmp/project', message: { nested: FAKE_SECRET } },
    });
    assert.equal(createStructured.status, 400);

    // 2. Stub edit & stub-attachments
    const stubRes = await api(context, '/threads', {
      method: 'POST',
      body: { project: '/tmp/project', stub: true, title: 'Safe idea', message: 'Safe context' },
    });
    assert.equal(stubRes.status, 201);

    const attachSecret = await api(context, `/threads/${stubRes.body.id}/stub-attachments`, {
      method: 'POST',
      body: { paths: [`/tmp/${FAKE_SECRET}.txt`] },
    });
    assert.equal(attachSecret.status, 400);
    assert.equal(attachSecret.body.error.includes(FAKE_SECRET), false);

    const stubEditTitle = await api(context, `/threads/${stubRes.body.id}/stub`, {
      method: 'PUT', body: { title: `  Use ${FAKE_SECRET}  `, context: 'Safe context' },
    });
    assert.equal(stubEditTitle.status, 400);
    assert.equal(stubEditTitle.body.error.includes(FAKE_SECRET), false);

    const stubEditCtx = await api(context, `/threads/${stubRes.body.id}/stub`, {
      method: 'PUT', body: { title: 'Safe idea', context: `Context ${FAKE_SECRET}` },
    });
    assert.equal(stubEditCtx.status, 400);
    assert.equal(stubEditCtx.body.error.includes(FAKE_SECRET), false);

    // 3. Ordinary message ingress: blocks real secret, rejects non-string, allows documented dummy/example
    const msgBad = await api(context, `/threads/${t.id}/messages`, {
      method: 'POST', body: { text: `token: ${FAKE_SECRET}` },
    });
    assert.equal(msgBad.status, 400);
    assert.equal(msgBad.body.error.includes(FAKE_SECRET), false);

    const msgNonStr = await api(context, `/threads/${t.id}/messages`, {
      method: 'POST', body: { text: { nested: FAKE_SECRET } },
    });
    assert.equal(msgNonStr.status, 400);

    const msgExample = await api(context, `/threads/${t.id}/messages`, {
      method: 'POST', body: { text: 'example sk-example-0000000000000000' },
    });
    assert.equal(msgExample.status, 202);

    // 4. Card press ingress: structured value/action, credential in answered/picked/talk, and stored bullet removal
    const lead = t.sessions.find((s) => s.role === 'lead');
    const qRes = await card(context, t.id, lead.name, {
      kind: 'question',
      question: 'Which option?',
      fits: 'Both fit',
      leaning: 'a',
      why: 'Need input',
      options: [
        { id: 'a', label: 'Option A', consequence: 'A' },
        { id: 'b', label: 'Option B', consequence: 'B' },
      ],
    });
    assert.equal(qRes.status, 202);

    const structuredPress = await api(context, `/threads/${t.id}/cards/${qRes.body.id}/press`, {
      method: 'POST', body: { action: 'answered', value: { nested: FAKE_SECRET } },
    });
    assert.equal(structuredPress.status, 400);

    const structuredAction = await api(context, `/threads/${t.id}/cards/${qRes.body.id}/press`, {
      method: 'POST', body: { action: ['answered'], value: 'ok' },
    });
    assert.equal(structuredAction.status, 400);

    const secretPress = await api(context, `/threads/${t.id}/cards/${qRes.body.id}/press`, {
      method: 'POST', body: { action: 'answered', value: `  my key ${FAKE_SECRET}  ` },
    });
    assert.equal(secretPress.status, 400);
    assert.equal(secretPress.body.error.includes(FAKE_SECRET), false);

    const nonAnswerSecret = await api(context, `/threads/${t.id}/cards/${qRes.body.id}/press`, {
      method: 'POST', body: { action: 'picked', value: FAKE_SECRET },
    });
    assert.equal(nonAnswerSecret.status, 400);
    assert.equal(nonAnswerSecret.body.error.includes(FAKE_SECRET), false);

    // Established stored bullet on an idea card is not treated as a new client string
    const ideaRes = await card(context, t.id, lead.name, {
      kind: 'idea',
      bullets: [{ id: 'b1', text: 'Keep existing bullet' }],
    });
    assert.equal(ideaRes.status, 202);
    const removeStored = await api(context, `/threads/${t.id}/cards/${ideaRes.body.id}/press`, {
      method: 'POST', body: { action: 'removed', value: 'Keep existing bullet' },
    });
    assert.equal(removeStored.status, 202);
  });
});

test('remediation regressions: late receipt without expiry, refused reason_code metadata, and replaces_exposed_key replay/isolation', async () => {
  await withPrivateContext(async (context) => {
    const { broker } = context;
    const t = await thread(context);
    const lead = t.sessions.find((s) => s.role === 'lead');

    // 1. Late definitive supplied receipt without grant_expires_at omits current availability
    broker.outage = true;
    const rOutage = await machinePost(context, '/machine/cards', {
      thread_id: t.id,
      session: lead.name,
      delivery_id: crypto.randomUUID(),
      kind: 'private_secret',
      tool_id: TOOL_ID,
      revision: REVISION,
      why: 'Late receipt check',
    });
    assert.equal(rOutage.status, 202);
    const t0 = await context.hub.thread(t.id);
    const admLateId = Object.keys(t0.private_secret_admissions)[0];
    t0.private_secret_admissions[admLateId].state = 'unconfirmed';
    t0.private_secret_admissions[admLateId].dispatch = {
      instance: broker.instance,
      broker_deadline: Date.now() + 60_000,
      clock_offset_low: 0,
      clock_offset_high: 0,
      dispatched_at: Date.now(),
    };
    await context.hub.save(t0);
    broker.outage = false;
    broker.admissions.set(admLateId, {
      instance: broker.instance,
      state: 'supplied',
      tool_label: 'Demo API',
      origin: 'https://api.example.com',
      operation_label: 'Fetch report',
    });
    await privateSecrets.reconcileAll(context.hub);
    const afterLate = await context.hub.thread(t.id);
    const lateCard = afterLate.cards.find((c) => c.id === afterLate.private_secret_admissions[admLateId].card_id);
    assert.equal(lateCard.state, 'supplied');
    assert.equal(lateCard.data.grant_expires_at, undefined);

    // 2. Real broker terminal refused with reason_code and display metadata preserves refused state and no code
    broker.refuseRevision = true;
    broker.refuseReasonCode = 'approval_required';
    broker.refuseReason = '';
    const rRefused = await machinePost(context, '/machine/cards', {
      thread_id: t.id,
      session: lead.name,
      delivery_id: crypto.randomUUID(),
      kind: 'private_secret',
      tool_id: TOOL_ID,
      revision: REVISION,
      why: 'Webhook secret',
      operation_id: OP_ID,
    });
    assert.equal(rRefused.status, 202);
    const afterRefused = await context.hub.thread(t.id);
    const refusedCard = afterRefused.cards.find((c) => c.id === rRefused.body.id);
    assert.equal(refusedCard.state, 'refused');
    assert.equal(refusedCard.answered, true);
    assert.equal(refusedCard.data.state, 'refused');
    assert.equal(refusedCard.data.reason_code, 'approval_required');
    assert.equal(refusedCard.data.tool_label, 'Demo API');
    assert.equal(refusedCard.data.origin, 'https://api.example.com');
    assert.equal(refusedCard.data.operation_label, 'Fetch report');
    assert.equal(refusedCard.data.code, undefined);
    broker.refuseRevision = false;
    delete broker.refuseReasonCode;
    delete broker.refuseReason;

    // 3. replaces_exposed_key: forwarded to sanitized card data, checked on replay, never sent to broker
    const callsBefore = broker.calls.length;
    const repDelivery = crypto.randomUUID();
    const rRep = await machinePost(context, '/machine/cards', {
      thread_id: t.id,
      session: lead.name,
      delivery_id: repDelivery,
      kind: 'private_secret',
      tool_id: TOOL_ID,
      revision: REVISION,
      why: 'Replace exposed key',
      replaces_exposed_key: true,
    });
    assert.equal(rRep.status, 202);
    const registerCall = broker.calls.slice(callsBefore).find((c) => c.action === 'register');
    assert.ok(registerCall);
    assert.equal(Object.hasOwn(registerCall, 'replaces_exposed_key'), false);
    const afterRep = await context.hub.thread(t.id);
    const repCard = afterRep.cards.find((c) => c.id === rRep.body.id);
    assert.equal(repCard.data.replaces_exposed_key, true);

    const rRepMatch = await machinePost(context, '/machine/cards', {
      thread_id: t.id,
      session: lead.name,
      delivery_id: repDelivery,
      kind: 'private_secret',
      tool_id: TOOL_ID,
      revision: REVISION,
      why: 'Replace exposed key',
      replaces_exposed_key: true,
    });
    assert.equal(rRepMatch.status, 200);
    assert.equal(rRepMatch.body.id, rRep.body.id);

    const rRepMismatch = await machinePost(context, '/machine/cards', {
      thread_id: t.id,
      session: lead.name,
      delivery_id: repDelivery,
      kind: 'private_secret',
      tool_id: TOOL_ID,
      revision: REVISION,
      why: 'Replace exposed key',
    });
    assert.equal(rRepMismatch.status, 422);
  });
});
