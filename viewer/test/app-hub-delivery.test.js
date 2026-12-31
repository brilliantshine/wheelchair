'use strict';

const { makeTemp } = require('../../test-support/run-dir');

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const { validate } = require('../app/card.js');
const { Hub } = require('../app/hub.js');
const { GREEK } = require('../app/names.js');
const { api, card, close, event, machinePost, setup, sharedSetup, thread, waitForHubEffect } = require('./helpers/app.js');
const { startMachine, withoutAppTrailer } = require('./helpers/app-machine.js');
const { ROOT, startServer } = require('./helpers/server.js');

function waitForSubmitted(context, name, count = 1) {
  return waitForHubEffect(() => context.machine.sessions.get(name)?.submits?.length >= count, `${count} machine submits for ${name}`);
}

const shared = sharedSetup();
async function withContext(work, options) {
  if (options && Object.keys(options).length > 0) {
    const context = await setup(options);
    try { await work(context); } finally { await close(context); }
    return;
  }
  const context = await shared.setup();
  await work(context);
}

async function createThread(context, input = {}) {
  const balancing = await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: [input.cli === 'claude' ? 'claude' : 'gpt'] } });
  assert.equal(balancing.status, 200, `PUT /settings/balancing failed (${balancing.status}): ${JSON.stringify(balancing.body)}`);
  const result = await api(context, '/threads', {
    method: 'POST',
    body: { project: '/tmp/project', cli: 'codex', ...input },
  });
  assert.equal(result.status, 201, `POST /threads failed (${result.status}): ${JSON.stringify(result.body)}`);
  assert.ok(result.body?.id && Array.isArray(result.body.sessions) && result.body.sessions.length > 0,
    `POST /threads returned incomplete thread (${result.status}): id=${result.body?.id}, sessions=${Array.isArray(result.body?.sessions) ? result.body.sessions.length : typeof result.body?.sessions}`);
  return result.body;
}

async function startSublead(context, made, lead, attempt = 'build-1') {
  const result = await machinePost(context, '/machine/session', {
    calling_session: lead.name,
    action: 'start',
    role: 'sub-lead',
    cli: 'codex',
    attempt_id: attempt,
  });
  assert.equal(result.status, 200);
  return result.body.session;
}

async function startVerifier(context, made) {
  const result = await machinePost(context, '/machine/session', {
    calling_session: made.sessions[0].name, action: 'start', role: 'verifier', provider: 'gpt', attempt_id: 'v-1',
  });
  return result.body.session;
}

function pinned(context, provider, tier) {
  return execFileSync(path.join(__dirname, '..', '..', 'codex', 'model.sh'), [provider, tier], {
    encoding: 'utf8', env: { ...process.env, WHEELCHAIR_MODELS: context.models, WHEELCHAIR_MODELS_CACHE: context.modelsCache },
  }).trim();
}

test('serializes concurrent cards and de-duplicates a delivered card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const post = (text, delivery_id) => machinePost(context, '/machine/cards', {
      thread_id: made.id, session: lead.name, kind: 'idea', bullets: [{ id: delivery_id, text }], delivery_id,
    });
    const [one, two] = await Promise.all([post('One.', 'd-one'), post('Two.', 'd-two')]);
    assert.equal(one.status, 202); assert.equal(two.status, 202);
    const duplicate = await post('One again.', 'd-one');
    assert.equal(duplicate.status, 200); assert.equal(duplicate.body.duplicate, true);
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.cards.length, 2);
    assert.deepEqual(stored.delivered_ids.sort(), ['d-one', 'd-two']);
  });
});

test('a failed event submit records its delivery id and leaves its queue for a later retry', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Deliver on retry.' } });
    context.machine.submitOk = false;
    const first = await event(context, made.id, lead.name, 'turn-ended', { delivery_id: 'event-retry' });
    assert.equal(first.status, 202);
    const reader = new Hub({ stateDir: context.state });
    let stored = await waitForHubEffect(async () => {
      const current = await reader.thread(made.id);
      return current.sessions.find((session) => session.name === lead.name).delivery_error && current;
    }, 'the failed event submit');
    assert.equal(stored.delivered_ids?.includes('event-retry'), true);
    assert.equal(stored.sessions.find((session) => session.name === lead.name).queue.length, 1);
    context.machine.submitOk = true;
    const retry = await event(context, made.id, lead.name, 'turn-ended');
    assert.equal(retry.status, 202);
    stored = await waitForHubEffect(async () => {
      const current = await reader.thread(made.id);
      return current.sessions.find((session) => session.name === lead.name).queue.length === 0 && current;
    }, 'durable event submit settlement');
    assert.deepEqual(context.machine.sessions.get(lead.name).submits, ['Deliver on retry.']);
    assert.deepEqual(stored.delivered_ids.filter((id) => id === 'event-retry'), ['event-retry']);
    assert.equal(stored.sessions.find((session) => session.name === lead.name).queue.length, 0);
  });
});

test('submit IDs survive a failed delivery and differ for the next message', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'codex' });
    const lead = made.sessions[0];
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Retry me.' } });
    const hub = new Hub({ stateDir: context.state });
    let stored = await hub.thread(made.id);
    stored.sessions[0].turn_ended = true;
    stored.sessions[0]._lead_input_enrollment = { state: 'unsupported' };
    await hub.save(stored);
    const calls = [];
    const call = hub.call.bind(hub);
    const name = encodeURIComponent(lead.name);
    const managedPath = `/v1/managed-turns/${name}/submit`;
    const legacyPath = `/v1/sessions/${name}/submit`;
    let failLegacy = true;
    hub.call = async (...args) => {
      if (args[2] === 'POST') calls.push(args);
      if (args[1] === managedPath) throw Object.assign(new Error('not found'), { status: 404 });
      if (args[1] === legacyPath && failLegacy) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      return call(...args);
    };
    assert.equal(await hub.deliver(stored, lead.name), false);
    stored = await hub.thread(made.id);
    assert.equal(stored.sessions[0].queue[0].submit_id, calls[0][3].submit_id);
    assert.equal(stored.sessions[0].queue[0]._lead_input?.state, 'no_effect');
    failLegacy = false;
    assert.equal(await hub.deliver(stored, lead.name), true);
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended' });
    stored = await hub.thread(made.id);
    stored.sessions[0].queue.push({ text: 'Another message.', source: 'user' });
    await hub.save(stored);
    assert.equal(await hub.deliver(stored, lead.name), true);
    assert.deepEqual(calls.map(([, url]) => url), [
      managedPath, legacyPath,
      managedPath, legacyPath,
      managedPath, legacyPath,
    ]);
    for (const [, , method, body, timeout] of calls) {
      assert.equal(method, 'POST');
      assert.ok(typeof body.submit_id === 'string' && body.submit_id.length > 0);
      assert.equal(timeout, 10_000);
    }
    const ids = calls.map(([, , , body]) => body.submit_id);
    assert.deepEqual(ids.slice(0, 4), Array(4).fill(ids[0]));
    assert.equal(ids[4], ids[5]);
    assert.notEqual(ids[0], ids[4]);
    assert.deepEqual(context.machine.sessions.get(lead.name).submits, ['Retry me.', 'Another message.']);
  });
});

test('a failed result-card submit is accepted, queued, and never rejected', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    await event(context, made.id, lead.name, 'turn-ended');
    const payload = {
      thread_id: made.id,
      session: sublead.name,
      kind: 'result',
      task: 'build',
      outcome: 'done',
      summary: 'Send this once.',
      delivery_id: 'card-retry',
    };
    context.machine.submitOk = false;
    const first = await machinePost(context, '/machine/cards', payload);
    assert.equal(first.status, 202);
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.deepEqual(stored.delivered_ids.filter((id) => id === 'card-retry'), ['card-retry']);
    assert.equal(stored.cards.filter((item) => item.kind === 'result' && item.summary === 'Send this once.').length, 1);
    const queued = stored.sessions.find((session) => session.name === lead.name);
    assert.equal(queued.queue[0].text, `[wc:from ${sublead.name}] result: Send this once.`);
    assert.match(queued.delivery_error.text, /temporarily unavailable/);
    assert.match(queued.delivery_error.at, /^\d{4}-\d{2}-\d{2}T/);
    await assert.rejects(fs.access(path.join(context.state, 'spool', 'rejected', 'cards')));
  });
});

test('a browser message stays queued and reports delivery failure without failing its route', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    context.machine.submitOk = false;
    const failed = await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Keep me.' } });
    assert.equal(failed.status, 202);
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.sessions[0].queue[0].text, 'Keep me.');
    assert.equal(stored.sessions[0].turn_ended, true);
    assert.match(stored.sessions[0].delivery_error.text, /temporarily unavailable/);
  });
});

test('a verifier report survives a failed submit and the queue timer retries it', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    const verifier = await startVerifier(context, made);
    context.machine.submitOk = false;
    const report = await event(context, made.id, verifier.name, 'turn-ended', {
      delivery_id: 'verifier-report',
      'last-assistant-message': 'COMMIT: abc1234\nVERDICT: PASS',
    });
    assert.equal(report.status, 202);
    const reader = new Hub({ stateDir: context.state });
    let stored = await waitForHubEffect(async () => {
      const current = await reader.thread(made.id);
      return current.sessions.find(session => session.name === lead.name).delivery_error && current;
    }, 'the failed report submit');
    assert.equal(stored.sessions.find((session) => session.name === verifier.name).finished, true);
    assert.equal(stored.sessions.find((session) => session.name === lead.name).queue.length, 1);
    assert.match(stored.sessions.find((session) => session.name === lead.name).delivery_error.text, /temporarily unavailable/);
    context.machine.submitOk = true;
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      stored = await (new Hub({ stateDir: context.state })).thread(made.id);
      const savedLead = stored.sessions.find((session) => session.name === lead.name);
      if ((context.machine.sessions.get(lead.name).submits || []).length && savedLead.queue.length === 0 && !savedLead.delivery_error) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(context.machine.sessions.get(lead.name).submits, [
      `[wc:from ${verifier.name}] result: COMMIT: abc1234\nVERDICT: PASS`,
    ]);
    stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.sessions.find((session) => session.name === lead.name).queue.length, 0);
    assert.equal(stored.sessions.find((session) => session.name === lead.name).delivery_error, undefined);
  }, { env: { WHEELCHAIR_QUEUE_RETRY_MS: '10' } });
});

test('talking about an approval keeps it open for Needs you and Start building', async () => {
  await withContext(async (context) => {
    context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const made = await thread(context);
    const approval = await card(context, made.id, made.sessions[0].name, {
      kind: 'approval', objections: [], ready: { ok: true, missing: [] },
    });
    await card(context, made.id, made.sessions[0].name, { kind: 'idea', bullets: [{ id: 'b1', text: 'dark mode' }] });
    const talked = await api(context, `/threads/${made.id}/cards/${approval.body.id}/press`, {
      method: 'POST', body: { action: 'talk', value: 'One more concern.' },
    });
    assert.equal(talked.status, 202);
    let stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.cards.find((card) => card.id === approval.body.id).answered, false);
    const features = await api(context, '/features');
    assert.equal(features.body.needs.some((need) => need.card_id === approval.body.id), true);
    const started = await api(context, `/threads/${made.id}/cards/${approval.body.id}/press`, {
      method: 'POST', body: { action: 'start-building' },
    });
    assert.equal(started.status, 202);
    stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.cards.find((card) => card.id === approval.body.id).answered, true);
    assert.equal(stored.pinned.idea, undefined, 'the idea list leaves the pin once building starts');
  });
});

test('successful submits record their destination, source, text, and time', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Remember this.' } });
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.deepEqual({
      to: stored.sent[0].to,
      text: stored.sent[0].text,
      source: stored.sent[0].source,
    }, { to: lead.name, text: 'Remember this.', source: 'user' });
    assert.match(stored.sent[0].at, /^\d{4}-\d{2}-\d{2}T/);
  });
});

test('sent history keeps 500 entries and appends older entries beside the thread file', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const before = JSON.parse(await fs.readFile(file, 'utf8'));
    before.sent = Array.from({ length: 500 }, (_, index) => ({
      to: made.sessions[0].name, text: `old-${index}`, source: 'user', at: `2026-01-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`,
    }));
    await fs.writeFile(file, `${JSON.stringify(before)}\n`);
    await event(context, made.id, made.sessions[0].name, 'turn-ended');
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'newest' } });
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.sent.length, 500);
    assert.equal(stored.sent[0].text, 'old-1');
    assert.equal(stored.sent.at(-1).text, 'newest');
    const archived = (await fs.readFile(path.join(context.state, 'threads', `${made.id}.sent.jsonl`), 'utf8'))
      .trim().split('\n').map((line) => JSON.parse(line));
    assert.deepEqual(archived, [before.sent[0]]);
  });
});

test('restart context includes the latest twenty the user and card messages', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const oldLead = made.sessions[0];
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const before = JSON.parse(await fs.readFile(file, 'utf8'));
    before.sent = Array.from({ length: 28 }, (_, index) => ({
      to: oldLead.name,
      text: `message-${index}`,
      source: index % 4 === 0 ? 'app' : (index % 2 ? 'user' : 'card'),
      at: `2026-01-01T00:00:${String(index).padStart(2, '0')}.000Z`,
    }));
    await fs.writeFile(file, `${JSON.stringify(before)}\n`);
    context.machine.sessions.get(oldLead.name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
      const after = await hub.thread(made.id);
      const replacement = after.sessions.find((session) => session.name === restarted.body.name);
      const contextMessage = replacement.queue.find((message) => message.source === 'context');
      const state = JSON.parse(contextMessage.text.replace(/^\[wc:context restart] Thread state:\n/, ''));
      const expected = before.sent.filter((message) => ['user', 'card'].includes(message.source)).slice(-20).map((message) => ({ ...message, source: message.source === 'user' ? 'user' : message.source }));
      assert.deepEqual(state.recent_messages, expected);
    } finally { await hub.close(); }
  });
});

