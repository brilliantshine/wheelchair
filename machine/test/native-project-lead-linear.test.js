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
