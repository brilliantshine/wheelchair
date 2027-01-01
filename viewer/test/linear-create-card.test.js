'use strict';
process.env.WHEELCHAIR_LINEAR_TEST_URL = 'http://127.0.0.1:9';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { makeTemp } = require('../../test-support/run-dir');
const { setup, idea, thread, appRoute, deadline, until, restart, ORIGIN } = require('./helpers/linear-setup');
const { Readable } = require('node:stream');
const settings = require('../app/settings');
const { dispatch: leadDispatch } = require('../app/project-lead-actions');
const { dispatch: assistantDispatch } = require('../app/assistant-actions');
const { overview: threadOverview } = require('../app/project-lead-overview');
const { validate } = require('../app/card');
const { projectChat, normalizeQuery } = require('../app/compact');
const { collectNeeds } = require('../app/status');
const { filterLeadQueueItems } = require('../app/threads');
const { acceptCard } = require('../app/cards');

const execFileAsync = promisify(execFile);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function setupLead(t, options) {
  const ctx = await setup(t, options);
  ctx.hub.deliver = async () => {};
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  const leadThread = await thread(ctx, 'project-lead-card', {
    project_lead: true,
    title: 'Project lead',
    sessions: [{ name: 'wc-pl-lead', role: 'lead', live: true, ready: true, status: 'ready', turn_ended: true, machine: 'hub', worktree: '/test/project-lead-project-lead-card', queue: [] }],
  });
  const ask = (why, items) => leadDispatch(ctx.hub, { calling_session: 'wc-pl-lead', action: 'linear-create-ask', why, items }, 'hub');
  const press = async (cardId, value) => {
    try { return await appRoute(ctx, 'POST', `threads/${leadThread.id}/cards/${cardId}/press`, { action: 'picked', value }); }
    catch (error) { if (Number.isInteger(error?.status)) return { status: error.status, body: { error: error.message } }; throw error; }
  };
  const getCard = async id => (await ctx.hub.thread(leadThread.id)).cards.find(card => card.id === id);
  const driveCard = async (id, pred = card => Boolean(card.finished_at)) => {
    const end = Date.now() + 5000;
    while (Date.now() < end) {
      ctx.hub.linear.tick();
      await ctx.hub.linearSetup.creations.tick();
      const card = await getCard(id);
      if (pred(card)) return card;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('creation card did not settle');
  };
  const disconnect = async () => {
    const view = await ctx.hub.linear.projectView({ machine: 'hub', path: '/project' });
    const req = Readable.from([Buffer.from(JSON.stringify({ project: { machine: 'hub', path: '/project' }, from: view.workspace.id, workspace_id: null, waiting: view.waiting }))]);
    req.method = 'PUT'; req.headers = { origin: ORIGIN };
    await require('../app/linear/routes').handle(ctx.hub, req, {}, new URL(ORIGIN), ['settings', 'linear', 'project'], () => {});
  };
  return { ...ctx, leadId: leadThread.id, ask, press, getCard, driveCard, disconnect };
}

test('1. ask posts one card with chosen ids for each resource and #n; invalid and existing return 422', async t => {
  const ctx = await setupLead(t);
  const created = await ctx.ask('Match the board setup.', [
    { resource: 'team', name: 'Platform', key: 'PLAT' },
    { resource: 'label', name: 'Ops', team: '#1' },
    { resource: 'state', name: 'Review', team: '#1', type: 'started', color: '#3b82f6' },
    { resource: 'project', name: 'Launch', team: '#1' },
    { resource: 'label', name: 'Urgent', team: 'ABC' },
    { resource: 'label', name: 'Global' },
  ]);
  const card = await ctx.getCard(created.id);
  assert.equal(card.kind, 'linear_create');
  assert.equal(card.system, false);
  assert.equal(card.why, 'Match the board setup.');
  assert.equal(card.workspace, 'Workspace');
  assert.equal(card.team, 'Alpha');
  assert.equal(card.approved, null);
  assert.equal(card.finished_at, null);
  assert.deepEqual(card.results, []);
  assert.equal(card.items.length, 6);
  for (const item of card.items) assert.match(item.id, UUID);
  assert.equal(card.items[1].team_id, card.items[0].id);
  assert.equal(card.items[2].team_id, card.items[0].id);
  assert.deepEqual(card.items[3].team_ids, [card.items[0].id]);
  assert.equal(card.items[4].team_id, 'team-a');
  assert.equal(card.items[5].team_id, undefined);
  assert.equal(card.items[5].color, '#6b7280');

  const beforeCount = (await ctx.hub.thread(ctx.leadId)).cards.length;
  const invalids = [
    [{ resource: 'label', name: 'Bad 🔥' }],
    [{ resource: 'label', name: 'a'.repeat(81) }],
    [{ resource: 'label', name: 'Color', color: 'red' }],
    [{ resource: 'state', name: 'State', team: 'ABC', type: 'bogus', color: '#112233' }],
    [{ resource: 'project', name: 'NoTeam' }],
    [{ resource: 'team', name: 'Nested', team: 'ABC' }],
    [{ resource: 'label', name: 'Missing', team: 'NOPE' }],
  ];
  for (const items of invalids) {
    await assert.rejects(ctx.ask('Bad request', items), error => error.status === 422);
  }
  for (const [items, message] of [
    [[{ resource: 'label', name: 'Zero', team: '#0' }], '#0 is not a team earlier on this card.'],
    [[{ resource: 'label', name: 'Forward', team: '#2' }, { resource: 'team', name: 'Later' }], '#2 is not a team earlier on this card.'],
    [[{ resource: 'label', name: 'Self', team: '#1' }], '#1 is not a team earlier on this card.'],
    [[{ resource: 'label', name: 'First' }, { resource: 'label', name: 'NotTeam', team: '#1' }], '#1 is not a team earlier on this card.'],
  ]) {
    await assert.rejects(ctx.ask('Bad ref', items), error => error.status === 422 && error.message === message);
  }
  assert.equal((await ctx.hub.thread(ctx.leadId)).cards.length, beforeCount);

  // Existing names return the exact 422 for each resource.
  ctx.fake.data.teams.push({ id: 'existing-team', name: 'Existing Team', key: 'EXT' });
  ctx.fake.data.labels.push({ id: 'existing-label', name: 'Existing Label', color: '#123456', isGroup: false, team: null });
  ctx.fake.data.states.push({ id: 'existing-state', name: 'Existing State', type: 'started', position: 9, team: { id: 'team-a' } });
  ctx.fake.data.projects.push({ id: 'existing-proj', name: 'Existing Project', teamIds: ['team-a'] });
  for (const [item, message] of [
    [{ resource: 'label', name: '  existing label  ' }, 'Linear already has a label named existing label.'],
    [{ resource: 'team', name: 'existing team' }, 'Linear already has a team named existing team.'],
    [{ resource: 'state', name: 'existing state', team: 'ABC', type: 'started', color: '#112233' }, 'Linear already has a workflow state named existing state.'],
    [{ resource: 'project', name: 'existing project', team: 'ABC' }, 'Linear already has a project named existing project.'],
    [{ resource: 'project', name: 'existing project', team: '#1' }, 'Linear already has a project named existing project.'],
  ]) {
    const items = item.team === '#1' ? [{ resource: 'team', name: 'Brand new team', key: 'BNT' }, item] : [item];
    await assert.rejects(ctx.ask('Dup', items), error => error.status === 422 && error.message === message);
  }
  assert.equal((await ctx.hub.thread(ctx.leadId)).cards.length, beforeCount);
});

test('2. card.js refuses linear_create from any agent and via CLI', async t => {
  const ctx = await setupLead(t);
  const sample = { why: 'Need label', workspace: 'Workspace', items: [{ resource: 'label', name: 'Ops' }] };
  for (const role of [undefined, 'lead', 'sub-lead', 'worker', 'mapper', 'designer']) {
    const res = validate('linear_create', sample, role);
    assert.equal(res.ok, false);
    assert.match(res.reason, /may not post linear_create/);
  }
  const dir = await makeTemp('card-cli-');
  const file = path.join(dir, 'card.json');
  await fs.writeFile(file, JSON.stringify({ kind: 'linear_create', ...sample }));
  await assert.rejects(
    execFileAsync(process.execPath, [path.join(__dirname, '../app/card.js'), 'linear_create', file]),
    error => error.code !== 0 && /may not post linear_create/.test(error.stderr),
  );
  await assert.rejects(
    ctx.hub.acceptCard({ thread_id: ctx.leadId, session: 'wc-pl-lead', kind: 'linear_create', ...sample }),
    error => error.status === 422 && /doesn't post linear_create/.test(error.message),
  );
  await thread(ctx, 'ordinary', { sessions: [{ name: 'ord-lead', role: 'lead', live: true, queue: [] }] });
  await assert.rejects(
    ctx.hub.acceptCard({ thread_id: 'ordinary', session: 'ord-lead', kind: 'linear_create', ...sample }),
    error => error.status === 422 && /may not post linear_create/.test(error.message),
  );
});

test('3. press create saves once with no network call, runs sequentially, saves each before next, and sends summary', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Set up workflow.', [
    { resource: 'team', name: 'Platform', key: 'PLAT' },
    { resource: 'label', name: 'Shipping', team: '#1' },
    { resource: 'state', name: 'Ready for review', team: '#1', type: 'started', color: '#22c55e' },
  ]);
  const holdTeam = ctx.fake.hold('CreateTeam');
  const holdLabel = ctx.fake.hold('CreateLabel');
  ctx.fake.fail('CreateWorkflowState', { code: 'FORBIDDEN' });

  let saves = 0;
  const origSave = ctx.hub.save.bind(ctx.hub);
  ctx.hub.save = async (...args) => { saves++; return origSave(...args); };
  const reqBefore = ctx.fake.allRequests().length;
  const pressed = await ctx.press(id, 'create');
  assert.equal(pressed.status, 202);
  assert.equal(saves, 1);
  assert.equal(ctx.fake.allRequests().length, reqBefore);
  ctx.hub.save = origSave;

  // Strictly sequential: while team is held, label has not been sent.
  await deadline(holdTeam.waitUntilHeld, 'team held');
  assert.equal(ctx.fake.requests('CreateLabel').length, 0);
  holdTeam.release();

  // After team settles, its result is saved before label is sent.
  await deadline(holdLabel.waitUntilHeld, 'label held');
  const mid = await ctx.getCard(id);
  assert.equal(mid.results[0]?.status, 'created');
  assert.equal(mid.results[1], undefined);
  holdLabel.release();

  const finished = await ctx.driveCard(id);
  assert.deepEqual(finished.results.map(r => r.status), ['created', 'created', 'refused']);
  const teamId = finished.items[0].id;
  assert.equal(ctx.fake.requests('CreateLabel')[0].body.variables.input.teamId, teamId);
  assert.equal(ctx.fake.requests('CreateWorkflowState')[0].body.variables.input.teamId, teamId);
  const scope = await ctx.hub.linear.projectView({ machine: 'hub', path: '/project' });
  assert.ok(scope);
  const ctxLinear = await ctx.hub.linearSetup.context({ machine: 'hub', project: '/project' });
  for (let i = 0; i < 3; i++) assert.equal(ctxLinear.linear.writes.get(`linear-card:${id}:${i}`)?.status, 'settled');

  const msg = (await ctx.hub.thread(ctx.leadId)).sessions[0].queue.at(-1).text;
  assert.equal(
    msg.split('\n')[0],
    `[card ${id}] Linear: 2 created, 1 not created`,
  );
  assert.match(msg, /- Platform: Created/);
  assert.match(msg, /- Shipping: Created/);
  assert.match(msg, /- Ready for review: Not created — Linear refused the workflow state\. Ask a workspace admin or Platform team owner to create Ready for review as a state of type started, or give you permission to create workflow states for Platform\./);
  assert.equal(msg.includes(teamId), false);
  for (const item of finished.items) assert.equal(msg.includes(item.id), false);
});

