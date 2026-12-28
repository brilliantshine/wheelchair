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

test('accepts a valid card for its own lead', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const result = await card(context, made.id, lead.name, {
      kind: 'offer',
      summary: 'A short summary.',
    });
    assert.equal(result.status, 202);
    assert.equal(result.body.kind, 'offer');
  });
});

test('validates progress stages and their counts', () => {
  const base = { machines: [], choice_waiting: false };
  const build = { ...base, done: 1, total: 2 };
  const review = { ...base, stage: 'review', pass: 2, phase: 'checking' };
  for (const stage of ['review', 'verify']) {
    for (const phase of ['checking', 'fixing', 'clean']) {
      const counts = phase === 'fixing' ? { found: 2, fixed: 1 } : {};
      assert.equal(validate('progress', { ...review, stage, phase, ...counts }).ok, true);
    }
  }
  assert.equal(validate('progress', build).ok, true);
  assert.equal(validate('progress', { ...review, phase: 'clean', found: 2, fixed: 2 }).ok, true);
  const invalid = [
    [{ ...build, stage: 'foo' }, 'stage'],
    [{ ...review, pass: undefined }, 'pass'],
    [{ ...review, pass: 0 }, 'pass'],
    [{ ...review, done: 0 }, 'done'],
    [{ ...review, phase: 'fixing', fixed: 0 }, 'found'],
    [{ ...review, found: 1 }, 'found'],
    [{ ...build, pass: 1 }, 'pass'],
    [{ ...review, phase: 'clean', found: 1 }, 'fixed'],
    [{ ...review, stage: 'verify', phase: 'clean', found: 0, fixed: 0 }, 'found'],
  ];
  for (const [value, field] of invalid) assert.equal(validate('progress', value).reason, `invalid or missing field: ${field}`);
  for (const counts of [{ found: 1, fixed: 2 }, { found: 0, fixed: 0 }, { found: 1, fixed: -1 }]) {
    assert.equal(validate('progress', { ...review, phase: 'fixing', ...counts }).reason, 'progress counts are invalid');
  }
  assert.equal(validate('progress', { ...review, phase: 'clean', found: 2, fixed: 1 }).reason, 'progress counts are invalid');
});

test('verification gaps validate phases, counts, outcomes and limits', () => {
  const gap = { id: 'G1', summary: 'Issue', detail: 'Evidence\nmore', outcome: 'deferred' };
  const base = { stage: 'verify', pass: 1, phase: 'fixing', found: 1, fixed: 0, machines: [], choice_waiting: false, gaps: [gap] };
  const check = (value) => validate('progress', value);
  assert.equal(check(base).ok, true); // all deferred
  for (const value of [{ ...base, stage: 'build', done: 0, total: 1, pass: undefined, phase: undefined, found: undefined, fixed: undefined }, { ...base, stage: 'review' }, { ...base, phase: 'checking', found: undefined, fixed: undefined }]) assert.equal(check(value).ok, false);
  for (const counts of [{ found: 2, fixed: 0 }, { found: 1, fixed: 1 }]) assert.equal(check({ ...base, ...counts }).reason, 'progress counts are invalid');
  for (const outcome of ['fixing', 'waiting']) assert.equal(check({ ...base, phase: 'clean', found: undefined, fixed: undefined, gaps: [{ ...gap, outcome }] }).ok, false);
  for (const outcome of ['rare', 'deferred']) assert.equal(check({ ...base, phase: 'clean', found: undefined, fixed: undefined, gaps: [{ ...gap, outcome }] }).ok, true);
  const fifty = Array.from({ length: 50 }, (_, i) => ({ ...gap, id: String(i), summary: 's'.repeat(200), detail: 'd'.repeat(1200) }));
  assert.equal(check({ ...base, found: 50, gaps: fifty }).ok, true);
  const bad = [[...fifty, { ...gap, id: 'extra' }], [gap, gap], [{ ...gap, summary: 'x'.repeat(201) }], [{ ...gap, summary: 'a\nb' }], [{ ...gap, detail: 'x'.repeat(1201) }], [{ ...gap, outcome: 'unknown' }], [{ ...gap, extra: true }]];
  for (const gaps of bad) assert.equal(check({ ...base, gaps }).reason, 'invalid or missing field: gaps');
});

test('verification gaps persist in storage and chat snapshot', async () => {
  await withContext(async (context) => {
    const made = await thread(context), lead = made.sessions[0];
    const gaps = [{ id: 'G1', summary: 'Problem', detail: 'Checker text', outcome: 'fixed' }];
    const posted = await card(context, made.id, lead.name, { kind: 'progress', stage: 'verify', pass: 1, phase: 'fixing', found: 1, fixed: 1, machines: [], choice_waiting: false, gaps });
    assert.equal(posted.status, 202);
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'));
    assert.deepEqual(stored.cards.find(item => item.id === posted.body.id).gaps, gaps);
    assert.deepEqual((await api(context, `/threads/${made.id}/chat`)).body.cards.find(item => item.id === posted.body.id).gaps, gaps);
  });
});

test('verification gaps retain the last card of each sequence in chat and compact rows', async () => {
  await withContext(async (context) => {
    const made = await thread(context), lead = made.sessions[0];
    const post = async (value) => { const r = await card(context, made.id, lead.name, { kind: 'progress', machines: [], choice_waiting: false, ...value }); assert.equal(r.status, 202); return r.body.id; };
    const build = { stage: 'build', done: 0, total: 1 };
    const gap = (summary) => [{ id: 'G1', summary, detail: 'Evidence', outcome: 'fixing' }];
    const fixing = (summary) => ({ stage: 'verify', pass: 1, phase: 'fixing', found: 1, fixed: 0, gaps: gap(summary) });
    const review = await post({ stage: 'review', pass: 1, phase: 'checking' });
    const build1 = await post(build);
    const early = await post(fixing('Early'));
    const pass1 = await post(fixing('First'));
    const build2 = await post(build);
    const passAgain = await post(fixing('Second sequence'));
    const checking = await post({ stage: 'verify', pass: 2, phase: 'checking' });
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'));
    assert.equal(stored.cards.find(c => c.id === early).replaced, true);
    assert.deepEqual(stored.cards.find(c => c.id === early).gaps, gap('Early'));
    const result = (await api(context, `/threads/${made.id}/chat`)).body;
    const compact = require('../app/compact.js').projectChat(result, { mode: 'latest', pending: [], pendingAt: [] });
    const ids = result.cards.map(c => c.id), rows = compact.page.rows.map(row => row.card_id);
    for (const id of [pass1, passAgain, checking]) { assert.ok(ids.includes(id)); assert.ok(rows.includes(id)); }
    for (const id of [review, build1, build2, early]) { assert.ok(!ids.includes(id)); assert.ok(!rows.includes(id)); }
    assert.equal(result.pinned.find(c => c.kind === 'progress').id, checking);
  });
});

test('progress tasks validate their shape and counts', () => {
  const task = { id: 'T1', title: 'First', status: 'done' };
  const build = { kind: 'progress', stage: 'build', done: 1, total: 1, machines: [], choice_waiting: false, tasks: [task] };
  assert.equal(validate('progress', build).ok, true);
  for (const stage of ['review', 'verify']) {
    assert.equal(validate('progress', { kind: 'progress', stage, pass: 1, phase: 'checking', machines: [], choice_waiting: false, tasks: [task] }).reason, 'invalid or missing field: tasks');
  }
  const bad = [[], Array.from({ length: 101 }, (_, i) => ({ ...task, id: String(i) })),
    [{ ...task, status: 'running' }], [task, task], [{ ...task, title: 'two\nlines' }],
    [{ ...task, title: 'two\u2028lines' }], [{ ...task, extra: 1 }], [{ ...task, id: '' }],
    [{ ...task, id: 'x'.repeat(41) }], [{ ...task, title: 'x'.repeat(201) }], [{ id: 'T1', title: 'Missing status' }]];
  for (const tasks of bad) assert.equal(validate('progress', { ...build, tasks }).reason, 'invalid or missing field: tasks');
  assert.equal(validate('progress', { ...build, total: 2 }).reason, 'progress counts are invalid');
  assert.equal(validate('progress', { ...build, done: 0 }).reason, 'progress counts are invalid');
});

