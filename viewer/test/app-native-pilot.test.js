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
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await delay(50);
  }
  assert.fail(description);
}

test('scratch thread creates a native lead and steers it through the authenticated machine API', { timeout: 50000 }, async t => {
  const connector = require('../../connectors').machine('codex');
  t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const priorHome = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  t.after(() => { if (priorHome !== undefined) process.env.CODEX_HOME = priorHome; });
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    instance.options.nativePilotProject = project;
    const script = `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(1);
const send = value => console.log(JSON.stringify(value));
let n = 0;
const threadId = require('node:crypto').randomUUID();
const sessions = ${JSON.stringify(path.join(root, 'home', '.codex', 'sessions'))};
const fs = require('node:fs');
fs.mkdirSync(sessions, { recursive: true });
function record(type, payload) {
  fs.appendFileSync(sessions + '/rollout-' + threadId + '.jsonl', JSON.stringify({ timestamp: new Date().toISOString(), type, payload }) + '\\n');
}
record('session_meta', { id: threadId });
const log = ${JSON.stringify(path.join(root, 'native-calls'))};
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize') reply({});
  if (method === 'turn/interrupt') {
    reply({});
    require('node:fs').appendFileSync(log, JSON.stringify([method, params.turnId]) + '\\n');
    const timer = setInterval(() => {
      if (!fs.existsSync(log + '-release')) return;
      clearInterval(timer);
      send({ method: 'turn/completed', params: { threadId, turn: { id: params.turnId, status: 'interrupted' } } });
    }, 25);
  }
  if (method === 'thread/start') reply({ thread: { id: threadId }, model: params.model });
  if (method === 'turn/start' || method === 'turn/steer') {
    const text = params.input[0].text;
    require('node:fs').appendFileSync(log, JSON.stringify([method, text.split('\\n')[0], params.expectedTurnId]) + '\\n');
    const turn = { id: 'turn-' + (method === 'turn/start' ? ++n : n) };
    const notify = method => send({ method, params: { threadId, turn } });
    if (method === 'turn/start') {
      notify('turn/started');
      reply({ turn });
      if (n === 2) {
        record('turn_context', { turn_id: turn.id });
        record('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
        record('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'pilot response' }] });
        require('node:child_process').execFile(process.execPath,
          [${JSON.stringify(path.resolve(__dirname, '../app/wc.js'))}, 'session', 'history'],
          { timeout: 5000 }, (error, stdout) => {
            require('node:fs').writeFileSync(log + '-history', error ? 'error' : String(!!JSON.parse(stdout)));
          });
      }
      if (n === 2 && text.startsWith('different thread')) {
        turn.status = 'completed';
        notify('turn/completed');
      }
      if (n === 1) {
        if (require('node:fs').existsSync(log + '-question')) {
          require('node:child_process').execFile(process.execPath,
            [${JSON.stringify(path.resolve(__dirname, '../app/card.js'))}, 'message', log + '-question'],
            { timeout: 5000 }, (error, stdout) => {
              require('node:fs').writeFileSync(log + '-sent', error ? 'error' : String(!!JSON.parse(stdout).id));
            });
        }
        turn.status = 'completed';
        notify('turn/completed');
      }
    } else {
      reply({ turnId: turn.id });
      turn.status = 'completed';
      notify('turn/completed');
    }
  }
});`;
    await fs.writeFile(path.join(root, 'bin', 'codex'), script, { mode: 0o755 });
  } });
  let current = ctx.instance;
  const shutdown = async service => {
    service.server.closeAllConnections();
    await new Promise(resolve => service.server.close(resolve));
    await Promise.all([...service.nativeOwners.owners.values()].map(owner => owner.pumping));
  };
  t.after(async () => {
    try {
      for (const handle of current.nativeOwners.owners.values()) {
        await until(() => current.nativeOwners.stop(handle.launch), 'exit');
      }
      if (current !== ctx.instance) await shutdown(current);
    } finally { await ctx.close(); }
  });
  ctx.instance.config.hub_url = ctx.server.url;
  const made = await thread(ctx, { project: ctx.project, cli: 'codex', message: 'first' });
  assert.ok(made.id, JSON.stringify(made));
  const lead = made.sessions[0];
  assert.equal(lead.transport, 'native');
  assert.equal(ctx.instance.liveTmux()?.has(lead.name), false);
  const send = async (text, intent, turn_key) => {
    const response = await api(ctx, '/threads/' + made.id + '/messages', {
      method: 'POST', body: { text, client_id: text, intent, turn_key },
    });
    assert.equal(response.status, 202, JSON.stringify(response.body));
    return response.body;
  };
  await send('later', 'next');
  const history = path.join(ctx.root, 'native-calls-history');
  await until(() => fs.readFile(history, 'utf8').catch(() => ''), 'agent command');
  assert.equal(await fs.readFile(history, 'utf8'), 'true');
  await shutdown(current);
  const replacementMachine = new (require('../../machine/service').MachineService)({
    stateDir: ctx.machineState, host: '127.0.0.1', port: ctx.machine.port,
    hubUrl: ctx.server.url, nativePilotProject: ctx.project,
  });
  await replacementMachine.listen();
  current = replacementMachine;
  assert.equal(replacementMachine.sessions[lead.name].transport, 'native');
  await until(async () => {
    const { items } = (await api(ctx, '/threads/' + made.id + '/chat')).body;
    return items?.some(item => item.text === 'pilot response');
  }, 'transcript after restart');
  const receipt = await send('correction');
  assert.deepEqual(await send('correction'), receipt);
  const calls = async () => (await fs.readFile(path.join(ctx.root, 'native-calls'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  await until(async () => (await calls()).length >= 4, 'steer then release queued input');
  const seen = await calls();
  assert.match(seen[0][1], /^\[wc:role\] Role: lead/);
  assert.deepEqual(seen.slice(1), [['turn/start', 'first', null], ['turn/steer', 'correction', 'turn-2'], ['turn/start', 'later', null]]);

  const chat = async () => (await api(ctx, '/threads/' + made.id + '/chat')).body.thread;
  const key = await until(async () => (await chat()).sessions[0].native_turn?.key, 'visible active turn');
  const stop = turn_key => api(ctx, '/threads/' + made.id + '/stop-turn', { method: 'POST', body: { turn_key } });
  assert.equal((await stop('stale')).status, 409);
  const replacement = await send('replacement', 'replace', key);
  assert.deepEqual(await send('replacement', 'replace', key), replacement);
  await until(async () => (await calls()).length === 5, 'interrupt');
  assert.equal((await chat()).sessions[0].native_turn.stopping, true);
  await fs.writeFile(path.join(ctx.root, 'native-calls-release'), '');
  await until(async () => (await calls()).length >= 6, 'replace after interruption');
  assert.deepEqual((await calls()).slice(4), [['turn/interrupt', 'turn-3'], ['turn/start', 'replacement', null]]);
  assert.equal((await stop(key)).status, 409);
  const final = await until(async () => (await chat()).sessions[0].native_turn?.key, 'new turn visible');
  assert.equal((await stop(final)).status, 202);
  await until(async () => (await chat()).sessions[0].turn_ended, 'settled after stop');
  assert.equal((await calls()).length, 7);
  await fs.writeFile(path.join(ctx.root, 'native-calls-question'), JSON.stringify({ to: lead.name, text: 'Can you check?', asks: true }));
  const peer = await thread(ctx, { project: ctx.project, cli: 'codex', message: 'different thread' });
  assert.ok(peer.id, JSON.stringify(peer));
  const accepted = await until(() => fs.readFile(path.join(ctx.root, 'native-calls-sent'), 'utf8').catch(() => ''), 'message card receipt');
  assert.equal(accepted, 'true');
  const peerMessage = await until(async () => (await calls()).find(call => call[1].includes('Can you check?')), 'cross-thread delivery');
  assert.equal(peerMessage[0], 'turn/start');
  assert.ok(peerMessage[1].includes(peer.sessions[0].name));
  assert.match(peerMessage[1], /\[question /);
  await until(async () => (await api(ctx, '/threads/' + peer.id + '/chat')).body.thread.sessions[0].turn_ended, 'peer settled');
  const archive = () => api(ctx, '/threads/' + peer.id + '/archive', { method: 'POST', body: {} });
  const owner = replacementMachine.nativeOwners.owners.get(peer.sessions[0].name);
  const archived = await archive();
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  if (archived.body.pending) {
    assert.deepEqual(archived.body.removed, []);
    await until(async () => (await replacementMachine.nativeOwners.inspect(owner.launch)).process === 'stopped', 'runner exit');
    const retry = await archive();
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.ok(!retry.body.pending);
  }
  assert.equal(replacementMachine.nativeOwners.owners.get(peer.sessions[0].name).stopped, true);
});
