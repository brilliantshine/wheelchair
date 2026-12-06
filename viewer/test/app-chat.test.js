'use strict';

const { makeTemp } = require('../../test-support/run-dir');

const assert = require('node:assert/strict');
const test = require('node:test');
const { transcriptItems } = require('../app/hub.js');
const { lastAssistantText } = require('../app/chat.js');
const { readFileSync } = require('node:fs');
const path = require('node:path');

function lines(rows) {
  return rows.map((row) => JSON.stringify(row)).join('\n');
}

test('renders Antigravity fixture turns, tools, timestamps and report', () => {
  const raw = readFileSync(path.join(__dirname, '../../machine/test/fixtures/agy/transcript-tools.jsonl'), 'utf8');
  const rows = raw.trim().split('\n').map(JSON.parse);
  const items = transcriptItems('agy', raw, {}, 'wc-x-lead');
  assert.deepEqual(items.map((item) => item.type), ['human', 'tool', 'tool', 'assistant', 'human', 'assistant']);
  assert.equal(items[0].text, 'Create a file named x.txt containing hi, then run `ls` and tell me what you saw.');
  assert.equal(items[1].text, 'write_file');
  assert.match(items[1].detail, /Created file\./);
  assert.doesNotMatch(items[1].detail, /Created At:/);
  assert.equal(items[2].text, 'run_command');
  assert.match(items[2].detail, /x\.txt/);
  assert.match(items[3].text, /^I created/);
  assert.equal(items[4].text, 'Reply with the word done.');
  assert.equal(items[5].text, 'done');
  assert.deepEqual(items.map((item) => item.at), [2, 3, 5, 7, 8, 9].map((i) => rows[i].created_at));
  assert.deepEqual([items[3].id, items[5].id], ['wc-x-lead#1', 'wc-x-lead#2']);
  assert.equal(lastAssistantText('agy', raw), 'done');
  assert.equal(lastAssistantText('agy', ''), '');
});

test('renders the single-turn Antigravity fixture', () => {
  const raw = readFileSync(path.join(__dirname, '../../machine/test/fixtures/agy/transcript.jsonl'), 'utf8');
  assert.deepEqual(transcriptItems('agy', raw, {}).map((item) => item.text), ['reply with the word ok', 'ok']);
});

test('skips unknown Antigravity rows and folds queued tool results in order', () => {
  const raw = lines([
    { type: 'USER_INPUT', content: ' <pasted_content id="1">Hello</pasted_content id="1"> ' },
    { type: 'PLANNER_RESPONSE', content: 'Working', tool_calls: [{ name: 'one', args: 'a' }, { args: 'b' }] },
    { type: 'UNKNOWN' },
    { type: 'GENERIC', content: 'Created At: today\nCompleted At: today\nfirst' },
    { type: 'GENERIC', content: 'second' },
  ]);
  const items = transcriptItems('agy', raw, {});
  assert.deepEqual(items.map((item) => item.text), ['Hello', 'Working', 'one', 'tool call']);
  assert.equal(items[2].detail, 'Input:\na\n\nResult:\nfirst');
  assert.equal(items[3].detail, 'Input:\nb\n\nResult:\nsecond');
});

test('reports unreadable nonempty Antigravity transcripts', () => {
  const notice = [{ type: 'notice', text: "Couldn't read this Antigravity transcript", at: new Date(0).toISOString() }];
  for (const raw of ['junk\nnot json', lines([{ type: 'UNKNOWN' }, { type: 'OTHER' }])]) {
    assert.deepEqual(transcriptItems('agy', raw, {}), notice);
  }
  assert.deepEqual(transcriptItems('agy', '  \n', {}), []);
});

test('renders a Claude human turn after unwrapping pasted content', () => {
  const transcript = lines([
    {
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content: '\n<pasted_content id="1">Hello</pasted_content id="1">\n' },
    },
    {
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Hi there.' }] },
    },
  ]);
  assert.deepEqual(transcriptItems('claude', transcript, {}).map((item) => item.text), [
    'Hello',
    'Hi there.',
  ]);
});

