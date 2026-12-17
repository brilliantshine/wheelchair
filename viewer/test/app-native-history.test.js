'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { thread, api } = require('./helpers/app');
const { setupRealMachine } = require('./helpers/real-machine');

async function until(read) {
  for (let i = 0; i < 200; i++) {
    const result = await read();
    if (result) return result;
    await delay(50);
  }
  throw Error('Timed out waiting for native input');
}

for (const profile of ['read-only', 'messaging', 'lead']) test(profile + ' profile Claude lead receives role and tool profile, accepts a correction and settles once', { timeout: 40000 }, async t => {
  const messaging = profile !== 'read-only';
  const full = profile === 'lead';
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    Object.assign(instance.options, { nativePilotProject: project, ...(full ? { nativePilotProviders: ['claude'], nativePilotChildren: true } : messaging ? { nativeMessagingProvider: 'claude' } : { nativeReadOnlyTools: true, nativeHistoryProvider: 'claude' }) });
    await fs.writeFile(path.join(root, 'bin', 'claude'), `#!${process.execPath}
const fs = require('node:fs');
const argv = process.argv;
if (argv[2] === '--version') { console.log('2.1.348 (Claude Code)'); process.exit(0); }
if (argv[2] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); }
const value = flag => argv[argv.indexOf(flag) + 1];
if (!argv.includes('--strict-mcp-config') || value('--tools') !== '' || !fs.statSync(value('--append-system-prompt-file')).size) process.exit(1);
const session_id = value('--session-id');
const entry = JSON.parse(value('--mcp-config')).mcpServers.wheelchair;
const tool = require(entry.args[0]).connect(entry.args[1]);
const reporter = tool.tools.length === 2 && tool.tools.every(t => t.name.endsWith('_context'));
if (process.env.WHEELCHAIR_SESSION_TOKEN) process.exit(2);
if (!reporter && tool.tools.some(t => t.name === 'wheelchair_message') !== ${messaging}) process.exit(2);
if (tool.tools.some(t => t.name === 'wheelchair_session_start') !== (${full} && !reporter)) process.exit(2);
const send = body => console.log(JSON.stringify({ session_id, ...body }));
let n = 0;
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const row = JSON.parse(line);
  if (row.type === 'control_request') return send({ type: 'control_response', response: { request_id: row.request_id, subtype: 'success' } });
  if (reporter) {
    send(row);
    return setTimeout(() => send({ type: 'result', subtype: 'success', result: 'MCP research complete' }), 500);
  }
  n++;
  fs.appendFileSync(${JSON.stringify(path.join(root, 'inputs'))}, row.uuid + '\\n');
  if (n === 2) await tool.execute('wheelchair_session_history', {});
  if (n === 4 && row.message.content.startsWith('deliver ')) {
    const to = row.message.content.split(' ')[1].split('\\n')[0];
    const message = { to, text: 'synthetic MCP question', asks: true };
    const dispatch = () => tool.execute('wheelchair_message', message, 'retry');
    await Promise.all([dispatch(), dispatch()]);
  }
  if (row.message.content.startsWith('stop this request') || row.message.content.startsWith('offer a plan')
      || row.message.content.includes('Choose synthetic plan')) {
    const lines = row.message.content.split('\\n');
    const value = key => lines.find(line => line.startsWith(key + ': ')).slice(key.length + 2);
    const receipt = { id: value('id'), proof: value('proof') };
    const decision = { record: receipt.id, proof: receipt.proof };
    const question = { fits: 'Fixture', question: 'Start planning?', leaning: 'yes', why: 'Fixture',
      options: [{ id: 'yes', label: 'Choose synthetic plan', consequence: 'Plan' },
        { id: 'no', label: 'Leave it', consequence: 'Stop' }] };
    if (row.message.content.startsWith('stop this request')) {
      await tool.execute('wheelchair_disposition', { ...receipt, outcome: 'stopped' }, 'stop-request');
    } else if (row.message.content.startsWith('offer a plan')) {
      await tool.execute('wheelchair_question', { ...question, consent: { ...decision, actions: { yes: 'plan', no: 'none' } } });
    } else {
      await tool.execute('wheelchair_disposition', { ...receipt, outcome: 'working', action: 'plan' });
      const card = await tool.execute('wheelchair_question', { ...question, question: 'Include fixtures?', decision });
      await tool.execute('wheelchair_disposition', { ...receipt, outcome: 'done', card: JSON.parse(card.content[0].text).id });
    }
  }
  if (row.message.content.startsWith('launch research')) {
    const args = { role: 'researcher', title: 'Fixture', attempt: 'mcp-research', brief: 'Synthetic fixture' };
    await tool.execute('wheelchair_session_start', args, 'research');
  }
  if (row.message.content.includes('MCP research complete')) {
    fs.appendFileSync(${JSON.stringify(path.join(root, 'reports'))}, 'received');
  }
  send(row);
  if (n !== 2) send({ type: 'result', subtype: 'success', result: 'done' });
});`, { mode: 0o755 });
  } });
  const { instance } = ctx;
  t.after(async () => {
    try {
      for (const owner of instance.nativeOwners.owners.values()) await until(() => instance.nativeOwners.stop(owner.launch));
    } finally { await ctx.close(); }
  });
  instance.config.hub_url = ctx.server.url;
  const made = await thread(ctx, { project: ctx.project, cli: 'claude', message: 'first' });
  assert.ok(made.id, JSON.stringify(made).slice(0, 300));
  const lead = made.sessions[0];
  assert.equal(lead.transport, 'native');
  assert.equal(lead.cli, 'claude');
  const route = '/threads/' + made.id;
  const current = async () => (await api(ctx, route + '/chat')).body.thread.sessions[0];
  await until(async () => (await current()).native_turn);
  const response = await api(ctx, route + '/messages', { method: 'POST', body: { text: 'second', client_id: 'second' } });
  assert.equal(response.status, 202);
  await until(async () => (await current()).turn_ended);
  const ids = (await fs.readFile(path.join(ctx.root, 'inputs'), 'utf8')).trim().split('\n');
  assert.equal(ids.length, 3);
  assert.equal(new Set(ids).size, 3);
  const owner = instance.nativeOwners.owners.get(lead.name);
  const { events } = require('../../machine/lib/native/journal').recover(owner.directory, owner.launch);
  assert.equal(events.filter(e => e.type === 'settled').length, 2);
  const correction = events.find(e => e.op === 'steer' && e.outcome === 'accepted');
  assert.equal(correction.turn, events.filter(e => e.type === 'settled').at(-1).turn);
  if (messaging) {
    const peer = await thread(ctx, { project: ctx.project, cli: 'claude', message: 'peer' });
    const peerName = peer.sessions[0].name;
    const sent = await api(ctx, route + '/messages', { method: 'POST', body: { text: 'deliver ' + peerName, client_id: 'relay' } });
    assert.equal(sent.status, 202);
    const cards = async () => (await api(ctx, route + '/chat')).body.thread.cards.filter(c => c.text === 'synthetic MCP question');
    await until(async () => (await cards()).length);
    await until(async () => (await current()).turn_ended);
    assert.equal((await cards()).length, 1);
    // The card may be visible before the tool response reaches the runner.
    // Wait for this turn's settlement, since chat can still show the previous one.
    const saved = await until(() => {
      const state = require('../../machine/lib/native/journal').recover(owner.directory, owner.launch);
      return state.events.filter(e => e.type === 'settled').length >= 3 && state;
    });
    assert.equal(saved.events.filter(e => e.type === 'tool_confirmed').length, 1);
  }
  if (full) {
    assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT',
      body: { provider_orders: { researcher: ['claude'] } } })).status, 200);
    const stop = await api(ctx, route + '/messages', { method: 'POST', body: { text: 'stop this request', client_id: 'stop' } });
    assert.equal(stop.status, 202);
    const record = await until(async () => {
      const thread = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
      return thread.follow_through.find(r => r.outcome === 'stopped');
    });
    assert.equal(record.state, 'settled');
    await until(async () => (await current()).turn_ended);
    assert.ok(record.proof && !JSON.stringify((await api(ctx, route + '/chat')).body).includes(record.proof));
    const history = require('../../machine/lib/native/journal').recover(owner.directory, owner.launch);
    assert.ok(!JSON.stringify(history.events).includes(record.proof));
    const offer = await api(ctx, route + '/messages', { method: 'POST', body: { text: 'offer a plan', client_id: 'offer' } });
    assert.equal(offer.status, 202);
    const read = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
    const card = await until(async () => (await current()).turn_ended && (await read()).cards.find(c => c.question === 'Start planning?'));
    assert.equal(card.consent, undefined);
    assert.ok(!(await read()).follow_through.some(r => r.workflow));
    const press = await api(ctx, route + '/cards/' + card.id + '/press', {
      method: 'POST', body: { action: 'picked', value: 'Choose synthetic plan' },
    });
    assert.equal(press.status, 202);
    const settled = await until(async () => (await read()).follow_through.find(r => r.workflow && r.outcome === 'done'));
    const linked = (await read()).cards.find(c => c.question === 'Include fixtures?');
    assert.equal(linked.decision, undefined);
    assert.deepEqual(settled.evidence, { card: linked.id });
    assert.equal(settled.workflow.action, 'plan');
    await until(async () => (await current()).turn_ended);
    const start = await api(ctx, route + '/messages', { method: 'POST', body: { text: 'launch research', client_id: 'research' } });
    assert.equal(start.status, 202);
    await until(() => fs.readFile(path.join(ctx.root, 'reports'), 'utf8').catch(() => ''));
    await until(async () => (await current()).turn_ended);
    const child = Object.values(instance.sessions).find(s => s.role === 'researcher');
    assert.equal(child.transport, 'native');
    assert.equal(child.started_by, lead.name);
    assert.equal(await fs.readFile(path.join(ctx.root, 'reports'), 'utf8'), 'received');
  }
});

