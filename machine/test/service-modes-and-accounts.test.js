'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { trackChild } = require('../../test-support/run-dir');
const {
  hubHeader,
  readyClaude,
  readyCodex,
  temp,
  write,
  fakeBin,
  hubServer,
  service,
  api,
  start,
  log,
  git,
  project,
  withEnv,
  waitFor,
} = require('./helpers/service');

const readyAuto = 'auto mode on\n❯ \n';

const readyBypass = '⏵⏵ bypass permissions on (shift+tab to cycle)\n❯ \n';
const bypassWarning = 'WARNING: Claude Code running in Bypass Permissions mode\n❯ 1. No, exit\n  2. Yes, I accept\n';
const argvOf = (env, name = 'wc-t-lead') => env.instance.sessions[name].command;
const flagValue = (argv, flag) => argv[argv.indexOf(flag) + 1];

test('permission_mode: bypass by default and when named, auto maps to auto, anything else is refused', async () => {
  const env = await service(await temp()); try {
    await start(env, { thread_id: 'a', token: 'a' });
    assert.equal(flagValue(argvOf(env, 'wc-a-lead'), '--permission-mode'), 'bypassPermissions');
    assert.equal(env.instance.sessions['wc-a-lead'].permission_mode, 'bypass');
    const defaultSettings = JSON.parse(await fs.readFile(path.join(env.state, 'settings', 'wc-a-lead.json'), 'utf8'));
    assert.equal(defaultSettings.skipDangerousModePermissionPrompt, true);
    env.fake.pane && await fs.writeFile(env.fake.pane, readyAuto);
    await start(env, { thread_id: 'b', token: 'b', permission_mode: 'auto' });
    assert.equal(flagValue(argvOf(env, 'wc-b-lead'), '--permission-mode'), 'auto');
    assert.equal(env.instance.sessions['wc-b-lead'].permission_mode, 'auto');
    const autoSettings = JSON.parse(await fs.readFile(path.join(env.state, 'settings', 'wc-b-lead.json'), 'utf8'));
    assert.equal(autoSettings.skipDangerousModePermissionPrompt, undefined);
    env.fake.pane && await fs.writeFile(env.fake.pane, readyBypass);
    await start(env, { thread_id: 'c', token: 'c', permission_mode: 'bypass' });
    assert.equal(flagValue(argvOf(env, 'wc-c-lead'), '--permission-mode'), 'bypassPermissions');
    assert.equal(env.instance.sessions['wc-c-lead'].permission_mode, 'bypass');
    for (const bad of ['bypassPermissions', 'yolo', 5, '']) {
      const result = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'd', token: 'd', worktree: env.state, permission_mode: bad }, hubHeader);
      assert.equal(result.status, 400, String(bad)); assert.match(result.body.error, /permission_mode/);
    }
    assert.equal(env.instance.sessions['wc-d-lead'], undefined);
  } finally { await env.close(); }
});
test('permission_mode does not change Codex', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', token: 'beta', permission_mode: 'bypass', codex_mode: 'sandboxed', effort: 'max' });
    const argv = argvOf(env, 'wc-t-worker');
    assert.deepEqual(argv.slice(0, 6), ['codex', '-s', 'workspace-write', '-a', 'never', '-c']);
    assert.ok(!argv.some(a => /bypass|--effort|--permission-mode/.test(a)));
  } finally { await env.close(); }
});
test('codex_mode: unrestricted by default for all roles, sandboxed isolates workers and keeps reviewers read-only, anything else is refused', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', token: 'a', thread_id: 'a' });
    const free = argvOf(env, 'wc-a-worker');
    assert.deepEqual(free.slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
    assert.ok(!free.includes('-s') && !free.includes('-a'));
    assert.ok(free.some(a => /^notify=/.test(a)) && free.some(a => /trust_level/.test(a)));
    assert.equal(env.instance.sessions['wc-a-worker'].codex_mode, 'unrestricted');
    await start(env, { cli: 'codex', role: 'worker', token: 'b', thread_id: 'b', codex_mode: 'sandboxed' });
    assert.deepEqual(argvOf(env, 'wc-b-worker').slice(0, 7), ['codex', '-s', 'workspace-write', '-a', 'never', '-c', 'sandbox_workspace_write.network_access=true']);
    assert.equal(env.instance.sessions['wc-b-worker'].codex_mode, 'sandboxed');
    await start(env, { cli: 'codex', role: 'reviewer', token: 'c', thread_id: 'c', codex_mode: 'unrestricted' });
    assert.deepEqual(argvOf(env, 'wc-c-reviewer').slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
    await start(env, { cli: 'codex', role: 'reviewer', token: 'r', thread_id: 'r', codex_mode: 'sandboxed' });
    const reviewer = argvOf(env, 'wc-r-reviewer');
    assert.deepEqual(reviewer.slice(0, 5), ['codex', '-s', 'read-only', '-a', 'never']);
    assert.ok(!reviewer.includes('--dangerously-bypass-approvals-and-sandbox'));
    for (const bad of ['yolo', '', 1, null]) {
      const result = await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'codex', thread_id: 'd', token: 'd', worktree: env.state, codex_mode: bad }, hubHeader);
      assert.equal(result.status, 400, String(bad)); assert.match(result.body.error, /codex_mode/);
    }
  } finally { await env.close(); }
});
test('codex_mode does not change Claude', async () => {
  const env = await service(await temp()); try {
    await start(env, { thread_id: 'u', token: 'u', codex_mode: 'unrestricted' });
    assert.ok(!argvOf(env, 'wc-u-lead').some(a => /dangerously|sandbox/.test(a)));
  } finally { await env.close(); }
});
test('Codex effort is passed as model_reasoning_effort when set', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', thread_id: 'effort', token: 'effort', effort: 'xhigh' });
    const argv = argvOf(env, 'wc-effort-worker');
    const index = argv.indexOf('model_reasoning_effort=xhigh');
    assert.ok(index > 0);
    assert.deepEqual(argv.slice(index - 1, index + 1), ['-c', 'model_reasoning_effort=xhigh']);
  } finally { await env.close(); }
});
test('Codex without effort has no model_reasoning_effort setting', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', thread_id: 'noeffort', token: 'noeffort' });
    assert.ok(!argvOf(env, 'wc-noeffort-worker').some(a => a.startsWith('model_reasoning_effort')));
  } finally { await env.close(); }
});
test('a bypass session is ready on the bypass status line, not on the auto one, and an auto session the reverse', async () => {
  const env = await service(await temp(), { pane: readyBypass }); try {
    const bypass = await start(env, { thread_id: 'x', token: 'x', permission_mode: 'bypass' });
    assert.equal(bypass.status, 'ready');
    const auto = await start(env, { thread_id: 'y', token: 'y', permission_mode: 'auto' });
    assert.equal(auto.status, 'starting');
    await fs.writeFile(env.fake.pane, readyAuto);
    const other = await start(env, { thread_id: 'z', token: 'z', permission_mode: 'bypass' });
    assert.equal(other.status, 'starting');
  } finally { await env.close(); }
});
test('a Bypass Permissions confirmation is answered Down then Enter, and the session is not ready until it clears', async () => {
  const env = await service(await temp(), { pane: bypassWarning }); try {
    const session = await start(env, { permission_mode: 'bypass' });
    assert.equal(session.status, 'starting');
    const calls = await log(env);
    assert.match(calls, /send-keys -t wc-t-lead Down\nbash|send-keys -t wc-t-lead Down/);
    assert.match(calls, /send-keys -t wc-t-lead Enter/);
    await fs.writeFile(env.fake.pane, readyBypass);
    assert.equal(await env.instance.checkReady(env.instance.sessions['wc-t-lead']), true);
  } finally { await env.close(); }
});
test('effort adds --effort for Claude and is refused when unknown', async () => {
  const env = await service(await temp()); try {
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
      await start(env, { thread_id: `e${effort}`, token: effort, effort });
      assert.equal(flagValue(argvOf(env, `wc-e${effort}-lead`), '--effort'), effort);
    }
    await start(env, { thread_id: 'none', token: 'none' });
    assert.ok(!argvOf(env, 'wc-none-lead').includes('--effort'));
    const bad = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'bad', worktree: env.state, effort: 'ultra' }, hubHeader);
    assert.equal(bad.status, 400); assert.match(bad.body.error, /effort/);
  } finally { await env.close(); }
});
test('composed prompts, provider pointers, and ledger', async () => {
  const env = await service(await temp()); try {
    const root = path.resolve(__dirname, '../..');
    const names = ['Artifact','Workflow','ScheduleWakeup','SendFeedback','ShareOnboardingGuide','ReportFindings','ListAgents','ArtifactComments','ArtifactData','CronCreate','CronDelete','CronList','RemoteTrigger','PushNotification','PublishPlugin','DesignSync','EnterWorktree','ExitWorktree','EnterPlanMode','ExitPlanMode','AskUserQuestion','EndConversation'];
    for (const role of ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier']) {
      const session = await start(env, { role, thread_id: role, role_layers: '  final layer  ' });
      const file = path.join(env.state, 'prompts', `${session.name}.md`), prompt = await fs.readFile(file, 'utf8');
      const cards = !['reviewer', 'verifier'].includes(role);
      const realism = ['lead', 'sub-lead', 'reviewer', 'verifier'].includes(role);
      const repoLaw = ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier'].includes(role);
      assert.ok(prompt.startsWith(`Role: ${role}\nYour role rules${cards ? ' and card rules' : ''} are below, already loaded: do not read these files again unless this text is no longer in your context. \`<root>\` is \`${root}\`.`));
      assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app', `${role}.md`), 'utf8')).trimEnd()));
      assert.equal(prompt.includes('--- realism.md ---'), realism);
      if (realism) {
        assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/realism.md'), 'utf8')).trimEnd()));
        if (cards) assert.ok(prompt.indexOf('--- realism.md ---') < prompt.indexOf('--- cards.md ---'));
      }
      assert.equal(prompt.includes('--- repo-law.md ---'), repoLaw);
      if (repoLaw) {
        assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/repo-law.md'), 'utf8')).trimEnd()));
        const lawIndex = prompt.indexOf('--- repo-law.md ---');
        if (realism) assert.ok(prompt.indexOf('--- realism.md ---') < lawIndex);
        if (cards) assert.ok(lawIndex < prompt.indexOf('--- cards.md ---'));
      }
      assert.equal(prompt.includes('--- cards.md ---'), cards);
      if (role === 'designer') assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/cards.md'), 'utf8')).trimEnd()));
      assert.equal(prompt.includes('--- cards-lead.md ---'), role === 'lead');
      assert.ok(prompt.endsWith('\n\nfinal layer'));
      assert.equal(flagValue(session.command, '--append-system-prompt-file'), file);
      assert.equal(flagValue(session.command, '--disallowedTools'), names.join(','));
      for (const flag of ['--append-system-prompt', '--strict-mcp-config', '--disable-slash-commands']) assert.ok(!session.command.includes(flag));
      if (role === 'lead') { assert.ok(Buffer.byteLength(prompt) > 30000); assert.ok(session.command.join(' ').length < 8192); }
    }
    const custom = await start(env, { thread_id: 'custom', role_prompt: 'custom prompt', role_layers: 'ignored' });
    assert.equal(await fs.readFile(path.join(env.state, 'prompts', `${custom.name}.md`), 'utf8'), 'Role: lead\ncustom prompt');
    assert.ok(!(await fs.readFile(path.join(env.state, 'prompts', `${custom.name}.md`), 'utf8')).includes('repo-law.md'));
    const ledger = (await fs.readFile(path.join(env.state, 'session-ledger.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(ledger.length, 8); assert.deepEqual(Object.keys(ledger[0]), ['at','name','role','provider','model','account_dir','cli_session_id','thread_id']);
    assert.equal(ledger[0].account_dir, null); assert.equal(ledger[0].provider, 'claude');
    await fs.unlink(path.join(env.state, 'session-ledger.jsonl')); await fs.mkdir(path.join(env.state, 'session-ledger.jsonl'));
    await start(env, { thread_id: 'ledger-error' });
    const bad = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'bad', worktree: env.state, role_layers: 5 }, hubHeader); assert.equal(bad.status, 400);
  } finally { await env.close(); }
});
test('Codex and Antigravity first messages point to prompt files', async () => {
  // Antigravity's prepare writes ~/.gemini/config/hooks.json; keep it off the real home.
  const home = await temp(); const oldHome = process.env.HOME; process.env.HOME = home;
  try { for (const cli of ['codex', 'agy']) {
    const env = await service(await temp(), { pane: cli === 'codex' ? readyCodex : '? for shortcuts' }); try {
      const brief = 'x'.repeat(100000);
      const session = await start(env, { cli, role: 'worker', brief, ...(cli === 'agy' ? { model: 'gemini-3-pro' } : {}) });
      const message = env.instance.sessions[session.name].pending_initial || await log(env);
      const pointer = `[wc:role] Role: worker\nRead ${path.join(env.state, 'prompts', `${session.name}.md`)} before responding: it holds your role rules and card rules. Read it again only if it is no longer in your context.\n\n${brief}`;
      assert.ok(message.includes(pointer)); assert.ok(pointer.length - brief.length < 1000);
    } finally { await env.close(); }
  } } finally { process.env.HOME = oldHome; }
});
test('prompt failures precede worktree creation and permit retry', async () => {
  const root = await temp(), env = await service(root, { realGit: true }); try {
    const repo = await project(root);
    const body = { role: 'worker', cli: 'claude', thread_id: 'failure', token: 'x', project_dir: repo, project: 'project', name: 'wc-failure-worker' };
    const originalRead = require('node:fs').readFileSync;
    require('node:fs').readFileSync = function(file, ...args) { if (String(file).endsWith('/protocol/app/worker.md')) throw new Error(`missing ${file}`); return originalRead.call(this, file, ...args); };
    try { const result = await api(env, 'POST', '/v1/sessions', body, hubHeader); assert.notEqual(result.status, 201); assert.match(result.body.error, /worker.md/); } finally { require('node:fs').readFileSync = originalRead; }
    await fs.mkdir(path.join(env.state, 'prompts', 'wc-failure-worker.md'), { recursive: true });
    assert.notEqual((await api(env, 'POST', '/v1/sessions', body, hubHeader)).status, 201);
    assert.equal(git(['-C', repo, 'worktree', 'list', '--porcelain']).stdout.match(/^worktree /gm).length, 1);
    assert.equal(git(['-C', repo, 'branch', '--list', 'wc-failure*']).stdout.trim(), '');
    await fs.rmdir(path.join(env.state, 'prompts', 'wc-failure-worker.md'));
    assert.equal((await api(env, 'POST', '/v1/sessions', body, hubHeader)).status, 201);
  } finally { await env.close(); }
});

test('/v1/preview runs claude -p with the prompt on stdin and returns trimmed stdout', async () => {
  const env = await service(await temp()); try {
    const result = await withEnv({ FAKE_PREVIEW_OUT: '  rewritten sample  ' }, () => api(env, 'POST', '/v1/preview', { prompt: 'rewrite this', model: 'claude-haiku-5-5' }, hubHeader));
    assert.equal(result.status, 200); assert.deepEqual(result.body, { text: 'rewritten sample' });
    const calls = await log(env);
    assert.match(calls, /claude -p --model claude-haiku-5-5 --permission-mode dontAsk/);
    assert.match(calls, /lane=1/);
    assert.equal(await fs.readFile(`${env.fake.log}.stdin`, 'utf8'), 'rewrite this');
  } finally { await env.close(); }
});
test('/v1/preview refuses a bad request, a session token, and reports a non-zero exit with the last stderr line', async () => {
  const env = await service(await temp()); try {
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, { 'x-wheelchair-session-token': 'alpha' })).status, 401);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x', model: '--bad flag' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: '  ', model: 'm' }, hubHeader)).status, 400);
    let result = await withEnv({ FAKE_PREVIEW_EXIT: '3', FAKE_PREVIEW_ERR: 'first\nNot logged in' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(result.status, 502); assert.deepEqual(result.body, { error: 'Not logged in' });
    result = await withEnv({ FAKE_PREVIEW_EXIT: '4' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(result.status, 502); assert.deepEqual(result.body, { error: 'claude exited 4' });
  } finally { await env.close(); }
});
test('/v1/preview times out with 504 without blocking the service, and reports claude not installed with 503', async () => {
  const env = await service(await temp()); try {
    env.instance.previewTimeoutMs = 300;
    const slow = withEnv({ FAKE_PREVIEW_SLEEP: '5' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal((await api(env, 'GET', '/health')).status, 200); // the loop is free while the preview waits
    const result = await slow;
    assert.equal(result.status, 504); assert.deepEqual(result.body, { error: 'preview timed out after 60 s' });
    const missing = await withEnv({ PATH: '/nonexistent-wheelchair-test' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(missing.status, 503); assert.deepEqual(missing.body, { error: 'claude is not installed' });
  } finally { await env.close(); }
});

test('account starts bind the CLI environment, validate directories, and report account status', async () => {
  const root = await temp(); const oldHome = process.env.HOME; process.env.HOME = root;
  const env = await service(root);
  try {
    for (const [cli, variable, id] of [['claude', 'CLAUDE_CONFIG_DIR', 'one'], ['codex', 'CODEX_HOME', 'two']]) {
      await start(env, { cli, thread_id: id, account: { id, dir: `~/.wheelchair/accounts/${id}` } });
      assert.match(await log(env), new RegExp(`${variable}=${root}/\\.wheelchair/accounts/${id}`));
    }
    const defaultSession = await start(env, { thread_id: 'default' });
    assert.equal(defaultSession.account, 'default-claude');
    const invalid = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'x', worktree: root, account: { id: 'bad', dir: '~/elsewhere/bad' } }, hubHeader);
    assert.equal(invalid.status, 400);
    const status = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.deepEqual(status.body.accounts.map(a => a.id).sort(), ['default-claude', 'default-gemini', 'default-gpt', 'default-kimi', 'default-openrouter', 'one', 'two']);
    const preflight = await api(env, 'POST', '/v1/preflight', { dir: '~/elsewhere/bad' }, hubHeader); assert.equal(preflight.status, 400);
  } finally { await env.close(); process.env.HOME = oldHome; }
});

test('usage and failures are forwarded with account and limit time', async () => {
  const root = await temp(); const hub = await hubServer(); const env = await service(root, { config: { hub_url: hub.url } });
  try {
    const session = await start(env);
    const headers = { 'x-wheelchair-session-token': 'alpha' };
    await api(env, 'POST', '/v1/agent/hooks', { type: 'usage-source', payload: { rate_limits: { five_hour: { used_percentage: 100, resets_at: 2000000000 }, seven_day: { used_percentage: 40, resets_at: 2100000000 } } } }, headers);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'limit-hit', error: 'rate_limit' }, headers);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-failed', error: 'broken' }, headers);
    const events = hub.calls.map(c => JSON.parse(c.body)).filter(x => x.session === session.name);
    assert.equal(events.find(e => e.type === 'usage').reading.account, 'default-claude');
    assert.equal(events.find(e => e.type === 'limit-hit').limited_until, new Date(2000000000 * 1000).toISOString());
    assert.equal(events.find(e => e.type === 'turn-failed').error, 'broken');
  } finally { await env.close(); await hub.close(); }
});

test('statusline posts a live reading and preflight accepts an account directory', async () => {
  const root = await temp(); const oldHome = process.env.HOME; process.env.HOME = root;
  const hub = await hubServer(); const env = await service(root, { config: { hub_url: hub.url } });
  try {
    await start(env);
    const payload = JSON.stringify({ model: { display_name: 'opus' }, rate_limits: { five_hour: { used_percentage: 42, resets_at: 2000000000 } } });
    const child = spawn(path.join(__dirname, '../statusline.sh'), ['claude', 'wc-t-lead'], { env: { ...process.env, WHEELCHAIR_STATE_DIR: env.state, WHEELCHAIR_SESSION_TOKEN: 'alpha' }, stdio: ['pipe', 'pipe', 'pipe'] });
    trackChild(child);
    let output = ''; child.stdout.on('data', chunk => { output += chunk; }); child.stdin.end(payload);
    assert.equal(await new Promise(resolve => child.on('close', resolve)), 0);
    assert.equal(output.trim(), 'opus · 5h 42%');
    const second = spawn(path.join(__dirname, '../statusline.sh'), ['claude', 'wc-t-lead'], { env: { ...process.env, WHEELCHAIR_STATE_DIR: env.state, WHEELCHAIR_SESSION_TOKEN: 'alpha' }, stdio: ['pipe', 'pipe', 'pipe'] });
    trackChild(second);
    second.stdin.end(payload);
    assert.equal(await new Promise(resolve => second.on('close', resolve)), 0);
    assert.equal(hub.calls.map(c => JSON.parse(c.body)).filter(e => e.type === 'usage').length, 1);
    assert.equal(hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'usage').reading.five_hour.used, 42);
    const dir = path.join(root, '.wheelchair/accounts/test'); await write(path.join(dir, 'auth.json'), '{}');
    const preflight = await api(env, 'POST', '/v1/preflight', { dir: '~/.wheelchair/accounts/test' }, hubHeader);
    assert.equal(preflight.status, 200); assert.deepEqual(preflight.body, { ok: true, status: 0, stdout: 'preflight: no OAuth tokens (API-key auth?); nothing to do\n', stderr: '' }); assert.ok((await fs.stat(path.join(dir, '.wheelchair-refresh.lock'))).isFile());
  } finally { await env.close(); await hub.close(); process.env.HOME = oldHome; }
});
test('preflight preserves its wire shape for success, refusal and spawn failure', async () => {
  const root = await temp(); const fake = await fakeBin(root, readyClaude);
  const secret = path.join(root, 'secret'); await write(secret, 'correct-secret\n');
  const script = `
    const { MachineService } = require('./machine/service.js');
    const { closeHttpServer } = require('./test-support/http-teardown.js');
    const connectors = require('./connectors');
    const adapter = connectors.machine('codex');
    const root = process.argv[1];
    const service = new MachineService({ stateDir: root + '/state', host: '127.0.0.1', port: 0, secretFile: root + '/secret', win: { procRoot: root, etcRoot: root, runRoot: root } });
    (async () => {
      await service.listen();
      const responses = [];
      for (const mode of ['success', 'refusal', 'spawn']) {
        adapter.preflightCommand = () => mode === 'spawn'
          ? { file: root + '/missing-preflight', args: [] }
          : { file: process.execPath, args: ['-e', mode === 'success' ? "process.stdout.write('passed')" : "process.stderr.write('refused'); process.exit(2)"] };
        const response = await fetch('http://127.0.0.1:' + service.server.address().port + '/v1/preflight', {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'correct-secret' }, body: JSON.stringify({ dir: '~/.wheelchair/accounts/test' })
        });
        responses.push({ status: response.status, body: await response.json() });
      }
      console.log('RESULT ' + JSON.stringify(responses));
      await closeHttpServer(service.server);
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `;
  const child = spawnSync(process.execPath, ['-e', script, root], { encoding: 'utf8', env: { ...process.env, HOME: root, PATH: `${fake.bin}:${process.env.PATH}`, FAKE_LOG: fake.log, FAKE_PANE: fake.pane }, timeout: 30000 });
  assert.equal(child.status, 0, child.stderr);
  const line = child.stdout.split('\n').find(value => value.startsWith('RESULT '));
  assert.ok(line, child.stdout);
  const [success, refusal, failure] = JSON.parse(line.slice(7));
  assert.deepEqual(success, { status: 200, body: { ok: true, status: 0, stdout: 'passed', stderr: '' } });
  assert.deepEqual(refusal, { status: 409, body: { ok: false, status: 2, stdout: '', stderr: 'refused' } });
  assert.equal(failure.status, 409);
  assert.deepEqual(failure.body, { ok: false, status: 127, stdout: '', stderr: `spawnSync ${root}/missing-preflight ENOENT` });
});
test('login sessions start, expose state, accept code and stay out of session recovery', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const env = await service(root); try {
    const started = await api(env, 'POST', '/v1/logins', { account: 'test', cli: 'claude', dir: '~/.wheelchair/accounts/test' }, hubHeader);
    assert.equal(started.status, 201); const cmd = await log(env); assert.doesNotMatch(cmd.split('\n').find(line => line.includes('new-session') && line.includes('wc-login-test')), / -c /); assert.match(cmd.split('\n').find(line => line.includes('new-session') && line.includes('wc-login-test')), /PATH=/); assert.match(cmd, /CLAUDE_CONFIG_DIR=/); assert.match(cmd, /auth.*login/); assert.doesNotMatch(cmd, /WHEELCHAIR_SESSION_TOKEN/);
    await write(env.fake.pane, 'starting'); assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'starting');
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude.txt'), 'utf8'));
    assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'waiting');
    assert.equal((await api(env, 'POST', '/v1/logins/test/code', { code: 'test-code' }, hubHeader)).status, 200);
    assert.match(await log(env), /test-code[\s\S]*paste-buffer -p -d -b \S+ -t =wc-login-test:[\s\S]*send-keys -t =wc-login-test: Enter/);
    await write(env.fake.pane, '__wc_login_exit 0'); assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'done');
    process.env.FAKE_CLAUDE_AUTH = '{"loggedIn":false}'; assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'failed'); delete process.env.FAKE_CLAUDE_AUTH;
    process.env.FAKE_SESSIONS = 'wc-login-test'; await env.instance.recoverFromTmux(); assert.equal(env.instance.sessions['wc-login-test'], undefined);
    assert.equal((await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body.some(s => s.name === 'wc-login-test'), false);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'test', cli: 'claude', dir: '~/bad/test' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'default-gpt', cli: 'codex', dir: null }, hubHeader)).status, 201);
    const codexCommand = (await log(env)).split('\n').find(line => line.includes('new-session') && line.includes('wc-login-default-gpt'));
    assert.doesNotMatch(codexCommand, / -c \/[^ ]/); assert.match(codexCommand, /codex.*login.*--device-auth/); assert.doesNotMatch(codexCommand, /WHEELCHAIR_SESSION_TOKEN/);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'other', cli: 'codex', dir: '~/.wheelchair/accounts/other' }, hubHeader)).status, 201);
    assert.match(await log(env), /CODEX_HOME=.*accounts\/other/);
  } finally { delete process.env.FAKE_SESSIONS; delete process.env.FAKE_CLAUDE_AUTH; if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; await env.close(); }
});
test('Claude login menu is answered once across repeated login state reads', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const env = await service(root); try {
    const started = await api(env, 'POST', '/v1/logins', { account: 'menu', cli: 'claude', dir: '~/.wheelchair/accounts/menu' }, hubHeader);
    assert.equal(started.status, 201);
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude-menu.txt'), 'utf8'));
    const first = await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader);
    assert.equal(first.body.state, 'starting');
    await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader);
    const commands = (await log(env)).split('\n').filter(line => line.includes('send-keys -t wc-login-menu Enter'));
    assert.equal(commands.length, 1);
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude.txt'), 'utf8'));
    assert.equal((await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader)).body.state, 'waiting');
  } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; await env.close(); }
});
test('default Claude start preserves complete command and settings', async () => {
  const root = await temp(), env = await service(root); try {
    const session = await start(env, { cli_session_id: 'fixed', role_prompt: 'role' });
    const settingsPath = path.join(env.state, 'settings', 'wc-t-lead.json');
    assert.equal(flagValue(session.command, '--append-system-prompt-file'), path.join(env.state, 'prompts', 'wc-t-lead.md'));
    assert.equal(await fs.readFile(flagValue(session.command, '--append-system-prompt-file'), 'utf8'), 'Role: lead\nrole');
    const hook = `'${path.resolve(__dirname, '../hook.sh')}' claude 'wc-t-lead'`;
    const entry = [{ hooks: [{ type: 'command', command: hook }] }];
    assert.deepEqual(JSON.parse(await fs.readFile(settingsPath, 'utf8')), { cleanupPeriodDays: 30, promptSuggestionEnabled: false, skipDangerousModePermissionPrompt: true, hooks: { Stop: entry, Notification: entry, StopFailure: entry, SubagentStart: entry, SubagentStop: entry, ...Object.fromEntries(['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].map(name => [name, [{ matcher: '*', hooks: [{ type: 'command', command: hook, async: true }] }]])) }, statusLine: { type: 'command', command: `'${path.resolve(__dirname, '../statusline.sh')}' claude 'wc-t-lead'` } });
    const sessionTmpDir = env.instance.tmpCleanup.sessionDir('wc-t-lead');
    const expected = ['env', `PATH=${process.env.PATH || ''}`, 'WHEELCHAIR_LANE=1', 'WHEELCHAIR_SESSION_TOKEN=alpha', `WHEELCHAIR_STATE_DIR=${env.state}`, `WHEELCHAIR_MACHINE_ORIGIN=http://127.0.0.1:${env.instance.config.port}`, `TMPDIR=${sessionTmpDir}`, `CLAUDE_CODE_TMPDIR=${path.join(sessionTmpDir, 'claude-tmp')}`, ...session.command].map(x => `'${x}'`).join(' ');
    assert.ok((await log(env)).includes(`tmux new-session -d -s wc-t-lead -x 200 -y 50 -c ${session.worktree} ${expected}`));
  } finally { await env.close(); }
});
test('Codex account turn ends read only new rollout lines and report limits', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const hub = await hubServer(), env = await service(root, { config: { hub_url: hub.url } });
  try {
    const session = await start(env, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } });
    const file = path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl');
    const line = (used, reached = null) => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: 2100000000 }, rate_limit_reached_type: reached } } }) + '\n';
    await write(file, line(20));
    const event = { type: 'turn-ended', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] };
    await env.instance.hook(session.name, event); await env.instance.hook(session.name, event);
    await fs.appendFile(file, line(100, 'primary')); await env.instance.hook(session.name, event);
    const events = hub.calls.map(c => JSON.parse(c.body));
    const ends = events.filter(e => e.type === 'turn-ended');
    assert.equal(events.filter(e => e.type === 'usage').length, 0); assert.equal(ends.length, 3);
    assert.equal(ends[0].reading.account, 'acct'); assert.equal(ends[0].reading.five_hour.used, 20); assert.equal(ends[2].reading.limited_until, new Date(2100000000 * 1000).toISOString());
  } finally { await env.close(); await hub.close(); if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
});