test('renders a Claude message sent mid-turn as a the user bubble, and skips task notices', () => {
  const transcript = lines([
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-14T10:00:00.000Z', message: { role: 'user', content: 'Start' } },
    { type: 'assistant', timestamp: '2026-11-14T10:00:01.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Working.' }] } },
    { type: 'attachment', timestamp: '2026-11-14T10:00:02.000Z', attachment: { type: 'queued_command', prompt: 'Also this', commandMode: 'prompt', origin: { kind: 'human' } } },
    { type: 'attachment', timestamp: '2026-11-14T10:00:03.000Z', attachment: { type: 'queued_command', prompt: '<task-notification>x</task-notification>', commandMode: 'task-notification', origin: { kind: 'task-notification' } } },
    { type: 'assistant', timestamp: '2026-11-14T10:00:04.000Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Got it.' }] } },
  ]);
  const items = transcriptItems('claude', transcript, {});
  assert.deepEqual(items.map((item) => [item.type, item.text]), [
    ['human', 'Start'], ['assistant', 'Working.'], ['human', 'Also this'], ['assistant', 'Got it.'],
  ]);
  assert.equal(items[2].at, '2026-11-14T10:00:02.000Z');
});

test('hides a Claude role turn and its reply', () => {
  const transcript = lines([
    {
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content: '[wc:role] lead instructions' },
    },
    {
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Hidden reply.' }] },
    },
  ]);
  assert.deepEqual(transcriptItems('claude', transcript, {}), []);
});

test('replaces a stub context marker and keeps its lead reply', () => {
  const transcript = lines([
    {
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content: '[wc:context stub] prior summary' },
    },
    {
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text: 'I have started.' }] },
    },
  ]);
  const items = transcriptItems('claude', transcript, { parent: 'parent-id', parent_title: 'Parent feature' });
  assert.deepEqual(items.map((item) => item.text), ['Started from Parent feature', 'I have started.']);
});

test('hides a switch marker with no line of its own and keeps the reply', () => {
  const transcript = lines([
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: '[wc:context switch] moved accounts, carry on' } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Carrying on.' }] } },
  ]);
  const items = transcriptItems('claude', transcript, {});
  assert.deepEqual(items.map((item) => [item.type, item.text]), [['assistant', 'Carrying on.']]);
});

test('replaces a restart context marker and keeps its lead reply', () => {
  const transcript = lines([
    {
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content: '[wc:context restart] saved state' },
    },
    {
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Back at work.' }] },
    },
  ]);
  assert.deepEqual(transcriptItems('claude', transcript, {}).map((item) => item.text), [
    'Lead restarted',
    'Back at work.',
  ]);
});

test('renders a card press as a short the user bubble', () => {
  const transcript = lines([
    {
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content: '[card card-1] picked: Start building' },
    },
  ]);
  const item = transcriptItems('claude', transcript, {})[0];
  assert.equal(item.type, 'human');
  assert.equal(item.text, 'Picked Start building');
  assert.equal(item.card, true);
  assert.match(item.at, /^\d{4}-\d{2}-\d{2}T/);
});

test('collapses a Claude tool call to one chat item', () => {
  const transcript = lines([
    {
      type: 'user',
      origin: { kind: 'human' },
      message: { role: 'user', content: 'Run the check.' },
    },
    {
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', name: 'Bash' }],
      },
    },
  ]);
  const items = transcriptItems('claude', transcript, {});
  assert.equal(items.at(-1).type, 'tool');
  assert.equal(items.at(-1).text, 'Bash');
  assert.match(items.at(-1).at, /^\d{4}-\d{2}-\d{2}T/);
});

test('ignores Codex injected entries before turn_context', () => {
  const transcript = lines([
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: '# AGENTS.md injected instructions' }],
      },
    },
    { type: 'turn_context', payload: {} },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Visible Codex message.' }],
      },
    },
  ]);
  assert.deepEqual(transcriptItems('codex', transcript, {}).map((item) => item.text), [
    'Visible Codex message.',
  ]);
});

