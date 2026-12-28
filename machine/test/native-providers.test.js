'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const connectors = require('../../connectors');

function fixture(cli, versionString) {
  const config = { cli, versionString, sandbox: 'read-only', cwd: '/fixture',
    ...(cli === 'pi' && { model: 'model', provider: 'provider', sessionDir: '/fixture' }) };
  const factory = connectors.machine(cli).native;
  assert.throws(() => factory({ ...config, versionString: 'unknown' }));
  assert.throws(() => factory({ ...config, agentTools: 'lead' }));
  const adapter = factory(config);
  const events = [], packets = [];
  const send = packet => packets.push(packet);
  const receive = frame => adapter.receive(frame, send, event => events.push(event));
  adapter.start(send);
  return { adapter, events, packets, receive };
}

for (const [cli, version] of [['kimi', '2.10.1'], ['agy', '1.5.32']]) {
  test(cli + ' matches ACP terminal evidence and declines unsupported requests', () => {
    const { adapter, events, packets, receive } = fixture(cli, version);
    receive({ id: packets[0].id, result: { protocolVersion: 1 } });
    receive({ id: packets[1].id, result: { sessionId: 'sid' } });
    assert.equal(events.shift().conversation, 'sid');
    assert.ok(!adapter.capabilities.includes('steer'));
    const input = () => adapter.encode({ op: 'submit', id: 'one', text: 'body' });
    if (cli === 'kimi') {
      receive({ id: input().id, error: { data: { code: 'turn.agent_busy' } } });
      assert.equal(events.shift().outcome, 'refused');
    }
    const packet = input();
    assert.throws(input, /busy/);
    receive({ id: 12, method: 'session/request_permission', params: { sessionId: 'sid' } });
    assert.equal(packets.at(-1).result.outcome.outcome, 'cancelled');
    const update = sessionId => receive({ method: 'session/update', params: { sessionId,
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'answer' } } } });
    update('foreign');
    receive({ id: packet.id + 1, result: { stopReason: 'end_turn' } });
    assert.equal(events.length, 0);
    update('sid');
    assert.equal(events.at(-1).submit, 'one');
    assert.equal(adapter.encode({ op: 'interrupt', id: 'cancel' }).method, 'session/cancel');
    assert.equal(events.length, 2);
    receive({ id: packet.id, result: { stopReason: 'cancelled' } });
    receive({ id: packet.id, result: { stopReason: 'end_turn' } });
    assert.equal(events.at(-1).status, 'interrupted');
    assert.equal(events.filter(e => e.type === 'settled').length, 1);
    assert.doesNotMatch(JSON.stringify(events), /answer/);
  });
}

test('Pi preserves streaming corrections and distinguishes handled input from a running turn', () => {
  const { adapter, events, receive } = fixture('pi', '1.10.0');
  receive({ type: 'response', id: 'init', success: true, data: { sessionId: adapter.argv.at(-1),
    model: { id: 'model', provider: 'provider' } } });
  function prompt(id, disposition, turn) {
    const packet = adapter.encode({ op: turn ? 'steer' : 'submit', text: 'input', id, turn });
    if (turn) assert.equal(packet.streamingBehavior, 'steer');
    receive({ type: 'response', id: packet.id, success: true, data: { disposition } });
    return events.at(-1).turn;
  }
  const turn = prompt('first', 'started');
  assert.equal(prompt('second', 'queued', turn), turn);
  assert.equal(events.at(-1).type, 'receipt');
  receive({ type: 'agent_settled', aborted: true });
  assert.equal(events.at(-1).status, 'interrupted');
  prompt('third', 'handled');
  assert.equal(events.at(-1).type, 'settled');
});

test('Claude requires matching UUIDs and handles two echoes before one result', () => {
  const { adapter, events, receive } = fixture('claude', '2.1.348');
  receive({ type: 'control_response', response: { request_id: 'init', subtype: 'success' } });
  const session_id = events.shift().conversation;
  const first = adapter.encode({ op: 'submit', id: 'first', text: 'repeat' });
  receive({ ...first, uuid: 'foreign' });
  assert.equal(events.length, 0);
  receive(first);
  const second = adapter.encode({ op: 'steer', id: 'second', text: 'repeat', turn: events[0].turn });
  receive(second);
  receive(second);
  receive({ type: 'result', session_id, subtype: 'success', result: 'secret' });
  assert.deepEqual(events.map(e => e.type), ['started', 'receipt', 'receipt', 'message', 'settled']);
  assert.deepEqual(events.filter(e => e.type === 'receipt').map(e => e.transcript_record),
    [first, second].map(({ uuid }) => ({ uuid, conversation_id: session_id })));
  assert.doesNotMatch(JSON.stringify(events), /secret/);
});

for (const [cli, versionString] of [['kimi', '2.10.1'], ['agy', '1.5.32']]) {
  for (const permissionMode of ['auto', 'bypass']) test(cli + ' ACP scopes one-time approvals in ' + permissionMode, () => {
    const adapter = connectors.machine(cli).native({ cli, versionString, permissionMode, sandbox: 'read-only', cwd: '/fixture',
      agentTools: 'messaging', toolFile: '/private/tools.json' });
    const packets = [], events = [];
    const send = packet => packets.push(packet);
    const receive = frame => adapter.receive(frame, send, event => events.push(event));
    adapter.start(send);
    receive({ id: packets[0].id, result: { protocolVersion: 1 } });
    assert.equal(packets.at(-1).params.mcpServers[0].name, 'wheelchair');
    receive({ id: packets[1].id, result: { sessionId: 'sid' } });
    adapter.encode({ op: 'submit', id: 'ask', text: 'fixture' });
    const args = { Arguments: {}, ServerName: 'wheelchair', ToolName: 'wheelchair_session_history' };
    const tool = { toolCallId: 'call', ...(cli === 'kimi' ? { title: 'mcp__wheelchair__wheelchair_session_history' } :
      { name: 'call_mcp_tool', args, rawInput: args }) };
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { ...tool, sessionUpdate: 'tool_call' } } });
    const ask = (id, sessionId, toolCall) => receive({ id, method: 'session/request_permission',
      params: { sessionId, toolCall, options: [{ kind: 'allow_always', optionId: 'always' }, { kind: 'allow_once', optionId: 'once' }] } });
    ask(4, 'wrong', tool);
    ask(5, 'sid', { ...tool, toolCallId: 'unknown' });
    assert.deepEqual(packets.slice(-2).map(r => r.result.outcome.outcome), ['cancelled', 'cancelled']);
    const changed = { ...args, Arguments: { text: 'changed' } };
    ask(55, 'sid', { ...tool, args: changed, rawInput: changed });
    assert.equal(packets.at(-1).result.outcome.outcome, 'cancelled');
    receive({ id: 56, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: tool,
      options: [{ kind: 'allow_always', optionId: 'always' }] } });
    assert.equal(packets.at(-1).result.outcome.outcome, 'cancelled');
    ask(6, 'sid', tool);
    assert.deepEqual(packets.at(-1).result.outcome, { outcome: 'selected', optionId: 'once' });
    ask(7, 'sid', tool);
    assert.equal(packets.at(-1).result.outcome.outcome, 'cancelled');
    assert.equal(events.some(event => event.type === 'permission'), false);
    const write = { ...args, ToolName: 'wheelchair_message' };
    const message = { toolCallId: 'write', ...(cli === 'kimi' ? { title: 'mcp__wheelchair__wheelchair_message' } :
      { name: 'call_mcp_tool', args: write, rawInput: write }) };
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { ...message, sessionUpdate: 'tool_call' } } });
    ask(8, 'sid', message);
    if (permissionMode === 'bypass') {
      assert.deepEqual(packets.at(-1).result.outcome, { outcome: 'selected', optionId: 'once' });
      assert.equal(events.some(event => event.type === 'permission'), false);
      ask(9, 'sid', message);
      assert.equal(packets.at(-1).result.outcome.outcome, 'cancelled');
      return;
    }
    const { turn, permission } = events.at(-1);
    assert.equal(adapter.review(permission).command, 'Wheelchair tool wheelchair_message()');
    const input = { op: 'answer', id: 'reply', permission, turn, decision: 'allow' };
    assert.throws(() => adapter.encode({ ...input, turn: 'wrong' }));
    assert.deepEqual(adapter.encode(input), { jsonrpc: '2.0', id: 8, result: { outcome: { outcome: 'selected', optionId: 'once' } } });
    assert.throws(() => adapter.encode(input));
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { toolCallId: 'write', sessionUpdate: 'tool_call_update' } } });
    assert.equal(events.at(-1).submit, 'reply');
  });
}

for (const [cli, version] of [['kimi', '2.10.1'], ['agy', '1.5.32']]) {
  test(cli + ' separates progress before a tool from the final streamed answer', () => {
    const { adapter, events, packets, receive } = fixture(cli, version);
    receive({ id: packets[0].id, result: { protocolVersion: 1 } });
    receive({ id: packets[1].id, result: { sessionId: 'sid' } });
    const packet = adapter.encode({ op: 'submit', id: 'one', text: 'fixture' });
    const update = update => receive({ method: 'session/update', params: { sessionId: 'sid', update } });
    const chunk = text => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
    chunk('Checking ');
    chunk('the file.');
    update({ sessionUpdate: 'tool_call', toolCallId: 'read' });
    update({ sessionUpdate: 'tool_call_update', toolCallId: 'read' });
    assert.equal(events.filter(e => e.type === 'settled').length, 0);
    chunk('project');
    chunk('-code');
    receive({ id: packet.id, result: { stopReason: 'end_turn' } });
    const hashes = ['Checking the file.', 'project-code'].map(text => require('node:crypto').createHash('sha256').update(text).digest('hex'));
    const messages = events.filter(e => e.type === 'message');
    assert.deepEqual(messages.map(e => !!e.progress), [true, false]);
    assert.deepEqual(messages.map(e => e.digest), hashes);
    assert.ok(messages.every(e => e.turn === events.at(-1).turn));
    assert.equal(events.filter(e => e.type === 'settled').length, 1);
    assert.doesNotMatch(JSON.stringify(events), /Checking|project-code/);
  });
}

test('Pi leaves the default thinking level to the CLI and checks explicit levels at startup and resume', () => {
  const { adapter } = fixture('pi', '1.10.0');
  assert.ok(!adapter.argv.includes('--thinking'));
  for (const conversation of [undefined, 'existing']) {
    const instance = connectors.machine('pi').native({ versionString: '1.10.0', cwd: '/fixture',
      sandbox: 'read-only', provider: 'openrouter', model: 'model', effort: 'low', conversation });
    assert.equal(instance.argv[instance.argv.indexOf('--thinking') + 1], 'low');
    const respond = thinkingLevel => instance.receive({ type: 'response', id: 'init', success: true,
      data: { sessionId: instance.argv.at(-1), model: { provider: 'openrouter', id: 'model' }, thinkingLevel } },
    () => {}, e => assert.equal(e.type, 'ready'));
    assert.throws(() => respond('off'), /unexpected Pi effort/);
    assert.throws(() => respond(undefined), /unexpected Pi effort/);
    respond('low');
  }
});

test('Claude binds typed authentication failures to one failed turn and ignores error prose', () => {
  const { adapter, events, receive } = fixture('claude', '2.1.348');
  receive({ type: 'control_response', response: { request_id: 'init', subtype: 'success' } });
  const session_id = events.shift().conversation;
  for (const id of ['denied', 'next']) {
    receive(adapter.encode({ op: 'submit', id, text: 'fixture' }));
    if (id === 'denied') receive({ type: 'assistant', session_id, error: 'authentication_failed' });
    receive({ type: 'result', session_id, is_error: true, subtype: 'success', result: 'authentication_failed' });
    assert.equal(events.at(-1).status, 'failed');
    assert.equal(!!events.at(-1).authenticationFailed, id === 'denied');
  }
  assert.doesNotMatch(JSON.stringify(events), /authentication_failed/);
});

for (const [cli, versionString] of [['kimi', '2.10.1'], ['agy', '1.5.32'], ['pi', '1.10.0'], ['claude', '2.1.348']]) {
  test(cli + ' scratch profiles bind the selected role to scoped tools without enabling writes or special roles', () => {
    const adapter = connectors.machine(cli);
    const { select } = require('../lib/native/selection');
    const options = { nativePilotProject: '/scratch', nativePilotProviders: [cli], nativePilotChildren: true };
    const service = { options, sessions: { parent: { thread_id: 't', transport: 'native' } } };
    const config = { cli, versionString, sandbox: 'read-only', cwd: '/fixture', roleFile: '/prompt', toolFile: '/private/tools.json',
      ...(cli === 'pi' && { model: 'model', sessionDir: '/fixture' }) };
    for (const role of ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'researcher', 'verifier']) {
      const input = { cli, role, thread_id: 't', project_dir: '/scratch', started_by: role === 'lead' ? undefined : 'parent' };
      const profile = select(service, input, adapter, {}, {});
      assert.equal(profile, role);
      assert.ok(adapter.native({ ...config, role, agentTools: profile }));
      const docs = { ...config, role, agentTools: role + '-docs' };
      assert.throws(() => adapter.native(docs));
      if (['lead', 'mapper', 'designer'].includes(role)) {
        assert.ok(adapter.native({ ...docs, documentBinding: 'bound' }));
        assert.throws(() => adapter.native({ ...docs, documentBinding: 'bound', role: 'worker' }));
      } else assert.throws(() => adapter.native({ ...docs, documentBinding: 'bound' }));
      assert.throws(() => adapter.native({ ...config, role, agentTools: profile, sandbox: 'workspace-write' }));
      for (const change of [{ project_dir: '/elsewhere' }, { multi_repo: {} }, { assistant: true }]) {
        assert.equal(select(service, { ...input, ...change }, adapter, {}, {}), null);
      }
      if (role !== 'lead') assert.equal(select(service, { ...input, thread_id: 'other' }, adapter, {}, {}), null);
      for (const guard of ['guarded', 'recovery', 'planning']) assert.equal(select(service, input, adapter, {}, { [guard]: true }), null);
    }
    assert.throws(() => adapter.native({ ...config, role: 'worker', agentTools: 'lead' }));
    assert.throws(() => adapter.native({ ...config, role: 'lead', agentTools: 'assistant' }));
    const builder = { ...config, role: 'sub-lead', agentTools: 'build-integrator-docs',
      documentBinding: 'plan', buildBinding: 'approval', buildRepos: ['main', 'other'] };
    assert.ok(adapter.native(builder));
    for (const change of [{ role: 'worker' }, { buildBinding: null }, { documentBinding: null },
      { buildRepos: ['../outside'] }, { sandbox: 'workspace-write' }])
      assert.throws(() => adapter.native({ ...builder, ...change }));
    const buildOptions = { ...options, nativePilotBuilds: true, nativePilotWorkerWrites: true,
      nativePilotBuildMerges: true, nativePilotDocuments: 'plan' };
    const parent = { ...service.sessions.parent, role: 'lead', session_instance: 'original', worktree: '/scratch' };
    const approved = { cli, role: 'sub-lead', project_dir: '/scratch', thread_id: 't', started_by: 'parent',
      comparison_build: { mode: 'comparison' } };
    const choose = (over, flags, bound) => select({ options: { ...buildOptions, ...flags }, sessions: { parent } },
      { ...approved, ...over }, adapter, { started_by_instance: 'original', worktree: '/scratch', ...bound }, { guarded: true });
    assert.equal(choose({}), 'sub-lead');
    const replacement = { comparison_capture_grant: { thread_id: 't', local_run_id: 'run', predecessors: [{ name: 'wc-old', reporters: [] }] } };
    const bound = { ...replacement, comparison_capture_sources: [{ name: 'wc-old', session_instance: 'old' }] };
    assert.equal(choose(replacement, {}, bound), 'sub-lead');
    assert.equal(choose(replacement, {}, replacement), null);
    assert.equal(choose({ comparison_capture_grant: {} }, {}, bound), null);
    if (process.platform === 'linux') {
      const gate = { ...buildOptions, nativePilotSandbox: '/usr/bin/bwrap' };
      const starter = { ...parent, role: 'sub-lead', comparison_launch: 'started', comparison_build: approved.comparison_build };
      const verifier = { ...approved, role: 'verifier', comparison_report: { revision: 'a'.repeat(40) } };
      const check = (flags, changes, launch) => select({ options: { ...gate, ...flags }, sessions: { parent: starter } },
        { ...verifier, ...changes }, adapter,
        { started_by_instance: 'original', worktree: '/verify', created_worktree: true, ...launch }, { guarded: true });
      assert.equal(check(), 'verifier');
      for (const flag of ['nativePilotProviders', 'nativePilotSandbox', 'nativePilotBuilds', 'nativePilotChildren'])
        assert.equal(check({ [flag]: undefined }), null);
      assert.equal(check({}, { role: 'worker' }), null);
      const task = { role: 'worker', comparison_report: { task: 'one', acceptance_id: 'accepted' } };
      const checkout = { codex_mode: 'sandboxed' };
      assert.equal(check({}, task, checkout), 'build-worker');
      assert.equal(check({}, task, { codex_mode: 'unrestricted' }), 'build-worker');
      assert.equal(check({ nativePilotWorkerWrites: false }, task, checkout), null);
      assert.equal(check({ nativePilotSandbox: undefined }, task, checkout), null);
      assert.equal(check({}, { ...task, comparison_report: { task: 'one' } }, checkout), null);
      assert.equal(check({}, task, { ...checkout, worktree: parent.worktree }), null);
      assert.equal(check({}, { multi_repo: {} }), null);
      assert.equal(check({}, { comparison_report: {} }), null);
      assert.equal(check({}, {}, { worktree: parent.worktree }), null);
      assert.equal(check({}, {}, { created_worktree: false }), null);
      assert.equal(check({}, {}, { started_by_instance: 'different' }), null);
      const isolated = { ...config, role: 'verifier', agentTools: 'sandbox-verifier', buildBinding: 'approval',
        check: { binary: gate.nativePilotSandbox, root: config.cwd, revision: verifier.comparison_report.revision } };
      assert.ok(adapter.native(isolated));
      const writer = { ...isolated, role: 'worker', agentTools: 'sandbox-worker',
        check: { ...isolated.check, branch: 'work' } };
      assert.ok(adapter.native(writer));
      assert.throws(() => adapter.native({ ...writer, role: 'verifier' }));
      assert.throws(() => adapter.native({ ...writer, check: isolated.check }));
      assert.throws(() => adapter.native({ ...writer, sandbox: 'workspace-write' }));
      assert.throws(() => adapter.native({ ...isolated, buildBinding: null }));
    const standalone = { ...config, role: 'verifier', agentTools: 'sandbox-verifier', standaloneVerifier: true,
      check: { binary: gate.nativePilotSandbox, root: config.cwd, revision: verifier.comparison_report.revision } };
    assert.ok(adapter.native(standalone));
    assert.throws(() => adapter.native({ ...standalone, buildBinding: null }));
    assert.throws(() => adapter.native({ ...standalone, role: 'worker', agentTools: 'sandbox-worker',
      check: { ...standalone.check, branch: 'work' } }));
    }
    for (const change of [{ role: 'worker' }, { role: 'verifier' }, { comparison_capture_grant: {} }, { thread_id: 'other' }])
      assert.equal(choose(change), null);
    for (const flag of Object.keys(buildOptions)) assert.equal(choose({}, { [flag]: false }), null);
    options.nativePilotSpecial = true;
    for (const mode of ['assistant', 'project-lead']) {
      const input = { cli, role: 'lead', [mode.replace('-', '_')]: true, project_dir: '/scratch' };
      assert.equal(select(service, input, adapter, {}, {}), mode);
      assert.equal(select({ ...service, options: { ...options, nativePilotProviders: [] } }, input, adapter, {}, {}), null);
      const launch = { ...config, role: 'lead', agentTools: mode, specialRole: mode };
      assert.ok(adapter.native(launch));
      for (const change of [{ role: 'worker' }, { roleFile: null }, { agentTools: 'lead' }, { sandbox: 'workspace-write' }])
        assert.throws(() => adapter.native({ ...launch, ...change }));
    }
  });
}

