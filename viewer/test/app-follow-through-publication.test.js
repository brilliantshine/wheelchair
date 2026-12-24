'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const pub = require('../app/follow-through-publication.js');
const { transcriptItems, sessionChatItems, chat } = require('../app/chat.js');
const { buildHandoffFile } = require('../app/handoff.js');

const lines = (rows) => rows.map((row) => JSON.stringify(row)).join('\n');

// One transcript writer per connector: a turn is [input, [reply | { tool, input, result }]].
const WRITERS = {
  claude: (turns) => turns.flatMap(([input, replies], t) => [
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: input } },
    ...replies.flatMap((reply, r) => (typeof reply === 'string'
      ? [{ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } }]
      : [{ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: `c${t}-${r}`, name: reply.tool, input: reply.input }] } },
        { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `c${t}-${r}`, content: reply.result || 'ok' }] } }])),
  ]),
  codex: (turns) => turns.flatMap(([input, replies], t) => [
    { type: 'turn_context', payload: {} },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: input }] } },
    ...replies.flatMap((reply, r) => (typeof reply === 'string'
      ? [{ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply }] } }]
      : [{ type: 'response_item', payload: { type: 'function_call', call_id: `c${t}-${r}`, name: reply.tool, arguments: JSON.stringify(reply.input) } },
        { type: 'response_item', payload: { type: 'function_call_output', call_id: `c${t}-${r}`, output: reply.result || 'ok' } }])),
  ]),
  agy: (turns) => turns.flatMap(([input, replies]) => [
    { type: 'USER_INPUT', content: `<USER_REQUEST>\n${input}\n</USER_REQUEST>` },
    ...replies.flatMap((reply) => (typeof reply === 'string'
      ? [{ type: 'PLANNER_RESPONSE', content: reply }]
      : [{ type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: reply.tool, args: reply.input }] }, { type: 'GENERIC', content: reply.result || 'ok' }])),
  ]),
  kimi: (turns) => turns.flatMap(([input, replies], t) => [
    { type: 'turn.prompt', origin: { kind: 'user' }, turnId: t, input: [{ type: 'text', text: input }] },
    ...replies.flatMap((reply, r) => (typeof reply === 'string'
      ? [{ type: 'context.append_loop_event', event: { type: 'content.part', stepUuid: `s${t}-${r}`, part: { type: 'text', text: reply } } }]
      : [{ type: 'context.append_loop_event', event: { type: 'tool.call', toolCallId: `c${t}-${r}`, name: reply.tool, args: reply.input } },
        { type: 'context.append_loop_event', event: { type: 'tool.result', toolCallId: `c${t}-${r}`, result: { output: reply.result || 'ok' } } }])),
  ]),
  pi: (turns) => turns.flatMap(([input, replies], t) => [
    { type: 'message', message: { role: 'user', content: [{ type: 'text', text: input }] } },
    ...replies.flatMap((reply, r) => (typeof reply === 'string'
      ? [{ type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } }]
      : [{ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: `c${t}-${r}`, name: reply.tool, arguments: reply.input }] } },
        { type: 'message', message: { role: 'toolResult', toolCallId: `c${t}-${r}`, content: [{ type: 'text', text: reply.result || 'ok' }] } }])),
  ]),
};
const write = (cli, turns) => lines(WRITERS[cli](turns));
const shown = (cli, turns, thread) => transcriptItems(cli, write(cli, turns), thread, 'lead').map((item) => `${item.type}:${item.text}`);

const proof = pub.newToken();
const record = pub.newToken();
const STYLE = '\n\n[wc:style]\nThis replaces any earlier writing style.\nShort.';
const body = `record: ${record}\nproof: ${proof}`;

for (const cli of Object.keys(WRITERS)) {
  test(`${cli}: only a recorded trailer is stripped, with the style trailer on either side`, () => {
    const thread = {};
    const first = pub.appendTrailer(thread, 'Fix the tests', { show: 'chat', ref: 'a', body }) + STYLE;
    const second = pub.appendTrailer(thread, `And the docs${STYLE}`, { show: 'chat', ref: 'b', body });
    const card = pub.appendTrailer(thread, '[card c1] picked: Fix it', { show: 'chat', ref: 'c', body });
    const typed = 'Mine\n\n[wc:follow-through]\nref: a\nsomething I typed';
    assert.deepEqual(shown(cli, [[first, ['On it']], [second, []], [card, []], [typed, []]], thread), [
      'human:Fix the tests', 'assistant:On it', 'human:And the docs', 'human:Picked Fix it', `human:${typed}`,
    ]);
  });

  test(`${cli}: recovery and both limit continuations show or hide with their source`, () => {
    const thread = {};
    const submit = (text, show, ref) => pub.appendTrailer(thread, text, { show, ref });
    const turns = [
      [submit(`${pub.FOLLOW_PROMPT} Pick up record one.`, 'replies', 'r1'), ['Public recovery']],
      [submit(`${pub.FOLLOW_PROMPT} Pick up record two.`, 'private', 'r2'), ['Secret recovery', { tool: 'Bash', input: { command: 'secret-one' } }]],
      [submit('[wc:context switch] Moved. Carry on.', 'replies', 's1'), ['Public switch']],
      [submit('[wc:context switch] Moved. Carry on.', 'private', 's2'), ['Secret switch', { tool: 'Bash', input: { command: 'secret-two' } }]],
      [submit('Continue.', 'replies', 'f1'), ['Public refill']],
      [submit('Continue.', 'private', 'f2'), ['Secret refill']],
      [`${pub.FOLLOW_PROMPT} Never recorded.`, ['Unattributed']],
      ['[wc:from wc-x-worker] result: done', ['Child chatter']],
    ];
    assert.deepEqual(shown(cli, turns, thread), ['assistant:Public recovery', 'assistant:Public switch', 'assistant:Public refill']);
  });

  test(`${cli}: a Send now recorded into a private turn shows the input and none of its replies`, () => {
    const thread = {};
    const show = pub.inputShow({ midTurn: true, turnEnded: false, turnVisibility: 'private' });
    const sent = pub.appendTrailer(thread, 'What now?', { show, ref: 'n' });
    const turns = [['[wc:from wc-x-worker] result: secret', ['Reading it']], [sent, ['About the secret result', { tool: 'Bash', input: { command: 'cat secret' } }]]];
    assert.deepEqual(shown(cli, turns, thread), ['human:What now?']);
    const evidence = pub.transcriptEvidence(cli, write(cli, turns), { ref: 'n', thread });
    assert.deepEqual([evidence.seen, evidence.public], [true, false]);
  });

  test(`${cli}: disposition and proof-carrying tool steps are dropped and tokens redacted`, () => {
    const items = transcriptItems(cli, write(cli, [['Go', [
      { tool: 'Write', input: { path: 'd.json', content: `{"proof":"${proof}"}` } },
      { tool: 'Bash', input: { command: 'node "/r/viewer/app/card.js" disposition d.json' } },
      { tool: 'Read', input: { path: 'saved.json' }, result: `{"record":"${record}"}` },
      { tool: 'Long', input: { content: `${'x'.repeat(3000)}${proof}` } },
      { tool: 'Bash', input: { command: 'ls' } },
      `Done, proof was ${proof}.`,
    ]]]), {}, 'lead');
    assert.deepEqual(items.map((item) => `${item.type}:${item.text}`), ['human:Go', 'tool:Bash', 'assistant:Done, proof was [private].']);
    assert.doesNotMatch(JSON.stringify(items), /wcft-/);
  });

  test(`${cli}: evidence attributes replies to the exact submission`, () => {
    const thread = {};
    const one = pub.appendTrailer(thread, 'One', { show: 'chat', ref: 'one', body });
    const two = pub.appendTrailer(thread, 'Two', { show: 'chat', ref: 'two' }) + STYLE;
    const raw = write(cli, [[one, ['For one', { tool: 'Bash', input: { command: 'ls' } }]], [two, ['For two']]]);
    const first = pub.transcriptEvidence(cli, raw, { ref: 'one' });
    assert.deepEqual([first.seen, first.replies.map((r) => r.text), first.tools, first.followed], [true, ['For one'], 1, true]);
    const last = pub.transcriptEvidence(cli, raw, { ref: 'two' });
    assert.deepEqual([last.seen, last.replies.map((r) => r.text), last.followed], [true, ['For two'], false]);
    assert.equal(pub.transcriptEvidence(cli, raw, { ref: 'tw' }).seen, false);
  });
}