test('progress tasks persist in storage and chat, and omitted tasks remain absent', async () => {
  await withContext(async (context) => {
    const made = await thread(context), lead = made.sessions[0];
    const tasks = ['done', 'in_progress', 'pending', 'blocked'].map((status, i) => ({ id: `T${i}`, title: `Task ${i}`, status }));
    const posted = await card(context, made.id, lead.name, { kind: 'progress', stage: 'build', done: 1, total: 4, machines: ['hub'], choice_waiting: false, tasks });
    assert.equal(posted.status, 202);
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'));
    assert.deepEqual(stored.cards.find((item) => item.id === posted.body.id).tasks, tasks);
    assert.deepEqual(stored.pinned.progress.tasks, tasks);
    const chat = (await api(context, `/threads/${made.id}/chat`)).body;
    assert.deepEqual(chat.cards.find((item) => item.id === posted.body.id).tasks, tasks);
    assert.deepEqual(chat.pinned.find((item) => item.kind === 'progress').tasks, tasks);
    const legacy = await card(context, made.id, lead.name, { kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false });
    assert.equal(legacy.status, 202);
    assert.equal(Object.hasOwn(legacy.body, 'tasks'), false);
    const after = (await api(context, `/threads/${made.id}/chat`)).body.pinned.find((item) => item.kind === 'progress');
    assert.equal(Object.hasOwn(after, 'tasks'), false);
    assert.equal(after.done, 0);
    assert.equal(after.total, 1);
  });
});

test('lead progress retains a live sub-lead snapshot, but replaces it without a live sub-lead', async () => {
  await withContext(async (context) => {
    const made = await thread(context), lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    const tasks = [{ id: 'T1', title: 'First', status: 'done' }, { id: 'T2', title: 'Second', status: 'pending' }];
    const post = (session, value) => card(context, made.id, session.name, { kind: 'progress', ...value });
    assert.equal((await post(sublead, { done: 1, total: 2, machines: ['worker'], tasks, choice_waiting: false })).status, 202);
    for (const choice_waiting of [true, false]) {
      assert.equal((await post(lead, { done: 0, total: 2, machines: ['lead'], choice_waiting })).status, 202);
      const pin = (await api(context, `/threads/${made.id}/chat`)).body.pinned.find((item) => item.kind === 'progress');
      assert.deepEqual({ done: pin.done, total: pin.total, machines: pin.machines, tasks: pin.tasks, choice_waiting: pin.choice_waiting },
        { done: 1, total: 2, machines: ['worker'], tasks, choice_waiting });
    }
  });
  const { addCard } = require('../app/cards.js');
  for (const sessions of [[], [{ name: 'sub', role: 'sub-lead', live: false }]]) {
    const thread = { cards: [], pinned: {}, sessions: [...sessions, { name: 'lead', role: 'lead', live: true }] };
    const old = addCard(thread, { kind: 'progress', done: 1, total: 1, machines: ['worker'], tasks: [{ id: 'T1', title: 'Done', status: 'done' }], choice_waiting: false });
    const pin = addCard(thread, { kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false }, { session: 'lead' });
    assert.equal(old.replaced, true);
    assert.equal(pin.done, 0);
    assert.equal(pin.total, 1);
    assert.equal(Object.hasOwn(pin, 'tasks'), false);
    assert.equal(thread.pinned.progress, pin);
  }
});

test('lead verify repost carries gaps and counts only for the same live pass', () => {
  const { addCard } = require('../app/cards.js');
  const gaps = [{ id: 'G1', summary: 'Issue', detail: 'Evidence', outcome: 'fixed' }];
  const base = { kind: 'progress', stage: 'verify', pass: 1, phase: 'fixing', found: 1, fixed: 1, gaps, machines: [], choice_waiting: false };
  for (const [sessions, pass, copies] of [[[{ role: 'sub-lead', live: true }], 1, true], [[{ role: 'sub-lead', live: true }], 2, false], [[], 1, false]]) {
    const t = { cards: [], pinned: {}, sessions };
    const old = addCard(t, base);
    const next = addCard(t, { ...base, pass, found: 3, fixed: 0, gaps: undefined }, { role: 'lead' });
    if (copies) {
      assert.deepEqual([next.gaps, next.found, next.fixed], [gaps, 1, 1]);
      assert.notEqual(next.gaps, old.gaps); assert.notEqual(next.gaps[0], old.gaps[0]);
    } else { assert.equal(next.gaps, undefined); assert.equal(next.found, 3); assert.equal(next.fixed, 0); }
  }
});

test('sub-lead build snapshots advance the pin without clearing a question or replacing verification', async () => {
  await withContext(async context => {
    const made = await thread(context), lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    const post = (session, value) => card(context, made.id, session.name, { kind: 'progress', machines: [], choice_waiting: false, ...value });
    const pin = async () => (await api(context, `/threads/${made.id}/chat`)).body.pinned.find(item => item.kind === 'progress');
    const tasks = Array.from({ length: 7 }, (_, i) => ({ id: `T${i + 1}`, title: `Task ${i + 1}`, status: 'in_progress' }));
    await post(sublead, { done: 0, total: 7, tasks });
    await post(lead, { done: 0, total: 7, choice_waiting: true });
    const updated = { stage: 'build', done: 5, total: 7, tasks: tasks.map((task, i) => ({ ...task, status: i < 5 ? 'done' : task.status })) };
    const published = await post(sublead, updated);
    const current = await pin();
    assert.equal(current.id, published.body.id);
    assert.equal(current.done, 5);
    assert.equal(current.total, 7);
    assert.deepEqual(current.tasks, updated.tasks);
    assert.equal(current.choice_waiting, true);
    await post(sublead, updated);
    assert.equal((await pin()).id, current.id);
    const verification = await post(sublead, { stage: 'verify', phase: 'checking', pass: 1 });
    await post(sublead, updated);
    assert.equal((await pin()).id, verification.body.id);
  });
});

test('verify progress replaces build progress in the pin', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await card(context, made.id, lead.name, { kind: 'progress', done: 1, total: 2, machines: [], choice_waiting: false });
    const posted = await card(context, made.id, lead.name, { kind: 'progress', stage: 'verify', pass: 1, phase: 'checking', machines: [], choice_waiting: false });
    assert.equal(posted.status, 202);
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'));
    assert.equal(stored.pinned.progress.stage, 'verify');
  });
});

test('stores an ISO timestamp on every card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const result = await card(context, made.id, made.sessions[0].name, {
      kind: 'offer', summary: 'A timestamped card.',
    });
    assert.match(result.body.at, /^\d{4}-\d{2}-\d{2}T/);
  });
});

test('keeps initialized hub state on disk across a new Hub instance', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const threads = await fs.stat(path.join(context.state, 'threads'));
    assert.equal(threads.mode & 0o777, 0o700);
    assert.ok(await fs.readFile(path.join(context.state, 'machines.json'), 'utf8'));
    assert.equal(await fs.readFile(path.join(context.state, 'projects.json'), 'utf8'), '[\n  "/tmp/project"\n]\n');
    const restarted = new Hub({ stateDir: context.state });
    try {
      await restarted.init();
      assert.equal((await restarted.thread(made.id)).id, made.id);
    } finally {
      await restarted.close();
    }
  });
});

test('uses the card CLI validator for a locally valid card', () => {
  const result = validate('offer', { kind: 'offer', summary: 'A valid local card.' });
  assert.equal(result.ok, true);
});

test('derives an opening title and lets only the lead rename it with title cards', async () => {
  await withContext(async (context) => {
    const made = await thread(context, {
      message: '  First  line title has enough words to demonstrate the sixty character cut exactly here today  \nSecond line is ignored.',
    });
    assert.equal(made.title, 'First line title has enough words to demonstrate the sixty…');
    const untitled = await thread(context);
    assert.equal(Object.hasOwn(untitled, 'title'), false);
    const named = await thread(context, { title: 'Look at this\nnot this' });
    assert.equal(named.title, 'Look at this');

    const lead = made.sessions[0];
    const first = await card(context, made.id, lead.name, { kind: 'title', title: '  A concise name  ' });
    assert.equal(first.status, 202);
    const second = await card(context, made.id, lead.name, { kind: 'title', title: 'A later name' });
    assert.equal(second.status, 202);
    const after = await api(context, `/threads/${made.id}/chat`);
    assert.equal(after.body.thread.title, 'A later name');
    assert.equal(after.body.cards.some((item) => item.kind === 'title'), false);

    const sublead = await startSublead(context, made, lead);
    const refused = await card(context, made.id, sublead.name, { kind: 'title', title: 'Nope' });
    assert.equal(refused.status, 422);
  });
});

