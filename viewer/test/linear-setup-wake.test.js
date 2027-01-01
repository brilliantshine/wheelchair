'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../app/settings');
const sessions = require('../app/sessions');
const { setup, idea, job, start, thread, until, appRoute, project } = require('./helpers/linear-setup');

const setupSubmits = (machine, session) => machine.calls.filter(call =>
  call.path.endsWith('/submit')
  && (!session || call.path === `/v1/sessions/${encodeURIComponent(session)}/submit` || call.path === `/v1/lead-input/${encodeURIComponent(session)}/submit`)
  && call.body?.text?.includes('Linear setup has started'));

async function startBusyLead(ctx) {
  await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' });
  const ensured = await appRoute(ctx, 'POST', 'project-leads', { machine: 'hub', path: '/project' });
  assert.equal(ensured.status, 200);
  const id = ensured.body.thread;
  const sent = await appRoute(ctx, 'POST', `threads/${id}/messages`, { text: 'Hold the turn open' });
  assert.equal(sent.status, 202);
  const current = await ctx.hub.thread(id);
  const lead = current.sessions.find(item => item.role === 'lead' && item.live);
  assert.ok(lead);
  assert.equal(lead.turn_ended, false);
  return { id, lead };
}

test('a saved setup queues one hidden message for the live lead', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'wake-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'wake-lead', { project_lead: true, cards: [{ id: 'decision', kind: 'question', text: 'Choose', answered: false }], sessions: [{ name: 'wake-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  const lead = await ctx.hub.thread('wake-lead');
  assert.equal(lead.sessions[0].queue.length, 1);
  assert.equal(lead.sessions[0].queue[0].linear_setup, true);
  assert.equal(require('../app/sessions').isTakeBackableUserEntry(lead.sessions[0].queue[0], lead), false);
  assert.equal(lead.sessions[0].queue[0].text, '[wc:from app] Linear setup has started for this project. Read "Linear setup" in <root>/protocol/app/project-lead.md and follow it. Only save proposals: do not change the board, its categories or anything in Linear. Do not reply in chat.');
  await ctx.hub.linearSetup.tick();
  assert.equal((await ctx.hub.thread('wake-lead')).sessions[0].queue.length, 1);
  const calls = [];
  ctx.hub.call = async (_machine, route, _method, body) => { if (route.endsWith('/submit')) calls.push(body); return {}; };
  await ctx.hub.withThread('wake-lead', async () => {
    const current = await ctx.hub.thread('wake-lead');
    Object.assign(current.sessions[0], { ready: true, turn_ended: true });
    await require('../app/sessions').deliver(ctx.hub, current, current.sessions[0]);
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].text, /Linear setup has started/);
});

test('one resend waits for an idle lead, then the stopped timer runs while busy', async t => {
  const ctx = await setup(t); await idea(ctx, 'resend-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'resend-lead', { project_lead: true, sessions: [{ name: 'resend-session', role: 'lead', live: true, ready: true, turn_ended: false, status: 'ready', queue: [] }] });
  await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  ctx.advance(300000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 1);
  await ctx.hub.withThread('resend-lead', async () => {
    const lead = await ctx.hub.thread('resend-lead');
    Object.assign(lead.sessions[0], { ready: true, turn_ended: true });
    await ctx.hub.save(lead);
  });
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 2);
  assert.equal(Object.keys((await ctx.hub.thread('resend-lead'))._linear_setup_wakes).length, 2);
  ctx.advance(300000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 2);
  assert.equal(Object.keys((await ctx.hub.thread('resend-lead'))._linear_setup_wakes).length, 2);
  ctx.advance(300000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'stopped');
  assert.equal(Object.keys((await ctx.hub.thread('resend-lead'))._linear_setup_wakes).length, 2);
});