test('4. pressing again changes nothing', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('One label', [{ resource: 'label', name: 'Ops' }]);
  assert.equal((await ctx.press(id, 'create')).status, 202);
  const before = await ctx.getCard(id);
  const queueBefore = structuredClone((await ctx.hub.thread(ctx.leadId)).sessions[0].queue);
  const repeat = await ctx.press(id, "don't create");
  assert.equal(repeat.status, 422);
  assert.equal(repeat.body.error, 'card is already answered');
  assert.deepEqual(await ctx.getCard(id), before);
  assert.deepEqual((await ctx.hub.thread(ctx.leadId)).sessions[0].queue, queueBefore);
  await ctx.driveCard(id);
});

test("5. don't create sets finished_at, ticks send nothing, and notifies the lead", async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Skip this', [{ resource: 'label', name: 'Nope' }]);
  const pressed = await ctx.press(id, "don't create");
  assert.equal(pressed.status, 202);
  const card = await ctx.getCard(id);
  assert.ok(card.finished_at);
  assert.equal(card.approved, null);
  assert.equal((await ctx.hub.thread(ctx.leadId)).sessions[0].queue.at(-1).text, `[card ${id}] picked: don't create`);
  await ctx.hub.linearSetup.creations.tick();
  ctx.hub.linear.tick();
  await ctx.hub.linearSetup.creations.tick();
  assert.equal(ctx.fake.requests('CreateLabel').length, 0);
  const before = structuredClone(await ctx.hub.thread(ctx.leadId));
  await ctx.press(id, "don't create");
  assert.deepEqual(await ctx.hub.thread(ctx.leadId), before);
  assert.equal(before.sessions[0].queue.filter(entry => entry.text === `[card ${id}] picked: don't create`).length, 1);
});