test('spooled Codex turn end carries its limit reading on drain', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const first = await service(root); await start(first, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } }); await first.close();
  try {
    const state = path.join(root, 'state');
    const configured = JSON.parse(await fs.readFile(path.join(state, 'machine.json'), 'utf8'));
    await write(path.join(state, 'machine.json'), JSON.stringify({ ...configured, host: '127.0.0.1', port: 1 }));
    await write(path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl'), JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: 100, window_minutes: 300, resets_at: 2100000000 }, rate_limit_reached_type: 'primary' } } }) + '\n');
    const hook = path.join(process.cwd(), 'machine', 'hook.sh');
    const result = spawnSync(hook, ['codex', 'wc-t-lead', JSON.stringify({ type: 'agent-turn-complete', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] })], { encoding: 'utf8', env: { ...process.env, WHEELCHAIR_STATE_DIR: state, WHEELCHAIR_SESSION_TOKEN: 'alpha' } });
    assert.equal(result.status, 0);
    const hub = await hubServer(), env = await service(root, { config: { hub_url: hub.url } });
    try {
      await env.instance.drainSpool('events');
      const events = hub.calls.map(c => JSON.parse(c.body));
      const ends = events.filter(e => e.type === 'turn-ended');
      assert.equal(ends.length, 1); assert.equal(ends[0].reading.limited_until, new Date(2100000000 * 1000).toISOString());
      assert.equal(events.filter(e => e.type === 'usage').length, 0);
    } finally { await env.close(); await hub.close(); }
  } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
});

