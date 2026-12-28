'use strict';
require('./helpers/isolate-models');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { thread, api, event } = require('./helpers/app');
const { setupRealMachine } = require('./helpers/real-machine');

async function until(read, description) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await delay(10);
  }
  assert.fail(description);
}

for (const required of [false, true]) test('scratch thread with ' + (required ? 'required' : 'optional') + ' native lead starts native children', { timeout: 90000 }, async t => {
  const children = true;
  const connector = require('../../connectors').machine('codex');
  t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const priorHome = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  t.after(() => { if (priorHome !== undefined) process.env.CODEX_HOME = priorHome; });
  const ctx = await setupRealMachine({ machineOptions: ({ project }) => ({ nativePilotProject: project, nativeRequired: required, ...(children ? { nativePilotChildren: true, nativePilotDocuments: '@thread' } : {}) }), beforeViewerStart: async ({ root }) => {
    const script = `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv.includes('resume')) {
  process.stdin.setRawMode(true);
  process.stdout.write('manual-session');
  process.stdin.once('data', () => process.exit(0));
} else {
if (process.argv[2] !== 'app-server') process.exit(1);
const send = value => console.log(JSON.stringify(value));
let n = 0;
let threadId = require('node:crypto').randomUUID();
const sessions = ${JSON.stringify(path.join(root, 'home', '.codex', 'sessions'))};
const fs = require('node:fs');
fs.mkdirSync(sessions, { recursive: true });
function record(type, payload) {
  fs.appendFileSync(sessions + '/rollout-' + threadId + '.jsonl', JSON.stringify({ timestamp: new Date().toISOString(), type, payload }) + '\\n');
}
record('session_meta', { id: threadId });
const log = ${JSON.stringify(path.join(root, 'native-calls'))};
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const { id, method, params, result } = JSON.parse(line);
  if (!method && id?.endsWith?.('-document')) {
    const role = id.split('-')[0];
    const saved = result.success && JSON.parse(result.contentItems[0].text);
    fs.writeFileSync(log + '-' + id, JSON.stringify(saved));
    if (!saved.ok) return;
    const screen = { artifact: 'mockup-start', title: 'Start', width: 400, height: 600 };
    return send({ id: role + '-result', method: 'item/tool/call', params: {
      threadId, turnId: 'turn-' + n, callId: role + '-result',
      tool: role === 'designer' ? 'wheelchair_mockups' : 'wheelchair_result',
      arguments: { summary: role + ' checked fixture', ...(role === 'designer'
        ? { manifest: [screen] } : { task: role, outcome: 'done' }) },
    } });
  }
  if (!method && id === 'commit') {
    if (!result.success || !JSON.parse(result.contentItems[0].text).ok) {
      fs.writeFileSync(log + '-commit-error', result.contentItems[0].text);
      return;
    }
    send({ id: 'worker-result', method: 'item/tool/call', params: {
      threadId, turnId: 'turn-' + n, callId: 'worker-result', tool: 'wheelchair_result',
      arguments: { task: 'fixture', outcome: 'done', summary: 'Worker checked fixture' },
    } });
    return;
  }
  if (!method && id === 'leads') {
    const recipient = JSON.parse(fs.readFileSync(log + '-question', 'utf8')).to;
    const target = JSON.parse(result.contentItems[0].text).leads.find(row => row.lead === recipient);
    if (!target || target.linked || target.idea || target.branch) throw Error('invalid unlinked lead');
    return send({ id: 'reach', method: 'item/tool/call', params: {
      threadId, turnId: 'turn-' + n, callId: 'ask-reach', tool: 'wheelchair_reach',
      arguments: { thread: target.thread, why: 'Coordinate fixture review' },
    } });
  }
  if (!method && ['reach', 'publish', 'build', 'peer', 'ask-user', 'mapper', 'designer', 'reviewer', 'researcher', 'verifier', 'mapper-result', 'designer-result', 'worker-result', 'builder-result', 'worker-start'].includes(id)) {
    fs.writeFileSync(log + '-' + id, result?.success ? result.contentItems[0].text : 'error');
    send({ method: 'turn/completed', params: { threadId, turn: { id: 'turn-' + n, status: 'completed' } } });
    return;
  }
  if (!method && id === 'history') {
    fs.writeFileSync(log + '-history', result?.success ? String(!!JSON.parse(result.contentItems[0].text)) : 'error');
  }
  if (!method && id === 'approval') {
    fs.appendFileSync(log + '-decision', result.decision);
    send({ method: 'serverRequest/resolved', params: { threadId, requestId: id } });
  }
  const reply = result => send({ id, result });
  // The machine can launch a separate usage probe during this thread.
  // Answer it so the fixture does not retain an app-server until timeout.
  if (method === 'account/rateLimits/read') return reply({ rateLimits: { limitId: 'codex',
    primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 300 } } });
  if (method === 'initialize') reply({});
  if (method === 'configRequirements/read') reply({ requirements: null });
  if (method === 'config/read') reply({ config: { features: { hooks: false } } });
  if (method === 'hooks/list') reply({ data: [] });
  if (method === 'turn/interrupt') {
    reply({});
    require('node:fs').appendFileSync(log, JSON.stringify([method, params.turnId]) + '\\n');
    const timer = setInterval(() => {
      if (!fs.existsSync(log + '-release')) return;
      clearInterval(timer);
      send({ method: 'turn/completed', params: { threadId, turn: { id: params.turnId, status: 'interrupted' } } });
    }, 10);
  }
  if (method === 'thread/resume') {
    n = 40;
    threadId = params.threadId;
    reply({ thread: { id: threadId }, model: params.model });
  }
  if (method === 'thread/start') {
    if (!params.dynamicTools.some(tool => tool.name === 'wheelchair_ack_context')) process.exit(2);
    if (params.sandbox === 'danger-full-access') {
      if (params.approvalPolicy !== 'never') process.exit(3);
      return reply({ thread: { id: threadId }, model: params.model, cwd: process.cwd(), approvalPolicy: 'never',
        sandbox: { type: 'dangerFullAccess' } });
    }
    if (params.sandbox === 'workspace-write') {
      if (process.env.WHEELCHAIR_SESSION_TOKEN || !params.dynamicTools.some(t => t.name === 'wheelchair_git_commit')) process.exit(3);
      return reply({ thread: { id: threadId }, model: params.model, cwd: process.cwd(), approvalPolicy: 'never',
        sandbox: { type: 'workspaceWrite', networkAccess: false, writableRoots: [], excludeTmpdirEnvVar: true, excludeSlashTmp: true } });
    }
    reply({ thread: { id: threadId }, model: params.model });
  }
  if (method === 'turn/start' || method === 'turn/steer') {
    const text = params.input[0].text;
    require('node:fs').appendFileSync(log, JSON.stringify([method, text.split('\\n')[0], params.expectedTurnId]) + '\\n');
    const turn = { id: 'turn-' + (method === 'turn/start' ? ++n : n) };
    const notify = method => send({ method, params: { threadId, turn } });
    if (method === 'turn/start') {
      notify('turn/started');
      reply({ turn });
      if (text.startsWith('publish-fixture ')) return send({ id: 'publish', method: 'item/tool/call', params: {
        threadId, turnId: turn.id, callId: 'publish', tool: 'wheelchair_publish_mockups',
        arguments: { result_id: text.split(/\\s+/)[1], caption: 'Here is the first screen.' },
      } });
      if (n === 2) {
        if (text.startsWith('first')) send({ id: 'approval', method: 'item/commandExecution/requestApproval',
          params: { threadId, turnId: turn.id, cwd: process.cwd(), command: 'echo approval-check' } });
        record('turn_context', { turn_id: turn.id });
        record('response_item', { type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
        record('response_item', { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'pilot response' }] });
        send({ id: 'history', method: 'item/tool/call', params: {
          threadId, turnId: turn.id, callId: 'read', tool: 'wheelchair_session_history', arguments: {},
        } });
      }
      const report = (id, task, outcome, summary) => send({ id, method: 'item/tool/call', params: {
        threadId, turnId: turn.id, callId: id, tool: 'wheelchair_result', arguments: { task, outcome, summary },
      } });
      for (const role of ['mapper', 'designer', 'reviewer', 'researcher', 'verifier']) {
        if (text.startsWith('start-' + role)) return send({ id: role, method: 'item/tool/call', params: {
          threadId, turnId: turn.id, callId: role + '-attempt', tool: 'wheelchair_session_start',
          arguments: { role, attempt: role + '-fixture', title: 'Fixture', brief: 'Synthetic fixture' },
        } });
        if (text.includes('[wc:role] Role: ' + role)) {
          const gate = setInterval(() => {
            if (!fs.existsSync(log + '-' + role + '-trigger')) return;
            clearInterval(gate);
            if (['reviewer', 'researcher', 'verifier'].includes(role)) {
              const message = (turnId, phase, text) => send({ method: 'item/completed', params: {
                threadId, turnId, item: { id: phase, type: 'agentMessage', phase, text },
              } });
              message(turn.id, 'commentary', 'not the report');
              message(turn.id, 'final_answer', role + ' checked fixture');
              message('older-turn', 'final_answer', 'stale report');
              turn.status = 'completed';
              return notify('turn/completed');
            }
            if (process.env.WHEELCHAIR_SESSION_TOKEN) process.exit(7);
            const id = role + '-document';
            const base = require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
            send({ id, method: 'item/tool/call', params: { threadId, turnId: turn.id, callId: id,
              tool: 'wheelchair_document', arguments: { base, message: 'Save ' + role,
                file: 'docs/plans/test/' + (role === 'mapper' ? 'MAP.md' : 'artifacts/mockup-start.html'),
                content: role === 'mapper' ? '# Map' : '<html><body>Start</body></html>' } } });
          }, 10);
          return;
        }
        if (text.includes(role + ' checked fixture')) {
          turn.status = 'completed';
          return notify('turn/completed');
        }
      }
      if (text.includes('[wc:role] Role: sub-lead')) {
        // Exercise a child launch before the parent start HTTP reply.
        send({ id: 'worker-start', method: 'item/tool/call', params: {
          threadId, turnId: turn.id, callId: 'worker-attempt', tool: 'wheelchair_worker_start',
          arguments: { task: 'fixture', provider: 'gpt', attempt: 'worker-fixture', title: 'Fixture', brief: 'Synthetic fixture' },
        } });
        return;
      }
      if (text.includes('[wc:role] Role: worker')) {
        const gate = setInterval(() => {
          if (!fs.existsSync(log + '-worker-trigger')) return;
          clearInterval(gate);
          fs.writeFileSync('fixture.txt', 'isolated edit');
          fs.writeFileSync('unrelated.txt', 'stay untracked');
          send({ id: 'commit', method: 'item/tool/call', params: {
            threadId, turnId: turn.id, callId: 'commit', tool: 'wheelchair_git_commit',
            arguments: { paths: ['fixture.txt'], message: 'Worker fixture' },
          } });
        }, 10);
        return;
      }
      if (text.includes('Worker checked fixture')) return report('builder-result', 'build', 'blocked', 'Builder received fixture report');
      if (text.startsWith('ask-user-fixture')) {
        return send({ id: 'ask-user', method: 'item/tool/call', params: {
          threadId, turnId: turn.id, callId: 'ask-user', tool: 'wheelchair_question',
          arguments: { fits: 'Fixture', question: 'Which direction?', leaning: 'left', why: 'Fixture route',
            options: ['left', 'right'].map(id => ({ id, label: id, consequence: 'Go ' + id })) },
        } });
      }
      if (text.startsWith('build-fixture')) {
        send({ id: 'build', method: 'item/tool/call', params: {
          threadId, turnId: turn.id, callId: 'build-attempt', tool: 'wheelchair_session_start',
          arguments: { role: 'sub-lead', attempt: 'sub-lead-fixture', title: 'Fixture', brief: 'Synthetic fixture' },
        } });
      }
      if (text.startsWith('held during takeover')) {
        turn.status = 'completed';
        notify('turn/completed');
      }
      if (text.startsWith('limit fixture')) {
        turn.status = 'failed';
        turn.error = { codexErrorInfo: 'usageLimitExceeded', message: 'do not copy provider text' };
        notify('turn/completed');
      }
      if ((n === 2 && text.startsWith('different thread')) || text.includes('[wc:context restart]') || text.startsWith('after restart')) {
        turn.status = 'completed';
        notify('turn/completed');
      }
      if (n === 1 || text.includes('] picked: allow')) {
        if (require('node:fs').existsSync(log + '-question')) {
          if (n === 1 && ${children}) return send({ id: 'leads', method: 'item/tool/call', params: {
            threadId, turnId: turn.id, callId: 'other-leads', tool: 'wheelchair_leads', arguments: { all_projects: true },
          } });
          return send({ id: 'peer', method: 'item/tool/call', params: {
            threadId, turnId: turn.id, callId: 'send-peer', tool: 'wheelchair_message',
            arguments: JSON.parse(fs.readFileSync(log + '-question', 'utf8')),
          } });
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
});
}`;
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
      method: 'POST', body: { text, client_id: text.replaceAll(' ', '-'), intent, turn_key },
    });
    assert.equal(response.status, 202, JSON.stringify(response.body));
    return response.body;
  };
  await send('later', 'next');
  const history = path.join(ctx.root, 'native-calls-history');
  await until(() => fs.readFile(history, 'utf8').catch(() => ''), 'agent command');
  assert.equal(await fs.readFile(history, 'utf8'), 'true');
  const review = body => api(ctx, '/threads/' + made.id + '/native-review', body ? { method: 'POST', body } : {});
  await until(() => fs.readFile(path.join(ctx.root, 'native-calls-decision'), 'utf8').catch(() => ''), 'auto-declined approval');
  assert.equal(await fs.readFile(path.join(ctx.root, 'native-calls-decision'), 'utf8'), 'decline');
  assert.equal((await review()).body.review, null);
  assert.equal((await review({ key: 'wrong', decision: 'allow' })).status, 409);
  if (children) {
    const session = current.sessions[lead.name];
    const read = file => current.git(session, { operation: 'read-document', file });
    const file = 'docs/plans/test/IDEA.md';
    const { base, content } = await read(file);
    assert.equal(content, null);
    const commit = changes => current.git(session, { operation: 'commit-document', file, base,
      content: '# Idea', message: 'Own this plan', ...changes });
    await assert.rejects(commit({ file: 'docs/plans/test/PLAN.md' }), /outside assignment/);
    await assert.rejects(commit({ base: '0'.repeat(40) }), /base changed/);
    await fs.mkdir(path.join(session.worktree, 'docs/plans/existing'), { recursive: true });
    await assert.rejects(read('docs/plans/existing/IDEA.md'), /already exists/);
    assert.equal((await read('docs/plans/other/IDEA.md')).content, null);
    const outcomes = await Promise.allSettled([commit({}), commit({ file: 'docs/plans/other/IDEA.md' })]);
    assert.equal(outcomes[0].status, 'fulfilled', outcomes[0].reason?.message);
    assert.equal(outcomes[1].status, 'rejected');
    await assert.rejects(read('docs/plans/other/IDEA.md'), /outside assignment/);
  }
  await shutdown(current);
  const otherProject = path.join(ctx.root, 'second project', 'checkout');
  if (children) require('node:child_process').execFileSync('git', ['clone', '--quiet', path.join(ctx.root, 'origin.git'), otherProject]);
  const replacementMachine = new (require('../../machine/service').MachineService)({
    stateDir: ctx.machineState, host: '127.0.0.1', port: ctx.machine.port,
    hubUrl: ctx.server.url, nativePilotProject: children ? [otherProject, ctx.project] : ctx.project, nativePilotChildren: true, nativePilotDocuments: '@thread', nativePilotWorkerWrites: true, pasteLandTimeoutMs: 500, pasteStableMs: 0, pastePollMs: 10,
  });
  await replacementMachine.listen();
  current = replacementMachine;
  assert.equal(replacementMachine.sessions[lead.name].transport, 'native');
  assert.equal(replacementMachine.sessions[lead.name].native_runtime.required === true, required);
  assert.equal(replacementMachine.options.nativeRequired, undefined);
  await until(async () => {
    const { items } = (await api(ctx, '/threads/' + made.id + '/chat')).body;
    return items?.some(item => item.text === 'pilot response');
  }, 'transcript after restart');
  assert.equal((await review()).body.review, null);
  assert.equal((await review()).body.work, 'active');
  const directory = current.nativeOwners.owners.get(lead.name).directory;
  assert.doesNotMatch(await fs.readFile(path.join(directory, 'events.jsonl'), 'utf8'), /approval-check/);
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
  // CLI commands go through the real machine proxy with each actor's token.
  // Only the terminal processes are simulated for the two legacy roles.
  if (children) {
    const session = current.sessions[lead.name];
    const docs = require('../../machine/lib/native/documents');
    assert.equal(await docs.launchPlan(current, session), 'test');
    assert.equal(await docs.launchPlan(current, { ...session, thread_id: 'bbbbbbbbbbbb' }), '@thread');
    await assert.rejects(docs.launchPlan(current, { ...session, branch: 'wrong' }), /assignment changed/);
  }
  const panes = new Set();
  const codexPanes = new Set();
  let peerInput;
  const originalStart = current.startIn.bind(current);
  current.startIn = async (input, name, ...args) => {
    if (input.started_by && input.thread_id === made.id)
      assert.equal(input.required_native_protocol, children ? 1 : undefined);
    if (input.role === 'lead') peerInput = structuredClone(input);
    if (!children && ['worker', 'sub-lead'].includes(input.role)) panes.add(name);
    if (panes.has(name) && input.cli === 'codex') codexPanes.add(name);
    return originalStart(input, name, ...args);
  };
  current.liveTmux = () => new Set(panes);
  const pasted = [];
  const buffers = new Map();
  const tmux = current.tmux.bind(current);
  current.tmux = (args, options) => {
    const result = tmux(args, options);
    const target = args[args.indexOf('-t') + 1]?.replace(/^=/, '').split(':')[0];
    if (args[0] === 'capture-pane' && codexPanes.has(target)) {
      result.stdout = result.stdout.replace(/bypass permissions on|auto mode on/, 'permissions: read-only').replace('❯', '›')
        .replace(/› *\n$/, '› Ask Codex to do anything\n');
    }
    if (result.ok && args[0] === 'load-buffer') buffers.set(args[args.indexOf('-b') + 1], options.input);
    if (result.ok && args[0] === 'paste-buffer') {
      pasted.push({ name: args[args.indexOf('-t') + 1].replace(/^=/, '').split(':')[0], text: buffers.get(args[args.indexOf('-b') + 1]) });
    }
    return result;
  };
  const run = require('node:util').promisify(require('node:child_process').execFile);
  const command = async (name, file, args) => {
    const session = current.sessions[name];
    const env = { ...process.env, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_MACHINE_ORIGIN: 'http://127.0.0.1:' + ctx.machine.port,
      WHEELCHAIR_SESSION_TOKEN: session.token };
    const { stdout } = await run(process.execPath, [path.resolve(__dirname, '../app', file), ...args], { env, cwd: session.worktree, timeout: 25000 });
    return JSON.parse(stdout.trim().split('\n').pop());
  };
  const brief = path.join(ctx.root, 'brief');
  await fs.writeFile(brief, 'Synthetic fixture');
  const start = async (name, role) => {
    if (children) {
      const response = await until(() => fs.readFile(path.join(ctx.root, 'native-calls-worker-start'), 'utf8').catch(() => ''), 'worker launch');
      assert.notEqual(response, 'error');
      return JSON.parse(response).session.name;
    }
    const result = await command(name, 'wc.js', ['session', 'start', '--role', role,
      '--brief-file', brief, '--attempt', role + '-fixture', '--title', 'Fixture', ...(role === 'worker' ? ['--task', 'fixture'] : [])]);
    assert.ok(result.session?.name, JSON.stringify(result));
    return result.session.name;
  };
  const card = async (name, kind, data) => {
    const file = path.join(ctx.root, 'fixture-card');
    await fs.writeFile(file, JSON.stringify(data));
    return command(name, 'card.js', [kind, file]);
  };
  await send('build-fixture');
  const built = await until(() => fs.readFile(path.join(ctx.root, 'native-calls-build'), 'utf8').catch(() => ''), 'native start');
  assert.notEqual(built, 'error');
  const builder = JSON.parse(built).session.name;
  assert.equal(current.sessions[builder].started_by, lead.name);
  await until(async () => (await chat()).sessions[0].turn_ended, 'builder launch settled');
  await until(() => current.sessions[builder]?.status === 'ready', 'builder ready');
  const worker = await start(builder, 'worker');
  assert.equal(current.sessions[worker].started_by, builder);
  for (const name of [worker, builder]) assert.equal(current.sessions[name].native_runtime?.required === true, required);
  assert.equal(current.nativeOwners.reserved(worker), children);
  assert.equal(current.nativeOwners.reserved(builder), children);
  const builderSession = current.sessions[builder];
  if (!children) await event(ctx, made.id, builder, 'turn-ended', { turn_end_seq: 1,
    delivery_id: require('node:crypto').randomUUID(), session_instance: builderSession.session_instance, pane_generation: builderSession.pane_generation });
  if (children) await fs.writeFile(path.join(ctx.root, 'native-calls-worker-trigger'), 'run');
  else await card(worker, 'result', { task: 'fixture', outcome: 'done', summary: 'Worker checked fixture' });
  if (children) {
    await until(async () => {
      const error = await fs.readFile(path.join(ctx.root, 'native-calls-commit-error'), 'utf8').catch(() => '');
      assert.equal(error, '');
      return (await calls()).some(row => row[1].includes('Worker checked fixture'));
    }, 'native worker report');
    const cwd = current.sessions[worker].worktree;
    assert.notEqual(cwd, ctx.project);
    assert.equal((await run('git', ['show', 'HEAD:fixture.txt'], { cwd })).stdout, 'isolated edit');
    assert.equal((await run('git', ['status', '--porcelain', '--', 'unrelated.txt'], { cwd })).stdout.trim(), '?? unrelated.txt');
    await assert.rejects(fs.stat(path.join(ctx.project, 'fixture.txt')), { code: 'ENOENT' });
  }
  else await until(() => pasted.find(row => row.name === builder && row.text?.includes('Worker checked fixture')), 'worker report in builder pane');
  if (!children) await card(builder, 'result', { task: 'build', outcome: 'blocked', summary: 'Builder received fixture report' });
  await until(async () => (await calls()).some(call => call[1].includes('Builder received fixture report')), 'builder report');
  assert.equal(pasted.filter(row => row.name === builder && row.text?.includes('Worker checked fixture')).length, children ? 0 : 1);
  assert.ok(!pasted.some(row => row.name === lead.name));
  const resultKey = await until(async () => (await chat()).sessions[0].native_turn?.key, 'result visible');
  assert.equal((await stop(resultKey)).status, 202);
  await until(async () => (await chat()).sessions[0].turn_ended, 'settled after result');
  if (children) assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT',
    body: { provider_orders: { mapper: ['gpt'], designer: ['gpt'], reviewer: ['gpt'], researcher: ['gpt'], verifier: ['gpt'] } } })).status, 200);
  if (children) for (const role of ['mapper', 'designer', 'reviewer', 'researcher', 'verifier']) {
    await send('start-' + role);
    const response = await until(() => fs.readFile(path.join(ctx.root, 'native-calls-' + role), 'utf8').catch(() => ''), role + ' launch');
    assert.notEqual(response, 'error');
    const child = JSON.parse(response).session.name;
    assert.equal(current.sessions[child].started_by, lead.name);
    assert.equal(current.sessions[child].cli, 'codex');
    assert.equal(current.nativeOwners.reserved(child), true);
    await until(async () => (await chat()).sessions[0].turn_ended, role + ' launch settled');
    await fs.writeFile(path.join(ctx.root, 'native-calls-' + role + '-trigger'), 'run');
    const delivered = async () => (await calls()).filter(row => row[1].includes(role + ' checked fixture'));
    if (['designer', 'mapper'].includes(role)) {
      const saved = JSON.parse(await until(() => fs.readFile(path.join(ctx.root, 'native-calls-' + role + '-document'), 'utf8').catch(() => ''), role + ' document'));
      assert.ok(saved.ok);
      const cwd = current.sessions[child].worktree;
      assert.equal((await run('git', ['show', saved.commit + ':' + saved.file], { cwd })).stdout,
        role === 'mapper' ? '# Map' : '<html><body>Start</body></html>');
      const read = file => current.git(current.sessions[child], { operation: 'read-document', file });
      assert.equal((await read(saved.file)).base, saved.commit);
      assert.equal((await read('docs/plans/test/MAP.md')).content, '# Map');
      assert.deepEqual(await read('docs/plans/test/IDEA.md'), { file: 'docs/plans/test/IDEA.md', base: saved.commit, content: '# Idea' });
      await assert.rejects(read('docs/plans/other/IDEA.md'), /outside assignment/);
      await assert.rejects(read('.git/config'), /outside assignment/);
      const commit = changes => current.git(current.sessions[child], { operation: 'commit-document',
        file: saved.file, content: 'replacement', message: 'change', base: saved.commit, ...changes });
      await assert.rejects(commit({ file: '../escape' }), /outside assignment/);
      await assert.rejects(commit({ file: saved.file.replace('test', 'other') }), /outside assignment/);
      await assert.rejects(commit({ base: '0'.repeat(40) }), /base changed/);
      if (role === 'designer') await assert.rejects(commit({}), /cannot be replaced/);
    }
    await until(async () => (await delivered()).length, role + ' report');
    await until(async () => (await chat()).sessions[0].turn_ended, role + ' report settled');
    assert.equal((await delivered()).length, 1);
    if (role === 'designer') {
      const id = (await delivered())[0][1].match(/result-card ([^\]]+)/)[1];
      await api(ctx, '/threads');
      await send('publish-fixture ' + id);
      const reply = await until(() => fs.readFile(path.join(ctx.root, 'native-calls-publish'), 'utf8').catch(() => ''), 'publication');
      assert.notEqual(reply, 'error');
      assert.equal(JSON.parse(reply).members.length, 1);
      await until(async () => (await chat()).sessions[0].turn_ended, 'published');
    }
    assert.ok(!(await calls()).some(row => /stale report|not the report/.test(row[1])));
    assert.ok(!pasted.some(row => row.name === child));
  }
  await send('ask-user-fixture');
  const question = JSON.parse(await until(() => fs.readFile(path.join(ctx.root, 'native-calls-ask-user'), 'utf8').catch(() => ''), 'native question'));
  assert.ok(question.id);
  await until(async () => (await chat()).sessions[0].turn_ended, 'question settled');
  const answer = await api(ctx, '/threads/' + made.id + '/cards/' + question.id + '/press', {
    method: 'POST', body: { action: 'answered', value: 'Go north' },
  });
  assert.equal(answer.status, 202, JSON.stringify(answer.body));
  await until(async () => (await calls()).some(call => call[1].includes('Go north')), 'card answer');
  const answerKey = await until(async () => (await chat()).sessions[0].native_turn?.key, 'answer visible');
  assert.equal((await stop(answerKey)).status, 202);
  await until(async () => (await chat()).sessions[0].turn_ended, 'settled after card');
  await send('limit fixture');
  const hold = await until(async () => (await chat()).sessions[0].native_limit, 'usage hold');
  await send('after limit');
  const resume = key => api(ctx, '/threads/' + made.id + '/resume-native-queue', { method: 'POST', body: { key } });
  assert.equal((await resume('stale')).status, 409);
  assert.ok((await chat()).sessions[0].queue.some(entry => entry.text === 'after limit'));
  assert.ok(!(await calls()).some(call => call[1] === 'after limit'));
  assert.equal((await resume(hold.key)).status, 202);
  assert.equal((await resume(hold.key)).status, 409);
  const resumed = await until(async () => (await chat()).sessions[0].native_turn?.key, 'resumed queue');
  for (const text of ['limit fixture', 'after limit']) assert.equal((await calls()).filter(call => call[1] === text).length, 1);
  assert.equal((await stop(resumed)).status, 202);
  await until(async () => (await chat()).sessions[0].turn_ended, 'settled after resume');
  if (children && process.platform === 'linux') {
    const handle = current.nativeOwners.owners.get(lead.name);
    const text = 'held during takeover';
    await require('../../test-support/smoke/native-takeover')(handle, 'manual-session', async () => {
      assert.equal((await review()).body.work, 'manual');
      await send(text);
      await delay(400);
      assert.ok((await chat()).sessions[0].queue.some(entry => entry.text === text));
      assert.ok(!(await calls()).some(row => row[1] === text));
    });
    await until(async () => (await calls()).some(row => row[1] === text), 'queued manual input resumed');
    await until(async () => (await chat()).sessions[0].turn_ended, 'manual queue settled');
    assert.equal((await calls()).filter(row => row[1] === text).length, 1);
  }
  await fs.writeFile(path.join(ctx.root, 'native-calls-question'), JSON.stringify({ to: lead.name, text: 'Can you check?', asks: true }));
  // The limit above holds this account for every new agent. Let it end before the second thread starts.
  const usageFile = path.join(ctx.state, 'usage.json');
  const saved = JSON.parse(await fs.readFile(usageFile, 'utf8'));
  const [heldAccount] = Object.keys(saved.recovery_limits);
  assert.ok(Date.parse(saved.recovery_limits[heldAccount].limited_until) > Date.now(), 'the limit is recorded for placement');
  saved.recovery_limits[heldAccount].limited_until = new Date(Date.now() - 1000).toISOString();
  await fs.writeFile(usageFile, JSON.stringify(saved));
  const peerProject = children ? otherProject : ctx.project;
  const peer = await thread(ctx, { project: peerProject, cli: 'codex', message: 'different thread' });
  assert.ok(peer.id, JSON.stringify(peer));
  assert.equal(current.sessions[peer.sessions[0].name].native_project, peerProject);
  assert.equal(current.sessions[lead.name].native_project, ctx.project);
  if (children) {
    const reach = await until(async () => {
      const { thread } = (await api(ctx, '/threads/' + peer.id + '/chat')).body;
      return thread.cards.find(card => card.kind === 'reach' && card.thread === made.id);
    }, 'cross-project consent request');
    assert.equal((await calls()).some(row => row[1].includes('Can you check?')), false);
    const pressed = await api(ctx, '/threads/' + peer.id + '/cards/' + reach.id + '/press',
      { method: 'POST', body: { action: 'picked', value: 'allow' } });
    assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  }
  const accepted = await until(() => fs.readFile(path.join(ctx.root, 'native-calls-peer'), 'utf8').catch(() => ''), 'message card receipt');
  assert.ok(JSON.parse(accepted).id);
  const peerMessage = await until(async () => (await calls()).find(call => call[1].includes('Can you check?')), 'cross-thread delivery');
  assert.equal(peerMessage[0], 'turn/start');
  assert.ok(peerMessage[1].includes(peer.sessions[0].name));
  assert.match(peerMessage[1], /\[question /);
  await until(async () => {
    const session = (await api(ctx, '/threads/' + peer.id + '/chat')).body.thread.sessions[0];
    return session.turn_ended && !session.queue?.length && !session.native_turn;
  }, 'peer settled');
  const archive = () => api(ctx, '/threads/' + peer.id + '/archive', { method: 'POST', body: {} });
  const owner = replacementMachine.nativeOwners.owners.get(peer.sessions[0].name);
  if (children) {
    const predecessor = current.sessions[peer.sessions[0].name];
    await fs.rm(path.join(ctx.root, 'native-calls-question'), { force: true });
    const attempt = 'successor';
    const successor = predecessor.name + '-replacement';
    const transition = (name, action) => current.succession(name, { action, attempt_id: attempt, thread_id: peer.id });
    assert.equal((await transition(predecessor.name, 'fence')).state, 'fenced');
    const count = (await calls()).length;
    const candidate = await current.start({ ...peerInput, name: successor, restart_attempt: attempt, idle_start: true,
      worktree: predecessor.worktree, branch: predecessor.branch, token: 'e'.repeat(64) });
    assert.equal(candidate.transport, 'native');
    assert.equal(candidate.status, 'ready');
    assert.equal((await calls()).length, count);
    const owners = current.nativeOwners;
    const next = owners.owners.get(successor);
    const native = require('../../machine/lib/native/lead');
    const scope = await native.status(owners, next);
    assert.ok(scope.idle_boundary);
    await assert.rejects(owners.command(next.launch, { op: 'submit', id: 'early', text: 'early' }), /not activated/);
    await transition(successor, 'abort');
    await until(async () => (await current.restartSession(successor, { action: 'retire', thread_id: peer.id, restart_attempt: attempt })).state === 'retired', 'successor retired');
    assert.equal((await transition(predecessor.name, 'status')).state, 'aborted');
    current.assertSuccessionInput(predecessor);
    const response = await api(ctx, '/threads/' + peer.id + '/restart', { method: 'POST',
      body: { expected_lead: predecessor.name, attempt_id: 'restart-native-peer' } });
    assert.ok([200, 202].includes(response.status), JSON.stringify(response.body).slice(0, 350));
    await until(async () => (await calls()).some(row => row[1].includes('[wc:context restart]')), 'restart context delivered');
    const settled = async () => {
      const state = (await api(ctx, '/threads/' + peer.id + '/chat')).body.thread;
      return state.sessions.some(row => row.name !== predecessor.name && row.transport === 'native' && row.turn_ended && row.live && !row.queue?.length && !row.native_turn);
    };
    await until(settled, 'native lead restarted');
    const later = await api(ctx, '/threads/' + peer.id + '/messages', { method: 'POST',
      body: { text: 'after restart', client_id: 'after-restart' } });
    assert.equal(later.status, 202);
    await until(async () => (await calls()).some(row => row[1] === 'after restart'), 'new lead received a message');
    await until(settled, 'new lead settled');
    assert.equal((await calls()).filter(row => row[1] === 'after restart').length, 1);

  }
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

test('native resumption carries the saved legacy plan rather than an agent-supplied slug', () => {
  const { buildStartBody } = require('../app/sessions');
  const worktree = '/project/checkouts/example', branch = 'wc/example';
  const old = { role: 'lead', live: false, worktree, branch };
  const thread = { id: 'example', project: '/project', slug: 'schedule', worktree, branch, sessions: [old] };
  const body = () => buildStartBody(thread, { role: 'sub-lead' }, { provider: 'claude', cli: 'claude' },
    {}, { worktree, branch, resume_plan: 'untrusted' });
  assert.equal(body().resume_plan, 'schedule');
  old.transport = 'native';
  assert.equal(body().resume_plan, undefined);
  delete old.transport;
  old.branch = 'wc/other';
  assert.equal(body().resume_plan, undefined);
});

test('plan resumption includes groups and a handover from the live terminal lead only', () => {
  const { buildStartBody } = require('../app/sessions');
  const old = { name: 'old', role: 'lead', live: true, transport: 'terminal', worktree: '/checkout', branch: 'wc/t' };
  const candidate = { name: 'new', role: 'lead', restart_attempt: 'attempt' };
  const thread = { id: 't', project: '/project', slug: 'plan', worktree: old.worktree, branch: old.branch, sessions: [old, candidate],
    _succession: { candidate: 'new', predecessor: 'old' } };
  const body = session => buildStartBody(thread, session, { provider: 'claude', cli: 'claude' }, {}, {});
  assert.equal(body(candidate).resume_plan, 'plan');
  assert.equal(body({ name: 'other', role: 'mapper' }).resume_plan, undefined);
  thread._succession.predecessor = 'someone-else';
  assert.equal(body(candidate).resume_plan, undefined);
  old.live = false;
  thread.multi_repo = { id: 'group', primary: 'a', repos: [{ alias: 'a', path: '/project' }] };
  assert.equal(body(candidate).resume_plan, 'plan');
});

function nativeCompletion(thread, target, { turn = 'turn', seq = 1, at, limited = true } = {}) {
  return require('../../machine/lib/native/lead').completion({
    thread: thread.id, cli: target.cli, account: target.account,
    launch: { name: target.name, instance: target.session_instance, generation: target.pane_generation },
  }, { turn, seq, at, limited, status: limited ? 'failed' : 'completed' });
}

test('native usage failure records the account reset once for the current launch and turn', async (t) => {
  const { makeDir } = require('./helpers/server');
  const { Hub } = require('../app/hub');
  const { adoptNativeLaunch } = require('../app/lead-input');
  const usage = require('../app/usage');
  for (const [role, provider, withReading] of [
    ['lead', 'claude', false], ['lead', 'gpt', true], ['worker', 'gpt', false],
    ['reviewer', 'claude', true], ['verifier', 'gpt', false],
  ]) {
    await t.test(role + '/' + provider, async () => {
      const now = Date.parse('2025-05-20T12:00:00Z');
      const hub = new Hub({ stateDir: await makeDir('native-limit-'), now: () => now });
      t.after(() => hub.close());
      await hub.state.init();
      const at = new Date(now - 7200000).toISOString();
      const reset = new Date(now + 7200000).toISOString();
      const agent = { name: 'agent', role, provider, cli: provider === 'gpt' ? 'codex' : provider, account: `default-${provider}`,
        transport: 'native', live: true, ready: true, turn_ended: false, queue: [],
        started_by: role === 'lead' ? null : 'starter', session_instance: 'instance', pane_generation: 1 };
      adoptNativeLaunch(agent, { ...agent, native_runtime: { version: 1 },
        native_initial: { submit_id: 'role-instance', turn_id: 'turn' } });
      const starter = { name: 'starter', role: 'lead', live: true, ready: false, queue: [] };
      const thread = { id: 'limit', machine: 'hub', project: '/project',
        active_lead: role === 'lead' ? agent.name : starter.name,
        cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [], sessions: [agent, starter] };
      await hub.save(thread);
      if (withReading) await usage.record(hub, { account: agent.account, at, five_hour: { used: 100, resets_at: reset }, week: null });
      const event = nativeCompletion(thread, agent, { at, seq: 3 });
      assert.equal((await hub.event({ ...event, session_instance: 'old' })).ignored, 'stale native launch');
      const stale = nativeCompletion(thread, agent, { turn: 'prior-turn', seq: 2, at });
      assert.equal((await hub.event(stale)).ignored, 'stale native usage turn');
      let saved = (await hub.thread(thread.id)).sessions[0];
      assert.equal(saved.limited_until, undefined);
      assert.equal(saved.turn_ended, false);
      assert.equal(saved.active_completion_hold.turn_id, 'turn');
      assert.equal((await usage.placementReadings(hub))[agent.account]?.limited_until, undefined);

      assert.deepEqual(await hub.event(event), { ok: true });
      saved = (await hub.thread(thread.id)).sessions[0];
      assert.equal(saved.limited_until, withReading ? reset : new Date(now + 3600000).toISOString());
      assert.equal(saved.limit_observed_at, at);
      assert.equal(saved.turn_ended_at, new Date(now).toISOString());
      assert.equal(saved.active_completion_hold, undefined);
      assert.equal((await usage.placementReadings(hub))[agent.account].limited_until, saved.limited_until);
      assert.deepEqual((await hub.thread(thread.id)).sessions[1].queue, []);
      await hub.event(event);
      assert.equal((await hub.thread(thread.id)).sessions[0].native_limit.key, saved.native_limit.key);
    });
  }
});

test('limit pass finds an old native hold and resumes it once across hub restart', async () => {
  const { makeDir } = require('./helpers/server');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const stateDir = await makeDir('native-old-limit-');
  const now = Date.now();
  const at = new Date(now - 3600001).toISOString();
  const hub = new Hub({ stateDir, now: () => now });
  await hub.state.init();
  const target = { name: 'lead', role: 'lead', provider: 'claude', account: 'default-claude', transport: 'native',
    live: true, ready: false, turn_ended: true, native_limit: { key: 'old', at },
    queue: [{ id: 'waiting', text: 'waiting', source: 'user', at }] };
  const auth = { name: 'auth', role: 'worker', provider: 'claude', account: 'default-claude', transport: 'native',
    live: true, ready: false, native_limit: { key: 'auth', at, authentication: true }, queue: [] };
  await hub.save({ id: 'old-limit', machine: 'hub', project: '/project', active_lead: target.name,
    cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [], sessions: [target, auth] });
  await sessions.releaseLimits(hub);
  let saved = await hub.thread('old-limit');
  assert.equal(saved.sessions[0].native_limit, undefined);
  assert.deepEqual(saved.sessions[0].queue.map(item => item.text), ['Continue.', 'waiting']);
  assert.equal(saved.sessions[1].native_limit.authentication, true);
  hub.close();
  const reopened = new Hub({ stateDir, now: () => now });
  await reopened.state.init();
  await sessions.releaseLimits(reopened);
  saved = await reopened.thread('old-limit');
  assert.deepEqual(saved.sessions[0].queue.map(item => item.text), ['Continue.', 'waiting']);
  reopened.close();
});

async function usageHoldFixture(t, { role = 'lead', room = false, evidence = true, request, waiting = [] } = {}) {
  const { makeDir } = require('./helpers/server');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const settings = require('../app/settings');
  const activity = require('../app/native-activity');
  const stateDir = await makeDir('native-usage-');
  const id = 'native-usage';
  const start = Date.parse('2030-02-01T12:00:00Z');
  let now = start, hub;
  const at = () => new Date(now).toISOString();
  const account = 'default-gpt';
  const target = { name: `wc-${id}-${role}`, role, provider: 'gpt', cli: 'codex', account, transport: 'native',
    live: true, ready: true, status: 'ready', turn_ended: false, session_instance: 'instance', pane_generation: 1,
    queue: waiting.map((text, index) => ({ id: `entry-${index}`, source: 'app', text, at: at() })),
    worktree: '/fixture/checkout', branch: 'fixture-branch', ...(request ? { _placement: { role, ...request } } : {}) };
  require('../app/lead-input').adoptNativeLaunch(target, { ...target, native_runtime: { version: 1 },
    native_initial: { submit_id: 'role-instance', turn_id: 'turn' } });
  const starter = { name: `wc-${id}-starter`, role: 'lead', status: 'ready', live: true, ready: false, queue: [] };
  if (role !== 'lead') target.started_by = starter.name;
  const savedThread = { id, machine: 'hub', project: '/fixture/repo', provider: 'gpt', cli: 'codex',
    active_lead: role === 'lead' ? target.name : starter.name, cards: [], pinned: {}, queues: { [target.name]: target.queue },
    sent: [], delivered_ids: [], asides: [], sessions: role === 'lead' ? [target] : [starter, target] };
  const row = { name: target.name, thread_id: id, session_instance: target.session_instance,
    pane_generation: 1, transport: 'native', running: true, managed: true, ...(evidence ? { activity_at: start } : {}) };
  const machine = { room, calls: [], received: [] };
  const identity = { protocol: 1, enrolled: true, session_instance: target.session_instance,
    pane_generation: 1, account, enrollment_id: target.session_instance, transport: 'native' };
  async function reopen() {
    hub?.close();
    hub = new Hub({ stateDir, now: () => now });
    await hub.state.init();
    hub.initialized = true;
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.client.prepareCall = async (...call) => () => hub.call(...call);
    hub.call = async (_machine, route, method, body) => {
      machine.calls.push([method, route, body]);
      if (route === '/v1/status' && machine.inventoryUnavailable) throw Error('inventory unavailable');
      if (route === '/v1/status') return { version: hub.codeVersion, codex: { installed: true }, claude: { installed: true },
        live_restart: 1, native_restart_protocol: 1, native_restart_sessions: [{ name: target.name, instance: target.session_instance }],
        accounts: [
          { id: account, cli: 'codex', logged_in: true },
          { id: 'gpt-other', cli: 'codex', logged_in: machine.room },
          { id: 'default-claude', cli: 'claude', logged_in: true },
        ] };
      if (route === '/v1/preflight') return { ok: true };
      if (route === '/v1/sessions' && method === 'GET') return [{ ...row }, { name: starter.name, running: true }];
      if (route === '/v1/sessions' && method === 'POST') {
        return machine.started = { name: body.name, role: body.role, thread_id: body.thread_id, status: 'ready', restart_attempt: body.restart_attempt,
          cli: body.cli, account: body.account?.id, model: body.model, worktree: body.worktree, transport: 'native',
          native_runtime: { version: 1 }, session_instance: 'replacement', pane_generation: 1 };
      }
      if (route === '/v1/sessions/' + target.name + '/restart' && body.action === 'stop') {
        row.running = false;
        return { state: 'stopped' };
      }
      if (route === `/v1/sessions/${machine.started?.name}/restart` && body.action === 'inspect') return { state: 'running', session: machine.started };
      if (route === '/v1/sessions/' + target.name && method === 'DELETE') {
        row.running = false;
        return { ok: true };
      }
      if (route === '/v1/lead-input/' + target.name && method === 'GET') return identity;
      if (route === '/v1/lead-input/' + target.name + '/submit' && method === 'POST') {
        machine.received.push(body.text.split('\n\n')[0]);
        return { ...identity, disposition: 'accepted', turn_id: `message-${machine.received.length}`, turn_state: 'active' };
      }
      throw Error(`Unexpected ${method} ${route}`);
    };
  }
  await reopen();
  t.after(() => hub.close());
  await settings.update(hub, settings => {
    settings.accounts.push({ id: 'gpt-other', provider: 'gpt', name: 'Other', plan: 'unknown', weight: 1, paused: false });
    settings.worker_order = ['gpt', 'claude'];
    settings.review_families = 'both';
    settings.save_for_leads = false;
  });
  await hub.save(savedThread);
  const read = () => hub.thread(id);
  const pass = () => sessions.retryQueues(hub);
  const end = (turn, seq, limited) => hub.event(nativeCompletion(savedThread, target, { turn, seq, at: at(), limited }));
  return { machine, target, starter, read, pass, reopen, at, hub: () => hub,
    current: async () => (await read()).sessions.find(s => s.name === target.name),
    clock: elapsed => { now = start + elapsed; },
    hit: () => end('turn', 1, true),
    prepareHit: () => {
      const event = nativeCompletion(savedThread, target, { turn: 'turn', seq: 1, at: at(), limited: true });
      return () => hub.event(event);
    }, end: (turn, seq) => end(turn, seq, false),
    observe: async () => activity.remember(hub, await read(), target, row, now) };
}

test('no native room keeps the watchdog silent and delivers the continuation and queued messages once after reset', async t => {
 for (const role of ['lead', 'worker']) await t.test(role, async t => {
  const f = await usageHoldFixture(t, { role, waiting: ['First waiting message.', 'Second waiting message.'] });
  await f.hit();
  f.clock(55 * 60_000);
  await f.pass();
  await f.pass();
  await require('../app/quiet').checkQuiet(f.hub());
  let current = await f.current();
  assert.ok(current.native_limit);
  assert.equal(current._stall, undefined);
  assert.equal(current._watchdog_stalled, undefined);
  assert.deepEqual((await f.read()).cards, []);
  assert.deepEqual((await f.read())._stall_log, undefined);
  assert.deepEqual((await f.read())._assistant_notices, []);
  assert.deepEqual(f.machine.received, []);
  assert.deepEqual(current.queue.map(q => q.text), ['First waiting message.', 'Second waiting message.']);

  f.clock(60 * 60_000);
  await f.reopen();
  await f.pass();
  assert.deepEqual(f.machine.received, ['Continue.']);
  assert.equal((await f.current()).active_completion_hold?.turn_id, 'message-1');
  assert.equal((await f.current()).native_limit, undefined);
  await f.reopen();
  await f.pass();
  assert.deepEqual(f.machine.received, ['Continue.']);

  await f.end('message-1', 2);
  await until(async () => (await f.current()).active_completion_hold?.turn_id === 'message-2', 'first waiting message was accepted');
  assert.deepEqual(f.machine.received, ['Continue.', 'First waiting message.']);
  await f.end('message-2', 3);
  await until(async () => (await f.current()).active_completion_hold?.turn_id === 'message-3', 'second waiting message was accepted');
  assert.deepEqual(f.machine.received, ['Continue.', 'First waiting message.', 'Second waiting message.']);
  await f.end('message-3', 4);
  await f.pass();
  assert.deepEqual((await f.current()).queue, []);
  assert.equal(f.machine.received.length, 3);
  if (role !== 'lead') assert.deepEqual((await f.read()).sessions[0].queue, []);
 });
});

test('a native limit that was already over when its event arrived continues at once', async t => {
  const usage = require('../app/usage');
  for (const role of ['lead', 'worker']) for (const reopened of [false, true]) {
    await t.test(`${role}, ${reopened ? 'reset passes during a hub restart' : 'late event'}`, async t => {
      const f = await usageHoldFixture(t, { role, waiting: ['Waiting message.'] });
      const start = Date.parse(f.at());
      await usage.record(f.hub(), { account: 'default-gpt', machine: 'hub', at: f.at(), quota_bucket: 'ordinary',
        five_hour: { used: 100, resets_at: new Date(start + 30 * 60_000).toISOString() }, week: null });
      const send = f.prepareHit();
      if (reopened) await send();
      f.clock(40 * 60_000);
      if (reopened) await f.reopen();
      else await send();
      await f.pass();
      const current = await f.current();
      assert.equal(current.native_limit, undefined);
      assert.equal(current.limited_until, undefined);
      assert.deepEqual(f.machine.received, ['Continue.']);
      await f.reopen();
      await f.pass();
      assert.deepEqual(f.machine.received, ['Continue.']);
      assert.deepEqual((await f.current()).queue.map(q => q.text), ['Waiting message.']);
    });
  }
});

test('a lead reports a native limit once when another pinned account has room, including later availability', async t => {
  const { preparePlacement } = require('../app/sessions');
  const usage = require('../app/usage');
  for (const room of [true, false]) await t.test(room ? 'first pass' : 'later pass for a session without a placement request', async t => {
    const f = await usageHoldFixture(t, { room, waiting: ['Keep this message.'], ...(room ? { request: { cli: 'codex' } } : {}) });
    await f.hit();
    assert.equal((await f.current())._stall, undefined);
    await f.pass();
    if (!room) {
      assert.equal((await f.current())._stall, undefined);
      f.machine.room = true;
      usage.clearCache(f.hub());
      const asked = () => f.machine.calls.filter(([, route]) => route === '/v1/status').length;
      const before = asked();
      f.clock(59_000);
      await f.pass();
      assert.equal(asked(), before);
      assert.equal((await f.current())._stall, undefined);
      f.clock(60_000);
      await f.pass();
    }
    const stall = (await f.current())._stall;
    assert.equal(stall?.reason, 'limit');
    assert.deepEqual(stall.detail, { delivery: 'may_have_been_received' });
    await f.pass();
    assert.equal((await f.current())._stall.id, stall.id);
    assert.equal((await f.read())._stall_log.filter(e => e.outcome === 'reported').length, 1);
    assert.equal((await f.current()).live, true);
    assert.ok(!f.machine.calls.some(([method, route]) => method === 'DELETE' || route === '/v1/sessions' && method === 'POST'));
    const restart = await preparePlacement(f.hub(), await f.read(), 'lead', { role: 'lead', cli: 'codex' });
    assert.equal(restart.selection.account.id, 'gpt-other');

    // C7: the card's own press moves the lead there and keeps its waiting message.
    const saved = await f.read();
    saved.sent = [{ session: f.target.name, source: 'user', text: 'Start the work.' }];
    Object.assign(saved, { worktree: f.target.worktree, branch: f.target.branch });
    await f.hub().save(saved);
    await require('../app/quiet').checkQuiet(f.hub());
    const card = (await f.read()).cards.find(item => item.reason === 'lead_restart' && !item.answered);
    assert.match(card.body, /usage limit. Restarting moves it to another account/);
    assert.deepEqual(await f.hub().press(f.target.name.split('-').slice(1, -1).join('-'), card.id, { action: 'stop-and-restart' }), { ok: true, state: 'running' });
    await until(async () => !f.hub()._leadRestartCalls.size, 'the press to finish');
    await f.hub().withThread(saved.id, async () => {});
    const moved = await f.read();
    const lead = moved.sessions.find(s => s.name === moved.active_lead);
    assert.notEqual(lead.name, f.target.name);
    assert.equal(lead.account, 'gpt-other');
    assert.equal(lead.live, true);
    assert.equal((await f.current()).live, false);
    assert.equal([...lead.queue, ...moved.sent].filter(entry => entry.text.includes('Keep this message.')).length, 1);
    // The card closes with the press, or on the next pass if the launch was confirmed after it.
    await require('../app/quiet').checkQuiet(f.hub());
    assert.equal((await f.read()).cards.find(item => item.id === card.id).answered, true);
  });
});

test('native helper limit uses the immediate stop ladder and keeps checkout and private messages', async t => {
  for (const evidence of [true, false]) await t.test(evidence ? 'activity evidence' : 'unobservable', async t => {
    const f = await usageHoldFixture(t, { role: 'worker', room: true, evidence,
      request: { provider: 'gpt' }, waiting: ['Waiting for the helper.'] });
    await f.hit();
    assert.equal((await f.read()).sessions[0].queue.length, 0);
    await f.observe();
    await f.pass();
    await f.pass();
    const saved = await f.read();
    const worker = saved.sessions[1];
    const notices = saved.sessions[0].queue.map(entry => entry.text);
    assert.equal(notices.filter(text => text.includes('its account hit its usage limit')).length, 1);
    assert.ok(!notices.some(text => text.includes("'s turn failed")));
    assert.equal(f.machine.calls.filter(([method]) => method === 'DELETE').length, evidence ? 1 : 0);
    assert.equal(worker.worktree, f.target.worktree);
    assert.equal(worker.branch, f.target.branch);
    if (evidence) {
      assert.equal(worker.live, false);
      assert.deepEqual(worker.queue, []);
      const recovery = await f.hub().sessionRequest({ action: 'recovery-read',
        calling_session: f.starter.name, name: f.target.name }, async () => 'hub');
      assert.equal(recovery.items[0].text, 'Waiting for the helper.');
    } else {
      assert.equal(worker.live, true);
      assert.equal(worker._stall.reason, 'limit');
      assert.equal(worker.queue[0].text, 'Waiting for the helper.');
      // Without evidence it is never stopped, but its own reset still frees it, also after a hub restart.
      f.clock(60 * 60_000);
      await f.reopen();
      await f.pass();
      assert.deepEqual(f.machine.received, ['Continue.']);
      assert.equal((await f.current()).native_limit, undefined);
      assert.equal((await f.current())._stall, undefined);
    }
  });
});

test('native limit waits for a verifier avoidance constraint or an unanswerable placement', async t => {
  for (const [name, options] of [
    ['unavailable inventory', { role: 'worker', room: true }],
    ['avoided provider', { role: 'verifier', request: { not_provider: 'claude' } }],
    ['unanswerable tier', { role: 'worker', room: true, request: { tier: 'invalid' } }],
  ]) await t.test(name, async t => {
    const f = await usageHoldFixture(t, options);
    if (name === 'unavailable inventory') {
      await require('../app/usage').machineAccounts(f.hub());
      f.machine.inventoryUnavailable = true;
    }
    await f.hit();
    await f.observe();
    await f.pass();
    assert.ok((await f.current()).native_limit);
    assert.equal((await f.current())._stall, undefined);
    assert.deepEqual((await f.read()).sessions[0].queue, []);
    assert.ok(!f.machine.calls.some(([method]) => method === 'DELETE'));
    if (name === 'unavailable inventory') {
      f.machine.inventoryUnavailable = false;
      f.clock(60_000);
      await f.observe();
      await f.pass();
      assert.equal((await f.current()).live, false);
    }
  });
});

test('native helper placement can move an unpinned request to another provider and preserves an explicit pin', async t => {
  const { startSession } = require('../app/sessions');
  for (const pinned of [false, true]) await t.test(pinned ? 'explicit provider' : 'any provider', async t => {
    const f = await usageHoldFixture(t, { role: 'worker', request: pinned ? { provider: 'gpt' } : {} });
    await f.hit();
    await f.observe();
    await f.pass();
    const original = await f.current();
    if (pinned) {
      assert.equal(original.live, true);
      assert.equal(original._stall, undefined);
      assert.equal((await f.read()).sessions[0].queue.length, 0);
      assert.ok(!f.machine.calls.some(([method]) => method === 'DELETE'));
    } else {
      assert.equal(original.live, false);
      const replacement = await startSession(f.hub(), await f.read(), {
        ...original._placement, started_by: f.starter.name, worktree: original.worktree, branch: original.branch,
      });
      assert.equal(replacement.account, 'default-claude');
      assert.ok(f.machine.calls.some(([method]) => method === 'DELETE'));
    }
  });
});

test('native shell job survives a machine service restart and the next command is authorized', { timeout: 45000 }, async t => {
  const connector = require('../../connectors').machine('codex');
  t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const ctx = await setupRealMachine({
    installedDefault: true,
    beforeViewerStart: async ({ root }) => {
      await fs.writeFile(path.join(root, 'bin', 'codex'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(1);
const fs = require('node:fs');
const log = ${JSON.stringify(path.join(root, 'shell-exchange'))};
const send = message => console.log(JSON.stringify(message));
const record = (id, value) => fs.appendFileSync(log, JSON.stringify({ id, value }) + '\\n');
const threadId = 'restart-fixture';
let turnId, n = 0;
const notify = (method, status) => send({ method, params: { threadId, turn: { id: turnId, status } } });
const call = (id, tool, args) => send({ id, method: 'item/tool/call', params: {
  threadId, turnId, callId: id, tool: 'wheelchair_' + tool, arguments: args,
} });
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params, result } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize') return reply({});
  if (method === 'account/rateLimits/read') return reply({ rateLimits: { limitId: 'codex',
    primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 300 } } });
  if (method === 'thread/start') return reply({ thread: { id: threadId }, model: params.model,
    cwd: process.cwd(), approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } });
  if (method === 'turn/steer') {
    reply({ turnId });
    return send({ method: 'item/completed', params: { threadId, turnId, item: {
      id: 'waiting-reply', type: 'agentMessage', phase: 'commentary', text: 'The job is still running.',
    } } });
  }
  if (method === 'turn/start') {
    turnId = 'turn-' + ++n;
    notify('turn/started', 'inProgress');
    reply({ turn: { id: turnId } });
    if (params.input[0].text.startsWith('Start the waiting job')) return call('start', 'shell', {
      command: 'printf before; touch job-started; while [ ! -f release-job ]; do sleep 0.02; done; printf after; exit 17',
    });
    return notify('turn/completed', 'completed');
  }
  if (!method && ['start', 'wait', 'next'].includes(id)) {
    const text = result.contentItems[0].text;
    const value = result.success ? JSON.parse(text.split('\\n')[0]) : { error: text };
    record(id, value);
    if (id === 'start' && value.running) {
      call('wait', 'shell_wait', { job: value.job });
      return record('wait-requested', value.job);
    }
    if (id === 'wait' && value.exit === 17) return call('next', 'shell', { command: 'printf reauthorized' });
    notify('turn/completed', 'completed');
  }
});
`, { mode: 0o755 });
    },
  });
  let current = ctx.instance;
  const shutdown = async service => {
    service.server.closeAllConnections();
    await new Promise(resolve => service.server.close(resolve));
    await Promise.all([...service.nativeOwners.owners.values()].map(owner => owner.pumping));
  };
  ctx.instance.config.hub_url = ctx.server.url;
  try {
    assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT', body: { permission_mode: 'bypass' } })).status, 200);
    const made = await thread(ctx, { project: ctx.project, cli: 'codex', message: 'Start the waiting job' });
    const lead = made.sessions?.[0];
    assert.equal(lead?.transport, 'native', JSON.stringify(made));
    const owner = current.nativeOwners.owners.get(lead.name);
    assert.equal(owner.commandAccess, 'full');
    await until(() => fs.stat(path.join(lead.worktree, 'job-started')).catch(error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    }), 'waiting command began');
    const release = path.join(lead.worktree, 'release-job');
    await assert.rejects(fs.access(release), { code: 'ENOENT' });

    await shutdown(current);
    assert.equal(current.server.listening, false);
    const { MachineService } = require('../../machine/service');
    current = new MachineService({ stateDir: ctx.machineState, host: '127.0.0.1', port: ctx.machine.port, hubUrl: ctx.server.url });
    const git = t.mock.method(current, 'git');
    await current.listen();
    assert.equal(current.sessions[lead.name].session_instance, owner.launch.instance);

    // Normal input wakes the initial shell call and gives the provider its job ID.
    const route = '/threads/' + made.id;
    await until(async () => (await api(ctx, route + '/chat')).body.thread.sessions[0].native_turn?.key, 'waiting job active turn advertised');
    const steered = await api(ctx, route + '/messages', { method: 'POST',
      body: { text: 'Keep waiting for the job', client_id: 'keep-waiting' } });
    assert.equal(steered.status, 202, JSON.stringify(steered.body));

    const readExchange = async () => {
      const log = await fs.readFile(path.join(ctx.root, 'shell-exchange'), 'utf8').catch(error => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      return Object.fromEntries(log.trim().split('\n').filter(Boolean).map(line => {
        const { id, value } = JSON.parse(line);
        return [id, value];
      }));
    };
    const start = await until(async () => (await readExchange()).start, 'initial shell result after restart');
    assert.equal(start.running, true, JSON.stringify(start));
    assert.equal(start.output, 'before');
    assert.equal(await until(async () => (await readExchange())['wait-requested'], 'provider requested the original job'), start.job);
    await fs.writeFile(release, '');
    const waited = await until(async () => (await readExchange()).wait, 'provider received the shell wait response');
    assert.deepEqual(waited, { job: start.job, running: false, exit: 17, signal: null, output: 'beforeafter', truncated: false });
    const next = await until(async () => (await readExchange()).next, 'provider received the next shell response');
    assert.notEqual(next.job, start.job);
    assert.equal(next.exit, 0, JSON.stringify(next));
    assert.equal(next.output, 'reauthorized');
    assert.equal(git.mock.calls.filter(({ arguments: [session, input] }) =>
      session.name === lead.name && input.operation === 'authorize-coordinator-shell').length, 1);
  } finally {
    try {
      for (const owner of current.nativeOwners.owners.values()) {
        await until(() => current.nativeOwners.stop(owner.launch), 'native runner exited');
      }
      if (current !== ctx.instance && current.server.listening) await shutdown(current);
    } finally { await ctx.close(); }
  }
});

test('native Antigravity command refusal delivers the granted tools in its follow-up', { timeout: 45000 }, async t => {
  const connector = require('../../connectors').machine('agy');
  t.mock.method(connector.native, 'roleInput', () => '[wc:role] Acknowledge fixture startup.');
  const ctx = await setupRealMachine({
    installedDefault: true,
    beforeViewerStart: async ({ root }) => {
      const log = JSON.stringify(path.join(root, 'agy-exchange'));
      await fs.writeFile(path.join(root, 'bin', 'agy'), `#!${process.execPath}
const fs = require('node:fs');
const send = message => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));
const log = entry => fs.appendFileSync(${log}, JSON.stringify(entry) + '\\n');
const sessionId = 'fixture-agy';
let prompt;
switch (process.argv[2]) {
  case '--version': console.log('Antigravity 1.6.2'); process.exit(0);
  case 'models': console.log('gemini-4-neon\\tFixture model'); process.exit(0);
  case 'acp': break;
  default: process.exit(1);
}
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params, result } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize') return reply({ protocolVersion: 1 });
  if (method === 'session/new') return reply({ sessionId, models: { currentModelId: 'gemini-4-neon-low' } });
  if (id === 100) {
    log({ decision: result.outcome });
    return send({ id: prompt, result: { stopReason: 'end_turn' } });
  }
  if (method !== 'session/prompt') return;
  const text = params.prompt[0].text;
  const firstLine = text.split('\\n')[0];
  log({ text: firstLine });
  if (firstLine !== 'Request a command tool') return reply({ stopReason: 'end_turn' });
  prompt = id;
  const args = { command: 'printf forbidden' };
  const toolCall = { toolCallId: 'command', name: 'run_command', args, rawInput: args };
  send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call', ...toolCall } } });
  send({ id: 100, method: 'session/request_permission', params: { sessionId, toolCall,
    options: [{ kind: 'allow_once', optionId: 'allow' }] } });
});
`, { mode: 0o755 });
    },
  });
  ctx.instance.config.hub_url = ctx.server.url;
  try {
    assert.equal((await api(ctx, '/settings/models', { method: 'PUT',
      body: { provider: 'gemini', slot: 'heavy', model: 'gemini-4-neon', effort: 'low' } })).status, 200);
    assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT', body: { permission_mode: 'bypass' } })).status, 200);
    const made = await api(ctx, '/threads', { method: 'POST', body: {
      project: ctx.project, cli: 'agy',
    } });
    const lead = made.body.sessions?.[0];
    assert.equal(lead?.transport, 'native', JSON.stringify(made.body));
    assert.equal(ctx.instance.nativeOwners.owners.get(lead.name).commandAccess, 'full');
    const submitted = await api(ctx, '/threads/' + made.body.id + '/messages', { method: 'POST',
      body: { text: 'Request a command tool', client_id: 'request-command' } });
    assert.equal(submitted.status, 202, JSON.stringify(submitted.body));
    let exchange;
    const followUp = await until(async () => {
      const log = await fs.readFile(path.join(ctx.root, 'agy-exchange'), 'utf8').catch(error => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      exchange = log.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
      return exchange.find(row => row.text?.startsWith('[wc:from app] run_command is not available'))?.text;
    }, 'Antigravity received the hub refusal follow-up').catch(error => {
      assert.fail(error.message + '\nACP exchange: ' + JSON.stringify(exchange));
    });
    assert.deepEqual(exchange.find(row => row.decision)?.decision, { outcome: 'cancelled' });
    const wheelchair = followUp.match(/Available Wheelchair tools: ([^.]+)\./)?.[1].split(', ');
    const own = followUp.match(/Available program's own tools: ([^.]+)\./)?.[1].split(', ');
    assert.ok(wheelchair?.includes('wheelchair_shell'), followUp);
    assert.ok(wheelchair.includes('wheelchair_shell_wait'), followUp);
    assert.deepEqual(own?.sort(), ['edit_file', 'invoke_subagent', 'read_file', 'search_web', 'write_file'], followUp);
    assert.ok(!wheelchair.includes('run_command'), followUp);
  } finally {
    try {
      for (const owner of ctx.instance.nativeOwners.owners.values()) {
        await until(() => ctx.instance.nativeOwners.stop(owner.launch), 'Antigravity exited');
      }
    } finally { await ctx.close(); }
  }
});

test('native Antigravity server refusal names the call and keeps call_mcp_tool', { timeout: 45000 }, async t => {
  const connector = require('../../connectors').machine('agy');
  t.mock.method(connector.native, 'roleInput', () => '[wc:role] Acknowledge fixture startup.');
  const ctx = await setupRealMachine({
    installedDefault: true,
    beforeViewerStart: async ({ root, project }) => {
      await fs.writeFile(path.join(project, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
      require('node:child_process').execFileSync('git', ['-C', project, 'add', '.mcp.json']);
      require('node:child_process').execFileSync('git', ['-C', project, 'commit', '-m', 'add fixture server']);
      require('node:child_process').execFileSync('git', ['-C', project, 'push', 'origin', 'main']);
      const log = JSON.stringify(path.join(root, 'agy-exchange'));
      await fs.writeFile(path.join(root, 'bin', 'agy'), `#!${process.execPath}