test('does not let Codex task_started open a human turn before turn_context', () => {
  const transcript = lines([
    { type: 'event_msg', payload: { type: 'task_started' } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Injected before context.' }] } },
    { type: 'turn_context', payload: {} },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Actual human turn.' }] } },
  ]);
  assert.deepEqual(transcriptItems('codex', transcript, {}).map((item) => item.text), ['Actual human turn.']);
});

test('requires a fresh Codex turn_context for each turn', () => {
  const user = (text) => ({
    type: 'response_item',
    payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
  });
  const transcript = lines([
    { type: 'event_msg', payload: { type: 'task_started' } },
    user('first injected before context'),
    { type: 'turn_context', payload: {} },
    user('First real human message.'),
    // This rollout lacks task_started. Its first user entry still opens a new turn.
    user('second injected before context'),
    { type: 'turn_context', payload: {} },
    user('Second real human message.'),
  ]);
  assert.deepEqual(transcriptItems('codex', transcript, {}).map((item) => item.text), [
    'First real human message.',
    'Second real human message.',
  ]);
});

test('collapses a Codex function call to one chat item', () => {
  const transcript = lines([
    { type: 'turn_context', payload: {} },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: 'Use a tool.' }],
      },
    },
    {
      type: 'response_item',
      payload: { type: 'function_call', name: 'shell' },
    },
  ]);
  const item = transcriptItems('codex', transcript, {}).at(-1);
  assert.equal(item.type, 'tool');
  assert.equal(item.text, 'shell');
  assert.match(item.at, /^\d{4}-\d{2}-\d{2}T/);
});

test('uses each transcript line timestamp for chat items', () => {
  const transcript = lines([
    {
      type: 'user', timestamp: '2026-11-14T10:00:00.000Z', origin: { kind: 'human' },
      message: { role: 'user', content: 'Timestamped request.' },
    },
    {
      type: 'assistant', timestamp: '2026-11-14T10:00:02.000Z',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Timestamped response.' }] },
    },
  ]);
  assert.deepEqual(transcriptItems('claude', transcript, {}).map((item) => item.at), [
    '2026-11-14T10:00:00.000Z',
    '2026-11-14T10:00:02.000Z',
  ]);
});

test('a line without a timestamp takes the previous one, and Claude echoes are not repeated', () => {
  const transcript = lines([
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-14T10:00:00.000Z', message: { role: 'user', content: 'Go' } },
    { type: 'assistant', timestamp: '2026-11-14T10:00:05.000Z', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash' }] } },
    { type: 'progress', message: { role: 'assistant', content: [{ type: 'tool_use' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } },
  ]);
  const items = transcriptItems('claude', transcript, {});
  assert.deepEqual(items.map((item) => item.text), ['Go', 'Bash', 'Done.']);
  assert.equal(items.at(-1).at, '2026-11-14T10:00:05.000Z');
});

test('folds a Claude tool result into its call, cut at 2000 characters', () => {
  const transcript = lines([
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Run it.' } },
    {
      type: 'assistant',
      message: { role: 'assistant', content: [
        { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls /tmp' } },
        { type: 'tool_use', id: 'toolu_2', name: 'Read', input: { file_path: '/a' } },
      ] },
    },
    {
      type: 'user',
      message: { role: 'user', content: [
        { type: 'tool_result', tool_use_id: 'toolu_2', content: 'x'.repeat(2500) },
        { type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'file-one' }] },
      ] },
    },
  ]);
  const items = transcriptItems('claude', transcript, {}).filter((item) => item.type === 'tool');
  assert.equal(items.length, 2);
  assert.match(items[0].detail, /"command": "ls \/tmp"/);
  assert.match(items[0].detail, /Result:\nfile-one$/);
  assert.match(items[1].detail, /\[cut: 500 more characters\]$/);
  assert.ok(!items[1].detail.includes('x'.repeat(2001)));
});

test('folds a Codex function_call_output into its call', () => {
  const transcript = lines([
    { type: 'turn_context', payload: {} },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Go.' }] } },
    { type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'call_1', arguments: '{"cmd":"pwd"}' } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'call_1', output: '/work' } },
  ]);
  const items = transcriptItems('codex', transcript, {}).filter((item) => item.type === 'tool');
  assert.equal(items.length, 1);
  assert.equal(items[0].detail, 'Input:\n{"cmd":"pwd"}\n\nResult:\n/work');
});

