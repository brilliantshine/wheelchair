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
const { api, card, close, event, machinePost, setup, thread, waitForHubEffect } = require('./helpers/app.js');
const { startMachine, withoutAppTrailer } = require('./helpers/app-machine.js');
const { ROOT, startServer } = require('./helpers/server.js');

function waitForSubmitted(context, name, count = 1) {
  return waitForHubEffect(() => context.machine.sessions.get(name)?.submits?.length >= count, `${count} machine submits for ${name}`);
}

async function withContext(work, options = {}) {
  const context = await setup(options);
  try {
    await work(context);
  } finally {
    await close(context);
  }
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

test('posts and clears a stuck-session need', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'stuck', { note: ' Pi version note.' });
    await event(context, made.id, lead.name, 'ready');
    const chat = await api(context, `/threads/${made.id}/chat`);
    const need = chat.body.cards.find((item) => item.title === 'Session stuck at startup');
    assert.equal(need.reason, 'startup_stuck');
    assert.match(need.body, /Pi version note/);
    assert.equal(need.answered, true);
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
    assert.equal(context.machine.sessions.get(sublead.name).running, false);
  });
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

test('reports a dead worker to its starter', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const lead = made.sessions[0];
    const sublead = await startSublead(context, made, lead);
    context.machine.sessions.get(sublead.name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      await event(context, made.id, lead.name, 'turn-ended');
      await waitForSubmitted(context, lead.name);
      assert.match(context.machine.sessions.get(lead.name).submits[0], /session .* ended/);
    } finally { await hub.close(); }
  });
});

test('raises Sessions ended when the lead dies', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    context.machine.sessions.get(made.sessions[0].name).running = false;
    const hub = new Hub({ stateDir: context.state });
    await hub.init();
    try {
      await hub.pollDead();
      const chat = await api(context, `/threads/${made.id}/chat`);
      assert.equal(chat.body.cards.find((item) => item.title === 'Sessions ended').reason, 'sessions_ended');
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
    assert.equal(context.machine.sessions.get(lead.name).codex_mode, 'sandboxed');
    await api(context, '/settings/preferences', { method: 'PUT', body: { codex_mode: 'unrestricted' } });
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
    const lead = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } });
    assert.equal(lead.status, 409);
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
    const result = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex' } });
    assert.equal(result.status, 409);
    const [stored] = await (new Hub({ stateDir: context.state })).allThreads();
    assert.equal(stored.cards.at(-1).title, 'Codex preflight failed');
    assert.equal(stored.cards.at(-1).waiting_session, undefined);
    assert.equal(stored.cards.at(-1).blocker_type, undefined);
    assert.equal(stored.lead_name, undefined);
    assert.equal(stored.sessions.length, 0);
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
      method: 'POST', body: { project: clone, cli: 'codex' },
    });
    assert.equal(firstAppRequest.status, 409);
    assert.match(firstAppRequest.body.detail, /out of date/);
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

test('restarting a failed lead answers its turn-failed card', async () => {
  await withContext(async (context) => {
    const made = await thread(context);
    const old = made.sessions[0];
    await event(context, made.id, old.name, 'turn-failed', { error: 'failed' });
    context.machine.sessions.get(old.name).running = false;
    const hub = new Hub({ stateDir: context.state }); await hub.pollDead();
    assert.equal((await api(context, `/threads/${made.id}/restart`, { method: 'POST', body: {} })).status, 201);
    assert.ok((await hub.thread(made.id)).cards.some(card => card.title === "The lead's turn failed" && card.answered));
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
      const req = http.request(`${base}/uploads?name=a`, { method: 'POST', headers: { ...headers, ...extra } }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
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
      const req = http.request(base, { method: 'POST', headers: {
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

test('stale turn failure reports the error without ending the active turn', async () => {
  await withContext(async (context) => {
    const { hub, made, lead, calls } = await midTurnFixture(context);
    await hub.sendNow(made.id, 'first');
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-failed', turn_end_seq: 6, error: 'oops' });
    const stored = await hub.thread(made.id);
    assert.equal(stored.sessions[0].turn_ended, false); assert.deepEqual(stored.sessions[0].queue.map(x => x.text), ['Later.']);
    assert.ok(stored.cards.some(x => x.title === "The lead's turn failed")); assert.equal(calls.length, 1);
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


test('replayed machine needs retain one annotated card and quiet escalation is annotated', async () => {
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
    assert.deepEqual(history.map(n => n.text), ['Ordinary need', 'Permission needed', 'Session stuck at startup']);
    await event(context, made.id, lead.name, 'prompt', payload);
    assert.deepEqual((await hub.thread(made.id))._assistant_notices, history);
    let stored = await hub.thread(made.id);
    assert.equal(stored.cards.filter(c => c.reason === 'permission_prompt').length, 1);
    stored.sessions.push({ name: 'quiet-worker', role: 'worker', live: true, started_by: 'missing', owes_reply: true, queue: [], quiet_stage: 2 });
    await hub.save(stored);
    await require('../app/quiet.js').checkQuiet(hub);
    stored = await hub.thread(made.id);
    assert.equal(stored.cards.find(c => c.title === 'An agent stopped without reporting').reason, 'quiet_agent');
    assert.deepEqual(stored._assistant_notices.map(n => n.text), ['Ordinary need', 'Permission needed', 'Session stuck at startup', 'Agent needs attention']);
  });
});

function parseAppliedLines(stderrText) {
  return String(stderrText || '')
    .split(/\r?\n/)
    .filter(line => line.startsWith('hook_timing applied '))
    .map(line => JSON.parse(line.slice('hook_timing applied '.length)));
}

async function waitForAppliedLines(readStderr, count, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const parsed = parseAppliedLines(readStderr());
    if (parsed.length >= count) return parsed;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return parseAppliedLines(readStderr());
}

test('applied trace emits metadata-only record on stderr after durable save and releases queued submit', async () => {
  await withContext(async context => {
    let stderr = '';
    context.server.child.stderr.on('data', chunk => { stderr += chunk; });
    const made = await thread(context, { cli: 'codex' });
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'ready');
    const queued = await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Next workflow input' } });
    assert.equal(queued.status, 202);
    assert.equal(queued.body.queued, true);

    const deliveryId = '11111111-1111-4111-8111-111111111111';
    const traceId = '22222222-2222-4222-8222-222222222222';
    const bridgeStartedAt = '2026-12-05T18:00:00.000Z';
    const machineReceivedAt = '2026-12-05T18:00:00.050Z';
    const res = await event(context, made.id, lead.name, 'turn-ended', {
      delivery_id: deliveryId,
      reading: { account: lead.account, at: new Date().toISOString(), five_hour: 10, week: 20 },
      hook_timing: {
        trace_id: traceId,
        bridge_started_at: bridgeStartedAt,
        machine_received_at: machineReceivedAt,
        receipt_source: 'direct',
        provider: 'codex',
        provider_event: 'agent-turn-complete',
        provider_thread_id: '00000000-0000-4000-8000-000000000101',
        provider_turn_id: '00000000-0000-4000-8000-000000000102',
        secret_prompt: 'must-not-leak',
        synthetic_extra_field: 'must-be-excluded',
      },
    });
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, true);

    await waitForSubmitted(context, lead.name);
    assert.ok(context.machine.sessions.get(lead.name).submits.includes('Next workflow input'));

    const records = await waitForAppliedLines(() => stderr, 1);
    assert.equal(records.length, 1);
    const rec = records[0];
    assert.equal(rec.stage, 'applied');
    assert.equal(rec.session, lead.name);
    assert.equal(rec.delivery_id, deliveryId);
    assert.ok(Number.isFinite(Date.parse(rec.applied_at)));
    assert.equal(rec.trace_id, traceId);
    assert.equal(rec.bridge_started_at, bridgeStartedAt);
    assert.equal(rec.machine_received_at, machineReceivedAt);
    assert.equal(rec.receipt_source, 'direct');
    assert.equal(rec.provider, 'codex');
    assert.equal(rec.provider_event, 'agent-turn-complete');
    assert.equal(rec.provider_thread_id, '00000000-0000-4000-8000-000000000101');
    assert.equal(rec.provider_turn_id, '00000000-0000-4000-8000-000000000102');
    assert.equal(Object.hasOwn(rec, 'secret_prompt'), false);
    assert.equal(Object.hasOwn(rec, 'synthetic_extra_field'), false);
  });
});

test('applied trace persists turn end and delivery before next submit even when diagnostic sink stalls or fails', async () => {
  const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');
  for (const mode of ['stall', 'fail', 'sync-throw']) {
    await withContext(async context => {
      const made = await thread(context, { cli: 'codex' });
      let stalled = true;
      const pendingWrites = [];
      const dropped = [];
      const traceLogger = mode === 'sync-throw'
        ? { log() { throw new Error('sync logger failure'); }, flush: async () => {}, stats: () => ({ queued: 0, inFlight: 0, written: 0, dropped: 1 }) }
        : createAsyncTraceLogger({
            maxQueue: 1,
            onDrop: reason => dropped.push(reason),
            write: mode === 'stall'
              ? () => new Promise(resolve => { if (!stalled) resolve(); else pendingWrites.push(resolve); })
              : async () => { throw new Error('sink failed'); },
          });
      const hub = new Hub({ stateDir: context.state, traceLogger });
      const stored = await hub.thread(made.id);
      const lead = stored.sessions[0];
      lead.ready = true;
      lead.turn_ended = false;
      lead._lead_input_enrollment = { state: 'unsupported' };
      lead.queue = [{ text: 'Queued after end.', source: 'user', at: 'q1' }];
      stored.queues[lead.name] = lead.queue;
      await hub.save(stored);

      const deliveryId = '33333333-3333-4333-8333-333333333333';
      let persistedAtSubmit = null;
      let queuedStatsAtSubmit = null;
      const calls = [];
      hub.call = async (...args) => {
        if (args[1] === `/v1/lead-input/${encodeURIComponent(lead.name)}` && args[2] === 'GET') {
          throw Object.assign(new Error('not found'), { status: 404 });
        }
        calls.push(args);
        if (args[1].endsWith('/submit')) {
          persistedAtSubmit = JSON.parse(await fs.readFile(hub.threadPath(made.id), 'utf8'));
          queuedStatsAtSubmit = traceLogger.stats();
        }
        return { ok: true };
      };

      const result = await hub.event({
        thread_id: made.id,
        session: lead.name,
        type: 'turn-ended',
        delivery_id: deliveryId,
        hook_timing: {
          trace_id: '44444444-4444-4444-8444-444444444444',
          bridge_started_at: '2026-12-05T18:01:00.000Z',
          machine_received_at: '2026-12-05T18:01:00.050Z',
          receipt_source: 'raw-spool',
          provider: 'codex',
          provider_event: 'agent-turn-complete',
        },
      });
      assert.deepEqual(result, { ok: true });
      await waitForHubEffect(() => persistedAtSubmit, 'the next submit reads the saved receipt');
      assert.equal(calls.length, 1);
      assert.equal(withoutAppTrailer(calls[0][3].text), 'Queued after end.');
      assert.ok(persistedAtSubmit, 'submit must see persisted thread');
      assert.equal(persistedAtSubmit.sessions[0].turn_ended, true);
      assert.ok(persistedAtSubmit.delivered_ids.includes(deliveryId));
      assert.ok(queuedStatsAtSubmit.queued + queuedStatsAtSubmit.inFlight + queuedStatsAtSubmit.written + queuedStatsAtSubmit.dropped >= 1);

      if (mode === 'stall') {
        // Fill and overflow the bounded queue while stalled; hub.event must still succeed immediately.
        const second = await hub.event({
          thread_id: made.id,
          session: lead.name,
          type: 'turn-ended',
          delivery_id: '55555555-5555-4555-8555-555555555555',
          hook_timing: {
            trace_id: '66666666-6666-4666-8666-666666666666',
            bridge_started_at: '2026-12-05T18:01:01.000Z',
            machine_received_at: '2026-12-05T18:01:01.050Z',
            receipt_source: 'direct',
            provider: 'codex',
            provider_event: 'agent-turn-complete',
          },
        });
        assert.deepEqual(second, { ok: true });
        stalled = false;
        while (pendingWrites.length) pendingWrites.shift()();
      }
      await traceLogger.flush();
      if (mode === 'fail') assert.ok(dropped.includes('write-error'));
    });
  }
});

test('applied trace covers Claude turn-failed and valid limit-hit, and skips invalid limit-hit and unrecognized types', async () => {
  await withContext(async context => {
    let stderr = '';
    context.server.child.stderr.on('data', chunk => { stderr += chunk; });
    const made = await thread(context, { cli: 'claude' });
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'ready');

    const failId = '77777777-7777-4777-8777-777777777777';
    const failRes = await event(context, made.id, lead.name, 'turn-failed', {
      delivery_id: failId,
      error: 'API error',
      hook_timing: {
        trace_id: '88888888-8888-4888-8888-888888888888',
        bridge_started_at: '2026-12-05T18:02:00.000Z',
        machine_received_at: '2026-12-05T18:02:00.050Z',
        receipt_source: 'direct',
        provider: 'claude',
        provider_event: 'StopFailure',
        provider_session_id: '00000000-0000-4000-8000-000000000201',
      },
    });
    assert.equal(failRes.status, 202);

    const limitId = '99999999-9999-4999-8999-999999999999';
    const limitRes = await event(context, made.id, lead.name, 'limit-hit', {
      delivery_id: limitId,
      limited_until: new Date(Date.now() + 3600_000).toISOString(),
      hook_timing: {
        trace_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        bridge_started_at: '2026-12-05T18:02:05.000Z',
        machine_received_at: '2026-12-05T18:02:05.050Z',
        receipt_source: 'raw-spool',
        provider: 'claude',
        provider_event: 'StopFailure',
        provider_session_id: '00000000-0000-4000-8000-000000000201',
      },
    });
    assert.equal(limitRes.status, 202);

    // Invalid limit-hit (no usable limited_until) and unrecognized type must not trace.
    await event(context, made.id, lead.name, 'limit-hit', {
      delivery_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      limited_until: 'not-a-date',
      hook_timing: {
        trace_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        bridge_started_at: '2026-12-05T18:02:10.000Z',
        machine_received_at: '2026-12-05T18:02:10.050Z',
        receipt_source: 'direct',
        provider: 'claude',
        provider_event: 'StopFailure',
      },
    });
    await event(context, made.id, lead.name, 'unrecognized-event', {
      delivery_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      hook_timing: {
        trace_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        bridge_started_at: '2026-12-05T18:02:15.000Z',
        machine_received_at: '2026-12-05T18:02:15.050Z',
        receipt_source: 'direct',
        provider: 'claude',
        provider_event: 'Stop',
      },
    });

    const records = await waitForAppliedLines(() => stderr, 2);
    assert.deepEqual(records.map(r => r.delivery_id), [failId, limitId]);
    assert.deepEqual(records.map(r => r.provider_event), ['StopFailure', 'StopFailure']);
  });
});

test('stale end, failure, and limit events do not emit applied trace even when they record side effects', async () => {
  const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');
  await withContext(async context => {
    const lines = [];
    const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
    const { hub, made, lead } = await midTurnFixture(context);
    hub.traceLogger = traceLogger;
    await hub.sendNow(made.id, 'first');

    const baseTiming = {
      trace_id: '12121212-1212-4121-8121-121212121212',
      bridge_started_at: '2026-12-05T18:03:00.000Z',
      machine_received_at: '2026-12-05T18:03:00.050Z',
      receipt_source: 'direct',
    };
    const reading = { account: lead.account, at: new Date().toISOString(), five_hour: 42, week: 55 };
    await hub.event({
      thread_id: made.id,
      session: lead.name,
      type: 'turn-ended',
      turn_end_seq: 7,
      delivery_id: '13131313-1313-4131-8131-131313131313',
      context_tokens: 456,
      reading,
      hook_timing: { ...baseTiming, provider: 'codex', provider_event: 'agent-turn-complete' },
    });
    await hub.event({
      thread_id: made.id,
      session: lead.name,
      type: 'turn-failed',
      turn_end_seq: 6,
      delivery_id: '14141414-1414-4141-8141-141414141414',
      error: 'stale oops',
      hook_timing: { ...baseTiming, provider: 'codex', provider_event: 'agent-turn-complete' },
    });
    await hub.event({
      thread_id: made.id,
      session: lead.name,
      type: 'limit-hit',
      turn_end_seq: 7,
      delivery_id: '15151515-1515-4151-8151-151515151515',
      limited_until: new Date(Date.now() + 3600_000).toISOString(),
      reading,
      hook_timing: { ...baseTiming, provider: 'codex', provider_event: 'agent-turn-complete' },
    });

    await traceLogger.flush();
    assert.equal(lines.length, 0);
    const stored = await hub.thread(made.id);
    assert.equal(stored.sessions[0].turn_ended, false);
    assert.equal(stored.sessions[0].context_tokens, 456);
    assert.ok(stored.cards.some(c => c.title === "The lead's turn failed"));
  });
});

test('duplicate delivery_id and turn_id do not trace, and native provider IDs do not alter lifecycle or deduplication', async () => {
  const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');
  await withContext(async context => {
    const lines = [];
    const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
    const made = await thread(context, { cli: 'codex' });
    const hub = new Hub({ stateDir: context.state, traceLogger });
    const lead = (await hub.thread(made.id)).sessions[0];

    const d1 = '16161616-1616-4161-8161-161616161616';
    const d2 = '17171717-1717-4171-8171-171717171717';
    const d3 = '18181818-1818-4181-8181-181818181818';
    const timing = {
      trace_id: '19191919-1919-4191-8191-191919191919',
      bridge_started_at: '2026-12-05T18:04:00.000Z',
      machine_received_at: '2026-12-05T18:04:00.050Z',
      receipt_source: 'direct',
      provider: 'codex',
      provider_event: 'agent-turn-complete',
      provider_thread_id: '00000000-0000-4000-8000-000000000301',
      provider_turn_id: '00000000-0000-4000-8000-000000000302',
    };

    assert.deepEqual(await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: d1, turn_id: 5, hook_timing: timing }), { ok: true });
    assert.deepEqual(await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: d1, turn_id: 6, hook_timing: timing }), { ok: true, duplicate: true });
    assert.deepEqual(await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: d2, turn_id: 5, hook_timing: timing }), { ok: true, duplicate: true });
    // Same native provider_turn_id with new delivery_id and higher turn_id is accepted and traced.
    assert.deepEqual(await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: d3, turn_id: 6, hook_timing: timing }), { ok: true });

    await traceLogger.flush();
    const parsed = lines.map(line => JSON.parse(line.slice('hook_timing applied '.length)));
    assert.deepEqual(parsed.map(r => r.delivery_id), [d1, d3]);
    assert.equal(parsed[0].provider_turn_id, '00000000-0000-4000-8000-000000000302');
  });
});