const fs = require('node:fs');
const send = message => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));
const log = entry => fs.appendFileSync(${log}, JSON.stringify(entry) + '\\n');
const sessionId = 'fixture-agy';
let prompt;
const args = { ServerName: 'sample', ToolName: 'lookup', Arguments: {} };
function requestPermission(id, rawInput) {
  const toolCall = { toolCallId: String(id), name: 'call_mcp_tool', args, rawInput };
  send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call', ...toolCall } } });
  send({ id, method: 'session/request_permission', params: { sessionId, toolCall,
    options: [{ kind: 'allow_once', optionId: 'allow' }] } });
}
switch (process.argv[2]) {
  case '--version': console.log('Antigravity 1.6.4'); process.exit(0);
  case 'models': console.log('gemini-4-neon\\tFixture model'); process.exit(0);
  case 'acp': break;
  default: process.exit(1);
}
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params, result } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize') return reply({ protocolVersion: 1 });
  if (method === 'session/new') {
    log({ servers: params.mcpServers.map(server => server.name) });
    return reply({ sessionId, models: { currentModelId: 'gemini-4-neon-low' } });
  }
  if (id === 100) {
    log({ validCall: result.outcome });
    return requestPermission(101, { ...args, ToolName: 'changed' });
  }
  if (id === 101) {
    log({ changedCall: result.outcome });
    return send({ id: prompt, result: { stopReason: 'end_turn' } });
  }
  if (method !== 'session/prompt') return;
  const text = params.prompt[0].text;
  const firstLine = text.split('\\n')[0];
  if (firstLine.startsWith('[wc:from app]')) log({ refusal: firstLine });
  if (firstLine !== 'Request a project server tool') return reply({ stopReason: 'end_turn' });
  prompt = id;
  requestPermission(100, args);
});
`, { mode: 0o755 });
    },
  });
  ctx.instance.config.hub_url = ctx.server.url;
  try {
    assert.equal((await api(ctx, '/settings/models', { method: 'PUT',
      body: { provider: 'gemini', slot: 'heavy', model: 'gemini-4-neon', effort: 'low' } })).status, 200);
    assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT', body: { permission_mode: 'bypass' } })).status, 200);
    const made = await api(ctx, '/threads', { method: 'POST', body: {
      project: ctx.project, cli: 'agy',
    } });
    const lead = made.body.sessions?.[0];
    assert.equal(lead?.transport, 'native', JSON.stringify(made.body));
    assert.equal(ctx.instance.nativeOwners.owners.get(lead.name).commandAccess, 'full');
    const readExchange = async key => {
      const log = await fs.readFile(path.join(ctx.root, 'agy-exchange'), 'utf8').catch(error => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      const exchange = log.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
      return exchange.find(row => row[key])?.[key];
    };
    const servers = await until(() => readExchange('servers'), 'Antigravity received its server list');
    assert.ok(servers.includes('sample'), 'Antigravity session/new servers: ' + JSON.stringify(servers));
    const submitted = await api(ctx, '/threads/' + made.body.id + '/messages', { method: 'POST',
      body: { text: 'Request a project server tool', client_id: 'request-project-server' } });
    assert.equal(submitted.status, 202, JSON.stringify(submitted.body));
    const validCall = await until(() => readExchange('validCall'), 'Antigravity received the valid call decision');
    assert.deepEqual(validCall, { outcome: 'selected', optionId: 'allow' });
    const changedCall = await until(() => readExchange('changedCall'), 'Antigravity received the changed call decision');
    assert.deepEqual(changedCall, { outcome: 'cancelled' });
    const followUp = await until(() => readExchange('refusal'), 'Antigravity received the hub refusal follow-up');
    assert.match(followUp, /^\[wc:from app\] sample\.lookup is not available/);
    const wheelchair = followUp.match(/Available Wheelchair tools: ([^.]+)\./)?.[1].split(', ');
    const own = followUp.match(/Available program's own tools: ([^.]+)\./)?.[1].split(', ');
    assert.ok(wheelchair?.includes('wheelchair_shell'), followUp);
    assert.ok(wheelchair.includes('wheelchair_shell_wait'), followUp);
    assert.ok(own?.includes('call_mcp_tool'), followUp);
    assert.ok(!wheelchair.includes('run_command'), followUp);
  } finally {
    try {
      for (const owner of ctx.instance.nativeOwners.owners.values()) {
        await until(() => ctx.instance.nativeOwners.stop(owner.launch), 'Antigravity exited');
      }
    } finally { await ctx.close(); }
  }
});


test('native Antigravity refusal follow-up, pre-emption, dedupe, fast receipt, exhaustion and exceptions', async () => {
  const { makeDir } = require('./helpers/server');
  const { Hub } = require('../app/hub');
  const sessions = require('../app/sessions');
  const nativeControl = require('../app/native-control');
  const quiet = require('../app/quiet.js');

  async function makeHub(threadData, handlers = {}) {
    const hub = new Hub({ stateDir: await makeDir('app-agy-refusal-') });
    await hub.state.init();
    const submits = [];
    const receipts = new Map();
    hub.call = async (machine, route, method, body) => {
      if (handlers.call) {
        const out = await handlers.call(machine, route, method, body, { submits, receipts });
        if (out !== undefined) return out;
      }
      const mStatus = /^\/v1\/lead-input\/([^/]+)$/.exec(route);
      if (method === 'GET' && mStatus) {
        const name = decodeURIComponent(mStatus[1]);
        const t = await hub.thread(threadData.id);
        const s = t.sessions.find(x => x.name === name);
        return { protocol: 1, enrolled: true, enrollment_id: s.session_instance, session_instance: s.session_instance, pane_generation: s.pane_generation, account: s.account, turn_id: s.turn_ended ? null : 'active-turn', idle_boundary: s.turn_ended ? 'idle-1' : null, native_work: s.turn_ended ? 'settled' : 'active' };
      }
      const mSubmit = /^\/v1\/lead-input\/([^/]+)\/submit$/.exec(route);
      if (method === 'POST' && mSubmit) {
        const name = decodeURIComponent(mSubmit[1]);
        if (receipts.has(body.id)) return receipts.get(body.id);
        submits.push({ name, id: body.id, text: body.text, kind: body.kind });
        const turnId = 'turn-' + body.id;
        const reply = { id: body.id, disposition: 'accepted', turn_id: turnId, turn_state: 'active', session_instance: body.session_instance, pane_generation: body.pane_generation, account: body.account };
        receipts.set(body.id, reply);
        return reply;
      }
      const mRec = /^\/v1\/lead-input\/([^/]+)\/receipts\/([^/]+)$/.exec(route);
      if (method === 'GET' && mRec) {
        const id = decodeURIComponent(mRec[2]);
        return receipts.get(id) || { id, disposition: 'absent' };
      }
      return { ok: true };
    };
    await hub.save(threadData);
    return { hub, submits, receipts };
  }

  function agySession(name, role, extra = {}) {
    return {
      name, role, cli: 'agy', provider: 'gemini', account: 'default-gemini',
      transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'interrupt', 'answer'], versionString: '1.6.2' },
      live: true, ready: true, status: 'ready', turn_ended: false, queue: [],
      session_instance: 'inst-' + name, pane_generation: 1,
      _lead_input_enrollment: { session: name, session_instance: 'inst-' + name, pane_generation: 1, state: 'committed', id: 'inst-' + name, protocol: 1, account: 'default-gemini' },
      ...extra,
    };
  }

  const baseThread = (id, sessList) => ({
    id, machine: 'hub', project: '/tmp/p', cli: 'agy', provider: 'gemini', title: 'Refusal',
    cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [],
    active_lead: sessList[0].name, sessions: sessList,
  });

  // 1. Callback recoverable refusal dispatches one hidden profile-derived follow-up; replay after delivered_ids rollover dedupes
  {
    const lead = agySession('wc-t1-lead', 'lead', { turn_visibility: 'public' });
    const helper = agySession('wc-t1-sub', 'sub-lead', { started_by: lead.name, owes_reply: true });
    const { hub, submits } = await makeHub(baseThread('t1', [lead, helper]));
    const ev = {
      thread_id: 't1', session: helper.name, type: 'turn-ended', delivery_id: 'del-1',
      session_instance: helper.session_instance, pane_generation: 1, account: 'default-gemini',
      native_outcome: 'completed', receipt_turn_id: 'turn-orig-1',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'recoverable', attempt: 1, tools: ['wheelchair_snapshot', 'wheelchair_planning_result', 'wheelchair_read_context', 'read_file', 'search_web', 'run_command', 'bad name'] },
    };
    await hub.withThread('t1', () => sessions.event(hub, ev));
    assert.equal(submits.length, 1);
    assert.equal(submits[0].name, helper.name);
    assert.match(submits[0].text, /^\[wc:from app\] run_command is not available/);
    assert.match(submits[0].text, /wheelchair_snapshot, wheelchair_planning_result/);
    assert.match(submits[0].text, /Available program's own tools: read_file, search_web\./);
    assert.doesNotMatch(submits[0].text, /bad name|tools: [^.]*run_command/);
    assert.doesNotMatch(submits[0].text, /wheelchair_shell|wheelchair_read_context/);
    assert.match(submits[0].text, /stop and report through your role's normal path/);

    // Public session & queue hide private refusal fields
    const saved = await hub.thread('t1');
    const pub = sessions.publicSession(saved.sessions.find(s => s.name === helper.name));
    assert.equal(pub._native_refusal_handled, undefined);

    // Replay with new delivery_id (simulating delivered_ids rollover) does NOT send a second follow-up
    await hub.withThread('t1', async () => {
      const t = await hub.thread('t1');
      t.delivered_ids = [];
      t.sessions.find(s => s.name === helper.name).turn_ended = true;
      await hub.save(t);
    });
    await hub.withThread('t1', () => sessions.event(hub, { ...ev, delivery_id: 'del-rollover' }));
    assert.equal(submits.length, 1);
  }

  // 2. Fast-receipt completion returns recoverable refusal and schedules one follow-up
  {
    const lead = agySession('wc-t2-lead', 'lead', { turn_ended: true, turn_visibility: 'public' });
    let first = true;
    const { hub, submits } = await makeHub(baseThread('t2', [lead]), {
      call: async (_m, route, method, body, { submits: list }) => {
        if (method === 'POST' && route.endsWith('/submit')) {
          list.push({ id: body.id, text: body.text, kind: body.kind });
          if (first) {
            first = false;
            return {
              id: body.id, disposition: 'accepted', turn_id: 'fast-t1', turn_state: 'ended',
              session_instance: lead.session_instance, pane_generation: 1, account: 'default-gemini',
              completion: {
                thread_id: 't2', session: lead.name, type: 'turn-ended', delivery_id: 'fast-del-1',
                session_instance: lead.session_instance, pane_generation: 1, account: 'default-gemini',
                native_outcome: 'completed', receipt_turn_id: 'fast-t1',
                native_refusal: { tool: 'run_command', declined: false, outcome: 'recoverable', attempt: 1, tools: ['wheelchair_shell', 'wheelchair_shell_wait'] },
              },
            };
          }
          return { id: body.id, disposition: 'accepted', turn_id: 'fast-t2', turn_state: 'active', session_instance: lead.session_instance, pane_generation: 1, account: 'default-gemini' };
        }
      },
    });
    await hub.withThread('t2', async () => sessions.enqueue(hub, await hub.thread('t2'), lead.name, 'hello', 'user'));
    await until(() => submits.length >= 2, 'fast-receipt follow-up dispatched');
    assert.equal(submits.length, 2);
    assert.match(submits[1].text, /run_command is not available.*wheelchair_shell, wheelchair_shell_wait/);
  }

  // 3. Real queued input pre-empts follow-up; Stop drops unsent follow-up; stale instance drops follow-up
  {
    const lead = agySession('wc-t3-lead', 'lead');
    const { hub, submits } = await makeHub(baseThread('t3', [lead]));
    // Queue real user message while turn is active
    await hub.withThread('t3', async () => sessions.enqueue(hub, await hub.thread('t3'), lead.name, 'user next', 'user', false, { deliver: false }));
    await hub.withThread('t3', () => sessions.event(hub, {
      thread_id: 't3', session: lead.name, type: 'turn-ended', delivery_id: 'preempt-1',
      session_instance: lead.session_instance, pane_generation: 1, account: 'default-gemini',
      native_outcome: 'completed', receipt_turn_id: 'turn-p1',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'recoverable', attempt: 1, tools: ['wheelchair_snapshot'] },
    }));
    assert.equal(submits.length, 1);
    assert.match(submits[0].text, /user next/);
    assert.doesNotMatch(submits[0].text, /run_command is not available/);

    // Unsent follow-up dropped on Stop (native-control.reserve) and on real input enqueue
    await hub.withThread('t3', async () => {
      const t = await hub.thread('t3');
      const s = t.sessions[0];
      s.turn_ended = false;
      s.active_completion_hold = { submit_id: 'sub-x', turn_id: 'turn-active', session_instance: s.session_instance, pane_generation: 1 };
      s.queue.push({ id: 'rf-stop', text: '[wc:from app] run_command', source: 'native_refusal', _refusal_origin: { key: 'k', session_instance: s.session_instance, pane_generation: 1, turn_id: 'turn-prev' } });
      t.queues[s.name] = s.queue;
      nativeControl.reserve(hub, t, nativeControl.turnKey(s));
      assert.equal(s.queue.some(e => e.source === 'native_refusal'), false);
      await hub.save(t);
    });

    // Stale instance follow-up dropped by filterDeliveryHead
    await hub.withThread('t3', async () => {
      const t = await hub.thread('t3');
      const s = t.sessions[0];
      delete s._native_stop;
      delete s.active_completion_hold;
      delete s.active_turns;
      s.turn_ended = true;
      s.session_instance = 'inst-replaced';
      s.queue = [{ id: 'rf-stale', text: '[wc:from app] stale', source: 'native_refusal', _refusal_origin: { key: 'k2', session_instance: 'inst-old', pane_generation: 1, turn_id: 't-old' } }];
      t.queues[s.name] = s.queue;
      await hub.save(t);
      await sessions.deliver(hub, t, s);
      const after = await hub.thread('t3');
      assert.equal(after.sessions[0].queue.length, 0);
    });
    assert.equal(submits.length, 1);
  }

  // 4. Lost submit response on helper reconciles with same submit ID without duplicate follow-up
  {
    const lead = agySession('wc-t4-lead', 'lead', { turn_ended: true });
    const helper = agySession('wc-t4-sub', 'sub-lead', { started_by: lead.name, owes_reply: true });
    let dropOnce = true;
    const { hub, submits, receipts } = await makeHub(baseThread('t4', [lead, helper]), {
      call: async (_m, route, method, body) => {
        if (method === 'POST' && route.endsWith('/submit') && dropOnce) {
          dropOnce = false;
          submits.push({ id: body.id, text: body.text });
          receipts.set(body.id, { id: body.id, disposition: 'accepted', turn_id: 't-lost-1', turn_state: 'active', session_instance: body.session_instance, pane_generation: body.pane_generation, account: body.account });
          throw Object.assign(new Error('network reset'), { status: 503 });
        }
      },
    });
    await hub.withThread('t4', () => sessions.event(hub, {
      thread_id: 't4', session: helper.name, type: 'turn-ended', delivery_id: 'lost-1',
      session_instance: helper.session_instance, pane_generation: 1, account: 'default-gemini',
      native_outcome: 'completed', receipt_turn_id: 't-orig',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'recoverable', attempt: 1, tools: ['wheelchair_snapshot'] },
    }));
    assert.equal(submits.length, 1);
    const savedBefore = await hub.thread('t4');
    assert.equal(savedBefore.sessions[1].queue[0].submit_id, submits[0].id);
    await hub.retryQueues();
    const savedAfter = await hub.thread('t4');
    assert.equal(savedAfter.sessions[1].queue.length, 0);
    assert.equal(submits.length, 1);
  }

  // 5. Exhaustion reports a lead stall and a child failure; verifier and delayed init keep their recovery paths
  {
    const lead = agySession('wc-t5-lead', 'lead', { turn_ended: true, _carry_on_at: new Date().toISOString() });
    const child = agySession('wc-t5-sub', 'sub-lead', { started_by: lead.name, owes_reply: true });
    const verifier = agySession('wc-t5-ver', 'verifier', {
      started_by: lead.name, owes_reply: true, attempt_id: 'att-v1',
      comparison_report: { round_id: 'round-1', slot: 2 }, _native_verifier_turn: 'v-turn-1',
    });
    const seeded = baseThread('t5', [lead, child, verifier]);
    seeded.sent = [{ to: lead.name, source: 'user', text: 'Keep working' }];
    const { hub, submits } = await makeHub(seeded);

    // Child exhaustion: one carry-on for the child and nothing for its starter; duplicate delivery_id does not repeat
    const childFail = {
      thread_id: 't5', session: child.name, type: 'turn-failed', delivery_id: 'fail-c1',
      session_instance: child.session_instance, pane_generation: 1, account: 'default-gemini',
      native_outcome: 'failed', receipt_turn_id: 't-c3',
      error: 'Antigravity ended the turn after refusing run_command. The automatic retry limit was reached',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'limit_reached', attempt: 3 },
    };
    await hub.withThread('t5', () => sessions.event(hub, childFail));
    await hub.withThread('t5', () => sessions.event(hub, childFail));
    assert.deepEqual(submits.map(s => [s.name, /Carry on from where you stopped/.test(s.text)]), [[child.name, true]]);
    assert.equal((await hub.thread('t5')).sessions[1]._stall, undefined);

    // Comparison verifier refusal fails immediately and directs starter to comparison recovery (not carry on)
    await hub.withThread('t5', async () => {
      const t = await hub.thread('t5');
      t.sessions[0].turn_ended = true;
      delete t.sessions[0].active_completion_hold;
      delete t.sessions[0].active_turns;
      await hub.save(t);
    });
    await hub.withThread('t5', () => sessions.event(hub, {
      thread_id: 't5', session: verifier.name, type: 'turn-failed', delivery_id: 'fail-v1',
      session_instance: verifier.session_instance, pane_generation: 1, account: 'default-gemini',
      native_outcome: 'failed', receipt_turn_id: 'v-turn-1',
      error: 'Antigravity ended the turn after refusing run_command. This kind of turn is not retried automatically',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'not_retried', comparison_verifier: true },
    }));
    assert.equal(submits.some(s => s.name === verifier.name), false);
    assert.equal((await hub.thread('t5')).sessions[2]._stall.reason, 'turn_failed');
    const vNotice = submits.find(s => s.text.includes(verifier.name));
    assert.ok(vNotice);
    assert.match(vNotice.text, /This kind of turn is not retried automatically/);
    assert.match(vNotice.text, /comparison recovery procedure/);
    assert.match(vNotice.text, /round round-1 slot 2 attempt att-v1/);
    assert.equal((await hub.thread('t5')).sessions.find(s => s.name === verifier.name).queue.length, 0);

    // Lead exhaustion after a carry-on reports the refusal; real input still delivers afterwards.
    const leadTurnId = (await hub.thread('t5')).sessions[0].active_completion_hold.turn_id;
    await hub.withThread('t5', () => sessions.event(hub, {
      thread_id: 't5', session: lead.name, type: 'turn-failed', delivery_id: 'fail-l1',
      session_instance: lead.session_instance, pane_generation: 1, account: 'default-gemini',
      native_outcome: 'failed', receipt_turn_id: leadTurnId,
      error: 'Antigravity ended the turn after refusing run_command. The automatic retry limit was reached',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'limit_reached', attempt: 3 },
    }));
    const afterLeadFail = await hub.thread('t5');
    assert.equal(afterLeadFail.sessions[0]._stall?.reason, 'turn_failed');
    assert.match(afterLeadFail.sessions[0]._stall.detail.error, /after refusing run_command\. The automatic retry limit was reached/);
    await require('../app/quiet.js').checkQuiet(hub);
    assert.deepEqual((await hub.thread('t5')).cards.filter(c => c.kind === 'needs' && !c.answered).map(c => c.reason), ['lead_restart']);
    // The verifier's stuck notice waited behind that turn; end the turn it starts.
    await hub.withThread('t5', async () => {
      const t = await hub.thread('t5');
      t.sessions[0].turn_ended = true;
      delete t.sessions[0].active_completion_hold;
      delete t.sessions[0].active_turns;
      await hub.save(t);
    });
    await hub.withThread('t5', async () => sessions.enqueue(hub, await hub.thread('t5'), lead.name, 'try again', 'user'));
    assert.ok(submits.some(s => s.text.includes('try again')));

    // A refusal during initialization keeps its cause and holds queued work without a follow-up.
    const initLead = agySession('wc-t6-lead', 'lead', {
      init_gate: { state: 'pending', submit_id: 'init-sub-1', turn_id: 'init-turn-1', restart_entry: { id: 'held-restart', text: '[wc:context restart]', source: 'context', restart_context: true } },
    });
    const { hub: hub6, submits: submits6 } = await makeHub({
      ...baseThread('t6', [initLead]), sent: [{ source: 'user', text: 'Previous request' }],
    });
    await hub6.withThread('t6', () => sessions.event(hub6, {
      thread_id: 't6', session: initLead.name, type: 'turn-failed', delivery_id: 'fail-init-1',
      session_instance: initLead.session_instance, pane_generation: 1, account: 'default-gemini',
      native_outcome: 'failed', receipt_turn_id: 'init-turn-1',
      error: 'Antigravity ended the turn after refusing run_command. This kind of turn is not retried automatically',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'not_retried' },
    }));
    await quiet.checkQuiet(hub6);
    const t6 = await hub6.thread('t6');
    const l6 = t6.sessions[0];
    assert.equal(l6.init_gate.state, 'recovering');
    assert.match(l6.init_gate.failure, /after refusing run_command/);
    assert.equal(l6.queue.length, 0);
    assert.ok(l6.init_gate.restart_entry);
    assert.equal(submits6.length, 0);
    assert.equal(t6.cards.some(c => c.title === "The lead's turn failed"), false);
    assert.equal(t6.cards.some(c => c.reason === 'initialization_recovery'), false);
    assert.equal(l6._stall.reason, 'startup');
    assert.match(l6._stall.detail.error, /after refusing run_command\. This kind of turn is not retried automatically/);
    const restartCard = t6.cards.find(c => c.reason === 'lead_restart');
    assert.equal(restartCard.session, l6.name);
  }

  // 6. Non-refusal native comparison verifier failure (e.g. missingReport on Codex) still directs starter to comparison recovery; Kimi recoverable refusal retries
  {
    const lead = agySession('wc-t7-lead', 'lead', { turn_ended: true });
    const codexVerifier = {
      name: 'wc-t7-ver', role: 'verifier', cli: 'codex', provider: 'gpt', account: 'work1',
      transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'steer', 'interrupt'], versionString: '0.178.0' },
      live: true, ready: true, status: 'ready', turn_ended: false, queue: [],
      started_by: lead.name, owes_reply: true, attempt_id: 'att-v7',
      comparison_report: { round_id: 'round-7', slot: 1 }, _native_verifier_turn: 'v7-turn-1',
      session_instance: 'inst-v7', pane_generation: 1,
      _lead_input_enrollment: { session: 'wc-t7-ver', session_instance: 'inst-v7', pane_generation: 1, state: 'committed', id: 'inst-v7', protocol: 1, account: 'work1' },
    };
    const kimiHelper = {
      name: 'wc-t7-kimi', role: 'sub-lead', cli: 'kimi', provider: 'kimi', account: 'default-kimi',
      transport: 'native', native_runtime: { version: 1, capabilities: ['submit', 'interrupt', 'answer'], versionString: '2.10.1' },
      live: true, ready: true, status: 'ready', turn_ended: false, queue: [],
      started_by: lead.name, owes_reply: true,
      session_instance: 'inst-k7', pane_generation: 1,
      _lead_input_enrollment: { session: 'wc-t7-kimi', session_instance: 'inst-k7', pane_generation: 1, state: 'committed', id: 'inst-k7', protocol: 1, account: 'default-kimi' },
    };
    const { hub, submits } = await makeHub(baseThread('t7', [lead, codexVerifier, kimiHelper]));

    await hub.withThread('t7', () => sessions.event(hub, {
      thread_id: 't7', session: codexVerifier.name, type: 'turn-failed', delivery_id: 'fail-v7',
      session_instance: codexVerifier.session_instance, pane_generation: 1, account: 'work1',
      native_outcome: 'failed', native_missing_report: true, receipt_turn_id: 'v7-turn-1',
      error: 'No verified final answer for this assignment',
    }));
    const vNotice = submits.find(s => s.text.includes(codexVerifier.name));
    assert.ok(vNotice);
    assert.match(vNotice.text, /No verified final answer for this assignment/);
    assert.match(vNotice.text, /comparison recovery procedure/);
    assert.match(vNotice.text, /round round-7 slot 1 attempt att-v7/);

    await hub.withThread('t7', () => sessions.event(hub, {
      thread_id: 't7', session: kimiHelper.name, type: 'turn-ended', delivery_id: 'kimi-ref-1',
      session_instance: kimiHelper.session_instance, pane_generation: 1, account: 'default-kimi',
      native_outcome: 'completed', receipt_turn_id: 'k7-turn-1',
      native_refusal: { tool: 'run_command', declined: false, outcome: 'recoverable', attempt: 1, tools: ['wheelchair_snapshot'] },
    }));
    const kimiRetry = submits.find(s => s.text.includes('run_command is not available'));
    assert.ok(kimiRetry);
    assert.match(kimiRetry.text, /wheelchair_snapshot/);
  }
});

test('slow native Windows copy and server join the hub retry', { timeout: 45000 }, async t => {
  const connector = require('../../connectors').machine('agy');
  t.mock.method(connector.native, 'roleInput', () => '[wc:role] Fixture role.');
  require('../../machine/test/fixtures/win/wslpath-standin');
  let releaseCopy, enteredCopy, copyWaiting = false;
  const copyGate = new Promise(resolve => { releaseCopy = resolve; });
  enteredCopy = () => { copyWaiting = true; };
  let starts = 0;
  const ctx = await setupRealMachine({
    installedDefault: true,
    beforeViewerStart: async ({ root, project, instance }) => {
      const mount = path.join(root, 'mnt'), proc = path.join(root, 'proc'), etc = path.join(root, 'etc');
      const write = async (p, data) => { await fs.mkdir(path.dirname(p), { recursive: true }); await fs.writeFile(p, data); };
      await write(path.join(proc, 'sys/kernel/osrelease'), 'microsoft');
      await write(path.join(proc, 'sys/fs/binfmt_misc/WSLInterop'), 'enabled\n');
      await write(path.join(etc, 'wsl.conf'), `[automount]\nroot = ${mount}\n`);
      for (const [src, dest] of [['powershell.exe', 'c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'], ['git.exe', 'c/tools/git.exe']]) {
        const target = path.join(mount, dest); await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.copyFile(path.join(__dirname, '../../machine/test/fixtures/win', src), target); await fs.chmod(target, 0o755);
      }
      const exe = path.join(mount, 'c/tools/tool.exe'); await write(exe, ''); await fs.chmod(exe, 0o755);
      await fs.writeFile(path.join(project, '.mcp.json'), JSON.stringify({ mcpServers: { windows: { command: exe, args: ['serve'] } } }));
      require('node:child_process').execFileSync('git', ['-C', project, 'add', '.mcp.json']);
      require('node:child_process').execFileSync('git', ['-C', project, 'commit', '-m', 'add Windows fixture']);
      require('node:child_process').execFileSync('git', ['-C', project, 'push', 'origin', 'main']);
      const { createWinEnv } = require('../../machine/lib/win-env');
      const { WinBridge } = require('../../machine/lib/win');
      const winEnv = createWinEnv({ mount, env: { ...process.env, WC_FAKE_MOUNT: mount, WC_FAKE_LOCALAPPDATA: 'C:\\Users\\Test', WC_FAKE_GIT_PATH: 'C:\\tools\\git.exe' } });
      instance.win = new WinBridge(instance, { procRoot: proc, etcRoot: etc, winEnv, apps: { killSession: async () => ({ wasRunning: false, copyKeys: [] }) } });
      const before = instance.win.beforeLaunch.bind(instance.win);
      instance.win.beforeLaunch = (session, options) => before(session, { ...options, timeoutMs: 5000 });
      const create = instance.win.create.bind(instance.win);
      instance.win.create = async (...args) => { enteredCopy(); await copyGate; return create(...args); };
      const start = instance.start.bind(instance);
      instance.start = (...args) => { starts++; return start(...args); };
      const acpLog = path.join(root, 'slow-acp');
      await fs.writeFile(path.join(root, 'bin', 'agy'), `#!${process.execPath}