test('Send now: a private input mid-turn does not hide the earlier public reply or publish its own', () => {
  const row = (content) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: content }] } });
  const queued = (prompt) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt, commandMode: 'prompt', origin: { kind: 'human' } } });
  const thread = {};
  const first = pub.appendTrailer(thread, 'First', { show: 'chat', ref: 'x' });
  const second = pub.appendTrailer(thread, 'Second', { show: 'chat', ref: 'y' });
  const internal = pub.appendTrailer(thread, `${pub.FOLLOW_PROMPT} Check.`, { show: 'private', ref: 'z' });
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: first } }, row('Starting'), queued(second), row('Both'), queued(internal), row('Hidden')]);
  assert.deepEqual(transcriptItems('claude', raw, thread, 'lead').map((i) => i.text), ['First', 'Starting', 'Second', 'Both']);
});

test('a compaction summary quoting a trailer never reaches chat', () => {
  const summary = `Summary\n\n[wc:follow-through]\nproof: ${proof}`;
  const raw = lines([
    { type: 'user', isCompactSummary: true, message: { role: 'user', content: summary } },
    { type: 'compacted', payload: { message: summary } },
  ]);
  for (const cli of ['claude', 'codex']) assert.deepEqual(transcriptItems(cli, raw, {}, 'lead'), []);
});

test('visibility only ever narrows and unknown sources stay private', () => {
  const thread = {};
  pub.appendTrailer(thread, 'x', { show: 'private', ref: 'a' });
  const again = pub.appendTrailer(thread, 'x', { show: 'chat', ref: 'a' });
  assert.deepEqual(transcriptItems('claude', write('claude', [[again, ['hidden']]]), thread), []);
  assert.throws(() => pub.appendTrailer(thread, 'x', { show: 'public', ref: 'a' }));
  assert.throws(() => pub.appendTrailer(thread, 'x', { show: 'chat' }));
  for (const entry of [undefined, { source: 'consultation', text: 'q' }, { source: 'session', text: '[wc:from a] hi' }, { source: 'app', text: 'Continue.' },
    { source: 'app', text: '[wc:context switch] Moved.' }, { source: 'follow-through', text: `${pub.FOLLOW_PROMPT} Check.` }, { source: 'user', text: 'Hi', private: true }]) {
    assert.equal(pub.visibilityOf(entry), 'private', JSON.stringify(entry));
  }
  for (const entry of [{ source: 'user', text: 'Hi' }, { source: 'card', text: '[card a] start building' }, { source: 'app', text: 'Continue.', private: false }]) {
    assert.equal(pub.visibilityOf(entry), 'replies', JSON.stringify(entry));
  }
});

test('a trailer recorded after the thread was read is still applied, and a stale parse is not reused', async () => {
  const stale = { id: 't', machine: 'm' };
  const latest = { id: 't', machine: 'm' };
  const submitted = pub.appendTrailer(latest, '[wc:context switch] Moved. Carry on.', { show: 'private', ref: 'late' });
  const raw = write('claude', [[submitted, ['Internal']]]);
  const session = { name: 'lead', cli: 'claude' };
  const hub = { readSnapshot: async () => latest, call: async () => ({ data: raw, gen: 'g', end: raw.length }) };
  assert.deepEqual(await sessionChatItems(hub, stale, session), []);

  // Same transcript bytes, newly recorded visibility: the cached parse is dropped.
  const other = { readSnapshot: async () => latest, call: async () => ({ data: raw, gen: 'g', end: raw.length }) };
  assert.equal((await sessionChatItems(other, latest, session)).length, 0);
  const published = { ...latest, follow_publication: Object.fromEntries(Object.keys(latest.follow_publication).map((key) => [key, 'replies'])) };
  other.readSnapshot = async () => published;
  assert.deepEqual((await sessionChatItems(other, published, session)).map((i) => i.text), ['Internal']);
});

function seeded() {
  const thread = {
    id: 'followthrough1', machine: 'hub', project: '/tmp/project', title: 'Seeded', verification: 'full',
    created_at: '2026-01-01T00:00:00.000Z', cards: [], pinned: {}, delivered_ids: [],
    follow_through: { records: [{ id: record, proof }] },
  };
  const ordinary = pub.appendTrailer(thread, 'Please fix it', { show: 'chat', ref: 'q1', body });
  const recovery = pub.appendTrailer(thread, `${pub.FOLLOW_PROMPT} Pick up.`, { show: 'replies', ref: 'q2', body });
  const entry = (text, source, extra = {}) => ({ to: 'lead', id: `${source}-${text.length}`, text, source, at: '2026-01-01T00:00:01.000Z', ...extra });
  const internal = entry(`Pick up ${record}.`, 'follow-through', { follow_id: record });
  const queue = [entry('Queued words', 'user', { follow: { kind: 'chat' }, private: false }), internal, entry(`${pub.FOLLOW_PROMPT} Untagged ${record}`, 'app')];
  thread.queues = { lead: queue };
  thread.sent = [entry('Please fix it', 'user', { follow_id: record }), internal];
  thread.taken_back = [entry('Taken', 'user', { follow_through: { proof } })];
  const question = { id: 'card-q', kind: 'question', question: 'Fix it?', options: [{ label: 'Fix it' }], at: '2026-01-01T00:00:02.000Z', follow_through: { record, proof } };
  thread.cards = [question, { id: 'card-i', kind: 'idea', bullets: [{ text: 'One' }], at: '2026-01-01T00:00:03.000Z', follow_through: { proof } }];
  thread.pinned = { idea: thread.cards[1] };
  thread.sessions = [{ name: 'lead', role: 'lead', cli: 'claude', live: false, ready: false, queue, follow_through: { proof } }];
  const transcript = write('claude', [
    [ordinary, ['Looking', { tool: 'Bash', input: { command: `node card.js disposition ${record}.json` } }]],
    [recovery, [`Fixed. (${proof})`]],
  ]);
  return { thread, transcript };
}