test('project leads off is visible and turning them on wakes the setup', async t => {
  const ctx = await setup(t); await idea(ctx, 'off-idea');
  await thread(ctx, 'off-lead', { project_lead: true, sessions: [{ name: 'off-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  await start(ctx); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'project-leads-off');
  assert.equal((await ctx.hub.thread('off-lead')).sessions[0].queue.length, 0);
  assert.equal((await ctx.hub.linearSetup.view({ machine: 'hub', project: '/project' })).job.wake.problem, 'project-leads-off');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, null);
  assert.equal((await job(ctx)).wake.attempts, 1);
});


test('restart route rejects a different job or a completed comparison', async t => {
  const ctx = await setup(t); await idea(ctx, 'restart-check');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'restart-check-lead', { project_lead: true, sessions: [{ name: 'restart-check-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  const saved = await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  await assert.rejects(appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: 'another-job' }), { status: 409 });
  await ctx.hub.linearSetup.saveRow({ ...project, id: saved.id, item: 'restart-check', row_rev: 1, action: 'leave' });
  await assert.rejects(appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id }), { status: 409 });
});

test('a refused live restart shows a reason and a new press makes a new attempt', async t => {
  const ctx = await setup(t); await idea(ctx, 'restart-fails');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'restart-fail-lead', { project_lead: true, sessions: [{ name: 'restart-fail-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  const saved = await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  const first = (await job(ctx)).wake.restart.id;
  await until(async () => (await job(ctx)).wake.problem?.kind === 'restart-failed');
  assert.ok((await job(ctx)).wake.problem.reason);
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  assert.notEqual((await job(ctx)).wake.restart.id, first);
  await until(async () => (await job(ctx)).wake.problem?.kind === 'restart-failed');
});

test('compare new resets the wake clocks and sends a fresh request', async t => {
  const ctx = await setup(t); await idea(ctx, 'compared-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'compare-lead', { project_lead: true, sessions: [{ name: 'compare-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  const saved = await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  const first = (await job(ctx)).wake.sent_at;
  ctx.advance(1000);
  await ctx.hub.linearSetup.saveProposals({ ...project, id: saved.id, rows: [{ item: 'compared-idea', action: 'leave', reason: 'Keep' }] });
  assert.equal((await job(ctx)).state, 'ready');
  await idea(ctx, 'new-idea'); ctx.advance(1000);
  await ctx.hub.linearSetup.compareNew({ ...project, id: saved.id });
  await until(async () => (await job(ctx)).wake.attempts === 1);
  const wake = (await job(ctx)).wake;
  assert.notEqual(wake.sent_at, first); assert.equal(wake.saved_at, null); assert.equal(wake.problem, null);
  assert.equal((await ctx.hub.thread('compare-lead')).sessions[0].queue.length, 1);
});

test('a hub restart recovers a saved setup before wake delivery', async t => {
  const ctx = await setup(t); await idea(ctx, 'recover-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'recover-lead', { project_lead: true, sessions: [{ name: 'recover-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  const wake = require('../app/linear-setup/wake');
  const original = wake.started;
  wake.started = async () => {};
  try { await start(ctx); } finally { wake.started = original; }
  assert.equal((await job(ctx)).wake.attempts, 0);
  const stateDir = ctx.hub.stateDir, now = ctx.hub.now;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir, codeVersion: 'test', now, linearTickInterval: 600000 });
  restarted.linear.baseUrl = ctx.fake.url; restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  await restarted.init(); t.after(() => restarted.close());
  clearInterval(restarted.linearTimer);
  await restarted.linearSetup.tick();
  const key = (await restarted.linearBoard.project(project)).key;
  assert.equal((await restarted.linearSetup.store.get(key)).wake.attempts, 1);
  assert.equal((await restarted.thread('recover-lead')).sessions[0].queue.length, 1);
  await restarted.linearSetup.tick();
  assert.equal((await restarted.thread('recover-lead')).sessions[0].queue.length, 1);
});

test('turning on the board starts one setup and a lead that can save its proposal', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const ctx = await require('./helpers/linear-board').setup(t, { machine });
  clearInterval(ctx.hub.linearTimer); if (ctx.hub.linearPromise) await ctx.hub.linearPromise;
  require('./helpers/linear-service').seedBoardWorkspace(ctx.fake);
  await idea(ctx, 'start-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await require('./helpers/linear-board').boardRoute(ctx, 'PUT', 'settings', { ...project, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } });
  await until(async () => (await job(ctx)).wake.attempts === 1);
  const leads = (await ctx.hub.allThreads()).filter(item => item.project_lead);
  assert.equal((await ctx.hub.linearSetup.store.all()).length, 1);
  assert.equal(leads.length, 1);
  assert.equal(machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions').length, 1);
  assert.equal(Object.keys(leads[0]._linear_setup_wakes || {}).length, 1);
  assert.equal(machine.calls.filter(call => call.path.endsWith('/submit') && call.body?.text?.includes('Linear setup has started')).length + leads[0].sessions[0].queue.filter(entry => entry.linear_setup).length, 1);
  const result = await require('../app/project-lead-actions').dispatch(ctx.hub, { calling_session: leads[0].sessions[0].name, action: 'linear-setup-save', rows: [{ item: 'start-idea', action: 'leave', reason: 'Keep' }] }, 'hub');
  assert.equal(result.rows[0].saved, true);
  assert.equal((await job(ctx)).state, 'ready');
});

test('a board read does not start setup, but turning it on after a workspace switch does', async t => {
  const { boardRoute, signIn } = require('./helpers/linear-setup');
  const ctx = await setup(t); await idea(ctx, 'switched-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'switch-lead', { project_lead: true, sessions: [{ name: 'switch-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  await boardRoute(ctx, 'GET', 'settings');
  assert.equal(await job(ctx), null);
  await ctx.signin('sign-out', { workspace_id: 'workspace', waiting: 0, projects: [await require('./helpers/linear-setup').key(ctx)] });
  ctx.fake.identity({ id: 'person', name: 'Person' }, { id: 'another-workspace', name: 'Workspace', urlKey: 'example' });
  await signIn(ctx);
  const current = await boardRoute(ctx, 'GET', 'settings');
  await boardRoute(ctx, 'PUT', 'settings', { ...project, rev: current.rev, on: true, follow: { kind: 'team', id: 'team-a' } });
  await until(async () => (await job(ctx))?.wake.attempts === 1);
  assert.equal((await ctx.hub.linearSetup.store.all()).length, 1);
});

test('a lead save extends the stopped deadline and a later save clears it in the page route', async t => {
  const ctx = await setup(t); for (const id of ['first-save', 'second-save', 'missing']) await idea(ctx, id);
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'save-lead', { project_lead: true, sessions: [{ name: 'save-session', role: 'lead', live: true, ready: true, status: 'ready', worktree: '/test/project-lead-save-lead', queue: [] }] });
  await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  const save = item => require('../app/project-lead-actions').dispatch(ctx.hub, { calling_session: 'save-session', action: 'linear-setup-save', rows: [{ item, action: 'leave', reason: 'Keep' }] }, 'hub');
  ctx.advance(840000); assert.equal((await save('first-save')).rows[0].saved, true);
  ctx.advance(840000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, null);
  ctx.advance(60000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'stopped');
  assert.equal((await save('second-save')).rows[0].saved, true);
  const page = await appRoute(ctx, 'GET', 'linear-setup?machine=hub&project=%2Fproject');
  assert.equal(page.status, 200); assert.equal(page.body.job.wake.problem, null);
});

test('a live lead is replaced and the replacement receives the setup', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); machine.status.live_restart = 1;
  t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'replace-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const saved = await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  let leadThread = (await ctx.hub.allThreads()).find(item => item.project_lead);
  const old = leadThread.sessions[0].name;
  const firstSent = (await job(ctx)).wake.sent_at; ctx.advance(1000);
  const response = await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id });
  assert.equal(response.status, 200);
  await until(async () => { const current = await job(ctx); return current.wake.problem?.kind === 'restart-failed' || !current.wake.restart && current.wake.attempts === 1; });
  assert.equal((await job(ctx)).wake.problem, null);
  leadThread = await ctx.hub.thread(leadThread.id);
  const replacement = leadThread.sessions.find(item => item.role === 'lead' && item.live && item.name !== old);
  assert.ok(replacement);
  assert.equal((await job(ctx)).wake.attempts, 1);
  assert.notEqual((await job(ctx)).wake.sent_at, firstSent);
  assert.equal((await job(ctx)).wake.saved_at, null);
  const messages = machine.calls.filter(call => call.path.endsWith('/submit') && call.body?.text?.includes('Linear setup has started'));
  assert.equal(messages.length + replacement.queue.filter(entry => entry.linear_setup).length, 2);
  const result = await require('../app/project-lead-actions').dispatch(ctx.hub, { calling_session: replacement.name, action: 'linear-setup-save', rows: [{ item: 'replace-idea', action: 'leave', reason: 'Keep' }] }, 'hub');
  assert.equal(result.rows[0].saved, true);
});

test('setup delivered after a follow update permits saving rows but refuses board changes', async t => {
  const ctx = await setup(t); await idea(ctx, 'follow-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'follow-source', { title: 'Followed', cards: [{ id: 'follow-question', kind: 'question', text: 'Choose', answered: false, created_at: new Date().toISOString() }] });
  await thread(ctx, 'follow-lead', { project_lead: true, sessions: [{ name: 'follow-session', role: 'lead', cli: 'codex', provider: 'gpt', account: 'acct-1', live: true, ready: true, turn_ended: true, status: 'ready', worktree: '/test/project-lead-follow-lead', session_instance: 'inst-1', pane_generation: 7, follow_update_protocol: 1, _lead_input_enrollment: { state: 'committed', id: 'enr-1' }, queue: [] }] });
  const calls = [];
  ctx.hub.call = async (_machine, route, _method, body) => {
    if (route === '/v1/status') return { follow_update_protocol: 1 };
    if (route.endsWith('/submit')) {
      calls.push(body);
      if (body.kind === 'follow_update') return { id: body.id, session_instance: 'inst-1', pane_generation: 7, account: 'acct-1', follow_update: { state: 'consumed', turn_ended: true } };
      return { disposition: 'accepted', id: body.id, turn_id: 'setup-turn', turn_state: 'active', session_instance: 'inst-1', pane_generation: 7, account: 'acct-1' };
    }
    return {};
  };
  await require('../app/project-follow').follow(ctx.hub, 'follow-lead', 'follow-source');
  await require('../app/project-follow-delivery').whenIdle(ctx.hub);
  assert.equal((await ctx.hub.thread('follow-lead')).sessions[0]._follow_update_turn?.state, 'ended');
  await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  assert.ok(calls.some(call => call.text?.includes('Linear setup has started')));
  const call = (action, extra = {}) => require('../app/project-lead-actions').dispatch(ctx.hub, { calling_session: 'follow-session', action, ...extra }, 'hub');
  assert.equal((await call('linear-setup-save', { rows: [{ item: 'follow-idea', action: 'leave', reason: 'Keep' }] })).rows[0].saved, true);
  await assert.rejects(call('board-move', { thread: 'follow-idea', group: 'group' }), /read-only/);
});

test('restart with no live lead starts one and sends the setup', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'restart-empty');
  const saved = await start(ctx); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'project-leads-off');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  await until(async () => { const wake = (await job(ctx)).wake; return wake.problem?.kind === 'restart-failed' || !wake.restart && wake.attempts === 1; });
  assert.equal((await job(ctx)).wake.problem, null);
  assert.equal(machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions').length, 1);
  assert.equal(machine.calls.filter(call => call.path.endsWith('/submit') && call.body?.text?.includes('Linear setup has started')).length, 1);
});

test('a hub restart resumes a pending lead restart without a duplicate wake', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); machine.status.live_restart = 1;
  t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'restart-recovery');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const saved = await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  const leadThread = (await ctx.hub.allThreads()).find(item => item.project_lead);
  machine.stopOk = false;
  await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id });
  await until(async () => (await ctx.hub.thread(leadThread.id))._live_restart?.state === 'pending');
  await until(async () => !ctx.hub.linearSetup.wakeRunning?.size);
  assert.equal((await job(ctx)).wake.problem, 'restarting');
  const page = await appRoute(ctx, 'GET', 'linear-setup?machine=hub&project=%2Fproject');
  assert.equal(page.body.job.wake.problem, 'restarting');
  const attempt = (await job(ctx)).wake.restart.id;
  const stateDir = ctx.hub.stateDir, now = ctx.hub.now;
  await ctx.hub.close(); machine.stopOk = true;
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir, codeVersion: require('./helpers/app-machine').REPO_HEAD, now, linearTickInterval: 600000 });
  restarted.linear.baseUrl = ctx.fake.url; restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  await restarted.init(); t.after(() => restarted.close()); clearInterval(restarted.linearTimer);
  const key = (await restarted.linearBoard.project(project)).key;
  for (let i = 0; i < 5; i++) { await restarted.linearSetup.tick(); if ((await restarted.linearSetup.store.get(key)).wake.attempts === 1 && !(await restarted.linearSetup.store.get(key)).wake.restart) break; }
  const wake = (await restarted.linearSetup.store.get(key)).wake;
  assert.equal(wake.problem, null); assert.equal(wake.cycle, attempt); assert.equal(wake.attempts, 1);
  const after = await restarted.thread(leadThread.id);
  assert.equal(after.sessions.filter(item => item.role === 'lead' && item.live).length, 1);
  assert.equal(Object.keys(after._linear_setup_wakes).length, 1);
  await restarted.linearSetup.tick();
  assert.equal(Object.keys((await restarted.thread(leadThread.id))._linear_setup_wakes).length, 1);
});

