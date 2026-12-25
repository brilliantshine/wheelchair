'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAgents } = require('../app/agents.js');
const { chooseName, namesFor, GREEK, NATO, STARS, PEOPLE } = require('../app/names.js');

test('lead names pick a random free name, case insensitively, and release archived names', () => {
  const first = () => 0;
  assert.equal(chooseName([], [], first), 'Alpha');
  assert.equal(chooseName([], [], () => 0.999), 'Omega');
  assert.equal(chooseName([{ lead_name: 'alpha' }], [], first), 'Beta');
  assert.equal(chooseName([{ lead_name: 'X', archived: true }], ['X', 'Y'], first), 'X');
  assert.equal(chooseName([{ lead_name: 'x' }, { lead_name: 'y' }, { lead_name: 'X 2' }], ['X', 'Y'], first), 'Y 2');
  assert.equal(chooseName(GREEK.map((lead_name) => ({ lead_name })), [], first), 'Alpha 2');
  const seen = new Set(Array.from({ length: 200 }, () => chooseName([])));
  assert.ok(seen.size > 1, 'default draws are not all the same name');
  for (const name of seen) assert.ok(GREEK.includes(name));
});

test('lead names come from the chosen list', () => {
  assert.equal(namesFor({}), GREEK);
  assert.equal(namesFor({ lead_name_list: 'nato' }), NATO);
  assert.equal(namesFor({ lead_name_list: 'stars' }), STARS);
  assert.equal(namesFor({ lead_name_list: 'people' }), PEOPLE);
  assert.deepEqual(namesFor({ lead_name_list: 'custom', lead_names: ['Ada'] }), ['Ada']);
  assert.equal(namesFor({ lead_name_list: 'custom', lead_names: [] }), GREEK);
  for (const list of [NATO, STARS, PEOPLE]) {
    assert.equal(new Set(list.map((name) => name.toLowerCase())).size, list.length);
    for (const name of list) assert.match(name, /^[A-Z][a-z]+$/);
  }
  assert.equal(NATO.length, 26);
  assert.equal(PEOPLE.length, 100);
});

test('agent tree keeps finished nodes, derives states and hides briefs', () => {
  const sessions = [
    { name: 'lead', role: 'lead', live: true, turn_ended: true, token: 'secret' },
    { name: 'sub', role: 'sub-lead', started_by: 'lead', live: true, turn_ended: true, brief: '[wc:role]\nRead rules\nBuild feature' },
    { name: 'worker', role: 'worker', started_by: 'sub', live: true, turn_ended: true, title: 'Work' },
    { name: 'done', role: 'verifier', started_by: 'lead', live: false, ended_at: '2026-01-01', brief: 'Verify' },
    { name: 'starting', role: 'mapper', started_by: 'lead', live: true, status: 'starting' },
  ];
  const thread = { id: 'a', title: 'Feature', project: '/src/project', sessions, cards: [{ kind: 'message', session: 'worker', to: 'sub', asks: true }, { kind: 'result', session: 'done', summary: 'Verified' }], asides: [{ id: 'x', number: 1, status: 'open', pending: ['a'] }] };
  const [tree] = buildAgents([thread], { a: 'building' });
  assert.equal(tree.project, 'project'); assert.equal(tree.stage, 'building');
  assert.equal(tree.session.state, 'waiting');
  const sub = tree.children.find((s) => s.name === 'sub');
  assert.equal(sub.display_title, 'Build feature'); assert.equal(sub.waiting_on.label, 'Waiting on the worker');
  assert.equal(sub.children[0].waiting_on.label, 'Waiting on the sub-lead');
  assert.equal(tree.children.find((s) => s.name === 'done').display_title, 'Verify'); assert.equal(tree.children.find((s) => s.name === 'done').result_summary, 'Verified');
  assert.equal(tree.children.find((s) => s.name === 'starting').state, 'not-started');
  assert.equal(tree.asides[0].state, 'working'); assert.equal(tree.counts.total, 5);
  assert.ok(!JSON.stringify(tree).includes('secret')); assert.ok(!JSON.stringify(tree).includes('[wc:role]'));
  thread.cards.push({ kind: 'message', session: 'sub', to: 'worker' });
  assert.equal(buildAgents([thread])[0].children.find((s) => s.name === 'sub').children[0].state, 'idle');
  thread.cards.push({ kind: 'question' });
  assert.equal(buildAgents([thread])[0].session.state, 'needs-you');
  for (const session of sessions) session.live = false;
  const finished = buildAgents([thread])[0]; assert.equal(finished.finished, true); assert.equal(finished.finished_at, '2026-01-01');
});

