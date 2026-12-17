'use strict';
// Repeat approvals use the reserved child and original stub result.
// These fixtures exercise distinct approvals, restarts, publication and receipt checks.
// The result evidence remains private to the accepted repeat.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const boards = require('../app/boards.js');
const children = require('../app/follow-up-children.js');
const { startServer } = require('./helpers/server.js');
const consent = require('../app/follow-through-consent.js');
const follow = require('../app/follow-through.js');
const { validate } = require('../app/card.js');
const { splitFollowTrailer, followHash } = require('../../connectors/hub-common.js');
const { api, card, close, event, setup, thread } = require('./helpers/app.js');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const ok = (r, status = 202) => assert.equal(r.status, status, JSON.stringify(r.body));
const refused = (r, pattern) => { assert.ok([409, 422].includes(r.status), JSON.stringify(r.body)); if (pattern) assert.match(JSON.stringify(r.body), pattern); };
let serial = 0;

async function fixture(fn) {
  const c = await setup({ env: { WHEELCHAIR_QUEUE_RETRY_MS: '25' } });
  const hub = new Hub({ stateDir: c.state });
  try {
    const made = await thread(c, { cli: 'claude' }), id = made.id, lead = made.sessions[0].name;
    ok(await api(c, '/boards/groups', { method: 'POST', body: { project: made.project, name: 'Exports' } }), 201);
    const f = { c, hub, id, lead, project: made.project, machine: made.machine };
    f.post = (value, session = lead) => card(c, id, session, value);
    f.say = text => api(c, `/threads/${id}/messages`, { method: 'POST', body: { text } });
    f.press = (qid, value) => api(c, `/threads/${id}/cards/${qid}/press`, { method: 'POST', body: { action: 'picked', value } });
    f.type = (qid, value) => api(c, `/threads/${id}/cards/${qid}/press`, { method: 'POST', body: { action: 'answered', value } });
    f.read = () => hub.thread(id);
    f.edit = async change => { const saved = structuredClone(await hub.thread(id)); await change(saved); await hub.save(saved); };
    f.children = async () => (await hub.state.allThreads()).filter(t => t.parent === id);
    f.submits = () => c.machine.sessions.get(lead).raw_submits || c.machine.sessions.get(lead).submits || [];
    f.deliver = async marker => {
      for (let i = 0; i < 120; i++) {
        const text = f.submits().find(x => x.includes(marker));
        if (text) return { id: /\nid: (\S+)/.exec(text)[1], proof: /\nproof: (\S+)/.exec(text)[1], text };
        if (i % 10 === 0) await event(c, id, lead, 'turn-ended');
        await delay(25);
      }
      return assert.fail(`delivery timeout: ${marker}`);
    };
    // A request the lead holds a receipt for, so that it may offer a consent card under it.
    f.record = async () => { const text = `Please look at item ${++serial}`; ok(await f.say(text), 202); return f.deliver(text); };
    f.group = async () => (await boards.getBoard(hub, { machine: made.machine, project: made.project })).groups.find(g => g.name === 'Exports');
    f.public = async qid => {
      const view = await api(c, `/threads/${id}/chat`);
      ok(view, 200);
      const shown = view.body.cards.find(item => item.id === qid);
      return shown;
    };
    f.offer = async (followUp, over = {}) => {
      const rec = over.record || await f.record();
      const body = { ...offerCard(rec, followUp), ...over.card };
      delete body.record;
      return f.post(body);
    };
    f.disposition = (r, extra) => f.post({ kind: 'disposition', id: r.id, proof: r.proof, ...extra });
    await fn(f);
  } finally { await close(c); }
}

