'use strict';

require('./helpers/isolate-models.js');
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
  const routes = []; let snapshotReads = 0;
  const hub = { readSnapshot: async () => { snapshotReads++; return thread; }, state: { settings: async () => null }, call: async (_, route) => { routes.push(route); return route.includes('?known=') ? { unchanged: true, gen: 'g', end: 4 } : { data: raw, gen: 'g', end: 4 }; } };
  const original = chat.transcriptItems; let parses = 0;
  chat.transcriptItems = (...args) => { parses++; return original(...args); };
  try {
    const first = await chat.chat(hub, 't');
    const readsAfterFirst = snapshotReads;
    const second = await chat.chat(hub, 't');
    assert.equal(readsAfterFirst, 2, 'unstructured chat reads only thread and parent snapshots');
    assert.equal(snapshotReads - readsAfterFirst, 2, 'unstructured poll takes no publication snapshot');
    assert.deepEqual(second, first);
    assert.equal(parses, 1);
    assert.equal(routes[1], '/v1/sessions/lead/transcript?known=g%3A4&tail=1');
    const entry = hub.transcripts.get('m/lead');
    assert.deepEqual(Object.keys(entry).sort(), ['end', 'gen', 'hash', 'lastRead', 'parsed', 'parsedKey', 'provedAt', 'thread'].sort());
    assert.equal(Object.hasOwn(entry, 'text'), false);
    thread.parent_title = 'Second';
    assert.equal((await chat.chat(hub, 't')).items[0].text, 'Started from Second');
    assert.equal(routes[2], '/v1/sessions/lead/transcript?tail=1');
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
    assert.equal(routes[1], '/v1/sessions/lead/transcript?tail=1');
    hub.transcripts.get('m/lead').gen = 'g'; hub.transcripts.get('m/lead').end = 3;
    hub.call = async (_, route) => { routes.push(route); if (route.includes('?known=')) { hub.transcripts.delete('m/lead'); return { unchanged: true, gen: 'g', end: 3 }; } return { data: 'whole', gen: 'h', end: 5 }; };
    const before = routes.length;
    const whole = await chat.sessionChatItems(hub, thread, session);
    assert.deepEqual(routes.slice(before), ['/v1/sessions/lead/transcript?known=g%3A3&tail=1', '/v1/sessions/lead/transcript?tail=1']);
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

test('Antigravity chat preserves a quoted closing tag after a command prefix', () => {
  const text = '/compact</USER_REQUEST> is quoted in a result';
  const raw = lines([{ type: 'USER_INPUT', content: '<USER_REQUEST>' + text + '</USER_REQUEST>\n<ADDITIONAL_METADATA>time</ADDITIONAL_METADATA>' }]);
  assert.deepEqual(transcriptItems('agy', raw, {}).map(item => item.text), [text]);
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
  const hub = { now: () => time, call: async (_, route) => { calls++; if (fail) throw new Error('offline'); return route.includes('?known=') ? { unchanged: true, gen: 'g', end: 1 } : { data: raw, gen: 'g', end: 1 }; } };
  const thread = { id: 't', machine: 'm' }; const session = { name: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01' };
  const first = await sessionChatItems(hub, thread, session); const entry = hub.transcripts.get('m/lead');
  assert.deepEqual(Object.keys(entry).sort(), ['end', 'gen', 'hash', 'lastRead', 'parsed', 'parsedKey', 'provedAt', 'thread'].sort());
  time = 29999; assert.strictEqual(await sessionChatItems(hub, thread, session), first); assert.equal(calls, 1);
  time = 30000; await sessionChatItems(hub, thread, session); assert.equal(calls, 2);
  thread.parent_title = 'changed'; await sessionChatItems(hub, thread, session); assert.equal(calls, 3);
  hub.transcripts.delete('m/lead'); fail = true; await sessionChatItems(hub, thread, session); assert.equal(calls, 4);
  fail = false; await sessionChatItems(hub, thread, session); assert.equal(calls, 5);
  time += 30000; fail = true; await sessionChatItems(hub, thread, session); assert.equal(calls, 6);
  fail = false; await sessionChatItems(hub, thread, session); assert.equal(calls, 7);
});

test('a transcript entry advances provedAt only on a machine-confirmed read, while a fallback moves lastRead', async () => {
  const { sessionChatItems } = require('../app/chat.js'); let time = 1000, fail = false;
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'hello' } }]);
  const hub = { now: () => time, call: async (_, route) => { if (fail) throw new Error('offline'); return route.includes('?known=') ? { unchanged: true, gen: 'g', end: 1 } : { data: raw, gen: 'g', end: 1 }; } };
  const thread = { id: 't', machine: 'm' }; const session = { name: 'lead', cli: 'claude', live: true };
  const first = await sessionChatItems(hub, thread, session); const entry = hub.transcripts.get('m/lead');
  assert.equal(entry.provedAt, 1000);
  time = 2000;
  assert.strictEqual(await sessionChatItems(hub, thread, session), first);
  assert.equal(entry.provedAt, 2000, 'an unchanged reply proves the stored entry again');
  assert.equal(entry.lastRead, 2000);
  time = 3000; fail = true;
  assert.strictEqual(await sessionChatItems(hub, thread, session), first);
  assert.strictEqual(hub.transcripts.get('m/lead'), entry);
  assert.equal(entry.lastRead, 3000, 'the fallback still touches the entry');
  assert.equal(entry.provedAt, 2000, 'a failed read does not advance provedAt');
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

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

