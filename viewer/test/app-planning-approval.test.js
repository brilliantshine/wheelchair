'use strict';

// S1 on a real isolated hub and MachineService: a builder waiting for capacity must not take its
// first machine start under an approval that predates a substantive correction, even when the
// corrected plan was recorded as approved before the next approval card. Panes and the provider
// are scripted; the plan changes are real commits in the lead's checkout.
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
const slug = 'planning-approval';
const plan = (status, spec) => ['---', `slug: ${slug}`, `status: ${status}`, '---', '', '# Reminder delivery', '', '## Spec', '', spec, ''].join('\n');

// Bounded wait: return the first truthy value, or the last falsy one at the deadline for the caller to assert on.
async function within(read, ms = 15_000) {
  const deadline = performance.now() + ms;
  let value;
  do {
    value = await read();
    if (value) return value;
    await delay(30);
  } while (performance.now() < deadline);
  return value;
}
async function until(read, description, ms) {
  const value = await within(read, ms);
  if (!value) assert.fail(description);
  return value;
}
function ok(response, status) {
  assert.equal(response.status, status, JSON.stringify(response.body));
  return response.body;
}

// The S4 scripted pane: the real machine records sessions, tmux is a set of names.
function scriptPane(context) {
  const service = context.instance;
  service.config.hub_url = context.server.url;
  const handle = service.handle.bind(service);
  // Every POST /v1/sessions body the route hands to the real service, recorded before it is handled.
  const starts = [];
  const begin = service.start.bind(service);
  service.start = (body, ...rest) => { starts.push(body?.name); return begin(body, ...rest); };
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
  service.tmux = (args, options) => {
    if (args[0] === 'kill-session') panes.delete(args[args.indexOf('-t') + 1].replace(/^=/, '').replace(/:$/, ''));
    return tmux(args, options);
  };
  return { panes, starts };
}

