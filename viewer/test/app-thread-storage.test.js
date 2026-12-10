'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { makeTemp } = require('../../test-support/run-dir');
const { State } = require('../app/state');
const sessionBriefs = require('../app/session-briefs');
const { mergeDurableSentItems } = require('../app/chat-sent');
const { buildAgents } = require('../app/agents');
const { buildHandoffFile } = require('../app/handoff');
const { hasRecordedSentWithSpill } = require('../app/lead-input');

// Spec S4: smaller thread files. Numbers in test names are the plan's Validation numbers.

const BIG = 'x'.repeat(20 * 1024);
const MINUTE = 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

function restartContext(extra = {}) {
  return { thread: 't1', title: 'Thread one', by: 'assistant', private_state: BIG, ...extra };
}
function initRestart(extra) { return '[wc:init]\n[wc:context restart]\n' + JSON.stringify(restartContext(extra)); }
function initSuccession() {
  return '[wc:init]\n[wc:context succession]\n' + JSON.stringify({ thread: 't1', title: 'Thread one', predecessor: { name: 'old-lead', account: 'Work' }, private_state: BIG });
}

async function store() {
  const dir = await makeTemp('thread-storage-');
  const state = new State(dir);
  await state.init();
  return state;
}

function baseThread(id = 't1', extra = {}) {
  return { id, title: 'Thread one', machine: 'hub', project: '/srv/p', created_at: ago(60 * MINUTE), sessions: [], cards: [], queues: {}, sent: [], ...extra };
}

function step(id, extra = {}) {
  return { id, kind: 'shell', label: id, key: `shell:${id}`, started_at: ago(50 * MINUTE), ended_at: ago(49 * MINUTE), ...extra };
}

async function rows(state, thread) {
  return (await mergeDurableSentItems({ state }, thread, [])).map((row) => ({ ...row }));
}

test('21. a large initialize entry is offloaded, readSentBody returns it, and it shares one file with an identical brief', async () => {
  const state = await store();
  const text = initRestart();
  const thread = baseThread('t1', {
    sessions: [{ name: 'lead', role: 'lead', live: true, brief: text }, { name: 'gone', role: 'lead', live: false, brief: text }],
    sent: [{ submit_id: 's1', queue_id: 'q1', source: 'initialize', to: 'lead', at: ago(MINUTE), text, transcript_record: { uuid: 'u1' }, receipt_binding: { pane_generation: 2 } }],
  });
  await state.save(thread);
  const saved = await state.thread('t1');
  const entry = saved.sent[0];
  assert.equal(entry.text_ref, sessionBriefs.refForBrief(text));
  assert.equal(entry.text_bytes, Buffer.byteLength(text));
  assert.ok(entry.text.length < 300, 'stand-in is short');
  assert.ok(entry.text.startsWith('[wc:init]\n[wc:context restart]\n'));
  assert.deepEqual(JSON.parse(entry.text.split('\n')[2]), { thread: 't1', title: 'Thread one', by: 'assistant' });
  for (const [key, value] of Object.entries({ submit_id: 's1', queue_id: 'q1', source: 'initialize', to: 'lead', transcript_record: { uuid: 'u1' }, receipt_binding: { pane_generation: 2 } })) assert.deepEqual(entry[key], value, key);
  assert.equal(await state.readSentBody('t1', entry), text);
  assert.equal(await state.readSentBody('t1', { text: 'plain' }), 'plain');
  // The live lead keeps its inline brief; the ended one moved to the same content-addressed file.
  assert.equal(saved.sessions[0].brief, text);
  assert.equal(saved.sessions[1].brief_ref, entry.text_ref);
  assert.deepEqual(await fs.readdir(path.join(sessionBriefs.briefsDir(state.dir), 't1')), [entry.text_ref]);
});

