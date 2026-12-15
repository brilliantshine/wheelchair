'use strict';

// Deterministic hub fixtures; the lifecycle and delivery services are doubles.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const { emptyThread } = require('../app/threads.js');
const { makeDir } = require('./helpers/server.js');
const settings = require('../app/settings.js');
const lead = require('../app/project-lead.js');
const memory = require('../app/project-lead-memory.js');

test('deterministic memory persistence, replay, duplicate and revision-checked browser correction', async t => {
  const hub = new Hub({ stateDir: await makeDir('memory-') }); await hub.state.init();
  await settings.update(hub, s => { s.project_leads = 'on'; });
  const owner = { ...emptyThread({ machine: 'hub', project: '/tmp/memory-project' }), project_lead: true };
  owner.sessions = [{ name: 'lead', role: 'lead', live: true, ready: true, status: 'ready', worktree: `/tmp/project-lead-${owner.id}` }];
  await hub.save(owner);
  const oldCheck = lead.checkCurrent, oldGeneration = lead.currentGeneration;
  lead.checkCurrent = async () => {}; lead.currentGeneration = async () => ({ generation: 0, started_at: null });
  t.after(() => { lead.checkCurrent = oldCheck; lead.currentGeneration = oldGeneration; });
  const action = (action, payload) => memory.agent(hub, owner.id, { action, payload, calling_session: 'lead' }, 'hub');
  const get = () => memory.browser(hub, owner.id, { method: 'GET', query: new URLSearchParams() });
  const save = { request_id: 'first', category: 'decision', text: 'Use blue', source: { type: 'repo', path: 'README.md' } };
  const first = await action('memory-save', save);
  assert.equal(first.entry.text, 'Use blue');
  assert.equal((await action('memory-save', save)).replay, true);
  await assert.rejects(action('memory-save', { ...save, text: 'Use green' }), /request id already used/);
  const duplicate = await action('memory-save', { ...save, request_id: 'second' });
  assert.equal(duplicate.duplicate, true);
  assert.deepEqual(await action('memory-save', { ...save, request_id: 'second' }), {
    ok: true, id: duplicate.entry.id, revision: duplicate.entry.revision, replay: true, duplicate: true,
  });
  assert.equal((await get()).entries.length, 1);
  const updated = await memory.browser(hub, owner.id, { method: 'PATCH', input: { id: first.entry.id, revision: first.entry.revision, text: 'Use green' } });
  assert.equal(updated.entry.text, 'Use green');
  assert.equal(updated.entry.correction.by, 'you');
  await assert.rejects(memory.browser(hub, owner.id, { method: 'PATCH', input: { id: first.entry.id, revision: first.entry.revision, text: 'stale' } }), /changed/);
  assert.equal((await get()).entries[0].text, 'Use green');
  await assert.rejects(action('memory-save', { ...save, request_id: 'bad', source: { type: 'repo', path: '../secret' } }), /invalid source path/);
  await assert.rejects(action('memory-save', { ...save, request_id: 'old-evidence' }), /previously corrected/);
  await assert.rejects(memory.agent(hub, owner.id, { action: 'memory', calling_session: 'lead' }, null), /machine/);
  await assert.rejects(memory.agent(hub, owner.id, { action: 'memory', calling_session: 'lead' }, 'other'), /machine/);
  assert.equal((await action('memory-save', save)).replay, true);
});