test('machine native pilot parses local options and refuses ambiguous scopes', () => {
  const { startup } = require('../lib/native/selection');
  const project = { nativePilotProject: __dirname };
  const sandbox = { ...project, nativePilotProviders: 'pi', nativePilotBuilds: 'true', nativePilotChildren: 'true',
    nativePilotSandbox: '/usr/bin/bwrap' };
  if (process.platform === 'linux') assert.equal(startup({ ...sandbox }).nativePilotSandbox, sandbox.nativePilotSandbox);
  for (const change of [{ nativePilotProviders: '' }, { nativePilotBuilds: 'false' }, { nativePilotSandbox: 'bwrap' }])
    assert.throws(() => startup({ ...sandbox, ...change }));
  assert.deepEqual(startup({ host: 'localhost' }), { host: 'localhost' });
  assert.deepEqual(startup({ ...project, nativePilotProviders: 'claude,pi,pi', nativePilotChildren: 'false',
    nativePilotWorkerWrites: 'false', nativePilotSpecial: 'false', nativeReadOnlyTools: 'true' }),
  { ...project, nativePilotProviders: ['claude', 'pi'], nativePilotChildren: false, nativePilotWorkerWrites: false,
    nativePilotSpecial: false, nativeReadOnlyTools: true });
  const merges = { ...project, nativePilotBuildMerges: 'true', nativePilotChildren: 'true',
    nativePilotWorkerWrites: 'true', nativePilotBuilds: 'true' };
  assert.equal(startup({ ...merges }).nativePilotBuildMerges, true);
  for (const flag of ['nativePilotWorkerWrites', 'nativePilotBuilds'])
    assert.throws(() => startup({ ...merges, [flag]: 'false' }), /Worker merges/);
  assert.throws(() => startup({ nativePilotSpecial: 'true' }));
  for (const change of [{ nativePilotProject: '../project' }, { nativePilotProviders: 'claude,unknown' },
    { nativePilotChildren: '1' }, { nativePilotSpecial: undefined }, { nativePilotWorkerWrites: 'true' },
    { nativeHistoryProvider: 'pi,agy' }, { nativeMessagingProvider: ' ' }, { nativePilotSpecials: 'true' }])
    assert.throws(() => startup({ ...project, ...change }));
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, [require.resolve('../service'), '--nativePilotSpecial', 'true',
    '--nativePilotSpecial', 'false'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /duplicate option --nativePilotSpecial/);
});

test('multi-repository planning requires the complete local group and matching native parent', () => {
  const { select, startup } = require('../lib/native/selection');
  const repos = [{ alias: 'primary', path: '/one' }, { alias: 'other', path: '/two' }];
  const multi_repo = { primary: 'primary', id: 'm', repos };
  const flags = { nativePilotProject: '/one', nativePilotChildren: 'true', nativePilotPlanning: 'true' };
  for (const value of ['bad', '[]', '[{}]', JSON.stringify([...repos, { alias: 'x', path: '../x' }])])
    assert.throws(() => startup({ ...flags, nativePilotMembers: value }));
  const parent = { role: 'lead', thread_id: 't', transport: 'native', multi_repo };
  const service = { options: startup({ ...flags }), sessions: { parent } };
  const lead = { role: 'lead', thread_id: 't', cli: 'codex', project_dir: '/one', multi_repo };
  const draft = { ...lead, role: 'sub-lead', purpose: 'planning', started_by: 'parent' };
  const profile = (input, opts = {}) => select(service, input, connectors.machine(input.cli),
    { created_worktree: true }, { planning: input.purpose === 'planning', ...opts });
  assert.equal(profile(lead), 'lead');
  service.options = startup({ ...flags, nativePilotMembers: JSON.stringify(repos) });
  assert.equal(profile(lead), 'lead');
  assert.equal(profile(draft), 'planning');
  const shared = { worktree: '/group', primary_worktree: '/group/primary', branch: 'wc/t', repos: Object.fromEntries(repos.map(r =>
    [r.alias, { path: r.path, worktree: '/group/' + r.alias }])) };
  Object.assign(parent, shared, { session_instance: 'parent-launch' });
  for (const role of ['designer', 'mapper', 'researcher', 'reviewer']) {
    const helper = changed => select(service, { ...lead, role, started_by: 'parent' }, connectors.machine('codex'),
      { ...shared, started_by_instance: 'parent-launch', ...changed }, {});
    assert.equal(helper({}), role);
    assert.equal(helper({ started_by_instance: 'old-launch' }), null);
    assert.equal(helper({ worktree: '/other' }), null);
  }
  const memberPaths = Object.fromEntries(repos.map(({ alias }) =>
    [alias, { ...shared.repos[alias], branch: shared.branch }]));
  for (const cli of ['pi', 'kimi', 'agy', 'claude']) {
    const start = changes => select(service, { ...lead, cli }, connectors.machine(cli),
      { ...shared, multi_repo, primary_worktree: '/group/primary', repos: memberPaths, ...changes }, {});
    service.options.nativePilotProviders = [];
    assert.equal(start({}), null);
    service.options.nativePilotProviders = [cli];
    assert.equal(start({}), 'lead');
    for (const changes of [{ branch: 'other' }, { primary_worktree: '/group/other' },
      { multi_repo: { ...multi_repo, id: 'another' } }, { repos: { primary: memberPaths.primary } },
      { repos: { ...memberPaths, extra: memberPaths.primary } }]) assert.equal(start(changes), null);
    service.options.nativePilotPlanning = false;
    assert.equal(start({}), null);
    service.options.nativePilotPlanning = true;
  }
  service.options.nativePilotProviders = ['pi'];
  for (const role of ['researcher', 'reviewer', 'mapper', 'designer']) {
    const helper = (changed, over = {}) => select(service, { ...lead, cli: 'pi', role, started_by: 'parent', ...over },
      connectors.machine('pi'), { ...shared, started_by_instance: 'parent-launch', ...changed }, {});
    const author = ['mapper', 'designer'].includes(role);
    if (author) {
      delete service.options.nativePilotDocuments;
      assert.equal(helper({}), null);
      service.options.nativePilotDocuments = 'example';
    }
    assert.equal(helper({}), role + (author ? '-docs-reader' : '-reader'));
    assert.equal(helper({ started_by_instance: 'old-launch' }), null);
    assert.equal(helper({ branch: 'other' }), null);
    assert.equal(helper({ repos: { ...shared.repos, other: shared.repos.primary } }), null);
    assert.equal(helper({}, { project_lead_helper: true }), null);
  }
  assert.equal(profile(lead, { restartAttempt: 'restart' }), null);
  assert.equal(profile(draft, { guarded: true }), null);
  for (const group of [undefined, { ...multi_repo, id: 'other' }, { ...multi_repo, primary: 'other' },
    { ...multi_repo, repos: repos.slice(0, 1) }, { ...multi_repo, repos: [repos[0], { alias: 'other', path: '/three' }] }])
    assert.equal(profile({ ...draft, multi_repo: group }), null);
});

test('Antigravity requires the exact model and effort advertised by ACP', () => {
  const factory = connectors.machine('agy').native;
  const config = { cli: 'agy', versionString: '1.6.0', sandbox: 'read-only', cwd: '/fixture', effort: 'high' };
  const model = 'gemini-4-neon';
  assert.throws(() => factory(config), /unsupported Antigravity effort/);
  assert.throws(() => factory({ ...config, model: model + '-low' }), /conflicting/);
  const select = (requested, available) => {
    const adapter = factory({ ...config, model: requested });
    const packets = [];
    const send = packet => packets.push(packet);
    const receive = result => adapter.receive({ id: packets.at(-1).id, result }, send, () => assert.fail('ready before model selection'));
    adapter.start(send);
    receive({ protocolVersion: 1 });
    receive({ sessionId: 'fixture', models: { availableModels: available.map(modelId => ({ modelId })) } });
    assert.equal(packets.at(-1).method, 'session/set_model');
    assert.equal(packets.at(-1).params.modelId, model + '-high');
  };
  for (const requested of [model, model + '-high']) {
    select(requested, [model, model + '-high']);
    assert.throws(() => select(requested, [model, model + '-low']),
      { code: 'NATIVE_MODEL_UNVERIFIED', message: /unverified ACP model/ });
  }
});

test('Kimi waits for the exact ACP config option before accepting a pinned model', () => {
  const model = 'kimi-code/k3.1-pro';
  function open(conversation) {
    const adapter = connectors.machine('kimi').native({ cli: 'kimi', model, conversation, versionString: '2.10.1',
      sandbox: 'read-only', cwd: '/fixture' });
    const packets = [], events = [];
    const send = packet => packets.push(packet);
    const receive = result => adapter.receive({ id: packets.at(-1).id, result }, send, event => events.push(event));
    adapter.start(send);
    receive({ protocolVersion: 1 });
    assert.equal(packets.at(-1).method, conversation ? 'session/load' : 'session/new');
    return { packets, events, receive };
  }
  const option = currentValue => ({ type: 'select', id: 'model', category: 'model', currentValue,
    options: [model, 'kimi-code/k3'].map(value => ({ value })) });
  const selected = open();
  selected.receive({ sessionId: 's', configOptions: [option(model)] });
  assert.equal(selected.events[0].conversation, 's');
  for (const confirmation of [model, 'kimi-code/k3', null]) {
    const resumed = open('saved');
    resumed.receive({ configOptions: [option('kimi-code/k3')] });
    assert.deepEqual(resumed.packets.at(-1).params, { sessionId: 'saved', configId: 'model', value: model });
    assert.equal(resumed.packets.at(-1).method, 'session/set_config_option');
    assert.equal(resumed.events.length, 0);
    const confirm = () => resumed.receive({ configOptions: confirmation ? [option(confirmation)] : [] });
    if (confirmation !== model) assert.throws(confirm, /unverified/);
    else { confirm(); assert.equal(resumed.events[0].conversation, 'saved'); }
  }
  for (const configOptions of [[{ ...option(model), options: [] }], [option(model), option(model)]])
    assert.throws(() => open().receive({ sessionId: 's', configOptions }), /unverified/);
});

test('native Antigravity uses the exact local ACP transcript and rejects a linked file', t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = require('../../test-support/run-dir').makeTempSync('native-acp-');
  t.mock.method(require('node:os'), 'homedir', () => root);
  const adapter = connectors.machine('agy');
  const id = require('node:crypto').randomUUID();
  const session = { transport: 'native', agy_conversation_id: id };
  const dir = path.join(root, '.gemini/antigravity-cli/brain', id, '.system_generated/logs');
  const file = path.join(dir, 'transcript.jsonl');
  assert.equal(adapter.findTranscript(session), null);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, '{}\n');
  assert.equal(adapter.findTranscript(session), file);
  assert.equal(adapter.findTranscript({ ...session, transport: 'legacy' }), null);
  assert.equal(adapter.findTranscript({ ...session, agy_conversation_id: '../brain/' + id }), null);
  fs.renameSync(file, file + '.other');
  fs.symlinkSync(file + '.other', file);
  assert.equal(adapter.findTranscript(session), null);
});

test('Pi only offers the original handoff tools during a private handoff', async t => {
  const path = require('node:path');
  const file = path.join(require('../../test-support/run-dir').makeTempSync('pi-tools-'), 'tools.json');
  require('node:fs').writeFileSync(file, JSON.stringify({ mode: 'read' }));
  const prior = process.env.WHEELCHAIR_TOOL_FILE;
  process.env.WHEELCHAIR_TOOL_FILE = file;
  t.after(() => {
    if (prior === undefined) delete process.env.WHEELCHAIR_TOOL_FILE;
    else process.env.WHEELCHAIR_TOOL_FILE = prior;
  });
  const register = (await import('../../connectors/pi/native-extension.mjs')).default;
  let before, active = ['wheelchair_session_history', 'wheelchair_read_context', 'wheelchair_ack_context'];
  register({
    on(name, callback) { assert.equal(name, 'before_agent_start'); before = callback; },
    getActiveTools() { return active; },
    setActiveTools(next) { active = next; },
    registerTool() {},
  });
  const original = [...active];
  const role = { prompt: '[wc:role] Read private handoff abcd-1234 (100000 bytes)' };
  before(role);
  assert.deepEqual(active, original);
  before({ prompt: 'ordinary user message' });
  assert.deepEqual(active, ['wheelchair_session_history']);
  before({});
  assert.deepEqual(active, ['wheelchair_session_history']);
  before(role);
  assert.deepEqual(active, original);
});

test('strict enrollment follows native parents and keeps other projects outside the pilot', () => {
  const { required, startup } = require('../lib/native/selection');
  const service = { nativeStartupOptions: true, options: startup({ nativePilotProject: '/scratch', nativeRequired: 'true' }),
    sessions: { parent: { thread_id: 'one', transport: 'native' } } };
  assert.equal(required(service, { project_dir: '/scratch' }), true);
  assert.equal(required(service, { project_dir: '/other' }), false);
  assert.equal(required(service, { started_by: 'parent', thread_id: 'one' }), true);
  assert.equal(required(service, { started_by: 'parent', thread_id: 'two' }), false);
  assert.equal(required(service, { assistant: true }), false);
  service.options.nativePilotSpecial = true;
  assert.equal(required(service, { assistant: true }), true);
  service.options.nativeRequired = false;
  assert.equal(required(service, { project_dir: '/scratch' }), false);
  Object.assign(service.sessions.parent, { role: 'lead', native_runtime: { version: 1, required: true } });
  service.options = {};
  const child = { role: 'researcher', started_by: 'parent', thread_id: 'one', cli: 'codex' };
  assert.equal(required(service, child), true);
  assert.equal(required(service, { ...child, thread_id: 'other' }), false);
  assert.equal(required(service, { role: 'lead', thread_id: 'one', restart_attempt: 'replacement' }), false);
  assert.equal(required(service, { role: 'lead', thread_id: 'two', restart_attempt: 'replacement' }), false);
  assert.throws(() => require('../lib/native/selection').preflight(service, child, connectors.machine('codex')), { status: 409 });
});

test('the document pilot grants only role-specific paths and a single local plan', () => {
  const { startup } = require('../lib/native/selection');
  const { allowed } = require('../lib/native/documents');
  const { available } = require('../lib/native/tools');
  const options = { nativePilotProject: '/scratch', nativePilotDocuments: 'my-task' };
  assert.throws(() => startup({ ...options }));
  for (const name of ['../escape', '@other', '@thread/other', '@thread '])
    assert.throws(() => startup({ ...options, nativePilotChildren: 'true', nativePilotDocuments: name }));
  assert.equal(startup({ ...options, nativePilotChildren: 'true', nativePilotDocuments: '@thread' }).nativePilotDocuments, '@thread');
  assert.equal(startup({ ...options, nativePilotChildren: 'true' }).nativePilotDocuments, 'my-task');
  const paths = { lead: ['IDEA.md', 'PLAN.md'], 'sub-lead': ['PLAN.md', 'COMPLETION.md'],
    mapper: ['MAP.md'], designer: ['artifacts/mockup-a-v2.html'], worker: [] };
  for (const [role, permitted] of Object.entries(paths)) {
    for (const name of [...Object.values(paths).flat(), '../other/PLAN.md', 'artifacts/mockup-a.js', 'MAP.md\n']) {
      assert.equal(allowed(role, 'my-task', 'docs/plans/my-task/' + name), permitted.includes(name));
      assert.equal(allowed(role, 'my-task', 'docs/plans/other/' + name), false);
    }
    assert.equal(allowed(role, 'my-task', 'docs/maps/queue.md'), role === 'mapper');
    assert.equal(available(role).some(tool => tool.name === 'wheelchair_document'), false);
    assert.equal(available(role).some(tool => tool.name === 'wheelchair_publish_mockups'), role === 'lead');
  }
});

test('enrolled projects stay separate across native starts, descendants and restart discovery', () => {
  const { startup, select, required, preflight, discovery } = require('../lib/native/selection');
  for (const value of ['[', '[]', '["/one",42]', '["/one","../two"]', '["/one","/one/."]'])
    assert.throws(() => startup({ nativePilotProject: value }));
  const options = startup({ nativePilotProject: '["/one","/two projects"]', nativeRequired: 'true', nativePilotChildren: 'true' });
  const adapter = connectors.machine('codex');
  const input = { cli: 'codex', role: 'lead', thread_id: 't', project_dir: '/one' };
  const parent = { ...input, name: 'p', native_project: '/one', transport: 'native', status: 'ready', session_instance: 'i' };
  const owner = { launch: { name: 'p' }, restartProject: '/one' };
  const service = { options, sessions: { p: parent }, nativeOwners: { owners: new Map([['p', owner]]), matches: () => true } };
  for (const project_dir of ['/one', '/two projects', '/other', '/one/other']) {
    const start = { ...input, project_dir };
    const allowed = options.nativePilotProject.includes(project_dir);
    assert.equal(required(service, start), allowed);
    assert.equal(select(service, start, adapter, {}, {}), allowed ? 'lead' : null);
    const child = { ...start, role: 'mapper', started_by: 'p' };
    assert.equal(select(service, child, adapter, {}, {}), project_dir === '/one' ? 'mapper' : null);
    if (project_dir !== '/one') assert.throws(() => preflight(service, child, adapter), /project changed/);
    const restart = { ...start, restart_attempt: 'resume', worktree: '/work' };
    assert.equal(select(service, restart, adapter, {}, { restartAttempt: true }), project_dir === '/one' ? 'lead' : null);
    if (project_dir !== '/one') assert.throws(() => preflight(service, restart, adapter), /project changed/);
  }
  assert.deepEqual(discovery(service).native_restart_sessions, [{ name: 'p', instance: 'i' }]);
  service.config = { agent_transport: 'terminal' };
  assert.deepEqual(discovery(service).native_restart_sessions, [{ name: 'p', instance: 'i' }]);
  options.nativePilotProject = ['/two projects'];
  assert.deepEqual(discovery(service).native_restart_sessions, []);
  assert.equal(required(service, { ...input, started_by: 'p', role: 'mapper' }), true);
});

test('installed runtime ignores old blocks and preserves explicit startup options', () => {
  const { INSTALLED, configured, enrolled, commandAccess, ownAccess, required } = require('../lib/native/selection');
  const base = { host: '127.0.0.1', port: 0 };
  for (const policy of [undefined, null, { protocol: 'invalid', projects: ['/other'] }]) {
    const options = configured(policy, base);
    assert.equal(options.port, 0);
    assert.equal(options.nativeEveryProject, true);
    assert.equal(options.nativePilotDocuments, '@thread');
    assert.equal(options.nativePilotSandbox, undefined);
    for (const project of ['/one', '/two']) {
      assert.equal(enrolled(options, project), true);
      assert.equal(required({ options, sessions: {} }, { project_dir: project }), true);
      assert.equal(commandAccess(options, { cli: 'codex', role: 'lead', project, permission_mode: 'bypass', codex_mode: 'unrestricted' }), 'full');
    }
    for (const project of ['', 'relative', '*']) assert.equal(enrolled(options, project), false);
  }
  const options = { ...base, nativePilotProject: '/specific' };
  assert.equal(configured({ invalid: true }, options), options);
  assert.equal(ownAccess(INSTALLED, { project_lead_helper: true, role: 'researcher' }), 'helper');
  assert.equal(commandAccess(INSTALLED, { project_lead_helper: true, role: 'researcher' }), null);
});

test('automatic Wheelchair calls cover scoped reads and internal receipts only', () => {
  const { automaticTool } = require('../lib/native/tools');
  for (const name of ['read_context', 'ack_context', 'leads', 'session_list', 'session_history', 'snapshot',
    'read_document', 'worker_report', 'planning_read', 'verification_report', 'disposition',
    'assistant_projects', 'assistant_threads', 'assistant_thread', 'project_lead_board', 'project_lead_follow_history'])
    assert.equal(automaticTool('wheelchair_' + name), true, name);
  for (const name of ['session_start', 'session_stop', 'assistant_press', 'assistant_archive', 'assistant_message',
    'project_lead_delegate', 'project_lead_refresh', 'message', 'reach', 'check', 'edit', 'document', 'new_tool'])
    assert.equal(automaticTool('wheelchair_' + name), false, name);
});