test('validates the optional question document name', () => {
  const question = {
    fits: 'This confirms the idea.', question: 'Does this fit?',
    options: [{ id: 'yes', label: 'Yes', consequence: 'Continue.' }, { id: 'no', label: 'No', consequence: 'Change it.' }],
    leaning: 'yes', why: 'It matches the request.', doc: 'IDEA.md',
  };
  assert.equal(validate('question', question, 'lead').ok, true);
  assert.equal(validate('question', { ...question, doc: 'x.md' }, 'lead').ok, false);
});

test('refuses a card with an unknown field', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const result = await card(context, made.id, made.sessions[0].name, {
      kind: 'offer',
      summary: 'A short summary.',
      unexpected: true,
    });
    assert.equal(result.status, 422);
    assert.match(result.body.detail, /unknown field/);
  });
});

test('refuses a card a role may not emit', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const result = await card(context, made.id, made.sessions[0].name, {
      kind: 'result',
      task: 'T3',
      outcome: 'done',
      summary: 'No role mismatch should pass.',
    });
    assert.equal(result.status, 422);
    assert.match(result.body.detail, /lead may not post result/);
  });
});

test('refuses a card envelope with a session from another thread', async () => {
  await withContext(async (context) => {
    const first = await thread(context);
    const second = await thread(context);
    const result = await card(context, second.id, first.sessions[0].name, {
      kind: 'offer',
      summary: 'Wrong thread.',
    });
    assert.equal(result.status, 404);
  });
});

test('replaces a thread singleton card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await card(context, made.id, lead.name, { kind: 'idea', bullets: [{ id: 'one', text: 'First.' }] });
    await card(context, made.id, lead.name, { kind: 'idea', bullets: [{ id: 'two', text: 'Second.' }] });
    const stored = JSON.parse(
      await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'),
    );
    assert.equal(stored.pinned.idea.bullets[0].text, 'Second.');
    assert.equal(stored.cards.filter((item) => !item.replaced).length, 1);
  });
});

test('refuses a second press on an answered question or offer and queues only the first', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const question = await card(context, made.id, lead.name, {
      kind: 'question', fits: 'This settles the approach.', question: 'Which?',
      options: [{ id: 'a', label: 'A', consequence: 'Use A.' }, { id: 'b', label: 'B', consequence: 'Use B.' }],
      leaning: 'a', why: 'It is simpler.',
    });
    const offer = await card(context, made.id, lead.name, { kind: 'offer', summary: 'A feature.' });
    const press = (id, body) => api(context, `/threads/${made.id}/cards/${id}/press`, { method: 'POST', body });
    assert.equal((await press(question.body.id, { action: 'picked', value: 'A' })).status, 202);
    for (const body of [{ action: 'picked', value: 'A' }, { action: 'picked', value: 'B' }, { action: 'answered', value: 'C' }]) {
      const again = await press(question.body.id, body);
      assert.equal(again.status, 422);
      assert.match(JSON.stringify(again.body), /card is already answered/);
    }
    assert.equal((await press(offer.body.id, { action: 'picked', value: 'take it into planning' })).status, 202);
    assert.equal((await press(offer.body.id, { action: 'picked', value: 'take it into planning' })).status, 422);
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'));
    const queue = stored.sessions.find((item) => item.name === lead.name).queue.map((item) => item.text);
    assert.equal(queue.filter((text) => text.startsWith(`[card ${question.body.id}]`)).length, 1);
    assert.equal(queue.filter((text) => text.startsWith(`[card ${offer.body.id}]`)).length, 1);
    const stillA = stored.cards.find((item) => item.id === question.body.id);
    assert.equal(stillA.answered_value, 'A');
  });
});

test('records a press and lets a lead resolve an open question only in its thread', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const question = {
      kind: 'question', fits: 'This settles the approach.', question: 'Which?',
      options: [{ id: 'a', label: 'A', consequence: 'Use A.' }, { id: 'b', label: 'B', consequence: 'Use B.' }],
      leaning: 'a', why: 'It is simpler.',
    };
    const pressedQuestion = await card(context, made.id, lead.name, question);
    const pressed = await api(context, `/threads/${made.id}/cards/${pressedQuestion.body.id}/press`, {
      method: 'POST', body: { action: 'picked', value: 'A' },
    });
    assert.equal(pressed.status, 202);
    const pressedCard = (await api(context, `/threads/${made.id}/chat`)).body.cards.find((item) => item.id === pressedQuestion.body.id);
    assert.equal(pressedCard.answered_action, 'picked');
    assert.equal(pressedCard.answered_value, 'A');

    const typedQuestion = await card(context, made.id, lead.name, question);
    const typedUrl = `/threads/${made.id}/cards/${typedQuestion.body.id}/press`;
    assert.equal((await api(context, typedUrl, { method: 'POST', body: { action: 'answered', value: '   ' } })).status, 400);
    const typed = await api(context, typedUrl, { method: 'POST', body: { action: 'answered', value: ' B, but only on Linux ' } });
    assert.equal(typed.status, 202);
    assert.equal(typed.body.text, 'answered: B, but only on Linux');
    const typedCard = (await api(context, `/threads/${made.id}/chat`)).body.cards.find((item) => item.id === typedQuestion.body.id);
    assert.equal(typedCard.answered_action, 'answered');
    assert.equal(typedCard.answered_value, 'B, but only on Linux');
    assert.equal((await api(context, typedUrl, { method: 'POST', body: { action: 'answered', value: 'Again' } })).status, 422);
    const idea = await card(context, made.id, lead.name, { kind: 'idea', bullets: [{ id: 'one', text: 'First.' }] });
    assert.equal((await api(context, `/threads/${made.id}/cards/${idea.body.id}/press`, {
      method: 'POST', body: { action: 'answered', value: 'Text' },
    })).status, 400);

    const openQuestion = await card(context, made.id, lead.name, question);
    const resolved = await card(context, made.id, lead.name, {
      kind: 'resolve', card: openQuestion.body.id, note: 'the user chose A in chat.',
    });
    assert.equal(resolved.status, 202);
    const resolvedCard = (await api(context, `/threads/${made.id}/chat`)).body.cards.find((item) => item.id === openQuestion.body.id);
    assert.equal(resolvedCard.resolved_note, 'the user chose A in chat.');

    const answered = await card(context, made.id, lead.name, {
      kind: 'resolve', card: openQuestion.body.id, note: 'Again.',
    });
    assert.equal(answered.status, 422);
    const other = await thread(context);
    const foreignQuestion = await card(context, other.id, other.sessions[0].name, question);
    const foreign = await card(context, made.id, lead.name, {
      kind: 'resolve', card: foreignQuestion.body.id, note: 'Wrong thread.',
    });
    assert.equal(foreign.status, 422);
    const systemNeed = await event(context, made.id, lead.name, 'prompt', { notification_type: 'permission_prompt' });
    assert.equal(systemNeed.status, 202);
    const chat = await api(context, `/threads/${made.id}/chat`);
    const system = chat.body.cards.find((item) => item.kind === 'needs' && item.system);
    assert.equal(system.reason, 'permission_prompt');
    const systemRefused = await card(context, made.id, lead.name, {
      kind: 'resolve', card: system.id, note: 'No.',
    });
    assert.equal(systemRefused.status, 422);
    const dismissed = await api(context, `/threads/${made.id}/cards/${pressedQuestion.body.id}/dismiss`, {
      method: 'POST', body: {},
    });
    assert.equal(dismissed.status, 422);
  });
});

