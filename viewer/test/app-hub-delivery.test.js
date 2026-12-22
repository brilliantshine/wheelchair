'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { Hub } = require('../app/hub.js');
const { api, card, event, machinePost, thread, waitForHubEffect } = require('./helpers/app.js');
const { withoutAppTrailer } = require('./helpers/app-machine.js');
const { waitForSubmitted, withContext, startSublead, startVerifier } = require('./helpers/app-hub.js');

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
