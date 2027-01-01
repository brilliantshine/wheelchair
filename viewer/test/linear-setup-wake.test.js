'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../app/settings');
const { setup, idea, job, start, thread, until, appRoute, project } = require('./helpers/linear-setup');

test('a saved setup queues one hidden message for the live lead', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'wake-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'wake-lead', { project_lead: true, sessions: [{ name: 'wake-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  await start(ctx);
  await until(async () => (await job(ctx)).wake.attempts === 1);
  const lead = await ctx.hub.thread('wake-lead');
  assert.equal(lead.sessions[0].queue.length, 1);
  assert.equal(lead.sessions[0].queue[0].linear_setup, true);
  assert.equal(lead.sessions[0].queue[0].text, '[wc:from app] Linear setup has started for this project. Read "Linear setup" in <root>/protocol/app/project-lead.md and follow it. Only save proposals: do not change the board, its categories or anything in Linear. Do not reply in chat.');
  await ctx.hub.linearSetup.tick();
  assert.equal((await ctx.hub.thread('wake-lead')).sessions[0].queue.length, 1);
});

test('one resend waits for an idle lead, then the stopped timer runs while busy', async t => {
  const ctx = await setup(t); await idea(ctx, 'resend-idea');
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'resend-lead', { project_lead: true, sessions: [{ name: 'resend-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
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
  ctx.advance(300000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 2);
  ctx.advance(300000); await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.problem, 'stopped');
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
  assert.equal((await ctx.hub.thread('compare-lead')).sessions[0].queue.length, 2);
});

test('tick recovers a saved setup whose wake was not initialized', async t => {
  const ctx = await setup(t); await idea(ctx, 'recover-idea');
  await thread(ctx, 'recover-lead', { project_lead: true, sessions: [{ name: 'recover-session', role: 'lead', live: true, ready: false, status: 'ready', queue: [] }] });
  await start(ctx); await ctx.hub.linearSetup.tick();
  const { key } = require('./helpers/linear-setup');
  await ctx.hub.linearSetup.store.change(await key(ctx), draft => { delete draft.wake.cycle; });
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await ctx.hub.linearSetup.tick();
  assert.equal((await job(ctx)).wake.attempts, 1);
  assert.equal((await ctx.hub.thread('recover-lead')).sessions[0].queue.length, 1);
});
