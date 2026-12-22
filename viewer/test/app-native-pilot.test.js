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

for (const children of [false, true]) test('scratch thread creates a native lead with ' + (children ? 'native' : 'legacy') + ' children', { timeout: 90000 }, async t => {
  const connector = require('../../connectors').machine('codex');
  t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const priorHome = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  t.after(() => { if (priorHome !== undefined) process.env.CODEX_HOME = priorHome; });
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    instance.options.nativePilotProject = project;
    instance.options.nativeRequired = children;
    if (children) Object.assign(instance.options, { nativePilotChildren: true, nativePilotDocuments: '@thread' });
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
    hubUrl: ctx.server.url, nativePilotProject: children ? [otherProject, ctx.project] : ctx.project, pasteLandTimeoutMs: 500, pasteStableMs: 0, pastePollMs: 10,
  });
  await replacementMachine.listen();
  current = replacementMachine;
  assert.equal(replacementMachine.sessions[lead.name].transport, 'native');
  assert.equal(replacementMachine.sessions[lead.name].native_runtime.required === true, children);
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
  current.options.nativePilotChildren = children;
  if (children) {
    current.options.nativePilotDocuments = '@thread';
    const session = current.sessions[lead.name];
    const docs = require('../../machine/lib/native/documents');
    assert.equal(await docs.launchPlan(current, session), 'test');
    assert.equal(await docs.launchPlan(current, { ...session, thread_id: 'bbbbbbbbbbbb' }), '@thread');
    await assert.rejects(docs.launchPlan(current, { ...session, branch: 'wrong' }), /assignment changed/);
  }
  current.options.nativePilotWorkerWrites = children;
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
  for (const name of [worker, builder]) assert.equal(current.sessions[name].native_runtime?.required === true, children);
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
