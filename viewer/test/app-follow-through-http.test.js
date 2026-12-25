'use strict';

// Consolidated HTTP follow-through tests (missed-merge stubs, build handoffs, Check authority,
// review-stub approvals, and typed review-box approvals). Shares one hub server via sharedSetup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTemp, makeTempSync } = require('../../test-support/run-dir.js');
const { Hub } = require('../app/hub.js');
const follow = require('../app/follow-through.js');
const { api, card: postCard, event, machinePost, sharedSetup, thread: makeThread } = require('./helpers/app.js');
const { REPO_HEAD } = require('./helpers/app-machine.js');

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const OTHER = 'c'.repeat(40);
const PR = 'https://github.com/o/r/pull/1';
const PR7 = 'https://github.com/o/r/pull/7';
const PR8 = 'https://github.com/o/s/pull/8';
const OPTIONS = [{ id: 'fix', label: 'Fix it', consequence: 'Changes the code' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
const question = (record, extra = {}, actions = { fix: 'fix', leave: 'none' }, options = OPTIONS) => ({
  kind: 'question', fits: 'The report', question: 'Fix it?', options, leaning: options[0].id, why: 'Small',
  consent: { record, actions, ...extra },
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, timeout = 12000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await delay(20);
  }
  assert.fail('timed out waiting for condition');
}

// One shared fake `gh` binary on the server's PATH, configured per-test via gh-config.json.
const ghDir = makeTempSync('follow-http-gh-');
const ghConfigPath = path.join(ghDir, 'gh-config.json');
require('node:fs').writeFileSync(path.join(ghDir, 'gh'), `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const cfg = JSON.parse(fs.readFileSync(${JSON.stringify(ghConfigPath)}, 'utf8'));
if (cfg.mode === 'file') {
  console.log(fs.readFileSync(cfg.file, 'utf8'));
} else if (cfg.mode === 'two') {
  const file = String(args[2] || '').endsWith('/8') ? cfg.two : cfg.one;
  console.log(fs.readFileSync(file, 'utf8'));
} else if (cfg.mode === 'ancestry') {
  const data = JSON.parse(fs.readFileSync(cfg.prs, 'utf8'));
  if (args[0] === 'pr' && args[1] === 'list') console.log(JSON.stringify((data[args[args.indexOf('--repo') + 1]] || {}).list || []));
  else if (args[0] === 'api') console.log(JSON.stringify((data[args[1].split('/').slice(1, 3).join('/')] || {}).pr || {}));
  else process.exit(1);
} else {
  process.exit(1);
}
`, { mode: 0o755 });
require('node:fs').writeFileSync(ghConfigPath, JSON.stringify({ mode: 'none' }));

const shared = sharedSetup({
  env: {
    PATH: `${ghDir}:${process.env.PATH}`,
    WHEELCHAIR_QUIET_GRACE_MS: '1500',
    WHEELCHAIR_QUEUE_RETRY_MS: '25',
  },
});

async function setGhConfig(cfg) {
  await fs.writeFile(ghConfigPath, JSON.stringify(cfg));
}

function checked(result, want, label) {
  assert.equal(result.status, want, label + ': ' + JSON.stringify(result.body));
  return result.body;
}

const ok = (r, status) => assert.equal(r.status, status, JSON.stringify(r.body));

async function live(body) {
  await setGhConfig({ mode: 'none' });
  const context = await shared.setup();
  const hub = new Hub({ stateDir: context.state, codeVersion: REPO_HEAD });
  const f = { context, hub };
  f.submits = (name) => context.machine.sessions.get(name)?.raw_submits || context.machine.sessions.get(name)?.submits || [];
  f.end = (name) => event(context, f.id, name, 'turn-ended');
  f.read = () => hub.thread(f.id);
  f.post = (name, value) => postCard(context, f.id, name, value);
  f.say = (text) => api(context, `/threads/${f.id}/messages`, { method: 'POST', body: { text } });
  f.receipt = async (name, marker) => {
    const text = await until(() => f.submits(name).find((item) => item.includes(marker)));
    return { id: /\nid: (\S+)/.exec(text)[1], proof: /\nproof: (\S+)/.exec(text)[1] };
  };
  f.deliver = async (name, marker) => {
    for (let i = 0; i < 4 && !f.submits(name).some((item) => item.includes(marker)); i++) {
      await f.end(name);
      await delay(30);
    }
    return f.receipt(name, marker);
  };
  await body(f);
}

const count = async f => (await f.hub.state.allThreads()).filter(t => t.parent === f.id).length;

async function mergedFixture(body) {
  const dir = await makeTemp('merged-http-');
  const prFile = path.join(dir, 'pr.json');
  await live(async f => {
    const made = await makeThread(f.context);
    f.id = made.id;
    await fs.writeFile(prFile, JSON.stringify({
      state: 'MERGED', headRefOid: OLD, headRefName: made.branch || 'wc/' + f.id, baseRefName: made.default_branch || 'main',
    }));
    await setGhConfig({ mode: 'file', file: prFile });
    await body(f, made.sessions[0].name, dir);
  });
}

async function ancestryFixture(body) {
  const dir = await makeTemp('handoff-ancestry-');
  const prsFile = path.join(dir, 'prs.json');
  await fs.writeFile(prsFile, '{}');
  await live(async f => {
    await setGhConfig({ mode: 'ancestry', prs: prsFile });
    const made = await makeThread(f.context); f.id = made.id;
    const branch = `wc/${f.id}`, data = {};
    f.repo = async (alias) => {
      const folder = path.join(dir, alias); await fs.mkdir(folder);
      const git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim();
      git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.test');
      git('remote', 'add', 'origin', `https://github.com/o/${alias}.git`);
      const commit = label => { git('commit', '--allow-empty', '-qm', label); return git('rev-parse', 'HEAD'); };
      const base = commit('base'); git('checkout', '-qb', branch);
      const merged = commit('merged'); const first = commit('first fix'); const head = commit('second fix');
      data[`o/${alias}`] = { list: [{ url: `https://github.com/o/${alias}/pull/1` }], pr: {
        state: 'closed', merged: true, head: { sha: merged, ref: branch, repo: { full_name: `o/${alias}` } },
        base: { sha: base, ref: 'main', repo: { full_name: `o/${alias}` } },
      } };
      await fs.writeFile(prsFile, JSON.stringify(data));
      return { folder, base, merged, first, head, alias };
    };
    f.prs = data;
    f.savePrs = () => fs.writeFile(prsFile, JSON.stringify(data));
    await body(f, made.sessions[0].name);
  });
}

// --- Missed-merge stub after approved in-place fix ---

test('missed-merge stub after an approved in-place fix', () => mergedFixture(async (f, lead, dir) => {
  const view = path.join(dir, 'pr.json');
  await fs.writeFile(view, JSON.stringify({ state: 'OPEN', headRefOid: OLD }));
  const P = v => f.post(lead, v);
  let st = structuredClone(await f.read());
  st.cards.push({ id: 'prior-done', kind: 'done', title: 'Done', pr_url: PR7, head: OLD, created_at: '2026-01-01T00:00:00Z' });
  await f.hub.save(st);
  assert.equal((await f.say('The total is off by one.')).status, 202);
  assert.equal(await count(f), 0);
  const req = await f.deliver(lead, 'The total is off by one.');
  const FIX = [{ id: 'fix', label: 'Fix it', consequence: 'Changes code' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
  const off = await P({ kind: 'question', fits: 'r', question: 'Fix?', options: FIX, leaning: 'fix', why: 'w', consent: { record: req.id, proof: req.proof, actions: { fix: 'fix', leave: 'none' } } });
  assert.equal(off.status, 202);
  assert.equal((await api(f.context, `/threads/${f.id}/cards/${off.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Fix it' } })).status, 202);
  const yes = await f.deliver(lead, 'picked: Fix it');
  let r = await P({ kind: 'disposition', ...yes, outcome: 'working', action: 'fix' }); assert.equal(r.status, 202);
  await fs.writeFile(view, JSON.stringify({ state: 'MERGED', headRefOid: 'c'.repeat(40) }));
  const stub = { kind: 'stub', title: 'Fix missed merge', summary: 'The fix missed the merged PR', depends_on_parent: true, commits: ['d'.repeat(40)] };
  r = await P(stub); assert.equal(r.status, 422);
  assert.equal(await count(f), 0);
  r = await P({ ...stub, decision: { record: yes.id, proof: yes.proof } }); assert.equal(r.status, 422);
  assert.equal(await count(f), 0);
  const OPEN = [{ id: 'open', label: 'Open a follow-up', consequence: 'New thread' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
  const re = await P({ kind: 'question', fits: 'r', question: 'Follow-up?', options: OPEN, leaning: 'open', why: 'merged', consent: { record: yes.id, proof: yes.proof, actions: { open: 'follow-up', leave: 'none' } }, follow_up: { option: 'open', open: { title: stub.title, summary: stub.summary, depends_on_parent: stub.depends_on_parent, commits: stub.commits } } });
  assert.equal(re.status, 202);
  assert.equal((await api(f.context, `/threads/${f.id}/cards/${re.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Open a follow-up' } })).status, 202);
  const next = await f.deliver(lead, 'picked: Open a follow-up');
  r = await P({ kind: 'disposition', ...next, outcome: 'working', action: 'follow-up' }); assert.equal(r.status, 202);
  r = await P({ ...stub, decision: { record: next.id, proof: next.proof } }); assert.equal(r.status, 202);
  assert.deepEqual((await f.read()).cards.find(c => c.id === r.body.id).commits, stub.commits);
  assert.equal(await count(f), 1);
  assert.equal((await P({ ...stub, decision: { record: next.id, proof: next.proof } })).status, 409);
  assert.equal(await count(f), 1);
}));

// --- Pre-Done chat, build handoff, and Done-row replay ---

test('pre-Done chat-started missed merge needs a new decision', () => mergedFixture(async (f, lead, dir) => {
  await fs.writeFile(path.join(dir, 'pr.json'), JSON.stringify({ state: 'OPEN', headRefOid: OLD }));
  const message = 'Please fix the total before the PR merges.';
  checked(await f.say(message), 202, 'Pre-Done chat request');
  const chat = await f.deliver(lead, message);
  const offer = checked(await f.post(lead, question(chat.id, { proof: chat.proof })), 202, 'Offer fix');
  checked(await api(f.context, '/threads/' + f.id + '/cards/' + offer.id + '/press', { method: 'POST', body: { action: 'picked', value: 'Fix it' } }), 202, 'Accept fix only');
  const fix = await f.deliver(lead, 'picked: Fix it');
  checked(await f.post(lead, { kind: 'disposition', ...fix, outcome: 'working', action: 'fix' }), 202, 'Start approved fix');
  await fs.writeFile(path.join(dir, 'pr.json'), JSON.stringify({ state: 'MERGED', headRefOid: NEW }));
  const stub = { kind: 'stub', title: 'Fix missed merge', summary: 'The fix missed the merged PR', depends_on_parent: true, commits: ['d'.repeat(40)] };
  assert.equal(await count(f), 0);
  checked(await f.post(lead, { ...stub, decision: { record: fix.id, proof: fix.proof } }), 422, 'Fix-only link');
  const r = await f.post(lead, stub);
  assert.equal(r.status, 422);
  assert.equal(await count(f), 0);
  const options = [{ id: 'open', label: 'Open a follow-up', consequence: 'New thread' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
  const nextOffer = checked(await f.post(lead, { ...question(fix.id, { proof: fix.proof }, { open: 'follow-up', leave: 'none' }, options), follow_up: { option: 'open', open: { title: stub.title, summary: stub.summary, depends_on_parent: stub.depends_on_parent, commits: stub.commits } } }), 202, 'Offer follow-up');
  checked(await api(f.context, `/threads/${f.id}/cards/${nextOffer.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Open a follow-up' } }), 202, 'Accept follow-up');
  const yes = await f.deliver(lead, 'picked: Open a follow-up');
  checked(await f.post(lead, { kind: 'disposition', ...yes, outcome: 'working', action: 'follow-up' }), 202, 'Start follow-up');
  const linked = { ...stub, decision: { record: yes.id, proof: yes.proof } };
  checked(await f.post(lead, linked), 202, 'Create follow-up');
  checked(await f.post(lead, linked), 409, 'Refuse replay');
  assert.equal(await count(f), 1);
}));

test('pre-Done plain chat must not create or add to a stub', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  await f.say('Open a follow-up thread for keyboard shortcuts.');
  await f.deliver(lead, 'Open a follow-up thread for keyboard shortcuts.');
  const target = await f.hub.createStub(await f.read(), { title: 'Shortcuts', summary: 'Original context', depends_on_parent: false });
  const before = await f.hub.thread(target.id);
  const parentBefore = (await f.read()).cards;
  const childrenBefore = await count(f);
  const stub = { kind: 'stub', title: 'Shortcuts', summary: 'Keyboard shortcuts', depends_on_parent: false };
  const added = await f.post(lead, { ...stub, adds_to: target.id });
  const created = await f.post(lead, stub);
  const after = await f.hub.thread(target.id);
  assert.deepEqual([added.status, created.status, before.context === after.context], [422, 422, true]);
  assert.deepEqual((await f.read()).cards, parentBefore);
  assert.equal(await count(f), childrenBefore);
}));

test('separately accepted Start building preserves a pre-Done handoff', () => mergedFixture(async (f, lead) => {
  f.context.machine.status.version = REPO_HEAD;
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Existing build approval card');
  const result = await api(f.context, '/threads/' + f.id + '/cards/' + approval.id + '/press', { method: 'POST', body: { action: 'start-building' } });
  checked(result, 202, 'Start building authorized');
  assert.equal(result.body.queued, true);
  assert.equal((await f.read()).cards.find(c => c.id === approval.id).answered_action, 'start-building');
  const stub = { kind: 'stub', title: 'Build missed merge', summary: 'Independently authorized build missed the merge', depends_on_parent: true, commits: ['d'.repeat(40)] };
  const handoff = checked(await f.post(lead, stub), 202, 'Pre-Done build handoff');
  assert.equal((await f.hub.thread(handoff.thread_id)).parent, f.id);
  assert.equal(await count(f), 1);
}));

test('historic Start building does not authorize later regular chat', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  f.context.machine.status.version = REPO_HEAD;
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Build approval');
  checked(await api(f.context, `/threads/${f.id}/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } }), 202, 'Start building');
  await f.say('Open a new follow-up for a later request.');
  await f.deliver(lead, 'Open a new follow-up for a later request.');
  checked(await f.post(lead, { kind: 'stub', title: 'Later', summary: 'Later request', depends_on_parent: false }), 422, 'Refuse later chat');
  assert.equal(await count(f), 0);
}));

test('explicit build handoff transfers every missed fix after unrelated chat', () => ancestryFixture(async (f, lead) => {
  const repo = await f.repo('single');
  const thread = structuredClone(await f.read());
  Object.assign(thread, { project: repo.folder, worktree: repo.folder, branch: `wc/${f.id}`, default_branch: 'main' });
  await f.hub.save(thread);
  f.context.machine.status.version = REPO_HEAD;
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Handoff approval');
  checked(await api(f.context, `/threads/${f.id}/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } }), 202, 'Handoff Start building');
  await f.end(lead);
  await until(async () => (await f.read()).sent?.some(item => item.source === 'card' && item.text.endsWith(`[card ${approval.id}] start building`)));
  const started = checked(await machinePost(f.context, '/machine/session', { calling_session: lead, action: 'start', role: 'sub-lead', cli: 'codex', attempt_id: 'handoff-build' }), 200, 'Start sub-lead');
  const result = checked(await f.post(started.session.name, { kind: 'result', task: 'build', outcome: 'done', summary: 'Verified build', commit: repo.head }), 202, 'Saved build result');
  await f.say('What is the current status?');
  await f.deliver(lead, 'What is the current status?');
  const target = await f.hub.createStub(await f.read(), { title: 'Existing', summary: 'Original', depends_on_parent: false });
  const state = structuredClone(await f.read());
  state.cards.push({ ...state.cards.find(c => c.id === result.id), id: 'wrong-task', task: 'other' });
  state.cards.push({ ...state.cards.find(c => c.id === result.id), id: 'wrong-session', session: lead });
  state.cards.push({ ...state.cards.find(c => c.id === result.id), id: 'wrong-outcome', outcome: 'blocked' });
  state.sessions.push({ ...state.sessions.find(s => s.name === started.session.name), name: 'early-sub', created_at: '2000-01-01T00:00:00.000Z' });
  state.cards.push({ ...state.cards.find(c => c.id === result.id), id: 'early-build', session: 'early-sub' });
  state.cards.push({ ...state.cards.find(c => c.id === result.id), id: 'early-result', created_at: '2000-01-01T00:00:00.000Z' });
  state.cards.push({ ...state.cards.find(c => c.id === approval.id), id: 'unanswered-approval', answered: false });
  assert.ok(state.cards.find(c => c.id === approval.id)._build_approved_at);
  state.sent = state.sent.filter(item => !item.text.endsWith(`[card ${approval.id}] start building`));
  await f.hub.save(state);
  const stub = { kind: 'stub', title: 'Missed merge', summary: 'Transfer verified build', depends_on_parent: true, commits: [repo.first, repo.head] };
  const binding = { approval: approval.id, result: result.id };
  const before = (await f.read()).cards;
  const original = (await f.hub.thread(target.id)).context;
  for (const [label, value] of [
    ['bare child', stub],
    ['bare addition', { ...stub, depends_on_parent: false, commits: undefined, adds_to: target.id }],
    ['missing approval', { ...stub, build_handoff: { result: result.id } }],
    ['missing result', { ...stub, build_handoff: { approval: approval.id } }],
    ['wrong approval', { ...stub, build_handoff: { ...binding, approval: 'wrong' } }],
    ['unanswered approval', { ...stub, build_handoff: { ...binding, approval: 'unanswered-approval' } }],
    ['wrong task', { ...stub, build_handoff: { ...binding, result: 'wrong-task' } }],
    ['wrong session', { ...stub, build_handoff: { ...binding, result: 'wrong-session' } }],
    ['session before approval', { ...stub, build_handoff: { ...binding, result: 'early-build' } }],
    ['result before session', { ...stub, build_handoff: { ...binding, result: 'early-result' } }],
    ['wrong outcome', { ...stub, build_handoff: { ...binding, result: 'wrong-outcome' } }],
    ['omitted early fix', { ...stub, commits: [repo.head], build_handoff: binding }],
    ['extra commit', { ...stub, commits: [repo.first, repo.head, repo.base], build_handoff: binding }],
    ['reordered commits', { ...stub, commits: [repo.head, repo.first], build_handoff: binding }],
    ['nondependent', { ...stub, depends_on_parent: false, build_handoff: binding }],
    ['addition', { ...stub, depends_on_parent: false, commits: undefined, adds_to: target.id, build_handoff: binding }],
    ['decision', { ...stub, decision: { record: 'other', proof: 'other' }, build_handoff: binding }],
    ['done row', { ...stub, done_row: { card: 'other', text: 'other' }, build_handoff: binding }],
  ]) checked(await f.post(lead, value), 422, `Refuse ${label}`);
  assert.deepEqual((await f.read()).cards, before);
  assert.equal((await f.hub.thread(target.id)).context, original);
  assert.equal(await count(f), 1);
  f.prs['o/single'].pr.merged = false;
  await f.savePrs();
  checked(await f.post(lead, { ...stub, build_handoff: binding }), 422, 'Refuse unmerged PR');
  f.prs['o/single'].pr.merged = true;
  f.prs['o/single'].pr.head.sha = 'f'.repeat(40);
  await f.savePrs();
  checked(await f.post(lead, { ...stub, build_handoff: binding }), 422, 'Refuse missing PR object');
  f.prs['o/single'].pr.head.sha = repo.merged;
  await f.savePrs();
  const accepted = checked(await f.post(lead, { ...stub, build_handoff: binding }), 202, 'Accept exact build handoff');
  assert.equal(accepted.build_handoff, undefined);
  const after = await f.read();
  assert.equal(after.cards.find(c => c.id === accepted.id).build_handoff, undefined);
  assert.deepEqual((await f.hub.thread(accepted.thread_id)).commits, [repo.first, repo.head]);
  const chat = await api(f.context, `/threads/${f.id}/chat`);
  assert.equal(JSON.stringify(chat.body).includes('_build_handoffs'), false);
  assert.equal(JSON.stringify(chat.body).includes('_build_approved_at'), false);
  checked(await f.post(lead, { ...stub, build_handoff: binding }), 422, 'Refuse handoff replay');
  checked(await f.post(lead, { kind: 'stub', title: 'Chat request', summary: 'Open a follow-up', depends_on_parent: false }), 422, 'Chat cannot borrow build');
  assert.equal(await count(f), 2);
}));

for (const mode of ['all saved commits', 'changed members', 'missed commits with another PR open']) test(`multi-repo build handoff transfers exactly ${mode}`, () => ancestryFixture(async (f, lead) => {
  const subset = mode === 'changed members';
  const openSibling = mode === 'missed commits with another PR open';
  const one = await f.repo('one'), two = await f.repo('two');
  if (openSibling) {
    const sibling = f.prs['o/two'].pr;
    Object.assign(sibling, { merged: false, state: 'open' });
    sibling.head.sha = two.head;
    await f.savePrs();
  }
  const initial = structuredClone(await f.read());
  initial.branch = `wc/${f.id}`;
  initial.multi_repo = { id: 'fixture', name: 'Fixture', primary: 'one', repos: [one, two].map(repo => ({ alias: repo.alias, path: repo.folder, worktree: repo.folder, origin_slug: `o/${repo.alias}`, default_branch: 'main' })) };
  await f.hub.save(initial);
  f.context.machine.status.version = REPO_HEAD;
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Multi approval');
  checked(await api(f.context, `/threads/${f.id}/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } }), 202, 'Multi Start building');
  await f.end(lead);
  await until(async () => (await f.read()).sent?.some(item => item.source === 'card' && item.text.endsWith(`[card ${approval.id}] start building`)));
  const started = checked(await machinePost(f.context, '/machine/session', { calling_session: lead, action: 'start', role: 'sub-lead', cli: 'codex', attempt_id: 'multi-build' }), 200, 'Multi sub-lead');
  const result = checked(await f.post(started.session.name, { kind: 'result', task: 'build', outcome: 'done', summary: 'Verified', commits: subset ? { one: one.head } : { one: one.head, two: two.head } }), 202, 'Multi result');
  await f.say('Status?');
  await f.deliver(lead, 'Status?');
  const legacy = structuredClone(await f.read());
  delete legacy.cards.find(c => c.id === approval.id)._build_approved_at;
  await f.hub.save(legacy);
  const commits = [`one:${one.first}`, `one:${one.head}`];
  if (!subset && !openSibling) commits.unshift(`two:${two.first}`, `two:${two.head}`);
  const stub = { kind: 'stub', title: 'Build', summary: 'Transfer', depends_on_parent: !openSibling, commits, build_handoff: { approval: approval.id, result: result.id } };
  checked(await f.post(lead, { ...stub, commits: stub.commits.slice(1) }), 422, 'Refuse partial multi handoff');
  checked(await f.post(lead, { ...stub, commits: [...stub.commits, `one:${one.base}`] }), 422, 'Refuse extra multi commit');
  if (openSibling) checked(await f.post(lead, { ...stub, commits: [...stub.commits, `two:${two.head}`] }), 422, 'Refuse an open sibling’s commit');
  const accepted = checked(await f.post(lead, stub), 202, 'Accept exact multi handoff');
  assert.deepEqual((await f.hub.thread(accepted.thread_id)).commits, stub.commits);
  checked(await f.post(lead, stub), 422, 'Refuse multi replay');
  assert.equal(await count(f), 1);
}));

test('legacy descriptive child blocks a replayed Done row after migration', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  const text = 'Add keyboard shortcuts';
  const state = structuredClone(await f.read());
  state.cards.push({ id: 'old-done', kind: 'done', title: 'Shipped', can_do: [], left_as_is: [text, 'keyboard shortcuts', 'Other row'], answered: true, answered_action: 'start-thread', answered_value: text, created_at: '2026-01-01T00:00:00Z' });
  const child = await f.hub.createStub(state, { title: 'Keyboard shortcuts', summary: `Carry out this Done row: ${text}`, depends_on_parent: false });
  state.cards.push({ id: 'old-stub', kind: 'stub', title: 'Keyboard shortcuts', summary: `Carry out this Done row: ${text}`, thread_id: child.id });
  await f.hub.save(state);
  const press = value => api(f.context, `/threads/${f.id}/cards/old-done/press`, { method: 'POST', body: { action: 'start-thread', value } });
  checked(await press(text), 202, 'Replayed old press');
  assert.ok((await f.read())._done_row_presses.some(p => p.text === text && !p.used));
  const stub = { kind: 'stub', title: 'Keyboard shortcuts', summary: `Carry out this Done row: ${text}`, depends_on_parent: false, done_row: { card: 'old-done', text } };
  checked(await f.post(lead, stub), 422, 'Refuse legacy replay');
  assert.equal(await count(f), 1);
  checked(await press('keyboard shortcuts'), 202, 'Short distinct row press');
  checked(await f.post(lead, { ...stub, title: 'Short', summary: 'keyboard shortcuts', done_row: { card: 'old-done', text: 'keyboard shortcuts' } }), 202, 'Short distinct row child');
  checked(await press('Other row'), 202, 'Distinct row press');
  checked(await f.post(lead, { ...stub, title: 'Other', summary: 'Other row', done_row: { card: 'old-done', text: 'Other row' } }), 202, 'Distinct row child');
  assert.equal(await count(f), 3);
}));

test('Start building after intervening chat does not authorize an unbound stub', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  f.context.machine.status.version = REPO_HEAD;
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Approval');
  await f.say('A question before I approve.');
  await f.deliver(lead, 'A question before I approve.');
  await delay(10);
  checked(await api(f.context, `/threads/${f.id}/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } }), 202, 'Press after chat');
  checked(await f.post(lead, { kind: 'stub', title: 'Build handoff', summary: 'Approved build', depends_on_parent: true }), 422, 'Unbound handoff refused');
}));

test('old saved and queued regular chat requires consent without a tracked record', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  const state = structuredClone(await f.read());
  state.sent = [{ to: lead, source: 'user', text: 'Please open a follow-up', at: '2026-01-02T00:00:00Z' }];
  delete state.follow_through;
  await f.hub.save(state);
  const stub = { kind: 'stub', title: 'Later', summary: 'Later', depends_on_parent: false };
  checked(await f.post(lead, stub), 422, 'Old saved chat refused');
  const queued = structuredClone(await f.read());
  queued.sent = [{ source: 'app', text: 'Continue.', at: '2026-01-02T00:00:00Z' }];
  (queued.queues[lead] ||= []).push({ id: 'old-chat', source: 'user', text: 'Please open a follow-up', at: '2026-01-02T00:00:00Z' });
  await f.hub.save(queued);
  checked(await f.post(lead, stub), 422, 'Old queued chat refused');
  const generated = structuredClone(await f.read());
  generated.queues[lead] = generated.queues[lead].filter(item => item.id !== 'old-chat');
  await f.hub.save(generated);
  checked(await f.post(lead, stub), 202, 'Generated input is not chat');
}));

test('Start building after old saved chat does not authorize an unbound stub', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  const state = structuredClone(await f.read());
  state.sent = [{ to: lead, source: 'user', text: 'Earlier question', at: '2026-01-02T00:00:00Z' }];
  delete state.follow_through;
  await f.hub.save(state);
  f.context.machine.status.version = REPO_HEAD;
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Approval after old chat');
  checked(await api(f.context, `/threads/${f.id}/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } }), 202, 'Press after old chat');
  checked(await f.post(lead, { kind: 'stub', title: 'Build', summary: 'Approved build', depends_on_parent: true }), 422, 'Unbound build after old chat refused');
}));