const fs = require('node:fs');
if (process.argv[2] === '--version') { console.log('Antigravity 1.6.4'); process.exit(); }
if (process.argv[2] === 'models') { console.log('gemini-4-neon\\tFixture model'); process.exit(); }
if (process.argv[2] !== 'acp') process.exit(1);
const send = message => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));
fs.appendFileSync(${JSON.stringify(acpLog)}, 'runner\\n');
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method } = JSON.parse(line);
  if (method === 'initialize') return send({ id, result: { protocolVersion: 1 } });
  if (method === 'session/new') {
    fs.appendFileSync(${JSON.stringify(acpLog)}, 'server-wait\\n');
    const timer = setInterval(() => { if (!fs.existsSync(${JSON.stringify(acpLog + '-release')})) return; clearInterval(timer); send({ id, result: { sessionId: 'fixture', models: { currentModelId: 'gemini-4-neon-low' } } }); }, 10);
  }
  if (method === 'session/prompt') { fs.appendFileSync(${JSON.stringify(acpLog)}, 'role\\n'); send({ id, result: { stopReason: 'end_turn' } }); }
});
`, { mode: 0o755 });
      const preload = path.join(root, 'short-start-timeout.js');
      await fs.writeFile(preload, `const http = require('node:http'); const request = http.request; http.request = function(url, options, ...rest) { if (options?.timeout === 60000) options.timeout = 1500; return request.call(this, url, options, ...rest); };`);
      return { env: { NODE_OPTIONS: `--require=${preload}` } };
    },
  });
  ctx.instance.config.hub_url = ctx.server.url;
  try {
    assert.equal((await api(ctx, '/settings/models', { method: 'PUT', body: { provider: 'gemini', slot: 'heavy', model: 'gemini-4-neon', effort: 'low' } })).status, 200);
    assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT', body: { permission_mode: 'bypass' } })).status, 200);
    const made = api(ctx, '/threads', { method: 'POST', body: { project: ctx.project, cli: 'agy' } });
    await until(() => copyWaiting, 'Windows copy started');
    await delay(800);
    assert.equal(starts, 1);
    releaseCopy();
    const log = path.join(ctx.root, 'slow-acp');
    await until(async () => (await fs.readFile(log, 'utf8').catch(() => '')).includes('server-wait'), 'server waiting');
    await until(() => starts === 2, 'hub retry reached machine');
    await fs.writeFile(log + '-release', '');
    const response = await made;
    assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(response.body.sessions[0].transport, 'native');
    await until(async () => (await fs.readFile(log, 'utf8')).includes('role'), 'role message');
    assert.deepEqual((await fs.readFile(log, 'utf8')).trim().split('\n'), ['runner', 'server-wait', 'role']);
    assert.equal(starts, 2);
    assert.equal(ctx.instance.nativeOwners.owners.size, 1);
  } finally {
    releaseCopy();
    await fs.writeFile(path.join(ctx.root, 'slow-acp-release'), '');
    try { for (const owner of ctx.instance.nativeOwners.owners.values()) await until(() => ctx.instance.nativeOwners.stop(owner.launch), 'runner exited'); }
    finally { await ctx.close(); }
  }
});

test('restart settles an actual native lead whose start reply was lost or answered 500', async t => {
  for (const mode of ['lost', '500']) await t.test(mode, async t => {
    const connector = require('../../connectors').machine('codex');
    t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
    const ctx = await setupRealMachine({
      installedDefault: true,
      beforeViewerStart: async ({ root }) => {
        await fs.writeFile(path.join(root, 'bin', 'codex'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(1);
const send = value => console.log(JSON.stringify(value));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') send({ id, result: {} });
  if (method === 'configRequirements/read') send({ id, result: { requirements: null } });
  if (method === 'config/read') send({ id, result: { config: { features: { hooks: false } } } });
  if (method === 'hooks/list') send({ id, result: { data: [] } });
  if (method === 'account/rateLimits/read') send({ id, result: { rateLimits: { limitId: 'codex', primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: Math.floor(Date.now() / 1000) + 300 } } } });
  if (method === 'thread/start') send({ id, result: { thread: { id: 'fake-thread' }, model: params.model, cwd: process.cwd(), approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } } });
  if (method === 'turn/start') {
    const turn = { id: 'fake-turn', status: 'inProgress' };
    send({ method: 'turn/started', params: { threadId: 'fake-thread', turn } });
    send({ id, result: { turn } });
    turn.status = 'completed';
    send({ method: 'turn/completed', params: { threadId: 'fake-thread', turn } });
  }
});
`, { mode: 0o755 });
      },
    });
    await ctx.server.stop();
    const { Hub } = require('../app/hub');
    const threads = require('../app/threads');
    const sessions = require('../app/sessions');
    const hub = new Hub({ stateDir: ctx.state, root: path.resolve(__dirname, '../..') });
    await hub.state.init();
    t.after(async () => { await hub.close(); await ctx.close(); });
    const record = threads.emptyThread({ project: ctx.project, machine: 'hub' });
    Object.assign(record, { cli: 'codex', provider: 'gpt' });
    await hub.save(record);
    const call = hub.call.bind(hub);
    const start = ctx.instance.start.bind(ctx.instance);
    let lose = true;
    ctx.instance.start = async input => {
      const result = await start(input);
      if (lose && mode === '500' && input.role === 'lead') throw new Error('start answered 500');
      return result;
    };
    hub.call = async (machine, route, method, body, timeout) => {
      const result = await call(machine, route, method, body, timeout);
      if (lose && mode === 'lost' && route === '/v1/sessions' && method === 'POST' && body.role === 'lead') throw new Error('start reply lost');
      return result;
    };
    await assert.rejects(sessions.startSession(hub, record, { role: 'lead', cli: 'codex' }));
    let saved = await hub.thread(record.id);
    const old = saved.sessions[0];
    assert.equal(old.start_unconfirmed, true);
    const machineLead = ctx.instance.sessions[old.name];
    assert.equal(machineLead.status !== 'stopped', true);
    const kept = path.join(machineLead.worktree, 'uncommitted-work.txt');
    await fs.writeFile(kept, 'keep this work');
    lose = false;
    const replacement = await threads.restartLead(hub, record.id);
    saved = await hub.thread(record.id);
    assert.equal(saved.sessions[0].start_unconfirmed, undefined);
    assert.equal(ctx.instance.sessions[old.name].status, 'stopped');
    assert.equal(replacement.live, true);
    assert.equal(saved.worktree, machineLead.worktree);
    assert.equal(saved.branch, machineLead.branch);
    assert.equal(await fs.readFile(kept, 'utf8'), 'keep this work');
    assert.deepEqual(Object.values(ctx.instance.sessions).filter(session => session.thread_id === record.id && session.status !== 'stopped').map(session => session.name), [replacement.name]);
  });
});