test('thread, chat, list and session views carry nothing private, before and after a hub restart', async (t) => {
  const { api, close, setup } = require('./helpers/app.js');
  const { startServer } = require('./helpers/server.js');
  const c = await setup();
  t.after(() => close(c));
  const { thread, transcript } = seeded();
  thread.sessions[0].transcript_path = path.join(c.state, 'lead.jsonl');
  await fs.writeFile(thread.sessions[0].transcript_path, transcript);
  await fs.mkdir(path.join(c.state, 'threads'), { recursive: true });
  await fs.writeFile(path.join(c.state, 'threads', `${thread.id}.json`), JSON.stringify(thread));

  const check = async (label) => {
    for (const route of [`/threads/${thread.id}/chat`, '/threads', '/threads?view=list', '/agents']) {
      const result = await api(c, route);
      assert.equal(result.status, 200, `${label} ${route}`);
      assert.doesNotMatch(JSON.stringify(result.body), /wcft-|follow_through|follow_publication|"follow"|follow_id|wc:follow-through|wc:context follow-through/, `${label} ${route}`);
    }
    const { body: view } = await api(c, `/threads/${thread.id}/chat`);
    assert.deepEqual(view.items.map((i) => `${i.type}:${i.text}`), ['human:Please fix it', 'assistant:Looking', 'assistant:Fixed. ([private])'], label);
    assert.deepEqual(view.thread.sent.map((e) => e.text), ['Please fix it'], label);
    assert.deepEqual(view.thread.queues.lead.map((e) => e.text), ['Queued words'], label);
    assert.equal(Object.hasOwn(view.thread.queues.lead[0], 'private'), false, label);
    assert.deepEqual(view.cards.map((card) => card.question || card.bullets[0].text), ['Fix it?', 'One'], label);
    assert.deepEqual(view.pinned.map((card) => card.id), ['card-i'], label);
    assert.deepEqual(view.taken_back.map((e) => e.text), ['Taken'], label);
  };
  await check('first');
  await c.server.stop();
  c.server = await startServer({ stateDir: c.state });
  await check('after restart');
});

test('assembled chat and the export file are public without the HTTP serializer', async () => {
  const { thread, transcript } = seeded();
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null }, call: async () => ({ data: transcript }) };
  const result = await chat(hub, thread.id);
  assert.doesNotMatch(JSON.stringify(result), /wcft-|follow_through|follow_publication|"follow"|follow_id|wc:context follow-through/);
  assert.equal(result.queued, 1);
  assert.equal(Object.hasOwn(result.thread.sessions[0].queue[0], 'private'), false);

  thread.cards.push({ id: 'card-d', kind: 'needs', title: 'Check', body: `Evidence ${record}`, at: '2026-01-01T00:00:04.000Z' });
  const file = buildHandoffFile(thread, { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.doesNotMatch(JSON.stringify(file), /wcft-|follow_through|follow_publication|follow-through/);
  assert.deepEqual(file.history.map((e) => e.text), ['Please fix it', 'Fix it?\nFix it\nwithdrawn', 'One', 'Check\nEvidence [private]']);
});

test('public session and agent activity omit follow-through steps', () => {
  const { activity } = require('../app/agents.js');
  const ordinary = { kind: 'shell', label: 'git status', started_at: '1', ended_at: '2' };
  const session = { live: true, steps: [ordinary,
    { kind: 'shell', label: `echo ${proof}`, started_at: '3' },
    { kind: 'shell', label: 'node /app/card.js disposition /tmp/outcome.json', started_at: '4' },
  ] };
  assert.deepEqual(pub.publicRecord(session).steps, [ordinary]);
  assert.deepEqual(activity(session).latest.map((step) => step.label), ['git status']);
  assert.equal(activity(session).current, null);
});

// The shape viewer/app/follow-through.js writes: a UUID id, a bare hex proof, after the style block.
test('a trailer composed elsewhere is stripped once recorded, and its proof never shows', () => {
  const bare = '0123456789abcdef0123456789abcdef';
  const trailer = `\n\n[wc:follow-through]\nid: 1b4e28ba-2fa1-11d2-883f-0016d3cca427\nproof: ${bare}\nThis block is from the app.`;
  const input = `Fix it${STYLE}${trailer}`;
  const raw = write('claude', [[input, [
    { tool: 'Write', input: { path: 'd.json', content: `{"proof": "${bare}"}` } },
    { tool: 'Write', input: { proof: bare } },
    { tool: 'Bash', input: { command: 'ls' } },
    'Done',
  ]]]);
  const thread = {};
  assert.match(transcriptItems('claude', write('claude', [[`Fix it${trailer}`, []]]), thread)[0].text, /proof:/);
  assert.equal(pub.recordTrailer(thread, input, 'chat'), input);
  assert.deepEqual(transcriptItems('claude', raw, thread).map((item) => item.text), ['Fix it', 'Bash', 'Done']);
  assert.equal(pub.transcriptEvidence('claude', raw, { ref: bare }).seen, true);
  assert.throws(() => pub.recordTrailer(thread, 'no trailer', 'chat'));
});

const claudeRow = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
const claudeUser = (content) => ({ type: 'user', origin: { kind: 'human' }, message: { content } });
const claudeQueued = (prompt) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt, commandMode: 'prompt', origin: { kind: 'human' } } });

// The transcript alone shows these landed mid-turn, with nothing recorded for the user's message.
test('claude: a message queued into a private turn never publishes that turn, until a new one starts', () => {
  const thread = {};
  const continuation = pub.appendTrailer(thread, '[wc:context switch] Moved.', { show: 'private', ref: 'c' });
  for (const source of ['[wc:from wc-x-worker] result: secret', continuation]) {
    const raw = lines([claudeUser(source), claudeRow('Secret before'), claudeQueued('Status?'), claudeRow('Secret after'),
      claudeQueued('And?'), claudeRow('Still secret'), claudeUser('New question'), claudeRow('Public answer')]);
    assert.deepEqual(transcriptItems('claude', raw, thread, 'lead').map((i) => i.text), ['Status?', 'And?', 'New question', 'Public answer']);
  }
});