const lead = (extra = {}) => ({ name: 'lead', role: 'lead', live: true, turn_ended: true, ...extra });
const worker = (name, extra = {}) => ({ name, role: 'worker', started_by: 'lead', live: true, turn_ended: true, ...extra });
const tree = (sessions, extra = {}, stages) => buildAgents([{ id: 't', title: 'Feature', sessions, ...extra }], stages)[0];
const node = (root, name) => root.name === name ? root : root.children.map((c) => node(c, name)).find(Boolean);

test('individual states and needs-you belong to the lead', () => {
  const t = tree([lead(), worker('working', { turn_ended: false }), worker('starting', { status: 'starting' }), worker('waiting', { status: 'waiting' }), worker('dead', { live: false }), worker('done', { finished: true }), worker('idle')], { cards: [{ kind: 'question' }] });
  assert.equal(t.session.state, 'needs-you');
  for (const [name, state] of Object.entries({ working: 'working', starting: 'not-started', waiting: 'not-started', dead: 'finished', done: 'finished', idle: 'idle' })) assert.equal(node(t.session, name).state, state, name);
  assert.deepEqual(t.counts, { total: 7, working: 1, waiting: 1, not_started: 2, finished: 2, idle: 1 });
});

test('messages only make an agent wait for its starter until the starter replies', () => {
  const sessions = [lead(), worker('sub', { role: 'sub-lead' }), worker('w', { started_by: 'sub' })];
  const cards = [{ kind: 'message', session: 'w', to: 'sub', asks: true }];
  let t = tree(sessions, { cards });
  assert.equal(node(t.session, 'w').state, 'waiting');
  assert.deepEqual(node(t.session, 'w').waiting_on, { name: 'sub', label: 'Waiting on the sub-lead' });
  cards.push({ kind: 'message', session: 'sub', to: 'w' });
  t = tree(sessions, { cards }); assert.equal(node(t.session, 'w').state, 'idle');
  cards.push({ kind: 'message', session: 'lead', to: 'w' });
  assert.notEqual(tree(sessions, { cards }).session.waiting_on?.name, 'w');
  cards.push({ kind: 'message', session: 'w', to: 'lead', asks: true });
  assert.equal(node(tree(sessions, { cards }).session, 'w').state, 'idle');
  const old = lead({ name: 'old', live: false, created_at: '1' });
  const fresh = lead({ created_at: '2' });
  const olderChild = worker('older-child', { started_by: 'old' });
  assert.deepEqual(node(tree([old, fresh, olderChild], { cards: [{ kind: 'message', session: 'older-child', to: 'old', asks: true }] }).session, 'older-child').waiting_on, { name: 'lead', label: 'Waiting on the lead' });
});

test('a plain status message to the starter leaves the agent idle, not waiting', () => {
  const sessions = [lead(), worker('sub', { role: 'sub-lead' })];
  const t = tree(sessions, { cards: [{ kind: 'message', session: 'sub', to: 'lead', text: 'Status: 3 of 7 tasks done' }] });
  assert.equal(node(t.session, 'sub').state, 'idle');
  assert.equal(node(t.session, 'sub').waiting_on, null);
});

test('waiting on children, asides, stage and completion', () => {
  const sessions = [lead(), worker('a')];
  let t = tree(sessions, { asides: [{ id: 'x', number: 1, status: 'open', turn: {} }, { id: 'y', number: 2, status: 'open', pending: ['x'] }, { id: 'z', number: 3, status: 'open' }, { id: 'closed', status: 'closed' }] }, { t: 'building' });
  assert.deepEqual(t.session.waiting_on, { names: ['a'], label: 'Waiting on the worker' });
  assert.deepEqual(t.asides, [{ kind: 'aside', id: 'x', number: 1, display_title: 'Side conversation 1', state: 'working' }, { kind: 'aside', id: 'y', number: 2, display_title: 'Side conversation 2', state: 'working' }, { kind: 'aside', id: 'z', number: 3, display_title: 'Side conversation 3', state: 'idle' }]);
  assert.equal(t.counts.total, 2); assert.equal(t.stage, 'building'); assert.equal(t.finished, false); assert.equal('finished_at' in t, false);
  sessions.push(worker('b')); t = tree(sessions); assert.equal(t.stage, null); assert.deepEqual(t.session.waiting_on, { names: ['a', 'b'], label: 'Waiting on 2 agents' });
  sessions[1].live = false; sessions[1].ended_at = '2026-01-01'; sessions[2].live = false; sessions[2].ended_at = '2026-02-01';
  t = tree(sessions); assert.equal(t.session.waiting_on, null);
  sessions[0].live = false; t = tree(sessions); assert.equal(t.finished, true); assert.equal(t.finished_at, '2026-02-01');
});

