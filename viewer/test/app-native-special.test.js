'use strict';
require('./helpers/isolate-models');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { thread, api } = require('./helpers/app');
const { setupRealMachine } = require('./helpers/real-machine');

async function until(read, description) {
  for (let i = 0; i < 250; i++) {
    const result = await read();
    if (result) return result;
    await delay(50);
  }
  assert.fail(description);
}

function claudeFixture(root) {
  return `#!${process.execPath}
const fs = require('node:fs');
const argv = process.argv;
if (argv[2] === '--version') { console.log('2.1.348 (Claude Code)'); process.exit(0); }
if (argv[2] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); }
const value = flag => argv[argv.indexOf(flag) + 1];
if (process.env.WHEELCHAIR_SESSION_TOKEN || !fs.statSync(value('--append-system-prompt-file')).size) process.exit(1);
const session_id = value('--session-id');
const entry = JSON.parse(value('--mcp-config')).mcpServers.wheelchair;
const tool = require(entry.args[0]).connect(entry.args[1]);
const root = ${JSON.stringify(root)};
const names = tool.tools.map(t => t.name);
const mode = names.includes('wheelchair_assistant_threads') ? 'assistant' : names.includes('wheelchair_project_lead_threads') ? 'project_lead' : names.includes('wheelchair_session_history') ? 'ordinary' : 'helper';
// Only a researcher or a lead with command access has tools of its own.
const own = mode === 'helper' ? ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']
  : mode === 'ordinary' && names.includes('wheelchair_shell') ? ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Agent', 'Skill'] : [];
if (value('--tools').split(',').filter(Boolean).sort().join() !== own.sort().join()) process.exit(1);
const log = text => fs.appendFileSync(root + '/' + mode + '.log', text + '\\n');
log(JSON.stringify(names));
const send = body => console.log(JSON.stringify({ session_id, ...body }));
const target = () => fs.readFileSync(root + '/target', 'utf8');
async function call(name, args, id) {
  const result = await tool.execute('wheelchair_' + mode + '_' + name, args, id);
  return result.content[0].text;
}
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const row = JSON.parse(line);
  if (row.type === 'control_request') return send({ type: 'control_response', response: { request_id: row.request_id, subtype: 'success' } });
  send(row);
  fs.appendFileSync(root + '/' + mode + '.echo', JSON.stringify({ uuid: row.uuid, session_id, text: row.message.content }) + '\\n');
  const text = row.message.content;
  if (mode === 'ordinary') log('got ' + text.split('\\n')[0]);
  else if (text.startsWith('file-fixture')) {
    const share = () => tool.execute('wheelchair_file', { path: process.cwd() + '/example.txt', title: 'Example' }, 'one-file');
    await Promise.all([share(), share()]);
  }
  else if (text.startsWith('list-fixture')) return log('listed ' + await call('threads', {}));
  else if (text.startsWith('correction')) log('steered correction');
  else if (text.startsWith('relay-fixture')) {
    const relay = () => call('message', { thread: target(), text: 'test from ' + mode }, 'retry').then(() => log('sent'));
    await Promise.all([relay(), relay()]);
  } else if (text.startsWith('consult-fixture')) log('consult ' + await call('consult', { thread: target(), text: 'fixture question' }));
  else if (text.includes('[wc:consultation ')) await call('consult_reply', { request_id: text.split('[wc:consultation ')[1].split(']')[0], text: 'fixture answer' });
  else if (text.startsWith('helper-fixture')) await tool.execute('wheelchair_session_start', { role: 'researcher', title: 'Fixture', attempt: 'fixture-helper', brief: 'Read-only task' });
  else if (text.includes('Research fixture complete')) log('helper report');
  else if (text.startsWith('follow-fixture')) log('follow ' + await call('follow', { thread: target() }));
  else if (text.startsWith('[wc:follow-update ')) {
    const raw = await call('message', { thread: target(), text: 'must be rejected' });
    let result; try { result = JSON.parse(raw); } catch {}
    log(result?.status === 'refused' && result.reason === 'project lead cannot perform state-changing actions during a follow-update turn' ? 'fenced rejected' : 'fenced ' + raw);
  }
  send({ type: 'result', subtype: 'success', result: mode === 'helper' ? 'Research fixture complete' : 'done' });
});`;
}