test('runs Codex preflight before a lead start and records its failure as a need', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    context.machine.preflightOk = false;
    const result = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex', message: 'first preflight message' } });
    assert.equal(result.status, 201);
    const [stored] = await (new Hub({ stateDir: context.state })).allThreads();
    assert.equal(stored.cards.at(-1).title, 'Codex preflight failed');
    assert.equal(stored.cards.at(-1).body, 'Codex preflight failed: Codex is signed out. Sign in under Settings → AI providers → Accounts.');
    assert.equal(stored.cards.at(-1).waiting_session, undefined);
    assert.equal(stored.cards.at(-1).blocker_type, undefined);
    assert.equal(stored.lead_name, undefined);
    assert.equal(stored.sessions.length, 1);
    assert.equal(stored.sessions[0].status, 'failed');
    assert.equal(stored.sessions[0].error, 'Codex preflight failed: Codex is signed out. Sign in under Settings → AI providers → Accounts.');
    assert.deepEqual(stored.sessions[0].queue.map(item => item.text), ['first preflight message']);
    assert.equal(stored.user_at, stored.sessions[0].queue[0].at);
    assert.equal(context.machine.calls.filter(call => call.path === '/v1/sessions' && call.method === 'POST').length, 0);
    assert.ok(context.machine.calls.some((call) => call.path === '/v1/preflight'));
  });
});

test('terminal Enter marks its session busy before the next hook event', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    await api(context, `/sessions/${made.sessions[0].name}/keys`, { method: 'POST', body: { keys: 'Enter' } });
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.sessions[0].turn_ended, false);
  });
});

test('unreachable sessions are public and marked unreachable', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.sessionsAvailable = false;
    const result = await api(context, '/sessions');
    const session = result.body[0].sessions.find((item) => item.name === made.sessions[0].name);
    assert.equal(result.body[0].reachable, false);
    assert.equal(session.state, 'unreachable');
    assert.equal(Object.hasOwn(session, 'token'), false);
  });
});

test('a kept rebase makes a need and leaves the thread open', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    await require('../app/settings.js').update(new Hub({ stateDir: context.state }), s => { s.assistant = 'on'; });
    context.machine.archiveKept = [{ worktree: '/tmp/wc-rebase', reason: 'rebase in progress' }];
    const result = await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal(result.status, 200);
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.archived, false);
    const need = stored.cards.find((card) => card.title === 'Rebase needs attention');
    assert.match(need.body, /finish or abort the rebase in \/tmp\/wc-rebase/);
    assert.deepEqual(stored._assistant_notices.map(n => n.text), ['Rebase needs attention']);
  });
});

test('a second archive records the thread after a retained rebase worktree is removed', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.archiveKept = [{ worktree: '/tmp/wc-rebase', reason: 'rebase in progress' }];
    await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    context.machine.archiveKept = [];
    const second = await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal(second.status, 200);
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.archived, true);
    assert.deepEqual(stored.archive.kept, []);
  });
});

test('serializes concurrent card and event arrivals without losing either', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const turns = 12;
    await Promise.all([...Array(turns)].flatMap((_, index) => [
      card(context, made.id, lead.name, {
        kind: 'question', fits: 'Concurrent card.', question: `Question ${index}?`, leaning: 'yes', why: 'Test concurrency.',
        options: [{ id: 'yes', label: 'Yes', consequence: 'Continue.' }, { id: 'no', label: 'No', consequence: 'Wait.' }],
      }),
      event(context, made.id, lead.name, 'prompt', { notification_type: 'permission_prompt' }),
    ]));
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.cards.filter((card) => card.kind === 'question').length, turns);
    assert.equal(stored.cards.filter((card) => card.kind === 'needs' && card.title === 'Permission needed').length, turns);
    assert.equal(stored.sessions.find((session) => session.name === lead.name).permission_open, true);
  });
});

test('Features includes an opened stub but not an unopened one, and needs need no slug', async () => {
  await withContext(async (context) => {
    const opened = await thread(context);
    const worktree = context.machine.sessions.get(opened.sessions[0].name).worktree;
    await fs.mkdir(path.join(worktree, 'docs', 'plans', 'opened'), { recursive: true });
    await fs.writeFile(path.join(worktree, 'docs', 'plans', 'opened', 'PLAN.md'), 'status: implementing\n');
    const openedFile = path.join(context.state, 'threads', `${opened.id}.json`);
    const openedState = JSON.parse(await fs.readFile(openedFile, 'utf8'));
    Object.assign(openedState, { stub: true, slug: 'opened', worktree });
    await fs.writeFile(openedFile, JSON.stringify(openedState));
    const unopened = await thread(context);
    const unopenedFile = path.join(context.state, 'threads', `${unopened.id}.json`);
    const unopenedState = JSON.parse(await fs.readFile(unopenedFile, 'utf8'));
    unopenedState.stub = true;
    unopenedState.slug = 'unopened';
    unopenedState.sessions = [];
    unopenedState.cards.push({ id: 'ended', kind: 'needs', title: 'Sessions ended', answered: false });
    await fs.writeFile(unopenedFile, JSON.stringify(unopenedState));
    const result = await api(context, '/features');
    assert.equal(result.body.building.some((feature) => feature.id === opened.id), true);
    assert.equal(result.body.building.some((feature) => feature.id === unopened.id), false);
    assert.equal(result.body.needs.some((need) => need.thread_id === unopened.id && need.card_id === 'ended'), true);
  });
});

test('stub commits persist and reach the opened lead context', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const result = await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub', title: 'Carry commit', summary: 'Pick up the partial fix.', depends_on_parent: false, commits: ['1234567'],
    });
    const child = await (new Hub({ stateDir: context.state })).thread(result.body.thread_id);
    assert.deepEqual(child.commits, ['1234567']);
    const opened = await api(context, `/threads/${child.id}/open`, { method: 'POST', body: {} });
    const lead = opened.body.sessions[0];
    await event(context, child.id, lead.name, 'turn-ended');
    await waitForSubmitted(context, lead.name);
    assert.match(context.machine.sessions.get(lead.name).submits[0], /commits to cherry-pick: 1234567/);
  });
});

test('registers a diagram plan before persisting its card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.worktree = '/tmp/diagram-worktree';
    await fs.writeFile(file, JSON.stringify(stored));
    let observed;
    const hub = new Hub({ stateDir: context.state, registerPlan: async (plan) => {
      observed = { plan, thread: await hub.thread(made.id) };
    } });
    await hub.init();
    try {
      await hub.acceptCard({ thread_id: made.id, session: made.sessions[0].name, kind: 'diagram', plan: 'demo', graph: 'flow', title: 'Flow' });
      assert.equal(observed.plan, '/tmp/diagram-worktree/docs/plans/demo');
      assert.equal(observed.thread.cards.some((card) => card.kind === 'diagram'), false);
      assert.equal((await hub.thread(made.id)).cards.some((card) => card.kind === 'diagram'), true);
    } finally { await hub.close(); }
  });
});

test('a diagram card registers its graph for the real viewer iframe route', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const worktree = path.join(context.state, 'diagram-worktree');
    const graph = path.join(worktree, 'docs', 'plans', 'demo', 'graphs', 'flow.json');
    await fs.mkdir(path.dirname(graph), { recursive: true });
    await fs.copyFile(path.join(__dirname, 'fixtures', 'canonical.json'), graph);
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.worktree = worktree;
    await fs.writeFile(file, JSON.stringify(stored));
    const posted = await card(context, made.id, made.sessions[0].name, {
      kind: 'diagram', plan: 'demo', graph: 'flow', title: 'Flow',
    });
    assert.equal(posted.status, 202);
    const signIn = await fetch(`${context.server.url}/?token=${context.server.token}`, { redirect: 'manual' });
    assert.equal(signIn.status, 303);
    const cookie = signIn.headers.get('set-cookie').split(';')[0];
    const iframe = await fetch(`${context.server.url}/?path=${encodeURIComponent(graph)}`, { headers: { cookie } });
    assert.equal(iframe.status, 200);
  });
});

test('the real viewer keeps its boot commit when its clone moves before the first app request', async () => {
  const clone = await makeTemp('wheelchair-viewer-version-');
  execFileSync('git', ['clone', '--quiet', '--no-local', ROOT, clone]);
  // The test worktree has uncommitted implementation changes; give the temporary clone the
  // running server and hub sources while retaining its own independent Git HEAD.
  await fs.copyFile(path.join(ROOT, 'viewer', 'server.js'), path.join(clone, 'viewer', 'server.js'));
  await fs.copyFile(path.join(ROOT, 'viewer', 'app', 'hub.js'), path.join(clone, 'viewer', 'app', 'hub.js'));
  await fs.copyFile(path.join(ROOT, 'viewer', 'app', 'helper-recovery.js'), path.join(clone, 'viewer', 'app', 'helper-recovery.js'));
  await fs.copyFile(path.join(ROOT, 'viewer', 'app', 'sessions.js'), path.join(clone, 'viewer', 'app', 'sessions.js'));
  await fs.copyFile(path.join(ROOT, 'viewer', 'app', 'lead-input.js'), path.join(clone, 'viewer', 'app', 'lead-input.js'));
  await fs.mkdir(path.join(clone, 'machine', 'lib'), { recursive: true });
  await fs.copyFile(path.join(ROOT, 'machine', 'lib', 'hook-timing.js'), path.join(clone, 'machine', 'lib', 'hook-timing.js'));
  const machine = await startMachine();
  const state = await makeTemp('wheelchair-viewer-state-');
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  const server = await startServer({ stateDir: state, cwd: clone });
  try {
    await fs.writeFile(path.join(clone, 'boot-version-test.txt'), 'new head\n');
    execFileSync('git', ['-C', clone, 'config', 'user.email', 'test@example.com']);
    execFileSync('git', ['-C', clone, 'config', 'user.name', 'Viewer test']);
    execFileSync('git', ['-C', clone, 'add', 'boot-version-test.txt']);
    execFileSync('git', ['-C', clone, 'commit', '--quiet', '-m', 'move HEAD after server boot']);
    machine.status.version = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const firstAppRequest = await api({ server }, '/threads', {
      method: 'POST', body: { project: clone, cli: 'codex', message: 'first version message' },
    });
    assert.equal(firstAppRequest.status, 201);
    const stored = JSON.parse(await fs.readFile(path.join(state, 'threads', `${firstAppRequest.body.id}.json`), 'utf8'));
    assert.equal(stored.sessions.length, 1);
    assert.equal(stored.sessions[0].status, 'failed');
    assert.match(stored.sessions[0].error, /out of date/);
    assert.deepEqual(stored.sessions[0].queue.map(item => item.text), ['first version message']);
    assert.equal(machine.calls.filter(call => call.path === '/v1/sessions' && call.method === 'POST').length, 0);
  } finally {
    await server.stop();
    await machine.stop();
  }
});

test('reachable Sessions responses do not expose tokens', async () => {
  await withContext(async (context) => {
    await thread(context);
    const result = await api(context, '/sessions');
    assert.ok(result.body[0].sessions.every((session) => !Object.hasOwn(session, 'token')));
  });
});

test('a replacement sub-lead stops its predecessor worker, but a worker cannot stop a worker child', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const first = await startSublead(context, made, made.sessions[0], 'first');
    const worker = (await machinePost(context, '/machine/session', {
      calling_session: first.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'worker',
    })).body.session;
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.sessions.find((session) => session.name === first.name).live = false;
    stored.sessions.find((session) => session.name === worker.name).worktree = '/tmp/reused-worker';
    stored.sessions.find((session) => session.name === worker.name).branch = 'wc/reused-worker';
    await fs.writeFile(file, JSON.stringify(stored));
    const second = await startSublead(context, made, made.sessions[0], 'second');
    const stopped = await machinePost(context, '/machine/session', { calling_session: second.name, action: 'stop', name: worker.name });
    assert.equal(stopped.status, 200);
    const current = JSON.parse(await fs.readFile(file, 'utf8'));
    const other = { ...current.sessions.find((session) => session.name === worker.name), name: 'wc-other-worker', started_by: second.name, role: 'worker', live: true };
    const child = { ...other, name: 'wc-worker-child', started_by: other.name, live: true };
    current.sessions.push(other, child);
    await fs.writeFile(file, JSON.stringify(current));
    const denied = await machinePost(context, '/machine/session', { calling_session: worker.name, action: 'stop', name: child.name });
    assert.equal(denied.status, 403);
  });
});

test('worker replacement reuses a dead worker worktree and branch only', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const sublead = await startSublead(context, made, made.sessions[0], 'build');
    const worker = (await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'original',
    })).body.session;
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    const old = stored.sessions.find((session) => session.name === worker.name);
    Object.assign(old, { live: false, worktree: '/tmp/reused-worker', branch: 'wc/reused-worker' });
    await fs.writeFile(file, JSON.stringify(stored));
    // Its tmux session is gone too: a replacement is refused while that still runs.
    context.machine.sessions.get(worker.name).running = false;
    const replacement = await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'replacement', replaces: worker.name,
    });
    assert.equal(replacement.status, 200);
    const start = context.machine.calls.filter((call) => call.path === '/v1/sessions' && call.method === 'POST').at(-1).body;
    assert.equal(start.worktree, '/tmp/reused-worker');
    assert.equal(start.branch, 'wc/reused-worker');
    const current = JSON.parse(await fs.readFile(file, 'utf8'));
    current.sessions.find((session) => session.name === worker.name).live = true;
    await fs.writeFile(file, JSON.stringify(current));
    const live = await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'live', replaces: worker.name,
    });
    assert.equal(live.status, 400);
    const nonWorker = await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'non-worker', replaces: sublead.name,
    });
    assert.equal(nonWorker.status, 400);
  });
});

