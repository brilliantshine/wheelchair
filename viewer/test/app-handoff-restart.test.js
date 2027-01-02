'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { donePr, stageFor } = require('../app/handoff.js');
const { event, sharedSetup, thread: makeThread, waitForHubEffect } = require('./helpers/app.js');
const { setup, close } = sharedSetup();
test('imported PR ignores older done cards and falls back to carried PR', () => {
  const thread = { imported: { at: '2026-01-02T00:00:00Z', pr_url: 'carried' }, cards: [{ kind: 'done', at: '2026-01-01T00:00:00Z', pr_url: 'old' }] };
  assert.equal(donePr(thread), 'carried');
  assert.equal(stageFor(thread, { plan_status: 'done' }), 'done');
  thread.cards.push({ kind: 'done', at: '2026-01-03T00:00:00Z', pr_url: 'new' });
  assert.equal(donePr(thread), 'new');
});

test('startup repairs only partial imported lead starts and registers plans', async (t) => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { Hub } = require('../app/hub.js');
  const path = require('node:path');
  const dir = await makeTemp('handoff-restart-');
  const hub = new Hub({ stateDir: dir, registerPlan: async (p) => registered.push(p) });
  const registered = [];
  await hub.state.init();
  const session = (role, extra = {}) => ({ name: role, role, live: true, status: 'starting', queue: [], ...extra });
  const base = { project: '/repo', machine: 'hub', cards: [], pinned: {}, queues: {}, sent: [], slug: 'plan', worktree: '/work', archived: false };
  await hub.save({ ...base, id: 'aaaaaaaaaaaa', imported: { at: '2026-01-01' }, sessions: [session('lead'), session('worker'), session('lead', { name: 'saved', first_message: true })] });
  await hub.save({ ...base, id: 'bbbbbbbbbbbb', sessions: [session('lead')] });
  await hub.save({ ...base, id: 'cccccccccccc', archived: true, sessions: [] });
  await hub.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const imported = await hub.thread('aaaaaaaaaaaa');
  assert.equal(imported.sessions[0].live, false); assert.ok(!Number.isNaN(Date.parse(imported.sessions[0].ended_at)));
  assert.equal(imported.sessions[1].live, true);
  assert.equal(imported.sessions[2].live, true);
  assert.equal((await hub.thread('bbbbbbbbbbbb')).sessions[0].live, true);
  assert.deepEqual(registered.sort(), [path.join('/work', 'docs/plans/plan'), path.join('/work', 'docs/plans/plan')]);
});

test('import restart saves context before launch, moves queues, and uses checkout SHA', async (t) => {
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c));
  const made = await makeThread(c);
  const registered = [];
  const hub = new Hub({ stateDir: c.state, registerPlan: async (p) => registered.push(p) });
  await hub.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const thread = await hub.thread(made.id);
  thread.sessions[0].live = false; thread.sessions[0].queue = [{ text: 'old context', source: 'context' }, { text: 'queued', source: 'user' }];
  thread.imported = { at: '2099-01-01T00:00:00Z', stage: 'approved', exported_at: '2026-01-01', pr_url: null, history: Array.from({ length: 60 }, (_, i) => i) };
  thread.worktree = null; thread.slug = 'plan'; thread.checkout_sha = 'a'.repeat(40);
  await hub.save(thread);
  const old = thread.sessions[0].name;
  const orphan = `wc-${made.id}-lead-8`; thread.queues[orphan] = [{ text: 'orphan queue', source: 'card' }]; await hub.save(thread);
  c.machine.handoffReplies.running = { names: [old, orphan, `wc-${made.id}-worker`] };
  c.machine.handoffReplies.kill = { names: [`wc-${made.id}-worker`] };
  const snapshots = []; const save = hub.save.bind(hub); let postsAtPending;
  hub.save = async (value) => { snapshots.push(structuredClone(value)); if (value.sessions.some((s) => s.status === 'pending')) postsAtPending = c.machine.calls.filter((x) => x.path === '/v1/sessions' && x.method === 'POST').length; return save(value); };
  const beforePosts = c.machine.calls.filter((x) => x.path === '/v1/sessions' && x.method === 'POST').length;
  const lead = await hub.restartLead(made.id);
  const pending = snapshots.flatMap((x) => x.sessions).find((x) => x.name === lead.name && x.status === 'pending');
  assert.equal(postsAtPending, beforePosts);
  assert.ok(pending); assert.equal(pending.live, false); assert.match(pending.queue[0].text, /^\[wc:context import\]/);
  assert.deepEqual(JSON.parse(pending.queue[0].text.split('Thread state:\n')[1]).import.history, Array.from({ length: 50 }, (_, i) => i + 10));
  assert.equal(lead.queue[1].text, 'queued');
  const kill = c.machine.calls.find((x) => x.body.action === 'kill'); assert.deepEqual(kill.body.names, [old, orphan]);
  assert.equal(lead.queue[2].text, 'orphan queue');
  const call = c.machine.calls.filter((x) => x.path === '/v1/sessions' && x.method === 'POST').at(-1);
  assert.deepEqual(call.body.from_remote_branch, { sha: 'a'.repeat(40) });
  assert.ok(registered.includes(`/tmp/${lead.name}/docs/plans/plan`));
});