for (const cli of ['codex', 'claude']) test(cli + ' native assistant and project lead use separate authenticated tools and accept direct corrections', { timeout: 60000 }, async t => {
  const provider = require('../../connectors').manifest(cli).provider;
  const connector = require('../../connectors').machine(cli);
  if (cli === 'codex') t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const priorHome = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  t.after(() => { if (priorHome !== undefined) process.env.CODEX_HOME = priorHome; });
  const ctx = await setupRealMachine({ machineOptions: ({ project }) => ({ nativePilotProject: project, nativePilotSpecial: true, nativePilotChildren: true, ...(cli === 'claude' ? { nativePilotProviders: [cli] } : {}) }), beforeViewerStart: async ({ root }) => {
    if (cli === 'claude') {
      return fs.writeFile(path.join(root, 'bin', cli), claudeFixture(root), { mode: 0o755 });
    }
    await fs.writeFile(path.join(root, 'bin', 'codex'), `#!${process.execPath}
const fs = require('node:fs');
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(1);
const send = data => console.log(JSON.stringify(data));
const threadId = require('node:crypto').randomUUID();
const root = ${JSON.stringify(root)};
let mode, n = 0, replies = 0;
function log(text) { fs.appendFileSync(root + '/' + mode + '.log', text + '\\n'); }
function end() { send({ method: 'turn/completed', params: { threadId, turn: { id: 'turn-' + n, status: 'completed' } } }); }
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params, result } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize') reply({});
  if (method === 'configRequirements/read') reply({ requirements: null });
  if (method === 'config/read') reply({ config: { features: { hooks: false } } });
  if (method === 'hooks/list') reply({ data: [] });
  if (method === 'thread/start') {
    const names = params.dynamicTools.map(tool => tool.name);
    mode = names.includes('wheelchair_assistant_threads') ? 'assistant' : names.includes('wheelchair_project_lead_threads') ? 'project_lead' : names.includes('wheelchair_session_history') ? 'ordinary' : 'helper';
    log(JSON.stringify(names));
    reply({ thread: { id: threadId }, model: params.model });
  }
  if (method === 'turn/start') {
    const turn = { id: 'turn-' + ++n };
    send({ method: 'turn/started', params: { threadId, turn } });
    reply({ turn });
    const text = params.input[0].text;
    if (mode === 'ordinary') log('got ' + text.split('\\n')[0]);
    if (mode === 'helper') {
      send({ method: 'item/completed', params: { threadId, turnId: turn.id,
        item: { id: 'answer', type: 'agentMessage', phase: 'final_answer', text: 'Research fixture complete' } } });
      end();
    } else if (text.startsWith('file-fixture')) {
      send({ id: 'file', method: 'item/tool/call', params: { threadId, turnId: turn.id,
        callId: 'one-file', tool: 'wheelchair_file', arguments: { path: process.cwd() + '/example.txt', title: 'Example' } } });
    } else if (text.startsWith('helper-fixture')) {
      send({ id: 'helper', method: 'item/tool/call', params: {
        threadId, turnId: turn.id, callId: 'helper', tool: 'wheelchair_session_start',
        arguments: { role: 'researcher', title: 'Fixture', attempt: 'fixture-helper', brief: 'Read-only task' },
      } });
    } else if (text.includes('Research fixture complete')) {
      log('helper report');
      end();
    } else if (text.startsWith('follow-fixture') || text.startsWith('[wc:follow-update ')) {
      const follow = text.startsWith('follow-fixture');
      send({ id: follow ? 'follow' : 'fenced', method: 'item/tool/call', params: {
        threadId, turnId: turn.id, callId: 'follow-' + turn.id,
        tool: follow ? 'wheelchair_project_lead_follow' : 'wheelchair_project_lead_message',
        arguments: { thread: fs.readFileSync(root + '/target', 'utf8'), ...(follow ? {} : { text: 'must be rejected' }) },
      } });
    } else if (text.startsWith('consult-fixture')) {
      send({ id: 'consult', method: 'item/tool/call', params: {
        threadId, turnId: turn.id, callId: 'consult', tool: 'wheelchair_assistant_consult',
        arguments: { thread: fs.readFileSync(root + '/target', 'utf8'), text: 'fixture question' },
      } });
    } else if (text.includes('[wc:consultation ')) {
      send({ id: 'consult-reply', method: 'item/tool/call', params: {
        threadId, turnId: turn.id, callId: 'answer', tool: 'wheelchair_project_lead_consult_reply',
        arguments: { request_id: text.split('[wc:consultation ')[1].split(']')[0], text: 'fixture answer' },
      } });
    } else if (text.startsWith('relay-fixture')) {
      const target = fs.readFileSync(root + '/target', 'utf8');
      for (const attempt of [1, 2]) send({ id: 'relay-' + attempt, method: 'item/tool/call', params: {
        threadId, turnId: turn.id, callId: 'same-call', tool: 'wheelchair_' + mode + '_message',
        arguments: { thread: target, text: 'test from ' + mode },
      } });
    } else if (text.startsWith('list-fixture')) send({ id: 'list', method: 'item/tool/call', params: {
      threadId, turnId: turn.id, callId: 'list', tool: 'wheelchair_' + mode + '_threads', arguments: {},
    } });
    else end();
  }
  if (!method && String(id).startsWith('relay-')) {
    log(result.success ? 'sent' : 'rejected');
    if (++replies === 2) end();
  }
  if (!method && ['consult', 'consult-reply', 'follow', 'fenced', 'helper', 'file'].includes(id)) {
    const raw = result.success ? result.contentItems[0].text : JSON.stringify(result);
    let parsed; try { parsed = JSON.parse(raw); } catch {}
    log(id === 'fenced' && parsed?.status === 'refused' && parsed.reason === 'project lead cannot perform state-changing actions during a follow-update turn' ? 'fenced rejected' : id + ' ' + raw);
    end();
  }
  if (!method && id === 'list') log(result.success ? 'listed ' + result.contentItems[0].text : 'failed');
  if (method === 'turn/steer') {
    log('steered ' + params.input[0].text.split('\\n')[0]);
    reply({ turnId: params.expectedTurnId });
    end();
  }
});`, { mode: 0o755 });
  } });
  const { instance } = ctx;
  t.after(async () => {
    try {
      for (const owner of instance.nativeOwners.owners.values()) await until(() => instance.nativeOwners.stop(owner.launch), 'stop');
    } finally { await ctx.close(); }
  });
  instance.config.hub_url = ctx.server.url;
  const ordinary = await thread(ctx, { project: ctx.project, cli });
  assert.equal(ordinary.sessions[0].transport, 'native');
  await fs.writeFile(path.join(ctx.root, 'target'), ordinary.id);
  const preferences = body => api(ctx, '/settings/preferences', { method: 'PUT', body });
  assert.equal((await preferences({ project_leads: 'on', provider_orders: {
    assistant: [provider], 'project-lead': [provider], researcher: [provider],
  } })).status, 200);
  let ask, projectSend, projectSession;
  for (const mode of ['assistant', 'project_lead']) {
    if (mode === 'assistant') assert.equal((await preferences({ assistant: 'on' })).status, 200);
    const made = mode === 'assistant' ? await api(ctx, '/assistant') :
      await api(ctx, '/project-leads', { method: 'POST', body: { machine: 'hub', path: ctx.project } });
    assert.equal(made.status, 200, JSON.stringify(made.body).slice(0, 240));
    const route = '/threads/' + made.body.thread;
    const lead = async () => (await api(ctx, route + '/chat')).body.thread.sessions[0];
    const send = async text => assert.equal((await api(ctx, route + '/messages', { method: 'POST', body: { text, client_id: mode + text } })).status, 202);
    if (mode === 'project_lead') {
      projectSend = send;
      projectSession = lead;
      await send('initialize');
    }
    else ask = send;
    const session = await until(async () => { const s = await lead(); return s?.ready && s; }, mode + ' startup');
    assert.equal(session.cli, cli);
    assert.equal(session.transport, 'native', mode + ' ' + session.cli + ' ' + session.status);
    assert.equal(instance.nativeOwners.reserved(session.name), true);
    const log = () => fs.readFile(path.join(ctx.root, mode + '.log'), 'utf8');
    const names = JSON.parse((await log()).split('\n')[0]);
    assert.ok(names.includes('wheelchair_' + mode + '_threads'));
    assert.ok(!names.includes('wheelchair_' + (mode === 'assistant' ? 'project_lead' : 'assistant') + '_threads'));
    await until(async () => { const s = await lead(); return s.turn_ended && !s.queue.length; }, mode + ' initialized');
    assert.ok(names.includes('wheelchair_file') && names.includes('wheelchair_image'));
    const current = instance.sessions[session.name];
    await fs.writeFile(path.join(current.worktree, 'example.txt'), mode);
    await send('file-fixture');
    const files = async () => (await api(ctx, route + '/chat')).body.thread.cards.filter(c => c.kind === 'file');
    await until(async () => (await files()).length && (await lead()).turn_ended, mode + ' file card');
    const cards = await files();
    assert.equal(cards.length, 1);
    assert.equal(cards[0].title, 'Example');
    assert.equal(await fs.readFile(path.join(instance.stateDir, 'uploads', made.body.thread, cards[0].file), 'utf8'), mode);
    await send('list-fixture');
    await until(async () => (await log()).includes('listed ') || (await log()).includes('failed'), mode + ' list call');
    assert.ok((await log()).includes(ordinary.id), mode + ' thread visibility');
    await send('correction');
    await until(async () => (await log()).includes('steered correction'), mode + ' correction');
    // The turn can end before the hub has the correction's receipt; it leaves the queue once it is recorded as sent.
    await until(async () => { const s = await lead(); return s.turn_ended && !s.queue.length; }, mode + ' settled');
    if (cli === 'claude') {
      const echoes = (await fs.readFile(path.join(ctx.root, mode + '.echo'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
      const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.body.thread + '.json'), 'utf8'));
      const ids = [];
      for (const prefix of ['list-fixture', 'correction']) {
        const echo = echoes.find(e => e.text.startsWith(prefix));
        const sent = saved.sent.find(e => e.text.startsWith(prefix));
        assert.deepEqual(sent.transcript_record, { uuid: echo.uuid, conversation_id: echo.session_id });
        ids.push(echo.uuid);
      }
      assert.notEqual(...ids);
    }
    await send('relay-fixture');
    await until(async () => (await log()).split('\n').filter(row => row === 'sent').length === 2, mode + ' duplicate confirmation');
    const marker = '[wc:' + mode.replace('_', '-') + '] test from ' + mode;
    const deliveries = async () => (await fs.readFile(path.join(ctx.root, 'ordinary.log'), 'utf8')).split('\n').filter(row => row.includes(marker));
    await until(async () => (await deliveries()).length, mode + ' delivery');
    await until(async () => (await lead()).turn_ended, mode + ' send completed');
    assert.equal((await deliveries()).length, 1);
  }
  await ask('consult-fixture');
  const answers = async () => (await fs.readFile(path.join(ctx.root, 'assistant.log'), 'utf8')).split('\n').filter(line => line.startsWith('consult '));
  await until(async () => (await answers()).length, 'consultation response');
  assert.match((await answers())[0], /fixture answer/);
  assert.equal((await projectSession()).follow_update_protocol, 2);
  await until(async () => (await projectSession()).turn_ended, 'consultation settled');
  const projectLog = () => fs.readFile(path.join(ctx.root, 'project_lead.log'), 'utf8');
  await projectSend('helper-fixture');
  await until(async () => (await projectLog()).includes('helper report'), 'project researcher returned');
  const helper = Object.values(instance.sessions).find(s => s.project_lead_helper);
  assert.equal(helper.role, 'researcher');
  assert.equal(helper.transport, 'native');
  await until(async () => (await projectSession()).turn_ended, 'project helper settled');
  await projectSend('follow-fixture');
  await until(async () => (await projectLog()).includes('follow {'), 'follow registered');
  await until(async () => (await projectSession()).turn_ended, 'follow settled');
  const http = require('node:http');
  const hubRequests = [];
  const proxy = http.createServer((request, response) => {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks);
      if (request.url === '/api/machine/project-lead') hubRequests.push(body.toString());
      const upstream = http.request(ctx.server.url + request.url, { method: request.method, headers: request.headers }, reply => {
        response.writeHead(reply.statusCode, reply.headers); reply.pipe(response);
      });
      upstream.on('error', error => response.destroy(error));
      upstream.end(body);
    });
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => proxy.close(resolve)));
  instance.config.hub_url = 'http://127.0.0.1:' + proxy.address().port;
  const source = instance.sessions[ordinary.sessions[0].name];
  const result = await fetch('http://127.0.0.1:' + ctx.machine.port + '/v1/agent/cards', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': source.token },
    body: JSON.stringify({ kind: 'needs', title: 'Fixture', body: 'Check this fixture' }),
  });
  assert.ok(result.ok, (await result.text()).slice(0, 180));
  await until(async () => (await projectLog()).includes('fenced rejected'), 'informational follow action refused');
  await until(async () => (await projectSession()).turn_ended, 'update settled');
  assert.ok(!(await fs.readFile(path.join(ctx.root, 'ordinary.log'), 'utf8')).includes('must be rejected'));
  assert.ok(!hubRequests.some(body => body.includes('must be rejected')));
  await projectSend('after-follow');
  await until(async () => { const s = await projectSession(); return s.turn_ended && !s.queue.length; }, 'resumed normal chat');
});