test('applied trace enforces target provider consistency and required UUID/timestamp guards', async () => {
  const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');
  await withContext(async context => {
    const lines = [];
    const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
    const made = await thread(context, { cli: 'codex' });
    const hub = new Hub({ stateDir: context.state, traceLogger });
    const lead = (await hub.thread(made.id)).sessions[0];

    const validTiming = {
      trace_id: '20202020-2020-4202-8202-202020202020',
      bridge_started_at: '2026-12-05T18:05:00.000Z',
      machine_received_at: '2026-12-05T18:05:00.050Z',
      receipt_source: 'direct',
      provider: 'codex',
      provider_event: 'agent-turn-complete',
    };

    // Provider mismatch ('claude' on viewer 'gpt' target)
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: '21212121-2121-4212-8212-212121212121', hook_timing: { ...validTiming, provider: 'claude', provider_event: 'Stop' } });
    // Non-UUID delivery_id
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: 'not-a-uuid', hook_timing: validTiming });
    // Missing machine_received_at
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: '22222222-2222-4222-8222-222222222221', hook_timing: { ...validTiming, machine_received_at: undefined } });
    // Missing trace_id
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: '23232323-2323-4232-8232-232323232323', hook_timing: { ...validTiming, trace_id: undefined } });

    await traceLogger.flush();
    assert.equal(lines.length, 0);
  });
});

test('sign-in requests: (1) concurrent retry, (2) dismiss & restart, (5) unknown evidence, (6) supersede, (7) capacity disproval', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const settings = require('../app/settings.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => {
      s.assistant = 'on';
      s.accounts.push({ id: 'gpt-two', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false });
    });
    const machines = await hub.machines();
    const machineKey = Object.keys(machines)[0];
    let mode = 'target-claude';
    t.mock.method(balancer, 'choose', async (_hub, _thread, role) => {
      if (role !== 'lead') return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
      if (mode === 'target-claude') {
        return {
          wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
          signIn: { target: { provider: 'claude', account: 'default-claude', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'unknown') {
        return {
          wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
          signIn: { target: null, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'supersede-gpt') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'gpt-two', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'capacity-disproved') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: null, disproved: true, signedIn: ['default-gpt'] },
        };
      }
      return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-lifecycle', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      await sessions.startSession(hub, current, { role: 'lead', brief: '', tier: 'top' });
    });

    // (1) Concurrent/overlapping retries keep one request card ID and one notice.
    await Promise.all([sessions.retryWaiting(hub), sessions.retryWaiting(hub)]);
    let stored = await hub.thread(record.id);
    const firstCardId = stored.sessions[0].sign_in_request.card_id;
    assert.ok(firstCardId);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'sign_in').length, 1);
    assert.equal(stored._assistant_notices.length, 1);

    // (2) Dismiss closes card, keeps request active across retry and hub restart.
    await hub.dismiss(record.id, firstCardId);
    const restartedHub = new Hub({ stateDir: context.state });
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    const dismissedCard = stored.cards.find(c => c.id === firstCardId);
    assert.equal(dismissedCard.answered, true);
    assert.equal(dismissedCard.resolved_by, 'user');
    assert.equal(stored.sessions[0].sign_in_request.card_id, firstCardId);
    assert.equal(stored.sessions[0].sign_in_request.active, true);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
    assert.equal(stored._assistant_notices.length, 1);

    // (5) Temporary unknown evidence preserves the active occurrence.
    mode = 'unknown';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, firstCardId);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);

    // (6) Superseding a target closes the old card (if open) and creates a new request & notice.
    mode = 'supersede-gpt';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    const secondCardId = stored.sessions[0].sign_in_request.card_id;
    assert.notEqual(secondCardId, firstCardId);
    const secondCard = stored.cards.find(c => c.id === secondCardId);
    assert.equal(secondCard.answered, false);
    assert.match(secondCard.body, /GPT/);
    assert.match(secondCard.body, /work/);
    assert.match(secondCard.body, /Settings → AI providers → Accounts → Sign in/);
    assert.equal(stored._assistant_notices.length, 2);

    // (7) Another ready account signs in at capacity -> disproved closes the open request.
    mode = 'capacity-disproved';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);
    assert.equal(stored.cards.find(c => c.id === secondCardId).answered, true);
    assert.equal(stored.cards.find(c => c.id === secondCardId).resolved_by, 'app');
  });
});

test('sign-in requests: (4) confirmed sign-in before preflight refusal and version mismatch', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    const machines = await hub.machines();
    const machineKey = Object.keys(machines)[0];
    let phase = 'wait';
    t.mock.method(balancer, 'choose', async () => {
      if (phase === 'wait') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'default-gpt', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      return {
        provider: 'gpt',
        account: { id: 'default-gpt', provider: 'gpt', name: 'default' },
        slot: 'heavy',
        signIn: { target: null, disproved: true, signedIn: ['default-gpt'] },
      };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-preflight', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });

    // Preflight refusal after confirmed sign-in: request must already be closed.
    phase = 'select';
    const origCall = hub.call.bind(hub);
    let failMode = 'preflight';
    hub.call = async (machine, route, method, body, ...rest) => {
      if (route === '/v1/preflight' && failMode === 'preflight') {
        const err = new Error('preflight failed');
        err.status = 409;
        err.body = { output: 'refresh failed' };
        throw err;
      }
      if (route === '/v1/status' && failMode === 'version') {
        return { version: '0.0.0-old', commit: '0000000' };
      }
      return origCall(machine, route, method, body, ...rest);
    };

    await assert.rejects(
      hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      }),
      /Codex preflight failed/,
    );
    let stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.blocker_type === 'sign_in').answered, true);

    // Re-create request, then fail on version mismatch (/v1/status outOfDate).
    phase = 'wait';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card2 = stored.sessions[0].sign_in_request.card_id;
    assert.ok(card2);

    phase = 'select';
    failMode = 'version';
    await assert.rejects(
      hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      }),
      /machine service out of date/,
    );
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card2).answered, true);
  });
});

test('sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const settings = require('../app/settings.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    // Register local machine as 'hearth' in machines.json while thread.machine is 'hub'.
    const machines = await hub.machines();
    const firstKey = Object.keys(machines)[0];
    const entry = machines[firstKey];
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hearth: { ...entry, name: 'hearth' } }));
    await fs.writeFile(path.join(context.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port, secret_file: entry.secret_file }));
    await settings.update(hub, s => {
      s.assistant = 'on';
      s.accounts.push({ id: 'gpt-work', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false });
    });

    const origEligibilityDesc = Object.getOwnPropertyDescriptor(balancer, 'signInEligibility');
    balancer.signInEligibility = async (_hub, thread) => {
      const s = await settings.load(_hub);
      return {
        settings: s,
        machine: 'hearth',
        accounts: s.accounts.filter(a => !a.paused && s.harnesses[a.provider]),
      };
    };
    t.after(() => {
      if (origEligibilityDesc) Object.defineProperty(balancer, 'signInEligibility', origEligibilityDesc);
      else delete balancer.signInEligibility;
    });

    let machineCallsDuringRetry = 0;
    let offline = false;
    const origCall = hub.call.bind(hub);
    hub.call = async (...args) => {
      if (offline) { machineCallsDuringRetry++; throw new Error('ECONNREFUSED'); }
      return origCall(...args);
    };

    let chooseMode = 'target-work';
    t.mock.method(balancer, 'choose', async () => {
      if (chooseMode === 'target-work') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'gpt-work', machine: 'hearth' }, disproved: false, signedIn: [] },
        };
      }
      if (chooseMode === 'promote') {
        return {
          provider: 'claude',
          account: { id: 'default-claude', provider: 'claude', name: 'default' },
          slot: 'heavy',
          signIn: { target: null, disproved: false, signedIn: ['default-claude'] },
        };
      }
      return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-local', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });

    // (10) Registered local label 'hearth' appears in both card and notice.
    let stored = await hub.thread(record.id);
    const card1 = stored.cards.find(c => c.blocker_type === 'sign_in');
    assert.match(card1.body, /on hearth in Settings → AI providers → Accounts → Sign in/);
    assert.match(stored._assistant_notices[0].text, /on hearth in Settings → AI providers → Accounts → Sign in/);

    // (9) Rename + new collision refreshes active card text without changing ID or duplicating notice.
    await settings.update(hub, s => {
      s.accounts.find(a => a.id === 'gpt-work').name = 'shared';
      s.accounts.push({ id: 'gpt-other', provider: 'gpt', name: 'shared', plan: 'unknown', weight: 1, paused: false });
    });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, card1.id);
    const refreshedCard = stored.cards.find(c => c.id === card1.id);
    assert.match(refreshedCard.body, /shared \(gpt-work\)/);
    assert.equal(stored._assistant_notices.length, 1);

    // (8) Dismiss, then pause while machine is offline -> local reconciliation closes occurrence before machine call.
    await hub.dismiss(record.id, card1.id);
    offline = true;
    chooseMode = 'none';
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'gpt-work').paused = true; });
    machineCallsDuringRetry = 0;
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);

    // Unpause and bring machine back online -> recurrence creates new card ID and new notice.
    offline = false;
    chooseMode = 'target-work';
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'gpt-work').paused = false; });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card2Id = stored.sessions[0].sign_in_request.card_id;
    assert.notEqual(card2Id, card1.id);
    assert.equal(stored._assistant_notices.length, 2);

    // Remove account while offline -> clears occurrence.
    offline = true;
    chooseMode = 'none';
    await settings.update(hub, s => { s.accounts = s.accounts.filter(a => a.id !== 'gpt-work'); });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card2Id).answered, true);

    // (11a) Alternate promotion closes request in same save.
    offline = false;
    await settings.update(hub, s => { s.accounts.push({ id: 'gpt-work', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false }); });
    chooseMode = 'target-work';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card3Id = stored.sessions[0].sign_in_request.card_id;
    chooseMode = 'promote';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].status, 'ready');
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card3Id).answered, true);

    // (11b) Stopping a waiting session closes its sign-in request in same save.
    const record2 = threads.emptyThread({ project: '/tmp/signin-stop', machine: 'hub' });
    await hub.save(record2);
    chooseMode = 'target-work';
    await hub.withThread(record2.id, async () => {
      await sessions.startSession(hub, await hub.thread(record2.id), { role: 'lead', brief: '', tier: 'top' });
    });
    let stoppedStored = await hub.thread(record2.id);
    const stopCardId = stoppedStored.sessions[0].sign_in_request.card_id;
    await hub.withThread(record2.id, async () => {
      const current = await hub.thread(record2.id);
      await sessions.stopManagedSession(hub, current, current.sessions[0]);
    });
    stoppedStored = await hub.thread(record2.id);
    assert.equal(stoppedStored.sessions[0].status, 'stopped');
    assert.equal(stoppedStored.sessions[0].sign_in_request, undefined);
    assert.equal(stoppedStored.cards.find(c => c.id === stopCardId).answered, true);
  });
});

test('sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const entry = Object.values(await hub.machines())[0];
    // Registry key 'hearth' differs from the entry's own name; the key is the label.
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hearth: { ...entry, name: 'Hearth Box' } }));
    await fs.writeFile(path.join(context.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port, secret_file: entry.secret_file }));
    await settings.update(hub, (s) => {
      s.assistant = 'on';
      s.lead_order = ['claude', 'gpt'];
    });
    const status = context.machine.status;
    const evidence = ({ claudeTool = 'ready', claude = 'signed_out', gpt = 'signed_out' }) => {
      status.claude = { installed: true, logged_in: claude === 'signed_in', tool_observation: claudeTool };
      status.codex = { installed: true, logged_in: gpt === 'signed_in', tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', logged_in: claude === 'signed_in', login_observation: claude },
        { id: 'default-gpt', cli: 'codex', logged_in: gpt === 'signed_in', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };
    const request = async (id) => {
      const stored = await hub.thread(id);
      const req = stored.sessions[0].sign_in_request;
      return { stored, req, card: req && stored.cards.find((c) => c.id === req.card_id) };
    };

    evidence({});
    const record = threads.emptyThread({ project: '/tmp/signin-integrated', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });
    let seen = await request(record.id);
    assert.equal(seen.stored.sessions[0].status, 'waiting');
    assert.deepEqual({ provider: seen.req.provider, account: seen.req.account, machine: seen.req.machine }, { provider: 'claude', account: 'default-claude', machine: 'hearth' });
    assert.match(seen.card.body, /default on hearth in Settings/);
    assert.doesNotMatch(seen.card.body, /Hearth Box/);
    assert.equal(seen.stored._assistant_notices.length, 1);
    const firstCard = seen.card.id;

    // The same evidence again keeps the same pair and adds no notice.
    usage.clearCache(hub);
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.equal(seen.card.id, firstCard);
    assert.equal(seen.stored._assistant_notices.length, 1);

    // The claude tool goes missing: the target moves to gpt, the old card closes, a new pair appears.
    evidence({ claudeTool: 'missing' });
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.deepEqual({ provider: seen.req.provider, account: seen.req.account }, { provider: 'gpt', account: 'default-gpt' });
    assert.notEqual(seen.card.id, firstCard);
    assert.equal(seen.stored.cards.find((c) => c.id === firstCard).answered, true);
    assert.equal(seen.stored.cards.filter((c) => c.blocker_type === 'sign_in' && !c.answered).length, 1);
    assert.match(seen.card.body, /on hearth in Settings/);
    assert.equal(seen.stored._assistant_notices.length, 2);

    // gpt signs in and has room: the lead starts and the request closes with its card.
    evidence({ claudeTool: 'missing', gpt: 'signed_in' });
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.notEqual(seen.stored.sessions[0].status, 'waiting');
    assert.equal(seen.req, undefined);
    assert.equal(seen.stored.cards.filter((c) => c.blocker_type === 'sign_in' && !c.answered).length, 0);
  });
});

test('sign-in requests: fresh fallback selection clears the request before preflight refusal', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const status = context.machine.status;

    await settings.update(hub, (s) => {
      s.assistant = 'on';
      s.lead_order = ['claude', 'gpt'];
    });
    const evidence = (claude, gpt, gptLoggedIn = gpt === 'signed_in') => {
      status.claude = { installed: true, logged_in: claude === 'signed_in', tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: gptLoggedIn, tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: claude },
        { id: 'default-gpt', cli: 'codex', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };

    evidence('signed_out', 'signed_out');
    const record = threads.emptyThread({ project: '/tmp/signin-fallback', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });
    const waiting = await hub.thread(record.id);
    const request = waiting.sessions[0].sign_in_request;
    assert.equal(request.account, 'default-claude');
    assert.equal(waiting.cards.find(c => c.id === request.card_id).answered, false);

    const now = new Date();
    await usage.record(hub, {
      account: 'default-claude',
      at: now.toISOString(),
      five_hour: { used: 100, resets_at: new Date(now.getTime() + 3600000).toISOString() },
    });
    // The original selection sees an admissible GPT account, and only unknown explicit evidence
    // for it. While that preflight is running, Claude signs in but has no room to start.
    evidence('signed_out', undefined, true);
    const originalCall = hub.call.bind(hub);
    t.mock.method(hub, 'call', async (machine, route, ...args) => {
      if (route === '/v1/preflight') {
        evidence('signed_in', undefined, true);
        throw new Error('fixture preflight refusal');
      }
      return originalCall(machine, route, ...args);
    });
    await assert.rejects(hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      const target = current.sessions[0];
      await sessions.startSession(hub, current, { ...target.pending_start, _waiting: target });
    }), /Codex preflight failed/);

    const stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === request.card_id).answered, true);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'codex_preflight' && !c.answered).length, 1);
  });
});

test('sign-in requests: fallback closes a different explicit target without offering it until retry', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const status = context.machine.status;
    await settings.update(hub, s => { s.assistant = 'on'; s.lead_order = ['claude', 'gpt']; });
    const evidence = (gpt, gptLoggedIn) => {
      status.claude = { installed: true, logged_in: false, tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: gptLoggedIn, tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };
    evidence('signed_out', false);
    const record = threads.emptyThread({ project: '/tmp/signin-fallback-target', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
    const initial = await hub.thread(record.id);
    const request = initial.sessions[0].sign_in_request;
    assert.equal(request.account, 'default-claude');
    const now = new Date();
    await usage.record(hub, { account: 'default-claude', at: now.toISOString(), five_hour: { used: 100, resets_at: new Date(now.getTime() + 3600000).toISOString() } });
    evidence(undefined, true);
    const originalCall = hub.call.bind(hub);
    t.mock.method(hub, 'call', async (machine, route, ...args) => {
      if (route === '/v1/preflight') {
        evidence('signed_out', false);
        throw new Error('fixture preflight refusal');
      }
      return originalCall(machine, route, ...args);
    });
    await assert.rejects(hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
    }), /Codex preflight failed/);
    let stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === request.card_id).answered, true);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'sign_in').length, 1);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'codex_preflight' && !c.answered).length, 1);
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.account, 'default-gpt');
    assert.notEqual(stored.sessions[0].sign_in_request.card_id, request.card_id);
  });
});