test('an early partial save does not prevent the first wake', async t => {
  const ctx = await setup(t); await idea(ctx, 'early-one'); await idea(ctx, 'early-two');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'early-lead', { project_lead: true, sessions: [{ name: 'early-session', role: 'lead', live: true, ready: true, status: 'ready', worktree: '/test/project-lead-early-lead', queue: [] }] });
  const wake = require('../app/linear-setup/wake'), original = wake.started;
  wake.started = async () => {};
  try { await start(ctx); } finally { wake.started = original; }
  const saved = await require('../app/project-lead-actions').dispatch(ctx.hub, { calling_session: 'early-session', action: 'linear-setup-save', rows: [{ item: 'early-one', action: 'leave', reason: 'Keep' }] }, 'hub');
  assert.equal(saved.rows[0].saved, true);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 1);
  assert.equal((await ctx.hub.thread('early-lead')).sessions[0].queue.filter(item => item.linear_setup).length, 1);
});

test('restart with earlier stopped leads starts a new lead', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'old-leads-idea');
  await thread(ctx, 'old-leads', { project_lead: true, sessions: [
    { name: 'old-lead-one', role: 'lead', live: false, status: 'stopped', queue: [] },
    { name: 'old-lead-two', role: 'lead', live: false, status: 'stopped', queue: [] },
  ] });
  const saved = await start(ctx); await ctx.hub.linearSetup.tick();
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id });
  await until(async () => { const value = (await job(ctx)).wake; return value.problem?.kind === 'restart-failed' || !value.restart && value.attempts === 1; });
  assert.equal((await job(ctx)).wake.problem, null);
  assert.equal((await ctx.hub.thread('old-leads')).sessions.filter(item => item.role === 'lead' && item.live).length, 1);
});