for (const source of ['raw spool', 'live hook']) {
  test(`Codex ${source} retries the same prepared reading`, async () => {
    const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
    const hub = await hubServer(), env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
    try {
      const session = await start(env, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } });
      const rollout = path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl');
      const line = (used, reset) => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: reset }, rate_limit_reached_type: 'primary' } } }) + '\n';
      await write(rollout, line(100, 2100000000));
      const event = { type: 'turn-ended', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] };
      // The outage is for Stop delivery. Initial readiness now drains after
      // POST /sessions returns, so establish its delivery before the outage.
      assert.ok(await waitFor(() => hub.calls.some(call => call.status === 200
        && call.path.endsWith('/events') && JSON.parse(call.body).type === 'ready')));
      hub.setStatus(503);
      const dir = path.join(env.state, 'spool', 'events');
      if (source === 'raw spool') {
        await write(path.join(dir, '000000000000001-12345678-1234-1234-1234-123456789abc.json'), JSON.stringify({ ...event, session: session.name }) + '\n');
        await env.instance.drainSpool('events');
      } else {
        await env.instance.hook(session.name, event);
      }
      const files = await fs.readdir(dir); assert.equal(files.length, 1);
      const stored = JSON.parse(await fs.readFile(path.join(dir, files[0]), 'utf8'));
      assert.equal(stored.prepared, true);
      assert.equal(stored.reading.limited_until, new Date(2100000000 * 1000).toISOString());
      await fs.appendFile(rollout, line(100, 2200000000));
      hub.setStatus(200); await env.instance.drainSpool('events');
      const ends = hub.calls.filter(c => c.path.endsWith('/events')).map(c => JSON.parse(c.body)).filter(e => e.type === 'turn-ended');
      assert.equal(ends.length, 2); assert.deepEqual(ends[0], ends[1]);
      assert.equal(ends[1].reading.limited_until, new Date(2100000000 * 1000).toISOString());
      assert.equal(Object.hasOwn(ends[0], 'prepared'), false);
      assert.deepEqual(await fs.readdir(dir), []);
    } finally { await env.close(); await hub.close(); if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
  });
}