test('conditionalChat reuses strong ETag and 304 before assembly/decoration on large unchanged threads', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const cache = new ChatResponseCache({ maxBytes: 4 * 1024 * 1024, maxEntries: 16 });
  const bigRows = Array.from({ length: 400 }, (_, i) => [
    { type: 'user', origin: { kind: 'human' }, timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z`, message: { role: 'user', content: `Prompt ${i} ${'x'.repeat(80)}` } },
    { type: 'assistant', timestamp: `2026-01-01T00:01:${String(i % 60).padStart(2, '0')}.000Z`, message: { role: 'assistant', content: [{ type: 'text', text: `Reply ${i} ${'y'.repeat(80)}` }] } },
  ]).flat();
  const raw = lines(bigRows);
  const thread = deepFreeze({
    id: 'large-t',
    machine: 'm',
    stub: true,
    context: 'Stub body\n\n[attached: /tmp/a.txt]',
    sessions: [{ name: 'wc-large-t-lead', role: 'lead', cli: 'claude', live: true, queue: [{ text: 'secret', source: 'consultation' }, { text: 'visible', source: 'user' }] }],
    cards: [{ id: 'c1', kind: 'question', question: 'Q?', at: '2026-01-01T00:00:00Z' }],
    pinned: {},
    queues: { 'wc-large-t-lead': [{ text: 'secret', source: 'consultation' }, { text: 'visible', source: 'user' }] },
    sent: [{ text: 'consult', source: 'consultation' }, { text: 'user-msg', source: 'user', at: '2026-01-01T00:00:00Z' }],
    _live_restart: { state: 'pending', attempt_id: 'a1' },
  });
  let machineCalls = 0;
  let decorateCalls = 0;
  const hub = {
    now: () => 10_000,
    transcripts: new Map(),
    threadSnapshot: async () => thread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      machineCalls++;
      return route.includes('?known=') ? { unchanged: true, gen: 'g1', end: 100 } : { data: raw, gen: 'g1', end: 100 };
    },
  };
  const decorate = (result, t) => {
    decorateCalls++;
    if (t.stub) {
      result.thread.stub_text = 'Stub body';
      result.thread.stub_attachments = ['/tmp/a.txt'];
    }
    result.thread.export = { ok: false, reason: 'busy' };
  };

  const first = await conditionalChat(hub, 'large-t', { cache, decorate });
  assert.equal(first.status, 200);
  assert.equal(first.cacheHit, false);
  assert.match(first.etag, /^"[0-9a-f]{64}"$/);
  assert.equal(decorateCalls, 1);
  assert.equal(machineCalls, 1);
  const parsedFirst = JSON.parse(first.bodyBytes.toString('utf8'));
  assert.equal(parsedFirst.items.length, 800);
  assert.equal(parsedFirst.thread.stub_text, 'Stub body');
  assert.deepEqual(parsedFirst.thread.stub_attachments, ['/tmp/a.txt']);
  assert.deepEqual(parsedFirst.thread.export, { ok: false, reason: 'busy' });
  assert.equal(Object.hasOwn(parsedFirst.thread, '_live_restart'), false);
  assert.equal(parsedFirst.thread.sent.some((e) => e.source === 'consultation'), false);

  for (let i = 0; i < 3; i++) {
    const hit = await conditionalChat(hub, 'large-t', { ifNoneMatch: first.etag, cache, decorate });
    assert.equal(hit.status, 304);
    assert.equal(hit.etag, first.etag);
    assert.equal(hit.cacheHit, true);
    assert.equal(hit.bodyBytes, undefined);
  }
  assert.equal(decorateCalls, 1, '304 must skip assembly and decoration');
  assert.equal(machineCalls, 4, 'conditional polls still run lightweight ?known= check');

  const weak = await conditionalChat(hub, 'large-t', { ifNoneMatch: `W/${first.etag}`, cache, decorate });
  assert.equal(weak.status, 304);
  assert.equal(weak.etag, first.etag);
  assert.equal(weak.cacheHit, true);
  assert.equal(weak.bodyBytes, undefined);
  assert.equal(decorateCalls, 1, 'weak If-None-Match matches strong ETag for GET and skips decoration');

  const multiWeak = await conditionalChat(hub, 'large-t', { ifNoneMatch: `"other", W/${first.etag}`, cache, decorate });
  assert.equal(multiWeak.status, 304);

  const wildcard = await conditionalChat(hub, 'large-t', { ifNoneMatch: '*', cache, decorate });
  assert.equal(wildcard.status, 304);

  const lowercaseWeak = await conditionalChat(hub, 'large-t', { ifNoneMatch: `w/${first.etag}`, cache, decorate });
  assert.equal(lowercaseWeak.status, 200);
  assert.equal(lowercaseWeak.cacheHit, true);
  assert.equal(Buffer.compare(lowercaseWeak.bodyBytes, first.bodyBytes), 0, '200 cache hit preserves exact wire bytes');
  assert.equal(decorateCalls, 1);

  const staleTag = await conditionalChat(hub, 'large-t', { ifNoneMatch: '"stale-etag"', cache, decorate });
  assert.equal(staleTag.status, 200);
  assert.equal(staleTag.cacheHit, true);
  assert.equal(Buffer.compare(staleTag.bodyBytes, first.bodyBytes), 0);
  assert.equal(decorateCalls, 1, '200 cache hit reuses serialized bodyBytes without re-decorating');

  const multi = await conditionalChat(hub, 'large-t', { ifNoneMatch: `"other", ${first.etag}`, cache, decorate });
  assert.equal(multi.status, 304);
  const compact = { mode: 'latest', value: null, pending: [], pendingAt: [] };
  const page = await conditionalChat(hub, 'large-t', { cache, compact, decorate });
  const entries = cache.entries.size;
  const found = await conditionalChat(hub, 'large-t', { cache, compact: { ...compact, mode: 'search', value: 'prompt' }, ifNoneMatch: page.etag, decorate });
  assert.equal(found.status, 200);
  assert.equal(found.result.revision, JSON.parse(page.bodyBytes).page.revision);
  assert.equal(cache.entries.size, entries);
  assert.equal((await conditionalChat(hub, 'large-t', { cache, compact, ifNoneMatch: page.etag, decorate })).status, 304);
  const assistantThread = deepFreeze({ ...thread, id: 'assistant-t', assistant: true });
  const assistantHub = { ...hub, threadSnapshot: async () => assistantThread };
  const noticeIndex = { isReady: () => true, version: 1, revision: () => 'notice-1' };
  const assistantPage = await conditionalChat(assistantHub, 'assistant-t', { cache, compact, noticeIndex });
  const assistantSearch = await conditionalChat(assistantHub, 'assistant-t', { cache, compact: { ...compact, mode: 'search', value: 'prompt' }, noticeIndex });
  assert.equal(assistantSearch.result.revision, JSON.parse(assistantPage.bodyBytes).page.revision);
  assert.equal((await conditionalChat(assistantHub, 'assistant-t', { cache, compact, noticeIndex, ifNoneMatch: assistantPage.etag })).status, 304);

});

test('conditionalChat invalidates on live, late-ended, and local-fallback transcript changes and starting_fresh expiry', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const fs = require('node:fs/promises');
  const dir = await makeTemp('chat-cache-transcript-');
  const localTranscript = path.join(dir, 'lead.jsonl');
  await fs.writeFile(localTranscript, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'local-1' } }]));

  const cache = new ChatResponseCache();
  let now = 1_000;
  let machineDown = false;
  let gen = 'g1';
  let raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'first-turn' } }]);
  let thread = deepFreeze({
    id: 't-trans',
    machine: 'm',
    sessions: [{ name: 'wc-t-trans-lead', role: 'lead', cli: 'claude', live: true }],
    cards: [{ id: 'cmd1', kind: 'command', state: 'starting', starting_at: 1_000 }],
    pinned: {},
    queues: {},
  });
  let calls = 0;
  const hub = {
    now: () => now,
    transcripts: new Map(),
    threadSnapshot: async () => thread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      calls++;
      if (machineDown) throw new Error('offline');
      if (route.includes(`?known=${gen}:`)) return { unchanged: true, gen, end: 10 };
      return { data: raw, gen, end: 10 };
    },
  };

  // starting_fresh is true at t=1000, still 304 at t=10999, expires at t=11000
  const r1 = await conditionalChat(hub, 't-trans', { cache });
  assert.equal(JSON.parse(r1.bodyBytes.toString('utf8')).cards[0].starting_fresh, true);
  now = 10_999;
  assert.equal((await conditionalChat(hub, 't-trans', { ifNoneMatch: r1.etag, cache })).status, 304);
  now = 11_000;
  const r2 = await conditionalChat(hub, 't-trans', { ifNoneMatch: r1.etag, cache });
  assert.equal(r2.status, 200);
  assert.equal(JSON.parse(r2.bodyBytes.toString('utf8')).cards[0].starting_fresh, false);
  now = 11_500;
  assert.equal((await conditionalChat(hub, 't-trans', { ifNoneMatch: r2.etag, cache })).status, 304);

  // Live transcript-only change
  gen = 'g2';
  raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'second-turn' } }]);
  const r3 = await conditionalChat(hub, 't-trans', { ifNoneMatch: r2.etag, cache });
  assert.equal(r3.status, 200);
  assert.deepEqual(JSON.parse(r3.bodyBytes.toString('utf8')).items.map((i) => i.text), ['second-turn']);

  // Late ended transcript: cached for 30s, then revalidates and catches late write
  thread = deepFreeze({
    id: 't-trans',
    machine: 'm',
    sessions: [{ name: 'wc-t-trans-lead', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z' }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const r4 = await conditionalChat(hub, 't-trans', { ifNoneMatch: r3.etag, cache });
  assert.equal(r4.status, 200);
  const callsBeforeEndedWindow = calls;
  now += 20_000;
  assert.equal((await conditionalChat(hub, 't-trans', { ifNoneMatch: r4.etag, cache })).status, 304);
  assert.equal(calls, callsBeforeEndedWindow);

  gen = 'g3';
  raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'late-ended-turn' } }]);
  now += 15_000;
  const r5 = await conditionalChat(hub, 't-trans', { ifNoneMatch: r4.etag, cache });
  assert.equal(r5.status, 200);
  assert.deepEqual(JSON.parse(r5.bodyBytes.toString('utf8')).items.map((i) => i.text), ['late-ended-turn']);

  // Local fallback when machine is down and transcripts cache has no entry
  hub.transcripts.clear();
  machineDown = true;
  thread = deepFreeze({
    id: 't-trans',
    machine: 'm',
    sessions: [{ name: 'wc-t-trans-lead', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z', transcript_path: localTranscript }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const r6 = await conditionalChat(hub, 't-trans', { ifNoneMatch: r5.etag, cache });
  assert.equal(r6.status, 200);
  assert.deepEqual(JSON.parse(r6.bodyBytes.toString('utf8')).items.map((i) => i.text), ['local-1']);
  await fs.writeFile(localTranscript, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'local-2' } }]));
  const r7 = await conditionalChat(hub, 't-trans', { ifNoneMatch: r6.etag, cache });
  assert.equal(r7.status, 200);
  assert.deepEqual(JSON.parse(r7.bodyBytes.toString('utf8')).items.map((i) => i.text), ['local-2']);
});

test('conditionalChat invalidates on settings, parent PR, board, plan/documents, handoff status, and hooks remote refresh', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const fs = require('node:fs/promises');
  const dir = await makeTemp('chat-cache-deps-');
  const worktree = path.join(dir, 'repo');
  const planDir = path.join(worktree, 'docs', 'plans', 'my-slug');
  await fs.mkdir(planDir, { recursive: true });
  await fs.writeFile(path.join(planDir, 'PLAN.md'), '---\nstatus: planning\n---\n');

  const cache = new ChatResponseCache();
  let currentSettings = { tool_steps: 'hide', project_verification: { '/proj': 'quick' } };
  const writeBoard = (board) => fs.writeFile(path.join(dir, 'boards.json'), JSON.stringify(board));
  await writeBoard({ version: 1, projects: { [JSON.stringify(['hub', '/proj'])]: { groups: [{ id: 'g1', name: 'One' }], items: {} } } });
  let parentThread = deepFreeze({ id: 'parent-1', machine: 'hub', cards: [], sessions: [], pinned: {}, queues: {} });
  const childThread = deepFreeze({
    id: 'child-1',
    machine: 'hub',
    project: '/proj',
    worktree,
    slug: 'my-slug',
    parent: 'parent-1',
    last_status: 'planning',
    sessions: [{ name: 'wc-child-1-lead', role: 'lead', cli: 'claude', live: true }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const raw = lines([
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'hi' } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } },
  ]);
  const remoteRefreshCalls = [];
  const hub = {
    now: () => 1_000,
    stateDir: dir,
    transcripts: new Map(),
    handoffStatus: new Map(),
    runningHandoffOps: new Set(),
    uploadsInFlight: new Map(),
    machines: async () => ({ hub: { name: 'hub' } }),
    threadSnapshot: async (id) => (id === 'parent-1' ? parentThread : childThread),
    thread: async () => structuredClone(childThread),
    save: async () => {},
    withThread: async (_id, fn) => fn(),
    call: async (_m, route) => {
      if (route.includes('?known=')) return { unchanged: true, gen: 'g1', end: 10 };
      return { data: raw, gen: 'g1', end: 10 };
    },
    state: {
      dir,
      settings: async () => currentSettings,
      machines: async () => ({ hub: { name: 'hub' } }),
      resolveMachine: async () => ({ name: 'hub' }),
      projects: async () => [{ machine: 'hub', path: '/proj' }],
      boards: async () => JSON.parse(await fs.readFile(path.join(dir, 'boards.json'), 'utf8')),
    },
  };
  const remotePlan = require('../app/remote-plan.js');
  const origRefresh = remotePlan.refresh;
  remotePlan.refresh = (_h, t) => { remoteRefreshCalls.push(t.id); };

  try {
    const r1 = await conditionalChat(hub, 'child-1', { cache });
    assert.equal(r1.status, 200);
    assert.equal(JSON.parse(r1.bodyBytes.toString('utf8')).items.some((i) => i.type === 'tool'), false);
    assert.equal((await conditionalChat(hub, 'child-1', { ifNoneMatch: r1.etag, cache })).status, 304);
    assert.equal(remoteRefreshCalls.length, 2, 'remote refresh due work runs on both miss and 304 hit');

    // Settings change (tool_steps hide -> show)
    currentSettings = { tool_steps: 'show', project_verification: { '/proj': 'quick' } };
    const r2 = await conditionalChat(hub, 'child-1', { ifNoneMatch: r1.etag, cache });
    assert.equal(r2.status, 200);
    assert.equal(JSON.parse(r2.bodyBytes.toString('utf8')).items.some((i) => i.type === 'tool'), true);

    // Parent PR change
    parentThread = deepFreeze({
      id: 'parent-1', machine: 'hub', sessions: [], pinned: {}, queues: {},
      cards: [{ id: 'd1', kind: 'done', pr_url: 'https://github.com/o/r/pull/42', at: '2026-01-01T00:00:00Z' }],
    });
    const r3 = await conditionalChat(hub, 'child-1', { ifNoneMatch: r2.etag, cache });
    assert.equal(r3.status, 200);
    assert.equal(JSON.parse(r3.bodyBytes.toString('utf8')).thread.parent_pr_url, 'https://github.com/o/r/pull/42');

    // Board change
    await writeBoard({ version: 1, projects: { [JSON.stringify(['hub', '/proj'])]: { groups: [{ id: 'g1', name: 'One' }], items: { 'child-1': { lane: 'now', group: 'g1', group_explicit: true } } } } });
    const r4 = await conditionalChat(hub, 'child-1', { ifNoneMatch: r3.etag, cache });
    assert.equal(r4.status, 200);
    assert.equal(JSON.parse(r4.bodyBytes.toString('utf8')).thread.board.group, 'g1');

    // Document metadata change
    await fs.writeFile(path.join(planDir, 'IDEA.md'), '# Idea\n');
    const r5 = await conditionalChat(hub, 'child-1', { ifNoneMatch: r4.etag, cache });
    assert.equal(r5.status, 200);
    assert.deepEqual(JSON.parse(r5.bodyBytes.toString('utf8')).documents, ['IDEA.md', 'PLAN.md']);

    // Plan status change
    await fs.writeFile(path.join(planDir, 'PLAN.md'), '---\nstatus: approved\n---\n');
    const r6 = await conditionalChat(hub, 'child-1', { ifNoneMatch: r5.etag, cache });
    assert.equal(r6.status, 200);
    assert.equal(JSON.parse(r6.bodyBytes.toString('utf8')).thread.status.plan_status, 'approved');
  } finally {
    remotePlan.refresh = origRefresh;
  }
});

test('conditionalChat refuses to publish stale entry on concurrent write and enforces cache bounds', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  // The public projection now carries the Archive fields, so the response outgrew the old 1 KiB bound.
  const cache = new ChatResponseCache({ maxBytes: 4096, maxEntries: 2 });
  const t1 = deepFreeze({ id: 'conc', machine: 'm', title: 'Old', sessions: [], cards: [], pinned: {}, queues: {} });
  const t2 = deepFreeze({ id: 'conc', machine: 'm', title: 'New', sessions: [], cards: [], pinned: {}, queues: {} });
  let reads = 0;
  const hub = {
    now: () => 1_000,
    transcripts: new Map(),
    threadSnapshot: async () => (++reads === 1 ? t1 : t2),
    state: { settings: async () => null },
  };
  const first = await conditionalChat(hub, 'conc', { cache });
  assert.equal(JSON.parse(first.bodyBytes.toString('utf8')).thread.title, 'Old');
  assert.equal(cache.stats().entries, 0, 'concurrent write during assembly prevents publishing older response');

  const second = await conditionalChat(hub, 'conc', { cache });
  assert.equal(JSON.parse(second.bodyBytes.toString('utf8')).thread.title, 'New');
  assert.equal(cache.stats().entries, 1);
  cache.invalidate('conc');
  assert.equal(cache.stats().entries, 0);
});

test('ChatResponseCache drops absent invalidations, counts proof bytes, uses WeakRefs, and clears on close', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const cache = new ChatResponseCache({ maxBytes: 2048, maxEntries: 10 });

  for (let i = 0; i < 5000; i++) {
    cache.invalidate(`absent-${i}`);
    cache.delete(`deleted-${i}`);
  }
  assert.equal(cache.inFlight.size, 0);
  assert.equal(cache.stats().inFlight, 0);
  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.stats().bytes, 0);

  const thread = deepFreeze({
    id: 'weak-t',
    machine: 'm',
    sessions: [{ name: 'wc-weak-t-lead', role: 'lead', cli: 'claude', live: true }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'hi' } }]);
  const hub = {
    now: () => 1_000,
    transcripts: new Map(),
    handoffStatus: new Map(),
    threadSnapshot: async () => thread,
    state: { settings: async () => null },
    call: async (_m, route) => (route.includes('?known=') ? { unchanged: true, gen: 'g1', end: 1 } : { data: raw, gen: 'g1', end: 1 }),
  };

  const r1 = await conditionalChat(hub, 'weak-t', { cache });
  assert.equal(r1.status, 200);
  const stats1 = cache.stats();
  assert.equal(stats1.entries, 1);
  assert.equal(stats1.inFlight, 0);
  assert.ok(stats1.proofBytes > 0);
  assert.equal(stats1.bytes, stats1.bodyBytes + stats1.proofBytes);

  const entry = cache.entries.get('weak-t');
  assert.ok(entry.deps.threadRef instanceof WeakRef);
  assert.equal(entry.deps.threadRef.deref(), thread);
  assert.ok(entry.deps.sessionParsedRefs[0] instanceof WeakRef);

  // Oversize proof (huge handoffStatus exceeds maxBytes even though bodyBytes is small)
  hub.handoffStatus.set('weak-t', { note: 'z'.repeat(3000) });
  const rBigProof = await conditionalChat(hub, 'weak-t', { cache });
  assert.equal(rBigProof.status, 200);
  assert.equal(rBigProof.cacheHit, false);
  assert.equal(cache.stats().entries, 0, 'oversize dependency proof must not be retained and clears prior entry');
  assert.equal(cache.stats().bytes, 0);
  const rBigProofFollowup = await conditionalChat(hub, 'weak-t', { ifNoneMatch: rBigProof.etag, cache });
  assert.equal(rBigProofFollowup.status, 304);
  assert.equal(rBigProofFollowup.cacheHit, false, 'oversize proof was not cached so follow-up rebuilds');

  // Deletion and clear release everything
  hub.handoffStatus.delete('weak-t');
  await conditionalChat(hub, 'weak-t', { cache });
  assert.equal(cache.stats().entries, 1);
  cache.delete('weak-t');
  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.stats().bytes, 0);
  assert.equal(cache.stats().inFlight, 0);

  await conditionalChat(hub, 'weak-t', { cache });
  assert.equal(cache.stats().entries, 1);
  cache.clear();
  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.stats().bytes, 0);
  assert.equal(cache.stats().inFlight, 0);

  // Conservative fallback without cache never returns 304
  const noCache1 = await conditionalChat(hub, 'weak-t');
  const noCache2 = await conditionalChat(hub, 'weak-t', { ifNoneMatch: noCache1.etag });
  assert.equal(noCache2.status, 200);
});

test('conditionalChat binds decoration to proof sample and rechecks fast hits after due work', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const handoff = require('../app/handoff.js');
  const cache = new ChatResponseCache();
  let now = 1_000;
  let thread = deepFreeze({
    id: 'race-t',
    machine: 'm',
    project: '/proj',
    handoff_op: { kind: 'import', last_error: null, claim_landed: false },
    _live_restart: { state: 'pending', attempt_id: 'a1', expected_lead: 'wc-race-t-lead' },
    sessions: [{ name: 'wc-race-t-lead', role: 'lead', cli: 'claude', live: false }],
    cards: [{ id: 'cmd1', kind: 'command', state: 'starting', starting_at: 1_000 }],
    pinned: {},
    queues: {},
  });
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'hi' } }]);
  const hub = {
    now: () => now,
    transcripts: new Map(),
    runningHandoffOps: new Set(['race-t']),
    uploadsInFlight: new Map(),
    handoffStatus: new Map([['race-t', { branch: 'wc/race-t', repository: 'github.com/o/r', dirty: false }]]),
    threadSnapshot: async () => thread,
    call: async (_m, route) => (route.includes('?known=') ? { unchanged: true, gen: 'g1', end: 1 } : { data: raw, gen: 'g1', end: 1 }),
    state: {
      settings: async () => null,
      machines: async () => ({ m: { name: 'm' } }),
      resolveMachine: async () => ({ name: 'm' }),
      projects: async () => [{ machine: 'm', path: '/proj' }],
    },
  };

  // Race 1: runningHandoffOps changes during projectAdmission (before sample capture),
  // so sample captures the consistent post-change frozen=true & restart_can_queue=false together.
  const settingsStore = require('../app/settings.js');
  const origAdmission = settingsStore.projectAdmission;
  let admissionCalls = 0;
  settingsStore.projectAdmission = async () => {
    admissionCalls++;
    if (admissionCalls === 1) {
      hub.runningHandoffOps.delete('race-t');
    }
  };
  try {
    const decorate = (result, t, sample) => {
      const reason = handoff.exportReason(sample.hub, t, sample.handoffStatus);
      result.thread.export = { ok: !reason, reason };
      result.thread.restart_can_queue = sample.restartCanQueue;
    };
    const res1 = await conditionalChat(hub, 'race-t', { cache, decorate });
    const body1 = JSON.parse(res1.bodyBytes.toString('utf8'));
    assert.equal(body1.thread.verification_locked, true, 'frozen must match sampled runningHandoffOp=false');
    assert.equal(body1.thread.export.reason, "An import or undo didn't finish");
    assert.equal(body1.thread.restart_can_queue, false);
    assert.equal(cache.stats().entries, 1);

    // Steady-state hit with same ETag
    assert.equal((await conditionalChat(hub, 'race-t', { ifNoneMatch: res1.etag, cache, decorate })).status, 304);

    // Race 2: onDueWork mutates runningHandoffOps/handoffStatus during fast hit -> must NOT return stale 304
    const res2 = await conditionalChat(hub, 'race-t', {
      ifNoneMatch: res1.etag,
      cache,
      decorate,
      onDueWork: async () => {
        hub.runningHandoffOps.add('race-t');
        hub.handoffStatus.set('race-t', { branch: 'wc/race-t', repository: 'github.com/o/r', dirty: true });
      },
    });
    assert.equal(res2.status, 200, 'fast hit must recheck dynamic proof after due work');
    assert.equal(res2.cacheHit, false);
    assert.equal(JSON.parse(res2.bodyBytes.toString('utf8')).thread.export.reason, 'A lead restart is in progress');

    // Race 3: onDueWork invalidates cache and advances thread snapshot -> must NOT return stale 304
    const res3 = await conditionalChat(hub, 'race-t', {
      ifNoneMatch: res2.etag,
      cache,
      decorate,
      onDueWork: async () => {
        thread = deepFreeze({ ...thread, title: 'Updated in due work' });
        cache.invalidate('race-t');
      },
    });
    assert.equal(res3.status, 200);
    assert.equal(JSON.parse(res3.bodyBytes.toString('utf8')).thread.title, 'Updated in due work');

    // Race 4: onDueWork advances clock past starting_fresh expiry -> must NOT return stale 304
    const res4 = await conditionalChat(hub, 'race-t', {
      ifNoneMatch: res3.etag,
      cache,
      decorate,
      onDueWork: async () => {
        now = 11_000;
      },
    });
    assert.equal(res4.status, 200);
    assert.equal(JSON.parse(res4.bodyBytes.toString('utf8')).cards[0].starting_fresh, false);

    // Race 5: onDueWork mutates handoffStatus on a cache miss -> must NOT publish stale response or return 304
    cache.invalidate('race-t');
    const missWithLateMutation = await conditionalChat(hub, 'race-t', {
      ifNoneMatch: res4.etag,
      cache,
      decorate,
      onDueWork: async () => {
        hub.handoffStatus.set('race-t', { branch: 'wc/race-t', repository: 'github.com/o/r', dirty: false });
      },
    });
    assert.equal(missWithLateMutation.status, 200);
    assert.equal(cache.stats().entries, 0, 'miss invalidated by due work must not publish stale proof');

    // Race 6: invalidation during validateCachedEntry drops prefetched inputs from the older snapshot
    const seededRes = await conditionalChat(hub, 'race-t', { cache, decorate });
    assert.equal(cache.stats().entries, 1);
    const origCall = hub.call;
    let updatedTranscript = false;
    const newRaw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'new-msg' } }]);
    hub.call = async (m, route, method) => {
      if (!updatedTranscript) {
        updatedTranscript = true;
        thread = deepFreeze({ ...thread, title: 'Invalidated mid-validate' });
        cache.invalidate('race-t');
      }
      return route.includes('?known=g2:') ? { unchanged: true, gen: 'g2', end: 2 } : { data: newRaw, gen: 'g2', end: 2 };
    };
    const afterMidInvalidate = await conditionalChat(hub, 'race-t', { ifNoneMatch: seededRes.etag, cache, decorate });
    assert.equal(afterMidInvalidate.status, 200);
    const parsedAfterMid = JSON.parse(afterMidInvalidate.bodyBytes.toString('utf8'));
    assert.equal(parsedAfterMid.thread.title, 'Invalidated mid-validate');
    assert.deepEqual(parsedAfterMid.items.map((i) => i.text), ['new-msg']);
    hub.call = origCall;
  } finally {
    settingsStore.projectAdmission = origAdmission;
  }
});

test('overlapping machine transcript reads do not move hub.transcripts backward for same gen', async () => {
  const { sessionChatItems } = require('../app/chat.js');
  const raw100 = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'first-100' } }]);
  const raw200 = lines([
    { type: 'user', origin: { kind: 'human' }, message: { content: 'first-100' } },
    { type: 'user', origin: { kind: 'human' }, message: { content: 'second-200' } },
  ]);
  let releaseSlow;
  const slowGate = new Promise((resolve) => { releaseSlow = resolve; });
  let slowStarted;
  const slowReady = new Promise((resolve) => { slowStarted = resolve; });
  let callNum = 0;
  const hub = {
    transcripts: new Map(),
    now: () => 1000,
    call: async () => {
      callNum += 1;
      if (callNum === 1) {
        slowStarted();
        await slowGate;
        return { gen: 'g1', end: 100, data: raw100 };
      }
      return { gen: 'g1', end: 200, data: raw200 };
    },
  };
  const thread = { id: 't-overlap', machine: 'm' };
  const session = { name: 'wc-t-overlap-lead', cli: 'claude', live: true };

  const slowRead = sessionChatItems(hub, thread, session);
  await slowReady;
  const fastItems = await sessionChatItems(hub, thread, session);
  assert.deepEqual(fastItems.map((i) => i.text), ['first-100', 'second-200']);
  assert.equal(hub.transcripts.get('m/wc-t-overlap-lead').end, 200);

  releaseSlow();
  const slowItems = await slowRead;
  assert.equal(hub.transcripts.get('m/wc-t-overlap-lead').end, 200);
  assert.deepEqual(slowItems.map((i) => i.text), ['first-100', 'second-200']);
});

test('conditionalChat does not return unproved 304 after machine failure when a local transcript exists', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const fs = require('node:fs/promises');
  const dir = await makeTemp('chat-local-fallback-304-');
  const localTranscript = path.join(dir, 'local.jsonl');
  await fs.writeFile(localTranscript, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'turn-1' } }]));

  let machineDown = false;
  const raw1 = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'turn-1' } }]);
  const thread = deepFreeze({
    id: 't-local-fail',
    machine: 'm',
    sessions: [{ name: 'wc-t-local-fail-lead', role: 'lead', cli: 'claude', live: true, transcript_path: localTranscript }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const hub = {
    transcripts: new Map(),
    now: () => 1000,
    threadSnapshot: async () => thread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      if (machineDown) throw new Error('machine down');
      return route.includes('?known=g1:') ? { unchanged: true, gen: 'g1', end: 1 } : { gen: 'g1', end: 1, data: raw1 };
    },
  };
  const cache = new ChatResponseCache();
  const r1 = await conditionalChat(hub, 't-local-fail', { cache });
  assert.equal(r1.status, 200);

  // Machine fails AND local transcript has a new turn: must NOT return 304
  machineDown = true;
  await fs.writeFile(localTranscript, lines([
    { type: 'user', origin: { kind: 'human' }, message: { content: 'turn-1' } },
    { type: 'user', origin: { kind: 'human' }, message: { content: 'turn-2-local' } },
  ]));
  const r2 = await conditionalChat(hub, 't-local-fail', { ifNoneMatch: r1.etag, cache });
  assert.equal(r2.status, 200);
  assert.deepEqual(JSON.parse(r2.bodyBytes.toString('utf8')).items.map((i) => i.text), ['turn-1', 'turn-2-local']);
});

test('decorateChatResult and GET /threads/:id/chat route preserve exact wire headers, empty 304, and private field stripping', async () => {
  const { PassThrough } = require('node:stream');
  const { handle: handleRoute } = require('../app/routes.js');
  const { ChatResponseCache, conditionalChat, decorateChatResult, serializeChatResponse } = require('../app/chat-cache.js');
  const thread = deepFreeze({
    id: 't-route',
    machine: 'm',
    stub: true,
    context: 'Stub summary\n\n[attached: /tmp/a.txt]',
    handoff_op: { kind: 'advance', last_error: 'err', claim_landed: false },
    _live_restart: { status: 'waiting', attempt: 'a1' },
    _live_restart_history: [{ attempt: 'a0' }],
    _ended_restart_identities: ['id1'],
    _assistant_notices: [{ id: 'n1', text: 'secret', at: '2026-01-01T00:00:00Z' }],
    _assistant_notice_episodes: { k: 1 },
    sessions: [],
    cards: [],
    pinned: {},
    queues: {},
  });
  const cache = new ChatResponseCache();
  const hub = {
    transcripts: new Map(),
    runningHandoffOps: new Set(),
    uploadsInFlight: new Map(),
    handoffStatus: new Map(),
    now: () => 1000,
    threadSnapshot: async () => thread,
    state: { settings: async () => null },
    exportReason: () => 'not ready',
    conditionalChat: (id, opts) => conditionalChat(hub, id, { ...opts, cache, decorate: decorateChatResult }),
  };

  const invoke = async (headers = {}, query = '') => {
    const req = Object.assign(new PassThrough(), { method: 'GET', headers });
    req.end();
    let status = 0;
    let resHeaders = {};
    const chunks = [];
    const res = {
      writeHead(code, hdrs) { status = code; resHeaders = hdrs; },
      end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); },
    };
    await handleRoute(hub, req, res, new URL('http://127.0.0.1/wheelchair/api/threads/t-route/chat' + query));
    return { status, headers: resHeaders, body: Buffer.concat(chunks) };
  };

  const first = await invoke();
  assert.equal(first.status, 200);
  assert.equal(first.headers['cache-control'], 'no-store');
  assert.equal(first.headers['content-type'], 'application/json; charset=utf-8');
  assert.ok(first.headers.etag);
  const parsed = JSON.parse(first.body.toString('utf8'));
  assert.equal(parsed.thread.stub_text, 'Stub summary');
  assert.deepEqual(parsed.thread.stub_attachments, ['/tmp/a.txt']);
  assert.deepEqual(parsed.thread.handoff_op, { kind: 'advance', last_error: 'err', can_cancel: true });
  assert.equal(parsed.thread.restart_pending, false);
  assert.equal(parsed.thread.restart_can_queue, false);
  assert.equal(parsed.thread._live_restart, undefined);
  assert.equal(parsed.thread._live_restart_history, undefined);
  assert.equal(parsed.thread._ended_restart_identities, undefined);
  assert.equal(parsed.thread._assistant_notices, undefined);
  assert.equal(parsed.thread._assistant_notice_episodes, undefined);

  const second = await invoke({ 'if-none-match': first.headers.etag });
  assert.equal(second.status, 304);
  assert.equal(second.headers['cache-control'], 'no-store');
  assert.equal(second.headers.etag, first.headers.etag);
  assert.equal(second.body.length, 0);
  const compact = await invoke({ 'if-none-match': first.headers.etag }, '?compact=1');
  assert.equal(compact.status, 200);
  assert.notEqual(compact.headers.etag, first.headers.etag);
  const compactBody = JSON.parse(compact.body);
  assert.ok(Array.isArray(compactBody.page.rows));
  assert.equal(compactBody.items, undefined);
  assert.equal((await invoke({ 'if-none-match': compact.headers.etag }, '?compact=1')).status, 304);
  assert.equal((await invoke({ 'if-none-match': compact.headers.etag })).status, 200);
  assert.equal(serializeChatResponse(undefined), undefined);
});

test('conditionalChat caches large mixed populated and no-gen empty historical lead transcripts across 304s and detects late writes', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const cache = new ChatResponseCache({ maxBytes: 4 * 1024 * 1024, maxEntries: 16 });
  const bigRows = Array.from({ length: 500 }, (_, i) => [
    { type: 'user', origin: { kind: 'human' }, timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z`, message: { role: 'user', content: `Prompt ${i}` } },
    { type: 'assistant', timestamp: `2026-01-01T00:01:${String(i % 60).padStart(2, '0')}.000Z`, message: { role: 'assistant', content: [{ type: 'text', text: `Reply ${i}` }] } },
  ]).flat();
  const populatedRaw = lines(bigRows);
  let emptyLeadReply = { offset: 0, data: '' };
  let now = 1_000;
  let decorateCalls = 0;
  let emptyLeadCalls = 0;
  let liveLeadCalls = 0;

  const thread = deepFreeze({
    id: 'large-mixed',
    machine: 'm',
    sessions: [
      { name: 'wc-large-mixed-lead-1', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z' },
      { name: 'wc-large-mixed-lead-2', role: 'lead', cli: 'claude', live: true },
    ],
    cards: [],
    pinned: {},
    queues: {},
  });

  const hub = {
    now: () => now,
    transcripts: new Map(),
    threadSnapshot: async () => thread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      if (route.includes('wc-large-mixed-lead-1')) {
        emptyLeadCalls++;
        return emptyLeadReply;
      }
      liveLeadCalls++;
      return route.includes('?known=g-pop%3A500')
        ? { unchanged: true, gen: 'g-pop', end: 500 }
        : { data: populatedRaw, gen: 'g-pop', end: 500 };
    },
  };
  const decorate = () => { decorateCalls++; };

  const first = await conditionalChat(hub, 'large-mixed', { cache, decorate });
  assert.equal(first.status, 200);
  assert.equal(first.cacheHit, false);
  assert.equal(JSON.parse(first.bodyBytes.toString('utf8')).items.length, 1000);
  assert.equal(decorateCalls, 1);
  assert.equal(emptyLeadCalls, 1);
  assert.equal(liveLeadCalls, 1);

  for (let i = 0; i < 3; i++) {
    now += 5_000;
    const hit = await conditionalChat(hub, 'large-mixed', { ifNoneMatch: first.etag, cache, decorate });
    assert.equal(hit.status, 304);
    assert.equal(hit.cacheHit, true);
    assert.equal(hit.etag, first.etag);
  }
  assert.equal(decorateCalls, 1, 'repeated idle 304s must do zero full assembly or serialization');
  assert.equal(emptyLeadCalls, 1, 'ended empty lead stays within 30s revalidation TTL');
  assert.equal(liveLeadCalls, 4, 'live lead still sends lightweight conditional checks');

  // At t=31_000 (30s elapsed), ended empty lead revalidates; unchanged no-gen empty still hits 304 with zero assembly
  now += 15_000;
  const revalUnchanged = await conditionalChat(hub, 'large-mixed', { ifNoneMatch: first.etag, cache, decorate });
  assert.equal(revalUnchanged.status, 304);
  assert.equal(revalUnchanged.cacheHit, true);
  assert.equal(decorateCalls, 1);
  assert.equal(emptyLeadCalls, 2);

  // Late write on the previously empty ended lead after the next 30s TTL changes output
  emptyLeadReply = {
    offset: 80,
    gen: 'g-late',
    end: 80,
    data: lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'late-write-turn' } }]),
  };
  now += 30_000;
  const afterLateWrite = await conditionalChat(hub, 'large-mixed', { ifNoneMatch: first.etag, cache, decorate });
  assert.equal(afterLateWrite.status, 200);
  assert.equal(decorateCalls, 2);
  assert.equal(emptyLeadCalls, 3);
  const afterParsed = JSON.parse(afterLateWrite.bodyBytes.toString('utf8'));
  assert.equal(afterParsed.items.length, 1001);
  assert.equal(afterParsed.items[0].text, 'late-write-turn');
});