test('a hub restart recognizes a wake saved in the lead queue before the job receipt', async t => {
  const ctx = await setup(t); await idea(ctx, 'receipt-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'receipt-lead', { project_lead: true, sessions: [{ name: 'receipt-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  const store = ctx.hub.linearSetup.store, original = store.change.bind(store);
  let interrupted = false;
  store.change = (key, fn) => original(key, async draft => {
    const result = await fn(draft);
    if (!interrupted && draft?.wake.attempts === 1) { interrupted = true; throw new Error('simulated interruption'); }
    return result;
  });
  await start(ctx); await until(async () => interrupted && !ctx.hub.linearSetup.wakeRunning?.size);
  assert.equal((await job(ctx)).wake.attempts, 0);
  assert.equal((await ctx.hub.thread('receipt-lead')).sessions[0].queue.length, 1);
  const stateDir = ctx.hub.stateDir, now = ctx.hub.now;
  await ctx.hub.close();
  const { Hub } = require('../app/hub');
  const restarted = new Hub({ stateDir, codeVersion: 'test', now, linearTickInterval: 600000 });
  restarted.linear.baseUrl = ctx.fake.url; restarted.linear.attempts.client.baseUrl = ctx.fake.url;
  await restarted.init(); t.after(() => restarted.close()); clearInterval(restarted.linearTimer);
  await restarted.linearSetup.tick();
  const key = (await restarted.linearBoard.project(project)).key;
  assert.equal((await restarted.linearSetup.store.get(key)).wake.attempts, 1);
  assert.equal((await restarted.thread('receipt-lead')).sessions[0].queue.length, 1);
});

test('turning project leads off during a restart retains the pending attempt', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); machine.status.live_restart = 1;
  t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'toggle-restart');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const saved = await start(ctx); await until(async () => (await job(ctx)).wake.attempts === 1);
  const leadThread = (await ctx.hub.allThreads()).find(item => item.project_lead);
  machine.stopOk = false;
  await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id });
  await until(async () => (await ctx.hub.thread(leadThread.id))._live_restart?.state === 'pending');
  await until(async () => !ctx.hub.linearSetup.wakeRunning?.size);
  const attempt = (await job(ctx)).wake.restart.id;
  await settings.update(ctx.hub, value => { value.project_leads = 'off'; });
  await ctx.hub.linearSetup.tick(); assert.equal((await job(ctx)).wake.problem, 'project-leads-off');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; }); machine.stopOk = true;
  for (let i = 0; i < 5; i++) { await ctx.hub.linearSetup.tick(); if (!(await job(ctx)).wake.restart) break; }
  const wake = (await job(ctx)).wake;
  assert.equal(wake.problem, null); assert.equal(wake.cycle, attempt); assert.equal(wake.attempts, 1);
});

test('tick reports an unexpected wake failure to its caller', async t => {
  const ctx = await setup(t); await idea(ctx, 'tick-error');
  await start(ctx); await ctx.hub.linearSetup.tick();
  const owner = ctx.hub.linearSetup, original = owner.context.bind(owner);
  owner.context = async () => { throw new Error('simulated internal failure'); };
  try { await assert.rejects(require('../app/linear-setup/wake').tick(owner), /simulated internal failure/); }
  finally { owner.context = original; }
});