test('a detached ACP runner can finish a routine request after the machine upgrades', async () => {
  const { pump } = require('../lib/native/lead');
  const handle = { launch: { name: 'lead', instance: 'original', generation: 1 }, cli: 'agy', reviewPending: true };
  const review = { kind: 'tool', permission: 'one', command: 'Wheelchair tool wheelchair_session_list()' };
  const answers = [];
  const service = { sessions: { lead: { status: 'ready' } }, nativeOwners: {
    matches: () => true, relay: async () => {}, command: async (_, input) => {
      if (input.op === 'review') return { review, work: 'blocked', turn: 'current' };
      answers.push(input);
      return { outcome: 'accepted' };
    },
  } };
  await pump(service, handle);
  assert.equal(answers.length, 1);
  assert.equal(answers[0].permission, 'one');
  assert.equal(answers[0].turn, 'current');
  assert.equal(answers[0].decision, 'allow');
  review.kind = 'command';
  await pump(service, handle);
  review.kind = 'tool';
  review.command = 'Wheelchair tool wheelchair_message()';
  await pump(service, handle);
  assert.equal(answers.length, 1);
  service.sessions.lead.permission_mode = 'bypass';
  await pump(service, handle);
  assert.equal(answers.length, 2);
  review.command = 'shell wheelchair_message()';
  await pump(service, handle);
  review.command = 'Wheelchair tool wheelchair_leads()';
  service.nativeOwners.matches = () => false;
  await pump(service, handle);
  assert.equal(answers.length, 2);
});

test('special roles do not bypass planning or guarded admission', () => {
  const { select, INSTALLED } = require('../lib/native/selection');
  const adapter = connectors.machine('codex');
  const service = { options: INSTALLED, sessions: {} };
  const input = { cli: 'codex', role: 'lead', assistant: true };
  assert.equal(select(service, input, adapter, {}, {}), 'assistant');
  assert.equal(select(service, input, adapter, {}, { guarded: true }), null);
  assert.equal(select(service, input, adapter, {}, { planning: true }), null);
});

test('special restarts require the marked kind and project of an exact native source', () => {
  const { select, discovery, preflight } = require('../lib/native/selection');
  const { NativeOwners } = require('../lib/native/owners');
  const options = { nativePilotProject: ['/one', '/other'], nativePilotSpecial: true };
  const session = { name: 'p', role: 'lead', cli: 'codex', thread_id: 't', transport: 'native',
    status: 'ready', session_instance: 'i', pane_generation: 1, assistant: true };
  const owner = { launch: { name: 'p', instance: 'i', generation: 1 }, thread: 't', restartSpecial: 'assistant' };
  const service = { options, sessions: { p: session } };
  service.nativeOwners = new NativeOwners({ stateDir: '/fixture' });
  service.nativeOwners.owners.set(session.name, owner);
  const adapter = connectors.machine('codex');
  const assistant = { cli: 'codex', role: 'lead', thread_id: 't', assistant: true, restart_attempt: 'r' };
  const pick = input => select(service, input, adapter, {}, { restartAttempt: true });
  const discovered = () => discovery(service).native_restart_sessions;
  const source = [{ name: 'p', instance: 'i' }];
  assert.equal(pick(assistant), 'assistant');
  assert.deepEqual(discovered(), source);
  assert.equal(pick({ ...assistant, assistant: false, project_lead: true, project_dir: '/one', restart_attempt: undefined }), null);
  assert.doesNotThrow(() => preflight(service, assistant, adapter));
  service.sessions.other = { role: 'lead', thread_id: 't', transport: 'native', project_lead: true };
  assert.throws(() => preflight(service, assistant, adapter), /native project changed/);
  assert.equal(pick(assistant), null);
  delete service.sessions.other;
  options.nativeReadOnlyTools = true;
  assert.equal(pick(assistant), null);
  assert.equal(discovery(service).native_runtime_protocol, 1);
  assert.ok(discovery(service).native_starts);
  delete options.nativeReadOnlyTools;
  options.nativePilotSpecial = false;
  assert.equal(pick(assistant), null);
  assert.deepEqual(discovered(), []);
  options.nativePilotSpecial = true;
  delete owner.restartSpecial;
  assert.equal(pick(assistant), null);
  assert.deepEqual(discovered(), []);

  Object.assign(session, { assistant: false, project_lead: true, native_project: '/one' });
  owner.restartSpecial = 'project-lead';
  const project = { ...assistant, assistant: false, project_lead: true, project_dir: '/one' };
  // The matched session supplies the project when the marked owner lacks it.
  assert.equal(pick(project), 'project-lead');
  assert.deepEqual(discovered(), source);
  owner.restartProject = '/other';
  assert.equal(pick(project), null);
  assert.deepEqual(discovered(), []);
  owner.restartProject = '/one';
  assert.equal(pick({ ...project, project_dir: '/other', restart_attempt: undefined }), null);
  assert.equal(pick({ ...project, thread_id: 'wrong' }), null);
  // A matching project alone cannot turn an ordinary lead into a special source.
  session.project_lead = false;
  assert.equal(pick(project), null);
  session.project_lead = true;
  session.native_initial_pending = true;
  assert.deepEqual(discovered(), []);
  assert.equal(pick(project), 'project-lead');
  delete session.native_initial_pending;
  session.project_lead_helper = true;
  assert.equal(pick(project), null);
  assert.deepEqual(discovered(), []);
  delete session.project_lead_helper;
  delete owner.restartSpecial;
  assert.deepEqual(discovered(), []);
  owner.restartSpecial = 'project-lead';
  options.nativePilotProject = ['/other'];
  assert.equal(pick(project), null);
  assert.deepEqual(discovered(), []);
});

test('native adapters accept newer same-major CLI versions and reject older or next-major versions', () => {
  const cases = [
    ['claude', { cli: 'claude', sandbox: 'read-only', cwd: '/fixture' }, ['2.1.348', '2.1.357', '2.2.0'], ['2.1.347', '1.9.9', '3.0.0', 'unknown']],
    ['codex', { cli: 'codex', model: 'model', sandbox: 'read-only', cwd: '/fixture' }, ['0.178.0', '0.178.1', '0.180.0'], ['0.177.9', '1.0.0', '99.99.99', 'unknown']],
    ['kimi', { cli: 'kimi', sandbox: 'read-only', cwd: '/fixture' }, ['2.10.1', '2.10.2', '2.11.0'], ['2.10.0', '1.9.0', '3.0.0', 'unknown']],
    ['pi', { cli: 'pi', provider: 'openrouter', model: 'model', sandbox: 'read-only', cwd: '/fixture' }, ['1.10.0', '1.10.1', '1.11.0'], ['1.9.9', '2.0.0', '99.99.99', 'unknown']],
    ['agy', { cli: 'agy', sandbox: 'read-only', cwd: '/fixture' }, ['1.5.31', '1.5.32', '1.6.0', '1.6.3', '1.7.0'], ['1.5.30', '2.0.0', '99.99.99', 'unknown']],
  ];
  for (const [cli, base, accepted, rejected] of cases) {
    const factory = connectors.machine(cli).native;
    for (const versionString of accepted) {
      assert.equal(factory({ ...base, versionString }).versionString, versionString, `${cli} ${versionString}`);
    }
    for (const versionString of rejected) {
      assert.throws(() => factory({ ...base, versionString }), /unsupported/, `${cli} ${versionString}`);
    }
  }
});

test('agy and kimi ACP observe unscoped, scoped, post-refusal text and cancelled stopReason accurately', () => {
  function boot(cli, versionString, extra = {}) {
    const adapter = connectors.machine(cli).native({
      cli, versionString, sandbox: 'read-only', cwd: '/fixture',
      permissionMode: 'auto', agentTools: 'messaging', toolFile: '/private/tools.json', ...extra,
    });
    const packets = [], events = [];
    const send = packet => packets.push(packet);
    const receive = frame => adapter.receive(frame, send, event => events.push(event));
    adapter.start(send);
    receive({ id: packets[0].id, result: { protocolVersion: 1 } });
    receive({ id: packets[1].id, result: { sessionId: 'sid' } });
    events.length = 0;
    return { adapter, packets, events, receive };
  }

  // 1. agy unscoped refusal before any session/update, multiple refusals (last wins), label fallback, requested vs unrequested cancel
  {
    const { adapter, packets, events, receive } = boot('agy', '1.6.2');
    const p1 = adapter.encode({ op: 'submit', id: 's1', text: 'go' });
    // Stale session refusal is ignored
    receive({ id: 10, method: 'session/request_permission', params: { sessionId: 'other', toolCall: { name: 'run_command' } } });
    assert.equal(packets.at(-1).result.outcome.outcome, 'cancelled');
    // Unscoped refusal before first update
    receive({ id: 11, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'run_command', args: { command: 'rm -rf /secret' } } } });
    assert.equal(packets.at(-1).result.outcome.outcome, 'cancelled');
    receive({ id: p1.id, result: { stopReason: 'end_turn' } });
    const settled1 = events.find(e => e.type === 'settled');
    assert.equal(settled1.status, 'completed');
    assert.deepEqual(settled1.refusal, { tool: 'run_command', declined: false });
    assert.doesNotMatch(JSON.stringify(events), /rm -rf|secret/);

    // Multiple refusals keep the last; unsafe label falls back to 'a tool'
    events.length = 0;
    const p2 = adapter.encode({ op: 'submit', id: 's2', text: 'go again' });
    receive({ id: 12, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'run_command' } } });
    receive({ id: 13, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'bad command with spaces; cat /etc/passwd' } } });
    receive({ id: p2.id, result: { stopReason: 'end_turn' } });
    const settled2 = events.find(e => e.type === 'settled');
    assert.deepEqual(settled2.refusal, { tool: 'a tool', declined: false });
    assert.doesNotMatch(JSON.stringify(events), /passwd/);

    // Next clean prompt does not inherit prior refusal
    events.length = 0;
    const p3 = adapter.encode({ op: 'submit', id: 's3', text: 'clean' });
    receive({ id: p3.id, result: { stopReason: 'end_turn' } });
    const settled3 = events.find(e => e.type === 'settled');
    assert.equal(settled3.status, 'completed');
    assert.equal(settled3.refusal, undefined);

    // Requested interrupt + cancelled stopReason settles as interrupted with no refusal
    events.length = 0;
    const p4 = adapter.encode({ op: 'submit', id: 's4', text: 'cancel' });
    receive({ id: 14, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'run_command' } } });
    adapter.encode({ op: 'interrupt', id: 'int4' });
    receive({ id: p4.id, result: { stopReason: 'cancelled' } });
    const settled4 = events.find(e => e.type === 'settled');
    assert.equal(settled4.status, 'interrupted');
    assert.equal(settled4.refusal, undefined);

    // Unrequested cancelled stopReason after refusal still triggers refusal recovery
    events.length = 0;
    const p4b = adapter.encode({ op: 'submit', id: 's4b', text: 'unrequested-refusal-cancel' });
    receive({ id: 141, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'run_command' } } });
    receive({ id: p4b.id, result: { stopReason: 'cancelled' } });
    const settled4b = events.find(e => e.type === 'settled');
    assert.equal(settled4b.status, 'completed');
    assert.deepEqual(settled4b.refusal, { tool: 'run_command', declined: false });

    // Unrequested cancelled stopReason without refusal settles as failed (never silently interrupted)
    events.length = 0;
    const p4c = adapter.encode({ op: 'submit', id: 's4c', text: 'unrequested-cancel' });
    receive({ id: p4c.id, result: { stopReason: 'cancelled' } });
    const settled4c = events.find(e => e.type === 'settled');
    assert.equal(settled4c.status, 'failed');
    assert.equal(settled4c.refusal, undefined);

    events.length = 0;
    const p5 = adapter.encode({ op: 'submit', id: 's5', text: 'err' });
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } } } });
    receive({ id: 15, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'run_command' } } });
    receive({ id: p5.id, error: { code: -32000, message: 'boom' } });
    const settled5 = events.find(e => e.type === 'settled');
    assert.equal(settled5.status, 'failed');
    assert.equal(settled5.refusal, undefined);
  }

  // 2. agy scoped deny via answer op records declined: true; allowed tool does not
  {
    const { adapter, events, receive } = boot('agy', '1.6.2');
    const p1 = adapter.encode({ op: 'submit', id: 'd1', text: 'work' });
    const args = { Arguments: { to: 'wc-a', text: 'hi', asks: false }, ServerName: 'wheelchair', ToolName: 'wheelchair_message' };
    const tool = { toolCallId: 'c1', name: 'call_mcp_tool', args, rawInput: args };
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { ...tool, sessionUpdate: 'tool_call' } } });
    receive({ id: 21, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: tool, options: [{ kind: 'allow_once', optionId: 'once' }] } });
    const perm = events.find(e => e.type === 'permission');
    assert.ok(perm);
    adapter.encode({ op: 'answer', id: 'ans1', permission: perm.permission, turn: perm.turn, decision: 'deny' });
    receive({ id: p1.id, result: { stopReason: 'end_turn' } });
    const settled = events.find(e => e.type === 'settled');
    assert.equal(settled.status, 'completed');
    assert.deepEqual(settled.refusal, { tool: 'wheelchair_message', declined: true });

    // Allowed scoped tool does NOT record refusal
    events.length = 0;
    const p2 = adapter.encode({ op: 'submit', id: 'd2', text: 'allow' });
    const tool2 = { toolCallId: 'c2', name: 'call_mcp_tool', args, rawInput: args };
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { ...tool2, sessionUpdate: 'tool_call' } } });
    receive({ id: 22, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: tool2, options: [{ kind: 'allow_once', optionId: 'once' }] } });
    const perm2 = events.find(e => e.type === 'permission');
    adapter.encode({ op: 'answer', id: 'ans2', permission: perm2.permission, turn: perm2.turn, decision: 'allow' });
    receive({ id: p2.id, result: { stopReason: 'end_turn' } });
    const settled2 = events.find(e => e.type === 'settled');
    assert.equal(settled2.status, 'completed');
    assert.equal(settled2.refusal, undefined);
  }

  // 3. saveReport skips on refusal with only pre-refusal text, but saves when real text arrives AFTER refusal
  {
    const savedTexts = [];
    const { adapter, events, receive } = boot('agy', '1.6.2', {
      saveReport: (_turn, text) => { savedTexts.push(text); return text ? 'rep-hash' : null; },
    });
    const p1 = adapter.encode({ op: 'submit', id: 'r1', text: 'verify' });
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'partial' } } } });
    receive({ id: 31, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'run_command' } } });
    receive({ id: p1.id, result: { stopReason: 'end_turn' } });
    const settled = events.find(e => e.type === 'settled');
    assert.equal(savedTexts.length, 0);
    assert.equal(settled.status, 'completed');
    assert.equal(settled.missingReport, undefined);
    assert.deepEqual(settled.refusal, { tool: 'run_command', declined: false });

    // Real text streamed AFTER a refusal clears the refusal and preserves the final report
    events.length = 0;
    const p2 = adapter.encode({ op: 'submit', id: 'r2', text: 'verify-recovered' });
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'before tool' } } } });
    receive({ id: 32, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'run_command' } } });
    receive({ method: 'session/update', params: { sessionId: 'sid', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'VERDICT: BLOCKED' } } } });
    receive({ id: p2.id, result: { stopReason: 'end_turn' } });
    const settled2 = events.find(e => e.type === 'settled');
    assert.deepEqual(savedTexts, ['VERDICT: BLOCKED']);
    assert.equal(settled2.status, 'completed');
    assert.equal(settled2.report, 'rep-hash');
    assert.equal(settled2.refusal, undefined);
  }

  // 4. Kimi shares ACP refusal tracking and unrequested-cancel handling
  {
    const { adapter, packets, events, receive } = boot('kimi', '2.10.1');
    const p1 = adapter.encode({ op: 'submit', id: 'k1', text: 'go' });
    receive({ id: 41, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'run_command' } } });
    assert.equal(packets.at(-1).result.outcome.outcome, 'cancelled');
    receive({ id: p1.id, result: { stopReason: 'end_turn' } });
    const settled = events.find(e => e.type === 'settled');
    assert.equal(settled.status, 'completed');
    assert.deepEqual(settled.refusal, { tool: 'run_command', declined: false });

    events.length = 0;
    const p2 = adapter.encode({ op: 'submit', id: 'k2', text: 'unrequested-cancel' });
    receive({ id: p2.id, result: { stopReason: 'cancelled' } });
    assert.equal(events.find(e => e.type === 'settled').status, 'failed');
  }
});

test('Claude reports active assistant text without changing events', () => {
  function run(withTool) {
    const { adapter, events, receive } = fixture('claude', '2.1.348');
    assert.equal(adapter.reportsText, true);
    receive({ type: 'control_response', response: { request_id: 'init', subtype: 'success' } });
    const session_id = events[0].conversation, calls = [];
    const send = () => {};
    const tool = withTool ? { text: (...args) => calls.push(args) } : null;
    const frame = content => adapter.receive({ type: 'assistant', session_id, message: { content } }, send, e => events.push(e), tool);
    frame([{ type: 'text', text: 'early' }]);
    const input = adapter.encode({ op: 'submit', id: 'one', text: 'input' });
    receive(input);
    const turn = events.find(e => e.type === 'started').turn;
    const before = events.length;
    frame([{ type: 'tool_use' }]);
    frame([{ type: 'text', text: 'hello' }, { type: 'thinking' }, { type: 'text', text: ' world' }]);
    adapter.receive({ type: 'assistant', session_id, message: { content: [{ type: 'thinking', thinking: 'private' }] } }, send, e => events.push(e), tool);
    adapter.receive({ type: 'assistant', session_id, narration_block_indexes: [0], message: { content: [{ type: 'thinking', thinking: 'shortened' }] } }, send, e => events.push(e), tool);
    assert.deepEqual(calls, withTool ? [[turn, 'hello world'], [turn, 'shortened', true]] : []);
    return events.slice(before);
  }
  assert.deepEqual(run(true), run(false));
});

test('Codex reports active agent messages without changing events', () => {
  function run(withTool) {
    const adapter = connectors.machine('codex').native({ versionString: '0.178.0', model: 'model', cwd: '/fixture', sandbox: 'read-only' });
    assert.equal(adapter.reportsText, true);
    const packets = [], events = [], calls = [];
    const send = p => packets.push(p), emit = e => events.push(e);
    const receive = frame => adapter.receive(frame, send, emit, withTool ? { text: (...args) => calls.push(args) } : null);
    adapter.start(send);
    receive({ id: packets[0].id, result: {} });
    receive({ id: packets.at(-1).id, result: { thread: { id: 'thread' }, model: 'model' } });
    receive({ method: 'turn/started', params: { threadId: 'thread', turn: { id: 'turn' } } });
    receive({ method: 'item/completed', params: { threadId: 'thread', turnId: 'turn', item: { type: 'agentMessage', id: 'item', text: 'hello' } } });
    assert.deepEqual(calls, withTool ? [['turn', 'hello']] : []);
    return events;
  }
  assert.deepEqual(run(true), run(false));
});