const OPEN = { title: 'Export follow-up', summary: 'Move the dashboard export scope from the parent plan', depends_on_parent: true, commits: ['a'.repeat(40)], group: 'Exports' };
const OPTIONS = [{ id: 'yes', label: 'Open it', consequence: 'Opens its own thread' }, { id: 'no', label: 'Leave it', consequence: 'No change' }];
const offerCard = (rec, followUp) => ({
  kind: 'question', fits: 'Review', question: 'Open the export follow-up?', options: OPTIONS.map(o => ({ ...o })), leaning: 'yes', why: 'Scope',
  consent: { record: rec.id, proof: rec.proof, actions: { yes: 'follow-up', no: 'none' } }, follow_up: followUp,
});
const open = (extra = {}) => ({ option: 'yes', open: { ...OPEN, ...extra } });
const stubOf = (extra = {}) => ({ kind: 'stub', ...OPEN, ...extra });
const privateFields = /proposal|scope_digest|group_id|"offers"|"proof"|_review_|follow_up"|follow_through/;

test('published repeat links the original card to a separate decision and replays delivery', () => fixture(async f => {
  const first = await f.offer(open()); ok(first);
  ok(await f.press(first.body.id, 'Open it'));
  const r1 = await f.deliver(`[card ${first.body.id}] picked:`);
  ok(await f.disposition(r1, { outcome: 'working', action: 'follow-up' }));
  const made = await f.post({ ...stubOf(), decision: { record: r1.id, proof: r1.proof } }); ok(made);
  const group = await f.group();
  await boards.deleteGroup(f.hub, { machine: f.machine, project: f.project, groupRef: group.id });
  const repeat = await f.offer({ option: 'yes', repeat: first.body.id }); ok(repeat);
  assert.equal((await f.public(repeat.body.id)).follow_up_scope.reuse, 'existing');
  ok(await f.press(repeat.body.id, 'Open it'));
  const r2 = await f.deliver(`[card ${repeat.body.id}] picked:`);
  ok(await f.disposition(r2, { outcome: 'working', action: 'follow-up' }));
  refused(await f.disposition(r2, { outcome: 'done', card: made.body.id }));
  const payload = { thread_id: f.id, session: f.lead, ...stubOf(), decision: { record: r2.id, proof: r2.proof }, delivery_id: 'c8ed821e-70ab-49ed-94b8-1805c5c0fbf0' };
  const linked = await f.hub.acceptCard(payload);
  assert.equal(linked.id, made.body.id);
  await f.c.server.stop();
  f.c.server = await startServer({ stateDir: f.c.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: f.c.models, WHEELCHAIR_MODELS_CACHE: f.c.modelsCache } });
  const reloaded = new Hub({ stateDir: f.c.state });
  const replay = await reloaded.acceptCard(payload);
  assert.equal(replay.id, made.body.id);
  ok(await f.disposition(r2, { outcome: 'done', card: made.body.id }));
  assert.equal((await f.children()).length, 1);
  assert.equal((await f.read()).cards.filter(x => x.kind === 'stub').length, 1);
}));


test('interrupted original is recovered after restart before separately approved repeat', () => fixture(async f => {
  const first = await f.offer(open()); ok(first);
  ok(await f.press(first.body.id, 'Open it'));
  const r1 = await f.deliver(`[card ${first.body.id}] picked:`);
  ok(await f.disposition(r1, { outcome: 'working', action: 'follow-up' }));
  const payload = { thread_id: f.id, session: f.lead, ...stubOf(), decision: { record: r1.id, proof: r1.proof }, delivery_id: '87ed821e-70ab-49ed-94b8-1805c5c0fbf0' };
  const place = children.place;
  children.place = async () => { throw new Error('interrupt after child'); };
  try { await assert.rejects(f.hub.acceptCard(payload), /interrupt after child/); }
  finally { children.place = place; }
  assert.equal((await f.children()).length, 1);
  assert.equal((await f.read()).cards.filter(x => x.kind === 'stub').length, 0);
  await f.c.server.stop();
  f.c.server = await startServer({ stateDir: f.c.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: f.c.models, WHEELCHAIR_MODELS_CACHE: f.c.modelsCache } });
  const original = await new Hub({ stateDir: f.c.state }).acceptCard(payload);
  assert.equal(original.id, payload.delivery_id);
  const repeat = await f.offer({ option: 'yes', repeat: first.body.id }); ok(repeat);
  ok(await f.press(repeat.body.id, 'Open it'));
  const r2 = await f.deliver(`[card ${repeat.body.id}] picked:`);
  ok(await f.disposition(r2, { outcome: 'working', action: 'follow-up' }));
  const result = await f.post({ ...stubOf(), decision: { record: r2.id, proof: r2.proof } }); ok(result, 200);
  assert.equal(result.body.id, original.id);
  assert.equal((await f.children()).length, 1);
  assert.equal((await f.read()).cards.filter(x => x.kind === 'stub').length, 1);
}));