test('GET /threads/:id/graph reads an archived thread graph from its branch, and nothing else', async () => {
  const { execFileSync } = require('node:child_process');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { api, close, setup, thread } = require('./helpers/app.js');
  const repo = await makeTemp('wc-graph-');
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('init', '-q', '-b', 'main');
  await fs.mkdir(path.join(repo, 'docs/plans/demo/graphs'), { recursive: true });
  await fs.writeFile(path.join(repo, 'docs/plans/demo/graphs/flow.json'), '{"nodes":[{"id":"a"}]}');
  await fs.writeFile(path.join(repo, 'docs/plans/demo/secret.json'), '{"no":true}');
  git('add', '.');
  git('commit', '-q', '-m', 'graph');
  git('branch', 'wc/demo');
  const context = await setup();
  try {
    const made = await thread(context, { project: repo });
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    Object.assign(stored, { branch: 'wc/demo', slug: 'demo' });
    await fs.writeFile(file, JSON.stringify(stored));
    const route = (name) => `/threads/${made.id}/graph?file=${encodeURIComponent(name)}`;
    assert.equal((await api(context, route('flow.json'))).status, 404, 'a live thread has a worktree instead');
    stored.archived = true;
    await fs.writeFile(file, JSON.stringify(stored));
    const good = await api(context, route('flow.json'));
    assert.equal(good.status, 200);
    assert.deepEqual(good.body, { nodes: [{ id: 'a' }] });
    for (const bad of ['../secret.json', 'graphs/../secret.json', 'flow.md', 'missing.json', '..']) {
      assert.equal((await api(context, route(bad))).status, 404, bad);
    }
  } finally {
    await close(context);
  }
});

test('a failed transcript read keeps the last copy for the chat, not for a report', async () => {
  const { sessionTranscript, sessionChatItems } = require('../app/chat.js');
  let fail = false; const routes = [];
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'hello' } }]);
  const hub = { call: async (_, route) => { routes.push(route); if (fail) throw new Error('machine timeout'); return { data: raw, gen: 'g', end: 8 }; } };
  const thread = { machine: 'm' }; const session = { name: 'wc-t-lead', cli: 'claude' };
  const first = await sessionChatItems(hub, thread, session);
  fail = true;
  assert.strictEqual(await sessionChatItems(hub, thread, session), first);
  assert.equal(await sessionTranscript(hub, thread, session), '');
  assert.equal(routes.at(-1), '/v1/sessions/wc-t-lead/transcript');
});

test('stamped chat polls share parsed items and invalidate them when parser context changes', async () => {
  const chat = require('../app/chat.js');
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: '[wc:context stub]' } }]);
  const thread = { id: 't', machine: 'm', parent: 'parent-id', parent_title: 'First', sessions: [{ name: 'lead', role: 'lead', cli: 'claude' }], cards: [], pinned: {}, queues: {} };
  const routes = [];
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null }, call: async (_, route) => { routes.push(route); return route.includes('?') ? { unchanged: true, gen: 'g', end: 4 } : { data: raw, gen: 'g', end: 4 }; } };
  const original = chat.transcriptItems; let parses = 0;
  chat.transcriptItems = (...args) => { parses++; return original(...args); };
  try {
    const first = await chat.chat(hub, 't');
    const second = await chat.chat(hub, 't');
    assert.deepEqual(second, first);
    assert.equal(parses, 1);
    assert.equal(routes[1], '/v1/sessions/lead/transcript?known=g%3A4');
    const entry = hub.transcripts.get('m/lead');
    assert.deepEqual(Object.keys(entry).sort(), ['end', 'gen', 'hash', 'lastRead', 'parsed', 'parsedKey', 'thread'].sort());
    assert.equal(Object.hasOwn(entry, 'text'), false);
    thread.parent_title = 'Second';
    assert.equal((await chat.chat(hub, 't')).items[0].text, 'Started from Second');
    assert.equal(routes[2], '/v1/sessions/lead/transcript');
    assert.equal(parses, 2);
    thread.parent_title = 'Third';
    hub.call = async () => { throw new Error('timeout'); };
    assert.strictEqual(await chat.sessionChatItems(hub, thread, thread.sessions[0]), hub.transcripts.get('m/lead').parsed);
  } finally { chat.transcriptItems = original; }
});