test('sign-in requests: suppressed fallback retains the same target and unknown evidence', async () => {
  const { reconcileSelection } = require('../app/signin-requests.js');
  const target = { provider: 'claude', account: 'default-claude', machine: 'hub' };
  const waiting = { sign_in_request: { ...target, card_id: 'card', active: true } };
  const thread = { cards: [{ id: 'card', answered: false }] };
  for (const selection of [{ wait: {}, signIn: { target } }, { wait: {}, signIn: {} }]) {
    assert.deepEqual(await reconcileSelection({}, thread, waiting, selection, { offerRequest: false }), { changed: false });
    assert.equal(waiting.sign_in_request.card_id, 'card');
    assert.equal(thread.cards[0].answered, false);
  }
});

test('sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains', async () => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => { s.lead_order = ['claude', 'gpt']; });
    const status = context.machine.status;
    const evidence = (claudeTool, gptTool) => {
      status.claude = { installed: claudeTool !== 'missing', logged_in: false, tool_observation: claudeTool };
      status.codex = { installed: true, logged_in: false, tool_observation: gptTool };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: 'signed_out' },
      ];
      usage.clearCache(hub);
    };
    for (const unavailable of ['missing', 'outdated']) {
      evidence('ready', 'ready');
      const record = threads.emptyThread({ project: `/tmp/signin-${unavailable}`, machine: 'hub' });
      await hub.save(record);
      await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
      let stored = await hub.thread(record.id);
      const cardId = stored.sessions[0].sign_in_request.card_id;
      evidence('failed', 'ready');
      await hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      });
      stored = await hub.thread(record.id);
      assert.equal(stored.sessions[0].sign_in_request.card_id, cardId);
      assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
      evidence(unavailable, 'failed');
      await hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      });
      stored = await hub.thread(record.id);
      const publicSession = sessions.publicSession(stored.sessions[0]);
      assert.equal(stored.sessions[0].sign_in_request, undefined);
      assert.equal(stored.cards.find(c => c.id === cardId).answered, true);
      assert.equal(publicSession.waiting_for_sign_in, undefined);
      assert.equal(publicSession.waiting_reason, 'no account has room');
    }
  });
});

test('sign-in requests: capacity loss clears the target despite an unknown fallback and can recur', async () => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => { s.lead_order = ['claude', 'gpt']; });
    const status = context.machine.status;
    const evidence = (gptTool) => {
      status.claude = { installed: true, logged_in: false, tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: false, tool_observation: gptTool };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: 'signed_out' },
      ];
      usage.clearCache(hub);
    };
    const retry = async (id) => hub.withThread(id, async () => {
      const current = await hub.thread(id);
      await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
    });
    evidence('ready');
    const record = threads.emptyThread({ project: '/tmp/signin-capacity', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
    let stored = await hub.thread(record.id);
    const cardId = stored.sessions[0].sign_in_request.card_id;
    evidence('failed');
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, cardId);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
    await usage.record(hub, { account: 'default-claude', at: new Date().toISOString(), week: { used: 100, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    usage.clearCache(hub);
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === cardId).answered, true);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_reason, 'no account has room');
    await usage.record(hub, { account: 'default-claude', at: new Date(Date.now() + 1000).toISOString(), week: { used: 0, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    evidence('ready');
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.account, 'default-claude');
    assert.notEqual(stored.sessions[0].sign_in_request.card_id, cardId);
  });
});

test('usage event receipt time is captured before waiting for the thread lock', async (t) => {
  const now = Date.now(); t.mock.timers.enable({ apis: ['Date'], now });
  const hub = new Hub({ stateDir: await makeTemp('hub-receipt-') }); await hub.state.init();
  const sessions = require('../app/sessions.js');
  const originalEvent = sessions.event, originalRetry = sessions.retryWaiting;
  let received;
  try {
    sessions.event = async (_hub, _payload, receipt) => { received = receipt; return {}; };
    sessions.retryWaiting = async () => {};
    hub.withThread = async (_id, callback) => { t.mock.timers.setTime(now + 60000); return callback(); };
    await hub.event({ thread_id: 'queued', reading: { account: 'default-gpt' } });
    assert.equal(received, new Date(now).toISOString());
  } finally { sessions.event = originalEvent; sessions.retryWaiting = originalRetry; }
});

test('steady-state private-secret, queue-retry, quiet, live-restart, and pollDead ticks do zero archive reads above cache capacity', async () => {
  const dir = await makeTemp('hub-steady-archive-');
  const hub = new Hub({ stateDir: dir, maxCacheEntries: 5 });
  await hub.state.init();

  await hub.save({
    id: 'active-hot',
    title: 'Active Hot',
    archived: false,
    machine: 'hub',
    sessions: [{ name: 'wc-active-lead', role: 'lead', live: true, status: 'ready', queue: [] }],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  for (let i = 0; i < 12; i += 1) {
    await fs.writeFile(
      hub.threadPath(`archived-${i}`),
      JSON.stringify({
        id: `archived-${i}`,
        title: `Archived ${i}`,
        archived: true,
        machine: 'hub',
        sessions: [{ name: `s-${i}`, role: 'lead', live: false, status: 'ended', queue: [{ text: 'old' }] }],
        private_secret_admissions: { a1: { admission_id: 'a1', state: 'waiting' } },
        cards: [],
        pinned: {},
        queues: {},
        sent: [],
      }),
    );
  }

  let listedCalls = 0;
  hub.call = async (machine, route, method) => {
    if (machine === 'hub' && route === '/v1/sessions' && method === 'GET') {
      listedCalls += 1;
      return [{ name: 'wc-active-lead', running: true, cli_session_id: 'remote-cli-1' }];
    }
    return {};
  };

  await hub.init();
  // One warm pollDead populates remote metadata on active-hot so steady-state pollDead is a pure read check.
  await hub.pollDead();
  assert.equal((await hub.threadSnapshot('active-hot')).sessions[0].cli_session_id, 'remote-cli-1');

  let readdirs = 0;
  let archiveStats = 0;
  let archiveReads = 0;
  let activeReads = 0;
  const origReaddir = fs.readdir;
  const origStat = fs.stat;
  const origRead = fs.readFile;
  fs.readdir = async (...args) => {
    if (String(args[0]).startsWith(hub.threadsDir)) readdirs += 1;
    return origReaddir(...args);
  };
  fs.stat = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir) && !target.endsWith('/active-hot.json')) archiveStats += 1;
    return origStat(...args);
  };
  fs.readFile = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir)) {
      if (target.endsWith('/active-hot.json')) activeReads += 1;
      else archiveReads += 1;
    }
    return origRead(...args);
  };

  try {
    const beforeListed = listedCalls;
    await require('../app/private-secrets.js').reconcileAll(hub);
    await hub.retryQueues();
    await require('../app/quiet.js').checkQuiet(hub);
    await require('../app/live-restart.js').reconcilePending(hub);
    // The four work-indexed sweeps touch neither the archive nor the idle active thread.
    assert.equal(activeReads, 0);

    await hub.pollDead();

    assert.equal(listedCalls, beforeListed + 1);
    assert.equal(readdirs, 0);
    assert.equal(archiveStats, 0);
    assert.equal(archiveReads, 0);
    // pollDead locks and reads only non-archived threads (1 active thread, 0 archived threads).
    assert.equal(activeReads, 1);
    assert.ok(hub.state.threadCache.size <= 5);
    const readsBeforeHotSnap = activeReads;
    assert.equal((await hub.threadSnapshot('active-hot')).title, 'Active Hot');
    assert.equal(activeReads, readsBeforeHotSnap);
  } finally {
    fs.readdir = origReaddir;
    fs.stat = origStat;
    fs.readFile = origRead;
    await hub.close();
  }
});

test('pollDead processes archived explicit post_verify cancellations without scanning idle archive', async () => {
  const dir = await makeTemp('hub-polldead-pv-cancel-');
  const hub = new Hub({ stateDir: dir, maxCacheEntries: 4 });
  await hub.state.init();

  for (let i = 0; i < 10; i += 1) {
    await fs.writeFile(
      hub.threadPath(`idle-arch-${i}`),
      JSON.stringify({
        id: `idle-arch-${i}`,
        archived: true,
        machine: 'hub',
        sessions: [{ name: `s-${i}`, role: 'lead', live: false, status: 'ended' }],
        cards: [],
        pinned: {},
        queues: {},
        sent: [],
      }),
    );
  }
  await hub.save({
    id: 'arch-cancel',
    archived: true,
    machine: 'hub',
    sessions: [
      { name: 'pv-1', role: 'verifier', live: true, status: 'ready', post_verify_card: 'card-1', post_verify_cancel_pending: true, unanswered_start: { body: {} }, queue: [] },
    ],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });

  const deletes = [];
  hub.call = async (_machine, route, method) => {
    if (method === 'DELETE') {
      deletes.push(route);
      return { ok: true };
    }
    return [];
  };

  await hub.init();

  let readdirs = 0;
  let idleArchiveReads = 0;
  const origReaddir = fs.readdir;
  const origRead = fs.readFile;
  fs.readdir = async (...args) => {
    if (String(args[0]).startsWith(hub.threadsDir)) readdirs += 1;
    return origReaddir(...args);
  };
  fs.readFile = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir) && target.includes('idle-arch-')) idleArchiveReads += 1;
    return origRead(...args);
  };

  try {
    await hub.pollDead();
    assert.equal(readdirs, 0);
    assert.equal(idleArchiveReads, 0);
    assert.deepEqual(deletes, ['/v1/sessions/pv-1']);
    const after = await hub.thread('arch-cancel');
    assert.equal(after.sessions[0].live, false);
    assert.equal(after.sessions[0].post_verify_cancel_pending, undefined);
    assert.equal(hub.threadWork.has('post_verify_cancel', 'arch-cancel'), false);
  } finally {
    fs.readdir = origReaddir;
    fs.readFile = origRead;
    await hub.close();
  }
});