test('22. unmatched chat rows for restart and succession contexts are the same after offloading', async () => {
  const state = await store();
  const sent = [
    { submit_id: 'a', source: 'initialize', to: 'lead', at: ago(5 * MINUTE), text: initRestart() },
    { submit_id: 'b', source: 'initialize', to: 'lead', at: ago(4 * MINUTE), text: initRestart({ by: undefined, assistant: true }) },
    { submit_id: 'c', source: 'initialize', to: 'lead', at: ago(3 * MINUTE), text: initRestart({ by: undefined }) },
    { submit_id: 'd', source: 'initialize', to: 'lead', at: ago(2 * MINUTE), text: initSuccession() },
    { submit_id: 'e', source: 'initialize', to: 'lead', at: ago(MINUTE), text: '[wc:init]\n[wc:context restart]\n{broken ' + BIG },
  ];
  const before = await rows(state, baseThread('t1', { sent: structuredClone(sent) }));
  assert.deepEqual(before.map((row) => row.text), ['Lead restarted by your assistant', 'Assistant restarted · starting fresh', 'Lead restarted', 'Lead took over from old-lead (account change)', 'Lead restarted']);
  await state.save(baseThread('t1', { sent: structuredClone(sent) }));
  const saved = await state.thread('t1');
  assert.ok(saved.sent.every((entry) => entry.text_ref), 'every entry offloaded');
  assert.equal(saved.sent[4].text, '[wc:init]\n[wc:context restart]');
  assert.deepEqual(await rows(state, saved), before);
});

test('23. visible_text equal to text is dropped and the chat text is unchanged', async () => {
  const state = await store();
  const sent = [{ submit_id: 'u1', source: 'user', to: 'lead', at: ago(MINUTE), text: 'hello there', visible_text: 'hello there' }];
  const before = await rows(state, baseThread('t1', { sent: structuredClone(sent) }));
  await state.save(baseThread('t1', { sent: structuredClone(sent) }));
  const saved = await state.thread('t1');
  assert.equal(Object.hasOwn(saved.sent[0], 'visible_text'), false);
  assert.equal(saved.sent[0].text, 'hello there');
  assert.deepEqual(await rows(state, saved), before);
  assert.equal(before[0].text, 'hello there');
});

test('24. old ended sessions are trimmed with full history in the sidecar; young and recoverable ones are left alone', async () => {
  const state = await store();
  const steps = [];
  for (let i = 0; i < 12; i++) steps.push(step(`s${i}`, i % 3 === 0 ? { internal: true } : {}));
  steps.push(step('ft', { label: 'wheelchair follow-through', internal: true }));
  const turns = [{ started_at: ago(55 * MINUTE), ended_at: ago(50 * MINUTE) }];
  const session = (name, extra) => ({ name, role: 'worker', live: false, ended_at: ago(11 * MINUTE), steps: structuredClone(steps), turns: structuredClone(turns), step_counts: { shell: 12 }, switches: [{ from: 'a' }], queue: [{ text: 'left' }], command: 'x', planning: { a: 1 }, ...extra });
  const thread = baseThread('t1', { sessions: [
    { name: 'lead', role: 'lead', live: true, steps: [] },
    session('old'),
    session('young', { ended_at: ago(9 * MINUTE) }),
    session('recoverable', { recovery: { at: ago(MINUTE) } }),
  ] });
  const activity = (t) => Object.fromEntries(buildAgents([t]).flatMap(function walk(node) { return [[node.session?.name ?? node.name, node.session?.activity ?? node.activity], ...(node.children || []).flatMap(walk)]; }).filter(([name]) => name));
  const before = activity(structuredClone(thread));
  await state.save(structuredClone(thread));
  const saved = await state.thread('t1');
  const [_, old, young, recoverable] = saved.sessions;
  assert.equal(old.history_archived, true);
  assert.equal(Object.hasOwn(old, 'turns'), false);
  assert.deepEqual(old.steps.map((s) => s.id), ['s5', 's7', 's8', 's10', 's11']);
  for (const key of ['step_counts', 'switches', 'queue', 'command', 'planning']) assert.deepEqual(old[key], session('old')[key], key);
  assert.equal(young.history_archived, undefined); assert.equal(young.steps.length, steps.length); assert.deepEqual(young.turns, turns);
  assert.equal(recoverable.history_archived, undefined); assert.equal(recoverable.steps.length, steps.length);
  assert.deepEqual(activity(saved), before);
  assert.ok(before.old, 'the trimmed session is on the Agents screen');
  const history = await state.readSessionHistory('t1');
  assert.deepEqual(history.map((h) => h.name), ['old']);
  assert.deepEqual(history[0].steps, steps);
  assert.deepEqual(history[0].turns, turns);
  assert.equal((await fs.stat(state.sessionsPath('t1'))).mode & 0o777, 0o600);
  // A later save does not trim or append again; a bad sidecar line is skipped and the last line per name wins.
  await state.save(saved);
  assert.equal((await state.readSessionHistory('t1')).length, 1);
  await fs.appendFile(state.sessionsPath('t1'), '{broken\n' + JSON.stringify({ name: 'old', archived_at: 'later', steps: [], turns: [] }) + '\n');
  assert.equal((await state.readSessionHistory('t1'))[0].archived_at, 'later');
});

