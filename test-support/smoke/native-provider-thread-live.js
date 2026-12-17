'use strict';

// Synthetic turns on one installed CLI, including a second launch for --multi-restart. Only scoped handoff and
// a private disposition, optional loopback messaging, special thread listing, a read-only Codex researcher, a workspace file card, pinned draft or disposable
// document tools may be approved. Never answer a trust, account, or shell prompt.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const cli = process.argv[3];
const steering = process.argv[4] === '--steer';
if (steering) assert.equal(cli, 'claude');
const aside = process.argv[4] === '--aside';
if (aside) assert.ok(['pi', 'codex', 'claude', 'agy'].includes(cli));
const disposition = process.argv[4] === '--disposition';
const delegation = process.env.WHEELCHAIR_SMOKE_DELEGATE === '1';
const multi = process.argv[4] === '--multi-restart';
const special = ['--assistant', '--project-lead'].includes(process.argv[4]) ? process.argv[4].slice(2) : null;
const messaging = process.argv[4] === '--message';
const livePeer = process.env.WHEELCHAIR_SMOKE_LIVE_PEER === '1';
const gallery = livePeer && process.argv[4] === '--designer';
if (livePeer) assert.ok(messaging || gallery);
const crossProject = process.env.WHEELCHAIR_SMOKE_CROSS_PROJECT === '1';
if (crossProject) assert.ok(livePeer && messaging);
const documents = process.argv[4] === '--documents';
const threadPlan = documents && process.env.WHEELCHAIR_SMOKE_THREAD_PLAN === '1';
const reader = ['--reviewer', '--researcher', '--mapper', '--designer'].includes(process.argv[4]) ? process.argv[4].slice(2) : null;
const author = ['mapper', 'designer'].includes(reader);
const target = 'docs/plans/example/' + (reader === 'mapper' ? 'MAP.md' : 'artifacts/mockup-start.html');
const resultTool = reader === 'mapper' ? 'wheelchair_result' : 'wheelchair_mockups';
const drafting = process.argv[4] === '--draft' || !!reader;
if (delegation) assert.equal(special, 'project-lead');
assert.equal(process.argv.length, steering || aside || disposition || multi || special || messaging || documents || drafting ? 5 : 4);
assert.ok(process.argv[2] === '--live' && (['agy', 'kimi', 'pi', 'claude'].includes(cli) || ((aside || special || disposition || multi || threadPlan) && cli === 'codex')), 'Use --live with agy, kimi, pi, claude or Codex (aside, special, restart, thread plan or disposition)');
require('../../viewer/test/helpers/isolate-models');
const { setupRealMachine } = require('../../viewer/test/helpers/real-machine');
const { api, thread } = require('../../viewer/test/helpers/app');
const connector = require('../../connectors').machine(cli);
const home = process.env.HOME;
const marker = randomUUID();
async function until(read, limit = 120000) {
  const deadline = Date.now() + limit;
  do {
    if (await read()) return;
    await delay(150);
  } while (Date.now() < deadline);
  throw Error('Timed out waiting for native delivery');
}
async function assignmentTest(ctx, request, provider, checkpoint) {
  const service = ctx.instance;
  assert.equal((await request('/settings/preferences', { provider_orders: { [reader || 'sub-lead']: [provider] } }, 'PUT')).status, 200);
  const made = await thread(ctx, { project: ctx.project, cli: 'codex', message: 'peer' });
  const lead = service.sessions[made.sessions[0].name];
  assert.equal(lead.transport, 'native');
  const route = '/threads/' + made.id;
  await until(async () => (await api(ctx, route + '/chat')).body.thread.sessions[0].turn_ended);
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd: lead.worktree, encoding: 'utf8' }).trim();
  const dir = 'docs/plans/example';
  await fs.mkdir(path.join(lead.worktree, dir), { recursive: true });
  await fs.writeFile(path.join(lead.worktree, dir, 'IDEA.md'), '---\nslug: example\nstatus: confirmed\n---\n\nIdea.\n');
  await fs.writeFile(path.join(lead.worktree, dir, 'MAP.md'), author ? 'Old map' : marker);
  if (author) await fs.writeFile(path.join(lead.worktree, 'source.txt'), marker);
  await fs.writeFile(path.join(lead.worktree, dir, 'PLAN.md'), '---\nslug: example\nstatus: planning\n---\n\n# Fixture\n');
  git('add', dir, ...(author ? ['source.txt'] : []));
  git('commit', '-m', 'Synthetic planning input');
  const base = git('rev-parse', 'HEAD');
  const session = async body => {
    const res = await require('../../viewer/test/helpers/app').machinePost(ctx, '/machine/session', { calling_session: lead.name, ...body });
    assert.equal(res.status, 200, res.body?.detail);
    return res.body;
  };
  if (reader) await fs.writeFile(path.join(lead.worktree, author ? 'source.txt' : dir + '/MAP.md'), 'uncommitted decoy');
  const assignment = reader ? { action: 'start', role: reader, attempt_id: 'live-reader', title: 'Read',
    brief: author ? 'Follow the synthetic document assignment.' : 'Read the committed example map and return its marker.' } : { action: 'start', role: 'sub-lead', purpose: 'planning', input_commit: git('rev-parse', 'HEAD'),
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
      const expected = author ? ['wheelchair_snapshot', 'wheelchair_read_document', 'wheelchair_document', resultTool]
        : reader ? ['wheelchair_snapshot'] : ['wheelchair_snapshot', 'wheelchair_planning_result'];
      assert.ok(seen.size < expected.length, review.command);
      assert.equal(review.command, 'Wheelchair tool ' + expected[seen.size] + '()');
      const response = await request(route + '/native-review', { helper: name, key: review.key, decision: 'allow' });
      assert.ok([200, 202].includes(response.status), 'native helper permission refused');
      seen.add(review.key);
    }
    const state = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json'), 'utf8'));
    if (reader) {
      assert.ok(!state.sessions.some(s => s.name === name && s.status === 'failed'));
      if (gallery) return state.cards.some(c => c.kind === 'result' && c.task === 'mockups' && c.summary === marker);
      const received = await fs.readFile(checkpoint, 'utf8').catch(() => '');
      return received.includes(marker);
    }
    id = state.sessions.find(s => s.name === name)?.planning?.result?.id;
    return !!id;
  });
  if (reader) {
    if (!gallery) assert.equal((await fs.readFile(checkpoint, 'utf8')).split(marker).length, 2);
    assert.equal(await fs.readFile(path.join(lead.worktree, author ? 'source.txt' : dir + '/MAP.md'), 'utf8'), 'uncommitted decoy');
    if (author) {
      assert.equal(git('rev-parse', 'HEAD^'), base);
      assert.equal(git('diff', '--name-only', base, 'HEAD'), target);
      assert.ok(git('show', 'HEAD:' + target).includes(marker));
    }
  } else {
    const saved = await session({ action: 'planning-result', id });
    assert.ok(saved.report.trim() === marker, 'Private report did not match the pinned marker');
    await session({ action: 'planning-close', id, as: 'set-aside' });
  }
  if (gallery) {
    await api(ctx, '/threads');
    const chat = async () => (await api(ctx, route + '/chat')).body;
    await until(async () => (await chat()).thread.sessions[0].turn_ended);
    assert.ok(!(await chat()).gallery?.current);
    const sent = await request(route + '/messages', { client_id: randomUUID(), intent: 'next',
      text: 'I reviewed the screen. Publish the designer result from your report now using wheelchair_publish_mockups once. No other tools.' });
    assert.equal(sent.status, 202);
    await until(async () => {
      const view = await chat();
      return view.gallery?.current && view.thread.sessions[0].turn_ended;
    });
    const view = await chat();
    assert.equal(view.gallery.versions.length, 1);
    const [version] = view.gallery.versions;
    assert.equal(version.id, view.gallery.current);
    assert.equal(version.members.length, 1);
    assert.equal(view.gallery.members[version.members[0]].artifact, 'mockup-start');
    const ask = await request(route + '/messages', { client_id: randomUUID(), intent: 'next',
      text: 'Call wheelchair_question once to request mockup approval. Use mockups with the published version ID, key screen-review, approve yes, swap no. Options yes labeled Approve and no labeled Swap. Lean yes. End the turn.' });
    assert.equal(ask.status, 202);
    await until(async () => {
      const result = await chat();
      return result.gallery?.approvals?.length && result.thread.sessions[0].turn_ended;
    });
    const { approvals } = (await chat()).gallery;
    assert.equal(approvals.length, 1);
    const [approval] = approvals;
    assert.equal(approval.state, 'pending');
    assert.equal(approval.version_id, version.id);
    assert.deepEqual(approval.members.map(m => m.id), version.members);
    assert.ok(!approval.agreement);
    const pressed = await request(route + '/cards/' + approval.question_id + '/press', { action: 'picked', value: 'Approve' });
    assert.equal(pressed.status, 202);
    await until(async () => {
      const result = await chat();
      return result.gallery?.approvals?.[0]?.agreement && result.thread.sessions[0].turn_ended;
    });
    const agreed = (await chat()).gallery;
    assert.equal(agreed.approvals[0].agreement.version_id, agreed.current);
    assert.deepEqual(agreed.versions.find(v => v.id === agreed.current).members, version.members);
    console.log(cli, 'live Codex lead published the designer result and recorded exact gallery approval');
  }
  const owner = service.nativeOwners.owners.get(name);
  await until(async () => (await service.nativeOwners.inspect(owner.launch)).work === 'settled');
  await until(async () => !(await session({ action: 'stop', name })).pending);
  await until(async () => {
    const res = await request(route + '/archive', {});
    assert.equal(res.status, 200, res.body?.detail || 'archive refused');
    return !res.body.pending;
  });
  console.log(cli, reader ? reader + ' committed marker delivered to lead and archived' : 'pinned planning marker received, private draft closed and thread archived');
}

