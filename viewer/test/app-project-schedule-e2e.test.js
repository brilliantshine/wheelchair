'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createHarness, waitFor, rolloutPath, appendRollout, taskStartedRow, userMessageRow, taskCompleteRow, IDLE_PANE } = require('./helpers/hub-machine');

async function startProjectLead(h) {
  assert.equal((await h.api('/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } })).status, 200);
  assert.equal((await h.api('/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } })).status, 200);
  const ordinary = await h.api('/threads', { method: 'POST', body: { project: h.worktree, cli: 'codex' } });
  assert.equal(ordinary.status, 201, JSON.stringify(ordinary.body));
  const created = await h.api('/project-leads', { method: 'POST', body: { machine: 'hub', path: h.worktree } });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const threadId = created.body.thread;
  const sent = await h.api(`/threads/${threadId}/messages`, { method: 'POST', body: { text: 'Hello project lead' } });
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  const lead = await waitFor(async () => (await h.api(`/threads/${threadId}/chat`)).body.thread.sessions[0], { label: 'project lead starts' });
  const leadName = lead.name;
  const mSession = h.machine.sessions[leadName];
  assert.ok(mSession);
  mSession.account_dir = h.accountDir;
  const codexThreadId = `codex-${crypto.randomUUID().slice(0, 8)}`;
  const rollout = rolloutPath(h.accountDir, codexThreadId);
  appendRollout(rollout, [
    { timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: codexThreadId } },
    taskStartedRow('turn-role-0'), userMessageRow('turn-role-0', '[wc:role] Role: project-lead'), taskCompleteRow('turn-role-0'),
  ]);
  h.panes.set(leadName, IDLE_PANE);
  await h.machine.pollReadiness();
  await waitFor(async () => (await h.api(`/threads/${threadId}/chat`)).body.thread.sessions[0]?.ready, { label: 'project lead ready' });
  await h.machine.hook(leadName, { type: 'turn-ended', 'thread-id': codexThreadId, 'input-messages': ['[wc:role] Role: project-lead'], 'last-assistant-message': 'Ready.' });
  await waitFor(async () => h.machine.sessions[leadName]?.codex_thread_id === codexThreadId && (await h.api(`/threads/${threadId}/chat`)).body.thread.sessions[0]?.turn_ended, { label: 'project lead bound' });
  return { threadId, leadName, codexThreadId, rollout, ordinary: ordinary.body.id };
}

test('smoke: project lead starts, is ready and binds with schedule protocol', { timeout: 30000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false });
  try {
    const lead = await startProjectLead(h);
    assert.equal(h.machine.sessions[lead.leadName].source_transcript, lead.rollout);
    assert.equal(h.machine.sessions[lead.leadName].follow_update_protocol, 2);
  } finally { await h.close(); }
});