test('a Kimi researcher can request a one-time decision while its native lead is idle', { timeout: 35000 }, async t => {
  const connector = require('../../connectors').machine('kimi');
  t.mock.method(connector, 'loginStatus', () => ({ logged_in: true, authenticated: true }));
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    Object.assign(instance.options, { nativePilotProject: project, nativePilotChildren: true, nativePilotProviders: ['kimi'] });
    require('../../test-support/native-planning')(t, path.join(root, 'bin'));
    await fs.writeFile(path.join(root, 'bin', 'kimi'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('2.10.1'); process.exit(0); }
if (process.argv[2] !== 'acp') process.exit(1);
const send = packet => console.log(JSON.stringify(packet));
const sessionId = 'fixture';
const update = data => send({ method: 'session/update', params: { sessionId, update: data } });
let prompt;
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { method, id, result } = JSON.parse(line);
  if (method === 'initialize') return send({ id, result: { protocolVersion: 1 } });
  if (method === 'session/new') return send({ id, result: { sessionId, models: {
    availableModels: ['kimi-code/kimi-for-coding', 'kimi-code/k3', 'kimi-code/k3.1-pro'].map(modelId => ({ modelId })),
  } } });
  if (method === 'session/set_model') return send({ id, result: {} });
  if (method === 'session/prompt') {
    prompt = id;
    const toolCall = { toolCallId: 'read', title: 'mcp__wheelchair__wheelchair_read_context' };
    update({ sessionUpdate: 'tool_call', ...toolCall });
    send({ id: 'decision', method: 'session/request_permission', params: { sessionId, toolCall,
      options: [{ kind: 'allow_once', optionId: 'one' }] } });
  }
  if (id === 'decision') {
    require('node:fs').writeFileSync(${JSON.stringify(path.join(root, 'decision'))}, result.outcome.outcome);
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'read' });
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Done' } });
    send({ id: prompt, result: { stopReason: 'end_turn' } });
  }
});`, { mode: 0o755 });
    await instance.checkVersion('kimi');
  } });
  const { instance } = ctx;
  t.after(async () => {
    try {
      for (const owner of instance.nativeOwners.owners.values()) await until(() => instance.nativeOwners.stop(owner.launch));
    } finally { await ctx.close(); }
  });
  instance.config.hub_url = ctx.server.url;
  assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT', body: {
    provider_orders: { researcher: ['kimi'] },
  } })).status, 200);
  const made = await thread(ctx, { project: ctx.project, cli: 'codex' });
  const lead = made.sessions[0];
  const route = '/threads/' + made.id;
  await until(async () => (await api(ctx, route + '/chat')).body.thread.sessions[0].turn_ended);
  const started = await fetch('http://127.0.0.1:' + ctx.machine.port + '/v1/agent/session', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': instance.sessions[lead.name].token },
    body: JSON.stringify({ action: 'start', role: 'researcher', title: 'Probe', brief: 'Fixture', attempt_id: 'review-check' }),
  });
  const value = await started.json();
  assert.equal(started.status, 200, JSON.stringify(value).slice(0, 200));
  const helper = value.session;
  assert.equal(helper.cli, 'kimi');
  const review = body => api(ctx, route + '/native-review', body ? { method: 'POST', body } : {});
  const prompt = await until(async () => (await review()).body.review);
  assert.equal(prompt.helper, helper.name);
  assert.equal(prompt.kind, 'tool');
  assert.equal(prompt.command, 'Wheelchair tool wheelchair_read_context()');
  const deny = { helper: helper.name, key: prompt.key, decision: 'deny' };
  assert.equal((await review({ ...deny, helper: lead.name })).status, 409);
  assert.equal((await review({ ...deny, key: 'old' })).status, 409);
  assert.equal((await review(deny)).status, 202);
  assert.equal(await until(() => fs.readFile(path.join(ctx.root, 'decision'), 'utf8').catch(() => '')), 'cancelled');
  assert.equal((await review(deny)).status, 409);
});

for (const cli of ['kimi', 'agy']) test(cli + ' queues identical follow-ups visibly until the current ACP request settles',
  { timeout: 45000 }, async t => {
    const connector = require('../../connectors').machine(cli);
    t.mock.method(connector, 'loginStatus', () => ({ logged_in: true, authenticated: true }));
    const ctx = await setupRealMachine({
      machineConfig: ({ project }) => ({ native_runtime: { protocol: 1, projects: [project], additional_clis: [cli] } }),
      beforeViewerStart: async ({ instance, root }) => {
      await fs.writeFile(path.join(root, 'bin', cli), `#!${process.execPath}