test('24. an offloaded entry with a style-trailer visible_text renders the same chat row', async () => {
  const state = await store();
  const text = initSuccession();
  const sent = [{ submit_id: 'st', source: 'initialize', to: 'lead', at: ago(MINUTE), text: `${text}\n\n[wc:style]\nbe terse`, visible_text: text }];
  const before = await rows(state, baseThread('t1', { sent: structuredClone(sent) }));
  await state.save(baseThread('t1', { sent: structuredClone(sent) }));
  const saved = await state.thread('t1');
  assert.ok(saved.sent[0].text_ref);
  assert.equal(Object.hasOwn(saved.sent[0], 'visible_text'), false);
  assert.deepEqual(await rows(state, saved), before);
  assert.equal(before[0].text, 'Lead took over from old-lead (account change)');
});

test('25. the startup sweep migrates a legacy pretty file to compact once', async () => {
  const state = await store();
  const text = initRestart();
  const legacy = baseThread('t1', {
    sent: [
      { submit_id: 'st', source: 'initialize', to: 'lead', at: ago(MINUTE), text: `${text}\n\n[wc:style]\nbe terse`, visible_text: text },
      { submit_id: 'u', source: 'user', at: ago(MINUTE), text: 'hi', visible_text: 'hi' },
    ],
    sessions: [{ name: 'old', role: 'worker', live: false, ended_at: ago(20 * MINUTE), steps: [step('a'), step('b')], turns: [{}] }],
  });
  const plain = baseThread('t2');
  await fs.writeFile(state.threadPath('t1'), JSON.stringify(legacy, null, 2) + '\n');
  await fs.writeFile(state.threadPath('t2'), JSON.stringify(plain, null, 2) + '\n');
  const sizeBefore = (await fs.stat(state.threadPath('t1'))).size;
  const first = await state.sweepSessionBriefs();
  assert.deepEqual(first, { scanned: 2, compacted: 2, failed: 0 });
  const body = await fs.readFile(state.threadPath('t1'), 'utf8');
  assert.equal(body, JSON.stringify(JSON.parse(body)) + '\n');
  assert.equal(await fs.readFile(state.threadPath('t2'), 'utf8'), JSON.stringify(plain) + '\n');
  assert.ok(Buffer.byteLength(body) < sizeBefore / 4, `${Buffer.byteLength(body)} vs ${sizeBefore}`);
  const record = JSON.parse(body);
  assert.ok(record.sent[0].text_ref);
  assert.equal(Object.hasOwn(record.sent[0], 'visible_text'), false);
  assert.equal(Object.hasOwn(record.sent[1], 'visible_text'), false);
  assert.equal(record.sessions[0].history_archived, true);
  const stats = await Promise.all(['t1', 't2'].map((id) => fs.stat(state.threadPath(id), { bigint: true })));
  const second = await state.sweepSessionBriefs();
  assert.deepEqual(second, { scanned: 2, compacted: 0, failed: 0 });
  const after = await Promise.all(['t1', 't2'].map((id) => fs.stat(state.threadPath(id), { bigint: true })));
  assert.deepEqual(after.map((s) => [s.ino, s.mtimeNs]), stats.map((s) => [s.ino, s.mtimeNs]));
  assert.equal((await state.readSessionHistory('t1')).length, 1);
});

test('26. deleteThread removes the sessions sidecar', async () => {
  const state = await store();
  await state.save(baseThread('t1', { sessions: [{ name: 'old', role: 'worker', live: false, ended_at: ago(20 * MINUTE), steps: [step('a')], turns: [] }] }));
  await fs.access(state.sessionsPath('t1'));
  await state.deleteThread('t1');
  await assert.rejects(fs.access(state.sessionsPath('t1')), { code: 'ENOENT' });
  await assert.rejects(fs.access(state.threadPath('t1')), { code: 'ENOENT' });
});

