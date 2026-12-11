'use strict';
// A remote single-repo thread whose project has no origin plans and approves from its committed
// plan: a real hub server in front of a real MachineService with real git (panes are stand-ins).
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const { setupRealMachine } = require('./helpers/real-machine.js');
const { api, machinePost, thread } = require('./helpers/app.js');

const slug = 'no-origin';
const doc = (status, extra = '') => `---\nslug: ${slug}\nstatus: ${status}\n---\n\n# Plan\n${extra}`;

async function fixture(t) {
  const context = await setupRealMachine();
  t.after(() => context.close());
  // The same real machine, listed under a second name, is a remote machine to the hub.
  const registry = path.join(context.state, 'machines.json');
  const machines = JSON.parse(await fs.readFile(registry, 'utf8'));
  machines.far = { ...machines.hub, name: 'far' };
  delete machines.hub;
  await fs.writeFile(registry, JSON.stringify(machines));
  const made = await thread(context, { project: context.project, cli: 'claude', machine: 'far' });
  const f = { context, id: made.id, lead: made.sessions[0].name, worktree: made.sessions[0].worktree };
  // The lead's checkout exists; now the project has no origin at all.
  execFileSync('git', ['-C', context.project, 'remote', 'remove', 'origin']);
  const git = (...args) => execFileSync('git', ['-C', f.worktree, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  f.git = git;
  const dir = path.join(f.worktree, 'docs', 'plans', slug);
  f.save = async (status, extra) => {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'IDEA.md'), `---\nslug: ${slug}\nstatus: confirmed\n---\n\nIdea.\n`);
    await fs.writeFile(path.join(dir, 'MAP.md'), '# Map\n');
    await fs.writeFile(path.join(dir, 'PLAN.md'), doc(status, extra));
    git('add', 'docs/plans'); git('commit', '-m', `plan ${status}`);
    return git('rev-parse', 'HEAD');
  };
  f.delegate = async (input, attempt) => {
    const started = await machinePost(context, '/machine/session', { calling_session: f.lead, action: 'start', role: 'sub-lead', purpose: 'planning', input_commit: input, attempt_id: attempt, brief: 'Draft it.', title: 'Draft' });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const name = started.body.session.name;
    const end = Date.now() + 15_000;
    while (context.instance.sessions[name]?.status !== 'ready') {
      assert.ok(Date.now() < end, 'the drafter never reached its pane');
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const stopped = await machinePost(context, '/machine/session', { calling_session: f.lead, action: 'stop', name });
    assert.equal(stopped.status, 200, JSON.stringify(stopped.body));
    return name;
  };
  f.approval = async () => {
    const posted = await machinePost(context, '/machine/cards', { thread_id: f.id, session: f.lead, kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
    assert.equal(posted.status, 202, JSON.stringify(posted.body));
    return posted.body.id;
  };
  f.press = (card) => api(context, `/threads/${f.id}/cards/${card}/press`, { method: 'POST', body: { action: 'start-building' } });
  return f;
}

test('a remote single checkout with no origin plans, and its approval binds to the committed plan', async (t) => {
  const f = await fixture(t);
  assert.equal(execFileSync('git', ['-C', f.context.project, 'remote'], { encoding: 'utf8' }).trim(), '', 'the project has no origin');
  const input = await f.save('planning');
  const name = await f.delegate(input, 'draft');
  assert.equal(f.context.instance.sessions[name].input_commit, input);
  const approved = await f.save('approved');
  const card = await f.approval();
  const stored = JSON.parse(await fs.readFile(path.join(f.context.state, 'threads', `${f.id}.json`), 'utf8'));
  assert.equal(stored.cards.find((item) => item.id === card)._plan_revision, approved);
  const pressed = await f.press(card);
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  assert.equal(pressed.body.queued, true, JSON.stringify(pressed.body));
});

test('a PLAN change after the approval card on a remote no-origin checkout refuses the press', async (t) => {
  const f = await fixture(t);
  await f.delegate(await f.save('planning'), 'draft');
  await f.save('approved');
  const card = await f.approval();
  await f.save('approved', '\nChanged after the card.\n');
  const pressed = await f.press(card);
  assert.equal(pressed.status, 409, JSON.stringify(pressed.body));
  assert.match(JSON.stringify(pressed.body), /changed after this approval/);
});

test('a direct approval starts a guarded build on the real remote machine', async t => {
  const f = await fixture(t);
  await f.save('approved');
  const card = await f.approval();
  const pressed = await f.press(card);
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  assert.equal(pressed.body.queued, true);
  const started = await machinePost(f.context, '/machine/session', { calling_session: f.lead, action: 'start',
    role: 'sub-lead', attempt_id: 'direct-build', brief: 'Build the approved plan.', title: 'Build directly' });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const stored = JSON.parse(await fs.readFile(path.join(f.context.state, 'threads', `${f.id}.json`), 'utf8'));
  const binding = { run_id: stored.local_run_id, approval_id: card, mode: 'comparison' };
  const session = f.context.instance.sessions[started.body.session.name];
  assert.deepEqual(session.comparison_build, binding);
  assert.equal(session.comparison_launch, 'started');
  assert.equal(session.status, 'ready');
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: f.context.state });
  assert.equal(f.context.instance.version, hub.codeVersion);
  const receipt = await hub.client.startReceipt('far', session);
  assert.equal(receipt.status, 200);
  assert.deepEqual(receipt.body.comparison_build, binding);
  assert.equal(receipt.body.session.status, 'ready');
});