test('import restart normalizes old owner tags in context and saved state', async (t) => {
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c));
  const made = await makeThread(c);
  const hub = new Hub({ stateDir: c.state }); await hub.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const thread = await hub.thread(made.id);
  thread.sessions[0].live = false;
  thread.sent = [{ source: 'collin', text: 'typed' }];
  thread.cards = [{ id: 'needs', kind: 'needs', resolved_by: 'collin' }];
  thread.pinned = { needs: { id: 'pinned', kind: 'needs', resolved_by: 'collin' }, other: 'card-id' };
  thread.imported = { at: '2099-01-01', history: [{ who: 'collin', text: 'history' }] };
  await hub.save(thread);
  const lead = await hub.restartLead(made.id);
  await event(c, made.id, lead.name, 'turn-ended');
  const delivered = await waitForHubEffect(() => c.machine.sessions.get(lead.name).submits?.[0], 'import context delivery');
  assert.match(delivered, /^\[wc:context import\]/);
  const state = JSON.parse(delivered.split('Thread state:\n')[1]);
  assert.equal(state.recent_messages[0].source, 'user');
  assert.equal(state.cards[0].resolved_by, 'user');
  assert.equal(state.pinned.needs.resolved_by, 'user');
  assert.equal(state.pinned.other, 'card-id');
  assert.equal(state.import.history[0].who, 'user');
  const saved = await hub.thread(made.id);
  assert.equal(saved.sent[0].source, 'user');
  assert.equal(saved.cards[0].resolved_by, 'user');
  assert.equal(saved.pinned.needs.resolved_by, 'user');
  assert.equal(saved.imported.history[0].who, 'user');
});

test('surviving orphan refuses restart without losing its queue', async (t) => {
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c));
  const made = await makeThread(c);
  const hub = new Hub({ stateDir: c.state }); await hub.state.init();
  const thread = await hub.thread(made.id); const old = thread.sessions[0];
  old.live = false; old.queue = [{ text: 'keep', source: 'context' }];
  thread.imported = { at: '2026-01-01', history: [] }; await hub.save(thread);
  c.machine.handoffReplies.running = { names: [old.name] }; c.machine.handoffReplies.kill = { names: [old.name] };
  await assert.rejects(hub.restartLead(made.id), /The previous agent is still stopping/);
  assert.equal((await hub.thread(made.id)).sessions[0].queue[0].text, 'keep');
});

test('ordinary restart with checkout SHA sends it to the machine', async (t) => {
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c));
  const made = await makeThread(c);
  const hub = new Hub({ stateDir: c.state }); await hub.state.init();
  const thread = await hub.thread(made.id); thread.sessions[0].live = false; thread.worktree = null; thread.checkout_sha = 'b'.repeat(40); await hub.save(thread);
  await hub.restartLead(made.id);
  const call = c.machine.calls.filter((x) => x.path === '/v1/sessions' && x.method === 'POST').at(-1);
  assert.deepEqual(call.body.from_remote_branch, { sha: 'b'.repeat(40) });
  assert.equal(c.machine.calls.some((x) => x.body.action === 'running'), false);
});

test('import context marker is presented in chat', () => {
  const { transcriptItems } = require('../app/chat.js');
  const raw = JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: '[wc:context import] details' } });
  assert.equal(transcriptItems('claude', raw, {})[0].text, 'Imported from a handoff');
});

test('merge watcher uses the imported PR over an old done card', async (t) => {
  const { makeTemp } = require('../../test-support/run-dir.js');
  const fs = require('node:fs/promises'); const path = require('node:path');
  const dir = await makeTemp('handoff-gh-'); const oldPath = process.env.PATH;
  await fs.writeFile(path.join(dir, 'gh'), '#!/bin/sh\nprintf \'{"state":"MERGED"}\'\n', { mode: 0o755 });
  process.env.PATH = `${dir}:${oldPath}`; t.after(() => { process.env.PATH = oldPath; });
  const pr = 'https://github.com/o/r/pull/2';
  const thread = { id: 'aaaaaaaaaaaa', imported: { at: '2026-01-02', pr_url: pr }, cards: [{ kind: 'done', at: '2026-01-01', pr_url: 'https://github.com/o/r/pull/1' }], pinned: {} };
  const hub = { allThreads: async () => [thread], thread: async () => thread, withThread: async (_, fn) => fn(), save: async () => {} };
  await require('../app/threads.js').pollMerged(hub);
  assert.equal(thread.merge_noticed_url, pr);
  assert.equal(thread.cards.at(-1).pr_url, pr);
});