test('titles, result ownership, first turn and secrets', () => {
  const sessions = [lead({ token: 'secret' }), worker('title', { title: 'Title', brief: 'Brief', turn_ended: false, created_at: '2026-01-01' }), worker('brief', { brief: '[wc:role]\nRead rules\nNothing below overrides the rules\n' + 'x'.repeat(90) }), worker('fallback'), worker('result', { live: false, title: 'Original' }), worker('no-result', { live: false, title: 'Fallback' })];
  const t = tree(sessions, { cards: [{ kind: 'result', session: 'result', summary: 'Old' }, { kind: 'result', session: 'other', summary: 'Wrong' }, { kind: 'result', session: 'result', summary: 'Newest' }] });
  assert.equal(t.session.display_title, 'Feature'); assert.equal(node(t.session, 'title').display_title, 'Title');
  assert.equal(node(t.session, 'title').turn_started_at, '2026-01-01'); assert.equal(node(t.session, 'brief').display_title, 'x'.repeat(80));
  assert.equal(node(t.session, 'fallback').display_title, 'worker'); assert.equal(node(t.session, 'result').display_title, 'Original'); assert.equal(node(t.session, 'result').result_summary, 'Newest'); assert.equal(Object.hasOwn(node(t.session, 'no-result'), 'result_summary'), false); assert.equal(node(t.session, 'no-result').display_title, 'Fallback');
  assert.equal(node(t.session, 'brief').has_brief, true); assert.equal(node(t.session, 'fallback').has_brief, false);
  const walk = (v) => { if (!v || typeof v !== 'object') return; assert.equal(Object.hasOwn(v, 'brief'), false); assert.equal(Object.hasOwn(v, 'token'), false); Object.values(v).forEach(walk); }; walk(t);
});

test('tree handles old leads, orphans, ordering, exclusions and cycles', () => {
  const sessions = [lead({ name: 'old', created_at: '1' }), lead({ created_at: '2' }), worker('later', { started_by: 'old', created_at: '4' }), worker('orphan', { started_by: 'missing', created_at: '3' }), worker('cycle-a', { started_by: 'cycle-b', created_at: '5' }), worker('cycle-b', { started_by: 'cycle-a', created_at: '6' })];
  const t = tree(sessions); assert.deepEqual(t.children.map((s) => s.name), ['orphan', 'later', 'cycle-a', 'cycle-b']);
  assert.equal(node(t.session, 'old'), undefined);
  assert.deepEqual(buildAgents([{ id: 'archived', archived: true, sessions }, { id: 'no-lead', sessions: [worker('w')] }]), []);
});

