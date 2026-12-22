'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const { validate } = require('../app/card.js');
const { Hub } = require('../app/hub.js');
const { api, card, event, machinePost, thread } = require('./helpers/app.js');
const { waitForSubmitted, withContext, startSublead } = require('./helpers/app-hub.js');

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