test('6. partial result: refused team marks #n items with parent sentence while unrelated items succeed', async t => {
  const ctx = await setupLead(t);
  ctx.fake.fail('CreateTeam', { code: 'FORBIDDEN' });
  const { id } = await ctx.ask('Mixed batch', [
    { resource: 'team', name: 'Platform', key: 'PLAT' },
    { resource: 'label', name: 'Ops', team: '#1' },
    { resource: 'state', name: 'Review', team: '#1', type: 'started', color: '#22c55e' },
    { resource: 'label', name: 'Global' },
  ]);
  await ctx.press(id, 'create');
  const finished = await ctx.driveCard(id);
  assert.deepEqual(finished.results.map(r => r.status), ['refused', 'refused', 'refused', 'created']);
  assert.equal(finished.results[1].text, 'Not created, because Platform was not created.');
  assert.equal(finished.results[2].text, 'Not created, because Platform was not created.');
  assert.equal(finished.results[3].text, 'Created.');
  assert.equal(ctx.fake.requests('CreateLabel').length, 1);
  assert.equal(ctx.fake.requests('CreateWorkflowState').length, 0);
  const summary = (await ctx.hub.thread(ctx.leadId)).sessions[0].queue.at(-1).text;
  assert.equal(summary.split('\n')[0], `[card ${id}] Linear: 1 created, 3 not created`);
});

test('7. existing item settles as Already there and #n children use its real id', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Existing team later', [
    { resource: 'team', name: 'Platform', key: 'PLAT' },
    { resource: 'label', name: 'Ops', team: '#1' },
  ]);
  ctx.fake.data.teams.push({ id: 'real-platform-id', name: 'Platform', key: 'PLAT' });
  await ctx.press(id, 'create');
  const finished = await ctx.driveCard(id);
  assert.equal(finished.results[0].status, 'already');
  assert.equal(finished.results[0].text, 'Already there.');
  assert.equal(finished.results[1].status, 'created');
  assert.equal(ctx.fake.requests('CreateTeam').length, 0);
  assert.equal(ctx.fake.requests('CreateLabel')[0].body.variables.input.teamId, 'real-platform-id');
});