test('S1: a builder waiting for capacity does not start under a press that predates a corrected, re-approved plan', { timeout: 120_000 }, async t => {
  const context = await setupRealMachine();
  t.after(() => context.close());
  const { panes, starts } = scriptPane(context);
  const made = await thread(context, { project: context.project, cli: 'claude' });
  const id = made.id;
  assert.ok(id, JSON.stringify(made));
  const lead = made.sessions[0].name;
  const worktree = made.sessions[0].worktree;
  const planDir = path.join(worktree, 'docs', 'plans', slug);
  const brief = path.join(context.root, 'brief.md');
  await fs.mkdir(planDir, { recursive: true });
  await fs.writeFile(brief, 'Draft the plan from the committed input.\n');
  await fs.writeFile(path.join(planDir, 'MAP.md'), '# Map\n');
  const git = (...args) => execFileSync('git', ['-C', worktree, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  async function save(status, spec, message) {
    await fs.writeFile(path.join(planDir, 'IDEA.md'), `---\nslug: ${slug}\nstatus: confirmed\n---\n\nReminders.\n`);
    await fs.writeFile(path.join(planDir, 'PLAN.md'), plan(status, spec));
    git('add', 'docs/plans');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  }
  const command = async (name, file, args) => {
    const session = context.instance.sessions[name];
    assert.ok(session, `missing machine identity for ${name}`);
    const env = { ...process.env, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${context.machine.port}`, WHEELCHAIR_SESSION_TOKEN: session.token };
    const { stdout } = await run(process.execPath, [path.join(root, 'viewer', 'app', file), ...args], { env, cwd: worktree, timeout: 20_000 });
    // A waiting start prints a plain notice line before its JSON.
    return JSON.parse(stdout.trim().split('\n').pop());
  };
  const session = (...args) => command(lead, 'wc.js', ['session', ...args]);
  const browser = (suffix, options) => api(context, `/threads/${id}${suffix}`, options);
  const record = async name => JSON.parse(await fs.readFile(path.join(context.state, 'threads', id + '.json'), 'utf8')).sessions.find(item => item.name === name);
  const builders = () => Object.values(context.instance.sessions).filter(item => item.role === 'sub-lead' && item.purpose !== 'planning');
  const approval = async () => {
    const card = ok(await machinePost(context, '/machine/cards', { thread_id: id, session: lead, kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202);
    return card.id;
  };
  const press = async card => ok(await browser(`/cards/${card}/press`, { method: 'POST', body: { action: 'start-building' } }), 202);
  const reset = new Date(Date.now() + 3_600_000).toISOString();
  const usage = (used, offset) => event(context, id, lead, 'usage', {
    reading: { account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } },
  });

  // Delegated planning: a drafter on the committed input returns its result and is retired.
  const input = await save('planning', 'Draft pending.', 'Agree the plan');
  const drafter = (await session('start', '--role', 'sub-lead', '--tier', 'top', '--purpose', 'planning',
    '--input-commit', input, '--brief-file', brief, '--attempt', 'draft', '--title', 'Draft')).session.name;
  await until(() => context.instance.sessions[drafter]?.status === 'ready', 'the drafter never reached its scripted pane');
  const cardFile = path.join(context.root, 'draft.json');
  await fs.writeFile(cardFile, JSON.stringify({ kind: 'result', task: 'planning', outcome: 'done', summary: 'Proposal', report: 'Print the schedule.' }));
  const resultId = (await command(drafter, 'card.js', ['result', cardFile])).id;
  await session('stop', drafter);
  await until(async () => !(await session('list')).sessions.find(item => item.name === drafter)?.live, 'the drafter did not stop');
  await session('planning-close', resultId, '--as', 'adopted');

  // The committed approved plan, an approval card and its press, while the account has no capacity.
  await save('approved', 'Print the schedule in large type.', 'Approve the plan');
  assert.equal(builders().length, 0);
  const first = await approval();
  await press(first);
  const pressed = JSON.parse(await fs.readFile(path.join(context.state, 'threads', id + '.json'), 'utf8'));
  assert.deepEqual(pressed.cards.find(card => card.id === first)._comparison_build, { run_id: pressed.local_run_id, approval_id: first, mode: 'comparison' });
  await usage(100, -1000);
  const waiting = (await session('start', '--role', 'sub-lead', '--tier', 'top', '--brief-file', brief, '--attempt', 'build-wait', '--title', 'Build')).session.name;
  await until(async () => (await record(waiting)).status === 'waiting', 'the builder never waited for capacity');
  assert.equal(context.instance.sessions[waiting], undefined, 'a waiting builder has no machine session');
  assert.ok(!panes.has(waiting));
  assert.equal(builders().length, 0);

  // A substantive correction returns the plan to review; the corrected plan is committed as
  // approved before the next approval card is posted, as the lead protocol directs.
  await save('ready-for-review', 'Print the schedule in large type and also email it.', 'Correct the plan');
  const corrected = await save('approved', 'Print the schedule in large type and also email it.', 'Approve the corrected plan');
  assert.match(await fs.readFile(path.join(planDir, 'PLAN.md'), 'utf8'), /also email it/);
  assert.match(git('log', '--format=%s', '-3'), /Approve the corrected plan\nCorrect the plan\nApprove the plan/);

  // Capacity returns. The old reservation must finish without ever reaching the machine.
  await usage(0, 1000);
  const settled = await within(async () => context.instance.sessions[waiting] || !(await record(waiting)).live);
  assert.equal(context.instance.sessions[waiting], undefined, 'the stale reservation started a builder on the real machine');
  assert.ok(!panes.has(waiting), 'the stale reservation took a pane');
  assert.equal(builders().length, 0, 'no machine start under the stale press');
  assert.ok(settled, 'the stale reservation never finished');
  const stale = await record(waiting);
  assert.equal(stale.live, false);
  assert.equal(stale.status, 'stopped');
  assert.match(stale.error || '', /plan changed after the approval/i, 'the stale press was not refused for a changed plan');
  assert.ok(!starts.includes(waiting), 'a start request for the stale reservation reached the machine service');
  assert.equal(stale.pending_start, undefined, 'the old slot was not cleared');
  assert.equal(corrected, git('rev-parse', 'HEAD'));

  // A fresh approval card and press start a fresh builder, on the real machine and in a pane.
  await delay(20);
  const second = await approval();
  await press(second);
  const fresh = (await session('start', '--role', 'sub-lead', '--tier', 'top', '--brief-file', brief, '--attempt', 'build-fresh', '--title', 'Build corrected plan')).session.name;
  assert.notEqual(fresh, waiting);
  await until(() => context.instance.sessions[fresh]?.status === 'ready', 'the fresh builder never reached its machine pane');
  assert.ok(panes.has(fresh));
  assert.deepEqual(builders().map(item => item.name), [fresh]);
  assert.equal(context.instance.sessions[waiting], undefined);
  assert.ok(starts.includes(fresh), 'the fresh builder start request reached the machine service');
  assert.ok(!starts.includes(waiting));
});

test('new round does not inherit planning assignments or an old build press', async () => {
  const planning = require('../app/planning.js');
  const thread = require('./helpers/finished-round.js').finishedRound();
  const old = thread.sessions.find(s => s.name === 'sub');
  old.purpose = 'planning'; old.planning = { launch: 'reserved' };
  assert.equal(planning.assignments(thread).length, 0);
  assert.equal(planning.pressAtReservation(thread, { created_at: '2026-01-03T00:00:00Z' }), null);
  assert.equal(await planning.assertBuild({}, thread), null);
  await assert.rejects(planning.bindPress({}, thread, thread.cards.find(c => c.id === 'approval')), /not the current approval/);
});

test('an earlier Done cannot release this round’s accepted build hold', async t => {
  const planning = require('../app/planning.js');
  const remote = require('../app/remote-plan.js');
  const settings = require('../app/settings.js');
  t.mock.method(settings, 'projectAdmission', async () => {});
  t.mock.method(remote, 'isRemote', async () => true);
  t.mock.method(remote, 'call', async () => ({ plan_head: 'b'.repeat(40), status: 'ready-for-review', plan_revision: 'revision' }));
  const thread = require('./helpers/finished-round.js').finishedRound();
  thread.slug = 'second';
  thread.cards.push({ id: 'approval-2', kind: 'approval', answered: true, answered_action: 'start-building', at: '2026-01-02T00:00:01.000Z', answered_at: '2026-01-02T00:00:02.000Z' });
  // The build began under that press, so a plan back in review still holds the slot.
  thread.sessions.push({ name: 'sub-2', role: 'sub-lead', started_by: 'lead', live: false, status: 'stopped', launch_confirmed: true, created_at: '2026-01-02T00:00:03.000Z' });
  await assert.rejects(planning.start({}, thread, thread.sessions[0], {
    role: 'sub-lead', attempt_id: 'new-attempt', input_commit: 'a'.repeat(40),
  }), /an approval is open or the build was accepted/);
});
