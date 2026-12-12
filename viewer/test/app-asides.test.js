'use strict';

require('./helpers/isolate-models.js');
const { makeTemp } = require('../../test-support/run-dir');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Hub: AppHub } = require('../app/hub.js');
class Hub extends AppHub {
  async prepareCall(machine, route, method, ...rest) {
    const [pathname, query] = route.split('?');
    if (!new URLSearchParams(query).has('cleanup_thread_id')) return super.prepareCall(machine, route, method, ...rest);
    return async () => {
      const reply = await this.call(machine, pathname, method, ...rest);
      return method === 'DELETE' ? { ok: true, ...reply } : reply;
    };
  }
}
function mockLegacyArchive(hub) {
  const original = hub.prepareCall.bind(hub);
  hub.prepareCall = async (machine, route, ...rest) => route === '/v1/archive'
    ? () => hub.call(machine, route, ...rest) : original(machine, route, ...rest);
}
const asides = require('../app/asides.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const { AsideTurns } = require('../../machine/lib/aside-turns.js');
const connectors = require('../../connectors');

test('public aside omits the saved private dispatch prompt', () => {
  const aside = { seed_context: 'private', turn: { id: 'turn', dispatch: { prompt: 'private' } } };
  assert.deepEqual(asides.publicAside(aside), { turn: { id: 'turn' } });
  assert.equal(aside.turn.dispatch.prompt, 'private');
});

test('assistant ids count hidden transcript text before filtering', () => {
  const { transcriptItems } = require('../app/hub.js');
  const rows = [{ type: 'user', origin: { kind: 'human' }, message: { content: '[wc:role] instructions' } }, { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'hidden' }] } }, { type: 'user', origin: { kind: 'human' }, message: { content: 'visible' } }, { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'answer' }] } }];
  assert.equal(transcriptItems('claude', rows.map(JSON.stringify).join('\n'), {}, 'lead').at(-1).id, 'lead#1');
});

test('aside turns fork, resume, save before ack, and retry failures', async () => {
  const dir = await makeTemp('wc-asides-');
  const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), graphCacheRoot: dir });
  await hub.state.init();
  const thread = { id: 'aside-test', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [], cards: [], pinned: {}, queues: {}, sent: [] };
  const aside = { id: 'a', number: 1, anchor: { quote: 'words' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [{ kind: 'start', text: 'why?' }], turn: null, history: [], failed: null };
  thread.asides.push(aside); await hub.save(thread);
  const original = settings.modelCommand;
  let modelPrefix = 'model';
  settings.modelCommand = async (_, args) => ({ stdout: args[0] === 'effort' ? 'high' : `${modelPrefix}-${args[1]}` });
  const turns = new Map(), posts = [];
  hub.call = async (_, route, method, body) => {
    if (route === '/v1/aside-turns' && method === 'POST') { posts.push(body); turns.set(body.turn_id, { state: 'running' }); return {}; }
    const id = route.split('/')[3];
    if (route.endsWith('/ack')) { assert.equal((await hub.thread(thread.id)).asides[0].turn, null); return {}; }
    if (!turns.has(id)) { const error = new Error('missing'); error.status = 404; throw error; }
    return turns.get(id);
  };
  try {
    await asides.pump(hub, thread.id);
    let current = (await hub.thread(thread.id)).asides[0];
    assert.equal(posts[0].mode, 'fork'); assert.equal(posts[0].from, 'parent'); assert.ok(posts[0].style); assert.equal(posts[0].access, 'read-only');
    await settings.update(hub, (value) => { value.aside_access = 'full'; });
    modelPrefix = 'changed';
    turns.set(current.turn.id, { state: 'ok', reply: 'answer', conversation_id: 'fork' });
    await asides.pump(hub, thread.id);
    current = (await hub.thread(thread.id)).asides[0]; assert.equal(current.history[0].reply, 'answer'); assert.equal(current.history[0].model, 'model-standard');
    const record = await hub.thread(thread.id); await asides.change(hub, record, record.asides[0], 'messages', { text: 'again' });
    await asides.pump(hub, thread.id); current = (await hub.thread(thread.id)).asides[0];
    assert.equal(posts[1].mode, 'resume'); assert.equal(posts[1].from, 'fork'); assert.equal(posts[1].access, 'full');
    turns.set(current.turn.id, { state: 'failed', error: 'failed' }); await asides.pump(hub, thread.id);
    current = (await hub.thread(thread.id)).asides[0]; assert.equal(current.failed, 'failed'); assert.equal(current.pending[0].text, 'again');
    const retry = await hub.thread(thread.id); await asides.change(hub, retry, retry.asides[0], 'retry', {}); await asides.pump(hub, thread.id);
    assert.match(posts[2].prompt, /again/);
    current = (await hub.thread(thread.id)).asides[0];
    turns.set(current.turn.id, { state: 'ok', reply: '[wc:step-up] difficult', conversation_id: 'fork' });
    await asides.pump(hub, thread.id);
    current = (await hub.thread(thread.id)).asides[0];
    assert.equal(current.slot, 'heavy'); assert.equal(current.history.at(-1).text, 'Thinking harder: difficult');
    assert.match(posts.at(-1).prompt, /again/); assert.match(posts.at(-1).prompt, /slot=heavy/);
    turns.set(current.turn.id, { state: 'ok', reply: 'better', conversation_id: 'fork' });
    const closing = await hub.thread(thread.id); await asides.change(hub, closing, closing.asides[0], 'close', { outcome: 'done' });
    const count = posts.length; await asides.pump(hub, thread.id);
    current = (await hub.thread(thread.id)).asides[0]; assert.equal(current.history.at(-1).reply, 'better'); assert.equal(posts.length, count);
    const reopen = await hub.thread(thread.id); await asides.change(hub, reopen, reopen.asides[0], 'messages', { text: 'new question' });
    await asides.pump(hub, thread.id); assert.match(posts.at(-1).prompt, /new question/);
    current = (await hub.thread(thread.id)).asides[0];
    await assert.rejects(() => asides.change(hub, current, current, 'summary', {}), { status: 409 });

  } finally { settings.modelCommand = original; }
});

