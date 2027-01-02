'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const special = require('../lib/native/special');
const { available, automaticTool } = require('../lib/native/tools');

test('six Linear native tools send scoped requests with the right read and write class', () => {
  const cases = [
    ['linear-setup', {}, true],
    ['linear-items', { after: 'item', missing_only: true }, true],
    ['linear-issues', { query: 'foo', identifiers: ['ABC-1'], include_finished: true, after: '1' }, true],
    ['linear-lists', { kind: 'states', after: '1' }, true],
    ['linear-setup-save', { rows: [{ item: 'idea', action: 'leave', reason: 'Keep' }] }, false],
    ['linear-create-ask', { why: 'Needed', items: [{ resource: 'team', name: 'Alpha' }] }, false]
  ];
  const names = new Set(available('project-lead').map(tool => tool.name));
  for (const [action, args, read] of cases) {
    const name = `wheelchair_project_lead_${action.replace(/-/g, '_')}`;
    assert(names.has(name));
    assert.deepEqual(special.request('project-lead', name, args, 'key'), { route: 'project-lead', body: { ...args, action }, read });
    assert.equal(automaticTool(name, 'auto'), read);
    assert.equal(special.request('assistant', name, args, 'key'), null);
  }
});

test('machine follow-update fence permits the four Linear reads and refuses both writes', async t => {
  const http = require('node:http');
  const { Readable } = require('node:stream');
  const { RoutesAgentMethods } = require('../lib/service/routes-agent');
  const calls = [];
  const hub = http.createServer(async (req, res) => { let body = ''; for await (const chunk of req) body += chunk; calls.push(JSON.parse(body)); res.end('{"ok":true}'); });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => hub.close(resolve)));
  const agent = { name: 'lead', role: 'lead', cli: 'claude', account: 'default', project_lead: true, status: 'ready', follow_update_protocol: 2,
    lead_input: { enrolled: true, active_turn_id: null, pending_candidates: {}, receipts: { ro: { id: 'ro', kind: 'follow_update', follow_update_delegated: false, disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 } } } } };
  const service = { authorize: async () => agent, sessions: { lead: agent }, config: { hub_url: `http://127.0.0.1:${hub.address().port}` }, secret: async () => 'test' };
  const invoke = async action => {
    const request = Readable.from([Buffer.from(JSON.stringify({ action }))]); request.method = 'POST';
    const response = { writeHead(status) { this.status = status; }, end(body) { this.body = body; } };
    await RoutesAgentMethods.prototype.routeAgentRelays.call(service, { request, response, url: new URL('http://localhost/v1/agent/project-lead') });
    return response;
  };
  for (const action of ['linear-setup', 'linear-items', 'linear-issues', 'linear-lists']) {
    assert.equal((await invoke(action)).status, 200); assert.equal(calls.at(-1).action, action);
  }
  for (const action of ['linear-setup-save', 'linear-create-ask']) {
    const count = calls.length;
    await assert.rejects(invoke(action), { status: 403 }); assert.equal(calls.length, count);
  }
});

test('native Linear tools forward machine refusals without claiming success', async t => {
  const { create } = require('../lib/native/tools');
  const { Journal } = require('../lib/native/journal');
  const { makeTempSync } = require('../../test-support/run-dir');
  const journal = new Journal(makeTempSync('linear-native-'), { version: 1, name: 'lead', instance: 'one', generation: 1 });
  t.after(() => journal.close());
  const calls = [];
  t.mock.method(global, 'fetch', async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return Response.json({ error: 'that needs you', agent_reason: true }, { status: 403 }); });
  const tool = create({ agentTools: 'project-lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture' } }, journal, new AbortController().signal);
  for (const [action, args] of [['linear_setup_save', { rows: [{ item: 'idea', action: 'leave', reason: 'Keep' }] }], ['linear_create_ask', { why: 'Needed', items: [{ resource: 'team', name: 'Alpha' }] }]]) {
    const result = JSON.parse(await tool('turn', action, `wheelchair_project_lead_${action}`, args));
    assert.deepEqual(result, { ok: false, status: 'refused', reason: 'that needs you' });
    assert.equal(calls.at(-1).body.action, action.replace(/_/g, '-'));
  }
});