async function openNeed(context, made, extra = {}) {
  const posted = await card(context, made.id, made.sessions[0].name, {
    kind: 'needs', title: 'Runaway loop', body: 'The loop kept failing.', ...extra,
  });
  assert.equal(posted.status, 202);
  return posted.body.id;
}

const needsStrip = async (context) => (await api(context, '/features')).body.needs;

test('validates a resolve card and the targets it may close', () => {
  assert.equal(validate('resolve', { card: 'c1', note: 'Fixed itself.' }, 'lead').ok, true);
  assert.equal(validate('resolve', { card: 'c1' }, 'lead').ok, false);
  assert.equal(validate('resolve', { note: 'x' }, 'lead').ok, false);
  assert.equal(validate('resolve', { card: 'c1', note: 'x' }, 'worker').ok, false);
  const { resolvable } = require('../app/card.js');
  const thread = {
    cards: [
      { id: 'open', kind: 'needs', answered: false, system: false },
      { id: 'sys', kind: 'needs', answered: false, system: true },
      { id: 'q', kind: 'question', answered: false, system: false },
      { id: 'done', kind: 'needs', answered: true, system: false },
    ],
  };
  assert.equal(resolvable(thread, 'open').ok, true);
  assert.match(resolvable(thread, 'sys').reason, /system/);
  assert.match(resolvable(thread, 'q').reason, /needs card/);
  assert.match(resolvable(thread, 'missing').reason, /no such card/);
  assert.match(resolvable(thread, 'done').reason, /already answered/);
});

test('a lead resolve closes its needs card and removes it from the Needs strip', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0].name;
    const id = await openNeed(context, made);
    assert.ok((await needsStrip(context)).some((item) => item.card_id === id));
    const resolved = await card(context, made.id, lead, { kind: 'resolve', card: id, note: 'It fixed itself.' });
    assert.equal(resolved.status, 202);
    assert.equal((await needsStrip(context)).some((item) => item.card_id === id), false);
    const chat = await api(context, `/threads/${made.id}/chat`);
    const closed = chat.body.cards.find((item) => item.id === id);
    assert.equal(closed.answered, true);
    assert.equal(closed.resolved_by, lead);
    assert.equal(closed.resolved_note, 'It fixed itself.');
    assert.ok(closed.resolved_at);
    assert.equal(chat.body.cards.some((item) => item.kind === 'resolve'), false);
    const again = await card(context, made.id, lead, { kind: 'resolve', card: id, note: 'Twice.' });
    assert.equal(again.status, 422);
  });
});

test('a resolve is refused for a system card, another kind, another thread and a missing card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const other = await thread(context);
    const lead = made.sessions[0].name;
    const otherNeed = await openNeed(context, other);
    const idea = await card(context, made.id, lead, { kind: 'idea', bullets: [{ id: 'one', text: 'A choice.' }] });
    // A hub-posted needs card: a permission prompt.
    await event(context, made.id, lead, 'turn-ended');
    await event(context, made.id, lead, 'prompt', { notification_type: 'permission_prompt' });
    const chat = await api(context, `/threads/${made.id}/chat`);
    const system = chat.body.cards.find((item) => item.system && item.kind === 'needs');
    assert.ok(system);
    for (const target of [system.id, idea.body.id, otherNeed, 'no-such-card']) {
      const refused = await card(context, made.id, lead, { kind: 'resolve', card: target, note: 'no' });
      assert.equal(refused.status, 422, target);
      assert.ok(refused.body.error);
    }
    const after = await api(context, `/threads/${made.id}/chat`);
    assert.equal(after.body.cards.find((item) => item.id === system.id).answered, false);
    assert.equal((await api(context, `/threads/${other.id}/chat`)).body.cards.find((item) => item.id === otherNeed).answered, false);
  });
});

test('a resolve retried with the same delivery id is a duplicate', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0].name;
    const id = await openNeed(context, made);
    const body = { thread_id: made.id, session: lead, kind: 'resolve', card: id, note: 'Done.', delivery_id: 'r-1' };
    assert.equal((await machinePost(context, '/machine/cards', body)).status, 202);
    const retry = await machinePost(context, '/machine/cards', body);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.duplicate, true);
  });
});

test('keep going and talk about it close a lead needs card and reach the lead', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const first = await openNeed(context, made);
    const pressed = await api(context, `/threads/${made.id}/cards/${first}/press`, { method: 'POST', body: { action: 'keep-going' } });
    assert.equal(pressed.status, 202);
    assert.equal(pressed.body.text, 'keep going');
    let card = (await api(context, `/threads/${made.id}/chat`)).body.cards.find((item) => item.id === first);
    assert.equal(card.answered, true);
    assert.equal(card.resolved_by, 'user');
    assert.equal(card.resolved_note, 'Keep going');
    const again = await api(context, `/threads/${made.id}/cards/${first}/press`, { method: 'POST', body: { action: 'keep-going' } });
    assert.equal(again.status, 422);
    const second = await openNeed(context, made);
    const talk = await api(context, `/threads/${made.id}/cards/${second}/press`, { method: 'POST', body: { action: 'talk', value: 'Review is stuck' } });
    assert.equal(talk.status, 202);
    card = (await api(context, `/threads/${made.id}/chat`)).body.cards.find((item) => item.id === second);
    assert.equal(card.resolved_note, 'Talking it over');
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'));
    // The lead hears each press, whether still queued or already typed in.
    assert.ok(JSON.stringify(stored).includes(`[card ${first}] keep going`));
    assert.ok(JSON.stringify(stored).includes(`[card ${second}] talk about: Review is stuck`));
  });
});

test('dismiss closes lead needs and refuses a live held system card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0].name;
    const id = await openNeed(context, made);
    await event(context, made.id, lead, 'turn-ended');
    await event(context, made.id, lead, 'prompt', { notification_type: 'permission_prompt' });
    const system = (await api(context, `/threads/${made.id}/chat`)).body.cards.find((item) => item.system);
    const refused = await api(context, `/threads/${made.id}/cards/${system.id}/dismiss`, { method: 'POST', body: {} });
    assert.equal(refused.status, 422);
    const view = (await api(context, `/threads/${made.id}/chat`)).body;
    assert.equal(view.cards.find(c => c.id === system.id).blocking, true);
    assert.equal(view.thread.cards.find(c => c.id === system.id).blocking, true);
    const held = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'));
    assert.equal(held.sessions.find(s => s.name === lead).needs_open, true);
    assert.equal(held.sessions.find(s => s.name === lead).permission_open, true);
    assert.equal(held.cards.find(c => c.id === system.id).blocking, undefined);
    const missing = await api(context, `/threads/${made.id}/cards/nope/dismiss`, { method: 'POST', body: {} });
    assert.equal(missing.status, 404);
    const ok = await api(context, `/threads/${made.id}/cards/${id}/dismiss`, { method: 'POST', body: {} });
    assert.equal(ok.status, 200);
    const closed = (await api(context, `/threads/${made.id}/chat`)).body.cards.find((item) => item.id === id);
    assert.equal(closed.answered, true);
    assert.equal(closed.resolved_by, 'user');
    assert.equal((await needsStrip(context)).some((item) => item.card_id === id), false);
    // The live lead hears the dismissal (held here behind the open permission prompt).
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'));
    assert.ok(stored.queues[lead].some((message) => message.text === `[card ${id}] dismissed`));
    const twice = await api(context, `/threads/${made.id}/cards/${id}/dismiss`, { method: 'POST', body: {} });
    assert.equal(twice.status, 422);
  });
});

test('an unknown role after branch settlement is a marked start refusal', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const hub = new Hub({ stateDir: context.state });
    try {
      const saved = await hub.thread(made.id);
      saved.branch_wanted = `wc/named/${made.id}`;
      await hub.save(saved);
      const settled = await machinePost(context, '/machine/session', { calling_session: made.sessions[0].name, action: 'start', role: 'mapper', attempt_id: 'settle-branch' });
      assert.equal(settled.status, 200);
      assert.equal((await hub.thread(made.id)).branch_wanted, undefined);
      const builder = await startSublead(context, made, made.sessions[0], 'model-check-builder');
      const launches = () => context.machine.calls.filter(call => call.path === '/v1/sessions' && call.method === 'POST').length;
      const before = launches();
      assert.ok(before > 0);
      const invalid = await machinePost(context, '/machine/session', { calling_session: made.sessions[0].name, action: 'start', role: 'worker', attempt_id: 'unknown-role' });
      assert.equal(invalid.status, 403);
      assert.equal(invalid.body.agent_reason, true);
      assert.match(invalid.body.detail, /lead may not start that session/);
      assert.equal(launches(), before);
      const savedAfter = await hub.thread(made.id);
      const savedCount = savedAfter.sessions.length;
      await assert.rejects(require('../app/sessions').startSession(hub, savedAfter, { role: 'invalid' }), error => error.status === 400 && error.agent_reason === true);
      assert.equal(launches(), before);
      assert.equal((await hub.thread(made.id)).sessions.length, savedCount);
      execFileSync(path.join(__dirname, '../../codex/model.sh'), ['set', 'gpt', 'heavy', 'none'], {
        env: { ...process.env, WHEELCHAIR_MODELS: context.models, WHEELCHAIR_MODELS_CACHE: context.modelsCache },
      });
      const disabled = await machinePost(context, '/machine/session', { calling_session: builder.name, action: 'start', role: 'worker', tier: 'heavy', provider: 'gpt', attempt_id: 'unused-model' });
      assert.equal(disabled.status, 400, JSON.stringify(disabled.body));
      assert.equal(disabled.body.agent_reason, true);
      assert.match(disabled.body.detail, /not used at heavy/);
      assert.equal(launches(), before);
    } finally { await hub.close(); }
  });
});

test('a conflicting retry leaves an existing waiting start unmarked and saved', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const hub = new Hub({ stateDir: context.state });
    const settings = require('../app/settings');
    try {
      await settings.update(hub, value => { value.accounts.forEach(account => { account.paused = true; }); });
      const body = { calling_session: made.sessions[0].name, action: 'start', role: 'mapper', attempt_id: 'waiting-conflict', brief: 'first' };
      const waiting = await machinePost(context, '/machine/session', body);
      assert.equal(waiting.status, 200);
      assert.equal(waiting.body.session.status, 'waiting');
      const conflict = await machinePost(context, '/machine/session', { ...body, brief: 'different' });
      assert.equal(conflict.status, 409);
      assert.equal(conflict.body.agent_reason, undefined);
      const saved = (await hub.thread(made.id)).sessions.find(session => session.name === waiting.body.session.name);
      assert.equal(saved.status, 'waiting');
      assert.equal(saved.live, true);
      assert.equal(saved.pending_start.brief, 'first');
    } finally { await settings.update(hub, value => { value.accounts.forEach(account => { account.paused = false; }); }); await hub.close(); }
  });
});

test('invalid placement options are definite pre-launch refusals', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const sub = await startSublead(context, made, made.sessions[0], 'placement-refusals');
    for (const [attempt, extra, expected] of [
      ['tier', { tier: 'invalid' }, /unknown tier/],
      ['provider', { provider: 'nobody' }, /invalid provider constraint/],
      ['pool', { quota_pool: 'invalid' }, /invalid Antigravity quota_pool/],
      ['pool-cli', { quota_pool: 'gemini', cli: 'codex' }, /conflicts with cli/],
    ]) {
      const answer = await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', attempt_id: `placement-${attempt}`, ...extra });
      assert.equal(answer.status, 400);
      assert.equal(answer.body.agent_reason, true);
      assert.match(answer.body.detail, expected);
    }
  });
});

test('agent starts cannot set the inherited pool placement mark', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const result = await machinePost(context, '/machine/session', {
      calling_session: made.sessions[0].name, action: 'start', role: 'mapper', attempt_id: 'forged-pool-mark', inherited_pool: true,
    });
    assert.equal(result.status, 200);
    const hub = new Hub({ stateDir: context.state });
    try {
      const stored = (await hub.thread(made.id)).sessions.find(session => session.name === result.body.session.name);
      assert.equal(Object.hasOwn(stored._placement, 'inherited_pool'), false);
      const admission = require('../app/launch-admission');
      assert.equal(admission.requestDigest({ role: 'mapper', inherited_pool: true }), admission.requestDigest({ role: 'mapper' }));
    } finally { await hub.close(); }
  });
});

test('a helper preflight failure exposes a definite refusal', async () => {
  await withContext(async context => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'], worker_order: ['gpt'], save_for_leads: false } });
    await api(context, '/settings/preferences', { method: 'PUT', body: { review_families: 'gpt' } });
    const made = await thread(context);
    context.machine.preflightOk = false;
    try {
      const result = await machinePost(context, '/machine/session', {
        calling_session: made.sessions[0].name, action: 'start', role: 'reviewer', provider: 'gpt', attempt_id: 'preflight-refusal',
      });
      assert.equal(result.status, 409);
      assert.equal(result.body.detail, 'Codex preflight failed: Codex is signed out. Sign in under Settings → AI providers → Accounts.');
      assert.equal(result.body.agent_reason, true);
    } finally { context.machine.preflightOk = true; }
  });
});

test('an unanswered helper preflight is not marked as a refusal', async () => {
  await withContext(async context => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'], worker_order: ['gpt'], save_for_leads: false } });
    await api(context, '/settings/preferences', { method: 'PUT', body: { review_families: 'gpt' } });
    const made = await thread(context);
    context.machine.preflightOk = () => 'drop';
    try {
      const result = await machinePost(context, '/machine/session', { calling_session: made.sessions[0].name, action: 'start', role: 'reviewer', provider: 'gpt', attempt_id: 'preflight-unanswered' });
      assert.equal(result.status, 409);
      assert.match(result.body.detail, /Codex preflight failed/);
      assert.equal(result.body.agent_reason, undefined);
    } finally { context.machine.preflightOk = true; }
  });
});