for (const [cli, oldVersion, newVersion] of [['claude', '2.1.348', '2.1.357'], ['kimi', '2.10.1', '2.11.0']]) {
  test(`${cli} refreshed version reaches native launch`, async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const { temp, project, service, api, hubHeader } = require('./helpers/service-fixture');
    const root = await temp(), repo = await project(root), bin = path.join(root, 'versions');
    fs.mkdirSync(bin);
    fs.symlinkSync('/bin/sh', path.join(bin, 'sh'));
    const saved = Object.fromEntries(['HOME', 'PATH', 'KIMI_CODE_HOME', 'CLAUDE_CONFIG_DIR'].map(k => [k, process.env[k]]));
    const account = path.join(root, 'account');
    fs.mkdirSync(path.join(account, 'credentials'), { recursive: true });
    fs.writeFileSync(path.join(account, 'credentials', 'dummy.json'), '{}');
    fs.writeFileSync(path.join(account, 'config.toml'), '[providers."managed:kimi-code".oauth]\noauth_host = "https://auth.kimi.ai"\nkey = "oauth/dummy"\n');
    Object.assign(process.env, { HOME: root, KIMI_CODE_HOME: account, CLAUDE_CONFIG_DIR: account });
    const release = path.join(root, 'release');
    const executable = path.join(bin, cli);
    function install(version, hold = false) {
      const source = `#!${process.execPath}\nconst fs = require('node:fs');\nconst args = process.argv.slice(2);\nif (args[0] === '--version') { ${hold ? `while (!fs.existsSync(${JSON.stringify(release)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);` : ''} console.log(${JSON.stringify(version + (cli === 'claude' ? ' (Claude Code)' : ''))}); process.exit(); }\nif (args[0] === 'auth') { console.log(JSON.stringify({loggedIn:true})); process.exit(); }\nconst send = x => console.log(JSON.stringify(x));\nrequire('node:readline').createInterface({input:process.stdin}).on('line', line => { const m=JSON.parse(line); if (m.type === 'control_request' && m.request_id === 'init') send({type:'control_response',response:{subtype:'success',request_id:'init'}}); if (m.type === 'user') { send(m); send({type:'result',subtype:'success',session_id:m.session_id}); } if (m.method === 'initialize') send({id:m.id,result:{protocolVersion:1}}); if (m.method === 'session/new') send({id:m.id,result:{sessionId:'room'}}); if (m.method === 'session/prompt') send({id:m.id,result:{stopReason:'end_turn'}}); });\n`;
      const next = executable + '.next'; fs.writeFileSync(next, source, { mode: 0o755 });
      if (hold) fs.utimesSync(next, new Date(), new Date(Date.now() + 3000));
      fs.renameSync(next, executable);
    }
    const until = async fn => { const deadline = Date.now() + 15000; let value; while (Date.now() < deadline) { value = await fn(); if (value) return value; await new Promise(r => setTimeout(r, 25)); } assert.fail(`timed out: ${JSON.stringify(value)}`); };
    let env; const threads = ['aabbccdd0011', 'aabbccdd0022'];
    try {
      install(oldVersion);
      env = await service(root, { realGit: true, serviceOptions: { nativePilotProject: repo, nativePilotProviders: [cli], kimiVersionTimeoutMs: 30000 } });
      process.env.PATH = `${bin}:${process.env.PATH}`;
      const versions = [], start = env.instance.nativeOwners.start.bind(env.instance.nativeOwners);
      env.instance.nativeOwners.start = (config, ...args) => { versions.push(config.versionString); return start(config, ...args); };
      await until(() => env.instance.cliStatus(cli).version?.includes(oldVersion));
      const launch = async (index, version) => {
        const thread = threads[index], name = `wc-${thread}-lead`;
        const response = await api(env, 'POST', '/v1/sessions', { name, thread_id: thread, role: 'lead', cli, project_dir: repo, token: `tok-${index}`, required_native_protocol: 1 }, hubHeader);
        assert.equal(response.status, 201, JSON.stringify(response.body));
        assert.equal(response.body.transport, 'native');
        assert.equal(versions.at(-1), version);
        await until(async () => { const handle = [...env.instance.nativeOwners.owners.values()].find(h => h.thread === thread); if (!handle) return false; const state = await env.instance.nativeOwners.inspect(handle.launch); return state.work === 'settled' || state.work === 'idle'; });
        await until(() => env.instance.nativeOwners.stopThread(thread));
      };
      await launch(0, oldVersion);
      install(newVersion, cli === 'kimi');
      if (cli === 'kimi') { const status = env.instance.cliStatus(cli); assert.equal(status.version, undefined); assert.match(status.problem, /Checking Kimi Code's version/); fs.writeFileSync(release, 'go'); }
      await until(() => env.instance.cliStatus(cli).version?.includes(newVersion));
      await launch(1, newVersion);
    } finally {
      if (env) { fs.writeFileSync(release, 'go'); for (const thread of threads) await until(() => env.instance.nativeOwners.stopThread(thread)); await env.close(); }
      for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    }
  });
}

// The hub sends bases with a start. The operator's members and a parent recorded
// before a base was known carry none.
function basedGroup() {
  const repos = [{ alias: 'primary', path: '/one' }, { alias: 'other', path: '/two' }];
  const based = repos.map(r => ({ ...r, base_branch: 'dev', default_branch: 'dev' }));
  const recorded = { primary: 'primary', id: 'm', repos };
  const group = { ...recorded, repos: based };
  const members = [[based[0], { ...based[1], alias: 'renamed' }], [based[0], { ...based[1], path: '/three' }],
    based.slice(0, 1), [...based, { alias: 'extra', path: '/three' }]];
  const groups = [{ ...group, id: 'other' }, { ...group, primary: 'other' }, ...members.map(list => ({ ...group, repos: list }))];
  return { repos, recorded, group, members, groups };
}

test('a group that differs only in its bases keeps native lead, helper, worker and verifier selection', () => {
  const { select, preflight, startup } = require('../lib/native/selection');
  const { repos, recorded, group, members, groups } = basedGroup();
  const service = { options: startup({ nativePilotProject: '/one', nativePilotChildren: 'true',
    nativePilotPlanning: 'true', nativePilotMembers: JSON.stringify(repos) }), sessions: {} };
  const paths = root => Object.fromEntries(repos.map(r =>
    [r.alias, { path: r.path, worktree: root + '/' + r.alias, branch: 'wc/t' }]));
  const shared = { worktree: '/group', primary_worktree: '/group/primary', branch: 'wc/t', repos: paths('/group') };
  const lead = { role: 'lead', thread_id: 't', cli: 'codex', project_dir: '/one', multi_repo: group };
  const start = (input, session = {}, over = {}) => select(service, input, connectors.machine(input.cli), session, over);
  assert.equal(start(lead), 'lead');
  for (const list of members) assert.equal(start({ ...lead, multi_repo: { ...group, repos: list } }), null);

  // A stream lead whose saved session has no base yet.
  service.options.nativePilotProviders = ['pi'];
  const session = { ...shared, multi_repo: recorded, primary_worktree: '/group/primary' };
  assert.equal(start({ ...lead, cli: 'pi' }, session), 'lead');
  assert.equal(start({ ...lead, cli: 'pi' }, { ...session, multi_repo: group }), 'lead');
  for (const changed of groups) assert.equal(start({ ...lead, cli: 'pi', multi_repo: changed }, session), null);

  const parent = { role: 'lead', thread_id: 't', transport: 'native', session_instance: 'p', multi_repo: recorded, ...shared };
  service.sessions.parent = parent;
  const helper = () => start({ ...lead, role: 'researcher', started_by: 'parent' }, { ...shared, started_by_instance: 'p' });
  assert.equal(helper(), 'researcher');
  for (const changed of groups) {
    parent.multi_repo = changed;
    assert.equal(helper(), null);
  }

  if (process.platform !== 'linux') return;
  Object.assign(service.options, { nativePilotBuilds: true, nativePilotWorkerWrites: true, nativePilotSandbox: '/usr/bin/bwrap' });
  const comparison_build = { mode: 'comparison' };
  Object.assign(parent, { role: 'sub-lead', comparison_launch: 'started', comparison_build });
  const child = { worktree: '/child', primary_worktree: '/child/primary', branch: 'wc/t', repos: paths('/child'), started_by_instance: 'p', created_worktree: true };
  for (const [role, comparison_report, profile] of [['verifier', { revision: { primary: 'a'.repeat(40) } }, 'verifier'],
    ['worker', { task: 'one', acceptance_id: 'accepted' }, 'build-worker']]) {
    const input = { ...lead, cli: 'pi', role, started_by: 'parent', comparison_build, comparison_report, required_native_protocol: 1 };
    parent.multi_repo = recorded;
    assert.equal(start(input, child, { guarded: true }), profile);
    assert.doesNotThrow(() => preflight(service, input, connectors.machine('pi')));
    for (const list of members) assert.throws(() => preflight(service,
      { ...input, multi_repo: { ...group, repos: list } }, connectors.machine('pi')), { status: 409 });
    for (const changed of groups) {
      parent.multi_repo = changed;
      assert.equal(start(input, child, { guarded: true }), null);
    }
  }
});

test('the worker edit tool accepts a group that differs only in its bases and no other group', async t => {
  if (process.platform !== 'linux') return t.skip('Linux sandbox');
  const fs = require('node:fs');
  const path = require('node:path');
  const { edit } = require('../lib/native/edit');
  const { binding } = require('../lib/native/build');
  const { repos, recorded, group, members, groups } = basedGroup();
  const root = fs.realpathSync(require('../../test-support/run-dir').makeTempSync('native-group-edit-'));
  const checkout = path.join(root, 'worker'), cwd = path.join(checkout, 'primary');
  fs.mkdirSync(cwd, { recursive: true });
  const exec = require('node:util').promisify(require('node:child_process').execFile);
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '--quiet', '--initial-branch=work');
  git('config', 'user.email', 'worker@localhost');
  git('config', 'user.name', 'worker');
  git('commit', '-qm', 'initial', '--allow-empty');
  let base = git('rev-parse', 'HEAD');
  const common = { status: 'ready', thread_id: 'thread', comparison_launch: 'started', comparison_instance: 'fixture',
    comparison_build: { mode: 'comparison' } };
  const parent = { ...common, role: 'sub-lead', name: 'builder', session_instance: 'b', worktree: root,
    primary_worktree: path.join(root, 'primary'), repos: Object.fromEntries(repos.map(r => [r.alias, { path: r.path, worktree: path.join(root, r.alias) }])) };
  const worker = { ...common, role: 'worker', name: 'worker', cli: 'pi', session_instance: 'w', worktree: checkout,
    started_by: 'builder', started_by_instance: 'b', branch: 'work', multi_repo: group, primary_worktree: cwd,
    repos: Object.fromEntries(repos.map(r => [r.alias, { path: r.path, worktree: path.join(checkout, r.alias), branch: 'work' }])),
    native_edit_base: { primary: base }, native_edit_project: '/one', created_worktree: true,
    comparison_report: { task: 'task', acceptance_id: 'accept' } };
  const owners = new Map();
  const service = { options: { nativePilotProject: '/one', nativePilotSandbox: '/usr/bin/bwrap', nativePilotProviders: ['pi'],
    nativePilotWorkerWrites: true, nativePilotBuilds: true, nativePilotChildren: true, nativePilotPlanning: true },
    sessions: { builder: parent, worker }, archiveFenced: () => false,
    nativeOwners: { owners, matches: (owner, s) => owner.launch === s.name,
      inspect: async name => ({ process: 'running', buildBinding: owners.get(name).buildBinding }) },
    comparison: { journal: { status: async () => ({ reports: [] }) } } };
  const run = async (bin, args, options) => exec(bin, args, options).then(result => ({ ok: true, ...result }),
    error => ({ ok: false, status: error.code }));
  const save = async (file, list, parentGroup) => {
    service.options.nativePilotMembers = list;
    parent.multi_repo = parentGroup;
    // The launch bindings follow the records, so only the group checks can refuse.
    for (const s of [parent, worker]) owners.set(s.name, { launch: s.name, buildBinding: binding(s), workerCheckout: s.worktree });
    return edit(service, worker, { repo: 'primary', file, base, content: 'new', message: 'Save', action: 'write' }, run, () => []);
  };
  base = (await save('first', repos, recorded)).commit;
  for (const list of members) await assert.rejects(save('refused', list, recorded), /worker edit unavailable/);
  for (const changed of groups) await assert.rejects(save('refused', repos, changed), /worker edit unavailable/);
  assert.equal(git('rev-parse', 'HEAD'), base);
  const second = await save('second', repos, recorded);
  assert.equal(git('show', second.commit + ':second'), 'new');
});

test('a live multi-repository lead keeps its documents when a base changes, and not when a path does', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { binding, document } = require('../lib/native/documents');
  const { digest } = require('../lib/native/journal');
  const { identity } = require('../lib/thread-branch');
  const root = fs.realpathSync(require('../../test-support/run-dir').makeTempSync('native-group-docs-'));
  const worktree = path.join(root, 'group'), cwd = path.join(worktree, 'primary');
  fs.mkdirSync(cwd, { recursive: true });
  const exec = require('node:util').promisify(require('node:child_process').execFile);
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '--quiet', '--initial-branch=work');
  git('config', 'user.email', 'lead@localhost');
  git('config', 'user.name', 'lead');
  git('commit', '-qm', 'initial', '--allow-empty');
  const repos = [{ alias: 'primary', path: '/one' }, { alias: 'other', path: '/two' }];
  // The hub's key order before members carried bases.
  const recorded = { id: 'm', primary: 'primary', repos };
  const withBase = base => ({ ...recorded, repos: repos.map(r => ({ ...r, base_branch: base, default_branch: base, repository_default: 'main' })) });
  const checkouts = base => Object.fromEntries(repos.map(r => [r.alias, { path: r.path, worktree: path.join(worktree, r.alias),
    branch: 'work', default_branch: base, origin_slug: 'owner/' + r.alias }]));
  const session = { name: 'lead', role: 'lead', cli: 'codex', status: 'ready', thread_id: 't', session_instance: 'i',
    native_plan: 'plan', worktree, branch: 'work', primary_worktree: cwd, multi_repo: withBase('main'),
    repos: checkouts('main'), default_branch: 'main' };
  fs.mkdirSync(path.join(root, 'native-plans'));
  fs.writeFileSync(path.join(root, 'native-plans', digest(['/one', 't']) + '.json'),
    JSON.stringify({ checkout: digest([worktree, identity('work', 't'), cwd, recorded]), slug: 'plan' }));
  const owner = { restartProject: '/one', documentBinding: binding(session) };
  const service = { stateDir: root, options: { nativePilotProject: '/one', nativePilotChildren: true, nativePilotPlanning: true,
    nativePilotDocuments: '@thread' }, sessions: { lead: session },
    nativeOwners: { owners: new Map([['lead', owner]]), matches: () => true }, archiveFenced: () => false };
  const run = async (bin, args, options) => exec(bin, args, options).then(result => ({ ok: true, ...result }),
    error => ({ ok: false, status: error.code }));
  const file = 'docs/plans/plan/IDEA.md';
  const read = () => document(service, session, { operation: 'read-document', file }, run);
  const expected = { base: git('rev-parse', 'HEAD'), file, content: null };
  assert.deepEqual(await read(), expected);
  Object.assign(session, { multi_repo: withBase('dev'), repos: checkouts('dev'), default_branch: 'dev' });
  assert.deepEqual(await read(), expected);

  session.repos.other.origin_slug = 'owner/changed';
  await assert.rejects(read(), /document outside assignment/);
  session.repos = checkouts('dev');
  service.options.nativePilotMembers = [repos[0], { alias: 'other', path: '/three' }];
  await assert.rejects(read(), /document outside assignment/);
  service.options.nativePilotMembers = repos;
  session.multi_repo.repos[1].path = '/three';
  await assert.rejects(read(), /plan assignment changed/);
  session.multi_repo = withBase('dev');
  assert.deepEqual(await read(), expected);
  delete service.options.nativePilotMembers;
  const written = await document(service, session, { file, base: expected.base, content: 'Group idea', message: 'Save idea' }, run, () => []);
  assert.equal(git('show', written.commit + ':' + file), 'Group idea');
});

test('command access follows enrollment, modes, and terminal access', () => {
  const { commandAccess } = require('../lib/native/selection');
  const options = { nativePilotProject: ['/project'], nativeShellProjects: ['/project'] };
  const facts = { role: 'worker', project: '/project', permission_mode: 'bypass', codex_mode: 'unrestricted' };
  for (const cli of ['codex', 'claude', 'pi', 'kimi', 'agy'])
    assert.equal(commandAccess(options, { ...facts, cli }), 'full', cli);
  assert.equal(commandAccess(options, { ...facts, cli: 'pi', role: 'reviewer' }), 'read');
  for (const changed of [{ permission_mode: 'auto' }, { codex_mode: 'sandboxed' }, { assistant: true },
    { project_lead: true }, { project_lead_helper: true }, { project: '/other' }])
    assert.equal(commandAccess(options, { ...facts, cli: 'codex', ...changed }), null);
  assert.equal(commandAccess({ ...options, nativeReadOnlyTools: true }, { ...facts, cli: 'codex' }), null);
  assert.equal(commandAccess({ nativePilotProject: ['/project'] }, { ...facts, cli: 'codex' }), null);
});

test('enrolled groups admit granted builds and bind each checkout to the parent', () => {
  const { select, preflight } = require('../lib/native/selection');
  const repos = [{ alias: 'primary', path: '/one' }, { alias: 'other', path: '/two' }];
  const multi_repo = { id: 'group', primary: 'primary', repos };
  const record = (worktree, branch = 'work') => ({ worktree, branch, primary_worktree: worktree + '/primary', multi_repo,
    repos: Object.fromEntries(repos.map(r => [r.alias, { path: r.path, worktree: worktree + '/' + r.alias, branch }])) });
  const options = { nativePilotProject: ['/one'], nativeShellProjects: ['/one'], nativePilotChildren: true,
    nativePilotPlanning: true, nativePilotBuilds: true, nativePilotWorkerWrites: true, nativePilotBuildMerges: true,
    nativePilotDocuments: '@thread', nativePilotProviders: ['claude'] };
  const lead = { ...record('/lead'), role: 'lead', thread_id: 'thread', native_project: '/one', session_instance: 'lead', transport: 'native', status: 'ready' };
  const service = { options, sessions: { lead } };
  const input = { project_dir: '/one', cli: 'claude', permission_mode: 'bypass', codex_mode: 'unrestricted',
    thread_id: 'thread', multi_repo, required_native_protocol: 1 };
  const start = (request, session, guarded = false) => select(service, request, connectors.machine(request.cli), session, { guarded });
  assert.equal(start({ ...input, role: 'lead' }, lead), 'lead');
  const build = { mode: 'standalone', id: 'one' };
  const sub = { ...lead, role: 'sub-lead', session_instance: 'sub', started_by_instance: 'lead', comparison_build: build, comparison_launch: 'started' };
  const subInput = { ...input, role: 'sub-lead', started_by: 'lead', comparison_build: build };
  assert.equal(start(subInput, sub, true), 'sub-lead');
  assert.doesNotThrow(() => preflight(service, subInput, connectors.machine('claude')));
  const single = { ...subInput, multi_repo: undefined, permission_mode: 'auto' };
  const singleLead = { ...lead, multi_repo: undefined, repos: undefined };
  const legacy = { ...service, sessions: { lead: singleLead } };
  const singleSub = { ...sub, multi_repo: undefined, repos: undefined };
  for (const modes of [{ permission_mode: 'auto' }, { permission_mode: 'bypass', codex_mode: 'sandboxed' }]) {
    const request = { ...single, ...modes, cli: 'codex' };
    const adapter = connectors.machine('codex');
    assert.equal(select(legacy, request, adapter, singleSub, { guarded: true }), 'sub-lead');
    assert.doesNotThrow(() => preflight(legacy, request, adapter));
  }
  for (const cli of ['claude', 'kimi']) {
    const request = { ...single, cli };
    const adapter = connectors.machine(cli);
    const selected = { ...legacy, options: { ...options, nativePilotProviders: [cli] } };
    assert.equal(select(selected, request, adapter, singleSub, { guarded: true }), null);
    assert.throws(() => preflight(selected, request, adapter), { status: 409 });
  }
  service.sessions.sub = sub;
  const child = { ...record('/child', 'child-branch'), created_worktree: true, started_by_instance: 'sub' };
  for (const role of ['worker', 'verifier']) {
    const unbound = { ...input, role, started_by: 'lead', branch: 'child-branch' };
    assert.equal(start(unbound, { ...child, started_by_instance: 'lead' }), role);
    const request = { ...input, role, started_by: 'sub', comparison_build: build, branch: 'child-branch' };
    assert.equal(start(request, child, true), role);
    assert.doesNotThrow(() => preflight(service, request, connectors.machine('claude')));
    assert.equal(start({ ...request, comparison_report: { task: 'wrong' } }, child, true), null);
    assert.equal(start({ ...request, comparison_build: { ...build, id: 'other' } }, child, true), null);
    assert.equal(start(request, { ...child, worktree: sub.worktree }, true), null);
    sub.status = 'stopped'; assert.equal(start(request, child, true), null); sub.status = 'ready';
    const changed = { ...multi_repo, repos: [repos[0], { ...repos[1], path: '/three' }] };
    assert.equal(start({ ...request, multi_repo: changed }, child, true), null);
    assert.equal(start(request, { ...child, repos: { ...child.repos, other: { ...child.repos.other, worktree: '/wrong' } } }, true), null);
    if (role === 'worker') {
      assert.equal(start(request, { ...child, created_worktree: false, replaced_checkout: true }, true), 'worker');
      assert.equal(start(request, { ...child, created_worktree: false }, true), null);
      assert.equal(start(request, { ...child, branch: 'different' }, true), null);
    }
    const comparison_build = { mode: 'comparison', id: 'two' };
    sub.comparison_build = comparison_build;
    const comparison_report = role === 'worker' ? { task: 'task', acceptance_id: 'id' } : { revision: 'a' };
    assert.equal(start({ ...request, comparison_build, comparison_report }, child, true), role === 'worker' ? 'build-worker' : 'verifier');
    sub.comparison_build = build;
  }
  options.nativePilotWorkerWrites = false;
  assert.equal(start({ ...input, role: 'worker', started_by: 'lead' }, { ...child, started_by_instance: 'lead' }), 'worker');
  const boundWorker = { ...input, role: 'worker', started_by: 'sub', comparison_build: build };
  assert.equal(start(boundWorker, child, true), null);
  assert.throws(() => preflight(service, boundWorker, connectors.machine('claude')), { status: 409 });
  options.nativePilotWorkerWrites = true;
  const researcher = { ...sub, started_by_instance: 'sub' };
  assert.equal(start({ ...input, role: 'researcher', started_by: 'sub' }, researcher), 'researcher');
  for (const cli of ['claude', 'codex'])
    assert.equal(start({ ...input, cli, role: 'researcher', started_by: 'sub', permission_mode: 'auto' }, researcher), null);
  const legacyResearcher = { ...legacy, sessions: { sub: singleSub } };
  assert.equal(select(legacyResearcher, { ...single, role: 'researcher', started_by: 'sub', comparison_build: undefined },
    connectors.machine('claude'), { ...singleSub, started_by_instance: 'sub' }, {}), 'researcher');
  options.nativePilotMembers = [repos[0], { ...repos[1], path: '/three' }];
  assert.equal(start({ ...input, role: 'lead' }, lead), null);
});