test('limits offers to a second request after keep talking first', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const first = await card(context, made.id, lead.name, { kind: 'offer', summary: 'First offer.' });
    assert.equal(first.status, 202);
    const keptTalking = await api(context, `/threads/${made.id}/cards/${first.body.id}/press`, {
      method: 'POST', body: { action: 'picked', value: 'keep talking first' },
    });
    assert.equal(keptTalking.status, 202);
    const second = await card(context, made.id, lead.name, { kind: 'offer', summary: 'Clearer offer.' });
    assert.equal(second.status, 202);
    const chat = await api(context, `/threads/${made.id}/chat`);
    assert.equal(chat.body.pinned.find((item) => item.kind === 'offer').id, second.body.id);
    assert.ok(chat.body.cards.some((item) => item.id === first.body.id), 'the answered first offer stays in the conversation');
    const third = await card(context, made.id, lead.name, { kind: 'offer', summary: 'Third offer.' });
    assert.equal(third.status, 422);
    assert.equal(third.body.detail, 'the offer was already asked');

    const planned = await thread(context);
    const plannedFirst = await card(context, planned.id, planned.sessions[0].name, { kind: 'offer', summary: 'Plan it.' });
    await api(context, `/threads/${planned.id}/cards/${plannedFirst.body.id}/press`, {
      method: 'POST', body: { action: 'picked', value: 'take it into planning' },
    });
    const afterPlanning = await card(context, planned.id, planned.sessions[0].name, { kind: 'offer', summary: 'Again.' });
    assert.equal(afterPlanning.status, 422);
    assert.equal(afterPlanning.body.detail, 'the offer was already asked');

    const unanswered = await thread(context);
    await card(context, unanswered.id, unanswered.sessions[0].name, { kind: 'offer', summary: 'Waiting.' });
    const whileOpen = await card(context, unanswered.id, unanswered.sessions[0].name, { kind: 'offer', summary: 'Too soon.' });
    assert.equal(whileOpen.status, 422);
    assert.equal(whileOpen.body.detail, 'the offer was already asked');
  });
});

test('routes a session message to the named target queue', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    const result = await card(context, made.id, sublead.name, {
      kind: 'message',
      to: lead.name,
      text: 'Please decide.',
    });
    assert.equal(result.status, 202);
    await event(context, made.id, lead.name, 'turn-ended');
    await waitForSubmitted(context, lead.name);
    assert.match(context.machine.sessions.get(lead.name).submits[0], /^\[wc:from /);
  });
});

test('marks a result task finished and relays it to its starter', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    await card(context, made.id, sublead.name, {
      kind: 'result',
      task: 'build',
      outcome: 'done',
      summary: 'Build complete.',
    });
    await event(context, made.id, lead.name, 'turn-ended');
    const stored = JSON.parse(
      await fs.readFile(path.join(context.state, 'threads', `${made.id}.json`), 'utf8'),
    );
    assert.equal(stored.sessions.find((session) => session.name === sublead.name).finished, true);
    await waitForSubmitted(context, lead.name);
    assert.match(context.machine.sessions.get(lead.name).submits[0], /Build complete/);
  });
});

test('holds a queued message until both readiness and a turn end', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { message: 'Hello from the user.' });
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.sessions[0].ready = false;
    await fs.writeFile(file, `${JSON.stringify(stored)}\n`);
    await event(context, made.id, made.sessions[0].name, 'turn-ended');
    assert.equal(context.machine.sessions.get(made.sessions[0].name).submits, undefined);
    await event(context, made.id, made.sessions[0].name, 'ready');
    await waitForSubmitted(context, made.sessions[0].name);
    assert.deepEqual(context.machine.sessions.get(made.sessions[0].name).submits, [
      'Hello from the user.',
    ]);
  });
});

test('stamps when the user last wrote in a thread, and only for their messages', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    // Read through the same list route the Threads page polls.
    const stampOf = async () => (await api(context, '/threads')).body.threads.find((t) => t.id === made.id).user_at;
    const before = await stampOf();
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Sort me up.' } });
    const stamped = await stampOf();
    assert.ok(stamped && stamped !== before);
    await event(context, made.id, made.sessions[0].name, 'turn-ended');
    assert.equal(await stampOf(), stamped);
  });
});

test('stamps when the user answers a card, so the thread moves up the list', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const stampOf = async () => (await api(context, '/threads')).body.threads.find((t) => t.id === made.id).user_at;
    const question = await card(context, made.id, lead.name, {
      kind: 'question', fits: 'This settles the approach.', question: 'Which?',
      options: [{ id: 'a', label: 'A', consequence: 'Use A.' }, { id: 'b', label: 'B', consequence: 'Use B.' }],
      leaning: 'a', why: 'It is simpler.',
    });
    const before = await stampOf();
    assert.equal((await api(context, `/threads/${made.id}/cards/${question.body.id}/press`, {
      method: 'POST', body: { action: 'picked', value: 'A' },
    })).status, 202);
    const stamped = await stampOf();
    assert.ok(stamped && stamped !== before);
  });
});

test('posts a permission need and holds the session queue while the prompt is open', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    await event(context, made.id, lead.name, 'prompt', { notification_type: 'permission_prompt' });
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Wait for the prompt.' } });
    assert.equal(context.machine.sessions.get(lead.name).submits, undefined);
    const chat = await api(context, `/threads/${made.id}/chat`);
    assert.equal(chat.body.cards.at(-1).title, 'Permission needed');
    assert.equal(chat.body.cards.at(-1).session, lead.name);
  });
});

test('a turn ending after a permission prompt clears the hold and the card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    await event(context, made.id, lead.name, 'prompt', { notification_type: 'permission_prompt' });
    await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'After the prompt.' } });
    await event(context, made.id, lead.name, 'turn-ended');
    await waitForSubmitted(context, lead.name);
    assert.deepEqual(context.machine.sessions.get(lead.name).submits, ['After the prompt.']);
    const chat = await api(context, `/threads/${made.id}/chat`);
    assert.equal(chat.body.cards.find((item) => item.title === 'Permission needed').answered, true);
  });
});

test('closes a permission need and resumes the queue', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { message: 'Resume this message.' });
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'prompt', { notification_type: 'permission_prompt' });
    await event(context, made.id, lead.name, 'turn-ended');
    await event(context, made.id, lead.name, 'permission-cleared');
    await event(context, made.id, lead.name, 'turn-ended');
    await waitForSubmitted(context, lead.name);
    assert.deepEqual(context.machine.sessions.get(lead.name).submits, ['Resume this message.']);
  });
});

test('a session stuck at startup is reported without a card and ready clears it', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'stuck', { note: ' Pi version note.' });
    const hub = new Hub({ stateDir: context.state });
    const stuck = (await hub.thread(made.id)).sessions[0];
    assert.equal(stuck._stall.reason, 'startup'); assert.equal(stuck._stall.detail.delivery, 'not_sent'); assert.equal(stuck.needs_open, true);
    await event(context, made.id, lead.name, 'ready');
    await require('../app/quiet.js').checkQuiet(hub);
    const saved = await hub.thread(made.id);
    assert.equal(saved.sessions[0].needs_open, false); assert.equal(saved.sessions[0]._stall, undefined);
    assert.equal(saved.cards.length, 0);
  });
});

test('allows a lead to start only its permitted roles', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const denied = await machinePost(context, '/machine/session', {
      calling_session: lead.name,
      action: 'start',
      role: 'worker',
      cli: 'codex',
      attempt_id: 'worker-1',
    });
    assert.equal(denied.status, 403);
    const allowed = await startSublead(context, made, lead);
    assert.equal(allowed.role, 'sub-lead');
  });
});

test('refuses a second live sub-lead', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await startSublead(context, made, lead);
    const result = await machinePost(context, '/machine/session', {
      calling_session: lead.name,
      action: 'start',
      role: 'sub-lead',
      cli: 'codex',
      attempt_id: 'build-2',
    });
    assert.equal(result.status, 409);
  });
});

test('deduplicates a live start attempt', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const started = await startSublead(context, made, lead, 'same-attempt');
    const duplicate = await machinePost(context, '/machine/session', {
      calling_session: lead.name,
      action: 'start',
      role: 'sub-lead',
      cli: 'codex',
      attempt_id: 'same-attempt',
    });
    assert.equal(duplicate.body.duplicate, true);
    assert.equal(duplicate.body.session.name, started.name);
  });
});

test('two starts fired at once with one attempt id start one session', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const body = { calling_session: lead.name, action: 'start', role: 'reviewer', cli: 'codex', attempt_id: 'review-1' };
    const [first, second] = await Promise.all([
      machinePost(context, '/machine/session', body),
      machinePost(context, '/machine/session', body),
    ]);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(first.body.session.name, second.body.session.name);
    const reviewers = [...context.machine.sessions.values()].filter((item) => item.role === 'reviewer');
    assert.equal(reviewers.length, 1);
  });
});