test('1: leads turned off for 20 minutes then on through the settings route wakes a new lead', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'off-on-idea');
  await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' });
  await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  const firstLead = (await ctx.hub.allThreads()).find(item => item.project_lead);
  assert.ok(firstLead.sessions.some(item => item.role === 'lead' && item.live));
  const off = await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'off' });
  assert.equal(off.status, 200);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'project-leads-off');
  assert.equal((await ctx.hub.thread(firstLead.id)).sessions.some(item => item.role === 'lead' && item.live), false);
  ctx.advance(20 * 60000);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'project-leads-off');
  const beforeSubmits = machine.calls.filter(call => call.path.endsWith('/submit') && call.body?.text?.includes('Linear setup has started')).length;
  const on = await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' });
  assert.equal(on.status, 200);
  await ctx.hub.linearSetup.tick();
  await until(async () => (await job(ctx)).wake.problem === null && (await job(ctx)).wake.attempts === 1);
  const afterLead = await ctx.hub.thread(firstLead.id);
  const live = afterLead.sessions.find(item => item.role === 'lead' && item.live);
  assert.ok(live);
  const afterSubmits = machine.calls.filter(call => call.path.endsWith('/submit') && call.body?.text?.includes('Linear setup has started')).length;
  assert.equal(afterSubmits + live.queue.filter(entry => entry.linear_setup).length, beforeSubmits + 1);
});

test('2: a refused first start stops after one attempt and the restart button then works', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'refuse-first');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const originalCall = ctx.hub.call.bind(ctx.hub);
  let refuse = true, refusedStarts = 0;
  ctx.hub.call = async (target, route, method, body, timeout) => {
    if (refuse && method === 'POST' && route === '/v1/sessions') {
      refusedStarts++;
      const error = new Error('Machine refused start.'); error.status = 409; throw error;
    }
    return originalCall(target, route, method, body, timeout);
  };
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.problem?.kind === 'restart-failed');
  assert.equal(refusedStarts, 1);
  for (let i = 0; i < 10; i++) await ctx.hub.linearSetup.tick();
  assert.equal(refusedStarts, 1);
  const page = await appRoute(ctx, 'GET', 'linear-setup?machine=hub&project=%2Fproject');
  assert.equal(page.status, 200);
  assert.equal(page.body.job.wake.problem.kind, 'restart-failed');
  assert.equal(page.body.job.wake.problem.reason, 'Machine refused start.');
  refuse = false;
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  await until(async () => { const wake = (await job(ctx)).wake; return wake.problem === null && !wake.restart && wake.attempts === 1; });
  assert.equal(refusedStarts, 1);
  assert.equal(machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions').length, 1);
  assert.equal(setupSubmits(machine).length, 1);
});

test('3: a lead waiting for a slot for 20 minutes is not stopped, then stops 15 minutes after ready', async t => {
  const ctx = await setup(t); await idea(ctx, 'slot-wait');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'slot-lead', { project_lead: true, sessions: [{ name: 'slot-session', role: 'lead', live: true, ready: false, status: 'waiting', queue: [] }] });
  await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  ctx.advance(20 * 60000);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, null);
  assert.equal((await job(ctx)).wake.attempts, 1);
  assert.equal((await ctx.hub.thread('slot-lead')).sessions.length, 1);
  assert.equal((await ctx.hub.thread('slot-lead')).sessions[0].queue.filter(entry => entry.linear_setup).length, 1);
  await ctx.hub.withThread('slot-lead', async () => {
    const lead = await ctx.hub.thread('slot-lead');
    Object.assign(lead.sessions[0], { status: 'ready', ready: true, turn_ended: false });
    await ctx.hub.save(lead);
  });
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, null);
  ctx.advance(14 * 60000);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, null);
  ctx.advance(60000);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'stopped');
});

test('4: rows saved then idle 5 minutes sends one reminder and never a second', async t => {
  const ctx = await setup(t); await idea(ctx, 'rem-one'); await idea(ctx, 'rem-two');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'rem-lead', { project_lead: true, sessions: [{ name: 'rem-session', role: 'lead', live: true, ready: true, turn_ended: false, status: 'ready', worktree: '/test/project-lead-rem-lead', queue: [] }] });
  await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  ctx.advance(60000);
  const save = await require('../app/project-lead-actions').dispatch(ctx.hub, { calling_session: 'rem-session', action: 'linear-setup-save', rows: [{ item: 'rem-one', action: 'leave', reason: 'Keep' }] }, 'hub');
  assert.equal(save.rows[0].saved, true);
  await ctx.hub.withThread('rem-lead', async () => {
    const lead = await ctx.hub.thread('rem-lead');
    Object.assign(lead.sessions[0], { ready: true, turn_ended: true });
    await ctx.hub.save(lead);
  });
  ctx.advance(4 * 60000);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 1);
  assert.equal((await ctx.hub.thread('rem-lead')).sessions[0].queue.filter(entry => entry.linear_setup).length, 1);
  ctx.advance(60000);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 2);
  assert.equal((await ctx.hub.thread('rem-lead')).sessions[0].queue.filter(entry => entry.linear_setup).length, 2);
  ctx.advance(5 * 60000);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 2);
  assert.equal((await ctx.hub.thread('rem-lead')).sessions[0].queue.filter(entry => entry.linear_setup).length, 2);
});