test('published child without parent result is completed under the original IDs before linking', () => fixture(async f => {
  const first = await f.offer(open()); ok(first);
  ok(await f.press(first.body.id, 'Open it'));
  const r1 = await f.deliver(`[card ${first.body.id}] picked:`);
  ok(await f.disposition(r1, { outcome: 'working', action: 'follow-up' }));
  const payload = { thread_id: f.id, session: f.lead, ...stubOf(), decision: { record: r1.id, proof: r1.proof }, delivery_id: '97ed821e-70ab-49ed-94b8-1805c5c0fbf0' };
  const publish = children.publish;
  children.publish = async (...args) => { await publish(...args); throw new Error('lost parent result'); };
  try { await assert.rejects(f.hub.acceptCard(payload), /lost parent result/); }
  finally { children.publish = publish; }
  assert.equal((await f.read()).cards.filter(x => x.kind === 'stub').length, 0);
  const repeat = await f.offer({ option: 'yes', repeat: first.body.id }); ok(repeat);
  ok(await f.press(repeat.body.id, 'Open it'));
  const r2 = await f.deliver(`[card ${repeat.body.id}] picked:`);
  ok(await f.disposition(r2, { outcome: 'working', action: 'follow-up' }));
  const result = await f.post({ ...stubOf(), decision: { record: r2.id, proof: r2.proof } }); ok(result, 200);
  assert.equal(result.body.id, payload.delivery_id);
  assert.equal((await f.children()).length, 1);
  assert.equal((await f.read()).cards.filter(x => x.kind === 'stub').length, 1);
}));