test('a project lead starts a Claude researcher with web access and no shell', { timeout: 60000 }, async t => {
  const ctx = await setupRealMachine({ installedDefault: true, beforeViewerStart: async ({ root }) => {
    const script = claudeFixture(root)
      .replace('log(JSON.stringify(names));', "log(JSON.stringify({ names, own: value('--tools') }));");
    await fs.writeFile(path.join(root, 'bin', 'claude'), script, { mode: 0o755 });
  } });
  const { instance } = ctx;
  t.after(async () => {
    try {
      for (const owner of instance.nativeOwners.owners.values()) await until(() => instance.nativeOwners.stop(owner.launch), 'stop');
    } finally { await ctx.close(); }
  });
  instance.config.hub_url = ctx.server.url;
  await thread(ctx, { project: ctx.project, cli: 'claude' });
  assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on', provider_orders: { 'project-lead': ['claude'], researcher: ['claude'] } } })).status, 200);
  const made = await api(ctx, '/project-leads', { method: 'POST', body: { machine: 'hub', path: ctx.project } });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  const route = '/threads/' + made.body.thread;
  const lead = async () => (await api(ctx, route + '/chat')).body.thread.sessions[0];
  const send = async text => assert.equal((await api(ctx, route + '/messages', { method: 'POST', body: { text, client_id: text } })).status, 202);
  await send('initialize');
  await until(async () => { const s = await lead(); return s?.ready && s.turn_ended; }, 'project lead ready');
  await send('helper-fixture');
  await until(async () => fs.readFile(path.join(ctx.root, 'helper.log'), 'utf8').catch(() => ''), 'researcher launched');
  const row = JSON.parse((await fs.readFile(path.join(ctx.root, 'helper.log'), 'utf8')).split('\n')[0]);
  assert.deepEqual(row.own.split(','), ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']);
  assert.ok(!row.names.includes('wheelchair_shell'));
  const helper = await until(() => Object.values(instance.sessions).find(s => s.project_lead_helper), 'researcher registered');
  assert.equal(helper.role, 'researcher');
  assert.equal(helper.cli, 'claude');
});

for (const native of [true, false]) {
  test(`assistant live restart uses the ${native ? 'native-only' : 'tmux'} request and adopts its receipt`, async t => {
    const { createServer } = require('node:http');
    const { once } = require('node:events');
    const { closeHttpServer } = require('../../test-support/http-teardown.js');
    const { makeTemp } = require('../../test-support/run-dir.js');
    const { Hub } = require('../app/hub.js');
    const restart = require('../app/live-restart.js');
    const settings = require('../app/settings.js');
    const stateDir = await makeTemp('assistant-restart-');
    const hub = new Hub({ stateDir, root: path.resolve(__dirname, '../..'), codeVersion: 'test-version' });
    await hub.state.init();
    const threadId = 'assistant-restart';
    const source = {
      name: `wc-${threadId}-lead`, thread_id: threadId, role: 'lead', assistant: true,
      provider: 'claude', cli: 'claude', account: 'default-claude', token: 'source-token',
      status: 'ready', ready: true, live: true, launch_confirmed: true, turn_ended: true,
      transport: native ? 'native' : 'tmux',
      ...(native ? { native_runtime: { version: 1 }, session_instance: 'outgoing' } : {}),
    };
    let running = source;
    let discoverInstance = native ? 'mismatch' : undefined;
    let inspected = false;
    const posts = [];
    const server = createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      const input = body && JSON.parse(body);
      const route = new URL(request.url, 'http://localhost').pathname;
      const reply = (status, value) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(value));
      };
      const listed = running ? [{ ...running, managed: true, running: true }] : [];
      if (request.method === 'GET' && route === '/v1/status') {
        return reply(200, {
          version: 'test-version', live_restart: 1, claude: { installed: true, logged_in: true },
          accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }], sessions: listed,
          ...(native ? { agent_transport: 'native', native_restart_protocol: 1, native_restart_sessions: [{ name: source.name, instance: discoverInstance }] } : {}),
        });
      }
      if (request.method === 'GET' && route === '/v1/sessions') return reply(200, listed);
      if (request.method === 'POST') {
        posts.push({ route, input });
        if (route === '/v1/preflight') return reply(200, { ok: true });
        if (route === `/v1/sessions/${source.name}/restart` && input.action === 'stop'
            && input.thread_id === threadId) {
          running = null;
          return reply(200, { state: 'stopped' });
        }
        if (running && route === `/v1/sessions/${running.name}/restart` && input.action === 'inspect') {
          if (input.thread_id !== running.thread_id || input.restart_attempt !== running.restart_attempt) {
            return reply(409, { error: 'inspection identity mismatch' });
          }
          if (!inspected) {
            inspected = true;
            return reply(200, { state: 'starting' });
          }
          return reply(200, { state: 'running', session: running });
        }
        if (route === (native ? '/v1/native/sessions' : '/v1/sessions') && !running) {
          running = {
            name: input.name, thread_id: input.thread_id, role: input.role, restart_attempt: input.restart_attempt,
            cli: input.cli, account: input.account.id, model: input.model ?? null, status: 'ready',
            ...(native ? { transport: 'native', native_runtime: { version: 1 }, session_instance: 'incoming', pane_generation: 'native-pane' } : {}),
          };
          return reply(200, running);
        }
      }
      return reply(404, { error: 'unsupported fixture call' });
    });
    t.after(() => closeHttpServer(server));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
      hub: { name: 'hub', address: '127.0.0.1', port: server.address().port, secret: 'test-secret' },
    }));
    await settings.update(hub, value => { value.assistant = 'on'; value.lead_order = ['claude']; });
    await hub.save({
      id: threadId, assistant: true, project: null, machine: 'hub', title: 'Personal assistant',
      provider: 'claude', cli: 'claude', cards: [], queues: {}, sessions: [source],
    });

    assert.deepEqual(await restart.publicRestartState(hub, await hub.threadSnapshot(threadId)), {
      restart_eligible: true, restart: null,
    });
    const attempt = { expected_lead: source.name, attempt_id: 'special-transport' };
    if (native) {
      await assert.rejects(restart.startOrReplay(hub, threadId, attempt), { status: 409, message: /started before the last update/ });
      assert.equal(posts.some(call => call.input.action === 'stop'), false);
      discoverInstance = source.session_instance;
    }
    const initial = await restart.startOrReplay(hub, threadId, attempt);
    assert.equal(initial.state, 'pending', JSON.stringify(initial));
    const result = await until(async () => {
      await restart.reconcileThread(hub, threadId);
      const outcome = restart.latestOutcome(await hub.threadSnapshot(threadId));
      return outcome?.attempt_id === attempt.attempt_id && outcome.state !== 'pending' && outcome;
    }, 'assistant restart did not reach a terminal outcome');
    assert.equal(result.state, 'succeeded', JSON.stringify(result));
    const saved = await hub.thread(threadId);
    const body = posts.find(call => call.route === (native ? '/v1/native/sessions' : '/v1/sessions')).input;
    assert.equal(body.assistant, true);
    assert.equal(body.restart_attempt, attempt.attempt_id);
    assert.deepEqual(posts.filter(call => call.input.action === 'inspect').map(call => call.input), [
      { action: 'inspect', thread_id: threadId, restart_attempt: attempt.attempt_id },
      { action: 'inspect', thread_id: threadId, restart_attempt: attempt.attempt_id },
    ]);
    assert.equal(Object.hasOwn(body, 'project_dir'), false);
    assert.equal(Object.hasOwn(body, 'required_native_protocol'), native);
    assert.equal(body.required_native_protocol, native ? 1 : undefined);
    assert.equal(saved.active_lead, body.name);
    assert.equal(saved.sessions.find(session => session.name === source.name).live, false);
    const adopted = saved.sessions.find(session => session.name === body.name);
    assert.equal(adopted.launch_confirmed, true);
    if (native) {
      assert.equal(adopted.transport, 'native');
      assert.equal(adopted.session_instance, 'incoming');
    } else {
      assert.equal(adopted.native_runtime, undefined);
      assert.equal(adopted.session_instance, undefined);
    }
  });
}