test('scheduled queue, quiet, private-secret, and poll timers enforce non-overlap with failing and slow siblings and scope 404 pruning', async () => {
  const dir = await makeTemp('hub-scheduled-nonoverlap-');
  const intervals = new Map();
  const origSetInterval = global.setInterval;
  global.setInterval = (fn, ms) => {
    const handle = origSetInterval(fn, ms);
    if (!intervals.has(ms)) intervals.set(ms, []);
    intervals.get(ms).push(fn);
    return handle;
  };
  const hub = new Hub({ stateDir: dir, queueRetryInterval: 5123 });
  hub.privateSecretInterval = 3123;
  let slowQueueEntered, releaseSlowQueue;
  let slowSecretEntered, releaseSlowSecret;
  let slowPollEntered, releaseSlowPoll;
  try {
    await hub.state.init();
    await hub.save({
      id: 'fail-cand',
      archived: false,
      machine: 'missing-machine',
      sessions: [
        { name: 'w-fail', role: 'worker', live: true, ready: true, turn_ended: true, started_by: 'lead', owes_reply: true, quiet_check_at: '2020-01-01T00:00:00Z', queue: [{ text: 'hi' }] },
      ],
      private_secret_admissions: {
        a1: { admission_id: 'a1', state: 'waiting', machine: 'missing-machine', dispatch: { instance: 'i1', broker_deadline: 9999999999999 } },
      },
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
    await hub.save({
      id: 'slow-cand',
      archived: false,
      machine: 'hub',
      sessions: [
        { name: 'w-slow', role: 'worker', live: true, ready: true, turn_ended: true, started_by: 'lead', owes_reply: true, quiet_check_at: '2020-01-01T00:00:00Z', queue: [{ text: 'slow' }] },
      ],
      private_secret_admissions: {
        a2: { admission_id: 'a2', state: 'waiting', machine: 'hub', dispatch: { instance: 'i2', broker_deadline: 9999999999999 } },
      },
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });

    const slowQueueStarted = new Promise((r) => { slowQueueEntered = r; });
    const slowQueueGate = new Promise((r) => { releaseSlowQueue = r; });
    const slowSecretStarted = new Promise((r) => { slowSecretEntered = r; });
    const slowSecretGate = new Promise((r) => { releaseSlowSecret = r; });
    const slowPollStarted = new Promise((r) => { slowPollEntered = r; });
    const slowPollGate = new Promise((r) => { releaseSlowPoll = r; });

    let holdSlow = false;
    let queueSubmits = 0;
    let secretCalls = 0;
    let pollCalls = 0;
    hub.client.privateSecret = async (machine) => {
      if (machine === 'missing-machine') {
        const err = new Error('unknown machine');
        err.status = 404;
        throw err;
      }
      secretCalls += 1;
      if (holdSlow) {
        slowSecretEntered();
        await slowSecretGate;
      }
      return { ok: true, instance: 'i2', state: 'pending', code: '1234' };
    };
    hub.call = async (machine, route, method) => {
      if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
      if (machine === 'missing-machine') {
        const err = new Error('unknown machine');
        err.status = 404;
        throw err;
      }
      if (route.includes('/submit')) {
        queueSubmits += 1;
        if (holdSlow) {
          slowQueueEntered();
          await slowQueueGate;
        }
        return {};
      }
      if (route === '/v1/sessions' && method === 'GET') {
        pollCalls += 1;
        if (holdSlow) {
          slowPollEntered();
          await slowPollGate;
        }
        return [{ name: 'w-slow', running: true }];
      }
      return {};
    };

    await hub.init();
    await hub.privateSecretPromise;
    holdSlow = true;
    queueSubmits = 0;
    secretCalls = 0;
    pollCalls = 0;

    // Non-thread 404 from missing-machine must not prune fail-cand from threadWork.
    const queueTick = intervals.get(5123)[0];
    const secretTick = intervals.get(3123)[0];
    const pollTick = intervals.get(10_000)[0];

    queueTick();
    await slowQueueStarted;
    assert.equal(hub.queueRetryRuns.size, 1);
    queueTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(queueSubmits, 1);
    releaseSlowQueue();
    await Promise.all(hub.queueRetryRuns);

    secretTick();
    await slowSecretStarted;
    assert.ok(hub.privateSecretPromise);
    secretTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(secretCalls, 1);
    releaseSlowSecret();
    await hub.privateSecretPromise;

    pollTick();
    await slowPollStarted;
    assert.equal(hub.pollRuns.size, 1);
    pollTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(pollCalls, 1);
    releaseSlowPoll();
    await Promise.all(hub.pollRuns);

    await hub.close();

    assert.equal(hub.threadWork.has('queue_retry', 'fail-cand'), true);
    assert.equal(hub.threadWork.has('private_secret', 'fail-cand'), true);
  } finally {
    releaseSlowQueue?.();
    releaseSlowSecret?.();
    releaseSlowPoll?.();
    global.setInterval = origSetInterval;
    await hub.close();
  }
});

test('state deleteThread fires afterThreadDelete and removes thread from threadWork', async () => {
  const dir = await makeTemp('hub-delete-signal-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  await hub.save({
    id: 'doomed',
    archived: false,
    machine: 'hub',
    sessions: [],
    asides: [],
    pending_cancels: ['turn-1'],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  assert.equal(hub.threadWork.has('aside_cancel', 'doomed'), true);

  const deleted = [];
  const prevDelete = hub.state.afterThreadDelete;
  hub.state.afterThreadDelete = (id) => {
    deleted.push(id);
    prevDelete?.(id);
  };

  await hub.state.deleteThread('doomed');
  assert.deepEqual(deleted, ['doomed']);
  assert.equal(hub.threadWork.has('aside_cancel', 'doomed'), false);
  await hub.close();
});

test('live HTTP GET /threads/:id/chat supports ETag 304, auth/404 guards, stub fields, and cross-thread dependencies', async () => {
  const binDir = await makeTemp('hub-fake-gh-');
  await fs.writeFile(
    path.join(binDir, 'gh'),
    `#!/bin/sh
case "$3" in
  */42) B=$(cat "${binDir}/b42"); O="${'a'.repeat(40)}" ;;
  */43) B=$(cat "${binDir}/b43"); O="${'b'.repeat(40)}" ;;
  *) B="main"; O="${'0'.repeat(40)}" ;;
esac
echo "{\\"number\\":42,\\"title\\":\\"PR\\",\\"state\\":\\"OPEN\\",\\"mergeStateStatus\\":\\"CLEAN\\",\\"statusCheckRollup\\":[],\\"author\\":{\\"login\\":\\"u\\"},\\"headRefName\\":\\"$B\\",\\"headRefOid\\":\\"$O\\",\\"baseRefName\\":\\"main\\",\\"isCrossRepository\\":false,\\"isDraft\\":false}"
`,
    { mode: 0o755 },
  );
  await withContext(async (context) => {
    const fetchChat = async (id, { token = context.server.token, ifNoneMatch } = {}) => {
      const url = new URL(`${context.server.url}/api/threads/${id}/chat`);
      if (token) url.searchParams.set('token', token);
      const headers = {};
      if (ifNoneMatch !== undefined) headers['if-none-match'] = ifNoneMatch;
      const res = await fetch(url, { headers });
      const buf = Buffer.from(await res.arrayBuffer());
      return {
        status: res.status,
        headers: res.headers,
        body: buf,
        json: buf.length ? JSON.parse(buf.toString('utf8')) : null,
      };
    };

    const parent = await thread(context, { title: 'Parent' });
    await fs.writeFile(path.join(binDir, 'b42'), `wc/${parent.id}`);
    const parentLead = parent.sessions[0].name;
    const stubCardRes = await card(context, parent.id, parentLead, {
      kind: 'stub',
      title: 'Stub Child',
      summary: 'Follow-up work',
      depends_on_parent: false,
    });
    assert.equal(stubCardRes.status, 202);
    const listRes = await api(context, '/threads');
    const childId = listRes.body.threads.find((t) => t.parent === parent.id)?.id;
    assert.ok(childId);

    // 1. Ordinary one-shot GET returns 200 with ETag, no-store, stub fields, and no private keys
    const r1 = await fetchChat(childId);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('cache-control'), 'no-store');
    assert.match(r1.headers.get('content-type') || '', /^application\/json/);
    const etag1 = r1.headers.get('etag');
    assert.ok(etag1);
    assert.equal(r1.json.thread.stub_text, 'Follow-up work');
    assert.deepEqual(r1.json.thread.stub_attachments, []);
    assert.equal(r1.json.thread._live_restart, undefined);
    assert.equal(r1.json.thread._assistant_notices, undefined);
    assert.equal(r1.json.thread.parent_pr_url, null);

    // 2. Repeated poll with matching If-None-Match returns empty 304
    const r2 = await fetchChat(childId, { ifNoneMatch: etag1 });
    assert.equal(r2.status, 304);
    assert.equal(r2.headers.get('cache-control'), 'no-store');
    assert.equal(r2.headers.get('etag'), etag1);
    assert.equal(r2.body.length, 0);

    // 3. Bad auth and missing thread never return 304 even with matching/wildcard If-None-Match
    const badAuth = await fetchChat(childId, { token: 'wrong-token', ifNoneMatch: '*' });
    assert.ok(badAuth.status === 401 || badAuth.status === 403);
    const missing = await fetchChat('no-such-thread', { ifNoneMatch: '*' });
    assert.equal(missing.status, 404);

    // 4. Cross-thread dependency (parent done card PR) invalidates child without writing child
    const doneRes = await card(context, parent.id, parentLead, {
      kind: 'done',
      title: 'Parent finished.',
      can_do: ['Merge'],
      left_as_is: ['None'],
      pr_url: 'https://github.com/o/r/pull/42',
      head: 'a'.repeat(40),
    });
    assert.equal(doneRes.status, 202, JSON.stringify(doneRes.body));
    const r3 = await fetchChat(childId, { ifNoneMatch: etag1 });
    assert.equal(r3.status, 200);
    assert.equal(r3.json.thread.parent_pr_url, 'https://github.com/o/r/pull/42');
    const r4 = await fetchChat(childId, { ifNoneMatch: r3.headers.get('etag') });
    assert.equal(r4.status, 304);
    assert.equal(r4.body.length, 0);

    // 5. Cross-thread assistant notice write and deletion without writing assistant thread
    await api(context, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const assistantRes = await api(context, '/assistant');
    assert.equal(assistantRes.status, 200);
    const assistantId = assistantRes.body.thread;
    const a1 = await fetchChat(assistantId);
    assert.equal(a1.status, 200);
    const aEtag1 = a1.headers.get('etag');
    const a2 = await fetchChat(assistantId, { ifNoneMatch: aEtag1 });
    assert.equal(a2.status, 304);

    const src = await thread(context, { title: 'Notice Source' });
    await fs.writeFile(path.join(binDir, 'b43'), `wc/${src.id}`);
    const srcDone = await card(context, src.id, src.sessions[0].name, {
      kind: 'done',
      title: 'Source done.',
      can_do: ['Merge'],
      left_as_is: ['None'],
      pr_url: 'https://github.com/o/r/pull/43',
      head: 'b'.repeat(40),
    });
    assert.equal(srcDone.status, 202);
    const a3 = await fetchChat(assistantId, { ifNoneMatch: aEtag1 });
    assert.equal(a3.status, 200);
    assert.ok(a3.json.items.some((item) => item.type === 'notice' && item.thread === src.id));
    const aEtag2 = a3.headers.get('etag');
    const a4 = await fetchChat(assistantId, { ifNoneMatch: aEtag2 });
    assert.equal(a4.status, 304);
    assert.equal(a4.body.length, 0);
  }, { env: { PATH: `${binDir}:${process.env.PATH}` } });
});

test('Hub conditionalChat skips assembly/serialization on repeated large 304s, preserves handoff/transcript locks, and cleans up on close', async () => {
  const { PassThrough } = require('node:stream');
  const chatModule = require('../app/chat.js');
  const chatCacheModule = require('../app/chat-cache.js');
  const { handle: handleRoute } = require('../app/routes.js');
  const dir = await makeTemp('hub-cond-chat-');
  const worktree = path.join(dir, 'repo');
  await fs.mkdir(path.join(worktree, 'docs', 'plans', 'large-slug'), { recursive: true });
  await fs.writeFile(path.join(worktree, 'docs', 'plans', 'large-slug', 'PLAN.md'), '---\nstatus: planning\n---\n');
  const hub = new Hub({ stateDir: dir });

  const largeLines = Array.from({ length: 200 }, (_, i) => JSON.stringify({
    type: 'user',
    origin: { kind: 'human' },
    timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
    message: { content: `msg-${i}-${'x'.repeat(200)}` },
  })).join('\n');

  await hub.save({
    id: 'large-t',
    archived: false,
    machine: 'm',
    project: worktree,
    worktree,
    slug: 'large-slug',
    sessions: [{ name: 'wc-large-t-lead', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z' }],
    asides: [],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  await hub.save({
    id: 'assistant-t',
    assistant: true,
    archived: false,
    machine: 'm',
    sessions: [],
    asides: [],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  for (let i = 0; i < 10; i++) {
    await hub.save({
      id: `arch-${i}`,
      archived: true,
      machine: 'm',
      sessions: [],
      asides: [],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
  }

  await hub.init();
  assert.equal(hub.assistantNotices.isReady(), true);

  hub.call = async (_m, route) => (
    route.includes('?known=g1:') ? { unchanged: true, gen: 'g1', end: 200 } : { gen: 'g1', end: 200, data: largeLines }
  );

  let assembleCount = 0;
  let serializeCount = 0;
  let chatThreadLockCount = 0;
  let transcriptReadLockCount = 0;
  const origAssemble = chatModule.assembleChatFromDeps;
  const origSerialize = chatCacheModule.serializeChatResponse;
  const origWithChatThread = hub.withChatThread.bind(hub);
  const origWithTranscriptRead = hub.withTranscriptRead.bind(hub);
  hub.withChatThread = (id, op) => { chatThreadLockCount += 1; return origWithChatThread(id, op); };
  hub.withTranscriptRead = (id, op) => { transcriptReadLockCount += 1; return origWithTranscriptRead(id, op); };

  const invoke = async (id, ifNoneMatch) => {
    const req = Object.assign(new PassThrough(), {
      method: 'GET',
      headers: ifNoneMatch ? { 'if-none-match': ifNoneMatch } : {},
    });
    req.end();
    let status = 0;
    let headers = {};
    const chunks = [];
    const res = {
      writeHead(code, hdrs) { status = code; headers = hdrs; },
      end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); },
    };
    await handleRoute(hub, req, res, new URL(`http://127.0.0.1/wheelchair/api/threads/${id}/chat`));
    return { status, headers, body: Buffer.concat(chunks) };
  };

  try {
    // Spy on hub.chatCache / conditionalChat via hub.conditionalChat
    const origCond = hub.conditionalChat.bind(hub);
    hub.conditionalChat = async (id, opts) => {
      const res = await origCond(id, opts);
      if (!res.cacheHit && res.status === 200) assembleCount += 1;
      if (res.status === 200 && !res.cacheHit) serializeCount += 1;
      return res;
    };

    const first = await invoke('large-t');
    assert.equal(first.status, 200);
    assert.equal(assembleCount, 1);
    assert.equal(serializeCount, 1);
    assert.equal(transcriptReadLockCount, 1);
    assert.equal(chatThreadLockCount, 0);

    for (let i = 0; i < 5; i++) {
      const hit = await invoke('large-t', first.headers.etag);
      assert.equal(hit.status, 304);
      assert.equal(hit.body.length, 0);
    }
    assert.equal(assembleCount, 1);
    assert.equal(serializeCount, 1);

    // Preserves withChatThread when runningHandoffOps has id
    hub.handoffStatus.set('large-t', { branch: 'wc/large-t', repository: 'github.com/o/r', dirty: true });
    const withHandoffStatus = await invoke('large-t', first.headers.etag);
    assert.equal(withHandoffStatus.status, 200);
    hub.runningHandoffOps.add('large-t');
    await invoke('large-t', withHandoffStatus.headers.etag);
    assert.equal(chatThreadLockCount, 2);
    hub.runningHandoffOps.delete('large-t');

    // Assistant 304 poll does zero readdir calls on the archive
    await require('../app/settings.js').update(hub, (s) => { s.assistant = 'on'; });
    const aFirst = await invoke('assistant-t');
    assert.equal(aFirst.status, 200);
    const origReaddir = fs.readdir;
    let readdirs = 0;
    fs.readdir = async (...args) => { readdirs += 1; return origReaddir(...args); };
    try {
      const aHit = await invoke('assistant-t', aFirst.headers.etag);
      assert.equal(aHit.status, 304);
      assert.equal(readdirs, 0);
    } finally {
      fs.readdir = origReaddir;
    }

    // Cross-thread notice write + deleteThread invalidates assistant chat without writing assistant-t
    await hub.save({
      id: 'notice-src',
      archived: false,
      machine: 'm',
      project: '/tmp/p',
      sessions: [{ name: 'wc-notice-src-lead', role: 'lead', cli: 'claude', live: true }],
      asides: [],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
    await hub.updateThread('notice-src', (t) => { t.cards.push({ id: 'done-src-1', kind: 'done' }); });
    const aWrite = await invoke('assistant-t', aFirst.headers.etag);
    assert.equal(aWrite.status, 200);
    assert.ok(JSON.parse(aWrite.body.toString('utf8')).items.some((i) => i.type === 'notice' && i.thread === 'notice-src'));
    await hub.state.deleteThread('notice-src');
    const aDelete = await invoke('assistant-t', aWrite.headers.etag);
    assert.equal(aDelete.status, 200);
    assert.equal(JSON.parse(aDelete.body.toString('utf8')).items.some((i) => i.type === 'notice' && i.thread === 'notice-src'), false);

    // Preserve one-shot hub.chat() contract
    const direct = await hub.chat('large-t');
    assert.equal(direct.items.length, 200);
    assert.equal(direct.thread.stub_text, undefined);

    await hub.close();
    assert.equal(hub.chatCache.stats().entries, 0);
    assert.equal(hub.assistantNotices.isReady(), false);
  } finally {
    chatModule.assembleChatFromDeps = origAssemble;
    chatCacheModule.serializeChatResponse = origSerialize;
    if (!hub.closed) await hub.close();
  }
});

// --- Background planning assignments (responsive-lead-planning S1-S3) -----------------

const { withPlanning, INPUT } = require('./helpers/app-planning.js');
const { sessionRequest: cliSession } = require('../app/wc.js');
const APPROVAL = { kind: 'approval', objections: [], ready: { ok: true, missing: [] } };

test('planning CLI sends the purpose, input commit and result actions', () => {
  const brief = path.join(__dirname, 'helpers', 'app.js');
  const start = cliSession('start', ['--role', 'sub-lead', '--purpose', 'planning', '--input-commit', INPUT, '--brief-file', brief, '--attempt', 'a1', '--title', 'Draft']);
  assert.equal(start.body.purpose, 'planning');
  assert.equal(start.body.input_commit, INPUT);
  assert.deepEqual(cliSession('planning-result', ['r1']).body, { action: 'planning-result', id: 'r1' });
  assert.deepEqual(cliSession('planning-close', ['r1', '--as', 'adopted']).body, { action: 'planning-close', id: 'r1', as: 'adopted' });
  assert.deepEqual(cliSession('planning-supersede', ['sub-1']).body, { action: 'planning-supersede', id: 'sub-1' });
  assert.throws(() => cliSession('planning-supersede', []), /planning-supersede <name>/);
});

test('the card CLI bounds a planning result', () => {
  const base = { task: 'planning', outcome: 'done', summary: 'Ready.', report: 'Text.' };
  assert.equal(validate('result', base, 'sub-lead').ok, true);
  assert.equal(validate('result', { ...base, report: 'é'.repeat(12 * 1024) }, 'sub-lead').ok, true);
  for (const bad of [{ report: `é${'é'.repeat(12 * 1024)}` }, { report: undefined }, { summary: 'two\nlines' }, { summary: 'x'.repeat(301) }, { commit: INPUT }]) {
    assert.equal(validate('result', { ...base, ...bad }, 'sub-lead').ok, false, JSON.stringify(Object.keys(bad)));
  }
  assert.equal(validate('result', { task: 'planning', outcome: 'blocked', summary: 'No input.' }, 'sub-lead').ok, true);
});

test('planning admission refuses unsupported machines and plans past review before launching', async () => {
  await withPlanning(async (f) => {
    const launches = () => f.machine.calls.filter((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.purpose === 'planning').length;
    f.machine.supported = false;
    const unsupported = await f.start('plan-old');
    assert.equal(unsupported.status, 409);
    assert.match(JSON.stringify(unsupported.body), /cannot run planning/);
    f.machine.supported = true;
    for (const status of ['approved', 'implementing']) {
      await f.status(status);
      assert.equal((await f.start(`plan-${status}`)).status, 409, status);
    }
    await f.status('ready-for-review');
    assert.equal((await f.start('plan-bad', { input_commit: 'abc' })).status, 400);
    assert.equal((await f.start('plan-role', { role: 'worker' })).status, 403);
    assert.equal(launches(), 0);
    assert.equal((await f.read()).sessions.length, 1);
    await f.drafter('plan-review');
    assert.equal(launches(), 1);
    const body = f.machine.calls.find((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.purpose === 'planning').body;
    assert.equal(body.input_commit, INPUT);
    assert.equal(Object.hasOwn(body, 'worktree'), false);
  });
});

test('a planning sub-lead cannot act as a build and holds the slot until stopped', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter();
    for (const value of [
      { kind: 'progress', done: 0, total: 1, machines: [], choice_waiting: false },
      { kind: 'message', to: f.lead, text: 'A question.', asks: true },
      { kind: 'lesson', action: 'add', for: 'sub-lead', text: 'Check first.', why: 'A check failed twice.' },
      { kind: 'result', task: 'build', outcome: 'done', summary: 'Built.', commit: INPUT },
    ]) assert.equal((await f.post(name, value)).status, 422, value.kind);
    for (const action of [{ action: 'start', role: 'worker', attempt_id: 'w1' }, { action: 'stop', name }]) {
      assert.equal((await f.request(action, name)).status, 403, action.action);
    }
    assert.equal((await f.result(name)).status, 202);
    // A saved result alone does not release the slot.
    assert.equal((await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'build-1' })).status, 409);
    assert.equal((await f.post(f.lead, APPROVAL)).status, 422);
    // Reusing the planning attempt for a build is not a duplicate of it.
    assert.equal((await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'plan-1' })).status, 409);
    assert.equal((await f.request({ action: 'stop', name })).status, 200);
    // A retired drafter frees the slot, but only the press accepts a build.
    const early = await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'build-1' });
    assert.equal(early.status, 409, 'before any approval');
    assert.match(JSON.stringify(early.body), /Start building/);
    await f.status('approved');
    const approval = await f.post(f.lead, APPROVAL);
    assert.equal(approval.status, 202);
    assert.equal((await f.start('plan-2')).status, 409, 'an open approval keeps the slot for the build');
    assert.equal((await f.record(name)).planning.closed.as, 'superseded');
    assert.equal((await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'build-1' })).status, 409, 'an unanswered approval');
    assert.equal((await f.read()).sessions.filter((item) => item.role === 'sub-lead' && item.purpose !== 'planning').length, 0);
    await f.press(approval.body.id);
    const build = await f.request({ action: 'start', role: 'sub-lead', attempt_id: 'build-1' });
    assert.equal(build.status, 200, JSON.stringify(build.body));
    assert.equal(build.body.session.purpose, undefined);
    assert.equal((await f.post(build.body.session.name, { kind: 'result', task: 'planning', outcome: 'done', summary: 'x', report: 'x' })).status, 422);
  });
});

test('C1: the lead answers a question while planning is still being provisioned', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const started = await f.start('plan-held');
    assert.equal(started.status, 200, JSON.stringify(started.body));
    assert.equal(started.body.session.status, 'starting');
    const name = started.body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    assert.equal(f.context.machine.sessions.has(name), false, 'no pane yet');
    assert.equal((await f.say('What are you drafting?')).status, 202);
    await f.until(() => f.submits(f.lead).some((text) => text.includes('What are you drafting?')), 'question delivery');
    assert.equal((await f.end(f.lead)).status, 202);
    assert.equal((await f.read()).sessions[0].turn_ended, true, 'the reply turn finished');
    assert.equal(f.machine.held.length, 1, 'provisioning is still held');
    // The omitted in-flight session neither dies nor frees the slot.
    await f.sweep();
    assert.equal((await f.record(name)).live, true);
    assert.equal((await f.start('plan-other')).status, 409);
    const replay = await f.start('plan-held');
    assert.equal(replay.body.duplicate, true);
    assert.equal(replay.body.session.name, name);
    f.machine.release();
    await f.until(async () => (await f.record(name)).planning.launch === 'launched', 'launch');
  });
});

