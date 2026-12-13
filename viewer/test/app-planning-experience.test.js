'use strict';

const assert = require('node:assert/strict');
const { execFile, execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const root = path.resolve(__dirname, '../..');
const { setupRealMachine } = require('./helpers/real-machine.js');
const { api, event, machinePost, thread } = require('./helpers/app.js');

const run = promisify(execFile);
const slug = 'planning-experience';
const draftToken = revision => `PRIVATE-PLANNING-DRAFT-${revision}`;
const planningStatus = (decision, spec) => [
  '---', `slug: ${slug}`, 'status: planning', '---', '', '# Reminder delivery', '',
  '## Decision Log', '', decision, '', '## Spec', '', spec, '',
].join('\n');

async function until(read, description) {
  const deadline = performance.now() + 60_000;
  do {
    const value = await read();
    if (value) return value;
    await delay(30);
  } while (performance.now() < deadline);
  assert.fail(description);
}

function ok(response, status) {
  assert.equal(response.status, status, JSON.stringify(response.body));
  return response.body;
}

// Use the real hub and machine with a script in place of the provider. The static
// Claude shim cannot establish input receipt epochs, so this story uses legacy
// admission. The enrolled-path tests exercise the receipt protocol separately.
function scriptPane(context) {
  const service = context.instance;
  service.config.hub_url = context.server.url;
  const handle = service.handle.bind(service);
  service.handle = (request, response) => {
    if (request.url.startsWith('/v1/lead-input/')) {
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'not found' }));
      return;
    }
    return handle(request, response);
  };
  const panes = new Set();
  const start = service.startIn.bind(service);
  service.startIn = async (input, name, ...rest) => {
    if (!input.comparison_build) panes.add(name);
    try {
      const launched = await start(input, name, ...rest);
      panes.add(name);
      return launched;
    } catch (error) { panes.delete(name); throw error; }
  };
  service.liveTmux = () => new Set(panes);
  const tmux = service.tmux.bind(service);
  const buffers = new Map();
  const submitted = [];
  service.tmux = (args, options) => {
    const value = flag => args[args.indexOf(flag) + 1];
    if (args[0] === 'kill-session') panes.delete(value('-t').replace(/^=/, '').replace(/:$/, ''));
    if (args[0] === 'load-buffer') buffers.set(value('-b'), options.input);
    if (args[0] === 'paste-buffer') {
      submitted.push({ name: value('-t').replace(/^=/, '').split(':')[0], text: buffers.get(value('-b')), at: performance.now() });
      buffers.delete(value('-b'));
    }
    return tmux(args, options);
  };
  return { panes, submitted };
}