test('8. hub restart while an item is being sent leaves one record and finishes the card', async t => {
  const ctx = await setupLead(t, { outageWorkspace: true });
  const { id } = await ctx.ask('Restart test', [{ resource: 'label', name: 'Survives' }]);
  const held = ctx.fake.holdAfterApplying('CreateLabel');
  ctx.fake.dropReplyAfterApplying('CreateLabel');
  await ctx.press(id, 'create');
  await deadline(held.waitUntilHeld, 'CreateLabel applied and held');
  await restart(t, ctx, held);
  ctx.hub.deliver = async () => {};
  const end = Date.now() + 5000;
  let card;
  while (Date.now() < end) {
    ctx.hub.linear.tick();
    await ctx.hub.linearSetup.creations.tick();
    card = (await ctx.hub.thread(ctx.leadId)).cards.find(item => item.id === id);
    if (card.finished_at) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.ok(card.finished_at);
  assert.equal(card.results[0].status, 'created');
  assert.equal(ctx.fake.data.labels.filter(label => label.name === 'Survives').length, 1);
});

test('9. disconnect mid-card finishes with workspace sentence (may exist only on sending item); offline retries', async t => {
  const ctx = await setupLead(t, { outageWorkspace: true });
  const { id } = await ctx.ask('Outage and disconnect', [
    { resource: 'team', name: 'First', key: 'FST' },
    { resource: 'label', name: 'Second' },
    { resource: 'label', name: 'Third' },
  ]);
  const holdFirst = ctx.fake.hold('CreateTeam');
  const holdSecond = ctx.fake.hold('CreateLabel');
  await ctx.press(id, 'create');
  await deadline(holdFirst.waitUntilHeld, 'first team held');
  // Offline while sending keeps the card unfinished and retries on tick.
  ctx.fake.outage(true);
  holdFirst.release();
  await ctx.hub.linearSetup.creations.tick();
  assert.equal((await ctx.getCard(id)).finished_at, null);
  ctx.fake.outage(false);
  ctx.advance(6000);
  const afterFirst = await ctx.driveCard(id, card => Boolean(card.results[0]));
  assert.equal(afterFirst.results[0].status, 'created');

  // Disconnect Linear while the second label is being sent.
  await deadline(holdSecond.waitUntilHeld, 'second label held');
  await ctx.disconnect();
  holdSecond.release();
  const finished = await ctx.driveCard(id);
  assert.equal(finished.results[0].status, 'created');
  assert.equal(finished.results[1].text, 'The Linear workspace changed before this finished. It may exist in the old workspace.');
  assert.equal(finished.results[1].may_exist, true);
  assert.equal(finished.results[2].text, 'The Linear workspace changed before this finished.');
  assert.equal(finished.results[2].may_exist, undefined);
});

test('10. another workspace before the press gives the exact 409', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Old workspace', [{ resource: 'label', name: 'Old' }]);
  const other = ctx.fake.workspace({ id: 'ws-other', name: 'Other', urlKey: 'other', clientId: 'other-client', person: { id: 'p2', name: 'Other Person' } });
  ctx.fake.approveIn(other);
  const auth = await ctx.signin('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'other-client', from: 'workspace', waiting: 0 });
  const redirect = new URL((await fetch(auth.url, { redirect: 'manual' })).headers.get('location'));
  await ctx.signin('return', { state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') });
  for (const value of ['create', "don't create"]) {
    const res = await ctx.press(id, value);
    assert.equal(res.status, 409);
    assert.equal(res.body.error, 'This project now uses another Linear workspace. Ask your project lead again.');
  }
  assert.equal((await ctx.getCard(id)).answered, false);
  assert.equal((await ctx.getCard(id)).approved, null);
});

test('11. assistant and project lead presses are 403 that needs you', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Needs human', [{ resource: 'label', name: 'Human' }]);
  await assert.rejects(
    ctx.hub.press(ctx.leadId, id, { action: 'picked', value: 'create' }, 'assistant'),
    error => error.status === 403 && error.message === 'that needs you',
  );
  await thread(ctx, 'target-thread', { cards: [{ id: 'tc-1', kind: 'linear_create', answered: false }] });
  await assert.rejects(
    leadDispatch(ctx.hub, { calling_session: 'wc-pl-lead', action: 'press', thread: 'target-thread', card: 'tc-1', press_action: 'picked', value: 'create' }, 'hub'),
    error => error.status === 403 && error.message === 'that needs you',
  );
});

test('12. lead can retract an unanswered card but not an answered one', async t => {
  const ctx = await setupLead(t);
  const open = await ctx.ask('Open card', [{ resource: 'label', name: 'Temp' }]);
  await ctx.hub.acceptCard({ thread_id: ctx.leadId, session: 'wc-pl-lead', kind: 'retract', card: open.id, note: 'No longer needed' });
  assert.ok((await ctx.getCard(open.id)).retracted_at);
  assert.equal((await ctx.press(open.id, 'create')).status, 422);

  const answered = await ctx.ask('Answered card', [{ resource: 'label', name: 'Keep' }]);
  assert.equal((await ctx.press(answered.id, "don't create")).status, 202);
  await assert.rejects(
    ctx.hub.acceptCard({ thread_id: ctx.leadId, session: 'wc-pl-lead', kind: 'retract', card: answered.id, note: 'Too late' }),
    error => error.status === 422 && error.message === 'card is already answered',
  );
});

test('kind lists and linear_setup queue exclusions', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Check lists', [{ resource: 'label', name: 'Listed' }]);
  const lead = await ctx.hub.thread(ctx.leadId);
  assert.equal(collectNeeds(lead).find(item => item.card_id === id)?.title, 'Create in Linear?');
  const compact = projectChat({ thread: lead, cards: lead.cards, items: [], asides: [], taken_back: [], documents: [], queued: [], pinned: [] }, normalizeQuery(new URLSearchParams({ compact: '1' })));
  assert.ok(compact.active.includes(id));
  assert.ok(compact.page.rows.some(row => row.card_id === id));

  // Idle lead reminder ignores a thread while linear_create is open, and fires once it is answered.
  const quiet = require('../app/quiet');
  const leadWithProgress = await ctx.hub.thread(ctx.leadId);
  const idleAt = new Date(ctx.hub.now() - 1000).toISOString();
  leadWithProgress.pinned = { progress: { stage: 'build', done: 0, total: 1 } };
  leadWithProgress.sessions[0]._idle_check_at = idleAt;
  await ctx.hub.save(leadWithProgress);
  await quiet.checkQuiet(ctx.hub);
  assert.equal((await ctx.hub.thread(ctx.leadId)).sessions[0].queue.length, 0);
  assert.equal((await ctx.hub.thread(ctx.leadId)).sessions[0]._idle_check_at, idleAt);
  const answeredLead = await ctx.hub.thread(ctx.leadId);
  answeredLead.cards.find(card => card.id === id).answered = true;
  await ctx.hub.save(answeredLead);
  await quiet.checkQuiet(ctx.hub);
  assert.equal((await ctx.hub.thread(ctx.leadId)).sessions[0].queue.length, 1);

  // threads.js:685 excludes linear_setup queue messages on special threads.
  const filtered = filterLeadQueueItems({ project_lead: true }, [
    { source: 'user', linear_setup: true, text: 'setup' },
    { source: 'user', text: 'real user message' },
  ]);
  assert.deepEqual(filtered.map(item => item.text), ['real user message']);

  // cards.js:705 and :709 exclude linear_setup entries from the user-chat check when posting a follow-up stub.
  for (const place of ['sent', 'queues']) {
    for (const [label, entry, shouldFail] of [
      ['setup', { source: 'user', linear_setup: true, text: 'setup' }, false],
      ['chat', { source: 'user', text: 'real chat' }, true],
    ]) {
      const tId = `stub-host-${place}-${label}`;
      const leadSession = { name: `lead-${tId}`, role: 'lead', live: true, ready: true, queue: [] };
      const host = {
        id: tId, machine: 'hub', project: '/project', slug: 's', cli: 'codex',
        sessions: [leadSession], cards: [], pinned: {},
        sent: place === 'sent' ? [entry] : [],
        queues: place === 'queues' ? { [leadSession.name]: [entry] } : {},
        follow_through: [],
      };
      await ctx.hub.save(host);
      const postStub = () => acceptCard(ctx.hub, { thread_id: tId, session: leadSession.name, kind: 'stub', title: 'New', summary: 'Later', depends_on_parent: false });
      if (shouldFail) {
        await assert.rejects(postStub(), error => error.status === 422 && /linked affirmative decision/.test(error.message));
      } else {
        assert.equal((await postStub()).kind, 'stub');
      }
    }
  }
  await until(() => true);
});

test('threads, thread, and thread-overview strip internal Linear ids and setup fields for both readers', async t => {
  const ctx = await setupLead(t);
  await settings.update(ctx.hub, value => { value.assistant = 'on'; });
  const assistantThread = await thread(ctx, 'assistant-reader', {
    assistant: true,
    sessions: [{ name: 'wc-asst-lead', role: 'lead', live: true, ready: true, status: 'ready', turn_ended: true, machine: 'hub', queue: [] }],
  });
  const sensitiveCreate = {
    id: 'lc-redact',
    kind: 'linear_create',
    system: false,
    answered: false,
    why: 'Match board labels.',
    workspace: 'Acme',
    workspace_id: 'secret-ws-id',
    person_id: 'secret-person-id',
    team: 'Alpha',
    approved: { workspace_id: 'secret-ws-id', person_id: 'secret-person-id', at: '2026-12-31T12:00:00.000Z' },
    sending: 0,
    items: [{ id: 'secret-item-id', resource: 'label', name: 'Ops', team: '#1', team_ref: 0, team_id: 'secret-team-id', team_ids: ['secret-team-id'], color: '#112233' }],
    results: [{ status: 'refused', kind: 'not-allowed', text: 'Ask an admin to create Ops.', real_id: 'secret-real-id', at: '2026-12-31T12:00:00.000Z' }],
    finished_at: null,
  };
  const sensitiveNotice = {
    id: 'ns-redact',
    kind: 'needs',
    reason: 'linear_setup',
    system: true,
    answered: false,
    title: 'Your board is ready to move to Linear',
    body: 'Review 3 suggestions.',
    setup_job: 'secret-job-id',
    setup_state: 'comparing-stopped',
    setup_active: true,
  };
  // Neither reader exposes the project lead thread itself.
  const leadHolder = await ctx.hub.thread(ctx.leadId);
  leadHolder.cards.push(structuredClone(sensitiveCreate), structuredClone(sensitiveNotice));
  await ctx.hub.save(leadHolder);

  const visible = await thread(ctx, 'visible-cards', {
    cards: [structuredClone(sensitiveCreate), structuredClone(sensitiveNotice)],
    sessions: [{ name: 'wc-vis-lead', role: 'lead', live: true, ready: true, status: 'ready', machine: 'hub', queue: [] }],
  });

  const forbiddenKeys = new Set(['setup_job', 'setup_state', 'setup_active', 'workspace_id', 'person_id', 'approved', 'sending', 'team_id', 'team_ids', 'real_id', 'team_ref']);
  const forbiddenValues = new Set(['secret-ws-id', 'secret-person-id', 'secret-item-id', 'secret-team-id', 'secret-real-id', 'secret-job-id', 'comparing-stopped']);
  const walkClean = (label, data) => {
    const stack = [data];
    while (stack.length) {
      const value = stack.pop();
      if (typeof value === 'string') assert.equal(forbiddenValues.has(value), false, `${label} leaked value ${value}`);
      if (!value || typeof value !== 'object') continue;
      if (Array.isArray(value)) { for (const entry of value) stack.push(entry); continue; }
      for (const [key, entry] of Object.entries(value)) {
        assert.equal(forbiddenKeys.has(key), false, `${label} leaked key ${key}`);
        stack.push(entry);
      }
    }
  };

  const asstPolicy = { source: assistantThread, include: row => !require('../app/assistant').special(row), target: async () => {} };
  const asstReads = {
    threads: await assistantDispatch(ctx.hub, { calling_session: 'wc-asst-lead', action: 'threads' }),
    thread: await assistantDispatch(ctx.hub, { calling_session: 'wc-asst-lead', action: 'thread', thread: visible.id }),
    overview: await threadOverview(ctx.hub, { thread: visible.id }, asstPolicy),
  };
  const leadReads = {
    threads: await leadDispatch(ctx.hub, { calling_session: 'wc-pl-lead', action: 'threads' }, 'hub'),
    thread: await leadDispatch(ctx.hub, { calling_session: 'wc-pl-lead', action: 'thread', thread: visible.id }, 'hub'),
    overview: await leadDispatch(ctx.hub, { calling_session: 'wc-pl-lead', action: 'thread-overview', thread: visible.id }, 'hub'),
  };

  for (const [reader, reads] of [['assistant', asstReads], ['project-lead', leadReads]]) {
    assert.equal(reads.threads.threads.some(row => row.id === ctx.leadId), false, `${reader} listed project lead thread`);
    for (const [name, payload] of Object.entries(reads)) walkClean(`${reader}.${name}`, payload);
    const createCard = reads.thread.cards.find(card => card.id === 'lc-redact');
    const noticeCard = reads.thread.cards.find(card => card.id === 'ns-redact');
    assert.equal(createCard.why, 'Match board labels.');
    assert.equal(createCard.workspace, 'Acme');
    assert.equal(createCard.team, 'Alpha');
    assert.equal(createCard.items[0].name, 'Ops');
    assert.equal(createCard.results[0].text, 'Ask an admin to create Ops.');
    assert.equal(noticeCard.title, 'Your board is ready to move to Linear');
    assert.equal(noticeCard.body, 'Review 3 suggestions.');
    assert.equal(noticeCard.reason, 'linear_setup');
    assert.ok(reads.overview.cards.some(card => card.id === 'lc-redact'));
    assert.ok(reads.overview.cards.some(card => card.id === 'ns-redact'));
  }

  await assert.rejects(assistantDispatch(ctx.hub, { calling_session: 'wc-asst-lead', action: 'thread', thread: ctx.leadId }), { status: 403 });
  await assert.rejects(leadDispatch(ctx.hub, { calling_session: 'wc-pl-lead', action: 'thread', thread: ctx.leadId }, 'hub'), { status: 403 });
  await assert.rejects(leadDispatch(ctx.hub, { calling_session: 'wc-pl-lead', action: 'thread-overview', thread: ctx.leadId }, 'hub'), { status: 403 });
});

test('stopped lead while card sends still finishes and delivers summary once to next started lead', async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const ctx = await setup(t, { machine });
  await idea(ctx, 'seed-project');
  await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' });
  const ensured = await appRoute(ctx, 'POST', 'project-leads', { machine: 'hub', path: '/project' });
  assert.equal(ensured.status, 200);
  const leadId = ensured.body.thread;
  const started = await appRoute(ctx, 'POST', `threads/${leadId}/messages`, { text: 'Start project lead' });
  assert.equal(started.status, 202);
  const oldLead = (await ctx.hub.thread(leadId)).sessions.find(s => s.role === 'lead' && s.live);
  assert.ok(oldLead);

  const posted = await leadDispatch(ctx.hub, {
    calling_session: oldLead.name,
    action: 'linear-create-ask',
    why: 'Add label',
    items: [{ resource: 'label', name: 'Urgent' }],
  }, 'hub');
  const hold = ctx.fake.hold('CreateLabel');
  assert.equal((await appRoute(ctx, 'POST', `threads/${leadId}/cards/${posted.id}/press`, { action: 'picked', value: 'create' })).status, 202);
  await ctx.hub.linearSetup.creations.tick();
  await deadline(hold.waitUntilHeld, 'CreateLabel held');

  const dying = machine.sessions.get(oldLead.name);
  dying.status = 'stopped';
  dying.running = false;
  await require('../app/sessions').pollDead(ctx.hub);
  assert.equal((await ctx.hub.thread(leadId)).sessions.some(s => s.role === 'lead' && s.live), false);

  hold.release();
  await until(async () => {
    ctx.hub.linear.tick();
    await ctx.hub.linearSetup.creations.tick();
    const card = (await ctx.hub.thread(leadId)).cards.find(item => item.id === posted.id);
    return Boolean(card?.finished_at);
  });
  const finished = (await ctx.hub.thread(leadId)).cards.find(item => item.id === posted.id);
  assert.equal(finished.results[0].status, 'created');

  const summaryHeader = `[card ${posted.id}] Linear: 1 created`;
  const summarySubmits = session => machine.calls.filter(call =>
    call.path.endsWith('/submit')
    && (!session || call.path === `/v1/sessions/${encodeURIComponent(session)}/submit` || call.path === `/v1/lead-input/${encodeURIComponent(session)}/submit`)
    && call.body?.text?.includes(summaryHeader));
  assert.equal(summarySubmits().length, 0);

  const restarted = await appRoute(ctx, 'POST', `threads/${leadId}/restart`, {});
  assert.equal(restarted.status, 201);
  const nextLead = (await ctx.hub.thread(leadId)).sessions.find(s => s.role === 'lead' && s.live);
  assert.ok(nextLead && nextLead.name !== oldLead.name);

  await require('../app/sessions').event(ctx.hub, { thread_id: leadId, session: nextLead.name, type: 'turn-ended' });
  await until(() => summarySubmits(nextLead.name).length === 1);
  assert.equal(summarySubmits().length, 1);

  await ctx.hub.linearSetup.creations.tick();
  await require('../app/sessions').event(ctx.hub, { thread_id: leadId, session: nextLead.name, type: 'turn-ended' });
  assert.equal(summarySubmits().length, 1);
  assert.equal(summarySubmits(nextLead.name).length, 1);
});