test('codex: a second input inside a private turn leaves the output private', () => {
  const message = (role, text) => ({ type: 'response_item', payload: { type: 'message', role, content: [{ type: 'input_text', text }] } });
  const raw = lines([{ type: 'turn_context', payload: {} }, message('user', '[wc:from a] secret'), message('user', 'Status?'), message('assistant', 'Secret after')]);
  assert.deepEqual(transcriptItems('codex', raw, {}), []);
});

test('only a mid-turn input into a turn not known to be public hides its replies', () => {
  assert.equal(pub.inputShow({ midTurn: true, turnEnded: false, turnVisibility: undefined }), 'input');
  assert.equal(pub.inputShow({ midTurn: true, turnEnded: false, turnVisibility: 'public' }), 'chat');
  assert.equal(pub.inputShow({ midTurn: true, turnEnded: true, turnVisibility: 'private' }), 'chat');
  assert.equal(pub.inputShow({ midTurn: false, turnEnded: false, turnVisibility: 'private' }), 'chat');
  const thread = {};
  pub.appendTrailer(thread, 'x', { show: 'input', ref: 'a' });
  const both = pub.appendTrailer(thread, 'x', { show: 'replies', ref: 'a' });
  assert.deepEqual(Object.values(thread.follow_publication), ['private']);
  assert.deepEqual(transcriptItems('claude', lines([claudeUser(both), claudeRow('no')]), thread), []);
});

test('the compact list keeps original user text and drops private follow-through state', () => {
  const { projectThread } = require('../app/polling.js');
  const { thread } = seeded();
  thread.sessions[0].live = true;
  const projection = projectThread(thread);
  assert.equal(projection.title, 'Seeded');
  assert.deepEqual(projection.sessions[0].queue.map((entry) => entry.text), ['Queued words']);
  assert.deepEqual(projection.taken_back.map((entry) => entry.text), ['Taken']);
  assert.doesNotMatch(JSON.stringify(projection), /wcft-|follow_through|follow_publication|follow_id/);
});

async function eventually(read, timeout = 8000) {
  const end = Date.now() + timeout;
  let value = await read();
  while (!value && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 25));
    value = await read();
  }
  assert.ok(value, 'timed out waiting for condition');
  return value;
}

// A real hub server with a fake machine; the second Hub only reads and notices a dead lead.
async function liveLead(t) {
  const helpers = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const { classify } = require('../../machine/lib/steps');
  const context = await helpers.setup({ env: { WHEELCHAIR_QUIET_GRACE_MS: '60000', WHEELCHAIR_QUEUE_RETRY_MS: '25' } });
  const hub = new Hub({ stateDir: context.state });
  t.after(async () => { await hub.close(); await helpers.close(context); });
  const made = await helpers.thread(context);
  const f = { context, hub, id: made.id, lead: made.sessions[0].name };
  context.machine.leadInputs.set(f.lead, {
    status: { protocol: 1, enrolled: true, enrollment_id: 'fixture', session_instance: 'fixture-pane', pane_generation: 1, account: made.sessions[0].account, turn_id: 'startup-turn' },
    receipts: new Map(),
  });
  const api = (route, options) => helpers.api(context, route, options);
  f.api = api;
  f.read = () => hub.thread(f.id);
  f.submits = (name = f.lead) => context.machine.sessions.get(name)?.raw_submits || [];
  f.end = (extra = {}, name = f.lead) => {
    const input = context.machine.leadInputs.get(name);
    if (!input) return helpers.event(context, f.id, name, 'turn-ended', extra);
    const turn = input.status.turn_id;
    input.status.turn_id = null;
    input.status.idle_boundary = `idle-${input.receipts.size}`;
    return helpers.event(context, f.id, name, 'turn-ended', { receipt_turn_id: turn, delivery_id: `end-${turn}`, ...extra });
  };
  f.post = (value, name = f.lead) => helpers.card(context, f.id, name, value);
  f.say = (text) => api(`/threads/${f.id}/messages`, { method: 'POST', body: { text } });
  f.sent = (marker, name = f.lead) => eventually(() => f.submits(name).find((item) => item.includes(marker)));
  // The step a machine would relay for this command.
  let steps = 0;
  f.run = (command, name = f.lead) => helpers.event(context, f.id, name, 'step', {
    phase: 'start', step: { id: `step-${++steps}`, ...classify('claude', 'Bash', { command }), started_at: new Date().toISOString() },
  });
  // Every public route that carries the thread, with the full list narrowed to this thread.
  f.views = async () => {
    const views = {};
    for (const [key, route] of [['full', '/threads'], ['list', '/threads?view=list'], ['agents', '/agents'], ['chat', `/threads/${f.id}/chat`]]) {
      const result = await api(route);
      assert.equal(result.status, 200, route);
      views[key] = result.body;
    }
    views.thread = views.full.threads.find((item) => item.id === f.id);
    views.text = JSON.stringify([views.full, views.list, views.agents, views.chat]);
    return views;
  };
  return f;
}

test('real HTTP: Send now during ambiguous startup hides output and activity', async (t) => {
  const f = await liveLead(t);
  await f.say('Startup question');
  const queued = (await f.read()).sessions[0].queue.find((item) => item.source === 'user');
  assert.ok(queued);
  assert.equal((await f.api(`/threads/${f.id}/send-now`, { method: 'POST', body: { at: queued.at } })).status, 202);
  const input = await f.sent('Startup question');
  f.context.machine.sessions.get(f.lead).transcript = write('codex', [[input, ['Private startup answer']]]);
  await f.run('echo ambiguous-activity');
  const view = await f.views();
  for (const key of ['full', 'list', 'agents', 'chat']) {
    assert.doesNotMatch(JSON.stringify(view[key]), /ambiguous-activity|Private startup answer/, key);
  }
  assert.match(JSON.stringify(view.chat), /Startup question/);
});

test('real HTTP: ambiguous startup activity stays private while Send now awaits its receipt', async (t) => {
  const f = await liveLead(t);
  await f.say('Startup question with a lost receipt');
  const queued = (await f.read()).sessions[0].queue.find((item) => item.source === 'user');
  f.context.machine.submitOk = false;
  const submission = await f.api(`/threads/${f.id}/send-now`, { method: 'POST', body: { at: queued.at } });
  assert.equal(submission.status, 202);
  assert.equal(submission.body.sent, false);
  const pending = (await f.read()).sessions[0].queue.find((item) => item.at === queued.at);
  assert.equal(pending._lead_input.follow_show, 'input');
  assert.ok(pending.submit_id);
  assert.equal((await f.run('echo ambiguous-before-receipt')).status, 202);
  const view = await f.views();
  assert.doesNotMatch(view.text, /ambiguous-before-receipt/);
});

test('real HTTP: first public input at idle publishes activity', async (t) => {
  const f = await liveLead(t);
  await f.end();
  await f.say('First public question');
  await f.sent('First public question');
  await f.run('echo first-public-activity');
  const view = await f.views();
  for (const key of ['full', 'agents', 'chat']) {
    assert.match(JSON.stringify(view[key]), /first-public-activity/, key);
  }
});