test('a start the machine never answered is asked again by name, and a retry returns it', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    context.machine.dropNextStart = true;
    const body = { calling_session: lead.name, action: 'start', role: 'reviewer', cli: 'codex', attempt_id: 'review-slow' };
    const started = await machinePost(context, '/machine/session', body);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const retried = await machinePost(context, '/machine/session', body);
    assert.equal(retried.body.duplicate, true);
    assert.equal(retried.body.session.name, started.body.session.name);
    const starts = context.machine.calls.filter((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.role === 'reviewer');
    assert.deepEqual(starts.map((call) => call.body.name), [started.body.session.name, started.body.session.name]);
    assert.equal([...context.machine.sessions.values()].filter((item) => item.role === 'reviewer').length, 1);
    const listed = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'list' });
    const reviewers = listed.body.sessions.filter((item) => item.role === 'reviewer');
    assert.equal(reviewers.length, 1);
    assert.equal(reviewers[0].live, true);
  });
});

test('pending native role retries preserve the original launch and adopt its turn once', async () => {
  await withContext(async context => {
    const made = await thread(context);
    const body = { calling_session: made.sessions[0].name, action: 'start', role: 'reviewer', cli: 'codex', attempt_id: 'review-pending' };
    const retry = () => machinePost(context, '/machine/session', body);
    context.machine.pendingRole = true;
    assert.equal((await retry()).status, 503);
    assert.equal((await retry()).status, 503);
    const child = [...context.machine.sessions.values()].find(s => s.role === 'reviewer');
    Object.assign(child, { account: child.account.id, transport: 'native', native_runtime: { version: 1 }, session_instance: 'one',
      pane_generation: 1, native_initial: { submit_id: 'role-one', turn_id: 'first' } });
    const complete = () => event(context, made.id, child.name, 'turn-ended', {
      delivery_id: '29703f6f-2a73-4b38-9564-92d25c6edb3a', native_outcome: 'completed',
      receipt_turn_id: 'first', session_instance: 'one', pane_generation: 1, account: child.account,
    });
    assert.equal((await complete()).status, 503);
    context.machine.pendingRole = false;
    for (let i = 0; i < 2; i++) {
      const reply = await retry();
      assert.equal(reply.status, 200);
      assert.equal(reply.body.session.name, child.name);
      assert.equal(reply.body.session.native_initial, undefined);
    }
    const requests = context.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/sessions' && c.body.role === 'reviewer');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.name, child.name);
    const saved = JSON.parse(await fs.readFile(path.join(context.state, 'threads', made.id + '.json'), 'utf8'));
    const recovered = saved.sessions.find(s => s.name === child.name);
    assert.equal(recovered.unanswered_start, undefined);
    assert.equal(recovered._lead_input_enrollment.id, 'one');
    assert.equal(recovered.active_completion_hold.turn_id, 'first');
    assert.equal((await complete()).status, 202);
    assert.equal((await complete()).body.duplicate, true);
    const settled = JSON.parse(await fs.readFile(path.join(context.state, 'threads', made.id + '.json'), 'utf8'));
    assert.equal(settled.sessions.find(s => s.name === child.name).turn_ended, true);
  });
});

test('a start unanswered twice answers 503, and the retry finds the same session', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    context.machine.dropNextStart = 2;
    const body = { calling_session: lead.name, action: 'start', role: 'reviewer', cli: 'codex', attempt_id: 'review-silent' };
    const first = await machinePost(context, '/machine/session', body);
    assert.equal(first.status, 503, JSON.stringify(first.body));
    const retried = await machinePost(context, '/machine/session', body);
    assert.equal(retried.status, 200, JSON.stringify(retried.body));
    assert.equal(retried.body.duplicate, true);
    assert.equal(retried.body.session.unanswered_start, undefined);
    const onMachine = [...context.machine.sessions.values()].filter((item) => item.role === 'reviewer');
    assert.equal(onMachine.length, 1);
    assert.equal(retried.body.session.name, onMachine[0].name);
    const listed = await machinePost(context, '/machine/session', { calling_session: lead.name, action: 'list' });
    const reviewers = listed.body.sessions.filter((item) => item.role === 'reviewer');
    assert.equal(reviewers.length, 1);
    assert.equal(reviewers[0].live, true);
    const again = await machinePost(context, '/machine/session', body);
    assert.equal(again.body.session.name, onMachine[0].name);
  });
});

test('allows a lead to stop a session it started', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    const result = await machinePost(context, '/machine/session', {
      calling_session: lead.name,
      action: 'stop',
      name: sublead.name,
    });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body, { ok: true });
    assert.equal(context.machine.sessions.get(sublead.name).running, false);
  }, { machine: { identityRoles: ['sub-lead'] } });
});

test('starts a replacement lead after the old lead ends', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { message: 'Queued before death.' });
    const oldLead = made.sessions[0];
    context.machine.sessions.get(oldLead.name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
      assert.equal(restarted.status, 201);
      assert.notEqual(restarted.body.name, oldLead.name);
      // The replacement works in the thread's existing worktree and branch, not a new one.
      const started = context.machine.sessions.get(restarted.body.name);
      assert.equal(started.worktree, `/tmp/${oldLead.name}`);
      assert.equal(started.branch, `wc/${made.id}`);
      const after = await hub.thread(made.id);
      assert.equal(after.lead_name, made.lead_name);
      assert.ok(after.cards.filter((item) => item.title === 'Sessions ended').every((item) => item.answered));
      // The queued message moves once; the old lead keeps no copy.
      const lead = after.sessions.find((item) => item.name === restarted.body.name);
      assert.equal(lead.queue.filter((item) => item.text === 'Queued before death.').length, 1);
      assert.equal(after.sessions.find((item) => item.name === oldLead.name).queue.length, 0);
    } finally { await hub.close(); }
  });
});

test('a fresh Claude lead with no first message takes its queue without a turn-ended event', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude', message: 'Deliver me now.' });
    await waitForSubmitted(context, made.sessions[0].name);
    const submits = context.machine.sessions.get(made.sessions[0].name).submits || [];
    assert.deepEqual(submits, ['Deliver me now.']);
  });
});

test('puts restart context ahead of transferred queued messages', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { message: 'Queued before death.' });
    const oldLead = made.sessions[0];
    context.machine.sessions.get(oldLead.name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const restarted = await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
      await event(context, made.id, restarted.body.name, 'turn-ended');
      await waitForSubmitted(context, restarted.body.name);
      const submits = context.machine.sessions.get(restarted.body.name).submits;
      assert.match(submits[0], /^\[wc:context restart]/);
    } finally { await hub.close(); }
  });
});

test('reports a dead sub-lead privately to its starter', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    context.machine.sessions.get(sublead.name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const ended = (await hub.thread(made.id)).sessions.find(item => item.name === sublead.name);
      assert.equal(ended.live, false);
      assert.ok(ended.ended_at);
      await event(context, made.id, lead.name, 'turn-ended');
      await waitForSubmitted(context, lead.name);
      const notice = context.machine.sessions.get(lead.name).submits[0];
      assert.ok(notice.startsWith('[wc:from app]'));
      assert.ok(notice.includes(`your session ${sublead.name} ended`));
      const chat = await api(context, `/threads/${made.id}/chat`);
      assert.equal(chat.status, 200);
      assert.equal(JSON.stringify(chat.body).includes(`your session ${sublead.name} ended`), false);
    } finally { await hub.close(); }
  }, { machine: { identityRoles: ['sub-lead'] } });
});

test('a lead that dies is reported without a card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.sessions.get(made.sessions[0].name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const saved = await hub.thread(made.id);
      assert.equal(saved.sessions[0].live, false); assert.equal(saved.sessions[0]._stall.reason, 'ended');
      assert.equal(saved.cards.length, 0);
    } finally { await hub.close(); }
  });
});