test("decline after the lead ends is saved and delivered once to its successor", async t => {
  const machine = await require('./helpers/app-machine').startMachine();
  t.after(() => machine.stop());
  const ctx = await setup(t, { machine });
  await idea(ctx, 'seed-project');
  await appRoute(ctx, 'PUT', 'settings/preferences', { project_leads: 'on' });
  const ensured = await appRoute(ctx, 'POST', 'project-leads', { machine: 'hub', path: '/project' });
  const leadId = ensured.body.thread;
  await appRoute(ctx, 'POST', `threads/${leadId}/messages`, { text: 'Start project lead' });
  const oldLead = (await ctx.hub.thread(leadId)).sessions.find(s => s.role === 'lead' && s.live);
  const posted = await leadDispatch(ctx.hub, { calling_session: oldLead.name, action: 'linear-create-ask',
    why: 'Add label', items: [{ resource: 'label', name: 'Declined' }] }, 'hub');
  const dying = machine.sessions.get(oldLead.name);
  dying.status = 'stopped'; dying.running = false;
  await require('../app/sessions').pollDead(ctx.hub);
  const pressed = await appRoute(ctx, 'POST', `threads/${leadId}/cards/${posted.id}/press`, { action: 'picked', value: "don't create" });
  assert.equal(pressed.status, 202);
  const card = (await ctx.hub.thread(leadId)).cards.find(item => item.id === posted.id);
  assert.equal(card.answered, true); assert.ok(card.finished_at); assert.equal(card.approved, null);
  await ctx.hub.linearSetup.creations.tick(); ctx.hub.linear.tick(); await ctx.hub.linearSetup.creations.tick();
  assert.equal(ctx.fake.requests('CreateLabel').length, 0);
  const text = `[card ${posted.id}] picked: don't create`;
  const submits = () => machine.calls.filter(call => call.path.endsWith('/submit') && call.body?.text?.includes(text));
  assert.equal(submits().length, 0);
  assert.equal((await appRoute(ctx, 'POST', `threads/${leadId}/restart`, {})).status, 201);
  const next = (await ctx.hub.thread(leadId)).sessions.find(s => s.role === 'lead' && s.live);
  await require('../app/sessions').event(ctx.hub, { thread_id: leadId, session: next.name, type: 'turn-ended' });
  await until(() => submits().length === 1);
  await ctx.hub.linearSetup.creations.tick();
  await require('../app/sessions').event(ctx.hub, { thread_id: leadId, session: next.name, type: 'turn-ended' });
  assert.equal(submits().length, 1);
});