test('worker effort overrides and escalation ceilings reject before starting', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'heavy', model: 'gpt-6-sol', effort: 'high' } });
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'standard', model: 'gpt-6-sol', effort: 'xhigh' } });
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    const made = await thread(context);
    const lead = made.sessions[0];
    assert.equal(context.machine.sessions.get(lead.name).effort, 'high');
    const sub = await startSublead(context, made, lead, 'ceilings');
    await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: { max_tier: 'standard', max_effort: 'high' } } });
    const start = (extra) => machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'gpt', attempt_id: `try-${Math.random()}`, ...extra });
    const before = (await api(context, `/threads/${made.id}/chat`)).body.thread.sessions.length;
    const preflights = context.machine.calls.filter((call) => call.path === '/v1/preflight').length;
    for (const tier of ['critical', 'top']) {
      const result = await start({ tier });
      assert.equal(result.status, 400);
      assert.equal(result.body.agent_reason, true);
      assert.equal(result.body.detail, `tier ${tier === 'top' ? 'heavy' : tier} is above the highest tier in Settings (standard)`);
    }
    assert.equal((await start({ tier: 'standard', effort: 'xhigh' })).body.detail, 'effort xhigh is above the highest effort in Settings (high)');
    assert.equal((await api(context, `/threads/${made.id}/chat`)).body.thread.sessions.length, before);
    assert.equal(context.machine.calls.filter((call) => call.path === '/v1/preflight').length, preflights);
    const pinned = await start({ tier: 'standard' });
    assert.equal(pinned.status, 200);
    assert.equal(context.machine.sessions.get(pinned.body.session.name).effort, 'xhigh');
    for (const role of ['reviewer', 'verifier']) {
      const refused = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'start', role, provider: 'gpt', effort: 'high', attempt_id: role });
      assert.equal(refused.body.detail, 'effort can only be set for a worker');
    }
    await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: { max_effort: 'max' } } });
    assert.equal((await start({ tier: 'standard', effort: 'max' })).body.detail, "GPT's highest effort is xhigh");
    const accepted = await start({ tier: 'standard', effort: 'xhigh' });
    assert.equal(accepted.status, 200);
    assert.equal(context.machine.sessions.get(accepted.body.session.name).effort, 'xhigh');
    const override = await start({ tier: 'standard', effort: 'low' });
    assert.equal(context.machine.sessions.get(override.body.session.name).effort, 'low');
  });
});

test('a Kimi worker started with an effort stores none and sends none to the machine', async () => {
  await withContext(async (context) => {
    context.machine.status.kimi = { installed: true, logged_in: true };
    context.machine.status.accounts.push({ id: 'default-kimi', cli: 'kimi', logged_in: true });
    const made = await thread(context);
    const sub = await startSublead(context, made, made.sessions[0], 'kimi-effort');
    await api(context, '/settings/preferences', { method: 'PUT', body: { escalation: { max_tier: 'standard', max_effort: 'high' } } });
    const claude = await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'claude', tier: 'standard', effort: 'xhigh', attempt_id: 'kimi-effort-c' });
    assert.equal(claude.status, 400);
    assert.equal(claude.body.detail, 'effort xhigh is above the highest effort in Settings (high)');
    const result = await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', provider: 'kimi', tier: 'standard', effort: 'xhigh', attempt_id: 'kimi-effort-w' });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.session.provider, 'kimi', JSON.stringify(result.body));
    assert.equal(result.body.session.effort ?? null, null);
    const body = context.machine.calls.filter((call) => call.path === '/v1/sessions' && call.method === 'POST').at(-1)?.body;
    assert.ok(body, 'the machine start call was recorded');
    assert.equal(Object.hasOwn(body, 'effort'), false);
    const stored = (await api(context, `/threads/${made.id}/chat`)).body.thread.sessions.find((s) => s.name === result.body.session.name);
    assert.equal(stored.effort ?? null, null);
  });
});

test('wc session start includes effort only when supplied', () => {
  const { sessionRequest } = require('../app/wc.js');
  const args = ['--role', 'worker', '--attempt', 'one', '--brief-file', __filename];
  assert.equal(Object.hasOwn(sessionRequest('start', args).body, 'effort'), false);
  assert.equal(sessionRequest('start', [...args, '--effort', 'xhigh']).body.effort, 'xhigh');
});

test('restarting a failed lead answers its Restart lead card', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude', message: 'Keep working' });
    const old = made.sessions[0];
    const hub = new Hub({ stateDir: context.state });
    assert.equal((await event(context, made.id, old.name, 'ready')).status, 202);
    assert.equal((await event(context, made.id, old.name, 'turn-ended')).status, 202);
    await waitForHubEffect(async () => (await hub.thread(made.id)).sent.some(entry =>
      entry.to === old.name && entry.source === 'user'), 'the first user message to start');
    assert.equal((await event(context, made.id, old.name, 'turn-failed', { error: 'failed' })).status, 202);
    await waitForHubEffect(async () => (await hub.thread(made.id)).sent.some(entry =>
      entry.to === old.name && entry.source === 'app' && entry.text.includes('Carry on from where you stopped')),
    'the carry-on to start');
    assert.equal((await event(context, made.id, old.name, 'turn-failed', { error: 'failed again' })).status, 202);
    const quiet = require('../app/quiet.js');
    const afterFailure = await hub.thread(made.id);
    assert.equal(afterFailure.sessions[0]._stall?.reason, 'turn_failed');
    await quiet.checkQuiet(hub);
    const restartCard = (await hub.thread(made.id)).cards.find(card => card.reason === 'lead_restart' && !card.answered);
    assert.ok(restartCard);
    context.machine.sessions.get(old.name).running = false;
    await hub.pollDead();
    const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
    assert.equal(restarted.status, 201);
    const replacement = (await hub.thread(made.id)).active_lead;
    assert.notEqual(replacement, old.name);
    assert.equal((await event(context, made.id, replacement, 'ready')).status, 202);
    await quiet.checkQuiet(hub);
    assert.equal((await hub.thread(made.id)).cards.find(card => card.id === restartCard.id)?.answered, true);
  });
});

test('concurrent threads get distinct persisted names and session model', async () => {
  await withContext(async (context) => {
    const made = await Promise.all([thread(context), thread(context)]);
    assert.equal(new Set(made.map((t) => t.lead_name)).size, 2);
    for (const t of made) {
      const stored = (await api(context, '/threads')).body.threads.find((item) => item.id === t.id);
      assert.equal(stored.lead_name, t.lead_name);
      assert.ok(stored.sessions[0].model);
      assert.ok(Object.hasOwn(stored.sessions[0], 'effort'));
    }
  });
});

test('hub startup backfills existing unnamed leads with distinct names', async () => {
  await withContext(async (context) => {
    const first = await thread(context);
    const second = await thread(context);
    for (const [i, made] of [first, second].entries()) {
      const file = path.join(context.state, 'threads', `${made.id}.json`);
      const value = JSON.parse(await fs.readFile(file, 'utf8'));
      delete value.lead_name; value.created_at = `2020-01-0${i + 1}T00:00:00Z`;
      await fs.writeFile(file, JSON.stringify(value));
    }
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      const names = [(await hub.thread(first.id)).lead_name, (await hub.thread(second.id)).lead_name];
      for (const name of names) assert.ok(GREEK.includes(name), name);
      assert.notEqual(names[0], names[1]);
    } finally { await hub.close(); }
  });
});

test('diagram formats and lead-only image cards validate and persist', async () => {
  const diagram = { plan: 'demo', graph: 'flow', title: 'Flow' };
  for (const format of [undefined, 'graph', 'form', 'html']) assert.equal(validate('diagram', { ...diagram, format }, 'lead').ok, true);
  assert.equal(validate('diagram', { ...diagram, format: 'other' }, 'lead').ok, false);
  for (const value of [{ path: '/tmp/a.png' }, { title: 'Image' }]) assert.equal(validate('image', value, 'lead').ok, false);
  for (const imagePath of ['shot.png', './shot.png']) assert.equal(validate('image', { kind: 'image', path: imagePath, title: 'x' }, 'lead').ok, false);
  assert.equal(validate('image', { kind: 'image', path: '/tmp/shot.png', title: 'x' }, 'lead').ok, true);
  assert.equal(validate('image', { path: '/tmp/a.png', title: 'Image' }, 'worker').ok, false);
  await withContext(async (context) => {
    const made = await thread(context); const graphs = [];
    const hub = new Hub({ stateDir: context.state, registerPlan: async () => {}, registerGraph: async (graph) => graphs.push(graph) });
    await hub.init();
    try {
      for (const format of ['form', 'html']) await hub.acceptCard({ thread_id: made.id, session: made.sessions[0].name, kind: 'diagram', ...diagram, format });
      assert.deepEqual(graphs, []);
      await hub.acceptCard({ thread_id: made.id, session: made.sessions[0].name, kind: 'image', path: '/uploads/1-a.png', title: 'Image' });
      const saved = await hub.thread(made.id);
      assert.equal(saved.cards.find((item) => item.kind === 'image').file, '1-a.png');
      assert.deepEqual(saved.cards.filter((item) => item.kind === 'diagram').map((item) => item.format), ['form', 'html']);
    } finally { await hub.close(); }
  });
});

test('uploads and files stream through the hub and enforce admission', async () => {
  await withContext(async (context) => {
    const made = await thread(context); const base = `${context.server.url}/api/threads/${made.id}`;
    const headers = { 'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-type': 'image/png' };
    const uploaded = await fetch(`${base}/uploads?name=a.png`, { method: 'POST', headers, body: Buffer.from('picture') });
    assert.equal(uploaded.status, 201); assert.equal((await uploaded.json()).path, `/fake/uploads/${made.id}/1-a.png`);
    const file = await fetch(`${base}/files/1-a.png?token=${context.server.token}`);
    assert.equal(file.status, 200); assert.equal(file.headers.get('content-type'), 'image/png'); assert.equal(file.headers.get('x-content-type-options'), 'nosniff'); assert.equal(await file.text(), 'picture');
    assert.equal((await api(context, `/threads/${made.id}/files/bad`)).status, 400);
    const http = require('node:http');
    const raw = (extra) => new Promise((resolve, reject) => {
      const req = http.request(`${base}/uploads?name=a`, { agent: false, method: 'POST', headers: { ...headers, ...extra } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject); req.end();
    });
    assert.equal(await raw({ 'transfer-encoding': 'chunked' }), 413);
    assert.equal(await raw({ 'content-length': String(25 * 1024 * 1024 + 1) }), 413);
    const hub = new Hub({ stateDir: context.state }); const saved = await hub.thread(made.id); saved.sessions[0].live = false; await hub.save(saved);
    assert.equal((await fetch(`${base}/uploads?name=a`, { method: 'POST', headers, body: 'x' })).status, 409);
    saved.archived = true; saved.sessions[0].live = true; await hub.save(saved);
    assert.equal((await fetch(`${base}/uploads?name=a`, { method: 'POST', headers, body: 'x' })).status, 409);
  });
});

test('a machine reset during an upload returns 409', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.resetUpload = true;
    const base = `${context.server.url}/api/threads/${made.id}/uploads?name=a`;
    const http = require('node:http');
    const result = await new Promise((resolve, reject) => {
      const req = http.request(base, { agent: false, method: 'POST', headers: {
        'x-graph-token': context.server.token, origin: new URL(base).origin, 'content-length': '100',
      } }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      });
      req.on('error', reject);
      req.write('partial');
    });
    assert.deepEqual(result, { status: 409, body: { error: 'upload cancelled by the machine' } });
  });
});

test('archive keeps thread open on upload removal failure and archives after success', async () => {
  await withContext(async (context) => {
    const made = await thread(context); context.machine.uploadsRemoved = false;
    await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    const hub = new Hub({ stateDir: context.state }); const saved = await hub.thread(made.id);
    assert.equal(saved.archived, false);
    const need = saved.cards.find((item) => item.title === 'Uploads could not be removed');
    assert.equal(need.system, true); assert.match(need.body, new RegExp(made.id)); assert.match(need.body, /permission denied/);
    context.machine.uploadsRemoved = true;
    await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal((await hub.thread(made.id)).archived, true);
  });
});

test('archived HTML route sends the static sandbox headers', async () => {
  const routes = require('../app/routes.js'); const threads = require('../app/threads.js');
  const original = threads.archivedHtml;
  threads.archivedHtml = async (_hub, id, file) => { assert.equal(id, '123'); assert.equal(file, 'picture.html'); return '<p>Archived</p>'; };
  try {
    const response = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
    await routes.handle({ thread: async () => ({ id: '123' }), threadSnapshot: async () => ({ id: '123' }) }, { method: 'GET' }, response, new URL('http://local/wheelchair/api/threads/123/diagram-html?file=picture.html'), false);
    assert.equal(response.status, 200); assert.equal(response.body, '<p>Archived</p>');
    assert.equal(response.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['content-security-policy'], "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox");
    await routes.handle({ thread: async () => ({ id: '123' }), threadSnapshot: async () => ({ id: '123' }) }, { method: 'GET' }, response, new URL('http://local/wheelchair/api/threads/123/diagram-html?file=picture.html&download=1'), false);
    assert.equal(response.headers['content-disposition'], 'attachment; filename="picture.html"');
    assert.match(response.body.toString(), /^<meta charset="utf-8">/);
  } finally { threads.archivedHtml = original; }
});