test('real HTTP: a private lead turn keeps its activity private through Send now and a limit refill', async (t) => {
  const f = await liveLead(t);
  await f.say('Check the totals');
  await f.end();
  await f.sent('Check the totals');
  await f.run('echo public-before');
  const worktree = '/home/someone/.local/state/wheelchair/worktrees/wheelchair/wc-0123456789ab-w1';
  await f.run(`node ${worktree}/viewer/app/card.js disposition /tmp/outcome.json`);
  let view = await f.views();
  assert.match(view.text, /public-before/);
  assert.doesNotMatch(view.text, /card\.js|App bookkeeping|private_spans/);
  const lead = () => view.thread.sessions.find((item) => item.name === f.lead);
  assert.deepEqual(lead().steps.map((step) => step.label), ['Ran echo public-before']);
  assert.equal((await f.read()).sessions[0].step_counts.shell, 1);

  // An app notice is a private input.
  await f.api(`/threads/${f.id}/verification`, { method: 'PUT', body: { verification: 'quick' } });
  await f.end();
  await f.sent('Verification level changed');
  await f.run('echo secret-first');
  await f.say('How is it going?');
  const queued = (await f.read()).sessions[0].queue.find((item) => item.source === 'user');
  assert.equal((await f.api(`/threads/${f.id}/send-now`, { method: 'POST', body: { at: queued.at } })).status, 202);
  await f.sent('How is it going?');
  await f.run('echo secret-after-send-now');
  view = await f.views();
  assert.doesNotMatch(view.text, /secret-/);
  assert.match(view.text, /public-before/);

  await f.end({ reading: { limited_until: new Date(Date.now() - 1000).toISOString() } });
  await f.sent('Continue.');
  await f.run('echo secret-after-refill');
  view = await f.views();
  assert.doesNotMatch(view.text, /secret-/);
  assert.equal((await f.read()).sessions[0].step_counts.shell, 1);

  await f.end();
  await f.say('Now the next thing');
  await f.sent('Now the next thing');
  await f.run('echo public-after');
  view = await f.views();
  assert.deepEqual(lead().steps.map((step) => step.label), ['Ran echo public-before', 'Ran echo public-after']);
  assert.match(JSON.stringify(view.agents), /public-after/);
});

test('real HTTP: private refill activity remains private while its receipt settles', async (t) => {
  const f = await liveLead(t);
  await f.end();
  await f.say('Public question');
  await f.sent('Public question');
  await f.run('echo public-before-pending-refill');
  await f.api(`/threads/${f.id}/verification`, { method: 'PUT', body: { verification: 'quick' } });
  await f.end();
  await f.sent('Verification level changed');
  const input = f.context.machine.leadInputs.get(f.lead);
  input.pendingContinue = true;
  await f.end({ reading: { limited_until: new Date(Date.now() - 1000).toISOString() } });
  await f.sent('Continue.');
  const pending = await eventually(async () => (await f.read()).sessions[0].queue.find((item) => item._lead_input?.follow_show === 'private'));
  const receipt = input.receipts.get(pending.submit_id);
  assert.equal(receipt.disposition, 'pending');
  await f.run('echo private-pending-refill');
  let view = await f.views();
  for (const key of ['full', 'list', 'agents', 'chat']) assert.doesNotMatch(JSON.stringify(view[key]), /private-pending-refill/, key);
  assert.match(view.text, /public-before-pending-refill/);
  receipt.disposition = 'accepted';
  await eventually(async () => !(await f.read()).sessions[0].queue.some((item) => item.submit_id === pending.submit_id));
  await f.run('echo private-settled-refill');
  view = await f.views();
  for (const key of ['full', 'list', 'agents', 'chat']) assert.doesNotMatch(JSON.stringify(view[key]), /private-(pending|settled)-refill/, key);
  assert.equal(f.submits().filter((text) => text.startsWith('Continue.')).length, 1);
});