test('C2: a hub restart during provisioning keeps one attempt until its exact retirement', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const name = (await f.start('plan-restart')).body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    assert.equal(f.context.machine.sessions.has(name), false, 'the start is not registered');
    const first = (await f.record(name)).unanswered_start.body;
    await f.restartHub();
    await f.until(() => f.machine.held.length === 2, 'the retried start');
    const sent = f.machine.calls.filter((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.name === name);
    assert.equal(sent.length, 2);
    assert.deepEqual([sent[1].body.name, sent[1].body.token, sent[1].body.attempt_id], [first.name, first.token, first.attempt_id]);
    assert.equal((await f.start('plan-restart')).body.session.name, name);
    f.machine.retirePending = true;
    const superseded = await f.request({ action: 'planning-supersede', id: name });
    assert.equal(superseded.status, 200, JSON.stringify(superseded.body));
    assert.deepEqual([superseded.body.pending, superseded.body.state], [true, 'superseded']);
    assert.equal((await f.start('plan-replacement')).status, 409, 'a pending retirement holds the slot');
    f.machine.release();
    // The start has ended; the machine still answers 202 for the retirement.
    const exact = `/v1/sessions/${name}?thread_id=${f.id}&attempt_id=plan-restart`;
    const asked = f.machine.retirements().length;
    await f.until(() => f.machine.retirements().length >= asked + 2, 'repeated retirement');
    assert.equal((await f.record(name)).live, true);
    assert.equal((await f.start('plan-replacement')).status, 409);
    f.machine.retirePending = false;
    await f.until(async () => !(await f.record(name)).live, 'retirement');
    assert.deepEqual([...new Set(f.machine.retirements().map((call) => call.path))], [exact]);
    assert.equal(f.machine.calls.some((call) => call.path === '/v1/handoff' && call.body.action === 'kill'), false);
    const next = await f.start('plan-replacement');
    assert.equal(next.status, 200, JSON.stringify(next.body));
    assert.notEqual(next.body.session.name, name);
    await f.until(async () => (await f.record(next.body.session.name)).planning.launch === 'launched', 'launch');
    assert.equal((await f.start('plan-third')).status, 409, 'one replacement');
    assert.equal([...f.context.machine.sessions.keys()].filter((key) => key.includes('sub-lead')).length, 1);
  });
});

test('only an explicit retirement frees the slot of a sent planning attempt', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter('plan-exact');
    for (const [status, body] of [[404, { error: 'unknown managed session' }], [409, { error: 'session identity mismatch' }], [200, { ok: true }], [202, { pending: true, state: 'unknown' }]]) {
      f.machine.retireReply = { status, body };
      const stopped = await f.request({ action: 'stop', name });
      assert.deepEqual(stopped.body, { pending: true }, `${status} ${JSON.stringify(body)}`);
      assert.equal((await f.record(name)).live, true);
      assert.equal((await f.start('plan-next')).status, 409);
    }
    f.machine.retireReply = null;
    await f.until(async () => !(await f.record(name)).live, 'the retried retirement');
    assert.equal((await f.record(name)).status, 'stopped');
    assert.equal((await f.start('plan-next')).status, 200);
  });
});

test('a vanished drafter pane is retired before the slot frees and the lead is told', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter('plan-dead');
    f.machine.retirePending = true;
    f.context.machine.sessions.get(name).running = false;
    await f.sweep();
    await f.until(() => f.machine.retirements().length >= 1, 'retirement request');
    assert.equal((await f.record(name)).live, true);
    assert.equal((await f.start('plan-next')).status, 409);
    f.machine.retirePending = false;
    await f.sweep();
    await f.until(async () => !(await f.record(name)).live, 'retirement');
    assert.equal((await f.record(name)).status, 'ended');
    await f.until(() => f.submits(f.lead).some((text) => text.includes(`your session ${name} ended`)), 'the lead notice');
    assert.equal((await f.start('plan-next')).status, 200);
  });
});

test('superseding invalidates a saved result, while a normal stop keeps it', async () => {
  await withPlanning(async (f) => {
    await f.say('busy');
    await f.until(() => f.submits(f.lead).length === 1, 'busy lead');
    const kept = await f.drafter('plan-kept');
    const keptId = (await f.result(kept, { report: 'KEPT' })).body.id;
    // One result per assignment: a replay is acknowledged, a different one is refused.
    assert.equal((await f.result(kept, { report: 'KEPT' })).body.duplicate, true);
    assert.equal((await f.result(kept, { report: 'DIFFERENT' })).status, 422);
    assert.equal((await f.request({ action: 'stop', name: kept })).status, 200);
    const read = await f.request({ action: 'planning-result', id: keptId });
    assert.deepEqual([read.body.report, read.body.current], ['KEPT', true]);
    const stale = await f.drafter('plan-stale');
    const staleId = (await f.result(stale)).body.id;
    assert.equal((await f.request({ action: 'planning-supersede', id: stale }, stale)).status, 403);
    const superseded = await f.request({ action: 'planning-supersede', id: stale });
    assert.deepEqual([superseded.body.state, superseded.body.live, superseded.body.pending], ['superseded', false, undefined], JSON.stringify(superseded.body));
    assert.equal(f.machine.retirements().at(-1).path, `/v1/sessions/${stale}?thread_id=${f.id}&attempt_id=plan-stale`);
    assert.equal((await f.request({ action: 'planning-result', id: staleId })).body.current, false);
    assert.equal((await f.read()).queues[f.lead].some((entry) => entry.text.includes(staleId)), false, 'its unsent notice is withdrawn');
    assert.equal((await f.request({ action: 'planning-supersede', id: kept })).body.state, 'superseded');
    assert.equal((await f.request({ action: 'planning-result', id: keptId })).body.current, false);
  });
});

test('slow placement for a saved reservation leaves chat free and a stop wins over it', async () => {
  await withPlanning(async (f) => {
    f.machine.holdStatus = true;
    const name = (await f.start('plan-slow')).body.session.name;
    await f.until(() => f.machine.statusHeld.length >= 1, 'held preflight');
    assert.equal((await f.record(name)).planning.launch, 'reserved');
    assert.equal((await f.say('Still there?')).status, 202);
    await f.until(() => f.submits(f.lead).some((text) => text.includes('Still there?')), 'question delivery', 3000);
    assert.ok(f.machine.statusHeld.length >= 1, 'preparation is still held');
    assert.deepEqual((await f.request({ action: 'stop', name })).body, { ok: true });
    f.machine.releaseStatus();
    const next = await f.drafter('plan-after-slow');
    assert.equal(f.machine.calls.some((call) => call.method === 'POST' && call.path === '/v1/sessions' && call.body.name === name), false, 'the stale preparation is dropped');
    assert.equal((await f.record(name)).live, false);
    assert.notEqual(next, name);
  });
});

test('a first planning start on a remote machine discovers the plan itself', async () => {
  await withPlanning(async (f) => {
    f.context.machine.planReplies.discover = { slug: 'draft' };
    f.context.machine.planReplies.list = { files: ['PLAN.md'], status: 'planning', plan_head: 'a'.repeat(40), plan_revision: 'b'.repeat(40) };
    await f.remote();
    assert.equal((await f.read()).slug, undefined);
    const name = await f.drafter('plan-remote');
    assert.equal((await f.read()).slug, 'draft');
    const asked = f.machine.calls.find((call) => call.path === '/v1/planning-input').body;
    assert.equal(asked.plan_slug, 'draft');
    const discover = f.machine.calls.findIndex((call) => call.path === '/v1/plan-files' && call.body.action === 'discover');
    assert.ok(discover >= 0 && discover < f.machine.calls.findIndex((call) => call.path === '/v1/planning-input'));
    assert.equal((await f.record(name)).planning.plan_slug, 'draft');
  });
});

test('a planning snapshot must pin the requested commit and every member', async () => {
  await withPlanning(async (f) => {
    const other = 'd'.repeat(40);
    const refused = async (label, answer) => {
      f.machine.snapshot = () => answer;
      const started = await f.start(`plan-${label}`);
      assert.equal(started.status, 409, label);
      assert.match(JSON.stringify(started.body), /invalid planning snapshot/, label);
    };
    await refused('other-commit', { input_commit: other, input_members: {} });
    await refused('unwanted-members', { input_commit: INPUT, input_members: { one: INPUT } });
    await f.multiRepo();
    await refused('missing-member', { input_commit: INPUT, input_members: { one: INPUT } });
    await refused('wrong-member', { input_commit: INPUT, input_members: { one: INPUT, three: other } });
    await refused('extra-member', { input_commit: INPUT, input_members: { one: INPUT, two: other, three: other } });
    await refused('moved-primary', { input_commit: INPUT, input_members: { one: other, two: other } });
    assert.equal((await f.read()).sessions.length, 1);
  });
});

test('a stop during provisioning retires that attempt before freeing the slot', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const name = (await f.start('plan-stop')).body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    const stopped = await f.request({ action: 'stop', name });
    assert.equal(stopped.body.pending, true, JSON.stringify(stopped.body));
    assert.equal((await f.start('plan-next')).status, 409);
    assert.equal((await f.result(name)).status, 422, 'a superseded assignment takes no result');
    f.machine.release();
    await f.until(async () => !(await f.record(name)).live, 'settlement');
    assert.equal((await f.record(name)).status, 'stopped');
    assert.equal(f.context.machine.sessions.has(name), false);
    assert.equal(f.submits(f.lead).some((text) => text.includes('did not start')), false);
    assert.equal((await f.start('plan-next')).status, 200);
  });
});

test('a refused launch tells the lead once and a replay does not start again', async () => {
  await withPlanning(async (f) => {
    f.machine.refuse = 'snapshot checkout failed';
    const name = (await f.start('plan-fail')).body.session.name;
    await f.until(() => f.submits(f.lead).some((text) => text.includes('snapshot checkout failed')), 'failure notice');
    assert.equal((await f.record(name)).status, 'failed');
    const replay = await f.start('plan-fail');
    assert.equal(replay.body.session.assignment.state, 'failed');
    assert.equal(f.submits(f.lead).filter((text) => text.includes('did not start')).length, 1);
    assert.doesNotMatch(await f.public(), /snapshot checkout failed.{0,80}plan directly|planning-notice/);
    f.machine.refuse = null;
    assert.equal((await f.start('plan-fail-2')).status, 200);
  });
});

test('a result is saved privately, queued behind waiting input and noticed once', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const name = (await f.start('plan-early')).body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    await f.say('first');
    await f.until(() => f.submits(f.lead).length === 1, 'first message');
    await f.say('second');
    // The result arrives before the machine acknowledges the start.
    const value = { delivery_id: 'planning-delivery-1', summary: 'SUMMARY-ZEBRA', report: 'REPORT-QUOKKA' };
    const accepted = await f.result(name, value);
    assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
    assert.equal(accepted.body.id, 'planning-delivery-1');
    assert.equal((await f.result(name, value)).status, 200);
    assert.equal((await f.result(name, { ...value, delivery_id: 'planning-delivery-2' })).body.duplicate, true);
    const queued = (await f.read()).queues[f.lead];
    assert.deepEqual(queued.map((entry) => entry.source), ['user', 'result']);
    assert.doesNotMatch(queued[1].text, /SUMMARY-ZEBRA|REPORT-QUOKKA/);
    assert.doesNotMatch(await f.public(), /SUMMARY-ZEBRA|REPORT-QUOKKA|planning-notice/);
    f.machine.release();
    await f.until(async () => (await f.record(name)).planning.launch === 'launched', 'launch');
    const record = await f.record(name);
    assert.equal(record.finished, true);
    assert.notEqual(record.owes_reply, true);
    await f.end(f.lead);
    await f.until(() => f.submits(f.lead).some((text) => text === 'second'), 'the waiting message');
    await f.end(f.lead);
    await f.until(() => f.submits(f.lead).some((text) => text.includes('planning-delivery-1')), 'the notice');
    await f.end(f.lead);
    await f.end(f.lead);
    assert.equal(f.submits(f.lead).filter((text) => text.includes('planning-delivery-1')).length, 1);
    assert.doesNotMatch(await f.public(), /SUMMARY-ZEBRA|REPORT-QUOKKA|planning-notice/);
    const read = await f.request({ action: 'planning-result', id: 'planning-delivery-1' });
    assert.equal(read.body.report, 'REPORT-QUOKKA');
    assert.equal(read.body.input_commit, INPUT);
    assert.equal(read.body.attempt_id, 'plan-early');
    assert.equal(read.body.current, true);
    assert.equal((await f.request({ action: 'planning-result', id: 'planning-delivery-1' }, name)).status, 403);
  });
});

test('a correction supersedes a draft before or after its result', async () => {
  await withPlanning(async (f) => {
    const early = await f.drafter('plan-before');
    assert.equal((await f.request({ action: 'planning-close', id: early, as: 'set-aside' })).status, 409);
    await f.request({ action: 'stop', name: early });
    const late = await f.result(early);
    assert.equal(late.status, 422);
    assert.match(JSON.stringify(late.body), /cancelled/);
    const after = await f.drafter('plan-after');
    await f.say('busy');
    await f.until(() => f.submits(f.lead).length === 1, 'busy lead');
    const id = (await f.result(after)).body.id;
    const closed = await f.request({ action: 'planning-close', id, as: 'set-aside' });
    assert.equal(closed.body.state, 'set-aside', JSON.stringify(closed.body));
    assert.deepEqual((await f.read()).queues[f.lead], [], 'its unsent notice is withdrawn');
    assert.equal((await f.request({ action: 'planning-result', id })).body.current, false);
    assert.equal((await f.result(after, { report: 'A later revision.' })).status, 422);
  });
});

test('C3: a replacement lead reads a stopped drafter\'s report after inherited input, privately', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter();
    await f.say('busy');
    await f.until(() => f.submits(f.lead).length === 1, 'busy lead');
    await f.say('CORRECTION: keep the old name');
    const id = (await f.result(name, { report: 'DRAFT-PLATYPUS', summary: 'SUMMARY-ZEBRA' })).body.id;
    assert.equal((await f.request({ action: 'stop', name })).status, 200);
    // The lead's pane dies with the correction and the notice still queued.
    f.context.machine.sessions.get(f.lead).running = false;
    await f.sweep();
    assert.equal((await f.record(f.lead)).live, false);
    const restarted = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} });
    assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
    const next = restarted.body.name;
    await f.until(() => f.submits(next).length === 1, 'restart context');
    const context = f.submits(next)[0];
    assert.match(context, /^\[wc:context restart\]/);
    assert.match(context, new RegExp(id));
    assert.doesNotMatch(context, /DRAFT-PLATYPUS|SUMMARY-ZEBRA|planning-notice/);
    await f.end(next);
    await f.until(() => f.submits(next).length === 2, 'inherited correction');
    assert.equal(f.submits(next)[1], 'CORRECTION: keep the old name');
    await f.end(next);
    await f.until(() => f.submits(next).length === 3, 'adoption notice');
    assert.match(f.submits(next)[2], new RegExp(`planning-notice\\] planning result ${id}`));
    await f.end(next);
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.equal(f.submits(next).length, 3, 'one notice per replacement lead');
    const read = await f.request({ action: 'planning-result', id }, next);
    assert.equal(read.body.report, 'DRAFT-PLATYPUS');
    assert.equal(read.body.current, true);
    assert.doesNotMatch(await f.public(), /DRAFT-PLATYPUS|SUMMARY-ZEBRA|planning-notice/);
    const history = await f.request({ action: 'history' }, next);
    assert.doesNotMatch(JSON.stringify(history.body), /DRAFT-PLATYPUS|planning-notice/);
  });
});

test('archiving waits for an in-flight planning start to be gone', async () => {
  await withPlanning(async (f) => {
    f.machine.hold = true;
    const name = (await f.start('plan-archive')).body.session.name;
    await f.until(() => f.machine.held.length === 1, 'held provisioning');
    const refused = await api(f.context, `/threads/${f.id}/archive`, { method: 'POST', body: {} });
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    f.machine.release();
    await f.until(async () => !(await f.record(name)).live, 'settlement');
    assert.equal(f.context.machine.sessions.has(name), false);
  });
});

