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
