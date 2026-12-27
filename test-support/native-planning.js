'use strict';

// Scripted App Server for the machine and hub planning tests. A drafter
// gets only its pinned snapshot, list, handoff and typed result operation.
module.exports = function install(t, bin) {
  const connector = require('../connectors').machine('codex');
  t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const home = process.env.CODEX_HOME;
  delete process.env.CODEX_HOME;
  t.after(() => { if (home !== undefined) process.env.CODEX_HOME = home; });
  require('node:fs').writeFileSync(require('node:path').join(bin, 'codex'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(1);
const send = value => console.log(JSON.stringify(value));
const threadId = require('node:crypto').randomUUID();
const path = require('node:path'), fs = require('node:fs');
const marker = name => path.join(${JSON.stringify(bin)}, name);
const recovering = fs.existsSync(marker('recover-verifier'));
const recording = fs.existsSync(marker('record-turns'));
let turn, report, verifierTools, round, predecessor, stops = 0;
function invoke(id, args) {
  send({ id, method: 'item/tool/call', params: { threadId, turnId: turn.id, callId: id,
    tool: 'wheelchair_planning_' + id, arguments: args } });
}
let draft, worker, builder, lead, aliases, firstIdea;
function call(id, args) {
  send({ id, method: 'item/tool/call', params: { threadId, turnId: turn.id, callId: id + (id === 'session_stop' ? ++stops : ''),
    tool: 'wheelchair_' + id, arguments: args } });
}
function record(method, fields = {}) {
  if (recording) fs.appendFileSync(marker('codex-turns'), JSON.stringify({
    role: builder ? 'builder' : lead ? 'lead' : 'helper', method, turnId: turn.id, ...fields
  }) + '\\n');
}
const verified = text => {
  if (builder && text.includes('Verified pinned fixture')) fs.appendFileSync(marker('verified'), '1');
};
const end = () => {
  send({ method: 'turn/completed', params: { threadId, turn: { ...turn, status: 'completed' } } });
  record('turn/completed');
};
function waitForMarker(name, next) {
  const deadline = Date.now() + 20000;
  const gate = setInterval(() => {
    if (fs.existsSync(marker(name))) {
      clearInterval(gate);
      next();
    } else if (Date.now() >= deadline) {
      clearInterval(gate);
      fs.writeFileSync(marker('refused'), 'missing ' + name);
    }
  }, 30);
}
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
  const { method, id, params, result } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize') reply({});
  if (method === 'configRequirements/read') reply({ requirements: null });
  if (method === 'config/read') reply({ config: { features: { hooks: false } } });
  if (method === 'hooks/list') reply({ data: [] });
  if (method === 'thread/start') {
    const tools = params.dynamicTools.map(t => t.name);
    lead = tools.includes('wheelchair_planning_start');
    const unrestricted = params.sandbox === 'danger-full-access';
    const shellTools = tools.includes('wheelchair_shell') && tools.includes('wheelchair_shell_wait')
      ? ['wheelchair_shell', 'wheelchair_shell_wait'] : [];
    const verifierNames = ['wheelchair_ack_context', ...(shellTools.length ? ['wheelchair_read_attachment', ...shellTools] : [])];
    verifierTools = (params.sandbox === 'read-only' || unrestricted) && !process.env.WHEELCHAIR_SESSION_TOKEN
      && tools.length === verifierNames.length && verifierNames.every(name => tools.includes(name));
    builder = tools.includes('wheelchair_build_progress');
    if (builder && process.env.WHEELCHAIR_SESSION_TOKEN) process.exit(6);
    worker = tools.includes('wheelchair_build_result');
    if (worker) {
      aliases = params.dynamicTools.find(t => t.name === 'wheelchair_git_commit')?.inputSchema.properties.repo?.enum;
      if ((params.sandbox !== 'workspace-write' && !unrestricted) || process.env.WHEELCHAIR_SESSION_TOKEN
          || !tools.includes('wheelchair_git_commit')) process.exit(5);
      const sandbox = unrestricted
        ? { type: 'dangerFullAccess' }
        : { type: 'workspaceWrite', networkAccess: false, writableRoots: [], excludeTmpdirEnvVar: true, excludeSlashTmp: true };
      return reply({ thread: { id: threadId }, model: params.model, cwd: process.cwd(), approvalPolicy: 'never', sandbox });
    }
    draft = tools.includes('wheelchair_planning_result');
    if (draft && ((params.sandbox !== 'read-only' && !unrestricted) || process.env.WHEELCHAIR_SESSION_TOKEN ||
        tools.some(name => !['wheelchair_ack_context','wheelchair_session_list','wheelchair_read_attachment','wheelchair_planning_result', ...shellTools].includes(name)))) process.exit(2);
    reply({ thread: { id: threadId }, model: params.model });
  }
  if (method === 'turn/steer') {
    const text = params.input[0].text;
    record(method, { text, expectedTurnId: params.expectedTurnId });
    verified(text);
    return reply({ turnId: params.expectedTurnId });
  }
  if (method === 'turn/start') {
    turn = { id: require('node:crypto').randomUUID() };
    const text = params.input[0].text;
    record(method, { text });
    send({ method: 'turn/started', params: { threadId, turn } });
    reply({ turn });
    if (params.input[0].text.includes('complete verification report as your final answer')) {
      if (!verifierTools) process.exit(7);
      // This extra verifier tests the machine admission gate only. There
      // is no corresponding hub session to receive a verdict.
      if (fs.existsSync(marker('admission-only'))) return;
      const message = (turnId, phase, text) => send({ method: 'item/completed', params: {
        threadId, turnId, item: { id: phase, type: 'agentMessage', phase, text } } });
      message(turn.id, 'commentary', 'still checking');
      if (recovering && !fs.existsSync(marker('missing-verdict'))) {
        end();
        fs.writeFileSync(marker('missing-verdict'), '');
        return;
      }
      const finish = () => {
        message(turn.id, 'final_answer', 'Verified pinned fixture');
        message('stale', 'final_answer', 'wrong report');
        end();
      };
      return fs.existsSync(marker('hold-builder')) ? waitForMarker('release-verifier', finish) : finish();
    }
    if (!builder && params.input[0].text.includes('retire-builder-fixture')) {
      predecessor = fs.readFileSync(marker('stop-builder'), 'utf8');
      return call('session_stop', { name: predecessor });
    }
    if (builder && fs.existsSync(marker('capture-test'))) {
      const image = fs.readFileSync(marker('capture-test'), 'utf8');
      return image ? call('image', { path: image, title: 'Prior capture' }) : end();
    }
    verified(text);
    if (builder && (recovering || fs.existsSync(marker('hold-builder'))) && text.includes('wheelchair_build_progress'))
      return call('verification_open', { attempt: recovering ? 'missing-report' : 'pinned-round', pass: 1, slots: 1 });
    if ((!builder && params.input[0].text.startsWith('document-fixture')) ||
        (builder && fs.existsSync(marker('implement-plan')) && params.input[0].text.includes('wheelchair_build_progress'))) {
      if (process.env.WHEELCHAIR_SESSION_TOKEN) process.exit(11);
      return call('read_document', { file: 'docs/plans/no-origin/PLAN.md' });
    }
    if (builder && params.input[0].text.includes('wheelchair_build_progress')) return call('build_progress', {
      tasks: [{ id: 'T1', title: 'Task', status: 'pending' }], machines: ['far'], choice_waiting: false });
    if (worker && params.input[0].text.includes('wheelchair_build_result')) {
      fs.writeFileSync(aliases ? 'main/task-report.md' : 'task-report.md', '# Synthetic report');
      return call('git_commit', { ...(aliases && { repo: 'main' }), paths: ['task-report.md'], message: 'Task report' });
    }
    if (!draft) {
      if (lead && text.startsWith('report-nudge-fixture'))
        return waitForMarker('probe-lead-tool', () => call('read_document', { file: 'docs/plans/no-origin/PLAN.md' }));
      // A lead told of a round decision starts it with its own tool, then writes that round's idea.
      const round = fs.existsSync(marker('next-idea')) && text.match(/round start --record '?(wcft-[\\w-]+)'? --proof '?([\\w-]+)'?/);
      if (round) return call('round', { record: round[1], proof: round[2], title: 'Search filters', work: 'plan' });
      if (lead && text.startsWith('first-idea-fixture')) {
        firstIdea = true;
        return call('read_document', { file: 'docs/plans/no-origin/IDEA.md' });
      }
      if (lead && text.includes('Standalone build verified')) fs.writeFileSync(marker('standalone-build-delivered'), text);
      if (text.includes('pinned-source-report')) fs.appendFileSync(marker('review-delivery'), text);
      if (text.startsWith('approval-fixture')) return call('approval', { objections: [], ready: true, missing: [] });
      if (fs.existsSync(marker('ask-approval')) && text.includes('[card ') && text.includes('start building'))
        return call('session_start', { role: 'sub-lead', attempt: 'direct-build', brief: 'Build the approved plan.', title: 'Build directly' });
      if (text.startsWith('post-file-fixture')) return call('file', { path: path.join(process.cwd(), 'README'), title: 'Readme' });
      if (text.startsWith('plan-fixture ')) return invoke('start', { attempt: 'native-draft',
        input_commit: text.slice(13, 53), title: 'Draft', brief: 'Draft it.' });
      const notice = text.match(/planning result ([0-9a-f-]{36})/);
      if (notice) return invoke('read', { id: report = notice[1] });
      return end();
    }
    if (!params.input[0].text.includes('wheelchair_planning_result')) process.exit(3);
    send({ id: 'draft', method: 'item/tool/call', params: { threadId, turnId: turn.id, callId: 'result',
      tool: 'wheelchair_planning_result', arguments: { outcome: 'done', summary: 'Draft', report: 'Synthetic draft' } } });
  }
  if (!method && result?.success === false) { fs.writeFileSync(marker('refused'), id); fs.writeFileSync(marker('refused-why'), JSON.stringify(result)); }
  if (!method && result?.success) {
    if (recovering) fs.appendFileSync(marker('stages'), id + ' ');
    if (id === 'session_start' || id === 'approval') fs.writeFileSync(marker(id), result.contentItems[0].text);
    if (id === 'round') {
      fs.writeFileSync(marker('round'), result.contentItems[0].text);
      return call('read_document', { file: 'docs/plans/second/IDEA.md' });
    }
    if (id === 'read_document' && lead && fs.existsSync(marker('probe-lead-tool'))) {
      fs.writeFileSync(marker('lead-tool-result'), JSON.stringify(result));
      return waitForMarker('release-lead', end);
    }
    if (id === 'read_document' && fs.existsSync(marker('next-idea'))) {
      const { file, base } = JSON.parse(result.contentItems[0].text);
      return call('document', { file, base, message: 'Start the second idea', content: fs.readFileSync(marker('next-idea'), 'utf8') });
    }
    if (id === 'read_document' && firstIdea) {
      const { file, base, content } = JSON.parse(result.contentItems[0].text);
      if (content !== null) process.exit(25);
      return call('document', { file, base, message: 'Save the first idea',
        content: '---\\nslug: no-origin\\nstatus: confirmed\\n---\\n\\n# First idea from the document tool\\n' });
    }
    if (id === 'document' && firstIdea) {
      firstIdea = false;
      fs.writeFileSync(marker('first-idea-written'), result.contentItems[0].text);
      return call('session_start', { role: 'mapper', attempt: 'first-idea-mapper',
        brief: 'Map the first idea fixture.', title: 'Map the first idea' });
    }
    if (id === 'read_document') {
      const { file, base, content } = JSON.parse(result.contentItems[0].text);
      return call('document', { file, base, message: 'Record fixture stage',
        content: content.replace(/status: [a-z-]+/, builder ? 'status: implementing' : 'status: approved') });
    }
    if (id === 'document') {
      if (builder) fs.writeFileSync(marker('implementation'), result.contentItems[0].text);
      if (builder) return call('build_progress', { tasks: [{ id: 'T1', title: 'Task', status: 'pending' }], machines: ['far'], choice_waiting: false });
      fs.writeFileSync(marker('document'), result.contentItems[0].text);
      return end();
    }
    if (id === 'build_progress') return call('worker_start', { task: 'T1', attempt: 'approved-worker', provider: 'gpt',
      title: 'Task', brief: 'Do T1' });
    if (id === 'worker_report') {
      const { name, content, revision, repo } = JSON.parse(result.contentItems[0].text);
      if (content !== '# Synthetic report') process.exit(8);
      return call('worker_merge', { name, ...(repo ? { repo, commit: revision[repo] } : { commit: revision }) });
    }
    if (id === 'worker_start' || id === 'worker_merge' || id === 'worker_cleanup') {
      if (id !== 'worker_start') fs.writeFileSync(marker(id), result.contentItems[0].text);
      const gate = setInterval(() => {
        if (id === 'worker_start' && fs.existsSync(marker('merge-now'))) {
          clearInterval(gate);
          const { session } = JSON.parse(result.contentItems[0].text);
          return call('worker_report', { name: session.name, page: 0 });
        }
        if (id === 'worker_merge' && fs.existsSync(marker('cleanup-now'))) {
          clearInterval(gate);
          return call('worker_cleanup', { name: fs.readFileSync(marker('cleanup-now'), 'utf8') });
        }
        if (!fs.existsSync(marker('verify-now'))) return;
        clearInterval(gate);
        call('verification_open', { attempt: 'pinned-round', pass: 1, slots: 1 });
      }, 30);
      return;
    }
    if (id === 'verification_open') return call('verifier_start', { attempt: 'approved-verifier', provider: 'gpt',
      slot: 1, round: round = JSON.parse(result.contentItems[0].text).round_id, title: 'Verify', brief: 'Check the pinned fixture' });
    if (recovering && id === 'verifier_start') {
      predecessor = JSON.parse(result.contentItems[0].text).session.name;
      const gate = setInterval(() => {
        if (!fs.existsSync(marker('reconcile-now'))) return;
        clearInterval(gate);
        call('verification_reconcile', { round, slot: 1, attempt: 'approved-verifier' });
      }, 30);
      return;
    }
    if (id === 'verifier_start' && fs.existsSync(marker('hold-builder'))) {
      fs.writeFileSync(marker('verifier-started'), result.contentItems[0].text);
      return waitForMarker('release-builder', end);
    }
    if (id === 'verification_reconcile') {
      const state = JSON.parse(result.contentItems[0].text);
      if (state.state !== 'unresolved' || state.custody?.state !== 'preserved') return fs.writeFileSync(marker('refused'), 'custody');
      return call('session_stop', { name: predecessor });
    }
    if (id === 'session_stop') {
      if (JSON.parse(result.contentItems[0].text).pending && stops < 8)
        return setTimeout(() => call('session_stop', { name: predecessor }), 100);
      if (!builder) {
        fs.writeFileSync(marker('stop-receipt'), result.contentItems[0].text);
        return end();
      }
      return call('verifier_replace', { attempt: 'recovered-verifier', provider: 'gpt', replaces: predecessor,
        slot: 1, round, title: 'Recheck', brief: 'Retry the pinned fixture' });
    }
    if (id === 'git_commit') {
      const head = cwd => require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
      return call('build_result', { task: 'T1', summary: 'Task complete', ...(aliases
        ? { commits: Object.fromEntries(aliases.map(a => [a, head(a)])), report: 'main:task-report.md' }
        : { commit: head('.'), report: 'task-report.md' }) });
    }
    if (id === 'build_result') require('node:fs').writeFileSync(${JSON.stringify(require('node:path').join(bin, 'worker-result'))}, result.contentItems[0].text);
    if (id === 'read') {
      if (JSON.parse(result.contentItems[0].text).report !== 'Synthetic draft') process.exit(4);
      return invoke('close', { id: report, as: 'set-aside' });
    }
    if (id === 'close') require('node:fs').writeFileSync(${JSON.stringify(require('node:path').join(bin, 'closed-report'))}, report);
    end();
  }
});`, { mode: 0o755 });
};

// Serialized into the scripted Claude process. All commands in these turns run
// through the session's own shell tool.
async function standaloneTurn(text, { call, marker, send, wc, card }) {
  const assert = require('node:assert/strict');
  const fs = require('node:fs');
  const path = require('node:path');
  const aliases = fs.existsSync('main') ? ['main', 'other'] : [''];
  const member = (alias, file) => path.join(alias, file);
  const repo = alias => alias ? ' --repo ' + alias : '';
  const git = alias => alias ? 'git -C ' + alias : 'git';
  const end = (result = 'Done') => send({ type: 'result', subtype: 'success', result });
  const receipt = (name, value) => fs.writeFileSync(marker(name), JSON.stringify(value));
  const temp = (name, content) => {
    const file = path.join(process.env.TMPDIR, name);
    fs.writeFileSync(file, content);
    return JSON.stringify(file);
  };
  const run = async (command, started) => {
    let result = await call('shell', { command });
    started?.(result);
    while (result.running) result = await call('shell_wait', { job: result.job });
    assert.equal(result.exit, 0, JSON.stringify(result));
    return result.output.trim();
  };
  const write = (cli, command) => run(cli + ' ' + command).then(JSON.parse);
  const start = async (role, brief, extra = '', attempt = role) => {
    const result = await write(wc, 'session start --full --role ' + role + ' --provider claude --attempt standalone-' + attempt +
      ' --brief-file ' + temp(role + '.txt', brief) + ' --title Fixture' + extra);
    return result.session;
  };
  const stop = async name => {
    const deadline = Date.now() + 8000;
    do {
      const result = await write(wc, 'session stop ' + name);
      if (!result.pending) return result;
      await new Promise(resolve => setTimeout(resolve, 30));
    } while (Date.now() < deadline);
    assert.fail('Worker stop did not settle');
  };
  const report = fields => write(card, 'result ' + temp('result.json', JSON.stringify({ outcome: 'done', ...fields })));
  const checkout = async () => ({
    path: await run('git rev-parse --show-toplevel'),
    branch: await run('git branch --show-current'),
    head: await run('git rev-parse HEAD'),
  });
  const partial = text.match(/^\[wc:from ([\w-]+)\] Standalone partial commit ready/);
  const delivered = text.match(/^\[wc:from ([\w-]+)\] result.*: (Standalone worker complete|Verified standalone fixture)/);
  if (partial) {
    const name = partial[1];
    const args = ' --task T1 --replaces ' + name;
    await assert.rejects(start('worker', 'Finish standalone edits.', args, 'live-replacement'), /replacement must be a dead worker/);
    await stop(name);
    receipt('standalone-replacement', await start('worker', 'Finish standalone edits.', args, 'replacement'));
  } else if (delivered?.[2] === 'Standalone worker complete') {
    const name = delivered[1];
    const revisions = Object.fromEntries(aliases.map(alias => {
      const revision = alias ? text.match(new RegExp(alias + '=([0-9a-f]{40})'))?.[1] : text.match(/commit ([0-9a-f]{40})/)?.[1];
      assert.ok(revision, text);
      return [alias, revision];
    }));
    for (const alias of aliases) {
      assert.equal((await write(wc, 'git merge' + repo(alias) + ' --ff-only ' + revisions[alias])).ok, true);
    }
    await stop(name);
    assert.equal((await write(wc, 'git worktree-remove ' + name)).ok, true);
    receipt('standalone-merged', revisions);
    receipt('standalone-verifier', await start('verifier', 'Verify standalone edits.'));
  } else if (delivered?.[2] === 'Verified standalone fixture') {
    receipt('standalone-verdict-delivered', text);
    receipt('standalone-build-result', await report({ task: 'build', summary: 'Standalone build verified' }));
  } else if (text.includes('Build the approved plan.')) {
    const brief = fs.existsSync(marker('replacement')) ? 'Make a partial standalone commit.' : 'Make standalone edits.';
    receipt('standalone-worker', await start('worker', brief, ' --task T1'));
  } else if (text.includes('Make a partial standalone commit.')) {
    fs.writeFileSync('standalone-partial.md', 'Partial work from the first worker');
    assert.equal((await write(wc, 'git commit --paths standalone-partial.md --message Partial')).ok, true);
    receipt('standalone-partial-tip', await checkout());
    const { sessions } = await write(wc, 'session list --full');
    const builder = sessions.find(session => session.role === 'sub-lead' && session.live);
    await write(card, 'message ' + temp('partial.json', JSON.stringify({ to: builder.name, text: 'Standalone partial commit ready' })));
  } else if (text.includes('Make standalone edits.') || text.includes('Finish standalone edits.')) {
    if (text.includes('Finish standalone edits.')) {
      assert.equal(await run('cat standalone-partial.md'), 'Partial work from the first worker');
      receipt('standalone-replacement-tip', await checkout());
    }
    if (fs.existsSync(marker('keyed'))) {
      const listing = await run('test -z "${FIXTURE_KEY+set}" && ' + wc + ' tool list');
      const output = await run(wc + ' tool run demo', initial => {
        assert.equal(initial.running, true, 'Keyed command must outlast the initial shell wait');
        receipt('keyed-initial', initial.output);
        fs.writeFileSync(marker('release-keyed'), '');
      });
      receipt('keyed-result', { listing, output });
    }
    const revisions = {};
    for (const alias of aliases) {
      const file = 'standalone-' + (alias || 'main') + '.md';
      fs.writeFileSync(member(alias, file), 'Built in ' + (alias || 'main'));
      assert.equal((await write(wc, 'git commit' + repo(alias) + ' --paths ' + file + ' --message Fixture')).ok, true);
      revisions[alias] = await run(git(alias) + ' rev-parse HEAD');
    }
    receipt('standalone-worker-result', await report({
      task: 'T1', summary: 'Standalone worker complete', ...(aliases[0]
        ? { commits: revisions, report: 'main:standalone-main.md' }
        : { commit: revisions[''], report: 'standalone-main.md' })
    }));
  } else if (text.includes('Verify standalone edits.')) {
    for (const alias of aliases) {
      const label = alias || 'main';
      assert.equal(await run('cat ' + member(alias, 'standalone-' + label + '.md')), 'Built in ' + label);
    }
    const result = 'Verified standalone fixture';
    send({ type: 'assistant', message: { content: [{ type: 'text', text: result }] } });
    return end(result);
  }
  return end();
}

// Script Claude through its scoped tool client. Reader profiles retrieve the
// pinned documents and their listings with the same tools offered to the CLI.
module.exports.stream = async function stream(bin) {
  await require('node:fs/promises').writeFile(require('node:path').join(bin, 'claude'), `#!${process.execPath}
const argv = process.argv;
if (argv[2] === '--version') { console.log('2.1.348 (Claude Code)'); process.exit(0); }
if (argv[2] === 'auth') { console.log('{"loggedIn":true}'); process.exit(0); }
const value = flag => argv[argv.indexOf(flag) + 1];
if (process.env.WHEELCHAIR_SESSION_TOKEN) process.exit(1);
const session_id = value('--session-id');
const entry = JSON.parse(value('--mcp-config')).mcpServers.wheelchair;
const client = require(entry.args[0]).connect(entry.args[1]);
const names = client.tools.map(t => t.name);
const lead = names.includes('wheelchair_planning_start');
const coordinator = names.includes('wheelchair_worker_report');
const author = !coordinator && names.includes('wheelchair_document');
const isolated = names.includes('wheelchair_check');
const shell = names.includes('wheelchair_shell');
if (shell && value('--tools') !== 'Read,Edit,Write,Glob,Grep,WebSearch,WebFetch') process.exit(1);
if (!shell && value('--tools') !== '') process.exit(1);
if (!lead && !coordinator && !isolated && !shell && (!names.includes('wheelchair_snapshot') || names.some(name => ![
  ...(author ? ['wheelchair_document','wheelchair_read_document','wheelchair_mockups','wheelchair_message','wheelchair_result','wheelchair_lesson'] : []),
  'wheelchair_snapshot','wheelchair_planning_result','wheelchair_session_list','wheelchair_read_attachment','wheelchair_read_context','wheelchair_ack_context'
].includes(name)))) process.exit(2);
const send = body => console.log(JSON.stringify({ session_id, ...body }));
const marker = name => require('node:path').join(${JSON.stringify(bin)}, name);
const standalone = ${standaloneTurn.toString()};
const wc = ${JSON.stringify('node ' + JSON.stringify(require.resolve('../viewer/app/wc.js')))};
const card = ${JSON.stringify('node ' + JSON.stringify(require.resolve('../viewer/app/card.js')))};
const read = async file => JSON.parse((await client.execute('wheelchair_snapshot', { file, page: 0 })).content[0].text);
let coordinatorOpen = false;
require('node:readline').createInterface({input:process.stdin}).on('line', async line => {
  const row = JSON.parse(line);
  if (row.type === 'control_request') return send({ type: 'control_response', response: { request_id: row.request_id, subtype: 'success' } });
  send(row);
  if (lead) {
    if (!names.includes('wheelchair_read_document') || names.includes('wheelchair_edit') || isolated || coordinator) process.exit(23);
    if (row.message.content.startsWith('after restart')) {
      const read = await client.execute('wheelchair_read_document', { file: 'docs/plans/no-origin/PLAN.md' });
      if (!JSON.parse(read.content[0].text).base) process.exit(24);
    }
    return send({ type: 'result', subtype: 'success', result: 'Ready' });
  }
  if (require('node:fs').existsSync(marker('standalone'))) {
    try {
      if (!shell || coordinator) throw Error('Missing standalone shell profile: ' + names.join(', '));
      const call = async (tool, args) => JSON.parse((await client.execute('wheelchair_' + tool, args)).content[0].text);
      return await standalone(row.message.content, { call, marker, send, wc, card });
    } catch (error) {
      require('node:fs').writeFileSync(marker('standalone-error'), error.stack);
      return send({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'Standalone fixture failed' });
    }
  }
  if (shell && row.message.content.includes('Map the first idea fixture.')) {
    const fs = require('node:fs');
    try {
      const reading = await client.execute('wheelchair_read_document', { file: 'docs/plans/no-origin/IDEA.md' });
      const { content } = JSON.parse(reading.content[0].text);
      if (!content?.includes('First idea from the document tool')) throw Error(reading.content[0].text);
      fs.writeFileSync(marker('first-idea-mapped'), content);
    } catch (error) {
      fs.writeFileSync(marker('first-idea-error'), error.stack);
    }
    return send({ type: 'result', subtype: 'success', result: 'Done' });
  }
  if (shell && !coordinator) {
    const call = async (tool, args) => JSON.parse((await client.execute('wheelchair_' + tool, args)).content[0].text);
    const run = async command => {
      let result = await call('shell', { command });
      while (result.running) result = await call('shell_wait', { job: result.job });
      if (result.exit !== 0) throw Error(JSON.stringify(result));
      return result.output;
    };
    const multi = require('node:fs').existsSync('main');
    if (names.includes('wheelchair_build_result')) {
      require('node:fs').writeFileSync(multi ? 'main/task-report.md' : 'task-report.md', '# Synthetic report');
      const saved = await call('git_commit', { ...(multi && { repo: 'main' }), paths: ['task-report.md'], message: 'Task report' });
      if (!saved.ok) throw Error(JSON.stringify(saved));
      const head = cwd => require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' }).trim();
      const accepted = await call('build_result', { task: 'T1', summary: 'Done', ...(multi
        ? { commits: { main: head('main'), other: head('other') }, report: 'main:task-report.md' }
        : { commit: head('.'), report: 'task-report.md' }) });
      require('node:fs').writeFileSync(${JSON.stringify(require('node:path').join(bin, 'worker-result'))}, JSON.stringify(accepted));
      return send({ type: 'result', subtype: 'success', result: 'Done' });
    }
    if ((await run(multi ? 'cat main/task-report.md' : 'cat task-report.md')) !== '# Synthetic report') process.exit(22);
    const result = 'Verified pinned fixture';
    send({ type: 'assistant', message: { content: [{ type: 'text', text: result }] } });
    return send({ type: 'result', subtype: 'success', result });
  }
  if (isolated) {
    if (names.includes('wheelchair_git_commit') || names.includes('wheelchair_worker_start')) process.exit(18);
    const call = async (tool, args) => JSON.parse((await client.execute('wheelchair_' + tool, args)).content[0].text);
    const first = await call('check', { command: 'if test -d main; then test -f main/README && test -f other/README; else test -f README; fi' });
    if (first.code) process.exit(19);
    const multi = typeof first.revision === 'object';
    if (names.includes('wheelchair_edit')) {
      const saved = await call('edit', { ...(multi && { repo: 'main' }), action: 'write', file: 'task-report.md',
        content: '# Synthetic report', message: 'Task report', base: multi ? first.revision.main : first.revision });
      const verified = await call('check', { command: multi ? 'cat main/task-report.md' : 'cat task-report.md' });
      if (verified.code || verified.output !== '# Synthetic report'
          || (multi ? verified.revision.main : verified.revision) !== saved.commit) process.exit(20);
      const accepted = await call('build_result', { task: 'T1', summary: 'Done',
        ...(multi ? { commits: verified.revision, report: 'main:task-report.md' } : { commit: saved.commit, report: 'task-report.md' }) });
      require('node:fs').writeFileSync(${JSON.stringify(require('node:path').join(bin, 'worker-result'))}, JSON.stringify(accepted));
      return send({ type: 'result', subtype: 'success', result: 'Done' });
    }
    if (names.length !== 3) process.exit(21);
    const checked = await call('check', { command: multi ? 'cat main/task-report.md' : 'cat task-report.md' });
    if (checked.code || checked.output !== '# Synthetic report') process.exit(22);
    const result = 'Verified pinned fixture';
    send({ type: 'assistant', message: { content: [{ type: 'text', text: result }] } });
    return send({ type: 'result', subtype: 'success', result });
  }
  if (!coordinator && !names.includes('wheelchair_planning_result')) {
    if (!author && names.includes('wheelchair_session_list')) process.exit(12);
    const root = await read('.');
    const prefix = root.kind === 'repositories' ? 'main/' : '';
    const plan = await read(prefix + 'docs/plans/no-origin/PLAN.md');
    if (prefix && (await read('other/README')).revision !== root.members.other) process.exit(13);
    const result = plan.content.split('\\n').find(line => line.startsWith('pinned-source-report'));
    if (!result) process.exit(14);
    if (author) {
      const call = async (tool, args) => JSON.parse((await client.execute('wheelchair_' + tool, args)).content[0].text);
      const designer = names.includes('wheelchair_mockups');
      const file = 'docs/plans/no-origin/' + (designer ? 'artifacts/mockup-start.html' : 'MAP.md');
      const { base } = await call('read_document', { file });
      if (base !== plan.revision) process.exit(15);
      const content = designer ? '<p>' + result + '</p>' : result;
      if (!(await call('document', { file, base, content, message: 'Save fixture' })).ok) process.exit(16);
      if (designer) await call('mockups', { summary: result,
        manifest: [{ artifact: 'mockup-start', title: 'Start', width: 400, height: 600 }] });
      else await call('result', { summary: result, task: 'mapper', outcome: 'done' });
      return send({ type: 'result', subtype: 'success', result: 'Done' });
    }
    send({ type: 'assistant', message: { content: [{ type: 'text', text: result }] } });
    return send({ type: 'result', subtype: 'success', result });
  }
  if (coordinator) {
    const fs = require('node:fs');
    const marker = name => require('node:path').join(${JSON.stringify(bin)}, name);
    const wait = async name => { while (!fs.existsSync(marker(name))) await new Promise(resolve => setTimeout(resolve, 30)); };
    const call = async (tool, args) => JSON.parse((await client.execute('wheelchair_' + tool, args)).content[0].text);
    const end = () => {
      coordinatorOpen = false;
      send({ type: 'result', subtype: 'success', result: 'done' });
    };
    if (JSON.stringify(row).includes('Verified pinned fixture')) fs.appendFileSync(marker('verified'), '1');
    if (coordinatorOpen) {
      fs.appendFileSync(marker('claude-steers'), JSON.stringify(row) + '\\n');
      return;
    }
    if (!JSON.stringify(row).includes('wheelchair_build_progress')) return end();
    coordinatorOpen = true;
    const file = 'docs/plans/no-origin/PLAN.md';
    const { base, content } = await call('read_document', { file });
    const saved = await call('document', { file, base, message: 'Begin task', content: content.replace('status: approved', 'status: implementing') });
    fs.writeFileSync(marker('implementation'), JSON.stringify(saved));
    await call('build_progress', { tasks: [{ id: 'T1', title: 'Task', status: 'pending' }], machines: ['far'], choice_waiting: false });
    const provider = fs.existsSync(marker('sandbox')) ? 'claude' : 'gpt';
    const { session: { name } } = await call('worker_start', { task: 'T1', attempt: 'approved-worker', provider,
      title: 'Task', brief: 'Do T1' });
    await wait('merge-now');
    const report = await call('worker_report', { name, page: 0 });
    if (report.content !== '# Synthetic report') process.exit(8);
    const merge = report.repo ? { name, repo: report.repo, commit: report.revision[report.repo] } : { name, commit: report.revision };
    fs.writeFileSync(marker('worker_merge'), JSON.stringify(await call('worker_merge', merge)));
    if (!report.repo) {
      await wait('cleanup-now');
      fs.writeFileSync(marker('worker_cleanup'), JSON.stringify(await call('worker_cleanup', { name })));
    }
    await wait('verify-now');
    const { round_id } = await call('verification_open', { attempt: 'pinned-round', pass: 1, slots: 1 });
    await call('verifier_start', { attempt: 'approved-verifier', provider,
      slot: 1, round: round_id, title: 'Verify', brief: 'Check the pinned fixture' });
    return end();
  }
  const resume = ${JSON.stringify(require('node:path').join(bin, 'draft-admitted'))};
  while (!require('node:fs').existsSync(resume)) await new Promise(resolve => setTimeout(resolve, 50));
  const root = await read('.');
  const prefix = root.kind === 'repositories' ? 'main/' : '';
  const listing = await read(prefix + 'docs/plans/no-origin');
  const plan = await read(prefix + 'docs/plans/no-origin/PLAN.md');
  if (!JSON.parse(listing.content).includes('PLAN.md') || !plan.content.includes('status: planning')) process.exit(3);
  if (prefix && (await read('other/README')).revision !== root.members.other) process.exit(4);
  await client.execute('wheelchair_planning_result', { outcome: 'done', summary: 'Draft', report: 'Synthetic draft' });
  send({ type: 'result', subtype: 'success', result: 'done' });
});`, { mode: 0o755 });
};

module.exports.group = async function group(context, machine, { enrollMembers = true } = {}) {
  const { api } = require('../viewer/test/helpers/app');
  const { execFileSync } = require('node:child_process');
  const path = require('node:path');
  const assert = require('node:assert/strict');
  const { project } = context;
  const other = path.join(context.root, 'other');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  // Its own origin: cloned straight from the project, the project's thread branches would look published here.
  git('clone', '--bare', project, other + '.git');
  git('clone', other + '.git', other);
  const repos = [{ alias: 'main', path: project }, { alias: 'other', path: other }];
  for (const repo of repos) {
    const origin = git('-C', repo.path, 'remote', 'get-url', 'origin');
    const url = 'https://github.com/example/' + repo.alias + '.git';
    git('-C', repo.path, 'remote', 'set-url', 'origin', url);
    git('-C', repo.path, 'config', 'url.file://' + origin + '.insteadOf', url);
  }
  const group = await api(context, '/multi-repo-projects', { method: 'POST',
    body: { machine, name: 'Native planning', primary: 'main', repos } });
  assert.equal(group.status, 201, JSON.stringify(group.body));
  if (enrollMembers) {
    if (context.instance.config?.native_runtime) assert.deepEqual(context.instance.options.nativePilotMembers, repos);
    else context.instance.options.nativePilotMembers = repos;
  }
  return 'multi:' + group.body.project.id;
};