const fs = require('node:fs'), root = ${JSON.stringify(root)};
if (process.argv[2] === '--version') { console.log('${cli === 'kimi' ? '2.10.1' : '1.5.32'}'); process.exit(0); }
if (process.argv[2] === 'models') { console.log('gemini-4-neon-high'); process.exit(0); }
if (process.argv[2] !== 'acp') process.exit(1);
const send = data => console.log(JSON.stringify(data));
const sessionId = require('node:crypto').randomUUID();
const kimi = ${cli === 'kimi'};
const path = require('node:path');
const log = kimi
  ? path.join(process.env.KIMI_CODE_HOME, 'sessions', 'fixture', sessionId, 'agents/main/wire.jsonl')
  : path.join(process.env.HOME, '.gemini/antigravity-cli/brain', sessionId, '.system_generated/logs/transcript.jsonl');
fs.mkdirSync(path.dirname(log), { recursive: true });
const append = row => fs.appendFileSync(log, JSON.stringify({ time: Date.now(), ...row }) + '\\n');
if (kimi) append({ type: 'metadata', protocol_version: '1.5' });
const models = ['kimi-code/kimi-for-coding', 'kimi-code/k3', 'kimi-code/k3.1-pro', 'gemini-4-neon-high'];
let held, client;
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const { method, id, params } = JSON.parse(line);
  if (method === 'initialize') return send({ id, result: { protocolVersion: 1 } });
  if (method === 'session/new') {
    const [modulePath, config] = params.mcpServers[0].args;
    client = require(modulePath).connect(config);
    if (kimi) return send({ id, result: { sessionId, configOptions: [{ id: 'model', category: 'model',
      type: 'select', currentValue: 'kimi-code/k3.1-pro', options: models.map(value => ({ value })) }] } });
    return send({ id, result: { sessionId,
      models: { availableModels: models.map(modelId => ({ modelId })) } } });
  }
  if (method === 'session/set_model') return send({ id, result: {} });
  if (method !== 'session/prompt') return;
  if (held) process.exit(2);
  const text = params.prompt[0].text.split('\\n')[0];
  if (text === 'hold' || text === 'identical') fs.appendFileSync(root + '/inputs', JSON.stringify([id, text]) + '\\n');
  send({ method: 'session/update', params: { sessionId, update: {
    sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } } } });
  append(kimi ? { type: 'turn.prompt', origin: { kind: 'user' }, input: params.prompt, turnId: id }
    : { type: 'USER_INPUT', content: text, turn_id: id });
  const finish = () => {
    append(kimi ? { type: 'context.append_loop_event', event: { stepUuid: String(id), type: 'content.part',
      part: { type: 'text', text: 'ok' } } } : { type: 'PLANNER_RESPONSE', content: 'ok', turn_id: id });
    send({ id, result: { stopReason: 'end_turn' } });
  };
  const key = text.match(/private handoff ([a-f0-9-]+)/)?.[1];
  if (key) {
    for (let page = 0; ; page++) {
      const value = await client.execute('wheelchair_read_context', { id: key, page });
      const part = JSON.parse(value.content[0].text);
      if (!part.final) continue;
      await client.execute('wheelchair_ack_context', { id: key, marker: part.text.trim().split(' ').at(-1) });
      break;
    }
  }
  if (text !== 'hold') return finish();
  held = setInterval(() => {
    if (fs.existsSync(root + '/release')) { clearInterval(held); held = null; finish(); send({ id, result: { stopReason: 'end_turn' } }); }
  }, 25);
});`, { mode: 0o755 });
      if (connector.checkVersion) await instance.checkVersion(cli);
    } });
    const { instance } = ctx;
    t.after(async () => {
      try {
        for (const owner of instance.nativeOwners.owners.values()) await until(() => instance.nativeOwners.stop(owner.launch));
      } finally { await ctx.close(); }
    });
    instance.config.hub_url = ctx.server.url;
    const provider = cli === 'agy' ? 'gemini' : cli;
    if (cli === 'agy') {
      const pinned = await api(ctx, '/settings/models', { method: 'PUT',
        body: { provider, slot: 'heavy', model: 'gemini-4-neon', effort: 'high' } });
      assert.equal(pinned.status, 200, pinned.body.detail);
    }
    const configured = await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: [provider] } });
    assert.equal(configured.status, 200, configured.body.detail);
    const made = (await api(ctx, '/threads', { method: 'POST', body: { project: ctx.project, cli } })).body;
    const lead = made.sessions?.[0];
    assert.equal(lead?.cli, cli, made.detail);
    assert.equal(lead.transport, 'native', lead.status);
    assert.equal(lead.native_runtime.required, true);
    assert.equal(lead.native_runtime.capabilities.includes('steer'), false);
    const route = '/threads/' + made.id;
    const current = async () => (await api(ctx, route + '/chat')).body.thread.sessions[0];
    const inputs = async () => (await fs.readFile(path.join(ctx.root, 'inputs'), 'utf8')).trim().split('\n').map(JSON.parse);
    const post = async (text, client_id) => {
      const result = await api(ctx, route + '/messages', { method: 'POST', body: { text, client_id } });
      assert.equal(result.status, 202, result.body.detail);
    };
    await until(async () => (await current()).turn_ended);
    await post('hold', 'holding');
    await until(async () => (await current()).native_turn);
    await post('identical', 'first');
    await post('identical', 'second');
    await until(async () => (await current()).queue?.length === 2);
    assert.deepEqual((await inputs()).map(row => row[1]), ['hold']);
    await fs.writeFile(path.join(ctx.root, 'release'), '');
    await until(async () => {
      const session = await current();
      return session.turn_ended && !session.queue?.length && (await inputs()).length === 3;
    });
    const rows = await inputs();
    assert.deepEqual(rows.map(row => row[1]), ['hold', 'identical', 'identical']);
    assert.equal(new Set(rows.map(row => row[0])).size, 3);
    const replies = async () => (await api(ctx, route + '/chat')).body.items.filter(item => item.type === 'assistant');
    await until(async () => (await replies()).length >= 3);
    assert.deepEqual((await replies()).map(item => item.text), ['ok', 'ok', 'ok']);
    const saved = instance.sessions[lead.name];
    assert.ok(saved.source_transcript.includes(path.sep + (saved.kimi_session_id || saved.agy_conversation_id) + path.sep));
    await until(async () => {
      const result = await api(ctx, route + '/archive', { method: 'POST', body: {} });
      assert.equal(result.status, 200);
      return !result.body.pending;
    });
    assert.equal((await replies()).length, 3);
  });