test('5: replacement failing before ready on live, no-live, and post-restart paths shows reason', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); machine.status.live_restart = 1;
  t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'fail-rep-idea'); await idea(ctx, 'fail-rep-two');
  await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' });
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  // Live path: replacement fails through fake machine startFailure.
  machine.startFailure = () => ({ status: 409, body: { error: 'Live replacement refused.' } });
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  await until(async () => (await job(ctx)).wake.problem?.kind === 'restart-failed');
  let cur = await job(ctx);
  assert.equal(cur.wake.restart, undefined);
  assert.match(cur.wake.problem.reason, /Live replacement refused\./);
  // Saving a row clears the problem and does not follow any dead restart.
  await ctx.hub.linearSetup.saveProposals({ ...project, id: saved.id, rows: [{ item: 'fail-rep-idea', action: 'leave', reason: 'Keep' }] });
  const startsBefore = machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions').length;
  for (let i = 0; i < 5; i++) await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.restart, undefined);
  assert.equal(machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions').length, startsBefore);
  // No-live path: leads off (stops lead), leads on, press wake before tick with startFailure.
  await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'off' });
  await ctx.hub.linearSetup.tick();
  await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' });
  machine.startFailure = () => ({ status: 409, body: { error: 'No-live replacement refused.' } });
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  await until(async () => (await job(ctx)).wake.problem?.kind === 'restart-failed');
  cur = await job(ctx);
  assert.equal(cur.wake.restart, undefined);
  assert.match(cur.wake.problem.reason, /No-live replacement refused\./);
  // Post-restart path: healthy lead, pending live restart across hub restart, then machine fails replacement.
  machine.startFailure = null;
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  await until(async () => { const w = (await job(ctx)).wake; return !w.restart && w.problem === null && w.attempts === 1; });
  const leadThread = (await ctx.hub.allThreads()).find(item => item.project_lead);
  machine.stopOk = false;
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  await until(async () => (await ctx.hub.thread(leadThread.id))._live_restart?.state === 'pending');
  await until(async () => !ctx.hub.linearSetup.wakeRunning?.size);
  await require('./helpers/linear-setup').restart(t, ctx);
  machine.stopOk = true;
  machine.startFailure = () => ({ status: 409, body: { error: 'Post-restart replacement refused.' } });
  for (let i = 0; i < 6; i++) {
    await ctx.hub.linearSetup.tick();
    if ((await job(ctx)).wake.problem?.kind === 'restart-failed') break;
  }
  cur = await job(ctx);
  assert.equal(cur.wake.restart, undefined);
  assert.equal(cur.wake.problem?.kind, 'restart-failed');
  assert.match(cur.wake.problem.reason, /Post-restart replacement refused\./);
});

test('6: a row saved while restart is pending still wakes replacement once and second press is 409', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); machine.status.live_restart = 1;
  t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'save-r1'); await idea(ctx, 'save-r2');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  const leadThread = (await ctx.hub.allThreads()).find(item => item.project_lead);
  const oldLead = leadThread.sessions[0].name;
  machine.stopOk = false;
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  await until(async () => (await ctx.hub.thread(leadThread.id))._live_restart?.state === 'pending');
  await until(async () => !ctx.hub.linearSetup.wakeRunning?.size);
  const pendingAttempt = (await job(ctx)).wake.restart.id;
  await assert.rejects(appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id }), { status: 409, message: 'Your project lead is already restarting.' });
  assert.equal((await job(ctx)).wake.restart.id, pendingAttempt);
  // Save a row while restart is pending; edits.js sets wake.problem = null.
  await ctx.hub.linearSetup.saveProposals({ ...project, id: saved.id, rows: [{ item: 'save-r1', action: 'leave', reason: 'Keep' }] });
  assert.equal((await job(ctx)).wake.problem, null);
  assert.equal((await job(ctx)).wake.restart.id, pendingAttempt);
  const submitsBefore = machine.calls.filter(call => call.path.endsWith('/submit') && call.body?.text?.includes('Linear setup has started')).length;
  machine.stopOk = true;
  for (let i = 0; i < 6; i++) {
    await ctx.hub.linearSetup.tick();
    const cur = await job(ctx);
    if (!cur.wake.restart && cur.wake.attempts === 1) break;
  }
  const after = await job(ctx);
  assert.equal(after.wake.restart, undefined);
  assert.equal(after.wake.attempts, 1);
  assert.equal(after.wake.cycle, pendingAttempt);
  const updated = await ctx.hub.thread(leadThread.id);
  const replacement = updated.sessions.find(item => item.role === 'lead' && item.live && item.name !== oldLead);
  assert.ok(replacement);
  const submitsAfter = machine.calls.filter(call => call.path.endsWith('/submit') && call.body?.text?.includes('Linear setup has started')).length;
  assert.equal(submitsAfter + replacement.queue.filter(entry => entry.linear_setup).length, submitsBefore + 1);
});

test('7: restarting a busy lead that never received the message gives the replacement one copy', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); machine.status.live_restart = 1;
  t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'busy-restart');
  const { id, lead: old } = await startBusyLead(ctx);
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  assert.equal(setupSubmits(machine).length, 0);
  assert.equal((await ctx.hub.thread(id)).sessions.find(s => s.name === old.name).queue.filter(e => e.linear_setup).length, 1);
  const restart = require('../app/live-restart');
  const origRestart = restart.startOrReplay;
  let oldQueuedAtRestart = null;
  restart.startOrReplay = async (hub, threadId, opts) => {
    const snap = await hub.thread(threadId);
    oldQueuedAtRestart = snap.sessions.find(s => s.name === old.name).queue.filter(e => e.linear_setup).length;
    return origRestart(hub, threadId, opts);
  };
  t.after(() => { restart.startOrReplay = origRestart; });
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  await until(async () => { const w = (await job(ctx)).wake; return w.problem === null && !w.restart && w.attempts === 1; });
  assert.equal(oldQueuedAtRestart, 1);
  const replacement = (await ctx.hub.thread(id)).sessions.find(s => s.role === 'lead' && s.live && s.name !== old.name);
  assert.ok(replacement);
  const restartCtx = machine.calls.find(call => call.path.endsWith('/submit') && call.body?.restart_context);
  assert.ok(restartCtx && !restartCtx.body.text.includes('Linear setup has started'));
  assert.equal(replacement.queue.filter(entry => entry.linear_setup).length, 1);
  assert.equal(setupSubmits(machine).length, 0);
  await sessions.event(ctx.hub, { thread_id: id, session: replacement.name, type: 'turn-ended' });
  await until(() => setupSubmits(machine).length === 1);
  assert.equal(setupSubmits(machine, replacement.name).length, 1);
  await ctx.hub.linearSetup.tick();
  assert.equal(setupSubmits(machine).length, 1);
  assert.equal((await ctx.hub.thread(id)).sessions.find(s => s.name === replacement.name).queue.filter(entry => entry.linear_setup).length, 0);
});

