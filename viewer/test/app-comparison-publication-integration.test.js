'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs/promises');
const { setup, close, thread, api, machinePost } = require('./helpers/app');
const { Hub } = require('../app/hub');
const { closeHttpServer } = require('../../test-support/http-teardown');

test('authenticated comparison survives ended sharing session and existing Archive keeps the stored owner', { timeout: 30000 }, async t => {
  const ctx = await setup();
  const proofs = new Map();
  let archiveInput;
  let blockedInput;
  let releaseProof;
  let arrived;
  const waiting = new Promise(resolve => { arrived = resolve; });
  let observePublication;
  let releaseAcknowledgement;
  const committed = new Promise(resolve => { observePublication = resolve; });
  const holdAcknowledgement = new Promise(resolve => { releaseAcknowledgement = resolve; });
  const proxy = http.createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/fixture-hold-publication-acknowledgement') {
      let input = '';
      for await (const chunk of req) input += chunk;
      const result = await machinePost(ctx, '/machine/comparisons', JSON.parse(input));
      observePublication(result);
      await holdAcknowledgement;
      res.writeHead(result.status, { 'content-type': 'application/json' }).end(JSON.stringify(result.body));
      return;
    }
    if (req.method === 'POST' && ['/v1/comparisons/checkpoint', '/v1/archive'].includes(req.url)) {
      let chunks = '';
      for await (const chunk of req) chunks += chunk;
      const input = JSON.parse(chunks);
      assert.equal(req.headers['x-wheelchair-machine-secret'], ctx.machine.secret);
      if (req.url === '/v1/comparisons/checkpoint') {
        if (input.result_id === 'late-result') await new Promise(resolve => { releaseProof = resolve; blockedInput = input; arrived(); });
        const proof = proofs.get(input.result_id);
        res.writeHead(proof ? 200 : 403, { 'content-type': 'application/json' }).end(JSON.stringify(proof || { error: 'checkpoint proof refused' }));
        return;
      }
      archiveInput = input;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ stopped: [], committed: [], removed: [], kept: [], uploads_removed: true, kept_uploads: input.keep || [] }));
      return;
    }
    const upstream = http.request({ host: '127.0.0.1', port: ctx.machine.port, method: req.method, path: req.url, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  t.after(async () => { releaseProof?.(); releaseAcknowledgement(); await close(ctx); await closeHttpServer(proxy); });
  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: ctx.machine.secret } }));
  const made = await thread(ctx);
  const hub = new Hub({ stateDir: ctx.state });
  const saved = await hub.thread(made.id);
  const run = saved.local_run_id;
  const build = { run_id: run, approval_id: 'approved', mode: 'comparison' };
  saved.comparison_build = build;
  const sharer = { name: 'ended-builder', role: 'sub-lead', live: false, status: 'stopped', local_run_id: run, comparison_build: build };
  saved.sessions.push(sharer);
  saved.cards.push({ id: 'not-a-mockup', kind: 'message', text: 'Ordinary', at: new Date().toISOString() });
  const revision = 'a'.repeat(40);
  const file = '0-wc-comparison-build.png';
  const alternate = '0-wc-comparison-late.png';
  const privateSource = '/tmp/protected-screenshot-source.png';
  const results = [];
  const make = (id, file) => {
    const worker = { name: id + '-worker', role: 'worker', live: false, local_run_id: run, attempt_id: id, started_by: sharer.name, comparison_build: build, comparison_report: { task: 'T1', acceptance_id: id + '-accepted' } };
    saved.sessions.push(worker);
    const card = { kind: 'result', task: 'T1', outcome: 'done', report: 'report.md', summary: privateSource, commit: revision };
    results.push({ ...card, session: worker.name, thread_id: saved.id, delivery_id: id, comparison_result: { id, key: id + '-key', revision, report: { path: 'report.md' } } });
    const payload = { version: 1, thread_id: saved.id, local_run_id: run, checkpoint_id: id + '-checkpoint',
      result_id: id, sharing_session: sharer.name, shared_at: Date.now(), sequence: 1, order: 0,
      entries: [{ id: id + '-entry', screen: 'Overview', screenshot: { file, width: 390, height: 844 }, mockup: { member_id: 'not-a-mockup' } }] };
    proofs.set(id, { thread_id: saved.id, local_run_id: run, checkpoint_id: payload.checkpoint_id, result_id: id, sharing_session: sharer.name,
      cohort_id: worker.comparison_report.acceptance_id, report_ids: [id], scope: { thread_id: saved.id, local_run_id: run,
        reporter: worker.name, attempt: id, started_by: sharer.name, build, revision, ...worker.comparison_report }, sealed: JSON.stringify(payload) });
    return payload;
  };
  const payload = make('report-result', file), late = make('late-result', alternate);
  await hub.save(saved);
  for (const report of results) {
    const result = await machinePost(ctx, '/machine/cards', report);
    assert.equal(result.status, 202, JSON.stringify(result.body));
    assert.equal(result.body.id, report.delivery_id);
  }
  assert.equal((await machinePost(ctx, '/machine/cards', results[0])).status, 200);
  const route = '/machine/comparisons';
  const staged = await fetch(ctx.server.url + '/api/threads/' + made.id + '/files/' + file + '?token=' + ctx.server.token);
  assert.equal(staged.status, 404);
  let machineReceivedAcknowledgement = false;
  const publishedRequest = fetch('http://127.0.0.1:' + proxy.address().port + '/fixture-hold-publication-acknowledgement', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  }).then(async response => {
    machineReceivedAcknowledgement = true;
    return { status: response.status, body: await response.json() };
  });
  const added = await committed;
  assert.equal(added.status, 200, JSON.stringify(added.body));
  assert.equal(added.body.receipt.entries[0].built_status, 'available');
  assert.equal(added.body.receipt.entries[0].mockup_status, 'unavailable');
  const imageId = added.body.receipt.entries[0].screenshot_card_id;
  const posted = await hub.thread(made.id);
  assert.equal(posted.cards.find(c => c.id === imageId).session, sharer.name);
  assert.equal(posted.comparison_groups[0].byline, 'Build · T1');
  for (const suffix of ['', '?compact=1']) {
    const chat = await api(ctx, '/threads/' + made.id + '/chat' + suffix);
    assert.equal(chat.status, 200);
    assert.match(JSON.stringify(chat.body), new RegExp(imageId));
    assert.match(JSON.stringify(chat.body), /Build · T1/);
    assert.doesNotMatch(JSON.stringify(chat.body), /protected-screenshot-source|comparison_receipts|"session":"ended-builder"/);
  }
  for (const suffix of ['', '?view=list']) {
    const history = await api(ctx, '/threads' + suffix);
    assert.equal(history.status, 200);
    assert.doesNotMatch(JSON.stringify(history.body), /protected-screenshot-source|comparison_receipts|_comparison_results|"session":"ended-builder"/);
  }
  const concurrent = machinePost(ctx, route, late);
  await waiting;
  assert.equal(blockedInput.checkpoint_id, late.checkpoint_id);
  const archived = await api(ctx, '/threads/' + made.id + '/archive', { method: 'POST', body: {} });
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  assert.ok(JSON.stringify(archiveInput).includes(file), JSON.stringify(archiveInput));
  assert.ok(!JSON.stringify(archiveInput).includes(alternate), JSON.stringify(archiveInput));
  assert.equal(machineReceivedAcknowledgement, false);
  releaseAcknowledgement();
  assert.deepEqual(await publishedRequest, added);
  releaseProof();
  assert.equal((await concurrent).status, 409);
  assert.deepEqual((await machinePost(ctx, route, payload)).body, added.body);
  assert.equal((await machinePost(ctx, route, { ...payload, summary: 'Changed.' })).status, 409);
});