test('old machines, missing entries, empty replies and failures follow transcript fallback rules', async () => {
  const chat = require('../app/chat.js');
  const routes = []; let reply = { data: 'old' }; let parses = 0;
  const original = chat.transcriptItems;
  chat.transcriptItems = (...args) => { parses++; return original(...args); };
  const hub = { call: async (_, route) => { routes.push(route); if (reply instanceof Error) throw reply; return reply; } };
  const thread = { id: 't', machine: 'm' }, session = { name: 'lead', cli: 'claude' };
  try {
    const first = await chat.sessionChatItems(hub, thread, session);
    assert.strictEqual(await chat.sessionChatItems(hub, thread, session), first);
    assert.equal(parses, 1);
    assert.equal(routes[1], '/v1/sessions/lead/transcript');
    hub.transcripts.get('m/lead').gen = 'g'; hub.transcripts.get('m/lead').end = 3;
    hub.call = async (_, route) => { routes.push(route); if (route.includes('?')) { hub.transcripts.delete('m/lead'); return { unchanged: true, gen: 'g', end: 3 }; } return { data: 'whole', gen: 'h', end: 5 }; };
    const before = routes.length;
    const whole = await chat.sessionChatItems(hub, thread, session);
    assert.deepEqual(routes.slice(before), ['/v1/sessions/lead/transcript?known=g%3A3', '/v1/sessions/lead/transcript']);
    assert.equal(parses, 2);
    hub.call = async () => ({ data: '' });
    assert.strictEqual(await chat.sessionChatItems(hub, thread, session), whole);
    hub.call = async () => { throw new Error('timeout'); };
    assert.strictEqual(await chat.sessionChatItems(hub, thread, session), whole);
    hub.transcripts.clear();
    assert.deepEqual(await chat.sessionChatItems(hub, thread, session), []);
    assert.match((await chat.sessionChatItems(hub, thread, { ...session, cli: 'unknown' }))[0].text, /no transcript reader/);
  } finally { chat.transcriptItems = original; }
});

test('idle transcript pruning protects queued and active chat operations', async () => {
  const { Hub } = require('../app/hub.js');
  let now = 0; const hub = new Hub({ codeVersion: '', now: () => now });
  hub.transcripts.set('m/lead', { text: 'text', lastRead: 0, thread: 't' });
  now = 600_001;
  let release; const gate = new Promise((resolve) => { release = resolve; });
  const lock = hub.withThread('t', () => gate);
  const pending = hub.withChatThread('t', async () => {});
  hub.pruneTranscripts(); assert.equal(hub.transcripts.size, 1);
  release(); await lock; await pending;
  hub.pruneTranscripts(); assert.equal(hub.transcripts.size, 0);
});

// "Talked with" lines: peer_log folds into `peer` items, the import cutoff applies before folding.
test('peer_log becomes folded peer items interleaved by time, without message text', async () => {
  const chat = require('../app/chat.js');
  const raw = lines([
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-03-01T09:10:00Z', message: { content: 'early' } },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-03-01T12:00:00Z', message: { content: '[wc:from wc-x-lead] hidden peer text' } },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-03-01T14:00:00Z', message: { content: 'late' } },
  ]);
  const e = (at, thread, direction, extra = {}) => ({ at, thread, title: `T-${thread}`, session: 's', direction, text: direction === 'limit' ? '' : 'SECRET TEXT', ...extra });
  const thread = {
    id: 't', machine: 'm', sessions: [{ name: 'lead', role: 'lead', cli: 'claude' }], cards: [], pinned: {}, queues: {},
    imported: { at: '2026-03-01T09:00:00Z' },
    peer_log: [
      e('2026-03-01T08:59:00Z', 'a', 'sent'), // before the cutoff and within 30 minutes of the next: dropped before folding, so it neither joins nor starts the item
      e('2026-03-01T09:20:00Z', 'a', 'sent'),
      e('2026-03-01T09:45:00Z', 'a', 'received', { title: 'A renamed' }),
      e('2026-03-01T10:10:00Z', 'a', 'sent', { title: 'A latest' }), // 25 minutes after the previous entry: same item; its title is the item's title
      e('2026-03-01T11:00:00Z', 'a', 'sent'), // 50 minutes gap: a new item
      e('2026-03-01T10:20:00Z', 'b', 'received'),
      e('2026-03-01T13:00:00Z', 'a', 'limit'),
    ],
  };
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null }, call: async () => ({ data: raw, gen: 'g', end: 1 }) };
  const { items } = await chat.chat(hub, 't');
  assert.deepEqual(items.map((item) => item.type === 'peer' ? ['peer', item.thread, item.count ?? null, item.limit ?? null] : [item.type, item.text]), [
    ['human', 'early'], ['peer', 'a', 3, null], ['peer', 'b', 1, null], ['peer', 'a', 1, null], ['peer', 'a', null, true], ['human', 'late'],
  ]);
  assert.deepEqual(items[1], { type: 'peer', at: '2026-03-01T09:20:00Z', last_at: '2026-03-01T10:10:00Z', thread: 'a', title: 'A latest', count: 3 });
  assert.equal(items[3].last_at, '2026-03-01T11:00:00Z');
  assert.equal(items[1].title, 'A latest');
  assert.doesNotMatch(JSON.stringify(items), /SECRET TEXT|hidden peer text/);
  // A thread with no peer_log yields no peer items.
  delete thread.peer_log;
  assert.equal((await chat.chat(hub, 't')).items.some((item) => item.type === 'peer'), false);
});