test('a planning assignment waiting for room keeps its purpose and input until it launches', async () => {
  await withPlanning(async (f) => {
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const reading = { account: 'default-claude', at: new Date(Date.now() - 1000).toISOString(), five_hour: null, week: { used: 100, resets_at: reset } };
    await event(f.context, f.id, f.lead, 'usage', { reading });
    const name = (await f.start('plan-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    assert.equal(f.context.machine.sessions.has(name), false);
    assert.equal((await f.start('plan-second')).status, 409);
    await event(f.context, f.id, f.lead, 'usage', { reading: { ...reading, at: new Date(Date.now() + 1000).toISOString(), week: { used: 0, resets_at: reset } } });
    await f.until(async () => (await f.record(name)).planning.launch === 'launched', 'launch');
    const sent = f.context.machine.sessions.get(name);
    assert.deepEqual([sent.purpose, sent.input_commit, sent.attempt_id], ['planning', INPUT, 'plan-wait']);
  });
});

test('a multi-repo planning start records every member revision and sends it to the machine', async () => {
  await withPlanning(async (f) => {
    await f.multiRepo();
    assert.equal((await f.start('plan-missing')).status, 409, 'a snapshot without members is refused');
    f.machine.members = { one: INPUT, two: 'd'.repeat(40) };
    const name = await f.drafter('plan-multi');
    const asked = f.machine.calls.find((call) => call.path === '/v1/planning-input').body;
    assert.deepEqual(asked.multi_repo.repos.map((repo) => repo.alias), ['one', 'two']);
    assert.equal(asked.plan_slug, 'draft');
    assert.deepEqual(f.context.machine.sessions.get(name).input_members, f.machine.members);
    assert.deepEqual((await f.record(name)).planning.input_members, f.machine.members);
  });
});

test('a press accepts only the plan it was pressed on, and threads without planning keep the old start', async () => {
  await withPlanning(async (f) => {
    const build = (attempt) => f.request({ action: 'start', role: 'sub-lead', attempt_id: attempt });
    const legacy = await build('legacy');
    assert.equal(legacy.status, 200, JSON.stringify(legacy.body));
    assert.equal((await f.request({ action: 'stop', name: legacy.body.session.name })).status, 200);
    await f.request({ action: 'stop', name: await f.drafter() });
    await f.status('approved');
    const approval = await f.post(f.lead, APPROVAL);
    await f.press(approval.body.id);
    // The plan went back to planning and was delegated again: the old press does not carry over.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await f.status('planning');
    await f.request({ action: 'stop', name: await f.drafter('plan-again') });
    await f.status('approved');
    assert.equal((await build('stale-press')).status, 409);
    const fresh = await f.post(f.lead, APPROVAL);
    assert.equal((await build('stale-press')).status, 409);
    await f.press(fresh.body.id);
    assert.equal((await build('stale-press')).status, 200);
  });
});

// A delegated thread whose drafter is stopped and whose approved plan has an approval card.
async function approvable(f) {
  await f.request({ action: 'stop', name: await f.drafter() });
  await f.status('approved');
  const approval = await f.post(f.lead, APPROVAL);
  assert.equal(approval.status, 202, JSON.stringify(approval.body));
  return approval.body.id;
}
const buildStart = (f, attempt) => f.request({ action: 'start', role: 'sub-lead', attempt_id: attempt });
const builders = async (f) => (await f.read()).sessions.filter((item) => item.role === 'sub-lead' && item.purpose !== 'planning');
async function refused(f, attempt, why) {
  const before = (await builders(f)).length;
  const answer = await buildStart(f, attempt);
  assert.equal(answer.status, 409, JSON.stringify(answer.body));
  assert.match(answer.body.detail, why);
  assert.equal((await builders(f)).length, before);
}

test('a press that follows an unhandled correction starts no build once the plan returns to review', async () => {
  await withPlanning(async (f) => {
    const approval = await approvable(f);
    await f.say('Correction: use the synthetic path instead.');
    await f.until(() => f.submits(f.lead).some((text) => text.includes('Correction:')), 'the correction');
    await f.press(approval);
    // The lead handles the correction first and delegates nothing again.
    for (const status of ['ready-for-review', 'planning']) {
      await f.status(status);
      await refused(f, 'build-1', new RegExp(`no longer approved \\(${status}\\)`));
    }
    // Acceptance bookkeeping committed to an approved plan is not a change of plan.
    await f.status('approved');
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    // The lead's cap receipt and acceptance audit live in IDEA.md, so the approved PLAN revision is unchanged.
    await fs.writeFile(path.join(path.dirname(f.plan), 'IDEA.md'), `- Build accepted: approval ${fresh.body.id}\n`);
    await f.commit('record the acceptance');
    const build = await buildStart(f, 'build-1');
    assert.equal(build.status, 200, JSON.stringify(build.body));
  });
});

test('any PLAN change after the press, even an audit line or a restore after a correction, invalidates it', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    const original = await fs.readFile(f.plan, 'utf8');
    await f.edit('\n## Log\n\n- Build accepted: approval anything\n');
    await refused(f, 'build-1', /changed after the approval/);
    await fs.writeFile(f.plan, original);
    await f.commit('restore the approved text');
    await refused(f, 'build-1', /changed after the approval/);
  });
});

test('a delegated build is refused when the committed plan is gone, and a fresh approval starts it', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    await fs.rm(f.plan);
    await f.commit('remove the plan');
    await f.cacheStatus('approved');
    await refused(f, 'build-1', /could not be read/);
    await f.status('approved');
    await refused(f, 'build-1', /changed after the approval/);
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    assert.equal((await buildStart(f, 'build-1')).status, 200);
  });
});

test('a delegated build on a remote machine reads the committed plan from that machine, and an unreachable one is retried', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    f.context.machine.planReplies.discover = { slug: 'draft' };
    await f.remote();
    const remote = f.remoteReads();
    // The hub's own cache says approved while the machine's committed plan has moved on.
    await f.cacheStatus('approved');
    await f.status('ready-for-review');
    await refused(f, 'build-1', /ready-for-review/);
    // A machine that does not answer is not a confirmed change: the start is retried, not refused for good.
    remote.fail = true;
    const down = await buildStart(f, 'build-1');
    assert.equal(down.status, 503, JSON.stringify(down.body));
    assert.equal((await builders(f)).length, 0);
    remote.fail = false;
    await f.status('approved');
    await refused(f, 'build-1', /changed after the approval/);
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    const build = await buildStart(f, 'build-1');
    assert.equal(build.status, 200, JSON.stringify(build.body));
  });
});

test('a builder waiting for capacity is stopped if a correction sends its plan back to review', async () => {
  await withPlanning(async (f) => {
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const reading = (used, offset) => ({ account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } });
    const approval = await approvable(f);
    await f.press(approval);
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(100, -1000) });
    const first = await buildStart(f, 'build-wait');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const name = first.body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    assert.equal(f.context.machine.sessions.has(name), false);
    // A committed correction returns the plan to review before capacity comes back.
    await f.status('ready-for-review');
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(0, 1000) });
    await f.until(async () => !(await f.record(name)).live, 'stale reservation finished');
    assert.equal(f.context.machine.sessions.has(name), false, 'no machine start without a fresh approval');
    assert.equal((await f.record(name)).pending_start, undefined);
    // The stopped reservation provides no build to recover under that press.
    await f.status('implementing');
    await refused(f, 'unstarted-recovery', /implementing/);
    // A fresh press then starts a fresh request, not the old one.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await f.status('approved');
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    const again = await buildStart(f, 'build-fresh');
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.notEqual(again.body.session.name, name);
    assert.equal(f.context.machine.sessions.has(again.body.session.name), true);
    assert.equal(f.context.machine.sessions.has(name), false);
  });
});

test('a builder waiting for capacity under an older press does not start when a newer press arrives', async () => {
  await withPlanning(async (f) => {
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const reading = (used, offset) => ({ account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } });
    await f.press(await approvable(f));
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(100, -1000) });
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    await new Promise((resolve) => setTimeout(resolve, 20));
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(0, 1000) });
    await f.until(async () => !(await f.record(name)).live, 'superseded reservation finished');
    assert.equal(f.context.machine.sessions.has(name), false);
  });
});

test('a replacement builder waiting for capacity still launches once the build it replaces had started', async () => {
  await withPlanning(async (f) => {
    const reset = new Date(Date.now() + 3_600_000).toISOString();
    const reading = (used, offset) => ({ account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } });
    await f.press(await approvable(f));
    const first = await buildStart(f, 'build-1');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal((await f.request({ action: 'stop', name: first.body.session.name })).status, 200);
    await f.status('implementing');
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(100, -1000) });
    const name = (await buildStart(f, 'build-2')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    await event(f.context, f.id, f.lead, 'usage', { reading: reading(0, 1000) });
    await f.until(() => f.context.machine.sessions.has(name), 'replacement launched');
  });
});

test('a builder replacement under the same press may find the build under way', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    await f.status('implementing');
    await refused(f, 'build-1', /implementing/);
    // Setting the plan back changes its revision: the old press no longer applies.
    await f.status('approved');
    await refused(f, 'build-1', /changed after the approval/);
    const again = await f.post(f.lead, APPROVAL);
    await f.press(again.body.id);
    let build = await buildStart(f, 'build-1');
    assert.equal(build.status, 200, JSON.stringify(build.body));
    for (const [attempt, status] of [['build-2', 'implementing'], ['build-3', 'verifying']]) {
      assert.equal((await f.request({ action: 'stop', name: build.body.session.name })).status, 200);
      await f.status(status);
      build = await buildStart(f, attempt);
      assert.equal(build.status, 200, JSON.stringify(build.body));
    }
    assert.equal((await f.request({ action: 'stop', name: build.body.session.name })).status, 200);
    for (const status of ['ready-for-review', 'done']) {
      await f.status(status);
      await refused(f, 'build-4', new RegExp(status));
    }
    // An earlier press's builder does not carry over to a newer approval.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await f.status('approved');
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    await f.status('implementing');
    await refused(f, 'build-4', /implementing/);
  });
});

const capacity = (f) => {
  const reset = new Date(Date.now() + 3_600_000).toISOString();
  const reading = (used, offset) => ({ account: 'default-claude', at: new Date(Date.now() + offset).toISOString(), five_hour: null, week: { used, resets_at: reset } });
  return { out: () => event(f.context, f.id, f.lead, 'usage', { reading: reading(100, -1000) }), back: (offset = 1000) => event(f.context, f.id, f.lead, 'usage', { reading: reading(0, offset) }) };
};
const cardOf = async (f, id) => (await f.read()).cards.find((card) => card.id === id);

test('a press on an approval card is refused once the committed plan has moved past the revision the card was posted on', async () => {
  await withPlanning(async (f) => {
    const stale = await approvable(f);
    // A substantive correction is committed, then the corrected plan is saved as approved, before any new card.
    await f.edit('\n## Spec\n\n- The corrected requirement.\n');
    await f.status('approved', '\n## Spec\n\n- The corrected requirement.\n');
    const pressed = await api(f.context, `/threads/${f.id}/cards/${stale}/press`, { method: 'POST', body: { action: 'start-building' } });
    assert.equal(pressed.status, 409, JSON.stringify(pressed.body));
    assert.match(pressed.body.detail, /plan changed after this approval card/);
    assert.equal((await cardOf(f, stale)).answered, false, 'the press was not consumed');
    await refused(f, 'build-1', /Start building/);
    // The card that was posted on the corrected plan is the one that can be pressed.
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    assert.equal((await buildStart(f, 'build-1')).status, 200);
    // The revision is private: no public projection carries it.
    assert.doesNotMatch(await f.public(), new RegExp(await f.revision()));
  });
});

test('an unrelated commit does not move the plan revision, and a card posted before delegation proof is not pressable', async () => {
  await withPlanning(async (f) => {
    const approval = await approvable(f);
    await f.unrelated();
    await f.press(approval);
    await f.unrelated();
    assert.equal((await buildStart(f, 'build-1')).status, 200);
    // An approval card with no recorded revision on a delegated thread needs a new card.
    await f.request({ action: 'stop', name: (await builders(f))[0].name });
    await f.status('approved');
    const old = await f.post(f.lead, APPROVAL);
    const record = await f.read();
    delete record.cards.find((card) => card.id === old.body.id)._plan_revision;
    const hub = new Hub({ stateDir: f.context.state });
    await hub.state.save(record);
    const pressed = await api(f.context, `/threads/${f.id}/cards/${old.body.id}/press`, { method: 'POST', body: { action: 'start-building' } });
    assert.equal(pressed.status, 409, JSON.stringify(pressed.body));
    assert.match(pressed.body.detail, /not bound to a plan revision/);
  });
});

test('a builder waiting for capacity does not start when the corrected plan was saved as approved before a new card', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    await f.press(await approvable(f));
    await room.out();
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    await f.status('ready-for-review');
    await f.status('approved', '\n## Spec\n\n- Corrected after the press.\n');
    await room.back();
    await f.until(async () => !(await f.record(name)).live, 'stale reservation finished');
    assert.equal(f.context.machine.sessions.has(name), false, 'the old press launched nothing');
    assert.match((await f.record(name)).error, /changed after the approval/);
    const fresh = await f.post(f.lead, APPROVAL);
    await f.press(fresh.body.id);
    const again = await buildStart(f, 'build-fresh');
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(f.context.machine.sessions.has(again.body.session.name), true);
  });
});

test('a builder with direct capacity is also checked against the committed revision right before its first start', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    // The plan moves on while the hub checks the machine, after the admission check has passed.
    f.machine.holdStatus = true;
    const pending = buildStart(f, 'build-race');
    await f.until(() => f.machine.statusHeld.length > 0, 'the machine check');
    await f.edit('\n- Changed under the start.\n');
    f.machine.releaseStatus();
    const answer = await pending;
    assert.equal(answer.status, 409, JSON.stringify(answer.body));
    assert.match(answer.body.detail, /changed after the approval/);
    assert.equal((await builders(f)).length, 0);
    assert.equal([...f.context.machine.sessions.values()].filter((item) => item.role === 'sub-lead' && item.purpose !== 'planning').length, 0);
  });
});

test('a waiting builder whose remote plan cannot be read stays one waiting reservation and starts when it can', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    await f.press(await approvable(f));
    f.context.machine.planReplies.discover = { slug: 'draft' };
    await f.remote();
    const remote = f.remoteReads();
    await room.out();
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    remote.fail = true;
    await room.back();
    await f.until(() => f.machine.calls.some((call) => call.path === '/v1/plan-files' && call.body.action === 'list' && call.body.revision), 'a read attempt');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const held = await f.record(name);
    assert.equal(held.live, true);
    assert.equal(held.status, 'waiting');
    assert.ok(held.pending_start, 'the reservation keeps its pending start');
    assert.equal(f.context.machine.sessions.has(name), false, 'nothing launched while the plan could not be read');
    assert.equal((await builders(f)).length, 1, 'still the one reservation');
    remote.fail = false;
    await room.back(3000);
    await f.until(() => f.context.machine.sessions.has(name), 'the same reservation launches');
    assert.equal((await builders(f)).length, 1);
  });
});

test('a multi-repo remote waiting builder whose primary plan cannot be read is also retried', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    await f.press(await approvable(f));
    f.context.machine.planReplies.discover = { slug: 'draft' };
    await f.remote();
    await f.multiRepo();
    const remote = f.remoteReads();
    await room.out();
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    remote.fail = true;
    await room.back();
    await f.until(() => f.machine.calls.some((call) => call.path === '/v1/plan-files' && call.body.action === 'list' && call.body.revision === true), 'a read attempt');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal((await f.record(name)).status, 'waiting');
    assert.equal(f.context.machine.sessions.has(name), false);
    remote.fail = false;
    await room.back(3000);
    await f.until(() => f.context.machine.sessions.has(name), 'the same reservation launches');
    assert.equal((await builders(f)).length, 1);
  });
});

test('a reopened review releases the old answered approval for planning, and an open approval or a started build still holds it', async () => {
  await withPlanning(async (f) => {
    const approval = await approvable(f);
    await f.press(approval);
    await f.status('ready-for-review');
    const named = await f.start('plan-review');
    assert.equal(named.status, 200, JSON.stringify(named.body));
    await f.request({ action: 'stop', name: named.body.session.name });
    // The planning assignment is newer than the press, so only a new card and press can build.
    await refused(f, 'build-1', /Start building/);
    // An unanswered approval keeps the slot for the build.
    await f.status('approved');
    const open = await f.post(f.lead, APPROVAL);
    await f.status('ready-for-review');
    assert.equal((await f.start('plan-open')).status, 409);
    assert.equal((await cardOf(f, open.body.id)).answered, false);
  });
});

test('a build that started under a press keeps holding planning even when its plan reads ready-for-review', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    const build = await buildStart(f, 'build-1');
    assert.equal(build.status, 200, JSON.stringify(build.body));
    await f.request({ action: 'stop', name: build.body.session.name });
    await f.status('ready-for-review');
    assert.equal((await f.start('plan-after-build')).status, 409);
  });
});

test('a start already sent to the machine is replayed after the plan changed, and a replacement under the press is recovered', async () => {
  await withPlanning(async (f) => {
    await f.press(await approvable(f));
    f.context.machine.dropNextStart = 1;
    const first = await buildStart(f, 'build-sent');
    assert.equal(first.status, 503, JSON.stringify(first.body));
    // The request was sent and unanswered; a later change of the plan does not take it back.
    await f.status('ready-for-review');
    const replay = await buildStart(f, 'build-sent');
    assert.equal(replay.status, 200, JSON.stringify(replay.body));
    assert.equal(replay.body.duplicate, true);
    const name = replay.body.session.name;
    assert.equal(f.context.machine.sessions.has(name), true);
    assert.equal(f.machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions'
      && call.body.name === name).length, 1, 'receipt recovery does not replay the POST');
    assert.ok(f.machine.calls.some(call => call.method === 'GET' && call.path.startsWith(`/v1/sessions/${name}/start-receipt?`)));
    // A replacement for that build under the same press, once its plan reads implementing.
    await f.request({ action: 'stop', name });
    await f.status('implementing');
    const replacement = await buildStart(f, 'build-replacement');
    assert.equal(replacement.status, 200, JSON.stringify(replacement.body));
  });
});

test('a guarded builder launched from the account wait recovers its lost receipt on the next queue retry', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    const approval = await approvable(f);
    await f.press(approval);
    await room.out();
    const waiting = await buildStart(f, 'build-wait-lost');
    assert.equal(waiting.status, 200, JSON.stringify(waiting.body));
    const name = waiting.body.session.name;
    const reservation = await f.record(name);
    assert.equal(reservation.status, 'waiting');
    assert.deepEqual(reservation.comparison_build, { run_id: reservation.local_run_id, approval_id: approval, mode: 'comparison' });
    f.context.machine.dropNextStart = 1;
    await room.back();
    const unanswered = await waitForHubEffect(async () => {
      const current = await f.record(name);
      return current.unanswered_start && current;
    }, 'the saved unanswered launch');
    assert.equal(unanswered.unanswered_start.body.name, name);
    assert.equal(unanswered.unanswered_start.body.attempt_id, 'build-wait-lost');
    assert.deepEqual(unanswered.unanswered_start.body.comparison_build, reservation.comparison_build);
    await room.back(3000);
    const recovered = await waitForHubEffect(async () => {
      const current = await f.record(name);
      return current.status === 'ready' && current;
    }, 'the adopted launch receipt');
    assert.equal(recovered.status, 'ready');
    assert.equal(recovered.unanswered_start, undefined);
    assert.equal(f.machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions'
      && call.body.name === name).length, 1);
  });
});

test('an older answered approval cannot be pressed again, and an approval needs a committed approved plan', async () => {
  await withPlanning(async (f) => {
    const old = await approvable(f);
    await f.press(old);
    await f.status('ready-for-review');
    await f.status('approved');
    const fresh = await f.post(f.lead, APPROVAL);
    const again = await api(f.context, `/threads/${f.id}/cards/${old}/press`, { method: 'POST', body: { action: 'start-building' } });
    assert.equal(again.status, 409, JSON.stringify(again.body));
    assert.match(again.body.detail, /not the current approval/);
    await f.status('ready-for-review');
    const early = await f.post(f.lead, APPROVAL);
    assert.equal(early.status, 409, JSON.stringify(early.body));
    assert.match(early.body.detail, /not approved/);
    assert.ok(fresh.body.id);
  });
});