function terminalCodex(t, connector, machine) {
  // The terminal process is a stand-in: supply the rollout evidence a real Codex writes.
  t.mock.method(connector, 'leadInputEvidence', async (_session, receipt) => ({ disposition: 'accepted', turn_id: 'fixture-' + receipt.id, turn_state: 'active' }));
  t.mock.method(connector, 'leadInputTurn', async (_session, _pane, state) => ({ turn_id: state.turn_id, turn_state: 'ended' }));
  t.mock.method(connector, 'onTurnEnded', async () => ({}));
  t.mock.method(connector, 'leadInputBoundary', async pane => ({ fixture: pane.name }));
  t.mock.method(connector, 'leadInputCompletion', async (_session, event) => ({ disposition: 'terminal', turn_id: event.turn_id }));
  const tmux = machine.tmux.bind(machine);
  machine.tmux = (args, options) => {
    const result = tmux(args, options);
    if (args[0] === 'capture-pane') result.stdout = result.stdout
      .replace('bypass permissions on', 'permissions: read-only').replace('❯', '›')
      .replace(/› *\n$/, '› Ask Codex to do anything\n');
    return result;
  };
  const completed = new Set();
  return async (pane, { startup = false } = {}) => {
    if (!pane || pane.transport === 'native') return;
    if (pane.status === 'starting') await machine.checkReady(pane);
    const receipt = Object.values(pane.lead_input?.receipts || {}).find(r =>
      r.disposition === 'accepted' && r.turn_id && !completed.has(r.turn_id));
    const turn = receipt?.turn_id || (startup && pane.status === 'ready' ? 'startup-' + pane.name : null);
    if (!turn || completed.has(turn)) return;
    completed.add(turn);
    await machine.hook(pane.name, { type: 'turn-ended', source_id: turn, turn_id: turn });
  };
}