test('agy restricted project follow-update refusal creates no ordinary prompt and marks schedule run interrupted on event and receipt paths', async () => {
  const { makeDir } = require('./helpers/server');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const followDelivery = require('../app/project-follow-delivery');

  for (const mode of ['event', 'receipt']) {
    const hub = new Hub({ stateDir: await makeDir('app-special-agy-' + mode + '-') });
    await hub.state.init();
    const submits = [];
    const threadId = 'pl-' + mode;
    const leadName = 'wc-' + threadId + '-lead';
    const submitId = 'fu-' + mode;
    const runId = 'run-' + mode;
    const refusalCompletion = {
      thread_id: threadId, session: leadName, type: 'turn-failed', delivery_id: 'del-' + mode,
      session_instance: 'inst-pl', pane_generation: 1, account: 'default-gemini',
      native_outcome: 'failed', receipt_turn_id: 'turn-' + mode,
      error: 'Antigravity ended the turn after refusing run_command. This kind of turn is not retried automatically',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'not_retried' },
      follow_update: { submit_id: submitId, state: 'consumed', turn_ended: true },
    };
    hub.call = async (_m, route, method, body) => {
      if (method === 'GET' && route.includes('/receipts/')) {
        return {
          id: submitId, disposition: 'accepted', turn_id: 'turn-' + mode, turn_state: 'ended',
          session_instance: 'inst-pl', pane_generation: 1, account: 'default-gemini',
          follow_update: { submit_id: submitId, state: 'consumed', turn_ended: true },
          completion: refusalCompletion,
        };
      }
      if (method === 'POST' && route.endsWith('/submit')) {
        submits.push(body);
        return { id: body.id, disposition: 'accepted', turn_id: 'turn-extra', turn_state: 'active' };
      }
      return { ok: true };
    };
    await hub.save({
      id: threadId, project_lead: true, project: '/tmp/p', machine: 'hub', title: 'Project lead',
      provider: 'gemini', cli: 'agy', cards: [], queues: {}, delivered_ids: [], asides: [],
      sent: [{ to: leadName, source: 'user', text: 'Check the project' }],
      active_lead: leadName,
      _project_schedule_runs: {
        [runId]: { run_id: runId, schedule_id: 'sched-1', session: leadName, state: 'running', started_at: new Date().toISOString() },
      },
      sessions: [{
        name: leadName, role: 'lead', cli: 'agy', provider: 'gemini', account: 'default-gemini',
        transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'interrupt'], versionString: '1.6.2' },
        live: true, ready: true, status: 'ready', turn_ended: false, queue: [],
        follow_update_protocol: 2, session_instance: 'inst-pl', pane_generation: 1,
        _lead_input_enrollment: { session: leadName, session_instance: 'inst-pl', pane_generation: 1, state: 'committed', id: 'inst-pl', protocol: 1, account: 'default-gemini' },
        _follow_update_turn: { submit_id: submitId, state: 'active', schedule_run_id: runId, started_at: new Date().toISOString() },
      }],
    });

    if (mode === 'event') {
      await hub.withThread(threadId, () => sessions.event(hub, refusalCompletion));
    } else {
      await hub.withThread(threadId, async () => {
        const t = await hub.thread(threadId);
        await followDelivery.reconcileActiveTurn(hub, t, t.sessions[0]);
        await hub.save(t);
      });
    }

    const saved = await hub.thread(threadId);
    assert.equal(saved._project_schedule_runs[runId].state, 'settled');
    assert.equal(saved._project_schedule_runs[runId].outcome, 'interrupted');
    assert.equal(saved.sessions[0].queue.length, 0);
    assert.equal(submits.length, 0);
    assert.equal(saved.sessions[0]._carry_on_at, undefined);
    if (mode === 'event') {
      assert.equal(saved.sessions[0]._stall?.reason, 'turn_failed');
      assert.equal(saved.sessions[0]._stall.detail.error, refusalCompletion.error);
    }
    await require('../app/quiet.js').checkQuiet(hub);
    const reasons = (await hub.thread(threadId)).cards.filter(card => card.kind === 'needs' && !card.answered).map(card => card.reason);
    assert.deepEqual(reasons, mode === 'event' ? ['lead_restart'] : []);
  }
});