test('step-up refusal retries once; controls never step up; graphs are saved', async () => {
  const dir = await makeTemp('wc-asides-edge-');
  const saved = [], calls = [];
  const hub = new Hub({ stateDir: dir, graphCacheRoot: dir, saveGraph: async (file, value) => saved.push({ file, value }) });
  await hub.state.init();
  const aside = { id: 'a', number: 1, anchor: { quote: 'words' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [{ kind: 'start', text: 'why?' }], turn: null, history: [], failed: null };
  await hub.save({ id: 'edges', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] });
  const original = settings.modelCommand;
  settings.modelCommand = async (_, args) => { if (args.includes('heavy')) { const error = new Error('unused'); error.code = 3; throw error; } return { stdout: args[0] === 'effort' ? 'high' : 'model' }; };
  const machine = new Map();
  hub.call = async (_, route, method, body) => {
    if (route === '/v1/aside-turns') { calls.push(body); machine.set(body.turn_id, { state: 'running' }); return {}; }
    if (route.endsWith('/ack')) return {};
    const id = route.split('/')[3]; if (machine.has(id)) return machine.get(id);
    const error = new Error('missing'); error.status = 404; throw error;
  };
  try {
    await asides.pump(hub, 'edges'); let a = (await hub.thread('edges')).asides[0];
    machine.set(a.turn.id, { state: 'ok', conversation_id: 'fork', reply: '[wc:step-up] hard' });
    await asides.pump(hub, 'edges'); a = (await hub.thread('edges')).asides[0];
    assert.equal(a.history[0].text, "Can't think harder: the stronger model is off in Settings");
    assert.match(calls.at(-1).prompt, /Answer now; stepping up isn't available/);
    machine.set(a.turn.id, { state: 'ok', conversation_id: 'fork', reply: '[wc:step-up] again' });
    await asides.pump(hub, 'edges'); a = (await hub.thread('edges')).asides[0];
    assert.equal(a.failed, "The aside couldn't answer");
    let t = await hub.thread('edges'); await assert.rejects(() => asides.change(hub, t, t.asides[0], 'think-harder', {}), { status: 409 });
    await assert.rejects(() => asides.change(hub, t, t.asides[0], 'summary', {}), { status: 409 });
    t.asides[0].pending = [{ kind: 'control', text: '' }]; t.asides[0].failed = null; await hub.save(t);
    await asides.pump(hub, 'edges'); a = (await hub.thread('edges')).asides[0];
    machine.set(a.turn.id, { state: 'ok', conversation_id: 'fork', reply: '[wc:step-up] draft line' });
    await asides.pump(hub, 'edges'); a = (await hub.thread('edges')).asides[0]; assert.equal(a.history.at(-1).reply, 'draft line');
    t = await hub.thread('edges'); await asides.change(hub, t, t.asides[0], 'messages', { text: 'draw' });
    await asides.pump(hub, 'edges'); a = (await hub.thread('edges')).asides[0];
    machine.set(a.turn.id, { state: 'ok', conversation_id: 'fork', reply: 'Picture.\n```wc-graph\n{"nodes":[],"edges":[]}\n```' });
    await asides.pump(hub, 'edges'); a = (await hub.thread('edges')).asides[0];
    assert.equal(a.history.at(-1).reply, 'Picture.'); assert.equal(a.history.at(-1).graph, saved[0].file); assert.deepEqual(saved[0].value, { nodes: [], edges: [] });
  } finally { settings.modelCommand = original; }
});

test('dispatching turns recover a lost POST with the same id', async () => {
  const dir = await makeTemp('wc-asides-lost-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  const aside = { id: 'a', anchor: { quote: 'words' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: 'same-id', state: 'dispatching', message: { kind: 'start', text: 'why' } }, history: [], failed: null };
  await hub.save({ id: 'lost', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] });
  const original = settings.modelCommand; let configured = 'model';
  settings.modelCommand = async (_, args) => ({ stdout: args[0] === 'effort' ? 'high' : configured });
  const posts = []; hub.call = async (_, route, method, body) => {
    if (method === 'GET') { const error = new Error('missing'); error.status = 404; throw error; }
    posts.push(body); if (posts.length === 1) throw new Error('lost response'); return {};
  };
  try { await asides.pump(hub, 'lost'); configured = 'changed'; await asides.pump(hub, 'lost'); assert.equal(posts.length, 2); assert.equal(posts[0].turn_id, posts[1].turn_id); assert.equal(posts[1].model, 'model'); assert.equal(posts[1].effort, 'high'); assert.equal((await hub.thread('lost')).asides[0].turn.state, 'running'); }
  finally { settings.modelCommand = original; }
});

test('routes anchor lead messages, expose summaries, hand off and archive', async () => {
  const { Readable } = require('node:stream');
  const { handle } = require('../app/hub.js');
  const dir = await makeTemp('wc-asides-routes-');
  const registered = [], calls = [], turns = new Map();
  const hub = new Hub({ stateDir: dir, registerGraph: async (p) => registered.push(p) }); await hub.state.init();
  mockLegacyArchive(hub);
  const lead = { name: 'lead', role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude', account_dir: '/x/y', live: true, cli_session_id: 'parent', queue: [], ready: false };
  await hub.save({ id: 'routes', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [lead], asides: [], cards: [], pinned: {}, queues: {}, sent: [], archived: false });
  const transcript = [ { type: 'user', origin: { kind: 'human' }, message: { content: 'Hi' } }, { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Hello words' }] } } ].map(JSON.stringify).join('\n');
  hub.call = async (_, route, method, body) => { calls.push({ route, method, body }); if (route.split('?')[0].endsWith('/transcript')) return { data: transcript }; if (route === '/v1/sessions') return [{ name: 'lead', running: true, cli_session_id: 'listed-cli', codex_thread_id: 'listed-codex' }]; if (route === '/v1/aside-turns' && method === 'POST') { turns.set(body.turn_id, { state: 'running' }); return {}; } if (method === 'GET' && turns.has(route.split('/')[3])) return turns.get(route.split('/')[3]); if (method === 'DELETE' && route === '/v1/aside-turns/turn1') { const error = new Error('missing'); error.status = 404; throw error; } if (route === '/v1/archive') return { kept: [] }; if (method === 'GET') { const error = new Error('missing'); error.status = 404; throw error; } return {}; };
  const original = settings.modelCommand; settings.modelCommand = async () => ({ stdout: 'model' });
  async function request(method, suffix, body) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]); req.method = method;
    let status, output; const res = { writeHead(code) { status = code; }, end(bytes) { output = JSON.parse(bytes); } };
    try { await handle(hub, req, res, new URL(`http://localhost/wheelchair/api/threads/routes${suffix}`), false); return { status, body: output }; } catch (error) { return { status: error.status, error: error.message }; }
  }
  try {
    await hub.event({ thread_id: 'routes', session: 'lead', type: 'turn-ended', codex_thread_id: 'event-codex' });
    assert.equal((await hub.thread('routes')).sessions[0].codex_thread_id, 'event-codex');
    const { waitForHubEffect } = require('./helpers/app.js');
    const listed = await waitForHubEffect(async () => {
      await hub.pollDead();
      const target = (await hub.thread('routes')).sessions[0];
      return target.cli_session_id === 'listed-cli' && target;
    }, 'roster reconciliation');
    assert.equal(listed.cli_session_id, 'listed-cli'); assert.equal(listed.codex_thread_id, 'listed-codex');
    const chat = await request('GET', '/chat'); assert.equal(chat.body.items.at(-1).id, 'lead#0');
    assert.equal((await request('GET', '/chat')).body.items.at(-1).id, 'lead#0');
    const data = { message_id: 'lead#0', start: 0, end: 5, quote: 'Hello', action: 'ask' };
    assert.equal((await request('POST', '/asides', { ...data, message_id: 'worker#0' })).status, 400);
    let before = await hub.thread('routes');
    before.sessions[0].provider = 'gemini'; before.sessions[0].cli_session_id = null; before.sessions[0].agy_conversation_id = 'agy-parent'; await hub.save(before);
    const unavailable = await request('POST', '/asides', data);
    assert.equal(unavailable.status, 400);
    assert.equal(unavailable.error, 'Side conversations on Antigravity require Full access in Settings');
    await settings.update(hub, value => { value.aside_access = 'full'; });
    const agyAside = await request('POST', '/asides', data); assert.equal(agyAside.status, 201); assert.equal(agyAside.body.fork_parent, 'agy-parent'); assert.equal(agyAside.body.seed_context, undefined);
    before = await hub.thread('routes'); before.asides[0].seed_context = 'private context'; await hub.save(before);
    assert.equal((await request('GET', `/asides/${agyAside.body.id}`)).body.seed_context, undefined);
    for (const query of ['', '?view=list']) {
      const req = Readable.from([]); req.method = 'GET'; let listedBody;
      await handle(hub, req, { writeHead() {}, end(bytes) { listedBody = JSON.parse(bytes); } }, new URL(`http://localhost/wheelchair/api/threads${query}`), false);
      assert.equal(listedBody.threads.find(t => t.id === 'routes').asides[0].seed_context, undefined);
    }
    const openStub = hub.openStub; hub.openStub = async () => hub.thread('routes');
    try { assert.equal((await request('POST', '/open', {})).body.asides[0].seed_context, undefined); } finally { hub.openStub = openStub; }
    before = await hub.thread('routes'); before.asides = [];
    before.sessions[0].provider = 'kimi'; await hub.save(before);
    assert.equal((await request('POST', '/asides', data)).error, "Side conversations aren't available on Kimi Code sessions yet");
    before.sessions[0].provider = 'openrouter'; before.sessions[0].cli_session_id = 'pi-parent'; await hub.save(before);
    const piAside = await request('POST', '/asides', data); assert.equal(piAside.status, 201); assert.equal(piAside.body.fork_parent, 'pi-parent');
    before = await hub.thread('routes'); before.asides = []; before.sessions[0].provider = 'claude'; before.sessions[0].cli_session_id = null; await hub.save(before);
    assert.equal((await request('POST', '/asides', data)).error, "the lead isn't ready yet");
    before.sessions[0].cli_session_id = 'parent'; await hub.save(before);
    settings.modelCommand = async () => { const error = new Error('unused'); error.code = 3; throw error; };
    assert.equal((await request('POST', '/asides', data)).error, 'asides need a Standard or Heavy model for claude in Settings');
    settings.modelCommand = async () => ({ stdout: 'model' });
    before = await hub.thread('routes'); before.sessions[0].provider = 'gpt'; await hub.save(before);
    const made = await request('POST', '/asides', data); assert.equal(made.status, 201); assert.equal(made.body.history, undefined);
    await asides.pump(hub, 'routes');
    const id = made.body.id; assert.equal(made.body.fork_parent, 'listed-codex'); let t = await hub.thread('routes'); t.asides[0].history.push({ kind: 'start', text: '', reply: 'r', graph: '/tmp/a.json' }); await hub.save(t);
    t.asides[0].history.push({ kind: 'ask', text: 'Please explain', reply: 'first answer' }); await hub.save(t);
    assert.equal((await request('POST', `/asides/${id}/think-harder`, {})).status, 200);
    await asides.pump(hub, 'routes'); t = await hub.thread('routes');
    const post = calls.find((c) => c.route === '/v1/aside-turns' && c.method === 'POST');
    assert.equal(t.asides[0].slot, 'heavy'); assert.equal(post.body.account_dir, '/x/y'); assert.equal(post.body.from, 'listed-codex');
    assert.match(post.body.prompt, /\[wc:aside ask slot=heavy\]\n\nPlease explain/);
    turns.set(t.asides[0].turn.id, { state: 'ok', reply: 'better answer', conversation_id: 'fork' });
    await asides.pump(hub, 'routes'); t = await hub.thread('routes'); assert.equal(t.asides[0].history.at(-1).reply, 'better answer');
    const full = await request('GET', `/asides/${id}`); assert.equal(full.body.history.length, 3); assert.deepEqual(registered, ['/tmp/a.json']);
    assert.equal((await request('GET', '/chat')).body.asides[0].history, undefined);
    const closed = await request('POST', `/asides/${id}/close`, { outcome: 'changed', line: 'Use this' }); assert.equal(closed.status, 200);
    await asides.pump(hub, 'routes'); t = await hub.thread('routes'); assert.equal(t.asides[0].outcome, 'changed'); assert.equal(t.queues.lead[0].source, 'user'); assert.match(t.queues.lead[0].text, /from aside 1 on: "Hello"/);
    t.asides[0].status = 'open'; t.asides[0].turn = { id: 'turn1', state: 'running', message: { kind: 'ask', text: 'test' } }; await hub.save(t);
    assert.equal((await request('POST', '/archive', {})).status, 200); assert.ok(calls.some((c) => c.route === '/v1/aside-turns/turn1' && c.method === 'DELETE'));
    const archived = await request('GET', `/asides/${id}`); assert.equal(archived.status, 200); assert.equal(archived.body.status, 'closed'); assert.equal(archived.body.history.at(-1).reply, 'better answer');
    for (const [suffix, body] of [['/asides', data], [`/asides/${id}/messages`, { text: 'again' }], [`/asides/${id}/close`, { outcome: 'done' }], [`/asides/${id}/retry`, {}], [`/asides/${id}/think-harder`, {}], [`/asides/${id}/summary`, {}]]) {
      const response = await request('POST', suffix, body); assert.equal(response.status, 409); assert.equal(response.error, 'this thread is archived');
    }
  } finally { settings.modelCommand = original; }
});

test('Think harder repeats the last question and summary observes its readiness gates', async () => {
  const dir = await makeTemp('wc-asides-controls-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  const original = settings.modelCommand;
  settings.modelCommand = async (_, args) => ({ stdout: args[0] === 'effort' ? 'high' : 'heavy-model' });
  const a = { id: 'a', status: 'open', provider: 'gpt', slot: 'standard', cli_id: 'fork', turn: null, failed: null, pending: [], history: [{ kind: 'start', text: 'first', reply: 'one' }, { kind: 'ask', text: 'latest', reply: 'two' }, { kind: 'control', text: '', reply: 'draft' }] };
  const t = { id: 'controls', machine: 'hub', asides: [a], sessions: [], cards: [], pinned: {}, queues: {}, sent: [] };
  try {
    await hub.save(t); await asides.change(hub, t, a, 'think-harder', {});
    assert.equal(a.slot, 'heavy'); assert.deepEqual(a.pending, [{ kind: 'ask', text: 'latest' }]);
    await assert.rejects(() => asides.change(hub, t, a, 'think-harder', {}), { status: 409 });
    a.pending = []; await asides.change(hub, t, a, 'summary', {}); assert.deepEqual(a.pending, [{ kind: 'control', text: '' }]);
    a.turn = { id: 'busy', state: 'running', message: a.pending.shift() };
    await assert.rejects(() => asides.change(hub, t, a, 'summary', {}), { status: 409 });
  } finally { settings.modelCommand = original; }
});


test('a fresh hub selects stranded queued asides but not failed or archived ones', async () => {
  const dir = await makeTemp('wc-asides-restart-');
  const first = new Hub({ stateDir: dir }); await first.state.init();
  const aside = { id: 'a', anchor: { quote: 'words' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', slot: 'standard', status: 'open', pending: [{ kind: 'start', text: 'queued' }], turn: null, history: [], failed: null };
  const thread = { id: 'restart', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] };
  await first.save(thread);
  assert.equal(asides.needsPump({ ...thread, asides: [{ ...aside, failed: 'failed' }] }), false);
  assert.equal(asides.needsPump({ ...thread, archived: true }), false);
  const fresh = new Hub({ stateDir: dir }); await fresh.state.init();
  const original = settings.modelCommand; settings.modelCommand = async () => ({ stdout: 'model' });
  const posts = []; fresh.call = async (_, route, method, body) => { if (method === 'GET') { const error = new Error('missing'); error.status = 404; throw error; } posts.push({ route, body }); return {}; };
  try {
    await Promise.all((await fresh.allThreads()).filter(asides.needsPump).map(t => asides.pump(fresh, t.id)));
    assert.equal(posts.length, 1); assert.equal(posts[0].route, '/v1/aside-turns'); assert.match(posts[0].body.prompt, /queued/);
  } finally { settings.modelCommand = original; }
});

test('aside GET computes heavy usability from the model command without storing it', async () => {
  const { Readable } = require('node:stream'); const { handle } = require('../app/hub.js');
  const dir = await makeTemp('wc-asides-model-');
  await fs.mkdir(path.join(dir, 'codex'));
  const script = path.join(dir, 'codex', 'model.sh');
  const hub = new Hub({ stateDir: path.join(dir, 'state'), root: dir, codeVersion: '' }); await hub.state.init();
  await hub.save({ id: 'model', sessions: [], asides: [{ id: 'a', provider: 'gpt', history: [] }], cards: [], pinned: {}, queues: {}, sent: [] });
  async function get() { const req = Readable.from([]); req.method = 'GET'; let body; const res = { writeHead() {}, end(bytes) { body = JSON.parse(bytes); } }; await handle(hub, req, res, new URL('http://localhost/wheelchair/api/threads/model/asides/a'), false); return body; }
  await fs.writeFile(script, '#!/bin/sh\nexit 3\n', { mode: 0o755 });
  assert.equal((await get()).heavy_usable, false);
  await fs.writeFile(script, '#!/bin/sh\necho model\n', { mode: 0o755 });
  assert.equal((await get()).heavy_usable, true);
  assert.equal((await hub.thread('model')).asides[0].heavy_usable, undefined);
});


test('slow machine calls leave routes free, coalesce pumps, and discard archived results', async () => {
  const { Readable } = require('node:stream');
  const { handle } = require('../app/hub.js');
  const dir = await makeTemp('wc-asides-slow-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  mockLegacyArchive(hub);
  const aside = { id: 'a', status: 'open', provider: 'gpt', slot: 'standard', pending: [], failed: null, history: [], turn: { id: 'turn', state: 'running', message: { kind: 'ask', text: 'question' } } };
  await hub.save({ id: 'slow', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [], archived: false });
  let release, entered;
  let held = new Promise((resolve) => { release = resolve; });
  let started = new Promise((resolve) => { entered = resolve; });
  let gets = 0, concurrent = 0, maxConcurrent = 0;
  hub.call = async (_, route, method) => {
    if (method === 'GET' && route === '/v1/aside-turns/turn') {
      gets++; concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent); entered();
      const result = await held; concurrent--; return result;
    }
    if (route === '/v1/archive') return { kept: [] };
    return {};
  };
  async function request(suffix, body) {
    const req = Readable.from([Buffer.from(JSON.stringify(body))]); req.method = 'POST';
    let status; const res = { writeHead(code) { status = code; }, end() {} };
    await handle(hub, req, res, new URL(`http://localhost/wheelchair/api/threads/slow${suffix}`), false);
    return status;
  }
  const first = asides.pump(hub, 'slow'); await started;
  try {
    await Promise.all(Array.from({ length: 5 }, () => asides.pump(hub, 'slow', { fromTimer: true })));
    assert.equal(gets, 1); assert.equal(maxConcurrent, 1);
    const closed = await Promise.race([request('/asides/a/close', { outcome: 'done' }), new Promise((_, reject) => setTimeout(() => reject(new Error('close waited for GET')), 1000))]);
    assert.equal(closed, 200); assert.equal((await hub.thread('slow')).asides[0].status, 'closed');
    release({ state: 'running' }); await first;
    assert.equal(gets, 2); assert.equal(maxConcurrent, 1);

    held = new Promise((resolve) => { release = resolve; });
    started = new Promise((resolve) => { entered = resolve; });
    const second = asides.pump(hub, 'slow'); await started;
    try {
      assert.equal(await request('/archive', {}), 200);
      release({ state: 'ok', reply: 'late answer', conversation_id: 'fork' }); await second;
      assert.deepEqual((await hub.thread('slow')).asides[0].history, []);
    } finally { release({ state: 'running' }); await second; }
  } finally { release({ state: 'running' }); await first; }
});

test('archive races compensate claimed turns without changing history', async (t) => {
  for (const scenario of ['before recheck', 'before post response', 'finished unheld']) {
    await t.test(scenario, async () => {
      const dir = await makeTemp('wc-asides-archive-');
      const hub = new Hub({ stateDir: dir }); await hub.state.init();
      mockLegacyArchive(hub);
      const turn = { id: 'turn', state: scenario === 'finished unheld' ? 'running' : 'dispatching', message: { kind: 'ask', text: 'question' }, model: 'model' };
      const aside = { id: 'a', status: 'open', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', slot: 'standard', pending: [], failed: null, history: [{ kind: 'note', text: 'existing' }], turn };
      const id = `race-${scenario.replaceAll(' ', '-')}`;
      await hub.save({ id, project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [], archived: false });
      const calls = [];
      let release, entered;
      const held = new Promise((resolve) => { release = resolve; });
      const started = new Promise((resolve) => { entered = resolve; });
      const archive = () => hub.withThread(id, () => require('../app/threads.js').archive(hub, id));
      hub.call = async (_, route, method) => {
        calls.push({ route, method });
        if (route === '/v1/aside-turns/turn' && method === 'GET') {
          entered(); await held;
          if (scenario === 'finished unheld') return { state: 'ok', reply: 'late', conversation_id: 'fork' };
          const error = new Error('missing'); error.status = 404; throw error;
        }
        if (route === '/v1/aside-turns' && method === 'POST' && scenario === 'before post response') await archive();
        if (route === '/v1/archive') return { kept: [] };
        return {};
      };
      const pumping = asides.pump(hub, id); await started;
      try {
        if (scenario !== 'before post response') await archive();
        release(); await pumping;
        const post = calls.filter((c) => c.route === '/v1/aside-turns' && c.method === 'POST');
        assert.equal(post.length, scenario === 'before post response' ? 1 : 0);
        const deletes = calls.filter((c) => c.route === '/v1/aside-turns/turn' && c.method === 'DELETE');
        assert.equal(deletes.length, scenario === 'before post response' ? 2 : 1);
        const acks = calls.filter((c) => c.route === '/v1/aside-turns/turn/ack' && c.method === 'POST');
        assert.equal(acks.length, 0);
        assert.deepEqual((await hub.thread(id)).asides[0].history, [{ kind: 'note', text: 'existing' }]);
      } finally { release(); await pumping; }
    });
  }
});

test('a cancelled turn is never acknowledged, so a late start runs nothing', async () => {
  const dir = await makeTemp('wc-asides-cancelled-race-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  mockLegacyArchive(hub);
  const turn = { id: require('node:crypto').randomUUID(), state: 'dispatching', message: { kind: 'ask', text: 'question' }, model: 'model' };
  const history = [{ kind: 'note', text: 'existing' }];
  const aside = { id: 'a', status: 'open', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', slot: 'standard', pending: [], failed: null, history, turn };
  await hub.save({ id: 'cancelled-race', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [], archived: false });
  const known = new Map(), calls = []; let starts = 0, release, entered, postBody;
  const held = new Promise(resolve => { release = resolve; });
  const posting = new Promise(resolve => { entered = resolve; });
  const machine = async (_, route, method, body) => {
    calls.push({ route, method });
    if (route === `/v1/aside-turns/${turn.id}` && method === 'GET') {
      if (known.has(turn.id)) return known.get(turn.id);
      const error = new Error('missing'); error.status = 404; throw error;
    }
    if (route === `/v1/aside-turns/${turn.id}` && method === 'DELETE') {
      known.set(turn.id, { state: 'failed', error: 'stopped' }); return {};
    }
    if (route === `/v1/aside-turns/${turn.id}/ack` && method === 'POST') { known.delete(turn.id); return {}; }
    if (route === '/v1/aside-turns' && method === 'POST') {
      if (!known.has(body.turn_id)) { starts++; known.set(body.turn_id, { state: 'running' }); }
      return {};
    }
    if (route === '/v1/archive') return { kept: [] };
    throw new Error(`unexpected ${method} ${route}`);
  };
  hub.call = async (machineId, route, method, body) => {
    const result = await machine(machineId, route, method, body);
    if (route === '/v1/aside-turns' && method === 'POST') { postBody = body; entered(); await held; }
    return result;
  };
  const pumping = asides.pump(hub, 'cancelled-race'); await posting;
  try {
    assert.equal(starts, 1); assert.deepEqual(known.get(turn.id), { state: 'running' });
    await hub.withThread('cancelled-race', () => require('../app/threads.js').archive(hub, 'cancelled-race'));
    release(); await pumping;
    assert.equal(calls.filter(c => c.route === `/v1/aside-turns/${turn.id}/ack` && c.method === 'POST').length, 0);
    assert.deepEqual(known.get(turn.id), { state: 'failed', error: 'stopped' });
    await machine('hub', '/v1/aside-turns', 'POST', postBody);
    assert.equal(starts, 1); assert.deepEqual(known.get(turn.id), { state: 'failed', error: 'stopped' });
    const archived = await hub.thread('cancelled-race');
    assert.equal(archived.archived, true); assert.deepEqual(archived.asides[0].history, history);
  } finally { release(); await pumping; }
});

test('a stopped result after archive is never acknowledged, so a late start runs nothing', async () => {
  const dir = await makeTemp('wc-asides-stopped-race-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  mockLegacyArchive(hub);
  const turn = { id: require('node:crypto').randomUUID(), state: 'dispatching', message: { kind: 'ask', text: 'question' }, model: 'model' };
  const history = [{ kind: 'note', text: 'existing' }];
  const aside = { id: 'a', status: 'open', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', slot: 'standard', pending: [], failed: null, history, turn };
  const id = 'stopped-race';
  await hub.save({ id, project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [], archived: false });
  const known = new Map(), calls = []; let starts = 0, release, entered, postBody, holdGet = false;
  const held = new Promise(resolve => { release = resolve; });
  const polling = new Promise(resolve => { entered = resolve; });
  const machine = async (_, route, method, body) => {
    calls.push({ route, method });
    if (route === `/v1/aside-turns/${turn.id}` && method === 'GET') {
      if (holdGet) { entered(); await held; }
      if (known.has(turn.id)) return known.get(turn.id);
      const error = new Error('missing'); error.status = 404; throw error;
    }
    if (route === `/v1/aside-turns/${turn.id}` && method === 'DELETE') { known.set(turn.id, { state: 'failed', error: 'stopped' }); return {}; }
    if (route === `/v1/aside-turns/${turn.id}/ack` && method === 'POST') { known.delete(turn.id); return {}; }
    if (route === '/v1/aside-turns' && method === 'POST') {
      postBody = body;
      if (!known.has(body.turn_id)) { starts++; known.set(body.turn_id, { state: 'running' }); }
      return {};
    }
    if (route === '/v1/archive') return { kept: [] };
    throw new Error(`unexpected ${method} ${route}`);
  };
  hub.call = machine;
  await asides.pump(hub, id);
  assert.equal(starts, 1); assert.deepEqual(known.get(turn.id), { state: 'running' });
  holdGet = true;
  const pumping = asides.pump(hub, id); await polling;
  try {
    await hub.withThread(id, () => require('../app/threads.js').archive(hub, id));
    assert.deepEqual(known.get(turn.id), { state: 'failed', error: 'stopped' });
    release(); await pumping;
    assert.equal(calls.filter(c => c.route === `/v1/aside-turns/${turn.id}/ack` && c.method === 'POST').length, 0);
    assert.deepEqual(known.get(turn.id), { state: 'failed', error: 'stopped' });
    await machine('hub', '/v1/aside-turns', 'POST', postBody);
    assert.equal(starts, 1); assert.deepEqual(known.get(turn.id), { state: 'failed', error: 'stopped' });
    const archived = await hub.thread(id);
    assert.equal(archived.archived, true); assert.deepEqual(archived.asides[0].history, history);
  } finally { release(); await pumping; }
});

test('archive tombstones a delayed POST whose response is lost', async () => {
  const dir = await makeTemp('wc-asides-tombstone-race-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  mockLegacyArchive(hub);
  const turn = { id: require('node:crypto').randomUUID(), state: 'dispatching', message: { kind: 'ask', text: 'question' }, model: 'model' };
  const history = [{ kind: 'note', text: 'existing' }];
  const aside = { id: 'a', status: 'open', provider: 'gpt', account: 'default-gpt', fork_parent: 'parent', slot: 'standard', pending: [], failed: null, history, turn };
  await hub.save({ id: 'tombstone-race', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [], archived: false });
  const known = new Map(), events = []; let starts = 0, release, entered;
  const held = new Promise(resolve => { release = resolve; });
  const posting = new Promise(resolve => { entered = resolve; });
  hub.call = async (_, route, method, body) => {
    if (route === `/v1/aside-turns/${turn.id}` && method === 'GET') {
      if (known.has(turn.id)) return known.get(turn.id);
      const error = new Error('missing'); error.status = 404; throw error;
    }
    if (route === `/v1/aside-turns/${turn.id}` && method === 'DELETE') {
      events.push('delete');
      if (!known.has(turn.id)) known.set(turn.id, { state: 'failed', error: 'stopped' });
      return {};
    }
    if (route === '/v1/aside-turns' && method === 'POST') {
      entered(); await held; events.push('post');
      if (!known.has(body.turn_id)) { starts++; known.set(body.turn_id, { state: 'running' }); }
      throw new Error('response timed out');
    }
    if (route === '/v1/archive') return { kept: [] };
    throw new Error(`unexpected ${method} ${route}`);
  };
  const pumping = asides.pump(hub, 'tombstone-race'); await posting;
  try {
    await hub.withThread('tombstone-race', () => require('../app/threads.js').archive(hub, 'tombstone-race'));
    assert.deepEqual(events, ['delete']);
    release(); await pumping;
    assert.deepEqual(events, ['delete', 'post']);
    assert.equal(starts, 0); assert.deepEqual(known.get(turn.id), { state: 'failed', error: 'stopped' });
    const archived = await hub.thread('tombstone-race');
    assert.equal(archived.archived, true); assert.deepEqual(archived.asides[0].history, history);
  } finally { release(); await pumping; }
});

test('a partly failed archive saves first and the hub retries the cancel', async () => {
  const dir = await makeTemp('wc-asides-retry-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  mockLegacyArchive(hub);
  const id = 'partial-archive', ids = ['first-turn', 'second-turn'];
  const aside = (turnId) => ({ id: turnId, status: 'open', pending: [], history: [], turn: { id: turnId, state: 'running' } });
  await hub.save({ id, machine: 'hub', sessions: [], asides: ids.map(aside), cards: [], queues: {}, archived: false });
  const known = new Map(ids.map(turnId => [turnId, { state: 'running' }])), calls = []; let starts = 0, timeout = true;
  const machine = async (_, route, method, body) => {
    calls.push({ route, method });
    if (method === 'DELETE') {
      const saved = await hub.thread(id);
      assert.deepEqual(saved.asides.map(a => a.turn), [null, null]);
      const turnId = decodeURIComponent(route.split('/')[3]);
      if (turnId === ids[1] && timeout) { timeout = false; throw new Error('timeout'); }
      known.set(turnId, { state: 'failed', error: 'stopped' }); return {};
    }
    if (route.endsWith('/ack')) { known.delete(route.split('/')[3]); return {}; }
    if (route === '/v1/aside-turns' && method === 'POST') { if (!known.has(body.turn_id)) { starts++; known.set(body.turn_id, { state: 'running' }); } return {}; }
    if (route === '/v1/archive') return { kept: [] };
    throw new Error(`unexpected ${method} ${route}`);
  };
  hub.call = machine;
  await hub.withThread(id, () => require('../app/threads.js').archive(hub, id));
  let saved = await hub.thread(id);
  assert.equal(saved.archived, true); assert.deepEqual(saved.asides.map(a => a.turn), [null, null]); assert.deepEqual(saved.pending_cancels, [ids[1]]);
  await asides.pump(hub, id);
  await asides.sweepCancels(hub, id);
  saved = await hub.thread(id); assert.deepEqual(saved.pending_cancels, []);
  assert.equal(calls.filter(c => c.route.endsWith('/ack')).length, 0);
  assert.equal(calls.filter(c => c.method === 'DELETE' && c.route.endsWith(ids[1])).length, 2);
  await machine('hub', '/v1/aside-turns', 'POST', { turn_id: ids[1] });
  assert.equal(starts, 0); assert.deepEqual(known.get(ids[1]), { state: 'failed', error: 'stopped' });
});

test('a fresh hub retries pending cancels on init', async () => {
  const dir = await makeTemp('wc-asides-init-cancel-');
  const first = new Hub({ stateDir: dir }); await first.state.init();
  await first.save({ id: 'pending-init', machine: 'hub', pending_cancels: ['turn'], archived: true, sessions: [], asides: [], cards: [], queues: {} });
  const fresh = new Hub({ stateDir: dir }); const calls = [];
  fresh.call = async (machine, route, method) => { calls.push({ machine, route, method }); return {}; };
  await fresh.init();
  assert.deepEqual(calls, [{ machine: 'hub', route: '/v1/aside-turns/turn', method: 'DELETE' }]);
  assert.deepEqual((await fresh.thread('pending-init')).pending_cancels, []);
});

test('brief carries one graphs entry per history entry that has a graph, and drops history', () => {
  const out = asides.brief({ id: 'a', history: [{ kind: 'ask', text: 'q' }, { kind: 'ask', reply: 'r', graph: '/x/one.json' }, { kind: 'control' }, { graph: '/x/two.json' }] });
  assert.deepEqual(out.graphs, [{ entry: 1, path: '/x/one.json' }, { entry: 3, path: '/x/two.json' }]);
  assert.equal(out.history, undefined);
  assert.deepEqual(asides.brief({ id: 'b', history: [] }).graphs, []);
});

test('archived artifact routes isolate directories and preserve legacy aliases', async () => {
  const { execFileSync } = require('node:child_process');
  const routes = require('../app/routes.js');
  const repo = await makeTemp('wc-archive-artifacts-');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  git('init', '-q');
  for (const dir of ['artifacts', 'graphs']) {
    const folder = path.join(repo, 'docs/plans/sample', dir);
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'foo.json'), JSON.stringify({ dir }));
    await fs.writeFile(path.join(folder, 'foo.html'), `<p>${dir}</p>`);
  }
  await fs.writeFile(path.join(repo, 'docs/plans/sample/artifacts/only.json'), '{}');
  await fs.writeFile(path.join(repo, 'docs/plans/sample/artifacts/only.html'), '<p>only</p>');
  git('add', 'docs');
  const tree = git('write-tree').trim();
  const commit = execFileSync('git', ['-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit-tree', tree, '-m', 'fixture'], { encoding: 'utf8' }).trim();
  const thread = { id: '123', archived: true, branch: commit, slug: 'sample', project: repo };
  const hub = { thread: async () => thread, threadSnapshot: async () => thread };
  async function read(route, query) {
    const response = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
    await routes.handle(hub, { method: 'GET' }, response, new URL(`http://local/wheelchair/api/threads/123/${route}?${query}`), false);
    return response;
  }
  for (const [route, ext] of [['artifact', 'json'], ['graph', 'json'], ['artifact-html', 'html'], ['diagram-html', 'html']]) {
    for (const dir of ['artifacts', 'graphs']) {
      const response = await read(route, `file=foo.${ext}&dir=${dir}`);
      assert.equal(response.status, 200);
      assert.equal(response.headers['X-Wheelchair-Artifact-Dir'], undefined);
      if (ext === 'json') assert.deepEqual(JSON.parse(response.body), { dir });
      else assert.equal(response.body, `<p>${dir}</p>`);
    }
    const legacy = await read(route, `file=foo.${ext}`);
    if (ext === 'json') assert.deepEqual(JSON.parse(legacy.body), { dir: 'graphs' });
    else assert.equal(legacy.body, '<p>graphs</p>');
    for (const query of [`file=only.${ext}`, `file=foo.${ext}&dir=other`, `file=foo.${ext}&dir=..%2Ffoo`, `file=foo.${ext}&dir=`]) {
      await assert.rejects(read(route, query), { status: 404 });
    }
  }
});

test('seed context retains parsed main-thread messages through the anchor within the cap', () => {
  const { transcriptItems } = require('../app/hub.js');
  const rows = [{ type: 'USER_INPUT', content: 'first question' }, { type: 'PLANNER_RESPONSE', content: 'first answer' }, { type: 'USER_INPUT', content: 'second question' }, { type: 'PLANNER_RESPONSE', content: 'anchored answer' }, { type: 'USER_INPUT', content: 'later' }];
  const items = transcriptItems('agy', rows.map(JSON.stringify).join('\n'), {}, 'lead');
  const anchor = items.filter(x => x.type === 'assistant').at(-1).id;
  assert.equal(asides.buildSeedContext(items, anchor), 'User:\nfirst question\n\nAssistant:\nfirst answer\n\nUser:\nsecond question\n\nAssistant:\nanchored answer');
  const big = [{ type: 'human', text: 'x'.repeat(16000) }, { type: 'assistant', id: 'a', text: 'anchor' }];
  const trimmed = asides.buildSeedContext(big, 'a');
  assert.match(trimmed, /^\[\.\.\.earlier conversation omitted\.\.\.\]\n\nAssistant:\nanchor$/); assert.ok(trimmed.length <= 16000);
  big[1].text = 'z'.repeat(15980); const oversized = asides.buildSeedContext(big, 'a');
  assert.ok(oversized.startsWith('[...earlier conversation omitted...]\n\n')); assert.equal(oversized.length, 16000); assert.ok(oversized.endsWith('z'.repeat(100)));
});

test('full access gates new turns but preserves accepted turns and refreshes dispatch access', async () => {
  const dir = await makeTemp('wc-asides-agy-'); const hub = new Hub({ stateDir: dir, codeVersion: 'test' }); await hub.state.init();
  const message = { kind: 'start', text: 'question' };
  const aside = { id: 'a', anchor: { quote: 'anchor' }, action: 'ask', provider: 'gemini', account: 'default-gemini', quota_pool: 'gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [message], turn: null, history: [], failed: null, seed_context: 'User:\nhello' };
  await hub.save({ id: 'agy', project: '/tmp/repo', worktree: '/tmp/repo', machine: 'hub', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] });
  let posts = [], result = null, flip = false;
  hub.call = async (_, route, method, body) => {
    if (route === '/v1/status') return { version: 'test', split_quotas: 1, sign_in_generation: 'generation', agy: { installed: true, logged_in: true } };
    if (route === '/v1/model-catalog') return { state: 'known', models: [{ value: 'gemini-3.8-flash', label: 'Gemini Flash', efforts: ['medium'], pool: 'gemini' }] };
    if (route.endsWith('/retire-if-unadmitted')) return { state: 'retired' };
    if (method === 'GET') { if (flip) await settings.update(hub, s => { s.aside_access = 'full'; }); if (result) return result; const e = new Error('missing'); e.status = 404; throw e; }
    if (route === '/v1/aside-turns' && method === 'POST') { posts.push(body); return {}; } return {};
  };
  try {
    await asides.pump(hub, 'agy'); let a = (await hub.thread('agy')).asides[0]; assert.deepEqual(a.pending, [message]); assert.match(a.failed, /require Full access/); assert.equal(posts.length, 0);
    let t = await hub.thread('agy'); a = t.asides[0]; a.failed = null; a.pending = []; a.turn = { id: 'turn', state: 'dispatching', message, model: 'gemini-3.8-flash', quota_pool: 'gemini', sign_in_generation: 'generation' }; await hub.save(t);
    await asides.pump(hub, 'agy'); a = (await hub.thread('agy')).asides[0]; assert.deepEqual(a.pending, [message]); assert.equal(a.turn, null); assert.equal(posts.length, 0);
    t = await hub.thread('agy'); a = t.asides[0]; a.failed = null; a.pending = []; a.turn = { id: 'turn2', state: 'dispatching', message, model: 'gemini-3.8-flash', quota_pool: 'gemini', sign_in_generation: 'generation' }; await hub.save(t);
    flip = true; await asides.pump(hub, 'agy'); flip = false; assert.equal(posts[0].access, 'full'); assert.equal(posts[0].mode, 'fork'); assert.match(posts[0].prompt, /^\[Main thread context/);
    await settings.update(hub, s => { s.aside_access = 'read-only'; }); result = { state: 'ok', reply: 'answer', conversation_id: 'fork' };
    await asides.pump(hub, 'agy'); a = (await hub.thread('agy')).asides[0]; assert.equal(a.history[0].reply, 'answer'); assert.equal(posts.length, 1);
    t = await hub.thread('agy'); t.asides[0].pending.push({ kind: 'ask', text: 'again' }); await hub.save(t); await settings.update(hub, s => { s.aside_access = 'full'; }); result = null;
    await asides.pump(hub, 'agy'); assert.equal(posts[1].mode, 'resume'); assert.doesNotMatch(posts[1].prompt, /Main thread context/);
    t = await hub.thread('agy'); t.asides[0].turn.state = 'dispatching'; await hub.save(t); await settings.update(hub, s => { s.aside_access = 'read-only'; }); result = { state: 'running' }; await asides.pump(hub, 'agy');
    result = { state: 'ok', reply: 'second', conversation_id: 'fork' }; await asides.pump(hub, 'agy'); a = (await hub.thread('agy')).asides[0]; assert.equal(a.history[1].reply, 'second'); assert.equal(posts.length, 2);
  } finally { usage.clearCache(hub); }
});


test('creation saves context from parsed Antigravity transcript through its anchor', async () => {
  const chat = require('../app/chat.js'), originalChat = chat.chat, originalModel = settings.modelCommand, originalLoad = settings.load;
  const rows = [{ type: 'USER_INPUT', content: 'Collin asks' }, { type: 'PLANNER_RESPONSE', content: 'lead replies' }, { type: 'USER_INPUT', content: 'Collin follows up' }, { type: 'PLANNER_RESPONSE', content: 'lead answers' }, { type: 'USER_INPUT', content: 'later' }];
  const items = require('../app/hub.js').transcriptItems('agy', rows.map(JSON.stringify).join('\n'), {}, 'lead');
  chat.chat = async () => ({ items }); settings.modelCommand = async () => ({ stdout: 'model' }); settings.load = async () => ({ aside_access: 'full' });
  try {
    const thread = { id: 'seed', sessions: [{ role: 'lead', live: true, provider: 'gemini', agy_conversation_id: 'parent' }], asides: [] };
    const aside = await asides.create({ save: async () => {} }, thread, { message_id: items.filter(i => i.type === 'assistant').at(-1).id, start: 0, end: 1, quote: 'x', action: 'ask' });
    assert.equal(aside.seed_context, 'User:\nCollin asks\n\nAssistant:\nlead replies\n\nUser:\nCollin follows up\n\nAssistant:\nlead answers');
    assert.equal(asides.brief(aside).seed_context, undefined);
  } finally { chat.chat = originalChat; settings.modelCommand = originalModel; settings.load = originalLoad; }
});

test('aside timer pump and cancel sweep prune missing threads cleanly', async () => {
  const dir = await makeTemp('wc-asides-missing-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  const { ThreadWork } = require('../app/thread-work.js');
  hub.threadWork = new ThreadWork();
  hub.threadWork.apply({
    id: 'ghost',
    archived: false,
    asides: [{ status: 'open', pending: [{ kind: 'ask', text: 'hi' }], failed: null, turn: null }],
    pending_cancels: ['turn-ghost'],
  });
  assert.equal(hub.threadWork.has('aside_pump', 'ghost'), true);
  assert.equal(hub.threadWork.has('aside_cancel', 'ghost'), true);

  await asides.pump(hub, 'ghost', { fromTimer: true });
  assert.equal(hub.threadWork.has('aside_pump', 'ghost'), false);
  assert.equal(hub.threadWork.has('aside_cancel', 'ghost'), false);

  hub.threadWork.apply({
    id: 'ghost-cancel',
    archived: true,
    pending_cancels: ['turn-ghost-2'],
  });
  await asides.sweepCancels(hub, 'ghost-cancel');
  assert.equal(hub.threadWork.has('aside_cancel', 'ghost-cancel'), false);
});

test('idle aside timer performs zero directory listings, stats, or reads across many stored threads', async () => {
  const dir = await makeTemp('wc-asides-idle-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  for (let i = 0; i < 20; i += 1) {
    await fs.writeFile(
      hub.threadPath(`idle-${i}`),
      JSON.stringify({ id: `idle-${i}`, archived: i % 2 === 0, machine: 'hub', sessions: [], asides: [], cards: [], pinned: {}, queues: {}, sent: [] }),
    );
  }
  await hub.init();
  let readdirs = 0, stats = 0, reads = 0;
  const origReaddir = fs.readdir, origStat = fs.stat, origRead = fs.readFile;
  fs.readdir = async (...args) => { if (String(args[0]).startsWith(hub.threadsDir)) readdirs += 1; return origReaddir(...args); };
  fs.stat = async (...args) => { if (String(args[0]).startsWith(hub.threadsDir)) stats += 1; return origStat(...args); };
  fs.readFile = async (...args) => { if (String(args[0]).startsWith(hub.threadsDir)) reads += 1; return origRead(...args); };
  try {
    // Run aside timer work directly and via timer interval.
    const origSetInterval = global.setInterval;
    await Promise.all([
      ...hub.threadWork.ids('aside_pump').map((id) => asides.pump(hub, id, { fromTimer: true })),
      ...hub.threadWork.ids('aside_cancel').map((id) => asides.sweepCancels(hub, id)),
    ]);
    assert.equal(readdirs, 0);
    assert.equal(stats, 0);
    assert.equal(reads, 0);
    void origSetInterval;
  } finally {
    fs.readdir = origReaddir;
    fs.stat = origStat;
    fs.readFile = origRead;
    await hub.close();
  }
});

test('aside timer retries failures, restarts with pending asides and archived/handed-off cancels, and preserves startup writes', async () => {
  const dir = await makeTemp('wc-asides-restart-');
  const seedHub = new Hub({ stateDir: dir });
  await seedHub.state.init();
  await seedHub.save({
    id: 'archived-cancel',
    archived: true,
    handed_off: { at: '2026-01-01T00:00:00Z' },
    machine: 'hub',
    sessions: [],
    asides: [],
    pending_cancels: ['cancel-1'],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  await seedHub.save({
    id: 'pending-aside',
    archived: false,
    machine: 'hub',
    worktree: '/tmp/repo',
    sessions: [],
    asides: [{ id: 'a1', anchor: { quote: 'q' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'p', cli_id: null, slot: 'standard', status: 'open', pending: [{ kind: 'start', text: 'why' }], turn: null, history: [], failed: null }],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  await seedHub.save({
    id: 'startup-race',
    archived: false,
    machine: 'hub',
    sessions: [],
    asides: [],
    pending_cancels: [],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });

  const hub = new Hub({ stateDir: dir });
  const deletes = [];
  let failTurn = true;
  const origModel = settings.modelCommand;
  settings.modelCommand = async () => ({ stdout: 'model' });
  hub.call = async (_machine, route, method) => {
    if (method === 'DELETE') {
      deletes.push(route);
      return {};
    }
    if (failTurn) {
      const err = new Error('unreachable');
      err.status = 503;
      throw err;
    }
    if (method === 'GET') {
      const err = new Error('missing');
      err.status = 404;
      throw err;
    }
    return {};
  };

  // Inject a concurrent write during startup seeding to verify it is not regressed.
  const origSweep = hub.state.sweepSessionBriefs.bind(hub.state);
  hub.state.sweepSessionBriefs = async (opts) => {
    const res = await origSweep(opts);
    const t = await hub.thread('startup-race');
    t.pending_cancels = ['cancel-during-startup'];
    await hub.save(t);
    return res;
  };

  try {
    await hub.init();
    assert.ok(deletes.includes('/v1/aside-turns/cancel-1'));
    assert.ok(deletes.includes('/v1/aside-turns/cancel-during-startup'));
    assert.equal(hub.threadWork.has('aside_pump', 'pending-aside'), true);

    // Failed pump leaves candidate indexed for retry.
    await asides.pump(hub, 'pending-aside', { fromTimer: true });
    assert.equal(hub.threadWork.has('aside_pump', 'pending-aside'), true);

    // Once machine recovers, pump succeeds.
    failTurn = false;
    await asides.pump(hub, 'pending-aside', { fromTimer: true });
    const after = await hub.thread('pending-aside');
    assert.equal(after.asides[0].turn.state, 'running');
    assert.equal(hub.threadWork.has('aside_pump', 'pending-aside'), true);
  } finally {
    settings.modelCommand = origModel;
    await hub.close();
  }
});

test('pending aside fixture failing migration rename once seeds from last committed record and recovers', async () => {
  const dir = await makeTemp('wc-asides-mig-fail-');
  const seed = new Hub({ stateDir: dir });
  await seed.state.init();

  const asidePayload = {
    id: 'a1',
    anchor: { quote: 'q' },
    action: 'ask',
    provider: 'gpt',
    account: 'default-gpt',
    fork_parent: 'p',
    cli_id: null,
    slot: 'standard',
    status: 'open',
    pending: [{ kind: 'start', text: 'recover after migration fail' }],
    turn: null,
    history: [],
    failed: null,
  };
  await fs.writeFile(seed.threadPath('mig-aside'), JSON.stringify({
    id: 'mig-aside',
    archived: false,
    machine: 'hub',
    worktree: '/tmp/repo',
    sessions: [{ name: 'wc-old', role: 'worker', live: false, status: 'ended', brief: 'Large inline brief to compact' }],
    asides: [asidePayload],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  }));
  await fs.writeFile(seed.threadPath('mig-aside-pump-first'), JSON.stringify({
    id: 'mig-aside-pump-first',
    archived: false,
    machine: 'hub',
    worktree: '/tmp/repo',
    sessions: [{ name: 'wc-old-2', role: 'worker', live: false, status: 'ended', brief: 'Second inline brief to compact' }],
    asides: [{ ...asidePayload, id: 'a2', pending: [{ kind: 'start', text: 'pump immediately after fail' }] }],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  }));

  const hub = new Hub({ stateDir: dir });
  const origModel = settings.modelCommand;
  settings.modelCommand = async () => ({ stdout: 'model' });
  const posts = [];
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/aside-turns' && method === 'POST') {
      posts.push(body);
      return {};
    }
    if (method === 'GET') {
      const err = new Error('missing');
      err.status = 404;
      throw err;
    }
    return {};
  };

  // Inject one-time migration rename failure per thread during hub.init() startup sweep.
  const origRename = fs.rename;
  const failedTargets = new Set();
  fs.rename = async (from, to) => {
    const dest = String(to);
    if ((dest === hub.threadPath('mig-aside') || dest === hub.threadPath('mig-aside-pump-first')) && !failedTargets.has(dest)) {
      failedTargets.add(dest);
      throw new Error('injected migration rename failure');
    }
    return origRename(from, to);
  };

  try {
    await hub.init();
    assert.equal(failedTargets.size, 2);
    // Both seeded from last committed records despite failed migration renames.
    assert.equal(hub.threadWork.has('aside_pump', 'mig-aside'), true);
    assert.equal(hub.threadWork.has('aside_pump', 'mig-aside-pump-first'), true);
    assert.equal((await hub.thread('mig-aside')).sessions[0].brief, 'Large inline brief to compact');
    assert.equal((await hub.thread('mig-aside-pump-first')).sessions[0].brief, 'Second inline brief to compact');

    // Immediate aside pump on mig-aside-pump-first succeeds without waiting for another sweep.
    await asides.pump(hub, 'mig-aside-pump-first', { fromTimer: true });
    assert.equal(posts.length, 1);
    assert.match(posts[0].prompt, /pump immediately after fail/);
    assert.equal((await hub.thread('mig-aside-pump-first')).asides[0].turn.state, 'running');

    // Subsequent sweep compacts mig-aside while preserving its pending aside, then aside pumps cleanly.
    const retrySummary = await hub.state.sweepSessionBriefs();
    assert.equal(retrySummary.compacted, 1);
    assert.equal(retrySummary.failed, 0);
    const afterSweep = await hub.thread('mig-aside');
    assert.equal(Object.hasOwn(afterSweep.sessions[0], 'brief'), false);
    assert.ok(afterSweep.sessions[0].brief_ref);
    assert.equal(hub.threadWork.has('aside_pump', 'mig-aside'), true);

    await asides.pump(hub, 'mig-aside', { fromTimer: true });
    assert.equal(posts.length, 2);
    assert.match(posts[1].prompt, /recover after migration fail/);
    assert.equal((await hub.thread('mig-aside')).asides[0].turn.state, 'running');
  } finally {
    fs.rename = origRename;
    settings.modelCommand = origModel;
    await hub.close();
  }
});

test('aside timer prevents overlap when one candidate fails alongside a slow sibling', async () => {
  const dir = await makeTemp('wc-asides-nonoverlap-');
  const callbacks = [];
  const origSetInterval = global.setInterval;
  global.setInterval = (fn, ms) => {
    const handle = origSetInterval(fn, ms);
    if (ms === 2000) callbacks.push(fn);
    return handle;
  };
  const hub = new Hub({ stateDir: dir });
  const origModel = settings.modelCommand;
  settings.modelCommand = async () => ({ stdout: 'model' });
  let slowEntered, releaseSlow;
  const slowStarted = new Promise((r) => { slowEntered = r; });
  const slowGate = new Promise((r) => { releaseSlow = r; });
  let slowGets = 0;

  try {
    await hub.state.init();
    await hub.save({
      id: 'fail-sibling',
      archived: false,
      machine: 'hub',
      worktree: '/tmp/repo',
      sessions: [],
      asides: [{ id: 'a-fail', anchor: { quote: 'q' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'p', slot: 'standard', status: 'open', pending: [{ kind: 'start', text: 'fail' }], turn: null, history: [], failed: null }],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
    await hub.save({
      id: 'slow-sibling',
      archived: false,
      machine: 'hub',
      worktree: '/tmp/repo',
      sessions: [],
      asides: [{ id: 'a-slow', anchor: { quote: 'q' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'p', slot: 'standard', status: 'open', pending: [], turn: { id: 'slow-turn', state: 'running', message: { kind: 'ask', text: 'slow' } }, history: [], failed: null }],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });

    hub.call = async (_machine, route, method) => {
      if (method === 'GET' && route === '/v1/aside-turns/slow-turn') {
        slowGets += 1;
        slowEntered();
        await slowGate;
        return { state: 'running' };
      }
      return {};
    };

    await hub.init();
    const origThread = hub.thread.bind(hub);
    hub.thread = async (id) => {
      if (id === 'fail-sibling') throw new Error('boom on fail-sibling');
      return origThread(id);
    };
    assert.equal(callbacks.length, 1);
    const tick = callbacks[0];
    tick();
    await slowStarted;
    // Give fail-sibling rejection a microtask turn to settle; slow-sibling is still running.
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(hub.asidePromise, 'asidePromise must stay active while slow sibling is in flight');
    tick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(slowGets, 1, 'second tick must not overlap slow sibling');

    let closeFinished = false;
    const closing = hub.close().then(() => { closeFinished = true; });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(closeFinished, false, 'hub.close() must wait for slow sibling');
    releaseSlow();
    await closing;
    assert.equal(closeFinished, true);
  } finally {
    releaseSlow?.();
    global.setInterval = origSetInterval;
    settings.modelCommand = origModel;
    await hub.close();
  }
});

test('non-thread 404 does not prune aside candidate and 404 probe does not drop concurrent writes', async () => {
  const dir = await makeTemp('wc-asides-404-scope-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  await hub.save({
    id: 'alive-thread',
    archived: false,
    machine: 'hub',
    worktree: '/tmp/repo',
    sessions: [],
    asides: [{ id: 'a1', anchor: { quote: 'q' }, action: 'ask', provider: 'gpt', account: 'default-gpt', fork_parent: 'p', slot: 'standard', status: 'open', pending: [{ kind: 'start', text: 'hello' }], turn: null, history: [], failed: null }],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  const origModel = settings.modelCommand;
  settings.modelCommand = async () => {
    const err = new Error('unrelated 404');
    err.status = 404;
    throw err;
  };
  try {
    await assert.rejects(() => asides.pump(hub, 'alive-thread', { fromTimer: true }), { status: 404 });
    assert.equal(hub.threadWork.has('aside_pump', 'alive-thread'), true);
  } finally {
    settings.modelCommand = origModel;
  }

  // Concurrent write during missing-thread probe is not pruned.
  const origThread = hub.thread.bind(hub);
  let probeStarted, releaseProbe;
  const probeStartedPromise = new Promise((r) => { probeStarted = r; });
  const probeGate = new Promise((r) => { releaseProbe = r; });
  hub.threadWork.apply({
    id: 'raced-new',
    archived: false,
    asides: [{ id: 'a1', status: 'open', pending: [{ kind: 'start', text: 'x' }], failed: null, turn: null }],
  });
  hub.thread = async (id) => {
    if (id === 'raced-new') {
      probeStarted();
      await probeGate;
      const err = new Error('thread not found');
      err.status = 404;
      throw err;
    }
    return origThread(id);
  };
  const pumping = asides.pump(hub, 'raced-new', { fromTimer: true });
  await probeStartedPromise;
  await hub.save({
    id: 'raced-new',
    archived: false,
    machine: 'hub',
    worktree: '/tmp/repo',
    sessions: [],
    asides: [{ id: 'a1', status: 'open', pending: [{ kind: 'start', text: 'x' }], failed: null, turn: null }],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  releaseProbe();
  await pumping;
  assert.equal(hub.threadWork.has('aside_pump', 'raced-new'), true);
  await hub.close();
});

test('create inherits lead.machine before thread.machine and lead pool', async () => {
  const chat = require('../app/chat.js'), originalChat = chat.chat, originalModel = settings.modelCommand, originalLoad = settings.load;
  chat.chat = async () => ({ items: [{ type: 'assistant', id: 'lead#0', text: 'reply' }] });
  settings.modelCommand = async (_, args) => ({ stdout: args[0] === 'effort' ? 'high' : `${args[0]}-${args[1]}` });
  settings.load = async () => ({ aside_access: 'full' });
  try {
    const thread = { id: 'inherit-machine', machine: 'thread-box', sessions: [{ role: 'lead', live: true, provider: 'gemini', machine: 'lead-box', quota_pool: 'third-party', agy_conversation_id: 'parent' }], asides: [] };
    const aside = await asides.create({ save: async () => {} }, thread, { message_id: 'lead#0', start: 0, end: 5, quote: 'reply', action: 'ask' });
    assert.equal(aside.machine, 'lead-box');
    assert.equal(aside.quota_pool, 'third-party');
  } finally { chat.chat = originalChat; settings.modelCommand = originalModel; settings.load = originalLoad; }
});

test('legacy unadmitted turn ignores saved turn model, reconciles GET/retire first, and requires explicit recovery', async () => {
  const dir = await makeTemp('wc-aside-retire-');
  const hub = new Hub({ stateDir: dir, graphCacheRoot: dir }); await hub.state.init();
  const aside = { id: 'a', number: 1, anchor: { quote: 'words' }, action: 'ask', provider: 'gemini', account: 'default-gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: 'old', state: 'dispatching', message: { kind: 'start', text: 'preserved' }, model: 'claude-sonnet' }, history: [], failed: null };
  await hub.save({ id: 'legacy-retire', machine: 'hub', worktree: '/tmp/repo', sessions: [{ role: 'lead', live: true, quota_pool: 'gemini', machine: 'lead-box' }], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] });
  let retires = 0, posts = 0;
  hub.call = async (_, route, method) => {
    if (route === '/v1/aside-turns' && method === 'POST') { posts++; return {}; }
    if (route.endsWith('/retire-if-unadmitted')) { retires++; if (retires === 1) throw new Error('reply lost'); return { state: 'retired' }; }
    const error = new Error('missing'); error.status = 404; throw error;
  };
  await asides.pump(hub, 'legacy-retire');
  let current = (await hub.thread('legacy-retire')).asides[0]; assert.equal(current.turn.id, 'old'); assert.equal(current.pending.length, 0);
  await asides.pump(hub, 'legacy-retire');
  let t = await hub.thread('legacy-retire'); current = t.asides[0];
  assert.equal(current.turn, null); assert.equal(current.pending[0].text, 'preserved'); assert.equal(current.needs_pool_choice, true); assert.equal(current.quota_pool, undefined); assert.equal(posts, 0);
  // Subsequent pump without Retry must NOT inherit parent lead's pool.
  await asides.pump(hub, 'legacy-retire');
  t = await hub.thread('legacy-retire'); current = t.asides[0]; assert.equal(current.quota_pool, undefined); assert.equal(posts, 0);
  await assert.rejects(() => asides.change(hub, t, current, 'retry', {}), { status: 400 });
  await asides.change(hub, t, current, 'retry', { quota_pool: 'third-party' });
  assert.equal(current.quota_pool, 'third-party'); assert.equal(current.pending[0].text, 'preserved'); assert.equal(current.needs_pool_choice, undefined);

  // Accepted GET or admitted retirement wins before requiring explicit Retry.
  await hub.save({ id: 'legacy-accepted-get', machine: 'hub', worktree: '/tmp/repo', sessions: [], asides: [{ id: 'g', number: 1, anchor: { quote: 'w' }, action: 'ask', provider: 'gemini', account: 'default-gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: 'old-get', state: 'dispatching', message: { kind: 'start', text: 'q' }, model: 'claude-sonnet' }, history: [], failed: null }], cards: [], pinned: {}, queues: {}, sent: [] });
  hub.call = async (_, route) => route.endsWith('/ack') ? {} : { state: 'ok', reply: 'accepted via get', conversation_id: 'c-get' };
  await asides.pump(hub, 'legacy-accepted-get');
  current = (await hub.thread('legacy-accepted-get')).asides[0];
  assert.equal(current.history[0].reply, 'accepted via get'); assert.equal(current.cli_id, 'c-get'); assert.equal(current.quota_pool, 'third-party');

  await hub.save({ id: 'legacy-accepted-retire', machine: 'hub', worktree: '/tmp/repo', sessions: [], asides: [{ id: 'r', number: 1, anchor: { quote: 'w' }, action: 'ask', provider: 'gemini', account: 'default-gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: 'old-ret', state: 'dispatching', message: { kind: 'start', text: 'q' }, model: 'claude-sonnet' }, history: [], failed: null }], cards: [], pinned: {}, queues: {}, sent: [] });
  hub.call = async (_, route) => {
    if (route.endsWith('/retire-if-unadmitted')) return { state: 'admitted', identity: { model: 'claude-sonnet' }, result: { state: 'ok', reply: 'accepted via retire', conversation_id: 'c-ret' } };
    if (route.endsWith('/ack')) return {};
    const error = new Error('missing'); error.status = 404; throw error;
  };
  await asides.pump(hub, 'legacy-accepted-retire');
  current = (await hub.thread('legacy-accepted-retire')).asides[0];
  assert.equal(current.history[0].reply, 'accepted via retire'); assert.equal(current.cli_id, 'c-ret'); assert.equal(current.quota_pool, 'third-party');
});

test('existing aside uses its own bound pool for resume and Think harder with real admission', async () => {
  const dir = await makeTemp('wc-aside-bound-pool-');
  const prevModels = process.env.WHEELCHAIR_MODELS;
  process.env.WHEELCHAIR_MODELS = path.join(dir, 'models');
  const hub = new Hub({ stateDir: dir, graphCacheRoot: dir, codeVersion: 'same' }); await hub.state.init();
  await settings.update(hub, value => { value.aside_access = 'full'; });
  await settings.modelCommand(hub, ['set', 'gemini-third-party', 'standard', 'claude-sonnet', 'high']);
  await settings.modelCommand(hub, ['set', 'gemini-third-party', 'heavy', 'claude-opus', 'high']);
  const statusCalls = [], posts = [], turns = new Map();
  hub.call = async (machine, route, method, body) => {
    assert.equal(machine, 'hub');
    if (route === '/v1/status') { statusCalls.push(machine); return { version: 'same', split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true } }; }
    if (route === '/v1/model-catalog') return { state: 'known', models: [{ value: 'claude-sonnet', label: 'Claude Sonnet', efforts: ['high'], pool: 'third-party' }, { value: 'claude-opus', label: 'Claude Opus', efforts: ['high'], pool: 'third-party' }] };
    if (route === '/v1/aside-turns' && method === 'POST') { posts.push(body); turns.set(body.turn_id, { state: 'running' }); return {}; }
    if (route.endsWith('/ack')) return {};
    const id = route.split('/')[3]; if (turns.has(id)) return turns.get(id);
    const e = new Error('missing'); e.status = 404; throw e;
  };
  await usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: new Date().toISOString(), pools: { gemini: { state: 'present', five_hour: { used: 10, resets_at: null } }, 'third-party': { state: 'present', five_hour: { used: 10, resets_at: null } } } });
  const aside = { id: 'a', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', machine: 'hub', fork_parent: 'parent', cli_id: 'conversation', slot: 'standard', status: 'open', pending: [{ kind: 'ask', text: 'again' }], turn: null, history: [{ kind: 'ask', text: 'earlier', reply: 'answer', model: 'claude-sonnet' }], failed: null };
  await hub.save({ id: 'bound-pool', machine: 'other', worktree: '/tmp/repo', sessions: [{ role: 'lead', live: true, quota_pool: 'gemini', machine: 'other' }], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] });
  try {
    await asides.pump(hub, 'bound-pool'); let current = (await hub.thread('bound-pool')).asides[0];
    assert.ok(statusCalls.length > 0);
    assert.equal(posts[0].quota_pool, 'third-party'); assert.equal(posts[0].model, 'claude-sonnet'); assert.equal(posts[0].from, 'conversation'); assert.equal(posts[0].mode, 'resume');
    turns.set(current.turn.id, { state: 'ok', reply: '[wc:step-up] hard', conversation_id: 'conversation' });
    await asides.pump(hub, 'bound-pool'); current = (await hub.thread('bound-pool')).asides[0];
    assert.equal(posts[1].quota_pool, 'third-party'); assert.equal(posts[1].model, 'claude-opus'); assert.match(posts[1].prompt, /slot=heavy/); assert.match(posts[1].prompt, /again/);
    turns.set(current.turn.id, { state: 'ok', reply: 'deep answer', conversation_id: 'conversation' });
    await asides.pump(hub, 'bound-pool'); current = (await hub.thread('bound-pool')).asides[0];
    assert.equal(current.history.at(-1).reply, 'deep answer');
    // Explicit think-harder requires same-entry heavy cell even when parent pool has heavy enabled.
    const t = await hub.thread('bound-pool'); t.asides[0].slot = 'standard';
    await settings.modelCommand(hub, ['set', 'gemini-third-party', 'heavy', 'none']);
    await assert.rejects(() => asides.change(hub, t, t.asides[0], 'think-harder', {}), { status: 409 });
    await settings.modelCommand(hub, ['set', 'gemini-third-party', 'heavy', 'claude-opus', 'high']);
    await asides.change(hub, t, t.asides[0], 'think-harder', {});
    await asides.pump(hub, 'bound-pool'); current = (await hub.thread('bound-pool')).asides[0];
    turns.set(current.turn.id, { state: 'failed', error: 'unavailable' }); await asides.pump(hub, 'bound-pool');
    current = (await hub.thread('bound-pool')).asides[0]; assert.equal(current.pending[0].text, 'again'); assert.equal(current.quota_pool, 'third-party');
  } finally { process.env.WHEELCHAIR_MODELS = prevModels; usage.clearCache(hub); }
});

test('known catalog rejecting between admission and POST retires safely, uncertain failure keeps ID, and admitted result wins', async () => {
  const dir = await makeTemp('wc-aside-post-409-');
  const prevModels = process.env.WHEELCHAIR_MODELS;
  process.env.WHEELCHAIR_MODELS = path.join(dir, 'models');
  const stateDir = path.join(dir, 'machine'), hubDir = path.join(dir, 'hub'), repo = path.join(dir, 'repo');
  await fs.mkdir(stateDir, { recursive: true }); await fs.mkdir(repo, { recursive: true });
  const atomicWrite = async (file, data) => { await fs.writeFile(file, data); };
  let catalogModels = [{ value: 'claude-sonnet', label: 'Claude Sonnet', efforts: ['high'], pool: 'third-party' }];
  const asideTurns = new AsideTurns(stateDir, atomicWrite, () => null, {
    admit: async (input) => {
      if (!catalogModels.some((m) => m.value === input.model)) {
        throw Object.assign(new Error('model availability is unknown or unavailable'), { status: 409 });
      }
    },
  });
  asideTurns.run = async () => {};
  await asideTurns.load();
  const hub = new Hub({ stateDir: hubDir, codeVersion: 'same' }); await hub.state.init();
  await settings.update(hub, value => { value.aside_access = 'full'; });
  await settings.modelCommand(hub, ['set', 'gemini-third-party', 'standard', 'claude-sonnet', 'high']);
  let dropFirstPost = true, dropFirstRetire = true, posts = 0;
  hub.call = async (_, route, method, body) => {
    if (route === '/v1/status') return { version: 'same', split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true } };
    if (route === '/v1/model-catalog') return { state: 'known', models: catalogModels };
    if (route === '/v1/aside-turns' && method === 'POST') {
      posts++;
      // Drop catalog between hub admission and POST.
      catalogModels = [];
      if (dropFirstPost) { dropFirstPost = false; throw new Error('uncertain post timeout'); }
      try { const res = await asideTurns.start(body); return res.body; }
      catch (err) { throw Object.assign(new Error(err.message), { status: err.status || 500 }); }
    }
    if (route.endsWith('/retire-if-unadmitted') && method === 'POST') {
      if (dropFirstRetire) { dropFirstRetire = false; throw new Error('dropped retirement reply'); }
      return asideTurns.retireIfUnadmitted(decodeURIComponent(route.split('/')[3]));
    }
    if (route.endsWith('/ack') && method === 'POST') { await asideTurns.ack(decodeURIComponent(route.split('/')[3])); return {}; }
    if (method === 'GET') {
      const id = decodeURIComponent(route.split('/')[3]);
      return asideTurns.result(asideTurns.get(id));
    }
    return {};
  };
  await usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: new Date().toISOString(), pools: { gemini: { state: 'present', five_hour: { used: 10, resets_at: null } }, 'third-party': { state: 'present', five_hour: { used: 10, resets_at: null } } } });
  try {
    const aside = { id: 'a', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', quota_pool: 'third-party', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [{ kind: 'start', text: 'preserve me' }], turn: null, history: [], failed: null };
    await hub.save({ id: 'post-409', machine: 'hub', worktree: repo, sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] });
    // 1. Admission succeeds from known catalog, then POST fails uncertainly (timeout): keeps original ID and pending empty.
    await asides.pump(hub, 'post-409');
    let current = (await hub.thread('post-409')).asides[0];
    const originalId = current.turn.id;
    assert.equal(posts, 1); assert.equal(current.turn.state, 'dispatching'); assert.equal(current.pending.length, 0); assert.equal(current.failed, null);
    // 2. Next pump gets 409 from machine admission, then retirement reply drops: still keeps original ID without exposing reason or restoring pending.
    await asides.pump(hub, 'post-409');
    current = (await hub.thread('post-409')).asides[0];
    assert.equal(current.turn.id, originalId); assert.equal(current.pending.length, 0); assert.equal(current.failed, null);
    // 3. Next pump gets 409 and durable retired receipt: exposes refusal reason, restores pending, keeps quota_pool, and blocks late old POST.
    await asides.pump(hub, 'post-409');
    current = (await hub.thread('post-409')).asides[0];
    assert.equal(current.turn, null); assert.equal(current.pending[0].text, 'preserve me');
    assert.equal(current.failed, 'model availability is unknown or unavailable');
    assert.equal(current.quota_pool, 'third-party');
    await assert.rejects(() => asideTurns.start({ turn_id: originalId, provider: 'gemini', mode: 'fork', from: 'parent', new_id: originalId, model: 'claude-sonnet', cwd: repo, prompt: 'late', access: 'full' }), { status: 409 });

    // 4. When POST returns 409 but the turn was already admitted on machine, admitted result wins.
    const wonId = require('node:crypto').randomUUID();
    asideTurns.turns[wonId] = { input: { turn_id: wonId, provider: 'gemini', model: 'claude-sonnet', quota_pool: 'third-party', sign_in_generation: 'g1' }, state: 'ok', reply: 'admitted result won', conversation_id: 'conv-won', error: null, limit: false };
    await hub.save({ id: 'post-409-won', machine: 'hub', worktree: repo, sessions: [], asides: [{ id: 'w', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', quota_pool: 'third-party', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: wonId, state: 'dispatching', message: { kind: 'start', text: 'win' }, model: 'claude-sonnet', quota_pool: 'third-party', sign_in_generation: 'g1' }, history: [], failed: null }], cards: [], pinned: {}, queues: {}, sent: [] });
    hub.call = async (_, route, method) => {
      if (route === '/v1/status') return { version: 'same', split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true } };
      if (route === '/v1/aside-turns' && method === 'POST') throw Object.assign(new Error('late conflict'), { status: 409 });
      if (route.endsWith('/retire-if-unadmitted') && method === 'POST') return asideTurns.retireIfUnadmitted(wonId);
      if (route.endsWith('/ack') && method === 'POST') { await asideTurns.ack(wonId); return {}; }
      const err = new Error('missing'); err.status = 404; throw err;
    };
    await asides.pump(hub, 'post-409-won');
    const won = (await hub.thread('post-409-won')).asides[0];
    assert.equal(won.turn, null); assert.equal(won.history[0].reply, 'admitted result won'); assert.equal(won.failed, null);
  } finally { process.env.WHEELCHAIR_MODELS = prevModels; usage.clearCache(hub); }
});

test('quota results charge proven and custom-alias pools once, preserve missing reset, and reject conflicts or unproven holds', async () => {
  const dir = await makeTemp('wc-aside-quota-result-'); const hub = new Hub({ stateDir: dir, graphCacheRoot: dir }); await hub.state.init();
  hub.pollIdle = async () => {};
  const original = usage.recordPoolLimit, recorded = [];
  usage.recordPoolLimit = async (_, value) => { recorded.push(value); };
  const make = (id, turn) => ({ id, anchor: { quote: 'x' }, provider: 'gemini', account: 'default-gemini', fork_parent: 'parent', cli_id: 'conversation', slot: 'standard', status: 'open', pending: [], turn: { id, state: 'running', message: { kind: 'ask', text: 'input' }, ...turn }, history: [], failed: null });
  const asidesList = [
    make('proven', { model: 'claude-sonnet', quota_pool: 'third-party', sign_in_generation: 'g1' }),
    make('proven-reset', { model: 'claude-sonnet', quota_pool: 'third-party', sign_in_generation: 'g1' }),
    make('custom-alias', { model: 'custom-alias', quota_pool: 'third-party', sign_in_generation: 'g1' }),
    make('result-conflict', { model: 'claude-sonnet', quota_pool: 'third-party', sign_in_generation: 'g1' }),
    make('turn-conflict', { model: 'gemini-flash', quota_pool: 'third-party', sign_in_generation: 'g1' }),
    make('legacy-no-gen', { model: 'claude-sonnet' }),
    make('unknown', { model: 'custom-model' }),
  ];
  await hub.save({ id: 'quota-results', machine: 'hub', worktree: '/tmp/repo', sessions: [], asides: asidesList, cards: [], pinned: {}, queues: {}, sent: [] });
  let statusCalls = 0;
  hub.call = async (_, route) => {
    if (route === '/v1/status') { statusCalls++; throw new Error('unexpected status'); }
    if (route.endsWith('/ack')) return {};
    const id = route.split('/')[3];
    if (id === 'proven-reset') return { state: 'failed', limit: true, limited_until: '2026-12-10T01:00:00.000Z' };
    if (id === 'result-conflict') return { state: 'failed', limit: true, model: 'gemini-flash' };
    return { state: 'failed', limit: true };
  };
  try {
    await asides.pump(hub, 'quota-results'); await asides.pump(hub, 'quota-results');
    const current = (await hub.thread('quota-results')).asides;
    assert.equal(statusCalls, 0);
    assert.equal(recorded.length, 3);
    assert.equal(recorded[0].quota_pool, 'third-party'); assert.equal(recorded[0].sign_in_generation, 'g1'); assert.equal(Object.hasOwn(recorded[0], 'limited_until'), false);
    assert.equal(recorded[1].limited_until, '2026-12-10T01:00:00.000Z');
    assert.equal(recorded[2].quota_pool, 'third-party'); assert.equal(recorded[2].sign_in_generation, 'g1'); assert.equal(Object.hasOwn(recorded[2], 'limited_until'), false);
    assert.ok(current.every(a => a.pending[0].text === 'input' && a.failed.startsWith('Hit the usage limit')));
    assert.equal(current[2].failed, 'Hit the usage limit');
    assert.match(current[3].failed, /identity conflicts/);
    assert.match(current[4].failed, /identity conflicts/);
    assert.equal(current[5].failed, 'Hit the usage limit');
    assert.equal(current[6].failed, 'Hit the usage limit');
  } finally { usage.recordPoolLimit = original; }

  // Verify real usage.recordPoolLimit supplies bounded retry hold when limited_until is omitted.
  await usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: new Date().toISOString(), pools: { gemini: { state: 'present', five_hour: { used: 10, resets_at: null } }, 'third-party': { state: 'present', five_hour: { used: 10, resets_at: null } } } });
  await hub.save({ id: 'quota-real-hold', machine: 'hub', worktree: '/tmp/repo', sessions: [], asides: [make('real-hold', { model: 'custom-alias', quota_pool: 'third-party', sign_in_generation: 'g1' })], cards: [], pinned: {}, queues: {}, sent: [] });
  hub.call = async (_, route) => route === '/v1/status'
    ? { version: 'same', split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true } }
    : route.endsWith('/ack') ? {} : { state: 'failed', limit: true };
  await asides.pump(hub, 'quota-real-hold');
  const elig = await usage.thirdPartyEligibility(hub, { account: 'default-gemini', machine: 'hub', sign_in_generation: 'g1' });
  assert.equal(elig.eligible, false);
  assert.equal(elig.reason, 'third-party quota retry hold');
  assert.ok(elig.retry_at);
  usage.clearCache(hub);
});

test('stale generation keeps its ID until retirement then admits the input once under a new ID', async () => {
  const dir = await makeTemp('wc-aside-generation-');
  const prevModels = process.env.WHEELCHAIR_MODELS;
  process.env.WHEELCHAIR_MODELS = path.join(dir, 'models');
  const stateDir = path.join(dir, 'machine'), hubDir = path.join(dir, 'hub'), repo = path.join(dir, 'repo');
  await fs.mkdir(stateDir, { recursive: true }); await fs.mkdir(repo, { recursive: true });
  const atomicWrite = async (file, data) => { await fs.writeFile(file, data); };
  let asideTurns = new AsideTurns(stateDir, atomicWrite, () => null);
  asideTurns.run = async () => {};
  await asideTurns.load();
  const hub = new Hub({ stateDir: hubDir, codeVersion: 'same' }); await hub.state.init();
  await settings.update(hub, value => { value.aside_access = 'full'; });
  await settings.modelCommand(hub, ['set', 'gemini-third-party', 'standard', 'claude-sonnet', 'high']);
  const oldId = require('node:crypto').randomUUID();
  const aside = { id: 'a', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', quota_pool: 'third-party', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: oldId, state: 'dispatching', message: { kind: 'start', text: 'saved' }, model: 'claude-sonnet', quota_pool: 'third-party', sign_in_generation: 'old' }, history: [], failed: null };
  await hub.save({ id: 'generation', machine: 'hub', worktree: repo, sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] });
  let retire = 0; const posts = [];
  hub.call = async (_, route, method, body) => {
    if (route === '/v1/status') return { version: 'same', split_quotas: 1, sign_in_generation: 'new', agy: { installed: true, logged_in: true } };
    if (route === '/v1/model-catalog') return { state: 'known', models: [{ value: 'claude-sonnet', label: 'Claude Sonnet', efforts: ['high'], pool: 'third-party' }] };
    if (route.endsWith('/retire-if-unadmitted')) {
      const id = decodeURIComponent(route.split('/')[3]);
      const res = await asideTurns.retireIfUnadmitted(id);
      if (++retire === 1) throw new Error('lost reply');
      return res;
    }
    if (route === '/v1/aside-turns' && method === 'POST') {
      posts.push(body);
      const res = await asideTurns.start(body);
      return res.body;
    }
    if (method === 'GET') return asideTurns.result(asideTurns.get(decodeURIComponent(route.split('/')[3])));
    return {};
  };
  await usage.recordSplitProbe(hub, { account: 'default-gemini', machine: 'hub', generation: 'new', at: new Date().toISOString(), pools: { gemini: { state: 'present', five_hour: { used: 10, resets_at: null } }, 'third-party': { state: 'present', five_hour: { used: 10, resets_at: null } } } });
  try {
    await asides.pump(hub, 'generation'); assert.equal((await hub.thread('generation')).asides[0].turn.id, oldId); assert.equal(posts.length, 0);
    // Simulate machine service restart before replay; durable retirement receipt survives.
    asideTurns = new AsideTurns(stateDir, atomicWrite, () => null);
    asideTurns.run = async () => {};
    await asideTurns.load();
    await asides.pump(hub, 'generation'); const current = (await hub.thread('generation')).asides[0];
    assert.notEqual(current.turn.id, oldId); assert.equal(posts.length, 1); assert.equal(posts[0].sign_in_generation, 'new'); assert.match(posts[0].prompt, /saved/);
    await assert.rejects(() => asideTurns.start({ turn_id: oldId, provider: 'gemini', mode: 'fork', from: 'parent', new_id: oldId, model: 'claude-sonnet', cwd: repo, prompt: 'delayed old', access: 'full' }), { status: 409 });
  } finally { process.env.WHEELCHAIR_MODELS = prevModels; usage.clearCache(hub); }
});

test('Retry resolves an unknown conversation explicitly and never overrides bound evidence', async () => {
  const hub = { save: async () => {} }, thread = {};
  const unresolved = { provider: 'gemini', cli_id: 'existing', history: [], pending: [{ kind: 'ask', text: 'keep' }], failed: 'Choose', needs_pool_choice: true };
  await assert.rejects(() => asides.change(hub, thread, unresolved, 'retry', {}), { status: 400 });
  await asides.change(hub, thread, unresolved, 'retry', { quota_pool: 'third-party' });
  assert.equal(unresolved.quota_pool, 'third-party'); assert.equal(unresolved.pending[0].text, 'keep');
  const bound = { provider: 'gemini', cli_id: 'existing', history: [{ model: 'gemini-flash' }], pending: [], failed: 'Choose', needs_pool_choice: true };
  await assert.rejects(() => asides.change(hub, thread, bound, 'retry', { quota_pool: 'third-party' }), { status: 409 });
  assert.equal(bound.quota_pool, 'gemini');
});

test('new dispatch retires unadmitted ID on out-of-date machine status', async () => {
  const dir = await makeTemp('wc-aside-outdated-'); const hub = new Hub({ stateDir: dir, codeVersion: 'new-commit' }); await hub.state.init();
  await settings.update(hub, value => { value.aside_access = 'full'; });
  const aside = { id: 'a', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', quota_pool: 'gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: 'old', state: 'dispatching', message: { kind: 'start', text: 'saved' }, model: 'gemini-flash', quota_pool: 'gemini' }, history: [], failed: null };
  await hub.save({ id: 'outdated', machine: 'hub', worktree: '/tmp/repo', sessions: [], asides: [aside], cards: [], pinned: {}, queues: {}, sent: [] });
  let posts = 0;
  hub.call = async (_, route, method) => {
    if (route === '/v1/status') return { version: 'old-commit', split_quotas: 1, sign_in_generation: 'g1' };
    if (route.endsWith('/retire-if-unadmitted')) return { state: 'retired' };
    if (route === '/v1/aside-turns' && method === 'POST') { posts++; return {}; }
    const err = new Error('missing'); err.status = 404; throw err;
  };
  await asides.pump(hub, 'outdated');
  const current = (await hub.thread('outdated')).asides[0];
  assert.equal(posts, 0); assert.equal(current.turn, null); assert.equal(current.pending[0].text, 'saved');
  assert.equal(current.failed, 'The machine service is out of date');
});

test('legacy GET recovery rejects conflicting or unbound evidence, ignores error text, and keeps unknown generation', async () => {
  const dir = await makeTemp('wc-aside-conflict-unbound-');
  const hub = new Hub({ stateDir: dir, graphCacheRoot: dir, codeVersion: 'same' });
  await hub.state.init();
  await settings.update(hub, (value) => { value.aside_access = 'full'; });
  const originalRecord = usage.recordPoolLimit, recorded = [];
  usage.recordPoolLimit = async (_, value) => { recorded.push(value); };

  const unboundId = '11111111-1111-4111-8111-111111111111';
  const conflictId = '22222222-2222-4222-8222-222222222222';
  const mismatchId = '33333333-3333-4333-8333-333333333333';
  const noGenId = '44444444-4444-4444-8444-444444444444';
  await hub.save({
    id: 'conflict-unbound',
    machine: 'hub',
    worktree: '/tmp/repo',
    sessions: [],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
    asides: [
      { id: 'unbound', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: unboundId, state: 'running', message: { kind: 'start', text: 'unbound-q' } }, history: [], failed: null },
      { id: 'conflict', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: conflictId, state: 'dispatching', model: 'claude-sonnet', message: { kind: 'start', text: 'conflict-q' } }, history: [], failed: null },
      { id: 'mismatch', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: mismatchId, state: 'running', message: { kind: 'start', text: 'mismatch-q' } }, history: [], failed: null },
      { id: 'nogen', anchor: { quote: 'x' }, action: 'ask', provider: 'gemini', account: 'default-gemini', fork_parent: 'parent', cli_id: null, slot: 'standard', status: 'open', pending: [], turn: { id: noGenId, state: 'running', message: { kind: 'start', text: 'nogen-q' } }, history: [], failed: null },
    ],
  });

  let posts = 0;
  hub.call = async (_, route, method) => {
    if (route === '/v1/status') return { version: 'same', split_quotas: 1, sign_in_generation: 'current-gen', agy: { installed: true, logged_in: true } };
    if (route === '/v1/aside-turns' && method === 'POST') { posts++; return {}; }
    if (route.endsWith('/ack')) return {};
    const id = route.split('/')[3];
    if (route.endsWith('/retire-if-unadmitted')) {
      if (id === unboundId) return { state: 'admitted', identity: null };
      if (id === conflictId) return { state: 'admitted', identity: { turn_id: conflictId, provider: 'gemini', model: 'gemini-4-hydrogen' } };
      if (id === mismatchId) return { state: 'admitted', identity: { turn_id: '99999999-9999-4999-8999-999999999999', provider: 'gemini', model: 'gemini-4-hydrogen' } };
      if (id === noGenId) return { state: 'admitted', identity: { turn_id: noGenId, provider: 'gemini', model: 'claude-sonnet' } };
    }
    if (id === unboundId) return { state: 'failed', limit: true, error: 'quota exceeded on gemini-4-hydrogen' };
    if (id === conflictId) return { state: 'ok', reply: 'ok reply', conversation_id: 'c-conf' };
    if (id === mismatchId) return { state: 'ok', reply: 'mismatch reply', conversation_id: 'c-mis' };
    if (id === noGenId) return { state: 'failed', limit: true, error: 'rate limit' };
    const err = new Error('missing'); err.status = 404; throw err;
  };

  try {
    await asides.pump(hub, 'conflict-unbound');
    let thread = await hub.thread('conflict-unbound');
    const [unbound, conflict, mismatch, nogen] = thread.asides;

    // 1. Unbound receipt ignores model names in error text and leaves pool unset.
    assert.equal(unbound.quota_pool, undefined);
    assert.equal(unbound.pending[0].text, 'unbound-q');
    await asides.change(hub, thread, unbound, 'retry', {});
    await asides.pump(hub, 'conflict-unbound');
    thread = await hub.thread('conflict-unbound');
    assert.equal(thread.asides[0].needs_pool_choice, true);
    assert.equal(posts, 0);

    // 2. Conflicting model between hub turn and machine receipt does not persist either model/pool.
    assert.equal(conflict.quota_pool, undefined);
    assert.equal(conflict.history[0].model, null);
    assert.equal(conflict.cli_id, 'c-conf');

    // 3. Unrelated turn_id in receipt is treated as conflicting and not persisted.
    assert.equal(mismatch.quota_pool, undefined);
    assert.equal(mismatch.history[0].model, null);

    // 4. Legacy third-party receipt without sign_in_generation recovers pool/model, keeps generation unknown, and does not fabricate a hold from status.
    assert.equal(nogen.quota_pool, 'third-party');
    assert.equal(nogen.pending[0].text, 'nogen-q');
    assert.equal(recorded.length, 0);

    // Next turn on conflict/mismatch asks for pool choice and sends 0 POSTs.
    await asides.change(hub, thread, thread.asides[1], 'messages', { text: 'next' });
    await asides.pump(hub, 'conflict-unbound');
    thread = await hub.thread('conflict-unbound');
    assert.equal(thread.asides[1].needs_pool_choice, true);
    assert.equal(posts, 0);
  } finally {
    usage.recordPoolLimit = originalRecord;
  }
});