test('a separately approved repeat recovers an unseen placement using the original reservation after restart', () => fixture(async f => {
  const first = await f.offer(open()); ok(first);
  const repeat = await f.offer({ option: 'yes', repeat: first.body.id }); ok(repeat);
  ok(await f.press(first.body.id, 'Open it'));
  const r1 = await f.deliver(`[card ${first.body.id}] picked:`);
  ok(await f.disposition(r1, { outcome: 'working', action: 'follow-up' }));
  const payload = { thread_id: f.id, session: f.lead, ...stubOf(), decision: { record: r1.id, proof: r1.proof }, delivery_id: '77ed821e-70ab-49ed-94b8-1805c5c0fbf0' };
  const place = children.place;
  children.place = async (...args) => { await place(...args); throw new Error('placement saved but unseen'); };
  try { await assert.rejects(f.hub.acceptCard(payload), /placement saved but unseen/); }
  finally { children.place = place; }
  const before = await f.read();
  const proposal = consent.entryFor(before, first.body.id).offer.scope.proposal;
  const reserved = await children.lookup(f.hub, before, proposal);
  assert.equal(reserved.state, 'placed');
  assert.equal((await api(f.c, `/threads/${reserved.child_id}/chat`)).status, 409);
  assert.equal((await boards.getBoard(f.hub, { machine: f.machine, project: f.project })).items.some(item => item.id === reserved.child_id), false);
  assert.equal((await f.children()).length, 1);
  assert.equal((await f.read()).cards.filter(x => x.kind === 'stub').length, 0);
  ok(await f.press(repeat.body.id, 'Open it'));
  const r2 = await f.deliver(`[card ${repeat.body.id}] picked:`);
  ok(await f.disposition(r2, { outcome: 'working', action: 'follow-up' }));
  await f.c.server.stop();
  f.c.server = await startServer({ stateDir: f.c.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: f.c.models, WHEELCHAIR_MODELS_CACHE: f.c.modelsCache } });
  const identityKey = (await boards.resolveProject(f.hub, f.machine, f.project)).identityKey;
  const alterReservation = change => boards.change(f.hub, identityKey, board => change(board.follow_up_reservations[f.id][proposal], board));
  await alterReservation(r => { r.card_id = ''; });
  refused(await f.post({ ...stubOf(), decision: { record: r2.id, proof: r2.proof } }), /identity/);
  await alterReservation(r => { r.card_id = reserved.card_id; });
  await alterReservation((r, board) => { board.items[r.child_id].group = null; });
  refused(await f.post({ ...stubOf(), decision: { record: r2.id, proof: r2.proof } }), /placement/);
  await alterReservation((r, board) => { board.items[r.child_id].group = r.group_id; });
  const savedOriginal = structuredClone((await f.read()).follow_through.find(item => item.id === r1.id));
  await f.edit(parent => { follow.find(parent, r1.id).workflow.action = 'plan'; });
  refused(await f.post({ ...stubOf(), decision: { record: r2.id, proof: r2.proof } }), /original decision evidence/);
  await f.edit(parent => { Object.assign(follow.find(parent, r1.id), savedOriginal); });
  const result = await f.post({ ...stubOf(), decision: { record: r2.id, proof: r2.proof } }); ok(result, 200);
  assert.equal(result.body.id, reserved.card_id);
  const saved = await f.read();
  assert.equal((await children.lookup(f.hub, saved, proposal)).state, 'published');
  assert.deepEqual(follow.find(saved, r1.id).workflow.cards, [reserved.card_id]);
  assert.equal(follow.find(saved, r2.id).workflow.repeat_link.child, reserved.child_id);
  assert.equal((await f.children()).length, 1);
  assert.equal(saved.cards.filter(x => x.kind === 'stub').length, 1);
  await f.c.server.stop();
  f.c.server = await startServer({ stateDir: f.c.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: f.c.models, WHEELCHAIR_MODELS_CACHE: f.c.modelsCache } });
  const replay = await new Hub({ stateDir: f.c.state }).acceptCard(payload);
  assert.equal(replay.id, reserved.card_id);
  assert.equal((await f.children()).length, 1);
  ok(await f.disposition(r2, { outcome: 'done', card: reserved.card_id }));
}));

test('a repeat finishes a reserved first effect without allocating another child', () => fixture(async f => {
  const first = await f.offer(open()); ok(first);
  const repeat = await f.offer({ option: 'yes', repeat: first.body.id }); ok(repeat);
  ok(await f.press(first.body.id, 'Open it'));
  const r1 = await f.deliver(`[card ${first.body.id}] picked:`);
  ok(await f.disposition(r1, { outcome: 'working', action: 'follow-up' }));
  const place = children.place;
  children.place = async () => { throw new Error('before placement'); };
  try { await assert.rejects(f.hub.acceptCard({ thread_id: f.id, session: f.lead, ...stubOf(), decision: { record: r1.id, proof: r1.proof } }), /before placement/); }
  finally { children.place = place; }
  const parent = await f.read(), proposal = consent.entryFor(parent, first.body.id).offer.scope.proposal;
  const reservation = await children.lookup(f.hub, parent, proposal);
  assert.equal(reservation.state, 'reserved');
  ok(await f.press(repeat.body.id, 'Open it'));
  const r2 = await f.deliver(`[card ${repeat.body.id}] picked:`);
  ok(await f.disposition(r2, { outcome: 'working', action: 'follow-up' }));
  const result = await f.post({ ...stubOf(), decision: { record: r2.id, proof: r2.proof } }); ok(result, 200);
  assert.equal(result.body.id, reservation.card_id);
  assert.equal((await children.lookup(f.hub, await f.read(), proposal)).state, 'published');
  assert.equal((await f.children()).length, 1);
  ok(await f.disposition(r2, { outcome: 'done', card: reservation.card_id }));
}));

