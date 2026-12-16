'use strict';

// Opt-in only. One role turn, one shell command turn and one steering input.
// --roundtrip adds two live turns and deterministic local peers.
// --question adds two turns, a machine reconnect and archive.
// --delay-steer holds dispatch for a second and measures save and acceptance.
// --documents adds a single scoped IDEA.md commit and includes --question.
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
  const roundtrip = process.argv.includes('--roundtrip');
  const documents = process.argv.includes('--documents');
  if (documents) connector.firstMessage = () => '[wc:role] Role: lead\nSynthetic runtime test. Reply READY without tools. On subsequent turns follow the supplied test literally. Never delegate. The only authorized edit is an explicitly requested wheelchair_document call.';
  const question = documents || roundtrip || process.argv.includes('--question');
  const fs = require('node:fs/promises');
  const receipt = randomUUID();
  let checkpoint;
  const handoff = process.argv.includes('--handoff');
  const continuity = randomUUID();
  const shortRole = connector.firstMessage;
  let handoffSent = false;
  if (handoff) connector.firstMessage = () => {
    if (handoffSent) return shortRole();
    handoffSent = true;
    return '[wc:role] Role: lead\nThe project code is ' + continuity +
    '. This is a synthetic handoff. Read the first and last lines and skip the padding.\n' +
    'padding\n'.repeat(25000) +
    'After calling wheelchair_ack_context, respond only with the project code from the first part. No other actions. Follow the next user message literally.';
  };
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    instance.options.nativePilotProject = project;
    instance.options.nativeReadOnlyTools = !question;
    if (documents) Object.assign(instance.options, { nativeRequired: true, nativePilotChildren: true,
      nativePilotDocuments: 'example' });
    const env = instance.launchEnv.bind(instance);
    instance.launchEnv = (...args) => [...env(...args), ['CODEX_HOME', home]];
    if (roundtrip) {
      instance.options.nativePilotChildren = true;
      const bin = path.join(root, 'scripted');
      checkpoint = path.join(root, 'observed');
      await fs.mkdir(bin);
      await fs.writeFile(path.join(bin, 'codex'), '#!' + process.execPath + '\n' +
        await fs.readFile(require.resolve('./native-scripted-peer'), 'utf8'), { mode: 0o700 });
      const realEnv = instance.launchEnv;
      let original;
      instance.launchEnv = (session, ...args) => {
        original ||= session.name;
        if (session.name === original) return realEnv(session, ...args);
        return [...env(session, ...args), ['PATH', bin], ['ROLE', session.role], ['CHECKPOINT', checkpoint], ['MARKER', receipt]];
      };
      const start = instance.startIn.bind(instance);
      instance.startIn = (input, ...args) => {
        if (input.cli !== 'codex' || !['lead', 'sub-lead', 'worker'].includes(input.role)) throw Error('unexpected fixture launch');
        return start(input, ...args);
      };
    }
  } });
  let service = ctx.instance;
  const shutdown = async machine => {
    machine.server.closeAllConnections();
    await new Promise(resolve => machine.server.close(resolve));
    await Promise.all([...machine.nativeOwners.owners.values()].map(handle => handle.pumping));
  };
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
    const delayed = process.argv.includes('--delay-steer');
    let dispatchAt, releasedAt;
    const command = service.nativeOwners.command.bind(service.nativeOwners);
    if (delayed) service.nativeOwners.command = async (launch, input) => {
      if (input.op === 'steer' && launch.name === lead.name) {
        assert.equal(dispatchAt, undefined, 'duplicate steer');
        dispatchAt = Date.now();
        await delay(1000);
        releasedAt = Date.now();
      }
      return command(launch, input);
    };
    const sentAt = Date.now();
    const response = await send();
    const savedAt = Date.now();
    assert.equal(response.status, 202);
    assert.deepEqual((await send()).body, response.body);
    await until(async () => (await service.nativeOwners.inspect(owner.launch)).work === 'settled');
    if (delayed) service.nativeOwners.command = command;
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
    if (delayed) {
      assert.ok(savedAt < releasedAt, 'save waited for dispatch');
      console.log('Delayed correction (ms)', { save: savedAt - sentAt, dispatch: dispatchAt - sentAt,
        held: releasedAt - dispatchAt, acceptanceAfterRelease: Date.parse(steer.at) - releasedAt });
    }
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
    if (roundtrip) {
      const peer = await thread(ctx, { project: ctx.project, cli: 'codex', message: 'peer' });
      assert.equal(peer.sessions[0].transport, 'native');
      const args = { role: 'sub-lead', title: 'Fixture', brief: 'Synthetic fixture', attempt: 'builder-fixture' };
      const message = { to: peer.sessions[0].name, text: 'Check fixture?', asks: true };
      const sent = await api(ctx, route + '/messages', { method: 'POST', body: {
        text: 'Synthetic loopback test with scripted local fixtures. Call wheelchair_message once with ' + JSON.stringify(message) +
          '. Then call wheelchair_session_start once with ' + JSON.stringify(args) +
          '. End your turn immediately. When the fixture result arrives, respond only with its receipt UUID. Never retry and use no other tools.',
        client_id: randomUUID(),
      } });
      assert.equal(sent.status, 202);
      // The report is an internal [wc:from ...] turn. Its provider reply
      // is private even when the transcript contains the exact receipt.
      const hash = require('node:crypto').createHash('sha256').update(receipt).digest('hex');
      await until(async () => {
        const { events } = recover(owner.directory, owner.launch);
        const answer = events.find(e => e.type === 'message' && e.digest === hash);
        return answer && events.some(e => e.type === 'settled' && e.turn === answer.turn && e.status === 'completed')
          && (await chat()).thread.sessions[0].turn_ended;
      }, 75000);
      assert.ok(!(await chat()).items.some(row => row.type === 'assistant' && row.text?.includes(receipt)));
      const observed = (await fs.readFile(checkpoint, 'utf8')).trim().split('\n').sort();
      assert.deepEqual(observed, ['question', 'report']);
      const children = Object.values(service.sessions).filter(s => s.role !== 'lead');
      assert.equal(children.length, 2);
      assert.ok(children.every(s => s.transport === 'native'));
      assert.equal(children.find(s => s.role === 'worker').started_by, children.find(s => s.role === 'sub-lead').name);
      assert.equal(service.liveTmux()?.has(lead.name), false);
      console.log('Verified scripted worker receipt and cross-thread question from live Codex');
    }
    if (documents) {
      const cwd = service.sessions[lead.name].worktree;
      const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
      const file = 'docs/plans/example/IDEA.md';
      const base = git('rev-parse', 'HEAD');
      const args = { base, file, content: '# Fixture ' + randomUUID(), message: 'Record the fixture idea' };
      const reply = randomUUID();
      assert.equal((await api(ctx, route + '/messages', { method: 'POST', body: { client_id: randomUUID(),
        text: 'Call wheelchair_document exactly once with ' + JSON.stringify(args)
          + '. No other tools. On success reply only ' + reply + '. Otherwise say FAILED.' } })).status, 202);
      await until(async () => {
        const state = await chat();
        return state.thread.sessions[0].turn_ended && state.items?.some(item => item.type === 'assistant' && item.text?.trim() === reply);
      });
      assert.equal(git('rev-parse', 'HEAD^'), base);
      assert.equal(git('diff', '--name-only', base, 'HEAD'), file);
      assert.equal(git('show', 'HEAD:' + file), args.content);
      assert.equal(git('status', '--porcelain'), '');
      console.log('Verified scoped lead document and a single clean commit');
    }
    if (question) {
      const prompt = 'Which direction?';
      const data = { fits: 'Synthetic test', question: prompt, leaning: 'left', why: 'Shorter',
        options: ['left', 'right'].map(id => ({ id, label: id, consequence: 'Go ' + id })) };
      const submitted = await api(ctx, route + '/messages', { method: 'POST', body: {
        text: 'Call wheelchair_question exactly once with ' + JSON.stringify(data) +
          '. No other tools. End this turn immediately after the call. When the card answer arrives, reply only with the UUID it contains. No other actions.',
        client_id: randomUUID(),
      } });
      assert.equal(submitted.status, 202);
      const card = await until(async () => {
        const state = (await chat()).thread;
        return state.sessions[0].turn_ended && state.cards.find(item => item.question === prompt);
      });
      await shutdown(service);
      service = new (require('../../machine/service').MachineService)({
        stateDir: ctx.machineState, host: '127.0.0.1', port: ctx.machine.port,
        hubUrl: ctx.server.url, nativePilotProject: ctx.project,
      });
      await service.listen();
      assert.equal(service.nativeOwners.owners.get(lead.name).directory, owner.directory);
      const reply = randomUUID();
      const answer = await api(ctx, route + '/cards/' + card.id + '/press', {
        method: 'POST', body: { action: 'answered', value: 'Reply only with ' + reply },
      });
      assert.equal(answer.status, 202);
      await until(async () => {
        const state = await chat();
        return state.thread.sessions[0].turn_ended && state.items?.some(item => item.type === 'assistant' && item.text?.trim() === reply);
      });
      assert.ok((await chat()).items.some(item => item.type === 'assistant' && item.text?.trim() === marker),
        'earlier correction missing after machine restart');
      const saved = recover(owner.directory, owner.launch);
      assert.equal(saved.events.filter(row => row.type === 'tool_confirmed').length, (roundtrip ? 3 : 1) + Number(documents));
      const archived = await until(async () => {
        const response = await api(ctx, route + '/archive', { method: 'POST', body: {} });
        assert.equal(response.status, 200);
        return !response.body.pending;
      });
      assert.ok(archived);
      assert.equal((await service.nativeOwners.inspect(owner.launch)).process, 'stopped');
      console.log('Verified one native question, machine restart, exact answer in chat and archive');
    }
    console.log('Verified authenticated history, in-command steering, retry and visible answer on Codex', lead.native_runtime.versionString);
  } finally {
    try {
      for (const owner of service.nativeOwners.owners.values()) await until(() => service.nativeOwners.stop(owner.launch), 10000);
    } finally {
      if (service !== ctx.instance && service.server?.listening) await shutdown(service);
      await ctx.close();
    }
  }
}

smoke().catch(error => { console.error(error.message); process.exitCode = 1; });