test('partial imported start is repaired, killed, and restarted twice with the right context', async (t) => {
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c)); const made = await makeThread(c);
  const hub = new Hub({ stateDir: c.state, registerPlan: async () => { throw new Error('registration failed'); } });
  await hub.state.init(); const thread = await hub.thread(made.id); const old = thread.sessions[0];
  old.live = true; old.status = 'starting'; delete old.first_message; old.created_at = '2019-01-01';
  old.queue = [{ text: 'stale', source: 'context' }, { text: 'survives', source: 'user' }];
  thread.imported = { at: '2020-01-01', stage: 'approved', exported_at: '2019-12-30', pr_url: null, history: ['history'] };
  thread.slug = 'plan'; thread.checkout_sha = 'c'.repeat(40); await hub.save(thread);
  c.machine.handoffReplies.inspect = { worktree_exists: false };
  c.machine.handoffReplies.running = { names: [old.name] }; c.machine.handoffReplies.kill = { names: [] };
  await hub.init();
  t.after(() => { for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[key]); });
  const repaired = await hub.thread(made.id); assert.equal(repaired.sessions[0].live, false); assert.equal(repaired.sessions[0].status, 'ended');
  const first = await hub.restartLead(made.id);
  assert.match(first.queue[0].text, /^\[wc:context import\]/); assert.equal(first.queue[1].text, 'survives');
  const firstImport = JSON.parse(first.queue[0].text.split('Thread state:\n')[1]).import;
  const inspect = c.machine.calls.find((x) => x.body.action === 'inspect'); assert.equal(inspect.body.worktree, thread.worktree); assert.equal(inspect.body.head, thread.checkout_sha);
  const start = c.machine.calls.filter((x) => x.path === '/v1/sessions' && x.method === 'POST').at(-1);
  assert.deepEqual(start.body.from_remote_branch, { sha: thread.checkout_sha });
  assert.deepEqual(c.machine.calls.find((x) => x.body.action === 'kill').body.names, [old.name]);
  const current = await hub.thread(made.id); current.sessions.find((x) => x.name === first.name).live = false; await hub.save(current);
  c.machine.handoffReplies.inspect = { worktree_exists: true }; c.machine.handoffReplies.running = { names: [] };
  const second = await hub.restartLead(made.id);
  assert.match(second.queue[0].text, /^\[wc:context restart\]/);
  assert.deepEqual(JSON.parse(second.queue[0].text.split('Thread state:\n')[1]).import, firstImport);
  assert.equal(second.queue.filter((message) => message.source === 'context').length, 1);
});

test('imported Claude lead receives context immediately on start', async (t) => {
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c)); const made = await makeThread(c, { cli: 'claude' });
  const hub = new Hub({ stateDir: c.state }); await hub.state.init();
  const thread = await hub.thread(made.id); thread.sessions[0].live = false; thread.imported = { at: '2099-01-01', history: [] }; await hub.save(thread);
  c.machine.handoffReplies.running = { names: [] };
  const lead = await hub.restartLead(made.id);
  assert.match(c.machine.sessions.get(lead.name).submits[0], /^\[wc:context import\]/);
});

test('imported waiting lead retries with checkout SHA and delivers context', async (t) => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js'); const { retryWaiting } = require('../app/sessions.js');
  const c = await setup(); t.after(() => close(c)); const made = await makeThread(c, { cli: 'claude' });
  const hub = new Hub({ stateDir: c.state }); await hub.state.init();
  const thread = await hub.thread(made.id); thread.sessions[0].live = false; thread.imported = { at: '2099-01-01', history: [] }; thread.worktree = null; thread.checkout_sha = 'd'.repeat(40); await hub.save(thread);
  await settings.update(hub, (s) => { s.accounts.forEach((a) => { a.paused = true; }); });
  c.machine.handoffReplies.running = { names: [] };
  const waiting = await hub.restartLead(made.id);
  assert.equal(waiting.live, true); assert.equal(waiting.status, 'waiting');
  assert.deepEqual(waiting.pending_start.from_remote_branch, { sha: thread.checkout_sha });
  assert.match(waiting.queue[0].text, /^\[wc:context import\]/);
  assert.equal(c.machine.sessions.has(waiting.name), false);
  await settings.update(hub, (s) => { s.accounts.forEach((a) => { a.paused = false; }); });
  await retryWaiting(hub);
  const started = (await hub.thread(made.id)).sessions.find((s) => s.name === waiting.name);
  assert.equal(started.status, 'ready');
  const request = c.machine.calls.filter((x) => x.path === '/v1/sessions' && x.method === 'POST').at(-1);
  assert.deepEqual(request.body.from_remote_branch, { sha: thread.checkout_sha });
  assert.match(c.machine.sessions.get(waiting.name).submits[0], /^\[wc:context import\]/);
});