test('real machine and hub deliver the original stopped verifier capture after delayed intake', { timeout: 30000 }, async t => {
  const { setupRealMachine } = require('./helpers/real-machine');
  let stopping = false;
  const original = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
  const ctx = await setupRealMachine({ machineOptions: { tmpManagedGraceMs: 5 }, beforeViewerStart: async ({ state, instance: machine, project }) => {
    const { emptyThread } = require('../app/threads');
    const saved = emptyThread({ project, machine: 'hub' });
    const build = { run_id: saved.local_run_id, approval_id: 'approval', mode: 'comparison' };
    const revision = 'a'.repeat(40);
    const epoch = new Date().toISOString();
    const starter = { name: 'wc-capture-builder', attempt_id: 'builder', role: 'sub-lead', live: true, ready: false, status: 'ready', local_run_id: build.run_id, comparison_build: build, queue: [], created_at: epoch };
    const verifier = { name: 'wc-capture-reporter', attempt_id: 'reporter', role: 'verifier', cli: 'claude', live: true, local_run_id: build.run_id, started_by: starter.name, comparison_build: build,
      comparison_report: { round_id: 'round', slot: 1, slot_count: 1, pass: 2, revision } };
    saved.comparison_build = build;
    saved.sessions.push(starter, verifier);
    const child = { name: verifier.name, attempt_id: verifier.attempt_id, started_by: starter.name, machine: 'hub', revision };
    saved.comparison_rounds = [{ id: 'round', starter: starter.name, starter_attempt: starter.attempt_id, local_run_id: build.run_id, build, pass: 2, revision, slots: [{ slot: 1, children: [child] }] }];
    const hub = new Hub({ stateDir: state });
    await hub.save(saved);
    const common = { thread_id: saved.id, cli: 'claude', status: 'ready', created_at: epoch, worktree: project, comparison_launch: 'started' };
    const builderRecord = { ...starter, ...common, token: 'private-fixture-token', session_instance: 'builder-instance', comparison_instance: 'builder-marker' };
    machine.sessions[starter.name] = builderRecord;
    machine.sessions[verifier.name] = { ...verifier, ...common, session_instance: 'verifier-instance', started_by_instance: builderRecord.session_instance, comparison_instance: 'verifier-marker' };
    machine.liveTmux = () => new Set([starter.name, ...(!machine.sessions[verifier.name].stopped_at && !stopping ? [verifier.name] : [])]);
    machine.comparisonPaneMatches = record => machine.sessions[record.name]?.comparison_instance === record.comparison_instance;
    const screenshotDir = machine.tmpCleanup.ensureSessionDir(verifier.name);
    const screenshot = path.join(screenshotDir, 'exact.png');
    await fs.writeFile(screenshot, original);
    await machine.persistSessions();
    return { saved, verifier, builderRecord, screenshot, env: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } };
  } });
  t.after(() => ctx.close());
  const machine = ctx.instance;
  machine.config.hub_url = ctx.server.url;
  const { saved, verifier, builderRecord, screenshot } = ctx.seeded;
  const readThread = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', saved.id + '.json'), 'utf8'));
  const select = machine.comparison.verifierReport;
  machine.comparison.verifierReport = async () => { throw Object.assign(new Error('hold intake'), { status: 503 }); };
  const report = 'VERDICT: PASS\n<!-- wheelchair:comparison start -->\n' + JSON.stringify({ version: 1, entries: [{ id: 'screen', screen: 'Overview', screenshot: { path: screenshot } }, { id: 'sibling', screen: 'Sibling', screenshot: { path: screenshot } }] }) + '\n<!-- wheelchair:comparison end -->';
  const event = await machinePost(ctx, '/machine/events', { thread_id: saved.id, session: verifier.name, delivery_id: 'selected-report', type: 'turn-ended', 'last-assistant-message': report });
  assert.ok(event.status < 300, JSON.stringify(event.body));
  const pending = (await readThread()).comparison_rounds[0]._registrations[0];
  assert.equal(pending.state, 'pending');
  stopping = true;
  const stop = await fetch('http://127.0.0.1:' + ctx.machine.port + '/v1/sessions/' + verifier.name, { method: 'DELETE', headers: { 'x-wheelchair-machine-secret': ctx.machine.secret } });
  assert.equal(stop.status, 200);
  await machine.sweepTmp();
  await new Promise(resolve => setTimeout(resolve, 30));
  await machine.sweepTmp();
  assert.deepEqual(await fs.readFile(screenshot), original);
  machine.comparison.verifierReport = select;
  const deadline = Date.now() + 10000;
  while ((await readThread()).comparison_rounds[0]._registrations[0].state !== 'accepted' && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal((await readThread()).comparison_rounds[0]._registrations[0].state, 'accepted');
  const checkpoint = await fetch('http://127.0.0.1:' + ctx.machine.port + '/v1/agent/comparisons/publish', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': builderRecord.token },
    body: JSON.stringify({ checkpoint_id: 'whole-round', cohort_id: 'round', reports: [{ result_id: pending.result_id, summary: ' Built the overview. ', entries: [{ id: 'screen', note: ' Visible note. ' }, { id: 'sibling', note: '   ' }] }] }),
  });
  assert.equal(checkpoint.status, 200, await checkpoint.text());
  await machine.comparison.journal.reconcile();
  await machine.comparison.journal.reconcile();
  const published = await readThread();
  assert.equal(published.comparison_groups?.length, 1);
  assert.equal(published.comparison_rounds[0].sealed, true);
  assert.equal(published.comparison_groups[0].byline, 'Verifier · attempt 2 · verifier 1');
  const sealed = (await machine.comparison.journal.status()).reports[0].sealed;
  const batch = JSON.parse(sealed);
  assert.equal(batch.summary, 'Built the overview.');
  assert.equal(batch.entries[0].note, 'Visible note.');
  assert.equal(Object.hasOwn(batch.entries[1], 'note'), false);
  assert.equal(published.comparison_groups[0].entries.length, 2);
  assert.ok(published.comparison_groups[0].entries.every(entry => entry.built.card));
  assert.equal((await machinePost(ctx, '/machine/comparisons', batch)).status, 200);
  assert.equal((await machine.comparison.journal.status()).reports[0].sealed, sealed);
  const image = published.cards.find(card => card.id === published.comparison_groups[0].entries[0].built.card);
  for (const suffix of ['/chat', '/chat?compact=1']) {
    const chat = await api(ctx, '/threads/' + saved.id + suffix);
    assert.equal(chat.status, 200);
    assert.match(JSON.stringify(chat.body), /Verifier · attempt 2 · verifier 1/);
    assert.ok(!JSON.stringify(chat.body).includes(screenshot));
    assert.ok(!JSON.stringify(chat.body).includes(pending.result_id));
  }
  const file = await fetch(ctx.server.url + '/api/threads/' + saved.id + '/files/' + image.file + '?token=' + ctx.server.token);
  assert.equal(file.status, 200);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), original);
});