// A second event folded into an existing line moves its newest time, not its place.
test('a successive peer event keeps the folded line in place and advances last_at', async () => {
  const chat = require('../app/chat.js');
  const raw = lines([
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-03-01T09:00:00Z', message: { content: 'before' } },
    { type: 'user', origin: { kind: 'human' }, timestamp: '2026-03-01T09:30:00Z', message: { content: 'after the first peer event' } },
  ]);
  const e = (at, direction = 'sent') => ({ at, thread: 'a', title: 'A', session: 's', direction });
  const thread = { id: 't', machine: 'm', sessions: [{ name: 'lead', role: 'lead', cli: 'claude' }], cards: [], pinned: {}, queues: {}, peer_log: [e('2026-03-01T09:10:00Z')] };
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null }, call: async () => ({ data: raw, gen: 'g', end: 1 }) };
  const shape = async () => (await chat.chat(hub, 't')).items.map((item) => item.type === 'peer' ? ['peer', item.at, item.last_at, item.count] : [item.type, item.text]);
  assert.deepEqual(await shape(), [['human', 'before'], ['peer', '2026-03-01T09:10:00Z', '2026-03-01T09:10:00Z', 1], ['human', 'after the first peer event']]);
  thread.peer_log.push(e('2026-03-01T09:40:00Z', 'received'));   // after the later human message, within 30 minutes of the first event
  assert.deepEqual(await shape(), [['human', 'before'], ['peer', '2026-03-01T09:10:00Z', '2026-03-01T09:40:00Z', 2], ['human', 'after the first peer event']]);
  thread.peer_log.push(e('2026-03-01T10:30:00Z'));   // more than 30 minutes later: its own line
  assert.deepEqual((await shape()).filter((row) => row[0] === 'peer').map((row) => row.slice(1)), [['2026-03-01T09:10:00Z', '2026-03-01T09:40:00Z', 2], ['2026-03-01T10:30:00Z', '2026-03-01T10:30:00Z', 1]]);
});

// "queued" counts only messages a live or pending lead will still take; held cross-thread messages for a stopped lead are not counted.
test('queued leaves out held peer messages for a stopped lead', async () => {
  const chat = require('../app/chat.js');
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, timestamp: '2026-03-01T09:10:00Z', message: { content: 'hi' } }]);
  const thread = {
    id: 't', machine: 'm', cards: [], pinned: {},
    sessions: [
      { name: 'lead-old', role: 'lead', cli: 'claude', live: false, status: 'ended' },
      { name: 'lead-new', role: 'lead', cli: 'claude', live: true, status: 'running' },
    ],
    queues: {
      'lead-old': [{ text: 'x', source: 'session', peer: { thread: 'o', title: 'O', session: 's' } }, { text: 'y', source: 'user' }],
      'lead-new': [{ text: 'z', source: 'session', peer: { thread: 'o', title: 'O', session: 's' } }],
    },
  };
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null }, call: async () => ({ data: raw, gen: 'g', end: 1 }) };
  assert.equal((await chat.chat(hub, 't')).queued, 2);
});

// "queued" is the note under the lead's composer: messages left for a stopped worker or sub-lead are not counted.
test('queued leaves out messages waiting for other agents in the thread', async () => {
  const chat = require('../app/chat.js');
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, timestamp: '2026-03-01T09:10:00Z', message: { content: 'hi' } }]);
  const thread = {
    id: 't', machine: 'm', cards: [], pinned: {},
    sessions: [
      { name: 'lead', role: 'lead', cli: 'claude', live: true, status: 'running' },
      { name: 'sub', role: 'sub-lead', cli: 'claude', live: false, status: 'ended' },
      { name: 'w1', role: 'worker', cli: 'claude', live: false, status: 'stopped' },
    ],
    queues: { lead: [], sub: [{ text: 'a', source: 'session' }], w1: [{ text: 'b', source: 'session' }] },
  };
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null }, call: async () => ({ data: raw, gen: 'g', end: 1 }) };
  assert.equal((await chat.chat(hub, 't')).queued, 0);
  thread.queues.lead = [{ text: 'mine', source: 'user' }];
  assert.equal((await chat.chat(hub, 't')).queued, 1);
});