test('failed pending start retains non-context queue for the next restart and failed inspect is tolerated', async (t) => {
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c)); const made = await makeThread(c); const hub = new Hub({ stateDir: c.state }); await hub.state.init();
  const thread = await hub.thread(made.id); thread.sessions[0].live = false; thread.sessions[0].queue = [{ text: 'keep me', source: 'user' }];
  thread.imported = { at: '2099-01-01', history: [] }; thread.slug = 'plan'; thread.checkout_sha = 'e'.repeat(40); await hub.save(thread);
  c.machine.handoffReplies.running = { names: [] }; c.machine.handoffReplies.inspect = { result: 'failed', error: 'offline' }; c.machine.startOk = false;
  await assert.rejects(hub.restartLead(made.id), /start refused/);
  const failed = (await hub.thread(made.id)).sessions.at(-1); assert.equal(failed.status, 'failed'); assert.equal(failed.live, false); assert.equal(failed.queue[1].text, 'keep me');
  const call = hub.client.call.bind(hub.client);
  const settleCalls = [];
  hub.client.call = async (machine, path, method, body, timeout) => {
    if (method === 'POST' && path === `/v1/sessions/${encodeURIComponent(failed.name)}/settle-start`) {
      settleCalls.push({ path, starts: c.machine.calls.filter(x => x.method === 'POST' && x.path === '/v1/sessions').length });
      return { state: c.machine.sessions.has(failed.name) ? 'stopped' : 'absent' };
    }
    return call(machine, path, method, body, timeout);
  };
  const startsBefore = c.machine.calls.filter(x => x.method === 'POST' && x.path === '/v1/sessions').length;
  c.machine.startOk = true; const next = await hub.restartLead(made.id);
  assert.deepEqual(settleCalls, [{ path: `/v1/sessions/${encodeURIComponent(failed.name)}/settle-start`, starts: startsBefore }]);
  assert.equal(c.machine.calls.filter(x => x.method === 'POST' && x.path === '/v1/sessions').length, startsBefore + 1);
  assert.equal(next.queue[1].text, 'keep me'); assert.equal(next.queue.filter((m) => m.source === 'context').length, 1);
  const request = c.machine.calls.filter((x) => x.path === '/v1/sessions' && x.method === 'POST').at(-1);
  assert.equal(request.body.worktree, thread.worktree); assert.equal(request.body.from_remote_branch, undefined);
});

test('ordinary chat and merge watcher retain their different done-card rules', async (t) => {
  const { Hub } = require('../app/hub.js');
  const { makeTemp } = require('../../test-support/run-dir.js'); const fs = require('node:fs/promises'); const path = require('node:path');
  const c = await setup(); t.after(() => close(c)); const made = await makeThread(c); const hub = new Hub({ stateDir: c.state }); await hub.state.init();
  const thread = await hub.thread(made.id); const older = 'https://github.com/o/r/pull/1'; const replaced = 'https://github.com/o/r/pull/2';
  thread.cards.push({ kind: 'done', pr_url: older }, { kind: 'done', pr_url: replaced, replaced: true }, { kind: 'done', pr_url: '   ' }); await hub.save(thread);
  assert.equal((await hub.chat(made.id)).thread.pr_url, '   ');
  thread.cards.pop(); await hub.save(thread); assert.equal((await hub.chat(made.id)).thread.pr_url, replaced);
  thread.cards.push({ kind: 'done', pr_url: '   ' }); await hub.save(thread);
  const dir = await makeTemp('handoff-gh-'); const oldPath = process.env.PATH; const log = path.join(dir, 'calls');
  await fs.writeFile(path.join(dir, 'gh'), `#!/bin/sh\nprintf '%s' "$3" > '${log}'\nprintf '{"state":"MERGED"}'\n`, { mode: 0o755 });
  process.env.PATH = `${dir}:${oldPath}`; t.after(() => { process.env.PATH = oldPath; });
  await hub.pollMerged(); assert.equal(await fs.readFile(log, 'utf8'), older);
});