async function switchFixture(t, { group = false } = {}) {
  const connector = require('../../connectors').machine('codex');
  t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const ctx = await setupRealMachine({ installedDefault: true, beforeViewerStart: async ({ root }) => {
    await fs.writeFile(path.join(root, 'bin', 'codex'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(1);
const send = value => console.log(JSON.stringify(value));
const threadId = require('node:crypto').randomUUID();
const output = ${JSON.stringify(path.join(root, 'mapper-result'))};
let nextTurn = 0;
let toolTurn;
function complete(turn) {
  send({ method: 'item/completed', params: { threadId, turnId: turn.id,
    item: { id: turn.id + '-answer', type: 'agentMessage', phase: 'final_answer', text: 'Fixture done.' } } });
  send({ method: 'turn/completed', params: { threadId, turn: { ...turn, status: 'completed' } } });
}
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
 const {id,method,params,result} = JSON.parse(line);
 if (id === 'mapper' || id === 'read-plan') {
   require('node:fs').writeFileSync(output + '-' + id, JSON.stringify(result));
   complete(toolTurn);
 }
 if (method === 'initialize') send({id,result:{}});
 if (method === 'configRequirements/read') send({id,result:{requirements:null}});
 if (method === 'config/read') send({id,result:{config:{features:{hooks:false}}}});
 if (method === 'hooks/list') send({id,result:{data:[]}});
 if (method === 'account/rateLimits/read') send({id,result:{rateLimits:{limitId:'codex',primary:{usedPercent:0,windowDurationMins:300,resetsAt:Math.floor(Date.now()/1000)+300}}}});
 if (method === 'thread/start') send({id,result:{thread:{id:threadId},model:params.model,cwd:process.cwd(),approvalPolicy:'never',sandbox:{type:params.sandbox === 'read-only' ? 'readOnly' : 'dangerFullAccess'}}});
 if (method === 'turn/start') {
   const turn = { id: 'turn-' + ++nextTurn, status: 'inProgress' };
   send({ method: 'turn/started', params: { threadId, turn } });
   send({ id, result: { turn } });
   const text = params.input[0].text;
   const call = (id, tool, args) => {
     toolTurn = turn;
     send({ id, method: 'item/tool/call', params: { threadId, turnId: turn.id, callId: id, tool, arguments: args } });
   };
   if (text.startsWith('Start the fixture mapper.')) return call('mapper', 'wheelchair_session_start',
     { role: 'mapper', attempt: 'fixture-mapper', title: 'Read the plan', brief: 'Read the fixture plan.' });
   if (text.includes('[wc:role] Role: mapper') && text.includes('Read the fixture plan.'))
     return call('read-plan', 'wheelchair_read_document', { file: 'docs/plans/fixture/IDEA.md' });
   complete(turn);
 }
});
`, { mode: 0o755 });

  } });
  const project = group ? await require('../../test-support/native-planning').group(ctx, 'hub', { enrollMembers: false }) : ctx.project;
  await ctx.server.stop();
  const { Hub, handle } = require('../app/hub');
  const { createServer } = require('node:http');
  const { once } = require('node:events');
  const { closeHttpServer } = require('../../test-support/http-teardown');
  const hub = new Hub({ stateDir: ctx.state, root: path.resolve(__dirname, '../..') });
  await hub.state.init();
  const eventErrors = [];
  // Connect the machine's durable callbacks to the in-process hub under test.
  const callbacks = createServer(async (request, response) => {
    try {
      await handle(hub, request, response, new URL(request.url, 'http://localhost'), await hub.authenticatesMachine(request));
    } catch (error) {
      if (!error.status) eventErrors.push(error);
      response.writeHead(error.status || 500, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: error.message }));
    }
  });
  callbacks.listen(0, '127.0.0.1');
  await once(callbacks, 'listening');
  ctx.instance.config.hub_url = `http://127.0.0.1:${callbacks.address().port}/wheelchair`;
  t.after(async () => {
    try {
      for (const owner of ctx.instance.nativeOwners.owners.values()) await ctx.instance.nativeOwners.stop(owner.launch);
      await hub.close();
    } finally {
      await closeHttpServer(callbacks);
      await ctx.close();
    }
  });
  const finishTerminalTurn = terminalCodex(t, connector, ctx.instance);
  async function setSwitch(transport) {
    const response = await fetch(ctx.instance.config.hub_url + '/api/machines/hub/agent-transport', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ transport }),
    });
    assert.equal(response.status, 200, await response.text());
  }
  return { ctx, hub, project, setSwitch, finishTerminalTurn, eventErrors };
}