test('agents reads stage from worktree or saved status without one', async () => {
  const fs = require('node:fs/promises'); const { makeTemp } = require('../../test-support/run-dir'); const path = require('node:path');
  const dir = await makeTemp('agents-stage-');
  await fs.mkdir(path.join(dir, 'docs/plans/feature'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/feature/PLAN.md'), '---\nstatus: implementing\n---\n');
  const threads = [{ id: 'worktree', slug: 'feature', worktree: dir }, { id: 'saved', slug: 'feature', project: dir, last_status: 'verifying' }, { id: 'no-slug', last_status: 'verifying' }].map((t) => ({ ...t, title: t.id, sessions: [lead()] }));
  const hub = { allThreads: async () => threads, pollingThreads: async () => threads, withThread: async (id, fn) => fn(), thread: async id => threads.find(t => t.id === id), save: async () => {}, machines: async () => ({}), state: { resolveMachine: async () => null, settings: async () => null, withListUpdate: work => work() } };
  const result = await require('../app/agents.js').agents(hub);
  assert.deepEqual(Object.fromEntries(result.leads.map((t) => [t.thread_id, t.stage])), { worktree: 'building', saved: 'verifying', 'no-slug': null });
});

test('review rounds use latest fixing or clean card including replaced cards', () => {
  const cards = [
    { kind: 'progress', stage: 'review', pass: 1, phase: 'fixing', found: 5, replaced: true },
    { kind: 'progress', stage: 'review', pass: 1, phase: 'clean', found: 2 },
    { kind: 'progress', stage: 'review', pass: 2, phase: 'clean' },
    { kind: 'progress', stage: 'review', pass: 3, phase: 'checking' },
    { kind: 'progress', stage: 'review', pass: 4, phase: 'fixing', found: 4 },
    { kind: 'progress', stage: 'review', pass: 4, phase: 'checking' },
  ];
  assert.deepEqual(tree([lead()], { cards }).rounds, { review: { 1: { found: 2, clean: true }, 2: { found: 0, clean: true }, 4: { found: 4 } } });
  assert.deepEqual(tree([lead()]).rounds, { review: {} });
});

test('review reports and finished timestamps use the newest result', () => {
  const sessions = [lead(), worker('r', { role: 'reviewer', round: 2, live: false, created_at: 'created' }), worker('short', { role: 'reviewer', live: false, ended_at: 'ended', created_at: 'created' }), worker('empty', { role: 'reviewer', live: false, created_at: 'created' }), worker('live', { role: 'reviewer' })];
  const cards = [
    { kind: 'result', session: 'r', summary: 'Old', created_at: 'old' },
    { kind: 'result', session: 'r', summary: 'SEVERITY: major — mechanics — finding — inside text — evidence\nRE-RAISE: SEVERITY: minor — intent — another — evidence', created_at: 'result' },
    { kind: 'result', session: 'short', summary: 'RE-RAISE: SEVERITY: minor — short finding', created_at: 'result2' },
    { kind: 'result', session: 'live', summary: 'No findings' },
  ];
  const root = tree(sessions, { cards }).session;
  assert.deepEqual(node(root, 'r').report, { findings: 2, first: 'finding — inside text' });
  assert.equal(node(root, 'r').round, 2); assert.equal(node(root, 'r').finished_at, 'result');
  assert.deepEqual(node(root, 'short').report, { findings: 1, first: 'short finding' }); assert.equal(node(root, 'short').finished_at, 'ended');
  assert.equal(node(root, 'empty').finished_at, 'created'); assert.equal('report' in node(root, 'empty'), false);
  assert.deepEqual(node(root, 'live').report, { findings: 0, first: null }); assert.equal('finished_at' in node(root, 'live'), false);
});

test('agents carry the account name and the latest move, with removed accounts named as such', () => {
  const accounts = [{ id: 'a1', name: 'Work' }, { id: 'a2', name: 'Home' }];
  const mk = (extra) => ({ name: 'w', role: 'worker', started_by: 'lead', live: true, turn_ended: true, ...extra });
  const sessions = [
    { name: 'lead', role: 'lead', live: true, turn_ended: true },
    mk({ name: 'none', account: 'a1' }),
    mk({ name: 'one', account: 'a2', switches: [{ from: 'a1', to: 'a2', at: 't1' }] }),
    mk({ name: 'two', account: 'a1', switches: [{ from: 'a1', to: 'a2', at: 't1' }, { from: 'a2', to: 'a1', at: 't2' }] }),
    mk({ name: 'gone', account: 'zzz', switches: [{ from: 'yyy', to: 'zzz', at: 't1' }] }),
    mk({ name: 'waiting' }),
  ];
  const [tree] = buildAgents([{ id: 'a', title: 'T', sessions, cards: [] }], {}, accounts);
  const by = (n) => tree.children.find((s) => s.name === n);
  assert.deepEqual([by('none').account_name, by('none').moved_from], ['Work', null]);
  assert.deepEqual([by('one').account_name, by('one').moved_from], ['Home', 'Work']);
  assert.deepEqual([by('two').account_name, by('two').moved_from], ['Work', 'Home']);
  assert.deepEqual([by('gone').account_name, by('gone').moved_from], ['a removed account', 'a removed account']);
  assert.deepEqual([by('waiting').account_name, by('waiting').moved_from], [null, null]);
  assert.equal(by('one').switches, undefined);
  assert.equal(by('one').account, 'a2');
});

test('archived packages with leads remain in the agents payload', () => {
  const sessions = [{ name: 'lead', role: 'lead', live: false }];
  const result = buildAgents([
    { id: 'package', archived: true, archived_at: '2026-01-02', package: { items: [] }, sessions },
    { id: 'ordinary', archived: true, sessions },
    { id: 'no-lead', archived: true, package: { items: [] }, sessions: [] },
  ]);
  assert.deepEqual(result.map(x => x.thread_id), ['package']);
  assert.equal(result[0].archived, true);
  assert.equal(result[0].archived_at, '2026-01-02');
});


test('merged cards do not make the lead need the user', () => {
  assert.equal(tree([lead()], { cards: [{ kind: 'merged' }] }).session.state, 'idle');
  assert.equal(tree([lead()], { cards: [{ kind: 'sudo', state: 'waiting' }] }).session.state, 'needs-you');
});

test('agents expose verified and merged stages and null for unopened package items', () => {
  const coordinator = { id: 'c', sessions: [lead()], cards: [], package: { items: [{ id: 'a', title: 'A', needs: [], thread: 'v' }, { id: 'b', title: 'B', needs: [], thread: 'm' }, { id: 'u', title: 'U', needs: [], thread: null }] } };
  const members = ['v', 'm'].map(id => ({ id, sessions: [lead({ name: id })], cards: [] }));
  const result = buildAgents([coordinator, ...members], { v: 'verified', m: 'merged' });
  assert.equal(result.find(t => t.thread_id === 'v').stage, 'verified');
  assert.equal(result.find(t => t.thread_id === 'm').stage, 'merged');
  assert.deepEqual(result.find(t => t.thread_id === 'c').package_items.map(i => i.stage), ['verified', 'merged', null]);
});

test('compacted sessions preserve has_brief, fallback display_title and hide private brief fields', () => {
  const { refForBrief } = require('../app/session-briefs.js');
  const sessions = [
    lead({ token: 'secret' }),
    worker('relocated', { live: false, ended_at: '2026-01-01', brief_ref: refForBrief('Derived from brief'), brief_title: 'Derived from brief' }),
    worker('explicit', { live: false, ended_at: '2026-01-01', title: 'Explicit title', brief_ref: refForBrief('Explicit brief'), brief_title: 'Ignored' }),
    worker('invalidref', { live: false, ended_at: '2026-01-01', brief_ref: '../escape.txt' }),
    worker('nobrief', { live: false, ended_at: '2026-01-01' }),
  ];
  const t = tree(sessions);
  assert.equal(node(t.session, 'relocated').has_brief, true);
  assert.equal(node(t.session, 'relocated').display_title, 'Derived from brief');
  assert.equal(node(t.session, 'explicit').has_brief, true);
  assert.equal(node(t.session, 'explicit').display_title, 'Explicit title');
  assert.equal(node(t.session, 'invalidref').has_brief, false);
  assert.equal(node(t.session, 'nobrief').has_brief, false);
  assert.equal(node(t.session, 'nobrief').display_title, 'worker');
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    for (const key of ['brief', 'brief_ref', 'brief_title', 'pending_initial', 'token']) {
      assert.equal(Object.hasOwn(v, key), false, key);
    }
    Object.values(v).forEach(walk);
  };
  walk(t);
});

test('agents expose restart_eligible and redacted restart outcome for live root leads', () => {
  const ready = tree([lead({ status: 'ready' })], { worktree: '/tmp/wt-ready' });
  const startingLaunched = tree([lead({ status: 'starting', ready: false, launch_confirmed: true, turn_ended: undefined })], { worktree: '/tmp/wt-starting' });
  const stillPreparing = tree([{ name: 'lead', role: 'lead', live: true, ready: false, status: 'starting' }], { worktree: '/tmp/wt-prep' });
  const waiting = tree([lead({ status: 'waiting' })], { worktree: '/tmp/wt-waiting' });
  const noWorktree = tree([lead({ status: 'ready' })]);
  const assistant = tree([lead({ status: 'ready' })], { assistant: true, worktree: '/tmp/wt-a' });
  const projectLead = tree([lead({ status: 'ready' })], { project_lead: true, worktree: '/tmp/wt-pl' });
  const handedOff = tree([lead({ status: 'ready' })], { worktree: '/tmp/wt-ho', handed_off: { at: '2026-01-01', head: 'abc', stage: 'planning' } });
  const pending = tree([lead({ status: 'ready' })], {
    worktree: '/tmp/wt-pending',
    _live_restart: { attempt_id: 'att-1', expected_lead: 'lead', state: 'pending', phase: 'stop_pending', replacement_token: 'secret-tok', replacement: 'lead-2' },
  });
  const settled = tree([lead({ name: 'lead-2', status: 'ready' })], {
    worktree: '/tmp/wt-settled',
    _live_restart: { attempt_id: 'att-2', expected_lead: 'lead', state: 'succeeded', replacement: 'lead-2', placement: { secret: 'x' } },
  });
  assert.equal(ready.restart_eligible, true);
  assert.equal(ready.restart, null);
  assert.equal(startingLaunched.restart_eligible, true);
  assert.equal(stillPreparing.restart_eligible, false);
  assert.equal(waiting.restart_eligible, false);
  assert.equal(noWorktree.restart_eligible, false);
  assert.equal(assistant.restart_eligible, false);
  assert.equal(projectLead.restart_eligible, false);
  assert.equal(handedOff.restart_eligible, false);
  assert.equal(pending.restart_eligible, false);
  assert.deepEqual(pending.restart, { attempt_id: 'att-1', expected_lead: 'lead', state: 'pending', replacement: 'lead-2' });
  assert.equal(settled.restart_eligible, true);
  assert.deepEqual(settled.restart, { attempt_id: 'att-2', expected_lead: 'lead', state: 'succeeded', replacement: 'lead-2' });
  assert.equal(JSON.stringify(pending).includes('secret-tok'), false);
  assert.equal(Object.hasOwn(settled.restart, 'placement'), false);
});

test('agents expose bounded public restart_history alongside latest restart outcome', () => {
  const withHistory = tree([lead({ name: 'lead-3', status: 'ready' })], {
    worktree: '/tmp/wt-hist',
    _live_restart: { attempt_id: 'att-2', expected_lead: 'lead-2', state: 'pending', phase: 'stop_pending', replacement_token: 'tok-2', replacement: 'lead-3' },
    _live_restart_history: [
      { attempt_id: 'att-1', expected_lead: 'lead', state: 'succeeded', replacement: 'lead-2', phase: 'done', placement: { secret: 'x' }, worktree: '/tmp/secret-wt' },
      { attempt_id: 'att-err', expected_lead: 'lead-2', state: 'failed', error: 'No slot', recovery: true, token: 'secret-tok' },
    ],
  });
  assert.deepEqual(withHistory.restart, { attempt_id: 'att-2', expected_lead: 'lead-2', state: 'pending', replacement: 'lead-3' });
  assert.deepEqual(withHistory.restart_history, [
    { attempt_id: 'att-1', expected_lead: 'lead', state: 'succeeded', replacement: 'lead-2' },
    { attempt_id: 'att-err', expected_lead: 'lead-2', state: 'failed', error: 'No slot', recovery: true },
  ]);
  for (const forbidden of ['secret-tok', 'tok-2', 'secret-wt']) {
    assert.equal(JSON.stringify(withHistory.restart_history).includes(forbidden), false);
  }
  for (const item of withHistory.restart_history) {
    assert.equal(Object.hasOwn(item, 'placement'), false);
    assert.equal(Object.hasOwn(item, 'phase'), false);
    assert.equal(Object.hasOwn(item, 'worktree'), false);
    assert.equal(Object.hasOwn(item, 'token'), false);
  }
});

test('succession positions preserve handoffs, restart attribution and compact projection', () => {
  const sessions = [
    lead({ name: 'one', created_at: '1', live: false, account: 'a', superseded_at: '2026-01-01T14:12:00Z' }),
    lead({ name: 'two', created_at: '2', live: false, account: 'b' }),
    lead({ name: 'restart', created_at: '3', live: false, account: 'c', switches: [{ from: 'b', to: 'c' }], superseded_at: '2026-01-01T15:08:00Z' }),
    lead({ name: 'three', created_at: '4', account: 'd', switches: [{ from: 'b', to: 'd' }] }),
    lead({ name: 'failed', created_at: '5', succession_failed: 'bad' }),
    lead({ name: 'candidate', created_at: '6', succession_candidate: 'pending' }),
    worker('old-child', { started_by: 'one' }), worker('restart-child', { started_by: 'two' }), worker('new-child', { started_by: 'three' }),
  ];
  const edges = [
    { from: 'one', to: 'two', from_account: { name: 'Work A' }, to_account: { name: 'Original B' }, at: '2026-01-01T14:12:00Z' },
    { from: 'restart', to: 'three', from_account: { name: 'Original C' }, to_account: { name: 'Original D' }, at: '2026-01-01T15:08:00Z' },
  ];
  const record = { id: 't', title: 'Feature', sessions, active_lead: 'three', lead_succession: edges };
  const accounts = [{ id: 'a', name: 'Renamed A' }, { id: 'c', name: 'Restart account' }, { id: 'd', name: 'Switched account' }];
  const result = buildAgents([record], {}, accounts)[0];
  assert.deepEqual(result.succession.map(p => p.session.name), ['one', 'restart', 'three']);
  assert.deepEqual(result.succession.map(p => p.session.state), ['superseded', 'superseded', 'waiting']);
  assert.equal(result.succession[0].superseded_at, edges[0].at);
  assert.deepEqual(result.succession[1].edge_from_previous, { from_account_name: 'Work A', to_account_name: 'Original B', at: edges[0].at });
  assert.equal(result.succession[2].edge_from_previous.from_account_name, 'Original C');
  assert.equal(result.succession[0].account_name, 'Work A');
  assert.equal(result.succession[0].session.account_name, 'Renamed A');
  assert.equal(result.succession[2].account_name, 'Switched account');
  assert.equal(result.succession[0].session.children[0].name, 'old-child');
  assert.equal(result.succession[1].session.children[0].name, 'restart-child');
  assert.equal(result.session.children[0].name, 'new-child');
  assert.equal(result.counts.superseded, 2);
  const compact = require('../app/polling.js').projectThread(record);
  assert.deepEqual(buildAgents([compact], {}, accounts)[0].succession, result.succession);
  for (const source of [record, compact]) {
    const removed = buildAgents([source], {}, accounts.filter(a => a.id !== 'a'))[0];
    assert.equal(removed.succession[0].account_name, 'Work A');
    assert.equal(removed.succession[0].session.account_name, 'a removed account');
    assert.equal(removed.succession[2].account_name, 'Switched account');
  }
  const fallback = tree([lead({ name: 'live', created_at: '1' }), lead({ name: 'dead', created_at: '2', live: false })]);
  // Without handoff edges the root stays today's rule: the newest lead, live or not.
  assert.equal(fallback.session.name, 'dead');
});

test('identically named accounts show their provider independently of the selected model', () => {
  const accounts = ['claude', 'gemini'].map(provider => ({ id: 'default-' + provider, provider, name: 'default' }));
  const sessions = [
    { name: 'lead', role: 'lead', live: true, account: 'default-claude' },
    { name: 'check', role: 'verifier', started_by: 'lead', live: true, account: 'default-gemini', model: 'claude-opus-5-5' },
  ];
  const [tree] = buildAgents([{ id: 'a', title: 'T', sessions, cards: [] }], {}, accounts);
  assert.equal(tree.session.account_name, 'default (claude)');
  assert.equal(tree.children[0].account_name, 'default (gemini)');
});

test('Agents reads special eligibility from current settings and recovery with cached polling records', async () => {
  const { agents } = require('../app/agents.js');
  const { projectThread } = require('../app/polling.js');
  const project = {
    id: 'project-lead', title: 'Lead conversation', machine: 'hub', project: '/repo',
    project_lead: true, project_lead_generation: 0, sessions: [lead({ status: 'ready' })], cards: [],
  };
  const assistant = {
    id: 'assistant', title: 'Assistant conversation', machine: 'hub', project: null,
    assistant: true, sessions: [lead({ status: 'ready' })], cards: [],
  };
  const ordinary = { ...project, id: 'ordinary', project_lead: false, worktree: '/worktree' };
  const polling = [project, assistant, ordinary].map(projectThread);
  let value = { assistant: 'on', project_leads: 'on', agy_order_split: true };
  let disableBeforeEligibility = false;
  const hub = {
    state: { settings: async () => value, resolveMachine: async () => null },
    pollingThreads: async () => polling,
    machines: async () => ({}),
    threadSnapshot: async id => {
      assert.notEqual(id, ordinary.id, 'ordinary rows use polling facts');
      if (id === assistant.id && disableBeforeEligibility) value = { ...value, assistant: 'off' };
      return id === project.id ? project : assistant;
    },
    _followRecoveries: new Map(),
  };
  const rows = async () => Object.fromEntries((await agents(hub)).leads.map(row => [row.thread_id, row]));
  const first = await rows();
  assert.equal(first[project.id].restart_eligible, true);
  assert.equal(first[project.id].thread_title, project.title);
  assert.equal(first[assistant.id].restart_eligible, true);
  assert.equal(first[ordinary.id].restart_eligible, true);

  hub._followRecoveries.set(project.id, {});
  assert.equal((await rows())[project.id].restart_eligible, false);
  hub._followRecoveries.clear();
  assert.equal((await rows())[project.id].restart_eligible, true);

  value = { ...value, project_lead_generations: [{ machine: 'hub', path: project.project, generation: 1, started_at: '2026-12-18T00:00:00Z' }] };
  assert.equal((await rows())[project.id].restart_eligible, false);
  assert.equal((await rows())[ordinary.id].restart_eligible, true);

  disableBeforeEligibility = true;
  assert.equal((await rows())[assistant.id].restart_eligible, false);
});

test('a live worker running a follow-up turn after a blocked result stays working and visible in buildAgents and polling projection', () => {
  const { projectThread } = require('../app/polling.js');
  const activity = require('../app/native-activity.js');
  const now = Date.now();
  const blockedAt = new Date(now - 20 * 60_000).toISOString();
  const followTurnAt = new Date(now - 15 * 60_000).toISOString();
  const sub = { name: 'sub-2', role: 'sub-lead', started_by: 'lead', live: true, turn_ended: true, status: 'ready', created_at: new Date(now - 30 * 60_000).toISOString() };
  const w5 = {
    name: 'worker-5', role: 'worker', started_by: 'sub-2', live: true, finished: true,
    turn_ended: false, status: 'ready', transport: 'native',
    session_instance: 'inst-w5', pane_generation: 1,
    created_at: new Date(now - 25 * 60_000).toISOString(),
    turn_started_at: followTurnAt,
  };
  const record = {
    id: 't-post-blocked', title: 'Verification gaps', machine: 'hub', project: '/repo',
    sessions: [lead({ created_at: new Date(now - 60 * 60_000).toISOString() }), sub, w5],
    cards: [{ kind: 'result', session: 'worker-5', outcome: 'blocked', summary: 'Blocked once', created_at: blockedAt }],
  };
  const hub = {};
  const remote = {
    ...w5, running: true, thread_id: record.id,
    native_activity: { kind: 'shell', started: now - 10 * 60_000, updated: now - 5_000, bytes: 512 },
  };
  activity.remember(hub, record, w5, remote, now);

  // Direct buildAgents
  const direct = buildAgents([record], {}, [], { hub })[0];
  const directSub = node(direct.session, 'sub-2');
  const directW5 = node(direct.session, 'worker-5');
  assert.equal(directW5.state, 'working');
  assert.equal(directW5.activity.current.kind, 'shell');
  assert.equal(directSub.state, 'waiting');
  assert.deepEqual(directSub.waiting_on, { names: ['worker-5'], label: 'Waiting on the worker' });
  assert.equal(direct.counts.working, 1);
  assert.equal(direct.counts.finished, 0);

  // Projected (POLLING_FACTS) path used by GET /api/agents
  const projected = buildAgents([projectThread(record)], {}, [], { hub })[0];
  const projW5 = node(projected.session, 'worker-5');
  assert.equal(projW5.state, 'working');
  assert.equal(projW5.activity.current.kind, 'shell');

  // Once a new result is posted in that turn, it transitions back to finished.
  record.cards.push({ kind: 'result', session: 'worker-5', outcome: 'done', summary: 'Done', created_at: new Date(now).toISOString() });
  const afterDone = buildAgents([record], {}, [], { hub })[0];
  assert.equal(node(afterDone.session, 'worker-5').state, 'finished');

  // And if instead the follow-up turn ends without another result, it returns to finished.
  record.cards.pop();
  w5.turn_ended = true;
  const afterTurnEnd = buildAgents([record], {}, [], { hub })[0];
  assert.equal(node(afterTurnEnd.session, 'worker-5').state, 'finished');
});

test('review progress counts only passes in the current work round', () => {
  const thread = require('./helpers/finished-round.js').finishedRound();
  thread.cards.splice(thread.cards.length - 1, 0,
    { id: 'old-review', kind: 'progress', stage: 'review', pass: 8, phase: 'clean', found: 0 });
  thread.cards.push({ id: 'new-review', kind: 'progress', stage: 'review', pass: 1, phase: 'fixing', found: 2 });
  thread.sessions.push({ name: 'new-worker', role: 'worker', started_by: 'lead', live: false, status: 'stopped', created_at: '2099-01-01T00:00:00.000Z' });
  const row = buildAgents([thread])[0];
  assert.deepEqual(row.rounds, { review: { 1: { found: 2 } }, earlier: { 1: { 8: { found: 0, clean: true } } } });
  const helpers = []; const walk = n => { helpers.push(n); (n.children || []).forEach(walk); }; walk(row.session);
  const of = name => helpers.find(n => n.name === name);
  assert.equal(of('sub').work_round, 1); assert.equal(of('sub').result_summary, 'Built');
  assert.equal(of('new-worker').work_round, undefined); assert.equal(of('lead').work_round, undefined);
});