test('failing card on one project lead does not stop another project lead card', async t => {
  const ctx = await setupLead(t);
  const first = await ctx.ask('First label', [{ resource: 'label', name: 'First' }]);
  const secondLead = await thread(ctx, 'project-lead-other', {
    project_lead: true,
    title: 'Other project lead',
    project: '/project',
    sessions: [{ name: 'wc-other-lead', role: 'lead', live: true, ready: true, status: 'ready', turn_ended: true, machine: 'hub', worktree: '/test/project-lead-project-lead-other', queue: [] }],
  });
  const second = await leadDispatch(ctx.hub, {
    calling_session: 'wc-other-lead', action: 'linear-create-ask', why: 'Second label', items: [{ resource: 'label', name: 'Second' }],
  }, 'hub');
  const origError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  t.after(() => { console.error = origError; });
  // Save /removed-project before either Create is pressed so setImmediate's kick cannot finish
  // the first card before the project changes. Unapproved presses still resolve the original
  // project context so approval succeeds; once approved, runner ticks throw.
  const origContext = ctx.hub.linearSetup.context.bind(ctx.hub.linearSetup);
  ctx.hub.linearSetup.context = async scope => {
    if (scope.project === '/removed-project') {
      const firstCard = (await ctx.hub.thread(ctx.leadId)).cards.find(card => card.id === first.id);
      if (firstCard?.approved) throw new Error('unknown project /removed-project');
      return origContext({ machine: 'hub', project: '/project' });
    }
    return origContext(scope);
  };
  const firstThread = await ctx.hub.thread(ctx.leadId);
  firstThread.project = '/removed-project';
  await ctx.hub.save(firstThread);
  assert.equal((await ctx.press(first.id, 'create')).status, 202);
  assert.equal((await appRoute(ctx, 'POST', `threads/${secondLead.id}/cards/${second.id}/press`, { action: 'picked', value: 'create' })).status, 202);
  let otherCard;
  await until(async () => {
    ctx.hub.linear.tick();
    await ctx.hub.linearSetup.creations.tick();
    otherCard = (await ctx.hub.thread(secondLead.id)).cards.find(card => card.id === second.id);
    return Boolean(otherCard.finished_at && logged.some(line => line.startsWith('linear creation card:')));
  });
  assert.ok(otherCard?.finished_at);
  assert.equal(otherCard.results[0].status, 'created');
  assert.ok(logged.some(line => line.startsWith('linear creation card:')));
  assert.ok(!logged.some(line => line.includes('/removed-project')));
});