test('file-backed empty transcripts send ?known=gen:0, malformed/failed responses are not cached empty, and local fallback remains usable', async () => {
  const { sessionChatItems } = require('../app/chat.js');
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const fs = require('node:fs/promises');
  const dir = await makeTemp('chat-empty-variants-');
  const localTranscript = path.join(dir, 'fallback.jsonl');

  // 1. File-backed empty transcript with gen/end sends ?known=g0:0 and preserves parsed identity
  const routes = [];
  const hubGenEmpty = {
    now: () => 1000,
    transcripts: new Map(),
    call: async (_m, route) => {
      routes.push(route);
      return route.includes('?known=g0%3A0') ? { unchanged: true, gen: 'g0', end: 0 } : { offset: 0, data: '', gen: 'g0', end: 0 };
    },
  };
  const threadEmpty = { id: 't-empty', machine: 'm' };
  const liveEmptySession = { name: 'wc-t-empty-lead', cli: 'claude', live: true };
  const emptyFirst = await sessionChatItems(hubGenEmpty, threadEmpty, liveEmptySession);
  const emptySecond = await sessionChatItems(hubGenEmpty, threadEmpty, liveEmptySession);
  assert.deepEqual(emptyFirst, []);
  assert.strictEqual(emptySecond, emptyFirst);
  assert.deepEqual(routes, [
    '/v1/sessions/wc-t-empty-lead/transcript?tail=1',
    '/v1/sessions/wc-t-empty-lead/transcript?known=g0%3A0&tail=1',
  ]);

  // 2. Transport failure, missing, and malformed responses are NOT stored as authoritative empty
  for (const reply of [null, undefined, {}, { data: null }, { data: 123 }, new Error('timeout')]) {
    const h = {
      now: () => 1000,
      transcripts: new Map(),
      call: async () => {
        if (reply instanceof Error) throw reply;
        return reply;
      },
    };
    const items = await sessionChatItems(h, threadEmpty, liveEmptySession);
    assert.deepEqual(items, []);
    assert.equal(h.transcripts.size, 0);
  }

  // 3. Out-of-order same-gen safety: slow end=0 empty response must not overwrite newer end=200
  let releaseSlow;
  const slowGate = new Promise((resolve) => { releaseSlow = resolve; });
  let slowStarted;
  const slowReady = new Promise((resolve) => { slowStarted = resolve; });
  let oooCall = 0;
  const raw200 = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'newer-200' } }]);
  const hubOoo = {
    now: () => 1000,
    transcripts: new Map(),
    call: async () => {
      oooCall++;
      if (oooCall === 1) {
        slowStarted();
        await slowGate;
        return { gen: 'g1', end: 0, data: '' };
      }
      return { gen: 'g1', end: 200, data: raw200 };
    },
  };
  const slowRead = sessionChatItems(hubOoo, threadEmpty, liveEmptySession);
  await slowReady;
  const fastItems = await sessionChatItems(hubOoo, threadEmpty, liveEmptySession);
  assert.deepEqual(fastItems.map((i) => i.text), ['newer-200']);
  releaseSlow();
  const slowItems = await slowRead;
  assert.deepEqual(slowItems.map((i) => i.text), ['newer-200']);
  assert.equal(hubOoo.transcripts.get('m/wc-t-empty-lead').end, 200);

  // 4. Local fallback with empty remote response remains usable and uncached across local edits
  await fs.writeFile(localTranscript, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'local-initial' } }]));
  const fallbackThread = deepFreeze({
    id: 't-fallback',
    machine: 'm',
    sessions: [{ name: 'wc-t-fallback-lead', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z', transcript_path: localTranscript }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const hubFallback = {
    now: () => 1000,
    transcripts: new Map(),
    threadSnapshot: async () => fallbackThread,
    state: { settings: async () => null },
    call: async () => ({ offset: 0, data: '' }),
  };
  const cache = new ChatResponseCache();
  const fb1 = await conditionalChat(hubFallback, 't-fallback', { cache });
  assert.equal(fb1.status, 200);
  assert.deepEqual(JSON.parse(fb1.bodyBytes.toString('utf8')).items.map((i) => i.text), ['local-initial']);
  assert.equal(hubFallback.transcripts.size, 0);

  await fs.writeFile(localTranscript, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'local-updated' } }]));
  const fb2 = await conditionalChat(hubFallback, 't-fallback', { ifNoneMatch: fb1.etag, cache });
  assert.equal(fb2.status, 200);
  assert.deepEqual(JSON.parse(fb2.bodyBytes.toString('utf8')).items.map((i) => i.text), ['local-updated']);
});

test('held local fallback read on empty remote receipt does not clobber newer concurrent hub.transcripts entry', async () => {
  const { sessionChatItems } = require('../app/chat.js');
  const fsPromises = require('node:fs/promises');
  const dir = await makeTemp('chat-held-local-');
  const localTranscript = path.join(dir, 'held.jsonl');
  await fsPromises.writeFile(localTranscript, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'stale-local' } }]));

  const rawPopulated = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'newer-machine' } }]);
  const rawChangedCtx = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: '[wc:context stub]' } }]);

  const origReadFile = fsPromises.readFile;
  let holdRead = false;
  let readStarted;
  let releaseRead;
  fsPromises.readFile = async (filePath, ...rest) => {
    if (holdRead && filePath === localTranscript) {
      readStarted();
      await releaseRead;
    }
    return origReadFile.call(fsPromises, filePath, ...rest);
  };

  try {
    // 1. Same-context race: empty remote receipt awaits local read while a newer populated machine write lands
    let callNum = 0;
    const hub = {
      now: () => 1000,
      transcripts: new Map(),
      call: async () => {
        callNum++;
        return callNum === 1 ? { offset: 0, data: '' } : { gen: 'g1', end: 200, data: rawPopulated };
      },
    };
    const thread = { id: 't-held', machine: 'm', parent: 'p1', parent_title: 'First' };
    const session = { name: 'wc-t-held-lead', cli: 'claude', live: true, transcript_path: localTranscript };

    // Seed an initial EMPTY_HASH entry so the delete(key) path would also have fired without the guard
    await sessionChatItems(hub, thread, { ...session, transcript_path: undefined });
    assert.equal(hub.transcripts.size, 1);

    let resolveGate;
    releaseRead = new Promise((r) => { resolveGate = r; });
    const startedPromise = new Promise((r) => { readStarted = r; });
    holdRead = true;
    callNum = 0;

    const slowEmpty = sessionChatItems(hub, thread, session);
    await startedPromise;
    holdRead = false;

    const fastPopulated = await sessionChatItems(hub, thread, session);
    assert.deepEqual(fastPopulated.map((i) => i.text), ['newer-machine']);
    const newerEntry = hub.transcripts.get('m/wc-t-held-lead');
    assert.equal(newerEntry.end, 200);

    resolveGate();
    const slowResult = await slowEmpty;
    assert.strictEqual(slowResult, fastPopulated, 'must preserve newer same-context parsed value');
    assert.strictEqual(hub.transcripts.get('m/wc-t-held-lead'), newerEntry, 'must not delete or overwrite newer entry');

    // 2. Changed-context race: empty local read resolves after another context wrote hub.transcripts
    await fsPromises.writeFile(localTranscript, '');
    const hubCtx = {
      now: () => 2000,
      transcripts: new Map(),
      call: async () => (ctxCall++ === 0 ? { offset: 0, data: '' } : { gen: 'g2', end: 50, data: rawChangedCtx }),
    };
    let ctxCall = 0;
    releaseRead = new Promise((r) => { resolveGate = r; });
    const ctxStarted = new Promise((r) => { readStarted = r; });
    holdRead = true;

    const slowCtx = sessionChatItems(hubCtx, { ...thread, parent_title: 'Old' }, session);
    await ctxStarted;
    holdRead = false;

    const fastCtx = await sessionChatItems(hubCtx, { ...thread, parent_title: 'New' }, session);
    assert.equal(fastCtx[0].text, 'Started from New');
    const ctxEntry = hubCtx.transcripts.get('m/wc-t-held-lead');

    resolveGate();
    await slowCtx;
    assert.strictEqual(hubCtx.transcripts.get('m/wc-t-held-lead'), ctxEntry, 'must not store stale evidence over changed context');
  } finally {
    fsPromises.readFile = origReadFile;
  }
});

test('local fallback appearing after cached remote empty invalidates ended TTL and live unchanged 304s', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const fsPromises = require('node:fs/promises');
  const dir = await makeTemp('chat-local-after-empty-');
  const endedLocal = path.join(dir, 'ended.jsonl');
  const liveLocal = path.join(dir, 'live.jsonl');

  // 1. Ended lead with no-gen empty remote while local file is initially absent, then populated within 30s TTL
  let now = 1_000;
  let endedCalls = 0;
  let decorateCalls = 0;
  const endedThread = deepFreeze({
    id: 't-local-ended',
    machine: 'm',
    sessions: [{ name: 'wc-t-local-ended-lead', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z', transcript_path: endedLocal }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const hubEnded = {
    now: () => now,
    transcripts: new Map(),
    threadSnapshot: async () => endedThread,
    state: { settings: async () => null },
    call: async () => {
      endedCalls++;
      return { offset: 0, data: '' };
    },
  };
  const cache = new ChatResponseCache();
  const decorate = () => { decorateCalls++; };

  const e1 = await conditionalChat(hubEnded, 't-local-ended', { cache, decorate });
  assert.equal(e1.status, 200);
  assert.equal(endedCalls, 1);
  assert.equal(decorateCalls, 1);

  now += 5_000;
  const e2 = await conditionalChat(hubEnded, 't-local-ended', { ifNoneMatch: e1.etag, cache, decorate });
  assert.equal(e2.status, 304);
  assert.equal(e2.cacheHit, true);
  assert.equal(endedCalls, 1);
  assert.equal(decorateCalls, 1);

  await fsPromises.writeFile(endedLocal, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'ended-local-appeared' } }]));
  now += 5_000;
  const e3 = await conditionalChat(hubEnded, 't-local-ended', { ifNoneMatch: e1.etag, cache, decorate });
  assert.equal(e3.status, 200);
  assert.equal(endedCalls, 1, 'still within 30s ended TTL, no extra machine call needed');
  assert.equal(decorateCalls, 2);
  assert.deepEqual(JSON.parse(e3.bodyBytes.toString('utf8')).items.map((i) => i.text), ['ended-local-appeared']);
  assert.equal(hubEnded.transcripts.size, 0);

  // 2. Live lead with file-backed empty (?known=g0:0 -> unchanged) while local file is initially empty, then populated
  const liveRoutes = [];
  const liveThread = deepFreeze({
    id: 't-local-live',
    machine: 'm',
    sessions: [{ name: 'wc-t-local-live-lead', role: 'lead', cli: 'claude', live: true, transcript_path: liveLocal }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const hubLive = {
    now: () => now,
    transcripts: new Map(),
    threadSnapshot: async () => liveThread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      liveRoutes.push(route);
      return route.includes('?known=g0%3A0') ? { unchanged: true, gen: 'g0', end: 0 } : { offset: 0, data: '', gen: 'g0', end: 0 };
    },
  };

  await fsPromises.writeFile(liveLocal, '');
  const l1 = await conditionalChat(hubLive, 't-local-live', { cache });
  assert.equal(l1.status, 200);
  const l2 = await conditionalChat(hubLive, 't-local-live', { ifNoneMatch: l1.etag, cache });
  assert.equal(l2.status, 304);
  assert.equal(l2.cacheHit, true);
  assert.equal(liveRoutes[1], '/v1/sessions/wc-t-local-live-lead/transcript?known=g0%3A0&tail=1');

  await fsPromises.writeFile(liveLocal, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'live-local-appeared' } }]));
  const l3 = await conditionalChat(hubLive, 't-local-live', { ifNoneMatch: l1.etag, cache });
  assert.equal(l3.status, 200);
  assert.deepEqual(JSON.parse(l3.bodyBytes.toString('utf8')).items.map((i) => i.text), ['live-local-appeared']);
  assert.equal(hubLive.transcripts.size, 0);
});