test('real HTTP: restart context stays private while held and after it is sent', async (t) => {
  const f = await liveLead(t);
  await f.say('Rename the page');
  await f.end();
  const text = await f.sent('Rename the page');
  const receipt = { id: /\nid: (\S+)/.exec(text)[1], proof: /\nproof: (\S+)/.exec(text)[1] };
  assert.equal((await f.post({ kind: 'disposition', ...receipt, outcome: 'working' })).status, 202);
  await f.end();
  f.context.machine.sessions.get(f.lead).running = false;
  await f.hub.init();
  await f.hub.pollDead();
  f.context.machine.submitOk = false;
  const next = (await f.api(`/threads/${f.id}/restart`, { method: 'POST', body: {} })).body.name;
  const replacement = async () => (await f.read()).sessions.find((item) => item.name === next);
  const held = await eventually(async () => (await replacement())?.queue.find((item) => item.source === 'context'));
  assert.match(held.text, /follow_through[\s\S]*automatic_attempts_left/);
  const PRIVATE = /follow_through|automatic_attempts_left|unfinished|stub_history|recent_messages|follow_id|card_kinds|wcft-/;
  const marker = '[wc:context restart]';

  let view = await f.views();
  assert.doesNotMatch(view.text, PRIVATE);
  assert.ok(!view.text.includes(receipt.id));
  assert.deepEqual(view.thread.queues[next].map((item) => item.text), [marker]);
  assert.deepEqual(view.thread.sessions.find((item) => item.name === next).queue.map((item) => item.text), [marker]);
  assert.deepEqual(view.chat.thread.queues[next].map((item) => item.text), [marker]);

  f.context.machine.submitOk = true;
  await f.end(undefined, next);
  await eventually(async () => (await f.read()).sent.find((item) => item.source === 'context'));
  view = await f.views();
  assert.doesNotMatch(view.text, PRIVATE);
  assert.ok(!view.text.includes(receipt.id));
  for (const sent of [view.thread.sent, view.chat.thread.sent]) {
    assert.deepEqual(sent.map((item) => item.text), ['Rename the page', marker]);
  }
  const file = buildHandoffFile(await f.read(), { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' });
  assert.doesNotMatch(JSON.stringify(file), PRIVATE);
  assert.ok(file.history.some((item) => item.text === 'Rename the page'));
});

test('a restart or import context publishes only the facts that name it', () => {
  const state = { thread: 't', title: 'Personal assistant', assistant: true };
  const plain = { source: 'context', text: `[wc:context restart] Thread state:\n${JSON.stringify(state)}` };
  assert.equal(pub.publicContext(plain).text, plain.text);
  const importedText = `[wc:context import] Thread state:\n${JSON.stringify({ slug: 's', follow_through: { unfinished: [] }, by: 'assistant' })}\nPart of package P`;
  const imported = { source: 'context', text: importedText, visible_text: importedText };
  assert.equal(pub.publicContext(imported).text, '[wc:context import] Thread state:\n{"by":"assistant"}');
  assert.equal(pub.publicContext(imported).visible_text, pub.publicContext(imported).text);
  const typed = { source: 'user', text: '[wc:context restart] I typed this' };
  assert.equal(pub.publicContext(typed), typed);
  // The queue projections are safe without the HTTP serializer.
  const { publicQueues, publicSession } = require('../app/sessions.js');
  assert.equal(publicQueues({ lead: [imported] }).lead[0].text, '[wc:context import] Thread state:\n{"by":"assistant"}');
  assert.equal(publicSession({ queue: [imported] }).queue[0].text.includes('follow_through'), false);
});

test('both sent result projections suppress the private build locator', () => {
  const prefix = '[wc:from worker] result';
  const summary = ': Verified the build.';
  const text = `${prefix} [build-result-card 12345678-1234-1234-1234-123456789abc]${summary}`;
  const result = pub.publicContext({ source: 'result', text, visible_text: text });
  assert.equal(result.text, prefix + summary);
  assert.equal(result.visible_text, result.text);
});

test('public queues and sent history omit first-delivery restart state', () => {
  const { publicQueues, publicSession } = require('../app/sessions.js');
  const { projectThread } = require('../app/polling.js');
  const { serializeChatJson } = require('../app/chat-cache.js');
  for (const state of [
    { uncertain_first_message: { note: 'Check before acting', request: 'The exact saved idea' } },
    { first_message_unsent: true },
  ]) {
    const marker = '[wc:context restart]';
    const entry = { source: 'context', text: `${marker} Thread state:\n${JSON.stringify(state)}` };
    const { thread } = seeded();
    thread.sessions[0].live = true;
    thread.sessions[0].queue = [entry];
    const projected = projectThread(thread);
    assert.equal(publicQueues({ lead: [entry] }).lead[0].text, marker);
    assert.equal(publicSession(thread.sessions[0]).queue[0].text, marker);
    assert.equal(projected.sessions[0].queue[0].text, marker);
    assert.equal(pub.publicEntries([entry])[0].text, marker);
    assert.deepEqual(JSON.parse(serializeChatJson({ sent: [entry] })).sent, [{ source: 'context', text: marker }]);
  }
});

test('a special thread keeps its existing continuation payload', () => {
  const follow = require('../app/follow-through.js');
  const thread = { project_lead: true };
  const lead = { role: 'lead' };
  const entry = { source: 'app', private: true, submit_id: 'legacy' };
  assert.equal(follow.publish(thread, lead, entry, null, 'Continue.'), 'Continue.');
  assert.equal(thread.follow_publication, undefined);
});

test('private visibility covers late steps and an account switch continuation', async () => {
  const sessions = require('../app/sessions.js');
  const { Hub } = require('../app/hub.js');
  const { makeDir } = require('./helpers/server.js');
  const hub = new Hub({ stateDir: await makeDir('app-follow-steps-') });
  await hub.state.init();
  hub.call = async (machine, route, method) => {
    if (method === 'GET' && /^\/v1\/lead-input\/[^/]+$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
    return { ok: true };
  };
  await hub.save({
    id: 'steps', machine: 'hub', project: '/tmp/project', cli: 'claude', provider: 'claude', title: 'Steps', cards: [], pinned: {}, queues: {}, sent: [], delivered_ids: [], asides: [],
    sessions: [{ name: 'lead', role: 'lead', cli: 'claude', provider: 'claude', live: true, ready: true, status: 'ready', turn_ended: true, queue: [] }],
  });
  const locked = (operation) => hub.withThread('steps', async () => operation(await hub.thread('steps')));
  const event = (type, payload = {}) => locked((thread) => sessions.event(hub, { thread_id: thread.id, session: 'lead', type, ...payload }));
  const send = (text, source) => locked((thread) => sessions.enqueue(hub, thread, 'lead', text, source));
  const step = (id, startedAt = new Date().toISOString()) => event('step', { phase: 'start', step: { id, kind: 'shell', label: id, key: 'shell:x', started_at: startedAt } });
  const shown = async () => sessions.publicSession((await hub.thread('steps')).sessions[0]);

  await send('[wc:from wc-x-worker] result: private', 'result');
  const during = new Date().toISOString();
  // A machine clock behind the hub stamps a running private step before its turn.
  await step('secret-skewed-clock', new Date(Date.now() - 3600000).toISOString());
  await locked(async (thread) => { thread.sessions[0].switching = { id: 's1', to: 'default-claude', from: 'default-claude' }; await hub.save(thread); });
  await event('ready', { switch_id: 's1' });
  await event('turn-ended');
  assert.ok((await hub.thread('steps')).sent.some((item) => item.text.startsWith('[wc:context switch]')));
  await step('secret-after-switch');
  await event('turn-ended');
  await send('Public question', 'user');
  await step('secret-relayed-late', during);
  await step('public-step');
  assert.deepEqual((await shown()).steps.map((item) => item.id), ['public-step']);
  assert.equal(Object.hasOwn(await shown(), 'private_spans'), false);
});

test('durable sent projections strip trusted trailers and receipt metadata but preserve typed markers', () => {
  const thread = {};
  const sent = pub.appendTrailer(thread, 'Original words', { show: 'chat', ref: 'submit', body });
  const entries = pub.publicEntries([{ text: sent, visible_text: sent, source: 'user', _lead_input: { text: 'private reservation' }, receipt_binding: { secret: 1 }, transcript_record: { offset: 7 } }], thread);
  assert.deepEqual(entries, [{ text: 'Original words', visible_text: 'Original words', source: 'user' }]);
  const typed = 'Mine\n\n[wc:follow-through]\nref: typed';
  assert.equal(pub.publicEntries([{ text: typed }], thread)[0].text, typed);
  const serialized = require('../app/chat-cache.js').serializeChatJson({ ...thread, sent: [{ text: sent, _lead_input: { text: 'private reservation' }, transcript_record: { offset: 7 } }] });
  assert.doesNotMatch(serialized, /follow-through|private reservation|transcript_record|wcft-/);
  assert.match(serialized, /Original words/);
});

test('a middle-clipped request keeps its registered receipt and displays the durable input once', async () => {
  const { mergeDurableSentItems } = require('../app/chat-sent.js');
  for (const text of ['Save this idea', 'Long idea '.repeat(600).trim()]) {
    for (const show of ['chat', 'private', 'replies', 'input']) {
      const thread = {};
      const prompt = pub.appendTrailer(thread, text, {
        show, ref: 'request-1', compact: true, body: `id: ${record}\nproof: ${proof}\n${'private instructions '.repeat(240)}`,
      });
      const envelope = Buffer.from(`<USER_REQUEST>\n${prompt}\n</USER_REQUEST>`);
      const clipped = envelope.subarray(0, 2048) + `\n<truncated ${envelope.length - 4096} bytes>\n` + envelope.subarray(-2048);
      const raw = lines([{ type: 'USER_INPUT', content: clipped }, { type: 'PLANNER_RESPONSE', content: 'Saved.' }]);
      const evidence = pub.transcriptEvidence('agy', raw, { thread, ref: proof });
      assert.equal(evidence.seen, true);
      assert.equal(evidence.public, ['chat', 'replies'].includes(show));
      assert.equal(pub.transcriptEvidence('agy', raw.replace(proof, pub.newToken()), { thread, ref: record }).seen, false);
      assert.equal(pub.transcriptEvidence('agy', write('agy', [[prompt.replace('private instructions', 'edited'), []]]), { thread, ref: proof }).seen, false);
      const rows = await mergeDurableSentItems({}, thread, transcriptItems('agy', raw, thread, 'lead'), {}, [
        { submit_id: 'request-1', to: 'lead', source: 'user', text: prompt, at: new Date(0).toISOString() },
      ]);
      assert.deepEqual(rows.map(row => row.text).sort(), [
        ...(['chat', 'input'].includes(show) ? [text] : []), ...(evidence.public ? ['Saved.'] : []),
      ].sort());
    }
  }
});

test('an old clipped receipt can be redacted from its registered original but cannot confirm delivery', () => {
  const thread = {};
  const prompt = pub.appendTrailer(thread, 'Old input', { show: 'chat', ref: 'old', body: `id: ${record}\nproof: ${proof}\npolicy abcdef last` });
  const turns = [[prompt.replace('abcdef', '\n<truncated 6 bytes>\n'), ['Saved.']]];
  thread.sent = [{ submit_id: 'old', text: prompt }];
  assert.deepEqual(shown('agy', turns, thread), ['human:Old input', 'assistant:Saved.']);
  assert.equal(pub.transcriptEvidence('agy', write('agy', turns), { thread, ref: proof }).seen, false);
  assert.match(shown('agy', turns, { ...thread, follow_publication: {} })[0], /truncated/);
});

test('a native Claude answer needs the right session and published receipt for follow-through', () => {
  const ref = pub.newToken();
  const prompt = 'Status?\n\n[wc:follow-through]\nid: 1b4e28ba-2fa1-11d2-883f-0016d3cca427\nproof: ' + ref + '\nThis block is from the app.';
  const thread = { sessions: [{ name: 'lead', cli: 'claude', transport: 'native', cli_session_id: 'c' }] };
  const rows = WRITERS.claude([[prompt, [{ tool: 'mcp__wheelchair__wheelchair_disposition', input: { proof: ref } }, 'Ready']]]);
  delete rows[0].origin;
  Object.assign(rows[0], { entrypoint: 'sdk-cli', turnOrigin: 'sdk', rowSource: 'local',
    promptSource: 'sdk', uuid: 'input', sessionId: 'c' });
  const raw = lines(rows);
  const evidence = sessionName => pub.transcriptEvidence('claude', raw, { ref, thread, sessionName });
  assert.equal(evidence('lead').seen, false);
  pub.recordTrailer(thread, prompt, 'chat');
  assert.equal(evidence('other').seen, false);
  assert.equal(evidence('lead').public, true);
  assert.deepEqual(evidence('lead').replies.map(r => r.text), ['Ready']);
  assert.deepEqual(transcriptItems('claude', raw, thread, 'lead').map(i => i.text), ['Status?', 'Ready']);
});

function scheduledFixture(id = 'run-one') {
  const run = { run_id: id, schedule_id: 'schedule-one', submit_id: 'submit-one', title: 'Check', instruction: 'Check progress', threads: [], state: 'running', due_at: '2026-12-15T17:00:00.000Z', sent_at: '2026-12-15T18:32:00.000Z', late: true, missed: 0, quiet: false };
  const thread = { _project_schedule_runs: { [id]: run }, _project_schedules: { 'schedule-one': { zone: 'America/Los_Angeles', status: 'active', next_at: null } } };
  const { followHash, splitFollowTrailer, followUpdateHash } = require('../../connectors/hub-common');
  const raw = require('../app/project-follow-delivery.js').formatScheduleText(run, thread);
  const submitted = pub.appendTrailer(thread, raw, { show: 'private', ref: id });
  run.publication_hash = followHash(splitFollowTrailer(submitted).trailer);
  thread._follow_update_publications = { [run.submit_id]: followUpdateHash(submitted) };
  return { run, thread, submitted };
}

test('1. scheduled submissions hide input and active output on every connector, then show the reply', () => {
  for (const cli of Object.keys(WRITERS)) {
    const { run, thread, submitted } = scheduledFixture();
    const turns = [[submitted, ['Run reply']]];
    assert.deepEqual(shown(cli, turns, thread), [], cli);
    require('../app/project-schedule.js').settleInPlace(thread, run.run_id, 'finished', '2026-12-15T18:35:00.000Z');
    assert.deepEqual(shown(cli, turns, thread), ['assistant:Run reply'], cli);
  }
});

test('2. quiet scheduled submissions keep all output hidden on every connector after settlement', () => {
  for (const cli of Object.keys(WRITERS)) {
    const { run, thread, submitted } = scheduledFixture();
    run.quiet = true;
    const turns = [[submitted, ['Secret output', { tool: 'Bash', input: { command: 'secret' } }]]];
    assert.deepEqual(shown(cli, turns, thread), [], cli);
    require('../app/project-schedule.js').settleInPlace(thread, run.run_id, 'finished', '2026-12-15T18:35:00.000Z');
    assert.deepEqual(shown(cli, turns, thread), [], cli);
  }
});

test('3. interrupted, cancelled and unconfirmed runs publish their output and distinct lines', () => {
  const schedule = require('../app/project-schedule.js');
  for (const outcome of ['interrupted', 'cancelled', 'unconfirmed']) {
    const { run, thread, submitted } = scheduledFixture(outcome);
    if (outcome === 'cancelled') run.cancelled_at = '2026-12-15T18:33:00.000Z';
    schedule.settleInPlace(thread, run.run_id, outcome, '2026-12-15T18:35:00.000Z');
    assert.deepEqual(shown('claude', [[submitted, ['Partial']]], thread), ['assistant:Partial']);
    const lines = schedule.runLines(thread, Date.parse('2026-12-15T20:00:00Z'));
    assert.ok(lines.some(line => line.id === `${outcome}:${outcome === 'interrupted' ? 'stopped' : outcome === 'unconfirmed' ? 'unconfirmed' : 'sent'}`));
    assert.equal(lines.at(-1).at, outcome === 'cancelled' ? run.sent_at : run.settled_at);
  }
});

test('5. widening refuses another update trailer and every visibility other than private', () => {
  const { run, thread } = scheduledFixture();
  const { followHash, splitFollowTrailer } = require('../../connectors/hub-common');
  const other = pub.appendTrailer(thread, '[wc:follow-update other]', { show: 'private', ref: 'other' });
  const hash = followHash(splitFollowTrailer(other).trailer);
  const original = run.publication_hash;
  run.publication_hash = hash;
  assert.equal(pub.publishRunReplies(thread, run), false);
  assert.equal(thread.follow_publication[hash], 'private');
  run.publication_hash = original;
  for (const value of ['chat', 'input', 'replies']) {
    thread.follow_publication[original] = value;
    assert.equal(pub.publishRunReplies(thread, run), false);
    assert.equal(thread.follow_publication[original], value);
  }
  thread.follow_publication[original] = 'private';
  assert.equal(pub.publishRunReplies(thread, { ...run }), false);
  assert.equal(pub.publishRunReplies(thread, run), true);
});

test('6. run lines format times, lateness, repeats and outcomes in the schedule zone', () => {
  const schedule = require('../app/project-schedule.js');
  const { run, thread } = scheduledFixture();
  const now = Date.parse('2026-12-15T20:00:00Z');
  assert.equal(schedule.runLines(thread, now)[0].detail, 'Today at 10:32 AM, late (due 9:00 AM)');
  run.due_at = '2026-12-14T17:00:00.000Z';
  assert.equal(schedule.runLines(thread, now)[0].detail, 'Today at 10:32 AM, late (due Mon, Dec 14, 9:00 AM)');
  run.due_at = '2026-12-15T17:00:00.000Z';
  run.missed = 1;
  assert.match(schedule.runLines(thread, now)[0].detail, /1 repeat missed$/);
  run.missed = 2;
  assert.match(schedule.runLines(thread, now)[0].detail, /2 repeats missed$/);
  run.late = false; run.missed = 0; run.state = 'settled'; run.quiet = true;
  assert.equal(schedule.runLines(thread, now)[0].detail, 'Today at 10:32 AM, nothing new');
  run.quiet = false; run.outcome = 'cancelled';
  assert.match(schedule.runLines(thread, now)[0].detail, /cancelled$/);
  run.outcome = 'interrupted'; run.settled_at = '2026-12-15T18:35:00.000Z';
  assert.equal(schedule.runLines(thread, now)[1].detail, 'stopped before it finished');
  run.outcome = 'unconfirmed';
  assert.equal(schedule.runLines(thread, now)[0].detail, "couldn't confirm it ran; not repeated");
  run.outcome = 'finished';
  assert.match(schedule.runLines(thread, Date.parse('2026-12-16T20:00:00Z'))[0].detail, /^Tue, Dec 15, 10:32 AM$/);
});

test('native Claude steers start public turns without inheriting private replies', () => {
  const thread = { sessions: [{ name: 'lead', cli: 'claude', transport: 'native', cli_session_id: 'session' }] };
  const row = (prompt) => ({ type: 'attachment', entrypoint: 'sdk-cli', sessionId: 'session', isSidechain: false, attachment: { type: 'queued_command', commandMode: 'prompt', hostsOwnTurn: true, delivery_id: 'delivery', prompt } });
  const reply = text => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
  const privateStart = { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: '[wc:from worker] secret' } };
  const prompt = pub.appendTrailer(thread, 'Status?', { show: 'chat', ref: 'steer' });
  const rows = [privateStart, row(prompt), reply('Ready')];
  assert.deepEqual(transcriptItems('claude', lines(rows), thread, 'lead').map(i => i.text), ['Status?', 'Ready']);
  const state = require('../../connectors/claude/hub').createChatState();
  require('../../connectors/claude/hub').appendChat(state, lines(rows), 0, thread, 'lead');
  assert.equal(state.turns[1].steered, true);
  for (const change of [r => delete r.attachment.hostsOwnTurn, r => delete r.attachment.delivery_id, r => { r.sessionId = 'other'; }]) {
    const bad = row(prompt); change(bad);
    const state = require('../../connectors/claude/hub').createChatState();
    require('../../connectors/claude/hub').appendChat(state, lines([privateStart, bad, reply('Hidden')]), 0, thread, 'lead');
    assert.equal(state.turns.length, 1);
  }
  for (const show of ['input', 'private']) {
    const hidden = pub.appendTrailer(thread, 'Hidden input', { show, ref: show });
    assert.ok(!transcriptItems('claude', lines([privateStart, row(hidden), reply('Hidden reply')]), thread, 'lead').some(i => i.text === 'Hidden reply'));
  }
  assert.deepEqual(transcriptItems('claude', lines([privateStart, row('Project status?'), reply('Working')]), thread, 'lead').map(i => i.text), ['Project status?', 'Working']);
});

test('steered publication and reply-due result filtering', () => {
  assert.equal(pub.inputShow({ midTurn: true, turnVisibility: 'private', steeredTurns: true }), 'chat');
  assert.equal(pub.inputShow({ midTurn: true, turnVisibility: 'private' }), 'input');
  assert.equal(pub.inputShow({ midTurn: true, turnVisibility: 'public' }), 'chat');
  const rows = transcriptItems('claude', write('claude', [['Go', [{ tool: 'Bash', input: { command: 'status' }, result: 'Status OK\n\n[wc:reply-due] Answer now.' }]]]), {}, 'lead');
  assert.match(JSON.stringify(rows), /Status OK/);
  assert.doesNotMatch(JSON.stringify(rows), /reply-due/);
  const ownItem = transcriptItems('claude', write('claude', [['Go', [{ tool: 'Bash', input: { command: 'status' }, result: [{ type: 'text', text: 'Status OK' }, { type: 'text', text: '[wc:reply-due] Answer now.' }] }]]]), {}, 'lead');
  assert.match(JSON.stringify(ownItem), /Status OK/);
  assert.doesNotMatch(JSON.stringify(ownItem), /reply-due/);
  const plain = transcriptItems('claude', write('claude', [['Go', [{ tool: 'Bash', input: { command: 'status' }, result: 'Status OK' }]]]), {}, 'lead');
  assert.match(JSON.stringify(plain), /Status OK/);
});

test('publication respects connector and transport for mid-turn input', () => {
  const follow = require('../app/follow-through');
  const thread = {};
  const entry = { source: 'user', text: 'Status?' };
  const target = { role: 'lead', cli: 'claude', transport: 'native', turn_visibility: 'private' };
  assert.equal(follow.publication(thread, target, entry, { midTurn: true }), 'chat');
  target.cli = 'codex';
  assert.equal(follow.publication(thread, target, entry, { midTurn: true }), 'input');
  target.turn_visibility = 'public';
  assert.equal(follow.publication(thread, target, entry, { midTurn: true }), 'chat');
  target.cli = 'claude'; target.transport = 'terminal'; target.turn_visibility = 'private';
  assert.equal(follow.publication(thread, target, entry, { midTurn: true }), 'input');
});