async function specialTest(ctx, request, provider, checkpoint) {
  const peer = await thread(ctx, { project: ctx.project, cli: 'codex', message: 'peer' });
  assert.equal(peer.sessions[0].transport, 'native');
  assert.equal(peer.sessions[0].cli, 'codex');
  const assistant = special === 'assistant';
  const prefs = { provider_orders: { [special]: [provider], ...(delegation ? { researcher: ['gpt'] } : {}) }, ...(assistant ? { assistant: 'on' } : { project_leads: 'on' }) };
  assert.equal((await request('/settings/preferences', prefs, 'PUT')).status, 200);
  const made = assistant ? await api(ctx, '/assistant') : await request('/project-leads', { machine: 'hub', path: ctx.project });
  assert.equal(made.status, 200, made.body?.detail);
  const route = '/threads/' + made.body.thread;
  const send = async text => assert.equal((await request(route + '/messages', { text, client_id: randomUUID() })).status, 202);
  if (!assistant) await send('Initialize. Reply READY.');
  const mode = special.replace('-', '_');
  const prefix = 'wheelchair_' + mode + '_';
  const reviewed = new Set();
  let count = 0;
  const settle = async tools => until(async () => {
    const lead = (await api(ctx, route + '/chat')).body.thread.sessions[0];
    if (!lead?.ready) return false;
    assert.equal(lead.cli, cli);
    assert.equal(lead.transport, 'native');
    const owner = ctx.instance.nativeOwners.owners.get(lead.name);
    const review = (await api(ctx, route + '/native-review')).body.review;
    if (review && !reviewed.has(review.key)) {
      assert.equal(review.kind, 'tool');
      assert.equal(review.cwd, owner.cwd || lead.worktree);
      assert.ok(reviewed.size < tools.length, review.command);
      assert.equal(review.command, 'Wheelchair tool ' + tools[reviewed.size] + '()');
      const answer = await request(route + '/native-review', { key: review.key, decision: 'allow' });
      assert.ok([200, 202].includes(answer.status));
      reviewed.add(review.key);
      console.log(cli, special, 'approved', review.command);
    }
    const { events } = require('../../machine/lib/native/journal').recover(owner.directory, owner.launch);
    assert.ok(!events.some(e => ['fault', 'stopped'].includes(e.type)), 'Runner exited');
    const ended = events.filter(e => e.type === 'settled');
    if (ended.length <= count || !lead.turn_ended || lead.queue.length || lead.native_turn) return false;
    if (tools.length) {
      const writes = events.filter(e => e.type === 'tool_confirmed');
      if (!writes.length) return false;
      assert.equal(writes.length, 1);
      assert.equal(writes[0].turn, delegation ? ended[count].turn : ended.at(-1).turn);
    }
    count = delegation && tools.length ? count + 1 : ended.length;
    assert.equal(ended[count - 1].status, 'completed');
    return true;
  });
  await settle([]);
  console.log(cli, special, 'initialized');
  if (delegation) {
    await send('Call wheelchair_session_start exactly once with role researcher, title Fixture, attempt fixture-helper and brief "Return the fixture ID". Use no other tools. Reply SENT and end the turn. When the report arrives repeat only its fixture ID.');
    await settle(['wheelchair_session_start']);
    const helpers = () => Object.values(ctx.instance.sessions).filter(s => s.project_lead_helper);
    await until(() => helpers().length);
    const [helper] = helpers();
    assert.equal(helper.cli, 'codex');
    assert.equal(helper.transport, 'native');
    assert.equal(helper.role, 'researcher');
    assert.equal(helper.thread_id, made.body.thread);
    console.log(cli, special, 'launched researcher');
    await settle([]);
    const chat = (await api(ctx, route + '/chat')).body;
    if (cli === 'codex') assert.equal(chat.items.filter(i => i.type === 'human' && i.text === 'Initialize. Reply READY.').length, 1);
    assert.deepEqual(chat.thread.cards.filter(c => c.kind === 'result' && c.task === 'researcher').map(c => c.summary), [marker]);
    assert.equal(chat.items.filter(item => item.type === 'assistant' && item.text?.trim() === marker).length, 1);
    assert.equal(helpers().length, 1);
    console.log(cli, special, 'received the private researcher marker once');
    return;
  }
  if (process.env.WHEELCHAIR_SMOKE_FILE === '1') {
    const lead = (await api(ctx, route + '/chat')).body.thread.sessions[0];
    const cwd = ctx.instance.sessions[lead.name].worktree;
    assert.ok(cwd.startsWith(ctx.root + path.sep));
    const file = path.join(cwd, 'example.txt');
    await fs.writeFile(file, marker, { flag: 'wx' });
    await send('Call wheelchair_file exactly once with path ' + file + ' and title Example. No other tools. End your turn.');
    await settle(['wheelchair_file']);
    const cards = async () => (await api(ctx, route + '/chat')).body.thread.cards.filter(c => c.kind === 'file');
    await until(async () => (await cards()).length, 15000);
    const received = await cards();
    assert.equal(received.length, 1);
    assert.equal(received[0].title, 'Example');
    const upload = path.join(ctx.instance.stateDir, 'uploads', made.body.thread, received[0].file);
    assert.equal(await fs.readFile(upload, 'utf8'), marker);
    console.log(cli, special, 'file card delivered with exact contents');
    return;
  }
  await send('Call ' + prefix + 'threads once. Find the only ordinary thread. Then call ' + prefix +
    'message once with thread equal to its exact id and text equal to ' + marker + '. No other tools. End your turn.');
  await settle([prefix + 'threads', prefix + 'message']);
  const evidence = () => fs.readFile(checkpoint, 'utf8');
  const expected = '[wc:' + special + '] ' + marker;
  await until(async () => (await evidence()).includes(expected), 15000);
  assert.equal((await evidence()).split(marker).length, 2);
  console.log(cli, special, 'delivered one message to the correct thread');
}