test('held peer messages follow context in normal and imported restart', async t => {
  const { Hub } = require('../app/hub.js');
  for (const imported of [false, true]) {
    const c = await setup(); t.after(() => close(c)); const made = await makeThread(c); const hub = new Hub({ stateDir: c.state }); await hub.state.init();
    const thread = await hub.thread(made.id); const old = thread.sessions[0]; old.live = false; old.queue = [{ text: 'held', source: 'session', peer: { thread: 'other', title: 'Other', session: 'peer' } }]; thread.queues[old.name] = old.queue;
    if (imported) thread.imported = { at: '2026-01-01', history: [] }; await hub.save(thread); c.machine.handoffReplies.running = { names: [] };
    const lead = await hub.restartLead(made.id); assert.match(lead.queue[0].text, /^\[wc:context/); assert.equal(lead.queue[1].text, 'held'); assert.equal(lead.queue[1].peer.thread, 'other');
  }
});

test('held peer queues do not make export busy and archive drops them', async t => {
  const { Hub } = require('../app/hub.js'); const { quietReason } = require('../app/handoff.js');
  const c = await setup(); t.after(() => close(c)); const made = await makeThread(c); const hub = new Hub({ stateDir: c.state }); await hub.state.init();
  const thread = await hub.thread(made.id); const old = thread.sessions[0]; old.live = false; old.status = 'ended'; old.queue = [{ text: 'held', peer: { thread: 'other' } }]; thread.queues[old.name] = old.queue; await hub.save(thread);
  assert.equal(quietReason(hub, thread), null);
  c.machine.handoffReplies.status = { dirty: false, branch: `wc/${made.id}`, head: 'a'.repeat(40), repository: 'github.com/owner/repo', plan_status: 'approved' };
  old.status = 'pending'; old.queue = [{ text: 'ordinary', source: 'user' }]; thread.queues[old.name] = old.queue; await hub.save(thread);
  await assert.rejects(hub.exportThread(made.id), /The lead is busy/);
  old.status = 'ended'; old.queue = [{ text: 'held', peer: { thread: 'other' } }]; thread.queues[old.name] = old.queue;
  thread.slug = 'plan'; await hub.save(thread);
  c.machine.handoffReplies.status = { dirty: false, branch: `wc/${made.id}`, head: 'a'.repeat(40), repository: 'github.com/owner/repo', plan_status: 'approved' };
  c.machine.handoffReplies.push = { head: 'a'.repeat(40), repository: 'github.com/owner/repo' };
  await hub.exportThread(made.id);
  let exported = await hub.thread(made.id); assert.deepEqual(exported.sessions[0].queue, []); assert.deepEqual(exported.queues[old.name], []);
  exported.handed_off = null; exported.sessions[0].queue = [{ text: 'held', peer: { thread: 'other' } }]; exported.queues[old.name] = exported.sessions[0].queue; await hub.save(exported);
  await hub.archive(made.id);
  const saved = await hub.thread(made.id); assert.equal(saved.archived, true); assert.deepEqual(saved.sessions[0].queue, []); assert.deepEqual(saved.queues[old.name], []);
});

test('archive drops held peer entries from a live lead but keeps ordinary entries', async t => {
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c)); const made = await makeThread(c); const hub = new Hub({ stateDir: c.state }); await hub.state.init();
  const thread = await hub.thread(made.id); const lead = thread.sessions[0]; lead.live = true; lead.status = 'ready';
  const peer = { text: 'held peer', peer: { thread: 'other' } }; const ordinary = { text: 'keep me', source: 'user' };
  lead.queue = [peer, ordinary]; thread.queues[lead.name] = [peer, ordinary]; thread.slug = 'plan'; await hub.save(thread);
  c.machine.handoffReplies.archive = { kept: [], kept_uploads: [], uploads_removed: true };
  await hub.archive(made.id);
  const saved = await hub.thread(made.id); const session = saved.sessions[0];
  assert.equal(saved.archived, true);
  assert.equal(session.queue.some((entry) => entry.peer), false); assert.equal(saved.queues[lead.name].some((entry) => entry.peer), false);
  assert.deepEqual(session.queue, [ordinary]); assert.deepEqual(saved.queues[lead.name], [ordinary]);
});

test('restart context carries current cards and frozen earlier rounds', () => {
  const { beforeRound2, finishedRound } = require('./helpers/finished-round.js');
  const { restartContextState } = require('../app/threads.js');
  const first = beforeRound2();
  const firstState = restartContextState(first, 'user');
  assert.deepEqual(firstState.cards, first.cards.filter(c => !c.replaced));
  assert.equal(firstState.slug, 'first');
  assert.equal('round' in firstState, false);
  assert.equal('earlier_rounds' in firstState, false);
  const second = finishedRound(); second.slug = 'second';
  second.cards.push({ id: 'new-idea', kind: 'idea', bullets: [] });
  const state = restartContextState(second, 'user');
  assert.equal(state.slug, 'second');
  assert.deepEqual(state.round, second.round);
  assert.deepEqual(state.cards.map(c => c.id), ['round-2', 'new-idea']);
  assert.deepEqual(state.earlier_rounds, second.rounds.map(({ n, title, slug, prs }) => ({ n, title, slug, prs })));
});

function assertClaimMessage(message, action, digest) {
  const [subject, ...trailer] = message.split('\n');
  assert.match(subject, new RegExp(`^handoff: ${action} [0-9-]{10}T[0-9:.]{12}Z [0-9a-f]{8}$`));
  assert.deepEqual(trailer, digest ? ['', `Wheelchair-Linear-Pickup: ${digest}`] : []);
}
test('native import and Undo send only their original Git subjects', async t => {
  const board = require('./helpers/linear-board.js');
  const { hub } = await board.linkedSetup(t);
  const ops = require('../app/handoff-ops.js');
  const id = '0123456789ab', head = 'a'.repeat(40), claim = 'b'.repeat(40);
  const file = { version: 1, repository: 'github.com/o/r', branch: `wc/${id}`, head, stage: 'approved', thread: { id, title: 'Native' } };
  const messages = [];
  hub.restartLead = async () => {};
  hub.client.handoff = async (_, input) => {
    if (input.action === 'claim-commit') messages.push(input.message);
    return ({ inspect: { repository: file.repository, worktree_exists: false }, known: { checked_out: [] },
      'claim-commit': { sha: claim }, 'claim-push': { result: 'landed' }, 'set-branch': { result: 'ok' },
      running: { names: [] }, reopen: { result: 'ok' } })[input.action];
  };
  await ops.startCreate(hub, { ...board.project, file });
  const thread = await hub.thread(id);
  thread.handed_off = { head: claim };
  await hub.save(thread);
  await ops.undo(hub, id);
  assert.equal(messages.length, 2);
  assertClaimMessage(messages[0], 'picked up');
  assertClaimMessage(messages[1], 'taken back');
});