test('S4 answers during a held draft, adopts the corrected proposal, and resumes after a lead restart', { timeout: 1_800_000 }, async t => {
  const context = await setupRealMachine();
  t.after(() => context.close());
  const { panes, submitted } = scriptPane(context);
  const made = await thread(context, { project: context.project, cli: 'claude' });
  const id = made.id;
  assert.ok(id, JSON.stringify(made));
  let lead = made.sessions[0].name;
  ok(await api(context, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'show' } }), 200);
  const worktree = made.sessions[0].worktree;
  const planDir = path.join(worktree, 'docs', 'plans', slug);
  const planFile = path.join(planDir, 'PLAN.md');
  const source = path.join(worktree, 'paper-reminders.txt');
  const ideaFile = path.join(planDir, 'IDEA.md');
  const brief = path.join(context.root, 'draft-brief.md');
  await fs.mkdir(planDir, { recursive: true });
  await fs.writeFile(brief, 'Draft the reminder delivery plan based on the committed input.\n');
  await fs.writeFile(path.join(planDir, 'MAP.md'), '# Reminder map\n');
  const sourceFact = 'Paper cards are readable without a network or an account. Print the schedule in large type.';
  await fs.writeFile(source, sourceFact + '\n');
  const git = (...args) => execFileSync('git', ['-C', worktree, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  async function save(decision, spec, message) {
    await fs.writeFile(ideaFile, `---\nslug: ${slug}\nstatus: confirmed\n---\n\n${decision}\n`);
    await fs.writeFile(planFile, planningStatus(decision, spec));
    git('add', 'docs/plans', 'paper-reminders.txt');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  }
  const initial = await save('Use an online reminders portal.', 'Draft pending.', 'Agree online reminders');
  const command = async (name, file, args) => {
    const session = context.instance.sessions[name];
    assert.ok(session, `missing machine identity for ${name}`);
    const env = {
      ...process.env,
      WHEELCHAIR_MACHINE_URL: '',
      WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${context.machine.port}`,
      WHEELCHAIR_SESSION_TOKEN: session.token,
    };
    const { stdout } = await run(process.execPath, [path.join(root, 'viewer', 'app', file), ...args], { env, cwd: worktree, timeout: 20_000 });
    return JSON.parse(stdout);
  };
  const session = (...args) => command(lead, 'wc.js', ['session', ...args]);
  const dispatch = async (attempt, input, wait = true) => {
    const result = await session('start', '--role', 'sub-lead', '--tier', 'top', '--purpose', 'planning',
      '--input-commit', input, '--brief-file', brief, '--attempt', attempt, '--title', `Draft ${attempt}`);
    const name = result.session.name;
    if (wait) await until(() => context.instance.sessions[name]?.status === 'ready', `${attempt} never reached its scripted pane`);
    return name;
  };
  const browser = (suffix, options) => api(context, `/threads/${id}${suffix}`, options);
  const send = async text => {
    const at = performance.now();
    ok(await browser('/messages', { method: 'POST', body: { text } }), 202);
    return at;
  };
  const turnSequences = new Map();
  const end = async (name = lead) => {
    const next = (turnSequences.get(name) || 0) + 1;
    turnSequences.set(name, next);
    return ok(await event(context, id, name, 'turn-ended', { turn_end_seq: next }), 202);
  };
  const see = (text, name = lead) => until(async () => {
    const paste = submitted.find(item => item.name === name && item.text?.includes(text));
    if (!paste) return false;
    const saved = JSON.parse(await fs.readFile(path.join(context.state, 'threads', id + '.json'), 'utf8'));
    const target = saved.sessions.find(item => item.name === name);
    return target?.turn_ended === false && !target.queue.some(entry => entry.text.includes(text)) && paste;
  }, `${name} never settled ${text}`);
  async function reply(input, text) {
    const transcript = path.join(context.root, lead + '.jsonl');
    const timestamp = new Date().toISOString();
    await fs.appendFile(transcript, [
      { type: 'user', timestamp, origin: { kind: 'human' }, message: { role: 'user', content: input } },
      { type: 'assistant', timestamp, message: { role: 'assistant', content: [{ type: 'text', text }] } },
    ].map(row => JSON.stringify(row)).join('\n') + '\n');
    context.instance.sessions[lead].source_transcript = transcript;
    await end();
    await until(async () => JSON.stringify(ok(await browser('/chat'), 200)).includes(text), 'scripted answer did not reach chat');
    return performance.now();
  }
  const onlineProposal = 'Publish reminders exclusively in the signed-in online portal.';
  const resultBody = revision => ({
    kind: 'result', task: 'planning', outcome: 'done', summary: 'Reminder delivery proposal',
    report: `${draftToken(revision)}\n${revision === 'online' ? onlineProposal : sourceFact + ' Evidence: paper-reminders.txt:1.'}`,
  });
  async function release(name, revision) {
    const cardFile = path.join(context.root, `draft-${revision}.json`);
    await fs.writeFile(cardFile, JSON.stringify(resultBody(revision)));
    return (await command(name, 'card.js', ['result', cardFile])).id;
  }
  const assertPrivate = async () => {
    for (const query of ['', '?compact=1']) {
      assert.doesNotMatch(JSON.stringify(ok(await browser(`/chat${query}`), 200)), /PRIVATE-PLANNING-DRAFT/);
    }
  };
  const stop = async name => {
    const draftCheckout = context.instance.sessions[name].worktree;
    await session('stop', name);
    await until(async () => !(await session('list')).sessions.find(item => item.name === name)?.live, 'drafter did not stop');
    await assert.rejects(fs.access(draftCheckout), { code: 'ENOENT' });
  };

  let releaseProvisioning;
  const held = new Promise(resolve => { releaseProvisioning = resolve; });
  let enteredProvisioning = false;
  const provision = context.instance.createWorktree.bind(context.instance);
  context.instance.createWorktree = async (input, name) => {
    if (input.attempt_id === 'online') {
      enteredProvisioning = true;
      await held;
    }
    return provision(input, name);
  };
  const old = await dispatch('online', initial, false);
  try {
    await until(async () => {
      if (enteredProvisioning) return true;
      const current = (await session('list')).sessions.find(item => item.name === old);
      assert.notEqual(current.status, 'failed', current.assignment?.failure);
      return false;
    }, 'initial draft did not reach provisioning');
    await end();
    const firstQuestion = 'Would I need an account for reminders?';
    const firstSent = await send(firstQuestion);
    await see(firstQuestion);
    const firstReply = await reply(firstQuestion, 'The portal would need an account. We can choose paper if residents need reminders without a login.');
    assert.ok(!panes.has(old));
    assert.ok(!context.instance.sessions[old]);
    t.diagnostic(`C1: question reached browser reply in ${Math.round(firstReply - firstSent)} ms while provisioning was held before a pane existed`);
  } finally {
    releaseProvisioning();
  }
  await until(() => context.instance.sessions[old]?.status === 'ready', 'initial drafter did not start after releasing provisioning');

  const draftingQuestion = 'What is the benefit of using the reminders portal?';
  const draftingSent = await send(draftingQuestion);
  await see(draftingQuestion);
  const draftingReply = await reply(draftingQuestion, 'A portal would keep the schedule in one online place.');
  assert.ok(panes.has(old));
  assert.equal((await session('list')).sessions.find(item => item.name === old).assignment.result_id, undefined);
  t.diagnostic(`S4: question reached browser reply in ${Math.round(draftingReply - draftingSent)} ms with the drafter running and its result held`);

  const correction = 'Use paper reminders first. Residents must be able to read them without internet.';
  await send(correction);
  await see(correction);
  const corrected = await save(correction, 'Await the paper-first proposal.', 'Record offline requirement');
  await session('planning-supersede', old);
  await reply(correction, 'Paper is now the primary delivery method, so residents can read reminders offline.');
  const late = await machinePost(context, '/machine/cards', { thread_id: id, session: old, ...resultBody('online') });
  assert.equal(late.status, 422, JSON.stringify(late.body));
  assert.match(await fs.readFile(planFile, 'utf8'), /without internet/);
  const correctedPlan = await fs.readFile(planFile, 'utf8');
  assert.ok(!correctedPlan.includes(onlineProposal));
  assert.doesNotMatch(correctedPlan, /PRIVATE-PLANNING-DRAFT/);
  await until(async () => !(await session('list')).sessions.find(item => item.name === old)?.live, 'the superseded attempt did not retire');

  async function adopt(revision, resultId, question, expectedInput, answer) {
    const notice = await until(() => submitted.find(item => item.name === lead && item.text?.includes(resultId)
      && !item.text.startsWith('[wc:context restart]')), 'private adoption notice did not reach the lead');
    const record = await session('planning-result', resultId);
    assert.equal(record.current, true);
    assert.equal(record.input_commit, expectedInput);
    assert.match(record.report, new RegExp(draftToken(revision)));
    assert.match(await fs.readFile(ideaFile, 'utf8'), /without internet/);
    const messageSent = await send(question);
    assert.ok(!submitted.some(entry => entry.text?.includes(question)), 'ordinary Send skipped the adoption turn');
    const evidence = (await fs.readFile(source, 'utf8')).trim();
    assert.ok(record.report.includes(evidence));
    const proposal = revision === 'paper'
      ? 'Deliver paper reminders first. Provide printed cards that can be read offline.'
      : 'Deliver paper reminders first. Print the schedule in large type on each offline card.';
    const adopted = await save(correction, proposal, `Adopt paper design ${revision}`);
    await session('planning-close', resultId, '--as', 'adopted');
    const adoptionEnded = performance.now();
    await end();
    const next = await see(question);
    assert.equal(submitted.filter(item => item.name === lead && item.text?.includes(resultId) && !item.text.startsWith('[wc:context restart]')).length, 1);
    assert.ok(next.at >= adoptionEnded);
    assert.equal(submitted.find(item => item.name === lead && item.at > notice.at), next, 'the first turn after adoption must take the waiting question');
    const replied = await reply(question, answer);
    await assertPrivate();
    t.diagnostic(`${revision}: adoption ${Math.round(adoptionEnded - notice.at)} ms, question-to-visible-reply ${Math.round(replied - messageSent)} ms, one source read`);
    return adopted;
  }

  const current = await dispatch('paper', corrected);
  const currentResult = await release(current, 'paper');
  await stop(current);
  const paper = await adopt('paper', currentResult, 'Can people read them during a network outage?', corrected,
    'Yes. Printed paper cards can be read without internet or an account.');
  const next = await dispatch('paper-restart', paper);
  const beforeRestart = 'Will an account be required for the printed card?';
  await send(beforeRestart);
  await see(beforeRestart);
  const recovered = await release(next, 'paper-restart');
  await stop(next);
  const inherited = 'Please keep the offline guarantee when you revise the draft.';
  await send(inherited);
  assert.ok(!submitted.some(item => item.text?.includes(inherited)));
  await context.instance.stop(lead);
  await until(async () => {
    const state = JSON.parse(await fs.readFile(path.join(context.state, 'threads', id + '.json'), 'utf8'));
    return state.sessions.some(item => item.name === lead && !item.live);
  }, 'hub did not recognize stopped lead');
  const restarted = ok(await browser('/restart', { method: 'POST', body: {} }), 201);
  assert.notEqual(restarted.name, lead);
  lead = restarted.name;
  const restartTurn = await see('[wc:context restart]');
  // The replacement reads the saved result during its restart turn, whose tool steps chat shows.
  // The scripted provider records the real answer as its Bash result.
  const lookup = await session('planning-result', recovered);
  assert.match(lookup.report, new RegExp(draftToken('paper-restart')));
  const savedLookup = path.join(context.root, 'saved-lookup.json');
  await fs.writeFile(savedLookup, JSON.stringify(lookup));
  // A field extraction carries neither the lookup command nor its marker.
  const extracted = execFileSync(process.execPath, ['-e',
    'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).report + "\\n")', savedLookup], { encoding: 'utf8' });
  assert.equal(extracted, lookup.report + '\n');
  const reportLines = lookup.report.split('\n');
  const differing = 'Reminder cards differ from the printed handout only in margin width.';
  const timestamp = new Date().toISOString();
  const call = (callId, command) => ({ type: 'assistant', timestamp, message: { role: 'assistant', content: [{ type: 'tool_use', id: callId, name: 'Bash', input: { command } }] } });
  const answer = (callId, content) => ({ type: 'user', timestamp, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: callId, content }] } });
  const transcript = path.join(context.root, lead + '.jsonl');
  await fs.appendFile(transcript, [
    { type: 'user', timestamp, origin: { kind: 'human' }, message: { role: 'user', content: restartTurn.text } },
    call('status', 'git status --short'), answer('status', 'ORDINARY-TOOL-OUTPUT'),
    call('lookup', `node "${path.join(root, 'viewer', 'app', 'wc.js')}" session planning-result ${recovered}`),
    answer('lookup', JSON.stringify(lookup)),
    call('saved-lookup', 'cat saved-lookup.json'),
    answer('saved-lookup', await fs.readFile(savedLookup, 'utf8')),
    call('extracted', 'jq -r .report saved-lookup.json'),
    answer('extracted', extracted),
    // Standalone lines and excerpts of the saved draft, as a replacement lead might read them.
    call('line', 'sed -n 2p saved-report.txt'), answer('line', reportLines[1] + '\n'),
    call('grep', 'grep -n Evidence saved-report.txt'), answer('grep', `2:${reportLines[1]}\n`),
    call('excerpt', 'cut -c13-72 saved-report.txt'), answer('excerpt', reportLines[1].slice(12, 72) + '\n'),
    call('wrapped', 'grep -n Evidence saved-report.txt | cut -c1-80'), answer('wrapped', `saved-report.txt:2:>> ${reportLines[1].slice(30, 56)} <<\n`),
    call('source', 'diff paper-reminders.txt saved-report.txt'), answer('source', `1d0\n< ${differing}\n`),
  ].map(row => JSON.stringify(row)).join('\n') + '\n');
  context.instance.sessions[lead].source_transcript = transcript;
  await end();
  await until(async () => JSON.stringify(ok(await browser('/chat'), 200)).includes('ORDINARY-TOOL-OUTPUT'), 'the restart turn\'s tool steps did not reach chat');
  await assertPrivate();
  for (const query of ['', '?compact=1']) {
    // Standalone lines and excerpts of the draft stay out of both views; a differing comparison stays.
    const body = ok(await browser(`/chat${query}`), 200);
    const tools = (body.items || body.page.rows.map(row => row.item).filter(Boolean)).filter(item => item.type === 'tool');
    assert.deepEqual(tools.map(item => item.detail.includes('ORDINARY-TOOL-OUTPUT') || item.detail.includes(differing)), [true, true], query);
    assert.ok(!JSON.stringify(body).includes(reportLines[1].slice(12, 72)), query);
    assert.ok(!JSON.stringify(body).includes(reportLines[1].slice(30, 56)), query);
  }
  await see(inherited);
  assert.ok(!submitted.some(item => item.name === lead && item.text?.includes(recovered)
    && !item.text.startsWith('[wc:context restart]')), 'the replacement received adoption before its inherited input settled');
  await reply(inherited, 'The offline guarantee remains in the plan.');
  await adopt('paper-restart', recovered, 'What would change if we switched back to online-first?', paper,
    'We would reopen the delivery decision. An online-first portal would require network access, so it would replace an offline guarantee.');
  const setPlanStatus = async (from, to) => {
    const currentPlan = await fs.readFile(planFile, 'utf8');
    assert.ok(currentPlan.includes(`status: ${from}\n`));
    await fs.writeFile(planFile, currentPlan.replace(`status: ${from}\n`, `status: ${to}\n`));
    git('add', 'docs/plans');
    git('commit', '-m', `Set fixture plan status to ${to}`);
  };
  await setPlanStatus('planning', 'ready-for-review');
  const review = await session('start', '--role', 'reviewer', '--provider', 'claude', '--tier', 'top',
    '--brief-file', brief, '--round', '1', '--attempt', 'review-paper', '--title', 'Review offline reminders');
  const reviewedPlan = await fs.readFile(path.join(review.session.worktree, 'docs', 'plans', slug, 'PLAN.md'), 'utf8');
  assert.match(reviewedPlan, /status: ready-for-review/);
  assert.match(reviewedPlan, /Print the schedule in large type on each offline card/);
  assert.ok(!reviewedPlan.includes(onlineProposal));
  await session('stop', review.session.name);

  const builderStarts = () => Object.values(context.instance.sessions).filter(s => s.role === 'sub-lead' && s.purpose !== 'planning');
  assert.equal(builderStarts().length, 0);
  await setPlanStatus('ready-for-review', 'approved');
  const approval = ok(await machinePost(context, '/machine/cards', {
    thread_id: id, session: lead, kind: 'approval', objections: [], ready: { ok: true, missing: [] },
  }), 202);
  assert.equal(builderStarts().length, 0);
  ok(await browser(`/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } }), 202);
  await see('[card ' + approval.id + '] start building');
  const build = await session('start', '--role', 'sub-lead', '--tier', 'top',
    '--brief-file', brief, '--attempt', 'approved-build', '--title', 'Build offline reminders');
  assert.deepEqual(builderStarts().map(s => s.name), [build.session.name]);
  assert.ok(![old, current, next].includes(build.session.name));
  await assertPrivate();
});