for (const answer of ['button press', 'typed answer']) {
  test(`a separate repeat recovers an interrupted structured split after a ${answer} under its original reservation`, () => fixture(async f => {
    const group = await f.group();
    const original = await f.post({
      kind: 'question', fits: 'Review', question: 'Split the export?', leaning: 'yes', why: 'Scope',
      options: [{ id: 'yes', label: 'Split it off', consequence: 'Save the export as a follow-up' }, OPTIONS[1]],
      review_stub: { type: 'split', option: 'yes', stub: { ...OPEN, group: group.id } },
    });
    ok(original);
    const repeated = await f.offer({ option: 'yes', repeat: original.body.id }); ok(repeated);
    let decision;
    if (answer === 'button press') {
      ok(await f.press(original.body.id, 'Split it off'));
    } else {
      ok(await f.type(original.body.id, 'Yes, split this exact export off'));
      const receipt = await f.deliver(`[card ${original.body.id}] answered:`);
      ok(await f.disposition(receipt, { outcome: 'working', action: 'follow-up', consent: 'follow-up' }));
      decision = { record: receipt.id, proof: receipt.proof };
    }
    const place = children.place;
    children.place = async () => { throw new Error('structured child saved before placement'); };
    const payload = { thread_id: f.id, session: f.lead, ...stubOf({ group: group.id }), review_approval: original.body.id, ...(decision ? { decision } : {}), delivery_id: 'e7525d89-ec90-4cbd-ac9b-50130d824820' };
    try { await assert.rejects(f.hub.acceptCard(payload), /structured child saved before placement/); }
    finally { children.place = place; }
    const before = await f.read();
    const approved = before.cards.find(item => item.id === original.body.id);
    const reservation = await children.lookup(f.hub, before, approved._proposal);
    assert.equal(reservation.state, 'reserved');
    assert.equal(reservation.decision_id, decision?.record || approved.id);
    assert.equal((await f.children()).length, 1);
    assert.equal(before.cards.some(item => item.id === reservation.card_id), false);
    ok(await f.press(repeated.body.id, 'Open it'));
    const approval = await f.deliver(`[card ${repeated.body.id}] picked:`);
    ok(await f.disposition(approval, { outcome: 'working', action: 'follow-up' }));
    await f.c.server.stop();
    f.c.server = await startServer({ stateDir: f.c.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: f.c.models, WHEELCHAIR_MODELS_CACHE: f.c.modelsCache } });
    assert.equal((await api(f.c, `/threads/${reservation.child_id}/chat`)).status, 409);
    const freshRepeat = await f.offer({ option: 'yes', repeat: original.body.id }); ok(freshRepeat);
    const scope = (await f.public(freshRepeat.body.id)).follow_up_scope;
    assert.equal(scope.reuse, 'conditional');
    assert.equal(scope.group, group.name);
    const effect = stubOf({ decision: { record: approval.id, proof: approval.proof } });
    const approvalField = decision ? '_review_answer' : '_review_press';
    await f.edit(parent => { parent.cards.find(item => item.id === approved.id)[approvalField].option = 'no'; });
    refused(await f.post(effect), /original decision evidence/);
    await f.edit(parent => { parent.cards.find(item => item.id === approved.id)[approvalField] = approved[approvalField]; });
    const result = await f.post(effect); ok(result, 200);
    assert.equal(result.body.id, reservation.card_id);
    const after = await f.read();
    assert.equal(after.cards.find(item => item.id === approved.id)._review_child, reservation.card_id);
    assert.equal(after.cards.find(item => item.id === reservation.card_id).thread_id, reservation.child_id);
    assert.equal(after.cards.filter(item => item.kind === 'stub').length, 1);
    assert.equal((await f.children()).length, 1);
    const board = await boards.getBoard(f.hub, { machine: f.machine, project: f.project });
    assert.equal(board.items.find(item => item.id === reservation.child_id).group, group.id);
    ok(await f.disposition(approval, { outcome: 'done', card: reservation.card_id }));
  }));
}

