'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir.js');
const { Hub } = require('../app/hub.js');
const consent = require('../app/follow-through-consent.js');
const followThrough = require('../app/follow-through.js');
const { validate } = require('../app/card.js');
const { api, card: postCard, close, event, machinePost, setup, thread: makeThread } = require('./helpers/app.js');

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const PR = 'https://github.com/o/r/pull/1';
const OPTIONS = [{ id: 'fix', label: 'Fix it', consequence: 'Changes the code' }, { id: 'leave', label: 'Leave it', consequence: 'No change' }];
const question = (record, extra = {}, actions = { fix: 'fix', leave: 'none' }, options = OPTIONS) => ({
  kind: 'question', fits: 'The report', question: 'Fix it?', options, leaning: options[0].id, why: 'Small',
  consent: { record, actions, ...extra },
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await delay(25);
  }
  assert.fail('timed out waiting for condition');
}

// A real hub server and follow-through core. The fake machine answers a submit with a bare
// success, as Antigravity does when its check cannot match the input to the transcript.
async function live(body) {
  const context = await setup({ env: { WHEELCHAIR_QUIET_GRACE_MS: '1500', WHEELCHAIR_QUEUE_RETRY_MS: '25' } });
  const hub = new Hub({ stateDir: context.state });
  const f = { context, hub };
  f.submits = (name) => context.machine.sessions.get(name)?.raw_submits || context.machine.sessions.get(name)?.submits || [];
  f.end = (name) => event(context, f.id, name, 'turn-ended');
  f.read = () => hub.thread(f.id);
  f.post = (name, value) => postCard(context, f.id, name, value);
  f.say = (text) => api(context, `/threads/${f.id}/messages`, { method: 'POST', body: { text } });
  // The submitted text with this marker, and the receipt its trailer carries.
  f.receipt = async (name, marker) => {
    const text = await until(() => f.submits(name).find((item) => item.includes(marker)));
    return { id: /\nid: (\S+)/.exec(text)[1], proof: /\nproof: (\S+)/.exec(text)[1] };
  };
  // Ends the lead's turns, as many as the queue needs, until the input has been submitted.
  f.deliver = async (name, marker) => {
    for (let i = 0; i < 4 && !f.submits(name).some((item) => item.includes(marker)); i++) {
      await f.end(name);
      await delay(50);
    }
    return f.receipt(name, marker);
  };
  try { await body(f); } finally { await close(context); }
}

const { execFileSync } = require('node:child_process');
function checked(result, want, label) {
  assert.equal(result.status, want, label + ': ' + JSON.stringify(result.body));
  console.log(label + ': HTTP ' + result.status + (result.body?.detail ? ' ' + result.body.detail : ''));
  return result.body;
}
const postDone = (f, lead) => f.post(lead, {
  kind: 'done', title: 'Previous change shipped', can_do: [], left_as_is: [],
  pr_url: PR, head: OLD, verification: 'quick',
});
const count = async f => (await f.hub.state.allThreads()).filter(t => t.parent === f.id).length;
async function mergedFixture(body) {
  const dir = await makeTemp('merged-http-');
  const prior = process.env.PATH;
  await fs.writeFile(path.join(dir, 'gh'), '#!/bin/sh\ncat "' + dir + '/pr.json"\n', { mode: 0o755 });
  process.env.PATH = dir + ':' + prior;
  try {
    await live(async f => {
      const made = await makeThread(f.context);
      f.id = made.id;
      await fs.writeFile(path.join(dir, 'pr.json'), JSON.stringify({
        state: 'MERGED', headRefOid: OLD, headRefName: made.branch || 'wc/' + f.id, baseRefName: made.default_branch || 'main',
      }));
      await body(f, made.sessions[0].name, dir);
    });
  } finally { process.env.PATH = prior; }
}

// Real commit graph with a merged PR head followed by two missed fix commits.
// Only GitHub's HTTP-facing gh command is faked; Git reads the real repository.
async function ancestryFixture(body) {
  const dir = await makeTemp('handoff-ancestry-');
  const prior = process.env.PATH;
  const script = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(${JSON.stringify(path.join(dir, 'prs.json'))}, 'utf8'));