test('deterministic evidence, replay and pagination retain their project and generation boundaries', async t => {
  const hub = new Hub({ stateDir: await makeDir('memory-evidence-') }); await hub.state.init();
  await settings.update(hub, s => { s.project_leads = 'on'; });
  const owner = { ...emptyThread({ machine: 'hub', project: '/tmp/project' }), project_lead: true };
  owner.sessions = [{ name: 'lead-evidence', role: 'lead', live: true, ready: true, status: 'ready', worktree: `/tmp/project-lead-${owner.id}` }];
  const source = emptyThread({ machine: 'hub', project: owner.project });
  const foreign = emptyThread({ machine: 'hub', project: '/tmp/foreign' });
  await Promise.all([owner, source, foreign].map(record => hub.save(record)));
  const oldCheck = lead.checkCurrent, oldGeneration = lead.currentGeneration;
  const chat = require('../app/chat.js'), oldChat = chat.visibleConversationItems;
  lead.checkCurrent = async () => {};
  lead.currentGeneration = async () => ({ generation: 0, started_at: null });
  chat.visibleConversationItems = async () => [{ id: 'visible', type: 'human', text: 'Visible source words' }, { id: 'hidden', type: 'tool', text: 'private' }];
  t.after(() => { lead.checkCurrent = oldCheck; lead.currentGeneration = oldGeneration; chat.visibleConversationItems = oldChat; });
  const call = (action, payload) => memory.agent(hub, owner.id, { action, payload, calling_session: 'lead-evidence' }, 'hub');
  const get = query => memory.browser(hub, owner.id, { method: 'GET', query: new URLSearchParams(query) });
  const evidence = { request_id: 'evidence', category: 'goal', text: 'A goal', source: { type: 'conversation', thread_id: source.id, message_id: 'visible' } };
  const first = await call('memory-save', evidence);
  assert.equal(first.entry.source.excerpt, 'Visible source words');
  assert.match(first.entry.source.href, new RegExp(source.id));
  chat.visibleConversationItems = async () => [{ id: 'visible', type: 'human', text: `outside data for ${foreign.id}` }];
  assert.equal((await get({})).entries[0].source.excerpt, null);
  await assert.rejects(call('memory-save', { ...evidence, request_id: 'outside-text' }), /unavailable/);
  chat.visibleConversationItems = async () => [{ id: 'visible', type: 'human', text: 'Visible source words' }];

  await assert.rejects(call('memory-save', { ...evidence, request_id: 'hidden', source: { ...evidence.source, message_id: 'hidden' } }), /unavailable/);
  await assert.rejects(call('memory-save', { ...evidence, request_id: 'foreign', source: { type: 'conversation', thread_id: foreign.id } }), /outside/);
  source.archived = true; await hub.save(source);
  assert.equal((await call('memory-save', evidence)).replay, true);
  assert.equal((await get({})).entries[0].source.excerpt, null);
  await assert.rejects(call('memory-save', { ...evidence, request_id: 'archived' }), /unavailable/);
  source.archived = false; source.created_at = '2020-01-01T00:00:00.000Z'; await hub.save(source);
  lead.currentGeneration = async () => ({ generation: 1, started_at: '2021-01-01T00:00:00.000Z' });
  await assert.rejects(call('memory-save', { ...evidence, request_id: 'old' }), /predates/);
  assert.equal((await call('memory-save', evidence)).replay, true);
  assert.equal((await get({})).entries[0].source.excerpt, null);
  await call('memory-save', { request_id: 'search-words', category: 'working convention', text: 'Weekly release rehearsal has the internal codename Orchid Beacon', source: { type: 'repo', path: 'docs/file.md' } });
  assert.equal((await get({ query: 'weekly RELEASE rehearsal codename' })).entries[0].text, 'Weekly release rehearsal has the internal codename Orchid Beacon');
  assert.equal((await get({ query: 'orchid working rehearsal' })).entries.length, 1);
  assert.equal((await get({ query: 'orchid weekly absent' })).entries.length, 0);
  for (let i = 0; i < 51; i++) await call('memory-save', { request_id: `page-${i}`, category: 'decision', text: `Decision number ${i}`, source: { type: 'repo', path: 'docs/file.md' } });
  const page = await get({ query: 'Decision number' });
  assert.equal(page.entries.length, 50); assert.ok(page.next_cursor);
  assert.equal((await get({ query: 'Decision number', cursor: page.next_cursor })).entries.length, 1);
  await assert.rejects(get({ query: 'different', cursor: page.next_cursor }), /cursor/);
  for (const path of ['/absolute', '../secret', 'a/../secret', 'C:\\secret']) await assert.rejects(call('memory-save', { request_id: path, category: 'goal', text: 'A different goal', source: { type: 'repo', path } }), /invalid source path/);
  await assert.rejects(call('memory-save', { request_id: 'long', category: 'goal', text: 'x'.repeat(2001), source: { type: 'repo', path: 'a' } }), /invalid text/);
  const stored = await hub.thread(owner.id);
  assert.doesNotMatch(JSON.stringify(require('../app/chat-comparisons.js').publicSnapshot(stored)), /A goal|Decision number/);
});