test('machine linear-comment relay enforces lead role, follow-update fence, and strips follow_update_submit_id', async t => {
  const http = require('node:http');
  const { Readable } = require('node:stream');
  const { RoutesAgentMethods } = require('../lib/service/routes-agent');
  const { RoutesMethods } = require('../lib/service/routes');
  const calls = [];
  const hub = http.createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    calls.push({ url: req.url, body: JSON.parse(body) });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => hub.close(resolve)));

  const invoke = async (agent, payload) => {
    const service = { authorize: async () => agent, sessions: { [agent.name]: agent }, config: { hub_url: `http://127.0.0.1:${hub.address().port}` }, secret: async () => 'test' };
    const request = Readable.from([Buffer.from(JSON.stringify(payload))]); request.method = 'POST';
    const response = { writeHead(status) { this.status = status; }, end(body) { this.body = body; } };
    await RoutesAgentMethods.prototype.routeAgentRelays.call(service, { request, response, url: new URL('http://localhost/v1/agent/linear-comment') });
    return response;
  };

  // Ordinary live thread lead can call all 4 actions; calling_session comes from auth and follow_update_submit_id is stripped.
  const threadLead = { name: 'ord-lead', role: 'lead', cli: 'claude', account: 'default', status: 'ready' };
  for (const action of ['read', 'decline', 'handoff', 'reply']) {
    const res = await invoke(threadLead, { action, ref: 'ref-1', ...(action === 'reply' ? { body: 'Answer' } : {}), calling_session: 'forged', follow_update_submit_id: 'forged-fu' });
    assert.equal(res.status, 200);
    assert.equal(calls.at(-1).url, '/api/machine/linear-comment');
    assert.equal(calls.at(-1).body.calling_session, 'ord-lead');
    assert.equal(Object.hasOwn(calls.at(-1).body, 'follow_update_submit_id'), false);
  }

  // Project lead during a follow-update turn may read, but cannot decline/handoff/reply.
  const projectLead = { name: 'pl-lead', role: 'lead', cli: 'claude', account: 'default', project_lead: true, status: 'ready', follow_update_protocol: 2,
    lead_input: { enrolled: true, active_turn_id: null, pending_candidates: {}, receipts: { ro: { id: 'ro', kind: 'follow_update', follow_update_delegated: false, disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 } } } } };
  assert.equal((await invoke(projectLead, { action: 'read', ref: 'ref-2' })).status, 200);
  for (const action of ['decline', 'handoff', 'reply']) {
    const before = calls.length;
    await assert.rejects(invoke(projectLead, { action, ref: 'ref-2', ...(action === 'reply' ? { body: 'No' } : {}) }), { status: 403 });
    assert.equal(calls.length, before);
  }

  // Delegated follow-update turn also refuses mutations.
  const delegatedLead = { ...projectLead, lead_input: { ...projectLead.lead_input, receipts: { dg: { id: 'dg', kind: 'follow_update', follow_update_delegated: true, disposition: 'accepted', turn_state: 'active', transcript_record: { offset: 1 } } } } };
  const beforeDg = calls.length;
  await assert.rejects(invoke(delegatedLead, { action: 'reply', ref: 'ref-2', body: 'No' }), { status: 403 });
  assert.equal(calls.length, beforeDg);

  // Worker and assistant are rejected before reaching the hub.
  for (const bad of [{ name: 'w1', role: 'worker', status: 'ready' }, { name: 'a1', role: 'lead', assistant: true, status: 'ready' }]) {
    const before = calls.length;
    await assert.rejects(invoke(bad, { action: 'read', ref: 'ref-3' }), { status: 403 });
    assert.equal(calls.length, before);
  }

  // routes.js admits /v1/agent/linear-comment for project leads.
  const { NOT_HANDLED } = require('../lib/service/http');
  let relayed = false;
  const skip = async () => NOT_HANDLED;
  const gateService = {
    authorize: async () => projectLead,
    routeMachine: skip, routeProjectTools: skip, routeAccounts: skip,
    routeThreads: skip, routeSession: skip, routeLeadInput: skip, routeHubServices: skip,
    admitAgentRequest: RoutesMethods.prototype.admitAgentRequest,
    routeAgentFiles: skip, routeAgentCards: skip, routeAgentTools: skip, routeAgentSessions: skip,
    routeAgentRelays: async () => { relayed = true; return true; },
  };
  const req = Readable.from([]); req.method = 'POST'; req.url = '/v1/agent/linear-comment'; req.headers = {};
  const res = { writeHead() {}, end() {} };
  await RoutesMethods.prototype.handle.call(gateService, req, res);
  assert.equal(relayed, true);
});

test('wheelchair_linear_comment native tool authority covers both lead profiles and forwards refusals', async t => {
  const { create } = require('../lib/native/tools');
  const { Journal } = require('../lib/native/journal');
  const { makeTempSync } = require('../../test-support/run-dir');
  for (const mode of ['lead', 'project-lead']) {
    assert.ok(available(mode).some(item => item.name === 'wheelchair_linear_comment'), `missing in ${mode}`);
  }
  for (const mode of ['assistant', 'worker']) {
    assert.equal(available(mode).some(item => item.name === 'wheelchair_linear_comment'), false, `unexpected in ${mode}`);
  }
  assert.equal(special.linearCommentRequest('wheelchair_linear_comment', { action: 'read', ref: 'ref-1' }).read, true);
  assert.equal(special.linearCommentRequest('wheelchair_linear_comment', { action: 'reply', ref: 'ref-1', body: 'ok' }).read, false);
  for (const bad of ['workspace', 'issue', 'thread', 'project', 'role', 'calling_session']) {
    assert.throws(() => special.linearCommentRequest('wheelchair_linear_comment', { action: 'read', ref: 'ref-1', [bad]: 'x' }), { status: 400 });
  }
  const journal = new Journal(makeTempSync('lc-native-'), { version: 1, name: 'lead', instance: 'one', generation: 1 });
  t.after(() => journal.close());
  t.mock.method(global, 'fetch', async () => Response.json({ error: 'stale ref', agent_reason: true }, { status: 403 }));
  const tool = create({ agentTools: 'lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture' } }, journal, new AbortController().signal);
  const result = JSON.parse(await tool('turn', 'c1', 'wheelchair_linear_comment', { action: 'reply', ref: 'ref-1', body: 'Hi' }));
  assert.deepEqual(result, { ok: false, status: 'refused', reason: 'stale ref' });
});