test('send now hands a queued message to the lead mid-turn', async () => {
  await withContext(async (context) => {
    const existingSettings = await fs.readFile(path.join(context.state, 'settings.json'), 'utf8').then(JSON.parse).catch(() => ({}));
    await fs.writeFile(path.join(context.state, 'settings.json'), JSON.stringify({
      ...existingSettings,
      accounts: { ...(existingSettings.accounts || {}), openrouter: [{ id: 'default-openrouter', label: 'Default' }] },
    }));
    context.machine.status.pi = { installed: true, logged_in: true };
    context.machine.status.accounts = [
      ...(context.machine.status.accounts || []),
      { id: 'default-openrouter', cli: 'pi', logged_in: true },
    ];
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['openrouter'] } });
    const made = (await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'pi' } })).body;
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Start.' } });
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'First.' } });
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Second.' } });
    const queued = async () => (await api(context, `/threads/${made.id}/chat`)).body.thread.sessions[0].queue;
    const second = (await queued()).find((item) => item.text === 'Second.');
    const sent = await api(context, `/threads/${made.id}/send-now`, { method: 'POST', body: { at: second.at } });
    assert.equal(sent.status, 202);
    assert.equal(sent.body.sent, true);
    assert.deepEqual(context.machine.sessions.get(lead.name).submits, ['Start.', 'Second.']);
    assert.deepEqual((await queued()).map((item) => item.text), ['First.']);
    const again = await api(context, `/threads/${made.id}/send-now`, { method: 'POST', body: { at: second.at } });
    assert.equal(again.status, 404);
    await event(context, made.id, lead.name, 'turn-ended');
    await waitForSubmitted(context, lead.name, 3);
    assert.deepEqual(context.machine.sessions.get(lead.name).submits, ['Start.', 'Second.', 'First.']);
  });
});

test('send now waits out a permission prompt', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Start.' } });
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Held.' } });
    await event(context, made.id, lead.name, 'prompt', { notification_type: 'permission_prompt' });
    const chat = await api(context, `/threads/${made.id}/chat`);
    const held = chat.body.thread.sessions[0].queue.find((item) => item.text === 'Held.');
    const sent = await api(context, `/threads/${made.id}/send-now`, { method: 'POST', body: { at: held.at } });
    assert.equal(sent.status, 409);
    assert.deepEqual(context.machine.sessions.get(lead.name).submits, ['Start.']);
  });
});

test('retract validates targets, removes pins and refuses stale presses', async () => {
  const { retractable } = require('../app/card.js');
  assert.equal(validate('retract', { card: 'x', note: 'one\ntwo' }, 'lead').ok, false);
  assert.equal(validate('retract', { card: 'x', note: 'No longer needed' }, 'worker').ok, false);
  assert.equal(retractable({ cards: [{ id: 'p', kind: 'progress' }] }, 'p').ok, true);
  const targets = { cards: [{ id: 'x', kind: 'idea' }, { id: 's', kind: 'needs', system: true }, { id: 'a', kind: 'question', answered: true }, { id: 'r', kind: 'offer', replaced: true }] };
  for (const [id, reason] of [['x', 'only a question, offer, approval, needs, sudo, command, private_secret, deferred, reach, permit, progress or post_verify card can be retracted'], ['s', 'a system needs card closes itself'], ['a', 'card is already answered'], ['r', 'no such card in this thread']]) assert.equal(retractable(targets, id).reason, reason);
  await withContext(async (context) => {
    const made = await thread(context); const other = await thread(context); const lead = made.sessions[0].name;
    const foreign = await openNeed(context, other);
    assert.equal((await card(context, made.id, lead, { kind: 'retract', card: foreign, note: 'No' })).status, 422);
    const values = [
      { kind: 'offer', summary: 'Offer' },
      { kind: 'question', fits: 'Fits', question: 'Question?', options: [{ id: 'a', label: 'A', consequence: 'A' }, { id: 'b', label: 'B', consequence: 'B' }], leaning: 'a', why: 'Why' },
      { kind: 'approval', objections: [], ready: { ok: true, missing: [] } },
      { kind: 'needs', title: 'Need', body: 'Body' },
    ];
    for (const value of values) {
      const posted = await card(context, made.id, lead, value); assert.equal(posted.status, 202);
      const result = await card(context, made.id, lead, { kind: 'retract', card: posted.body.id, note: 'No longer needed' }); assert.equal(result.status, 202);
      const chat = (await api(context, `/threads/${made.id}/chat`)).body;
      const closed = chat.cards.find((item) => item.id === posted.body.id);
      assert.equal(closed.answered, true); assert.equal(closed.retracted_by, lead); assert.equal(closed.retracted_note, 'No longer needed'); assert.ok(!Number.isNaN(Date.parse(closed.retracted_at)));
      assert.equal(chat.cards.some((item) => item.kind === 'retract'), false); assert.equal(chat.pinned.some((item) => item.id === closed.id), false);
      assert.equal((await needsStrip(context)).some((item) => item.card_id === closed.id), false);
      for (const action of ['picked', 'answered', 'keep-going', 'talk', 'recheck', 'start-building']) {
        const response = await api(context, `/threads/${made.id}/cards/${closed.id}/press`, { method: 'POST', body: { action, value: 'A' } });
        assert.equal(response.status, 422); assert.equal(response.body.detail, 'this card was withdrawn');
      }
    }
    assert.equal((await card(context, made.id, lead, { kind: 'offer', summary: 'Again' })).status, 202);
    assert.equal((await card(context, made.id, lead, { kind: 'offer', summary: 'Third' })).status, 422);
    assert.equal(context.machine.sessions.get(lead).submits, undefined);
  });
});

