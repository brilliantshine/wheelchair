'use strict';

// Opt-in only. One role turn, one shell command turn and one steering input.
// --takeover adds one turn to check the restored tools and history.
// The temporary hub and machine use their own state and a disposable Git repo.
// Only the installed native CLI reads its normal account.
if (process.argv[2] !== '--live') throw Error('Pass --live to spend two Codex turns');
require('../../viewer/test/helpers/isolate-models');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { setupRealMachine } = require('../../viewer/test/helpers/real-machine');
const { thread, api } = require('../../viewer/test/helpers/app');
const { recover } = require('../../machine/lib/native/journal');
const connector = require('../../connectors').machine('codex');

async function until(read, limit = 45000) {
  const deadline = Date.now() + limit;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await delay(200);
  }
  throw Error('Timed out waiting for native evidence');
}

async function smoke() {
  const home = process.env.CODEX_HOME || path.join(process.env.HOME, '.codex');
  process.env.CODEX_HOME = home;
  // Do not run the standalone credential refresher in the test machine.
  connector.preflightCommand = () => ({ file: 'codex', args: ['login', 'status'] });
  connector.firstMessage = () => '[wc:role] Role: lead\nThis is a synthetic transport test. No tools for this first message. Respond only READY. For the next message follow its instructions literally. Do not launch other agents or change files.';
  const handoff = process.argv.includes('--handoff');
  const continuity = randomUUID();
  if (handoff) connector.firstMessage = () => '[wc:role] Role: lead\nThe project code is ' + continuity +
    '. This is a synthetic handoff. Read the first and last lines and skip the padding.\n' +
    'padding\n'.repeat(25000) +
    'After calling wheelchair_ack_context, respond only with the project code from the first part. No other actions. Follow the next user message literally.';
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project }) => {
    instance.options.nativePilotProject = project;
    instance.options.nativeReadOnlyTools = true;
    const env = instance.launchEnv.bind(instance);
    instance.launchEnv = (...args) => [...env(...args), ['CODEX_HOME', home]];
  } });
  const service = ctx.instance;
  service.config.hub_url = ctx.server.url;
  const history = [];
  service.server.on('request', (request, response) => {
    if (request.url === '/v1/agent/session') response.once('finish', () => history.push(response.statusCode));
  });
  try {
    const made = await thread(ctx, { project: ctx.project, cli: 'codex',
      message: 'First call the wheelchair_session_history tool exactly once with no arguments. Never print its contents. Then run only sleep 8 in the shell without escalation or retries. After sleep, respond only ORIGINAL unless I correct you. No other tools.' });
    assert.ok(made.id, 'Scratch thread creation failed');
    const lead = made.sessions[0];
    assert.equal(lead.transport, 'native');
    const route = '/threads/' + made.id;
    const chat = async () => (await api(ctx, route + '/chat')).body;
    const owner = service.nativeOwners.owners.get(lead.name);
    const turn = await until(async () => {
      const state = await service.nativeOwners.inspect(owner.launch);
      assert.equal(state.process, 'running');
      assert.notEqual(state.work, 'blocked', 'Unexpected permission prompt');
      if (handoff && !history.length) return false;
      return state.commands && (await chat()).thread.sessions[0].native_turn?.key && state.turn;
    });
    const marker = randomUUID();
    const send = () => api(ctx, route + '/messages', { method: 'POST', body: {
      text: 'Correction. Respond only with this exact string ' + marker + ' when the command ends.', client_id: marker,
    } });
    const response = await send();
    assert.equal(response.status, 202);
    assert.deepEqual((await send()).body, response.body);
    await until(async () => (await service.nativeOwners.inspect(owner.launch)).work === 'settled');
    const { events } = recover(owner.directory, owner.launch);
    if (handoff) {
      const confirmed = events.find(e => e.type === 'handoff_confirmed');
      assert.ok(confirmed && confirmed.turn !== turn);
      assert.ok(events.some(e => e.type === 'message' && e.turn === confirmed.turn &&
        e.digest === require('node:crypto').createHash('sha256').update(continuity).digest('hex')));
      assert.ok(!require('node:fs').readdirSync(owner.directory).some(name => name.endsWith('.handoff')));
      console.log('Confirmed handoff, early content recall and cleanup');
    }
    const start = events.find(e => e.type === 'command_started' && e.turn === turn);
    const finish = events.find(e => e.type === 'command_finished' && e.turn === turn && e.item === start?.item);
    const steer = events.find(e => e.op === 'steer' && e.outcome === 'accepted' && e.turn === turn);
    assert.ok(start && steer && finish && start.seq < steer.seq && steer.seq < finish.seq);
    assert.equal(events.filter(e => e.outcome === 'accepted' && e.turn === turn).length, 2);
    await until(async () => (await chat()).items?.some(item => item.type === 'assistant' && item.text?.trim() === marker), 10000);
    assert.deepEqual(history, [200], 'Expected one authenticated agent request');
    if (process.argv.includes('--takeover')) {
      await require('./native-takeover')(owner, marker.slice(-12));
      const id = randomUUID();
      const resumed = await api(ctx, route + '/messages', { method: 'POST', body: {
        text: 'Call wheelchair_session_history exactly once. Do not print the contents. Then reply only ' + id + '. No other actions.',
        client_id: id,
      } });
      assert.equal(resumed.status, 202);
      await until(async () => (await chat()).items?.some(item => item.type === 'assistant' && item.text?.trim() === id));
      assert.deepEqual(history, [200, 200]);
      console.log('Verified restored tools after exclusive manual control');
    }
    console.log('Verified authenticated history, in-command steering, retry and visible answer on Codex', lead.native_runtime.versionString);
  } finally {
    try {
      for (const owner of service.nativeOwners.owners.values()) await until(() => service.nativeOwners.stop(owner.launch), 10000);
    } finally { await ctx.close(); }
  }
}

smoke().catch(error => { console.error(error.message); process.exitCode = 1; });