test('board store failure while saving created label retries next tick without duplicate label', async t => {
  const ctx = await setupLead(t);
  const posted = await ctx.ask('Add board label', [{ resource: 'label', name: 'Boarded' }]);
  assert.equal((await ctx.press(posted.id, 'create')).status, 202);
  const origAddLabel = ctx.hub.linearBoard.addLabel.bind(ctx.hub.linearBoard);
  let failAdd = true;
  let failedOnce = false;
  ctx.hub.linearBoard.addLabel = async (...args) => {
    if (failAdd) { failedOnce = true; throw new Error('transient board store failure'); }
    return origAddLabel(...args);
  };
  const origError = console.error;
  console.error = () => {};
  try {
    await until(async () => {
      ctx.hub.linear.tick();
      await ctx.hub.linearSetup.creations.tick();
      return ctx.fake.data.labels.some(label => label.name === 'Boarded') && failedOnce;
    });
  } finally { console.error = origError; }
  const afterFail = await ctx.getCard(posted.id);
  assert.equal(afterFail.results.length, 0);
  assert.equal(afterFail.finished_at, null);
  failAdd = false;
  const finished = await ctx.driveCard(posted.id);
  assert.equal(finished.results[0].status, 'created');
  assert.equal(ctx.fake.data.labels.filter(label => label.name === 'Boarded').length, 1);
  const project = await ctx.hub.linearBoard.project({ machine: 'hub', project: '/project' });
  const entry = await ctx.hub.linearBoard.store.get(project.key);
  assert.ok(entry.labels.some(label => label.name === 'Boarded'));
});