test('approval replacement skips Needs and pins persist until accepted start or retraction', async () => {
  await withContext(async (context) => {
    context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const made = await thread(context); const lead = made.sessions[0].name;
    const post = () => card(context, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
    const first = (await post()).body; const second = (await post()).body;
    let state = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(state.cards.find((item) => item.id === first.id).replaced, true); assert.equal(state.pinned.approval.id, second.id);
    assert.equal((await needsStrip(context)).some((item) => item.card_id === first.id), false);
    const press = (action) => api(context, `/threads/${made.id}/cards/${second.id}/press`, { method: 'POST', body: { action, value: 'Concern' } });
    await press('talk'); await press('recheck');
    state = await (new Hub({ stateDir: context.state })).thread(made.id); assert.equal(state.pinned.approval.id, second.id);
    context.machine.status.codex.logged_in = false; await press('start-building');
    state = await (new Hub({ stateDir: context.state })).thread(made.id); assert.equal(state.pinned.approval.id, second.id);
    context.machine.status.codex.logged_in = true; await press('recheck'); await press('start-building');
    state = await (new Hub({ stateDir: context.state })).thread(made.id); assert.equal(state.pinned.approval, undefined);
    assert.equal((await needsStrip(context)).some((item) => item.card_id === first.id), false);
    const third = (await post()).body;
    await card(context, made.id, lead, { kind: 'retract', card: third.id, note: 'Discussing' });
    const fourth = (await post()).body;
    state = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(state.cards.find((item) => item.id === third.id).replaced, undefined); assert.equal(state.pinned.approval.id, fourth.id);
  });
});

test('a non-lead cannot retract, and a retracted offer stays in the conversation after a new offer', async () => {
  await withContext(async (context) => {
    const made = await thread(context); const lead = made.sessions[0];
    const offer = (await card(context, made.id, lead.name, { kind: 'offer', summary: 'First' })).body;
    const sublead = await startSublead(context, made, lead);
    const refused = await card(context, made.id, sublead.name, { kind: 'retract', card: offer.id, note: 'No' });
    assert.equal(refused.status, 422);
    let chat = (await api(context, `/threads/${made.id}/chat`)).body;
    assert.equal(chat.cards.find((item) => item.id === offer.id).retracted_at, undefined);
    assert.equal((await card(context, made.id, lead.name, { kind: 'retract', card: offer.id, note: 'Talking first' })).status, 202);
    const second = (await card(context, made.id, lead.name, { kind: 'offer', summary: 'Second' })).body;
    chat = (await api(context, `/threads/${made.id}/chat`)).body;
    const first = chat.cards.find((item) => item.id === offer.id);
    assert.ok(first, 'the retracted offer is still in the payload');
    assert.equal(first.replaced, undefined);
    assert.equal(first.retracted_note, 'Talking first');
    assert.equal(chat.pinned.find((item) => item.kind === 'offer').id, second.id);
  });
});

test('deferred validates, stays pinned and accepts only valid pull-backs', async () => {
  const bullets = [{ id: 'a', text: 'First' }, { id: 'b', text: 'Second' }];
  const base = { kind: 'deferred', mode: 'two-part', bullets };
  for (const mode of ['two-part', 'proof-of-concept']) assert.equal(validate('deferred', { ...base, mode, bullets: [] }, 'lead').ok, true);
  for (const bad of [{ ...base, mode: 'other' }, { ...base, extra: true }, { ...base, bullets: [bullets[0], { id: 'a', text: 'Other' }] }, { ...base, bullets: [bullets[0], { id: 'c', text: 'First' }] }]) assert.equal(validate('deferred', bad, 'lead').ok, false);
  assert.equal(validate('deferred', base, 'sub-lead').ok, false);
  await withContext(async (context) => {
    const made = await thread(context); const lead = made.sessions[0].name;
    const first = (await card(context, made.id, lead, base)).body;
    const second = (await card(context, made.id, lead, base)).body;
    const press = (id, value) => api(context, `/threads/${made.id}/cards/${id}/press`, { method: 'POST', body: { action: 'removed', value } });
    assert.equal((await press(first.id, 'First')).status, 404);
    assert.equal((await press(second.id, 'missing')).status, 400);
    const idea = (await card(context, made.id, lead, { kind: 'idea', bullets })).body;
    assert.equal((await press(idea.id, 'missing')).status, 400);
    const question = (await card(context, made.id, lead, { kind: 'question', fits: 'Fits', question: 'Q?', options: [{ id: 'a', label: 'A', consequence: 'A' }, { id: 'b', label: 'B', consequence: 'B' }], leaning: 'a', why: 'Why' })).body;
    assert.equal((await press(question.id, 'First')).status, 400);
    assert.equal((await press(second.id, 'First')).status, 202);
    assert.equal((await press(second.id, 'Second')).status, 202);
    let hub = new Hub({ stateDir: context.state }); let state = await hub.thread(made.id);
    assert.equal(state.cards.find((c) => c.id === second.id).answered, false);
    assert.ok(state.sessions[0].queue.some((m) => m.text === `[card ${second.id}] removed: First`));
    assert.equal(state.pinned.deferred.id, second.id);
    assert.equal((await card(context, made.id, lead, { kind: 'retract', card: second.id, note: 'Withdrawn' })).status, 202);
    assert.equal((await press(second.id, 'First')).status, 422);
    state = await hub.thread(made.id); assert.equal(state.pinned.deferred, undefined);
    const locked = (await card(context, made.id, lead, { ...base, locked: true })).body;
    assert.equal((await press(locked.id, 'First')).status, 422);
    context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const approval = (await card(context, made.id, lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } })).body;
    await api(context, `/threads/${made.id}/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } });
    state = await hub.thread(made.id); assert.equal(state.pinned.deferred.id, locked.id);
    assert.ok((await api(context, `/threads/${made.id}/chat`)).body.pinned.some((c) => c.id === locked.id));
  });
});

test('restart preserves the queued stub input and all card kinds', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const stub = (await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub', title: 'Follow-up', summary: 'Summary only', depends_on_parent: false, commits: ['1234567'],
    })).body;
    const made = (await api(context, `/threads/${stub.thread_id}/open`, { method: 'POST', body: {} })).body;
    const oldLead = made.sessions[0];
    const a = (await card(context, made.id, oldLead.name, { kind: 'deferred', mode: 'two-part', bullets: [] })).body;
    const b = (await card(context, made.id, oldLead.name, { kind: 'deferred', mode: 'two-part', bullets: [] })).body;
    const hub = new Hub({ stateDir: context.state });
    context.machine.sessions.get(oldLead.name).running = false;
    await hub.init();
    try {
      await hub.pollDead();
      const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
      const after = await hub.thread(made.id);
      const queue = after.sessions.find((s) => s.name === restarted.body.name).queue;
      const message = queue.find((m) => m.restart_context).text;
      const state = JSON.parse(message.replace(/^\[wc:context restart] Thread state:\n/, ''));
      assert.equal(state.stub_history, 'Summary only');
      assert.equal(state.first_message_unsent, true);
      assert.equal(state.stub_summary, undefined);
      assert.equal(queue.find((entry) => entry.follow?.kind === 'first').follow.text, 'Summary only');
      assert.equal(state.card_kinds[a.id], 'deferred');
      assert.equal(state.card_kinds[b.id], 'deferred');
      assert.doesNotMatch(message, /commits|cherry-pick/i);
    } finally { await hub.close(); }
  });
});

test('nonblocking system needs dismiss without notifying lead, including stale holds', async () => {
  await withContext(async (context) => {
    const made = await thread(context); const lead = made.sessions[0].name;
    const hub = new (require('../app/hub.js').Hub)({ stateDir: context.state });
    let t = await hub.thread(made.id);
    const add = title => require('../app/cards.js').addCard(t, { kind: 'needs', title, body: 'test' }, { system: true });
    const quiet = add('An agent stopped without reporting'); const ended = add('Session ended'); const stale = add('Permission needed'); const stopped = add('Session stuck at startup');
    t.sessions.push({ name: 'stopped-held', live: false, needs_open: true, needs_card: stopped.id, queue: [] }); await hub.save(t);
    for (const c of [quiet, ended, stale, stopped]) {
      assert.equal((await api(context, `/threads/${made.id}/cards/${c.id}/dismiss`, { method: 'POST', body: {} })).status, 200);
      t = await hub.thread(made.id); const saved = t.cards.find(x => x.id === c.id);
      assert.equal(saved.resolved_by, 'user'); assert.equal(saved.resolved_note, 'Dismissed');
      assert.ok(!(t.queues[lead] || []).some(q => q.text.includes(c.id)));
    }
  });
});

test('restart context carries recent peer messages after import cutoff and omits empty history', async () => {
  await withContext(async context => {
    const made = await thread(context); const hub = new Hub({ stateDir: context.state }); await hub.state.init();
    let current = await hub.thread(made.id); current.sessions[0].live = false;
    const message = { at: '2026-02-01T00:00:00Z', thread: 'other', title: 'Other', session: 'peer', direction: 'received', text: 'question', question: 'q' };
    current.imported = { at: '2026-01-01T00:00:00Z', history: [] }; current.peer_log = [{ ...message, at: '2025-01-01T00:00:00Z' }, message, { ...message, direction: 'limit' }]; await hub.save(current);
    context.machine.handoffReplies.running = { names: [] };
    let lead = await hub.restartLead(made.id); let state = JSON.parse(lead.queue[0].text.split('Thread state:\n')[1]);
    assert.deepEqual(state.cross_thread_messages, [message]);
    current = await hub.thread(made.id); current.sessions.find(s => s.name === lead.name).live = false; current.peer_log = []; await hub.save(current);
    lead = await hub.restartLead(made.id); state = JSON.parse(lead.queue[0].text.split('Thread state:\n')[1]); assert.equal(Object.hasOwn(state, 'cross_thread_messages'), false);
  });
});

test('stub additions validate and append only to unopened candidates', async () => {
  const base = { kind: 'stub', title: 'New work', summary: 'More detail', depends_on_parent: false };
  const targetId = 'a'.repeat(12);
  for (const value of [{ ...base, adds_to: targetId, depends_on_parent: true }, { ...base, adds_to: targetId, commits: [] }]) assert.equal(validate('stub', value).reason, "an addition can't depend on this thread's unmerged work; post your own stub");
  for (const value of [{ ...base, duplicate: false }, { ...base, adds_to: 'ABC' }, { ...base, adds_to: targetId, duplicate: 'yes' }]) assert.equal(validate('stub', value).ok, false);
  await withContext(async context => {
    const parent = await thread(context);
    const lead = parent.sessions[0].name;
    const created = await card(context, parent.id, lead, { ...base, title: 'Target', summary: 'Original context' });
    const id = created.body.thread_id;
    const hub = new Hub({ stateDir: context.state });
    const beforeCount = (await hub.state.allThreads()).length;
    const parentName = parent.title || parent.slug || parent.project.split('/').filter(Boolean).at(-1) || parent.id;
    const date = new Date().toISOString().slice(0, 10);
    for (const duplicate of [false, true]) {
      const result = await card(context, parent.id, lead, { ...base, adds_to: id, duplicate });
      assert.equal(result.status, 202); assert.equal(result.body.thread_id, id); assert.equal(result.body.target_title, 'Target');
    }
    assert.equal((await hub.thread(id)).context, `Original context\n\nAdded from "${parentName}" (${date}): More detail\n\nAlso came up in "${parentName}" (${date}): More detail`);
    const deliveryId = 'duplicate-note-retry';
    const payload = { thread_id: parent.id, session: lead, ...base, adds_to: id, duplicate: true, summary: 'Retry detail', delivery_id: deliveryId };
    const first = await machinePost(context, '/machine/cards', payload);
    const replay = await machinePost(context, '/machine/cards', payload);
    assert.equal(first.status, 202);
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.body, { ok: true, duplicate: true, id: deliveryId });
    assert.equal((await hub.thread(id)).context, `Original context\n\nAdded from "${parentName}" (${date}): More detail\n\nAlso came up in "${parentName}" (${date}): More detail\n\nAlso came up in "${parentName}" (${date}): Retry detail`);
    assert.equal((await hub.state.allThreads()).length, beforeCount);
    const append = require('../app/stub-append.js').append;
    const note = { title: 'Source idea', date: '2026-01-02', text: 'A distinct note', label: 'Added from', source: 'source-idea' };
    await append(hub, id, note);
    await append(hub, id, note);
    const appended = await hub.thread(id);
    assert.equal(appended.context.split('A distinct note').length - 1, 1);
    assert.deepEqual(appended.merged_from, ['source-idea']);
    await assert.rejects(append(hub, id, { ...note, source: 'other', text: 'sk-' + 'ABcde12345'.repeat(3) }), error => error.credential === true);
    assert.equal((await hub.thread(id)).context, appended.context);
    for (const invalid of [{ ...base, adds_to: id, depends_on_parent: true }, { ...base, adds_to: id, commits: [] }, { ...base, duplicate: true }]) assert.equal((await card(context, parent.id, lead, invalid)).status, 422);
    const targetFile = path.join(context.state, 'threads', `${id}.json`);
    for (const [change, reason] of [[{ project: '/elsewhere' }, 'no such stub'], [{ archived: true }, 'that stub is archived, handed off or finished'], [{ sessions: [{ role: 'lead' }] }, 'that stub has started; post your own stub']]) {
      const target = await hub.thread(id); const original = structuredClone(target);
      Object.assign(target, change); await fs.writeFile(targetFile, JSON.stringify(target));
      const count = (await hub.thread(parent.id)).cards.length;
      const result = await card(context, parent.id, lead, { ...base, adds_to: id });
      assert.equal(result.status, 422); assert.equal(result.body.detail, reason);
      assert.equal((await hub.thread(id)).context, original.context); assert.equal((await hub.thread(parent.id)).cards.length, count);
      await fs.writeFile(targetFile, JSON.stringify(original));
    }
  });
});

test('researcher lifecycle, shared workspace and transcript report', async () => {
  await withContext(async context => {
    await api(context, '/settings/preferences', { method: 'PUT', body: { shared_tools_repo: 'owner/tools', provider_orders: { researcher: ['gpt'] } } });
    const made = await thread(context);
    const lead = made.sessions[0];
    const sub = await startSublead(context, made, lead, 'research-sub');
    const worker = (await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'start', role: 'worker', attempt_id: 'research-worker' })).body.session;
    const start = (caller, id) => machinePost(context, '/machine/session', { calling_session: caller.name, action: 'start', role: 'researcher', attempt_id: id });
    assert.equal((await start(worker, 'denied-research')).status, 403);
    const a = await start(lead, 'lead-research');
    const b = await start(sub, 'sub-research');
    assert.equal(a.status, 200); assert.equal(b.status, 200);
    for (const session of [a.body.session, b.body.session]) {
      const call = context.machine.calls.find(x => x.path === '/v1/sessions' && x.body.name === session.name);
      assert.equal(call.body.worktree, made.worktree); assert.equal(call.body.branch, made.branch);
      assert.equal(call.body.shared_tools.repo, 'owner/tools');
    }
    assert.equal((await machinePost(context, '/machine/session', { calling_session: worker.name, action: 'stop', name: a.body.session.name })).status, 403);
    assert.equal((await machinePost(context, '/machine/session', { calling_session: sub.name, action: 'stop', name: b.body.session.name })).status, 200);
    await event(context, made.id, lead.name, 'turn-ended');
    context.machine.sessions.get(a.body.session.name).transcript = [
      { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Research findings.' }] } },
    ].map(row => JSON.stringify(row)).join('\n');
    await event(context, made.id, a.body.session.name, 'turn-ended');
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    const result = stored.cards.find(x => x.kind === 'result' && x.session === a.body.session.name);
    assert.equal(result.task, 'researcher'); assert.equal(result.outcome, 'done'); assert.equal(result.summary, 'Research findings.');
    await waitForSubmitted(context, lead.name);
    assert.equal(context.machine.sessions.get(lead.name).submits.at(-1), `[wc:from ${a.body.session.name}] result: Research findings.`);
    assert.equal((await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'stop', name: a.body.session.name })).status, 200);
  });
});

test('stopped lead reports route to current lead while stopped sub-lead routes only researcher', async () => {
  for (const starterRole of ['lead', 'sub-lead']) for (const role of ['researcher', 'reviewer', 'verifier']) {
    await withContext(async context => {
      const made = await createThread(context);
      const lead = made.sessions[0];
      const live = starterRole === 'lead' ? lead : await startSublead(context, made, lead, 'replacement-sub');
      const starter = role === 'reviewer' ? lead : live;
      const response = await machinePost(context, '/machine/session', { calling_session: starter.name, action: 'start', role, attempt_id: 'routing' });
      assert.equal(response.status, 200);
      const target = response.body.session;
      const hub = new Hub({ stateDir: context.state });
      const state = await hub.thread(made.id);
      state.sessions.push({ name: 'old-starter', role: starterRole, live: false, queue: [] });
      state.sessions.find(s => s.name === target.name).started_by = 'old-starter';
      await hub.save(state);
      await event(context, made.id, target.name, 'turn-ended', { 'last-assistant-message': 'Routed findings.' });
      const after = await hub.thread(made.id);
      const recipient = after.sessions.find(s => s.name === ((role === 'researcher' || starterRole === 'lead') ? live.name : 'old-starter'));
      assert.ok(recipient.queue.some(q => q.text === `[wc:from ${target.name}] result: Routed findings.`));
    });
  }
});

test('status reads cache archived branches and never read remote worktrees', async () => {
  const views = require('../app/views.js');
  const dir = await makeTemp('status-branch-');
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'config', 'user.email', 'test@example.com']);
  execFileSync('git', ['-C', dir, 'config', 'user.name', 'Test']);
  await fs.mkdir(path.join(dir, 'docs/plans/example'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/example/PLAN.md'), 'status: verifying\n');
  execFileSync('git', ['-C', dir, 'add', '.']);
  execFileSync('git', ['-C', dir, 'commit', '-qm', 'plan']);
  const base = { id: 'a', archived: true, branch: 'HEAD', slug: 'example', project: dir };
  assert.equal(await views.readStatus(base), 'verifying');
  assert.equal(await views.readStatus({ ...base, multi_repo: { primary: 'one', repos: [{ alias: 'one', path: dir }, { alias: 'two', path: '/missing' }] } }), 'verifying');
  let record = { ...base, slug: 'missing' }, saves = 0;
  const hub = { withThread: async (id, fn) => fn(), thread: async () => record, save: async () => { saves++; } };
  assert.equal(await views.currentStatus(hub, Object.freeze({ ...record })), null);
  assert.equal(record.last_status, '');
  assert.equal(await views.currentStatus(hub, Object.freeze({ ...record })), null);
  assert.equal(saves, 1);
  assert.equal(await views.readStatus({ ...base, worktree: '/missing', last_status: 'planning' }, { isRemote: true }), 'planning');
});

test('locked status reads update a mutable record from a frozen snapshot', async () => {
  const views = require('../app/views.js');
  const dir = await makeTemp('status-lock-');
  await fs.mkdir(path.join(dir, 'docs/plans/example'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/example/PLAN.md'), 'status: verifying\n');
  const record = { id: 'a', slug: 'example', worktree: dir, last_status: 'planning' };
  let saves = 0;
  const hub = { thread: async () => record, save: async () => { saves++; } };
  assert.equal(await views.readStatusLocked(hub, Object.freeze({ ...record })), 'verifying');
  assert.equal(record.last_status, 'verifying'); assert.equal(saves, 1);
});

test('chat refreshes changed status and hides progress superseded by done', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const worktree = await makeTemp('chat-plan-');
    await fs.mkdir(path.join(worktree, 'docs/plans/example'), { recursive: true });
    await fs.writeFile(path.join(worktree, 'docs/plans/example/PLAN.md'), 'status: verifying\n');
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const data = JSON.parse(await fs.readFile(file));
    const progress = { id: 'old-progress', kind: 'progress', created_at: '2020-01-01T00:00:00Z' };
    data.slug = 'example'; data.worktree = worktree; data.last_status = 'planning';
    data.cards.push(progress, { id: 'done', kind: 'done', created_at: '2021-01-01T00:00:00Z' });
    data.pinned.progress = progress;
    await fs.writeFile(file, JSON.stringify(data));
    const chat = (await api(context, `/threads/${made.id}/chat`)).body;
    assert.equal(chat.thread.status.key, 'done');
    assert.equal(chat.thread.status.plan_status, 'verifying');
    assert.equal(chat.pinned.some(c => c.kind === 'progress'), false);
    assert.equal(JSON.parse(await fs.readFile(file)).last_status, 'verifying');
  });
});

test('remote status reads use cached status without touching the local worktree', async () => {
  const views = require('../app/views.js');
  const thread = Object.freeze({ id: 'remote', machine: 'other', slug: 'example', worktree: '/not-local', last_status: 'verifying' });
  const hub = { state: { machines: async () => ({}), resolveMachine: async () => null }, withThread: () => { throw new Error('remote status should not lock'); } };
  const original = fs.readFile;
  fs.readFile = async () => { throw new Error('local read'); };
  try {
    assert.equal(await views.readStatus(thread, { isRemote: true }), 'verifying');
    assert.equal(await views.currentStatus(hub, thread), 'verifying');
    assert.equal(await views.readStatusLocked(hub, thread), 'verifying');
  } finally { fs.readFile = original; }
});

test('verification on remote thread uses cached status instead of local plan', async () => {
  await withContext(async context => {
    const made = await thread(context), file = path.join(context.state, 'threads', `${made.id}.json`);
    const t = JSON.parse(await fs.readFile(file, 'utf8'));
    const worktree = path.join(context.state, 'remote-worktree');
    await fs.mkdir(path.join(worktree, 'docs/plans/feature'), { recursive: true });
    await fs.writeFile(path.join(worktree, 'docs/plans/feature/PLAN.md'), 'status: verifying\n');
    Object.assign(t, { machine: 'remote', slug: 'feature', worktree, last_status: 'planning' });
    await fs.writeFile(file, JSON.stringify(t));
    const result = await api(context, `/threads/${made.id}/verification`, { method: 'PUT', body: { verification: 'quick' } });
    assert.equal(result.status, 200);
  });
});

test('shownPins hides stale progress and keeps newer progress on merged threads', async () => {
  await withContext(async context => {
    const made = await createThread(context), file = path.join(context.state, 'threads', `${made.id}.json`);
    const t = JSON.parse(await fs.readFile(file, 'utf8'));
    const stale = { kind: 'progress', id: 'stale', stage: 'build', created_at: '2026-01-01' };
    const newer = { ...stale, id: 'newer', created_at: '2026-01-04' };
    const url = 'https://github.com/o/r/pull/1';
    t.cards.push(stale, { kind: 'done', pr_url: url, created_at: '2026-01-02' }, { kind: 'merged', pr_url: url, created_at: '2026-01-03' });
    t.pinned.progress = stale;
    await fs.writeFile(file, JSON.stringify(t));
    let chat = await api(context, `/threads/${made.id}/chat`);
    assert.ok(!chat.body.pinned.some(c => c.kind === 'progress'));

    t.cards.push(newer);
    t.pinned.progress = newer;
    const { addCard } = require('../app/cards.js');
    addCard(t, { kind: 'merged', title: 'Merged', pr_url: url }, { system: true });
    assert.equal(t.pinned.progress, newer);
    await fs.writeFile(file, JSON.stringify(t));
    chat = await api(context, `/threads/${made.id}/chat`);
    assert.deepEqual(chat.body.pinned.filter(c => c.kind === 'progress').map(c => c.id), ['newer']);
  });
});

test('machine board requires a live ordinary lead and respects explicit placement', async () => {
  await withContext(async context => {
    const made = await thread(context), lead = made.sessions[0];
    const post = (action, calling_session = lead.name, group) => machinePost(context, '/machine/board', { action, calling_session, group });
    assert.deepEqual(await post('bad'), { status: 400, body: { error: 'unsupported board action' } });
    assert.deepEqual(await post('groups', 'unknown'), { status: 403, body: { error: 'only a thread lead may do that' } });
    const group = (await api(context, '/boards/groups', { method: 'POST', body: { project: made.project, name: 'Topic' } })).body.group;
    assert.deepEqual((await post('groups')).body, { ok: true, groups: [group], group: null, group_explicit: false, can_auto_place: true });
    assert.equal((await post('place', lead.name, 'Topic')).body.placed, true);
    assert.equal((await post('place', lead.name, 'Topic')).body.reason, 'already-set');
    await api(context, `/boards/items/${made.id}`, { method: 'PUT', body: { project: made.project, group: null } });
    assert.equal((await post('place', lead.name, 'Topic')).body.reason, 'already-set');
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const mutate = async fn => { const t = JSON.parse(await fs.readFile(file, 'utf8')); fn(t); await fs.writeFile(file, JSON.stringify(t)); };
    for (const change of [t => { t.sessions[0].role = 'worker'; }, t => { t.sessions[0].live = false; }, t => { t.archived = true; }, t => { t.assistant = true; }]) {
      await mutate(t => { t.sessions[0].role = 'lead'; t.sessions[0].live = true; t.archived = false; delete t.assistant; change(t); });
      assert.deepEqual(await post('groups'), { status: 403, body: { error: 'only a thread lead may do that' } });
    }
  });
});

async function midTurnFixture(context, response = { ok: true, turn_end_seq: 7 }) {
  const made = await thread(context);
  const hub = new Hub({ stateDir: context.state });
  const stored = await hub.thread(made.id);
  const lead = stored.sessions[0];
  lead.ready = true; lead.turn_ended = false;
  lead._lead_input_enrollment = { id: 'e1', session: lead.name, state: 'committed', protocol: 1 };
  lead.queue = [{ text: 'Steer.', source: 'user', at: 'first' }, { text: 'Later.', source: 'user', at: 'second' }];
  stored.queues[lead.name] = lead.queue;
  await hub.save(stored);
  const calls = [];
  hub.call = async (...args) => {
    if (args[1].startsWith('/v1/lead-input/') && args[2] === 'GET') {
      return { protocol: 1, enrolled: true, pane_generation: 1, session_instance: 'inst-1', account: lead.account, turn_id: 'turn-1' };
    }
    calls.push(args);
    if (args[1].endsWith('/lead-input/' + encodeURIComponent(lead.name) + '/submit')) {
      const custom = typeof response === 'function' ? response(...args) : response;
      return { disposition: 'accepted', turn_id: 'turn-1', turn_state: 'active', ...custom };
    }
    return typeof response === 'function' ? response(...args) : response;
  };
  return { hub, made, lead, calls };
}

test('mid-turn submit carries its flag and normal delivery omits it', async () => {
  await withContext(async (context) => {
    const { hub, made, lead, calls } = await midTurnFixture(context);
    assert.equal(await hub.sendNow(made.id, 'first'), true);
    assert.equal(calls[0][3].intent, 'send_now');
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', turn_end_seq: 8 });
    await waitForHubEffect(() => calls.length >= 2, 'ordinary submit after turn end');
    assert.equal(calls.length, 2);
    assert.equal(calls[1][3].intent, 'ordinary');
  });
});

test('stale turn end preserves updates and holds queued work until a newer end', async () => {
  await withContext(async (context) => {
    const { hub, made, lead, calls } = await midTurnFixture(context);
    let stored = await hub.thread(made.id);
    stored.cards.push({ kind: 'needs', title: "The lead's turn failed", answered: false });
    await hub.save(stored);
    await hub.sendNow(made.id, 'first');
    const reading = { account: lead.account, at: new Date().toISOString(), five_hour: 12, week: 20 };
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', turn_end_seq: 7, context_tokens: 123, cli_session_id: 'cli-new', codex_thread_id: 'thread-new', agy_conversation_id: 'agy-new', reading });
    stored = await hub.thread(made.id);
    const target = stored.sessions[0];
    assert.equal(target.turn_ended, false);
    assert.equal(target.context_tokens, 123);
    assert.equal(target.cli_session_id, 'cli-new'); assert.equal(target.codex_thread_id, 'thread-new'); assert.equal(target.agy_conversation_id, 'agy-new');
    assert.equal(stored.cards[0].answered, true);
    assert.equal((await require('../app/usage.js').readings(hub))[lead.account].five_hour, 12);
    assert.deepEqual(target.queue.map(x => x.text), ['Later.']); assert.equal(calls.length, 1);
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', turn_end_seq: 8 });
    await waitForHubEffect(async () => {
      const current = await hub.thread(made.id);
      return calls.length >= 2 && !current.sessions[0].queue.length;
    }, 'ordinary submit settlement after turn end');
    assert.equal(calls.length, 2); assert.equal(withoutAppTrailer(calls[1][3].text), 'Later.');
    // Report-producing sessions still route their report on a stale completion.
    const reviewer = await hub.withThread(made.id, async () => {
      const current = await hub.thread(made.id);
      const added = { ...current.sessions[0], name: 'reviewer-stale', role: 'reviewer', started_by: lead.name, min_turn_end_seq: 7, turn_ended: false, queue: [], finished: false };
      current.sessions.push(added);
      await hub.save(current);
      return added;
    });
    await hub.event({ thread_id: made.id, session: reviewer.name, type: 'turn-ended', turn_end_seq: 7, 'last-assistant-message': 'Review complete.' });
    stored = await hub.thread(made.id);
    assert.equal(stored.sessions.find(x => x.name === reviewer.name).turn_ended, false);
    assert.ok(stored.cards.some(x => x.kind === 'result' && x.summary === 'Review complete.'));
    assert.ok(stored.sessions[0].queue.some(x => x.text.includes('Review complete.')));
  });
});

test('duplicate mid-turn acknowledgement after lost response retains sequence guard', async () => {
  await withContext(async (context) => {
    let attempt = 0;
    const { hub, made, lead, calls } = await midTurnFixture(context, () => { if (++attempt === 1) throw new Error('lost response'); return { ok: true, duplicate: true, turn_end_seq: 7 }; });
    assert.equal(await hub.sendNow(made.id, 'first'), false);
    assert.equal(await hub.sendNow(made.id, 'first'), true);
    assert.equal(calls[0][3].submit_id, calls[1][3].submit_id);
    assert.equal((await hub.thread(made.id)).sessions[0].min_turn_end_seq, 7);
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', turn_end_seq: 7 });
    const target = (await hub.thread(made.id)).sessions[0];
    assert.equal(target.turn_ended, false); assert.deepEqual(target.queue.map(x => x.text), ['Later.']); assert.equal(calls.length, 2);
  });
});

test('stale unstructured turn failure queues a carry-on without ending the active turn', async () => {
  await withContext(async (context) => {
    const { hub, made, lead, calls } = await midTurnFixture(context);
    await hub.sendNow(made.id, 'first');
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-failed', turn_end_seq: 6, error: 'oops' });
    const stored = await hub.thread(made.id);
    assert.equal(stored.sessions[0].turn_ended, false);
    assert.deepEqual(stored.sessions[0].queue.map(x => x.text), ['Later.', '[wc:from app] Your turn failed before it finished. Carry on from where you stopped.']);
    assert.equal(stored.sessions[0]._stall, undefined);
    assert.equal(stored.cards.some(card => card.kind === 'needs'), false);
    assert.equal(calls.length, 1);
  });
});

test('stale limit events retain readings without ending or continuing the active turn', async () => {
  for (const type of ['limit-hit', 'turn-ended']) for (const future of [true, false]) {
    await withContext(async (context) => {
      const { hub, made, lead, calls } = await midTurnFixture(context);
      await hub.sendNow(made.id, 'first');
      const limit = new Date(Date.now() + (future ? 3600000 : -3600000)).toISOString();
      const reading = { account: lead.account, at: new Date().toISOString(), five_hour: 33, week: 44, limited_until: limit };
      await hub.event({ thread_id: made.id, session: lead.name, type, turn_end_seq: 7, reading, ...(type === 'limit-hit' ? { limited_until: limit } : {}) });
      const target = (await hub.thread(made.id)).sessions[0];
      assert.equal(target.turn_ended, false); assert.equal(target.limited_until, future ? limit : undefined);
      assert.deepEqual(target.queue.map(x => x.text), ['Later.']);
      assert.equal(calls.filter(call => call[1].endsWith('/submit')).length, 1);
      assert.equal((await require('../app/usage.js').readings(hub))[lead.account].five_hour, 33);
    });
  }
});

test('message identities and take-back HTTP preserve state and legacy entries', async () => {
  await withContext(async c => {
    const made = await thread(c);
    assert.deepEqual((await api(c, `/threads/${made.id}/chat`)).body.taken_back, []);
    const a = await api(c, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'first' } });
    const b = await api(c, `/threads/${made.id}/messages`, { method: 'POST', body: { text: '(from aside 1 on: "quote")' } });
    assert.equal(a.status, 202); assert.equal(a.body.queued, true); assert.equal(b.status, 202); assert.equal(b.body.queued, true); assert.equal(typeof a.body.id, 'string'); assert.equal(typeof a.body.at, 'string'); assert.notEqual(a.body.id, b.body.id);
    const before = (await api(c, `/threads/${made.id}/chat`)).body.thread;
    const result = await api(c, `/threads/${made.id}/take-back`, { method: 'POST', body: { id: b.body.id } });
    assert.deepEqual(result.body, { taken_back: true, text: '(from aside 1 on: "quote")' }); assert.equal(result.status, 200);
    const after = (await api(c, `/threads/${made.id}/chat`)).body;
    assert.equal(after.thread.user_at, before.user_at); assert.deepEqual(after.thread.sent, before.sent);
    assert.deepEqual(Object.keys(after.taken_back[0]).sort(), ['at', 'id', 'taken_back_at']);
    const file = path.join(c.state, 'threads', `${made.id}.json`);
    const record = JSON.parse(await fs.readFile(file, 'utf8'));
    const lead = record.sessions.find(s => s.queue.some(q => q.id === a.body.id));
    delete lead.queue.find(q => q.id === a.body.id).id;
    await fs.writeFile(file, JSON.stringify(record));
    const legacy = await api(c, `/threads/${made.id}/take-back`, { method: 'POST', body: { at: a.body.at } });
    assert.equal(legacy.status, 200); assert.deepEqual(legacy.body, { taken_back: true, text: 'first' });
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.deepEqual(saved.queues[lead.name], saved.sessions.find(s => s.name === lead.name).queue);
    assert.deepEqual(saved.taken_back.at(-1).id, null);
    assert.equal((await api(c, `/threads/${made.id}/take-back`, { method: 'POST', body: { id: a.body.id } })).status, 404);
    assert.equal((await api(c, `/threads/${made.id}/take-back`, { method: 'POST', body: {} })).status, 400);
  });
});

test('take-back eligibility, history cap and lead priority', async () => {
  const sessions = require('../app/sessions.js');
  const live = { name: 'live', role: 'lead', live: true, queue: [{ id: 'same', at: 'live', source: 'user', text: 'live' }] };
  const old = { name: 'old', role: 'lead', live: false, queue: [{ id: 'same', at: 'old', source: 'user', text: 'old' }, { at: 'legacy', source: 'user', text: 'legacy' }, ...['card', 'app', 'context', 'session'].map(source => ({ id: source, source, text: source })), { id: 'assistant', source: 'user', text: '[wc:assistant] hi' }] };
  const t = { sessions: [live, old], queues: {}, user_at: 'unchanged', sent: [], taken_back: Array.from({ length: 50 }, (_, i) => ({ id: String(i) })) };
  const h = { save: async () => {} };
  assert.equal((await sessions.takeBack(h, t, { id: 'same' })).text, 'live');
  assert.equal((await sessions.takeBack(h, t, { id: 'same' })).text, 'old');
  assert.equal((await sessions.takeBack(h, t, { at: 'legacy' })).text, 'legacy');
  assert.equal(t.taken_back.length, 50); assert.equal(t.taken_back.at(-1).id, null); assert.deepEqual(t.queues.old, old.queue); assert.equal(t.user_at, 'unchanged'); assert.deepEqual(t.sent, []);
  for (const id of ['card', 'app', 'context', 'session', 'assistant', 'missing']) await assert.rejects(sessions.takeBack(h, t, { id }), { status: 404 });
  t.archived = true; await assert.rejects(sessions.takeBack(h, t, { id: 'missing' }), { status: 409 });
});

test('queue head cleanup skips an expired consultation and obsolete auto-group before a user message', async () => {
  const sessions = require('../app/sessions.js'); const settings = require('../app/settings.js');
  const original = settings.load; settings.load = async () => ({ style_version: 0 });
  try {
    const lead = { name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, queue: [
      { source: 'consultation', request_id: 'expired', deadline: Date.now() - 1, text: 'Expired.' },
      { source: 'app', auto_group: true, text: 'Obsolete.' },
      { source: 'user', text: 'Keep me.' },
    ] };
    const thread = { id: 'queue-cleanup', machine: 'hub', project: '/tmp/project', project_lead: true, sessions: [lead], queues: { lead: lead.queue }, cards: [{ kind: 'question' }], sent: [] };
    const calls = []; const saves = [];
    const hub = { state: { settings: async () => ({ project_leads: 'on' }) }, consultations: new Map([['expired', {}]]), save: async () => saves.push(lead.queue.map(entry => entry.text)), call: async (...args) => { calls.push(args); return {}; }, appendSent: async () => {} };
    assert.equal(await sessions.deliver(hub, thread, lead), true);
    assert.deepEqual(calls.map(args => args[3].text), ['Keep me.']);
    assert.deepEqual(saves[0], ['Keep me.']);
    assert.deepEqual(thread.queues.lead, []);
  } finally { settings.load = original; }
});

test('submit failures retain uncertainty except an initial refused connection', async () => {
  const sessions = require('../app/sessions.js'); const settings = require('../app/settings.js');
  const original = settings.load; settings.load = async () => ({ style_version: 0 });
  try {
    for (const [error, prior, expected] of [[Object.assign(new Error('server'), { status: 500 }), false, true], [Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }), false, false], [Object.assign(new Error('refused'), { cause: { code: 'ECONNREFUSED' } }), true, true]]) {
      const lead = { name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, queue: [{ id: 'i', at: 'a', text: 'x', source: 'user', ...(prior ? { submit_id: 'prior' } : {}) }] };
      const t = { sessions: [lead], queues: {}, sent: [] }; const h = { save: async () => {}, call: async () => { throw error; } };
      await sessions.deliver(h, t, lead); assert.equal(Boolean(lead.queue[0].submit_id), expected);
      if (expected) await assert.rejects(sessions.takeBack(h, t, { id: 'i' }), { status: 409 });
      else assert.equal((await sessions.takeBack(h, t, { id: 'i' })).text, 'x');
    }
  } finally { settings.load = original; }
});


test('take-back HTTP refuses frozen, archived, ineligible and uncertain entries', async () => {
  await withContext(async c => {
    const made = await thread(c);
    const file = path.join(c.state, 'threads', `${made.id}.json`);
    const record = JSON.parse(await fs.readFile(file, 'utf8'));
    const lead = record.sessions[0];
    lead.queue = ['card', 'app', 'context'].map(source => ({ id: source, at: source, source, text: source }));
    lead.queue.push({ id: 'assistant', at: 'assistant', source: 'user', text: '[wc:assistant] hello' }, { id: 'uncertain', at: 'uncertain', source: 'user', text: 'x', submit_id: 'submit' }, { id: 'eligible', at: 'eligible', source: 'user', text: 'waiting' });
    record.queues[lead.name] = lead.queue;
    await fs.writeFile(file, JSON.stringify(record));
    const take = id => api(c, `/threads/${made.id}/take-back`, { method: 'POST', body: { id } });
    for (const id of ['card', 'app', 'context', 'assistant', 'missing']) assert.equal((await take(id)).status, 404);
    assert.equal((await take('uncertain')).status, 409);
    record.archived = true; await fs.writeFile(file, JSON.stringify(record));
    assert.equal((await take('eligible')).status, 409);
    record.archived = false; record.handed_off = { at: 'now' }; await fs.writeFile(file, JSON.stringify(record));
    assert.equal((await take('eligible')).status, 409);
  });
});


test('replayed machine needs keep one card and one notice, and stuck agents give none', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const hub = new Hub({ stateDir: context.state });
    await require('../app/settings.js').update(hub, s => { s.assistant = 'on'; });
    await card(context, made.id, lead.name, { kind: 'needs', title: 'Ordinary need', body: 'Please help' });
    const payload = { delivery_id: 'needs-replay', notification_type: 'permission_prompt' };
    await event(context, made.id, lead.name, 'prompt', payload);
    await event(context, made.id, lead.name, 'stuck', { note: 'startup' });
    const history = (await hub.thread(made.id))._assistant_notices;
    assert.deepEqual(history.map(n => n.text), ['Ordinary need', 'Permission needed']);
    await event(context, made.id, lead.name, 'prompt', payload);
    assert.deepEqual((await hub.thread(made.id))._assistant_notices, history);
    let stored = await hub.thread(made.id);
    assert.equal(stored.cards.filter(c => c.reason === 'permission_prompt').length, 1);
    stored.sessions.push({ name: 'quiet-worker', role: 'worker', live: true, started_by: 'missing', owes_reply: true, queue: [], quiet_stage: 2 });
    await hub.save(stored);
    await require('../app/quiet.js').checkQuiet(hub);
    stored = await hub.thread(made.id);
    assert.equal(stored.sessions.at(-1)._stall.reason, 'quiet');
    assert.equal(stored.sessions[0]._stall.reason, 'startup');
    assert.equal(stored.cards.length, 2);
    assert.deepEqual(stored._assistant_notices.map(n => n.text), ['Ordinary need', 'Permission needed']);
  });
});


test('ordinary lead cards queue while a sub-lead is live, replay after stop and refuse new sends', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sub = await startSublead(context, made, lead, 'helper-recovery');
    const worker = await machinePost(context, '/machine/session', {
      calling_session: sub.name, action: 'start', role: 'worker', attempt_id: 'helper-late-result',
    });
    assert.equal(worker.status, 200);
    const reader = new Hub({ stateDir: context.state });
    const original = await reader.thread(made.id);
    const target = original.sessions.find(session => session.name === sub.name);
    const launch = { session_instance: 'exact-helper-instance', pane_generation: 1 };
    Object.assign(target, launch, { ready: true, turn_ended: false });
    Object.assign(context.machine.sessions.get(sub.name), launch, { managed: true });
    await reader.save(original);
    const post = (text, delivery_id) => machinePost(context, '/machine/cards', {
      thread_id: made.id, session: lead.name, kind: 'message', to: sub.name, text, delivery_id,
    });
    assert.equal((await post('Queued before stop', 'helper-card-before')).status, 202);
    const queued = await reader.thread(made.id);
    assert.equal(queued.sessions.find(session => session.name === sub.name).queue.length, 1);

    const stop = () => machinePost(context, '/machine/session', { calling_session: lead.name, action: 'stop', name: sub.name });
    assert.deepEqual((await stop()).body, { ok: true });
    assert.deepEqual((await stop()).body, { ok: true });
    const replay = await post('Queued before stop', 'helper-card-before');
    assert.equal(replay.status, 200);
    assert.equal(replay.body.duplicate, true);
    const refused = await post('Too late', 'helper-card-after');
    assert.equal(refused.status, 409);
    assert.ok(JSON.stringify(refused.body).includes(sub.name));
    const after = await reader.thread(made.id);
    assert.equal(after.sessions.find(session => session.name === sub.name).queue.length, 0);
    assert.ok(!after.cards.some(item => item.id === 'helper-card-after' || ['queue_stalled', 'sessions_ended'].includes(item.reason)));
    const read = calling_session => machinePost(context, '/machine/session', { calling_session, action: 'recovery-read', name: sub.name });
    assert.equal((await read(sub.name)).status, 403);
    const recovered = await read(lead.name);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.items.length, 1);
    assert.deepEqual(recovered.body.items.map(({ from, card, delivery }) => ({ from, card, delivery })),
      [{ from: lead.name, card: 'helper-card-before', delivery: 'undelivered' }]);
    for (const endpoint of ['/threads', `/threads/${made.id}/chat`]) {
      const publicView = await api(context, endpoint);
      assert.equal(publicView.status, 200);
      assert.ok(!JSON.stringify(publicView.body).includes(recovered.body.revision));
      assert.ok(!JSON.stringify(publicView.body).includes('helper_recovery_notice'));
      assert.ok(!JSON.stringify(publicView.body).includes('_helper_recovery'));
    }
    const result = await card(context, made.id, worker.body.session.name, {
      kind: 'result', task: 'T1', outcome: 'done', summary: 'Saved worker report',
    });
    assert.equal(result.status, 202);
    const late = await reader.thread(made.id);
    assert.equal(late.cards.find(item => item.id === result.body.id).summary, 'Saved worker report');
    assert.deepEqual(late.sessions.find(item => item.name === sub.name).queue, []);
    assert.equal((await read(lead.name)).body.items.at(-1).card, result.body.id);
  });
});

test('a non-lead recovery owner settles using its question forwarded by the active lead', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sub = await startSublead(context, made, lead, 'escalation-owner');
    const start = await machinePost(context, '/machine/session', {
      calling_session: sub.name, action: 'start', role: 'worker', attempt_id: 'escalation-worker',
    });
    assert.equal(start.status, 200);
    const worker = start.body.session;
    const hub = new Hub({ stateDir: context.state });
    const saved = await hub.thread(made.id);
    const target = saved.sessions.find(session => session.name === worker.name);
    const launch = { session_instance: 'escalation-original', pane_generation: 1 };
    Object.assign(target, launch, { ready: true, turn_ended: false });
    Object.assign(context.machine.sessions.get(worker.name), launch, { managed: true });
    await hub.save(saved);
    assert.equal((await card(context, made.id, sub.name, { kind: 'message', to: worker.name, text: 'Private task' })).status, 202);
    const command = (caller, input) => machinePost(context, '/machine/session', {
      calling_session: caller.name, name: worker.name, ...input,
    });
    assert.equal((await command(sub, { action: 'stop' })).status, 200);
    const read = await command(sub, { action: 'recovery-read' });
    assert.equal(read.status, 200);
    assert.equal((await command(lead, { action: 'recovery-read' })).status, 403);
    const referral = text => card(context, made.id, sub.name, { kind: 'message', to: lead.name, text, asks: true });
    const relevant = await referral(`Should we continue the work left by ${worker.name}?`);
    const unrelated = await referral('Should we continue a different task?');
    const question = {
      kind: 'question', fits: 'Continue the work', question: 'Should we continue the task?',
      options: [{ id: 'yes', label: 'Continue', consequence: 'Resume the task' },
        { id: 'no', label: 'Stop', consequence: 'Close the task' }],
      leaning: 'yes', why: 'The task still applies',
    };
    assert.ok((await card(context, made.id, sub.name, { ...question, passes_on: relevant.body.id })).status >= 400);
    const ask = async (threadId, author, fields = {}) => {
      const answer = await card(context, threadId, author.name, { ...question, ...fields });
      assert.equal(answer.status, 202, JSON.stringify(answer.body));
      return answer.body.id;
    };
    const other = await createThread(context);
    const unrelatedId = await ask(made.id, lead, { passes_on: unrelated.body.id });
    const unlinked = await ask(made.id, lead);
    const crossThread = await ask(other.id, other.sessions[0]);
    const closed = await ask(made.id, lead, { passes_on: relevant.body.id });
    const pressed = await api(context, `/threads/${made.id}/cards/${closed}/press`, {
      method: 'POST', body: { action: 'picked', value: 'yes' },
    });
    assert.equal(pressed.status, 202);
    const linked = await ask(made.id, lead, { passes_on: relevant.body.id });
    const settle = (decision, revision = read.body.revision) => command(sub, {
      action: 'recovery-settle', item: read.body.items[0].id, revision,
      disposition: 'escalation', reason: 'User must decide whether to continue', decision,
    });
    for (const invalid of [unlinked, unrelatedId, crossThread, closed, relevant.body.id, 'missing-card']) {
      assert.equal((await settle(invalid)).status, 409);
    }
    assert.equal((await settle(linked, 'stale-owner-revision')).status, 409);
    const accepted = await settle(linked);
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(accepted.body.decision, linked);
    assert.deepEqual((await settle(linked)).body, accepted.body);
    const restarted = new Hub({ stateDir: context.state });
    const after = await restarted.sessionRequest({ action: 'recovery-read', name: worker.name,
      calling_session: sub.name }, async () => made.machine);
    assert.deepEqual(after.items[0].outcome.receipt, accepted.body);
    assert.equal(after.items[0].outcome.actor.instance, null);
    const publicView = await api(context, `/threads/${made.id}/chat`);
    assert.equal(publicView.status, 200);
    assert.ok(!JSON.stringify(publicView.body).includes(read.body.revision));
  });
});

test('wc recovery routes validate and carry settlement arguments', () => {
  const { sessionRequest } = require('../app/wc.js');
  assert.deepEqual(sessionRequest('recovery', ['read', 'ended']), { path: '/session', body: { action: 'recovery-read', name: 'ended' } });
  const args = ['settle', 'ended', '--item', 'ID', '--revision', 'REV', '--disposition', 'handoff', '--reason', 'Task still needed',
    '--replacement', 'new-worker', '--attempt', 'new-attempt', '--context', 'Check the committed report'];
  assert.deepEqual(sessionRequest('recovery', args).body, {
    action: 'recovery-settle', name: 'ended', item: 'ID', revision: 'REV', disposition: 'handoff', reason: 'Task still needed',
    replacement: 'new-worker', attempt: 'new-attempt', context: 'Check the committed report',
  });
  assert.throws(() => sessionRequest('recovery', args.slice(0, -2)), /usage/);
});