test('installed runtime ignores legacy sandbox and group settings on every platform', () => {
  const { configured } = require('../lib/native/selection');
  const base = { host: 'localhost' };
  const policy = { protocol: 1, projects: ['/one'], members: [{}], sandbox: '/missing/bwrap' };
  const options = configured(policy, base);
  assert.equal(options.nativeEveryProject, true);
  assert.equal(options.nativePilotMembers, undefined);
  assert.equal(options.nativePilotSandbox, undefined);
});

test('registered group leads remain discoverable without a member list', () => {
  const { discovery, workspace } = require('../lib/native/selection');
  const repos = [{ alias: 'primary', path: '/one' }, { alias: 'other', path: '/two' }];
  const multi_repo = { id: 'group', primary: 'primary', repos };
  const session = { name: 'lead', cli: 'claude', role: 'lead', native_project: '/one', status: 'ready',
    permission_mode: 'bypass', codex_mode: 'unrestricted', thread_id: 'thread', session_instance: 'i',
    worktree: '/group', branch: 'branch', primary_worktree: '/group/primary', multi_repo,
    repos: Object.fromEntries(repos.map(r => [r.alias, { path: r.path, worktree: '/group/' + r.alias, branch: 'branch' }])) };
  const owner = { launch: { name: 'lead' }, restartProject: '/one', restartWorkspace: workspace(session) };
  const service = { options: { nativePilotProject: ['/one'], nativeShellProjects: ['/one'], nativePilotPlanning: true,
    nativePilotChildren: true, nativePilotProviders: ['claude'] }, sessions: { lead: session },
    nativeOwners: { owners: new Map([['lead', owner]]), matches: () => true } };
  assert.deepEqual(discovery(service).native_restart_sessions, [{ name: 'lead', instance: 'i' }]);
  session.repos.other.worktree = '/wrong';
  assert.deepEqual(discovery(service).native_restart_sessions, []);
});

test('disabling build merges preserves comparison sub-lead admission by provider', () => {
  const { select, preflight } = require('../lib/native/selection');
  const options = { nativePilotProject: '/one', nativeShellProjects: ['/one'], nativePilotChildren: true,
    nativePilotBuilds: true, nativePilotWorkerWrites: true, nativePilotBuildMerges: false,
    nativePilotDocuments: '@thread', nativePilotProviders: ['claude'] };
  const parent = { role: 'lead', thread_id: 't', session_instance: 'p', transport: 'native', worktree: '/lead', branch: 'branch' };
  const service = { options, sessions: { parent } };
  for (const cli of ['codex', 'claude']) {
    const input = { role: 'sub-lead', cli, project_dir: '/one', thread_id: 't', started_by: 'parent',
      permission_mode: 'bypass', codex_mode: 'unrestricted', comparison_build: { mode: 'comparison' }, required_native_protocol: 1 };
    const result = select(service, input, connectors.machine(cli), { worktree: '/lead', branch: 'branch', started_by_instance: 'p' }, { guarded: true });
    assert.equal(result, cli === 'codex' ? 'sub-lead' : null);
    if (cli === 'codex') assert.doesNotThrow(() => preflight(service, input, connectors.machine(cli)));
    else assert.throws(() => preflight(service, input, connectors.machine(cli)), /required native launch unavailable/);
  }
});

test('Pi terminal reviewer arguments remain unchanged without native runtime', () => {
  const path = require('node:path');
  const fs = require('node:fs');
  const root = require('../../test-support/run-dir').makeTempSync('pi-terminal-');
  const adapter = connectors.machine('pi');
  const context = { stateDir: root, promptPath: path.join(root, 'prompt') };
  const session = { name: 'fixture', cli_session_id: 'conversation' };
  const reviewer = adapter.command({ role: 'reviewer' }, session, root, context).argv;
  assert.deepEqual(reviewer.slice(1), ['--provider', 'openrouter', '--model', 'openrouter/auto', '--session-id', 'conversation',
    '--approve', '-e', path.join(root, 'settings', 'fixture-pi.js'), '--append-system-prompt', context.promptPath,
    '--tools', 'read,grep,find,ls']);
  const worker = adapter.command({ role: 'worker' }, session, root, context).argv;
  assert.deepEqual(worker, reviewer.slice(0, -2));
  assert.equal(fs.existsSync(path.join(root, 'settings', 'fixture-pi.js')), true);
});

const ownToolLists = {
  claude: { full: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Agent', 'Skill'], helper: ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch'], read: ['Read', 'Glob', 'Grep'] },
  pi: { full: ['read', 'edit', 'write', 'grep', 'find', 'ls'], read: ['read', 'grep', 'find', 'ls'] },
  kimi: { full: ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'ReadMediaFile', 'WebSearch', 'FetchURL', 'Agent', 'Skill'], read: ['Read', 'Glob', 'Grep', 'ReadMediaFile'] },
  agy: { full: ['read_file', 'write_file', 'edit_file', 'search_web', 'invoke_subagent'], read: ['read_file'] },
};

test('native adapters own exactly the granted file and web tools', () => {
  for (const [cli, expected] of Object.entries(ownToolLists)) {
    const ownTools = connectors.machine(cli).native.ownTools;
    for (const access of ['full', 'read', 'helper']) assert.deepEqual(ownTools(access), expected[access] || [], cli + ' ' + access);
    for (const access of [undefined, null, '', 'other']) assert.deepEqual(ownTools(access), [], cli);
  }
});

test('Claude and Pi launch with exactly their granted tools and preserve ungranted arguments', () => {
  for (const [cli, versionString] of [['claude', '2.1.348'], ['pi', '1.10.0']]) {
    const config = { cli, versionString, sandbox: 'read-only', cwd: '/fixture', conversation: 'conversation',
      ...(cli === 'pi' ? { provider: 'provider', model: 'model' } : {}) };
    const factory = connectors.machine(cli).native;
    const base = cli === 'claude'
      ? ['claude', '-p', '--verbose', '--input-format', 'stream-json', '--output-format', 'stream-json',
        '--replay-user-messages', '--include-partial-messages', '--tools', '', '--strict-mcp-config', '--resume', 'conversation']
      : ['pi', '--mode', 'rpc', '--provider', 'provider', '--model', 'model', '--no-tools', '--no-extensions', '--no-skills', '--session-id', 'conversation'];
    assert.deepEqual(factory(config).argv, base);
    for (const access of ['full', 'read', 'helper']) {
      const expected = [...base];
      if (cli === 'claude') {
        expected[expected.indexOf('--tools') + 1] = (ownToolLists[cli][access] || []).join(',');
        if (ownToolLists[cli][access]?.length) expected.splice(expected.indexOf('--strict-mcp-config') + 1, 0, '--allowedTools', ownToolLists[cli][access].join(','));
      } else {
        if (ownToolLists[cli][access]?.length) expected.splice(expected.indexOf('--no-tools'), 1, '--tools', ownToolLists[cli][access].join(','));
        if (access === 'full') {
          expected[expected.indexOf('--tools') + 1] += ',codemode';
          expected.splice(expected.indexOf('--no-extensions') + 1, 0, '-e', 'builtin:mcp', '-e', 'builtin:codemode', '--approve');
          expected.splice(expected.indexOf('--no-skills'), 1);
        }
      }
      const argv = factory({ ...config, commandAccess: access, ownAccess: access }).argv;
      assert.deepEqual(argv, expected);
      assert.ok(!argv.some(arg => /(^|,)(Bash|bash)(,|$)/.test(arg)));
    }
    const withServer = { ...config, agentTools: 'messaging', toolFile: '/private/tools.json' };
    const oldArgs = factory(withServer).argv;
    const granted = factory({ ...withServer, commandAccess: 'full', ownAccess: 'full' }).argv;
    const flag = cli === 'claude' ? '--allowedTools' : '--tools';
    const addedTools = ['wheelchair_read_attachment', 'wheelchair_shell', 'wheelchair_shell_wait']
      .map(name => cli === 'claude' ? 'mcp__wheelchair__' + name : name);
    assert.equal(granted[granted.indexOf(flag) + 1],
      [oldArgs[oldArgs.indexOf(flag) + 1], ...addedTools, ...ownToolLists[cli].full, ...(cli === 'pi' ? ['codemode'] : [])].join(','));
    if (cli === 'pi') {
      const reader = factory({ ...config, role: 'reviewer', agentTools: 'reviewer', commandAccess: 'read', ownAccess: 'read', toolFile: withServer.toolFile }).argv;
      assert.deepEqual(reader[reader.indexOf(flag) + 1].split(','),
        ['wheelchair_read_context', 'wheelchair_ack_context', 'wheelchair_read_attachment', ...ownToolLists.pi.read]);
    }
  }
});

function ownAcpFixture(cli, commandAccess, permissionMode = 'bypass') {
  const versionString = cli === 'kimi' ? '2.10.1' : '1.6.2';
  const adapter = connectors.machine(cli).native({ cli, versionString, commandAccess, ownAccess: commandAccess, permissionMode,
    sandbox: 'read-only', cwd: '/fixture', agentTools: 'messaging', toolFile: '/private/tools.json' });
  const packets = [], events = [];
  const send = packet => packets.push(packet);
  const receive = frame => adapter.receive(frame, send, event => events.push(event));
  adapter.start(send);
  receive({ id: packets[0].id, result: { protocolVersion: 1 } });
  receive({ id: packets[1].id, result: { sessionId: 'sid' } });
  const update = (data, sessionId = 'sid') => receive({ method: 'session/update', params: { sessionId, update: data } });
  const ask = (id, toolCall, sessionId = 'sid') => {
    receive({ id, method: 'session/request_permission', params: { sessionId, toolCall,
      options: [{ kind: 'allow_once', optionId: 'approve_once' }, { kind: 'allow_always', optionId: 'approve_always' }] } });
    return packets.at(-1);
  };
  const tool = (id, name) => cli === 'kimi' ? { toolCallId: id, title: name, kind: 'edit', status: 'pending' } :
    { toolCallId: id, name, args: { path: '/fixture/file' }, rawInput: { path: '/fixture/file' }, status: 'pending', kind: 'edit', title: 'Reading file' };
  const start = () => adapter.encode({ op: 'submit', id: 'prompt', text: 'work' });
  return { adapter, packets, events, receive, update, ask, tool, start };
}

for (const cli of ['kimi', 'agy']) {
  test(cli + ' approves exact recorded own tools and refuses other names', () => {
    const f = ownAcpFixture(cli, 'full');
    const prompt = f.start();
    const name = cli === 'kimi' ? 'Write' : 'write_file';
    const own = f.tool('own', name);
    f.update({ ...own, sessionUpdate: 'tool_call' });
    assert.deepEqual(f.ask(1, own).result.outcome, { outcome: 'selected', optionId: 'approve_once' });
    for (const [index, bad] of (cli === 'kimi' ? ['Bash', 'WriteExtra', 'AgentExtra'] : ['run_command', 'write_file_extra', 'swarm']).entries()) {
      const call = f.tool('bad' + index, bad);
      f.update({ ...call, sessionUpdate: 'tool_call' });
      assert.equal(f.ask(2 + index, call).result.outcome.outcome, 'cancelled');
      if (cli === 'agy') {
        f.receive({ id: prompt.id, result: { stopReason: 'end_turn' } });
        assert.deepEqual(f.events.findLast(e => e.type === 'settled').refusal, { tool: bad, declined: false });
        if (index < 2) Object.assign(prompt, f.start());
      }
    }
  });

  test(cli + ' own tool permissions require the matching active call exactly once', () => {
    const f = ownAcpFixture(cli, 'full');
    const name = cli === 'kimi' ? 'Write' : 'write_file';
    const call = f.tool('call', name);
    assert.equal(f.ask(1, call).result.outcome.outcome, 'cancelled');
    f.start();
    f.update({ ...call, sessionUpdate: 'tool_call' });
    assert.equal(f.ask(2, call, 'other').result.outcome.outcome, 'cancelled');
    assert.equal(f.ask(3, { ...call, toolCallId: 'unknown' }).result.outcome.outcome, 'cancelled');
    const changed = cli === 'kimi' ? { ...call, rawInput: { path: 'changed' } } :
      { ...call, args: { path: 'changed' }, rawInput: { path: 'changed' } };
    assert.equal(f.ask(4, changed).result.outcome.outcome, 'cancelled');
    if (cli === 'agy') assert.equal(f.ask(5, { ...call, rawInput: { path: 'changed' } }).result.outcome.outcome, 'cancelled');
    assert.equal(f.ask(6, call).result.outcome.outcome, 'selected');
    assert.equal(f.ask(7, call).result.outcome.outcome, 'cancelled');
  });

  test(cli + ' refuses own tools without a grant', () => {
    const f = ownAcpFixture(cli);
    f.start();
    const call = f.tool('call', cli === 'kimi' ? 'Write' : 'write_file');
    f.update({ ...call, sessionUpdate: 'tool_call' });
    assert.equal(f.ask(1, call).result.outcome.outcome, 'cancelled');
  });

  test(cli + ' releases finished calls and keeps an open call', () => {
    const f = ownAcpFixture(cli, 'full');
    f.start();
    const name = cli === 'kimi' ? 'Read' : 'read_file';
    const open = f.tool('open', name);
    f.update({ ...open, sessionUpdate: 'tool_call' });
    for (let i = 0; i < 260; i++) {
      const call = f.tool('done' + i, name);
      f.update({ ...call, sessionUpdate: 'tool_call' });
      assert.equal(f.ask(i + 1, call).result.outcome.outcome, 'selected');
      f.update({ sessionUpdate: 'tool_call_update', toolCallId: call.toolCallId, status: i % 2 ? 'failed' : 'completed', title: 'Finished' });
    }
    const next = f.tool('next', name);
    f.update({ ...next, sessionUpdate: 'tool_call' });
    assert.equal(f.ask(300, next).result.outcome.outcome, 'selected');
    assert.equal(f.ask(301, open).result.outcome.outcome, 'selected');
  });

  test(cli + ' completed update delivers the user-approved Wheelchair tool receipt', () => {
    const f = ownAcpFixture(cli, 'full', 'auto');
    f.start();
    const args = { ServerName: 'wheelchair', ToolName: 'wheelchair_message', Arguments: {} };
    const call = { toolCallId: 'message', ...(cli === 'kimi' ? { title: 'mcp__wheelchair__wheelchair_message' } :
      { name: 'call_mcp_tool', args, rawInput: args }) };
    f.update({ ...call, sessionUpdate: 'tool_call' });
    f.ask(1, call);
    const permission = f.events.find(e => e.type === 'permission');
    assert.ok(permission);
    f.adapter.encode({ op: 'answer', id: 'answer', permission: permission.permission, turn: permission.turn, decision: 'allow' });
    f.update({ sessionUpdate: 'tool_call_update', toolCallId: 'message', status: 'completed' });
    assert.equal(f.events.filter(e => e.type === 'receipt' && e.submit === 'answer').length, 1);
  });

  test(cli + ' names own tools correctly for manual review', () => {
    const f = ownAcpFixture(cli, 'full', 'auto');
    f.start();
    const call = f.tool('own', cli === 'kimi' ? 'Write' : 'write_file');
    f.update({ ...call, sessionUpdate: 'tool_call' });
    f.ask(1, call);
    const permission = f.events.find(e => e.type === 'permission');
    assert.equal(f.adapter.review(permission.permission).command, 'Tool ' + (cli === 'kimi' ? 'Write' : 'write_file') + '()');
  });
}

test('Claude passes the saved compaction limit for new and resumed conversations', () => {
  const base = { cli: 'claude', versionString: '2.1.358', sandbox: 'read-only', cwd: '/fixture' };
  for (const conversation of [undefined, 'existing']) {
    const without = connectors.machine('claude').native({ ...base, conversation }).argv;
    const withLimit = connectors.machine('claude').native({ ...base, conversation, compaction_limit: 150000 }).argv;
    assert.equal(without.includes('--autocompact'), false);
    assert.equal(withLimit.filter(arg => arg === '--autocompact').length, 1);
    const index = withLimit.indexOf('--autocompact');
    assert.equal(withLimit[index + 1], '150000');
    assert.deepEqual(withLimit.toSpliced(index, 2).slice(0, -1), without.slice(0, -1));
    assert.equal(withLimit.at(-2), conversation ? '--resume' : '--session-id');
  }
});

test('Codex combines compaction with existing thread configuration', () => {
  const base = { cli: 'codex', versionString: '0.180.0', cwd: '/fixture', model: 'model', sandbox: 'read-only' };
  const servers = { project_demo: { command: 'tool' } };
  const worker = { sandbox: 'workspace-write', agentTools: 'worker-write' };
  const sandbox = { network_access: false, exclude_tmpdir_env_var: true, exclude_slash_tmp: true, writable_roots: [] };
  function params(config) {
    const adapter = connectors.machine('codex').native({ ...base, ...config });
    const packets = [], send = p => packets.push(p);
    adapter.start(send); adapter.receive({ id: packets[0].id, result: {} }, send, () => {});
    assert.equal(packets.at(-1).method, config.conversation ? 'thread/resume' : 'thread/start');
    return packets.at(-1).params;
  }
  for (const conversation of [undefined, 'thread']) {
    assert.deepEqual(params({ conversation, compaction_limit: 150000 }).config, { model_auto_compact_token_limit: 150000 });
    assert.equal(Object.hasOwn(params({ conversation }), 'config'), false);
    assert.deepEqual(params({ conversation, projectServers: servers }).config, { mcp_servers: servers });
  }
  assert.deepEqual(params(worker).config, { sandbox_workspace_write: sandbox });
  assert.deepEqual(params({ ...worker, projectServers: servers }).config, { sandbox_workspace_write: sandbox, mcp_servers: servers });
  assert.deepEqual(params({ ...worker, projectServers: servers, compaction_limit: 150000 }).config,
    { sandbox_workspace_write: sandbox, mcp_servers: servers, model_auto_compact_token_limit: 150000 });
});