test('authorized pair check distinguishes sanitized refusal from intentional unavailability', async () => {
  const { checkPairs } = require('../app/comparison-publication');
  const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const sharer = { name: 'sharer', role: 'sub-lead', live: true, local_run_id: 'run', comparison_build: build };
  const record = { id: 'result', machine: 'machine', binding: { started_by: 'sharer', run_id: 'run', approval_id: 'approval', revision: 'a'.repeat(40) } };
  const saved = { id: 'thread', machine: 'machine', local_run_id: 'run', comparison_build: build, sessions: [sharer], _comparison_results: [record], project: '/tmp/project' };
  const hub = { client: { authenticatedMachine: async () => 'machine' }, thread: async () => saved };
  const response = await checkPairs(hub, {}, { thread_id: 'thread', local_run_id: 'run', sharing_session: 'sharer', result_id: 'result', entries: [
    { id: 'bad', mockup: { unavailable: 'invalid mockup reference' } },
    { id: 'lost', mockup: { unavailable: 'mockup unavailable' } },
    { id: 'withdrawn', mockup: null },
  ] });
  assert.deepEqual(response.entries, [{ id: 'bad', state: 'refused' }, { id: 'lost', state: 'unavailable' }, { id: 'withdrawn', state: 'withdrawn' }]);
});