test('a remote machine that reports no plan revision fails closed, keeping a waiting build retryable', async () => {
  await withPlanning(async (f) => {
    const room = capacity(f);
    await f.press(await approvable(f));
    f.context.machine.planReplies.discover = { slug: 'draft' };
    await f.remote();
    const remote = f.remoteReads();
    const real = f.context.machine.planReplies.list;
    f.context.machine.planReplies.list = { files: ['PLAN.md'], status: 'approved' };
    const direct = await buildStart(f, 'build-direct');
    assert.equal(direct.status, 503, JSON.stringify(direct.body));
    assert.match(direct.body.detail, /update the machine service/);
    f.context.machine.planReplies.list = real;
    await room.out();
    const name = (await buildStart(f, 'build-wait')).body.session.name;
    await f.until(async () => (await f.record(name)).status === 'waiting', 'waiting');
    f.context.machine.planReplies.list = { files: ['PLAN.md'], status: 'approved' };
    await room.back();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal((await f.record(name)).status, 'waiting');
    assert.equal(f.context.machine.sessions.has(name), false);
    f.context.machine.planReplies.list = real;
    await room.back(3000);
    await f.until(() => f.context.machine.sessions.has(name), 'the wait launches once reporting works');
    assert.ok(remote);
  });
});

// A lead that died and was replaced, with its restart context turn still running.
async function replaced(f) {
  f.context.machine.sessions.get(f.lead).running = false;
  await f.sweep();
  const restarted = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} });
  assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
  const next = restarted.body.name;
  await f.until(() => f.submits(next).length === 1, 'restart context');
  return next;
}
const waiting = async (f, name) => ((await f.read()).queues[name] || []).map((entry) => (/planning-notice/.test(entry.text) ? 'notice' : entry.text));

test('once a replacement lead has finished what it inherited, a result keeps its place between new messages', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter();
    const next = await replaced(f);
    await f.end(next);
    await f.say('first new');
    await f.until(() => f.submits(next).length === 2, 'first new message');
    const id = (await f.result(name)).body.id;
    await f.say('second new');
    assert.deepEqual(await waiting(f, next), ['notice', 'second new']);
    await f.end(next);
    await f.until(() => f.submits(next).length === 3, 'the notice');
    assert.match(f.submits(next)[2], new RegExp(id));
    await f.end(next);
    await f.until(() => f.submits(next).length === 4, 'second new message');
    assert.equal(f.submits(next)[3], 'second new');
  });
});

test('a result received during inherited input waits for its last turn, not for newer messages', async () => {
  await withPlanning(async (f) => {
    const name = await f.drafter();
    await f.say('busy');
    await f.until(() => f.submits(f.lead).length === 1, 'busy lead');
    await f.say('inherited');
    const next = await replaced(f);
    await f.say('newer');
    await f.end(next);
    await f.until(() => f.submits(next).length === 2, 'inherited message');
    assert.equal(f.submits(next)[1], 'inherited');
    const id = (await f.result(name)).body.id;
    assert.deepEqual(await waiting(f, next), ['newer'], 'pending while the inherited turn runs');
    await f.end(next);
    await f.until(async () => f.submits(next).length === 3 && (await waiting(f, next)).length === 1, 'newer message settlement');
    assert.equal(f.submits(next)[2], 'newer');
    assert.deepEqual(await waiting(f, next), ['notice'], 'released at the last inherited boundary');
    assert.doesNotMatch(await f.public(), /"inherit(ed|ing)":/);
    await f.end(next);
    await f.until(() => f.submits(next).length === 4, 'the notice');
    assert.match(f.submits(next)[3], new RegExp(id));
  });
});

test('typing batch admission bounds text, entries and identity', () => {
  const { validate } = require('../app/typing.js');
  const batch = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'generation', revision: 0, seq: 1, entries: [{ text: '-;\\🙂' }, { key: 'Enter' }] };
  assert.doesNotThrow(() => validate(batch));
  assert.doesNotThrow(() => validate({ ...batch, op: 'release', cancel: true }));
  assert.throws(() => validate({ ...batch, cancel: true }), { status: 400 });
  assert.throws(() => validate({ ...batch, op: 'release', cancel: false }), { status: 400 });
  for (const bad of [
    { entries: [{ text: 'a\nb' }] }, { entries: [{ text: 'x'.repeat(4097) }] },
    { entries: Array.from({ length: 65 }, () => ({ key: 'Enter' })) },
    { entries: [{ key: ';' }] }, { seq: 0 }, { view: '../bad' },
  ]) assert.throws(() => validate({ ...batch, ...bad }), { status: 400 });
});

test('typing dispatch starts without waiting for the thread lock and rechecks membership', async () => {
  const { dispatch } = require('../app/typing.js');
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'Enter' }] };
  const record = { id: 'id', machine: 'hub', sessions: [{ name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1 }] };
  const reached = [];
  const hub = {
    threadBySession: async () => structuredClone(record),
    threadSnapshot: async () => structuredClone(record),
    withThread: () => { throw new Error('thread lock taken'); },
    client: { preparePassThrough: async (_machine, _route, _method, input) => () => { reached.push(input); return Promise.resolve({ status: 200, body: { ok: true } }); } },
  };
  const start = performance.now();
  assert.equal((await dispatch(hub, 'wc-test-lead', body)).status, 200);
  const cancellation = { ...body, op: 'release', cancel: true };
  assert.equal((await dispatch(hub, 'wc-test-lead', cancellation)).status, 200);
  assert.deepEqual(reached, [body, cancellation]);
  assert.ok(performance.now() - start < 1000);
  record.sessions[0].pane_generation = 2;
  await assert.rejects(dispatch(hub, 'wc-test-lead', body), { status: 409 });
});

test('typing rechecks lifecycle after machine credentials are prepared', async () => {
  const { dispatch } = require('../app/typing.js');
  const body = { op: 'status', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
  for (const mutate of [r => { r.archived = true; }, r => { r.handed_off = true; }, r => { r.sessions[0].live = false; }, r => { r.sessions[0].session_instance = 'replacement'; }]) {
    const record = { id: 'id', machine: 'hub', sessions: [{ name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1 }] };
    let sent = false;
    const hub = { threadBySession: async () => structuredClone(record), threadSnapshot: async () => structuredClone(record),
      client: { preparePassThrough: async () => { mutate(record); return () => { sent = true; return Promise.resolve({ status: 200, body: {} }); }; } } };
    await assert.rejects(dispatch(hub, 'wc-test-lead', body), { status: 409 });
    assert.equal(sent, false);
  }
});

test('exact transferred receipt preserves the original outside dispatch and refuses stale actions', async () => {
  const transfers = require('../app/typing-transfers.js');
  const sessions = require('../app/sessions.js');
  const leadInput = require('../app/lead-input.js');
  const first = { id: 'first', at: '2026-01-01T00:00:00Z', text: 'same', source: 'user', submit_id: 'submit-first', _lead_input: { id: 'submit-first', protocol: 'enrolled', state: 'possible_dispatch', session_instance: 'instance', pane_generation: 1 } };
  const second = { id: 'second', at: '2026-01-01T00:00:01Z', text: 'same', source: 'user' };
  const lead = { name: 'wc-test-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [first, second] };
  const thread = { id: 'test', machine: 'hub', sessions: [lead], queues: { [lead.name]: lead.queue } };
  const hub = { call: async () => ({ id: 'submit-first', disposition: 'accepted', terminal_transferred: true }) };
  const result = await leadInput.reconcileSessionReceipts(hub, thread, lead);
  assert.equal(result.changed, true);
  assert.deepEqual(lead.queue.map(item => item.id), ['second']);
  assert.equal(thread._typing_transferred[0].entry._lead_input.id, 'submit-first');
  assert.deepEqual(transfers.rows(thread, lead.name), [{ id: 'first', at: first.at, text: 'same', source: 'user', terminal_transferred: true }]);
  await assert.rejects(sessions.takeBack(hub, thread, { id: 'first' }), { status: 409 });
  await assert.rejects(sessions.sendNow(hub, thread, first.at), { status: 409 });
  assert.equal(second.send_now_priority, undefined);
});

test('legacy running state cannot settle an exact transferred submission', async () => {
  const recovery = require('../app/lead-recovery.js');
  const entry = { id: 'old', source: 'user', text: 'same', submit_id: 'submit-old', _lead_input: { id: 'submit-old', protocol: 'legacy' } };
  const target = { name: 'wc-test-lead', role: 'lead', queue: [entry] };
  const thread = { machine: 'hub', sessions: [target], queues: { [target.name]: target.queue } };
  const hub = { call: async () => ({ submission: { id: 'submit-old', state: 'running', terminal_transferred: true } }) };
  assert.deepEqual(await recovery.reconcileLegacySubmit(hub, thread, target, entry), { changed: true, unresolved: false });
  assert.equal(target.queue.length, 0);
  assert.equal(thread._typing_transferred[0].entry.text, 'same');
  assert.equal(thread.sent, undefined);
});

test('a stale thread save cannot revive a transferred attempt or expose its receipt', () => {
  const transfers = require('../app/typing-transfers.js');
  const { serializeChatJson } = require('../app/chat-cache.js');
  const entry = { id: 'old', submit_id: 'private-submit', text: 'retained', source: 'user', _lead_input: { id: 'private-submit' } };
  const previous = { _typing_transferred: [{ session: 'lead', entry }] };
  const stale = { sessions: [{ name: 'lead', queue: [structuredClone(entry)] }], queues: { lead: [structuredClone(entry)] } };
  transfers.protect(previous, stale);
  assert.equal(stale.sessions[0].queue.length, 0);
  assert.equal(stale.queues.lead.length, 0);
  assert.equal(stale._typing_transferred[0].entry.text, 'retained');
  assert.doesNotMatch(serializeChatJson(stale), /private-submit|_typing_transferred/);
});

test('first typing batch reaches the machine while an unrelated hub thread lock is held', async t => {
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-contention-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-fixture-lead', id = 'typing-fixture';
  await hub.save({ id, machine: 'hub', cards: [], pinned: {}, sent: [], queues: {}, sessions: [
    { name, role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [] },
  ] });
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let locked;
  const entered = new Promise(resolve => { locked = resolve; });
  const work = hub.withThread(id, async () => { locked(); await held; });
  await entered;
  const update = hub.updateThread.bind(hub);
  let admissionWrites = 0, reachedAt;
  hub.updateThread = (...args) => { admissionWrites++; return update(...args); };
  hub.client.preparePassThrough = async () => () => { reachedAt = performance.now(); return Promise.resolve({ status: 200, body: { ok: true } }); };
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 0, seq: 1, entries: [{ key: 'Enter' }] };
  let deadline;
  try {
    for (const risk of [false, true]) {
      if (risk) await update(id, thread => {
        thread.sessions[0].queue = [{ id: 'at-risk', submit_id: 'contended-attempt', source: 'user', text: 'original' }];
      });
      const started = performance.now();
      const result = await Promise.race([
        dispatch(hub, name, { ...body, seq: risk ? 2 : 1 }),
        new Promise((_, reject) => { deadline = setTimeout(() => reject(new Error('typing waited for lock')), 1000); }),
      ]);
      clearTimeout(deadline);
      assert.equal(result.status, 200);
      assert.ok(hub.isThreadLocked(id));
      assert.equal(admissionWrites, risk ? 1 : 0);
      assert.equal((await hub.threadSnapshot(id))._typing_admissions?.[0]?.submit_id, risk ? 'contended-attempt' : undefined);
      t.diagnostic(`first key while thread lock held: risk=${risk}, admission writes=${admissionWrites}, machine arrival=${(reachedAt - started).toFixed(2)} ms`);
    }
  } finally { clearTimeout(deadline); hub.closed = true; release(); await work; }
});

test('archive retains only the admitted exact attempt while a manual reply is held', async t => {
  const archive = require('../app/archive-confirmed.js');
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-archive-'), codeVersion: '' });
  await hub.state.init(); hub.archiveAutoSchedule = false;
  const entry = { id: 'entry', at: '2026-01-01T00:00:00Z', source: 'user', text: 'original', submit_id: 'submit', _lead_input: { id: 'submit', protocol: 'enrolled', state: 'possible_dispatch', session: 'wc-archive-lead', session_instance: 'instance', pane_generation: 1, machine: 'hub' } };
  const paused = { ...entry, id: 'paused', submit_id: 'paused-submit', text: 'waiting', _lead_input: { ...entry._lead_input, id: 'paused-submit', state: 'no_effect', typing_refusal: true } };
  const target = { name: 'wc-archive-lead', role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [entry, paused] };
  const thread = { id: 'archive-test', machine: 'hub', sessions: [target], queues: { [target.name]: target.queue }, cards: [], pinned: {}, sent: [] };
  await hub.save(thread);
  let finish, keyArrived, replied = false;
  const arrived = new Promise(resolve => { keyArrived = resolve; });
  const reply = new Promise(resolve => { finish = resolve; }).then(() => { replied = true; return { status: 200 }; });
  hub.client.preparePassThrough = async () => () => { keyArrived(); return reply; };
  const body = { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'Enter' }] };
  const key = dispatch(hub, target.name, body);
  try {
    await Promise.race([arrived, key.then(() => assert.fail('manual request returned before the held reply'))]);
    const started = performance.now();
    await archive.confirm(hub, thread.id, { confirmation_id: 'confirmation-1', incarnation: archive.incarnationOf(thread) });
    assert.equal(replied, false);
    const saved = await hub.thread(thread.id);
    assert.deepEqual(saved._typing_admissions.map(attempt => attempt.submit_id), ['submit']);
    assert.equal(saved._typing_transferred[0].entry.text, 'original');
    assert.equal(saved._typing_transferred[0].entry._lead_input.session_instance, 'instance');
    assert.equal(archive.lateEvidence(saved, { type: 'turn-ended', session: target.name, submission: { id: 'submit', state: 'done' } }), false);
    assert.deepEqual(saved._archived_queue.map(item => [item.id, item.state, Boolean(item._typing_admission)]), [['paused', 'unsent', false]]);
    await assert.rejects(dispatch(hub, target.name, { ...body, seq: 2 }), { status: 409 });
    t.diagnostic(`Archive committed in ${(performance.now() - started).toFixed(2)} ms while manual reply was held; exact submit retained, paused-submit outside fence`);
  } finally { hub.closed = true; finish(); await key; }
});