test('deterministic memory correction through the production trusted proof boundary', async () => {
  const hub = new Hub({ stateDir: await makeDir('memory-proof-contract-') });
  await hub.state.init();
  await settings.update(hub, s => { s.project_leads = 'on'; });
  const owner = { ...emptyThread({ machine: 'hub', project: '/tmp/project' }), project_lead: true };
  const binding = { session_instance: 'instance', pane_generation: 2 };
  const hold = { ...binding, session: 'lead-proof', submit_id: 'submit', turn_id: 'turn' };
  owner.sessions = [{
    name: hold.session, role: 'lead', live: true, ready: true, status: 'ready',
    worktree: `/tmp/project-lead-${owner.id}`, ...binding, active_completion_hold: hold,
  }];
  await hub.save(owner);
  const call = (action, payload, proof) => require('../app/project-lead-actions.js').dispatch(hub, {
    action, payload, _memory_turn: proof, calling_session: hold.session,
  }, 'hub');
  const saved = await call('memory-save', { request_id: 'save', category: 'goal', text: 'Old goal', source: { type: 'repo', path: 'README.md' } });
  const correction = { request_id: 'correct', id: saved.entry.id, revision: saved.entry.revision, text: 'New goal' };
  const proof = { ...hold, active: true };
  const delivered = { source: 'user', to: hold.session, queue_id: 'queue', submit_id: hold.submit_id, text: 'Please correct the memory to New goal', receipt_binding: binding };
  await assert.rejects(call('memory-correct', { ...correction, _memory_turn: proof }), /could not be verified/);
  let record = await hub.thread(owner.id);
  record.sessions[0].queue = [delivered]; await hub.save(record);
  await assert.rejects(call('memory-correct', correction, proof), /could not be verified/);
  record = await hub.thread(owner.id);
  record.sent = [{ ...delivered, to: 'different session' }]; await hub.save(record);
  await assert.rejects(call('memory-correct', correction, proof), /could not be verified/);
  record = await hub.thread(owner.id);
  record.sent = [{ ...delivered, text: '[wc:from app] New goal' }]; await hub.save(record);
  await assert.rejects(call('memory-correct', correction, proof), /could not be verified/);
  record = await hub.thread(owner.id);
  record.sent = [delivered]; await hub.save(record);
  const result = await call('memory-correct', correction, proof);
  assert.equal(result.entry.text, 'New goal');
  assert.equal(result.entry.correction.by, 'you');
  assert.deepEqual(result.entry.source, saved.entry.source);
  assert.equal((await call('memory-correct', correction)).replay, true);
  await assert.rejects(call('memory-correct', { ...correction, request_id: 'stale' }, proof), /memory entry changed/);
});

test('deterministic caller copy, active session, and status admission', () => {
  const { requireLiveCopy } = memory;
  const session = { name: 'lead', role: 'lead', live: true, ready: true, status: 'ready', worktree: '/machine/project-lead-thread' };
  const thread = { id: 'thread', active_lead: 'lead', sessions: [session] };
  assert.equal(requireLiveCopy(thread, 'lead'), session);
  for (const change of [{ worktree: null }, { worktree: '/machine/other-copy' }, { ready: false }, { status: 'waiting' }, { live: false }, { role: 'worker' }]) {
    assert.throws(() => requireLiveCopy({ ...thread, sessions: [{ ...session, ...change }] }, 'lead'), /current ready project lead/);
  }
  assert.throws(() => requireLiveCopy({ ...thread, active_lead: 'other' }, 'lead'), /current ready/);
  assert.throws(() => requireLiveCopy({ ...thread, stop_pending: true }, 'lead'), /current ready/);
  assert.throws(() => requireLiveCopy(thread, 'other'), /current ready/);
  assert.equal(requireLiveCopy({ ...thread, worktree: session.worktree, sessions: [{ ...session, worktree: null }] }, 'lead').name, 'lead');
});