test('empty assistant and project-lead turns retry once and keep one Restart lead card until a reply', async () => {
  const { makeDir } = require('./helpers/server');
  const { waitForHubEffect } = require('./helpers/app');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const quiet = require('../app/quiet');
  const routes = require('../app/routes');

  for (const kind of ['assistant', 'project_lead']) {
    const hub = new Hub({ stateDir: await makeDir('app-special-empty-' + kind + '-') });
    await hub.state.init();
    if (kind === 'project_lead') await hub.state.saveSettings({ project_leads: 'on' });
    const submits = [];
    const threadId = 'sp-' + kind.replace('_', '-');
    const leadName = 'wc-' + threadId + '-lead';
    hub.call = async (_m, route, method, body) => {
      if (method === 'POST' && route.endsWith('/submit')) {
        submits.push(body);
        return { id: body.id, disposition: 'accepted', turn_id: 'turn-sub-' + submits.length, turn_state: 'active', session_instance: body.session_instance, pane_generation: 1, account: body.account };
      }
      return { ok: true };
    };
    await hub.save({
      id: threadId, [kind]: true, ...(kind === 'project_lead' ? { project: '/tmp/p' } : {}), machine: 'hub', title: 'Special',
      provider: 'claude', cli: 'claude', cards: [], queues: {}, delivered_ids: [], asides: [],
      sent: [{ to: leadName, source: 'user', text: 'Please reply' }],
      active_lead: leadName,
      sessions: [{
        name: leadName, role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude',
        transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'interrupt'], versionString: '2.1.348' },
        live: true, ready: true, status: 'ready', turn_ended: false, queue: [],
        session_instance: 'inst-sp', pane_generation: 1, _last_turn_source: 'user',
        _lead_input_enrollment: { session: leadName, session_instance: 'inst-sp', pane_generation: 1, state: 'committed', id: 'inst-sp', protocol: 1, account: 'default-claude' },
      }],
    });

    async function complete(id, turnId, extra = {}) {
      const payload = {
        thread_id: threadId, session: leadName, type: 'turn-ended', delivery_id: id,
        session_instance: 'inst-sp', pane_generation: 1, account: 'default-claude',
        native_outcome: 'completed', receipt_turn_id: turnId, ...extra,
      };
      const request = Object.assign([Buffer.from(JSON.stringify(payload))], { method: 'POST' });
      let status;
      const response = { writeHead: code => { status = code; }, end() {} };
      await routes.handle(hub, request, response, new URL('http://localhost/wheelchair/api/machine/events'), true);
      assert.equal(status, 202);
      const saved = await hub.thread(threadId);
      assert.ok(saved.delivered_ids.includes(id));
      return saved;
    }
    const empty = { native_empty_output: true };
    const openNeeds = thread => thread.cards.filter(card => card.kind === 'needs' && !card.answered);

    // 1. First empty user turn triggers one bounded private retry
    await complete('emp-1', 'turn-user-1', empty);
    await waitForHubEffect(async () => (await hub.thread(threadId)).sessions[0].active_completion_hold?.turn_id === 'turn-sub-1',
      'the empty-turn follow-up to start');
    assert.equal(submits.length, 1);
    assert.match(submits[0].text, /ended without any visible reply/);
    await quiet.checkQuiet(hub);
    const afterFirst = await hub.thread(threadId);
    assert.deepEqual(openNeeds(afterFirst), []);
    assert.equal(afterFirst.sessions[0]._stall, undefined);
    const pub = sessions.publicSession(afterFirst.sessions[0]);
    assert.equal(pub._native_empty_turn_streak, undefined);
    assert.equal(pub._native_empty_turn_handled, undefined);
    assert.equal(pub._last_turn_source, undefined);

    // 2. The retry also finishes empty, so the saved stall produces a Restart lead card.
    const afterSecond = await complete('emp-2', 'turn-sub-1', empty);
    const stall = afterSecond.sessions[0]._stall;
    assert.equal(stall?.reason, 'turn_failed');
    assert.deepEqual(stall.detail, { delivery: 'may_have_been_received', error: 'it ended without a reply' });
    assert.deepEqual(afterSecond.sessions[0].queue, []);
    assert.equal(submits.length, 1);
    assert.deepEqual(openNeeds(afterSecond), []);
    await quiet.checkQuiet(hub);
    const cards = openNeeds(await hub.thread(threadId));
    assert.deepEqual(cards.map(card => card.reason), ['lead_restart']);
    const [card] = cards;

    // 3. Another empty turn leaves the same stall and card open.
    const afterThird = await complete('emp-3', 'turn-user-2', empty);
    assert.deepEqual(afterThird.sessions.filter(session => session._stall).map(session => session._stall.id), [stall.id]);
    assert.deepEqual(afterThird.sessions[0].queue, []);
    await quiet.checkQuiet(hub);
    assert.deepEqual(openNeeds(await hub.thread(threadId)).map(item => item.id), [card.id]);
    assert.equal(submits.length, 1);

    // 4. A non-empty reply clears the stall and answers its card.
    const done = await complete('ok-4', 'turn-user-3', { 'last-assistant-message': 'Here is the reply.' });
    assert.equal(done.sessions[0]._stall, undefined);
    assert.equal(done.sessions[0]._native_empty_turn_streak, undefined);
    await quiet.checkQuiet(hub);
    const afterReply = await hub.thread(threadId);
    assert.equal(afterReply.cards.find(c => c.id === card.id).answered, true);
    assert.deepEqual(openNeeds(afterReply), []);

    // 5. Follow updates keep their existing completion path.
    await hub.withThread(threadId, async () => {
      const t = await hub.thread(threadId);
      t.sessions[0]._last_turn_source = 'follow_update';
      await hub.save(t);
    });
    await complete('fu-emp-5', 'turn-fu-1', {
      ...empty,
      follow_update: { submit_id: 'fu-1', state: 'consumed', turn_ended: true },
    });
    await quiet.checkQuiet(hub);
    assert.equal(submits.length, 1);
    assert.deepEqual(openNeeds(await hub.thread(threadId)), []);

    // 6. A project update that ends without text still shows the lead works, so it clears a failure.
    await hub.withThread(threadId, async () => {
      const t = await hub.thread(threadId);
      await quiet.report(hub, t, t.sessions[0], 'turn_failed', { delivery: 'may_have_been_received' });
      await hub.save(t);
    });
    await quiet.checkQuiet(hub);
    assert.deepEqual(openNeeds(await hub.thread(threadId)).map(card => card.reason), ['lead_restart']);
    await complete('fu-emp-6', 'turn-fu-2', {
      ...empty,
      follow_update: { submit_id: 'fu-2', state: 'consumed', turn_ended: true },
    });
    await quiet.checkQuiet(hub);
    assert.equal((await hub.thread(threadId)).sessions[0]._stall, undefined);
    assert.deepEqual(openNeeds(await hub.thread(threadId)), []);
  }
});