test('a transferred in-flight receipt frees the slot for later identical chat', async () => {
  const sessions = require('../app/sessions.js');
  const { dispatch } = require('../app/typing.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-receipt-order-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-order-lead', id = 'order-fixture';
  const lead = { name, role: 'lead', cli: 'codex', provider: 'gpt', account: 'default-gpt', live: true, ready: true, turn_ended: true, session_instance: 'instance', pane_generation: 1,
    _lead_input_enrollment: { id: 'enrollment', session: name, state: 'committed', protocol: 1 },
    queue: [{ id: 'old', source: 'user', text: 'identical', at: '2026-01-01T00:00:00Z' }, { id: 'later', source: 'user', text: 'identical', at: '2026-01-01T00:00:01Z' }] };
  await hub.save({ id, machine: 'hub', active_lead: name, sessions: [lead], queues: { [name]: lead.queue }, cards: [], pinned: {}, sent: [] });
  let releaseVerification;
  const verification = new Promise(resolve => { releaseVerification = resolve; });
  const receipts = new Map(), writes = [];
  let draft = false, owned = false;
  hub.call = async (_machine, route, method, body) => {
    if (method === 'GET' && route.includes('/receipts/')) return receipts.get(decodeURIComponent(route.split('/').pop()));
    if (method === 'GET' && route.startsWith('/v1/lead-input/')) return { protocol: 1, enrolled: true, session_instance: 'instance', pane_generation: 1, account: lead.account, idle_boundary: 'idle' };
    if (method === 'POST' && route.endsWith('/submit')) {
      if (owned || draft) { const error = new Error('typing pauses delivery'); error.status = 409; error.code = owned ? 'typing_paused' : 'typing_draft'; throw error; }
      writes.push({ id: body.id, text: body.text });
      const receipt = { id: body.id, disposition: 'accepted', turn_id: `turn-${body.id}`, turn_state: 'ended' };
      receipts.set(body.id, receipt);
      if (writes.length === 1) { draft = true; await verification; }
      return structuredClone(receipt);
    }
    throw new Error(`unexpected machine route ${method} ${route}`);
  };
  hub.client.preparePassThrough = async (_machine, _route, _method, body) => async () => {
    if (body.op === 'batch') { owned = true; receipts.get(writes[0].id).terminal_transferred = true; draft = false; }
    if (body.op === 'release') owned = false;
    return { status: 200, body: { ok: true } };
  };
  const oldWake = sessions.wakeOrdinary(hub, id, name);
  const identity = { session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
  const started = performance.now();
  try {
    await waitForHubEffect(() => writes.length === 1, 'first receipt verification held');
    await dispatch(hub, name, { ...identity, op: 'batch', seq: 1, entries: [{ key: 'C-u' }] });
    await waitForHubEffect(async () => (await hub.thread(id))._typing_transferred?.length === 1, 'transferred receipt retained');
    await dispatch(hub, name, { ...identity, op: 'release' });
    await waitForHubEffect(() => writes.length === 2, 'later identical input reaches machine');
    assert.deepEqual(writes.map(item => withoutAppTrailer(item.text)), ['identical', 'identical']);
    assert.notEqual(writes[0].id, writes[1].id);
    assert.ok(performance.now() - started < 10000);
    releaseVerification();
    await oldWake;
    const saved = await hub.thread(id);
    assert.equal(saved._typing_transferred[0].entry.text, 'identical');
    assert.equal(saved._typing_transferred[0].entry.submit_id, writes[0].id);
    assert.equal(saved.sessions[0].queue.length, 0);
    assert.equal(writes.length, 2);
  } finally { releaseVerification(); await oldWake.catch(() => {}); hub.closed = true; }
});

test('live hub keeps transferred receipt uncertain while later identical chat is delivered', async t => {
  const http = require('node:http');
  const dir = await makeTemp('typing-live-hub-');
  const receipts = new Map(), writes = [], calls = [];
  let oldReturned = false;
  let draft = false, owned = false, releaseVerification;
  const verification = new Promise(resolve => { releaseVerification = resolve; });
  const secret = 'typing-fixture-secret';
  const machine = http.createServer(async (req, res) => {
    const answer = (status, body) => { if (!res.destroyed) { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); } };
    if (req.headers['x-wheelchair-machine-secret'] !== secret) return answer(401, { error: 'unauthorized' });
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const input = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const url = new URL(req.url, 'http://fixture');
    calls.push({ method: req.method, path: url.pathname, op: input.op, id: input.id });
    if (req.method === 'GET' && url.pathname.includes('/receipts/')) return answer(200, receipts.get(decodeURIComponent(url.pathname.split('/').pop())) || { disposition: 'absent' });
    if (req.method === 'GET' && url.pathname.startsWith('/v1/lead-input/')) return answer(200, { protocol: 1, enrolled: true, session_instance: 'instance', pane_generation: 1, account: 'default-gpt', idle_boundary: 'idle' });
    if (req.method === 'POST' && url.pathname.endsWith('/typing')) {
      assert.equal(input.session_instance, 'instance'); assert.equal(input.pane_generation, 1);
      assert.equal(input.epoch, 'boot'); assert.equal(input.view, 'view'); assert.equal(input.generation, 'gen');
      if (input.op === 'acquire') { assert.equal(input.revision, 0); owned = true; }
      if (input.op === 'batch') { assert.equal(owned, true); assert.equal(input.revision, 1); receipts.get(writes[0].id).terminal_transferred = true; draft = false; }
      if (input.op === 'release') { assert.equal(owned, true); assert.equal(input.revision, 1); owned = false; }
      return answer(200, { ok: true, typing: { session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision: 1, state: owned ? 'owned' : 'idle' } });
    }
    if (req.method === 'POST' && url.pathname.endsWith('/submit')) {
      if (owned || draft) { calls.at(-1).declined = owned ? 'typing_paused' : 'typing_draft'; return answer(409, { error: 'typing holds delivery', code: calls.at(-1).declined }); }
      writes.push({ id: input.id, text: input.text });
      const receipt = { id: input.id, disposition: 'accepted', turn_id: `turn-${input.id}`, turn_state: 'ended' };
      receipts.set(input.id, receipt);
      if (writes.length === 1) { draft = true; const stale = structuredClone(receipt); await verification; oldReturned = true; return answer(200, stale); }
      return answer(200, receipt);
    }
    if (url.pathname === '/v1/sessions') return answer(200, [{ name: 'wc-aaaaaaaaaaaa-lead', thread_id: 'aaaaaaaaaaaa', managed: true, running: true, status: 'ready', session_instance: 'instance', pane_generation: 1 }]);
    if (url.pathname === '/v1/status') return answer(200, { accounts: [] });
    return answer(404, { error: 'not found' });
  });
  await new Promise(resolve => machine.listen(0, '127.0.0.1', resolve));
  const name = 'wc-aaaaaaaaaaaa-lead', id = 'aaaaaaaaaaaa';
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.address().port, secret } }));
  const seed = new Hub({ stateDir: dir, codeVersion: '' }); await seed.state.init();
  await seed.state.saveSettings({ assistant: 'on', agy_order_split: true });
  const lead = { name, role: 'lead', cli: 'codex', provider: 'gpt', account: 'default-gpt', live: true, ready: true, turn_ended: true, session_instance: 'instance', pane_generation: 1, queue: [], _lead_input_enrollment: { id: 'enrollment', session: name, state: 'committed', protocol: 1 } };
  await seed.save({ id, machine: 'hub', assistant: true, active_lead: name, sessions: [lead], queues: { [name]: [] }, cards: [], pinned: {}, sent: [] });
  let server;
  const started = performance.now();
  try {
    server = await startServer({ stateDir: dir });
    const context = { server };
    const first = api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'identical' } });
    await waitForHubEffect(() => writes.length === 1, 'live hub first submission');
    const second = await api(context, `/threads/${id}/messages`, { method: 'POST', body: { text: 'identical' } });
    assert.equal(second.status, 202);
    const identity = { session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1 };
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, revision: 0, op: 'acquire' } })).status, 200);
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, op: 'batch', seq: 1, entries: [{ key: 'C-u' }] } })).status, 200);
    const file = path.join(dir, 'threads', `${id}.json`);
    await waitForHubEffect(async () => JSON.parse(await fs.readFile(file, 'utf8'))._typing_transferred?.length === 1, 'live hub transfer persisted');
    await waitForHubEffect(() => calls.some(call => call.declined === 'typing_paused'), 'live hub pause refusal');
    const pausedId = calls.find(call => call.declined === 'typing_paused').id;
    const beforeRelease = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(beforeRelease.sessions[0].queue[0].submit_id, pausedId);
    await waitForHubEffect(async () => {
      const chat = (await api(context, `/threads/${id}/chat`)).body;
      return chat.thread?.queues?.[name]?.some(row => row.text === 'identical' && row.terminal_transferred === true);
    }, 'public retained original');
    assert.equal((await api(context, `/sessions/${name}/typing`, { method: 'POST', body: { ...identity, op: 'release' } })).status, 200);
    await waitForHubEffect(() => writes.length === 2, 'live hub later identical submission');
    assert.notEqual(writes[0].id, writes[1].id);
    assert.equal(writes[1].id, pausedId, 'retry keeps its refused reservation');
    assert.equal(oldReturned, false, 'later dispatch precedes old verdict');
    await waitForHubEffect(async () => {
      const state = JSON.parse(await fs.readFile(file, 'utf8'));
      return state.sent?.some(item => item.submit_id === writes[1].id) && !state.sessions[0].queue.length;
    }, 'live hub later receipt settled');
    await waitForHubEffect(async () => {
      const chat = (await api(context, `/threads/${id}/chat`)).body;
      const rows = chat.thread?.queues?.[name] || [];
      return rows.length === 1 && rows[0].text === 'identical' && rows[0].terminal_transferred === true;
    }, 'public original held and later queue removed');
    const laterSettledAt = performance.now();
    releaseVerification();
    assert.equal((await first).status, 202);
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    assert.equal(saved._typing_transferred[0].entry.text, 'identical');
    assert.equal(saved._typing_transferred[0].entry.submit_id, writes[0].id);
    assert.equal(saved._typing_transferred[0].session, name);
    assert.equal(saved._typing_transferred[0].machine, 'hub');
    assert.equal(saved._typing_transferred[0].session_instance, 'instance');
    assert.equal(saved._typing_transferred[0].pane_generation, 1);
    assert.deepEqual(writes.map(item => withoutAppTrailer(item.text)), ['identical', 'identical']);
    const ops = calls.filter(call => call.op).map(call => call.op);
    assert.deepEqual(ops, ['acquire', 'batch', 'release']);
    const refused = calls.findIndex(call => call.declined === 'typing_paused');
    const released = calls.findIndex(call => call.op === 'release');
    const retried = calls.findIndex((call, index) => index > released && call.path.endsWith('/submit') && call.id === pausedId);
    assert.ok(refused < released && released < retried, 'release wakes the same refused reservation');
    assert.ok(performance.now() - started < 15000);
    t.diagnostic(JSON.stringify({
      manual_ops: ops, first_submit: writes[0].id, pause_refused: pausedId, later_settled: writes[1].id,
      later_settled_ms: Number((laterSettledAt - started).toFixed(2)),
      old_reply_ms: Number((performance.now() - started).toFixed(2)), old_held: saved._typing_transferred[0].entry.submit_id,
    }));
  } finally {
    releaseVerification();
    if (server) await server.stop();
    await new Promise(resolve => machine.close(resolve));
  }
});

test('legacy worker retries a typing refusal using the same reservation', async () => {
  const sessions = require('../app/sessions.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-legacy-retry-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-fixture-worker', id = 'legacy-retry';
  const worker = { name, role: 'worker', cli: 'codex', live: true, ready: true, turn_ended: true,
    session_instance: 'instance', pane_generation: 1, queue: [{ id: 'entry', source: 'user', text: 'hello', at: '2026-01-01T00:00:00Z' }] };
  await hub.save({ id, machine: 'hub', sessions: [worker], queues: { [name]: worker.queue }, cards: [], pinned: {}, sent: [] });
  const calls = [];
  hub.call = async (_machine, route, method, body) => {
    if (method === 'GET' && route.endsWith('/message-start/v1/capability')) throw Object.assign(new Error('not found'), { status: 404 });
    assert.equal(method, 'POST'); assert.ok(route.endsWith('/submit'));
    calls.push(body);
    if (calls.length === 1) throw Object.assign(new Error('manual draft remains'), { status: 409, code: 'typing_draft' });
    return { ok: true };
  };
  try {
    await sessions.wakeOrdinary(hub, id, name);
    const held = await hub.thread(id);
    assert.equal(held.sessions[0].queue[0]._lead_input.typing_refusal, true);
    assert.equal(held.sessions[0].delivery_error.code, 'typing_draft');
    await sessions.wakeOrdinary(hub, id, name);
    const saved = await hub.thread(id);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].submit_id, calls[1].submit_id);
    assert.equal(saved.sessions[0].queue.length, 0);
  } finally { hub.closed = true; }
});

test('manual transfer reconciliation does not reserve a later queue entry', async () => {
  const sessions = require('../app/sessions.js');
  const transfers = require('../app/typing-transfers.js');
  const hub = new Hub({ stateDir: await makeTemp('typing-reconcile-reservation-'), codeVersion: '' });
  await hub.state.init();
  const name = 'wc-reconcile-worker', id = 'reconcile-reservation';
  const worker = { name, role: 'worker', cli: 'codex', live: true, ready: true, turn_ended: true,
    session_instance: 'instance', pane_generation: 1, queue: [{ id: 'later', source: 'user', text: 'later', at: '2026-01-01T00:00:00Z' }] };
  await hub.save({ id, machine: 'hub', sessions: [worker], queues: { [name]: worker.queue }, cards: [], pinned: {}, sent: [] });
  let calls = 0;
  hub.call = async (_machine, route, method) => {
    if (method === 'GET' && route.endsWith('/message-start/v1/capability')) throw Object.assign(new Error('not found'), { status: 404 });
    calls++;
    return { ok: true };
  };
  const finish = transfers.begin(hub, id, name);
  try {
    await sessions.wakeOrdinary(hub, id, name);
    assert.equal(calls, 0);
    assert.equal((await hub.thread(id)).sessions[0].queue[0].submit_id, undefined);
    finish();
    await sessions.wakeOrdinary(hub, id, name);
    assert.equal(calls, 1);
    assert.equal((await hub.thread(id)).sessions[0].queue.length, 0);
  } finally { hub.closed = true; }
});

test('a proven no-effect typing refusal can migrate when its lead ends', async () => {
  const leadInput = require('../app/lead-input.js');
  const entry = { id: 'waiting', submit_id: 'refused', source: 'user', text: 'keep waiting', _lead_input: { id: 'refused', protocol: 'enrolled', state: 'no_effect', typing_refusal: true } };
  const target = { name: 'wc-ended-lead', role: 'lead', live: false, queue: [entry] };
  const thread = { id: 'ended-refusal', machine: 'hub', sessions: [target], queues: { [target.name]: target.queue } };
  const result = await leadInput.reconcileSessionReceipts({}, thread, target);
  assert.equal(result.changed, true);
  assert.equal(result.unresolved, false);
  assert.equal(entry.text, 'keep waiting');
  assert.equal(entry.submit_id, undefined);
  assert.equal(entry._lead_input, undefined);
});

test('after restart Archive preserves a missing exact receipt and settles later ordinary evidence on the same pane', async t => {
  const archive = require('../app/archive-confirmed.js');
  const { dispatch } = require('../app/typing.js');
  const dir = await makeTemp('typing-archive-restart-');
  const first = new Hub({ stateDir: dir, codeVersion: '' }); await first.state.init();
  const id = 'archive-restart', name = 'wc-archive-lead';
  const entry = { id: 'old', submit_id: 'submit-old', text: 'original', source: 'user', at: '2026-01-01T00:00:00Z', _lead_input: { id: 'submit-old', protocol: 'enrolled', state: 'possible_dispatch', session: name, machine: 'hub', session_instance: 'instance', pane_generation: 1 } };
  const otherPane = { ...entry, id: 'other-pane', submit_id: 'submit-other-pane', _lead_input: { ...entry._lead_input, id: 'submit-other-pane', pane_generation: 0 } };
  const target = { name, role: 'lead', live: true, ready: true, session_instance: 'instance', pane_generation: 1, queue: [entry, otherPane] };
  const thread = { id, machine: 'hub', sessions: [target], queues: { [name]: target.queue }, cards: [], pinned: {}, sent: [] };
  await first.save(thread);
  const stale = await first.thread(id);
  let finish, mutationReached;
  const reply = new Promise(resolve => { finish = resolve; });
  const reached = new Promise(resolve => { mutationReached = resolve; });
  first.client.preparePassThrough = async () => () => { mutationReached(); return reply; };
  const key = dispatch(first, name, { op: 'batch', session_instance: 'instance', pane_generation: 1, epoch: 'boot', view: 'view', generation: 'gen', revision: 1, seq: 1, entries: [{ key: 'C-u' }] });
  const hub = new Hub({ stateDir: dir, codeVersion: '' });
  try {
    await Promise.race([reached, key.then(() => assert.fail('manual request returned before the hub restart'))]);
    // A still-running operation can publish a copy read before the typing admission.
    await first.save(stale);
    await first.close();
    await hub.state.init(); hub.archiveAutoSchedule = false;
    const later = { ...entry, id: 'later', submit_id: 'submit-later', text: 'ordinary later', _lead_input: { ...entry._lead_input, id: 'submit-later' } };
    await hub.updateThread(id, current => { current.sessions[0].queue.push(later); });
    const reads = [];
    let transferred = false;
    hub.call = async (machine, route, method, body) => {
      assert.equal(machine, 'hub');
      if (route === '/v1/status') return { archive_confirmed_protocol: 1 };
      if (route === '/v1/archive-confirmed') {
        const { thread_id, operation_id, incarnation, step } = body;
        return { protocol: 1, thread_id, operation_id, incarnation, revision: step === 'stop' ? 1 : 2,
          stopped: true, legacy_drained: true, complete: step === 'preserve',
          pending: [], attention: [], stopped_sessions: [name], kept_files: [], worktrees: [] };
      }
      assert.equal(method, 'GET');
      const submitId = route.split('/').at(-1);
      assert.equal(route, `/v1/lead-input/${name}/receipts/${submitId}`);
      reads.push(submitId);
      if (submitId !== 'submit-old') return { disposition: 'unknown' };
      return { id: submitId, disposition: transferred ? 'accepted' : 'absent', terminal_transferred: transferred, session_instance: 'instance', pane_generation: 1 };
    };
    const started = performance.now();
    await archive.confirm(hub, id, { confirmation_id: 'confirmation-restart', incarnation: archive.incarnationOf(thread) });
    let saved = await hub.thread(id);
    assert.deepEqual(saved._typing_admissions, [{
      thread: id, machine: 'hub', session: name, session_instance: 'instance', pane_generation: 1,
      owner_session: name, entry_id: 'old', submit_id: 'submit-old', protocol: 'enrolled',
    }]);
    assert.deepEqual(saved._archived_queue.map(row => [row.id, row.state, Boolean(row._typing_admission)]),
      [['old', 'uncertain', true], ['other-pane', 'uncertain', false], ['later', 'uncertain', false]]);
    const complete = (submit, delivery) => hub.event({ thread_id: id, session: name, type: 'turn-ended', delivery_id: delivery, submission: { id: submit, state: 'done' } });
    await complete('submit-old', 'late-old');
    await complete('submit-later', 'late-later');
    saved = await hub.thread(id);
    assert.equal(saved._archived_queue[0].text, 'original');
    assert.equal(saved._archived_queue[0].terminal_transferred, undefined);
    const states = saved._archived_queue.map(row => [row.id, row.state]);
    assert.deepEqual(states, [['old', 'uncertain'], ['other-pane', 'uncertain'], ['later', 'delivered']]);
    assert.deepEqual(reads, ['submit-old']);
    t.diagnostic(`restart Archive and callbacks: ${JSON.stringify(states)}, receipt lookups=${JSON.stringify(reads)}, ${(performance.now() - started).toFixed(2)} ms`);
    await archive.advance(hub, id, { force: true });
    saved = await hub.thread(id);
    assert.equal(saved._archive_operation.complete, true);
    assert.equal(saved._archived_queue[0].state, 'uncertain', 'final Archive cleanup cannot treat a missing exact receipt as unsent');
    assert.deepEqual(reads, ['submit-old', 'submit-old', 'submit-other-pane']);
    transferred = true;
    await complete('submit-old', 'late-confirmed-transfer');
    saved = await hub.thread(id);
    assert.equal(saved._archived_queue[0].state, 'uncertain');
    assert.equal(saved._archived_queue[0].terminal_transferred, true);
    assert.equal(saved._archived_queue[0].receipt.session_instance, 'instance');
  } finally { hub.closed = true; finish({ status: 200 }); await key; }
});