test('creates an unstarted stub and opens it after a role turn ends', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const lead = parent.sessions[0];
    const result = await card(context, parent.id, lead.name, {
      kind: 'stub',
      title: 'Follow-up work',
      summary: 'Start with this context.',
      depends_on_parent: false,
    });
    const stubId = result.body.thread_id;
    const before = (await api(context, '/threads')).body.threads.find((item) => item.id === stubId);
    assert.equal(before.lead_name, undefined);
    const opened = await api(context, `/threads/${stubId}/open`, { method: 'POST', body: {} });
    assert.ok(opened.body.lead_name);
    const stubLead = opened.body.sessions[0];
    assert.equal(context.machine.sessions.get(stubLead.name).submits, undefined);
    await event(context, stubId, stubLead.name, 'turn-ended');
    await waitForSubmitted(context, stubLead.name);
    assert.deepEqual(context.machine.sessions.get(stubLead.name).submits, [
      '[wc:context stub] Start with this context.',
    ]);
  });
});

test('stub lead follows lead order instead of inheriting its parent provider', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    assert.equal(parent.provider, 'gpt');
    const result = await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub', title: 'Follow-up', summary: 'Continue separately.', depends_on_parent: false,
    });
    const hub = new Hub({ stateDir: context.state });
    const stub = await hub.thread(result.body.thread_id);
    assert.equal(stub.provider, undefined);
    assert.equal(stub.sessions.length, 0);
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude', 'any'] } });
    const opened = await api(context, `/threads/${stub.id}/open`, { method: 'POST', body: {} });
    assert.equal(opened.body.provider, 'claude');
    assert.equal(opened.body.cli, 'claude');
    assert.equal(opened.body.sessions[0].provider, 'claude');
  });
});

test('waits for a dependent stub until the parent merges', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const result = await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub',
      title: 'Dependent work',
      summary: 'Wait for the parent.',
      depends_on_parent: true,
    });
    const opened = await api(context, `/threads/${result.body.thread_id}/open`, {
      method: 'POST',
      body: {},
    });
    assert.equal(opened.body.waiting, true);
    assert.equal(opened.body.thread.sessions.length, 0);
  });
});

test('opens a waiting stub after the 10-minute check finds its parent merged', async () => {
  await withContext(async (context) => {
    const parent = await thread(context);
    const parentFile = path.join(context.state, 'threads', `${parent.id}.json`);
    const parentState = JSON.parse(await fs.readFile(parentFile, 'utf8'));
    parentState.branch = `wc/${parent.id}`;
    await fs.writeFile(parentFile, `${JSON.stringify(parentState)}\n`);
    const result = await card(context, parent.id, parent.sessions[0].name, {
      kind: 'stub',
      title: 'Waiting work',
      summary: 'Wait until merged.',
      depends_on_parent: true,
    });
    // Not opened: a dependent stub left alone is watched all the same.
    const bin = await makeTemp('wc-gh-');
    const gh = path.join(bin, 'gh');
    // Like the real gh, -C is refused.
    await fs.writeFile(gh, '#!/bin/sh\n[ "$1" = "-C" ] && { echo "unknown shorthand flag: C" >&2; exit 1; }\nprintf \'[{"number":1}]\'\n');
    await fs.chmod(gh, 0o755);
    // gh runs inside the project's clone, so the stub's project must exist.
    const stubFile = path.join(context.state, 'threads', `${result.body.thread_id}.json`);
    const stubState = JSON.parse(await fs.readFile(stubFile, 'utf8'));
    stubState.project = bin;
    await fs.writeFile(stubFile, `${JSON.stringify(stubState)}\n`);
    const previousPath = process.env.PATH;
    process.env.PATH = `${bin}:${previousPath}`;
    const hub = new Hub({ stateDir: context.state });
    try {
      await hub.init();
      await hub.pollWaiting();
    } finally {
      await hub.close();
      process.env.PATH = previousPath;
    }
    const stored = JSON.parse(
      await fs.readFile(path.join(context.state, 'threads', `${result.body.thread_id}.json`), 'utf8'),
    );
    assert.equal(stored.ready, true);
    assert.equal(stored.waiting_on_parent, false);
    const opened = await api(context, `/threads/${result.body.thread_id}/open`, {
      method: 'POST', body: {},
    });
    assert.equal(opened.body.sessions.length, 1);
  });
});

test('rechecks an approval in place and gates Start building on the fresh result', async () => {
  await withContext(async (context) => {
    context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const made = await thread(context);
    const approval = await card(context, made.id, made.sessions[0].name, {
      kind: 'approval', objections: [], ready: { ok: false, missing: ['old result'] },
    });
    const rechecked = await api(context, `/threads/${made.id}/cards/${approval.body.id}/press`, {
      method: 'POST', body: { action: 'recheck' },
    });
    assert.equal(rechecked.body.queued, false);
    assert.deepEqual(rechecked.body.ready, { ok: true, missing: [] });
    context.machine.status.codex.logged_in = false;
    const stopped = await api(context, `/threads/${made.id}/cards/${approval.body.id}/press`, {
      method: 'POST', body: { action: 'start-building' },
    });
    assert.equal(stopped.body.queued, false);
    assert.equal(stopped.body.ready.ok, false);
    assert.equal(context.machine.sessions.get(made.sessions[0].name).submits, undefined);
    assert.match(stopped.body.ready.missing[0], /GPT is not logged in/);
  });
});

test('asks the machine service to archive the thread', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const result = await api(context, `/threads/${made.id}/archive`, { method: 'POST', body: {} });
    assert.equal(result.status, 200);
    assert.equal(result.body.stopped.length, 1);
    assert.ok(context.machine.calls.some((call) => call.path === '/v1/archive'));
  });
});

test('queues a card press as a lead message', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const offered = await card(context, made.id, lead.name, {
      kind: 'offer',
      summary: 'Offer a plan.',
    });
    const pressed = await api(context, `/threads/${made.id}/cards/${offered.body.id}/press`, {
      method: 'POST',
      body: { action: 'picked', value: 'take it into planning' },
    });
    assert.equal(pressed.status, 202);
    const stored = await (new Hub({ stateDir: context.state })).thread(made.id);
    assert.equal(stored.pinned.offer, undefined, 'a pressed offer leaves the pin');
    await event(context, made.id, lead.name, 'turn-ended');
    await waitForSubmitted(context, lead.name);
    assert.match(context.machine.sessions.get(lead.name).submits[0], /^\[card /);
  });
});

async function archivedDocumentContext() {
  const bin = await makeTemp('wc-git-');
  const git = path.join(bin, 'git');
  // The hub's own version check runs `git rev-parse HEAD` too; it gets the real commit.
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  await fs.writeFile(git, `#!/bin/sh\ncase "$*" in *rev-parse*) echo ${head};; *) printf "archived plan\\n";; esac\n`);
  await fs.chmod(git, 0o755);
  const context = await setup({ env: { PATH: `${bin}:${process.env.PATH}` } });
  const made = await thread(context);
  const file = path.join(context.state, 'threads', `${made.id}.json`);
  const stored = JSON.parse(await fs.readFile(file, 'utf8'));
  stored.archived = true;
  stored.branch = `wc/${made.id}`;
  stored.slug = 'example';
  await fs.writeFile(file, `${JSON.stringify(stored)}\n`);
  return { context, made };
}

for (const file of ['MAP.md', 'IDEA.md', 'PLAN.md']) {
  test(`reads archived ${file} with git show from the thread branch`, async () => {
    const { context, made } = await archivedDocumentContext();
    try {
      const result = await api(context, `/threads/${made.id}/doc?file=${file}`);
      assert.equal(result.body.content, 'archived plan\n');
    } finally {
      await close(context);
    }
  });
}

test('refuses archived documents outside MAP, IDEA and PLAN', async () => {
  const { context, made } = await archivedDocumentContext();
  try {
    const result = await api(context, `/threads/${made.id}/doc?file=other.md`);
    assert.equal(result.status, 404);
  } finally {
    await close(context);
  }
});

test('finds a worktree plan slug on thread and chat routes', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const worktree = context.machine.sessions.get(made.sessions[0].name).worktree;
    await fs.mkdir(path.join(worktree, 'docs', 'plans', 'registered-feature'), { recursive: true });
    // A worktree is a git checkout; the thread's plan is the one its branch adds (untracked here).
    require('node:child_process').execFileSync('git', ['init', '-q', worktree]);
    await fs.writeFile(path.join(worktree, 'docs', 'plans', 'registered-feature', 'IDEA.md'), 'idea\n');
    const listed = await api(context, '/threads');
    assert.equal(listed.body.threads.find((item) => item.id === made.id).slug, 'registered-feature');
    const chat = await api(context, `/threads/${made.id}/chat`);
    assert.equal(chat.body.thread.slug, 'registered-feature');
  });
});

