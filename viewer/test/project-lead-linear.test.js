'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, idea, job, edit, start, thread, project, appRoute } = require('./helpers/linear-setup');
const settings = require('../app/settings');
const { dispatch } = require('../app/project-lead-actions');

async function lead(ctx) {
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  await thread(ctx, 'project-lead-test', { project_lead: true, sessions: [{ name: 'project-lead-session', role: 'lead', live: true, ready: true, status: 'ready', machine: 'hub', worktree: '/test/project-lead-project-lead-test' }] });
  return (action, extra = {}) => dispatch(ctx.hub, { calling_session: 'project-lead-session', action, ...extra }, 'hub');
}

test('lead saves record activity; refused proposals and user edits preserve it until ready', async t => {
  const ctx = await setup(t);
  await idea(ctx, 'one'); await idea(ctx, 'two'); await idea(ctx, 'three');
  await start(ctx);
  const call = await lead(ctx);
  assert.equal((await job(ctx)).wake.saved_at, null);
  await edit(ctx, draft => { draft.wake.problem = 'stopped'; });
  const saved = await call('linear-setup-save', { rows: [{ item: 'one', action: 'leave', reason: 'Keep it' }] });
  assert.equal(saved.rows[0].saved, true);
  const savedAt = (await job(ctx)).wake.saved_at;
  assert.equal(savedAt, new Date(ctx.hub.now()).toISOString());
  assert.equal((await job(ctx)).wake.problem, null);
  ctx.advance(1000);
  await edit(ctx, draft => { draft.wake.problem = 'stopped'; });
  const refused = await call('linear-setup-save', { rows: [{ item: 'missing', action: 'leave', reason: 'Keep it' }] });
  assert.equal(refused.rows[0].saved, false);
  assert.equal((await job(ctx)).wake.saved_at, savedAt);
  assert.equal((await job(ctx)).wake.problem, 'stopped');
  let current = await job(ctx);
  const userEdit = async item => appRoute(ctx, 'POST', 'linear-setup/row', { ...project, id: current.id, item, row_rev: current.rows.find(row => row.item === item).rev, action: 'leave' });
  assert.equal((await userEdit('two')).status, 200);
  current = await job(ctx);
  assert.equal(current.wake.saved_at, savedAt); assert.equal(current.wake.problem, 'stopped');
  assert.equal((await userEdit('three')).status, 200);
  current = await job(ctx);
  assert.equal(current.state, 'ready'); assert.equal(current.wake.saved_at, savedAt); assert.equal(current.wake.problem, null);
});

test('setup turn permits only proposal saves after a follow update', () => {
  const delivery = require('../app/project-follow-delivery');
  const { checkScope } = require('../app/project-lead-actions');
  const session = { name: 'lead', role: 'lead', live: true, _follow_update_turn: { state: 'ended' } };
  const leadThread = { project_lead: true, sessions: [session] };
  delivery.markPlacingTurn(session, { linear_setup: true });
  const scope = delivery.followTurnScope(leadThread, 'lead');
  assert.equal(scope.linear_setup, true);
  assert.doesNotThrow(() => checkScope(scope, { action: 'linear-setup-save' }));
  assert.throws(() => checkScope(scope, { action: 'board-group' }), /read-only/);
  delivery.markPlacingTurn(session, {});
  assert.throws(() => checkScope(delivery.followTurnScope(leadThread, 'lead'), { action: 'linear-setup-save' }), /read-only/);
});

test('pending Linear creation blocks placement but the setup notice does not', () => {
  const pending = require('../app/project-lead').hasPendingUserDecision;
  assert.equal(pending({ cards: [{ kind: 'linear_create' }] }), true);
  assert.equal(pending({ cards: [{ kind: 'needs', reason: 'linear_setup' }] }), false);
});