test('Claude sends project servers by descriptor and grants their resources', () => {
  const servers = { 'project.name': { command: 'sentinel-command' } };
  const adapter = connectors.machine('claude').native({ cli: 'claude', versionString: '2.1.358', sandbox: 'read-only', cwd: '/fixture', projectServers: servers, projectServerNames: ['project.name'] });
  assert.deepEqual(JSON.parse(adapter.serverFile), { mcpServers: servers });
  assert.ok(adapter.argv.includes('/dev/fd/3'));
  assert.doesNotMatch(JSON.stringify(adapter.argv), /sentinel-command/);
  assert.match(adapter.argv[adapter.argv.indexOf('--tools') + 1], /ListMcpResourcesTool/);
  assert.match(adapter.argv[adapter.argv.indexOf('--allowedTools') + 1], /mcp__project_name__\*/);
  const empty = connectors.machine('claude').native({ cli: 'claude', versionString: '2.1.358', sandbox: 'read-only', cwd: '/fixture' });
  assert.equal(empty.serverFile, undefined);
  assert.doesNotMatch(JSON.stringify(empty.argv), /McpResource/);
  const privateOnly = connectors.machine('claude').native({ cli: 'claude', versionString: '2.1.358', sandbox: 'read-only', cwd: '/fixture', projectServers: { 'wheelchair-private-tools': { command: 'private-tool' } }, projectServerNames: ['wheelchair-private-tools'] });
  assert.match(privateOnly.argv[privateOnly.argv.indexOf('--tools') + 1], /ReadMcpResourceTool/);
  assert.match(privateOnly.argv[privateOnly.argv.indexOf('--allowedTools') + 1], /mcp__wheelchair-private-tools__\*/);
});

test('Codex includes project servers in both start and resume configuration', () => {
  const servers = { project_demo: { command: 'sentinel-command' } };
  for (const conversation of [undefined, 'thread']) {
    const adapter = connectors.machine('codex').native({ cli: 'codex', versionString: '0.180.0', cwd: '/fixture', model: 'model', sandbox: 'read-only', conversation, projectServers: servers });
    const packets = []; const send = p => packets.push(p);
    adapter.start(send);
    adapter.receive({ id: packets[0].id, result: {} }, send, () => {});
    assert.equal(packets.at(-1).method, conversation ? 'thread/resume' : 'thread/start');
    assert.deepEqual(packets.at(-1).params.config.mcp_servers, servers);
    assert.doesNotMatch(JSON.stringify(adapter.argv), /sentinel-command/);
  }
});

test('Antigravity delivers and approves only recorded project server calls', () => {
  const servers = [{ name: 'demo', command: 'demo', args: [], env: [] }, { type: 'http', name: 'web', url: 'https://example.test', headers: [] }];
  for (const conversation of [undefined, 'existing']) {
    const adapter = connectors.machine('agy').native({ cli: 'agy', versionString: '1.6.4', cwd: '/fixture', sandbox: 'read-only', agentTools: 'messaging', toolFile: '/fixture/tools', projectServers: servers, projectServerNames: ['demo', 'web'], conversation });
    const packets = [], events = [], send = p => packets.push(p), receive = f => adapter.receive(f, send, e => events.push(e));
    adapter.start(send); receive({ id: packets[0].id, result: { protocolVersion: 1 } });
    assert.equal(packets[1].method, conversation ? 'session/load' : 'session/new');
    assert.deepEqual(packets[1].params.mcpServers.slice(1), servers);
    const sid = conversation || 'sid';
    receive({ id: packets[1].id, result: { sessionId: sid } });
    adapter.encode({ op: 'submit', id: 'submit', text: 'go' });
    const args = { ServerName: 'demo', ToolName: 'wheelchair_shell', Arguments: {} };
    const record = (toolCallId, callArgs = args, rawInput = callArgs) => {
      const tool = { name: 'call_mcp_tool', toolCallId, args: callArgs, rawInput };
      receive({ method: 'session/update', params: { sessionId: sid, update: { ...tool, sessionUpdate: 'tool_call' } } });
      return tool;
    };
    const allowOnce = { kind: 'allow_once', optionId: 'once' };
    let requestId = 70;
    const ask = (toolCall, expected, label, options = [allowOnce]) => {
      const id = requestId++;
      const eventCount = events.length;
      receive({ id, method: 'session/request_permission', params: { sessionId: sid, toolCall, options } });
      assert.equal(events.slice(eventCount).some(e => e.type === 'permission'), false, label);
      assert.equal(packets.at(-1).id, id, label);
      assert.equal(packets.at(-1).result.outcome.outcome, expected, label);
    };

    ask(record('control'), 'selected', 'valid project call');
    ask(record('unknown-server', { ...args, ServerName: 'unknown' }), 'cancelled', 'unknown server');
    ask(record('empty-tool', { ...args, ToolName: '' }), 'cancelled', 'empty tool name');

    const changed = { ...args, Arguments: { changed: true } };
    ask(record('mismatched-input', args, changed), 'cancelled', 'args differs from rawInput');
    const original = record('changed-arguments');
    ask({ ...original, args: changed, rawInput: changed }, 'cancelled', 'changed arguments');

    const repeated = record('repeated-call');
    ask(repeated, 'selected', 'first use');
    ask(repeated, 'cancelled', 'second use');

    ask(record('no-allow-once'), 'cancelled', 'no allow_once option', [{ kind: 'reject_once', optionId: 'reject' }]);
    ask(record('two-allow-once'), 'cancelled', 'two allow_once options', [allowOnce, { ...allowOnce, optionId: 'other' }]);
  }
});

test('Antigravity labels refused project calls safely', () => {
  const adapter = connectors.machine('agy').native({ cli: 'agy', versionString: '1.6.4', cwd: '/fixture', sandbox: 'read-only' });
  const packets = [], events = [], send = p => packets.push(p), receive = f => adapter.receive(f, send, e => events.push(e));
  adapter.start(send); receive({ id: packets[0].id, result: { protocolVersion: 1 } });
  receive({ id: packets[1].id, result: { sessionId: 'sid' } });
  for (const [server, tool, label] of [['demo', 'find', 'demo.find'], ['x'.repeat(65), 'find', 'a tool'], ['bad name', 'find', 'a tool'], [undefined, undefined, 'a tool']]) {
    events.length = 0;
    const prompt = adapter.encode({ op: 'submit', id: 'submit', text: 'go' });
    receive({ id: 100, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'call_mcp_tool', args: { ServerName: server, ToolName: tool } } } });
    receive({ id: prompt.id, result: { stopReason: 'end_turn' } });
    assert.equal(events.find(e => e.type === 'settled').refusal.tool, label);
  }
});

test('Codex merges native project servers with worker sandbox configuration', () => {
  const servers = { project_demo: { command: 'tool' } };
  const adapter = connectors.machine('codex').native({ cli: 'codex', versionString: '0.180.0', cwd: '/fixture', model: 'model', sandbox: 'workspace-write', agentTools: 'worker-write', projectServers: servers });
  const packets = [], send = p => packets.push(p);
  adapter.start(send); adapter.receive({ id: packets[0].id, result: {} }, send, () => {});
  assert.deepEqual(packets.at(-1).params.config.mcp_servers, servers);
  assert.equal(packets.at(-1).params.config.sandbox_workspace_write.network_access, false);
});

test('Kimi keeps its existing refusal label for ACP calls', () => {
  const adapter = connectors.machine('kimi').native({ cli: 'kimi', versionString: '2.10.1', cwd: '/fixture', sandbox: 'read-only' });
  const packets = [], events = [], send = p => packets.push(p), receive = f => adapter.receive(f, send, e => events.push(e));
  adapter.start(send); receive({ id: packets[0].id, result: { protocolVersion: 1 } });
  receive({ id: packets[1].id, result: { sessionId: 'sid' } });
  const prompt = adapter.encode({ op: 'submit', id: 'submit', text: 'go' });
  receive({ id: 100, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'call_mcp_tool', args: { ServerName: 'demo', ToolName: 'find' } } } });
  receive({ id: prompt.id, result: { stopReason: 'end_turn' } });
  assert.equal(events.find(e => e.type === 'settled').refusal.tool, 'call_mcp_tool');
});

test('native start discovery follows project enrollment and provider grants', () => {
  const { starts, availability, preflight } = require('../lib/native/selection');
  const options = { nativeRequired: true, nativePilotProject: ['/one', '/two'], nativePilotChildren: true,
    nativePilotProviders: ['claude'], nativePilotPlanning: true, nativePilotSpecial: true };
  const service = { options, sessions: {}, nativeStartupOptions: true };
  const report = starts(service).native_starts;
  assert.equal(report.default.lead.required, true);
  assert.ok(report.default.lead.clis.includes('claude'));
  assert.equal(report.projects, undefined);
  assert.equal(report.assistant.required, true);
  assert.equal(availability(options, { project: '/missing', kind: 'lead', cli: 'codex' }), false);
  assert.throws(() => preflight(service, { cli: 'codex', role: 'lead', project_dir: '/missing', required_native_protocol: 1 }, connectors.machine('codex')), { status: 409 });
  assert.deepEqual(starts({ options: {}, sessions: {}, nativeStartupOptions: true }).native_starts.default.lead.clis, []);
});

test('start availability and preflight share settings across roles and grants', () => {
  const { availability, preflight } = require('../lib/native/selection');
  const kinds = ['lead', 'helper', 'planning', 'sub-lead:comparison', 'sub-lead:standalone',
    'worker:comparison', 'worker:standalone', 'verifier:comparison', 'verifier:standalone',
    'assistant', 'project-lead', 'project-lead-helper'];
  const base = { nativeRequired: true, nativePilotProject: '/one', nativeShellProjects: ['/one'],
    nativePilotChildren: true, nativePilotPlanning: true, nativePilotSpecial: true, nativePilotBuilds: true,
    nativePilotWorkerWrites: true, nativePilotBuildMerges: true, nativePilotDocuments: '@thread',
    nativePilotSandbox: '/usr/bin/bwrap', nativePilotProviders: connectors.list().map(m => m.cli) };
  const variants = [base, ...['nativePilotChildren', 'nativePilotPlanning', 'nativePilotSpecial', 'nativePilotBuilds',
    'nativePilotWorkerWrites', 'nativePilotBuildMerges', 'nativePilotDocuments', 'nativePilotSandbox', 'nativePilotProviders', 'nativeShellProjects']
    .map(key => ({ ...base, [key]: Array.isArray(base[key]) ? [] : false })), { ...base, nativeReadOnlyTools: true }];
  for (const options of variants) for (const kind of kinds) for (const { cli } of connectors.list()) {
    const [role, mode] = kind.split(':');
    const input = { role: kind === 'helper' || kind === 'project-lead-helper' ? 'researcher' : ['assistant', 'project-lead'].includes(kind) ? 'lead' : role,
      cli, project_dir: '/one', permission_mode: 'bypass', codex_mode: 'unrestricted', required_native_protocol: 1,
      ...(kind === 'assistant' && { assistant: true }), ...(kind === 'project-lead' && { project_lead: true }),
      ...(kind === 'project-lead-helper' && { project_lead_helper: true }), ...(kind === 'planning' && { purpose: 'planning' }),
      ...(mode && { comparison_build: { mode }, comparison_report: role === 'worker' ? { task: 't', acceptance_id: 'a' } : { revision: 'r' } }) };
    let passed = true;
    try { preflight({ options, sessions: {}, nativeStartupOptions: true }, input, connectors.machine(cli)); } catch (error) { assert.equal(error.status, 409); passed = false; }
    assert.equal(passed, availability(options, { project: '/one', kind, cli }), `${kind} ${cli} ${JSON.stringify(options)}`);
  }
  for (const kind of ['helper', 'planning', 'sub-lead:comparison', 'worker:comparison', 'verifier:comparison'])
    assert.equal(availability({ ...base, nativePilotChildren: false }, { project: '/one', kind, cli: 'codex' }), false, kind);
  for (const kind of ['worker:comparison', 'worker:standalone'])
    assert.equal(availability({ ...base, nativePilotWorkerWrites: false }, { project: '/one', kind, cli: 'codex' }), false, kind);
  for (const [kind, flag] of [['planning', 'nativePilotPlanning'], ['assistant', 'nativePilotSpecial'],
    ['project-lead', 'nativePilotSpecial'], ['project-lead-helper', 'nativePilotSpecial'],
    ['sub-lead:comparison', 'nativePilotBuilds'], ['sub-lead:standalone', 'nativePilotBuilds'],
    ['worker:comparison', 'nativePilotBuilds'], ['worker:standalone', 'nativePilotBuilds'],
    ['verifier:comparison', 'nativePilotBuilds'], ['verifier:standalone', 'nativePilotBuilds']]) {
    assert.equal(availability({ ...base, [flag]: false }, { project: '/one', kind, cli: 'codex' }), false, kind);
  }
  assert.equal(availability({ ...base, nativePilotProviders: [] }, { project: '/one', kind: 'lead', cli: 'claude' }), false);
  assert.equal(availability({ ...base, nativePilotBuildMerges: false }, { project: '/one', kind: 'sub-lead:comparison', cli: 'claude' }), false);
  assert.equal(availability({ ...base, nativeShellProjects: [] }, { project: '/one', kind: 'sub-lead:standalone', cli: 'claude' }), false);
  for (const role of ['sub-lead', 'worker', 'verifier']) {
    const input = { role, cli: 'claude', project_dir: '/one', permission_mode: 'auto', required_native_protocol: 1,
      comparison_build: { mode: 'standalone' }, comparison_report: role === 'worker' ? { task: 't', acceptance_id: 'a' } : { revision: 'r' } };
    assert.equal(availability(base, { project: '/one', kind: `${role}:standalone`, cli: 'claude' }), true);
    assert.throws(() => preflight({ options: base, sessions: {}, nativeStartupOptions: true }, input, connectors.machine('claude')), { status: 409 });
  }
  if (process.platform === 'linux') for (const kind of ['worker:comparison', 'verifier:comparison']) {
    const restricted = { ...base, nativeShellProjects: [] };
    assert.equal(availability(restricted, { project: '/one', kind, cli: 'claude' }), true, kind);
    assert.equal(availability({ ...restricted, nativePilotSandbox: false }, { project: '/one', kind, cli: 'claude' }), false, kind);
    assert.equal(availability(restricted, { project: '/one', kind: kind.replace('comparison', 'standalone'), cli: 'claude' }), false, kind);
  }
  const request = { role: 'researcher', cli: 'codex', project_dir: '/one', thread_id: 't', started_by: 'parent', required_native_protocol: 1 };
  assert.throws(() => preflight({ options: base, sessions: { parent: { transport: 'terminal', thread_id: 't' } } }, request, connectors.machine('codex')), { status: 409 });
  assert.throws(() => preflight({ options: { ...base, nativePilotProject: '/two' }, sessions: { parent: { transport: 'native', thread_id: 't', native_project: '/one', native_runtime: { required: true } } } }, request, connectors.machine('codex')), { status: 409 });
});

test('Kimi ACP advertises and maps report steering without ending the prompt', () => {
  function boot(cli, supported) {
    const adapter = connectors.machine(cli).native({ cli, versionString: cli === 'kimi' ? '2.11.0' : '1.6.2', cwd: '/fixture', sandbox: 'read-only' });
    const packets = [], events = [], send = p => packets.push(p), receive = e => adapter.receive(e, send, e => events.push(e));
    adapter.start(send);
    receive({ id: packets[0].id, result: { protocolVersion: 1, _meta: { steering: { supported } } } });
    receive({ id: packets[1].id, result: { sessionId: 'sid' } });
    return { adapter, events, receive };
  }
  for (const value of [true, false, undefined, 'true']) {
    assert.equal(boot('kimi', value).adapter.capabilities.includes('report_steer'), value === true);
    assert.equal(boot('agy', value).adapter.capabilities.includes('report_steer'), false);
  }
  for (const [answer, expected] of [
    [{ result: { outcome: 'injected' } }, 'accepted'],
    [{ result: { outcome: 'promptRequired', reason: 'noRunningTurn' } }, 'refused'],
    ...[-32600, -32601, -32602].map(code => [{ error: { code } }, 'refused']),
    [{ error: { code: -32000 } }, 'uncertain'], [{ result: {} }, 'uncertain'],
  ]) {
    const f = boot('kimi', true);
    const prompt = f.adapter.encode({ op: 'submit', id: 'input', text: 'work' });
    f.receive({ method: 'session/update', params: { sessionId: 'sid', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'answer' } } } });
    const turn = f.events.find(e => e.type === 'started').turn;
    const packet = f.adapter.encode({ op: 'steer', id: 'report', turn, text: 'report text' });
    assert.deepEqual(packet.params, { sessionId: 'sid', prompt: [{ type: 'text', text: 'report text' }] });
    assert.equal(packet.method, '_session/steering');
    f.receive({ id: packet.id, ...answer });
    assert.equal(f.events.find(e => e.submit === 'report').outcome, expected);
    if (answer.error?.code === -32601) assert.equal(f.adapter.capabilities.includes('report_steer'), false);
    f.receive({ id: prompt.id, result: { stopReason: 'end_turn' } });
    assert.equal(f.events.find(e => e.type === 'settled').turn, turn);
    assert.ok(f.events.some(e => e.type === 'message' && e.turn === turn));
  }
});

test('installed transport follows the switch for leads and the recorded starter for helpers', () => {
  const { configured, transport, starts } = require('../lib/native/selection');
  const service = { options: configured(undefined, {}), config: {}, sessions: {
    native: { thread_id: 't', transport: 'native' }, terminal: { thread_id: 't', transport: 'terminal' },
  } };
  const lead = { role: 'lead', thread_id: 't' };
  for (const setting of ['native', 'terminal']) {
    service.config.agent_transport = setting;
    for (const variant of [{}, { restart_attempt: 'r' }, { restart_attempt: 'r', idle_start: true },
      { assistant: true }, { project_lead: true }])
      assert.equal(transport(service, { ...lead, ...variant }), setting);
    for (const role of ['sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier', 'researcher']) {
      assert.equal(transport(service, { role, thread_id: 't', started_by: 'native' }), 'native');
      assert.equal(transport(service, { role, thread_id: 't', started_by: 'terminal' }), 'terminal');
      assert.equal(transport(service, { role, thread_id: 't', started_by: 'missing' }), 'terminal');
    }
    const status = starts(service).native_starts;
    for (const row of Object.values(status.default)) {
      assert.equal(row.required, setting === 'native');
      assert.deepEqual(row.clis.sort(), ['agy', 'claude', 'codex', 'kimi', 'pi']);
    }
    assert.equal(status.assistant.required, setting === 'native');
  }
  assert.equal(transport(service, { role: 'worker' }), 'terminal');
  service.nativeStartupOptions = true;
  service.config.agent_transport = 'terminal';
  assert.equal(transport(service, { ...lead, project_dir: '/project' }), 'native');
  service.options.nativeRequired = false;
  assert.equal(transport(service, { ...lead, project_dir: '/project' }), 'auto');
});

test('transport route authenticates and saves before changing the active setting', async () => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { temp, service, api, hubHeader } = require('./helpers/service-fixture');
  const root = await temp();
  const env = await service(root, { installedDefault: true, config: { unknown_setting: 'kept', native_runtime: { invalid: true } } });
  try {
    assert.equal((await api(env, 'GET', '/v1/agent-transport')).status, 401);
    assert.equal((await api(env, 'POST', '/v1/agent-transport', { transport: 'other' }, hubHeader)).status, 400);
    assert.equal(env.instance.config.agent_transport, undefined);
    assert.equal((await api(env, 'POST', '/v1/agent-transport', { transport: 'terminal' }, hubHeader)).status, 200);
    await env.instance.persistSessions();
    const inventory = await api(env, 'GET', '/v1/native/inventory', undefined, hubHeader);
    assert.equal(inventory.status, 200);
    assert.equal(inventory.body.enrolled, false);
    const configPath = env.instance.configPath;
    env.instance.configPath = root;
    assert.equal((await api(env, 'POST', '/v1/agent-transport', { transport: 'native' }, hubHeader)).status, 500);
    assert.equal(env.instance.config.agent_transport, 'terminal');
    env.instance.configPath = configPath;
    assert.equal((await api(env, 'POST', '/v1/agent-transport', { transport: 'native' }, hubHeader)).status, 200);
    const saved = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(saved.agent_transport, undefined);
    assert.equal(saved.unknown_setting, 'kept');
    assert.deepEqual(saved.native_runtime, { invalid: true });
    assert.equal((await api(env, 'GET', '/v1/native/inventory', undefined, hubHeader)).body.enrolled, true);
  } finally { await env.close(); }
});