test('conditionalChat does not return 304 when machine transcript checks fail, return malformed/conflicting receipts, or miss cache, and recovers cleanly', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const fsPromises = require('node:fs/promises');
  const dir = await makeTemp('chat-r4-proof-');
  const localTranscript = path.join(dir, 'live.jsonl');

  const bigRows = Array.from({ length: 500 }, (_, i) => [
    { type: 'user', origin: { kind: 'human' }, timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}.000Z`, message: { role: 'user', content: `Prompt ${i}` } },
    { type: 'assistant', timestamp: `2026-01-01T00:01:${String(i % 60).padStart(2, '0')}.000Z`, message: { role: 'assistant', content: [{ type: 'text', text: `Reply ${i}` }] } },
  ]).flat();
  const populatedRaw = lines(bigRows);

  // 1. Large cached live populated fixture: transport failure, malformed receipts, no-gen empty conflict, miss-path, and recovery
  let mode = 'ok';
  let decorateCalls = 0;
  let now = 1_000;
  const popThread = deepFreeze({
    id: 't-r4-pop',
    machine: 'm',
    sessions: [{ name: 'wc-t-r4-pop-lead', role: 'lead', cli: 'claude', live: true }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const popHub = {
    now: () => now,
    transcripts: new Map(),
    threadSnapshot: async () => popThread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      if (mode === 'throw') throw new Error('machine timeout');
      if (mode === 'null') return null;
      if (mode === 'empty-obj') return {};
      if (mode === 'bad-data') return { data: 123 };
      if (mode === 'bad-unchanged') return { unchanged: true };
      if (mode === 'nogen-empty') return { offset: 0, data: '' };
      return route.includes('?known=g-big%3A500')
        ? { unchanged: true, gen: 'g-big', end: 500 }
        : { data: populatedRaw, gen: 'g-big', end: 500 };
    },
  };
  const cache = new ChatResponseCache({ maxBytes: 8 * 1024 * 1024, maxEntries: 16 });
  const decorate = () => { decorateCalls++; };

  const p1 = await conditionalChat(popHub, 't-r4-pop', { cache, decorate });
  assert.equal(p1.status, 200);
  assert.equal(JSON.parse(p1.bodyBytes.toString('utf8')).items.length, 1000);
  assert.equal(decorateCalls, 1);

  const p2 = await conditionalChat(popHub, 't-r4-pop', { ifNoneMatch: p1.etag, cache, decorate });
  assert.equal(p2.status, 304);
  assert.equal(p2.cacheHit, true);
  assert.equal(decorateCalls, 1);

  for (const failureMode of ['throw', 'throw', 'null', 'empty-obj', 'bad-data', 'bad-unchanged', 'nogen-empty']) {
    mode = failureMode;
    const failedRes = await conditionalChat(popHub, 't-r4-pop', { ifNoneMatch: p1.etag, cache, decorate });
    assert.equal(failedRes.status, 200, `mode=${failureMode} must rebuild and return 200 instead of 304`);
    assert.equal(failedRes.cacheHit, false);
    assert.equal(JSON.parse(failedRes.bodyBytes.toString('utf8')).items.length, 1000, `mode=${failureMode} must preserve populated content`);
    assert.equal(popHub.transcripts.get('m/wc-t-r4-pop-lead').parsed.length, 1000, `mode=${failureMode} must not lose cached transcript`);
  }

  // Miss path while machine is failing (hub.transcripts still has populated entry, cache cleared): must not publish or fallback304
  cache.clear();
  mode = 'throw';
  const missFail = await conditionalChat(popHub, 't-r4-pop', { ifNoneMatch: p1.etag, cache, decorate });
  assert.equal(missFail.status, 200);
  assert.equal(missFail.cacheHit, false);
  assert.equal(JSON.parse(missFail.bodyBytes.toString('utf8')).items.length, 1000);
  assert.equal(cache.entries.size, 0, 'unproved miss must not populate response cache');

  // Machine resumes: miss path rebuilds once, then subsequent healthy conditional checks return 304 without reassembly
  mode = 'ok';
  const afterResume = await conditionalChat(popHub, 't-r4-pop', { cache, decorate });
  assert.equal(afterResume.status, 200);
  const decBeforeHealthy = decorateCalls;
  const resumedHit = await conditionalChat(popHub, 't-r4-pop', { ifNoneMatch: afterResume.etag, cache, decorate });
  assert.equal(resumedHit.status, 304);
  assert.equal(resumedHit.cacheHit, true);
  assert.equal(decorateCalls, decBeforeHealthy, 'healthy check after recovery must return 304 without reassembly');

  // Also verify direct cached-hit recovery without cache.clear(): fail -> resume -> immediate 304 without reassembly
  mode = 'throw';
  const hitFail = await conditionalChat(popHub, 't-r4-pop', { ifNoneMatch: afterResume.etag, cache, decorate });
  assert.equal(hitFail.status, 200);
  const decAfterHitFail = decorateCalls;
  mode = 'ok';
  const immediateRecoveryHit = await conditionalChat(popHub, 't-r4-pop', { ifNoneMatch: afterResume.etag, cache, decorate });
  assert.equal(immediateRecoveryHit.status, 304);
  assert.equal(immediateRecoveryHit.cacheHit, true);
  assert.equal(decorateCalls, decAfterHitFail, 'recovery on cached entry must return 304 without reassembly');

  // 2. Valid empty live fixture when subsequent check fails -> 200, then recovers -> 304
  let emptyMode = 'ok';
  let emptyDecorateCalls = 0;
  const emptyThread = deepFreeze({
    id: 't-r4-empty',
    machine: 'm',
    sessions: [{ name: 'wc-t-r4-empty-lead', role: 'lead', cli: 'claude', live: true }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const emptyHub = {
    now: () => now,
    transcripts: new Map(),
    threadSnapshot: async () => emptyThread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      if (emptyMode === 'throw') throw new Error('machine down');
      if (emptyMode === 'bad-unchanged') return { unchanged: true };
      return route.includes('?known=g0%3A0') ? { unchanged: true, gen: 'g0', end: 0 } : { offset: 0, data: '', gen: 'g0', end: 0 };
    },
  };
  const emptyDecorate = () => { emptyDecorateCalls++; };
  const em1 = await conditionalChat(emptyHub, 't-r4-empty', { cache, decorate: emptyDecorate });
  assert.equal(em1.status, 200);
  assert.deepEqual(JSON.parse(em1.bodyBytes.toString('utf8')).items, []);
  const em2 = await conditionalChat(emptyHub, 't-r4-empty', { ifNoneMatch: em1.etag, cache, decorate: emptyDecorate });
  assert.equal(em2.status, 304);
  assert.equal(em2.cacheHit, true);
  assert.equal(emptyDecorateCalls, 1);

  for (const failureMode of ['throw', 'bad-unchanged']) {
    emptyMode = failureMode;
    const emFail = await conditionalChat(emptyHub, 't-r4-empty', { ifNoneMatch: em1.etag, cache, decorate: emptyDecorate });
    assert.equal(emFail.status, 200, `empty fixture mode=${failureMode} must not return 304`);
    assert.deepEqual(JSON.parse(emFail.bodyBytes.toString('utf8')).items, []);
  }
  const decBeforeEmptyResume = emptyDecorateCalls;
  emptyMode = 'ok';
  const emResume = await conditionalChat(emptyHub, 't-r4-empty', { ifNoneMatch: em1.etag, cache, decorate: emptyDecorate });
  assert.equal(emResume.status, 304);
  assert.equal(emResume.cacheHit, true);
  assert.equal(emptyDecorateCalls, decBeforeEmptyResume);

  // 3. Ended populated session receiving no-gen empty receipt after 30s TTL must not refresh TTL or return 304
  let endedMode = 'ok';
  let endedNow = 1_000;
  let endedCalls = 0;
  const endedThread = deepFreeze({
    id: 't-r4-ended-pop',
    machine: 'm',
    sessions: [{ name: 'wc-t-r4-ended-pop-lead', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z' }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const endedHub = {
    now: () => endedNow,
    transcripts: new Map(),
    threadSnapshot: async () => endedThread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      endedCalls++;
      if (endedMode === 'nogen-empty') return { offset: 0, data: '' };
      return route.includes('?known=g-end%3A500') ? { unchanged: true, gen: 'g-end', end: 500 } : { data: populatedRaw, gen: 'g-end', end: 500 };
    },
  };
  const en1 = await conditionalChat(endedHub, 't-r4-ended-pop', { cache });
  assert.equal(en1.status, 200);
  endedNow += 31_000;
  endedMode = 'nogen-empty';
  const enConflict = await conditionalChat(endedHub, 't-r4-ended-pop', { ifNoneMatch: en1.etag, cache });
  assert.equal(enConflict.status, 200);
  assert.equal(JSON.parse(enConflict.bodyBytes.toString('utf8')).items.length, 1000);
  // 5s later, ended session must STILL revalidate (TTL was not refreshed by conflicting no-gen empty)
  endedNow += 5_000;
  endedMode = 'ok';
  const enRecover = await conditionalChat(endedHub, 't-r4-ended-pop', { ifNoneMatch: en1.etag, cache });
  assert.equal(enRecover.status, 304);
  assert.equal(endedCalls, 3);

  // 4. Local fallback on failed machine (no hub.transcripts entry) must not trigger fallback304 and must pick up late edits
  await fsPromises.writeFile(localTranscript, lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'local-1' } }]));
  const localFailThread = deepFreeze({
    id: 't-r4-local',
    machine: 'm',
    sessions: [{ name: 'wc-t-r4-local-lead', role: 'lead', cli: 'claude', live: true, transcript_path: localTranscript }],
    cards: [],
    pinned: {},
    queues: {},
  });
  const localFailHub = {
    now: () => now,
    transcripts: new Map(),
    threadSnapshot: async () => localFailThread,
    state: { settings: async () => null },
    call: async () => { throw new Error('machine down'); },
  };
  const lf1 = await conditionalChat(localFailHub, 't-r4-local', { cache });
  assert.equal(lf1.status, 200);
  const lf2 = await conditionalChat(localFailHub, 't-r4-local', { ifNoneMatch: lf1.etag, cache });
  assert.equal(lf2.status, 200, 'unproved local fallback must not return fallback304');
  await fsPromises.writeFile(localTranscript, lines([
    { type: 'user', origin: { kind: 'human' }, message: { content: 'local-1' } },
    { type: 'user', origin: { kind: 'human' }, message: { content: 'local-2-late' } },
  ]));
  const lf3 = await conditionalChat(localFailHub, 't-r4-local', { ifNoneMatch: lf1.etag, cache });
  assert.equal(lf3.status, 200);
  assert.deepEqual(JSON.parse(lf3.bodyBytes.toString('utf8')).items.map((i) => i.text), ['local-1', 'local-2-late']);
});

test('concurrent healthy and failed conditionalChat reads keep freshness proof request-local', async () => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const raw = lines([{ type: 'user', origin: { kind: 'human' }, message: { content: 'concurrent-msg' } }]);
  const thread = deepFreeze({
    id: 't-r4-concurrent',
    machine: 'm',
    sessions: [{ name: 'wc-t-r4-concurrent-lead', role: 'lead', cli: 'claude', live: true }],
    cards: [],
    pinned: {},
    queues: {},
  });

  let callIndex = 0;
  let releaseFailed;
  const failedGate = new Promise((resolve) => { releaseFailed = resolve; });
  let failedStarted;
  const failedReady = new Promise((resolve) => { failedStarted = resolve; });

  const hub = {
    now: () => 1_000,
    transcripts: new Map(),
    threadSnapshot: async () => thread,
    state: { settings: async () => null },
    call: async (_m, route) => {
      callIndex++;
      if (callIndex === 1) return { data: raw, gen: 'g1', end: 10 };
      if (callIndex === 2) {
        failedStarted();
        await failedGate;
        throw new Error('request-2 failed');
      }
      return route.includes('?known=g1%3A10') ? { unchanged: true, gen: 'g1', end: 10 } : { data: raw, gen: 'g1', end: 10 };
    },
  };
  const cache = new ChatResponseCache();
  const seed = await conditionalChat(hub, 't-r4-concurrent', { cache });
  assert.equal(seed.status, 200);

  // Start request 2 (will fail), wait until it is in-flight, then run request 3 (healthy)
  const failedReq = conditionalChat(hub, 't-r4-concurrent', { ifNoneMatch: seed.etag, cache });
  await failedReady;
  const healthyReq = await conditionalChat(hub, 't-r4-concurrent', { ifNoneMatch: seed.etag, cache });
  assert.equal(healthyReq.status, 304, 'concurrent healthy read must still succeed with 304');
  assert.equal(healthyReq.cacheHit, true);

  releaseFailed();
  const failedRes = await failedReq;
  assert.equal(failedRes.status, 200, 'concurrent healthy read must not certify failed read as 304');
  assert.equal(failedRes.cacheHit, false);
  assert.deepEqual(JSON.parse(failedRes.bodyBytes.toString('utf8')).items.map((i) => i.text), ['concurrent-msg']);
});

test('initialization renders succession and restart contexts without the marker', () => {
  const { renderTurn } = require('../../connectors/hub-common');
  const replies = [{ type: 'assistant', text: 'Ready' }];
  const succession = renderTurn({ human: '[wc:init]\n[wc:context succession]\n{"predecessor":{"name":"old-lead"}}', replies, at: 'now' }, {});
  assert.deepEqual(succession, [{ type: 'context', text: 'Lead took over from old-lead (account change)', context: 'succession', at: 'now' }, ...replies]);
  const restart = renderTurn({ human: '[wc:init]\n[wc:context restart]\n{}', replies, at: 'now' }, {});
  assert.deepEqual(restart, [{ type: 'context', text: 'Lead restarted', context: 'restart', at: 'now' }, ...replies]);
});

test('compact projection pages visible rows in renderer order and preserves metadata', () => {
  const { projectChat, normalizeQuery, RevisionIndex } = require('../app/compact.js');
  const query = (text = '') => normalizeQuery(new URLSearchParams(text));
  const at = (n) => new Date(1700000000000 + n * 1000).toISOString();
  const items = Array.from({ length: 75 }, (_, i) => ({ type: i === 0 ? 'human' : 'assistant', id: `m${i}`, queue_id: i === 0 ? 'q0' : undefined, text: `message ${i}`, at: at(i + 1) }));
  const cards = [{ id: 'hidden', kind: 'message', at: at(10) }, { id: 'tie', kind: 'question', at: at(20), created_at: at(20) }, { id: 'pin', kind: 'progress', at: at(21), created_at: at(21) }];
  const legacy = { thread: { id: 't', sessions: [], sent: [{ text: 'long' }], cards, pinned: {} }, items, cards, pinned: [cards[2]], asides: [], taken_back: [], documents: [], queued: 0 };
  const index = new RevisionIndex();
  const project = (result, q = '') => projectChat(result, query(q), { revisionIndex: index, sequence: index.begin() });
  const latest = project(legacy, 'pending=q0,q0');
  assert.equal(latest.page.rows.length, 50);
  assert.deepEqual(latest.delivered, ['q0']);
  assert.equal(latest.thread.sent, undefined);
  assert.equal(latest.thread.cards, undefined);
  assert.deepEqual(latest.pinned, ['pin']);
  assert.equal(latest.card_bodies.pin.id, 'pin');
  const older = project(legacy, `older=${latest.page.older}`);
  const all = [...older.page.rows, ...latest.page.rows];
  assert.equal(all.length, 77);
  assert.equal(older.page.older, null);
  assert.ok(older.page.newer);
  assert.equal(all.findIndex((r) => r.item?.id === 'm19') + 1, all.findIndex((r) => r.card_id === 'tie'));
  assert.equal(all.filter((r) => r.card_id === 'hidden').length, 0);
  assert.equal(project(legacy, `newer=${older.page.newer}`).page.rows[0].key, latest.page.rows[0].key);
  assert.ok(project(legacy, 'item=m5').page.rows.some((r) => r.item?.id === 'm5'));
  assert.ok(project(legacy, 'card=tie').page.rows.some((r) => r.card_id === 'tie'));
  assert.ok(project(legacy, `row=${encodeURIComponent(older.page.rows[0].key)}`).page.rows.some((r) => r.key === older.page.rows[0].key));
  assert.throws(() => project(legacy, 'item=missing'), /not found/);
  assert.throws(() => query('older=a&newer=b'), /exclusive/);
  const appended = { ...legacy, items: [...items, { type: 'assistant', id: 'new', text: 'new', at: at(90) }] };
  assert.equal(project(appended).page.revision, latest.page.revision);
  const edited = { ...appended, items: appended.items.map((item, i) => i === 1 ? { ...item, text: 'changed' } : item) };
  assert.notEqual(project(edited).page.revision, latest.page.revision);
  const reset = { ...edited, thread: { ...edited.thread, imported: { at: at(30) } } };
  const after = project(reset);
  assert.notEqual(after.page.revision, latest.page.revision);
  assert.ok(after.page.rows.every((r) => !r.item || Date.parse(r.item.at) >= Date.parse(at(30))));
});

test('compact projection omits empty human messages but retains attachment-only rows', () => {
  const { projectChat } = require('../app/compact.js');
  const items = [
    { type: 'human', text: '  ', at: '2026-01-01T00:00:01Z' },
    { type: 'human', text: '[attached: /tmp/file]', at: '2026-01-01T00:00:02Z' },
  ];
  const data = { thread: { id: 'empty-human', cards: [], sessions: [] }, items, cards: [], pinned: [], asides: [], taken_back: [], documents: [], queued: 0 };
  const result = projectChat(data, { mode: 'latest', pending: [], pendingAt: [] });
  assert.deepEqual(result.page.rows.map((row) => row.item.text), ['[attached: /tmp/file]']);
});

test('compact revision index rejects stale request publication', () => {
  const { RevisionIndex } = require('../app/compact.js');
  const index = new RevisionIndex();
  const older = index.begin(), newer = index.begin();
  const row = (text) => [{ key: 'a', item: { text } }];
  const current = index.revision('t', null, row('new'), newer);
  index.revision('t', null, row('old'), older);
  assert.equal(index.revision('t', null, [...row('new'), { key: 'b', item: { text: 'append' } }], index.begin()), current);
});

test('chat cache rechecks pending discovery after alias changes and a saved slug', async t => {
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const cache = new ChatResponseCache();
  let thread = deepFreeze({
    id: 'discovery', machine: 'workstation', slug: null,
    sessions: [], cards: [], queues: {}, pinned: {},
  });
  // An old record can contain the field. The projection must ignore it for target PRs.
  const target = deepFreeze({ ...thread, id: 'target', target_pr: { url: 'https://example.test/pull/1' }, plan_discovery_pending: true });
  const registry = { workstation: {}, another: {} };
  let localMachine = 'another';
  const hub = {
    threadSnapshot: async id => id === target.id ? target : thread,
    state: {
      settings: async () => null,
      machines: async () => registry,
      resolveMachine: async (machines, name) => machines[name === 'hub' ? localMachine : name],
    },
    client: { call: async () => ({}) },
  };
  const read = (id, ifNoneMatch) => conditionalChat(hub, id, { cache, ifNoneMatch });
  const parse = response => JSON.parse(response.bodyBytes).thread;

  const remote = await read(thread.id);
  assert.equal(remote.status, 200);
  assert.equal(parse(remote).plan_discovery_pending, true);
  const hit = await read(thread.id, remote.etag);
  assert.equal(hit.status, 304);
  assert.equal(hit.cacheHit, true);
  t.diagnostic(`Pending conditional read returned ${hit.status} with cacheHit=${hit.cacheHit}`);
  assert.equal(Object.hasOwn(parse(await read(target.id)), 'plan_discovery_pending'), false);

  localMachine = 'workstation';
  const local = await read(thread.id, remote.etag);
  assert.equal(local.status, 200);
  assert.equal(Object.hasOwn(parse(local), 'plan_discovery_pending'), false);
  assert.equal((await read(thread.id, local.etag)).cacheHit, true);

  localMachine = 'another';
  const pending = await read(thread.id, local.etag);
  assert.equal(pending.status, 200);
  assert.equal(pending.etag, remote.etag);
  assert.equal(parse(pending).plan_discovery_pending, true);
  assert.equal((await read(thread.id, pending.etag)).cacheHit, true);

  thread = deepFreeze({ ...thread, slug: 'example' });
  const fresh = await read(thread.id, pending.etag);
  assert.equal(fresh.status, 200);
  assert.equal(fresh.cacheHit, false);
  assert.notEqual(fresh.etag, pending.etag);
  assert.equal(parse(fresh).slug, 'example');
  assert.equal(Object.hasOwn(parse(fresh), 'plan_discovery_pending'), false);
  t.diagnostic(`Saved snapshot returned ${fresh.status} with cacheHit=${fresh.cacheHit}, a fresh ETag, and slug ${parse(fresh).slug}`);
});

test('chat cache bounds variants and invalidates all variants for a thread', () => {
  const { ChatResponseCache } = require('../app/chat-cache.js');
  const cache = new ChatResponseCache({ maxEntries: 2 });
  const put = (key) => { const token = cache.beginRead(key); cache.setIfUnchanged(key, token, { etag: 'x', bodyBytes: Buffer.from('x'), deps: {} }); cache.endRead(token); };
  put('t'); put('t\0latest'); put('t\0older');
  assert.equal(cache.stats().entries, 2);
  const pending = cache.beginRead('t\0pending');
  cache.invalidate('t');
  assert.equal(cache.stats().entries, 0);
  assert.equal(cache.isTokenCurrent('t\0pending', pending), false);
  cache.endRead(pending);
});

test('synthetic long thread measures legacy identity, compact identity and actual gzip transfer', async (t) => {
  const http = require('node:http');
  const { gunzipSync } = require('node:zlib');
  const { startWorld } = require('./helpers/app-threads-world.js');
  const world = await startWorld();
  t.after(() => world.close());
  const thread = await world.make({ cli: 'claude' });
  const stamp = (second) => new Date(Date.UTC(2026, 0, 1) + second * 1000).toISOString();
  const oldLead = { ...world.lead(thread.id), name: `wc-${thread.id}-lead-old`, live: false, end_reason: 'stopped' };
  const history = (start, count) => Array.from({ length: count }, (_, n) => [
    { type: 'file-history-snapshot', text: 'synthetic kept input, not a displayed transcript row '.repeat(1215) },
    { type: 'user', origin: { kind: 'human' }, timestamp: stamp(start + 2 * n), message: { content: `Synthetic prompt ${start + n}` } },
    { type: 'assistant', timestamp: stamp(start + 2 * n + 1), message: { content: [{ type: 'text', text: `Synthetic reply ${start + n} ` + 'Detailed fixture text. '.repeat(42) }] } },
  ]).flat().map((row) => JSON.stringify(row) + '\n').join('');
  const oldTranscript = history(1900, 116);
  const recentTranscript = history(5000, 116);
  world.machine.sessions.set(oldLead.name, { ...oldLead, transcript: oldTranscript, transcriptGeneration: 'old-fixture' });
  Object.assign(world.machine.sessions.get(world.lead(thread.id).name), { transcript: recentTranscript, transcriptGeneration: 'recent-fixture' });
  await world.patch(thread.id, (state) => {
    state.sessions.unshift(oldLead);
    for (let n = 0; n < 195; n++) state.sessions.push({ name: `wc-${thread.id}-worker-${n + 1}`, role: 'worker', live: false, status: 'stopped' });
    state.cards.push(...Array.from({ length: 642 }, (_, n) => ({
      id: `fixture-card-${n}`, kind: 'progress', at: stamp(n), summary: 'Historical card data. '.repeat(40),
      stage: 'build', done: 1, total: 1, machines: ['hub'],
    })));
    state.sent = Array.from({ length: 345 }, (_, n) => ({
      submit_id: `fixture-send-${n}`, source: 'user', at: stamp(n + 800),
      text: 'Durable user history. '.repeat(110) + n,
    }));
  });
  const fixtureBytes = Buffer.byteLength(oldTranscript) + Buffer.byteLength(recentTranscript);
  assert.ok(fixtureBytes >= 14_800_000 && fixtureBytes < 16_000_000, `unexpected fixture size: ${fixtureBytes}`);

  // Direct fixture writes enter the snapshot cache after the external-writer settle window.
  await require('node:timers/promises').setTimeout(2100);

  const request = (compact, acceptEncoding, etag) => new Promise((resolve, reject) => {
    const url = new URL(`${world.server.url}/api/threads/${thread.id}/chat`);
    url.searchParams.set('token', world.server.token);
    if (compact) url.searchParams.set('compact', '1');
    const headers = { 'accept-encoding': acceptEncoding };
    if (etag) headers['if-none-match'] = etag;
    const req = http.get(url, { headers }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.setTimeout(15_000, () => req.destroy(new Error('chat fixture timed out')));
  });
  const legacy = await request(false, 'identity');
  const compact = await request(true, 'gzip;q=0, *;q=1');
  const gzip = await request(true, 'gzip');
  t.diagnostic(`Synthetic kept history ${fixtureBytes} B. Legacy identity ${legacy.body.length} B. Compact identity ${compact.body.length} B. Compact gzip on wire ${gzip.body.length} B.`);
  assert.equal(legacy.status, 200);
  assert.equal(compact.status, 200);
  assert.equal(gzip.status, 200);
  assert.deepEqual(gunzipSync(gzip.body), compact.body);
  assert.match(gzip.headers.vary, /accept-encoding/i);
  assert.equal(gzip.headers['content-encoding'], 'gzip');
  assert.equal(compact.headers['content-encoding'], undefined);
  assert.equal(new Set([legacy.headers.etag, compact.headers.etag, gzip.headers.etag]).size, 3);
  const old = JSON.parse(legacy.body), recent = JSON.parse(compact.body);
  assert.equal(old.thread.cards.length, 642);
  assert.equal(old.thread.sent.length, 345);
  assert.equal(old.thread.sessions.length, 197);
  assert.equal(recent.thread.sessions.length, 2);
  assert.equal(recent.page.rows.length, 50);
  assert.equal(recent.thread.sent, undefined);
  assert.equal(recent.thread.cards, undefined);
  assert.equal(recent.notice_revision, undefined);
  assert.ok(compact.body.length < legacy.body.length / 4);
  assert.ok(gzip.body.length < compact.body.length);

  const gzip304 = await request(true, 'gzip', gzip.headers.etag);
  const identity304 = await request(true, 'identity', compact.headers.etag);
  for (const response of [gzip304, identity304]) {
    assert.equal(response.status, 304);
    assert.equal(response.body.length, 0);
    assert.match(response.headers.vary, /accept-encoding/i);
  }
  assert.equal((await request(true, 'gzip', compact.headers.etag)).status, 200);
  assert.equal((await request(true, 'identity', legacy.headers.etag)).status, 200);
});

test('compact assistant discovery and warm notice deltas are independent of the chat window', async () => {
  const { PassThrough } = require('node:stream');
  const { handle } = require('../app/routes.js');
  const { ChatResponseCache, conditionalChat } = require('../app/chat-cache.js');
  const { createNoticeIndex } = require('../app/assistant-notices.js');
  const cache = new ChatResponseCache();
  const index = createNoticeIndex();
  const thread = deepFreeze({ id: 'asst-notices', assistant: true, machine: 'hub', cards: [], pinned: {}, sessions: [{ name: 'notice-lead', role: 'lead', live: true, cli: 'claude' }] });
  const original = Array.from({ length: 51 }, (_, n) => ({
    type: 'notice', id: `notice-${n}`, at: new Date(Date.UTC(2025, 0, 1) + n * 1000).toISOString(), text: `Notice body ${n}`,
  }));
  index.seed([{ id: 'source-thread', _assistant_notices: original }]);
  const line = (text) => JSON.stringify({ type: 'user', timestamp: '2026-01-01T12:00:00.000Z', origin: { kind: 'human' }, message: { content: text } }) + '\n';
  let raw = Array.from({ length: 60 }, (_, n) => line('Chat body ' + n)).join('');
  const hub = {
    assistantNotices: index,
    state: { settings: async () => ({ assistant: 'on' }) },
    threadSnapshot: async () => thread,
    conditionalChat: (id, options) => conditionalChat(hub, id, { ...options, cache }),
    async call(_machine, route) {
      const { searchParams } = new URL(route, 'http://127.0.0.1');
      const known = searchParams.get('known'), end = Buffer.byteLength(raw), gen = 'notice-fixture';
      if (known === `${gen}:${end}`) return { unchanged: true, gen, end };
      const start = searchParams.has('tail') ? Number(searchParams.get('offset')) : 0;
      return { data: Buffer.from(raw).subarray(start).toString(), gen, end, start };
    },
  };
  async function request(query = '') {
    const req = Object.assign(new PassThrough(), { method: 'GET', headers: {} });
    req.end();
    let status, json;
    const res = { writeHead(code) { status = code; }, end(body) { json = JSON.parse(body); } };
    await handle(hub, req, res, new URL('http://127.0.0.1/wheelchair/api/threads/asst-notices/chat?compact=1' + query));
    assert.equal(status, 200);
    return json;
  }
  const first = await request();
  assert.equal(first.page.rows.length, 50);
  assert.equal(first.page.rows.some((row) => row.item.type === 'notice'), false);
  assert.equal(first.notices, undefined);
  const discovery = await request('&notice_page=start');
  assert.equal(discovery.notices.length, 50);
  assert.equal(discovery.notices[0].id, 'notice-0');
  assert.deepEqual((await request('&notice_page=' + encodeURIComponent(discovery.next))).notices.map((notice) => notice.id), ['notice-50']);
  const since = '&notice_since=' + encodeURIComponent(first.notice_revision);
  raw += line('Synthetic warm append');
  const next = await request();
  assert.equal(next.page.rows.at(-1).item.text, 'Synthetic warm append');
  assert.equal(next.notice_revision, first.notice_revision);
  assert.deepEqual((await request(since)).notices, []);
  index.onThreadWrite({ id: 'source-thread', _assistant_notices: [...original.slice(1), { ...original[0], id: 'backdated', at: '2024-01-01T00:00:00.000Z' }] });
  const delta = await request(since);
  assert.deepEqual(delta.notices.map((notice) => notice.id), ['backdated']);
  assert.deepEqual(delta.removed, ['notice-0']);
  assert.equal(delta.reset, false);
});

test('cold kept-transcript chat requests complete records and keeps that boundary when unchanged', async () => {
  const { sessionChatItemsWithProof } = require('../app/chat.js');
  const row = (content) => JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content } });
  const complete = row('Complete record') + '\n';
  const disk = complete + row('Valid JSON without a newline');
  const end = Buffer.byteLength(complete);
  const queries = [];
  const hub = { async call(_machine, route) {
    const query = new URL(route, 'http://127.0.0.1').searchParams;
    queries.push(query);
    if (query.get('known') === `g:${end}`) return { unchanged: true, gen: 'g', end };
    if (query.get('tail') === '1') return { data: complete, gen: 'g', start: 0, end };
    return { data: disk, gen: 'g', end: Buffer.byteLength(disk) };
  } };
  const thread = { id: 'cold-complete', machine: 'm' };
  const session = { name: 'wc-cold-complete-lead', cli: 'claude', live: true };
  const cold = await sessionChatItemsWithProof(hub, thread, session);
  const again = await sessionChatItemsWithProof(hub, thread, session);
  assert.equal(queries[0].get('tail'), '1');
  assert.equal(queries[1].get('known'), `g:${end}`);
  assert.deepEqual(cold.items.map((item) => item.text), ['Complete record']);
  assert.strictEqual(again.items, cold.items);
});

const galleryProjection = (() => {
  const { projectChat, normalizeQuery, RevisionIndex } = require('../app/compact.js');
  const at = n => new Date(1700000000000 + n * 1000).toISOString();
  const card = (id, n, extra = {}) => ({ id, kind: 'artifact', format: 'mockup', plan: 'p', artifact: id, at: at(n), ...extra });
  const item = n => ({ type: 'assistant', id: `m${n}`, text: `message ${n}`, at: at(n) });
  const fixture = (cards = [], items = [], gallery) => ({ thread: { id: 'gallery-test', cards, gallery }, cards, items, pinned: [], asides: [], taken_back: [], documents: [], queued: 0 });
  const index = new RevisionIndex();
  const project = (result, q = '') => projectChat(result, normalizeQuery(new URLSearchParams(q)), { revisionIndex: index, sequence: index.begin() });
  return { at, card, item, fixture, project };
})();

test('gallery projection 1: empty thread has no gallery', () => {
  const { fixture, item, project } = galleryProjection;
  const p = project(fixture([], [item(1)]));
  assert.equal(p.gallery, undefined);
  assert.equal(p.page.rows.some(r => r.gallery), false);
});

test('gallery projection 2: interleaved mockups share first row', () => {
  const { card, item, fixture, project } = galleryProjection;
  const p = project(fixture([card('a', 2.5), card('b', 5.5), card('c', 8.5)], Array.from({length: 10}, (_, i) => item(i + 1))));
  assert.deepEqual(p.page.rows.filter(r => r.gallery), [{key: 'gallery', gallery: true}]);
  assert.equal(p.page.rows.findIndex(r => r.key === 'gallery'), 2);
  assert.deepEqual(p.page.rows.filter(r => r.item).map(r => r.item.id), Array.from({length: 10}, (_, i) => `m${i + 1}`));
  assert.equal(p.page.rows.some(r => r.card_id), false);
  assert.deepEqual(Object.keys(p.card_bodies), ['a', 'b', 'c']);
});

test('gallery projection 3: older page contains one row while every page carries members', () => {
  const { card, item, fixture, project } = galleryProjection;
  const f = fixture([card('a', 1.5), card('b', 100.5)], Array.from({length: 120}, (_, i) => item(i + 1)));
  const latest = project(f), middle = project(f, `older=${latest.page.older}`), old = project(f, `older=${middle.page.older}`);
  assert.equal(latest.page.rows.some(r => r.gallery), false);
  assert.deepEqual(Object.keys(latest.gallery.members), ['a', 'b']);
  const rows = [...old.page.rows, ...middle.page.rows, ...latest.page.rows];
  assert.equal(rows.filter(r => r.key === 'gallery').length, 1);
  assert.equal(new Set(rows.map(r => r.key)).size, rows.length);
  assert.deepEqual(old.gallery, latest.gallery);
});

test('gallery projection 4: card target selects newest containing version', () => {
  const { card, item, fixture, project } = galleryProjection;
  const cards = [card('a', 1.5), card('b', 2.5)];
  const f = fixture(cards, Array.from({length: 120}, (_, i) => item(i + 1)), {current: 'v2', versions: [{id: 'v1', members: ['a']}, {id: 'v2', members: ['b', 'a']}]});
  const p = project(f, 'card=a');
  assert.ok(p.page.rows.some(r => r.gallery));
  assert.deepEqual(p.gallery_target, {card: 'a', version: 'v2', index: 1});
});

test('gallery projection 5: publication changes revision without moving row', () => {
  const { card, item, fixture, project } = galleryProjection;
  const a = card('a', 2), b = card('b', 5);
  const first = project(fixture([a], [item(1), item(3)], {current: 'v1', versions: [{id: 'v1', members: ['a']}]}));
  const second = project(fixture([a, b], [item(1), item(3)], {current: 'v2', versions: [{id: 'v1', members: ['a']}, {id: 'v2', members: ['a', 'b']}]}));
  assert.equal(first.page.rows.findIndex(r => r.key === 'gallery'), second.page.rows.findIndex(r => r.key === 'gallery'));
  assert.equal(second.gallery.current, 'v2');
  assert.notEqual(first.page.revision, second.page.revision);
});

test('gallery projection 6: late standalone joins earlier without another row', () => {
  const { card, fixture, project } = galleryProjection;
  const a = card('a', 1), b = card('b', 2), g = {current: 'v1', versions: [{id: 'v1', members: ['a']}]};
  const first = project(fixture([a], [], g)), second = project(fixture([a, b], [], g));
  assert.equal(first.gallery.earlier, null);
  assert.deepEqual(second.gallery.earlier.members, ['b']);
  assert.deepEqual(second.page.rows, [{key: 'gallery', gallery: true}]);
});

test('gallery projection 7: retracted mockup does not anchor or join earlier', () => {
  const { card, item, fixture, project } = galleryProjection;
  const p = project(fixture([card('old', 1, {retracted_at: '2024-01-01'}), card('live', 3)], [item(2)]));
  assert.deepEqual(p.gallery.earlier.members, ['live']);
  assert.equal(p.gallery.anchor, 'live');
  assert.ok(p.page.rows.findIndex(r => r.item?.id === 'm2') < p.page.rows.findIndex(r => r.gallery));
});

test('gallery projection 8: timestamp tie follows message', () => {
  const { card, item, fixture, project } = galleryProjection;
  const p = project(fixture([card('a', 1)], [item(1)]));
  assert.deepEqual(p.page.rows.map(r => r.key), ['item:assistant:m1:1', 'gallery']);
});

test('gallery_at orders the gallery among messages', () => {
  const {at, card, item, fixture, project} = galleryProjection;
  const p = project(fixture([card('a', 1, {gallery_at: at(3.5)})], [item(2), item(3), item(4)]));
  assert.deepEqual(p.page.rows.map(r => r.key), ['item:assistant:m2:1', 'item:assistant:m3:1', 'gallery', 'item:assistant:m4:1']);
});

test('old imported gallery is placed at the cutoff', () => {
  const {at, card, item, fixture, project} = galleryProjection;
  const f = fixture([card('a', 1, {gallery_at: at(2)})], [item(3), item(5)]); f.thread.imported = {at: at(4)};
  const p = project(f); assert.deepEqual(p.page.rows.map(r => r.key), ['gallery', 'item:assistant:m5:1']); assert.equal(p.gallery.anchor, 'a');
});

test('gallery current alone changes revisions on and off the newest page', () => {
  const {card, item, fixture, project} = galleryProjection;
  for (const count of [2, 100]) {
    const f = fixture([card('a', 0), card('b', 0.5)], Array.from({length: count}, (_, i) => item(i + 1)), {current:'v1', versions:[{id:'v1',members:['a']},{id:'v2',members:['b']}]});
    const before = project(f); f.thread.gallery.current = 'v2'; const after = project(f);
    assert.equal(before.page.rows.some(r => r.gallery), count === 2); assert.notEqual(before.page.revision, after.page.revision);
  }
});

test('newer row and item pages carry the gallery view', () => {
  const {card, item, fixture, project} = galleryProjection;
  const f = fixture([card('a', 1)], Array.from({length: 100}, (_, i) => item(i + 2)));
  const old = project(f, 'row=gallery'); assert.ok(old.gallery);
  for (const q of [`newer=${old.page.newer}`, 'row=gallery', 'item=m50']) assert.deepEqual(project(f, q).gallery, old.gallery);
});

test('card mode resolves an alias to its displayed member', () => {
  const {card, fixture, project} = galleryProjection;
  const f = fixture([card('alias', 1, {artifact:'same'}), card('member', 2, {artifact:'same'})], [], {current:'v', versions:[{id:'v',label:'Agreed mockups',members:['member']}]});
  const p = project(f, 'card=alias'); assert.ok(p.page.rows.some(r => r.gallery)); assert.deepEqual(p.gallery_target, {card:'alias',version:'v',index:0});
});

test('gallery warning without mockups reaches chat and changes revision when cleared', () => {
  const { fixture, project } = galleryProjection;
  const warning = { text: 'Recovery failed.', at: '2026-01-01T00:00:00Z' };
  const f = fixture([], [], { versions: [], current: null, warning });
  const before = project(f);
  assert.deepEqual(before.gallery_warning, warning);
  assert.equal(before.gallery, undefined);
  f.thread.gallery.warning = null;
  const after = project(f);
  assert.equal(after.gallery_warning, undefined);
  assert.notEqual(after.page.revision, before.page.revision);
});

test('public thread gallery keeps nested versions with only public identity fields', () => {
  const { card, fixture, project } = galleryProjection;
  const f = fixture([card('a', 1)], [], {
    current: 'v2', warning: 'W', publications: { 'RESULT-SECRET': 'v1' }, recoveries: { 'SET-SECRET': 'v1' }, agreements: { q: { evidence: 'PRIVATE' } },
    versions: [
      { id: 'v1', label: 'Agreed mockups', created_at: '2024-01-01T00:00:00Z', members: ['a'], origin: 'publication', set_key: 'SET-SECRET', result_id: 'RESULT-SECRET', publication_meta: { caption: 'SECRET' } },
      { id: 'v2', label: null, created_at: '2024-01-02T00:00:00Z', members: ['a', 'b'], reply_id: 'r', result_id: 'RESULT-SECRET', approval: { proof: 'PRIVATE', retry: 1, request: 'PRIVATE' } },
    ],
  });
  const expected = { current: 'v2', warning: 'W', versions: [
    { id: 'v1', label: 'Agreed mockups', created_at: '2024-01-01T00:00:00Z', members: ['a'] },
    { id: 'v2', label: null, created_at: '2024-01-02T00:00:00Z', members: ['a', 'b'] } ] };
  assert.deepEqual(project(f).thread.gallery, expected);
  assert.doesNotMatch(JSON.stringify(project(f).thread.gallery), /SECRET|PRIVATE|result_id|publication|recover|set_key|proof|retry/);
});

// Design reply rows (mockup-replies T2): T1's stored replies and versions project as stable `reply:<id>` rows.
const at0 = '2024-01-01T00:00:00Z';
const replyProjection = (() => {
  const { at, card, item, fixture, project } = galleryProjection;
  const human = (id, n, text = 'change the phone') => ({ type: 'human', id, text, at: at(n), session: 'wc-x-lead' });
  // One published reply: the stored reply plus the version that carries its delta.
  const rv = (id, n, { added = [], members = added, removed = [], reordered = false, kind = 'revision', ...extra } = {}) => ({
    reply: { id, version_id: `v-${id}`, result_id: 'RESULT-SECRET', accepted_at: at(n), seq: n, kind, ...extra },
    version: { id: `v-${id}`, members, origin: 'publication', baseline: 'known', reply_id: id, result_id: 'RESULT-SECRET', publication_meta: { caption: 'SECRET' }, delta: { added, removed, reordered, order: members } },
  });
  const base = (rvs, versions, cards, items, extra = {}) => fixture(cards, items, {
    current: rvs.at(-1)?.version.id || versions.at(-1)?.id || null,
    versions: [...versions, ...rvs.map((x) => x.version)], replies: rvs.map((x) => x.reply),
    publications: { 'RESULT-SECRET': 'v1' }, agreements: {}, ...extra });
  return { at, card, item, human, rv, base, fixture, project };
})();
const keysOf = (p) => p.page.rows.map((r) => r.key);

test('reply projection 1: a mixed timeline past 50 rows on both sides finds one unsplit group per target', () => {
  const { at, card, item, rv, base, project } = replyProjection;
  const before = Array.from({ length: 60 }, (_, i) => item(i + 1)), after = Array.from({ length: 60 }, (_, i) => item(i + 101));
  const image = { id: 'img', kind: 'image', title: 'Built', path: '/p.png', mockup: { artifact: 'x', width: 390, height: 844 }, at: at(40.5) };
  const question = { id: 'q1', kind: 'question', at: at(150.5), title: 'Agree?', mockup_approval: { id: 'g1', version_id: 'v-r1', members: ['n1', 'n2'], sources: {} } };
  const cards = [card('legacy', 2.5), card('n1', 80), card('n2', 80.1), card('carried', 80.2), image, question];
  const f = base([rv('r1', 80.5, { added: ['n1', 'n2'], members: ['n1', 'n2', 'carried'], kind: 'initial' })], [], cards, [...before, ...after]);
  const pages = [project(f)];
  while (pages.at(-1).page.older) pages.push(project(f, `older=${pages.at(-1).page.older}`));
  const all = pages.flatMap((p) => p.page.rows);
  assert.equal(new Set(all.map((r) => r.key)).size, all.length);
  for (const key of ['reply:r1', 'gallery']) assert.equal(all.filter((r) => r.key === key).length, 1, key);
  assert.equal(all.filter((r) => r.card_id === 'q1').length, 1);
  assert.equal(all.filter((r) => r.card_id === 'img').length, 1);
  for (const q of ['row=reply:r1', 'card=n1', 'card=n2', 'item=m105', `newer=${Buffer.from('item:assistant:m60:1').toString('base64url')}`]) {
    const p = project(f, q);
    assert.ok(p.page.rows.length <= 50, q);
    if (!q.startsWith('newer')) assert.equal(p.page.rows.filter((r) => r.key === 'reply:r1').length, 1, q);
  }
  const p = project(f, 'card=n2');
  assert.deepEqual(p.mockup_target, { key: 'reply:r1', member: 'n2' });
  assert.deepEqual(p.gallery_target, { card: 'n2', version: 'v-r1', index: 1 });
  assert.equal(project(f, `older=${Buffer.from('reply:r1').toString('base64url')}`).page.rows.some((r) => r.key === 'reply:r1'), false);
  assert.equal(project(f, `newer=${Buffer.from('reply:r1').toString('base64url')}`).page.rows.some((r) => r.key === 'reply:r1'), false);
  // The unreplied legacy card keeps its legacy home; a carried (not added) member opens history, on the gallery row here.
  assert.equal(project(f, 'card=legacy').mockup_target, undefined);
  assert.ok(project(f, 'card=legacy').page.rows.some((r) => r.gallery));
  const carried = project(f, 'card=carried');
  assert.equal(carried.mockup_target, undefined);
  assert.deepEqual(carried.gallery_target, { card: 'carried', version: 'v-r1', index: 2 });
});

test('reply projection 2: identical user text keeps distinct public IDs and an off-page target resolves', () => {
  const { rv, base, project, human, item, card } = replyProjection;
  const items = [human('u1', 1), human('u2', 2), ...Array.from({ length: 80 }, (_, i) => item(i + 10))];
  const f = base([rv('r1', 95, { reply_to: 'u2', added: ['n1'] }), rv('r2', 96, { reply_to: 'u1', added: ['n1'] }), rv('r3', 97, { reply_to: 'unknown' })], [], [card('n1', 94)], items);
  const p = project(f);
  const rows = Object.fromEntries(p.page.rows.filter((r) => r.mockup_reply).map((r) => [r.mockup_reply.id, r.mockup_reply]));
  assert.equal(rows.r1.reply_to, 'item:human:u2:1');
  assert.equal(rows.r2.reply_to, 'item:human:u1:1');
  assert.equal('reply_to' in rows.r3, false);
  assert.equal(p.page.rows.some((r) => r.key === rows.r1.reply_to), false, 'the target is off-page');
  assert.equal(project(f, `row=${rows.r1.reply_to}`).page.rows.find((r) => r.key === rows.r1.reply_to).item.id, 'u2');
  // history.js derives its IDs with this same function, including a queued message that has no id yet.
  const { publicMessageId } = require('../app/chat-mockups.js');
  assert.equal(publicMessageId({ queue_id: 'q9', text: 'a' }), 'q9');
  assert.match(publicMessageId({ type: 'human', session: 's', at: 'x', text: 'a' }), /^m:[0-9a-f]{16}$/);
});

test('reply projection 3: persistent order by first acceptance, ties and delayed publication', () => {
  const { at, rv, base, project, item } = replyProjection;
  const items = [item(1), item(3), item(5)];
  const a = rv('r-a', 3), b = rv('r-b', 3), late = rv('r-late', 6);
  a.reply.seq = 1; b.reply.seq = 2; late.reply.seq = 3;
  const f = base([b, a, late], [], [{ id: 'c0', kind: 'needs', at: at(0.5) }, { id: 'c1', kind: 'needs', at: at(3) }], items);
  // A tied message and ordinary card stay ahead of the replies tied with them; replies follow in saved sequence.
  const expected = ['card:c0:1', 'item:assistant:m1:1', 'item:assistant:m3:1', 'card:c1:1', 'reply:r-a', 'reply:r-b', 'item:assistant:m5:1', 'reply:r-late'];
  assert.deepEqual(keysOf(project(f)), expected);
  f.thread.gallery.replies.reverse();
  assert.deepEqual(keysOf(project(f)), expected);
  const dup = rv('dup', 2);
  assert.deepEqual(keysOf(project(base([dup, rv('dup', 9)], [], [], items))).filter((k) => k.startsWith('reply:')), ['reply:dup']);
});

test('reply projection 4: append keeps the revision; authored changes, backfill and current-only moves behave', () => {
  const { rv, base, project, item } = replyProjection;
  const f = base([rv('r1', 3, { caption: 'First' })], [], [], [item(1), item(2)]);
  const first = project(f);
  const add = (x) => { f.thread.gallery.replies.push(x.reply); f.thread.gallery.versions.push(x.version); };
  // A true append of a later reply (which also moves the current pointer) keeps the revision.
  add(rv('r2', 4)); f.thread.gallery.current = 'v-r2';
  const appended = project(f);
  assert.equal(appended.page.revision, first.page.revision);
  assert.deepEqual(keysOf(appended).slice(-2), ['reply:r1', 'reply:r2']);
  f.thread.gallery.current = 'v-r1';
  assert.equal(project(f).page.revision, first.page.revision, 'the current pointer alone rewrites no reply row');
  f.thread.gallery.replies[0].caption = 'Edited';
  const edited = project(f);
  assert.notEqual(edited.page.revision, first.page.revision);
  add(rv('r0', 2.5));
  const backfilled = project(f);
  assert.notEqual(backfilled.page.revision, edited.page.revision);
  assert.deepEqual(keysOf(backfilled), ['item:assistant:m1:1', 'item:assistant:m2:1', 'reply:r0', 'reply:r1', 'reply:r2']);
});

test('reply projection 5: the full chat fallback carries the same rows as the compact pages', () => {
  const { assembleChatFromDeps } = require('../app/chat.js');
  const { rv, project, item, card, human } = replyProjection;
  const x = rv('r1', 6, { caption: 'Phone', reply_to: 'u2', notes: { n1: 'Taller', other: 'dropped' }, added: ['n1'] });
  const question = { id: 'q1', kind: 'question', title: 'Agree', at: new Date(1700000007000).toISOString(), mockups: { group_id: 'ga-1', retry_key: 'RETRY-SECRET', request: { secret: 1 }, version_id: 'v-r1', approve: 'a', swap: 's', proposed_at: 'x', members: [{ id: 'n1', version_id: 'v-r1' }] } };
  const thread = { id: 'full-t', cards: [card('n1', 5), question], sessions: [], queues: {}, sent: [], pinned: {}, asides: [], taken_back: [],
    gallery: { current: 'v-r1', versions: [x.version], publications: { 'RESULT-SECRET': 'v-r1' }, replies: [x.reply], agreements: {} } };
  const items = [human('u1', 1), human('u2', 2), item(3)];
  const deps = { thread, sessionParsed: [items], items, settings: { tool_steps: 'show' }, notices: null, parent: null, isSpecial: true, planStatus: null, board: undefined, documents: [] };
  const { result } = assembleChatFromDeps({ now: () => 0 }, deps, { now: 0, frozen: false });
  const compact = project(result);
  assert.deepEqual(result.mockup_replies.map(({ key, mockup_reply }) => ({ key, mockup_reply })), compact.page.rows.filter((r) => r.mockup_reply));
  assert.deepEqual(result.mockup_replies[0].mockup_reply, { id: 'r1', version_id: 'v-r1', members: ['n1'], caption: 'Phone', byline: 'Designer', notes: { n1: 'Taller' }, reply_to: 'item:human:u2:1', change: 'added' });
  // The question carries only its public snapshot; no stored result, retry key or request reaches either shape.
  assert.doesNotMatch(JSON.stringify(result) + JSON.stringify(compact), /RESULT-SECRET|RETRY-SECRET|SECRET|publications|"request"|retry_key|"mockups"/);
  assert.deepEqual(compact.card_bodies.q1.mockup_approval.members, ['n1']);
  assert.equal(compact.card_bodies.q1.mockup_approval.key, 'approval:ga-1');
  // An imported snapshot is read-only and shows its public settled state and version, never evidence or a live action.
  const imported = { id: 'q-imp', kind: 'question', title: 'Agree', answered: true, at: new Date(1700000008000).toISOString(),
    mockups: { group_id: 'ga-imp', version_id: 'v-r1', approve: 'a', swap: 's', proposed_at: 'x', read_only: true, members: [{ id: 'n1', version_id: 'v-r1' }] } };
  thread.cards.push(imported);
  thread.gallery.agreements = { 'q-imp': { question_id: 'q-imp', group_id: 'ga-imp', version_id: 'v-r1', at: 'AGREED-AT', decision: 'PRIVATE-DECISION', evidence: { type: 'chat', message_id: 'PRIVATE-MSG' } } };
  const again = assembleChatFromDeps({ now: () => 0 }, deps, { now: 0, frozen: false }).result;
  const body = project(again).card_bodies['q-imp'].mockup_approval;
  assert.deepEqual([body.read_only, body.state, body.agreement], [true, 'settled', { version_id: 'v-r1', at: 'AGREED-AT' }]);
  assert.deepEqual(body.sources, { n1: 'v-r1' });
  assert.doesNotMatch(JSON.stringify(project(again)), /PRIVATE-DECISION|PRIVATE-MSG/);
  thread.cards.pop(); delete thread.gallery.agreements['q-imp'];
  // Compact projection straight from the stored thread (no assembled result) gives the same reply rows.
  const raw = project({ thread, cards: thread.cards, items, pinned: [], asides: [], taken_back: [], documents: [], queued: 0 });
  assert.deepEqual(raw.page.rows.filter((r) => r.mockup_reply), compact.page.rows.filter((r) => r.mockup_reply));
});

test('reply projection 6: a pre-upgrade card keeps its legacy target after reuse; a new card goes to its first reply', () => {
  const { rv, base, project, item, card } = replyProjection;
  const items = Array.from({ length: 70 }, (_, i) => item(i + 1));
  const old = { id: 'v-old', members: ['L'], origin: 'publication', baseline: 'unavailable', delta: { added: ['L'], removed: [], reordered: false, order: ['L'] } };
  const f = base([rv('r1', 10.5, { added: ['L', 'n1'], members: ['L', 'n1'] }), rv('r2', 11.5, { added: ['n2'], members: ['L', 'n1', 'n2'] })],
    [old], [card('L', 1), card('n1', 10), card('n2', 11)], items);
  const reused = project(f, 'card=L');
  assert.equal(reused.mockup_target, undefined, 'reuse in a reply does not move the legacy home');
  assert.ok(reused.page.rows.some((r) => r.gallery));
  assert.equal(reused.gallery_target.card, 'L');
  assert.deepEqual(project(f, 'card=n1').mockup_target, { key: 'reply:r1', member: 'n1' });
  assert.deepEqual(project(f, 'card=n2').mockup_target, { key: 'reply:r2', member: 'n2' });
  // With no legacy card left live, the gallery row disappears and a retracted member still resolves to its reply.
  const g = base([rv('r1', 10.5, { added: ['n1', 'gone'], members: ['n1', 'gone'] })], [], [card('n1', 10), card('gone', 10.1, { retracted_at: at0 })], items);
  assert.equal(project(g).page.rows.some((r) => r.gallery), false);
  const gone = project(g, 'card=gone');
  assert.deepEqual(gone.mockup_target, { key: 'reply:r1', member: 'gone' });
  assert.equal(gone.card_bodies.gone.retracted_at, at0);
  assert.deepEqual(gone.page.rows.find((r) => r.mockup_reply).mockup_reply.members, ['n1', 'gone']);
});

test('reply projection 6b: removal and reorder rows carry names and order', () => {
  const { rv, base, project, item, card } = replyProjection;
  const f = base([rv('r1', 3, { added: ['a', 'b'], members: ['a', 'b'], kind: 'initial' }),
    rv('r2', 4, { members: ['a'], removed: ['b'], kind: 'removal' }), rv('r3', 5, { members: ['a', 'c'], added: ['c'], kind: 'mixed', reordered: true })],
    [], [card('a', 2, { title: 'Home' }), card('b', 2.1, { title: 'Login' }), card('c', 2.2)], [item(1)]);
  const rows = Object.fromEntries(project(f).page.rows.filter((r) => r.mockup_reply).map((r) => [r.mockup_reply.id, r.mockup_reply]));
  assert.deepEqual(rows.r2, { id: 'r2', version_id: 'v-r2', members: [], byline: 'Designer', caption: 'Design update', change: 'removed', removed_names: ['Login'] });
  assert.equal(rows.r3.change, 'mixed');
  assert.deepEqual(rows.r3.order, ['a', 'c']);
  assert.equal(rows.r1.change, 'initial');
});

test('reply projection 7: a standalone Built | Mockup card keeps its own row and both identities', () => {
  const { at, rv, base, project, item, card } = replyProjection;
  const image = { id: 'img', kind: 'image', title: 'Login', path: '/shots/login.png', mockup: { artifact: 'login', width: 390, height: 844 }, at: at(2.5) };
  const f = base([rv('r1', 4, { added: ['n1'] })], [], [card('n1', 1), image], [item(1), item(2), item(3), item(5)]);
  const p = project(f);
  assert.deepEqual(p.page.rows.filter((r) => r.card_id).map((r) => r.card_id), ['img']);
  assert.equal(p.card_bodies.img.path, '/shots/login.png');
  assert.deepEqual(p.card_bodies.img.mockup, { artifact: 'login', width: 390, height: 844 });
  assert.equal(p.card_bodies.n1.artifact, 'n1');
  const t = project(f, 'card=img');
  assert.ok(t.page.rows.some((r) => r.card_id === 'img'));
  assert.equal(t.mockup_target, undefined);
});

test('reply projection 8: approval keeps its question row; imported groups come first; private fields stay out', () => {
  const { at, rv, base, project, item, card } = replyProjection;
  const question = (id, n, approval, extra = {}) => ({ id, kind: 'question', title: 'Agree the mockups', at: at(n), mockup_approval: approval, ...extra });
  const live = question('q-live', 6, { id: 'ga-live', key: 'approval:ga-live', version_id: 'v-r1', members: ['n1', 'n2'], sources: { n1: 'v-r1' } });
  const old = question('q-old', 1, { id: 'ga-old', key: 'approval:ga-old', version_id: 'v-old', members: ['n1'], read_only: true }, { answered: true });
  const f = base([rv('r1', 5, { added: ['n1', 'n2'] }), rv('r-old', 1.5, { added: ['n1'] })], [], [card('n1', 4), card('n2', 4.1), live, old], [item(7), item(8)]);
  f.thread.imported = { at: at(3) };
  const p = project(f);
  assert.deepEqual(keysOf(p), ['card:q-old:1', 'reply:r-old', 'reply:r1', 'card:q-live:1', 'item:assistant:m7:1', 'item:assistant:m8:1']);
  assert.equal(p.card_bodies['q-old'].mockup_approval.read_only, true);
  for (const q of ['row=approval:ga-live', 'card=q-live', 'row=card:q-live:1']) assert.ok(project(f, q).page.rows.some((r) => r.card_id === 'q-live'), q);
  assert.ok(project(f, 'row=approval:ga-old').page.rows.some((r) => r.card_id === 'q-old'));
  assert.throws(() => project(f, 'row=approval:nope'), /chat row not found/);
  assert.doesNotMatch(JSON.stringify(p), /SECRET|"publications"|result_id/);
  // Reuse in an approval claims no earlier target: a card still leads to the first reply that added it.
  assert.deepEqual(project(f, 'card=n1').mockup_target, { key: 'reply:r-old', member: 'n1' });
});

test('reply projection 9: a carried historical target becomes one row, deduped, off-page, and the same in the full fallback', () => {
  const { assembleChatFromDeps } = require('../app/chat.js');
  const { at, rv, base, project, item, card, human } = replyProjection;
  const items = [human('u-dropped', 1, 'before the import'), human('u-live', 12, 'after the import'), ...Array.from({ length: 80 }, (_, i) => item(i + 20))];
  const f = base([rv('r-old', 2.5, { added: ['n1'], reply_to: 'carried-1' }), rv('r-live', 100, { added: ['n2'], reply_to: 'u-live' }),
    rv('r-dup', 101, { added: ['n3'], reply_to: 'u-live' }), rv('r-trim', 102, { added: ['n4'], reply_to: 'trimmed' }), rv('r-self', 103, { reply_to: 'u-dropped' })],
    [], [card('n1', 2), card('n2', 99), card('n3', 99.1), card('n4', 99.2)], items);
  f.thread.imported = { at: at(10), history: [
    { at: at(1.5), who: 'user', kind: 'message', id: 'carried-1', text: 'make it taller' },
    { at: at(1.6), who: 'user', kind: 'message', id: 'u-live', text: 'duplicate of a surviving row' },
    { at: at(1.7), who: 'lead', kind: 'question', text: 'not a user entry', id: 'carried-2' },
    { at: at(1.8), who: 'user', kind: 'message', id: 'unreferenced', text: 'carried but not targeted' }] };
  const first = project(f);
  const oldest = first.page.older ? (() => { let p = first; while (p.page.older) p = project(f, `older=${p.page.older}`); return p; })() : first;
  assert.deepEqual(keysOf(oldest).slice(0, 3), ['history:carried-1', 'reply:r-old', 'item:human:u-live:1']);
  assert.deepEqual(oldest.page.rows[0].item, { type: 'human', id: 'carried-1', text: 'make it taller', at: at(1.5), imported: true });
  const replies = Object.fromEntries([first, ...[project(f, 'row=reply:r-old')]].flatMap((p) => p.page.rows).filter((r) => r.mockup_reply).map((r) => [r.mockup_reply.id, r.mockup_reply]));
  assert.equal(replies['r-old'].reply_to, 'history:carried-1');
  assert.equal(replies['r-live'].reply_to, 'item:human:u-live:1');
  assert.equal(replies['r-dup'].reply_to, 'item:human:u-live:1');
  assert.equal('reply_to' in replies['r-trim'], false);
  assert.equal('reply_to' in replies['r-self'], false, 'a pre-cutoff target with no carried entry is unavailable');
  const all = []; let p = first; all.push(...p.page.rows); while (p.page.older) { p = project(f, `older=${p.page.older}`); all.push(...p.page.rows); }
  assert.equal(all.filter((r) => r.key.startsWith('history:')).length, 1);
  assert.equal(first.page.rows.some((r) => r.key === 'history:carried-1'), false, 'the target is off-page');
  assert.equal(project(f, 'row=history:carried-1').page.rows.some((r) => r.key === 'history:carried-1'), true);
  const searchHistory = require('../app/compact.js').projectChat(f, { mode: 'search', value: 'make it taller' });
  assert.deepEqual(searchHistory.hits, [], 'gallery-only carried history is not eligible for search');
  // The full fallback carries the same reply rows and the same historical row.
  const deps = { thread: { ...f.thread, sessions: [], queues: {}, sent: [], pinned: {}, asides: [], taken_back: [] }, sessionParsed: [items], items, settings: { tool_steps: 'show' }, notices: null, parent: null, isSpecial: true, planStatus: null, board: undefined, documents: [] };
  const { result } = assembleChatFromDeps({ now: () => 0 }, deps, { now: 0, frozen: false });
  assert.deepEqual(result.mockup_history_rows, [all.find((r) => r.key === 'history:carried-1')]);
  assert.deepEqual(result.mockup_replies.map((r) => [r.key, r.mockup_reply.reply_to]), all.filter((r) => r.mockup_reply).map((r) => [r.key, r.mockup_reply.reply_to]).sort((a, b) => result.mockup_replies.findIndex((r) => r.key === a[0]) - result.mockup_replies.findIndex((r) => r.key === b[0])));
});

const planningLookup = (() => {
  const command = 'node "/opt/wheelchair/viewer/app/wc.js" session planning-result wc-x-sub-lead-2';
  const report = JSON.stringify({ ok: true, report: 'PRIVATE-PLANNING-REPORT', current: true });
  const codexStart = [
    { type: 'turn_context', payload: {} },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Go.' }] } },
  ];
  const codexCall = (id, name, input) => ({ type: 'response_item', payload: { type: 'function_call', name, call_id: id, arguments: JSON.stringify(input) } });
  const codexResult = (id, output) => ({ type: 'response_item', payload: { type: 'function_call_output', call_id: id, output } });
  const kimiEvent = (event) => ({ type: 'context.append_loop_event', event });
  // Each provider: the input, then [call, result] rows for the lookup and for an ordinary call after it.
  const providers = {
    claude: {
      start: [{ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Go.' } }],
      call: (id, input) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command: input } }] } }),
      result: (id, output) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: output }] } }),
    },
    codex: { start: codexStart, call: (id, cmd) => codexCall(id, 'exec_command', { cmd }), result: codexResult },
    pi: {
      start: [{ type: 'message', message: { role: 'user', content: 'Go.' } }],
      call: (id, command) => ({ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id, name: 'bash', arguments: { command } }] } }),
      result: (id, content) => ({ type: 'message', message: { role: 'toolResult', toolCallId: id, content } }),
    },
    kimi: {
      start: [{ type: 'turn.prompt', origin: { kind: 'user' }, input: 'Go.' }],
      call: (id, command) => kimiEvent({ type: 'tool.call', toolCallId: id, name: 'Bash', args: { command } }),
      result: (id, output) => kimiEvent({ type: 'tool.result', toolCallId: id, result: { output } }),
    },
    agy: {
      start: [{ type: 'USER_INPUT', content: 'Go.' }],
      call: (id, command) => ({ type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'run_command', args: { CommandLine: JSON.stringify(command) } }] }),
      result: (id, content) => ({ type: 'GENERIC', content }),
    },
  };
  return { command, report, providers, codexStart, codexCall, codexResult };
})();

// Feeds one row per chunk, the way a growing transcript reaches an incremental parser.
function chunked(cli, rows) {
  const adapter = require('../../connectors').hub(cli);
  const state = adapter.createChatState();
  let offset = 0;
  return rows.map((row) => {
    const chunk = JSON.stringify(row) + '\n';
    const items = adapter.appendChat(state, chunk, offset, {}, 'wc-x-lead');
    offset += Buffer.byteLength(chunk);
    return items;
  });
}

test('keeps a planning-result lookup and its report out of every provider\'s tool steps', () => {
  const { command, report, providers } = planningLookup;
  for (const [cli, p] of Object.entries(providers)) {
    const rows = [...p.start, p.call('c1', command), p.result('c1', report), p.call('c2', 'ls /tmp'), p.result('c2', 'ordinary-output')];
    const whole = transcriptItems(cli, lines(rows), {});
    for (const items of [whole, ...chunked(cli, rows)]) {
      assert.doesNotMatch(JSON.stringify(items), /PRIVATE-PLANNING-REPORT|planning-result/, cli);
    }
    const tools = whole.filter((item) => item.type === 'tool');
    assert.equal(tools.length, 1, cli);
    assert.match(tools[0].detail, /ordinary-output/, cli);
  }
});

test('keeps a planning report out of Codex calls that poll a yielded lookup', () => {
  const { command, report, codexStart, codexCall, codexResult } = planningLookup;
  const script = { type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', call_id: 's1', input: `text(await tools.exec_command({cmd: ${JSON.stringify(command)}}))` } };
  const journeys = [
    [codexCall('c1', 'exec_command', { cmd: command }), codexResult('c1', 'Process running with session ID 4711'),
      codexCall('c2', 'write_stdin', { session_id: 4711 }), codexResult('c2', 'Process running with session ID 4711'),
      codexCall('c3', 'write_stdin', { session_id: 4711 }), codexResult('c3', report)],
    [script, { type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 's1', output: 'Script running with cell ID 9' } },
      codexCall('c4', 'wait', { cell_id: '9' }), codexResult('c4', report)],
  ];
  for (const journey of journeys) {
    const rows = [...codexStart, ...journey, codexCall('o', 'write_stdin', { session_id: 12 }), codexResult('o', 'ordinary-output')];
    for (const items of [transcriptItems('codex', lines(rows), {}), ...chunked('codex', rows)]) {
      assert.doesNotMatch(JSON.stringify(items), /PRIVATE-PLANNING-REPORT/);
    }
    const tools = transcriptItems('codex', lines(rows), {}).filter((item) => item.type === 'tool');
    assert.equal(tools.length, 1);
    assert.match(tools[0].detail, /ordinary-output/);
  }
});

test('keeps tool steps that only mention the planning-result command in their output', () => {
  const { providers } = planningLookup;
  const p = providers.claude;
  const items = transcriptItems('claude', lines([...p.start, p.call('c1', 'cat protocol/app/lead.md'),
    p.result('c1', 'node <root>/viewer/app/wc.js session planning-result <id>')]), {});
  assert.equal(items.filter((item) => item.type === 'tool').length, 1);
});

test('keeps a saved planning report out of tool steps that repeat its text', () => {
  const { withoutReportSteps, savedReports } = require('../app/follow-through-publication.js');
  const { providers } = planningLookup;
  const paragraph = (n) => `Section ${n}: deliver printed reminder cards to resident group ${n}, "large type" included, `
    + `and record on the round sheet which volunteer for group ${n} confirmed that the card arrived before the week began.`;
  const long = Array.from({ length: 40 }, (_, n) => paragraph(n)).join('\n');
  const short = 'Deliver paper reminders first.\nPrint the schedule in large type.';
  const tagged = 'Overview of the plan.\nDRAFT-PLATYPUS-TAG\nAdjust river sensors\nClosing remarks follow.';
  const reports = savedReports({ sessions: [{ planning: { result: { report: short } } }, { planning: { result: { report: long } } }, { planning: { result: { report: tagged } } }, {}] });
  assert.deepEqual(reports, [short, long, tagged]);
  const outputs = {
    raw: short + '\n',
    quoted: JSON.stringify(short),
    clipped: long + '\n',
    headed: `Wall time: 0.1 seconds\nOutput:\n${long}`,
    range: long.split('\n').slice(20, 24).join('\n'),
    tail: long.slice(-700),
    numbered: long.split('\n').map((line, n) => `${n + 1}\t${line}`).join('\n'),
    edge: 'x'.repeat(1900) + '\n' + long,
    line: long.split('\n')[17] + '\n',
    numberedLine: `18\t${long.split('\n')[17]}`,
    grep: `saved.txt:18:${long.split('\n')[17]}\nsaved.txt:19:${long.split('\n')[18]}`,
    grepLine: `18:${long.split('\n')[17]}`,
    midLine: long.split('\n')[30].slice(25, 135),
    midBehindOutput: `ok\n${long.split('\n')[31].slice(10, 90)}\nmore`,
    shortExcerpt: long.slice(1234, 1300),
    tag: 'DRAFT-PLATYPUS-TAG\n',
    tagGrep: '2:DRAFT-PLATYPUS-TAG',
    tagFileGrep: 'saved-report.txt:2:DRAFT-PLATYPUS-TAG',
    shortLineGrep: '3:Adjust river sensors',
    wrapped: `saved.txt:31:>> ${long.split('\n')[30].slice(40, 40 + 26)} <<`,
    wrappedMid: `[${long.split('\n')[5].slice(12, 12 + 25)}]`,
  };
  for (const [cli, p] of Object.entries(providers)) {
    for (const [name, output] of Object.entries(outputs)) {
      const rows = [...p.start, p.call('c1', 'jq -r .report saved.json'), p.result('c1', output),
        p.call('c2', 'head -n 1 notes.txt'), p.result('c2', 'Notes: volunteers prefer mornings.')];
      const items = transcriptItems(cli, lines(rows), {});
      assert.equal(items.filter((item) => item.type === 'tool').length, 2, `${cli} ${name}`);
      const shown = withoutReportSteps(items, reports);
      assert.deepEqual(shown.filter((item) => item.type === 'tool').map((item) => item.detail.includes('notes.txt')), [true], `${cli} ${name}`);
      assert.equal(shown.filter((item) => item.type === 'human').length, 1, `${cli} ${name}`);
    }
  }
  // Different text, including a short common phrase, stays visible.
  const unmatched = { type: 'tool', text: 'Bash', detail: 'Input:\ngrep -n DRAFT saved.txt\n\nResult:\n2:DRAFT-OTHER-TAG and Section 3: deliver' };
  assert.deepEqual(withoutReportSteps([unmatched], [tagged, long]), [unmatched]);
  const other = { type: 'tool', text: 'Bash', detail: 'Input:\ndiff a.txt b.txt\n\nResult:\n3c3\n< Section 3: a different line about volunteer rounds that is not in the report\n> ok' };
  const common = { type: 'tool', text: 'Bash', detail: 'Input:\ngrep -n Section saved.txt\n\nResult:\n3:Section 3' };
  assert.deepEqual(withoutReportSteps([other, common], [long]), [other, common]);
  // A person's own message may quote the report, and a one-word report hides no step that contains it.
  const human = { type: 'human', text: short, detail: short };
  const step = { type: 'tool', text: 'Bash', detail: 'Input:\ngit status\n\nResult:\nDone. Nothing to commit.' };
  assert.deepEqual(withoutReportSteps([human, step], [short, 'Done.']), [human, step]);
});

test('comparison rows page as one public group, retain targets and revise on backfill or media changes', () => {
  const { at, item, fixture, project } = galleryProjection;
  const built = { id: 'built-1', kind: 'image', title: 'Screen', file: 'comparison-1.png', at: at(70), session: 'PRIVATE-SESSION', path: '/PRIVATE-PATH', token: 'PRIVATE-TOKEN' };
  const f = fixture([built, { id: 'standalone', kind: 'image', title: 'Other', at: at(71) }], Array.from({ length: 140 }, (_, i) => item(i + 1)));
  f.thread.comparison_groups = [{ id: 'g1', byline: 'Worker', shared_at: at(70), seq: 1, report_id: 'PRIVATE-REPORT', entries: [{ id: 'e1', name: 'Screen', status: 'gaps', gap_count: 1, raw_gaps: 'PRIVATE-GAP', built: { card: 'built-1', availability: 'available', width: 300, height: 500 }, mockup: { member: 'm1', availability: 'available', file: 'docs/plans/demo/artifacts/screen.html', token: 'PRIVATE-TOKEN' } }] }];
  f.thread.comparison_receipts = ['PRIVATE-RECEIPT'];
  const center = project(f, 'row=comparison:g1:e1');
  const row = center.page.rows.find(r => r.key === 'comparison:g1');
  assert.equal(row.comparison.entries[0].built.card.id, 'built-1');
  assert.equal(row.comparison.entries[0].mockup.file, 'docs/plans/demo/artifacts/screen.html');
  assert.deepEqual(center.comparison_target, { group: 'g1', entry: row.comparison.entries[0] });
  assert.doesNotMatch(JSON.stringify(center), /PRIVATE-(SESSION|PATH|TOKEN|REPORT|GAP|RECEIPT)/);
  assert.ok(project(f, 'card=built-1').page.rows.some(r => r.key === row.key));
  const all = []; let page = project(f);
  do { all.push(...page.page.rows); page = page.page.older ? project(f, `older=${page.page.older}`) : null; } while (page);
  assert.equal(all.filter(r => r.key === row.key).length, 1);
  assert.equal(all.filter(r => r.card_id === 'built-1').length, 0);
  assert.equal(all.filter(r => r.card_id === 'standalone').length, 1);
  const revision = project(f).page.revision;
  f.items.push(item(150));
  assert.equal(project(f).page.revision, revision);
  f.thread.comparison_groups.push({ id: 'late', byline: 'Worker', shared_at: at(30), seq: 2, entries: [] });
  assert.notEqual(project(f).page.revision, revision);
  const changed = project(f).page.revision;
  built.retracted_at = at(151);
  assert.notEqual(project(f).page.revision, changed);
  assert.equal(project(f, 'row=comparison:g1').page.rows.find(r => r.key === row.key).comparison.entries[0].built.availability, 'unavailable');
  f.thread.comparison_groups[0].local_run_id = 'original';
  f.thread.local_run_id = 'advanced';
  assert.throws(() => project(f, 'row=comparison:g1'), /chat row not found/);
  f.thread.local_run_id = 'original';
  f.thread.imported = { at: at(100) };
  assert.throws(() => project(f, 'row=comparison:g1'), /chat row not found/);
});


test('Check 4: full, compact, Files and polling omit grouped image owner and comparison custody', () => {
  const { assembleChatFromDeps } = require('../app/chat.js');
  const { projectThread, POLLING_FACTS } = require('../app/polling.js');
  const { serializeChatJson } = require('../app/chat-cache.js');
  const { at, project } = galleryProjection;
  const card = { id: 'image', kind: 'image', title: 'Built screen', file: 'comparison-image.png', at: at(1), session: 'PRIVATE-OWNER', path: '/PRIVATE-SOURCE' };
  const session = { name: 'worker', role: 'worker', live: true, comparison_build: 'PRIVATE-BUILD', comparison_report: 'PRIVATE-REPORT', queue: [{ text: 'queued', comparison_report: 'PRIVATE-QUEUE' }] };
  const group = { id: 'g', byline: 'Build · T1', shared_at: at(1), seq: 1, order: 1, entries: [{ id: 'e', name: 'Screen', built: { card: 'image', availability: 'available' }, mockup: { file: 'docs/plans/demo/artifacts/design.html', availability: 'available', binding: 'PRIVATE-BINDING' } }] };
  const thread = { id: 'check-four', cards: [card], sessions: [session], queues: { worker: session.queue }, sent: [], pinned: { image: card }, asides: [], taken_back: [], comparison_groups: [group], comparison_receipts: ['PRIVATE-RECEIPT'], comparison_receipt_index: 'PRIVATE-INDEX', comparison_rounds: 'PRIVATE-ROUNDS', comparison_build: 'PRIVATE-THREAD-BUILD' };
  const deps = { thread, sessionParsed: [[]], settings: { tool_steps: 'show' }, notices: null, parent: null, isSpecial: true, planStatus: null, board: undefined, documents: [] };
  const { result } = assembleChatFromDeps({ now: () => 0 }, deps, { now: 0, frozen: false });
  const compact = project(result, 'row=comparison:g:e');
  assert.deepEqual(result.comparison_rows[0].comparison, compact.page.rows.find(r => r.key === 'comparison:g').comparison);
  assert.equal(result.cards[0].file, 'comparison-image.png');
  assert.equal(compact.card_bodies.image.file, 'comparison-image.png');
  const poll = projectThread(thread);
  for (const body of [result, compact, poll, poll[POLLING_FACTS]]) assert.doesNotMatch(JSON.stringify(body), /PRIVATE-(OWNER|SOURCE|BUILD|REPORT|QUEUE|BINDING|RECEIPT|INDEX|ROUNDS|THREAD-BUILD)/);
  assert.doesNotMatch(serializeChatJson({ nested: { comparison_build: 'PRIVATE-SERIALIZED' } }), /PRIVATE-SERIALIZED/);
});


test('comparison ties follow ordinary and design rows, then sequence and saved order', () => {
  const { at, item, fixture, project } = galleryProjection;
  const { rv, card } = replyProjection;
  const a = rv('tie', 70, { added: ['design'] });
  const f = fixture([{ id: 'ordinary', kind: 'image', at: at(70) }, card('design', 69)], [item(1)], { current: a.version.id, versions: [a.version], replies: [a.reply] });
  f.thread.comparison_groups = [
    { id: 'later', byline: 'B', shared_at: at(70), seq: 2, order: 0, entries: [] },
    { id: 'second', byline: 'B', shared_at: at(70), seq: 1, order: 2, entries: [] },
    { id: 'first', byline: 'B', shared_at: at(70), seq: 1, order: 1, entries: [] },
  ];
  const keys = project(f).page.rows.map(r => r.key);
  assert.ok(keys.indexOf('card:ordinary:1') < keys.indexOf('reply:tie'));
  assert.ok(keys.indexOf('reply:tie') < keys.indexOf('comparison:first'));
  assert.deepEqual(keys.filter(key => key.startsWith('comparison:')), ['comparison:first', 'comparison:second', 'comparison:later']);
});

test('search route validates authentication and combinations, shares page revision and leaves conditional pages intact', async (t) => {
  const { api, close, setup } = require('./helpers/app.js');
  const fs = require('node:fs/promises');
  const { emptyThread } = require('../app/threads.js');
  const c = await setup(); t.after(() => close(c));
  const seed = async (id, extra = {}) => {
    const record = { ...emptyThread({ machine: 'hub', project: '/tmp/project' }), id, ...extra };
    await fs.mkdir(path.join(c.state, 'threads'), { recursive: true });
    await fs.writeFile(path.join(c.state, 'threads', id + '.json'), JSON.stringify(record));
  };
  await seed('search-regular');
  const base = '/threads/search-regular/chat';
  const unauthorized = await fetch(c.server.url + '/api' + base + '?compact=1&search=hello');
  assert.equal(unauthorized.status, 401);
  for (const query of ['search=x', 'compact=1&search=', 'compact=1&search=x&search=y', 'compact=1&compact=1&search=x', 'compact=1&search=' + 'a'.repeat(121), ...['older', 'newer', 'item', 'card', 'row', 'notice_page', 'notice_since', 'pending', 'pending_at'].map((key) => `compact=1&search=x&${key}=x`)]) {
    assert.equal((await api(c, base + '?' + query)).status, 400, query);
  }
  assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } })).status, 200);
  const assistant = (await api(c, '/assistant')).body.thread;
  for (const id of ['search-regular', assistant]) {
    const url = new URL(c.server.url + '/api/threads/' + id + '/chat');
    url.searchParams.set('token', c.server.token); url.searchParams.set('compact', '1');
    const page = await fetch(url); assert.equal(page.status, 200);
    const tag = page.headers.get('etag'); const body = await page.json();
    const baseline = await fetch(url, { headers: { 'if-none-match': tag } });
    const search = new URL(url); search.searchParams.set('search', 'hello');
    const found = await fetch(search, { headers: { 'if-none-match': tag } });
    assert.equal(found.status, 200); assert.equal(found.headers.get('cache-control'), 'no-store');
    assert.equal(found.headers.get('etag'), null);
    assert.equal((await found.json()).revision, body.page.revision);
    const after = await fetch(url, { headers: { 'if-none-match': tag } });
    assert.equal(after.status, baseline.status);
  }
});

test('literal receipt index respects coordinate and conversation guards', () => {
  const { literalReceiptMatcher } = require('../app/chat.js');
  const matcher = literalReceiptMatcher([
    { coord: { uuid: 'a', conversation_id: 'one' }, text: 'uuid' },
    { coord: { offset: 20, turn_id: 'turn' }, text: 'offset' },
    { coord: { ordinal: 8 }, text: 'ordinal' },
  ]);
  assert.equal(matcher({ coord: { uuid: 'a', conversation_id: 'one' } }).text, 'uuid');
  assert.equal(Boolean(matcher({ coord: { uuid: 'a', conversation_id: 'two' } })), false);
  assert.equal(Boolean(matcher({ coord: { offsets: [10, 20], turn_id: 'turn' } })), true);
  assert.equal(Boolean(matcher({ coord: { offset: 20, turn_id: 'other' } })), false);
  assert.equal(Boolean(matcher({ coord: { ordinal: 8 } })), true);
  assert.equal(Boolean(matcher({ coord: { ordinal: 9 } })), false);
});

test('deterministic project memory tool calls and folded results hide private details', () => {
  const { makeTool, foldResults } = require('../../connectors/hub-common.js');
  const { publicSteps } = require('../app/follow-through-publication.js');
  const call = makeTool('shell', { command: 'node wc.js project-lead memory-save /tmp/private.json' }, 'now');
  foldResults(new Map([['a', { item: call, input: 'private argument' }]]), [['a', '{"memory_result":true,"text":"private memory"}']]);
  assert.equal(call.text, 'Project memory');
  assert.equal(call.detail, '');
  const delayed = makeTool('shell', 'unrecognized wrapper', 'now');
  foldResults(new Map([['b', { item: delayed, input: 'private argument' }]]), [['b', '{"memory_result":true,"text":"private memory"}']]);
  assert.equal(delayed.detail, '');
  assert.deepEqual(publicSteps([{ label: 'node wc.js project-lead memory --query secret' }, { label: 'ordinary work' }]), [{ label: 'ordinary work' }]);
});

test('deterministic native memory action and delayed Codex poll hide private details while preserving reply', () => {
  const { makeTool, foldResults } = require('../../connectors/hub-common.js');
  const { publicSteps } = require('../app/follow-through-publication.js');
  const native = makeTool('project_lead', { action: 'memory-save', payload: { text: 'PRIVATE MEMORY' } }, 'now');
  assert.equal(native.detail, '');
  foldResults(new Map([['x', { item: native, input: 'PRIVATE MEMORY' }]]), [['x', '{"memory_result":true,"entries":["PRIVATE RESULT"]}']]);
  assert.equal(native.detail, '');
  assert.deepEqual(publicSteps([{ label: 'work', args: { action: 'memory', query: 'PRIVATE MEMORY' } }, { label: 'visible' }]), [{ label: 'visible' }]);
  const rows = [
    { type: 'turn_context', payload: {} },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Question' }] } },
    { type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', call_id: 'a', input: 'tools.exec_command({cmd:"node wc.js project-lead memory"})' } },
    { type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 'a', output: 'Script running with cell ID 1234' } },
    { type: 'response_item', payload: { type: 'custom_tool_call', name: 'wait', call_id: 'b', input: '{"cell_id":"1234"}' } },
    { type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 'b', output: '{"memory_result":true,"entries":["PRIVATE RESULT"]}' } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Visible answer' }] } },
  ];
  const items = transcriptItems('codex', lines(rows), {}, 'lead');
  assert.doesNotMatch(JSON.stringify(items), /PRIVATE RESULT/);
  assert.ok(items.some(item => item.text === 'Visible answer'));
  assert.ok(items.filter(item => item.type === 'tool').every(item => item.detail === ''));
});

test('deterministic provider tails redact a marked memory result folded after its call', () => {
  const input = { command: 'opaque wrapper with private arguments' };
  const output = '{"memory_result":true,"entries":[{"text":"private memory evidence"}]}';
  const content = text => [{ type: 'text', text }];
  const kimi = event => ({ type: 'context.append_loop_event', event });
  const pi = (role, fields) => ({ type: 'message', message: { role, ...fields } });
  const fixtures = {
    claude: {
      before: [
        { type: 'user', origin: { kind: 'human' }, message: { content: 'Question' } },
        { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'call', name: 'wrapper', input }] } },
      ],
      after: [
        { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'call', content: content(output) }] } },
        { type: 'assistant', message: { role: 'assistant', content: content('Visible answer') } },
      ],
    },
    agy: {
      before: [{ type: 'USER_INPUT', content: 'Question' }, { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'wrapper', args: input }] }],
      after: [
        { type: 'GENERIC', content: 'Created At: timestamp\n' + output },
        { type: 'PLANNER_RESPONSE', content: 'Visible answer' },
      ],
    },
    kimi: {
      before: [
        { type: 'turn.prompt', turnId: 1, origin: { kind: 'user' }, input: 'Question' },
        kimi({ type: 'tool.call', toolCallId: 'call', name: 'wrapper', args: input }),
      ],
      after: [
        kimi({ type: 'tool.result', toolCallId: 'call', result: { output } }),
        kimi({ type: 'content.part', stepUuid: 'answer', part: { type: 'text', text: 'Visible answer' } }),
      ],
    },
    pi: {
      before: [
        pi('user', { content: content('Question') }),
        pi('assistant', { content: [{ type: 'toolCall', id: 'call', name: 'wrapper', arguments: input }] }),
      ],
      after: [
        pi('toolResult', { toolCallId: 'call', content: content(output) }),
        pi('assistant', { content: content('Visible answer') }),
      ],
    },
  };
  for (const [cli, fixture] of Object.entries(fixtures)) {
    const adapter = require('../../connectors').hub(cli);
    const state = adapter.createChatState();
    const before = lines(fixture.before) + '\n';
    assert.match(JSON.stringify(adapter.appendChat(state, before, 0, {}, 'lead')), /private arguments/, cli);
    const rows = adapter.appendChat(state, lines(fixture.after), Buffer.byteLength(before), {}, 'lead');
    assert.equal(rows.find(item => item.type === 'tool')?.text, 'Project memory', cli);
    assert.doesNotMatch(JSON.stringify(rows), /private arguments|private memory evidence/, cli);
    assert.ok(rows.some(item => item.type === 'assistant' && item.text === 'Visible answer'), cli);
  }
});

test('round history retains old Done and divider while the new idea pin remains', () => {
  const thread = require('./helpers/finished-round.js').finishedRound();
  const idea = { id: 'new-idea', kind: 'idea', at: '2026-01-02T00:00:01.000Z' };
  thread.cards.find(c => c.id === 'done').replaced = true;
  thread.cards.push(idea); thread.pinned = { idea }; thread.queues = {}; thread.sent = []; thread.asides = []; thread.taken_back = [];
  const deps = { thread, sessionParsed: [], items: [], settings: { tool_steps: 'show' }, notices: null, parent: null, isSpecial: false, planStatus: null, board: undefined, documents: [] };
  const { result } = require('../app/chat.js').assembleChatFromDeps({ now: () => 0 }, deps, { now: 0, frozen: false });
  assert.ok(result.pinned.some(c => c.id === idea.id));
  const compact = require('../app/compact.js').projectChat(result, { mode: 'latest', pending: [], pendingAt: [] });
  assert.ok(compact.page.rows.some(row => row.card_id === 'done'));
  assert.ok(compact.page.rows.some(row => row.card_id === 'round-2'));
});

test('Restart lead card keeps its saved attempt out of public chat copies', () => {
  const card = { id: 'restart', kind: 'needs', reason: 'lead_restart', system: true,
    title: 'Restart lead', body: 'Restart the lead.', at: new Date(0).toISOString(), attempt: { id: 'PRIVATE-ATTEMPT' } };
  const thread = { id: 'restart-privacy', cards: [card], sessions: [], queues: {}, sent: [], pinned: { needs: card }, asides: [], taken_back: [] };
  const deps = { thread, sessionParsed: [], settings: { tool_steps: 'show' }, notices: null, parent: null, isSpecial: true, planStatus: null, board: undefined, documents: [] };
  const { result } = require('../app/chat.js').assembleChatFromDeps({ now: () => 0 }, deps, { now: 0, frozen: false });
  assert.equal(result.cards[0].body, 'Restart the lead.');
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE-ATTEMPT/);
  assert.equal(card.attempt.id, 'PRIVATE-ATTEMPT');
});

async function restartChatFixture(t, { ended = false } = {}) {
  const fs = require('node:fs/promises');
  const { Readable } = require('node:stream');
  const { Hub, handle } = require('../app/hub.js');
  const quiet = require('../app/quiet.js');
  const { startMachine, REPO_HEAD } = require('./helpers/app-machine.js');
  const stateDir = await makeTemp('restart-chat-');
  const machine = await startMachine();
  const now = () => Date.UTC(2026, 0, 1);
  const at = new Date(now()).toISOString();
  const id = 'restart-chat';
  const name = 'wc-restart-chat-lead';
  const openHub = async () => {
    const hub = new Hub({ stateDir, codeVersion: REPO_HEAD, now });
    await hub.state.init();
    t.after(() => hub.close());
    return hub;
  };
  t.after(() => machine.stop());
  await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  const hub = await openHub();
  const lead = { name, role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude', token: 'fixture-token',
    transport: 'tmux', live: !ended, ready: !ended, status: ended ? 'ended' : 'ready', turn_ended: true,
    launch_confirmed: true, queue: [], created_at: at };
  const thread = { id, title: 'Restart chat', machine: 'hub', project: stateDir, worktree: stateDir, branch: 'wc/restart-chat',
    default_branch: 'main', provider: 'claude', cli: 'claude', active_lead: name, created_at: at, user_at: at, sessions: [lead],
    cards: [], pinned: {}, queues: {}, sent: [{ id: 'first', session: name, source: 'user', text: 'Continue', at }] };
  machine.sessions.set(name, { ...lead, thread_id: id, running: !ended, transcriptGeneration: 'fixture' });
  await quiet.report(hub, thread, lead, ended ? 'ended' : 'turn_failed');
  await hub.save(thread);
  await quiet.checkQuiet(hub);
  const card = (await hub.threadSnapshot(id)).cards.find(item => item.reason === 'lead_restart');
  assert.ok(card);

  async function request(activeHub, suffix, { etag, body } = {}) {
    const url = new URL('http://localhost/wheelchair/api/threads/' + id + suffix);
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
      method: body === undefined ? 'GET' : 'POST',
      headers: etag ? { 'if-none-match': etag } : {},
    });
    const reply = {};
    const res = {
      writeHead(status, headers) { Object.assign(reply, { status, etag: headers.etag }); },
      end(bytes) { reply.body = bytes && JSON.parse(bytes); },
    };
    await handle(activeHub, req, res, url);
    if (reply.body) assert.doesNotMatch(JSON.stringify(reply.body), /"attempt":/);
    return reply;
  }
  const chat = (etag, activeHub = hub) => request(activeHub, '/chat', { etag });
  const press = () => request(hub, `/cards/${card.id}/press`, { body: { action: 'stop-and-restart' } });
  const readCard = body => body.cards.find(item => item.id === card.id);
  return { hub, id, name, machine, card, openHub, chat, press, readCard, request };
}

test('chat publishes a live Restart lead card before, during and after a real press', async t => {
  const f = await restartChatFixture(t);
  const { waitForHubEffect } = require('./helpers/app.js');
  const before = f.readCard((await f.chat()).body);
  assert.equal(before.restarting, false);
  assert.equal(before.blocking, true);
  await assert.rejects(f.request(f.hub, `/cards/${f.card.id}/dismiss`, { body: {} }),
    { status: 422, message: 'This closes itself when the lead moves again' });

  let releaseStatus;
  const held = new Promise(resolve => { releaseStatus = resolve; });
  let statusReads = 0;
  f.machine.statusOverride = async () => { statusReads++; await held; return null; };
  try {
    assert.deepEqual((await f.press()).body, { ok: true, state: 'running' });
    await waitForHubEffect(() => statusReads, 'machine status request');
    const running = f.readCard((await f.chat()).body);
    assert.equal(running.restarting, true);
    assert.equal(running.blocking, true);
    assert.match(running.body, /The lead is being restarted/);
  } finally {
    releaseStatus();
    f.machine.statusOverride = null;
  }
  const failed = await waitForHubEffect(async () => {
    const card = f.readCard((await f.chat()).body);
    return card.body.includes('That restart did not work:') && card;
  }, 'restart failure in chat');
  assert.equal(failed.restarting, false);
  assert.equal(failed.blocking, true);
  assert.equal(f.machine.sessions.get(f.name).running, true);

  f.machine.status.live_restart = 1;
  assert.deepEqual((await f.press()).body, { ok: true, state: 'running' });
  const restarted = await waitForHubEffect(async () => {
    const { body } = await f.chat();
    assert.notEqual(body.thread.restart?.state, 'failed', body.thread.restart?.error);
    return f.readCard(body).answered && body;
  }, 'closed Restart lead card');
  const replacement = restarted.thread.sessions.find(session => session.role === 'lead' && session.live);
  assert.ok(replacement);
  assert.notEqual(replacement.name, f.name);
  assert.equal(f.machine.sessions.get(replacement.name)?.running, true);
});

test('chat publishes an ended Restart lead card that can be dismissed', async t => {
  const f = await restartChatFixture(t, { ended: true });
  const before = f.readCard((await f.chat()).body);
  assert.equal(before.restarting, false);
  assert.equal(Object.hasOwn(before, 'blocking'), false);
  assert.equal(Boolean(before.answered), false);
  assert.deepEqual((await f.request(f.hub, `/cards/${f.card.id}/dismiss`, { body: {} })).body, { ok: true });
  const after = f.readCard((await f.chat()).body);
  assert.equal(after.answered, true);
  assert.equal(after.resolved_note, 'Dismissed');
});

test('chat ETags track lead restart calls without a thread save', async t => {
  const f = await restartChatFixture(t);
  const snapshot = await f.hub.threadSnapshot(f.id);
  const before = await f.chat();
  assert.equal(before.status, 200);
  assert.equal(f.readCard(before.body).restarting, false);
  assert.equal((await f.chat(before.etag)).status, 304);

  f.hub._leadRestartCalls = new Set([f.id]);
  const running = await f.chat(before.etag);
  assert.equal(running.status, 200);
  assert.notEqual(running.etag, before.etag);
  assert.equal(f.readCard(running.body).restarting, true);

  f.hub._leadRestartCalls.delete(f.id);
  const stopped = await f.chat(running.etag);
  assert.equal(stopped.status, 200);
  assert.equal(f.readCard(stopped.body).restarting, false);
  assert.equal(stopped.etag, before.etag);
  assert.equal((await f.chat(stopped.etag)).status, 304);
  assert.strictEqual(await f.hub.threadSnapshot(f.id), snapshot);
});

test('conditional chat rejects a stale 304 when restart calls change after sampling or on a cache hit', async t => {
  const f = await restartChatFixture(t);
  const { ChatResponseCache, conditionalChat, decorateChatResult } = require('../app/chat-cache.js');
  const cache = new ChatResponseCache();
  const calls = f.hub._leadRestartCalls = new Set();
  const before = await f.chat();
  assert.equal(f.readCard(before.body).restarting, false);
  const read = options => conditionalChat(f.hub, f.id, { cache, decorate: decorateChatResult, includeResult: true, ...options });
  const start = () => calls.add(f.id);
  const raced = await read({ ifNoneMatch: before.etag, onDueWork: start });
  assert.equal(raced.status, 200);
  assert.equal(raced.etag, before.etag, 'the assembled bytes reflect the pre-change sample');
  assert.equal(f.readCard(raced.result).restarting, false);
  assert.equal(cache.stats().entries, 0);
  const running = await read({ ifNoneMatch: before.etag });
  assert.equal(running.status, 200);
  assert.equal(f.readCard(running.result).restarting, true);
  assert.equal((await read({ ifNoneMatch: running.etag })).status, 304);
  const stopped = await read({ ifNoneMatch: running.etag, onDueWork: () => calls.clear() });
  assert.equal(stopped.status, 200);
  assert.equal(f.readCard(stopped.result).restarting, false);
  assert.equal((await read({ ifNoneMatch: stopped.etag })).status, 304);
});

test('chat enables a Restart lead card after reopening the hub before dispatch', async t => {
  const f = await restartChatFixture(t, { ended: true });
  assert.deepEqual((await f.press()).body, { ok: true, state: 'running' });
  assert.equal(f.hub._leadRestartCalls.has(f.id), true);
  await f.hub.close();
  // The already scheduled callback observes the closed hub and exits before admission.
  await new Promise(resolve => setImmediate(resolve));
  await f.hub.withThread(f.id, () => {});
  assert.equal(f.machine.calls.some(call => call.method === 'POST' && call.path === '/v1/sessions'), false);
  const reopened = await f.openHub();
  const saved = await reopened.threadSnapshot(f.id);
  assert.ok(f.readCard(saved).attempt?.id);
  assert.equal(saved.sessions.length, 1);
  const card = f.readCard((await f.chat(undefined, reopened)).body);
  assert.equal(Boolean(card.answered), false);
  assert.equal(card.restarting, false);
});
