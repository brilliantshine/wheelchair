'use strict';

// Up to three synthetic turns on one installed CLI. Only scoped handoff and
// optional loopback messaging, pinned draft or disposable document tools may be approved. Never answer a trust, account, or shell prompt.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const cli = process.argv[3];
const messaging = process.argv[4] === '--message';
const documents = process.argv[4] === '--documents';
const drafting = process.argv[4] === '--draft';
assert.equal(process.argv.length, messaging || documents || drafting ? 5 : 4);
assert.ok(process.argv[2] === '--live' && ['agy', 'kimi', 'pi'].includes(cli), 'Use --live with agy, kimi or pi');
require('../../viewer/test/helpers/isolate-models');
const { setupRealMachine } = require('../../viewer/test/helpers/real-machine');
const { api, thread } = require('../../viewer/test/helpers/app');
const connector = require('../../connectors').machine(cli);
const home = process.env.HOME;
const originalPath = process.env.PATH;
const marker = randomUUID();
async function until(read, limit = 120000) {
  const deadline = Date.now() + limit;
  do {
    if (await read()) return;
    await delay(150);
  } while (Date.now() < deadline);
  throw Error('Timed out waiting for native delivery');
}
async function draft(ctx, request, provider) {
  const service = ctx.instance;
  assert.equal((await request('/settings/preferences', { provider_orders: { 'sub-lead': [provider] } }, 'PUT')).status, 200);
  const made = await thread(ctx, { project: ctx.project, cli: 'codex', message: 'peer' });
  const lead = service.sessions[made.sessions[0].name];
  assert.equal(lead.transport, 'native');
  const route = '/threads/' + made.id;
  await until(async () => (await api(ctx, route + '/chat')).body.thread.sessions[0].turn_ended);
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd: lead.worktree, encoding: 'utf8' }).trim();
  const dir = 'docs/plans/example';
  await fs.mkdir(path.join(lead.worktree, dir), { recursive: true });
  await fs.writeFile(path.join(lead.worktree, dir, 'IDEA.md'), '---\nslug: example\nstatus: confirmed\n---\n\nIdea.\n');
  await fs.writeFile(path.join(lead.worktree, dir, 'MAP.md'), marker);
  await fs.writeFile(path.join(lead.worktree, dir, 'PLAN.md'), '---\nslug: example\nstatus: planning\n---\n\n# Fixture\n');
  git('add', dir);
  git('commit', '-m', 'Synthetic planning input');
  const session = async body => {
    const res = await require('../../viewer/test/helpers/app').machinePost(ctx, '/machine/session', { calling_session: lead.name, ...body });
    assert.equal(res.status, 200, res.body?.detail);
    return res.body;
  };
  const assignment = { action: 'start', role: 'sub-lead', purpose: 'planning', input_commit: git('rev-parse', 'HEAD'),
    attempt_id: 'live-draft', title: 'Draft', brief: 'Read the example map and report its marker.' };
  const started = await session(assignment);
  const name = started.session.name;
  const seen = new Set();
  let id;
  await until(async () => {
    const candidate = service.sessions[name];
    if (!candidate) return false;
    assert.equal(candidate.cli, cli);
    assert.equal(candidate.transport, 'native');
    const review = (await api(ctx, route + '/native-review')).body.review;
    if (review && !seen.has(review.key)) {
      assert.equal(review.helper, name);
      assert.equal(review.kind, 'tool');
      assert.equal(review.cwd, candidate.worktree);
      assert.equal(review.command, 'Wheelchair tool ' + ['wheelchair_snapshot', 'wheelchair_planning_result'][seen.size] + '()');
      const response = await request(route + '/native-review', { helper: name, key: review.key, decision: 'allow' });
      assert.ok([200, 202].includes(response.status), 'native helper permission refused');
      seen.add(review.key);
    }
    const state = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
    id = state.sessions.find(s => s.name === name)?.planning?.result?.id;
    return !!id;
  });
  const saved = await session({ action: 'planning-result', id });
  assert.ok(saved.report.trim() === marker, 'Private report did not match the pinned marker');
  await session({ action: 'planning-close', id, as: 'set-aside' });
  const owner = service.nativeOwners.owners.get(name);
  await until(async () => (await service.nativeOwners.inspect(owner.launch)).work === 'settled');
  await until(async () => !(await session({ action: 'stop', name })).pending);
  await until(async () => {
    const res = await request(route + '/archive', {});
    assert.equal(res.status, 200, res.body?.detail || 'archive refused');
    return !res.body.pending;
  });
  console.log(cli, 'pinned planning marker received, private draft closed and thread archived');
}