test('stub markers distinguish a parent from a saved idea', () => {
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: '[wc:context stub] text' } }]);
  assert.equal(transcriptItems('claude', raw, { parent: 'p' })[0].text, 'Started from parent thread');
  assert.equal(transcriptItems('claude', raw, {})[0].text, 'Started from a saved idea');
});

test('omits silent Antigravity compaction turns', () => {
  const raw = [
    { type: 'USER_INPUT', content: '<USER_REQUEST>hello</USER_REQUEST>' },
    { type: 'PLANNER_RESPONSE', content: 'hello back' },
    { type: 'USER_INPUT', content: '<USER_REQUEST>  /compact  </USER_REQUEST>' },
    { type: 'USER_INPUT', content: '<USER_REQUEST>/compact</USER_REQUEST>' },
    { type: 'PLANNER_RESPONSE', content: 'compacted' },
  ].map(row => JSON.stringify(row)).join('\n');
  assert.deepEqual(transcriptItems('agy', raw, {}).map(item => item.text), ['hello', 'hello back', '/compact', 'compacted']);
});

test('chat exposes board placement and tolerates a deleted project', async t => {
  const { api, close, setup } = require('./helpers/app.js');
  const fs = require('node:fs/promises');
  const { emptyThread } = require('../app/threads.js');
  const c = await setup(); t.after(() => close(c));
  const seed = async fields => {
    const record = { ...emptyThread({ machine: 'hub', project: '/tmp/project' }), ...fields };
    await fs.mkdir(path.join(c.state, 'threads'), { recursive: true });
    await fs.writeFile(path.join(c.state, 'threads', record.id + '.json'), JSON.stringify(record));
    return record;
  };
  const normal = await seed({ id: 'board-chat' });
  const group = await api(c, '/boards/groups', { method: 'POST', body: { project: '/tmp/project', name: 'Topic' } });
  assert.equal(group.status, 201);
  await api(c, '/boards/items/' + normal.id, { method: 'PUT', body: { project: '/tmp/project', group: group.body.group.id } });
  const result = await api(c, '/threads/' + normal.id + '/chat');
  assert.equal(result.status, 200); assert.ok(result.body.thread);
  assert.deepEqual(result.body.thread.board, { group: group.body.group.id, group_explicit: true, groups: [group.body.group] });
  assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } })).status, 200);
  const special = (await api(c, '/assistant')).body.thread;
  const specialResult = await api(c, '/threads/' + special + '/chat');
  assert.equal(specialResult.status, 200); assert.ok(specialResult.body.thread); assert.equal(Object.hasOwn(specialResult.body.thread, 'board'), false);
  const deleted = await seed({ id: 'deleted-chat', project: 'missing-project', multi_repo: { name: 'Missing', primary: 'a', repos: [{ alias: 'a', path: '/missing' }] } });
  const missing = await api(c, '/threads/' + deleted.id + '/chat');
  assert.equal(missing.status, 200); assert.deepEqual(missing.body.thread.board, { groups: [], group: null, group_explicit: false });
});

test('project lead auto-group turns and queued app requests stay hidden in all wake modes', async () => {
  const chat = require('../app/chat.js');
  for (const mode of ['live', 'first-start', 'silent-restart']) {
    const raw = lines([
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: '[wc:from app] Saved idea id' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'I grouped it' }] } },
    ]);
    const lead = { name: 'lead', role: 'lead', cli: 'claude', live: true, queue: [{ source: 'app', auto_group: true, text: '[wc:from app] queued' }] };
    const thread = { id: mode, machine: 'm', project_lead: true, title: 'project lead', sessions: [lead], cards: [], pinned: {}, queues: { lead: lead.queue } };
    const hub = { readSnapshot: async () => thread, state: { settings: async () => null }, call: async () => ({ data: raw }) };
    const result = await chat.chat(hub, mode);
    assert.deepEqual(result.items, [], mode); assert.equal(result.queued, 0, mode);
  }
});