test('real starts keep their chosen transport across a switch and fence older native leads', async t => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { temp, project, service, api, hubHeader } = require('./helpers/service-fixture');
  const root = await temp();
  await fs.mkdir(path.join(root, 'a'));
  await fs.mkdir(path.join(root, 'b'));
  const first = await project(path.join(root, 'a'));
  const second = await project(path.join(root, 'b'));
  const link = path.join(root, 'linked-project');
  await fs.symlink(second, link);
  const env = await service(root, { installedDefault: true, realGit: true, config: { native_runtime: { protocol: 1, projects: ['/elsewhere'] } } });
  const native = require('../lib/native/lead');
  t.mock.method(native, 'start', async (machine, session, input) => {
    Object.assign(session, { transport: 'native', native_project: input.project_dir, native_runtime: { version: 1, required: true }, status: 'ready' });
    machine.sessions[session.name] = session;
    await machine.persistSessions();
    return session;
  });
  t.mock.method(env.instance, 'versionGate', async () => '0.180.0');
  try {
    const request = (id, dir) => ({ name: `wc-${id}-lead`, role: 'lead', cli: 'codex', thread_id: id, token: `token-${id}`, project_dir: dir, permission_mode: 'bypass', codex_mode: 'unrestricted' });
    const initial = request('aa11bb22cc33', first);
    const one = await api(env, 'POST', '/v1/sessions', initial, hubHeader);
    assert.equal(one.status, 201, JSON.stringify(one.body));
    assert.equal(one.body.transport, 'native');
    const two = await api(env, 'POST', '/v1/sessions', request('aa11bb22cc44', link), hubHeader);
    assert.equal(two.status, 201, JSON.stringify(two.body));
    assert.equal(two.body.transport, 'native');
    assert.equal(await require('../lib/native/selection').matchesCheckout(first, two.body.worktree, two.body.branch), false);
    const nativeHelperOn = await api(env, 'POST', '/v1/sessions', { ...initial, name: 'wc-aa11bb22cc33-researcher-on', role: 'researcher', started_by: initial.name, worktree: one.body.worktree, branch: one.body.branch }, hubHeader);
    assert.equal(nativeHelperOn.status, 201, JSON.stringify(nativeHelperOn.body));
    assert.equal(nativeHelperOn.body.transport, 'native');
    assert.equal((await api(env, 'POST', '/v1/agent-transport', { transport: 'terminal' }, hubHeader)).status, 200);
    const noStarterOff = await api(env, 'POST', '/v1/sessions', { ...initial, name: 'wc-aa11bb22cc33-mapper-off', role: 'mapper', worktree: one.body.worktree, branch: one.body.branch }, hubHeader);
    assert.equal(noStarterOff.status, 201, JSON.stringify(noStarterOff.body));
    assert.equal(env.instance.sessions[noStarterOff.body.name].transport, 'terminal');
    const retry = await api(env, 'POST', '/v1/sessions', initial, hubHeader);
    assert.equal(retry.status, 201);
    assert.equal(retry.body.session_instance, one.body.session_instance);
    const session = env.instance.sessions[initial.name];
    const owner = { launch: { name: initial.name }, commandAccess: 'full', restartProject: first, stopped: false };
    env.instance.nativeOwners.owners.set(initial.name, owner);
    t.mock.method(env.instance.nativeOwners, 'matches', (candidate, current) => candidate === owner && current === session);
    const shell = require('../lib/native/shell');
    const authorization = await shell.authorize(env.instance, session);
    const abort = new AbortController();
    const run = shell.create({ cwd: authorization.cwd, env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'test-token' } }, abort.signal, () => abort.signal);
    const result = JSON.parse(await run('turn', { command: 'printf shell-still-works' }));
    assert.equal(result.output, 'shell-still-works');
    assert.equal(result.exit, 0);
    const helper = await api(env, 'POST', '/v1/sessions', { ...initial, name: 'wc-aa11bb22cc33-researcher', role: 'researcher', started_by: initial.name, worktree: one.body.worktree, branch: one.body.branch }, hubHeader);
    assert.equal(helper.status, 201, JSON.stringify(helper.body));
    assert.equal(helper.body.transport, 'native');
    const replacement = { ...initial, name: 'wc-aa11bb22cc33-lead-2', worktree: one.body.worktree, branch: one.body.branch };
    const pinned = await api(env, 'POST', '/v1/sessions', { ...replacement, required_native_protocol: 1 }, hubHeader);
    assert.equal(pinned.status, 409);
    const blocked = await api(env, 'POST', '/v1/sessions', replacement, hubHeader);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error, 'The previous lead is still running. Try again in a minute.');
    const launchesBefore = (await fs.readFile(env.fake.log, 'utf8')).match(/^tmux new-session/gm) || [];
    assert.equal(launchesBefore.length, 1);
    env.instance.sessions[initial.name].status = 'stopped';
    const terminal = await api(env, 'POST', '/v1/sessions', replacement, hubHeader);
    assert.equal(terminal.status, 201, JSON.stringify(terminal.body));
    assert.equal(env.instance.sessions[replacement.name].transport, 'terminal');
    const terminalHelperOff = await api(env, 'POST', '/v1/sessions', { ...replacement, name: 'wc-aa11bb22cc33-researcher-off', role: 'researcher', started_by: replacement.name }, hubHeader);
    assert.equal(terminalHelperOff.status, 201, JSON.stringify(terminalHelperOff.body));
    assert.equal(env.instance.sessions[terminalHelperOff.body.name].transport, 'terminal');
    assert.equal((await api(env, 'POST', '/v1/agent-transport', { transport: 'native' }, hubHeader)).status, 200);
    const terminalHelper = await api(env, 'POST', '/v1/sessions', { ...replacement, name: 'wc-aa11bb22cc33-researcher-2', role: 'researcher', started_by: replacement.name }, hubHeader);
    assert.equal(terminalHelper.status, 201, JSON.stringify(terminalHelper.body));
    assert.equal(env.instance.sessions[terminalHelper.body.name].transport, 'terminal');
    const noStarter = await api(env, 'POST', '/v1/sessions', { ...replacement, name: 'wc-aa11bb22cc33-mapper', role: 'mapper' }, hubHeader);
    assert.equal(noStarter.status, 201, JSON.stringify(noStarter.body));
    assert.equal(env.instance.sessions[noStarter.body.name].transport, 'terminal');
  } finally { await env.close(); }
});

test('a machine with no legacy block starts a lead without a terminal', async t => {
  const { temp, project, service, api, hubHeader, waitFor } = require('./helpers/service-fixture');
  const root = await temp(), repo = await project(root);
  const env = await service(root, { installedDefault: true, realGit: true, ownBin: true });
  require('../../test-support/native-planning')(t, env.fake.bin);
  t.mock.method(env.instance, 'versionGate', async () => ({ installed: true, version: '0.178.0' }));
  t.mock.method(env.instance, 'cliStatus', () => ({ installed: true, logged_in: true, version: '0.178.0' }));
  const thread = 'bb11cc22dd33';
  try {
    const result = await api(env, 'POST', '/v1/sessions', { name: `wc-${thread}-lead`, role: 'lead', cli: 'codex', model: 'fixture', thread_id: thread, token: 'fixture', project_dir: repo, permission_mode: 'bypass', codex_mode: 'unrestricted' }, hubHeader);
    assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(result.body.transport, 'native');
    assert.equal(env.instance.config.native_runtime, undefined);
    assert.doesNotMatch(await require('node:fs/promises').readFile(env.fake.log, 'utf8'), /tmux new-session/);
  } finally {
    assert.equal(await waitFor(() => env.instance.nativeOwners.stopThread(thread)), true);
    await env.close();
  }
});

test('a terminal lead waits for an earlier native start and a retry joins it', async t => {
  const { temp, project, service, api, hubHeader, waitFor } = require('./helpers/service-fixture');
  const root = await temp(), repo = await project(root);
  const env = await service(root, { installedDefault: true, realGit: true });
  let release, entered = false, launches = 0;
  const gate = new Promise(resolve => { release = resolve; });
  t.mock.method(require('../lib/native/lead'), 'start', async (machine, session, input) => {
    launches++; entered = true; await gate;
    Object.assign(session, { transport: 'native', native_project: input.project_dir, native_runtime: { version: 1 }, status: 'ready' });
    machine.sessions[session.name] = session;
    await machine.persistSessions();
    return session;
  });
  t.mock.method(env.instance, 'versionGate', async () => '0.180.0');
  const input = { name: 'wc-aa11bb22cc55-lead', role: 'lead', cli: 'codex', thread_id: 'aa11bb22cc55', token: 'fixture', project_dir: repo, permission_mode: 'bypass', codex_mode: 'unrestricted' };
  let first, retry;
  try {
    first = api(env, 'POST', '/v1/sessions', input, hubHeader);
    assert.equal(await waitFor(() => entered), true);
    assert.equal((await api(env, 'POST', '/v1/agent-transport', { transport: 'terminal' }, hubHeader)).status, 200);
    retry = api(env, 'POST', '/v1/sessions', input, hubHeader);
    const replacement = await api(env, 'POST', '/v1/sessions', { ...input, name: 'wc-aa11bb22cc55-lead-2' }, hubHeader);
    assert.equal(replacement.status, 409);
    assert.equal(replacement.body.error, 'The previous lead is still running. Try again in a minute.');
    release();
    const [original, joined] = await Promise.all([first, retry]);
    assert.equal(original.status, 201);
    assert.equal(joined.status, 201);
    assert.equal(joined.body.session_instance, original.body.session_instance);
    assert.equal(launches, 1);
  } finally { release(); await Promise.allSettled([first, retry]); await env.close(); }
});

test('explicit native startup options override the switch and retain optional terminal fallback', async t => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { temp, project, service, api, hubHeader } = require('./helpers/service-fixture');
  const root = await temp();
  await fs.mkdir(path.join(root, 'a')); await fs.mkdir(path.join(root, 'b'));
  const first = await project(path.join(root, 'a')), second = await project(path.join(root, 'b'));
  const env = await service(root, { realGit: true, config: { agent_transport: 'terminal', native_runtime: { invalid: true } },
    serviceOptions: { nativePilotProject: first, nativePilotProviders: ['codex'] } });
  t.mock.method(env.instance, 'versionGate', async () => '0.180.0');
  t.mock.method(require('../lib/native/lead'), 'start', async (machine, session, input) => {
    Object.assign(session, { transport: 'native', native_project: input.project_dir, native_runtime: { version: 1 }, status: 'ready' });
    machine.sessions[session.name] = session; await machine.persistSessions(); return session;
  });
  try {
    const request = (thread, dir) => ({ name: `wc-${thread}-lead`, role: 'lead', cli: 'codex', thread_id: thread, token: 'fixture', project_dir: dir });
    const selected = await api(env, 'POST', '/v1/sessions', request('bb11cc22dd44', first), hubHeader);
    assert.equal(selected.status, 201, JSON.stringify(selected.body));
    assert.equal(selected.body.transport, 'native');
    const fallback = await api(env, 'POST', '/v1/sessions', request('bb11cc22dd55', second), hubHeader);
    assert.equal(fallback.status, 201, JSON.stringify(fallback.body));
    assert.equal(env.instance.sessions[fallback.body.name].transport, 'terminal');
  } finally { await env.close(); }
});

test('Claude helper frames count as activity but never alter the lead turn', () => {
  const { adapter, events, receive } = fixture('claude', '2.1.348');
  receive({ type: 'control_response', response: { request_id: 'init', subtype: 'success' } });
  const session_id = events.shift().conversation;
  const input = adapter.encode({ op: 'submit', id: 'one', text: 'work' });
  const helper = { session_id, parent_tool_use_id: 'helper' };
  const helperStart = { ...helper, type: 'stream_event', event: { type: 'message_start' } };
  assert.equal(adapter.isProviderEvent(helperStart), true);
  receive(helperStart);
  assert.equal(events.length, 0);
  receive(input);
  const turn = events.find(e => e.type === 'started').turn;
  const text = [];
  const send = () => {}, emit = e => events.push(e);
  adapter.receive({ ...helper, type: 'assistant', error: 'authentication_failed', message: { content: [{ type: 'text', text: 'helper words' }] } }, send, emit, { text: (...args) => text.push(args) });
  adapter.receive({ session_id, type: 'assistant', message: { content: [{ type: 'text', text: 'lead words' }] } }, send, emit, { text: (...args) => text.push(args) });
  receive({ ...helper, type: 'result', subtype: 'error', is_error: true, result: 'helper failure' });
  receive({ type: 'result', session_id, subtype: 'success', result: 'lead answer' });
  assert.deepEqual(text, [[turn, 'lead words']]);
  assert.equal(events.filter(e => e.type === 'settled').length, 1);
  assert.equal(events.at(-1).status, 'completed');
  assert.equal(events.filter(e => e.type === 'message').length, 1);
});

test('Kimi binds a renamed helper to its first title and original arguments', () => {
  const f = ownAcpFixture('kimi', 'full');
  f.start();
  const good = { ...f.tool('good', 'Agent'), rawInput: { task: 'read' } };
  f.update({ ...good, sessionUpdate: 'tool_call' });
  f.update({ sessionUpdate: 'tool_call_update', toolCallId: 'good', title: 'Launching researcher' });
  assert.equal(f.ask(1, { ...good, title: 'Launching researcher' }).result.outcome.outcome, 'selected');
  const wrong = { ...f.tool('wrong', 'Other'), rawInput: { task: 'read' } };
  f.update({ ...wrong, sessionUpdate: 'tool_call' });
  assert.equal(f.ask(2, { ...wrong, title: 'Agent' }).result.outcome.outcome, 'cancelled');
  const changed = { ...f.tool('changed', 'Agent'), rawInput: { task: 'read' } };
  f.update({ ...changed, sessionUpdate: 'tool_call' });
  assert.equal(f.ask(3, { ...changed, title: 'Launching', rawInput: { task: 'write' } }).result.outcome.outcome, 'cancelled');
});

test('Antigravity approves only its exact helper name', () => {
  const f = ownAcpFixture('agy', 'full');
  f.start();
  for (const [id, name, outcome] of [[1, 'invoke_subagent', 'selected'], [2, 'invoke_subagent_extra', 'cancelled']]) {
    const call = f.tool('call' + id, name);
    f.update({ ...call, sessionUpdate: 'tool_call' });
    assert.equal(f.ask(id, call).result.outcome.outcome, outcome);
  }
});

for (const ending of ['interrupt', 'completed']) test('Codex stops active and late helpers when the lead ' + ending + 's', () => {
  const adapter = connectors.machine('codex').native({ versionString: '0.178.0', model: 'model', cwd: '/fixture', sandbox: 'read-only' });
  const packets = [], events = [], text = [];
  const send = packet => packets.push(packet), emit = event => events.push(event);
  const receive = frame => adapter.receive(frame, send, emit, { text: (...args) => text.push(args) });
  adapter.start(send);
  receive({ id: packets[0].id, result: {} });
  receive({ id: packets.at(-1).id, result: { thread: { id: 'lead' }, model: 'model' } });
  const start = adapter.encode({ op: 'submit', id: 'submit', text: 'work' });
  receive({ method: 'turn/started', params: { threadId: 'lead', turn: { id: 'lead-turn' } } });
  receive({ id: start.id, result: { turn: { id: 'lead-turn' } } });
  const helper = (method, threadId, id) => receive({ method, params: { threadId, turn: { id, status: 'completed' } } });
  helper('turn/started', 'active', 'a');
  helper('turn/started', 'finished', 'f');
  helper('turn/completed', 'finished', 'f');
  receive({ method: 'item/completed', params: { threadId: 'active', turnId: 'a', item: { type: 'agentMessage', text: 'private' } } });
  if (ending === 'interrupt') {
    const interrupt = adapter.encode({ op: 'interrupt', id: 'stop', turn: 'lead-turn' });
    receive({ id: interrupt.id, result: {} });
    assert.equal(events.find(e => e.submit === 'stop').outcome, 'accepted');
  } else helper('turn/completed', 'lead', 'lead-turn');
  let stops = packets.filter(p => p.method === 'turn/interrupt');
  assert.deepEqual(stops.map(p => p.params), [{ threadId: 'active', turnId: 'a' }]);
  receive({ id: stops[0].id, error: { message: 'refused' } });
  helper('turn/started', 'late', 'l');
  stops = packets.filter(p => p.method === 'turn/interrupt');
  assert.deepEqual(stops.map(p => p.params), [{ threadId: 'active', turnId: 'a' }, { threadId: 'late', turnId: 'l' }]);
  if (ending === 'interrupt') receive({ method: 'turn/completed', params: { threadId: 'lead', turn: { id: 'lead-turn', status: 'interrupted' } } });
  assert.equal(events.filter(e => e.type === 'receipt').length, ending === 'interrupt' ? 2 : 1);
  assert.equal(events.findLast(e => e.type === 'settled').status, ending === 'interrupt' ? 'interrupted' : 'completed');
  assert.deepEqual(text, []);
});

test('Pi reviewer and assistant keep their existing tool profiles', () => {
  const factory = connectors.machine('pi').native;
  const base = { cli: 'pi', versionString: '1.10.0', sandbox: 'read-only', cwd: '/fixture', provider: 'openrouter', model: 'model', toolFile: '/private/tools.json' };
  for (const [role, commandAccess, expected] of [
    ['reviewer', 'read', ['wheelchair_read_context', 'wheelchair_ack_context', 'wheelchair_read_attachment', 'read', 'grep', 'find', 'ls']],
    ['assistant', undefined, require('../lib/native/tools').available('assistant').map(tool => tool.name)],
  ]) {
    const argv = factory({ ...base, role: role === 'assistant' ? 'lead' : role, agentTools: role, commandAccess, ownAccess: commandAccess,
      ...(role === 'assistant' ? { specialRole: role, roleFile: '/role' } : {}) }).argv;
    assert.deepEqual(argv[argv.indexOf('--tools') + 1].split(','), expected);
    assert.ok(argv.includes('--no-skills'));
    assert.ok(argv.includes('--no-extensions'));
  }
});

test('ACP personal server permissions use passed names and exact doubled suffixes', () => {
  for (const cli of ['kimi', 'agy']) for (const conversation of [undefined, 'sid']) {
    const servers = [{ name: 'demo', command: 'server', args: [], env: [] }, { name: 'demo__long', command: 'server', args: [], env: [] }, { type: 'http', name: 'web', url: 'http://127.0.0.1:8000/mcp', headers: [{ name: 'Example', value: 'fixture' }] }, ...(cli === 'kimi' ? [{ type: 'sse', name: 'events', url: 'http://127.0.0.1:8000/sse', headers: [] }] : [])];
    const adapter = connectors.machine(cli).native({ cli, versionString: cli === 'kimi' ? '2.11.0' : '1.6.4', cwd: '/fixture', sandbox: 'read-only', projectServers: servers, projectServerNames: servers.map(s => s.name), conversation });
    const packets = [], events = [], send = p => packets.push(p), receive = f => adapter.receive(f, send, e => events.push(e));
    adapter.start(send); receive({ id: packets[0].id, result: { protocolVersion: 1 } });
    assert.equal(packets[1].method, conversation ? 'session/load' : 'session/new');
    assert.deepEqual(packets[1].params.mcpServers, servers);
    receive({ id: packets[1].id, result: { sessionId: 'sid' } });
    adapter.encode({ op: 'submit', id: 'submit', text: 'go' });
    let id = 50;
    function ask(server, expected) {
      const toolCallId = 'call' + id;
      const args = { ServerName: server, ToolName: 'find', Arguments: {} };
      const tool = cli === 'kimi' ? { toolCallId, title: server } : { toolCallId, name: 'call_mcp_tool', args, rawInput: args };
      receive({ method: 'session/update', params: { sessionId: 'sid', update: { ...tool, sessionUpdate: 'tool_call' } } });
      receive({ id: id++, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: tool, options: [{ kind: 'allow_once', optionId: 'once' }] } });
      assert.equal(packets.at(-1).result.outcome.outcome, expected, `${cli}: ${server}`);
    }
    if (cli === 'kimi') {
      ask('mcp__demo__long__find', 'selected');
      ask('mcp__unknown__find', 'cancelled');
      ask('mcp__demo__', 'cancelled');
      ask('mcp__demo__long__', 'cancelled');
    } else {
      ask('demo_1234abcd', 'selected');
      for (const name of ['demo_1234abc', 'demo_1234abcde', 'demo_1234ABCD', 'other_1234abcd', 'wheelchair_1234abcd']) ask(name, 'cancelled');
    }
  }
});