test('groups features by the current plan status and lists open needs', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const worktree = context.machine.sessions.get(made.sessions[0].name).worktree;
    const plan = path.join(worktree, 'docs', 'plans', 'example');
    await fs.mkdir(plan, { recursive: true });
    await fs.writeFile(path.join(plan, 'PLAN.md'), 'status: implementing\n');
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    stored.slug = 'example';
    stored.cards.push({ id: 'q1', kind: 'question', question: 'Choose?', answered: false });
    await fs.writeFile(file, `${JSON.stringify(stored)}\n`);
    const result = await api(context, '/features');
    assert.equal(result.body.building[0].id, made.id);
    assert.equal(result.body.needs[0].card_id, 'q1');
  });
});

test('returns every machine session and persists its last-seen time', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const result = await api(context, '/sessions');
    assert.equal(result.body[0].reachable, true);
    assert.equal(result.body[0].sessions[0].name, made.sessions[0].name);
    assert.match(result.body[0].last_seen, /^\d{4}-\d{2}-\d{2}T/);
    const machines = JSON.parse(await fs.readFile(path.join(context.state, 'machines.json'), 'utf8'));
    assert.match(machines.hub.last_seen, /^\d{4}-\d{2}-\d{2}T/);
    assert.ok(Date.parse(machines.hub.last_seen) <= Date.parse(result.body[0].last_seen));
  });
});

test('throttles persisted last-seen times and retries a failed write', async () => {
  let now = 0; let writes = 0; let fail = false;
  const hub = new Hub({ now: () => now, codeVersion: '' });
  hub.state.markMachineSeen = async () => { writes++; if (fail) { fail = false; throw new Error('write failed'); } };
  await hub.markMachineSeen('machine', 'first');
  now = 59_999;
  await hub.markMachineSeen('machine', 'later');
  assert.equal(writes, 1);
  assert.equal(hub.machineSeen('machine'), 'later');
  now = 60_000;
  await hub.markMachineSeen('machine', 'boundary');
  assert.equal(writes, 2);
  now = 120_000; fail = true;
  await assert.rejects(hub.markMachineSeen('machine', 'failed'), /write failed/);
  await hub.markMachineSeen('machine', 'retry');
  assert.equal(writes, 4);
});

test('proxies pane reads and raw terminal keys through the machine service', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const name = made.sessions[0].name;
    const pane = await api(context, `/sessions/${name}/pane`);
    const keys = await api(context, `/sessions/${name}/keys`, {
      method: 'POST',
      body: { keys: 'C-c' },
    });
    assert.equal(pane.body.pane, 'fake pane');
    assert.equal(keys.body.ok, true);
  });
});

test('reads an unrecorded service pane but refuses its keys', async () => {
  await withContext(async (context) => {
    context.machine.sessions.set('scratch-shell', { name: 'scratch-shell', status: 'ready', running: true });
    const pane = await api(context, '/sessions/scratch-shell/pane');
    const keys = await api(context, '/sessions/scratch-shell/keys', {
      method: 'POST', body: { keys: 'C-c' },
    });
    assert.equal(pane.status, 200);
    assert.equal(keys.status, 403);
  });
});

test('refuses a browser write from the wrong origin', async () => {
  await withContext(async (context) => {
    const response = await fetch(`${context.server.url}/api/threads`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-graph-token': context.server.token,
        origin: 'https://wrong.invalid',
      },
      body: JSON.stringify({ project: '/tmp/project', cli: 'codex' }),
    });
    assert.equal(response.status, 403);
  });
});

test('refuses a machine callback without its secret', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const response = await api(context, '/machine/events', {
      method: 'POST',
      body: { thread_id: made.id, session: made.sessions[0].name, type: 'turn-ended' },
    });
    assert.equal(response.status, 401);
  });
});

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

test('a verifier the lead starts is pointed at the thread branch', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const result = await machinePost(context, '/machine/session', {
      calling_session: lead.name, action: 'start', role: 'verifier', cli: 'codex', attempt_id: 'verify-1',
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(context.machine.sessions.get(result.body.session.name).verify_ref, `wc/${made.id}`);
  });
});

test('the chat reads the lead transcript through the machine service', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude' });
    context.machine.sessions.get(made.sessions[0].name).transcript = [
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Make it say All done!' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } },
    ].map((row) => JSON.stringify(row)).join('\n');
    const result = await api(context, `/threads/${made.id}/chat`);
    assert.deepEqual(result.body.items.map((item) => item.text), ['Make it say All done!', 'Done.']);
  });
});

test('Tool steps: Hide leaves the lead\'s tool calls out of the chat', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude' });
    context.machine.sessions.get(made.sessions[0].name).transcript = [
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'List the files.' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } }] } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Two files.' }] } },
    ].map((row) => JSON.stringify(row)).join('\n');
    const hidden = await api(context, `/threads/${made.id}/chat`);
    assert.deepEqual(hidden.body.items.map((item) => item.type), ['human', 'assistant']);
    assert.equal((await api(context, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'blur' } })).status, 400);
    const saved = await api(context, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'show' } });
    assert.equal(saved.body.tool_steps, 'show');
    const shown = await api(context, `/threads/${made.id}/chat`);
    assert.deepEqual(shown.body.items.map((item) => item.type), ['human', 'tool', 'assistant']);
    const hiddenAgain = await api(context, '/settings/preferences', { method: 'PUT', body: { tool_steps: 'hide' } });
    assert.equal(hiddenAgain.body.tool_steps, 'hide');
    assert.deepEqual((await api(context, `/threads/${made.id}/chat`)).body.items.map((item) => item.type), ['human', 'assistant']);
  });
});

async function startVerifier(context, made) {
  const result = await machinePost(context, '/machine/session', {
    calling_session: made.sessions[0].name, action: 'start', role: 'verifier', provider: 'gpt', attempt_id: 'v-1',
  });
  return result.body.session;
}

test('a verifier report from its transcript reaches the lead as its result', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'turn-ended');
    const verifier = await startVerifier(context, made);
    context.machine.sessions.get(verifier.name).transcript = [
      { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Looking.' }] } },
      { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'COMMIT: cbd916f\nVERDICT: PASS' }] } },
    ].map((row) => JSON.stringify(row)).join('\n');
    await event(context, made.id, verifier.name, 'turn-ended');
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      const after = await hub.thread(made.id);
      const result = after.cards.find((item) => item.kind === 'result');
      assert.equal(result.commit, 'cbd916f');
      assert.equal(result.session, verifier.name);
      assert.deepEqual(context.machine.sessions.get(lead.name).submits.at(-1), `[wc:from ${verifier.name}] result: COMMIT: cbd916f\nVERDICT: PASS`);
    } finally { await hub.close(); }
  });
});

test('a Codex verifier report comes from the notify payload when present, once', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const verifier = await startVerifier(context, made);
    await event(context, made.id, verifier.name, 'turn-ended', { 'last-assistant-message': 'COMMIT: abc1234\nVERDICT: FAIL\nGAP: x' });
    await event(context, made.id, verifier.name, 'turn-ended', { 'last-assistant-message': 'later chatter' });
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      const results = (await hub.thread(made.id)).cards.filter((item) => item.kind === 'result');
      assert.equal(results.length, 1);
      assert.match(results[0].summary, /VERDICT: FAIL/);
    } finally { await hub.close(); }
  });
});

test('a mapper works in the thread worktree; a worker branches from the thread branch', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const mapper = await machinePost(context, '/machine/session', {
      calling_session: lead.name, action: 'start', role: 'mapper', cli: 'codex', attempt_id: 'map-1',
    });
    const started = context.machine.sessions.get(mapper.body.session.name);
    assert.equal(started.worktree, `/tmp/${lead.name}`);
    assert.equal(started.branch, `wc/${made.id}`);
    const sublead = await startSublead(context, made, lead, 'build-w');
    const worker = await machinePost(context, '/machine/session', {
      calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', attempt_id: 'T1-1',
    });
    const workerStarted = context.machine.sessions.get(worker.body.session.name);
    assert.equal(workerStarted.base, `wc/${made.id}`);
    assert.equal(workerStarted.worktree, `/tmp/${worker.body.session.name}`);
  });
});