test('live and gated restarts follow the real machine switch in both directions', { timeout: 45000 }, async t => {
  const { ctx, hub, setSwitch, finishTerminalTurn, eventErrors } = await switchFixture(t);
  const record = require('../app/threads').emptyThread({ project: ctx.project, machine: 'hub' });
  Object.assign(record, { cli: 'codex', provider: 'gpt' });
  await hub.save(record);
  const lead = await require('../app/sessions').startSession(hub, record, { role: 'lead', cli: 'codex' });
  assert.equal(lead.transport, 'native');
  const save = hub.save.bind(hub);
  let switchedBeforeStop = false;
  hub.save = async (thread, ...options) => {
    const result = await save(thread, ...options);
    if (!switchedBeforeStop && thread._live_restart?.phase === 'stop_intent') {
      switchedBeforeStop = true;
      const fresh = await hub.thread(record.id);
      const source = fresh.sessions.find(item => item.name === lead.name);
      source.queue.push(
        { id: 'uncertain', source: 'user', text: 'Uncertain', submit_id: 'unresolved', _lead_input: { id: 'unresolved', protocol: 'enrolled', session: lead.name, state: 'possible_dispatch' } },
        { id: 'unsent', source: 'user', text: 'Unsent' },
      );
      fresh.queues[source.name] = source.queue;
      await save(fresh);
      await setSwitch('terminal');
    }
    return result;
  };
  const restart = require('../app/live-restart');
  await restart.startOrReplay(hub, record.id, { expected_lead: lead.name, attempt_id: 'switch-off' });
  const outcome = await until(async () => {
    await restart.reconcileThread(hub, record.id);
    const result = restart.latestOutcome(await hub.thread(record.id));
    return result?.state !== 'pending' && result;
  }, 'live restart did not settle');
  assert.equal(outcome.state, 'succeeded', JSON.stringify(outcome));
  assert.equal(switchedBeforeStop, true);
  let saved = await hub.thread(record.id);
  assert.notEqual(saved.sessions.find(item => item.name === outcome.replacement).transport, 'native');
  const oldQueue = saved.sessions.find(item => item.name === lead.name).queue;
  const newQueue = saved.sessions.find(item => item.name === outcome.replacement).queue;
  assert.equal(oldQueue.filter(item => item.id === 'uncertain').length, 1);
  assert.equal(newQueue.some(item => item.id === 'uncertain'), false);
  assert.equal([...newQueue, ...(saved.sent || []).filter(item => item.session === outcome.replacement)].filter(item => item.id === 'unsent').length, 1);
  const planDir = path.join(saved.worktree, 'docs', 'plans', 'fixture');
  await fs.mkdir(planDir, { recursive: true });
  await fs.writeFile(path.join(planDir, 'IDEA.md'), '# Fixture\n');
  await fs.writeFile(path.join(planDir, 'PLAN.md'), '---\nslug: fixture\nstatus: planning\n---\n');
  const git = require('node:child_process').execFileSync;
  git('git', ['-C', saved.worktree, 'add', 'docs/plans/fixture']);
  git('git', ['-C', saved.worktree, 'commit', '-m', 'Fixture plan']);
  saved.slug = 'fixture';
  await hub.save(saved);
  await setSwitch('native');
  await restart.startOrReplay(hub, record.id, { expected_lead: outcome.replacement, attempt_id: 'switch-on' });
  const back = await until(async () => {
    await restart.reconcileThread(hub, record.id);
    const result = restart.latestOutcome(await hub.thread(record.id));
    return result?.state !== 'pending' && result;
  }, 'native restart did not settle');
  assert.equal(back.state, 'succeeded', JSON.stringify(back));
  saved = await hub.thread(record.id);
  assert.equal(saved.sessions.find(item => item.name === back.replacement).transport, 'native');
  const helper = await require('../app/sessions').startSession(hub, saved, { role: 'mapper', cli: 'codex', started_by: back.replacement, worktree: saved.worktree, branch: saved.branch, brief: 'Inspect the fixture.' });
  assert.equal(helper.transport, 'native');

  const succession = require('../app/succession');
  async function gatedLaunch(threadId, leadName, attempt) {
    await hub.withCoordinatedThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      thread.active_lead = leadName;
      await hub.save(thread);
      await succession.requestGatedRestart(hub, thread, thread.sessions.find(item => item.name === leadName), { by: 'user', attemptId: attempt });
    });
    return until(async () => {
      await succession.reconcileGated(hub, threadId);
      const thread = await hub.thread(threadId);
      const op = thread._gated_restart;
      assert.notEqual(op?.request?.state, 'failed', op?.request?.error);
      const pane = ctx.instance.sessions[op?.name];
      await finishTerminalTurn(pane);
      return op?.request?.state === 'succeeded' && pane;
    }, 'gated replacement did not finish');
  }
  await setSwitch('terminal');
  const gatedTerminal = await gatedLaunch(record.id, back.replacement, 'gated-off');
  assert.notEqual(gatedTerminal.transport, 'native');

  const terminalThread = require('../app/threads').emptyThread({ project: ctx.project, machine: 'hub' });
  Object.assign(terminalThread, { cli: 'codex', provider: 'gpt' });
  await hub.save(terminalThread);
  const terminalLead = await require('../app/sessions').startSession(hub, terminalThread, { role: 'lead', cli: 'codex' });
  assert.notEqual(terminalLead.transport, 'native');
  await setSwitch('native');
  const gatedNative = await gatedLaunch(terminalThread.id, terminalLead.name, 'gated-on');
  assert.equal(gatedNative.transport, 'native');
  assert.deepEqual(eventErrors, []);

});