test('build result reaches lead and replacement privately and authorizes handoff', () => ancestryFixture(async (f, lead) => {
  const repo = await f.repo('private');
  const thread = structuredClone(await f.read());
  Object.assign(thread, { project: repo.folder, worktree: repo.folder, branch: `wc/${f.id}`, default_branch: 'main' });
  await f.hub.save(thread);
  f.context.machine.status.version = REPO_HEAD;
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Private approval');
  checked(await api(f.context, `/threads/${f.id}/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } }), 202, 'Private start');
  await f.end(lead);
  await until(async () => (await f.read()).sent?.some(item => item.source === 'card' && item.text.endsWith(`[card ${approval.id}] start building`)));
  const builder = checked(await machinePost(f.context, '/machine/session', { calling_session: lead, action: 'start', role: 'sub-lead', cli: 'codex', attempt_id: 'private-build' }), 200, 'Private builder');
  assert.equal((await f.post(builder.session.name, { kind: 'result', task: 'build', outcome: 'done', summary: 'Private result fixture', commit: repo.head })).status, 202);
  const saved = await f.read();
  const note = saved.sessions.find(s => s.name === lead).queue.find(item => item.source === 'result').text;
  const { classify, truncate } = require('../../machine/lib/steps');
  const pub = require('../app/follow-through-publication');
  const command = `echo wc-private-step-prefix ${note}`;
  assert.equal(classify('codex', 'shell', { command }).internal, true);
  const truncated = { kind: 'shell', label: truncate(`Ran ${command}`), key: 'shell:echo wc-private-step-prefix' };
  assert.doesNotMatch(truncated.label, /build-result-card/);
  assert.equal(pub.privateResultStep(saved, truncated), true);
  assert.equal(pub.privateResultStep(saved, classify('codex', 'shell', { command: 'echo [wc:from someone] ordinary public message' })), false);
  let stepNo = 0;
  const runStep = async (session) => checked(await event(f.context, f.id, session, 'step', { phase: 'start', step: { id: `private-result-${++stepNo}`, ...truncated, started_at: new Date().toISOString() } }), 202, 'Activity');
  const views = async (stage) => {
    const outputs = [];
    for (const url of ['/threads', '/threads?view=list', '/agents', `/threads/${f.id}/chat`]) {
      const response = await api(f.context, url);
      assert.equal(response.status, 200, `${stage}: ${url}`);
      outputs.push(response.body);
    }
    outputs.push(await f.hub.state.pollingThread(f.id));
    const text = JSON.stringify(outputs);
    assert.doesNotMatch(text, /build-result-card|build_result_cards/, stage);
    assert.ok(!text.includes(note), `${stage}: raw result notification`);
    assert.doesNotMatch(text, /wc-private-step-prefix/, `${stage}: truncated notification in activity`);
    return outputs[0].threads.find(item => item.id === f.id);
  };
  await runStep(lead);
  const before = await views('queued');
  for (let i = 0; i < 4 && !f.submits(lead).some(text => text.includes('[build-result-card ')); i++) { await f.end(lead); await delay(30); }
  const delivered = await until(() => f.submits(lead).find(text => text.includes('[build-result-card ')));
  const id = /\[build-result-card ([^\]]+)\]/.exec(delivered)[1];
  assert.ok(delivered.includes(repo.head));
  assert.ok(before.cards.some(card => card.id === id && card.kind === 'result'));
  await runStep(lead);
  await views('dispatched');
  f.context.machine.sessions.get(lead).running = false;
  const next = await until(async () => { await f.hub.pollDead(); const response = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} }); return response.status === 201 && response.body.name; });
  for (let i = 0; i < 4 && !f.submits(next).some(text => text.includes('[wc:context restart]')); i++) { await f.end(next); await delay(30); }
  const restart = await until(() => f.submits(next).find(text => text.includes('[wc:context restart]')));
  const recovered = JSON.parse(restart.split('\n')[1]).build_result_cards.find(item => item.id === id);
  assert.equal(recovered.commit, repo.head);
  await runStep(next);
  await views('restarted');
  const result = checked(await f.post(next, { kind: 'stub', title: 'Transfer build', summary: 'Transfer verified build', depends_on_parent: true, commits: [repo.first, repo.head], build_handoff: { approval: approval.id, result: recovered.id } }), 202, 'Private handoff');
  assert.ok(result.id);
  const publicThread = await views('handoff');
  assert.ok(publicThread.cards.some(card => card.id === id && card.kind === 'result'));
}));

test('fresh Done rows survive unrelated children and a lead replacement', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name, text = 'Add keyboard shortcuts', other = 'Add search';
  const state = structuredClone(await f.read());
  state.cards.push({ id: 'fresh-done', kind: 'done', title: 'Shipped', can_do: [], left_as_is: [text, other], created_at: '2026-01-01T00:00:00Z' });
  const child = await f.hub.createStub(state, { title: 'Other', summary: `Do not do ${text}`, depends_on_parent: false });
  state.cards.push({ id: 'unrelated', kind: 'stub', title: 'Other', summary: `Do not do ${text}`, thread_id: child.id });
  state.cards.push({ id: 'quoted', kind: 'stub', title: 'Another', summary: `The user mentioned ${other}`, thread_id: child.id });
  await f.hub.save(state);
  checked(await api(f.context, `/threads/${f.id}/cards/fresh-done/press`, { method: 'POST', body: { action: 'start-thread', value: text } }), 202, 'Fresh row press');
  checked(await api(f.context, `/threads/${f.id}/cards/fresh-done/press`, { method: 'POST', body: { action: 'start-thread', value: other } }), 202, 'Fresh quoted row press');
  const stub = { kind: 'stub', title: 'Shortcuts', summary: `Follow up ${text}`, depends_on_parent: false, done_row: { card: 'fresh-done', text } };
  f.context.machine.sessions.get(lead).running = false;
  const next = await until(async () => { await f.hub.pollDead(); const response = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} }); return response.status === 201 && response.body.name; });
  checked(await f.post(lead, stub), 409, 'Old lead refused');
  checked(await f.post(next, stub), 202, 'Fresh excluded row child');
  checked(await f.post(next, stub), 422, 'Modern replay refused');
  const quoted = { ...stub, title: 'Search', summary: `Follow up ${other}`, done_row: { card: 'fresh-done', text: other } };
  checked(await f.post(next, quoted), 202, 'Fresh quoted row child');
  checked(await f.post(next, quoted), 422, 'Quoted row replay refused');
}));

test('legacy exact notification binds an earlier row after another answer and refuses descriptive replay', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name, text = 'Add keyboard shortcuts';
  const state = structuredClone(await f.read());
  state.cards.push({ id: 'legacy-notice', kind: 'done', title: 'Done', can_do: [], left_as_is: [text, 'Other'], answered: true, answered_action: 'start-thread', answered_value: 'Other', created_at: '2026-01-01T00:00:00Z' });
  state.sent ||= [];
  state.sent.push({ to: lead, source: 'card', text: `[card legacy-notice] start thread about: ${text}`, at: '2026-01-02T00:00:00Z' });
  const child = await f.hub.createStub(state, { title: 'Keyboard shortcuts', summary: `Carry out this Done row: ${text}`, depends_on_parent: false });
  state.cards.push({ id: 'legacy-child', kind: 'stub', title: 'Keyboard shortcuts', summary: `Carry out this Done row: ${text}`, thread_id: child.id });
  await f.hub.save(state);
  const stub = { kind: 'stub', title: 'Keyboard shortcuts', summary: `Carry out this Done row: ${text}`, depends_on_parent: false, done_row: { card: 'legacy-notice', text } };
  checked(await f.post(lead, stub), 422, 'Legacy notification replay refused');
  checked(await api(f.context, `/threads/${f.id}/cards/legacy-notice/press`, { method: 'POST', body: { action: 'start-thread', value: text } }), 202, 'Repeated legacy press');
  checked(await f.post(lead, stub), 422, 'Migrated notification replay refused');
  assert.equal(await count(f), 1);
}));

// --- A planning sub-lead is never build evidence and its notices stay private ---

test('planning notices stay out of public entries and activity, and are never tracked as the user\'s', () => {
  const publication = require('../app/follow-through-publication.js');
  const { publicQueues, publicSession } = require('../app/sessions.js');
  const notice = { source: 'result', text: '[wc:from sub-1] [planning-notice] planning result r1 (done). Read it.', at: '2026-01-01T00:00:00Z' };
  const own = { source: 'user', text: '[planning-notice] is what I typed', at: '2026-01-01T00:00:01Z' };
  const ordinary = { source: 'result', text: '[wc:from worker-1] result: done', at: '2026-01-01T00:00:02Z' };
  assert.deepEqual(publication.publicEntries([notice, own, ordinary], {}).map((entry) => entry.source), ['user', 'result']);
  assert.deepEqual(publicQueues({ lead: [notice, own] }).lead, [own]);
  assert.equal(publication.privateResultStep({ sent: [notice] }, { label: `Input ${notice.text.slice(0, 40)}…` }), true);
  const session = publicSession({ name: 'sub-1', role: 'sub-lead', purpose: 'planning', planning: { result: { report: 'DRAFT-PLATYPUS' } }, queue: [notice] });
  assert.equal(session.purpose, 'planning');
  assert.doesNotMatch(JSON.stringify(session), /DRAFT-PLATYPUS|planning-notice/);
});

test('a planning sub-lead is not a build owner or a build result in restart state', () => {
  const { restartContextState } = require('../app/threads.js');
  const record = (purpose) => ({
    id: 'p'.repeat(12), project: '/one', pinned: {}, sent: [],
    sessions: [{ name: 'lead-1', role: 'lead' }, { name: 'sub-1', role: 'sub-lead', started_by: 'lead-1', ...(purpose ? { purpose, planning: { launch: 'launched', input_commit: OLD } } : {}) }],
    cards: [{ id: 'r1', kind: 'result', task: 'build', outcome: 'done', commit: NEW, session: 'sub-1' }],
  });
  assert.equal(restartContextState(record()).build_result_cards.length, 1, 'a legacy sub-lead start still means a build');
  assert.equal(restartContextState(record('planning')).build_result_cards.length, 0);
});

test('only a build sub-lead keeps its task snapshot under the lead\'s progress', () => {
  const { addCard } = require('../app/cards.js');
  const progressAfter = (purpose) => {
    const state = { cards: [], pinned: {}, sessions: [{ name: 'lead-1', role: 'lead', live: true }, { name: 'sub-1', role: 'sub-lead', live: true, ...(purpose ? { purpose } : {}) }] };
    const base = { kind: 'progress', done: 1, total: 1, machines: ['hub'], choice_waiting: false };
    addCard(state, { ...base, tasks: [{ id: 'T1', title: 'One', status: 'done' }] }, { session: 'sub-1' });
    return addCard(state, base, { session: 'lead-1', role: 'lead' }).tasks;
  };
  assert.equal(progressAfter().length, 1);
  assert.equal(progressAfter('planning'), undefined);
});

test('a planning sub-lead started after approval is not the build owner', async () => {
  const { assessApproval } = require('../app/succession.js');
  const owner = async (purpose) => (await assessApproval({}, {
    id: 'o'.repeat(12), project: '/one', pinned: {},
    cards: [{ id: 'a1', kind: 'approval', session: 'lead-1', answered: true, answered_action: 'start-building', answered_at: '2026-01-01T00:00:00Z' }],
    sessions: [{ name: 'sub-1', role: 'sub-lead', started_by: 'lead-1', ready: true, created_at: '2026-01-02T00:00:00Z', ...(purpose ? { purpose } : {}) }],
  })).build_owner;
  assert.equal(await owner(), true);
  assert.equal(await owner('planning'), false);
});

// --- Check card authority and multi-repo cosmetic Done ---

const checkStub = { kind: 'stub', title: 'Fix totals', summary: 'Fix the check findings', depends_on_parent: true };
const checkOptions = [{ id: 'open', label: 'Open a follow-up', consequence: 'New thread' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];

async function checkEnv(state = 'MERGED', multi = false) {
  const dir = await makeTemp('r19-gh-');
  const oneFile = path.join(dir, 'one.json');
  const twoFile = path.join(dir, 'two.json');
  await setGhConfig({ mode: 'two', one: oneFile, two: twoFile });
  const context = await shared.setup();
  const hub = new Hub({ stateDir: context.state, codeVersion: REPO_HEAD });
  const made = await makeThread(context), id = made.id, lead = made.sessions[0].name;
  const setView = (head = OLD, s = state, file = 'one') => fs.writeFile(path.join(dir, `${file}.json`), JSON.stringify({ state: s, headRefOid: head, headRefName: `wc/${id}`, baseRefName: 'main', mergeStateStatus: 'CLEAN', statusCheckRollup: [] }));
  await setView(); await setView(OTHER, state, 'two');
  const saved = structuredClone(await hub.thread(id));
  if (multi) saved.multi_repo = { primary: 'one', repos: [{ alias: 'one', path: '/tmp/one', default_branch: 'main', origin_slug: 'o/r' }, { alias: 'two', path: '/tmp/two', default_branch: 'main', origin_slug: 'o/s' }] };
  const prs = [{ repo: 'one', pr_url: PR7, head: OLD }, { repo: 'two', pr_url: PR8, head: OTHER }];
  const doneHead = multi ? require('../app/multi-repo.js').compositeDoneHead(prs) : OLD;
  saved.cards.push({ id: 'prior-done', kind: 'done', title: 'Done', can_do: [], left_as_is: [], pr_url: PR7, head: doneHead, verification: 'quick', created_at: '2026-01-01T00:00:00Z', ...(multi ? { prs } : {}) });
  saved.cards.push({ id: 'broken-check', kind: 'check', head: doneHead, update: 'Try it', steps: [{ where: 'app', do: 'Open totals', see: 'Correct sum', agent: 'broken', note: 'off by one' }], created_at: '2026-01-02T00:00:00Z' });
  await hub.save(saved);
  const submits = () => context.machine.sessions.get(lead)?.raw_submits || context.machine.sessions.get(lead)?.submits || [];
  const deliver = async m => {
    for (let i = 0; i < 4 && !submits().some(x => x.includes(m)); i++) {
      assert.equal((await event(context, id, lead, 'turn-ended')).status, 202);
      await delay(30);
    }
    const t = await until(() => submits().find(x => x.includes(m)));
    if (multi) await until(async () => (await hub.thread(id)).sessions.find(s => s.name === lead).queue.length === 0);
    return { id: /\nid: (\S+)/.exec(t)[1], proof: /\nproof: (\S+)/.exec(t)[1] };
  };
  const P = v => postCard(context, id, lead, v);
  const press = (card, action, value) => api(context, `/threads/${id}/cards/${card}/press`, { method: 'POST', body: { action, value } });
  const check = async () => { assert.equal((await press('broken-check', 'fix')).status, 202); return deliver('[card broken-check] fix what the check found'); };
  const offer = receipt => P({ kind: 'question', fits: 'Check', question: 'Open a follow-up?', options: checkOptions, leaning: 'open', why: 'Merged', consent: { record: receipt.id, proof: receipt.proof, actions: { open: 'follow-up', leave: 'none' } }, follow_up: { option: 'open', open: { title: checkStub.title, summary: checkStub.summary, depends_on_parent: checkStub.depends_on_parent } } });
  const yes = async receipt => { const o = await offer(receipt); assert.equal(o.status, 202, JSON.stringify(o.body)); assert.equal((await press(o.body.id, 'picked', 'Open a follow-up')).status, 202); return deliver('picked: Open a follow-up'); };
  const newer = async () => { await setView(NEW); const r = await P({ kind: 'done', title: 'Newer', can_do: [], left_as_is: [], pr_url: PR7, head: NEW, verification: 'quick' }); assert.equal(r.status, 202, JSON.stringify(r.body)); return r.body.id; };
  return { hub, id, P, press, check, offer, yes, newer, setView, deliver, children: async () => (await hub.state.allThreads()).filter(t => t.parent === id) };
}

test('open Check fixes with linked newer Done and refuses unrelated evidence', async () => {
  const f = await checkEnv('OPEN');
  const receipt = await f.check();
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action: 'follow-up' })).status, 422);
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action: 'fix' })).status, 202);
  await f.setView(NEW);
  const linked = await f.P({ kind: 'done', title: 'Fixed', can_do: [], left_as_is: [], pr_url: PR7, head: NEW, verification: 'quick', decision: { record: receipt.id, proof: receipt.proof } });
  assert.equal(linked.status, 202, JSON.stringify(linked.body));
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'done', card: 'prior-done' })).status, 422);
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'done', card: linked.body.id })).status, 202);
});

test('merged Check requires separate follow-up consent and creates one child', async () => {
  const f = await checkEnv();
  const receipt = await f.check();
  assert.equal((await f.children()).length, 0);
  assert.equal((await f.P(checkStub)).status, 422);
  for (const action of ['fix', 'follow-up']) assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action })).status, 422);
  const yes = await f.yes(receipt);
  assert.equal((await f.P({ kind: 'disposition', ...yes, outcome: 'working', action: 'fix' })).status, 422);
  assert.equal((await f.P({ kind: 'disposition', ...yes, outcome: 'working', action: 'follow-up' })).status, 202);
  const linked = { ...checkStub, decision: { record: yes.id, proof: yes.proof } };
  const result = await f.P(linked); assert.equal(result.status, 202, JSON.stringify(result.body));
  assert.equal((await f.P(linked)).status, 409);
  assert.equal((await f.children()).length, 1);
  assert.equal((await f.P({ kind: 'disposition', ...yes, outcome: 'done', card: result.body.id })).status, 202);
});

for (const point of ['offer', 'working', 'stub']) test(`new Done before ${point} declines Check authority`, async () => {
  const f = await checkEnv();
  const receipt = await f.check(); let yes;
  if (point !== 'offer') yes = await f.yes(receipt);
  if (point === 'stub') assert.equal((await f.P({ kind: 'disposition', ...yes, outcome: 'working', action: 'follow-up' })).status, 202);
  await f.newer();
  if (point === 'offer') assert.equal((await f.offer(receipt)).status, 422);
  if (point === 'working') assert.equal((await f.P({ kind: 'disposition', ...yes, outcome: 'working', action: 'follow-up' })).status, 422);
  if (point === 'stub') assert.equal((await f.P({ ...checkStub, decision: { record: yes.id, proof: yes.proof } })).status, 422);
  assert.equal((await f.children()).length, 0);
});

test('changed PR and independent multi-repo heads guard starting a fix', async () => {
  const f = await checkEnv('OPEN', true);
  const receipt = await f.check();
  await f.setView(NEW, 'OPEN', 'two');
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action: 'fix' })).status, 422);
  await f.setView(OTHER, 'OPEN', 'two');
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action: 'fix' })).status, 202);
});

test('queued or dispatched Check notice cannot authorize a newer Done', async () => {
  const f = await checkEnv();
  assert.equal((await f.press('broken-check', 'fix')).status, 202);
  await f.newer();
  const receipt = await f.deliver('[card broken-check] fix what the check found');
  assert.equal((await f.offer(receipt)).status, 422);
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action: 'fix' })).status, 422);
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'stopped' })).status, 202);
  assert.equal((await f.children()).length, 0);
});

test('a newer unrelated Done cannot become the Check fix effect', async () => {
  const f = await checkEnv('OPEN');
  const receipt = await f.check();
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action: 'fix' })).status, 202);
  const unrelated = await f.newer();
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'done', card: unrelated })).status, 422);
  await f.setView(OTHER);
  const linked = await f.P({ kind: 'done', title: 'Too late', can_do: [], left_as_is: [], pr_url: PR7, head: OTHER, verification: 'quick', decision: { record: receipt.id, proof: receipt.proof } });
  assert.equal(linked.status, 422);
});

test('Check Leave it remains a separate no-effect press', async () => {
  const f = await checkEnv();
  assert.equal((await f.press('broken-check', 'leave')).status, 202);
  assert.equal((await f.press('broken-check', 'fix')).status, 422);
  assert.equal((await f.children()).length, 0);
});

test('cosmetic Done preserves the accepted Check and its linked fix over HTTP', async () => {
  const f = await checkEnv('OPEN');
  const receipt = await f.check();
  const cosmetic = { kind: 'done', title: 'Clarified title', can_do: [], left_as_is: [], pr_url: PR7, head: OLD, verification: 'quick' };
  assert.equal((await f.P(cosmetic)).status, 202);
  assert.equal((await f.P(cosmetic)).status, 202);
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action: 'fix' })).status, 202);
  await f.setView(NEW);
  const linked = await f.P({ kind: 'done', title: 'Fixed', can_do: [], left_as_is: [], pr_url: PR7, head: NEW, verification: 'quick', decision: { record: receipt.id, proof: receipt.proof } });
  assert.equal(linked.status, 202, JSON.stringify(linked.body));
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'done', card: linked.body.id })).status, 202);
});

test('Check accepts reordered multi-repo cosmetic snapshot and links exactly one effect', async () => {
  const f = await checkEnv('MERGED', true);
  const receipt = await f.check();
  const state = structuredClone(await f.hub.thread(f.id));
  const prior = state.cards.find(c => c.id === 'prior-done');
  assert.deepEqual(prior.prs, [{ repo: 'one', pr_url: PR7, head: OLD }, { repo: 'two', pr_url: PR8, head: OTHER }]);
  state.cards.push({ ...prior, id: 'cosmetic-done', title: 'Clarified', prs: [...prior.prs].reverse() });
  await f.hub.save(state);
  const yes = await f.yes(receipt);
  assert.equal((await f.P({ kind: 'disposition', ...yes, outcome: 'working', action: 'follow-up' })).status, 202);
  const linked = { ...checkStub, decision: { record: yes.id, proof: yes.proof } };
  const result = await f.P(linked); assert.equal(result.status, 202, JSON.stringify(result.body));
  assert.equal((await f.P(linked)).status, 409);
  assert.equal((await f.children()).length, 1);
  assert.equal((await f.P({ kind: 'disposition', ...yes, outcome: 'done', card: result.body.id })).status, 202);
});

for (const [point, change] of [['offer', 'member'], ['working', 'url'], ['stub', 'head']]) test(`multi-repo ${change} change refuses Check before ${point}`, async () => {
  const f = await checkEnv('MERGED', true);
  const receipt = await f.check(); let yes;
  if (point !== 'offer') yes = await f.yes(receipt);
  if (point === 'stub') assert.equal((await f.P({ kind: 'disposition', ...yes, outcome: 'working', action: 'follow-up' })).status, 202);
  const state = structuredClone(await f.hub.thread(f.id));
  const prior = state.cards.find(c => c.id === 'prior-done');
  const prs = structuredClone(prior.prs).reverse();
  if (change === 'member') prs.pop();
  if (change === 'url') prs[0].pr_url = 'https://github.com/o/s/pull/9';
  if (change === 'head') prs[0].head = NEW;
  state.cards.push({ ...prior, id: 'changed-done', title: 'Changed', prs });
  await f.hub.save(state);
  const response = point === 'offer' ? await f.offer(receipt) : point === 'working'
    ? await f.P({ kind: 'disposition', ...yes, outcome: 'working', action: 'follow-up' })
    : await f.P({ ...checkStub, decision: { record: yes.id, proof: yes.proof } });
  assert.equal(response.status, 422, JSON.stringify(response.body));
  assert.equal((await f.children()).length, 0);
});

test('unanswered Check accepts cosmetic Done but rejects a changed PR URL', async () => {
  const f = await checkEnv('OPEN');
  const cosmetic = { kind: 'done', title: 'Clarified', can_do: [], left_as_is: [], pr_url: PR7, head: OLD, verification: 'quick' };
  assert.equal((await f.P(cosmetic)).status, 202);
  assert.equal((await f.press('broken-check', 'fix')).status, 202);
  const receipt = await f.deliver('[card broken-check] fix what the check found');
  await f.setView(OLD, 'OPEN', 'two');
  const replacement = await f.P({ ...cosmetic, pr_url: PR8 });
  assert.equal(replacement.status, 202, JSON.stringify(replacement.body));
  assert.equal((await f.P({ kind: 'disposition', ...receipt, outcome: 'working', action: 'fix' })).status, 422);
});

// --- Review-stub HTTP approvals ---

async function reviewFixture(fn) {
  await setGhConfig({ mode: 'none' });
  const c = await shared.setup();
  const hub = new Hub({ stateDir: c.state, codeVersion: REPO_HEAD });
  const made = await makeThread(c), id = made.id, lead = made.sessions[0].name;
  const group = await api(c, '/boards/groups', { method: 'POST', body: { project: made.project, name: 'Exports' } });
  assert.equal(group.status, 201);
  const f = { c, hub, id, lead };
  f.post = (name, value) => postCard(c, id, name, value);
  f.say = text => api(c, `/threads/${id}/messages`, { method: 'POST', body: { text } });
  f.press = (qid, value) => api(c, `/threads/${id}/cards/${qid}/press`, { method: 'POST', body: { action: 'picked', value } });
  f.read = () => hub.thread(id);
  f.count = async () => (await hub.state.allThreads()).filter(t => t.parent === id).length;
  f.restart = async () => {
    c.machine.sessions.get(lead).running = false;
    return until(async () => { await hub.pollDead(); const r = await api(c, `/threads/${id}/restart`, { method: 'POST', body: {} }); return r.status === 201 && r.body.name; });
  };
  await fn(f);
}

const reviewStub = { title: 'Export follow-up', summary: 'Move the dashboard export scope from the parent plan', depends_on_parent: true, commits: ['a'.repeat(40)], group: 'Exports' };
const reviewDetails = `Title: "Export follow-up"\nSummary: "Move the dashboard export scope from the parent plan"\nDepends on parent: yes\nCommits: ["${'a'.repeat(40)}"]\nGroup: "Exports"`;
const reviewLabels = { split: 'Split it off', replacement: 'Open a replacement thread', proposal: 'Open a follow-up' };
function reviewQuestion(type, metadata = true, consequence = reviewDetails) {
  return { kind: 'question', fits: 'Review', question: 'What should happen to export?', options: [{ id: 'yes', label: reviewLabels[type], consequence }, { id: 'no', label: 'Keep it here', consequence: 'No change' }], leaning: 'yes', why: 'Scope', ...(metadata ? { review_stub: { type, option: 'yes', stub: reviewStub } } : {}) };
}
const reviewEffect = id => ({ kind: 'stub', ...reviewStub, review_approval: id });

for (const type of ['split', 'replacement', 'proposal']) test(`HTTP ${type}: exact saved choice survives chat and a lead replacement`, () => reviewFixture(async f => {
  ok(await f.say('Please explain the current plan.'), 202);
  const q = await f.post(f.lead, reviewQuestion(type)); ok(q, 202);
  ok(await f.post(f.lead, reviewEffect(q.body.id)), 422);
  ok(await f.say('What is the status?'), 202);
  ok(await f.press(q.body.id, reviewLabels[type]), 202);
  ok(await f.post(f.lead, { ...reviewEffect(q.body.id), summary: 'different scope' }), 422);
  assert.equal(await f.count(), 0);
  const next = await f.restart();
  ok(await f.post(f.lead, reviewEffect(q.body.id)), 422);
  assert.equal(await f.count(), 0);
  ok(await f.post(next, reviewEffect(q.body.id)), 202);
  assert.equal(await f.count(), 1);
  const childCard = (await f.read()).cards.find(item => item.kind === 'stub' && item.thread_id);
  for (const key of ['title', 'summary', 'depends_on_parent', 'commits', 'group']) assert.deepEqual(childCard[key], reviewStub[key]);
  ok(await f.post(next, reviewEffect(q.body.id)), 422);
  assert.equal(await f.count(), 1);
  for (const route of ['/threads', '/threads?view=list', `/threads/${f.id}/chat`]) {
    const view = await api(f.c, route);
    ok(view, 200);
    assert.doesNotMatch(JSON.stringify(view.body), /review_stub|_review_press|_review_child/);
    if (route === '/threads') {
      const visible = view.body.threads.find(item => item.id === f.id).cards.find(item => item.id === q.body.id);
      assert.equal(visible.options[0].consequence, reviewDetails);
    }
  }
}));

test('HTTP declines and unrelated chat do not authorize a child', () => reviewFixture(async f => {
  ok(await f.say('How is it going?'), 202);
  ok(await f.post(f.lead, { kind: 'stub', ...reviewStub }), 422);
  const q = await f.post(f.lead, reviewQuestion('split')); ok(q, 202);
  ok(await f.press(q.body.id, 'Keep it here'), 202);
  ok(await f.post(f.lead, reviewEffect(q.body.id)), 422);
  assert.equal(await f.count(), 0);
}));

test('HTTP validates visible complete details and a supported affirmative option', () => reviewFixture(async f => {
  for (const bad of [
    { ...reviewQuestion('split'), review_stub: { type: 'split', option: 'no', stub: reviewStub } },
    { ...reviewQuestion('proposal'), options: [{ id: 'yes', label: 'Keep it here', consequence: reviewDetails }, { id: 'no', label: 'No', consequence: 'Nothing' }] },
  ]) ok(await f.post(f.lead, bad), 422);
  assert.equal(await f.count(), 0);
  ok(await f.post(f.lead, reviewQuestion('split', true, `${reviewStub.title}: ${reviewStub.summary}`)), 202);
  ok(await f.post(f.lead, reviewQuestion('split', true, `${reviewDetails}\nTitle: "Another"`)), 422);
}));

test('HTTP older exact visible accepted option with a group name alone has no effect', () => reviewFixture(async f => {
  ok(await f.say('Status before the review?'), 202);
  const q = await f.post(f.lead, reviewQuestion('split', false)); ok(q, 202);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  const saved = (await f.read()).cards.find(item => item.id === q.body.id);
  assert.equal(saved.id, q.body.id);
  assert.equal(saved.answered_value, 'Split it off');
  assert.equal(saved.options[0].consequence, reviewDetails);
  assert.equal(saved.review_stub, undefined);
  ok(await f.post(f.lead, { ...reviewEffect(q.body.id), group: 'Other' }), 422);
  assert.equal(await f.count(), 0);
  const denied = await f.post(f.lead, reviewEffect(q.body.id)); ok(denied, 422);
  assert.match(JSON.stringify(denied.body), /group identity was not saved/);
  assert.equal(await f.count(), 0);
}));

test('HTTP older vague split remains pending and identifies missing scope', () => reviewFixture(async f => {
  ok(await f.say('A dashboard with export.'), 202);
  const q = await f.post(f.lead, reviewQuestion('split', false, 'Moves part B to its own thread')); ok(q, 202);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  const result = await f.post(f.lead, reviewEffect(q.body.id)); ok(result, 422);
  assert.match(JSON.stringify(result.body), /Preserve the pending work.*title, summary, dependency, commits and group/);
  assert.equal(await f.count(), 0);
  const saved = (await f.read()).cards.find(item => item.id === q.body.id);
  assert.equal(saved.answered_value, 'Split it off'); assert.equal(saved._review_child, undefined);
}));

test('HTTP early proposal needs its own press even before any chat', () => reviewFixture(async f => {
  const q = await f.post(f.lead, reviewQuestion('proposal')); ok(q, 202);
  ok(await f.post(f.lead, { kind: 'stub', ...reviewStub }), 422);
  ok(await f.post(f.lead, reviewEffect(q.body.id)), 422);
  assert.equal(await f.count(), 0);
  ok(await f.press(q.body.id, 'Open a follow-up'), 202);
  ok(await f.post(f.lead, { kind: 'stub', ...reviewStub }), 422);
  ok(await f.post(f.lead, reviewEffect(q.body.id)), 202);
  assert.equal(await f.count(), 1);
}));

test('HTTP changing the payload cannot bypass an unanswered or declined proposal', () => reviewFixture(async f => {
  const target = await f.hub.createStub(await f.read(), { title: 'Existing', summary: 'Original', depends_on_parent: false });
  const q = await f.post(f.lead, reviewQuestion('proposal'));
  ok(q, 202);
  const bare = { kind: 'stub', ...reviewStub };
  const unlinked = [
    { ...bare, title: 'Changed title' },
    { ...bare, summary: 'Changed summary' },
    { kind: 'stub', title: 'Append', summary: reviewStub.summary, depends_on_parent: false, adds_to: target.id },
  ];
  for (const changed of unlinked) ok(await f.post(f.lead, changed), 422);
  ok(await f.press(q.body.id, 'Keep it here'), 202);
  for (const changed of unlinked) ok(await f.post(f.lead, changed), 422);
  assert.equal(await f.count(), 1);
  assert.equal((await f.hub.thread(target.id)).context, 'Original');
}));

test('HTTP earlier metadata with hidden dependency cannot authorize a child', () => reviewFixture(async f => {
  ok(await f.say('Review the export plan.'), 202);
  const q = await f.post(f.lead, reviewQuestion('split', false, `${reviewStub.title}: ${reviewStub.summary}`)); ok(q, 202);
  const state = structuredClone(await f.read());
  state.cards.find(item => item.id === q.body.id).review_stub = { type: 'split', option: 'yes', stub: reviewStub };
  await f.hub.save(state);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  const result = await f.post(f.lead, reviewEffect(q.body.id)); ok(result, 422);
  assert.match(JSON.stringify(result.body), /Preserve the pending work/);
  assert.equal(await f.count(), 0);
}));

test('HTTP ungrouped exact legacy choice recovers once', () => reviewFixture(async f => {
  const plain = { ...reviewStub }; delete plain.group;
  const visible = reviewDetails.replace('Group: "Exports"', 'Group: null');
  const q = await f.post(f.lead, reviewQuestion('split', false, visible)); ok(q, 202);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  ok(await f.post(f.lead, { kind: 'stub', ...plain, review_approval: q.body.id }), 202);
  assert.equal(await f.count(), 1);
}));

test('HTTP old exact choice with saved group ID recovers once by identity after rename', () => reviewFixture(async f => {
  const q = await f.post(f.lead, reviewQuestion('split', false)); ok(q, 202);
  const boards = require('../app/boards.js');
  const parent = await f.read();
  const savedGroup = (await boards.getBoard(f.hub, parent)).groups.find(g => g.name === 'Exports');
  const state = structuredClone(parent);
  state.cards.find(item => item.id === q.body.id)._review_group_id = savedGroup.id;
  await f.hub.save(state);
  ok(await f.press(q.body.id, 'Split it off'), 202);
  await boards.renameGroup(f.hub, { ...parent, groupRef: savedGroup.id, name: 'Renamed' });
  const result = await f.post(f.lead, reviewEffect(q.body.id)); ok(result, 202);
  const board = await boards.getBoard(f.hub, parent);
  assert.equal(board.items.find(item => item.id === result.body.thread_id).group, savedGroup.id);
  assert.equal(await f.count(), 1);
  ok(await f.post(f.lead, reviewEffect(q.body.id)), 422);
  assert.equal(await f.count(), 1);
}));

// --- Typed review-box approvals ---

const boxStub = { title: 'Export follow-up', summary: 'Move export', depends_on_parent: false };
const boxDetail = 'Title: "Export follow-up"\nSummary: "Move export"\nDepends on parent: no\nCommits: null\nGroup: null';
const boxQuestion = () => ({ kind: 'question', fits: 'Review', question: 'Split?', options: [{ id: 'yes', label: 'Split it off', consequence: boxDetail }, { id: 'no', label: 'Keep it here', consequence: 'No change' }], leaning: 'yes', why: 'Scope', review_stub: { type: 'split', option: 'yes', stub: boxStub } });

async function boxFixture(run) {
  await setGhConfig({ mode: 'none' });
  const c = await shared.setup();
  const hub = new Hub({ stateDir: c.state, codeVersion: REPO_HEAD });
  const made = await makeThread(c, { cli: 'claude' }), id = made.id, lead = made.sessions[0].name;
  const post = v => postCard(c, id, lead, v);
  const press = (q, value) => api(c, `/threads/${id}/cards/${q}/press`, { method: 'POST', body: { action: 'answered', value } });
  const deliver = async marker => {
    const submits = () => c.machine.sessions.get(lead).raw_submits || c.machine.sessions.get(lead).submits || [];
    for (let i = 0; i < 80; i++) {
      const t = submits().find(x => x.includes(marker));
      if (t) return { id: /\nid: (\S+)/.exec(t)[1], proof: /\nproof: (\S+)/.exec(t)[1] };
      if (i % 10 === 0) await event(c, id, lead, 'turn-ended');
      await delay(20);
    }
    assert.fail('delivery timeout');
  };
  await run({ post, press, deliver, hub, id, lead, c });
}

test('review box requires exact receipt and classified saved child, once', () => boxFixture(async f => {
  const q = await f.post(boxQuestion()); assert.equal(q.status, 202);
  assert.equal((await f.press(q.body.id, 'Yes, split it off')).status, 202);
  const r = await f.deliver(`[card ${q.body.id}] answered:`);
  const disposition = { kind: 'disposition', id: r.id, outcome: 'working', action: 'follow-up', consent: 'follow-up' };
  assert.notEqual((await f.post(disposition)).status, 202);
  assert.notEqual((await f.post({ ...disposition, proof: 'wrong' })).status, 202);
  assert.equal((await f.post({ ...disposition, proof: r.proof })).status, 202);
  assert.notEqual((await f.post({ ...disposition, proof: r.proof })).status, 202);
  const child = { kind: 'stub', ...boxStub, review_approval: q.body.id, decision: { record: r.id, proof: r.proof } };
  assert.notEqual((await f.post({ ...child, title: 'Changed' })).status, 202);
  assert.notEqual((await f.post({ ...child, review_approval: 'wrong' })).status, 202);
  assert.notEqual((await f.post({ ...child, review_approval: undefined })).status, 202);
  const done = await f.post(child); assert.equal(done.status, 202, JSON.stringify(done.body));
  assert.notEqual((await f.post(child)).status, 202);
  assert.equal((await f.post({ kind: 'disposition', ...r, outcome: 'done', card: done.body.id })).status, 202);
  assert.equal((await f.hub.state.allThreads()).filter(t => t.parent === f.id).length, 1);
}));

for (const text of ['No', 'Yes, if it includes import', 'Could we split it?', 'Yes, split another target']) test(`review box classified none: ${text}`, () => boxFixture(async f => {
  const q = await f.post(boxQuestion()); await f.press(q.body.id, text); const r = await f.deliver(`[card ${q.body.id}] answered:`);
  assert.equal((await f.post({ kind: 'disposition', ...r, outcome: 'working', consent: 'none' })).status, 202);
  assert.notEqual((await f.post({ kind: 'disposition', ...r, outcome: 'working', action: 'follow-up' })).status, 202);
  assert.notEqual((await f.post({ kind: 'stub', ...boxStub, review_approval: q.body.id, decision: { record: r.id, proof: r.proof } })).status, 202);
  assert.equal((await f.hub.state.allThreads()).filter(t => t.parent === f.id).length, 0);
}));

test('pending typed approval survives restart only with the replacement receipt', () => boxFixture(async f => {
  const q = await f.post(boxQuestion()); await f.press(q.body.id, 'Yes, split it off'); const r = await f.deliver(`[card ${q.body.id}] answered:`);
  assert.equal((await f.post({ kind: 'disposition', ...r, outcome: 'working', action: 'follow-up', consent: 'follow-up' })).status, 202);
  await event(f.c, f.id, f.lead, 'turn-ended');
  f.c.machine.sessions.get(f.lead).running = false;
  const next = await until(async () => { await f.hub.pollDead(); const x = await api(f.c, `/threads/${f.id}/restart`, { method: 'POST', body: {} }); return x.status === 201 && x.body.name; });
  const submits = () => f.c.machine.sessions.get(next)?.raw_submits || [];
  const context = await until(() => submits().find(text => text.startsWith('[wc:context restart]')));
  assert.ok(context.includes(r.id), context);
  const transferred = follow.find(await f.hub.thread(f.id), r.id);
  assert.equal(transferred.lead, next);
  assert.equal(transferred.awaiting_recovery, true);
  assert.equal(transferred.proof, undefined);
  assert.deepEqual(transferred.consent, { card: q.body.id, option: 'yes', action: 'follow-up', via: 'box' });
  assert.equal(transferred.workflow.action, 'follow-up');
  const post = v => postCard(f.c, f.id, next, v), child = { kind: 'stub', ...boxStub, review_approval: q.body.id, decision: { record: r.id, proof: r.proof } };
  assert.notEqual((await post(child)).status, 202);
  const ended = await event(f.c, f.id, next, 'turn-ended'); assert.equal(ended.status, 202, JSON.stringify(ended.body));
  const text = await until(() => submits().find(item => item.startsWith('[wc:context follow-through]') && item.includes(r.id)));
  const receipt = { id: /\nid: (\S+)/.exec(text)[1], proof: /\nproof: (\S+)/.exec(text)[1] };
  assert.equal(receipt.id, r.id); assert.notEqual(receipt.proof, r.proof);
  const resumed = follow.find(await f.hub.thread(f.id), r.id);
  assert.deepEqual(resumed.consent, transferred.consent);
  assert.equal(resumed.proof, receipt.proof);
  assert.notEqual((await post(child)).status, 202);
  const accepted = { ...child, decision: { record: receipt.id, proof: receipt.proof } };
  const result = await post(accepted); assert.equal(result.status, 202, JSON.stringify(result.body));
  assert.notEqual((await post(accepted)).status, 202);
  assert.equal((await f.hub.state.allThreads()).filter(t => t.parent === f.id).length, 1);
  assert.equal((await post({ kind: 'disposition', ...receipt, outcome: 'done', card: result.body.id })).status, 202);
}));