if (args[0] === 'pr' && args[1] === 'list') console.log(JSON.stringify((data[args[args.indexOf('--repo') + 1]] || {}).list || []));
else if (args[0] === 'api') console.log(JSON.stringify((data[args[1].split('/').slice(1, 3).join('/')] || {}).pr || {}));
else process.exit(1);
`;
  await fs.writeFile(path.join(dir, 'gh'), script, { mode: 0o755 });
  await fs.writeFile(path.join(dir, 'prs.json'), '{}');
  process.env.PATH = dir + ':' + prior;
  try {
    await live(async f => {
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
        await fs.writeFile(path.join(dir, 'prs.json'), JSON.stringify(data));
        return { folder, base, merged, first, head, alias };
      };
      f.prs = data;
      f.savePrs = () => fs.writeFile(path.join(dir, 'prs.json'), JSON.stringify(data));
      await body(f, made.sessions[0].name);
    });
  } finally { process.env.PATH = prior; }
}


test('pre-Done chat-started missed merge needs a new decision', () => mergedFixture(async (f, lead, dir) => {
  await fs.writeFile(path.join(dir, 'pr.json'), JSON.stringify({ state: 'OPEN', headRefOid: OLD }));
  const message = 'Please fix the total before the PR merges.';
  checked(await f.say(message), 202, 'Pre-Done chat request');
  const chat = await f.deliver(lead, message);
  const offer = checked(await f.post(lead, question(chat.id, { proof: chat.proof })), 202, 'Offer fix');
  checked(await api(f.context, '/threads/' + f.id + '/cards/' + offer.id + '/press', { method: 'POST', body: {action:'picked', value:'Fix it'} }), 202, 'Accept fix only');
  const fix = await f.deliver(lead, 'picked: Fix it');
  checked(await f.post(lead, { kind: 'disposition', ...fix, outcome:'working', action:'fix' }), 202, 'Start approved fix');
  await fs.writeFile(path.join(dir, 'pr.json'), JSON.stringify({ state: 'MERGED', headRefOid: NEW }));
  const stub = {kind:'stub',title:'Fix missed merge',summary:'The fix missed the merged PR',depends_on_parent:true,commits:['d'.repeat(40)]};
  assert.equal(await count(f), 0);
  const denied = await f.post(lead, {...stub, decision:{record:fix.id, proof:fix.proof}});
  checked(denied, 422, 'Fix-only link');
  const r = await f.post(lead, stub);
  const children = await count(f);
  console.log('No prior Done; unlinked missed-merge stub: HTTP ' + r.status + '; child count ' + children);
  if (r.status === 202) assert.deepEqual((await f.read()).cards.find(c => c.id === r.body.id).commits, stub.commits);
  assert.equal(r.status, 422);
  assert.equal(children, 0);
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
  const target = await f.hub.createStub(await f.read(), {title:'Shortcuts',summary:'Original context',depends_on_parent:false});
  const before = await f.hub.thread(target.id);
  const parentBefore = (await f.read()).cards;
  const childrenBefore = await count(f);
  const stub = {kind:'stub',title:'Shortcuts',summary:'Keyboard shortcuts',depends_on_parent:false};
  const added = await f.post(lead, {...stub, adds_to:target.id});
  const created = await f.post(lead, stub);
  const after = await f.hub.thread(target.id);
  console.log('Pre-Done chat without consent; adds_to: HTTP ' + added.status + '; target context changed: ' + (before.context !== after.context) + '; new stub: HTTP ' + created.status + '; child count: ' + await count(f));
  assert.deepEqual([added.status, created.status, before.context === after.context], [422,422,true]);
  assert.deepEqual((await f.read()).cards, parentBefore);
  assert.equal(await count(f), childrenBefore);
}));

test('separately accepted Start building preserves a pre-Done handoff', () => mergedFixture(async (f, lead) => {
  f.context.machine.status.version = execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim();
  const approval = checked(await f.post(lead,{kind:'approval',objections:[],ready:{ok:true,missing:[]}}),202,'Existing build approval card');
  const result = await api(f.context,'/threads/'+f.id+'/cards/'+approval.id+'/press',{method:'POST',body:{action:'start-building'}});
  checked(result,202,'Start building authorized');
  assert.equal(result.body.queued,true);
  assert.equal((await f.read()).cards.find(c=>c.id===approval.id).answered_action,'start-building');
  const stub = {kind:'stub',title:'Build missed merge',summary:'Independently authorized build missed the merge',depends_on_parent:true,commits:['d'.repeat(40)]};
  const handoff=checked(await f.post(lead,stub),202,'Pre-Done build handoff');
  assert.equal((await f.hub.thread(handoff.thread_id)).parent,f.id);
  assert.equal(await count(f),1);
}));

test('historic Start building does not authorize later regular chat', () => live(async f => {
  const made = await makeThread(f.context); f.id = made.id;
  const lead = made.sessions[0].name;
  f.context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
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
  f.context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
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
  f.context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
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
  // Shape persisted by the old server: child identity and exact row in summary, no press ledger.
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
  f.context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Approval');
  await f.say('A question before I approve.');
  await f.deliver(lead, 'A question before I approve.');
  await new Promise(resolve => setTimeout(resolve, 10));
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
  f.context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const approval = checked(await f.post(lead, { kind: 'approval', objections: [], ready: { ok: true, missing: [] } }), 202, 'Approval after old chat');
  checked(await api(f.context, `/threads/${f.id}/cards/${approval.id}/press`, { method: 'POST', body: { action: 'start-building' } }), 202, 'Press after old chat');
  checked(await f.post(lead, { kind: 'stub', title: 'Build', summary: 'Approved build', depends_on_parent: true }), 422, 'Unbound build after old chat refused');
}));


test('build result reaches lead and replacement privately and authorizes handoff', () => ancestryFixture(async (f, lead) => {
  const repo = await f.repo('private');
  const thread = structuredClone(await f.read());
  Object.assign(thread, { project: repo.folder, worktree: repo.folder, branch: `wc/${f.id}`, default_branch: 'main' });
  await f.hub.save(thread);
  f.context.machine.status.version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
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
  for (let i = 0; i < 4 && !f.submits(lead).some(text => text.includes('[build-result-card ')); i++) { await f.end(lead); await delay(50); }
  const delivered = await until(() => f.submits(lead).find(text => text.includes('[build-result-card ')));
  const id = /\[build-result-card ([^\]]+)\]/.exec(delivered)[1];
  assert.ok(delivered.includes(repo.head));
  assert.ok(before.cards.some(card => card.id === id && card.kind === 'result'));
  await runStep(lead);
  await views('dispatched');
  f.context.machine.sessions.get(lead).running = false;
  const next = await until(async () => { await f.hub.pollDead(); const response = await api(f.context, `/threads/${f.id}/restart`, { method: 'POST', body: {} }); return response.status === 201 && response.body.name; });
  for (let i = 0; i < 4 && !f.submits(next).some(text => text.includes('[wc:context restart]')); i++) { await f.end(next); await delay(50); }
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

// --- A planning sub-lead is never build evidence and its notices stay private ---------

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