async function handoverAccount({ ctx, hub }) {
  const id = 'fixture-codex-two';
  const account = path.join(ctx.root, 'home', '.wheelchair', 'accounts', id);
  await fs.mkdir(account, { recursive: true });
  await fs.writeFile(path.join(account, 'wheelchair-account.json'), JSON.stringify({ id, cli: 'codex' }));
  const status = await hub.call('hub', '/v1/status', 'GET');
  assert.equal(status.accounts.find(item => item.id === id)?.logged_in, true);
  await require('../app/settings').update(hub, config => {
    config.accounts.push({ id, provider: 'gpt', name: 'Second Codex', plan: 'unknown', weight: 1 });
  });
  require('../app/usage').clearCache(hub);
  return id;

}

async function switchLead({ ctx, hub, project, setSwitch, finishTerminalTurn }, transport) {
  const sessions = require('../app/sessions');
  await setSwitch(transport);
  await require('../app/settings').update(hub, config => { config.lead_order = ['gpt', 'any']; });
  const record = await require('../app/threads').createThread(hub, {
    project, machine: 'hub', title: 'Switch fixture', _throw_start_error: true,
  });
  const lead = record.sessions[0];
  assert.equal(lead.cli, 'codex');
  assert.equal(lead.transport === 'native', transport === 'native');
  await hub.withCoordinatedThread(record.id, async () => {
    const fresh = await hub.thread(record.id);
    assert.ok(fresh.worktree);
    fresh.active_lead = lead.name;
    await sessions.enqueue(hub, fresh, lead.name, 'Settle the starting lead.', 'user', true, { deliver: false });
  });
  await until(async () => {
    await finishTerminalTurn(ctx.instance.sessions[lead.name], { startup: true });
    await hub.retryQueues();
    const fresh = await hub.thread(record.id);
    const source = fresh.sessions.find(item => item.name === lead.name);
    return source.turn_ended && !source.queue.length;
  }, 'predecessor did not complete its first turn');

  return lead;
}

async function reserveHandover({ hub }, lead, text = 'Work for the successor.') {
  const sessions = require('../app/sessions');
  const succession = require('../app/succession');
  const usage = require('../app/usage');
  const now = Date.now();
  await usage.record(hub, { account: lead.account, provider: lead.provider, at: new Date(now).toISOString(),
    week: { used: 99, resets_at: new Date(now + 3600000).toISOString() } });
  return hub.withCoordinatedThread(lead.thread_id, async () => {
    const fresh = await hub.thread(lead.thread_id);
    const source = fresh.sessions.find(item => item.name === lead.name);
    assert.ok(fresh.worktree);
    await sessions.enqueue(hub, fresh, lead.name, text, 'user', false, { deliver: false });
    assert.equal(await succession.tryReserve(hub, fresh, source, { queueDeliverable: true, coordinated: true }), true);
    return fresh;
  });
}

async function finishHandover(f, lead) {
  const { ctx, hub, finishTerminalTurn } = f;
  const succession = require('../app/succession');
  const saved = await until(async () => {
    const fresh = await hub.thread(lead.thread_id);
    const op = fresh._succession;
    assert.notEqual(op.decision, 'aborted', op.abort_reason);
    await finishTerminalTurn(ctx.instance.sessions[op.candidate]);
    await succession.reconcile(hub, lead.thread_id, op.attempt_id);
    return op.predecessor_stopped_at && fresh.sessions.find(item => item.name === op.candidate)?.init_gate?.state === 'open' && fresh;
  }, 'handover did not activate the successor and stop the predecessor');
  assert.equal(saved.active_lead, saved._succession.candidate);
  assert.equal(saved.sessions.find(item => item.name === lead.name).live, false);
  assert.equal(ctx.instance.sessions[lead.name].status, 'stopped');
  assert.deepEqual(f.eventErrors, []);
  return saved;
}

test('handover follows the real machine switch from native to terminal', { timeout: 45000 }, async t => {
  const f = await switchFixture(t);
  const { ctx } = f;
  const lead = await switchLead(f, 'native');
  const account = await handoverAccount(f);
  const requests = [];
  const startNamed = ctx.instance.startNamed.bind(ctx.instance);
  t.mock.method(ctx.instance, 'startNamed', (input, ...args) => {
    if (input.idle_start) requests.push({ name: input.name, worktree: input.worktree, required: input.required_native_protocol });
    return startNamed(input, ...args);
  });

  await f.setSwitch('terminal');
  const reserved = await reserveHandover(f, lead);
  await until(() => requests[0], 'machine did not receive handover start');
  assert.equal(requests[0].worktree, reserved.worktree);
  assert.equal(requests[0].required, undefined);
  const saved = await finishHandover(f, lead);
  const successor = saved.sessions.find(item => item.name === saved.active_lead);
  assert.equal(successor.name, requests[0].name);
  assert.equal(successor.account, account);
  assert.notEqual(successor.transport, 'native');
});