test('deterministic lookup survives hub, normal and silent session replacement and stops', async () => {
  const stateDir = await makeDir('memory-replace-');
  let hub = new Hub({ stateDir }); await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  const owner = { ...emptyThread({ machine: 'hub', project: '/hello' }), project_lead: true, active_lead: 'initial' };
  const copy = `/machine/project-lead-${owner.id}`;
  owner.sessions = [{ name: 'initial', role: 'lead', live: true, status: 'ready', worktree: copy }];
  await hub.save(owner);
  const dispatch = (calling_session, action = 'memory', extra = {}, machine = 'hub') =>
    require('../app/project-lead-actions.js').dispatch(hub, { action, calling_session, ...extra }, machine);
  const saved = await dispatch('initial', 'memory-save', {
    payload: { request_id: 'replace', category: 'preference', text: 'Prefer tea', source: { type: 'repo', path: 'README.md' } },
  });
  let previous = 'initial';
  for (const replacement of ['normal', 'silent']) {
    const current = await hub.state.thread(owner.id);
    current.sessions.find(s => s.name === previous).live = false;
    current.active_lead = replacement;
    current.sessions.push({ name: replacement, role: 'lead', live: true, status: 'ready', ready: true, worktree: copy });
    await hub.save(current);
    // A fresh hub also tests disk persistence, without keeping the prior process's record cache.
    hub = new Hub({ stateDir }); await hub.state.init();
    await assert.rejects(dispatch(previous), /only a project lead/);
    assert.equal((await dispatch(replacement)).entries[0].id, saved.entry.id);
    previous = replacement;
  }
  const current = await hub.state.thread(owner.id);
  for (const session of current.sessions) session.live = false;
  await hub.save(current);
  await assert.rejects(dispatch('silent'), /only a project lead/);
  const get = () => memory.browser(hub, owner.id, { method: 'GET' });
  assert.equal((await get()).entries[0].id, saved.entry.id);
  await settings.update(hub, value => { value.project_leads = 'off'; });
  await assert.rejects(get(), /project leads are off/);
  await settings.update(hub, value => { value.project_leads = 'on'; });
  assert.equal((await get()).entries[0].id, saved.entry.id);
  assert.equal((await hub.state.thread(owner.id)).sessions.length, 3);
});

test('deterministic dispatch isolates identical paths, multi-repo membership and role authority', async () => {
  const hub = new Hub({ stateDir: await makeDir('memory-projects-') }); await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  hub.machines = async () => ({ hub: { name: 'hub' }, remote: { name: 'remote' } });
  const paths = { standalone: '/same', remote: '/same', multi: 'multi:group', ordinary: '/same', assistant: null };
  await settings.createMultiRepoProject(hub, { id: 'group', machine: 'hub', primary: 'app', name: 'Group', repos: [{ alias: 'app', path: paths.standalone }, { alias: 'docs', path: '/docs' }] });
  const records = {};
  for (const [name, project] of Object.entries(paths)) {
    const record = emptyThread({ machine: name === 'remote' ? 'remote' : 'hub', project });
    if (name === 'assistant') record.assistant = true;
    else if (name !== 'ordinary') record.project_lead = true;
    record.sessions = [{ name, role: 'lead', live: true, status: 'ready', worktree: `/machine/project-lead-${record.id}` }];
    records[name] = record; await hub.save(record);
  }
  const dispatch = (name, action, payload, machine = 'hub') =>
    require('../app/project-lead-actions.js').dispatch(hub, { action, calling_session: name, payload }, machine);
  const finding = { request_id: '__proto__', category: 'goal', text: 'Only this project', source: { type: 'repo', path: 'src/index.js' } };
  await dispatch('standalone', 'memory-save', finding);
  assert.deepEqual((await dispatch('remote', 'memory', undefined, 'remote')).entries, []);
  assert.deepEqual((await dispatch('multi', 'memory')).entries, []);
  await assert.rejects(dispatch('remote', 'memory'), /machine does not match/);
  await assert.rejects(dispatch('standalone', 'memory', undefined, null), /machine does not match/);
  for (const name of ['assistant', 'ordinary']) await assert.rejects(dispatch(name, 'memory'), /only a project lead/);
  await assert.rejects(dispatch('multi', 'memory-save', finding), /invalid source member/);
  const other = await dispatch('multi', 'memory-save', { ...finding, text: 'Multi-repo only', source: { ...finding.source, member: 'app' } });
  assert.match(other.entry.source.label, /^app: /);
  await assert.rejects(dispatch('multi', 'memory-save', { ...finding, request_id: 'standalone-source', source: { type: 'conversation', thread_id: records.ordinary.id } }), /outside/);
  await settings.deleteMultiRepoProject(hub, 'group');
  await assert.rejects(dispatch('multi', 'memory'), /was deleted/);
  assert.equal((await dispatch('standalone', 'memory')).entries[0].text, finding.text);
});