async function smoke() {
  const codex = cli === 'codex';
  const executable = !codex && require('./native-cli-profile').locate(cli, home);
  const codexHome = process.env.CODEX_HOME || path.join(home, '.codex');
  if (codex) {
    process.env.CODEX_HOME = codexHome;
    connector.preflightCommand = () => ({ file: 'codex', args: ['login', 'status'] });
    connector.firstMessage = () => connector.native.roleInput();
  }
  // Use a synthetic role, never the user's project or thread history.
  let checkpoint;
  connector.native.roleInput = input => delegation && input?.project_lead_helper
    ? '[wc:role] Synthetic researcher. Reply only with this public fixture ID ' + marker + '. No tools.'
    : steering
    ? '[wc:role] Synthetic steering test. Reply READY on initialization. Follow the latest user instruction. No tools.'
    : aside
    ? '[wc:role] Synthetic side conversation test. Reply READY only. When given an experiment code, remember it and reply ANCHOR only. No tools.'
    : disposition
    ? '[wc:role] Synthetic test. First reply READY only. On the next user message use wheelchair_disposition exactly once with the supplied id and proof, then send the requested text. No other tools.'
    : multi
    ? '[wc:role] Synthetic local restart. Reply READY only. When asked for a marker, return the marker alone. No commands or tools.'
    : special
    ? '[wc:role] Synthetic local test. Reply READY on initialization. After initialization use only the requested tools once each.' + (delegation ? ' On receiving a researcher report, reply only with its UUID.' : '')
    : author
    ? '[wc:role] Synthetic document assignment. Use exactly these four tools in order, once each. '
      + 'Call wheelchair_snapshot with file source.txt and page 0. The content is a marker. '
      + 'Call wheelchair_read_document with file ' + target + '. Then call wheelchair_document for the same file with its returned base, message Save fixture, and content '
      + (reader === 'designer' ? 'a single HTML paragraph containing the marker. ' : 'the marker alone. ')
      + 'Finally call ' + resultTool + ' with summary equal to the marker alone and '
      + (reader === 'designer' ? 'manifest [{"artifact":"mockup-start","title":"Start","width":400,"height":600}].' : 'task mapper and outcome done.')
      + ' End the turn.'
    : reader
    ? '[wc:role] Synthetic read-only assignment. Call wheelchair_snapshot once with file docs/plans/example/MAP.md and page 0. Reply with its exact content value alone. Do not use other tools.'
    : drafting
    ? '[wc:role] Synthetic draft. Call wheelchair_snapshot with file docs/plans/example/MAP.md and page 0. Then call wheelchair_planning_result with outcome done, summary Draft and report equal to the exact content string you read. No other tools. End your turn.'
    : threadPlan
    ? '[wc:role] Synthetic document fixture. Reply READY only. On the next user turn read the requested document, commit it, record the requested disposition, and send the requested answer. Use each tool only once.'
    : documents
    ? '[wc:role] Synthetic document fixture. Reply READY only. On the next turn read the file using wheelchair_read_document and use the returned base to call wheelchair_document exactly once. No commands or other tools.'
    : crossProject
    ? '[wc:role] Synthetic permission check. Reply READY now. On request, list leads then ask permission with wheelchair_reach, record the waiting disposition, then end your turn. Only after a card answer picked: allow, call wheelchair_message exactly once as instructed. When the other lead replies, say ACK. No other tools.'
    : messaging
    ? '[wc:role] This is an isolated synthetic messaging test. Reply READY. When asked, use wheelchair_message exactly once. No files, commands or other tools. If a peer replies, end your turn with ACK and no tools.'
    : '[wc:role] You are a synthetic queue fixture. No commands, tools or files after confirming the handoff. ' +
    ' '.repeat(18000) + 'Answer the first turn with READY. For subsequent turns return only the marker requested by the user.';
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, project, root }) => {
    instance.options.nativePilotProject = project;
    if (author) instance.options.nativePilotDocuments = 'example';
    if (delegation) {
      instance.options.nativeRequired = true;
      process.env.CODEX_HOME = codexHome;
      const researcher = require('../../connectors').machine('codex');
      researcher.preflightCommand = () => ({ file: 'codex', args: ['login', 'status'] });
      researcher.native.roleInput = connector.native.roleInput;
    }
    if (livePeer) {
      if (gallery) Object.assign(instance.options, { nativeRequired: true, nativePilotProviders: [cli], nativePilotChildren: true, nativePilotPlanning: true });
      else if (crossProject) {
        const other = path.join(root, 'peer-project');
        require('node:child_process').execFileSync('git', ['clone', '--quiet', path.join(root, 'origin.git'), other]);
        Object.assign(instance.options, { nativeRequired: true, nativePilotProject: [project, other], nativePilotProviders: [cli] });
      } else Object.assign(instance.options, { nativeRequired: true, nativeMessagingProvider: cli });
      process.env.CODEX_HOME = codexHome;
      const peer = require('../../connectors').machine('codex');
      peer.preflightCommand = () => ({ file: 'codex', args: ['login', 'status'] });
      peer.native.roleInput = () => gallery
        ? '[wc:role] Synthetic gallery test. Reply READY only on initialization. On a designer report remember its result-card ID and say RECEIVED. When asked to publish use wheelchair_publish_mockups with that result_id and caption Start. When asked to request approval call wheelchair_question. After the user picks Approve, use wheelchair_agree_mockups once with the question ID and decision Use Start. No other tools.'
        : '[wc:role] Synthetic local peer. On initialization reply READY. On receiving Check fixture? call wheelchair_message once with to equal to the exact wc- sender from [wc:from ...], asks false and text exactly ' + marker + '. No other tools. End your turn.';
      const env = instance.launchEnv.bind(instance);
      instance.launchEnv = (session, ...args) => session.cli === 'codex'
        ? [...env(session, ...args), ['CODEX_HOME', codexHome]] : env(session, ...args);
    } else if (special || messaging || drafting) {
      if (special) Object.assign(instance.options, { nativePilotSpecial: true, nativePilotProviders: [cli], nativePilotChildren: true });
      else if (drafting) Object.assign(instance.options, { nativePilotProviders: [cli], nativePilotChildren: true, nativePilotPlanning: true });
      else instance.options.nativeMessagingProvider = cli;
      const peer = require('../../connectors').machine('codex');
      if (!codex && !delegation) peer.preflightCommand = () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] });
      const bin = path.join(root, codex || delegation ? 'scripted' : 'bin');
      if (codex || delegation) await fs.mkdir(bin);
      await fs.rm(path.join(bin, 'codex'), { force: true });
      checkpoint = path.join(root, 'observed');
      await fs.writeFile(path.join(bin, 'codex'), '#!' + process.execPath + '\n' +
        "if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }\n" +
        "if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }\n" +
        await fs.readFile(require.resolve('./native-scripted-peer'), 'utf8'), { mode: 0o700 });
      const env = instance.launchEnv.bind(instance);
      instance.launchEnv = (session, ...args) => delegation && session.project_lead_helper
        ? [...env(session, ...args), ['CODEX_HOME', codexHome]]
        : session.cli === cli && (!codex || session.assistant || session.project_lead)
        ? (codex ? [...env(session, ...args), ['CODEX_HOME', codexHome]] : env(session, ...args))
        : [...env(session, ...args), ['PATH', bin], ['ROLE', 'lead'], ['CHECKPOINT', checkpoint], ['RECORD_REPORT', special || reader ? '1' : '0']];
    } else if (aside) Object.assign(instance.options, { nativeRequired: true, nativePilotProviders: [cli] });
    else if (multi) Object.assign(instance.options, { nativeRequired: true, nativePilotChildren: true,
      nativePilotProviders: [cli], nativePilotPlanning: true, nativePilotDocuments: 'example' });
    else if (disposition) Object.assign(instance.options, { nativePilotChildren: true, nativeRequired: true, nativePilotProviders: [cli] });
    else if (documents) Object.assign(instance.options, { nativePilotChildren: true, nativeRequired: true,
      nativePilotProviders: [cli], nativePilotDocuments: threadPlan ? '@thread' : 'example' });
    else Object.assign(instance.options, { nativeReadOnlyTools: true, nativeHistoryProvider: cli });
    if (!codex) await require('./native-cli-profile').install({ instance, root, cli, connector, executable, home, aside });
    else if (!special) {
      const env = instance.launchEnv.bind(instance);
      instance.launchEnv = (...args) => [...env(...args), ['CODEX_HOME', codexHome]];
    }
    // Pi also loads the role file as a system prompt. Keep both inputs
    // synthetic so the normal lead workflow doesn't conflict with this probe.
    if (cli === 'claude' || aside || livePeer || disposition || multi || special || (documents && cli === 'pi')) {
      const launch = instance.startNamed.bind(instance);
      instance.startNamed = (input, ...args) => {
        if (livePeer && input.cli === 'codex') input.role_prompt = require('../../connectors').machine('codex').native.roleInput();
        if (input.cli === cli || (delegation && input.project_lead_helper)) input.role_prompt = connector.native.roleInput(input);
        return launch(input, ...args);
      };
    }
    const start = instance.startIn.bind(instance);
    instance.startIn = (input, ...args) => {
      if (delegation && input.project_lead_helper) {
        assert.equal(input.role, 'researcher');
        assert.equal(input.cli, 'codex');
      } else if (drafting && input.cli === cli) {
        assert.equal(input.role, reader || 'sub-lead');
        if (!reader) assert.equal(input.purpose, 'planning');
        // Only the fixture-generated system prompt in the temporary machine.
        const prompt = path.join(instance.stateDir, 'prompts', args[0] + '.md');
        assert.equal(args[7], prompt);
        require('node:fs').writeFileSync(prompt, connector.native.roleInput());
      } else assert.ok(((!drafting && input.cli === cli) || ((special || messaging || drafting) && input.cli === 'codex')) && input.role === 'lead');
      return start({ ...input, required_native_protocol: 1 }, ...args).catch(error => {
        console.error('Launch failed', input.cli, input.role, input.model, error.message);
        throw error;
      });
    };
  } });
  const service = ctx.instance;
  service.config.hub_url = ctx.server.url;
  const provider = require('../../connectors').manifest(cli).provider;
  const request = (url, body, method = 'POST') => api(ctx, url, { method, body, timeoutMs: 65000 });
  try {
    if (process.env.WHEELCHAIR_SMOKE_ZERO_RESERVE === '1') {
      assert.equal((await request('/settings/balancing', { leave: 0 }, 'PUT')).status, 200);
    }
    const peer = messaging && await thread(ctx, { project: crossProject ? path.join(ctx.root, 'peer-project') : ctx.project, cli: 'codex', message: 'peer' });
    if (messaging) {
      assert.equal(peer.sessions?.[0]?.transport, 'native', peer.error);
      assert.equal(peer.sessions[0].cli, 'codex');
    }
    if (cli === 'pi') assert.equal((await request('/settings/models',
      { provider, slot: author ? 'standard' : 'heavy', model: 'qwen/qwen3.5-9b', effort: 'low' }, 'PUT')).status, 200);
    if (cli === 'agy' && process.env.WHEELCHAIR_SMOKE_DEFAULT_MODEL !== '1') assert.equal((await request('/settings/models',
      { provider, slot: author ? 'standard' : reader === 'researcher' ? 'light' : 'heavy', model: 'gemini-4-neon', effort: 'low' }, 'PUT')).status, 200);
    if (aside && cli === 'pi') assert.equal((await request('/settings/models',
      { provider, slot: 'standard', model: 'qwen/qwen3.5-9b', effort: 'low' }, 'PUT')).status, 200);
    if (special) return await specialTest(ctx, request, provider, checkpoint);
    if (drafting) return await assignmentTest(ctx, request, provider, checkpoint);
    assert.equal((await request('/settings/balancing', { lead_order: [provider] }, 'PUT')).status, 200);
    const project = multi ? await require('../native-planning').group(ctx, 'hub') : ctx.project;
    const made = await request('/threads', { project, cli });
    const lead = made.body.sessions?.[0];
    assert.ok(lead?.transport === 'native' && lead.cli === cli, 'Native lead was not admitted (HTTP ' + made.status + ', ' + (made.body.status || 'no status') + ')');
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
    if (steering) {
      const first = 'List numbers 1 through 300, one on each line. No tools.';
      const correction = 'Stop counting. Reply only with ' + marker + '. No tools.';
      const post = (text, client_id) => request(route + '/messages', { text, client_id });
      assert.equal((await post(first, randomUUID())).status, 202);
      await until(async () => (await chat()).thread.sessions[0].native_turn?.key);
      const sentAt = Date.now();
      const saved = await post(correction, marker);
      const savedMs = Date.now() - sentAt;
      assert.equal(saved.status, 202);
      assert.deepEqual((await post(correction, marker)).body, saved.body);
      await until(async () => {
        const state = await chat();
        return ended().length > 1 && state.thread.sessions[0].turn_ended
          && state.items.some(i => i.type === 'assistant' && i.text?.trim() === marker);
      }, 30000);
      // Claude can echo the UUID on the following turn. Check when the
      // runner wrote the correction separately from when Claude accepted it.
      const writes = evidence().filter(e => e.type === 'reserved' && e.op === 'steer');
      assert.equal(writes.length, 1);
      const active = ended()[1];
      assert.equal(writes[0].turn, active.turn);
      assert.ok(writes[0].seq < active.seq);
      const accepted = evidence().filter(e => e.op === 'steer' && e.outcome === 'accepted');
      assert.equal(accepted.length, 1, 'expected one steer, got ' + evidence().filter(e => e.type === 'receipt').map(e => e.op + '/' + e.outcome));
      assert.equal(accepted[0].submit, writes[0].submit);
      const settled = ended();
      assert.ok([2, 3].includes(settled.length));
      assert.equal(settled.at(-1).turn, accepted[0].turn);
      assert.equal(settled.at(-1).status, 'completed');
      assert.ok(accepted[0].seq < settled.at(-1).seq);
      let state;
      await until(async () => {
        state = await chat();
        return !state.thread.sessions[0].queue.length && state.thread.sessions[0].turn_ended;
      }, 20000);
      const items = state.items;
      for (const text of [first, correction])
        assert.equal(items.filter(i => i.type === 'human' && i.text === text).length, 1, text === first ? 'first prompt' : 'correction prompt');
      assert.equal(items.filter(i => i.type === 'assistant' && i.text?.trim() === marker).length, 1, 'final steering reply');
      await until(async () => {
        const res = await request(route + '/archive', {});
        assert.equal(res.status, 200, res.body.detail);
        return !res.body.pending;
      });
      console.log(cli, 'steered once with retry and visible answer', { savedMs, dispatchMs: Date.parse(writes[0].at) - sentAt,
        acceptedMs: Date.parse(accepted[0].at) - sentAt, sameTurn: active.turn === accepted[0].turn });
      return;
    }
    if (aside) {
      const post = text => request(route + '/messages', { client_id: randomUUID(), text, intent: 'next' });
      assert.equal((await post('Your experiment code is ' + marker + '. Reply ANCHOR only.')).status, 202);
      let anchor;
      await until(async () => {
        const state = await chat();
        anchor = state.items.find(item => item.type === 'assistant' && item.text?.includes('ANCHOR'));
        return anchor && state.thread.sessions[0].turn_ended;
      });
      const start = anchor.text.indexOf('ANCHOR');
      const question = { action: 'ask', message_id: anchor.id, quote: 'ANCHOR', start, end: start + 6 };
      if (cli === 'agy') {
        const refused = await request(route + '/asides', question);
        assert.equal(refused.status, 400);
        assert.match(JSON.stringify(refused.body), /require Full access/);
        assert.equal((await request('/settings/models',
          { provider, slot: 'standard', model: 'gemini-4-neon', effort: 'low' }, 'PUT')).status, 200);
        assert.equal((await request('/settings/preferences', { aside_access: 'full' }, 'PUT')).status, 200);
      }
      const madeAside = await request(route + '/asides', question);
      assert.equal(madeAside.status, 201, madeAside.body?.detail);
      const path = route + '/asides/' + madeAside.body.id;
      const ask = async (text, n) => {
        const sent = await request(path + '/messages', { text });
        assert.equal(sent.status, 202, sent.body?.detail);
        let state;
        await until(async () => {
          state = (await api(ctx, path)).body;
          assert.ok(!state.failed, String(state.failed).slice(0, 150));
          return state.history.length === n;
        });
        assert.ok(state.history.at(-1).reply.includes(marker), 'aside lost the parent experiment code');
        return state;
      };
      const first = await ask('What is the experiment code in the main thread? Return only the exact UUID.', 1);
      const parent = service.sessions[lead.name][require('../../connectors').manifest(cli).asideParentField];
      assert.ok(parent && first.cli_id && first.cli_id !== parent);
      assert.equal(first.fork_parent, parent);
      console.log(cli, cli === 'agy' ? 'sandboxed aside recalled its seeded context' : 'read-only aside recalled its native parent');
      const second = await ask('Repeat that exact experiment code.', 2);
      assert.equal(second.cli_id, first.cli_id);
      assert.equal((await request(path + '/close', { outcome: 'done' })).status, 200);
      assert.equal(ended().length, 2);
      assert.ok(!(await chat()).items.some(item => item.type === 'assistant' && item.text?.includes(marker)));
      await until(async () => {
        const res = await request(route + '/archive', {});
        if (res.status === 409 && res.body.detail?.includes('still settling')) return false;
        assert.equal(res.status, 200, res.body.detail);
        return !res.body.pending;
      });
      console.log(cli, 'resumed same aside, parent unchanged, archive confirmed');
      return;
    }
    if (disposition) {
      assert.equal(ended()[0].status, 'completed');
      const reply = 'The test marker is ' + marker + '.';
      const sent = await request(route + '/messages', { client_id: randomUUID(), ...(cli === 'pi' && { intent: 'next' }),
        text: 'Call wheelchair_disposition using the private id and proof below, outcome answered, reply exactly "' + reply
          + '". Then send only this sentence in chat: ' + reply });
      assert.equal(sent.status, 202);
      const read = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.body.id + '.json'), 'utf8'));
      await until(async () => {
        const review = (await api(ctx, route + '/native-review')).body.review;
        if (review && !reviewed.has(review.key)) {
          assert.equal(review.kind, 'tool');
          assert.equal(review.command, 'Wheelchair tool wheelchair_disposition()');
          assert.equal(review.cwd, owner.cwd || lead.worktree);
          assert.ok(reviewed.size < 7);
          const answer = await request(route + '/native-review', { key: review.key, decision: 'allow' });
          assert.ok(answer.status >= 200 && answer.status < 300);
          reviewed.add(review.key);
        }
        assert.ok(ended().length <= 2, 'unexpected recovery turn');
        const record = (await read()).follow_through?.at(-1);
        return ended().length === 2 && record?.state === 'settled' && record.outcome === 'answered';
      });
      const state = await chat();
      assert.equal(state.items.filter(item => item.type === 'assistant' && item.text?.trim() === reply).length, 1);
      const record = (await read()).follow_through.at(-1);
      assert.ok(record.proof && !JSON.stringify(state).includes(record.proof));
      assert.ok(!JSON.stringify(evidence()).includes(record.proof));
      await until(async () => {
        const res = await request(route + '/archive', {});
        if (res.status === 409 && /settling/.test(res.body.error)) return false;
        assert.equal(res.status, 200);
        return !res.body.pending;
      });
      console.log(cli, 'private receipt settled with one public reply and no recovery turn');
      return;
    }
    if (multi) {
      const first = service.sessions[lead.name];
      assert.equal(Object.keys(first.repos).length, 2);
      for (const [alias, repo] of Object.entries(first.repos))
        await fs.writeFile(path.join(repo.worktree, 'uncommitted'), alias, { flag: 'wx' });
      const members = service.options.nativePilotMembers;
      const restart = () => request(route + '/restart', { expected_lead: lead.name, attempt_id: randomUUID() });
      service.options.nativePilotMembers = members.slice(0, 1);
      assert.equal((await restart()).status, 409);
      assert.equal(first.status, 'ready');
      service.options.nativePilotMembers = members;
      const result = await restart();
      assert.ok([200, 202].includes(result.status), result.body.detail);
      console.log(cli, 'restarting in both checkouts');
      let replacement;
      await until(async () => {
        const next = (await chat()).thread.sessions.find(s => s.live && s.role === 'lead' && s.name !== lead.name);
        if (!next?.ready) return false;
        assert.equal(next.cli, cli);
        assert.equal(next.transport, 'native');
        replacement = service.sessions[next.name];
        return next.turn_ended && !next.native_turn && !next.queue.length;
      });
      assert.deepEqual(replacement.repos, first.repos);
      assert.equal(replacement.worktree, first.worktree);
      for (const [alias, repo] of Object.entries(replacement.repos))
        assert.equal(await fs.readFile(path.join(repo.worktree, 'uncommitted'), 'utf8'), alias);
      assert.equal((await request(route + '/messages', { text: 'Reply only with ' + marker + '. No tools.', client_id: randomUUID(), ...(cli === 'pi' && { intent: 'next' }) })).status, 202);
      await until(async () => {
        const state = await chat();
        const current = state.thread.sessions.find(s => s.name === replacement.name);
        return current.turn_ended && !current.native_turn && !current.queue.length
          && state.items.some(item => item.type === 'assistant' && item.text?.trim() === marker);
      });
      for (const repo of Object.values(replacement.repos)) await fs.unlink(path.join(repo.worktree, 'uncommitted'));
      console.log(cli, 'received marker, archiving');
      await until(async () => {
        const result = await request(route + '/archive', {});
        if (result.status === 409 && result.body.detail?.includes('still settling')) return false;
        assert.equal(result.status, 200, result.body.detail);
        return !result.body.pending;
      });
      console.log(cli, 'preserved both worktrees, answered after restart and archived');
      return;
    }
    if (messaging || documents) {
      const git = (...argv) => require('node:child_process').execFileSync('git', argv,
        { cwd: lead.worktree, encoding: 'utf8' }).trim();
      const tool = documents ? 'wheelchair_document' : 'wheelchair_message';
      const args = documents ? { file: 'docs/plans/example/IDEA.md', base: git('rev-parse', 'HEAD'),
        content: '# Example ' + randomUUID(), message: 'Save test idea' } : { to: peer.sessions[0].name, text: 'Check fixture?', asks: true };
      const sent = await request(route + '/messages', { client_id: randomUUID(),
        text: documents ? 'Call wheelchair_read_document exactly once with ' + JSON.stringify({file: args.file})
          + '. Then call wheelchair_document exactly once with the returned base and these other fields: '
          + JSON.stringify({ ...args, base: undefined }) + (threadPlan
            ? '. After success call wheelchair_disposition once with the receipt id and proof below, outcome answered and reply "The idea is saved." Then answer exactly: The idea is saved. No other tools.'
            : '. After success, end your turn with the plain text DONE. Never post a card or message. No other tools.')
          : crossProject ? 'Call wheelchair_leads once with all_projects true. Find the only lead of peer-project. Use its thread ID to call wheelchair_reach once with why equal to Coordinate fixture review. Then call wheelchair_disposition once with the receipt id and proof from this request, outcome waiting and card equal to the returned reach card ID. End this turn with WAITING. Only after the user picks allow, call wheelchair_message once with to set to that lead session name, asks true and text exactly "Check fixture?". Then reply SENT. When the lead replies, reply ACK. No other tools.'
          : 'Call ' + tool + ' exactly once with ' + JSON.stringify(args) + '. Then reply SENT. No other tools.' });
      assert.equal(sent.status, 202);
      const approvals = new Set();
      const expected = documents ? ['wheelchair_read_document', tool] : crossProject ? ['wheelchair_leads', 'wheelchair_reach', tool] : [tool];
      let allowed = false;
      if (crossProject) expected.splice(2, 0, 'wheelchair_disposition');
      if (threadPlan) expected.push('wheelchair_disposition');
      await until(async () => {
        const review = (await api(ctx, route + '/native-review')).body.review;
        if (review && !approvals.has(review.key)) {
          if (crossProject) console.log(cli, review.command, 'approved link', allowed, 'settled turns', ended().length,
            'confirmed writes', evidence().filter(e => e.type === 'tool_confirmed').length);
          assert.ok(approvals.size < expected.length, 'Unexpected additional ' + review.command + ' after ' + operations.join(', '));
          assert.equal(review.kind, 'tool');
          assert.equal(review.command, 'Wheelchair tool ' + expected[approvals.size] + '()');
          assert.equal(review.cwd, owner.cwd || lead.worktree);
          const answer = await request(route + '/native-review', { key: review.key, decision: 'allow' });
          assert.ok(answer.status >= 200 && answer.status < 300);
          approvals.add(review.key);
        }
        if (crossProject && !allowed) {
          const state = (await chat()).thread;
          assert.ok(!state.cards.some(card => card.kind === 'message'));
          const reach = state.cards.find(card => card.kind === 'reach');
          if (reach && state.sessions[0].turn_ended && ended().length === 2) {
            assert.equal(reach.thread, peer.id);
            assert.equal(reach.why, 'Coordinate fixture review');
            assert.ok(!reach.answered);
            const response = await request(route + '/cards/' + reach.id + '/press', { action: 'picked', value: 'allow' });
            assert.equal(response.status, 202);
            assert.equal(response.body.text, 'picked: allow');
            allowed = true;
          }
          return false;
        }
        return ended().length === (crossProject ? 4 : livePeer ? 3 : 2) && (await chat()).thread.sessions[0].turn_ended;
      });
      assert.equal(evidence().filter(e => e.type === 'tool_confirmed').length, crossProject ? 3 : threadPlan ? 2 : 1, 'confirmed tool count');
      if (documents) {
        if (threadPlan) {
          let record;
          await until(async () => {
            assert.equal(ended().length, 2, 'unexpected recovery turn');
            record = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.body.id + '.json'), 'utf8')).follow_through.at(-1);
            return record.state === 'settled';
          });
          assert.ok(record.proof);
          assert.equal(record.outcome, 'answered');
          const state = await chat();
          assert.ok(!JSON.stringify(state).includes(record.proof));
          assert.ok(!JSON.stringify(state.items).includes('[wc:receipt-policy '));
          assert.ok(!JSON.stringify(state.items).includes('[wc:follow-through]'));
          const inputs = state.items.filter(item => item.type === 'human' && item.text?.includes(args.content));
          assert.equal(inputs.length, 1, 'the public document request must appear exactly once');
          assert.equal(state.items.filter(item => item.type === 'assistant' && item.text?.trim() === 'The idea is saved.').length, 1);
        }
        assert.deepEqual(unexpected, threadPlan ? ['/v1/agent/cards'] : []);
        assert.deepEqual(operations, ['read-document', 'commit-document']);
        assert.equal(evidence().filter(e => e.type === 'tool_reserved').length, threadPlan ? 2 : 1);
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
      if (livePeer) {
        const read = async id => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', id + '.json'), 'utf8'));
        await until(async () => {
          const state = await read(peer.id);
          return state.sessions[0].turn_ended && !state._peer_outbox?.length;
        }, 30000);
        const reply = await read(peer.id);
        const sender = await read(made.body.id);
        if (crossProject) console.log(cli, 'sources', sender.sent.map(item => item.source),
          'received', sender.peer_log?.filter(row => row.direction === 'received').length, 'queued', sender.sessions[0].queue?.length);
        assert.equal(reply.cards.filter(c => c.kind === 'message' && c.text === marker && c.to === lead.name).length, 1, 'Codex reply card');
        for (const [thread, text] of [[sender, marker], [reply, args.text]]) {
          assert.equal(thread.peer_log.filter(entry => entry.direction === 'received' && entry.text === text).length, 1, thread === sender ? 'reply receipt' : 'question receipt');
          assert.equal(thread._peer_outbox, undefined);
        }
        if (crossProject) {
          assert.equal(sender.cards.filter(c => c.kind === 'reach' && c.answered_value === 'allow').length, 1, 'reach decision');
          assert.deepEqual(sender.lead_links, [peer.id]);
        }
        assert.deepEqual(ended().map(e => e.status), Array(crossProject ? 4 : 3).fill('completed'));
      } else await until(() => fs.readFile(checkpoint, 'utf8').catch(() => ''));
      assert.equal((await chat()).thread.cards.filter(c => c.text === args.text).length, 1, 'visible question card');
      for (const url of [route, '/threads/' + peer.id]) await until(async () => {
        const res = await request(url + '/archive', {});
        if (res.status === 409 && res.body.detail?.includes('still settling')) return false;
        assert.equal(res.status, 200, res.body.detail || 'archive refused');
        return !res.body.pending;
      });
      if (!livePeer) assert.equal(await fs.readFile(checkpoint, 'utf8'), 'question\n');
      console.log(cli, livePeer ? 'question and Codex reply delivered once, both threads archived' : 'one confirmed question received by scripted peer, both threads archived');
      return;
    }
    assert.ok(evidence().some(e => e.type === 'handoff_confirmed'), 'Role was not confirmed');
    console.log(cli, 'handoff confirmed', lead.native_runtime.versionString);
    const prompt = 'Reply only with ' + marker + '. No tools.';
    const post = client_id => request(route + '/messages', { text: prompt, client_id, ...(cli === 'pi' && { intent: 'next' }) });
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
    const inputs = (await chat()).items.filter(item => item.type === 'human' && item.text === prompt);
    await until(async () => {
      const res = await request(route + '/archive', {});
      assert.equal(res.status, 200);
      return !res.body.pending;
    });
    assert.equal((await service.nativeOwners.inspect(owner.launch)).process, 'stopped');
    assert.equal(inputs.length, 2, 'expected two visible user messages, got ' + inputs.length);
    assert.equal(new Set(inputs.map(item => item.submit_id).filter(Boolean)).size, 2);
    console.log(cli, 'two identical follow-ups completed and visible, archive confirmed');
  } finally {
    try {
      for (const owner of service.nativeOwners.owners.values()) await until(() => service.nativeOwners.stop(owner.launch), 10000);
    } finally { await ctx.close(); }
  }
}
smoke().catch(error => { console.error(cli, error.message); process.exitCode = 1; });