test('expired sending receipt uses one id lookup and retries a failed lookup', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Recover a label', [{ resource: 'label', name: 'Recovered' }]);
  const original = ctx.hub.linearBoard.addLabel.bind(ctx.hub.linearBoard);
  let failed = false;
  ctx.hub.linearBoard.addLabel = async () => { failed = true; throw new Error('store unavailable'); };
  const originalError = console.error;
  console.error = () => {};
  try {
    await ctx.press(id, 'create');
    await until(async () => { ctx.hub.linear.tick(); await ctx.hub.linearSetup.creations.tick(); return failed; });
  } finally { console.error = originalError; }
  const before = await ctx.getCard(id);
  assert.equal(before.sending, 0);
  assert.equal(before.results.length, 0);
  ctx.hub.linearBoard.addLabel = original;
  ctx.advance(31 * 86400000);
  const workspace = ctx.hub.linear.items.get('workspace'), tokens = ctx.fake.grant();
  await workspace.signin.save({ ...workspace.signin.record, ...tokens, expires_at: ctx.hub.now() + tokens.expires_in * 1000 });
  const matchesId = variables => variables.filter?.id?.eq === before.items[0].id;
  const lookups = () => ctx.fake.requests('Labels').filter(call => matchesId(call.body.variables));
  const startCalls = lookups().length;
  ctx.fake.fail('Labels', { status: 503, times: 10000, match: matchesId });
  await ctx.hub.linearSetup.creations.tick();
  const pending = await ctx.getCard(id);
  assert.equal(pending.results.length, 0);
  assert.equal(pending.finished_at, null);
  assert.equal(ctx.fake.requests('CreateLabel').length, 1);
  const failedLookups = lookups().length;
  assert.ok(failedLookups > startCalls);
  ctx.fake.fail('Labels', { times: 0 });
  ctx.advance(60000);
  const finished = await ctx.driveCard(id);
  assert.equal(finished.results[0].status, 'created');
  assert.equal(lookups().length, failedLookups + 1);
  assert.equal(ctx.fake.requests('CreateLabel').length, 1);
});

test('linear_create work index tracks approved cards, clears on finish, and survives hub restart', async t => {
  const ctx = await setupLead(t);
  assert.equal(ctx.hub.threadWork.has('linear_create', ctx.leadId), false);
  const posted = await ctx.ask('Track index', [
    { resource: 'label', name: 'Indexed' },
    { resource: 'team', name: 'Indexed Team', key: 'IDXT' },
  ]);
  assert.equal(ctx.hub.threadWork.has('linear_create', ctx.leadId), false);
  const hold = ctx.fake.hold('CreateLabel');
  assert.equal((await ctx.press(posted.id, 'create')).status, 202);
  assert.equal(ctx.hub.threadWork.has('linear_create', ctx.leadId), true);
  await ctx.hub.linearSetup.creations.tick();
  await deadline(hold.waitUntilHeld, 'CreateLabel held');
  const holdTeam = ctx.fake.hold('CreateTeam');
  await restart(t, ctx, hold);
  const ids = await ctx.hub.threadWork.candidateIds(ctx.hub, 'linear_create');
  assert.deepEqual(ids, [ctx.leadId]);
  holdTeam.release();
  await ctx.driveCard(posted.id);
  assert.equal(ctx.hub.threadWork.has('linear_create', ctx.leadId), false);
});

test('pressing a creation card with an unexpected value is 400 and creates nothing', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Bad press value', [{ resource: 'label', name: 'Untouched' }]);
  const res = await ctx.press(id, 'maybe');
  assert.equal(res.status, 400);
  const card = await ctx.getCard(id);
  assert.equal(card.answered, false);
  assert.equal(card.approved, null);
  assert.equal(ctx.fake.requests('CreateLabel').length, 0);
});

test('refused label lookup lets an independent team be created', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Set up resources', [{ resource: 'label', name: 'Queue label' }, { resource: 'team', name: 'Independent', key: 'IND' }]);
  ctx.fake.fail('Labels', { code: 'FORBIDDEN', times: 100 });
  assert.equal((await ctx.press(id, 'create')).status, 202);
  const finished = await ctx.driveCard(id);
  assert.deepEqual(finished.results.map(row => row.status), ['refused', 'created']);
  assert.equal(finished.results[0].kind, 'not-allowed');
  assert.equal(finished.results[0].text, 'Linear refused Queue label. Ask a workspace admin to give you permission to create labels.');
  assert.equal(ctx.fake.requests('CreateLabel').length, 0);
  assert.equal(ctx.fake.requests('CreateTeam').length, 1);
});

test('refused team lookup fails its dependent state without sending either', async t => {
  const ctx = await setupLead(t);
  const { id } = await ctx.ask('Set up workflow', [{ resource: 'team', name: 'Platform', key: 'PLAT' }, { resource: 'state', name: 'Review', team: '#1', type: 'started' }]);
  ctx.fake.fail('Teams', { code: 'FORBIDDEN', times: 100 });
  assert.equal((await ctx.press(id, 'create')).status, 202);
  const finished = await ctx.driveCard(id);
  assert.deepEqual(finished.results.map(row => row.kind), ['not-allowed', 'parent-failed']);
  assert.equal(finished.results[1].text, 'Not created, because Platform was not created.');
  assert.equal(ctx.fake.requests('CreateTeam').length, 0);
  assert.equal(ctx.fake.requests('CreateWorkflowState').length, 0);
});