test('8: thread route and list hide _linear_setup_wakes and compare-new keeps only one cycle of receipts', async t => {
  const ctx = await setup(t); await idea(ctx, 'priv-1');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'priv-lead', { project_lead: true, sessions: [{ name: 'priv-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  for (let round = 1; round <= 3; round++) {
    const newId = `priv-new-${round}`;
    await ctx.hub.linearSetup.saveProposals({ ...project, id: saved.id, rows: (await job(ctx)).rows.filter(r => !r.action).map(r => ({ item: r.item, action: 'leave', reason: 'Keep' })) });
    await idea(ctx, newId);
    ctx.advance(1000);
    await ctx.hub.linearSetup.compareNew({ ...project, id: saved.id });
    await until(async () => (await job(ctx)).wake.attempts === 1);
  }
  const lead = await ctx.hub.thread('priv-lead');
  assert.equal(Object.keys(lead._linear_setup_wakes || {}).length, 1);
  const single = await appRoute(ctx, 'GET', 'threads/priv-lead');
  assert.equal(single.status, 200);
  assert.equal(Object.hasOwn(single.body, '_linear_setup_wakes'), false);
  const list = await appRoute(ctx, 'GET', 'threads');
  assert.equal(list.status, 200);
  const listed = (list.body.threads || list.body).find(item => item.id === 'priv-lead');
  assert.ok(listed);
  assert.equal(Object.hasOwn(listed, '_linear_setup_wakes'), false);
});

test('attempt 2 #1: compare-new 20 minutes after first message is not stopped until 15 minutes after ready', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'cmp-1');
  await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' });
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1 && (await job(ctx)).wake.ready_at);
  assert.equal(setupSubmits(machine).length, 1);
  const leadThread = (await ctx.hub.allThreads()).find(item => item.project_lead);
  await require('../app/project-lead-actions').dispatch(ctx.hub, { calling_session: leadThread.sessions[0].name, action: 'linear-setup-save', rows: [{ item: 'cmp-1', action: 'leave', reason: 'Keep' }] }, 'hub');
  await sessions.event(ctx.hub, { thread_id: leadThread.id, session: leadThread.sessions[0].name, type: 'turn-ended' });
  assert.equal((await job(ctx)).state, 'ready');
  ctx.advance(20 * 60000);
  await idea(ctx, 'cmp-2');
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/compare-new', { ...project, id: saved.id })).status, 200);
  await until(async () => (await job(ctx)).wake.attempts === 1 && (await job(ctx)).wake.ready_at);
  assert.equal((await job(ctx)).wake.problem, null);
  assert.equal(setupSubmits(machine).length, 2);
  ctx.advance(14 * 60000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, null);
  ctx.advance(60000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'stopped');
});

test('attempt 2 #2: leads off then on while message waits in old lead queue delivers one copy', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'offon-q');
  const { id, lead: old } = await startBusyLead(ctx);
  await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  assert.equal(setupSubmits(machine).length, 0);
  assert.equal((await ctx.hub.thread(id)).sessions.find(s => s.name === old.name).queue.filter(e => e.linear_setup).length, 1);
  assert.equal((await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'off' })).status, 200);
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'project-leads-off');
  assert.equal(setupSubmits(machine).length, 0);
  assert.equal((await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' })).status, 200);
  await ctx.hub.linearSetup.tick();
  await until(async () => (await job(ctx)).wake.problem === null && (await job(ctx)).wake.attempts === 1);
  const next = (await ctx.hub.thread(id)).sessions.find(s => s.role === 'lead' && s.live);
  assert.ok(next && next.name !== old.name);
  assert.equal(setupSubmits(machine).length, 1);
  assert.equal(setupSubmits(machine, next.name).length, 1);
  assert.equal(next.queue.filter(e => e.linear_setup).length, 0);
  await sessions.event(ctx.hub, { thread_id: id, session: next.name, type: 'turn-ended' });
  await ctx.hub.linearSetup.tick();
  assert.equal(setupSubmits(machine).length, 1);
});

test('attempt 2 #3: compare-new while earlier message waits in busy lead queue delivers one copy', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'cmpq-1');
  const { id, lead } = await startBusyLead(ctx);
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  assert.equal(setupSubmits(machine).length, 0);
  await require('../app/project-lead-actions').dispatch(ctx.hub, { calling_session: lead.name, action: 'linear-setup-save', rows: [{ item: 'cmpq-1', action: 'leave', reason: 'Keep' }] }, 'hub');
  await idea(ctx, 'cmpq-2');
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/compare-new', { ...project, id: saved.id })).status, 200);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  assert.equal((await ctx.hub.thread(id)).sessions.find(s => s.name === lead.name).queue.filter(e => e.linear_setup).length, 1);
  assert.equal(setupSubmits(machine).length, 0);
  await sessions.event(ctx.hub, { thread_id: id, session: lead.name, type: 'turn-ended' });
  await until(() => setupSubmits(machine).length === 1);
  await ctx.hub.linearSetup.tick();
  assert.equal(setupSubmits(machine).length, 1);
});