test('published historical exact legacy result can be reused without its old group ID', () => fixture(async f => {
  const consequence = `Title: ${JSON.stringify(OPEN.title)}\nSummary: ${JSON.stringify(OPEN.summary)}\nDepends on parent: yes\nCommits: ${JSON.stringify(OPEN.commits)}\nGroup: "Exports"`;
  const q = await f.post({ kind: 'question', fits: 'Review', question: 'Split?', options: [{ id: 'yes', label: 'Split it off', consequence }, { id: 'no', label: 'Keep it here', consequence: 'No change' }], leaning: 'yes', why: 'Scope' }); ok(q);
  ok(await f.press(q.body.id, 'Split it off'));
  const child = await f.hub.createStub(await f.read(), { kind: 'stub', ...OPEN });
  await f.edit(parent => {
    parent.cards.push({ kind: 'stub', id: 'historical-card', ...OPEN, thread_id: child.id });
    parent.cards.find(item => item.id === q.body.id)._review_child = 'historical-card';
  });
  const repeat = await f.offer({ option: 'yes', repeat: q.body.id }); ok(repeat);
  assert.equal((await f.public(repeat.body.id)).follow_up_scope.reuse, 'existing');
  ok(await f.press(repeat.body.id, 'Open it'));
  const r = await f.deliver(`[card ${repeat.body.id}] picked:`);
  ok(await f.disposition(r, { outcome: 'working', action: 'follow-up' }));
  const result = await f.post({ ...stubOf(), decision: { record: r.id, proof: r.proof } }); ok(result, 200);
  assert.equal(result.body.id, 'historical-card');
  assert.equal((await f.children()).length, 1);
}));

test('repeat completion requires the current receipt and stays private to the exact decision', () => fixture(async f => {
  const first = await f.offer(open()); ok(first);
  ok(await f.press(first.body.id, 'Open it'));
  const r1 = await f.deliver(`[card ${first.body.id}] picked:`);
  ok(await f.disposition(r1, { outcome: 'working', action: 'follow-up' }));
  const original = await f.post({ ...stubOf(), decision: { record: r1.id, proof: r1.proof } }); ok(original);
  const repeat = await f.offer({ option: 'yes', repeat: first.body.id }); ok(repeat);
  const other = await f.offer({ option: 'yes', repeat: first.body.id }); ok(other);
  ok(await f.press(repeat.body.id, 'Open it'));
  const r2 = await f.deliver(`[card ${repeat.body.id}] picked:`);
  ok(await f.disposition(r2, { outcome: 'working', action: 'follow-up' }));
  ok(await f.press(other.body.id, 'Open it'));
  const r3 = await f.deliver(`[card ${other.body.id}] picked:`);
  ok(await f.disposition(r3, { outcome: 'working', action: 'follow-up' }));
  const payload = { thread_id: f.id, session: f.lead, ...stubOf(), decision: { record: r2.id, proof: r2.proof }, delivery_id: '67ed821e-70ab-49ed-94b8-1805c5c0fbf0' };
  assert.equal((await f.post(payload)).body.id, original.body.id);
  refused(await f.disposition(r3, { outcome: 'done', card: original.body.id }));
  const fresh = 'rotated-current-receipt';
  // Rotate the proof offline. A queue retry in the running server can
  // otherwise write its older copy over this out-of-band fixture edit.
  await f.c.server.stop();
  await f.edit(parent => { follow.find(parent, r2.id).proof = fresh; });
  f.c.server = await startServer({ stateDir: f.c.state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: f.c.models, WHEELCHAIR_MODELS_CACHE: f.c.modelsCache } });
  assert.equal(follow.find(await f.read(), r2.id).proof, fresh);
  refused(await f.disposition(r2, { outcome: 'done', card: original.body.id }));
  assert.equal((await f.post(payload)).body.id, original.body.id);
  const renewed = { ...payload, delivery_id: '57ed821e-70ab-49ed-94b8-1805c5c0fbf0', decision: { record: r2.id, proof: fresh } };
  assert.equal((await f.post(renewed)).body.id, original.body.id);
  ok(await f.disposition({ ...r2, proof: fresh }, { outcome: 'done', card: original.body.id }));
  assert.equal((await f.children()).length, 1);
  assert.equal((await f.read()).cards.filter(x => x.kind === 'stub').length, 1);
  assert.doesNotMatch(JSON.stringify(await f.public(repeat.body.id)), privateFields);
}));