test('27. handoff export history is identical before and after compaction', async () => {
  const state = await store();
  const thread = baseThread('t1', {
    sent: [
      { submit_id: 'u1', source: 'user', at: ago(5 * MINUTE), text: 'please build it', visible_text: 'please build it' },
      { submit_id: 'i', source: 'initialize', to: 'lead', at: ago(4 * MINUTE), text: initRestart() },
      { submit_id: 'c1', source: 'card', at: ago(3 * MINUTE), text: '[card k1] picked: yes', visible_text: '[card k1] picked: yes' },
    ],
    cards: [{ id: 'k1', kind: 'note', text: 'a note', created_at: ago(2 * MINUTE) }],
  });
  const history = (t) => structuredClone(buildHandoffFile(t, { head: 'abc', stage: 'building' }).history);
  const before = history(structuredClone(thread));
  assert.ok(before.length >= 2);
  await state.save(structuredClone(thread));
  assert.deepEqual(history(await state.thread('t1')), before);
});

test('28. hasRecordedSentWithSpill still finds an offloaded entry by submit_id', async () => {
  const state = await store();
  await state.save(baseThread('t1', { sent: [{ submit_id: 'init-1', source: 'initialize', to: 'lead', at: ago(MINUTE), text: initRestart() }] }));
  const saved = await state.thread('t1');
  assert.ok(saved.sent[0].text_ref);
  const hub = { state };
  assert.equal(await hasRecordedSentWithSpill(hub, saved, { name: 'lead' }, 'init-1'), true);
  // Spilled: the entry is only in the append-only sibling.
  await state.appendSent('t1', saved.sent);
  assert.equal(await hasRecordedSentWithSpill(hub, { ...saved, sent: [], sent_spilled: true }, { name: 'lead' }, 'init-1'), true);
  assert.equal(await hasRecordedSentWithSpill(hub, saved, { name: 'lead' }, 'other'), false);
});

test('29. no thread API output carries text_ref or text_bytes', { timeout: 30000 }, async (t) => {
  const { Hub } = require('../app/hub');
  const { emptyThread } = require('../app/threads');
  const { handle } = require('../app/routes');
  const dir = await makeTemp('thread-storage-api-');
  const hub = new Hub({ stateDir: dir, updateCheckInterval: 0 });
  await hub.state.init();
  await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hub: { name: 'hub', host: '127.0.0.1', port: 1 } }));
  hub.call = async () => { throw new Error('isolated unreachable machine'); };
  t.after(async () => { await Promise.allSettled([...hub.remotePlanPromises, ...hub.threadLocks.values()]); await hub.close(); });
  const text = initRestart();
  const row = { ...emptyThread({ machine: 'hub', project: '/srv/p' }), id: 'apiaaaaaaaaa', title: 'API', lead_name: 'apiaaaaaaaaa-lead',
    sessions: [{ name: 'apiaaaaaaaaa-lead', role: 'lead', live: false, ended_at: ago(20 * MINUTE) }],
    sent: [
      { submit_id: 'i1', source: 'initialize', to: 'apiaaaaaaaaa-lead', at: ago(MINUTE), text: `${text}\n\n[wc:style]\nbe terse`, visible_text: text },
      { submit_id: 'c1', source: 'context', to: 'apiaaaaaaaaa-lead', at: ago(MINUTE), text: `[wc:context restart] Thread state:\n${JSON.stringify(restartContext())}` },
    ] };
  await fs.writeFile(hub.threadPath(row.id), JSON.stringify(row, null, 2));
  await hub.state.sweepSessionBriefs();
  const stored = await hub.thread(row.id);
  assert.ok(stored.sent.every((entry) => entry.text_ref && entry.text_bytes), 'entries are offloaded in the hub');
  async function call(method, route) {
    let status, payload;
    const req = Readable.from(method === 'POST' ? [Buffer.from('{}')] : []); req.method = method; req.headers = {};
    await handle(hub, req, { writeHead(s) { status = s; }, setHeader() {}, end(s) { payload = String(s); } }, new URL('http://localhost/wheelchair/api' + route), false);
    assert.equal(status, 200, route);
    return payload;
  }
  const outputs = {
    list: await call('GET', '/threads'),
    chat: await call('GET', `/threads/${row.id}/chat`),
    open: await call('POST', `/threads/${row.id}/open`),
  };
  for (const [name, body] of Object.entries(outputs)) {
    assert.ok(body.includes('[wc:context restart]') || name === 'chat', `${name} returns the sent entries`);
    assert.equal(body.includes('text_ref'), false, `${name} has no text_ref`);
    assert.equal(body.includes('text_bytes'), false, `${name} has no text_bytes`);
    assert.equal(body.includes('private_state'), false, `${name} has no hidden body`);
  }
  assert.ok(JSON.parse(outputs.chat).items.some((item) => item.text === 'Lead restarted by your assistant'));
});
