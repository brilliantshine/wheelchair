'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const boards = require('../app/boards.js');
const children = require('../app/follow-up-children.js');
const routes = require('../app/routes.js');
const peers = require('../app/peers.js');
const threads = require('../app/threads.js');
const consent = require('../app/follow-through-consent.js');
const { api, card, close, setup, thread } = require('./helpers/app.js');
const { startServer } = require('./helpers/server.js');

const fields = { title: 'Export work', summary: 'Move export work', depends_on_parent: false, group: 'Exports' };
async function fixture(run) {
  const c = await setup();
  try {
    const parent = await thread(c, { cli: 'claude' });
    const lead = parent.sessions[0].name;
    const other = await thread(c, { cli: 'claude' });
    const group = (await boards.createGroup(new Hub({ stateDir: c.state }), { machine: parent.machine, project: parent.project, name: 'Exports' })).group;
    const q = await card(c, parent.id, lead, { kind: 'question', fits: 'Review', question: 'Split?', options: [{ id: 'yes', label: 'Split it off', consequence: 'Opens one thread' }, { id: 'no', label: 'Keep it here', consequence: 'No change' }], leaning: 'yes', why: 'Scope', review_stub: { type: 'split', option: 'yes', stub: fields } });
    assert.equal(q.status, 202, JSON.stringify(q.body));
    const press = await api(c, `/threads/${parent.id}/cards/${q.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Split it off' } });
    assert.equal(press.status, 202, JSON.stringify(press.body));
    const hub = () => new Hub({ stateDir: c.state });
    const saved = await hub().thread(parent.id);
    const proposal = saved.cards.find(x => x.id === q.body.id)._proposal;
    const payload = { thread_id: parent.id, session: lead, kind: 'stub', ...fields, review_approval: q.body.id, delivery_id: 'c8ed821e-70ab-49ed-94b8-1805c5c0fbf0' };
    await run({ c, parent: saved, group, hub, proposal, payload, lead, other });
  } finally { await close(c); }
}
async function restart(f) {
  await f.c.server.stop();
  f.c.server = await startServer({ stateDir: f.c.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: f.c.models, WHEELCHAIR_MODELS_CACHE: f.c.modelsCache } });
}
async function interrupt(f, method) {
  const original = children[method];
  children[method] = async () => { throw new Error(`interrupt ${method}`); };
  try { await assert.rejects(f.hub().acceptCard(f.payload), new RegExp(`interrupt ${method}`)); }
  finally { children[method] = original; }
  const h = f.hub(), reservation = await children.lookup(h, f.parent, f.proposal);
  assert.ok(reservation);
  const child = await h.thread(reservation.child_id);
  assert.equal(child._proposal.proposal, f.proposal);
  assert.equal((await h.thread(f.parent.id)).cards.some(x => x.id === reservation.card_id), false);
  return { h, reservation, child };
}
async function hidden(f, h, child) {
  assert.equal((await boards.getBoard(h, f.parent)).items.some(x => x.id === child.id), false);
  assert.equal((await routes.listThreads(h)).some(x => x.id === child.id), false);
  assert.equal((await peers.listLeads(h, f.parent)).leads.some(x => x.thread === child.id), false);
  assert.equal((await api(f.c, `/threads/${child.id}/chat`)).status, 409);
  await assert.rejects(threads.openStub(h, child.id), /not yet available/);
  await assert.rejects(threads.updateStub(h, child.id, { title: 'Changed', context: 'Changed' }), /not yet available/);
  await assert.rejects(boards.moveItems(h, { ...f.parent, moves: [{ thread: child.id, lane: 'active' }] }), /not yet available/);
  await assert.rejects(consent.freezeOffer(h, f.other, { follow_up: { option: 'yes', add: { adds_to: child.id, summary: 'Add work' } }, options: [{ id: 'yes', consequence: 'Add work' }] }), /unavailable/);
  await assert.rejects(h.acceptCard({ thread_id: f.other.id, session: f.other.sessions[0].name, kind: 'stub', title: 'More work', depends_on_parent: false, adds_to: child.id, summary: 'Add work' }), /not yet available/);
}

test('CoB 1 and 2: interrupted child save survives restart and retry places the same child', () => fixture(async f => {
  const { reservation, child } = await interrupt(f, 'place');
  assert.equal(reservation.state, 'reserved');
  await restart(f);
  assert.equal((await children.lookup(f.hub(), f.parent, f.proposal)).child_id, child.id);
  await hidden(f, f.hub(), child);
  const h = f.hub(), result = await h.acceptCard(f.payload);
  assert.equal(result.id, reservation.card_id); assert.equal(result.thread_id, child.id);
  assert.equal((await children.lookup(f.hub(), f.parent, f.proposal)).state, 'published');
  const board = await boards.getBoard(f.hub(), f.parent);
  assert.equal(board.items.find(x => x.id === child.id).group, f.group.id);
  assert.equal((await f.hub().state.allThreads()).filter(x => x.parent === f.parent.id).length, 1);
  assert.equal((await f.hub().acceptCard(f.payload)).id, reservation.card_id);
  const chat = await api(f.c, `/threads/${child.id}/chat`);
  assert.equal(chat.status, 200);
  assert.doesNotMatch(JSON.stringify(chat.body), /_proposal/);
  assert.doesNotMatch(JSON.stringify(await routes.listThreads(f.hub())), /_proposal/);
}));

test('CoB 4 and 6: deletion before publication retires; deletion after publication preserves it', () => fixture(async f => {
  const { child, reservation } = await interrupt(f, 'publish');
  assert.equal(reservation.state, 'placed');
  await boards.deleteGroup(f.hub(), { ...f.parent, groupRef: f.group.id });
  await restart(f);
  await assert.rejects(f.hub().acceptCard(f.payload), /group no longer exists/);
  const h = f.hub();
  assert.equal((await children.lookup(h, f.parent, f.proposal)).state, 'retired');
  assert.equal((await children.snapshot(h)).projects[(await boards.resolveProject(h, f.parent.machine, f.parent.project)).identityKey].items[child.id], undefined);
  await hidden(f, h, child);
  const fresh = await boards.createGroup(h, { ...f.parent, name: 'Fresh' });
  const freshFields = { ...fields, group: 'Fresh' };
  const q = await card(f.c, f.parent.id, f.lead, { kind: 'question', fits: 'Review', question: 'Split to Fresh?', options: [{ id: 'yes', label: 'Split it off', consequence: 'Opens one thread' }, { id: 'no', label: 'Keep it here', consequence: 'No change' }], leaning: 'yes', why: 'Scope', review_stub: { type: 'split', option: 'yes', stub: freshFields } });
  assert.equal(q.status, 202, JSON.stringify(q.body));
  assert.equal((await api(f.c, `/threads/${f.parent.id}/cards/${q.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Split it off' } })).status, 202);
  const result = await f.hub().acceptCard({ thread_id: f.parent.id, session: f.lead, kind: 'stub', ...freshFields, review_approval: q.body.id });
  const freshParent = await f.hub().thread(f.parent.id);
  const freshProposal = freshParent.cards.find(x => x.id === q.body.id)._proposal;
  assert.equal((await boards.getBoard(f.hub(), f.parent)).items.filter(x => x.id === child.id || x.id === result.thread_id).length, 1);
  await boards.deleteGroup(h, { ...f.parent, groupRef: fresh.group.id });
  assert.equal((await children.lookup(f.hub(), f.parent, freshProposal)).state, 'published');
  assert.deepEqual((await boards.getBoard(f.hub(), f.parent)).items.filter(x => x.id === child.id || x.id === result.thread_id).map(x => [x.id, x.group]), [[result.thread_id, null]]);
}));

test('CoB 5: placed child stays hidden and an earlier board snapshot cannot splice in publication', () => fixture(async f => {
  const h = f.hub(), original = children.publish;
  let releasePublication, reachedPublication;
  const held = new Promise(resolve => { releasePublication = resolve; });
  const reached = new Promise(resolve => { reachedPublication = resolve; });
  children.publish = async (...args) => { reachedPublication(); await held; return original(...args); };
  const pending = h.acceptCard(f.payload);
  let timer, resume;
  try {
    await Promise.race([reached, pending.then(() => { throw new Error('creation finished before pause'); }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('creation did not reach publication')), 3000); })]);
    clearTimeout(timer);
    const reservation = await children.lookup(f.hub(), f.parent, f.proposal);
    assert.equal(reservation.state, 'placed');
    const child = await f.hub().thread(reservation.child_id);
    await hidden(f, f.hub(), child);
    let loaded;
    const paused = new Promise(resolve => { resume = resolve; });
    const seen = new Promise(resolve => { loaded = resolve; });
    const reader = f.hub(), polling = reader.pollingThreads.bind(reader);
    reader.pollingThreads = async () => { loaded(); await paused; return polling(); };
    const reading = boards.getBoard(reader, f.parent);
    await Promise.race([seen, reading.then(() => { throw new Error('board read finished before pause'); }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('board read did not reach pause')), 3000); })]);
    clearTimeout(timer);
    releasePublication();
    assert.equal((await pending).thread_id, child.id);
    resume();
    assert.equal((await reading).items.some(x => x.id === child.id), false);
    const board = await boards.getBoard(f.hub(), f.parent);
    assert.equal(board.items.find(x => x.id === child.id).group, f.group.id);
    assert.equal((await routes.listThreads(f.hub())).some(x => x.id === child.id), true);
    assert.equal((await peers.listLeads(f.hub(), f.parent)).leads.some(x => x.thread === child.id), true);
  } finally {
    clearTimeout(timer); releasePublication(); if (resume) resume(); children.publish = original;
    await pending.catch(() => {});
  }
}));