async function smoke() {
  if (cli === 'kimi') {
    process.env.KIMI_CODE_HOME ||= path.join(home, '.kimi-code');
    process.env.PATH = path.join(home, '.kimi-code/bin') + path.delimiter + originalPath;
  }
  const executable = require('node:child_process').execFileSync('sh', ['-c', 'command -v "$1"', 'sh', cli], { encoding: 'utf8' }).trim();
  assert.ok(path.isAbsolute(executable));
  // Use a synthetic role, never the user's project or thread history.
  let checkpoint;
  connector.native.roleInput = () => drafting
    ? '[wc:role] Synthetic draft. Call wheelchair_snapshot with file docs/plans/example/MAP.md and page 0. Then call wheelchair_planning_result with outcome done, summary Draft and report equal to the exact content string you read. No other tools. End your turn.'
    : documents
    ? '[wc:role] Synthetic document fixture. Reply READY only. On the next turn read the file using wheelchair_read_document and use the returned base to call wheelchair_document exactly once. No commands or other tools.'
    : messaging
    ? '[wc:role] This is an isolated synthetic messaging test. Reply READY. When asked, use wheelchair_message exactly once. No files, commands or other tools.'
    : '[wc:role] You are a synthetic queue fixture. No commands, tools or files after confirming the handoff. ' +
    ' '.repeat(18000) + 'Answer the first turn with READY. For subsequent turns return only the marker requested by the user.';
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    instance.options.nativePilotProject = project;
    if (messaging || drafting) {
      if (drafting) Object.assign(instance.options, { nativePilotProviders: [cli], nativePilotChildren: true, nativePilotPlanning: true });
      else instance.options.nativeMessagingProvider = cli;
      const peer = require('../../connectors').machine('codex');
      peer.preflightCommand = () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] });
      const bin = path.join(root, 'bin');
      await fs.rm(path.join(bin, 'codex'), { force: true });
      checkpoint = path.join(root, 'observed');
      await fs.writeFile(path.join(bin, 'codex'), '#!' + process.execPath + '\n' +
        "if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }\n" +
        "if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }\n" +
        await fs.readFile(require.resolve('./native-scripted-peer'), 'utf8'), { mode: 0o700 });
      const env = instance.launchEnv.bind(instance);
      instance.launchEnv = (session, ...args) => session.cli === cli ? env(session, ...args)
        : [...env(session, ...args), ['PATH', bin], ['ROLE', 'lead'], ['CHECKPOINT', checkpoint]];
    } else if (documents) Object.assign(instance.options, { nativePilotChildren: true, nativeRequired: true,
      nativePilotProviders: [cli], nativePilotDocuments: 'example' });
    else Object.assign(instance.options, { nativeReadOnlyTools: true, nativeHistoryProvider: cli });
    if (cli === 'agy') {
      const find = connector.findTranscript;
      connector.findTranscript = session => {
        // The disposable machine has a separate home from the live CLI.
        const temporary = process.env.HOME;
        try { process.env.HOME = home; return find(session); }
        finally { process.env.HOME = temporary; }
      };
    }
    if (cli === 'pi') {
      // Point read-only account and transcript discovery at the same normal
      // CLI profile that the wrapper below uses. Never copy credentials.
      const profile = path.join(home, '.pi/agent');
      const { loginStatus, findTranscript } = connector;
      connector.loginStatus = dir => loginStatus(dir || profile);
      connector.findTranscript = (session, dir) => findTranscript(session, dir || profile);
    }
    const bin = path.join(root, 'bin', cli);
    await fs.rm(bin, { force: true });
    // Only the CLI gets its usual home. Wheelchair keeps its own temporary home.
    const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
    await fs.writeFile(bin, '#!/bin/sh\ncase "$1" in acp|models|--mode|--version) ;; *) exit 1 ;; esac\n' +
      'export HOME=' + quote(home) + '\nexec ' + quote(executable) + ' "$@"\n', { mode: 0o700 });
    if (connector.checkVersion) await instance.checkVersion(cli);
    // Pi also loads the role file as a system prompt. Keep both inputs
    // synthetic so the normal lead workflow doesn't conflict with this probe.
    if (documents && cli === 'pi') {
      const launch = instance.startNamed.bind(instance);
      instance.startNamed = (input, ...args) => {
        input.role_prompt = connector.native.roleInput();
        return launch(input, ...args);
      };
    }
    const start = instance.startIn.bind(instance);
    instance.startIn = (input, ...args) => {
      if (drafting && input.cli === cli) {
        assert.equal(input.role, 'sub-lead');
        assert.equal(input.purpose, 'planning');
        // Only the fixture-generated system prompt in the temporary machine.
        const prompt = path.join(instance.stateDir, 'prompts', args[0] + '.md');
        assert.equal(args[7], prompt);
        require('node:fs').writeFileSync(prompt, connector.native.roleInput());
      } else assert.ok(((!drafting && input.cli === cli) || ((messaging || drafting) && input.cli === 'codex')) && input.role === 'lead');
      return start({ ...input, required_native_protocol: 1 }, ...args);
    };
  } });
  const service = ctx.instance;
  service.config.hub_url = ctx.server.url;
  const provider = require('../../connectors').manifest(cli).provider;
  const request = (url, body, method = 'POST') => api(ctx, url, { method, body, timeoutMs: 65000 });
  try {
    const peer = messaging && await thread(ctx, { project: ctx.project, cli: 'codex', message: 'peer' });
    if (messaging) {
      assert.equal(peer.sessions?.[0]?.transport, 'native', peer.error);
      assert.equal(peer.sessions[0].cli, 'codex');
    }
    if (cli === 'pi') assert.equal((await request('/settings/models',
      { provider, slot: 'heavy', model: 'qwen/qwen3.5-9b', effort: 'low' }, 'PUT')).status, 200);
    if (cli === 'agy') assert.equal((await request('/settings/models',
      { provider, slot: 'heavy', model: 'gemini-4-neon', effort: 'low' }, 'PUT')).status, 200);
    if (drafting) return await draft(ctx, request, provider);
    assert.equal((await request('/settings/balancing', { lead_order: [provider] }, 'PUT')).status, 200);
    const made = await request('/threads', { project: ctx.project, cli });
    const lead = made.body.sessions?.[0];
    assert.ok(lead?.transport === 'native' && lead.cli === cli, 'Native lead was not admitted');
    const route = '/threads/' + made.body.id;
    const owner = service.nativeOwners.owners.get(lead.name);
    const unexpected = [];
    const operations = [];
    if (documents) {
      const spool = service.spool.bind(service);
      service.spool = (kind, payload, ...rest) => {
        if (kind === 'cards') unexpected.push('card ' + payload.kind);
        return spool(kind, payload, ...rest);
      };
      const git = service.git.bind(service);
      service.git = (session, input) => {
        operations.push(input.operation);
        return git(session, input);
      };
      service.server.on('request', request => {
        if (request.url.startsWith('/v1/agent/') && request.url !== '/v1/agent/git')
          unexpected.push(request.url.split('?')[0]);
      });
    }
    const chat = async () => (await api(ctx, route + '/chat')).body;
    const evidence = () => require('../../machine/lib/native/journal').recover(owner.directory, owner.launch).events;
    const ended = () => {
      const events = evidence();
      assert.ok(!events.some(e => ['fault', 'stopped'].includes(e.type)), 'Runner exited during delivery');
      return events.filter(e => e.type === 'settled');
    };
    const reviewed = new Set();
    await until(async () => {
      const review = (await api(ctx, route + '/native-review')).body.review;
      if (review && !reviewed.has(review.key)) {
        assert.equal(review.kind, 'tool');
        assert.match(review.command, /^Wheelchair tool wheelchair_(read|ack)_context\(\)$/);
        assert.equal(review.cwd, owner.cwd || lead.worktree);
        assert.ok(reviewed.size < 6);
        const answer = await request(route + '/native-review', { key: review.key, decision: 'allow' });
        assert.ok(answer.status >= 200 && answer.status < 300);
        reviewed.add(review.key);
      }
      return ended().length && (await chat()).thread.sessions[0].turn_ended;
    });
    if (messaging || documents) {
      const git = (...argv) => require('node:child_process').execFileSync('git', argv,
        { cwd: lead.worktree, encoding: 'utf8' }).trim();
      const tool = documents ? 'wheelchair_document' : 'wheelchair_message';
      const args = documents ? { file: 'docs/plans/example/IDEA.md', base: git('rev-parse', 'HEAD'),
        content: '# Example ' + randomUUID(), message: 'Save test idea' } : { to: peer.sessions[0].name, text: 'Check fixture?', asks: true };
      const sent = await request(route + '/messages', { client_id: randomUUID(),
        text: documents ? 'Call wheelchair_read_document exactly once with ' + JSON.stringify({file: args.file})
          + '. Then call wheelchair_document exactly once with the returned base and these other fields: '
          + JSON.stringify({ ...args, base: undefined }) + '. After success, end your turn with the plain text DONE. Never post a card or message. No other tools.'
          : 'Call ' + tool + ' exactly once with ' + JSON.stringify(args) + '. Then reply SENT. No other tools.' });
      assert.equal(sent.status, 202);
      const approvals = new Set();
      const expected = documents ? ['wheelchair_read_document', tool] : [tool];
      await until(async () => {
        const review = (await api(ctx, route + '/native-review')).body.review;
        if (review && !approvals.has(review.key)) {
          assert.ok(approvals.size < expected.length, 'Unexpected additional ' + review.command + ' after ' + operations.join(', '));
          assert.equal(review.kind, 'tool');
          assert.equal(review.command, 'Wheelchair tool ' + expected[approvals.size] + '()');
          assert.equal(review.cwd, owner.cwd || lead.worktree);
          const answer = await request(route + '/native-review', { key: review.key, decision: 'allow' });
          assert.ok(answer.status >= 200 && answer.status < 300);
          approvals.add(review.key);
        }
        return ended().length === 2 && (await chat()).thread.sessions[0].turn_ended;
      });
      assert.equal(evidence().filter(e => e.type === 'tool_confirmed').length, 1);
      if (documents) {
        assert.deepEqual(unexpected, []);
        assert.deepEqual(operations, ['read-document', 'commit-document']);
        assert.equal(evidence().filter(e => e.type === 'tool_reserved').length, 1);
        assert.equal(git('rev-parse', 'HEAD^'), args.base);
        assert.equal(git('diff', '--name-only', args.base, 'HEAD'), args.file);
        assert.equal(git('show', 'HEAD:' + args.file), args.content);
        assert.equal(git('status', '--porcelain'), '');
        await until(async () => {
          const res = await request(route + '/archive', {});
          assert.equal(res.status, 200);
          return !res.body.pending;
        });
        assert.equal((await service.nativeOwners.inspect(owner.launch)).process, 'stopped');
        console.log(cli, 'one confirmed document commit and archive');
        return;
      }
      await until(() => fs.readFile(checkpoint, 'utf8').catch(() => ''));
      assert.equal((await chat()).thread.cards.filter(c => c.text === args.text).length, 1);
      for (const url of [route, '/threads/' + peer.id]) await until(async () => {
        const res = await request(url + '/archive', {});
        assert.equal(res.status, 200);
        return !res.body.pending;
      });
      assert.equal(await fs.readFile(checkpoint, 'utf8'), 'question\n');
      console.log(cli, 'one confirmed question received by scripted peer, both threads archived');
      return;
    }
    assert.ok(evidence().some(e => e.type === 'handoff_confirmed'), 'Role was not confirmed');
    console.log(cli, 'handoff confirmed', lead.native_runtime.versionString);
    const post = client_id => request(route + '/messages', { text: 'Reply only with ' + marker + '. No tools.', client_id, ...(cli === 'pi' && { intent: 'next' }) });
    assert.equal((await post('first')).status, 202);
    // A short reply can settle before the first chat poll. Send the next
    // thought immediately, including while the first receipt is pending.
    assert.equal((await post('second')).status, 202);
    await until(async () => {
      const saved = (await chat()).thread.sessions[0];
      return ended().length === 3 && saved.turn_ended && !saved.queue?.length;
    });
    assert.deepEqual(ended().map(e => e.status), ['completed', 'completed', 'completed']);
    assert.equal(new Set(ended().map(e => e.turn)).size, 3);
    await until(async () => (await chat()).items.filter(item => item.type === 'assistant' && item.text?.trim() === marker).length === 2);
    await until(async () => {
      const res = await request(route + '/archive', {});
      assert.equal(res.status, 200);
      return !res.body.pending;
    });
    assert.equal((await service.nativeOwners.inspect(owner.launch)).process, 'stopped');
    console.log(cli, 'two identical follow-ups completed and visible, archive confirmed');
  } finally {
    try {
      for (const owner of service.nativeOwners.owners.values()) await until(() => service.nativeOwners.stop(owner.launch), 10000);
    } finally { await ctx.close(); }
  }
}
smoke().catch(error => { console.error(cli, error.message); process.exitCode = 1; });