test('deterministic generation membership uses ordinary admission and durable special messages', async t => {
  const hub = new Hub({ stateDir: await makeDir('memory-current-evidence-') }); await hub.state.init();
  await settings.update(hub, value => { value.project_leads = 'on'; });
  const started_at = '2026-01-01T00:00:00.000Z';
  const oldGeneration = lead.currentGeneration;
  lead.currentGeneration = async () => ({ started_at, generation: 2 });
  t.after(() => { lead.currentGeneration = oldGeneration; });
  const owner = { ...emptyThread({ project: '/generation' }), project_lead: true };
  owner.sessions = [{ name: 'lead', role: 'lead', live: true, status: 'ready', worktree: `/machine/project-lead-${owner.id}` }];
  owner.sent = [
    { submit_id: 'stale', queue_id: 'stale-q', to: 'lead', source: 'user', text: 'Before reconnect', at: '2025-12-31T23:59:00.000Z' },
    { submit_id: 'current', queue_id: 'current-q', to: 'lead', source: 'user', text: 'Current **visible** message', at: '2026-01-01T00:01:00.000Z' },
    { submit_id: 'private', queue_id: 'private-q', to: 'lead', source: 'consultation', text: 'Private text', at: '2026-01-01T00:02:00.000Z' },
  ];
  const ordinary = { ...emptyThread({ project: owner.project }), sourceGeneration: 2, created_at: started_at };
  const old = { ...emptyThread({ project: owner.project }), sourceGeneration: 1 };
  for (const record of [owner, ordinary, old]) await hub.save(record);
  hub.call = async () => { throw new Error('machine offline'); };
  const save = (request_id, thread_id, message_id) => memory.agent(hub, owner.id, {
    calling_session: 'lead', action: 'memory-save',
    payload: { request_id, category: 'decision', text: request_id, source: { type: 'conversation', thread_id, message_id } },
  }, 'hub');
  const current = await save('scoped', owner.id, 'current-q');
  assert.equal(current.entry.source.excerpt, 'Current visible message');
  await assert.rejects(save('expired', owner.id, 'stale-q'), /unavailable/);
  await assert.rejects(save('private', owner.id, 'private-q'), /unavailable/);
  assert.equal((await save('latest admitted message', owner.id)).entry.source.excerpt, 'Current visible message');
  await assert.rejects(save('wrong-generation', old.id), /predates/);
  assert.ok((await save('admitted', ordinary.id)).entry.source.href);
  const fresh = await hub.state.thread(owner.id);
  fresh.sent = fresh.sent.filter(entry => entry.submit_id !== 'current');
  await hub.save(fresh);
  const lookup = await memory.browser(hub, owner.id, { method: 'GET' });
  assert.equal(lookup.entries[0].source.excerpt, null);
  assert.ok(lookup.entries[0].source.href);
});

test('deterministic authenticated memory routes share revisions and reject foreign machine authority', {
  skip: typeof lead.checkCurrent !== 'function' && 'T1 route integration is absent from this worker base',
}, async t => {
  const { api, close, machinePost, setup } = require('./helpers/app.js');
  const fs = require('node:fs/promises'), path = require('node:path');
  const c = await setup(); t.after(() => close(c));
  await api(c, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
  const owner = { ...emptyThread({ project: '/memory-route' }), project_lead: true };
  const foreign = { ...emptyThread({ project: owner.project, machine: 'other' }), project_lead: true };
  const dir = path.join(c.state, 'threads');
  await fs.mkdir(dir, { recursive: true });
  for (const record of [owner, foreign]) {
    record.sessions = [{ name: `lead-${record.id}`, role: 'lead', live: true, status: 'ready', worktree: `/machine/project-lead-${record.id}` }];
    await fs.writeFile(path.join(dir, record.id + '.json'), JSON.stringify(record));
  }
  const call = (action, extra = {}, record = owner) => machinePost(c, '/machine/project-lead', { calling_session: record.sessions[0].name, action, ...extra });
  const route = `/threads/${owner.id}/memory`;
  assert.equal((await call('memory', {}, foreign)).status, 403);
  assert.equal((await call('board', {}, foreign)).status, 403);
  const payload = { request_id: 'route', category: 'goal', text: 'Private route finding', source: { type: 'repo', path: 'README.md' } };
  const saved = await call('memory-save', { payload });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal((await api(c, route + '?query=route+private')).body.entries[0].text, payload.text);
  const patch = body => api(c, route, { method: 'PATCH', body });
  const { id, revision } = saved.body.entry;
  assert.equal((await patch({ id, revision, text: 'Private corrected finding' })).status, 200);
  assert.equal((await patch({ id, revision, text: 'Stale edit' })).status, 409);
  assert.equal((await api(c, route)).body.entries[0].text, 'Private corrected finding');
  for (const view of ['/threads', '/threads?view=list', '/agents', `/threads/${owner.id}/chat`, '/project-lead']) {
    const response = await api(c, view);
    assert.equal(response.status, 200, view);
    assert.doesNotMatch(JSON.stringify(response.body), /_project_lead_memory|Private corrected finding|Private route finding/, view);
  }
});