test('Pi offers MCP and codemode only to full access and disables MCP for reviewers', () => {
  const base = { cli: 'pi', versionString: '1.10.0', cwd: '/fixture', sandbox: 'read-only', model: 'model', provider: 'provider' };
  const args = config => connectors.machine('pi').native({ ...base, ...config }).argv;
  const lead = args({ role: 'lead', ownAccess: 'full' });
  assert.ok(lead.includes('builtin:mcp')); assert.ok(lead.includes('builtin:codemode'));
  assert.ok(lead.includes('--approve')); assert.ok(lead[lead.indexOf('--tools') + 1].split(',').includes('codemode'));
  const reviewer = args({ role: 'reviewer', ownAccess: 'read' });
  assert.ok(reviewer.includes('--no-mcp')); assert.ok(!reviewer.includes('builtin:mcp')); assert.ok(!reviewer.includes('--approve'));
  for (const config of [{ role: 'lead', specialRole: 'project-lead' }, { role: 'researcher', ownAccess: 'helper' }, { role: 'lead', specialRole: 'assistant' }]) {
    const argv = args(config); assert.ok(!argv.includes('builtin:mcp')); assert.ok(!argv.includes('--approve'));
  }
});

test('native mapper and reviewer launch with personal servers but no project servers', async t => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { temp, project, service, api, hubHeader, waitFor } = require('./helpers/service-fixture');
  const root = await temp(), repo = await project(root), priorHome = process.env.HOME;
  const thread = 'aa12bb34cc56', specialThread = 'aa12bb34cc57', assistantThread = 'aa12bb34cc58', secret = 'fixture-personal-secret-value';
  process.env.HOME = root;
  const added = { FIXTURE_SERVER_SETTING: 'kept', ANTHROPIC_FIXTURE_KEY: 'removed' };
  Object.assign(process.env, added);
  await fs.writeFile(path.join(root, '.claude.json'), JSON.stringify({ mcpServers: { personal: { command: 'server', env: { TEST_KEY: secret } }, bad: { command: 5, env: { TEST_KEY: secret } } } }));
  const env = await service(root, { installedDefault: true, realGit: true, ownBin: true });
  const captures = [], logLines = [];
  t.mock.method(console, 'error', (...args) => logLines.push(args.join(' ')));
  const originalStart = env.instance.nativeOwners.start.bind(env.instance.nativeOwners);
  t.mock.method(env.instance.nativeOwners, 'start', (config, ...rest) => { captures.push(config); return originalStart(config, ...rest); });
  t.mock.method(env.instance, 'versionGate', async () => ({ installed: true, version: '2.1.358' }));
  t.mock.method(env.instance, 'cliStatus', () => ({ installed: true, logged_in: true, version: '2.1.358' }));
  await fs.writeFile(path.join(env.fake.bin, 'claude'), `#!${process.execPath}\nconst send = x => console.log(JSON.stringify(x));\nrequire('node:readline').createInterface({input:process.stdin}).on('line', line => { const m=JSON.parse(line); if (m.type === 'control_request' && m.request_id === 'init') send({type:'control_response',response:{subtype:'success',request_id:'init'}}); if (m.type === 'user') { send(m); send({type:'result',subtype:'success',session_id:m.session_id}); } });\n`, { mode: 0o755 });
  const request = { name: `wc-${thread}-lead`, role: 'lead', cli: 'claude', thread_id: thread, token: 'fixture', project_dir: repo, permission_mode: 'bypass', compaction_limit: 150000 };
  try {
    const lead = await api(env, 'POST', '/v1/sessions', request, hubHeader);
    assert.equal(lead.status, 201, JSON.stringify(lead.body));
    assert.equal(env.instance.sessions[request.name].compaction_limit, 150000);
    assert.equal(captures.at(-1).compaction_limit, 150000);
    await fs.writeFile(path.join(lead.body.worktree, '.mcp.json'), JSON.stringify({ mcpServers: { projectOnly: { command: 'server' } } }));
    env.instance.options.nativePilotDocuments = false;
    for (const role of ['mapper', 'reviewer']) {
      const started = await api(env, 'POST', '/v1/sessions', { ...request, name: `wc-${thread}-${role}`, role, compaction_limit: null, started_by: request.name, worktree: lead.body.worktree, branch: lead.body.branch }, hubHeader);
      assert.equal(started.status, 201, JSON.stringify(started.body));
      const config = captures.at(-1);
      assert.equal(env.instance.sessions[started.body.name].compaction_limit, null);
      assert.equal(Object.hasOwn(config, 'compaction_limit'), false);
      assert.equal(config.ownAccess, 'full');
      assert.ok(config.projectServers.personal); assert.equal(config.projectServers.projectOnly, undefined);
      const cli = connectors.machine('claude').native(config);
      assert.deepEqual(JSON.parse(cli.serverFile).mcpServers.personal, config.projectServers.personal);
      assert.equal(config.env.FIXTURE_SERVER_SETTING, 'kept'); assert.equal(config.env.ANTHROPIC_FIXTURE_KEY, undefined);
      assert.match(config.sessionInstructions, /Project and personal servers: personal\./);
      assert.ok(cli.argv.includes('--strict-mcp-config')); assert.ok(cli.argv.includes('/dev/fd/3'));
      assert.match(cli.argv[cli.argv.indexOf('--allowedTools') + 1], /mcp__personal__\*/);
      // A personal server alone adds the two resource tools to the exact list.
      assert.deepEqual(cli.argv[cli.argv.indexOf('--tools') + 1].split(','),
        [...require('../../connectors/claude/native').ownTools('full'), 'ListMcpResourcesTool', 'ReadMcpResourceTool']);
      assert.ok(started.body.project_tools.keyed[started.body.name].some(line => line.text.includes('bad')));
      assert.doesNotMatch(JSON.stringify(started.body), new RegExp(secret));
    }
    const assistant = await api(env, 'POST', '/v1/sessions', { name: `wc-${assistantThread}-lead`, role: 'lead', cli: 'claude', thread_id: assistantThread, token: 'assistant-fixture', assistant: true, prompt_role: 'assistant', permission_mode: 'bypass' }, hubHeader);
    assert.equal(assistant.status, 201, JSON.stringify(assistant.body));
    assert.equal(captures.at(-1).projectServers, undefined);
    const projectLead = await api(env, 'POST', '/v1/sessions', { ...request, name: `wc-${specialThread}-lead`, thread_id: specialThread, project_lead: true, prompt_role: 'project-lead', project: 'project', project_machine: 'local' }, hubHeader);
    assert.equal(projectLead.status, 201, JSON.stringify(projectLead.body));
    assert.equal(captures.at(-1).projectServers, undefined);
    const helper = await api(env, 'POST', '/v1/sessions', { name: `wc-${specialThread}-researcher`, role: 'researcher', cli: 'claude', thread_id: specialThread, token: 'helper-fixture', project_lead_helper: true, project_machine: 'local', project_dir: repo, started_by: projectLead.body.name, permission_mode: 'bypass' }, hubHeader);
    assert.equal(helper.status, 201, JSON.stringify(helper.body));
    assert.equal(captures.at(-1).ownAccess, 'helper'); assert.equal(captures.at(-1).projectServers, undefined);
    assert.equal(captures.at(-1).env.FIXTURE_SERVER_SETTING, undefined);
    const file = path.join(root, '.claude.json');
    await fs.writeFile(file, '{' + secret);
    for (const [suffix, problem] of [['bad-json', 'invalid JSON'], ['unreadable', 'could not be read']]) {
      if (suffix === 'unreadable') {
        const open = fs.open;
        t.mock.method(fs, 'open', (...args) => args[0] === file ? Promise.reject(Object.assign(new Error(secret), { code: 'EACCES' })) : open(...args));
      }
      const started = await api(env, 'POST', '/v1/sessions', { ...request, name: `wc-${thread}-mapper-${suffix}`, role: 'mapper', started_by: request.name, worktree: lead.body.worktree, branch: lead.body.branch }, hubHeader);
      assert.equal(started.status, 201, JSON.stringify(started.body));
      assert.equal(captures.at(-1).projectServers, undefined);
      assert.ok(started.body.project_tools.keyed[started.body.name].some(line => line.text.includes(problem)));
      assert.doesNotMatch(JSON.stringify(started.body), new RegExp(secret));
    }
    await env.instance.persistSessions();
    const saved = await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8');
    assert.doesNotMatch(saved, new RegExp(secret));
    assert.doesNotMatch(logLines.join('\n'), new RegExp(secret));
  } finally {
    for (const id of [thread, specialThread, assistantThread]) await waitFor(() => env.instance.nativeOwners.stopThread(id));
    await env.close();
    for (const name of Object.keys(added)) delete process.env[name];
    if (priorHome === undefined) delete process.env.HOME; else process.env.HOME = priorHome;
  }
});

test('agents that can load personal servers start with the service environment, without their own sign-in variables', async t => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { temp, project, service, api, hubHeader } = require('./helpers/service-fixture');
  const root = await temp(), repo = await project(root), logLines = [], captures = [];
  const folders = { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME', kimi: 'KIMI_CODE_HOME', pi: 'PI_CODING_AGENT_DIR' };
  const signIn = { claude: 'ANTHROPIC_API_KEY', codex: 'OPENAI_API_KEY', kimi: 'KIMI_API_KEY', pi: 'OPENROUTER_API_KEY', agy: 'GEMINI_API_KEY' };
  const versions = { claude: '2.1.358', codex: '0.180.0', kimi: '2.11.0', pi: '1.10.0', agy: '1.6.4' };
  const added = { HOME: root, FIXTURE_SERVER_SETTING: 'kept', WHEELCHAIR_SESSION_TOKEN: 'service-token',
    ...Object.fromEntries(Object.values(signIn).map(name => [name, 'planted-value'])),
    ...Object.fromEntries(Object.values(folders).map(name => [name, path.join(root, 'service-folder')])) };
  const prior = Object.fromEntries(Object.keys(added).map(name => [name, process.env[name]]));
  Object.assign(process.env, added);
  const personal = JSON.stringify({ mcpServers: { personal: { command: 'server' } } });
  const env = await service(root, { installedDefault: true, realGit: true, ownBin: true });
  try {
    t.mock.method(console, 'error', (...args) => logLines.push(args.join(' ')));
    t.mock.method(env.instance.nativeOwners, 'start', config => { captures.push(config); throw Object.assign(Error('captured'), { status: 422 }); });
    t.mock.method(connectors.machine('codex'), 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
    let n = 0;
    const launch = async (cli, extra = {}) => {
      t.mock.method(env.instance, 'versionGate', async () => ({ installed: true, version: versions[cli] }));
      t.mock.method(env.instance, 'cliStatus', () => ({ installed: true, logged_in: true, version: versions[cli] }));
      const thread = 'aa12bb34cd' + String(10 + n++), dir = path.join(root, '.wheelchair/accounts', cli + '-work');
      if (folders[cli]) {
        await fs.mkdir(dir, { recursive: true });
        for (const file of ['.claude.json', 'mcp.json']) await fs.writeFile(path.join(dir, file), personal);
      } else {
        await fs.mkdir(path.join(root, '.gemini/config'), { recursive: true });
        await fs.writeFile(path.join(root, '.gemini/config/mcp_config.json'), personal);
      }
      if (extra.role) {
        const name = `wc-${thread}-lead`;
        const branch = require('node:child_process').execFileSync('git', ['branch', '--show-current'], { cwd: repo, encoding: 'utf8' }).trim();
        env.instance.sessions[name] = { name, role: 'lead', cli, thread_id: thread, status: 'ready', transport: 'native', session_instance: 'parent',
          native_project: repo, project_dir: repo, worktree: repo, branch };
        extra = { ...extra, name: `wc-${thread}-${extra.role}`, started_by: name, worktree: repo, branch };
      }
      const before = captures.length;
      const reply = await api(env, 'POST', '/v1/sessions', { name: `wc-${thread}-lead`, role: 'lead', cli, thread_id: thread, token: 'session-token', project_dir: repo,
        permission_mode: 'bypass', model: { pi: 'vendor/model', codex: 'gpt-5', agy: 'gemini-helium' }[cli], ...(folders[cli] ? { account: { id: cli + '-work', dir: `~/.wheelchair/accounts/${cli}-work` } } : {}), ...extra }, hubHeader);
      assert.equal(captures.length, before + 1, `${cli}: ${JSON.stringify(reply.body)}`);
      return { config: captures.at(-1), dir };
    };
    for (const cli of Object.keys(versions)) {
      logLines.length = 0;
      const { config, dir } = await launch(cli);
      assert.equal(config.ownAccess, 'full', cli);
      assert.equal(config.env.FIXTURE_SERVER_SETTING, 'kept', cli);
      assert.equal(config.env[signIn[cli]], undefined, cli);
      if (folders[cli]) assert.equal(config.env[folders[cli]], dir, cli);
      assert.equal(config.env.WHEELCHAIR_SESSION_TOKEN, 'session-token', cli);
      assert.notEqual(config.env.TMPDIR, process.env.TMPDIR, cli);
      const removed = logLines.filter(line => line.includes('removed environment names'));
      assert.equal(removed.length, 1, cli);
      assert.ok(removed[0].includes(signIn[cli]), cli);
      assert.doesNotMatch(logLines.join('\n'), /planted-value/);
    }
    for (const [label, cli, extra] of [
      ['Pi reviewer', 'pi', { role: 'reviewer' }],
      ['Codex without full access', 'codex', { permission_mode: 'auto' }],
      ['Codex assistant', 'codex', { assistant: true, prompt_role: 'assistant', project_dir: undefined }],
      ['Pi assistant', 'pi', { assistant: true, prompt_role: 'assistant', project_dir: undefined }],
    ]) {
      const { config } = await launch(cli, extra);
      assert.notEqual(config.ownAccess, 'full', label);
      assert.equal(config.env.FIXTURE_SERVER_SETTING, undefined, label);
      assert.equal(config.env[signIn[cli]], undefined, label);
    }
  } finally {
    await env.close();
    for (const [name, value] of Object.entries(prior)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
});

function compactFixture(extra = {}, cli = 'agy') {
  const adapter = connectors.machine(cli).native({ cli, versionString: cli === 'agy' ? '1.6.4' : '2.11.0',
    sandbox: 'read-only', cwd: '/fixture', compaction_limit: 100, ...extra });
  const packets = [], events = [];
  const send = packet => packets.push(packet);
  const receive = frame => adapter.receive(frame, send, event => events.push(event));
  adapter.start(send);
  receive({ id: packets[0].id, result: { protocolVersion: 1 } });
  receive({ id: packets[1].id, result: { sessionId: 'sid' } });
  events.length = 0;
  const update = update => receive({ method: 'session/update', params: { sessionId: 'sid', update } });
  const prompt = (id = 'one') => adapter.encode({ op: 'submit', id, text: 'hello' });
  const reply = (packet, result = { stopReason: 'end_turn' }) => receive({ id: packet.id, result });
  const usage = used => update({ sessionUpdate: 'usage_update', used });
  const message = text => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
  const compact = () => packets.filter(p => p.method === 'session/prompt' && p.params.prompt[0].text === '/compact');
  return { adapter, packets, events, receive, update, prompt, reply, usage, message, compact };
}

test('Antigravity compacts once at the limit after emitting its reply and before settling', () => {
  const f = compactFixture();
  const first = f.prompt(); f.usage(100); f.message('answer'); f.reply(first);
  assert.deepEqual(f.events.map(e => e.type), ['started', 'receipt', 'message']);
  assert.equal(f.compact().length, 1);
  assert.deepEqual(f.compact()[0].params.prompt, [{ type: 'text', text: '/compact' }]);
  assert.throws(() => f.prompt('busy'), /busy/);
  f.reply(f.compact()[0]);
  assert.equal(f.events.at(-1).status, 'completed');
  assert.equal(f.events.filter(e => e.type === 'message').length, 1);
  const second = f.prompt('two'); f.reply(second);
  assert.equal(f.compact().length, 2);
  f.reply(f.compact()[1]);
  assert.equal(f.events.filter(e => e.type === 'settled').length, 2);
});

test('Antigravity skips compaction without a qualifying completed turn or limit', () => {
  for (const scenario of ['under', 'unset', 'no usage', 'report', 'interrupted', 'failed', 'refused', 'refused then text', 'limit']) {
    const extra = scenario === 'unset' ? { compaction_limit: null } : scenario === 'report' ? { saveReport: () => ({}) } : {};
    const f = compactFixture(extra);
    const p = f.prompt();
    if (scenario !== 'no usage') f.usage(scenario === 'under' ? 99 : 100);
    f.message('reply');
    if (scenario === 'interrupted') f.adapter.encode({ op: 'interrupt', id: 'stop' });
    if (scenario.startsWith('refused')) f.receive({ id: 1000, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { name: 'danger' } } });
    if (scenario === 'refused then text') f.message('recovered');
    f.reply(p, { stopReason: scenario === 'interrupted' ? 'cancelled' : scenario === 'failed' ? 'error' : scenario === 'limit' ? 'max_tokens' : 'end_turn' });
    assert.equal(f.compact().length, 0, scenario);
    assert.equal(f.events.at(-1).type, 'settled', scenario);
  }
});

test('Antigravity suppresses compaction updates and refuses its permissions', () => {
  const f = compactFixture(); const p = f.prompt(); f.usage(101); f.message('original'); f.reply(p);
  const before = JSON.stringify(f.events);
  f.message('hidden');
  f.update({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thought' } });
  f.update({ sessionUpdate: 'tool_call', toolCallId: 'x', name: 'read_file', args: {} });
  f.receive({ id: 123, method: 'session/request_permission', params: { sessionId: 'sid', toolCall: { toolCallId: 'x' } } });
  assert.equal(f.packets.at(-1).result.outcome.outcome, 'cancelled');
  assert.equal(JSON.stringify(f.events), before);
  f.reply(f.compact()[0]);
  assert.equal(f.events.filter(e => e.type === 'message').length, 1);
  assert.equal(f.events.find(e => e.type === 'message').digest, require('node:crypto').createHash('sha256').update('original').digest('hex'));
  assert.equal(f.events.at(-1).status, 'completed');
});

test('Interrupt during compaction cancels once and keeps the original completed result', () => {
  const f = compactFixture(); const p = f.prompt(); f.usage(100); f.reply(p);
  const cancel = f.adapter.encode({ op: 'interrupt', id: 'stop' });
  assert.equal(cancel.method, 'session/cancel');
  f.reply(f.compact()[0], { stopReason: 'cancelled' });
  assert.equal(f.events.filter(e => e.type === 'receipt' && e.submit === 'stop' && e.outcome === 'accepted').length, 1);
  assert.equal(f.events.at(-1).status, 'completed');
});

test('Antigravity ignores failed or unusual compaction replies and accepts the next turn', () => {
  for (const response of [{ error: { code: -32000 } }, { result: { stopReason: 'cancelled' } }]) {
    const f = compactFixture(); const p = f.prompt(); f.usage(100); f.reply(p);
    f.receive({ id: f.compact()[0].id, ...response });
    assert.equal(f.events.at(-1).status, 'completed');
    const next = f.prompt('next'); f.usage(1); f.reply(next);
    assert.equal(f.events.at(-1).status, 'completed');
  }
});

test('Compaction timeout cancels, settles after grace and ignores a late reply', t => {
  const callbacks = [];
  t.mock.method(global, 'setTimeout', (fn, ms) => { const timer = { fn, ms, unref() {} }; callbacks.push(timer); return timer; });
  t.mock.method(global, 'clearTimeout', () => {});
  const f = compactFixture(); const p = f.prompt(); f.usage(100); f.reply(p);
  const compact = f.compact()[0];
  assert.ok(callbacks[0].ms >= 90000);
  callbacks[0].fn();
  assert.equal(f.packets.filter(p => p.method === 'session/cancel').length, 1);
  assert.equal(f.events.filter(e => e.type === 'settled').length, 0);
  callbacks[1].fn();
  assert.equal(f.events.at(-1).status, 'completed');
  f.reply(compact);
  assert.equal(f.events.filter(e => e.type === 'settled').length, 1);
  const next = f.prompt('next'); f.usage(1); f.reply(next);
  assert.equal(f.events.filter(e => e.type === 'settled').length, 2);
});

test('Kimi never compacts with an Antigravity compaction limit', () => {
  const f = compactFixture({}, 'kimi'); const p = f.prompt(); f.usage(100); f.reply(p);
  assert.equal(f.compact().length, 0);
  assert.equal(f.events.at(-1).status, 'completed');
});