async function fixturePlan(hub, threadId) {
  const saved = await hub.thread(threadId);
  const primary = saved.multi_repo?.repos.find(repo => repo.alias === saved.multi_repo.primary)?.worktree || saved.worktree;
  const planDir = path.join(primary, 'docs', 'plans', 'fixture');
  await fs.mkdir(planDir, { recursive: true });
  await fs.writeFile(path.join(planDir, 'IDEA.md'), '# Fixture idea\n');
  const git = require('node:child_process').execFileSync;
  git('git', ['-C', primary, 'add', 'docs/plans/fixture']);
  git('git', ['-C', primary, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-m', 'Fixture plan']);
  saved.slug = 'fixture';
  await hub.save(saved);
}

test('terminal lead hands over to a native lead whose mapper can read the existing plan', { timeout: 45000 }, async t => {
  const f = await switchFixture(t);
  await require('../app/settings').update(f.hub, config => { config.provider_orders.mapper = ['gpt']; });
  const lead = await switchLead(f, 'terminal');
  await handoverAccount(f);
  await fixturePlan(f.hub, lead.thread_id);
  await f.setSwitch('native');
  const reserved = await reserveHandover(f, lead, 'Start the fixture mapper.');
  const saved = await finishHandover(f, lead);
  const successor = f.ctx.instance.sessions[saved.active_lead];
  assert.equal(successor.transport, 'native');
  assert.equal(successor.native_plan, 'fixture');
  assert.equal(successor.worktree, reserved.worktree);
  const tool = await until(async () => {
    await f.hub.retryQueues();
    return fs.readFile(path.join(f.ctx.root, 'mapper-result-mapper'), 'utf8')
      .then(JSON.parse, error => { if (error.code !== 'ENOENT') throw error; });
  }, 'successor did not call its mapper tool');
  assert.equal(tool.success, true);
  const read = await until(async () => {
    return fs.readFile(path.join(f.ctx.root, 'mapper-result-read-plan'), 'utf8')
      .then(JSON.parse, error => { if (error.code !== 'ENOENT') throw error; });
  }, 'successor did not start a mapper that read the plan');
  assert.equal(read.success, true);
  assert.match(read.contentItems[0].text, /Fixture idea/);
  const mapper = (await f.hub.thread(lead.thread_id)).sessions.find(item => item.role === 'mapper');
  assert.equal(mapper.started_by, successor.name);
  assert.equal(mapper.transport, 'native');
  assert.equal(f.ctx.instance.sessions[mapper.name].native_plan, 'fixture');
});

test('group terminal lead hands over its existing plan to a native lead', { timeout: 45000 }, async t => {
  const f = await switchFixture(t, { group: true });
  const lead = await switchLead(f, 'terminal');
  await handoverAccount(f);
  await fixturePlan(f.hub, lead.thread_id);
  await f.setSwitch('native');
  const reserved = await reserveHandover(f, lead);
  const saved = await finishHandover(f, lead);
  const successor = f.ctx.instance.sessions[saved.active_lead];
  assert.equal(successor.transport, 'native');
  assert.equal(successor.native_plan, 'fixture');
  assert.equal(successor.worktree, reserved.worktree);
  for (const repo of reserved.multi_repo.repos) assert.equal(successor.repos[repo.alias].worktree, repo.worktree);
});

async function liveRestartOutcome(hub, lead, attemptId) {
  const restart = require('../app/live-restart');
  await restart.startOrReplay(hub, lead.thread_id, { expected_lead: lead.name, attempt_id: attemptId });
  return until(async () => {
    await restart.reconcileThread(hub, lead.thread_id);
    const outcome = restart.latestOutcome(await hub.thread(lead.thread_id));
    return outcome?.state !== 'pending' && outcome;
  }, 'live restart did not settle');
}

test('group live restart on the real machine resumes the plan without a terminal', { timeout: 45000 }, async t => {
  const f = await switchFixture(t, { group: true });
  const lead = await switchLead(f, 'terminal');
  await fixturePlan(f.hub, lead.thread_id);
  const source = await f.hub.thread(lead.thread_id);
  await f.setSwitch('native');
  const outcome = await liveRestartOutcome(f.hub, lead, 'group-switch-on');
  assert.equal(outcome.state, 'succeeded', JSON.stringify(outcome));
  const successor = f.ctx.instance.sessions[outcome.replacement];
  assert.equal(successor.transport, 'native');
  assert.equal(successor.native_plan, 'fixture');
  assert.equal(successor.worktree, source.worktree);
  for (const repo of source.multi_repo.repos) assert.equal(successor.repos[repo.alias].worktree, repo.worktree);
  assert.equal(f.ctx.instance.sessions[lead.name].status, 'stopped');
});

for (const kind of ['assistant', 'project lead', 'group project lead']) {
  test(`${kind} live restart follows the real machine switch to native`, { timeout: 45000 }, async t => {
    const f = await switchFixture(t, { group: kind === 'group project lead' });
    const { ctx, hub } = f;
    await f.setSwitch('terminal');
    await require('../app/settings').update(hub, config => {
      config.assistant = 'on';
      config.project_leads = 'on';
      config.provider_orders.assistant = ['gpt'];
      config.provider_orders['project-lead'] = ['gpt'];
      config.saved_dirs.push({ path: ctx.project, machine: 'hub', name: 'Fixture project' });
    });
    let lead;
    if (kind === 'assistant') {
      await require('../app/assistant').change(hub, true);
      const { thread: id } = await require('../app/assistant').status(hub);
      lead = (await hub.thread(id)).sessions[0];
    } else {
      const projectLead = require('../app/project-lead');
      const record = await projectLead.ensure(hub, { machine: 'hub', path: f.project });
      await hub.withThread(record.id, () => projectLead.startLead(hub, record));
      lead = (await hub.thread(record.id)).sessions[0];
    }
    assert.equal(lead.cli, 'codex');
    assert.notEqual(lead.transport, 'native');
    assert.equal(ctx.instance.liveTmux().has(lead.name), true);
    await f.setSwitch('native');
    const outcome = await liveRestartOutcome(hub, lead, 'special-switch-on');
    assert.equal(outcome.state, 'succeeded', JSON.stringify(outcome));
    const successor = ctx.instance.sessions[outcome.replacement];
    assert.equal(successor.transport, 'native');
    assert.equal(Boolean(successor.assistant), kind === 'assistant');
    assert.equal(Boolean(successor.project_lead), kind !== 'assistant');
    assert.equal(ctx.instance.sessions[lead.name].status, 'stopped');
    assert.deepEqual(f.eventErrors, []);
  });
}

test('handover waits for an uncertain receipt and delivers only the unsent message to the successor', { timeout: 45000 }, async t => {
  const f = await switchFixture(t);
  const { hub } = f;
  const lead = await switchLead(f, 'native');
  await handoverAccount(f);
  await f.setSwitch('terminal');
  const sessions = require('../app/sessions');
  const succession = require('../app/succession');
  const usage = require('../app/usage');
  const call = hub.call.bind(hub);
  const uncertain = 'Accepted but the reply was lost.';
  const unsent = 'Deliver this after handover.';
  const submits = [];
  let missingReceipt;
  let canReadReceipt = false;
  t.mock.method(hub, 'call', async (machine, route, method, body, ...args) => {
    if (route.includes('/receipts/') && missingReceipt && route.split('/').includes(missingReceipt) && !canReadReceipt)
      throw Object.assign(new Error('Fixture receipt lookup unavailable'), { status: 503 });
    const response = await call(machine, route, method, body, ...args);
    if (route.endsWith('/submit') && [uncertain, unsent].some(text => body.text?.startsWith(text))) {
      submits.push({ route, text: body.text.split('\n')[0] });
      if (body.text.startsWith(uncertain) && !missingReceipt) {
        assert.equal(response.disposition, 'accepted');
        missingReceipt = body.id;
        throw Object.assign(new Error('Fixture submit reply lost'), { status: 503 });
      }
    }
    return response;
  });

  const ids = await hub.withCoordinatedThread(lead.thread_id, async () => {
    const saved = await hub.thread(lead.thread_id);
    const source = saved.sessions.find(item => item.name === lead.name);
    await sessions.enqueue(hub, saved, lead.name, uncertain, 'user', false, { deliver: false });
    await sessions.enqueue(hub, saved, lead.name, unsent, 'user', false, { deliver: false });
    const ids = source.queue.map(item => item.id);
    await sessions.deliver(hub, saved, source, { skipSuccession: true, coordinated: true });
    assert.ok(missingReceipt);
    assert.equal(source.queue[0].submit_id, missingReceipt);
    assert.ok(require('../app/lead-input').hasUnresolvedDelivery(saved));
    const now = Date.now();
    await usage.record(hub, { account: lead.account, provider: lead.provider, at: new Date(now).toISOString(),
      week: { used: 99, resets_at: new Date(now + 3600000).toISOString() } });
    assert.equal(await succession.tryReserve(hub, saved, source, { queueDeliverable: true, coordinated: true }), false);
    assert.equal(saved._succession, undefined);
    return ids;
  });
  canReadReceipt = true;
  await until(async () => {
    await hub.retryQueues();
    return (await hub.thread(lead.thread_id))._succession;
  }, 'handover did not reserve after the machine receipt was recovered');
  const saved = await finishHandover(f, lead);
  const settled = await until(async () => {
    await f.finishTerminalTurn(f.ctx.instance.sessions[saved.active_lead]);
    await hub.retryQueues();
    const current = await hub.thread(lead.thread_id);
    const successor = current.sessions.find(item => item.name === saved.active_lead);
    return successor.turn_ended && successor.queue.length === 0 && current;
  }, 'successor did not receive the unsent message');
  assert.deepEqual(settled.sent.filter(item => ids.includes(item.queue_id)).map(item => [item.queue_id, item.to]),
    [[ids[0], lead.name], [ids[1], saved.active_lead]]);
  assert.deepEqual(submits, [
    { route: `/v1/lead-input/${lead.name}/submit`, text: uncertain },
    { route: `/v1/lead-input/${saved.active_lead}/submit`, text: unsent },
  ]);
});

for (const mode of ['ordinary start', 'live restart', 'gated restart', 'handover']) {
  test(`${mode} saves the real machine's native settings refusal`, { timeout: 45000 }, async t => {
    const f = await switchFixture(t);
    const { ctx, hub } = f;
    const sessions = require('../app/sessions');
    const succession = require('../app/succession');
    const threads = require('../app/threads');
    let lead;
    let id;
    if (mode === 'ordinary start') {
      const record = threads.emptyThread({ project: ctx.project, machine: 'hub' });
      Object.assign(record, { cli: 'codex', provider: 'gpt' });
      await hub.save(record);
      id = record.id;
    } else {
      lead = await switchLead(f, 'terminal');
      id = lead.thread_id;
      if (mode === 'handover') await handoverAccount(f);
      await f.setSwitch('native');
    }

    // Drop the configured model at the machine's entrance to startNamed. The
    // real Codex connector rejects that configuration before a runner starts.
    const startNamed = ctx.instance.startNamed.bind(ctx.instance);
    const refusals = [];
    const invalid = t.mock.method(ctx.instance, 'startNamed', async (input, name, ...args) => {
      try {
        return await startNamed({ ...input, model: null }, name, ...args);
      } catch (error) {
        refusals.push({ name, code: error.code, status: error.status });
        throw error;
      }
    });

    let attempted;
    if (mode === 'ordinary start') {
      await assert.rejects(hub.withThread(id, async () => sessions.startSession(hub, await hub.thread(id), {
        role: 'lead', cli: 'codex',
      })), { status: 422, code: 'native_settings' });
      attempted = (await hub.thread(id)).sessions[0].name;
    } else if (mode === 'live restart') {
      const outcome = await liveRestartOutcome(hub, lead, 'invalid-live-settings');
      assert.equal(outcome.state, 'failed', JSON.stringify(outcome));
      attempted = outcome.replacement;
    } else if (mode === 'gated restart') {
      await hub.withCoordinatedThread(id, async () => {
        const saved = await hub.thread(id);
        await succession.requestGatedRestart(hub, saved, saved.sessions.find(item => item.name === lead.name), {
          by: 'user', attemptId: 'invalid-gated-settings',
        });
      });
      attempted = await until(async () => {
        await succession.reconcileGated(hub, id);
        const op = (await hub.thread(id))._gated_restart;
        return op.request.state === 'failed' && op.name;
      }, 'gated restart did not settle its refusal');
    } else {
      const reserved = await reserveHandover(f, lead);
      attempted = reserved._succession.candidate;
      await until(async () => {
        await succession.reconcile(hub, id, reserved._succession.attempt_id);
        return (await hub.thread(id))._succession.state === 'aborted';
      }, 'handover did not settle its refusal');
    }
    assert.deepEqual(refusals, [{ name: attempted, code: 'native_settings', status: 422 }]);
    const saved = await hub.thread(id);
    const failed = saved.sessions.find(item => item.name === attempted);
    assert.deepEqual(failed?.start_failure, { code: 'native_settings', status: 422 });
    const report = await require('../app/problem-report').baseReport(hub, { thread: saved }, {
      hubTokens: ['fixture-token'], listThreads: async () => [], machineStatus: async () => ({ status: 200, body: { version: 'abcdef1' } }),
      requestMachine: async (_, payload) => ({ status: 200, body: payload.sources
        ? { known: {}, sources: Object.fromEntries(payload.sources.map(name => [name, { status: 'ok', timed: true, lines: [], dropped: 0 }])) }
        : { known: {}, matches: payload.texts.map(() => []) } }),
    });
    const shown = report.parts.details.split('name: ' + attempted + '\n')[1]?.split('\nSession\n')[0];
    assert.match(shown, /start refused: native_settings\n\s*HTTP status: 422/);
    if (mode === 'handover') {
      assert.equal(saved.active_lead, lead.name);
      assert.equal(ctx.instance.liveTmux().has(lead.name), true);
    }

    invalid.mock.restore();
    if (mode === 'ordinary start') {
      // The ordinary start can reuse its saved reservation when called with it.
      const retried = await hub.withThread(id, async () => {
        const current = await hub.thread(id);
        return sessions.startSession(hub, current, {
          role: 'lead', cli: 'codex', _waiting: current.sessions.find(item => item.name === attempted),
        });
      });
      assert.equal(retried.name, attempted);
      assert.equal(retried.transport, 'native');
      assert.equal((await hub.thread(id)).sessions.find(item => item.name === attempted).start_failure, undefined);
    }
  });
}

test('native Antigravity queues messages through compaction and preserves a reply if the agent dies', { timeout: 90000 }, async t => {
  for (const mode of ['finish', 'die']) await t.test(mode, { timeout: 45000 }, async t => {
    const connector = require('../../connectors').machine('agy');
    t.mock.method(connector.native, 'roleInput', () => '[wc:role] Fixture startup.');
    let fixtureRoot;
    t.mock.method(connector, 'findTranscript', session => session.agy_conversation_id
      ? path.join(fixtureRoot, 'transcripts', session.agy_conversation_id + '.jsonl') : null);
    const ctx = await setupRealMachine({ installedDefault: true, beforeViewerStart: async ({ root }) => {
      fixtureRoot = root;
      await fs.mkdir(path.join(root, 'transcripts'));
      const log = path.join(root, 'compaction-inputs');
      await fs.writeFile(path.join(root, 'bin', 'agy'), `#!${process.execPath}
const fs = require('node:fs'), crypto = require('node:crypto');
if (process.argv[2] === '--version') { console.log('Antigravity 1.6.4'); process.exit(); }
if (process.argv[2] === 'models') { console.log('gemini-4-neon\\tFixture model'); process.exit(); }
if (process.argv[2] !== 'acp') process.exit(1);
const send = value => console.log(JSON.stringify({ jsonrpc: '2.0', ...value }));
const sid = crypto.randomUUID(), transcript = ${JSON.stringify(path.join(root, 'transcripts'))} + '/' + sid + '.jsonl';
const record = (type, content) => fs.appendFileSync(transcript, JSON.stringify({ type, content, timestamp: new Date().toISOString() }) + '\\n');
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
 const { id, method, params } = JSON.parse(line);
 if (method === 'initialize') return send({ id, result: { protocolVersion: 1 } });
 if (method === 'session/new') return send({ id, result: { sessionId: sid, models: { currentModelId: 'gemini-4-neon-low' } } });
 if (method !== 'session/prompt') return;
 const text = params.prompt[0].text;
 fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ sid, text }) + '\\n');
 record('USER_INPUT', '<USER_REQUEST>\\n' + text + '\\n</USER_REQUEST>');
 if (text === '/compact') {
   record('CHECKPOINT', 'done'); fs.writeFileSync(${JSON.stringify(log + '-compacting')}, 'yes');
   const timer = setInterval(() => { if (!fs.existsSync(${JSON.stringify(log + '-release')})) return; clearInterval(timer);
     if (${JSON.stringify(mode)} === 'die') return process.exit(3);
     send({ id, result: { stopReason: 'end_turn' } }); }, 10);
   return;
 }
 const first = text.startsWith('first input');
 const answer = first ? 'first reply' : text.startsWith('queued input') ? 'queued reply' : 'ready';
 record('PLANNER_RESPONSE', answer);
 send({ method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: answer } } } });
 if (first) send({ method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'usage_update', used: 100000 } } });
 else send({ method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'usage_update', used: 10 } } });
 send({ id, result: { stopReason: 'end_turn' } });
});
`, { mode: 0o755 });
    } });
    ctx.instance.config.hub_url = ctx.server.url;
    const chat = async id => (await api(ctx, '/threads/' + id + '/chat')).body;
    const log = path.join(ctx.root, 'compaction-inputs');
    const inputs = async () => (await fs.readFile(log, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(JSON.parse);
    try {
      assert.equal((await api(ctx, '/settings/models', { method: 'PUT', body: { provider: 'gemini', slot: 'heavy', model: 'gemini-4-neon', effort: 'low' } })).status, 200);
      assert.equal((await api(ctx, '/settings/preferences', { method: 'PUT', body: { compaction_limits: { gemini: 100000 } } })).status, 200);
      const made = await api(ctx, '/threads', { method: 'POST', body: { project: ctx.project, cli: 'agy' } });
      assert.equal(made.body.sessions?.[0]?.transport, 'native', JSON.stringify(made.body));
      const id = made.body.id, lead = made.body.sessions[0];
      await until(async () => (await chat(id)).thread.sessions.find(s => s.name === lead.name)?.turn_ended, 'initial turn');
      assert.equal((await api(ctx, '/threads/' + id + '/messages', { method: 'POST', body: { text: 'first input', client_id: 'first', intent: 'next' } })).status, 202);
      await until(() => fs.access(log + '-compacting').then(() => true, () => false), 'compaction started');
      const owner = ctx.instance.nativeOwners.owners.get(lead.name);
      assert.equal((await ctx.instance.nativeOwners.inspect(owner.launch)).work, 'active');
      if (mode === 'finish') {
        assert.equal((await api(ctx, '/threads/' + id + '/messages', { method: 'POST', body: { text: 'queued input', client_id: 'queued', intent: 'next' } })).status, 202);
        assert.equal((await inputs()).filter(row => row.text.startsWith('queued input')).length, 0);
      }
      await fs.writeFile(log + '-release', '');
      if (mode === 'finish') {
        await until(async () => (await chat(id)).items.some(item => item.type === 'assistant' && item.text === 'queued reply'), 'queued answer');
        assert.equal((await inputs()).filter(row => row.text.startsWith('queued input')).length, 1);
      } else {
        await until(() => ctx.instance.nativeOwners.owners.get(lead.name)?.stopped, 'agent death');
        const before = await until(async () => { const c = await chat(id); return c.items.some(item => item.type === 'assistant' && item.text === 'first reply') && c; }, 'reply after death');
        assert.ok(before.items.some(item => item.type === 'human' && item.text === 'first input'));
        await until(async () => !(await chat(id)).thread.sessions.find(s => s.name === lead.name)?.live, 'lead marked stopped');
        const restarted = await api(ctx, '/threads/' + id + '/restart', { method: 'POST', body: {} });
        assert.ok([200, 201, 202].includes(restarted.status), JSON.stringify(restarted.body));
        await until(async () => new Set((await inputs()).map(row => row.sid)).size === 2, 'replacement started');
        assert.equal((await inputs()).filter(row => row.text.startsWith('first input')).length, 1);
        assert.ok((await chat(id)).items.some(item => item.type === 'assistant' && item.text === 'first reply'));
      }
      const output = await chat(id);
      assert.ok(!output.items.some(item => String(item.text || '').includes('/compact')));
    } finally { await fs.writeFile(log + '-release', '').catch(() => {}); await ctx.close(); }
  });
});