function pinned(context, provider, tier) {
  return execFileSync(path.join(__dirname, '..', '..', 'codex', 'model.sh'), [provider, tier], {
    encoding: 'utf8', env: { ...process.env, WHEELCHAIR_MODELS: context.models, WHEELCHAIR_MODELS_CACHE: context.modelsCache },
  }).trim();
}

async function startAs(context, lead, role, cli, tier) {
  return machinePost(context, '/machine/session', {
    calling_session: lead.name, action: 'start', role, cli, provider: cli === 'claude' ? 'claude' : 'gpt', tier, attempt_id: `${role}-${cli}-${tier}`,
  });
}

test('models per role: leads, other agents, workers, aliases, and critical resolve through their provider cells', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'codex' });
    const lead = made.sessions[0];
    assert.equal(context.machine.sessions.get(lead.name).model, pinned(context, 'gpt', 'lead'));
    for (const tier of ['light', 'standard', 'heavy', 'critical', 'luna', 'terra', 'sol', 'astra', 'top']) {
      const result = await startAs(context, lead, 'reviewer', 'codex', tier);
      assert.equal(result.status, 200);
      assert.equal(context.machine.sessions.get(result.body.session.name).model, pinned(context, 'gpt', 'heavy'));
    }
    const sublead = await startSublead(context, made, lead, 'models-worker');
    const worker = await machinePost(context, '/machine/session', { calling_session: sublead.name, action: 'start', role: 'worker', provider: 'gpt', tier: 'critical', attempt_id: 'critical-worker' });
    assert.equal(context.machine.sessions.get(worker.body.session.name).model, pinned(context, 'gpt', 'critical'));
    const alias = await machinePost(context, '/machine/session', { calling_session: sublead.name, action: 'start', role: 'worker', provider: 'gpt', tier: 'terra', attempt_id: 'alias-worker' });
    assert.equal(context.machine.sessions.get(alias.body.session.name).model, pinned(context, 'gpt', 'standard'));
  });
});

test('models per role: Claude always gets a model and effort, and preferences reach the machine', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'claude', slot: 'heavy', model: 'claude-opus-5-5', effort: 'high' } });
    await api(context, '/settings/preferences', { method: 'PUT', body: { permission_mode: 'bypass', other_agents: { reviewer: 'critical' } } });
    const made = await thread(context, { cli: 'claude' });
    const lead = made.sessions[0];
    assert.equal(context.machine.sessions.get(lead.name).model, 'claude-opus-5-5');
    assert.equal(context.machine.sessions.get(lead.name).effort, 'high');
    assert.equal(context.machine.sessions.get(lead.name).permission_mode, 'bypass');
    assert.equal(context.machine.sessions.get(lead.name).codex_mode, 'unrestricted');
    const codexLead = (await thread(context, { cli: 'codex' })).sessions[0];
    assert.equal(context.machine.sessions.get(codexLead.name).codex_mode, 'unrestricted');
    const reviewer = await startAs(context, lead, 'reviewer', 'claude', 'haiku');
    assert.equal(context.machine.sessions.get(reviewer.body.session.name).model, pinned(context, 'claude', 'critical'));
  });
});

test('models per role: Claude family aliases do not become Codex tiers', async () => {
  await withContext(async (context) => {
    const codex = await thread(context, { cli: 'codex' });
    const codexSublead = await startSublead(context, codex, codex.sessions[0], 'codex-aliases');
    const codexAlias = await machinePost(context, '/machine/session', {
      calling_session: codexSublead.name, action: 'start', role: 'worker', provider: 'gpt', tier: 'haiku', attempt_id: 'codex-haiku',
    });
    assert.equal(codexAlias.status, 200);
    assert.equal(context.machine.sessions.get(codexAlias.body.session.name).model, pinned(context, 'gpt', 'light'));

    const claude = await thread(context, { cli: 'claude', project: '/tmp/claude-aliases' });
    const claudeSublead = await machinePost(context, '/machine/session', {
      calling_session: claude.sessions[0].name, action: 'start', role: 'sub-lead', cli: 'claude', attempt_id: 'claude-aliases',
    });
    assert.equal(claudeSublead.status, 200);
    const claudeAlias = await machinePost(context, '/machine/session', {
      calling_session: claudeSublead.body.session.name, action: 'start', role: 'worker', provider: 'claude', tier: 'haiku', attempt_id: 'claude-haiku',
    });
    assert.equal(claudeAlias.status, 200);
    assert.equal(context.machine.sessions.get(claudeAlias.body.session.name).model, pinned(context, 'claude', 'light'));

    const oldClaudeAlias = await api(context, '/settings/preferences', { method: 'PUT', body: { other_agents: { reviewer: 'haiku' } } });
    assert.equal(oldClaudeAlias.status, 400);
    const oldTierAlias = await api(context, '/settings/preferences', { method: 'PUT', body: { other_agents: { reviewer: 'luna' } } });
    assert.equal(oldTierAlias.status, 200);
    assert.equal(oldTierAlias.body.other_agents.reviewer, 'light');
  });
});

test('models per role: unknown tiers and unused provider cells are refused', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'codex' });
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead, 'bad-tier');
    const wrong = await machinePost(context, '/machine/session', { calling_session: sublead.name, action: 'start', role: 'worker', cli: 'codex', tier: 'wrong', attempt_id: 'wrong-tier' });
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.detail, /light, standard, heavy, critical/);
    await api(context, '/settings/models', { method: 'PUT', body: { provider: 'gpt', slot: 'heavy', model: null } });
    const unused = await startAs(context, lead, 'reviewer', 'codex', 'light');
    assert.equal(unused.status, 200);
    assert.equal(unused.body.session.provider, 'claude');
    assert.match(unused.body.note, /gpt.*claude/);
  });
});

test('no session starts while the machine service runs another commit', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.status.version = 'not-the-hubs-commit';
    const refused = await startAs(context, made.sessions[0], 'reviewer', 'codex', 'top');
    assert.equal(refused.status, 409);
    assert.match(refused.body.detail, /machine service out of date/);
    const sessionCount = context.machine.sessions.size;
    const lead = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } });
    assert.equal(lead.status, 201);
    assert.equal(lead.body.sessions[0].status, 'failed');
    assert.match(lead.body.sessions[0].error, /machine service out of date/);
    assert.equal(context.machine.sessions.size, sessionCount);
  });
});

test('the Ready check covers only the thread family and uses account login status', async () => {
  await withContext(async (context) => {
    const made = await thread(context, { cli: 'claude' });
    const approval = await card(context, made.id, made.sessions[0].name, {
      kind: 'approval', objections: [], ready: { ok: true, missing: [] },
    });
    const press = () => api(context, `/threads/${made.id}/cards/${approval.body.id}/press`, {
      method: 'POST', body: { action: 'recheck' },
    });
    assert.deepEqual((await press()).body.ready, { ok: true, missing: [] });
    context.machine.status.codex.logged_in = false;
    const failed = (await press()).body.ready;
    assert.deepEqual(failed, { ok: true, missing: [] });
    context.machine.status.codex.logged_in = true;
    context.machine.status.codex = { installed: false, logged_in: false };
    assert.equal((await press()).body.ready.ok, true);
    context.machine.status.codex = { installed: true, logged_in: true };
    context.machine.status.claude.logged_in = false;
    assert.match((await press()).body.ready.missing[0], /Claude is not logged in/);
  });
});

test('projects.json records each thread project once and GET /projects lists them', async () => {
  await withContext(async (context) => {
    await thread(context, { project: '/tmp/proj-a' });
    await thread(context, { project: '/tmp/proj-a' });
    await thread(context, { project: '/tmp/proj-b' });
    const result = await api(context, '/projects');
    assert.deepEqual(result.body.projects, ['/tmp/proj-a', '/tmp/proj-b']);
    const stored = JSON.parse(await fs.readFile(path.join(context.state, 'projects.json'), 'utf8'));
    assert.deepEqual(stored, result.body.projects);
  });
});

test('the sessions list passes unmanaged tmux sessions through as read-only', async () => {
  await withContext(async (context) => {
    await thread(context);
    const result = await api(context, '/sessions');
    assert.deepEqual(result.body[0].sessions.at(-1), { name: 'other-shell', managed: false });
  });
});