test('an unclaimed Linear operation releases its issue only after cancellation settles', async t => {
  const board = require('./helpers/linear-board.js');
  const ctx = await board.linkedSetup(t);
  const ops = require('../app/handoff-ops.js');
  const project = board.project;
  const owner = ctx.hub.linearBoard;
  const id = '0123456789ab';
  const file = { version: 7, repository: 'github.com/o/r', branch: `wc/${id}`, head: 'a'.repeat(40), stage: 'approved', thread: { id, title: 'Handoff', slug: 'handoff' } };
  const pickup = { board_key: (await owner.project(project)).key, export_id: 'cancel-export', workspace_id: 'workspace', issue_id: 'first', assignee_id: 'person', digest: 'a'.repeat(64) };
  const actions = [];
  let confirmed = false;
  ctx.hub.client.handoff = async (_, input) => {
    actions.push(input.action);
    if (input.action === 'claim-commit') {
      assertClaimMessage(input.message, 'picked up', pickup.digest);
    }
    return ({ inspect: { repository: file.repository, worktree_exists: false }, known: { checked_out: [] },
      'claim-commit': { sha: 'b'.repeat(40) }, 'claim-push': { result: 'unknown' },
      'claim-state': { result: 'parent', drained: confirmed } })[input.action];
  };

  await assert.rejects(ctx.hub.withThread(id, () => ops.createLocked(ctx.hub, { ...project, file, pickup })), { kind: 'linear-mismatch' });
  assert.equal(actions.includes('claim-commit'), false);
  assert.equal(actions.includes('claim-push'), false);
  let proof = true;
  ctx.hub.linearHandoffs = { verifyPickup: async () => proof };
  await assert.rejects(ops.runOperation(ctx.hub, id), /Couldn't update the branch/);
  const other = await board.thread(ctx, 'ordinary');
  const link = () => owner.link({ ...project, issue: 'first', thread: other.id });
  await assert.rejects(link(), /handoff is reserving/);
  await assert.rejects(ops.cancel(ctx.hub, id), /still settling/);
  await assert.rejects(link(), /handoff is reserving/);
  confirmed = true;
  proof = false;
  await assert.rejects(ops.runOperation(ctx.hub, id), { kind: 'linear-mismatch' });
  assert.equal(actions.filter(action => action === 'claim-push').length, 1);
  assert.deepEqual(await ops.cancel(ctx.hub, id), { outcome: 'cancelled', id });
  await assert.rejects(ctx.hub.thread(id), { status: 404 });
  await link();
  assert.equal((await owner.store.get(pickup.board_key)).links[other.id].issue_id, 'first');
  assert.equal(actions.filter(action => action === 'claim-state').length, 3);
});

for (const archived of [false, true]) test(`a landed Linear return retries the receipt after restart (${archived ? 'Archive' : 'active'})`, async t => {
  const board = require('./helpers/linear-board.js');
  const { startMachine, REPO_HEAD } = require('./helpers/app-machine');
  const { Hub } = require('../app/hub.js');
  const ops = require('../app/handoff-ops.js');
  const machine = await startMachine();
  t.after(() => machine.stop());
  const ctx = await board.linkedSetup(t, { machine });
  const project = board.project, hub = ctx.hub, id = '0123456789ac';
  const file = { version: 7, repository: 'github.com/o/r', branch: `wc/${id}`, head: 'b'.repeat(40), stage: 'approved',
    thread: { id, title: 'Handoff', slug: 'handoff' }, linear: { export_id: 'return-export', workspace_id: 'workspace', issue_id: 'first', assignee_id: 'person' } };
  const bytes = Buffer.from(JSON.stringify(file));
  const expectedLink = { issue_id: 'first', round: 2 };
  const claim = 'c'.repeat(40), order = [];
  const starts = () => machine.calls.filter(call => call.path === '/v1/sessions' && call.method === 'POST').length;
  hub.linearHandoffs = { verifyPickup: async input => {
    assert.deepEqual(input.linear, file.linear);
    assert.equal(input.head, file.head);
    order.push('proof');
    return true;
  } };
  await board.thread(ctx, id, { branch: file.branch, title: file.thread.title, slug: file.thread.slug,
    handed_off: { head: 'a'.repeat(40) }, round: { n: 2 }, provider: 'claude', cli: 'claude' });
  await hub.linearBoard.link({ ...project, issue: 'first', thread: id });
  const pickup = await require('../app/handoff-import.js').prepareLinearPickup(hub, file, bytes, project.machine, project.project, await hub.thread(id));
  await hub.linearBoard.store.change(pickup.board_key, entry => { entry.links[id].round = 1; });
  Object.assign(machine.handoffReplies, {
    inspect: { repository: file.repository, relation: 'ahead', worktree_exists: false },
    known: { checked_out: [] }, 'claim-commit': () => { order.push('commit'); return { sha: claim }; },
    'claim-push': () => { order.push('claim'); return { result: 'unknown', error: 'reply lost' }; },
    'claim-state': () => { order.push('settle'); return { result: 'landed' }; },
    running: { names: [] }, reopen: { result: 'ok' }
  });
  await assert.rejects(hub.withThread(id, async () => ops.advanceLocked(hub, await hub.thread(id), file, { pickup })), /reply lost/);
  assert.deepEqual(order, ['proof', 'commit', 'proof', 'claim']);
  const claimMessage = machine.calls.find(call => call.body?.action === 'claim-commit').body.message;
  assertClaimMessage(claimMessage, 'picked up', require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
  assert.equal((await hub.thread(id)).handoff_op.push_state, 'sent');
  assert.equal((await hub.thread(id)).handoff_op.claim_landed, false);
  ctx.fake.data.issues[0].assignee = { id: 'other' };
  assert.equal((await hub.linearBoard.store.get(pickup.board_key)).links[id].round, 1);
  assert.equal(starts(), 0);
  if (archived) {
    const thread = await hub.thread(id);
    thread.archived = true;
    await hub.save(thread);
  }
  await hub.close();

  const expectedReceipt = { ...project, thread_id: id, repository: file.repository, branch: file.branch,
    head: file.head, linear: file.linear, digest: pickup.digest, claim_sha: claim };
  const intents = [];
  async function restart(fail) {
    const restarted = new Hub({ stateDir: hub.stateDir, origins: { loopback: board.ORIGIN }, codeVersion: REPO_HEAD });
    restarted.linear.baseUrl = ctx.fake.url;
    t.after(() => restarted.close());
    await restarted.init();
    restarted.linearHandoffs.queuePickupReceipt = async context => {
      assert.deepEqual(context, expectedReceipt);
      assert.deepEqual((await restarted.linearBoard.store.get(pickup.board_key)).links[id], expectedLink);
      const durable = JSON.parse(await require('node:fs/promises').readFile(restarted.state.threadPath(id), 'utf8'));
      assert.equal(durable.handoff_op.applied, true);
      assert.equal(durable.handoff_op.claim_sha, claim);
      assert.equal(durable._linear_handoff_pickup.claim_sha, claim);
      assert.equal(starts(), 0);
      order.push('receipt');
      if (fail) throw new Error('receipt storage unavailable');
      intents.push(context);
    };
    const dispatch = restarted.restartLead.bind(restarted);
    restarted.restartLead = async (...args) => {
      assert.equal(archived, false);
      assert.deepEqual(intents, [expectedReceipt]);
      assert.equal((await restarted.thread(id)).handoff_op, undefined);
      order.push('resume');
      return dispatch(...args);
    };
    return restarted;
  }

  const restarted = await restart(true);
  assert.equal((await restarted.linearBoard.store.get(pickup.board_key)).handoff_reservations[id].digest, pickup.digest);
  machine.handoffReplies['set-branch'] = { result: 'ok' };
  const archive = async current => ops.archiveOwnership(current, await current.thread(id));
  if (archived) assert.match((await archive(restarted)).reasons[0].message, /receipt storage unavailable/);
  else await assert.rejects(ops.runOperation(restarted, id), /receipt storage unavailable/);
  assert.equal((await restarted.thread(id)).handoff_op.applied, true);
  assert.deepEqual(intents, []);
  assert.equal(starts(), 0);

  if (!archived) {
    const get = async route => {
      const response = await board.appRoute({ hub: restarted }, 'GET', route);
      assert.equal(response.status, 200);
      return response.body;
    };
    const direct = await get(`threads/${id}`);
    const chat = (await get(`threads/${id}/chat`)).thread;
    const lean = (await get('threads?view=list')).threads.find(row => row.id === id);
    const full = (await get('threads')).threads.find(row => row.id === id);
    for (const view of [direct, chat, lean, full]) {
      assert.equal(Object.hasOwn(view, '_linear_handoff_pickup'), false);
      assert.equal(Object.hasOwn(view.handoff_op, 'linear_pickup'), false);
      assert.equal(Object.hasOwn(view.handoff_op, 'claim_sha'), false);
      assert.equal(view.handoff_op.kind, 'advance');
      assert.equal(view.handoff_op.last_error, 'receipt storage unavailable');
    }
    assert.deepEqual(chat.handoff_op, { kind: 'advance', last_error: 'receipt storage unavailable', can_cancel: false });
    assert.equal(direct.handoff_op.parent, file.head);
  }
  await restarted.close();

  const recovered = await restart(false);
  if (archived) assert.equal((await archive(recovered)).resolved, true);
  else {
    const retry = await board.appRoute({ hub: recovered }, 'POST', `threads/${id}/retry-handoff`);
    assert.deepEqual(retry, { status: 200, body: { outcome: 'advanced', id } });
  }
  const updated = await recovered.thread(id);
  assert.equal(updated.checkout_sha, claim);
  assert.equal(updated.archived, archived);
  assert.equal(updated.handoff_op, undefined);
  assert.equal(updated.handed_off, null);
  assert.deepEqual(updated._linear_handoff_pickup, { ...file.linear, digest: pickup.digest, head: file.head, claim_sha: claim,
    resumed: !archived, ...(archived ? {} : { run_id: updated.local_run_id, activated: true }) });
  await ops.resumeLinearPickup(recovered, id, claim);
  assert.deepEqual(intents, [expectedReceipt]);
  assert.deepEqual(Object.keys((await recovered.linearBoard.store.get(pickup.board_key)).handoff_reservations), []);
  assert.deepEqual(order, ['proof', 'commit', 'proof', 'claim', 'settle', 'receipt', 'receipt', ...(archived ? [] : ['resume'])]);
  for (const action of ['claim-commit', 'claim-push', 'set-branch']) {
    assert.equal(machine.calls.filter(call => call.body?.action === action).length, 1, action);
  }
  assert.equal(starts(), archived ? 0 : 1);
});

async function linearClaimFixture({ hub, fake }, mode) {
  const board = require('./helpers/linear-board.js');
  const { project } = board;
  const id = '0123456789ad';
  const linear = { export_id: 'claim-export', workspace_id: 'workspace', issue_id: 'first', assignee_id: 'person' };
  const file = { format: 'wheelchair-handoff', version: 7, exported_at: '2027-01-01T00:00:00Z', history: [],
    repository: 'github.com/o/r', branch: `wc/${id}`, head: 'a'.repeat(40), stage: 'approved',
    thread: { id, title: 'Handoff', slug: 'handoff' }, linear };
  const bytes = Buffer.from(JSON.stringify(file));
  const pickup = await require('../app/handoff-import.js').prepareLinearPickup(hub, file, bytes, project.machine, project.project);
  const { files } = await hub.linear.forProject(project);
  const key = 'fixture-publish:claim-export';
  const { assetUrl } = await files.upload({ issueId: 'first', assigneeId: 'person', filename: 'handoff.wheelchair.json',
    bytes: mode === 'wrong bytes' ? Buffer.concat([bytes, Buffer.from(' ')]) : bytes });
  await files.publish({ key, issueId: 'first', assigneeId: 'person', assetUrl, title: 'Wheelchair handoff', metadata: {
    wheelchair_handoff: 1, ...linear, sha256: pickup.digest, head: file.head, branch: file.branch,
    repository: file.repository, thread_id: id, sender_id: 'other'
  } });
  await board.until(async () => (await files.receipt(key))?.ok === true);
  if (mode === 'removed attachment') fake.data.attachments.length = 0;
  return { file, pickup };
}

function linearClaimReply(file, input, head = file.head) {
  return ({
    inspect: { repository: file.repository, worktree_exists: false, remote_tip: head, remote_has_branch: true, remote_contains_head: true },
    known: { checked_out: [] },
    'export-state': { ...input, result: 'head-available', remote_tip: head, drained: true },
    'claim-commit': { sha: 'b'.repeat(40) },
    'claim-push': { result: 'landed' }
  })[input.action];
}

for (const mode of ['removed attachment', 'wrong bytes', 'moved Git head']) test(`manual Linear import with ${mode} never invokes claim-commit`, async t => {
  const board = require('./helpers/linear-board.js');
  const ctx = await board.linkedSetup(t);
  const { hub } = ctx;
  const { file, pickup } = await linearClaimFixture(ctx, mode);
  const ops = require('../app/handoff-ops.js');
  const calls = [];
  hub.client.handoff = async (_, input) => {
    calls.push(input.action);
    return linearClaimReply(file, input, mode === 'moved Git head' ? 'c'.repeat(40) : file.head);
  };

  const create = () => hub.withThread(file.thread.id, () => ops.createLocked(hub, { ...board.project, file, pickup }));
  await assert.rejects(create(), { kind: 'linear-mismatch' });
  assert.equal(calls.includes('claim-commit'), false);
  assert.equal(calls.includes('claim-push'), false);
  assert.equal((await hub.thread(file.thread.id)).handoff_op.claim_sha, null);
});

test('assignment changing during claim-commit blocks the new push and a later retry', async t => {
  const board = require('./helpers/linear-board.js');
  const { hub, fake } = await board.linkedSetup(t);
  const ops = require('../app/handoff-ops.js');
  const { project } = board;
  const { file, pickup } = await linearClaimFixture({ hub, fake });
  const id = file.thread.id, sha = 'b'.repeat(40);
  let markEntered, release;
  const entered = new Promise(resolve => { markEntered = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  const calls = [], proof = [];
  const verifyPickup = hub.linearHandoffs.verifyPickup.bind(hub.linearHandoffs);
  hub.linearHandoffs.verifyPickup = async context => {
    proof.push((await hub.thread(id)).handoff_op.claim_sha);
    return verifyPickup(context);
  };
  hub.client.handoff = async (_, input) => {
    const { action } = input;
    calls.push(action);
    if (action === 'claim-commit') { markEntered(); await held; return { sha }; }
    return linearClaimReply(file, input);
  };
  const operation = hub.withThread(id, () => ops.createLocked(hub, { ...project, file, pickup }));
  const rejected = assert.rejects(operation, { kind: 'linear-mismatch' });
  try {
    await board.deadline(Promise.race([entered, operation]));
    fake.data.issues[0].assignee = { id: 'other' };
  } finally {
    release();
    await rejected;
  }
  assert.deepEqual(proof, [null, sha]);
  assert.equal((await hub.thread(id)).handoff_op.push_state, 'committed');
  await assert.rejects(ops.runOperation(hub, id), { kind: 'linear-mismatch' });
  assert.equal(calls.includes('claim-push'), false);
  assert.equal(calls.filter(action => action === 'claim-commit').length, 1);
});