test('lead transcripts are fetched concurrently and retain session order', async () => {
  const chat = require('../app/chat.js');
  const thread = { id: 't', machine: 'm', sessions: ['first', 'second'].map(name => ({ name, role: 'lead', cli: 'claude' })), cards: [], pinned: {}, queues: {} };
  let release, both; const gate = new Promise(r => { release = r; }); const entered = new Promise(r => { both = r; }); const seen = [];
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null }, call: async (_, route) => { const name = route.includes('first') ? 'first' : 'second'; seen.push(name); if (seen.length === 2) both(); await gate; return { data: lines([{ type: 'user', origin: { kind: 'human' }, message: { content: name } }]) }; } };
  const pending = chat.chat(hub, 't');
  try { await Promise.race([entered, new Promise((_, reject) => setTimeout(() => reject(new Error('reads were sequential')), 1000))]); }
  finally { release(); }
  assert.deepEqual((await pending).items.map(item => item.text), ['first', 'second']);
});

test('ended transcript TTL revalidates on expiry, context change, prune, and failure', async () => {
  const { sessionChatItems } = require('../app/chat.js'); let time = 0, calls = 0, fail = false;
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'hello' } }]);
  const hub = { now: () => time, call: async (_, route) => { calls++; if (fail) throw new Error('offline'); return route.includes('?') ? { unchanged: true, gen: 'g', end: 1 } : { data: raw, gen: 'g', end: 1 }; } };
  const thread = { id: 't', machine: 'm' }; const session = { name: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01' };
  const first = await sessionChatItems(hub, thread, session); const entry = hub.transcripts.get('m/lead');
  assert.deepEqual(Object.keys(entry).sort(), ['end', 'gen', 'hash', 'lastRead', 'parsed', 'parsedKey', 'thread'].sort());
  time = 29999; assert.strictEqual(await sessionChatItems(hub, thread, session), first); assert.equal(calls, 1);
  time = 30000; await sessionChatItems(hub, thread, session); assert.equal(calls, 2);
  thread.parent_title = 'changed'; await sessionChatItems(hub, thread, session); assert.equal(calls, 3);
  hub.transcripts.delete('m/lead'); fail = true; await sessionChatItems(hub, thread, session); assert.equal(calls, 4);
  fail = false; await sessionChatItems(hub, thread, session); assert.equal(calls, 5);
  time += 30000; fail = true; await sessionChatItems(hub, thread, session); assert.equal(calls, 6);
  fail = false; await sessionChatItems(hub, thread, session); assert.equal(calls, 7);
});

test('chat exposes text-free take-back records and defaults to an empty list', async () => {
  const chat = require('../app/chat.js');
  const thread = { id: 't', machine: 'm', cards: [], pinned: {}, sessions: [], queues: {} };
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null } };
  assert.deepEqual((await chat.chat(hub, 't')).taken_back, []);
  thread.taken_back = [{ id: 'i', at: 'a', taken_back_at: 'b' }];
  assert.deepEqual((await chat.chat(hub, 't')).taken_back, thread.taken_back);
});

test('chat keeps newer progress pinned when an earlier completion merges', async () => {
  const chat = require('../app/chat.js');
  const done = { id: 'd', kind: 'done', pr_url: 'https://github.com/o/r/pull/1', at: '2026-01-01T00:00:00Z' };
  const progress = { id: 'p', kind: 'progress', stage: 'verify', phase: 'clean', at: '2026-01-02T00:00:00Z' };
  const thread = {
    id: 't', machine: 'm', cards: [done, progress], pinned: { progress }, sessions: [], queues: {},
    merge_noticed_url: done.pr_url, _completion_evidence: { private: true }, _completion_pending: [{ private: true }],
    _completion_sweeps: { private: true }, _completion_pr_reports: { private: true }, _package_reconcile: { private: true },
  };
  const hub = { readSnapshot: async () => thread, state: { settings: async () => null } };
  const result = await chat.chat(hub, 't');
  assert.deepEqual(result.pinned.map(c => c.id), ['p']);
  assert.doesNotMatch(JSON.stringify(result.thread), /_completion_|_package_reconcile/);
  progress.retracted_at = '2026-01-03T00:00:00Z';
  assert.deepEqual((await chat.chat(hub, 't')).pinned, []);
});