test('attempt 2 #6: first lead waiting then failing or dying while starting shows reason and button works', async t => {
  // Part A: waiting for a slot, then failing to start.
  const machineA = await require('./helpers/app-machine').startMachine(); t.after(() => machineA.stop());
  const ctxA = await setup(t, { machine: machineA }); await idea(ctxA, 'wait-die');
  machineA.status.claude.logged_in = false; machineA.status.codex.logged_in = false;
  await appRoute(ctxA, 'PUT', 'settings/preferences', { project_leads: 'on' });
  const savedA = await start(ctxA);
  await until(async () => (await job(ctxA)).wake.attempts === 1);
  const threadA = (await ctxA.hub.allThreads()).find(item => item.project_lead);
  assert.equal(threadA.sessions[0].status, 'waiting');
  assert.equal((await job(ctxA)).wake.ready_at, undefined);
  assert.equal((await job(ctxA)).wake.problem, null);
  machineA.status.claude.logged_in = true; machineA.status.codex.logged_in = true;
  require('../app/usage.js').clearCache(ctxA.hub);
  machineA.startFailure = () => ({ status: 409, body: { error: 'Slot failed.' } });
  await sessions.retryWaiting(ctxA.hub);
  await ctxA.hub.linearSetup.tick();
  let page = await appRoute(ctxA, 'GET', 'linear-setup?machine=hub&project=%2Fproject');
  assert.equal(page.body.job.wake.problem?.kind, 'restart-failed');
  assert.match(page.body.job.wake.problem.reason, /Slot failed\./);
  const countA = (await ctxA.hub.thread(threadA.id)).sessions.length;
  for (let i = 0; i < 10; i++) await ctxA.hub.linearSetup.tick();
  assert.equal((await ctxA.hub.thread(threadA.id)).sessions.length, countA);
  machineA.startFailure = null;
  assert.equal((await appRoute(ctxA, 'POST', 'linear-setup/wake', { ...project, id: savedA.id })).status, 200);
  await until(async () => { const w = (await job(ctxA)).wake; return w.problem === null && !w.restart && w.attempts === 1; });
  assert.equal(setupSubmits(machineA).length, 1);

  // Part B: dies while starting.
  const machineB = await require('./helpers/app-machine').startMachine(); t.after(() => machineB.stop());
  const ctxB = await setup(t, { machine: machineB }); await idea(ctxB, 'start-die');
  const origCall = ctxB.hub.call.bind(ctxB.hub);
  let forceStarting = true;
  ctxB.hub.call = async (target, route, method, body, timeout) => {
    const res = await origCall(target, route, method, body, timeout);
    if (forceStarting && method === 'POST' && route === '/v1/sessions') { forceStarting = false; return { ...res, status: 'starting' }; }
    return res;
  };
  await appRoute(ctxB, 'PUT', 'settings/preferences', { project_leads: 'on' });
  const savedB = await start(ctxB);
  await until(async () => (await job(ctxB)).wake.attempts === 1);
  const threadB = (await ctxB.hub.allThreads()).find(item => item.project_lead);
  assert.equal(threadB.sessions[0].status, 'starting');
  assert.equal((await job(ctxB)).wake.ready_at, undefined);
  assert.equal((await job(ctxB)).wake.problem, null);
  const dying = machineB.sessions.get(threadB.sessions[0].name);
  dying.status = 'stopped'; dying.running = false;
  await sessions.pollDead(ctxB.hub);
  await ctxB.hub.linearSetup.tick();
  page = await appRoute(ctxB, 'GET', 'linear-setup?machine=hub&project=%2Fproject');
  assert.equal(page.body.job.wake.problem?.kind, 'restart-failed');
  assert.ok(page.body.job.wake.problem.reason);
  const countB = (await ctxB.hub.thread(threadB.id)).sessions.length;
  for (let i = 0; i < 10; i++) await ctxB.hub.linearSetup.tick();
  assert.equal((await ctxB.hub.thread(threadB.id)).sessions.length, countB);
  assert.equal((await appRoute(ctxB, 'POST', 'linear-setup/wake', { ...project, id: savedB.id })).status, 200);
  await until(async () => { const w = (await job(ctxB)).wake; return w.problem === null && !w.restart && w.attempts === 1; });
  assert.equal(setupSubmits(machineB).length, 1);
});

test('refused restart leaves waiting setup message in live lead queue and delivers it once', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'refused-keep');
  const { id, lead } = await startBusyLead(ctx);
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  assert.equal((await ctx.hub.thread(id)).sessions.find(s => s.name === lead.name).queue.filter(e => e.linear_setup).length, 1);
  const origStartOrReplay = require('../app/live-restart').startOrReplay;
  require('../app/live-restart').startOrReplay = async () => ({ state: 'failed', error: 'Refused.' });
  try {
    assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
    await until(async () => (await job(ctx)).wake.problem?.kind === 'restart-failed');
  } finally {
    require('../app/live-restart').startOrReplay = origStartOrReplay;
  }
  const queued = (await ctx.hub.thread(id)).sessions.find(s => s.name === lead.name).queue.filter(e => e.linear_setup);
  assert.equal(queued.length, 1);
  await sessions.event(ctx.hub, { thread_id: id, session: lead.name, type: 'turn-ended' });
  await until(() => setupSubmits(machine).length === 1);
  await ctx.hub.linearSetup.tick();
  assert.equal(setupSubmits(machine).length, 1);
});

test('restarting the lead from the page closes the stopped-before-finishing card', async t => {
  const machine = await require('./helpers/app-machine').startMachine(); t.after(() => machine.stop());
  const ctx = await setup(t, { machine }); await idea(ctx, 'close-notice');
  const { id } = await startBusyLead(ctx);
  const saved = await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  ctx.advance(15 * 60 * 1000);
  await ctx.hub.linearSetup.tick();
  const cards = async () => (await ctx.hub.thread(id)).cards.filter(card => card.reason === 'linear_setup');
  let notices = await cards();
  assert.equal(notices.length, 1);
  assert.equal(notices[0].title, 'Your project lead stopped before finishing');
  assert.equal(notices[0].answered, false);
  assert.equal((await appRoute(ctx, 'POST', 'linear-setup/wake', { ...project, id: saved.id })).status, 200);
  notices = await cards();
  assert.equal(notices[0].answered, true);
});
